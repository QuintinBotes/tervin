# Plan: #356, a launch that registers after a webview reload

**Outcome after review round 3: NO-GO in all three rounds, and taken out.** Nothing of this
change is in the code; this file describes the last version tried, and #356 carries the standing
findings. The tests named below are not on the branch.

Branch `fix-thread-seq`, from `origin/v3-p4-models`. The earlier attempt
(`specs/fix-threads-2/`) was NO-GO three times: it found the session, and then the recovered
row's state and transcript came from a live feed and a disk read with no order between them.

## The input

Send a prompt from the composer. While the agent's `initialize` runs, the webview reloads.
The new window reads its history before the launch registers, so there is no row to read. The
launch then registers with `announce: false`, and its only other word to a window is a command
response the reload threw away. The host holds a running session the window never draws. Its
events and state go to `heldThreadEvents`, which nothing ever delivers.

## One order: stored, then broadcast

The issue asked for a sequence number the window can order and de-duplicate by. What durable
order is there already?

- `events` has SQLite's `rowid`, and `thread_events` returns `ORDER BY rowid`. Every event has
  a unique `id`, and the window already de-duplicates by it (#394, #395, #414). So the disk
  already answers with an order and a key. **No migration, and no new column.**
- What is missing is the relation between that order and the live feed. The observed-pane path
  and the handoff receipt append an event and *then* emit it. The launched-session pump alone
  emits first, and writes the row's state before the event that caused it. That is round 3's
  first finding: the row reads `completed` while the disk's last event is still `executing`.

The window half of the relation, "subscribed before it read", does not hold either: the startup
history read and a link's or a search's open go out while the subscriptions are still being set
up. So every read of a Thread's record waits for the Thread feeds.

On the host, the pump appends before it emits, as the other two do. From then on, for every event
whose append succeeds:

> whatever a window has heard is on disk, and whatever a disk read missed is heard after it by
> any window that subscribed before it read.

A window that subscribes and then reads therefore has the whole Thread as `read ++ (heard -
read)`, by id, with no sequence number on the wire. A number would buy a shorter read ("from
N"), which no caller needs: a row is read from disk once.

An event whose append *failed* is heard and never read. `withLive` keeps it where it was heard:
before the next heard event the read does have, or by its own timestamp where none has been
heard yet.

For state, `set_thread_state` already precedes its emit, so a state heard live is only ever
older than the read one while the newer is still on its way: the serial pump converges. So
**a heard state stands** (`stateHeard`), and a row that has heard none settles on the last state
its events record, as an open does today, with today's exceptions (a capped read, #357; a row a
restart cut off, #413).

## The change

Host (`crates/tervin-app/src/commands.rs`; no new command, argument, response or refusal):

1. Every registration emits `thread://launched`; the `announce` parameter of `launch_thread`
   and `register_launched_thread` goes. (Same payload as Board and handoff launches today.)
2. The pump appends an event (and opens a Planner's gate, which is in the same blocking call)
   before it emits `thread://event`, writes the state column, and emits `thread://state`. The
   append was already awaited once per event inside this loop, so throughput is unchanged and
   each event is on screen one SQLite write later. A failed append still does not stop the
   emit.

Window:

3. `App.tsx`, `store.ts`: `loadRecentThreads`, `loadThreadEvents` and `openStoredThread` wait
   until `thread://event`, `thread://state` and `thread://launched` are all subscribed
   (`waitForThreadFeeds`). The host persists the row, inserts the registry entry, emits
   `thread://launched`, then starts the pump. So a launch announced once they are live is heard
   from its first event, and one announced before is on disk and in the registry before anything
   is read. `thread://launched` is still subscribed at once, as today: one heard before the other
   two feeds are live registers with its full metadata, marked `unheard`, and its record is read
   as soon as they are (`loadThreadEvents`, which now settles the state too).
4. The announcement, and step 5's delivery, register without selecting (`upsertThread(thread,
   select = true)`; both pass `false`), or a reload's late launch would take a New Thread
   draft's empty selection. Both composers select their own response explicitly. Board and
   handoff launches announce through the same handler, so they stop taking an empty selection
   too: the row appears in the Deck.
5. `store.ts`: a held bucket is delivered to a row the history read installs (through
   `upsertThread`, the path that already delivers one) and to a row a link or a search builds in
   `openStoredThread`, after what the read found. A direct open whose bucket turned an event away
   while the read was out reads again: what did not fit is on disk.
6. `store.ts` `withLive(read, heard)`: the events both load paths install. `openStoredThread`
   used the read alone and lost what was heard while it was out. `settledState`: the state both
   load paths install, as above. Where neither has one, an existing row keeps its own rather than
   reading `completed`.
7. `store.ts` `appendThreadEvent`: a plan a read installed first still raises its notice. Today
   #394's early return drops it, and step 2 makes that order ordinary. (Its cost point is not
   added, as for every event a read or a held bucket installs.)

## How each earlier finding stands

| Finding | Now |
|---|---|
| R1: announcement heard before the event and state feeds; row sticks at `starting` | 3 |
| R1: announcement takes an empty selection | 4 |
| R1: second registration writes `info: null` | fixed on the base since (#397) |
| R2: history installs a row without the state held for it | 5 |
| R2: a read-back row with live events never reads its disk history | fixed on the base (#395) |
| R2: launch feed waits on unrelated subscriptions | 3: it waits on none |
| R3.1: an open rolls `completed` back to `executing` | 2 and 6 |
| R3.2: Graph skips the preload of a row holding a live event | fixed on the base (#395) |
| R3.3: a direct open strands the held bucket | 5 |
| R3.4: merge reverses state after a failed append; receipt drawn twice | 6; #394 on the base |
| R3.5: open retakes a newer selection, drops row metadata | a read-back row with events selects before it reads (#395) and keeps its fields (#393), both on the base; an empty row's open still selects when its read lands (out of scope) |
| R3.6: nine early sessions overflow eight buckets | out of scope |

## Round 1 of this branch (`review-round1.md`, on the plan alone: NO-GO)

| Finding | Change |
|---|---|
| P2: a direct open reads before the feeds are live and misses a completion for good | 3 now covers every read of a Thread's record, not the history read alone |
| P2: step 5 through `upsertThread` selects a history row over a draft | 4 says so: `false` there too |
| P2: the receipt writer and the pump, or two pane workers, can broadcast in the other order from their appends | Out of scope below |
| P2: keeping a row's own state on open loses the correction a failed `set_thread_state` relies on | Step 6's state rule is withdrawn: the open settles on the events, as today |
| P2: the same rule drops the capped-read guard where there is no row | Withdrawn with it |
| P3: appending first lets a read suppress the plan notice and the cost point | 7, for the notice; the missing point is stated there |
| P3: step 3 widens the failed-row-write window by the event and state subscriptions | 3 no longer delays the launch subscription |

## Round 2 (`review-round2.md`, on the code: NO-GO)

| Finding | Change |
|---|---|
| P2: a nonempty recovered row opens without settling its state (a failed state write leaves `executing` beside its completion) | 6: `loadThreadEvents` settles it as `openStoredThread` does, through one `settledState` |
| P2: delaying the launch subscription turns a Board launch into a read-back row, without its placement or interrupt | 3: the subscription is immediate again, and an early announcement reads what it missed. The read-back row's fewer controls are today's, for any session held across a reload: out of scope below |
| P2: a direct open loses what its full bucket turned away during the read | 5: reads again |
| P2: a failed append's event can land after a completion a read installed before its broadcast | `withLive` places it by its timestamp |
| P3: cost deltas wrong when a read installs several reports first | 7: no point is added |
| P3: tests leave two timings unpinned; the Rust test is not formatted | The open in the App test is of the recovered Thread; the store test waits for the read to be out; the Rust test requires the append's `.await`, and is formatted |

## Out of scope, pre-existing

- **The 60-row history page.** A launch just registered has the newest `updated_at`, so #356's
  row is on the page; an older held session past it is a separate question of what the Deck reads.
- **A failed `api.on`.** It is reported with a Reload toast (#396). A feed that is dead cannot be
  ordered against anything.
- **The eight held buckets.** Nine sessions must speak between a window's subscriptions and one
  local history read. The bound is stated on the rail, and changing it is not needed here.
- **A launch whose row write failed and whose announcement a reload missed.** Nothing durable
  names it. The launch reports `launch_persistence`, and the macOS menu lists every held session with Stop (#358).
- **Two writers of one Thread broadcasting in the other order from their appends** (a handoff
  receipt and the pump; two pane observations). Both events are drawn, adjacent and swapped,
  until the next read, and a receipt carries no state. #356 has one writer, and
  that order is the same before and after this change. It is the one case a sequence number on
  the wire would fix.
- **A read-back row of a session the host still holds has a record's controls** (no placement,
  no interrupt in Agents, Forget offered). True of every running Thread after any reload, and
  about what `thread_info` answers, not about finding the session.
- **An empty stored row's open selecting when its read lands** rather than when it is clicked.
  It is every stored row's behaviour and does not depend on a reload.

## Tests (each fails before)

- `crates/tervin-app/tests/task_launch.rs`
  `every_launch_is_announced_and_every_event_is_stored_before_it_is_broadcast`: reads the source
  (registration needs an `AppHandle`, which is why `menu_bar_extra.rs` reads it too): one
  unconditional `thread://launched` emit, and in the pump `append_event` before
  `set_thread_state` and both emits.
- `ui/src/app.tasklaunch.dom.test.tsx`, "a launch that registers after a webview reload": the
  issue's input through the real App: announced after an empty history; announced before the launch
  feed was live, with an open of it waiting; announced before the state feed was.
- `ui/src/lib/store.threadhistory.test.ts`, "what a window heard of a Thread it had not read
  back": the held bucket on a history row and on a row a link builds; events heard while an open
  reads; events never stored; a state neither heard nor written; a state heard and not recorded;
  a full bucket; a running Thread with no recorded state; a plan a read installed first.

Docs: the held-events paragraph and the launch paragraph of `docs/ARCHITECTURE.md`.
