# Spec 037 design review: mcp-server, round 1

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-037-review-brief-mcp-server.txt` (codex-cli 0.169.0; 109,899 tokens) against 4e1e97d3 on wave-3-boundary-hardening. The final answer is recorded below unedited.

```

Reviewed `wave-3-boundary-hardening` at `4e1e97d37e6b8fa64d190a3579279f3d274356a7`. No files changed; this was a static review, with no tests run.

1. **P2 — Require the switch check before protocol bookkeeping.**  
   [mcp_server.rs:422](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/mcp_server.rs:422), [mcp_server.rs:128](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/mcp_server.rs:128), [mcp_server.rs:454](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/mcp_server.rs:454).

   Start with the switch on and send:

   ```json
   {"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}
   {"jsonrpc":"2.0","method":"notifications/initialized"}
   ```

   Commit `mcp.server_enabled = "off"` through the second connection, then send:

   ```json
   {"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28"},"name":"tervin_recent_runs","arguments":{"limit":1,"failed_only":true}}}
   ```

   Today, the server updates `protocol.seen.tervin-mcp`, runs the tool and appends a Ledger row. With a check added **inside the existing `tools/call` arm**, it would refuse the tool but still update `protocol.seen.tervin-mcp`: `record_seen` has already run.

   The design must explicitly place the guard before `record_seen`, argument cloning, tool execution and Ledger recording. Off notifications must also have no side effects and receive no reply. T062’s handshake-only coverage would miss this modern-request write.

2. **P3 — Refuse all the supported methods while off; distinguish cached definitions from permission.**  
   [mcp_server.rs:93](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/mcp_server.rs:93), [mcp_server.rs:431](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/mcp_server.rs:431).

   I recommend the same `SWITCHED_OFF` JSON-RPC error for `tools/call`, `tools/list`, modern `server/discover`, legacy `initialize` and legacy `ping`. Preserve the existing revision distinctions: modern `ping` remains unimplemented. Pure protocol validation may precede the guard; database bookkeeping may not.

   If **only calls refuse**, a modern client can retain its tool definitions for the remaining 60 seconds. Its next call learns that access is off, but subsequent discovery/list refreshes still advertise the same tools and renew their TTL indefinitely. The comment claiming that a minute bounds switch-related list staleness is then inaccurate. Successful initialization and ping provide no indication of withdrawal either.

   If **the supported methods also refuse**, cached definitions still survive until expiry, but every attempted supported request immediately reports the disabled state, and refresh cannot renew a successful advertisement. Neither policy can erase an existing client cache. The call guard must enforce withdrawal independently of TTL. Legacy lists carry no TTL, so their client may retain definitions throughout the session.

   Returning an explicit disabled error also preserves the distinction between “disabled” and “this server has no tools.”

3. **P3 — Do not record a switch-off refusal in the Ledger.**  
   [mcp_server.rs:210](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/mcp_server.rs:210), [mcp_server.rs:333](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/mcp_server.rs:333).

   Refusal should perform only the switch read and write the protocol response. It should write neither a Ledger row nor protocol-seen metadata.

   The module’s attribution rule concerns answered tool queries. A disabled surface has supplied no historical facts. Recording its refusals would authorize continued database writes after withdrawal. Moreover, the existing `record` function always records `Outcome::Ok` with `Gate::Ungated`; reusing it would misstate the refusal.

   T062 should assert unchanged Ledger contents/head and unchanged `SEEN_KEY`, alongside the error and absence of disclosed tool data.

4. **P3 — A 1 MiB bound is acceptable, provided its meaning and reason are explicit.**  
   [mcp_server.rs:166](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/mcp_server.rs:166), [mcp_server.rs:507](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/mcp_server.rs:507), [ctl.rs:120](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/ctl.rs:120).

   Useful tool arguments require only hundreds of bytes including the envelope. However, the current parser also accepts arbitrary whitespace, string IDs and additional metadata; the advertised argument schema does not establish a maximum accepted wire size.

   One MiB is therefore a generous resource ceiling, rather than a payload requirement. The reason for bounding unterminated input applies equally to MCP. The control socket’s command-line-specific explanation does not fully describe MCP; either generalize that explanation when sharing the constant or give MCP its own documented constant.

   Match `ctl` precisely: count raw bytes **including the newline**, accept at most `MAX_LINE_BYTES`, and reject upon reading byte `MAX_LINE_BYTES + 1`. Answer once, flush and return without draining the tail. Specify the error code and `id: null`, since the oversized input has not been parsed.

   Add exact-limit and one-byte-over tests. The unterminated-input test must keep the client’s write side open until the response and server completion are observed; otherwise it could accidentally prove EOF handling.

5. **P3 — Reject invalid UTF-8 strictly, answer a parse error and continue.**  
   [mcp_server.rs:498](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/mcp_server.rs:498), [mcp_server.rs:508](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/mcp_server.rs:508), [ctl.rs:557](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/ctl.rs:557).

   For bytes `FF 0A` followed by a valid legacy ping line, today `serve` returns an error before answering either line. Recommend one `-32700` response with `id: null`, followed by the normal ping response when enabled.

   A bounded line ending in LF has retained its framing despite invalid encoding, so continuation is consistent with the existing malformed-JSON behavior. Use strict UTF-8 validation; copying `ctl`’s lossy decoding could turn malformed bytes inside a JSON string into an accepted request. Genuine reader/writer I/O errors should still terminate the session.

6. **P3 — Failed switch reads already resolve to off; preserve and test that behavior.**  
   [mcp_server.rs:376](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/mcp_server.rs:376), [store.rs:233](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/store.rs:233), [store.rs:2510](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/store.rs:2510).

   Ordinary WAL writes generally coexist with reads, but WAL does not eliminate `SQLITE_BUSY`; I/O failures can also prevent reads. The five-second busy timeout does not guarantee success. See SQLite’s [WAL concurrency exceptions](https://www.sqlite.org/wal.html#sometimes_queries_return_sqlite_busy_in_wal_mode) and [I/O error definition](https://www.sqlite.org/rescode.html#ioerr).

   `kv_get` propagates errors. `enabled` converts an error to `None` and accepts only `Some("on")`, so failure already means off. Never retain a previous successful “on” value as fallback.

   Add a real-file failure test—for example, make `kv` unavailable through the second connection—and assert refusal without tool execution or bookkeeping writes. Define switch-off as a successfully committed change observed at request admission; this design does not cancel an already admitted call.

**NO-GO for starting T062 and T063 as currently specified.** Amend the design to require the guard before `record_seen`, settle the supported-method refusal policy, preserve zero writes on refusal, define strict UTF-8 recovery and byte-boundary behavior, and expand T062 to cover modern requests, unchanged bookkeeping, failed switch reads and exact framing limits. The bounded-read approach and existing fail-closed `enabled` function are otherwise suitable.
```
