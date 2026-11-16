# Tasks: Coordinator and dispatch

**Input**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and must be watched failing first.

**Gate**: T002 writes `review-gate.md` and runs the adversarial review (read-only Codex, `codex exec
--sandbox read-only`, allowed by the owner on 2026-11-14) before every `[REVIEW]` task: the board
schema steps (`roles.tools`, `automations`), the IPC reshapes and new commands, the arbiter's
tool-set check and the hook's denial.

**IPC rule**: a reshaped or new command lands in the same commit as its first `invoke()` caller, as
`ipc.registered.test.ts` and `exports.reachable.test.ts` require, so a `[REVIEW]` host task whose
caller is a `[UI: after 048 phase N]` task commits with it.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [ ] T001 Fixtures, no behaviour: in `crates/tervin-app/tests/board_tasks_and_the_plan_gate.rs` a helper filing a two-step plan under a `supervised_multi_agent` Spec; a new `crates/tervin-app/tests/role_tools.rs` that launches the ACP fixture peer (the `crates/agent-runtime/tests/acp_session.rs` peer) over a real pipe in a temporary repository's worktree; a new `crates/tervin-app/tests/board_automation.rs` with a real board file. Each compiles with zero tests.

## Phase 2: Foundational

- [ ] T002 Write `specs/012-coordinator/review-gate.md` and run the adversarial review before every `[REVIEW]` task. The brief covers: (a) `Role.tools` as a board schema step and its migration (existing Roles get all six kinds, so no launch narrows on upgrade); (b) `ProposedTask.role_id` written by `plan_gate_approve` in its transaction, and a replay keeping the first filing's Roles; (c) `LaunchPreview.pattern` and `.tools`; (d) the arbiter in `crates/tervin-app/src/state.rs` denying a request outside the Thread's tool set before Rules evaluate, the Ledger gate following the host's enforceability (`enforced_deny` or `observed`), and how a request is mapped to a `ToolKind` (shell tools, file writes, network, `mcp__*`, subagent); (e) the Claude adapter receiving the complement as `--disallowed-tools` after the profile's arguments, and `PreToolUse` denying the same kinds, never answering `allow`; (f) a handoff proposal on `task_list`; (g) the `automations` table shared with spec 030, `automation_save` and `automation_list`, and the guarantee that the board rule evaluator has no path to `task_launch`, `gate_answer` or `task_verdict`; (h) the handoff's claim transfer (`tasks.thread_id`, `branch`, `worktree` moved to the receiver in the claim's transaction) for when 028 lands. Record findings and resolutions in the same file.
- [ ] T003 [P] Failing unit tests in a new `crates/tervin-work/src/coordinator.rs`: rule parser `to_reviewer_when_tests_pass_parses`, `to_reviewer_alone_means_when_the_thread_ends`, `an_unreadable_line_is_kept_verbatim_as_unreadable`; pattern `a_rule_naming_a_role_that_cannot_edit_is_maker_checker`, `a_rule_naming_a_role_that_can_edit_is_handoff`, `a_supervised_spec_with_no_filed_plan_is_plan_first`, `two_independent_siblings_from_one_plan_are_fan_out`, `otherwise_single`, `a_rule_naming_a_role_that_does_not_exist_is_single_with_a_warning_naming_the_rule`, `one_unreadable_rule_ends_the_sentence_with_its_text`, `equal_inputs_give_equal_plans_and_sentences`; tools `a_threads_set_is_the_role_minus_rule_denials`, `every_subtraction_names_its_source`, `nothing_is_ever_added_to_a_roles_set`.
- [ ] T004 Implement `crates/tervin-work/src/coordinator.rs` with `HandoffRule`, `ToolKind { Read, Edit, Shell, Web, Mcp, Subagent }`, `CoordinationPlan { kind, sentence, steps, warnings }`, `pattern`, the parser and the intersection, all pure with no I/O. `pub mod coordinator` in `crates/tervin-work/src/lib.rs`; named in `docs/ARCHITECTURE.md` in the same commit (bound by `ui/src/lib/docs.cratemap.test.ts`). T003 passes.

**Checkpoint**: the coordinator is a tested pure module; nothing calls it.

---

## Phase 3: User Story 1 - A proposed row carries its Role, and nothing launches before the gate answers (Priority: P1) MVP

- [ ] T005 [REVIEW] [US1] Failing tests in `crates/tervin-app/tests/board_tasks_and_the_plan_gate.rs` (after T002): `a_role_chosen_on_a_proposed_row_is_on_the_filed_card`, `a_row_with_no_role_files_a_card_with_none`, `approving_again_with_different_roles_is_replayed_and_the_first_roles_stand`, `a_role_from_another_project_is_refused`.
- [ ] T006 [REVIEW] [US1] Implement `ProposedTask.role_id: Option<RoleId>` in `crates/tervin-app/src/work.rs` and `roleId` in `ui/src/lib/api.ts`; `plan_gate_approve` writes `tasks.role_id` in its transaction. Commits with T010. T005 passes.
- [ ] T007 [US1] Failing tests in the same file: `a_task_under_a_supervised_spec_does_not_launch_while_its_plan_gate_is_open` (`launch_preview` answers `launch_unmet` "Approve the plan for this Spec first."; `task_launch` starts nothing; after `plan_gate_approve` it starts); `a_single_agent_spec_requests_no_plan_gate_and_is_not_guarded_by_one` (SC-002).
- [ ] T008 [US1] Implement the refusal in `preview_launch` and `task_launch` (`crates/tervin-app/src/work.rs`), reading the open `GateKind::Plan` row through `crates/tervin-work/src/store.rs`. No shape changes: `launch_unmet` already carries a sentence. T007 passes.
- [ ] T009 [US1] [UI: after 048 phase 4] Failing tests in `ui/src/surfaces/specs/specs.files.dom.test.tsx`: `a_row_with_a_role_draws_its_tile_and_name`, `a_row_without_one_draws_no_tile_and_says_role_is_set_on_the_card`, `each_row_says_no_criteria_yet`, `the_action_reads_approve_task_list_and_keeps_its_plan_filed_state`, `a_replayed_filing_says_the_first_roles_stand`.
- [ ] T010 [US1] [UI: after 048 phase 4] Implement a Role Select per proposed row in the Specs view (`ui/src/surfaces/specs/SpecFiles.tsx` and `useSpecs.ts`, as 048 T061 redraws them) over `roleList()`, sending `roleId`; the label "Approve task list"; the tile is spec 005's `RoleTile` (005 T018). T009 passes.

---

## Phase 4: User Story 2 - The pattern is a pure function, and the modal says it (Priority: P1)

- [ ] T011 [REVIEW] [US2] Failing tests in `crates/tervin-app/tests/task_launch.rs` (after T002): `the_preview_carries_the_pattern_sentence_for_its_launch`, `a_role_whose_rule_names_no_role_previews_single_with_the_warning`, `two_previews_of_one_task_carry_one_pattern`.
- [ ] T012 [REVIEW] [US2] Implement `LaunchPreview.pattern: { kind, sentence, warnings }` in `crates/tervin-app/src/work.rs` (inputs: the Spec's `execution_mode`, whether its plan is filed, the launched Role and its parsed rules, the project's Roles, the count of independent siblings from one plan) and in `ui/src/lib/api.ts`. Commits with T013. T011 passes.
- [ ] T013 [US2] [UI: after 048 phase 4] Failing test `the_pattern_sentence_is_drawn_beneath_the_runtime_and_route_lines_and_nothing_is_chosen` in `ui/src/components/launchmodal.dom.test.tsx`; implement the line in `ui/src/components/LaunchModal.tsx` as 048 T067 rebuilds it.
- [ ] T014 [US2] [UI: after 048 phase 6] In the Roles editor (Settings, Advanced; spec 005 T026), a handoff rule line that does not parse shows the same words the sentence quotes. Test in `ui/src/surfaces/settings/settings.roles.dom.test.tsx`: `an_unreadable_handoff_rule_is_quoted_back_on_the_rule`.

---

## Phase 5: User Story 3 - A worker's tool set is shown, never widened, enforced or observed per host (Priority: P1)

- [ ] T015 [REVIEW] [US3] Failing tests in `crates/tervin-work/src/store.rs` (after T002): `a_board_file_before_the_tools_step_upgrades_and_every_role_keeps_all_six_kinds`, `a_role_saved_with_three_kinds_reads_back_with_those_three`, `subagent_policy_accepts_none_or_allowed_and_keeps_other_text_as_it_was`.
- [ ] T016 [REVIEW] [US3] Implement `Role.tools` as the next free board schema step in `crates/tervin-work/src/store.rs` and `model.rs`; `RoleDraft` takes `tools`; `role_save` validates the kinds. Update the schema paragraph in `docs/ARCHITECTURE.md` in the same commit. T015 passes.
- [ ] T017 [REVIEW] [US3] Failing unit tests in `crates/agent-runtime/src/claude/mod.rs`: `a_role_of_read_and_shell_disallows_exactly_the_edit_web_subagent_and_mcp_names`, `the_disallowed_list_follows_the_profiles_own_arguments`; in `crates/agent-runtime/src/claude/hooks.rs`: `the_hook_denies_a_tool_outside_the_threads_set_and_never_answers_allow`.
- [ ] T018 [REVIEW] [US3] Implement: the per-kind Claude name table beside the normaliser's classification (`Read`, `Glob`, `Grep`, `NotebookRead`; `Edit`, `MultiEdit`, `Write`, `NotebookEdit`; `Bash`, `BashOutput`; `WebFetch`, `WebSearch`; `Task`, `Agent`; `mcp__*`); `task_launch` in `crates/tervin-app/src/work.rs` fills `LaunchConfig.disallowed_tools` with the complement and snapshots the set on the Thread's role record (spec 005 T008's `ThreadRole`, extended with `tools`), so a later Role edit does not change a running Thread. T017 passes.
- [ ] T019 [REVIEW] [US3] Failing tests in `crates/tervin-app/tests/role_tools.rs`: `an_acp_agent_under_a_read_only_role_asking_to_write_is_denied_and_the_file_is_absent` (Ledger row `enforced_deny`, reason "outside the Reviewer role's tools: edit"); `a_request_the_host_never_asks_about_is_recorded_observed_with_the_same_words`; `a_claude_task_call_under_subagent_policy_none_is_denied_by_the_hook` (SC-004).
- [ ] T020 [REVIEW] [US3] Implement the arbiter check in `crates/tervin-app/src/state.rs`: map the request to a `ToolKind`, deny before Rules when the Thread's set lacks it, record `Gate::EnforcedDeny` where the runtime's request was interceptable and `Observed` otherwise. T019 passes.
- [ ] T021 [REVIEW] [US3] Failing tests then implementation: `the_preview_lists_the_threads_kinds_each_subtraction_and_its_source_and_the_enforcement` and `a_profile_asking_for_a_tool_the_role_refuses_is_named` in `crates/tervin-app/tests/task_launch.rs`; `LaunchPreview.tools: { kinds, removed: [{ kind, source }], enforcement }` in `work.rs` and `api.ts`; enforcement per runtime from its declared capabilities ("enforced through the hook", "enforced through the app-server's approvals", "observed"). Commits with T022.
- [ ] T022 [US3] [UI: after 048 phase 4 and phase 6] The modal's tool line (`launchmodal.dom.test.tsx`: `the_tool_line_lists_the_set_and_every_subtraction_with_its_source`) and, in the Roles editor, six switches for the kinds and the two subagent policy words (`settings.roles.dom.test.tsx`: `a_roles_tools_are_six_switches_that_say_on_or_off_in_a_word`, `an_unrecognised_subagent_policy_offers_the_two_words`).
- [ ] T023 [US3] [BLOCKED: spec 027 T036] A Codex Thread under a Role without `edit` or `shell` starts under the `read-only` sandbox. 027 T036 and T038 build exactly that function and are blocked on the owner (whether a read-only Reviewer writes its notes file). Until then the tool line says Codex enforcement is by the app-server's approvals only.
- [ ] T024 [US3] [BLOCKED: spec 003] Muse's per-stage denial and a `kind: subagent` session drawn observed. Muse is not registered.

---

## Phase 6: User Story 4 - A handoff is proposed from an observation, shown in full, and recorded (Priority: P1)

- [ ] T025 [REVIEW] [US4] Failing tests in `crates/tervin-app/tests/board_tasks_and_the_plan_gate.rs` (after T002): `a_passing_test_block_on_the_makers_thread_proposes_the_handoff_its_rule_names` (`TestSummary.failed == 0`, never a count the agent printed); `a_thread_ending_proposes_a_when_the_thread_ends_rule`; `two_passing_blocks_give_one_proposal_replaced_in_place`; `a_rule_naming_no_role_in_the_project_proposes_nothing_and_says_so`; `nothing_starts_without_a_press`.
- [ ] T026 [REVIEW] [US4] Implement the proposal on `task_list`'s reply in `crates/tervin-app/src/work.rs` and `api.ts` (`handoff: { to_role, because, block_id } | null`), computed from the Thread's Blocks and state with T004's parser. Commits with T029. T025 passes.
- [ ] T027 [US4] [BLOCKED: spec 028 T033] Failing tests in a new `crates/tervin-app/tests/handoff_launch.rs` (SC-001): the maker on the ACP fixture under Role Coder with "to Reviewer when tests pass"; the press refused while the maker runs with "Coder's Thread is still running on this Task. Stop it or wait for it to end."; after it ends, `task_launch` with the prefilled draft starts the Reviewer in its own worktree on `task/<key>-reviewer` cut from the maker's tip; the bundle bytes the modal showed equal the prompt sent; exactly one `handoff.sent`; the Run's `intent` names both Threads and `bundle_sha256`; the Task's `thread_id` and `branch` are the Reviewer's; the reviewer's write is refused under its Role. Needs 028's `handoff.sent` event, which is open.
- [ ] T028 [US4] [BLOCKED: spec 028 T033] Implement the handoff launch in `crates/tervin-app/src/work.rs`: the claim moves to the receiver in the claim's transaction; `add_worktree_from` from the maker's branch tip; the prompt is `thread_handoff`'s bundle in 028's format; the Run `intent` carries `kind: "handoff"`, `from_thread`, `bundle_sha256`; emit 028's `handoff.sent`. T027 passes.
- [ ] T029 [US4] [UI: after 048 phase 4] Board card line "Handoff ready: to Reviewer, because tests passed in Block b12" with Launch, and the modal prefilled (Role, profile by spec 002's route when built, Isolation, branch, the bundle in full). Tests in `ui/src/surfaces/board/board.dom.test.tsx`: `a_proposed_handoff_is_a_line_with_its_reason_and_a_launch_action`; `launchmodal.dom.test.tsx`: `a_handoff_launch_shows_the_whole_bundle_before_consent`.

---

## Phase 7: User Story 5 - Dispatch sources prefill the sheet and launch nothing (Priority: P2)

- [ ] T030 [US5] [BLOCKED: spec 001] "Make a Task" from a failing test Block, a selection, or a trigger notice, prefilling 001 US6's New task sheet (title "Fix: <command>", body from the runner, counts, exit code and diagnostics up to `MAX_ITEMS`, first line `From Block <id>`), and never calling `task_launch`. The sheet does not exist (001 has a spec only). Where the action lives is T041.

---

## Phase 8: User Story 6 - Board automation with the loop guard (Priority: P2)

- [ ] T031 [REVIEW] [US6] Failing tests in `crates/tervin-app/tests/board_automation.rs` (after T002): `two_rules_moving_one_card_back_and_forth_stop_after_the_tenth_action_of_the_first`, `the_tripped_rule_is_off_and_its_row_names_the_count_and_the_minute`, `a_rule_targeting_in_progress_is_refused_at_save_because_a_launch_enters_it`, `a_move_a_rule_makes_is_recorded_with_the_rule_as_its_actor_and_never_as_a_person`, `the_board_rule_evaluator_never_names_task_launch_gate_answer_or_task_verdict` (a source scan over `crates/tervin-app/src/automation.rs`) (SC-005).
- [ ] T032 [REVIEW] [US6] Implement: the `automations` table with `kind` (`board`, and room for 030's `schedule | event`) as the next free board schema step, or, if spec 030 has landed it, only the `board` kind; `MoveActor::Automation { rule_id }` in `crates/tervin-work/src/model.rs`; `crates/tervin-app/src/automation.rs` evaluating rules on a status transition; `LOOP_GUARD_PER_MINUTE = 10` with D:1449 as its reason; `automation_save` and `automation_list` registered in `lib.rs` with `api.ts` callers. Name the module in `docs/ARCHITECTURE.md`. Commits with T033. T031 passes.
- [ ] T033 [US6] [UI: after 048 phase 6] Board rules in Settings, Advanced: a row per rule tagged `board`, the guard's sentence verbatim, a tripped rule off with its sub. Test in `ui/src/surfaces/settings/settings.dom.test.tsx`: `a_tripped_rule_is_off_and_its_row_says_when_and_why`.

---

## Phase 9: User Story 7 - Ports and shared resources on the card (Priority: P3)

- [ ] T034 [US7] [UI: after 048 phase 4] Failing tests in `ui/src/surfaces/board/board.dom.test.tsx`: `the_card_draws_its_recorded_port_on_its_own_line`; `two_live_tasks_whose_threads_changed_one_file_each_draw_the_overlap_with_the_others_key`; `two_tasks_recorded_on_one_port_each_say_recorded_and_never_in_use`; `a_port_mentioned_in_another_tasks_block_says_mentioned_and_names_the_block`; `a_task_alone_draws_neither_warning`.
- [ ] T035 [US7] [UI: after 048 phase 4] Implement in `ui/src/surfaces/board/useBoard.ts` and the 048 card: the port line; the overlap box from `review_attribution(<worktree>)` per live Task's worktree, naming the other Task's Role (from the Thread's role record, spec 005) or its runtime; the port warnings from `task.port` duplicates and from `ParsedOutput.ports` of Blocks on other Tasks' Threads. The "overlap badge" absence row goes. T034 passes.

---

## Phase 10: Blocked on other specs and owner questions

- [ ] T036 [BLOCKED: spec 013] Fan-out siblings handed to 013 US2's merge queue as one set with the trial merge before the first lands. 013 has a spec only; until then the `fan_out` sentence says the set merges through spec 013 and no merge code exists here.
- [ ] T037 [BLOCKED: owner] May an automation rule launch a proposed handoff unattended? Default: no; a rule proposes and a person presses.
- [ ] T038 [BLOCKED: owner] Tools on the Role, checked before Rules, or a per-Role Rules policy (spec 006's shape)? Default: on the Role (T016, T020).
- [ ] T039 [BLOCKED: owner] May a handoff press stop a live maker? Default: no; the press is refused until the maker ends.
- [ ] T040 [BLOCKED: owner] The pattern and tool lines, "Handoff ready" and the board rule row are composed, not drawn by 048's pack. Default: composed, listed in 048's `seen.md`.
- [ ] T041 [BLOCKED: owner] Where does "Make a Task" live, given the Block header holds no control? Default: a palette row acting on the focused pane's last finished Block, and the action on a trigger's notice.

---

## Phase 11: Gates

- [ ] T042 `cargo fmt`, `cargo clippy --workspace --all-targets`, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files.
- [ ] T043 `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record totals and the consistency tests bound (`docs.cratemap.test.ts` for T004 and T032, `ipc.registered.test.ts` for T006, T012, T021, T026, T032) (SC-006).
- [ ] T044 Real window, after 048 phase 4: file a plan with a Role on one row and see the launch refused until approval; launch a Reviewer with read and shell and watch a write refused; see the port line and an overlap warning on two cards. Write what was and was not seen.

---

## Dependencies and execution order

- T001 first. T003 before T004. T002 before every `[REVIEW]` task.
- US1: T005, T006 after T002; T007, T008 need only T001; T009, T010 after 048 phase 4 and spec 005 T018.
- US2: T011, T012 after T004; T013 after 048 phase 4; T014 after spec 005 T026.
- US3: T015, T016 after T002; T017, T018 after T016 and spec 005 T008; T019, T020 after T018; T021 after T016; T022 after 048 phases 4 and 6.
- US4: T025, T026 after T004; T027, T028 after spec 028 T033; T029 after 048 phase 4.
- US6: T031, T032 after T002; coordinate the `automations` step with spec 030 T017 to T019.
- US7: after 048 phase 4 and spec 005 T008.

## Parallel opportunities

- T003 beside T002. T007, T008 beside the review.
- T015 (tervin-work) beside T017 (agent-runtime).
- T031 beside the US3 tasks.

## Implementation strategy

1. MVP: T001, T003, T004, T007, T008. A supervised Spec's Tasks wait for their plan, and the coordinator exists.
2. Review (T002), then the Role on the proposed row and the pattern line (T005, T006, T011, T012).
3. Tool sets (T015 to T021): the change that widens what Tervin enforces.
4. Handoff proposal (T025, T026); the launch when 028 lands.
5. Board automation (T031, T032), ports and overlap with 048 phase 4.
6. Gates.
