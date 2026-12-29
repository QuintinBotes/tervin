# Review of the built diff, round 1

One read-only Codex review (gpt-6.3-astra, high) of `git diff origin/batch-3...HEAD` at `ae9c5944`, on 2026-12-28.
It could not run the suites. Its verdict: request changes, 13 findings rated P1 and 6 rated P2.

| # | Finding | What was done |
| --- | --- | --- |
| 1 | Closing the source after sending ends the pane when the move then fails | Fixed. The close waits for the move, and the window stays open if the pane came back (`window::waits_for_a_move`, `all_left`) |
| 2 | Closing the receiving tab before it is accepted closes the source's shell | Fixed on both sides: a provisional pane ends nothing, and `pty_close` refuses a window that does not have the pane |
| 3 | Closing the receiver during `take` gives a successful move and an ended shell | Kept. From the take on, the pane is that window's, and closing a window ends its panes. The drain is now let through first, so its output and exit are recorded whole |
| 4 | A pane opened in the tab during the move is closed with it | Fixed. Only the panes that moved are taken down, and a tab that changed before it was read is refused |
| 5 | The clean-up of an emptied window can end a pane that has just arrived | Fixed. The look and the mark are under the lock a take needs |
| 6 | A second attach replaces the route of a held pane | Fixed. An attach is refused while the pane moves |
| 7 | A new move overwrites the last one's held output; one pane named twice | Fixed. The entry stays until its panes are let go; a pane named twice is refused |
| 8 | An old `held` satisfies a later move | Fixed. It carries the move's number |
| 9 | Held in the middle of a sequence: a control character after `ESC`, and U+009B | Fixed. The scanner follows xterm's table for both |
| 10 | A pending wrap under a scroll region is lost | Fixed. The column past the last is set on the terminal |
| 11 | A line checked at a prompt enters the held queue | Fixed. The hold begins, and the check is made, in the order of writes |
| 12 | Typing in the receiving window is lost or out of order | Fixed. Both windows' typing goes to the host's one queue at once |
| 13 | A password prompt is saved while the receiver draws it; early typing is broadcast | Fixed. A provisional pane is not saved or broadcast, and the password mark travels |
| 14 | A supervisor lost during the move is not shown | Fixed. The take is refused, so the pane stays where that is said |
| 15 | A held exit puts back a session id that the exit cleared | Fixed |
| 16 | A finished command stays marked as running | Fixed for both cases |
| 17 | A clipboard question survives in both windows | Fixed. `closeTab` drops the questions of its panes, as `removePane` did |
| 18 | Split ids collide | Fixed. A tree that arrives gets this window's ids |
| 19 | A release outside still reorders | Fixed. The other half is kept: the pointer is read a few milliseconds after the release |

Tests: `crates/tervin-app/tests/pane_move.rs`, `ui/src/app.windowmove.dom.test.tsx`,
`ui/src/terminal/paneparcel.dom.test.ts`. 5, 6 (the attach itself) and 11 are held by the order of locks and have no
test that forces the interleaving.
