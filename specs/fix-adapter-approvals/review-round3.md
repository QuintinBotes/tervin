# Part 1 (#327), review round 3

Codex exec, codex-cli 0.172.0, model_reasoning_effort=high, read-only. Verdict as returned:

**GO.** I found no P1 or P2. Only an `execute` request with a string command that passes `reads_as_a_command` reaches `Policy`. Every other request reaches `HumanOnce`, where a deny rule can refuse it, but a grant, an allow rule, or a low rating cannot approve it. Readable `execute` lines retain the existing command gate, including the previously reported `echo |` classifier behavior. [ACP dispatch](/Users/quintinbotes/projects/tervin-fix-adapter-approvals/crates/agent-runtime/src/acp/mod.rs:1832) · [Policy decision](/Users/quintinbotes/projects/tervin-fix-adapter-approvals/crates/rules-engine/src/policy.rs:614)

Once-only selection and unanswered handling are intact. ACP waits without a deadline. If the hold ends unanswered, the adapter selects `reject_once` or sends `cancelled`, and records that nobody answered. [Production hold](/Users/quintinbotes/projects/tervin-fix-adapter-approvals/crates/tervin-app/src/state.rs:2799) · [Wire response](/Users/quintinbotes/projects/tervin-fix-adapter-approvals/crates/agent-runtime/src/acp/mod.rs:1849)

**P3 — Test coverage.** The four fixtures faithfully check the real engine’s once-only hold and the agent’s wire response. The stub returns `Unanswered` immediately and uses `ToolCall` for commands, neither of which changes those verdicts. The missing positive control is `kind: "execute"` with `command: "ls"` asserting `Policy`. A change routing every request to `HumanOnce` would still pass these four cases, and the existing ACP allow test’s arbiter ignores `answering`. This was a read-only review. I did not rerun the suite. [Regression test](/Users/quintinbotes/projects/tervin-fix-adapter-approvals/crates/agent-runtime/tests/acp_session.rs:1553) · [Existing test arbiter](/Users/quintinbotes/projects/tervin-fix-adapter-approvals/crates/agent-runtime/tests/acp_session.rs:581)
## Answer

GO. P3 taken: `a_readable_command_the_agent_will_execute_is_still_answered_by_tervin_rules` sends `{"command":"ls -la"}` under `kind: execute` and asserts the arbiter was asked under `Policy`, the agent got `allow_once` and nothing is held.
