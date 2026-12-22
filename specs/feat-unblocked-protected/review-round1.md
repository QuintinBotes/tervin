# Codex review, round 1

`gpt-6.3-astra`, read-only, over `git diff origin/integration-98...HEAD`. 11 P1, 8 P2, 2 P3. One round only.

| Finding | What was done |
| --- | --- |
| P1-1 a blocking finding past the first 100 | Fixed: blocking ones are kept first, and any past what a Task keeps stop the merge. `a_blocking_finding_past_the_ones_a_task_keeps_still_stops_the_merge` |
| P1-2 a review that ends during the checks | Fixed: `land` asks `standing` again. Not under the board's transaction: one that ends in the moment between is as one that ends after the merge. `a_review_that_ends_while_the_checks_run_still_stops_the_merge` |
| P1-3 a failed squash loses the approved commit | Fixed: the commits of an approval are kept before git is written. `a_squash_that_fails_after_the_rebase_does_not_lose_the_approved_commit` |
| P1-4 a review against an older base | Fixed: any base but where the merge starts is named, and files review-voice left out are counted (that count has no test). `a_review_against_an_older_commit_names_what_it_read_from` |
| P1-5 a generic findings object | Fixed: `whole_report` wants `held`, `exitCode` 0 and no `error`. `a_review_that_did_not_end_whole_keeps_nothing` |
| P1-6 a program named `review-voice` | Fixed: the names are refused in both forms, `sidecar “` too. `an_mcp_reviewer_runs_only_as_the_file_names_it`. A row such a program filed before this stays until it is dropped |
| P1-7 the agent's words filed as the tool's | Fixed: filed as `<name>, told by Claude`. `an_mcp_tools_findings_are_kept_only_where_the_tool_was_seen_to_answer` |
| P1-8 Run is not bound to the sheet | Not changed. It needs a caller other than the window, which freezes what it showed; `reviewer_run` and the Ponytail check have the same boundary. The host still holds the reviewer to the file, and the profile, Task and checkout to what they were |
| P1-9 a relative `PATH` entry | Fixed: absolute directories only, and the same for `GH_CONFIG_DIR` and `XDG_CONFIG_HOME`. `a_queue_is_read_in_the_project_with_no_token_of_tervins_and_partial_output_is_not_an_answer` |
| P1-10 the GitHub read understated | Fixed: the sentence by the button and SECURITY.md name the account-wide searches and the optional reads; a project below its repository's top is refused |
| P1-11 "not in this Task's changes" | Fixed: it says Tervin could not place it |
| P2-1 the lineage outlives an approval | Fixed: scoped by `approved_at`, in the same test as P1-3 |
| P2-2 unreadable findings stop the step | Fixed: said as "not read". `findings_that_cannot_be_read_are_said_and_are_not_called_a_blocking_one` |
| P2-3 the counts of an incomplete search | Fixed in the words |
| P2-4 a finding on a finished Task | Fixed in `add_finding`'s transaction. `a_finding_is_not_added_to_a_task_that_finished_meanwhile` |
| P2-5 a dropped finding returns | Fixed: compared by path, line, side and text |
| P2-6 Duplicate on an imported Task | Fixed: the link is left out. `leaves_out_the_link_of_an_imported_tasks_criterion_which_the_host_would_refuse` |
| P2-7 an unreadable `spec.md` at import | Fixed: refused |
| P2-8 `SC-001draft` | Fixed, with P2-7 in `an_import_links_each_new_task_to_the_criteria_its_line_names_and_they_can_be_ticked` |
| P3-1, P3-2 task lines | Corrected |
