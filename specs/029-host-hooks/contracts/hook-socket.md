# Contract: Tervin's hook client and its socket

The client is Tervin's own executable started with `--tervin-hook <socket>` (`crates/tervin-app/src/main.rs:34-35`, `hooks.rs:510`). It is Tervin talking to itself; both ends ship in one binary, so the change is not a compatibility break, but a hook client from an older build can meet a newer server across an update while a Thread runs: the client treats a missing `stdout` as empty.

## Request (client to server)

One line: the hook's stdin JSON with newlines replaced by spaces, terminated by `\n`. Bounded by `MAX_PAYLOAD_BYTES` (`hooks.rs:82`).

## Reply (server to client)

One line of JSON:

```json
{ "decision": <decision JSON or null>, "exit_code": 0 | 1 | 2, "stdout": "<text, may be empty>" }
```

Client behaviour, in order:

1. Print `stdout` verbatim to stdout if non-empty.
2. If `exit_code` is 2, print the reason (`decision.hookSpecificOutput.permissionDecisionReason`, else `Denied by Tervin Rules.`) to stderr.
3. Exit with `exit_code`.

Failure paths keep their current behaviour and stderr prefix `Tervin hook: ` (`HOOK_STDERR_PREFIX`, `hooks.rs:603`) and exit 1: stdin unreadable, socket unreachable ("This tool call was NOT checked against Tervin Rules"), send failed, no answer within the timeout, unreadable answer. With `onFailure: "block"` each of these is a block; without it each is non-blocking, which is the version-gated sentence.

## Fixed socket (US5, US6)

Same framing on `<runtime_dir>/hook.sock`. The server reads `session_id` from the request (Codex) or `MUSE_SESSION_ID` passed by the client in the request line (Muse; how the client forwards it is decided after the T053 probe). Unknown session: `exit_code` 2 with "Tervin does not know this session". `stdout` is `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":...}}` or empty. Never `allow`, `ask` or `defer`.
