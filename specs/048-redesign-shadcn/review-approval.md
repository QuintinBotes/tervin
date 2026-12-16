# The inline approval: what was read, and the review that is owed

## T039: the review, and what was built (2026-12-16)

The owner decided first (OWNER-BATCH.md, 2026-12-10): the keyboard only denies (Cmd+.), and
allowing takes a click. The plan reviewed is `specs/feat-approval-keys/plan.md`. Codex
(gpt-6.3-astra, read-only) answered NO-GO with twelve findings on the approval part and GO on
#702. What was done with each:

1. P1, a focused Allow button or a "More answers" item activated by Return or Space. Not
   changed: it predates this work, and a button reached with Tab and pressed is the explicit
   action, as `docs/ACCESSIBILITY.md` promises ("its buttons are reached with Tab like any
   others"). Requiring a pointer would take the keyboard route to Allow away entirely. Left
   for the owner.
2. P1, a custom `terminal.sendText` chord typing `y\r` into a pane under its card. Fixed:
   the action is refused while the pane draws an approval, with the card's sentence.
   `a_custom_text_chord_does_not_type_into_a_pane_holding_an_approval`.
3. P1, Cmd+. held down denying the next request, then interrupting. Fixed: after a denial
   from the keyboard, repeats are consumed until a fresh press.
   `two_requests_in_one_pane_are_denied_one_press_at_a_time`.
4. P1, a custom chord for `approval.deny` in another scope denying the active pane's request
   from a composer. Fixed: the dispatch reads the request from the focused element
   (`keyedApproval(document.activeElement, ...)`), never from the active pane.
   `a_custom_deny_chord_pressed_outside_the_pane_denies_nothing`, `cmd_period_outside_the_pane_does_not_deny`.
5. P1, a two-chord sequence for `approval.deny` completing against a request drawn after its
   first chord. Fixed: a denial is never dispatched as the end of a sequence.
6. P2, a pending prefix swallowing Cmd+.: the press ends the prefix and the next press denies.
   Not changed; every binding behaves so after a broken sequence.
7. P2, the scope fallback: fixed. `approval` reads its own table, then the terminal's, then
   the global one in `resolveBinding`, `prefixFor`, `resolveWithPrefix` and `activeIn`;
   `conflicts` treats approval and terminal as meeting; hint mode and vi-mode scrollback
   accept the `approval` context. `a_pane_drawing_an_approval_keeps_the_terminals_keys_and_adds_only_the_denial`.
8. P2, a dialog inside the pane (the multi-line paste confirmation). Fixed: the context is
   only the pane's grid textarea or the card itself, so a dialog's button in the pane is
   `terminal` and Cmd+. there interrupts.
9. P2, a hold running out while the card still says the agent waits. Fixed: the key only
   denies strictly before `holds_until`, an unreadable deadline counts as passed, and the
   card draws again the moment the hold runs out.
   `an_expired_hold_does_not_offer_an_answer_that_would_not_reach_the_agent`,
   `an_unreadable_deadline_is_not_denied_by_cmd_period`.
10. P2, Return in the token-limit field raising the limit. Not changed: it predates this work
    and changes a budget, not an approval.
11. P2, Cmd+. while the sheet shows interrupts the selected Thread. Not changed: it predates
    this work, and T039 scoped the approval context to "no overlay is open". The sheet keeps
    its keyboard path to "Don't run it" by Tab (after the line and, when shown, the token
    limit field).
12. P3, tests that could pass without the action: the approval context is pressed in a real
    pane drawing a request in `app.keybindings.dom.test.tsx`, and the inline tests assert
    the exact id and outcome, no interrupt, and no bytes written.

So: `approval.deny` (Cmd+.) in a new `approval` scope; `agent.approve` (Shift+Cmd+A) deleted;
no chord allows; Cmd+Return reaches the pane, which refuses it.

T050: the sheet stays its own dialog element holding the request no pane draws. A Base UI
Dialog would take Escape and an outside press as a dismissal and move focus on its own
terms, and the card lacks what the sheet carries for such a request (the risk and gate
badges, a step's editable line, the facts, the socket row, the move to the inspector or
queue). The review read this as sound.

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

## The review of the built change (2026-12-16)

One Codex review (gpt-6.3-astra) of the built diff, `specs/feat-approval-keys/review-round2.md`:
NO-GO with eleven findings. Fixed, each with a test: a custom denial sequence is consumed, so
its last key cannot press a focused Allow; a denial needs a fresh press, so an interrupt held
down cannot deny a request that arrives under it, and a modifier pressed between repeats is
not a fresh press; a field on the card (the token limit) keeps its own keys; a terminal
binding rebound onto Cmd+. is reported as a conflict with the denial; the palette offers no
"Deny the request in this pane" row (the palette holds the keyboard, so it could deny
nothing); the hint bar is read again when a hold runs out; #702's clear runs before the
send, so a late clear cannot erase the new turn's checks and a send that fails or may have
gone leaves no old pass. Not changed, as before this work: Cmd+Return or Return on a focused
"Allow" button or "More answers" item (Base UI turns a modified Enter on a menu item into a
press); a pending sequence prefix taking the next Cmd+.; the card saying the agent is paused
after its hold ran out.
