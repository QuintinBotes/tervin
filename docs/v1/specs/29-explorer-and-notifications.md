# Spec 29 — The file explorer zone, and notifications finished

Two owner requests from the 2026-08-18 testing session.

## Slices

### 29.1 — A file explorer sidebar, the way Warp has one

A persistent project tree beside the tab list: folders expandable, files listed, opening
into the workspace. The backend exists — `crates/file-index` (gitignore-aware walk,
629 files indexed in 9ms at launch) and `FileExplorer.tsx`. What is missing is the tree
as a first-class piece of workspace chrome.

Constraints that are not optional: Paper Chrome's five zones are the IA — this extends
an existing zone rather than adding a floating panel; the well stays darkest; no icons
in coloured circles, no emoji; **selecting a file fills the pane and does not run** —
the picker rule, and the explorer is a picker. Read docs/DESIGN.md and
docs/COMPONENTS.md for pinned geometry first; COMPETITIVE-SPEC.md for what Tervin
refuses to build.

*Exit:* the tree renders the real index, expands/collapses, respects gitignore, and a
DOM test asserts selection writes to the pane without a carriage return. design-doc
tests stay green or are updated with reasons.

### 29.2 — The Notification Center rows that say Partly, finished honestly

Settings → macOS shows "Agent needs approval", "Thread finished or failed", "Long
command completed" at Partly, and "Time Sensitive for permissions" Absent. **The Partly
may be the honesty rule working**: delivery can only be observed from a built
Tervin.app, because a process with no bundle gets no notification centre — which is
`pnpm app` and every test binary. First establish per row: unimplemented, or
implemented-but-unobserved? Code that is complete and unobservable stays Partly with
its note until someone runs the built app; the deliverable for such a row is a
MANUAL-TEST.md §macOS box telling the owner exactly what to click in the built bundle
and what to expect, so their next `pnpm app:build` upgrades the level on evidence.
Genuinely missing code gets built: Time Sensitive needs the interruption-level
entitlement and the API call, gated behind the same observed-working rule.

*Exit:* every row is either implemented+documented-for-observation or built; no row's
label claims more than was observed. The capability walk stays green.

## Verification

```sh
cargo test --workspace --no-fail-fast
pnpm exec vitest run
```
