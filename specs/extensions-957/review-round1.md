# Review of the built diff, one round

By Codex (`gpt-6.3-astra`, read-only), a design and correctness review of the working tree against `extensions-955` on
2026-12-27. What was done with each finding is first; the verdict follows as it was given. There was no second round,
so the fixes below were not reviewed. Tests named without a file are in `crates/tervin-app/src/extension_catalogue.rs`.

Findings 2, 3, 6 and 7 had one cause, a record kept under the extension's id. It is now kept under the digest,
for every revocation of a list, installed or not.

| Finding | What was done |
|---|---|
| 1, P1 two Tervins put an older list back | Fixed. A list is written only over the record it was compared with (`kv_swap`), and compared again where that moved. `an_older_list_does_not_take_the_place_of_a_newer_one_another_tervin_read_meanwhile`, with two connections to one database. |
| 2, P1 a folder that is away during the read | Fixed. `files_revoked_while_a_copy_is_away_or_differs_or_before_it_is_installed_are_off_too`. |
| 3, P1 a failed install leaves consent and no revocation | Fixed. An install writes no revocation any more: the record was there before the consent. The failure itself has no test. |
| 4, P2 a failed write leaves the program running | Fixed. What is off is stopped before the list is stored. `what_was_revoked_is_stopped_where_the_list_itself_cannot_be_stored`. |
| 5, P2 a program another Tervin started | Fixed in part. Turning on records the consent anew, so a start made before it ends in every Tervin: `a_revocation_stops_the_running_program_and_only_two_presses_start_it_again` and `a_start_held_when_its_files_are_revoked_does_not_run_once_approved`, both in `tests/extension_programs.rs`. The other Tervin still takes up to two seconds, and SECURITY.md says so. |
| 6, P2 removing and installing again forgets it | Fixed. `what_is_revoked_is_off_until_the_person_turns_it_on_and_nothing_else_does`. |
| 7, P2 a failed read of the record writes over it | Fixed. A storage error stops the read, and a record that cannot be parsed is left as it is, and off. Same test as 2. |
| 8, P2 the time is of the Add press | Fixed. The time is taken when the signature was checked. `its_fingerprint_is_shown_first_and_only_what_was_shown_is_added`. |
| 9, P2 a revoked program asks for nothing | Fixed. `a_revocation_stops_the_running_program_and_only_two_presses_start_it_again`. |
| 10, P3 another key said to be a bad list | Fixed. The key is compared before the list is parsed. `another_key_a_bad_signature_and_an_older_list_each_stop_the_read_and_keep_what_was_there`. |
| 11, P3 the address drawn is not the one fetched | Fixed. `a_field_tervin_does_not_know_is_ignored_and_everything_it_does_is_bounded`. |
| 12, P3 entries past the first fifty | Fixed with a button. `draws_fifty_says_how_many_there_are_and_the_rest_can_be_reached`. |
| 13, P3 tests that claim more than they hold | Fixed: the names and comments say what is asserted, the re-read test asserts what is drawn, and the held start, the missing folder, the failed write and two connections have tests. No test has a real program that refuses to stop. |

## The verdict

# Review of #957 — extension catalogues

I reviewed the tracked diff against `HEAD`, all four specified untracked files, the plan, the relevant requirements and the underlying installation and program lifecycle code. I changed nothing and did not run the tests.

**I found three P1 issues, six P2 issues and four P3 issues.** The most consequential problems concern the durability of revocations and coordination between Tervin processes.

## P1 — Blocking

### 1. Concurrent Tervin processes can put an older catalogue back

`crates/tervin-app/src/extension_catalogue.rs:498–518, 368–374`  
`crates/tervin-app/src/extension_program.rs:58`

**Sequence**

1. Two Tervin processes share the workspace database. Both have catalogue number 7.
2. Process A receives number 8 and process B receives number 9.
3. Both `take_at` calls read number 7 and pass `follows`.
4. B saves number 9. A subsequently saves number 8.

The final stored catalogue is number 8. Even a failed read can overwrite a newer successful read, because the failure path saves its entire earlier `Kept` value with an added `stopped` field.

`CHANGING` is a process-local mutex. `kv_replace` updates unconditionally. The repository explicitly accommodates simultaneous Tervin processes elsewhere.

**Expected:** Compare and replace the persisted record atomically across processes, including when recording a failed read. The store already has `kv_swap` at `crates/block-engine/src/store.rs:3814`.

**Regression:** New. The existing mutex predates this change, but its use as the catalogue rollback guarantee is new.

### 2. A temporarily absent installed folder escapes revocation permanently

`crates/tervin-app/src/extension_catalogue.rs:554–564`  
`crates/tervin-app/src/extensions.rs:180–195, 220–225`

**Sequence**

1. Install extension `example-dev.release` with digest D.
2. Its directory is temporarily moved aside, leaving the consent record intact.
3. Read a catalogue that revokes D.
4. Restore the original directory and restart Tervin.

`settle` enumerates directories. It never visits the absent extension, so it records no revocation. The catalogue read nevertheless succeeds. When the original files return, their digest matches consent and `is_off` finds no record. The extension is usable again.

The test at `extension_catalogue.rs:1063` covers changed contents inside an existing directory. It does not cover this case.

**Expected:** Account for consented digests independently of current directory enumeration, or reconcile them against kept revocations before use.

**Regression:** New.

### 3. A failed installation can leave consent active without the required revocation

`crates/tervin-app/src/extensions.rs:446–468`  
`crates/tervin-app/src/extension_catalogue.rs:682–689`

**Sequence**

1. An extension was installed with digest A. Its installed files have since changed to digest B, so the copy is stale.
2. A kept catalogue revokes B. The read correctly considers the previously consented digest A.
3. The person reads the changed files and agrees to reinstall B.
4. `record_consent_at` succeeds. The subsequent revocation write in `mark_from_all` fails, for example because SQLite runs out of space.

Installation returns an error and removes the fresh directory. The old directory already contains B, and the database now records consent to B without its revocation. Subsequent reads accept it, including after restart.

**Expected:** A failed installation must leave no newly usable consent. Consent and the required revocation records need a consistent commit or rollback strategy.

**Regression:** The premature consent write existed at `HEAD`. The new fallible revocation operation creates this additional failure with revoked files.

## P2 — Correctness and honesty

### 4. A failed catalogue write can leave a running program or held start untouched

`crates/tervin-app/src/extension_catalogue.rs:560–577`  
`crates/tervin-app/src/sidecar.rs:1128–1170, 1612–1624`

Read a list revoking D while its program is running or awaiting approval. Let the revocation write succeed and the catalogue `save` fail.

The `?` exits before `stop` is called. A running program relies on the periodic check. A held start has no periodic revocation check while awaiting its answer. If the person turns the extension back on before that answer, the earlier approval can still start it.

**Expected:** Once a revocation has been persisted, retire the corresponding running and pending starts even if another write fails. A subsequent turn-on should require a fresh Start.

**Regression:** New.

### 5. A revocation does not synchronously stop a program in another Tervin process

`crates/tervin-app/src/extension_catalogue.rs:456–458, 576–579`  
`crates/tervin-app/src/sidecar.rs:369–383, 1612–1624`

Start a program in process A. Read its revocation in process B. B's `state.programs` has no such program, so `stop_and_wait` immediately reports success.

A ordinarily discovers the change at its next two-second check. If the extension is turned on again before that check, A can miss the revocation entirely. A held start has the same issue.

`SECURITY.md:1178–1181` promises that the program is stopped at that read.

**Expected:** Coordinate retirement across processes or enforce exclusive ownership, and describe any remaining delay accurately.

**Regression:** Process-local supervision existed previously. The new revocation guarantee is unsatisfied.

### 6. Removing and reinstalling can erase a revocation without a turn-on decision

`crates/tervin-app/src/extensions.rs:544–548`  
`crates/tervin-app/src/extension_catalogue.rs:1045–1059`  
`SECURITY.md:1178–1181`

Install D, read a revocation, then remove the catalogue or read a later list omitting D. Remove the extension and reinstall exactly D.

Removal deletes the revocation history. Installation finds no current catalogue revoking D, so the extension is immediately usable.

The test explicitly expects this outcome at line 1059, even though its preceding comment refers to other files. The fixture reinstalls the same files.

**Expected:** Under the requested sticky-revocation rule, retain the decision for D until explicitly overridden. If uninstall is intended to forget it, that exception needs an explicit specification and corresponding user-facing explanation.

**Regression:** New.

### 7. A failed read of revocation history can erase earlier decisions

`crates/tervin-app/src/extension_catalogue.rs:658–676`

Suppose catalogue A previously revoked digest D. A is subsequently removed, leaving its durable revocation behind. Catalogue B now revokes D for another reason. The database read of existing history fails transiently, but the subsequent write succeeds.

`revocations(store, id).unwrap_or_default()` treats the read failure as an empty history. The resulting write discards A's record. Turning the extension on over B's reason now enables it without displaying or answering A's reason.

**Expected:** Preserve existing history when it cannot be read. A storage error must propagate without replacing the evidence with an incomplete list.

**Regression:** New.

### 8. The recorded read time can be arbitrarily newer than the actual read

`crates/tervin-app/src/extension_catalogue.rs:102–106, 417–435, 567–574`  
`ui/src/lib/strings.ts:689–690`

Read number 7 on Monday, leave the fingerprint sheet open, and press Add on Friday. The repository published a revocation on Wednesday.

The page says the catalogue was last read on Friday. The actual network read occurred on Monday. `Checked` carries no timestamp, and `settle` assigns the time of acceptance.

This matters directly to FR-012 because the read time is the person's evidence of revocation freshness.

**Expected:** Capture the time of the successful fetch/check and preserve it through the held sheet. Record acceptance separately if needed.

**Regression:** New.

### 9. A revoked program can be described as asking for nothing

`crates/tervin-app/src/extension_program.rs:152–162, 203–229`  
`ui/src/surfaces/settings/extension-program.tsx:125`

Start an extension declaring `read pane.cwd` and `show pane.status`, then read its revocation.

`listing` returns before populating `views` and `asks`. The stopped run remains available, so `rows` produces a program row with an empty ask list. React consequently displays **“It asks Tervin for nothing.”**

The manifest still declares both asks.

**Expected:** Preserve the manifest's declared asks for display while independently refusing use, or indicate that the asks are unavailable. This is especially important when the person is considering turning the extension back on.

**Regression:** The empty-ask fallback existed for unreadable programs. This change introduces it for an ordinary, readable revoked program.

## P3 — Smaller correctness and coverage issues

### 10. A changed signing key can be reported as a malformed list

`crates/tervin-app/src/extension_catalogue.rs:339–342, 497–511, 524–530`  
`docs/ARCHITECTURE.md:2890–2893`

A different key signs `{"format":0,"number":8}`. Signature verification succeeds, but parsing fails before `follows` compares fingerprints. The page reports the missing index fields and never identifies the changed key.

The architecture document explicitly describes the opposite ordering.

**Expected:** On reread, compare the verified fingerprint with the pin before parsing the index. The existing last-good record is correctly preserved.

**Regression:** New.

### 11. The entry can display a different repository spelling from the one fetched

`crates/tervin-app/src/extension_catalogue.rs:220–222`  
`ui/src/surfaces/settings/extension-catalogues.tsx:119, 195–198`

For example, `https://example.com/first/../second.git` passes address validation. The catalogue displays the original value, while Git receives the normalized `/second.git` address.

The length bound also applies to the normalized address, leaving the original displayed string potentially much longer.

**Expected:** Retain and display the canonical validated address. The existing `Literal` component correctly supplies direction isolation and visible escapes, but it does not normalize addresses.

**Regression:** New catalogue path. Direct Git installation already uses the normalized address.

### 12. Some valid catalogue entries cannot be reached

`ui/src/surfaces/settings/extension-catalogues.tsx:124–129, 185`

Supply 51 distinct IDs with identical names and descriptions. Every search matching entry 51 also matches the first 50. The final entry can never be drawn or installed through the catalogue.

**Expected:** Provide pagination or a Show more action while preserving catalogue order and the specified search fields.

**Regression:** New. The DOM test at `settings.catalogues.dom.test.tsx:135–139` verifies the truncation message but does not check reachability.

### 13. Some tests establish less than their names or comments claim

- `extension_catalogue.rs:829–835` — `in_use` compares the installed row and saved commands. It never checks program eligibility despite its comment.
- `extension_catalogue.rs:1086–1102` — the failed-stop test substitutes a callback returning `false` for a data-only extension. It establishes error handling and persisted refusal, without exercising a program that fails to stop.
- `settings.catalogues.dom.test.tsx:116–120` — the reread test counts `extensionList` calls. It would pass if the refreshed answer were discarded and the revoked extension remained displayed as active.
- `crates/tervin-app/tests/extension_programs.rs:1011–1014` — the leader is checked immediately, but the child is checked with `until`. The comment claims both are gone before the read answers.

**Expected:** Assert the resulting state and distinguish simulated failure handling from observed process termination. Add coverage for a held start, interrupted persistence, a missing folder, and two independent database connections or processes.

**Regression:** All are new tests or claims.

## Checks that look sound

**OpenSSH verification.** The choice of `check-novalidate` plus explicit fingerprint pinning is sound for the stated trust model. [Apple's OpenSSH implementation](https://raw.githubusercontent.com/apple-oss-distributions/OpenSSH/main/openssh/ssh-keygen.c) calls `sshsig_verify_fd` with stdin and the supplied namespace, then computes and prints the fingerprint from the signing key. The [OpenSSH manual](https://man.openbsd.org/ssh-keygen#Y~3) confirms that signer authorization remains the caller's responsibility.

`extension_catalogue.rs:294–337` checks the exit status, reads stdout separately from diagnostics, requires the expected namespace and ED25519 type, and compares the resulting fingerprint exactly. The parser could validate the complete Base64 alphabet and distinguish unexpected output from an unsupported key type more precisely. I found no concrete incorrect acceptance from the normal tool output.

**Git refactor.** Comparing `extension_git.rs` against `HEAD`, the extracted `reach` and `take` preserve the public-address check, address pinning, Git configuration, bare repository, commit-type check, fetch flags and extension file validation. The deadline now starts after local address and revision parsing. I found no material regression to #954's installation guarantees.

**Digest definition.** `docs/EXTENSIBILITY.md:145–165` matches `crates/block-engine/src/extension.rs:386–398, 511–515`, including the domain prefix, byte ordering, little-endian lengths, content and owner-executable bit. The documentation test actually executes the published Python and compares its result with Rust's digest.

**Consent and presentation.** The catalogue fetch checks digest, ID and version before holding the files. Installation reuses the existing held-file sheet and consent route. I found no shipped catalogue address, automatic catalogue fetch or Tervin-authored claim that listing constitutes review. The use of `Literal` for catalogue-supplied descriptions, names, licences and reasons is appropriate.

## Verdict

**Request changes.** The signature and digest design is reasonable, and the Git refactor preserves the important existing guarantees. The blocking work is making catalogue replacement and revocation enforcement durable across failed writes, missing installed directories and concurrent Tervin processes. Those guarantees should be demonstrated before #957 is marked built.