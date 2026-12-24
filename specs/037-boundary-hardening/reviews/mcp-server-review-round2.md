# Spec 037 design review: mcp-server, round 2

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-037-review-brief-mcp-server-round2.txt` (codex-cli 0.169.0; 104,053 tokens) against d878a002 on wave-3-boundary-hardening. The final answer is recorded below unedited.

```

Reviewed `wave-3-boundary-hardening` at `d878a002c5c500b989a5fcb00eaf2108cf0fd7f0`. `mcp_server.rs` is unchanged from round 1. No files changed; this was a static review, with no tests run.

| Finding | Status | Assessment |
|---|---|---|
| M1 — P2 | **CLOSED** | The admission check precedes `record_seen`, argument cloning, tools and Ledger recording. Off notifications return without effects. The modern regression case is required. [plan.md:529](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:529), [tasks.md:206](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/tasks.md:206). |
| M2 — P3 | **OPEN** | The method policy and cache explanation are settled, but the selected refusal code is forbidden by the modern revision. Replace `-32050` as described below. [plan.md:538](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:538). |
| M3 — P3 | **CLOSED** | Refusals explicitly write nothing; tests preserve Ledger count, head hash and `SEEN_KEY`. [plan.md:554](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:554), [tasks.md:206](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/tasks.md:206). |
| M4 — P3 | **CLOSED** | The reason, byte semantics, response, termination and boundary tests are specified, including completion without EOF. [plan.md:564](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:564), [tasks.md:206](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/tasks.md:206). |
| M5 — P3 | **CLOSED** | Strict UTF-8, `-32700`, continuation and genuine I/O failure behavior are explicit. [plan.md:575](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:575). |
| M6 — P3 | **CLOSED** | Exact `"on"`, failed-read refusal, no remembered fallback, admission semantics and a real-file failure test are specified. [plan.md:559](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:559), [tasks.md:206](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/tasks.md:206). |

1. **P3 — Replace `SWITCHED_OFF_CODE = -32050`.**

   [plan.md:539](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:539), [tasks.md:207](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/tasks.md:207).

   Neither revision assigns `-32050` a named error. However, **unassigned does not mean available**: 2026-07-28 reserves `-32020` through `-32099` exclusively for MCP and expressly forbids implementations from emitting undefined codes there. It also prohibits new allocations in the legacy `-32000` through `-32019` range. Use an application-defined code outside JSON-RPC’s reserved range—for example, **`1001`**, documented as Tervin’s switched-off error. Keep the proposed message and data. [Modern error-code rules](https://modelcontextprotocol.io/specification/2026-07-28/basic#error-codes).

   I found no special handling of `-32050` in the official TypeScript and Python SDK paths checked: they propagate it as an ordinary MCP error. This is bounded evidence, not a guarantee about every client. The TypeScript SDK does assign connection-closed and timeout meanings to `-32000` and `-32001`, and specially handles `-32042` for URL elicitation; none is suitable here. [TypeScript error definitions and handling](https://raw.githubusercontent.com/modelcontextprotocol/typescript-sdk/v1.x/src/types.ts), [Python response handling](https://raw.githubusercontent.com/modelcontextprotocol/python-sdk/v1.x/src/mcp/shared/session.py).

2. **P3 — Qualify the promise that every request reports “off.”**

   [plan.md:549](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:549), [tasks.md:207](/Users/quintinbotes/Projects/tervin-boundary-hardening/tasks.md:207).

   “Every request it makes is told the server is off at once” contradicts the specified exceptions:

   - Notifications receive no reply.
   - Unsupported revisions receive `-32022`.
   - Modern `ping` and unimplemented methods receive `-32601`.
   - Admission can wait for the switch read.

   Say instead: **supported requests admitted while disabled receive the switched-off error; notifications remain silent, and revision/method errors retain their specified responses. None reaches bookkeeping or a tool.**

   The cache correction is otherwise sound. Modern clients may even serve stale definitions after a failed refresh, so expiry does not guarantee disappearance from the client’s interface. Refusing calls enforces withdrawal. [MCP caching rules](https://modelcontextprotocol.io/specification/2026-07-28/server/utilities/caching).

3. **The oversized-line policy is acceptable as designed.**

   [plan.md:564](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:564), [mcp_server.rs:575](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/mcp_server.rs:575), [ctl.rs:543](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/ctl.rs:543).

   I would keep **`-32600`, `id: null`**, with a message explicitly naming the size limit. Being unparsed does not establish malformed JSON: a perfectly valid request padded with whitespace can exceed the bound. `-32700` is therefore not inherently more accurate. JSON-RPC does not prescribe a specific oversized-frame error; treating this as a request rejected by the server’s size policy is reasonable. The unknown ID justifies `null`. [JSON-RPC error definitions](https://www.jsonrpc.org/specification#error_object).

   Keeping **`InvalidData` and a failed process exit** is also reasonable. Normal EOF and termination for prohibited input are distinguishable outcomes. `ctl` returns from one connection handler while its listener survives; that is not an exit-status precedent for this stdio subprocess. MCP permits server-initiated shutdown and does not mandate a successful exit for this condition. [Stdio shutdown](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/stdio#shutdown).

   Flush once, do not drain, and terminate as specified. Clients may treat the uncorrelated error as a transport diagnostic rather than completing a particular pending request.

4. **No off-path database-write or tool bypass exists in the amended ordering.**

   The decisive requirement is that **every off branch returns before `record_seen`**, including branches preserving `-32601`. Preserving the error must not mean falling through the existing handler.

   | Input while off | Result under the amended design |
   |---|---|
   | `initialize` carrying modern `_meta` | The existing `initialize` exception selects legacy handling; it still encounters the admission guard before its write. |
   | Non-`initialize` request carrying an unsupported revision | Returns the existing version error before the guard; that path writes nothing. |
   | Modern unimplemented method | Returns `-32601` from the off path, before modern protocol bookkeeping. |
   | Batch array | The existing handler does not dispatch array elements. String-key lookups find no ID or method; it returns silently without writes. |
   | Supported request with `"id": null` | `Some(Value::Null)` is distinct from an absent ID. It receives the off error with null ID and cannot reach the tool. |
   | Notification naming `tools/call` | Returns silently before argument cloning, tool execution or recording. |

   Relevant existing paths: [mcp_server.rs:395](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/mcp_server.rs:395), [mcp_server.rs:405](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/mcp_server.rs:405), [mcp_server.rs:422](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/mcp_server.rs:422).

   **P3, inherited limitation:** batches and other non-object JSON are silently discarded because missing-ID detection doubles as notification detection. That is not proper malformed-envelope validation, but it supplies no route around the off guard. Also, null request IDs are forbidden by both MCP revisions; the behavior above describes this handler’s permissiveness. [mcp_server.rs:395](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/mcp_server.rs:395), [legacy request rules](https://modelcontextprotocol.io/specification/2025-06-18/basic#requests), [modern request rules](https://modelcontextprotocol.io/specification/2026-07-28/basic#requests). This does not require batch support to begin T062/T063.

**NO-GO for starting T062 and T063 as written.** Change the switched-off code to an application-defined value such as `1001`, update its rationale and test expectations, and qualify the “every request reports off” documentation. No change is required to the admission ordering, zero-write policy, byte bound, strict UTF-8 recovery, or `InvalidData` termination.
```
