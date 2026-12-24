# Data model: Codex app-server runtime adapter

In-memory only. Nothing here is persisted by Tervin; no SQLite table, column or
`SCHEMA_VERSION` changes. Persisted effects go through the existing arbiter's audit and Ledger
rows.

## AppServerSession (in `crates/agent-runtime/src/codex/app_server.rs`)

One per Codex Thread launched over the app-server.

| Field | Type | Rule |
|---|---|---|
| `tervin_thread` | `tervin_core::ThreadId` | Stamped on every event (the rule at `codex/runtime.rs:519-528`). |
| `codex_thread` | `Mutex<Option<String>>` | From `thread/start`, `thread/resume` or `thread/fork` response `thread.id`; is `SessionMetadata.resume_id`. |
| `thread_cwd` | `String` | The cwd sent on `thread/start`; decides resume vs fork (R8). |
| `active_turn` | `Mutex<Option<String>>` | Set on `turn/start` response or `turn/started`; cleared on `turn/completed`. `turn_active()` reads it. |
| `policy` | `Policy` | The triple sent on every thread call. |
| `pending_mode` | `Mutex<Option<SandboxMode>>` | Set by `set_permission_mode`; consumed by the next `turn/start`. |
| `answered` | `Mutex<HashMap<u64, Answered>>` | Server requests Tervin answered, by JSON-RPC id. |
| `bridge_confirmed` | `AtomicBool` | True after `serverRequest/resolved` names an id in `answered`. Never reset within the session. |
| `pending` | `Mutex<HashMap<u64, oneshot::Sender<Result<Value, RpcError>>>>` | Tervin's outstanding requests. |
| `normalizer` | `Mutex<CodexNormalizer>` | Shared item mapping. |
| `diagnostics` | `Mutex<Vec<RuntimeDiagnostic>>` | stderr lines, newest `MAX_DIAGNOSTICS` (40, `codex/runtime.rs:51`). |
| `arbiter` | `Option<Arc<dyn PermissionArbiter>>` | `None` fails closed: every approval is `decline`. |
| `stopped` | `AtomicBool` | Set by shutdown; `send_input` then returns `SessionEnded`. |

### Policy

| Field | Value | Validation |
|---|---|---|
| `approval_policy` | always `"on-request"` | Constant; no other value has a code path. |
| `approvals_reviewer` | always `"user"` | Constant. |
| `sandbox` | `SandboxMode::{WorkspaceWrite, ReadOnly}` | From `LaunchConfig.permission_mode`: `None` or `"workspace-write"` → `WorkspaceWrite`; `"read-only"` → `ReadOnly`; `"exec"` selects the exec path before this is built; anything else, including `"danger-full-access"` and any value where `SessionMode::names_a_bypass` is true, is refused at launch naming the value. |

Wire spelling: `workspace-write` / `read-only` for `thread/*.sandbox`; `{type: "workspaceWrite"}` /
`{type: "readOnly"}` for `turn/start.sandboxPolicy`.

## ServerRequest (transient)

A message from Codex with `method` and `id`. Answered exactly once.

| Field | Source |
|---|---|
| `id` | JSON-RPC id (u64; see research R2 for a non-numeric id) |
| `method` | one of the methods in [contracts/app-server-wire.md](contracts/app-server-wire.md) |
| `thread_id`, `turn_id`, `item_id` | `params.threadId`, `params.turnId`, `params.itemId` |
| `action` | the text the arbiter renders and the sheet displays |

### Answered

| Field | Type |
|---|---|
| `item_id` | `Option<String>` |
| `decision` | `Decision::{Accept, Decline, Cancel}`; serialised `"accept"`, `"decline"`, `"cancel"` and nothing else |
| `request_id` | `tervin_core::RequestId` carried on the `permission.requested` event and its answer |

### State transitions of one approval request

```text
received ──emit permission.requested{interceptable:true} + thread.state WaitingForPermission──▶ asked
asked ──Allow──▶ answered(accept)  ──emit permission.granted{Tervin}
asked ──Deny──▶ answered(decline)  ──emit permission.denied{Tervin}
asked ──no arbiter──▶ answered(decline) ──emit permission.denied{Tervin, reason: no arbiter}
asked ──Unanswered / Stop / interrupt()──▶ answered(cancel) ──no permission.denied
answered ──serverRequest/resolved{requestId}──▶ resolved ──bridge_confirmed = true
```

## Arbiter input shapes (what `ArbiterRequest.input` carries)

| Codex request | `tool_name` | `input` |
|---|---|---|
| `item/commandExecution/requestApproval` | `"shell"` | `{command: <string; argv joined with shell_words::join>, argv?: [..], cwd, commandActions, reason, networkApprovalContext, kind}` |
| `item/fileChange/requestApproval` | `"apply_patch"` | `{changes: [{path, kind, diff}], reason}`; `changes` read from the `fileChange` item last seen on `item/started` with the same `itemId`, empty when none was seen |

`runtime_id` is `"codex"`; `cwd` is the request's `cwd` when present, else the session cwd;
`wait` is `None`.

## Capability sets

Two static sets and one per-session refinement; exact text in
[contracts/capabilities-and-events.md](contracts/capabilities-and-events.md).

- `codex_capabilities()` (exec, unchanged).
- `app_server_capabilities()` (new, static, `native_permission_bridge: Partial`).
- Session refinement: `native_permission_bridge: Supported` once `bridge_confirmed`;
  `subagents` and `remote_execution` stay `Unknown` until a `collabAgentToolCall` item is observed
  (then `Partial`, note naming the observation).
