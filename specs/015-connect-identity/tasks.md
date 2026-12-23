# Tasks: Connectors, notifications and identity

**Input**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and must be watched failing first. Every protocol is spoken to a hand-written
server on loopback over a real socket; live tests return early unless their variable is set.

**Gate**: T002 writes `review-gate.md` and runs the adversarial review (read-only Codex, `codex exec
--sandbox read-only`, allowed by the owner on 2026-11-14) before every `[REVIEW]` task: the board
schema step, the IPC commands and events, each new outbound site and the sign-in listener, the
Ledger rows for each send, and the RBAC rules.

**IPC rule**: a new or reshaped command lands in the same commit as its first `invoke()` caller, as
`ipc.registered.test.ts` and `exports.reachable.test.ts` require, so a `[REVIEW]` host task whose
caller is a `[UI: after 048 phase N]` task commits with it.

**Outbound rule**: every `reqwest` or `TcpListener` site lands with its `Site` in `OUTBOUND`
(`crates/tervin-app/tests/nothing_leaves_this_machine.rs`) and its row in `SECURITY.md`'s table, in
one commit; `every_outbound_network_call_site_is_named_and_justified` fails otherwise.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [x] T001 **Built 2026-12-17 (HTTP only):** the HTTP server in `tests/support/servers.rs`; no SMTP or OIDC fixture, because email and team sign-in are not built (owner, 2026-12-10). Fixtures, no behaviour: `crates/tervin-connect/tests/support/servers.rs` with hand-written loopback servers (HTTP that records every request line, header name and body; SMTP that records the envelope and message; an OIDC issuer serving discovery, an authorize redirect and a token endpoint), each bound to port 0 and returning its address. Compiles with zero tests.

## Phase 2: Foundational

- [x] T002 **Done 2026-12-17 after the build, for what was built:** `review-gate.md` and `review-round1.md`. Write `specs/015-connect-identity/review-gate.md` and run the adversarial review before every `[REVIEW]` task. The brief covers: (a) `integrations`, `notifications` and `identity` as one board schema step, and that no column can hold a secret; (b) the commands `integration_list`, `integration_save`, `integration_test`, `integration_sync_now`, `notification_list`, `identity_begin_signin`, `identity_status`, `identity_signout`, `scim_status`, `rbac_roles_save`, the reshaped `notification_settings_save`, and the events `integration://state` and `identity://observed`; (c) each outbound site (GitHub, Slack, SMTP, seven trackers, the OIDC issuer), what it reaches and carries, and the 10 s bound; (d) the sign-in listener: bound to `127.0.0.1` only when a sign-in starts, one callback with a one-time `state` and a PKCE verifier, closed on the callback, on cancel and after a bound, and `SECURITY.md`'s "No listening network port" line amended to name it; (e) a new `append_run` call site for sends, a person's press `ungated` and an agent's send through Rules, and the rewrite of `crates/tervin-app/src/ledger.rs`'s "Two moments, and no others" header; (f) a signed-in role mapped to `PolicyRule`s as data, how those rules combine with the person's own, and that sign-out removes them. Record findings and resolutions in the same file.
- [x] T003 **Built 2026-12-17:** `tervin-connect` depends on `tervin-core` only (no `git-service`: `tervin-app` passes the origin in). Failing unit tests in a new `crates/tervin-connect/src/lib.rs`: `a_connector_is_partial_with_a_note_until_an_observation_is_held`, `supported_only_while_an_observation_is_held`, `the_registry_is_the_one_list_of_connectors`. Then the crate (depending on `tervin-core` and `git-service` only), `Connector`, `Observation { words, at }`, `ConnectorState`, `registry()`; `TEST_TIMEOUT` of 10 s with its reason. In the same commit: the workspace `Cargo.toml`, the crate tree in `docs/ARCHITECTURE.md`, "Eleven Rust crates" and the Layout block in `CLAUDE.md`, bound by `ui/src/lib/docs.cratemap.test.ts`.
- [x] T004 **Built 2026-12-17 as two tables, schema step 12 (renumbered from 11 at the merge with spec 001's `task_issues`):** `integrations (kind, variable, last_test_*)` and `notifications`; no `identity` (team sign-in not built), so the sign-out test is not written. Test: `a_board_file_before_the_connect_step_upgrades_with_two_empty_tables`. [REVIEW] Failing tests in `crates/tervin-work/src/store.rs` (after T002): `a_board_file_before_the_connect_step_upgrades_with_three_empty_tables`, `an_integration_row_stores_variable_names_and_never_a_value`, `a_delivery_row_names_its_channel_host_time_and_outcome`, `sign_out_writes_signed_out_at_and_keeps_the_row`. Then the three tables as the next free `SCHEMA_VERSION` and their types in `crates/tervin-work/src/model.rs`; the absent-tables comments in `store.rs`, `model.rs` and `docs/ARCHITECTURE.md` lose these three names in the same commit.
- [x] T005 **Built 2026-12-17.** Failing test `every_connector_the_app_registers_declares_partial_with_a_note_until_observed` in `crates/tervin-app/tests/capability_surface.rs`, walking `tervin_connect::registry()` as `declared_capability_sets` walks runtimes. Then fill each note.
- [x] T006 **Built 2026-12-17:** 009 T009 landed (`binaries::login_env_var`); `read_variable` in `lib.rs`. [BLOCKED: spec 009 T009] Failing tests in `crates/tervin-connect/src/lib.rs` over spec 009's `login_env_var` (009 T009): `an_unset_variable_reads_not_set_in_your_environment`, `an_empty_value_reads_set_to_an_empty_value`, `a_login_shell_that_does_not_answer_is_could_not_be_checked_and_not_unset`. Then the variable read every connector uses; a value is held only for the length of one request.

**Checkpoint**: the crate exists with no network site; the board can store observations.

---

## Phase 3: User Story 1 - GitHub, observed (Priority: P1) MVP

- [x] T007 **Built 2026-12-17.** [REVIEW] [US1] Failing tests in `crates/tervin-connect/tests/github.rs` (after T002): `the_row_stays_not_tested_after_a_token_name_is_saved` (the fixture receives zero requests), `a_test_that_answers_draws_connected_with_the_repository_and_the_time`, `a_test_that_fails_names_the_status_and_the_words`, `no_answer_in_ten_seconds_is_not_failed`, `every_request_carries_only_the_fields_the_sheet_listed`, `a_proxy_from_the_environment_is_named_on_the_row`.
- [x] T008 **Built 2026-12-17:** the client is `tervin-connect/src/http.rs`, one `OUTBOUND` row and one `SECURITY.md` row for GitHub and Slack together. [REVIEW] [US1] Implement `crates/tervin-connect/src/github.rs`: `test()` as `GET /repos/{owner}/{repo}` for the project's `origin` through `git-service`'s `remote_web_url`, the token from the variable the person named (default `GITHUB_TOKEN`); its `Site` in `OUTBOUND` and its row in `SECURITY.md`. T007 passes.
- [x] T009 **Built 2026-12-17, without `integration://state`:** each command returns the row, so no event is needed. Also `an_unset_variable_sends_nothing_and_writes_no_ledger_row`, `an_origin_that_is_not_on_github_com_is_refused_before_anything_is_sent`. [REVIEW] [US1] Failing tests in a new `crates/tervin-app/tests/connect.rs` (after T002): `a_test_press_writes_one_human_ungated_ledger_row_naming_host_and_path`, `a_token_value_never_leaves_the_environment` (the fixture's token in no table, no Ledger row, no IPC payload, no `Run.intent`; SC-005), `a_dot_tervin_file_cannot_name_a_connector_a_variable_or_a_host`. Then `integration_list`, `integration_save`, `integration_test` and `integration://state` in `crates/tervin-app/src/connect.rs`, registered in `lib.rs` with `api.ts` wrappers, the Ledger row through a new `append_run` call site and the rewritten `ledger.rs` header as T002 settled. Commits with T012.
- [ ] T010 **Not built 2026-12-17: GitHub answers `GET /repos/{owner}/{repo}/installation` only to an App JWT signed with the App's private key, not to an installation token; owner question.** [REVIEW] [US1] Failing tests in `crates/tervin-connect/tests/github.rs`: `installed_on_is_drawn_only_after_the_installation_endpoint_answered`, `a_token_test_never_draws_installed_on`. Then the App slice: `GET /repos/{owner}/{repo}/installation` with an installation token from a named variable.
- [ ] T011 **Superseded: issues and pull requests are created through `gh` (owner, 001 T040 and 043 T031), so nothing composes against this transport.** [REVIEW] [US1] Failing tests in `crates/tervin-connect/tests/github.rs` and `crates/tervin-app/tests/connect.rs`: `create_issue_sends_exactly_the_fields_the_sheet_named_and_the_ledger_row_omits_the_body`, `create_pr_does_the_same`, `list_issues_is_a_read_and_files_nothing`, `a_send_an_agents_turn_caused_passes_rules_and_is_enforced_not_ungated`. Then `create_issue`, `create_pr` and `list_issues` in `github.rs`, the transport specs 001 US3 and 013 US5 compose against (SC-006).
- [x] T012 **Built 2026-12-17** (`integrations.tsx`; the variable Field and Test connection are composed, design gap). [US1] [UI: after 048 phase 6] Failing tests in `ui/src/surfaces/settings/settings.integrations.dom.test.tsx`: `with_the_variable_unset_the_row_says_not_set_in_your_environment_and_sends_nothing`, `after_saving_a_name_the_row_says_set_not_tested_and_names_the_host`, `connected_is_drawn_only_from_a_stored_observation_with_its_time`, `a_failure_is_red_with_the_status_and_the_words`. Then the GitHub row in Settings, Advanced, with a Field for the variable name and Test connection.
- [x] T013 **Built 2026-12-17**; not run (no live runs). [US1] Live, skipped by default (`TERVIN_LIVE_GITHUB=1`): `the_real_api_answers_a_test_for_this_repository` in `crates/tervin-connect/tests/github.rs`.
- [ ] T014 **Not built 2026-12-17: its only reader is spec 030 T029/T030 (unbuilt), and pull requests and checks are already read through `gh` (spec 043); a timer with no reader would send requests nobody uses.** [REVIEW] [US1] Failing tests in `crates/tervin-connect/tests/github.rs`: `a_poll_reads_check_runs_and_pull_requests_since_the_last_and_sends_nothing_else`, `the_interval_is_a_named_constant_and_nothing_polls_while_the_row_is_not_connected`. Then `crates/tervin-connect/src/poll.rs`, `integration_sync_now` with an `api.ts` wrapper, and the row's "polled through the GitHub connector, last HH:MM" (FR-011). The results feed spec 030 T029 and T030.

---

## Phase 4: User Story 2 - Notifications: the matrix and the channels (Priority: P2)

- [x] T015 **Built 2026-12-17:** the four booleans stay flat as the desktop column and `slack` is a nested column (`SlackCells`), so an old row reads unchanged; no email column (owner). [REVIEW] [US2] Failing tests in `crates/tervin-app/src/macos.rs`'s test module (after T002): `four_stored_booleans_migrate_into_the_desktop_column`, `a_missing_cell_reads_off`, `the_matrix_round_trips_through_notification_settings_save`. Then `NotificationPrefs` as events by channels (`approval`, `run_failed`, `gate_refused`, `thread_end`, `long_command`, `program` by `desktop`, `email`, `slack`) with the per-channel "include the command text" switch off, in `macos.rs` and `api.ts`; `notification_settings_save` reshaped. Commits with T021.
- [x] T016 **Built 2026-12-17:** `connect::notify`, hooked into the arbiter (approval, `record_refusal`), `notify_thread_end` and `notify_long_command`; plus `a_cell_that_is_off_sends_nothing_and_records_nothing`. [US2] Failing tests in `crates/tervin-app/tests/notifications.rs`: `a_gate_refusal_posts_once_per_enforced_deny_and_never_for_an_observed_one`, `run_failed_posts_on_failed_and_thread_ended_on_the_other_three_states`, `an_approval_request_reaches_every_on_channel_exactly_once` (SC-004), `a_refusal_that_reaches_no_channel_is_still_in_the_ledger`. Then the dispatcher in `crates/tervin-app/src/connect.rs`, reading arbiter outcomes and Thread states and changing neither.
- [x] T017 **Built 2026-12-17.** [REVIEW] [US2] Failing tests in `crates/tervin-connect/tests/slack.rs` and `crates/tervin-app/tests/notifications.rs` (after T002): `a_slack_post_carries_the_event_the_thread_title_and_the_task_key_and_not_the_command`, `with_include_command_text_on_the_post_carries_it`, `every_delivery_is_recorded_with_its_destination_and_outcome`, `a_slack_test_draws_connected_only_after_the_host_answered`. Then `crates/tervin-connect/src/slack.rs` (the webhook URL from a named variable), its `Site` and `SECURITY.md` row, and `notification_list` with an `api.ts` wrapper. Commits with T021.
- [ ] T018 **Not built: no email (owner, 2026-12-10).** [REVIEW] [US2] Failing tests in `crates/tervin-connect/tests/smtp.rs` (after T002): `an_smtp_test_goes_to_the_users_own_address_and_the_row_says_when`, `an_email_carries_the_same_fields_as_slack_and_no_more`, `a_credential_value_never_reaches_a_table`. Then `crates/tervin-connect/src/smtp.rs` over `TcpStream`; TLS through `rustls` only if the owner's provider is observed to require it, written down either way; its `Site` and `SECURITY.md` row.
- [x] T019 **Built 2026-12-17 as the Slack column** (`notifications.tsx`) beside the existing desktop rows; the retired test named here no longer exists in the tree. [US2] [UI: after 048 phase 6] Failing tests in `ui/src/surfaces/settings/settings.notifications.dom.test.tsx`: `draws_six_event_rows_and_reads_each_channels_word_from_what_the_host_said`, `a_channel_with_no_connector_is_a_word_that_opens_integrations_not_a_switch`, `macos_refused_reads_macos_refused_delivery_and_the_notice_is_drawn_once`, `turning_a_cell_on_names_the_host_and_the_fields`. Then the matrix in Settings, Notifications (048 T089), replacing the `Empty` that says it is not built and retiring `draws_the_notification_rows_it_has_beside_the_matrix_it_does_not` with its claim moved.
- [x] T020 **Built 2026-12-17:** the host emits `notification://delivery`; the newest failed post is a problem until a later one succeeds or Settings is opened. [US2] [UI: after 048 phase 2] Failing test in `ui/src/shell/shell.dom.test.tsx`: `a_failed_delivery_is_a_problem_row_naming_the_channel_and_the_host`. Then the source in 048's `ProblemRow.tsx`.
- [x] T021 **Built 2026-12-17.** [US2] [UI: after 048 phase 6] Failing test `the_delivery_log_lists_channel_host_time_and_outcome_newest_first` in `settings.notifications.dom.test.tsx`; the log under the matrix, reading `notification_list`.

---

## Phase 5: User Story 3 - Slack, email and the seven trackers as Integrations rows (Priority: P3)

- [x] T022 **Built 2026-12-17 for Slack;** no email row (owner, 2026-12-10). Test names: `slack_reads_no_webhook_set_until_a_name_is_saved`, `each_test_control_says_what_it_sends_and_where`. [US3] [UI: after 048 phase 6] Failing tests in `settings.integrations.dom.test.tsx`: `slack_reads_no_webhook_set_until_a_name_is_saved`, `email_reads_no_smtp_set_until_its_fields_are_saved`, `each_test_control_says_what_it_sends_and_where`. Then the Slack and email rows.
- [x] T023 **Built 2026-12-23 (#842):** `trackers.rs`, one table and one file; the "never called" test is in `crates/tervin-app/tests/connect.rs`, where a press is decided. [US3] Failing tests in `crates/tervin-connect/src/trackers/mod.rs`: `the_seven_trackers_are_named_whether_or_not_any_is_built`, `a_tracker_with_no_variable_is_named_not_connected_and_never_called`. Then the one table of seven.
- [x] T024 **Built 2026-12-23 (#842), the tests of connection only:** no `list_issues`, because nothing built would read it (as T014). One file and one commit, not seven. No live tracker was reached. Plan and review: `specs/feat-board-trackers/plan.md`. [P] [REVIEW] [US3] Failing tests in `crates/tervin-connect/tests/trackers.rs` (after T002), per tracker: `<tracker>_test_reads_the_named_account_and_the_time`, `<tracker>_list_issues_is_a_read_and_files_no_task`. Then `crates/tervin-connect/src/trackers/{jira,linear,asana,monday,clickup,trello,gitlab}.rs`, one commit per tracker, each with its `Site` and `SECURITY.md` row. A write (Task to issue) is a later task per tracker behind US1's sheet.
- [x] T025 **Built 2026-12-17 (the MCP row):** read from `project_instructions`; the Board sync row says which tracker answered and when since 2026-12-23 (#842). Also `no_mcp_server_named_says_so`. [US3] [UI: after 048 phase 6] Failing tests in `settings.integrations.dom.test.tsx`: `board_sync_names_all_seven_and_says_which_answered_and_when`, `mcp_connectors_count_distinct_names_and_name_each_file`, `mcp_connectors_never_say_local`, `a_sessions_status_is_added_only_while_observed`. Then the Board sync and MCP connectors rows (FR-010) from `McpConfigFile.servers` and `mcp_servers`.

---

## Phase 6: User Story 4 - Identity and Team (Priority: P3)

- [ ] T026 **Not built: team sign-in is not built (owner, 2026-12-10).** [REVIEW] [US4] Failing tests in `crates/tervin-connect/tests/oidc.rs` (after T002): `no_port_is_open_before_or_after_a_sign_in` (connect to the port before, during and after), `the_listener_binds_127_0_0_1_and_nothing_else`, `a_callback_with_the_wrong_state_is_refused_and_the_listener_closes`, `a_sign_in_records_the_subject_the_issuer_and_the_time_observed`, `cancel_closes_the_listener`, `scim_is_declared_unsupported_with_the_port_reason`.
- [ ] T027 **Not built: team sign-in is not built (owner, 2026-12-10).** [REVIEW] [US4] Implement `crates/tervin-connect/src/oidc.rs`: discovery, the authorize URL with PKCE and a one-time `state`, a `TcpListener` on `127.0.0.1:0` for one callback, the token exchange, closed on every path; its `Site` in `OUTBOUND` (the issuer, and the listener with the owner's 2026-11-14 reason) and `SECURITY.md`'s listening-port line amended in the same commit. T026 passes.
- [ ] T028 **Not built: team sign-in is not built (owner, 2026-12-10).** [REVIEW] [US4] Failing tests in `crates/tervin-app/tests/connect.rs` (after T002): `begin_signin_opens_only_the_named_issuer_through_the_url_route`, `status_says_nothing_was_probed_before_any_attempt`, `sign_out_returns_to_the_empty_sentence_with_last_signed_in`. Then `identity_begin_signin` (the authorize URL through the markdown view's `openUrl` route with its scheme filter, the destination shown first), `identity_status`, `identity_signout`, `scim_status` and `identity://observed`, with `api.ts` wrappers. Commits with T030.
- [ ] T029 **Not built: team sign-in is not built (owner, 2026-12-10).** [REVIEW] [US4] Failing tests in `crates/rules-engine/src/policy.rs` (after T002): `a_signed_in_role_applies_its_rules_as_data`, `sign_out_removes_them`, `a_role_rule_never_widens_what_the_persons_own_rules_deny`. Then the mapping and `rbac_roles_save`; the Team row reads "roles from <issuer>, applied as N rules" only after a sign-in was observed.
- [ ] T030 **Not built: team sign-in is not built (owner, 2026-12-10).** [US4] [UI: after 048 phase 6] Failing tests in `ui/src/surfaces/settings/settings.team.dom.test.tsx`: `before_any_attempt_the_team_rows_say_nothing_was_probed`, `after_a_sign_in_identity_provisioning_and_roles_are_drawn_from_the_host`, `the_top_bar_identity_is_never_changed_by_a_sign_in`. Then the Team rows in Settings, Advanced, with Sign in and Sign out.
- [ ] T031 **Not built: team sign-in is not built (owner, 2026-12-10).** [US4] Live, skipped by default (`TERVIN_LIVE_OIDC=1`): `a_real_issuer_completes_one_sign_in_and_the_port_is_closed_after` in `crates/tervin-connect/tests/oidc.rs`.

---

## Phase 7: Owner questions

- [x] T032 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Q1: where do Integrations and Team go on a Settings page of seven fixed sections? Default: rows in Advanced.
- [x] T033 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Q2: the GitHub token's source: a variable name or `gh auth token`? Default: the variable `GITHUB_TOKEN` through the login shell.
- [x] T034 **Decided 2026-12-10 by the owner: no.** [was BLOCKED: owner] Q3: may a pane program's notification text go to Slack or email? Default: no; the `program` row is desktop only.
- [x] T035 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Q4: retire FR-009's Bell source, since spec 036 already reads OSC notifications and spec 048 removes the Bell? Default: retire it.
- [x] T036 **Decided 2026-12-10 by the owner: neither: team sign-in is not built.** [was BLOCKED: owner] Q5: SAML with a POST binding to loopback, or OIDC only? Default: OIDC only.
- [x] T037 **Decided 2026-12-10 by the owner: yes, cost in money from a price list.** **Built:** `crates/tervin-core/prices.toml`, commit 142f7c8d (scf-015-prices, merged in #582). [was BLOCKED: owner] Q6: `prices.toml` (FR-013) against the Codex adapter's refusal of a price list? Default: not built; costs show tokens where money is not reported.
- [x] T038 **Decided 2026-12-10 by the owner: off, and Slack only: no email.** [was BLOCKED: owner] Q7: "include the command text" off by default per channel? Default: off (T015).

---

## Phase 8: Gates

- [x] T039 **Done 2026-12-17:** fmt clean, clippy --workspace --all-targets -D warnings clean, the NUL sweep finds only `markdown.test.ts`, which is meant to. `cargo fmt`, `cargo clippy --workspace --all-targets`, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files.
- [x] T040 **Done 2026-12-17 on the tree merged with v3-p4-models:** cargo test --workspace 4969 passed, 0 failed, 3 ignored; vitest 449 files, 6394 tests passed; lint and typecheck clean. `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record totals and the consistency tests bound (`docs.cratemap.test.ts` and `docs.claudemd.test.ts` for T003, `ipc.registered.test.ts` for T009, T014, T015, T017, T028, T029, `every_outbound_network_call_site_is_named_and_justified` and `the_production_csp_cannot_reach_off_this_machine` for every outbound task) (SC-002).
- [ ] T041 **Blocked: a real-window check.** Real window, after 048 phase 6: save `GITHUB_TOKEN`'s name and see "set, not tested"; press Test connection and see `Connected` with the repository and the time; switch Slack on for Approval requested and watch one post arrive; sign in against a test issuer and check with `lsof -iTCP -sTCP:LISTEN` that no port is open afterwards. Write what was and was not seen.

---

## Dependencies and execution order

- T001 first. T002 before every `[REVIEW]` task. T003 before everything in `tervin-connect`. T004 before T009, T016, T028. T006 after spec 009 T009.
- US1: T007, T008 after T003 and T006; T009 after T008; T010, T011 after T008; T012 after 048 phase 6; T014 after T008.
- US2: T015 after T002; T016 after T015; T017, T018 after T016; T019, T021 after 048 phase 6; T020 after 048 phase 2.
- US3: T022 after T017 and T018; T023 after T003; T024 after T023; T025 after 048 phase 6.
- US4: T026, T027 after T003; T028 after T027 and T004; T029 after T028; T030 after 048 phase 6.

## Parallel opportunities

- T003 and T005 beside the review. The seven trackers in T024. T018 (SMTP) beside T017 (Slack).
- US4's crate work (T026, T027) beside US2.

## Implementation strategy

1. MVP: T001 to T009 with T002's review. GitHub is tested from a press and the row says what was observed.
2. The send API and the poll (T011, T014): specs 001, 013 and 030 can build on them.
3. The matrix and the channels (T015 to T018).
4. Trackers and the MCP connectors row, then sign-in.
5. Every Settings task once 048 phase 6 lands; gates.
