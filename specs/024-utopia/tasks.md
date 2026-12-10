# Tasks: Utopia as a knowledge source, run locally

**Input**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and must be watched failing first.

**Gate**: T002 writes `review-gate.md` and runs the adversarial review (read-only Codex, `codex exec
--sandbox read-only`, allowed by the owner on 2026-11-14) before every `[REVIEW]` task: the six IPC
commands and `SpecSummary.created_at`, the three outbound sites, and the bridge.

**IPC rule**: a new or reshaped command lands in the same commit as its first `invoke()` caller, as
`ipc.registered.test.ts` and `exports.reachable.test.ts` require, so a `[REVIEW]` host task whose
caller is a `[UI: after 048 phase N]` task commits with it.

**Outbound rule**: each outbound construct lands in the same commit as its `Site` in
`crates/tervin-app/tests/nothing_leaves_this_machine.rs` and its row in `SECURITY.md`
(`the_security_document_enumerates_exactly_the_call_sites_this_test_declares`).

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [ ] T001 Fixtures, no behaviour: a loopback HTTP server helper in a new `crates/tervin-app/tests/utopia_panel.rs` that answers `POST /api/v1/kbs/<id>/mcp` from a JSON file and records each request's headers and body; `crates/tervin-app/tests/fixtures/utopia/` with an `initialize` reply (`protocolVersion` `2025-06-18`, `serverInfo.name` `utopia`), a `tools/list` reply with the eleven names of `EXPOSED`, and `find_entities`, `entity_facts` and `changes` replies in `structuredContent` with the fields `web/src/docs/mcp.md` names (`valid_from`, `recorded_at`, `invalidated_at`, `supersedes`, `document_ids`), one fact invalidated after a given `created_at` and one not; a header in the fixture directory saying the replies are built from Utopia's source at `fe1b2a1`, not recorded from a running instance; a fake `utopia-server` shell script that writes its environment to a file, binds the port in `UTOPIA_BIND_ADDR` and answers `GET /api/v1/health` with 200, and a variant that writes one line to stderr and exits 1. Each new test file compiles with zero tests.

## Phase 2: Foundational

- [ ] T002 Write `specs/024-utopia/review-gate.md` and run the adversarial review before every `[REVIEW]` task. The brief covers: (a) the six commands `utopia_status`, `utopia_config_save`, `utopia_start`, `utopia_stop`, `utopia_facts`, `utopia_remember` and the additive `SpecSummary.created_at`; (b) three outbound sites in `crates/tervin-app/src/utopia.rs`: health `GET` (carries nothing), the bridge's `POST` (carries the agent's JSON-RPC body and the bearer), the panel's `POST`s (carry entity names, `created_at` and the tool names `find_entities`, `entity_facts`, `changes`, plus one sentence through `remember` on a press); loopback is still outbound for Constitution III; (c) the consent digest in kv `utopia.consent.<project_root>.<slug>` over the sentence shown, and that a changed name, endpoint or base re-asks; (d) the bridge as a stdio server spawned by a host, forwarding bytes unchanged, resolving the token variable on every call and never writing its value (FR-003), and what it does with a body larger than any bound it sets; (e) `TERVIN_THREAD_ID` added to every Thread's `LaunchConfig.env`, which every agent and every child it spawns can read; (f) the launcher: `setsid`, the three `UTOPIA_*` variables always set, loopback bind, refusal when the port already answers, and that it never runs `brew`, `cargo` or `docker`; (g) the Ledger rows (`Actor::External { tool: "utopia-mcp" }`, `Gate::Ungated`, an `intent` with tool, base, endpoint, `at`/`as_of`, counts, `limit_reached`, `is_error`, `thread_id`) and that no passage or fact text reaches one, so the seal is unchanged. Record findings and resolutions in the same file.
- [x] T003 **Decided 2026-12-10 by the owner: the spec is closed, not wanted.** [was BLOCKED: owner] Six questions, each with the default this list builds on: Q1 Tervin is pointed at a built `utopia-server` and never runs `cargo` (default: yes); Q2 the panel sends the Key Entities bullets, or a `.tervin/specs` file's frontmatter title (default: yes); Q3 the sidecar outlives the window (default: yes, `setsid`); Q4 SC-001's "99 migrations" is rc9's count and Utopia's HEAD `fe1b2a1` carries 112 to `0125` (default: the live test reads Utopia's migration log line and asserts no error, no count); Q5 048's Settings has no Integrations section (default: Settings, Advanced, under an "Integrations" group shared with 015); Q6 the Utopia row, the sidecar row and the panel are design gaps (default: composed from 048's pieces and listed in 048's `seen.md`).
- [ ] T004 [P] Failing unit tests in a new `crates/tervin-app/src/utopia.rs`: config `an_unset_endpoint_reads_the_default_loopback_1516`, `the_token_variable_defaults_to_utopia_token_and_only_its_name_is_stored`; launch `the_launch_environment_sets_database_url_data_dir_and_a_loopback_bind_addr`, `a_blank_database_url_refuses_the_launch_because_utopia_reads_blank_as_unset`, `the_bind_is_127_0_0_1_whatever_port_is_configured`, `migration_url_is_never_set`; mode `running_sidecar_needs_our_pid_alive_and_a_health_200`, `running_external_is_a_health_200_and_no_pid_of_ours`, `a_pid_without_a_200_is_not_running`, `nothing_configured_is_not_configured_and_never_stopped`; facts `a_fact_invalidated_after_created_at_is_revised`, `a_fact_superseded_after_created_at_is_revised`, `a_changes_event_on_the_entity_after_created_at_is_revised`, `a_fact_untouched_since_created_at_is_resting`, `a_row_carries_utopias_citation_and_no_score`; consent `the_digest_changes_when_a_name_the_endpoint_or_the_base_changes`; `no_debug_or_display_of_config_contains_a_bearer_value`.
- [ ] T005 Implement the pure parts of `crates/tervin-app/src/utopia.rs` (config from kv, launch environment, mode from observations, fact classification against `created_at`, consent sentence and digest), no I/O. `mod utopia` in `crates/tervin-app/src/lib.rs`; the module named in `docs/ARCHITECTURE.md` in the same commit (`ui/src/lib/docs.cratemap.test.ts`). T004 passes.
- [ ] T006 [P] Failing test in `crates/tervin-app/src/utopia.rs`: `nothing_under_dot_tervin_can_configure_utopia` (FR-007: the config reader takes kv only; a source scan finds no read of `.tervin/` in the module).

**Checkpoint**: the module exists, is tested, and sends nothing.

---

## Phase 3: User Story 2 - A local Utopia as a Tervin sidecar (Priority: P1) MVP

- [ ] T007 [US2] Failing tests in `crates/tervin-app/tests/utopia_sidecar.rs` with T001's fake script: `start_passes_the_three_variables_and_never_the_compiled_in_defaults`, `status_reads_running_only_after_the_health_200`, `stop_sends_sigterm_and_the_pid_is_gone`, `a_server_that_exits_1_reads_stopped_with_its_last_stderr_line`, `start_refuses_when_the_port_already_answers_and_names_the_port`, `a_bare_server_name_resolves_through_binaries_locate`, `a_web_dist_without_index_html_is_named_absent`, `pg_ctl_missing_from_both_paths_names_the_formula`, `an_unproven_login_shell_says_tervin_could_not_check`.
- [ ] T008 [REVIEW] [US2] Implement in `crates/tervin-app/src/utopia.rs` on `daemon.rs`'s shape: spawn with `setsid`, output to `paths::runtime_dir()/utopia.log`, pid, port and `started_at` in `runtime_dir()/utopia.json`; `UTOPIA_DATA_DIR=paths::data_dir()/utopia`; the health `GET` as an outbound `Site` with its `SECURITY.md` row in the same commit; `pg_ctl` through `tervin_core::binaries::locate`, `Located::Unproven` never read as `NotInstalled`. Add a `UTOPIA` `WordSpec` with `start`, `status`, `stop` (and `mcp`, T016) to `SURFACE` in `crates/tervin-app/src/cli.rs`, dispatched before any window as `daemon` is. T007 passes.
- [ ] T009 [P] [US2] Failing tests then implementation in `crates/tervin-app/src/cli.rs`'s test module: `man_utopia_names_its_four_verbs`, `utopia_with_no_verb_exits_with_usage`, `the_completion_scripts_offer_utopia`.
- [ ] T010 [US2] [BLOCKED: utopia-server not built on this machine] Behind `TERVIN_LIVE_UTOPIA=1` in `utopia_sidecar.rs`: `the_real_server_migrates_against_homebrew_postgres_17_and_answers_health` (SC-001), reading Utopia's migration log line per Q4. `target/release/utopia-server` is absent in `~/Projects/utopia` on 2026-11-15; the owner builds it with `CARGO_PROFILE_RELEASE_STRIP=none cargo build --release --locked -p utopia-server`. Until observed, the row says "PG17 untested".
- [ ] T011 [REVIEW] [US2] Failing tests in a new `crates/tervin-app/tests/utopia_ipc.rs`: `utopia_status_reports_mode_pid_port_log_and_last_health_time`, `utopia_config_save_stores_the_variable_name_and_refuses_a_value_that_starts_utp_pat`, `utopia_start_and_stop_drive_the_same_launcher_as_the_cli`. Implement the four commands in `crates/tervin-app/src/commands.rs`, registered in `lib.rs`, with `api.ts` wrappers. Commits with T013.
- [ ] T012 [US2] [UI: after 048 phase 6] Failing tests in `ui/src/surfaces/settings/settings.dom.test.tsx`: `the_utopia_row_reads_running_sidecar_only_with_a_pid_and_a_200`, `running_external_never_names_docker`, `not_answering_is_amber`, `not_configured_says_how_to_point_tervin_at_one`, `no_mode_reads_connected`, `the_sub_says_pg17_untested_until_sc_001_is_seen`; in `ui/src/surfaces/diagnostics/diagnostics.dom.test.tsx`: `the_sidecar_row_sits_beside_the_daemons_with_pid_port_and_log_path` (SC-002).
- [ ] T013 [US2] [UI: after 048 phase 6] Implement the Utopia row (place per T003 Q5) and the Diagnostics sidecar row (048 T081) over `utopiaStatus`, `utopiaConfigSave`, `utopiaStart`, `utopiaStop`; strings in `ui/src/lib/strings.ts`. T012 passes.

---

## Phase 4: User Story 3 - The PAT, the bridge and every host (Priority: P1)

- [ ] T014 [US3] Failing tests in a new `crates/tervin-app/tests/utopia_bridge.rs`, the bridge over a real pipe against T001's server: `initialize_and_tools_list_round_trip_unchanged`, `a_tools_call_body_reaches_the_server_byte_for_byte_with_the_bearer_from_the_variable`, `an_unset_variable_answers_a_json_rpc_error_naming_it_and_sends_nothing`, `the_ledger_row_carries_tool_base_endpoint_counts_and_is_error_and_no_text`, `the_ledger_row_carries_thread_id_when_tervin_thread_id_is_set_and_none_otherwise`, `a_server_error_is_passed_back_as_the_servers_json_rpc_error`.
- [ ] T015 [P] [US3] Failing test in `utopia_bridge.rs`: `after_the_full_flow_no_utp_pat_string_is_under_config_dir_or_data_dir_and_the_log_holds_no_bearer` (SC-005), with `config_dir` and `data_dir` pointed at temporary directories.
- [ ] T016 [REVIEW] [US3] Implement `tervin utopia mcp --base <id>` in `crates/tervin-app/src/utopia.rs` on `mcp_server.rs`'s stdio loop: JSON-RPC in, `POST /api/v1/kbs/<id>/mcp` with `Authorization: Bearer` out, the answer back unchanged; the token read from the named variable on every call; the `POST` as an outbound `Site` with its `SECURITY.md` row; one `Actor::External { tool: "utopia-mcp" }` Ledger row per call. T014 and T015 pass.
- [ ] T017 [US3] Failing test then implementation in `crates/tervin-app/tests/task_launch.rs`: `every_thread_tervin_launches_carries_its_own_id_as_tervin_thread_id`; add the variable to `LaunchConfig.env` where `task_launch` and the Thread start command in `crates/tervin-app/src/work.rs` and `commands.rs` build it. Name it in `docs/AGENTS.md`.
- [ ] T018 [US3] [BLOCKED: spec 009 T009] The token read falls back to the login shell (009 FR-003's one resolution, `[REVIEW]` in 009 and open). Until it lands the bridge and the row read Tervin's own environment and the bridge's, and the unset sentence reads "`UTOPIA_TOKEN` is not set where Tervin is running", as `missing_secrets` says today; after, "not set in your environment or your login shell".
- [ ] T019 [US3] [UI: after 048 phase 6] Failing tests then implementation in `ui/src/surfaces/settings/settings.dom.test.tsx`: `the_row_offers_registration_lines_for_claude_codex_muse_and_mcp_json_to_copy_and_runs_none`, `codexs_direct_url_line_is_an_alternative_and_reads_observed_only_once_a_thread_reported_it` (from `ThreadState.mcp_servers`), `the_token_row_says_the_value_is_shown_once_and_read_scope_is_enough_unless_remember_is_used`, `an_unset_variable_is_named_and_nothing_is_sent`.
- [ ] T020 [US3] [UI: after 048 phase 7] Failing tests in a new `ui/src/components/threadpanel.utopia.dom.test.tsx`: `a_utopia_tool_row_with_a_matching_bridge_record_says_base_count_and_time`, `without_a_record_it_says_tervin_has_no_bridge_record_for_this_call`, `no_number_is_drawn_that_nothing_measured`. Implement in `ui/src/components/ThreadPanel.tsx` (as 048 T097 restyles it), matching on `thread_id` and time through the existing Ledger read; if no existing read can filter by Thread, that read is a new command and goes through T002 before it is written.
- [ ] T021 [US3] [BLOCKED: utopia-server not built on this machine] Behind `TERVIN_LIVE_UTOPIA=1` in `utopia_bridge.rs`: Claude Code, Codex and Muse each call `search_chunks` through the bridge against a local instance (SC-004). Also needs each host's `mcp add` and `mcpServers` syntax re-read from `--help`, which this session could not run; the spec's reading is of 2026-11-03.

---

## Phase 5: User Story 1 - What held when this was written (Priority: P1)

- [ ] T022 [REVIEW] [US1] Failing test in `crates/tervin-app/tests/` beside the existing `spec_list` tests: `spec_list_carries_created_at_as_the_moment_the_board_first_read_the_file` (FR-009). Implement `SpecSummary.created_at` from `Spec.created_at` in `crates/tervin-app/src/work.rs` and `ui/src/lib/api.ts`. Commits with T027.
- [ ] T023 [US1] Failing tests in `crates/tervin-app/tests/utopia_panel.rs` with T001's server: `no_request_is_made_before_send`, `a_project_with_no_base_makes_no_request` (SC-003), `after_send_entity_facts_carries_as_of_equal_to_created_at_and_the_bearer`, `changes_carries_since_equal_to_created_at`, `one_revised_and_one_resting_row_come_back_with_their_citations`, `a_changed_endpoint_asks_for_consent_again`, `the_ledger_rows_carry_tool_base_endpoint_and_counts_and_no_fact_text` (SC-006), `a_remember_answer_is_returned_verbatim`.
- [ ] T024 [REVIEW] [US1] Implement `utopia_facts` (refuses without the stored digest; `find_entities` per name, `entity_facts(as_of = created_at)`, `changes(since = created_at)`; returns the classified rows) and `utopia_remember` (one sentence through `remember`) in `crates/tervin-app/src/utopia.rs` and `commands.rs`, each `POST` an outbound `Site` with its `SECURITY.md` row; consent saved through `settings_set` with the digest. `api.ts` wrappers. Commits with T027. T023 passes.
- [ ] T025 [US1] [BLOCKED: spec 001 T004] Entity names for a speckit spec are the `**Name**` bullets of Key Entities as 001's `crates/block-engine/src/speckit.rs` yields them; that reader is not built. A `.tervin/specs/<slug>.md` file's frontmatter title is sent today through `spec_file.rs`.
- [ ] T026 [US1] [UI: after 048 phase 4] Failing tests in `ui/src/surfaces/specs/specs.utopia.dom.test.tsx`: `the_first_open_is_the_consent_sheet_listing_names_date_tools_and_destination_with_one_send`, `the_head_line_says_base_endpoint_read_time_and_first_read_by_tervin`, `a_revised_row_has_resolve_and_a_resting_row_has_no_action`, `no_base_is_one_sentence`, `nothing_known_is_one_sentence_naming_the_base`, `remember_reads_recorded_awaiting_confirmation_and_never_added`, `no_row_draws_a_score_a_bar_or_a_count`, `the_sub_never_says_the_spec_moves_to_approved`.
- [ ] T027 [US1] [UI: after 048 phase 4] Implement the panel in `ui/src/surfaces/specs/SpecFiles.tsx` and `useSpecs.ts` (as 048 T061 redraws them) under the Open-question panels, over `utopiaFacts`, `utopiaRemember` and `settingsSet`; Refresh re-reads, nothing polls. T026 passes.
- [ ] T028 [US1] [BLOCKED: spec 032 T038] A revised fact is one open question with `source: utopia`, counted in the Specs list's "N open questions" and resolved through `Resolve` into 032's decision record (`MoveActor::Person`); 032 T035 writes `a_resolved_utopia_fact_writes_one_utopia_decision` in this spec's `utopia_panel.rs`. Until then `Resolve` opens the spec text for edit and records nothing.

---

## Phase 6: Gates

- [ ] T029 `cargo fmt`, `cargo clippy --workspace --all-targets`, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files.
- [ ] T030 `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record totals and the consistency tests bound (`docs.cratemap.test.ts` for T005, `ipc.registered.test.ts` and `exports.reachable.test.ts` for T011, T022, T024, `nothing_leaves_this_machine.rs` for T008, T016, T024).
- [ ] T031 [BLOCKED: utopia-server not built on this machine] Real window, after 048 phase 6, with the owner's built binary and Homebrew `postgresql@17`: start the sidecar from Settings and see `Running, sidecar`; start a second instance and see `Running, external` and the refusal; open a spec, consent, and see a revised and a resting row; record a real `entity_facts` reply into T001's fixture directory and replace the built one. Write what was and was not seen.

---

## Dependencies and execution order

- T001 first. T004 before T005. T002 before every `[REVIEW]` task.
- US2: T007, T008 after T005 and T002; T009 beside them; T011 after T008; T012, T013 after 048 phase 6.
- US3: T014 to T016 after T005 and T002; T017 stands alone; T018 after 009 T009; T019 after 048 phase 6; T020 after T016, T017 and 048 phase 7.
- US1: T022 after T002; T023, T024 after T016 (shares the HTTP call) and T022; T026, T027 after 048 phase 4; T025 after 001 T004; T028 after 032 T038.
- T010, T021, T031 after the owner builds `utopia-server` (spec, Changes outside this repository).

## Parallel opportunities

- T004 and T006 beside T002.
- T007 (sidecar) beside T014 (bridge) once T005 lands; T017 at any time.
- T022 beside T011.

## Implementation strategy

1. MVP: T001, T004 to T009. `tervin utopia start|status|stop` runs a configured binary safely and says what it observed.
2. Review (T002), then the bridge (T014 to T017): agents on every host can reach a base, and each call is a Ledger row.
3. The panel's host half (T022 to T024), then the interface tasks as 048's phases land.
4. Gates, and the live tests once a binary exists.
