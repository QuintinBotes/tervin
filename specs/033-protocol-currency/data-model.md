# Data model: Protocol currency

No SQLite table or column changes. Two new value types, and the new fields below.

## ProtocolSeen (new, `crates/agent-runtime/src/runtime.rs`)

Written only from a handshake Tervin observed. Carried live as `SessionMetadata.protocol`, and stored, as the
`ProtocolRecord` below the table, as JSON in the workspace store's `kv` under `protocol.seen.<runtime_id>`
(`Store::kv_set`, `crates/block-engine/src/store.rs:2501`), a prefix `settings_set` refuses.

| Field | Type | Rule |
| --- | --- | --- |
| `family` | `"acp" \| "msp" \| "codex_app_server" \| "claude_stream_json" \| "mcp"` | Required. `msp` and `codex_app_server` are written by specs 003 and 027 when they land. |
| `requested` | `Option<String>` | What Tervin asked for. `None` for families with no negotiation (`claude_stream_json`). |
| `negotiated` | `Option<String>` | What the peer answered. Never defaulted: an absent answer is `None`, and an ACP session never reaches a record without one (US1.1). |
| `agent_version` | `Option<String>` | The version the peer reported in this handshake (Claude's `claude_code_version`, ACP's `--version` first line is discovery's and is not copied here). |
| `fingerprint` | `Option<String>` | Spec 003's MSP schema fingerprint. |
| `first_answer_at` | `Option<DateTime<Utc>>` | Set once per session, when Tervin's first answer to a `session/request_permission` reached the agent's pipe: a delivery, never a confirmation that the agent acted on it. |
| `last_session_at` | `DateTime<Utc>` | Updated at every handshake. |

Landed (T002, T048) with `family` `acp` and `mcp` and without `agent_version` and `fingerprint`; specs 003 and 027
merged on 2026-11-16 without adding either, so those two rows are a plan, not a type.

Validation: a record whose `family` is `acp` and whose `negotiated` is not `"1"` or `"2"` is ignored by readers (it cannot be
produced by this build). Readers treat an unparseable value as absent and draw the Unverified row.

Stored as a `ProtocolRecord` rather than as itself (`reviews/us3-switch.md` E1, after its first review round): `writer`
(required; a value without one is absent), `family`, `latest`, and one entry per negotiated version holding its
`target` (profile id and binary), `first_session_at`, `last_session_at` and `first_answer_delivered_at`. A session
touches only its own version's entry. Rows read "No session has been recorded", "No answered request has been
recorded" or "an answer first reached it <date>", per entry, as history. No record raises a capability level:
`native_permission_bridge` for discovery is `bridge_level(None)`'s `Partial` (`reviews/us2-gate.md` D10), and the lift
research R5 described is deferred.

## RegistryEntry (new, `crates/agent-runtime/src/acp/registry.rs`)

The index's fields as read; never stored as an installed agent.

| Field | Type | Rule |
| --- | --- | --- |
| `id`, `name`, `version`, `description`, `repository`, `license`, `license_url`, `icon` | `String` | As read. Missing fields are `""`, not a failed parse of the whole index. |
| `website` | `Option<String>` | |
| `authors` | `Vec<String>` | |
| `distributions` | `Vec<Distribution>` | One per key of the index's `distribution` object, which may hold several (the 2026-11-15 `claude-acp` has `binary` and `npx`): `Npx(Package {package, args, env})`, `Uvx(Package)`, `Binary(map<platform, {archive, cmd, args, env, sha256: Option}>)` (`sha256` is absent on some entries), or `Other {kind, raw}` for a kind this build does not know (kept, drawn as "Tervin does not know this distribution kind"). |

Landed as `RegistryIndex { version, entries, unreadable }` (`unreadable`: members of `agents` that were not
objects, kept as they came). `RegistryRead { url, read_at, platform, version, entries, unreadable }`
(`unreadable` as a count) is the fetch's, T058. A `npx` or `uvx` entry with an argument or a variable that is not text,
no package, or a package beginning with `-` is `Other`: what was left of it would not be what was published.
`env` maps are shown in the picker and never copied into a profile.

## New fields on existing types

| Type | Field | Default | Note |
| --- | --- | --- | --- |
| `AgentProfile` (`crates/agent-runtime/src/profile.rs:93`) | `acp_protocol: Option<u32>` | `None` = 1; `#[serde(default, skip_serializing_if = "Option::is_none")]` | Saved through `agents_save_profiles` (`crates/tervin-app/src/commands.rs:3835`). Only `1` and `2` are accepted on save, and a change to `2` needs the host's confirmation token (`reviews/us3-switch.md` E4, E5); in 033 none can be issued, so `2` is set by hand in `agents.toml`. |
| `LaunchConfig` (`crates/agent-runtime/src/runtime.rs:255`) | `acp_protocol: Option<u32>` | `None` in `LaunchConfig::new` | Set from the profile at `commands.rs:4927` and `work.rs:3985`, beside `extra_args`. |
| `SessionMetadata` (`runtime.rs:384`) | `protocol: Option<ProtocolSeen>` | `None`; `#[serde(default, skip_serializing_if = "Option::is_none")]` | Mirrored in `ui/src/lib/api.ts:853` as `protocol?: ProtocolSeen \| null`. |
| `PermissionRequest` (`crates/agent-runtime/src/acp/protocol.rs:411`) | `cwd: Option<String>`, `placed: bool`, `tool_call_id: Option<String>`, `description: Option<String>` | v1 requests: `None`, `true`, the tool call's id, `None` | Research R3; `reviews/us2-gate.md` D4. An option with a missing or unknown `kind` is kept with none and never selected. |
| `ArbiterRequest` (`crates/agent-runtime/src/runtime.rs:583`) | `subject: Option<Subject>`, `asked: Option<&str>`, `notes: &[String]` | `None`, `None`, empty for every caller but an ACP 2 session | `reviews/us2-gate.md` D5. |
| `StopReason` (`protocol.rs:491`) | variant `Error` | | v2 `idle {stopReason: "error"}`; not a success. |
