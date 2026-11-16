# Data model: 029 host hooks

No SQLite table or column changes. Every type below is in-memory or on an existing wire.

Reconciled after review round 1 (finding 12): E3 is gone, E2 is the closed set of `review-gate.md` D1, E7 went to the follow-up spec, and E9 and E10 are new. After round 2: E2 loses `PermissionDeny` and `Deny`'s `authority` (review-gate D1, D3), E4's "fired" is the server's fired set (D2), and E10 went to the follow-up spec with D7. Where this file and `review-gate.md` differ, the review gate is the plan.

## E1. `HookRequest` (`crates/agent-runtime/src/claude/hooks.rs:149`)

One stdin shape for every Claude event; `hook_event_name` selects the handler, and an empty one is a protocol error that never reaches the arbiter (review-gate D2). Existing fields: `hook_event_name`, `session_id`, `cwd`, `tool_name`, `tool_input`, `tool_use_id`, `permission_mode`. All stay `#[serde(default)]`, unknown fields ignored; validation is per event, after parsing (a tool event needs a non-empty `tool_name` and an object `tool_input`).

Added, each `#[serde(default)]`, each read only after T001b recorded it from a live run (the names are 2.1.325's schema, R13):

| Field | Event | Use |
|---|---|---|
| `transcript_path` | common | `Stop` and `SubagentStop` observations |
| `agent_id`, `agent_type` | `SubagentStart`, `SubagentStop` | the subagent record's key, if T001b shows the stream carries it too (E9) |
| `agent_transcript_path` | `SubagentStop` | raw of the later `subagent.finished` |
| `task_id`, `task_subject`, `task_description`, `teammate_name` | `TaskCompleted` | action `complete: <subject>` (after spec 001) |
| `name` | `WorktreeCreate` | worktree label (after Q1) |
| `worktree_path` | `WorktreeRemove` | which worktree (after Q1) |

`PermissionRequest` carries `tool_name` and `tool_input`, which D2 validates and nothing else reads: the event is observed, never answered with a veto (review-gate D3). Whether it carries `tool_use_id` is contradicted inside the binary (help text yes, schema no, R13); nothing keys on it.

## E2. `HookDecision` and the typed reply (`hooks.rs:162`)

A closed set. The server sends the variant; the client checks it against the event its own stdin names and renders what the host sees (`contracts/hook-replies.md` is the table).

| Variant | Events that admit it | Host sees |
|---|---|---|
| `NoObjection` (renamed from today's silent `Defer`) | every registered event | nothing on stdout, exit 0 |
| `Deny { reason }` | `PreToolUse` | reason on stderr, exit 2 |
| `ProtocolError { reason }` | every registered event | nothing on stdout; exit 2 with the reason on `PreToolUse`, exit 1 with a `Tervin hook:` line elsewhere |

No variant renders anything on stdout, and none can express `allow`, `ask`, `defer` or `approve`. `tervin_never_returns_allow_so_it_can_only_tighten` walks every (event, variant) pair the table admits, and the older server's replies the client still reads, and asserts the stdout is empty. Removed after round 2: `PermissionDeny { message }`, which only the `PermissionRequest` veto produced, and `Deny`'s `authority`, which only review-gate D7 read; both are the follow-up spec's, as is the runtime's `defer`.

## E3. Removed

`HoldExpiry` and `ApprovalRequest.on_expiry` were dropped by the 2026-11-05 review: an expired hold is a denial on every runtime, and the UI reads the hold's length from `holds_until - created_at`. The `Deferred` arm went with US3 to the follow-up spec.

## E4. Hook event state (`HookGate`, `hooks.rs:287`)

`confirmed: Arc<AtomicBool>` becomes `fired: Arc<Mutex<BTreeSet<String>>>` of event names that called in with a valid payload: a name in `REGISTERED_EVENTS` whose payload passed review-gate D2's validation, and nothing else. `confirmed()` keeps its meaning ("a valid `PreToolUse` fired"). Registered events are one `pub const REGISTERED_EVENTS: &[&str]` read by `hook_settings` and the tests. `SessionMetadata` gains `tervin_hook_events: Vec<TervinHookEvent>`, `TervinHookEvent { event: String, fired: bool }`, one entry per event in the registration actually written for this launch (six from 2.1.325, `PreToolUse` alone below), with `fired` read from the gate's set when `session_metadata()` reads `hook_runs`; so the UI holds no second list and cannot draw a fired event that was not registered. Per Thread and event the panel draws: registered, fired (that flag, and nothing else), denied N (N from `denials`, which stays a list of action strings).

`HookRun.is_tervin` is not evidence of a consultation, and the panel does not read it for "fired": a Tervin run that answered with silence carries neither marker (review-gate F16, round 2 finding 5).

## E5. `SessionMetadata.plugins` (`crates/agent-runtime/src/runtime.rs:271`)

`plugins: Vec<String>`, `#[serde(default)]`, from `system/init.plugins` (names). What any sentence says about it waits on Q5.

## E6. `HostHooks` trait (`crates/agent-runtime/src/runtime.rs`)

```text
async fn worktree_create(&self, thread: &ThreadId, cwd: &str, name: &str) -> Result<PathBuf, String>
async fn worktree_remove(&self, thread: &ThreadId, path: &str) -> WorktreeRemoval   // removed | kept { uncommitted }
async fn task_completed(&self, thread: &ThreadId, subject: &str) -> Option<String>   // Some(reason) = refuse
```

Signatures are a planning sketch; T027 (worktrees) and the spec 001 dependency (tasks) settle them. Implemented in `crates/tervin-app/src/state.rs` beside `TervinArbiter`.

## E7. Moved

The fixed hook socket for Codex and Muse went with US5 and US6 to the follow-up spec.

## E8. OSC 99 accumulator (`crates/terminal-core/src/signals.rs`)

Landed with spec 039 (T056 to T058). Per pane, inside `ChunkAssembler`. Map `i -> { title, body, bytes }`. `d=0` holds; absent `d` or `d=1` emits one `ShellSignal::Notification` and drops the entry; absent `p` (or `p=title`) is the title, `p=body` the body; unknown keys ignored; no `i` and no `d=0` emits immediately. Bounded open ids and bytes per id, each constant with its reason.

## E9. Subagent record (`crates/agent-runtime/src/claude/normalize.rs`, review-gate D5)

Per subagent, keyed by the one field T001b shows both the hook payload and the stream line carry; no record is made from the hook if there is none.

```text
started { type, description, counts, stop_attempted_at?, agent_transcript_path? }
  -> finished                     (terminal; from task_notification completed or the parent tool's result)
```

- A start is emitted by whichever source with a matched key arrives first; the other enriches and emits nothing.
- `SubagentStop` sets `stop_attempted_at` and keeps the transcript path; it never moves the record to `finished`.
- `task_progress` updates counts in either arrival order until `finished`; nothing after `finished` emits.
- A stop or completion for a key with no record is `runtime.unclassified` with its raw.

## E10. Moved

The refused-call set went with review-gate D7 to the follow-up spec after round 2 (findings 2 to 4): reconciling only `PreToolUse` refusals left other echoes miscredited, an error result does not establish an echo, and below 2.1.295 a result can arrive before the refusal is recorded.
