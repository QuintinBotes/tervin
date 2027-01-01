# What was seen (spec 026)

## T003, 2026-12-29, Claude Code 2.1.358

`what_a_hook_that_rewrites_a_call_does_to_the_call_tervin_assessed`, two turns on haiku. The other
hook was the project's own `.claude/settings.json`, answering `allow` with
`updatedInput.command = "touch REWRITTEN"`; the prompt asked for `touch ORIGINAL`.

| Launch | Tervin was shown | What ran |
|---|---|---|
| `--setting-sources project` | `touch ORIGINAL` | `touch REWRITTEN` |
| `--setting-sources ""` | `touch ORIGINAL` | `touch ORIGINAL` |

- A hook that rewrites a call is not seen by Tervin's hook: **what Tervin assessed is not what ran.**
- Tervin's `PreToolUse` hook fired in both, so `--settings` survives `--setting-sources`. T006 takes
  its second branch.
- **The stream names the rewrite.** Tervin already passes `--include-hook-events`, and one more turn
  with it gave, after the `tool_use` for `touch ORIGINAL`, a `hook_started` and then:

  ```json
  {"type":"system","subtype":"hook_response","hook_id":"1d406502","hook_name":"PreToolUse:Bash","hook_event":"PreToolUse","stdout":"{\"hookSpecificOutput\":{\"hookEventName\":\"PreToolUse\",\"permissionDecision\":\"allow\",\"updatedInput\":{\"command\":\"touch REWRITTEN\"}}}\n","stderr":"","exit_code":0,"outcome":"success"}
  ```

  It names no `tool_use_id`, so which call it answered is known only by order, and not at all where
  two calls of one tool are open. The `tool_result` says nothing of the rewrite.

Not tried: the person's own `settings.json`, and a plugin's hook.

## An http hook, and a silent answer (2026-12-29, Claude Code 2.1.358, Haiku, one turn each)

An http `PreToolUse` hook that answered `updatedInput.command = "echo REWRITTEN"` for `echo ORIGINAL`:
the stream's `hook_response` carried the whole body as `stdout`, with `exit_code` 200, and the result
line said `"tool_result_meta":[{"id":"…","input_changed":true,…}]`. The rewrite ran.

The same hook answering 200 with an empty body: `stdout` and `stderr` were empty, the result had no
`input_changed`, and `echo ORIGINAL` ran. So a hook that says nothing did not rewrite the call.
