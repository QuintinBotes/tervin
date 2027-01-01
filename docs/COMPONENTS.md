# The component vocabulary

Every surface is built from two folders. `ui/src/components/ui/` holds the stock shadcn/ui
components on Base UI, vendored into the tree. `ui/src/design/tervin/` holds Tervin's own: the
components the brief asks to be custom, and the presentational part of each surface. This document
lists both, the edits made to the vendored files, the shell that holds them, and the class names
the terminal's own files still write. [`DESIGN.md`](./DESIGN.md) is where the tokens, sizes and
rules are; this is where the parts are.

The old component library, Glow, and its stylesheet were deleted in spec 048 phase 8. Nothing in
`ui/src` imports either, and `nothing_of_the_old_system_remains` in
`ui/src/design/tailwind-usage.test.ts` fails if anything does.

## The stock components and where they came from

`pnpm dlx shadcn@4.23.0 add` wrote these from the registry's `base-nova` style, with
`components.json` written by hand at the repository root rather than by `shadcn init`, because
`init` installs unpinned packages and rewrites the stylesheet.
[`specs/048-redesign-shadcn/spike.md`](../specs/048-redesign-shadcn/spike.md) records the run and
every package version: Tailwind 4.3.3, `@base-ui/react` 1.9.0, `class-variance-authority` 0.7.1,
`tailwind-merge` 3.7.0, `lucide-react` 1.66.0, `react-resizable-panels` 4.16.0 and
`tw-animate-css` 1.4.0. Each version was the newest one at least two weeks old on the day of the
run.

| File | Base UI part it wraps | Drawn by |
|---|---|---|
| `badge.tsx` | `use-render` | counts and labels across the surfaces |
| `button.tsx` | `button` | every button |
| `card.tsx` | none | the Threads column's cards |
| `command.tsx` | `dialog` (see below) | the command palette and the eight pickers drawn like it: saved commands, paste history, command history, directory jump, the key reference, workflows, notebooks and universal search |
| `dialog.tsx` | `dialog` | the launch dialog, the workspace directory, Board's confirmations, and every `command.tsx` dialog |
| `dropdown-menu.tsx` | `menu` | `RowMenu`, More, and the approval card's More menu |
| `input.tsx` | `input` | text fields |
| `kbd.tsx` | none | key caps |
| `resizable.tsx` | `react-resizable-panels` | nothing yet but `ui.dom.test.tsx` |
| `scroll-area.tsx` | `scroll-area` | nothing yet but `ui.dom.test.tsx` |
| `select.tsx` | `select` | single-choice settings, and `Picker`'s look |
| `separator.tsx` | `separator` | `sidebar.tsx` only |
| `sidebar.tsx` | none of its own | `shell/Sidebar.tsx` |
| `switch.tsx` | `switch` | on and off settings |
| `tabs.tsx` | `tabs` | History's views, Board's views |
| `toggle.tsx`, `toggle-group.tsx` | `toggle`, `toggle-group` | segmented choices in Settings, the launch dialog, the Graph surface (its Agents and Code views, and Trace, Threads and Roles) and the composer; `toggle.tsx` only through `toggle-group.tsx` |
| `tooltip.tsx` | `tooltip` | the provider `shell/Shell.tsx` mounts once |

`ui/src/components/ui/reachable.test.ts` fails on a component in this folder that nothing outside
it imports, a test counting as a reader. `resizable.tsx` and `scroll-area.tsx` are read only by
`ui.dom.test.tsx`: the pane tree draws its own splits, and no surface uses the scroll area.

**The palette is not shadcn's Command.** The registry's `command.tsx` wraps `cmdk`, and `cmdk`
depends on four `@radix-ui` packages, where the brief names Base UI. Tervin's `command.tsx` has
the same parts in the same file shape, written on Base UI's `Dialog`, with no filtering of its
own: `components/CommandPalette.tsx` ranks its rows and hands them over, so a second matcher could
not disagree about which row is first. The dialog is 600 wide, a little above centre, and never
taller than the window.

**Tailwind's nine state variants are copied, not imported.** The components are written in
`data-open`, `data-closed`, `data-checked` and six more variants from `shadcn/tailwind.css`.
Those nine `@custom-variant` lines are in `ui/src/design/tailwind.css`, so the `shadcn` package,
637 lines for nine selectors, is not a dependency.

## The edits made to vendored files

A later `shadcn add` overwrites a vendored file. Each edit below has to be made again after one.

- **`sidebar.tsx`** lost three things shadcn ships, and its own comment says why. Its `⌘B`
  listener on `window` is gone, because `ui/src/lib/keymap.ts` is the only place a chord is
  bound, and a listener outside it takes a key the terminal would otherwise receive. The cookie
  it wrote on every toggle is gone, because Tervin stores state through `settingsSet`. The mobile
  branch (a Sheet below 768px, through `useIsMobile`) and `SidebarMenuSkeleton` are gone: there
  is no mobile, and the skeleton's pulse is a loop on something that is not running.
  `sheet.tsx`, `skeleton.tsx` and `use-mobile.ts` went with them. `ui.dom.test.tsx` holds the
  listener and the cookie as gone.
- **`dropdown-menu.tsx`**'s `DropdownMenuContent` also passes `anchor` to the positioner, for a menu with
  no trigger of its own.
- **`dialog.tsx`**'s overlay lost `supports-backdrop-filter:backdrop-blur-xs`, because there is
  no glass, and reads `bg-scrim` where shadcn writes `bg-black/10`, because no colour is written
  outside `theme.css`. `DialogContent` ends with `EnglishOriginals`, so a dialog in another language
  can show the English of its safety sentences ([how](../ui/src/lib/languages/README.md)). In English it draws nothing.
- **`scroll-area.tsx`** lost an unused `React` import that `noUnusedLocals` refuses.
- **Every file imports `cn` from `@/lib/utils`.** The registry's Base UI components import it from
  an npm package named `cn`. The plan keeps `clsx` and `tailwind-merge` behind
  `ui/src/lib/utils.ts`, so the imports were rewritten and the package removed. A later `shadcn
  add` writes `from "cn"` again.
- **`command.tsx`** is Tervin's own, as above.

## Tervin's own components

Everything in `ui/src/design/tervin/` is here because Tailwind reads that folder. A surface's hook
and its state stay in its `ui/src/surfaces/` folder, and the markup comes here. The brief names
five custom components; the rest are the presentational half of a surface.

### The five the brief names

**`StateGlyph.tsx`: what something is doing, as a glyph and a word together.** One component
that cannot draw a state any other way, which is how "never show state by colour alone" is kept.
Its table is every state the screens draw: Running, Waiting for approval, Waiting for an answer,
Observed, Finished, Failed, Stopped, Done, Cancelled, Not reviewed, Accepted, Found, Not found,
Could not check, Connected, Owned by this window and Lost, plus a process's exit, drawn as `exit
N` with a check for 0 and a cross for anything else. Only Running is live: it is the one glyph that
turns and, in the dark theme, the one that glows. Observed is an eye and not a check, because
Tervin saw it and could not have stopped it. The two waiting states are in the attention colour.
The file also exports `WaitingGlyph`, the glyph alone for a row whose words already say what it
waits for, and `AttentionBadge`, the solid badge Board and Agents draw, which keeps the word.
`design/tervin/stateglyph.dom.test.tsx` holds every state's word, the exit glyphs, that only
Running is live, that reduced motion stops the turn and keeps the word, and that Observed never
reads approved.

**`WaitingBlock.tsx`: who is waiting on you, at the top of the sidebar, always.** Quiet, it is an
outlined row with a check and "Nothing is waiting on you". With something waiting it is a solid
block in the attention colour: a pause glyph, the count as a sentence, and one row per agent
saying what it needs. In the 64px rail it is a square with the pause glyph and the count, named by
the same sentence. A row goes to the agent and does not answer for it. It owns the live region
that announces a new wait. `design/tervin/waitingblock.dom.test.tsx` holds the three shapes.

**`EnglishOriginals.tsx`: one quiet line under a sheet in another language.** It says that a
sentence there about approvals, rules, secrets or what leaves this Mac is a machine translation no
speaker has read, and its button shows the English. Three states: absent, folded, open.

**`ApprovalCard.tsx`: the approval, in the pane where the command would run.** It takes no focus
and is not an overlay: the pane refuses typing while it is drawn (`paneHoldsApproval` in
`lib/store.ts`), so an answer is a press on one of its buttons and nothing else, and no chord
answers it. It answers through `resolveApproval`, the same call the modal sheet makes, so one
decision is one audit row. The design's "Agent's stated reason" column is not drawn, because
`ApprovalRequest.reason` is Tervin's own sentence and not the agent's. `components/ApprovalSheet.tsx`
draws the same card for a request no pane draws, which is every request from a Thread Tervin
launched: such a Thread is a child of the app and has no pane. The pane's card is for a launched
session a person has continued by hand in one. `ui/src/app.approval.inline.dom.test.tsx` holds
the card in its pane.

**`CommandStages.tsx`: how the runtime split a command (spec 003).** Under the command on the card,
the sheet and the Agents card: each stage's words, the runtime's own word for where it stands, and
the always-allow rule it suggests. All text and no control, because Tervin rated the whole command
itself and writes no rule from a suggestion.

**`EditImpact.tsx`: what a file edit reaches, in Proofmesh's words (#342).** Two lines on the
approval card and the sheet, with what it found behind them. The buttons never wait for it, and
its room is there from the first paint so that nothing arriving moves one.
`design/tervin/editimpact.dom.test.tsx` holds both.

**`CommandCard.tsx`: a finished command, drawn as a card (spec 049).** A header band with the
command and how it ended, a padded body of its output, and a fold. The body is runs of styled text
read by `terminal/wellc.ts`, off the grid and then off the Block's stored bytes, one element per
logical line. An opened card draws the lines above as they are scrolled to, behind a "Show earlier
lines" control, and folds again once it is two column heights out of view. The output's colours are
the program's own, written inline because they are data. Nothing on a card runs anything (a corrected
spelling, #973, is offered under the card and filled the same way):
there is no Rerun, and its menu types the command at the prompt with no Return (#969). The menu is
one per column, `terminal/CardMenu.tsx`, and its entries are a list in `terminal/cardactions.ts`:
copy the command, its output or both, bookmark, find, filter, select, save to a file, attach to an agent
prompt (#979), put back, put back with `sudo`. Selected cards are copied together from a bar at the column's foot. "Find in this output" and "Show
only matching lines" open a bar on the card (`terminal/OutputFilter.tsx`, #970): a view of the
stored output that writes nothing, whose regular expressions run in a thread that is ended after two
seconds. The live grid is not filtered. A command that
finished in an agent's copy of the repo carries a `cp_` chip naming its checkpoint, which opens
Review's Checkpoints on that copy; the chip is absent until the checkpoint exists, and stays absent
where one could not be taken (spec 017).
`design/tervin/commandcard.dom.test.tsx` holds it, and `exit-timing.test.ts` holds the two exit
durations.

**`Lanes.tsx`: an arena's lanes, one row each (spec 031).** The Board's card and Review draw the
same rows: the letter, who runs it, its state as a glyph and a word, its cost and port, and what
became of it. A lane this window holds no Thread for draws no state. Review adds what git reports
of each lane, what was seen of each criterion's test, its committed diff and the pick.

**`Judge.tsx`: an arena's judge (spec 031 US4).** Below the lanes in Review: the ask, the sheet with
the whole message and the profile it goes to, and each opinion under its author with the commits it
was sent. The answer is drawn as text and nothing on it can be pressed. Its words are
`useJudge()`'s; `surfaces/review/review.verdict.dom.test.tsx` holds it.

**`Clarify.tsx`: Clarify on a spec-kit feature (spec 032 US4).** Below the feature's questions in
Specs: the ask, and the sheet with the profile, how it is held and the whole message, before anything
is sent. Its words are `useClarify()`'s; `surfaces/specs/specs.files.dom.test.tsx` holds it.

**`DiffView.tsx`: one file's diff, unified, as git produced it.** Each line keeps git's old and new
numbers, and a changed line carries its sign in a column of its own as well as its tint, so added
and removed never differ by colour alone. The container is the terminal's surface. Lines do not
wrap; the diff scrolls sideways inside its own box above a 560px floor.
`design/tervin/diffview.dom.test.tsx` holds it.

### The rest of the folder

| File | What it draws | Held by |
|---|---|---|
| `PaneHeader.tsx` | every pane's first line: directory, branch where git answered, the agent's state, split and close; the focused pane in a split carries a 2px line and says "focused". A zoomed pane carries a worded badge in the broadcast badge's pill, "Zoomed · 2 hidden", and "· 1 waiting" in the attention text colour when a hidden pane wants you (`zoom`). A press on an empty stretch of the header, held past the 4px threshold, carries the pane (`onDragStart`); a press on a button, an input, the name or the directory does not (spec 051) | `terminal/historycolumn.dom.test.tsx`, the terminal surface tests, `app.zoom.dom.test.tsx`, `app.panedrag.dom.test.tsx` |
| `components/Contributed.tsx`, outside this folder | what a sidecar or an extension put on a pane, in its header, and on a Task, on its card (#956): the program's name first and always, a puzzle piece, or a triangle and weight for `warn`, never the attention colour. A header draws two by name and then "+2"; the tooltip and the screen reader's text have them all. A card draws three rows of each program and counts the rest. Nothing in it is pressed or announced | `components/contributed.dom.test.tsx` |
| `components/FilePane.tsx`, outside this folder | a file in a pane: the pane header every pane has, with the file's name and "Unsaved" in words, over the file panel's own viewer (#1029) | `app.filepane.dom.test.tsx` |
| `components/ThreadPane.tsx`, outside this folder | an agent's conversation in a pane: the pane header, over the Agents surface's own panel for that Thread, with the approval card or a question at its foot. A Thread that is not here is said in words (#1029) | `app.threadpane.dom.test.tsx` |
| `components/PagePane.tsx`, outside this folder | a browser page in a pane: the pane header, a bar with back, forward, reload or stop and the address, and the empty box the page's own window is put over. It says in words why no page is there (#1029) | `app.pagepane.dom.test.tsx` |
| `PaneTabs.tsx` | the 28px row over a split whose panes stand behind one another, and over columns that scroll: a tab per pane with a pause glyph where it waits on you and a radio glyph where it is typed into, and at the end how many wait, in words (#1030); `components/InnerTabs.tsx` reads the store and holds the box that scrolls | `app.innertabs.dom.test.tsx` |
| `AsideBar.tsx` | the 28px bar over a docked or floating pane: which of the two it is in words, Dock right or Float, and Put back in the tab; an empty stretch of it carries the whole box (#930) | `app.spaces.dom.test.tsx` |
| `SpaceTabs.tsx` | the names of the spaces before the tab strip, drawn only with two or more; one that holds panes waiting on you says how many beside the pause glyph, and one your typing reaches says broadcast; a double-click renames | `app.spaces.dom.test.tsx` |
| `PageHeader.tsx` | the 56px header a surface opens with, its name at 16px in 600 and its actions | the surface tests |
| `Agents.tsx` | the Agents surface's three groups, Waiting on you, Running and Finished, and the pinned panel beside the Terminal | `surfaces/agents/`, `pinned.dom.test.tsx` |
| `Board.tsx` | the four columns and their cards; the drag is pointer events, never HTML5 drag and drop | `surfaces/board/board.dom.test.tsx` |
| `Review.tsx` | change sets on the left, the open one on the right, Accept and Reject per file and per set; Orbit's candidate, read only | `surfaces/review/` |
| `History.tsx`, `Runs.tsx`, `Decisions.tsx` | History's frame, its Runs view and its Decisions view | `surfaces/history/`, `surfaces/runs/`, `surfaces/ledger/` |
| `Diagnostics.tsx` | who holds the panes, the file index, the tool versions and the background work | `surfaces/diagnostics/` |
| `Settings.tsx` | the one scrolling page: a 720px column of sections and rows. Agent tools files Model providers (spec 009, `surfaces/settings/providers.tsx`: one row per provider the host returns, its word in an outlined Badge, a test only on a press, and Look again and Add a model endpoint under its Local row) and Isolation defaults (spec 008, `surfaces/settings/isolation.tsx`: what docker answered, the saved tier and image, and a check that starts containers only when pressed) as groups beside Agents and Bridge. Advanced files Change history (#926, `surfaces/settings/changes.tsx`: one row per change with what it was, what it became and when, and Put back while the setting still holds it) | `surfaces/settings/` |
| `Graph.tsx` | the agent graph in three views, Trace (a column per Thread with its tool calls and gates down it), Threads and Roles (one circle per stored Role); a node's shape says what it is (circle for an agent or an open request, rectangle for a tool call, diamond for a gate), and an edge is drawn only where an event named both ends, its kind told by its dash and its word the line's title. A flag is a dotted ring, destructive only for a deadline; no band of controls, the head being the Agents view's. Its code view (spec 053) draws packages and directories instead: never in an agent's state, a Thread count as words beside a node, an edge's words in its title, and a file as a picture rather than a control | `graph.dom.test.tsx`, `graph-layout.test.ts` |
| `CodeMap.tsx` | the Graph surface's Code view: each source the project's root has with what pressing it does, the read map's header (source, read time, program or file, what it cannot tell, what was not drawn), the trail into a package, the map on `Graph.tsx` with this window's Threads counted beside each node, and the inspector under it saying who read, asked to read, proposed and changed which file and when, each placed by the path the agent used | `codemap.dom.test.tsx`, `surfaces/graph/graphsurface.dom.test.tsx`, `surfaces/graph/usecodemap.test.ts` |
| `Timeline.tsx`, `LivePill.tsx` | every stored event on one track with a playhead, the readout ("live, 12m 48s so far" or "3m 12s of 12m 48s") with the wall clock as its title, a mark at either edge where the track does not hold a run's start or end, and the Live or Scrubbed word | `timeline.dom.test.tsx` |
| `Chart.tsx` | a line or bar chart of observed values, with the unit and the range | `chart.dom.test.tsx` |
| `Sparkline.tsx` | a series, or the sentence that says no runtime reported one | `sparkline.dom.test.tsx` |
| `Empty.tsx` | an empty state: what is absent, and the way out | `components/empty.dom.test.tsx` |
| `Picker.tsx` | a list of offers where a row that cannot be chosen says why on its own face | `app.profilepicker.dom.test.tsx` |
| `RowMenu.tsx` | a row's overflow menu on the stock dropdown, with a disabled row's reason at its foot; `RowMenuContent` is the sheet alone, for the menu a column of cards shares | `board.dom.test.tsx`, `agents.table.dom.test.tsx` |
| `Toast.tsx` | one toast: a glyph for its tone, the sentence, at most one action, and a Dismiss where no clock takes it away | `shell/shell.dom.test.tsx` |
| `Literal.tsx` | text a file or a program supplied, every space kept and every invisible character named | `components/workspace-layouts.dom.test.tsx`, `app.notices.dom.test.tsx` |
| `CommandField.tsx` | the text field a command is written in at a pane's foot (#1032): empty, written, waiting for the shell, a sentence under it, or that sentence alone while the field is away | `components/terminal-commandfield.dom.test.tsx` |
| `roles.tsx` | the five agent roles' glyphs; a role is told apart by glyph and name, never by colour | the surfaces that draw a role |

Three stylesheets sit beside them. `terminal.css` draws the tab strip, which stays Tervin's own
markup because reorder, rename, close and the strip's four positions are not in shadcn Tabs, and
the pane, its strips and the overlays, below. `cards.css` draws the command cards xterm places as
decorations. `app.css` is the page's element rules.

## The shell

`ui/src/shell/` is the frame around a surface. There is no top bar and no status bar.

- **`Shell.tsx`** is one sidebar and the surface beside it. It mounts three things once and out of
  flow: the live region for a command that finished elsewhere, the toast host, and the tooltips'
  provider.
- **`Sidebar.tsx`** is the only navigation. Top to bottom: the head, with room for the macOS window
  buttons, the mark and the word; the waiting slot; the four places from `SURFACES` that are
  `primary`; a gap; the problem row while something is wrong; Search and More. It is 256 wide, or
  the 64px rail below 1000 of window width or where the person chose it. Each row's glyph is
  `shell/nav-icons.ts`, a `Record<Surface, LucideIcon>`, so a surface with no glyph fails to
  compile.
- **`MoreMenu.tsx`** holds History, Graph, Usage, Diagnostics and Settings, then the way to the
  project's own switches, and at its foot `Identity.tsx`: the keyboard reference, three links that leave the window, the version, and who git would commit as.
  The current place is marked once: by the row while More is open, by More itself while it is
  closed.
- **`HiddenTabs.tsx`** is drawn only while the tab strip is hidden: how many tabs there are, how many want you or have ended,
  and whether broadcast is on, with a menu of the tabs and the way back to the strip.
- **`ProblemRow.tsx`** is absent with nothing wrong. With a problem it says how many and the first
  one in words beside a triangle. What counts is `problems` in `lib/store.ts`: a daemon Tervin can
  no longer reach, errors logged since Diagnostics was last opened, a remote session that ended.
- **`Announcements.tsx`** is what the window says aloud and does not draw: a command that ended in
  a pane the person is not looking at. The other live region, an agent waiting, is the waiting
  slot's.
- **`DictationMark.tsx`** says the microphone is on (#1037), at the top of the window over every surface and sheet, with the
  words heard so far, Stop and Discard. No switch hides it.
- **`ToastHost.tsx`** is everything Tervin says without being asked, as a stack at the foot of the
  window that floats over the surface rather than taking its height.

`shell/shell.dom.test.tsx` holds the frame: one place marked with More open or closed, a lost
supervisor as a problem and never an exit, and both live regions.

## What is styled by name

Tailwind reads all of `ui/src` (`design/redrawn.ts`), so layout, type and colour are utilities on
the element. A few things are still styled by a name, in the `components` layer, because the rule
hangs off a state attribute, a pseudo element or markup xterm.js owns:

- In `terminal.css`: `.overlay-scrim`, which fades in over 120ms, and `.overlay-surface`;
  `.handle-col`; `.well-strip` and `.well-mark`, the bars inside a pane; `.terminal-surface` and its
  bell, file-drop and secure-input rings; the focused pane's outline in a split, and the dashed
  attention ring on a pane that wants you; the tab band, `.tv-tabs` and `.tv-tab`.
- In `cards.css`: `.block-card-*`, which `terminal/blockcards.ts` and `BlockHeader.tsx` write on
  xterm's decorations, and the finished commands' column.

`tervin/app.css` styles elements only: `body`, `a`, `button`, `input`, `textarea`, `select`, `kbd`,
`:focus-visible`, `:disabled`, the scrollbars, and the reduced-motion block.

A dot is never the only statement of a state; `ui/src/design/dots.test.ts` requires every dot to say
whether it is the state or only the colour beside a word. xterm.js has class names of its own, and a
utility outranks its sheet, so `tailwind.css` never emits `visible`, `invisible` or `shadow` and
`no_component_asks_for_a_class_the_pages_own_sheets_define` in `tailwind-usage.test.ts` fails on a
component that asks for one.

## What this document cannot say

- **It lists parts; it does not say a part looks right.** No test here renders. The screens were
  compared pixel for pixel with `pnpm screens`, and `specs/048-redesign-shadcn/seen.md` says what
  was looked at in the real window.
- **The "Drawn by" and "Held by" columns are a reading of the tree today.** Nothing checks them,
  and a new reader or a moved test will make a row out of date without anything failing.
- **What shadcn and Base UI do inside a component is theirs.** The keyboard of a menu, a select or a
  dialog is Base UI's, and this tree tests what Tervin asks of it, not Base UI's own behaviour.
- **The vendored edits live only in the files.** A `shadcn add` that overwrites one of them is
  caught for the sidebar's listener and cookie by `ui.dom.test.tsx`, for the dialog's blur and
  colour by `tailwind-usage.test.ts`, and for the `cn` import by the type check. Nothing else is
  caught.
