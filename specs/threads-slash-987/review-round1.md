# Review round 1: #987

One independent read-only review by `codex exec` (gpt-6.3-astra, high) of `7f56e483..e096588d`, the built diff, on 2026-12-27.
Verdict: request changes. It ran no builds or tests. Each fix below is in the commit after `e096588d`, with its test.

| # | Finding | What was done |
|---|---|---|
| 1 P1 | `thread_export.rs` does not compile (`Timestamp::format`) | Fixed. The commit had been made before the host tests had finished. The export's tests now run |
| 2 P1 | `write_export` trims the destination, so `a.md ` writes `a.md` (there before) | Fixed for every export: `a_saved_thread_is_the_copied_one_in_the_file_that_was_named` |
| 3 P1 | A diagnostic's one line is command output, which the export says it omits | Fixed: diagnostics are counted and left out, `a_thread_reads_back_as_its_prompts_messages_and_one_line_for_the_rest` |
| 4 P1 | What was typed at a password question is forgotten when the window closes, and other windows may not know | Not fixed. Keeping it with the Block needs a column in the `block-engine` schema, which is a protected surface and a decision of its own. Stated in `docs/AGENTS.md` |
| 5 P1 | A new Codex Thread drops its attachments without a word (there before) | Fixed: the launch is refused, as a later turn already was, `a_launch_with_an_attachment_is_refused_and_not_sent_without_it`. Codex still takes no attachment |
| 6 P1 | Moving the caret while a pick is read deletes the text after the word | Fixed: `text_after_the_word_is_kept_when_the_caret_moved_while_the_pick_was_read` |
| 7 P2 | Late rows move under the highlight | Fixed: `rows_that_arrive_late_leave_the_highlight_on_the_row_it_was_on` |
| 8 P2 | Return can press an option of another list (there before) | Fixed in both composers: `return_presses_this_boxs_row_and_not_one_of_another_list` |
| 9 P2 | The 32 KiB bound leaves out the fences | Fixed: the finished text is measured, `stays_within_its_bound_when_the_text_is_all_backticks_and_says_so` |
| 10 P2 | Output Tervin recorded only in part is attached as if whole | Fixed: `says_when_tervin_itself_recorded_only_part_of_the_output_or_none` |
| 11 P2 | A command list withdrawn between turns stays offered | Fixed: opening the menu asks the agent's session again, `a_slash_asks_again_what_the_agent_offers_now` |
| 12 P2 | Another session's plan replaces or clears this Thread's | Fixed for ACP and Codex: `the_commands_and_the_plan_of_another_session_do_not_replace_this_ones`, `turn_plan_updates_are_the_plan` |
| 13 P2 | A missing state becomes "to do", and an unreadable list a clear | Fixed: `an_exec_todo_list_says_which_items_are_done_each_time_it_changes`, `turn_plan_updates_are_the_plan`, `a_plan_becomes_plan_proposed` |
| 14 P2 | A progress update opens the Spec's plan gate and says a plan is ready | Fixed for a list with something done, for every runtime: it opens no gate and no notice. A list with nothing done still does both, as before. `a_plan_proposed_under_a_supervised_spec_opens_one_plan_gate_and_holds_the_specs_other_tasks` holds the gate and `is_said_once_when_a_second_plan_arrives_before_the_first_is_dismissed` the notice. `ctl read-plan` still answers with the newest list |
| 15 P2 | A resumed idle session shows its old list as live | Fixed: `is_not_live_once_the_turn_ended_the_process_went_or_a_prompt_came_after_it` |
| 16 P3 | U+2800 is not written out; the two emoji rules differ | U+2800 fixed in both. The emoji rules still differ, in a selector that draws nothing |
| 17 P3 | "Marks the cut" is not true of every adapter, and failed writes are not said | Fixed: the sentence claims only the shortening, and events that could not be stored are named |

## After the review

No second review was made. Both of these were asked for once the table above was written, and replace what rows 4 and 5 say.

- **Row 4, closed without a schema change.** A finished command is offered only when this window saw it start in one of its own
  panes, while that pane was not reading a password, or when an agent ran it. After a restart, in another window, or where the
  start was missed, it is not offered, and the menu says it is in History:
  `offers_a_command_only_when_its_start_was_seen_here_and_not_at_a_password_question`,
  `a_command_from_before_this_window_is_not_offered_and_the_menu_says_where_it_is`.
- **Row 5, Codex takes attachments.** They go as text ahead of the prompt, through the function Muse uses (moved to
  `runtime.rs`), at a launch, on a later turn and into a running one, over the app-server and `codex exec`. An image is refused
  with the reason: `an_attachment_goes_ahead_of_the_prompt_as_its_exact_text_on_every_turn`,
  `a_prompt_during_a_turn_is_steered_with_the_active_turn_id`,
  `an_exec_turn_sends_an_attachment_as_text_first_or_later_and_refuses_an_image`. Several attachments now go in the order they
  are shown; Muse sent them in reverse. `codex exec` no longer claims images on a first prompt, which Tervin never sent.
