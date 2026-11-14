---

description: "Task list for 028-handoff-packet"
---

# Tasks: The handoff packet (Context Bundle format v2)

**Input**: Design documents from `specs/028-handoff-packet/` (plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md)

**Prerequisites**: plan.md, spec.md, research.md (R1-R12), data-model.md, contracts/packet-format.md, contracts/ipc.md, contracts/handoff-sent.md

**Tests**: Required by the constitution (Principle II) and by every story's Independent Test. Each test task comes before the implementation it proves, and must be seen failing first. Tests drive the real thing: real event streams, a real SQLite file in a temp dir, a real ACP agent (Python) over a real pipe. A test needing `python3` or `git` returns early naming the missing binary.

**Organization**: by user story. File paths are repository-relative. [P] only where the files are disjoint from every other unfinished task in the same phase.

**Commit rule** (CLAUDE.md, "Some changes are atomic"): a task that touches a bound pair says which consistency test binds it; those files move in one commit.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup (review gates and baseline)

**Purpose**: the two changes Principle IV names get a written plan and an adversarial review before any code.

- [ ] T001 Run the baseline on a fresh worktree of `v3-p4-models` and record the totals in the PR description (no file changes): `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`. A red baseline is reported, not fixed here.
- [ ] T002 [P] Write the IPC plan and request `/codex:adversarial-review` on it, kept outside tracked files: the `thread_handoff` arguments and `HandoffResponse` fields, `ThreadStartRequest.packet`, `thread_send`'s fourth argument, `ThreadStartResponse.handoff_record_problem`, `PacketSend` and `check_packet_send`'s three refusals, `record_handoff`'s Run and two event writes, and the `task_launch` deferral, exactly as in `specs/028-handoff-packet/contracts/ipc.md` and `contracts/handoff-sent.md`. Stop and report if the review requires a design change; T009, T010, T033 and T035 do not start until it is answered.
- [x] T003 [P] Write the schema plan and request `/codex:adversarial-review` on it, kept outside tracked files: `command.completed.exit_observed` (`#[serde(default)]`, false on old rows), `blocks.exit_witness TEXT` NULL appended to the DDL in `crates/block-engine/src/store.rs:257-285` and to `ADDED` at `store.rs:653-661`, the read in `row_to_block` (`store.rs:2849`) and the summary select (`store.rs:962`), and whether the change also takes the next free `SCHEMA_VERSION` (currently 2, `store.rs:39`) when it lands, against `store.rs:60-79`, which says a new column needs no step (plan.md Open question 6). T021 and T022 do not start until it is answered. **Stage 5:** Answered by `docs/superpowers/plans/2026-11-08-028-stage5-observers.md` over seven Codex rounds: no schema change. The `blocks.exit_witness` column was dropped in revision 3, because a Block cannot say which execution an exit belongs to; the event field alone carries the observation.

---

## Phase 2: Foundational (blocking prerequisites)

**Purpose**: the command pairing fix (research R3). US1's cut test and US3's in-flight step both depend on it.

- [X] T004 Write the failing tests in the `tests` module of `crates/agent-runtime/src/handoff.rs` (beside `command_output_attaches_to_the_command_it_belongs_to`, `:986`): `a_command_keeps_its_own_output_not_its_predecessors` builds three commands each as `command.started`, `command.output`, `command.completed` (the order all three normalisers emit: `claude/normalize.rs:1138` then `:1168`, `acp/normalize.rs:509` then `:523`, `codex/normalize.rs:341` then `:389`) with distinct output, and asserts each `CommandRecord.excerpt` holds its own command's output and the first command is not `(output with no recorded command)`. The existing completed-then-output test stays unchanged and must still pass. (landed 2026-11-05, uncommitted)
- [ ] T005 Implement the pairing in `ContextBundle::from_events` in `crates/agent-runtime/src/handoff.rs:258`: `command.started` pushes a record with `exit_code: None` and marks it open; `command.output` attaches to the open record when there is one, otherwise behaves as at `:329-345`; `command.completed` closes the open record with its exit code, or pushes a new record when none is open (today's behaviour). Also track `tool.requested` by `tool_use_id`, closed by `tool.completed` with the same id, and keep the still-open steps for T026 (no rendering change in this task). Comment the why, not the what. (the command pairing landed 2026-11-05, uncommitted: `command.started` opens a record, output attaches to it, `command.completed` closes it; the `tool.requested` / `tool.completed` tracking is not done)

**Checkpoint**: `cargo test -p agent-runtime handoff` green, with T004 failing before T005.

---

## Phase 3: User Story 1 - A packet is bounded, names what it cut, and is read in full before it is sent (Priority: P1) MVP

**Goal**: every packet is at most 2,000 estimated tokens or says by how much it is over, names its cuts, carries a `## Packet` line, and is read and edited in full in a modal before a send.

**Independent Test**: the three US1 tests in `handoff.rs` plus the modal dom test; a v1 briefing still reads back as today.

### Tests for User Story 1

- [ ] T006 [US1] Write the failing tests in the `tests` module of `crates/agent-runtime/src/handoff.rs`, beside `long_lists_are_capped_and_the_remainder_is_counted` (`:1403`): `a_packet_over_the_ceiling_is_cut_in_the_named_order_and_says_what_it_cut` (forty commands, each `command.started`, a 600-character single-line `command.output`, `command.completed`; the last two exit 1, the rest 0; two `permission.denied`; a 3,000-character final `agent.message`; asserts `prompt.chars().count() <= 8_000`, that `## Not included` names exactly the applied cuts in US1's order, "N earlier commands" with N = 40 minus commands rendered, "excerpts of M commands" with M = rendered commands whose excerpt was dropped, both refusals present, both non-zero commands keep their excerpts, and `bundle.cut` equals the named cuts); `a_packet_under_the_ceiling_is_not_cut` (twelve commands with 80-character excerpts: every excerpt rendered, `cut` empty, no cut named); `a_packet_still_over_after_every_cut_is_produced_and_says_by_how_much` (a task and refusals large enough that the never-cut sections exceed 8,000 characters: a prompt is returned, `over_ceiling_by` is `Some`, refusals intact); `a_packet_names_its_format_and_where_it_was_built` (last section is `## Packet` reading "Format tervin.handoff/2. Built by Tervin from Thread <id> at <time>."); `a_briefing_without_a_packet_line_is_read_as_v1` (a v1 `to_prompt` text with the `## Packet` section removed, arriving as `user.prompted`, lifts task, origin and refusals as today and sets no version); `a_rendering_handed_over_through_another_tool_is_a_task_not_a_briefing` (a text opening with `BRIEFING_OPENING` followed by "handed over through Stint" and `## Refused actions` then `- none`: `refusals.is_empty()` and `task` holds the text).
- [ ] T007 [US1] Write the failing integration test `the_estimate_in_the_response_is_the_one_the_prompt_was_cut_against` in a new `crates/tervin-app/tests/handoff_packet.rs`: append a forty-command stream to a real `block_engine::Store` opened in a temp dir, call `tervin_app::commands::prepare_handoff`, assert `tokens_estimate == prompt.chars().count().div_ceil(4)` and `cut` matches the prompt's `## Not included`; and `an_empty_thread_has_no_packet` asserts `no_events` (US3 scenario 5's first half). The file header states that it drives the pure helpers the `#[tauri::command]` bodies call, not the commands themselves (the form of `crates/tervin-app/tests/thread_worktrees.rs:801-804`).
- [ ] T008 [P] [US1] Write the failing dom test `ui/src/components/handoffmodal.dom.test.tsx`: Hand off opens a modal holding the whole packet in an editable mono block; the facts line reads "about T tokens of 2,000; cut: N earlier commands, excerpts of M commands" for a cut packet and "about 640 tokens of 2,000" with no cut for an uncut one (fixture prompt of 2,560 characters); editing the box shows `edited`, recomputes the estimate from the box and leaves every count unchanged; an over-ceiling packet shows "over the ceiling by about N tokens; refusals, tests, left out and ask of next are never cut"; Launch calls `threadStart` with the box text for a profile target and `threadSend` for a running-Thread target; closing calls neither. Rewrite the composer-landing assertions of `ui/src/components/threadpanel.handoff.dom.test.tsx` (`:220`, `:271`, `:288`, `:319`) and the strip assertions of `ui/src/components/threadpanel.briefing.dom.test.tsx` (`:173`, `:191`, `:227`, `:236`, `:262`) to read from the modal; leave `the_gate_names_the_strip_uses_are_the_ones_the_briefing_is_written_with` (`:299`) and `a_plan_pushed_to_a_new_thread_is_not_described_as_a_briefing` (`:271`) unchanged in claim.

### Implementation for User Story 1

- [ ] T009 [US1] Implement the fit in `crates/agent-runtime/src/handoff.rs`: constants `PACKET_CEILING_TOKENS = 2_000` and `CHARS_PER_TOKEN = 4`, each with the spec's reason written beside it (US1; `:108-113` is the precedent); fields `cut: Vec<String>`, `tokens_estimate: usize`, `over_ceiling_by: Option<usize>`, `version: String`, `from_thread: Option<String>`, `built_at: Option<tervin_core::Timestamp>` (`#[serde(default)]` so old JSON reads); `pub fn fit(&mut self)` applying the six cuts in order with the exact wordings of data-model.md ("excerpts of M commands"; "N earlier commands" replacing the entry written at `:462-470`; `carried_briefing` to 2,000 characters; files beyond six; last message to 1,000 characters; "the task, cut at 1,200 characters; the Thread's first prompt holds the rest"), never cutting refusals, tests or `## Packet`; `## Packet` rendered last by `to_prompt` (`:574`); `is_briefing` (`:779`) also requiring "handed over through Tervin" in the first paragraph; `absorb_briefing` (`:504`) reading the version from `## Packet`. Depends on T002 (the response shape is IPC).
- [ ] T010 [US1] Implement `pub fn prepare_handoff(store: &block_engine::Store, id: &ThreadId) -> Result<HandoffResponse>` in `crates/tervin-app/src/commands.rs` as the body of `thread_handoff` (`:4925-4949`), which then calls it inside `blocking`; set `built_at` and `from_thread`, call `fit`, and add `tokens_estimate` and `cut` to `HandoffResponse` (`:4951-4958`).
- [ ] T011 [US1] Mirror in `ui/src/lib/api.ts`: `ContextBundle` (`:2222`) gains `cut`, `tokens_estimate`, `over_ceiling_by`, `version`, `from_thread`, `built_at`; `HandoffResponse` (`:2263`) gains `tokens_estimate` and `cut`.
- [ ] T012 [US1] Create `ui/src/components/HandoffModal.tsx` from `ui/src/design/glow` `Modal`, `Select` and `Button` (research R10): target select over `s.agents?.profiles` (as `ThreadPanel.tsx:268`) and running Threads that accept input; the facts strip (move `PreparedBriefing`, `ThreadPanel.tsx:2395`, here, importing `REFUSED_BY` from `ThreadPanel.tsx:2359` so the `:299` binding test still reads it there); the estimate line; a plain `<textarea>` in D:433's mono face for the packet (`Field` has no multiline kind, `design/glow/Field.tsx:34`); Launch through `api.threadStart` or `api.threadSend`. In `ui/src/components/ThreadPanel.tsx`, `HandoffButton` (`:2527`) opens the modal instead of calling `s.prepareHandoff`; remove `PreparedBriefing`'s composer render (`:1106`) and `preparedHandoff` from `ui/src/lib/store.ts` (`:2416`, `:2704`) if no reader remains (`prepareHandoff` stays: `ui/src/surfaces/specs/SpecsSurface.tsx` calls it). Add strings to `ui/src/lib/strings.ts`. Add `"components/HandoffModal.tsx"` to the table in `ui/src/components/empty.dom.test.tsx` (bound by its set-equality check) in the same commit.
- [ ] T013 [US1] Update `docs/AGENTS.md` "Handing work between agents" (`:568-629`): the packet opens in a modal, not the composer; the ceiling and its reason; the cut order and that each cut is named; `## Packet` and the v1 read-back. Same commit as T012 (FR-011).

**Checkpoint**: US1 is shippable alone: `cargo test -p agent-runtime handoff`, `cargo test -p tervin-app --test handoff_packet`, the three dom files green; a handoff is sent as today but read in full first.

---

## Phase 4: User Story 2 - Every test line says who observed it (Priority: P1)

**Goal**: a test line is `Tervin` only when Tervin waited on the exit; every other line is `Runtime` or `Foreign` and says so.

**Independent Test**: `a_test_line_names_who_observed_it_and_a_relayed_count_is_reported` in `handoff.rs`, and an ACP-hosted run observed end to end in `handoff_packet.rs`.

### Tests for User Story 2

- [x] T014 [P] [US2] Write failing tests in the `tests` module of `crates/tervin-core/src/events.rs` (`:625`): `an_older_completion_reads_as_not_observed` (a stored `command.completed` JSON without `exit_observed` deserialises with `false`). **Stage 5:** Built.
- [x] T015 [P] [US2] Write failing tests in the `tests` module of `crates/block-engine/src/store.rs`: `an_exit_witness_round_trips_through_the_file` (a `Block` with `exit_witness: Some(Tervin)` and one with `None` upserted and read back by `get_block` and `query_blocks`), and extend `the_schema_an_adopted_database_ends_up_with_is_the_one_a_fresh_database_gets` (`:5235`) so an adopted file gains `blocks.exit_witness`. **Stage 5:** Superseded: no column, and no `block-engine` change at all. A keyed Block is closed only by its own completion, which Tervin's waiter sends while the app runs, so there is nothing to repair.
- [x] T016 [P] [US2] Write failing tests in the `tests` module of `crates/tervin-app/src/agent_blocks.rs` (`:243`): `a_hosted_terminal_exit_is_witnessed_by_tervin` (`exit_code_reported: true, exit_observed: true`), `a_reported_exit_is_witnessed_by_the_runtime` (`true, false`, the Codex shape), `an_inferred_exit_has_no_witness` (`false`, the Claude shape: `exit_code` and `exit_witness` both `None`). **Stage 5:** Built as keyed-Block tests, with no witness field: `overlapping_terminals_each_keep_their_own_output_and_exit`, `a_completion_for_another_execution_never_closes_this_block`, `no_thread_event_closes_a_running_terminal_block`, `a_terminal_that_gave_no_status_is_unknown_not_failed`.
- [x] T017 [P] [US2] Write a failing test in the `tests` module of `crates/agent-runtime/src/acp/normalize.rs` (`:667`): `a_command_tervin_hosted_is_marked_observed` (`command_finished` yields `exit_observed: true`). **Stage 5:** Built as `a_command_tervin_waited_on_is_marked_observed_and_names_its_block`, with `a_terminated_command_is_neither_reported_nor_observed`, `a_command_with_no_status_is_not_summarised_as_exit_minus_one`, `a_test_summary_past_the_excerpt_is_still_reported` and `a_cut_off_buffer_reports_no_count`.
- [x] T018 [US2] Write failing tests in the `tests` module of `crates/agent-runtime/src/handoff.rs`: `a_test_line_names_who_observed_it_and_a_relayed_count_is_reported` (a `test.completed { block_id: None }` from "Claude Code" renders "as reported by Claude Code, which gave no exit status"; a `BlockSummary { thread_id: Some(t), exit_code: Some(0), exit_witness: Some(Tervin), tests: Some(TestSummary { passed: 74, .. }) }` renders "exit 0 observed by Tervin in Block <id>"; both render both and the sentence "Reported lines are the agent's own account of its tool output; Tervin did not see the process exit."; neither renders no `## Tests` and `## Not included` gains "no test run was recorded on this Thread"); `a_relayed_test_run_and_its_block_are_one_line_not_two` (research R5); `a_pointer_to_a_block_is_not_an_observation_of_its_exit` (US2 scenario 4); `a_runtime_reported_exit_is_reported_even_with_parsed_tests` (Codex shape, "as reported by Codex", scenario 5); `a_count_written_in_prose_is_not_a_test_line` (scenario 3). Rewrite `tests_and_diagnostics_are_carried_because_they_are_usually_the_point` (`:1498`) to assert the new `TestLine` shape with the same counts. **Stage 5:** Built from events alone: the packet reads no Blocks, so a Tervin line needs a keyed `test.completed` after a reported, observed completion with the same Block id. The sentence gained "and may be partial"; the absence line reads "no test result in the recorded events this packet was built from". Added: `a_claude_run_is_one_line_not_two`, `output_alone_is_never_a_test_line`, `overlapping_executions_keep_their_own_lines`, `a_test_result_after_another_commands_completion_takes_no_exit`, `a_terminal_tervin_killed_is_listed_with_no_outcome`, `keyed_output_whose_start_was_not_kept_never_joins_another_command`, `output_with_no_id_never_lands_on_a_command_tervin_ran`. Claude no longer emits a 0/0/0 result for a run that printed no summary (`a_test_run_that_printed_no_summary_reports_no_count`).
- [x] T019 [US2] Write the failing integration test `a_test_run_tervin_hosted_is_observed_by_tervin_in_its_block` in `crates/tervin-app/tests/handoff_packet.rs`: a Python ACP agent over a real pipe (the pattern of `crates/tervin-app/tests/task_launch.rs:197-213`, the `terminal/create` scenario of `crates/agent-runtime/tests/acp_session.rs:145`) asks Tervin to run a command whose output `block_engine::parse::extract` reads as a test summary; the events go through `AgentBlocks::observe` and `Store::upsert_block` and `Store::append_event` on a real Store; `prepare_handoff` renders "observed by Tervin in Block <id>" (SC-003). Returns early without `python3`. **Stage 5:** Built in `crates/tervin-app/tests/handoff_send_command.rs`, beside that file's real `AppState` and ACP agent; the summary sits past the 4,000-character excerpt.
- [x] T020 [P] [US2] Extend `ui/src/components/handoffmodal.dom.test.tsx`: the observers line reads "tests: 1 reported by Claude Code, 0 observed" for a relayed line, and counts `tervin` lines as observed. **Stage 5:** Built; the line reads "Test runs: N observed by Tervin, M as the agent reported them."

### Implementation for User Story 2

- [x] T021 [US2] Add `ExitWitness { Tervin, Runtime }` (snake_case) and `Block.exit_witness: Option<ExitWitness>` in `crates/block-engine/src/model.rs` (`:178`, default `None` in `Block::new`), `BlockSummary.exit_witness` in `crates/block-engine/src/query.rs` (`:116`), the nullable column, `ADDED` row, `upsert_block` (`:712`), `row_to_block` (`:2849`) and summary select (`:962`) in `crates/block-engine/src/store.rs`, and the version decision T003 returned; export from `crates/block-engine/src/lib.rs` (`:50`); TS `BlockSummary`/`Block` in `ui/src/lib/api.ts` (`:45`, `:122`) gain `exit_witness: "tervin" | "runtime" | null`. Depends on T003. **Stage 5:** Superseded: no schema change (see T003).
- [x] T022 [US2] Add `#[serde(default)] exit_observed: bool` to `EventPayload::CommandCompleted` in `crates/tervin-core/src/events.rs:386` with its reason, and add the field to every struct-literal construction (`grep -rn "CommandCompleted {" crates`: 20 hits in 9 files, patterns with `..` excluded): `true` only in `command_finished` in `crates/agent-runtime/src/acp/normalize.rs:497`; `false` in `crates/agent-runtime/src/acp/normalize.rs` (other sites), `claude/normalize.rs`, `claude/transcript.rs`, `codex/normalize.rs`, `handoff.rs` tests, `crates/agent-runtime/tests/acp_session.rs`, `crates/tervin-app/src/agent_blocks.rs` tests and `crates/tervin-app/src/disclosure.rs` where each constructs one. One commit: the field is a compile error everywhere it is missing. Depends on T003. **Stage 5:** Built; `true` only for `Ending::Exited` in the ACP terminal, the one path where Tervin waited on the process.
- [x] T023 [US2] Set `exit_witness` on completion in `crates/tervin-app/src/agent_blocks.rs` (`:133-157`): reported and observed is `Tervin`, reported only is `Runtime`, otherwise `None`; amend the module header's "Two things it deliberately does not claim" (`:11-24`) with the witness. Depends on T021, T022. **Stage 5:** Superseded: no witness. The module header now says what a keyed Block is and that an unread status is Unknown, never inferred.
- [x] T024 [US2] Implement `TestLine { suite, passed, failed, skipped, exit_code: Option<i32>, by: Observer }` and `Observer = Tervin { block_id } | Runtime { name } | Foreign { tool }` in `crates/agent-runtime/src/handoff.rs`; `pub fn from_events_with_blocks(events: &[TervinEvent], blocks: &[block_engine::BlockSummary]) -> Self`, with `from_events(events)` as `from_events_with_blocks(events, &[])`; the line rules and dedupe of research R5; rendering and the sentence of data-model.md; export `TestLine` and `Observer` from `crates/agent-runtime/src/lib.rs:60`. `RefusedBy` and its phrases unchanged (FR-004). **Stage 5:** Built without `Observer::Foreign` (US4's, T041) and without `from_events_with_blocks`: the packet reads no Blocks.
- [x] T025 [US2] In `crates/tervin-app/src/commands.rs` `prepare_handoff`, read the Thread's Blocks with `Store::query_blocks(&BlockFilter { limit: HANDOFF_BLOCK_LIMIT, ..BlockFilter::for_thread(id) })` and pass them; `HANDOFF_BLOCK_LIMIT = 1_000` with its reason (one page the size of `TRACE_EVENT_LIMIT`, `work.rs:798`, and `fit` keeps only what fits anyway). TS: `ContextBundle.tests` becomes `TestLine[]` and `Observer` is added in `ui/src/lib/api.ts`; the observers line in `ui/src/components/HandoffModal.tsx`; strings in `ui/src/lib/strings.ts`. **Stage 5:** Built without reading Blocks; `prepare_handoff` re-resolves stored display names instead. The observers line is in `ThreadPanel.tsx`'s prepared briefing.

**Checkpoint**: SC-003: no packet from a Claude Thread has a test line without "as reported by"; the ACP-hosted run says "observed by Tervin in Block".

---

## Phase 5: User Story 3 - Ask of next, left out, and a hash the approval binds to (Priority: P1)

**Goal**: every packet carries an ask and a left-out list; the press binds to the digest of the box; the send is recorded as a Run and `handoff.sent` in both streams; the next hop says whether it arrived as built.

**Independent Test**: `crates/tervin-app/tests/handoff_packet.rs` over a real ACP pipe (SC-002) and the trace row.

### Tests for User Story 3

- [ ] T026 [US3] Write failing tests in the `tests` module of `crates/agent-runtime/src/handoff.rs`: `an_interrupted_step_is_left_out_first_and_named_once` (a `tool.requested` "write_file src/x.rs" with no completion: `## Left out` opens "In-flight step unknown: write_file src/x.rs"; a `Bash` `tool.requested` followed by an open `command.started` gives one entry naming the command); `nothing_in_flight_and_nothing_typed_reads_nothing_recorded`; `the_proposed_ask_follows_the_state` (in-flight: "Check the unknown step first: <command>."; completed: "Continue from where it got to."; otherwise the third sentence of US3); `the_ask_sits_after_refusals_and_is_not_carried_to_the_next_hop` (section order, and a read-back lifts no ask and no left-out line); `left_out_and_not_included_are_two_sections` (FR-005); `a_receipt_is_drawn_only_when_the_bytes_match_the_recorded_digest` (receiver stream with `handoff.sent { edited: false }` and matching bytes: "carried unedited (sha256 <7 hex>)"; `edited: true`: "edited before it was sent"; mismatching bytes or no event: no sentence).
- [ ] T027 [P] [US3] Write failing tests in the `tests` module of `crates/block-engine/src/run.rs` (`:711`): `the_packet_digest_is_sha256_hex_of_the_text` (known SHA-256 vector of a fixed string, 64 lowercase hex, equal to `spec_hash` of the same text).
- [ ] T028 [P] [US3] Write failing tests in the `tests` module of `crates/tervin-core/src/events.rs`: `a_handoff_sent_round_trips_under_its_wire_name` (`kind() == "handoff.sent"`, `"type":"handoff.sent"` and every field of contracts/handoff-sent.md).
- [ ] T029 [US3] Write failing integration tests in `crates/tervin-app/tests/handoff_packet.rs` against a Python ACP agent over a real pipe and a real Store: `the_digest_shown_is_the_digest_sent_recorded_and_received` (prepare from Thread A, `check_packet_send`, launch B with the packet as `LaunchConfig.prompt`, drain B's events into the Store, `record_handoff`: SHA-256 of B's first `user.prompted` text equals `handoff.sent.bundle_sha256` in both streams and the hex in the handoff Run's `intent`, which has `"kind":"handoff"`); `one_changed_byte_is_visible_four_ways` (`edited: true`, a different hex, the stale press refused by `check_packet_send` with `packet_changed` and nothing appended to the Store or ledger, and a packet prepared from B says "edited before it was sent"); `an_unedited_handoff_is_carried_unedited`; `a_blank_ask_is_refused_and_nothing_is_written` ("Write one instruction for the next agent."); `a_handoff_with_attachments_is_refused`; `a_handoff_into_a_running_thread_names_it_as_the_receiver` (`send_input` on B's live session, then `record_handoff`: `to_thread` is B). Returns early without `python3`.
- [ ] T030 [P] [US3] Write a failing test in `crates/tervin-app/tests/run_trace.rs`: `a_handoff_runs_trace_carries_the_handoff_event` (`read_run_trace` on the handoff Run returns the receiver's `handoff.sent` in `events`).
- [ ] T031 [P] [US3] Write failing dom tests in `ui/src/surfaces/runs/runs.dom.test.tsx`: `a_handoff_row_names_two_roles_or_two_runtimes_never_one` ("Coder to Reviewer" with both Roles; "Claude Code to Codex" with one or none; tag `handoff`) and `no_row_is_drawn_for_a_briefing_that_was_not_sent`; and in `ui/src/components/handoffmodal.dom.test.tsx`: the hash chip shows the first seven hex of the box's digest and is retitled "of the text as edited" once `edited` is on; the `Ask of next` row is prefilled with the proposed ask; a blank ask puts "Write one instruction for the next agent." in the reason slot and Launch sends nothing; typed left-out lines and a changed ask re-request `threadHandoff`; Launch passes `packet` with `packet_sha256` of the box and `prepared_sha256` from the response; the strip's "Left out:" over `omissions` reads "Not included:".

### Implementation for User Story 3

- [ ] T032 [P] [US3] Add `pub fn packet_hash(text: &str) -> String` beside `spec_hash` in `crates/block-engine/src/run.rs:572`, with the one-function-per-concept reason.
- [ ] T033 [US3] Add `EventPayload::HandoffSent { from_thread, to_thread, from_role, to_role, from_runtime, to_runtime, bundle_sha256, edited, tokens_estimate }` with `#[serde(rename = "handoff.sent")]` and its `kind()` arm (`events.rs:544`) in `crates/tervin-core/src/events.rs`; in the same commit: `docs/ARCHITECTURE.md:73` "32 event names" becomes 33 and, if the variant's doc comment names `handoff.sent` in backticks, the vocabulary section names it (bound by `ui/src/lib/docs.cratemap.test.ts:430` and `:460`); `EVERY_KIND` in `ui/src/lib/severity.test.ts` gains the name; the header of `ui/src/surfaces/terminal/useFleet.ts:1-15`, which says nothing in the vocabulary carries a handoff, is corrected to say `handoff.sent` exists and spec 010 draws edges from it (the `edges: []` code is 010's and unchanged). Depends on T002.
- [ ] T034 [US3] Implement in `crates/agent-runtime/src/handoff.rs`: `ask_of_next: String`, `left_out: Vec<String>`, `receipt: Option<String>`; the in-flight entries from T005's open steps; the proposed ask; `## Ask of next` after `## Refused actions` and before `## What it said last`; `## Left out` with "- nothing recorded"; not lifted by `absorb_briefing`; the receipt rule of research R8 using `block_engine::run::packet_hash` (no `sha2` in `crates/agent-runtime/Cargo.toml`). Depends on T032, T033.
- [ ] T035 [US3] Implement in `crates/tervin-app/src/commands.rs`: `prepare_handoff(store, id, ask_of_next: Option<String>, left_out: Vec<String>)` (blank or over-400 supplied ask is `packet_blank_ask`), `HandoffResponse.packet_sha256`; `PacketSend`; `pub fn check_packet_send(prompt: &str, attachments: &[Attachment], packet: &PacketSend) -> Result<()>` with the three refusals and codes of contracts/ipc.md; `pub fn record_handoff(...)` writing the Run (`Store::append_run`, `store.rs:1881`; intent of contracts/handoff-sent.md) and `handoff.sent` to both streams (`Store::append_event`, `store.rs:1267`) each under its own Thread's identity; `thread_handoff` takes `ask_of_next` and `left_out`; `ThreadStartRequest.packet` (`:4433`) checked before `place_thread` (`:4537`) and recorded after launch, with `ThreadStartResponse.handoff_record_problem`; `thread_send` (`:4816`) gains `packet`, checked before `send_input`, recorded after it, a record problem appended to the returned notices; emit each written event on `thread://event`. Depends on T002, T033, T034.
- [ ] T036 [US3] Mirror in `ui/src/lib/api.ts`: `threadHandoff(threadId, askOfNext?, leftOut?)` (`:2265`), `HandoffResponse.packet_sha256`, `ContextBundle.ask_of_next`/`left_out`/`receipt`, `PacketSend`, `ThreadStartRequest.packet`, `ThreadStartResponse.handoff_record_problem`, `threadSend(threadId, content, attachments, packet?)` (`:2375`). Implement in `ui/src/components/HandoffModal.tsx`: the `Ask of next` row in D:443's row form, typed left-out lines, debounced re-request of `threadHandoff` on either, the hash chip (D:1340 form, computed with Web Crypto `crypto.subtle.digest("SHA-256", …)` over the box's UTF-8 bytes), the reason slot (D:450) for a blank ask, Launch passing `packet`, and `handoff_record_problem` pushed as a notice. In `ui/src/lib/strings.ts`, `"thread.briefing.omissions"` (`:1035`) becomes "Not included: {list}." in the same commit (FR-011) and the new strings are added.
- [ ] T037 [US3] Draw the `handoff` row in `ui/src/surfaces/runs/RunTrace.tsx` for `payload.type === "handoff.sent"`: tag `handoff`, main from both Roles or else both runtimes, meta the event time; colour from an existing theme token (plan.md Open question 2; `ui/src/design/themes.ts:649`, `:741` hold `#8B5CF6`), never a literal hex in the component.
- [ ] T038 [US3] Update `docs/AGENTS.md` (`:568-629`): ask of next, left out versus not included, the digest and the refusal "the text changed after it was shown", the handoff Run and `handoff.sent`, and the second-hop sentences; update the coordinator line in `docs/superpowers/TODO.md:328` to say the packet, its digest and `handoff.sent` are 028's and what 012 still owns. Same commit as T035-T037 (FR-011).

**Checkpoint**: SC-002: one string for the modal's digest, the event's, the Run's and the receiver's bytes; one changed byte gives four visible outcomes.

---

## Phase 6: User Story 4 - A foreign packet is shown as foreign (Priority: P2)

**Goal**: a `stint.handoff/1` document is validated, hash-checked and mapped with Stint named as its producer and Stint's rules never relabelled; Orbit's report is `Foreign` and verbatim.

**Independent Test**: `a_stint_packet_is_shown_as_stints_and_its_refusals_keep_their_gate` over the three vendored examples.

- [x] T039 [US4] Vendor from a clone of Stint at commit 9a72d30, unmodified, into `crates/agent-runtime/tests/fixtures/stint/`: `handoff.schema.json`, `handoff-killed.json`, `handoff-completed.json`, `handoff-capped.json`, `packet-rendering.md` (Stint `docs/packet.md:58-97`), and `SOURCE` naming the repository, commit and paths. Stop and report if no clone is available: the spec's Stint line numbers are unverified (spec Assumptions) and no content is to be written from memory.
- [x] T040 [US4] Write failing tests in the `tests` module of `crates/agent-runtime/src/handoff.rs`, reading the vendored files with `include_str!`: `a_stint_packet_is_shown_as_stints_and_its_refusals_keep_their_gate` (killed example: "In-flight step unknown: write_file test/ratelimit.test.ts" first in `## Left out`, ask starting "Check the unknown step first", "verified by Stint's daemon", no `TestSummary` anywhere; a packet with `by: "stint-rules"` renders "refused by Stint rules:" as `Unattributed` and the prompt has no "stopped by Tervin Rules"; `## Where it got to` opens "Handed over by Stint (stint.handoff/1, task …"); `a_changed_byte_fails_the_stint_hash` ("packet hash does not match its bytes"); `an_unread_stint_version_builds_no_bundle` ("a Stint packet version Tervin does not read: <version>"); `the_fields_checked_are_the_schemas_required_list` (reads `required` from the vendored schema); `the_stint_rendering_pasted_as_a_prompt_is_a_task` (the vendored `packet-rendering.md` as `user.prompted`: `refusals.is_empty()`, `task` holds it; SC-004).
- [x] T041 [US4] Implement `pub fn from_stint(json: &str) -> Result<ContextBundle, String>` in `crates/agent-runtime/src/handoff.rs` per research R9 and US4's mapping, field for field; canonical hash via `block_engine::run::packet_hash`; `decisions` verbatim under `## Decisions, per Stint`; `verification` as one `TestLine` with `Observer::Foreign { tool: "Stint's daemon" }`; `cost` and `diffRef` named in `## Not included`. If the vendored examples' hashes do not verify under `serde_json`'s compact form, report the byte difference rather than loosening the check. Depends on T024, T034, T039.
- [x] T042 [US4] Add a Stint paragraph to `docs/AGENTS.md` "Handing work between agents": how a Stint packet is shown, the hash sentence, and that Stint's rules are never drawn as Tervin's (FR-011). Same commit as T041.
- [ ] T043 [US4] Blocked on spec 018's recorded `orbit.final/1` fixture: test first, then render an Orbit report verbatim under `## Reported by orbit`, labelled "orbit (self-reported)", with its verification as `Observer::Foreign { tool: "orbit verify" }`, in `crates/agent-runtime/src/handoff.rs`. Do not start without the fixture (plan.md Open question 7).

---

## Phase 7: Polish and cross-cutting

- [ ] T044 Run `cargo fmt`, `cargo clippy --workspace`, `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; compare totals with T001's (SC-005).
- [ ] T045 [P] Run the NUL-byte sweep from `CLAUDE.md` under `bash` over the changed `*.rs`, `*.ts`, `*.tsx` files; any "not text:" other than the two known cases is a defect.
- [ ] T046 [P] Walk `specs/028-handoff-packet/quickstart.md` sections 1-5 and confirm every named test exists and passes; section 6 by hand is optional and is not reported as verification.
- [ ] T047 Request `/codex:adversarial-review` on the final diff of T021-T023 and T033-T037 (schema and IPC as built against the reviewed plans); resolve or report each finding before integration.

---

## Dependencies and execution order

### Phase dependencies

- Phase 1: T002 and T003 in parallel; nothing else waits on T001.
- Phase 2 (T004, T005) blocks US1 and US3.
- US1 (Phase 3) needs T002 (IPC answer) and Phase 2.
- US2 (Phase 4) needs T003 (schema answer). It touches `handoff.rs` after US1 (T024 after T009), so it runs after US1 in practice.
- US3 (Phase 5) needs T002, Phase 2, US1 (`prepare_handoff`, the modal) and, for T034's rendering of tests, US2's `TestLine`.
- US4 (Phase 6) needs US2 (`TestLine`, `Observer`) and US3 (`left_out`, ask). T043 is blocked on 018.
- Polish after the stories that are in scope.

### Within each story

Tests first and failing; types before rendering; host before TS mirror; UI last; docs in the same commit as the code they describe.

### Parallel opportunities

- T002 and T003 (no files).
- T008 alongside T006/T007 (UI files disjoint from Rust).
- T014, T015, T016, T017 (four disjoint test modules), then T020 alongside T018/T019.
- T027, T028, T030, T031 (disjoint files), and T032 alongside T033.
- T045 and T046.

## Parallel example: User Story 2

```text
T014 crates/tervin-core/src/events.rs tests
T015 crates/block-engine/src/store.rs tests
T016 crates/tervin-app/src/agent_blocks.rs tests
T017 crates/agent-runtime/src/acp/normalize.rs tests
```

## Implementation strategy

**MVP (US1 alone)**: T001-T013. A packet is fitted under the ceiling with its cuts named, carries `## Packet`, and is read and edited in full in `HandoffModal` before a send through the existing `threadStart`/`threadSend`. US1 does not need the schema review (T003), the new event, or the digest; it does need the IPC review (T002) because `HandoffResponse` changes.

**Then**: US2 (observers; schema change) and US3 (ask, left out, digest, event, Run, trace) as separate PRs, each with its review gate answered first. US4 last, when a Stint clone is available.

## Notes

- Not changed by this feature, by plan: `task_launch` (012 US4), `useFleet.ts`'s edges and the timeline dot (010), `specs/025-stint/spec.md`'s mapping text (025 moves to US4's mapping; that edit is 025's).
- Task counts: Setup 3, Foundational 2, US1 8, US2 12, US3 13, US4 5, Polish 4; 47 in all.
