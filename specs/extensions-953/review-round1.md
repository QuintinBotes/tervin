# Review of the built diff, one round

By Codex (`gpt-6.3-astra`, read-only), a design and correctness review of the working tree against `extensions-next`
on 2026-12-27. What was done with each finding is first; the verdict follows as it was given. There was no second
round, so the fixes below were not reviewed.

| Finding | What was done |
|---|---|
| 1, P1 a switch restores an answer another Tervin took back | Fixed. The answer is given anew only over the record that was read (`renew_consent`, `kv_swap`), and a first install forgets an off left behind. `one_switched_off_adds_nothing_through_an_update_until_the_person_switches_it_on` holds the second; no test makes two processes meet. |
| 2, P1 a call answered while the extension is off | Fixed. Every call asks the switch. `an_ask_that_is_switched_off_is_refused_at_the_next_call_and_what_it_showed_is_gone`. |
| 3, P2 a stale revocation button enables other files | Fixed. What the row showed has to be what stands. `what_is_revoked_is_off_until_the_person_turns_it_on_and_nothing_else_does`. |
| 4, P2 the sheet's Off is the window's and not the host's | Fixed. The host says it on the sheet, and a switch after that refuses the install. Same test as 1. |
| 5, P2 "is on" of one that is still not used | Fixed. `switching_one_on_that_is_still_not_used_says_why_and_off_does_not_wait_for_a_slow_address`. |
| 6, P2 going back while off loses the version replaced | Fixed. A copy that is only switched off is compared with and kept. Same test as 1. |
| 7, P2 a held start in another Tervin stays on its sheet | Not changed. A held start behaved so before, for a revocation and a new install; approving it starts nothing. SECURITY.md says so. |
| 8, P2 Off is ignored while something else runs | Fixed. The switch waits for nothing, and any other press says that it was not taken. Same test as 5. |
| 9, P2 "within two seconds" | Fixed in the words. |
| P3 the revision field, "command is the same", the catalogue sentence, the plan, the changelog, two catalogues with one entry | Fixed. |
| P3 after an install the keyboard is on Installed and not on the button | Not changed. What was installed is there. |
| P3 an open page does not see another Tervin's switch | Not changed. The page is read again when it is opened. |
| P3 tests | The race with the reaping is gone. Focus is set and not tabbed to, because jsdom has no Tab. |

# Review of #953

**NO-GO.** The new switch reaches the main installed-copy readers, but there are correctness gaps around concurrent Tervins, the lifetime of a program's access, and what the page promises before an install.

I reviewed `git diff HEAD`, the plan, the spec, the repository instructions and the surrounding implementations. This was a static, read-only review. I changed nothing and ran no tests. The sequences below are derived from the code.

## P1 — Blocking

### 1. Switching can restore consent that another Tervin removed

**Introduced.** `crates/tervin-app/src/extensions.rs:291–299`, `extension_catalogue.rs:726–744`, `extension_program.rs:63`.

`CHANGING` is a process-local mutex. Reading the consented digest, rewriting consent and changing the off record are separate database operations. `record_consent_at` unconditionally replaces the stored answer.

**Sequence**

1. Install extension X with digest D1.
2. Tervin A begins switching X off and reads D1 at line 296.
3. Before A records consent, Tervin B removes X, including its consent and off record.
4. A resumes and writes consent for D1 and the off record.

**Expected:** Remove leaves no ownership or switch record. A's operation fails because the installation it read no longer exists.

**Actual:** X is absent from disk, but its consent and off records have been recreated. A subsequent installation inherits Off. More seriously, a folder subsequently placed under X's name passes `ours()` and becomes eligible for replacement or deletion. The same race against an update can overwrite consent for D2 with D1.

The switch needs a database-level conditional transition against the exact consent it read. The catalogue's existing `kv_swap` protects the revocation record alone.

### 2. A switched-off program can still make successful calls

**Introduced for the extension switch.** `crates/tervin-app/src/extension_program.rs:605–608,899–905,934–952`, `sidecar.rs:1640–1654`. Also contradicts `SECURITY.md:1253–1258`.

The check made on every call reads the individual withdrawn asks. It does not read the new extension-wide switch or check whether the running program still owns the current consent.

**Sequence**

1. Start X in Tervin A with its `read pane.cwd` ask enabled.
2. Immediately after A's periodic check, switch X off in Tervin B.
3. After B reports success, have the still-running program make its next permitted call in A.

**Expected:** Tervin refuses the call because X is off.

**Actual:** The call can succeed, including reading pane directories or publishing contributions. A has yet to discover the switch, and the per-call check sees that the individual ask remains enabled. The token can remain usable during termination as well.

The extension-wide switch and the running program's consent identity should participate in the final check before a call acts. Otherwise the security documentation must explicitly concede that window of continued access.

## P2 — Correctness and consent

### 3. A stale revocation button can enable a different installation

**Introduced.** `crates/tervin-app/src/extension_catalogue.rs:726–732`, `ui/src/surfaces/settings/extensions.tsx:324–328,374–382`.

The new fast path for a personally switched-off extension ignores `shown` altogether.

**Sequence**

1. Switch X version 1 off. A catalogue subsequently revokes version 1.
2. Tervin A displays the revocation and its **Turn on again** button.
3. In B, install unrevoked version 2 over X. It correctly remains personally off.
4. In A, press the old revocation button for version 1.

**Expected:** The stale action is refused. The revocation displayed in A belongs to a different installation.

**Actual:** The host finds version 2's consent, sees the personal off record and no current revocation, then deletes the off record. Version 2 becomes active.

No unseen digest was granted consent here. The problem is that an answer about one installation enables another. Bind the action to the installation displayed, and reject a stale revocation acknowledgement.

### 4. The install sheet can promise Off and install an active extension

**Introduced.** `ui/src/surfaces/settings/extensions.tsx:141,427–434`, `crates/tervin-app/src/extensions.rs:75–96,369,493–525`.

The sheet gets its off state from the window's cached rows. The host's inspection result does not carry that state.

**Sequence**

1. Open Settings in A with a data-only extension X switched off.
2. Switch X on in B.
3. Without refreshing A, pick a replacement folder for X in A.
4. Read the sheet and install it.

**Expected:** The sheet describes the current switch state or refuses a stale comparison.

**Actual:** The sheet says “You switched X off. It stays off until you switch it on.” The host inspected X after B enabled it, so the replacement token is current and the installation succeeds with X active.

There is also a single-window omission. A personally disabled copy that subsequently changes or is revoked has `row.off === false`, because that field represents the sole displayed problem. Reinstalling it preserves Off without the promised explanation.

The sheet needs the actual personal switch state from the host, bound to the installation being compared.

### 5. Switching on reports success even when the copy remains unusable

**Introduced.** `ui/src/surfaces/settings/extensions.tsx:324–328`, `ui/src/lib/strings.ts:630–631`, `crates/tervin-app/src/extensions.rs:1174–1179`.

**Sequence**

1. Switch X off and leave its Settings row open.
2. Change a file in the installed copy.
3. Press its switch to turn it on.

**Expected:** The page says the files changed and X remains unused.

**Actual:** The host correctly preserves the original digest and returns a changed, unusable row. The UI nevertheless announces “X is on. Nothing was started.”

The new Rust test explicitly establishes the underlying state that produces this contradiction. Compute the announcement from the returned row, including its problem, instead of the requested direction.

### 6. Going back while off silently discards the version being replaced

**Introduced for personally disabled copies.** `crates/tervin-app/src/extensions.rs:675–703,762–765`, `ui/src/surfaces/settings/extension-update.tsx:175–181,205–225`, `SECURITY.md:1211–1213`.

**Sequence**

1. Install version 1 and update to version 2.
2. Switch X off.
3. Press **Go back to 1**.

**Expected:** Version 1 is installed, X remains off, and version 2 becomes the previous version, as the documented exchange promises.

**Actual:** Version 1 is installed and remains off, but version 2 disappears. `copy()` returns a problem for a personally disabled copy, so `was` is `None`. The previous record is also discarded because its digest is the one being installed.

The same distinction prevents retaining an agreed-to, personally disabled copy on replacement and loses its previously known GitHub repository number when a subsequent lookup fails.

The installer needs to distinguish an intact consented copy from one eligible to contribute features. Those are now different questions.

### 7. A held start in another Tervin survives as a pending approval

**Introduced for the new switch, using pre-existing hold behaviour.** `crates/tervin-app/src/sidecar.rs:1012–1021,1143–1169,1178–1186`, `extension_program.rs:427–430`.

**Sequence**

1. Press Start in A under a rule requiring approval.
2. Switch X off and on in B without answering the request.
3. Return to A and attempt a fresh Start.

**Expected:** The obsolete approval is withdrawn, and a fresh Start can ask for its own decision.

**Actual:** A's waiting loop checks its local stop flag and deadline only. The obsolete approval can remain pending for ten minutes. The row still reports that it is waiting, and another Start returns the existing hold.

The later `still()` check should prevent the old approval from actually spawning the program once consent has changed. That part is sound. The outstanding request and the blocked fresh start are the remaining defect.

### 8. The switch can silently ignore an Off press

**Introduced for the switch, using the existing request guard.** `ui/src/surfaces/settings/extensions.tsx:238–244,324–328,367–373`.

**Sequence**

1. Have X running.
2. Begin a slow Git fetch or catalogue read on the Extensions page.
3. While it is pending, press X's enabled switch to turn it off.

**Expected:** Off is processed, or the control visibly communicates that the action is temporarily unavailable.

**Actual:** `doing()` returns immediately because `busy.current` is true. No switch command is issued, no refusal is announced and X continues running.

The off operation deserves independent handling, particularly because another operation can involve network delays.

### 9. The two-second stop guarantee is false

**Introduced documentation and UI claim.** `SECURITY.md:1187–1189`, `ui/src/lib/strings.ts:630`, `crates/tervin-app/src/sidecar.rs:79–83,1638–1651`.

**Sequence**

1. Run a program in A that takes time to terminate after receiving its termination signal.
2. Switch it off in B immediately after A's periodic check.
3. Observe the program two seconds later.

**Expected:** Under the new security documentation, the program has stopped.

**Actual:** A checks approximately every two seconds, then allows a further three seconds before forcibly terminating the group. Scheduling and the cost of the check add further delay. B can announce that the program is stopped before A has even discovered the change.

The existing revocation paragraph makes the more defensible claim that another Tervin **looks** every two seconds. Use that distinction here too.

## P3 — Page, behaviour and test coverage

| Finding | Location | Origin |
|---|---|---|
| **The Git revision field loses its default.** Open the page with a Git extension already off, then enable it. `UpdateRow` initialized its revision to `""` while `origin` was suppressed, and its key remains the same. Check now sends an empty revision, which the host refuses, even for an installation from `main`. | `extension-update.tsx:175–181,199`, `extensions.tsx:407–410`, `extension_git.rs:193–196` | Introduced |
| **Confirming an install loses the opening control.** The second `doing()` invocation overwrites `pressed.current` with the sheet's Install button. Closing the sheet removes that button and sends focus to Installed even when the original folder or Git button remains available. | `extensions.tsx:226–243,286–292` | Introduced |
| **The catalogue confirmation does not follow the planned sheet behaviour.** Its surrounding page remains interactive, and Cancel restores focus to Installed because the original catalogue button was unmounted. The new test explicitly expects this deviation from the plan. | `extension-catalogues.tsx:148–156,243–254`, `settings.extensions.dom.test.tsx:732–739`, `plan.md:15–16` | Existing layout, newly implemented focus behaviour |
| **An open page can show On after another Tervin switched it off.** Program polling compares only ID and digest. A previously started program can retain both while its unmet conditions change. Data-only extensions receive no polling at all. The switch and installed list can remain stale. | `extension-program.tsx:188–216`, `extensions.tsx:367–373` | Introduced switch inconsistency, existing refresh limitation |
| **An unreadable catalogue record can be called absent.** `all()` logs and drops undecodable records. If the sole catalogue is unreadable, the new successful-empty state says “You have added no catalogue.” | `extension_catalogue.rs:355–367`, `extension-catalogues.tsx:152–156`, `strings.ts:762` | Introduced claim, existing omission |
| **“What it runs is the same” can be false.** Replacing the executable's contents while keeping its command and asks unchanged produces that sentence alongside a changed executable. The comparison establishes that the command line is unchanged. | `extension-update.tsx:149`, `strings.ts:667`, `extension_update.rs:176–200` | Pre-existing |
| **The installed page exposes no per-file hashes.** The host supplies them, and the install sheet draws them. Installed rows show counts alone. This falls short if the plan's “on the sheet and on the page” is intended to mean visible in both places. | `extensions.tsx:154–169,331–365`, `plan.md:24` | Introduced plan discrepancy |
| **The changelog overstates switch availability.** Changed, unreadable and revoked installations do not all have switches. A revoked row has a separate acknowledgement button. | `CHANGELOG.md:19`, `extensions.tsx:367–384` | Introduced |

UI filenames in this table are under `ui/src/surfaces/settings/`, except `strings.ts` under `ui/src/lib/`. Rust filenames are under `crates/tervin-app/src/`.

## Do the tests hold their claims?

The new tests contain useful checks, particularly the known SHA-256 vector, the real program PID, and the changed-copy case. Several claims need stronger evidence.

| Severity | Test | Assessment |
|---|---|---|
| P3 | `crates/tervin-app/src/extensions.rs:1152–1188` | **Introduced.** The update case uses `bench.install()` over a disabled copy. It establishes persistence across replacement, but never exercises `go_back`, the previous-version exchange, or a fresh `plan()` and `still_offers()` refusal. |
| P3 | `crates/tervin-app/tests/extension_programs.rs:1737–1764` | **Introduced.** Two `AppState`s share the process-wide mutex. This exercises eventual detection of changed consent, but cannot establish cross-process serialization. The fixture also changes polling to 100 ms at line 212. It provides no evidence for the production two-second guarantee. |
| P3 | `crates/tervin-app/tests/extension_programs.rs:1745`, `src/sidecar.rs:1662–1664` | **Introduced assertion against existing behaviour.** `stop_and_wait` observes the group becoming zero before `child.wait()` reaps the leader. The immediate `kill(pid, 0)` assertion can race reaping. |
| P3 | `ui/src/surfaces/settings/settings.extensions.dom.test.tsx:714–739` | **Introduced.** Focus is checked after cancellation and removal. Successful installation, failed installation and update confirmation are absent. The catalogue assertion encodes the wrong return destination. |
| P3 | `ui/src/surfaces/settings/settings.extensions.dom.test.tsx:743–794` | **Introduced test, pre-existing naming collision.** Calling `.focus()` and checking `tabIndex` does not exercise Tab traversal or keyboard activation. The single-catalogue fixture also misses two catalogues listing the same ID and version, which produces identical Install names at `extension-catalogues.tsx:225`. |
| P3 | `ui/src/surfaces/settings/settings.extensions.dom.test.tsx:796–813` | **Introduced.** The wording scan is useful for the selected strings and fixtures. It does not establish its universal claim about every sentence drawn by the page, including host-generated states. |

## What holds

- **Palettes, workflows, fresh plans and saved commands** all reach the new off check through `copy()` and `installed()`. The existing workflow Run and saved-command rendering paths also revalidate with the host.
- **Fresh program starts** are refused through `listing()` and `ready()`. The final pre-spawn check also reads the current consent.
- **A changed copy does not acquire consent merely by switching on.** Both switch directions reuse the recorded digest. I found no ordinary sequential path that grants consent to changed bytes.
- **An active catalogue revocation still requires the matching displayed revocation vector.** I found no path that clears a current, unacknowledged revocation with an empty vector. Finding 3 concerns a stale acknowledgement enabling a different installation.
- **Sequential replacement and removal** preserve and forget the personal off record respectively. The previous-version loss and concurrent transitions remain exceptions.
- **IPC registration and reserved-setting protection** are consistent across `commands.rs`, `lib.rs` and `api.ts`. The per-file SHA-256 calculation is also consistent with the update comparison.

`docs/ARCHITECTURE.md:2902–2906` correctly identifies the two principal readers and the renewed consent. Its statement about ending old starts needs the pending-approval qualification. `SECURITY.md` needs the timing, per-call and version-retention corrections above. The changelog's per-file hash claim is accurate.

**NO-GO.** Resolve the cross-process consent race and running-program access first, then bind the sheet and switch actions to the state the person actually saw. The page should report the resulting host state, and the tests should cover those transitions before this IPC change lands.