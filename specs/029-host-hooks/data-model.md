# Data model: 029 host hooks

No SQLite table or column changes. Every type below is in-memory or on an existing wire.

## E1. `HookRequest` (`crates/agent-runtime/src/claude/hooks.rs:91`)

One stdin shape for every host and event; `hook_event_name` selects the handler. Existing fields: `hook_event_name`, `session_id`, `cwd`, `tool_name`, `tool_input`, `tool_use_id`, `permission_mode`. All stay `#[serde(default)]`, unknown fields ignored.

Added, each `#[serde(default)]`, each read only after T001 recorded it from a live 2.1.317 run:

| Field | Event | Use |
|---|---|---|
| `transcript_path` | common | `Stop` turn boundary (spec 030 reads it) |
| `agent_id`, `agent_type` | `SubagentStart` | `subagent.progress` |
| `agent_transcript_path` | `SubagentStop` | raw of `subagent.finished` |
| `task_id`, `task_subject`, `task_description`, `teammate_name` | `TaskCompleted` | action `complete: <subject>` |
| `name` | `WorktreeCreate` | worktree label |
| `worktree_path` | `WorktreeRemove` | which worktree |

`PermissionRequest` carries `tool_name` and `tool_input` and no `tool_use_id` (docs/research/2026-11-03-factory/host-claude.md §2).

## E2. `HookDecision` (`hooks.rs:104-140`)

| Variant | Printed | Exit | Events |
|---|---|---|---|
| `Deny { reason }` | reason on stderr | 2 | `PreToolUse`, `TaskCompleted`, unknown session (fixed socket) |
| `NoObjection { reason }` (renamed from today's `Defer`) | nothing | 0 | every event |
| `Defer { reason }` | `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"defer","permissionDecisionReason":...}}` | 0 | `PreToolUse` only, Claude only, at or above 2.1.295, one pending call |
| `Reply { stdout, exit_code }` | `stdout` verbatim | 0 or 1 | `PermissionRequest` deny JSON, `WorktreeCreate` path, `WorktreeCreate` failure (exit 1, sentence on stderr) |

Invariant: no variant ever serialises `"allow"` (`tervin_never_returns_allow_so_it_can_only_tighten`, `hooks.rs:722`, extended to every variant and every event).

## E3. `HoldExpiry` and `ApprovalRequest.on_expiry` (`crates/rules-engine/src/policy.rs:347`)

```text
enum HoldExpiry { Proceeds, Denied, Deferred }   // serde snake_case
ApprovalRequest.on_expiry: HoldExpiry             // #[serde(default)] = Proceeds
```

- `Proceeds`: a hook on a runtime below 2.1.295 (the old behaviour, and the default for a request stored or sent by an older build: the weakest claim about the gate).
- `Denied`: a hook at or above 2.1.295; on expiry the agent is told no and the request stays pending.
- `Deferred`: the hook printed `defer`; `holds_until` is cleared because the turn waits for as long as the person takes.
- Meaningless when `holds_until` is `None` and the request was never deferred (ACP, `can_use_tool`).

Set through `RulesEngine::note_hold(&request_id, until, on_expiry)` (`policy.rs:666`). Carried by `ArbiterRequest.on_expiry` (`crates/agent-runtime/src/runtime.rs`, struct beside `PermissionArbiter`). UI type in `ui/src/lib/api.ts:481` beside `holds_until`.

State transitions for one held hook request:

```text
pending(holds_until=t, on_expiry=Denied)
  -> answered before t                         : decision reaches this attempt
  -> t passes, >1 pending call or old runtime  : agent denied (Unanswered), row stays pending
  -> t passes, 1 pending call, >= 2.1.295      : pending(holds_until=None, on_expiry=Deferred)
       -> answered                              : session resumed, re-fired hook answered from the decision
```

## E4. Hook event state (`HookGate`, `hooks.rs:226`)

`confirmed: Arc<AtomicBool>` becomes `fired: Arc<Mutex<BTreeSet<String>>>` of event names that called in. `confirmed()` keeps its meaning ("`PreToolUse` fired"). Registered events are one `pub const REGISTERED_EVENTS: &[&str]` read by `hook_settings` and the tests. `SessionMetadata` gains `tervin_hook_events: Vec<String>` (the registered list, copied from `REGISTERED_EVENTS` so the UI holds no second list). Per Thread and event the panel draws: registered, fired (a `HookRun` with `is_tervin` and that `event` exists in `hook_runs`), denied N (N from `denials`, which stays a list of action strings).

## E5. `SessionMetadata.plugins` (`crates/agent-runtime/src/runtime.rs:271`)

`plugins: Vec<String>`, `#[serde(default)]`, from `system/init.plugins` (names). Read by the gate sentence and, once Q2 is decided, by the Ledger sub.

## E6. `HostHooks` trait (`crates/agent-runtime/src/runtime.rs`)

```text
async fn worktree_create(&self, thread: &ThreadId, cwd: &str, name: &str) -> Result<PathBuf, String>
async fn worktree_remove(&self, thread: &ThreadId, path: &str) -> WorktreeRemoval   // removed | kept { uncommitted }
async fn task_completed(&self, thread: &ThreadId, subject: &str) -> Option<String>   // Some(reason) = refuse
```

Signatures are a planning sketch; T027 (worktrees) and the spec 001 dependency (tasks) settle them. Implemented in `crates/tervin-app/src/state.rs` beside `TervinArbiter`.

## E7. Fixed hook socket (US5, US6)

`<tervin_core::paths::runtime_dir()>/hook.sock`, owner-only (`set_owner_only`, `hooks.rs:209`), one per user. Session map: host session id to `ThreadId`, filled by the Codex app-server and Muse adapters as they learn their ids. Unknown id: exit 2, "Tervin does not know this session".

## E8. OSC 99 accumulator (`crates/terminal-core/src/signals.rs`)

Per pane, inside `ChunkAssembler`. Map `i -> { title, body, bytes }`. `d=0` holds; absent `d` or `d=1` emits one `ShellSignal::Notification` and drops the entry; absent `p` (or `p=title`) is the title, `p=body` the body; unknown keys ignored; no `i` and no `d=0` emits immediately. Bounded open ids and bytes per id, each constant with its reason.
