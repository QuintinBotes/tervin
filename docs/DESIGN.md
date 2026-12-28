# Tervin design system

The reference for what the interface draws. Read it before you build or change a Tervin surface.
The interface is dense, quiet and keyboard-driven. **When in doubt, remove something.**

**The system is shadcn/ui on Base UI, with Tailwind v4 and two themes.** Spec 048 replaced the old
glass design system with it, and phase 8 of that spec deleted the old system on 2026-11-15 without
moving a pixel on any screen the spec compares. Every colour lives in one file,
[`ui/src/design/theme.css`](../ui/src/design/theme.css). The stock components are vendored in
`ui/src/components/ui/`, and Tervin's own components are in `ui/src/design/tervin/`.
[`COMPONENTS.md`](./COMPONENTS.md) lists both.

**The design pack is the pixel authority, and this document says what was built.** The pack is
[`specs/048-redesign-shadcn/design/`](../specs/048-redesign-shadcn/design/): the brief, the token file (`tervin-theme.css`), the logo, and one picture and one HTML mockup per
screen. A mockup says what a screen should look like and cannot say what shipped. This document says
what shipped, and [`ui/src/design/design-doc.test.ts`](../ui/src/design/design-doc.test.ts) reads
its numbers back out of `theme.css`, `tailwind.css`, `tervin/app.css`, `keymap.ts`, `App.tsx`,
`tauri.conf.json` and the components. A number here that the code does not hold fails that file.
This document was checked against the design pack at 853c15951dcb, the digest of `tervin-theme.css`
and every `screens/*.html`; [`design-pack.test.ts`](../ui/src/design/design-pack.test.ts) fails when
the pack moves and this line does not.

## What Tervin is

A correct, fast terminal whose development workflow becomes more legible when coding agents
participate. It is **not** a chat app with a terminal widget, and **not** an IDE. The terminal is
the centre; plans, diffs, tests, permissions and agent state are progressive disclosure around it.

## Two themes, one file of colours

**There are two themes, light and dark, and a component never asks which one is on.** `applyTheme`
in `ui/src/lib/store.ts` puts the class `dark` on the root element when the Theme setting resolves
dark, and `theme.css` answers that class with its second block of tokens. Settings offers System,
Dark and Light. System follows what macOS reports, and a system Tervin cannot read counts as dark. A
new workspace opens in the dark theme, which is `DEFAULT_APPEARANCE.theme` in `store.ts`. The light
theme is a whole theme and not the dark one inverted: the pack decides each of its values on its own.

**Every token, with its value in each theme.** The first block of the table is shadcn's own
vocabulary. The second block is what Tervin adds. `theme.test.ts` holds every value to the pack's
`tervin-theme.css`, with four additions from the screens' token line (`--add`, `--del`,
`--scrim` and `--attention-item`) and two kept from before the redesign (`--path`, `--activity`).
The tokens that are not colours are in the light block only and the dark theme inherits them.

| Token | Light | Dark |
|---|---|---|
| `--background` | `#ffffff` | `#0d111c` |
| `--foreground` | `#0c1424` | `#e6ecfa` |
| `--card` | `#ffffff` | `#121827` |
| `--card-foreground` | `#0c1424` | `#e6ecfa` |
| `--popover` | `#ffffff` | `#121827` |
| `--popover-foreground` | `#0c1424` | `#e6ecfa` |
| `--primary` | `#0f62e6` | `#45b8ff` |
| `--primary-foreground` | `#ffffff` | `#03131f` |
| `--secondary` | `#e6ecf7` | `#1a2236` |
| `--secondary-foreground` | `#0c1424` | `#e6ecfa` |
| `--muted` | `#e6ecf7` | `#1a2236` |
| `--muted-foreground` | `#4a5670` | `#94a1bd` |
| `--accent` | `#e6ecf7` | `#1a2236` |
| `--accent-foreground` | `#0c1424` | `#e6ecfa` |
| `--destructive` | `#b91c1c` | `#f87171` |
| `--border` | `#d5ddec` | `#242d44` |
| `--input` | `#d5ddec` | `#242d44` |
| `--ring` | `#0f62e6` | `#45b8ff` |
| `--sidebar` | `#f3f6fc` | `#0a0e17` |
| `--sidebar-foreground` | `#0c1424` | `#e6ecfa` |
| `--sidebar-primary` | `#0f62e6` | `#45b8ff` |
| `--sidebar-primary-foreground` | `#ffffff` | `#03131f` |
| `--sidebar-accent` | `#e6ecf7` | `#1a2236` |
| `--sidebar-accent-foreground` | `#0c1424` | `#e6ecfa` |
| `--sidebar-border` | `#d5ddec` | `#242d44` |
| `--sidebar-ring` | `#0f62e6` | `#45b8ff` |
| `--success` | `#15803d` | `#4ade80` |
| `--attention` | `#ff5fc4` | `#ff5fc4` |
| `--attention-foreground` | `#1f0716` | `#1f0716` |
| `--attention-text` | `#a8126f` | `#ff7fd0` |
| `--attention-item` | `rgba(255, 255, 255, 0.4)` | `rgba(255, 255, 255, 0.4)` |
| `--terminal` | `#f8fafd` | `#05070c` |
| `--terminal-foreground` | `#1a2233` | `#dbe4f5` |
| `--terminal-muted` | `#56627a` | `#8a97b3` |
| `--terminal-border` | `#dde4f0` | `#182033` |
| `--terminal-card` | `#ffffff` | `#090d16` |
| `--live-border` | `#0f62e6` | `rgba(69, 184, 255, 0.55)` |
| `--live-glow` | `none` | `0 0 0 1px rgba(69, 184, 255, 0.12), 0 0 18px rgba(69, 184, 255, 0.22)` |
| `--live-filter` | `none` | `drop-shadow(0 0 4px rgba(69, 184, 255, 0.9))` |
| `--add` | `#dcfce7` | `rgba(74, 222, 128, 0.12)` |
| `--del` | `#fee2e2` | `rgba(248, 113, 113, 0.12)` |
| `--scrim` | `rgba(12, 20, 36, 0.35)` | `rgba(2, 4, 10, 0.6)` |
| `--path` | `#22d3ee` | `#22d3ee` |
| `--activity` | `#4442d0` | `#8b5cf6` |
| `--radius` | `0.625rem` | inherited |
| `--font-mono` | `"JetBrains Mono", "Berkeley Mono", "Iosevka", ui-monospace, SFMono-Regular, Menlo, monospace` | inherited |
| `--font-mono-size` | `14px` | inherited |
| `--font-mono-line-height` | `1.5` | inherited |
| `--font-keycap` | `ui-monospace, SFMono-Regular, Menlo, monospace` | inherited |
| `--inspector-w` | `330px` | inherited |

The three `--font-mono` tokens are starting values. `App.tsx` and `quick.tsx` rewrite all three on
the root from the stored appearance, so `font-mono` and every other reader follow the terminal font
somebody chose. `--inspector-w` is the context inspector's width, and the Layout section uses it.

**`theme.css` maps each token to a Tailwind colour in its `@theme inline` block**, which is what
makes `bg-terminal` or `text-attention-text` a class. The pack's own mappings are there unchanged,
and `theme.test.ts` checks each one.

**No component writes a colour.** `no_colour_is_written_outside_the_theme_file` in
`design/tailwind-usage.test.ts` fails on a hex value, an `rgb()` or `hsl()` call, or a Tailwind
palette class (`bg-blue-500`) anywhere in `ui/src`. Two places hold colours that are data rather
than design, and the test reads neither: `design/themes.ts`, which holds the terminal palettes
below, the two terminal surfaces a palette is measured on and the search-match colours, and
`terminal/wellc.ts`, xterm's 256-colour table, which is what a command card's output colours
mean.

**`--path` and `--activity` are kept from before the redesign, and each is a decision nobody has
taken yet.** The pack has no token for either. `--path` is the cyan of a file path in terminal
output (`ui/src/terminal/pathdecorations.ts`), and `--activity` is the tab strip's `[…]` mark for a
command running in a tab that is not in front. Both are at the values the old interface drew,
because the screens draw them. Moving either onto `--primary` would change the Main, Wide and
ApprovalLight screens. The foot of `theme.css` says the same.

## The terminal is its own surface

**The terminal has its own five tokens and its own ink.** `--terminal` is the ground,
`--terminal-foreground` the text, `--terminal-muted` the quiet text, `--terminal-border` the
hairlines, and `--terminal-card` the ground of a strip drawn inside a pane. Everything else in the
window is furniture around it. A pane, the command cards, the pane header and the diff view sit on
these tokens and not on the chrome's.

**A finished command's card draws less than the grid did, and this is the list.** It has no OSC 8
target whose address is not in the text, no image, no blink and no underline colour or style, and
a wide glyph takes the font's width rather than two cells (spec 049). A line's colours, weight,
slant, underline, strike and inverse are all there.

**In the dark theme `--terminal` is the darkest colour the theme writes.** It is `#05070c`, under
the sidebar's `#0a0e17` and the page's `#0d111c`.
`the_terminal_is_the_darkest_colour_the_dark_theme_writes` in `theme.test.ts` measures every dark
token against it and composites each translucent token over the page first, because a translucent
colour is whatever shows through it.

**In the light theme the terminal is light.** `--terminal` is `#f8fafd`. That is the owner's
decision for spec 048, and `terminalIsDark` in `store.ts` answers a program's colour-scheme query
from the same setting. Settings, Terminal colours, has a second answer, **Always dark**, which puts
`terminal-dark` on the root. `theme.css` answers that class with the dark theme's five terminal
tokens and nothing else, so a light window can hold a dark terminal.
`always_dark_holds_the_dark_themes_terminal_tokens_and_nothing_else` holds the five.

**The diff view sits on the terminal's surface too.** A diff is somebody's source and is read the
way a program's output is read. `ui/src/design/tervin/DiffView.tsx` draws its container in
`bg-terminal`.

There is one terminal surface in a pane, and the alternate screen does not change it. The old system had a
second, darker ground for a program that took the alternate screen. Spec 048 has one `--terminal`
per theme.

### The one picture

**A person may put one picture behind the terminal, and it is the only one in the interface** (#995, the
owner's exception of 2026-12-27). It is off until somebody chooses a PNG or a JPEG from their Mac in
Settings, Appearance. Its limits are the exception:

- **Behind the terminal's grid only.** The pane's header, the command cards, the strips over the grid and every
  other surface keep their own opaque ground.
  `a_picture_is_drawn_behind_the_terminal_and_on_no_other_surface` in `design/tailwind-usage.test.ts` fails on
  any file but `lib/terminalimage.ts` that writes a background picture, and on any but the terminal's pane that
  asks for it.
- **No blur**, of the picture or of anything else: `nothing_is_blurred`, in the same file.
- **Dimmed, with a limit that is computed.** The picture is drawn over `--terminal` at a strength in percent. Of
  the pixels drawn, the least and the most of red, green and blue are measured, and the slider stops at the last
  percent where, over both ends, the terminal's two inks keep 4.5:1 and each palette colour that clears 3:1 on
  the plain ground still clears it. The brightest part decides under the dark theme and the darkest under the
  light one. A picture holding both black and white stops at 14% on the dark terminal and at 11% on the light
  one, with the default palette; no picture goes past 35%. What is drawn is held to the limit again in each
  pane, so a number in `settings.toml` cannot pass it.
  `text_keeps_its_contrast_over_every_part_of_the_picture_at_the_limit` walks every shipped palette.
- **A palette may leave no room.** Tervin Light on the light terminal has a colour at the edge already, so a
  picture with black in it is not drawn there, and Settings says so.
- **What the limit does not hold**: a palette colour under 3:1 on the plain ground, which loses a little more;
  `--path`; dim text; and the 256 and 24-bit colours a program picks itself.
- **WebGL draws the plain ground behind italic and faint text**, a few cells of it, because its addon fills every
  cell that has such an attribute. The text there has its full contrast.
- **A picture that is gone or cannot be read is no picture.** The terminal has its plain colour and Settings says
  why. The copy is read when a window opens, when the switch goes on and when another window changes it, so one
  deleted behind Tervin's back is seen at the next of those.

## The attention colour means "waiting on you"

**`--attention` is a neon magenta, `#ff5fc4` in both themes, and it marks one thing: an agent that
is waiting on you.** The brief says so in as many words, and
`the_attention_colour_is_read_by_the_waiting_components_and_no_other_file` in
`design/tailwind-usage.test.ts` holds it over every file in `ui/src`. These files may read it, and
no other:

- `design/theme.css`, which defines it.
- `design/tervin/WaitingBlock.tsx`, the waiting slot at the top of the sidebar.
- `design/tervin/ApprovalCard.tsx`, the approval drawn in a pane.
- `components/ApprovalSheet.tsx`, the same card for a request no pane draws.
- `design/tervin/StateGlyph.tsx`, the two waiting states of the glyph and the solid badge.
- `design/tervin/PaneHeader.tsx`, the pane header's "Waiting for approval" badge.
- `design/tervin/terminal.css`, the tab's pause glyph.
- `design/tervin/Agents.tsx`, the Agents surface's waiting cards and their group's heading.

**The colour is never the statement.** Every reader puts a glyph and a word beside it: a pause glyph
and "Waiting for approval", a question glyph and "Waiting for an answer". `--attention-text` is the
same hue darkened for text on the light page and lightened for text on the dark one, and
`--attention-foreground` is the ink on a solid attention block.

## Primary, glow, and the live rule

**`--primary` is neon blue in the dark theme and a deeper blue in the light one.** It is for a
primary button, focus, and the item you are on. It is not for decoration.

**Glow marks something running, and nothing else.** The three live tokens are `--live-border`,
`--live-glow` and `--live-filter`. The dark theme gives them a blue border, a soft blue shadow and
a drop-shadow filter. The light theme gives `--live-border` the primary blue and sets the other two
to `none`, because the light theme does not glow. A component reads a live token only under the
`data-[live]` variant, or in a stylesheet only under a `[data-live]` selector. `the_live_tokens_are_read_only_under_a_live_selector` in
`tailwind-usage.test.ts` fails on any other reader. The readers today are the running glyph, the
live pill's dot, the live edge in the graph, a running Thread's row, and a command card while its
command runs.

**No glass, and no gradient but the logo's.** No file blurs a backdrop, and the one gradient in
`ui/src` is the mark's fill in `components/Mark.tsx`.
`nothing_blurs_a_backdrop_and_nothing_draws_a_gradient_but_the_logo` and
`nothing_of_the_old_system_remains` hold every file.

## Terminal palettes, including the ones Tervin did not write

**A theme is the furniture, and a terminal palette is what a program draws in.** What a user
chooses is the **terminal palette**: the sixteen ANSI colours, the foreground and the cursor. Fifteen
ship, and a user can author more. None of the fifteen carries a background, so Tervin's own look stays on
the theme's ground. **A Ghostty theme a person picks brings its own** (#1025, the owner's decision of
2026-12-28): the terminal takes its background, text and cursor, in panes only. `design/ground.ts`
works out what the theme does not give (the card, the hairlines, the quiet text, the diff's tints) and moves
text, and Tervin's own marks for done, failed and waiting, toward black or white until they reach 4.5:1 on it.
The sixteen colours stay as the theme has them; Settings, Smallest contrast moves those.
`everything_a_pane_writes_can_be_read_on_it_under_either_theme` holds it. `ui/src/design/themes.ts` holds the palettes,
`TERMINAL_SURFACES` (the two grounds a palette is measured on, the two themes' `--terminal`) and
`SEARCH_MATCH`.

The palettes exist because prompt frameworks draw themselves out of the ANSI palette, so a product
that only styled its chrome would leave every powerlevel10k and starship prompt looking wrong. A
palette may leave none of its slots out: `themes.ts` requires every slot as a hex value before a
palette enters the picker, because a palette that cannot be measured cannot be listed.

**Contrast is measured and reported, never enforced.** `ui/src/design/contrast.ts` computes WCAG
2.1 ratios, and `wcagLevel` names the band a ratio falls in and never says pass or fail. The theme
editor flags a palette slot below AA large, because that is where a program's output stops being
readable. It measures `ansi black` and shows it but does not rank it, since it is a fill that sits
near 1:1 against a dark ground in almost every published palette; it has its own check instead, for
being identical to the terminal's ground, which would make a `setab 0` block paint nothing. **A
contrast warning never disables Save.** A palette that is hard to read is the user's to choose.
`ui/src/design/contrast.test.ts` measures every palette on both terminal grounds and names each
entry below AA large rather than lowering the threshold.

**Every text token clears 4.5:1 on the surface it is drawn on, in both themes, with two kept
colours as the exceptions.** `foreground_on_each_surface_meets_contrast_in_both_themes` in
`theme.test.ts` checks the foreground, the muted foreground, the terminal's two inks, the primary
button's label and the attention block's ink, each on its own surfaces. The narrowest of those is
the light primary button's label on `--primary`, at 5.37. The two colours kept from before the
redesign are not in that test, and both miss:

- `--path` on the light theme's `--terminal` measures 1.73. A file path in terminal output is close
  to unreadable on the light terminal. On the dark terminal it measures 11.15.
- `--activity` on the dark theme's `--background` measures 4.45, just under 4.5, for the tab
  strip's `[…]` mark.

They are reported here and not corrected, because the fix is a choice of colour and the pack has
not made it. `design-doc.test.ts` computes both ratios from `theme.css` and fails if either moves.

## Type

The interface is set in **Inter** at 14px with a line height of 1.45. Both the page's `body` rule in
`ui/src/design/tervin/app.css` and the `.tv` reset in `ui/src/design/tailwind.css` set that size,
and Tailwind's `--font-sans` names Inter first. A component writes its sizes as Tailwind
classes: `text-sm` is 14px and `text-xs` is 12px.

No text in the chrome is drawn below 12px, which is the brief's floor.
`ui/src/design/type-floor.test.ts` reads every size written in a stylesheet, a style object or a
class and fails on one under it; the list of exceptions it carried for the old system's 10.5px and
11.5px is empty since spec 048's T102. `no_class_sets_text_below_twelve_pixels` in
`tailwind-usage.test.ts` holds the same floor over every class.

The terminal is set in **JetBrains Mono** at 13px with a line height of 1.4. Those are the defaults
in `DEFAULT_APPEARANCE` in `store.ts`, and Settings changes them. `theme.css` declares
`--font-mono-size` as 14px and `--font-mono-line-height` as 1.5, which is not the default:
`App.tsx` writes the store's values over both on the root at run time, so the declared pair is
only what a reader sees before that write. The terminal's size is the user's
and is not held to the 12px floor: Settings offers sizes from 9 up, and clamping that to the
chrome's floor would override a setting somebody made on purpose.

A key cap is set in the system's monospace, `--font-keycap`, and not in the terminal's face. The
tab strip's activity marker is set in **Geist Mono**, so its brackets keep one advance whatever
face the terminal is in. It is that face's only reader.

## Geometry: one radius and shadcn's sizes

**There is one radius, `--radius`, at `0.625rem`, which is 10px.** Every rung Tailwind offers is
that length scaled, as `shadcn init` writes it: `--radius-sm` 6px, `--radius-md` 8px, `--radius-lg`
10px, `--radius-xl` 14px, `--radius-2xl` 18px, `--radius-3xl` 22px, `--radius-4xl` 26px.
`the_radius_is_one_value` in `theme.test.ts` fails on a second length, or on a rung that writes a
length of its own. Three corners are still the old system's, because changing them moves what is on
screen: 8px on a bare input and 6px on the focus ring, in `tervin/app.css`, and 16px on
`.overlay-surface`, in `tervin/terminal.css`.

**The control heights are shadcn's.** A `Button` is 24px at `xs`, 28px at `sm`, 32px by default and
36px at `lg`, and the icon sizes are the same squares. Tervin adds no height scale of its own. The
old system's six rungs went with it.

## Layout

**One sidebar, and the surface beside it.** There is no top bar and no status bar. The sidebar is
the window's only navigation, from `ui/src/shell/Sidebar.tsx`.

- The sidebar is **256** wide, and **64** as the icon rail. `SIDEBAR_W` in `App.tsx` holds both.
- It is the rail below **1000** of window width, or wherever the person chose the rail. `RAIL_BELOW`
  in `App.tsx` is the one breakpoint in that file, and it moves the sidebar and nothing else. The
  number is the brief's ("below about 1000px").
- The minimum window is **900 by 760**, from `minWidth` and `minHeight` in
  `crates/tervin-app/tauri.conf.json`. No column collapses at any width above it.
- The tab strip is **40** tall, the `.terminal-band` rule in `ui/src/design/tervin/terminal.css`.
- Every pane opens with a pane header **34** tall, from `design/tervin/PaneHeader.tsx`, on a single
  pane as well as in a split, because the folder and the branch moved into it from the top bar.
  What sidecars and extensions put on a pane shares it with the folder and the branch and gives way
  with them: two are drawn, a name is cut at 16 characters, and a claim is cut before the name.
- A docked or floating pane has a bar **28** tall over it, `design/tervin/AsideBar.tsx`. A floating one is the one
  thing in the well drawn over a terminal: a border, the radius and a plain shadow, never a blur (#930).
- A surface other than the Terminal opens with a page header **56** tall, `PageHeader.tsx`.
- The pinned Agents panel beside the Terminal is **340** wide, the `w-85` class in
  `design/tervin/Agents.tsx`, as the brief's Wide screen draws it. It is drawn only while the well
  beside it keeps 80 columns, by the inspector's arithmetic with 340 in place of 330 (spec 048 T066).
- Settings is one column at most **720** wide, from `design/tervin/Settings.tsx`.
- The command palette is **600** wide, from `components/ui/command.tsx`, and never wider than 92% of
  the window.
- The context inspector is 330 wide, from `--inspector-w`. `inspectorMinWidth` in `App.tsx` is the
  window width under which the inspector beside the terminal would take the terminal under 80
  columns, and below it `⌘B` says which of the two is in the way.

**There is no overflow menu.** No control folds into a horizontal-ellipsis menu at any width.
`design-doc.test.ts` scans `ui/src` for the U+22EF glyph and fails if one is drawn.

## Motion

**No motion that runs once exceeds 400ms.** The ceiling is the design's own, and
`nothing_that_runs_once_is_timed_longer_than_the_ceiling` in `ui/src/design/motion.test.ts` holds it
over every stylesheet and every class. This table is all of the motion the interface declares:

| Interaction | Duration | Where | Notes |
|---|---|---|---|
| Hover on the column handle | 120ms | `.handle-col` | colour only |
| An overlay's scrim | 120ms | `.overlay-scrim` | the wash fades in; the card does not |
| A dialog, menu or popup opening and closing | 100ms, 150ms or 200ms | `components/ui`, `tw-animate-css` | fade and zoom |
| A toast arriving and leaving | 200ms | `design/tervin/Toast.tsx` | fades and slides in, and fades out |
| A board column under a drag | 150ms | `design/tervin/Board.tsx` | background and ring |
| A pane's ground when the theme changes | 160ms | `.terminal-surface` | `background-color`, linear |
| The visual bell | 180ms | `bell-pulse` | once, and only with motion allowed |
| The running glyph's turn | 1s loop | `animate-spin` | live only |
| The live pill's dot | 2s loop | `animate-pulse` | live only |
| A live edge in the graph | 1.2s loop | `edge-flow` | dash-offset, 8px dash, 6px gap |

**No loop is faster than 1s or slower than 2s, and a loop runs only on something live.** Live means
the element carries `data-live`, and a loop is started by a class written under the `data-[live]`
variant. `a_class_starts_a_loop_only_on_something_live` and `a_loop_runs_only_on_something_live` in
`motion.test.ts` hold it. No stylesheet declares a loop; the three loops are classes. The graph's
edge offset is two whole periods of dash and gap, -28, so the loop has no seam.

**Movement is by transform or paint only.** No box-model property may be animated, because
animating one relays out the page and drags text somebody is reading with it, which is the one
thing a terminal must never do. `no_transition_in_the_product_names_a_layout_property` holds it.

**Under `prefers-reduced-motion` every animation stops.** `theme.css` sets `animation: none` on
every element whose class names an animation, unlayered, so it beats any variant the class was
written under: an enter or exit is dropped and the element is simply there, and a spinner stops
with its word still beside it. `tervin/app.css` collapses every remaining transition and animation
to 0.01ms. The bell's pulse is written only under `prefers-reduced-motion: no-preference`.
`one_unlayered_rule_stops_every_animating_class_under_reduced_motion` in `motion.test.ts` and
`components/accessibility.dom.test.tsx` hold this half.

**A theme switch is instant, except the terminal's ground.** A crossfade of every custom property
would be that many simultaneous repaints and reads as a fault. The pane's ground fades over 160ms
because `.terminal-surface` carries that transition. xterm's own grid is a canvas and has no
transition.

**The toast's dwell is derived, not fixed.** `ui/src/lib/dwell.ts` derives the time from the
sentence at 200 words per minute and puts a 5s floor under it, and `lib/toasts.ts` reads it.
Hovering restarts the clock, and the clock does not run while the document is hidden. A toast that
asks the person to judge a command has no clock: it stays until it is answered or dismissed.

## Interaction

Keyboard first:

| Key | Action |
|---|---|
| `⌘K` | Command palette |
| `⌘B` | Pin the Agents panel |
| `⇧⌘E` | Toggle file explorer |
| `⇧⌘P` | Agent profile |
| `⌘N` | New terminal |
| `⌘T` | New tab |
| `⇧⌘N` | New window |
| `⇧⌘]` | Next tab |
| `⇧⌘[` | Previous tab |
| `⌃⇥` | Cycle tabs |
| `⌃⇧⇥` | Cycle tabs backwards |
| `⌘D` | Split right |
| `⌃⌘=` | Even out panes |
| `⌘.` | Interrupt the current turn |

**Panes move by direction, on the chords iTerm2, Ghostty and Warp ship.** ⌥⌘← ⌥⌘→ ⌥⌘↑ ⌥⌘↓ focus
the pane on that side of the focused one, found from the tree's fractions rather than from the
screen, so a pane hidden by a zoom is still somewhere and moving to it ends the zoom. ⌃⌘← ⌃⌘→ ⌃⌘↑
⌃⌘↓ move the nearest divider that way by `RESIZE_STEP`, 2% of its split, the step a focused
divider's own arrow keys take, and ⌥⇧⌘← ⌥⇧⌘→ ⌥⇧⌘↑ ⌥⇧⌘↓ move the focused pane that way, trading
places with its neighbour so the layout keeps its shape. At the edge of the tab each is consumed and
moves nothing. The palette's "Arrange panes" rows put a tab's panes side by side, stacked, in a grid,
in columns that scroll or as a main pane and a stack, and every shell in them keeps running. Move tab
earlier and later are ⌃⇧⌘← and ⌃⇧⌘→: spec 051 gave ⌥⌘ and the arrows to focus, the more frequent act.
In a pane ⌘Z undoes the last split, move, resize or close and ⇧⌘Z does it again (#986); in a text
field both stay the field's own. The same spec made ⌘T New tab, where it had been New pane, the same tree change as ⌘D; New pane and
Swap pane with next keep their rows in the palette and in Settings with no default chord.

`⌘.` interrupts the turn the active Thread is taking; the Thread is still there afterwards with its
history intact. `⌘K` is the palette everywhere, a pane included. Clear terminal is `⇧⌘K`, and
Search in the sidebar draws the cap of whatever chord `palette.open` is bound to. `⌘P` opens the
palette too, under `palette.open.previous`, so a hand that learned the previous chord still works.

**The four places have four chords, and the four under More have an action and no chord.** ⌘1 to
⌘4 are Terminal, Board, Agents and Review, in the sidebar's own order. History, Graph, Usage,
Diagnostics and Settings are gone to deliberately, so `surface.history`, `surface.graph`,
`surface.usage`, `surface.diagnostics` and `surface.settings` each exist with an empty default,
which `mergeBindings` leaves out of the keymap until somebody binds one in Settings.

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
bound now, so each reaches the program in the pane. A stored override for `surface.debug` is
carried to `surface.diagnostics` by `RENAMED_ACTIONS`. Reset font size is on `⇧⌘0`.

**Two rows left this table with spec 20.15, because nothing dispatched them:** `⇧⌘A` for Approve and
`⇧⇥` for Cycle agent mode, both `where: "none"` in `ACTION_STATUS`. Spec 048 T049 then deleted
`agent.approve` from the keymap: no chord approves. A shortcut table is the first
place an implementer looks for what the product can do, which is where fake feature parity does the
most damage. Every action is in the palette, and a palette row for an action nothing dispatches
**says the reason rather than closing in silence**. Mouse support is additive.

**The keyboard refuses an approval and never allows one.** In a pane drawing a request Tervin can
still stop, `⌘.` is Deny this pane's request (`approval.deny`, in the `approval` scope); anywhere
else it is Interrupt the current turn. Allowing takes a press on the card's button, by the owner's
decision, so the brief's `⌘⏎` on Allow once is not bound and `design/tervin/ApprovalCard.tsx` draws no
key cap. The pane refuses typing while the card is drawn, so Return reaches neither the shell nor the
agent's own prompt. A request Tervin cannot stop, or whose hold has run out, is not denied by `⌘.`.

**Focus is `outline: 2px solid` the ring at `outline-offset: 2px`, and it is not suppressed.** That
is the page's `:focus-visible` rule in `tervin/app.css`, in `--ring`. The stock components draw
their own: a 3px ring in `--ring` at half strength, which is shadcn's. Two exemptions are written
beside it: xterm's text area (`tervin/terminal.css`), because the terminal draws its own cursor; and
`[tabindex="-1"]`, a target focused by script and in no tab order. In a split, the focused pane
carries a 1.5px outline in `--primary` on its own edge, and the pane header says "focused" to a
screen reader, so the state is not colour alone.

**A disabled control still explains itself.** The page's `:disabled` rule is 45% opacity with
`cursor: not-allowed`. A stock `Button` is 50% opacity and takes no pointer events, which is
shadcn's, so a `title` on a disabled stock button never shows. Every disabled control puts its
reason in words beside itself, and `docs/INDICATION.md` §5 holds the list.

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
certainty an agent does not have: show plan, command, files, diff, test result, evidence. If Tervin
can see an action but cannot stop it, the word is "observed", never "approved".

**A surface line is one sentence. A settings row's clause is one clause.** Both budgets are the
measure the element is already drawn in. A surface line is marked `data-surface-line` and caps at
**76ch**, and a line may run to two of them, **152 characters**. A settings row caps its clause at
**68ch**, and it may run to three, **204 characters**. `ui/src/design/prose.test.ts` reads both
measures off the components and holds every string to its budget, and `design-doc.test.ts` reads
the numbers back out of this page.

**Neither is a blanket cap, and a blanket cap would make the honesty rule fail
the build.** The approval card's facts, a refusal's reason, the decision record's tamper-evident
caveat, an empty state's two halves, and every sentence that says what a control will write are
longer than a clause because what they carry cannot be shortened without dropping a fact. Each is
exempt by name in `prose.test.ts`, with its reason and one of four categories: refusal, safety,
caveat or provenance.

**An empty state is two statements: what is absent, and what to do about it.** The route is a
chord where the action has one that works from where the sentence is drawn, otherwise the name of a
control on screen beside it, otherwise the path of the file that fills the list. Never a key that
nothing dispatches, never a control that is not there. `design/tervin/Empty.tsx` draws one, and
`ui/src/components/empty.dom.test.tsx` enumerates every site in the product and fails on an
unrecorded one.

In Guided mode add exactly one plain-English sentence under a command: no jargon, no second
sentence. The sentence comes from `rules-engine`'s `explain`, which returns the classifier's own
`reason`, or a clause from a small table of programs Tervin already models, or nothing. Nothing is
the common case. The level is set in Settings, from one vocabulary in `ui/src/lib/disclosure.ts`.
**Expert removes no safety confirmation**, and today it removes nothing at all, which the picker
says.

## Instant rejects

Emoji first, and the rest of the brief's list, in its words:

- No emoji, no chat bubbles, no icons in coloured circles.
- No glass and no decorative gradients. Glow is only for something running.
- No picture behind anything but the terminal, and none there until a person chooses it.
- Never show state by colour alone; pair it with a glyph, shape, or word.
- No looping animation unless something is running. Respect prefers-reduced-motion.
- No progress bars with a made-up end point. Show a count instead.
- Never "magical", "seamless", or "AI-powered".
- If Tervin can see something but cannot stop it, say "observed", never "approved".
- Text below 12px in the chrome.
- Fake feature parity, and a disabled control that does not say why.

Each has a test. Emoji is `ui/src/design/emoji.test.ts`, a scan of `ui/src` for any character a
platform draws as a colour pictograph. Glass and gradients are
`nothing_blurs_a_backdrop_and_nothing_draws_a_gradient_but_the_logo`. Colour alone is
`ui/src/design/tervin/StateGlyph.tsx`, which cannot draw a state without its word
(`every_state_draws_a_glyph_and_a_word`), and `ui/src/design/dots.test.ts`, which requires every
status dot to say whether it is the state or only the colour beside a word. The loop rule is
`motion.test.ts`. The progress bar is `nothing_draws_a_progress_bar`, and
[`INDICATION.md`](./INDICATION.md) §8 argues it. Text below 12px is `type-floor.test.ts`. A
disabled control without a reason is [`INDICATION.md`](./INDICATION.md), which lists every
asynchronous transition in `ui/src` with what indicates it. Colour alone to a screen reader is
silence, and [`ACCESSIBILITY.md`](./ACCESSIBILITY.md) is where that sweep is written down.

## The mark

The mark is an upright **T** of two rounded bars that do not touch, on a rounded tile. It is the
logo of 2026-11-15, from the design pack's `tervin-logo.svg`, which `ui/src/assets/tervin-logo.svg`
copies byte for byte (`the_logo_file_is_the_one_in_the_design_pack` in `theme.test.ts`).

The drawing is `ui/src/components/Mark.tsx`, inline SVG in a **512-unit** box, from the brand asset
at `docs/superpowers/specs/assets/tervin-mark.svg`. Three rectangles, and the numbers are the
asset's, which `mark.dom.test.tsx` reads out of that file and compares with what the component
renders:

| Rectangle | `x` | `y` | `width` | `height` | `rx` |
|---|---|---|---|---|---|
| The crossbar | `136` | `150` | `240` | `44` | `22` |
| The stem, under it and clear of it | `220` | `222` | `72` | `150` | `16` |
| The tile, behind both | `51` | `51` | `410` | `410` | `93` |

No rectangle carries a rotation. `design-doc.test.ts` reads all fifteen numbers and the box back
out of `Mark.tsx` and compares them with the table. The tile is one rectangle where the asset draws
two: the asset's 2-unit hairline is inset by one so its outer edge is the fill's, and the component
draws that rectangle with both paints.

**Every colour in the mark is a theme token.** The tile is `--terminal` with a `--terminal-border`
hairline, so in the dark theme it is the near-black the logo is drawn on. The bars are a two-stop
`<linearGradient>` from `--primary` to `--terminal-foreground`, along the asset's own line from the
crossbar's top left to the stem's foot, so the letter stays legible on whichever ground the tile
has. That gradient is the one gradient in the interface. The asset's three-stop cyan to violet
blend is not drawn.

**The mark has no glow.** The asset draws a blurred copy of the bars, and the redesign allows a
glow on something running and nowhere else. A mark is idle, so the blurred copy is not drawn.

**The mark is drawn in one place in the window**, the sidebar's head: at **20** beside the word
"Tervin" at the sidebar's full width, and at **28** alone in the 64px rail, where it carries the
name the word carries. Outside the window the same two bars are the menu bar's template image,
`menu_bar::mark_rgba` in `crates/tervin-app/src/macos.rs`, alpha only and without the tile, because
macOS paints a template image in the menu bar's own colour. The wordmark is text, the word `Tervin`
at weight 600 in the sidebar's ink.

**The app icons are rendered from the pack's PNG, by hand.** There is no icon script:
`crates/tervin-app/icons/` is regenerated whenever the mark changes. The set in the tree was
regenerated on 2026-11-15 with step 3 alone, from the pack's
`specs/048-redesign-shadcn/design/tervin-icon-1024.png`. Steps 1 and 2 are what producing that PNG
from an SVG took for the mark before it, when no export was supplied, and are kept for the next time
one is not. The plate colour in step 2 is that earlier wrapper's `#0A0B0F`:

```sh
# 1. Render. `qlmanage` is macOS' Quick Look and is the only rasteriser assumed present:
#    this machine has neither rsvg-convert nor ImageMagick. It writes <name>.svg.png into
#    the output directory.
qlmanage -t -s 1024 -o /tmp/tervin-icon /tmp/tervin-icon/tervin-icon.svg
sips -g pixelWidth -g pixelHeight /tmp/tervin-icon/tervin-icon.svg.png   # must be 1024 x 1024

# 2. Key the corners. Quick Look paints its canvas white wherever the plate does not
#    reach. In each corner square of side 200, a neutral pixel brighter than the plate is
#    a blend of the plate and white, so its alpha is (255 - R) / (255 - 10) and its
#    colour is the plate.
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

**The three other icons are drawn by a script.** Settings offers a light one, a grey one and a black
and white one beside the built icon (#1020). `node scripts/app-icons.mjs` draws them into
`crates/tervin-app/icons/choices/` from the rectangles and the blend's line in the logo file, without
its glow, and only the colours differ. `every_icon_to_choose_is_the_logo_as_it_is_drawn_now` in
`design/appicons.test.ts` runs it again and compares the pixels, so run it when the logo changes.

**macOS only**, and that is a fact about the tooling rather than about the product: `qlmanage` and
`sips` ship with the system and exist nowhere else, and step 2 wants Pillow, which is not a
dependency of the tree. The wrapper SVG and the 1024px PNG are build inputs; what is committed is
`crates/tervin-app/icons/`.

## Fonts in the desktop app

The shipped app bundles **Inter** for the interface, **JetBrains Mono** for the terminal and
**Geist Mono** for the tab strip's activity marker, as `woff2` taken from `@fontsource/inter`,
`@fontsource/jetbrains-mono` and `@fontsource/geist-mono`: the latin subset only, upright only.
Inter is at 400, 500, 600 and 700, the four weights the pack's screens load. JetBrains Mono is at
400 and 500, the two weights those screens load. Geist Mono is at 400, because its one reader sets
no weight. That is seven `@font-face` rules, declared in
[`ui/src/design/fonts.css`](../ui/src/design/fonts.css) with the reason for each choice written above
it. The built stylesheet fetches those seven files from `/assets` and nothing else: the Tauri CSP
allows `font-src 'self' data:` only, and a desktop tool must not depend on a network round trip to
render its first frame.

The terminal face is the appearance setting's, and only its default is bundled. `--font-mono` and
each pane's xterm.js font are set from that setting, whose default names JetBrains Mono first and a
Nerd Font chain after it, so that powerlevel10k and starship glyphs, which JetBrains Mono lacks, are
drawn by a Nerd Font when one is installed. An absent family is skipped for the next entry. xterm.js
measures its cell when a pane opens, which can be before the bundled face has loaded, so
[`ui/src/lib/terminalfont.ts`](../ui/src/lib/terminalfont.ts) waits for the face and has the pane
measured again.

Weight, bold weight, letter spacing and the smallest contrast are settings as well (#977), off or at
xterm.js's own values until somebody changes one. `lib/terminallook.ts` sets them on the grid and on
the finished commands' cards together.

So is the space around the text (#991): `terminalPaddingX`, 16 until changed, and `terminalPaddingY`, 14,
each 0 to 40. The left has 3px more, where a running command's frame is drawn, and the foot 2px more.
`terminalSpace` in the same file writes it on the box the grid is fitted in, and the frames and the
finished commands in `tervin/cards.css` place themselves by it. A finished command's text stands 6px
right of the grid's at every setting from 4 up; under that its card stops at the pane's edge. The
full-screen switch is separate: off, a full-screen program has the whole pane whatever is set.

## What that does not cover

`design-doc.test.ts` reads the numbers this page prints. It cannot read the prose, and most of
this page is prose: whether an argument for a number is still the right argument is a reading job.

- **No test renders.** jsdom computes no cascade through `@layer` and performs no layout, so that a
  token reaches an element, that a header is 56px on screen, or that a loop stops under reduced
  motion in the real window, is not observed by any unit test here.
  `specs/048-redesign-shadcn/seen.md` says what was looked at in the real window, and
  `tests/e2e/appearance.e2e.ts` reads computed sizes there.
- **The pack's screens are compared as pictures, and a picture compares pixels, not reasons.**
  `pnpm screens` takes the twelve scenarios, and phase 8 was checked against them pixel for pixel.
- **The contrast ratios are computed from the tokens**, not measured on screen. A token drawn over
  a translucent ground is composited first; anything antialiasing does to a 12px glyph is not
  measured.
- **The two kept colours, `--path` and `--activity`, are a decision nobody has taken.** The values
  are the old interface's; whether they should become `--primary` belongs to the pack.
- **The approval chords the brief draws are not bound.** See Interaction.
- **Nobody has listened to the interface with VoiceOver** since the redesign.
  [`ACCESSIBILITY.md`](./ACCESSIBILITY.md) keeps that list.
