# feat-approval-keys: the approval's keyboard path (048 T039, T047, T049, T050) and #702

## The owner's decision (OWNER-BATCH.md, 2026-12-10)

Keyboard approvals: only deny (⌘.). Allowing takes a click. So there is no ⌘↵ binding and no
chord that approves, in any context. T047's `cmd_return_allows_once_only_the_request_in_the_focused_pane`
becomes a test that ⌘↵ answers nothing.

## Plan (UI only; no host change, no change to the arbiter, no new field on `ApprovalRequest`)

1. `ui/src/lib/keymap.ts`: a fifth `KeyContext`, `"approval"`. Its bindings fall back to the
   `terminal` table and then to `global`, so every terminal binding still fires in a pane that
   draws an approval (`resolveBinding`, `prefixFor`, `resolveWithPrefix`, `activeIn` read one
   ordered list of scopes). One binding in it: `approval.deny`, `mod+.`, "Deny the request in
   this pane". `agent.approve` (⇧⌘A, never dispatched) is deleted with its `ACTION_STATUS` row
   and `keymap.none.agentApprove`. `KEY_CONTEXTS` gains the row and its two strings.
2. `ui/src/lib/store.ts`: `keyedApproval(state, paneId)` answers the one request ⌘. would deny:
   only when the Terminal surface shows, `overlayOpen` is false, the pane is the active pane of
   the active tab, and the first request the pane draws (`approvalsForThread(...)[0]`, the one
   the card shows) is `interceptable` and `answerStillReaches(request, Date.now())`. Otherwise
   null. `keyContextFor` returns `"approval"` when the keystroke's target is inside that pane
   (`closest("[data-pane]")`), is not a text field other than xterm's grid textarea, and
   `keyedApproval` is not null. Otherwise it answers as today.
3. `ui/src/App.tsx` `runAction`: `case "approval.deny"` reads `keyedApproval(s, pane)` again at
   dispatch (the active pane is what the handler passes) and resolves exactly that id through
   `resolveApproval(id, { outcome: "deny", reason: "Denied by the user." })`, the call the
   card's Deny makes. If it is null by then, it returns false (the key reaches the pane, which
   refuses typed input while it draws a request). ⌘. outside the approval context is
   `agent.stop`, unchanged.
4. What does not change: the card takes no focus and is not in `overlayOpen`; the pane refuses
   typed input while it draws a request (`paneHoldsApproval`), so plain Return and ⌘↵ reach
   nothing that answers; a request arriving moves no focus; a request Tervin cannot stop
   (`interceptable: false`) and a request whose `holds_until` has passed are not in the context,
   so ⌘. there is `agent.stop`; two requests in one pane: ⌘. denies the first (the one drawn),
   then the second is drawn and needs its own press; `once_only` is untouched (deny is always
   offered); Touch ID gates only approvals, never a deny; the wider scopes stay in the card's
   "More answers" menu, reached by Tab and a press; the alternate screen changes nothing (the
   context is about the pane, not the buffer).
5. T050, the request with no pane: it is answered by `ApprovalSheet`, which already reads only
   `sheetRequest` (the first request no pane draws), wears the card's frame and head, and stays
   in `overlayOpen()`. Proposed: it stays its own dialog element rather than becoming a Base UI
   Dialog holding `ApprovalCard`, because (a) Base UI's Dialog takes Escape and an outside press
   as a dismissal and moves focus on its own terms, and the sheet must take the keyboard on
   every new request id and cannot be dismissed (`seen.md`, "Dialogs"); (b) the card lacks what
   the sheet carries for a request with no pane: the risk and gate badges, the editable line a
   workflow or notebook step's request allows, the facts list, the socket answer row and the
   move to the inspector or queue. ⌘. in the sheet stays `agent.stop` (the overlay context, as
   T039 scoped the approval context to "no overlay is open"); the sheet's buttons are Tab-reached
   with "Don't run it" first.
6. Docs that bind code: `docs/DESIGN.md` (the chord table and "Interaction"), `docs/ACCESSIBILITY.md`
   (the approval line), the keyboard reference rows.

## #702

`send_handoff` (`crates/tervin-app/src/commands.rs`) sends a packet to a running Thread and never
calls `gates::thread_sent`, so a Task's passing checks survive new work. Fix: call it once the
packet was handed over to the session (the same place `thread_send` calls it: after the send
succeeded), for both arms (a new Thread has no Task on it, so the call is a no-op there).
Test first in `crates/tervin-app/tests/handoff_send_command.rs`.
