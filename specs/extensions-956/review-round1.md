# Review of the built diff, one round

By Codex (`gpt-6.3-astra`, read-only), a design and correctness review of the working tree against
`extensions-955` on 2026-12-27. What was done with each finding is first; the verdict follows as it was given.
There was no second round, so the fixes below were not reviewed.

| Finding | What was done |
|---|---|
| P1 a window keeps a badge that was withdrawn | Fixed. A window's read is a publication like any other: what it was given counts as sent. `a_window_that_read_a_badge_nobody_was_told_of_yet_is_told_when_it_goes` in `sidecar.rs`. |
| P1 two sends can arrive the other way round | Fixed. Every list has a number given under the lock it is read in, and a window keeps the highest. `an_older_list_that_arrives_later_brings_nothing_back` in `contributed.dom.test.tsx`. |
| P2 an exited pane strands its badge | Fixed. `AppState::end_pane` takes it when the session ends, and nothing more can be put there. `a_badge_reaches_the_window_and_goes_with_its_ask_its_pane_its_program_and_its_files`. |
| P2 Settings can draw an older read | Fixed. Settings reads the same store, so the number decides there too. |
| P2 a failed subscription leaves badges up | Fixed in the window: nothing is shown. `shows_nothing_where_it_could_not_be_told_when_it_goes`. Not done: the host does not try an `emit` that failed again. |
| P2 a row on a card opens its Thread, or moves the card | Fixed. `what_a_sidecar_put_on_a_card_neither_opens_its_thread_nor_moves_it` in `board.dom.test.tsx`. |
| P2 one unreadable Task hides the others | Fixed, for findings as well, and a board that cannot be read is said to be that. `a_badge_and_a_row_on_a_task_are_kept_under_its_id_until_the_task_is_gone`. |
| P3 the first event draws an unchanged card again | Fixed by the first: the read and the event are one value. |
| P3 the word rule reaches badges that stay in Settings | Kept, and written down: it is every badge. |
| P3 the tooltip hides what the badge shows | Fixed. `an_invisible_character_that_splits_a_word_is_drawn`. |
| Tests | Not done: a real Task deletion through its command, which needs a window's state; `target_gone` itself is tested. |

## The verdict

## Findings

I found **two P1 issues and five P2 issues**. The principal problem is consistency between the host's current state, its record of what it sent, and what each window actually received.

This was a read-only review of the diff, the untracked files, the requested specifications, and the surrounding implementation. I did not edit files or run test suites.

### P1 — A window can retain a badge that has been withdrawn

`crates/tervin-app/src/sidecar.rs:2370–2394, 2487–2488`

**Introduced by this change.**

The duplicate suppression compares against the last publication. The initial-read commands independently read the current sessions. Those are two different snapshots.

A concrete sequence follows.

1. The last published extension list is empty.
2. A contribution commits a badge and releases the session lock. Its worker is suspended before `publish`.
3. A window subscribes and reads `extension_contributions`. It receives the badge.
4. The person withdraws `show pane.status`. `take_back` removes the badge.
5. The withdrawal publishes an empty list. It compares equal to the last publication and is suppressed.
6. The original worker resumes, also observes an empty list, and suppresses it.

The window keeps the badge indefinitely. The equivalent sequence works with an existing sidecar badge changing from A to B and back to A.

**Expected:** Every snapshot a window can obtain must be covered by subsequent invalidation. Have the initial read return the same authoritative published snapshot, or introduce revisions that order mutations, reads and publications together.

### P1 — Serialized calls to `emit` do not guarantee serialized delivery

`crates/tervin-app/src/sidecar.rs:454–455, 2370–2383`  
`crates/tervin-app/src/lib.rs:1348–1352`  
`ui/src/lib/contributions.ts:60–66`

**The ordering assumption predates this change. Duplicate suppression and the new display locations make its consequences worse.**

I checked the locally installed source of the locked Tauri and Wry versions. In `tauri-runtime-wry-2.12.5/src/lib.rs:259–275, 1742–1748`, the ordinary evaluation path queues work from a worker thread and executes work from the main thread directly.

Consider this sequence on macOS.

1. A sidecar contributes a badge to a pane.
2. Its socket worker calls `emit` while the main thread is handling a synchronous project change. The script delivering the badge is queued.
3. `open_project` calls `keep_only`, which closes the old session and publishes the empty list from the main thread.
4. The empty list can be evaluated before the queued badge script.
5. The older script subsequently restores the badge. The sidecar's eventual exit produces another empty list, which duplicate suppression discards.

The pane can now show a claim from the previous project.

**Expected:** A window must reject an older publication regardless of delivery order. A monotonically increasing revision shared by the read and event payloads would establish that ordering. The existing `heard` boolean cannot.

### P2 — Restarting an exited pane strands its old contributions

`ui/src/components/TerminalPane.tsx:2248, 4936–4941, 6286, 6512`  
`crates/tervin-app/src/commands.rs:690–698`  
`crates/tervin-app/src/state.rs:2574–2576`

**The abandoned host record predates this change. This change leaves its new cleanup guarantee incomplete.**

1. An extension badges pane `P1`.
2. Its shell exits. The host retains `P1` for scrollback, while the window clears `backendId`.
3. The person starts a fresh session in that pane. `reconnectPane` discards the old handle ID and the spawn supplies `P2`.
4. The person closes the pane. Only `P2` reaches `pty_close`.

`P1` and its badge remain in the host. The old badge continues to consume one of the program's 50 places, and `place` still accepts another badge for `P1`.

**Expected:** Retire the old backend record and its contributions when the pane abandons that session. Preserve the distinction between abandoning a session and attempting to reattach to it.

### P2 — The Settings panel can overwrite a newer event with an older read

`ui/src/components/ContributionsPanel.tsx:129–139`  
`crates/tervin-app/src/sidecar.rs:2375–2377`

**The read race existed before this change. Suppressing repeated publications makes recovery less likely.**

Open Settings while a sidecar has badge A. Its initial read captures A. The listener then receives B, followed by the delayed response containing A. The panel restores A. Repeated contributions of B now produce no corrective event.

There is also a gap between starting the read and establishing the listener.

**Expected:** Settings should consume the same ordered sidecar snapshots as the new store, including the fields needed for forms and status. At present, two parts of one window can disagree.

### P2 — A failed subscription leaves apparently current badges on screen

`ui/src/lib/contributions.ts:60–71`  
`ui/src/lib/api.ts:9194–9215`  
`crates/tervin-app/src/lib.rs:1348–1350`

**New for the pane and Task store. The underlying error-handling pattern existed elsewhere.**

If registration of the extension listener fails, `api.on` logs the error and resolves with a no-op unsubscribe function. `watch` consequently performs its initial read successfully. The person subsequently stops the program or withdraws its ask. No event reaches that window, and it keeps displaying the badge.

The host also records a list as sent even when `emit` reports failure.

**Expected:** A failed feed should invalidate its display or recover by resubscribing and reading again. The host should distinguish successful publication from a failed attempt where possible.

### P2 — A contributed Task row is clickable through its parent

`ui/src/components/Contributed.tsx:92–131`  
`ui/src/design/tervin/Board.tsx:112–116, 316, 410–425`

**Introduced by this change.**

Give a Task with a locally held Thread a contributed row. Click its text. The click bubbles to the card's `article`, which calls `card.openThread()`. A pointer drag beginning on that row can also move a movable card.

Spec 041 says rows do nothing when pressed. The new component and documentation repeat that claim.

**Expected:** Exclude the contributed region from the card's click and drag handlers. Currently the tests only establish that the contribution contains no interactive descendants.

### P2 — One unreadable Task prevents contributions to every healthy Task

`crates/tervin-app/src/sidecar.rs:2104–2119, 2145`  
`crates/tervin-work/src/store.rs:2573–2583`

**New regression for badges. The finding lookup already had this limitation.**

Suppose a project contains a healthy Task A and a Task B with an isolation value written by a newer build. Board deliberately draws A using `tasks_naming_unreadable` in `work.rs:7008–7019`.

A sidecar now submits a badge targeting A's valid ID. `task_named` calls `tasks`, which fails the entire result because of B. `place` discards the error and reports that A does not exist.

Previously the badge lookup used `task_row` and read A directly.

**Expected:** A healthy card remains addressable independently of unrelated unreadable cards. Use the direct lookup for IDs and a scoped, tolerant lookup for keys. Distinguish database failure from an absent target.

### P3 — An unchanged Task can render again on the first unrelated event

`ui/src/lib/contributions.ts:45–46`  
`crates/tervin-app/src/sidecar.rs:1764–1772, 2373`

**Introduced by this change.**

The initial command serializes `Row` in Rust field order. The event goes through `serde_json::Value`, whose object keys are sorted in this repository's dependency configuration.

A Task row read initially therefore has a different property order from the identical row in the first event caused by another target. `JSON.stringify` reports a difference, and the Task receives another array reference.

**Expected:** Compare the actual fields or normalize rows before comparing them. The current profiler test uses objects constructed in identical JavaScript property order.

### P3 — The word rule also changes Settings-only badges

`crates/tervin-app/src/sidecar.rs:2037–2052`  
`specs/extensions-956/plan.md:14, 54–59`  
`SECURITY.md:1127–1131`

**Introduced by this change.**

A project sidecar contributing `"waiting"` to a valid Thread or background-work ID is now refused. These badges remain in Settings, and the plan explicitly exempts what stays there.

The plan also lists a Thread badge under “either”, although an extension can target only panes.

**Expected:** Resolve the target category before applying the word rule, or explicitly document the broader restriction and the correct owner.

### P3 — Invisible characters are exposed in the badge but concealed in its tooltip

`ui/src/components/Contributed.tsx:27–30, 55–59, 69–73, 100`

**Introduced by this change.**

The existing test input `app\u200broved` is accepted. `Runs` exposes the zero-width character in the visible badge, but `sentence()` sends the raw string to the native tooltip and screen-reader text. The tooltip can consequently read “approved”.

**Expected:** Apply equivalent visible-character formatting to the alternative representations. This is separate from the documented limitations of the lexical word rule.

## Locking, attribution and audit

I found **no concrete lock-order deadlock** in the reviewed contribution, removal, replacement, stop and withdrawal paths.

- `forget_pane` releases the pane write lock before acquiring session locks.
- The second target check occurs under the session lock used by `target_gone`. For an ordinary deletion through the reviewed command, either the check refuses the contribution or cleanup subsequently removes it.
- Contribution, exit, replacement and ask withdrawal release their session or retirement guards before publishing.
- Replacement publishes from the current table. A retiring run's eventual publication cannot directly restore its old group.

The extension boundary also looks correct for the requested operations. `place` returns from the `Owner::Person` branch before any Task lookup. A targeted row is refused, and a badge consults only pane IDs. Existing and missing Tasks receive the same refusal structure. The extension's `list-panes` response contains only ID and folder.

The existing permission recheck, paired audit records, and rollback on a failed commit remain in place. I found no new route that exposes a Task or accepts a contribution after its final permission check fails.

The new store's `live` guard correctly rejects late results from an unsubscribed generation. Its first-read protection works when events arrive in publication order and the subscription succeeds. The P1 findings explain where those assumptions fail.

## Test review

All of the following are static assessments of the new tests.

| Test location | What it proves and what it misses |
|---|---|
| `sidecar.rs:2627` | Covers the listed prohibited and accepted badge words and all three targeted row fields. The fake resolver cannot establish actual target eligibility. |
| `extension_programs.rs:529` | Exercises real socket contributions, sequential duplicate suppression, pane removal, ask withdrawal, Stop and Remove. It captures the host callback. It does not establish window delivery, changed-file cleanup, replacement races or publication ordering. |
| `extension_programs.rs:581` | Good comparison of missing, existing-ID and existing-key refusals. It checks denied audit decisions for prohibited badge words, but does not check the audit pairs for the Task refusals or establish a fresh pair for every denial. |
| `sidecars.rs:1482` | Establishes key normalization and removal by `target_gone`. It never deletes the Task. Removing the call from `task_delete` would leave this test green. |
| `contributed.dom.test.tsx:64` | Covers an initial read, successive events and removal. It does not assert which of the two rendered panes contains the badge, or interleave a pending read with an event. |
| `contributed.dom.test.tsx:80` | Proves ordering, the visible limit, overflow count, tooltip content and hidden text for ordinary strings. |
| `contributed.dom.test.tsx:94` | Establishes the warning glyphs and checks selected class names. It does not establish computed colours or the warning word on the Task. |
| `contributed.dom.test.tsx:105` | Proves the visible code-point marker exists. It misses the tooltip and accessible text. |
| `contributed.dom.test.tsx:111` | Good isolation test for repeated pane events with consistently constructed objects. It misses the command-to-event serialization difference and Task isolation. |
| `contributed.dom.test.tsx:133` | Proves row filtering, the three-row limit, count and removal. It cannot establish inertness inside the real Board card. |
| `board.dom.test.tsx:101` | Establishes placement on the correct real card for an initial badge. |
| `terminal.renders.dom.test.tsx:54` | Establishes that the extension event reaches the real header without rendering a `TerminalPane`. It does not check another pane or actual IPC delivery. |

The most valuable additional tests would force the two P1 interleavings, drive a real Task deletion, exercise a pane restart, and delay initial reads across unsubscription and resubscription.

## Verdict

**Request changes.** The ownership separation and ordinary removal locking are sound, but duplicate suppression cannot currently guarantee that a window converges on the host's state. I would resolve the two P1 findings before merging, then address the cleanup and interaction defects.

The review was entirely static. Runtime behaviour, including the identified Wry delivery interleaving, was not exercised.