# Review of the built diff, one round

By Codex (`gpt-6.3-astra`, read-only), a design and correctness review of the working tree against `extensions-955`
on 2026-12-27. What was done with each finding is first; the verdict follows as it was given. There was no second
round, so the fixes below were not reviewed. Tests named without a file are in `extensions.rs`.

| Finding | What was done |
|---|---|
| 1, P1 a folder Tervin did not make is deleted | Fixed. Only the folder a record names is used or deleted, under a name made for it. `a_folder_with_a_kept_versions_name_and_no_record_is_never_deleted`. |
| 2, P2 a stale row reads another source | Fixed. The press sends when its row was installed, and another install is refused before anything connects. `a_sheet_or_a_row_from_before_it_was_installed_again_does_nothing`. |
| 3, P2 the same bytes installed again | Fixed. A sheet names the digest and when it was agreed to. Same test. A switch changed in another window after the sheet was drawn keeps that later choice. |
| 4, P2 "nothing changed" with an unknown publisher | Fixed. It says no file differs, and that the publisher is not known. `leaving_an_update_installs_nothing_and_one_with_no_difference_asks_nothing`. |
| 5, P2 no way back where only the publisher changed | Fixed in the words: the files are the same, so the sheet says nothing is kept. `another_publisher_is_said_first_with_the_whole_sheet_before_what_differs`. |
| 6, P2 a program that writes as it stops | Fixed. The kept version is written from the bytes that were read, before the stop. `the_version_kept_is_the_one_agreed_to_whatever_its_program_wrote_as_it_stopped`. |
| 7, P2 a failure loses the way back without a word | Fixed. If it cannot be kept, the update is refused and nothing has changed. Its record is written and put back with the other two. A failed rename has a test; a full disk and a failed database do not. |
| 8, P2 Tervin killed in the middle of a replacement | Not changed. It was there before: the old copy is then asked about again or, between two renames, is not listed. |
| 9, P2 a Remove cut short gives a later install an old version | Fixed. A first install has no version before it. `a_first_install_inherits_no_version_from_one_whose_removal_stopped_halfway`. |
| 10, P2 a rename that fails leaves the program stopped | Not changed. It was there before, and starting it again would not be a press. The plan's sentence is corrected. |
| 11, P3 stale rows after a refusal | Fixed. The rows are read again. |
| 12, P3 "a program" for data alone | Fixed. |
| 13, P3 a tab that became spaces | Fixed. A tab is named. |
| 14, P3 a line of a quarter of a million tabs | Fixed with a bound on named characters. `past_a_bound_a_file_is_named_and_said_not_to_be_shown_and_the_manifest_is_first` in `extension_update.rs`. |
| 15, P3 a longer path, a number past 2^53 | Fixed. Both are not known. |
| 16, P3 tests | The first three are corrected. For the fourth, see 7 and 8. |

One defect was found by the change's own test before the review: the shared diff parser leaves out a line's `\r`, so a
changed line ending was drawn as the same line twice. It is put back from the raw hunk.

**Verdict: request changes.** I found one P1, nine P2s and six P3s. The main problems are ownership of the previous copy, recovery after interruption, and whether the decision the person made still describes the installation that follows.

I reviewed `git diff HEAD`, all three untracked files, the plan, requirements, relevant architecture and security documentation, and the supporting implementations. This was a static review. I made no changes and ran no test suites.

### P1

#### 1. Removing or updating can delete a folder Tervin never installed

**Introduced.** [extensions.rs:163–179](crates/tervin-app/src/extensions.rs#L163), [extensions.rs:758](crates/tervin-app/src/extensions.rs#L758)

- **Input:** Install `example-dev.x` once. There is no previous-version record. An independently created `extensions/.previous-example-dev.x/` contains `notes.txt`. Press Remove, or take an update with different bytes.
- **Expected:** Preserve the unrelated folder. The ownership rule in ARCHITECTURE.md applies to anything Tervin proposes to delete.
- **Actual:** `drop_previous` deletes the database key and recursively deletes the path regardless of whether a record ever existed. Both operations reach it.

This is irreversible data loss. The existing ownership test at [extensions.rs:1280](crates/tervin-app/src/extensions.rs#L1280) exercises only the active installation path.

### P2

#### 2. A stale row can connect to a different source from the one displayed

**Introduced.** [extensions.tsx:213–218](ui/src/surfaces/settings/extensions.tsx#L213), [commands.rs:3623–3634](crates/tervin-app/src/commands.rs#L3623), [extensions.rs:392–402](crates/tervin-app/src/extensions.rs#L392)

- **Sequence:** Window A shows an extension installed from a local folder. Window B reinstalls that ID from a Git address. In A, press Check for an update.
- **Expected:** Refuse the stale row and refresh it before contacting a different source.
- **Actual:** The request carries only the ID and revision. `source_of` finds the newer Git origin and connects, although A showed a folder. With two different Git origins, A can also send the revision entered for the first repository to the second.

This matters to the outbound consent rule. The press should identify the source the person saw.

#### 3. A matching installed digest does not establish that the sheet's other claims still hold

**Introduced.** [extensions.rs:422–441](crates/tervin-app/src/extensions.rs#L422), [extensions.rs:573–615](crates/tervin-app/src/extensions.rs#L573), [extension_update.rs:179–186](crates/tervin-app/src/extension_update.rs#L179)

- **Sequence:** An extension once requested `read pane.cwd`, which was switched off. Its current version no longer requests it. Window A checks an update that requests it again and says it stays off. Window B removes the extension and reinstalls the exact current version. A takes its update.
- **Expected:** Reject the obsolete decision or preserve the withdrawal promised by the sheet.
- **Actual:** Remove clears the withdrawal record at [extension_program.rs:330–333](crates/tervin-app/src/extension_program.rs#L330). The reinstalled files have the same digest, so A's update succeeds with the ask enabled.

The same issue applies to publisher comparisons when another installation changes the origin without changing the bytes. `replaces` needs to identify the relevant installation and consent state as well as its content.

#### 4. An unknown publisher becomes “nothing changed”

**Introduced.** [extension-update.tsx:29–31](ui/src/surfaces/settings/extension-update.tsx#L29), [extensions.tsx:218–225](ui/src/surfaces/settings/extensions.tsx#L218), [strings.ts:635](ui/src/lib/strings.ts#L635)

- **Input:** Install from GitHub with repository ID 7. Check again with identical files and a `429` response from the repository API.
- **Expected:** Say that the files match and whether the publisher is the same is not known.
- **Actual:** Rust correctly returns `NotKnown`. `differs` returns false, suppressing `PublisherLine`, and the page says “nothing changed.”

The new DOM test at [settings.extensions.dom.test.tsx:472–477](ui/src/surfaces/settings/settings.extensions.dom.test.tsx#L472) explicitly expects this misleading result.

#### 5. A publisher-only update promises a way back that does not exist

**Introduced.** [extensions.rs:665–672](crates/tervin-app/src/extensions.rs#L665), [strings.ts:639–640](ui/src/lib/strings.ts#L639)

- **Input:** First installation from GitHub repository 7. The same address subsequently identifies repository 8 with byte-identical files. Take the update.
- **Expected:** Preserve the previous installation's provenance for Go back, or explain that this operation changes provenance without creating a rollback.
- **Actual:** The sheet correctly warns about the new publisher and promises to keep the current version. The installer records repository 8, skips `keep_previous` because the digest matches, and deletes the displaced directory. There is no Go back. If an older previous version already existed, that version remains instead.

This is an ordinary successful operation, independent of any I/O failure.

#### 6. The saved previous copy can change during program shutdown

**Introduced.** [extensions.rs:603–610](crates/tervin-app/src/extensions.rs#L603), [extensions.rs:639–649](crates/tervin-app/src/extensions.rs#L639), [extensions.rs:665–668](crates/tervin-app/src/extensions.rs#L665)

- **Input:** The installed program writes a final state file beside its executable when it receives SIGTERM. Take an update.
- **Expected:** Keep the agreed version intact, or report that the old copy changed and cannot be retained.
- **Actual:** `was` captures the digest before `stop`. Shutdown changes the directory, and `keep_previous` moves that changed directory under the earlier digest. The page offers Go back, which then rejects it.

The digest check in `go_back` correctly prevents use of the changed copy. The earlier preservation guarantee in SECURITY.md is still false.

#### 7. A failed previous-version operation silently loses rollback

**Introduced.** [extensions.rs:163–177](crates/tervin-app/src/extensions.rs#L163), [extensions.rs:665–684](crates/tervin-app/src/extensions.rs#L665)

- **Input:** Install A, then B. Make the retained A directory non-writable so its contents cannot be removed by the ordinary user. Take C.
- **Expected:** Preserve a recoverable previous version and report any failure to keep B.
- **Actual:** `drop_previous` deletes A's record before deletion fails. `install_read` logs a warning, deletes the displaced B directory and returns success. C is installed with neither version available through Go back.

A database failure writing the new previous record after the rename likewise leaves an unrecorded directory. The caller cannot distinguish these outcomes from a fully successful update.

#### 8. An interruption can leave consent, origin and the active directory describing different installations

**Pre-existing, still present in the rewritten replacement path.** [extensions.rs:639–659](crates/tervin-app/src/extensions.rs#L639), [extensions.rs:717–728](crates/tervin-app/src/extensions.rs#L717)

- **Sequence:** Replace A with B. Terminate Tervin after writing B's consent and origin but before `place`, or between the two renames in `place`.
- **Expected:** Reopening finds a consistent A or B, or recovers the interrupted operation.
- **Actual:** In the first case A is still present but loses its valid consent and provenance. In the second, neither version has the active name. Both staging names are invisible to `ids`.

The new `inspect_err` improves ordinary error handling, but cannot run after termination. It also ignores failures reading and restoring the original records. An interrupted update needs a recoverable record of the transition.

#### 9. An interrupted Remove can bring an old rollback back after a fresh installation

**Introduced for previous versions.** [extensions.rs:745–760](crates/tervin-app/src/extensions.rs#L745), [extensions.rs:665–672](crates/tervin-app/src/extensions.rs#L665)

- **Sequence:** B is installed with A kept. Press Remove. Terminate after withdrawing consent and deleting the origin, before `drop_previous`. Restart and install C under the same ID.
- **Expected:** A fresh installation has no previous version inherited from the removed installation.
- **Actual:** A's directory and record survive. Remove cannot be retried because the active ID disappeared. Installing C leaves A alone when its digest differs from C's, and the new row offers Go back to A.

The existing rename-first removal already had an interruption problem with orphaned files. The reusable previous record adds a new consequence.

#### 10. A refused replacement can stop the running program

**Pre-existing, contrary to the new plan's explicit guarantee.** [extensions.rs:639–649](crates/tervin-app/src/extensions.rs#L639), [extension_program.rs:310–321](crates/tervin-app/src/extension_program.rs#L310)

- **Input:** Repeat the non-writable destination case already constructed at [extensions.rs:1082–1100](crates/tervin-app/src/extensions.rs#L1082), with a real running extension.
- **Expected:** Under the plan, a refused installation leaves the existing program running.
- **Actual:** `stop` succeeds before consent writes, origin writes and placement. A subsequent rename failure restores the records in the ordinary case but leaves the program stopped. Its recorded reason says it was installed again.

The test `an_install_that_is_refused_stops_nothing` at [extension_programs.rs:892–900](crates/tervin-app/tests/extension_programs.rs#L892) covers only a refusal before `stop`. The replacement failure test supplies a no-op stop callback. Neither proves the broader claim.

### P3

#### 11. The page can retain obsolete rows after a failed press

**Introduced for Check and Go back, pre-existing for other operations.** [extensions.tsx:166–177](ui/src/surfaces/settings/extensions.tsx#L166), [extensions.tsx:205–238](ui/src/surfaces/settings/extensions.tsx#L205)

- **Sequence:** Two windows show data-only B with previous A. In one, go back to A. In the other, press Go back to A.
- **Expected:** Show the refusal and refresh the currently installed version and rollback target.
- **Actual:** The error handler updates only `said`. The second window continues to offer the obsolete version. Data-only rows have no program poll to correct them.

Successful mutations also briefly reuse the previous program rows until the independent program read completes. Its subsequent refresh can clear the success message.

#### 12. The update copy describes a program even for data-only extensions

**Introduced.** [strings.ts:639–640](ui/src/lib/strings.ts#L639), [strings.ts:654](ui/src/lib/strings.ts#L654), [extension-update.tsx:132](ui/src/surfaces/settings/extension-update.tsx#L132)

- **Input:** Update a palette-only extension.
- **Expected:** Explain that the installed palette stays in use.
- **Actual:** The sheet says a program keeps running, that the button stops it, and that its command is the same. Neither version has a program. A stopped program also receives the running-program language.

#### 13. A tab-only difference can be visually indistinguishable

**Introduced.** [DiffView.tsx:44–55](ui/src/design/tervin/DiffView.tsx#L44)

- **Input:** Replace the leading tab of a Makefile recipe with eight spaces.
- **Expected:** Make the difference identifiable, consistent with the plan's promise about invisible characters.
- **Actual:** `Outsiders` explicitly takes tabs out of `Runs` and renders them as whitespace. With the corresponding tab width, the removed and added lines look identical.

The new DOM test at [settings.extensions.dom.test.tsx:454–455](ui/src/surfaces/settings/settings.extensions.dom.test.tsx#L454) deliberately preserves the tab, so it enforces this exception.

#### 14. The rendering bound does not bound the amount of UI work

**Introduced.** [extension_update.rs:262–268](crates/tervin-app/src/extension_update.rs#L262), [DiffView.tsx:48–52](ui/src/design/tervin/DiffView.tsx#L48)

- **Input:** Add a 250 KiB text file consisting of one line of tabs.
- **Expected:** A practicable bound on the amount of work required to display the comparison.
- **Actual:** This fits the byte budget and costs one content line, but creates about 256,000 fragments and `Runs` components. The line count also excludes rendered hunk headers.

The byte accounting itself is sound. The rationale that a line costs five elements does not hold for the new renderer. I did not measure rendering performance.

#### 15. The repository ID parser accepts paths outside its stated shape and the IPC type loses large IDs

**Introduced.** [extension_git.rs:266–279](crates/tervin-app/src/extension_git.rs#L266), [api.ts:4951](ui/src/lib/api.ts#L4951), [extension_git.rs:94–99](crates/tervin-app/src/extension_git.rs#L94)

- **Inputs:** `https://github.com/dev/ext//extra` passed to `repository_of`, or an API response containing `{"id":9007199254740993}`.
- **Expected:** Accept only the documented owner/name shape, and preserve a recognized ID exactly.
- **Actual:** The path check examines only the third segment and accepts an empty one despite further segments. In the second case Rust accepts the `u64`, JavaScript rounds it, and the returned origin fails the held-origin equality check.

The path issue requires a successful Git fetch to reach the production API call. The numeric issue is a wire-format limitation, not a claim that GitHub currently assigns IDs of that magnitude.

#### 16. Several tests establish narrower claims than their names or comments suggest

**Introduced or extended in this change.**

| Location | Concrete gap |
|---|---|
| [extension_git.rs:1643–1651](crates/tervin-app/src/extension_git.rs#L1643) | The no-connection assertion counts Git requests only. A second repository API request during acceptance would escape this assertion. The second installation refusal could also come from the stale `replaces` digest rather than consumption of the held files. |
| [extension_git.rs:1720–1727](crates/tervin-app/src/extension_git.rs#L1720) | A 300 ms deadline is tested against ten seconds. An implementation taking nine seconds would pass. |
| [settings.extensions.dom.test.tsx:485–491](ui/src/surfaces/settings/settings.extensions.dom.test.tsx#L485) | The identical-files fixture still has a changed version, command and asks. The ordering assertion for `tail -f` can also pass when that text is absent because `indexOf` returns `-1`. |
| [extensions.rs:1064–1109](crates/tervin-app/src/extensions.rs#L1064) | The failure test proves ordinary record restoration for a rename refusal. It exercises neither interrupted placement nor failure to retain the previous version. |

### Other areas reviewed

- **Git comparison:** I found no concrete file-to-hunk mapping error. Numbered temporary names, lookup by the numeric basename, and the separate `places` vector account for Git's ordering and skipped files. The Git invocation disables renames, external diffs and text conversion. The CR restoration is consistent with the existing parser.
- **File coverage:** The path union, content and executable-bit comparison, binary hashes and fallback when Git fails are sound on inspection. The combined 1 MiB comparison budget is enforced.
- **Installation:** The ordinary Git path uses the held files and matches the full origin and digest. The folder path rereads and verifies the source digest. Both verify the staged copy. I found no ordinary-path substitution of newly fetched bytes during acceptance.
- **Outbound documentation:** [SECURITY.md:188](SECURITY.md#L188) and [nothing_leaves_this_machine.rs:639–652](crates/tervin-app/tests/nothing_leaves_this_machine.rs#L639) substantially match the intended request, headers and timing. The shared HTTP implementation disables proxies, redirects and retries and caps the response. Findings 2 and 15 qualify the claimed destination and path behavior.
- **Program lifecycle:** The new real-process test exercises successful replacement and rollback, continued operation while reviewing, and persistence of a withdrawn ask. I found no automatic extension update check or automatic start in the new paths.

### Verdict

**Request changes before merge.** The comparison and held-file design are credible. The primary blockers are deletion of unowned files, stale decisions and destinations, and the lack of recoverable installation and rollback transitions. The sheet currently makes guarantees that several reachable paths cannot keep.