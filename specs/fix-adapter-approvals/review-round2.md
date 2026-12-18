# Part 1 (#327), review round 2

Codex exec, codex-cli 0.172.0, model_reasoning_effort=high, read-only. Verdict as returned:

**NO-GO. P1 — An incomplete pipeline can still receive `allow_once` without a person.** With no rules or standing grants, consider these `session/request_permission` params:

```json
{"sessionId":"s","toolCall":{"toolCallId":"t","kind":"other","rawInput":{"command":"echo |"}},"options":[{"optionId":"once","name":"Approve","kind":"allow_once"}]}
```

The pipe requires a second command. `split_segments` drops the empty right-hand side and returns only `echo`, with `unparsed == false`. `reads_as_a_command` therefore selects `Policy`. The classifier passes the line below the confirmation threshold, and the agent receives `{"outcome":"selected","optionId":"once"}`. The readability check needs to preserve incomplete syntax. [Splitter](/Users/quintinbotes/projects/tervin-fix-adapter-approvals/crates/rules-engine/src/classify.rs:537) · [Readability check](/Users/quintinbotes/projects/tervin-fix-adapter-approvals/crates/agent-runtime/src/acp/mod.rs:1942) · [Policy pass](/Users/quintinbotes/projects/tervin-fix-adapter-approvals/crates/rules-engine/src/policy.rs:678)

I found no regression in ordinary command gating, once-only option selection, or unanswered rejection and cancellation. Requests that reach `HumanOnce` skip all three automatic allow paths.

**P3 — Test fidelity.** The three fixtures exercise the real policy decision and wire response. The stub immediately returns `Unanswered` on a hold and uses `ToolCall` where production uses `Command` for `execute`. Those differences do not change these three verdicts. The incomplete-pipeline case is missing. I reviewed the code without rerunning the suite. [Test arbiter](/Users/quintinbotes/projects/tervin-fix-adapter-approvals/crates/agent-runtime/tests/acp_session.rs:1552)
## Answer

Taken, by narrowing what `Policy` may answer rather than widening the readability check: `Policy` now needs the agent's `kind` to be `execute` *and* the line to read as a command. Any other label, a missing one included (it defaults to `other`), is `HumanOnce`, whatever `rawInput.command` holds. The test adds `{"command":"echo |"}` under `kind: other`. `echo |` under `kind: execute` stays under `Policy`: that is the agent asking to run that line, rated by the same classifier every route uses; that `split_segments` reads `echo |` as a complete `echo` is a classifier gap, reported separately rather than worked around here. P3 (test stub uses `ToolCall` and answers `Unanswered` at once): left, as the reviewer notes it does not change the verdicts.
