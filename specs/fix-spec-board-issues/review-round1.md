# Review round 1

Codex (`codex exec --sandbox read-only --ephemeral -c model_reasoning_effort=high`), on `specs/fix-spec-board-issues/plan.md` as first written, with the brief at `docs/superpowers/plans/2026-11-19-spec-board-issues-brief.txt`. The verdict, verbatim from the `-o` file:

---

A, B, and C need revisions. D and E meet the issues as described in the plan. This was a read-only design review. I did not run the test suites. [Plan](/Users/quintinbotes/Projects/tervin-fix-specs/specs/fix-spec-board-issues/plan.md)

## A · #292 · Stale Role edits

The immediate transaction closes the gap between comparing the stored version and writing. The proposed version check still has two failure modes, so the stated remaining window is too narrow.

- **P1 · A valid legacy edit is refused.** The schema-4 fixture stores `role_old.updated_at` as `2026-09-02T00:00:00Z`, and migration preserves it. Open that Role and immediately save a colour change. The parsed timestamp formats as `2026-09-02T00:00:00+00:00`, so the byte comparison reports `Stale` without an intervening edit. Compare parsed timestamps or round-trip the raw stored token. [Legacy fixture](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-work/src/store.rs:6828) · [Timestamp codec](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-work/src/store.rs:3560)
- **P1 · A stale edit can still overwrite instructions.** Seed the Role at time `T`. A opens it. B changes its instructions with `now == T`, which the current host helper accepts and writes. A then saves a colour change using `T` and overwrites B’s instructions. The new version must advance on every successful edit under the write lock. [Host save](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-app/src/work.rs:3514) · [Store upsert](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-work/src/store.rs:2217)
- **P2 · A deletion can bypass the promised conflict handling.** Delete the Role after A opens the form and before A presses Save. The retained scoped read returns `no_such_role` before the store can return `Stale`, so the planned `role_changed` list refresh never runs. A legacy Role that gains a glyph in B can likewise hit `glyph_required` before the stale check. [Host pre-read and validation](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-app/src/work.rs:3523)

Update the Rust `RoleDraft` literals and `Store::save_role` callers, the existing deletion expectation, and the Roles form and DOM tests. The two-handle regression should exercise the host error mapping as well as the stored row. [Rust Role tests](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-app/tests/roles_and_what_a_delete_costs.rs:515) · [Roles DOM tests](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/surfaces/settings/settings.roles.dom.test.tsx:179)

## B · #290 · Workspace consent

The conditional SQL correctly refuses a grant when the original record has been deleted and the key is still absent. It compares the value at two points in time, so the stated absent-withdrawal exception is incomplete.

- **P1 · A grant can undo a withdrawal that removed a real record.** A begins a grant from an absent key and pauses. B grants consent for the same digest, then withdraws that recorded grant. A’s insert now succeeds because the key is absent again. A persisted revision that advances on withdrawal would distinguish these histories. [Proposed SQL](/Users/quintinbotes/Projects/tervin-fix-specs/specs/fix-spec-board-issues/plan.md:32) · [Withdrawal](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-app/src/state.rs:2157)
- **P1 · Recomputing the key can grant consent to the wrong project.** Open a project through a symlink to checkout A. With both consent keys absent, let discovery finish and then retarget the symlink to checkout B, which has identical `.tervin/` contents. If `record_consent_over` canonicalizes the root again as `record_consent` does today, it inserts consent for B. Resolve the project and key once and use them throughout the grant. [Project opening](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-app/src/commands.rs:8388) · [Consent key and write](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-app/src/state.rs:2103)

The UI already refreshes the listing after a refusal. Extend its consent test and the two-handle store test to cover the new conflict. The separate one-second trigger-consent cache remains outside the record-write guarantee. [UI refresh](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/lib/store.ts:7064) · [Consent cache](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-app/src/state.rs:1888)

## C · #247 · Spec validation

Returning `SpecDetail` solves the ordinary mismatch. The host builds findings and the open-question count from the same questions, and `adopt(next, null, mine)` preserves the document draft. The reply still needs ordering and list-state handling.

- **P1 · A delayed Validate can put an answered question back on screen.** Start Validate while Q is open and delay its reply. Click Resolve in the same selection and deliver that reply first. Then deliver Validate. Both requests have the same selection generation, so the old detail and its count of one replace the resolved detail and count of zero. The controls allow this overlap. [Reply adoption](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/surfaces/specs/useSpecs.ts:332) · [Resolve control](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/surfaces/specs/SpecFiles.tsx:483)
- **P2 · Validate can erase the truncated-list warning.** Use a capped scan where only one of the first 512 candidates is a regular Spec and the others are directories named `*.md`, with another Spec beyond the cap. The sole listed row has `listing_truncated: true`. Validate replaces it with a detail summary carrying `false`, which removes the warning while the list is still incomplete. Keep the listing flag when adopting a detail. [List scan](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-app/src/work.rs:2340) · [Detail summary](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-app/src/work.rs:2605) · [UI flag](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/surfaces/specs/useSpecs.ts:495)

The snapshot guarantee applies to the file bytes and the question data used to build this reply. Database reads remain separate, and the response can age in transit. Update the existing Rust `.iter()` assertions to use `.findings` and the Vitest mocks to return `SpecDetail`. [Rust validation tests](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-app/tests/spec_files_and_review_state.rs:465) · [Vitest mocks](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/surfaces/specs/usespecs.test.ts:392)

## D · #258 · Duplicate launch profiles

First per ID in file order matches both preview selection and `ProfileConfig::get`. Settings still draws and marks shadowed entries. I found no wrong selection or additional race in the proposed filtering. A generated preview retains its prepared profile if the file is later edited. **P3 ·** In the regression test, assert that the advertised runtime and the prepared profile both come from the first entry. The existing profile-row tests should stay as written. [Preview lookup](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-app/src/work.rs:4438) · [Config lookup](/Users/quintinbotes/Projects/tervin-fix-specs/crates/agent-runtime/src/profile.rs:663) · [Profile-row tests](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/lib/profiles.test.ts:12)

## E · #249 · Board schema guards

I counted 30 public board mutation methods, including both port allocation entry points, which share one private writer. Taking the immediate transaction before the stamp read satisfies #249 across those paths. A migration that wins the lock is seen before board SQL runs. A writer that wins first completes before the migration. Preserve `decide_verdict`’s distinct commit error after its external step. [Port writers](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-work/src/store.rs:1705) · [Verdict commit](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-work/src/store.rs:2632)

- **P2 · The guarantee ends at each Store transaction.** Start saving a Spec, let approval invalidation commit, then have a newer connection commit its stamp before the final `save_spec`. The Markdown replacement can succeed and the final board write can return `FutureSchema`. That partial result is consistent with the per-write guarantee. The plan should state the limit. [Spec save sequence](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-app/src/work.rs:2724)
- **P3 · Strengthen the stamp test and clarify the read wording.** A stamp committed before the call cannot distinguish a check under the lock from one before it. Adapt the existing waiting-opener test so a writer waits while the migration holds the lock. Extend coverage beyond the eight named methods, especially launch-claim release, port allocation, and gate and verdict writes. `role`, `roles`, and `board_rules` already recheck the stamp on reads. [Waiting-opener test](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-work/src/store.rs:8246) · [Guarded Role read](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-work/src/store.rs:2273) · [Guarded rule read](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-work/src/store.rs:2481)

Across A–E, I expect no edits to the IPC registration, export reachability, or capability audits. The plans retain the command names, callers, exported UI functions, and grants those tests inspect. [IPC registration](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/lib/ipc.registered.test.ts:91) · [Export reachability](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/lib/exports.reachable.test.ts:124) · [Capability audit](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-app/tests/capability_surface.rs:370)

A: NO-GO  
B: NO-GO  
C: NO-GO  
D: GO  
E: GO