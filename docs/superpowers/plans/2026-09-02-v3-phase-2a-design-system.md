# Tervin v3, phase 2a: the Glow design system. Implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Three chromes with Glow as the default, one geometry (six heights, five radii, the Glow type scale) shared by all three, the twenty-three Glow components built once under `ui/src/design/glow/` with a dom test of every state each, and the design tests rewritten where the spec changed the rule and kept everywhere else, so that phase 2b (the shell) and 2c (the surfaces) compose from these and draw nothing by hand.

**Architecture:** The chrome stays a table of tokens written onto the root by `applyChrome`, and a component never reads which chrome is on. Glow adds token roles the flat chromes fill with their own flat values (glass is the panel fill, blur is `none`, gradient is the accent, glow is `none`), so one component works under all three. Geometry is not a chrome token except the five radii the spec names as tokens: heights and type are one `:root` scale for every chrome, because the flat chromes are "the same layout with the glow tokens at none" (design prompt section 2). The old control rungs are re-mapped onto the six, old classes keep working until 2c retires them, and every design test that pinned an old number is rewritten to the new one in the same commit as the stylesheet, because `design-doc.test.ts` reads DESIGN.md and `base.css` against each other.

**Tech Stack:** React 19, TypeScript, vitest with jsdom, `ui/src/design/base.css` and a new `ui/src/design/glow/glow.css`, `ui/src/design/themes.ts`, `docs/DESIGN.md`. Dependencies added in this plan: none (dagre and lucide-react arrive with the components that need them in 2b and 2c; decision 35).

**Spec:** `docs/superpowers/specs/2026-09-01-tervin-v3-glow-design.md` sections 4 (tokens, components, motion), 15 (the mark, built in 2b), and the pixel authority `docs/superpowers/specs/assets/claude-design/Components.dc.html` (every component in every state; its `renderVals()` script at the bottom holds the exact colours, fills and borders per state) and `Tervin.dc.html`. The census of what each test enforces is `docs/superpowers/plans/2026-09-02-v3-phase-2-design-test-census.md`; read the entry for a test before editing it.

## Global Constraints

- Branch `v3-phase-2`, cut from `main` after phase 1 merges. Never commit on `main`.
- **One concern per commit where the vocabulary allows; the design web is atomic.** A commit that moves a token moves `base.css` or `themes.ts`, `docs/DESIGN.md`, and the test that reads them, together. A red tree between two commits is a defect. The commit message names the tests that bound it.
- **The live TODO list `docs/superpowers/TODO.md` is updated in the same commit as the work.** Phase 2 items flip from `open` to `in progress` on the first commit that touches them and to `done, 2026-09-0N, "<subject>"` on the last.
- **Commit message shape**: subject a sentence; prose body; a `Verified:` paragraph naming every command run and the last line of each; the two trailers:
  ```
  Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_015sLQQJTUfXwGkmoyb93E8q
  ```
- **No em-dashes anywhere written.** `emdash.test.ts` bans them in interface strings; the owner bans them everywhere.
- **Gradient and glow encode state and focus only.** An idle, unselected, not-running element carries neither. The rewritten `chrome.test.ts` and `motion.test.ts` hold this: a glow or a gradient border in the stylesheet appears only under `.is-running`, `.is-waiting`, `.is-selected`, `[data-live]`, `:focus-visible`, `[aria-current]`, `[aria-pressed="true"]`, `[aria-selected="true"]`, `.is-primary` (the one exception: the primary button's gradient fill is its rest state by design), and `.tervin-mark` (the mark's rest glow at 0.9, section 15).
- **The exact Glow values** (design prompt section 2.1 to 2.4, and `Components.dc.html` line 16): bg `#0A0B0F`; panel `rgba(18,19,26,0.72)` with `backdrop-filter: blur(20px) saturate(1.2)`; panel border `rgba(255,255,255,0.08)` (the design file draws 0.09; the prompt's 0.08 wins on facts); well `#0D0E14`; well-alt `#050506`; ink `#F2F3F7`; ink-2 `#B8BAC6`; muted `#7C7E8C`; cyan `#22D3EE`; violet `#8B5CF6`; gradient `linear-gradient(135deg, #22D3EE 0%, #8B5CF6 100%)`; green `#4ADE80`; amber `#F5B860`; red `#F0716B`; glow cyan `0 0 24px rgba(34,211,238,0.35)`; glow violet `0 0 24px rgba(139,92,246,0.35)`; glow amber `0 0 18px rgba(245,184,96,0.30)`; scrim `rgba(6,6,9,0.55)`; diff add `color-mix(in srgb, #4ADE80 14%, transparent)`; diff del `color-mix(in srgb, #F0716B 14%, transparent)`; roles planner `#5B8DEF`, coder `#22D3EE`, tester `#4ADE80`, reviewer `#8B5CF6`, custom `#B8BAC6`; elevation 1 `0 1px 2px rgba(0,0,0,0.4)`, 2 `0 4px 12px rgba(0,0,0,0.5)`, 3 `0 24px 64px rgba(0,0,0,0.6)`; radii panel 12, card 10, chip 6, modal 16, button 8; heights 20, 28, 32, 36, 44, 56; border idle 1px panel-border, active 1.5px gradient stroke; a pill's fill is its state colour at 14% (`color + "14"`) and its border at 35% (`color + "59"`); the state dot is 6px round; the focus ring is `2px solid #8B5CF6` at `outline-offset: 2px`, or a 2px violet ring at 40% on a card.
- **Type (design prompt 2.2)**: surface title 22/600; section 17/600; subsection 15/600; body 14/400; control label 12.5/500; secondary body 12/400; metadata 11.5/400 Geist Mono tabular-nums; label, chip, tag 10.5 to 11 / 500 uppercase 0.06em Geist Mono; terminal and code 14/400 line-height 1.5 in the user's monospace. Nothing below 10.5px; body text never below 12px. The 16px dialog-heading rung stays for the modal title (the design draws the modal title at 16/600).
- **The honesty rule decides pixels.** A component that would show a number with no denominator shows the count and the unit; a `Bar` with no criteria renders nothing; a `Sparkline` with no series renders the words "no tokens reported"; a disabled control renders its reason beside it in a sentence.
- **Testing standard**: every component has a dom test in its own folder asserting every state of the matrix by the class or attribute that carries it, in jsdom, with `@testing-library/react`; the stylesheet's values are asserted by reading `glow.css` and `base.css` as text where jsdom cannot compute a style. No mocks of the component under test.
- **Verification before every commit**: `pnpm typecheck`; `pnpm exec vitest run src/design src/components/components.dom.test.tsx src/components/accessibility.dom.test.tsx src/components/overlays.dom.test.tsx src/app.chromeswitch.dom.test.tsx src/app.density.dom.test.tsx src/app.zones.dom.test.tsx src/components/topbar.dom.test.tsx src/components/statusrail.dom.test.tsx` plus every test the task names; `cargo` is untouched by this plan and is not run per task. The last task runs the whole vitest suite.
- Subagents implementing a task do not dispatch subagents.

---

### Task 1: The chrome token superset, and Glow as the third chrome and the default

**Files:**
- Modify: `ui/src/design/themes.ts` (the `ChromeTokens` interface, `WELL_INTERIOR`, `CHROMES`, the id constants, `DEFAULT_CHROME_ID`, `applyChrome`, `CHROME_REQUIRED`), `ui/src/lib/store.ts` (`activeChromeId`), `ui/src/design/contrast.ts` (a `composite` helper), `ui/src/design/chrome.test.ts` (rewritten), `ui/src/design/contrast.test.ts` (a Glow column in every table; the translucent panel composited), `ui/src/design/contrast.composited.test.ts` (nothing, unless the composite helper moves a value), `ui/src/design/well.test.ts` (all-vs-all), `ui/src/design/themes.dom.test.ts` (nothing; it loops), `ui/src/design/themes.custom.test.ts` (nothing), `ui/src/app.chromeswitch.dom.test.tsx` (three chromes), `ui/src/components/components.dom.test.tsx` and `ui/src/components/overlays.dom.test.tsx` (the no-branching comparison over all pairs), `ui/src/lib/store.themesync.test.ts` and `ui/src/app.themesync.dom.test.tsx` (follow-system maps dark to Glow), `docs/DESIGN.md` (the colour table gains a Glow column and the new rows; the opening paragraphs say three chromes; the "No gradients, glassmorphism" sentence and the instant rejects are rewritten per the design prompt 2.5), `ui/src/design/design-doc.test.ts` (the colour table parser reads three columns and non-hex cells; the missing-property list), `ui/src/design/geometry.test.ts` (the scrim reads the chrome's scrim token), `docs/superpowers/TODO.md`.
- Test: the rewritten tests above.

**Interfaces:**
- Produces, for every later task: `ChromeTokens` gains `glass: string` (a colour, opaque under the flat chromes), `glassBorder: string`, `glassBlur: string` (`none` under the flat chromes), `gradient: string` (a `linear-gradient(...)` under Glow, the accent hex under the flat chromes), `glowCyan`, `glowViolet`, `glowAmber` (box-shadow strings, `none` under the flat chromes), `scrim: string`, `diffAdd: string`, `diffDel: string`, `rolePlanner`, `roleCoder`, `roleTester`, `roleReviewer`, `roleCustom` (hex), `elevation1`, `elevation2`, `elevation3` (box-shadow strings), `radiusPanel`, `radiusCard`, `radiusChip`, `radiusModal`, `radiusButton` (px strings). `applyChrome` writes them as `--tervin-glass`, `--tervin-glass-border`, `--tervin-glass-blur`, `--tervin-gradient`, `--tervin-glow-cyan`, `--tervin-glow-violet`, `--tervin-glow-amber`, `--tervin-scrim`, `--tervin-diff-add`, `--tervin-diff-del`, `--tervin-role-planner` (and the other four), `--tervin-elevation-1` (2, 3), `--tervin-radius-panel` (card, chip, modal, button). `GLOW_CHROME_ID = "glow"`; `DEFAULT_CHROME_ID = GLOW_CHROME_ID`; `CHROMES` order is Glow, Graphite, Paper.
- Glow's existing-field values: `bg #0A0B0F`, `panel #12131A` (the opaque colour under the glass; the glass token carries the alpha), `panel2 #171922`, `line #232530`, `line2 #1B1C25`, `ink #F2F3F7`, `ink2 #B8BAC6`, `muted #7C7E8C`, `dim #6B6D7A`, `acc #8B5CF6`, `accHi #A78BFA`, `accFill #7C4FE8`, `accInk #0A0B0F` (the design draws primary-button text in the bg colour), `overlay #0F1017` (the modal's `rgba(15,16,23,0.97)` opaque base), `blockHover #14151D`, `amBg #221B12`, `amLine #4A3A1E`, `amInk #F5B860`, `amDot #F5B860`, `grn #4ADE80`, `red #F0716B`, `well #0D0E14`, `wellAlt #050506`, `wellLine #0D0E14`, the `WELL_INTERIOR` six unchanged, `selection rgba(139,92,246,0.35)`, `selectionInactive rgba(139,92,246,0.18)`. The four derived greys (`panel2`, `line`, `line2`, `dim`, `blockHover`, `amBg`, `amLine`, `overlay`) are not in the design files; they are chosen here to sit one step from their neighbours and `contrast.test.ts` measures them. Write that sentence in the token's comment.
- Paper's and Graphite's values for the new fields: `glass` = their `panel`; `glassBorder` = their `line2`; `glassBlur` = `none`; `gradient` = their `acc`; the three glows `none`; `scrim` = `rgba(4,4,6,0.42)` (today's value); `diffAdd` = `color-mix(in srgb, <grn> 14%, transparent)` and `diffDel` likewise (today's diff rule, now a token); roles = the same five hexes as Glow (a role's colour is the role's, not the chrome's, and the design gives one set); elevations = `none`, `none`, `0 24px 60px rgba(4,4,6,0.28)` (today's one shadow becomes elevation 3 under the flat chromes); radii identical to Glow.
- `activeChromeId(appearance, "dark")` resolves to Glow; `"light"` to Paper. A stored `chromeId` of `graphite` stays Graphite; nothing migrates a user's explicit choice.

**Rulings carried into this task:**
- The darkest-well clause holds for all three chromes and is measured over colour tokens only: a token whose value is hex is measured as is; a token whose value is `rgba(...)` is composited over the chrome's `bg` with `composite` and then measured; the named non-colour tokens (`glassBlur`, `gradient`, the three glows, the three elevations, the five radii, `diffAdd`, `diffDel`) are listed by name in the test as `NOT_A_COLOUR` and skipped, and a token absent from both the colour scan and that list fails the test, so a new token cannot arrive unclassified.
- The "exactly two chromes" test becomes `exactly_three_chromes_ship_and_glow_is_the_default_and_one_is_light`.
- The live-state clause: for each chrome, every stylesheet rule whose declarations read `--tervin-gradient` as a background or border, or read a `--tervin-glow-*` as a box-shadow, or set `backdrop-filter`, has a selector containing one of the live-state tokens listed in Global Constraints, except `backdrop-filter` which is the glass itself and is allowed on `.glow-panel`, `.glow-card`, `.glow-modal`, `.glow-toast`, `.glow-kebab`, `.glow-select-list`, `.glow-palette` and the dock. This is asserted in `chrome.test.ts` over `base.css` and `glow.css` as text.
- The translucent panel in `contrast.test.ts`: `ink`/`muted` on `panel` under Glow are measured on `composite(glass, bg)`, and the test's `CHROME_FLOORS` gains a `glow` row with the measured floors written from the run (the design's ink on composited glass is about 15:1; write what the run prints).

- [ ] **Step 1: Write the failing chrome test**

Replace `exactly_two_chromes_ship_and_one_is_light_and_one_is_dark` with:

```ts
it("exactly_three_chromes_ship_and_glow_is_the_default_and_one_is_light", () => {
  expect(CHROMES.map((c) => c.id)).toEqual([GLOW_CHROME_ID, GRAPHITE_CHROME_ID, PAPER_CHROME_ID]);
  expect(DEFAULT_CHROME_ID).toBe(GLOW_CHROME_ID);
  expect(CHROMES.map((c) => c.appearance)).toEqual(["dark", "dark", "light"]);
});
```

and add, in the same file, `NOT_A_COLOUR` and the composited darkest-well loop, and `a_gradient_a_glow_or_a_blur_appears_only_under_a_live_state_selector` reading both stylesheets. Run `pnpm exec vitest run src/design/chrome.test.ts`; expected: fails on `GLOW_CHROME_ID` undefined.

- [ ] **Step 2: The tokens**

Add the fields to `ChromeTokens` with doc comments that say why (the flat chromes fill them with flat values so a component never branches). Add `GLOW` to `themes.ts` with the values above, `WELL_INTERIOR` spread in. Extend `applyChrome`'s mapping table. Repoint `DEFAULT_CHROME_ID`; rewrite its comment (Glow is the default because the design is drawn in it, and the flat chromes remain a choice in Settings). Add `composite(colour: string, over: string): string` to `contrast.ts` (rgba over hex, alpha-blended per channel, returning hex), with a unit test in `contrast.test.ts` against a hand-computed value.

- [ ] **Step 3: Run the design suite and fix what the census predicted**

Run: `pnpm exec vitest run src/design 2>&1 | tail -60`. Expected failures: `chrome.test.ts` (rewritten in Step 1, now green), `contrast.test.ts` (`CHROME_FLOORS`, `BELOW_AA`, `BELOW_AA_LARGE`, `WORST`, the 31/57 counts, the section-label pair), `well.test.ts` (the two-element destructure), `design-doc.test.ts` (colour table, missing-property list), `geometry.test.ts` (nothing yet; the scrim CSS literal stays until Task 3), `token-values.test.ts` (nothing yet). Fix each per the census: tables gain a `glow` entry with the value the run prints (never a guess); `well.test.ts` compares every pair; `design-doc.test.ts`'s `ROWS` regex accepts three value columns and any cell text, matching a cell to `applyChrome`'s value by exact string.

- [ ] **Step 4: DESIGN.md**

The colour table gains a Glow column first (Glow, Graphite, Paper) and rows for every new token; a non-hex cell is written verbatim. The opening paragraphs say three chromes ship and Glow is the default; the sentence "**No** gradients, glassmorphism, purple/blue 'AI' styling, neon, or glow" becomes the design prompt's rule ("Gradient and glow encode state and focus only; an idle, unselected, not-running element carries neither; glass is honest about where it shows"); the instant rejects become the prompt's 2.5 list. The "window is opaque" paragraph stays (the blur is CSS inside the content, never the compositor). `docs.evidence.test.ts` and `design-doc.test.ts` read the document; keep every test name it cites resolvable.

- [ ] **Step 5: The follow-system mapping, the chrome switch walk, and the pairwise dom tests**

`activeChromeId` maps dark to Glow; update `store.themesync.test.ts` and `app.themesync.dom.test.tsx` to say so. `app.chromeswitch.dom.test.tsx` walks all three chromes pairwise. `components.dom.test.tsx` and `overlays.dom.test.tsx` compare every pair.

- [ ] **Step 6: Verify and commit**

Run: `pnpm typecheck && pnpm exec vitest run src/design src/app.chromeswitch.dom.test.tsx src/app.themesync.dom.test.tsx src/lib/store.themesync.test.ts src/components/components.dom.test.tsx src/components/overlays.dom.test.tsx src/components/settings.chrome.dom.test.tsx src/components/settings.themes.dom.test.tsx 2>&1 | tail -30`. Expected: all green. TODO: `ChromeTokens superset...` and `Glow chrome in themes.ts, default...` flip to done; `chrome.test.ts live-state clause; design-doc.test.ts third column; DESIGN.md colour table` flips to done. Commit: `Glow is the third chrome and the default, and the token table says what the flat chromes fill in`.

---

### Task 2: One geometry: six heights, five radii, the Glow type scale, the elevations and the scrim as tokens

**Files:**
- Modify: `ui/src/design/base.css` (the `:root` block: heights, radii, type, `--topbar-h` to 56, `--shadow-overlay` becomes `var(--tervin-elevation-3)`, `.overlay-scrim` background becomes `var(--tervin-scrim)`, `.overlay-surface` radius becomes `var(--radius-modal)`; every reader of a deleted rung remapped), `ui/src/main.tsx` (nothing), `ui/src/design/token-values.test.ts`, `ui/src/design/components.test.ts`, `ui/src/design/surface-vocabulary.test.ts`, `ui/src/design/terminal-surfaces.test.ts`, `ui/src/design/overlays.test.ts`, `ui/src/design/geometry.test.ts`, `ui/src/design/accent.test.ts` (the fill-pixel array and `FILL_SITES`), `ui/src/design/type-floor.test.ts` (nothing; the floor stays), `ui/src/design/fonts.test.ts` (weight 500 stays bundled: `.wordmark` reads it, and the control label is 500), `ui/src/components/topbar.dom.test.tsx` (56px), `ui/src/app.zones.dom.test.tsx` (56px), `ui/src/components/statusrail.dom.test.tsx` (the rail's height re-derived: the dock item moves to `--h-32`, so `--statusrail-h` becomes 32 + 3 + 3 + 2 = 40px until 2b removes the rail), `ui/src/design/design-doc.test.ts` (the height sentence becomes one closed set of six; radius rungs by role; the type table; the chrome heights), `docs/DESIGN.md` (Type, Geometry, the chrome heights), `docs/COMPONENTS.md` (every pinned height and radius it names moves with the rung mapping), `ui/src/lib/api.ts` (nothing), `docs/superpowers/TODO.md`.

**Interfaces:**
- Produces: `--h-20`, `--h-28`, `--h-32`, `--h-36`, `--h-44`, `--h-56` and no other `--h-*`; `--radius-panel: var(--tervin-radius-panel)` and likewise card, chip, modal, button; `--radius-well` stays as an alias of `--radius-card` (10px, the pane's corner does not move) and `--radius-frame` stays 14 until 2b removes the workspace frame; `--radius-lg`, `--radius-md`, `--radius-sm`, `--radius-control`, `--radius-system` are deleted and their readers remapped (`--radius-lg` and `--radius-system` to `--radius-modal`, `--radius-md` to `--radius-chip`, `--radius-sm` and `--radius-control` to `--radius-button`); `--text-surface: 22px` with `.surface-title` at 600, `--text-section: 17px`, `--text-subsection: 15px`, `--text-body: 14px`, `--text-control: 12.5px` at 500, `--text-secondary: 12px`, `--text-meta: 11.5px`, `--text-chip: 10.5px`; `--font-mono-size: 14px`, `--font-mono-line-height: 1.5`; `--topbar-h: 56px`.
- The rung mapping for existing readers: `--h-22` to `--h-28`; `--h-26` to `--h-32`; `--h-30` to `--h-36`; `--h-31` to `--h-32`. `.btn` 32, `.btn-xs` 28, `.btn-lg` 36, `.chip` 20, `.chip-waiting` 32, `.filter-chip` 28, `.searchfield` 44 (the palette pill), `.ctl` and `.ctl-square` 32, `.dock-item` 32, `.lockup` 32, `.theme-swatch` 32, `.setting-row .btn` 36, `.nav-col > .nav-item` 36, `.well-mark` 28 (`BROADCAST_STRIP_H` in `TerminalPane.tsx` moves with it), `main.tsx`'s fallback overlay buttons 32.

**Rulings carried into this task:**
- The geometry is global. The design prompt says the flat chromes are "the same layouts with blur, gradient and glow tokens set to none", so the type scale, the heights and the radii are one `:root` scale for all three chromes and there is no per-chrome override. `token-values.test.ts` keeps its single-`:root` parser.
- The old rungs are remapped rather than kept beside the new ones, so "six heights and no other" is true from this commit. Surfaces that look wrong at the new rung are re-composed in 2c; a control that was 26 and is now 32 is the design's own size for an inline button.
- `--pane-head-h` and `--tabstrip-h` stay 29 in this task; the Terminal surface's tab strip becomes 36 in 2b's shell work where the design draws it, and `terminal-surfaces.test.ts`'s equality holds either way.
- `--statusrail-h` and `--keyhint-h` are re-derived from the rung they read and written into `base.css`'s comment as arithmetic; both go with the rail in 2b.

- [ ] **Step 1: Write the failing token-values tests**

In `token-values.test.ts` replace the radius array with `["--radius-button:8px","--radius-card:10px","--radius-chip:6px","--radius-frame:14px","--radius-modal:16px","--radius-panel:12px","--radius-well:10px"]` (the values resolve through `var(--tervin-radius-*)`; the parser resolves `var()` chains already), the type array with the Glow rungs, and the elevation test with `--shadow-overlay: var(--tervin-elevation-3)` and `.overlay-scrim { background: var(--tervin-scrim) }`. In `components.test.ts` replace the height array with the six. Run both; expected: red on the old values.

- [ ] **Step 2: Move base.css**

Edit the `:root` block per Interfaces, with the reasoning comment for each number rewritten (why 56: the design's bar; why 44: the pill and the primary action; why 36: a form control; why 32: an inline button and a tab; why 28: a filter chip; why 20: a state-dot container). Remap every reader with `grep -n 'var(--h-22)\|var(--h-26)\|var(--h-30)\|var(--h-31)\|var(--radius-lg)\|var(--radius-md)\|var(--radius-sm)\|var(--radius-control)\|var(--radius-system)' ui/src -r`; there must be no reader of a deleted name when done (`tokens.test.ts` fails on an unresolved `var()`).

- [ ] **Step 3: Run the design suite and fix per the census**

`components.test.ts` (each height/radius pairing), `surface-vocabulary.test.ts` (22/600), `terminal-surfaces.test.ts` (`--h-28` for the well bars), `overlays.test.ts` (radius modal, elevation 3), `geometry.test.ts` (elevation is three tokens; the census's `raised` list and `writers` list), `accent.test.ts` (`FILL_SITES` and the pixel array from the run), `design-doc.test.ts` (one closed height set of six, radius by role, the type table).

- [ ] **Step 4: DESIGN.md and COMPONENTS.md**

Type table per Global Constraints; Geometry: heights and radii per Interfaces with the reasoning; chrome heights: top bar 56, the rest as re-derived. COMPONENTS.md: every pinned number moves with the rung mapping; a paragraph at the top says the Glow components under `ui/src/design/glow/` are the vocabulary from phase 2 on and the surface vocabulary of `Surface.tsx` is retired as 2c re-composes each reader.

- [ ] **Step 5: Verify and commit**

Run the Global Constraints set plus `src/components/statusrail.dom.test.tsx src/components/topbar.dom.test.tsx src/app.zones.dom.test.tsx src/design/glyphs.test.ts src/design/columns.test.ts src/design/prose.test.ts`. Expected: green. Commit: `One geometry for three chromes: six heights, five radii, the Glow type scale`. TODO: `design-doc.test.ts third column` (already done), and add the line `- [x] Six control heights, five radii and the Glow type scale, shared by the three chromes. done, ...` under phase 2 (a new line: the spec's 4.1 last sentence had no TODO line of its own).

---

### Task 3: The motion table, rewritten test first

**Files:**
- Modify: `ui/src/design/motion.test.ts` (rewritten), `ui/src/design/base.css` (`--motion-fast: 120ms` stays as the colour/opacity transition; new `--motion-modal-in: 180ms`, `--motion-modal-out: 140ms`, `--motion-pill: 240ms`, `--motion-underline: 200ms`, `--motion-toast-in: 240ms`, `--motion-toast-out: 200ms`, `--motion-node: 320ms`; the loops `@keyframes glow-pulse` 1.6s and `@keyframes edge-flow` 1.2s and `@keyframes accent-pulse` 1.2s, each under a live-state selector and each with a `prefers-reduced-motion: reduce` rule that sets `animation: none`), `ui/src/design/bell-pulse.test.ts` (nothing), `ui/src/components/accessibility.dom.test.tsx` (the census: every keyframe enumerated with its reduced-motion rule), `docs/DESIGN.md` (the Interaction section's motion paragraphs become the design prompt's section 12 table), `ui/src/design/design-doc.test.ts` (the motion ceiling reads 400 and the table), `docs/superpowers/TODO.md`.

**Rulings carried into this task:**
- `transform` and `opacity` may move; `left`, `top`, `width`, `height`, `margin`, `padding`, `flex-basis`, `gap` may not. The toggle's knob moves by `transform: translateX(18px)` over 180ms (the design's `left` transition is expressed as a transform).
- Every infinite keyframe is between 1s and 2s, is declared once, and is read only from a selector carrying a live-state token; a rule that reads a loop from a plain class fails `a_loop_runs_only_on_something_live`.
- `prefers-reduced-motion: reduce` stops every loop and turns every enter into a fade: the stylesheet carries one `@media (prefers-reduced-motion: reduce)` block listing each loop's selector with `animation: none` and each enter keyframe replaced by `fade-in`. `accessibility.dom.test.tsx` walks the mounted cascade for each.
- The bell pulse stays as it is (180ms, one-shot, under `no-preference`) and is listed in the census as the one animation that runs under `no-preference` by design.

- [ ] **Step 1: Rewrite `motion.test.ts`** with `CEILING_MS = 400`, `MAY_MOVE = {background, background-color, border-color, color, opacity, outline-color, box-shadow, transform, filter, stroke-dashoffset}`, `LAYOUT = {left, top, right, bottom, width, height, margin*, padding*, flex-basis, gap, font-size}`, the loop census (`every_infinite_keyframe_runs_between_one_and_two_seconds`, `a_loop_runs_only_on_something_live`, `every_loop_has_a_reduced_motion_rule_that_stops_it`), and the parse guard's expected keyframe list written from the run. Run; expected: red on the missing keyframes.
- [ ] **Step 2: Add the durations and keyframes to `base.css`** (they are read by Task 4's components), with the reduced-motion block.
- [ ] **Step 3: DESIGN.md's Interaction motion paragraphs** become the table (Modal 180/140 ease-out/ease-in scale 0.96 to 1; card pill 240 crossfade with the glow a further 300; graph node 320 spring damping 0.7; edge flow 1.2s loop; sparkline point 200; toast 240 in 200 out; tab underline 200; rail active border 200; running block accent 1.2s loop) and the three sentences under it (ceiling 400; transform only; loops 1s to 2s only on something live; reduced motion stops loops and fades enters). `design-doc.test.ts` reads the ceiling and each row.
- [ ] **Step 4: Verify and commit.** Run the Global Constraints set plus `src/components/accessibility.dom.test.tsx src/design/bell-pulse.test.ts src/design/dim.test.ts`. Commit: `Motion is a table with a 400ms ceiling, and a loop runs only on something live`. TODO: `motion.test.ts rewritten per spec 4.3; DESIGN.md Interaction table` done.

---

### Task 4: The Glow component library, part one: the primitives

**Files:**
- Create: `ui/src/design/glow/glow.css` (every `.glow-*` class; imported by `ui/src/main.tsx` after `base.css`), `ui/src/design/glow/index.ts` (re-exports), `ui/src/design/glow/Panel.tsx` + `panel.dom.test.tsx`, `Card.tsx` + `card.dom.test.tsx`, `Pill.tsx` + `pill.dom.test.tsx`, `Chip.tsx` + `chip.dom.test.tsx`, `Button.tsx` + `button.dom.test.tsx`, `Segmented.tsx` + `segmented.dom.test.tsx`, `Toggle.tsx` + `toggle.dom.test.tsx`, `Field.tsx` + `field.dom.test.tsx`, `Kebab.tsx` + `kebab.dom.test.tsx`, `Empty.tsx` + `empty.dom.test.tsx`, `Bar.tsx` + `bar.dom.test.tsx`, `Sparkline.tsx` + `sparkline.dom.test.tsx`, `ui/src/design/glow/reachable.test.ts` (every `.tsx` under `glow/` is imported by a shipping file or a test, the `components/reachable.test.ts` rule one directory over).
- Modify: `ui/src/main.tsx` (the import), `ui/src/components/empty.dom.test.tsx` (the scan finds `.empty` in `Empty.tsx`; register it as the one component that draws the class, with `kind: "component"`), `ui/src/design/glyphs.test.ts` (`⋮` for Kebab, `▼ ▲` for Select in Task 5; add `⋮` now), `ui/src/design/dots.test.ts` (the Pill's dot carries `aria-hidden` and the word is beside it; the test's directory scan widens to `design/glow/`), `ui/src/design/accent.test.ts` (`ENUMERATED` gains each glow rule that reads the gradient or a state colour, by selector and role), `ui/src/design/geometry.test.ts` (the elevation readers list gains `.glow-card`, `.glow-panel`, `.glow-modal`, `.glow-toast`, `.glow-kebab`), `docs/COMPONENTS.md` (one entry per component with its geometry and its states), `ui/src/design/components.test.ts` (the `design/glow/` colour-literal scan: no hex outside `glow.css`, and `glow.css` reads only `--tervin-*` tokens), `docs/superpowers/TODO.md`.

**Interfaces (the props each component takes; a later task composes from these):**
- `Panel({ elevation?: 0|1|2|3, glass?: boolean, className?, children })`: `.glow-panel`, radius panel, border 1px `--tervin-glass-border`, background `--tervin-glass`, `backdrop-filter: var(--tervin-glass-blur)` when `glass`; elevation classes `.is-elevated-1..3`.
- `Card({ state?: "idle"|"running"|"waiting"|"selected"|"disabled", disabledReason?, onKebab?, children })`: `.glow-card`, radius card, 16px padding, `.is-running` (gradient border and glow cyan), `.is-waiting` (amber border), `.is-selected` (violet ring), `:hover` elevation 2 and 1.5px border, `:focus-visible` 2px violet ring at 40% offset 2, `.is-disabled` opacity 0.5 with the reason rendered beside it.
- `Pill({ state: "running"|"waiting"|"done"|"failed"|"paused"|"held"|"draft"|"clarifying"|"approved"|"executing", label: string })`: `.glow-pill.is-<state>`, height 20, radius chip, dot 6px `aria-hidden`, the word always rendered, glow and pulse only on running (cyan), waiting (amber) and executing (violet); colours per `Components.dc.html`'s `S` table (`running #22D3EE, waiting #F5B860, done #4ADE80, failed #F0716B, paused #7C7E8C, spec #8B5CF6`; held and draft use paused's grey; clarifying uses waiting's amber; approved uses running's cyan without glow).
- `Chip({ kind: "filter"|"stat"|"runtime"|"key", selected?, label, badge?, sparkline?: number[] })`: filter at 28 (selected = gradient fill and bg-coloured text), runtime and key tags at 20 in mono uppercase 0.06em; stat chips are Task 5's `StatChip`.
- `Button({ variant: "primary"|"ghost", size?: "inline"|"form"|"modal", disabled?, disabledReason?, onClick, children })`: primary = gradient fill, glow violet at rest (`.is-primary`, the named exception), hover brightness 1.08, pressed scale 0.98, disabled grey fill with the reason rendered beside it as a sentence; ghost = 1px border, hover panel fill at 40%, disabled 0.4 with the reason; heights inline 32, form 36, modal 44; radius button.
- `Segmented({ options: {id, label, unmet?: string}[], value, onChange })`: height 36, radius button; selected = gradient fill, bg text; an option with `unmet` renders the reason on its face at 10.5px amber and is not selectable; `:focus-visible` ring on the segment.
- `Toggle({ on, onChange, disabled?, disabledReason?, label })`: 40 by 22 track, 16px thumb moved by transform, on = gradient track and glow violet on the thumb; `role="switch"` and `aria-checked`.
- `Field({ label, value, onChange, kind: "text"|"secret-name", state?: "resolved"|"unset"|"idle", note? })`: height 36, mono 12.5 for secret names; `resolved` shows the masked value note in green mono; `unset` shows "not set in your environment" in red and a red border at 40%.
- `Kebab({ items: {label, key?, disabled?, danger?, onSelect}[], disabledReason? })`: a 24px hit target opening a 240px `.glow-kebab` menu with elevation 3, rows at 32; the first disabled row's reason rendered in the menu's footer in amber (the design's "Resolve open questions in this spec first").
- `Empty({ absent: string, route: {kind: "chord", action}|{kind: "control", label, onPress}|{kind: "path", path, because}, children? })`: the absence at 15/600, the route beneath at 13 ink-2, a ghost button when the route is a control; renders `<div className="empty">` so `empty.dom.test.tsx`'s scan keeps seeing every site.
- `Bar({ met: number, written: number })`: renders nothing when `written === 0`; otherwise a 6px track with the gradient fill at `met/written` and the percentage in mono 11.5 right-aligned 4px above; `title` reads "N of M acceptance criteria met".
- `Sparkline({ series: number[] | null, width, height, colour, filled? })`: renders the words "no tokens reported" when `series` is null or shorter than two; otherwise an SVG path built by the `path()` function in `Components.dc.html` line 302 (ported verbatim into `sparkline.ts` beside the component, with a unit test of its output against the design's `SP` sample).

**Rulings carried into this task:**
- Class names are `.glow-<component>` with state modifiers `.is-<state>`; state is also carried by an attribute where ARIA has one (`aria-pressed`, `aria-checked`, `aria-selected`, `aria-current`, `aria-disabled`), and the stylesheet's live-state selectors key on the class, not the attribute, so `chrome.test.ts`'s list stays short.
- A disabled control's reason is rendered as text beside the control (never only a `title`), per the design prompt 2.6; every component with `disabledReason` renders it in a `<span className="glow-reason">` at 11.5px amber.
- No literal colour in any `.tsx` under `glow/`; every colour in `glow.css` is a `--tervin-*` token or a `color-mix` of one. The state-colour-at-14% fills are `color-mix(in srgb, var(--tervin-<state>) 14%, transparent)` and the 35% borders likewise.
- Icons: inline SVG paths copied from `Tervin.dc.html`'s `RAIL`, `ROLES` and the header's glyphs into `ui/src/design/glow/icons.tsx` as named components (`IconOverview`, ... `IconSettings`, `RoleIcon({role})`, `IconBell`, `IconBranch`, `IconPlus`, `IconClose`, `IconChevron`, `IconSearch`, `IconKebab`, `IconWarning`, `IconPlay`, `IconPause`); `lucide-react` is not added in this plan (decision 35 allows it; nothing here needs it yet).

- [ ] **Step 1: The stylesheet and the reachability test first.** Create `glow.css` with the token-only classes and the reduced-motion block; create `glow/reachable.test.ts`; import the stylesheet in `main.tsx`. Run `pnpm exec vitest run src/design/motion.test.ts src/design/tokens.test.ts src/design/chrome.test.ts`; expected: green (the stylesheet reads only tokens and every loop is under a live selector).
- [ ] **Step 2: For each of the twelve components, test first.** Write `<name>.dom.test.tsx` with one `it` per state in the matrix (`Components.dc.html`'s sheet for that component), asserting the class or attribute that carries the state and the text a state renders (the pill's word, the disabled reason, the empty state's absence and route, the bar's absence at zero criteria, the sparkline's words). Run it red, write the component, run it green.
- [ ] **Step 3: The scans.** `glyphs.test.ts` gains `⋮`; `dots.test.ts` scans `design/glow/`; `accent.test.ts`'s `ENUMERATED` gains the glow rules; `geometry.test.ts`'s elevation readers; `components.test.ts`'s literal-colour scan over `design/glow/`; `empty.dom.test.tsx` registers `Empty.tsx`.
- [ ] **Step 4: COMPONENTS.md** gains a "Glow" section: one entry per component, its geometry, its states and the test that holds them.
- [ ] **Step 5: Verify and commit.** The Global Constraints set plus `src/design/glow`. Commit: `The Glow primitives: twelve components, each with every state and a test of it`. TODO: `Glow component library...` flips to in progress.

---

### Task 5: The Glow component library, part two: the composites

**Files:**
- Create: `ui/src/design/glow/Select.tsx` + test, `Modal.tsx` + test, `Toast.tsx` + test (and `toasts.ts`, a store slice: `pushToast({text, tone, action?})`, 4s unless hovered, bottom centre), `Table.tsx` + test (`Table`, `Row`, `Cell`: 48px rows, hairline separators, no zebra), `Tabs.tsx` + test (32px text buttons, 16px padding, 2px gradient underline 4px below, sliding 200ms by transform), `Rail.tsx` + test (64/220, 48px items, 24px icon, 2px gradient left border for the current item, a badge slot, a chevron at the foot), `TopBar.tsx` + test (the 56px bar's layout only: left cluster, centre pill, right cluster slots; the data hook is 2b's), `StatChip.tsx` + test (96px tall, 240 min, the 40px badge that glows only while `live`, the 24/600 tabular number, the label, a 60 by 24 sparkline), `Graph.tsx` + test (dagre layout of `{nodes, edges, clusters}` with Threads and Roles views, node 56 idle 60 active, edges observed only, SVG to 200 nodes; the census ruled canvas above 200 is measured in phase 5), `Timeline.tsx` + test (48px track, dots by kind, a draggable playhead by transform, play/pause at 32, speed, Live or Scrubbed), `Chart.tsx` + test (line and bar, unit and range on the chart, `No data yet` on an empty series), `DiffView.tsx` + test (unified and side by side rows, add/del tints from `--tervin-diff-add/del`, an attribution badge per hunk), `ui/src/design/glow/dagre.d.ts` if `@types/dagre` is absent.
- Modify: `package.json` and `pnpm-lock.yaml` (`dagre` pinned exact; decision 35), `ui/src/lib/ci.supplychain.test.ts` if it pins the dependency count, `ui/src/design/glyphs.test.ts` (`▼ ▲ ⑂`), `ui/src/design/overlays.test.ts` (the Modal wears `.glow-modal` with `role="dialog" aria-modal`, radius modal, elevation 3, the scrim token; the test's dialog census gains it), `ui/src/components/accessibility.dom.test.tsx` (the Modal traps focus and returns it: mount, Tab from the last control lands on the first, Escape returns focus to the opener), `docs/COMPONENTS.md`, `docs/superpowers/TODO.md`.

**Interfaces:**
- `Select({ groups: {label, rows: {id, label, initial, colour, note?, unavailable?: string}[]}[], value, onChange, placeholder, searchable?: true })`: 44px closed field with the initial tile, an open list with elevation 3, grouped headers in mono uppercase, an unavailable row greyed at 0.45 with its reason in red at the right and not selectable, a runtime note under the field once chosen (rendered by the caller).
- `Modal({ open, title, subtitle?, onClose, returnFocusTo, children, footer })`: 560 wide by default, radius modal, elevation 3, scrim from the token, enter 180 by scale and opacity, exit 140, focus trapped and returned.
- `Toast`: rendered by `ToastHost` mounted once in `App.tsx` (2b), reading the `toasts` slice; each toast 44 tall, elevation 3, a dot in its tone, a ghost action at 28.
- `Table`: `<table>` semantics with `role` attributes, 48px rows, `.glow-row.is-waiting` amber tint.
- `Tabs({ items: {id, label, badge?}[], value, onChange })`.
- `Rail({ items: {id, label, icon, badge?}[], value, onChange, expanded, onToggle })`.
- `TopBar({ left, centre, right })` slots only.
- `Graph({ view: "threads"|"roles", nodes, edges, clusters, live, onNodeClick, onResetView })` with `layoutGraph()` in `graph-layout.ts` (dagre, compound nodes per cluster) unit-tested for determinism.
- `Timeline({ events: {t, kind}[], position, onScrub, playing, onPlayPause, speed, onSpeed, live, onLive })`.
- `Chart({ kind: "line"|"bar", series, unit, range })`.
- `DiffView({ hunks, mode: "unified"|"side-by-side", attribution: (hunkId) => {agent, colour} | null })`.

**Rulings carried into this task:**
- `dagre` is the one dependency this plan adds; charts, drag and the timeline are hand-rolled SVG on `drag.ts` (decision 35). Its licence is MIT; write that into `ui/src/lib/ci.supplychain.test.ts`'s allowlist if it keeps one.
- The Graph is SVG to 200 nodes; the canvas path is measured and built in phase 5 (spec section 13's table); the component's doc comment says so.
- The Toast slice lives in the store (`ui/src/lib/toasts.ts` exporting the slice creator) because a toast outlives the component that raised it; nothing else in this plan touches `store.ts`.

- [ ] **Step 1: dagre.** `pnpm add dagre@0.8.5 && pnpm add -D @types/dagre@0.7.52` (exact); run `pnpm exec vitest run src/lib/ci.supplychain.test.ts src/lib/supplychain.counts.test.ts` and fix any count the tests read back.
- [ ] **Step 2: For each of the eleven composites, test first**, per the matrix and the design prompt's sections 8 (graph and timeline), 7 (modal), 6.3 (stat chips) and 6.8 (diff rows). The Modal's focus-trap test mounts two buttons and tabs through them.
- [ ] **Step 3: The scans**, as in Task 4: glyphs, dots, accent, geometry, overlays, components.
- [ ] **Step 4: COMPONENTS.md** entries.
- [ ] **Step 5: Verify and commit.** The Global Constraints set plus `src/design/glow` and the whole `src/design`. Commit: `The Glow composites: select, modal, toast, table, tabs, rail, top bar, stat chip, graph, timeline, chart and diff`. TODO: `Glow component library in ui/src/design/glow/...` flips to done.

---

### Task 6: The whole suite green, and the documents say what shipped

**Files:**
- Modify: whatever the full run turns up; `docs/DESIGN.md` (a paragraph at the top: three chromes, Glow default, where the components live, what is checked by which test), `docs/COMPONENTS.md`, `CLAUDE.md` ("Interface rules" paragraph: three chromes, the live-state rule, the six heights; the "instant rejects" line becomes the Glow list), `docs/superpowers/TODO.md`.

- [ ] **Step 1: The full runs.** `pnpm typecheck && pnpm exec vitest run 2>&1 | tail -15`, `cargo test --workspace --no-fail-fast 2>&1 | grep -E '^test result|FAILED' | tail -5` (nothing in Rust changed; the run is the claim), `cargo clippy --workspace --all-targets`, `cargo fmt --check`.
- [ ] **Step 2: CLAUDE.md's Interface rules** rewritten for three chromes: "The design system is Glow, and Paper and Graphite are the flat chromes; a component never branches on which is on; gradient and glow encode state and focus only; there are six control heights and five radii; the well is a glass panel and the alt-screen well is the darkest colour any chrome writes." `docs.claudemd.test.ts` reads sentences of this file; run it.
- [ ] **Step 3: Commit.** `Phase 2a is green: the design system, the three chromes, and the documents that describe them`. TODO: the phase 2 design-system lines all done, with the verification lines.
