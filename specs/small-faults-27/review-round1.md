# Review of the built diff, round 1 (Codex, read only, of cc0ce92b)

One review, as the rules ask. What it found, and what was done in the commit that adds this file.

| # | Finding | Done |
| --- | --- | --- |
| P1 | An answer whose pipe something still held after the exit was read as a whole one, so a cut pane listing or `git status` could let a fetch or a removal go on | Fixed: `binaries::run_bounded_whole`. `an_answer_something_still_holds_the_pipe_of_is_not_a_whole_one` |
| P2 | The watchdog in `send` stood down before `ssh` had exited | Fixed: once the answer is whole nobody waits for `ssh` |
| P2 | Ending `ssh` does not end a read of a pipe something else holds | Fixed: the exchange is on a thread and its answer is waited for to the deadline. `a_launch_is_let_go_where_something_else_holds_what_ssh_wrote_to` |
| P2 | The start of `ssh` itself could wait for ever (the close-on-exec race on macOS) | Fixed: `binaries::spawn_whole`, which is `spawn_before`. No test: the race cannot be made to happen |
| P2 | A launch nobody heard the end of was a failed Run in the Ledger | Fixed: `Outcome::Unobserved`. Asserted in the launch test |
| P2 | Half a line that reads as a refusal could release the claim | Fixed: past the limit nothing the host said is read. The launch test's host says one |
| P3 | A Tervin started in a terminal can no longer have `ssh` ask for a passphrase there | Left: a `.app` has no terminal, and the session is what lets the whole of it be ended |
| P3 | A slow `rev-parse` on this machine was said to be the host | Fixed: only the fetch's own timeout names the host. No test |
| P3 | Standard error was cut at 16 KiB | Fixed by `run_bounded_whole` |
| P3 | The tests used a board in memory, where nothing is held, and none covered the removal | Fixed: the board is on disk, and the removal is asked too |
