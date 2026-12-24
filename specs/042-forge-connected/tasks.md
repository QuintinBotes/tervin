# Tasks: SCF connected

**Input**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and must be watched failing first.

**Gate**: T002 writes `review-gate.md` and runs the adversarial review (read-only Codex, `codex exec
--sandbox read-only`, allowed by the owner on 2026-11-14) before every `[REVIEW]` task: the new
outbound site, the five commands, the `append_run` call site and the `scf` Thread source.

**IPC rule**: a new command lands in the same commit as its first `invoke()` caller, as
`ipc.registered.test.ts` and `exports.reachable.test.ts` require, so a `[REVIEW]` host task whose
caller is a `[UI: after 048 phase N]` task commits with it.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [x] T001 Fixtures, no behaviour: a new `crates/tervin-app/tests/forge_read.rs` with a helper writing a `/bin/sh` script named `forge-cli` (and a second named `scf-cli`) into a temporary directory placed first on `PATH`, printing an envelope from `tests/fixtures/scf/` and exiting with a chosen code, and recording its argv and environment names to a file; envelopes captured from SCF's own tests at `../forge` `3163851` (`board`, `specs`, `approvals`, `runs`, one with an unknown schema, one over 4 MiB); a new `crates/tervin-app/tests/forge_stream.rs` with a hand-written HTTP/1.1 server on `127.0.0.1:0` writing chunked `text/event-stream` from a script of events, cuts and keepalives, and recording each request's line and headers. Each compiles with zero tests. Done 2026-12-18: fixtures are written inline by the two test files (the `/bin/sh` CLI and the loopback chunked server), shaped as `cli_remote.py` and `run_events.py` print them.

## Phase 2: Foundational

- [x] T002 Write `specs/042-forge-connected/review-gate.md` and run the adversarial review before every `[REVIEW]` task. The brief covers: (a) one new outbound `Site` for `crates/tervin-app/src/scf.rs` with constructs `locate("scf-cli")`, `locate("forge-cli")` and `reqwest`, added to `OUTBOUND_CONSTRUCTS` in `crates/tervin-app/tests/nothing_leaves_this_machine.rs`, and the one `SECURITY.md` row: reaches the SCF server the person configured; carries the query or the run id, `Last-Event-ID` and the token, and no scrollback, file or environment; (b) the token: read by name at use, through the process environment and then the login shell, held for one spawn or one connection, passed to the child as that one variable and to the stream as a bearer header, and absent from argv, `kv`, the Ledger, IPC payloads, logs and error text; (c) `scf_settings_get`, `scf_settings_save` (URL and variable name only; refuses a value that looks like a token in the name field), `scf_read`, `scf_follow`, `scf_unfollow`; (d) each spawn and each follow a Ledger Run through a new `append_run` call site, `Actor::Human`, gate `ungated`, intent "forge-cli <command> to <host>" or "follow SCF run <id> at <host>", and the rewrite of `crates/tervin-app/src/ledger.rs`'s header naming the site; (e) the `scf` Thread written through `upsert_thread` and `append_event`, Tervin's `enforceable` false on every event and SCF's flag kept in the payload; (f) reconnection 1 s doubling to 60 s, no reconnect after a terminal event, silence at 45 s; (g) the read bound of 4 MiB. Record findings and resolutions in the same file. Done 2026-12-18: one Codex review of the built diff, findings and resolutions in `review-gate.md`.
- [x] T003 [P] Failing unit tests in a new `crates/tervin-app/src/scf.rs` test module, pure, no I/O: envelope `a_forge_cli_v1_envelope_is_read_with_its_provenance`, `an_envelope_with_another_schema_is_refused_and_named`, `a_row_with_fields_tervin_has_no_column_for_keeps_them_as_raw_json`, `an_envelope_past_four_mebibytes_stops_and_says_how_many_rows_were_drawn`; stream `a_message_split_across_two_reads_is_one_event`, `a_keepalive_comment_is_not_an_event`, `a_gap_in_seq_is_reported_as_the_missing_numbers`, `a_repeated_seq_after_a_reconnect_is_dropped`, `an_event_type_outside_the_twelve_is_runtime_unclassified_with_its_data`, `data_that_is_not_json_is_runtime_unclassified`; mapping `gated_is_drawn_gated_by_scf_and_tervins_enforceable_is_false`, `observed_is_drawn_observed_by_scf`. Done: `scf::tests` (thirteen event types, per #143).
- [x] T004 Implement the pure half of `crates/tervin-app/src/scf.rs`: `Envelope`, `read_envelope(bytes) -> Result<Envelope, Refusal>`, `SseReader` (line-oriented, `id:`, `event:`, `data:`, `:` comments, across reads), `seq` tracking, and `by_scf(enforcement) -> &'static str`. `pub mod scf` in `crates/tervin-app/src/lib.rs`; named in `docs/ARCHITECTURE.md` in the same commit (bound by `ui/src/lib/docs.cratemap.test.ts`). T003 passes. Done.

**Checkpoint**: the readers are tested pure functions; nothing spawns or connects.

---

## Phase 3: User Story 1 - SCF's board, specs, approvals and one run, read and drawn as SCF's (Priority: P1) MVP

- [x] T005 [REVIEW] [US1] Failing tests in `crates/tervin-app/tests/forge_read.rs` (after T002): `a_forge_board_row_is_drawn_as_forges_and_creates_no_task` (row count of the board's `tasks` table unchanged, SC-001); `an_envelope_with_another_schema_is_refused_and_named`; `exit_2_says_which_variable_is_not_set_and_exit_3_says_what_forge_cli_said`; `valid_json_with_a_non_zero_exit_is_shown_as_what_it_said_and_not_drawn`; `a_missing_forge_cli_is_unproven_when_the_login_shell_did_not_answer`; `scf_cli_is_spawned_when_found_and_forge_cli_otherwise_and_the_row_says_which`; `the_token_value_appears_in_no_argument_no_row_and_no_ipc_payload` (SC-004, the recorded argv and the command's reply searched for the fixture token); `each_read_is_one_ledger_run_by_the_person_and_no_scf_row_is_a_ledger_row`; `runs_without_an_id_says_forge_cli_has_no_command_that_lists_runs`. Done: `forge_read.rs`.
- [x] T006 [REVIEW] [US1] Implement `scf_settings_get`, `scf_settings_save` and `scf_read` in `crates/tervin-app/src/scf.rs`: `binaries::locate("scf-cli")` then `locate("forge-cli")`, the absolute path to `Command::new`, argv `<command> [args] --json --token-env <NAME> --url <URL>`, the child's environment carrying the one variable, stdout read to 4 MiB, the envelope through T004, one `append_run`. Register in `crates/tervin-app/src/lib.rs` with wrappers in `ui/src/lib/api.ts`. Add the `Site` and constructs to `crates/tervin-app/tests/nothing_leaves_this_machine.rs` and the row to `SECURITY.md` in this commit. Commits with T008. T005 passes. Done.
- [x] T007 [US1] Failing tests then implementation in `crates/tervin-core/src/binaries.rs`: `a_variable_set_only_in_the_login_shell_is_read_from_it`, `a_variable_the_login_shell_did_not_answer_for_is_unproven_and_never_unset`, `the_value_is_never_in_an_error_message`. Add `login_variable(name) -> Located`-shaped answer beside `login_search_path` (`:334`), using the same `$SHELL -lic` spawn and five-second bound; `scf.rs` reads the process environment first and this second. Already on the base: `binaries::login_env_var` with `a_variable_exported_in_the_login_profile_is_read_through_the_login_shell`, `a_variable_the_login_shell_does_not_have_is_unset_and_that_is_an_observation`, and `tervin_connect::read_variable`'s `the_value_is_never_in_the_words`.
- [x] T008 [US1] [UI: after 048 phase 4] Failing tests in a new `ui/src/surfaces/board/scf.dom.test.tsx`: `every_scf_row_says_observed_and_names_the_server`, `a_row_with_unknown_fields_has_a_raw_disclosure`, `an_approval_row_says_answer_this_in_scf_and_has_no_approve`, `a_refused_schema_is_quoted`, `the_two_deferred_actions_are_named_as_absent_and_no_control_is_dimmed`, `no_scf_row_is_drawn_in_a_task_column`. Then the SCF view in `ui/src/surfaces/board/BoardSurface.tsx` and `useBoard.ts` as 048 T023 and T060 shape them, headed "From SCF at <observed_by>, read <recorded_at>". Done: `ui/src/surfaces/board/scf.dom.test.tsx`, `ScfView.tsx`.
- [x] T009 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Where do SCF's rows sit: a view of their own inside Board, or beside Tervin's columns? Default: a third Board view "SCF", shown only when `scf.url` is set, never mixed into a column (T008 builds this).
- [x] T010 [US1] [UI: after 048 phase 6] Settings, Advanced: "SCF server" (URL) and "Token variable" (a name, with the sentence "Tervin keeps the name and reads the value when it connects"). Test in `ui/src/surfaces/settings/settings.dom.test.tsx`: `the_scf_rows_take_a_url_and_a_variable_name_and_never_a_token`. Done in Settings, Integrations (where spec 015's connectors are): `settings.integrations.dom.test.tsx`.

---

## Phase 4: User Story 2 - A SCF run followed as a Thread (Priority: P2)

- [x] T011 [REVIEW] [US2] Failing tests in `crates/tervin-app/tests/forge_stream.rs` (after T002): `a_gated_forge_event_is_drawn_gated_by_forge_and_tervins_enforceable_is_false` (SC-002); `a_reconnect_sends_last_event_id_and_draws_no_event_twice`; `a_stream_cut_at_every_event_boundary_draws_each_seq_exactly_once` (SC-003); `a_gap_in_seq_is_said_and_not_filled`; `an_event_type_tervin_does_not_know_becomes_runtime_unclassified_with_its_payload`; `a_stream_that_closes_without_a_terminal_event_says_the_end_was_not_observed`; `after_a_terminal_event_there_is_no_reconnect`; `forty_five_seconds_without_a_keepalive_marks_the_stream_silent_and_keeps_it_open`; `nothing_but_the_run_id_last_event_id_and_the_token_is_sent` (the recorded request line and headers); `the_token_is_in_no_thread_event_no_ledger_row_and_no_ipc_payload` (SC-004). Done: `forge_stream.rs`.
- [x] T012 [REVIEW] [US2] Implement `scf_follow` and `scf_unfollow` in `crates/tervin-app/src/scf.rs`: `GET <url>/agent/runs/<id>/events` with `reqwest`, bearer header from the variable, `Last-Event-ID` on reconnect, the backoff and silence of T002 (f), events written as Thread events of the same name with source `scf` through `Store::append_event`, the Thread through `upsert_thread` with state `following | silent | lost | ended`, one `append_run`. Register both with `api.ts` wrappers. Commits with T014. T011 passes. Done. State is `starting`, then `waiting_for_external_tool` while following, `disconnected` when lost or stopped, `completed`/`failed` at SCF's end.
- [x] T013 [US2] Failing test then implementation in `crates/tervin-app/tests/capability_surface.rs`: `the_scf_follower_declares_input_stop_approval_and_steer_unsupported_with_a_sentence_naming_scf` and `following_a_scf_stream_is_partial_with_what_was_not_observed`; add the follower's capability set to the set `every_capability_a_runtime_declares_absent_says_why` walks. Done: `capability_surface.rs`.
- [x] T014 [US2] [UI: after 048 phase 4] Failing tests in a new `ui/src/surfaces/agents/agents.scf.dom.test.tsx`: `a_scf_thread_draws_gated_by_scf_and_never_tervins_gate_mark`, `a_lost_stream_says_the_run_may_still_be_going_and_never_failed`, `a_gap_reads_scf_sent_no_event_n`, `the_composer_stop_and_approval_controls_are_replaced_by_one_sentence`. Then the Thread drawn in Agents (048 T063) and the Thread panel (048 T097) with "This run is SCF's. Steer it in SCF." Done in the Thread panel Agents draws: `ui/src/components/threadpanel.scf.dom.test.tsx` and `threadstate.test.ts`'s `is_never_drawn_as_a_thread_tervin_holds_even_with_no_permission_report`.
- [ ] T015 [US2] **Not written: the test is only worth what its first run against a real server shows, and none has been offered (checked 2026-12-22).** Live, behind `TERVIN_LIVE_SCF=1` with `TERVIN_LIVE_SCF_URL`, `TERVIN_LIVE_SCF_TOKEN_ENV` and `TERVIN_LIVE_SCF_RUN` naming a test server and run (never `scf.url`): `a_real_scf_run_streams_and_resumes_after_a_cut` in `forge_stream.rs`. If it passes, T013's following row may move to `Supported` with the date and server version observed; otherwise it stays `Partial` and says so.

---

## Phase 5: User Story 3 - SCF's MCP server offered to ACP agents (Priority: P3)

- [x] T016 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Is a pass-by-name field in `mcp.json` acceptable, given other clients reading the file will ignore it? Default: yes, `envFrom: ["NAME", ...]`, resolved at session start.
- [x] T017 [US3] Failing tests in `crates/agent-runtime/src/mcp.rs`: `an_entry_naming_a_variable_passes_its_value_to_the_server_and_writes_it_nowhere`, `a_named_variable_that_is_unset_is_said_on_the_thread_and_the_server_still_starts`, `env_from_round_trips_and_is_absent_when_empty`; in `crates/agent-runtime/tests/acp_session.rs`: `a_server_with_env_from_reaches_the_acp_agent_as_one_stdio_server_with_the_value`. Done 2026-12-18: the three in `mcp::tests`, plus `env_from_belongs_to_a_stdio_server`; the session one is asserted inside `crates/agent-runtime/tests/acp_mcp_http.rs`, whose binary owns `HOME` (`acp_session.rs` shares one process across many tests).
- [x] T018 [US3] Implement `McpServer.env_from: Vec<String>` (`#[serde(default, rename = "envFrom", skip_serializing_if = "Vec::is_empty")]`) and its resolution where the ACP session's `mcpServers` are built, through the same process-then-login-shell read as T007. T017 passes. Done: `to_acp` reads each name; the ACP session's reader is the process environment, then `binaries::login_env_var` (which also lifts the old process-only shortcut for `bearerTokenEnv`).
- [x] T019 [US3] **Built 2026-12-22 (#143) as the sentence that is true since #176**: the SCF row in Settings, Integrations says SCF's MCP server speaks HTTP, that Tervin hands an HTTP server to an ACP agent that declares support, and that `mcp.json` is where the entry goes (`the_scf_mcp_sentence_says_http_and_which_agents_get_it`, `settings.integrations.dom.test.tsx`); `docs/AGENTS.md`, MCP, has the entry. The path, `/api/v1/mcp`, was read in SCF's source at `18f79c0` and not seen on a running server, which is T027's. Task as written: An `mcp.json` entry for SCF's server. SCF at `3163851` has no stdio bridge (`apps/api/forge_api/mcp_server/` serves HTTP only) and no spec plans an HTTP transport in `mcp.json` (033 adds only `type: "stdio"`). Until SCF ships one, Settings, Advanced says "SCF's MCP server speaks HTTP and Tervin hands ACP agents stdio servers only" [UI: after 048 phase 6], tested by `the_scf_mcp_sentence_says_http_and_stdio` in `settings.dom.test.tsx`. Note 2026-12-18: not built. Since #176 Tervin hands an HTTP MCP server (`type: http`, `bearerTokenEnv`) to an ACP agent that declares HTTP support, so that sentence would now be false; SCF's entry waits on its endpoint being confirmed against a running server.

---

## Phase 6: User Story 4 and documents

- [x] T020 [US4] The two deferred actions are covered by T008's `the_two_deferred_actions_are_named_as_absent_and_no_control_is_dimmed`; no host code. Done by T008's test. **Replaced 2026-12-24 by `specs/scf-act-042/plan.md`**: both are built, and that test and T008's `an_approval_row_says_answer_this_in_scf_and_has_no_approve` went with the two sentences they read. Host: `crates/tervin-app/tests/scf_act.rs`, 29 tests. UI: `scf.dom.test.tsx`, among them `two_presses_send_one_answer_with_the_note_and_the_digest_that_was_shown` and `start_in_scf_shows_all_that_is_sent_and_sends_it_once_for_the_scf_task_picked`. Not observed against a real SCF server.
- [x] T021 [P] `specs/023-forge/spec.md`: one line at its head pointing to this spec for the three superseded statements, in the commit that lands T006 (FR-013). Done.
- [ ] T022 [BLOCKED: SCF rename; checked 2026-12-22, SCF's `main` at `18f79c0` still writes `forge.cli/v1`] The renamed wire names (`scf.cli/v1`, `SCF_URL`, `SCF_TOKEN`, `observed_by: "scf"`) are not in SCF's tree at `3163851`. Default: T004 accepts `forge.cli/v1` and refuses any other id quoting it; when SCF ships a new id it is added beside the old one with its fixture, never guessed.
- [x] T023 **Decided 2026-12-10 by the owner: once SCF's API is ready; shown only until then.** [was BLOCKED: owner] When are answering a SCF approval and starting a SCF run from a Task taken up? Default: after SCF merges approval push, as a new spec with its own outbound row and review. **Taken up 2026-12-24 by the owner**: built as US4, on `specs/scf-act-042/plan.md`.
- [x] T024 [P] `docs/AGENTS.md`: a SCF section saying what is read, what is followed, that nothing is answered or started, and that following is `Partial`; `docs/ARCHITECTURE.md` names `scf.rs` (T004). Done.

---

## Phase 7: Gates

- [x] T025 `cargo fmt`, `cargo clippy --workspace --all-targets`, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files. Done 2026-12-18 for the crates this spec touches (`agent-runtime`, `tervin-app`; the workspace is the coordinator's gate): fmt clean, clippy `-D warnings` clean, no NUL byte.
- [x] T026 **RUN 2026-12-22 by the coordinating session on the merged tree `8fbcc72f` (merge `6ca1ec31`): cargo 5888 passed, 0 failed, 3 ignored; vitest 6828 passed; lint, typecheck, clippy and fmt clean; the NUL-byte sweep over the whole tree names only `ui/src/lib/markdown.test.ts`.** `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record totals and the consistency tests bound (`docs.cratemap.test.ts` for T004, `ipc.registered.test.ts` for T006 and T012, `nothing_leaves_this_machine.rs` and its `SECURITY.md` table for T006).
- [ ] T027 Real window, after 048 phase 4, against a SCF server the owner runs: read the board, open a run by id, follow it, cut the network and watch the lost line and the resume. Write what was and was not seen.

---

## Dependencies and execution order

- T001 first. T003 before T004. T002 before every `[REVIEW]` task.
- US1: T005, T006 after T002 and T004; T007 beside them; T008 after 048 phase 4; T010 after 048 phase 6.
- US2: T011, T012 after T006 (the module and its row exist); T013 after T012; T014 after 048 phase 4; T015 after T012.
- US3: T017, T018 after T016's answer (the default lets them start) and T007; T019 waits on SCF.

## Parallel opportunities

- T003 beside T002. T007 (tervin-core) beside T005. T017 (agent-runtime) beside the US2 tasks.

## Implementation strategy

1. MVP: T001, T003, T004, then after review T005, T006, T007. SCF's board reads in, as SCF's, from `forge-cli`.
2. The follower (T011 to T013), and the live run when a server is available.
3. The surfaces with 048 phases 4 and 6.
4. `envFrom` (T017, T018); the SCF entry when SCF has a stdio bridge.
5. Gates.
