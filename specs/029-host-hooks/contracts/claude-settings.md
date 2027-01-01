# Contract: the `--settings` file Tervin passes to Claude Code

Written by `hook_settings` (`crates/agent-runtime/src/claude/hooks.rs:213`), owner-only, one per Thread, removed when the gate drops. The top level has the key `hooks`, and beside it only what `LeaveOut::claude_settings` writes for the project (#1070): `enabledPlugins`, and `allowedMcpServers` or `deniedMcpServers` (`the_settings_only_add_a_hook_and_nothing_else`, `hooks.rs:850`). Which events and which keys appear at which version is `hook-replies.md`'s matrix; this file is the shape.

From 2.1.325 (`FULL_REGISTRATION_SINCE`), one entry for each event in `REGISTERED_EVENTS` = `PreToolUse`, `SessionStart`, `PermissionRequest`, `SubagentStart`, `SubagentStop`, `Stop`, `TaskCompleted` (`WorktreeCreate` and `WorktreeRemove` after Q1 and Q7). Below it, `PreToolUse` and `SessionStart`, the sign that the file was read (#1070).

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
            "args": ["--tervin-hook", "<socket_dir>/h-<short id>.sock"],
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
            "args": ["--tervin-hook", "<socket_dir>/h-<short id>.sock"],
            "timeout": <hook timeout seconds>,
            "statusMessage": "Checking Tervin Rules"
          }
        ]
      }
    ]
  }
}
```

- `matcher: "*"` on `PreToolUse` and `PermissionRequest`; omitted on the others.
- `onFailure: "block"` on the `PreToolUse` handler only, and only when the launched binary's `--version` is at least 2.1.295. Never on any other event (`hook-replies.md`).
- `timeout` is `hook_timeout_secs(fails_closed)`: 60 from 2.1.295, 5 below (landed, plan Q3).
- Exec form (`args` set). Never shell form, so a `.app` path with spaces is safe (docs/research/2026-11-03-factory/host-claude.md §2).
