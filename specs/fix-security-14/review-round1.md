# fix-security-14: review of the built diff (Codex, gpt-6.3-astra)

Reviewed ba3533d8..e7c601a2. The single review (owner, 2026-12-10); its findings and what was done:

| # | Finding | Read as | What was done |
|---|---|---|---|
| 1 | P2: the `delivered` row carries no call id, and `gate_of_call` reads the `denied` before it as `EnforcedDeny`, so a call that ran after an unconfirmed refusal has its execution Run suppressed | introduced for `delivered` (pre-existing for `undelivered`) | Fixed in both: delivery rows carry the call id; `gate_of_call` reads a `denied` followed by `delivered`/`undelivered` as `Observed`. Tests `a_rules_denial_an_older_runtime_was_told_is_delivered_and_not_sealed_as_enforced` (extended) and `a_calls_gate_is_its_own_latest_decision_and_never_another_calls` (extended), each seen failing first. |
| 2 | P2: an approval sent as the hook hung up is still recorded `unanswered` | pre-existing | Not changed; listed. #650 asks for the denial; the guard can now tell an approval apart, but what an undelivered approval records is its own decision. |
| 3 | P2: an unanswered hold seals `EnforcedUnanswered` with `Outcome::Refused` without delivery evidence | pre-existing | Not changed; listed. |
| 4 | P2: the timeline says "blocked" before the delivery report | pre-existing (fix-security-13 finding 8) | Not changed; listed. |
| 5 | P3: FR-006 and the test no longer say how a Critical override is named | introduced (the behaviour #654 asks for) | Spec notes the project-allow exception; the test asserts the project allow is not named and a person's own allow still is. |

---

# Review of `fix-security-14`

Reviewed all three commits in `ba3533d8..e7c601a2` against the plan, including the surrounding implementations and audit readers. This is a static correctness and record-integrity review. I did not perform vulnerability discovery, modify files, run builds or execute tests.

**One introduced P2 finding and three pre-existing P2 findings remain.**

## P2 — Delivery records lose the identity of the call

**Introduced for `delivered`. Pre-existing for `undelivered`.**

- [state.rs:3714–3730](crates/tervin-app/src/state.rs#L3714)
- [store.rs:2192–2214](crates/block-engine/src/store.rs#L2192)
- [ledger.rs:285–292](crates/tervin-app/src/ledger.rs#L285)

**Input:** Two concurrent Claude calls with different `tool_use_id` values requesting the same command in the same Thread. Both receive denials. One reports `PassedOn`, the other `Unheard`.

**Actual:** The original decision rows carry their call IDs. Both delivery rows are constructed through `audit_row` without setting `call_id`. Their delivery outcomes cannot be reliably associated with their respective calls.

There is a downstream consequence. `gate_of_call` still reads the original `denied` as `EnforcedDeny`. If the host subsequently reports a successful completion for that call, `record_agent_block` suppresses its execution Run on the assumption that the arbiter already recorded a refusal. Under the new delivery model, the arbiter deliberately recorded no such Run.

**Expected:** Preserve the call ID on delivery rows and distinguish a denial decision from confirmed enforcement when processing a subsequent host result. An observed execution should retain its own record.

**Base evidence:** `ba3533d8:state.rs:3691–3706` sealed successful delivery reports and omitted the call ID on unsuccessful ones. The reader and execution suppression logic are unchanged. This branch introduces the unkeyed `delivered` outcome and extends the existing reader mismatch to it.

The new integration test at [denial_first.rs:271–285](crates/tervin-app/tests/denial_first.rs#L271) cannot catch this because its hook fixture supplies no call ID and never submits a completed Block.

## P2 — An approval already sent can still be recorded as unanswered

**Pre-existing, retained by the new drop guard.**

- [state.rs:3265–3278](crates/tervin-app/src/state.rs#L3265)
- [state.rs:3879–3896](crates/tervin-app/src/state.rs#L3879)
- [commands.rs:4182–4204](crates/tervin-app/src/commands.rs#L4182)

**Input:** A person approves a held request. The recorder writes `approved` and successfully sends `HeldAnswer::Approved`. The hook disconnects before the decision future consumes the answer.

**Actual:** `Waiting::drop` retrieves `Approved` but handles only `Denied`. It falls through to the cleanup that says nobody answered and seals `EnforcedUnanswered`. Meanwhile, `resolve_request` reports `approved` to the person.

**Expected:** Preserve the person's decision and distinguish an approval that never reached its intended recipient from a request nobody answered. The audit history should describe the same outcome as the approval response.

**Base evidence:** `ba3533d8:state.rs:3849–3859` unconditionally recorded `unanswered` on cancellation. The approval sender and its interpretation of successful send are unchanged at `ba3533d8:commands.rs:4182–4204`.

The new receiver-owning guard makes this distinction possible, but implements it only for denials.

## P2 — Unanswered holds still seal a definite refusal without delivery evidence

**Pre-existing.**

- [state.rs:3892–3903](crates/tervin-app/src/state.rs#L3892)
- [state.rs:3980–3986](crates/tervin-app/src/state.rs#L3980)
- [ledger.rs:377–396](crates/tervin-app/src/ledger.rs#L377)
- [run.rs:212–217](crates/block-engine/src/run.rs#L212)

**Input:** An older runtime's held request expires or disconnects without a person's answer. No confirmation of enforcement is available.

**Actual:** Both termination paths write `EnforcedUnanswered` through `record_refusal`, which unconditionally stores `Outcome::Refused`. That outcome explicitly means the action never ran. The delivery report is unused for this path.

**Expected:** Retain the `unanswered` audit fact while representing the execution outcome according to the available evidence. The absence of a human answer establishes no execution outcome by itself.

**Base evidence:** `ba3533d8:state.rs:3854–3858,3933–3939` uses the same unconditional refusal recording. `ledger.rs` is unchanged.

This is also an existing inconsistency between `Gate::EnforcedUnanswered`, whose documentation leaves subsequent behaviour to the runtime, and `Outcome::Refused`, which makes a definite claim.

## P2 — The timeline still announces an unconfirmed denial as blocked

**Pre-existing.**

- [hooks.rs:557–559](crates/agent-runtime/src/claude/hooks.rs#L557)
- [hooks.rs:736–747](crates/agent-runtime/src/claude/hooks.rs#L736)
- [claude/mod.rs:1580–1587](crates/agent-runtime/src/claude/mod.rs#L1580)

**Input:** An older Claude runtime receives a denial whose delivery report is `PassedOn`.

**Actual:** The decision observer emits `"{action} blocked"` before the socket response and delivery report. The resulting audit row correctly says enforcement is unknown, while the timeline claims it succeeded.

**Expected:** Describe the decision as denied until enforcement is established. Reserve “blocked” for a confirmed outcome.

**Base evidence:** `ba3533d8:hooks.rs:557–559,729–734` has the same observer ordering. `claude/mod.rs` is unchanged. This is also acknowledged in the previous branch's [review, finding 8](specs/fix-security-13/review-round1.md#L56).

## P3 — Critical override documentation and regression coverage disagree

**Introduced by this diff.**

- [policy.rs:1164–1165](crates/rules-engine/src/policy.rs#L1164)
- [policy.rs:1177–1194](crates/rules-engine/src/policy.rs#L1177)
- [policy.rs:4007–4034](crates/rules-engine/src/policy.rs#L4007)
- [spec.md:208–209](specs/006-rules-editing/spec.md#L208)

**Input:** The existing Critical test case with the matching project allow named `Mine`.

**Actual:** The new implementation intentionally omits the unverified project's name. The earlier comment and FR-006 still promise that the request names the overridden rule. The updated test checks only that approval is required.

**Expected:** Document the project-rule exception and explicitly test that the unverified name is absent, alongside a test that an applicable non-project override retains its name.

**Base evidence:** `ba3533d8:policy.rs:4004–4005` explicitly asserted that the reason contained `“Mine”`. The behavioural change is intentional in the new plan. The corresponding specification and assertions have not been fully reconciled.

## What checked out

| Area | Assessment |
|---|---|
| #654 | The Critical classification now precedes invocation of the project vouch. The new panic-on-vouch test directly exercises the intended ordering. |
| #651 | `PassedOn` and `Unheard` produce audit-only outcomes in the reporting path. Only `Stopped` reaches `Gate::EnforcedDeny` there. |
| #650 | A denial already sent is recovered after `stop_waiting`. The guard is disarmed on normal completion, avoiding duplicate recording. |
| Lock order | No new inversion identified. `release` and `stop_waiting` serialize through the same mutex. The guard releases it before receiving, pausing or queueing recorder work. |
| Audit vocabulary | `gate_recorded_as` does not interpret `delivered` as an allowance or refusal. The Settings UI renders it neutrally. The call-level reader problem is finding 1. |
| Wire compatibility | The acknowledgement remains `delivered\n`. The three-state enum changes the internal reporting interface. |

`git diff --check` was clean.

## Merge recommendation

The three targeted changes substantially improve the intended paths. The most important remaining issue for this branch is the incomplete propagation of delivery semantics into the call-level Ledger reader. I would require a regression covering a named call, its delivery report, and its subsequent host completion before merging.

The pre-existing approval cancellation and unanswered-outcome discrepancies also warrant explicit tracking.

**NO-GO**