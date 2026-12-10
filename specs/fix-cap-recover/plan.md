# fix-cap-recover: three fixes taken out at the review cap

**Outcome after three review rounds each:** A (#405) is GO with nothing introduced, and is on this
branch. B (#292) and C (#290) each still stood with a P1 or P2 they introduce, so the owner's rule
takes them out; the review-292 and review-290 files and the two issues hold what stood.

Branch `fix-cap-recover`, cut from `origin/v3-p4-models` at `689af73b`. Each was taken out of an
earlier branch at round 3. The owner's rule of 2026-12-10 lets such a fix in when every P1 and P2
still standing was in the code before it, it introduces none, and it only narrows the problem.
None of the three changes a SQLite schema, the rules engine, the approvals, the audit or the
ledger's seal.

## A. #405, an ACP read of a file with a second name is refused

`handle_read` (`crates/agent-runtime/src/acp/mod.rs`) already reads the file's metadata before it
reads the file, for the size. A regular file with more than one link is now refused there, as
`handle_write` refuses one (#376).

- Closed: a link that already exists when the metadata is read, which is the issue's input.
- Left, and in the code before: a host process that links or unlinks the name while this runs.
- Cost, which the issue asks for: a file whose second name is inside the project is refused too
  (a `node_modules` file pnpm hard-linked, say).
- Rounds 1 and 2 reviewed one open handle with checks on it, as the earlier attempt had. That
  handle's own flags and checks refused reads the code before answered (an editor's atomic save, a
  name swapped for a link inside the project) and changed one refusal's code, for a race it did
  not close either. Nothing is opened early now, so nothing of it is held across an await.

## B. #292, a save of a Role over a newer one is refused

The earlier design compared `updated_at`, which needed every save to advance it, which is what
broke at the end of the year 9999. This one compares what the Role holds, and needs no version, no
column and no arithmetic.

- `RoleDraft` gains `opened`, the Role as the editor read it.
- `Store::save_role_over(role, opened)` reads the row inside the immediate transaction the save
  already takes and answers `WorkError::RoleChanged` unless the row equals `opened` in everything
  but `updated_at`. A row that is gone is not equal, so a save no longer brings a deleted Role back.
- The host answers `role_changed`, also to an edit that sends no `opened`. How many Tasks hold the
  Role is read before the write, so a failed read is not an error about a save that landed.
- The form keeps what was typed, and the section is enabled again once the list has been read
  again, because Edit opens what the list holds.
- While a save is in flight the section is a disabled `fieldset`: otherwise a second save is
  refused as made from the copy the first one replaced, and the first one's answer closes the form
  on what the second held.
- A form the host refused outlives the section's closing, and a refusal that arrives after it is a
  notice.

## C. #290, a grant that a withdrawal overtook is not recorded

- A withdrawal deletes the record, as it does now, and in the same transaction writes a fresh UUID
  at a second key, the consent key followed by `//withdrawn`. That is under the prefix
  `settings_set` already refuses. A mark that cannot be written does not stop the deletion.
- A grant reads that mark before it reads `.tervin/`, and `Store::kv_set_unless` writes the record
  in one SQL statement unless a mark other than that one is there. Otherwise the grant is refused
  with `consent_withdrawn`, the triggers on disk are put in force as a grant does, and the window
  reads the listing again, as it does after any refusal.
- Two grants at once still both record.
