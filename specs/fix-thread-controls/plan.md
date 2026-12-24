# Plan: #130 (Forget a held Thread) and #133 (Add over a held Thread's runtime id), on top of #300

**Outcome after review round 3** (`review-round3.md`): **#130 and #133 taken out.** All three rounds
said NO-GO to both. The guards, the `threads_recent` change made for them, Agents' Forget predicate
and the window's refusal recovery are not on the branch; each issue carries the standing findings.
What stays is UI only: the #300, #315 and #314 commits and the fixes the rounds found in them
(the "Round 2" table's rows 2 to 5 and the round-3 notes at the foot).

Branch `fix-thread-controls`, cut from `origin/v3-p4-models`. #300, #315 and #314 are UI-only
and already on the branch (commits named with each number). This plan covers the two changes
that touch the IPC command surface in `tervin-app`: a new refusal in `thread_forget`,
`threads_forget_all` and the Settings Add (`agent_add_acp` through `add_acp_agent`).

## History

Both were tried on `fix-thread-issues` and taken out after two rounds each
(`specs/fix-thread-issues/review-round{1,2}.md`, `review-add-round{1,2}.md`). In round 1 the
change was the unnarrowed guard used here ("refuse while `AppState::threads` holds the id").
Each round 1 had exactly one introduced P2, the same one: a held session whose agent has
exited, after a webview reload, with Graph having preloaded its events, had no control in the
window that could end it (the stored row kept `storedOnly`, so the Deck's Kill was off; End
Thread needs `running || accepts_input`; the macOS menu omits terminal rows). The refusal
turned that into a lockout of Forget, Clear history and Add. Round 2 narrowed the guard to
`is_running() || accepts_input()` and that narrowing introduced its own P2s (a pump append
after a delete; ACP clearing both flags while the child runs). So this attempt returns to the
round-1 guard and removes the lockout at its root (#300) instead of narrowing.

## What #300 now gives the window (already on the branch, UI only)

- `loadRecentThreads` asks `thread_info` about every row it reads back, before inserting
  them. A row the registry holds carries that answer as `info` (and its capabilities and
  permissions), keeps its stored state, and drops `interruptedByRestart`. It stays
  `storedOnly` so its events are still fetched when it is opened. Because the answer is on the
  row before any route makes it active, Graph's Open, a node click, Replay, Agents and the Deck
  all see it.
- The Deck's Kill is enabled exactly when `info != null`, whatever the row's provenance. Pause
  additionally needs the runtime's interrupt capability and the row's state in the working
  group (#314).
- End Thread, Kill and a Task verdict re-read `thread_info` when they settle, success or
  failure (#315), so a `null` takes the controls away.

**Added with this plan (UI):** End Thread is offered whenever `info != null`, not only when
`running || accepts_input`. An exited session that is still registered then has End Thread in
its header on Agents as well as Kill in the Deck; `thread_stop` on it shuts down an already
dead session (idempotent in every adapter) and removes the registration and retires the
worktree, which is exactly what is still to be done. Agents' single-row Forget is offered only
on a stored row the registry does not hold (`storedOnly && info == null`), so the window does
not offer a press the host refuses.

## #130: refuse to forget while the session is held

- `thread_forget`: refused while `state.threads` contains the id, `CommandError`
  `thread_running`: "Tervin still holds this Thread's agent, which would go on recording into
  what you deleted. Stop the Thread before forgetting it."
- `threads_forget_all`: refused while any session is held, with the count, before anything is
  deleted.
- Bodies extracted as `pub fn forget_thread` / `forget_all_threads` so a test reaches them; the
  commands keep their names, arguments and return types.
- Test (real `AppState` on a real SQLite file, a real Python ACP agent over real pipes, Stop's
  own body `stop_before_retirement`): forget of the held Thread is refused and its row and
  event survive; after Stop it goes through. Plus UI: Agents offers no Forget on a held row.

## #133: refuse Add over a runtime id a held Thread was launched from

- `add_acp_agent`: refused while any `ThreadRuntime` in `state.threads` has that `runtime_id`,
  `agent_in_use`, naming the running agent and the two ways out (stop that Thread, or another
  name). With nothing held Add replaces as before, which is Settings' only way to change an
  added agent's command.
- Test: add "Helper", launch it through `resolve_launch` + `start_thread_agent` (real Python
  ACP agent), register it as `register_launched_thread` does, add "HELPER": refused, and the
  registry, profile and `thread_locations` still say "Helper"; after Stop the same Add goes
  through.

## Known and not changed here (pre-existing, found by the earlier rounds)

- A launch before its session is registered is not seen by either guard (Forget during launch;
  Add while `initialize` is pending).
- Stop removes the registry entry without waiting for the app's event pump, so an event queued
  before Stop can be appended after a Forget that follows it.
- Pane agents write under their Thread id outside `AppState::threads`.
- A Task preview's snapshot can launch an adapter Add has since replaced; config reload and a
  saved endpoint can replace an adapter; a failed profile save leaves the replacement in place.
- Clear history's confirmation counts the rows loaded (up to 60), not every recorded Thread.
- A held session whose row is older than the 60 rows the Deck reads back is not drawn in the
  window, so nothing there can stop it, and Clear history refuses while it is held. A held
  session is one started by this host run; reaching this needs 60 later-touched Threads in one
  run. The macOS menu lists held non-terminal sessions with Stop.

## Commits

One per issue: `(#300)` for the End Thread / Forget UI step, `(#130)`, `(#133)`.

## Round 1 and what changed (`review-round1.md`, NO-GO for both)

| Finding | Change |
|---|---|
| 1 P2, a held Thread outside the 60-row page: Clear history and Add refuse with no row to end it; Search's Open builds a row with `info: null` | `threads_recent` (body extracted as `recent_threads`) appends the row of every session `AppState::threads` holds that the page left out, so every held session is drawn; opening any row that has no registry answer asks for one (below), which covers Search's Open |
| 2 P2, a link or search opens the row before the history read merges it, and the merge skips an existing row; a rejected lookup plus Graph preload | `openStoredThread` asks `thread_info` whenever the row it opens has no answer, on the fast path (events already loaded) and after the fetch path; a failed load-time lookup is then re-asked on the first open. Graph's Open and Replay go through `setActiveThread`, which does not ask: on those routes a row whose load-time lookup *failed* (a rejected in-memory IPC call) stays without an answer until it is opened from Agents or the Deck |
| 3 P2, the fetch path writes the `info` captured before its await over a newer `null` | the fetch path's write reads the row as it is at write time; out-of-order `refreshThreadInfo` replies are pre-existing and not sequenced here |
| 4 P2, #314 hid Pause and Interrupt during a permission wait | `turnInFlight(state)` in `threadstate.ts`: the working group or `waiting_for_permission`; both controls use it. The truncated-5,000-event state reconstruction is pre-existing |
| #130's sentence false for an exited, drained agent | "Tervin still holds this Thread's session, and anything it still sends would be recorded into what you deleted. End the Thread before forgetting it." Add's says "End that Thread first" |

## Round 2 and what changed (`review-round2.md`, NO-GO for both)

| Finding | Change |
|---|---|
| 1 P2, a composer launch registered after a reload's history read is never drawn (`announce: false`), so Clear history and Add refuse with no row | A refused Clear history and a refused Add re-read the history page (`loadRecentThreads`), which the host fills with every held session; a refused single Forget re-reads that Thread's `thread_info`. The refusal itself is what draws the controls it names |
| 2 P2, a link-built row whose lookup was rejected once is clicked through `setActiveThread`, which never asks | `setActiveThread` asks `thread_info` for a row with no answer (Graph's Open, a node click and both surfaces' row clicks go through it). Runs Replay still sets the active Thread directly, because its test holds that Replay calls no host; on that route only a row whose load-time lookup was rejected stays unanswered |
| 3 P2, the batched history lookup captured a positive answer before a verdict's `null` and installed it after | `loadRecentThreads` no longer captures: it inserts rows, then asks through `refreshThreadInfo`. `refreshThreadInfo` now drops an answer asked before one already written (per-Thread issued and applied counters). Only an older answer is dropped, never a slow newest one, so the held-prompt release is not starved; this also closes the pre-existing older-poll-over-`null` case |
| 4 P2, a retried positive answer left a live row `idle` and "did not survive the restart" | A positive answer on a row marked cut off drops the mark and restores the stored state it recorded (`wasDoing`) where the row still shows the `idle` placeholder |
| 5 P2, a Muse question (`awaiting_input` inside an open turn) lost Pause and Interrupt | Both controls take a turn as in flight by state (`turnInFlight`) or by the runtime's `turn_active`. To keep `turn_active` current on rows nobody polls, `setThreadState` now asks `thread_info` on every state change, so a Codex CLI row's `turn_active: true` from its launch reading is replaced when its turn ends. `store.projectroot.test.ts` held that a state change asks nothing; it now holds the claim it was written for, that the rail's withdrawal does not wait on that answer |

## Round 3 (`review-round3.md`, NO-GO for both; the last round)

Taken out: everything in `crates/` and the refusal recovery in the window. Kept, with these round-3
findings against the UI addressed in the commits that carry them:

| Finding | Change |
|---|---|
| 3 P2, a real Muse `idle` overwritten by the restored stored state | `setThreadState` drops `interruptedByRestart` (a session announcing states was not cut off), so a later positive answer has nothing to restore |
| 4 P2, a background Codex CLI row keeps `turn_active: true` read just before a clean exit, so Pause is offered between turns | The Deck's Pause asks `thread_info` again when pressed and, with no turn in flight, says "nothing was paused" and re-reads instead of interrupting |
| Empty `profileId` after a positive answer on a read-back row | `refreshThreadInfo` fills it from the answer |
| Kill no longer retries a kept worktree's cleanup once the session is gone | Not changed: Kill is offered only while the registry holds a session. Before #300 it was offered on every live row, including ones with nothing to end |
