# fix-claude-asks-201, the one review

Codex exec, codex-cli 0.179.0, gpt-6.3-astra, high, read-only, of `17677056`. Verdict as returned:

Reviewed `git diff f1212bcb HEAD` at `17677056`, including the arbiter, policy engine, hook implementation and recorded protocol. Read-only review. No tests or agent CLIs run.

## Findings

**P1 — An unanswered request can still run through a competing hook.**  
**Introduced for the newly enabled stdio route.** `crates/agent-runtime/src/claude/mod.rs:714`

Give the recorded `touch probe-b.txt` request a user-configured `PermissionRequest` hook that returns `allow` while the approval sheet sits unanswered. Claude accepts the first answer and can execute the command without a press. A subsequent refusal cannot undo it. The concurrency is documented in `docs/AGENTS.md:1015` and supported by the recorded research. This is a runtime limitation, and the documentation acknowledges it, but the absolute guarantee in requirements 1–3 does not hold. The competing hook could also approve before this change.

**P2 — A successful pipe write is treated as proof that a refusal stopped execution.**  
**Introduced delivery classification, with a pre-existing enforcement overclaim.** `crates/agent-runtime/src/claude/mod.rs:1699–1704`

Let the runtime accept another answer, then keep reading stdin while Tervin writes its denial before processing the cancellation. The write succeeds. Tervin reports `Delivery::Stopped`, and `state.rs:4559` seals an enforced refusal even though the command may have run. The adapter has evidence of transmission only. `runtime.rs:775–778` explicitly distinguishes those cases.

**P2 — Shutdown can deadlock behind a claimed answer.**  
**Predates the change.** `crates/agent-runtime/src/claude/mod.rs:1685–1699,1456–1464`

Have a child request approval for a large `Write` input, then stop reading stdin. Press Allow once. The response echoes the input, fills the pipe and holds the stdin mutex. The task has removed itself from `asks`, so `end_asks()` cannot abort it. Shutdown waits for that mutex before signalling the reaper. The forced termination grace period consequently never starts. Interrupt also waits behind the same write.

**P2 — Duplicate request IDs lose an outstanding request.**  
**Introduced.** `crates/agent-runtime/src/claude/mod.rs:1560,266–268`

Send two outstanding requests with `request_id: "r1"`, one for `touch a` and one for `touch b`. The second insertion replaces the first abort handle without stopping its task. Whichever answer claims `"r1"` first removes the other task's registration. The second answer is discarded, and cancellation or shutdown can leave the untracked task waiting. Missing IDs also collide on the empty string. This requires a malformed or misbehaving peer.

**P2 — Cancelled questions remain visibly live.**  
**Introduced on the new cancellation path, using pre-existing hold semantics.** `crates/agent-runtime/src/claude/mod.rs:1569–1570`, `crates/tervin-app/src/state.rs:4852`, `ui/src/lib/deadline.ts:44–45`

Interrupt a held request and receive `control_cancel_request`. Dropping the future stops its waiter, but the Rules engine retains the pending request with no deadline. The inbox continues saying “waits for your answer,” and the pane can continue offering the obsolete request ahead of a subsequent live one. Allow once eventually returns `undelivered`. The new test at `claude_asks.rs:315–316` verifies that late result without checking what the person sees beforehand.

**P2 — One refusal is attributed to multiple decision-makers.**  
**Predates the change, now exercised by the default bridge.** `crates/agent-runtime/src/claude/normalize.rs:1687–1699,1782–1804`

Replay `tool-deferred.jsonl` lines 5, 7 and 24. The bridge publishes Tervin's refusal. The `"driver denied"` tool result generates another denial attributed to `ProviderNative`, and the final `permission_denials` array generates another claiming Claude's own permission system refused it. The recording explicitly identifies the decision as `user_reject`. The timeline invents independent provider refusals for the same decision.

**P3 — The permission explanation overstates when a person is asked.**  
**Introduced.** `crates/agent-runtime/src/claude/mod.rs:1354–1355,1619–1624`

Send `AskUserQuestion` with no matching deny rule. Tervin immediately refuses it and marks the bridge confirmed. The permission explanation then says that absent a deny rule it waits for the person's answer. The same wording overlooks automatic Role and other guard refusals. The documentation is more accurate than the capability explanation.

## What holds

The production `HumanOnce` policy path correctly prioritizes deny rules, skips standing grants and allow rules, and restricts approval to Once. The reply preserves the input and omits `updatedPermissions`. The earlier waiter-registration race is fixed on the base. The new child-reaping path also addresses the helper-holding-stdout case for ordinary tracked, unanswered requests.

The enforcement claim, outstanding-request handling and shutdown deadlock remain blockers.

**NO-GO**
## Answer

Made in the commit after the reviewed one. No second review was asked for (owner's rule, 2026-12-10).

- P1, a person's own `PermissionRequest` hook that allows: not changed. It is their configuration
  answering, it allows the same call today without this change, and the runtime takes the first
  answer whatever Tervin does. AGENTS.md says it.
- P2, a written refusal taken as one that stopped the call: fixed. `Delivery::Stopped` is reported
  only when the call's own `tool_result` carries Tervin's reason; otherwise `PassedOn`.
  `a_refusal_is_tervins_once_and_only_where_the_calls_result_carries_it`.
- P2, shutdown behind a blocked write (pre-existing): fixed. The reaper is told first.
  `a_session_whose_agent_stopped_reading_still_shuts_down`.
- P2, two requests under one id: fixed. The second is not started, and a diagnostic says so.
  `a_second_request_under_an_open_id_is_never_answered_and_leaves_no_question_behind`.
- P2, a withdrawn question drawn as waiting: fixed. `RulesEngine::let_go` ends its deadline, on every
  route whose wait is dropped. Asserted in `an_interrupt_is_answered_while_a_question_waits_…`.
- P2, one refusal said three times: fixed with the first P2, by call id. Same test.
- P3, the explanation's wording: fixed.
