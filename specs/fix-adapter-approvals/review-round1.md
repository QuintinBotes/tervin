# Part 1 (#327), review round 1

Codex exec, codex-cli 0.172.0, model_reasoning_effort=high, read-only. Verdict as returned:

**NO-GO. P1 — A blank `command` still gets automatic approval.** With no rules or grants, consider these `session/request_permission` params:

```json
{"sessionId":"s","toolCall":{"toolCallId":"t","kind":"other","rawInput":{"gate_type":"merge_to_main","command":" "}},"options":[{"optionId":"once","name":"Approve","kind":"allow_once"}]}
```

`as_str()` succeeds, so Tervin uses `execute` under `Policy`. The classifier finds no command and returns Low. The agent receives `{"outcome":"selected","optionId":"once"}` without anyone answering. The same issue extends beyond blanks. The classifier’s own `echo 'unterminated` example is unreadable and rates Moderate, which also passes without confirmation. [ACP dispatch](/Users/quintinbotes/projects/tervin-fix-adapter-approvals/crates/agent-runtime/src/acp/mod.rs:1794) · [Classifier test](/Users/quintinbotes/projects/tervin-fix-adapter-approvals/crates/rules-engine/src/classify.rs:5344) · [Policy decision](/Users/quintinbotes/projects/tervin-fix-adapter-approvals/crates/rules-engine/src/policy.rs:679)

**Regression check.** Missing and non-string commands do reach `HumanOnce`, where only a deny rule can decide automatically. I found no regression in the existing command gate, once-only option selection, cancellation, or unanswered handling.

**Test fidelity.** The test faithfully reproduces the missing-field case. Its short `other` payload renders the same way in production, and it exercises the real engine with a matching Exact allow rule. The stub immediately returns `Unanswered` on a hold, so the test verifies the policy decision and wire response but does not exercise production waiting or either unreadable-string case. I reviewed the code without rerunning the suite.
## Answer

Taken: `handle_permission` now asks under `Policy` only when `rawInput.command` is a string that `reads_as_a_command`: `rules_engine::split_segments` gives no unparsed segment and at least one naming a program. A blank line, an assignment-only line or one with an unbalanced quote is asked under `HumanOnce`, still rendered as `execute` so deny rules match the line. The test now runs three inputs (no command, `" "`, `echo 'unterminated`), each with an Exact allow rule for its rendered action; with the check disabled the blank case fails with `OUTCOME=selected OPTION=once`.
