# Review of `a12da12f` — browser-read (#149)

**NO-GO.** I found three P1 issues, three P2 issues and one P3 issue. The single-use mechanism itself is sound, but the timing of capture, the lifetime of the requesting identity and the information presented for consent need correction.

I reviewed the commit against its parent, `5892afd5`. The local `origin/v3-p4-models` has advanced independently, so the literal two-dot diff includes unrelated changes. I verified that the commit's parent is the merge base.

This was a static, read-only review. I did not edit, build or run tests. The examples below are source-derived regression cases.

## P1 findings

### P1.1 — The approval becomes answerable before the read is captured

**Introduced by this diff.** Violates US3 AS2 and FR-007.

- [ctl/browse.rs:541–574](crates/tervin-app/src/ctl/browse.rs#L541)
- [ctl/ask.rs:393–420](crates/tervin-app/src/ctl/ask.rs#L393)
- [policy.rs:1378–1390](crates/rules-engine/src/policy.rs#L1378)
- [commands.rs:3731](crates/tervin-app/src/commands.rs#L3731)

`evaluate_as` registers the approval receiver and publishes the request in the rules engine's pending set. Only after that returns does `browse::read` call `previews.read`. The later `put_to_person` notification is therefore not the point at which the request first becomes visible or answerable.

**Concrete regression case:** A screenshot request encounters a slow preview. While capture is outstanding, an unrelated approval causes the window to refresh its pending requests. The browser approval is already present. The person approves it while the page is changing. The eventual capture can contain content that appeared after approval.

The document-generation comparison does not fix this when the content changes within the same document.

The same ordering means the socket's attach-specific refusal is not yet registered throughout the entire lifetime of the pending approval.

**Required change:** Make successful capture and registration of the attachment precede publication of an answerable request. Preserve the deny-rule and audit checks before asking the preview to capture.

### P1.2 — Attachment ownership is bound to a Thread ID across launches

**Introduced by this diff, using pre-existing token infrastructure.** Violates the launch lifetime in D8 and the binding in FR-007.

- [ctl/ask.rs:99–106](crates/tervin-app/src/ctl/ask.rs#L99)
- [ctl/ask.rs:311–340](crates/tervin-app/src/ctl/ask.rs#L311)
- [drive.rs:80–117](crates/tervin-app/src/drive.rs#L80)
- [commands.rs:7981–7986](crates/tervin-app/src/commands.rs#L7981)

`Ask.attach` stores the Thread ID. Status resolves the supplied token back to a Thread ID and compares those IDs. A relaunch deliberately replaces the token while preserving the Thread ID.

The existing drive implementation ends the old session on relaunch. Attachments have no equivalent lifecycle binding. The status path also omits the running-Thread check performed when capturing and approving a read.

**Concrete regression case:** Thread T requests a screenshot, the person approves it, and T ends before collecting it. The user resumes T with a fresh launch. The outstanding attachment still belongs to the same stored Thread ID despite the change of launch.

**Required change:** Bind pending and completed attachments to the requesting launch's identity. Invalidate them when that launch ends or its token changes. Apply the same liveness requirement when collecting the result.

### P1.3 — The approval can describe a different page from the captured page

**Introduced by this diff.** Affects informed consent under US3 and D10.

- [drive.rs:452–459](crates/tervin-app/src/drive.rs#L452)
- [ctl/browse.rs:515–540](crates/tervin-app/src/ctl/browse.rs#L515)
- [preview_window.rs:1330–1347](crates/tervin-app/src/preview_window.rs#L1330)

The approval uses `row.opened`, which is the URL originally used to create the preview. The preview independently tracks subsequent navigation, but the capture reply does not supply the current URL to the host.

**Concrete regression case:** Open `http://localhost:5173/home`, navigate to `/account`, then request a screenshot. The approval describes `/home`. The captured image is of `/account`. No navigation occurs while the approval waits, so the document check succeeds.

This is especially important because the person is approving a previously captured image without seeing that image in the approval.

**Required change:** Associate the current document's address with the captured result and use it in the transient approval description. Continue recording only the site.

## P2 findings

### P2.1 — Successful `browser-read list` calls are unaudited

**Introduced by this diff.** FR-008 and D10.

[ctl/browse.rs:466–487](crates/tervin-app/src/ctl/browse.rs#L466)

The `list` arm returns immediately after token lookup. It never writes an audit pair and never checks whether the Thread is running.

**Concrete input:** `tervin ctl browser-read list` from a running Thread with one preview open.

The caller receives the preview ID and site, with no corresponding requested or decided row. The same branch does not depend on audit availability.

**Required change:** Check the requesting launch's liveness and record the list decision before returning the result, with site-only addresses where applicable.

### P2.2 — Console replies do not satisfy the specified D5 field contract

**Introduced for `browser-read` by this diff.** The underlying `PageRows` representation is pre-existing.

- [preview_control.rs:111–122](crates/tervin-app/src/preview_control.rs#L111)
- [preview_window.rs:1041–1044](crates/tervin-app/src/preview_window.rs#L1041)
- [external_control.rs:5658–5682](crates/tervin-app/tests/external_control.rs#L5658)

**Concrete input:** A page logs `hello`, and the person attaches `tervin ctl browser-read console`.

The response contains `observer: "page"` and a `rows` array. US3 AS4 explicitly requires the text field to be `untrusted_page_text` for both snapshot and console.

The new test explicitly accepts `rows`, so the test and acceptance criterion disagree. The framing sentence and existing byte bound are present.

**Required change:** Normalize the attached console representation to the specified contract, preserving row boundaries and truncation counts. Alternatively, obtain an explicit spec amendment for the differing representation.

### P2.3 — Two existing approval surfaces omit the attachment-specific disclosure

**Introduced by incomplete integration of this diff.**

- [useAgents.ts:735–826](ui/src/surfaces/agents/useAgents.ts#L735)
- [Agents.tsx:81–149](ui/src/design/tervin/Agents.tsx#L81)
- [ContextInspector.tsx:650–683](ui/src/components/ContextInspector.tsx#L650)
- [api.ts:3401–3405](ui/src/lib/api.ts#L3401)

The changed sheet and pane card use `attachesARead`. The Agents inbox and inspector still offer generic approval controls and display `request.reason`, omitting the attachment explanation appended to `risk.reasons`.

The inbox's existing restriction on external approvals does not recognize the browser-read actor description.

**Concrete input:** Open two previews on the same host and port, one at `/home` and another at `/settings`. Request a screenshot from each and inspect the pending decisions in Agents. The action strings identify the same site, and the approval controls do not explain which captured document is being attached.

**Required change:** Either require attachment decisions to go through the full sheet or provide the same disclosure and Attach once / Refuse controls on every surface capable of answering.

## P3 finding

### P3.1 — The audit describes attachment before the stale check succeeds

**Introduced by this diff.**

[ctl/ask.rs:648–669](crates/tervin-app/src/ctl/ask.rs#L648)

The `allowed` row says `Attached once by the person.` before `browse::attach` checks the current document. A stale refusal subsequently writes a denial.

The failure is recorded, but the earlier wording is misleading when reconstructing what was actually delivered. Describe the first row as authorization to attach and distinguish it from successful delivery.

There is also a long accidental whitespace run in the status detail at line 664.

## Checks that held

| Area | Assessment |
|---|---|
| Rules and standing grants | `HumanOnce` skips grants and allow rules. Deny rules remain applicable. The unexpected `Decision::Allow` branch refuses. |
| Single consumption | `Asks::status` checks ownership and performs `Option::take()` under the same mutex. Concurrent status calls cannot both receive the stored value. |
| Missing token, unrelated Thread, repeated status | None receives the attachment through the normal status path. The launch-lifetime issue in P1.2 remains. |
| Expiry and withdrawal | The waiting-state transition is serialized. The hold deadline and wall-clock check prevent late approval from starting delivery. Withdrawal and approval compete for the same waiting state. |
| Document replacement | A committed navigation increments the generation and drains pending operations. Approval checks the captured generation against the preview's current generation. |
| Session 0 | Both host and preview restrict it to `Console`, `Snapshot`, `Screenshot` and `Document`. The special branch precedes `Driving` and `Stop` handling. |
| Reply routing | Reads and drive actions share the per-preview lock and monotonically increasing sequence counter. Preview completions match `(session, seq)`. I found no ordinary interleaving that delivers a read reply as a drive action. |
| Audit failure | `browse_approval` covers the new tool-call action. Failure to record the approval or subsequent authorization prevents handover. |
| D10 content minimization | The normal attachment path keeps the site in the action, removes the transient reason from recorded risk, and excludes that reason from `list-approvals`. I found no captured page content, PNG bytes or full URL in those retained outputs. |

## Existing design qualification

The plan says D6 has nothing to mark because internet windows do not yet exist. The existing [preview_window.rs:340–346](crates/tervin-app/src/preview_window.rs#L340) explicitly permits unguarded previews below macOS 14, and `SECURITY.md` acknowledges that they may load internet content.

That platform exception predates this change. Its applicability to the new read feature needs an explicit decision against D6's definition of an internet window. I would not treat the absence of the dedicated internet-window feature as sufficient evidence that all readable previews are guarded.

## Merge recommendation

The core approach is reasonable. Keep the existing rules engine, held-answer mechanism, atomic consumption and independent read channel. Correct the publication order, launch binding and captured-address disclosure before merging.

The most valuable regression tests are a deliberately delayed capture with a concurrent pending-set refresh, a Thread relaunch with an uncollected attachment, and a navigation completed before the initial capture. The current tests establish the ordinary sequential cases but do not establish those lifecycle guarantees.

**NO-GO**
---

## What was done (builder, 2026-12-18)

One review of the built diff (`codex exec -m gpt-6.3-astra`, read-only), on the owner's rule of
2026-12-10. Each finding was introduced by the change; each is fixed in the commit after
`a12da12f`, with a test seen failing first, except P2.2, answered by a spec amendment.

| Finding | Done |
|---|---|
| P1.1 answerable before capture | Fixed. A deny rule is asked with `preview_subject` first, then the read is taken, then `evaluate_as` holds and publishes the request. `a_read_is_taken_before_the_person_can_be_asked_about_it` (the stand-in takes a second over the picture; nothing is pending meanwhile). |
| P1.2 bound to a Thread id across launches | Fixed. The ask keeps the asking launch's token; `request-status` hands it over only to that token while its Thread runs, and a relaunch's token is another. `an_attach_is_handed_only_to_the_launch_that_asked`. |
| P1.3 sheet names the opened address | Fixed. `Message::Document` now answers `Reply::Shown { address }` from the web view (`WebView::url`, pushed history included); `take` asks it, takes the read, and refuses if the document changed between; the sheet shows that address, not kept. `the_question_names_the_address_the_page_shows_now`, and the real-window test checks `Shown`. |
| P2.1 list unaudited | Fixed. `list` needs a running Thread and writes an audit pair first. `browser_read_list_names_each_preview_by_id_and_tervins_own_address_only` asserts the rows. |
| P2.2 console as `rows` | Kept, and the spec's AS4 amended: `rows`, labelled `observer: "page"` inside the framing sentence, is the shape `browser-act console` already gives, so an agent reads one console shape. The owner may ask for `untrusted_page_text` instead. |
| P2.3 queue and inspector | Fixed. The Agents queue's Allow is disabled with a sentence sending the person to the sheet, and the inspector draws no approve for it. `approval.attach.elsewhere.dom.test.tsx`. |
| P3.1 row wording, whitespace | Fixed. The `allowed` row reads "Approved in Tervin; handed over only if the page still shows the document it was taken from."; the stray run of spaces is gone. |
| Below macOS 14 | Narrowed. With no guard a page may hold internet content (D6), so `browser-read` refuses every read there (`every_preview_guarded`). |
