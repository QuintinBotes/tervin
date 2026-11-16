# Tasks: Muse Code runtime adapter

**Input**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and must be watched failing first.

**Gate**: T004 writes `review-gate.md` and runs the adversarial review (read-only Codex, `codex exec
--sandbox read-only`, allowed by the owner on 2026-11-14) before every `[REVIEW]` task: the approval
answer mapping and its `Answering` value, the `ActionKind` mapping for Muse's subject kinds, the
refused approval modes, registration with the arbiter, the Ledger wording for a parked request, and
the two new IPC commands.

**IPC rule**: a new command lands in the same commit as its first `invoke()` caller, as
`ipc.registered.test.ts` and `exports.reachable.test.ts` require.

**Wire facts**: every MSP method, field and error code below was read on Muse Code 1.4.14 by the
spec's author. The installed host is 1.4.20-R8619.1. T001 re-read them on 2026-11-16; what moved is
in `research.md` R5 and in plan.md "Re-plan, 2026-11-16", and the tasks below are corrected to it.

**Re-plan, 2026-11-16**: ticked tasks were built test first, each test seen failing. A task marked
**obsolete** or **moved** says where its work went. T044 and T045 are new.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [x] T001 Done 2026-11-16 (`research.md` R1 to R7): version `Muse Code 1.4.20 (1.4.20-R8619.1)`, `schemaVersion` 1, fingerprint `sha256:283b1b12…07f0`, 75 methods and 47 notifications; every Context fact checked, the exit-code table not re-observed; `muse acp` found. As written: Re-read the installed interface and write `specs/003-muse-runtime/research.md`: `muse --version` (with `MUSE_NO_AUTO_UPDATE=1`), `muse serve --help`, and `muse schema generate-json-schema --out <scratch dir>`; record the version, `schemaVersion`, the fingerprint, and for each fact in the spec's Context (the four `ApprovalMode` values, `approval/decide`'s fields, -32050, -32052, -32053, `--provider echo`, the exit-code table, `userInput/engaged`, `session/resume.pendingRequests`) whether 1.4.20 still says it. The binary is installed (`~/.local/bin/muse-bin-1.4.20-R8619.1`), but running it was refused in the planning session.
- [ ] T002 [BLOCKED: owner] Needs a session started on the person's own Muse configuration and a real model turn, which this agent may not run. Also record whether a judge decision precedes `approval/request` (T045) and, over `muse acp`, the modes `session/new` offers and whether a shell stage arrives as `session/request_permission` (T044). As written: FR-003's probe, recorded in `research.md`: start a session on each profile id the host's documentation names ("Ask me", "Auto-review", "Read-only") and on `:unrestricted`, ask for a shell stage with no saved rule, and keep the id on which `approval/request` arrives; record whether the echo provider ever issues a tool call. Needs a real model turn for the first half, so behind `TERVIN_LIVE_MUSE=1`.
- [ ] T003 **Obsolete as its own task**: a test file with zero tests proves nothing. The Python MSP peer arrives with T015, its first test; the early return on an absent `muse` is built (`the_discovery_note_carries_the_version_text_verbatim`). As written: Fixtures, no behaviour: `crates/agent-runtime/tests/muse_session.rs` with a Python MSP peer over a real pipe (the shape of `acp_session.rs`'s peer) that handshakes and replays a scripted list of server messages; `crates/agent-runtime/tests/muse_echo.rs` that resolves `muse` through `tervin_core::binaries` and returns early with `Located`'s reason when absent. Each compiles with zero tests.

## Phase 2: Foundational

- [ ] T004 Write `specs/003-muse-runtime/review-gate.md` and run the adversarial review before every `[REVIEW]` task. The brief covers: (a) the answer mapping: Allow sends the choice with `decision: approved`, `scope: once`; Deny the `denied` choice; Unanswered sends nothing; no `denied` choice leaves the request unanswered with "Muse offered no refusal"; `approvedForSession`, `approvedPolicyAmendment` and `allowAll` cannot be produced by any code path; `requirementId` echoed; `feedback` only when `acceptsFeedback`; (b) the `Answering` value (plan Q2); (c) `fileAccess` with a write access as `ActionKind::FileWrite` and `network` as `NetworkRequest` in `crates/tervin-app/src/state.rs`, every other kind as `ToolCall` under its own name, `shell` through the existing `SHELL_TOOLS` entry with `subject.command`; (d) refusing `allowAll`, `onRequest` and `denyUnmatched` from a profile or `.tervin/`; (e) `resolvedBy: policy | llmJudge` recorded as `DecisionAuthority::ProviderNative`; (f) at quit, deciding nothing and the Ledger row "unanswered; parked in Muse session <sessionId>, re-issued on resume" (plan Q1); (g) `thread_answer_question` and `AgentSession::answer_question`, answered only from a person's press; (h) `muse_workspace_trust`, its digest over `.agents/`, `.muse/hooks.json` and `AGENTS.md`, its `kv` key, and withdrawal on a changed byte; (i) that no call Tervin makes leaves the machine, discovery's echo session included, and `MUSE_NO_AUTO_UPDATE=1` on every spawn. Record findings and resolutions in the same file. **Re-plan, 2026-11-16**: add (j) the 1.4.20 approval errors, `-32051`, `-32054`, `-32058` (retryable) and `-32059`, none of which may be read as an allow, and the seventh subject kind `computerUseTakeover`; (k) T044's ACP row and the mode it must withhold; (l) the code already built under (i): `muse::version_text` and `discovery_for`. `review-gate.md` and the brief `docs/superpowers/plans/2026-11-16-003-review-brief.txt` were written on 2026-11-16; the review itself has not run.
- [ ] T005 [REVIEW] **Re-scoped**: four of its seven tests are review item (a) or (d) and wait on T004; the exit-code test waits on a source for the table, which 1.4.20's help and schema do not state (research R5); the framing test lands with T011. `protocol.rs` exists and holds the parsers T014a and T023a built. As written: Failing unit tests in a new `crates/agent-runtime/src/muse/protocol.rs`: `a_line_is_one_json_rpc_message_and_a_split_read_is_reassembled`; `allow_picks_the_approved_once_choice_and_never_a_session_or_policy_choice`; `deny_picks_the_denied_choice_and_echoes_the_requirement_id`; `a_request_with_no_denied_choice_has_no_answer_and_says_muse_offered_no_refusal`; `feedback_is_sent_only_when_the_choice_accepts_it`; `the_exit_code_names_muses_table_and_anything_else_is_a_crash` (0 drain, 1 unhandled, 2 usage, 3 configuration, 4 session lease held elsewhere, 5 SDK surface); `only_prompt_unmatched_is_a_mode_tervin_starts_and_the_others_are_refused_with_the_sentence`.
- [ ] T006 Implement `crates/agent-runtime/src/muse/protocol.rs`: the request and notification types for the stable methods this adapter calls, the choice selection, the exit-code table and the mode check, pure. T005 passes.
- [ ] T007 [P] Failing unit tests in a new `crates/agent-runtime/src/muse/normalize.rs`: `an_agent_message_delta_is_agent_message`; `a_completed_turn_is_thread_state_idle`; `a_tool_call_item_is_requested_output_and_completed`; `a_patch_summary_is_one_patch_applied_per_file`; `a_failure_kind_is_a_tool_completed_error`; `a_user_shell_item_is_a_command_sequence_credited_to_the_human`; `a_subagent_item_is_subagent_progress_and_its_usage_is_never_folded_into_the_threads_cost`; `an_unmapped_kind_method_or_notification_is_runtime_unclassified_with_raw`; `token_usage_fills_output_and_cache_fields_and_leaves_input_absent`; `total_cost_is_absent_while_partial`; `context_window_is_set_only_when_window_tokens_is_present`.
- [ ] T008 Implement `crates/agent-runtime/src/muse/normalize.rs`. A field MSP omits stays `None`. T007 passes.
- [ ] T009 **Moved**: lands in T032's commit, with its first emitter, so ARCHITECTURE's event count never names an event nothing emits. 027 T025's follow-up may pull it forward if Codex's questions emit first. As written: Failing test then implementation in `crates/tervin-core/src/events.rs`: `question_asked_and_answered_round_trip_with_their_wire_names`; add `EventPayload::QuestionAsked { question_id, header, question, options, selection }` and `QuestionAnswered { question_id, answers }` with `kind()` arms; the event list and its count in `docs/ARCHITECTURE.md` in the same commit (read back by `ui/src/lib/docs.cratemap.test.ts`'s `COUNTS_THE_VOCABULARY`); the TypeScript event type in `ui/src/lib/api.ts`.

**Checkpoint**: the wire is typed and normalised; nothing spawns `muse`.

---

## Phase 3: User Story 1 - Start a Muse Thread from Tervin (Priority: P1) MVP

- [ ] T010 [US1] Failing tests in `crates/agent-runtime/tests/muse_echo.rs`: `an_echo_turn_streams_an_agent_message_and_ends_idle`; `the_child_is_serve_in_the_worktree_with_auto_update_off_and_home_kept`; `the_spawn_never_passes_a_disable_listen_or_no_session_log_flag`; `initialize_names_tervin_and_offers_user_input_dialogs`; `session_start_carries_prompt_unmatched_and_an_explicit_profile`; `an_absent_muse_returns_early_with_the_located_reason`.
- [ ] T011 [US1] Implement `MuseRuntime` and `MuseSession` in a new `crates/agent-runtime/src/muse/mod.rs`: runtime id `muse`, display name "Muse Code", `Tier::Structured`; spawn `<absolute path> serve` with cwd the worktree and `LaunchConfig.env` plus `MUSE_NO_AUTO_UPDATE=1`; `initialize`, `initialized`, `session/start` with a UUIDv7 `commandId`, the profile id T002 recorded, `modelId` when chosen and `config.mcpServers`; `turn/start`; a prompt while busy is sent with `ifBusy: queue`; `sandboxAvailability` and `sandboxUnavailableReason` kept verbatim in diagnostics for spec 008 T028. `pub mod muse` in `crates/agent-runtime/src/lib.rs`; the three modules named in `docs/ARCHITECTURE.md` "## The shape" in the same commit (bound by `docs.cratemap.test.ts`). T010 passes.
- [x] T012a [US1] Split from T012, needs no review: FR-004's declarations in `muse::capabilities()`, nothing `Supported`, `plan_mode` and `remote_execution` `Unsupported` with the spec's sentences, `concurrent_turns` "queued for the next turn", `cost_reporting` saying this install's catalogue has no prices (research R6), the bridge's note naming Muse's own rules and judge. Test: `nothing_muse_declares_is_supported_before_it_is_observed_and_every_gap_says_why`.
- [ ] T012 [REVIEW] [US1] Register `MuseRuntime` in `RuntimeRegistry::new` (`crates/agent-runtime/src/registry.rs`) with the arbiter, in the Claude and Codex shape; add `("muse", "the Muse Code adapter")` to `FAMILIES` in `crates/tervin-app/tests/capability_surface.rs` and `muse: "Muse Code"` to `AGENT_NAMES` in `ui/src/surfaces/ledger/useLedger.ts`. Declare FR-004's capabilities: `plan_mode` and `remote_execution` `Unsupported` with the spec's two sentences; `concurrent_turns` `Partial` "queued for the next turn"; every other field `Partial` with the observation that upgrades it. `every_capability_a_runtime_declares_absent_says_why` and `the_capability_walk_covers_every_adapter_the_app_registers` pass with `muse` in the walk (SC-003).
- [x] T013 [US1] `muse::discover()` in `crates/agent-runtime/src/muse/mod.rs`, a free function until T011 gives it a runtime: `crate::path::locate`, then `--version` on the resolved path with `MUSE_NO_AUTO_UPDATE=1`. Tests, as built: `the_version_is_read_from_the_real_line_and_its_build_kept` and `a_line_that_is_not_muse_codes_names_no_version` (recorded bytes); `the_version_probe_turns_the_launchers_update_check_off`; `the_discovery_note_carries_the_version_text_verbatim` (the real binary, early return when absent; on 2026-11-16 it ran through cmux's wrapper); `not_installed_is_said_only_by_the_shared_resolution`; `a_binary_whose_version_does_not_begin_muse_code_is_not_taken_for_muse`. The last one is the part of plan Q4 that needs no decision; the wrapper half is T040's.
- [x] T014a [US1] Split from T014: `protocol::InitializeResult` and `schema_drift()`, `TESTED_FINGERPRINT` being T001's. Tests: `the_recorded_initialize_answer_parses_and_is_the_tested_schema` (recorded bytes, including a missing sandbox reason staying missing) and `a_different_fingerprint_continues_and_says_installed_differs_from_tested`.
- [ ] T014 [US1] **Re-scoped** to its second half, which moves to T019: while nothing is `Supported`, "every capability not observed on the installed fingerprint is `Partial`" holds trivially; the test means something once the bridge can rise, so it lands there as `a_drifted_schema_keeps_the_bridge_partial_after_resolved_by_user`.

---

## Phase 4: User Story 2 - Muse approvals answered by Tervin Rules (Priority: P1)

- [ ] T015 [REVIEW] [US2] Failing tests in `crates/agent-runtime/tests/muse_session.rs` (after T004): `a_denied_shell_stage_never_runs_and_muse_is_told_why` (the peer receives `{}` first, then `approval/decide` with the `denied` choice and the echoed `requirementId`; no `side-effect` file; `permission.denied` carries `DecisionAuthority::Tervin`); `an_allowed_stage_is_answered_approved_once_and_never_for_the_session`; `a_non_terminal_answer_makes_the_next_request_for_the_same_approval_a_new_row`; `a_policy_or_judge_resolution_reads_allowed_by_muse_not_by_tervin`; `a_stale_requirement_id_and_an_unknown_approval_id_are_recorded_and_not_retried_as_an_allow` (-32053, -32050); `every_subject_kind_reaches_the_arbiter_under_its_own_name_and_none_is_auto_approved`; `a_protected_write_offers_only_allow_once_or_reject`; `quitting_with_a_request_pending_decides_nothing_and_says_it_is_parked`.
- [ ] T016 [REVIEW] [US2] Implement the approval path in `crates/agent-runtime/src/muse/mod.rs`: `ArbiterRequest` with `runtime_id: "muse"`, `tool_name` from `subject.kind`, `input` carrying `command`, every `stages[].argv`, `path`, `access` and `suggestedPrefix.label` as text, `wait: None`, `answering` per T038's answer (default `HumanOnce`); no Tervin rule is ever written from a `rulePreview`. T015 passes.
- [ ] T017 [REVIEW] [US2] Failing tests then implementation in `crates/tervin-app/src/state.rs`'s tests: `a_muse_file_access_write_is_classified_as_a_file_write`; `a_muse_network_request_is_classified_as_a_network_request`; `a_muse_shell_stage_is_classified_from_its_command`; `an_unrecognised_muse_kind_is_a_tool_call_under_its_own_name`. Extend the `ActionKind` match beside `SHELL_TOOLS`.
- [ ] T018 [REVIEW] [US2] Failing test then implementation in `crates/agent-runtime/src/profile.rs`: `a_profile_or_tervin_file_naming_allow_all_on_request_or_deny_unmatched_is_refused_with_the_sentence` ("Muse <mode> would let stages run without asking Tervin").
- [ ] T019 [US2] Failing test then implementation: `the_bridge_is_partial_until_muse_reports_resolved_by_user_after_tervins_decide` in `muse_session.rs`; `native_permission_bridge` rises per session, as `claude/mod.rs` does for its hook.
- [ ] T020 [US2] Behind `TERVIN_LIVE_MUSE=1`, in `muse_session.rs`: `the_real_host_asks_and_a_denied_command_leaves_no_file`, in a temporary workspace with no saved rules, on the profile T002 recorded (SC-002). Returns early with the reason when the variable is unset or `muse` is absent.
- [ ] T021 [US2] [UI: after 048 phase 3] Failing tests in `ui/src/components/approvals.dom.test.tsx`: `a_muse_request_shows_its_stages_and_suggested_prefix_as_text`; `a_pending_muse_request_says_waiting_since_its_arrival_and_never_counts_down`; `a_muse_request_has_the_open_deadline_kind_and_no_deadline_flag`. Implement in `ui/src/design/tervin/ApprovalCard.tsx` as 048 T048 builds it and in the Agents waiting card (048 T063).

---

## Phase 5: User Story 3 - Models, efforts, cost and resume (Priority: P2)

- [ ] T022 [US3] Failing tests in `muse_echo.rs`: `launch_options_equal_model_list_by_model_id_with_efforts_from_variants`; `unknown_variants_leave_efforts_empty`; `the_group_is_labelled_with_the_source_when_it_is_not_the_provider_catalog`; `the_reported_model_is_the_one_session_model_changed_named`; `the_first_turn_carries_the_requested_effort_and_the_panel_shows_the_reported_one` (SC-004).
- [x] T023a [US3] Split from T022 and T023, the parser half: `protocol::ModelList` with `launch_choices()`, `default_model()` and `source_note()`. Tests: `the_recorded_catalogue_is_one_choice_per_row_with_no_efforts_where_variants_are_unknown` (recorded bytes: five rows, `providerCatalog`, every `variants` `"unknown"`, every `cost` `null`); `named_efforts_are_offered_and_a_cost_is_carried_verbatim` (the schema's shapes, not observed on 1.4.20, and the test says so); `an_empty_or_unusual_catalogue_says_where_it_came_from`.
- [ ] T023 [REVIEW] [US3] **Re-scoped** to the spawn: research R6 shows `model/list` answers with no session, so discovery sends `initialize` and `model/list` to `muse serve --provider echo` and nothing else, with a budget like Codex's 1500 ms catalogue read. Review item (i). `LaunchOptions` has no preselected row and no group label, so `isDefault` and the source note reach the modal through 048 T067 (T026). As written: Implement in `crates/agent-runtime/src/muse/mod.rs`: `discover` reads `model/list` through a short-lived `--provider echo` session and `launch_options` is rebuilt per launch; `LaunchChoice { value: modelId, label: displayLabel, note: cost strings verbatim, efforts: variants }`; `isDefault` preselects; `session/setReasoningEffort` and `session/reasoningEffortChanged`. T022 passes.
- [ ] T024 [US3] Behind `TERVIN_LIVE_MUSE=1`: `whether_input_tokens_includes_cached_tokens_is_recorded_from_one_real_turn` in `muse_session.rs`; map `input_tokens` in `normalize.rs` only on the observed answer, recorded in `research.md`, and keep it absent with the capability note until then.
- [ ] T025 [US3] Failing tests then implementation of `resume` in `muse_session.rs` and `mod.rs`: `resume_sends_session_resume_with_history_auto`; `a_pending_request_is_reissued_on_resume_and_reaches_the_sheet`; `a_crashed_or_incomplete_last_turn_is_drawn_as_its_ending_and_never_as_completed`.
- [ ] T026 [US3] [UI: after 048 phase 4] Failing tests in `ui/src/components/launchmodal.dom.test.tsx`: `muse_models_are_their_own_group_named_muse_code`; `the_runtime_line_says_runs_on_muse_code_version_at_path`; `an_empty_catalogue_says_muse_reported_no_models_and_launch_stays_enabled`. Implement in `ui/src/components/LaunchModal.tsx` as 048 T067 rebuilds it.

---

## Phase 6: User Story 4 - What Muse loaded, per Thread (Priority: P3)

- [ ] T027 [US4] Failing tests in `muse_echo.rs`: `slash_commands_equal_the_skill_selectors`; `hook_runs_grow_by_one_per_hook_run_item_with_its_status`; `settings_without_a_live_thread_calls_no_session_query`.
- [ ] T028 [US4] Implement `skill/list`, `plugin/list` and `hook/list` after `session/start`, filling `SessionMetadata.slash_commands` and `hook_runs`. T027 passes.
- [ ] T029 [REVIEW] [US4] Failing tests in a new `crates/tervin-app/tests/muse_trust.rs` (after T004): `trust_workspace_is_passed_only_after_consent_to_these_bytes`; `a_changed_byte_withdraws_trust_as_stale`; `the_tervin_consent_does_not_grant_muse_trust`; `a_declined_trust_launches_without_the_flag_and_says_untrusted`.
- [ ] T030 [REVIEW] [US4] Implement the digest over `.agents/`, `.muse/hooks.json` and `AGENTS.md` the way `block_engine::workspace_dir::discover` digests `.tervin/`; record it under its own `kv` key beside `consent_key` in `crates/tervin-app/src/state.rs`; `muse_workspace_trust` in `crates/tervin-app/src/commands.rs`, registered in `lib.rs`, with its caller in `ui/src/lib/api.ts`. Commits with T031. T029 passes.
- [ ] T031 [US4] [UI: after 048 phase 7] Failing tests then implementation in `ui/src/components/ThreadPanel.tsx` as 048 T097 redraws it: `an_untrusted_muse_thread_says_project_skills_rules_and_hooks_not_loaded`; `the_trust_sheet_lists_every_file_and_its_digest_before_consent`; `a_schema_drift_line_names_installed_and_tested`.

---

## Phase 7: Questions

- [ ] T032 [REVIEW] Failing tests in `muse_session.rs` (after T004): `a_user_input_request_is_question_asked_with_its_options`; `an_auto_resolving_question_is_engaged_when_it_is_delivered_to_an_open_window`; `an_answer_is_sent_as_user_input_answer_and_recorded_as_question_answered`; `a_runtime_without_questions_refuses_an_answer_and_says_so`.
- [ ] T033 [REVIEW] Implement `AgentSession::answer_question` in `crates/agent-runtime/src/runtime.rs` (default: refused, "this runtime asks no questions"), the Muse override, and `thread_answer_question` in `crates/tervin-app/src/commands.rs` and `lib.rs` with its caller in `ui/src/lib/api.ts`. Commits with T034. Unblocks 027 T025's follow-up and 032 T037. T032 passes.
- [ ] T034 [UI: after 048 phase 4] The option buttons on 048 T064's question card in `ui/src/surfaces/agents/`, answering through `thread_answer_question`; test in `ui/src/surfaces/agents/agents.dom.test.tsx`: `a_muse_question_offers_its_options_and_a_press_answers_it`.

---

## Phase 8: Documents

- [ ] T035 `docs/AGENTS.md`: "## Muse Code" after "## Codex, and what it cannot do" (`:27`); the permission sentences in "## Reading the permission status" (`:457`) answered for Muse; "### How long an agent waits for you" (`:514`) gains that Muse waits for as long as you take and keeps a request across a restart. Every test name cited must exist (`ui/src/lib/docs.evidence.test.ts`).
- [ ] T036 `docs/ARCHITECTURE.md`: Muse beside Codex in the registration paragraph, the parked-request rule, and the trust digest beside `.tervin/`'s.

---

## Phase 9: Owner questions

- [ ] T037 [BLOCKED: owner] At quit with a Muse approval pending: leave it parked in the durable session, or send the denied choice before EOF? Default: parked (spec US2.6).
- [ ] T038 [BLOCKED: owner] Does a Muse request carry `Answering::HumanOnce` or `Policy`? Default: `HumanOnce`, as Codex, because Tervin's answer is Muse's decision for every stage its own rules did not pass.
- [ ] T039 [BLOCKED: owner] The Muse model group, the deadline sentence and the question card are not drawn by 048's pack. Default: composed from 048's components and listed in 048's `seen.md`.
- [ ] T040 [BLOCKED: owner] A `muse` the login shell resolves that is another product's wrapper (one ships with cmux and installs its own hooks). Default: accept it, show the resolved path and the full `--version` text on the runtime line, and register nothing as Muse Code when `--version` does not begin "Muse Code" (T013). **Re-plan**: the `--version` half is built, and it does not see cmux's wrapper, which passes `--version` through (research R1); only a rule about the path can. The choice left is accept the wrapper or refuse that path.
- [ ] T044 [REVIEW] [BLOCKED: owner, plan Q5] `muse acp` as a second known ACP agent, `muse-acp`, "Muse Code (ACP)", args `["acp"]`: after T002 has observed an ACP session asking through `session/request_permission`; `AcpAgentSpec` gains the environment so `MUSE_NO_AUTO_UPDATE=1` reaches its spawns and its `--version`; Muse's all-allowing ACP mode is withheld as `names_a_bypass` withholds a bypass, by test; `FAMILIES` and `AGENT_NAMES` gain the row; `CONCURRENT_PROBES` and its comment are re-counted. Default: after the MSP adapter's US2, not instead of it.
- [ ] T045 [BLOCKED: owner, plan Q6] The approval judge is on by default and `serve` has no flag for it. Default: Tervin does not turn it off (the key is unread, and `-c` refuses an unknown one); T002 records whether a judge decision precedes `approval/request`, and US2.4 draws the judge's resolution as Muse's.

---

## Phase 10: Gates

- [ ] T041 `cargo fmt`, `cargo clippy --workspace --all-targets`, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files.
- [ ] T042 `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record totals and the consistency tests bound (`docs.cratemap.test.ts` for T009 and T011, `ipc.registered.test.ts` for T030 and T033, `capability_surface.rs` for T012) (SC-005).
- [ ] T043 Real window, after 048 phase 4: launch a Muse Thread on a model from the modal, deny a shell stage on the approval card and see no file, quit with a request pending and see it re-issued on relaunch. Under `TERVIN_LIVE_MUSE=1` only. Write what was and was not seen.

---

## Dependencies and execution order

- Re-plan, 2026-11-16: T001, T012a, T013, T014a and T023a are done. T009 goes with T032. T044 after T002, T004 and the owner's Q5; T045 after T002. T014's remaining half goes with T019.
- T001 before T006 (wire types) and T014 (tested fingerprint); T002 before T011's profile id and T020.
- T003 first among tests. T005 before T006, T007 before T008. T004 before every `[REVIEW]` task.
- US1: T010, T011 after T006 and T008; T012 after T011 and T004; T013, T014 after T011.
- US2: T015 to T018 after T004 and T012; T019 after T016; T021 after 048 phase 3.
- US3: T022, T023 after T011; T024 after T002; T026 after 048 phase 4.
- US4: T027, T028 after T011; T029, T030 after T004; T031 after 048 phase 7.
- Questions: T032, T033 after T009 and T004; T034 after T033 and 048 T064.
- Waiting on this spec, owned elsewhere: 008 T028, 009 T017, 012 T024, 027 T025's follow-up, 029 T053 to T055, 030 T013 and T014, 032 T037, 033 T046, 048 T064.

## Parallel opportunities

- T005 beside T007 beside T009 (three files).
- T017 (`tervin-app`) beside T016 (`agent-runtime`) once T004 is recorded.
- T027 beside the US2 tasks.

## Implementation strategy

1. Re-read the host (T001, T002), then the pure modules (T005 to T009).
2. MVP: T010 to T014. A Muse Thread runs and its capabilities say what is unproven.
3. Review (T004), then the gate (T015 to T020): the change that puts Muse under Rules.
4. Models, cost and resume (T022 to T025), then what Muse loaded and trust (T027 to T030).
5. Questions (T032, T033), the interface with 048's phases, documents, gates.
