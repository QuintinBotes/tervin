# #250, review round 2 (2026-12-10)

`codex exec --sandbox read-only --ephemeral -c model_reasoning_effort=high`, recorded as written.

The duplicate-approval check holds at `f7102f58`. `approve_spec` checks the same snapshot it hashes and refuses every repeated parsed `Question::text`, even when both bullets show answers. I found no new refusal for a file with unique question texts. A repaired file can gain the intended nonblocking notice for a stored answer. The remaining correctness problem is what happens to an answer draft when the **first** duplicate is reworded. [Approval check](crates/tervin-app/src/work.rs:2941) · [Duplicate finding](crates/tervin-app/src/work.rs:3914)

### Findings

- **P2 · Introduced — rewording the first duplicate moves its draft onto the surviving bullet.** I mounted `SpecFiles` in React/jsdom with two open `Which cache?` bullets sharing row `q`. I typed `Redis` in the first box and `SQLite` in the second, then refreshed the detail with only the first bullet reworded to `Which remote cache?`. At HEAD the reworded box was empty, the surviving second box showed `Redis`, and pressing its Resolve button submitted `(q, Redis)`. The person’s `SQLite` draft disappeared. At `689af73b`, React left an extra stale control, but the surviving second control retained and submitted `SQLite`. The new key gives the surviving bullet the old first bullet’s `q-0` state. A repair needs to avoid carrying a draft across that ambiguous change. [Question key](ui/src/surfaces/specs/SpecFiles.tsx:317) · [Draft and Resolve](ui/src/surfaces/specs/SpecFiles.tsx:464)
- **P2 · Introduced — the stored-answer notice can report a false history.** Save two fresh unanswered `Q?` bullets. The Save response returns distinct rows `q1` and `q2`. In another window reword the second to `R?`, then submit `B` from the original window’s second control. Resolve accepts `q2`. The repaired detail correctly preserves `B` as a note, but says it was “given while the file held that question more than once.” The file held `Q?` only once when `B` was given. The board supports saying it holds `B` for the text `Q?`. It does not record the file contents at submission. There is also a first-read discrepancy with the plan: save fresh duplicate bullets with file resolutions `A` and `B`, and the Save response shows `B` both on the second bullet and in the supposedly undrawn-answer notice. The lookup examines only the first matching view. [Row minting](crates/tervin-app/src/work.rs:2490) · [Notice](crates/tervin-app/src/work.rs:2547) · [Resolve check](crates/tervin-app/src/work.rs:3025)

### Round 1 disposition

| Round 1 finding | Round 2 result |
|---|---|
| P1, preferentially selecting an answered legacy row | **Fixed.** With `q1` open and only `q2` answered `Redis`, rewording the second bullet and giving it `Memcached` leaves the first open. Approval is refused. |
| P1, stale second control writes to the surviving first bullet | **Still stands, pre-existing and explicitly deferred.** When both controls already share `q`, submitting `Yes` from the stale second control after the second bullet is reworded writes `Yes` to the surviving first one. This requires no draft migration. |
| P2, legacy board answer `B` disappears after repair | **Fixed for the reported repair.** With `A` and `B` on separate stored rows, rewording one bullet leaves `B` visible in a nonblocking finding. It supplies no resolution to the new text. |
| P2, resolving the second bullet from a fresh Save hides the first bullet’s file answer | **Round 1 regression fixed.** The Save again returns distinct IDs. The older board-over-file precedence still applies on reread. For example, an existing row holding `SQLite` can still make two bullets display `SQLite` when the second file line says `Memory`. |
| P2, inserting a distinct question above a unique question clears its draft | **Fixed.** I verified that both revisions retain the draft in this case. The first-duplicate repair above is a different edit. |

The row join and answer precedence match `689af73b`. The architecture document accurately describes the approval gate. The plan’s statement about existing approvals needs one qualification: an in-app Save or Resolve invalidates approval. An external file edit leaves the stored status in place and the UI reports the digest mismatch. [Row join and precedence](crates/tervin-app/src/work.rs:2479) · [Plan](specs/fix-owner-policy/plan.md:84) · [Stale approval display](ui/src/surfaces/specs/SpecFiles.tsx:406)

### Test coverage

The fully answered duplicate fixture would fail if the duplicate blocker were removed. The legacy fixture would fail if `B` disappeared or were promoted onto the first open bullet, including when its answer timestamp equals its creation timestamp. Both fixtures reword the **second** bullet. Neither exercises the first-bullet draft transition or a submission to `q2` after repair. The legacy fixture also expects refusal after repair in every case, so it does not prove that a fully answered repaired Spec with a *distinct retained answer notice* can be approved. [Approval test](crates/tervin-app/tests/spec_files_and_review_state.rs:374) · [Legacy repair test](crates/tervin-app/tests/spec_files_and_review_state.rs:398)

`pnpm lint` and `pnpm typecheck` passed. The React results above came from direct component runs against both revisions. The host results are code traces. The read-only sandbox blocked Cargo’s build lock and Vitest’s temporary files.

**NO-GO**
