## Findings

I reviewed `0ebec0b7` and `621a4ec4` against `609619a4`. `batch-121` advanced during the review, so I pinned the original two-commit comparison.

### P1 — #945 can still report execution while approval is outstanding

**Pre-existing defect, incompletely fixed.** [claude/mod.rs:244–294](crates/agent-runtime/src/claude/mod.rs#L244), [normalize.rs:334–342](crates/agent-runtime/src/claude/normalize.rs#L334), [normalize.rs:418–442](crates/agent-runtime/src/claude/normalize.rs#L418)

1. Tervin's hook returns `NoObjection`.
2. Another hook takes 1.5 seconds to finish.
3. At one second, Tervin emits `command.started`.
4. Claude sends `can_use_tool`. The person refuses.

`asked()` resets the permission evidence but cannot retract the start. AgentBlocks has already opened a Block. The refusal subsequently closes it as failed, and handoff lists it under “Commands run.” The ledger correctly suppresses the execution Run.

The shortcut is documented, but it contradicts the honesty rule and the changelog's unconditional claim. Elapsed time cannot establish execution.

### P2 — A delayed start can resurrect an ended turn

**Introduced.** [normalize.rs:382–388](crates/agent-runtime/src/claude/normalize.rs#L382), [normalize.rs:2065–2079](crates/agent-runtime/src/claude/normalize.rs#L2065), [normalize.rs:2182–2191](crates/agent-runtime/src/claude/normalize.rs#L2182)

After Tervin's hook has no objection, another hook defers the call. Claude returns `stop_reason: "tool_deferred"` before the grace expires, without a tool result. This is the shape captured in [tool-deferred.jsonl:21–24](crates/agent-runtime/tests/fixtures/claude-stream/tool-deferred.jsonl#L21).

The turn becomes Completed. The timer then finds the permission evidence and pending tool intact, emits `command.started`, and changes the Thread back to Executing. Its Block can remain running indefinitely.

An acknowledged interrupt during the grace period has the same problem. Only process disconnection clears both maps.

### P2 — The first timer can start a call before the second answer is delivered

**Introduced.** [claude/mod.rs:288–294](crates/agent-runtime/src/claude/mod.rs#L288), [claude/mod.rs:1873–1889](crates/agent-runtime/src/claude/mod.rs#L1873)

The hook schedules its timer. `can_use_tool` arrives within the grace, the person approves, and the response write stalls because Claude has stopped reading. The existing [blocked-pipe test](crates/tervin-app/tests/claude_asks.rs#L407) establishes that this write can stall.

`n.allowed(call)` restores eligibility before the write. The original timer sees that eligibility and starts the command even if the response never reaches Claude. Timers need to identify the particular decision that scheduled them.

### P2 — A fail-open execution can be dated inside its approval wait

**Pre-existing timing defect, retained by the new fallback.** [normalize.rs:1401–1405](crates/agent-runtime/src/claude/normalize.rs#L1401), [normalize.rs:1581–1592](crates/agent-runtime/src/claude/normalize.rs#L1581), [normalize.rs:441](crates/agent-runtime/src/claude/normalize.rs#L441)

An older runtime announces Bash, Tervin holds it, the hook client disappears, and the runtime proceeds after its timeout. A structured successful result correctly triggers a start and completion. But no `allowed()` occurred, so the start is backdated to the assistant line. The Block and ledger include the approval wait in execution time.

### P2 — Parallel background calls can exchange results

**Pre-existing.** [normalize.rs:435–436](crates/agent-runtime/src/claude/normalize.rs#L435), [agent_blocks.rs:139–145](crates/tervin-app/src/agent_blocks.rs#L139), [handoff.rs:849–865](crates/agent-runtime/src/handoff.rs#L849)

Two background Bash calls A and B start before either launch result arrives. Both omit `call_id`. B's start closes A as Unknown. A's result then supplies B's output and completion, and B's own result has no open Block.

Keeping background launches out of the execution ledger is correct. Discarding their correlation identity also prevents the other consumers from pairing them correctly.

### P2 — #946 records unreadable settings as enforced refusals

**Introduced ledger classification, pre-existing error handling.** [mcp_server.rs:603–606](crates/tervin-app/src/mcp_server.rs#L603), [mcp_server.rs:782–795](crates/tervin-app/src/mcp_server.rs#L782), [knowledge.rs:552–559](crates/tervin-app/src/knowledge.rs#L552)

With MCP enabled, an unreadable `knowledge.serve_enabled` value causes `kv_get` to fail. `.ok().flatten()` treats that failure as switched off. The call now seals `refused / enforced_deny` and says project knowledge is off, although the setting could not be read.

The passages and project-index switches have the same issue. Withhold the data and record `failed / ungated`.

### P3 — Ledger failure text comes from the client-facing response

**Introduced.** [mcp_server.rs:1012–1030](crates/tervin-app/src/mcp_server.rs#L1012)

`intent_of` copies up to 300 bytes of arbitrary error text into the permanent ledger. Board errors can include stored row identifiers and unrecognised values. [disclosure.rs:398–408](crates/tervin-app/src/disclosure.rs#L398) subsequently serves that intent to other readers. Prefer a deliberately selected ledger reason independent of the wire response.

## Checks that held

- Hook-before-line and line-before-hook work for distinct call IDs. An early successful result starts and completes the call once.
- Parallel holds preserve the waiting state until the last release in the ordinary case. Dropping a waiting future releases its hold. I found no new normalizer lock held across an await.
- MCP note validation, limits, declined forms, ordinary failures and successful calls otherwise follow the planned outcome and gate mapping. Unknown tools, outstanding forms and JSON-RPC errors leave no Run.
- The ledger seal implementation and SQLite schema are unchanged. `git diff --check` passed.

This was a read-only source and fixture review. I did not run the test suites or a live Claude session. Nothing was changed.

**NO-GO**