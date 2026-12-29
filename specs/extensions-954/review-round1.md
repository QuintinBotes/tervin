# Review of the built diff, one round

By Codex (`gpt-6.3-astra`, read-only), a design and correctness review of the working tree against `extensions-952`
on 2026-12-27. What was done with each finding is first; the verdict follows as it was given. There was no second
round, so the fixes below were not reviewed.

| Finding | What was done |
|---|---|
| P2 two folders that differ only in capitals become one | Fixed. The names read back are compared with the commit's, and a difference refuses it. `a_link_a_submodule_and_a_name_that_leaves_the_folder_are_refused_by_name`. |
| P2 a failed replacement changes the origin of the copy that stays | Fixed. The record is put back. `a_replacement_that_failed_leaves_where_the_copy_came_from_as_it_was`. |
| P2 the minute can become two | Fixed. Git runs through `run_bounded_whole_within`, which has one deadline and never answers with part of a listing. `an_answer_something_still_holds_the_pipe_of_is_not_a_whole_one`. The name's lookup is the system's and has no deadline of Tervin's, which SECURITY.md says. |
| P2 a fetch that ends late takes the files of a newer sheet | Fixed. The last four reads are held and an install takes its own. `what_was_fetched_is_installed_through_the_same_sheet_and_the_row_says_from_where`. |
| P2 an open page shows the address after a file changed | SECURITY.md corrected: the row is right each time the extensions are read, which is when the page opens. "In use" on the same row works the same way since #952. |
| P3 a record that cannot be read is said to be a folder | Not changed. Only a hand-edited database holds one. |
| P3 the time of day is not shown | Fixed. |
| P3 braces in a branch's name | Fixed. |
| P3 a folder that could not be deleted is silent | It is logged now. |
| P3 "8 MiB" and "not again" | Both sentences corrected. |
| P3 `thread_hold_codex.rs` | Not in this change: `extensions-952` gained that commit after this branch was made. |
| P3 tests | The sign-in test now fails if a credential or cookie is sent; the settings test watches the opening of the page and the folder's own route. The rest stands as described. |

## The verdict

### Review of #954

**I would fix this before merging.** The shared installer and commit-based fetch are sound design choices. The main correctness problems are preserving the exact paths from the commit, recording provenance before installation succeeds, and enforcing the advertised deadline.

I reviewed `git diff extensions-952`, both untracked files, the relevant existing implementations, and the tests. This was a read-only review. I did not run the suites or modify the repository. For the security-sensitive requirements, I reviewed the documented controls and what the tests establish. I did not conduct vulnerability discovery or attempt bypasses.

### Findings

### P2 — The installed paths can differ from the commit's paths

`crates/tervin-app/src/extension_git.rs:178–179, 446–464`

`create_new` detects two files that the filesystem considers identical. It does not detect two parent directories that the filesystem considers identical.

**Reproduction.** On a case-insensitive Mac, fetch a valid extension containing `Docs/one.md` and `docs/two.md`, alongside its manifest and commands.

**Expected.** Preserve both original paths or refuse the commit because the filesystem cannot represent it faithfully.

**Actual.** Both files can be written into the same directory. `extension::read` subsequently calculates the digest and builds the sheet from the resulting filesystem names. The row attributes that altered layout to the original commit.

This also matters for contribution discovery, which uses case-sensitive path prefixes in `crates/block-engine/src/extension.rs:395,409`.

Compare the complete set of paths read back with the Git listing before returning the sheet.

### P2 — A failed replacement can change the origin of the installed copy

`crates/tervin-app/src/extensions.rs:409–418, 427–437`

`keep_origin` commits its database change before consent is recorded and before `place` succeeds. Neither failure path restores the previous origin.

**Reproduction.** Install a Git extension, then attempt to replace it from a folder containing identical files. Have the placement operation return an I/O error before moving the existing copy.

**Expected.** The existing Git installation retains its address, commit and installation time.

**Actual.** The original copy remains, but its origin has already been deleted. Its next listing says it came from a folder. The reverse sequence can attribute an existing folder installation to an unsuccessful Git installation.

This is also a regression affecting folder replacements. Preserve the previous record across a failed replacement and test both directions with identical digests.

### P2 — The one-minute deadline is not an end-to-end deadline

`crates/tervin-app/src/extension_git.rs:131, 178–179, 350–352`
`crates/tervin-core/src/binaries.rs:805, 881–904`

The Git runner receives the remaining time, but `run_bounded_keeping_stderr` permits a second period of that length after process exit. Materialising the files and parsing the extension also have no deadline check.

**Reproduction.** Use a controlled test runner that exits near the end of its allotted time while its output pipe remains open.

**Expected.** The operation ends when the original deadline expires.

**Actual.** The runner can wait for another full allotted period. The source of the shared runner explicitly documents this behavior.

The synchronous resolver is outside an enforceable timeout too, although `SECURITY.md:1159` already qualifies the minute as beginning once the name is found.

### P2 — An older fetch can invalidate a newer sheet

`crates/tervin-app/src/commands.rs:3593–3595, 3612–3613`
`ui/src/surfaces/settings/extensions.tsx:125–139, 156–160`

The busy guard belongs to one mounted component. The fetched extension belongs to the entire application.

**Reproduction.**

1. Start a slow fetch of A.
2. Close and reopen the Extensions group.
3. Fetch B and wait for its sheet.
4. Let A finish, then press Install on B.

**Expected.** B remains installable.

**Actual.** A overwrites the single held value. Installing B takes A out of the slot and refuses the installation. The person must fetch B again.

The digest and origin comparison correctly prevents installing the wrong files. The defect is that the visible, newer sheet loses its backing data.

### P2 — The page can continue showing provenance after the installed files change

`ui/src/surfaces/settings/extensions.tsx:141–147, 190–215`

**Reproduction.** Install a Git extension, leave its row visible, and edit an installed file in another application.

**Expected.** The row stops claiming those files correspond to the displayed commit, or explicitly identifies the information as belonging to the last inspection.

**Actual.** The row continues displaying the address and commit until another listing refreshes the store. A failed refresh also leaves the previously displayed rows intact.

The backend correctly suppresses provenance on a fresh read. The page and `SECURITY.md:1153` make a stronger claim about how long it remains visible.

### P3 — Missing provenance is treated as positive evidence of a folder installation

`crates/tervin-app/src/extensions.rs:106–109`
`ui/src/surfaces/settings/extensions.tsx:203–214`

An unreadable, malformed or mismatched origin record produces `None`. The UI renders every such result as “From a folder on this Mac.”

Distinguish a known folder installation from an unknown source, or omit the source sentence when it cannot be established.

### P3 — The installation time is stored but never shown

`ui/src/surfaces/settings/extensions.tsx:208`
`ui/src/lib/time.ts:86–97`

`dayLabel` produces Today, Yesterday or a calendar date. Two installations on the same day are indistinguishable by time.

The existing `formatClock` helper can supply the missing part.

### P3 — Some valid branch and tag names are refused

`crates/tervin-app/src/extension_git.rs:118–125`

The name predicate rejects braces unconditionally. I confirmed locally that `git check-ref-format --normalize 'refs/heads/release{2026}'` succeeds. Tervin refuses that name before resolution.

Either support these names or describe the accepted subset in the interface.

### P3 — Cleanup failures are silent

`crates/tervin-app/src/extension_git.rs:210–213`
`SECURITY.md:1151–1152`

The `Drop` implementation discards the result of `remove_dir_all`. Ordinary error returns benefit from RAII, but a failed deletion is indistinguishable from successful cleanup.

The unconditional deletion claim needs qualification or an explicit cleanup result before reporting success.

### P3 — The documented byte limit and connection wording are too broad

`SECURITY.md:1158–1161`
`ui/src/lib/strings.ts:626–627`
`crates/tervin-app/src/extension_git.rs:153–172, 332–339`

The kernel limit is **8 MiB per file**. The documentation describes 8 MiB as the total Git writes.

The interface also says Tervin connects “when you press the button, and not again.” A named revision involves `ls-remote` followed by `fetch`. Both belong to the same press, but the wording suggests one connection.

I would use “Tervin contacts this address only when you press the button. Installing the listed files and checking them later do not contact it.”

### P3 — An unrelated test change reintroduces a timing race

`crates/tervin-app/tests/thread_hold_codex.rs:586–593`

This change appears in the requested branch comparison, although it is absent from the working-tree status.

The assertion now requires the holder's timestamp to precede the test observing `Now::Gone`. The holder records its own observation at `crates/agent-runtime/src/holder.rs:551`. Those observations can occur in either order.

Keep the previous comparison against the later reconnection time. This change is unrelated to extensions.

### Tests whose claims exceed their assertions

| Severity | File and line | What the test actually establishes |
|---|---|---|
| P3 | `extension_git.rs:848–870` | The commit/branch/tag test compares the commit and file count. It does not compare the complete expected path and byte set for each revision. |
| P3 | `extension_git.rs:1038–1060` | The address-pinning test checks the production configuration string, then performs a fetch using the test override. It does not observe production DNS activity. |
| P3 | `extension_git.rs:1064–1091` | The configuration and environment test inspects selected configuration output and explicit environment entries. Its name claims more than those observations establish. |
| P3 | `extension_git.rs:1135–1170` | The hook/filter test establishes that its marker was absent and the command bytes survived. It does not independently establish every execution claim in its name. |
| P3 | `extension_git.rs:1214–1229` | The redirect/sign-in test checks error sentences and request count. The fixture records request lines, so it cannot establish the absence of authentication headers. |
| P3 | `extension_git.rs:1233–1244` | The stall test uses a three-second overall deadline. It does not establish the separate twenty-second stall behavior described in the documentation. |
| P3 | `settings.extensions.dom.test.tsx:110–134` | The fetch spy is installed after mounting. The test establishes the typing and button behavior of a mocked API, with no observation of connections during mounting. Its timestamp assertion checks only the year. |
| P3 | `nothing_leaves_this_machine.rs:1027–1079, 1168–1195` | The outbound scan checks file/construct pairs, nonempty descriptions and document enumeration. It does not validate the behavioral statements in the new outbound row. |

The tests do contain useful evidence. In particular, `extension_git.rs:894–956` exercises the shared digest, rejection of mismatched held data, successful installation, changed-copy suppression and replacement from a folder. The temporary-directory assertion at lines 750–755 is also worthwhile.

### Assessment against the nine requirements

| # | Assessment | Reason |
|---|---|---|
| 1 | Partial | Full commit selection, annotated-tag peeling and ambiguity handling are present. Path fidelity and valid-name handling need correction. |
| 2 | Partially verified | The public-address check, Git configuration and version check are present. The tests do not establish every network claim end to end. |
| 3 | Partially verified | The bare-repository approach, configuration isolation and entry checks are present. The execution-related tests have narrower coverage than their names suggest. |
| 4 | Fix | File count and extension byte limits are checked. The deadline and cleanup guarantees are overstated. |
| 5 | Mostly holds | Both sources reach `install_read`, and the digest is checked again. Overlapping fetches can invalidate an otherwise valid sheet. |
| 6 | Fix | Failed replacement, stale displayed provenance, unknown origins and missing time-of-day need attention. |
| 7 | Holds by inspection | The fetch button is the only production UI caller I found. Installation and listing do not initiate a fetch. |
| 8 | Fix | Several interface, documentation and test claims exceed their evidence. |
| 9 | Holds by source inspection | The `pretend` field, initialization and override are all behind `#[cfg(test)]` at `extension_git.rs:73,83,268`. The production command constructs the default `Way`. |

### Folder installation

The existing folder digest check, copy verification, replacement-state check and ownership check remain in place. Successful replacement from a folder clears the Git origin as intended.

The failed-replacement provenance issue is the main new folder regression. I would also add an IPC-level folder test because the existing DOM test mocks `extensionInstall` above the newly introduced dispatch between the two installation commands.

### Known limits

`SECURITY.md:1158–1168` appropriately discloses that commit identity does not establish authorship, Git memory consumption has no Tervin-enforced bound, forced termination can leave temporary files, and an already drawn palette can survive until the next read.

The authorship and palette qualifications are reasonable. The memory and forced-termination qualifications are useful disclosures, but they do not satisfy an unconditional resource or cleanup guarantee. The project should explicitly decide whether those remaining limits are acceptable for this slice.

**Verdict: fix first**