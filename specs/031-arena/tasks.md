---
description: "Task list for 031-arena"
---

# Tasks: Arena, best-of-N across hosts

**Input**: `specs/031-arena/` (plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md)

**Tests**: required by the constitution (Principle II). Every test task precedes the
implementation it proves, and every test is named as a claim about behaviour. Rust tests use real
temporary Git repositories, in-memory board and ledger stores and ACP peers over real pipes; a test
needing `git` or `python3` returns early when it is absent, as
`crates/tervin-app/tests/task_launch.rs:145-147` and `:261-265` do.

**Organization**: by user story. Tasks that wait on an unbuilt spec are collected in Phase 7 and
say which spec.

**Converged 2026-11-17** against `74c3a12a` (`origin/v3-p4-models`: waves 0, 1 and 3). Every line
number below is of that commit. No task was already done by the base: nothing in `crates/` or
`ui/src` names an arena, a lane or a pick (`grep -ri arena`, 2026-11-17). Corrections the merged
waves forced are in plan.md, "Spec claims checked and found false or imprecise".

**Round 1 of the two design reviews is on record** (`1983c7e5`, `specs/031-arena/reviews/`): board
schema and IPC both said NO-GO. The design was amended, documents only (plan.md, "Round 1 of the two
design reviews, and what round 2 asks"). A task on a protected surface names the round 2 brief it
waits on; a task taken out is `[DEFERRED]` with the plan.md entry that names the finding.

**Blocked markers**, each with who unblocks it:

- `[BLOCKED: review owed, brief <path>-round2.txt (round 2); the coordinating session runs it]`: the
  task changes a protected surface (plan.md, "Protected surfaces"). Round 1 of that surface's
  review said NO-GO (`1983c7e5`), the design was amended, and round 2 is owed: no code, and no
  failing test committed, until it says GO. Two briefs:
  `docs/superpowers/plans/2026-11-17-031-review-brief-board-schema-round2.txt` (part A) and
  `docs/superpowers/plans/2026-11-17-031-review-brief-ipc-round2.txt` (part B). A surface has at
  most three rounds (plan.md, the coordinating session's second rule).
- `[DECIDED: owner 2026-11-17, Q<n>; <the answer>]`: plan.md Q1 to Q4, which the owner answered on
  2026-11-17 ("Accept all four"). A task carrying this marker no longer waits on the owner; the
  answer is what it builds.
- `[BLOCKED: spec NNN, <what>; <who>]`: a sibling spec not yet built.
- `[BLOCKED: waits on TNNN]`: an ordinary dependency on a blocked task in this list.
- `[DEFERRED: plan.md D<n>]`: taken out of 031 after review round 1, under the coordinating
  session's rule to converge by narrowing; the entry names the finding. Not done, and not waiting
  on anything in this spec.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: parallel-safe (disjoint files, no dependency on an incomplete task)
- **[Story]**: US1 to US4 from spec.md

---

## Phase 1: Setup

- [ ] T001 [P] Create the shared arena test fixture in `crates/tervin-app/tests/arena_support/mod.rs`: the `Fixture` of `crates/tervin-app/tests/task_launch.rs:18-101` (real Git repo, `tervin_work::Store::open_in_memory`, `block_engine::Store::open_in_memory`, `preview_in` with N profiles), plus a writer for a Python ACP peer script that answers `initialize`, `session/new` and `session/prompt`, can report one command the ACP adapter normalises (`crates/agent-runtime/src/acp/normalize.rs`), and can exit before its first event. Included from each arena test with `mod arena_support;`. [BLOCKED: waits on T008, its first consumer; an included module nothing includes is never compiled, so it is written with the test that uses it]

---

## Phase 2: Foundational (blocks every story)

- [ ] T002 Plan the board schema change and have it reviewed before T004. Round 1 said NO-GO (`reviews/board-schema-review-round1.md`, `1983c7e5`); the amended plan is plan.md, "Protected surfaces", part A, with data-model.md and research R1, R4 and R5: `arenas` and `arena_lanes` in the batch, the number fixed only when the first of 012, 030 and 031 lands, `reserve_arena` and membership-checked lane steps, one owner at every moment, `decide_verdict` closing the arena, `delete_task` refusing, and the port union. [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-board-schema-round2.txt (round 2); the coordinating session runs it]
- [ ] T003 Plan the IPC surface change and have it reviewed before T014. The plan is written: plan.md, "Protected surfaces", part B (`arena_preview`, `arena_launch`, `arena_pick`, `TaskCard.lanes`, `give_arena_verdict` in `task_verdict` and `answer_review_gate`, `thread_stop` on a lane, Q6's `ArenaDraft.judge`, plan design notes 6 to 9). [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-ipc.txt; the coordinating session runs it]
- [ ] T004 Add `Arena`, `ArenaPhase`, `ArenaPick`, `ArenaLane`, `LaneOutcome` and `LaneCheckout` per data-model.md in `crates/tervin-work/src/model.rs` (beside `VerdictRecord` `:399`), re-exported from `crates/tervin-work/src/lib.rs` (`pub use model::{..}` at `:47`). The rows are the schema's shape. [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-board-schema-round2.txt (round 2); the coordinating session runs it]
- [ ] T005 Write failing store tests in the `#[cfg(test)]` module of `crates/tervin-work/src/store.rs` (`:3324`), each sequence from plan.md part A's operation table: `reserving_an_arena_checks_the_snapshot_once_and_claims_every_lane_together`; `lane_b_starts_on_the_reserved_snapshot_after_lane_a_finished` (B1's input); `a_lane_step_naming_another_arenas_lane_or_an_ended_lane_is_refused`; `a_finish_arriving_after_the_arena_left_launching_is_refused_and_ends_nothing`; `an_arena_is_refused_on_a_task_that_was_launched_before` (B6); `a_task_holds_at_most_one_arena`; `a_single_launch_claim_is_refused_while_the_task_has_an_arena_that_is_not_closed`; `a_single_launch_claim_is_refused_while_a_lane_claim_is_open_after_the_verdict`; `two_connections_reserving_one_task_leave_one_arena`; `a_reservation_and_a_single_launch_claim_exclude_each_other_in_either_order` (each pair on two connections to one file); `lane_ports_are_distinct_and_never_reuse_a_task_port_or_a_held_lane_port`; `a_failed_attempt_releases_its_own_port_and_a_present_checkout_keeps_its_number`; `a_single_launch_port_never_reuses_a_number_a_lane_holds`; `exhaustion_names_lane_allocations_and_how_each_is_released` (B6a); `a_pick_is_a_persons_and_copies_the_four_columns_in_its_transaction`; `a_pick_is_refused_outside_review_after_a_first_pick_and_once_the_arena_closed`; `approve_or_send_back_before_a_pick_is_refused_in_the_verdict_transaction`; `reject_without_a_pick_closes_the_arena`; `the_verdict_closes_the_arena_and_ends_the_picked_lane_in_its_own_transaction`; `an_approve_whose_squash_fails_leaves_the_arena_open`; `a_pick_after_an_approval_committed_is_refused` (B4's input); `send_back_without_a_live_thread_leaves_no_lane_open_and_the_task_launchable` and `send_back_then_recover_ended_return_leaves_no_lane_open` (B3's two inputs); `deleting_a_task_is_refused_while_a_lane_claim_is_open_or_a_lane_checkout_is_present` and `deleting_a_task_whose_lanes_are_settled_cascades_its_arena` (B7). [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-board-schema-round2.txt (round 2); the coordinating session runs it]
- [ ] T006 After T002's review: add `arenas` and `arena_lanes` to the `CREATE TABLE IF NOT EXISTS` batch beside `verdicts` (`store.rs:964-973`), no `Upgrade` entry (data-model.md; the rule at `store.rs:71-85`). `SCHEMA_VERSION` (`store.rs:53`) stays 5 in this task: the batch runs on the fresh in-memory files T005 opens at any number, and the number is T054's. Record here, before landing, whether any development build of this branch created these tables in a board file somebody keeps (data-model.md, "The schema number", rule 3). [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-board-schema-round2.txt (round 2); the coordinating session runs it]
- [ ] T007 Implement in `crates/tervin-work/src/store.rs` exactly plan.md part A's operation table: the private snapshot helper shared by `claim_task_launch` (`:1741-1813`) and `reserve_arena`; the arena and open-lane refusals in `claim_task_launch`; `allocate_arena_lane_port`, `finish_arena_lane` (the arena's first finish moves the Task to `in_progress` once, one transition row), `fail_arena_lane`, `open_arena`, `pick_arena_lane`, `end_arena_lane`, `set_lane_checkout`, `arena(task)`; the arena check and close inside `decide_verdict` (`:2364-2505`), before its writes; `delete_task` (`:2108-2115`) inside an immediate transaction with the lane refusal; the port union in `allocate_task_port_for_claim` (`:1683-1736`); the exhaustion sentence on `WorkError::PortRangeExhausted` (`:375-376`). Makes T005 pass. [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-board-schema-round2.txt (round 2); the coordinating session runs it]
- [ ] T054 The landing commit's schema number: rebase onto whichever of 012 and 030 landed first, raise `SCHEMA_VERSION` (`store.rs:53`) to the number free then with its reason in the comment, and write `a_file_stamped_at_the_previous_version_gains_the_arena_tables_on_open`; if T006 recorded a kept file with an earlier shape, the step is a shaped repair with a fixture for each shape. In the same commit: CLAUDE.md's Status sentence "is at schema N" (bound by `ui/src/design/docs-consistency.test.ts:1021-1038`), a paragraph on the arena tables beside `tervin-work`'s in `docs/ARCHITECTURE.md` (`:202-209`), and `docs/superpowers/TODO.md`. [BLOCKED: the first of specs 012, 030 and 031 to land fixes the number; the coordinating session lands them] [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-board-schema-round2.txt (round 2); the coordinating session runs it]

**Checkpoint**: the store holds arenas, lanes, ports and the pick; nothing in the window yet.

---

## Phase 3: User Story 1 - One card, N lanes, the same bytes to each (P1) MVP

**Goal**: an arena of 2 to 4 lanes launches from one base and one consented prompt.
**Independent test**: `cargo test -p tervin-app --test arena_launch --no-fail-fast`.

- [ ] T008 [US1] Write failing tests in `crates/tervin-app/tests/arena_launch.rs` (uses T001): `three_lanes_cut_three_worktrees_from_one_base_and_seal_one_prompt_hash` (three worktrees on `task/<key>-a|b|c`, one `base_sha`, three sealed Runs with the Task id and equal SHA-256 of `intent.prompt`, `intent.arena.of == 3`), `three_lanes_hold_three_distinct_ports_and_the_task_port_stays_null`, `the_task_moves_to_in_progress_once`, `a_lane_b_profile_that_is_not_installed_starts_nothing_on_any_lane` (`Located::NotInstalled`; same for `Unproven`), `one_candidate_is_refused_as_an_ordinary_launch` (`arena_lanes_too_few`), `a_fifth_lane_is_refused`, `a_lane_whose_peer_exits_before_its_first_event_is_failed_and_the_others_run`, `a_single_launch_is_refused_while_lanes_run`, `an_arena_preview_runs_no_fetch` (as `task_launch.rs:145` holds for one launch), `an_arena_launch_fetches_once_and_a_base_moved_by_that_fetch_starts_no_lane` (replaces "the base moving between lane previews": a preview no longer fetches, plan design note 6). [BLOCKED: waits on T007; review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-ipc.txt; the coordinating session runs it]
- [ ] T009 [US1] Generalise `attempt_launch` (`crates/tervin-app/src/work.rs:4346-4728`) over a private `LaunchSlot { Task, Lane { lane_id } }` that selects the claim (`:4446`), port (`:4557`), finish (`:4642`) and release (`:4720`) store calls, and lets an arena skip the fetch it has already made (`:4394-4403`, plan design note 6); `task_launch` (`:5047`) passes `Task`. `cargo test -p tervin-app --test task_launch --test task_verdict --no-fail-fast` stays green. [BLOCKED: waits on T007; review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-ipc.txt; the coordinating session runs it]
- [ ] T010 [US1] In `crates/tervin-app/src/work.rs`: `MAX_ARENA_LANES = 4` with FR-010's reason; lane-neutral `Branch:` and `Port:` lines for lane prompts (plan Q5; `launch_prompt` `:4273-4294`, recomposition `:4565-4574`); `ArenaDraft` (lanes carry `effort`, plan design note 9), `ArenaPreview`, `preview_arena` (per-lane `preview_launch` `:3945`, branch `task/<key>-<letter>` instead of the rule at `:4174-4187`, equal `base_sha`, letters per research R4, whole refusal naming the lane); `launch_arena` (one fetch, then per lane `attempt_launch` with `LaunchSlot::Lane`, `intent.arena`, failed lane recorded, continue); `Arenas` bounded ticket store on the pattern of `Launches` (`:3898-3933`). Makes T008 pass. [BLOCKED: waits on T009; review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-ipc.txt; the coordinating session runs it]
- [ ] T011 [US1] Add `pub arenas: crate::work::Arenas` beside `launches` in `crates/tervin-app/src/state.rs` (`:968`, default at `:1307`). [BLOCKED: waits on T010]
- [ ] T012 [P] [US1] Write failing tests in `ui/src/components/launchmodal.dom.test.tsx`: `candidates_at_two_repeat_the_model_block_once_per_lane`, `a_lane_without_a_model_says_pick_a_model_for_every_lane`, `the_prompt_is_shown_once_for_every_lane`, `the_branch_row_names_each_lane_and_the_base_once`, `the_cost_row_says_no_cost_basis_in_this_build_for_n_lanes`, `candidates_offers_no_more_than_the_hosts_max_lanes`. [DECIDED: owner 2026-11-17, Q2; the Candidates control and per-lane model as the spec's Design authority row "Launch modal, candidates" composes them, adjusting to the redesign as it lands] [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-ipc.txt; the coordinating session runs it]
- [ ] T013 [P] [US1] Write failing tests in `ui/src/surfaces/board/useboard.test.ts`: `the_card_menu_offers_start_arena_run_after_start_agent_run`, `an_arena_launch_toasts_arena_launched_with_the_lane_count`. [BLOCKED: waits on T014, which gives the menu row a modal to open]
- [ ] T014 [US1] After T003's review, in one commit: `arena_preview` and `arena_launch` Tauri commands in `crates/tervin-app/src/work.rs`, registered in `generate_handler!` (`crates/tervin-app/src/lib.rs:1140`, beside `:1242-1243`); `ArenaDraft`, `ArenaPreview`, `arenaPreview`, `arenaLaunch` in `ui/src/lib/api.ts` (beside `:5567-5568`); the Candidates `Segmented` row and per-lane Model blocks in `ui/src/components/LaunchModal.tsx` (`Segmented` imported at `:13`, the Isolation row at `:273`, the cost basis row at `:295`) and `ui/src/components/launch.css`. One commit because `ipc.registered.test.ts` binds the command to its `invoke()` caller. Makes T012 pass. [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-ipc.txt; the coordinating session runs it] [DECIDED: owner 2026-11-17, Q2; as T012]
- [ ] T015 [US1] "Start arena run" row in `menuFor` (`ui/src/surfaces/board/useBoard.ts:676-679`) opening the modal with Candidates at 2, and the launch toast in `launched` (`:921`, wired at `ui/src/surfaces/board/BoardSurface.tsx:501`). Makes T013 pass. [BLOCKED: waits on T014]
- [ ] T016 [US1] Docs in one commit with T014 or after it: `docs/ARCHITECTURE.md` (the launch section `:321-368` gains the lane slot, the one-prompt rule and the one fetch; the `ports.rs` paragraph at `:981` gains the union), `docs/AGENTS.md` (how to start an arena and what each lane receives, beside "Where a Thread works" `:345`), `docs/superpowers/TODO.md`. [BLOCKED: waits on T014]

**Checkpoint**: an arena launches and is sealed; the card still draws as a single Task (US2 next).

---

## Phase 4: User Story 2 - The card shows every lane, with cost where reported (P1)

**Goal**: one lane row per lane, observed cost words, honest absences.
**Independent test**: `pnpm exec vitest run --maxWorkers=4 ui/src/lib/arena.test.ts ui/src/surfaces/board`.

- [x] T017 [P] [US2] Write failing tests in `ui/src/lib/arena.test.ts` for the cost and absence words: `a_claude_snapshot_with_total_cost_reads_as_dollars`, `a_codex_snapshot_with_tokens_only_reads_tokens_only_with_the_count`, `a_thread_with_no_snapshot_reads_not_reported`, `a_lane_this_window_never_saw_reads_not_observed_running_and_never_stopped`. The pill, ports and open-target tests moved to T051. Done 2026-11-17 on `wave-4-031-arena`, watched failing (no module) before T018.
- [x] T018 [US2] Implement `laneCost` in `ui/src/lib/arena.ts` (pure, evidence only, after `railCost` in `ui/src/App.tsx:3310-3357` and `observedCost` in `ui/src/surfaces/terminal/useThreads.ts:155-177`, research R7). Makes T017 pass. Lands alone: `exports.reachable.test.ts` counts a test as a referrer (`:24-28`), so the card need not read it in the same commit. Done 2026-11-17 on `wave-4-031-arena`; no surface reads it until T022.
- [ ] T019 [US2] Write failing test `task_list_returns_the_lanes_of_the_open_arena_and_none_for_an_ordinary_task` in `crates/tervin-app/tests/arena_launch.rs`. [BLOCKED: waits on T010; review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-ipc.txt; the coordinating session runs it]
- [ ] T020 [US2] `TaskCard.lanes` in `crates/tervin-app/src/work.rs` (`TaskCard` `:553-558`, `card()` `:2682`, `list_tasks` `:2764`) and `lanes: Lane[]` on `TaskCard` in `ui/src/lib/api.ts` (`:5114`). Makes T019 pass. [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-ipc.txt; the coordinating session runs it]
- [ ] T021 [P] [US2] Write failing tests in `ui/src/surfaces/board/board.dom.test.tsx` and `ui/src/surfaces/board/useboard.test.ts`: `a_card_with_three_lanes_draws_three_lane_rows_with_their_cost_words`, `a_relaunched_window_says_not_observed_running_for_every_unseen_lane`, `every_lane_ended_draws_the_waiting_border`. [BLOCKED: waits on T020] [DECIDED: owner 2026-11-17, Q2; the lane rows as the spec's Design authority row "Board card" composes them, adjusting to the redesign as it lands]
- [ ] T022 [US2] Lane rows, card pill and ports line in `view()` (`ui/src/surfaces/board/useBoard.ts:785-817`, `meta` `:811`, `pill` `:803`), drawn in `ui/src/surfaces/board/BoardSurface.tsx` with styles in `ui/src/surfaces/board/board.css`, reading `laneCost` (T018) and T051's words. Makes T021 pass. [BLOCKED: waits on T020 and T051] [DECIDED: owner 2026-11-17, Q2; as T021]
- [ ] T023 [US2] Read 2026-11-17: the bell is fed per Thread. `bellItems` (`ui/src/lib/store.ts:8387`) adds one row per Thread from `threadsNeedingUser` (`:8196`), so three lanes that all end `awaiting_input` are three rows, and the test below would fail as the tree stands. Write `an_arena_whose_lanes_all_ended_is_one_decision_in_the_bell` in `ui/src/shell/bell.dom.test.tsx`, then group lane Threads under their Task in `bellItems`. [BLOCKED: waits on T020, the only source that says which Threads are lanes of one Task]
- [ ] T051 [US2] Write failing tests in `ui/src/lib/arena.test.ts`, then add to `ui/src/lib/arena.ts`: `the_card_pill_is_running_while_any_lane_works_and_waiting_on_you_when_all_ended_unpicked` (`arenaCardPill`), `the_ports_line_lists_every_lane_port`, `the_card_opens_the_picked_lane_else_the_first_running_lane` (`arenaOpenTarget`). Split from T017 and T018 on 2026-11-17. [DECIDED: owner 2026-11-17, Q3; the card's one pill shows the arena's state while lanes run, per-lane pills only on lane rows] [DECIDED: owner 2026-11-17, Q2; the lane rows as the spec's Design authority row "Board card" composes them] [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-ipc.txt; the coordinating session runs it, for the lane fields these read]

**Checkpoint**: US1 and US2 together are the MVP: launch an arena and watch every lane.

---

## Phase 5: User Story 3 - A judge scores on evidence, a person picks, the winner merges (P1)

**Goal**: per-lane evidence, a person's pick, the existing verdict on the winner, losers removed non-force.
**Independent test**: `cargo test -p tervin-app --test arena_verdict --no-fail-fast`.

- [x] T024 [P] [US3] `GitService::resolve_tree` beside `resolve_commit` (`crates/git-service/src/lib.rs:484-495`) with `a_branch_tip_resolves_to_its_tree_and_equal_content_gives_equal_trees` in the test module. Done 2026-11-17 on `wave-4-031-arena`; the test was watched failing (no such method) first, against a real repository.
- [ ] T025 [US3] Write failing tests in `crates/tervin-app/tests/arena_verdict.rs` (uses T001): `a_verdict_before_any_pick_answers_arena_unpicked`, `a_pick_is_a_persons_row_and_makes_the_winner_the_tasks_checkout`, `approve_merges_exactly_the_picked_lanes_tip_as_one_commit`, `the_losers_worktrees_exist_when_the_verdict_is_recorded_and_are_gone_after_with_branches_kept`, `a_loser_with_uncommitted_work_is_kept_with_gits_words_on_its_row`, `reject_keeps_every_lane_until_archive_and_archive_removes_them_non_force`, `send_back_sends_the_note_to_the_picked_lane_and_stops_the_others`, `a_passing_block_naming_the_criterion_test_is_observed_passing_for_that_lane_only`, `a_criterion_with_no_test_name_is_never_observed_passing`, `three_lanes_with_equal_trees_are_reported_converged`. [BLOCKED: waits on T010 and T007]
- [ ] T026 [US3] `arena_pick` body and Tauri command in `crates/tervin-app/src/work.rs`, registered in `crates/tervin-app/src/lib.rs:1140`, `arenaPick` in `ui/src/lib/api.ts`; lands in one commit with T031, its caller. [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-ipc.txt; the coordinating session runs it]
- [ ] T027 [US3] `give_arena_verdict` in `crates/tervin-app/src/work.rs` (plan design notes 3 and 8); `task_verdict` (`:1245-1260`) and `answer_review_gate` (`:1342-1361`) call it; `archive_with_cleanup` (`:1754`) removes a cancelled Task's lane worktrees non-force through `retire_unowned_worktree` (`:1727-1752`). `give_verdict` (`:1368`), `squash_for_verdict` (`:1602`) and `cleanup_approved` (`:1681`) are not edited (SC-004). [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-ipc.txt; the coordinating session runs it] [DECIDED: owner 2026-11-17, Q1; the losing lanes' branches are kept on Approve (FR-008), and nothing here calls `delete_branch` (`crates/git-service/src/lib.rs:737`) on one]
- [ ] T028 [US3] ~~`observe_arena_evidence` in `crates/tervin-app/src/work.rs` (research R6), called from the Thread event pump after `agent_blocks::apply` in `crates/tervin-app/src/commands.rs:5340`.~~ [DEFERRED: plan.md D1; board review round 1, B8 to B10]
- [ ] T029 [US3] `tree_sha` on candidate lanes of an open arena in the `task_list` command (`crates/tervin-app/src/work.rs:1051`) using T024. Makes T025 pass with T026 to T028. [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-ipc.txt; the coordinating session runs it (its question 8)]
- [ ] T030 [P] [US3] Write failing tests in a new `ui/src/surfaces/review/review.arena.dom.test.tsx`: `the_arena_section_draws_one_row_per_lane_with_its_criteria_note`, `no_lane_ended_draws_the_sentence_not_a_blank`, `approve_and_merge_says_pick_a_lane_first_until_a_pick_exists`, `pick_lane_b_calls_arena_pick_and_toasts`, `converged_lanes_draw_the_convergence_row_and_still_need_a_press`. [BLOCKED: waits on T020 and T026] [DECIDED: owner 2026-11-17, Q2; the Arena section in Review as the spec's Design authority row "Review, Arena" composes it, adjusting to the redesign as it lands]
- [ ] T031 [US3] `ui/src/surfaces/review/useArena.ts` (new hook), the section in `ui/src/surfaces/review/ReviewSurface.tsx`, and `disabledReason` "Pick a lane first" in `ui/src/surfaces/review/useVerdict.ts` (`Disabled` `:5`, `disabled()` `:82-87`; drawn by `VerdictBar.tsx`). Makes T030 pass. If `ui/src/components/empty.dom.test.tsx`'s census (Review's row at `:604`) covers the new file, add its row in this commit. [BLOCKED: waits on T026 and T030] [DECIDED: owner 2026-11-17, Q2; as T030]
- [ ] T032 [US3] Docs: the verdict section in `docs/ARCHITECTURE.md` (`:273-319`) gains the pick and loser removal; `docs/superpowers/TODO.md`. [BLOCKED: waits on T027]

Judge Thread (deferred whole, plan.md D2):

- [ ] T033 [US3] ~~Write failing tests in `crates/tervin-app/tests/arena_verdict.rs`: `a_read_only_judge_that_asks_to_write_is_denied_and_the_file_is_absent` (ACP `fs/write_text_file`, `crates/agent-runtime/src/acp/mod.rs:2106`), `a_judge_role_with_any_tool_but_read_is_refused_with_the_sentence`, `the_judges_lines_record_reported_states_and_its_message_is_kept_verbatim`.~~ [DEFERRED: plan.md D2; board review round 1 B11, IPC review round 1 I13; it also waited on spec 012's `Role.tools`]
- [ ] T034 [US3] ~~Judge launch: `ArenaDraft.judge`, judge prompt (criteria and lane worktree paths only, fixed answer format), `kind = judge` lane, FR-006 refusal, in `crates/tervin-app/src/work.rs`; the judge choice in `ui/src/components/LaunchModal.tsx`.~~ [DEFERRED: plan.md D2; as T033]
- [ ] T035 [US3] ~~Judge row and same-provider sentence (012 US4's, under 023 FR-002) in `ui/src/surfaces/review/useArena.ts`; a judge on a host without an enforced set is drawn "observed".~~ [DEFERRED: plan.md D2; as T033]

---

## Phase 6: User Story 4 - The graph, the trace and routing see N siblings (P2)

**Independent test**: `cargo test -p tervin-app --test run_trace --no-fail-fast`.

- [ ] T036 [US4] Write failing test `a_lane_runs_trace_export_names_its_lane_of_the_arena` in `crates/tervin-app/tests/run_trace.rs`. [BLOCKED: waits on T010, which writes the `intent.arena` key this reads; its shape is in the IPC review]
- [ ] T037 [US4] "Arena lane B of 3." from `intent.arena` in `render_run_trace_markdown` (`crates/tervin-app/src/work.rs:879-948`); `run_trace` (`:964`) stays a pure read. Makes T036 pass. [BLOCKED: waits on T036]
- [ ] T038 [P] [US4] `three_lanes_and_a_judge_are_four_agent_nodes_in_one_cluster_with_no_edge` in `ui/src/surfaces/terminal/usefleet.test.ts`; no code expected (plan design note 4). [BLOCKED: spec 010, FR-003 and FR-006 (the Trace view's cluster by sealed Run `task_id`); wave 2, not started] [BLOCKED: waits on T010]

---

## Phase 7: Integrations that wait on sibling specs

- [ ] T039 [US1] `an_open_plan_gate_refuses_the_arena_preview_and_creates_no_worktree` in `crates/tervin-app/tests/arena_launch.rs`; "Start arena run" dimmed with 012's reason in `ui/src/surfaces/board/useBoard.ts`, test in `useboard.test.ts`. [BLOCKED: spec 012, US1 FR-003 (the Plan gate refusal in `task_launch`); wave-4-012-coordinator] [BLOCKED: waits on T010 and T015]
- [ ] T040 [US1] Write failing `each_lane_records_its_own_route_row` in `crates/tervin-app/tests/arena_launch.rs`. [BLOCKED: spec 002, FR-007 (the `routes` table); wave 4, not started]
- [ ] T041 [US1] One `routes` row per lane through 002's write path in `crates/tervin-app/src/work.rs`. [BLOCKED: spec 002, as T040; wave 4, not started]
- [ ] T042 [US1] Write failing `every_lane_thread_carries_the_one_role` in `crates/tervin-app/tests/arena_launch.rs`, then pass it in `crates/tervin-app/src/work.rs`. [BLOCKED: spec 005, FR-001 (the Role on the Thread row); wave 4, not started] [DECIDED: owner 2026-11-17, Q4; every lane uses one Role]
- [ ] T043 [US1] `the_roles_instructions_appear_once_in_the_one_prompt` in `crates/tervin-app/tests/arena_launch.rs`; no code expected once 005 changes `launch_prompt`. The owner decided on 2026-11-14 that Role instructions go in the prompt and the launch preview shows the whole composed prompt (road-to-standard plan, carried decision 13). [BLOCKED: spec 005, FR-003; wave 4, not started]
- [ ] T044 [US1] Write failing `a_handoff_arena_sends_the_confirmed_packet_byte_identically_to_every_lane` (`kind: "handoff"`, one `bundle_sha256`, one `handoff.sent` per lane from the maker) in `crates/tervin-app/tests/arena_launch.rs`. [BLOCKED: spec 012 US4 (Handoff ready) and spec 028 FR-006 (the press bound to the packet's digest; no `bundle_sha256` exists in `crates/` or `ui/src`); wave-4-012-coordinator for 012, unassigned for 028]
- [ ] T045 [US1] Handoff arena composition in `crates/tervin-app/src/work.rs` and the modal entry in `ui/src/components/LaunchModal.tsx`. [BLOCKED: spec 012 US4 and spec 028, as T044]
- [ ] T046 [US3] The winner's queue row prefix "Arena lane B, picked by you." with its test, in the files 013 creates. [BLOCKED: spec 013, US2 (the merge queue); wave 5, not started]

---

## Phase 7b: Found by convergence on 2026-11-17

Each is a defect the plan would have shipped against the tree as it now stands; plan.md design
notes 6 to 8.

- [ ] T048 [US1] Write failing `stopping_a_lanes_thread_before_the_pick_waits_for_its_container_and_keeps_its_checkout` in `crates/tervin-app/tests/arena_verdict.rs`, then make `stop_before_retirement` (`crates/tervin-app/src/work.rs:1546-1593`), `retire_unowned_worktree` (`:1727-1752`) and `archive_with_cleanup` (`:1754`) read `arena_lanes` as owners, so `thread_stop` (`crates/tervin-app/src/commands.rs:6213-6239`) never retires a lane's checkout (design note 7). [BLOCKED: waits on T007; review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-ipc.txt; the coordinating session runs it (its question 2)]
- [ ] T049 [US1] Fetch once per arena: covered by T008's `an_arena_launch_fetches_once_and_a_base_moved_by_that_fetch_starts_no_lane` and T009's skipped fetch (design note 6). Kept as its own line so the review's answer to its question 3 has a place to land. [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-ipc.txt; the coordinating session runs it]
- [ ] T050 [US3] ~~Write failing `approving_a_container_arena_stops_the_losers_before_the_quarantine_reads_their_records` in `crates/tervin-app/tests/arena_verdict.rs` (a container record per lane, as the 008 tests write them), then order `give_arena_verdict` so (design note 8).~~ [DEFERRED: plan.md D5; IPC review round 1, I1's container half and I5. An arena's lanes are worktrees only]

---

## Phase 8: Polish

- [ ] T047 Check SC-004 by diff (no hunk inside `give_verdict`, `squash_for_verdict`, `cleanup_approved`), run the NUL-byte sweep from CLAUDE.md with `bash`, then `cargo fmt`, `cargo clippy`, `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; walk `specs/031-arena/quickstart.md`. [BLOCKED: waits on every task above it]

---

## Dependencies

- Phase 2 blocks everything but T017, T018 and T024. T002's review before T004 to T007 and T028; T003's review before T009, T010, T014, T020, T026, T027, T029, T034, T048 to T050.
- US1 (T008 to T016) before US2's host half (T019, T020) and US3.
- US2 and US3's UI halves are independent of each other after T020.
- US4's T036, T037 need only US1.
- Phase 7 tasks wait on the named specs; nothing else waits on them.
- Same-file chains (not parallel): `store.rs` T005, T006, T007; `work.rs` T009, T010, T014, T020, T026 to T029, T034, T037, T041, T042, T045, T048, T050; `arena_launch.rs` T008, T019, T039 to T044; `arena_verdict.rs` T025, T033, T048, T050; `arena.ts` T018, T051.

## Parallel examples

- After Phase 2: T012 (modal test) and T013 (board test) together.
- US2: T051 (`arena.test.ts`) and T021 (board tests) together.
- US3: T030 (Review dom test) beside T025.

## Implementation strategy

MVP is US1 plus US2 (P1, no sibling spec needed): an arena launches from one base and one prompt
and the card shows every lane honestly. US3's person-pick path follows and is also independent of
other specs; its judge Thread waits on 012. US4 is a test and one line until 010 lands.

On 2026-11-17 only T017, T018 and T024 could be built: everything else changes the board schema
or the IPC surface, waits on one that does, is an owner decision, or waits on a sibling spec.
