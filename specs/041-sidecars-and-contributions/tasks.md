# Tasks: Sidecar processes Tervin starts, and contributions Tervin draws

**Input**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and must be watched failing first.

**Gate**: T003 writes `review-gate.md` and runs the adversarial review (read-only Codex, `codex exec
--sandbox read-only`, allowed by the owner on 2026-11-14) before every `[REVIEW]` task: the rules
actor `sidecar “<name>”`, the audit rows, the Ledger actor kind, the nonce origin, the two socket
verbs, the new IPC commands, and the Codex elicitation reply.

**IPC rule**: a new or reshaped command lands in the same commit as its first `invoke()` caller, as
`ipc.registered.test.ts` and `exports.reachable.test.ts` require, so a `[REVIEW]` host task whose
caller is a `[UI: after 048 phase N]` task commits with it.

**Depends on spec 040**: its access mode (040 T008, T009) and peer origin (040 T007) land first;
T012 here builds the sidecar origin 040 T033 defaults to.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [x] T001 Fixtures, no behaviour: a new `crates/tervin-app/tests/sidecars.rs` with a temporary project holding `.tervin/sidecars.toml` and `/bin/sh` scripts as sidecars (one that writes a marker file on start, one that exits 1 at once, one that forks and exits, one that speaks to the socket with `$TERVIN_SIDECAR_TOKEN`), and a real control socket served as `external_control.rs` serves it. Compiles with zero tests.

## Phase 2: Foundational

- [x] T002 [P] Failing unit tests in a new `crates/block-engine/src/sidecar_file.rs`: `a_sidecar_row_parses_name_command_args_cwd_and_restart`, `a_cwd_outside_the_project_is_a_problem_naming_the_row`, `two_sidecars_with_one_name_make_the_file_unusable_and_name_both`, `an_unknown_restart_value_is_a_problem_naming_it`; in `workspace_dir.rs`: `sidecars_toml_is_a_member_and_its_bytes_are_in_the_digest`, and `no_route_here_writes_or_runs_anything` (`:1903`) extended to `sidecar_file.rs`.
- [x] T003 Write `specs/041-sidecars-and-contributions/review-gate.md` and run the adversarial review before every `[REVIEW]` task. The brief covers: (a) the three conditions before a spawn (consent `Given` for the current digest, `ctl.enabled`, a Rules allow for the command line as actor `sidecar “<name>”`), and a hold raising the existing approval sheet because a person is present; (b) the two audit rows for a start and for each acting request; (c) `Actor::Sidecar { name }` in `crates/block-engine/src/run.rs` and whether the actor kind is inside the Run's seal; (d) the nonce: 32 random bytes, memory only, matched in constant time, dead when its process exits, admitted as an origin under spec 040's `spawned` mode; (e) `contribute` and `read-form` as ungated verbs that cannot act, their closed vocabulary, bounds and cleaning; (f) `sidecar_list`, `sidecar_start`, `sidecar_stop`, `sidecar_log`, `form_answer`; (g) replying to the Codex app-server's `mcpServer/elicitation/request` with what the person typed instead of `decline`; (h) that no contribution field reaches an HTML, script or style sink. Record findings and resolutions in the same file.
- [x] T004 Implement `crates/block-engine/src/sidecar_file.rs` and `Member::Sidecars` in `workspace_dir.rs` (inside `discover`'s listing and the shared digest, unlike `Member::Dockerfile`); bounded by the existing `MAX_MEMBER_BYTES`. Named in `docs/ARCHITECTURE.md` in the same commit (bound by `docs.cratemap.test.ts`). T002 passes.

**Checkpoint**: a declared sidecar is listed and digested; nothing starts it.

---

## Phase 3: User Story 1 - A declared sidecar is listed, consented to and started (Priority: P1) MVP

- [x] T005 [REVIEW] [US1] Failing tests in `crates/tervin-app/tests/sidecars.rs` (after T003): `a_sidecar_is_not_started_until_its_bytes_are_consented_to` (SC-001: the marker file is absent), `a_changed_sidecars_file_stops_the_running_sidecar_and_asks_again` (a real `git pull` from a second clone), `a_denied_launch_spawns_nothing_and_says_why`, `a_sidecar_that_keeps_failing_is_stopped_and_said_to_be_stopped` (five failed starts inside ten minutes, with the clock injected), `with_external_control_off_no_sidecar_starts_and_its_row_says_where_to_turn_it_on`, `closing_the_project_ends_the_sidecars_process_group`, `two_sidecars_with_one_name_start_neither`, `an_unproven_binary_reads_could_not_check_and_never_not_installed`, `a_sidecar_whose_parent_exits_after_forking_is_reported_exited_and_its_child_is_not_claimed_stopped`, `stdout_and_stderr_are_kept_in_a_bounded_ring_and_nothing_enters_the_ledger`.
- [x] T006 [REVIEW] [US1] Implement `crates/tervin-app/src/sidecar.rs`: resolve the binary through `tervin_core::binaries::locate`; evaluate the command line with `ActionContext::external`'s framing under the actor `sidecar “<name>”`; spawn in its own process group with `cwd` checked inside the project; `RESTART_FIRST = 1s`, `RESTART_CEILING = 60s`, `FAILURE_LIMIT = 5` in `FAILURE_WINDOW = 10min`, `LOG_RING_BYTES = 64 KiB`, each with FR-004's or FR-005's reason as its comment; stop on a consent change through the existing `.tervin/` watcher (`crates/tervin-app/src/config_watch.rs`); end every process group on project close and quit. Named in `docs/ARCHITECTURE.md`. T005 passes.
- [x] T007 [REVIEW] [US1] `sidecar_list`, `sidecar_start`, `sidecar_stop`, `sidecar_log` in `crates/tervin-app/src/commands.rs`, registered in `lib.rs`, with callers in `ui/src/lib/api.ts`. Commits with T009.
- [x] T008 [US1] **Built 2026-12-17; the consent-sheet line is the project consent sheet's existing per-member reach line (`workspace.reach.sidecars`), not a new sheet.** [UI: after 048 phase 6] Failing tests in `ui/src/surfaces/settings/settings.sidecars.dom.test.tsx`: `a_sidecar_row_shows_its_full_command_line`, `each_unmet_condition_is_named_on_the_row`, `a_stopped_sidecar_says_whether_the_file_changed_or_it_kept_failing`, `the_log_is_drawn_as_the_sidecars_own_words`, `the_section_says_sidecars_are_partial_and_what_was_not_observed` (FR-011), `the_consent_sheet_says_the_sidecars_network_traffic_is_not_watched`.
- [x] T009 [US1] [UI: after 048 phase 6 and phase 7] A "Sidecars" group in Settings, Advanced (048 T091) and the consent sheet on the 048 Dialog (T096), strings in `ui/src/lib/strings.ts`. T008 passes.

---

## Phase 4: User Story 2 - A sidecar's requests are attributed to the sidecar (Priority: P1)

- [x] T010 [REVIEW] [US2] **Built 2026-12-17; the access-mode test after spec 040 Part A merged (d5a41e72), seen failing with nonce admission disabled.** Failing tests in `sidecars.rs` (after T003 and spec 040 T009): `a_request_with_a_live_nonce_is_recorded_as_that_sidecar`, `a_request_naming_a_sidecar_without_its_nonce_is_recorded_as_self_reported`, `a_nonce_stops_working_when_its_sidecar_exits`, `a_sidecars_submitted_command_that_is_denied_never_reaches_the_pane` (SC-003: the pane door receives nothing and one deny row is in the audit), `a_program_outside_the_sidecars_tree_holding_its_live_nonce_is_refused_and_recorded` and `a_program_the_sidecar_started_passes_the_default_access_mode_by_its_nonce` (both seen failing before `ctl::descends`), `a_sidecar_asking_for_withheld_fields_is_told_by_disclosure`.
- [x] T011 [REVIEW] [US2] Failing test then implementation in `crates/block-engine/src/run.rs`: `a_sidecar_actor_round_trips_through_its_columns` and `an_older_reader_takes_the_sidecar_kind_as_external`; `Actor::Sidecar { name }`, `kind()` `"sidecar"`, `from_columns`; drawn in `ui/src/surfaces/runs/useRuns.ts` as `<name> (sidecar Tervin started)`, never "(self-reported)". Only if T024's default stands; otherwise the name is prefixed in `Actor::External` and this task is closed with the reason.
- [x] T012 [REVIEW] [US2] **Built 2026-12-17: the nonce, its attribution and its refusal when dead; after 040 Part A, a live nonce is the fourth origin (040 T033's default), admitted under `spawned` only when the caller is the launch's process or descends from it (`ctl::descends`: `admit`'s walk, to the id and start time read at the spawn), since any program running as the person can read the nonce from the sidecar's environment; a live nonce from elsewhere is refused and recorded as an audit pair under the sidecar's name; the origin is written to the `requested` row's detail; under `same-user` the nonce attributed on possession until 2026-12-22, when the owner had the walk apply there too (#142); a dead or non-string nonce is refused before any verb; a watch it admitted is sent nothing once the launch retires (it ends at its next event, as a watch the mode stops admitting does).** Implement the nonce in `sidecar.rs` (generated per launch, handed as `TERVIN_SIDECAR_TOKEN` with `TERVIN_CTL_SOCKET`); `nonce` as an optional field on the socket's requests in `ctl.rs`; a live nonce resolves the actor and the origin "started by Tervin as sidecar <name>" in spec 040's `peer::Origin`. T010 and T011 pass.

---

## Phase 5: User Story 3 - Contributions are drawn by Tervin and say whose they are (Priority: P2)

- [x] T013 [REVIEW] [US3] Failing host tests in `sidecars.rs` (after T003): `a_contribution_with_a_total_or_a_percentage_is_refused_whole`, `an_unknown_kind_is_refused_with_a_sentence_and_kept_in_the_sidecars_log`, `bidi_and_control_characters_are_removed_and_each_field_is_capped`, `a_form_with_a_nested_object_an_array_or_a_secret_field_is_refused_naming_the_field`, `a_form_answer_reaches_only_the_sidecar_that_asked`, `read_form_answers_pending_then_answered_declined_or_cancelled`, `a_contribution_for_an_id_that_does_not_exist_is_refused_with_the_id`, `each_per_sidecar_bound_refuses_the_excess_and_names_the_bound`, `a_contribution_without_a_live_nonce_is_refused`, `a_sidecars_exit_removes_its_status_badges_rows_and_forms_and_says_when`.
- [x] T014 [REVIEW] **Built 2026-12-17; `finding` is refused until spec 043 (T019). A form answer is a new `form_answer` row in the disclosure table, served per form.** [US3] Implement `VERB_CONTRIBUTE` and `VERB_READ_FORM` with their `CTL` rows in `cli.rs`; `Request::Contribute` and `Request::ReadForm` in `ctl.rs`; the closed `ContributionKind { Status, Badge, Row, Form, Finding }` and its fields in `sidecar.rs`, cleaned by the same function the program banner uses (`crates/tervin-app/src/macos.rs`), with FR-007's caps and bounds as constants carrying their reasons; an emitted `sidecar://contributions` event; `form_answer` in `commands.rs` with an `api.ts` caller (commits with T016); man page entries marked unstable per T025. T013 passes.
- [x] T015 [US3] [UI: after 048 phase 3, phase 4 and phase 7] Failing tests in `ui/src/components/contributions.dom.test.tsx`: `every_contribution_carries_its_sidecars_name_in_tervins_words`, `a_status_with_a_count_draws_the_count_and_no_bar`, `a_form_draws_only_flat_primitive_fields`, `a_form_sheet_says_do_not_type_a_password_here`, `a_badge_is_never_drawn_in_a_verdict_colour`, `a_row_does_nothing_when_pressed`, `no_contribution_can_place_an_approve_allow_or_merge_control`, and `no_contribution_field_reaches_an_html_sink` (SC-004: a source scan of the contribution components for `dangerouslySetInnerHTML`, `innerHTML` and `style` built from a field).
- [x] T016 [US3] **Built 2026-12-17 in part: the panel and the form sheet are drawn under Settings, Sidecars. Not built: the panel beside the others (048 T097), the sheet inside `overlayOpen()`, and the badge on the Board card and in `PaneHead`; badges are listed in the panel with the id they are about.** [UI: after 048 phase 3, phase 4 and phase 7] Implement `ui/src/components/ContributionsPanel.tsx` ("From sidecars", grouped by sidecar, `status` as each group's first line per T027), `ui/src/components/FormSheet.tsx` on the 048 Dialog and inside `overlayOpen()`, the `badge` on the Board card (048 T060) and in `PaneHead` (048 T041). T015 passes.
- [x] T017 [REVIEW] [US3] Failing tests on the Codex app-server fixture peer in `crates/agent-runtime/tests/` (after T003): `a_relayed_elicitation_becomes_a_form_request_titled_with_the_servers_name_as_reported`, `an_answered_form_is_replied_on_the_app_server_channel_with_the_values_typed`, `a_declined_or_closed_form_replies_decline_or_cancel`, `an_elicitation_with_a_nested_field_is_declined_and_the_thread_says_why`.
- [x] T018 [REVIEW] **Built 2026-12-17 against the fixture peer; not observed with a live Codex (no live run was made).** [US3] Implement in `crates/agent-runtime/src/codex/app_server.rs` (`:853`): the `mcpServer/elicitation/request` arm emits a form request event (a new name in `crates/tervin-core`'s event vocabulary) and waits for the answer instead of declining; drawn by T016's `FormSheet`, titled "<server> asks" with the server name the host reported. A live Codex run behind `TERVIN_LIVE_CODEX=1`, or written down as not observed. T017 passes.
- [ ] T019 [US3] **Not built; the block on spec 043 is stale (checked 2026-12-22).** 043's shape is built: `tervin.findings/v1`, `crates/tervin-work/src/findings.rs`, drawn under "From reviewers" (`ui/src/design/tervin/Review.tsx`), where 043 T034 already puts a sidecar's. What is missing is somewhere to keep one: a reviewer's run lives in the window and nothing is stored (`crates/tervin-app/src/reviewers.rs`), while this task keeps a finding after its sidecar exits as a record of a Run. That is a new kind of row in the Run record or the board (a schema change), a payload the control socket accepts, and a field on `sidecar_contributions`: a plan and a review of its own. Until then `contribute` refuses the kind in a sentence (`an_unknown_kind_is_refused_with_a_sentence_and_kept_in_the_sidecars_log`). Task as written: the `finding` kind: spec 043's shape, drawn on the hunk labelled with the sidecar's name and `candidate`, and kept after the sidecar exits as a record of a Run.
- [ ] T020 [US3] [BLOCKED: no host relays an MCP App] MCP Apps, per the owner's decision of 2026-11-14: a server's HTML shown only in the preview process (`crates/tervin-app/src/preview.rs`), in a window titled in Tervin's words as the server's content, never in the main window. Tervin is not an MCP client and nothing in the tree receives a `ui://` resource. First record which host, if any, relays one (Codex app-server, Claude Code, an ACP agent); build when one is observed.

---

## Phase 6: Documents

- [x] T021 [P] `SECURITY.md`: a "Sidecars" paragraph (FR-012): a program the person consented to run, its traffic its own, invisible to `nothing_leaves_this_machine.rs`, and no row added to `OUTBOUND` because this spec adds no outbound call of Tervin's own. `docs/AGENTS.md`: what a relayed MCP form is and who it goes to.
- [x] T022 [P] `docs/EXTENSIBILITY.md`: sidecars and contributions as a fifth route with the bar unchanged, and the first condition stated as unmet if T025's default stands. `docs/ARCHITECTURE.md`: `sidecar_file.rs` and `sidecar.rs` if not written by T004 and T006.

---

## Phase 7: Owner questions

- [x] T023 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Sidecars behind the external control switch, or a socket of their own? Default: the one switch.
- [x] T024 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] `Actor::Sidecar`, or `Actor::External` with the name prefixed? Default: `Actor::Sidecar { name }` (T011).
- [x] T025 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Is the `contribute` vocabulary a surface you will keep stable? Default: no; it ships marked unstable and the bar's first condition is stated as unmet.
- [x] T026 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Rows that do nothing when pressed? Default: yes; a row that fills a pane is left out.
- [x] T027 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Where does `status` draw now that spec 048 removes the status bar (048 T053)? Default: the first line of the sidecar's group in "From sidecars".
- [x] T028 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Do sidecars survive a window restart as daemon-held panes do? Default: no; they restart with the app and get new nonces.

---

## Phase 8: Gates

- [ ] T029 `cargo fmt`, `cargo clippy --workspace --all-targets`, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files.
- [ ] T030 `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record totals and the consistency tests bound (`docs.cratemap.test.ts` for T004 and T006, `ipc.registered.test.ts` for T007 and T014, `man_and_completions.rs` for the two verbs, `empty.dom.test.tsx` for the new components).
- [ ] T031 Real window: a cloned project with a sidecar that sends a `status` and a `form`; nothing starts before consent; after consent and with external control on, the status is drawn with the sidecar's name, the form is answered and `read-form` returns it; a `git pull` changing the file stops it. Write what was and was not seen.

---

## Dependencies and execution order

- Spec 040 T007 to T009 before T010 and T012. T001 first. T002 before T004. T003 before every `[REVIEW]` task.
- US1: T005, T006 after T004; T007 after T006; T008, T009 after 048 phases 6 and 7.
- US2: T010 to T012 after T006 and spec 040.
- US3: T013, T014 after T012; T015, T016 after 048 phases 3, 4 and 7; T017, T018 after T016.

## Parallel opportunities

- T002 beside T003. T011 (block-engine) beside T012 (tervin-app). T017 (agent-runtime) beside T013. T021 beside T022.

## Implementation strategy

1. MVP: T001 to T009. A consented sidecar starts, restarts, stops and is shown.
2. Attribution (T010 to T012) once spec 040's access mode is in.
3. Contributions (T013 to T016), then the Codex form relay (T017, T018), which is the first drawn MCP form.
4. Gates.
