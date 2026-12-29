# Codex review, round 1 (2026-12-28, gpt-6.3-astra, high): NO-GO

One review, by the owner's rule. Each finding, and what was done. None was in the code before this change.

| # | | Finding | Done |
|---|---|---|---|
| 1 | P1 | An old `stop` stays evidence when the next `prompt_submit` is lost, one over 64 KiB for example | Fixed for all that is typed in Tervin: a Return withdraws it. `an_agent_given_a_line_is_not_paused_on_what_it_said_before_it`. Narrowed only for a line given through `tervin attach`, which the window does not see: there it still rests on the agent's own `prompt_submit` |
| 2 | P1 | A helper started early and waiting on the network is taken for an idle server | Narrowed: it must also have started before the agent was first asked anything, in a session Tervin saw start. A server that works by itself without the processor still looks idle |
| 3 | P1 | With `set +m` the shell, its agent and a background job share one group | Fixed: the leader must be the agent. `an_agent_that_shares_its_shells_group_is_left_alone` |
| 4 | P1 | A key from `tervin attach` between the last look and the stop is left unread | Fixed: unread bytes are asked for after the stop and once a second while paused. `what_is_typed_from_elsewhere_reaches_a_paused_agent_and_the_pane_says_it_goes_on`. A program blocked in `read` shows it from the second key only |
| 5 | P1 | A resume that failed dropped the record and the guard | Fixed: both are kept until the two processes are seen to run or to be gone, and it is tried each second. The failure itself has no test |
| 6 | P2 | Every write continued a program stopped by somebody else, with the setting off | Fixed: the hook in `PtySession` is gone |
| 7 | P2 | A daemon of the version before has no such hook | Fixed by the same: the daemon has no part in it |
| 8 | P2 | One lock is held while a shell is started, a stop waited for and a guard reaped | Fixed for the start and the reaping. The stop is still waited for under it, at most 20 ms for each of two processes, and about 1 ms as a rule |
| 9 | P2 | A delayed look can name a later job as the one that spoke | Fixed: one that started after the word was said is refused. No test |
| 10 | P2 | A pane whose supervisor was lost can become eligible again | Fixed: lost and exited panes are refused. No test |
| - | P3 | The crash guard checks no start times | Said in `SECURITY.md`. A guard that ended early lets the agent go on |
| - | P3 | The label could outlive its session | Fixed: dropped on exit, loss and a new session |
| - | P3 | The command takes any pane's id | Fixed: only the calling window's own panes |
