# Plan: #355 (retention and held sessions) and #356 (a launch that registers after a reload)

**Outcome after review round 3:** #355 GO at round 2 and committed (`block-engine: retention
spares the record of a Thread the host still holds (#355)`). #356 NO-GO in all three rounds
(`review-round3.md`) and taken out: nothing of it is on the branch, and the issue carries the
standing findings. The #356 sections below describe what was tried.

Branch `fix-threads-2`, cut from `origin/v3-p4-models`. These are the two roots the earlier
attempts at #130 and #133 stopped on (`specs/fix-thread-controls/review-round3.md`,
`specs/fix-thread-issues/review-round*.md`). The non-protected fixes on this branch (#357,
#359, #360, #358) are separate commits and do not depend on either part here.

Each part is reviewed and decided on its own: a NO-GO on one takes only that one out.

## #355: retention deletes the record of a Thread the host still holds

Surfaces: the retention query in `block-engine` (`Store::prune_events_reporting`; no schema
change) and the behaviour of the `history_set_retention` IPC command (no new refusal, same
signature and return).

**Defect.** `history_set_retention` prunes every event older than the window and then every
Thread row with no events left. A session the host holds that has been quiet past the window
loses its events and then its row; `set_thread_state` only `UPDATE`s, so the row never comes
back, and the window cannot draw or end the session from a row that is gone.

**Change.**
- `prune_events_reporting(days, held: &[ThreadId])`: events whose `thread_id` is in `held`
  are not deleted (nor their raw payloads or prompt index rows). `thread_id IS NULL` events
  are pruned as before.
- The row sweep is limited to Threads that this prune took an event from and that now have
  none (`touched`, read inside the same transaction before the deletes). A held Thread is
  never touched, so its row stays. This also stops the sweep from deleting a row persisted
  at launch before its first event (`register_launched_thread` upserts the row, then
  registers, then events append), which no later write recreates.
- `HandoffSnapshots::prune(store, days, held)` passes it through; its snapshots are dropped
  by the ids the prune reports, unchanged.
- `history_set_retention` takes `held` from `AppState::threads` just before the prune. Launch
  ids are always new (`ThreadId::new()` in `start_thread_agent`), so a session registered
  after that read has no event old enough to be pruned and, with the narrowed sweep, a row
  that is not swept.
- The startup prune (`tasks::prune_history`, from `AppState::new`) passes `&[]`: nothing is
  held before the process has launched anything.
- `prune_events` (tests, `run_trace`) passes `&[]`.

**Behaviour change, stated:** a Thread row that never had an event is no longer swept by
retention. Such a row is a launch whose agent recorded nothing; it is listed with its title
and can be forgotten.

**Test.** `tests/handoff_snapshots.rs`
`retention_spares_a_held_session_and_a_row_that_has_no_events_yet`: a held Thread with only
aged events keeps its row and events, a row with no events yet keeps its row, and an ended
Thread with only aged events loses both.

**Not changed (pre-existing, named):** a second Tervin process on the same database has its own
empty registry and prunes the first one's held sessions; retention of a held session resumes
when it ends (its events are then old and go on the next prune, which is the setting).

## #356: a composer launch that registers after a webview reload is never drawn

Surfaces: `register_launched_thread` / `launch_thread` / `thread_start` in `tervin-app`
(the IPC command's body; its signature and response are unchanged) and the window's startup.

**Defect.** `thread_start` launched with `announce: false`, so its session reached the window
only through the command's response. A webview reloaded while the agent's `initialize` ran
never gets that response, and its history read ran before the registration: the host holds a
session the window never draws.

**Change.**
- Host: every registration emits `thread://launched`; the `announce` parameter is removed
  from `launch_thread` and `register_launched_thread` (the handoff and Task launch paths
  already passed `true`). The window's handler and the composer's own `upsertThread` already
  merge the two registrations (`upsertThread` keeps a live state over a duplicate `starting`,
  tested by `keeps_early_and_late_events_and_never_restarts_a_completed_thread_on_registration`).
- Window: the startup history read (`loadRecentThreads`) waits until the backend
  subscriptions, `thread://launched` among them, are live (`App.tsx`, a ref holding
  `Promise.all(subs)`). The host persists the row and inserts the registry entry before it
  emits, so: an announcement emitted before the subscription is live means the row and the
  registration were both in place before the history read and its `thread_info` lookups,
  which draw the session; one emitted after it is received.

**Tests.** `ui/src/app.tasklaunch.dom.test.tsx`
`reads_the_history_only_once_the_launch_announcement_is_live` (the history read is not issued
until the `thread://launched` subscription resolves), and `crates/tervin-app/tests/task_launch.rs`
`every_launch_registration_is_announced_to_the_window` (the registration has no switch; it
needs an `AppHandle`, so it reads the source, as `menu_bar_extra.rs` does for its events).

**Not changed (pre-existing, named):** a launch whose row could not be persisted and whose
announcement was emitted before the subscription is live is not drawn (the history has no row
for it); a held session whose row is older than the 60 the history reads back is not drawn.
The macOS menu lists every held session with Stop (#358 on this branch).

## Round 1 and what changed (`review-round1.md`, NO-GO for both)

| Finding | Change |
|---|---|
| #355 P2: a launch registers after the held set was read (the command waiting on the handoff lock), bringing events queued before registration that are already past the window; they and the row go | `HandoffSnapshots::prune` takes the registry (`&RwLock<HashMap<ThreadId, R>>`) and reads it after taking its own lock, keeping the read guard until the prune commits, so no session registers in between. Lock order: snapshot lock, registry read, store connection; nothing takes them the other way round. While a retention change prunes, a registration or a Stop waits for it. Startup passes an empty registry |
| #356 P2: a reloaded window hears `thread://launched` before its `thread://event`/`thread://state` listeners are live, so a fast agent's completion is missed and the live row stays `starting` with no transcript | `thread://launched` is subscribed only after every other subscription is live (`subs.push(Promise.all(subs).then(...))`). The host announces before the pump drains any event, so a window that hears the announcement hears everything after it; one that missed it reads the row and the registry in the history read, which still waits for every subscription |
| #356 P2: the announcement selects the Thread when nothing is selected, which is also a New Thread being drafted | `upsertThread(thread, select = true)`; the announcement passes `false`. The composer and trigger registrations still select. A Board launch no longer takes an empty selection either: its row appears in the Deck, as any other announced Thread's |
| #356 P2: the second registration writes `info: null` over the answer the first one asked for | `upsertThread` keeps the row's `info` when the incoming registration carries none |

Tests added: `subscribes_to_launches_only_once_their_events_and_states_are_heard`,
`an_announcement_neither_takes_an_empty_selection_nor_undoes_the_registrys_answer`
(`ui/src/app.tasklaunch.dom.test.tsx`); the #355 test now passes the registry itself.

## Round 2 (`review-round2.md`): #355 GO, committed; #356 NO-GO

#355 went in as its own commit after round 2. What follows is #356 only.

| Finding | Change |
|---|---|
| P2: history installs a row without the state held for it (heard before the row existed); a positive registry answer then restores the disk's `starting` | `loadRecentThreads`, after inserting rows, delivers any held bucket for a row it installed, as a registration does (`reportHeld` → `setThreadState`, which drops the cut-off mark so nothing is restored over it) |
| P2: a read-back row that has received live events is opened by the fast path and its disk history is never read | `historyRead(row)`: a `storedOnly` row counts as loaded only once a fetch has set `eventsCut`. `openStoredThread` and `loadThreadEvents` fetch until then, and merge the disk's events with the live ones by id (`withLive`) |
| P2: waiting for every subscription (the theme's among them) widens the window in which a launch whose row write failed is announced unheard | `thread://launched` waits only for `thread://event` and `thread://state`; the history read waits only for `thread://launched` |
| Note: a duplicate registration can put launch-time `permissions`/`capabilities` over a fresher lookup | Not changed: both come from the same session at registration, and the next `thread_info` replaces them |

Tests added: `a_state_held_before_the_history_read_installed_the_row_is_delivered_to_it`,
`opening_a_read_back_row_that_holds_only_live_events_still_reads_its_history`
(`ui/src/lib/store.threadhistory.test.ts`).
