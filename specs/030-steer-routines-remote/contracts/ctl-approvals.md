# Contract: `tervin ctl list-approvals` and `tervin ctl answer`

Line-delimited JSON on the existing control socket (`crates/tervin-app/src/ctl.rs`). Both verbs
are constants in `crates/tervin-app/src/cli.rs` beside `VERB_LIST_RUNS`, rendered by `tervin man`
and the completion scripts from the `CTL` table (`cli.rs:203`).

## `list-approvals` (reads, ungated, bounded by `crate::disclosure`)

Request: `{"verb":"list-approvals"}`
Reply:

```json
{ "ok": true, "approvals": [
  { "id": "...", "action": "rm -rf build", "kind": "shell", "risk": "moderate",
    "reason": "...", "deadline": "waits", "created_at": "2026-11-04T02:14:00Z",
    "interceptable": true, "digest": "<64 lowercase hex>" } ] }
```

Nothing else from `ApprovalRequest` is served (see `data-model.md`). No audit row: a read is not a
decision (`ctl.rs` read-surface comment above `MOST_THREADS`).

## `answer` (acts)

Request:

```json
{ "verb": "answer", "request_id": "...", "outcome": "deny" | "allow_once",
  "digest": "<64 hex>", "tool": "telegram-bridge" }
```

Order of checks, each refusal a sentence with `"ok": false`, nothing run, request left pending:

1. `outcome` not one of the two words: usage refusal.
2. `allow_once` while decision 3 is not taken (default): refused, sentence names the decision and
   says only `deny` is taken over the socket.
3. (only if decision 3 permits grants) `digest` differs from the digest of the pending request's
   `action`: refused, "the text changed since you read it".
4. (only if decision 3 permits grants) `interceptable` is false: refused.
5. (only if decision 3 permits grants) risk is High or Critical: refused, "the sensor cannot be
   pressed from a socket".
6. Otherwise `resolve_request(state, request_id, outcome, actor)` with
   `actor = ActionContext::external(tool, cwd).actor`, i.e. `external tool “<tool>”` (typographic
   quotes), or `an unnamed external tool` for an empty `tool`.

`deny` takes no digest check: a refusal of an altered request still refuses.

Reply: `resolve_request`'s own `{ "result": "denied" | "approved" | "unknown", "command": null }`
plus `"ok": true`. `unknown` is "answered somewhere else", nothing written.

The `tervin ctl answer <request-id> deny|allow_once --digest <hex>` client always sends
`"tool": "tervin ctl"` (`CLI_TOOL`, `ctl.rs:1133`); a bridge on the raw socket sends its own name.

With external control off, nothing is bound and the client prints `NOT_SERVING` (exit 3), as for
every other verb.
