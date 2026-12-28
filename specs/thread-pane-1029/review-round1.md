# Review, round 1: an agent's conversation in a pane (#1029)

One review by Codex of `00280efb..dd0d1fd9`. Verdict: request changes. All ten findings held and are
fixed; there was no second review. The tests are in `ui/src/app.threadpane.dom.test.tsx` unless said.

| Finding | What was done |
| --- | --- |
| 1 (P1) one draft, two recipients | A pane does not send a draft that names another live Thread, and says where it can be sent. Tested |
| 2 (P1) attachments | Kept for each pane by its Thread. A send takes off the very ones it sent, in both composers. Tested |
| 3 (P1) a window that closed over a draft | It stays open, and says so, while a message typed, held or attached there is not sent. Spaces count as text where the pane arrives. Tested |
| 4 (P2) an approval nothing led to | The waiting slot and the Agents surface find the pane from the request. Tested |
| 5 (P2) a clipped card | The card no longer shrinks inside its scrolling frame. Not seen in a window |
| 6 (P2) a history that failed to read | The pane says it and offers to read again, with what was heard live on screen. Tested |
| 7 (P2) a handoff window for each pane | The first Hand off button on screen draws the one window. Tested |
| 8 (P2) "the agent goes on" | The sentence says only that closing a conversation does not stop an agent and removes no Thread. Tested |
| 9 (P3) an entry with both fields | Refused. Tested in `external_control.rs` |
| 10 (P3) side tabs | They ask `drawsThread`, as the tab's waiting mark does |

What follows is the review as it was given.

I found **three P1 defects** that block this change, along with several approval, history and lifecycle issues. I reviewed `00280efb..dd0d1fd9` against both plans and the repository’s pane model.

## P1 — Data loss or wrong action

### 1. The same draft can go to different Threads

`ui/src/components/ThreadPanel.tsx:778–780, 874–878`  
`ui/src/surfaces/terminal/useComposer.ts:675–682, 800–807`

**Reproduce:** Select Thread A and open it in a split. Have another live Thread with the handle `@review`. Choose that handle in the composer below the terminals and write a message intended for the reviewer. Submit the mirrored draft from A’s pane.

The lower composer resolves the mention to the reviewer. The pane sends the same text to A and treats `@review` as a file reference. The shared lock prevents simultaneous sends but does not establish a shared destination.

**Smallest fix:** Store the intended recipient with the draft. Refuse submission from a fixed-Thread pane when the draft addresses another Thread, with an explanation.

**Before this change:** The two composers already interpreted mentions differently. This change puts them alongside each other with one editable draft.

### 2. Attachments can reach the wrong agent or disappear

`ui/src/components/ThreadPanel.tsx:778–780, 878–880, 1553–1555`  
`ui/src/lib/images.ts:70–73, 102–104, 115–131`

**Reproduce:** Show image-capable Threads A and B in adjacent panes. Paste a screenshot into A, then send a message from B. B sends the screenshot too. Alternatively, start a slow send from A and stage something for B before A’s send completes. A’s completion clears B’s attachment.

`stagedAttachments` belongs to the window. Even the asynchronous picture check uses `activeThreadId`, which can be unrelated to either pane.

**Smallest fix:** Key staged attachments by draft, pass the actual destination through paste and drop handling, and remove only the attachment instances included in a successful send.

**Before this change:** Shared staging and unconditional clearing existed. Simultaneous independently addressed pane composers introduce the new wrong-recipient path.

### 3. Moving the last pane can destroy text typed during the move

`ui/src/lib/windowmove.ts:174–194, 203–209, 353–356`  
`crates/tervin-app/src/pane_move.rs:762–798`

**Reproduce:** In a secondary window with one conversation pane, move it to an existing window. Delay `paneMoveSend` after the parcel has been packed. Continue typing in the source composer, then let the move finish.

The destination receives the earlier text. `draftSent` correctly preserves the newer text in the source store, but `paneMoveEmptied()` then destroys that window because it checks only unsaved files. The newer text disappears.

The receiving side also overwrites a different whitespace-only draft because it tests `.trim()`.

**Smallest fix:** Prevent automatic window destruction while unsent drafts remain. Preserve and announce edits made after packing, and compare destination drafts without trimming.

**Before this change:** The automatic close checked only files already. Transferring conversation drafts through that path is new.

## P2 — User-visible defects

### 4. A hidden conversation can suppress the approval sheet without providing a working route to its card

`ui/src/lib/store.ts:2229–2234, 2284–2285, 10971–10978`  
`ui/src/surfaces/agents/useAgents.ts:827–842, 868–885`

**Reproduce:** Restore a conversation in a background tab while the recent-Threads read fails or omits that Thread. Receive an approval for its ID before opening that tab.

`paneForRequest` finds the pane record and suppresses the sheet. The waiting item cannot find a `ThreadView`, so it routes to Agents instead. The Agents card has neither an enabled Detail action nor a route to the conversation pane. A role filter can hide it altogether.

**Smallest fix:** Resolve the approval’s destination directly from `request.thread_id` and the pane records. Use that result consistently for the sheet, waiting item and Agents navigation.

**Before this change:** The sheet already delegated terminal approvals to pane records. This change extends that delegation to conversations without extending all the navigation paths.

### 5. Short panes can clip the approval buttons

`ui/src/design/tervin/ApprovalCard.tsx:111–118`  
`ui/src/components/ThreadPane.tsx:130–147`

**Reproduce:** Dock a conversation at the bottom, reduce its height and receive an approval with a long command or several risk reasons.

The outer card is a height-capped scrolling flex column. Its inner section can shrink and has `overflow-hidden`, so the section can clip its own decision controls before the outer container gets anything to scroll.

**Smallest fix:** Make the inner section `shrink-0` and let the existing outer container own scrolling. Verify with a real browser at narrow and short sizes.

**Before this change:** The clipping structure existed in the terminal approval card. Conversation panes inherit it.

### 6. A failed history read can leave an apparently complete conversation

`ui/src/components/ThreadPane.tsx:49–58`  
`ui/src/lib/store.ts:5917–5918, 9875–9882`

**Reproduce:** Start with a stored Thread, receive a live event for it before opening its pane, then make the history read fail.

The existing-events branch catches the failure, posts a general notice and resolves successfully. `ThreadPane` consequently marks the read successful and offers no retry. Its separate `!row.storedOnly` shortcut also ignores `olderUnread`.

**Smallest fix:** Use `historyRead(row)` for the shortcut and propagate history-read failures to the non-selecting caller. Keep the live events visible alongside the pane’s error and retry control.

**Before this change:** The notice-only handling existed. The pane’s successful-read interpretation and shortcut are new.

### 7. Multiple conversation panes open multiple handoff dialogs

`ui/src/components/ThreadPanel.tsx:1165, 2828–2832, 2877–2882, 2938–2962`

**Reproduce:** Open two conversation panes, press Hand off in either, then edit the requested work.

Every mounted `HandoffButton` observes the same `handoffWindow` and opens its own modal. Every modal also schedules its own packet rebuild. This produces competing focus restoration and duplicate preparation requests.

**Smallest fix:** Mount one handoff dialog at window level and record which button should regain focus.

**Before this change:** The implementation assumed one visible timeline. Multiple simultaneous timelines are new.

### 8. The close confirmation can promise that an agent survives when its terminal is also closing

`ui/src/App.tsx:1715–1718, 1753–1757`  
`ui/src/lib/strings.ts:92–93`

**Reproduce:** Start an observed agent in a terminal, open its conversation beside that terminal, then close or replace the entire tab.

The confirmation says the agent goes on. That same operation closes the terminal containing the agent. The message also makes this promise for completed and missing Threads.

**Smallest fix:** Say that closing a conversation view does not itself stop an agent. Avoid promising survival when the operation also closes the underlying terminal.

**Before this change:** New.

## P3 — Smaller defects

### 9. `window_files` accepts an ambiguous entry

`crates/tervin-app/src/window_files.rs:19–34`

**Reproduce:** Deserialize an entry containing both `path` and `thread`. Serde’s flattened enum consumes the first matching variant and leaves the other field ignored. The new test covers neither field but omits both fields together.

**Smallest fix:** Validate exactly one of the two fields during deserialization and add a rejection test for both.

**Before this change:** `thread` was an unknown field. The mutually exclusive contract is new. I found no additional terminal or filesystem authority granted by this ambiguity.

### 10. Side tabs omit the conversation’s agent state

`ui/src/surfaces/terminal/sidetabs.ts:184–194`

**Reproduce:** Enable side tabs and open a conversation for an agent without a terminal of its own. Let it enter a waiting state. The side tab’s agent lookup misses it because it checks only the terminal association.

**Smallest fix:** Reuse `drawsThread` in `agentOf`, retaining the existing urgency ordering.

**Before this change:** The lookup was correct for the previous pane kinds. The conversation case is new.

## What held up

- The rules engine removes pending requests under its write lock, so competing approvals cannot both resolve the same request.
- Conversation panes have no terminal handle, and the changed broadcast paths exclude them.
- The committed-layout reader drops `content`. I found no route through that reader that opens a Thread.
- The host’s terminal registry remains separate from the additional `list-panes` rows. I found no newly permitted terminal operation.

This was a read-only source review. I inspected the added tests and relevant dependency implementation, but did not run the suites or exercise a live window. The layout finding therefore remains unverified in a browser.

**Verdict — Request changes.** The pane-record design is sound, but recipient selection, attachment ownership and draft preservation during window moves need fixing before merge.