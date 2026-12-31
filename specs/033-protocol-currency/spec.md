# Feature Specification: Protocol currency (ACP v2, MCP 2026-07-28, the ACP registry)

**Feature Branch**: `033-protocol-currency`
**Created**: 2026-11-04 (written against `4a5c3a9`)
**Status**: Draft
**Input**: "Protocol currency. The ACP v2 draft and what the gate argument in docs/AGENTS.md becomes under it. MCP 2026-07-28 for `tervin mcp` and as the consent path for memory_append. The ACP registry as the source for Add an ACP agent, every entry drawn as unverified until a session ran. Version negotiation drawn in Settings per agent. Nothing claimed until observed against a real peer."

## Context

**Sources, checked 2026-11-04.** ACP: `agentclientprotocol.com/protocol/v2/migration` and `/updates`; the registry index
`cdn.agentclientprotocol.com/registry/v1/latest/registry.json`. MCP: `modelcontextprotocol.io/specification/2026-07-28/changelog`, `/basic/lifecycle`,
`/server/discover` (versioning) and `/basic/patterns/mrtr`; the GitHub release tag `2026-07-28` (stable). Installed binaries: `gemini --help` (0.56.0), `muse
acp --help` (1.4.14). Where docs/research/2026-11-03-factory/landscape.md or host-muse.md disagreed with these, these won: (a) the v2 migration page carries no date; the updates page
dates "ACP v2 is Available in Draft" 2026-07-20, so the dossier's date holds from that page and v2 is still a draft (latest entry 2026-09-17 says nothing
else); (b) docs/research/2026-11-03-factory/host-muse.md §5 says `muse acp` exposes Muse over ACP: the installed build answers "muse acp is not available in this build", so Muse reaches
Tervin over MSP only (spec 003) [false since Muse Code 1.4.20: spec 003's research R4 records `muse acp` answering `protocolVersion: 1` over a real pipe; plan.md "Re-read, 2026-11-16"]; (c) the tree's Gemini flag is stale, below.

**ACP in the tree (v1).** `PROTOCOL_VERSION: u32 = 1` (`crates/agent-runtime/src/acp/protocol.rs:22-25`), sent in `initialize` (`acp/mod.rs:428-439`); an
agent answering another version is a note and the session continues (`:449-460`). Tervin declares `fs.readTextFile`, `fs.writeTextFile` and `terminal`
(`protocol.rs:161-196`) and serves `fs/*` and `terminal/*` (`protocol.rs:146-157`, `acp/mod.rs:1464-1479`): writes are confined to the project root after
symlink resolution (`resolve_in_project`, `:1665`) and commands are classified and passed to the arbiter before Tervin spawns them (`:1906`, `:1915`). That is
the argument at `docs/AGENTS.md:639-649`: "Under ACP, Tervin hosts the agent's filesystem and command work, which is what makes the gate cover them". The gate
itself is `handle_permission` (`acp/mod.rs:1485-1585`): the command comes from `toolCall.rawInput.command`, the tool name is `execute` when one is present,
`allow_always` is never picked. `parse_permission_request` reads `params.toolCall` or else `params` (`protocol.rs:429-476`), so a v2-shaped request
(`toolCall` under `subject`, or a `command` subject) parses to a title, kind `other` and `rawInput: null`: no command, `RiskAssessment::benign()`
(`acp/mod.rs:1501-1504`), tool `other`. Today that cannot happen with a compliant agent, because Tervin asks for 1; it can with an agent that answers 2
anyway, because `:449-460` continues. `native_permission_bridge` is `Supported` statically, "the bridge is part of the protocol" (`:194-214`); a mid-turn
prompt is refused (`:1062-1071`, pinned by `acp_session.rs:1078`); resume is `session/load` (`:497-505`); MCP servers go out through `McpConfig::to_acp` with
no `type` field (`crates/agent-runtime/src/mcp.rs:107-125`).

**Adding an agent.** `known_acp_agents` (`acp/mod.rs:115-150`) ships Gemini with `--experimental-acp`, which the installed Gemini 0.56.0 lists as "deprecated,
use --acp instead", and the Claude bridge with the hint `@zed-industries/claude-code-acp` where the registry's `claude-acp` entry is
`@agentclientprotocol/claude-agent-acp@0.100.0`. `AddAcpAgent` (`ui/src/surfaces/settings/agents.tsx:1083-1180`) takes a name and a command line and calls
`agents_add_acp` (`crates/tervin-app/src/commands.rs:3474-3540`), which registers the adapter and saves an `AgentProfile`
(`crates/agent-runtime/src/profile.rs:93`) to `agents.toml`. The discovered row draws the green "Tervin gates" chip whenever `native_permission_bridge` is
`supported` (`agents.tsx:271-277`), so every ACP agent carries it before it has ever run. The version shown is `--version`'s first line
(`acp/mod.rs:597-621`). Live tests exist for Claude and Codex only (`grep -rhoE "TERVIN_LIVE_[A-Z_]+" crates`: `TERVIN_LIVE_CLAUDE`, `TERVIN_LIVE_CODEX`).

**`tervin mcp` (MCP 2025-06-18).** `PROTOCOL_VERSION = "2025-06-18"` (`crates/tervin-app/src/mcp_server.rs:72`); `handle` (`:328-371`) serves `initialize`,
`ping`, `tools/list`, `tools/call` and answers `-32601` otherwise; read-only by design (`:26-33`); every call is a Ledger row `Actor::External { tool: "mcp"
}`, `Gate::Ungated` (`:282-313`); off unless `mcp.server_enabled` is `"on"` (`:75`, `:315-321`). Its tests drive `serve` through a `Cursor` (`:507-527`), not
a pipe; `crates/tervin-app/tests/external_control.rs` already spawns `env!("CARGO_BIN_EXE_tervin")` with `HOME` pointed at a temporary directory (`:14`,
`:1058`). Spec 014 adds `tervin_memory_append`, which records a proposal and does not wait (`specs/014-knowledge-memory/spec.md:70,74`), and hands the
revision here (014 FR-010).

**Hand-offs into this spec**: spec 003 US1.5 (Muse schema fingerprint drift row, `specs/003-muse-runtime/spec.md:117-120`), spec 027 FR-010 (Codex app-server
contract drift row), spec 030 (`specs/030-steer-routines-remote/spec.md:29-30`, v2's turn boundary, which 030 wrote while this file was still the template), spec 014 FR-010. Outbound sites are enumerated in `OUTBOUND`
(`crates/tervin-app/tests/nothing_leaves_this_machine.rs:168`), which `SECURITY.md`'s table mirrors (test at `:611`).

**ACP v2 draft (migration page).** `protocolVersion: 2`. All client `fs/*` and `terminal/*` methods are removed. `session/request_permission` takes a required
`title`, optional `description` and an optional `subject` tagged union: `tool_call` (a `toolCall` in `ToolCallUpdate` shape) or `command {command, cwd
(absolute), toolCallId?, terminalId?}`; "Approval authorizes the Agent to execute the command. It never asks the Client to execute it." `cancelled` means the
user dismissed the prompt or policy declined it, and the agent must not proceed. Turn state is `state_update`: `running`, `requires_action` (foreground
work blocked on user action, such as a permission response), `idle` (with a `stopReason`, now including `error`); the `session/prompt` response acknowledges insertion with a
`messageId` and no longer ends the turn; an agent "MUST NOT reject a prompt only because work is active: it inserts it right away or holds it and inserts it later, in the order received", and "a held prompt's response stays pending until insertion". `session/load`
is removed for `session/resume` (`replayFrom: {type: "start"}` replays). `tool_call` is removed: the first `tool_call_update` creates the call. `mcpServers`
entries require `type`, SSE is gone, names are unique (`-32602`), support is advertised under `capabilities.session.mcp`. Negotiation: the client requests its
latest; a v2 agent picks the highest it supports at or below it, or errors `-32022 {requested, supported}`; a client that cannot support the returned version
"SHOULD close the connection and inform the user".

**MCP 2026-07-28 (final).** No `initialize`: every request carries `io.modelcontextprotocol/protocolVersion` and `clientCapabilities` in `_meta`, and
SHOULD carry `clientInfo`; servers MUST implement `server/discover`; an unsupported version is `-32022 {supported, requested}`; every result carries `resultType` (`complete` or
`input_required`); `ping` and `logging/setLevel` are removed; `tools/list` results require `ttlMs` and `cacheScope`. MRTR replaces server-initiated
`elicitation/create`, `sampling/createMessage` and `roots/list`: `tools/call` may return `{resultType: "input_required", inputRequests, requestState}`; the
client retries with a new id, `inputResponses` and the exact `requestState`; a server MUST NOT send an input request the client did not declare and MUST
integrity-protect `requestState` when it influences logic. A dual-era server MAY answer legacy `initialize` and modern `_meta` requests on one stdio process.

**ACP registry.** `{version: "1.0.0", agents: [44], extensions: []}`; an entry is `{id, name, version, description, repository, website?, authors, license,
license_url, distribution, icon}`, distribution `npx {package, args?, env?}`, `uvx` or `binary {<platform>: {archive, cmd, args?, env?, sha256}}`; e.g. `gemini` 0.66.0
`npx @google/gemini-cli@0.66.0 --acp`. "A curated set of agents, including only the ones that support authentication." No entry names a protocol version, and
the page describes no signature.

## Design authority

- Runtime row, graph node D:910 and inspector D:1115 ("Gemini CLI 0.9"): reads "<display name> <discovered version>, ACP v<negotiated>"; before a handshake
  "ACP, not negotiated yet"; never a version the agent did not answer.
- Gate node rows D:930-941 and `DEADLINE` D:492 ("ACP agent, waits indefinitely for your answer"): unchanged for both versions; the migration page as read
  sets no timeout on `session/request_permission`.
- Trace rows D:1351 (`refused`) and D:1352 (`observed`, "Tervin saw this ... and could not stop it. Observed, not approved"): under v2 a `tool_call_update`
  for a command or edit the agent made without asking is the D:1352 row, sub "<agent> ran this without asking. Under ACP v2 the agent runs its own commands."
  Under v1 the row cannot arise for a command, because Tervin ran it.
- Debug log feed D:1415 ("acp: gemini adapter reconnecting"): a connection closed over its version is a `WARN acp: <id> answered protocol <n> to a request for
  <m>; connection closed` line.
- Model providers D:1426-1431 and Integrations › MCP connectors D:1468 are specs 009 and 015's; nothing here draws in them.
- **Design gaps** (ruling 4): the per-agent Protocol row and the registry picker sit in Advanced › Agents, the eleventh panel spec 016 E1 keeps. Composed from
  the row primitive D:283-298 (main, sub, meta, pill, buttons): pill "Unverified" in the muted `off` colours of D:1466, "Differs" in the amber of D:1430's
  `Partial`, "Observed" in D:1427's green; no pill glows (D:1427-1430 `pillGlow: "none"`). Empty slot: "No ACP agent is registered. Add one by command line or
  from the registry below."

## User Scenarios & Testing

### User Story 1 - A protocol Tervin does not implement never reaches the gate (Priority: P1)

**Why this priority**: a v2 permission request read by the v1 parser is classified Low (Context); the cheapest fix is the one that refuses the session.

**Independent Test**: `crates/agent-runtime/tests/acp_session.rs`'s Python agent (`FAKE_AGENT`) answers over the same real pipe,
switched by environment on its `basic` scenario rather than by named scenarios: `FAKE_PROTOCOL=2` (answers 2 to a request for
1), `FAKE_PROTOCOL=0` (names no version), `FAKE_REJECT_VERSION=2` (`-32022` with `supported: [2]`), and the default (answers 1).

**Acceptance Scenarios**:

1. **Given** the agent's profile requests v1 and the agent answers `protocolVersion: 2`, **Then** Tervin closes stdin and kills the child, `launch` fails with
   "<name> chose ACP protocol 2 while Tervin asked for 1; Tervin closed the connection rather than read its messages as version 1", no `session/new` is sent,
   and the scenario's agent records that it received no request after `initialize`.
2. **Given** `-32022` with `supported: [2]`, **Then** the launch fails with "<name> speaks only ACP 2. Under ACP 2 the agent runs its own commands and writes
   its own files, so Tervin gates only what it asks about. Settings › Agents › <name> can switch it", and nothing retries with 2 on its own.
3. **Given** the agent answers the version requested, **Then** `SessionMetadata.protocol` records `{family: "acp", requested, negotiated}` and the Runtime row
   (D:1115) reads it.

### User Story 2 - Under ACP v2 the gate covers what the agent asks about, and says so (Priority: P1)

**Why this priority**: the claim at `docs/AGENTS.md:639` is v1-only; v2 moves execution into the agent, and the user must see which side of that line a Thread
is on.

**Independent Test**: in `acp_session.rs`, scenario `v2_command_subject`: handshake at 2, then `session/request_permission {title, subject: {type: "command",
command: "rm -rf side", cwd: <tmp>}, options}` with `side` created before the request; the test arbiter denies. Asserts: the reply is the
reject option; `side` still exists (the fake agent executes only on approval); the arbiter saw `tool_name: "execute"` with `input.command == "rm -rf side"`; the risk event carried `rules_engine::classify`'s level for
that command, not Low. Scenario `v2_turn`: `state_update running`, `requires_action` while a request is open, `idle {stopReason: end_turn}` after the prompt
response; asserts the Thread went working, waiting, idle in that order and that the prompt response alone did not end the turn. Behind `TERVIN_LIVE_ACP=1`,
`gemini --acp` (installed 0.56.0) is launched in a temporary Git repository, its negotiated version is asserted to be recorded whatever it is, and a denial is
asserted to leave no file.

**Acceptance Scenarios**:

1. **Given** a v2 session, **Then** `initialize` declares no `fs` or `terminal` capability; an `fs/*` or `terminal/*` call is answered `-32601`
   (`acp/mod.rs:1474-1478`, unchanged).
2. **Given** a `command` subject, **Then** `classify(command, cwd)` with the subject's own `cwd`; a `cwd` outside the project root is a reason on the sheet
   ("the agent will run this outside <project>; Tervin cannot confine it under ACP 2"); tool `execute`; `allow_always` never picked (`:1543-1550`).
3. **Given** a `tool_call` subject, **Then** `kind`, `title` and `rawInput` come from `subject.toolCall`; no subject, or an unknown subject type, is
   `RiskAssessment::unclassifiable` (`crates/tervin-core/src/risk.rs:126-135`) with the title verbatim and the raw params kept as `runtime.unclassified`,
   never `benign()`.
4. **Given** Stop on the sheet or a dismissal, **Then** the reply is `{outcome: {outcome: "cancelled"}}`, which v2 defines as "do not proceed"; under v1 it
   keeps today's meaning.
5. **Given** a v2 session, **Then** `native_permission_bridge` is `Partial` ("Tervin Rules answer every request this agent makes. Under ACP 2 the agent runs
   its own commands and writes its own files; what it does without asking is observed. Unproven until the first request is answered in this session.") and
   `Supported` for the session after the first answered request (spec 027's pattern); a v1 session keeps `Supported`, because Tervin itself spawns the command
   and writes the file.
6. **Given** a v2 prompt sent while `running`, **Then** it is sent; the composer reads "Sent. The agent inserts it now or holds it for the next turn" until
   the `session/prompt` response (held prompts answer only on insertion). Spec 030's `steer` (030 FR-001) is declared `Partial` for a v2 session ("sent as
   `session/prompt` while the agent works; unproven until one was acknowledged before the agent went idle") and rises to `Supported` for the session on a
   response before `idle`, which reads "inserted while the agent was working"; one after `idle` reads "held, then inserted". 030 US1.3 (Hold, nothing sent)
   and its ACP `Unsupported` hold for v1 only, which keeps the refusal at `:1062-1071`.

**Amended 2026-12-30 (#843), read at schema 2.0.0-beta.9.** `plan.md` holds the reasons. Where a scenario above and this
paragraph disagree, this paragraph is what was built. Scenario 5's rise to `Supported` after the first answer is withdrawn:
under ACP 2 nothing in the protocol says a refused action did not happen, so `native_permission_bridge` stays `Partial` for
every version 2 session, a refusal is recorded as passed on and never as stopped, and every surface says so. Every version 2
request is answered once, by a person; a refusal is always sent as `cancelled`.

### User Story 3 - Settings draws each agent's protocol as observed (Priority: P2)

**Independent Test**: `ui/src/surfaces/settings/settings.protocol.dom.test.tsx` renders Advanced › Agents from `agents_discovery` fixtures: never-run, v1
observed, v2 observed, Muse fingerprint differing, Codex version differing; asserts each row's pill and sub below, and that no row draws "Tervin gates" before
an observation.

**Acceptance Scenarios**:

1. **Given** an ACP agent with no recorded session on this machine, **Then** its row reads "ACP, requests v1. No session has run, so the version it speaks and
   whether it asks before acting are unverified", pill Unverified, and no "Tervin gates" chip: `agents_discovery` (`commands.rs:3316`) overlays
   `native_permission_bridge: Partial` with that note until the record below exists.
2. **Given** a session ran, **Then** the row reads "ACP v<n>, negotiated <date>; first request answered <date>" or "...; it has not asked Tervin anything
   yet", pill Observed; the record is the workspace store's kv (`crates/block-engine/src/store.rs:2481-2497`) under `protocol.seen.<runtime_id>`, so no schema
   changes.
3. **Given** the row's "Request ACP 2" button, **Then** a confirmation lists what changes (the agent runs commands and writes files itself; path confinement
   and the credential-file refusal at `docs/AGENTS.md:641-647` stop applying) and saves `AgentProfile.acp_protocol = 2` through `agents_save_profiles`
   (`commands.rs:3693`); "Request ACP 1" reverses it without a confirmation.
4. **Given** Muse, **Then** the row reads "MSP schema v1, fingerprint <first 8 hex> (tested <first 8 hex>)", pill Differs when they differ (spec 003 US1.5);
   Codex reads "app-server, Codex CLI <version seen at the last handshake> (contract tested on 0.163.0)", the installed version spec 027's
   contract test (027 FR-010) was written against, pill Differs when they differ; Claude Code reads
   "stream-json, no negotiated version; Claude Code <version from system/init>" (`claude/normalize.rs:255`); `tervin mcp` (Bridge, `agents.tsx:610-680`) reads
   "Serves MCP 2026-07-28 and 2025-06-18; last client asked for <version>".

**Amended 2026-12-30 (#843).** The switch has a command of its own, `agent_acp_version`, and `agents_save_profiles` cannot
set the version: the person confirms the profile the sheet showed, and a profile that changed since is refused. A changed
runtime, program, argument or environment goes back to version 1. The record is history only and raises no capability. The
rows sit in a group of their own in Settings, and the test is `settings.acpversion.dom.test.tsx`.

### User Story 4 - `tervin mcp` speaks 2026-07-28 and asks the host's user before a proposal (Priority: P2)

**Independent Test**: `crates/tervin-app/tests/mcp_wire.rs` spawns `CARGO_BIN_EXE_tervin mcp` with `HOME` at a temporary workspace (the `external_control.rs`
shape) and speaks over its real stdin and stdout: legacy `initialize`, then modern `_meta` requests, `server/discover`, a `1900-01-01` request, and the MRTR
round trip. The in-process `Cursor` tests stay as unit tests.

**Acceptance Scenarios**:

1. **Given** `initialize`, **Then** today's reply at `2025-06-18` and legacy semantics for that process (Claude Code and Codex clients keep working).
2. **Given** `server/discover`, **Then** `{resultType: "complete", supportedVersions: ["2026-07-28", "2025-06-18"], capabilities: {tools: {}}, _meta:
   {"io.modelcontextprotocol/serverInfo": {name: "tervin", version}}, ttlMs, cacheScope}` (field names from `/server/discover`, read 2026-11-04); a modern
   request at an unsupported version is `-32022` with `supported` and `requested`; modern `ping` is `-32601`.
3. **Given** a modern `tools/list`, **Then** `ttlMs` (`TOOLS_TTL_MS`, a minute: the list changes only with the binary or a switch, and a minute bounds how
   long a client keeps a stale list after the owner flips one) and `cacheScope: "private"` (one user's machine).
4. **Given** spec 014's `tervin_memory_append` called modern by a client whose `_meta` capabilities declare `elicitation`, **Then** the first answer is
   `input_required` with one form `elicitation/create` showing the note's text and "Tervin records this as a proposal; a person still approves it in Tervin",
   and a `requestState` sealed with an HMAC key held only by this process, binding tool, project, text digest and an expiry (`REQUEST_STATE_TTL`, five minutes: long
   enough to read a note, short enough that a stale state is refused). The retry with `accept` records 014's proposal; `decline` or `cancel` records nothing
   but a Ledger row `mcp tervin_memory_append declined by the client`. A tampered, expired or already answered state is `-32602` and records nothing.
5. **Given** a legacy client or one that did not declare `elicitation`, **Then** 014's path is unchanged and the Ledger intent adds "no host confirmation: the
   client did not declare elicitation", or, for a client that did declare it and still cannot be sent a form, which of the two reasons applies
   (`contracts/mcp-dual-era.md`). A row says the client confirmed only after an `accept`, and never that a person did: Tervin cannot see who
   answered the host's form.

### User Story 5 - Add an ACP agent from the registry, unverified until a session ran (Priority: P3)

**Independent Test**: `crates/agent-runtime/src/acp/registry.rs` unit tests parse a fixture copied from the 2026-11-04 index;
`settings.acpregistry.dom.test.tsx` asserts nothing is fetched until the button is pressed and a picked entry fills the form without adding it.

**Acceptance Scenarios**:

1. **Given** Advanced › Agents, **When** the user presses "Read the ACP registry from cdn.agentclientprotocol.com", **Then** `acp_registry_read` makes one
   `GET` of the index URL and the list heads "Read <time> from <URL>. Published by the ACP project. Reading this list does not run or verify its entries."
2. **Given** an `npx` or `uvx` entry, **When** picked, **Then** `AddAcpAgent`'s name and command fields are filled (`npx -y <package> <args>`, or
   `uvx <package> <args>`) with "When it is launched, this command has npm [or uv] fetch <package> and run it with your privileges"; nothing is added until Add is pressed. A `binary` entry shows its archive URL and `sha256` for
   this platform and "install it, then type its path here"; Tervin downloads nothing. An entry's `env` is shown and never applied silently: such an entry, or one whose
   command the form cannot hold unchanged or whose package is not one pinned version, is shown and not filled.
3. **Given** an agent added this way, **Then** it is US3.1's Unverified row until a session ran.

### Edge Cases

- A v2 `tool_call_update` with `status: cancelled` after a Tervin denial is the denial's echo, not a second event.
- A v2 agent that never sends `state_update` leaves the Thread working until the process exits; `idle` is never inferred from the prompt response.
- MCP servers under v2 carry `type: "stdio"` and go out only when the agent advertises stdio under `capabilities.session.mcp`; otherwise the Thread notes
  "<name> did not advertise stdio MCP; mcp.json's servers were not sent". Under v1 `to_acp` is unchanged.
- Resume under v2 is `session/resume` with `replayFrom: {type: "start"}`, v1's `session/load` behaviour.
- The registry fetch fails or is offline: the list says why and Add by command line still works.

## Requirements

### Functional Requirements

- **FR-001**: `protocol.rs` implements versions 1 and 2; the requested version is `AgentProfile.acp_protocol` (default 1), carried as
  `LaunchConfig.acp_protocol` (`crates/agent-runtime/src/runtime.rs:149`).
- **FR-002**: An answered version above the one requested (ACP lets an agent answer only at or below the request) or not implemented
  closes the connection before `session/new` (US1.1); a lower version this build implements runs under that version's rules; `-32022` fails the launch with the sentence of US1.2; no
  automatic upgrade.
- **FR-003**: `parse_permission_request` reads v2 `subject` (both types) and keeps the v1 shape; a request it cannot place is `unclassifiable`, never
  `benign`.
- **FR-004**: Under v2: no fs/terminal capability; `state_update` drives `turn_active` and Thread state; `tool_call_update` upserts; an action reported
  without a prior request is `observed`, `authority: ProviderNative`.
- **FR-005**: `native_permission_bridge`: v1 session `Supported`; v2 session `Partial` until first answer; discovery with no `protocol.seen.<id>` record
  `Partial` (US3.1). `every_capability_a_runtime_declares_absent_says_why` (`crates/tervin-app/tests/capability_surface.rs:689`), which walks only
  each adapter's declared capabilities today, is extended to walk all three.
- **FR-006**: `docs/AGENTS.md:639-649` is rewritten: under ACP 1 Tervin hosts file and command work and the gate covers it; under ACP 2 the agent does that
  work, the gate covers what it asks about through `session/request_permission`, what it does unasked is observed, and confinement and the credential refusal
  apply under 1 only. `:15`, `:18` and `:389` gain the version they hold for. `acp/mod.rs:1-33` and `:194-200` say the same.
- **FR-007**: `known_acp_agents` passes `--acp` to Gemini and names `@agentclientprotocol/claude-agent-acp` in the Claude bridge's hint; `acp_session.rs` pins
  both against the registry fixture.
- **FR-008**: `mcp_server.rs` is dual-era (US4.1-3); `PROTOCOL_VERSION` becomes the two supported constants.
- **FR-009**: MRTR on `tervin_memory_append` per US4.4-5, after spec 014 FR-005 lands; 014 FR-010 holds: it never replaces the person's Approve.
- **FR-010**: `acp/registry.rs` (new, named in `docs/ARCHITECTURE.md` per `ui/src/lib/docs.cratemap.test.ts:224-255`) parses the index; it joins `OUTBOUND`
  and `SECURITY.md`'s table (reaches: the index URL; carries: no application payload, `reviews/us5-registry.md` F7).
- **FR-011**: IPC `acp_registry_read` with an `invoke()` caller (`ui/src/lib/ipc.registered.test.ts`). A written plan and an adversarial Codex review
  (`CLAUDE.md` "Repository-specific agent policy", Constitution IV) precede code for: the new IPC command; FR-002 to FR-005 (the approvals path and
  what the gate claims); US3.3's "Request ACP 2" switch, which changes what an agent's approvals cover; and FR-009, a new consent step on the MCP
  surface's first write verb.
- **FR-012**: `SessionMetadata` (`runtime.rs:271`) gains `protocol: Option<ProtocolSeen>`; tervin-app writes `protocol.seen.<runtime_id>` when a session
  reports it and when its first request is answered.
- **FR-013**: `TERVIN_LIVE_ACP=1` gates the live Gemini tests; absent `gemini` returns early with `Located`'s reason.
- **FR-014**: `docs/superpowers/TODO.md` moves in the same commit as each slice.

### Key Entities

- **ProtocolSeen**: `{family: acp | msp | codex_app_server | claude_stream_json | mcp, requested?, negotiated, agent_version?, fingerprint?, first_answer_at?,
  last_session_at}`; written only from a handshake Tervin observed.
- **RegistryEntry**: the index's entry fields as read, plus `read_at` and the URL; never stored as an installed agent.

## Success Criteria

- **SC-001**: `an_agent_that_answers_another_protocol_version_is_disconnected_before_a_session` and
  `a_v2_command_subject_is_classified_on_its_command_and_a_denial_leaves_no_file` pass on the fake agent over a pipe.
- **SC-002**: `the_prompt_response_does_not_end_a_v2_turn_and_idle_does` passes.
- **SC-003**: `mcp_wire.rs` passes `a_legacy_client_and_a_modern_client_are_both_served_by_one_process` and `a_tampered_request_state_records_nothing`.
- **SC-004**: no ACP row draws "Tervin gates" without a `protocol.seen` record (`settings.protocol.dom.test.tsx`).
- **SC-005**: `nothing_leaves_this_machine.rs` passes with the registry site; under `TERVIN_LIVE_ACP=1` the Gemini denial passes; `pnpm exec vitest run
  --maxWorkers=4`, `cargo test --workspace --no-fail-fast`, `pnpm lint`, `pnpm typecheck` green.

## Assumptions

- The v2 draft may move before it stabilises; field names here are from the 2026-11-04 migration page, and an unrecognised update stays `runtime.unclassified`
  (`protocol.rs:361`). The v2 resume and elicitation capability field names are read from the v2 schema at plan time, not guessed here.
- The 2026 v1 stabilisations (resume, close, usage, elicitation, `$/cancel_request`; none is in the tree: `grep -rn "session/resume\|elicit\|usage_update"
  crates/agent-runtime/src/acp` is empty) are not adopted here; v2 subsumes resume, and an ACP elicitation becomes spec 032's question row when a slice takes
  it, answered `-32601` until then.
- Which version Gemini 0.56.0 negotiates was not observed; no agent was run for this spec.

## Changes outside this repository

None. The registry and the MCP and ACP specifications are read, never written.

## Decisions for the owner

1. **Decided by the owner on 2026-11-07: all three, in order.** The default requested ACP version stays 1 today; each agent gets a protocol choice in Settings
   (US3); version 2 support (US2) follows behind that choice, so an agent is moved to 2 by a person, not by Tervin.
2. Written per the brief, flagged because it overturns a documented argument: every ACP agent's discovery row drops from `Supported` ("the bridge is part of
   the protocol", `acp/mod.rs:194-200`) to `Partial` until a session on this machine answered a request.
3. Design gaps to draw in Claude Design: the Advanced › Agents protocol row with its three pills, and the registry picker (spec 016 E1's Advanced panel has no
   drawing).
