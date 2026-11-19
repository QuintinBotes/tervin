# Contract: `tervin ctl list-approvals` and `tervin ctl answer`

Line-delimited JSON on the existing control socket (`crates/tervin-app/src/ctl.rs`). Both verbs
are constants in `crates/tervin-app/src/cli.rs` beside `VERB_LIST_RUNS`, rendered by `tervin man`
and the completion scripts from the `CTL` table (`cli.rs:203`).

Rewritten on 2026-11-17 around the settled deny-only slice (decision 3; approvals round 1, finding
2, P3). Grants over the socket are T051, a later change with its own review.

## `list-approvals` (reads, ungated, bounded by `crate::disclosure`)

Request: `{"verb":"list-approvals"}`
Reply:

```json
{ "ok": true, "approvals": [
  { "id": "...", "thread_id": "..." , "action": "rm -rf build", "kind": "shell",
    "risk": "moderate", "reason": "...", "deadline": "waits",
    "created_at": "2026-11-04T02:14:00Z", "interceptable": true,
    "digest": "<64 lowercase hex>" } ] }
```

`thread_id` is `null` for a request no Thread raised. Nothing else from `ApprovalRequest` is
served (see `data-model.md`). No audit row: a read is not a decision (`ctl.rs` read-surface
comment above `MOST_THREADS`).

## `answer` (acts, deny-only)

Request:

```json
{ "verb": "answer", "request_id": "...", "outcome": "deny", "tool": "telegram-bridge" }
```

Order of checks, each refusal a sentence with `"ok": false`, nothing read or decided, the request
left pending:

1. `outcome` is `allow_once`: refused, naming decision 3 and saying only `deny` is taken over the
   socket.
2. `outcome` is any other word, or absent: usage refusal.
3. Otherwise the `CtlDeps` closure, which takes `(request_id, actor)` and no outcome, runs
   `resolve_request(state, request_id, Deny { reason: Some(reason) }, actor)` with
   - `actor = ActionContext::external(tool, cwd).actor`, i.e. `external tool “<tool>”`
     (typographic quotes), or `an unnamed external tool` for an empty or blank `tool`;
   - `reason = "Refused by <actor> over Tervin's control socket."`, the sentence the audit
     `decided` row stores and the arbiter hands the waiting runtime, never the engine's default
     "Denied by the user.". What reaches the agent is its host's (approvals round 2, P3): Claude
     Code is handed it as written by its permission prompt, and after "Denied by Tervin
     Rules:" by its hook; an ACP agent reads it on a refused
     `terminal/create` or file write ("Tervin Rules declined: …"), and an ACP
     `session/request_permission` reply carries only the option chosen, so no prose.

No digest is taken: a refusal of an altered request still refuses.

Reply: `resolve_request`'s own `{ "result": "denied" | "unknown" | <the once-only or
confirmation word>, "command": null }` plus `"ok": true`. `unknown` is "answered somewhere else",
nothing written. Only `denied` emits `APPROVAL_RESOLVED_EVENT` with `via: "<tool>"`; every other
producer of that event sends `via: null`.

The `tervin ctl answer <request-id> deny` client always sends `"tool": "tervin ctl"` (`CLI_TOOL`,
`ctl.rs:1133`); a bridge on the raw socket sends its own name. The name is the caller's claim,
stored as sent, control and bidirectional characters included: a label, not an identity.

Any process the socket admits can deny any Thread's held request. 040's access rule, when it
lands, narrows who is admitted and ties no caller to a Thread.

With external control off, nothing is bound and the client prints `NOT_SERVING` (exit 3), as for
every other verb.
