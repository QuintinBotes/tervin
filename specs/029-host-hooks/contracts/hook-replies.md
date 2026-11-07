# Contract: what Tervin answers per Claude Code event

| Event | Tervin decides | stdout | exit | Timeline event |
|---|---|---|---|---|
| `PreToolUse` | Rules deny | empty | 2 (reason on stderr) | `permission.requested` + `permission.denied { authority: Tervin }` (`gate_events`, `mod.rs:1144`) |
| `PreToolUse` | Rules allow | empty | 0 | none |
| `PreToolUse` | held, answered in time | as above | as above | as above |
| `PreToolUse` | held, expired, not deferrable | empty | 2 (Unanswered reason, `hooks.rs:354-360` wording) | Ledger `EnforcedUnanswered` (arbiter) |
| `PreToolUse` | held, expired, deferrable (US3) | `permissionDecision: "defer"` JSON | 0 | request becomes `on_expiry: deferred` |
| `PermissionRequest` | a standing `Effect::Deny` rule matches | `{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"deny","message":...}}}` | 0 | `permission.denied { authority: TervinPolicy }` |
| `PermissionRequest` | anything else | empty | 0 | none; `can_use_tool` holds (`mod.rs:1055-1080`) |
| `SubagentStart` | always | empty | 0 | `subagent.progress` zero counts |
| `SubagentStop` | always | empty | 0 | `subagent.finished`, transcript path in raw |
| `Stop` | always | empty | 0 | turn boundary recorded; never keeps the model working |
| `TaskCompleted` | Thread from a Board Task whose gates include observed tests and no `test.completed { passed }` since the last prompt (needs spec 001) | empty | 2, "Tervin has observed no test run on this Thread; run the suite the Task names" | `permission.denied { action: "complete: <subject>", authority: Tervin }` |
| `TaskCompleted` | anything else | empty | 0 | `HookRun` row only |
| `WorktreeCreate` | cut under `worktrees_dir()` (BLOCKED on plan Q1) | absolute path | 0 | worktree listed by `thread_worktrees` |
| `WorktreeCreate` | not a repo / no commits | empty | 1, `place_thread`'s sentence on stderr | diagnostic |
| `WorktreeRemove` | `retire_worktree`, never `--force` (BLOCKED on plan Q1) | empty | 0 | kept worktree reported with its uncommitted count |

`allow` appears in no row. The `can_use_tool` control reply keeps answering `allow` (`mod.rs:1111-1112`) because it is the runtime's own prompt, reached after hooks, deny rules, ask rules, the mode and allow rules (FR-002).
