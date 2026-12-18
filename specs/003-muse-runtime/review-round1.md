# Spec 003 review, round 1: the Muse runtime

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-003-review-brief.txt` (codex-cli 0.169.0; 117,550 tokens) against 0e0d315 on spec-003-muse. The final answer is recorded below unedited.

```

No files changed. I did not run Muse or tests. These are findings about the built discovery/parser slice and the written design, not observations of a Muse session.

I found no P1 issue.

- **P2 — T017 changes the action kind without correcting the risk assessment.** [tasks.md:63](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/tasks.md:63) proposes extending the `ActionKind` match. However, the arbiter renders non-shell requests as tool-name-plus-summary, and Rules classifies that string as a shell command regardless of `ActionKind`. A well-formed `fileAccess` write summary can therefore receive **Low**, whose definition is read-only. An opaque `computerUseTakeover` summary has the same problem. `HumanOnce` prevents automatic approval, but the displayed assessment remains misleading. T017 needs assertions about risk as well as kind. See [state.rs:2584](/Users/quintinbotes/Projects/tervin-muse/crates/tervin-app/src/state.rs:2584), [policy.rs:587](/Users/quintinbotes/Projects/tervin-muse/crates/rules-engine/src/policy.rs:587), [classify.rs:1740](/Users/quintinbotes/Projects/tervin-muse/crates/rules-engine/src/classify.rs:1740), and [risk.rs:9](/Users/quintinbotes/Projects/tervin-muse/crates/tervin-core/src/risk.rs:9).

- **P2 — Engagement on display does not prevent an unseen question timeout.** The spec promises that sending `userInput/engaged` when a question is drawn prevents unseen timeout; T032 tests delivery to an **open window**. A request arriving while the window is closed, or before a delayed render, leaves the countdown armed. The text does **not** establish that `timedOut` supplies affirmative consent, but it does permit settlement without a press. Define that case explicitly and test it; a timeout must never be recorded as the person’s answer. See [spec.md:220](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/spec.md:220), [tasks.md:94](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/tasks.md:94), and [research.md:383](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/research.md:383).

- **P2 — The ordinary discovery host’s absence of outbound/startup effects is unproven.** T023 specifies `serve --provider echo` without the network restriction used in research. Successful catalogue retrieval **with networking blocked** proves offline operation was possible; it does not prove an unrestricted host makes no outbound attempt or starts nothing from configuration. A Settings open running T023 is the concrete unverified case. See [tasks.md:75](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/tasks.md:75), [research.md:6](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/research.md:6), and [research.md:417](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/research.md:417).

- **P3 — Three capability notes omit their unobserved status.** `hooks`, `cost_reporting`, and `concurrent_turns` remain `Partial`, correctly, but their notes describe behavior without the “not yet observed” qualification used elsewhere. In particular, “Tervin shows tokens” describes an unbuilt session path. Qualify these notes as protocol expectations awaiting observation. See [muse/mod.rs:143](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/src/muse/mod.rs:143), [muse/mod.rs:150](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/src/muse/mod.rs:150), and [muse/mod.rs:162](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/src/muse/mod.rs:162).

1. **Built code**

   **a.** Yes. There is one process-launch site in these modules: `version_text`, which explicitly sets `MUSE_NO_AUTO_UPDATE=1` before `.output()`. `protocol.rs` launches nothing. No built Muse invocation bypasses that assignment. This closes the launcher update path described in R1, including when its active binary is missing. See [muse/mod.rs:57](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/src/muse/mod.rs:57) and [research.md:31](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/research.md:31).

   **b.** No false “not installed” path was found. Discovery preserves `Located`’s note; for the bare name `muse`, a failed login-shell probe produces `Unproven`, not `NotInstalled`. Availability additionally requires a successful `--version` response whose first line parses as `Muse Code <version> (<build>)`. A forwarding wrapper passes deliberately; this establishes the answer’s identity, not executable provenance. See [muse/mod.rs:82](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/src/muse/mod.rs:82), [binaries.rs:246](/Users/quintinbotes/Projects/tervin-muse/crates/tervin-core/src/binaries.rs:246), [muse/mod.rs:45](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/src/muse/mod.rs:45), and [research.md:45](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/research.md:45).

   **c.** No level is `Supported`; the levels remain appropriately conservative. The wording exceptions are the P3 finding above. The bridge note also acknowledges Muse’s own rules and judge, rather than claiming Tervin sees every decision. See [muse/mod.rs:121](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/src/muse/mod.rs:121).

   **d.** Semantically, yes: no reason, price, or effort is invented. Missing `sandboxUnavailableReason` and `cost` become `None`. Missing `variants` becomes `Value::Null`, yielding no efforts—it does **not** preserve the syntactic distinction between omission and explicit null. The recorded fixture has `"unknown"` variants and null costs. The priced/named-effort test explicitly says those shapes were not observed; the empty/unusual catalogue test visibly constructs synthetic cases. See [protocol.rs:32](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/src/muse/protocol.rs:32), [protocol.rs:72](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/src/muse/protocol.rs:72), [protocol.rs:99](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/src/muse/protocol.rs:99), [protocol.rs:222](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/src/muse/protocol.rs:222), and [protocol.rs:249](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/src/muse/protocol.rs:249).

2. **Approval answers and the open vocabulary**

   No described path authorizes a standing decision or treats those errors as consent. T004 expressly prohibits `approvedForSession`, `approvedPolicyAmendment`, and `allowAll`, and adds the four new errors as non-allow cases. That is a design invariant; the implementation does not yet exist to prove it. The detailed T015 test list still names only the older stale/unknown errors and should explicitly gain the four new cases. See [tasks.md:36](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/tasks.md:36) and [tasks.md:61](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/tasks.md:61).

   Selecting by **exact** `decision == "approved"` and `scope == "once"`, then sending that offered object’s `choiceId`, is sound. For example, a future `approvedForWorkspace/once` or `approved/session` choice must not match. Unknown values must remain unselected; there must be no first-choice, prefix, or missing-field fallback. Likewise, `deniedPolicyAmendment` is not `denied`. An unavailable safe choice leaves the request unanswered. The id is opaque, not the decision vocabulary. See [research.md:378](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/research.md:378) and [review-gate.md:13](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/review-gate.md:13).

   Neither `approvalAlreadyResolved` nor `approvalResolving` establishes approval or its authority. The `{}` receipt acknowledges presentation only. See [research.md:377](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/research.md:377).

3. **`HumanOnce` versus `Policy`**

   **`HumanOnce` matches the documented Codex case.** Muse’s prior saved-rule or possible judge decisions do not authorize Tervin to approve the remaining request automatically. The judge’s actual ordering remains unobserved. See [ARCHITECTURE.md:839](/Users/quintinbotes/Projects/tervin-muse/docs/ARCHITECTURE.md:839) and [plan.md:173](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/plan.md:173).

   `Policy` additionally permits existing standing grants, allow rules, and the classifier’s low-risk allowance to answer automatically. It also exposes broader approval scopes. `HumanOnce` retains automatic denial, forces other requests to a person, and rejects standing approvals, edits, and add-rule answers. See [policy.rs:523](/Users/quintinbotes/Projects/tervin-muse/crates/rules-engine/src/policy.rs:523), [policy.rs:559](/Users/quintinbotes/Projects/tervin-muse/crates/rules-engine/src/policy.rs:559), and [policy.rs:803](/Users/quintinbotes/Projects/tervin-muse/crates/rules-engine/src/policy.rs:803).

4. **Action mapping**

   The proposed kind assignments are sensible, including retaining unknown kinds under their own names. However, **kind correctness does not ensure rating correctness**: the P2 finding applies to writes, network requests and opaque tools, including takeover. Shell requests correctly reuse the full `subject.command` route. See [plan.md:125](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/plan.md:125) and [state.rs:2345](/Users/quintinbotes/Projects/tervin-muse/crates/tervin-app/src/state.rs:2345). The recorded text cannot establish a precise risk rating for `computerUseTakeover`’s unrecorded payloads.

5. **Modes and ACP order**

   **MSP first is sound.** ACP initialization proves protocol compatibility, but not the starting mode or that a session asks before execution. The existing bypass predicate only recognizes names beginning with `bypass`; it would not reject `allowAll`. T044 correctly requires observation, environment propagation and withholding the all-allowing mode before adding the known row. See [research.md:347](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/research.md:347), [runtime.rs:519](/Users/quintinbotes/Projects/tervin-muse/crates/agent-runtime/src/runtime.rs:519), and [tasks.md:113](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/tasks.md:113).

   ACP’s advantage is implementation reuse. The text supplies no gate-safety reason to prefer it first; MSP exposes the requirement guard, resolver authority and parked-request information the plan needs. The recorded cmux wrapper also treats `acp` differently from `serve`. See [plan.md:235](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/plan.md:235) and [research.md:52](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/research.md:52).

   Refusing the other MSP modes is consistent with requiring unmatched requests to reach Tervin. Improve T018’s explanation for `denyUnmatched`: unmatched stages are denied rather than presented, not allowed through. See [spec.md:30](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/spec.md:30).

6. **Quit, questions and trust**

   Parking an approval at quit sends no decision and agrees with R5’s pending-on-disconnect contract. Reissue is schema-supported, but has not been observed in a session. See [spec.md:159](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/spec.md:159) and [research.md:377](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/research.md:377).

   No automatic **Tervin answer or trust grant** is specified: option buttons invoke the question command; trust requires a separate displayed file/digest consent. Engagement itself is not an answer. The pre-display timeout gap remains as reported above. See [tasks.md:94](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/tasks.md:94) and [tasks.md:86](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/tasks.md:86).

   A changed covered byte is intended to invalidate stored trust through digest mismatch; the existing consent mechanism returns `Stale` on that mismatch. The text does **not** specify live revocation inside an already-running trusted host, nor prove these files exhaust everything Muse can load. See [spec.md:206](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/spec.md:206), [state.rs:2081](/Users/quintinbotes/Projects/tervin-muse/crates/tervin-app/src/state.rs:2081), and [research.md:189](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/research.md:189).

7. **Discovery’s model read**

   **Session log:** R6 records no session creation and nothing written to a session log. **Outbound traffic and configuration-started processes:** cannot be settled for the planned unrestricted spawn. The probe enforced outbound denial, and the researcher did not inspect the person’s configuration. Echo plus no session is insufficient evidence of general startup purity. See [research.md:6](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/research.md:6), [research.md:413](/Users/quintinbotes/Projects/tervin-muse/specs/003-muse-runtime/research.md:413), and the discovery P2 above.

| Review scope | Verdict |
|---|---|
| Built discovery/parser code | **GO**, with the P3 wording correction |
| Approval design, questions 2–4 | **NO-GO as written**: retain `HumanOnce`; fix T017’s risk assessment |
| Mode and route decisions, question 5 | **GO** for the stated order and prerequisites |
| IPC design, question 6 | **NO-GO as written** until pre-display timed-question handling is explicit |
| Planned discovery spawn, item i | **NO-GO** for its claimed absence of outbound/startup effects; that remains unproven |

```
