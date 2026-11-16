# Spec 037 design review: edit-and-run, round 1

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-037-review-brief-edit-and-run.txt` (codex-cli 0.169.0; 116,771 tokens) against 4e1e97d3 on wave-3-boundary-hardening. The final answer is recorded below unedited.

```

Reviewed branch `wave-3-boundary-hardening` at `4e1e97d`, read-only. No files changed; no tests run.

1. **P2 — “edited and re-run” asserts an execution that does not happen.**

   Concrete input: a live ACP agent requests `rm -rf build`; the person edits it to `ls build` and selects “Run edited command.”

   The proposed arm would deny the original request with “edited and re-run by the user.” But the host only returns the edited text ([commands.rs:3029](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/commands.rs:3029)). The renderer publishes that response and refreshes approvals; it neither evaluates nor submits the command ([store.ts:7091](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/store.ts:7091)).

   Only a workflow/notebook step runner consumes `re_evaluate`, filters by its own request ID, and loops through evaluation ([steprunner.ts:1137](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/steprunner.ts:1137), [steprunner.ts:1056](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/steprunner.ts:1056)). It does not consume an agent’s request.

   Thus the premise that the agent’s edited command already runs in the person’s pane is unsupported by this code. Even for a workflow step, subsequent evaluation can deny the edit ([steprunner.ts:1025](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/steprunner.ts:1025)).

   Use a reason stating the completed decision, such as **“Original request denied because the user edited the command.”** Do not claim re-evaluation or execution has completed.

2. **P2 — Leaving the renderer unchanged preserves a false “nothing decided, agent still waiting” response.**

   Concrete input: resolve the edited agent request successfully, then let the subsequent `rulesPending` call fail. `refreshApprovals` preserves the old pending list on failure ([store.ts:7074](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/store.ts:7074)). The sheet remains visible and interprets `re_evaluate` through `NOT_CONFIRMED` ([ApprovalSheet.tsx:60](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/ApprovalSheet.tsx:60), [ApprovalSheet.tsx:164](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/ApprovalSheet.tsx:164)).

   Its displayed sentence says:

   > “Nothing was decided about the original either, and the agent is still waiting.”

   That sentence is at [strings.ts:658](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/strings.ts:658). With the proposed change, the original request has been removed, denied, and its waiter released. Both claims become false.

   Keep the wire word if desired, but update the renderer’s interpretation and copy to distinguish **the original request being settled** from **the edited command’s separate disposition**.

3. **P3 — Reason delivery is adapter-specific; the hold receiver test cannot establish what every agent receives.**

   An ACP `session/request_permission` denial uses the reason in Tervin’s timeline, then sends only a selected rejection option ID—or cancellation—to the agent ([acp/mod.rs:1692](/Users/quintinbotes/Projects/tervin-boundary/crates/agent-runtime/src/acp/mod.rs:1692)). It sends neither edited text nor the reason.

   Claude Code’s hook sends the denial reason ([hooks.rs:512](/Users/quintinbotes/Projects/tervin-boundary/crates/agent-runtime/src/claude/hooks.rs:512)); ACP’s file-write and terminal-create refusals also send reasons ([acp/mod.rs:1973](/Users/quintinbotes/Projects/tervin-boundary/crates/agent-runtime/src/acp/mod.rs:1973), [acp/mod.rs:2080](/Users/quintinbotes/Projects/tervin-boundary/crates/agent-runtime/src/acp/mod.rs:2080)).

   Revise the design and T045 documentation accordingly. The proposed receiver test proves delivery to the arbiter, not delivery over each agent protocol.

4. **P3 — The existing integration test explicitly requires the behavior being replaced.**

   [approval_decision_path.rs:461](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/tests/approval_decision_path.rs:461) asserts that editing writes **no decision row for the original command**. T044 will invalidate it.

   Update that test alongside T043: assert one denial for the original, no decision for the edited text yet, and no inherited approval. Its subsequent explicit `rules.evaluate` call ([approval_decision_path.rs:473](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/tests/approval_decision_path.rs:473)) does not prove that the application automatically re-evaluates an agent’s edit.

The remaining answers:

- **“Denied” is the correct audit decision.** It describes the original request’s disposition; the detail can explain the edit. A new `replaced` value would display literally in Settings’ audit list, without denial styling ([rules.tsx:215](/Users/quintinbotes/Projects/tervin-boundary/ui/src/surfaces/settings/rules.tsx:215)). However, the audit-to-gate parser recognizes only `allowed`, `approved`, `denied`, and `unanswered`; `replaced` becomes unknown ([store.rs:2676](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/store.rs:2676)). Where that row supplies a Block’s gate, `ledger.rs` would fall back to `Ungated` ([ledger.rs:165](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/ledger.rs:165)).

- **Runs, Ledger, and MCP do not directly display audit decision strings.** They read sealed Run rows ([work.rs:828](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/work.rs:828), [commands.rs:5811](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/commands.rs:5811), [mcp_server.rs:235](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/mcp_server.rs:235)). **P3 limitation:** this change alone adds no refusal Run: the held-denial branch simply returns `ArbiterDecision::Deny`, without calling `record_refusal` ([state.rs:2749](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/state.rs:2749)). Ordinary human denials share that existing omission. Neither audit word fixes it.

- **Release can precede evaluation.** `Holds::release` sends immediately ([state.rs:2452](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/state.rs:2452)); renderer processing happens after the host returns. That ordering is correct for closing the original request. It requires no synchronization with a separate human command. It becomes misleading only if the reason claims that command was already evaluated or run.

- **There is no additional production `ReEvaluate` path to repair.** The other production direct call to `RulesEngine::resolve` supplies a fixed `Deny` ([ctl.rs:973](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/ctl.rs:973)). The sibling match in [state.rs:3150](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/state.rs:3150) is a test fixture. `once_only` still refuses edits before removal ([policy.rs:699](/Users/quintinbotes/Projects/tervin-boundary/crates/rules-engine/src/policy.rs:699)).

- **A timed-out hook or ended session does not invalidate a later human-decision audit row.** Hook timeout abandons the waiter and records `unanswered` ([state.rs:2753](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/state.rs:2753)); a later denial records a later event. Release tolerates absent or closed receivers ([state.rs:2452](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/state.rs:2452)). Neither release nor the audit row proves receipt by the agent, or that Tervin prevented an already-ended attempt.

**NO-GO for starting T043 and T044 as written.** Amend the design to use a reason that claims only the original denial; explicitly limit automatic re-evaluation to the existing step-runner path; update the renderer’s settled-request interpretation and copy; state adapter-specific reason delivery; and include updating the contradictory integration test. Keep `denied`, the existing wire response, and the unchanged `once_only` refusal.
```
