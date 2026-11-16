# Plan for review: ACP 2 under Tervin's gate (spec 033 T016, gating T003, T017 to T028, T030 to T035, T037)

**Status: owed.** Written 2026-11-16 against `e5e12e4`, after specs 027, 003 and 029 merged. Brief:
`docs/superpowers/plans/2026-11-16-033-review-brief-acp-v2-gate.txt`; the coordinating session runs it. Nothing below is
built. The ACP 2 field names are the spec author's reading of the draft migration page on 2026-11-04 (spec Context) and
have not been re-read; D12 makes that a step before code.

## The argument this plan changes

Under ACP 1 Tervin hosts the agent's file and command work. A command the agent runs is spawned by Tervin after Tervin
Rules decide on it (`terminal/create`, `crates/agent-runtime/src/acp/mod.rs:2023`, decided at `:2071`), and a file it
writes is confined to the project after symlink resolution (`resolve_in_project`, `:1813`; `handle_write`, `:1934`). The
permission request (`handle_permission`, `:1626`) is one of two checks. `docs/AGENTS.md:858-870` makes that argument, and
`:872-877` refuses every version but 1 (US1, landed).

Under ACP 2 the client capabilities are gone: the agent runs its own commands and writes its own files, and approving a
request "authorizes the Agent to execute the command. It never asks the Client to execute it" (spec Context). The
permission request becomes the only check, and what the agent does without asking is outside it. This plan is what Tervin
does when a person asks a profile for 2. The default stays 1 (owner decision 1, 2026-11-07).

## Decisions

**D1. Where the requested version comes from (T003).** `AgentProfile.acp_protocol: Option<u32>`
(`crates/agent-runtime/src/profile.rs:93`, `#[serde(default, skip_serializing_if = "Option::is_none")]`), copied to
`LaunchConfig.acp_protocol` (`runtime.rs:255`; `None` in `LaunchConfig::new`, `:323`) beside `extra_args` at
`crates/tervin-app/src/commands.rs:4927` and `crates/tervin-app/src/work.rs:3985`. `None` means 1. Until US3's switch it is
set only by hand in `agents.toml`; a Settings save keeps it, because `agents.tsx:88` and `:189` send back the profile
objects `agents_overview` returned. A launch whose profile names a version other than 1 or 2 is refused with "agents.toml
asks <name> for ACP <n>; this build speaks 1 and 2", rather than requested.

**D2. Which answer is accepted (FR-002, research R1).** Tervin requests `acp_protocol.unwrap_or(1)` and accepts the answer
when it equals the request, or is lower and implemented (1, when 2 was asked). Anything else, or no number, is US1.1's
refusal naming the request; `-32022` is US1.2's, with no retry. The accepted version is held once on `Shared` (an
`AtomicU32` beside `negotiated`, `acp/mod.rs:794`) and every branch below reads it; the guard that answers no request
before the version is agreed (`:1542-1550`) is unchanged. `ProtocolSeen` records the request and the answer as they were
(`:509-515` writes 1 and 1 today).

**D3. What a version 2 session offers and serves (US2.1, R2).** `initialize` sends `clientCapabilities` with neither `fs`
nor `terminal` (a constructor beside `ClientCapabilities::default()`, `protocol.rs:192`). `handle_request`
(`acp/mod.rs:1605-1621`) answers `fs/*` and `terminal/*` with `-32601` under 2, through its `other` arm.

**D4. How a version 2 request is read (FR-003, R3).** `parse_permission_request` (`protocol.rs:440-487`) reads, in order:
`subject.type == "command"` (`command` into `raw_input.command`, `cwd` kept); `subject.type == "tool_call"` (`title`,
`kind`, `rawInput` from `subject.toolCall`); v1's `params.toolCall`. Under 2 nothing else places a request: no subject, or
a subject type it does not know, is unplaced. Under 1 the fallback to `params` (`:441`) stays. `PermissionRequest`
(`:411`) gains `cwd: Option<String>` and `placed: bool`.

**D5. How it is rated, and who may answer it (US2.2, US2.3).** A `command` subject is classified as
`rules_engine::classify(command, cwd)` with the subject's own `cwd`, under the tool name `execute`; a `cwd` outside the
project root adds the reason "the agent will run this outside <project>; Tervin cannot confine it under ACP 2". An unplaced
request is `RiskAssessment::unclassifiable` (`crates/tervin-core/src/risk.rs:126`, Moderate) with the title verbatim, and
a `runtime.unclassified` event keeps the raw params. `allow_always` is never picked (`acp/mod.rs:1684-1690`, unchanged).

Found on the 2026-11-16 re-read, and missing from R3: the risk above is the timeline's copy. The decision is the
arbiter's own (`TervinArbiter::decide`, `crates/tervin-app/src/state.rs:2569-2625`), which renders `"<tool> <summary>"`
and classifies that string as a shell line unless the runtime is Muse (`:2594`). A request with no command reaches it with
`tool_name` set to the agent's `kind` (`acp/mod.rs:1666-1670`), so an unplaced request, or a `tool_call` subject for an
edit, is rated as a shell line whose program is `other` or `edit`. A line in which `classify` finds nothing it knows is
`benign()` (`crates/rules-engine/src/classify.rs:1740-1746`), and a Low action is allowed under `Answering::Policy` by the
low-risk step (`crates/rules-engine/src/policy.rs:615-629`); the comment at `acp/mod.rs:1656-1665` records it for
`other`. What a path in the summary adds to that rating was not traced here (brief question 2). Under 1 an
allowed edit still meets Tervin's own write gate; under 2 nothing follows it. Proposed, both on the approvals path:

- Under 2, `decide` (`acp/mod.rs:1106-1132`) passes `Answering::HumanOnce` (`risk.rs:142-155`): a deny rule still
  refuses, and otherwise a person answers this one request with no standing grant made from it. That is the rule specs
  027 and 003 adopted where Tervin's answer is the runtime's decision (`docs/ARCHITECTURE.md:840`, `:870`). Under 1 it
  stays `Policy` (`:1124`).
- Under 2, a `tool_call` subject is rated from its kind through `RulesEngine::evaluate_subject` (`policy.rs:545-556`,
  `Subject` at `crates/rules-engine/src/classify.rs:2556`), as the arbiter does for Muse: `edit`, `delete` and `move`
  with a location as `Subject::File` with a write access, `fetch` as `Subject::Network`, anything else `Subject::Opaque`.
  An unplaced request is `Subject::Opaque { kind: "unplaced" }`. The arbiter learns which requests these are from a
  field on `ArbiterRequest` rather than from the runtime id, since any ACP agent may speak 2.

**D6. What Stop and an unanswered request reply (US2.4, R4).** R4 says: under 2, `ArbiterDecision::Unanswered` and a
request whose options hold no matching kind reply `{outcome: {outcome: "cancelled"}}`, and `Deny` picks the reject option
as under 1. Settled on the re-read: the sheet's deny button (`ui/src/components/ApprovalSheet.tsx:651-653`) resolves
`Denied`, which becomes `HeldAnswer::Denied` (`commands.rs:3023`) and `ArbiterDecision::Deny` (`state.rs:2749`); with
ACP's `wait: None` (`acp/mod.rs:1123`) `Unanswered` reaches the adapter only when the hold's sender is dropped
(`state.rs:2750`). So under R4 a person's Stop picks the reject option and `cancelled` almost never goes out, which is not
what US2.4 says ("Stop on the sheet or a dismissal" replies `cancelled`). Proposed: keep R4, and amend US2.4 to say a
person's Stop and a deny rule pick the reject option, and `cancelled` is sent when nobody could answer or no option
matches. The alternative is every refusal under 2 replying `cancelled`.

**D7. Turn state (US2.6, SC-002, R7).** Under 2: `state_update running` sets `turn_active` and a working state;
`requires_action` sets `WaitingForPermission`; `idle {stopReason}` calls `Normalizer::turn_ended`
(`acp/normalize.rs:620`) and clears `turn_active`; `StopReason` gains `Error`, not a success (`protocol.rs:491-527`). The
`session/prompt` response records the `messageId` and does not end the turn (the task at `acp/mod.rs:1236-1261` ends it
today). `send_input` (`:1187`) skips the mid-turn refusal (`:1197-1205`) under 2. A version 2 agent that never sends
`state_update` leaves the Thread working until it exits; `idle` is never inferred.

**D8. What the agent did without asking (FR-004, R8).** Under 2 a `tool_call_update` with an unknown id creates the call.
A command or edit reported with no preceding request for that `toolCallId` is `permission.granted` with
`DecisionAuthority::ProviderNative` (`crates/tervin-core/src/events.rs:196`) and the sub "<agent> ran this without asking.
Under ACP v2 the agent runs its own commands." A `status: cancelled` update for an id Tervin denied is the denial's echo
and is not a second event.

**D9. MCP servers and resume (edge cases).** Under 2, `McpConfig::to_acp_v2` adds `type: "stdio"`; it is sent only when
the agent advertises stdio under `capabilities.session.mcp`, and otherwise the Thread notes "<name> did not advertise
stdio MCP; mcp.json's servers were not sent". `to_acp` (`crates/agent-runtime/src/mcp.rs:107`) is unchanged for 1.
Resume under 2 is `session/resume` with `replayFrom: {type: "start"}`; under 1 `session/load` stays (`acp/mod.rs:554-569`).

**D10. What the gate claims (FR-005, US2.5, R5).** One pure function, `bridge_level(protocol: Option<u32>, answered:
bool) -> CapabilityLevel`: `None` is `Partial` with US3.1's note; `Some(1)` is `Supported`; `Some(2)` is `Partial` with
US2.5's note until `answered`, then `Supported`. `discover` (`acp/mod.rs:645`) and `static_capabilities` (`:216`) return
the `None` level, which overturns the documented argument at `:209-215` (spec Decisions 2); `AcpSession::capabilities`
(`:1395`) returns the session's. `every_capability_a_runtime_declares_absent_says_why`
(`crates/tervin-app/tests/capability_surface.rs:797`) walks the four inputs. The lift from a stored record is US3's
(`reviews/us3-switch.md` E2).

Changed since R5: "spec 027's pattern", which US2.5 names, is built and is stricter than `answered`. Codex's bridge rises
when Codex confirms resolving a request Tervin decided (`codex/app_server.rs:1319-1329`); Muse's when Muse attributes a
decision to Tervin's command (`muse/mod.rs:1490-1503`). Here `answered` is Tervin's reply reaching the pipe
(`acp/mod.rs:1730-1736`). ACP has no resolved notification; the nearest evidence is the agent's own `tool_call_update` for
that id after the answer. Proposed: under 2, `answered` becomes "an update for the asked id agrees with the answer" (an
allowed call reported `in_progress` or `completed`, a denied one `cancelled` or `failed`, or no update before the turn's
`idle`); under 1, delivery stays enough, because what follows a request is Tervin's own spawn or write.

**D11. What the documents say (FR-006, T037).** `docs/AGENTS.md` "What an agent can reach" (`:858-878`) becomes: under
ACP 1 Tervin hosts file and command work and the gate covers it; under ACP 2 the agent does that work, the gate covers
what it asks about, what it does unasked is observed, and path confinement and the credential refusal hold under 1 only.
The table rows at `:15` ("The strongest permission gate … Deny actually denies") and `:18` ("a full structured
integration") and the mid-turn paragraph at `:470` each say which version they hold for. The adapter's module doc
(`acp/mod.rs:1-33`) and `static_capabilities`' doc (`:209-215`) say the same, in the commit that changes the code (T034).

**D12. Before code: re-read ACP 2.** The draft may have moved since 2026-11-04. Before T031, the v2 migration page and
schema are read again and recorded as research R15, as R13 and R14 did for MCP and the registry: `subject`'s two shapes,
`cancelled`'s meaning, `state_update`'s states, `session/resume`, `capabilities.session.mcp`, and whether 2 is still a
draft. A field that moved changes the task that reads it, not this plan's decisions, unless `subject` itself moved.

## What is not observed

- No agent has been seen answering 2. `gemini` is not on this machine's PATH (T029). The one real ACP handshake on record
  here is Muse Code 1.4.20's `muse acp`, which answers 1 (spec 003 research R4).
- Whether any ACP 2 agent keeps checks of its own after Tervin's answer, which is what `Policy` would rely on.
