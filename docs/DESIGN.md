# Tervin design system

The authoritative visual specification, and the design system is **Paper Chrome**:
*the terminal well is its own surface with its own ink, and chrome is furniture around
it.* Read this before building any Tervin surface. It is dense, quiet and
keyboard-driven. **When in doubt, remove something.**

That sentence used to end *the terminal well is always the darkest surface on screen*,
and it was overturned on purpose rather than eroded. There are **two** wells — one a
shell draws into and a darker one that takes the pane while a program owns the alternate
screen — and the product was painting the darker value all the time, so it had nowhere to
go. The colour table below carries the argument and the replacement rule, which is
narrower and stricter: the alt-screen well is the darkest colour either chrome writes.

**It is not dark-first, and saying so was the largest thing wrong with this
document.** Two chrome themes ship — Paper, which is light furniture, and Graphite,
which is dark — and both wells are near-black under both. A light
chrome is not a dark one with its values inverted, and every rule written against a
dark page had to be argued again for a light one: a scrim mixed from the background
brightens the app instead of pushing it back, a fill token used as an edge simply
stops drawing, and a shadow at half-opaque black becomes a grey halo. Each of those
shipped, and each is written below where it was found. **A component never branches
on the chrome; only tokens do** — `ui/src/app.chromeswitch.dom.test.tsx` proves a
switch writes custom properties on the root and touches no class and no inline
style, and the surface tests mount their markup under each chrome and compare it.

**No mockup ships with this repository, and this document is the reference.** A
superseded v2 build used to sit under a reference directory — it was where the five-zone
layout came from, and it was a standing trap for anyone who read it for colour: it
painted the well the same `#141514` as the panel, which is the one relationship Paper
Chrome overturns, and it loaded two typefaces the app does not bundle. It is gone, and
so is the pointer that sent readers to it. Where a value below cites the design brief
rather than a rendered build, that is why.

That absence is what makes the arrangement below the right one anyway. This document
is checked against the code rather than against a build somebody would have to trust.
[`ui/src/design/design-doc.test.ts`](../ui/src/design/design-doc.test.ts) reads the
scales, the rungs, the chrome heights, the fixed surface dimensions, the shadow, the
scrim, the motion duration, the focus ring, the disabled opacity, the collapse
threshold and every hex in the colour table back out of `base.css`, `themes.ts`,
`keymap.ts` and `App.tsx`, and fails when either side moves without the other.

**What that does not cover is stated rather than implied**, because a document
claiming to be fully checked is the same kind of overreach it exists to prevent. The
measured numbers in the prose — contrast ratios, glyph advances, the pixel widths in
the Layout section — belong to `contrast.test.ts`, `columns.test.ts` and
`app.density.dom.test.tsx`, and each is written beside the claim it supports. A few
are illustrative and are checked by nobody: "about 7.1px per character", "~30% of the
window". Those are argument, not specification, and are written as approximations so
they read that way. And nothing anywhere can check an argument.

## What Tervin is

A correct, fast terminal whose development workflow becomes more legible when
coding agents participate. It is **not** a chat app with a terminal widget, and
**not** an IDE. The terminal is the centre; plans, diffs, tests, permissions and
agent state are progressive disclosure around it.

## Colour tokens

**These tokens and no others**, and each of them has two values because there are two
chromes. A surface may use no colour outside this set; a component may not read which
chrome is on. Both columns are written out as hex in
[`ui/src/design/themes.ts`](../ui/src/design/themes.ts) rather than derived from four
anchors by `color-mix`, which is what makes every one of them measurable — a mixed
value cannot be held above a contrast floor or below the well's luminance by a test.

The property names are what a call site writes. Where Paper Chrome's own name differs
it is in brackets: the brief's `raised`, `hairline` and `accent` are 167 call sites'
`--tervin-raised`, `--tervin-hairline` and `--tervin-accent`, and renaming a CSS
property is a legitimate change that is not this one.

| Property | Graphite | Paper | Use |
|---|---|---|---|
| `--tervin-bg` | `#08080A` | `#FAFAFC` | App background |
| `--tervin-panel` | `#0D0D10` | `#FFFFFF` | Panels and surfaces |
| `--tervin-raised` (`panel2`) | `#0A0A0C` | `#F4F4F7` | Popovers, hovered controls, a selected row, the status rail |
| `--tervin-line` | `#28282A` | `#DBDBDD` | Dividers between regions |
| `--tervin-hairline` (`line2`) | `#19191B` | `#ECECED` | Borders inside lists and panels |
| `--tervin-ink` | `#F4F4F6` | `#12121A` | Primary text |
| `--tervin-ink-2` | `#C6C6CE` | `#3B3B48` | Secondary body text |
| `--tervin-muted` | `#8D8D99` | `#63636E` | Labels, metadata |
| `--tervin-dim` | `#80808B` | `#6E6E79` | Timestamps, keyboard hints, placeholder text |
| `--tervin-accent` (`acc`) | `#625CFF` | `#4442D0` | Focus, selection, primary action, the caret in the mark |
| `--tervin-accent-hi` | `#8B84FF` | `#3534B4` | Hover on accent *text*: a link, a file path |
| `--tervin-accent-fill-hover` | `#5750E8` | `#3534B4` | Hover on an accent *fill*: the primary button |
| `--tervin-accent-ink` | `#FFFFFF` | `#FAFAFC` | Text drawn *on* the accent |
| `--tervin-overlay` | `#141418` | `#F7F7FA` | The overlay surface: dialogs, palette, menus |
| `--tervin-block-hover` | `#101014` | `#F4F4F7` | A hovered Block row |
| `--tervin-amber-bg` | `#221F17` | `#F7EEDC` | The fill of an amber block |
| `--tervin-amber-line` | `#4A4030` | `#E4CD9E` | Its outline |
| `--tervin-amber-ink` | `#E0C48F` | `#6B4E14` | Text inside one |
| `--tervin-amber` (`amDot`) | `#D5AB68` | `#B98A3A` | Waiting, plan mode, pending review |
| `--tervin-green` (`grn`) | `#4ADE80` | `#137A40` | Passing test or command |
| `--tervin-red` | `#D77D79` | `#A4504C` | Failure, destructive action |
| `--tervin-well` | `#0F0E13` | `#0A0A0C` | The terminal well |
| `--tervin-well-alt` | `#050506` | `#050506` | The well while a program owns the grid |
| `--tervin-well-line` | `#0D0D10` | `#0A0A0C` | The well's outline |

Three of those rows carry a decision rather than a value.

**There are two wells, and the darker one is the floor.** This used to read *the well
is the darkest surface either chrome writes*, and that sentence is gone rather than
softened. The design has an ordinary well a shell draws into and a darker one that
takes over the moment a program claims the alternate screen — `vim`, `less`, `top`,
`tmux` — and Tervin painted the darker value all the time, so it was already at the
bottom of its range with nowhere to go and a full-screen editor arrived on exactly the
rectangle the prompt had been on. A rule making the ordinary well the floor is a rule
forbidding the second well.

So the ordering claim moved down one surface and got *stronger* in the process:
**`--tervin-well-alt` is the darkest colour either chrome writes, strictly, with no
exceptions**, where the old rule needed two names allowed to tie with the well.
`chrome.test.ts` measures every property `applyChrome` writes against it.

**Under Graphite the ordinary well now sits above `panel`.** Four of the chrome's
colours are darker than it. That is the trade and it is the right one: a well is
identified by being a bounded surface with its own ink — its own edge, its own corner,
its own interior palette that does not move with the chrome — and not by being the
darkest thing in the room. `the_ordinary_well_is_free_to_sit_above_the_chrome_around_it`
names which surfaces are below it under each chrome, so that either moving is a
decision somebody makes rather than a drift.

**The two wells are one step apart under Paper and a real step apart under Graphite.**
The design makes Paper's ordinary well *white*, with a near-black card as its alt-screen
well above it. Paper keeps a dark well and takes the same `#050506` floor, which makes
its alt-screen switch a single step rather than an inversion, and this is the one place
the product is knowingly quieter than the design.

**That used to be a deferral and is now a refusal, because it was measured.** This
paragraph said the white well "inverts all sixteen light-on-dark slots in fifteen
palettes" and was a piece of work nobody had done. The work has now been priced —
`contrast.test.ts`'s *the white well the design specifies, priced* carries a number for
every palette — and the price is not what the sentence assumed. It is not the sixteen
slots that stop it: it is the **foreground**, the colour a well is read through. On
`#FFFFFF` all fifteen palettes land between 1.00 and 1.58:1, and the 1.00 is
`tervin-contrast`, whose foreground *is* `#FFFFFF`. A white well here would not make the
light chrome worse; it would render an empty rectangle in every palette that ships.

**And it cannot be fixed by picking better colours, which is why it is not a colour
decision.** 7:1 against white puts a ceiling on a foreground's luminance and 7:1 against
`#0F0E13` puts a floor above that ceiling, so no palette can be read on a white well and
a near-black one at once. A white ordinary well therefore cannot be a property of the
chrome alone: the ground a pane paints would have to follow the palette's own `drawnFor`,
which is a change to *who owns the well* rather than to what colour it is, and the split
that made the well chrome-owned is the thing it would reopen.

The measurement carries an encouraging half, and it is the shape of the work if that
question is ever answered yes. The four palettes marked `drawnFor: "light"` already hold
everything a white well wants: their sixteen hues clear AA large on it at 3.06–3.32:1 —
on the dark well they are the four the picker sorts to the bottom — and the dark ink each
was drawn with is still in the file as its own `brightWhite`, at 13.24–15.31:1 against
white. Four foregrounds restored, eleven palettes stated as exceptions, and a
well-interior set for a light ground, since the six pinned below are near-white ink and a
bar on a white well needs the opposite.

And **`--tervin-well-line` equals the well under Paper on purpose** — a lighter rim
around a dark slab on a light page reads as a bevel, and Paper Chrome has no bevels.
Under Graphite it is a seam between the slab and the page beneath it, which is the
half that inverted when the well lifted: the well used to sit below the page and need a
lighter rim to have an edge at all.

**`--tervin-line` and `--tervin-hairline` hold the same value under Graphite and
different values under Paper.** They are two roles rather than two colours, and the
role is what a call site picks: a region boundary against a row boundary inside one
region. Reading the Graphite column and concluding they are interchangeable is how a
list ends up ruled in the divider colour, which is invisible under Graphite and a
grid under Paper.

**What the inside of the well is drawn with does not move with the chrome**, so a
screenshot of output is the same artefact under Paper as under Graphite — and the same
artefact on either well, since these six serve both. Six properties, one value each:
`--tervin-well-raised` `#141418`, `--tervin-well-hairline`
`#19191B`, `--tervin-well-ink` `#F4F4F6`, `--tervin-well-ink-2` `#C6C6CE`,
`--tervin-well-accent` `#625CFF`, `--tervin-well-amber` `#D5AB68`. They are held in
the chrome table even though no chrome varies them, because that is the set
`chrome.test.ts` measures — a well-interior colour defined outside it could go below
the floor with nothing to catch it. `--tervin-well-raised` is the one that moved with
the two-well change: at `#0D0D10` a bar drawn on the well was a step above `#050506`
and a step *below* the lifted well, so every strip in the product would have sunk into the
shell's well the moment that well lifted. Anything Tervin paints on the terminal grid
reads one of these; a bar in the well that reached for `--tervin-ink-2` sank into the
well under Paper, which is the defect that produced them.

The selection colour is the chrome's too, and it is **two** values, the only two here
that are not opaque: `rgba(98,92,255,0.33)` under Graphite and `rgba(68,66,208,0.22)`
under Paper, each with an inactive companion at roughly half the alpha —
`rgba(98,92,255,0.18)` and `rgba(68,66,208,0.12)` — for a pane that holds a selection
without holding focus. All four are handed to xterm.js beside a palette's sixteen. They
are chrome-owned for the same reason the well's background is: a palette that could set
them could make selected text unreadable in a rectangle it does not own. The inactive
pair exists because the alternative is not "no colour" but xterm's own flat grey, which
belongs to neither the chrome nor the palette and read, in a split, as a different kind
of thing rather than as the same selection elsewhere. Neither pair is written as a
custom property — no stylesheet reads them, and `chrome.test.ts` names both as
deliberate omissions so that neither is later "fixed" into one.

The overlay scrim is `rgba(4,4,6,0.42)` and is **not** a chrome token: it is one
fixed value in `.overlay-scrim`, because a scrim mixed from a chrome colour inverts
under a light chrome. See Geometry.

A diff row is a **14% tint of `--tervin-green` or `--tervin-red` over the surface it
sits on**, mixed at the call site with `color-mix(… 14%, transparent)`, and its text
is the ink of that surface rather than a colour of its own. This document specified
fixed `rgba()` fills at 10% over two lightened inks until spec 20.15, and neither ink
was ever in the product: a tint written as an opaque colour is a tint that only works
on the background it was picked against, which under Paper is the wrong background.

**No** gradients, glassmorphism, purple/blue "AI" styling, neon, or glow. Colour
is never decoration: only state, focus, or brand.

**The accent is a line or a fill, never text — with one exception, and it is named.**
It appears as a 2px nav underline, a 2px left border on a selected row, a 1px button
outline, a prompt glyph, a fill on a button no taller than 30px, and the caret in the
mark. This rule said *teal* through two accents, which is how a discipline outlives the
colour it was written about: what it is about is the token, and the token is `#625CFF`.
The
exception is `.file-link` — the changed-file rows in the context inspector, and the paths
in the diagnostics dock that Tervin has seen on disk — which are the rows in the product
that leave the surface they are drawn on; the argument is in
[`COMPONENTS.md`](./COMPONENTS.md). It is written down in both places because an
exception nobody can find is an exception everybody copies.

**Green, amber and red are states and never emphasis.** They appear as a 6px dot, a
chip's 1px outline with its label in the same colour, a tone utility on a word, the
outlined danger button, and the waiting chip — and nowhere else. The three fill nothing
larger than a dot; a pending approval's amber *block* is filled from `--amber-bg`, a
tint token of its own, precisely so that the state colour never becomes a field.

**A fill token is never an edge.** `--panel`, `--panel2`, `--overlay`, `--bg`, the block
hover and the two well fills name surfaces; `--line` separates regions and `--hairline`
separates rows inside one. A border drawn in a fill token reads as a slightly dark line
under Graphite and survives review — and under Paper the token is a level or two off the
page, so the border is simply not there. Eleven of them shipped — both zone rules, the
outline on three of the top bar's own buttons, four more dividers, and the 2px mark on a
hovered Block row, which had been invisible under both chromes. `design/accent.test.ts`
fails on a fill token in a border position anywhere in the product; the one exception is
the scrollbar thumb's 3px `--bg` border, which is padding rather than a line and is the
page's colour exactly so it does not draw.

**The top bar has no fill and the status rail does.** The bar sits on `--bg` with a
`--line` rule along its bottom edge; the rail is painted `--panel2` with a `--line` rule
along its top. The asymmetry is the point — the rail is a floor and the bar is not a
ceiling — and it is written beside the two rules in `base.css` because a bar and a rail
are the same shape at the two ends of the same window, and the obvious tidy is to give
them the same treatment. The rail was `--panel` until spec 20.8, which is the brightest
surface under both chromes; under Paper that made the zone whose job is to read as the
floor the one band lighter than everything around it.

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
window server for nothing.

## Terminal palettes, including the ones Tervin did not write

**The table above is the chrome, and the chrome is not a theme.** Two chromes ship
and there will not be a third from a user: Paper and Graphite are the design system,
and a chrome somebody wrote could put a light rectangle where the well is. What a
user chooses is the **terminal palette** — the sixteen ANSI colours, the foreground
and the cursor — and fifteen of those ship. A palette carries no background of any
kind, which is the split spec 20.4 made: the well is chrome-owned, so no palette,
shipped or authored, can move it.

The palettes exist because prompt frameworks draw themselves out of the ANSI palette,
so a product that only styled its chrome would leave every powerlevel10k and starship
prompt looking wrong. That is also the scope of the rule: **what this document fixes
is the set of tokens and what each one means, and for the chrome it fixes the values
too.** A surface may use no colour outside the tokens — that is what "these tokens
and no others" protects — and a palette may leave none of its slots out.
`ui/src/design/themes.ts` requires every slot as a hex value before a palette enters
the picker, which is what makes the paragraphs below possible: a palette that cannot
be measured cannot be listed. Nothing about a palette can reintroduce a rejected
effect, because every slot is one flat colour: there is no slot a gradient, a glow or
a translucent panel could be written into.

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

**What a chrome must clear to ship**, measured rather than asserted. Both chromes put
`ink` on panel at AAA — 13.72 under Graphite, 15.69 under Paper — and `muted` on panel at
AA, 5.73 and 5.14. Every palette's own foreground clears AAA on both wells, narrowest
11.62. `contrast.test.ts` holds all of those, so a chrome with grey-on-grey text fails a
test rather than shipping. Seventeen *palette* entries are below AA large and are named
there rather than hidden behind a lowered threshold; eleven belong to the four palettes
drawn for a light page, whose ink colours are dark by design and are now drawn on a dark
well, and each of those four says so in the picker. Only `tervin-contrast` makes a
contrast claim in words, and after the chrome split the claim it is allowed to make is
about the sixteen slots alone: it leads the fifteen on its weakest slot under both wells,
at 5.96 and 5.68.

**Every text colour is measured at the size it is drawn, and three of them do not reach
AA.** Spec 20.12 measures every rule in `base.css` that declares a `color` against every
surface either chrome paints. No rung on the type scale reaches WCAG's large-text
allowance — the top of it is the 18px section title at 600, which is under 24px and under
18.67px-bold — so 4.5:1 is the bar at every size, and `requiredRatio` derives that rather
than assuming it. Sixteen pairs fall under it, in three groups:

- `--dim` at 2.63–2.98:1 on every surface under **both** chromes, drawn at the 10.5px
  floor by `kbd` and `.nav-badge`. It is a third grey chosen to recede, and it recedes
  further than the rule allows.
- `--amber` at 2.56–2.88:1 under **Paper** only, against 7.95–8.59 under Graphite. The
  pair that matters is `.chip-waiting`, the top bar's "N agents waiting on you".
- `--green` on `panel2` under Paper at 4.27, the only marginal one of the sixteen.

They are **reported, not corrected**, which is this document's own rule about contrast
applied to the chrome as well as to a theme — and because the values are Paper Chrome's
own, so re-picking them is the design authority's call rather than a measurement's. The
narrowest pair that *passes* is the 10.5px section label on `panel2` under Paper, at
4.58:1. The three have not been looked at by eye.

## Type

UI: **Geist** (fallback system-ui). Event tags and section labels: **Geist Mono**,
which is bundled for those two roles and no other. Key caps are not
in it. A macOS cap is a modifier symbol plus a letter, and the modifiers — ⌘ ⌥ ⌃
⇧ ↵ ⇥ ⌫ ⌦ ← → — are
absent from both bundled latin subsets, so a cap that named a bundled face would
draw its letter in one typeface and its modifiers in another. Caps take the
system mono face whole instead, and get one face for the whole string. All other
machine text, the terminal included, renders in the mono stack from Settings,
which Tervin does not bundle.

| Size | Weight | Use |
|---|---|---|
| 23px | 500 | Surface title — one per surface, and the largest text on the page |
| 18px | 600 | Section |
| 16px | 600, −0.01em | A dialog's heading, and the query line in a picker |
| 14px | 600 | Subsection |
| 13px | 400 | Body |
| 12.5px | 400 | Control labels, list titles |
| 12px | 400 | Secondary body |
| 11.5px | 400 | Metadata |
| 10.5px | uppercase, .08em, monospace | Section labels, chips, event tags, keyboard hints |

Never below 10.5px anywhere, and 10.5px only for section labels, chips, event tags
and keyboard hints.

Terminal text is not on this scale and cannot be, which the old "terminal text
12–12.5px" line read as a rung and got wrong in both directions. (Bold in this
section is reserved for a typeface name — `design/fonts.test.ts` reads the two faces
out of it — so the emphasis these sentences want is not available to them.) Two sizes
are in play. `--font-mono-size` is 15px, from 12.5px, with
`--font-mono-line-height` at 1.4 from 1.55 — the leading tightens as the size grows
because 1.55 of 15px is 21px of line box, which is more air between two lines of output
than there is ink on either. It is chrome-side machine text: a Block's command, a diff
line, a path. The grid's own size is the appearance setting, which `⌘=` and `⌘-`
move between 9 and 32, and every terminal profile may set its own.

Those two are less separate than the paragraph above them used to claim, and the claim
was wrong rather than approximate. `App.tsx` writes `appearance.fontSize` and
`appearance.lineHeight` onto the root as `--font-mono-size` and
`--font-mono-line-height` on every appearance change, so at runtime the token holds the
grid's size and the stylesheet's value is what applies before that effect runs and what
a component rendered outside the app resolves to. The consequence to know while reading
this section: the appearance default is still 13, so the running product draws
chrome-side mono text at 13px and the 15px above is the stylesheet's number until that
default moves with it. `--font-mono-line-height` is the half that already agrees — 1.4
is both the token and `DEFAULT_APPEARANCE.lineHeight`.

So no measurement in this document may be taken
against the terminal's face or size. Where a box holding mono text has to be sized at
all it is a floor rather than a width, because a floor cannot clip;
[`COMPONENTS.md`](./COMPONENTS.md) names the three of those, the three fixed columns
that are the stated exceptions — a diff's line number, its sign, an instruction kind —
and the em ceiling each of the three is safe to.

Monospace for commands, output, paths, branches, ids, durations, costs, ports,
event tags and section labels. Add `font-variant-numeric: tabular-nums` to any
number that updates in place. Note which half of that rule the metadata rung is
on: 11.5px is a size, and whether a piece of metadata is machine text is a
question about the string rather than about how big it is — a timestamp takes the
mono face, the sentence under a control does not, and the rung itself carries
neither.

A role is a size and a weight and a tracking together, and a CSS custom property
carries one value, so a role lives as a rule in
[`ui/src/design/base.css`](../ui/src/design/base.css) rather than at its call
sites: `.surface-title` is the surface title, `.section-title` the section, `.title`
a dialog's heading, `.label` the section label, `.tag` the event tag, and `.meta`
the metadata rung with its colour and no face.

The 23px rung is the redesign's and it is the first this scale has gained rather
than lost. It is drawn once per surface, by `.surface-title`, and it is not the
16px rung moved up: that one stays where it is, and its readers are a dialog's
heading and the query line in a picker. The two are one step apart in the table and
further apart than that in what they are for — a card's heading is read after the
card has appeared and is already the largest thing inside it, while the surface
title is the largest text on the page and its job is to say which of the seven
surfaces you are on. One rung serving both would set a Settings dialog's heading at
the size of the surface behind it. 500 rather than 600, and it costs no font file:
the interface face is bundled at that weight already, for the logotype in the
identity lockup.

The 18px section rung had no rule and no chrome call site until the design pass
reached Settings, and what it fixed there is an inversion rather than a gap:
"macOS" and "Tervin" were drawn at 14 above forty `Field` labels at 16, so a
section was named smaller than the groups inside it. Both alternatives were worse.
`.label` uppercases, and "macOS" drawn as "MACOS" is not an improvement on the
inversion; moving forty group names down to 14 leaves a form whose headings and
whose body text are one step apart. So the heading went up, onto the rung this
table already published. The 14px alias it used to read — `--text-heading`, a
second name for `--text-subsection` — is deleted with it, by the rule that took
`--text-page` and `--text-label`: every call site it had was one of those
headings, and a rung nothing reads comes back with the wrong call site attached. Written at the
call sites they drift, and had — of the six surface titles, four wrote the weight
and two took the user agent's `bolder`, which is 700 against the body's 400 and
drew them out of a heavier bundled file than the role asks for. Three dialog
headings were a worse case of the same thing and were fixed a slice later: they
wrote `fontSize: var(--text-subsection)` on a `<strong>`, so they were 14px at
that same undeclared 700 while the two headings beside them in the product were
16px at 600. Every dialog heading is now `.title`, and
[`ui/src/design/overlays.test.ts`](../ui/src/design/overlays.test.ts) fails on a
bold element anywhere in `ui/src` that carries a size of its own. (Bold in this
section is reserved for a typeface name — `design/fonts.test.ts` reads the two
faces out of it — so the emphasis this sentence wants is not available to it.)
`ui/src/design/token-values.test.ts` reads each rule back out of the stylesheet.

The type scale is not only a matter of taste, because four columns in the product
are sized from it and clip nothing.
[`ui/src/design/columns.test.ts`](../ui/src/design/columns.test.ts) sums glyph
advances out of the shipped `woff2` and measures them: the Thread timeline's clock
and event kind, the indent under them, and the unified diff's line-number gutter.
That is how a column set against `system-ui` before any face was bundled turned
out to be five pixels too narrow for `permission.requested`.

A section label is a name and not a sentence, and the type rung is what makes that
a rule rather than a taste. (The emphasis this sentence wants is unavailable here
for the reason given above.) Uppercase in a monospaced face gives every character
the advance of an `M`,
and `.label` adds .08em of tracking on top, so a label is about 7.1px per character
— roughly forty per cent wider than the same string was at 11px in the interface
face. The ceiling is the narrowest region the product ever draws one in: a list
column dragged to its 220px floor, less the panel padding on each side, which is
194px or about twenty-seven characters. `.label` declares no `overflow` and no
`flex`, so a longer one does not truncate and does not shrink — it takes the whole
header and pushes the explanation out of the row. Two shipped labels were sentences
at 271px and 228px, and both were fixed by naming the region in the label and
putting the qualification in the explanation beside it, which is what a panel
header's second half is for. `columns.test.ts` measures every literal label in
`ui/src` against that ceiling.

Four things the Paper Chrome brief asks of the type layer are deliberately not
built, and the reasons are here rather than in a commit message nobody reads twice.

The terminal font picker's four faces. The brief cuts Settings → Appearance →
Terminal font from eight shortcuts to four, one of them Plex Mono. It still offers
eight and offers Plex Mono nowhere, and the reason is that this is the *terminal*
chain rather than the interface's. The same brief requires the terminal keep a Nerd
Font chain so powerlevel10k and starship render their glyphs; the picker's own hint
says so, and `fonts.css` says Plex Mono "is not the terminal's face and must not
become it" because it carries no Nerd Font glyphs at all. Cutting to the four would
drop both Nerd Fonts from the list and put at the head of it the one face
guaranteed to draw replacement boxes in a themed prompt. The eight stay. None of
them is bundled and none is a claim: they are shortcuts that fill in a font-family
the user is free to type over, and the picker is the only place in the product
where a face Tervin does not ship may be named.

Weights. The brief asks for 400, 500 and 600 of both faces. What ships is Sans at
400, 500, 600 and 700 and Mono at 400: one face per weight something in `ui/src`
actually renders. 500 arrived with the redesign and has two readers — `.wordmark`, the
logotype in the identity lockup, and `.surface-title`, the 23px line at the top of every
surface — both set at the weight they were drawn at. Before that nothing asked for it, and
this paragraph said so; the rule has not changed, only which side of it 500 falls on.
700 is in no brief and is the user agent's
`bolder` on the interface's `<strong>` elements, which without a real face at that
weight is drawn out of the 600 file and looks like a slightly thin bold with
nothing anywhere to say why. `ui/src/design/fonts.test.ts` compares the bundled
set against the rendered set in both directions, so either kind of drift is a red
test rather than a difference somebody notices by eye.

`font-display`. The brief says `block`, arguing that chrome reflowing a beat after
launch looks broken. The files come off local disk, well inside `swap`'s 100ms
block period, so the first paint is already Plex either way and the choice is
really about the failure case: `block` holds text invisible for up to three
seconds if a face is ever missing from the bundle, which is the blank window
`ui/src/main.tsx`'s watchdog exists to catch. `swap` ships, and the reasoning is
written above the faces in `fonts.css`.

The 10px event tag. The brief asks for `--text-tag` to be deleted as below the
floor. It was 10px and it is not any more: it is an alias of the 10.5px chip rung,
its one inline reader is the nav badge in `App.tsx`, and
[`ui/src/design/type-floor.test.ts`](../ui/src/design/type-floor.test.ts) fails on
any rung or any call site under the floor. Deleting the name would move a size
that is already right.

Two rungs the brief names are also absent, and this one is a judgement rather than
a defect being refused. It puts the project name at 13.5px and body text at
12.5px. Tervin's body rung is 13 and its 12.5 is the control rung — buttons,
inputs, list titles — so adopting both would leave one size doing two jobs and
nothing between a paragraph and the button under it, and 13.5 would be a third
rung within a pixel of two others. Both stay as they are; the scale above is what
every measured column in the product was taken against.

## Geometry

Padding and gaps come from one scale: 2, 4, 6, 8, 10, 12, 13, 16, 20, 26. This was
4, 6, 8, 9, 11, 13, 16, 18, 22, and four of those rungs are not Paper Chrome's; the
values moved and the `--sp-N` names did not, because `--sp-4` and `--sp-5` are the
padding of every input and every list row and renumbering them would have moved two
hundred declarations in a diff where nothing appeared to change. **13 is the one rung
off Paper Chrome's own list**, kept by name because it is the panel padding.

Controls inside a surface are **20 / 22 / 26 / 28 / 30** px tall and there is no sixth —
a state chip, an inline control, the shell rung which is the default, a filter chip, and
a dialog's decisions. It was 22 / 24 / 26 / 28, which was a size scale rather than a set
of roles: 24 was read by nothing, and 28 was the default that twenty-one call sites wrote
`.btn-sm` to get out of. [`COMPONENTS.md`](./COMPONENTS.md) has the roles and the two
places this departs from Paper Chrome's own 24 / 26 / 30.

**28 is back and it is not that 28.** What was deleted was 28 as the *default button*, a
rung named for nothing and reached for by default; what is here is the filter chip, which
the redesign pins at 28 and sets four pixels under the 32px search field the chips narrow.
The distinction is the whole of the discipline: a rung arrives with a role attached or it
does not arrive, because a fifth height chosen because a control looked small is how a
system ends up with five of them, every one correct at the call site that added it. It has
one reader, and `ui/src/design/surface-vocabulary.test.ts` names it.

Controls inside a **chrome band** are **31 / 32** and are not rungs on that scale. The
distinction is the one `--topbar-h` already draws against the spacing scale: a rung is a
value somebody may re-decide for how a control reads, a chrome height is a value the
band's geometry decides. 32 is the command bar's chip — 52 less ten above and below — and
31 is the dock item, 54 less the dock's own border and padding and the air around it. A
surface may not read them and a band may not read the four; there are two bands with
controls in them and so there are two of these.

Chrome: top bar **52**, tab strip **29**, panel header **38**, status rail **54**,
keyboard hint bar **26**. The top bar was 42, then 44 while it carried the surface
navigation, and is 52 now that the navigation has gone to the dock and what is left is a
row of 32px chips; no surface changes it. The rail was 25, then 26 when it took a fill of
its own — it is the only zone painted at all, `panel2`, see Colour tokens — and it is 54
because it is the dock: a place you press rather than a line you read, and a floor
thinner than the ceiling would read as the dock having been squeezed into a rail rather
than given one. The hint bar joins
this list with spec 20.15 and it is where `--keyhint-h` in `base.css` asked to be
settled: it sits on the rail when it is asked for, and 26 is its own content rather
than a copy of the rail's — a 22px inline control with 2px above and below to keep it
off the hairline at each edge. The panel header was published as `~38` and is exactly
38; an approximate number in an authoritative document is a number nobody can check.

One height is not chrome and is pinned here anyway, because it is pinned *to* one: the
pane header **29**, the line of metadata on the inside of the well's top edge, is
`--tabstrip-h` and has to be. The active tab is painted in the well's own fill and the
header is the first line drawn inside the well, so the two are the ends of one shape and
a pixel between them puts a step in the side of it — at exactly the place a person looks
to see which pane has the keyboard. The reference build draws a 30px strip over a 29px
header and is free to, because there the tab does not wear the well. `--pane-head-h`
carries it under its own name rather than reading `--tabstrip-h`, for the reason
`--radius-well` does not read `--radius-lg`: the equality is a decision about how two
shapes meet, and a strip that grows a control the header does not have must be able to
leave the header where it is. `ui/src/design/terminal-surfaces.test.ts` holds the three
copies of the number equal — the token, the rung it matches, and `PANE_HEAD_H` in
`TerminalPane.tsx`, which is TypeScript and is where the bars on that edge are stacked.

Two more fixed dimensions belong to one surface rather than to the chrome: Review's
changed-file tree is **236** wide beside the diff, and **172** tall when the surface has
collapsed to one column and the same list docks above it instead. Paper Chrome names
both numbers without saying which axis either is spent on; the argument for the reading
taken — a path can give way and a diff line cannot, so the list takes width where there
is width and height where there is not — is at `--review-tree-w` in `base.css`.

The surface area between the bar and the rail is inset **14** and separates the zones
inside it by the same **14**, so the gutter beside the terminal reads like the gutter
around it. 14 is a rung on the scale above and is deliberately not one of the `--sp-N`
names: it is chrome geometry, like the four heights in the paragraph before it, and it
is what the collapse thresholds are measured from. A spacing rung is a value somebody
may re-decide for how a row breathes; this one decides when the inspector stops
fitting.

Radius: 4 (chips) / 5 (buttons, inputs) / 6 (inner cards, a dialog's decisions, and a
settings row's control) / 8 (panels, a command quoted inside chrome, and the section
rail's selected pill) / 10 (the well) / 12 (overlays, and system notifications) / 14 (the
workspace frame). **8 and 12 are one decision, not a band.** The product carried 8 and 10 as
overlay corners for a while — `.overlay-surface` at 8 while seven dialogs wrote 10
inline — and the design pass settled it by moving the rule rather than either token: an
overlay is a card over the app, a panel is part of it, and they cannot share a corner.
Only a state dot is round.

**The well moved from 8 to 10 and kept a name of its own, and that is what made the
overlay move cheap.** The redesign draws the pane at `border-radius:10px`, and its own
sentence — 8px controls, 9–12px containers, 12–14px overlays — puts a window-sized
rectangle in the container band rather than at a control's corner. `--radius-well` held
the 10 separately from `--radius-lg` while the two were equal, on the argument that the
same sentence moves overlays to 12–14 and the well must not travel with them. It has:
`--radius-lg` is **12**, the bottom of that band and the corner every card in the
prototype is drawn at, and the pane did not move a pixel. Three names, three values;
`ui/src/design/token-values.test.ts` holds the set. `--radius-system` is also 12 and is
not that rung — it is Apple's corner on a native notification, and two decisions that
agree are still two decisions.

**14 is the workspace frame, and it is the top of that band for the reason 12 is the
bottom of it.** An overlay is a card over the app and must not be noticed as a shape of
its own, so it takes the smallest corner in the band. The frame is the opposite case: it
is the boundary the terminal lives inside, drawn in the accent, and being noticed as a
shape is its whole job. `--radius-frame` is a ninth name rather than a second reader of
either neighbour — a split puts four `--radius-well` corners inside one of these, so the
two are nested rather than the same corner written twice.

**Every dialog reads that rule and none of them restates it.** Thirteen wrote the fill,
the edge, the corner and the `overflow` themselves, which is four lines that look like
layout and are a surface definition — three fills were in use across them and the shadow
was on none. The card is `.overlay-surface`; the call site keeps its width and its
height and nothing else. The one permitted deviation is the approval sheet, which moves
its `borderColor` to the risk level and leaves the width, the corner and the shadow
alone. `ui/src/design/overlays.test.ts` fails on a fourteenth card written the old way.

Borders are 1px hairlines and they are named by role, never by value:
`--tervin-hairline` inside a list or a panel, `--tervin-line` between regions and on
overlays and inputs. Cards, thick borders and big rounded containers are forbidden:
separate with a hairline and space.

This line published three hexes until spec 20.15 and two of them were the v2 mockup's
rather than the app's — one was a colour no chrome has ever written, and the other was a
*fill*, one the app uses for a panel and for the well's own furniture. Neither is quoted
here any more, and that is the repair rather than an omission: a hex in this position is
either a value some chrome writes, in which case the table above owns it, or it is a
number nobody can check.
A hairline written as a hex is a hairline that stops working the moment a second
chrome exists, and one written as the wrong hex is the "fill token in a border
position" defect three paragraphs up, published as the rule.

**One shadow exists in the entire product:** `0 24px 60px rgba(4,4,6,0.28)` on
overlays. Nothing else casts one. It was `0 22px 56px rgba(0,0,0,0.55)`, authored when
there was one chrome and it was dark; more than half-opaque black reads as a lift on a
near-black page and as a grey halo on a light one. `rgb(4,4,6)` sits below the alt-screen
well, which is the darkest colour either chrome paints, and it is the same ink the scrim
below is drawn from — so an overlay's wash and its edge are one material at two alphas.

**One scrim exists, at one value:** `rgba(4,4,6,0.42)`, in `.overlay-scrim`, and
every dialog uses it. A scrim mixed from `--bg` is mixed from the chrome, which under a
light chrome brightens the app instead of pushing it back. It is the same ink as the
shadow at a higher alpha, so an overlay's wash and its edge are one material.

## Components

**Every component and its pinned geometry lives in
[`docs/COMPONENTS.md`](./COMPONENTS.md).** Button rungs, chips, the row geometries, the
permission card, the fact list, the command echo, the changed-file link, the chrome
swatch, the nav badge and the tab label, with the reasoning for each number and the two
behavioural rules that are part of the components rather than decoration.

The redesign adds six of its own, and they are the ones every surface is built out of:
the surface header, the filter chip, the data table, the run row, the notice strip and the
two rungs inside an empty state. They are the same document's **The surface vocabulary**
section. Five of the six are drawn by one file,
[`ui/src/components/Surface.tsx`](../ui/src/components/Surface.tsx), because four of them
carry a rule about behaviour rather than about pixels and a stylesheet cannot hold one — a
truncating cell keeps the whole of itself in a `title`, a run's state is a word, a row
that answers no press is not drawn as a control, and a percentage a program stated is text
with no track behind it.

This section used to hold that list and is now a pointer, on purpose. It had already
drifted the way an unpinned list does — it published the button as "h26/h28" and the
state chip as "h19–24", a range where the product has one value — and two documents
carrying the same numbers is worse than either being wrong, because the next person
builds to whichever they find first. `ui/src/design/components.test.ts` reads the
numbers out of `base.css`, so there is one place they can be changed and one place that
fails when they are.

Two rules from that document are repeated here because they are the ones violated from
outside a component:

- **A state reads as a word** — `waiting`, `running`, `done`, `failed`, `paused` — with
  colour reinforcing it. An icon never replaces a state word in a dense row.
- **A secret value is never rendered.** A permission card shows `$DATABASE_URL`, the
  variable, and never its contents.

## Layout

- Agent UI never exceeds ~30% of the window by default. **This governs the terminal-first
  arrangement**, where the agent chrome is the inspector beside the well and a chip in the
  top bar — it is a cap on how much of a terminal the agents may take, not a cap on a
  surface. The Agents surface and its Mission Control mode are agent UI end to end and use
  the full window, the way Review and History do; read as a cap on those, the rule would
  forbid the surface rather than the encroachment it exists to prevent. Written down here
  because a rule with an unrecorded exception is a rule the next reader repairs the wrong
  side of.
- **Collapse, never squeeze.** Below a threshold, hide the column and give it a button
  to come back with. Never shrink buttons until labels wrap or clip. This bullet
  offered a `⋯` overflow menu as the other option until spec 20.15 and **there is no
  overflow menu in Tervin** — no `⋯` appears anywhere in `ui/src`. The two mechanisms
  the product actually has are the hide-and-restore above and, for the two shell bars,
  eliding text; the next bullet but two has the second.
  An unbuilt mechanism named in the design authority is a mechanism somebody
  implements to satisfy the document rather than to solve anything.
- Every flex child holding text: `min-width:0` plus
  `overflow:hidden; text-overflow:ellipsis; white-space:nowrap`. **`min-width` alone does
  nothing on a `.btn`**, which is `flex: 0 0 auto` so a label never wraps inside a fixed
  height: a control that is meant to give way has to say `flex: 0 1 auto` as well. The
  identity button carried the `min-width` and not the flex from 11.4 to 20.14, which put
  895.80px of rigid bar into the 626px a 720px window leaves it.
- **Neither shell bar may wrap.** `flex-wrap: wrap` is available to a bar inside a panel
  and is refused for the top bar and the status rail: both have a fixed height, so a
  second line is drawn over the surface between them, and a bar that changed height as
  its contents changed would push the terminal around while somebody was reading it. They
  give way by eliding text and by nothing else. Every status slot in the rail is
  `.truncate`; in the top bar the repository chip is the one control carrying
  `flex: 0 1 auto`, and the rest are rigid on purpose. **Neither bar collapses anything.**
  Both did below 860px — the `Search` button went and the surface nav became one button —
  and the navigation moving to the footer dock is what paid for both: the seven nav labels
  were 274.92px of a bar measured at 895.80px into the 626px a 720px window leaves it. The
  waiting chip used to shorten to its count and does not any more, for the same reason.
  `columns.test.ts` measures the bar and the dock at the narrowest window the config
  permits and fails if a `surface-collapsed` button returns.
- Panes, drawers and bottom panels are user-resizable by dragging their divider,
  and those sizes persist.
- Nothing is fixed-position over terminal output.
- **The notice rail sits between the surface area and the footer, and belongs to neither.**
  A notice is an interruption rather than a zone: it is full-bleed, it is absent whenever
  there is nothing to say, and it takes its space from the only region that grows — so it
  can never shorten the top bar or push the status rail off the bottom. It sat directly
  under the top bar until the redesign, and the old position had an argument of its own,
  which is why the move is written down rather than left as a diff. What settles it is that
  every one of these sentences is written by something the user just did, and what they
  just did was in the surface or on the dock beneath it. A sentence about a press, drawn at
  the opposite end of the window from the press, is a sentence people report never seeing.
- **The alternate screen says that Block capture has stopped, in words, in two places.**
  `vim`, `less` and `top` paint the whole grid and write no prompt marks, so no Block forms
  while one of them is up — real behaviour, and until the redesign visible only as an
  absence of new rows. A capture that stops without saying so is the shape the honesty rule
  refuses, so the pane draws an accent bar reading *"Recording is paused — this program owns
  the grid"* with a mono row under it, and the tab strip's right-hand end carries the
  standing note: `recording every line`, `not forming runs`, or `… owns the grid — not
  recording`. Neither names a key to leave by and neither names the program. `\x1b[?1049h`
  carries no name, the command the shell's hook reported starting is a different fact
  because a program can start another one, and `:q`, `q` and `Ctrl-C` leave three different
  ones. A prototype fills those in; a product says what it observed.
- Under **860px** the supporting column hides entirely and returns via a button: no
  two-column compromise, because two columns at 700px are two unusable ones. This is
  the one sentence in the document with "two column" in it, and it is not the "two
  columns maximum" cap spec 20.15 was told to delete — that cap is not in this
  document and appears never to have been. What is here is spec 15.8's collapse
  mechanism, which shipped and which `NARROW` in `App.tsx` holds at the same 860.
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
| `⇧⌘E` | Toggle file explorer |
| `⇧⌘P` | Agent profile |
| `⌘D` | Split right |
| `⌘.` | Interrupt the current turn |

`⌘.` said "Stop a thread" until spec 20.15 and stops no thread: it interrupts the
turn the active Thread is taking, and the Thread is still there afterwards with its
history intact. A word that promises more than the key does is the same defect as a
key that does nothing, one size smaller.

**Two rows left this table with spec 20.15, because nothing dispatched them.** It
published `⇧⌘A` for Approve and `⇧⇥` for Cycle agent mode; both ids are
`where: "none"` in `ACTION_STATUS`, which is the product's own record of a binding
that is rebindable in Settings and reaches no handler. A pending request is answered
where it is shown, because answering it is several decisions rather than one — deny,
edit and run, or approve once, for this workspace, or for this task — and there is no
agent mode to cycle, since a Thread runs under an agent profile, which `⇧⌘P` opens. A
shortcut table in the authoritative design document is exactly where fake feature
parity does the most damage: it is the first place an implementer looks for what the
product can do.

Every action is in the palette, including those two, and a palette row for an
undispatchable action **says the reason rather than closing in silence**. Mouse
support is additive.

**Focus is `outline: 2px solid` the accent at `outline-offset: 2px`, and it is not
suppressed.** One geometry everywhere; only the colour changes, to `--well-accent` on a
bar inside the well, because the chrome's accent is a dark violet — `#4442D0` — on a
near-black slab under Paper. It was 1px at 1px, which shared an edge with the control's
own border and read as a slightly wrong border rather than as a mark.

There are exactly two exemptions and both are stated in `base.css` where they are
written. **xterm's text area**, because the terminal draws its own cursor and a ring
around the element that cursor stands for is noise — this was `.terminal-surface
:focus-visible`, whose descendant half took the ring off every control the well
contains, and narrowing it is what gave Reconnect, Reattach, New session, Jump to
bottom and the vi-mode search field a ring at all. And **`[tabindex="-1"]`**, the scrims
and panels that hold the keyboard so Escape and the arrows have a home: they are in no
tab order and are not what a press acts on, and on a full-bleed scrim a ring is an
accent line around the whole window. That one is keyed on the attribute deliberately —
a control that becomes keyboard-reachable is written `tabindex="0"` and leaves the
exemption on the same edit.

The hairline marking the **focused pane** is not this and did not move with it: it stays
1px at `outline-offset: -1`, on the well's own border pixel, because it says which pane
the keys are going to rather than which control a press acts on.

**A disabled control is 45% opacity, and it still explains itself.** Opacity rather than
a dimmed label and border, which left a filled primary button looking enabled with muddy
text in it. Paper Chrome also asks for `pointer-events: none` and Tervin does not do it:
every disabled control here is natively `disabled`, so the browser already refuses the
click and every hover rule is already written `:not(:disabled)` — turning pointer events
off would buy none of that and would cost `cursor: not-allowed` and the `title` two
controls carry their reason in. See `docs/INDICATION.md` §5, which records that a tooltip
on a disabled element may never open and that nobody has yet checked in the shipped
webview.

Motion is **120ms, for colour, border and opacity only**, and nothing anywhere may
exceed 180ms. This was a 150–220ms band; Paper Chrome is stricter and the strictness
is the point — a duration long enough to be watched rather than felt is a duration
that makes the interface feel like it is deciding. No looping or ornamental animation.
Respect `prefers-reduced-motion`.

**One duration is not 120, and it is the switch between the two wells.** A pane going to
the alt-screen well and back takes `background-color 160ms linear`, which is the
redesign's own figure for that one moment. It earns the extra 40ms by being the largest
colour change the product makes to something somebody is reading: the whole terminal
changes ground, and at 120 it reads as a flicker rather than as a change of state. It is
under the 180 ceiling, so it is a rung rather than an exemption, and `motion.test.ts`
holds both facts.

What that costs, stated because it contradicts "a theme switch is instant" three
paragraphs down: `--tervin-well` also moves when the *chrome* changes, so the well fades
while everything around it snaps. The step it fades across is `#0F0E13` to `#0A0A0C`,
five levels of near-black, which is below what the difference between the two chromes
makes visible at all — the alternative is a rule that has to know *why* a custom property
moved, which CSS cannot express and which would be worth less than the lag it removes.

What it does not time is xterm's own grid. The cells are a canvas painted from
`theme.background` and a canvas has no transition, so `TerminalPane` hands xterm the new
well on the same buffer-change event that sets the attribute: the grid steps in one frame
while the pane's padding ring fades under it.

**Never animate layout, and the inspector is not the exception it used to be.** It is
a column beside the terminal, so animating its width or its position reflows output
for the length of the animation — moving text somebody is in the middle of reading,
which is the one thing a terminal must never do. The same reasoning holds everywhere
it can be applied, so the rule is now general rather than one surface's carve-out: the
inspector appears and disappears, a pane drag follows the pointer with no easing, and
a toggle's knob arrives in one frame rather than sliding across its track. Colour and
opacity may change; no layout property may, and a `transform` that moves a control
counts as one even though it triggers no reflow.

An overlay's scrim fades 0 → 0.42 over 120ms and the card it covers does not fade with
it: every dialog is a child of the scrim, so fading opacity there would hold the card's
own text at partial contrast while somebody is reading it. The wash animates its colour
instead. A pending approval pulses nothing — it is amber and it stays amber. A theme
switch is instant, because a crossfade of eighteen custom properties is eighteen
simultaneous repaints and it reads as a fault rather than as a transition.

**The seam beside a running run does not move either, and the redesign asks that it
should.** The brief specifies a striped gradient scrolling on a `0.8s linear infinite`
loop — the one place in that design where something animates forever. It is refused, and
the refusal is the waiting dot's precedent rather than a fresh argument: a terminal is a
surface people read for minutes at a time with something running in it, and a perpetual
animation in the margin of what they are reading is where a loop costs most. So the state
is carried the way every state in this product is carried — the word `running` is on the
row, and the seam is the accent while that is true and the hairline when it is not.
Nothing is lost that the word was not already saying. The product's whole animation
vocabulary is two keyframes, neither of them looping, and `motion.test.ts` reads them out
of the stylesheet by name, so a third is a decision somebody makes there.

`ui/src/design/motion.test.ts` enforces all of this over the stylesheet and the call
sites; `components/accessibility.dom.test.tsx` owns the reduced-motion half.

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

**A surface line is one sentence. A settings row's clause is one clause.** Both
budgets are the measure the element is already drawn in rather than a number
somebody liked: `.surface-line` caps at **76ch**, and a line may run to two of
them — **152 characters**; a settings row caps its clause at **68ch**, and it may
run to three — **204 characters**. Three under a row rather than two because the
number is a height in disguise: the clause sits under its label with the control
top-aligned in a fixed column beside both, and at `--text-meta` and the body's
1.45 a third line already puts the label-and-clause block near three times the
height of the control it introduces. Past that the reader is reading a passage
with a button parked at its corner rather than reading a row. A `ch` is the
advance of a digit and prose runs narrower than one, so a count of characters
lands at or just inside the line count it stands for — the slack is deliberate,
because a bound that measured the resolved face would move when the font stack
did.

The bound exists because the growth is invisible one sentence at a time. Nobody
adds a paragraph to a settings panel; they add a second clause to a row that
already had one, and that clause is true and worth knowing. Thirty of those is a
document. `ui/src/design/prose.test.ts` reads both budgets off the components,
and `design-doc.test.ts` reads them back out of this page, so neither number can
drift from what shipped.

**Neither is a blanket cap, and a blanket cap would make the honesty rule fail
the build.** The approval sheet's four facts and its footer, a refusal's reason,
the Plan surface's refusal record, the Ledger's tamper-evident caveat, an empty
state's two halves, and every sentence that says what a control will write are
longer than a clause because what they carry cannot be shortened without dropping
a fact — and a product that cut one of them to fit a number would be claiming a
capability by omission. Each is exempt **by name, with its reason and one of four
categories beside it** — refusal, safety, caveat, provenance — and the passages
that may not be shortened are asserted the other way round: they have to still be
there. An exemption list with reasons is the honest form of the rule.

**An empty state is two statements: what is absent, and what to do about it.** One
statement is the apology form — "Nothing here." reports the state and offers nowhere to
go — and it was what half the call sites shipped. The model is the palette's own: *"No
matches. ⌘⏎ runs it in the focused pane."* The route is a chord where the action has one
that works from where the sentence is drawn, otherwise the name of a control on screen
beside it, otherwise the path of the file that fills the list. Never a key that nothing
dispatches, never a control that is not there, and never two routes on one screen for one
action. `docs/COMPONENTS.md`'s **Empty state** entry has the geometry and the three
routes; `ui/src/components/empty.dom.test.tsx` enumerates every site in the product and
fails on an unrecorded one.

The redesign gives those two statements a shape rather than a new rule: the absence at
16px in the page's own ink, and the way out under it at 12.5px muted. Never an icon and
never an illustration — a picture of an empty box says what the box says. They are two
class names and deliberately not a component: that test finds every empty state by reading
the literal `<div className="empty">` out of the sources and matching the prose inside it
against a recorded fragment, so a component taking the sentence as a prop would leave one
enumerated site where there are sixty, with nothing failing to say so.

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
Settings → Appearance, from one vocabulary (`ui/src/lib/disclosure.ts`) so the two
cannot come to describe a level differently. First run no longer sets it — spec 21.7
took the picker out, because a preference with a safe default is not a setup step — and
what the dialog carries instead is the level in force, where it is changed, and the same
`DISCLOSURE_READS_TODAY` sentence.

Say what a level does *today*, never only what it means. `DISCLOSURE_READS_TODAY` is
that sentence, it is on screen in Settings and in the rail's tooltip, and it names the
one surface — narrow it in the change that widens it, and not before.

## Instant rejects

Gradients · Glassmorphism · Purple-blue AI styling · Glowing orbs · Emoji · Big
rounded cards · Icons in coloured circles · Chat bubbles · Dashboard card clutter
· Looping animation · Colour as decoration · Fake feature parity · Silent disabled
controls · Body text below 12px

**Body text below 12px** is the one of those that reads as a contradiction and is
not, and the Type section is where it is settled: *body* text is the 13px rung and
the 12px secondary rung under it, and it may not go lower. 11.5px metadata, 10.5px
section labels, chips, event tags and key caps are not body text and are not
governed by this line; 10.5px is the floor for anything at all. Two rules, one about
a role and one about the scale, and `ui/src/design/type-floor.test.ts` enforces the
second over every rung and every call site.

**Colour as decoration** has a second edge that is easy to miss and is the whole of
what the rule is protecting: a colour is not a *decoration* when it is the only
statement of a state, it is the only statement — and to a screen reader it is
silence. The `.dot` this system draws beside a state word is a bare `<span>`, which
is not in the accessibility tree at all, so a `title` on one is drawn for the pointer
and for nobody else. Where the word is beside it the dot is reinforcement and the
rule is working; where a row had no word, the dot was doing the work alone. Eight of
those were found and named; the sweep, the sites judged redundant, and the reason a
source scan for this was abandoned are all in
[`ACCESSIBILITY.md`](./ACCESSIBILITY.md), which is also where the rest of this
system's accessibility position is written down — including the parts nobody has
listened to, which is most of them.

**Silent disabled controls** is the one of those that generalises, and
[`INDICATION.md`](./INDICATION.md) is where it is enforced: every asynchronous
transition in `ui/src` — each disabled control, each swallowed failure, each
debounce and poll — with what indicates it and a verdict of present, fixed, or
recorded with a reason. Add a row when you add a transition. Prefer a sentence
beside the control or a label that changes over a `title`: a browser is not
obliged to open a tooltip over a `disabled` element, so a reason that lives only
there may never reach the one reader who needs it.

**Emoji** is the one that was enforced by nobody, and two shipped for the whole
life of the product: a pin on the Thread panel's working-directory button and a
rocket in the terminal-font specimen in Settings. Both are gone, and
[`ui/src/design/emoji.test.ts`](../ui/src/design/emoji.test.ts) refuses the class
now — a scan of `ui/src` that fails on any character a platform draws as a colour
pictograph. It is a rule about *presentation*, not about Unicode's
`Extended_Pictographic` property, which also contains © ® ™ ↔ ★ ♥ ⚠ and the
dingbats this interface draws on purpose; ✓ ✕ ❯ ▾ ▸ are asserted to keep passing,
because a rule that rejects the close button is a rule somebody narrows until it
catches nothing. The replacement for an emoji is almost always a word: the pin
became `pinned`, beside the `unpin` that undoes it, for the same reason a state
reads `waiting` or `running` rather than wearing an icon.

## Fonts in the desktop app

The shipped app bundles **Geist** for the interface and **Geist Mono** for event tags
and section labels, as
`woff2` taken from `@fontsource/geist-sans` and `@fontsource/geist-mono`:
the latin subset only, upright only, Sans at 400, 500, 600 and 700 and Mono at 400 —
one face for each weight something in `ui/src` renders, and none for a weight
nothing asks for. The redesign's own stylesheet asks Google Fonts for three
weights, and 500 is one of them: it stayed absent for as long as no call site
rendered it and went in with the identity lockup, whose logotype is set at 500.
That is five `@font-face` rules, declared in
[`ui/src/design/fonts.css`](../ui/src/design/fonts.css) with the reason for each
choice written above it. The built stylesheet fetches those five files from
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
