# Implementation Plan: Protocol currency (ACP v2, MCP 2026-07-28, the ACP registry)

**Branch**: `033-protocol-currency` | **Date**: 2026-11-04 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/033-protocol-currency/spec.md`, checked against the working tree on
`v3-p4-models` at `f4d0a10` plus the uncommitted US1.1 and US1.2 change (`git diff` on `crates/agent-runtime/src/acp/mod.rs`,
`acp/protocol.rs`, `tests/acp_session.rs`, `docs/AGENTS.md`).

## Summary

Tervin speaks ACP 1 and MCP 2025-06-18 today. This feature (1) refuses any ACP version Tervin does not implement before a
session starts (US1.1 and US1.2 are done) and records the negotiated version as an observation (US1.3); (2) implements ACP 2
behind a per-profile request, where the gate covers what the agent asks about and everything else is drawn as observed (US2);
(3) draws each agent's protocol in Settings as observed, never configured (US3); (4) makes `tervin mcp` dual-era and adds an
MRTR consent step to spec 014's `tervin_memory_append` (US4); (5) reads the ACP registry on one button press to fill the
existing Add form (US5). The approach reuses what exists: the ACP adapter's one `Conn`, the workspace store's `kv` table, the
existing `agents_save_profiles` IPC, `reqwest` already in `agent-runtime`, `sha2` already in `tervin-app`, and the fake Python
agent over a real pipe in `acp_session.rs`.

## Technical Context

**Language/Version**: Rust (MSRV 1.82 per `Cargo.toml`), TypeScript with React 19 (`ui/`).

**Primary Dependencies**: tokio, serde_json, `reqwest` 0.12 (already in `crates/agent-runtime/Cargo.toml:35`), `sha2` 0.11
(already in `crates/tervin-app/Cargo.toml`), `uuid` (already in `tervin-app`). No new crate (research R9).

**Storage**: workspace store `kv` table (`Store::kv_set`/`kv_get`, `crates/block-engine/src/store.rs:2481-2497`), keys
`protocol.seen.<runtime_id>`; `agents.toml` via `AgentProfile` (`crates/agent-runtime/src/profile.rs:93`). No SQLite schema
change.

**Testing**: `cargo test --workspace --no-fail-fast` (real pipe to a Python fake agent in
`crates/agent-runtime/tests/acp_session.rs`; real `tervin` binary over stdin and stdout in a new
`crates/tervin-app/tests/mcp_wire.rs`), `pnpm exec vitest run --maxWorkers=4` (jsdom tests under
`ui/src/surfaces/settings/`), `pnpm lint`, `pnpm typecheck`. Live: `TERVIN_LIVE_ACP=1` (new) for `gemini --acp`.

**Target Platform**: macOS (the only exercised platform).

**Project Type**: desktop app (Tauri host plus React webview) with a Rust workspace of eleven crates.

**Performance Goals**: none new. The registry read is one `GET` on a button press; the protocol record is one `kv_set` per
session start and one per first answered request.

**Constraints**: the honesty rule (Constitution I); real-thing testing (II); one outbound site added and named (III); the
gate's claims change, so a plan and an adversarial Codex review precede code (IV); `tervin-core` vocabulary changes only if
needed (none planned); the ACP v2 draft may move (spec Assumptions).

**Scale/Scope**: three crates touched in Rust (`agent-runtime`, `tervin-app`, docs), one Settings file and `api.ts` in the UI.

## Constitution Check

*GATE: checked before Phase 0 and again after Phase 1.*

| Principle | Status | How this plan meets it |
| --- | --- | --- |
| I Honesty | Pass | Discovery's `native_permission_bridge` drops to `Partial` until a session on this machine answered a request (R5); v2 sessions are `Partial` until the first answer; a refused version is a sentence, not a silent retry; nothing in the UI names a version the agent did not answer. Owner decision 2 is flagged because it overturns `acp/mod.rs:197-202`. |
| II Real-thing testing | Pass | Every ACP behaviour is asserted on the fake agent over a real pipe; MCP on the real `tervin` binary over real stdio; registry parsing on a fixture copied from the live index (copy step is a task); live Gemini behind `TERVIN_LIVE_ACP=1`. |
| III Consent | Pass | Registry: one `GET`, on a button, URL on the button; joins `OUTBOUND` and `SECURITY.md`. A picked entry fills a form and adds nothing; a `binary` entry downloads nothing; `env` is shown, never applied. |
| IV Gate integrity | Pass with review tasks | FR-002 to FR-005 (approvals path and the gate's claims), the `acp_registry_read` IPC, the "Request ACP 2" switch and FR-009 MRTR each get a "write a plan and request an adversarial Codex review" task before their code. No rules-engine policy, ledger seal, SQLite schema or shell hook changes. |
| V Out-of-process | Pass | Nothing in process; agents and MCP clients stay processes over pipes. |
| VI Host neutrality | Pass | The protocol record is per `runtime_id`; no crate below `tervin-app` learns which agent is running. |
| VII One list | Pass | `OUTBOUND` and `SECURITY.md` move together; `ipc.registered.test.ts` gets its `invoke()` caller in the same task; `docs.cratemap.test.ts` gets `acp/registry.rs` named in `docs/ARCHITECTURE.md` in the same task; `capability_surface.rs` walks the new levels. |
| VIII Smallest change | Pass | No version abstraction beyond a `u32` and two branches; `kv` instead of a table; existing `agents_save_profiles` instead of a new IPC for the switch; HMAC from `sha2` instead of a new crate. |

Post-design re-check: unchanged. No Complexity Tracking entry.

## Open questions (carried from the spec, with the default it states)

1. **Default requested ACP version** (spec Decisions 1). Default: stays 1; an agent opts in to 2 per profile.
2. **Discovery bridge drops to `Partial` for every ACP agent until observed** (Decisions 2). Default: written as the spec says.
3. **Design gaps** (Decisions 3, ruling 4): the Advanced › Agents protocol row with three pills, and the registry picker.
   Default: composed from D:283-298 and the pills of D:1427, D:1430 and D:1466 with `pillGlow: "none"`.
4. The spec carries no `[NEEDS CLARIFICATION]` marker. Questions this plan adds, each with the default used here:
   - **Which decision is "Stop on the sheet"?** The app's arbiter returns `Deny` for a denied held answer
     (`crates/tervin-app/src/state.rs:2694`) and `Unanswered` for a timeout (`:2734`); a dismissal has no variant of its own
     (unverified whether the sheet's Stop maps to `Deny`). Default: under v2, `Unanswered` and a request whose options hold no
     matching kind reply `cancelled`; `Deny` picks the reject option, as today.
   - **`protocol.seen.*` is writable from the webview**: `settings_set` (`crates/tervin-app/src/commands.rs:6538-6546`) writes
     any key. Default: the adversarial review in T020 decides whether `settings_set` refuses the `protocol.seen.` prefix; that
     refusal is an IPC change and stays behind the review.
   - **SC-001 test name**: the landed test is `an_agent_that_answers_another_protocol_version_is_disconnected_before_a_session`,
     not the spec's `a_version_tervin_did_not_ask_for_closes_the_connection_before_any_session`. Default: keep the landed name
     and amend SC-001 when the spec is next touched.

## Dependencies on other specs (verified absent from the tree)

- **Spec 030 FR-001** `Capabilities.steer`: `grep -n steer crates/tervin-core/src/capability.rs` is empty. US2.6's steer
  declaration waits for it; the composer sentence and the v2 send path do not.
- **Spec 014 FR-005** `tervin_memory_append`: no match under `crates/`. US4.4-5 (FR-009) wait for it.
- **Spec 003 US1.5** (Muse fingerprint) and **spec 027 FR-010** (Codex app-server contract): neither is in the tree. US3.4's
  Muse and Codex rows wait for them; the Claude Code and `tervin mcp` rows do not.
- **Spec 010** draws the D:910 and D:1115 Runtime rows; no `Runtime` row exists in `ui/src` today. Until it lands, US1.3's
  sentence is drawn in the Thread panel beside `CapabilityStrip` (`ui/src/components/ThreadPanel.tsx:1061`) and spec 010 reads
  the same formatter.
- **Spec 016 E1** (the Advanced panel): not built; Settings has an `Agents` section (`SettingsSurface.tsx:74`). US3 rows go in
  `AgentsSection` (`ui/src/surfaces/settings/agents.tsx:29`) and move with it.

## Project Structure

### Documentation (this feature)

```text
specs/033-protocol-currency/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── acp-version-handling.md
│   ├── mcp-dual-era.md
│   └── ipc-acp-registry-read.md
└── tasks.md
```

### Source Code (repository root)

```text
crates/agent-runtime/
├── src/acp/mod.rs            # handshake, per-session version, v2 request routing, state_update, bridge level
├── src/acp/protocol.rs       # constants, ClientCapabilities per version, v2 permission subject, state_update parse
├── src/acp/normalize.rs      # v2 turn state, observed tool_call_update
├── src/acp/registry.rs       # NEW: registry index parse and one GET
├── src/mcp.rs                # to_acp with `type` under v2
├── src/runtime.rs            # LaunchConfig.acp_protocol, SessionMetadata.protocol, ProtocolSeen
├── src/profile.rs            # AgentProfile.acp_protocol
└── tests/acp_session.rs, tests/fixtures/acp_registry_2026-11-04.json (NEW)
crates/tervin-app/
├── src/commands.rs           # launch sites, protocol.seen writes, discovery lift, acp_registry_read
├── src/lib.rs                # generate_handler! entry
├── src/mcp_server.rs         # dual-era, server/discover, MRTR
└── tests/mcp_wire.rs (NEW), tests/capability_surface.rs, tests/nothing_leaves_this_machine.rs
ui/src/lib/api.ts
ui/src/surfaces/settings/agents.tsx (+ settings.protocol.dom.test.tsx, settings.acpregistry.dom.test.tsx, NEW)
ui/src/components/ThreadPanel.tsx
docs/AGENTS.md, docs/ARCHITECTURE.md, SECURITY.md, docs/superpowers/TODO.md
```

**Structure Decision**: existing crate layout; one new Rust module (`acp/registry.rs`), one new Rust integration test file,
two new UI test files. The fetch lives in `agent-runtime` because `reqwest` is already a dependency there and `OUTBOUND` keys
sites by file.

## Phases

- **Phase 0** (research.md): decisions R1 to R12.
- **Phase 1** (data-model.md, contracts/, quickstart.md): `ProtocolSeen`, `RegistryEntry`, the two new fields; the ACP version
  contract, the MCP dual-era contract, the IPC contract.
- **Phase 2** (tasks.md): by user story, test tasks first, review tasks before gated code.

## Complexity Tracking

None.
