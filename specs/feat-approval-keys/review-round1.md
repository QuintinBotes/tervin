# NO-GO

The deny-only decision is sound. The plan does not yet enforce it. I found four P1 issues, including a way to grant workspace-wide permission from the keyboard and a way to deny two requests with one press.

## Findings

1. **P1 — Keyboard activation still approves and widens grants.**  
   Focus **Allow once** and press Return or Space. Open **More answers**, highlight **Allow for this workspace**, and press Return, Cmd-Return or Space. The existing handlers call `resolveApproval` with `outcome: "approve"`. Base UI explicitly synthesizes clicks for keyboard activation of menu items, including modified Enter. The xterm input guard never sees these events.

   The same problem exists in the sheet, inspector and Agents inbox. Observed requests also use `approve` behind their Acknowledge labels.

   **Fix:** Require pointer-originated activation for every affirmative decision, including wider scopes and edited execution. Apply the same rule across all answering surfaces. Preserve keyboard navigation and denial. Test actual keyboard-generated clicks, including Space keyup and portalled menu items.

   [ApprovalCard.tsx:169–225](ui/src/design/tervin/ApprovalCard.tsx#L169) · [ApprovalSheet.tsx:660–716](ui/src/components/ApprovalSheet.tsx#L660) · [ContextInspector.tsx:676](ui/src/components/ContextInspector.tsx#L676) · [useAgents.ts:783](ui/src/surfaces/agents/useAgents.ts#L783)

2. **P1 — A custom binding can answer the agent through the PTY.**  
   Create an `approval` binding for `terminal.sendText` with argument `y\r`, or a two-chord binding ending in Return. Press it while an agent has its own confirmation prompt. `submitToPane` writes directly through `api.ptyWrite`, bypassing the `paneHoldsApproval` guard in `onData`. Inherited terminal and global bindings have the same problem.

   This does not directly create a Tervin grant, but it can accept the underlying program's prompt, precisely what the existing typing guard prevents.

   **Fix:** Refuse keyboard-originated `terminal.sendText` dispatch whenever the destination pane holds an approval, regardless of binding scope or sequence. Consume the blocked action even when `performable` is set. Preserve the separately authorized workflow submission path.

   [App.tsx:3897–3919](ui/src/App.tsx#L3897) · [TerminalPane.tsx:1706–1720](ui/src/components/TerminalPane.tsx#L1706) · [TerminalPane.tsx:5336–5344](ui/src/components/TerminalPane.tsx#L5336)

3. **P1 — Holding Cmd-. can deny the next request or interrupt the agent.**  
   Queue A and B in one pane. Hold Cmd-. through the refresh that removes A. The repeated keydown now finds B and denies it. After B disappears, another repeat can reach `agent.stop`. The existing repeat protection applies only to a held sequence prefix.

   **Fix:** Consume repeated Cmd-. events before context selection, including after the approval disappears. Require a fresh press for each decision. Also prevent duplicate dispatch while a decision for that request is in flight, sharing the busy state with the card's buttons.

   [App.tsx:1199–1255](ui/src/App.tsx#L1199) · [store.ts:8467–8493](ui/src/lib/store.ts#L8467)

4. **P1 — Custom denial bindings can bypass the focused-pane restriction.**  
   Add a global custom binding for `approval.deny` on Cmd-Y. Leave pane A active with a pending request, then focus a composer, sidebar control or an inactive pane's button. The global binding dispatches with A's active pane ID. `keyedApproval(s, pane)` cannot check the event target, so it can deny A from outside its approval context.

   The editor automatically offers stock actions marked `where: "window"`. Stored custom bindings also accept arbitrary action IDs. A custom `agent.approve` action itself remains inert because there is no corresponding dispatcher.

   **Fix:** Enforce the approval context at dispatch, with the actual originating pane and requested ID. Exclude `approval.deny` from arbitrary custom actions and the palette if Cmd-. is the sole permitted shortcut. Validate stored bindings and overrides too. Editing restrictions alone are insufficient.

   [keyboard.tsx:354–360](ui/src/surfaces/settings/keyboard.tsx#L354) · [store.ts:4647–4667](ui/src/lib/store.ts#L4647) · [App.tsx:1182–1199](ui/src/App.tsx#L1182)

5. **P1 — A pending sequence can complete against a different request.**  
   Bind `mod+y enter` to `approval.deny`. Start the sequence while A is displayed. Answer A from another window, allowing B to replace it, then press Return. The stored prefix contains no pane, context or request identity. The second chord resolves against B.

   The proposed second lookup also selects the current head of the queue without comparing it to the request actually displayed when the decision began.

   **Fix:** Bind a decision to the displayed `(paneId, requestId)` and require an exact match immediately before dispatch. Cancel stale prefixes when the approval identity or focus changes. Never substitute the next request. An already-answered ID safely produces `unknown` at the host.

   [store.ts:2660–2670](ui/src/lib/store.ts#L2660) · [App.tsx:1221–1239](ui/src/App.tsx#L1221) · [ApprovalCard.tsx:47–54](ui/src/design/tervin/ApprovalCard.tsx#L47)

6. **P2 — A pending prefix can swallow Cmd-. entirely.**  
   Start a terminal sequence `mod+y b`, receive an approval, then press Cmd-. The pending-prefix branch attempts sequence completion and returns without checking the standalone denial binding. A matching custom sequence could instead execute another action.

   **Fix:** Define Cmd-. precedence explicitly. In the eligible approval context, cancel any pending prefix and consume a fresh Cmd-. as denial before sequence completion. Preserve existing broken-sequence behavior for unrelated keys.

   [App.tsx:1195–1240](ui/src/App.tsx#L1195)

7. **P2 — Terminal fallback leaves an undetected binding conflict and breaks two terminal modes.**  
   Author an approval-scoped sequence `mod+a b`. Terminal Select All already owns `mod+a`. The proposed fallback makes the sequence unreachable, but `conflicts()` currently considers those two scopes disjoint.

   Separately, enter vi-mode scrollback or link hints, then receive an approval. Both handlers explicitly require `keyContextFor(...) === "terminal"`. Their navigation and Escape handling stop working even if the keymap fallback is correct.

   **Fix:** Derive prefix overlap from the shared scope hierarchy. Preserve intentional exact-chord shadowing, including Deny over Interrupt. Make `activeIn()` deduplicate across all three levels and suppress unreachable sequences. Update the two terminal-mode guards to recognize the approval context.

   `reservedByTerminal` already applies terminal restrictions to the new scope. Settings and the reference sheet derive their groups from `KEY_CONTEXTS` and will pick up the new row. The reference sheet uses `all()` and `keysFor()`, so its scope descriptions must explain shadowing.

   [keymap.ts:1388](ui/src/lib/keymap.ts#L1388) · [keymap.ts:1588–1662](ui/src/lib/keymap.ts#L1588) · [TerminalPane.tsx:2796](ui/src/components/TerminalPane.tsx#L2796) · [TerminalPane.tsx:2954](ui/src/components/TerminalPane.tsx#L2954) · [KeyReference.tsx:121](ui/src/components/KeyReference.tsx#L121)

8. **P2 — `overlayOpen()` misses pane-local dialogs.**  
   Open the multiline paste confirmation in a pane, then receive an interceptable approval in that pane. Its autofocus button is inside `[data-pane]`, is not a text field, and the paste dialog has no flag in `overlayOpen()`. Cmd-. can deny the approval behind the dialog. The outside-project confirmation has the same problem.

   **Fix:** Exclude modal and menu targets from approval dispatch and account for visible pane-local dialogs. Test both confirmations. The portalled More answers menu also needs an explicit policy, since its DOM target is outside `[data-pane]`.

   [TerminalPane.tsx:6666–6706](ui/src/components/TerminalPane.tsx#L6666) · [focustrap.ts:20–26](ui/src/lib/focustrap.ts#L20)

9. **P2 — Expiry can change Cmd-. from Deny to Interrupt while the card still says the agent is waiting.**  
   Display a request with five seconds remaining. After six seconds, press Cmd-. The proposed live lookup returns no approval, but the card's clock updates once a minute. The card can still report that the agent is paused. The hint bar has no deadline timer either. `answerStillReaches` additionally accepts equality and malformed timestamps.

   **Fix:** Schedule a render at the deadline, use a strict future deadline for keyboard eligibility, and fail closed for an invalid supplied deadline. Keep the existing late-decision disclosure where appropriate. Never skip an expired or observed first request to deny a live request behind it. Test deadline crossing without any intervening store update.

   [ApprovalCard.tsx:61–72](ui/src/design/tervin/ApprovalCard.tsx#L61) · [store.ts:9794–9801](ui/src/lib/store.ts#L9794) · [App.tsx:3092–3110](ui/src/App.tsx#L3092)

10. **P2 — The token-limit form provides another keyboard route to release work.**  
    On a request held at 100 tokens with 120 used, type `5000` into the limit field and press Return. Form submission calls `taskTokenLimit`. The host withdraws affected requests and releases them for reevaluation, potentially allowing work to continue.

    This is a budget change rather than an approval grant, but it contradicts a blanket claim that keyboard input cannot authorize continuation.

    **Fix:** Require a pointer activation for raising the limit from a pending request. Keep typing editable and the refusal path available. Test both the inline and sheet renderings.

    [TokenLimit.tsx:65–80](ui/src/design/tervin/TokenLimit.tsx#L65) · [state.rs:1745–1764](crates/tervin-app/src/state.rs#L1745)

11. **P2 — T050's dialog choice is reasonable, but Cmd-. can interrupt an unrelated Thread.**  
    Select Thread A, then show a sheet for a request with no Thread, or for Thread B without a pane. Cmd-. calls `threadInterrupt(A)`. It does not deny the sheet request. The sheet retains a keyboard refusal path through Tab to **Don't run it**, followed by Return or Space. The action textarea precedes Deny in the tab order.

    **Fix:** Keep the existing non-dismissible dialog, per-request focus, disclosures, editing and deferral. I recommend consuming Cmd-. while the sheet owns the keyboard, or explicitly defining it as denial of the sheet's eligible request if the owner expands T039's scope. Leaving it as an unrelated interrupt is a poor modal interaction. Apply finding 1 to its affirmative controls.

    [ApprovalSheet.tsx:141–156](ui/src/components/ApprovalSheet.tsx#L141) · [ApprovalSheet.tsx:582–594](ui/src/components/ApprovalSheet.tsx#L582) · [App.tsx:4163–4185](ui/src/App.tsx#L4163)

12. **P3 — The proposed tests can pass without proving the intended action.**  
    `pressWhereItApplies` currently sends an unfamiliar context to `document.body`. The new Cmd-. test could therefore pass its consumption assertion by firing global Interrupt. Existing tests also explicitly require `agent.approve`.

    **Fix:** Mount a real eligible pane for approval-context tests. Assert the exact `rulesResolve` ID and outcome, zero interrupts, zero unintended PTY writes, and unchanged pending state on negative cases. Update the keymap and palette expectations. Include browser-level activation tests because a standalone jsdom `fireEvent.keyDown` does not prove native button activation behavior.

    [app.keybindings.dom.test.tsx:213–243](ui/src/app.keybindings.dom.test.tsx#L213) · [keymap.test.ts:353](ui/src/lib/keymap.test.ts#L353) · [palette.sources.dom.test.tsx:538](ui/src/components/palette.sources.dom.test.tsx#L538)

## #702 — GO for the proposed success path

Calling `crate::gates::thread_sent(state, &to_thread)` immediately after `deliver_handoff(...).await... ?` is correct for **both Launch and Running**. The destination is the right Thread, and the helper already handles a Thread without an associated Task.

13. **P3 — Clarify what constitutes a successful send.**  
    The local adapter returns `Ok` with `handed_over: false` when it queues a prompt. Receipt persistence can also fail after successful delivery. Both should invalidate the destination's previous checks.

    **Fix:** Call the helper on every successful result, independently of `handed_over`, receipt presence and launch status. Test queued success, receipt failure, running destination, launch destination and definite refusal. Wait for the asynchronous gate invalidation in tests. A `handoff_possibly_sent` error is a separate unresolved case worth documenting because the agent may have received new work despite the error.

    [commands.rs:8255–8272](crates/tervin-app/src/commands.rs#L8255) · [commands.rs:8314–8376](crates/tervin-app/src/commands.rs#L8314) · [gates.rs:180–190](crates/tervin-app/src/gates.rs#L180)

## What is already sound

- Plain Return, Cmd-Return and Space on the **xterm grid** have no stock approval path. The existing typed-input and broadcast guards are appropriate.
- Keeping inline arrival focus-neutral and selecting the first request before testing eligibility are correct.
- `once_only` still permits denial, and the host explicitly bypasses Touch ID for denial.
- The alternate screen requires no special approval-selection logic.
- T046's conclusion about `reason` remains correct. No new request field is needed.

**Recommendation:** Revise T039 before starting T049. The approval fixes identified here can stay in the UI without changing the arbiter or `ApprovalRequest`. Proceed independently with #702's success-path fix.

This was a static review of the plan, source, installed Base UI implementation and existing tests. No files were edited and no tests were run.