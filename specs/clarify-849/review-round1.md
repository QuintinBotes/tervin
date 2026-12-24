# Clarify, review round 1

One read-only Codex review (`gpt-6.3-astra`, high) of the finished, uncommitted diff on 015fc991. It ran nothing.
Thirteen findings, all real, all fixed. "Test" names the test that holds the fix.

| # | Finding | Answer |
|---|---|---|
| 1 (P1) | The profile's own arguments and permission mode reached the agent and were not on the sheet | Neither is passed on, as for a judge, and the sheet says so where the profile has arguments. Test: `nothing_of_the_profile_that_the_sheet_does_not_show_reaches_the_agent` |
| 2 (P1) | An unsaved answer went out of sight, and could still be saved, once `spec.md` asked the same words as a marker | The answer becomes that marker's one answer, where it is read and where it is saved. Test: `an_answer_follows_its_question_into_a_marker_of_the_same_words` |
| 3 (P1) | An agent's question holding `@path` reaches the next launch prompt, where Claude Code attaches the file | `@` is replaced in the prompt's Decisions lines, questions and answers, for every launch. `spec.md` keeps the words as asked. Test: `a_saved_question_that_names_a_file_attaches_none_to_the_next_launch` |
| 4 (P2) | A running Clarify took further messages | Sends, handoffs and mode changes are refused as a judge's are; Stop is not. Test: `a_clarify_at_work_takes_no_other_message_and_no_second_one_starts_beside_it` (the refusal itself; the three commands need a window) |
| 5 (P2) | The sentence on Claude Code promised more than an old version's hook holds | It launches at the Plan level, which refuses a Claude Code whose hook lets a call through when Tervin cannot answer. The sentence says what Plan does: changes and MCP calls refused, web reads asked about. Test: the hold test covers the four tools and Read; the version refusal is the judge's tested one |
| 6 (P2) | A blank question was listed | Refused before the round trip. The review and the unit test found it at the same time. Test: `a_question_is_one_line_and_one_its_file_could_not_hold_is_kept_raw` |
| 7 (P2) | An answer about "storage" settled a marker that asks "age" | Older than this change, in the spec-kit parser: a bullet now has to hold the marker's words as whole words. Test: `an_answer_does_not_settle_a_marker_whose_word_is_only_part_of_the_question_s` |
| 8 (P2) | A ledger that could not be read at the end of a turn left the process running | The Clarifies at work are kept in memory, as judges are, and `Store::is_clarify` is gone. Test: as 4 |
| 9 (P2) | The feature's row kept its old count while another Spec was open | The list is read again when a turn ends. Test: `counts_what_was_asked_on_the_features_row_while_another_spec_is_open` |
| 10 (P2) | The skill's path could lead through a link out of the project | Opened behind no link, as a feature is read. Test: `a_prompt_attaches_no_file_and_names_the_skill_only_where_the_agent_reads_it` |
| 11 (P2) | An answer that leaves keys out still made questions | Every key of the contract is required, and the prompt says so. Anything less is one raw row. Test: as 6 |
| 12 (P3) | Options could still be pressed on an answered question | Not drawn once it is answered. Test: `draws_what_it_asked_as_open_questions_and_names_the_option_that_was_picked` |
| 13 (P3) | Two profiles with one id were both offered | Each id once, as the launch preview does. Test: as 1 |
