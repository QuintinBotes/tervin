# Tervin design system

The authoritative visual specification. The design system is **Paper Chrome**: *the terminal well is
its own surface with its own ink, and chrome is furniture around it.* Read this before building any
Tervin surface. It is dense, quiet and keyboard-driven. **When in doubt, remove something.**

There are **two** wells, one a shell draws into and a darker one that takes the pane while a program
owns the alternate screen, and the rule is that the alt-screen well is the darkest colour any
chrome writes. **It is not dark-first.** Three chrome themes ship: **Glow**, the near-black glass
chrome the v3 design is drawn in and the one a new workspace starts on, and beside it the two flat
chromes, Graphite (dark) and Paper (light furniture). Every well is near-black under all three. A
light chrome is not a dark one inverted, and every rule written against a dark page had to be
argued again for a light one. **A component never branches on the chrome; only tokens do**, and
`ui/src/app.chromeswitch.dom.test.tsx` proves a switch writes custom properties on the root and
touches no class and no inline style.

**Glow's glass, gradient and glow are a superset of the chrome tokens, not a set of its own.** The
flat chromes fill every one of them with a flat answer: glass is the panel, because nothing sits
behind a flat chrome's panel to show through; gradient is the accent, because a flat chrome has one
accent and no blend; the three glows are `none`, because a flat chrome never glows. That is what
keeps the no-branching rule true. A token that some chromes have and others do not is a branch
waiting to be written, and the branch is the thing being forbidden.

**Two design files ship and they are the pixel authority; this document is the reference for what
the tree does.** `Tervin.dc.html` and `Components.dc.html` are under
[`superpowers/specs/assets/claude-design/`](./superpowers/specs/assets/claude-design/), with the
support script and the logo beside them, and where a value below cites the design rather than a
rendered build it is one of those two being cited. The split is the useful one: a design file says
what a surface should look like and cannot say what was built, and this document says what was built
and is checked against the code for it.
[`ui/src/design/design-doc.test.ts`](../ui/src/design/design-doc.test.ts) reads the scales,
the rungs, the chrome heights, the fixed surface dimensions, the shadow, the scrim, the motion
table and its ceiling, the focus ring, the disabled opacity, the collapse threshold and every hex in
the colour table back out of `base.css`, `themes.ts`, `keymap.ts` and `App.tsx`. No superseded build
is in the tree for an implementer to find first, and none may be pointed at from here.

**What that does not cover is stated rather than implied.** The measured numbers in the prose, the
contrast ratios, the glyph advances and the pixel widths in the Layout section, belong to
`contrast.test.ts`, `columns.test.ts` and `app.density.dom.test.tsx`, and each is written beside the
claim it supports. A few are illustrative and checked by nobody, such as "about 7.1px per character"
and "~30% of the window"; those are argument rather than specification.

**Where the components are, and which test holds which claim below.** Three chromes ship, Glow is
the one `DEFAULT_CHROME_ID` names, and the vocabulary a new surface is built out of is the Glow
library under [`ui/src/design/glow/`](../ui/src/design/glow/): twelve primitives and nine
composites, each documented control by control in [`COMPONENTS.md`](./COMPONENTS.md). There were
twelve composites until spec 048 phase 2 deleted the top bar and the rail with the frame they drew,
and phase 5 redrew the diff view in `ui/src/design/tervin/`.
**That spec is redrawing the interface on shadcn/ui, on Base UI with Tailwind v4, and until its
phase 8 the two systems sit side by side.** The redrawn folders are the ones
`ui/src/design/redrawn.ts` lists, `components/ui`, `design/tervin` and `shell`, and the frame is
the first thing redrawn: this document's Geometry, Layout and Interaction sections describe the
sidebar where they used to describe a top bar and a rail, and everything else here is still the
Glow system the surfaces are drawn in. No single scan
holds this document. The colour table, the type scale, the height rungs, the corner rungs, the
chrome heights and the motion table are read back out of the code by
[`design-doc.test.ts`](../ui/src/design/design-doc.test.ts), cell by cell against what `applyChrome`
writes. The alt-screen well being the darkest colour any chrome writes, and gradient, glow and blur
appearing only under a live-state selector, are [`chrome.test.ts`](../ui/src/design/chrome.test.ts),
which measures the first by compositing every translucent token over its own chrome's page and reads
the second off the stylesheets as text. Every ratio in the contrast tables, including the pairs that
fall below AA and are listed rather than rounded away, is
[`contrast.test.ts`](../ui/src/design/contrast.test.ts). The motion table has a second half in
[`motion.test.ts`](../ui/src/design/motion.test.ts), which holds the eight durations, the 400ms
ceiling on anything that runs once and the one-to-two-second band a loop must sit in, against
`base.css` and `glow.css` rather than against this page. The six control heights are
[`components.test.ts`](../ui/src/design/components.test.ts) alone, which defines the rungs as a set
and fails on a height or a corner written anywhere in `ui/src` outside them and the graphics
enumerated with their reasons; the five corners are that file and
[`token-values.test.ts`](../ui/src/design/token-values.test.ts), which follows each `var()` chain to
the literal at the end of it. The pairing here used to name both files for both sets, and
`token-values.test.ts` holds no height at all.
And every state a Glow component draws is held by the `*.dom.test.tsx` beside that component, which
is where a claim about one control rather than about the system belongs.

## What Tervin is

A correct, fast terminal whose development workflow becomes more legible when coding agents
participate. It is **not** a chat app with a terminal widget, and **not** an IDE. The terminal is
the centre; plans, diffs, tests, permissions and agent state are progressive disclosure around it.

## Colour tokens

**These tokens and no others**, and each has three values because there are three chromes. A surface
may use no colour outside this set, and a component may not read which chrome is on. Every column is
written out in [`ui/src/design/themes.ts`](../ui/src/design/themes.ts) rather than derived from four
anchors by `color-mix`, which is what makes each of them measurable: a mixed value cannot be held
above a contrast floor or below the well's luminance by a test.

**Seventeen properties are skipped by the colour scan, and fifteen of them are the second table
below**: a filter function, a gradient, three glows and three elevations written as box-shadows, the
mark's two glow opacities, and five corners written as lengths. The other two are the diff tints,
`--tervin-diff-add` and `--tervin-diff-del`, which stay in *this* table beside the colours they are
mixed from: each is a `color-mix` over whatever surface the row sits on, so it has no resolved value
to measure until something is behind it, and moving it away from the greens and reds it blends would
hide where its colour comes from. They are chrome tokens either way, because the set `applyChrome`
writes is the set `chrome.test.ts` measures and `design-doc.test.ts` reads back, and a value defined
outside it is one nothing is asked to hold. `chrome.test.ts` names all seventeen as `NOT_A_COLOUR`
and skips them; a token in neither the colour scan nor that list fails.

The property names are what a call site writes. Where Paper Chrome's own name differs it is in
brackets: the brief's `raised`, `hairline` and `accent` are 167 call sites' `--tervin-raised`,
`--tervin-hairline` and `--tervin-accent`, and renaming a CSS property is a legitimate change that
is not this one.

| Property | Glow | Graphite | Paper | Use |
|---|---|---|---|---|
| `--tervin-bg` | `#0A0B0F` | `#08080A` | `#FAFAFC` | App background |
| `--tervin-panel` | `#171922` | `#0D0D10` | `#FFFFFF` | Panels and surfaces. Under Glow this is the opaque colour under the glass |
| `--tervin-raised` (`panel2`) | `#0E0F16` | `#0A0A0C` | `#F4F4F7` | Popovers, hovered controls, a selected row, the status bar |
| `--tervin-line` | `#202125` | `#28282A` | `#DBDBDD` | Dividers between regions |
| `--tervin-hairline` (`line2`) | `#1B1C25` | `#19191B` | `#ECECED` | Borders inside lists and panels |
| `--tervin-ink` | `#F2F3F7` | `#F4F4F6` | `#12121A` | Primary text |
| `--tervin-ink-2` | `#B8BAC6` | `#C6C6CE` | `#3B3B48` | Secondary body text |
| `--tervin-muted` | `#7E808E` | `#8D8D99` | `#63636E` | Labels, metadata |
| `--tervin-dim` | `#6B6D7A` | `#80808B` | `#6E6E79` | Timestamps, keyboard hints, placeholder text |
| `--tervin-accent` (`acc`) | `#8B5CF6` | `#625CFF` | `#4442D0` | Focus, selection, primary action, the far stop of the mark's gradient |
| `--tervin-accent-hi` | `#A78BFA` | `#8B84FF` | `#3534B4` | Hover on accent *text*: a link, a file path |
| `--tervin-accent-fill-hover` | `#7C4FE8` | `#5750E8` | `#3534B4` | Hover on an accent *fill*: the primary button |
| `--tervin-accent-ink` | `#0A0B0F` | `#FFFFFF` | `#FAFAFC` | Text drawn *on* the accent |
| `--tervin-overlay` | `#0F1017` | `#141418` | `#F7F7FA` | The overlay surface: dialogs, palette, menus |
| `--tervin-block-hover` | `#14151D` | `#101014` | `#F4F4F7` | A hovered Block row |
| `--tervin-amber-bg` | `#221B12` | `#221F17` | `#F7EEDC` | The fill of an amber block |
| `--tervin-amber-line` | `#4A3A1E` | `#4A4030` | `#E4CD9E` | Its outline |
| `--tervin-amber-ink` | `#F5B860` | `#E0C48F` | `#6B4E14` | Text inside one |
| `--tervin-amber` (`amDot`) | `#F5B860` | `#D5AB68` | `#B98A3A` | Waiting, plan mode, pending review |
| `--tervin-green` (`grn`) | `#4ADE80` | `#4ADE80` | `#137A40` | Passing test or command |
| `--tervin-red` | `#F0716B` | `#D77D79` | `#A4504C` | Failure, destructive action |
| `--tervin-well` | `#0D0E14` | `#0F0E13` | `#0A0A0C` | The terminal well |
| `--tervin-well-alt` | `#050506` | `#050506` | `#050506` | The well while a program owns the grid |
| `--tervin-well-line` | `#0D0E14` | `#0D0D10` | `#0A0A0C` | The well's outline |
| `--tervin-glass` | `rgba(23,25,34,0.82)` | `#0D0D10` | `#FFFFFF` | The panel fill, with its alpha. Opaque under the flat chromes |
| `--tervin-glass-border` | `rgba(255,255,255,0.09)` | `#19191B` | `#ECECED` | The idle border of a glass surface |
| `--tervin-scrim` | `rgba(6,6,9,0.55)` | `rgba(4,4,6,0.42)` | `rgba(4,4,6,0.42)` | The wash behind a modal |
| `--tervin-diff-add` | `color-mix(in srgb, #4ADE80 14%, transparent)` | `color-mix(in srgb, #4ADE80 14%, transparent)` | `color-mix(in srgb, #137A40 14%, transparent)` | An added diff row |
| `--tervin-diff-del` | `color-mix(in srgb, #F0716B 14%, transparent)` | `color-mix(in srgb, #D77D79 14%, transparent)` | `color-mix(in srgb, #A4504C 14%, transparent)` | A removed diff row |
| `--tervin-role-planner` | `#5B8DEF` | `#5B8DEF` | `#5B8DEF` | The Planner role |
| `--tervin-role-coder` | `#22D3EE` | `#22D3EE` | `#22D3EE` | The Coder role |
| `--tervin-role-tester` | `#4ADE80` | `#4ADE80` | `#4ADE80` | The Tester role |
| `--tervin-role-reviewer` | `#8B5CF6` | `#8B5CF6` | `#8B5CF6` | The Reviewer role |
| `--tervin-role-custom` | `#B8BAC6` | `#B8BAC6` | `#B8BAC6` | A role the product did not name |

And the fifteen materials, which are the rest of what the colour scan skips: the two it skips and
does not print here are the diff tints in the table above. They are in the same set, written by the
same function, and `chrome.test.ts` skips each by name rather than by pattern.

| Property | Glow | Graphite | Paper | Use |
|---|---|---|---|---|
| `--tervin-glass-blur` | `blur(20px) saturate(1.2)` | `none` | `none` | The backdrop filter a glass surface applies |
| `--tervin-gradient` | `linear-gradient(135deg, #22D3EE 0%, #8B5CF6 100%)` | `#625CFF` | `#4442D0` | The accent as a fill: a blend under Glow, flat under the others |
| `--tervin-glow-cyan` | `0 0 24px rgba(34,211,238,0.35)` | `none` | `none` | What a running element casts |
| `--tervin-glow-violet` | `0 0 24px rgba(139,92,246,0.35)` | `none` | `none` | What a selected or focused element casts |
| `--tervin-glow-amber` | `0 0 18px rgba(245,184,96,0.30)` | `none` | `none` | What a waiting or pending chip casts |
| `--tervin-mark-glow` | `0.9` | `0` | `0` | How much of the mark's blurred copy of itself shows at rest |
| `--tervin-mark-glow-hover` | `1` | `0` | `0` | The same while the pointer is on the mark |
| `--tervin-elevation-1` | `0 1px 2px rgba(0,0,0,0.4)` | `none` | `none` | A card at rest |
| `--tervin-elevation-2` | `0 4px 12px rgba(0,0,0,0.5)` | `none` | `none` | A card under the pointer |
| `--tervin-elevation-3` | `0 24px 64px rgba(0,0,0,0.6)` | `0 24px 60px rgba(4,4,6,0.28)` | `0 24px 60px rgba(4,4,6,0.28)` | A modal, and the one elevation the flat chromes have |
| `--tervin-radius-panel` | `12px` | `12px` | `12px` | A panel's corner |
| `--tervin-radius-card` | `10px` | `10px` | `10px` | A card's |
| `--tervin-radius-chip` | `6px` | `6px` | `6px` | A chip's and a pill's. The status dot is 6px across and round |
| `--tervin-radius-modal` | `16px` | `16px` | `16px` | A modal's |
| `--tervin-radius-button` | `8px` | `8px` | `8px` | A button's |

**The five corners are identical under all three chromes, and that is a decision.** Three chromes,
one layout, one type scale, one radius scale: a corner that moved with the chrome would make a
screenshot under one of them stop describing the others, which is the same argument the well's
interior is pinned on. So is the role set, for a different reason on the same principle: a role's
colour is the role's and not the chrome's, and a Planner card that changed hue with the furniture
would make the colour a decoration.

Six of those rows carry a decision rather than a value.

**There are two wells, and the darker one is the floor.** A rule making the ordinary well the floor
would forbid the second well, so the claim moved down one surface and got *stronger*:
**`--tervin-well-alt` is the darkest colour any chrome writes, strictly, with no exceptions**, which
`chrome.test.ts` measures against every property `applyChrome` writes. A translucent value is
resolved over its own chrome's page before it is measured, because a colour with an alpha is not a
colour until something is behind it.

**Under Graphite the ordinary well now sits above `panel`**, with four of the chrome's colours darker
than it, and under Glow the page itself is below the well. A well is identified by being a bounded
surface with its own interior palette, not by being the darkest thing in the room — and since the v3
well fills its column, what bounds it is the rule each neighbour draws rather than an edge and a
corner of its own. See the radius section for what went and why.
`the_ordinary_well_is_free_to_sit_above_the_chrome_around_it` names which surfaces are below it
under each chrome, so any of them moving is a decision rather than a drift.

**The glass panel around the terminal well is not built, and the decision is the owner's, taken on
2026-09-13.** The v3 specification asks for one: the well sits inside a panel of the chrome's glass,
blurring whatever is behind it. Three refusals already in the tree argued against building it, and
none of them was written for this question. `app.zones.dom.test.tsx` walks the terminal stack's
ancestors for `backdrop-filter` by name and asserts the stack carries no border, which is the v3
shell's own decision that the well *is* the surface rather than a thing sitting on one. `themes.ts`
and `glow.css` each say that blur over a flat background is invisible, which is what is behind that
stack. So a glass panel here would buy a compositing pass on every frame for an effect nothing can
see, and the card's edge stays what it already is: its accent bar and its header's hairline.

What that costs is worth naming rather than hiding. The specification's own material for the well is
not in the product, and the measurement written to time the blur's frame cost, row (1) of the form A
section in `docs/PERFORMANCE.md`, has nothing to time and stays recorded as not taken with that
reason. If the well is ever given a ground that something shows through, the three refusals above are
where the argument restarts, and each of them is a test rather than an opinion.

**The two wells are one step apart under Paper and a real step apart under Graphite.** The design makes
Paper's ordinary well *white*; Paper here keeps a dark well and takes the same `#050506` floor,
which is the one place the product is knowingly quieter than the design. **That is a refusal rather
than a deferral, because it was measured.** What stops it is the **foreground**: on `#FFFFFF` all
fifteen palettes land between 1.00 and 1.58:1, and the 1.00 is `tervin-contrast`, whose foreground
*is* `#FFFFFF`, so a white well would render an empty rectangle in every palette that ships.
`contrast.test.ts`'s *the white well the design specifies, priced* carries the number for each. Nor
can better colours fix it: 7:1 against white caps a foreground's luminance and 7:1 against `#0F0E13`
puts a floor above that cap, so a white ordinary well would have to follow the palette's own
`drawnFor`, which reopens the split that made the well chrome-owned. The four palettes marked
`drawnFor: "light"` are the shape of that work if it is ever taken: they clear AA large on white at
3.06 to 3.32:1, and the dark ink each was drawn with is still in the file as its own `brightWhite`,
at 13.24 to 15.31:1 against white.

**`--tervin-well-line` equals the well under Paper and under Glow on purpose**, because a lighter rim
around a dark slab reads as a bevel wherever the value gap already draws the edge, and this system
has no bevels. Under Paper the page is lighter than the well and under Glow it is darker, and in
both cases the seam is already there. Under Graphite alone the outline is a step of its own.

**`--tervin-line` and `--tervin-hairline` hold the same value under Graphite and different values under
Paper.** They are two roles rather than two colours, a region boundary against a row boundary inside
one region, and reading the Graphite column as interchangeable is how a list ends up ruled in the
divider colour: invisible under Graphite and a grid under Paper.

**What the inside of the well is drawn with does not move with the chrome**, so a screenshot of output is
the same artefact under any chrome and on either well. Ten properties, one value each:
`--tervin-well-raised` `#141418`, `--tervin-well-hairline` `#19191B`, `--tervin-well-ink` `#F4F4F6`,
`--tervin-role-ink` `#0A0B0F` (the glyph on a filled role tile, beside the five role colours in
`ROLE_COLOURS` because both halves of that pair are the role's rather than the chrome's),
`--tervin-well-ink-2` `#C6C6CE`, `--tervin-well-muted` `#7C7E8C`, `--tervin-well-accent` `#8B5CF6`,
`--tervin-well-running` `#22D3EE`, `--tervin-well-amber` `#F5B860`,
`--tervin-well-card` `#101117`, `--tervin-well-green` `#4ADE80`, `--tervin-well-red` `#F0716B`,
`--tervin-well-path` `#22D3EE`.
They sit in the chrome table even though no chrome varies them, because that is the set
`chrome.test.ts` measures and a well-interior colour defined outside it could go below the floor
unnoticed. `--tervin-well-raised` moved with the two-well change, since at `#0D0D10` a bar drawn on
the well was a step *below* the lifted well.

The last four arrived with the Block card of phase 2d and each is a colour the well needed and did
not have. `--tervin-well-card` is the ground a command's own rows are tinted with: the design's
`rgba(18, 19, 26, 0.55)` written opaque, because it reaches the screen through xterm's
`backgroundColor`, which takes `#RRGGBB` and masks the alpha byte off. It sits above the lightest
well any chrome writes and below `--tervin-well-raised`, so a card lifts off the grid and a strip
still lifts off a card. The obvious alternative, each chrome's own `blockHover`, is `#F4F4F7` under
Paper, which is a near-white tint painted behind glyphs every palette draws light. Green and red are
how a Block ends, and `--tervin-well-amber` was already spoken for by *Tervin stopped watching*,
which is a third thing. `--tervin-well-path` is the cyan the instant-reject list names as the one
accent-as-text exception; the well's accent is violet, so a path could not take it.

The selection colour is the chrome's too, and it is **three** values: `rgba(139,92,246,0.35)` under
Glow, `rgba(98,92,255,0.33)` under Graphite and `rgba(68,66,208,0.22)` under Paper, each with an
inactive companion at roughly half the alpha, `rgba(139,92,246,0.18)`, `rgba(98,92,255,0.18)` and
`rgba(68,66,208,0.12)`, for a pane holding a selection without focus. All six are handed to
xterm.js beside a palette's sixteen. They are chrome-owned because a palette that could set them could make selected text
unreadable in a rectangle it does not own, and the inactive pair exists because the alternative is
xterm's own flat grey. Neither pair is a custom property, and `chrome.test.ts` names both as
deliberate omissions.

The overlay scrim is `--tervin-scrim`, and it became a chrome token when Glow arrived: the flat
chromes both pin the `rgba(4,4,6,0.42)` that used to be a literal in `.overlay-scrim`, and Glow pins
a deeper `rgba(6,6,9,0.55)`, because the same wash that dims an off-white page leaves a near-black
one barely changed. What the literal was guarding against is unchanged and is a different thing: a
scrim *mixed from* a chrome colour inverts under a light chrome. A value each chrome pins is not a
value derived from the chrome, and `geometry.test.ts` still measures the ink against every surface
each chrome paints. See Geometry.

A diff row is a **14% tint of the chrome's own green or red over the surface it sits on**, held as
`--tervin-diff-add` and `--tervin-diff-del`. A tint written as an opaque colour only works on the
background it was picked against. Its text is the ink of that surface on a context line and the
chrome's own green or red on the two that changed, which `.glow-diff-row.is-add` and `.is-del` set:
the tint says a row changed at a glance and the ink says which way when the row is read, and one
statement without the other is the colour-only state this document rejects. The container the rows
sit in is `--tervin-well-alt`, the alt-screen floor and the darkest value any chrome writes:
`Components.dc.html` draws the diff on its own `--wellalt`, so that pixel is the design's, and the
argument that carries it is that a diff is somebody's source read the way a terminal grid is read.

**Gradient and glow encode state and focus only.** An idle, unselected, not-running element carries
neither, and glass is honest about where it shows: blur over a flat background is invisible, so the
material reads on overlays, the palette, modals, the toasts and anything drawn over the terminal well,
and a board column that faked depth behind it would be drawing a material that is not there. Colour
is never decoration: only state, focus, or brand.
`a_gradient_a_glow_or_a_blur_appears_only_under_a_live_state_selector` in `chrome.test.ts` is what
holds it, over the stylesheets as text: a rule that paints with `--tervin-gradient`, casts a
`--tervin-glow-*` or sets a `backdrop-filter` has to carry a selector that says the element is
running, waiting, selected, focused or current, and `backdrop-filter` is additionally allowed on the
enumerated glass surfaces because glass is a material rather than a state.

**The accent is a line or a fill, never text, with one exception, and it is named.** It appears as a 2px
nav underline, a 2px left border on a selected row, a 1px button outline, a prompt glyph, a fill on
a control no larger across than 44px, and the far stop of the mark's own gradient. 44 is the rung the design gives
its primary action, the one control a person is meant to aim at, and above it there is only the
56 rung, which was the command bar's until spec 048 phase 2 removed that bar: an accent-filled bar is a tinted region rather than a control. The bound was 30 for
as long as 30 was the top of the button set, and `accent.test.ts` measures it, resolving each fill
site through the height rungs rather than reading a number off the rule. The rule is about the token,
`#625CFF`, and not about the colour: it said *teal* through two accents. The exception is `.file-link`, the
changed-file rows in the context inspector and the paths in the diagnostics dock that Tervin has
seen on disk, which are the rows that leave the surface they are drawn on; the argument is in
[`COMPONENTS.md`](./COMPONENTS.md), written in both places because an exception nobody can find is an
exception everybody copies.

**Green, amber and red are states and never emphasis.** They appear as a 6px dot, a chip's 1px outline
with its label in the same colour, a tone utility on a word and the outlined danger button, and
nowhere else. The bell's badge was the fifth until spec 048 phase 2 removed the bell. They fill nothing larger than a dot; a pending approval's amber
*block* is filled from `--amber-bg`, a tint token of its own, so the state colour never becomes a
field.

**A fill token is never an edge.** `--panel`, `--panel2`, `--overlay`, `--bg`, the block hover and the two
well fills name surfaces; `--line` separates regions and `--hairline` separates rows inside one. A
border drawn in a fill token reads as a slightly dark line under Graphite and survives review, and
under Paper it is not there at all. Eleven of them shipped. `design/accent.test.ts` fails on a fill
token in a border position anywhere in the product, the one exception being the scrollbar thumb's
3px `--bg` border, which is padding rather than a line.

**The status bar has a fill, and the sidebar's is not a chrome's.** The 28px band under the terminal
well is painted `--panel2` with a `--line` rule along its top: the band is a floor. The top bar sat
on `--bg` with a `--line` rule along its bottom edge, a bar that was not a ceiling, and it was
removed by spec 048 phase 2. What stands at the window's edge now is the sidebar, which is drawn
from the redesign's own tokens in `ui/src/design/theme.css`, `--sidebar` and the ones beside it,
rather than from the three chromes this section tabulates. `app.zones.dom.test.tsx` is where the
band's fill and rule were read back off the element that draws them.

**The window is opaque and nothing behind it is blurred.** Both are Warp appearance settings and both
arrive through one door: tauri's window effects need a transparent window, and `transparent` on
macOS does not compile without the `macos-private-api` feature the `macOSPrivateApi` flag turns on,
a build-wide switch with no runtime setter which tauri's own configuration documents as barring the
app from the App Store. Every binary would carry a private API for a setting shipped off, and what
it buys is the frosted panel the line above rejects. The version needing no flag is worse: fading
the terminal surface inside an opaque window looks like opacity in a screenshot while showing
Tervin's own background rather than the desktop. Settings states this where the slider would be.
Inactive-pane dimming is built, because it is a statement about Tervin's own panes and asks the
window server for nothing.

## The mark

The mark is an upright **T** of two rounded bars that do not touch, on a rounded near-black tile,
the bars filled with the accent blend and drawn over a blurred copy of themselves. It is the fourth
mark this product has had. The first was two tapered halves around a seam, drawn in a teal the
product no longer has; the second was a prompt chevron with a block caret after it, which said the
same word as the interface and could not say which product it was, because a chevron is on every
terminal ever shipped; the third was an italic T, the same two bars tilted and crossing. The logo of
2026-11-15 stands them upright on a tile, which is what the app icon is.

The drawing is `ui/src/components/Mark.tsx`, inline SVG in a **512-unit** box, from the brand asset
at `docs/superpowers/specs/assets/tervin-mark.svg`, which is the logo file itself. Three rectangles,
and the numbers are the asset's, which `mark.dom.test.tsx` reads out of that file and compares with
what the component renders, so the asset is the authority for the drawing and for this table alike:

| Rectangle | `x` | `y` | `width` | `height` | `rx` |
|---|---|---|---|---|---|
| The crossbar | `136` | `150` | `240` | `44` | `22` |
| The stem, under it and clear of it | `220` | `222` | `72` | `150` | `16` |
| The tile, behind both | `51` | `51` | `410` | `410` | `93` |

No rectangle carries a rotation, which is the difference from the mark before it and is asserted on
the drawing. `design-doc.test.ts` reads all fifteen numbers and the box back out of `Mark.tsx` and
compares them with the table above, so the document and the drawing cannot part. The tile is one
rectangle where the asset draws two: the asset's 2-unit hairline is inset by one so its outer edge is
the fill's, and the component draws that rectangle with both paints.

**The tile is the logo's own ground and the one colour literal in the mark.** `#060911` with a
`#1c2740` hairline under every chrome, because the design's light lockup sets the same near-black
tile on a white page: a chrome token there would turn the logo's ground into whatever that chrome
calls dark. `accent.test.ts` pins the two values and fails on a third.

**The bars' fill is a two-stop `<linearGradient>` of two chrome tokens rather than
`--tervin-gradient`, and rather than the logo's own three stops.** An SVG fill takes a paint server
and not a CSS gradient string, so the blend is declared in the mark itself; the two stops are the
colours the chrome's own gradient runs between, `--tervin-role-coder` at offset 0 and
`--tervin-accent` at offset 1, along the asset's own line from the crossbar's top left to the stem's
foot. Cyan is read through the Coder role because no chrome token carries that hue alone, which is
the same indirection every rule in `glow.css` that needs the running hue makes;
`reads_cyan_through_the_coder_role_because_no_chrome_token_carries_it_alone` enumerates them, so
the set is a list somebody maintains rather than a number in a sentence. **The colours are therefore
the chrome's and not the logo file's**: the file runs `#62d6ff` through `#45a6ff` to `#8a7bff`, and
no chrome token carries those, so the window's bars are the logo's shape in this design system's
cyan and accent. Under Glow the blend ends on the design's violet, under Graphite and Paper on
those chromes' own accent.

**The glow is always in the SVG and the chrome decides whether it shows.** A component may not ask
which chrome is on, so the blurred copy is drawn under all three and `.tervin-mark-glow` reads
`--tervin-mark-glow` for its opacity: `0.9` under Glow, `0` under the flat chromes, because a flat
chrome never glows. The pointer raises it to `--tervin-mark-glow-hover`, which is `1` under Glow and
`0` under the other two: a literal `1` there would light a glow under a chrome that has none, which
is a chrome branch written as a stylesheet rule. Both are in the non-colour token table above. The
blurred copy is held at the asset's own 0.6 inside that group, so the token scales the logo's glow
and never exceeds it. The mark is one of the three elements `design/live.ts` allows to carry the
accent at rest, beside the primary button and the criteria bar, because the mark is an identity
rather than a state.

**The mark is drawn in one place in the window**, the sidebar's head: at **20** beside the word
"Tervin" at the sidebar's full width, and at **28** alone in the 64px rail, where it carries the
name the word carried. It was drawn in two until spec 048 phase 2, at 32 in the top bar's lockup
and at 16 in the identity menu's footer, and both went with the top bar. Outside the window the same two bars are the menu bar's template image,
`menu_bar::mark_rgba` in `crates/tervin-app/src/macos.rs`, alpha only and without the tile, because
macOS paints a template image in the menu bar's own colour.

**The wordmark is text and not an image.** The word `Tervin` at `--text-section` and weight 600 in
the chrome's ink, with the design's 9px between it and the mark. It was an image from the third mark
until 2026-11-15, a 430 by 160 export holding the tilted T and the word together, keyed out of its
near-black ground and pale under Paper because the art was light-on-dark. That file is why the
window went on drawing the old mark after the app icon was regenerated, and text has none of its
three problems: it takes the chrome's ink, it needs no keying, and it holds no picture of a mark.

**The app icons are rendered from the same logo, by hand, on this machine's tooling.** There is
no icon script: `crates/tervin-app/icons/` is regenerated from a 1024px PNG whenever the mark
changes, and the commands are recorded here so the next person can repeat them rather than
guess. The set in the tree was regenerated on 2026-11-15 with step 3 alone, from the design pack's
own export at `specs/048-redesign-shadcn/design/tervin-icon-1024.png`; steps 1 and 2 are what
producing that PNG from an SVG took for the mark before it, when no export was supplied, and are
kept for the next time one is not. The plate colour in step 2 is that earlier wrapper's `#0A0B0F`:

```sh
# 1. Render. `qlmanage` is macOS' Quick Look and is the only rasteriser assumed present:
#    this machine has neither rsvg-convert nor ImageMagick. It writes <name>.svg.png into
#    the output directory, and it renders the SVG filter, so the glow is in the icon.
qlmanage -t -s 1024 -o /tmp/tervin-icon /tmp/tervin-icon/tervin-icon.svg
sips -g pixelWidth -g pixelHeight /tmp/tervin-icon/tervin-icon.svg.png   # must be 1024 x 1024

# 2. Key the corners. Quick Look paints its canvas white wherever the plate does not
#    reach, so the render is opaque white outside the rounded corners and the Dock drew
#    exactly that until 2026-09-06. The rule, so it can be repeated: in each corner square
#    of side 200 (the arc meets the edge at 172), a neutral pixel (the channels within a
#    few steps of each other and brighter than the plate) is a blend of the plate and
#    white, so its alpha is (255 - R) / (255 - 10) and its colour is the plate. Nothing
#    else is touched, because the mark's glow is blue and reaches no corner.
python3 - <<'PY'
from PIL import Image
im = Image.open("/tmp/tervin-icon/tervin-icon.svg.png").convert("RGBA"); w, h = im.size; px = im.load()
PLATE, CORNER = (10, 11, 15), 200
for x0, y0 in [(0, 0), (w - CORNER, 0), (0, h - CORNER), (w - CORNER, h - CORNER)]:
    for y in range(y0, y0 + CORNER):
        for x in range(x0, x0 + CORNER):
            r, g, b, a = px[x, y]
            if abs(r - g) <= 6 and abs(b - r) <= 10 and r > PLATE[0]:
                px[x, y] = (*PLATE, round(max(0.0, min(1.0, (255 - r) / (255 - PLATE[0]))) * 255))
im.save("/tmp/tervin-icon/tervin-icon.png")
PY

# 3. Regenerate. Writes every size tauri.conf.json names, plus the Windows and mobile sets.
pnpm tauri icon /tmp/tervin-icon/tervin-icon.png
```

**macOS only**, and that is a fact about the tooling rather than about the product: `qlmanage` and
`sips` ship with the system and exist nowhere else, and step 2 wants Pillow, which is on this machine and is not a
dependency of the tree, so this is one more thing that has been done on
the only platform Tervin is exercised on. The wrapper SVG and the 1024px PNG are build inputs and
are not committed; what is committed is `crates/tervin-app/icons/`.

## Terminal palettes, including the ones Tervin did not write

**The table above is the chrome, and the chrome is not a theme.** Three chromes ship and there will not
be a fourth from a user, because a chrome somebody wrote could put a light rectangle where the well
is. The third one is a product decision taken in the v3 specification, not a stored row.
What a user chooses is the **terminal palette**, the sixteen ANSI colours, the foreground and the
cursor, and fifteen of those ship. A palette carries no background of any kind, so no palette,
shipped or authored, can move the well.

The palettes exist because prompt frameworks draw themselves out of the ANSI palette, so a product
that only styled its chrome would leave every powerlevel10k and starship prompt looking wrong. That
is also the scope of the rule: **what this document fixes is the set of tokens and what each one
means, and for the chrome it fixes the values too.** A surface may use no colour outside the tokens,
and a palette may leave none of its slots out: `ui/src/design/themes.ts` requires every slot as a
hex value before a palette enters the picker, because a palette that cannot be measured cannot be
listed. Nothing about a palette can reintroduce a rejected effect, since every slot is one flat
colour.

**Contrast is measured and reported, never enforced.** `ui/src/design/contrast.ts` computes WCAG 2.1
ratios, and `wcagLevel` returns the name of the band a ratio falls in, never a pass or a fail. The
theme editor separates three groups because one threshold across all of them is a warning that is
always on: chrome text below AA is flagged, because that is Tervin's own interface; a palette slot
below AA *large* is flagged, because that is where a program's output stops being readable; and
`ansi black` is measured and shown but never ranked, since it is a fill that sits near 1:1 against
the background in every dark palette anyone has published, and it has its own check instead for
being *identical* to the terminal background, which would make a `setab 0` block paint nothing. **A
contrast warning never disables Save.** A theme that is hard to read is the user's to choose; a
control that refuses without saying why is the silent disabled control this document rejects.

**What a chrome must clear to ship**, measured rather than asserted. All three put `ink` on panel at
AAA, 16.24 under Glow, 17.67 under Graphite and 18.63 under Paper. Two of the three put `muted` on
panel at AA, 5.92 and 5.93, and **Glow clears it at 4.60 on an ink two steps off the design's.**
Glow's pair is taken on the composited glass rather than on the opaque token, because its panel
carries an alpha and a ratio read off the hex would be a claim about a surface nobody sees.

**The design's own pair misses, and the ink is the half that moved.** `Tervin.dc.html` line 15
writes `--panel: rgba(23,25,34,0.82)` and `--mut: #7C7E8C`, and those two on that page measure
4.4752 against the 4.50 the size requires. This document used to record that miss and argue it could
not be fixed without leaving the design, on the grounds that a brighter grey would be a third ink the
design does not have. That was wrong about the size of the fix: `#7E808E` is two steps per channel,
reads 4.5998, and is not a colour anybody can tell apart from `#7C7E8C` at any size drawn here.

Which half moves is the argument. The panel is a large field the reader is looking at, and its fill
is what made a card read as the page — the written specification's darker `rgba(18,19,26,0.72)`
cleared AA at 4.68 by not being the design, composited six values off the page where the mockup's is
eleven. The ink is a hairline of text whose entire job is this ratio. So the pixel stays the
design's and the ink goes where it does its work. `contrast.test.ts`'s `CHROME_FLOORS` carries
`mutedClearsAA` as data and asserts it in both directions, so a chrome that drops under reddens
there. Every palette's own foreground clears AAA on every
ground a chrome paints, both wells under each of the three, narrowest 12.20 on Graphite's ordinary
well, which is the lightest ground of them all. `contrast.test.ts` holds all of those. Eighteen
*palette* entries are below AA large and are named there rather than hidden behind a lowered
threshold; fifteen belong to the four palettes drawn for a light page, and each of those four says so
in the picker. Only `tervin-contrast` makes a contrast claim in words, and that claim is about the
sixteen slots alone: it leads the fifteen on its weakest slot under every chrome, at 5.98, 5.96 and
6.14.

**Every text colour is measured at the size it is drawn, and six of them do not reach AA.** No rung on
the type scale reaches WCAG's large-text allowance, since the top of it is the 22px surface title at
600 with the section at 17 under it: 24px is the allowance, 18.67px is the bold form of it and 600 is
not the weight the standard means by bold. So 4.5:1 is the bar at every size and `requiredRatio`
derives that rather than assuming it.
Thirty-two pairs fall under it, fourteen under Glow, nine under Graphite and nine under Paper, in
six groups by ink. `contrast.test.ts`'s `BELOW_AA` is the list and it asserts these counts against
itself. **This paragraph had drifted from it anyway and the drift is worth naming**: it read
"twenty-eight ... in five groups" over a thirty-one-entry list, and the well-accent bullet below read
nine where the list held twelve. The counts are asserted against the array in the test file and
nothing asserts them here, so the list is the authority and these are a reading of it:

- `--tervin-accent` as text at 3.93 to 4.48:1, **eight** pairs, five under Graphite and three under
  Glow. The chrome surfaces a link, `.tone-teal` or a focus ring lands on. Both accents are violet
  and both land in the marginal band; under Paper the same hue is darker and measures 6.52.
- `--tervin-well-accent` at 3.93 to 4.36:1, **twelve** pairs, four under each chrome. One finding
  rather than three: the well's interior is one pinned set for every chrome, so the accent inside
  the well produces the same four misses three times over. The fourth surface is the Block card.
- `--tervin-dim` at 3.55 to 3.83:1, **five** pairs, **Glow** only, drawn at the 10.5px floor by `kbd`,
  which is the last rule in the sheet that draws it there now that `.nav-badge` has gone with the
  dock. It is a third grey chosen to recede, and it recedes further than the rule allows.
  The flat chromes are no longer here: theirs sat under AA until they moved to `#80808B` and
  `#6E6E79`, and the two now measure 4.71 under Graphite and 4.59 under Paper on their worst
  surface, both of which `contrast.test.ts`'s `WORST` table asserts.
- `--tervin-amber` at 2.83 to 3.11:1, **five** pairs, **Paper** only, against 9.28 under Graphite.
  The reader that matters is `.tone-amber`, every amber sentence in the product; `.chip-waiting` was
  moved on to the amber block, which measures 6.69, and then left the sheet with the v3 cluster.
- `--tervin-accent-ink` on `--tervin-accent-fill-hover` at 3.88:1, **one** pair, **Glow** only. A
  primary button's own label on its hover fill. It clears AA on the resting fill, so the miss is a
  state rather than the control, and Graphite had the same miss and fixed it by taking its label
  white.
- `--tervin-muted` on `--tervin-panel` at 4.48:1, **one** pair, **Glow** only, and the newest. It
  arrived when `panel` took the mockup's `rgba(23,25,34,0.82)` in place of the written
  specification's darker `rgba(18,19,26,0.72)`. This is the **opaque** reading and it is
  bookkeeping: the same pair on the composited glass, which is what a reader actually receives, is
  4.60 and clears. It stays listed because the opaque token is what a reader of `ChromeTokens`
  sees, and a number that misses should be findable there.

They are **reported, not corrected**, which is this document's own rule about contrast applied to
the chrome, and because the values are the design's own, so re-picking them is the design
authority's call. The narrowest pair that *passes* is the 10.5px section label on `panel2`, at
4.75:1 under Glow, 5.40 under Paper and 6.03 under Graphite. None of the six has been looked at by
eye.

## Type

UI: **Geist** (fallback system-ui). Event tags and section labels: **Geist Mono**, which is bundled
for those two roles and no other. Key caps are not in it: a macOS cap is a modifier symbol plus a
letter, and the modifiers ⌘ ⌥ ⌃ ⇧ ↵ ⇥ ⌫ ⌦ ← → are absent from both bundled latin subsets, so a cap
that named a bundled face would draw its letter in one typeface and its modifiers in another. Caps
take the system mono face whole instead. All other machine text, the terminal included, renders in
the mono stack from Settings. That stack's default starts with **JetBrains Mono**, bundled since
spec 048, with Nerd Fonts behind it for the prompt glyphs it lacks. A stack somebody typed or picked
is theirs, and Tervin bundles nothing else in it.

The interface being redrawn under spec 048 is set in **Inter** (fallback system-ui), at a 14px base
and never under 12px. It is bundled beside the two above and read by nothing the old chrome draws:
its one reader is Tailwind's `--font-sans`, so a surface is in it from the phase that redraws it.

| Size | Weight | Use |
|---|---|---|
| 22px | 600 | Surface title: one per surface, and the largest text on the page |
| 17px | 600 | Section |
| 16px | 600, −0.01em | A dialog's heading, and the query line in a picker |
| 15px | 600 | Subsection |
| 14px | 400 | Body |
| 12.5px | 500 | Control labels, list titles |
| 12px | 400 | Secondary body |
| 11.5px | 400 | Metadata |
| 10.5px | uppercase, .08em, monospace | Section labels, chips, event tags, keyboard hints |

The control rung is 500, and two vocabularies read it at two weights while one replaces the
other. (No bold in this section: it is reserved for a typeface name, which is what lets
`design/fonts.test.ts` read the two families out of the prose.)
The Glow controls are the readers the row is written for: `.glow-button` and a segment's
option label, both at `--text-control` in 500, which is the design's own weight for a
control that is meant to be pressed rather than read. Not `.glow-chip`, which the design
sets a rung down at 11.5 for a filter and at 10.5 in mono for a tag. The legacy
`.btn` and `.ctl` are still on the same rung at 400 and stay there until they
are retired with the surfaces that draw them, which is phases 2b and 2c. Saying that here is
better than a table that describes half the product: the row names the weight the system is
moving to, and this sentence is what stops a reader concluding the other half is a defect.
Weight 500 of the interface face is bundled, so neither half falls back to a synthesised
one.

The scale is one set of rungs for the three chromes, with no per-chrome override anywhere: a
chrome is a material and a palette, not a different document, and a size that moved with it
would make a column measured under one chrome wrong under the other two. Four rungs moved
with the Glow scale and none was added or deleted: body 13 → 14, the surface title 23 → 22
at 600 rather than 500, the section 18 → 17, the subsection 14 → 15. The bottom four are the
values the design already named, which is why most of the chrome-side text did not move.

That leaves 15, 16 and 17 inside three pixels, which is the one uncomfortable stretch of
this scale. 16 is the rung the Glow scale does not have: its readers are a dialog's
heading, the command palette's query line and Universal Search's, and the design's table
steps 15 to 17 with nothing between, so there is no rung to move them to that the design
chose. It is written down as unsettled rather than left to look settled; the phase that
re-composes those surfaces is where it is answered.

Never below 10.5px anywhere, and 10.5px only for section labels, chips, event tags and keyboard
hints.

Terminal text is not on this scale and cannot be, and two sizes are in play. `--font-mono-size` is
14px, with `--font-mono-line-height` at 1.5, which is the Glow scale's pair: 14 is where chrome-side
machine text lands beside a 14px body rung rather than one pixel over it, and the leading opens as
the size comes down so that the line box does not. 1.4 of 15px and 1.5 of 14px are both 21px, so no
column measured against the old pair moved. That is chrome-side machine text, a Block's command, a
diff line, a path. The grid's own size is the appearance setting, which `⌘=` and `⌘-` move between 9
and 32, and every terminal profile may set its own.

The two are less separate than it sounds. `App.tsx` writes `appearance.fontSize` and
`appearance.lineHeight` onto the root as `--font-mono-size` and `--font-mono-line-height` on every
appearance change, so at runtime the token holds the grid's size and the stylesheet's value applies
only before that effect runs. The appearance default is 13 and 1.4, so the running product draws
chrome-side mono text at 13px and the 14px above is the stylesheet's number until that default moves
with it; the leading is now in the same position, since the token is 1.5 and the default is 1.4. So
no measurement in this document may be taken against the
terminal's face or size. Where a box holding mono text has to be sized at all it is a floor rather
than a width, because a floor cannot clip; [`COMPONENTS.md`](./COMPONENTS.md) names the three of
those and the em ceiling each is safe to.

Monospace for commands, output, paths, branches, ids, durations, costs, ports, event tags and
section labels. Add `font-variant-numeric: tabular-nums` to any number that updates in place. Note
which half of that rule the metadata rung is on: 11.5px is a size, and whether a piece of metadata
is machine text is a question about the string rather than about how big it is, so a timestamp takes
the mono face and the sentence under a control does not.

A role is a size and a weight and a tracking together, and a CSS custom property carries one value,
so a role lives as a rule in [`ui/src/design/base.css`](../ui/src/design/base.css) rather than at
its call sites: `.surface-title`, `.section-title`, `.title` for a dialog's heading, `.label` for
the section label, `.tag` for the event tag, and `.meta` for the metadata rung with its colour and
no face. Written at the call sites they drift, and had: of the six surface titles, four wrote the
weight and two took the user agent's `bolder`, which is 700 against the body's 400, and three dialog
headings wrote `fontSize: var(--text-subsection)` on a `<strong>`. Every dialog heading is now
`.title`;
[`ui/src/design/overlays.test.ts`](../ui/src/design/overlays.test.ts) fails on a bold element anywhere in
`ui/src` that carries a size of its own, and `ui/src/design/token-values.test.ts` reads each rule
back out of the stylesheet.

The 22px rung is drawn once per surface, by `.surface-title`, and it is not the 16px rung moved up:
that one stays where it is, for a dialog's heading and the query line in a picker. A card's heading
is read after the card has appeared and is already the largest thing inside it, while the surface
title's job is to say which surface you are on, so one rung serving both would set a
dialog's heading at the size of the surface behind it. It is 600, from the 500 it shipped
at: at 500 the largest text on the page was no heavier than the body under it, which reads as a
caption that happens to be big, and every other heading role is 600 with the size to separate them.

The 17px section rung had no chrome call site until the design pass reached Settings, where it fixed
an inversion rather than a gap: "macOS" and "Tervin" were drawn at 14 above forty `Field` labels at
16. Both alternatives were worse, since `.label` uppercases and "MACOS" is not an improvement, and
moving forty group names to 14 leaves a form whose headings and body text are one step apart. So the
heading went up, and the 14px alias it used to read, `--text-heading`, is deleted with it: a rung
nothing reads comes back with the wrong call site attached.

The scale is not only a matter of taste, because four columns are sized from it and clip nothing.
[`ui/src/design/columns.test.ts`](../ui/src/design/columns.test.ts) sums glyph advances out of the
shipped `woff2` and measures the Thread timeline's clock and event kind, the indent under them, and
the unified diff's line-number gutter. That is how a column set against `system-ui` before any face
was bundled turned out to be five pixels too narrow for `permission.requested`.

A section label is a name and not a sentence, and the type rung is what makes that a rule rather
than a taste. Uppercase in a monospaced face gives every character the advance of an `M`, and
`.label` adds .08em on top, so a label is about 7.1px per character. The ceiling is the narrowest
region the product draws one in: a list column at its 220px floor, less the panel padding, which is
194px or about twenty-seven characters. `.label` declares no `overflow` and no `flex`, so a longer
one takes the whole header and pushes the explanation out of the row; two shipped labels were
sentences at 271px and 228px, and both were fixed by naming the region in the label and putting the
qualification beside it. `columns.test.ts` measures every literal label in `ui/src` against that
ceiling.

Four things the Paper Chrome brief asks of the type layer are deliberately not built.

*The terminal font picker's four faces.* The brief cuts Settings → Appearance → Terminal font from eight
shortcuts to four, one of them Plex Mono. It still offers eight and offers Plex Mono nowhere,
because this is the *terminal* chain: the same brief requires a Nerd Font chain so powerlevel10k and
starship render their glyphs, and `fonts.css` says Plex Mono "is not the terminal's face and must
not become it" because it carries no Nerd Font glyphs. Cutting to the four would drop both Nerd
Fonts and head the list with the one face guaranteed to draw replacement boxes in a themed prompt.
One of the eight, JetBrains Mono, is bundled since spec 048; the other seven are not, and none is a
claim: they fill in a font-family the user is free to type over, and the picker is the only place in
the product where a face Tervin does not ship may be named.

*Weights.* The brief asks for 400, 500 and 600 of both faces. What ships is Sans at 400, 500, 600 and 700
and Mono at 400, one face per weight something in `ui/src` renders. 500 is the Glow library's
control-label weight, read by the rules of `glow.css` that draw one and by the keyboard reference's
own heading; it had two more readers and lost both, `.surface-title` when the Glow scale took it to
600 and `.wordmark` when the wordmark became an image, from which it came back as text at 600. No count of them is printed here, on
purpose: `ui/src/design/fonts.test.ts` derives the rendered set from the sources and the bundled
set from `fonts.css` and compares them in both directions, which is the only form of this claim that
cannot go stale. 700 is in no brief and is the user
agent's `bolder` on `<strong>`, which without a real face is drawn out of the 600 file.
`ui/src/design/fonts.test.ts` compares the bundled set against the rendered set in both directions.

*`font-display`.* The brief says `block`, arguing that chrome reflowing a beat after launch looks broken.
The files come off local disk, well inside `swap`'s 100ms block period, so the choice is really
about the failure case: `block` holds text invisible for up to three seconds if a face is ever
missing from the bundle, which is the blank window `ui/src/main.tsx`'s watchdog exists to catch.
`swap` ships, and the reasoning is written above the faces in `fonts.css`.

*The 10px event tag.* The brief asks for `--text-tag` to be deleted as below the floor. It is not 10px
any more: it is an alias of the 10.5px chip rung, its one inline reader is the nav badge in
`App.tsx`, and [`ui/src/design/type-floor.test.ts`](../ui/src/design/type-floor.test.ts) fails on
any rung or call site under the floor. Deleting the name would move a size that is already right.

Two rungs the brief names are also absent, and that is a judgement rather than a refusal: it puts
the project name at 13.5px and body text at 12.5px, where Tervin's body rung is 14 and its 12.5 is
the control rung. Adopting both would leave one size doing two jobs and nothing between a paragraph
and the button under it, and 13.5 would be a third rung inside a pixel and a half of two others.

## Geometry

Padding and gaps come from one scale: 2, 4, 6, 8, 10, 12, 13, 16, 20, 26. This was 4, 6, 8, 9, 11,
13, 16, 18, 22; the values moved and the `--sp-N` names did not, because `--sp-4` and `--sp-5` are
the padding of every input and every list row and renumbering them would have moved two hundred
declarations in a diff where nothing appeared to change. **13 is the one rung off Paper Chrome's own
list**, kept by name because it is the panel padding.

Controls are **20 / 28 / 32 / 36 / 44 / 56** px tall and there is no seventh: a state chip, a filter
chip, an inline button and a tab, a form control, the search pill and the primary action, and the
command bar, which spec 048 phase 2 removed, so the sixth rung no longer has a band of its own in the frame. One set shared by the three chromes, because the geometry is global: a control that
changed height with the chrome would make a screenshot under one of them stop describing the other
two. [`COMPONENTS.md`](./COMPONENTS.md) has the role for each rung and every component pinned to it.

This used to be two sets: four surface rungs beside two chrome heights, on the argument that a
control inside a surface is chosen for how it reads while a control inside a band is the band's
height less the air the band leaves. That was true of those bands, whose 52 and 54 no surface rung
could reach. The bar is 56 now and the band under the well is 28, which is a rung, so the split has nothing
left to hold and both families are on the one scale. What the split protected is unchanged and is
the whole of the sentence above: a system acquires a seventh button height the way it acquired a
fifth, one correct call site at a time.

Chrome: tab strip **36**, panel header **38**, status bar **28**, keyboard hint bar
**32**. There is no top bar. Its 56px band, which carried the 44px search pill and 32px chips, was
removed by spec 048 phase 2, and Search is a row at the sidebar's foot. The tab strip is a band
that is exactly a rung and reads it: the design draws a 36px tab filling a 36px strip with no
shoulder above or below, so the band has one control in it and that control is the band. It was 29,
which was never its own number — it was the pane header's, carried here while the two were the ends
of one shape — and it took the height the design draws the moment the pane header stopped being
drawn under every pane. The status bar is the band under
the Terminal well, on the `--h-28` rung, and it is the one band painted at all, `panel2`, see Colour
tokens. The hint bar is the last thing in the surface's own column when it is asked for, and 32 is
its own content: a 28px inline control with 2px above and below to keep it off the hairline at each
edge.

**The sidebar is a width rather than a height**, at **64** as a rail and **256** at full width, with nothing between.
Both are `SIDEBAR_W` in `App.tsx`, which `shell/Sidebar.tsx` draws from and the inspector's
arithmetic reads. It is the rail below **1000** of window width whatever was chosen, `RAIL_BELOW`,
and at any width where the person chose it. 1000 is the brief's own figure, and the reason under
it is the well: at 900, the narrowest window, the full sidebar would leave the well under eighty
columns at the default font. A sidebar that could be any width in between is one that has to
decide what to truncate, and the answer to that is always wrong for one label. There is no chevron:
the choice is a row in the palette, and the preference persists as `railExpanded`, which defaults
to the full width.

**Top to bottom the sidebar is six things.** The head, which is the window's drag region, the
mark and the word "Tervin". The waiting slot, which is present on every surface and says "Nothing
is waiting on you" as a quiet outlined row, or is a solid block in the attention colour with a
pause glyph, the count as a sentence and one row per agent. The four places, Terminal, Board,
Agents and Review, at 32px a row, and 44 by 36 as icons in the rail. The problem row, which is
absent until there is a problem: a daemon the window can no longer reach, log errors nobody has
seen, a remote session that ended. Search, which opens the palette and shows the chord bound to
it. And More, a menu holding History, Diagnostics and Settings, then the keyboard reference, the
three links that leave the window, the version and the git identity. **The attention colour,
`--attention`, is read by the waiting components and by nothing else**, which
`design/tailwind-usage.test.ts` holds over every file in `ui/src`: a colour that means "this is
waiting on you" and is also used for emphasis means nothing. The colour is never the statement
either; the glyph and the sentence are.

**The status rail that ran along the bottom of the window is gone, and the dock inside it with it.**
It was 42, which was exactly the dock's own height, and both are replaced: the navigation by the
sidebar alone, since the top bar's tab row was removed on 2026-11-14 and the top bar by spec 048
phase 2, and the facts by the 28px status bar under the well, where they sit under the pane they
describe rather than under a surface that may not be showing it.

**The sidebar draws four places and a menu of three, and the chrome is quiet by default.** The
brief for spec 048 asks for a window where the terminal is the main thing and everything else is
one step away, and this is that count: twelve surfaces became eight, of which Usage is not built
and is hidden until it is, so seven can be opened. The four are Terminal, Board, Agents and Review;
History, Diagnostics and Settings are in the More menu, and More carries the current-place mark
while it is closed over the place you are on. Quiet chrome, a switch under Settings → Appearance,
hides the token line and the daemon dot in the sidebar's foot, and the tool versions, model, cost,
disclosure level and machine load in the status bar. It hides readouts only: nothing waiting on
you, no fault, no live region and no control. A lost daemon is the problem row's and no setting
hides it. How any of this looks in the real window has not been observed; it was built against
the dom tests.

**The terminal grid starts at the well's own 16px inset, plus the Block card's 3px accent bar.** The
design draws a column of per-line received-at times down the leading edge of a Block's body, and
from 2026-09-19 the grid was inset by about 86px to hold it. The owner reversed that on 2026-11-14
after seeing it: beside a bare prompt the reserved column is empty and reads as a layout bug. The
time is drawn at a row's trailing end where the row has twelve blank columns for it, and nowhere
when it has not. This is the third departure from the design in this section, and like the other
two it has not been looked at in the real window since it was made.

One height is not chrome and is pinned here anyway, because everything around it is: the pane header
**29**, the line of metadata on the inside of the well's top edge. It is `--h-28` plus the hairline
it rules itself off with — every box in this product is `border-box`, so a 29px band with a 1px
bottom rule is a 28px line of text over a rule, and 28 is the rung the four marks on that same edge
already take. **It is drawn only when the pane tree holds more than one pane**, because what it
answers is which of these is pane 2; a zoomed pane keeps it, since a zoom hides the siblings without
removing them. This paragraph used to say the header was `--tabstrip-h` *and had to be*, the two
being the ends of one shape with the well's top edge between them. That held while every pane drew
one; with the band split-only, a single pane has no header for its tab to meet and a split's header
is a whole strip away from one, so the two numbers parted and each carries its own reason.
`ui/src/design/terminal-surfaces.test.ts` holds the two copies of the number equal, the token and
`PANE_HEAD_H` in `TerminalPane.tsx`, and holds the band's condition to the pane tree's own length.

Two more fixed dimensions belong to one surface rather than to the chrome: Review's changed-file
tree is
**236** wide beside the diff, and **172** tall when the surface has collapsed to one column and the same
list docks above it instead. Paper Chrome names both numbers without saying which axis either is
spent on, and the argument for the reading taken is at `--review-tree-w` in `base.css`.

The surface area beside the sidebar is inset **14** and separates the zones inside it by
the same **14**, so the gutter beside the terminal reads like the gutter around it. 14 is a rung on
the scale above and is deliberately not one of the `--sp-N` names: it is chrome geometry, and it is
what the collapse thresholds are measured from.

Radius: 6 (chips, inner cards) / 8 (buttons, inputs) / 10 (cards, Block cards) / 12 (panels, a command
quoted inside chrome, and the section rail's selected pill) / 16 (overlays and modals). **12 and 16 are one decision, not a band**: an overlay is a card over the
app, a panel is part of it, and they cannot share a corner. Only a state dot is round.

Five of those are the chrome's: `applyChrome` writes `--tervin-radius-panel` and its four
neighbours under every chrome at one set of values, and `base.css` names them by role on top, so a
rule asks for `--radius-button` and never asks which chrome it is in. It replaced four size names,
large / medium / small / control, which is the shape a scale takes when nobody can say what a rung
is for. `--radius-system` went with them: 12 was Apple's corner on a native notification,
deliberately outside Tervin's scale, and nothing had read it for four specs: an unread name is a
decision with no consequence, and if a native notification is ever drawn from this stylesheet the
corner comes back with its call site.

**The well has no corner and no resting border**, and two names left the scale for that one
sentence. `--radius-frame` was the first, at 14, for the rounded accented rectangle the terminal was
drawn inside; the v3 shell has no such frame. `--radius-well` was the second. It kept a name of its
own on the argument that overlays would move and the well must not travel with them, and the
argument was paid twice — the pane held 10 while overlays went 10 → 12 → 16 underneath it. What
ended it was a photograph rather than a token. `Tervin.dc.html:199` draws the well as the
`<section>` that *is* the centre column: `background: var(--well)`, no border, no radius, the tab
band ruled off the top of it and nothing else around it — and the product was drawing a radius-10
bordered panel floating in that column with about 50px of page showing on either side. A corner with
nothing left to round is a rung somebody will reach for by accident.

What bounds the well now is the rule each neighbour already carries: `.terminal-band`'s
`border-bottom` above it, the Threads column's `border-right` and the dock's `border-left` beside it,
the composer's `border-top` below. Each edge drawn once, by the chrome side of it, which is what the
design does. `--tervin-well-line` did not leave with the border — it is the well's boundary with the
chrome wherever one is drawn, and four readers still draw one: `.command-echo`, `.ansi-swatch`,
and the palette editors in `ThemeEditor.tsx` and Settings' appearance page. The two
marks that *were* borders on this box are inset rings now, for the reason the pane bell's already was: a
border changes the box xterm measures its grid from, so a mark that came and went would reflow the
terminal and tell the shell it had been resized.

**Every dialog reads one of two cards and none of them restates it.** `.overlay-surface` is the recipe
thirteen dialogs each used to write for themselves; `.glow-modal` is the Glow library's, and the two
stand side by side for as long as the transition lasts, because a vocabulary that replaces another
cannot be finished by deleting anything until the last reader of the old one has moved. Either way
the call site keeps its width and its height and nothing else. The one permitted deviation is the
approval sheet, which moves its `borderColor` to the risk level.
`ui/src/design/overlays.test.ts` fails on a dialog wearing neither, naming its file and its line, and
it requires both names to still have a reader so that neither is permission nothing exercises.

Borders are 1px hairlines and they are named by role, never by value: `--tervin-hairline` inside a
list or a panel, `--tervin-line` between regions and on overlays and inputs. Cards, thick borders
and big rounded containers are forbidden: separate with a hairline and space. No hex is quoted in
this position, because a hex here is either a value some chrome writes, in which case the table
above owns it, or a number nobody can check.

**Elevation is three rungs and thirteen rules read them.** `base.css` raises exactly one thing:
`--shadow-overlay` on `.overlay-surface`, which is each chrome's `--tervin-elevation-3`. The other
twelve are the Glow library's, in `ui/src/design/glow/glow.css`, and they are what the two lower
rungs were written for: a card rests at rung 1 and lifts to rung 2 under the pointer, the Board's
stat chip rests at rung 1 beside it, a panel takes
whichever of the three `.is-elevated-N` asks for, and the modal, the toast, the kebab and the
select's list are all at rung 3 because all four have left the page. There is no fourth rung for
*over an overlay*, and there should not be: elevation says a surface has left the page, and a scale
ranking three things that have all left it would be measuring stacking order rather than material.
`geometry.test.ts` enumerates all thirteen with the rung each raises to, because which surfaces are
raised and to what is the question a reviewer has and a count is not. The flat chromes state
`0 24px 60px rgba(4,4,6,0.28)`, where `rgb(4,4,6)` sits below the alt-screen well and is the same ink
their scrim is drawn from, so an overlay's wash and its edge are one material at two alphas; Glow
states a deeper one, because a card has to lift off a near-black glass page. The table above carries
all three.

**One scrim exists, in one rule:** `--tervin-scrim`, in `.overlay-scrim`, and every dialog uses it.
A scrim mixed from `--bg` is mixed from the page, which under a light chrome brightens the app
instead of pushing it back, so this is a near-black each chrome *states* rather than one derived
from anything it paints, and `ui/src/design/geometry.test.ts` holds every chrome's to being no
lighter than any surface that chrome draws.

## Components

**Every component and its pinned geometry lives in [`docs/COMPONENTS.md`](./COMPONENTS.md).** Button
rungs, chips, the row geometries, the permission card, the fact list, the command echo, the
changed-file link, the chrome swatch, the nav badge and the tab label, with the reasoning for each
number and the two behavioural rules that are part of the components rather than decoration. The
redesign's own six, the surface header, the filter chip, the data table, the run row, the notice
strip and the two rungs inside an empty state, are that document's **The surface vocabulary**
section. Spec 048 phase 7 retired `ui/src/surfaces/specs/Surface.tsx`, which drew five of them:
the Specs view is drawn from the stock components now, and the rules about behaviour that file
carried are held by the Specs view's own tests.

Two rules from that document are repeated here because they are the ones violated from outside a
component:

- **A state reads as a word**, `waiting`, `running`, `done`, `failed`, `paused`, with colour reinforcing
  it. An icon never replaces a state word in a dense row.
- **A secret value is never rendered.** A permission card shows `$DATABASE_URL`, the variable, and never
  its contents.


### What a command card does not carry (spec 049)

A finished command's card is drawn from the cells the grid held, through `IBufferCell`, so it
carries colour, bold, faint, italic, underline, strikethrough and inverse, and nothing else:
not an OSC 8 hyperlink's target where the visible text is not the URL (no public cell API
exposes one), not images, not blink, not an underline's own colour or style, and not exact
wide-glyph alignment, which the card's font and CSS wrapping decide. Links in a card are the
ones `findLinks` finds in its text, as on the grid.

## Layout

**The window is one row, and it has two regions.** The sidebar on the left and the surface's
own column beside it. That is the whole frame, and there is no band across the top of it: the
56px command bar was removed by spec 048 phase 2. The sidebar is `flex: none` at one of the two
widths Geometry publishes, both read from `SIDEBAR_W`, so a copy of 64 and 256 in the frame
would be the one that stops agreeing. The column beside it is the only region that grows, and
it holds the surface and, when it is asked for, the keyboard hint bar under it. Nothing sits
between the surface and the bottom of the window, which is the defect the notice rail used to
be: a full-bleed band there takes its space from the terminal every time somebody has to be
told something. `ui/src/shell/Shell.tsx` is the whole arrangement, and
`is_two_widths_from_one_constant_and_the_window_decides_below_the_breakpoint` in
`ui/src/shell/shell.dom.test.tsx` reads the sidebar's width back off the rendered element.

**Two things are drawn out of that row and neither is a region of it**: the toast host,
fixed at the bottom centre over the well, and the overlays, drawn after the shell. Both
are out of flow, so neither takes a track and neither can push the surface up.

**The status bar is under the Terminal well and nowhere else.** It is a row inside that
surface's own column rather than a band across the window, so a fact about a pane is drawn
under the pane it is about rather than under whatever surface happens to be up. The other
surfaces have no such band, and the `contentinfo` landmark is drawn only where the
band is. This is a smaller claim than the rail it replaced made, and it is the true one:
the rail said `zsh · proj` from every surface, including the ones with no pane on them.

**The sidebar collapses and nothing else does.** 256 to 64 and back, on the person's choice,
persisted as `railExpanded`, and on one window width: below 1000 it is the rail whatever was
chosen. There is nothing between the two widths. That is the product's whole collapse
mechanism, and `RAIL_BELOW` is the one breakpoint `ui/src` reads.

The v3 design stated three breakpoints and Tervin builds one of the behaviours behind them,
which is worth writing down rather than implying. They were drawn for a window whose minimum
was 1280, and the minimum is 900 since spec 048 phase 2, so there is a range under Compact
that the table has no row for; what happens there is the rail above and the inspector's
computed force-close below.

| Breakpoint | Width | What the design asks for | What this tree does |
|---|---|---|---|
| Compact | 1280 to 1439 | the right dock behind a toggle; Board columns 300 | the inspector force-closes on the computed width below, which is a measurement rather than a breakpoint; the Board's columns flex between a 340px basis and a 300px floor, which lands on both figures without either width being read; the right dock is phase 5 and the Board says so on its own face |
| Standard | 1440 to 1919 | the full three-column Terminal; Board columns 340 | the arrangement the window opens at, and the width `columns.test.ts` measures the 480 pill against; the Board's columns sit at their 340px basis here |
| Wide | 1920 and up | content capped at 1800 and centred | nothing branches on it |

Nothing in `ui/src` reads any of the three, and that is still true of the Board: phase 3
built it with a flexible column rather than a breakpoint, so the two figures above are a
basis and a floor on one layout instead of two layouts to keep in step. The 1920 cap has
not arrived. The one width the tree does hold to is the minimum, which is not a
breakpoint but a floor, and it is read out of `crates/tervin-app/tauri.conf.json` rather than
restated: `design-doc.test.ts` holds the figure this document prints against it.
`columns.test.ts` reads it too, and what it measures against it is the top bar's stylesheet
rules, which are still in `glow.css` with nothing drawing them.

- Agent UI never exceeds ~30% of the window by default. **This governs the terminal-first arrangement**,
  where the agent chrome is the inspector beside the well and a chip in the Terminal's tab band. It caps how much of a
  terminal the agents may take and not how much of a surface: the Agents surface and its Mission Control
  mode are agent UI end to end and use the full window, the way Review and History do.
- **Collapse, never squeeze.** Hide the column and give it a button to come back with; never shrink
  buttons until labels wrap or clip. **There is no overflow menu in Tervin**, and no `⋯` appears
  anywhere in `ui/src`: the two mechanisms the product has are the hide-and-restore above and,
  for the status bar, eliding text. Exactly two things hide and come back, and neither is a
  surface losing a column at a width: the context inspector, on the computed force-close below,
  and the sidebar's labels, below 1000px or on the person's choice. More at the sidebar's foot
  is a menu of three places and the build's own rows, drawn with the three-dot glyph Lucide
  calls `Ellipsis`; it holds nothing that overflowed from anywhere.
- Every flex child holding text: `min-width:0` plus
  `overflow:hidden; text-overflow:ellipsis; white-space:nowrap`. **`min-width` alone does nothing on a
  `.btn`**, which is `flex: 0 0 auto` so a label never wraps inside a fixed height: a control that is
  meant to give way has to say `flex: 0 1 auto` as well.
- **The status bar may not wrap.** `flex-wrap: wrap` is available to a bar inside a panel and is refused
  for the band under the well: it has a fixed height, so a second line would be drawn over the
  surface above it, and a bar that changed height as its contents changed would push the terminal
  around while somebody was reading it. It gives way by eliding text and by nothing else, and every
  field in it is `.truncate`. Its directory slot follows the focused pane's directory and falls back
  to the project root only when the pane has none, and it names the branch when it is ahead or
  behind, when an operation is in progress, or when the focused pane has walked out of the project.
  **This bullet was about two bars and most of it was about the other one.** The top bar gave way in
  a decided order, the palette pill from 480 down to its min-content and then the right-hand
  cluster's labels, identity before runtime before branch, on a three-track grid. Spec 048 phase 2
  removed the bar, so none of that order is drawn. The identity is in the More menu, and the agent
  chip and the git chip are interim controls in the Terminal's tab band. The `.glow-topbar` rules
  and the measurements `columns.test.ts` and `tests/e2e/shell-width.e2e.ts` make of them describe a
  band nothing mounts.
  **The surface's column is `min-width: 0`, so no surface can widen the shell.** A flex item's
  automatic minimum is its min-content, and a surface holding one long unbroken row would otherwise
  push the shell past the window, invisible behind `overflow: hidden` and reachable by a
  programmatic scroll. A surface that overflows now overflows inside its own box.
- Panes, drawers and bottom panels are user-resizable by dragging their divider, and those sizes persist.
- **Nothing is fixed-position over terminal output, and the toast host is the one exception.** A notice
  is an interruption rather than a zone, and it used to be drawn as one: a full-bleed rail between the
  surface and the footer, taking its space from the only region that grows. That is what a rail costs,
  and it is paid by the terminal every time somebody has to be told something. The stack floats at the
  bottom centre instead, over the well, `pointer-events: none` with each toast `auto` so the gaps
  between them do not swallow a click aimed at what is underneath. It is above the scrim, because a
  toast reports something that has already happened, including something a dialog started.
- **The alternate screen says that Block capture has stopped, in words, in two places.** `vim`, `less` and
  `top` paint the whole grid and write no prompt marks, so no Block forms while one of them is up. A
  capture that stops without saying so is the shape the honesty rule refuses, so the pane draws an accent bar reading *"Recording is paused, this
  program owns the grid"* with a mono row under it, and the tab strip's right-hand end carries the
  standing note: `recording every line`, `not forming runs`, or `… owns the grid, not recording`. Neither
  names a key to leave by and neither names the program, because `\x1b[?1049h` carries no name, the
  command the shell's hook reported starting is a different fact since a program can start another one,
  and `:q`, `q` and `Ctrl-C` leave three different ones. A prototype fills those in; a product says what it
  observed.
- **A two-column surface has two columns at every width the window permits.** It collapsed to one
  below **860px** and returned via a button, on the argument that two columns at 700px are two
  unusable ones; that argument is unchanged and the threshold is gone, because the minimum window
  is **900 by 760** and nothing can reach 860. The minimum was 1280 by 760 until spec 048 phase 2,
  and what a two-column surface looks like in the 900 to 1279 that opened has not been observed. `NARROW` in `App.tsx` went with the branch it
  chose, and the three breakpoints in the table above hide nothing, which is what let it go.
- **The context inspector force-closes below the width at which the well would hold fewer than 80 columns,
  and that width is computed rather than chosen.** 330 of inspector, 14 of surface padding each side and
  14 of gap, the pane's own 8 each side, two 1px well borders and xterm's 14px scrollbar gutter; plus the
  sidebar, 256 at its full width and 64 as the rail, which is always drawn; plus the
  file explorer and a vertical tab strip when either is on, because all three stand between the window edge and
  the well; against a cell measured at 8.0361px at the default `fontSize: 13` and scaled from there. At
  the defaults, with the sidebar at its full width, that is **1303px**, and **1111px** with the sidebar as the rail;
  with the explorer open it is around 1629, and at `fontSize: 20` around 1650. It was 1047 while the
  arithmetic left the rail out, so the inspector now closes in a window it used to stay open in,
  and the default 1440 window is above the threshold by 137px. A force-close is the *layout's* answer and is
  held apart from the user's, so widening the window reopens what was asked for; and while it is in force
  `⌘B` says why rather than toggling a column that cannot be drawn.
- **Every field in the status bar is derived on render, and a field with nothing behind it draws
  nothing.** The bar is the 28px band on the `--h-28` rung under the Terminal well, under the centre
  column only, and it carries the facts about the pane in front of you and the session driving it. No
  task progress until something counts steps, no latency because SSH exposes none, no cost for a runtime
  that has reported none, no isolation tier for a Thread whose runtime reports working outside the
  worktree Tervin cut it. An empty slot is the honest rendering of an empty fact; a zero is a claim. The
  route from a pane to the Thread driving it is the thread-state field itself: the word is the link
  where there is somewhere to go, and text where there is not.
- **Output that arrives while you are scrolled up is announced in the pane, not in a shell band.** The count
  and its jump-to-bottom button belong beside the output they are about, and the counter is coalesced into
  an animation frame so a fast-scrolling command costs one render rather than one per line.

## Interaction

Keyboard first:

| Key | Action |
|---|---|
| `⌘K` | Command palette |
| `⌘B` | Context inspector |
| `⇧⌘E` | Toggle file explorer |
| `⇧⌘P` | Agent profile |
| `⌘D` | Split right |
| `⌘.` | Interrupt the current turn |

`⌘.` interrupts the turn the active Thread is taking; the Thread is still there afterwards with its
history intact, and the row says so because a word that promises more than the key does is the same
defect as a key that does nothing.

`⌘K` is the palette everywhere, a pane included. It was also `terminal.clear` inside a pane until
spec 048 phase 2, the one chord in the product bound in two contexts, and the pane won it because
a scoped binding shadows a global one, so the chord the search control printed did nothing where
most of a session is spent. `terminal.clear` is `⇧⌘K` now, and Search in the sidebar draws the
cap of whatever chord `palette.open` is bound to. `⌘P`
opens it too, under `palette.open.previous`, so a hand that learned the previous chord still works.
That is a second row rather than a second chord on the same row, because a binding is rebound by
its id and one row holding two chords would move both and put back one.

**The four places have four chords, and the three under More have an action and no chord.** ⌘1 to
⌘4 are Terminal, Board, Agents and Review, in the sidebar's own order. History, Diagnostics and
Settings are gone to deliberately, so `surface.history`, `surface.diagnostics` and
`surface.settings` each exist with an empty default, which `mergeBindings` leaves out of the
keymap until somebody binds one in Settings. Usage is hidden until it is built and has no action
at all.

| Key | Action |
|---|---|
| `⌘1` | Terminal surface |
| `⌘2` | Board surface |
| `⌘3` | Agents surface |
| `⌘4` | Review surface |
| `⌘,` | Settings |
| `⇧⌘K` | Clear terminal |

`⌘,` is the platform's chord for a preferences window, under `settings.open`, and it is the one
default chord that reaches a place in the More menu.

**Eight chords left this table with spec 048 phase 2, with the surfaces they opened.** ⌘5 to ⌘0,
⇧⌘8 and ⇧⌘9 were Settings, Overview, Runs, Insights, Review, the Ledger, History and Debug. None is
bound now, so each reaches the program in the pane. ⌘4 was Specs and is Review's. Six actions went with them, `surface.overview`,
`surface.specs`, `surface.runs`, `surface.insights`, `surface.ledger` and `surface.debug`. A stored
override for `surface.debug` is carried to `surface.diagnostics` by `RENAMED_ACTIONS`; an override
for one of the other five stays an orphan, where Settings lists it. Reset font size was on ⌘0
before the Ledger took it and stays where it moved to, `⇧⌘0`, and the pair a hand actually reaches
for, `⌘=` and `⌘-`, did not move.

**Two rows left this table with spec 20.15, because nothing dispatched them:** `⇧⌘A` for Approve and
`⇧⇥` for Cycle agent mode, both `where: "none"` in `ACTION_STATUS`. A pending request is answered
where it is shown, because answering it is several decisions rather than one, and there is no agent
mode to cycle, since a Thread runs under an agent profile. A shortcut table in the authoritative
design document is the first place an implementer looks for what the product can do, which is where
fake feature parity does the most damage.

Every action is in the palette, including those two, and a palette row for an undispatchable action
**says the reason rather than closing in silence**. Mouse support is additive.

**Focus is `outline: 2px solid` the accent at `outline-offset: 2px`, and it is not suppressed.** One
geometry everywhere; only the colour changes, to `--well-accent` on a bar inside the well, because
the chrome's accent is a dark violet on a near-black slab under Paper. Two Glow controls depart and
each says why at its own rule: a card rings at the accent mixed to 40%, because a full-strength ring
around a surface that large reads as a fill; and a segment's ring goes to `outline-offset: -2px`,
because the group clips it and half a ring is worse than a tight one. Both keep the width and the
2px is the only thing either changes. [`COMPONENTS.md`](./COMPONENTS.md) carries them control by
control.

There are exactly two exemptions and both are stated in `base.css` where they are written. **xterm's
text area**, because the terminal draws its own cursor and a ring around the element that cursor
stands for is noise; **`[tabindex="-1"]`**, the scrims and panels that hold the keyboard so Escape
and the arrows have a home: they are in no tab order and are not what a press acts on, and on a
full-bleed scrim a ring is an accent line around the whole window. That exemption is keyed on the
attribute deliberately, because a control that becomes keyboard-reachable is written `tabindex="0"`
and leaves the exemption on the same edit.

The hairline marking the **focused pane** is not this and did not move with it: it stays 1px at
`outline-offset: -1`, on the well's own border pixel, because it says which pane the keys are going
to rather than which control a press acts on.

**A disabled control is 45% opacity, and it still explains itself.** Opacity rather than a dimmed
label and border, which left a filled primary button looking enabled with muddy text in it. The Glow
library departs from the number in four places and one of them departs from the mechanism: a card and
a disabled segmented group go to 0.5, a ghost button, a toggle and a kebab row to 0.4, a select row
holds the 0.45, and a disabled *primary* button stays at opacity 1 with its gradient replaced by a
grey fill, because a gradient at 40% is still a gradient and the loudest control in the view would
go on looking like the thing to press. [`COMPONENTS.md`](./COMPONENTS.md) has each with its argument.
What none of them departs from is the second half of the sentence: every one renders its reason as a
word beside itself. Paper Chrome also asks for `pointer-events: none` and Tervin does not do it:
every disabled control here
is natively `disabled`, so the browser already refuses the click and every hover rule is already
written `:not(:disabled)`, and turning pointer events off would buy none of that and would cost
`cursor: not-allowed` and the `title` two controls carry their reason in. See `docs/INDICATION.md`
§5, which records that a tooltip on a disabled element may never open and that nobody has yet
checked in the shipped webview.

Motion is a table rather than a sentence, and these nine rows are the whole of it:

| Interaction | Duration | Curve | Notes |
|---|---|---|---|
| Modal enter / exit | 180ms / 140ms | ease-out / ease-in | scale 0.96 to 1, opacity |
| Card pill change | 240ms | ease-in-out | crossfade; the glow fades in over a further 300ms |
| Graph node appear | 320ms | spring, damping 0.7 | overshoot to 1.05 |
| Active edge flow | 1.2s loop | linear | dash-offset, 8px dash, 6px gap |
| Sparkline point | 200ms | ease-out | slides in from the right |
| Toast | 240ms in / 200ms out | ease-out / ease-in | slide up and fade; dwell derived, floor 5s |
| Tab underline | 200ms | ease-in-out | slides between tabs |
| Rail active border | 200ms | ease-in-out | slides between items |
| Running block accent | 1.2s loop | ease-in-out | opacity pulse, stops on exit |

**No motion exceeds 400ms.** A hover is still 120ms, `--motion-fast`, and it is still what every
transition in `base.css` reads: short enough to be felt rather than watched. The three rows above
200ms are the three the design asks to be watched, a pill changing, a toast arriving and a graph
node appearing, and 320 is the longest of them. This replaces Paper Chrome's 180ms bound, which was
written when nothing in the product moved at all.

**Movement is by transform only.** No box-model property may be animated, because animating one
relays out the page for the length of the animation and drags text somebody is reading with it,
which is the one thing a terminal must never do. That is why the inspector appears rather than
sliding, and why a pane drag follows the pointer with no easing: both are columns beside the
terminal. A transform is composited and moves nothing else on the page, so the design expresses
every row above that travels as one.

**No loop is faster than 1s or slower than 2s, and a loop runs only on something live.** Live means
the element carries `.is-running`, `.is-waiting`, `.is-selected`, `[data-live]`, `:focus-visible` or
an ARIA state attribute, which is the same list the gradient and the glow are held to. Two rows above
loop, and the stylesheet declares a third that is not a row of this table: `glow-pulse`, 1.6s, the
opacity pulse a live status dot makes. An idle element loops at nothing, which is the narrower form
of Paper Chrome's outright ban, and it is the one a test can hold: a census of `@keyframes` could say
a loop exists and never say whether the element carrying it was doing anything.

**Under `prefers-reduced-motion` every loop becomes its static state and every enter is a fade.**
`base.css` sets `animation: none` on every live-state selector inside the reduce block, which stops
every loop that can legally exist, and declares one `fade-in` that an enter is replaced by; the
enters themselves arrive with the components that make them. **Each state is written twice, as `S`
and as `S *`**, because the loop is as often on a child of the element carrying the state as on the
element itself: the status pill's `data-live` is on the pill and the pulse is on the dot inside it,
so a bare `[data-live]` stopped the pill and left the dot running. The pair is the element and every
descendant of it, which is the whole of what a state selector can be the subject of. The blanket rule
above it collapses every remaining transition and animation to 0.01ms with `!important`, which is
what reaches an inline style.

**What of this table the code carries today, and what it does not.** Seven of the durations are
`--motion-*` tokens in `base.css` and the three loop keyframes are declared there; the components
that read them are `ui/src/design/glow/`, and all seven have readers now, which is what emptied
`design/tokens.test.ts`'s defined-but-unread list. The edge's 8px dash and 6px gap are checked
through the offset `edge-flow` steps by, which is two whole periods of the two of them, and the
pattern itself now reaches a painted edge: `.glow-graph-edge[data-live]` sets `stroke-dasharray: 8 6`
on the rule that starts the keyframe. **One loop period is checked only as a band, and one is checked
by nothing.** `edge-flow` is started at 1.2s by that rule and is asserted to fall between 1s and 2s
and against nothing narrower, because a period is written at the rule that starts an animation rather
than as a token; `accent-pulse`, the running Block's accent bar, is declared and started by no rule
at all until phase 2c, so its 1.2s is a figure this table publishes and nothing holds. The third
loop, the pill dot's `glow-pulse`, runs at 1.6s and is in the band. The curves, the 0.96 and 1.05
scales, the 0.7 damping and the 300ms glow fade are specified here and held by nothing at all; each
becomes checkable with the component that draws it.

**The toast's dwell is the one row where the product refuses the design's number, and it is refused
in both directions.** The design asks for a flat 4s. `ui/src/lib/dwell.ts` derives the time from the
sentence at 200 words per minute and puts a 5s floor under it, which `lib/toasts.ts` and the notice
rail both read, so the two surfaces that raise a sentence nobody asked for take it away on one rule.
One number cannot be right for both ends of what those surfaces carry: 4s is generous for "Copied."
and short for a two-line account of why a path was refused. The floor is 5 rather than 4 because that
is what the rail has always used, and moving it would change every notice in the product to make one
new surface match a figure in a mockup. Hovering restarts the clock and the clock does not run while
the document is hidden, both of which belong to the caller rather than to the rule.

**One duration is not on the table, and it is the switch between the two wells.** A pane going to the
alt-screen well and back takes `background-color 160ms linear`, which is the redesign's own figure
for that one moment. It costs one thing worth stating, because it contradicts "a theme switch is
instant" below: `--tervin-well` also moves when the *chrome* changes, so the well fades while
everything around it snaps, across five levels of near-black. What it does not time is xterm's own
grid, which is a canvas and has no transition, so `TerminalPane` hands xterm the new well on the
same buffer-change event that sets the attribute.

An overlay's scrim fades 0 to 0.42 over 120ms and the card it covers does not fade with it: every
dialog is a child of the scrim, so fading opacity there would hold the card's own text at partial
contrast while somebody is reading it, and the wash animates its colour instead. A theme switch is
instant, because a crossfade of eighteen custom properties is eighteen simultaneous repaints and it
reads as a fault rather than as a transition.

**The seam beside a running run does not move, and the redesign asks that it should.** The brief
specifies a striped gradient scrolling on a `0.8s linear infinite` loop. It is refused twice over
now: 0.8s is below the one-second floor, and `.run-seam-running` is a class of its own rather than
one of the live-state selectors a loop may sit under. The state is carried the way every state here
is, the word `running` on the row with the seam in the accent while that is true. What the loop rule
allows instead is the row above it, the accent bar of a Block whose command has not exited.

`ui/src/design/motion.test.ts` enforces all of this over the stylesheet and the call sites;
`components/accessibility.dom.test.tsx` owns the reduced-motion half.

Show real capability per agent runtime: absent or explicitly disabled controls, never fake parity.
**"Unknown" is a valid state**: show it in muted grey instead of guessing.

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

Never: magical, revolutionary, supercharge, all-in-one, unlock, seamless, AI-powered. Never imply
certainty an agent does not have: show plan, command, files, diff, test result, evidence.

**A surface line is one sentence. A settings row's clause is one clause.** Both budgets are the measure
the element is already drawn in rather than a number somebody liked: `.surface-line` caps at
**76ch**, and a line may run to two of them — **152 characters**; a settings row caps its clause at
**68ch**, and it may run to three — **204 characters**. The bound exists because the growth is
invisible one sentence at a time: nobody adds a paragraph to a settings panel, they add a second
clause to a row that already had one, and thirty of those is a document. Three under a row rather
than two because the number is a height in disguise: at `--text-meta` and the body's 1.45 a third
line already puts the label-and-clause block near three times the height of the control it
introduces. `ui/src/design/prose.test.ts` reads both budgets off the components and
`design-doc.test.ts` reads them back out of this page, so neither can drift from what shipped.

**Neither is a blanket cap, and a blanket cap would make the honesty rule fail
the build.** The approval sheet's four facts and its footer, a refusal's reason, the Plan surface's
refusal record, the Ledger's tamper-evident caveat, an empty state's two halves, and every sentence
that says what a control will write are longer than a clause because what they carry cannot be
shortened without dropping a fact, and a product that cut one of them to fit a number would be
claiming a capability by omission. Each is exempt **by name, with its reason and one of four
categories beside it**, refusal, safety, caveat or provenance, and the passages that may not be
shortened are asserted the other way round: they have to still be there.

**An empty state is two statements: what is absent, and what to do about it.** The model is the palette's own: *"No matches. ⌘⏎ runs it in the focused pane."* The route is a
chord where the action has one that works from where the sentence is drawn, otherwise the name of a
control on screen beside it, otherwise the path of the file that fills the list. Never a key that
nothing dispatches, never a control that is not there, and never two routes on one screen for one
action. `docs/COMPONENTS.md`'s **Empty state** entry has the geometry and the three routes;
`ui/src/components/empty.dom.test.tsx` enumerates every site in the product and fails on an
unrecorded one. The absence is drawn at 16px in the page's own ink and the way out under it at
12.5px muted, never an icon and never an illustration, because a picture of an empty box says what
the box says. They are two class names and deliberately not a component, because that test finds
every empty state by reading the literal `<div className="empty">` out of the sources.

In Guided mode add exactly one plain-English sentence under a command: no jargon, no second
sentence.

**One surface implements that rule and no other surface reads the level.** It is the Block row, and the
sentence comes from `rules-engine`'s `explain`, which returns the classifier's own `reason` for the
most dangerous thing it found, or a clause from a small table of programs Tervin already models, or
nothing at all. *Nothing at all is the common case*, and it is the rule holding rather than the mode
failing: a level that always had something to say would have to start guessing, and a line under
every command is furniture. A sentence that could not be read is drawn exactly like a command that
has none, so a Block that is waiting and a Block that will never have one look identical rather than
flickering a placeholder.

Standard draws the line nowhere. Expert removes explanatory text and confirmations that are not
safety-bearing, and **removes no safety confirmation**, because a level that quietly disabled a
check is `bypassPermissions` under another name, which this product refuses; the picker says what
Expert leaves alone in the same breath as what it takes away. There is no fourth level.

**Expert removes nothing today**, and that is stated on screen rather than left to be discovered: no
surface has less to say at Expert than at Standard. The rule above is what a surface has to satisfy
when it starts reading the level, not a description of a build that already does. The level is named
in the status bar and set in Settings → Appearance, from one vocabulary
(`ui/src/lib/disclosure.ts`) so the two cannot come to describe a level differently. First run no
longer sets it, because a preference with a safe default is not a setup step. Say what a level does
*today*, never only what it means: that sentence names the one surface, and it is narrowed in the
change that widens it.

## Instant rejects

Emoji · Chat bubbles · Icons in coloured circles as decoration (a stat chip badge is tinted, and
glows only while its count is live) · Ambient gradient or glow on anything idle · Looping animation
on anything not live · Colour as the only statement of a state · Fake feature parity · Silent
disabled controls · Body text below 12px · A progress bar whose denominator is not the criteria you
wrote · Gradient on text (the one accent-as-text exception is cyan on file paths)

**The first three entries used to be *Gradients*, *Glassmorphism* and *Glowing orbs*, flat**, and
the v3 design replaced the ban with a rule about where those things may appear: gradient and glow
encode state and focus only. That is a narrower list rather than a looser one, and it is the one a
test can hold. "No gradients" was enforced by a census of `linear-gradient` in the source, which
could say a value exists and could never say whether the element carrying it was running; *ambient
gradient or glow on anything idle* is checked over the stylesheets by selector, which is the thing
the rule was always about.

**Body text below 12px** is the one of those that reads as a contradiction and is not, and the Type section
settles it: *body* text is the 14px rung and the 12px secondary rung under it, and it may not go
lower. 11.5px metadata, 10.5px section labels, chips, event tags and key caps are not body text and
are not governed by this line; 10.5px is the floor for anything at all. Two rules, one about a role
and one about the scale, and `ui/src/design/type-floor.test.ts` enforces the second over every rung
and every call site.

**Colour as decoration** has a second edge that is easy to miss and is the whole of what the rule
protects: a colour is not a *decoration* when it is the only statement of a state, and to a screen
reader it is silence. The `.dot` beside a state word is a bare `<span>`, absent from the
accessibility tree, so where a row had no word the dot was doing the work alone; eight of those were
found and named, and the sweep is in [`ACCESSIBILITY.md`](./ACCESSIBILITY.md), which is also where
the rest of this system's accessibility position is written down, including the parts nobody has
listened to.

**Silent disabled controls** is the one that generalises, and [`INDICATION.md`](./INDICATION.md) is where
it is enforced: every asynchronous transition in `ui/src`, each disabled control, each swallowed
failure, each debounce and poll, with what indicates it and a verdict of present, fixed, or recorded
with a reason. Add a row when you add a transition. Prefer a sentence beside the control or a label
that changes over a `title`, because a browser is not obliged to open a tooltip over a `disabled`
element.

**Emoji** is the one that was enforced by nobody, and two shipped for the whole life of the product.
Both are gone, and [`ui/src/design/emoji.test.ts`](../ui/src/design/emoji.test.ts) refuses the class
now, a scan of `ui/src` that fails on any character a platform draws as a colour pictograph. It is a
rule about
*presentation*, not about Unicode's `Extended_Pictographic` property, which also contains © ® ™ ↔ ★ ♥ ⚠
and the dingbats this interface draws on purpose; ✓ ✕ ❯ ▾ ▸ are asserted to keep passing, because a
rule that rejects the close button is a rule somebody narrows until it catches nothing. The
replacement for an emoji is almost always a word: the pin became `pinned`, beside the `unpin` that
undoes it.

## Fonts in the desktop app

The shipped app bundles **Geist** for the interface and **Geist Mono** for event tags and section
labels, as `woff2` taken from `@fontsource/geist-sans` and `@fontsource/geist-mono`: the latin
subset only, upright only, Sans at 400, 500, 600 and 700 and Mono at 400, one face for each weight
something in `ui/src` renders and none for a weight nothing asks for. Beside them is **Inter**, from
`@fontsource/inter` in the same subset, at 400, 500, 600 and 700: the four weights the screens of
spec 048 were drawn with, for the surfaces that spec redraws. And **JetBrains Mono**, from
`@fontsource/jetbrains-mono` in the same subset, at 400 and 500, the two weights those screens load,
for the terminal.
That is eleven `@font-face` rules, declared in
[`ui/src/design/fonts.css`](../ui/src/design/fonts.css) with the reason for each choice written above it.
The built stylesheet fetches those eleven files from `/assets` and nothing else: the Tauri CSP allows
`font-src 'self' data:` only, and a desktop tool must not depend on a network round-trip to render
its first frame.

The terminal face is the appearance setting's, and only its default is bundled. `--font-mono` and
each pane's xterm.js font are set from that setting, whose default names JetBrains Mono first and a
Nerd Font chain after it, so that powerlevel10k and starship glyphs, which JetBrains Mono lacks, are
drawn by a Nerd Font when one is installed. Every family after the first is one the user is expected
to have installed already, and an absent family is skipped silently for the next entry. xterm.js
measures its cell when a pane opens, which can be before the bundled face has loaded, so
[`ui/src/lib/terminalfont.ts`](../ui/src/lib/terminalfont.ts) waits for the face and has the pane
measured again.

Neither bundled subset covers everything the interface draws, and the gap is measured rather than
assumed. `ui/src/design/glyphs.test.ts` decodes the `cmap` out of the shipped `woff2` files and
holds an entry for every non-ASCII character in `ui/src`, saying which face draws it and, where
nothing bundled does, why the platform's fallback is acceptable there. The one place it is not
acceptable is a key cap, whose characters would otherwise split across two faces inside a single
three-glyph string.
