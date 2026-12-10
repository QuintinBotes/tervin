# Spec 037 design review: edit-and-run, round 2

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-037-review-brief-edit-and-run-round2.txt` (codex-cli 0.169.0; 146,871 tokens) against d878a002 on wave-3-boundary-hardening. The final answer is recorded below unedited.

```

Reviewed `wave-3-boundary-hardening` at `d878a002`, read-only. No files changed; no tests run.

| Round 1 finding | Status | Assessment |
|---|---|---|
| E1 — P2, invented execution | **CLOSED** | The new reason describes only the original request’s denial. |
| E2 — P2, false settled-request presentation | **OPEN** | The replacement sentence fixes the quoted wording, but the design still lacks request-bound settled state and treatment of the other contradictory text after refresh failure. Findings 1–2 below. |
| E3 — P3, adapter-specific delivery | **OPEN** | The named transports are described correctly, but T045 omits Claude Code’s `can_use_tool` bridge. Finding 4 below. |
| E4 — P3, contradictory integration test | **CLOSED** | T043 explicitly rewrites and renames it, without claiming its manual evaluation proves automatic re-gating. |
| E5 — P3, no refusal Run | **OPEN, explicitly deferred** | The held-denial branch still needs a `record_refusal` path to produce a refusal Run. [state.rs:2749](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/state.rs:2749) still only returns `ArbiterDecision::Deny`; T108 correctly records the omission. |

1. **P2 — The failed-refresh state still contradicts the completed denial.**

   Concrete input: an ACP request asks for `rm -rf build`; the person edits it to `ls build`; `rulesResolve` returns `re_evaluate`; the following `rulesPending` rejects.

   The amended host denies the original. But the unchanged refresh handler posts:

   > “Nothing was decided and no action was let through.”

   That is at [store.ts:7085](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/store.ts:7085). The old request remains drawn, and its sheet still says “It is held on your answer. Refusing actually refuses.” ([ApprovalSheet.tsx:295](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/ApprovalSheet.tsx:295), [strings.ts:683](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/strings.ts:683)). Clearing the edit also restores the ordinary approval controls for that already-settled ID.

   The new settled sentence is true here, but the surrounding presentation is not. T110 must specify a settled rendering for that ID, without the live-hold claim or actionable decision controls. The refresh-error notice must describe the failed read without asserting that no decision happened.

2. **P2 — The design does not bind the settled sentence to the request that was answered.**

   Concrete input:

   - Agent request A is edited and successfully resolved.
   - Its post-answer refresh remains outstanding.
   - Another refresh, triggered by a new permission event, displays pending request B.
   - A’s outstanding refresh then completes with B still first.

   Concurrent refreshes are possible through [App.tsx:707](/Users/quintinbotes/Projects/tervin-boundary/ui/src/App.tsx:707). The sheet’s handler awaits the entire resolution and refresh before assigning its message ([ApprovalSheet.tsx:158](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/ApprovalSheet.tsx:158), [store.ts:7109](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/store.ts:7109)). Its message state is currently an unkeyed string. The request-change effect may already have cleared it for B before A’s completion assigns another message ([ApprovalSheet.tsx:92](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/ApprovalSheet.tsx:92), [:104](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/ApprovalSheet.tsx:104)).

   Reusing that arrangement for the new sentence can put A’s denial on B’s sheet. The same ownership problem matters when B is the edited step’s new pending request.

   Specify that the settled result retains A’s ID and classification, and renders only for A. Add a DOM test where the sheet advances while the original handler is awaiting refresh. Clearing on request changes alone is insufficient.

3. **P2 — The agent-facing action button still promises execution.**

   Concrete input: a live ACP agent requests `rm -rf build`; the person changes it to `ls build` and presses **“Run edited command.”**

   The design correctly specifies that nothing runs the edit. Nevertheless, that remains the button’s visible label ([ApprovalSheet.tsx:733](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/ApprovalSheet.tsx:733), [strings.ts:708](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/strings.ts:708)). Updating its tooltip does not correct the action named by the button.

   T110 should give agent requests a label describing the actual result, such as **“Deny original request”**, with the explanation that the edit is neither run nor sent. A step’s label can describe requesting execution subject to its gate.

4. **P3 — T045’s transport account omits Claude Code’s control bridge.**

   `can_use_tool` uses `Answering::Policy`, waits indefinitely, and therefore can reach this edit path ([claude/mod.rs:1231](/Users/quintinbotes/Projects/tervin-boundary/crates/agent-runtime/src/claude/mod.rs:1231)). Its denial becomes a control response containing `behavior: "deny"` and the reason in `message`; it contains no edited input ([claude/mod.rs:1255](/Users/quintinbotes/Projects/tervin-boundary/crates/agent-runtime/src/claude/mod.rs:1255), [:1279](/Users/quintinbotes/Projects/tervin-boundary/crates/agent-runtime/src/claude/mod.rs:1279)).

   Add this transport to plan part 1 and T045. Also correct the surviving phase goal’s “edited and re-ran” and unconditional “with the reason” wording at [tasks.md:145](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/tasks.md:145).

5. **P3 — The sheet still promises the refusal Run that E5 explicitly defers.**

   Its “Afterwards” row says the action becomes “one sealed row in the Ledger either way” ([ApprovalSheet.tsx:392](/Users/quintinbotes/Projects/tervin-boundary/ui/src/components/ApprovalSheet.tsx:392)). That remains false for a held human denial, including the amended edit path.

   E5 can remain deferred without changing ledger code, but the sheet should describe the audit recording without promising a refusal Run.

The answers to the remaining questions:

- **The two settled sentences:** the agent sentence is true about the answered request, including after hook timeout: it claims neither delivery nor prevention of an earlier attempt. The step sentence correctly describes the execution prerequisite, but should avoid promising that every edit will actually be re-checked: the eighth edit stops at the cap before another evaluation ([steprunner.ts:1056](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/steprunner.ts:1056)). Wording such as “Only a running workflow, notebook or trigger can run the edit, and it must pass Tervin Rules first” covers that case. On successful refresh and closure, no sentence needs to remain visible. On advancement to another request or the edit’s new pending request, the old sentence must not transfer—finding 2. On failed refresh, the sentence is true but the surrounding sheet needs finding 1’s treatment.

- **`thread_id` is a sound switch for current production request ownership.** Agent requests obtain it through `TervinArbiter` ([state.rs:2615](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/state.rs:2615)). Steps and triggers use contexts without one ([commands.rs:2591](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/commands.rs:2591)). The step runner neither supplies a Thread nor consumes another owner’s request ID ([steprunner.ts:446](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/steprunner.ts:446), [:1137](/Users/quintinbotes/Projects/tervin-boundary/ui/src/lib/steprunner.ts:1137)). I found no production counterexample in either direction. External control-socket requests have no Thread, but their approval requirement is refused immediately; no agent hold awaits a later sheet answer ([ctl.rs:968](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/ctl.rs:968)).

- **The original step’s denial does not contaminate the edited step’s gate.** Settings gains a literal red `user / decided / denied` row for the original action ([rules.tsx:209](/Users/quintinbotes/Projects/tervin-boundary/ui/src/surfaces/settings/rules.tsx:209)). For a Block without a Thread, the ledger reads a particular audit-row ID, not the latest matching action ([ledger.rs:165](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/ledger.rs:165), [store.rs:2022](/Users/quintinbotes/Projects/tervin-boundary/crates/block-engine/src/store.rs:2022)). `gated_for_a_step` is populated only for an immediate `Allow`, carrying that evaluation’s own row ID ([commands.rs:2682](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/commands.rs:2682), [origin.rs:323](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/origin.rs:323)). The original denial creates no origin. An edited line immediately allowed gets its own pointer; one subsequently approved retains the existing `Ungated` limitation. No reader changes an already-sealed Run.

The host change itself is sound: keep `denied`, the wire response, and the unchanged `once_only` refusal.

**NO-GO for starting T043, T044, T110 and T045 as written.** Amend the design to bind settled presentation to the answered ID; cover advancement and failed-refresh states, including their notices and controls; replace the agent’s execution-promising button label; include the Claude control bridge; and remove the sheet’s unsupported Ledger promise. These changes require neither policy changes nor step-runner changes.
```
