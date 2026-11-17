# Tasks: Coordinator and dispatch

**Input**: [plan.md](plan.md), [spec.md](spec.md)

**Amended 2026-11-17 after review round 1** (plan.md, "Round 1 of the three reviews"): each task under a review names its round 2 brief, and each task taken out is marked deferred with its reason.

**After review round 2, 2026-11-17** (plan.md, "Round 2 of the three reviews"): `origin/v3-p4-models`
is merged at `67a3e7d6`, bringing spec 048's redesign (#193): 048 T060 (the Board card) and T091
(Settings, Advanced) have landed, and T061 (the Specs view) and T067 (`LaunchModal`) have not.
Board schema part B was GO and T031 and T032 are built (`406345ef`). Every task still under a
review names its round 3 brief, the last round.

**Converged 2026-11-17** with the tree at `9b06f82f` (branch `wave-4-012-coordinator`, cut from
`v3-p4-models` at `74c3a12a`: waves 0, 1 and 3). Every task is ticked with the commit that built it,
or open with what it waits on, in one of four forms, or open with nothing blocking it (T046, T048):

- `[BLOCKED: spec NNN ...; who]`: another spec's unbuilt work, and the session that owns it.
- `[BLOCKED: owner, <decision>]`: the owner's call, with the default this plan would build on.
- `[BLOCKED: review owed, brief <path>; the coordinating session runs it]`: a protected surface
  (CLAUDE.md: the rules engine's policy, approvals and audit; the ledger's seal; the SQLite
  schemas; the IPC command surface; the shell-integration hooks). The brief is under
  `docs/superpowers/plans/`; plan.md, "Protected changes, exactly", says what changes.

- `[DEFERRED: plan.md Dn; <finding>]`: taken out of 012 after review round 1, under the
  coordinating session's rules (plan.md, "Round 1 of the three reviews"). Not closed: a known gap.

Each task under a review names its brief and its round. A task can carry other blocks too; it
starts when all of them clear. At most three review rounds per surface (2026-11-17).

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and must be watched failing first.

**IPC rule**: a reshaped or new command lands in the same commit as its first `invoke()` caller, as
`ipc.registered.test.ts` and `exports.reachable.test.ts` require. For a reshape of an existing
command, its `ui/src/lib/api.ts` type is that caller, so a host task does not wait for the surface
that will draw the field.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [x] T001 Fixtures, no behaviour. **Done in `9b06f82f`, narrowed.** The supervised-Spec fixture (`approved_spec_in`, `open_plan_gate`, `refused_launch`) is in `crates/tervin-app/tests/task_launch.rs`, which already has a real repository and a launchable profile; `board_tasks_and_the_plan_gate.rs` has neither, so T007's tests went where a launch can be driven. `crates/tervin-app/tests/role_tools.rs` and `board_automation.rs` are created by their first tests, T019 and T031 (*after review round 1* T031's tests are in `crates/tervin-work`, and `board_automation.rs` is not created): a file of fixtures with no test in it is dead code to clippy.

## Phase 2: Foundational

- [ ] T002 [BLOCKED: review owed, three round 3 briefs, the last round; the coordinating session runs them] Written 2026-11-17, one decision surface each, replacing the single `review-gate.md` this task first named. Round 1 is on record (`5d4c6c84`), every part NO-GO; each part is amended in plan.md under "Protected changes, exactly", and what was taken out is under "Deferred". At most three rounds per surface: a part still NO-GO after round 3 is deferred whole.
  - Board schema. Round 1, `docs/superpowers/plans/2026-11-17-012-review-brief-board-schema.txt`: parts A and B NO-GO (`reviews/board-schema-review-round1.md`, `5d4c6c84`). Round 2, `docs/superpowers/plans/2026-11-17-012-review-brief-board-schema-round2.txt`: part A, `roles.tools` with `tools` the one authority, a new word a schema step and `read` always held (T015, T016, with IPC B5), NO-GO on one P2, an already-open older window; part B, the `board_rules` table of 012's own, one action and a guard per change (T031, T032, with IPC B5), GO and built (`406345ef`) (`reviews/board-schema-review-round2.md`, `e4d4a37c`). Round 3, the last, `docs/superpowers/plans/2026-11-17-012-review-brief-board-schema-round3.txt`: part A alone, with the stamp read inside every Role read and write. Deferred: D5 to D10.
  - IPC. Round 1, `docs/superpowers/plans/2026-11-17-012-review-brief-ipc.txt`: B1 to B5 NO-GO (`reviews/ipc-review-round1.md`, `5d4c6c84`). Round 2, `docs/superpowers/plans/2026-11-17-012-review-brief-ipc-round2.txt`: B1 `ProposedTask.role_id`, checked inside the filing (T005, T006); B2 `LaunchPreview.pattern` without `fan_out` (T011, T012, T047); B3 `LaunchPreview.tools` with the runtime's own bridge level (T021); B4 a handoff proposal on `task_list` from accepted evidence only (T025, T026, T047); B5 `RoleDraft.tools`, `board_rule_save`, `board_rule_list` and the rules' effects (T016, T031, T033). Deferred: D11 to D13.
  - Approvals. Round 1, `docs/superpowers/plans/2026-11-17-012-review-brief-approvals.txt`: C1, C2 and C3 NO-GO (`reviews/approvals-review-round1.md`, `5d4c6c84`). Round 2, `docs/superpowers/plans/2026-11-17-012-review-brief-approvals-round2.txt`: C1 amended (T018's name table, T019, T020); C2 narrowed to no flag (T017 deferred, D1); C3 deferred (D2).
- [x] T003 [P] Failing unit tests in `crates/tervin-work/src/coordinator.rs`, all fourteen named here, watched failing on stubs (`ad3326a4`): rule parser `to_reviewer_when_tests_pass_parses`, `to_reviewer_alone_means_when_the_thread_ends`, `an_unreadable_line_is_kept_verbatim_as_unreadable`; pattern `a_rule_naming_a_role_that_cannot_edit_is_maker_checker`, `a_rule_naming_a_role_that_can_edit_is_handoff`, `a_supervised_spec_with_no_filed_plan_is_plan_first`, `two_independent_siblings_from_one_plan_are_fan_out`, `otherwise_single`, `a_rule_naming_a_role_that_does_not_exist_is_single_with_a_warning_naming_the_rule`, `one_unreadable_rule_ends_the_sentence_with_its_text`, `equal_inputs_give_equal_plans_and_sentences`; tools `a_threads_set_is_the_role_minus_rule_denials`, `every_subtraction_names_its_source`, `nothing_is_ever_added_to_a_roles_set` (over all 64 Role sets).
- [x] T004 Implement `crates/tervin-work/src/coordinator.rs` (`ad3326a4`): `HandoffRule`, `When`, `Launch`, `RoleTools`, `CoordinationPlan { kind, sentence, warnings }`, `pattern`, `parse_rule`, `thread_tools`, all pure; `pub mod coordinator` in `lib.rs`; named in `docs/ARCHITECTURE.md` (`docs.cratemap.test.ts`). Three departures, each for a reason: `ToolKind` is in `crates/tervin-core/src/work.rs` (`agent-runtime` needs it for T018 and cannot see `tervin-work`); `CoordinationPlan` has no `steps`, because no reader takes them; the fan-out sentence says merging as a set is spec 013's and not built, and the receiver's runtime is not named until spec 002 routes it.

**Checkpoint**: the coordinator is a tested pure module; nothing calls it.

---

## Phase 3: User Story 1 - A proposed row carries its Role, and nothing launches before the gate answers (Priority: P1) MVP

- [ ] T005 [US1] [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-17-012-review-brief-ipc-round2.txt` (round 2) part B1; the coordinating session runs it] Failing tests in `crates/tervin-app/tests/board_tasks_and_the_plan_gate.rs`, the list in plan.md part B1 "Tests first": the four first named, the replay's renamed to `approving_again_with_different_roles_is_replayed_and_says_they_were_not_applied`, and three for a deleted Role, a legacy one and a replay whose stale request names a deleted Role.
- [ ] T006 [US1] [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-17-012-review-brief-ipc-round2.txt` (round 2) part B1; the coordinating session runs it] Implement plan.md part B1: `ProposedTask.role_id: Option<String>` (`crates/tervin-app/src/work.rs:752-756`) and `roleId?` on `ProposedTask` in `ui/src/lib/api.ts:5178`, which is its caller for the IPC rule; `approve_plan_gate` (`work.rs:3262-3320`) passes each row's Role into `NewCard.role_id`; `Store::file` checks each Role's scope inside its transaction, after the replay is resolved and only for a new filing, and files nothing on a Role not in the project, naming the row (`crates/tervin-work/src/store.rs:1393-1460, 1534`); a replay carrying Roles says they were not applied. The digest (`store.rs:2811`) is unchanged. T005 passes.
- [x] T007 [US1] Failing tests (`9b06f82f`), in `crates/tervin-app/tests/task_launch.rs` rather than the file first named, for T001's reason: `a_task_under_a_supervised_spec_does_not_launch_while_its_plan_gate_is_open` (a preview taken before the gate opened is refused at the claim; a preview while it is open answers `launch_unmet` "Approve the plan for this Spec first." and nothing starts or is sealed; after `plan_gate_approve` it starts; watched failing with the runtime started past the open gate) and `a_single_agent_spec_requests_no_plan_gate_and_is_not_guarded_by_one` (SC-002).
- [x] T008 [US1] Implement the refusal (`9b06f82f`): `Store::plan_gate_open` and `PLAN_GATE_OPEN` in `crates/tervin-work/src/store.rs`, read by `preview_launch` (`crates/tervin-app/src/work.rs:4122-4142`) and again inside `Store::claim_task_launch`'s transaction, where a gate opened after the preview is seen. No shape change. Nothing in the app requests a Plan gate yet (only `Pr` rows, `store.rs:2065`), so the refusal holds once T046 builds T045's answer.
- [ ] T009 [US1] [BLOCKED: spec 048 phase 4, the Specs view redrawn by 048 T061; the redesign session in `../tervin-redesign`. Also T006, and spec 005 T018's `RoleTile`, which replaces the Glow one at `ui/src/design/glow/icons.tsx:213`] Failing tests in `ui/src/surfaces/specs/specs.files.dom.test.tsx`: `a_row_with_a_role_draws_its_tile_and_name`, `a_row_without_one_draws_no_tile_and_says_role_is_set_on_the_card`, `each_row_says_no_criteria_yet`, `the_action_reads_approve_task_list_and_keeps_its_plan_filed_state`, `a_replayed_filing_says_the_roles_chosen_were_not_applied`.
- [ ] T010 [US1] [BLOCKED: as T009] Implement a Role Select per proposed row in the Specs view (`ui/src/surfaces/specs/SpecFiles.tsx:441-466` and `useSpecs.ts:127-136`, as 048 T061 redraws them) over `roleList()` (`api.ts:5065`), sending `roleId`; the label "Approve task list"; the tile is spec 005's `RoleTile`. T009 passes.

---

## Phase 4: User Story 2 - The pattern is a pure function, and the modal says it (Priority: P1)

- [ ] T011 [US2] [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-17-012-review-brief-ipc-round2.txt` (round 2) part B2; the coordinating session runs it. Also T047] Failing tests in `crates/tervin-app/tests/task_launch.rs`, the list in plan.md part B2 "Tests first".
- [ ] T012 [US2] [BLOCKED: as T011, and T016] Implement plan.md part B2: `LaunchPreview.pattern: { kind, sentence, warnings }` (`crates/tervin-app/src/work.rs:3837-3866`; `ui/src/lib/api.ts:5536`, its caller) from `coordinator::pattern`, fed by `preview_launch`'s existing reads and one `plan_approvals` read; no sibling count. After T016, so the sentence reads tool sets that exist. Until T026 a maker-checker or handoff sentence ends "This build does not yet propose or launch a handoff.", and from T026 until T028 "This build proposes it on the card and does not yet launch it." Same commit: the Roles editor's note under Handoff rules (`ui/src/surfaces/settings/roles.tsx:452-454`), which says nothing reads them, says the launch preview does. T011 passes.
- [ ] T013 [US2] [BLOCKED: spec 048 phase 4, `LaunchModal` rebuilt by 048 T067; the redesign session. Also T012, and spec 002's route line, which the pattern line sits beneath] Failing test `the_pattern_sentence_is_drawn_beneath_the_runtime_and_route_lines_and_nothing_is_chosen` in `ui/src/components/launchmodal.dom.test.tsx`; implement the line in `ui/src/components/LaunchModal.tsx`.
- [ ] T014 [US2] [BLOCKED: spec 048 phase 6 (048 T091 redraws Settings › Advanced › Roles) and spec 005 T026; the redesign session and 005's] In the Roles editor, a handoff rule line that does not parse shows the words `coordinator::parse_rule` quotes. Test in `ui/src/surfaces/settings/settings.roles.dom.test.tsx`: `an_unreadable_handoff_rule_is_quoted_back_on_the_rule`.

---

## Phase 5: User Story 3 - A worker's tool set is shown, never widened, and held wherever the host asks (Priority: P1)

- [ ] T015 [US3] [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-17-012-review-brief-board-schema-round3.txt` (round 3, the last) part A; the coordinating session runs it] Failing tests in `crates/tervin-work/src/store.rs`, against a real file stamped 5: `a_board_file_before_the_tools_step_upgrades_and_every_role_keeps_all_six_kinds`, `a_role_saved_with_three_kinds_reads_back_with_those_three`, `a_tool_word_outside_the_six_is_reported_and_never_dropped_or_read_as_another_kind`, `the_tool_words_are_the_vocabulary_of_the_tools_step`, `subagent_policy_is_kept_verbatim_through_the_step_and_a_save` (plan.md part A1); *(round 3)* with two real connections to one file, `an_open_handle_refuses_role_reads_and_writes_once_a_later_build_has_stamped_the_file` and `a_role_save_waits_for_a_migration_holding_the_lock_and_then_refuses` (plan.md part A1, item 4). The test first named for `none` and `allowed` is gone: `subagent_policy` decides nothing (A.1).
- [ ] T016 [US3] [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-17-012-review-brief-board-schema-round3.txt` (round 3, the last) part A; the coordinating session runs it. IPC round 2 said GO on part B5] Implement plan.md part A1, the stamp read inside every Role read and write included (item 4): `Role.tools` as the next free board schema step (`SCHEMA_VERSION` is 5 at `store.rs:53`; 002, 030, 031 and 032 also plan steps) in `crates/tervin-work/src/store.rs` and `model.rs:344-389`, a stray word reported as `unwire` reports a glyph (`store.rs:3246-3255`); `RoleDraft.tools` (`work.rs:709-741`) and `RoleView.tools`, with `api.ts:5039`; `role_save` (`work.rs:1287`) checks the words against the six and refuses a set without `read`; `subagent_policy` round-trips verbatim. Same commit: CLAUDE.md's "is at schema N" (`ui/src/design/docs-consistency.test.ts:1023`), ARCHITECTURE.md's board paragraph, and the Roles editor's note under Subagent policy (`ui/src/surfaces/settings/roles.tsx:467-469`), which stops promising that a later phase reads it. T015 passes.
- [ ] T017 [US3] [DEFERRED: plan.md D1; approvals round 1 C2.1 and C2.2, the flag unverified against the real CLI] Was: failing unit tests for `--disallowed-tools` in `crates/agent-runtime/src/claude/mod.rs`. No flag is passed in 012; the hook asking C1's arbiter is the Role's hold on Claude.
- [ ] T018 [US3] [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-17-012-review-brief-approvals-round2.txt` (round 2) part C1; the coordinating session runs it. Also T016] Narrowed after round 1 to the name table C1 reads; no flag (D1), and no longer waiting on spec 005 T008, because the snapshot is the host's own map (plan C1, item 1). Failing unit test first, `every_claude_name_the_normaliser_classifies_maps_to_one_kind_and_mcp_names_to_mcp`, then the table beside the normaliser (`Read`, `Glob`, `Grep`, `NotebookRead`; `Edit`, `MultiEdit`, `Write`, `NotebookEdit`; `Bash`, `BashOutput`; `WebFetch`, `WebSearch`; `Task`, `Agent`; `normalize.rs:1178, 1218, 1235-1240, 1323`; the `mcp__` prefix), and the ACP words beside its permission parser (plan C1, item 2).
- [ ] T019 [US3] [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-17-012-review-brief-approvals-round2.txt` (round 2) part C1; the coordinating session runs it. Also T018] Failing tests, the list in plan.md part C1 "Tests first", in a new `crates/tervin-app/tests/role_tools.rs` (the ACP fixture peer of `crates/agent-runtime/tests/acp_session.rs` over a real pipe, in a real temporary repository's worktree; the hook's real socket for the Claude cases) and two in `crates/agent-runtime/src/handoff.rs` (SC-004). The test first named here for a call the host never asks about is deferred (D2), and the `subagent_policy` one is renamed for a Role without `subagent` (board schema A1).
- [ ] T020 [US3] [BLOCKED: as T019] Implement plan.md part C1: the snapshot map on `AppState`, installed in `attempt_launch` after the claim and before `runtime.launch` (`crates/tervin-app/src/work.rs:4454, 5086`); the check in `TervinArbiter::decide` before `rules.evaluate*` (`state.rs:2655-2660`), by the table of item 2, refusing an unclassified call under a narrower set; the audit pair with `actor` `role-tools` and `record_refusal` with `Gate::EnforcedDeny` (`ledger.rs:267`); `ArbiterDecision::Deny.role` and every adapter's wording; `PermissionDenied.role`; `RefusedBy::Role` in `handoff.rs`. One commit, since the vocabulary binds the adapters. T019 passes.
- [ ] T021 [US3] [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-17-012-review-brief-ipc-round2.txt` (round 2) part B3; the coordinating session runs it. Also T016] Failing tests first, the list in plan.md part B3, in `crates/tervin-app/tests/task_launch.rs`; then `LaunchPreview.tools: { kinds, removed, enforcement, conflicts }` in `work.rs` and `api.ts`: the Role's set and the kinds it lacks, no Rules subtraction (D12), the runtime's own `native_permission_bridge` level and note followed by the clause plan.md B3 gives for that host, and a Claude profile's `--allowed-tools` conflict named.
- [ ] T022 [US3] [BLOCKED: spec 048 phases 4 and 6 (048 T067, T091); the redesign session. Also T021] The modal's tool line (`launchmodal.dom.test.tsx`: `the_tool_line_lists_the_set_and_every_subtraction_with_its_source`) and, in the Roles editor, a switch per kind with `read` held on and saying why (`settings.roles.dom.test.tsx`: `a_roles_tools_are_switches_that_say_on_or_off_in_a_word_and_read_says_why_it_is_held`). *(After review round 1)* The two subagent policy words are gone: the `subagent` switch decides (board schema A.1).
- [ ] T023 [US3] [BLOCKED: spec 027 T036 and T038; the 027 session. Their owner block is answered (2026-11-17): a read-only Reviewer stays read-only, reports its notes in its final message, and Tervin saves them to the notes file, which 027 builds] A Codex Thread under a Role without `edit` or `shell` starts under the `read-only` sandbox. Until then the tool line says Codex enforcement is by the app-server's approvals only.
- [ ] T024 [US3] [BLOCKED: spec 003 T012, Muse's registration, which waits on 003 T002, a session on the owner's own Muse configuration; the 003 session] Muse's per-stage denial and a `kind: subagent` session drawn observed. Muse is built (`crates/agent-runtime/src/muse/`) and not registered.

---

## Phase 6: User Story 4 - A handoff is proposed from an observation, shown in full, and recorded (Priority: P1)

- [ ] T025 [US4] [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-17-012-review-brief-ipc-round2.txt` (round 2) part B4; the coordinating session runs it. Also T047] Failing tests in `crates/tervin-app/tests/board_tasks_and_the_plan_gate.rs`, the list in plan.md part B4 "Tests first": evidence only a Block that exited 0 with `passed > 0` and `failed == 0`, a `test.completed` with outcome `passed` and a test that ran, or `thread.completed`; a newer failing run withdraws the proposal; the reason worded as history. The test first named `two_passing_blocks_give_one_proposal_replaced_in_place` is covered by the newest-evidence rule.
- [ ] T026 [US4] [BLOCKED: as T025] Implement plan.md part B4: `TaskCard.handoff: { toRole, because, evidence } | null` (`work.rs:554-558`; `api.ts:5114`, its caller), `evidence` a Block or an event, in `task_list` (`work.rs:1049-1059`): Roles read once, the target from `coordinator::handoff_target`, at most two newest-first reads per applicable Task on the existing Thread indexes. T025 passes.
- [ ] T027 [US4] [BLOCKED: spec 028 T033, `handoff.sent`, which waits on 028 T002's review; the 028 session] Failing tests in a new `crates/tervin-app/tests/handoff_launch.rs` (SC-001): the maker on the ACP fixture under Role Coder with "to Reviewer when tests pass"; the press refused while the maker runs with "Coder's Thread is still running on this Task. Stop it or wait for it to end."; after it ends, `task_launch` with the prefilled draft starts the Reviewer in its own worktree on `task/<key>-reviewer` cut from the maker's tip; the bundle bytes the modal showed equal the prompt sent; exactly one `handoff.sent`; the Run's `intent` names both Threads and `bundle_sha256`; the Task's `thread_id` and `branch` are the Reviewer's; the reviewer's write is refused under its Role (needs T020).
- [ ] T028 [US4] [BLOCKED: as T027; its claim transfer gets its own review brief when 028 T033 lands] Implement the handoff launch in `crates/tervin-app/src/work.rs`: the claim moves to the receiver in the claim's transaction (`Store::claim_task_launch`, `store.rs:1741`); `add_worktree_from` (`git-service/src/lib.rs:634`) from the maker's branch tip; the prompt is `thread_handoff`'s bundle in 028's format (`commands.rs:5566-5578`); the Run `intent` carries `kind: "handoff"`, `from_thread`, `bundle_sha256`; emit 028's `handoff.sent`. T027 passes.
- [ ] T029 [US4] [BLOCKED: spec 048 phase 4 (048 T060, T067); the redesign session. Also T026] Board card line "Handoff ready: to Reviewer, because tests passed in Block b12 at 10:42" with Launch, and the modal prefilled. Tests in `ui/src/surfaces/board/board.dom.test.tsx`: `a_proposed_handoff_is_a_line_with_its_reason_and_a_launch_action`; `launchmodal.dom.test.tsx`: `a_handoff_launch_shows_the_whole_bundle_before_consent`.

---

## Phase 7: User Story 5 - Dispatch sources prefill the sheet and launch nothing (Priority: P2)

- [ ] T030 [US5] [BLOCKED: spec 001 US6, the New task sheet (0 of 46 tasks); the 001 session. Also owner T041] "Make a Task" from a failing test Block, a selection, or a trigger notice, prefilling 001 US6's sheet (title "Fix: <command>", body from the runner, counts, exit code and diagnostics up to `MAX_ITEMS`, first line `From Block <id>`), and never calling `task_launch`.

---

## Phase 8: User Story 6 - Board automation with the loop guard (Priority: P2)

- [x] T031 [US6] Failing tests in `crates/tervin-work` against a real board file (`406345ef`), in `crates/tervin-work/tests/board_rule_cascade.rs`, watched failing on a no-op cascade (8 of 12) before T032: the list in plan.md part A2 "Tests first", the two-handle test with its second handle in a second process (the test binary run again), and `a_cascade_writes_only_moves_and_the_rules_own_row` (no gate requested or answered, no verdict, no launch claim or `thread_id` change; IPC B5) (SC-005), with the supplementary source scan IPC B5 describes, `the_rules_and_their_cascade_name_no_gate_verdict_or_launch_function`. Added for round 2's P3 and the development stamp: `each_status_writer_returns_the_task_as_its_cascade_left_it`, `the_first_rule_to_move_a_card_ends_the_turn_of_the_rules_after_it`, `a_board_file_stamped_before_board_rules_still_moves_its_cards`, `a_tripped_rule_turns_on_again_only_from_a_draft_that_saw_its_trip`; in `board_rules.rs`, `only_a_move_between_two_statuses_nothing_else_decides_may_be_a_rule` and `rules_saved_in_one_instant_act_in_id_order`.
- [x] T032 [US6] Implement plan.md part A2 (`406345ef`): the `board_rules` table in the batch at the development stamp, 5, because the number is fixed when the first of 012, 030 and 031 lands (plan.md A2, item 1), with `holds_board_rules` reading a file an earlier build stamped 5 as a board with no rules (a `shortcut:` to remove then); `MoveActor::Automation { rule_id }`; `crates/tervin-work/src/board_rules.rs`; the cascade in `move_task`, `decide_verdict` and `recover_ended_return` through one transaction-scoped move, drained before each commit (before `before_commit` for a verdict), each returning the Task as the cascade left it (round 2's P3); `RULE_MOVES_PER_CHANGE = 10` with D:1449's number as its reason; `Store::save_board_rule`, with the host-owned fields and the re-arm IPC B5 describes inside its transaction, and `Store::board_rules`. Same commit: `board_rules.rs` and the table named in `docs/ARCHITECTURE.md` (`docs.cratemap.test.ts`). CLAUDE.md's "is at schema 5" does not move, because the stamp does not. No longer coordinated with spec 030: the table is 012's own (D7). The two commands land with their surface in T033. T031 passes.
- [ ] T033 [US6] [Unblocked 2026-11-17: 048 T091 landed with #193, T032 is built, and IPC round 2 said GO on part B5. Not started in the pass that built T032, whose protected changes were limited to board schema part B] Board rules in Settings, Advanced, and the two commands they call, in one commit: `board_rule_save` and `board_rule_list` registered in `lib.rs` with their `api.ts` wrappers, whose only callers are this surface, so they cannot land before it (`ipc.registered.test.ts`, `exports.reachable.test.ts:26`). A row per rule tagged `board`, the guard's composed sentence "At most 10 moves per rule after one change. A rule that trips it turns itself off and says so here.", a tripped rule off with its sub, and turning it on only from a row that shows the trip (IPC B5). Tests: `crates/tervin-app/tests/board_rules.rs` for the commands (plan.md part B5), and a new per-topic file, `ui/src/surfaces/settings/settings.boardrules.dom.test.tsx` (there is no `settings.dom.test.tsx`): `a_tripped_rule_is_off_and_its_row_says_when_and_why`.

---

## Phase 9: User Story 7 - Ports and shared resources on the card (Priority: P3)

- [ ] T034 [US7] [Unblocked 2026-11-17: 048 T060 landed with #193, so the card these tests draw on is the redrawn one] Failing tests in `ui/src/surfaces/board/board.dom.test.tsx`: `the_card_draws_its_recorded_port_on_its_own_line`; `two_live_tasks_whose_threads_changed_one_file_each_draw_the_overlap_with_the_others_key`; `two_tasks_recorded_on_one_port_each_say_recorded_and_never_in_use`; `a_port_mentioned_in_another_tasks_block_says_mentioned_and_names_the_block`; `a_task_alone_draws_neither_warning`.
- [ ] T035 [US7] [After T034; the Role on the overlap waits on spec 005 T008, and the runtime name stands in until then] Implement in `ui/src/surfaces/board/useBoard.ts` and the 048 card: the port line (today only the meta item `Port N`, `useBoard.ts:811`); the overlap box from `review_attribution(<worktree>)` (`commands.rs:2288-2425`; `api.ts:2215-2252`) per live Task's worktree; the port warnings from `task.port` duplicates and from `ParsedOutput.ports` of Blocks on other Tasks' Threads. The "overlap badge" absence row (`useBoard.ts:284-288`) goes. T034 passes.

---

## Phase 10: Blocked on other specs and owner questions

- [ ] T036 [DEFERRED: plan.md D11; IPC round 1 B2.1, plan membership does not establish independence] Fan-out siblings handed to 013 US2's merge queue as one set with the trial merge before the first lands. With `fan_out` taken out of the coordinator (T047) there is no set to hand over; a revisit waits on 001 US2's dependency record and 013 US2's queue.
- [x] T037 Decided by the owner, 2026-11-17 (b): an automation rule may not launch a proposed handoff unattended. A person presses, because the consent is to the bundle's bytes.
- [x] T038 Decided by the owner, 2026-11-17 (c): tools live on the Role and are checked before Rules (T016, T020); `PolicyRule` is unchanged.
- [x] T039 Decided by the owner, 2026-11-17 (d): a handoff press may not stop a live maker; it is refused until the maker's Thread ends (T027's sentence).
- [x] T040 Decided by the owner, 2026-11-17 (e): the pattern, tool and "Handoff ready" lines are composed in the existing style, listed in 048's `seen.md`; the board rule row, which the question also named, likewise.
- [x] T041 Decided by the owner, 2026-11-17 (f): "Make a Task" is a palette row acting on the focused pane's last finished Block, plus an action on the trigger notice. The Block header keeps holding no control (`ui/src/terminal/BlockHeader.tsx:11, 19-20`). T030 builds it, after 001 US6.
- [x] T045 Decided by the owner, 2026-11-17 (a): a Plan gate opens when a Planner Thread (a Thread launched for a Task under a supervised Spec) with no filed plan emits `plan.proposed`, and `plan_gate_approve` answers it as it already does (`store.rs:1566-1581`); the Planner's own Task is not held by the gate it opened; a later plan reopens the gate over Tasks already filed. Built by T046.
- [ ] T046 [US1] Build T045's answer. Failing tests first in `crates/tervin-app/tests/task_launch.rs`: `a_plan_proposed_under_a_supervised_spec_opens_one_plan_gate_and_holds_the_specs_other_tasks`, `the_planners_own_task_is_not_held_by_the_gate_it_opened`, `a_later_plan_reopens_the_gate_over_tasks_already_filed`, `a_plan_proposed_under_a_single_agent_spec_opens_nothing`. Then: on `plan.proposed` from a Thread that a Task under a `supervised_multi_agent` Spec holds as its `thread_id`, the host calls `request_gate` (`store.rs:2627`) for a `GateKind::Plan` row naming that Spec and that Task, unless one is open; `plan_gate_open` and the claim's check (`store.rs:2648, 2707`; T008) skip the Task the open gate names. No schema, IPC or approvals change: `gate_requests` already carries `task_id`. Not protected.
- [ ] T047 [US2] [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-17-012-review-brief-ipc-round2.txt` (round 2) parts B2 and B4; the coordinating session runs it] Narrow the built coordinator (`crates/tervin-work/src/coordinator.rs`, `ad3326a4`) to round 2's design. Failing tests first: `the_first_readable_rule_naming_a_role_is_the_one_followed_and_later_ones_are_named`, `a_task_from_a_plan_is_never_called_independent`, `a_maker_checker_sentence_describes_the_targets_role_and_not_its_outcome`. Then: remove `PatternKind::FanOut`, `Launch.independent_siblings` and the fan-out sentence (D11); add `handoff_target`, the one contract B2 and B4 read, replacing the precedence at `:175-178` (D13); word the target "whose Role holds no edit"; remove `thread_tools`, `ThreadTools`, `Removed` and `Source`, since no Rules subtraction is read (D12) and the Thread's set is the Role's. The tests `two_independent_siblings_from_one_plan_are_fan_out`, `a_threads_set_is_the_role_minus_rule_denials`, `every_subtraction_names_its_source` and `nothing_is_ever_added_to_a_roles_set` go with what they test. A pure module: not protected, but its kinds are B2's wire.
- [ ] T048 Carry plan.md D2's finding in today's code into `docs/superpowers/plans/2026-11-14-open-work-issues.md`: `gate_recorded_as`'s lookup by Thread and action text (`crates/block-engine/src/store.rs:2037`) can seal an unasked call with an earlier identical call's decision (approvals round 1, C3.3). Documents only; the fix needs its own plan and review of the Ledger's gate read.

---

## Phase 11: Gates

- [ ] T042 `cargo fmt` (the CI toolchain, `cargo +1.97.1 fmt`: the newer default rustfmt reflows `define_id!` calls), `cargo clippy --workspace --all-targets`, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files. **Run for T001 to T008 on 2026-11-17**: `cargo +1.97.1 fmt --all -- --check` clean; `cargo clippy -p tervin-work -p tervin-core -p tervin-app --all-targets -- -D warnings` clean (the crates changed and every crate between them; not the whole workspace); the sweep found nothing.
- [ ] T043 `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record totals and the consistency tests bound (`docs.cratemap.test.ts` for T004 and T032, `ipc.registered.test.ts` for T006, T012, T021, T026, T033) (SC-006). **Run for T001 to T008 on 2026-11-17**, one at a time, logs outside the tree: `cargo test --workspace --no-fail-fast` at `70975756` 3,178 passed, 0 failed, 105 test binaries; `pnpm exec vitest run --maxWorkers=4` at `6edd5737` (Node 22.23.5) 5,580 passed in 390 files; `pnpm lint` exit 0; `pnpm typecheck` exit 0, both projects. Bound: `docs.cratemap.test.ts` (T004). The commit between the two test runs changed only line numbers in documents.
- [ ] T044 [BLOCKED: spec 048 phase 4; T006, T020] Real window: file a plan with a Role on one row and see the launch refused until approval; launch a Reviewer with read and shell and watch a write refused; see the port line and an overlap warning on two cards. Write what was and was not seen.

---

## Dependencies and execution order

- Done: T001, T003, T004, T007, T008, T031, T032. Decided by the owner on 2026-11-17: T037 to T041, T045.
- T046 builds T045's answer; nothing blocks it. T048 is documents only; nothing blocks it.
- T002's round 2 briefs before every task that names one.
- US1: T005, T006 after IPC round 2 part B1; T009, T010 after 048 phase 4, spec 005 T018 and T006. T008's refusal is reachable once T046 is built.
- US2: T047 after IPC round 2 parts B2 and B4; T011, T012 after IPC round 2 part B2, T047 and (T012) T016; T013 after 048 phase 4, T012 and 002's route line; T014 after 048 phase 6 and 005 T026.
- US3: T015, T016 after board schema round 3 part A (IPC B5 is GO); T017 deferred (D1); T018 after approvals round 2 part C1 and T016; T019, T020 after approvals round 2 part C1 and T018; T021 after IPC round 2 part B3 and T016; T022 after 048 phases 4 and 6.
- US4: T025, T026 after IPC round 2 part B4 and T047; T027, T028 after 028 T033 and T020; T029 after 048 phase 4.
- US6: T031 and T032 built (`406345ef`); T033 has nothing blocking it (T032 built, 048 T091 landed, IPC B5 GO).
- US7: T034 has nothing blocking it since 048 T060 landed; T035 after T034 (and 005 T008 for the Role's name).

## Parallel opportunities

- The three reviews are independent of one another.
- T015 (tervin-work) beside T018 (agent-runtime), once their briefs clear.
- T031 beside the US3 tasks.

## Implementation strategy

1. MVP, built: the coordinator and the plan-gate refusal (T001, T003, T004, T007, T008).
2. The three reviews (T002), then the Role on the proposed row and the pattern line (T005, T006, T011, T012).
3. Tool sets (T015 to T021): the change that widens what Tervin enforces.
4. Handoff proposal (T025, T026); the launch when 028 lands.
5. Board rules (T031, T032); ports and overlap with 048 phase 4.
6. Gates.
