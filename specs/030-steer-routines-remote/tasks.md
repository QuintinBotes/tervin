# Tasks: Steer, routines and remote answering

**Input**: `specs/030-steer-routines-remote/` (plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md)

**Tests**: required by the constitution (Principle II). Each test task precedes the implementation it proves and is named as a claim.

**Blockers**: a task marked "Blocked by" must not start until the named spec has landed in the tree. US1's core and US3's deny-only socket ship on today's tree.

**Line numbers**: read on 2026-11-04 and 2026-11-05 while other features were being edited in the same working tree (`runtime.rs`, `api.ts`, `strings.ts`, `local/mod.rs`, `codex/runtime.rs` moved during planning). Every line is given beside a symbol name; locate by the name.

## Format: `- [ ] T### [P?] [US#?] Description with file path`

---

## Phase 1: Setup

- [ ] T001 Run the baseline on the branch before any edit: `pnpm exec vitest run --maxWorkers=4`, `cargo test --workspace --no-fail-fast`, `pnpm lint`, `pnpm typecheck`, and the NUL-byte sweep from `CLAUDE.md` under `bash`; note pre-existing failures in the PR description, not in tracked files

## Phase 2: Foundational

No shared prerequisite: each story's first task is its own. (The feature adds no crate, dependency or configuration.)

---

## Phase 3: User Story 1 - Steer a running turn only where the host takes it (P1)

**Goal**: `Capabilities.steer` declared by every adapter; one host dispatch; three composer sentences.
**Independent test**: quickstart.md "US1". Muse and Codex rows wait for 003 and 027.

- [ ] T002 [P] [US1] Add tests `a_baseline_capability_set_claims_nothing_about_steering` (`unknown()` gives `CapabilityLevel::Unknown` for `steer`) and `an_unmanaged_command_says_how_to_redirect_a_running_turn` (`generic_terminal()` gives `Unsupported` with a reason containing "interrupt") in the tests module of `crates/tervin-core/src/capability.rs`
- [ ] T003 [P] [US1] Add `no_runtime_in_the_tree_claims_it_can_steer_and_each_says_how_to_redirect` to `crates/tervin-app/tests/capability_surface.rs`, walking `declared_capability_sets()` (`:631`) and asserting `steer` is `Unsupported` with a non-blank reason for ACP, Claude Code, Codex and the local endpoint
- [ ] T004 [US1] In one commit (Constitution VII; bound by `the_capability_panel_lists_every_field_the_type_declares` and `docs.changelog.test.ts`): add `pub steer: CapabilityLevel` with a why-comment to `Capabilities` in `crates/tervin-core/src/capability.rs`, set it in `unknown()` (`Unknown`), `generic_terminal()` (`Unsupported`, "interrupt and send to redirect it") and `entries()` as `("Steer a running turn", &self.steer)`; declare it `Unsupported` in `crates/agent-runtime/src/claude/mod.rs` (US1's sentence: "a prompt sent during a turn joins the conversation at the runtime's next turn boundary and does not redirect the running turn; interrupt and send to redirect it"), `crates/agent-runtime/src/acp/mod.rs` (ACP v1 has no way to add to a running turn; interrupt it first, or Tervin holds the prompt until it ends), `crates/agent-runtime/src/codex/runtime.rs` (`codex exec` is one non-interactive turn) and `crates/agent-runtime/src/local/mod.rs` (the model is still answering; interrupt it first); add `steer: CapabilityLevel` to `interface Capabilities` in `ui/src/lib/api.ts` beside `concurrent_turns`; add `steer` to every full `Capabilities` literal in `ui/src/app.tasklaunch.dom.test.tsx`, `ui/src/components/threadpanel.reasoning.dom.test.tsx`, `ui/src/components/triggers.fired.dom.test.tsx`, `ui/src/shell/statusbar.dom.test.tsx`, `ui/src/surfaces/agents/agents.dom.test.tsx`, `ui/src/surfaces/settings/settings.bridge.dom.test.tsx`, `ui/src/surfaces/terminal/composer.continue.dom.test.tsx`, `ui/src/surfaces/terminal/composer.queue.dom.test.tsx`, `ui/src/surfaces/terminal/composer.turnactive.dom.test.tsx`, `ui/src/surfaces/terminal/usecomposer.test.ts`; add `steer: /\bsteer(?:s|ed|ing)?\b/i` to `CAPABILITY_IN_PROSE` in `ui/src/lib/docs.changelog.test.ts`
- [ ] T005 [P] [US1] Add `a_steer_to_an_acp_session_mid_turn_is_refused_in_the_adapters_words_and_the_peer_receives_nothing` to `crates/agent-runtime/tests/acp_session.rs` (python ACP peer over a real pipe; returns early without `python3`): call `steer` while a turn is held open, assert `RuntimeError::Protocol` carrying the ACP `steer` reason and that the peer logged no second `session/prompt`
- [ ] T006 [US1] Add `async fn steer(&self, content: String, attachments: Vec<Attachment>) -> Result<()>` to `AgentSession` in `crates/agent-runtime/src/runtime.rs` (`:654`) with a default returning `RuntimeError::Protocol` with `self.capabilities().steer`'s reason (FR-001); see `contracts/steer.md`
- [ ] T007 [US1] Create `crates/tervin-app/tests/steer_dispatch.rs` with `a_prompt_to_a_host_that_cannot_steer_is_sent_as_a_prompt_and_never_as_a_steer`: launch the ACP fixture with `agent_runtime::acp::AcpRuntime::custom` as `crates/tervin-app/tests/task_launch.rs:208` does, hold a turn open, call `tervin_app::commands::dispatch_prompt`, assert the error is ACP's `send_input` refusal ("interrupt it first", `acp/mod.rs:1144-1147`) and not the `steer` reason
- [ ] T008 [US1] Add `pub async fn dispatch_prompt(session: &dyn AgentSession, content: String, attachments: Vec<Attachment>) -> agent_runtime::Result<()>` to `crates/tervin-app/src/commands.rs`: `steer` when `session.turn_active()` and `capabilities().steer` is `Supported` or `Partial`, else `send_input`; `thread_send` (`:4816`) calls it. No IPC change (research R2)
- [ ] T009 [P] [US1] Add `the_placeholder_names_what_enter_does_and_never_offers_a_steer_that_queues` to `ui/src/surfaces/terminal/composer.turnactive.dom.test.tsx`: three Threads (steer `partial` with `turn_active` true; Claude-shaped `steer` `unsupported`, working, `turn_active` false; ACP-shaped `concurrent_turns` `unsupported` with `turn_active` true) draw three distinct placeholders, Enter calls `thread_send` in the first two and holds in the third, and no text containing "steer" is on screen in the second and third
- [ ] T010 [US1] Derive the sentence and Enter's action in one place in `ui/src/surfaces/terminal/useComposer.ts` (beside `holdsPrompt`, `:586`, and `placeholder`, `:948`) per `contracts/steer.md`, reading working state from `deckGroup(thread.state)` (`:555`); add `thread.composer.steer` ("Steer the running turn. Enter sends it into this turn.") and `thread.composer.queued` ("Queued by {runtime} for its next turn. Enter queues it.") to `ui/src/lib/strings.ts`
- [ ] T011 [P] [US1] Add live test `a_mid_turn_prompt_to_claude_is_read_after_the_turn_ends` to the tests module of `crates/agent-runtime/src/claude/mod.rs`, returning early unless `TERVIN_LIVE_CLAUDE` is set (as `crates/agent-runtime/src/claude/hooks.rs:987` does)
- [ ] T012 [US1] Document the steer capability and the three sentences in `docs/AGENTS.md` (the held-prompt section, `:389-404`) and record the slice in `docs/superpowers/TODO.md`
- [ ] T013 [US1] Blocked by 003. Add `a_steer_lands_in_the_running_turn_and_the_capability_rises_only_after_the_host_said_steered` to `crates/agent-runtime/tests/muse_session.rs` (003's fake MSP peer over a real pipe): `turn/steer` carries the text and `expectedTurnId`, `userMessage.steered` kept in `raw`, `steer` is `Partial` before and `Supported` after `disposition: steered`, and stays `Partial` after `started` or `queued`
- [ ] T014 [US1] Blocked by 003. Override `steer` in the Muse adapter (file created by 003; path unverified) to send `turn/steer` with the active turn id; declare `steer` `Partial` ("sent as `turn/steer`; unproven until a `disposition: steered` was observed in this session") and raise it per session
- [ ] T015 [US1] Blocked by 027 and Q6. Add `a_steer_against_a_finished_turn_is_refused_in_the_hosts_words_and_the_prompt_is_held` to `crates/agent-runtime/tests/codex_app_server.rs` (027's fixture): `activeTurnNotSteerable` returns the host's sentence and `steer` stays `Partial`
- [ ] T016 [US1] Blocked by 027 and Q6. Override `steer` in `crates/agent-runtime/src/codex/app_server.rs` (path from 027's spec; not in the tree) to send `turn/steer {threadId, input, expectedTurnId}`; `Partial` until an accepted result, then `Supported` for the session; `send_input` no longer sends `turn/steer`

**Checkpoint**: T002 to T012 make US1 shippable on today's tree.

---

## Phase 4: User Story 2 - A routine launches with fails-closed gates and a named owner (P1)

**Goal**: schedule (and later event) routines launch through `preview_launch` and `attempt_launch` as `Actor::Trigger { name }`, never answer a gate, record `missed`.
**Blocked by**: 012 FR-009 for every task; 016 E4 for T027 and T028; 015 for T029 and T030.

- [ ] T017 [US2] Write a plan and request an adversarial Codex review (Constitution IV) covering the board schema step (`automations` columns `config_json`, `owner_name`, `owner_email`, `last_fired_at`, `last_fire_sub`; `kind` CHECK gains `schedule`, `event`; table `routine_fires`), the `automation_delete` and `automation_fire_now` IPC commands, `automation_save`'s new kinds, `PreparedLaunch.actor`, and how the UI learns a Thread was launched by a routine; write it to `specs/030-steer-routines-remote/reviews/us2-routines.md`
- [ ] T018 [P] [US2] Add tests `a_fire_key_is_taken_once_and_a_second_fire_for_it_writes_nothing` and `a_board_written_at_the_previous_schema_keeps_every_automation_row` to the tests module of `crates/tervin-work/src/store.rs`, following `a_board_written_at_schema_four_keeps_its_roles_and_gets_the_project_scoped_key` (`:6099`)
- [ ] T019 [US2] Add the schema step to `crates/tervin-work/src/store.rs` at the next free `SCHEMA_VERSION` when it lands (5 today, `:53`; never a shared step), with `routine_fires(id TEXT PK, routine_id TEXT NOT NULL, fire_key TEXT NOT NULL, fired_at TEXT NOT NULL, outcome TEXT NOT NULL CHECK (outcome IN ('launched','refused','failed','missed')), reason TEXT, task_id TEXT, thread_id TEXT)` and store methods to take a fire key in one transaction, append rows, and read rows in a window (`data-model.md`)
- [ ] T020 [P] [US2] Create `crates/tervin-app/src/routines.rs` with only its tests module first: `a_schedule_is_due_once_on_a_listed_day_after_its_minute`, `two_ticks_in_one_minute_fire_a_schedule_once`, `a_day_not_listed_is_never_due`, `a_config_that_does_not_parse_never_fires_and_says_why`, `a_host_whose_gate_can_fail_open_is_refused_with_the_spec_that_lifts_it`
- [ ] T021 [P] [US2] Create `crates/tervin-app/tests/routines.rs` on `tervin_work::Store::open_in_memory()`, the ACP fixture peer and a temporary git repository: `a_schedule_fires_once_per_local_day_and_launches_at_most_the_guard_per_fire`, `a_fire_with_the_window_closed_is_recorded_missed_and_launches_nothing`, `every_launch_a_routine_makes_is_filed_as_the_routine_and_names_its_owner`, `a_gate_raised_by_a_routines_thread_is_parked_and_never_answered_by_the_routine` (no `permission.granted`, no audit `decided` row naming the routine), `a_routine_on_a_host_that_fails_open_is_refused_at_save_with_the_hosts_sentence`, `a_twelfth_ready_task_is_left_for_the_next_fire`, `a_task_whose_preview_is_unmet_is_refused_and_the_others_launch`, `an_unproven_binary_refuses_the_fire_with_its_own_sentence`
- [ ] T022 [US2] In `crates/tervin-app/src/work.rs` add a private `actor` field to `PreparedLaunch` (`:3441`) set to `Actor::Human` by `preview_launch` (`:3503`), `pub fn by_routine(self, name: &str) -> Self` setting `Actor::Trigger { name }`, write `prepared.actor` at `:3831`, and move `task_launch`'s body after `state.launches.take` (`:4052`) into `pub(crate) async fn launch_prepared(..)` used by both a press and a fire
- [ ] T023 [US2] Implement `crates/tervin-app/src/routines.rs`: `ScheduleConfig` parse (`at` "HH:MM" 00:00 to 23:59, `days` a non-empty subset of the seven without duplicates, `action` exactly `launch_ready_for_agent`, `isolation` exactly `worktree`), the refusal table (research R6: accept only `native_permission_bridge: Supported`; `claude-code` gets US2.5's sentence naming 029, `codex` names 027), `due()`, `fire()` (newest `ready_for_agent` Tasks first, at most `LOOP_GUARD_PER_MINUTE`, `preview_launch` then `attempt_launch` with `by_routine`), `missed` backfill, `last_fire_sub`, `ROUTINE_TICK` of 30 s with its reason; owner from `git_service::identity::identity`; add `pub mod routines;` to `crates/tervin-app/src/lib.rs`; name `routines.rs` in `docs/ARCHITECTURE.md` in the same commit (`every_module_added_since_the_first_release_is_named_in_the_document`)
- [ ] T024 [US2] Spawn the tick in `crates/tervin-app/src/lib.rs` setup; add `automation_delete` and `automation_fire_now` (a press: `Actor::Human`) to `generate_handler!` (`:1077`) with `invoke()` callers in `ui/src/lib/api.ts` (`ui/src/lib/ipc.registered.test.ts`); extend 012's `automation_save` (file set by 012; unverified) to accept and validate `schedule` and refuse failing-open hosts
- [ ] T025 [P] [US2] Add `a_request_a_routines_thread_raised_reads_waiting_since_and_names_nobody_present` to `ui/src/lib/deadline.test.ts`
- [ ] T026 [US2] Add the unattended branch to `deadlineKind` in `ui/src/lib/deadline.ts` (`:41`) and `threads.deadline.unattended` ("waiting since {time}, nobody was present") to `ui/src/lib/strings.ts`; attended words unchanged
- [ ] T027 [P] [US2] Blocked by 016 E4. Create `ui/src/surfaces/settings/settings.routines.dom.test.tsx`: one row per routine with tag, sentence, owner and last-fire sub, `on`/`off` pill, a tripped guard in the sub, the empty sentence "No routine. Add trigger composes a launch, same as a Task.", and "Add trigger" opening the New routine sheet
- [ ] T028 [US2] Blocked by 016 E4. Draw the rows and the New routine sheet (design gap, ruling 4; Q4) in 016 E4's panel under `ui/src/surfaces/settings/` (file set by 016; unverified) with strings in `ui/src/lib/strings.ts`
- [ ] T029 [P] [US2] Blocked by 015. Add `a_failing_check_from_the_poll_files_one_task_and_a_repeat_poll_files_none` to `crates/tervin-app/tests/routines.rs` (Task "Fix: <check name>", body first line `From check <id>`, `fire_key` `check:<id>`)
- [ ] T030 [US2] Blocked by 015. Implement `EventConfig` evaluation on each 015 poll result in `crates/tervin-app/src/routines.rs` via `create_task` (`work.rs:2705`) then `fire`; tag per Q1's answer; no listener (SC-004)
- [ ] T031 [US2] Document routines (window must be open, missed, owner, no gate answered, nothing merged) in `docs/AGENTS.md` and record the slice in `docs/superpowers/TODO.md`

---

## Phase 5: User Story 3 - Answer a held request from a channel the user attached (P2)

**Goal**: `tervin ctl list-approvals` and `answer` (deny-only by default), an actor through `resolve_request`, the relay's absence stated, "Answerable from" on the sheet.
**Independent test**: quickstart.md "US3". Ships on today's tree after T032's review.

- [ ] T032 [US3] Write a plan and request an adversarial Codex review (Constitution IV: approvals and audit path) covering `resolve_request`'s new `actor` parameter, the two ctl verbs and their refusal order (`contracts/ctl-approvals.md`), `CtlDeps`'s `resolve` closure and resolved-event emitter, `ApprovalResolved.via`, and `LaunchProfile.channel_relay`; write it to `specs/030-steer-routines-remote/reviews/us3-approvals-path.md`
- [ ] T033 [US3] Add `a_decision_records_the_actor_that_took_it_in_both_audit_rows` to `crates/tervin-app/tests/approval_decision_path.rs`: approve and deny with actor `ActionContext::external("telegram-bridge", cwd).actor` and assert the `decided` rows carry `external tool “telegram-bridge”` (typographic quotes)
- [ ] T034 [US3] Add `actor: &str` to `resolve_request` in `crates/tervin-app/src/commands.rs` (`:2888`) written into both `append_audit` rows (`:2918`, `:2938`); pass `"user"` from `rules_resolve` (`:2861`), the notification answer (`:3153`), `crates/tervin-app/src/macos.rs:1208`, and every call in `crates/tervin-app/tests/approval_decision_path.rs` and `crates/tervin-app/tests/menu_bar_extra.rs`
- [ ] T035 [P] [US3] Add unit tests to the tests module of `crates/tervin-app/src/ctl.rs` for a pure `answer_refusal`: `a_grant_is_refused_while_the_owner_has_not_permitted_socket_grants`, and with grants permitted `a_grant_on_a_changed_text_is_refused`, `a_grant_tervin_cannot_intercept_is_refused`, `a_grant_at_high_or_critical_is_refused_whatever_the_touch_id_setting`, `a_denial_is_never_refused_for_its_digest`
- [ ] T036 [P] [US3] Add to `crates/tervin-app/tests/external_control.rs` against the real socket and an ACP fixture request: `a_denial_over_the_socket_stops_the_command_and_the_audit_names_the_tool`, `an_allow_with_a_stale_digest_is_refused_and_nothing_runs`, `an_allow_from_the_socket_is_refused_until_the_owner_permits_socket_grants`, `an_allow_on_a_high_risk_request_is_refused_because_the_sensor_cannot_be_pressed_from_a_socket`, `a_request_tervin_cannot_intercept_takes_no_allow`, `list_approvals_serves_the_sheets_text_and_no_scrollback_file_or_environment`, `an_answer_to_a_request_already_answered_writes_nothing`; update its `CtlDeps::for_state` calls (`:91`, `:102`, `:1239`) for the new emitter parameter
- [ ] T037 [P] [US3] Add probe arms for `list-approvals` (no argument: not running, exit 3) and `answer` (missing request id: usage, exit 2) to the `cli::CTL.verbs` loop in `crates/tervin-app/tests/man_and_completions.rs` (`:145`)
- [ ] T038 [US3] Implement the verbs: constants and `CTL` table rows in `crates/tervin-app/src/cli.rs` (beside `VERB_LIST_RUNS`, `:59`; `CTL` at `:203`); `Request` variants, `handle` arms, `answer_refusal`, `CtlDeps.resolve` and the emitter in `CtlDeps::for_state` (`:249`), and the client in `run_subcommand` in `crates/tervin-app/src/ctl.rs`; the approval row projection in `crates/tervin-app/src/disclosure.rs`; production wiring in `crates/tervin-app/src/lib.rs` emitting `APPROVAL_RESOLVED_EVENT` with `via`; update the verb counts in `ctl.rs`'s module header and `cli.rs`'s read-verb comment, the CLI surface and ctl paragraphs of `docs/ARCHITECTURE.md` (`:1921-1923`, `:1943`) and the ctl section of `docs/AGENTS.md` (`:688`, `:724`) in the same commit
- [ ] T039 [P] [US3] Add `the_sheet_names_every_route_that_can_answer_it` to `ui/src/components/approvals.dom.test.tsx` ("this window" with external control off; "this window, and `tervin ctl answer` (external control is on)" with it on) and `a_refusal_taken_over_the_socket_is_announced_naming_the_tool` to `ui/src/app.bannerapproval.dom.test.tsx`
- [ ] T040 [US3] Draw "Answerable from" in `ui/src/components/ApprovalSheet.tsx` from `api.ctlStatus` (`ui/src/lib/api.ts:4976`); add `via: string | null` to `ApprovalResolved` (`api.ts:2156`); compose "Refused via {tool}. Recorded in the audit." in the listener at `ui/src/App.tsx:726`; strings in `ui/src/lib/strings.ts`
- [ ] T041 [P] [US3] Add `a_claude_whose_help_lists_no_channels_offers_no_relay_and_says_why` and `a_claude_whose_help_lists_channels_offers_the_relay_as_observed` to the tests module of `crates/agent-runtime/src/claude/mod.rs`, pointing a `ClaudeCodeRuntime` literal (as `:1656-1660`) at a temporary script that prints a help text; and `a_claude_profile_without_channels_draws_the_reason_and_no_switch` to `ui/src/components/launchmodal.dom.test.tsx`
- [ ] T042 [US3] Add `channel_relay: CapabilityLevel` (serde default `Unsupported`) to `LaunchOptions` in `crates/agent-runtime/src/runtime.rs` (`:581`); read `claude --help` once in Claude's `discover` (`claude/mod.rs:622`) and set it in `launch_options()` (`:677`); copy it onto `LaunchProfile` in `crates/tervin-app/src/work.rs` (`:3387`); draw the reason row and no switch in `ui/src/components/LaunchModal.tsx`; mirror the field in `ui/src/lib/api.ts`. `--remote-control` is never passed
- [ ] T043 [US3] Blocked until a `claude` whose `--help` lists `--channels` is observed. Add the per-session switch (off at every open, never stored) to `ui/src/components/LaunchModal.tsx`, a `LaunchDraft` field (`work.rs:3375`; IPC review), `--channels <name>` in `build_args` (`claude/mod.rs:353`), the third "Answerable from" sentence, and the `observed` sentence for an answer the relay resolved
- [ ] T044 [US3] Blocked by 016 decision 3. Write a plan and request an adversarial Codex review for `decided_via: Option<String>` in the sealed `Run` (`crates/block-engine/src/run.rs`), then add it in the same seal change as `decided_by`, written as `socket:<tool>` or `channel:<name>`
- [ ] T045 [US3] Record the slice and decision 3's default in `docs/superpowers/TODO.md`

---

## Phase 6: User Story 4 - Insights counts routine outcomes (P2)

**Blocked by**: 011 FR-001 and FR-005, and US2.

- [ ] T046 [P] [US4] Add `routine_outcomes_counts_fired_launched_held_refused_failed_missed` to `crates/tervin-app/tests/insights_series.rs` (011's): two fires, four launches, one parked request gives "fired 2, launched 4, held 1, refused 0, failed 0, missed 0"
- [ ] T047 [P] [US4] Add `the_routine_outcomes_section_draws_counts_and_no_bar` and its empty sentence "No routine has fired in this window." to `ui/src/surfaces/insights/insights.dom.test.tsx` (011's)
- [ ] T048 [US4] Add `routine_outcomes` to 011's `insights_series` (file set by 011; unverified) from `routine_fires`, `RulesEngine::pending_requests()` (`crates/rules-engine/src/policy.rs:672`) for `held`, and `thread.failed` for `failed`; counts only, no total
- [ ] T049 [US4] Draw the "Routine outcomes" section (design gap, Q4) with 011's `Section` and `Row` under `ui/src/surfaces/insights/`, strings in `ui/src/lib/strings.ts`; record in `docs/superpowers/TODO.md`

---

## Phase 7: Polish

- [ ] T050 Run `pnpm exec vitest run --maxWorkers=4`, `cargo test --workspace --no-fail-fast`, `pnpm lint`, `pnpm typecheck`, `cargo fmt --check`, `cargo clippy --workspace`, the NUL-byte sweep; confirm `crates/tervin-app/tests/nothing_leaves_this_machine.rs` is unchanged (SC-004) and `grep -rni steer ui/src` finds no control on an `unsupported` Thread (SC-001)

---

## Dependencies

- US1 core: T002, T003 before T004; T005 before T006; T007 before T008 (needs T004, T006); T009 before T010 (needs T004). T013 to T016 wait for 003 and 027.
- US2: everything waits for 012 FR-009; T017 first; T018 before T019; T020 and T021 before T022 and T023; T024 after T023; T027 and T028 wait for 016 E4; T029 and T030 for 015.
- US3: T032 first; T033 before T034; T035 to T037 before T038 (T038 needs T034); T039 before T040; T041 before T042. T043 waits for an observed `--channels`; T044 for 016 decision 3. Independent of US1 and US2.
- US4: after US2 and 011.

## Parallel examples

- US1: T002, T003, T005 together (three files); then T009 and T011 beside T006 to T008.
- US3: T035, T036, T037 together after T034; T039 and T041 beside T038.

## Implementation strategy

MVP: Phase 3 T002 to T012 (US1 on the four adapters in the tree). Next: US3 T032 to T042 and T045 (deny-only socket). Then US2 and US4 as 012, 015, 016 and 011 land.
