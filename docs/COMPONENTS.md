# The component vocabulary

Every component Tervin draws, with its pinned geometry. One file, one set of numbers.

[`docs/DESIGN.md`](./DESIGN.md) is the authority on colour, type, spacing and layout; this
is the authority on *controls*, and its Components section points here rather than
repeating a value that could then drift.

**What this file describes is being replaced, and it says so while that is happening.** The
vocabulary from phase 2 on is the Glow library under `ui/src/design/glow/`, and all of it is
built: twenty-one components, twelve primitives and nine composites, each with a dom test
of every state the design draws for it, documented in the section below before the vocabulary
they replace. The surface vocabulary of
[`ui/src/surfaces/specs/Surface.tsx`](../ui/src/surfaces/specs/Surface.tsx), the header, the
filter chip, the data table and the rows below it, is retired as phase 2c re-composes each of
its readers, and what is left of it moved into the Specs folder in phase 3 because Specs is
its only reader. Nothing here is stale on that account: every number below is one the stylesheet holds
and a test reads back today, and the legacy set is what the product draws right now, because
no Glow component is mounted anywhere until phase 2b puts the first one on a surface. What the
notice buys is the thing a reader would otherwise have to guess, which is whether to build a
new surface out of these. Build it out of the Glow set.

**The numbers here are enforced, not published.** `ui/src/design/components.test.ts` reads
them out of `ui/src/design/base.css` and fails when they move; it also fails on a control
height written anywhere in `ui/src` outside the pinned set.
`ui/src/components/components.dom.test.tsx` renders each component once under each chrome
and asserts none branches on which chrome is in force — with two regions cut out of that
comparison, both in Settings → Appearance, the one surface whose *subject* is the chrome:
the chrome picker's pressed state and the terminal-palette previews, which are deliberately
drawn on the well each chrome actually paints. Both exclusions carry a companion assertion
that the region is genuinely there and genuinely chrome-dependent.

The overlay has a pair of its own, because it is the surface every dialog draws:
`ui/src/design/overlays.test.ts` walks the sources and the stylesheet, and
`ui/src/components/overlays.dom.test.tsx` mounts eleven dialogs under each chrome and reads
the fill, the corner and the shadow back through the cascade — so a card that wears the
class and then beats it inline fails there rather than in a screenshot nobody takes. The
source walk is a floor and catches every card; the mounted set is enumerated by hand and a
dialog can be added to the product without being added to it, so the two are read together
or neither means what it says. An entry may carry a third member that opens it, for a
component whose card exists only while it is open — the application menu — so the card being
measured is the one a person sees.

---

## The two rules that are not geometry

**A state reads as a word.** `waiting`, `running`, `done`, `failed`, `paused` — the chip
carries the word and the colour reinforces it. An icon never replaces a state word, and a
dense row is exactly where the temptation is: a column of glyphs looks tidier and says
nothing to anyone who has not already learned the legend. `.dot` beside a chip is a marker,
not a substitute.

**A secret value is never rendered.** The permission card shows
`sqlx migrate run --database-url $DATABASE_URL` — the variable name, never its contents.
The command is drawn exactly as the runtime sent it, and there is no code path in either
rendering that could resolve an environment variable even if somebody wanted one. This is a
*component* rule because the component is where it gets violated: the plausible, well-meant
change is to expand the variable so the reader can see what will really run, and it puts a
credential on screen and into every screenshot of that screen.

---

## The Glow library

Twenty-two components in [`ui/src/design/glow/`](../ui/src/design/glow/), drawn from
`Components.dc.html`, which is the pixel authority for components, and from
`Tervin.dc.html` for the two that are surfaces' furniture rather than controls: the graph
and the run timeline. There were twenty-four, and the other two pieces of furniture were the
rail and the top bar: spec 048 phase 2 deleted both with the frame they drew, and what
replaced them is the sidebar under [The shell](#the-shell), which is built on shadcn/ui
rather than on this library. They are the vocabulary every surface from
phase 2 on is composed out of, until that spec redraws it; everything below this section is the set they replace, kept
while its readers are re-composed one at a time.

Twelve are **primitives**, which is a control or a mark a reader acts on directly: Panel,
Card, Pill, Chip, Button, Segmented, Toggle, Field, Kebab, Empty, Bar, Sparkline. Nine are
**composites**, which are made of the primitives and of layout: Select, Modal, Toast, Table,
Tabs, StatChip, Graph, Timeline, Chart. DiffView was the tenth until spec 048 phase 5 redrew
it in `design/tervin/`, below. The split is a reading aid
rather than a rule, and it holds in one direction only: a composite may use a primitive and
no primitive imports a composite.

Five rules hold over all twenty-one of those components, the twelve primitives and the
nine composites named above, and each has a test rather than a paragraph. Two of the
exceptions they enumerate are the rail's, its icon slot and its asymmetric corner: the
component is deleted and its rules are still in `glow.css`, so the scans still count them.

- **Every colour is a `--tervin-*` token or a `color-mix` of one.** No hex, no `rgb()`, no
  literal in any `.tsx` beside the sheet.
  `writes_no_colour_literal_in_the_stylesheet_or_in_any_component_beside_it` scans the
  directory. That is what keeps a component from ever asking which chrome it is in. There is
  exactly one prop in the library that carries a colour value, `Select`'s `colour`, and it
  is a provider's brand hue rather than a chrome's: its entry argues it.
- **Every height is a rung** except nine, which are enumerated with their arguments in
  `reads_a_rung_for_every_height_but_the_nine_that_are_not_control_heights`. Two are the
  switch's 22px track and the 24px square a bare glyph is aimed at; two more are squares a
  glyph sits in, the select's provider tile and the rail's icon slot; two are panels above
  the scale rather than controls, the stat chip's 96 and the chart's 120; and three are named
  properties drawn in more than one place, `--glow-row-h` at 48, `--glow-badge-h` at 40 and
  `--glow-list-row-h` at 40. None of the nine is a control height, and the scan has a floor
  at 20 and no ceiling: the two panels sat above the old one and outside the enumeration at
  the same time, which is the state the check exists to prevent.
- **Every corner is one of the five role tokens** except thirteen graphics corners, held the
  same way by `reads_a_role_token_for_every_corner_but_the_graphics_that_are_not_surfaces`:
  the switch track's 11 (half its own height), two 50% circles, four 3px halves of a 6px
  track, five 2px capsules on the thinnest marks in the library, and the rail's asymmetric
  `0 2px 2px 0`, which is flush to the panel's edge so only the two corners inside it are
  rounded.
- **A disabled control renders its reason as text beside itself**, in
  `<span class="glow-reason">` at 11.5px amber, never as a `title`. Every component that can
  be disabled asserts both halves: the text is there and the tooltip is not. A Select row is
  the one place the reason is per *offer* rather than per control, because
  "codex not found on PATH" is true of one row and false of the four around it.
- **A one-shot enter belongs to the component that enters.** `base.css` declares the three
  loops and `fade-in`, because a loop's period is a system-wide decision and every enter in
  the product collapses to that one fade; `glow.css` declares the five keyframes the
  composites move with, and a `prefers-reduced-motion` block replacing each of them by name.
  `every_keyframe_is_named_with_the_rule_that_reads_it_and_the_rule_that_stops_it` reads
  both sheets through a real CSSOM and prints the pairing.

Gradient, glow and the loop keyframes are read only from the selectors `design/live.ts`
names, which is what `design/chrome.test.ts` and `design/motion.test.ts` hold over
`glow.css`. Three elements carry the gradient at rest: the primary button, the mark, and the
criteria bar's fill, whose class the run timeline's elapsed portion also wears because it is
the same claim about the same kind of element.

### Panel: `.glow-panel`

`Panel({ elevation?: 0|1|2|3, glass?, className?, children })`. Radius **12**
(`--radius-panel`), 1px `--tervin-glass-border`, `--tervin-glass` fill. Elevation 0 is the
absence of a shadow and wears no class; 1, 2 and 3 wear `.is-elevated-1..3` and read the
chrome's three rungs. `glass` adds `backdrop-filter` and is opt-in because blur over the
flat page shows nothing and still costs a compositing layer.
`panel.dom.test.tsx`: 5 tests.

### Card: `.glow-card`

`Card({ state?, disabledReason?, onKebab?, children })`. Radius **10** (`--radius-card`),
**16** padding (`--sp-7`), glass with the blur always on, elevation 1 at rest and 2 under
the pointer with the border going 1px → 1.5px. `.is-running` is a cyan edge at 38% with a
hairline ring of the same colour at 12% and elevation 1 restated under it, `.is-waiting` the
same shape in amber. The ring is not the glow: `--tervin-glow-cyan` is a 24px bloom at 35%
and belongs to the pill, and a single-value `box-shadow` would replace the card's resting
elevation so the one card that is doing something would be the one casting no shadow.
`.is-selected` and
`:focus-visible` a 2px violet ring at 40% at offset 2, `.is-disabled` 0.5 opacity. Focusable
at `tabindex=0` so the design's Focus swatch is reachable at all; not focusable and no kebab
while disabled, because a menu of actions that will not run is worse than none.
`card.dom.test.tsx`: 12 tests.

### Pill: `.glow-pill`

`Pill({ state, label, live?, register? })`. Height **20** (`--h-20`), radius **6**, 11.5px at 500, a 6px
`aria-hidden` dot and the word, always. **Ten** states across six colours: running and
approved cyan, waiting and clarifying amber, done green, failed red, paused / held / draft
grey, executing violet. The design's `V.pills` has eleven rows and this has ten states,
which is not one missing: `done` appears in that table twice, once for a task and once for
a spec, and both draw the same word in the same green. The fill is the state colour at
**7.8%** and the border at **35%**, which are the alpha bytes of the design's own
`color + "14"` and `color + "59"` read as the eight-digit hex they are. Three of the ten
glow and pulse at 1.6s (running, waiting, executing) and the component marks those with
`data-live`, because `.is-executing` is not one of the eight live-state selectors and a glow
keyed on it alone would be invisible to the scan that holds the rule.
**`register` is the design's second type register and not a correction of the first.**
`Components.dc.html:72` and `Tervin.dc.html:142`, the component sheet and the Board's own
card, draw this pill in the interface face at 11.5px in sentence case over the 7.8% tint;
`Tervin.dc.html:178`, `:225`, `:295`, `:311` and `:342` — the Threads card, the Block
header, the Agents row and the dock's two Live pills — draw the same box in the chrome's
mono at **10.5** (`--text-chip`), uppercase, tracked **0.06em**, inset `0 --dc-2` (7), gapped
`--dc-1` (5) and with **no fill at all**. The design has two pills, so the component has two
registers: `sentence` is the default and is what five surfaces are composed against, and a
caller asks for `machine`. The glow and the pulse stay the state's business in either.
`pill.dom.test.tsx`: 16 tests, one per state plus the live set, the caller's own word,
the two registers and a non-vacuity check against the union.

### Chip: `.glow-chip`

`Chip({ kind, label, title?, selected?, badge?, live?, sparkline?, onPress? })`. `title` is
drawn only on the two pressable kinds, because a tooltip on a label nobody can reach is a
sentence with no reader. A filter's `badge` is a number beside a word rather than the stat
chip's amber disc, which is `.glow-chip.is-filter .glow-chip-badge`. Filter and stat at
**28** (`--h-28`), 11.5px; runtime and key tags at **20** (`--h-20`) in the chrome's mono at
10.5px, uppercase, 0.06em. Filter and stat are `<button>`; the two tags are `<span>`, because
a tag rendered as a button is a focus stop that does nothing. Chosen is the gradient fill with
`--tervin-accent-ink` as the label. A stat chip's badge is tinted amber and glows only while
`live`. `chip.dom.test.tsx`: 10 tests.

### Button: `.glow-button`

`Button({ variant, size?, disabled?, disabledReason?, label?, title?, pressed?, expanded?,
controls?, describedBy?, shrink?, testId?, onClick, children })`. `expanded` and `controls`
are a union and not two optional props, so one without the other does not compile: an
`aria-expanded` with no id naming what it expands is a claim a reader cannot follow. The
runtime keeps its guard beside the type, because a caller who casts to `ButtonProps` is past
the union and still may not put an `aria-controls` on a button that discloses nothing;
`button.dom.test.tsx` holds both halves, the type refusal with a `@ts-expect-error` and the
guard with a render. Four rungs by role: band **28** at `--sp-3` and the metadata
type rung, inline **32** at 11px padding, form **36** at 16, modal **44** at 22, all radius
**8**. **Band exists because two chrome bands in this product are 28 tall**: the status bar
that was under the terminal well, whose controls are now at the right end of the tab band, and the keyboard hint bar, and 32 is clipped by the `overflow:
hidden` that keeps such a band off the terminal; the alternative was the filter chip, which is
a chip, takes no pressed state, and would read as a filter. `aria-pressed` takes the same lift
`base.css` gives `.btn`, and never the accent: every toggle here carries the state in its own
label. `title`, `pressed`, `describedBy` and `testId` pass straight through, each because the
shell needed it and none of them a style decision.
12.5px at 500, and 600 on the primary. Primary is the gradient fill with the violet glow at
rest (`.is-primary` is one of the three at-rest gradient carriers), hovering to
`brightness(1.08)` and pressing to `scale(0.98)`; disabled it goes to a grey fill at full
opacity rather than dimming, because a gradient at 40% is still a gradient. Ghost is a 1px
`--tervin-line` border hovering to the panel at 40%, disabled at 0.4. The reason is joined to
the control with `aria-describedby` and its id is per instance. `label` is the accessible name
for a button whose child is a glyph, which the run timeline's transport is the library's
first of; it is optional and must stay so, because an `aria-label` beside visible words
replaces what the reader sees with what the author wrote. **`shrink` is the one exception to
`flex: 0 0 auto`**, off by default and adding `is-shrinkable` with `min-width: 0`: a label
that wrapped inside a 28px control would be worse than a row that overflows, and what earns
the exception is a control whose content is a *name* (a branch, a profile, a model) where
an ellipsis is honest and the alternative was the top bar drawn past the window's right edge.
`design/columns.test.ts` measured the bar's floor on exactly that distinction; the bar was
removed by spec 048 phase 2, and the chips that carry such names are in the Terminal's tab band.
`expanded` with `controls` is the disclosure pair, and it is deliberately not `pressed`: a
toggle is a control with two positions and a disclosure is a control that reveals
something, and Settings files eight sections behind one of these each.
**`danger` is the third variant and is a vocabulary decision rather than a value.** The same
rung, the same 600, with `--tervin-red` where the gradient was and **no glow**, for a press
that stops something already under way: `Tervin.dc.html:626-637` turns the composer's Send
into a red Stop on the same square, and the colour is what says the press no longer does
what it did a moment ago. Its ink is `--tervin-bg` and not `--tervin-accent-ink`, because
each chrome picks its red to read against its own page while `accent-ink` answers for the
*accent* and is white under Graphite. Hover, press and disabled are the primary's, because
the two are one control with two fills. It is not "a button about a destructive thing" —
`.glow-kebab-row.is-danger` is that and stays a word in red, since a menu with one shouting
row is a menu you misread. `button.dom.test.tsx`: 22 tests.

### Segmented: `.glow-segmented`

`Segmented({ options, value, onChange, size?, disabled?, disabledReason? })`. Two rungs by
role, the way `Button`'s four are: `form` **36** at radius **8** with 12.5px labels is the
default and is what Settings and the launch modal's isolation picker are; `chip` is **28**
(`--h-28`) at radius **6** (`--radius-chip`) with 11.5px labels, which is the design's own
figure for this control inside a band — `Tervin.dc.html:255` for the composer's route toggle
and `:314` for the dock's view switch. All three values move together, because a 28px control
at the button corner is a squashed form control and one whose label is still at the control
type rung is the largest text in a row of metadata. `overflow: hidden` so the chosen option's
fill reaches the group's corner. Chosen is the gradient fill; the focus ring goes to
`outline-offset: -2px` because the group clips it. An option with `unmet` renders **the reason
on its own face** at 10.5px amber, keeps its own name in `aria-label`, and is not selectable —
and keeps that smaller rung at the band size too, which is what the `:not(.is-unmet)` in the
chip rule is for: that label is a sentence rather than a word. `tablist` / `tab`, not a radio
group. `segmented.dom.test.tsx`: 10 tests.

### Toggle: `.glow-toggle`

`Toggle({ on, onChange, label, describedBy?, disabled?, disabledReason? })`. `describedBy`
points at the sentence a settings row draws beside the switch, because an explanation
belongs in a description rather than in the name a rotor lists. A **40 by 22** track with a
**16px** thumb at `top: 3px; left: 3px`, moved by `transform: translateX(18px)` over
`--motion-modal-in` (180ms). On is the gradient track with the violet glow on the thumb.
`role="switch"` with `aria-checked`; the class is `.is-selected` rather than `.is-on`,
because the live-state vocabulary is closed at three and on is the chosen one of two
positions. A `<button>` and not a checkbox, so the thumb can be `::after`. `describedBy` is
`Button`'s prop of the same name and is here for the same reason: a settings row draws the
sentence saying what a switch costs, and an explanation belongs in a description rather
than in the name a rotor lists. A disabled switch's own reason outranks it.
`toggle.dom.test.tsx`: 10 tests.

### Field: `.glow-field`

`Field({ label, value, onChange, kind, state?, note?, placeholder?, spellCheck?,
autoComplete?, testId?, onKeyDown? })`. `spellCheck` and `autoComplete` are the browser's
own helpers turned off where the content is not prose, and both are off by the call site
asking rather than by this component deciding for every caller. Height **36**, radius **8**, 11px
padding, the chrome's mono at 12.5. `resolved` shows the caller's already-masked note in
green mono; `unset` shows "not set in your environment" in red with a red edge at 40%.
**A secret field holds the name of an environment variable and never a value**, and there is
no code path here that could resolve one. `type` stays `text` even for a secret name: the
name is not the secret. The mono face is the secret name's alone: an ordinary `text` field
stays in the interface face, because mono is what says *a program will look this up*.
`placeholder`, `testId` and `onKeyDown` pass through, and the first of them is never the
name: a placeholder disappears the moment somebody types, so `label` stays required.
`field.dom.test.tsx`: 14 tests.

### Kebab: `.glow-kebab`

`Kebab({ items, disabledReason?, trigger?, triggerLabel?, footer? })`. A **24px** hit
target opening a **240px** sheet at radius **10** with elevation 3, glass, and `fade-in`
over 120ms. Rows are **32** (`--h-32`) at 12.5px with a hairline between them, a chord at
the right in mono 10.5, and a destructive row in red. **The first disabled row's reason is
in the menu's footer**, not beside the row, because a row is 32px of a 240px sheet with
nowhere beside it, and `aria-describedby` joins the two. Escape closes it from the menu as
well as from the trigger, and puts the keyboard back on the trigger.

**The sheet is out of flow, against a `.glow-kebab-wrap` that paints nothing.** In flow it
was a 240px block that pushed a table row apart and would have made the command bar taller
than the one height no surface may change. `trigger` puts something other than the glyph in
the button, since the shell's identity is this menu behind an avatar and a name, and it gives
way, `flex: 0 1 auto`, because a person's name is a string nobody can bound; `triggerLabel`
names it. `footer` is a line at the foot about the *menu* rather than about a row, which is
where a build that ships through no installer says which build it is, and it is drawn under
the disabled row's reason rather than above it.

**`role="menu"` is a promise about the keyboard, and the sheet keeps it.** A roving tabindex:
exactly one row in the tab order, ArrowDown and ArrowUp between rows wrapping at both ends,
Home and End to the first and last, Escape closing and putting the keyboard back on the
trigger. Opening from the keyboard lands on the first row, which is Enter, Space or ArrowDown
on the trigger; opening with a pointer moves nothing, which is the platform's behaviour. The
walk **skips disabled rows and has no choice**: the refusal is the native `disabled`
attribute, so the browser will not focus them. What that costs is that a reader walking with
the arrows never hears a dimmed row's `aria-describedby`, and what pays for it is that the
reason for those rows is the sheet's own footer, on screen the whole time the rows are.
`kebab.dom.test.tsx`: 22 tests.

### Empty: `.empty` plus `.glow-empty-absent` / `.glow-empty-route`

`Empty({ absent, route, children? })`. The absence at **15/600**, an optional sentence, and
the route beneath at 12.5 in `--tervin-ink-2`. `route` is a union of three, which is what
makes an empty state with no way out unwritable: a `chord` prints the reader's own binding
through `Shortcut` and carries the noun phrase for when the action is unbound, a `control`
draws a ghost button, and a `path` names a file and carries the `because` that says why
there is no control. It draws `<div class="empty">` deliberately, so every site built from
it stays inside `components/empty.dom.test.tsx`'s product-wide census.
`empty.dom.test.tsx`: 8 tests.

### Bar: `.glow-bar`

`Bar({ met, written })`. A **6px** track at radius 3 with the gradient fill and the
percentage above it, right-aligned, in mono 11.5. **With no criteria written it draws no
track at all and says "no acceptance criteria written"** in the same muted mono at the meta
rung, with no `title`: a track at 0% is a picture of a measurement that does not exist, and
drawing nothing at all makes a card with no meter and a card whose meter has not loaded look
identical. That is where the design file's own fourth swatch, a track labelled "no
criteria", is not followed. It is the one bar in the product, and `docs/INDICATION.md` §8
argues the exemption: both halves of the fraction are things a person typed into a spec.
`aria-valuemax` is the criteria count and
not 100. `bar.dom.test.tsx`: 8 tests.

### Sparkline: `.glow-sparkline`

`Sparkline({ series, width, height, colour, gradient?, filled? })`. An SVG path built by
`sparkline-path.ts`, which is `Components.dc.html` line 302 ported verbatim and checked
against the design file's own twelve-point sample at 88 by 26. `filled` adds the closed area
under it at `fill-opacity: 0.28`. **A `null` series, or one shorter than two, renders the
words "no tokens reported"** rather than a flat line: an absent series and a series of
zeroes are different facts. `colour` is a token reference, never a literal, and `gradient`
is two of them: an SVG stroke cannot take a CSS gradient string, so a caller that wants a
blend gets a `<linearGradient>` declared in the element, with an id per instance because a
paint server is addressed across the whole document. The area keeps the flat `colour` even
then, since a fill and a stroke from one paint server are the same colour at the same x.
`sparkline.dom.test.tsx`: 8 tests, four of them about the ported path.

### Icons: `icons.tsx`

Twenty-six inline SVG glyphs and one character, taken from `Tervin.dc.html`'s `RAIL` and
`ROLES` tables and the header's own glyphs. Twelve surface icons, five role icons and the
warning triangle sit in a 24-unit box at a 1.6 stroke; **two of the twelve are Tervin's own**,
the design's `RAIL` table has ten and its `DEEP` list names History and Debug with no glyph
beside them, and the Glow rail drew all twelve rather than ten and a footnote until spec 048 phase 2 deleted it. The sidebar that replaced it reads none of these: its glyphs are Lucide's, in `shell/nav-icons.ts`. The eight chrome glyphs (bell,
branch, plus, close, chevron, search, play, pause) sit in a 16-unit box at the weight the
design gives each. Every one is `aria-hidden`,
because an icon never stands in for a word, and every one draws in `currentColor`, because a
role's colour is `.glow-role-<id>` rather than an attribute. `IconKebab` is the character
`⋮` in a fixed 14px slot: the design draws the affordance twice and this is the one the
component sheet uses, and neither bundled face has the glyph.

**`RoleTile` is the same five role glyphs in the tile the design actually draws.**
`Tervin.dc.html:176`, `:221` and `:247` all draw a role as a **24** square at a **7px**
corner filled with the role's own colour, holding a **14px** glyph at stroke **2** punched
out of the fill — `RoleIcon`'s bare stroked glyph was what the product drew everywhere.
One component and not three call-site styles, because the design draws it three times. The
fill is `currentColor`, so the colour still arrives as `.glow-role-<id>`, and `> svg`
outranks that class on the same element, which is the whole mechanism: the glyph is the hole
rather than a mark on the tile. The hole is `--tervin-well` and not `--tervin-accent-ink`,
which is the design's own `#0A0B0F` under Glow but is white under Graphite and near-white
under Paper: the five role colours are the same five literals under all three chromes, so
the ink that reads on them does not vary either, and the well is the only token in the set
that is near-black everywhere — `.block-card-avatar` in `base.css` is the same tile inside a
terminal row and reached the same answer. Neither the 24 nor the 7 reads a rung, and both
are enumerated in `design/components.test.ts` as a shape rather than a surface; the 24px box
is one rule shared with `.glow-rail-icon`. `roletile.dom.test.tsx`: 11 tests.

No icon package is added. `lucide-react` is permitted and nothing here needs it.

### Select: `.glow-select`

`Select({ groups, value, onChange, placeholder, searchable?, label?, title?, size? })`. `label`
names the question the picker answers and `title` carries the scope's full meaning where the
closed field abbreviates it; they are different strings on purpose, because writing one into
the other announces the control as its own current value. Two rungs, and only the **closed
field** moves: `field` is the default **44** and `chip` is **28** (`--h-28`) at the chip
corner with 11.5px, which is `Tervin.dc.html:259`'s inline model control — a 44px field in a
composer's own band is the tallest thing in it by 16px. The open list is one size wherever it
was opened from, because a list somebody is choosing from is scanned in one pass. A **44** field
(`--h-44`) with a 22px provider tile and the icon set's chevron, turned 180 while open over
`--motion-fast`; the open list is radius 8 (`--radius-button`), elevation 3, glass, with the
accent at **35%** on its edge and at **50%** on the field's while it is open. Group headings
are the chrome's mono at 10.5px uppercase with 0.06em; a row is `--glow-list-row-h` (**40**)
at least, and the chosen one is the accent at **14%** under
`[aria-selected="true"]`. **An unavailable row is drawn, greyed to 0.45, and not
selectable**, with its reason in red in the slot the runtime would have had: hiding what
Tervin could not offer sends somebody to reinstall a runtime that is already there. It is
`aria-disabled` rather than `disabled`, and the two are not the same refusal: a `disabled`
button is out of the tab order, so a screen reader in focus mode never lands on the row and
the sentence at its right is never heard. So the arrows walk **every** row and Enter chooses
only a selectable one, which keeps "reachable" and "selectable" two different things; the
row's name is the model and its description is whatever is at its right, joined by
`aria-describedby`. The list also answers Escape, which closes it and puts the keyboard back
on the field, a press anywhere outside it, and Home and End, which it leaves to the caret
while the filter box has the keyboard: both keys natively move the insertion point, and a
list that took them would leave somebody who mistyped a model's name unable to get back to
the start of what they typed. The arrows are the other way round, because entering the list
from the search box is what a reader expects of every combobox. The runtime line under the
field is the caller's, because a resolved path is a fact only the surface has. `colour` is the one colour value in the library and it is the provider's brand
hue, written to a `background` and never composited: a chrome may not restyle somebody
else's mark. `select.dom.test.tsx`: 22 tests.

### Modal: `.glow-modal`

`Modal({ open, title, subtitle?, onClose, returnFocusTo, children, footer })`. **560** wide,
radius **16** (`--radius-modal`), elevation 3, glass, the accent at 35% on its edge, centred
with `inset: 0; margin: auto` so that no element sits between the scrim and the card. Enter
is `glow-modal-in` over `--motion-modal-in` (**180**), scale 0.96 to 1 with opacity; exit is
`glow-modal-out` over `--motion-modal-out` (**140**), and the card stays in the tree for
that long, which is what `MODAL_EXIT_MS` in `exit-timing.ts` is for. **The scrim is
`base.css`'s `.overlay-scrim`**, so the wash and its fade are the product's one recipe;
`.glow-modal` is the second *card* the product has, and `design/overlays.test.ts` names both
rather than counting one. Tab is contained by `lib/focustrap.ts`'s `containTab` and the
keyboard is returned to `returnFocusTo` when the exit finishes, not when `open` flips.
`modal.dom.test.tsx`: 13 tests.

### Toast: `.glow-toast`

`Toast({ tone, text, leaving?, action?, onHold?, onRelease? })`. **44** at least
(`--h-44`), radius 10, elevation 3, glass, with the tone at **35%** on the edge and on a 6px
dot, and no fill: a coloured strip across the bottom of the window is what this must not
become. Four tones, `info` cyan, `good` green, `warn` amber, `bad` red, each one local
property. One ghost action at **28** (`--h-28`) and no close control, because a toast takes
itself away. Enter `glow-toast-in` over `--motion-toast-in` (**240**), a rise of 8px with
opacity; exit `glow-toast-out` over `--motion-toast-out` (**200**). `role="status"` and not
`alert`, which interrupts. The list lives in the store: `ui/src/lib/toasts.ts` holds the
slice, the dwell is `lib/dwell.ts`'s one rule for every sentence Tervin raises by itself,
and hovering stops the clock. An action may carry a `testId`, which is the one stable name
a harness can dismiss a standing notice by: the e2e helpers read `notice-dismiss` rather than
the label, and the name went missing when the notice became a `Toast`.
`toast.dom.test.tsx`: 9 tests; `lib/toasts.test.ts`: 11.

### Table: `.glow-table` / `.glow-row` / `.glow-cell`

`Table({ columns, children, label, layout?, id? })`,
`Row({ state?, selected?, title?, onClick?, children })`, `Cell({ numeric?, children })`.
`layout="fixed"` is for a table whose rows arrive over time, where automatic layout moves
every column the moment a longer value lands; `id` is for a table a disclosure names in its
`aria-controls`. A `Row`'s `selected` is a fact separate from its `state`, and its `title` is
where the whole of a path the cells clipped stays in reach. Real `<table>` elements with `scope="col"` headings, not a
grid of `<div>`s with roles written on it. Rows are `--glow-row-h` (**48**) with a
`--tervin-hairline` separator and **no zebra**: alternating fills cost a second background
that every state tint then has to sit on. `.glow-row.is-waiting` is amber at **4%**, far
under the pill's 7.8%, because the same alpha across a whole row reads as a highlight
somebody applied. A numeric cell is the chrome's mono at 11.5px with `tabular-nums`. A row
with an `onClick` gains `tabindex` and answers Return and Space; one without gains neither.
`table.dom.test.tsx`: 11 tests.

`selected` writes `aria-selected` and the shared selection edge; `title` keeps a truncated
path available in full. Review's mounted layout tests hold both on real table rows.

### Tabs: `.glow-tabs`

`Tabs({ items, value, onChange })`. Tabs are **32** (`--h-32`) with **16** of padding
(`--sp-7`), and **one underline slides** rather than one per tab fading: 2px, radius 2, 4px
below the strip, moved by `transform` over `--motion-underline` (**200**). The box is
measured from the selected tab in a layout effect and re-measured by a `ResizeObserver`,
because no CSS knows how wide a word is. The bar is the strip's **last child** and the rule
that paints it is `.glow-tab[aria-selected="true"] ~ .glow-tabs-underline`: a sibling
combinator only looks forwards, and the selector is what makes the gradient legal under
`design/chrome.test.ts` rather than an exception to it. `role="tablist"` with one tab stop
and the arrows moving inside it, wrapping at both ends, and the keyboard goes with the
selection: under roving tabindex the tab that was current becomes `tabIndex -1` the moment it
moves, so a strip that left focus behind would park the keyboard on an element that is no
longer a stop. A badge is neutral, not the rail's amber. `tabs.dom.test.tsx`: 10 tests.

### Rail and TopBar: removed

`Rail` and `TopBar` were the eleventh and twelfth composites, and spec 048 phase 2 deleted
both components and their tests, `rail.dom.test.tsx` and `topbar.dom.test.tsx`. The rail was
the 64 or 220 column of surfaces with a More disclosure in its own column; the top bar was
the 56px `role="banner"` band of three slots. **What replaced them is one sidebar**,
`shell/Sidebar.tsx`, on the vendored shadcn Sidebar in `ui/src/components/ui/`, described
under [The shell](#the-shell): there is no band across the top of the window, and the
`banner` landmark went with it. The `.glow-rail` and `.glow-topbar` rules are still in
`glow.css` with no component wearing them, which is why `design/columns.test.ts` and
`design/accent.test.ts` still measure them.

### StatChip: `.glow-stat`

`StatChip({ value, label, series?, tone, live? })`. **96** tall and **240** wide at the
least, neither of them a control height. A `--glow-badge-h` (**40**) disc tinted to the
tone at **14%**, with the count inside it at **24/600** in tabular mono so a change from 9
to 10 does not move the label; a 12px muted label; and a **60 by 24** sparkline at the right
edge drawing in the tone through `currentColor`. **The badge glows only while the count is
live, and only three tones can be live at all**: three glow tokens exist because the design
blooms three states and all three are things happening now, so `live` is accepted beside
`cyan`, `amber` and `violet` and is a compile error beside `green` and `neutral`. An absent
`series` prop draws no slot; `null` draws the words. `statchip.dom.test.tsx`: 7 tests.

### Graph: `.glow-graph`

`Graph({ view, nodes, edges, clusters, live, activity, onNodeClick, onResetView, controls? })` over
`layoutGraph()` in `graph-layout.ts`. Nodes are **56** idle and **60** while running or
waiting, tinted from the role at **15%** of `currentColor` with a 1px ring, or the state
colour at 2px with a 10px bloom at 67%; clusters are dashed boxes dagre returns rather than
rectangles drawn over the answer.

**`view` changes the layout and not only the caption.** A cluster is a Spec, and section 8
puts Threads under one Spec in a labelled box and gives the Roles view no boxes at all,
because a node there is a role with a task count on it and a role belongs to no Spec. So
`roles` drops the clusters, and a caller that switched the view without also clearing its
Threads-view clusters gets the right picture rather than roles boxed under Specs they are
not in.

**Three departures from the two authorities, each recorded at its rule.** The design prompt
asks for a 2px *gradient* ring while active; `stroke` takes a paint and a CSS gradient is not
one, so a gradient ring needs an SVG `<linearGradient>` def, which has to be unique in the
document and is therefore a page-level concern, and the design file itself strokes the active
state in a single colour. The bloom the design file draws **is** kept, as
`filter: drop-shadow(0 0 10px …)` rather than a `box-shadow`, because a shadow follows the
element's box and a `box-shadow` on a circle is a glowing square; that rules the three glow
tokens out on their own terms, since each is a complete `box-shadow` value, so the colour is
a `color-mix` of a token. `design/chrome.test.ts` reads `drop-shadow` beside `box-shadow` for
exactly this: the one glow in the product that has to be a filter was the one glow that scan
could not see. And a node springs in with `glow-node-in` over `--motion-node` (**320**),
where **the design asks for a spring with damping 0.7 and CSS has no spring**:
`cubic-bezier(0.34, 1.56, 0.64, 1)` is a fixed curve whose control point above 1 overshoots
once and settles, which is the closest honest thing, and it is one overshoot rather than a
decaying series of them.

**An edge is drawn only where a handoff was recorded**: nothing is inferred from a shape, a
`setEdge` naming an unknown node is dropped rather than conjuring one, and a live edge takes
`edge-flow` at 1.2s under `[data-live]`. The canvas is `role="group"` and not `role="img"`,
because an image has presentational children and would have stripped the role and the name
off every node inside it. SVG to **200** nodes; the canvas path is measured and built in
phase 5, and `SVG_NODE_CEILING` records the figure without switching on it.
**Two ruled bands, and the second is why `controls` exists.** `Tervin.dc.html:309-318` gives
this panel a **44** head with its name and its Live pill, and a **36** (`--h-36`) control band
under it, inset `--sp-5` and ruled off the canvas, holding what a reader can do to the picture
with Reset view pushed right. The dock drew its half of that as a free row *above* the whole
panel — no height, no rule, no ground — standing on a picture that had all three. The band is
drawn here rather than by the caller because it sits between this component's own two children,
and a ruled row above a head that is already ruled is two rules where the design has one. It is
drawn whether or not a caller passes anything, because Reset view lives in it: a conditional
band would move that control the moment a dock stopped passing a switch. The head's Live pill
takes the machine register, which is the one the Terminal artboard sets every status in.
`graph.dom.test.tsx`: 21 tests; `graph-layout.test.ts`: 12, two of them determinism.

### Timeline: `.glow-timeline`

`Timeline({ events, position, onScrub, playing, onPlayPause, speed, onSpeed, live, onLive,
stamp, ticks })`. A `--glow-row-h` (**48**) track holding a 3px rule, one dot per stored
event in five kinds, and a playhead. The elapsed portion wears `.glow-bar-fill`, which is
the criteria meter's class and the one selector allowed to carry the gradient at rest. **The
playhead moves by `transform` on a carriage that spans the track**, because a percentage
transform is a percentage of the translated element's own width and the playhead is 2px
wide. It is a `role="slider"`, which is why `Timeline.tsx` is the second named exemption in
`no_component_outside_the_criteria_meter_renders_a_bar_element`, for the current-value
attribute alone. **Every dot is `role="img"` with a name**, the rarer of the two answers
`design/dots.test.ts` accepts, because an event on a 48px track has no word beside it.
Transport is two 32px ghost buttons and a Live-or-Scrubbed status pill. **The track clips**
(`overflow: clip`, which is not a scroll container), because that carriage is as wide as the
track and is translated by up to a track width; every mark on it is inset by the same
percentage of its own width that positions it, so nothing is drawn outside the box the clip
cuts at. `timeline.dom.test.tsx`: 15 tests.

### Chart: `.glow-chart`

`Chart({ kind, unit, range, series | bars })`. A line chart at **300 by 100** with three
unlabelled quarter rules, drawn through `sparkline-path.ts` so a chart and the sparkline of
the same numbers cannot disagree; or bar rows with a 6px track at radius 3, each carrying
its **count as text** beside the length. The unit and the range are on the chart, because a
chart whose unit is in a caption elsewhere gets screenshotted without it. **An empty series
says "No data yet. This series starts once a runtime reports it." in a 120px box the size of
the chart it will be replaced by**, so a surface does not reflow when the first point
arrives; a one-point series takes the same path, because the design's own arithmetic divides
by `n - 1`. This is not the bar `docs/INDICATION.md` refuses and carries none of its marks.
`chart.dom.test.tsx`: 11 tests.

### DiffView: `design/tervin/DiffView.tsx`

`DiffView({ hunks })`, over the `Hunk` values `git_diff` returns, unchanged. Spec 048 phase 5
redrew it from `design/screens/Review.html` and retired the Glow one. One row per line on a
grid of **44px 44px 22px minmax(0,1fr)**: the old number, the new number, the sign, the text,
in the terminal's mono face at **13px** with a 1.6 line height. Numbers are right-aligned in
`--terminal-muted` with **10px** right padding. A removed line reads `−` on `--del`, an added
one `+` on `--add`, so the sign says what the tint says. A hunk's `@@` line is drawn as git
writes it, a one-line range without its count. **The container sits on `--terminal`**, because
a diff is somebody's source, read the way a program's output is read. Lines do not wrap: the
diff scrolls sideways inside its own box above a **560px** floor. `design/columns.test.ts`
measures the columns: four digits fit the gutter at 13px and five do not.
`diffview.dom.test.tsx`: 5 tests. There is no side-by-side view and no per-hunk badge: the
design draws neither, and no source ever named a hunk's author.

## Composed surfaces

A surface re-composed on to the Glow library lives in `ui/src/surfaces/<name>/`, and this
is where each one's arrangement is written down. The rule the folder is under is the one
`ui/src/design/glow/` states from the other side: a `*Surface.tsx` is JSX over a hook, the
controls in it are Glow's, and a sentence composed inside one would be a sentence no test
about that surface's behaviour could find.

### ReviewSurface: `surfaces/review/`

`ReviewSurface()` composes `design/tervin/Review.tsx` (`ReviewFrame`, `ChangeSetList`,
`ChangeSetDetail`), `PageHeader`, the Glow `Empty` and the Glow `VerdictBar` over
`useChanges()`. A **change set** is one tree with uncommitted work: the project directory, or
a copy of the repo Tervin cut for an agent and still holds. The list is **264px**. The open set
draws its title, its meta line, the tree it reads, the newest test result its agent recorded,
Reject all and Accept all, the open file in a card with Reject file and Accept file and the
diff, then three more files with Accepted or Not reviewed and "Show N more files".

The hook reads each tree twice, everything uncommitted and what the index does not hold, and a
file in the first and absent from the second is **Accepted**. Accept stages a whole file and
Reject discards a whole file's unstaged changes after a confirmation, each through
`git_apply_hunks` with every hunk of the file, after reading the file again and refusing it if
it changed. Nothing acts on one hunk (spec 037, #156). It rejects responses from superseded reads.
Attribution remains file-level because the current API provides no hunk ranges; hunk
badges are absent until a hunk has evidence. Binary files state that their contents cannot
be shown. The other seven tabs each name their absence, section 10 of the Glow spec and
phase 7. No GitHub sending capability is drawn.

`review.dom.test.tsx`: 10 tests; `review.attribution.dom.test.tsx`: 5;
`review.layout.dom.test.tsx`: 16; `review.worktree.dom.test.tsx`: 7;
`usechanges.test.ts`: 21. All 38 pre-existing claims retain their names in this folder,
and the three added by 2c's retirement task are the leftover cap at both ends of its
boundary and `paneElsewhere` over its four cases.
`components/empty.dom.test.tsx` records both Glow Empty call sites and mounts the project
route and all seven deferred tabs. `lib/pathlabel.tsx` supplies the shared path label and
marker width to Review, GitPanel and Debug's existing path rows.

### The two exit durations: `exit-timing.ts`

`MODAL_EXIT_MS` (140) and `TOAST_EXIT_MS` (200), mirrored from `--motion-modal-out` and
`--motion-toast-out`. An enter needs no number in TypeScript and an exit does, because the
element has to outlive its own animation. Listening for `animationend` needs no number and
leaves a dialog on screen forever if the event never arrives; reading the computed duration
returns `""` under jsdom. So the numbers are mirrored and `exit-timing.test.ts` compares
them against the stylesheet, which is what `design/bell-pulse.test.ts` already does for the
one 180ms in `base.css` that is not a token. `exit-timing.test.ts`: 3 tests.

### HistorySurface: `surfaces/history/`

`HistorySurface()`, no props, with `useHistory()` owning the store, query and display rules.
`Segmented` switches Commands and Prompts at **36**; the search is a `Field` at **36**,
the filter `Chip`s are **28**, and the host `Select` is **44**. Counted filters carry a
mono, tabular badge; SQL filters carry no speculative count. The **12** radius `Panel`s
hold each contiguous session's day, time range, project, branch and unchanged Block rows.
`BlocksPanel`'s `renderRows` and `empty` slots change its container only: one instance still
owns the running group, cross-session keyboard cursor, output cache and inline disclosure.
The prompts `Panel` contains the unchanged `PromptHistory` and extracted `PromptsAbout`.

The summary uses a Glow `Button` disclosure and `Pill`s with the recorded status word.
Its existing definition list keeps each value attached to its label. The summary's derived
empty sentence keeps no route, since the list owns the one `pane.new` chord. The no-match
`Empty` retains the filter guidance and adds a `Clear filters` control that resets every
narrowing. All words, counts, groups and actions come from `useHistory`; `currentProject`
also supplies Universal Search's project filter.

Measured by Vitest in this worktree: `history.dom.test.tsx` **6**,
`usehistory.test.ts` **16**, `blocks-note.dom.test.tsx` **9**,
`history.detail.dom.test.tsx` **20**, `history.host.dom.test.tsx` **8**,
`connections.forwards.dom.test.tsx` **6**, `history.groups.dom.test.tsx` **9**,
`plan-history.dom.test.tsx` **16**, `history.chips.dom.test.tsx` **11**.
The seven moved files retain all **79** claims; the folder has **101** tests, the four
added by 2c's retirement task being History's two caps and its About disclosure's region.

---

### Ledger surface: `surfaces/ledger/`

`LedgerSurface()` composes the seal header from `Panel`, `Pill` and ghost `Button`s,
the seven filters from `Chip`, and runs from `Table`, `Row`, `Cell` and outcome `Pill`s.
The columns are Who, What they ran, When, Duration, What happened and Stoppable.
Rows use the existing **48** `--glow-row-h`, hairline separators and no zebra; controls
use the **28** and **32** rungs. The search input keeps its placeholder and accessible
name, using Glow's field class at **32**. Export's refusal is text beside its disabled
button, joined by `aria-describedby`. Completed outcome pills carry words and no live
state; an active seal check alone can animate.

`useLedger()` owns the page read, requested verification, filters, count, actor names,
gate words, outcome words, dates, measured durations and the prompt and Thread actions.
`lib/time.ts` supplies duration and clock formatting. Refusals, unobserved outcomes and
invalid or nonpositive timestamp pairs have no duration. `lib/seal.ts` exports the plain
`sealState` function shared with Settings, so both places make the same claim about a
verification. The surface derives none of those readings.

Two `Empty` sites are registered in `components/empty.dom.test.tsx`: nothing has run yet
with the `pane.new` chord, and no filter match with the clear-search-and-filters control.
A row activates by click, Return or Space only when its intent can be typed as one line;
its Thread button stops both click and key propagation. The whole command and timestamp
remain in tooltips; Stoppable's explanation is visible beneath the table.
`surfaces/ledger/ledger.dom.test.tsx`: **38 tests**, including all 36 moved claims.
`surfaces/ledger/useledger.test.ts`: **18 tests** through the fake Tauri IPC boundary and
real store. `lib/seal.test.ts`: **4 tests**; Settings' existing Ledger tests also read
this function. The old component stays on disk for phase 2c's final retirement and is
not imported by the running app.
### Settings: `ui/src/surfaces/settings/`

A sub-nav of **186**, the design's eight sections in the design's order with a ninth beside
them, and one content column. Appearance, Model providers, Isolation defaults,
Integrations, Policy, Team, Notifications, Board rules, Advanced. The rows are `.nav-item`
at `--h-36` with `aria-current="page"` and `aria-selected`; the arrows move the focus
without selecting and a press selects, because half of these sections ask the host a
question when they mount and a nav that selected on focus would ask eight of them on the
way past.

**Five of the nine draw Glow's `Empty` and nothing else.** Model providers and Isolation
defaults name phase 4, Integrations and Team phase 8, Board rules phase 6, and each routes
by `path` at the specification rather than at a control, because nothing a reader can press
builds a settings section. Notifications is the half-built case and is drawn as one: the
Notification Center rows the host reports are real controls, and the events-by-channel
matrix is an `Empty` *beside* them.

**Advanced is an honest remainder rather than a category.** The keyboard, the shell hook,
the terminal profiles' machinery, the agents, the bridge, the hosts, the Ledger's two rows,
macOS and About are none of the design's eight and not one of them may go missing, so each
is a `SettingRow` that discloses its section. One open at a time, and a group's content is
not rendered until it is opened, which is a claim about cost: each of these reads from the
host on mount.

**The controls are Glow's.** Thirty-seven buttons are `Button` at three rungs: `band` for a
row's trailing control, `inline` for a control in a row of content, `form` for the action
that ends a form. Four native selects are `Select`, with today's option runs as its groups.
Eleven text inputs are `Field`, one of them `kind: "secret-name"` because it takes the name
of an environment variable and no value; each draws the `<label for>` a placeholder used to
stand in for. Nineteen switches are `Toggle` inside a row that draws the name and the
sentence and joins them with `describedBy`. The chrome picker is three `Button`s at the
`inline` rung carrying `.theme-swatch`, because the design draws a preview of each chrome
and a `Segmented` segment holds only a string; the seven rows that choose between fixed
labels are `Segmented`, each with the sentence for the option in force under it rather than
a `title`.

**Ten controls have no Glow counterpart and are kept as the elements they are**, each
because the library draws no such thing and inventing one for a single reader would be a
component nothing else could use: four `input[type=range]` (the font size, the line height,
inactive-pane dimming, scrollback), three `input[type=radio]` (the default agent profile
and the two default-terminal-profile rows, which are a radio *group*, a shape `Segmented`
cannot take because its options are user-written and its count is unbounded), two
`textarea` (a profile's arguments and its environment, one per line), one
`input[type=number]` (a profile's font size, which is a stepper). The fifteen palette cards
are the eleventh: a 196px preview with a well, six swatches and a prompt in it is a picker
card rather than a button, and it keeps `aria-pressed` and its own accent edge. Every one
of them that can be disabled says why in `.glow-reason` beside itself, which is the rule
`Button` enforces with a type and these have to keep by hand.

`useSettings.ts` owns the section model, the group tables, the keyboard walk and every
derivation the sections draw but do not decide: the capability note, the macOS split, the
profile form's four functions, the three keymap questions, the renderer's names and its two
sentences, and the discovered-runtime key. `usesettings.test.ts` holds them against real
values. The sections keep their own reads, which is argued in that file.

**Settings is the one surface that does not put everything in its hook, and 2c's Task 5
review accepted the deviation rather than overlooking it.** `SettingsSurface.tsx` keeps a
`useState` for which group stands open and a `useRef` on the nav, both of which are about
the arrangement on screen rather than about a reading; six of the nine section files import
`api`, read on mount and derive from what came back. The alternative is a hook holding a
dozen unrelated loading states, where every section re-reads on every other section's
answer, and that is a second store rather than a surface's rules.

`usesettings` 20, `settings.nav` 10, `settings.chrome` 10, `settings.themes` 19,
`settings.themesync` 6, `settings.keybindings` 19, `settings.hotkey` 11, `settings.bridge`
18, `settings.triggers` 16, `settings.ledger` 10, `settings.refusals` 9,
`settings.supervisor` 9, `settings.completion` 8, `settings.terminalprofiles` 8,
`settings.macos` 7, `settings.agentprofiles` 6, `settings.touchid` 6,
`settings.unclassified` 6, `settings.mcpserver` 5, `settings.addacp` 4,
`settings.disclosure` 3, `settings.translucency` 3, `settings.lookagain` 2,
`settings.scrollback` 2: **217 tests**.

The keyboard section opens with two chord fields drawn by one component,
`GlobalHotkeyField` in `keyboard.tsx`, one per host slot: the global hotkey (`hotkey-*` test
ids) and the quick terminal's (`quick-hotkey-*`). Each reads its own status from the host,
so a refusal of one is never drawn as the state of the other, and each shows the reason
macOS or the host gave, including the host's refusal of the other slot's chord.

---

### DebugSurface: the feed and diagnostics dock

`DebugSurface()` in `ui/src/surfaces/diagnostics/`, mounted by App's Diagnostics case. The surface was renamed from Debug by spec 048 phase 2 and the component kept its name. Severity
and source filters are Glow `Chip`s at **28**, with counts of retained lines before the
other filters apply. The text filter is a Glow `Field` at **36**. The log is a Glow
`Table` with **48** rows, a clock in mono metadata, the event name, a severity `Pill`
with its word including `info`, the message, and `raw kept` only where a payload was
retained. A recorded warning uses the still amber `clarifying` treatment; no log Pill
claims that a recorded event is live.

The behind strip counts matching arrivals observed through the append clock, including
a saturated ring, and its Jump is a ghost `Button` at **28**. `StatedProgress` still
reports each program's own standing number without a track and withdraws it when the
program does. The dock is a Glow `Panel` at the shared `--review-dock-h`, with band
`Button`s opening severity groups and a `Table` for diagnostic paths, messages, sources,
and route words. A path not observed on disk remains disabled with its reason on screen;
a resolving path selects its file in Review. Selecting a diagnostic moves the Thread
subject only while the inspector is visible.

`useDebug.ts` owns filters, their **140ms** typing pause, append observations, the dock's
own **200**-command query and bounded body read, grouping, scope and route words, and
all actions. `timeOf` in `lib/time.ts` preserves the host's clock and unreadable stamps.
Severity comes from the existing structured log and parser fields, never from prose.
Five Glow `Empty` sites retain the Thread and Terminal chords, describe a filter miss,
and distinguish the two unavailable reads. All clears a miss; Terminal provides the
leave-and-return route for an unavailable dock.

`debug.log.dom.test.tsx`: 21 tests, including all 20 moved claims.
`debug.diagnostics.dom.test.tsx`: 15 tests, including all 14 moved claims.
`usedebug.test.ts`: 15 tests, and `timeOf`'s own two are in `lib/time.test.ts` beside the
rest of the clock. `components/empty.dom.test.tsx` registers every hook-fed
Empty binding and checks the routes the hook supplies.

---

### Terminal surface: `surfaces/terminal/`

`TerminalSurface()` is three columns. Threads at **280** on the leading edge, the pane
tree with its tab strip and the composer under it, and the dock at **360** on the trailing
edge. Both side columns collapse; the centre does not, because a surface whose centre can
be closed is not this surface. The two widths are fixed rather than draggable in this
phase: a drag needs a persisted width, and a width persisted before the columns have been
used is a setting nobody chose. The well's interior is phase 2d's and is `BlockHeader`
below.

The surface is hidden and never unmounted, which is what makes a background command
possible: `TerminalPane`'s cleanup closes its PTY. `ExplorerColumn` is exported from
`App.tsx` because the Agents surface still draws it. `FrameHint` was exported beside it
and was the 32px row of key caps under the panes; R3 removed it, on the grounds that the
design's terminal column is four boxes and both chords it named are already carried —
`inspector.toggle` by the status strip's own control, `pane.split.right` by the command
palette and by `KeyHintBar`, which is a different component and stays. The pane tab strip gained `data-testid="pane-tab-strip"`, because `role=
"tablist"` no longer identifies it inside the surface area: the composer's route pair and
the dock's view choice are both a Glow `Segmented`, which is a tablist too.

`ThreadsColumn()` composes `Card`, `Pill`, `Kebab`, `Sparkline`, `Empty`, ghost `Button`s
and `RoleTile` over `useThreads()`. A card carries the avatar — the design's filled 24/7px
tile rather than the bare glyph this drew, in the role's colour where a role is known and in
the neutral fifth where none is — the title, who is running it
and where, the state `Pill` in the artboard's machine register with the `observed` suffix
where Tervin cannot hold the Thread,
the stoppable word, the deadline kind on a card with a request waiting, the current action
line, the token sparkline, the elapsed time, the rate and the cost. Its kebab is Pause,
Kill, Rename, Copy context bundle and Open in new window, with the reason at the foot for
the disabled rows. The testids are `threads-` rather than `deck-` for the reason
`ExplorerColumn` states: both lists are in the document at once until the Deck is retired,
and one testid answering for two components is a query that silently picks the hidden one.

`useThreads()` owns the group partition, the filter and its threshold, the rename, the Kill
confirmation, the elapsed clock, the pill state, the token shape, the rate and the deadline
kinds. Three readings are absences first: no sparkline without reported tokens, no rate
without two snapshots that both arrived, and no deadline on a card with nothing waiting.
Pause is offered only where the runtime declared `interrupt` at `supported`, because a
capability is upgraded by evidence and never by silence. Open in new window is disabled
with its reason, because Tervin has no command that opens one.

`Composer()` composes `Segmented` for the Agent or Terminal route, `Select` for the profile
and the model, `Toggle` for the shared worktree, `Chip` per staged attachment, ghost
`Button`s for the held prompts and the attachment removals, and a primary `Button` whose
label is a claim about what the press does. **Its text entry is a raw `<textarea>`, and
that is the one shell primitive this surface keeps**: Glow's `Field` is a single-line
`<input>` and a prompt is routinely a paragraph, so the box opens at three lines and grows to
twenty-four. It opened at six until the design pass: the mockup's own composer is a
single-line input in a 44px row, and six empty lines made the second largest thing on the
Terminal surface a blank rectangle. `PathComplete` is mounted above it unchanged.

**It is two rows: the prompt, and one band under it holding everything else** — the route,
the profile picker, the model picker where one is offered, the share switch, and the
primary at the far end, at the band rung rather than the form's so the tallest thing in the
row is the design's own 32px send. The design's whole composer is 64px and one row
(`Tervin.dc.html:254-261`), and the four rows this replaced were not drift: ours launches
Threads and the mockup's launches nothing, so deleting the profile, the model and the
isolation switch to reach 64 would have been deleting capability to match a picture. The
band wraps rather than eliding the switch's label, because at the design's 1280 with both
side columns open the centre is about 576 wide and a switch whose words are cut off is a
control nobody can read.

**Under the band, each line is drawn only where it has something to say.** The staged
attachments with a count and a removal each, because `attachmentsFor` sends every one of
them with the next prompt and a staging area the reader cannot see is the honesty rule's
last clause failing one step back; the runtime's turn-limit sentence; the held prompts;
and the destination — the directory this send lands in, named in full, on a line of its own
because the band elides and a path with its end cut off is the half that says which of two
checkouts it is. That sentence is also what explains the switch above it. **Two facts in
the band take a line of their own rather than a slot in the row**, and `terminal.css` does
it with one rule: a disabled control's `.glow-reason`, which `Button` renders as its own
next sibling, and the runtime's account of why its model cannot be chosen, which is 79
characters on ACP. **Where no profile is configured the absence takes the picker's place**
in the band, because a chooser over an empty list is the silent disabled control the design
system rejects — and it is text rather than a `title`, because a fact that exists only in a
tooltip is one a keyboard reader never reaches.

`useComposer()` owns the route, the at-sign completion, the send-label machine, the held
prompts, the staged attachments, the destination sentence and `abbreviatePath`, `describe`,
`describeAttachment`, `REFUSED_BY`, `describeOutcome`, `sendDestination` and
`composerRows`. **The route is Agent at launch and is not reset again while the window is
open**, because the composer sits in the surface's unconditional centre column and the
surface is never unmounted; `docs/UNIVERSAL-INPUT.md` names what that costs. The route moves
only by the user,
the terminal route fills through `writeToPane` and appends nothing, and Stop replaces Send
only where the runtime declared `interrupt` at `supported`; anywhere else a disabled Send
carries the runtime's own reason. The model picker is drawn only where the adapter offers
models and the runtime has not said the model cannot be changed.

**The at sign means two things on the agent route and the picker offers both.** It attaches
a file, which is what `attachmentsFor` harvests out of the prompt, and it addresses a live
Thread, which is ruling R2's second half — refused once on the grounds that a `ThreadView`
has no stable handle, and overturned on 2026-09-19 after the design was rendered populated.
So the panel `Tervin.dc.html:242-252` draws sits above the file list: headed *Address a live
Thread*, one 36px row per Thread, a `RoleTile` where a role is known, the handle in mono and
the role and state at the far end. The handle is the Thread's own name lowercased with every
run of anything but `a-z0-9` hyphenated, capped at 32 at a hyphen, and **numbered where two
Threads would share one** — the design draws `@claude-code` twice in its own sample data, and
two identical rows addressing two different sessions is worse than either alternative. Only
Threads `inFlight` are listed, and never one that is `storedOnly` or observed in a pane:
those have no session to send to. **A mention routes**: `send()` hands the prompt to that
Thread's id through `thread_send`, moves the selection to it, and the line under the band
names the Thread before the press so a mention typed in prose is a redirection the reader is
told about. The handle is excluded from the attachment harvest, because as a path it names a
file that does not exist. On the terminal route the at sign completes nothing at all, which
is where the picker already was: a fill writes every byte as typed, so a completed path
there would arrive at the shell behind a literal at sign.

`Dock()` composes `Toggle` for Auto-follow, `Segmented` for Threads or Roles, `Graph` and
`Timeline` over `useFleet()`. **The first two are handed to the `Graph` rather than drawn
above it**, which is the design's second ruled band (`Tervin.dc.html:314-318`): the switch,
then the word "Auto-follow", then the switch it names, with the `Graph`'s own Reset view
pushed right, and the `Segmented` at the band rung because at the form's 36 it was exactly
as tall as the band it sits in. The dock's own root carries no padding now — the two bands
run edge to edge, so what is not a band carries its own inset — and the track sits in the
design's last box, ruled off the canvas and inset 12. What is still absent is the aside's
ground, the well's colour at half strength under the glass blur, which is an element
`TerminalSurface.tsx` opens. Play advances the playhead on a timer at a twentieth of the
trace per second at 1x, so a whole run replays in twenty seconds and the speed is a
multiplier on that; it stops at the end and turns itself off, and pressing Play from the end
starts again. The duration is chosen rather than the trace's own wall clock, because a
forty-minute session would take forty minutes to watch. **`edges` is empty in phase 2 and
the dock says so**: an edge
is a handoff a runtime reported, nothing in the event vocabulary carries one yet, and two
Threads are never joined because they share a project. The track carries only the five
kinds the Timeline has a word for, its bounds come from the events rather than a clock, and
scrubbing takes Auto-follow off because a playhead in the past over a live graph is two
moments side by side.

`surfaces/terminal/terminal.dom.test.tsx`: **8 tests**; `threads.card.dom.test.tsx`: **11**;
`threads.groups.dom.test.tsx`: **9**; `threads.head.dom.test.tsx`: **9**;
`threads.rename.dom.test.tsx`: **5**; `threads.interrupted.dom.test.tsx`: **5**;
`threads.chrome.dom.test.tsx`: **2**; `composer.route.dom.test.tsx`: **6**;
`composer.destination.dom.test.tsx`: **9**; `composer.continue.dom.test.tsx`: **7**;
`composer.queue.dom.test.tsx`: **7**; `composer.turnactive.dom.test.tsx`: **3**;
`composer.mention.dom.test.tsx`: **9**;
`dock.dom.test.tsx`: **13**; `tokenline.test.ts`: **7**; `usethreads.test.ts`: **22**;
`usecomposer.test.ts`: **23**; `usefleet.test.ts`: **12**;
`readouts.dom.test.tsx`: **43**; `agentchip.dom.test.tsx`: **6**, the last two having arrived
with the band and the chip that spec 048 phase 2 moved here from `shell/`; the first is
`statusbar.dom.test.tsx` rewritten when phase 3 removed the bar. The status bar's claims about a
pane's own facts are held in `app.panefacts.dom.test.tsx` and `app.panehead.dom.test.tsx`, which
mount the real app and are not in this folder.
**216 in the folder**, plus `lib/profiles.test.ts`: **5**. `components/empty.dom.test.tsx` records the four composed `Empty`
sites: three at zero, because a project that has run nothing, a read that has not come back
and a read that failed are different claims, and one for a query that matches none of them.
`useThreads.ts` reads `lib/deadline.ts` since 2c's retirement task, where it carried its own
copy of the three-way split while both surfaces were mid-move. `AgentDeck.tsx` went with the
same task; `ThreadPanel.tsx` is still drawn on Agents, for a Thread's timeline and the
composer under the table, and is the one file under `components/` the Agents folder
imports. `profileRows` and
`shadowedProfileNote` moved to `lib/profiles.ts`, which the composer, the panel, Settings
and the default-agent chip all read.

### Readouts: what the status bar under the terminal well became

`ui/src/surfaces/terminal/Readouts.tsx`. It was `StatusBar.tsx`, a band along the foot of the
Terminal surface's centre column, until spec 048 phase 3 removed the band. Its doc comment lists
where every field went. Nothing is drawn under the well now.

`Readouts({ paneId })` is the five figures nobody is asked to act on: the `node` and `pnpm`
versions, the model, the cost and the disclosure level, and the machine's CPU and RAM. It is
drawn in the focused pane's header, at the right of the spacer, and only while
`appearance.quietChrome` is off. **Quiet chrome is on by default**, and then `Readouts` is not
mounted at all, so the host is not asked for the versions and the load is not polled. The model
and cost are the pane's own Thread's, and the focused Thread's where the pane runs none. **A
field with nothing behind it draws no element**, which is `docs/DESIGN.md`'s Layout rule and
the claim most of the test is about: no `$0.00` for a runtime that priced nothing, no version
before the host has answered, no share where nothing Tervin started is running.

Three controls moved to the right end of the terminal's tab band and are exported on their own:
`BackgroundTasks()` is a text field (`bar-tasks`) naming the one running task or counting
several; `ReturnLink()` is the Glow ghost button at the `band` rung, drawn only while
`returnPlace` says there is somewhere to go; `InspectorToggle({ keymap })` is the other, labelled
with what pressing it does and describing its refusal beside itself on a press it cannot act on.
The test ids keep their `bar-` prefix because `design/columns.test.ts` and several surfaces read
them.

The fields that described one pane are in that pane's header instead, from `PaneHead` in
`components/TerminalPane.tsx` through `surfaces/terminal/panefacts.ts`: the agent's state and
route, its mode and its isolation tier are in the agent field, and the pane's directory, shell
and transport are the directory's tooltip. "No Blocks" and "Blocks not drawn" are no longer a
field: the header's tooltip says them, and the sidebar's problem row does not yet.

`readouts.dom.test.tsx`: 43 tests, which also hold `isolationOf` and `modeOf` as functions of a
Thread.

### DefaultAgentChip: what a launch will use

`ui/src/surfaces/terminal/DefaultAgentChip.tsx`. It was the first of the top bar's right-hand
cluster and is an interim control in the Terminal surface's tab band since spec 048 phase 2
removed that bar. ⇧⌘P shows the Terminal surface and opens its menu there.

`DefaultAgentChip({ keymap })`. The Glow ghost `Button` at the **band** rung, holding a sensitive
marker, the runtime's own id in mono, the profile's name and, only where the profile names one,
the model, each `.truncate` capped and the control itself `shrink`, so the names elide before the
bar overflows. "No agent profile" where none is selected, which is not "no agent": there may be
several on the machine, and what is absent is a profile saying which one to use.

**No model is drawn for a profile that names none.** The choice is then the runtime's own default,
and Tervin does not know what that is until a session reports one: the readouts draw *that*,
from `thread_info`. The menu under it is the agent profile picker moved rather than rebuilt: the
same rows, the same duplicate-id refusal, the same ⇧⌘P. `agentchip.dom.test.tsx`: 6 tests.

### The pane header's branch

`GitChip.tsx` was a control in the Terminal surface's tab band that drew the focused pane's branch
and a `[!?]` mark when the tree was dirty, and opened Review. Spec 048 phase 3 deleted it, and the
branch is a field of every pane's own header instead (`pane-head-branch`, drawn by
`design/tervin/PaneHeader.tsx`). It reads `git_status` for the pane's own directory through
`usePaneRepo` in `surfaces/terminal/panefacts.ts`, so a pane that has `cd`'d into another
repository names that repository's branch and not the project's.

The field is the branch glyph, the name, `↑N` and `↓N` against the upstream where they are
non-zero, and a rebase or merge caught mid-flight. A detached HEAD reads `detached` and a
repository with no commits reads `no branch`. **No dirty mark and no count of changed files**:
those are on Review's row in the sidebar, and a second rendering of one number is what the split
was removing. A pane outside the open project, where the host refuses `git_status`, and a remote
pane, whose directory is on another machine, draw no branch at all. The held tests are in
`app.panehead.dom.test.tsx` and `app.panefacts.dom.test.tsx`, which mount the real app.

### BlockHeader: `.block-card-header`, in `ui/src/terminal/`

`BlockHeader({ command, status, durationMs, agent, role, beganBeforeScrollback, rows,
filledRows })`. The glass well draws a Block as decorations, and this is the one piece of it
that is a React component: `blockcards.ts` registers a top-layer decoration on the row the
shell wrote its prompt on, and `TerminalPane` portals this into the element xterm makes for
it. The second prototype, deleted on 2026-09-13, drew this same component as an ordinary row
above its own instance, which is why nothing in it assumes a terminal row.

**No height rung, and that is the entry's first fact.** The box is one terminal row, which
is the user's font size times their line height, so the row is `height: 100%` of whatever
xterm measured. Every rung on the scale would be wrong at some font size, and `--h-20`, the
tightest, is already taller than a row at the appearance default. The pinned figures are the
ones that are *not* the row: the role avatar is an **18** square at a **5px** corner, filled
with the role's own colour and the glyph punched out of it in `--tervin-role-ink` — it was a
14 at `--radius-chip` with a `--tervin-well-hairline` edge until the v3 fidelity pass, and
this sentence said so for a day after the stylesheet stopped drawing it. The role glyph is
**11**, and the accent
bar `blockcards.ts` draws beside the card is **3** wide at a 2px corner, drawn in the pane's
own padding rather than over the first character of every row.

**Where that padding is, and the gutter that is no longer in it.** The bar sits at
`left: -3px`, three pixels left of column zero, and the pane's leading padding is the well's
**16** plus those 3. From 2026-09-19 it was about 86px more: the owner chose the design's
per-line time column, a gutter between the card's edge and the text, reserved out of the grid
at a cost of about eleven columns of every pane. **The owner reversed that on 2026-11-14 after
seeing it**, because beside a bare prompt the reserved column is empty and reads as a layout
bug. `--block-card-gutter` and `--block-card-stamp` are gone from `base.css`. The received-at
time is drawn at a row's trailing end instead, over the blank cells after its text, and only
where **12** blank columns follow it (`STAMP_COLUMNS` in `blockcards.ts`, with the
arithmetic); a row that fills the pane draws no time, and that is what taking the column back
costs. `the_grids_leading_inset_is_the_wells_sixteen_and_the_accent_bar_and_no_stamp_column`
holds the padding, and R16 in `.superpowers/sdd/2026-09-19-design-fidelity/rulings.md` and the
overturn under it are the record of the earlier decision. How it looks in the real window
since the reversal has not been observed.

Type is the design's own three rungs: `--text-chip` for the role word and the state,
`--text-control` for the command, `--text-meta` for the duration, all in
`--tervin-font-mono`, which is the pane's terminal face rather than the workspace's. Every
colour is `--tervin-well-*`, for `design/well.test.ts`'s reason: under Paper the chrome's ink
is near-black and a chrome colour here would be invisible text on the well.

**Three deviations from `Tervin.dc.html`'s Block, each because of where this is drawn.**
The state is a dot and a word rather than Glow's `Pill`: that component is `--h-20` and is
coloured out of the chrome, and neither fits a terminal row on the well. The role avatar and
label are drawn only when a Thread ran the command, because nothing in the event vocabulary
carries a role, which is the same answer `useThreads.ts` gives. And the duration is absent
while a command runs, because a Block that has not ended has no duration and a figure
counting up beside output is a loop with nothing behind it.

**One clause is added to the design's row, and it is the only thing here the design file does
not draw.** `beganBeforeScrollback` is a Block whose own first row was trimmed out of the
pane's buffer before it ended, and the row then reads *began before the scrollback; the last
N rows are here*, where N is `rows`. It sits beside the command at `flex: none` while the
command is `1 1 auto`, so a long command truncates and the sentence does not, and it carries
its own `title` for a row too narrow to draw it. **How many rows were lost is stated nowhere**,
because nothing observed a count: a marker disposed by a trim reports no line, and
`api.BlockSummary` carries bytes and a flag rather than rows. The header does not draw a
sentence of its own for anything else: a Block a full-screen program held the grid during
gets no card at all, which `docs/ARCHITECTURE.md` argues where the four answers are.

**The row is not a control, and since 2026-09-20 it holds none.** The design makes the whole
header a collapse button. This row drew that collapse as a single chevron `<button>` — the
slot at `pointer-events: none` and the toggle at `auto` — and the button is gone. R17 in
`.superpowers/sdd/2026-09-19-design-fidelity/rulings.md` is the ruling: a decoration cannot
take a row's height away, so the only fold form A could draw was a curtain over rows that kept
theirs, which hid a finished command's output and reclaimed none of the space it had. A control
that offers a fold the architecture cannot perform is the fake feature parity `docs/DESIGN.md`
refuses by name. **This is a deliberate divergence from the design file**, whose chevron works
because its Block is a DOM box with a height of its own; `docs/PERFORMANCE.md`'s "The glass
well, form C" is what taking that box would cost.

What the deletion buys is the whole row: `pointer-events: none` on the slot with nothing
turning it back on, so a drag that begins on the prompt row selects exactly as it does with no
card there. `design/terminal-surfaces.test.ts`'s
`takes_the_pointer_nowhere_in_the_row_because_nothing_in_it_is_a_control` holds the rules and
`terminal/blockheader.dom.test.tsx`: **15 tests** holds the component, including that no
element in the row is focusable and that a press on it is neither swallowed nor cancelled on
its way to the grid. `terminal/blockcards.test.ts`: **27**;
`terminal/pathdecorations.test.ts`: **8**; `components/terminal-blockcards.dom.test.tsx`:
**32**. Every figure is what a run reports rather than the `it(` blocks in the file.

---

### Agents surface: `surfaces/agents/`

`AgentsSurface()` is one full-width column in four zones: the header, the **Needs your
answer** inbox, the table of agents or one Thread's timeline in its place, and Tervin's own
background work at the foot, with one composer pinned under whichever middle zone is drawn.
It composes `Panel`, `Card`, `Pill`, `Chip`, `Button`, `Kebab`, `Table`, `Row`, `Cell`,
`Empty` and `RoleIcon` over `useAgents()`, and holds no derivation of its own.

The inbox draws one `Card` at `is-waiting` per held decision, which is where the amber edge
comes from. A row carries who asked as a plain noun, how long it has been held, the gate
word in green or the accent, the classifier's risk `chip`, **the deadline kind**, the line
that would run in mono, what it reaches in the host's own phrase, the two honesty lines, and
Detail, Allow-or-Acknowledge and the refusal. Detail is disabled with its reason on every
row but the one `pendingApprovals[0]` names, because that is the only request the sheet can
show. The queue is ordered by the widest path a request names and never by risk, and the
band says so over the rows.

The table's columns are Agent, Role, Spec, Status, Duration, Cost, Isolation and Actions, on
the existing **48** `--glow-row-h` with hairline separators and no zebra. Three of them are
an absence first and each says so in words: **Cost** reads `not reported` where no runtime
sent a `cost.updated` snapshot that priced the work, **Duration** reads `not recorded` where
nothing was observed to measure between, and **Isolation** reads `not recorded` where Tervin
did not place the Thread. **Every one of those phrases is the hook's and comes out of the
catalogue**, `deck.cost.none` and `agents.absent`; a call site that chose the words is a call
site that could choose `$0.00` or `0s`, and a cost of zero is a claim that the turn was free.
**Role** reads `no role` where no profile answers for a Thread, and never borrows the runtime
id, which names a program rather than a job. **Spec** reads `no spec` on every row, because
nothing in this build writes one. Status is a `Pill` whose label already carries the
`· observed` suffix where Tervin cannot hold the Thread, with the stoppable word under it and
the deadline kind where something is waiting; the suffix is part of the word rather than
something the surface appends, for the same reason the three phrases are. Actions is one
`Kebab`, which is the whole of what a row draws in the lane the eye runs down: Open in
Terminal, Plan where there is a plan, and Forget on a row that is only a record. The default
sort is Waiting on you, Running, Done, Failed, then Idle or unknown, and longest first inside
each group; a row nobody timed sorts under every row that has a duration, because an absent
one is not a short one, and **one observed event is not an interval**, so a Thread that
stopped after saying one thing reads `not recorded` rather than `0.0s`. Above the table is a
search box at the **32** rung using Glow's field class and six `Chip` filters; Clear drops
the query and the chip together, because either can have emptied the table.

`useAgents()` owns the sort, the cost walk, the isolation word, the filter, the search,
`agentsHeading`, the timeline's open and close, and every action, and it decides every word a
row draws including the ones an absence is drawn as.

**A deadline is a kind and never an average**, and the derivation is `lib/deadline.ts` rather
than the surface's: `answerStillReaches` and `holds_until` are the only two facts a request
carries about how long it waits, and they separate an ACP agent, which blocks for as long as
the person takes, from Claude Code's hook, which holds the call about three and a half
seconds and then lets it through. `deadlineFor` gives a row the kind of the weakest of the
things waiting on it, because that is the answer that no longer stops anything. Nothing
counts down, which `lib/deadline.test.ts` asserts as a claim rather than leaving to
inspection: the word is the same at every moment inside the hook's window. The Threads column
has its own copy until the Terminal surface's own task switches it over, and the two are one
derivation the moment it does.

**The sidebar's waiting slot counts waiting rows.** `waitingItems` is built on
`threadsNeedingUser`, which is `waitingOnYou` over the whole state, and it is the same
predicate this surface's title counts with and the same one the slot's live region is drawn
from; the sentence is `waitingPhrase`, so they say one number in one form. The Agents row in
the sidebar carries no badge of its own since spec 048 phase 2, which removed the rail whose
badge this paragraph was about. The other number on the surface is the inbox's own heading, which counts questions
rather than agents and says so, because a Thread holding three requests is one row and three
decisions.

Five `Empty` sites are registered in `components/empty.dom.test.tsx`'s one census:
three at zero, because a project that has run nothing, a read that has not come back and a
read that failed are different claims; one for a query or filter that matches none of them,
whose way out is the Clear control beside the sentence; and one over an empty queue, which is
the only empty state in the product that deliberately points at nothing that would fill it,
because nothing a person presses puts a request there.

`surfaces/agents/useagents.test.ts`: **22 tests**; `inbox.dom.test.tsx`: **17**;
`background.dom.test.tsx`: **13**; `agents.dom.test.tsx`: **10**;
`agents.table.dom.test.tsx`: **7**; `agents.header.dom.test.tsx`: **5**;
`agents.approvals.dom.test.tsx`: **1**; `pinned.dom.test.tsx`: **1**, the pinned Agents
panel beside the Terminal. **76 in the folder**, and `lib/deadline.test.ts`:
**9** beside it. `AgentDeck.tsx` and `ApprovalInbox.tsx` were deleted by 2c's retirement
task and every claim they carried is in this folder; `ThreadPanel.tsx` is still drawn here,
for the Thread's timeline and for the composer under the table, and is the one file under
`components/` this folder imports.

## The shell

The furniture the window draws around whatever surface is up, under `ui/src/shell/`. It is
not a surface: a surface is what the sidebar switches between, and this is what stays on
screen while it does. **It is the first folder spec 048 redrew**, so it is built on the
vendored shadcn/ui components in `ui/src/components/ui/`, on Base UI with Tailwind v4, and on
the redesign's own two components in `ui/src/design/tervin/`, and not on the Glow library
above. `ui/src/design/redrawn.ts` lists the redrawn folders, and
`design/tailwind-usage.test.ts` holds the brief's rules over exactly those.
`shell/reachable.test.ts` holds the rule that a file here is mounted by something: a piece
of the frame nothing mounts is one nobody will ever see.

Spec 048 phase 2 removed the top bar and the rail, and with them `TopBar.tsx`,
`SurfaceRail.tsx` and `Bell.tsx` from this folder. The status bar, the git chip and the
default-agent chip moved to `ui/src/surfaces/terminal/`, and phase 3 then removed the first two
(`Readouts` and the pane header's branch are what they became, documented with that surface); the token sparkline and the health dot moved to `ui/src/components/` and are below,
because the sidebar is still what draws them.

### Shell: one row, a sidebar and the surface beside it

`Shell({ keymap, children })`. A flex row: `Sidebar`, then a `min-width: 0` column holding a
`main` landmark named "Surface" and, when the setting is on, the keyboard hint bar under it.
`Announcements` and `ToastHost` are mounted once beside them and take no room. What is inside
the surface area is `children`, so the frame can be mounted with a sentence in it and none of
the surfaces. The page colour behind it is still the old chrome's `--tervin-bg`, because every
surface drawn inside is still the old interface.

It replaced a grid of a 56px top bar over a rail and the surface, which had itself replaced a
flex column of five full-bleed bands. There is no band across the top now and none along the
bottom: the toast host and the app's overlays are out of flow, and the column beside the
sidebar is the only region that grows. `shell.dom.test.tsx`: 24 tests, which are the frame's
and every component's below that has no file of its own.

### Sidebar: the one navigation

`Sidebar({ keymap })`, on the vendored shadcn `Sidebar`, a `navigation` landmark named
"Places". **256** wide, and a **64** icon rail below **1000** of window width or where the
person chose it: `SIDEBAR_W`, `RAIL_BELOW` and `sidebarIsRail` in `App.tsx`, and
`railExpanded` in the store, which defaults to the full width. Top to bottom:

- **The head**, 40 tall, which is the window's drag region. It leaves **68** on its leading
  edge for the three macOS window buttons, a measurement of the platform rather than a
  decision, then the mark at 20 and the word "Tervin". In the rail it is the mark alone at 28,
  named "Tervin".
- **The waiting slot**, `WaitingBlock`, below.
- **The four places**, the members of `SURFACES` marked `primary`: Terminal, Board, Agents and
  Review. A row is **32** tall with a Lucide glyph and the label, and 44 by 36 with the glyph
  alone in the rail, where the label is the button's `aria-label` and its tooltip. The current
  one carries `aria-current="page"`. Review's row carries the count of changed files, and its
  name then says what the number counts, "Review, 3 changed files".
- **The readouts**, the token sparkline and the health dot, drawn only at the full width and
  only while quiet chrome is off.
- **The problem row**, `ProblemRow`, below.
- **Search**, which opens the palette and draws the key cap of whatever chord `palette.open`
  is bound to, and no cap when it is unbound, because a key cap is a promise about a key.
- **More**, `MoreMenu`, below.

The glyphs are `shell/nav-icons.ts`, a `Record<Surface, LucideIcon>`, so a surface with no
glyph fails to compile. That file replaced `RAIL_ICONS` as the typed binding between the
glyphs and the one list. The sidebar has no test file of its own: its claims are the frame's,
in `shell.dom.test.tsx`.

### CommandCard: a finished command (spec 049)

`CommandCard`, `ui/src/design/tervin/CommandCard.tsx`, drawn by `terminal/HistoryColumn.tsx` in
the grid's unused rows above the prompt. An `article` with a 1px `--terminal-border` on four
sides, `rounded-lg`, on `--terminal-card` (on `--terminal` when nested in another card). The
header band is padded **6 12**: `$`, the command from the Block record, then the glyph and
`exit N` from `StateGlyph`, a middle dot and the duration. The body is padded **8 12** at the
pane's own face and size, line height **1.55**, one `div` per logical line wrapped by CSS.
Cards are **10** apart. `Main.html` is the source of every number.

- **The fold**: `FOLD_ROWS = 4` (the design's) and `FOLD_MIN_HIDDEN = 3`. A longer card shows
  its last four lines and a button, "Show 41 more lines", `aria-expanded="false"`, with
  "Showing the last 4 of 45 lines" for a screen reader. Opening keeps the control where it was
  on screen.
- **Copy output** is drawn on hover or keyboard focus, reads the whole stored output through
  `blockOutput`, and is the card's only other control. Nothing on a card writes to a pane.
- **Notes** under the body: the capture limit's sentence, a head the scrollback trimmed, and a
  command no record reached ("Drawn from the screen.").
- **Nested**, an agent's command says "claude-code ran this" and "As the agent reported it. It
  may be incomplete."
- Links come from `findLinks` and open through the pane's `activateLink`; the find bar's current
  match is marked on its line and opens a folded card.

`commandcard.dom.test.tsx` holds the shape and the fold; `historycolumn.dom.test.tsx` holds the
column, the nesting, selection, copy and links.

### WaitingBlock: who is waiting on you

`WaitingBlock({ rail })`, `ui/src/design/tervin/WaitingBlock.tsx`. The slot is always there.
With nothing waiting it is a quiet outlined row with a check and "Nothing is waiting on you".
With something waiting it is a solid block in the attention colour: a pause glyph, the count
as a sentence, "2 agents are waiting on you", and one row per agent naming the agent, the
kind of request and what it needs. A Thread holding three requests is one row. A held command
no agent is behind is listed and is not counted as an agent. In the rail it is a square with
the glyph and the count, named by the same sentence.

**A row goes to the agent and answers nothing.** A click shows the pane the Thread sits in,
or the Agents surface when it has none; no click and no chord here resolves a request. The
list is `waitingItems` in `store.ts`, built on `threadsNeedingUser`, so the count is the one
the Agents surface shows.

**It holds the `role="status"` region**, mounted empty in both widths, which the top bar held
until it was removed. **The attention colour, `--attention`, is this component's and the
approval's and nobody else's**: `design/tailwind-usage.test.ts` holds the list of files that
may read it, over every file in `ui/src`. The colour is never the statement; the glyph and
the words are. `waitingblock.dom.test.tsx`: 12 tests.

It replaced the bell, `Bell.tsx`, whose badge counted four kinds of thing: a decision
waiting, an agent waiting, errors logged, and a command that finished out of sight. Waiting
is this slot's, errors are the problem row's, and a command that finished out of sight is
announced by `Announcements` and drawn by the tab strip's marker.

### ProblemRow: the one row that says something is wrong

`ProblemRow({ rail })`. Absent while `problems(state)` in `store.ts` is empty, rather than
dimmed or reading zero. With a problem it is a button with a triangle, the count in words and
the first problem as a sentence: a daemon the window can no longer reach, errors logged
since Diagnostics was last opened, a remote session that ended. A click goes to the pane or
the surface the problem is about. A lost daemon reads as a lost connection, "It cannot say
whether their commands are still running", and never as an exit. Quiet chrome does not hide
it. In the rail only the glyph is drawn and the whole statement is the button's name.

### MoreMenu and Identity: the places gone to deliberately, and what build this is

`MoreMenu({ keymap, rail, rowClass })`, on the vendored shadcn `DropdownMenu`. Its rows are
every member of `SURFACES` that is neither `primary` nor `hidden`, which is History,
Diagnostics and Settings, each with its glyph and the cap of the chord bound to it, if one is:
by default only Settings has one, ⌘,. Usage is hidden until it is built and is not a row.
**The current place is marked once**: open, the row carries `aria-current`; closed, the row
cannot, so More carries it and is named for it, "More, on History".

Below the places: Keyboard shortcuts, then Documentation, Release notes and Report an issue,
which are the three rows that leave the window and are disabled together, with the reason as
a sentence under them, when the build has no opener. Then the build's version and who git
would commit as, with the project's root in its `title`. There is no account row, because
there is no account. Those rows are `useAbout()` in `shell/Identity.tsx`, which is what is
left of the top bar's identity menu: the disc, the initial and the Glow `Kebab` sheet went
with the bar, and `identity.dom.test.tsx` and `identity.noopener.dom.test.tsx` with them.

### Announcements: what the window says aloud and does not draw

`Announcements()`, no props. One polite `role="status"` region, mounted empty by the shell,
that speaks when a command finishes in a pane nobody is looking at: "cargo test finished
(failed) in a pane you are not looking at". The top bar held it until spec 048 phase 2. The
other live region, an agent waiting, is the waiting slot's own.

### Mark and wordmark: the sidebar's head

`Mark({ size })`, `ui/src/components/Mark.tsx`, inline SVG in a **512**-unit box: the logo's rounded
tile and, on it, two rounded bars that stand upright and do not touch, at the numbers
[`DESIGN.md`](./DESIGN.md)'s mark section prints, which `design-doc.test.ts` reads back out of the
file and `mark.dom.test.tsx` holds against the brand asset both were drawn from. It lives under
`components/` rather than under `shell/` because it is a glyph rather than furniture: nothing about
it is the window's frame, and a surface that ever needs the product's own mark reaches for it there.

**One call site in the window**, the sidebar's head: at **20** beside the word `Tervin` as
text, and at **28** alone in the 64px rail, inside a `role="img"` named "Tervin", because there
the mark carries the name the word carried. It was drawn at 32 in the top bar's lockup and at
16 in the identity menu's footer until spec 048 phase 2 removed both.

The bars' fill is a two-stop `<linearGradient>` of `--tervin-role-coder` and `--tervin-accent`,
because an SVG fill takes a paint server rather than a CSS gradient string and `--tervin-gradient` is
a string. The tile's fill and hairline are the only colour literals in the file, and they are the
logo's own ground under every chrome. The blurred copy of the two bars underneath is declared once
and drawn twice through `<use>`, and its opacity is `--tervin-mark-glow`, `0.9` under Glow and `0`
under the flat chromes, with `--tervin-mark-glow-hover` when the element the mark sits in is
hovered, which is what the rule reads rather than the glyph's own box. This is one of the three
elements `design/live.ts` allows to carry the accent at rest.

The wordmark is `.wordmark`, the word at `--text-section` and weight 600 in the chrome's ink. It was
an image holding the previous mark and the word together until 2026-11-15, and
[`DESIGN.md`](./DESIGN.md) says why it is text again.
`mark.dom.test.tsx`: 12 tests.

### TokenSparkline: the shape of what is being spent, where a runtime said

`ui/src/components/TokenSparkline.tsx`, moved out of `shell/` by spec 048 phase 2 and drawn in
the sidebar's foot at its full width while quiet chrome is off.

`TokenSparkline()`, no props. The Glow `Sparkline` at the design's **40 by 20**, over the sum of the
running Threads' `costPoints` deltas normalised against its own peak. The moment beside each delta
is deliberately unread here: 40 pixels carry no axis, so the honest reading is the shape of what is
being spent, and a reading's own moment is drawn on the Threads card instead. **It draws no element
at all** when
nothing is running, when nothing running reported tokens, or when one reading has arrived: the
library's "no tokens reported" sentence is right inside a chart and wrong in a band, where a field
with nothing behind it draws nothing.

**Stroked with the design's two-stop gradient**, `--tervin-role-coder` to `--tervin-accent`, which
is the same pair and the same shape the mark uses: a `<linearGradient>` inside the SVG, because no
chrome writes a gradient in a form a stroke can read. It was drawn in the flat accent for one task
on the argument that no such token exists, and that was the wrong end of it. A blend here is a
state and not decoration, which is what lets it past decision 1: the element exists only while a
running Thread is reporting tokens, so nothing idle can carry it. `design/live.ts` says why it is
therefore absent from `GRADIENT_AT_REST_SELECTORS` even though the stylesheet census cannot see it.

Its two forgetting tests are here too, because the series is the sparkline's input and nothing on
screen could ever have said it had leaked. `tokensparkline.dom.test.tsx`: 10 tests.

### HealthDot: who owns the panes

`HealthDot()`, no props. A 6px `.dot` with three tones and three sentences, in its `aria-label` and
its `title` alike: green "Daemon connected", red "Daemon lost: <reason>", muted "This window owns
its panes". There is no fourth state: the design's amber *reconnecting* is not drawn, because
nothing observes one, and nothing is drawn before the environment has answered.
`ui/src/components/HealthDot.tsx`, moved out of `shell/` by spec 048 phase 2. The sidebar
draws it beside the token sparkline, at its full width and only while quiet chrome is off, so
under the default setting no dot is drawn at all. That is safe because the dot is no longer
what reports a loss: a lost daemon is the problem row's sentence, which no setting hides.
`healthdot.dom.test.tsx`: 4 tests.

### ToastHost: everything Tervin says without being asked

`ToastHost()`, no props. `position: fixed` at the bottom centre, `pointer-events: none` with
each toast `auto`, above the scrim because a toast reports something that has already
happened, including something a dialog started. **Two lists feed it and neither is converted
into the other**: `notices` are *conditions*, de-duplicated on their exact text and remembered
when dismissed, and `toasts` are *events*, two identical ones being two things that happened.
Both are drawn in the design's toast, both inside one `log` live region named "Notices", and
the clipboard's questions sit above them in a `.toast-question` card because each is a program
waiting on an answer and nothing here may take one away.

It replaced the notice rail, a band between the surface and the footer, and what that band
cost is the whole argument: it was `flex: none` above the only region that grows, so every row
it gained came out of the terminal, and the rows that caused it are the ones nobody has read
yet. `app.notices.dom.test.tsx`: 11 tests, two of them the 25vh cap and the arrival order,
which is the growth bound the notice rail had and the host at first did not.

---

## Controls

Six heights exist for a control and there is no seventh: **20** (state chip), **28**
(filter chip, band button), **32** (inline button, tab, bar chip), **36** (form control),
**44** (search pill, primary action), **56** (the command bar, until spec 048 phase 2 removed it). They are `--h-20`,
`--h-28`, `--h-32`, `--h-36`, `--h-44` and `--h-56`, and a literal in that range anywhere in
`ui/src` fails the test. A rung arrives with a role attached or it does not arrive: a height
chosen because a control looked small is how a system acquires seven button heights, every
one correct at the call site that added it.

One set, shared by the three chromes, because the geometry is global. It was two: four
surface rungs beside two chrome heights, on the argument that a control inside a surface is
chosen for how it reads while a control inside a band is the band's height less the air the
band leaves. That was true of those bands, whose 52 and 54 no surface rung could reach; the
bar is 56 now and the band under the terminal well is 28, both of them rungs, so the split
has nothing left to hold.

`--h-56` was read by the Glow top bar's band, and the command bar carried `--topbar-h` under
its own name, a band's height and a control's being two decisions that happened to agree.
Spec 048 phase 2 removed the bar. Both declarations are still in the stylesheets, and the
only rule that reads the rung is `.glow-topbar`, which nothing wears.
`ui/src/design/tokens.test.ts` carries the rung as unread until it does.

Every number below moved with those rungs. What each component is *for* did not, so a
control that was 26 and is 32 is the design's own size for an inline button rather than a
control that grew by accident, and a surface that reads wrong at its new rung is one the
phase that re-composes the surfaces owns.

### Button

| Rung | Class | Height | Radius | Size | Where |
|---|---|---|---|---|---|
| Inline | `.btn.btn-xs` | 28 | 8 | 11.5 | Inside a row of content, or inside a chrome band |
| Default | `.btn` | 32 | 8 | 12.5 | Toolbars, panel headers, the top bar |
| Form | `.btn.btn-lg` | 36 | 8 | 12.5 | A dialog's decisions, and a settings row's control |

Padding is 8 / 11 / 16 respectively. Every button is `white-space: nowrap; flex: 0 0 auto`
— a label never wraps inside a fixed height.

**One corner for all three, and the pair that used to be here is gone.** Paper Chrome pinned
radius 5 below 30 and 6 at 30, and `.btn-lg` was the one control in the product the second
half applied to. The design gives buttons a single corner, so both modifiers state a height
and nothing else and take `.btn`'s 8: keeping the pair through the remap would have left
the largest button in the product with a corner *tighter* than the default's, which is the
inversion the pair existed to prevent.

The bands follow the rung rather than the other way round now. The inline button's home is
the keyboard hint bar, which carries a 1px rule along its top edge and is 32 because it is a
28px control with 2px above and below.

Four fill recipes, one more than the three Paper Chrome names, and the fourth is named
rather than smuggled in:

| Recipe | Class | Treatment |
|---|---|---|
| Accent | `.btn-primary` | Filled `--accent`, label `--accent-ink`, 600. **One per view.** |
| Outlined | `.btn` | 1px `--line`, transparent, hover `--raised`. The unmarked case. |
| Danger | `.btn-danger` | 1px `--red`, red label, **never filled** — filled red reads as a state, not a choice. |
| Ghost | `.btn-ghost` | No border, `--muted` label, hover to `--ink`. |

Ghost exists for a control in a dense row — a Block's actions, a hunk's Stage and Discard —
where one border per action turns a list of text into a grid of boxes. The alternative to
it is an icon, and the rule above forbids an icon standing in for a word.

Disabled is 45% opacity on whatever the variant already is, plus `cursor: not-allowed`, and
it explains itself in the label or in a sibling line. Never a silent grey button. Pointer
events are deliberately **not** turned off; the reasoning is at `:disabled` in `base.css`
and in `docs/INDICATION.md` §5.

**Pressed is `--raised` with `--ink`**, on any recipe, for a button that is a toggle while
it is on. Not the accent: the accent means "this needs you", and a toggle that is simply on
is not asking for anything. It is the same fill as `:hover`, which is a real cost — a
pressed button does not change under the pointer — and the alternative was a second lift in
a sheet that has one.

### State chip — `.chip`

20 tall, radius 6, 10.5px, 1px border in the state colour with the same colour as text and
a transparent fill. Variants `.chip-teal`, `.chip-green`, `.chip-amber`, `.chip-red`; the
unmarked chip is muted, which is what a low-risk request takes rather than being given a
colour it does not mean.

Paper Chrome pins 20 / 4 / **11**, and the corner is the design's 6 rather than that 4. The
type scale has no 11px rung and must not grow one:
`--text-meta` is 11.5 and `--text-chip` is 10.5, one rung covering section labels, chips,
event tags and keyboard hints.

### The chip that asked for something, and is not here

`.chip-waiting` was the top bar's pending pill: 32 tall, radius 12, 12px sans, Paper Chrome's
amber block for its fill, outline and ink, drawn only while a count was above zero. The v3
cluster replaced it with the bell's badge, which spec 048 phase 2 replaced in turn with the
sidebar's waiting slot, and the rule left `base.css`, the way `.zone-bar`
and `.zone-rail` did: a rule with nothing wearing it is worse than no rule, because the next
person who needs a chip that *asks* for something finds a ready-made one and re-takes none of
the decisions inside it.

Two of those are worth carrying. Such a chip is its own control and never a `.chip` modifier,
because six pixels of height and one pixel of corner is the difference between a label you
glance past and a button you are meant to press. And its amber is the block rather than the
dot colour: the pill went in as `--tervin-amber` on `--tervin-amber-bg` and `contrast.test.ts`
measured that pair at 2.70 under Paper. The argument sits in `base.css` where the rule was,
`has_no_waiting_chip_rule_left_for_a_new_control_to_wear_without_re_deciding_it` holds the
absence, and the block's own numbers are still measured by `contrast.test.ts`.

The label that shortened below ~860px is gone with it, and so is the width that forced it:
the window minimum is 900 since spec 048 phase 2 and the sentence lives in the waiting
slot's live region, which is out of flow and has no width to run out of.

### Toggle — `.toggle`

30 × 17 track, 13px knob, the accent when on and `#2A2E2C` when off. The track's colour
transitions over 120ms; **the knob does not move over time.** A control whose position is
animated is briefly in neither state, and a switch is read by where its knob is.

**Nothing renders it.** Every switch in the product is a native `<input type="checkbox">`,
so this is a component the stylesheet defines and the interface does not draw. It survives
the rule against that because the brief names it and three passes have shaped it, and
because building it swaps a real checkbox for a `role="switch"` button in six files, which
changes the accessible control as well as the drawing. `design/components.test.ts` fails
when a renderer appears, which is the note asking to be deleted.

### Dot — `.dot`

6px circle (7 with `.dot-7`) in the state colour, the one round thing in the product.
Success dots sit at 0.55 opacity because green is the resting state; `.dot-unread` undoes
that for a result nobody has read yet.

---

## Rows

Five row geometries. Two more are argued in **The surface vocabulary** below: the table
row, whose columns start on the same x on every line including the header, and the run row,
which is a marker and a two-column grid rather than a line of content.

| Row | Class | Padding | Rule | Selected |
|---|---|---|---|---|
| List | `.list-row` | 12 / 13 | hairline bottom | 2px accent left border + `--panel` fill |
| Palette result | `.palette-row` | 8 / 14 | none | fill only |
| Block | `.block-row` + `.block-line` | 10 / 13, less the 2px marker on the left | hairline bottom | 2px accent left border; the same edge in `--line` on hover/open |
| Event | `.event-row` | 4 / 6 | none | nothing selects it |
| Tree | `.tree-row` | 2 / 13, less the 2px marker on the left | none | 2px accent left border + `--panel` fill |

**The tree row's number came from a complaint.** A `.list-row` is 41.68px at the meta rung,
so the file explorer showed fifteen entries in a full-height column and the first person to
use the built application said the tree was mostly air. Two pixels above and below puts the
same row at 20.68px and the same column at thirty; `components.test.ts` reads both numbers
back and fails if the second drifts toward the first.

It takes `.list-row`'s selection mark and drops its rule. It *is* a list of things you pick
one of, so the 2px border is right; but a hairline runs the full width of the column and
therefore straight across the indentation, which is the only thing carrying the hierarchy.
Its indent step is `--sp-4` rather than the panel inset for the same reason: at 13px a step,
six levels of a real repository spend 78px of a 220px column on nothing.

Its file-type marks are inline SVG on `currentColor`, not glyphs and not emoji: the bundled
faces carry neither folder nor sheet, and a fallback glyph's advance is the platform's to
change. Three shapes, not thirty — a mark per language is a legend the reader has to learn,
while the name beside it already says `.rs`. What a name cannot say at a glance is whether a
row opens, so the folder is the only mark that it is one.

**The palette row cannot be derived from `.list-row`.** It cancels all three of its
differences, and the three are one argument: a palette is read as a *block* of candidates
under a query, with the eye walking down it while the keyboard moves the selection — rules
between rows fight that walk, and a 2px accent border marks one row in a list that is mostly
unmarked, whereas here every row is a candidate and exactly one is always current. So the
mark is the fill, and height is left to the content. Hover and selection are the **same**
state and share one declaration: `onMouseEnter` moves the index, so a hovered row *is* the
row Return runs. Its corner is the overlay's, `--radius-modal`, because inside an inset list
the selection is a free-standing rectangle and the row is the width of the card rather than
a box you press between other boxes.

`.block-row` has no card, no border and no background at rest — the row *is* the unit, and
hover reveals it, which is what lets a 200-row scrollback stay scannable while still being
interactive. It is two rules because it is two things: `.block-row` is the container — the
line, then optionally an explanation, a note and an expanded body — and `.block-line` is the
line, and only the line is padded. **Its `padding-left` is short by 2px on purpose**: the
marker border sits outside the padding box, so subtracting it puts a Block's status dot on
the same left edge as the word in the `.panel-header` above the list.

Anything written *about* a Block — `.block-detail` for an annotation, `.block-explain` for
guided mode's sentence — starts at `--block-detail-indent`, declared as the sum of the row's
inset, the status dot and the gap after it rather than as the number it comes to.

**Its selected state is a class, not an attribute.** History draws a row's detail in zone 4,
so the leading edge has a third thing to say — *this is the row the panel is describing* —
and the accent says it. `.block-row.block-row-selected` is doubled deliberately, because
`.block-row:hover` is a class plus a pseudo-class and a single class would lose to it,
taking the mark away at the moment it is most obviously being read. The fill is the hovered
row's, so the *colour of the edge* is the whole difference between "the mouse is here" and
"this is the one". The row says it with `aria-current` and not `aria-selected`: that
attribute is defined only on an `option`, `row`, `tab`, `treeitem` or `gridcell`, and the
role that would let a Block row take it promises something the row is not — an `option` may
hold no interactive content, and this one holds a Bookmark button.

**The event row is the odd one, and the difference is what makes it a fourth geometry.** The
three above are rows in a list of things you can pick, and their left border is a selection
mark, transparent until the row is current. `.event-row` is a line in a Thread's log:
nothing selects it, its 2px left border is always coloured, and what colours it is the
event's own kind through `borderForKind`, so a permission request is amber whether anybody
is looking at it or not. The rule owns the marker, the inset and the 2px between rows; the
colour stays at the call site, because a rule cannot carry a value that changes with the
content. It is drawn twice — the Thread timeline on Agents, and the inspector's activity
card — at one shared vertical padding.

---

## Cards

### Permission card — `.permission-card`

A request, answered where it is shown. Radius **6**: the chip corner, which is what the
inner-card 6 remapped to and is a value kept rather than a role chosen; it sits inside the
inspector's radius-12 thread card: inset `--sp-2`, rows `--sp-2` apart, and a 1px border
whose **colour is the risk level**: red for critical, amber for high and medium, and
`--line` for low.

The colour is the one thing the rule does not own, and that is deliberate: there is no
risk-free permission card, so `low` names the neutral line rather than leaving the colour
off, and every level is written in one expression at the call site.
`design/tokens.test.ts` expands that expression and records the four names it can produce.
The approval sheet answers the same fact the other way — it is an `.overlay-surface`, so it
overrides `border-color` alone and lets the stylesheet's edge stand for `low` — and the
asymmetry is recorded rather than smoothed over. Both take their edge from the same risk
level with the same state colours, which is what stops two renderings of one request from
becoming two answers to "what does a critical request look like".

Inside it: a `.chip` carrying the level as a **word**, the `observed` chip when a decision
here cannot stop the action, a `.command-echo` holding the command, and the decisions.
**The command is drawn exactly as it was received** — `$DATABASE_URL` is the variable and
never its contents.

---

## The ones the brief does not name

### Fact list — `.fact-list`

A `<dl>` of key/value rows. **Key column 118px**, values at 11.5px in `--ink-2`, rows 6px
apart, keys and values aligned on the first baseline so a value that wraps does not float
its key to the middle of the pair.

118 is the narrowest of the reference build's 118 / 150 / 168 rather than the widest,
because the choice is measurable: `ui/src/design/columns.test.ts` reads the glyph advances
out of the bundled IBM Plex Sans and asserts every key this product draws fits inside it. A
key column wider than its longest key is a gap between a label and the thing it labels.

A real `<dl>` with `<dt>`/`<dd>`, because the pairing is the content, and a tooltip is not a
label: `docs/INDICATION.md` §5 records that nobody has checked whether the shipped webview
opens one at all.

**A value's tone goes on a span inside the `<dd>`, never on the `<dd>`.** `.fact-list dd`
sets a colour at (0,1,1) and `.tone-amber` is (0,1,0), so a tone written on the element
loses to the rule that makes the list a list — the number renders, reads as `--ink-2`, and
looks exactly like the four facts that are not worth looking at. Nothing fails when that
happens, which is why `surfaces/history/plan-history.dom.test.tsx` asserts the absence directly.

### Command echo — `.command-echo`

A command quoted inside chrome. Radius 12, 1px `--well-line`, filled `--well`, text in
`--well-ink` at 11.5px mono, padding 8 / 10, wrapping at any character.

**It is not the Block** — no prompt glyph, no state border, no meta line, and nothing here
is a unit of scrollback. **It is not the well** — the well is a live surface a program is
drawing into, and this is a quotation of one line. It takes the well's material rather than
the chrome's so a command quoted in a card reads the same as the command in the pane, under
any chrome. `--well-line` and not `--line`, because a chrome hairline around a dark slab
under Paper is a bevel. This component is where the secret-value rule above lives.

### Changed-file link — `.file-link`

Transparent, zero padding, no border, **mono text in the accent**, hovering to
`--accent-hi`.

**This is the one sanctioned use of the accent as text in the product.** The accent
discipline in `docs/DESIGN.md` lists where it may appear — a 2px nav underline, a 2px left
border on a selected row, a 1px button outline, a prompt glyph, a fill on a button no taller
than the 44 pill rung, and the far stop of the mark's gradient, and every one of those is a line or a fill. The
exception is written down here because an exception nobody can find is an exception
everybody copies.

What earns it: these rows leave the surface. Every other line in the context inspector
describes the Thread already on screen, and one of these crosses to Review with that file
selected. There is no chrome to carry the affordance, because twelve bordered controls in a
330px column read as a form. So the colour is the affordance, which is what a link has
always been. Not underlined — a second horizontal line per row at this density stops the
column being scannable. The status marker beside the path stays `--muted`: it reports what
changed, and it is not part of the link.

**The diagnostics dock wears it for a second reason too.** There the colour carries weight
the inspector's does not: a path Tervin has *observed on disk* is drawn as a link and one it
has not is drawn as plain text in the same row, so the colour says which of the two this is.
The accent covers the file name; the directory before it stays `--dim`, because it is
`.path-label` inside the link and the affordance belongs to the name that identifies the row.

### Path label — `.path-label`

A path drawn as two spans: the directory, `--dim`, and the file name, inheriting. Both can
shrink, so a name longer than its column still ellipsizes rather than overflowing — but the
directory's shrink factor is `999` against the name's `1`, and shrink is distributed in
proportion to factor times basis, so the directory absorbs effectively all of it and the
name only starts to give once the directory has gone. End-clipping throws away the half a
reader is looking for: `ui/src/surfaces/review/ReviewSurface.tsx` in a 236px tree becomes
`ui/src/surfaces/review/Rev…`, the directory drawn again on every row and never the name that
tells one row from the next.

Worn by Review's changed-file tree, the repository panel beside it and the diagnostics dock
— the lists drawn in columns narrower than the paths in them. **The context inspector's rows
deliberately do not wear it**: they are `.file-link` in a 330px column, wide enough to tell
two files in the same directory apart, where end-clipping usually clips nothing. A rename is
not split either: two paths and an arrow are one sentence.

### Field list — `.field-list`, and the log frame beside it

A framed box around a list of rows in a Settings field: 1px `--line`, radius **6**, and a
hairline between rows that the *rule* owns rather than each row. `:not(:last-child)` is the
half no call site can express, and a rule written per row leaves the last row of every list
carrying a line under it and nothing beneath — a rule separating a row from the *field
below* rather than from another row.

Radius 6 and not the button's 8: this is a card of rows inside a dialog's card, not a box
you press. The same rung-by-proximity correction the permission card took, and it carries
the same note: the rule drew 6 before the Glow remap and draws 6 after it, so which role an
inner card belongs to is a question the phase that re-composes Settings answers.

**`.field-log` is the second frame, for the two lists that are read as a block** — the alias
table and the audit log, the two in Settings that scroll. Nothing selects a row of either,
both are two columns read across and hundreds of rows read down, and at that density a
hairline every 21px is a grey field with text in it. It is the palette row's argument one
component over. So this one owns the row inset instead, `--sp-0` above and below.

The padding stays at the call site in both. A row is a radio and two columns, or a dot and a
sentence and two buttons, or a whole column that expands.

### ANSI swatch — `.ansi-swatch`

One slot of a terminal palette, as a chip on the well: 12 square, radius 6, 1px
`--well-line`. Two previews draw the strip — six slots in the palette picker's card, sixteen
in the editor — at one size, one corner and with the same edge. The edge is the **well's**
and not the chrome's, because both strips are drawn on the well and a near-white rule around
every slot on a near-black background under Paper is a bevel. And an edge at all, because a
slot equal to the well paints nothing without one — `ansi black` equal to the well is a real
palette, and the contrast report flags it as its own finding.

### Chrome swatch — `.theme-swatch`

32 square at radius 6, 1px `--line`, inside the button that selects a chrome. The diagonal
gradient is the **one legitimate hard division of colour** in a component and it is not a
hardcode: every stop is read off the `ChromeTheme` object, so the swatch moves when the
chrome does — and it can draw the chrome you are *not* in, which no token on the running
document can say. That is the whole reason the control exists, and it is why the
`background` stays at the call site while everything geometric lives in the rule.

**Three bands, not two, and the middle one is what makes the pair readable.** `bg` against
`well` alone is honest and illegible under Graphite: `#141514` against `#0E0F0E` is a seam
of 1.05:1 that no screen resolves, so the honest drawing of one chrome looked like a
placeholder beside the other. `panel` in place of `bg` does not fix it — Graphite's `panel`
is `#1B1D1C` against the same well, thirteen values, still invisible. So a third stop in the
drawn chrome's own `line` — the token that separates furniture from well everywhere else —
runs between them: `#232624` under Graphite, `#DCD6C9` under Paper, at 3% of the run, which
across the 32 square's diagonal is 1.4px, the weight `line` carries wherever else it is drawn.
`accent.test.ts` reads the stops apart and holds two claims: every band ends exactly where
the next begins, so no seam is a blend; and under each chrome every seam measures at least
as far apart as `bg` against `line`.

### Nav badge: the rule that went with the dock

**There is no `.nav-badge` rule any more, and this entry is what it decided.** It was the
footer dock's count beside a surface label: 10.5px mono, tabular figures, `--dim`, **no
chip**. The dock went with phase 2b and the surface rail drew the Glow `Rail`'s own
`.glow-rail-badge` instead, which was amber and counted one thing, what is waiting on you.
The rail went with spec 048 phase 2. The one count left in the navigation is Review's
changed files, read from the same `badgeFor` and drawn as a bare muted number, and what is
waiting is the waiting slot's.

Two decisions are worth keeping and are kept in `base.css`, as prose where the rule was.
A count beside a label is a bare number and never a chip: a chip around one digit is a
control-shaped thing that cannot be pressed, inside a button that can. Tabular figures
belong to that, because 1 and 2 must not move the label beside them as the count changes.
And the ink was `--dim` rather than a state colour, because the surfaces that carried one
counted different things and a colour would have been several meanings on one hue; the
rail's badge could be amber precisely because it counted only the one, and the waiting slot
reads the attention colour for the same reason.

Deleting it was the `.chip-waiting` treatment: an orphaned rule is worse than an absent one,
because the next person to want a count beside a label finds a ready-made treatment and
wears it without re-taking any of the decisions in it.
`keeps_no_nav_badge_rule_in_the_sheet_now_that_nothing_wears_one` in `components.test.ts`
now holds both directions, the sheet declaring no such rule and no source wearing the class.
It replaced a test whose last assertion had gone vacuous: the call site in `App.tsx` was
gone, `indexOf` returned -1, and the check ran against the whole file from position 0.

### Tab label

29 tall, mono at 11.5px. An unselected tab has **no chrome at all** — no fill, and no edge
that paints, on any of the four sides the strip can sit on. The selected tab is **the near
end of the well**: `--tervin-well` behind it, `--tervin-well-ink` on it, a 1px
`--tervin-line` rule on three sides, and the fourth — the one facing the well — left
transparent, with the two corners on that edge square and the other two at `--radius-panel`.
Selection is still weight and colour as well: 600 against 400.

Every tab reserves the 1px in `transparent` whether or not it is selected, so gaining and
losing the rule does not move the eleven tabs after it sideways — the same reservation
`.nav-item` makes for its accent border. The weight costs no layout either, because a
monospaced face draws both on the same advance.

**Why the selected tab takes a fill at all.** The well below is the subject of zone 3 and a
*row* of buttons competes with it, which is why an unselected tab still paints nothing and
the strip itself paints nothing. What weight alone could not say is which rectangle the row
belongs to: with three tabs open, and especially with the panes hidden behind another
surface, the strip and the well read as two unrelated rows, and the fill is what makes them
one shape. It is not a new colour — it is the colour already directly below it — and it is
not on its own a state, which is why the weight and the colour stayed rather than being
replaced by it.

Styled inline in `App.tsx`, and written as four side colours rather than a `border`
shorthand with one override. The two paint identically; they differ to CSSOM, where a
shorthand holding a `var()` becomes a pending substitution as soon as one of its longhands
disagrees and every property it covers then serialises as an empty string — so the three
ruled sides would be asserted against nothing and would pass however they were drawn.
`design/components.test.ts` pins the form as well as the values, and
`app.zones.dom.test.tsx` reads them back off a mounted tab in all four strip positions.

### Surface navigation — `.nav-item`

32 tall, label in `--muted` at 400, active is `--ink` at 600 over a 2px accent bottom
border. The border is reserved on every item rather than added to the selected one, so the
label does not shift 2px as the selection walks the row. A pill per item would read as a row
of buttons rather than as a statement of where you are.

**No surface is switched with this any more.** It was the top bar's own row of surfaces and
then the footer dock's, then the surface rail's and the Glow `Tabs` in the bar; the surfaces
are rows in the sidebar now, and none of those was this rule. Two readers are left, one of each form: `MarkdownView`'s
file strip across, and Settings' section rail down.

**Stacked — `.nav-col > .nav-item`.** Settings' section rail is the same component read down
instead of across. **36** tall, radius **12**, full width, and the selected row is the accent
as the fill with the label as `--accInk`. The bottom border is switched *off* rather than
left at zero width so the box stays exactly 36 under `box-sizing: border-box`, and the 2px
leading edge is still reserved on every item and still takes the accent on the selected one:
under the fill it is invisible, and it is what the row marks itself with if the fill is ever
taken away.

The height is load-bearing twice. It is under the 44 at which an accent fill stops being a
control, so a rail row that grew past the pill rung would have to give the fill up; and at
the inline rung the fill is tighter around the letters than the corner on it can survive.
`design/accent.test.ts` measures the box this rule declares, which is why the stacked rule
carries a height instead of inheriting the bar's.

**The fill is not a surface used as a selection mark.** `--raised` is Paper Chrome's
`panel2`, `#EDE9E0` against the dialog card's `#F5F2EC`, so under the light chrome a mark
made of it *sank* into the rail while every other selected row in the product lifts. The
accent does not invert between the chromes: it is the same value under both, and the label
is a hole in it.

### Settings row — `.setting-row`

A label and a sentence on the left, one control on the right, and a hairline underneath —
**including under the last row**, which is the one place in the Settings dialog where that
is correct. A `.field-list` is a bordered card, so a rule under its last row separates a row
from the field below the card; a settings row has no frame around it, and there the rule is
what says the section continues past the fold.

It is written in `base.css` and cannot be written at the call site:
`owns_the_hairline_so_the_last_row_cannot_carry_one` bans `borderBottom` across
the Settings folder, ThemeEditor, Triggers and ProjectInstructions. That ban forbids a *row*
deciding its own separator; this is the row's class deciding it once for all of them.

**Its control is `--h-36`, not the default 32**: `.setting-row .btn`, and the corner no
longer moves with the height: the design has one button corner, so the rule states a height
and nothing else.
The row pins the geometry rather than the button: a settings row is a sentence with one
decision at the end of it, sized against the two lines of text beside it. Not `.btn-lg` at
each call site — that rung is "a dialog's decisions", the four or five controls a person is
choosing *between*, and this button is not one of a set.

### Empty state — `.empty`, and the list rung beside it

What a surface draws instead of its rows, and what one list draws while the groups around it
still have some. Two rungs and one ink: `.empty` is 26px of air on a 62ch measure — a
paragraph somebody stops to read — and `.empty-row` is the same sentence at the row inset
those lists already use, `6px 13px`, so it sits where a row would rather than pushing the
next group 26px down a Settings dialog. Both are `--muted`, deliberately the same, because
an empty state is the same *kind* of sentence in both places.

**The rule is the content, not the box.** An empty state names one action and offers the
route to it. "Nothing here." is a report of the state and nowhere to go; the model is the
palette's own: *"No matches. ⌘⏎ runs it in the focused pane."* The route is one of three, in
this order of preference:

| Route | What it is | Where it is used |
| --- | --- | --- |
| chord | An action id, printed as the user's own binding by `Shortcut` | 13 routes across 11 surfaces |
| control | A `<strong>` naming a button on screen beside the sentence | 10 |
| path | A file, a directory, or the event that fills the list | 8, each with a written reason |

`path` is the honest answer where Tervin refuses to write the thing that would fill the list
— `.tervin/` is read and never written, and the audit log is the rules engine's — so a
button there would be a capability the product declines to have. It is not a way out of
writing a sentence: every one of the eight is pinned by name in
`components/empty.dom.test.tsx`, so a ninth is a decision somebody makes in that file.

**The chord is read from the bindings, never written down.** `Shortcut` takes an action id
and an `otherwise` — a *noun phrase*, because it stands in the slot the key cap would have
taken — and prints neither when `ACTION_STATUS` says nothing dispatches the action. Three
ids in that table are `where: "none"`; a key cap for one of them is a dead end wearing the
costume of a way out.

**One route per screen, not per element.** History draws its Blocks in one column and counts
them in the other, and on a fresh profile both are empty — so the list owns the chord and
the summary beside it says what it will hold. Two key caps six inches apart for one action
reads as two things to do.

### Panel header — `.panel-header`

38 tall, 13px inset, hairline bottom, an uppercase 10.5px `.label` plus a dim explanation on
the same line.

---

## The v2 surface vocabulary, and where it went

**Six components once, and two are left.** This was what every surface was built out of
before the Glow library, and phase 2c re-composed seven surfaces onto Glow instead. 2c's
retirement task deleted the four that lost their last reader along with their stylesheet
rules, and this section is the record of where each rule went. What survives is the surface
header and the run row, both still drawn by
[`ui/src/surfaces/specs/Surface.tsx`](../ui/src/surfaces/specs/Surface.tsx), which phase 3
moved out of `components/` into the one surface that reads it: `surfaces/specs/SpecsSurface.tsx`
is the whole of its readership, so the file is that surface's rather than shared. When Specs is
drawn from Glow, this section goes with it.

| Went | To | What carries the rule now |
|---|---|---|
| `FilterChip` · `.filter-chip` | the Glow `Chip` with `kind="filter"` | `aria-pressed` is written by the component and the accent fill is `.glow-chip.is-filter.is-selected`, which is one of `design/live.ts`'s live-state selectors, so the gradient is allowed by the rule rather than by an exception. The corner is `--radius-chip`. `chip.dom.test.tsx` holds the pressed state, the call-back and the badge; the rung's own enumeration moved to `components.test.ts`. |
| `DataTable`, `DataRow`, `Cell` · `.data-table` and its four | the Glow `Table`, `Row` and `Cell` | A real `<table>` with `<th scope="col">`, which is the honest fix this section's own note said it could not have while the header had to be sticky over a grid. The column template a call site wrote twice is the browser's; `layout="fixed"` is the one layout decision a caller still makes. A truncating cell keeps the whole of itself in the row's `title`. `table.dom.test.tsx` holds all of it. |
| `NoticeStrip` · `.notice-strip` | nothing, and it never had a reader in the v3 shell | The Glow `Toast` is what the shell says things with. It stacks and it times out, which is the opposite of what the strip refused to do, and that difference is argued at the toast rather than here: a toast reports something Tervin did, and the strip was for something a reader did to a repository. If that second thing needs saying again, it comes back with the surface that needs it. |

The geometry of the two that remain is in `base.css` beside the argument for each number and
`ui/src/design/surface-vocabulary.test.ts` reads it back out. The run row carries two rules
about *behaviour*, which are invisible in a declaration, so that file also mounts it and
reads them back out of the rendered markup: **a run's state is a word and not only the
colour of its seam; a percentage a program stated about itself is text, with no track behind
it and no denominator invented to draw one.**

### Surface header — `.surface-head` / `.surface-title` / `.surface-line`

A mono uppercase kicker, a **22px / 600** title, and **one** 12.5px `--muted` line on a 76ch
measure. Identical in every place that draws one, with 4px between each of the three.

**The one line is the component.** The rule is one sentence of explanation per surface, on
the ground that a surface needing two is a surface that is not clear, and the way that rule
dies is a header that can hold two. So `SurfaceHeader` takes a `string` rather than a node,
and the measure leaves nowhere for a second paragraph to sit that does not look like a
mistake.

The kicker is `.label`, the section-label role the rest of the product already wears —
10.5px, uppercase, .08em, the chrome's mono face, `--muted`. There is no `.surface-kicker`.
The title is an `h2`: the application's own name was the only thing above a surface while the
command bar stood, and is in the sidebar's head since spec 048 phase 2 removed that bar, and a
heading level chosen to get a font size is the defect `.title` removes.

### Run row — `.run-row` and its seven parts

One command you typed, or one turn an agent took. They are one component because in this
design they are one record, told apart by *who ran it* rather than by which list they live
in. A 2px seam, `❯` in the accent, the command in mono, an optional percentage, the state
word, the meta (`41.2s · exit 101`), and a second line at 10.5px mono `--dim`:
who · gate · seal.

The rungs are the ones the scale already has: **12.5** for the glyph and the command,
**10.5** for the state word and the second line, **11.5** for the meta. There is no 11px rung
and there must not be one. Up rather than down: the state word beside the meta is already on
the 10.5 floor, and a duration set at the same size as the word reads as a second label
instead of the fact under it.

**The seam is 2px at radius 2 and it does not move.** The radius is half the bar's own width,
so its ends are round rather than its corners cut — it is `.dot`'s `50%` at a different aspect
and is not a rung on the radius scale. The redesign specifies a striped gradient looping
forever beside a running run; that is refused on the waiting dot's precedent, and
`docs/DESIGN.md`'s Motion section carries the argument. The seam is the accent while the run
is running and `--hairline` when it is not, and the word `running` on the row is what actually
says so.

**The body is a two-column grid, and the reason is a measurement nobody can take.** The prompt
glyph is column one and everything else is column two, so the metadata line starts exactly
where the command starts with no number written down. The reference build writes
`margin-left: 23px` there — one advance in the mono face plus a gap — and `--font-mono` is the
terminal's face and a user setting, so that 23 is right for whoever measured it and wrong for
everybody who changes their font.

Three props are required and each is the honesty rule in a type signature. **`state`** is the
word, so there is no way to draw a run whose state is only a seam colour. **`gate`** is what
Tervin could have done about it — *can be stopped*, *cannot be stopped*, *not known* — and the
third is an answer rather than a gap, because a run drawn with that slot empty would be
claiming to have been gated by a check nobody ran. **`actor`** is a plain noun: `You`,
`Claude Code`, `Codex`, never an identifier. `seal` is optional and absent where there is
none: an open run has not been sealed, and an empty seal drawn anyway would be a claim about
the record.

The detail a surface hangs under a run goes in `.run-detail`, drawn only when there is one and
placed explicitly as the second thing in column two. It has to be told that: the glyph is
locked to column one and the two lines above it to column two, so an unplaced child arriving
after them is auto-placed at the start of the next row — under the glyph, in the track sized
to fit that one character, stretching the track the grid exists to keep narrow.

### Plan step — `.step-row`, a modifier on the run row

Three declarations, and each is a place where "a step" and "a run" genuinely differ.

**The hairline is the numbered list's, not the run row's.** `.run-row` is drawn in three
places and only the plan is a list read straight down; the Ledger's runs are separated by
their own seams and their metadata, and a rule under each would make a table out of a history.

**14 above and below, where `.run-body` gives 7 and 14.** The class's asymmetry is right for
the row it was written for: a run carries `.run-sub` under the command, so the extra space at
the bottom is the gap after a *pair* of lines. A plan step draws no sub-line — no runtime
tells Tervin which step it is on — and the same padding on a single line puts the text visibly
above the middle of its own row.

**`.step-title` is `--text-subsection`**, the nearest rung to the design's 14.5, with
`text-wrap: pretty` because these are sentences a person typed and a step should not end in
one orphaned word. The strike-through on a skipped step stays at the call site: that is state,
and this is geometry.

### Event feed row — `.log-row`

One line of the Debug surface's feed: a time, a kind, and what happened. Inset `--sp-0` /
`--sp-6`, gap `--sp-5`, `--text-secondary` at line-height 1.55, and `align-items: baseline`.

**Baseline is not interchangeable with centre here.** The kind is set in a different face and
at a different size from the message beside it, so centred boxes put two texts on two
invisible lines and the row stops being a row — which is the whole reading model of a feed:
scan down the timestamps until something stands out, then read across.

**The hover is the one thing the surface could not have written for itself.** There is nowhere
at a call site to put a hover, which is how a feed of two thousand lines ended up with no way
to tell which line the pointer is on while you read across it. `--tervin-panel`, the same lift
every other row in the product hovers to. The 1.55 leading is the other number with a reason:
this is the one list where a line routinely wraps, and tighter than that the two halves of one
event read as two events.

**`.diagnostics-dock.is-framed`** is the rule between the feed and the dock, a modifier rather
than the base rule on purpose. Debug draws the two as one bordered region, where there is no
well edge to borrow and the boundary has to be drawn; the unmodified dock sits under a well
that already draws its own hairline all the way round, and a second edge a pixel below the
first is one boundary drawn twice. `--hairline` and not `--line`, because this divides two
parts of one framed region rather than two regions.

### Empty state, redrawn — `.empty-lead` / `.empty-way`

The box is still `.empty`: 26px of air, a 62ch measure, `--muted`. What the redesign adds is
the shape of the sentence inside it — the absence at **16px** in the page's own ink, then the
way out under it at **12.5px** `--muted`. Never an icon and never an illustration: a picture
of an empty box says what the box says.

**Two rungs and deliberately not a component.** `ui/src/components/empty.dom.test.tsx`
enumerates every empty state in the product by scanning the sources for the literal
`<div className="empty">` and matching the prose inside it against a recorded fragment. An
`<EmptyState sentence={…} />` would move sixty enumerated sentences behind a prop and leave
one site where there were sixty, with nothing failing to say so. A component that costs a
machine-checked claim is not a saving.

---

## Surfaces

**Overlay** (`.overlay-surface`): `--overlay` fill, 1px `--line`, radius **16**, the one
allowed elevation `--shadow-overlay`, which is each chrome's `--tervin-elevation-3`. Over
`.overlay-scrim` at `--tervin-scrim`, which fades in over 120ms while the card itself does
not move. Both are the chrome's, so the flat chromes keep the shadow and the wash they have
carried since the two-chrome split and Glow states deeper ones for a near-black glass page;
`docs/DESIGN.md`'s token table has the three values. Escape
always closes; the first row is preselected. The rule is the whole card and the call site adds
only a width and a height. Two exceptions, both recorded rather than tolerated: the approval
sheet moves its `borderColor` to the risk level, because the level is what a reader takes in
before the command, and it overrides `overflow` to `auto` because it is the one dialog with no
inner scroll container. A dialog's heading is `.title`; a heading with a size written on it is
drift.

**Well** (`[data-pane]`): one per pane, radius **10**. That is `--radius-well`, which is its
own name and has not moved while overlays went 10 to 12 to 16, and `overflow: hidden` so the
corner cuts the terminal's rows. The pane box behind it takes the same radius, so the 1px accent hairline
marking the focused pane follows the corner instead of crossing it.

**Bars inside the well** — `.well-strip`: the class owns colour and nothing else. Each bar
keeps its own border, because a one-line mark and a two-line panel with two buttons are
genuinely different bars. What they may not each own is the material: their colours are the
well's, never the chrome's, and `design/well.test.ts` fails on a chrome token named inside one.

**Marks on the well's edge** — `.well-mark`, worn with `.well-strip` by the four bars that are
one line of text on the grid: the sticky command header, the broadcast and secure-input marks,
and the vi-mode scrollback strip. `--h-28`, inset `--sp-3`, `--text-meta`, and the face is
`--tervin-font-mono` — *the pane's* terminal font, because a bar drawn over the grid follows
the grid. The three `.well-strip` bars that are sentences with buttons in them deliberately do
not take this. `BROADCAST_STRIP_H` in `TerminalPane` is the same 22 in TypeScript, and
`design/terminal-surfaces.test.ts` holds the two equal.

**The pane header** — `.pane-head`: which pane this is, where it is, and what is true of it, on
one line inside the well's top edge. `--pane-head-h` (**29**, which is `--h-28` plus the hairline
it rules itself off with — see Geometry in DESIGN.md), inset `--sp-6`, gap `--dc-3`, `--text-meta`
in `--tervin-well-ink-2`, with a `--tervin-well-hairline` underneath. **Drawn only when the pane
tree holds more than one pane**, or while a name is being typed into it; a zoomed pane keeps it.
On a single resting pane the name element alone survives, as `.pane-name-only`, because it is what
`PaneTree` labels the pane's `role="group"` by.

**It is the one bar on that edge that is not a `.well-strip`,** and the difference is what it
is. Every other bar there is Tervin interrupting — a broadcast mark, a lost supervisor, a
sticky command — and each is painted on `--tervin-well-raised` so it reads as a thing laid over
the grid. This one is not laid over anything: it is the top edge of the well wherever it is
drawn, and a fill would make the well start one line lower than it does. `nowrap`
with `overflow: hidden` is what stops a narrow pane wrapping the header onto a second line and
painting it over the first row of output; the elastic items inside are `.truncate`.

`.pane-head-facts` is the tight group at the right-hand end — the shell, what the pane can see,
and what is running — at `--sp-1` rather than the header's `--dc-3`. Three things separated by
middots are one sentence; at the header's gap the middots stop reading as punctuation and start
reading as three more items in the row.

**Bars outside the well** — `.pane-bar`: the `remote` label above a pane and the exit notice
below it. `--h-20` as a `min-height` so a wrapped sentence still fits, inset `--sp-3`, filled
`--tervin-raised` for the reason the status bar gives: a floor is not the brightest thing in
a room. The edge stays at the call site, because that is the half the two differ in.

**Review's changed-file list**, `.review-tree`: **236** wide beside the diff, the attribution
at its foot, and a `--line` rule on the edge it meets the diff on. It had a second placement,
`.review-dock`, the same list **172** tall above the diff, chosen when the surface had
collapsed to one column below 860px; the window minimum, 1280 then and 900 now, puts that width out of reach, so
the rule is deleted rather than kept as one nothing wears, which is the call `.zone-bar` got.
**The token outlives it**: `--review-dock-h` is what `.diagnostics-dock` reads, so 172 is still
a decision one component makes rather than a number nobody uses. What it buys is four
`.list-row`s and part of a fifth, and the part of the fifth is what tells a reader the band
scrolls rather than ends.

**Empty state** — `.empty`: 26px inset, 12px muted, `max-width: 62ch`. It says what would
appear here and how to make it appear. An empty state naming a key that would do nothing is a
dead end, not a hint.

**Resize handle** — `.handle-col` / `.handle-row`: a 5px line with a 15px hit area, the accent
while hovered or dragging. The line is what is right to *see* and the wrong thing to *hit*; the
pseudo-element widens the target without thickening the line.

**System notification**: macOS surface, greys and corner, up to three inline actions. At that
point it is the OS speaking, so it matches the system it sits on rather than this product.
There is no token for its corner: `--radius-system` held 12 and nothing read it for four
specs, and an unread name is a decision with no consequence: if one of these is ever drawn
from this stylesheet the corner comes back with the rule that needs it.

---

## Fixed columns

A column here is a pixel width holding a string, with no `overflow` rule. It does not clip and
it does not scroll: a string too wide for it paints across whatever is beside it. Every one is
measured out of the bundled `woff2` in `design/columns.test.ts` — advances summed per
character, kerning ignored so every number is an upper bound.

| Column | Where | Width | Holds |
|---|---|---|---|
| Clock | Thread timeline | 52 | a 24-hour time in tabular figures |
| Event kind | Thread timeline | 116 | the longest name in `events.rs` |
| Detail indent | Thread timeline | derived | the two columns above plus two gaps |
| Deck title | Deck | 150 | a Thread's own name — **truncates** |
| Deck runtime | Deck | 118 | a profile or runtime name — **truncates** |
| Deck task title | Deck | derived | title + gap + runtime, so the states line up |
| Change marker | Inspector footer, Review tree, repository panel | 10 | one letter from `markerFor` |
| Fact key | `.fact-list dt` | 118 | the longest `<dt>` the product writes |
| Diff gutter | Review | 44 | five digits in the user's mono face |
| Diff sign | Review | 10 | `+`, `−`, `\` or a space, in the same face |
| Deck state | Deck | 118 **floor** | a state word, sometimes with `· observed` |
| Step ordinal | Plan | 22 **floor** | three tabular digits |
| Instruction kind | Settings, instruction list | 168 **floor** | `Copilot instructions`, in the user's mono face |
| Section rail | Settings | 186 | the longest section name, with clear space |
| Name | Settings, five lists | 150 | a shipped runtime name — **truncates** |
| Row label | Settings | 90 | `Tabs`, `The + button`, `File explorer`, `Use` |
| Shell | Settings | 96 | a shell's name, and the supervisor row under it |
| Action | Settings, keybinding editor | 190 | the longest label in `DEFAULT_BINDINGS` |
| Rule name | Settings, policy rules | 170 | the longest name in `default_rules()` — **truncates** |
| Audit stamp | Settings, audit log | 140 | `toLocaleString()`, 12-hour form — **truncates** |
| Audit actor | Settings, audit log | 94 | a runtime id — **truncates** |
| Audit phase | Settings, audit log | 68 | `requested`, `decided`, `pre_exec`, `post_exec` |
| Audit decision | Settings, audit log | 62 | `allowed`, `denied`, `asked` |

**A floor is the answer where a fixed width is not, and it makes a different claim.**
`minWidth` cannot clip: content wider than it widens its own row rather than painting across
the column beside it. So what the number buys is alignment and not safety, and the failure it
prevents is a list whose rows stop starting on one edge. The three floors above are floors
because the string is one Tervin does not fully control — a state can carry a marker, and an
instruction label is drawn in the terminal's own face.

Two rules come out of that table. **A derived width is written as its sum**, never as the
number it comes to: a literal with the derivation in a comment goes quietly out of line the day
a spacing token moves. And **a column holding a string Tervin did not choose truncates**,
because no measurement can bound a name the user typed; what is measured for the rest is the
vocabulary Tervin ships, so the ellipsis is the exception rather than the normal reading. The
audit log is where both bite: its timestamp is `toLocaleString()`, whose width is the
*reader's* locale rather than anything the product decides, and its actor is a runtime id, of
which `claude-code-acp` — one this product ships — is 87.55px.

**The mono face reaches no fixed column and three floors.** Every fixed column above is drawn
in the bundled IBM Plex Sans; `--font-mono` is the terminal's face and a user setting, so a
fixed column drawn in it would be a number nobody can measure.
`components/agents.dom.test.tsx` asserts that on the three agent surfaces and
`surfaces/history/plan-history.dom.test.tsx` on the other three: no fixed-width box holds text in the
terminal's face without truncating, and the surfaces render identical markup under every face
the picker offers.

The diff's two and the instruction kind are the stated exceptions, because a line number, a
sign and a filename are furniture around machine text and belong in the machine's face. The
first two are drawn at `--text-meta` rather than at `--font-mono-size`, which `⌘=` moves
between 9 and 32 — the frame around the code does not grow when the code does. All three are
measured against Plex Mono standing in for the class, and `design/columns.test.ts` states the
ceiling in em — 0.66 for the gutter, 0.87 for the sign, 0.646 for the kind column — so a face
nobody here can open is still a face somebody can check.

---

## What this document cannot say

Nothing here has been rendered. jsdom performs no layout and does not resolve `var()`, so
every test behind these numbers is a claim about which declaration a surface reaches for and
what value the stylesheet gives it — not a claim about pixels on a screen. "The dialog's
decisions are 30 device-independent pixels tall" is a screenshot's job, and nothing in this
repository takes one.

The raw exit grep, `grep -rn "height: 2[0-9]" ui/src/components/`, also matches
`terminal-select.dom.test.tsx`'s `height: 24 * CELL_HEIGHT` — a fake viewport for a synthetic
terminal, not a control. The test scans shipped sources only, which is the scope the criterion
means.
