# Tasks: Protocol currency (ACP v2, MCP 2026-07-28, the ACP registry)

**Input**: `specs/033-protocol-currency/` (plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md)

**Tests**: required by the constitution (Principle II). Every test task comes before the implementation it proves and is
named as a claim. ACP tests run the fake Python agent in `crates/agent-runtime/tests/acp_session.rs` (`FAKE_AGENT`, scenarios
`scenario_*` dispatched by `run` at `:283`) over a real pipe; MCP tests run the real `tervin` binary over its own stdin and stdout.

**Gated changes**: tasks titled "Write a plan and request an adversarial Codex review" must finish, with the review's
material findings resolved, before the tasks they name. The plan is written to `specs/033-protocol-currency/reviews/`.

**Done for every slice**: `pnpm exec vitest run --maxWorkers=4`, `cargo test --workspace --no-fail-fast`, `pnpm lint`,
`pnpm typecheck`, `cargo fmt`, `cargo clippy`, and `docs/superpowers/TODO.md` updated in the same commit (FR-014).

## Format: `- [ ] T### [P?] [US#?] Description`

[P] only where files are disjoint from every other open task in the same phase.

---

## Phase 1: Setup

None. No dependency, crate or configuration is added (research R9, R10).

---

## Phase 2: Foundational (blocks US1.3, US2, US3, US4)

- [X] T001 `RpcError {code, message, data}` replaces `String` on the pending channel and `Incoming::Error` gains `data`, with `UNSUPPORTED_PROTOCOL_VERSION = -32022` in `crates/agent-runtime/src/acp/protocol.rs` and `Conn::answer` split from `request_response` in `crates/agent-runtime/src/acp/mod.rs` (landed, uncommitted; covered by `protocol.rs`'s existing classify error test and T003 to T005)
- [X] T002 Add `ProtocolSeen` (fields, `family` values and rules exactly as `data-model.md` states: "`negotiated` ... Never defaulted", "`first_answer_at` ... Set once ... Never cleared") and `SessionMetadata.protocol: Option<ProtocolSeen>` with `#[serde(default, skip_serializing_if = "Option::is_none")]` in `crates/agent-runtime/src/runtime.rs`; export it from `crates/agent-runtime/src/lib.rs`; mirror both in `ui/src/lib/api.ts` (`SessionMetadata` at `:842`) (landed: `family` has only `acp`, and `agent_version` and `fingerprint` are left for specs 003 and 027, which fill them. Re-read 2026-11-16: `family` has `mcp` too, from T048, and specs 003 and 027 merged without adding either field, so nothing records Muse's fingerprint or Codex's version; T046 says so)
- [ ] T003 [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-16-033-review-brief-acp-v2-gate.txt`; the coordinating session runs it. The field and a launch's refusal of any other number are the plan's D1, and T034 is its first reader; the save's check is the record review's E4 (T043); the `api.ts` mirror waits for spec 048] Add `acp_protocol: Option<u32>` to `LaunchConfig` (`crates/agent-runtime/src/runtime.rs:255`, `None` in `LaunchConfig::new`) and to `AgentProfile` (`crates/agent-runtime/src/profile.rs:93`, `#[serde(default, skip_serializing_if = "Option::is_none")]`), fill every `AgentProfile` constructor the compiler names (including `crates/tervin-app/src/commands.rs:3653`, in `agents_add_acp`), copy it beside `extra_args` at `crates/tervin-app/src/commands.rs:4927` and `crates/tervin-app/src/work.rs:3985`, and mirror it in `ui/src/lib/api.ts` (`AgentProfile` at `:584`). Nothing reads it yet; the handshake still requests 1

**Checkpoint**: workspace builds; no behaviour changed.

---

## Phase 3: User Story 1 - A protocol Tervin does not implement never reaches the gate (P1)

**Goal**: a version Tervin did not ask for, or cannot read, ends the launch before `session/new`; a version it can read is
recorded as observed. **Independent test**: `cargo test -p agent-runtime --test acp_session -- protocol`.

### Tests

- [X] T004 [US1] `an_agent_that_answers_another_protocol_version_is_disconnected_before_a_session` in `crates/agent-runtime/tests/acp_session.rs` (fake agent env `FAKE_PROTOCOL=2`, `FAKE_RECEIVED` log asserts only `initialize` arrived). US1.1. Deviation from the spec's Independent Test: scenarios are env switches on `basic`, not named scenarios `answers_2_to_a_request_for_1` / `answers_1`
- [X] T005 [US1] `an_agent_that_names_no_protocol_version_is_disconnected_too` in `crates/agent-runtime/tests/acp_session.rs` (`FAKE_PROTOCOL=0`)
- [X] T006 [US1] `an_agent_that_speaks_only_a_newer_version_is_named_and_not_retried` in `crates/agent-runtime/tests/acp_session.rs` (`FAKE_REJECT_VERSION=2`, asserts no second `initialize`). US1.2
- [X] T007 [US1] `a_negotiated_version_is_recorded_as_the_session_reports_it` in `crates/agent-runtime/tests/acp_session.rs`: a v1 launch's `session_metadata().protocol` is `{family: acp, requested: "1", negotiated: "1"}` with `first_answer_at: None`; after one `ask_permission` round trip `first_answer_at` is set and a second request does not move it. US1.3 (landed, with `the_first_answered_request_is_kept_and_later_ones_do_not_move_it` beside it)
- [ ] T008 [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-16-033-review-brief-protocol-record.txt`; the coordinating session runs it. Moved to US3: the record and its merge rule are `reviews/us3-switch.md` E1, and whether `settings_set` refuses the prefix is E3] [P] [US1] `a_protocol_record_keeps_its_first_answer_across_later_sessions` and `a_protocol_record_is_written_only_from_an_observed_handshake` as unit tests against a real temporary `Store` in `crates/tervin-app/src/commands.rs`'s test module, for a helper `record_protocol_seen(store, runtime_id, &ProtocolSeen)` that merges with any existing `protocol.seen.<runtime_id>` value (moved to US3, which is the first reader of the stored record)
- [X] T009 [P] [US1] `ui/src/lib/protocol.test.ts`: `runtimeProtocolLine` reads "<display name> <version>, ACP v<negotiated>" for a recorded session, "ACP, not negotiated yet" before a handshake, and never prints a version absent from `protocol.negotiated` (landed as `ui/src/lib/protocol.test.ts` for `protocolLine`; the discovery row's "not negotiated yet" sentence is US3's)

### Implementation

- [X] T010 [US1] Handshake refusal in `AcpRuntime::start` (`crates/agent-runtime/src/acp/mod.rs`, after `dispatch_request(agent_method::INITIALIZE, ...)`): any answer but `protocolVersion: 1`, or `-32022`, shuts the session down, adds a Warning note and returns `RuntimeError::Protocol`; the old Info note "negotiated protocol version" is gone; `versions()` renders the answer without defaulting to 0. Proven by T004 to T006
- [X] T011 [US1] `docs/AGENTS.md` "What an agent can reach" gains the version-1-only paragraph after the bullet list (`:651-657`)
- [X] T012 [US1] Set `SessionMetadata.protocol` from the accepted handshake in `AcpRuntime::start`, and set `first_answer_at` once in `handle_permission` when a reply is sent, in `crates/agent-runtime/src/acp/mod.rs` (makes T007 pass) (landed)
- [ ] T013 [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-16-033-review-brief-protocol-record.txt`; the coordinating session runs it. Moved to US3: the record and its merge rule are `reviews/us3-switch.md` E1, and whether `settings_set` refuses the prefix is E3] [US1] Add `record_protocol_seen` and call it in `register_launched_thread` (`crates/tervin-app/src/commands.rs:4971`, after the session is registered) and in its event-drain loop on the first `permission.granted` or `permission.denied` with `authority: tervin` for that Thread, in `crates/tervin-app/src/commands.rs` (makes T008 pass) (moved to US3, which is the first reader of the stored record)
- [X] T014 [US1] Add `ui/src/lib/protocol.ts` (`runtimeProtocolLine`) and draw it in the Thread panel beside `CapabilityStrip` (`ui/src/components/ThreadPanel.tsx:1061`), copy in `ui/src/lib/strings.ts`; spec 010's D:1115 row reads the same function when it lands (makes T009 pass; `exports.reachable.test.ts` needs the ThreadPanel import) (landed as `ui/src/lib/protocol.ts` `protocolLine`, drawn under `CapabilityStrip` in `ThreadPanel.tsx`)
- [X] T015 [US1] `docs/superpowers/TODO.md`: record US1.1, US1.2 (landed, with the sentence deviation) and US1.3 in the commit that lands them (done: its 2026-11-05 entry "033 US1" records all three)

**Checkpoint**: US1 complete; shippable alone.

---

## Phase 4: User Story 2 - Under ACP v2 the gate covers what the agent asks about, and says so (P1)

**Goal**: a profile may request 2; under 2 the gate classifies `subject`, never rates an unplaceable request harmless, and
everything the agent did unasked is drawn observed. **Independent test**: `cargo test -p agent-runtime --test acp_session -- v2_`.

- [ ] T016 [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-16-033-review-brief-acp-v2-gate.txt`; the coordinating session runs it. The plan is written: `reviews/us2-gate.md`, D1 to D12] [US2] Write a plan and request an adversarial Codex review for FR-002 to FR-005 (the version acceptance rule, `parse_permission_request` under v2, `cancelled`, `bridge_level` and the discovery downgrade), in `specs/033-protocol-currency/reviews/us2-gate.md`; resolve material findings before T031

### Tests (all in `crates/agent-runtime/tests/acp_session.rs` unless named; one file, so sequential)

- [ ] T017 [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-16-033-review-brief-acp-v2-gate.txt`; the coordinating session runs it. US2's behaviour is what T016 reviews; the gate's claims change under it] [US2] Extend `FAKE_AGENT` with v2 scenarios: `initialize` answers `FAKE_PROTOCOL`; `scenario_v2_command_subject` (creates nothing, asks with `subject: {type: "command", command: "rm -rf side", cwd}`, runs the command itself only on an allow), `scenario_v2_tool_call_subject`, `scenario_v2_no_subject`, `scenario_v2_unknown_subject`, `scenario_v2_turn` (`state_update running`, `requires_action` while a request is open, prompt response with `messageId`, then `idle {stopReason: end_turn}`), `scenario_v2_unasked` (a `tool_call_update` for a command with no request), `scenario_v2_echo` (a `status: cancelled` update after a denial), and a log of the `clientCapabilities` and `mcpServers` it received
- [ ] T018 [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-16-033-review-brief-acp-v2-gate.txt`; the coordinating session runs it. US2's behaviour is what T016 reviews; the gate's claims change under it] [US2] `a_v2_command_subject_is_classified_on_its_command_and_a_denial_leaves_no_file` (SC-001): `side` exists before and after; the reply is the reject option; the test arbiter (`TestArbiter`, `:462`) saw `tool_name == "execute"` with `input.command == "rm -rf side"`; the `permission.requested` risk equals `rules_engine::classify("rm -rf side", cwd)`'s level, not Low
- [ ] T019 [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-16-033-review-brief-acp-v2-gate.txt`; the coordinating session runs it. US2's behaviour is what T016 reviews; the gate's claims change under it] [US2] `a_v2_session_declares_no_file_or_terminal_capability_and_refuses_those_calls` (US2.1): the logged `clientCapabilities` has neither `fs` nor `terminal`; an `fs/read_text_file` call is answered `-32601`
- [ ] T020 [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-16-033-review-brief-acp-v2-gate.txt`; the coordinating session runs it. US2's behaviour is what T016 reviews; the gate's claims change under it] [US2] `a_v2_command_outside_the_project_says_tervin_cannot_confine_it` (US2.2): `cwd` outside the root adds the reason "the agent will run this outside <project>; Tervin cannot confine it under ACP 2"; `allow_always` is never picked
- [ ] T021 [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-16-033-review-brief-acp-v2-gate.txt`; the coordinating session runs it. US2's behaviour is what T016 reviews; the gate's claims change under it] [US2] `a_v2_tool_call_subject_is_read_from_its_tool_call` and `a_request_tervin_cannot_place_is_unclassifiable_and_kept_raw_never_benign` (US2.3): no subject and an unknown subject both yield `RiskAssessment::unclassifiable` with the title verbatim and a `runtime.unclassified` event holding the raw params
- [ ] T022 [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-16-033-review-brief-acp-v2-gate.txt`; the coordinating session runs it. US2's behaviour is what T016 reviews; the gate's claims change under it] [US2] `a_v2_stop_replies_cancelled_and_v1_keeps_the_reject_option` (US2.4): an arbiter answering `Unanswered` yields `{outcome: {outcome: "cancelled"}}` under 2 and the reject option under 1
- [ ] T023 [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-16-033-review-brief-acp-v2-gate.txt`; the coordinating session runs it. US2's behaviour is what T016 reviews; the gate's claims change under it] [US2] `the_prompt_response_does_not_end_a_v2_turn_and_idle_does` (SC-002): Thread states go working, `WaitingForPermission`, then `thread.completed` only after `idle`; a v2 agent that never sends `state_update` leaves the Thread working until exit
- [ ] T024 [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-16-033-review-brief-acp-v2-gate.txt`; the coordinating session runs it. US2's behaviour is what T016 reviews; the gate's claims change under it] [US2] `a_v2_prompt_while_running_is_sent_not_refused` (US2.6) beside the unchanged `a_second_prompt_while_a_turn_is_running_is_refused_clearly` (`:1522`, v1)
- [ ] T025 [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-16-033-review-brief-acp-v2-gate.txt`; the coordinating session runs it. US2's behaviour is what T016 reviews; the gate's claims change under it] [US2] `a_v2_session_gate_is_partial_until_its_first_answer` and `a_v1_session_gate_is_supported` (US2.5): `capabilities().native_permission_bridge` before and after the first answered request, with US2.5's note verbatim
- [ ] T026 [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-16-033-review-brief-acp-v2-gate.txt`; the coordinating session runs it. US2's behaviour is what T016 reviews; the gate's claims change under it] [US2] `an_agent_asked_for_2_that_answers_1_runs_under_version_1` and `an_agent_asked_for_2_that_answers_3_is_disconnected` (FR-002)
- [ ] T027 [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-16-033-review-brief-acp-v2-gate.txt`; the coordinating session runs it. US2's behaviour is what T016 reviews; the gate's claims change under it] [US2] `an_action_a_v2_agent_reports_without_asking_is_observed_not_approved` (FR-004, D:1352): one `permission.granted` with `authority: provider_native` and the sub "<agent> ran this without asking. Under ACP v2 the agent runs its own commands."; and `a_cancelled_update_after_a_denial_is_its_echo_not_a_second_event`
- [ ] T028 [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-16-033-review-brief-acp-v2-gate.txt`; the coordinating session runs it. US2's behaviour is what T016 reviews; the gate's claims change under it] [US2] `v2_mcp_servers_carry_stdio_type_only_when_advertised` (edge case, with the Thread note "<name> did not advertise stdio MCP; mcp.json's servers were not sent") and `resume_under_v2_is_session_resume_replaying_from_the_start` (edge case; v1 keeps `resume_is_withheld_from_an_agent_that_cannot_load_a_session`, `:1391`)
- [ ] T029 [BLOCKED: a live agent. Needs `TERVIN_LIVE_ACP=1` and `gemini`, which is not on this session's PATH, and T034's v2 path, which T016 gates] [US2] `live_gemini_records_its_negotiated_version_and_a_denial_leaves_no_file` behind `TERVIN_LIVE_ACP=1`: `gemini --acp` in a temporary Git repository, negotiated version asserted recorded whatever it is; returns early with `Located`'s reason when `gemini` is not found (FR-013)
- [ ] T030 [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-16-033-review-brief-acp-v2-gate.txt`; the coordinating session runs it. US2's behaviour is what T016 reviews; the gate's claims change under it] [P] [US2] Parser unit tests in `crates/agent-runtime/src/acp/protocol.rs`'s test module: `parses_a_v2_command_subject`, `parses_a_v2_tool_call_subject`, `an_unplaceable_request_is_marked_unplaced`, `parses_each_state_update`, `an_idle_error_is_not_success`; and in `crates/agent-runtime/src/mcp.rs`: `v2_servers_carry_stdio_type`

### Implementation

- [ ] T031 [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-16-033-review-brief-acp-v2-gate.txt`; the coordinating session runs it. US2's behaviour is what T016 reviews; the gate's claims change under it] [US2] `crates/agent-runtime/src/acp/protocol.rs`: v2 `ClientCapabilities` with neither field; `PermissionRequest.cwd` and `.placed` and the `subject` read order of research R3; `SessionUpdate::StateUpdate`; `StopReason::Error`; `agent_method::SESSION_RESUME` (makes T030 pass)
- [ ] T032 [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-16-033-review-brief-acp-v2-gate.txt`; the coordinating session runs it. US2's behaviour is what T016 reviews; the gate's claims change under it] [US2] `crates/agent-runtime/src/mcp.rs`: `McpConfig::to_acp_v2` adding `type: "stdio"`; `to_acp` unchanged (`:107`)
- [ ] T033 [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-16-033-review-brief-acp-v2-gate.txt`; the coordinating session runs it. US2's behaviour is what T016 reviews; the gate's claims change under it] [US2] `crates/agent-runtime/src/acp/normalize.rs`: v2 state transitions from `state_update`, `tool_call_update` upsert, observed actions with `DecisionAuthority::ProviderNative`, denial echo suppression
- [ ] T034 [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-16-033-review-brief-acp-v2-gate.txt`; the coordinating session runs it. US2's behaviour is what T016 reviews; the gate's claims change under it] [US2] `crates/agent-runtime/src/acp/mod.rs`: request `config.acp_protocol.unwrap_or(1)`; accept equal or lower implemented; store the version on `Shared`; v2 routing of `fs/*` and `terminal/*` to `-32601`; `handle_permission` classification with the subject's `cwd`, the outside-root reason, unclassifiable for unplaced requests, `cancelled` for `Unanswered`; v2 `send_input` without the refusal and without `turn_ended` on the prompt response; `session/resume` with `replayFrom: {type: "start"}`; `to_acp_v2` gated on `capabilities.session.mcp`; `bridge_level(protocol, answered)` used by `discover`, `static_capabilities` and `AcpSession::capabilities` (makes T018 to T028 pass)
- [ ] T035 [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-16-033-review-brief-acp-v2-gate.txt`; the coordinating session runs it. US2's behaviour is what T016 reviews; the gate's claims change under it] [US2] Extend `every_capability_a_runtime_declares_absent_says_why` (`crates/tervin-app/tests/capability_surface.rs:797`) to walk `bridge_level(None, false)`, `bridge_level(Some(1), false)`, `bridge_level(Some(2), false)` and `bridge_level(Some(2), true)` (FR-005)
- [ ] T036 [DEFERRED: interface, waits for spec 048] [US2] Composer under v2 in `ui/src/components/ThreadPanel.tsx` (held-prompt logic `:296-337`): send while running when `info.metadata.protocol.negotiated == "2"` and read "Sent. The agent inserts it now or holds it for the next turn" until the response; copy in `ui/src/lib/strings.ts`; test in the existing Thread panel dom test that covers held prompts (locate it with `grep -rln "held" ui/src/components/*.dom.test.tsx`)
- [ ] T037 [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-16-033-review-brief-acp-v2-gate.txt`; the coordinating session runs it. US2's behaviour is what T016 reviews; the gate's claims change under it] [US2] Docs in the same commit as T034: rewrite `docs/AGENTS.md` "What an agent can reach" (`:858-878`) per FR-006; add the version each claim holds for to the table rows at `:15` and `:18`, where the spec cites them, and to the mid-turn paragraph at `:470`; update `crates/agent-runtime/src/acp/mod.rs`'s module doc (`:1-33`) and the `static_capabilities` doc (`:209-215`); `docs/superpowers/TODO.md`
- [ ] T038 [BLOCKED: spec 030 FR-001, `Capabilities.steer` is absent from `crates/tervin-core/src/capability.rs`] [US2] BLOCKED on spec 030 FR-001 (`Capabilities.steer` is absent from `crates/tervin-core/src/capability.rs`): declare `steer` `Partial` for a v2 session with US2.6's note, `Supported` after a response before `idle` ("inserted while the agent was working"), and "held, then inserted" after `idle`; test `a_v2_steer_is_supported_once_acknowledged_before_idle` in `crates/agent-runtime/tests/acp_session.rs`

**Checkpoint**: a profile with `acp_protocol = 2` (set by hand in `agents.toml`) runs a v2 agent with every claim above.

---

## Phase 5: User Story 3 - Settings draws each agent's protocol as observed (P2)

**Goal**: no ACP row draws "Tervin gates" without an observation; each row says what was negotiated and when. **Independent
test**: `pnpm exec vitest run --maxWorkers=4 ui/src/surfaces/settings/settings.protocol.dom.test.tsx`.

- [ ] T039 [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-16-033-review-brief-protocol-record.txt`; the coordinating session runs it. The plan is written: `reviews/us3-switch.md`, E1 to E6] [US3] Write a plan and request an adversarial Codex review for the "Request ACP 2" switch (changes what approvals cover), the new `AgentsDiscovery.protocol_seen` field on an IPC response, and whether `settings_set` (`crates/tervin-app/src/commands.rs:7626`) must refuse the `protocol.seen.` prefix, in `specs/033-protocol-currency/reviews/us3-switch.md`; resolve before T043 and T044

### Tests

- [ ] T040 [DEFERRED: interface, waits for spec 048] [P] [US3] `ui/src/surfaces/settings/settings.protocol.dom.test.tsx` from `agents_discovery` fixtures: never-run reads "ACP, requests v1. No session has run, so the version it speaks and whether it asks before acting are unverified", pill Unverified, no "Tervin gates"; v1 observed and v2 observed read "ACP v<n>, negotiated <date>; first request answered <date>" or "...; it has not asked Tervin anything yet", pill Observed; Claude Code reads "stream-json, no negotiated version; Claude Code <version>"; `tervin mcp` reads "Serves MCP 2026-07-28 and 2025-06-18; last client asked for <version>"; "Request ACP 2" shows the confirmation listing what changes and calls `agentsSaveProfiles` with `acp_protocol: 2`; "Request ACP 1" saves without a confirmation; the empty slot reads "No ACP agent is registered. Add one by command line or from the registry below."
- [ ] T041 [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-16-033-review-brief-protocol-record.txt`; the coordinating session runs it. The lift helper is T043's, behind T039] [P] [US3] `a_discovery_is_raised_only_by_a_record_with_an_answered_request` unit test in `crates/tervin-app/src/commands.rs`'s test module for the lift helper used by `agents_discovery`
- [ ] T042 [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-16-033-review-brief-protocol-record.txt`; the coordinating session runs it. The sentence names a Settings switch that does not exist until T043 (T039) and T044 (spec 048); saying it before then claims a control Tervin lacks] [US3] Update the -32022 assertion in `an_agent_that_speaks_only_a_newer_version_is_named_and_not_retried` (`crates/agent-runtime/tests/acp_session.rs`) to require "Settings › Agents › Test ACP agent can switch it" (restores spec US1.2's sentence once the control exists)

### Implementation

- [ ] T043 [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-16-033-review-brief-protocol-record.txt`; the coordinating session runs it] [US3] `crates/tervin-app/src/commands.rs`: `AgentsDiscovery` (`:3376`) gains `protocol_seen` read from `kv`; `agents_discovery` (`:3458`) raises `native_permission_bridge` per research R5; `agents_save_profiles` (`:3835`) refuses an `acp_protocol` other than 1 or 2; Claude Code's `claude_stream_json` record is written from `runtime_version` when its Thread's turn ends, which adds that variant to `ProtocolFamily` (`crates/agent-runtime/src/runtime.rs:444`, `acp` and `mcp` today); mirror in `ui/src/lib/api.ts` (`AgentsDiscovery`, `:717`) (makes T041 pass)
- [ ] T044 [DEFERRED: interface, waits for spec 048] [US3] `ui/src/surfaces/settings/agents.tsx`: the protocol row in `AgentsSection` (`:29`; the discovered list at `:260-285`) composed from D:283-298 with pills Unverified (D:1466 `off`), Observed (D:1427 green), Differs (D:1430 amber), `pillGlow: "none"`; the "Request ACP 2"/"Request ACP 1" buttons and confirmation; copy in `ui/src/lib/strings.ts`; `ui/src/lib/protocol.ts` gains the row's sub formatter (makes T040 pass)
- [ ] T045 [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-16-033-review-brief-protocol-record.txt`; the coordinating session runs it. The sentence names a Settings switch that does not exist until T043 (T039) and T044 (spec 048); saying it before then claims a control Tervin lacks] [US3] Add "Settings › Agents › <name> can switch it" to the -32022 sentence in `crates/agent-runtime/src/acp/mod.rs` (makes T042 pass); `docs/AGENTS.md`'s table row at `:18` (the guide has no "Add an ACP agent" section) and the paragraph from T011 (`:872-877`) name the switch; `docs/superpowers/TODO.md`
- [ ] T046 [BLOCKED, re-read 2026-11-16: spec 003 US1.5 and spec 027 FR-010 have landed, and neither leaves a value this row can read. Muse's drift is computed (`crates/agent-runtime/src/muse/protocol.rs:17`, `:51`) but Muse is not registered (spec 003 T012, which waits on 003 T002), so no Muse session runs; 027's contract test runs against whatever `codex` is installed, and no constant names the version it was tested on (`codex/app_server.rs:16` says 0.163.0, the test peer speaks 0.169.0's shapes, `tests/codex_app_server.rs:178`); `ProtocolSeen` has no `agent_version` or `fingerprint` field. The rows are interface and wait for spec 048 too] [US3] Muse row "MSP schema v1, fingerprint <8 hex> (tested <8 hex>)" and Codex row "app-server, Codex CLI <version> (contract tested on <the version a constant names>)", pill Differs when they differ; fixtures and assertions added to `ui/src/surfaces/settings/settings.protocol.dom.test.tsx`, rows in `ui/src/surfaces/settings/agents.tsx`

**Checkpoint**: SC-004 holds.

---

## Phase 6: User Story 4 - `tervin mcp` speaks 2026-07-28 and asks the host's user before a proposal (P2)

**Goal**: one process serves legacy and modern clients. **Independent test**: `cargo test -p tervin-app --test mcp_wire`.

### Tests

- [X] T047 [US4] New `crates/tervin-app/tests/mcp_wire.rs` spawning `env!("CARGO_BIN_EXE_tervin")` with `mcp` and `HOME` at a temporary workspace with `mcp.server_enabled = "on"` (the `crates/tervin-app/tests/external_control.rs` shape, `:1057-1070`): `a_legacy_client_and_a_modern_client_are_both_served_by_one_process` (SC-003, US4.1), `server_discover_names_both_versions_and_the_server` (US4.2, fields per `contracts/mcp-dual-era.md`), `a_modern_request_at_an_unknown_version_is_refused_with_both_lists` (`1900-01-01`, `-32022`), `modern_ping_is_not_a_method`, `a_modern_tool_list_says_how_long_it_may_be_cached` (US4.3), `the_last_client_version_is_recorded_for_settings` (`protocol.seen.tervin-mcp`)

### Implementation

- [X] T048 [US4] `crates/tervin-app/src/mcp_server.rs`: `PROTOCOL_VERSION = "2026-07-28"` and `LEGACY_PROTOCOL_VERSION = "2025-06-18"` (`:72`), per-request era detection in `handle` (`:328`), `server/discover`, `resultType`, `TOOLS_TTL_MS` (60000, with US4.3's reason as its comment), `cacheScope: "private"`, `-32022`, modern `ping` `-32601`, the `protocol.seen.tervin-mcp` write; the in-process `Cursor` tests (`:507-527`) stay and the handshake test asserts the legacy constant (makes T047 pass); module doc and `docs/AGENTS.md`'s `tervin mcp` section name both versions; `docs/superpowers/TODO.md` (landed. `docs/AGENTS.md` has no `tervin mcp` section, so the two versions are named in `docs/ARCHITECTURE.md`'s MCP server section and the module doc; a `_meta` naming `2025-06-18` is served as legacy, research R13)

### MRTR on `tervin_memory_append` (BLOCKED on spec 014 FR-005; `tervin_memory_append` is absent from `crates/`)

- [ ] T049 [BLOCKED: spec 014 FR-005, `tervin_memory_append` is absent from `crates/`; the review is owed after it lands, and the coordinating session runs it; no brief is written, because what it reviews is not in the tree] [US4] Write a plan and request an adversarial Codex review for FR-009 (a consent step on the MCP surface's first write verb; HMAC key handling; what the Ledger says), in `specs/033-protocol-currency/reviews/us4-mrtr.md`; resolve before T052
- [ ] T050 [BLOCKED: spec 014 FR-005, `tervin_memory_append` is absent from `crates/`, and T049's review] [P] [US4] `hmac_sha256_matches_rfc_4231_case_2` unit test in `crates/tervin-app/src/mcp_server.rs`'s test module for the `sha2`-based HMAC (research R9)
- [ ] T051 [BLOCKED: spec 014 FR-005, `tervin_memory_append` is absent from `crates/`, and T049's review] [US4] In `crates/tervin-app/tests/mcp_wire.rs`: `a_tampered_request_state_records_nothing` (SC-003), `an_expired_request_state_records_nothing`, `a_declined_form_records_only_the_decline`, `an_accepted_form_records_the_proposal_and_says_the_client_confirmed`, `a_client_without_elicitation_gets_the_plain_path_and_the_ledger_says_so` (US4.4, US4.5)
- [ ] T052 [BLOCKED: spec 014 FR-005, `tervin_memory_append` is absent from `crates/`, and T049's review] [US4] `crates/tervin-app/src/mcp_server.rs`: `REQUEST_STATE_TTL` (five minutes, US4.4's reason as comment), per-process key from two `uuid::Uuid::new_v4()`, sealed `requestState` binding tool, text digest and expiry, `input_required` with one `elicitation/create` form, retry handling, Ledger intents exactly as `contracts/mcp-dual-era.md` states; `docs/AGENTS.md` and `docs/superpowers/TODO.md` (makes T050 and T051 pass)

**Checkpoint**: SC-003 holds.

---

## Phase 7: User Story 5 - Add an ACP agent from the registry, unverified until a session ran (P3)

**Goal**: one button reads the registry; a pick fills the form; nothing is added, downloaded or applied silently.
**Independent test**: `cargo test -p agent-runtime -- acp::registry` and the dom test below.

- [ ] T053 [US5] [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-16-033-review-brief-registry.txt`; the coordinating session runs it. The plan is `reviews/us5-registry.md`] Write a plan and request an adversarial Codex review for the new IPC command `acp_registry_read` and the new outbound site, in `specs/033-protocol-currency/reviews/us5-registry.md`; resolve before T058

### Tests

- [X] T054 [US5] Copy the live index from `cdn.agentclientprotocol.com/registry/v1/latest/registry.json` into `crates/agent-runtime/tests/fixtures/acp_registry_<date read>.json` (the spec's 2026-11-04 copy is not in the tree; record the read date in the name and in the parser test's comment) (landed as `acp_registry_2026-11-15.json`, read that day; research R14)
- [X] T055 [P] [US5] Unit tests in new `crates/agent-runtime/src/acp/registry.rs`: `parses_every_entry_of_the_fixture`, `an_unknown_distribution_kind_is_kept_not_dropped`, `a_missing_field_does_not_fail_the_whole_index`, `a_binary_entry_carries_its_archive_and_sha256_per_platform` (landed against `parse_index` alone; `distribution` holds several kinds per entry and `sha256` is optional, so `data-model.md` was corrected)
- [X] T056 [US5] `the_known_agents_match_the_registry_fixture` in `crates/agent-runtime/tests/acp_session.rs` (FR-007): Gemini's args are `--acp`; the Claude bridge's hint names `@agentclientprotocol/claude-agent-acp` (landed; it also pins the bridge's binary to the registry's `cmd`)
- [ ] T057 [DEFERRED: interface, waits for spec 048] [P] [US5] `ui/src/surfaces/settings/settings.acpregistry.dom.test.tsx`: nothing is fetched until "Read the ACP registry from cdn.agentclientprotocol.com" is pressed; the head reads "Read <time> from <URL>. Curated by the ACP project; Tervin has run none of these."; an `npx` pick fills name and `npx -y <package> <args>` with "this command downloads <package> from npm when it first runs" and adds nothing; a `binary` pick shows archive and `sha256` and "install it, then type its path here"; `env` is shown and not applied; a failed read says why and the command-line form still adds

### Implementation

- [ ] T058 [US5] [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-16-033-review-brief-registry.txt`; the coordinating session runs it. `parse_index`, its types, `pub mod registry;` and the `docs/ARCHITECTURE.md` sentence landed with T055; `REGISTRY_URL`, `read_index`, the `OUTBOUND` site and the `SECURITY.md` row are the new outbound site T053 reviews, plan in `reviews/us5-registry.md`] `crates/agent-runtime/src/acp/registry.rs` (`REGISTRY_URL`, `parse_index`, `read_index` with a commented timeout) and `pub mod registry;` in `crates/agent-runtime/src/acp/mod.rs`; in the same commit: a `Site` in `OUTBOUND` (`crates/tervin-app/tests/nothing_leaves_this_machine.rs:189`, reaches the index URL, carries nothing), the row and "Ten, as of this writing" in `SECURITY.md` (`:140`; nine sites today, so the test's `NUMERAL`, `:689`, gains "Ten"), and a sentence naming `agent-runtime/src/acp/registry.rs` in `docs/ARCHITECTURE.md` (required by `ui/src/lib/docs.cratemap.test.ts:224-255`; distinguish it from `agent-runtime/src/registry.rs`) (makes T055 pass)
- [X] T059 [US5] `known_acp_agents` (`crates/agent-runtime/src/acp/mod.rs:116`): Gemini `--acp` instead of `--experimental-acp` (`:123`), Claude bridge hint `@agentclientprotocol/claude-agent-acp` (`:148`) (makes T056 pass) (landed; the binary moves to `claude-agent-acp` too, because the renamed package installs that name and the old one is deprecated on npm, research R14; the runtime id stays `claude-code-acp`. The Add form's placeholder `gemini --experimental-acp` in `ui/src/lib/strings.ts` waits for spec 048)
- [ ] T060 [BLOCKED: review owed, brief `docs/superpowers/plans/2026-11-16-033-review-brief-registry.txt`; the coordinating session runs it. A new IPC command, reviewed with the fetch under T053] [US5] IPC `acp_registry_read` in `crates/tervin-app/src/commands.rs`, registered in `generate_handler!` (`crates/tervin-app/src/lib.rs:1137`), with `acpRegistryRead` in `ui/src/lib/api.ts` in the same commit (`ui/src/lib/ipc.registered.test.ts`), per `contracts/ipc-acp-registry-read.md`
- [ ] T061 [DEFERRED: interface, waits for spec 048] [US5] Registry picker in `AddAcpAgent` (`ui/src/surfaces/settings/agents.tsx:1083`), copy in `ui/src/lib/strings.ts`; an added agent is US3.1's Unverified row (makes T057 pass); `docs/AGENTS.md`'s row at `:18`; `docs/superpowers/TODO.md`

**Checkpoint**: SC-005's registry half holds.

---

## Phase 8: Polish

- [X] T062 Amend `specs/033-protocol-currency/spec.md`: SC-001's first test name to the landed `an_agent_that_answers_another_protocol_version_is_disconnected_before_a_session`; US1's Independent Test to the env-switch form; the `docs/AGENTS.md` line citations to `:14`, `:17` (done for the first two; the third needed nothing, because `docs/AGENTS.md`'s rows are back at `:15` and `:18`, where the spec cites them)
- [ ] T063 [OPEN: run again on 2026-11-16 on `e5e12e4`'s code, the commits after it being documents only. The four gates are green: `cargo test --workspace --no-fail-fast` 2,865 passed, 0 failed, 0 ignored in 97 test binaries (86 targets and 11 doc-test runs); `pnpm exec vitest run --maxWorkers=4` 5,501 passed in 386 files, none timed out; `pnpm lint` and `pnpm typecheck` exit 0. `cargo clippy --workspace --all-targets` exit 0, with cargo 1.100.0's manifest warnings only (unused dependencies in five crates, `workspace.package.rust-version` unused). `cargo fmt --all --check` differs in `crates/tervin-core/src/ids.rs` and `work.rs`, which spec 033 has not touched: the installed rustfmt splits the `define_id!` arguments one per line. The NUL sweep names only `ui/src/lib/markdown.test.ts`. Open because the remaining slices need it again; counts also in `docs/superpowers/TODO.md`] Run the NUL-byte sweep from `CLAUDE.md` with `bash`, then `pnpm exec vitest run --maxWorkers=4`, `cargo test --workspace --no-fail-fast`, `pnpm lint`, `pnpm typecheck`, `cargo fmt`, `cargo clippy`, and record the counts in `docs/superpowers/TODO.md`

---

## Dependencies and order

- Phase 2 (T002, T003) blocks US1.3, US2, US3 and US4's record write. T001 is done.
- US1 (T007 to T015) needs T002 only. US2 needs T003 and T016's review. US3 needs US1.3 (records) and US2 (a working v2,
  before a button may offer it) and T039. US4's dual-era half (T047, T048) needs T002 only; its MRTR half needs spec 014.
  US5 needs T053 and is otherwise independent; T061's Unverified row reads US3's row when present.
- Blocked externally: T038 (spec 030), T046 (Muse's registration in spec 003, a recorded Codex version, spec 048),
  T049 to T052 (spec 014), T029 (a live `gemini`), and the interface tasks T036, T040, T044, T057, T061 (spec 048).
- The owed reviews, each run by the coordinating session from its brief in `docs/superpowers/plans/`:
  `2026-11-16-033-review-brief-acp-v2-gate.txt` (T003, T016 to T028, T030 to T035, T037),
  `2026-11-16-033-review-brief-protocol-record.txt` (T008, T013, T039, T041 to T043, T045) and
  `2026-11-16-033-review-brief-registry.txt` (T053, T058, T060).

## Parallel examples

- After T002: T008 (`commands.rs` tests) and T009 (`ui/src/lib/protocol.test.ts`) together; T047 (`mcp_wire.rs`) alongside.
- In US2: T030 (`protocol.rs`, `mcp.rs` unit tests) alongside T017 to T029 (`acp_session.rs`).
- In US3: T040 (UI) and T041 (`commands.rs`) together.
- In US5: T055 (`registry.rs`) and T057 (UI) together after T054.

## Implementation strategy

1. **Next shippable slice**: US1.3 (T002, T007 to T009, T012 to T015) committed with the landed US1.1 and US1.2. Small, no
   gated surface beyond the already-landed handshake.
2. Then US4's dual-era half (T047, T048): independent of ACP, no review gate, unblocks the `tervin mcp` row.
3. Then US2 behind T016, then US3 behind T039, then US5 behind T053.
4. MRTR, steer and the Muse and Codex rows land when their owning specs do.
