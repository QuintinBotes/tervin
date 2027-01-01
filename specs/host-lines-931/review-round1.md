# Review of the built diff, round 1

One read-only review by Codex (`gpt-6.3-astra`, high effort) of `5829d5236..0b1ddb8c8`, against the plan, FR-009 and
FR-010. It ran nothing. Its verdict was to hold the change. Nine P1, three P2 and three P3; each was read against the code.

| # | Finding | Settled by | Held by |
|---|---|---|---|
| P1.1 | The folder there was written to the audit log with the approval | The sentence is marked shown and not kept | `a_tools_line_is_put_to_the_person_each_time_and_typed_in_the_folder_it_named` |
| P1.2 | tmux there was asked what is in front before the person had agreed to anything being read | The yes is looked for first | `the_rules_there_refuse_and_ask_and_never_allow_and_none_of_their_text_is_kept` |
| P1.3 | The folder could change after the second look and before the typing | tmux compares the folder and the shell's process as it types | `tmux_types_nothing_where_the_folder_changed_and_the_cursor_did_not` |
| P1.4 | Something typed with the cursor put back was not noticed | What this window writes to the pane is counted; a client that attached and left is seen by tmux's time of it | `an_approved_line_is_not_typed_where_anything_changed_while_it_waited` |
| P1.4 | A shell waiting in its own `read` takes the line as an answer | **Not closed.** Nothing outside that shell shows it. The approval and SECURITY.md say so | none |
| P1.5 | An alias spelled `local` was this Mac to the rules | Named as an ordinary pane's remote host is, `local.` | `a_host_whose_alias_is_this_macs_name_to_the_rules_is_still_another_machine` |
| P1.6 | A rules file with a NUL in it was read up to the NUL | Each file is sent with its length | `the_rules_there_refuse_and_ask_and_never_allow_and_none_of_their_text_is_kept` |
| P1.7 | After the Mac slept, a step approved past its ten minutes was typed | The deadline is read on the wall clock too | `an_approval_from_after_the_deadline_types_nothing` |
| P1.8 | External control switched off while the line waited for the write lock did not stop it | Asked again under that lock | `an_approved_line_is_not_typed_where_anything_changed_while_it_waited` |
| P1.9 | `read-screen`, `wait-text` and `message-agent` were refused for a pane whose shell went to another machine | A control verb is decided as before, except a Return | `a_verb_on_this_window_is_decided_as_before_for_a_pane_on_another_machine` |
| P2.1 | A typed step was drawn as "not submitted", with a Block promised | The row and the foot say what is known | `in_a_shell_kept_on_a_host_one_line_can_run_and_the_panel_says_what_is_not_seen` |
| P2.2 | The approval did not say which of two shells in one folder | It names the pane, as an ordinary submit does | `a_tools_line_is_put_to_the_person_each_time_and_typed_in_the_folder_it_named` |
| P2.3 | The approval sheet said that the line will run, and spoke of an agent | Its own words for a line on another machine | `a_line_for_another_machine_is_said_to_be_typed_and_not_to_run` |
| P3 | The sheet said the scripts "read and write nothing" | "They only read" | none |
| P3 | The test spoke of switching off external control and did not do it | It does now | as P1.8 |

Not fixed, and there before this change: outside the engine, `commands.rs` and `ctl.rs` treat a machine nobody could
name as one that may be this Mac, for the project's ground and for aliases. The engine itself asks each time for it.

No second review was made, so the fixes above are held by their tests alone.
