**NO-GO.** The default keyboard path denies the correct request in the ordinary case, but the owner’s click-only rule is still violated. There are also new ways to deny a request without a fresh press.

### Findings

1. **P1 — Cmd+Return can create a workspace grant. Pre-existing.** Open **More answers**, focus **Allow for workspace**, and press Cmd+Return. Base UI translates that modified Enter into a click, and `ApprovalCard.tsx:226` submits the wider scope. I reproduced this with the installed Base UI library. The focused Allow once button also retains native keyboard activation. Review finding 1 acknowledges ordinary button activation but misses that an actual modified chord works too.

2. **P1 — A configured denial sequence can approve instead. Introduced.** In Settings, create an `approval.deny` binding in the approval scope with `mod+y enter`. Focus Allow once and press that sequence. `App.tsx:1245` deliberately skips the denial but leaves Enter unconsumed, allowing native button activation. The editor accepts the sequence and the reference advertises it. Reject denial sequences when recording or loading bindings, and consume any already-stored denial sequence safely.

3. **P1 — A held interrupt can deny a newly arrived request. Introduced.** Hold Cmd+. in a pane with no request. The first keydown interrupts. Let an interceptable request arrive before the next repeat. That repeat denies it. `App.tsx:1145–1149` only guards repeats after a successful denial. An intervening modifier keydown also resets the guard between requests A and B. I reproduced both cases with the extracted handler. A denial must require a non-repeating keydown.

4. **P2 — The token-limit input acquires terminal shortcuts. Introduced.** Focus the numeric input inside a held approval and press Cmd+A. It selects the terminal buffer instead of the field’s contents. Cmd+. also denies while editing that field. `store.ts:1975–1985` accepts every descendant of the card before `keyContextFor` checks for text fields. This contradicts the plan’s explicit text-field exclusion.

5. **P2 — Existing terminal overrides can silently become denials. Introduced.** Rebind `terminal.clear` to `mod+.`. It clears an ordinary pane, but denies a pending request in that pane. `keymap.ts:1582,1649–1671` prioritizes approval bindings while checking identical single chords only within the same scope. The editor reports no conflict. I verified this combination. The deliberate default overlap with `agent.stop` needs to be distinguished from user-authored overlaps.

6. **P2 — The hint bar can advertise Deny after the deadline. Introduced.** Enable keyboard hints, focus a request with a five-second hold, and leave the workspace idle until expiry. The card’s timer updates its own state, but `App.tsx:3108–3126` has no deadline subscription. The hint can still say Deny when Cmd+. now interrupts. The card also continues saying the agent is waiting and paused after expiry, a pre-existing inconsistency.

7. **P2 — The palette offers a denial it cannot perform. Introduced.** With a live inline request, open Cmd+K and select **Deny the request in this pane**. `CommandPalette.tsx:1515–1572` offers the action while the overlay is open. `keyedApproval` necessarily returns null, and the palette reports that nothing answers the action. Exclude it from executable palette rows or explain its focus requirement.

8. **P2 — A pending sequence prefix swallows Cmd+.. Pre-existing mechanism, newly affecting denial.** Configure an unrelated sequence beginning with Cmd+Y, press Cmd+Y, then Cmd+. over a live approval. `App.tsx:1211–1254` abandons the sequence without dispatching Deny. The review explicitly accepts this behavior. The unconditional documentation claim that Cmd+. denies needs qualification if it stays.

9. **P2 — Handoff invalidation can erase fresh check results. Introduced for handoffs, pre-existing for direct sends.** Have a fast agent complete its new turn before `send_input` returns, then let its new checks start before `thread_sent` runs. The Codex adapter explicitly permits completion before the `turn/start` response. `gates.rs:180–190` asynchronously clears whichever run exists then, including the new one. `clear_task_gates` also deletes its run identifier, preventing subsequent results from being recorded. The new test exercises eventual clearing only.

10. **P2 — A possibly delivered handoff retains old passes. Pre-existing, still unresolved.** Use the existing `BrokeMidWrite` transport fixture against a running Task with passing checks. `deliver_handoff` returns `handoff_possibly_sent`, spends the packet, and exits before `commands.rs:8270`. If the agent received it, the old passes remain eligible. This needs a deliberate invalidation policy for uncertain delivery.

11. **P3 — The sheet’s first Tab target is overstated. Pre-existing.** Open a no-pane request carrying a token limit. `ApprovalSheet.tsx:538` renders the editable limit field before the refusal at line 586. The first Tab reaches that field, contrary to the review’s description of T050.

### What checks out

- The ordinary approval → terminal → global fallback is consistent across single chords, prefixes, completed sequences and `activeIn`. The keyboard reference includes the new scope, and hint mode and vi-mode retain terminal handling.
- The focused-element lookup correctly avoids denying the selected Thread’s request merely because another pane or composer has focus. I found no ordinary cross-pane misrouting.
- The custom `terminal.sendText` refusal is correctly placed before the PTY write.
- **#702’s call is in the right place for successful delivery**, including queued packets and failed receipt persistence. The outstanding problem is ordering the invalidation against concurrent completion.

I reviewed `cc42324c..HEAD` and ran targeted read-only, in-memory reproductions. I did not run the full Vitest, Rust or native-window suites. No files were edited.