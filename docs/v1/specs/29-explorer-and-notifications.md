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

**Established, 2026-08-19 — Time Sensitive is not missing code.** The "first establish
per row" step was run and this row came back a third way the brief did not anticipate:
neither unimplemented nor implemented-but-unobserved, but *unreachable*. Setting
`UNNotificationInterruptionLevel.timeSensitive` needs the
`com.apple.developer.usernotifications.time-sensitive` entitlement, Apple issues that
only against a paid Developer provisioning profile, and SECURITY.md records unsigned as
a decision rather than a gap. So the API call could be written and could never be
observed working — and the honesty rule forbids upgrading the row on the strength of
code that exists, which is the same mistake as upgrading it on the strength of
configuration. Writing it would leave a permanently dead call whose only effect is to
make the row look closer than it is. The row therefore stays `Absent`, and its reason
names both the entitlement and the signing that gates it;
`tests/macos_capabilities.rs::the_time_sensitive_row_names_code_signing_as_what_it_would_take`
holds it there. `notify_focus_filter` is absent for the same reason and has the same
guard. **If Tervin is ever signed, both rows become buildable and this paragraph is the
thing to revisit.**

*Exit:* every row is either implemented+documented-for-observation, built, or recorded
above as gated on something other than code; no row's label claims more than was
observed. The capability walk stays green.

## Verification

```sh
cargo test --workspace --no-fail-fast
pnpm exec vitest run
```
