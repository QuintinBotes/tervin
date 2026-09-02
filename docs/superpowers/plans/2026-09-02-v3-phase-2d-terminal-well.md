# Tervin v3, phase 2d: the terminal well. Implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** xterm.js 6.0 with the ladder `webgl` then `dom`; form A of the glass-card well (decorations on the renderer Tervin has) with its seven measurements written into `docs/PERFORMANCE.md` on the harness that document already uses; form B (one xterm instance per finished Block) as the second prototype with its four measurements; both forms switchable in Settings so the owner runs them and chooses; the choice and its numbers recorded when the owner has made it. The plan does not choose (decision 37).

**Architecture:** Every invariant of CLAUDE.md survives both forms: scrollback stays inside xterm, bytes never become JSON, the OSC scanner is a tap, the alternate screen pauses capture, the fallback ladder survives a GPU crash. Form A is a decoration registry beside `TerminalPane.tsx`'s existing per-Block markers: one bottom-layer `backgroundColor` decoration per row of a Block, one top-layer decoration element per Block hosting a React portal with the header, and `foregroundColor` decorations per path span driven by the link provider's own matcher. Form B is a second `WellForm` that mounts a read-only xterm per finished Block above the live one, each fed from `serialize` of the Block's rows. A measurement is an e2e spec on the real app with `performance.now()` marks, medians of five, in the register `PERFORMANCE.md` uses.

**Tech Stack:** `@xterm/xterm` 6.0.0, `@xterm/addon-webgl` at the 6.0.0 tag, `@xterm/addon-fit`, `@xterm/addon-image` 0.9.0, `@xterm/addon-search`, `@xterm/addon-serialize` 0.14.0, `@xterm/addon-unicode11`; the e2e harness under `tests/e2e/` (`pnpm e2e:build`, WebDriver, `tauri-plugin-wdio-webdriver`).

**Spec:** `docs/superpowers/specs/2026-09-01-tervin-v3-glow-design.md` section 11 and section 13's renderer row; `docs/research/2026-09-01-terminal-renderer-options.md` sections 1.1 to 1.9 and "Open questions that only a prototype can answer"; the design's block at `Tervin.dc.html` lines 215 to 236 and design update 3's "Terminal" paragraph (form A: the header over the prompt row, a curtain collapse; form B: an inserted row, a collapse that takes no height).

## Global Constraints

As 2a's, plus:
- **Nothing here changes what the terminal shows.** The bytes reach xterm untouched; a decoration colours cells or hosts DOM above them; the shell's prompt text stays in the buffer for copy, search and serialize.
- **A measurement is taken, not reasoned.** Each row written into `PERFORMANCE.md` names the command, the machine, the build profile, the count of launches and the median with its range, and what it does not cover, in that document's own register. A number without a method is not written.
- **Both forms ship behind one setting** (`appearance.wellForm: "a" | "b"`, default `"a"`) until the owner chooses; Settings → Appearance says both are prototypes under measurement and what each gives up. When the owner chooses, the other form is deleted in the commit that records the choice.
- **`handles.marks`' bound** (500 today) is a named constant with its reasoning; form A raises it only to a number a measurement supports.

---

### Task 1: xterm.js 6.0, and the ladder becomes webgl then dom

**Files:**
- Modify: `package.json` and `pnpm-lock.yaml` (`@xterm/xterm` 6.0.0 exact, `@xterm/addon-webgl` at the version published from the 6.0.0 tag, `@xterm/addon-fit`, `@xterm/addon-search`, `@xterm/addon-unicode11` at their 6.0-compatible versions with `^` removed; `@xterm/addon-canvas` removed), `ui/src/lib/renderer.ts` (`RendererMode = "webgl" | "dom"`, `ORDER = ["dom", "webgl"]`, the doc comment says the canvas rung went with 6.0.0 and why the ladder still survives a crash), `ui/src/lib/renderer.test.ts`, `ui/src/app.renderer.dom.test.tsx`, `ui/src/components/terminal-lazy-addons.dom.test.tsx`, `ui/src/components/SettingsPanel.tsx` (the renderer rows offer two), `ui/src/components/TerminalPane.tsx` (the canvas addon import and branch go; the `allowProposedApi: true` stays; any 6.0 API rename the typecheck names), `ui/src/lib/ci.supplychain.test.ts` and `ui/src/lib/supplychain.counts.test.ts` if they read the dependency list, `docs/PERFORMANCE.md` (a line under "What else has been measured": the 6.0 upgrade re-ran the five-pane launch and `term.open` per pane at five and twelve, with the numbers), `docs/ARCHITECTURE.md` ("Renderer fallback survives a GPU crash" names two rungs), `CLAUDE.md` (the invariant line names `webgl → dom`), `docs/DESIGN.md` if it names the ladder, `CHANGELOG.md` Unreleased, `docs/superpowers/TODO.md`.

**Rulings carried into this task:**
- The upgrade lands before decorations multiply (spec section 11's last bullet) and is its own commit.
- The measurement of `term.open` per pane is re-taken on 6.0 with the harness `PERFORMANCE.md` describes, because 6.0 changed the decoration and render services (#5088, #5102) and a number from 5.5 is not a number from 6.0.

- [ ] **Step 1: Upgrade and typecheck.** `pnpm add @xterm/xterm@6.0.0 ...` per Files; `pnpm typecheck`; fix renames. Run `pnpm exec vitest run src/components/terminal-*.dom.test.tsx src/lib/renderer.test.ts src/app.renderer.dom.test.tsx src/components/terminal-lazy-addons.dom.test.tsx`.
- [ ] **Step 2: The ladder.** Two rungs; the tests that walked three walk two; Settings offers two.
- [ ] **Step 3: Measure** `pnpm e2e:build` then the five-pane and twelve-pane launch marks as `PERFORMANCE.md`'s "How it was measured"; write the row.
- [ ] **Step 4: Verify and commit.** Full vitest; `cargo` untouched. Commit: `xterm.js 6.0, and the ladder is webgl then dom`. TODO line done.

---

### Task 2: Form A: the glass well on decorations

**Files:**
- Create: `ui/src/terminal/blockcards.ts` (the registry: `openCard(term, blockId, startMarker)`, `extendCard(blockId, rows)`, `closeCard(blockId, status)`, `collapse(blockId)`, `disposeAll()`; one `layer: "bottom"` `backgroundColor` decoration per row at `width: term.cols` in the flat card colour (`--tervin-block-card`, a new token the flat chromes set to their `blockHover` and Glow to `#12131A`), one top-layer decoration on the Block's first row whose element hosts the header portal and receives pointer events, the accent bar drawn inside that element at 3px full Block height by absolute positioning over the rows; the curtain for a collapsed Block as one top-layer element over the rows below the header in the well colour; every handle disposed when the marker disposes, and `-1` lines expected after `vim` exits), `ui/src/terminal/BlockHeader.tsx` (the 18px header: role avatar, role label in mono uppercase, command summary, duration, `Pill` state, collapse chevron; composed from 2a's components; rendered through `createPortal` into the decoration element from `onRender`), `ui/src/terminal/pathdecorations.ts` (`foregroundColor` decorations per path span from the same `findLinks` the link provider uses, cyan `--tervin-glow-cyan` under Glow and `--tervin-accent-hi` under the flat chromes, re-registered lazily per visible row after a resize), `ui/src/terminal/blockcards.test.ts` (against a real `Terminal` in jsdom with the DOM renderer: opening a Block registers one bottom decoration per row and one top one; closing sets the pill; collapsing registers the curtain; disposing the marker disposes every handle; a marker at `-1` registers nothing; the count never exceeds the bound and past it the oldest card's row decorations are dropped first, which the test names), `ui/src/terminal/pathdecorations.test.ts`, `ui/src/terminal/blockheader.dom.test.tsx`.
- Modify: `ui/src/components/TerminalPane.tsx` (the `block://started` handler that registers the marker calls `openCard`; `block://finished` calls `closeCard`; the row count comes from the marker's line and the next Block's marker; `handles.marks` becomes `handles.cards`), `ui/src/design/base.css` and `glow.css` (the well as `.glow-well`: a rounded glass panel around the terminal in the chrome, `backdrop-filter` only on the panel, never on the canvas), `ui/src/lib/store.ts` (`appearance.wellForm`), `ui/src/components/SettingsPanel.tsx` (the prototype switch and its sentence), `docs/ARCHITECTURE.md` (a section "The glass well is decorations, and what a decoration cannot do": the header overlays the prompt row, the collapse is a curtain, the tint is flat, the marker count is per row), `docs/superpowers/TODO.md`.

**Rulings carried into this task:**
- The header overlays the shell's own prompt row (the row the OSC 133 A to B marks bound), as the research note found; the prompt text stays in the buffer. Design update 3 names this as form A explicitly.
- The card colour is flat (`#RRGGBB`), because a decoration's `backgroundColor` accepts nothing else; the glass reads on the panel around the well.
- `layer: "bottom"` for the row tint so the selection stays visible above it; `layer: "top"` for the header so its buttons take clicks; the header element sets `pointer-events: auto` on its buttons and `none` on the rest so a drag through it still selects.

- [ ] **Step 1: Registry test first** against a real xterm in jsdom. **Step 2: The registry, the header, the paths.** **Step 3: Wire `TerminalPane`.** **Step 4: The well's panel in CSS.** **Step 5: Verify and commit**: `Form A: the well is a glass panel and each Block is a card drawn with decorations`.

---

### Task 3: Form A's seven measurements, in PERFORMANCE.md

**Files:**
- Create: `tests/e2e/well.e2e.ts` (each measurement as a scenario, on the harness `PERFORMANCE.md` describes: `pnpm e2e:build`, a throwaway HOME, WebDriver, marks read back with `execute/sync`, medians of five), `tests/e2e/well.ts` (the arithmetic and file layout, tested without a window in `well.test.ts`, as `renderer-comparison.ts` is).
- Modify: `docs/PERFORMANCE.md` (a section "The glass well, form A" with one row per measurement: (1) the blur's frame cost over the WebGL canvas under a streaming build, `requestAnimationFrame` deltas with and without `backdrop-filter` on the panel while `cat` of the 16 MB corpus streams; (2) 500 Blocks of 20 rows, 10,000 bottom-layer decorations: the `onRenderedViewportChange` refresh walk per frame, memory from `performance.memory` where WKWebView exposes it or the process RSS from `ps`, and what `handles.cards`' bound becomes; (3) whether `allowTransparency: true` with a theme background carrying alpha and a negative-z decoration puts a tint behind glyphs, and what the texture atlas does to glyph edges, as a screenshot pair and a sentence; (4) selection drag through the header, copy of the prompt row, search hits on the prompt text, the IME composition view's position under the header, each as pass/fail with the observation; (5) reflow churn: the time to dispose and re-register path decorations on a column change at 500 Blocks; (6) 60 fps of `yes` at twelve panes: frame deltas over ten seconds, the fraction under 16.7 ms; (7) the header's click reaching its button without starting a selection), `docs/superpowers/TODO.md`.

**Rulings carried into this task:**
- A measurement that cannot be taken is written as "not taken" with why, never estimated.
- (3) and (4) are observations rather than timings and are recorded as such, with screenshots under `tests/e2e/baselines/well/` where a picture is the evidence.

- [ ] **Step 1: `well.ts` and its test.** **Step 2: The scenarios**, run five times each. **Step 3: The section**, written from the run. **Step 4: Commit**: `Form A measured: seven rows in PERFORMANCE.md`.

---

### Task 4: Form B: one xterm instance per finished Block

**Files:**
- Create: `ui/src/terminal/WellB.tsx` (a column of finished Blocks, each a read-only xterm instance opened at the Block's row count with the Block's rows written from the live terminal's `serialize` over the Block's range at `block://finished`, then the Block's rows cleared from the live terminal? No: nothing is removed from the live scrollback, because vi-mode scrollback, search and reattach replay read it; the live terminal scrolls to hide the finished rows behind the cards above it; the header is an ordinary row above each instance; a collapsed Block unmounts its instance and keeps the header), `ui/src/terminal/wellb.dom.test.tsx` (a finished Block gets an instance with the same text; collapsing takes no height; the live shell stays last and focused; search across the pane reaches every instance; a TUI opening mid-Block is shown in the live instance and the Block is marked as the alternate screen paused it).
- Modify: `ui/src/components/TerminalPane.tsx` (`wellForm === "b"` renders `WellB` above the live terminal), `docs/ARCHITECTURE.md` (the section from Task 2 gains form B's paragraph: what spans a pane and what each form costs), `docs/superpowers/TODO.md`.

**Rulings carried into this task:**
- Finished Blocks are not removed from the live terminal's scrollback under form B: the four pane-spanning features read it, and duplicating the rows costs memory, which the measurement records. The live terminal's finished rows are scrolled out of view behind the column of cards, not deleted.

- [ ] Test first, then `WellB`, then wire, then commit: `Form B: one instance per finished Block, the live shell last`.

---

### Task 5: Form B's four measurements, and the switch the owner uses

**Files:**
- Modify: `tests/e2e/well.e2e.ts` (form B: per-instance mount cost at 5, 12, 50 finished Blocks; vi-mode scrollback across the boundary; search across instances; the reattach replay's 256 KiB landing in the live instance while the cards above stay; a TUI opening mid-Block), `docs/PERFORMANCE.md` (the section gains "form B" rows), `ui/src/components/SettingsPanel.tsx` (the switch's sentence names the two forms, what each gives up, and that the owner chooses), `docs/superpowers/TODO.md` (`Both forms shown to the owner running; the owner chooses` flips to `blocked: waiting on the owner's choice, both forms run from Settings → Appearance` and names the numbers).

- [ ] Measure, write, commit: `Form B measured, and both forms run from Settings for the owner to choose`.

---

### Task 6: The owner's choice (runs when the owner has chosen)

- [ ] Record the choice and the numbers in `docs/DESIGN.md` (a "The well" section) and `docs/PERFORMANCE.md`; delete the other form, its setting and its tests; update ARCHITECTURE.md; commit: `The well is form <A|B>, chosen on <date> from the measurements`. If both fail the look, the TODO's "Rust-owned grid" line becomes its own phase, planned separately, and this plan ends with that line.
