# Review round 1 (Codex, gpt-6.3-astra, read-only, 2026-12-28)

One review, of the built diff at `e0962381`. The verdict was NO-GO. What was done about each finding is first, and the review
follows as it was written. There was no second review: the changes below were not read by anybody else.

| # | Done |
|---|---|
| 1 | Fixed. `given` keeps the version and digest that were last listed, and a removal or revocation does not undo them. `an_id_is_never_given_to_somebody_else_also_after_it_was_removed` |
| 2 | Fixed. A list that is too full takes nothing new and still writes removals and revocations, and new entries leave 64 KiB free for them. `a_full_list_takes_nothing_new_and_still_revokes` |
| 3 | Fixed in the owner's page: part 7 adds everything part 8 restores. Run with a changed `entries/` and `revoked.json`. |
| 4 | Narrowed. The command cannot know when a list was signed. The rules, SECURITY.md and the owner's page now say that the days count from when the list was written, that it is published there and then, and what to do otherwise. Nothing enforces that. |
| 5 | Fixed. A waiting version stays when its file breaks or its replacement fails, and one that goes is said. `a_version_waits_seven_signed_days_and_a_change_starts_them_again` |
| 6 | Fixed, and worse than was written: an account's old name can be taken by somebody else, who then had the publisher. The record holds GitHub's number for the account. |
| 7 | Fixed in the owner's page: publishing is a block of its own, after the check has said the number and the fingerprint. |
| 8 | Fixed in the owner's page: the stick is ejected in the line after signing, and a change of key needs nothing of the old stick. |
| 9, 10, 11 | Fixed in the words. |

---

# NO-GO

Reviewed `git diff origin/batch-4...HEAD` at `e0962381`, including the shipped reader, catalogue files, hidden workflow and owner instructions. I excluded the uncommitted formatting change in `extension_listing.rs`.

The publication and recovery procedures have correctness defects that warrant fixing before the first catalogue goes live.

## P1 — Release blockers

**1. Removing an extension loses its version history.**  
`crates/tervin-app/src/extension_listing.rs:61–66, 171–177, 220, 424–439`

- **Input:** List `example-dev.release` version `1.2.0`, remove it and sign the removal. The original publisher supplies a repaired release from the same repository, with different files and version `1.2.0`.
- **Result:** The version comparison has no previous entry. The replacement can be listed after waiting, contrary to README line 58. The same issue applies following revocation.

Keep the last listed version and digest in the permanent record.

**2. A revocation can fail because an unrelated update exceeds the catalogue limit.**  
`crates/tervin-app/src/extension_listing.rs:108–117, 239–258`  
`crates/tervin-app/src/extension_catalogue.rs:251–253`

- **Input:** A signed catalogue with 1,000 listed extensions and two waiting extensions becoming eligible. The owner removes and revokes one listed extension.
- **Result:** The proposed list contains 1,001 entries. The reader rejects the entire result, and the revocation is never written. The one-megabyte limit has the same all-or-nothing behaviour.

Provide a way to publish revocations independently of additions and promotions.

**3. The recovery procedure does not commit everything it restores.**  
`catalogue/OWNER.md:193–200, 215–220`

- **Input:** The owner follows section 8 to restore an earlier catalogue whose `entries/` and `revoked.json` differ from the current revision, then follows section 7.
- **Result:** The restore changes the working tree, but the subsequent `git add` stages only the index, signature and README. The published recovery retains the unwanted entry files and revocation input. The next regeneration reads them again.

The recovery commit must include all restored catalogue inputs. This follows directly from [Git’s restore semantics](https://git-scm.com/docs/git-restore).

## P2 — Correctness and operating procedures

**4. Seven days are measured from generation, rather than signing.**  
`crates/tervin-app/src/extension_listing.rs:91–92, 199–200, 243–245`  
`catalogue/README.md:59–62`

- **Input:** Generate a waiting list on January 1, sign and publish it on January 3, then generate the next list on January 8.
- **Result:** The extension qualifies after five days of signed publication. The stored timestamp records when generation started. The command cannot establish when the separate signing operation occurred.

**5. A failed replacement silently removes an existing waiting record.**  
`crates/tervin-app/src/extension_listing.rs:178–205, 223–228, 489–496`

- **Input:** A signed waiting entry for `example-dev.release` version `1.1.0`. Its entry file is subsequently malformed during an unrelated revocation.
- **Result:** The writer reports `Left as it was signed`, but drops the waiting row. The change summary does not announce its disappearance. Restoring the original entry starts another seven-day wait.

**6. The publisher record stores a login rather than a durable account identity.**  
`crates/tervin-app/src/extension_listing.rs:63–65, 338–363`  
`crates/tervin-app/src/extension_git.rs:314–339`

- **Input:** A publisher's GitHub account changes its login while retaining its numeric user ID.
- **Result:** The catalogue cannot establish continuity of the account. It retains the lowercase login and repository number, without the account number. README lines 54–55 promise a permanent account association that these fields cannot establish.

GitHub distinguishes its [durable user ID from a changeable login](https://docs.github.com/en/rest/users/users). Store both identifiers.

**7. Signing failure does not stop publication.**  
`catalogue/OWNER.md:58–62, 122–126, 193–200`

- **Input:** The owner cancels the signing passphrase prompt while following the weekly command block.
- **Result:** Shell redirection has already truncated `index.json.sig`. Verification fails, but the remaining commands can still commit and push the invalid signature.

Sign into a temporary file, verify successfully and explicitly stop on any failure before publishing. See [zsh redirection behaviour](https://zsh.sourceforge.io/Doc/Release/Redirection.html).

**8. The offline-key instructions contradict the signing sequence.**  
`catalogue/OWNER.md:32, 119–127, 175–200`

- **Input:** Follow the weekly signing or rotation instructions literally.
- **Result:** The signing stick remains mounted during subsequent checks and network operations. Neither sequence instructs the owner to eject it immediately after signing. Rotation also assumes `$KEY.pub` is available without establishing `$KEY` or mounting the old stick.

Use the separately recorded public fingerprint and explicitly eject the signing medium immediately after signing.

## P3 — Documentation discrepancies

**9. The one-letter similarity rule has an undocumented minimum length.**  
`crates/tervin-app/src/extension_listing.rs:40–41, 403–410, 910–923`  
`catalogue/README.md:56–57`

The existing test explicitly accepts `Git` and `Gist`. The README promises rejection for a one-letter difference without mentioning the five-character threshold.

**10. The digest is not the last number printed.**  
`catalogue/README.md:41–42`  
`crates/tervin-app/src/extension_cli.rs:231–234, 287–293`

Even a successful ordinary check prints `Contract 0` after the digest. Tell authors to copy the 64-character hexadecimal line beneath the SHA-256 heading.

**11. The extension specification describes a different submission format.**  
`specs/058-extensions/spec.md:77–84`

The specification calls for an archive address and declared asks, and says merging means listed. The implementation uses Git commits, derives asks from the manifest and requires subsequent signing and waiting.

## Workflow assessment

The committed workflow declares `contents: read`, uses `pull_request`, disables credential persistence on both checkouts, and contains no submitted expression interpolated into a shell command. Those declarations are consistent with [GitHub's documented fork-PR permissions](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows).

This was a static correctness and defensive configuration review. I did not perform vulnerability discovery, develop hostile submissions, or establish that arbitrary filesystem inputs are safely contained. The workflow was not executed, and the security assessment is therefore incomplete.

**Recommendation:** Resolve the P1 findings before publication and correct the signing instructions before creating the operational key.

No files changed. No tests run, as requested.
