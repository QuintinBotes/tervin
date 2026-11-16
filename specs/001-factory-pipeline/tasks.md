# Tasks: Tervin as the factory surface

**Input**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and must be watched failing first. A test needing `git` or `python3` returns
early with the reason when it is absent.

**Gate**: T002 writes `review-gate.md` and runs the adversarial review (read-only Codex, `codex exec
--sandbox read-only`, allowed by the owner on 2026-11-14) before every `[REVIEW]` task: the board
schema step, the new and reshaped IPC, the gate runner and the gate runs' Ledger rows.

**IPC rule**: a new or reshaped command lands in the same commit as its first `invoke()` caller, as
`ipc.registered.test.ts` and `exports.reachable.test.ts` require, so a `[REVIEW]` host task whose
caller is a `[UI: after 048 phase N]` task commits with it.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [ ] T001 Fixtures, no behaviour: `crates/block-engine/tests/fixtures/speckit/` holding a feature whose `spec.md` is the unfilled template, one with two `[NEEDS CLARIFICATION: ...]` markers and a `## Clarifications` session answering one, and a `tasks.md` with Setup, Foundational, two story phases, `[P]` markers, a `(depends on T012, T013)` tail, a Convergence phase, a `T1000` line and one line the grammar cannot read; two fake gate tools as shell scripts in `crates/tervin-app/tests/support/gates/` (one exits 0 with JSON, one exits 1); new `crates/tervin-app/tests/{speckit,factory_loop}.rs`, each compiling with zero tests.

## Phase 2: Foundational

- [ ] T002 Write `specs/001-factory-pipeline/review-gate.md` and run the adversarial review before every `[REVIEW]` task. The brief covers: (a) the board step adding `tasks.speckit_feature`, `speckit_task_id`, `issue_number` with a unique index on `(project_root, speckit_feature, speckit_task_id)`, and the tables `project_gates` and `task_gates`; (b) `SpecSummary.source` and `.companions`; the new commands `speckit_import`, `tasks_md_save` (the second writer of a file a clone brought, after `spec_save`), `project_gates_list`, `project_gates_save`, `task_gates_run` and `task_file` (a Task and its criteria in one transaction, taking the project root it was invoked for and refusing a mismatch); (c) the gate runner: Tervin starting a configured process on a Task's branch after its Thread ends, with nobody at the keyboard, whether it passes Rules first (Q4), its environment, its time bound, and that the argv comes from Tervin's own data and never from a file in the repository; (d) gate runs as Runs with `task_id`, new `append_run` call sites, the actor word `<tool> (self-reported)` for a tool's verdict, and the rewrite of `crates/tervin-app/src/ledger.rs`'s "Two moments, and no others" header so it names every moment that exists. Record findings and resolutions in the same file.
- [ ] T003 [REVIEW] Failing tests in `crates/tervin-work/src/store.rs` (after T002): `a_board_file_before_the_speckit_step_upgrades_and_every_task_reads_none_for_the_three_columns`, `two_tasks_with_one_feature_and_t_id_in_one_project_are_refused`, `the_same_t_id_in_two_features_is_two_tasks`, `gates_keep_their_position_order`, `a_gate_outcome_is_pass_fail_or_unverified_and_nothing_else`. Then the step as the next free `SCHEMA_VERSION`, the fields in `crates/tervin-work/src/model.rs`; the schema paragraph in `docs/ARCHITECTURE.md` in the same commit.

**Checkpoint**: the board can hold imported Tasks and gate outcomes; nothing writes them.

---

## Phase 3: User Story 1 - Spec-kit features in the Specs view (Priority: P1) MVP

- [ ] T004 [P] [US1] Failing unit tests in a new `crates/block-engine/src/speckit.rs`: `the_bold_header_lines_are_read_as_fields`, `stories_carry_their_title_priority_and_independent_test`, `fr_and_sc_lines_are_requirements_with_ids`, `every_needs_clarification_marker_is_one_open_question`, `a_marker_with_a_clarify_answer_is_resolved_and_one_without_stays_open`, `a_spec_equal_to_the_template_reads_template_not_filled_in`, `every_line_it_cannot_classify_is_kept_in_raw`, `two_directories_sharing_a_number_are_two_features_keyed_by_directory`. Then the reader for `specs/NNN-*/{spec,plan,tasks}.md` and `checklists/*.md`; `no_route_here_writes_or_runs_anything` in `crates/block-engine/src/workspace_dir.rs` gains `speckit.rs` in its scan; the module named in `docs/ARCHITECTURE.md` in the same commit (`docs.cratemap.test.ts`).
- [ ] T005 [US1] Failing test inline in `speckit.rs`: `this_repositorys_specs_parse_with_one_feature_per_directory_and_change_no_byte` (reads every `specs/NNN-*/` in the tree, compares a hash of the directory before and after; SC-003).
- [ ] T006 [REVIEW] [US1] Failing tests in `crates/tervin-app/tests/speckit.rs` (after T002): `spec_list_lists_tervin_specs_first_then_speckit_features`, `a_speckit_row_carries_source_and_its_companions_present_or_absent`, `a_fresh_speckit_spec_reads_zero_of_n_criteria_from_its_sc_lines`, `a_criterion_marked_by_hand_is_met_and_says_marked_by_the_person`. Then `spec_list` gains the second source in `crates/tervin-app/src/work.rs`; `SpecSummary.source` and `.companions` in `work.rs` and `api.ts`. Commits with T007.
- [ ] T007 [US1] [UI: after 048 phase 4] Failing tests in `ui/src/surfaces/specs/specs.dom.test.tsx`: `a_speckit_row_draws_path_title_status_and_its_meta`, `a_feature_without_a_plan_says_no_plan_yet`, `each_open_question_is_one_amber_section_with_resolve`, `the_resolve_sub_says_approve_names_the_text_on_disk_once_nothing_is_open`, `nothing_in_a_speckit_row_can_act_but_a_launch`. Then the rows in the Specs view inside Board (048 T061).

---

## Phase 4: User Story 2 - tasks.md becomes Board Tasks (Priority: P1)

- [ ] T008 [P] [US2] Failing unit tests in `crates/block-engine/src/speckit.rs`: `a_task_line_yields_t_id_marker_story_and_text`, `the_phase_is_the_nearest_preceding_phase_heading`, `a_depends_on_tail_is_parsed_and_removed_from_the_text`, `a_convergence_tail_is_parsed_not_raw`, `a_t1000_line_is_read` (SC-004), `an_unreadable_line_is_raw_and_counted_and_no_task_is_guessed`, `a_ticked_line_reads_ticked_for_x_and_capital_x`. Then the `tasks.md` grammar of spec-kit 1.3.0.
- [ ] T009 [REVIEW] [US2] Failing tests in `crates/tervin-app/tests/speckit.rs` (after T002): `import_creates_one_task_per_line_with_phase_story_and_marker`, `a_second_import_creates_nothing_and_answers_replayed` (SC-004), `a_story_task_takes_its_story_title_and_independent_test_from_spec_md`, `the_card_description_opens_with_nnn_t_id_and_story`, `task_key_is_still_minted`. Then `speckit_import` in `work.rs`, registered in `lib.rs` with an `api.ts` wrapper, its result carrying `replayed` in both languages. Commits with T013.
- [ ] T010 [US2] Failing tests in `crates/tervin-work/src/store.rs`: `a_successor_moved_to_in_progress_before_its_dependency_is_done_is_refused_with_t014_waits_on_t012_t013`, `an_earlier_phase_that_is_not_parallel_is_a_dependency`, `a_parallel_task_in_an_earlier_phase_does_not_block`, `the_transition_table_is_unchanged`. Then the guard in `Board::move_task` beside `refuse_pending_verdict_departure` (FR-004).
- [ ] T011 [REVIEW] [US2] Failing tests in `crates/tervin-app/tests/speckit.rs` (after T002): `save_writes_x_on_one_line_and_leaves_every_other_byte`, `nothing_is_written_until_save_names_tasks_md`, `a_task_done_on_the_board_with_an_unticked_line_reads_the_conflict`. Then `tasks_md_save` in `work.rs` (a confined path under `specs/NNN-*/`, written only on the press), registered with an `api.ts` wrapper. Commits with T013.
- [ ] T012 [US2] Failing test in `crates/tervin-app/tests/speckit.rs`: `a_tasks_md_line_edited_outside_tervin_is_drawn_beside_its_task_as_a_conflict_and_nothing_is_merged`. Then the comparison on read.
- [ ] T013 [US2] [UI: after 048 phase 4] Failing tests in `ui/src/surfaces/specs/specs.dom.test.tsx` and `ui/src/surfaces/board/board.dom.test.tsx`: `import_tasks_files_the_lines_and_says_how_many_were_not_imported`, `a_tick_conflict_reads_tasks_md_says_unticked_board_says_done`, `save_tasks_md_is_one_press_naming_the_file`, `a_refused_drop_draws_the_waits_on_sentence_in_the_column_header`. Then the import and Save actions in the Specs view and the refusal on the card's drop.

---

## Phase 5: User Story 3 - Issues linked both ways (Priority: P2)

- [ ] T014 [P] [US3] Failing unit tests in a new `crates/tervin-app/src/issues.rs`: `the_title_is_nnn_t_id_and_the_description`, `the_body_holds_the_line_verbatim_the_phase_the_story_and_its_test`, `blocked_by_is_written_only_for_a_dependency_with_a_known_number`, `the_trailer_is_read_back_by_the_parser`, `dedupe_needs_both_the_feature_number_and_the_t_id`, `a_second_features_t001_is_not_skipped`, `labels_are_speckit_the_feature_and_the_story`. Then the pure composition; named in `docs/ARCHITECTURE.md`.
- [ ] T015 [US3] [BLOCKED: spec 015 T011] Failing tests against 015's loopback fixture, then "Create issues" sending one issue per Task with none through `tervin-connect`'s `create_issue`, behind a sheet naming `remote_web_url`'s destination and every body before anything is sent; `issue_number` recorded. `tervin-connect` does not exist.
- [ ] T016 [US3] [BLOCKED: spec 015 T014] `an_issue_closed_on_github_draws_closed_on_github_and_the_card_does_not_move`, from 015's poll.
- [ ] T017 [US3] [BLOCKED: spec 013 T033] Launchpad's "Make a Task" files through US6's `task_file` with the issue number recorded; nothing is sent on that path.

---

## Phase 6: User Story 4 - The loop runs from one card (Priority: P1)

- [ ] T018 [REVIEW] [US4] Failing tests in `crates/tervin-app/tests/factory_loop.rs` (after T002): `gates_run_in_order_on_the_threads_branch_after_it_ends`, `a_failing_gate_stops_the_sequence_and_the_card_reads_stopped_at_the_gate`, `a_gate_tool_not_on_path_reads_not_installed_or_unproven_and_the_loop_stops`, `a_tools_verdict_tervin_did_not_observe_running_is_reported_not_passed`, `tests_are_observed_only_from_a_test_summary_or_test_completed`, `the_argv_comes_from_project_gates_and_never_from_the_repository`. Then `crates/tervin-app/src/gates.rs` writing `task_gates`, through Rules first as Q4 settles; `project_gates_list`, `project_gates_save` and `task_gates_run` registered with `api.ts` wrappers; `tervin_core::binaries` resolving each tool. Name the module in `docs/ARCHITECTURE.md`. Commits with T023.
- [ ] T019 [REVIEW] [US4] Failing tests in `crates/tervin-app/tests/factory_loop.rs` (after T002): `every_gate_run_is_a_run_with_its_task_id_and_its_gate_arm`, `a_tools_run_carries_the_actor_word_tool_self_reported`, `no_row_claims_a_gate_tervin_did_not_hold`, `the_verdict_is_a_verdicts_row_and_not_a_ledger_row`. Then the Runs through new `append_run` call sites in `gates.rs` and the rewritten `ledger.rs` header as T002 settled (FR-011).
- [ ] T020 [US4] Failing test in `crates/tervin-app/tests/factory_loop.rs`: `send_back_from_a_failed_gate_composes_a_context_bundle_from_its_findings`, and, for a Task whose Thread is gone, `the_note_is_written_and_the_card_returns_to_ready_for_agent`. Then Send back from a stopped gate through spec 028's `ContextBundle`.
- [ ] T021 [US4] Failing test `a_feature_reaches_a_merged_branch_without_leaving_tervin_on_a_fake_host_and_fake_gates` in `crates/tervin-app/tests/factory_loop.rs` (SC-001, SC-002): the ACP fixture peer over a real pipe, the card walking Backlog to done through `in_progress` and `in_review`, Approve squashing as `task_verdict` does today, and one Ledger row per step with its observer. When spec 013's queue lands, the same test goes through it.
- [ ] T022 [US4] [UI: after 048 phase 4] Failing tests in `ui/src/surfaces/board/board.dom.test.tsx`: `a_gate_row_draws_the_tools_result_as_the_tools_beside_what_tervin_observed`, `a_stopped_card_names_the_gate_and_offers_send_back`, `card_meta_draws_each_element_only_when_measured`. Then the gate rows on 048's card.
- [ ] T023 [US4] [UI: after 048 phase 6] Failing test `the_gate_list_is_ordered_and_each_row_says_whether_its_tool_was_found` in `ui/src/surfaces/settings/settings.dom.test.tsx`; the per-project gate list in Settings, Advanced.
- [ ] T024 [US4] [BLOCKED: spec 002] The route sentence before the launch. 002 is unbuilt.
- [ ] T025 [US4] [BLOCKED: spec 008] A launch into a container. 008 is unbuilt.
- [ ] T026 [US4] [BLOCKED: spec 013 T015] Approve hands the branch to 013's merge queue, and the PR is 013 US5's.
- [ ] T027 [US4] [BLOCKED: specs 018, 019, 020, 021, 022] Each tool's own gate kind (Orbit, Warden, review-voice, Unknot, circuit breaker) with its own result shape; until each lands, a tool is a `tool` gate whose exit and first line are all Tervin reads, and its row says "reported".

---

## Phase 7: User Story 5 - Spec-kit commands on every host (Priority: P2)

- [ ] T028 [US5] Failing tests in `crates/tervin-app/tests/task_launch.rs`: `a_thread_launched_on_a_features_task_carries_specify_feature_directory_and_no_persist`, `a_task_from_tervin_specs_carries_neither`, `no_feature_json_exists_after_the_thread_ends`. Then the two variables in `LaunchConfig.env` from `task_launch` in `work.rs` (FR-009); Tervin never runs `specify workflow run`.
- [ ] T029 [US5] [BLOCKED: spec 003] A Muse Thread with `--trust-workspace` passed only after the workspace's `.agents/`, `.muse/hooks.json` and `AGENTS.md` bytes were consented. No Muse adapter exists.
- [ ] T030 [US5] [BLOCKED: spec 004 US3] The spec-kit skills per host in Settings' inventory, each as that host reports it. 004 has a spec only.

---

## Phase 8: User Story 6 - Add task from the Board (Priority: P2)

- [ ] T031 [REVIEW] [US6] Failing tests in `crates/tervin-app/tests/speckit.rs` (after T002): `task_file_creates_a_task_and_its_criteria_in_one_transaction`, `a_criteria_write_that_fails_leaves_no_half_made_task`, `a_root_other_than_the_one_invoked_for_is_refused`. Then `task_file` in `work.rs` with an `api.ts` wrapper, closing the two items at `docs/superpowers/TODO.md:250` (and its stale `role_*` sentence) in the same commit. Commits with T032.
- [ ] T032 [US6] [UI: after 048 phase 4] Failing tests in `ui/src/components/newtask.dom.test.tsx`: `new_task_files_a_title_and_two_criteria_none_met`, `the_spec_select_lists_spec_list_and_the_role_select_lists_role_list`, `a_failed_file_leaves_no_card_and_says_why`, `add_spec_stays_a_refusal`. Then the sheet on a Dialog from 048's "New task" (048 T060), filing through `task_file`.

---

## Phase 9: Documents

- [ ] T033 [P] `docs/ARCHITECTURE.md` names `speckit.rs`, `gates.rs`, `issues.rs`, the new tables and the Ledger's new moments, in the commits of T004, T014, T018 and T019.
- [ ] T034 [P] `docs/superpowers/TODO.md`: the items this spec closes, marked with the date in the commits that close them.

---

## Phase 10: Blocked on other specs

- [ ] T035 [BLOCKED: spec 032] The open question row's answer lands in 032's decision record. Until then a resolution is the `## Clarifications` bullet a person writes.
- [ ] T036 [BLOCKED: spec 019 and 023 US1] Traceability's test hop (`R -> C -> Task -> test`) and its tags "Met", "Open", "Observed passing".
- [ ] T037 [BLOCKED: spec 005 T018] The Role select in the New task sheet draws 005's `RoleTile`; until then the Role's name.
- [ ] T038 [BLOCKED: spec 012 T010] A proposed plan row carrying a Role; this spec reads it and adds none.
- [ ] T039 Use the loop on this repository (FR-013): import this tree's own `specs/` once T009 lands, and record what was imported and what was not in `specs/001-factory-pipeline/seen.md`.

---

## Phase 11: Owner questions

- [ ] T040 [BLOCKED: owner] Q1: wait for spec 015 US1's GitHub transport, or pull two calls into this spec? Default: wait (T015).
- [ ] T041 [BLOCKED: owner] Q2: a spec-kit Spec's criteria are its `SC-###` lines, or its acceptance scenarios? Default: the `SC-###` lines (T006).
- [ ] T042 [BLOCKED: owner] Q3: the New task sheet, the Launchpad list and the queue's `stopped` state are composed, not drawn. Default: composed, listed in 048's `seen.md`.
- [ ] T043 [BLOCKED: owner] Q4: does a gate run pass Rules before it starts? Default: yes, classified like a trigger's command; a `RequireApproval` waits for a person (T018).

---

## Phase 12: Gates

- [ ] T044 `cargo fmt`, `cargo clippy --workspace --all-targets`, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files.
- [ ] T045 `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record totals and the consistency tests bound (`docs.cratemap.test.ts` for T004, T014, T018; `ipc.registered.test.ts` for T006, T009, T011, T018, T031).
- [ ] T046 Real window, after 048 phase 4: open this repository, see its 48 features in the Specs view with their questions; import one feature's `tasks.md`; drag a successor and read the refusal; run a Task to a stopped gate and press Send back. Write what was and was not seen.

---

## Dependencies and execution order

- T001 first. T002 before every `[REVIEW]` task. T003 before T009, T018, T031.
- US1: T004 needs nothing; T005 after T004; T006 after T004 and T002; T007 after 048 phase 4.
- US2: T008 after T004; T009 after T003 and T008; T010 after T003; T011 after T009; T012 after T011; T013 after 048 phase 4.
- US3: T014 after T008; T015 and T016 after spec 015; T017 after spec 013.
- US4: T018 after T003; T019 after T018; T020 after T018; T021 after T019 and T020; T022 after 048 phase 4; T023 after 048 phase 6.
- US5: T028 after T009. US6: T031 after T003; T032 after 048 phase 4.

## Parallel opportunities

- T004 and T008 (the parser) beside the review; T014 (pure composition) beside the US2 tasks.
- T010 (the guard) beside T009.

## Implementation strategy

1. MVP: T001, T004, T005, then T002's review and T003, T006. This repository's features list in the Specs view.
2. Import and the dependency guard (T008 to T012).
3. The gate runner and its Ledger rows (T018 to T021): the loop on one card with today's squash.
4. `SPECIFY_*` and the one-call Task (T028, T031).
5. Every surface task once 048 phases 4 and 6 land; issues once 015 does; gates.
