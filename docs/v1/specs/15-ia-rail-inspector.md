# Spec 15 — The five-zone workspace and the context inspector

The filename is stable because `ORDER.json` keys on it. The subject is not: this spec was
"IA: rail, inspector, layout modes" and is now the five zones. The activity rail is out of
scope.

## The rail is out of scope, and why

Paper Chrome specifies five zones — top command bar, surface area, terminal canvas,
context inspector, status rail — and then says explicitly *"do not invent a sixth"*. An
activity rail is a sixth. Surface navigation lives in the top bar instead, as a row of
labels with a 2px accent underline on the active one.

This supersedes the decision the previous version of this spec recorded, which was to make
the rail an opt-in layout above a measured width threshold. That was a defensible hedge
between two documents that disagreed. It is no longer a hedge between two documents: the
design brief is the newer of the two and it decides.

It also happens to agree with the reason the code gave for going its own way.
`ui/src/App.tsx:6-11`:

> That is the design system's central layout rule — two columns maximum, a third pane
> means something collapses — and it is a real constraint rather than a stylistic one. A
> rail plus a terminal plus an inspector is three columns, which on a laptop leaves the
> terminal too narrow to be the thing you work in.

Paper Chrome resolves that arithmetic by deleting the rail rather than by rationing the
inspector: nav becomes 44px of vertical chrome that was already there, and the third
column is gone. The inspector is the only optional column, it is bound to `⌘B`, and the
brief calls it *"never permanent, never a chat window"* — which is the two-column rule
stated as a behaviour instead of a count.

**Consequence for the prose.** The two-columns-maximum sentences at `ui/src/App.tsx:6-11`,
`ui/src/lib/store.ts:36-37` and `docs/DESIGN.md:142` describe a rule that no longer
matches what ships, because a Review surface with a 236px tree and the inspector open is
three columns by any count. Delete them in 15.1 rather than leaving three files arguing
with the layout. What survives from them is *"collapse, never squeeze"*, which is a
behaviour and is kept in 15.8.

## The seam with spec 20

Spec 15 runs ninth; spec 20 (Paper Chrome) runs nineteenth. The division is:

- **15 owns structure** — which zones exist, what occupies each, what each derives from,
  and how the layout responds to width.
- **20 owns appearance** — tokens, type, radii, spacing and the component vocabulary
  applied to those zones.

Numbers appear in both, because a zone with no height is not a structure. Every number
here is Paper Chrome's; 20 verifies them against the v3 reference build and is the place
they change if the build and the brief disagree.

## Slices

### 15.1 — Delete the rail, and the types that describe it

`ui/src/lib/store.ts:42-51` declares `Activity` with nine members — `workspace`, `files`,
`git`, `threads`, `tasks`, `history`, `connections`, `bridge`, `settings` — and renders
none of them. `ui/src/lib/keymap.ts:91` binds `mod+shift+b` to `rail.toggle`, labelled
*"Toggle activity rail"*, and it toggles a rail that does not exist. This is the
built-and-unreachable pattern in its purest form: an entire information architecture typed
and dead, which is exactly what `reachable.test.ts` was written to stop and cannot catch,
because a type is not a component.

Delete `Activity`, delete `rail.toggle`, delete the two-columns-maximum prose named above.

`InspectorTab` (`store.ts:53-60`) goes with it, but by disposition rather than deletion —
each of its seven members has a home under the five zones, and the point of writing them
out is that none of them silently disappears:

| Tab | Where it lives now |
|---|---|
| `thread` | The inspector's thread card. The only one that stays in the inspector. |
| `review`, `files`, `git` | The Review surface. It already exists (`ReviewPanel.tsx`). |
| `diagnostics` | The Debug Bench diagnostics dock (spec 21.3). |
| `connections` | Settings → Hosts (spec 21.8). |
| `details` | The thread card's meta line — tier and thread id. |

The pinning requirement at `spec_file.md:277` — pin a Block, Thread, file, diff, test, task
or diagnostics group — survives as a change of *subject*, not a change of tab. The
inspector shows the focused thread by default; pinning freezes it on one subject until
unpinned. That is a one-field change, and it is what "never permanent" allows: a pinned
inspector is still closable.

*Exit:* `grep -rn "Activity\b" ui/src/lib/store.ts` returns nothing, `rail.toggle` is gone
from `keymap.ts`, and `pnpm exec tsc --noEmit` passes. No type in `store.ts` describes UI
that does not exist.

### 15.2 — Zone 1: the top command bar

44px, full width, `flex: 0 0 44px`, and no surface ever changes its height. Today
`base.css:48` says 42 and `App.tsx:664` consumes it.

Contents, left to right, from the v3 build: mark · identity button · nav · spacer ·
waiting chip · Search · Theme · Settings.

- **Identity** is one button covering the mark, project name and branch, and it opens the
  palette. Three separate targets that all open the same thing is three chances to miss.
  The dirty count sits inside it as `●3` in amber.
- **Nav** is the surface list. It is seven entries after spec 21, not five: Terminal, Plan,
  Agents, Review, Debug, Tasks, History. Active is the 2px accent underline and weight 600;
  inactive is `--muted` at 400. A badge is a bare mono count in `--dim`, not a chip —
  `App.tsx:700-727` currently renders 10px badges, which is below the 10.5px floor and is
  fixed in 20.6.
- **The waiting chip** renders only while something is actually waiting, and it is a
  different control from the state chip in the component vocabulary: 26px tall, radius 5,
  sans 12px, against the state chip's 20/4/11. Spec 20.9 pins both so the difference is
  deliberate rather than drift. Its label is a count and a noun — *"1 agent waiting on
  you"* — derived from `ThreadState::needs_user()`, not stored.
- **Settings** is not part of the nav underline set. It is a shell button that takes a 1px
  accent border while the Settings surface is open.

**A defect in the v3 build not to copy:** the Theme button's label shows the *current*
theme rather than the one it switches to. A button labelled "Paper" while Paper is active
reads as a state, not an action, and the identical geometry to the Search button next to it
makes it read as one more destination. Label it with the target, or label it "Theme" and
show the state elsewhere.

*Exit:* the bar measures 44px at every surface and every width. Every nav entry opens
something. The waiting chip is absent — not greyed, not zero — when nothing waits.

### 15.3 — Zones 2 and 3: the surface area and the terminal canvas

Zone 2 is the growing region between the bar and the rail: `flex: 1; min-height: 0`, with
14px padding and 14px gaps. `min-height: 0` is load-bearing — without it a long output
column pushes the status rail off the bottom of the window, and the app never scrolls as a
page.

Zone 3 is the terminal canvas inside it: a tab row, then the well. The tab row is plain
mono labels at 11.5px with no chrome — no border, no background, no radius — because a
tab that looks like a button competes with the well for the eye, and the well is the
subject. Selection is weight and colour only.

The well is one scroll container per pane, radius 8, 1px `--wellLine`, and it is always the
darkest surface on screen. Today `TerminalPane.tsx:660-670` gives the pane host
`background: var(--tervin-terminal-bg)`, 8px of padding, no radius and no border, and the
default theme sets `terminalBg` to the same graphite as the chrome — so there is no well,
only a region. Making it one is spec 20.5; making it a *zone* with a tab row above it is
here.

The tab row also carries the right-aligned keyboard hint (`⌘D split · ⌘B inspector`). It is
text, not a control, and it is the cheapest fix available for *"unclear what to do where
and when"*.

*Exit:* the surface area grows and the two fixed zones do not. At 400 lines of output the
status rail is still on screen. Selecting a tab changes only its own pane.

### 15.4 — Zone 4: the context inspector

330px, `flex: 0 0 330px`, appearing and disappearing on `⌘B`. It does not slide: layout
animation reflows text while someone is reading output, which is the one thing a terminal
must never do.

Two stacked cards, 12px apart, each scrolling independently — the container does not
scroll, so the thread card cannot be pushed off the top by a long activity log:

1. **The thread card.** State dot, thread name, `tier 1 · 3f2a`, close. Then the task in one
   sentence. Then either the permission card or the settled sentence — never both, and by
   swapping content rather than by hiding one, so nothing occupies space it cannot use.
   The dot derives from the thread's state; it is never written down.
2. **The activity card.** A section label, timestamped rows coloured by kind, and a footer
   pinned with `margin-top: auto` carrying the changed-file list. Each file cross-navigates
   to Review with that file selected — which is the inspector's whole job: it is where you
   find out where to go next, and then you leave.

The permission card inside the thread card runs the *same* `approve()`/`deny()` path as the
approval dialog and the inline block row. Three renderings, one decision path, one audit
entry. Spec 18.1 imposes the same rule on notifications.

**Never a chat window.** `spec_file.md`'s Terminal First mode says context opens as a
temporary panel and there is no permanently visible chat panel; Paper Chrome repeats it.
The inspector is a place you look, not a place you type.

**A defect in the v3 build not to copy:** the inspector column is conditional on the
Terminal surface only, so on Plan, Agents, Review, Debug, Tasks and Settings the status-rail
toggle and `⌘B` change a label and nothing else. A control that changes its label and does
nothing is precisely the failure spec 20.1 is auditing for. Either the inspector renders on
every surface that has a thread in context, or `⌘B` is disabled with a reason on the
surfaces where it cannot act.

*Exit:* `⌘B` opens and closes the inspector with no transition on any property except
colour and opacity. Approving from the permission card and approving from the dialog
produce identical state and identical audit records. On a surface where `⌘B` cannot act it
says so.

### 15.5 — Zone 5: the status rail

26px, `flex: 0 0 26px`, painted `--panel2` with a 1px top rule — the only zone with a fill
of its own, which is what makes it read as a floor rather than as more surface.
`base.css:51` says 25 today and `App.tsx:1043` consumes it.

Text and one button: everything the rail states is text and is not interactive, and the
trailing inspector toggle is the only control in the zone. `spec_file.md:280-290` requires:
shell and cwd, host or SSH connection, git branch and dirty state, agent mode and model
where known, task progress, token and cost where available, remote latency and reconnect
state.

**The toggle is not optional, and it was missing.** It is zone 4's only on-screen
affordance on Terminal, Plan, Review and History — `⌘B` is a chord a first-run user has
not been told, and the palette row has to be looked for. It also has to obey 15.4's
defect-not-to-copy: on the Agents surface and below the width threshold it cannot act, so
it carries the reason as its tooltip rather than changing a label and doing nothing.

**"Where known" and "where available" are load-bearing.** A cost figure for a runtime that
reports none is absent, not zero. The latency slot follows §14.4's refusal — Tervin does
not print a number it did not measure.

Two derivations, not two stored strings: the agent slot is `2 running · 1 waiting` while
something waits and `2 running` when nothing does, computed from thread state; the mode
slot is the active mode verbatim, lowercase.

**Add the streaming affordance the v3 build omits.** Paper Chrome forbids autoscrolling away
from the user's scroll position. That is correct and it creates an obligation: if output
arrives while the user is scrolled up, something must say so. Without it the rule turns a
helpful refusal into silent data loss, which is the same pattern as *"the app does
something and does not say so."*

**It ships in the pane rather than in the rail, and the obligation is met there.** This
paragraph asked for `N new lines` in the rail and it was built as `BehindStrip`, inside
the pane the output arrived in, with its jump-to-bottom button an arm's length from where
the eye already is. Two reasons, and the second is the load-bearing one. A workspace with
four panes has four scroll positions and one rail, so a rail counter has to pick one and
then say which — a sentence there is no room for. And the counter is coalesced into an
animation frame precisely so it does not cost a React render per scrolled line; publishing
it into the store to reach the rail would undo exactly that, for every line of a `yes`
loop, to move a message further from what it is about. `docs/DESIGN.md` records the same
decision from the design side, and `StatusRail`'s own doc comment records it at the code.
**Zone 5 therefore has five slots and one button, not six slots.** Anything reading this
spec for the rail's contents — specs 20, 21 and 22 all do — should build no second counter
there.

*Exit:* the rail measures 26px. Every field present is real; a runtime reporting no cost
shows no cost. Scrolling up during output produces a new-lines count **in the pane**, and
clicking it returns to the bottom. The rail's one button is the inspector toggle, and on
the two surfaces where it cannot act its tooltip says which of the two reasons is in the
way before it is pressed.

### 15.6 — One state, every surface

Paper Chrome: *"Approval state is ONE value rendered everywhere... Any surface showing a
thread's state DERIVES it, never caches it."*

Approving a migration must change, from a single state change: the inline block in the
well, the inspector's thread card, the corresponding plan step, the Deck row, and the
status rail. Five renderings, one value. The v3 build demonstrates the failure mode it is
guarding against — its approval dialog hardcodes an amber header dot in markup instead of
calling the same derivation the inspector uses, so the dot stays amber after the migration
resolves.

**The conflict, stated plainly.** "One value everywhere" is about *state*, not about *copy*,
and the difference matters because the product deliberately renders two different things
depending on whether a request was interceptable. `ThreadPanel.tsx:1210` appends
`· observed` to a risk chip when `risk.enforceable` is false, because Tervin distinguishes
an action it could have stopped from one it merely saw. A single derived state value that
flattened that distinction would make the interface claim a gate it does not have.

The resolution: the derived value carries the `enforceable` flag with it. Every surface
derives the same state *and* the same enforceability, and each renders both. Uniformity of
source, not uniformity of wording.

*Exit:* a test approves one request and asserts all five renderings changed from the same
store update, with no surface holding its own copy. An unenforceable request still reads
"observed" on every surface that shows it.

### 15.7 — Layout modes are compositions, not designs

`spec_file.md:292-334` names four modes. Paper Chrome defines each as an arrangement of the
same five zones, which means none of them is a new screen:

- **Terminal First** — Terminal with the inspector collapsed. The first-run default.
- **Mission Control** — the Agents surface. Depends on spec 16.
- **Review Desk** — the Review surface: 236px changed-file tree, diffs, 172px dock.
- **Debug Bench** — Terminal with a log tab, plus the diagnostics dock. Spec 21.2-21.3.

Written this way there is nothing to build here beyond making them reachable by name from
the palette. The value of writing it down is negative: it stops someone building four
layouts. If a mode needs a component the other three do not have, it is not a mode.

**Three shipped, and the fourth is named rather than faked.** `LAYOUT_MODES` in
`ui/src/lib/store.ts` holds Terminal First, Mission Control and Review Desk; each row is a
surface and an inspector state, and `applyLayoutMode` is the two writes. Mission Control is
the Agents surface as it stands — the Deck beside the Thread — and spec 16 changes what is
*in* it, not what the mode is.

**Debug Bench is deliberately absent, and spec 21 owns it.** It is Terminal with a log tab
and a diagnostics dock; the tab is **21.2** and the dock is **21.3**, in
`21-new-surfaces.md`, which runs after this spec. Built here it could only have been the
plain Terminal surface under a name promising a bench — fake feature parity, which is the
failure this spec exists to remove rather than one it may add. The row arrives with the
dock, and `no_two_modes_are_the_same_arrangement_under_two_names` in
`ui/src/lib/layoutmodes.test.ts` fails if it arrives before it, because a Debug Bench with
nothing behind it is Terminal First a second time.

**Mission Control names no inspector state, which is not an omission.** The Agents surface
*is* the Thread (15.4), so `inspectorVisible` draws no column beside it. A mode writing
`false` there would discard a preference the user cannot see change and then hand them a
closed inspector on the next surface they walked onto, so the field is null and the
preference is left alone.

**Per-mode geometry was not added, against the paragraph above.** There is one
`listColumnWidth` shared by Agents, Review, History and the file explorer, and the reason
is recorded at `App.tsx:741-746` — the layout does not jump when switching between them.
The v3 build's five separate widths are a different model; splitting them apart here would
reverse a decision the code already argues for, from inside the slice whose whole claim is
that it builds nothing. A mode that genuinely needs its own width is a finding about that
width, and it is spec 20's to make.

*Exit:* the three that can exist are reachable by name from the palette, each puts its own
surface and inspector state on screen, and no component exists that only one mode uses. The
fourth is absent by name here rather than present and empty in the interface.

### 15.8 — Width thresholds: collapse, never squeeze

`NARROW = 860` at `App.tsx:80` already hides the supporting column, with the reasoning
attached: *"a two-column compromise at 700px gives two unusable columns instead of one good
one."* Keep it, and add a second threshold above it at which the inspector force-closes.

Measure the second one rather than choosing it: the width at which 330px of inspector plus
28px of surface padding and gap leaves the terminal under 80 columns at the default mono
size. 80 columns is not a nostalgia figure — it is what `git log`, `cargo` output and
almost every `--help` page assume, and below it the well starts wrapping the thing the user
is reading.

Force-closed is not the same as toggled off: the user's preference is remembered and
restored when the window grows. A layout that forgets what you asked for is worse than one
that never offered it.

**The measurement, so nobody has to take it again.** From a real xterm instance built the
way `TerminalPane` builds one and opened in WKWebView — the engine Tauri ships on macOS,
rather than the headless Chrome that would have been easier and would have answered about
a different font stack. The shell's own nesting was put around it and window widths swept
against `FitAddon.proposeDimensions()`. On the machine it was measured on (macOS 26.0,
Apple Silicon, 2x) none of the faces `DEFAULT_APPEARANCE.fontFamily` names first are
installed, so the chain resolves to `ui-monospace` and a cell at `fontSize: 13` is
**8.0361px**. Beside the well the window must cover 330 + 14 + 14 + 14 = 372 for zone 4 and
zone 2's padding and gap, then 16 + 2 + 15 = 33 for the pane's padding, the two well
borders and xterm's scrollbar gutter. 80 columns is 642.9px: the sweep answers 80 at 1048
and 79 at 1047. A machine with one of the narrower faces installed gets more than 80
columns, so the error is towards closing early rather than towards a well that wraps.

**A constant was the wrong shape for it, and 1048 is only the default case.** The
paragraph above reasons about the font *family* and concludes the error runs one way. It
does, on that axis. Three others run the other way and every one of them is a control the
user has:

- **Font size.** `terminal.zoomIn`/`zoomOut` move `appearance.fontSize` between 9 and 32,
  and a terminal profile can set it outright. A cell is a fixed fraction of the em, so at
  20 it is about 12.4px and 80 columns wants about 1395px of window.
- **The file explorer**, `listColumnWidth` wide plus its rule and handle, which stands
  between the window edge and the well whenever it is on: about 1374 at the default width.
- **A vertical tab strip**, 168px in the same place: about 1216.

Frozen at 1048, the threshold left the inspector open beside a 45-column well at 1100px
with the explorer on — the exact outcome it exists to prevent, in a configuration that is
two clicks away. `inspectorMinWidth` in `App.tsx` computes it from all four terms instead;
the fixed chrome and the measured cell are unchanged, and at the defaults it still answers
1048. `app.layout.dom.test.tsx` asserts either side of it at the defaults and at each of
the three axes separately, which is what stops the next reader restoring the constant.

**Two fields, not one.** `inspectorOpen` stays the user's answer and `inspectorForceClosed`
is the layout's, which is why 15.6 persists the first rather than deriving it. Writing the
force-close into the preference would look identical on screen and turn one narrow moment
into a permanent choice, with nothing outside the store able to tell the two apart.

Three controls read the second field rather than only the column: `⌘B` says why it cannot
act instead of toggling something invisible, a layout mode whose hint promises an open
inspector says which half of itself the window could not deliver, and the approval sheet
withdraws its *Answer in the inspector* button — whose whole effect below the threshold
would be to close the dialog and have `approvalSheetOpen` put it straight back.

*Exit:* a written threshold with the measurement behind it. Resizing 1920 → 720 collapses
at both thresholds and never squeezes; growing back restores the inspector if it was open.
`docs/MANUAL-TEST.md` covers the round trip.

### 15.9 — Side-by-side diffs

`spec_file.md:786` requires unified or side-by-side, and Review Desk depends on it.
`git-service` already produces hunk-level diffs; `ui/src/components/ReviewPanel.tsx` has
only the unified view. Its gutters are hardcoded at `width: 44` (`ReviewPanel.tsx:220-224`),
which spec 20.7's mono change has to re-measure — noted here so the two slices do not each
assume the other checked.

*Exit:* a diff renders both ways and the choice persists across restart.

## Verification

```sh
pnpm exec vitest run && pnpm exec tsc --noEmit
```

Manual: resize from 1920 to 720 and confirm each transition collapses rather than squeezes.
Confirm `reachable.test.ts` still passes. Toggle `⌘B` on every surface and confirm it either
acts or explains why it cannot.
