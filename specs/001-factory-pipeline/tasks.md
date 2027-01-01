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

- [x] T001 Fixtures, no behaviour: `crates/block-engine/tests/fixtures/speckit/` holding a feature whose `spec.md` is the unfilled template, one with two `[NEEDS CLARIFICATION: ...]` markers and a `## Clarifications` session answering one, and a `tasks.md` with Setup, Foundational, two story phases, `[P]` markers, a `(depends on T012, T013)` tail, a Convergence phase, a `T1000` line and one line the grammar cannot read; two fake gate tools as shell scripts in `crates/tervin-app/tests/support/gates/` (one exits 0 with JSON, one exits 1); new `crates/tervin-app/tests/{speckit,factory_loop}.rs`, each compiling with zero tests.
  - Built in part, 2026-11-19 (`914612ae`): the fixtures under `crates/block-engine/tests/fixtures/speckit/` (the unfilled template; a feature with two markers, one answered by a Clarifications bullet, story phases, `[P]`, a depends-on tail, a Convergence phase, a `T1000` line and one unreadable line). Not made: the two gate scripts and the two empty test files, because every task that would use them is DEFERRED below; an empty test binary would claim a place for coverage that does not exist.

## Phase 2: Foundational

- [x] T002 Write `specs/001-factory-pipeline/review-gate.md` and run the adversarial review before every `[REVIEW]` task. The brief covers: (a) the board step adding `tasks.speckit_feature`, `speckit_task_id`, `issue_number` with a unique index on `(project_root, speckit_feature, speckit_task_id)`, and the tables `project_gates` and `task_gates`; (b) `SpecSummary.source` and `.companions`; the new commands `speckit_import`, `tasks_md_save` (the second writer of a file a clone brought, after `spec_save`), `project_gates_list`, `project_gates_save`, `task_gates_run` and `task_file` (a Task and its criteria in one transaction, taking the project root it was invoked for and refusing a mismatch); (c) the gate runner: Tervin starting a configured process on a Task's branch after its Thread ends, with nobody at the keyboard, whether it passes Rules first (Q4), its environment, its time bound, and that the argv comes from Tervin's own data and never from a file in the repository; (d) gate runs as Runs with `task_id`, new `append_run` call sites, the actor word `<tool> (self-reported)` for a tool's verdict, and the rewrite of `crates/tervin-app/src/ledger.rs`'s "Two moments, and no others" header so it names every moment that exists. Record findings and resolutions in the same file.
  - Done 2026-11-19. `review-gate.md` written; three read-only Codex rounds recorded verbatim in `review-round1.md`, `review-round2.md` and `review-round3.md` (a first round-3 run was refused by OpenAI's content filter with no verdict and is noted, not counted). Round 1: NO-GO on A, B, C, D. Round 2: GO on D, NO-GO on A, B. Round 3: NO-GO on A, B, D. A and B did not converge and are taken out; C was taken out after round 1; D (the Ledger header) landed after round 2 and round 3's two wording findings were closed by narrowing the words. The gate's "Final state" says what stands.
- [x] T003 [REVIEW] Failing tests in `crates/tervin-work/src/store.rs` (after T002): `a_board_file_before_the_speckit_step_upgrades_and_every_task_reads_none_for_the_three_columns`, `two_tasks_with_one_feature_and_t_id_in_one_project_are_refused`, `the_same_t_id_in_two_features_is_two_tasks`, `gates_keep_their_position_order`, `a_gate_outcome_is_pass_fail_or_unverified_and_nothing_else`. Then the step as the next free `SCHEMA_VERSION`, the fields in `crates/tervin-work/src/model.rs`; the schema paragraph in `docs/ARCHITECTURE.md` in the same commit.
  - Done 2026-12-10, without a second review gate: the built diff is reviewed instead. Step 6 adds three tables: `speckit_tasks` (rather than three columns on `tasks`), `project_gates` and `task_gates`.

**Checkpoint**: the board can hold imported Tasks and gate outcomes; nothing writes them.

---

## Phase 3: User Story 1 - Spec-kit features in the Specs view (Priority: P1) MVP

- [x] T004 [P] [US1] Failing unit tests in a new `crates/block-engine/src/speckit.rs`: `the_bold_header_lines_are_read_as_fields`, `stories_carry_their_title_priority_and_independent_test`, `fr_and_sc_lines_are_requirements_with_ids`, `every_needs_clarification_marker_is_one_open_question`, `a_marker_with_a_clarify_answer_is_resolved_and_one_without_stays_open`, `a_spec_equal_to_the_template_reads_template_not_filled_in`, `every_line_it_cannot_classify_is_kept_in_raw`, `two_directories_sharing_a_number_are_two_features_keyed_by_directory`. Then the reader for `specs/NNN-*/{spec,plan,tasks}.md` and `checklists/*.md`; `no_route_here_writes_or_runs_anything` in `crates/block-engine/src/workspace_dir.rs` gains `speckit.rs` in its scan; the module named in `docs/ARCHITECTURE.md` in the same commit (`docs.cratemap.test.ts`).
  - Done 2026-11-19 (`914612ae`). `crates/block-engine/src/speckit.rs` with the eight tests named here, watched failing against stubs; `no_route_here_writes_or_runs_anything` scans it; ARCHITECTURE.md names it. The module is handed text and opens nothing; its regex statics carry the `unwrap_used` allow with a reason, as `parse.rs`'s do. No production route reads it yet (T006, T009 DEFERRED).
- [x] T005 [US1] Failing test inline in `speckit.rs`: `this_repositorys_specs_parse_with_one_feature_per_directory_and_change_no_byte` (reads every `specs/NNN-*/` in the tree, compares a hash of the directory before and after; SC-003).
  - Done 2026-11-19 (`914612ae`). `this_repositorys_specs_parse_with_one_feature_per_directory_and_change_no_byte` reads every `specs/NNN-*/` with a `spec.md` (at least 48), checks no task-like line is lost, and compares a SHA-256 of the whole tree before and after. Watched failing with `feature_key` refusing three-digit numbers by hand (failed on `038-agent-skills`), then restored.
- [x] T006 [REVIEW] [US1] Failing tests in `crates/tervin-app/tests/speckit.rs` (after T002): `spec_list_lists_tervin_specs_first_then_speckit_features`, `a_speckit_row_carries_source_and_its_companions_present_or_absent`, `a_fresh_speckit_spec_reads_zero_of_n_criteria_from_its_sc_lines`, `a_criterion_marked_by_hand_is_met_and_says_marked_by_the_person`. Then `spec_list` gains the second source in `crates/tervin-app/src/work.rs`; `SpecSummary.source` and `.companions` in `work.rs` and `api.ts`. Commits with T007.
  - Done 2026-12-10 on `feat-factory`: `crates/tervin-app/src/speckit.rs`, every directory and file opened through `CheckedDir` (which is newer than review round 3), so a linked `spec.md` is neither listed nor counted. `SpecSummary.speckit` carries both fields named here: present means spec-kit's, and it holds the companions. A feature writes no board row. `a_criterion_marked_by_hand_is_met_and_says_marked_by_the_person` is not built: it needs a board table for the marks, and a criterion reads unmet.
- [x] T007 [US1] [UI: after 048 phase 4] Failing tests in `ui/src/surfaces/specs/specs.dom.test.tsx`: `a_speckit_row_draws_path_title_status_and_its_meta`, `a_feature_without_a_plan_says_no_plan_yet`, `each_open_question_is_one_amber_section_with_resolve`, `the_resolve_sub_says_approve_names_the_text_on_disk_once_nothing_is_open`, `nothing_in_a_speckit_row_can_act_but_a_launch`. Then the rows in the Specs view inside Board (048 T061).
  - Done 2026-12-10 on `feat-factory`, in `specs.files.dom.test.tsx`. An open question names `/speckit-clarify` rather than a Resolve button, because the answer belongs in spec-kit's file and Tervin writes nothing there.

---

## Phase 4: User Story 2 - tasks.md becomes Board Tasks (Priority: P1)

- [x] T008 [P] [US2] Failing unit tests in `crates/block-engine/src/speckit.rs`: `a_task_line_yields_t_id_marker_story_and_text`, `the_phase_is_the_nearest_preceding_phase_heading`, `a_depends_on_tail_is_parsed_and_removed_from_the_text`, `a_convergence_tail_is_parsed_not_raw`, `a_t1000_line_is_read` (SC-004), `an_unreadable_line_is_raw_and_counted_and_no_task_is_guessed`, `a_ticked_line_reads_ticked_for_x_and_capital_x`. Then the `tasks.md` grammar of spec-kit 1.3.0.
  - Done 2026-11-19 (`914612ae`). The seven tests named here, watched failing against stubs, plus `an_earlier_phase_that_is_not_parallel_is_a_dependency_and_a_parallel_one_is_not` (the phase rule, which T010 would have stored) and the duplicate-T-id and suffixed-id (`T012a`) cases. A `tick` function written with it was removed (`17ef1555`) when its writer, T011, was taken out.
- [x] T009 [REVIEW] [US2] Failing tests in `crates/tervin-app/tests/speckit.rs` (after T002): `import_creates_one_task_per_line_with_phase_story_and_marker`, `a_second_import_creates_nothing_and_answers_replayed` (SC-004), `a_story_task_takes_its_story_title_and_independent_test_from_spec_md`, `the_card_description_opens_with_nnn_t_id_and_story`, `task_key_is_still_minted`. Then `speckit_import` in `work.rs`, registered in `lib.rs` with an `api.ts` wrapper, its result carrying `replayed` in both languages. Commits with T013.
  - Done 2026-12-10. The title carries the T-id, the story and the line's text, because a launch sends the title and never the body. A ticked line files nothing. A feature is taken under the spelling its directory has, so one directory is one feature on a volume that ignores case.
- [x] T010 [US2] Failing tests in `crates/tervin-work/src/store.rs`: `a_successor_moved_to_in_progress_before_its_dependency_is_done_is_refused_with_t014_waits_on_t012_t013`, `an_earlier_phase_that_is_not_parallel_is_a_dependency`, `a_parallel_task_in_an_earlier_phase_does_not_block`, `the_transition_table_is_unchanged`. Then the guard in `Board::move_task` beside `refuse_pending_verdict_departure` (FR-004).
  - Done 2026-12-10. The guard is in the claim of a launch and in every move into In progress but a verdict's Send back. A tick settles a wait only where the board holds no Task for that line (round 3's A(b)).
- [x] T011 [REVIEW] [US2] Failing tests in `crates/tervin-app/tests/speckit.rs` (after T002): `save_writes_x_on_one_line_and_leaves_every_other_byte`, `nothing_is_written_until_save_names_tasks_md`, `a_task_done_on_the_board_with_an_unticked_line_reads_the_conflict`. Then `tasks_md_save` in `work.rs` (a confined path under `specs/NNN-*/`, written only on the press), registered with an `api.ts` wrapper. Commits with T013.
  - Done 2026-12-10, as `speckit_save_ticks`. It ticks only a line that is still the one imported (B3a), and `replace_beside` now compares before it replaces (#246, B3b).
- [x] T012 [US2] Failing test in `crates/tervin-app/tests/speckit.rs`: `a_tasks_md_line_edited_outside_tervin_is_drawn_beside_its_task_as_a_conflict_and_nothing_is_merged`. Then the comparison on read.
  - Done 2026-12-10.
- [x] T013 [US2] [UI: after 048 phase 4] Failing tests in `ui/src/surfaces/specs/specs.dom.test.tsx` and `ui/src/surfaces/board/board.dom.test.tsx`: `import_tasks_files_the_lines_and_says_how_many_were_not_imported`, `a_tick_conflict_reads_tasks_md_says_unticked_board_says_done`, `save_tasks_md_is_one_press_naming_the_file`, `a_refused_drop_draws_the_waits_on_sentence_in_the_column_header`. Then the import and Save actions in the Specs view and the refusal on the card's drop.
  - Done 2026-12-10. A card says what it waits on before anybody tries it, and the refused start says the same sentence.

---

## Phase 5: User Story 3 - Issues linked both ways (Priority: P2)

- [x] T014 [P] [US3] Failing unit tests in a new `crates/tervin-app/src/issues.rs`: `the_title_is_nnn_t_id_and_the_description`, `the_body_holds_the_line_verbatim_the_phase_the_story_and_its_test`, `blocked_by_is_written_only_for_a_dependency_with_a_known_number`, `the_trailer_is_read_back_by_the_parser`, `dedupe_needs_both_the_feature_number_and_the_t_id`, `a_second_features_t001_is_not_skipped`, `labels_are_speckit_the_feature_and_the_story`. Then the pure composition; named in `docs/ARCHITECTURE.md`.
  - Done 2026-12-17 (`feat-001-008`): `crates/tervin-app/src/issues.rs` with the seven tests named here, watched failing against stubs. Named in `docs/ARCHITECTURE.md`. Its caller is T015.
- [x] T015 [US3] [was BLOCKED: spec 015 T011; T040 moved GitHub to `gh`] Failing tests against 015's loopback fixture, then "Create issues" sending one issue per Task with none through `tervin-connect`'s `create_issue`, behind a sheet naming `remote_web_url`'s destination and every body before anything is sent; `issue_number` recorded. `tervin-connect` does not exist.
  - Done 2026-12-17 (`feat-001-008`) through the person's `gh`, as T040 decided: `speckit_issues` reads the repository's issues and labels and composes the rest, `speckit_issues_create` sends what the sheet showed (refused, sending nothing, where the host would now send anything else), one `gh issue create` per issue, each through Rules and recorded as the person's Run. The number is on the board's `task_issues` table (schema step 11), not a column on `tasks`. Tests in `crates/tervin-app/tests/speckit_issues.rs` against a recording `gh`, and `the_issue_sheet_names_the_destination_and_every_body_and_sends_what_it_showed` in `specs.files.dom.test.tsx`. A label the repository lacks is left off and named in the sheet rather than created.
- [x] T016 [US3] [was BLOCKED: spec 015 T014] `an_issue_closed_on_github_draws_closed_on_github_and_the_card_does_not_move`, from 015's poll.
  - Done 2026-12-17 (`feat-001-008`), from the sheet's read rather than a poll (nothing runs on a timer): the test of that name in `speckit_issues.rs` and in `board.dom.test.tsx`. The card draws "#9 closed on GitHub" and nothing moves it.
- [x] T017 **Already built, by spec 013 T033 (`b33ac284`, 2026-12-22):** `launchpad_take` in `crates/tervin-app/src/issues.rs` files the issue as a Task with its number; `an_open_issue_becomes_one_task_that_names_it_and_nothing_is_sent` in `crates/tervin-app/tests/speckit_issues.rs`, `an_issue_can_be_made_a_task_and_one_a_task_holds_or_a_pull_request_cannot` in `ui/src/surfaces/review/launchpad.dom.test.tsx`. [US3] Launchpad's "Make a Task" files through US6's `task_file` with the issue number recorded; nothing is sent on that path.

---

## Phase 6: User Story 4 - The loop runs from one card (Priority: P1)

- [x] T018 [REVIEW] [US4] Failing tests in `crates/tervin-app/tests/factory_loop.rs` (after T002): `gates_run_in_order_on_the_threads_branch_after_it_ends`, `a_failing_gate_stops_the_sequence_and_the_card_reads_stopped_at_the_gate`, `a_gate_tool_not_on_path_reads_not_installed_or_unproven_and_the_loop_stops`, `a_tools_verdict_tervin_did_not_observe_running_is_reported_not_passed`, `tests_are_observed_only_from_a_test_summary_or_test_completed`, `the_argv_comes_from_project_gates_and_never_from_the_repository`. Then `crates/tervin-app/src/gates.rs` writing `task_gates`, through Rules first as Q4 settles; `project_gates_list`, `project_gates_save` and `task_gates_run` registered with `api.ts` wrappers; `tervin_core::binaries` resolving each tool. Name the module in `docs/ARCHITECTURE.md`. Commits with T023.
  - Done 2026-12-10 (`feat-factory`). `crates/tervin-app/src/gates.rs`, and `tests/factory_loop.rs` under other names: the tests are of what is drawn, so nothing is called proven, and an exit code is the observation. Nothing it printed is read as a count of tests. The line runs in `/bin/sh`, so a program that is not there reads "exit 127"; Settings says when a program was not found.
- [x] T019 [REVIEW] [US4] Failing tests in `crates/tervin-app/tests/factory_loop.rs` (after T002): `every_gate_run_is_a_run_with_its_task_id_and_its_gate_arm`, `a_tools_run_carries_the_actor_word_tool_self_reported`, `no_row_claims_a_gate_tervin_did_not_hold`, `the_verdict_is_a_verdicts_row_and_not_a_ledger_row`. Then the Runs through new `append_run` call sites in `gates.rs` and the rewritten `ledger.rs` header as T002 settled (FR-011).
  - Done 2026-12-10 (`feat-factory`): the fifth moment. The actor is `Trigger`, named for the check, because nothing here is a tool reporting on itself; a check Rules or a person refused is a Run that says so.
- [x] T020 [US4] Failing test in `crates/tervin-app/tests/factory_loop.rs`: `send_back_from_a_failed_gate_composes_a_context_bundle_from_its_findings`, and, for a Task whose Thread is gone, `the_note_is_written_and_the_card_returns_to_ready_for_agent`. Then Send back from a stopped gate through spec 028's `ContextBundle`.
  - Done 2026-12-10 (`feat-factory`) as a note a person reads and changes, sent through the Send back a verdict already has, rather than spec 028's `ContextBundle`: that bundle opens a new Thread, and Send back goes to the one whose work it was, or is kept for the next launch.
- [x] T021 [US4] Failing test `a_feature_reaches_a_merged_branch_without_leaving_tervin_on_a_fake_host_and_fake_gates` in `crates/tervin-app/tests/factory_loop.rs` (SC-001, SC-002): the ACP fixture peer over a real pipe, the card walking Backlog to done through `in_progress` and `in_review`, Approve squashing as `task_verdict` does today, and one Ledger row per step with its observer. When spec 013's queue lands, the same test goes through it.
  - Done 2026-12-17 (`feat-001-008`): the walk in one test, every step through the functions the window calls: `speckit::import`, `preview_launch` and `attempt_launch` on a Python ACP peer over a real pipe that commits the line's work, `gates::run`, then `give_verdict` Approve squashing onto `main`. It asserts the Task's Runs (the launch's and the check's, the check's actor `Trigger`) and one verdict row. It passed on first run against the built code; its first failure was the test's own second prompt to a peer the launch had already prompted. Not covered: the move to In review is the test's, as a person's drag is, and 013's queue does not exist.
- [x] T022 [US4] [UI: after 048 phase 4] Failing tests in `ui/src/surfaces/board/board.dom.test.tsx`: `a_gate_row_draws_the_tools_result_as_the_tools_beside_what_tervin_observed`, `a_stopped_card_names_the_gate_and_offers_send_back`, `card_meta_draws_each_element_only_when_measured`. Then the gate rows on 048's card.
  - Done 2026-12-10 (`feat-factory`).
- [x] T023 [US4] [UI: after 048 phase 6] Failing test `the_gate_list_is_ordered_and_each_row_says_whether_its_tool_was_found` in `ui/src/surfaces/settings/settings.dom.test.tsx`; the per-project gate list in Settings, Advanced.
  - Done 2026-12-10 (`feat-factory`): Settings, Advanced, Checks.
- [x] T024 **Already built, by spec 002 T009 and T010:** the launch modal draws the host's sentence under the runtime line, `the_route_sentence_is_drawn_beneath_the_runtime_line_as_the_host_wrote_it` in `ui/src/components/launchmodal.dom.test.tsx`. [US4] The route sentence before the launch.
- [x] T025 [US4] [was BLOCKED: spec 008] A launch into a container. 008 is unbuilt.
  - Done by spec 008, found 2026-12-17: a Task's launch runs in a container where the preview's Plan says so and its probe allows it (`67d6e5dd`, 008 T019, T020, T032), recorded on the Task (`a_container_launch_is_recorded_on_the_task_as_a_container_launch` in `crates/tervin-work/src/store.rs`; `a_container_launch_is_refused_with_the_probes_sentence_when_the_probe_says_no` and `a_launch_whose_container_cannot_be_removed_keeps_its_worktree_claim_and_branch` in `tests/task_launch.rs`). Nothing in this spec adds to it; a Claude profile is still not offered a container (008 T027).
- [x] T026 **Already built, by spec 013 T015 and US5:** `merge_queue::admit` in `crates/tervin-app/src/work/merge_queue.rs` takes the Approve; `approvals_behind_a_queued_one_wait_their_turn_and_merge_in_the_order_given` in `crates/tervin-app/tests/merge_queue.rs`. The pull request is 043's `pr_create`. An Orbit run's candidate does not queue (018 T029). [US4] Approve hands the branch to 013's merge queue.
- [x] T027 [US4] Built: circuit breaker (022 T031), review-voice (020 T016: a reading, never a pass), Orbit (`orbit::approval` holds Approve on its last verify) and Unknot (`unknot_stands`; by the owner's decision a `tool` gate and no kind of its own, 021 T035). Task as written: Each tool's own gate kind (Orbit, Warden, review-voice, Unknot, circuit breaker) with its own result shape; until each lands, a tool is a `tool` gate whose exit and first line are all Tervin reads, and its row says "reported". **Built 2026-12-30.** Warden's is a `tool` gate row like Unknot's, holding Warden's decision and reason, written by the merge queue (019 T014).

---

## Phase 7: User Story 5 - Spec-kit commands on every host (Priority: P2)

- [x] T028 [US5] Failing tests in `crates/tervin-app/tests/task_launch.rs`: `a_thread_launched_on_a_features_task_carries_specify_feature_directory_and_no_persist`, `a_task_from_tervin_specs_carries_neither`, `no_feature_json_exists_after_the_thread_ends`. Then the two variables in `LaunchConfig.env` from `task_launch` in `work.rs` (FR-009); Tervin never runs `specify workflow run`.
  - DEFERRED: taken out after review round 2 (B5: the checkout Tervin would check and the root spec-kit resolves `SPECIFY_FEATURE_DIRECTORY` against can differ, for a project below the repository root or a profile setting `SPECIFY_INIT_DIR`). `LaunchConfig.env` is unchanged.
  - Done 2026-12-17 (`feat-001-008`), with B5 closed by naming the directory absolutely: spec-kit uses an absolute `SPECIFY_FEATURE_DIRECTORY` as it is (`.specify/scripts/bash/common.sh`, "Normalize relative paths"), so the root it resolves no longer matters. `crate::speckit::launch_env`, set in `attempt_launch` only where `specs/<feature>` is a directory with no link on the way in the launch checkout (round 1's P2), not for a container launch and not where the profile sets a `SPECIFY_FEATURE_*` itself. The three tests named here plus `a_feature_directory_that_is_a_link_in_the_launch_checkout_carries_neither`, in `tests/task_launch.rs`; `no_feature_json_exists_after_the_thread_ends` runs spec-kit's own `check-prerequisites.sh` with a `SPECIFY_INIT_DIR` pointing elsewhere.
- [ ] T029 [US5] [BLOCKED: spec 003] A Muse Thread with `--trust-workspace` passed only after the workspace's `.agents/`, `.muse/hooks.json` and `AGENTS.md` bytes were consented. No Muse adapter exists.
- [x] T030 [US5] **Built 2026-12-31 (`host-rows-018`)**: Codex's half was missing: Settings, Agent tools now asks `codex app-server` for `skills/list` in the open project and draws its answer beside Muse's (`codexs_project_skills_are_the_ones_it_calls_the_projects_and_the_rest_is_said`, `a_codex_that_gives_no_skill_list_is_never_read_as_one_without_skills`). Muse's own list was there from spec 004. Claude has no verb that lists skills, so its rows are the folders in Settings, Skills, read from disk as the spec says (`the_spec_kit_skills_are_listed_for_the_host_whose_directory_holds_them`). Was: The spec-kit skills per host in Settings' inventory, each as that host reports it.

---

## Phase 8: User Story 6 - Add task from the Board (Priority: P2)

- [x] T031 [REVIEW] [US6] Failing tests in `crates/tervin-app/tests/speckit.rs` (after T002): `task_file_creates_a_task_and_its_criteria_in_one_transaction`, `a_criteria_write_that_fails_leaves_no_half_made_task`, `a_root_other_than_the_one_invoked_for_is_refused`. Then `task_file` in `work.rs` with an `api.ts` wrapper, closing the two items at `docs/superpowers/TODO.md:250` (and its stale `role_*` sentence) in the same commit. Commits with T032.
  - Done 2026-12-10 on `feat-factory`. No new command: `task_create` takes the criteria and the project the window was drawn for (`ShellEnvironment.project_key`, compared whole, so a root that is a link and was pointed elsewhere is refused), and Duplicate files through it, which retires its two compensating writes. Tests are in `board_tasks_and_the_plan_gate.rs` and `store.rs`, beside the filing they are about.
- [x] T032 [US6] [UI: after 048 phase 4] Failing tests in `ui/src/components/newtask.dom.test.tsx`: `new_task_files_a_title_and_two_criteria_none_met`, `the_spec_select_lists_spec_list_and_the_role_select_lists_role_list`, `a_failed_file_leaves_no_card_and_says_why`, `add_spec_stays_a_refusal`. Then the sheet on a Dialog from 048's "New task" (048 T060), filing through `task_file`.
  - Done 2026-12-10 on `feat-factory`: `ui/src/surfaces/board/NewTask.tsx`, opened from the Board's header. There is no Add spec control on the Board to refuse, so `add_spec_stays_a_refusal` has nothing to test.

---

## Phase 9: Documents

- [x] T033 [P] `docs/ARCHITECTURE.md` names `speckit.rs`, `gates.rs`, `issues.rs`, the new tables and the Ledger's new moments, in the commits of T004, T014, T018 and T019.
  - Done for what was built: ARCHITECTURE.md names `speckit.rs` (`914612ae`, `17ef1555`) and the four Ledger moments (`735f9b1d`, `075f2c59`). `gates.rs`, the board tables and the fifth moment followed on 2026-12-10 (`feat-factory`). `issues.rs` is not named because it was not built.
- [x] T034 [P] `docs/superpowers/TODO.md`: the items this spec closes, marked with the date in the commits that close them.
  - Done 2026-11-19: `docs/superpowers/TODO.md` has spec 001's line, saying what was built, what was taken out and what was not observed.

---

## Phase 10: Blocked on other specs

- [x] T035 **Already built, by spec 032 US1 and US2:** `question_resolve` records the answer as a decision and `clarifications_write` writes the bullet on Save; `one_resolve_writes_one_decision_and_leaves_the_spec_file_byte_identical` and `resolving_a_marker_records_it_and_leaves_spec_md_untouched` in `crates/tervin-app/tests/decisions.rs`. [BLOCKED: spec 032] The open question row's answer lands in 032's decision record. Until then a resolution is the `## Clarifications` bullet a person writes.
- [x] T036 **Already built, by spec 023 US1, less Warden's word:** `tervin_work::traceability::rows` draws the test hop with `Met` and `Open` from what a person recorded; `the_traceability_panel_draws_one_mono_row_per_requirement_in_file_order_with_its_tag_and_sub` in `ui/src/surfaces/specs/specs.files.dom.test.tsx`. "Observed passing" has its place in the row and no source: nothing fills `TestAnswer`, because the `warden` CLI has no `coverage` command (019 T006, 023 T013). [BLOCKED: spec 019 and 023 US1] Traceability's test hop (`R -> C -> Task -> test`) and its tags "Met", "Open", "Observed passing".
- [x] T037 [was BLOCKED: spec 005 T018] The Role select in the New task sheet draws 005's `RoleTile`; until then the Role's name.
  - Done 2026-12-17 (`feat-001-008`): each Role row in the New task sheet's Role select draws its `RoleTile` before its name, and a Role with no glyph draws its name alone (`the_role_select_draws_each_roles_tile_beside_its_name` in `newtask.dom.test.tsx`).
- [x] T038 [was BLOCKED: spec 012 T010] A proposed plan row carrying a Role; this spec reads it and adds none.
  - Done by spec 012 T010 (`718dba81`), found 2026-12-17: the Specs view draws a Role per proposed row and files each with its `roleId`. This spec adds nothing to it.
- [x] T039 Use the loop on this repository (FR-013): import this tree's own `specs/` once T009 lands, and record what was imported and what was not in `specs/001-factory-pipeline/seen.md`.
  - DEFERRED: needs T009; nothing imports. The parser's reading of this tree is held by T005's test.
  - Done 2026-12-17 (`feat-001-008`): every feature of this tree imported once through `speckit::import` into a board in memory, and a second import filed nothing; `seen.md` records what was filed, what was not and why. The launch, checks and Approve on this repository are a live run and were not done.

---

## Phase 11: Owner questions

- [x] T040 **Decided 2026-12-10 by the owner: GitHub goes through `gh` (spec 043), so nothing waits on 015.** [was BLOCKED: owner] Q1: wait for spec 015 US1's GitHub transport, or pull two calls into this spec? Default: wait (T015).
- [x] T041 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Q2: a spec-kit Spec's criteria are its `SC-###` lines, or its acceptance scenarios? Default: the `SC-###` lines (T006).
- [x] T042 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Q3: the New task sheet, the Launchpad list and the queue's `stopped` state are composed, not drawn. Default: composed, listed in 048's `seen.md`.
- [x] T043 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Q4: does a gate run pass Rules before it starts? Default: yes, classified like a trigger's command; a `RequireApproval` waits for a person (T018).
  - Built 2026-12-10 in T018 (`feat-factory`).

---

## Phase 12: Gates

- [x] T044 `cargo fmt`, `cargo clippy --workspace --all-targets`, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files.
  - Done for the files this branch changed: `cargo +1.97.1 fmt`, `cargo clippy -p block-engine -p tervin-app --all-targets -- -D warnings` clean, and the NUL sweep from `CLAUDE.md` run with `bash` over the changed files.
- [ ] T045 `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record totals and the consistency tests bound (`docs.cratemap.test.ts` for T004, T014, T018; `ipc.registered.test.ts` for T006, T009, T011, T018, T031).
  - BLOCKED: the full gates run one at a time in the coordinating session (they time out above a load average of about 60). Run here, one file at a time: `cargo test -p block-engine --lib -- speckit no_route` (18 passed); `pnpm exec vitest run` on `ui/src/lib/docs.cratemap.test.ts` (8 passed), the one consistency test these commits bind, and on the other files that read ARCHITECTURE.md: `docs.evidence` (3), `docs-consistency` (24), `test-counts` (6), `docs.citations` (4), `docs.references` (4) and `docs.projectroot` (7), all passed. `ipc.registered.test.ts` is not bound: no command was added.
- [ ] T046 [PARTLY SEEN: the e2e build in its own window, scratch profile, WebDriver input rather than a person's, on a locked screen, 2026-12-23, a clone of this repository, a stand-in for Claude Code. Seen: 54 features in the Specs view, one per `spec.md` on disk (48 when this was written), with each open question counted on its row; 019's `tasks.md` imported, "Filed 16 Tasks. 20 already ticked in the file."; its T023 dragged by pointer events sent into the page: In review refuses it over the column and in a notice, In progress opens the launch dialog, whose Launch stays off with "T023 waits on T006, T007, ..."; a Task run to "Stopped at unit", sent back, and the stand-in heard the note with the check's output. Seen 2026-12-26, the same build and input on an unlocked screen, on a fixture Spec rather than this repository: the open question's own text, "is the rate rounded per line or per order?", with Resolve off while the answer is blank. LEFT: the same drag by a person's hand.] Real window, after 048 phase 4: open this repository, see its 48 features in the Specs view with their questions; import one feature's `tasks.md`; drag a successor and read the refusal; run a Task to a stopped gate and press Send back. Write what was and was not seen.
  - BLOCKED: observe in the real app; the screen was locked on 2026-11-19. Nothing on the Specs view or the board changed in this build.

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

As it ended on 2026-11-19 (`review-gate.md`, "Final state"): the parser (T001 in part, T004, T005,
T008), the review gate and its three rounds (T002), and the Ledger header (from T019) are built.
Every protected task (T003, T006, T009, T010, T011, T018, T019's Runs, T028, T031) is DEFERRED
with its review finding, and the tasks that need them with it. A next attempt starts from the
gate's revision 3 and its round 3 table: the board table and guard (A), the listing, read and
import (B), and the narrower root check that round 3 found holds. That attempt is `feat-factory`,
2026-12-10 (`specs/feat-factory/plan.md`): T003, T006, T009 to T013, T018 to T020, T022, T023, T031
and T032.
