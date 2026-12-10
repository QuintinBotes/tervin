# Review round 2

Codex, same command and brief with a round-2 paragraph appended, on the plan as revised after round 1. The verdict, verbatim from the `-o` file:

---

Read-only review of the revised plan against the working tree on `fix-spec-board-issues`. I used the issue descriptions in the plan and did not run the tests.

The planned changes retain the command names, callers, UI exports, and capability grants. I expect no edits to the three consistency audits. The behavior tests that need to move are listed below. [IPC registration](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/lib/ipc.registered.test.ts:91) · [Export reachability](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/lib/exports.reachable.test.ts:124) · [Capability audit](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-app/tests/capability_surface.rs:370)

### A · #292 · Stale Role edits

The revised comparison closes the round-one stale-write cases for participating writers. Parsed equality handles the schema-4 spelling, the host check precedes glyph validation, and the store checks the version and row existence under the write lock. The two deletion paths both refresh the list. The transaction closes the compare/write window, but the planned version arithmetic and the form still have concrete failure cases. [Plan](/Users/quintinbotes/Projects/tervin-fix-specs/specs/fix-spec-board-issues/plan.md:12) · [Scoped Role read](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-work/src/store.rs:2273)

- **P1 — A valid stored version can become unreadable.** Seed a Role at `9999-12-31T23:59:59.999999Z`, open it, and save a colour edit with an ordinary current `now`. Adding one microsecond makes the store write a `+10000` year. The RFC 3339 parser used by subsequent Role reads requires a four-digit year. Check that the chosen version round-trips before committing it. [Timestamp codec](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-work/src/store.rs:3560)
- **P1 — A delayed success can discard the draft the conflict path promises to keep.** Save instructions `one` and hold the success reply after it commits. Type `two` and save again from the still-open form. That request correctly gets `role_changed`. Now deliver the first success. The existing success handler closes the form, discarding `two`. Guard completion against the submitted form or prevent edits while the save is pending. [Save handler](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/surfaces/settings/roles.tsx:161) · [Editable instructions](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/surfaces/settings/roles.tsx:484)

Update the Rust draft literals and store calls, the TypeScript `RoleDraft` type, and the exact form-payload assertion. The existing deletion test should send a valid version and still expect `no_such_role`. [Form assertion](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/surfaces/settings/usesettings.test.ts:468) · [Deletion test](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-app/tests/roles_and_what_a_delete_costs.rs:524)

### B · #290 · Workspace consent

The revision closes the round-one grant/withdraw/grant race when both writers update the revision. Capturing the keys once also closes the reported alias retarget after grant discovery. The stated window is incomplete. An absent revision means no **revision-aware** write has occurred, and the one-second trigger cache is correctly outside the write guarantee. [Plan](/Users/quintinbotes/Projects/tervin-fix-specs/specs/fix-spec-board-issues/plan.md:49) · [Trigger cache](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-app/src/state.rs:1888)

- **P1 — An older build can still have its withdrawal undone.** Start with neither key present. Pause a revised grant after it reads `None`. In an older build sharing the database, grant and then withdraw. The consent row is gone and the revision remains absent. The pending revised grant passes its comparison and restores consent. The guarantee needs to account for mixed-build writers or state that it requires every writer to participate. [Existing grant and withdrawal](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-app/src/state.rs:2140)
- **P1 — A listing can authorize a different checkout before the grant starts.** Open through a symlink to checkout A and display its listing. Retarget the symlink to checkout B with byte-identical `.tervin/` contents, then press Enable on the old listing. The UI sends only the digest, so the revised command resolves B, finds the same digest, and grants B. Bind the grant to the canonical project identity shown with the listing. [Project opening](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-app/src/commands.rs:8388) · [Consent click](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/lib/store.ts:7064) · [Identical-checkout fixture](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-app/src/state.rs:2973)

Extend the workspace consent behavior tests to check conflict refusal and refresh. A project-bound grant would also change the existing click-payload assertion. [Consent DOM tests](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/components/surfaces.dom.test.tsx:2651)

### C · #247 · Spec validation

Returning the whole detail meets the reply-shape requirement. Findings, questions, and the open count share the same file snapshot and question data. The revised `adopt` call preserves the document draft and the list’s truncation flag. The counter handles the round-one Validate/Resolve ordering, but reply arrival does not establish which snapshot is newer. [Host detail assembly](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-app/src/work.rs:2592) · [UI adoption](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/surfaces/specs/useSpecs.ts:332)

- **P1 — A delayed Validate can still reopen an answered question on screen.** Validate reads Q open and its reply is delayed. Resolve Q in another window. Validate again and deliver the resolved reply first, then the original reply. Both requests share the selection generation and `written` value. The original reply restores the open question and count of one. The Validate control permits both requests. [Validate handler](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/surfaces/specs/useSpecs.ts:451) · [Validate control](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/surfaces/specs/SpecFiles.tsx:384)
- **P2 — A write to another Spec can discard a correct refresh.** Hold the reply to Save on X. Select Y, resolve Y’s question in another window, and start Validate on Y. Deliver X’s Save reply first. It updates X’s list row and advances the proposed hook-wide counter. Y’s correct Validate reply is then discarded. Track write adoption per Spec and supersede older Validate requests for that selection. [Selection and adoption](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/surfaces/specs/useSpecs.ts:277) · [Proposed counter](/Users/quintinbotes/Projects/tervin-fix-specs/specs/fix-spec-board-issues/plan.md:81)

Update the Rust assertions to read `.findings` and the Vitest mocks to return `SpecDetail`. [Rust validation tests](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-app/tests/spec_files_and_review_state.rs:466) · [Vitest mocks](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/surfaces/specs/usespecs.test.ts:392)

### D · #258 · Launch profiles

First per ID in file order matches preview selection and config lookup. I found no new wrong selection or race. An already prepared preview retains the profile it captured, and Settings continues to show shadowed rows. **P3** — Assert that both the advertised runtime and the prepared profile come from the first entry. The existing profile-row tests still describe Settings correctly. [Preview lookup](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-app/src/work.rs:4442) · [Config lookup](/Users/quintinbotes/Projects/tervin-fix-specs/crates/agent-runtime/src/profile.rs:663) · [Profile-row tests](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/lib/profiles.test.ts:18)

### E · #249 · Board schema guards

The immediate transaction followed by the stamp check meets #249 across all 30 public board mutation methods, including both port allocation entry points. I found no new wrong outcome within a guarded call. The revised per-call limit is accurate. A Spec save can commit approval invalidation and replace the Markdown before its metadata write sees the later stamp and refuses. The waiting-writer test addresses round one’s timing concern. Preserve `decide_verdict`’s distinct commit error after its external step when introducing the helper. [Spec save sequence](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-app/src/work.rs:2726) · [Verdict commit](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-work/src/store.rs:2632) · [Waiting-opener test](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-work/src/store.rs:8246)

**P3 — Clarify the read wording.** Say existing read checks are preserved. `role`, `roles`, and `board_rules` already recheck the stamp in their own read transactions. The expected test changes are in the board store. [Role reads](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-work/src/store.rs:2273) · [Board-rule read](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-work/src/store.rs:2481)

A: NO-GO  
B: NO-GO  
C: NO-GO  
D: GO  
E: GO