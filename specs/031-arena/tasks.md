---
description: "Task list for 031-arena"
---

# Tasks: Arena, best-of-N across hosts

**Input**: `specs/031-arena/` (plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md)

**Tests**: required by the constitution (Principle II). Every test task precedes the
implementation it proves, and every test is named as a claim about behaviour. Rust tests use real
temporary Git repositories, in-memory board and ledger stores and ACP peers over real pipes; a test
needing `git` or `python3` returns early when it is absent, as
`crates/tervin-app/tests/task_launch.rs:189-205` does.

**Organization**: by user story. Tasks that wait on an unbuilt spec are collected in Phase 7 and
say which spec. Line numbers are of the working tree on branch `v3-p4-models`; re-read before
editing.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: parallel-safe (disjoint files, no dependency on an incomplete task)
- **[Story]**: US1 to US4 from spec.md

---

## Phase 1: Setup

- [ ] T001 [P] Create the shared arena test fixture in `crates/tervin-app/tests/arena_support/mod.rs`: the `Fixture` of `crates/tervin-app/tests/task_launch.rs:16-95` (real Git repo, `tervin_work::Store::open_in_memory`, `block_engine::Store::open_in_memory`, `preview_in` with N profiles), plus a writer for a Python ACP peer script that answers `initialize`, `session/new` and `session/prompt`, can report one command the ACP adapter normalises (`crates/agent-runtime/src/acp/normalize.rs:482`, `:523`), and can exit before its first event. Included from each arena test with `mod arena_support;`.

---

## Phase 2: Foundational (blocks every story)

- [ ] T002 Write a plan for the board schema change (three tables in the batch, `SCHEMA_VERSION` to the next free number, `claim_task_launch` and `allocate_task_port_for_claim` reading `arena_lanes`) and request an adversarial Codex review (`/codex:adversarial-review`) before T006. Plan text kept outside tracked files. Inputs: `specs/031-arena/data-model.md`, research R1 and R5.
- [ ] T003 Write a plan for the IPC surface change (`arena_preview`, `arena_launch`, `arena_pick`, `TaskCard.lanes`, `give_arena_verdict` replacing `give_verdict` in `task_verdict` and `answer_review_gate`, plan Q6's `ArenaDraft.judge`) and request an adversarial Codex review before T014. Inputs: `specs/031-arena/contracts/ipc.md`.
- [ ] T004 Add `ArenaLane`, `LaneKind`, `LaneOutcome`, `ArenaPick`, `LaneCriterion`, `LaneCriterionState` per data-model.md in `crates/tervin-work/src/model.rs`, re-exported from `crates/tervin-work/src/lib.rs` (`pub use model::{..}` at `:47`).
- [ ] T005 Write failing store tests in the `#[cfg(test)]` module of `crates/tervin-work/src/store.rs`: `a_lane_claim_is_refused_while_the_task_holds_a_launch_claim`, `a_single_launch_claim_is_refused_while_an_arena_lane_is_open`, `a_second_arena_cannot_open_while_the_first_has_an_open_lane`, `lane_ports_are_distinct_and_never_reuse_a_task_port`, `a_single_launch_port_never_reuses_a_running_lanes_port`, `a_pick_copies_thread_branch_worktree_and_port_onto_the_task_in_one_transaction`, `a_pick_by_anything_but_a_person_is_refused`, `a_file_stamped_at_the_previous_version_gains_the_arena_tables_on_open`, `deleting_a_task_removes_its_lanes_picks_and_lane_criteria`.
- [ ] T006 After T002's review: add `arena_lanes`, `arena_picks`, `arena_lane_criteria` to the `CREATE TABLE IF NOT EXISTS` batch beside `verdicts` (`store.rs:911`), raise `SCHEMA_VERSION` (`store.rs:53`) to the next free number with its reason in the comment, no `Upgrade` entry (data-model.md, `store.rs:72-80`, `:965-975`). In the same commit: CLAUDE.md's Status sentence "is at schema N" (bound by `ui/src/design/docs-consistency.test.ts:1021-1023`), a paragraph on the arena tables beside `tervin-work`'s in `docs/ARCHITECTURE.md` (`:202-207`), and `docs/superpowers/TODO.md`.
- [ ] T007 Implement in `crates/tervin-work/src/store.rs`: one private snapshot-check helper shared by `claim_task_launch` (`:1688`) and a new `claim_arena_lane` (R1); the open-lane refusal in `claim_task_launch`; `allocate_arena_lane_port` with `taken` = `tasks.port` union `arena_lanes.port`, and the same union in `allocate_task_port_for_claim` (`:1630-1683`); `finish_arena_lane` (moves the Task to `in_progress` once, one transition row), `release_arena_lane`, `fail_arena_lane`, `pick_arena_lane`, `end_arena_lanes`, `record_lane_criterion`, `arena_lanes(task)`. Makes T005 pass.

**Checkpoint**: store holds lanes, ports and picks; nothing in the window yet.

---

## Phase 3: User Story 1 - One card, N lanes, the same bytes to each (P1) MVP

**Goal**: an arena of 2 to 4 lanes launches from one base and one consented prompt.
**Independent test**: `cargo test -p tervin-app --test arena_launch --no-fail-fast`.

- [ ] T008 [US1] Write failing tests in `crates/tervin-app/tests/arena_launch.rs` (uses T001): `three_lanes_cut_three_worktrees_from_one_base_and_seal_one_prompt_hash` (three worktrees on `task/<key>-a|b|c`, one `base_sha`, three sealed Runs with the Task id and equal SHA-256 of `intent.prompt`, `intent.arena.of == 3`), `three_lanes_hold_three_distinct_ports_and_the_task_port_stays_null`, `the_task_moves_to_in_progress_once`, `a_lane_b_profile_that_is_not_installed_starts_nothing_on_any_lane` (`Located::NotInstalled`; same for `Unproven`), `one_candidate_is_refused_as_an_ordinary_launch` (`arena_lanes_too_few`), `a_fifth_lane_is_refused`, `a_lane_whose_peer_exits_before_its_first_event_is_failed_and_the_others_run`, `a_single_launch_is_refused_while_lanes_run`, `the_base_moving_between_lane_previews_refuses_the_whole_preview`.
- [ ] T009 [US1] Generalise `attempt_launch` (`crates/tervin-app/src/work.rs:3806`) over a private `LaunchSlot { Task, Lane { lane_id } }` that selects the claim (`:3860`), port (`:3916`), finish (`:3958`) and release (`:3997`) store calls; `task_launch` (`:4047`) passes `Task`. `cargo test -p tervin-app --test task_launch --test task_verdict --no-fail-fast` stays green.
- [ ] T010 [US1] In `crates/tervin-app/src/work.rs`: `MAX_ARENA_LANES = 4` with FR-010's reason; lane-neutral `Branch:` and `Port:` lines for lane prompts (plan Q5; `launch_prompt` `:3768-3789`, recomposition `:3923`); `ArenaDraft`, `ArenaPreview`, `preview_arena` (per-lane `preview_launch` `:3503`, equal `base_sha`, letters per research R4, whole refusal naming the lane); `launch_arena` (per lane `attempt_launch` with `LaunchSlot::Lane`, `intent.arena`, failed lane recorded, continue); `Arenas` bounded ticket store on the pattern of `Launches` (`:3463-3493`). Makes T008 pass.
- [ ] T011 [US1] Add `pub arenas: crate::work::Arenas` beside `launches` in `crates/tervin-app/src/state.rs` (`:945`, default at `:1260`).
- [ ] T012 [P] [US1] Write failing tests in `ui/src/components/launchmodal.dom.test.tsx`: `candidates_at_two_repeat_the_model_block_once_per_lane`, `a_lane_without_a_model_says_pick_a_model_for_every_lane`, `the_prompt_is_shown_once_for_every_lane`, `the_branch_row_names_each_lane_and_the_base_once`, `the_cost_row_says_no_cost_basis_in_this_build_for_n_lanes`, `candidates_offers_no_more_than_the_hosts_max_lanes`.
- [ ] T013 [P] [US1] Write failing tests in `ui/src/surfaces/board/useboard.test.ts`: `the_card_menu_offers_start_arena_run_after_start_agent_run`, `an_arena_launch_toasts_arena_launched_with_the_lane_count`.
- [ ] T014 [US1] After T003's review, in one commit: `arena_preview` and `arena_launch` Tauri commands in `crates/tervin-app/src/work.rs`, registered in `generate_handler!` (`crates/tervin-app/src/lib.rs:1077`, beside `:1173-1174`); `ArenaDraft`, `ArenaPreview`, `arenaPreview`, `arenaLaunch` in `ui/src/lib/api.ts` (beside `:5206-5207`); the Candidates `Segmented` row and per-lane Model blocks in `ui/src/components/LaunchModal.tsx` (existing `Segmented` at `:203`, cost row `:221`) and `ui/src/components/launch.css`. One commit because `ipc.registered.test.ts` and `exports.reachable.test.ts` bind the command, the wrapper and its caller. Makes T012 pass.
- [ ] T015 [US1] "Start arena run" row in `menuFor` (`ui/src/surfaces/board/useBoard.ts:676`) opening the modal with Candidates at 2, and the launch toast in `launched` (`:921`, wired at `ui/src/surfaces/board/BoardSurface.tsx:501`). Makes T013 pass.
- [ ] T016 [US1] Docs in one commit with T014 or after it: `docs/ARCHITECTURE.md` (the launch paragraph at `:323` gains the lane slot and the one-prompt rule; the `ports.rs` paragraph at `:771` gains the union), `docs/AGENTS.md` (how to start an arena and what each lane receives), `docs/superpowers/TODO.md`.

**Checkpoint**: an arena launches and is sealed; the card still draws as a single Task (US2 next).

---

## Phase 4: User Story 2 - The card shows every lane, with cost where reported (P1)

**Goal**: one lane row per lane, observed cost words, honest absences.
**Independent test**: `pnpm exec vitest run --maxWorkers=4 ui/src/lib/arena.test.ts ui/src/surfaces/board`.

- [ ] T017 [P] [US2] Write failing tests in `ui/src/lib/arena.test.ts`: `a_claude_snapshot_with_total_cost_reads_as_dollars`, `a_codex_snapshot_with_tokens_only_reads_tokens_only_with_the_count`, `a_thread_with_no_snapshot_reads_not_reported`, `a_lane_this_window_never_saw_reads_not_observed_running_and_never_stopped`, `the_card_pill_is_running_while_any_lane_works_and_waiting_on_you_when_all_ended_unpicked`, `the_ports_line_lists_every_lane_port`, `the_card_opens_the_picked_lane_else_the_first_running_lane`.
- [ ] T018 [US2] Implement `ui/src/lib/arena.ts` (pure functions, cost by evidence after `observedCost` at `ui/src/surfaces/terminal/useThreads.ts:155-165`, research R7). Makes T017 pass; its exports gain readers in T022 (`exports.reachable.test.ts`), so T018 and T022 land in one commit.
- [ ] T019 [US2] Write failing test `task_list_returns_the_lanes_of_the_open_arena_and_none_for_an_ordinary_task` in `crates/tervin-app/tests/arena_launch.rs`.
- [ ] T020 [US2] `TaskCard.lanes` in `crates/tervin-app/src/work.rs` (`TaskCard` `:547`, `card()` `:2595`, `list_tasks` `:2677`) and `lanes: Lane[]` on `TaskCard` in `ui/src/lib/api.ts` (`:4780`). Makes T019 pass.
- [ ] T021 [P] [US2] Write failing tests in `ui/src/surfaces/board/board.dom.test.tsx` and `ui/src/surfaces/board/useboard.test.ts`: `a_card_with_three_lanes_draws_three_lane_rows_with_their_cost_words`, `a_relaunched_window_says_not_observed_running_for_every_unseen_lane`, `every_lane_ended_draws_the_waiting_border`.
- [ ] T022 [US2] Lane rows, card pill and ports line in `view()` (`ui/src/surfaces/board/useBoard.ts:785`, `meta` `:811`), drawn in `ui/src/surfaces/board/BoardSurface.tsx` with styles in `ui/src/surfaces/board/board.css`. Makes T021 pass.
- [ ] T023 [US2] Read what feeds `ui/src/shell/Bell.tsx` first (unverified whether lane completions enter it per Thread). Write `an_arena_whose_lanes_all_ended_is_one_decision_in_the_bell` in `ui/src/shell/bell.dom.test.tsx`; change the feed only if the test fails.

**Checkpoint**: US1 and US2 together are the MVP: launch an arena and watch every lane.

---

## Phase 5: User Story 3 - A judge scores on evidence, a person picks, the winner merges (P1)

**Goal**: per-lane evidence, a person's pick, the existing verdict on the winner, losers removed non-force.
**Independent test**: `cargo test -p tervin-app --test arena_verdict --no-fail-fast`.

- [ ] T024 [P] [US3] `GitService::resolve_tree` beside `resolve_commit` (`crates/git-service/src/lib.rs:478-489`) with `a_branch_tip_resolves_to_its_tree_and_equal_content_gives_equal_trees` in the test module at `:984`.
- [ ] T025 [US3] Write failing tests in `crates/tervin-app/tests/arena_verdict.rs` (uses T001): `a_verdict_before_any_pick_answers_arena_unpicked`, `a_pick_is_a_persons_row_and_makes_the_winner_the_tasks_checkout`, `approve_merges_exactly_the_picked_lanes_tip_as_one_commit`, `the_losers_worktrees_exist_when_the_verdict_is_recorded_and_are_gone_after_with_branches_kept`, `a_loser_with_uncommitted_work_is_kept_with_gits_words_on_its_row`, `reject_keeps_every_lane_until_archive_and_archive_removes_them_non_force`, `send_back_sends_the_note_to_the_picked_lane_and_stops_the_others`, `a_passing_block_naming_the_criterion_test_is_observed_passing_for_that_lane_only`, `a_criterion_with_no_test_name_is_never_observed_passing`, `three_lanes_with_equal_trees_are_reported_converged`.
- [ ] T026 [US3] `arena_pick` body and Tauri command in `crates/tervin-app/src/work.rs`, registered in `crates/tervin-app/src/lib.rs:1077`, `arenaPick` in `ui/src/lib/api.ts`; lands in one commit with T031, its caller.
- [ ] T027 [US3] `give_arena_verdict` in `crates/tervin-app/src/work.rs` (plan design note 3); `task_verdict` (`:1203`) and `answer_review_gate` (`:1299`) call it; `archive_with_cleanup` (`:1667`) removes a cancelled Task's lane worktrees non-force through `retire_unowned_worktree` (`:1640`). `give_verdict`, `squash_for_verdict` and `cleanup_approved` are not edited (SC-004).
- [ ] T028 [US3] `observe_arena_evidence` in `crates/tervin-app/src/work.rs` (research R6), called from the Thread event pump after `agent_blocks::apply` in `crates/tervin-app/src/commands.rs:4726-4728`.
- [ ] T029 [US3] `tree_sha` on candidate lanes of an open arena in the `task_list` command (`crates/tervin-app/src/work.rs:1044`) using T024. Makes T025 pass with T026 to T028.
- [ ] T030 [P] [US3] Write failing tests in a new `ui/src/surfaces/review/review.arena.dom.test.tsx`: `the_arena_section_draws_one_row_per_lane_with_its_criteria_note`, `no_lane_ended_draws_the_sentence_not_a_blank`, `approve_and_merge_says_pick_a_lane_first_until_a_pick_exists`, `pick_lane_b_calls_arena_pick_and_toasts`, `converged_lanes_draw_the_convergence_row_and_still_need_a_press`.
- [ ] T031 [US3] `ui/src/surfaces/review/useArena.ts` (new hook), the section in `ui/src/surfaces/review/ReviewSurface.tsx`, and `disabledReason` "Pick a lane first" in `ui/src/surfaces/review/useVerdict.ts` (`:5`, `:85-87`). Makes T030 pass. If `ui/src/components/empty.dom.test.tsx`'s census (`:158-170`) covers the new file, add its row in this commit.
- [ ] T032 [US3] Docs: the verdict paragraph in `docs/ARCHITECTURE.md` (`:207`) gains the pick and loser removal; `docs/superpowers/TODO.md`.

Judge Thread (waits on spec 012 US3, FR-002 and FR-005 for `Role.tools`):

- [ ] T033 [US3] Write failing tests in `crates/tervin-app/tests/arena_verdict.rs`: `a_read_only_judge_that_asks_to_write_is_denied_and_the_file_is_absent` (ACP `fs/write_text_file`, `crates/agent-runtime/src/acp/mod.rs:1896`), `a_judge_role_with_any_tool_but_read_is_refused_with_the_sentence`, `the_judges_lines_record_reported_states_and_its_message_is_kept_verbatim`.
- [ ] T034 [US3] Judge launch: `ArenaDraft.judge`, judge prompt (criteria and lane worktree paths only, fixed answer format), `kind = judge` lane, FR-006 refusal, in `crates/tervin-app/src/work.rs`; the judge choice in `ui/src/components/LaunchModal.tsx`.
- [ ] T035 [US3] Judge row and same-provider sentence (012 US4's, under 023 FR-002) in `ui/src/surfaces/review/useArena.ts`; a judge on a host without an enforced set is drawn "observed".

---

## Phase 6: User Story 4 - The graph, the trace and routing see N siblings (P2)

**Independent test**: `cargo test -p tervin-app --test run_trace --no-fail-fast`.

- [ ] T036 [US4] Write failing test `a_lane_runs_trace_export_names_its_lane_of_the_arena` in `crates/tervin-app/tests/run_trace.rs`.
- [ ] T037 [US4] "Arena lane B of 3." from `intent.arena` in `render_run_trace_markdown` (`crates/tervin-app/src/work.rs:872`); `run_trace` stays a pure read. Makes T036 pass.
- [ ] T038 [P] [US4] (waits on spec 010 FR-003 and FR-006) `three_lanes_and_a_judge_are_four_agent_nodes_in_one_cluster_with_no_edge` in `ui/src/surfaces/terminal/usefleet.test.ts`; no code expected (plan design note 4).

---

## Phase 7: Integrations that wait on sibling specs

- [ ] T039 [US1] (waits on 012 US1, FR-003) `an_open_plan_gate_refuses_the_arena_preview_and_creates_no_worktree` in `crates/tervin-app/tests/arena_launch.rs`; "Start arena run" dimmed with 012's reason in `ui/src/surfaces/board/useBoard.ts`, test in `useboard.test.ts`.
- [ ] T040 [US1] (waits on 002 FR-007) Write failing `each_lane_records_its_own_route_row` in `crates/tervin-app/tests/arena_launch.rs`.
- [ ] T041 [US1] (waits on 002) One `routes` row per lane through 002's write path in `crates/tervin-app/src/work.rs`.
- [ ] T042 [US1] (waits on 005 FR-001) Write failing `every_lane_thread_carries_the_one_role` in `crates/tervin-app/tests/arena_launch.rs`, then pass it in `crates/tervin-app/src/work.rs`.
- [ ] T043 [US1] (waits on 005 FR-003) `the_roles_instructions_appear_once_in_the_one_prompt` in `crates/tervin-app/tests/arena_launch.rs`; no code expected once 005 changes `launch_prompt`.
- [ ] T044 [US1] (waits on 012 US4 and 028 FR-006) Write failing `a_handoff_arena_sends_the_confirmed_packet_byte_identically_to_every_lane` (`kind: "handoff"`, one `bundle_sha256`, one `handoff.sent` per lane from the maker) in `crates/tervin-app/tests/arena_launch.rs`.
- [ ] T045 [US1] (waits on 012 US4 and 028) Handoff arena composition in `crates/tervin-app/src/work.rs` and the modal entry in `ui/src/components/LaunchModal.tsx`.
- [ ] T046 [US3] (waits on 013 US2) The winner's queue row prefix "Arena lane B, picked by you." with its test, in the files 013 creates.

---

## Phase 8: Polish

- [ ] T047 Check SC-004 by diff (no hunk inside `give_verdict`, `squash_for_verdict`, `cleanup_approved`), run the NUL-byte sweep from CLAUDE.md with `bash`, then `cargo fmt`, `cargo clippy`, `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; walk `specs/031-arena/quickstart.md`.

---

## Dependencies

- Phase 2 blocks everything. T002 before T006; T003 before T014, T026, T027.
- US1 (T008 to T016) before US2's host half (T019, T020) and US3.
- US2 and US3's UI halves are independent of each other after T020.
- US4's T036, T037 need only US1.
- Phase 7 tasks wait on the named specs; nothing else waits on them.
- Same-file chains (not parallel): `store.rs` T005, T006, T007; `work.rs` T009, T010, T014, T020, T026 to T029, T034, T037, T041, T042, T045; `arena_launch.rs` T008, T019, T039 to T044; `arena_verdict.rs` T025, T033.

## Parallel examples

- After Phase 2: T012 (modal test) and T013 (board test) together.
- US2: T017 (`arena.test.ts`) and T021 (board tests) together.
- US3: T024 (git-service) and T030 (Review dom test) together, beside T025.

## Implementation strategy

MVP is US1 plus US2 (P1, no sibling spec needed): an arena launches from one base and one prompt
and the card shows every lane honestly. US3's person-pick path follows and is also independent of
other specs; its judge Thread waits on 012. US4 is a test and one line until 010 lands.
