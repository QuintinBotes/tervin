# Tasks: Review in full

**Input**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and must be watched failing first. Every git claim is tested on a real temporary
repository with real worktrees; a test needing `git` returns early with the reason when it is absent.

**Gate**: T002 writes `review-gate.md` and runs the adversarial review (read-only Codex, `codex exec
--sandbox read-only`, allowed by the owner on 2026-11-14) before every `[REVIEW]` task: the board
schema step, the new and reshaped IPC, and the queue's Ledger rows.

**IPC rule**: a new or reshaped command lands in the same commit as its first `invoke()` caller, as
`ipc.registered.test.ts` and `exports.reachable.test.ts` require, so a `[REVIEW]` host task whose
caller is a `[UI: after 048 phase N]` task commits with it.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [ ] T001 DEFERRED: the shared fixtures served `overlap.rs`, `merge_queue.rs` and `git_history.rs`, none of which was built (their reviews did not return GO); `pr_compose.rs`, the one built, carries its own real repository, board and ledger. Fixtures, no behaviour: in a new `crates/tervin-app/tests/support/repos.rs`, helpers that build a repository with `main` and two registry worktrees whose branches edit one file, a conflicted checkout, and a Task filed on each worktree in a real board file; two fake gate tools written as shell scripts into a temporary directory placed on `PATH` (one exits 0 with JSON, one exits 1); new `crates/tervin-app/tests/{overlap,merge_queue,git_history,pr_compose}.rs`, each compiling with zero tests.

## Phase 2: Foundational

- [x] T002 Write `specs/013-review-in-full/review-gate.md` and run the adversarial review before every `[REVIEW]` task. The brief covers: (a) `merge_queue (task_id, position, state, reason, rebased_tip, plan_id, enqueued_at, started_at, ended_at)` and `merge_gate_results (queue_id, tool, run_id, verdict, observed_exit, diff_hash)` as one board schema step, and a queue that survives a restart with a `merging` entry (it reads back `stopped` with "the app ended during this step", never `merged`); (b) the seventeen commands of FR-001, each confined by `confined_to_project` and taking no other path, and `git_rebase_run` writing a todo under the data directory and pointing `GIT_SEQUENCE_EDITOR` at a script that copies it, with `GIT_EDITOR=true`; (c) `ThreadClaim` and `GateReview` gaining `task_key`, `role_name`, `role_colour`, `runtime_name`, `tests`; (d) a queue step's Run with `task_id`, a new `append_run` call site, and the rewrite of `crates/tervin-app/src/ledger.rs`'s "Two moments, and no others" header so it names the five sites that exist and this one; (e) that no command passes `--force` and none commits, pushes or resolves without a press. Record findings and resolutions in the same file. Done 2026-11-19 as two reviews rather than one `review-gate.md`: the plan's "Protected surfaces, as built from 2026-11-19" section, the briefs `docs/superpowers/plans/2026-11-19-013-review-brief-{ipc,ipc-round2,ipc-round3,queue}.txt`, and the verdicts verbatim in `reviews/` (IPC rounds 1 to 3: F GO in round 1, G GO in round 2, A to E NO-GO at round 3; queue round 1 NO-GO).
- [ ] T003 DEFERRED: the merge queue's review round 1 was NO-GO on the schema step, the Task's status while queued, the step and the Ledger moment (`reviews/queue-round1.md`: two squashes can bypass the rebase, a queued Task can be moved to Done or archived, a crash between git and SQLite is unreconciled, and an old TestSummary passes the tests gate). Taken out rather than given a cross-process claim and a reconciler; the tests gate needs a run on the rebased tree, which needs spec 001's `project_gates`. [REVIEW] Failing tests in `crates/tervin-work/src/store.rs` (after T002): `a_board_file_before_the_queue_step_upgrades_with_an_empty_queue`, `positions_are_unique_and_follow_approval_order`, `a_fan_out_entry_holds_its_plan_id_and_one_position`, `a_merging_entry_read_after_a_restart_is_stopped_and_says_why`. Then `merge_queue` and `merge_gate_results` as the next free `SCHEMA_VERSION`, `QueueRow` and `GateRow` in `crates/tervin-work/src/model.rs`; the schema paragraph in `docs/ARCHITECTURE.md` in the same commit.

**Checkpoint**: the queue can be stored; nothing writes to it.

---

## Phase 3: User Story 1 - Overlap and conflicts (Priority: P1) MVP

- [x] T004 [P] [US1] Failing unit tests in a new `crates/git-service/src/conflict.rs`: `one_block_yields_ours_and_theirs`, `a_diff3_block_also_yields_the_base`, `ours_theirs_both_or_edited_text_produce_exact_bytes`, `a_binary_file_is_whole_file_ours_or_theirs_and_no_block_is_parsed`, `an_unterminated_marker_is_refused_and_the_file_is_untouched`. Then the pure parser and the patch it produces; named in `docs/ARCHITECTURE.md` in the same commit (`docs.cratemap.test.ts`). Built 2026-12-10, with round 3's findings fixed.
- [x] T005 [US1] Failing tests inline in `crates/git-service/src/lib.rs`: `conflicts_lists_every_conflicted_path_with_its_blocks`, `choosing_theirs_writes_through_apply_patch_and_stage_and_leaves_no_conflicted_path`, `continue_runs_the_operation_status_names`, `abort_restores_head_and_another_worktree_is_unchanged`, `a_refusal_returns_gits_own_words`. Then `conflicts`, `resolve_block`, `operation_continue` and `operation_abort` (`rebase` or `merge` per `status().operation_in_progress`), with `GIT_TERMINAL_PROMPT=0`. Built 2026-12-10: the operations are in `conflict.rs`, with their tests in `lib.rs`.
- [x] T006 [REVIEW] [US1] Failing tests in `crates/tervin-app/tests/overlap.rs` (after T002): `two_live_worktrees_changing_one_path_give_one_row_naming_both_tasks`, `a_shell_edit_no_event_recorded_is_still_found_and_the_row_says_per_git_status`, `a_worktree_the_registry_does_not_hold_is_never_read`, `a_thread_this_window_did_not_start_is_not_observed_running_and_never_stopped`. Then `overlap_report` in `crates/tervin-app/src/commands.rs` (`status` on the project and every registry worktree, intersected pairwise, resolved through `Task.worktree`), registered in `lib.rs` with an `api.ts` wrapper. Commits with T009. Built 2026-12-10 without the round 3 finding: a path git prints that is not UTF-8 is a refusal, named per checkout. The tests are in `tests/review_git.rs`.
- [x] T007 [REVIEW] [US1] Failing tests in `crates/tervin-app/tests/overlap.rs`: `a_conflict_made_by_two_agents_is_resolved_and_the_bytes_equal_the_chosen_sides` (SC-002), `continue_with_a_block_unresolved_is_refused_in_gits_words`. Then register `git_conflicts`, `git_resolve_block`, `git_operation_continue` and `git_operation_abort` with `api.ts` wrappers. Commits with T009. Built 2026-12-10; `git_resolve_block` is `git_resolve_conflict`, which also settles a whole file. The tests are in `tests/review_git.rs`.
- [x] T008 [REVIEW] [US1] Failing tests in `crates/tervin-app/tests/review_attribution.rs` and `task_verdict.rs` (after T002): `a_claim_names_the_task_key_the_role_and_the_runtime_resolved_host_side`, `a_gate_review_carries_the_tests_a_block_of_its_thread_reported`, `with_no_test_block_tests_is_null_and_never_zero`. Then `ThreadClaim` and `GateReview` gain `task_key`, `role_name`, `role_colour`, `runtime_name` and `tests` in `commands.rs`, `work.rs` and `api.ts`, resolved through `Task.thread_id` and `Task.role_id` (FR-003). Commits with T010. Built 2026-11-19 (`6b052196`); IPC piece G is GO in round 2. The tests are in `review_attribution.rs` and `task_verdict.rs`, plus `a_gate_review_names_the_runtime_last_recorded_and_the_current_role`; GateReview's runtime and tests are filled by `describe_review_gates` and labelled by source.
- [x] T009 [US1] [UI: after 048 phase 5] Failing tests in `ui/src/surfaces/review/review.dom.test.tsx`: `overlap_is_one_row_per_path_naming_both_tasks_and_its_observer`, `with_no_overlap_the_section_says_no_file_is_changed_in_more_than_one_live_checkout`, `a_conflict_block_offers_ours_theirs_both_and_edit`, `continue_and_abort_confirm_in_place_and_show_gits_words_on_refusal`, `with_no_conflict_conflicts_says_so_and_offers_nothing`. Then the Overlap and Conflicts sections in `ReviewSurface.tsx` as 048 T073 redraws it, reading `overlap_report` and `git_conflicts`. Built 2026-12-10; the tests are in `review.git.dom.test.tsx`.
- [x] T010 [US1] [UI: after 048 phase 5] Failing tests in `ui/src/surfaces/review/review.dom.test.tsx`: `the_verdict_sub_names_role_and_runtime_or_says_none_recorded`, `tests_are_drawn_only_from_an_observed_summary_else_no_test_run_observed`, `an_observed_gate_carries_the_amber_note_and_never_approved`. Then the sub in `VerdictBar.tsx` (048 T074) from the reshaped `GateReview`; nothing in `ui/src` guesses a Role. Built 2026-11-19 (`6b052196`), the first two tests in `review.verdict.dom.test.tsx`; the third is T044.
- [x] T011 [US1] [UI: after 048 phase 4] Failing test in `ui/src/surfaces/board/board.dom.test.tsx`: `a_card_draws_n_files_also_changed_by_role_on_key_from_the_same_overlap_report`. Then the badge on 048's card from `overlap_report`; the "overlap badge" absence in `useBoard.ts` goes (FR-005). Built 2026-12-10.
- [x] T012 [US1] [UI: after 048 phase 7] Failing test in `ui/src/components/threadpanel.dom.test.tsx`: `the_thread_panel_draws_one_overlap_line_from_the_same_report`. Then the line in `ThreadPanel.tsx`. Built 2026-12-10; the test is in `threadpanel.overlap.dom.test.tsx`.

---

## Phase 4: User Story 2 - Merge queue (Priority: P1)

- [ ] T013 DEFERRED: with the merge queue (T003); nothing else would call `rebase_onto` or `trial_merge`. [US2] Failing tests inline in `crates/git-service/src/lib.rs`: `rebase_onto_replays_the_branch_on_the_target_in_its_worktree`, `a_rebase_conflict_stops_and_returns_stdout_and_stderr`, `a_trial_merge_in_a_scratch_worktree_merges_nothing_into_main_and_is_removed`. Then `rebase_onto` and `trial_merge` (a scratch worktree by `add_worktree_from` from the target, removed on every path).
- [ ] T014 DEFERRED: the merge queue's review round 1 was NO-GO on the schema step, the Task's status while queued, the step and the Ledger moment (`reviews/queue-round1.md`: two squashes can bypass the rebase, a queued Task can be moved to Done or archived, a crash between git and SQLite is unreconciled, and an old TestSummary passes the tests gate). Taken out rather than given a cross-process claim and a reconciler; the tests gate needs a run on the rebased tree, which needs spec 001's `project_gates`. [REVIEW] [US2] Failing tests in `crates/tervin-app/tests/merge_queue.rs` (after T002): `with_an_empty_queue_approve_and_merge_squashes_at_once_and_the_row_reads_merged`, `two_approved_tasks_touching_one_file_never_squash_in_parallel` (SC-003), `the_second_is_rebased_on_the_first_before_its_squash`, `a_rebase_conflict_sets_stopped_with_conflict_in_the_sub_and_main_has_one_new_commit`, `resolving_and_pressing_merge_next_merges_the_second`, `the_squash_uses_the_rebased_tip_so_cleanup_keeps_nothing_by_mistake`, `queued_behind_names_the_shared_path_only_when_overlap_report_does`.
- [ ] T015 DEFERRED: the merge queue's review round 1 was NO-GO on the schema step, the Task's status while queued, the step and the Ledger moment (`reviews/queue-round1.md`: two squashes can bypass the rebase, a queued Task can be moved to Done or archived, a crash between git and SQLite is unreconciled, and an old TestSummary passes the tests gate). Taken out rather than given a cross-process claim and a reconciler; the tests gate needs a run on the rebased tree, which needs spec 001's `project_gates`. [REVIEW] [US2] Implement `crates/tervin-app/src/merge_queue.rs` under `AppState.verdicts`: Approve in `give_verdict` (`crates/tervin-app/src/work.rs`) records the verdict and appends; a step rebases, runs the gates, then `squash_for_verdict` with the rebased tip and `cleanup_approved`; register `merge_queue_list` and `merge_queue_next` with `api.ts` wrappers; the toast "Approved; queued at N behind {KEY}". Name the module in `docs/ARCHITECTURE.md`. Commits with T022. T014 passes.
- [ ] T016 DEFERRED: the merge queue's review round 1 was NO-GO on the schema step, the Task's status while queued, the step and the Ledger moment (`reviews/queue-round1.md`: two squashes can bypass the rebase, a queued Task can be moved to Done or archived, a crash between git and SQLite is unreconciled, and an old TestSummary passes the tests gate). Taken out rather than given a cross-process claim and a reconciler; the tests gate needs a run on the rebased tree, which needs spec 001's `project_gates`. [REVIEW] [US2] Failing tests in `crates/tervin-app/tests/merge_queue.rs` (after T002): `every_queue_step_is_a_run_with_its_task_id`, `a_run_says_observed_for_what_tervin_watched_and_never_enforced`, `a_verifier_reading_the_chain_finds_one_row_per_step`. Then the Run in `merge_queue.rs` through a new `append_run` call site, and the rewritten header of `crates/tervin-app/src/ledger.rs` as T002 settled.
- [ ] T017 DEFERRED: the merge queue's review round 1 was NO-GO on the schema step, the Task's status while queued, the step and the Ledger moment (`reviews/queue-round1.md`: two squashes can bypass the rebase, a queued Task can be moved to Done or archived, a crash between git and SQLite is unreconciled, and an old TestSummary passes the tests gate). Taken out rather than given a cross-process claim and a reconciler; the tests gate needs a run on the rebased tree, which needs spec 001's `project_gates`. [US2] Failing tests in `crates/tervin-app/tests/merge_queue.rs`: `the_tests_gate_is_observed_only_from_a_test_summary_or_test_completed`, `with_no_test_run_the_row_says_no_test_run_observed_and_does_not_pass`, `a_failed_test_summary_stops_the_entry_naming_tests`. Then the tests gate row in `merge_queue.rs`, writing `merge_gate_results` with the observed exit and diff hash.
- [ ] T018 DEFERRED: the merge queue's review round 1 was NO-GO on the schema step, the Task's status while queued, the step and the Ledger moment (`reviews/queue-round1.md`: two squashes can bypass the rebase, a queued Task can be moved to Done or archived, a crash between git and SQLite is unreconciled, and an old TestSummary passes the tests gate). Taken out rather than given a cross-process claim and a reconciler; the tests gate needs a run on the rebased tree, which needs spec 001's `project_gates`. [US2] Failing tests in `crates/tervin-app/tests/merge_queue.rs`: `a_fan_out_set_waits_on_n_of_m_sibling_verdicts`, `the_last_sibling_verdict_runs_one_trial_merge_in_filing_order`, `a_trial_conflict_stops_the_entry_naming_both_siblings_and_merges_nothing`, `no_scratch_worktree_remains_after_a_failed_trial`, `a_clean_trial_lands_the_siblings_one_at_a_time`, `a_reject_of_any_sibling_stops_the_entry_naming_it`. Then the fan-out entry keyed on `tasks.plan_id` (this closes spec 012 T036).
- [ ] T019 [US2] [BLOCKED: spec 001 FR-006] The project's configured tool gates in the queue step, read from 001's `project_gates` (one list; this spec adds none), each row "reported by {tool}, run {id}" beside the observed exit and diff hash, using the T001 fake tools. Test: `a_tool_gate_that_exits_one_stops_the_entry_with_the_gate_named_and_its_text_as_the_tools`. `project_gates` does not exist.
- [ ] T020 [US2] [BLOCKED: specs 019, 020, 022] Warden's `evaluateGate`, review-voice `review --base <target> --mode auto --json` in the rebased worktree, and `cb check-stop` read from its exit and first line together, each through T019's row shape. All three have a spec only; until each lands its row is an absence, never a pass.
- [ ] T021 DEFERRED: the merge queue's review round 1 was NO-GO on the schema step, the Task's status while queued, the step and the Ledger moment (`reviews/queue-round1.md`: two squashes can bypass the rebase, a queued Task can be moved to Done or archived, a crash between git and SQLite is unreconciled, and an old TestSummary passes the tests gate). Taken out rather than given a cross-process claim and a reconciler; the tests gate needs a run on the rebased tree, which needs spec 001's `project_gates`. [US2] [UI: after 048 phase 1] Failing test in `ui/src/design/tervin/stateglyph.dom.test.tsx`: `queued_merging_stopped_and_merged_each_draw_a_glyph_and_a_word_and_only_merging_moves`. Then the four states in 048's `StateGlyph` table.
- [ ] T022 DEFERRED: the merge queue's review round 1 was NO-GO on the schema step, the Task's status while queued, the step and the Ledger moment (`reviews/queue-round1.md`: two squashes can bypass the rebase, a queued Task can be moved to Done or archived, a crash between git and SQLite is unreconciled, and an old TestSummary passes the tests gate). Taken out rather than given a cross-process claim and a reconciler; the tests gate needs a run on the rebased tree, which needs spec 001's `project_gates`. [US2] [UI: after 048 phase 5] Failing tests in `ui/src/surfaces/review/review.dom.test.tsx`: `merge_next_is_enabled_only_when_the_head_is_queued_and_nothing_merges`, `a_stopped_entry_draws_gits_words_or_the_gate_named`, `each_gate_row_says_reported_by_its_tool_beside_what_tervin_observed`, `with_nothing_queued_the_section_says_how_an_entry_arrives`, `the_third_row_reads_branches_merge_one_at_a_time`. Then the merge queue section.

---

## Phase 5: User Story 3 - Graph and blame naming the agent (Priority: P2)

- [x] T023 [P] [US3] Failing tests inline in `crates/git-service/src/lib.rs`: `graph_lists_rev_list_parents_in_topo_order_capped_at_five_hundred`, `a_squash_merge_squash_made_is_attributed_by_its_trailer_and_an_external_commit_is_not`, `blame_porcelain_groups_lines_by_commit`. Then `graph` and `blame` with the cap's reason. Built 2026-12-10 in `history.rs`, with round 3's findings fixed.
- [ ] T024 DEFERRED: taken out at round 2 (`reviews/ipc-round2.md`, finding 6): reading the trailer as Tervin's would earn the palette's "committed through Tervin" badge for any commit whose message anyone typed it into; the badge's wording would have to change first. [US3] Failing test inline in `crates/tervin-app/src/commands.rs`: `git_log_reads_a_squash_tervin_made_as_tervins` (today every Tervin squash reads `external`, because nothing writes `Tervin-Session:`). Then `git_log` also keys on the `@tervin.invalid` trailer `merge_squash` writes.
- [x] T025 [REVIEW] [US3] Failing tests in `crates/tervin-app/tests/git_history.rs` (after T002): `a_lane_per_live_task_branch_is_labelled_key_role_on_runtime`, `blame_on_a_squashed_file_names_the_task_and_a_run_id`, `a_line_from_an_external_commit_reads_no_tervin_record_for_this_commit`. Then register `git_graph` and `git_blame_with_agent` with `api.ts` wrappers, joining each sha to a `SealedRun` where one exists. Commits with T026. Built 2026-12-10; the tests are in `tests/review_git.rs`.
- [x] T026 [US3] [UI: after 048 phase 5] Failing tests in `ui/src/surfaces/review/history.dom.test.tsx`: `the_graph_view_opens_from_the_palette_and_labels_each_lane`, `a_blame_row_routes_to_its_run_trace`. Then the Graph and Blame views inside Review. Built 2026-12-10.

---

## Phase 6: User Story 4 - Rebase and stashes (Priority: P2)

- [ ] T027 DEFERRED: built and tested in `6b69a0e3` (each test watched failing first) and taken out in `81f3594c`: IPC pieces D and E are NO-GO at round 3 (a replacement ref can change the range or the stash's content while the ids still match; pop and drop were already out). [P] [US4] Failing tests inline in `crates/git-service/src/lib.rs`: `the_rebase_plan_lists_target_to_branch_with_pick_for_each`, `dropping_the_middle_of_three_commits_leaves_two_and_no_trace_of_its_subject`, `the_command_line_shown_is_the_one_run`, `a_conflict_during_the_run_leaves_the_operation_for_conflicts`, `stash_list_show_apply_pop_and_drop_each_do_one_thing`. Then `rebase_plan`, `rebase_run` (the todo written under the data directory, `GIT_SEQUENCE_EDITOR` a script that copies it in, `GIT_EDITOR=true`), and the five stash functions.
- [ ] T028 DEFERRED: IPC pieces D and E are NO-GO at round 3 (T027). [REVIEW] [US4] Failing tests in `crates/tervin-app/tests/git_history.rs` (after T002): `a_rebase_plan_outside_a_confined_root_is_refused`, `a_stash_of_one_change_is_listed_shown_popped_and_gone`, `drop_without_the_confirm_flag_drops_nothing`. Then register `git_rebase_plan`, `git_rebase_run`, `git_stash_list`, `git_stash_show`, `git_stash_apply`, `git_stash_pop` and `git_stash_drop` with `api.ts` wrappers. Commits with T029.
- [ ] T029 DEFERRED: the Rebase and Stashes views read T028's commands. [US4] [UI: after 048 phase 5] Failing tests in `ui/src/surfaces/review/history.dom.test.tsx`: `each_rebase_row_offers_pick_squash_reword_and_drop_and_the_command_line_updates`, `run_on_a_conflict_opens_conflicts`, `drop_is_confirmed_in_place_like_revert_hunk`. Then the Rebase and Stashes views.

---

## Phase 7: User Story 5 - Pull requests and Launchpad (Priority: P2)

- [x] T030 [REVIEW] [US5] Failing tests in `crates/tervin-app/tests/pr_compose.rs` (after T002): `offline_pr_compose_holds_the_specs_title_and_the_traces_first_row`, `the_destination_is_parsed_from_the_remote_and_a_file_remote_is_named_as_such`, `pr_compose_makes_no_network_call` (the `OUTBOUND` sweep stays unchanged). Then `pr_compose` in `commands.rs` from `spec_read`, `run_trace_markdown` and `remote_web_url`, registered with an `api.ts` wrapper. Commits with T031. Built 2026-11-19 (`c88ed3f4`); IPC piece F is GO in round 1. `pr_compose_makes_no_network_call` holds it with a loopback proxy and an SSH command that would record a connection, and the `OUTBOUND` sweep passes unchanged.
- [x] T031 [US5] [UI: after 048 phase 5] Failing tests in `ui/src/surfaces/review/pullrequest.dom.test.tsx`: `the_draft_is_shown_in_full_with_sends_to_the_destination`, `with_no_github_connector_create_is_absent_and_the_sentence_names_spec_015`, `launchpad_says_it_needs_the_connector_and_lists_nothing`. Then the Pull requests and Launchpad views. Built 2026-11-19 (`c88ed3f4`) as a group in Review's Verdict band for the chosen Task, not as a palette-opened view (that placement is the owner's Q1, T037); the tests are in `review.verdict.dom.test.tsx`.
- [ ] T032 [US5] [BLOCKED: spec 015 US1] `pr_create` and `pr_read` over 015's `tervin-connect`, behind its sheet naming host, path and fields, against its loopback fixture (SC-005). The crate does not exist.
- [ ] T033 [US5] [BLOCKED: spec 015 US1 and US3] `launchpad_list` across the repositories 015 knows; Dispatch files a Task through spec 001 US3's import and sends nothing.
- [ ] T034 [US5] [BLOCKED: spec 026 US1] The publish path runs 026's publish-guard scan before Create. 026 has no plan.

---

## Phase 8: Documents

- [x] T035 [P] Move `docs/superpowers/TODO.md`'s phase 7 items for Review and the merge queue's missing conflict state as each lands, with the date, in the commit that lands it (FR-007). Done 2026-11-19: Phase 7 says what was built and taken out; the Pull requests and Launchpad lines say what is built and what is not observed. No line is marked done.
- [x] T036 [P] `docs/ARCHITECTURE.md`: the Review and git sections name `conflict.rs`, `merge_queue.rs`, the queue's tables and the Ledger's new moment, in the commits of T004, T015 and T016. Done for what landed: the taken-out `conflict.rs` and history functions, the widened `GateReview` and `ThreadClaim`, and `pr_compose`. `merge_queue.rs`, its tables and the Ledger's new moment were not built (T003).

---

## Phase 9: Owner questions

- [ ] T037 [BLOCKED: owner] Q1: where do the seven pages go once spec 048 removes Review's tab strip? Default: Overlap, the queue and Conflicts as sections of Review; Graph, Blame, Rebase, Stashes, Pull requests and Launchpad as views inside Review opened from the palette and from a change set.
- [ ] T038 [BLOCKED: owner] Q2: Approve and merge merges at once when the queue is empty, or every merge waits for Merge next? Default: at once, as the spec says.
- [ ] T039 [BLOCKED: owner] Q3: the queue's `stopped` state and the seven views are composed, not drawn. Default: composed, listed in 048's `seen.md`.
- [ ] T040 [BLOCKED: owner] Q4: is `gh` a second transport for Create, as spec 043 asks? Default: not in this spec.

- [ ] T044 [US1] DEFERRED: `an_observed_gate_carries_the_amber_note_and_never_approved` (split from T010). The note needs the gate arm of the Task's Runs, or a `permission.requested` with `interceptable: false`, carried on `GateReview`; that field is not in the reshape the IPC review covered, so it needs its own review round.

---

## Phase 10: Gates

- [ ] T041 DEFERRED: the coordinating session runs the four gates one at a time on the merged tree. Run here: `cargo +1.97.1 fmt`, `cargo clippy -p git-service -p tervin-app --all-targets -- -D warnings`, `pnpm typecheck`, `pnpm lint` and the NUL-byte sweep over the changed files, all clean. `cargo fmt`, `cargo clippy --workspace --all-targets`, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files.
- [ ] T042 DEFERRED: the coordinating session runs the four gates one at a time on the merged tree. `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record totals and the consistency tests bound (`docs.cratemap.test.ts` for T004 and T015, `ipc.registered.test.ts` for T006, T007, T008, T015, T025, T028, T030).
- [ ] T043 BLOCKED: observe in the real app; the screen was locked on 2026-11-19. Of what this describes only the Verdict sub and the pull-request draft were built; Overlap, the queue and Conflicts are deferred. Real window, after 048 phase 5, in a temporary repository: two agents edit one file in two worktrees; see Overlap and the card badge; approve both and watch the second rebase, conflict, stop; resolve in Conflicts; Merge next. Write what was and was not seen.

---

## Dependencies and execution order

- T001 first. T002 before every `[REVIEW]` task. T003 before T014.
- US1: T004 and T005 need nothing; T006 to T008 after T002 and T005; T009 and T010 after 048 phase 5; T011 after 048 phase 4; T012 after 048 phase 7.
- US2: T013 needs nothing; T014 to T016 after T003 and T013; T017 after T015; T018 after T017; T019 after spec 001's `project_gates`; T020 after 019, 020 and 022; T021 after 048 phase 1; T022 after 048 phase 5.
- US3: T023 and T024 need nothing; T025 after T023; T026 after 048 phase 5.
- US4: T027 needs nothing; T028 after T027; T029 after 048 phase 5.
- US5: T030 needs only T002; T031 after 048 phase 5; T032 and T033 after spec 015 US1; T034 after spec 026.

## Parallel opportunities

- T004, T005, T013, T023, T027 (each a separate group of `git-service` functions) beside the review.
- T024 (a fix to `git_log`) at any time.

## Implementation strategy

1. MVP: T001 to T007. Overlap is found and a conflict is resolved in Tervin.
2. The queue (T013 to T018): two approvals never squash in parallel.
3. Graph and blame (T023 to T025) with the `git_log` fix.
4. Rebase, stashes and the offline PR draft.
5. Every surface task once 048 phase 5 lands; gates.
