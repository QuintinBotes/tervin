# Plan for review: the protocol record, the discovery lift and the version switch (spec 033 T039, gating T008, T013, T041, T043; T042 and T045 with spec 048)

**Status: owed.** Written 2026-11-16 against `e5e12e4`. Brief:
`docs/superpowers/plans/2026-11-16-033-review-brief-protocol-record.txt`; the coordinating session runs it. Nothing below
is built. It reads `bridge_level` from `reviews/us2-gate.md` D10, and the switch offers what that plan builds.

## What exists

- `ProtocolSeen` (`crates/agent-runtime/src/runtime.rs:457-465`): `family` (`acp` or `mcp`, `:444-449`), `requested`,
  `negotiated`, `first_answer_at`, `last_session_at`. No `agent_version` or `fingerprint`: specs 003 and 027 merged
  without adding them.
- The ACP adapter sets it at the handshake (`crates/agent-runtime/src/acp/mod.rs:509-515`) and sets `first_answer_at`
  once, when an answer reached the agent's pipe (`:1730-1736`). Codex and the local adapter set `protocol: None`
  (`codex/runtime.rs:941`, `codex/app_server.rs:1466`, `local/mod.rs:1106`); Muse sets nothing.
- One record is written today: `tervin mcp`, a process an MCP client starts, keeps `protocol.seen.tervin-mcp` in the
  workspace store's `kv` (`crates/tervin-app/src/mcp_server.rs:91`, `:108-132`), keeping the client's string only when it
  is shaped `YYYY-MM-DD`. The store is one file per user, `tervin_core::paths::workspace_db()` (`state.rs:1153`,
  `mcp_server.rs:555`).
- `settings_set` (`crates/tervin-app/src/commands.rs:7626-7633`) writes any `kv` key the window names;
  `settings_get` (`:7620`) reads any.
- `agents_save_profiles` (`commands.rs:3835-3852`) saves the profiles it is sent, whole, through
  `ProfileConfig::replacing_profiles` (`profile.rs:497`).
- `agents_discovery` (`commands.rs:3458-3481`) returns each adapter's `Discovery` as the adapter declared it; Settings
  draws "Tervin gates" whenever `native_permission_bridge` is `supported` (`ui/src/surfaces/settings/agents.tsx:273-277`).

## Decisions

**E1. The record (T008, T013).** `tervin-app` writes `protocol.seen.<runtime_id>`, a JSON `ProtocolSeen`, through
`Store::kv_set` (`crates/block-engine/src/store.rs:2501`), from `SessionMetadata.protocol`: once after a launch is
registered (`register_launched_thread`, `commands.rs:4971`, which `thread_start` at `:4799` and the Task launch at
`work.rs:4121` both call), and again when that session's `first_answer_at` first appears in its event drain. One helper,
`record_protocol_seen(store, runtime_id, &ProtocolSeen)`, merges with the stored value:

- `requested`, `negotiated` and `last_session_at` take the newest session's.
- `first_answer_at` is kept per negotiated version: while `negotiated` is unchanged it keeps the earliest and is never
  cleared; a session under another version replaces the record, `first_answer_at` included. data-model.md's "never
  cleared" did not consider a version change, and without this a version 1 answer would lift a version 2 discovery to
  `Supported` (E2) with no version 2 request ever answered.
- Only an `acp` record whose `negotiated` is `"1"` or `"2"` is written or read (data-model.md, Validation); readers treat
  anything unparseable as absent.

One writer per family: ACP here; MCP in `tervin mcp`, unchanged; Claude Code's `claude_stream_json` from `runtime_version`
(`crates/agent-runtime/src/claude/normalize.rs:396`) when its Thread's turn ends, which adds that variant to
`ProtocolFamily`. Muse and Codex write nothing (T046).

**E2. The lift (T041, T043).** `agents_discovery` reads every `protocol.seen.*` record and, for a discovery whose record
is `family: acp` and has `first_answer_at`, replaces the adapter's `bridge_level(None, false)` with
`bridge_level(Some(negotiated), true)`. It only raises, only from a record, and never past what the session itself would
claim. `AgentsDiscovery` (`commands.rs:3376`) gains `protocol_seen: BTreeMap<String, ProtocolSeen>` for the Settings row;
the `api.ts` mirror (`:717`) and the row wait for spec 048. Whether a runtime is ACP is read from the record's family, not
from the id's `-acp` suffix (`crates/agent-runtime/src/registry.rs:240`).

**E3. Who may write a record (T039's question).** `settings_set` refuses any key that starts `protocol.seen.`, with a
sentence naming the writers, so the record's only writers are the app's launch path and `tervin mcp`. Without the
refusal, the window can write a record that lifts a discovery to `Supported` for an agent nothing observed. `settings_get`
keeps reading them. This changes an IPC command's behaviour and is why the plan is reviewed.

**E4. The requested version on save (T043).** `agents_save_profiles` refuses a profile whose `acp_protocol` is not
absent, 1 or 2, naming the profile. A hand edit to `agents.toml` that names another number is refused at launch
(`reviews/us2-gate.md` D1), since the file is read without passing through this command.

**E5. The switch (US3.3; the control is T044, spec 048).** "Request ACP 2" on an agent's row opens a confirmation that
lists what changes: the agent runs its own commands and writes its own files; path confinement and the credential-file
refusal (`docs/AGENTS.md:860-870`) stop applying; Tervin gates what it asks about, and what it does unasked is drawn as
observed. Confirming saves `acp_protocol: 2` through the existing `agents_save_profiles`. "Request ACP 1" saves without a
confirmation, because it narrows what the agent does on its own. No new IPC: the confirmation is the window's, so any code
in the window that calls `agents_save_profiles` can set 2 without it (research R6's trade, plan Constitution VIII). The
change takes effect at the next launch; a running Thread keeps the version it negotiated, and its own line says which
(`ui/src/lib/protocol.ts`, landed with T014).

**E6. The `-32022` sentence (T042, T045).** "Settings › Agents › <name> can switch it" is added to the refusal at
`acp/mod.rs:478-483` only in the commit that ships the switch (T044), because naming a control before it exists claims a
capability Tervin lacks.

## What is not observed

- No ACP session has written a record; nothing writes one yet.
- Whether a person reads the confirmation's list before pressing it: the window can show it, and nothing can observe it
  being read.
