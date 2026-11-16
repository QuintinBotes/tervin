# Contract: the `--settings` file Tervin passes to Claude Code

Written by `hook_settings` (`crates/agent-runtime/src/claude/hooks.rs:213`), owner-only, one per Thread, removed when the gate drops. The top level has exactly one key, `hooks` (`the_settings_only_add_a_hook_and_nothing_else`, `hooks.rs:850`). Which events and which keys appear at which version is `hook-replies.md`'s matrix; this file is the shape.

From 2.1.325 (`FULL_REGISTRATION_SINCE`), one entry for each event in `REGISTERED_EVENTS` = `PreToolUse`, `PermissionRequest`, `SubagentStart`, `SubagentStop`, `Stop`, `TaskCompleted` (`WorktreeCreate` and `WorktreeRemove` after Q1 and Q7). Below it, `PreToolUse` alone.

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "*",
        "hooks": [
          {
            "type": "command",
            "command": "<tervin executable>",
            "args": ["--tervin-hook", "<runtime_dir>/h-<short id>.sock"],
            "timeout": <hook timeout seconds>,
            "statusMessage": "Checking Tervin Rules",
            "onFailure": "block"
          }
        ]
      }
    ],
    "Stop": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "<tervin executable>",
            "args": ["--tervin-hook", "<runtime_dir>/h-<short id>.sock"],
            "timeout": <hook timeout seconds>,
            "statusMessage": "Checking Tervin Rules"
          }
        ]
      }
    ]
  }
}
```

- `matcher: "*"` on `PreToolUse` and `PermissionRequest`; omitted on the other four.
- `onFailure: "block"` on the `PreToolUse` handler only, and only when the launched binary's `--version` is at least 2.1.295. Never on any other event (`hook-replies.md`).
- `timeout` is `hook_timeout_secs(fails_closed)`: 60 from 2.1.295, 5 below (landed, plan Q3).
- Exec form (`args` set). Never shell form, so a `.app` path with spaces is safe (docs/research/2026-11-03-factory/host-claude.md §2).
