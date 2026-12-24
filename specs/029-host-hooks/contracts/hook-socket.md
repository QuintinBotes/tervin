# Contract: Tervin's hook client and its socket

The client is Tervin's own executable started with `--tervin-hook <socket>` (`crates/tervin-app/src/main.rs:34-35`, `hooks.rs:589`). It is Tervin talking to itself; both ends ship in one binary, but a client and a server from different builds can meet while a Thread runs (a binary rebuilt under a running app), so each reads the other's older shape.

## Request (client to server)

One line: the hook's stdin JSON with newlines replaced by spaces, terminated by `\n`. Bounded by `MAX_PAYLOAD_BYTES` (`hooks.rs:140`). Before connecting, the client parses its own stdin and reads `hook_event_name`; stdin that is not JSON ends there with exit 1 and a `Tervin hook:` line.

## Reply (server to client)

One line of JSON:

```json
{ "reply": <typed reply>, "exit_code": 0 | 1 | 2, "decision": <legacy decision JSON or null> }
```

`reply` is one of, tagged by `kind` (after review round 2: `permission_deny` and `deny`'s `authority` went to the follow-up spec with the `PermissionRequest` veto and review-gate D7):

```json
{ "kind": "no_objection" }
{ "kind": "deny", "reason": "<text>" }
{ "kind": "protocol_error", "reason": "<text>" }
```

`exit_code` and `decision` are for a client older than this contract: `exit_code` is 2 only on a payload the server read as `PreToolUse` (a `deny`, or a `protocol_error` there) and 0 or 1 otherwise, and `decision` carries the reason where an older client reads it (`hookSpecificOutput.permissionDecisionReason`).

Client behaviour, in order:

1. Parse `reply` into the client's own closed enum. An unknown `kind` or a field of the wrong type is a protocol violation.
2. Check the variant against the event its stdin named, using the table in `hook-replies.md`. A variant not admitted is a protocol violation.
3. On a violation, print nothing to stdout, print a `Tervin hook:` line naming it to stderr, and exit with the event's failure code: 2 on `PreToolUse` (with the line as the reason the agent reads), 1 on every other event.
4. Otherwise render what the host sees from the variant (`hook-replies.md`), and exit with that event's code. No variant renders stdout: `no_objection` is exit 0, `deny` is the reason on stderr and exit 2.

5. After flushing the reason to stderr and before exiting 2, send one line, `delivered\n` (`DELIVERED`), on the socket. After a `deny` on an older runtime, the server waits for the line as long as the runtime waits for its hook (`HOOK_TIMEOUT_SECS`), or until the client hangs up. The audit row says `delivered` if the line arrives and `undelivered` otherwise (#236, #210). Older clients send no line. Neither outcome gets a Run. Even when the client reports passing the refusal on, Tervin cannot see whether it then exited 2 (#651). Only a runtime given `onFailure: "block"` gets an `enforced_deny` Run. The server need not wait for the line there because the runtime blocks the call either way. After an exit-0 answer on `PreToolUse` the client sends the same line. The server waits for it only after a person's approval: without it, `undelivered` follows `approved` (#500).

Nothing is printed before step 2 has passed. The client writes nothing on stdout, and the only server text it passes on is a reason (a `deny`'s, a `protocol_error`'s, or an older server's `permissionDecisionReason`), on stderr.

**A reply with no `reply` field** is from an older server, which registered `PreToolUse` alone. On `PreToolUse`: `exit_code` 2 prints `decision.hookSpecificOutput.permissionDecisionReason` (else "Denied by Tervin Rules.") to stderr and exits 2; `exit_code` 0 prints nothing and exits 0, whatever `decision` says, because that server's `"defer"` was its word for no objection; anything else is a violation. On any other event it is a violation.

Transport failures keep their current behaviour, stderr prefix `Tervin hook: ` (`HOOK_STDERR_PREFIX`, `hooks.rs:685`) and exit 1: stdin unreadable, socket unreachable ("This tool call was NOT checked against Tervin Rules"), send failed, no answer within the timeout, an answer that is not JSON. With `onFailure: "block"` each is a block on `PreToolUse`; elsewhere each is non-blocking.

## Fixed socket

Moved to the follow-up spec with US5 and US6.
