# Review round 3

Codex, same command and brief with a round-3 paragraph appended, on the plan as revised after round 2. The last round the cap allows. The verdict, verbatim from the `-o` file:

---

Round 3 leaves blockers in A, B, and C. I used the issue descriptions in the plan and assessed test impact from source inspection. [Plan](/Users/quintinbotes/Projects/tervin-fix-specs/specs/fix-spec-board-issues/plan.md)

### A · #292 · Stale Role edits

Parsed equality handles legacy timestamp spellings. Checking before glyph validation, refreshing on either deletion code, and advancing the version under the write lock address round 1. Disabling the fields and Save addresses the exact second-submit race from round 2. The transaction closes the compare-and-write window for participating writers.

- **P1 — A valid edit is refused while a writable version remains.** Seed a Role at `9999-12-31T23:59:59.999999Z` and submit a colour change with ordinary `now`. The proposed microsecond step crosses into year 10000, so the save refuses even though `9999-12-31T23:59:59.999999001Z` is writable. The current host also maps every `Invalid` from this store call to `role_name_taken`, so the new refusal needs its own mapping. [Version rule](/Users/quintinbotes/Projects/tervin-fix-specs/specs/fix-spec-board-issues/plan.md:27) · [Timestamp codec](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-work/src/store.rs:3560) · [Host error mapping](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-app/src/work.rs:3569)
- **P1 — A legacy Role can be bound to the wrong project.** Open an unbound Role in project X, type an edit, then open project Y through a project link while Settings stays mounted. Press Save on the still-open form. The host takes Y as the current project, the unbound Role passes Y’s scoped read, and the matching version lets the save bind it to Y. [Project link handler](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/App.tsx:778) · [Role save command](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-app/src/work.rs:1534) · [Scoped Role read](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-work/src/store.rs:2273)
- **P2 — The pending save can still act on a different form.** Save Role X, hold the reply, and click Edit on Role Y. The row’s Edit button replaces the form even with its fields and Save disabled. Deliver X’s success and Y’s form closes. Deliver a conflict instead and X’s error appears under Y. [Save completion](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/surfaces/settings/roles.tsx:161) · [Edit control](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/surfaces/settings/roles.tsx:264)
- **P2 — The remaining window needs a mixed-build qualification.** Open a Role in an old build, change its instructions in a revised build, then save a colour change from the old form. The old upsert can still overwrite the revised instructions because the schema stamp stays the same and the old writer performs no version comparison. [Existing upsert](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-work/src/store.rs:2204) · [Schema scope](/Users/quintinbotes/Projects/tervin-fix-specs/specs/fix-spec-board-issues/plan.md:122)

Update Rust draft literals and store callers, the deletion fixture, and the UI form and delayed-reply tests. [Deletion fixture](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-app/tests/roles_and_what_a_delete_costs.rs:524) · [Roles DOM tests](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/surfaces/settings/settings.roles.dom.test.tsx:179)

### B · #290 · Workspace consent

The revision transaction meets the grant-ordering requirement from the initial revision read through commit for participating writers, including an absent record that is granted and withdrawn in between. Capturing one key and checking the displayed root address both earlier symlink-retarget grant cases. The mixed-build exception and the one-second reader cache are accurately stated.

- **P1 — Withdrawal can revoke the wrong project.** Give X and Y separate grants. Open X’s listing through a symlink, retarget it to Y, then click Withdraw on X’s still-visible listing. The proposed withdrawal skips the root check, deletes Y’s consent, and advances Y’s revision. X remains enabled. Withdrawal needs the listing’s project identity even when the digest has changed. [Planned withdrawal](/Users/quintinbotes/Projects/tervin-fix-specs/specs/fix-spec-board-issues/plan.md:72) · [Withdrawal control](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/components/WorkspaceDirectory.tsx:553) · [Consent deletion](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-app/src/state.rs:2157)
- **P2 — The project check identifies a pathname.** Display an ungranted checkout at `/tmp/project`, rename it aside, and put another checkout with identical `.tervin/` bytes at `/tmp/project`. The old listing passes both checks, and the replacement becomes enabled. This is an additional limit of the listing-to-checkout guarantee. [Root and digest checks](/Users/quintinbotes/Projects/tervin-fix-specs/specs/fix-spec-board-issues/plan.md:72) · [Digest construction](/Users/quintinbotes/Projects/tervin-fix-specs/crates/block-engine/src/workspace_dir.rs:617)

Update the listing fixtures, click-payload assertions, and consent behavior tests. [Consent DOM tests](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/components/surfaces.dom.test.tsx:2651)

### C · #247 · Spec validation

Returning `SpecDetail` meets the reply-shape requirement. Findings, questions, and the open count share the file snapshot and question data. `adopt` preserves the document draft and the list’s truncation flag. Per-Spec write counts fix round 2’s unrelated-save case, and request numbering fixes its two-Validate case when the host reads in request order. The remaining freshness window is wider than the plan states.

- **P1 — An older write reply can restore an open question.** Resolve Q1 locally and hold its reply after the host has built it with Q2 open. Resolve Q2 in another window, then Validate locally. If Validate lands first, the delayed Q1 reply overwrites its detail and list count. If the Q1 reply lands first, its counter increment discards the newer Validate snapshot. The reopened Q2 control can then overwrite the other window’s answer because the host checks question membership and updates the resolution unconditionally. [Reply adoption](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/surfaces/specs/useSpecs.ts:332) · [Resolve handler](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-app/src/work.rs:2923) · [Resolution write](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-work/src/store.rs:1377)
- **P2 — A Validate on another Spec can still discard a correct list update.** Validate X after another window resolves its last question and hold the reply. Select Y and Validate it. The global sequence discards X’s answer, leaving X’s row at one open question. `adopt` already allows summaries to update after the selection moves, so supersession needs to be scoped by Spec too. [Validate sequencing](/Users/quintinbotes/Projects/tervin-fix-specs/specs/fix-spec-board-issues/plan.md:97) · [List adoption](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/surfaces/specs/useSpecs.ts:327)
- **P1 — A refresh can discard a typed question answer.** Type a resolution for Q without submitting it. Remove Q from the Markdown in another editor, then Validate. The new detail omits Q and unmounts the component holding the typed answer. The preserved document draft is separate from that input. [Question assembly](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-app/src/work.rs:2446) · [Question input state](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/surfaces/specs/SpecFiles.tsx:453)

Update the Rust `.findings` assertions and Vitest reply mocks. [Rust validation tests](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-app/tests/spec_files_and_review_state.rs:492) · [Vitest mocks](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/surfaces/specs/usespecs.test.ts:393)

### D · #258 · Launch profiles

First per ID matches preview selection and runtime lookup. The prepared preview retains the captured profile, and I found no wrong-selection case. **P3** — Have the duplicate-profile regression assert both the advertised runtime and the prepared profile. [Preview lookup](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-app/src/work.rs:4441) · [Settings profile rows](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/lib/profiles.ts:43)

### E · #249 · Board schema guards

Checking the stamp first under the immediate transaction covers all 30 public board mutation methods. The per-call limit is accurate, including a Spec save whose file replacement precedes a refused metadata write. The waiting-writer regression addresses round 1. **P3** — Say existing read checks are preserved, since `role`, `roles`, and `board_rules` already recheck the stamp. Preserve `decide_verdict`’s distinct commit error after its external step. [Guarded reads](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-work/src/store.rs:2273) · [Verdict commit](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-work/src/store.rs:2632)

Across A–E, I expect the IPC registration, export reachability, and capability audits to pass as written. The plan retains the command names, callers, exports, and grants those audits check. [IPC registration](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/lib/ipc.registered.test.ts:91) · [Export reachability](/Users/quintinbotes/Projects/tervin-fix-specs/ui/src/lib/exports.reachable.test.ts:124) · [Capability audit](/Users/quintinbotes/Projects/tervin-fix-specs/crates/tervin-app/tests/capability_surface.rs:370)

A: NO-GO  
B: NO-GO  
C: NO-GO  
D: GO  
E: GO

---

## Outcome at the cap

D (#258) and E (#249) are GO and are built on this branch. A (#292), B (#290) and C (#247) are NO-GO after three rounds and are left out; each issue carries a comment with the findings that stood.
