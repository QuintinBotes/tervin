# fix-spec-board-issues: the changes that touch a protected surface

Branch `fix-spec-board-issues`, cut from `origin/v3-p4-models` at `64ea7734`. The other issues on
this branch (#216, #245, #246, #251, #252, #255, #289) change no schema, no IPC command, no rules
engine, ledger or shell hook, and are not in this plan. These five are:

## A. #292, `role_save` refuses a draft written against an older copy (IPC arguments)

Revised after round 1 (P1 legacy timestamp spelling, P1 equal timestamps, P2 deletion and
glyph ordering).

- `RoleDraft` (`crates/tervin-app/src/work.rs`, camelCase) gains `updatedAt: Option<String>`, the
  `updated_at` of the Role the editor opened, as the host sent it.
- An edit (`id` present) with no `updatedAt`, or one that does not parse as RFC 3339, is refused
  with `bad_role` before anything is read. A create ignores the field.
- **Compared as instants, never as text.** Both sides are parsed to `Timestamp` and compared with
  `==`, so a schema-4 row stored as `2026-09-02T00:00:00Z` equals the same instant sent back as
  `+00:00` or with fractional zeros.
- **First in the host, before any validation.** `save_role` reads the scoped row (unchanged: the
  scope check and the source of `created_at`), then compares `updatedAt` with it and refuses
  `role_changed` on a difference, before `checked_glyph` and the other checks, so a Role that gained
  a glyph in another window is answered as changed rather than `glyph_required`.
- **Again in the store, under the write lock.** `Store::save_role(role, expected:
  Option<&Timestamp>) -> Result<Timestamp>`. Inside its immediate transaction, after
  `refuse_a_later_stamp`, when `expected` is `Some`: the row must exist and its parsed `updated_at`
  must equal `expected`, else `WorkError::Stale` and nothing is written.
- **Every successful edit advances the version.** The store writes `updated_at = max(role.updated_at,
  stored + 1 microsecond)` for an existing row and returns the instant it wrote, which the host puts
  in the `RoleView` it answers with. Two saves with one `now` can no longer leave one version.
- `Stale` maps to `role_changed`: "This Role was changed or deleted in another window after you
  opened it. Nothing was saved; the list has been read again." A Role deleted before the host's read
  still answers `no_such_role` (the scope check's sentence, which does not say whether the id exists
  elsewhere), and the Roles section re-reads the list on either code, keeping the form so the
  person can copy their text.
- **The advanced version must be writable.** Revised after round 2 (P1): a version that would
  need a five-digit year (a row stamped at the end of year 9999) is refused with `Invalid` and
  nothing is written, rather than stored as text the parser then cannot read.
- The UI (`roleFormOf`/`roleFromForm` in `ui/src/surfaces/settings/useSettings.ts`) carries
  `updated_at` from the opened Role into the draft.
- **The form is inert while its save is in flight.** Revised after round 2 (P1, a delayed success
  closing a form with newer text in it): `RolesSection` holds a `saving` flag; the form's fields
  and its Save are disabled from the press until the answer, so nothing can be typed that a
  success then discards, and no second save is sent against the same version.
- Tests: one real board file, two `Store` handles. B saves new instructions; A, still holding the
  earlier `updated_at`, saves a colour change through `work::save_role`: refused `role_changed`, the
  row keeps B's instructions. A schema-4 spelling of `updated_at` round-trips and saves. Two saves
  with one `now`: the second, against the first's version, succeeds and advances it; a third against
  the original version is refused. Vitest: the draft carries `updatedAt`; `role_changed` re-reads.
- Remaining: none inside the store; the comparison and the write are one immediate transaction.

## B. #290, a `.tervin/` grant is recorded only if no answer moved since it began (IPC reply)

Revised after round 1 (P1 a withdrawal of a real record between two absences, P1 the key
recomputed after a link moves).

- **One key for the whole grant.** `workspace_dir_consent` resolves the project once
  (`canonicalize`), derives `consent_key` from that, and passes the canonical path to `discover`
  and to every consent call in the grant, so a link retargeted mid-grant cannot move the record to
  another checkout's key.
- **A revision beside the record.** A second key, `workspace_dir.consent_revision:<canonical root>`,
  holds a fresh UUID written by every grant and every withdrawal, and is never deleted. The record
  itself is unchanged (withdrawal still deletes it; `read_consent` reads only it).
- New `block_engine::Store::kv_write_revised(revision_key, expected: Option<Option<&str>>, key,
  value: Option<&str>) -> Result<bool>`: one immediate transaction that reads `revision_key`, and when
  `expected` is `Some(e)` and the revision is not `e`, writes nothing and answers `false`; otherwise
  sets `key` to `value` (deletes it for `None`), writes a fresh UUID at `revision_key`, commits and
  answers `true`. A grant passes `Some(revision it read before discover)`; a withdrawal passes
  `None` (unconditional).
- `false` refuses the grant with `consent_changed`: "The answer for this project's .tervin/ changed
  in another window while this one was being recorded. Nothing was enabled; the listing has been
  re-read." The UI already re-reads the listing on any refusal.
- **The grant names the project the listing was read from.** Revised after round 2 (P1, a link
  retargeted between the listing and the press): `WorkspaceDirectory` gains `resolved_root`, the
  canonical root `workspace_view` resolved once and discovered through, and
  `workspace_dir_consent` gains `resolvedRoot`. A grant whose `resolvedRoot` is not the root the
  command resolves is refused `workspace_changed`, as a changed digest is; the UI sends the
  `resolved_root` of the listing on screen beside its `digest`. Withdrawal takes no such check.
- Remaining, stated: **every writer has to take part.** A build before this one writes no
  revision, so its grant and withdrawal between a pending grant's read and write are not seen
  (round 2, P1); the guarantee is between builds that carry this change. A revision key absent
  because no revision-aware write has happened reads as `None`, and the first such write creates
  it. The one-second trigger-consent cache (`PROJECT_CONSENT_TTL`) is a reader and is outside
  this guarantee.
- Test: real `block_engine::Store` file, two handles. A grant reads the revision and passes the
  digest comparison; from the second handle a grant and then a withdrawal complete; the first
  grant's write is refused and `read_consent` is `Unasked`. Also: a grant over a withdrawal of an
  existing record is refused.

## C. #247, `spec_validate` answers with the whole Spec (IPC reply)

Revised after round 1 (P1 a delayed Validate landing after a newer write, P2 the truncated flag).

- `spec_validate` returns `SpecDetail` instead of `Vec<Finding>`; `validate_spec` returns
  `read_spec`'s detail whole, so findings, questions and the summary come from one snapshot.
- `api.specValidate` is typed `SpecDetail`. `useSpecs.revalidate` lands it through `adopt(next,
  null, mine)`, which keeps the reader's unsaved draft.
- **A Validate answer lands only if nothing newer about the same Spec has.** Revised after round 2
  (P1 two Validates answered out of order, P2 a write to another Spec discarding a correct
  answer). `useSpecs` keeps, per Spec id, a count of write answers landed (`save`, `approve`,
  `resolve`, `fileProposedTasks`, bumped in `adopt` for the Spec the answer is about), and one
  sequence number for Validate requests. `revalidate` captures its Spec's write count and takes the
  next Validate number; its answer is dropped if that Spec's write count moved (a write's answer
  landed after the read began, and is newer) or a later Validate was issued (whose answer
  supersedes this one whenever it lands). A write to another Spec moves only that Spec's count.
- **`adopt` keeps the list row's `listing_truncated`**, since a detail's summary is built with
  `false` and says nothing about the listing. That is true of every write's answer too, so it is
  fixed in `adopt` once.
- Tests: vitest, a detail with one open question and `specValidate` answering it resolved: the
  question is drawn resolved, the row's count is 0, a typed draft stays. A Validate started before a
  Resolve and answered after it does not replace the Resolve's detail; of two Validates answered
  out of order, the earlier one's answer is dropped; a Save of another Spec does not drop a
  Validate. A truncated row stays
  truncated after Validate. Rust: `validate_spec`'s questions agree with its findings.

## D. #258, the launch preview lists each profile id once (IPC reply contents)

- `preview_launch` builds `LaunchPreview.profiles` from the first profile per id in file order,
  which is what its own lookup (`profiles.iter().find`) and every other lookup by id resolves. A
  shadowed row is not offered; Settings still marks it shadowed with its sentence.
- Test: two `[[profile]]` with one id, different runtimes: the preview lists one row, the first.

## E. #249, every board write reads the stamp in its own transaction (board store, no schema change)

- Every public method of `tervin_work::Store` that writes opens an immediate transaction and calls
  `refuse_a_later_stamp` first, as `save_role`, `delete_role`, `save_board_rule` already do. A
  method that is one `execute` today becomes `BEGIN IMMEDIATE; refuse_a_later_stamp; execute;
  COMMIT`. No table, column, index or stamp changes; `SCHEMA_VERSION` is unchanged.
- A private helper `Store::write(|tx| ...)` does the lock, the immediate transaction and the stamp
  read, so the rule is written once.
- Test: one real board file, handle A open, a second plain `rusqlite` connection raises
  `user_version` past `SCHEMA_VERSION` (the later build's migration). Then A's
  `resolve_question` (032's case), `invalidate_approval`, `save_spec`, `move_task`, `patch_task`,
  `file`, `finish_task_launch` and `adopt_spec` each answer `FutureSchema` and the rows are
  unchanged.
- Not covered: a build older than this one cannot be changed; reads keep the open-time check.
- Revised after round 1: the guarantee is per `Store` call. A host operation made of several
  calls (a Spec save invalidates, replaces the file, then writes metadata) can have its last call
  refused `FutureSchema` after the earlier ones committed and the file was replaced; that is what
  a per-write check gives and is stated in the store's doc comment.
- The stamp test also holds the lock: a second connection opens `BEGIN IMMEDIATE`, raises
  `user_version`, and commits only after the handle's write has started waiting (the existing
  waiting-opener test's shape), so the check is shown to run under the lock. Coverage extends to
  `release_task_launch`, both port allocations, gate and verdict writes.
