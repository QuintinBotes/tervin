# Tervin design system

The authoritative visual specification. Read this before building any Tervin
surface. It is dark-first, dense, quiet and keyboard-driven. **When in doubt,
remove something.**

The source mockups this is derived from are kept in
[`docs/reference/`](./reference/): `tervin-workspace-v2.dc.html` is the layout
blueprint. They are the visual source of truth; this document is the extract that
implementation follows.

## What Tervin is

A correct, fast terminal whose development workflow becomes more legible when
coding agents participate. It is **not** a chat app with a terminal widget, and
**not** an IDE. The terminal is the centre; plans, diffs, tests, permissions and
agent state are progressive disclosure around it.

## Colour tokens

These hex values and no others.

| Token | Hex | Use |
|---|---|---|
| `--graphite-950` | `#141514` | App background |
| `--graphite-900` | `#1B1D1C` | Panels, terminal surfaces, hovered overlay rows |
| `--graphite-800` | `#232624` | Raised surfaces, selected rows, dividers-as-fill |
| `--line` | `#323634` | Borders on overlays and inputs |
| `--hairline` | `#1B1D1C` | Borders inside lists and panels |
| `--ink` | `#E5E8E5` | Primary text |
| `--ink-2` | `#AEB5B1` | Terminal output, secondary body text |
| `--muted` | `#909894` | Labels, metadata |
| `--dim` | `#5d635f` | Timestamps, keyboard hints, placeholder text |
| `--teal` | `#68AEA5` | Focus, selection, primary action, brand seam |
| `--teal-hi` | `#8CC9C1` | Hover on teal |
| `--green` | `#85BC7E` | Passing test or command |
| `--amber` | `#D5AB68` | Waiting, plan mode, pending review |
| `--red` | `#D77D79` | Failure, destructive action |

Overlay surface `#171918`. Overlay scrim `rgba(10,11,10,0.6)`. Block row hover
`#181A19`.

Diff add `rgba(133,188,126,0.10)` background on `#C7E0C2` text.
Diff remove `rgba(215,125,121,0.10)` background on `#E9BEBC` text.

**No** gradients, glassmorphism, purple/blue "AI" styling, neon, or glow. Colour
is never decoration: only state, focus, or brand.

**The window is opaque and nothing behind it is blurred.** Both are Warp
appearance settings and both arrive through one door: tauri's window effects
require a transparent window, and `transparent` on macOS does not compile without
the `macos-private-api` feature that the `macOSPrivateApi` config flag turns on —
a build-wide switch with no runtime setter, and one tauri's own configuration
documents as barring the app from the App Store. Every binary would carry a private API for a
setting shipped off, and what it buys is the frosted panel the line above rejects.
The version needing no flag is worse, not better: fading the terminal surface
inside an opaque window looks like opacity in a screenshot while showing Tervin's
own background rather than the desktop, which is a capability claimed instead of
held. Settings states this where the slider would be. Inactive-pane dimming is
different and is built — it is a statement about Tervin's own panes and asks the
window server for nothing. Reasoning in `COMPETITIVE-SPEC.md` §3.6.

## Themes, including the ones Tervin did not write

The table above is Tervin's own theme. Fifteen themes ship and a user can write
more, so the rule needs its scope said exactly: **what this document fixes is the
set of tokens and what each one means, not the values behind them.** A surface may
use no colour outside the tokens — that is what "these hex values and no others"
protects — and a theme may leave none of them out. `ui/src/design/themes.ts`
requires every token as a hex value before a theme enters the picker, which is also
what makes the paragraph below possible: a theme that cannot be measured cannot be
listed. Nothing about a theme can reintroduce a rejected effect, because every token
is one flat colour: there is no token a gradient, a glow or a translucent panel
could be written into.

**Contrast is measured and reported, never enforced.** `ui/src/design/contrast.ts`
computes WCAG 2.1 ratios, and `wcagLevel` returns the name of the band a ratio falls
in — never a pass or a fail. The theme editor separates three groups because one
threshold across all of them is a warning that is always on, and a warning that is
always on is not a warning: chrome text below AA is flagged, because that is
Tervin's own interface; a palette slot below AA *large* is flagged, because that is
where a program's output stops being readable; and `ansi black` is measured and
shown but never ranked, since it is a fill that sits near 1:1 against the background
in every dark palette anyone has published — it has its own check instead, for being
*identical* to the terminal background, which would make a `setab 0` block paint
nothing. **A contrast warning never disables Save.** A theme that is hard to read is
the user's to choose; a control that refuses without saying why is the silent
disabled control this document rejects.

**What a theme must clear to ship**, measured rather than asserted: `ink` on panel
and `ink` on the terminal background at AAA, `muted` on panel at AA. The floors
across the fifteen are 12.20 and 4.51 — nocturne, one hundredth of a point above the
line — and `contrast.test.ts` holds them, so a sixteenth theme with grey-on-grey
chrome fails a test rather than shipping. One palette entry is below AA large,
nocturne's `brightBlack` at 2.90, and it is named in that test rather than hidden
behind a lowered threshold. Only `tervin-contrast` makes a contrast claim in words,
and its note names the two colours the claim is about: primary and secondary text,
not the palette, whose dimmest grey measures 6.52.

## Type

UI: **IBM Plex Sans** (fallback system-ui). Event tags: **IBM Plex Mono**, which
is bundled for that role and no other. Key caps are not in it. A macOS cap is a
modifier symbol plus a letter, and the modifiers — ⌘ ⌥ ⌃ ⇧ ↵ ⇥ ⌫ ⌦ ← → — are
absent from both bundled latin subsets, so a cap that named a bundled face would
draw its letter in one typeface and its modifiers in another. Caps take the
system mono face whole instead, and get one face for the whole string. All other
machine text, the terminal included, renders in the mono stack from Settings,
which Tervin does not bundle.

| Size | Weight | Use |
|---|---|---|
| 27px | 600, −0.02em | Page title |
| 18px | 600 | Section |
| 14px | 600 | Subsection |
| 13px | 400 | Body |
| 12.5px | 400 | Control labels, list titles |
| 12px | 400 | Secondary body |
| 11.5px | mono | Metadata |
| 11px | uppercase, .08em | Section labels |
| 10.5px |: | Chips, event tags, keyboard hints |

Terminal text 12–12.5px. Never below 10.5px anywhere, and 10.5px only for chips,
event tags and keyboard hints.

Monospace for commands, output, paths, branches, ids, durations, costs, ports, and
event tags. Add `font-variant-numeric: tabular-nums` to any number that updates in
place.

## Geometry

4px base unit; padding and gaps are multiples: 4, 6, 8, 9, 11, 13, 16, 18, 22.

Controls are 22 / 24 / 26 / 28px tall. Chrome: top bar **44**, tab strip **29**,
panel header **~38**, status rail **26**. The top bar was 42 until it took the
surface navigation; no surface changes it. The rail was 25 until it took a fill of
its own: it is the only zone painted `panel` rather than `bg`, and 26 divides evenly
around the 1px rule along its top.

The surface area between the bar and the rail is inset **14** and separates the zones
inside it by the same **14**, so the gutter beside the terminal reads like the gutter
around it. 14 is not on the multiples list above deliberately: it is chrome geometry,
like the four heights in the paragraph before it, rather than a gap between controls.

Radius: 4 (chips) / 5 (buttons, inputs) / 6–8 (panels, overlays) / 12 (system
notifications only).

Borders are 1px hairlines: `#1B1D1C` inside lists, `#232624` between regions,
`#323634` on overlays and inputs. Cards, thick borders and big rounded containers
are forbidden: separate with a hairline and space.

**One shadow exists in the entire product:** `0 22px 56px rgba(0,0,0,0.55)` on
overlays. Nothing else casts one.

## Components

**Button**: h26/h28, radius 5, 12.5px. Primary is filled `#68AEA5` with
`#141514` text at 600 weight, **one per view**. Secondary is 1px `#323634`,
transparent, hover `#232624`. Danger is 1px `#D77D79` outlined, **never filled**:
filled red reads as a state, not a choice. Ghost has no border. Every button:
`white-space:nowrap; flex:0 0 auto`. Disabled controls explain themselves in the
label or a sibling line: never a silent grey button.

**Status chip**: h19–24, 1px border in the state colour, same colour text,
transparent fill, 10.5px.

**Waiting chip**: h26, radius 5, 12px sans, 1px amber border and amber text. A
separate control from the status chip on purpose — it is the only chip that is asking
for a decision rather than reporting a state, and it is a button. It renders only
while something is waiting; there is no empty or disabled form of it.

**Dot**: 6–7px circle in the state colour. Success dots at 0.55 opacity.

**Event tag**: 10.5px uppercase monospace, letter-spacing .04em, coloured by event
class. Machine vocabulary, so it looks like it.

**Block** (command + output): no card. Row padding `9px 18px 11px 15px`,
transparent 2px left border that becomes `#232624` on hover with background
`#181A19`. Status dot, then command in 12.5px mono, then right-aligned tabular
metadata: exit code · duration · time, in that order. Output indented 16px in
`--ink-2`. Optional guided-mode explanation as a 12px muted line behind a 2px
`#323634` left border. Raw output is always reachable.

**List row**: 11px 13px padding, hairline bottom border, 2px left border
transparent → `#68AEA5` when selected with `#1B1D1C` background. Max two lines,
both truncating.

**Tabs**: 29px tall, mono at 11.5px, with no chrome at all — no border, no fill, no
radius, on any of the four sides the strip can sit on. Selection is weight and colour
only: `--ink` at 600 against `--muted` at 400. It costs no layout, because a
monospaced face draws both weights on the same advance, so the selected tab is exactly
as wide as it was. This replaced a teal underline and a filled active tab: the well
below is the subject of that zone, and a tab that looks like a button competes with it.
Session dot, close × that stops propagation, draggable to reorder and to move between
panes.

**Well**: one per pane, radius 8, 1px `#323634`, `overflow: hidden` so the corner
actually cuts the terminal's rows. That is the line colour rather than the
between-regions `#232624` because it is also the fill already painted behind the panes,
so the sliver the corner reveals continues the border instead of showing a hole. The
pane box behind it takes the same radius, so the accent hairline marking the focused
pane follows the corner instead of crossing it.

**Surface navigation**: 26px labels in `--muted` at 400, active is `--ink` at 600
over a 2px `#68AEA5` bottom border. Counts beside a label are a bare mono number in
`--dim`, never a chip. This replaced a row of filled pills: the top bar is the only
place surfaces are switched, and a pill per surface reads as a row of buttons rather
than as a statement of where you are.

**Toggle**: 30×17 track, 13px knob, teal when on, `#2A2E2C` when off.

**Input / composer**: 1px `#323634`, radius 6, background `#141514`, 9px 11px
padding, placeholder `#5d635f`.

**Diff**: 10% tint rows, never solid blocks. Sign column 20px, line number 38px
right-aligned in `#5d635f`. Side-by-side above ~900px of pane width, unified below.

**Resize handle**: 5px, `#232624`, `cursor: col-resize`/`row-resize`, `#68AEA5`
on hover and while dragging.

**Overlay** (palette, modal): `#171918`, 1px `#323634`, radius 8, the one allowed
shadow. Escape always closes; the first row is preselected.

**System notification** uses macOS geometry: radius 12, `#22262A` surface, `#3A4046`
borders, system greys, up to three inline actions. It is the OS speaking, so it
does not use Tervin's palette.

## Layout

- Agent UI never exceeds ~30% of the window by default. **This governs the terminal-first
  arrangement**, where the agent chrome is the inspector beside the well and a chip in the
  top bar — it is a cap on how much of a terminal the agents may take, not a cap on a
  surface. The Agents surface and its Mission Control mode are agent UI end to end and use
  the full window, the way Review and History do; read as a cap on those, the rule would
  forbid the surface rather than the encroachment it exists to prevent. Written down here
  because a rule with an unrecorded exception is a rule the next reader repairs the wrong
  side of.
- **Collapse, never squeeze.** Below a threshold, hide a pane or fold controls into
  a `⋯` menu. Never shrink buttons until labels wrap or clip.
- Every flex child holding text: `min-width:0` plus
  `overflow:hidden; text-overflow:ellipsis; white-space:nowrap`.
- Bars that can overflow: `flex-wrap:wrap` or an overflow menu.
- Panes, drawers and bottom panels are user-resizable by dragging their divider,
  and those sizes persist.
- Nothing is fixed-position over terminal output.
- Under ~860px the supporting column hides entirely and returns via a button: no
  two-column compromise.
- **The context inspector force-closes below the width at which the well would hold
  fewer than 80 columns, and that width is computed rather than chosen.** 330 of
  inspector, 14 of surface padding each side and 14 of gap, the pane's own 8 each side,
  two 1px well borders and xterm's 15px scrollbar gutter; plus the file explorer and a
  vertical tab strip when either is on, because both stand between the window edge and
  the well; against a cell measured at 8.0361px at the default `fontSize: 13` and scaled
  from there with the size, which is a control on ⌘= and on every terminal profile. At
  the defaults that is **1048px**; with the explorer open it is around 1374, and at
  `fontSize: 20` around 1395. A threshold frozen at 1048 kept the inspector open beside a
  45-column well at 1100px with the explorer on, which is the outcome it exists to
  prevent. A
  force-close is the *layout's* answer and is held apart from the user's, so widening the
  window reopens what was asked for; and while it is in force `⌘B` says why rather than
  toggling a column that cannot be drawn.
- **Every field in the status rail is derived on render, and a field with nothing
  behind it draws nothing.** No task progress until something counts steps, no
  latency because SSH exposes none, no cost for a runtime that has reported none.
  An empty slot is the honest rendering of an empty fact; a zero is a claim.
- **Output that arrives while you are scrolled up is announced in the pane, not in
  the rail.** The count and its jump-to-bottom button belong beside the output they
  are about, and the counter is coalesced into an animation frame so a fast-scrolling
  command costs one render rather than one per line. Routing it through the rail
  would move the message away from its subject and undo the coalescing to do it.

## Interaction

Keyboard first:

| Key | Action |
|---|---|
| `⌘K` | Command palette |
| `⌘B` | Context inspector |
| `⌘⇧P` | Agent profile |
| `⌘D` | Split |
| `⌘⇧A` | Approve |
| `⇧⇥` | Cycle agent mode |
| `⌘.` | Stop a thread |

Every action is in the palette; mouse support is additive.

Motion is 150–220ms and only for orientation: pane open/close, state change. No
looping or ornamental animation. Respect `prefers-reduced-motion`.

**The context inspector is the exception and does not animate.** It is a column
beside the terminal, so animating its width or its position reflows output for
the length of the animation — moving text somebody is in the middle of reading,
which is the one thing a terminal must never do. Colour and opacity may change;
no layout property may.

Show real capability per agent runtime: absent or explicitly disabled controls,
never fake parity. **"Unknown" is a valid state**: show it in muted grey instead
of guessing.

## Copy

Precise, candid, calm, technical.

| Say | Not |
|---|---|
| Agent is waiting for approval | AI needs your attention! |
| Tervin cannot roll this back | Safely sandboxed |
| Review 3 changed files | Magical code review |
| State unknown for this runtime | Agent is thinking… |
| Writes schema to a non-local database | Performs some database work |
| 23 passed, 1 failed | Almost there! |

Never: magical, revolutionary, supercharge, all-in-one, unlock, seamless,
AI-powered. Never imply certainty an agent does not have: show plan, command,
files, diff, test result, evidence.

In Guided mode add exactly one plain-English sentence under a command: no jargon,
no second sentence.

**One surface implements that rule and no other surface reads the level.** It is the
Block row — the **Block** entry above gives the line its geometry — and the sentence
comes from `rules-engine`'s `explain`, which returns the classifier's own `reason`
for the most dangerous thing it found, or a clause from a small table of programs
Tervin already models, or nothing at all. *Nothing at all is the common case*, and it
is the rule holding rather than the mode failing: a level that always had something to
say would have to start guessing, and a line under every command is furniture. A
sentence that could not be read is drawn exactly like a command that has none, so a
Block that is waiting and a Block that will never have one look identical rather than
flickering a placeholder.

Standard draws the line nowhere. Expert removes explanatory text and confirmations
that are not safety-bearing, and **removes no safety confirmation** — a level that
quietly disabled a check is `bypassPermissions` under another name, which this product
refuses, so the picker says what Expert leaves alone in the same breath as what it
takes away. There is no fourth level.

**Expert removes nothing today**, and that is stated on screen rather than left to be
discovered: no surface has less to say at Expert than at Standard. The rule above is
the one a surface has to satisfy when it starts reading the level, not a description of
a build that already does. The level is named in the status rail and set in
Settings → Appearance and on the third step of first run, from one vocabulary
(`ui/src/lib/disclosure.ts`) so the three cannot come to describe a level differently.

Say what a level does *today*, never only what it means. `DISCLOSURE_READS_TODAY` is
that sentence, it is on screen in Settings and in the rail's tooltip, and it names the
one surface — narrow it in the change that widens it, and not before.

## Instant rejects

Gradients · Glassmorphism · Purple-blue AI styling · Glowing orbs · Emoji · Big
rounded cards · Icons in coloured circles · Chat bubbles · Dashboard card clutter
· Looping animation · Colour as decoration · Fake feature parity · Silent disabled
controls · Body text below 12px

**Silent disabled controls** is the one of those that generalises, and
[`INDICATION.md`](./INDICATION.md) is where it is enforced: every asynchronous
transition in `ui/src` — each disabled control, each swallowed failure, each
debounce and poll — with what indicates it and a verdict of present, fixed, or
recorded with a reason. Add a row when you add a transition. Prefer a sentence
beside the control or a label that changes over a `title`: a browser is not
obliged to open a tooltip over a `disabled` element, so a reason that lives only
there may never reach the one reader who needs it.

## Fonts in the desktop app

The mockups in [`docs/reference/`](./reference/) load Geist and JetBrains Mono
from Google Fonts. The shipped app bundles neither of those. It bundles **IBM
Plex Sans** for the interface and **IBM Plex Mono** for event tags, as
`woff2` taken from `@fontsource/ibm-plex-sans` and `@fontsource/ibm-plex-mono`:
the latin subset only, upright only, Sans at 400, 600 and 700 and Mono at 400 —
one face for each weight something in `ui/src` renders, and none for a weight
nothing asks for. That is four `@font-face` rules, declared in
[`ui/src/design/fonts.css`](../ui/src/design/fonts.css) with the reason for each
choice written above it. The built stylesheet fetches those four files from
`/assets` and nothing else: the Tauri CSP allows `font-src 'self' data:` only,
and a desktop tool must not depend on a network round-trip to render its first
frame.

The terminal face is not bundled, because it is not Tervin's to choose.
`--font-mono` is overwritten at runtime from the appearance setting, whose
default is a Nerd Font chain so that powerlevel10k and starship prompt glyphs
render. Every family that chain names is one the user is expected to have
installed already; an absent family is skipped silently for the next entry.
Tervin ships none of them.

Neither bundled subset covers everything the interface draws, and the gap is
measured rather than assumed. `ui/src/design/glyphs.test.ts` decodes the `cmap`
out of the shipped `woff2` files and holds an entry for every non-ASCII character
in `ui/src`, saying which face draws it and, where nothing bundled does, why the
platform's fallback is acceptable there. The one place it is not acceptable is a
key cap, whose characters would otherwise split across two faces inside a single
three-glyph string; that is why key caps name no bundled family at all.
