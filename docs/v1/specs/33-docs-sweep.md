# Spec 33 — Documentation sweep over everything the gap programme landed

Re-run the method of `12-docs-truth.md` and `24-docs-describe-what-exists.md` over the
tree as specs 27-32 left it. Those two passes made the documentation true as of commit
`4dabba7`; roughly forty commits have landed since, including new user-facing surfaces
(explorer, updater, tmux -CC, ctl) that README and ARCHITECTURE may not name at all.

## Slices

### 33.1 — Survey the drift
Diff what the docs say against what the tree ships since `4dabba7`: README feature
claims, ARCHITECTURE's crate descriptions, AGENTS.md's capability statements,
COMPONENTS.md against the components that now exist, COMPETITIVE-SPEC §2/§3 against
the gaps the programme closed (its gap list is now partly stale — say which rows), and
the competitive review's own §3 where a gap has since been closed. *Exit:* a written
list of every stale sentence, each with the commit that staled it.

### 33.2 — Correct, and guard what recurs
Fix every finding. Where the same class of drift has now happened twice, add the
machine check that ends it, following `docs-consistency.test.ts`'s pattern. Counts
follow the rule: measured or pointed at `test-counts.json`, never typed. *Exit:* the
findings list is empty, the new guards red-turn on their own defects.

### 33.3 — CHANGELOG and the ledger
Every spec 30-32 entry lands under Unreleased in the changelog ledger's own terms —
what a user of the next build gets, not what somebody planned. *Exit:*
`docs.changelog.test.ts` green with the placeholder reasons for 30/31/32 replaced by
real entries.

### 33.4 — The manual script, whole
`docs/MANUAL-TEST.md` gains a box for every human-observable behaviour specs 27-32
added (updater consent and sentence, explorer toggle and chord, tmux -CC attach,
`tervin ctl` gating, AppleScript verbs, plan-file into Plan surface, handoff surviving
a surface switch, reasoning live) — and the document's front section gains a **single
ordered walkthrough**: the shortest path through the app that touches every section
once, written so a person can run the whole book top to bottom in one sitting without
re-deriving the order. The counting tests pin the new totals. *Exit:* every new surface
has a box; the walkthrough names every section; `manual-test.test.ts` green.

## Verification
```sh
cargo test --workspace --no-fail-fast && pnpm exec vitest run
```
