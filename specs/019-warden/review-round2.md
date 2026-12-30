# Review of the second branch, 2026-12-30

One read-only Codex review of the built diff (`batch-16...3d26da4e7`), before the branch was pushed. It answered
NO-GO with sixteen findings. "Fixed" means in the commit after it, with a test where one is named.

| # | Level | Finding | What was done |
| --- | --- | --- | --- |
| 1 | P1 | A pipeline that failed still passed where Warden said PASS and the summary named no failure | Fixed: both suites and the script must exit 0. `a_suite_that_exited_with_a_failure_stops_a_pass` |
| 2 | P1 | A branch whose `scripts/warden.mjs` is a link has another checkout tested | Fixed: not run. `a_script_that_is_a_link_to_another_checkouts_is_not_run`. A branch that rewrites the script or its own tests is not caught, as with every project check; plan.md says so |
| 3 | P1 | PASS from a CLI that then failed was used | Fixed. `a_pass_from_a_cli_that_then_fails_is_not_used`, and the same for coverage |
| 4 | P1 | A relative entry of PATH found `node` again in the project | Fixed: made absolute before the folder changes. No test: PATH is read once for the whole process |
| 5 | P2 | Usage could ask in another project than the one drawn | Fixed: the store that was drawn is sent and compared. `a_store_other_than_the_one_that_was_shown_is_not_asked` |
| 6 | P2 | An execution could open another checkout's Run | Fixed: only a Run of this checkout. The nested pipeline case was there before and is named in the code |
| 7 | P2 | A branch that did not merge changed the project's requirements in the store | Fixed: the queue ingests into a copy |
| 8 | P2 | The queue's read of `run.json` had no bound and could wait on a pipe | Fixed with the reader History uses. `a_summary_that_is_a_pipe_is_not_waited_on` |
| 9 | P2 | A set's fresh worktree has no `node_modules` | Not built. It holds for every project check, which runs there too, and the entry stops with the reason. docs/TESTING.md says the project's first check has to install |
| 10 | P2 | The Board offered **Run checks again** for Warden's check, which that does not run | Fixed: not offered. `offer_no_second_run_of_wardens_check_which_is_the_merge_queues` |
| 11 | P2 | `--e2e-reports` with the `e2e` step read an earlier lane's reports | Fixed: refused. The old `cargo.log` it also named was there before, and is removed now |
| 12 | P2 | A test passed only where `WARDEN_CLI` is set | Fixed: no store is said before no CLI |
| 13 | P2 | An older answer could replace a newer one | Fixed. `an_answer_asked_for_before_the_project_changed_is_dropped_also_after_a_return_to_it` |
| 14 | P3 | Three documents said every WARN stops | Fixed |
| 15 | P3 | The Review row knows Warden's check by its command | Now by its name and its command. A column of its own would be a schema change |
| 16 | P3 | A key Warden left out gave an empty line | Fixed: said. `an_answer_that_leaves_out_a_key_or_comes_before_a_failure_is_not_used` |

The full run for T033 found two more, which the review did not: the path audit in `work.rs` did not name
`spec_trace_warden`, and `quit_question` printed no result in libtest's form, so Warden refused the whole Rust log and
every queued merge of this repository would have stopped.
