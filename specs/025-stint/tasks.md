# Tasks: Stint as a read-only neighbour

**Input**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and must be watched failing first.

**Gate**: T002 writes `review-gate.md` and runs the adversarial review (read-only Codex, `codex exec
--sandbox read-only`, allowed by the owner on 2026-11-14) before every `[REVIEW]` task: the new
outbound site, the four commands and the `stint://tasks` event.

**IPC rule**: a new command lands in the same commit as its first `invoke()` caller and that
caller's reader, as `ipc.registered.test.ts` and `exports.reachable.test.ts` require, so a
`[REVIEW]` host task commits with the `[UI: after 048 phase N]` task named in it.

**Stint read**: `QuintinBotes/stint` at `ac1ab78`, `DAEMON_VERSION` 0.1.0, through `gh api` only.
`stint` and `bun` are not installed here.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [ ] T001 Fixtures, no behaviour: vendor from Stint at `ac1ab78`, unmodified, into a new `crates/tervin-app/tests/fixtures/stint/`: `examples/outcome.json`, `examples/questions.json`, and the ten status words of `packages/core/src/schemas/task.ts` (`TaskStatusSchema`) as `task-statuses.txt`, with `SOURCE` naming the repository, the commit and each path. Fetch through `gh api repos/QuintinBotes/stint/contents/<path>?ref=ac1ab78`; write nothing from memory. In a new `crates/tervin-app/tests/stint_reader.rs`, a fake daemon: a hand-written HTTP/1.1 server on `127.0.0.1:0` (the `crates/agent-runtime/tests/local_model.rs` pattern) serving `/api/health`, `/api/tasks` (one task per status word, in the `app.ts:260-286` shape), `/api/tasks/T-0042/outcome`, `/api/tasks/T-0042/handoffs`, `/api/tasks/T-0042/handoffs/h1` to `h10` (the packets from `crates/agent-runtime/tests/fixtures/stint/`), `/api/tasks/T-0042/sharpen`, and a chunked `/api/stream` the test writes events into; it logs every request's method and path; and a temporary git repository holding an untracked `.stint/cache/daemon.json` naming its port and a token. Compiles with zero tests.

## Phase 2: Foundational

- [ ] T002 Write `specs/025-stint/review-gate.md` and run the adversarial review before every `[REVIEW]` task. The brief covers: (a) the new outbound site: loopback only, the port taken from an untracked `daemon.json`, `reqwest::Client::builder().no_proxy()` so a proxy in the environment never carries it, a 2 s timeout, `GET` only, and only the fixed `/api/...` paths, because any other path is Stint's web UI fallback, which writes the token into its HTML (`app.ts:427-428`); its `Site` in `OUTBOUND` and its row in `SECURITY.md`'s outbound table; (b) `daemon.json`: a struct of `port`, `pid`, `startedAt`, `version` with no `deny_unknown_fields`, so `token` is never deserialised; a file `git ls-files` reports as tracked is not read; a symlinked `daemon.json` is not followed out of the project; (c) the four commands' reply shapes and the `stint://tasks` event, none carrying the token; (d) the stream's lifetime (plan, "Where the spec is wrong" 9): started by the first `stint_tasks` for a root, ended when the daemon goes or another root is named, reconnecting every 5 s; (e) no Ledger row for these reads (FR-010), and why that is consistent with discovery's `GET /v1/models`; (f) `stint show` and `stint answer` filled through `writeToPane` with no carriage return, and the arguments quoted so a task id or question id from the daemon cannot add a second command. Record findings and resolutions in the same file.
- [ ] T003 [P] Failing unit tests in a new `crates/tervin-app/src/stint.rs`: `a_daemon_json_is_read_into_port_pid_started_at_and_version_and_never_the_token` (the parsed value serialised back holds no `token`); `a_daemon_json_with_no_port_is_unreadable_and_says_which_field`; `an_absent_daemon_json_is_off_and_makes_no_request`; `a_tracked_daemon_json_is_not_read_and_says_it_is_committed` (a real temporary repository with the file committed); `a_daemon_json_symlinked_outside_the_project_is_not_read`.
- [ ] T004 Implement discovery in `crates/tervin-app/src/stint.rs`: `StintDaemon { port, pid, started_at, version }`, the tracked check through `git ls-files --error-unmatch` run the way `crates/git-service/src/lib.rs` runs `ls-files`, and the absence sentences of the spec's Design authority as typed outcomes. `mod stint` in `crates/tervin-app/src/lib.rs`; the module named in `docs/ARCHITECTURE.md` in the same commit (bound by `ui/src/lib/docs.cratemap.test.ts`). No HTTP yet. T003 passes.

**Checkpoint**: a project's daemon is found or its absence is named; nothing is requested.

---

## Phase 3: User Story 1 - Stint tasks as foreign cards (Priority: P1) MVP

- [ ] T005 [REVIEW] [US1] Failing tests in `crates/tervin-app/tests/stint_reader.rs` (after T002): `stint_tasks_returns_one_card_per_non_terminal_task_with_stints_word` (no card for `done` or `abandoned`; T-0042's outcome counts from `outcome.json`); `stint_status_names_what_answered_its_version_pid_and_the_time_read`; `a_port_nothing_listens_on_reads_unreachable_within_two_seconds`; `a_health_answer_slower_than_two_seconds_reads_unreachable` (Stint's health route probes model hosts serially, `hosts.ts:15`); `a_replay_mode_daemon_is_named_as_a_replay_of_its_recording` (`mode: "replay"`, `replay.recordedAt`); `only_get_requests_to_fixed_api_paths_ever_reach_the_daemon` (the fake daemon's log, across every test in the file; SC-001); `no_reply_or_event_carries_the_token` (every command's serialised reply and every emitted payload searched for the token's value; SC-001); `a_proxy_in_the_environment_does_not_carry_the_loopback_read` (`HTTP_PROXY` and `ALL_PROXY` set to a listener that records: it records nothing).
- [ ] T006 [REVIEW] [US1] Implement `stint_status` and `stint_tasks` in `crates/tervin-app/src/stint.rs`: `reqwest` added to `crates/tervin-app/Cargo.toml` with `agent-runtime`'s features; one client with `no_proxy()` and a 2 s timeout; `stint_tasks` reads `/api/tasks` and `/api/tasks/:id/outcome` per drawn card; registered in `generate_handler!` (`crates/tervin-app/src/lib.rs:1089`). `stint.rs` is a `Site` in `OUTBOUND` (`crates/tervin-app/tests/nothing_leaves_this_machine.rs:189`; reaches: the loopback port an untracked `daemon.json` names; carries: nothing, bare GETs) with its row in `SECURITY.md`'s outbound table, same commit. Commits with T010 and T012. T005 passes.
- [ ] T007 [REVIEW] [US1] Failing tests in the same file: `a_task_status_event_rereads_tasks_once_and_emits_stint_tasks_within_two_seconds` (time measured and printed for T021; SC-003); `events_written_together_are_one_reread`; `each_of_the_eight_events_rereads_and_a_heartbeat_does_not` (`task.status`, `run.started`, `run.finished`, `run.refused`, `verification.ran`, `handoff.created`, `sharpen.asked`, `sharpen.answered`, from Stint's `EVENT_TYPES`); `a_dropped_stream_reads_unreachable_and_reconnects_after_five_seconds`; `a_second_stint_tasks_for_the_same_root_opens_no_second_stream`.
- [ ] T008 [REVIEW] [US1] Implement the stream in `crates/tervin-app/src/stint.rs`: an SSE reader over `reqwest`'s byte stream (`event:` and `data:` lines, a blank line ending an event), the 250 ms debounce, the `stint://tasks` window event, the 5 s reconnect, one stream per root. Add the sentence to `docs/ARCHITECTURE.md`'s "Phase 3 added no events, and the surfaces read on demand" section saying why these cards are the one push the Board has. T007 passes.
- [ ] T009 [P] [US1] [UI: after 048 phase 4] Failing tests in a new `ui/src/lib/stint.test.ts`: `every_word_in_stints_status_list_has_a_column_or_none` (iterates `crates/tervin-app/tests/fixtures/stint/task-statuses.txt`, commit named; SC-002); `the_pill_label_is_always_stints_own_word`; `a_word_the_map_does_not_know_draws_paused_with_the_word`; `building_is_live_only_while_the_last_run_has_not_ended`; `done_and_abandoned_draw_no_card`. Columns are 048's four (T024's default until the owner answers).
- [ ] T010 [US1] [UI: after 048 phase 4] Implement `ui/src/lib/stint.ts` (the one total map, FR-003 re-targeted per T024) and `stintStatus`, `stintTasks` in `ui/src/lib/api.ts`, with a listener for `stint://tasks`. Commits with T006 and T012. T009 passes.
- [ ] T011 [US1] [UI: after 048 phase 4] Failing tests in `ui/src/surfaces/board/board.dom.test.tsx`: `a_stint_task_is_a_card_with_its_key_its_title_and_stints_word`; `a_foreign_card_cannot_be_dragged_and_says_stint_owns_it` (`taskMove` never called, on the api spy); `return_on_a_foreign_card_opens_nothing`; `the_card_says_verified_by_stints_daemon_or_not_verified_by_stint_yet`; `the_outcome_line_names_stint_and_counts_proven_and_checked_by_you_over_criteria_written`; `a_pending_ask_or_open_questions_draw_the_amber_line`; `continue_is_off_with_its_reason_when_there_is_no_packet`; `start_agent_run_is_off_and_names_stint_run`; `show_in_a_pane_fills_stint_show_with_no_carriage_return`; `a_foreign_card_offers_no_edit_duplicate_archive_or_delete`; `a_column_count_includes_foreign_cards`; `with_no_daemon_the_board_draws_only_its_own_cards`.
- [ ] T012 [US1] [UI: after 048 phase 4] Implement in `ui/src/surfaces/board/useBoard.ts` (foreign cards in state keyed `stint:<id>`, read on mount, on project switch and on `stint://tasks`) and on 048's card in `ui/src/surfaces/board/BoardSurface.tsx` (048 T060); copy in `ui/src/lib/strings.ts` (FR-011). Commits with T006 and T010. T011 passes.
- [ ] T013 [US1] [BLOCKED: spec 015 T025] Stint's clause after 015's tracker sentence in the Board sync row, and its pill (`Reading`, `Off`, `Unreachable`) while no tracker is connected. Tests in `ui/src/surfaces/settings/settings.integrations.dom.test.tsx`: `board_sync_names_the_stint_daemon_its_version_pid_and_the_time_read`, `with_no_daemon_json_board_sync_reads_off_and_says_so`, `an_unanswered_port_reads_unreachable`, `a_committed_daemon_json_says_tervin_reads_only_one_stint_wrote`. 015's row is not built.

---

## Phase 4: User Story 2 - Continue from a Stint packet (Priority: P1)

- [ ] T014 [REVIEW] [US2] Failing tests in `crates/tervin-app/tests/stint_reader.rs` (after T002): `the_latest_packet_is_the_highest_numbered_name_h10_not_h9`; `stint_packet_bundle_is_from_stints_mapping_unchanged` (its `prompt` equals `ContextBundle::from_stint` over the same vendored `handoff-killed.json`); `a_changed_byte_reaches_the_reply_as_packet_hash_does_not_match_its_bytes`; `a_task_with_no_handoffs_answers_no_packet_yet`; `reading_a_packet_launches_nothing` (no `task_launch` or Thread spawn on the host's spy).
- [ ] T015 [REVIEW] [US2] Implement `stint_packet_bundle` in `crates/tervin-app/src/stint.rs`: read `/api/tasks/:id/handoffs`, take the last name as Stint sorts them, read `/:name`, pass `packet` to `ContextBundle::from_stint`, and answer `thread_handoff`'s `{prompt, summary, bundle}` shape. Registered with `api.ts`'s `stintPacketBundle`. Commits with T017. T014 passes.
- [ ] T016 [P] [US2] Failing test then fix if it fails, in the `tests` module of `crates/agent-runtime/src/handoff.rs`: `stint_refusals_survive_a_second_handoff_with_carried_from_and_their_gate` (each vendored packet through `from_stint`, `to_prompt`, then read back as `user.prompted` and handed on again: `carried_from` set, the refusals' `by` unchanged, no "stopped by Tervin Rules"; SC-004).
- [ ] T017 [US2] [UI: after 048 phase 4] `Continue from the latest packet` opens `ui/src/components/LaunchModal.tsx` (as 048 T067 rebuilds it) with the whole packet as the prompt and the hash line when it does not match; nothing launches until Launch. Test in `ui/src/components/launchmodal.dom.test.tsx`: `continue_from_a_stint_packet_shows_the_whole_packet_and_launches_nothing_until_launch`.

---

## Phase 5: User Story 3 - Stint's open questions in the Open-question row (Priority: P3)

- [ ] T018 [REVIEW] [US3] Failing tests in `crates/tervin-app/tests/stint_reader.rs` (after T002): `open_questions_come_back_with_text_changes_evidence_options_recommendation_and_safe_default` (from the vendored `questions.json` wrapped in a `SharpenState` with `open = ["Q1"]`, `openMaterial = ["Q1"]`); `a_sharpen_answered_event_rereads_and_the_question_is_gone`; `asking_for_questions_sends_nothing_but_a_get`.
- [ ] T019 [REVIEW] [US3] Implement `stint_task_questions` in `crates/tervin-app/src/stint.rs` and `stintTaskQuestions` in `api.ts`, returning the rows in spec 001's open-question shape with `source: "stint"`. Commits with T020's reader. T018 passes.
- [ ] T020 [US3] [BLOCKED: spec 032 T039] The row and Resolve: 032 T036 and T039 own the dom test and `ui/src/components/OpenQuestion.tsx` (not yet written), including Stint's Resolve filling `stint answer <task> <Qn> <letter>` into the focused pane with no carriage return and "open a terminal pane in this project first" with none. This spec's part is T019's data.

---

## Phase 6: Polish

- [ ] T021 [US1] `docs/PERFORMANCE.md` gains the row for SC-003: a `task.status` event to the card, measured by T007 against the fake daemon, with the machine and the load named.

---

## Phase 7: Owner questions and what could not be checked

- [x] T022 **Decided 2026-12-10 by the owner: the spec is closed, not wanted.** [was BLOCKED: owner] Carried decision 9: are Stint's answers copied into spec 032's decision record? Default: no; Stint's `sharpen.answered` and `decisions.md` are the record, and Tervin writes none (032 plan.md open question 1 carries the same default).
- [x] T023 **Decided 2026-12-10 by the owner: the spec is closed, not wanted.** [was BLOCKED: owner] Foreign cards on by default wherever `daemon.json` exists? Default: on; switched off in 015's Board sync row once it lands.
- [x] T024 **Decided 2026-12-10 by the owner: the spec is closed, not wanted.** [was BLOCKED: owner] Stint's ten words onto 048's four columns, replacing FR-003's three. Default: planned to To do; building and verifying to In progress; reviewing, in_review, awaiting_approval, approved and rejected to In review; done and abandoned draw no card, because 048's Done means Tervin merged the work.
- [x] T025 **Decided 2026-12-10 by the owner: the spec is closed, not wanted.** [was BLOCKED: owner] The amber line, the menu's refused items with their reasons, and Stint's outcome line have no slot on 048's card. Default: composed on 048's card and listed in 048's `seen.md`.
- [x] T026 **Decided 2026-12-10 by the owner: the spec is closed, not wanted.** [was BLOCKED: owner] A daemon in replay mode serves a recording. Default: draw its tasks, and say "replay of a recording from <recordedAt>" in the Board sync clause and on each foreign card's meta.
- [ ] T027 Write `crates/tervin-app/tests/stint_live.rs` behind `TERVIN_LIVE_STINT=1` (SC-005): a temporary repository, `.stint/config.json` with autopilot off and no provider keys, `stint init`, `stint up`, `stint new`, then T005's and T018's claims against the real daemon; it returns early when `bun` or `stint` is absent from `tervin_core::binaries`' resolution, and names which.
- [ ] T028 [BLOCKED: stint not available to check] Run T027 against a real Stint and record the version, what was observed and what was not. Neither `stint` nor `bun` is on the login shell's PATH on 2026-11-15, so no claim in this spec about Stint's runtime behaviour has been observed; every shape above was read from source at `ac1ab78`.

---

## Phase 8: Gates

- [ ] T029 `cargo fmt`, `cargo clippy --workspace --all-targets`, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files.
- [ ] T030 `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record totals and the consistency tests bound (`docs.cratemap.test.ts` for T004, `ipc.registered.test.ts` and `exports.reachable.test.ts` for T006, T010, T015, T019, and `nothing_leaves_this_machine.rs` for T006).
- [ ] T031 Real window, after 048 phase 4: with the fake daemon from T001 run by hand (or a real `stint up` if T028 has been done), see foreign cards arrive, refuse a drag, change on a stream event, and continue from a packet into the launch modal. Write what was and was not seen.

---

## Dependencies and execution order

- T001 first. T003 before T004. T002 before every `[REVIEW]` task.
- US1: T005 to T008 after T004 and T002; T009 to T012 after 048 phase 4 and T024's answer or default; T006, T010 and T012 commit together. T013 after spec 015 T025.
- US2: T014, T015 after T006; T016 any time; T017 after 048 phase 4 (T067).
- US3: T018, T019 after T008; T020 after spec 032 T039.
- T021 after T007. T027 after T005 and T018. T028 when Stint can be installed.

## Parallel opportunities

- T003 beside T002. T016 beside everything (agent-runtime only).
- T009 beside T011 once 048 phase 4 has landed.

## Implementation strategy

1. MVP: T001, T003, T004 (discovery, no network), then the review (T002).
2. The reader and the stream (T005 to T008), shipped with the Board's foreign cards (T009 to T012) after 048 phase 4.
3. The packet (T014, T015, T017); its mapping is already 028's.
4. Questions (T018, T019) when 032's row exists.
5. Gates; the live run when Stint is installed.
