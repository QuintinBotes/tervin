# Review round 1

One read-only Codex review (`gpt-6.3-astra`, high effort) of the first commit of #967. Its verdict was **request
changes**. It ran the window's tests and read the Rust; it could not run Cargo or tmux. Every finding and what was done
with it is below. There was no second round, so nobody but the author has read the fixes.

## P1

| Finding | Answer |
|---|---|
| 1. A confirmed window close names a pane, and tmux may have moved that pane to another window | Fixed. `killWindow` carries the window the question was about, and one the connection does not hold is refused. `what_is_pressed_in_a_tmux_tab_runs_in_tmux` swaps the pane away and then closes. |
| 2. A pane tmux moves to another window stays in the broadcast | Fixed, with the store's own `survivingBroadcast`. `a_pane_tmux_moves_to_another_window_leaves_the_broadcast_and_takes_no_question_with_it`. |
| 3. The reader thread writes to its own connection, and can wait for ever on a full pipe | Fixed. Nothing in `follow.rs` writes from the reader now: the question, the answer to a size and the fallback for an old tmux each go from a thread. Held by reading only: no test fills the pipe. |
| 4. Window ids are not checked, and a pane's window is taken from the listing and not from the layout | Fixed. An id that is not `@` or `%` and digits is dropped, both listings are asked in one write, and a pane belongs to the window whose layout holds it. |
| 5. The host picker can attach a Task's run or a kept shell as a followed session | Fixed in the host. Such a name is refused, and the list says whose it is. `a_tasks_run_and_a_kept_shell_are_known_by_name_and_a_persons_own_is_not`. |

## P2

| Finding | Answer |
|---|---|
| 6. The cursor and the capture are of two moments; a refused capture is silent | Fixed. Both are asked in one write, which tmux answers before it reads a pane again. `a_pane_opened_while_its_program_writes_has_its_cursor_after_the_last_of_it` opens a writing pane 40 times. A refusal is written in the pane. |
| 7. An unrelated change undoes a drag that tmux has not been told of | Fixed. An arrangement waits for a size still to be told. `a_size_drawn_here_is_not_undone_by_a_change_elsewhere_in_the_session`. |
| 8. A session on a host has no Detach, and a lost one points at a Task's card | Fixed. Connections lists what is attached on a host, with Detach, and the lost line names Connections. |
| 9. The close question stays after its answer | Fixed. The answer takes it away. `pane.close_in_a_tmux_tab_asks_first_and_only_the_answer_ends_it_in_tmux`. |
| 10. A pane that arrives late takes the keyboard from the tab somebody went to | Fixed. `a_pane_that_arrives_after_the_person_went_elsewhere_does_not_take_the_keyboard`. |
| 11. A host that refuses its socket is said to have no sessions | Fixed. Only a missing server is no sessions, and more than 200 is said rather than cut. The refused socket has no test. |
| 12. An ended connection is said to leave everything running | Fixed for what an ended connection says, which was so before this work: tmux gives the same `%exit` when the last shell ended. It now says that Tervin ended nothing. `destroy-unattached` is the person's own setting: SECURITY.md names it and nothing overrides it. |

## P3

| Finding | Answer |
|---|---|
| 13. The line about more history is the first to scroll away | Fixed. 9,900 lines are asked for, a hundred under what a pane keeps. |
| 14. The tests leave out the changes that happen together | The four above are added. The window's own layout is still not driven against a real tmux in one test. |
| 15. The inventory of disabled controls was not updated | Fixed. |

Found by the author's own tests and not by the review: closing a tmux pane asked nothing, because a pane with no hook was
not yet known to have none; and a folder named `#(…)` was read by `new-session -c` as a command to run.
