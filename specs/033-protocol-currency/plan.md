# Implementation Plan: Protocol currency (ACP v2, MCP 2026-07-28, the ACP registry)

**Branch**: `033-protocol-currency` | **Date**: 2026-11-04 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/033-protocol-currency/spec.md`, checked against the working tree on
`v3-p4-models` at `4a5c3a9` plus the uncommitted US1.1 and US1.2 change (`git diff` on `crates/agent-runtime/src/acp/mod.rs`,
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

## Deferred out of 033: ACP 2 and the version switch (the coordinating session's decision, 2026-11-16)

After two design rounds on each of its three surfaces (`reviews/*-review-round{1,2}.md`, round 2 recorded at `dc53b498`),
the coordinating session, which holds this spec's architecture decisions, took **ACP 2 support (US2) and the version-2
switch with its protocol record (US3)** out of 033. This overrides the parts of this plan, `research.md`, `data-model.md`
and `contracts/` that describe them; they stay as the record of what was planned.

- **Reason.** ACP 2 was a draft then (in Preview, not frozen, since 2026-11-20; re-read 2026-12-22, `tasks.md`): the spec's own Context reads it so from the migration and updates pages on 2026-11-04. No
  agent Tervin can run speaks it: Muse Code 1.4.20, the one real ACP handshake on record on this machine, speaks ACP 1
  (spec 003 research R4). The spec's own input says nothing is claimed until observed against a real peer, and
  `CLAUDE.md`'s testing standard says to test against the real thing, so US2 and US3 could only be built against a
  document. Two review rounds have each found P1s in surfaces that would be built that way (ACP 2 gate round 2 N1;
  protocol record round 2 N1 and N2).
- **Unblocks when** ACP 2 is published as stable and an installable agent speaks it. The coordinating session then
  re-plans from round 2's findings, which stay on record as the starting point: `reviews/acp-v2-gate-review-round2.md`
  against `reviews/us2-gate.md`, and `reviews/protocol-record-review-round2.md` against `reviews/us3-switch.md`.
- **Tasks.** Every US2 and US3 task in `tasks.md` is marked "[DEFERRED: ACP 2 is in Preview, not frozen, and no agent has been seen speaking it; unblocks
  when one does; the coordinating session re-plans from reviews/*-round2.md]", and so is T003, whose field exists only to
  request 2 and whose first reader is US2's T034.
- **Documents.** `docs/AGENTS.md` keeps T011's paragraph, which says Tervin reads ACP version 1 only. The ACP 2 rewrite
  D11 planned (T037) is deferred with US2, so nothing in the guide claims ACP 2.

What 033 keeps and builds:

1. **Two ACP 1 defects the ACP 2 reviews found in today's code** (T068, T069), built as `reviews/us2-gate.md` D4, D5 and
   D6 describe them for version 1, which both rounds accepted as fixes: no option is selected unless its kind is exactly
   the once-only kind the decision calls for, so an option with no kind (read as `allow_once` at `protocol.rs:460`) or a
   standing one is never sent; and an unanswered request is no longer recorded as `permission.denied`.
2. **T066**, the arguments `agents_add_acp` passed twice on a launch in the same app session. Registry round 2: GO, on
   the condition that its test builds the spec and profile through the production code and observes the launched argv.
3. US1 and US4's dual-era half, landed before. T058 and T060 stay deferred to spec 048, with registry round 2's
   corrections written into `reviews/us5-registry.md` F7 and F9 now.
4. **T070**, an agent added in Settings after a restart (code review round 1's P1, #213). After code review round 2
   (`code-review-round2.md`) the coordinating session decided, on 2026-11-17: a saved profile whose runtime id is a
   built-in ACP adapter's and whose binary is not a program that built-in launches is refused before anything is
   spawned, decided by the profile's shape and not its name, because the built-in would append its own arguments to a
   program it does not run. The sentence says what the profile is and what to do, and claims no history. A profile with
   the built-in's own binary still launches. Add keeps refusing a built-in's name. And for T066, `launch_thread`'s body
   after it reads the profile is one call into a function the argv test also calls, holding the launch's assembly and
   the adapter's invocation with nothing of `launch_thread`'s between them. Code review rounds 3 to 5 each found one
   more spelling on which the launch paths read a profile's `binary` differently (a trailing space, a blank, a file
   named " " that the Task preview found on PATH). After round 5 the coordinating session decided, on 2026-11-17, to
   read the binary once, at the boundary: `ProfileConfig` trims every profile's `binary` when it reads `agents.toml`
   and when Settings saves profiles, and on a built-in ACP id a blank one becomes that built-in's own program. The
   Thread, the Task preview and the Task assembly are then handed one value, and the built-in check compares it as it
   is. A blank binary on any other runtime stays blank, because an endpoint profile has none.

## Technical Context

**Language/Version**: Rust (MSRV 1.82 per `Cargo.toml`), TypeScript with React 19 (`ui/`).

**Primary Dependencies**: tokio, serde_json, `reqwest` 0.12 (already in `crates/agent-runtime/Cargo.toml:37`), `sha2` 0.11
(already in `crates/tervin-app/Cargo.toml`), `uuid` (already in `tervin-app`). No new crate (research R9).

**Storage**: workspace store `kv` table (`Store::kv_set`/`kv_get`, `crates/block-engine/src/store.rs:2501-2520`), keys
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
| I Honesty | Pass | Discovery's `native_permission_bridge` drops to `Partial`, and in 033 no stored record raises it (`reviews/us3-switch.md` E2, after its first review round: the lift R5 described is deferred); v2 sessions are `Partial` for their whole life, and `Unsupported` once the agent reports running an action Tervin refused (`reviews/us2-gate.md` D10, after its first review round); a refused version is a sentence, not a silent retry; nothing in the UI names a version the agent did not answer. Owner decision 2 is flagged because it overturns `acp/mod.rs:197-202`. |
| II Real-thing testing | Pass | Every ACP behaviour is asserted on the fake agent over a real pipe; MCP on the real `tervin` binary over real stdio; registry parsing on a fixture copied from the live index (copy step is a task); live Gemini behind `TERVIN_LIVE_ACP=1`. |
| III Consent | Pass | Registry: one `GET` with no proxy, redirect or retry, on a button that names the host, a boundary the window's own code holds and the row says so (`reviews/us5-registry.md` F1 to F7, after its first review round); joins `OUTBOUND` and `SECURITY.md` in the commit that ships the button (F8). A picked entry fills a form and adds nothing; a `binary` entry downloads nothing; an entry with `env` is shown and not filled. |
| IV Gate integrity | Pass with review tasks | FR-002 to FR-005 (approvals path and the gate's claims), the `acp_registry_read` IPC, the "Request ACP 2" switch and FR-009 MRTR each get a "write a plan and request an adversarial Codex review" task before their code. No rules-engine policy, ledger seal, SQLite schema or shell hook changes. |
| V Out-of-process | Pass | Nothing in process; agents and MCP clients stay processes over pipes. |
| VI Host neutrality | Pass | The protocol record is per `runtime_id`; no crate below `tervin-app` learns which agent is running. |
| VII One list | Pass | `OUTBOUND` and `SECURITY.md` move together; `ipc.registered.test.ts` gets its `invoke()` caller in the same task; `docs.cratemap.test.ts` gets `acp/registry.rs` named in `docs/ARCHITECTURE.md` in the same task; `capability_surface.rs` walks the new levels. |
| VIII Smallest change | Pass | No version abstraction beyond a `u32` and two branches; `kv` instead of a table, which is why no record is capability evidence; consent to version 2 enforced in the existing `agents_save_profiles`, with the one new command that issues its token (`agents_confirm_acp2`) deferred to the control that calls it; HMAC from `sha2` instead of a new crate. |

Post-design re-check: unchanged. No Complexity Tracking entry.

## Open questions (carried from the spec, with the default it states)

1. **Default requested ACP version** (spec Decisions 1). Default: stays 1; an agent opts in to 2 per profile.
2. **Discovery bridge drops to `Partial` for every ACP agent until observed** (Decisions 2). Default: written as the spec says.
3. **Design gaps** (Decisions 3, ruling 4): the Advanced › Agents protocol row with three pills, and the registry picker.
   Default: composed from D:283-298 and the pills of D:1427, D:1430 and D:1466 with `pillGlow: "none"`.
4. The spec carries no `[NEEDS CLARIFICATION]` marker. Questions this plan adds, each with the default used here:
   - **Which decision is "Stop on the sheet"?** The app's arbiter returns `Deny` for a denied held answer
     (`crates/tervin-app/src/state.rs:2749`) and `Unanswered` for a timeout (`:2750`); a dismissal has no variant of its own.
     Settled on the 2026-11-16 re-read: the sheet's deny button resolves `Deny`
     (`ui/src/components/ApprovalSheet.tsx:651-653`, `crates/tervin-app/src/commands.rs:3023`), and with ACP's `wait: None`
     (`acp/mod.rs:1123`) `Unanswered` reaches the adapter only when the hold is dropped. Decided after the first review
     round (`reviews/us2-gate.md` D6): under v2 every refusal, a person's Stop, a deny rule and no answer, replies
     `cancelled`, and the three stay distinct in the audit and the ledger; no reject option is picked under v2.
   - **`protocol.seen.*` is writable from the webview**: `settings_set` (`crates/tervin-app/src/commands.rs:7626-7633`) writes
     any key. Decided after the first review round (`reviews/us3-switch.md` E3): `settings_set` refuses the
     `protocol.seen.` prefix, a record carries its writer or is read as absent, and no `kv` record is capability
     evidence. The refusal is an IPC change and stays behind the second round.
   - **SC-001 test name**: the landed test is `an_agent_that_answers_another_protocol_version_is_disconnected_before_a_session`,
     not the spec's `a_version_tervin_did_not_ask_for_closes_the_connection_before_any_session`. Default: keep the landed name
     and amend SC-001 when the spec is next touched.

## Dependencies on other specs (verified absent from the tree)

- **Spec 030 FR-001** `Capabilities.steer`: `grep -n steer crates/tervin-core/src/capability.rs` is empty. US2.6's steer
  declaration waits for it; the composer sentence and the v2 send path do not.
- **Spec 014 FR-005** `tervin_memory_append`: landed on 2026-12-10 (`7599689a`), and US4.4-5 (FR-009) on 2026-12-22.
- **Spec 003 US1.5** (Muse fingerprint) and **spec 027 FR-010** (Codex app-server contract): neither was in the tree on
  2026-11-04. Both landed by 2026-11-16 and neither leaves a value a Settings row can read (see the re-read below), so
  US3.4's Muse and Codex rows still wait; the Claude Code and `tervin mcp` rows do not.
- **Spec 010** draws the D:910 and D:1115 Runtime rows; no `Runtime` row exists in `ui/src` today. Until it lands, US1.3's
  sentence is drawn in the Thread panel beside `CapabilityStrip` (`ui/src/components/ThreadPanel.tsx:279`, under `CapabilityStrip` at `:1092`) and spec 010 reads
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
└── tests/acp_session.rs, tests/fixtures/acp_registry_2026-11-15.json (landed)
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

## Re-read, 2026-11-16 (after specs 027, 003 and 029 merged, at `e5e12e4`)

The tasks now cite the tree at `e5e12e4`; `spec.md` keeps the citations it was written against (`4a5c3a9`). No 033 task
was done by the merged specs. What they changed:

1. **Two answer rules now exist where this plan assumed one.** `ArbiterRequest.answering` (`runtime.rs:605-607`,
   `tervin_core::Answering`, `risk.rs:142-155`) came with 027: `HumanOnce` where Tervin's answer is the runtime's
   decision, which Codex and Muse use (`docs/ARCHITECTURE.md:840`, `:870`); ACP passes `Policy` (`acp/mod.rs:1124`).
   Under ACP 2 Tervin's answer is the agent's decision, and nothing of Tervin's checks what follows. The plan did not
   say which ACP 2 uses: `reviews/us2-gate.md` D5.
2. **A request that is not a command line has a rating route.** `RulesEngine::evaluate_subject` and
   `classify::Subject` (`policy.rs:545`, `classify.rs:2556`) came with 003; the arbiter takes it for Muse only
   (`state.rs:2594`). Every other request is rated as a shell line `"<tool> <summary>"`, which for an ACP request with no
   command is a program named after its kind, Low, allowed under `Policy` (the comment at `acp/mod.rs:1656-1665` says
   so). Under 1 Tervin's own file and terminal gates follow; under 2 nothing does. Research R3 rated only the timeline's
   copy: `reviews/us2-gate.md` D5.
3. **"Spec 027's pattern" (US2.5) is built, and stricter than R5.** Codex's bridge rises when Codex confirms resolving
   a request Tervin decided (`codex/app_server.rs:1319-1329`), Muse's when Muse attributes a decision to Tervin
   (`muse/mod.rs:1490-1503`); R5's `answered` is Tervin's reply reaching the pipe (`acp/mod.rs:1730-1736`).
   `reviews/us2-gate.md` D10.
4. **Muse speaks ACP 1.** Spec Context (b) said `muse acp` was not in the installed build; spec 003's research R4
   recorded Muse Code 1.4.20 answering `initialize` with `protocolVersion: 1` over a real pipe, with
   `sessionCapabilities.resume` and `mcpCapabilities {http, sse: false}`. It is the one real ACP handshake on record on
   this machine. Registering it as an ACP agent is spec 003's T044, not this spec's.
5. **`ProtocolSeen` was not filled by 003 or 027.** It holds `acp` and `mcp` and no `agent_version` or `fingerprint`
   (`runtime.rs:440-465`); Codex and the local adapter set `protocol: None`, Muse sets nothing. T046 is re-scoped to
   that.
6. **The outbound count is nine.** `SECURITY.md:140` says "Nine, as of this writing" and `NUMERAL` ends at "Nine"
   (`nothing_leaves_this_machine.rs:689`); the registry read makes ten, not seven (T058, research R10).
7. **`reqwest` sends no `User-Agent` and keeps no cookies.** reqwest 0.12.28's default client sets only `Accept: */*`
   (`async_impl/client.rs:286` in the registry source), and `agent-runtime` builds it without the `cookies` feature
   (`Cargo.toml:37`). `reviews/us5-registry.md` said otherwise and is corrected.
8. **`docs/AGENTS.md` moved.** "What an agent can reach" is `:858-878`, the mid-turn paragraph `:470`, the table rows
   `:15` and `:18`; there is no "Add an ACP agent" section, only the row at `:18`.

The three design reviews, each with a written plan and briefs the coordinating session ran:

| Review | Plan | Rounds | Outcome |
| --- | --- | --- | --- |
| ACP 2 under the gate | `reviews/us2-gate.md` | round 1: `docs/superpowers/plans/2026-11-16-033-review-brief-acp-v2-gate.txt`, `reviews/acp-v2-gate-review-round1.md` (NO-GO); round 2: `docs/superpowers/plans/2026-11-16-033-review-brief-acp-v2-gate-round2.txt`, `reviews/acp-v2-gate-review-round2.md` (NO-GO) | Deferred out of 033 (above): T003, T016 to T038, T064, T065. Its version 1 fixes are T068 and T069 |
| The protocol record and the switch | `reviews/us3-switch.md` | round 1: `docs/superpowers/plans/2026-11-16-033-review-brief-protocol-record.txt`, `reviews/protocol-record-review-round1.md` (NO-GO); round 2: `docs/superpowers/plans/2026-11-16-033-review-brief-protocol-record-round2.txt`, `reviews/protocol-record-review-round2.md` (NO-GO) | Deferred out of 033 (above): T008, T013, T039 to T046, T067 |
| The registry read | `reviews/us5-registry.md` | round 1: `docs/superpowers/plans/2026-11-16-033-review-brief-registry.txt`, `reviews/registry-review-round1.md` (NO-GO); round 2: `docs/superpowers/plans/2026-11-16-033-review-brief-registry-round2.txt`, `reviews/registry-review-round2.md` | GO for T066; T058 and T060 NO-GO as written, corrected in F7 and F9, and land with T061 in spec 048 |

MRTR (T049 to T052) was built on 2026-12-22 under the owner's one-review rule: `reviews/us4-mrtr.md` is the plan and
`reviews/us4-mrtr-review-round1.md` the review of the built diff.
