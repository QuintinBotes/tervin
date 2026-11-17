# The inline approval: what was read, and the review that is owed

## T039: the adversarial review has not run

The plan's T039 asks for a written plan and an adversarial Codex review before the approval
chords (Cmd+Return to allow once, Cmd+. to deny) are bound. That review has not run: the
Codex call is refused to the session that built phase 3. So, on the owner's decision:

- The card in the pane answers with two buttons, Allow once and Deny, and a "More answers"
  menu for the wider scopes a request offers. No key cap is drawn on any of them.
- No chord answers a pending request. `no_chord_answers_a_pending_permission_request` in
  `ui/src/app.keybindings.dom.test.tsx` is unedited and green.
- T047's chord tests and T049 (the `approval` key context) are blocked on this review.

What the review should cover when it runs is T039's list in `tasks.md`, unchanged.

## T046: whose sentence `ApprovalRequest.reason` is

Read in `crates/rules-engine/src/policy.rs` (`Engine::evaluate_with`), without changing it.

`reason` is always Tervin's own sentence, never the agent's:

- a rule that forces a prompt gives its own `rule.reason`;
- otherwise it is the classifier's first finding, `risk.reasons.first()`;
- otherwise the fixed sentence "This action needs review."

Nothing in `crates/tervin-app/src` or `crates/agent-runtime/src` writes `reason` on a request
after `evaluate_with` builds it, and `ApprovalRequest` has no other text field an agent fills.

So the card draws `reason` (and the classifier's other findings) under "Why this was
flagged", with "Matches your rule <matched_rule>." when `risk.matched_rule` is set. The
design's "Agent's stated reason" column, with its "Not verified by Tervin" label, is not
drawn: labelling Tervin's sentence as the agent's would put words in the agent's mouth, and
there is no field holding what the agent said. Carrying it would be a new field on
`ApprovalRequest`, which is a host change and needs its own plan and review.

## Which requests are drawn in a pane

A request is drawn in a pane when its `thread_id` names the Thread that pane is running
(`Pane.threadId`, written when the host reports an agent observed in that pane). That is
`paneForRequest` and `approvalsForThread` in `ui/src/lib/store.ts`.

Every other request (one with `thread_id: null`, such as a command a rule held in a pane with
no Thread, and one whose Thread is in no open pane) is answered where it was before: the
modal sheet, the waiting slot and the Agents surface. `ApprovalRequest` carries no pane id,
so no request is drawn in a guessed pane. `sheetRequest` is the first pending request no pane
is drawing, and the sheet and `approvalSheetOpen` read it.

## What keeps plain Return from answering

The card takes no focus and is not in `overlayOpen()`. While a pane is drawing an approval,
that pane refuses typed input: `paneHoldsApproval` is checked in the pane's `onData` handler
for bytes attributed to the user, and the broadcast skips such a pane. The card says so under
itself ("Typing in this pane is held until you answer."). Mouse reports and text a picker
hands the pane are not typed input and are not refused.

`plain_return_with_an_approval_pending_answers_nothing` in
`ui/src/app.approval.inline.dom.test.tsx` holds it, and was checked to fail with the guard
disabled (Return and `y` reached the PTY).
