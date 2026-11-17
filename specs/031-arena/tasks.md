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

**Rounds 1 and 2 of the two design reviews are on record** (`1983c7e5`, `dcfe89c0`,
`specs/031-arena/reviews/`): board schema and IPC said NO-GO both times. The design was amended
after each, documents only (plan.md, "Round 1 of the two design reviews" and "Round 2 of the two
design reviews, and what round 3 asks"). A task on a protected surface names the round 3 brief it
waits on; a task taken out is `[DEFERRED]` with the plan.md entry that names the finding. **Round 3
is the last** (plan.md, the coordinating session's second rule): a finding it leaves at P3 becomes a
task here, and a finding it leaves at P2 is deferred out of 031 with that finding as its reason.

**Blocked markers**, each with who unblocks it:

- `[BLOCKED: review owed, brief <path>-round3.txt (round 3); the coordinating session runs it]`: the
  task changes a protected surface (plan.md, "Protected surfaces"). Rounds 1 and 2 of that
  surface's review said NO-GO (`1983c7e5`, `dcfe89c0`), the design was amended after each, and
  round 3 is owed: no code, and no failing test committed, until it says GO. Two briefs:
  `docs/superpowers/plans/2026-11-17-031-review-brief-board-schema-round3.txt` (part A) and
  `docs/superpowers/plans/2026-11-17-031-review-brief-ipc-round3.txt` (part B). A surface has at
  most three rounds (plan.md, the coordinating session's second rule), so this is its last.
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

- [ ] T001 [P] Create the shared arena test fixture in `crates/tervin-app/tests/arena_support/mod.rs`: the `Fixture` of `crates/tervin-app/tests/task_launch.rs:18-101` (real Git repo, `tervin_work::Store::open_in_memory`, `block_engine::Store::open_in_memory`, `preview_in` with N profiles), plus a writer for a Python ACP peer script that answers `initialize`, `session/new` and `session/prompt` and can exit before its first event. Included from each arena test with `mod arena_support;`. (The command report the first version wanted was for per-lane evidence, deferred, D1.) [BLOCKED: waits on T008, its first consumer; an included module nothing includes is never compiled, so it is written with the test that uses it]

---

## Phase 2: Foundational (blocks every story)

- [ ] T002 Plan the board schema change and have it reviewed before T004. Rounds 1 and 2 said NO-GO (`reviews/board-schema-review-round1.md`, `1983c7e5`; `reviews/board-schema-review-round2.md`, `dcfe89c0`); the amended plan is plan.md, "Protected surfaces", part A, with data-model.md and research R1, R4 and R5: `arenas` and `arena_lanes` in the batch, the number fixed only when the first of 012, 030 and 031 lands, `reserve_arena` and membership-checked lane steps, one owner at every moment, `decide_verdict` closing the arena only when armed by the attempt it records, a checkout `unknown` until observed, `delete_task` refusing until every checkout is a confirmed `absent`, the pick taking only a lane that still holds its checkout and number, and the port union. [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-board-schema-round3.txt (round 3); the coordinating session runs it]
- [ ] T003 Plan the IPC surface change and have it reviewed before T009. Round 1 said NO-GO (`reviews/ipc-review-round1.md`, `1983c7e5`); the amended plan is plan.md, "Protected surfaces", part B, design notes 1 to 3 and 6 to 11, contracts/ipc.md and research R2, R3 and R8: the arena guard and its lock order; validate, stop the losers, `give_verdict` unchanged, recorded read from the arena; the reviewed pick on both verdict commands; lane-aware Stop, archive and delete; one fetch bound to the retained preparation; one ticket for the whole draft; `ArenaLaunched` naming every started lane. [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-ipc-round2.txt (round 2); the coordinating session runs it]
- [ ] T004 Add `Arena`, `ArenaPhase`, `ArenaPick`, `ArenaLane`, `LaneOutcome` and `LaneCheckout` per data-model.md in `crates/tervin-work/src/model.rs` (beside `VerdictRecord` `:399`), re-exported from `crates/tervin-work/src/lib.rs` (`pub use model::{..}` at `:47`). The rows are the schema's shape. [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-board-schema-round3.txt (round 3); the coordinating session runs it]
- [ ] T005 Write failing store tests in the `#[cfg(test)]` module of `crates/tervin-work/src/store.rs` (`:3324`), each sequence from plan.md part A's operation table: `reserving_an_arena_checks_the_snapshot_once_and_claims_every_lane_together`; `lane_b_starts_on_the_reserved_snapshot_after_lane_a_finished` (B1's input); `a_lane_step_naming_another_arenas_lane_or_an_ended_lane_is_refused`; `a_finish_arriving_after_the_arena_left_launching_is_refused_and_ends_nothing`; `an_arena_is_refused_on_a_task_that_was_launched_before` (B6); `a_task_holds_at_most_one_arena`; `a_single_launch_claim_is_refused_while_the_task_has_an_arena_that_is_not_closed`; `a_single_launch_claim_is_refused_while_a_lane_claim_is_open_after_the_verdict`; `two_connections_reserving_one_task_leave_one_arena`; `a_reservation_and_a_single_launch_claim_exclude_each_other_in_either_order` (each pair on two connections to one file); `lane_ports_are_distinct_and_never_reuse_a_task_port_or_a_held_lane_port`; `a_failed_attempt_whose_checkout_git_kept_keeps_its_port_and_the_next_lane_gets_another` (BR2-4's input: A fails before start with 49152 allocated and git refuses the removal, then B allocates); `a_failed_attempt_whose_checkout_is_absent_releases_its_number`; `a_single_launch_port_never_reuses_a_number_a_lane_holds`; `exhaustion_names_lane_allocations_and_says_archive_cannot_release_an_open_claim` (B6a, BR2-6); `a_lane_is_reserved_with_its_checkout_unknown_and_a_refused_finish_leaves_it_unknown`; `a_stop_never_changes_a_lane_checkout`; `deleting_a_task_is_refused_after_a_refused_finish_and_a_confirmed_stop` (BR2-3's input: B fails before its checkout, A starts, `move_task(InReview)`, A's finish refused, `end_arena_lane(A)`, then `delete_task` refused on A's `unknown` checkout); `a_lane_checkout_never_leaves_absent_and_never_becomes_unknown_again`; `a_pick_is_a_persons_and_copies_the_four_columns_in_its_transaction`; `a_pick_is_refused_outside_review_after_a_first_pick_and_once_the_arena_closed`; `a_pick_is_refused_for_a_lane_whose_checkout_is_absent_or_whose_number_another_task_holds` (BR2-2's input: A stopped and `present`, git's list no longer names it so it is recorded `absent`, U allocates 49152, then the pick of A is refused; and the same pick with a Task row forced onto A's number is refused); `a_failed_or_claimed_lane_cannot_be_picked` (BR2-2); `approve_or_send_back_before_a_pick_is_refused_in_the_verdict_transaction`; `reject_without_a_pick_closes_the_arena`; `the_verdict_closes_the_arena_and_ends_the_picked_lane_in_its_own_transaction`; `the_verdict_refuses_to_close_an_arena_no_attempt_armed`; `the_closed_arena_names_the_attempt_that_armed_it_and_a_later_arm_is_refused` (IR2-3's store half); `a_verdict_on_a_reopened_task_whose_arena_closed_writes_nothing_to_the_arena` (IR2-3's input: Reject with a pick, `Cancelled` to `Backlog` to `InProgress` to `InReview`, then Approve); `an_approve_whose_squash_fails_leaves_the_arena_open`; `a_pick_after_an_approval_committed_is_refused` (B4's input); `send_back_without_a_live_thread_leaves_no_lane_open_and_the_task_launchable` and `send_back_then_recover_ended_return_leaves_no_lane_open` (B3's two inputs); `deleting_a_task_is_refused_while_a_lane_claim_is_open_or_a_lane_checkout_is_present_or_unknown` and `deleting_a_task_whose_lanes_are_settled_cascades_its_arena` (B7). BR2-1's input is a host test (T025), because the refusal that meets it is the host's: the store cannot observe a process. [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-board-schema-round3.txt (round 3); the coordinating session runs it]
- [ ] T006 After T002's review: add `arenas` and `arena_lanes` to the `CREATE TABLE IF NOT EXISTS` batch beside `verdicts` (`store.rs:964-973`), no `Upgrade` entry (data-model.md; the rule at `store.rs:71-85`). `SCHEMA_VERSION` (`store.rs:53`) stays 5 in this task: the batch runs on the fresh in-memory files T005 opens at any number, and the number is T054's. Record here, before landing, whether any development build of this branch created these tables in a board file somebody keeps, whether that file was fresh or upgraded from versions 1 to 4 (data-model.md, "The schema number", rule 3; BR2-5). [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-board-schema-round3.txt (round 3); the coordinating session runs it]
- [ ] T007 Implement in `crates/tervin-work/src/store.rs` exactly plan.md part A's operation table: the private snapshot helper shared by `claim_task_launch` (`:1741-1813`) and `reserve_arena`; the arena and open-lane refusals in `claim_task_launch`; `reserve_arena` writing every lane's checkout `unknown`; `allocate_arena_lane_port`, `finish_arena_lane` (the arena's first finish moves the Task to `in_progress` once, one transition row), `fail_arena_lane` (keeps the lane's `port`), `open_arena`, `pick_arena_lane` (outcome, checkout and held-number checks), `end_arena_lane` (checkout unchanged), `set_lane_checkout` (only the transitions part A's table lists), `arm_arena_verdict`, `arena(task)`; the arena check and close inside `decide_verdict` (`:2364-2505`), before its writes, refusing an unarmed arena and closing beside its `verdict_attempt`; the comment at `:2437-2439`, which says the answered gate records the reviewed Thread, rewritten to say an arena's gate carries no Thread and the arena's pick names it (BR2-7); `delete_task` (`:2108-2115`) inside an immediate transaction with the lane refusal; the port union in `allocate_task_port_for_claim` (`:1683-1736`), counting `present` and `unknown`; the exhaustion sentence on `WorkError::PortRangeExhausted` (`:375-376`). Makes T005 pass. [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-board-schema-round3.txt (round 3); the coordinating session runs it]
- [ ] T054 The landing commit's schema number: rebase onto whichever of 012 and 030 landed first, raise `SCHEMA_VERSION` (`store.rs:53`) to the number free then with its reason in the comment, and write `a_file_stamped_at_the_previous_version_gains_the_arena_tables_on_open`; if T006 recorded a kept file with an earlier shape, the step is a shaped repair with a fixture for each shape. In the same commit: CLAUDE.md's Status sentence "is at schema N" (bound by `ui/src/design/docs-consistency.test.ts:1021-1038`), a paragraph on the arena tables beside `tervin-work`'s in `docs/ARCHITECTURE.md` (`:202-209`), and `docs/superpowers/TODO.md`. [BLOCKED: the first of specs 012, 030 and 031 to land fixes the number; the coordinating session lands them] [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-board-schema-round3.txt (round 3); the coordinating session runs it]

**Checkpoint**: the store holds arenas, lanes, ports and the pick; nothing in the window yet.

---

## Phase 3: User Story 1 - One card, N lanes, the same bytes to each (P1) MVP

**Goal**: an arena of 2 to 4 lanes launches from one base and one consented prompt.
**Independent test**: `cargo test -p tervin-app --test arena_launch --no-fail-fast`.

- [ ] T008 [US1] Write failing tests in `crates/tervin-app/tests/arena_launch.rs` (uses T001): `three_lanes_cut_three_worktrees_from_one_base_and_seal_one_prompt_hash` (three worktrees on `task/<key>-a|b|c`, one `base_sha`, three sealed Runs with the Task id and equal SHA-256 of `intent.prompt`, `intent.arena.of == 3`); `every_lane_receives_the_previewed_bytes_unchanged`; `three_lanes_hold_three_distinct_ports_and_the_task_port_stays_null`; `the_task_moves_to_in_progress_once`; `a_lane_b_profile_that_is_not_installed_starts_nothing_on_any_lane` (`Located::NotInstalled`; same for `Unproven`); `one_candidate_is_refused_as_an_ordinary_launch` (`arena_lanes_too_few`); `a_fifth_lane_is_refused`; `a_container_isolation_is_refused_for_an_arena` (D5); `an_arena_is_refused_on_a_task_that_was_launched_before` (D3); `a_task_edited_between_two_lane_previews_refuses_the_arena_preview` (note 2); `a_lane_whose_peer_exits_before_its_first_event_is_failed_and_the_others_run`; `a_lane_that_started_and_whose_finish_write_failed_is_reported_started_and_keeps_its_claim` (I7); `a_launch_where_no_lane_starts_answers_arena_not_started_and_closes_the_arena`; `a_single_launch_is_refused_while_lanes_run`; `an_arena_preview_runs_no_fetch` (as `task_launch.rs:145` holds for one launch); `an_arena_launch_fetches_once_and_a_base_moved_by_that_fetch_starts_no_lane`; `the_ticket_binds_count_profiles_models_efforts_role_isolation_and_base` (a changed field answers `stale_preview`, I10); `a_model_or_effort_the_lanes_runtime_does_not_offer_refuses_the_preview_naming_the_lane` (I9). [BLOCKED: waits on T007] [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-ipc-round2.txt (round 2); the coordinating session runs it]
- [ ] T009 [US1] Generalise `attempt_launch` (`crates/tervin-app/src/work.rs:4346-4728`) over a private `LaunchSlot { Task, Lane { arena, lane, base: &CheckedBase } }` (research R2, plan design notes 1 and 6): for a lane, the claim step is a membership check, the port, finish and failure steps are the lane store calls, the fetch and base check (`:4390-4403`) are skipped because `CheckedBase` proves they ran once, and the retained prompt bytes are submitted without the recomposition at `:4565-4574`. `task_launch` (`:5047`) passes `Task`. `cargo test -p tervin-app --test task_launch --test task_verdict --no-fail-fast` stays green. [BLOCKED: waits on T007] [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-ipc-round2.txt (round 2); the coordinating session runs it]
- [ ] T010 [US1] In `crates/tervin-app/src/work.rs`: `MAX_ARENA_LANES = 4` with FR-010's reason; the arena mode of the one prompt renderer (design note 2; `launch_prompt` `:4273-4294`); `ArenaDraft` (lanes carry `effort`), `ArenaPreview`, `ArenaLaunched` (contracts/ipc.md); `preview_arena` (per-lane `preview_launch` `:3945`, branch `task/<key>-<letter>`, one snapshot, one prompt and one `base_sha` across lanes, the Worktree-only and never-launched refusals, whole refusal naming the lane); `launch_arena` (ticket, one fetch yielding `CheckedBase`, `reserve_arena`, per-lane `attempt_launch` with `LaunchSlot::Lane`, every started lane registered with its own problems, `open_arena`); `Arenas`, the single-use ticket store on the pattern of `Launches` (`:3898-3933`) binding the whole ordered draft and the retained preparation. Makes T008 pass. [BLOCKED: waits on T009] [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-ipc-round2.txt (round 2); the coordinating session runs it]
- [ ] T011 [US1] Add `pub arenas: crate::work::Arenas` beside `launches` and `pub arena_guard: tokio::sync::Mutex<()>` beside `verdicts` in `crates/tervin-app/src/state.rs` (`:968-970`, defaults at `:1307-1308`), and the guard on `VerdictHost` (`work.rs:1164-1174`) so the lifecycle tests can drive it without a webview. [BLOCKED: waits on T010]
- [ ] T012 [P] [US1] Write failing tests in `ui/src/components/launchmodal.dom.test.tsx`: `candidates_at_two_repeat_the_model_block_once_per_lane`, `each_lane_shows_its_effort_beside_its_model`, `a_lane_without_a_model_says_pick_a_model_for_every_lane`, `the_prompt_is_shown_once_for_every_lane`, `the_branch_row_names_each_lane_and_the_base_once`, `the_press_names_the_number_of_agents_and_the_copy_says_each_uses_its_own_quota` (I10), `the_cost_row_says_no_cost_basis_in_this_build_for_n_lanes`, `candidates_offers_no_more_than_the_hosts_max_lanes`. [DECIDED: owner 2026-11-17, Q2; the Candidates control and per-lane model as the spec's Design authority row "Launch modal, candidates" composes them, adjusting to the redesign as it lands] [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-ipc-round2.txt (round 2); the coordinating session runs it]
- [ ] T013 [P] [US1] Write failing tests in `ui/src/surfaces/board/useboard.test.ts`: `the_card_menu_offers_start_arena_run_after_start_agent_run`, `an_arena_launch_toasts_arena_launched_with_the_lane_count`. [BLOCKED: waits on T014, which gives the menu row a modal to open]
- [ ] T014 [US1] After T003's review, in one commit: `arena_preview` and `arena_launch` Tauri commands in `crates/tervin-app/src/work.rs`, registered in `generate_handler!` (`crates/tervin-app/src/lib.rs`, beside `:1242-1243`); `ArenaDraft`, `ArenaPreview`, `ArenaLaunched`, `arenaPreview`, `arenaLaunch` in `ui/src/lib/api.ts` (beside `:5567-5568`); the Candidates `Segmented` row, per-lane model and effort, and the "Launch N agents" press in `ui/src/components/LaunchModal.tsx` (`Segmented` imported at `:13`, the Isolation row at `:273`, the cost basis row at `:295`) and `ui/src/components/launch.css`. One commit because `ipc.registered.test.ts` binds the command to its `invoke()` caller. Makes T012 pass. [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-ipc-round2.txt (round 2); the coordinating session runs it] [DECIDED: owner 2026-11-17, Q2; as T012]
- [ ] T015 [US1] "Start arena run" row in `menuFor` (`ui/src/surfaces/board/useBoard.ts:676-679`) opening the modal with Candidates at 2, and the launch toast in `launched` (`:921`, wired at `ui/src/surfaces/board/BoardSurface.tsx:501`). Makes T013 pass. [BLOCKED: waits on T014]
- [ ] T016 [US1] Docs in one commit with T014 or after it: `docs/ARCHITECTURE.md` (the launch section `:321-368` gains the lane slot, the reservation, the one-prompt rule and the one fetch; the `ports.rs` paragraph at `:981` gains the union), `docs/AGENTS.md` (how to start an arena and what each lane receives, beside "Where a Thread works" `:345`), `SECURITY.md`'s `git-service` row (`:153`) gaining "once per arena launch" (I8; destinations, payload and consent unchanged), `docs/superpowers/TODO.md`. [BLOCKED: waits on T014]

**Checkpoint**: an arena launches and is sealed; the card still draws as a single Task (US2 next).

---

## Phase 4: User Story 2 - The card shows every lane, with cost where reported (P1)

**Goal**: one lane row per lane, observed cost words, honest absences.
**Independent test**: `pnpm exec vitest run --maxWorkers=4 ui/src/lib/arena.test.ts ui/src/surfaces/board`.

- [x] T017 [P] [US2] Write failing tests in `ui/src/lib/arena.test.ts` for the cost and absence words: `a_claude_snapshot_with_total_cost_reads_as_dollars`, `a_codex_snapshot_with_tokens_only_reads_tokens_only_with_the_count`, `a_thread_with_no_snapshot_reads_not_reported`, `a_lane_this_window_never_saw_reads_not_observed_running_and_never_stopped`. The pill, ports and open-target tests moved to T051. Done 2026-11-17 on `wave-4-031-arena`, watched failing (no module) before T018.
- [x] T018 [US2] Implement `laneCost` in `ui/src/lib/arena.ts` (pure, evidence only, after `railCost` in `ui/src/App.tsx:3310-3357` and `observedCost` in `ui/src/surfaces/terminal/useThreads.ts:155-177`, research R7). Makes T017 pass. Lands alone: `exports.reachable.test.ts` counts a test as a referrer (`:24-28`), so the card need not read it in the same commit. Done 2026-11-17 on `wave-4-031-arena`; no surface reads it until T022.
- [ ] T019 [US2] Write failing test `task_list_returns_the_arena_and_its_lanes_and_none_for_an_ordinary_task` in `crates/tervin-app/tests/arena_launch.rs`. [BLOCKED: waits on T010] [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-ipc-round2.txt (round 2); the coordinating session runs it]
- [ ] T020 [US2] `TaskCard.arena` in `crates/tervin-app/src/work.rs` (`TaskCard` `:553-558`, `card()` `:2682`, `list_tasks` `:2764`) and `arena: ArenaView | null` on `TaskCard` in `ui/src/lib/api.ts` (`:5114`). No tree is read here. Makes T019 pass. [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-ipc-round2.txt (round 2); the coordinating session runs it]
- [ ] T021 [P] [US2] Write failing tests in `ui/src/surfaces/board/board.dom.test.tsx` and `ui/src/surfaces/board/useboard.test.ts`: `a_card_with_three_lanes_draws_three_lane_rows_with_their_cost_words`, `a_relaunched_window_says_not_observed_running_for_every_unseen_lane`, `every_lane_ended_draws_the_waiting_border`. [BLOCKED: waits on T020] [DECIDED: owner 2026-11-17, Q2; the lane rows as the spec's Design authority row "Board card" composes them, adjusting to the redesign as it lands]
- [ ] T022 [US2] Lane rows, card pill and ports line in `view()` (`ui/src/surfaces/board/useBoard.ts:785-817`, `meta` `:811`, `pill` `:803`), drawn in `ui/src/surfaces/board/BoardSurface.tsx` with styles in `ui/src/surfaces/board/board.css`, reading `laneCost` (T018) and T051's words. Makes T021 pass. [BLOCKED: waits on T020 and T051] [DECIDED: owner 2026-11-17, Q2; as T021]
- [ ] T023 [US2] Read 2026-11-17: the bell is fed per Thread. `bellItems` (`ui/src/lib/store.ts:8387`) adds one row per Thread from `threadsNeedingUser` (`:8196`), so three lanes that all end `awaiting_input` are three rows, and the test below would fail as the tree stands. Write `an_arena_whose_lanes_all_ended_is_one_decision_in_the_bell` in `ui/src/shell/bell.dom.test.tsx`, then group lane Threads under their Task in `bellItems`. [BLOCKED: waits on T020, the only source that says which Threads are lanes of one Task]
- [ ] T051 [US2] Write failing tests in `ui/src/lib/arena.test.ts`, then add to `ui/src/lib/arena.ts`: `the_card_pill_is_running_while_any_lane_works_and_waiting_on_you_when_all_ended_unpicked` (`arenaCardPill`), `the_ports_line_lists_every_lane_port`, `the_card_opens_the_picked_lane_else_the_first_running_lane` (`arenaOpenTarget`). Split from T017 and T018 on 2026-11-17. [DECIDED: owner 2026-11-17, Q3; the card's one pill shows the arena's state while lanes run, per-lane pills only on lane rows] [DECIDED: owner 2026-11-17, Q2; the lane rows as the spec's Design authority row "Board card" composes them] [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-ipc-round2.txt (round 2); the coordinating session runs it, for the lane fields these read]

**Checkpoint**: US1 and US2 together are the MVP: launch an arena and watch every lane.

---

## Phase 5: User Story 3 - A person picks, the winner merges (P1; the judge and per-lane evidence deferred, plan.md D1 and D2)

**Goal**: per-lane evidence, a person's pick, the existing verdict on the winner, losers removed non-force.
**Independent test**: `cargo test -p tervin-app --test arena_verdict --no-fail-fast`.

- [x] T024 [P] [US3] `GitService::resolve_tree` beside `resolve_commit` (`crates/git-service/src/lib.rs:484-495`) with `a_branch_tip_resolves_to_its_tree_and_equal_content_gives_equal_trees` in the test module. Done 2026-11-17 on `wave-4-031-arena`; the test was watched failing (no such method) first, against a real repository.
- [ ] T025 [US3] Write failing tests in `crates/tervin-app/tests/arena_verdict.rs` (uses T001): `a_verdict_before_any_pick_answers_arena_unpicked`; `a_pick_is_a_persons_and_makes_the_winner_the_tasks_checkout`; `a_pick_outside_review_or_after_a_first_pick_is_refused`; `approve_merges_exactly_the_picked_lanes_tip_as_one_commit`; `the_losers_are_stopped_before_the_verdict_and_their_worktrees_exist_when_it_is_recorded`; `after_approve_the_losers_worktrees_are_gone_and_their_branches_kept`; `a_loser_with_uncommitted_work_is_kept_with_gits_words_on_its_row`; `a_loser_whose_stop_is_not_confirmed_refuses_the_verdict_and_records_nothing` (I1); `a_verdict_whose_reviewed_pick_is_not_the_arenas_is_refused_before_any_lane_stops` (I2's input); `a_pick_waits_on_a_verdict_in_progress_and_is_then_refused` (the guard); `an_approval_whose_winner_cleanup_fails_still_stops_and_removes_the_losers_and_reports_both` (I3's input); `reject_keeps_every_lane_until_archive_and_archive_removes_them_non_force_with_branches_kept` (I4's input); `send_back_sends_the_note_to_the_picked_lane_and_the_losers_are_stopped_first`; `send_back_without_a_live_winner_leaves_the_task_launchable`; `three_lanes_with_equal_trees_are_listed_converged`. [BLOCKED: waits on T010 and T007] [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-ipc-round2.txt (round 2); the coordinating session runs it]
- [ ] T026 [US3] `arena_pick` body and Tauri command in `crates/tervin-app/src/work.rs` under the arena guard, with contracts/ipc.md's four refusals (`arena_not_open`, `arena_lane_unknown`, `arena_picked`, `arena_pick_state`), registered in `crates/tervin-app/src/lib.rs`, `arenaPick` in `ui/src/lib/api.ts`; lands in one commit with T031, its caller. [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-ipc-round2.txt (round 2); the coordinating session runs it]
- [ ] T027 [US3] `give_arena_verdict` in `crates/tervin-app/src/work.rs` (design notes 3 and 10; contracts/ipc.md, "Verdict on an arena"): under the arena guard, validate the Task, gate, note and reviewed pick before stopping anything; stop and end the losers this window holds, confirmed, refusing on an unconfirmed stop; `give_verdict` (`:1368`) unchanged; "recorded" read from the arena; after Approve each loser's checkout removed with `remove_thread_worktree` (`:1661`) and no branch deletion, `set_lane_checkout` recording the result; a later `give_verdict` error reported with the losers' outcomes. `task_verdict` (`:1245-1260`) and `answer_review_gate` (`:1342-1361`) call it. `task_archive`'s lane cleanup in `archive_with_cleanup` (`:1754`): every ended lane's present checkout removed non-force, never through `retire_unowned_worktree` or `retire_worktree`, branches kept. `give_verdict`, `squash_for_verdict` (`:1602`) and `cleanup_approved` (`:1681`) are not edited (SC-004). [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-ipc-round2.txt (round 2); the coordinating session runs it] [DECIDED: owner 2026-11-17, Q1; the losing lanes' branches are kept on Approve (FR-008), and nothing here calls `delete_branch` (`crates/git-service/src/lib.rs:737`) on one]
- [ ] T028 [US3] ~~`observe_arena_evidence` in `crates/tervin-app/src/work.rs` (research R6), called from the Thread event pump after `agent_blocks::apply` in `crates/tervin-app/src/commands.rs:5340`.~~ [DEFERRED: plan.md D1; board review round 1, B8 to B10]
- [ ] T029 [US3] `GateReview.arena` and `GateReview.trees` in `gate_list` (`crates/tervin-app/src/work.rs:1220`, `list_review_gates`), the trees through T024's `resolve_tree` for an open arena's lanes only, on the blocking worker `gate_list` already uses, a tip that does not resolve as `None` (I11); `api.ts` `GateReview` (`:4934`). Makes T025's convergence test pass with T026 and T027. [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-ipc-round2.txt (round 2); the coordinating session runs it]
- [ ] T030 [P] [US3] Write failing tests in a new `ui/src/surfaces/review/review.arena.dom.test.tsx`: `the_arena_section_draws_one_row_per_lane_with_host_model_effort_cost_and_state`, `no_criterion_state_is_drawn_for_a_lane` (D1), `approve_and_merge_says_pick_a_lane_first_until_a_pick_exists`, `pick_lane_b_calls_arena_pick_and_toasts_and_rereads_the_listing`, `the_pick_buttons_are_gone_once_a_pick_exists`, `the_verdict_sends_the_listed_pick` (`useVerdict.ts`, I2), `converged_lanes_draw_the_identical_committed_diffs_row_and_still_need_a_press`, `a_lane_whose_tree_is_unavailable_draws_unavailable_and_no_convergence_row`. [BLOCKED: waits on T020, T026 and T053] [DECIDED: owner 2026-11-17, Q2; the Arena section in Review as the spec's Design authority row "Review, Arena" composes it, adjusting to the redesign as it lands]
- [ ] T031 [US3] `ui/src/surfaces/review/useArena.ts` (new hook) reading `GateReview.arena` and `trees`, the section in `ui/src/surfaces/review/ReviewSurface.tsx`, and in `ui/src/surfaces/review/useVerdict.ts` the `disabledReason` "Pick a lane first" (`Disabled` `:5`, `disabled()` `:82-87`; drawn by `VerdictBar.tsx`) and the listed pick sent as `reviewedPick` (`:98-100`). Makes T030 pass. If `ui/src/components/empty.dom.test.tsx`'s census (Review's row at `:604`) covers the new file, add its row in this commit. [BLOCKED: waits on T026, T030 and T053] [DECIDED: owner 2026-11-17, Q2; as T030]
- [ ] T032 [US3] Docs: the verdict section in `docs/ARCHITECTURE.md` (`:273-319`) gains the arena guard, the pick, the arena closing in `decide_verdict`'s transaction and loser removal with branches kept; `docs/superpowers/TODO.md`. [BLOCKED: waits on T027]

Judge Thread (deferred whole, plan.md D2):

- [ ] T033 [US3] ~~Write failing tests in `crates/tervin-app/tests/arena_verdict.rs`: `a_read_only_judge_that_asks_to_write_is_denied_and_the_file_is_absent` (ACP `fs/write_text_file`, `crates/agent-runtime/src/acp/mod.rs:2106`), `a_judge_role_with_any_tool_but_read_is_refused_with_the_sentence`, `the_judges_lines_record_reported_states_and_its_message_is_kept_verbatim`.~~ [DEFERRED: plan.md D2; board review round 1 B11, IPC review round 1 I13; it also waited on spec 012's `Role.tools`]
- [ ] T034 [US3] ~~Judge launch: `ArenaDraft.judge`, judge prompt (criteria and lane worktree paths only, fixed answer format), `kind = judge` lane, FR-006 refusal, in `crates/tervin-app/src/work.rs`; the judge choice in `ui/src/components/LaunchModal.tsx`.~~ [DEFERRED: plan.md D2; as T033]
- [ ] T035 [US3] ~~Judge row and same-provider sentence (012 US4's, under 023 FR-002) in `ui/src/surfaces/review/useArena.ts`; a judge on a host without an enforced set is drawn "observed".~~ [DEFERRED: plan.md D2; as T033]

---

## Phase 6: User Story 4 - The graph, the trace and routing see N siblings (P2)

**Independent test**: `cargo test -p tervin-app --test run_trace --no-fail-fast`.

- [ ] T036 [US4] Write failing test `a_lane_runs_trace_export_names_its_lane_of_the_arena` in `crates/tervin-app/tests/run_trace.rs`. [BLOCKED: waits on T010, which writes the `intent.arena` key this reads; its shape is in the IPC review, round 2]
- [ ] T037 [US4] "Arena lane B of 3." from `intent.arena` in `render_run_trace_markdown` (`crates/tervin-app/src/work.rs:879-948`); `run_trace` (`:964`) stays a pure read. Makes T036 pass. [BLOCKED: waits on T036]
- [ ] T038 [P] [US4] `three_lanes_are_three_agent_nodes_in_one_cluster_with_no_edge` (the judge's fourth node is deferred, D2) in `ui/src/surfaces/terminal/usefleet.test.ts`; no code expected (plan design note 4). [BLOCKED: spec 010, FR-003 and FR-006 (the Trace view's cluster by sealed Run `task_id`); wave 2, not started] [BLOCKED: waits on T010]

---

## Phase 7: Integrations that wait on sibling specs

- [ ] T039 [US1] `an_open_plan_gate_refuses_the_arena_preview_and_creates_no_worktree` in `crates/tervin-app/tests/arena_launch.rs`; "Start arena run" dimmed with 012's reason in `ui/src/surfaces/board/useBoard.ts`, test in `useboard.test.ts`. [BLOCKED: spec 012, US1 FR-003 (the Plan gate refusal in `task_launch`); wave-4-012-coordinator] [BLOCKED: waits on T010 and T015]
- [ ] T040 [US1] Write failing `each_lane_records_its_own_route_row` in `crates/tervin-app/tests/arena_launch.rs`. [BLOCKED: spec 002, FR-007 (the `routes` table); wave 4, not started]
- [ ] T041 [US1] One `routes` row per lane through 002's write path in `crates/tervin-app/src/work.rs`. [BLOCKED: spec 002, as T040; wave 4, not started]
- [ ] T042 [US1] Write failing `every_lane_thread_carries_the_one_role` in `crates/tervin-app/tests/arena_launch.rs`, then pass it in `crates/tervin-app/src/work.rs`. [BLOCKED: spec 005, FR-001 (the Role on the Thread row); wave 4, not started] [DECIDED: owner 2026-11-17, Q4; every lane uses one Role]
- [ ] T043 [US1] `the_roles_instructions_appear_once_in_the_one_prompt` in `crates/tervin-app/tests/arena_launch.rs`; no code expected once 005 changes `launch_prompt`. The owner decided on 2026-11-14 that Role instructions go in the prompt and the launch preview shows the whole composed prompt (road-to-standard plan, carried decision 13). [BLOCKED: spec 005, FR-003; wave 4, not started]
- [ ] T044 [US1] Write failing `a_handoff_arena_sends_the_confirmed_packet_byte_identically_to_every_lane` (`kind: "handoff"`, one `bundle_sha256`, one `handoff.sent` per lane from the maker) in `crates/tervin-app/tests/arena_launch.rs`. [BLOCKED: spec 012 US4 (Handoff ready) and spec 028 FR-006 (the press bound to the packet's digest; no `bundle_sha256` exists in `crates/` or `ui/src`); wave-4-012-coordinator for 012, unassigned for 028] A handoff arena is a new shape on `arena_launch` that round 2 of the IPC review does not cover; it needs a review of its own when 012 US4 and 028 land.
- [ ] T045 [US1] Handoff arena composition in `crates/tervin-app/src/work.rs` and the modal entry in `ui/src/components/LaunchModal.tsx`. [BLOCKED: spec 012 US4 and spec 028, as T044] A handoff arena is a new shape on `arena_launch` that round 2 of the IPC review does not cover; it needs a review of its own when 012 US4 and 028 land.
- [ ] T046 [US3] The winner's queue row prefix "Arena lane B, picked by you." with its test, in the files 013 creates. [BLOCKED: spec 013, US2 (the merge queue); wave 5, not started]

---

## Phase 7b: Found by convergence on 2026-11-17

Each is a defect the plan would have shipped against the tree as it now stands; plan.md design
notes 6 to 8.

- [ ] T048 [US1] Write failing `stopping_a_lanes_thread_before_the_pick_ends_its_claim_and_keeps_its_checkout_and_branch`, `a_lane_whose_finish_was_never_written_is_recognized_by_its_thread_and_path` and `a_lane_this_window_does_not_hold_keeps_its_claim_when_stopped` in `crates/tervin-app/tests/arena_verdict.rs`, then make `thread_stop` (`crates/tervin-app/src/commands.rs:6214-6239`) take the arena guard and recognize a lane by Thread or path on its lane row, stop it with `stop_confirmed`, end its claim through `end_arena_lane` once confirmed, and answer `WorktreeOutcome::Kept` naming the Task and lane, never reaching `retire_unowned_worktree` (`work.rs:1727-1752`) or `retire_worktree` for a lane (design note 7, I4). [BLOCKED: waits on T007] [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-ipc-round2.txt (round 2); the coordinating session runs it]
- [ ] T049 [US1] Fetch once per arena: covered by T008's `an_arena_launch_fetches_once_and_a_base_moved_by_that_fetch_starts_no_lane` and T009's `CheckedBase` (design note 6, I8). Kept as its own line so round 2's answer on I8 has a place to land. [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-ipc-round2.txt (round 2); the coordinating session runs it]
- [ ] T050 [US3] ~~Write failing `approving_a_container_arena_stops_the_losers_before_the_quarantine_reads_their_records` in `crates/tervin-app/tests/arena_verdict.rs` (a container record per lane, as the 008 tests write them), then order `give_arena_verdict` so (design note 8).~~ [DEFERRED: plan.md D5; IPC review round 1, I1's container half and I5. An arena's lanes are worktrees only]

---

## Phase 7c: Found by design review round 1 on 2026-11-17

- [ ] T052 [US3] Write failing `deleting_a_task_is_refused_while_a_lane_runs_and_names_the_lane` (I6's input: two running worktree lanes before any pick, no container records, `tasks.thread_id` NULL) and `a_lane_checkout_removed_by_hand_no_longer_refuses_deletion` in `crates/tervin-app/tests/arena_verdict.rs`, then make `task_delete` (`crates/tervin-app/src/work.rs:1110-1121`, body `delete_task` at `:2902`) take the arena guard, record `absent` for each `present` lane checkout git's own worktree list no longer names, and pass the store's refusal through with its sentence (plan.md part A, "Deletion"; contracts/ipc.md, "task_delete"). [BLOCKED: waits on T007] [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-board-schema-round2.txt (round 2); the coordinating session runs it] [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-ipc-round2.txt (round 2); the coordinating session runs it]
- [ ] T053 [US3] The reviewed pick (I2): write failing `a_verdict_from_a_listing_that_showed_no_pick_is_refused_after_another_window_picked` in `crates/tervin-app/tests/arena_verdict.rs`, then add `reviewed_pick: Option<String>` to `task_verdict` and `gate_answer` (`crates/tervin-app/src/work.rs:1245`, `:1262`) and `answer_review_gate` (`:1342`), `GateReview.arena` with its pick (`:1156-1161`), and `reviewedPick` on `taskVerdict` and `gateAnswer` in `ui/src/lib/api.ts` (`:4954-4957`). One commit with T031, which sends it, because `review.verdict.dom.test.tsx` (`:79`, `:88`) asserts the arguments each wrapper is called with. [BLOCKED: waits on T027] [BLOCKED: review owed, brief docs/superpowers/plans/2026-11-17-031-review-brief-ipc-round2.txt (round 2); the coordinating session runs it]

---

## Phase 8: Polish

- [ ] T047 Check SC-004 by diff (no hunk inside `give_verdict`, `squash_for_verdict`, `cleanup_approved`), run the NUL-byte sweep from CLAUDE.md with `bash`, then `cargo fmt`, `cargo clippy`, `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; walk `specs/031-arena/quickstart.md`. [BLOCKED: waits on every task above it]

---

## Dependencies

- Phase 2 blocks everything but T017, T018 and T024. T002's round 3 review before T004 to T007 and T052's store half; T003's round 2 review before T008 to T010, T012, T014, T019, T020, T025 to T027, T029, T048, T049, T051 to T053. T054 waits on the first of 012, 030 and 031 to land. T028, T033 to T035 and T050 are deferred and wait on nothing here.
- US1 (T008 to T016) before US2's host half (T019, T020) and US3.
- US2 and US3's UI halves are independent of each other after T020.
- US4's T036, T037 need only US1.
- Phase 7 tasks wait on the named specs; nothing else waits on them.
- Same-file chains (not parallel): `store.rs` T005, T006, T007, T054; `work.rs` T009, T010, T014, T020, T026, T027, T029, T037, T041, T042, T045, T052, T053; `arena_launch.rs` T008, T019, T039 to T044; `arena_verdict.rs` T025, T048, T052, T053; `arena.ts` T018, T051.

## Parallel examples

- After Phase 2: T012 (modal test) and T013 (board test) together.
- US2: T051 (`arena.test.ts`) and T021 (board tests) together.
- US3: T030 (Review dom test) beside T025.

## Implementation strategy

MVP is US1 plus US2 (P1, no sibling spec needed): an arena launches from one base and one prompt
and the card shows every lane honestly. US3's person-pick path follows and is also independent of
other specs. The judge, per-lane evidence and container lanes are deferred (plan.md D1, D2, D5). US4 is a test and one line until 010 lands.

On 2026-11-17 only T017, T018 and T024 could be built: everything else changes the board schema
or the IPC surface, waits on one that does, is an owner decision, or waits on a sibling spec.
