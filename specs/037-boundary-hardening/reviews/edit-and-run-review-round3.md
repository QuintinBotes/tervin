# Spec 037 design review: edit-and-run, round 3

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-037-review-brief-edit-and-run-round3.txt` (codex-cli 0.169.0; 104,566 tokens) against cb1116eb on wave-3-boundary-hardening. The final answer is recorded below unedited.

```

Reviewed `wave-3-boundary-hardening` at `cb1116eb4ad297b332d28e7dff64ae3de42cd842`, read-only. No files changed; no tests run.

| Round 2 finding | Status | Assessment |
|---|---|---|
| R1 — P2, false failed-refresh presentation | **OPEN** | The specified rendering fixes the ordinary example, but another answer can overwrite A’s result before its handler reads it. Finding 1. |
| R2 — P2, A’s settled sentence appears on B | **CLOSED** | Capturing A’s ID and classification, then rendering only for that ID, prevents the transfer. This covers both kinds of B. |
| R3 — P2, agent button promises execution | **CLOSED** | “Deny original request” and its tooltip describe the actual operation. |

1. **P2 — Capturing the request does not preserve its answer across the refresh.**

   Concrete sequence:

   - The sheet edits agent request A from `rm -rf build` to `ls build`.
   - The host returns `re_evaluate`. The store publishes A’s answer, then awaits its pending-list refresh.
   - While that read is outstanding, the person answers request B through a macOS notification or menu control. `noteApprovalAnswered` overwrites `lastApprovalAnswer` with B’s answer.
   - Both refreshes fail, leaving A first on screen.
   - A’s handler resumes and reads B’s answer. Its ID check rejects that answer, so it never establishes A’s settled state. Clearing A’s edit restores ordinary decision controls and the live-hold sentence.

   The relevant sequence remains at [store.ts:7093](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/store.ts:7093), [store.ts:7109](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/store.ts:7109), [store.ts:7122](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/store.ts:7122), and [ApprovalSheet.tsx:158](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/ApprovalSheet.tsx:158). External answers reach this store through [App.tsx:722](/Users/quintinbotes/Projects/tervin-boundary/ui/src/App.tsx:722).

   [plan.md:472](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:472) preserves request ownership but does not specify preserving the invocation’s response. Require `resolveApproval` to return its own host answer, or retain that answer by request ID before awaiting refresh. The sheet must not reconstruct its result from the shared last-answer slot afterward. Add this interleaving to T110.

2. **P2 — Close safely removes A, but can expose an already-answered B with no way past it.**

   Concrete sequence:

   - A window on Terminal has pending `[A, B]`; B is a step request without a Thread.
   - A is edited and receives `re_evaluate`; refresh fails, leaving its settled rendering.
   - A second window denies B. The first window’s pending-list reads continue failing.
   - Close removes exactly A and exposes B.
   - Pressing a decision on B returns `unknown`, because B is absent from the engine. Refresh fails again, preserving B.
   - B receives the keyed “No longer pending” message, but retains decision controls and receives no Close. Repeating a decision repeats `unknown`. A Threadless request on Terminal has no deferral destination.

   Close’s proposed operation is at [plan.md:491](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:491). The remaining behavior follows [ApprovalSheet.tsx:164](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/ApprovalSheet.tsx:164), [strings.ts:659](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/strings.ts:659), [store.ts:1584](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/store.ts:1584), and [store.ts:7077](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/store.ts:7077).

   **Removing A itself is sound.** The engine removes the ID under its pending lock before returning `ReEvaluate`; a competing answer either wins that removal or receives `Unknown`. New requests receive fresh IDs. See [policy.rs:753](/Users/quintinbotes/Projects/tervin-boundary/crates/rules-engine/src/policy.rs:753) and [policy.rs:706](/Users/quintinbotes/Projects/tervin-boundary/crates/rules-engine/src/policy.rs:706). Exact-ID removal cannot remove B or hide an A still pending after a genuine `re_evaluate`.

   The missing requirement is progress after discovering another stale ID. Specify dismissal or exact-ID removal for `unknown`, without calling it a denial, and apply known terminal answers received locally to the corresponding cached IDs. Test the sequence above with persistent read failures.

3. **P2 — The footer still promises the deferred refusal Run.**

   Concrete input: edit a held ACP request, receive `re_evaluate`, and fail its refresh. The amended host writes the denial audit row and releases the hold. Its held-denial consumer produces no refusal Run. Nevertheless, the settled sheet still displays:

   > “Whatever you choose becomes one row in the Ledger with your name on it.”

   That surviving promise is at [ApprovalSheet.tsx:822](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/ApprovalSheet.tsx:822); the absence of a refusal Run is at [state.rs:2749](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/state.rs:2749). The amendment changes only the Afterwards row at [plan.md:521](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:521).

   Replace the footer’s Ledger promise too, and update its separate protected-prose pattern at [prose.test.ts:888](/Users/quintinbotes/Projects/tervin-boundary/ui/src/design/prose.test.ts:888). T110’s assertion should cover the whole sheet.

4. **P3 — The audit sentence states a stronger recording guarantee than the host checks.**

   Accepted approvals and refusals call `append_audit`, and the amended edit arm will do likewise. But the existing arms discard its `Result` at [commands.rs:2990](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/commands.rs:2990) and [commands.rs:3010](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/commands.rs:3010). The insertion can return an error at [store.rs:1913](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/store.rs:1913).

   Thus “is written” is not an unconditional guarantee. Either qualify the copy as an attempted recording, or specify how a failed audit write is reported. This is an existing host limitation exposed by the replacement wording.

5. **P3 — The settled action retains future-execution captions.**

   The action’s captions remain “the line that will run” and “as it will run” at [strings.ts:685](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/strings.ts:685), rendered at [ApprovalSheet.tsx:334](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/ApprovalSheet.tsx:334). A settled denial should label this as the original requested action. Making its textarea read-only does not correct those captions.

The remaining answers:

- **Claude control bridge P3: met.** Plan part 1 and T045 now include its indefinite wait, denial message, and absence of edited input, matching [claude/mod.rs:1231](/Users/quintinbotes/Projects/tervin-boundary/crates/agent-runtime/src/claude/mod.rs:1231) and [:1279](/Users/quintinbotes/Projects/tervin-boundary/crates/agent-runtime/src/claude/mod.rs:1279).
- **Afterwards-row Ledger P3: met for that row.** The separate footer still defeats the sheet-wide claim; finding 3.
- **Step-sentence note: met.** The prerequisite wording accommodates the edit cap at [steprunner.ts:1056](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/steprunner.ts:1056).
- **New refresh notice: true.** Its “may” and “can” describe uncertainty, including when the first read fails before any decision. It asserts neither that a decision happened nor that one did not. See [plan.md:507](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:507).
- **Acknowledge is included in the audit path.** It sends `approve` at [ApprovalSheet.tsx:758](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/ApprovalSheet.tsx:758), producing a `user / decided / approved` audit row. The amended edit produces `user / decided / denied` for the original. Neither a declined answer nor Close creates a decision row. Subject to finding 4’s storage limitation, the recording claim covers both accepted paths; “Your answer” would describe Acknowledge more accurately than “Allowing or refusing.”

**NO-GO for starting T043, T044, T110 and T045 as written.** Amend the design to preserve each invocation’s host answer across refresh; provide progress for IDs proven no longer pending; replace the footer’s remaining Ledger promise and its protected-prose assertion; qualify the unchecked audit-write guarantee; and replace future-execution captions in the settled rendering. Keep the agreed host denial, wire response, `once_only` refusal, policy behavior, and step-runner behavior.
```
