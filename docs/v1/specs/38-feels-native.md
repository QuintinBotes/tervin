# Spec 38 — Resizing, and an explorer that looks like a tree

Owner findings #1, #2 and #3, 2026-08-22. All three are the same complaint from different
angles: under the mouse, the workspace does not feel like a native macOS app.

**These cannot be verified in jsdom.** A pointer-tracking bug is invisible to it, which is
exactly why 3,237 green tests never saw #1. Every claim here needs the e2e lane (a real
window, real pointer events) or a stated admission that it was not observed.

## Slices

### 38.1 — A divider tracks the pointer
"Resizing split panes is horrible and I have no control, it jumps to different sizes."
`HANDOFF.md` records a *related* past defect — a divider that looked unresizable because
the target was 5px — so the hit target may have been fixed while the drag never was.
Diagnose before changing: does it quantise to a step, is it re-rendering per frame and
losing the pointer, is `setPointerCapture` used at all? It must track 1:1 and keep tracking
when the pointer leaves the divider mid-drag. *Exit:* an e2e drag moves the divider to a
position proportional to the pointer, and a drag that wanders off the divider still works.

### 38.2 — The explorer column resizes
It is fixed width today; Warp's is draggable. Same drag machinery as 38.1 — if a shared
implementation falls out of that slice, use it rather than writing a second one. Persist the
width the way other appearance settings persist. *Exit:* an e2e drag resizes it, and the
width survives a restart.

### 38.3 — The explorer looks like a tree, not a table of records
Today: a full-width hairline under every row, ~80px of vertical padding so barely fifteen
entries fit a full-height column, no file-type glyphs, the disclosure triangle far from the
label, an "Open" text button adding a second column of noise on markdown rows, and a
permanent two-line paragraph pinned at the bottom.

The reference the owner gave is Warp's: tight rows, no separators, file-type icons,
indentation carrying hierarchy, disclosure adjacent to the name.

**What does not move:** Paper Chrome's rules — no icons in coloured circles, no emoji,
colour never as decoration, the well stays darkest. A *monochrome* file-type glyph set is
none of those things and is allowed. `docs/DESIGN.md` and `docs/COMPONENTS.md` pin geometry
and `ui/src/design/*.test.ts` read numbers back out of `base.css`: change a pinned number
**with** its reasoning, in the document, rather than working around the test.

The bottom paragraph is real information (see spec 39's wording work) but must not be
permanent furniture. *Exit:* row height and separator treatment are pinned with their
reasoning; a full-height column shows substantially more entries than fifteen; the design
tests pass against the new numbers.

## Verification
```sh
cargo test --workspace --no-fail-fast && pnpm exec vitest run && pnpm e2e
```
