# The component vocabulary

Every component Tervin draws, with its pinned geometry. One file, one set of numbers.

[`docs/DESIGN.md`](./DESIGN.md) is still the authority on colour, type, spacing and
layout; this is the authority on *controls*, and its Components section points here
rather than repeating a value that could then drift from this one.

Nothing in this document is decorative detail. Spec 20.9's argument for writing it is
that Paper Chrome's own component list enumerates nine things — Block, Row, Pill, Card,
State chip, Permission card, Dialog, Diff, Palette — and the product ships eight more
that it never names. A component nobody named is a component nobody pinned, and that is
how a system ends up with five button heights across two radii and three fill recipes,
each of them correct at the call site that added it.

**The numbers here are enforced, not published.** `ui/src/design/components.test.ts`
reads them out of `ui/src/design/base.css` and fails when they move; it also fails on a
control height written anywhere in `ui/src` outside the pinned set, which is the exit
criterion this document exists for. `ui/src/components/components.dom.test.tsx` renders
each component once under each chrome and asserts none of them branches on which chrome
is in force — with two regions cut out of that comparison, both in Settings → Appearance,
which is the one surface whose *subject* is the chrome: the chrome picker's pressed
state, and the terminal-palette previews, which spec 20.4 deliberately draws on the well
each chrome actually paints. Both exclusions carry a companion assertion that the region
is genuinely there and genuinely chrome-dependent, so neither can hide a control that
stopped working.

The overlay has a pair of its own, because it is the one surface every dialog in the
product draws: `ui/src/design/overlays.test.ts` walks the sources and the stylesheet, and
`ui/src/components/overlays.dom.test.tsx` mounts eleven dialogs under each chrome and
reads the fill, the corner and the shadow back through the cascade — so a card that wears
the class and then beats it inline fails there rather than in a screenshot nobody takes.

The eleventh is the Unicode picker, and it arrived after the list was written. That is
the shape of the defect this pair is for: the source walk is a floor and catches every
card, while the mounted set is enumerated by hand and a dialog can be added to the
product without being added to it. The list is not derived from the sources, because the
mounted half needs each dialog's props and store state — so the guard against a twelfth
going unmounted is the source walk beside it, and the two are read together or neither
means what it says.

---

## The two rules that are not geometry

**A state reads as a word.** `waiting`, `running`, `done`, `failed`, `paused` — the chip
carries the word and the colour reinforces it. An icon never replaces a state word, and
a dense row is exactly where the temptation is: a column of glyphs looks tidier and says
nothing to anyone who has not already learned the legend. `.dot` beside a chip is a
marker, not a substitute.

**A secret value is never rendered.** The permission card shows
`sqlx migrate run --database-url $DATABASE_URL` — the variable name, never its contents.
The command is drawn exactly as the runtime sent it, and there is no code path in either
rendering that could resolve an environment variable even if somebody wanted one. This
is a *component* rule because the component is where it gets violated: the plausible,
well-meant change is to expand the variable so the reader can see what will really run,
and it puts a credential on screen and into every screenshot of that screen.

---

## Controls

Four heights exist for a control inside a surface and there is no fifth: **20** (state
chip), **22** (inline), **26** (shell), **30** (a dialog's decisions). They are `--h-20`,
`--h-22`, `--h-26` and `--h-30`, and a literal in that range anywhere in `ui/src` fails
the test.

Two more exist for a control inside a **chrome band**, and the distinction is the same one
`--topbar-h` already draws against the spacing scale: a rung is a value somebody may
re-decide for how a control reads, and a chrome height is a value the band's own geometry
decides. **31** is the dock item and **32** is the command bar's chip; they are `--h-31`
and `--h-32`, they are read only by zone 1 and zone 4, and each is its band's height minus
the air the band was built to leave around it — 52 less ten above and below, 54 less the
dock's own border and padding. They are not available to a surface, and the four above are
not available to the bands: a 26px control in a 52px bar reads as a badge stuck to the
chrome, which is what the pending pill was before the redesign moved it.

### Button

| Rung | Class | Height | Radius | Size | Where |
|---|---|---|---|---|---|
| Inline | `.btn.btn-xs` | 22 | 5 | 11.5 | Inside a row of content, or inside a 26px band |
| Shell | `.btn` | 26 | 5 | 12.5 | The default: toolbars, panel headers, the top bar |
| Dialog | `.btn.btn-lg` | 30 | 6 | 12.5 | A dialog's decisions, and nothing else |

Padding is 8 / 11 / 16 respectively. Every button is `white-space: nowrap; flex: 0 0 auto`
— a label never wraps inside a fixed height.

**Two deviations from Paper Chrome, both deliberate.** Its rungs are 24 / 26 / 30 and the
inline one here is 22, because the inline rung's home is a 26px band — the status rail
and the keyboard hint bar, both pinned at 26 by spec 20.7 — and each of those carries a
1px rule along one edge. A 24 inside one leaves a single pixel between the control's
border and that rule. And the dialog rung is the only control in the product at radius 6:
a corner that stayed at 5 while the box grew four pixels reads as a *tighter* corner, not
the same one.

Four fill recipes, one more than the three Paper Chrome names, and the fourth is named
rather than smuggled in:

| Recipe | Class | Treatment |
|---|---|---|
| Accent | `.btn-primary` | Filled `--accent`, label `--accent-ink`, 600. **One per view.** |
| Outlined | `.btn` | 1px `--line`, transparent, hover `--raised`. The unmarked case. |
| Danger | `.btn-danger` | 1px `--red`, red label, **never filled** — filled red reads as a state, not a choice. |
| Ghost | `.btn-ghost` | No border, `--muted` label, hover to `--ink`. |

Ghost exists for a control in a dense row — a Block's actions, a hunk's Stage and
Discard — where one border per action turns a list of text into a grid of boxes. The
alternative to it is an icon, and the rule above forbids an icon standing in for a word.

Disabled is 45% opacity on whatever the variant already is, plus `cursor: not-allowed`,
and it explains itself in the label or in a sibling line. Never a silent grey button.
Pointer events are deliberately **not** turned off; the reasoning is at `:disabled` in
`base.css` and in `docs/INDICATION.md` §5.

### State chip — `.chip`

20 tall, radius 4, 10.5px, 1px border in the state colour with the same colour as text
and a transparent fill. Variants `.chip-teal`, `.chip-green`, `.chip-amber`, `.chip-red`;
the unmarked chip is muted, which is what a low-risk request takes rather than being
given a colour it does not mean.

Paper Chrome pins 20 / 4 / **11**. The type scale has no 11px rung and must not grow one
— `--text-meta` is 11.5 and `--text-chip` is 10.5, and spec 20.6 settled 10.5 as the
single rung covering section labels, chips, event tags and keyboard hints.

### Waiting chip — `.chip-waiting`

26 tall, radius 5, 12px sans, 1px amber border and amber text. **A different control from
the state chip**, not a modifier of it: a state chip is a label you glance past, and this
is the only thing in the top bar that wants a decision — it is a button. Amber is built
in, because it exists only while something is waiting and a variant in any other colour
would describe a state it is never in. It renders only while a count is above zero; there
is no empty and no disabled form of it.

**The label shortens below ~860px and the count never does.** `N agents waiting on you`
is 149px of a bar that has 626px at the narrowest window the config permits, and the chip
is `flex: 0 0 auto` with `white-space: nowrap` — rightly, because eliding the product's
most consequential number to `3 agents waiting o…` would be worse than any layout. So the
drawn form becomes `3 waiting`, 72px, and the half that is said twice gives way: the
live region beside the chip and the chip's own `title` both carry the sentence whole,
from the same `waitingPhrase`.

### Toggle — `.toggle`

30 × 17 track, 13px knob, teal when on and `#2A2E2C` when off. The track's colour
transitions over 120ms; **the knob does not move over time.** A control whose position is
animated is briefly in neither state, and a switch is read by where its knob is.

**Nothing renders it.** Every switch in the product is a native `<input type="checkbox">`
— thirteen in Settings, five in Triggers, and one each in the status rail, onboarding, a
Thread's composer and a notebook — so this rule is a component the stylesheet defines and
the interface does not draw, which is the state `--text-page` was in before spec 20.6
deleted it. It survives that rule because three slices have deliberately shaped it: 20.8
enumerated its accent fill, 20.9 measured it against the height rungs, 20.11 took the
transition off its knob, and it is the control the brief names. Building it swaps a real
checkbox for a `role="switch"` button in six files, which changes the accessible control
as well as the drawing, so it is somebody's slice rather than a detail of one.
`design/components.test.ts` fails when a renderer appears, which is the note asking to be
deleted.

### Dot — `.dot`

6px circle (7 with `.dot-7`) in the state colour, the one round thing in the product.
Success dots sit at 0.55 opacity because green is the resting state; `.dot-unread` undoes
that for a result nobody has read yet.

---

## Rows

Five row geometries. The third is a decision rather than a discovery, the fourth is not
a row in a list at all, and the fifth is a measurement.

| Row | Class | Padding | Rule | Selected |
|---|---|---|---|---|
| List | `.list-row` | 12 / 13 | hairline bottom | 2px accent left border + `--panel` fill |
| Palette result | `.palette-row` | 8 / 14 | none | fill only |
| Block | `.block-row` + `.block-line` | 10 / 13, less the 2px marker on the left | hairline bottom | 2px left border on hover/open |
| Event | `.event-row` | 4 / 6 | none | nothing selects it |
| Tree | `.tree-row` | 2 / 13, less the 2px marker on the left | none | 2px accent left border + `--panel` fill |

**The tree row is the one whose number came from a complaint.** A `.list-row` is 41.68px
at the meta rung — 12 above, 12 below, a hairline, and a line box — so the file explorer
showed fifteen entries in a full-height column, and the first person to use the built
application said the tree was mostly air. Two pixels above and below puts the same row at
20.68px and the same column at thirty. `ui/src/design/components.test.ts` reads both
numbers back out of `base.css` and fails if the second drifts toward the first.

It takes `.list-row`'s selection mark and drops its rule, which is the split the other
four already argue over: it *is* a list of things you pick one of, so the 2px border is
right; but a hairline runs the full width of the column and therefore straight across the
indentation, which is the only thing carrying the hierarchy. A tree with a line under
every entry is a table of records with the nesting as decoration — which is what it
looked like. Its indent step is `--sp-4` rather than the panel inset for the same reason:
at 13px a step, six levels of a real repository spend 78px of a 220px column on nothing.

Its file-type marks are inline SVG on `currentColor`, not glyphs and not emoji: the
bundled faces carry neither folder nor sheet, and a fallback glyph's advance is the
platform's to change. Three shapes, not thirty — a mark per language is a legend the
reader has to learn, while the name beside it already says `.rs`. What a name cannot say
at a glance is whether a row opens, and an empty directory shows no disclosure triangle,
so the folder is the only mark that it is one.

**An implementer building one shared Row primitive cannot express the palette's.** It
cancels every one of `.list-row`'s three differences, which is why it is written out
rather than derived with overrides. The three differences are one argument: a palette is
read as a *block* of candidates under a query, with the eye walking down it while the
keyboard moves the selection — rules between rows fight that walk, and a 2px accent
border marks one row in a list that is mostly unmarked, whereas here every row is a
candidate and exactly one is always current. So the mark is the fill. Height is left to
the content.

In the palette, hover and selection are the **same** state and share one declaration:
`onMouseEnter` moves the index, so a hovered row *is* the row Return runs.

`.block-row` has no card, no border and no background at rest — the row *is* the unit,
and hover reveals it. That is what lets a 200-row scrollback stay scannable while still
being interactive.

The Block row is two rules because it is two things: `.block-row` is the container — the
line, then optionally an explanation, a note and an expanded body — and `.block-line` is
the line. Only the line is padded, which is why the padding could not live on the row and
drifted to five inline values across two files before spec 20.10.2. **Its `padding-left`
is short by 2px on purpose**: the marker border sits outside the padding box, so
subtracting it is what puts a Block's status dot on the same left edge as the word in the
`.panel-header` above the list.

Anything written *about* a Block — `.block-detail` for an annotation, `.block-explain`
for guided mode's sentence — starts at `--block-detail-indent`, which is the row's inset
plus the status dot plus the gap after it. It is declared as that sum and not as the
number it comes to. Both call sites carried a copied number before, and both were wrong:
the note claimed to sit "exactly under the command" and was six pixels left of it.

**The event row is the odd one and the difference is what makes it a fourth geometry.**
The three above are rows in a list of things you can pick, and their left border is a
selection mark — transparent until the row is the current one. `.event-row` is a line in
a Thread's log: nothing selects it, its 2px left border is always coloured, and what
colours it is the event's own kind through `borderForKind`, so a permission request is
amber whether anybody is looking at it or not. That is spec 20.8's state block, and the
accent discipline lists it among the places a 2px border may carry a colour.

The rule owns the marker, the inset and the 2px between rows; the colour stays at the
call site, because a rule cannot carry a value that changes with the content. It is drawn
twice — the Thread timeline on Agents, and the inspector's activity card — and the two
wrote it inline at two different vertical paddings until spec 20.10.3. They are one rule
at the timeline's value now: the denser one was never a decision, and a card that scrolls
can afford two pixels a row.

---

## Cards

### Permission card — `.permission-card`

A request, answered where it is shown. Radius **6** — the inner-card rung, inside the
inspector's radius-8 thread card — inset `--sp-2`, rows `--sp-2` apart, and a 1px border
whose **colour is the risk level**: red for critical, amber for high and medium, and
`--line` for low. It shipped at radius 5, the control rung, which is a button's corner on
a card; one pixel is worth pinning because the next inner card copies whatever this one
did.

The colour is the one thing the rule does not own, and that is deliberate: there is no
risk-free permission card, so `low` names the neutral line rather than leaving the colour
off, and every level is written in one expression at the call site.
`design/tokens.test.ts` expands that expression and records the four names it can
produce. The approval sheet answers the same fact the other way — it is an
`.overlay-surface`, so it overrides `border-color` alone and lets the stylesheet's edge
stand for `low` — and the asymmetry is recorded there rather than smoothed over. Both
still take their edge from the same risk level with the same state colours, which is what
stops two renderings of one request from becoming two answers to "what does a critical
request look like".

Inside it: a `.chip` carrying the level as a **word**, the `observed` chip when a decision
here cannot stop the action, a `.command-echo` holding the command, and the decisions.
**The command is drawn exactly as it was received** — `$DATABASE_URL` is the variable and
never its contents.

---

## The ones the brief does not name

Eight of these are spec 20.9's; the ninth, the path label, is spec 20.10.4's and arrived
with the surface that needed it. The Unicode picker at the foot is spec 31's and arrives
the same way — a dialog rather than a control, written down here because the section is
where a component the brief never named goes, and being unnamed is exactly how it stayed
outside the set that proves the overlay rule.

### Fact list — `.fact-list`

A `<dl>` of key/value rows. **Key column 118px**, values at 11.5px in `--ink-2`, rows
6px apart, keys and values aligned on the first baseline so a value that wraps does not
float its key to the middle of the pair.

118 is the pick out of the reference build's 118 / 150 / 168, and it is the narrowest of
the three rather than the widest because the choice is measurable:
`ui/src/design/columns.test.ts` reads the glyph advances out of the bundled IBM Plex Sans
and asserts every key this product draws fits inside it. A key column wider than its
longest key is a gap between a label and the thing it labels.

A real `<dl>` with `<dt>`/`<dd>`, because the pairing is the content. The approval sheet
used to carry its three facts as bare spans with the label only in a `title`, and a
tooltip is not a label: `docs/INDICATION.md` §5 records that nobody has yet checked
whether the shipped webview opens one at all.

Two readers now, the approval sheet and History's summary, and the second one arrived
carrying a rule the first did not need. **A value's tone goes on a span inside the
`<dd>`, never on the `<dd>`.** `.fact-list dd` sets a colour at (0,1,1) and `.tone-amber`
is (0,1,0), so a tone written on the element loses to the rule that makes the list a
list — the number renders, reads as `--ink-2`, and looks exactly like the four facts
that are not worth looking at. Nothing fails when that happens, which is why
`components/plan-history.dom.test.tsx` asserts the absence directly.

### Command echo — `.command-echo`

A command quoted inside chrome. Radius 8, 1px `--well-line`, filled `--well`, text in
`--well-ink` at 11.5px mono, padding 8 / 10, wrapping at any character.

**It is not the Block** — no prompt glyph, no state border, no meta line, and nothing
here is a unit of scrollback. **It is not the well** — the well is a live surface a
program is drawing into, and this is a quotation of one line. It takes the well's
material rather than the chrome's so a command quoted in a card reads the same as the
command in the pane, under either chrome, and a screenshot of one matches a screenshot of
the other. `--well-line` and not `--line`, for the reason spec 20.5 wrote at the well: a
chrome hairline around a dark slab under Paper is a bevel.

This component is where the secret-value rule above lives.

### Changed-file link — `.file-link`

Transparent, zero padding, no border, **teal mono text**, hovering to `--accent-hi`.

**This is the one sanctioned use of teal as text in the product.** Spec 20.8's accent
discipline lists where teal may appear — a 2px nav underline, a 2px left border on a
selected row, a 1px button outline, a prompt glyph, a fill on a button no taller than 30,
and the seam — and every one of those is a line or a fill. The exception is written down
here because an exception nobody can find is an exception everybody copies.

What earns it: these rows leave the surface. Every other line in the context inspector
describes the Thread already on screen, and one of these crosses to Review with that file
selected. There is no chrome to carry the affordance, because twelve bordered controls in
a 330px column read as a form. So the colour is the affordance, which is what a link has
always been. Not underlined — a second horizontal line per row at this density stops the
column being scannable. The status marker beside the path stays `--muted`: it reports
what changed, and it is not part of the link.

**The diagnostics dock wears it for the same reason and for a second one.** A dock row's
path crosses to Review, so it is the same kind of row — and there the colour carries
weight the inspector's does not: a path Tervin has *observed on disk* is drawn as a link
and one it has not is drawn as plain text in the same row, so the colour is what says
which of the two this is. The teal covers the file name; the directory before it stays
`--dim`, because it is `.path-label` inside the link and the affordance belongs to the
name that identifies the row.

### Path label — `.path-label`

A path drawn as two spans: the directory, `--dim`, and the file name, inheriting. Both
can shrink, so a name longer than its column still ellipsizes rather than overflowing —
but the directory's shrink factor is `999` against the name's `1`, and shrink is
distributed in proportion to factor times basis, so the directory absorbs effectively
all of it and the name only starts to give once the directory has gone.

Worn by Review's changed-file tree, by the repository panel beside it, and by the
diagnostics dock spec 21.3 added — the lists drawn in columns narrower than the paths in
them. Until spec 20.10.4 the first two clipped at the end, which throws away the half a
reader is looking for:
`ui/src/components/ReviewPanel.tsx` in a 236px tree became
`ui/src/components/Rev…` — the directory, drawn again on every row, and never the name
that tells one row from the next.

**The context inspector's rows deliberately do not wear it.** They are `.file-link` in a
330px column, which is argued at `--inspector-w` as the width a path row needs to tell
two files in the same directory apart, and at that width end-clipping usually clips
nothing. A rename is not split either: two paths and an arrow are one sentence, and a
name kept whole on each side of it would read as two labels.

### Field list — `.field-list`, and the log frame beside it

A framed box around a list of rows in a Settings field: 1px `--line`, radius **6**, and a
hairline between rows that the *rule* owns rather than each row. Thirteen lists drew this
pattern and drew it two ways — six framed at radius 5, seven bare with the rule written
on each row, which leaves the last row of every one of those seven carrying a line under
it and nothing beneath: a rule separating a row from the *field below* rather than from
another row. `:not(:last-child)` is the half no call site can express.

Radius 6 and not 5, which is what all six framed ones wrote: 5 is `--radius-control`, a
button's corner, and this is a card of rows inside a dialog's radius-10 card. The same
rung-by-proximity correction the permission card and the plan's raw slab took.

**`.field-log` is the second frame, for the two lists that are read as a block** — the
alias table and the audit log, which are the two in Settings that scroll. Nothing selects
a row of either, both are two columns read across and hundreds of rows read down, and at
that density a hairline every 21px is a grey field with text in it. It is the palette
row's argument one component over: rules between rows fight the walk down them. So this
one owns the row inset instead, `--sp-0` above and below, which is what both call sites
wrote identically.

The padding stays at the call site in both. A row is a radio and two columns, or a dot
and a sentence and two buttons, or a whole column that expands.

### ANSI swatch — `.ansi-swatch`

One slot of a terminal palette, as a chip on the well: 12 square, radius 4, 1px
`--well-line`. Two previews draw the strip — six slots in the palette picker's card,
sixteen in the editor — and they drew it at two sizes, two corners and with only one of
the two carrying an edge. 2 was never a rung; the radius scale starts at 4.

The edge is the **well's** and not the chrome's, which is the half that was a defect
rather than drift: both strips are drawn on the well, and the editor bordered its chips
in `--line`, a near-white rule around every slot on a near-black background under Paper.
And an edge on both where only one had one, because a slot equal to the well paints
nothing without it — `ansi black` equal to the well is a real palette and the contrast
report flags it as its own finding.

### Chrome swatch — `.theme-swatch`

26 square at radius 4, 1px `--line`, inside the button that selects a chrome. The
diagonal gradient is the **one legitimate hard division of colour** in a component and
it is not a hardcode: every stop is read off the `ChromeTheme` object, so the swatch
moves when the chrome does — and it can draw the chrome you are *not* in, which no token
on the running document can say. That is the whole reason the control exists, and it is
why the `background` stays at the call site while everything geometric lives in the rule.

**Three bands, not two, and the middle one is a repair.** It drew `bg` against `well`
alone, and the owner's screenshot of the pair under Paper is what that costs: a
near-white half beside a near-black one, and beside it a Graphite chip that is a solid
dark square. Neither chip was lying — Graphite genuinely is a near-black well inside
near-black furniture, `#141514` against `#0E0F0E`, a seam of 1.05:1 that no screen
resolves. What made the pair read as broken is that only one of the two showed a
division at all, so the honest drawing of one chrome looked like a placeholder glyph
beside the other. `panel` in place of `bg` does not fix it: Graphite's `panel` is
`#1B1D1C` against the same well, thirteen values, still invisible.

So the division is made legible without changing what either half encodes. A third stop
in the drawn chrome's own `line` — the token that separates furniture from well
everywhere else in the product — runs between them: `#232624` under Graphite, `#DCD6C9`
under Paper. 3% of the run, because `135deg` across the 26 square is about 37px corner
to corner and 3% of that is 1.1px, the weight `line` carries wherever else it is drawn.
`accent.test.ts` reads the stops back apart and holds two claims on them: every band
ends exactly where the next begins, so no seam is a blend; and under each chrome every
seam measures at least as far apart as `bg` against `line`, that chrome's own rule
between its own regions. The second is the one the old drawing fails.

### Nav badge — `.nav-badge`

A bare count beside a surface label in the top bar: 10.5px mono, tabular figures,
`--dim`, **no chip**. A chip around one digit is a control-shaped thing that cannot be
pressed, inside a button that can. Tabular figures because 1 and 2 must not move the
label beside them as the count changes. `--dim` rather than a state colour: three
surfaces carry one of these and they count three different things, so a colour would be
three meanings on one hue — what the number counts is the button's accessible name and
its tooltip, derived together.

### Tab label

29 tall, mono at 11.5px, and **no chrome at all** — no border, no fill, no radius, on any
of the four sides the strip can sit on. Selection is weight and colour only: `--ink` at
600 against `--muted` at 400.

It costs no layout, because a monospaced face draws both weights on the same advance, so
the selected tab is exactly as wide as it was. This is pinned as a component precisely
because Paper Chrome's list has no tab entry, and without a row saying so the next person
builds a button: the well below is the subject of that zone, and a tab that looks like a
button competes with it. The surface navigation one zone up has to reserve two transparent
pixels to say the same thing; here there is nothing to reserve.

Styled inline in `App.tsx` rather than as a class, which is honest about what it is —
there is no shared treatment to name, only the absence of one. The test asserts the
absence.

### Surface navigation — `.nav-item`

26 tall, label in `--muted` at 400, active is `--ink` at 600 over a 2px accent bottom
border. The border is reserved on every item rather than added to the selected one, so
the label does not shift 2px as the selection walks the row. This replaced a row of
filled pills: the top bar is the only place surfaces are switched, and a pill per surface
reads as a row of buttons rather than as a statement of where you are.

**Stacked — `.nav-col > .nav-item`.** Settings' section rail is the same component read
down instead of across, so the mark moves from the bottom edge to the leading one: an
underline under each of nine stacked labels is nine rules, and a 2px left border is what
the product already gives a selected row. The 2px is reserved the same way, and the
bottom border is switched *off* rather than left at zero width so the box stays exactly
26 under `box-sizing: border-box`.

This replaced nine `.btn.btn-ghost` carrying an inline `background`/`color` pair, which
was three defects in one: a fill written at the call site, a selection with no state a
screen reader could read, and — the part that was not merely drift — `--raised` as the
mark. That token is Paper Chrome's `panel2`, `#EDE9E0` against the dialog card's
`#F5F2EC`, so under the light chrome the current section *sank* into the rail while every
other selected row in the product lifts.

### Empty state — `.empty`, and the list rung beside it

What a surface draws instead of its rows, and what one list draws while the groups around
it still have some. Two rungs and one ink: `.empty` is 26px of air on a 62ch measure —
a paragraph somebody stops to read — and `.empty-row` is the same sentence at the row
inset those lists already use, `6px 13px`, so it sits where a row would rather than
pushing the next group 26px down a Settings dialog. Both are `--muted`, deliberately the
same, because an empty state is the same *kind* of sentence in both places and two greys
for it would read as two different things being said.

**The rule is the content, not the box.** An empty state names one action and offers the
route to it. That was written above the CSS rule from the beginning and half the
call sites answered only its first clause: "Nothing here.", "Nothing recorded yet.",
"This project has no committed triggers." — a report of the state, and nowhere to go.
The model is the palette's own: *"No matches. ⌘⏎ runs it in the focused pane."*

The route is one of three, in this order of preference:

| Route | What it is | Where it is used |
| --- | --- | --- |
| chord | An action id, printed as the user's own binding by `Shortcut` | 13 routes across 11 surfaces |
| control | A `<strong>` naming a button on screen beside the sentence | 10 |
| path | A file, a directory, or the event that fills the list | 8, each with a written reason |

`path` is the honest answer where Tervin refuses to write the thing that would fill the
list — `.tervin/` is read and never written, and the audit log is the rules engine's — so
a button there would be a capability the product declines to have. It is not a way out of
writing a sentence: every one of the eight is pinned by name in
`components/empty.dom.test.tsx`, so a ninth is a decision somebody makes in that file.

**The chord is read from the bindings, never written down.** `Shortcut` takes an action id
and an `otherwise` — a *noun phrase*, because it stands in the slot the key cap would
have taken — and prints neither when `ACTION_STATUS` says nothing dispatches the action.
Three ids in that table are `where: "none"`; a key cap for one of them is a dead end
wearing the costume of a way out, which is the honesty rule at its smallest scale.

**One route per screen, not per element.** History draws its Blocks in one column and
counts them in the other, and on a fresh profile both are empty — so the list owns the
chord and the summary beside it says what it will hold. Two key caps six inches apart for
one action reads as two things to do.

### Panel header — `.panel-header`

38 tall, 13px inset, hairline bottom, an uppercase 10.5px `.label` plus a dim explanation
on the same line.

### Unicode picker — the picker card, and the one slot it adds

A dialog rather than a class, and it is here for two reasons: it is the eleventh entry in
the mounted overlay set — the source walk covers every card in the tree, and this is the
subset that is mounted and read back through the cascade — and it is the one place in the
interface where a fixed box has to hold a single glyph whose width Tervin does not
choose.

**The card is the picker placement, unchanged.** `.overlay-surface col` at
**min(640px, 94vw)** and **72vh**, over the shared scrim with `place-items: start center`
and **12vh** of headroom, at z-index 160. Eight dialogs open as a search field over a
list and all eight write exactly that, this one included; the command palette is the
ninth and differs in two values deliberately — the flex spelling of the same placement,
and z-index **200**, because the palette is the overlay that has to open above the
others. Its 640 is the narrowest card of the nine, which otherwise run 680 to 760, and
the width is the row: a 2ch glyph, a name, a group and a codepoint, and none of them is a
path. The narrower card is the honest one — a picker as wide as the file pickers would be
six inches of air to the right of every codepoint.

The search field is the card's own top edge rather than a control inside it — no border
but a 1px `--line` bottom, **radius 0**, `--sp-3` padding, `--text-body`, transparent
fill — and the footer is `.row` at `--sp-2` / `--sp-3` over a 1px `--line` top rule. Rows
are `.block-row` with the line at **6 / 12** and `--sp-2` gaps on the baseline, selected
as `--hover` plus a 2px `--accent` left border that every row reserves. All of that is
the directory, paste-history, history and saved-command pickers verbatim, and it is
written down so that the next picker copies a row from here rather than writing another
one of its own.

**The slot is the number this component adds: `.mono`, `display: inline-block`,
2ch wide, centred.** The character is drawn in the terminal's face, because that is the
face it will land in — and a fixed pixel width in that face would be a number nobody can
measure, for the reason the Fixed columns section gives about `--font-mono` being a user
setting. `ch` is the face's own unit, so 2ch is two of whatever advance is loaded, which
is exactly what a full-width glyph occupies. Without the slot, one CJK character pushes
the name beside it a column right and the list stops being a list.

The glyph carries `aria-hidden`. The row's accessible name is the character's *name*,
which is the thing a screen reader can say; the glyph beside it is either read as nothing
or read as the same name again.

Its no-match state routes **out of Tervin**, which no other empty state in the product
does: the table is a curated few hundred entries by design, so the sentence names the
system character viewer rather than implying that a search which failed would have
succeeded on a longer list. `components/empty.dom.test.tsx` enumerates it with the rest
and `an_unknown_name_says_the_table_is_curated_and_names_the_fuller_tool` holds the
sentence itself, beside that file's claims about what Enter types — exactly the
character's UTF-8 bytes, at the shell's cursor, and never a carriage return.

---

## Surfaces

**Overlay** — `.overlay-surface`: `--overlay` fill, 1px `--line`, radius **10**, the one
allowed shadow `0 24px 60px rgba(20,21,20,0.28)`. Over `.overlay-scrim` at
`rgba(20,21,20,0.42)`, which fades in over 120ms while the card itself does not move.
Escape always closes; the first row is preselected.

The rule is the whole card and the call site adds only a width and a height. Thirteen
dialogs used to write the four values themselves — three fills between them, the shadow
on none — which under Paper left two of nineteen overlays *darker* than the page they
float over while the rest barely lifted off it. Two exceptions, both recorded rather
than tolerated: the approval sheet moves its `borderColor` to the risk level, because
the level is what a reader takes in before the command, and it overrides `overflow` to
`auto` because it is the one dialog with no inner scroll container. A dialog's heading
is `.title`; a heading with a size written on it is the drift this replaced.

**Well** — `[data-pane]`: one per pane, radius 8, `overflow: hidden` so the corner
actually cuts the terminal's rows. The pane box behind it takes the same radius, so the
1px accent hairline marking the focused pane follows the corner instead of crossing it.

**Bars inside the well** — `.well-strip`: the class owns colour and nothing else. Each
bar keeps its own border, because a one-line mark and a two-line panel with two buttons
are genuinely different bars. What they may not each own is the material: their colours
are the well's, never the chrome's, and `design/well.test.ts` fails on a chrome token
named inside one.

**Marks on the well's edge** — `.well-mark`, worn with `.well-strip` by the four bars
that are one line of text on the grid: the sticky command header, the broadcast and
secure-input marks, and the vi-mode scrollback strip. `--h-22`, inset `--sp-3`,
`--text-meta`, and the face is `--tervin-font-mono` — *the pane's* terminal font, which
`TerminalPane` publishes on each pane, because a bar drawn over the grid follows the
grid. The three `.well-strip` bars that are sentences with buttons in them deliberately
do not take this. `BROADCAST_STRIP_H` in `TerminalPane` is the same 22 in TypeScript, and
`design/terminal-surfaces.test.ts` holds the two equal.

**Bars outside the well** — `.pane-bar`: the `remote` label above a pane and the exit
notice below it. `--h-20` as a `min-height` so a wrapped sentence still fits, inset
`--sp-3`, filled `--tervin-raised` for the reason `.zone-rail` gives — a floor is not the
brightest thing in a room. The edge stays at the call site, because that is the half the
two differ in. They painted two different greys until spec 20.10.2.

**Review's changed-file list** — `.review-tree` / `.review-dock`: one list in two
placements, 236 wide beside the diff and 172 tall above it when the surface has
collapsed to one column, each with the attribution at its foot and a `--line` rule on
the edge it meets the diff on. The list used to be a 180px band above the diff in both
cases, which spent the axis a diff is read down to show seven rows of the axis it could
have spared. Paper Chrome's dock carries diagnostics, tests and command output on tabs;
Tervin has none of those surfaces and spec 23 owns them, so 172 is spent on the one
thing this surface docks today and is the number that dock takes if it is built.

**Empty state** — `.empty`: 26px inset, 12px muted, `max-width: 62ch`. It says what would
appear here and how to make it appear. An empty state naming a key that would do nothing
is a dead end, not a hint.

**Resize handle** — `.handle-col` / `.handle-row`: a 5px line with a 15px hit area, teal
while hovered or dragging. The line is what is right to *see* and the wrong thing to
*hit*; the pseudo-element widens the target without thickening the line.

**System notification**: radius 12, macOS surface and greys, up to three inline actions.
Deliberately outside Tervin's scale — at that point it is the OS speaking, so it matches
the system it sits on rather than this product.

---

## Fixed columns

A column here is a pixel width holding a string, with no `overflow` rule. It does not
clip and it does not scroll: a string too wide for it paints across whatever is beside
it. Every one of them is measured out of the bundled `woff2` in
`design/columns.test.ts` — advances summed per character, kerning ignored so every
number is an upper bound.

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
| Section rail | Settings | 178 | the longest section name, with clear space |
| Name | Settings, five lists | 150 | a shipped runtime name — **truncates** |
| Row label | Settings | 90 | `Tabs`, `The + button`, `File explorer`, `Use` |
| Shell | Settings | 96 | a shell's name, and the supervisor row under it |
| Action | Settings, keybinding editor | 190 | the longest label in `DEFAULT_BINDINGS` |
| Rule name | Settings, policy rules | 170 | the longest name in `default_rules()` — **truncates** |
| Audit stamp | Settings, audit log | 140 | `toLocaleString()`, 12-hour form — **truncates** |
| Audit actor | Settings, audit log | 92 | a runtime id — **truncates** |
| Audit phase | Settings, audit log | 68 | `requested`, `decided`, `pre_exec`, `post_exec` |
| Audit decision | Settings, audit log | 62 | `allowed`, `denied`, `asked` |

**Two of Settings' were too narrow, and both had been measured against nothing.** The
audit log's timestamp is `toLocaleString()`, whose width is the *reader's* locale rather
than anything the product decides: 132 held the 24-hour form and not the 12-hour one a US
machine draws, so the seconds and the meridiem painted across the actor beside them. And
the actor is a runtime id, of which `claude-code-acp` — one this product ships — is
87.55px in an 80px column. Both are wider now and both truncate, because neither string
is one Tervin fully chooses.

**A floor is the answer where a fixed width is not, and it makes a different claim.**
`minWidth` cannot clip: content wider than it widens its own row rather than painting
across the column beside it. So what the number buys is alignment and not safety, and
the failure it prevents is a list whose rows stop starting on one edge. Two of the three
above are floors because the string is one Tervin does not fully control — a state can
carry a marker, and an instruction label is drawn in the terminal's own face.

Two rules come out of that table. **A derived width is written as its sum**, never as
the number it comes to: `TASK_TITLE_WIDTH` was the literal 276 with the derivation in a
comment, and when spec 20.7 moved `--sp-2` from 8 to 6 the task rows' state edge quietly
went two pixels out of line with the Thread rows'. And **a column holding a string
Tervin did not choose truncates**, because no measurement can bound a name the user
typed; what is measured for those is the vocabulary Tervin ships, so the ellipsis is the
exception rather than the normal reading.

**The mono face reaches no fixed column and three floors.** Every fixed column above is
drawn in the bundled IBM Plex Sans; `--font-mono` is the terminal's face and a user
setting, so a fixed column drawn in it would be a number nobody can measure.
`components/agents.dom.test.tsx` asserts that on the three agent surfaces and
`components/plan-history.dom.test.tsx` on the other three: no fixed-width box holds text
in the terminal's face without truncating, and the surfaces render identical markup under
every face the picker offers. The step ordinal used to be one of the exceptions — a
`.mono` span in an 18px box, which three digits in a wide face overran — and it is drawn
in the interface face now, which is what makes it measurable at all.

The diff's two and the instruction kind are the stated exceptions, because a line number,
a sign and a filename are furniture around machine text and belong in the machine's face.
The first two are drawn at `--text-meta` rather than at `--font-mono-size`, which `⌘=`
moves between 9 and 32 — the frame around the code does not grow when the code does,
which is what the sign column used to do until it painted into the first character of the
line. All three are measured against Plex Mono standing in for the class, and
`design/columns.test.ts` states the ceiling in em — 0.66 for the gutter, 0.87 for the
sign, 0.646 for the kind column — so a face nobody here can open is still a face somebody
can check.

---

## What this document cannot say

Nothing here has been rendered. jsdom performs no layout and does not resolve `var()`, so
every test behind these numbers is a claim about which declaration a surface reaches for
and what value the stylesheet gives it — not a claim about pixels on a screen. "The
dialog's decisions are 30 device-independent pixels tall" is a screenshot's job and spec
22 owns it.

The raw exit grep, `grep -rn "height: 2[0-9]" ui/src/components/`, also matches
`terminal-select.dom.test.tsx`'s `height: 24 * CELL_HEIGHT` — a fake viewport for a
synthetic terminal, not a control. The test scans shipped sources only, which is the
scope the criterion means.
