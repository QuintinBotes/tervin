# Review round 1

One read-only Codex review (`gpt-6.3-astra`) of `621294a8`. Its verdict was **NO-GO**. It was a static
review: it ran no test. Every finding and what was done with it is below. There was no second round, so
nobody but the author has read the fixes.

## P1

| Finding | Answer |
|---|---|
| 1. `ctl send-text` can fill text between the last check and the write, and the Return then sends it | Fixed. Every write to a pane takes one order (`AppState::pane_order`), and the press holds it from the check to the write. `a_line_filled_in_from_anywhere_waits_until_the_set_up_line_and_its_return_are_written`. |
| 2. Text typed ahead, before the outer shell marks that its command started, is not seen as half-typed | Fixed. The builder keeps what was typed since the last Return at all times and hands it to the shell that starts. `what_was_typed_ahead_of_the_shell_is_half_a_line_at_its_prompt`. |
| 3a. The first line editor is believed whatever it asks, such as a startup question | Narrowed. The prompt has to be marked as a shell's is: a `$`, `#` or `%` at its end, or a symbol such as `❯` on a line that does not end as a question. A question written to look like one still passes. `a_question_asked_before_the_shell_starts_is_not_a_prompt`. |
| 3b. A `PS2` made like `PS1` is taken for an empty prompt | Fixed. After the first prompt the line is sent only when Control-C was the last thing written, and the refusal says to press it. `nothing_is_sent_while_a_prompt_is_not_seen_waiting`. |
| 4. The deadline can fall between telling the window of a mark and reading it | Fixed. One call reads the marks and the Blocks of a chunk under one lock, and lets go of a late line before either. The race itself is not in a test; `only_marks_with_the_token_of_the_line_that_was_sent_make_a_card` holds that both come out together or not at all. |
| 5. The first far prompt finishes the local `ssh` Block, which releases its triggers, waits and ledger entry | Fixed. That Block is set aside, still running, and ends with its own status when this pane's shell says so. Its card says "Still running" until then. `the_command_that_led_to_the_shell_ends_with_its_own_status`, `the_ssh_that_led_there_keeps_its_own_card_and_ends_when_it_does`. |

## P2

| Finding | Answer |
|---|---|
| 6. A far command reaches the `sudo` reading and the command palette's history | Fixed, both. `does_not_read_what_a_shell_inside_the_pane_ran_as_a_command_of_this_machine`, `a_picker_row_fills_the_pane_and_runs_nothing`. |
| 7. A path or port in a far card opens on this Mac | Fixed. A far card makes no links. `what_a_shell_inside_the_pane_printed_is_no_link_to_a_file_here`. |
| 8. `ctl read-block` and `wait-block` answer for a far Block by its id | Fixed. It is not found. `wait_block_answers_how_a_block_ended_or_that_it_was_still_running`. |
| 9. A pane opened as `docker exec` can report `localhost` as its directory and it is taken for this Mac's | Not changed. It was so before this work, and it happens whether or not the shell is set up. |
| 10. An answer just after ten seconds still counts, and a closed panel loses the failure | Fixed, both. The time is kept with the token and checked as output is read. `a_line_nobody_answered_in_time_is_over_and_another_may_be_sent`, `a_line_that_went_unanswered_after_its_panel_was_closed_is_still_said`. |
| 11. `set -u`, `shopt -u promptvars`, `set -a` and a prompt with marks of its own | Fixed. The first and the last work. The line does nothing under the other two, and the window says it did not work. `a_shell_that_stops_at_a_name_nobody_set_is_set_up_too` for zsh; bash was tried in a container by hand, `set -u` by the test that names one. |
| 12. The wording says no file is written, and zsh may save the line to its history file | Fixed, in the offer, SECURITY.md, the changelog and the plan. |
| 13. The test that counts the emitted events is stale | Fixed. |
