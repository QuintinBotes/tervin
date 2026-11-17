# Research: Protocol currency

Phase 0 of the plan. Each decision names what the tree holds today (checked by grep or read on 2026-11-04) and what the
spec's external sources say (read by the spec author on 2026-11-04; not re-fetched here, so the field names below are as the
spec quotes them and are **unverified by this plan**).

## R1. How a session knows its version

- **Decision**: `LaunchConfig` gains `acp_protocol: Option<u32>` (serde default `None`, meaning 1). The handshake requests it;
  the answer is accepted when it equals the request, or is lower and implemented (`1` or `2`); otherwise the connection is
  closed as US1.1 already does. The accepted version is stored once on `Shared` (an `AtomicU32` beside `negotiated`,
  `crates/agent-runtime/src/acp/mod.rs:794`) and every v2 branch reads it.
- **Rationale**: the uncommitted change already refuses anything but `PROTOCOL_VERSION` (`acp/mod.rs` handshake after
  `dispatch_request(agent_method::INITIALIZE, ...)`). Generalising "equals 1" to "is in {requested} or a lower implemented
  version" is the smallest step to FR-002.
- **Alternatives**: a `ProtocolVersion` enum with trait objects per version (rejected: two branches do not earn a layer);
  a second adapter type `AcpV2Runtime` (rejected: duplicates spawn, reaping and shutdown).

## R2. What v2 removes from the client side

- **Decision**: under v2, `initialize` sends `clientCapabilities` with no `fs` and no `terminal` (a v2 constructor beside
  `ClientCapabilities::default()`, `protocol.rs:192-207`). `handle_request` (`acp/mod.rs:1605-1621`) answers any `fs/*` or
  `terminal/*` call `-32601` under v2 through its existing `other =>` arm.
- **Rationale**: US2.1; v1 behaviour is untouched.
- **Alternatives**: keep serving `fs/*` under v2 (rejected: the migration page removes them; a v2 agent would not call them).

## R3. Reading a v2 permission request

- **Decision**: `PermissionRequest` (`protocol.rs:411-421`) gains `cwd: Option<String>` and a `placed: bool`.
  `parse_permission_request` reads, in order: `subject.type == "command"` (command into `raw_input.command`, `cwd` kept);
  `subject.type == "tool_call"` (title, kind, rawInput from `subject.toolCall`); v1 `params.toolCall`; otherwise
  `placed = false`. `handle_permission` (`acp/mod.rs:1626`) uses `rules_engine::classify(command, subject_cwd_or_session_cwd)`
  and, for `placed = false`, `RiskAssessment::unclassifiable` (`crates/tervin-core/src/risk.rs:126`) plus a
  `runtime.unclassified` event carrying the raw params (the normalizer already emits `EventPayload::RuntimeUnclassified`,
  `acp/normalize.rs:286`). Under v1 the fallback to `params` (`protocol.rs:441`) stays, so nothing v1 changes.
- **Rationale**: today an unplaceable request becomes `benign()` (`acp/mod.rs:1644`), which is FR-003's defect.
- **Re-read 2026-11-16**: that is the timeline's copy of the risk. The decision is the arbiter's, which rates
  `"<kind> <summary>"` as a shell line (`crates/tervin-app/src/state.rs:2584-2625`) unless the runtime is Muse; see
  `reviews/us2-gate.md` D5.
- **Alternatives**: refuse unplaceable requests outright (rejected: the agent waits; refusing hides what it asked).

## R4. `cancelled` under v2

- **Decision**: under v2, `ArbiterDecision::Unanswered` and the existing "no matching option" path reply
  `{outcome: {outcome: "cancelled"}}`; `Deny` keeps picking the reject option. Under v1 nothing changes
  (`acp/mod.rs:1672-1728`). Whether the sheet's Stop arrives as `Deny` is unverified (plan open question 4). Settled 2026-11-16: it does
  (`ApprovalSheet.tsx:651-653`, `commands.rs:3023`, `state.rs:2749`), and under ACP's `wait: None` `Unanswered` is
  rare, so this rule sends a person's Stop as the reject option; `reviews/us2-gate.md` D6.
- **Rationale**: v2 defines `cancelled` as "do not proceed"; v1 already uses it only when no option matches.

## R5. `native_permission_bridge` per observation

- **Decision**: one pure function in `acp/mod.rs`, `bridge_level(protocol: Option<u32>, answered: bool) -> CapabilityLevel`:
  `None` (no session observed) is `Partial` with US3.1's note; `Some(1)` is `Supported`; `Some(2)` is `Partial` with US2.5's
  note until `answered`, then `Supported`. `AcpRuntime::discover` (`acp/mod.rs:645`) returns `bridge_level(None, false)`;
  `AcpSession::capabilities` (`:1395`) returns the session's level; `agents_discovery` (`crates/tervin-app/src/commands.rs:3458`)
  lifts a discovery whose `protocol.seen.<runtime_id>` record has `family == acp` and `first_answer_at` to the level for that
  record. `static_capabilities` keeps `Supported` for the registry walk only if the review accepts that; default is to have
  `static_capabilities` return the `None` level too, so nothing pre-session claims a gate.
- **Rationale**: the downgrade lives in `agent-runtime`, so the honest answer does not depend on the app remembering to
  overlay; the app only ever raises on a record. `capability_surface.rs:797` walks the three outputs of `bridge_level`.
- **Alternatives**: the app overlays `Partial` (the spec's wording, US3.1). Rejected as the default because the app would
  need to know which runtime ids are ACP; the registry knows this only by the `-acp` suffix rule
  (`crates/agent-runtime/src/registry.rs:240`). The observable result is the same.

## R6. Where the observation is recorded

- **Decision**: `SessionMetadata` (`crates/agent-runtime/src/runtime.rs:384`) gains `protocol: Option<ProtocolSeen>`, set by the
  ACP handshake (and `first_answer_at` set in `handle_permission` on the first answered request). `register_launched_thread`
  (`commands.rs:4971`), which both `thread_start` (`:4799`) and the Task launch (`crates/tervin-app/src/work.rs:4121`) call,
  writes `protocol.seen.<runtime_id>` as JSON through `Store::kv_set` after launch; its event-drain loop rewrites the record
  when the first `permission.granted` or `permission.denied` with `authority: tervin` arrives for that Thread. Claude Code's
  record comes from `runtime_version` (`crates/agent-runtime/src/claude/normalize.rs:396`); `tervin mcp` writes its own
  `protocol.seen.tervin-mcp` from the client's requested version.
- **Rationale**: `kv` needs no schema change; one writer per family.
- **Alternatives**: a `protocol_seen` table (rejected: schema change and a review for no gain).

## R7. v2 turn state

- **Decision**: `parse_session_update` (`protocol.rs:297`) gains `state_update` (`running`, `requires_action`, `idle` with
  `stopReason`, which gains `error` in `StopReason::parse`, `protocol.rs:501`). Under v2: `running` sets `turn_active` and the
  Thread to a working state; `requires_action` to `WaitingForPermission`; `idle` calls `Normalizer::turn_ended`
  (`acp/normalize.rs:620`) and clears `turn_active`. The `session/prompt` response under v2 only records the `messageId`
  acknowledgement; it does not call `turn_ended` (today it does, in the task spawned at `acp/mod.rs:1236`). `send_input` (`:1187`) does not
  refuse under v2 (`:1197-1205`, the refusal, stays for v1).
- **Rationale**: US2.6 and the edge case "idle is never inferred from the prompt response".

## R8. v2 tool calls and observed actions

- **Decision**: under v2 a `tool_call_update` whose id is unknown creates the call (upsert). A command or edit reported with
  no preceding `session/request_permission` for that `toolCallId` is emitted as `permission.granted` with
  `authority: ProviderNative` (`crates/tervin-core/src/events.rs:196`) and the sub "<agent> ran this without asking. Under ACP
  v2 the agent runs its own commands." A `status: cancelled` update after a Tervin denial for the same id is dropped as the
  denial's echo.
- **Rationale**: D:1352's `observed` row; FR-004.

## R9. HMAC for `requestState` without a new crate

- **Decision**: HMAC-SHA256 written over `sha2` (RFC 2104, a few lines) with an RFC 4231 test vector as its unit test; the key
  is 32 bytes from two `uuid::Uuid::new_v4()` values (122 random bits each) created once per `tervin mcp` process.
- **Rationale**: Constitution VIII; `sha2` and `uuid` are already `tervin-app` dependencies.
- **Alternatives**: add the `hmac` crate (rejected: a dependency change for a dozen lines; not in `Cargo.lock`).

## R10. The registry read

- **Decision**: `crates/agent-runtime/src/acp/registry.rs` holds `REGISTRY_URL`, `parse_index(&str)` and
  `read_index() -> Result<RegistryRead>` using the crate's `reqwest` with a timeout. It joins `OUTBOUND`
  (`crates/tervin-app/tests/nothing_leaves_this_machine.rs:189`) with `constructs: &["reqwest"]`, and `SECURITY.md`'s count
  moves from "Nine" to "Ten" (`SECURITY.md:140`; the test's `NUMERAL` array, `:689`, ends at "Nine", so this site extends
  it). Corrected 2026-11-16: the plan counted six sites; other specs had added three by then.
- **Rationale**: one site, one file, no new dependency.
- **Note**: the filename `registry.rs` already exists as `crates/agent-runtime/src/registry.rs` (the `RuntimeRegistry`).
  `docs.cratemap.test.ts:224-255` matches by file name, and `docs/ARCHITECTURE.md` does not contain `registry.rs` today, so
  the new module must be named there with its directory.

## R11. MCP dual-era

- **Decision**: `handle` (`crates/tervin-app/src/mcp_server.rs:328`) decides per request: a request whose `params._meta`
  carries `io.modelcontextprotocol/protocolVersion` is modern; anything else is legacy. Legacy keeps today's answers.
  Modern adds `server/discover`, `resultType`, `ttlMs`, `cacheScope`, `-32022`, and answers `ping` `-32601`.
  `PROTOCOL_VERSION` becomes `LEGACY_PROTOCOL_VERSION = "2025-06-18"` and `PROTOCOL_VERSION = "2026-07-28"`.
- **Rationale**: the spec quotes the 2026-07-28 changelog allowing one stdio process to serve both.

## R12. Live Gemini

- **Decision**: `TERVIN_LIVE_ACP=1` gates one test in `acp_session.rs`; it resolves `gemini` through
  `tervin_core::binaries` and returns early naming `Located`'s arm (`crates/tervin-core/src/binaries.rs:87-98`) when absent.
- **Unverified**: which version Gemini 0.56.0 negotiates; whether `--acp` is accepted by the installed build (the spec read
  `gemini --help`; this plan did not run it).

## R13. MCP 2026-07-28, as read for US4 (2026-11-15)

Re-read from the primary source before code, because R11 above rests on the spec's quotation.
Each page fetched as Markdown on 2026-11-15:

- `https://modelcontextprotocol.io/specification/2026-07-28/changelog.md`: no `initialize`; every
  request carries `io.modelcontextprotocol/protocolVersion` and `io.modelcontextprotocol/clientCapabilities`
  in `_meta`; servers MUST implement `server/discover`; `ping` removed; every result carries
  `resultType`; `tools/list` requires `ttlMs` and `cacheScope`; `UnsupportedProtocolVersion` renumbered
  to `-32022`. Its previous revision is `2025-11-25`, not the `2025-06-18` this server speaks; the
  legacy half keeps `2025-06-18`, which is what it was observed answering.
- `.../basic/versioning.md`: the `-32022` example (`data: {supported, requested}`, requested
  `1900-01-01`); "A dual-era server MAY serve both eras concurrently on the same endpoint or process";
  a request carrying modern `_meta` is served statelessly and `initialize` selects legacy semantics.
- `.../server/discover.md`: the `DiscoverResult` example (`resultType`, `supportedVersions`,
  `capabilities`, `_meta["io.modelcontextprotocol/serverInfo"]`, `ttlMs`, `cacheScope`).
- `.../basic/transports/stdio.md` "Backward Compatibility": a dual-era client probes with
  `server/discover` and falls back to `initialize` on any non-modern error, which is why a legacy
  `server/discover` (no `_meta`) stays `-32601`.
- `https://raw.githubusercontent.com/modelcontextprotocol/modelcontextprotocol/main/schema/2026-07-28/schema.ts`:
  `RequestMetaObject` (protocolVersion and clientCapabilities required), `Result.resultType`,
  `CacheableResult` (`ttlMs >= 0`, `cacheScope: "public" | "private"`), `DiscoverResult`,
  `UnsupportedProtocolVersionError`, `UNSUPPORTED_PROTOCOL_VERSION = -32022`.

Deviation from `contracts/mcp-dual-era.md`: a request whose `_meta` names `2025-06-18` is served under
legacy rules rather than refused, since that version is in `supportedVersions`. Not observed: no modern
MCP client was run against `tervin mcp`; the tests speak the schema's own shapes over the real binary.

## R14. The ACP registry and the two known agents, as read for US5 (2026-11-15)

- `https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json`, fetched 2026-11-15 (HTTP 200,
  `last-modified: Sun, 15 Nov 2026 09:29:08 GMT`), copied verbatim to
  `crates/agent-runtime/tests/fixtures/acp_registry_2026-11-15.json`. `{version: "1.0.0", agents: [46],
  extensions: []}`. Two corrections to `data-model.md` and the spec's Context: `distribution` is an
  object that may carry **several** kinds at once (`claude-acp` has `binary` and `npx`), not one
  tagged variant; and a `binary` platform's `sha256` is optional (`cursor` has none). Ten entries
  carry no `repository`. Platforms seen: `darwin-aarch64`, `darwin-x86_64`, `linux-aarch64`,
  `linux-aarch64-musl`, `linux-x86_64`, `linux-x86_64-musl`, `windows-aarch64`, `windows-x86_64`.
- `gemini` 0.68.0: `npx {package: "@google/gemini-cli@0.68.0", args: ["--acp"]}`.
- `claude-acp` 0.107.0: `npx {package: "@agentclientprotocol/claude-agent-acp@0.107.0"}` and binary
  `cmd: "./claude-agent-acp"`. `https://registry.npmjs.org/@agentclientprotocol%2Fclaude-agent-acp/0.107.0`
  names its bin `claude-agent-acp`, and `https://registry.npmjs.org/@zed-industries%2Fclaude-code-acp/latest`
  (0.16.2) is deprecated: "This package has been renamed to @agentclientprotocol/claude-agent-acp". So
  the bridge's binary name moves with its hint; FR-007 named only the hint.
- Not observed: `gemini` is not on this session's PATH, so `--acp` was not run; the registry is the
  source for the flag.

## Review (2026-11-05, adversarial, Codex, read-only, of the landed US1 diff)

- **High, fixed.** The reader dispatched agent requests before the handshake check ran, so a
  `session/request_permission` sent straight behind a `protocolVersion: 2` answer reached the gate
  read as v1. With the guard disabled, the fake agent's `rm -rf side` request was answered
  `selected` / `once`. `Shared::negotiated` now refuses every request until `initialize` answered
  1. Test: `a_request_behind_a_refused_version_is_never_judged`.
- **Medium, fixed.** `first_answer_at` was set even when the reply could not be written. `respond`
  now returns whether it reached the pipe, and only a delivered answer is recorded.
- Checked and not problems: ordinary RPC error text and the stderr enrichment are unchanged; a
  missing `protocolVersion` is refused; the child is still reaped on the refusal path.
