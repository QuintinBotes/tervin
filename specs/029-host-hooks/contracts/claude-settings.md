# Contract: the `--settings` file Tervin passes to Claude Code

Written by `hook_settings` (`crates/agent-runtime/src/claude/hooks.rs:155`), owner-only, one per Thread, removed when the gate drops. The top level has exactly one key, `hooks` (`the_settings_only_add_a_hook_and_nothing_else`, `hooks.rs:753`).

For each event in `REGISTERED_EVENTS` = `PreToolUse`, `PermissionRequest`, `Stop`, `SubagentStart`, `SubagentStop`, `TaskCompleted`, `WorktreeCreate`, `WorktreeRemove`:

```json
{
  "hooks": {
    "<Event>": [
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
    ]
  }
}
```

- `matcher` is present for tool events (`PreToolUse`, `PermissionRequest`); for events with no matcher the key is omitted if T001 shows the runtime rejects it, otherwise `"*"`.
- `onFailure` is present only when the launched binary's `--version` is at least 2.1.295. Below it the key is absent and every other byte is identical.
- `timeout` is `HOOK_TIMEOUT_SECS` at or above 2.1.295; below it, plan Q3.
- Exec form (`args` set). Never shell form, so a `.app` path with spaces is safe (docs/research/2026-11-03-factory/host-claude.md §2).
