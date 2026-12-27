# What was and was not seen

One section per phase. A claim about pixels is here as seen, or as not seen.

## Starting line (T003)

This file did not exist when phase 1 began, and the tree holds no screenshots from before
the redesign. What was measured on 2026-11-15, on `redesign-shadcn` at `c474b93`, before
any change:

- `pnpm exec vitest run --maxWorkers=4`: 5,469 passed, 1 failed, 383 files. The failure is
  `tests/e2e/app-launcher.test.ts`, which fails on this machine for a reason outside this
  work.
- `pnpm exec vite build`: 68,906 bytes of CSS, `ui-dist` 2,776 KB.

`pnpm typecheck`, `pnpm lint` and `cargo test` were not run before the first change, and
no screenshot of Terminal, Board, Agents, Review or Settings was taken. So T019's
comparison has no "before" picture; the other tree, which is still on the old interface,
is the thing to compare against.

## Phase 1: foundation

### Gates (T018), 2026-11-15

| Gate | Result |
|---|---|
| `pnpm exec vitest run --maxWorkers=4` | 5,506 passed, 1 failed (the known one), 388 files |
| `pnpm typecheck` | clean |
| `pnpm lint` | clean |
| `pnpm exec vite build` | succeeds; 136,581 bytes of CSS, `ui-dist` 2,936 KB |
| `cargo test -p tervin-app --no-fail-fast` | 868 passed, 0 failed, 49 test binaries. Run after the icons changed; `--workspace` was not run |
| `cargo fmt --check` | red on `crates/tervin-core/src/ids.rs` and `work.rs`, neither touched by this phase (rustfmt 1.100.0) |
| NUL-byte sweep, with `bash`, 820 files | only `ui/src/lib/markdown.test.ts`, which `CLAUDE.md` names as expected |
| `ui/src/lib/ipc.registered.test.ts` | green, unedited; no file under `crates/` changed but the icons |

### Checked without the window

- The old stylesheets reach the page unchanged. The contents of `@layer legacy` in the
  built CSS are byte for byte what the old build emitted, in the same order (68,118 bytes,
  font faces aside). This is a comparison of two builds, not a reading of the source.
- Every `url()` in the built CSS is one of nine `/assets/*.woff2` files. No stylesheet
  names a remote host.
- No utility Tailwind emits has the name of a class the old sheets or xterm.js use, and no
  keyframe name is declared twice. A test builds the app to check both.
- No contrast pair in either theme is under 4.5:1 (twelve pairs each).
- The 128x128@2x icon was opened and is the new mark on a rounded dark square with a
  transparent margin.

### Not seen (T019)

The window was not opened at any point in this phase: a dev app from the other tree holds
the dev port. `pnpm app:build` was not run, so the Dock icon was not seen. The web
inspector's network panel was not read.

What a person should look at first, in this order, each against the app built from the
other tree:

1. **The terminal's scrollbar**, in a pane with scrollback, while scrolling and at rest.
   It is the element Tailwind was restyling before its scan was confined, and nothing but
   a look confirms it is back to what it was.
2. **The file editor's focus ring.** Open a file, click into it: the ring should be the
   2px accent ring, not CodeMirror's dotted grey one. This is the one old rule that had to
   be restated outside the layer.
3. **Every surface under Glow and under Paper**, for anything that moved. The old sheets
   are the same bytes, but they are now in a cascade layer, and a library that injects its
   own CSS (CodeMirror, xterm.js) now outranks them wherever both set a property. One such
   rule was found by reading; the window is the check that there is no second.
4. **The quick terminal** (its own window). It now loads `glow.css` and the surface sheets,
   which it did not before.
5. **History.** Its stylesheet used to arrive with its lazy chunk and now loads at launch.
6. **The web inspector's network panel** on launch: nothing should leave `tauri://` or
   `ipc:`. The four Inter files should not be requested at all yet, because nothing draws
   in Inter in this phase.
7. **The Dock icon**, after `pnpm app:build`.

### Open, for the owner

- **The command palette will not be shadcn Command.** `cmdk` depends on four Radix
  packages, which is the plan's fallback 3. The brief names shadcn Command.
- **shadcn's registry now imports `cn` from an npm package of that name.** It was declined
  in favour of `clsx` and `tailwind-merge`, as the plan lists. Each later `shadcn add`
  needs the same one-line rewrite, or the package can be taken instead.
- **JetBrains Mono is not bundled yet** (T010 is unticked). Bundled under its own name it
  becomes the terminal's face on this machine at once, before xterm.js has been taught to
  wait for a web font.
- **Tailwind's reset is not loaded.** The first shadcn component drawn in the window needs
  one scoped to the new components; a global one restyles the old interface.
- **The built CSS doubled** (69 KB to 137 KB): 58 KB of it is utilities for 17 stock
  components that nothing draws yet.

## Phase 2: the shell

### Gates (T037), 2026-11-15

| Gate | Result |
|---|---|
| `pnpm exec vitest run --maxWorkers=4` | 5,380 passed, 1 failed (the known `tests/e2e/app-launcher.test.ts`), 384 files |
| `pnpm typecheck` | clean |
| `pnpm exec eslint ui/src tests/e2e --max-warnings 4` | clean |
| `pnpm exec vite build` | succeeds |
| `cargo test -p tervin-app --no-fail-fast` | 870 passed, 0 failed, 49 test binaries. Run because `tauri.conf.json` changed; `--workspace` was not run |
| `pnpm e2e` | not run: it needs the built app, and the app was not built in this phase |
| `ui/src/lib/ipc.registered.test.ts` | green, unedited; no Tauri command added, removed or reshaped |

### Where the old shell's tests went (T029)

- `components/topbar.dom.test.tsx`, `design/glow/topbar.dom.test.tsx` and
  `design/glow/rail.dom.test.tsx` were deleted with the bar and the rail. Their claims
  that still describe something are in `shell/shell.dom.test.tsx`: one navigation, the
  current place marked once with More open or closed, Search naming the bound chord,
  Review's count in its name, and no tab row.
- `shell/bell.dom.test.tsx`: the count and its rows are the waiting slot's
  (`design/tervin/waitingblock.dom.test.tsx`); a Thread both waiting and asking is one
  row (`a_thread_holding_three_requests_is_one_row`); a click goes where the answer is
  given and answers nothing; log errors are the problem row's. The bell's per-row
  deadline sentences (an ACP request waits as long as you take, a hook's own deadline, a
  passed deadline) are not drawn in the slot. They are the Agents inbox's
  (`surfaces/agents/inbox.dom.test.tsx`, `lib/deadline.test.ts`).
- `shell/identity.dom.test.tsx`: the version, the keyboard reference and "no account, no
  login, no paid tier" are `shell.dom.test.tsx`'s "what More holds besides places". The
  project initial and the identity button are gone with the bar; who git would commit as
  is a line at the foot of More.
- `shell/identity.noopener.dom.test.tsx` is `shell/moremenu.noopener.dom.test.tsx`, with
  the same two claims against the More menu.
- `healthdot.dom` and `tokensparkline.dom` moved to `components/` with their components;
  `gitchip.dom`, `agentchip.dom` and `statusbar.dom` moved to `surfaces/terminal/`, the
  one surface that draws them until phase 3.
- `surfaces/overview/` was deleted with the surface (T024).

### Tests whose expectations changed, and why

- `app.density.dom.test.tsx`: the narrowest window is 900, not 1280, and the surface
  area is the window less the sidebar. The table lost Specs, Runs, Overview and Insights
  and Debug became Diagnostics. The shell's four claims are now about the rail: every
  control is drawn at 900, the place is marked once, the sentence is spoken, and widening
  to 1440 gives words back and adds no control. The palette's width claim reads its
  Tailwind class, because the dialog has no inline width any more.
- `design/columns.test.ts`: the waiting sentence fits one line at 256 through nineteen
  agents (the earlier figure of nine was a prediction; nineteen is the measurement). The
  status bar's rigid fields fit beside the file explorer at its 180px floor at 900, and
  beside the explorer as it opens (320px) they are over by 55.64px. That is stated as a
  measured figure, the way the well's eighty-column figures are, and not defended: it
  needs quiet chrome off, the explorer on and the narrowest window together, and T053
  takes every one of those fields out of the band in phase 3.
- `components/palette.ranking.dom.test.tsx`: the category column is 96px, not 92, because
  the palette is drawn in Inter at 12px and "Terminal profiles" is 95.43px there.
- `design/geometry.test.ts`: a dialog in `components/ui/` drawn with `DialogContent` is
  exempt from wearing the old `.overlay-scrim`, and the same test now holds that the
  redrawn overlay reads `bg-scrim`.
- `app.notices.dom.test.tsx`: its visibility helper fakes `document.hidden` as well,
  because `ToastHost` reads `hidden` now. `shell/` is a scanned folder, and the word the
  old comparison used is a class in the old sheets that Tailwind would emit a utility for
  (`no_utility_the_build_emits_is_a_class_the_old_interface_already_uses`).
- `tests/e2e/visual.ts` and `visual.test.ts`: the narrow stored width is 900, and the
  overlay picture is taken over Board, since Specs is a view of it. The committed
  baselines are still the old interface at 1280 and are retaken in phase 8 (T112).
- `tests/e2e/shell-width.e2e.ts`: rewritten for the sidebar at 900, 1000, 1280 and 1600.
  It type-checks and lints; it was not run.

### A finding for the owner

- `crates/tervin-app/capabilities/default.json`'s description and the reason string in
  `crates/tervin-app/tests/capability_surface.rs` still name `ui/src/shell/TopBar.tsx` as
  the caller of `core:window:allow-start-dragging`. The callers are now the sidebar head
  (`ui/src/shell/Sidebar.tsx`) and the terminal's tab band. Both texts are host files this
  phase was not to edit, and no check reads the path, so they were left as they are.

### Not seen (T038)

The window was not opened in this phase, as in phase 1, and `pnpm e2e` was not run. So
none of these was seen: the sidebar against `Main.png` and `Narrow.png` at 1440, 1000, 999
and 900; the waiting slot with zero, one and two waiting; VoiceOver reading the sentence
once; the window dragging by the sidebar head; the chords and the palette in a real
WebKit; the old Board, Agents and Review inside the new shell.

What a person should look at first, in this order:

1. **The sidebar against `Main.png`, in Glow and in Paper.** The surfaces beside it are
   still the old interface on the old page colour, and the sidebar is the first redrawn
   thing on screen. A missing reset shows here first.
2. **Dragging the window** by the sidebar head and by the empty part of the tab band, and
   the traffic lights sitting in the head's 68px inset rather than over the logo.
3. **The window at 999 and 1000 wide**, where the sidebar changes width, and at 900, where
   the terminal well is narrowest.
4. **⌘K with a pane focused** opens the palette, and **⇧⌘K** clears the terminal.
5. **The waiting slot with a real Claude Code Thread held on a permission**: the block,
   its row going to the pane, and the rail's square at 900.

## Phase 3: the terminal and the approval

### Gates (T057), 2026-11-15

| Gate | Result |
|---|---|
| `pnpm exec vitest run --maxWorkers=4` | 5,414 passed, 1 failed (the known `tests/e2e/app-launcher.test.ts`), 387 files |
| `pnpm typecheck` | clean |
| `pnpm exec eslint ui/src tests/e2e --max-warnings 4` | clean |
| `pnpm exec vite build` | succeeds; the two JetBrains Mono woff2 files are bundled and every `url()` is local |
| `ui/src/lib/ipc.registered.test.ts` | green, unedited; no Tauri command added, removed or reshaped, and no file under `crates/` changed |
| `no_chord_answers_a_pending_permission_request` | green, unedited |
| `cargo test` | not run: no Rust, `tauri.conf.json` or icon changed |
| `pnpm e2e` | not run (T056): it needs the built app |

### Where each status-bar field went (T053)

The status bar under the well is gone. `ui/src/surfaces/terminal/StatusBar.tsx` became
`Readouts.tsx` (git keeps the history) and every field has a stated home:

| Field | New home |
|---|---|
| Shell, transport, what Tervin sees of the pane (`shell integration on`, `no prompt marks`, `alternate screen`), running count, directory and its relationship to the project root | The pane header: the folded directory, with all of these in its tooltip |
| Branch, ahead and behind, an operation in progress | The pane header, beside the directory, from `git_status` for that pane's own directory |
| The Thread's state, observed, mode, isolation tier | The pane header's agent field (state as glyph and word, "Observed", the tier as text; mode and the isolation claim in its tooltip); a click opens the Thread as before |
| Broadcast, a pending key prefix | Worded badges in the pane header |
| "no Blocks", "Blocks not drawn" | The sidebar's problem row (`problems()` in `lib/store.ts`) |
| Remote host, session ended | The pane's own strip, unchanged, and the problem row |
| Agents running and waiting, decisions | The waiting slot (waiting) and the Agents surface (running). No count of running agents is drawn on the Terminal surface any more |
| Background tasks | The right end of the terminal's tab band (`BackgroundTasks`) |
| Way back from a reveal, inspector toggle and its refusal | The right end of the terminal's tab band (`ReturnLink`, `InspectorToggle`) |
| Tool versions, model, cost and tokens, disclosure level, machine load | `Readouts`, in the focused pane's header, only while quiet chrome is off (as before, off by default) |

`readouts.dom.test.tsx` (42 tests) and `app.panefacts.dom.test.tsx` (15) hold the 59 status
bar claims that still describe something. Removed with no successor: the band's 28px rung and
its `contentinfo` landmark (the band is gone), "draws nothing off the Terminal surface" (the
readouts live in a pane header), "says nothing about a host for a local pane" (there is no
host field), and the count of running agents (no surface on the Terminal counts them now).
`columns.test.ts`'s measured figure for the band at 900px (55.64px over beside the explorer)
has no successor: nothing measures the pane header's width yet.

### What a pane header shows, and from where (T040, T041, T042)

Every pane has a header now, single or split, 34px, on `--terminal` with a `--terminal-border`
rule: the directory folded to `~` (500), the branch with its glyph in `--terminal-muted`,
then at the right the agent's name and state from `Pane.threadId` (or the attention badge
"Waiting for approval" while a request Tervin holds is pending), a Split button and, in a
split, Close. The focused pane of a split carries a 2px `--primary` line on its top edge and
says "focused" to a screen reader. The pane's ordinal ("pane 1") is for a screen reader
only; a name somebody typed is drawn. Double-click on the directory or the name renames.

The branch is `git_status(pane.cwd)`, one call per directory, re-asked whenever the project's
own status refreshes (`usePaneRepo` in `surfaces/terminal/panefacts.ts`). T042 measured by
reading `crates/tervin-app/src/commands.rs`: `git_status` with a path outside the open project
and outside every Thread worktree is refused (`outside_project`, from `confined_to_project`).
So a pane outside the project draws no branch, and the directory's tooltip says the path is
outside the project root. `TerminalSplit.png`'s two repositories side by side cannot be drawn
without widening what `git_status` may read, which is a host change: T042 stays blocked on a
review.

The quick terminal draws the same header with no Split, no Close and no readouts: those are
the workspace's actions, handed to a pane by the Terminal surface (`components/panechrome.ts`),
because the quick window must not load `App`. Importing them straight into `TerminalPane`
pulled `App` into the quick window's chunk and moved Board out of the entry chunk, which
`app.codesplit.test.ts` and `quick.dom.test.tsx` caught.

### The Threads column and the dock (T054)

Both are closed when the Terminal opens and no choice is stored, so the terminal opens as the
well alone, as `Main.png` draws it. With both open at the default window the well held 60
columns (`columns.test.ts`). A chevron in the tab band and a palette row open each, and the
choice is remembered as before.

### Which approvals are drawn in a pane (T048)

A request whose `thread_id` is the Thread a pane is running is drawn at that pane's foot as
the design's card, and the modal sheet does not open for it. Everything else (no Thread, or a
Thread in no open pane) is the sheet's, the waiting slot's and Agents', as before.
`review-approval.md` has the detail, and T046's answer: `reason` is always Tervin's sentence,
so the "Agent's stated reason" column is not drawn. "Edit rule" is not drawn either: nothing
saves a rule.

### Tests whose expectations changed, and why

- `app.panehead.dom.test.tsx`: the header is drawn on every pane, so the R3 claim "no header
  on a single pane" became `a_single_pane_has_a_header_too`; the facts moved from the row to
  the directory's tooltip, so `reads` and `factCount` read the tooltip. New: folder, branch
  and agent; a branch Tervin could not read; the focus line; Close only in a split; Split
  splits; broadcast and key prefix in words; a badge does not change the header's box.
- `app.zones.dom.test.tsx`: the floor (the status bar) is gone, so the zone claims are about
  the sidebar and the surface; "never makes the floor the brightest surface" is removed with
  the floor. The tab claims are rewritten for the design's tabs: 28px pills, the selected one
  on `--accent` by `aria-selected`, no rule between tabs and no gradient mark.
- `app.well.dom.test.tsx`: the pane paints `--terminal`; in the dark theme everything behind
  it is lighter (the owner's rule), replacing the alt-screen-well floor.
- `app.attention.dom.test.tsx`: a waiting tab's mark is the pause glyph and " · waiting", not
  `[?]`; the sentence is unchanged.
- `app.integration.dom.test.tsx`: "no Blocks" is read from the problem row.
- `app.projectroot.dom.test.tsx`, `threadpane.route.dom.test.tsx`, `app.density.dom.test.tsx`,
  `app.inspectorrefusal.dom.test.tsx`, `background.dom.test.tsx`, `terminal.dom.test.tsx`,
  `accessibility.dom.test.tsx`, `keybindings.store.test.ts`: retargeted from status bar ids to
  the pane header, the tab band and the readouts.
- `components.test.ts`, `terminal-surfaces.test.ts`, `columns.test.ts`, `geometry.test.ts`:
  the tab and the pane header are the design's (read from `terminal.css` and `PaneHeader.tsx`);
  the band's floor counts the inspector toggle where the git chip was.
- `disclosure.safety.dom.test.tsx`: `ApprovalCard.tsx` is named as a confirmation.
- The font and colour changes (T010, T051) changed `fonts.test.ts`, `glyphs.test.ts`,
  `chrome.test.ts`, `store.themesync.test.ts`, `themes.custom.test.ts`, `theme.test.ts`,
  `app.chromeswitch.dom.test.tsx`, `terminal-altscreen.dom.test.tsx`,
  `terminal-themesync.dom.test.tsx`, `terminal-profiles.dom.test.tsx` and
  `app.themeedit.dom.test.tsx`: the terminal is light under the light theme, a program is told
  the background is light there, and palette evidence is read from an ANSI slot because the
  foreground is the theme's.
- The card changes (T044, T045) changed `blockheader.dom.test.tsx`, `blockcards.test.ts` and
  `terminal-blockcards.dom.test.tsx`: a finished card says "exit N" beside a glyph.

### Not matched until spec 049

Superseded 2026-11-15 by "Spec 049: finished commands as cards" at the end of this file. The
fold and the finished cards are drawn; the nesting is drawn once the agent's command finishes.
`BlockSummary` still carries no rule name, so "allowed by your rule npm test*" is not drawn.

### Not seen (T058)

The window was not opened in this phase and `pnpm e2e` was not run (T056). So none of this
was seen: the header, the tabs, the cards and the approval card against `Main.png`,
`TerminalSplit.png`, `Approval.png` and `ApprovalLight.png`; `vim`, `less` and `htop` under the
new header; the light terminal; JetBrains Mono measured after it loads in WKWebView; a real
Claude Code Thread held on a permission, Return doing nothing in its pane, and the Ledger row.

What a person should look at first, in this order:

1. **A real Claude Code session Tervin launched, continued by hand in a pane, held on a permission.** (A launched
   Thread alone has no pane and is the sheet's, #851.) The card at the pane's foot
   against `Approval.png`, Return and `y` doing nothing in that pane, Allow once and Deny
   answering, and the Ledger row in History. The pane loses rows while the card is drawn, so
   Claude Code's own screen redraws; watch that it recovers when the card goes.
2. **The terminal under Paper.** It is light now (`#f8fafd`), and a palette drawn for a dark
   background may have ANSI colours that are hard to read on it; nothing measures that pair.
3. **The first pane opened before JetBrains Mono loads.** Its cells should re-measure once the
   face arrives (`lib/terminalfont.ts`); a grid with clipped or overlapping glyphs is the
   failure.
4. **The pane header in a split** against `TerminalSplit.png`, and a pane `cd`-ed outside the
   project (no branch, and the tooltip saying why).
5. **The tab strip** against `Main.png`, including a tab holding a waiting pane.

### Open, for the owner

- **The palette editor's foreground and cursor fields now change nothing visible**: the
  terminal's foreground and cursor are the theme's tokens. That is a silent control until
  Settings is redrawn (phase 6) or the owner decides a custom palette may set them.
- **Typing is refused in a pane while its approval is drawn**, including for an observed
  request Tervin cannot stop. That follows "plain Return must never answer or run anything
  while an approval is drawn"; whether an observed request should hold the keyboard is a
  product call.

## Phase 4: Board and Agents

### Gates (T068), 2026-11-15

| Gate | Result |
|---|---|
| `pnpm exec vitest run --maxWorkers=4` | 5,427 passed, 1 failed (the known `tests/e2e/app-launcher.test.ts`), 387 files; the board and agents folders, the keybindings file and `ipc.registered.test.ts` were run again after the last edit, 1,068 passed |
| `pnpm typecheck` | clean |
| `pnpm exec eslint ui/src tests/e2e --max-warnings 4` | clean |
| `pnpm exec vite build` | succeeds |
| `ui/src/lib/ipc.registered.test.ts` | green, unedited; no Tauri command added, removed or reshaped, and no file under `crates/` changed |
| `no_chord_answers_a_pending_permission_request` | green, unedited; the Agents cards draw buttons and no key caps |
| `cargo test`, `pnpm e2e` | not run: no Rust, `tauri.conf.json` or icon changed, and `pnpm e2e` needs the built app |

### How the stored statuses map to the four columns (T060)

`DRAWN_COLUMNS` in `ui/src/lib/board.ts` is the table, derived from the Rust-mirrored
`COLUMNS` (which `board.transitions.test.ts` binds to `crates/tervin-work/src/status.rs`)
under the design's titles, with Done appended:

| Column | Statuses | A card's own word | A drop here moves it to |
|---|---|---|---|
| To do | `backlog`, `ready`, `ready_for_agent` | "Backlog", "Held", none | `ready_for_agent` |
| In progress | `in_progress`, `blocked` | none, "Blocked" | launch consent, as before |
| In review | `in_review` | none | `in_review` (files the Pr gate) |
| Done | `done`, `cancelled` | "Done", "Cancelled" (glyph and word) | nothing: Done takes no drop |

All eight statuses have a column, so a done or cancelled card is drawn where it used to be
counted in a sentence. A status from a host newer than this build is counted and named under
the board. A Done card cannot be picked up: `done` is reached by a verdict, and a drag that
wrote it would be a verdict nobody gave.

### What a card and an Agents row show, and from where

A **card** shows the Task's title, the last segment of `project_root` and its key, a Spec
link where `spec_id` is set, the status word where the column does not say it, criteria as
"N of M criteria met" (no bar), the port, and who is on it: "No agent" with Assign agent (the
launch consent dialog) where `thread_id` is null; the agent's profile name with the pane
header's glyph and word where this window holds the Thread (`agentGlyph`, with Observed where
Tervin cannot stop it); the attention badge, which goes to the pane or to Agents, while it
waits; and a sentence where the Thread is not in this window. In review cards offer "Open
review". Nothing is drawn for files changed, test results or the accept date: no source.

An **Agents row** (Running and Finished) shows the state as `StateGlyph`, the profile name
(or the runtime id), "runtime · repo" (or "Not started by Tervin · repo"), the Thread's
title, the runtime's own state word and the observed duration from its events, Open (the
timeline, as before), Stop only where `capabilities.interrupt` is `supported` and Tervin
started the agent (`api.threadInterrupt`), Review changes on a finished agent Tervin placed in
a worktree, and the old kebab (Open in Terminal, Plan, Forget). A **waiting card** is one per
request in `pendingDecisions`, answered with `resolveApproval` (Allow once, Don't run it),
with the inbox's gate word, reach and deadline, "Flagged because" Tervin's own reason, Open in
terminal where the Thread has a pane here, and Detail (the sheet). A Thread waiting with no
request Tervin holds gets a card saying why no answers are drawn, with Answer in terminal.

### Agents started outside Tervin (T065)

Read, not run: `agents_overview` returns profiles, `agents_discovery` installed runtimes and
`block_agents_all` the runtime ids that produced events. None lists a process Tervin did not
start. The agents Tervin did not start that it does see are sessions somebody typed into a
Tervin pane (`thread://observed`, `ThreadView.paneId`); those are the Observed rows. The
design's `aider` row, an agent running in another terminal, is not built.

### Tests whose expectations changed, and why

- `board.dom.test.tsx`, `useboard.test.ts`: four columns, not three; done and cancelled are
  cards in Done rather than a sentence; no stat chips, no column feet, no bar; the drag
  styles are utilities on `design/tervin/Board.tsx`, so the two CSS-reading tests read that
  file; the reserved refusal space became a refusal drawn out of flow; the refusal notice
  names the drawn titles ("In review", "To do"); the card's focusable body is
  `[data-card-body]`. The "Blocked" chip used as a probe in three project-switch tests is now
  a count of blocked cards.
- `inbox.dom.test.tsx`: a reach that leaves the worktree is marked by `data-leaves` and a
  glyph rather than the amber class.
- `agents.header.dom.test.tsx`, `app.agentssurface.dom.test.tsx`, `app.missioncontrol.dom.test.tsx`,
  `accessibility.dom.test.tsx`, `app.keybindings.dom.test.tsx`: the title is "Agents" and the
  count sentence is `agents-summary`; New Thread reads "Start agent"; rows are
  `agents-row` opened by their Open button; the rotor finds "Agents" and one heading per group;
  a waiting Thread with no held request is a card, so Mission Control's row list starts at the
  running ones and their state word is "Running".
- `agents.table.dom.test.tsx`: the one-control-per-row claim became Open plus one menu.
  **Removed with no successor**: the four narrowing claims (query, filter chip, the empty
  "No Thread matches that." and its Clear), because the design draws no search or filter on
  Agents; the same site left `empty.dom.test.tsx`.
- `prose.test.ts`: Board and Agents draw no line under the title, so they left its lists.
- `motion.test.ts`: 23 transitions, not 24; `board.css` is deleted. `chrome.test.ts` and
  `geometry.test.ts` lost it from their sheet lists.
- `components.test.ts`: the three `tone-teal` uses on Agents are gone.
- `app.density.dom.test.tsx`: Board is found at 900 by its list of absences.
- `stateglyph.dom.test.tsx`: two states added, Done and Cancelled.

### Not seen (T069)

The window was not opened and `pnpm e2e` was not run. None of this was seen: Board and
Agents against `Board.png`, `Agents.png` and `Wide.png`; a drag between the four columns in
WebKit; the refusal sentence over a column; Assign agent through to a launch; an approval
answered from Agents with a real Claude Code Thread; Stop on a real runtime.

What a person should look at first, in this order:

1. **Board in Glow and in Paper.** It is the first full surface on the new tokens beside
   old ones, and the Glow kebab and modal sit inside it.
2. **A drag** from In progress to To do and to In review, and a Done card refusing pickup.
3. **Agents with a Claude Code Thread held on a permission**: Allow once and Don't run it,
   and the History row.
4. **A Claude Code session typed into a pane** (Observed, no Stop).

### Not done in this phase

- T061's redraw of the Specs view (the link is built). T066, the pinned Agents panel. T067,
  `LaunchModal` on Dialog. Each says why in `tasks.md`.

## Phase 5: Review and the diff view

### Gates (T077), 2026-11-15

| Gate | Result |
|---|---|
| `pnpm exec vitest run --maxWorkers=4` | 5,402 passed, 1 failed (the known `tests/e2e/app-launcher.test.ts`), 387 files; the Review folder was run three times more after the last edit, 64 passed each time |
| `pnpm typecheck` | clean |
| `pnpm exec eslint ui/src tests/e2e --max-warnings 4` | clean, no warnings |
| `pnpm exec vite build` | succeeds; the built CSS carries the diff's grid, `bg-add`, `bg-del`, `bg-terminal` and the list's `w-66` |
| `ui/src/lib/ipc.registered.test.ts` | green, unedited; no Tauri command added, removed or reshaped, and no file under `crates/` changed |
| `cargo test`, `pnpm e2e` | not run: no Rust, `tauri.conf.json` or icon changed, and `pnpm e2e` needs the built app |

### What a change set is, and where it comes from

A change set is one tree with uncommitted work: the project directory, or a copy of the repo
Tervin cut for an agent and still holds (`thread_worktrees`, `in_use`), plus the copy of a Task
whose verdict is being given. A copy git reports clean (`uncommitted: 0`) is not read. Each
tree is read twice with `git_diff`: `working_tree` (everything uncommitted against HEAD, which
is what the set lists and counts) and `unstaged` (what the index does not hold). A file in the
first and absent from the second is wholly staged, and that is what "Accepted" means; nothing
is remembered. A set is named by its Task's title (`gate_list`), else its Thread's title (the
Thread whose placement is that worktree), else its branch; the agent is the Thread's profile
name, else its runtime id. Kept copies Tervin no longer holds are named in the band above and
not offered.

### Accept and reject, and what each calls

| Action | Calls | Asks first |
|---|---|---|
| Accept file | `git_diff("unstaged", path, root)`, then, if the file is unchanged since it was drawn, `git_apply_hunks(path, "unstaged", every hunk, reverse false, cached true, root)` | no: it stages, and staging is undone with `git restore --staged` |
| Reject file | the same read, then `git_apply_hunks(path, "unstaged", every hunk, reverse true, cached false, root)` | yes: "Discard the changes to `<path>` that are not accepted? … Tervin cannot bring them back.", Discard or Cancel |
| Accept all N files | Accept file for each file that can be staged, in order; a failure does not stop the next | no |
| Reject all | Reject file for each, after one confirmation naming the count | yes |
| Approve and merge, Send back, Reject (the verdict bar) | `gate_answer` or `task_verdict`, unchanged | as before: a note for the last two |

Nothing acts on one hunk. Spec 037 found that a hunk index can name a different hunk by the
time the host re-reads the diff (#156), so the per-hunk Stage, Unstage and Revert the old
surface drew are gone, and every call sends every hunk of the file. The re-read before each
call refuses a file an agent changed after Review read it, by name; the moment between that
read and the host's own read is not closed, and only a host change can close it. Untracked,
binary and conflicted files cannot be applied by `git_apply_hunks` (it reads the tracked diff),
so they offer neither answer and say why. Reject never touches the index, so what was accepted
survives it.

### Test results (T075)

Read, with no host change: `blocks_query` takes `thread_id`, and Review reads an agent's last
50 Blocks newest first and draws the first with a `TestSummary` as "Tests: 23 passed, 1 failed"
with a check or a cross and the command it came from. That run can predate the agent's latest
edit, which is why the command is drawn. The project tree has no Thread and draws no line, nor
does a set whose agent recorded none. Not built: "Show failed test", and the Board and Agents
rows.

### Tests whose expectations changed, and why

- `review.dom.test.tsx`: rewritten. **Removed with no successor**, because the design removes
  their subject: the five side-by-side claims (the toggle, its persistence, a stored value that
  is neither true nor false, the two renderings of one hunk) and
  `draws_the_boundary_once_where_it_is_and_not_as_a_band_over_every_hunk`. The `diffSideBySide`
  field, its setter and its load left the store with them; the stored row is left in the
  database and no longer read. `asks_first_and_says_that_nothing_brings_the_lines_back` became
  `reject_file_reverts_them_after_asking_and_says_nothing_brings_them_back`. The tint and
  wrap claims moved to `design/tervin/diffview.dom.test.tsx`, where the wrap became a scroll,
  as the design draws it.
- `review.layout.dom.test.tsx`: **removed with no successor**: the 236px column and its token,
  the dock, the scope chips, the "Mark reviewed" seam and its three claims, the two-regions
  claims and the file-name truncation. Kept and rewritten: the selected row (now the change
  set, `aria-current` as well as a fill), the counts in the muted ink, the header count, the
  diff under every mono face, and the repository panel's marks. Refresh on an empty Review is
  `keeps_refresh_reachable_on_a_surface_with_no_diff_to_draw`. "Says the agent's own copy only
  when that is what is read" moved to `review.dom.test.tsx`.
- `review.worktree.dom.test.tsx`: the checkout picker became the change-set list, staging a
  hunk became accepting a file, and an empty project with a changed agent copy now opens that
  copy rather than pointing at a chooser.
- `review.attribution.dom.test.tsx`: `the_scope_the_reader_chose_is_what_the_sentence_says` is
  removed with the scope chips; the sentence always says "Uncommitted". The no-merge claim no
  longer counts "Accept all" as a merge control: it stages one tree's files and chooses nothing
  between two Threads.
- `review.verdict.dom.test.tsx`: the regions and the Graph tab are gone, so the bar is held
  above the detail region; the worktree read is `toHaveBeenCalledWith`, since each tree is read
  twice.
- `usechanges.test.ts`: rewritten over the new view model; the scope, pairing and hunk claims
  went with their subject.
- `design/glow/diffview.dom.test.tsx`: deleted with `glow/DiffView.tsx`; see T070.
- `empty.dom.test.tsx`: the seven unbuilt tabs and their site left the table.
- `inspector.dom.test.tsx`: Review derives the open file and no longer writes it into the
  store, so the untracked-directory route reads the file Review drew.
- `columns.test.ts`: the gutter and sign measurements read `DiffView.tsx`'s grid at 13px.
  Four digits fit the 44px gutter and five do not (see below).
- `app.density.dom.test.tsx`: Review is found by "Task verdict" rather than "Side by side".
- `prose.test.ts`, `design/review.test.ts`: Review draws no surface line and no path label.
- `dots.test.ts`, `glow/reachable.test.ts`: one Glow module fewer.
- `docs/INDICATION.md`: Refresh is no longer dimmed while a read is out (a second read
  supersedes the first), and Review's four answers have a row.

### Not seen (T078)

The window was not opened and `pnpm e2e` was not run. None of this was seen: Review against
`Review.png`; the diff's columns and its sideways scroll in WebKit; an accept or a reject on a
real repository and `git status` agreeing with what Review says; Accept all with one file made
to conflict; a test line from a real agent's run.

What a person should look at first, in this order:

1. **Reject file on a real kept Thread worktree**, then `git status` and `git diff` in a shell:
   the unstaged change is gone and the staged part is not.
2. **Accept all with one file edited in a shell after Review read it**: that file is refused by
   name and the rest are counted.
3. **The diff in Glow and in Paper**, at 900 wide: the list, the card and the scroll.

### Open, for the owner

- **A line number past 9,999 does not fit the design's 44px gutter** at 13px with its 10px of
  padding, and paints into the sign column. Four digits fit. Widening the gutter to about 50px,
  or the padding to 4px, would fit five; the design's number was kept.
- **The per-hunk answers are gone** until #156 is fixed in the host; a partial accept is
  `git add -p` in a shell meanwhile.

## Phase 6: History, Diagnostics, Settings and the two themes

### Gates (T093), 2026-11-15

| Gate | Result |
|---|---|
| `pnpm exec vitest run --maxWorkers=4` | 5,413 passed, 1 failed (the known `tests/e2e/app-launcher.test.ts`), 387 files |
| `pnpm typecheck` | clean |
| `pnpm exec eslint ui/src tests/e2e --max-warnings 4` | clean |
| `pnpm exec vite build` | succeeds |
| `ui/src/lib/ipc.registered.test.ts` | green, unedited; no Tauri command added, removed or reshaped, and no file under `crates/` changed |
| `cargo test`, `pnpm e2e` | not run: no Rust, `tauri.conf.json` or icon changed, and `pnpm e2e` needs the built app |

### The two themes (T084, T085)

`appearance.theme` is `system`, `dark` or `light`; `appearance.terminalColours` is `follow` or
`dark`. `themeFromStored` in `ui/src/lib/store.ts` reads a record written before the redesign:

| Stored | Opens in |
|---|---|
| `theme` already set | that theme |
| `themeSync: true` | System |
| `chromeId: "paper"` | Light |
| `chromeId: "glow"`, `"graphite"`, or none | Dark |
| any other `chromeId` | Dark, and a notice names the id at startup |

A record with no `chromeId` (older than spec 20.4) first gets its chrome from its palette as
before, so a light-palette workspace still opens Light. `chromeId`, `themeSync` and
`quietChrome` are left in the record and no longer decide anything. `activeChromeId` is now
derived from the theme (Dark gives Glow, Light gives Paper; System follows the observed system,
and a system not yet read or unreadable is Dark), so every surface not yet redrawn keeps drawing
from a chrome. Graphite can no longer be reached. "Always dark" is a `terminal-dark` class on the
root that `theme.css` answers with the dark theme's five terminal tokens; `applyTheme` writes it
beside `dark`, and a program's colour-scheme query is told dark while it is set.

### Readouts (T086)

`appearance.readouts` holds four switches, all off on a new workspace. A stored `quietChrome:
false` starts all four on, once; `true` or absent starts them off. Each switch draws:

| Switch | Where | What |
|---|---|---|
| Token use | the focused pane's header, and the sidebar's token line | the model and the tokens the session reported |
| Cost | the focused pane's header | money, only where a runtime reported it |
| Machine load | the focused pane's header | CPU and memory |
| Tool versions | the focused pane's header | node and pnpm |

The palette's Show group answers each once as a notice and leaves the switch alone; "Tool
versions" joined it. The disclosure level is no longer a readout: Settings, Approvals draws it.
The sidebar's daemon dot is gone: a healthy daemon is Diagnostics' card, and a lost one is the
problem row, as before.

### Where every old setting went (T082, T083, T087, T089, T091)

| Old place | New place |
|---|---|
| Appearance: chrome picker, Follow the system | Appearance: Theme (System, Dark, Light) |
| Appearance: Quiet chrome | Readouts: four switches |
| Appearance: everything else (palette, font, cursor, dim, bells, scrollback, renderer, explorer, tab bar, key hints, paste history, restore) | Appearance, unchanged, under the Theme and Terminal colours rows |
| Appearance group: Terminal profiles | Appearance group |
| Policy: disclosure, clipboard writes, policy rules, audit log | Approvals, inline, under "Your rules" and the Observed line |
| Policy group: Triggers | Approvals group |
| Notifications: the macOS notification rows | Notifications |
| Notifications: the events-by-channel matrix (an absence) | removed: the design draws no matrix |
| Model providers, Isolation defaults, Integrations, Team, Board rules (five absences) | removed: the design draws none of them |
| Advanced groups: Agents, Bridge | Agent tools groups |
| Advanced groups: Roles, Keyboard, Shell integration, Hosts, Ledger, macOS, About | Advanced groups |
| Board rules (spec 012 T033, after this redesign) | Advanced group beside Roles: a row per rule tagged `board`, its sentence and switch, a tripped rule's sub beside it, and the guard's sentence under the heading |
| Proposed tasks (spec 012 T010, after this redesign) | The Specs view's plan gate: a row per step with the chosen Role's tile and a Role picker, its sub "no criteria yet" (and "role is set on the card" with no Role), the action "Approve task list" |
| The pattern line (spec 012 T013) | `LaunchModal`, under the runtime line, mono and muted: the coordinator's sentence and its warnings; no route line is drawn yet (spec 002) |
| An unreadable handoff rule (spec 012 T014) | The Roles editor, under Handoff rules: "N rule(s) not understood: '<text>'", the host's words |

New rows: Theme, Terminal colours, "Your rules" (read-only from `rules_list`: each rule's
pattern in mono and its effect as Allow, Ask every time or Always deny, "Switched off" for a
disabled one, and the sentence "Tervin cannot add or change a rule from here yet."), "Agents
started outside Tervin" (Observed only), the four readouts, Agent tools (one row per runtime from
`agents_discovery`, Found with its path or Not found; a probe that failed says Tervin could not
check and draws no row), "Open diagnostics" and "Open in History" (Decisions). Not drawn: Account
(owner), Add rule, the per-rule select and the five category switches (nothing saves a rule; no
rule has a category), Sound and the Dock count switch (no stored setting), Locate (no profile
field stores a binary path).

The audit log stays in Approvals rather than moving to History: History's Decisions reads the
Ledger, which is a different record (`ledger_recent`, sealed) from the rules engine's audit log
(`audit_recent`), and `audit_recent` has one caller, which is this section.

### History and Diagnostics (T079 to T081)

History is four tabs drawn by `design/tervin/History.tsx`: Commands (`blocks_query`,
`block_hosts_all`, `block_tags_all`, through `useHistory`; search, the six filters, the host, the
300-row page, sessions, bookmarks, notes and tags), Runs (`run_list` by 50 with Older runs,
`run_trace`, `run_trace_markdown`, `ledger_verify`), Decisions (`ledger_recent`, `ledger_verify`;
Check the seal and Export in the view's header; Export is disabled with its reason drawn beside
it, because no command exports the Ledger) and Prompts (`PromptHistory`, unchanged). A decision
says its gate in a word: Allowed, Refused, Unanswered, Observed, Not asked. `BlocksPanel.tsx`'s
rows, the host Select and the Diagnostics log and dock are the old components inside the new
frames.

Diagnostics draws four cards above the log: the daemon (Connected, Owned by this window, or
Lost with its reason and never an exit), the file index (`path_index_status`, Rebuild through
`path_index_rebuild`), tool versions (`toolchain`), and background work (a count with no total).

### Tests removed because their subject is gone

- `settings.nav.dom.test.tsx` became `settings.dom.test.tsx`. Removed with the sub-nav:
  `draws_the_designs_eight_sections_in_the_designs_order_and_advanced_last`,
  `marks_the_section_you_are_on_with_a_word_a_screen_reader_reads`,
  `moves_the_focus_with_the_arrows_and_selects_only_when_a_row_is_pressed`,
  `reaches_every_section_from_the_nav_in_at_most_two_presses`,
  `says_what_is_absent_and_which_phase_brings_it_on_every_unbuilt_section`,
  `draws_the_notification_rows_it_has_beside_the_matrix_it_does_not`. Kept and rewritten: the
  census of groups (`every_setting_the_old_sections_held_is_on_the_page`), one group open at a
  time, the group control's name, the full name of Terminal profiles.
- `usesettings.test.ts`: `says_what_a_phase_will_bring_on_every_section_that_is_not_built`,
  `files_a_group_under_exactly_one_of_the_nine_and_none_under_the_five_that_are_absent` (now
  `is_the_designs_order_less_account_and_files_each_group_once`),
  `walks_the_nine_with_the_arrows_and_clamps_at_both_ends`.
- `settings.themesync.dom.test.tsx` became `settings.theme.dom.test.tsx`: the three chrome
  buttons, their lock while the system decided, and the sync switch went with the picker.
- `settings.chrome.dom.test.tsx`: the two section-rail claims. The heading claims became
  `is_not_drawn_smaller_than_the_rows_underneath_it` and
  `opens_every_section_with_a_heading_and_a_line_and_every_group_with_one_sentence`.
- `components.test.ts`: the chrome swatch's rung and the stacked navigation (`.nav-col`);
  both rules stay in `base.css` until phase 8 deletes it.
- `accent.test.ts`: the swatch's hard divisions and its seams under every chrome; the gradient
  census is now the Glow token alone.
- `columns.test.ts`: "holds the longest section name in the box the rail leaves a label";
  `NAV_COLUMN` went with it.
- `app.well.dom.test.tsx`: the Graphite row, which no theme reaches.
- `readouts.dom.test.tsx`: `names_the_disclosure_level_in_force`. The level is Settings'.
- `healthdot.dom.test.tsx` with `HealthDot.tsx`: the daemon's three sentences are
  `diagnostics_says_the_daemon_is_connected_owned_or_lost_in_words`.
- `shell.dom.test.tsx`: the daemon dot claim became
  `draws_token_use_only_while_its_switch_is_on_and_never_a_daemon_dot`.
- `plan-history.dom.test.tsx`: `keeps_the_amber_on_a_value_the_rule_would_otherwise_outrank`,
  since the summary facts carry no amber tone (amber is the waiting colour).
- `empty.dom.test.tsx`: Settings' two Glow Empty sites, and the `RunTrace.tsx` and
  `HealthDot.tsx` entries.
- `lib/disclosure.ts`: `disclosureRailLabel` and `disclosureRailTitle`, which only the readout
  read.

The theme switch test (`app.themeswitch.dom.test.tsx`) and the new Settings tests were written
with the code, not run red against the old code first; the History gate-word and observed tests
and the Diagnostics daemon test were seen to fail first.

### Not seen (T094)

The window was not opened at any point in this phase and `pnpm e2e` was not run, so
`persistence.e2e.ts` (T092) was not extended: it needs the built app to run, and a test nobody
ran is not a check. None of this was seen: Settings against `Settings.png`; a switch surviving a
relaunch; Theme through System, Dark and Light with macOS appearance changed underneath; Always
dark under Light; a custom palette after the migration; History's tabs against rows that
existed before the phase; the seal check; a profile copied from before the redesign.

What a person should look at first, in this order:

1. **Settings in the running window**, top to bottom: the Theme and Terminal colours segments,
   then the old Appearance controls under them, which are still the Glow components inside the
   new page and will look it.
2. **Theme to Light, then Always dark**: the terminal stays dark, `vim` and a prompt read.
3. **A profile from before the redesign** (Paper opens Light, Graphite opens Dark).
4. **History's four tabs and the seal check**, and Diagnostics' daemon card.

### Open, for the owner

- **Graphite users open on Glow.** Both are Dark; Graphite's own colours are gone with the
  chromes.
- **The old sections inside the page are still Glow.** Appearance's palette grid and font
  picker, the disclosure and clipboard rows, the audit log, the macOS table and every group's
  body are drawn as they were. Redrawing them is phase 7's (T096, T097) or a later pass.

## Phase 7: the remaining components on the new system

### The inventory (T095), 2026-11-15

Taken by a script before any change: every source file outside `design/glow`, `base.css` and
`themes.ts` that read a `--tervin-*` token, a `var(--h-N)` rung, `--font-ui` or `--font-meta`,
imported from `design/glow`, or wrote a class the old sheets define. 93 files, grouped by where
they are drawn:

| Where | Files |
|---|---|
| Overlays and dialogs | `ApprovalSheet`, `LaunchModal` (and `launch.css`), `CommandHistory`, `DirectoryJump`, `PasteHistory`, `PromptHistory`, `SavedCommands`, `KeyReference`, `SearchOverlay`, `PathComplete`, `CompletionMenu`, `UniversalSearch`, `WorkspaceDirectory`, `Workflows`, `Notebook`, `MarkdownView`, `ConnectionsPanel` |
| Panels beside the terminal | `FileExplorer`, `FileView`, `FileCompare`, `CodeEditor`, `GitPanel`, `ContextInspector`, `ThreadPanel`, `ProjectInstructions`, `lib/pathlabel.tsx` |
| The terminal surface | `TerminalSurface`, `ThreadsColumn`, `Dock`, `Composer`, `DefaultAgentChip`, `Readouts`, `useComposer`, `useFleet`, `useThreads`, `TokenSparkline`, `PaneTree`, `surfaces/terminal/terminal.css`, `TerminalPane`, `terminal/blockcards.ts`, `BlockHeader`, `pathdecorations.ts`, `wellc.ts`, `WellColumn` |
| Old bodies inside new surfaces | Settings: `about`, `agents`, `appearance`, `controls`, `keyboard`, `ledger`, `macos`, `roles`, `rules`, `terminal`, `Triggers`, `ThemeEditor`; Board: `BoardSurface`, `useBoard`, `SpecsSurface`, `SpecFiles`, `Surface.tsx`; Agents: `AgentsSurface`, `useAgents`; Review: `ReviewSurface`, `VerdictBar`, `useChanges`, `useVerdict`; History: `HistorySurface`, `PromptsAbout`, `useHistory`, `history.css`, `BlocksPanel`, `LedgerSurface`, `useLedger`, `RunsSurface`; Diagnostics: `DebugSurface`, `useDebug` |
| Already-redrawn files still leaning on Glow | `design/tervin/Agents`, `Board` (the Glow `Kebab`), `History`, `Decisions`, `Runs`, `Settings`; `shell/Shell` (`--tervin-bg`), `Sidebar`, `ToastHost` (the Glow `Toast`) |
| The rest | `App.tsx`, `main.tsx` (the fatal overlay), `quick.tsx`, `Mark`, `UnbuiltSurface`, `lib/toasts.ts`, `lib/severity.ts`, `lib/threadstate.ts` |

### Gates (T103), 2026-11-15

| Gate | Result |
|---|---|
| `pnpm exec vitest run --maxWorkers=4` | 5,368 passed, 1 failed (the known `tests/e2e/app-launcher.test.ts`), 387 files |
| `pnpm typecheck` | clean |
| `pnpm exec eslint ui/src tests/e2e --max-warnings 4` | clean |
| `pnpm exec vite build` | succeeds |
| NUL-byte sweep, with `bash` | clean: the only "not text" is `ui/src/lib/markdown.test.ts`, the known one; "unreadable" lines are the files this phase moved or deleted, not yet staged |
| `ui/src/lib/ipc.registered.test.ts` | green, unedited; no Tauri command added, removed or reshaped, and no file under `crates/` changed |
| `cargo test`, `pnpm e2e` | not run: no Rust changed, and `pnpm e2e` needs the built app |

### How a file is converted, and the check that says so

Tailwind reads only what `tailwind.css` names, so a converted file is named one at a time:
`REDRAWN_FILES` in `ui/src/design/redrawn.ts` and an `@source` line each, held equal by
`tailwind_reads_the_redrawn_folders_and_no_other`. Every rule `tailwind-usage.test.ts` holds over
the new folders then holds over the file, plus a new one, `nothing_redrawn_reads_the_old_system`:
no `--tervin-*`, no `var(--h-N)`, no `--font-ui`/`--font-meta`, no import from `design/glow` and no
old class name in a `className`. A file is either registered whole or untouched. Old-system design
tests (`overlays`, `components`, `geometry`, `columns`, `dots`, `glyphs`, `prose`, `type-floor`)
skip registered files with `isRedrawn()`, and their floors were lowered to what is left, each with
a comment.

Words a converted file says in prose that are also old class names (`grow`, `visible`,
`invisible`, `shadow`, `truncate`) are kept out of the build by one `@source not inline(...)`
line, so no utility lands on an old element; phase 8 removes it with the old sheets.

New shared pieces in `ui/src/design/tervin/`: `Empty` (the Glow `Empty`'s three props; a
hand-written empty state is `<div data-slot="empty">` or `"empty-row"`, which
`empty.dom.test.tsx`'s census reads), `RowMenu` (the Glow `Kebab`'s props on the stock
DropdownMenu), `Toast`, `Picker` (the Glow `Select`'s rows that say why they cannot be chosen,
drawn in the stock Select's classes), `roles.tsx` (the five role glyphs, without role hues),
`shapes.ts` (the data shapes hooks hand to components), `LivePill`, and `Graph`, `graph-layout`,
`Timeline`, `Chart`, `Sparkline`, `sparkline-path`, `exit-timing` moved from `design/glow` (T098)
with no gradient stroke.

### What was converted (T096 to T101)

68 files are registered, every overlay, panel, Settings body, the Specs view, the terminal's
columns and dock, the verdict bar, History's rows, Diagnostics, the quick window and the fatal
overlay among them. Also off Glow, unregistered because they are hooks or already in a redrawn
folder: `useAgents`, `useBoard`, `useDebug`, `useHistory`, `lib/toasts.ts`, `lib/severity.ts`,
`lib/threadstate.ts`, `design/tervin/Agents.tsx` and `Board.tsx` (`RowMenu`), `shell/Shell.tsx`
(`bg-background`), `shell/ToastHost.tsx` (the new `Toast`). Deleted: `components/launch.css`,
`surfaces/history/history.css`, `surfaces/specs/Surface.tsx` (T101). `surfaces/terminal/terminal.css`
holds only its header comment.

Decisions taken while converting, each a place the window now differs from before:

- **Old amber is not the attention colour.** Wherever the old interface drew amber (a warning, an
  unverified fact, "observed"), the new one draws foreground ink with a glyph or a word; the
  magenta stays for waiting on you. Green is `--success`, red `--destructive`.
- **Role hues are gone.** The theme has none; a role is its glyph and its name.
- **The mark no longer glows**: it is idle, and the glow was on an idle element. Its tile and bars
  read the terminal and primary tokens.
- **Dialogs.** Pickers and panels opened from the palette are on the stock Dialog or
  `CommandDialog`. Three keep their own scrim and card in the Dialog's classes, because Base UI's
  Dialog would change behaviour a test holds: the approval sheet (it must take focus on every new
  request and must not be dismissed by Escape or an outside press), `MarkdownView` (about 30
  assertions read the container) and the anchored popups (`CompletionMenu`, `PathComplete`,
  `SearchOverlay`, the explorer's row menu).
- **The approval sheet keeps "Don't run it" first and primary**, where the inline card makes
  "Allow once" primary: `the_tab_order_reaches_the_action_then_deny_then_approve` pins the order.
- **Native controls kept native** where a test drives them natively: range inputs, checkboxes,
  `<select>`s in the search filters, the composer, ThreadPanel's pickers and `ThemeEditor`, the
  colour well, textareas (there is no stock textarea), the default-profile radios.
- **The row menu closes on a press outside it**, the platform's rule; the Glow one waited for the
  press to become a drag. `pickup_closes_open_menus...` was rewritten to say so.

### Tests changed and removed

Each conversion rewrote the tests that found elements by an old class, an inline style or the
render container (dialogs now portal to the body), keeping the claim. Claims about old pixels
became claims about the new classes (an overlay asks for `w-[Npx]` with `max-w-[92vw]`, the toast
host is `fixed bottom-8 max-h-[25vh] overflow-y-auto`, a refusal is `text-destructive`). Floors in
the old-system tests were lowered with a comment. `docs/INDICATION.md` §5 moved from 53 to 59
disabled-control expressions, with rows for the verdict bar, the Specs view's guarded button and
the three Settings pass-throughs; `docs/DESIGN.md` no longer links the deleted `Surface.tsx`.

Removed because their subject is gone:

- `design/surface-vocabulary.test.ts`: `draws_three_elements_and_names_the_surface_in_the_document_outline`
  (held now by `specs.document.dom.test.tsx`'s `keeps_the_one_line_one_line`),
  `wraps_the_detail_only_when_there_is_one_so_an_empty_row_takes_no_gap` (nothing; `RunRow` is
  gone), `says_the_state_in_a_word_and_the_percentage_as_a_number` (the word by
  `specs.document.dom.test.tsx`, the no-bar claim by `specs.files.dom.test.tsx`),
  `draws_no_seal_for_a_run_that_has_not_been_sealed` (nothing; the seal is gone),
  `stays_two_rungs_rather_than_becoming_a_component_that_hides_sixty_sentences` (the census in
  `empty.dom.test.tsx`). Its CSS-only tests stay until phase 8.
- `mark.dom.test.tsx`: the two glow claims became `draws_no_glow_because_a_mark_is_not_running`;
  `blurs_the_glow_by_the_asset_own_radius...` went with the glow; the tile-fill equality with the
  asset's hex was dropped and the geometry equality kept.
- `history.dom.test.tsx`: "hides the host Select's tile": the tile no longer exists.

### What remains on the old system, and why

Seven files, all the terminal's own: `App.tsx` (the tab strip's inline colours, the close-tab
confirmation, the connections overlay frame, the key-hint bar, the clipboard question's row),
`components/TerminalPane.tsx` (7,187 lines: the restore strip, the scrollback search, the well's
strip and marks), and `terminal/blockcards.ts`, `BlockHeader.tsx`, `pathdecorations.ts`,
`wellc.ts`, `WellColumn.tsx` (the well's decorations, which read `--tervin-well-*` at runtime).
They were not converted because `App.tsx` and `TerminalPane.tsx` are each one file that cannot be
registered half done, they carry the keymap's dispatch and the PTY's view, and the well's tokens
are pinned by `well.test.ts`, `terminal-surfaces.test.ts` and `chrome.test.ts`, which phase 8
retires. `BlockHeader`, `blockcards` and `TerminalPane` now take the role glyphs from
`design/tervin/roles.tsx`, so none of the seven imports `design/glow`. `useLedger.ts` still
returns old class words (`tone-amber`, `meta`) as values; nothing renders them as classes.

For phase 8, carried from the conversions: `--font-mono`, `--font-mono-size`,
`--font-mono-line-height`, `--inspector-w`, the `edge-flow` keyframes, and the pane rings
(`[data-pane][data-focused]`, `[data-pane][data-wants-you]`) are defined only in `base.css` and
are read by converted files; they must move before `base.css` goes. `docs/DESIGN.md`'s "The mark"
section still describes the glow. The settings row's 68ch measure is an inline style kept so
`prose.test.ts` and `design-doc.test.ts` can read it.

### Not seen (T104)

The window was not opened and `pnpm e2e` was not run (it needs the built app). Nothing in this
phase was looked at on screen: every claim above is from jsdom tests and source scans, which lay
nothing out. The timeline's fixed columns (54 and 118px) were measured at the old 11.5px meta size
and are drawn at 12px now; `permission.requested` comes to about 117.9px, which only just fits,
and Inter's widths were not measured.

What a person should look at first, in this order:

1. **The approval sheet** (a request with no pane): the attention frame and head, the order of
   the buttons, Touch ID and the wider scopes.
2. **Settings top to bottom**, both themes: every old section body is now in the page's rows.
3. **The palette's pickers** (command history, saved commands, directory jump, paste history,
   workflows, notebooks, universal search) at 900 wide, and that a pick fills the pane and runs
   nothing.
4. **The Threads column and the graph dock** (both from the palette), and the toasts.

## The terminal pass: looked at, beside the design (2026-11-15)

Every claim in this section was checked by eye: `pnpm screens` rendered the scenario, and the
render was read beside `design/screens/<Name>.png`. The harness's own limits (no macOS title
bar, Chromium for WKWebView, the DOM renderer for WebGL) are in `gaps.md` and are not
differences.

### Gates

`pnpm exec vitest run --maxWorkers=4`: 5,369 of 5,370 pass; the one failure is the known
`tests/e2e/app-launcher.test.ts` case. `pnpm typecheck`, `eslint ui/src tests/e2e
--max-warnings 4` and `vite build` pass. The window was not opened: the screens are the harness's
Chromium render, not WKWebView.

### What moved, and where each control went

- **The tab band holds the tabs and `+` only.** `⇧⌘E files` left it: the explorer is `⇧⌘E`
  and the palette's existing "Toggle file explorer" row. "recording every line" is no longer
  drawn at rest; the three refusals (a program owns the grid, not forming runs, recording runs
  but not drawing them) still are. "show inspector" is `⌘B` and the palette row; the band draws
  the control only while the inspector is open (to close it) or while it was asked for and the
  window is too narrow (with the reason). The two column chevrons are drawn only while their
  column is open, to close it; opening is the palette's "Show the Threads column" and "Show the
  agent graph dock". The default-agent chip moved into the composer, drawn while its menu is
  open, which `⇧⌘P` does; the composer's own profile picker is the pointer's route to the same
  choice.
- **The composer is one line at rest:** `❯`, a placeholder that says who a press reaches
  ("Message <handle>" for a Thread that accepts input, "Describe a task for a new agent", or
  "Write a line for this pane's prompt" on the terminal route), and at the right either Stop
  (only where the runtime declares a turn can be interrupted) or the send chord. It opens to the
  whole launcher on focus, and stays open while anything is typed, staged, held or refused, and
  while the agent menu is up. **The design's `esc to interrupt` is not drawn: Escape interrupts
  nothing in this product.** The route pair is folded away at rest; the placeholder states the
  route in words until the box is focused, which is a narrowing of `docs/UNIVERSAL-INPUT.md`'s
  "the pair is always on screen with the box" to "always on screen while the box is in use".
- **No inset.** `main` draws no padding and no gap, so every surface runs to the window's edges.
  `INSPECTOR_FIXED_CHROME` dropped the 42px it reserved for them (404 to 362), and the column
  arithmetic in `columns.test.ts` moved with it.
- **Bottom-anchored panes.** Until the buffer fills the grid once, `.xterm-screen` is offset by
  `top` so the rows in use sit at the bottom. The grid keeps its full size (the shell is never
  told a smaller one), the offset is zero on the alternate screen and once the buffer scrolls,
  and it is written only when the count of empty rows changes. Not a transform: the element
  holds the canvas.
- **Tabs are named by their panes:** the program's title, else the pane's directory, else the
  tab's own name (`.` is `makePane`'s "no directory yet" and is not a name). A split reads
  `shop-api, shop-web`; the `·2` count is gone. A resting tab draws no glyph, and the tab in
  front draws none for a running command (its pane header says Running). The close mark shows
  under the pointer or the keyboard only, laid over the tab's trailing padding.
- **The Block header reads `✓ exit 0 · 0.1 s`:** state, a middle dot, then the duration with a
  space before the unit.
- **The waiting block's items** are on `--attention-item`, the design's `rgba(255,255,255,.4)`
  (a token in `theme.css`, listed in `theme.test.ts`'s `FROM_THE_SCREENS`).
- **Row tints read `--terminal-card` first.** Under the light theme they read the old chrome's
  `--tervin-well-card`, which stays dark, and every finished row was a black bar.

### The owner's open question: a time on every output row

Defaulted to the design: no time is drawn on an output row. The arrival time is still recorded
and the element is still there; it is at opacity 0 and shows on hover, with its sentence
("Tervin received this line at …") in the title. Reversing it is one rule in `base.css`
(`.block-card-time { opacity: 0 }`).

### Tests whose expectations changed, and why

None was deleted. Each was rewritten to the new behaviour:

- `app.zones.dom.test.tsx`: the inset and gap test became
  `runs_the_surface_to_the_window_edges_with_no_inset_and_no_gap`; the explorer toggle test
  became `opens_the_explorer_from_its_chord_now_that_the_band_carries_no_toggle`; the tab
  marker ladder now starts with no marker and asserts no marker for a running command in the
  tab in front; the face test sets an exited pane so there is a marker to read; the gutter test
  opens both columns before finding their chevrons.
- `surfaces/terminal/terminal.dom.test.tsx`, `readouts.dom.test.tsx`,
  `app.inspectorrefusal.dom.test.tsx`: the chevrons and the inspector control are found only in
  the states that draw them; the closing route is the control and the opening route is the
  palette's toggle.
- `composer.route`, `composer.destination`, `composer.queue`: the composer is focused first,
  which is what opens it. `app.profilepicker.dom.test.tsx` and `accessibility.dom.test.tsx`
  open the agent menu with its chord rather than a chip click.
- `app.tabtitle.dom.test.tsx`: `follows_the_focused_pane_rather_than_whichever_shell_spoke_last`
  became `names_every_pane_in_a_split_and_does_not_flicker_with_focus`.
  `store.tabtitle.test.ts` gained the directory case and keeps the "Shell" fallback for `.`.
- `terminal-altscreen.dom.test.tsx`, `app.integration.dom.test.tsx`: the resting note is absent
  rather than "recording every line"; the refusal assertions are unchanged.
- `blockheader.dom.test.tsx`: the duration reads `· 1.3 s` and follows the state.
- `columns.test.ts`: the band's floor lost the chip (and now fits beside both columns at 900),
  the well's measured column counts rose by three or four, and the inset term is zero.
  `components.test.ts`'s pressed-control census lost `App.tsx`'s files toggle.
  `contrast.composited.test.ts` names the stamp's opacity 0 and its hover.

## The fidelity pass on Board, Agents, Review, Settings, Palette and Wide (2026-11-15)

Same method as the terminal pass: `pnpm screens <Name>` rendered each scenario and the render
was read beside `design/screens/<Name>.png` and its `.html`. What remains on each screen, with
its reason, is in `gaps.md`.

### Board

- **No "Not built yet" panel.** The four absences (New task, files and tests on a card, when a
  card was accepted, agents started outside Tervin) moved, word for word, into `gaps.md`'s
  Board section. `BoardAbsence`, `ABSENCES` and `BoardView.absences` are deleted.
- **The card draws the repo alone.** The key is a screen-reader-only ` · T-4` after it; the
  delete dialog still names it.
- **The `⋮` menu is out of sight at rest**, laid over the card's corner and drawn under the
  pointer, under the keyboard (`focus-within`), or while its sheet is open. Its title no
  longer wraps early to make room for it.
- `Assign agent` and `Open review` are the small (32px) button, as in the design.
- Gates: vitest 5,369 of 5,370 (the known `app-launcher` case); typecheck, eslint, vite build
  pass. Under a `-t` filter, `app.density`'s "Diagnostics ... at 900 ... glow as under
  graphite" fails consistently in combination with other surfaces and passes alone and in the
  full run; it was not traced and is not touched by this change.

Tests rewritten, none deleted:

- `board.dom.test.tsx`: `names_every_part_of_the_design_it_does_not_draw_instead_of_leaving_it_out`
  became `names_every_part_of_the_design_it_does_not_draw_in_gaps_md_rather_than_on_the_board`:
  no panel on the board, and the four names in `gaps.md`'s Board section.
- `useboard.test.ts`: `names_what_the_design_draws_and_this_tree_cannot_rather_than_drawing_it`
  became `hands_the_surface_no_list_of_absences_to_draw`.
- `app.density.dom.test.tsx`: Board's `present` string is "The board could not be read",
  the sentence the harness's rejected read draws, instead of the panel's first entry.

### Agents

- **Quiet by default, news when it is news.** The summary and the decision count are
  screen-reader-only (the group headings carry the counts). On a decision card the reach, the
  gate word and the deadline word are drawn only when they say something unusual: a known
  reach, a gate Tervin cannot hold, a hook's deadline. `Deadline` gained `open`, set in
  `lib/deadline.ts`, so no second file reads `holds_until`.
- **Detail is drawn only on the request the sheet can show.** On any other row the reason is
  screen-reader-only text in place of a dim button.
- **Identity.** A numbered actor (`claude-1`) is kept as written; a bare runtime id still
  reads as a product name. The second line is the runtime's product name from the host
  (`ThreadView.displayName`, kept by `observeThread` from `agent.display_name`, or from the
  newest event), then the repo. Held time reads `waiting 2 min` (`formatWaited`).
- **Rows.** The activity line is the state as a sentence start and, where observed, `running
  14 min`; a finished row drops the state word its glyph already says; "not recorded" is in
  the line's title. Open, Stop and Review changes are the 32px button; the `⋮` is out of
  sight at rest. "Start agent" has its `+`; "Answer in terminal" is a ghost button.
- **The completed Thread's "can be stopped" is fixed** in `useThreads.ts`: the gate word is
  null on a Thread that is not working or waiting, and the column draws none.

Tests rewritten, none deleted:

- `inbox.dom.test.tsx`: `offers_the_sheet_only_for_the_request_the_sheet_can_show_and_says_why_not`
  now asserts no Detail button on the other row and the reason in its screen-reader text.
- `usethreads.test.ts`: the open deadline carries `open: true`. Added
  `says_nothing_about_stopping_a_thread_that_has_finished`.

### Review

- **The Repository column left Review's default layout.** `ReviewWithRepository` in `App.tsx`
  draws `ReviewSurface` alone unless `repositoryColumnOpen` is set; the palette's "Show the
  repository beside Review" (category Show) sets it and opens Review. Not persisted.
- **The verdict bar is quiet when nothing awaits a verdict**: screen-reader text, no Refresh
  verdicts button. The header's Refresh also calls `verdict.refresh()`.
- **One-row file header**: the attribution paragraph became the title on "changed by" and an
  `sr-only` copy (`review-attribution` keeps its test id); the confirm, cannot-apply and
  accepted lines still draw the band under the header.
- **The diff is `w-max` with a floor of the box or 560px**, so long lines scroll inside the
  box instead of being cut off. The other files' rows draw the theme's border, not
  `currentColor`, and Not reviewed is the word alone.

Tests rewritten, none deleted:

- `app.layout.dom.test.tsx`: the file's `beforeEach` opens the repository column (its claims
  are about the two-column case); added `is not drawn until the palette asks for it, and then
  is`.
- `app.missioncontrol.dom.test.tsx`: `brings_no_width_of_its_own_to_the_surfaces_that_still_have_one`
  opens the repository column before measuring it.
- `app.density.dom.test.tsx`: Review's `keeps` is null; the verdict bar's label is still in the
  tree as screen-reader text, so `present` is unchanged.

### Settings

- **Three folds, no deletions.** `Fold` in `design/tervin/Settings.tsx` is a native
  `details` with a summary row drawn like a group row. Under Appearance it holds the whole old
  `AppearanceSection`; under Approvals, `DisclosureField` and `RulesSection`; under Advanced,
  the seven `GroupRow`s, which still open one at a time. Contents stay mounted, so each reads
  from the host when it did before, and every Settings test passes unchanged: jsdom does not
  hide a closed `details`. **Not seen:** keyboard focus order through a closed fold in
  WKWebView, which a real window should confirm.
- **The page carries `.tv`**, so a bare `border` is `--border`.
- **Rows keep their control on the same line:** the label column is `flex-[1_1_15rem]`.
- **Rules:** the name is drawn only where it differs from the pattern. The harness's rules
  now use the engine's wire shape (`{ match: "prefix", prefix }`), which it did not before:
  the raw JSON the first pass saw was the fixture's, not the build's.
- **Harness:** `macos_status` and `notification_settings` answer with the host's notification
  rows; `agents_discovery` answers with the design's three tools.

No test was rewritten for Settings.

### Palette

- **Untyped rows draw a glyph, typed rows the category column.** `Entry` gained `icon`,
  `waiting`, `menuLabel` and `typedOnly`. The category span is still the row's first span in
  both modes (screen-reader-only untyped), so the tests that walk spans by index read the same
  positions; the blank glyph is an `svg`, not a span.
- **The untyped groups:** Go to holds the places only (category Surface, Usage hidden, the
  three folded views `typedOnly`); Terminal leads with New pane, Split right, New Thread and
  stops at three; Show stops at three.
- **The waiting glyph is `WaitingGlyph`** in `design/tervin/StateGlyph.tsx`, which may read
  the attention colour; the palette file still reads none of it.
- **The dialog sits at `top-[6vh]` with `max-h-[86vh]`** (`components/ui/command.tsx`).

Tests rewritten, none deleted:

- `palette.dom.test.tsx`: `the_groups_are_waiting_on_you_go_to_terminal_and_show_in_that_order`
  now expects the design's place names, exactly the seven places in Go to, and exactly three
  Terminal rows.

### Wide

- **The pinned Agents panel** is new: `PinnedAgentsPanel` (presentational, in
  `design/tervin/Agents.tsx`) and `PinnedAgents` (the hook, in `surfaces/agents/`), lazy in
  `App.tsx` and drawn inside the one `Suspense` boundary only on the Terminal surface while
  `agentsPanelOpen` is set. Cards: state glyph and word, agent name, task (or the observed
  note), activity, and Review changes where offered. No Stop: the design's panel has none.
- **Palette:** "Show the pinned Agents panel" / "Hide …" (category Show).
- **Harness:** the Wide scenario opens the panel instead of the Threads column.
- New test `surfaces/agents/pinned.dom.test.tsx`; `docs/COMPONENTS.md` counts it.
- Census tests updated, not loosened: `empty.dom.test.tsx` names `PinnedAgents.tsx` with its
  reason; `geometry.test.ts` scans seven files in `surfaces/agents/` (was six).
- **Not seen:** the panel beside an open inspector, and the well's column count with the panel
  open at 1280 px.

## Spec 049: finished commands as cards (2026-11-15)

Rendered with `pnpm screens Main TerminalSplit Approval ApprovalLight Narrow Wide` and read
beside each design PNG.

- **Main.** `git status --short` and `npm test` are DOM cards: border on four sides, 8px corner,
  header band, padded body, 10px apart, `✓ exit 0 · 0.1 s` and `✕ exit 1 · 8.4 s`. `npm test`
  prints 45 lines in the harness (41 passing suites, then the design's four lines) and shows its
  last four and "Show 41 more lines", as the design does. The running `claude` card is form A in
  the grid (Q6). The pane header reads "claude-code · Running · 1 command running": the
  harness now reports the agent's `npm test -- checkout` as `AgentBlocks` would, with the pane
  id `thread:thr_claude_1`.
- **Approval, ApprovalLight, Narrow.** `git rebase main` and `npm test -- checkout` are cards
  above the prompt and clear of the approval card. A first render drew them over the approval
  card: `anchorToBottom` compared rows and skipped the pixel height that changed when the
  grid was refit. It compares pixels now.
- **TerminalSplit, Wide.** The same cards in each pane of the split.
- **"Copy output"** is drawn on hover or keyboard focus only; the design's header has no action.

Not seen: the real window (WKWebView paint, the `webgl` rung), a daemon reattach, `less`,
`htop`, `vim` and Claude Code's own interface in a pane that releases, and a pointer selection.

Tests rewritten, none deleted:

- `components/terminal-blockcards.dom.test.tsx` runs its 32 pairing claims with the release held
  (`holdReleases`, `terminal/history.ts`). They read finished cards off the grid, where the
  release no longer leaves them; the pairing they hold is what the release binds a card to its
  record by. The file gained three claims run on the shipped path:
  `pairs_each_released_card_with_its_own_record_when_a_burst_precedes_the_events`,
  `a_release_never_resizes_the_pty`, and
  `the_grid_box_is_as_tall_as_its_rows_in_use_and_the_terminal_keeps_its_size`.
- `app.blocknav.dom.test.tsx`: `moves_by_one_command_rather_than_by_a_fixed_number_of_lines`
  now expects no sticky header after one ⌘↑, since the command above is a card and not grid
  rows, and the `cargo build` card focused after a second ⌘↑.
  `moves_forward_to_the_next_command_and_stops_at_the_last_one` now expects ⌘↓ from the
  newest card to return the keyboard to the grid, and nothing said past the last command.
- `terminal/spike049.dom.test.ts` drives the shipped `attachHistory` through an adapter of the
  spike's shape; its six assertions are unchanged.

### Spec 049, second pass: find, copy, links, transitions (2026-11-15)

- **A defect seen in TerminalSplit and fixed:** the agent's running `npm test -- checkout` was
  drawn nested inside the user's earlier `npm test` card, saying "Ended, no status reported
  yet". Two causes: the harness started every command at `NOW - ms`, so intervals overlapped,
  and `nestedIn` nested an agent command still running, which spec US7 AS5 refuses. Both fixed;
  `a_running_pane_block_nests_nothing_and_its_agents_commands_are_counted` holds the second.
- **A new scenario, `Nested`**, with no design PNG: Main's pane after `claude` finished. The
  `claude` card nests `npm test -- checkout` and `git diff --stat`, each saying "claude-code ran
  this" and "As the agent reported it. It may be incomplete." The pane header still says
  Running because the harness's Thread state is `executing`.
- In the split, the pane header's "· 1 command running" is cut to "· 1" by the narrow header's
  existing truncation.

Tests rewritten, none deleted:

- `design/type-floor.test.ts`: the two exemptions for `wellc-probe.ts`, whose own comment asked
  for their removal with the prototype, are gone with it.

## Phase 8: the old system removed (2026-11-15)

### How "the screens did not move" was checked

`pnpm screens` was run on the tree before any change and kept as the baseline. Every later run
was compared with it pixel by pixel (`pngjs`, threshold 0), ignoring only the pixels that
already differ between ten runs of the unchanged tree: the two spinners in Main, Nested,
TerminalSplit, Wide and Board, which turn while the page is photographed. Each remaining
difference was opened and read. Two removals did change a screen and were not made as first
written; both are under "Kept, and why".

### Step 1: the page stops loading the old sheets (commit `d6704e3`)

The page's element rules (`body`, `button`, `input`, `kbd`, focus, scrollbars, the reduced
motion block) and the class names the terminal's own files still write (`row`, `col`, `btn`,
`well-strip`, `terminal-surface`, `block-card-*`, the pane rings, the `edge-flow`,
`overlay-scrim-in` and `bell-pulse` keyframes) moved to `design/tervin/app.css`, in a layer named
`app` where `legacy` was, each colour on a theme token. `theme.css` took `--font-mono`,
`--font-mono-size`, `--font-mono-line-height`, `--font-keycap` and `--inspector-w`. The seven
terminal files read theme tokens or literals in place of `--tervin-*`, `--sp-*`, `--text-*`,
`--h-*`, `--dc-*`, `--radius-button` and `--font-meta`. All twelve scenarios identical.

Found while doing it: with the old sheets gone the "Ligatures in the interface" switch had no
reader, a control that silently does nothing. `.mono` reads `--mono-ligatures` again.

### Kept, and why

- **`--path`** (`#22d3ee` in both themes): a file path in terminal output. Mapping it to
  `--primary` changed Wide (the `/src/cart/CartSummary.tsx` lines).
- **`--activity`** (`#8b5cf6` dark, `#4442d0` light) and **Geist Mono** for the tab strip's
  `[…]` mark of a command running in a tab that is not in front. `--primary` changed Main and
  ApprovalLight, and JetBrains Mono changed the bracket glyphs. Geist Mono stays bundled for
  this one reader; Geist sans is gone.
- **Sizes under 12px** that the screens draw: `kbd` and `.label` at 10.5px, `.meta`, `.btn-xs`
  and `.well-mark` at 11.5px, and five inline sizes in `App.tsx` and `TerminalPane.tsx`.
  `type-floor.test.ts` names each and fails on any new one. Raising them is a design decision
  that moves the screens.
- **The `@source not inline(...)` line** in `tailwind.css`: xterm.js toggles `visible` and
  `invisible` on its scrollbar and draws a `shadow`, and a Tailwind utility of the same name
  would restyle them. The line now excludes those words for xterm's sake, and `grow` and
  `truncate` for the terminal's own markup.

### Changes no screen shows

- Text outside the redrawn regions (the close-tab confirmation, the connections overlay frame,
  the key-hint bar, the clipboard question) inherits Inter where it inherited Geist.
- Old colours that no scenario draws moved to the nearest theme token: a link and its hover,
  the focus ring, button hover, the scrim and overlay card, a pane's secure-input and file-drop
  rings (amber to the terminal's ink, violet to `--primary`), the pane waiting ring (amber to
  `--attention`), the hover-only time stamp on a card (11.5px to 12px).
- Settings, Appearance: a palette swatch is drawn on the terminal surface the window shows
  (`#05070c`, or `#f8fafd` under the light theme), not on the old chrome's well, and the
  "weakest" figure and the editor's contrast report are measured on that surface. The old
  figure measured a background the terminal stopped painting in phase 3.
- A role on a card header is its glyph and its word; the role hue went with phase 7's decision.

### Tests retired, and what holds each rule now

| Retired | What holds its rule now |
| --- | --- |
| `accent.test.ts`, `chrome.test.ts`, `well.test.ts` | the darkest-terminal and contrast rules: `theme.test.ts` (`the_terminal_is_the_darkest_colour_the_dark_theme_writes`, `foreground_on_each_surface_meets_contrast_in_both_themes`) |
| `chrome.test.ts`'s glow and blur only on something live | `tailwind-usage.test.ts` (`the_live_tokens_are_read_only_under_a_live_selector`, `nothing_blurs_a_backdrop_and_nothing_draws_a_gradient_but_the_logo`) |
| `bell-pulse.test.ts`, the old-CSS half of `motion.test.ts` | the rewritten `motion.test.ts`: loops only on something live, the 400ms ceiling, reduced motion, the bell pulse |
| `components.test.ts`, `dim.test.ts`, `geometry.test.ts`, `token-values.test.ts` | one geometry: `theme.test.ts` `the_radius_is_one_value` |
| `glyphs.test.ts` | its real claim, the glyph advances, moved to `columns.test.ts` |
| `overlays.test.ts` | `components/overlays.dom.test.tsx` |
| `themes.dom.test.ts` | `app.themeswitch.dom.test.tsx` (`system_follows_the_system…`, `a_switch_changes_one_class_on_the_root_and_no_component`) |
| `contrast.composited.test.ts` | every case read `base.css`; the compositing arithmetic is `contrast.test.ts` `half_white_over_black…` |
| `contrast.test.ts`'s chrome rows | text contrast per theme: `theme.test.ts` `foreground_on_each_surface_meets_contrast_in_both_themes` |
| `review.test.ts`, `surface-vocabulary.test.ts`, `terminal-surfaces.test.ts`, `tokens.test.ts` | they read the deleted sheets; `nothing_of_the_old_system_remains` in `tailwind-usage.test.ts` fails on any old token or Glow import anywhere in `ui/src` |
| every `design/glow/*.dom.test.tsx` and `glow/reachable.test.ts` | the components they tested are deleted; the stock components are `components/ui/ui.dom.test.tsx`'s and the custom ones `design/tervin/*.dom.test.tsx`'s |
| `fonts.test.ts`'s Geist sans weight scan and `base.css` checks | Inter and JetBrains Mono by the pack-weight tests; Geist Mono by `bundles_one_weight_of_geist_mono_because_its_one_reader_sets_none` |

`dots.test.ts` was kept: with `stateglyph.dom.test.tsx` it holds "never colour alone".

Not kept, for the owner to judge: `tokens.test.ts`'s "every `var()` read resolves to
something", the glyph census, and `empty.dom.test.tsx`'s `base.css` half (the empty states
now disagree on ink and max-width).

### Tests rewritten

- `motion`, `type-floor` (the 12px floor with named exceptions, failing on a new one and a
  stale one), `tailwind-usage` (gains `nothing_of_the_old_system_remains`, T114), `fonts`,
  `contrast` (the dark-terminal table, the light terminal, the hue check on `--activity`),
  `accessibility.dom`, `columns`, `app.density` (over the two themes; it passes in full,
  Diagnostics at 900 included).
- `theme.test.ts` gains `the_terminal_surfaces_a_palette_is_measured_on_are_the_two_terminal_tokens`;
  `app.themeswitch` gains `the_three_chrome_keys_are_read_once_and_never_written_back`.
- Moved from chromes to the two themes: `themes.custom`, `store.themesync`, `app.themesync`,
  `app.themeedit`, `app.well`, `settings.chrome`, `settings.theme`, `settings.themes`,
  `components.dom`, `overlays.dom`, `terminal-surfaces.dom`, `terminal-themesync.dom`,
  `agents.dom`, `plan-history.dom`, and about fifteen other dom tests.
- `design-doc.test.ts` was rewritten with `docs/DESIGN.md`: it reads every token, the type
  sizes, the radius, the layout widths, the motion table, the focus ring, the keyboard table and
  the mark back out of `theme.css`, `tervin/app.css`, `keymap.ts`, `App.tsx`, `tauri.conf.json`
  and the components. `docs.citations` now scans `.css` and names `theme.css`; `docs.evidence`
  accepts a test named by a table key, which is how `tailwind-usage.test.ts` writes its rules.
- New: `ui/src/design/pagesheets.testkit.ts`.
- Two real overflows, present since phase 7 and found by the rewritten `columns.test.ts`, are
  fixed: `ThreadPanel`'s `KIND_COLUMN` 118 to 126 (`permission.requested` is 123.15px) and
  `AUDIT_ACTOR_COLUMN` 94 to 99 (`claude-code-acp` is 98.31px).

### Gates

Taken on the final tree of step 2, on a machine at a load average near 200 (other sessions'
suites):

- `pnpm exec vitest run --maxWorkers=4` under Node 22.23.5: 360 files, 4917 passed, 1 failed.
  The failure is `tests/e2e/app-launcher.test.ts` "execs the binary it was given even when its
  path contains a quote or a space", which failed before phase 8 as well and is not touched here.
- Under Node 26 the same suite fails 110 files at `localStorage.setItem` in `app.harness.tsx`:
  Node 26 defines its own `localStorage` global, which shadows jsdom's and is undefined without
  `--localstorage-file`. With `NODE_OPTIONS=--no-webstorage` it ran 4915 passed and 3 failed,
  and the app-launcher test passed. The three were `app.themeedit`, `app.renderer` and
  `panetree.dim`, each waiting with `waitFor`'s one-second default for the first fetch of the
  lazy Settings chunk. Each now waits up to 30 seconds, the bound `app.sendtext` and
  `settings.hotkey` already give the same wait, and the three pass alone and in the full run.
  Node 26 itself is not fixed here; CI runs Node 22.
- `pnpm typecheck`: clean. `pnpm lint`: clean. `pnpm exec vite build`: built.
- The NUL-byte sweep, run with `bash`: only `ui/src/lib/markdown.test.ts` (the known literal
  NUL) and `contrast.composited.test.ts` as unreadable, which is this commit's deletion.
- `node scripts/warden.mjs --dry-run` prints its plan. The Warden CLI is not built here, so
  the ingest was not run.
- `pnpm screens` against the baseline: Agents, Approval, ApprovalLight, Narrow, Palette,
  Review, Settings and Wide identical; Board (990 pixels), TerminalSplit (676), Main (106) and
  Nested (40) differ only inside the Running spinners, each opened and read, a spinner at a
  different point of its turn than any of the ten masked runs caught.
- Not run: `cargo test`, `cargo fmt --check` and `cargo clippy`, because no Rust file changed;
  `pnpm e2e`.

### The documents, read against the code

Every test a changed document names in backticks was searched for and exists, and every file
it names exists or is named as removed. Four sentences said more than the code does and were
corrected: CLAUDE.md, DESIGN.md and ARCHITECTURE.md each said `theme.css` is the only file in
`ui/src` that writes a colour, but `no_colour_is_written_outside_the_theme_file` reads only the
redrawn files, and `design/themes.ts` (the palettes, the two terminal surfaces, the search-match
colours) and `terminal/wellc.ts` (xterm's 256-colour table) hold colours it does not read; each
now says so. DESIGN.md named `--font-mono-size` as 14px beside a 13px terminal default without
saying `App.tsx` writes the store's value over it at run time; it says so now. CLAUDE.md's
status line said "identical to the pixel" and now names the spinner pixels it excludes. The
UNIVERSAL-INPUT.md sentence that the route control exposes `aria-pressed` is observed, by
`composer.route.dom.test.tsx`. Three stale source comments were corrected (`tervin/terminal.css`,
`tervin/Diagnostics.tsx`, `components/Mark.tsx`), and `tests/e2e/well.e2e.ts` reads `--path`
where it read the deleted `--tervin-well-path`.

### Not seen

The window was not opened and `pnpm e2e` was not run: the screens are the harness's Chromium
render, not WKWebView. `tests/e2e/appearance.e2e.ts` presses chrome buttons Settings stopped
drawing in phase 6 and is dead until rewritten for the two themes (T112). Nobody looked at the
Settings palette cards after their background changed.

## Merged with v3-p4-models on 2026-11-16

`origin/v3-p4-models` at `0c4f52c` was merged into this branch as a merge commit, `675bc84`
(parents `dc1ce7d` and `0c4f52c`), because `tervin-layouts` and `tervin-graphs` are built on this
branch. The merge base is `2abbbe6`, the redesign's first commit after the new mark.

### What arrived

Sixty-six commits: the merges of #173 to #186 and #192. What the window can show of them:

- **#192, issue #190: `writeToPane` refuses every control character**, not only a line break,
  because zsh's Ctrl-O runs a line without a Return. A refusal is the new sentence "The text
  holds a control character, which a shell reads as a key press and some of which run the line,
  so nothing was typed and nothing ran." Every caller says it through `paneWriteRefusal`, which
  also brought two sentences for a pane with no shell, `app.notice.dropNoShell` (a file drop)
  and `app.notice.storedCommandNoShell` (a command restored into a pane). The completion menu
  now hands its erase over as a count, which `writeToPane` writes as DEL.
- **037 US3: five pickers that ignored `writeToPane`'s answer now say why**: the palette's
  "type this into the pane", the completion menu, the directory jump, the file explorer's
  Insert path and a file drop on a pane. The first three stay open over a refusal instead of
  closing as if they had typed it.
- **050: the menu bar extra.** A macOS status item, drawn by the host, outside the window.
- **039, 027, 017, 033, 037's daemon and preview fixes, the classifier and the notebook walk**,
  and the plans for 001 to 047: backend and documents. No UI file in them draws anything.

Quick terminal (035) and pane attention (036), `5a8bd6d`, and program status (039), `c474b93`,
were already in this branch's history before the merge; phases 2 and 3 placed them. The merges
of #173 and #174 bring their pull-request commits, not new code for the window.

### How each conflict was resolved

Five files conflicted, each in its imports alone: `CommandHistory.tsx`, `CompletionMenu.tsx`,
`DirectoryJump.tsx`, `SavedCommands.tsx` and `surfaces/ledger/useLedger.ts`. Each keeps this
branch's `components/ui` imports and takes v3's `paneWriteRefusal` import; `CommandHistory`
drops `t`, which v3's change left with no reader. The bodies merged on their own, so every
picker takes v3's handling and keeps the redesign's markup.

One conflict git could not see. The menu bar extra sends `surface.debug`, and phase 2 renamed
that action `surface.diagnostics`. Left alone, the menu's Debug item reached nothing (`runAction`
answers the surface moves from `SURFACES`, which has no `debug`), and
`the_window_actions_are_the_keymaps_own_ids_and_nothing_else_is_sent` failed because
`keymap.ts` no longer defines the id. `menu_bar::WINDOW_ACTIONS` in `macos.rs` now offers
"Diagnostics…" on `surface.diagnostics`; the test's footer, `app.attention.dom.test.tsx`'s
`opens_the_surface_it_names` and spec 050's two sentences say the same. The claims did not
change. No command, event name or payload shape changed.

### Where each new visible feature lives in the redesigned shell

| Feature | Where it is now |
| --- | --- |
| A picker's refusal (control character, no shell, several lines) | One toast in `shell/ToastHost.tsx`, bottom centre, inside its live region |
| Palette, completion menu, directory jump staying open over a refusal | The palette's `CommandDialog` and the two pickers' `components/ui` dialogs, unchanged in look |
| Menu bar extra: Go to the Pane Waiting on You | ⌥⌘U's own action; the pane is the one the sidebar's waiting slot and the pane ring name |
| Menu bar extra: Search Everywhere…, Show Agents, Diagnostics…, Settings… | The universal search overlay; Agents in the sidebar; Diagnostics and Settings under More |
| Menu bar extra: Mark Program Notifications Read | Clears the pane ring and the tab strip's bell marker; a waiting Thread or a blocked program stays |

Nothing was redrawn. v3 added no markup, no class and no token in these commits, so nothing of
Glow, `base.css` or `--tervin-*` came back: `nothing_of_the_old_system_remains` passes, and the
only `design/glow` left in `ui/src` is a comment in `shell/nav-icons.ts` from phase 2.

### Invariants after the merge

- One list of surfaces: `SURFACES` unchanged, eight entries; the count tests
  (`docs.claudemd`, `docs.readme`, `app.keybindings`) pass.
- The picker rule: fifteen `writeToPane` callers, each answering a refusal through
  `paneWriteRefusal`, none comparing against `"notOneLine"` itself. `submitToPane` has its two
  consented callers, `terminal.sendText` in `App.tsx` and `lib/steprunner.ts` (through
  `TerminalPane`'s `submit`), beside `writeToPane`'s own call.
- The Terminal is static and outside `Suspense` in `App.tsx`; the codesplit tests pass.
- No Glow import and no old token: `nothing_of_the_old_system_remains`.

### Gates

On the merge commit, Node 22, Rust 1.97.1, a load average between 10 and 53 from other sessions:

- `pnpm install --frozen-lockfile`: up to date.
- `pnpm exec vitest run --maxWorkers=4`: 360 files, 4937 passed. The launcher quoting test that
  failed in phase 8 passes; both sides had the same fix for it.
- `pnpm typecheck`: clean. `pnpm exec eslint ui/src tests/e2e --max-warnings 4`: no problems.
- `cargo test --workspace --no-fail-fast`: 2726 passed, 0 failed, over 95 result lines. The first
  run, taken before the merge was committed, failed three `shell_completion` tests:
  `git_commit_dash_returns_the_flags_the_users_own_compsys_knows` and two beside it ask zsh to
  complete `git commit -` in this repository, and zsh's `_git` leaves out `--amend` and the
  message options while `MERGE_HEAD` exists. Neither side touched `shell-integration`. They
  passed once the merge was committed.
- `cargo +1.97.1 fmt --check`: clean.
- The NUL-byte sweep, with `bash`: only `ui/src/lib/markdown.test.ts`.
- `pnpm e2e:build`, then `pnpm e2e` with `TAURI_WEBDRIVER_PORT=4465` in the real window: 14 of
  14 spec files, 66 scenarios, every one of the twelve `dark/` and `light/` baselines at 0
  differing pixels. No `wdio` of another worktree was running and nothing listened on 4465
  before the run.

### The screens

`pnpm screens` on the merged tree, read against the committed `screens-now/` pixel for pixel
(threshold 0). Approval, ApprovalLight, Narrow, Palette, Review and Settings are identical.
Agents (2482 pixels), Board (2950), Main (2621), Nested (1449), TerminalSplit (3776) and Wide
(7367) differ only inside the Running spinners, each diff opened and read: Agents' two running
rows, Board's two cards, Main's header and its running card, Nested's header, the split's
header and two running cards, Wide's header and the pinned panel's three rows. No scenario
draws a refusal or the menu bar extra, so the screens were not expected to move and did not;
the PNGs were left as committed.

### Not seen in the real window

- The menu bar extra's items, "Diagnostics…" above all, were not clicked in a running Tervin.
  What holds them is `menu_bar_extra.rs` against the real keymap file and
  `app.attention.dom.test.tsx` against the real `App` in jsdom.
- No control-character refusal toast was looked at in the window; `pane-oneline.dom.test.tsx`
  holds each picker's refusal and the bytes that reach the pane.
- Codex app-server (027) and the ACP registry (033) were not run against a real agent here.

## Merged with specs 051, 053 and 011, then v3-p4-models, on 2026-11-17

Four merge commits, no rebase: `ee47bf1` (`origin/spec-051-pane-layouts`, #196, cut from this
branch's head, nothing conflicted), `0eba8fd` (`origin/spec-053-graphs`, #197), `617b5a4`
(`origin/spec-011-insights`, #198) and `23208c3` (`origin/v3-p4-models` at `5e0645e`: #199,
#202, #205, #207, #218, #219, #222, #225, 302 commits). `857b9cd` retakes `screens-now/Palette.png`,
which all three specs had changed. Each commit message lists its conflicts and how each was
resolved; what follows is what the window shows of them.

### The one list

Nine surfaces, all built and reachable: Terminal, Board, Agents and Review in the sidebar, and
History, Graph, Usage, Diagnostics and Settings under More. Graph (spec 010, from 053) and Usage
(spec 011) arrived together, so every test that enumerates the list, More or the palette's Go to
group now names both, and `UnbuiltSurface` stays deleted with its census. Seven actions have no
default chord: the five places under More and 051's New pane and Swap pane with next.

### Where each base change lives in the redesigned shell

| Change | Where it is now |
| --- | --- |
| Pickers say "No Return is sent with it; your shell's key bindings apply" | The footers of the shadcn pickers, the palette's empty state, ThreadPanel's route note |
| A refused write keeps the palette and universal search open | Unchanged markup; the notice is a toast |
| Model providers (spec 009) | Settings, Agent tools, a group beside Agents; Look again and Add a model endpoint under its Local row |
| Isolation defaults (spec 008) | Settings, Agent tools, a group after Model providers |
| Effort, models_absent, the docker read and the container detail in the launch dialog | `LaunchModal`, on the stock Dialog, Picker and ToggleGroup |
| A container launch's tier | The pane header's isolation word, through `isolationOf` |
| Host-hook registrations | ThreadPanel's hook rows |
| Model selection declared before a Thread starts | The default agent chip's title and the composer's picker slot |

Overview's "held, then denied" gate deadline word has no home: Overview was removed by name in
this spec's plan, and nothing else draws `deadline_kind`.

### Gates on `857b9cd`

- `cargo test --workspace --no-fail-fast`: 3,286 passed, 0 failed, 2 ignored, in 110 test
  binaries and doctest runs; load average 25 to 43 from other worktrees.
- `pnpm exec vitest run --maxWorkers=4`, first run: 5,397 passed and 1 failed of 5,398 in 383
  files, load average 25 to 85. The failure was `app.density.dom.test.tsx`, Agents at 900, "draws
  itself the same way under dark as under light": the lazy Agents chunk resolved between the two
  readings, so the second held the surface and the first did not. The file alone: 81 of 81. A
  second full run: 5,398 of 5,398 in 383 files.
- `pnpm lint`: clean. `pnpm typecheck`: clean. `vite build` refreshed `ui-dist/` first, so
  `app.codesplit.test.ts` read a manifest with Graph and Usage in it.
- `cargo fmt --check` differs only in `crates/tervin-core/src/ids.rs` and `work.rs`, as it did
  before the merge. The NUL-byte sweep names only `ui/src/lib/markdown.test.ts`.

### Not seen in the real window

- Settings' two new groups, the launch dialog's Effort row and an unmet tier's "Unavailable"
  were not opened in a running Tervin; jsdom holds them.
- `pnpm e2e` was not run, `program-status.e2e.ts` included.
- No container launch was made, so a pane header reading "Container" has not been seen.

## Spec 013's git views (2026-12-10)

The design draws no page for Overlap, Conflicts, Commit graph, Blame, Stashes or Rebase, so each is
composed from what it does draw. None was opened in a running Tervin; jsdom holds them. What to look
at first: whether the Overlap and Conflicts bands leave the change sets enough room, and whether the
Commit graph's lines meet from one row to the next.

## The factory loop (spec 001, `feat-factory`), 2026-12-10

Screens no design board draws, composed from the components already here. None was opened in a
running Tervin; jsdom holds them.

| Screen | Composed from |
| --- | --- |
| New task, from the Board's header | `Dialog`, `Input`, `Picker` (the launch dialog's own), the textarea classes `Triggers` uses |
| New task filled in from a Block, from the palette or a trigger notice (spec 012 T030) | the same sheet, with one more field in New task's own textarea classes and a muted note |
| A handoff that is due, on a Task's card (spec 012 T029) | the card's muted line, "Handoff ready: to Reviewer, because …", and a small outline button, **Launch handoff**; the launch dialog titled "Hand off this Task". Not seen in a real window |
| A spec-kit feature's row and its panel, in Specs | the Spec row and its facts line, the Spec panel's question and document blocks, read only |
| A feature's `tasks.md`, below its document in Specs: the count, where it and the Board differ, Import and Save | the Spec panel's label, note and `Button` |
| What a card waits on | one muted line under the card's facts |
| A card's checks: what each said, the one it stopped at, Send back and Run checks again | a bordered block of the card's muted text, `Button` |
| Send back, from a card stopped at a check | `Dialog`, the textarea classes New task uses, `Button` |
| Settings, Advanced, Checks | Settings' `Group`, `TextField` and `SettingsButton` |

## Spec 043 US3, the pull request group (2026-12-10)

Review's verdict bar gained a Pull request group: its read line, checks, review threads, Send, Draft,
Create and Merge. The design draws no verdict bar, so it is composed from the bar's own Button, text
and `pre` styles, inside `VerdictBar.tsx`. Not seen in the real window; jsdom holds it
(`pullrequest.dom.test.tsx`).

## Spec 014's embedder and transcripts (2026-12-17)

Composed, not drawn by the pack, in Diagnostics' Project search card under the Reindex action:
the transcripts switch ("Read <project>'s agent Threads into this search") with its sentence; the
embedder line (`{model} at {host}, answered {time}` only after an answer, otherwise the chosen
model and address with the capability's sentence); three inputs and the actions "Use on this
machine", "Use as a remote embedder…" and "Stop using it"; and the consent sheet on 048's Dialog,
listing the folders sent and the host, with Cancel and "Send these folders". A search's ranking
("By words and meaning, fused." or "By words: <reason>") sits above its results. Not seen in the
real window (T041).

## The composer's interrupt (T052, 2026-12-18)

Read before the change: a pane whose `threadId` names a Thread draws the pane header's agent
name and state, and the Terminal surface's one composer (`surfaces/terminal/Composer.tsx`)
addresses the selected Thread; Escape in it did nothing of Tervin's. Now `agent.interrupt`
(Escape, `composer` context, handled by the composer itself like `composer.send`) interrupts the
selected Thread's turn in the native mode, where the runtime declares `interrupt` supported or
partial. The hint "Esc to interrupt" (a `Kbd`) is drawn at rest and expanded on the same
evidence; in the vim and emacs modes it names ⌘. (`agent.stop`) and Escape stays the editor's.
A terminal pane is unchanged: Escape reaches the program. jsdom holds it
(`composer.interrupt.dom.test.tsx`); not seen in the real window.

## The Review count (T076, 2026-12-18)

The sidebar's number beside Review is now the count of change sets, named "N change sets to
review": the project when `git_status` lists anything, plus each agent's copy a Thread holds
that git did not report clean (`isChangeSetCopy`, the test Review's own list reads with). It is
asked again whenever the project's status refreshes, never on a timer. `thread_worktrees` already
runs one `git status` per copy, so no `git_diff` is read for the count. Where Review then finds
a copy's diff empty, the count can be one higher than the list until the next refresh. Not seen
in the real window.

## The pinned Agents panel, finished (T066, 2026-12-18)

⌘B pins and unpins the Agents panel, as plan.md's key table says; pinning brings the Terminal
on screen. The context inspector opens from its palette row ("Show the context inspector"), and
the band's inspector control no longer names a chord. The panel is drawn only while the well
keeps 80 columns beside it: the inspector's arithmetic with the panel's 340 and the pane's 32 in
place of 362, so at the default font and the full sidebar it needs a 1271px window. Below that
the pin is kept and a ⌘B that pins says why nothing appeared. The pin is stored as
`agentsPanelPinned` (`"true"`/`"false"`) and read back at launch. The panel is now 340 wide
(`w-85`), the brief's figure. Tests that drove the inspector with ⌘B (`inspector.dom`,
`app.layout.dom`, `app.inspectorrefusal.dom`, `readouts.dom`) now drive the palette's path,
`toggleInspector`; what they assert is unchanged. Not seen in the real window.

## The tests line everywhere (T075, 2026-12-18)

Review, an Agents finished row and a Board card with an agent draw one line from one read: the
newest of the Thread's last 50 Blocks that carries a `TestSummary` ("Tests: N passed, M failed",
a check or a cross, and the command it came from). Agents reads once per finished agent; Board
once per card with a Thread, with every read of the board. Where something failed, "Show failed
test" opens History on its commands with the command searched for and the Block selected, the
hand-off consumed on arrival as Connections' host is. The detail is in the inspector when it is
open; otherwise the row is selected in the list. Not seen in the real window.

## Spec 002's route line, `routing.toml` rows and Route row (2026-12-18)

Composed, not drawn by the pack (002 T031 as decided): the launch dialog's route sentence and its
warnings, one muted mono block under the runtime line in the coordinator sentence's style; each
`.tervin/routing.toml` rule in the `.tervin/` listing as a row of its id, its runtime in the code
style, each keyword and category whole in its own bordered literal span ("when the Task says", "or for the category"), and the trigger rows' "off in the file" tag; and the
Thread panel's Route line under the placement line, the rule, runtime and profile as text with
three `xs` Buttons (Good, Wrong agent, Failed) once the Thread takes no more input. Not seen in the
real window (002 T034); jsdom holds them.

## Spec 032's open questions and decisions (2026-12-18)

Composed, not drawn by the pack (032's owner decision 3, whose recommendation it follows; the owner has not confirmed the Decided section):

| Screen | Composed from |
| --- | --- |
| A decided question in Specs: a "decided on <slug>" section, each row the question over "Decided here at <date>: <answer>" (2026-12-22; the owner has not confirmed it) | the Spec panel's question row and its muted text |
| A Board card's "N open questions on <slug>" line and its Clarifying word | one muted line under the card's facts; the design's amber is refused by the tailwind usage tests, so the line is muted |
| An Orbit run's pending question answered in place on the Agents card | the card's question block, `Input` and `Button` |

None was opened in a running
Tervin; jsdom holds them (`specs.files.dom.test.tsx`, `board.dom.test.tsx`,
`agents.dom.test.tsx`).

## Spec 022's circuit-breaker session (2026-12-22)

Composed, not drawn by the pack (022 T028 as decided): Review's Circuit breaker section between the
Verdict and Overlap, in the git sections' own band, its rows text with whose word each is in muted text,
and Acknowledge, Interrupt and End as `sm` outline Buttons, End asking in place; one line in the Verdict
under the Role line; the phase as the first clause of a running Agent's activity line; and the
`circuit-breaker (cb)` row under Discovered runtimes in Settings. Not seen in the real window (022
T033); jsdom holds them.

**Spec 017, composed (T026):** 048's pack draws no checkpoint. The `cp_` chip on a finished command's
card (a bordered mono button before Copy output) and History's Checkpoints panel under a selected Run
(a card like Replay's, one row per command: chip, `after <command>`, time, and the facts on a line
below) are composed. Not seen in the real window (017 T029); jsdom holds them.

## Spec 013's merge queue and Launchpad (2026-12-22)

Composed, not drawn by the pack (013 T039 and 001 T042, as decided):

| Screen | Composed from |
| --- | --- |
| Merge queue, a section of Review under Conflicts: position, Task, state, the reason, each check's result, Merge next | the Overlap and Conflicts sections, and `StateGlyph` with two new states, Queued and Merging |
| Launchpad, a view of Review: open issues with Make a Task, open pull requests | the Stashes view's header and card rows |
| "Gate was observed, not approved" on a verdict | a muted line among the verdict's facts; the brief's amber is refused by the tailwind usage tests |

None was opened in a running Tervin; jsdom holds them (`review.queue.dom.test.tsx`,
`launchpad.dom.test.tsx`).

## Spec 049, the store's body (2026-12-22)

`pnpm screens Main TerminalSplit`, read beside each design PNG. Before this the harness showed
neither: the first-run page covered every screen and no fixture answered `block_output_page`, so a
card said its stored output could not be read. Both are fixed in `ui/src/screens.tsx`.

- **Matches:** the two finished cards, their headers, order, spacing and state words, in a pane and in a
  split; `npm test` folded, with the line that says how many lines are hidden.
- **Differs, as decided:** the fold shows ten lines where the design draws four, so it says "Show 35 more
  lines" and not 41; the running command is form A in the grid (Q6), so no nested card and no time.
- **Not seen:** the real window.

## The terminal's own files (T102, 2026-12-22)

All twelve `pnpm screens` scenarios, before and after, compared row by row.

- **A defect seen and fixed:** a running card's frame ran past the pane's right edge in Main, and past its
  own header in TerminalSplit and Wide. It was a column count times xterm's cell width rounded to a
  whole pixel, so the error grew with the columns. It is the grid's own width now.
- **Classes that were never emitted:** six components, most of them in Settings, were not in Tailwind's list, so
  a class only they used drew nothing (the two-column check form, a proposal's scroll limit, the issue
  sheet's width). Settings is 40px shorter for it.
- **Ligatures:** "Ligatures in the interface" reached only the old `.mono`. It reaches `font-mono` and the
  cards now, so `--short` on a card is two hyphens while it is off, as the design draws it.
- **Sizes:** key caps, a tab's mark and the pane's strips went from 10.5 and 11.5px to 12px.
- Board and Review did not change by a pixel. What else moved is a spinner.
- The close question and the lost-supervisor strip, which no scenario shows, were rendered once by
  hand-set state. The key hint bar clipped its own Hide there, and no longer does.

Not seen: the real window, and the paste, open-path, scrollback, alternate-screen and clipboard
furniture anywhere.

## The real window, on a locked screen (2026-12-22)

The e2e build (`pnpm e2e:build`) in its own window, driven over WebDriver with the Mac locked, on a scratch
profile with real shells and stand-in agents. Each line below is a screenshot somebody read. What repeats is in
`tests/e2e/window-walks.e2e.ts`. Not possible this way: VoiceOver, native surfaces, and the keyboard's real focus.

### T116, the pack beside the app, dark and light

- **Main, TerminalSplit.** Cards, headers, order and states match. Differs: exit words are muted, the fold is ten
  lines, there are no "earlier steps" (Option A), the agent is named by its runtime id, the composer is always
  drawn, the focused pane has a blue ring. A card with no output drew two lines at its foot; fixed.
- **Narrow, Wide.** The rail and the pinned panel match. The rail's icons were beside its mark; fixed.
- **Approval, ApprovalLight.** The sheet's words, risk and buttons match, as a modal and not the design's card in
  the pane: a launched Thread has no pane to draw it in.
- **Palette, Settings, Agents, Board, Review.** Match, after fixes: Settings scrolled sideways, an empty Board
  column took no drop, a gated Thread's timeline had no height, Review called a conflicted file accepted.
- **No design of their own:** Specs, History (Commands, Runs, Decisions, Prompts), Graph, Usage and Diagnostics
  read well in both. History's Decisions needs a sideways scroll at 1280 to reach its Gate column.
- **The terminal's own markup** after its move to Tailwind: finished, running and restored cards, the block
  header, find and vi mode were read in both themes. The find bar covered the pane header; fixed. The approval
  card in a pane was not seen.
- **Renderers:** the same picture in both. The DOM one joined `--` and `</` with ligatures off; fixed.

### T104, the overlays

- **Dark and light:** paste history, command history, saved commands, Connections, the keys reference, search
  everywhere, describe a command, the profile switcher, New Thread, Workflows, Notebooks, Explorer, the Threads
  column, the graph dock, the key hint bar, the inspector, the repository beside Review, the project directory,
  the tab menu, the pane menu. Seen in light on 2026-12-23, in the e2e build's own window with WebDriver input: the
  workflow run and its consent list, completion, hint mode, the multi-line paste, the launch dialog, a second
  window. The paste went to the prompt as a bracketed paste, so the "Paste N lines?" question was not drawn.
- **Not opened:** the quick terminal, Sleepy Mode, Open a different project, the native paste question.

### What was seen wrong and left

In `docs/superpowers/TODO.md`, under "What the real window showed".

## Spec 018: Assumed, and a Grill's questions (#849)

The pack draws neither, so both are composed from this spec's components, as 018 T034 rules: the label, the `Badge`, the
outline `Button` and the muted note that Specs already uses, with the rest of the answer in a closed `details`. Seen in
jsdom only. No picture of it was taken in the real window, in either theme.

## Spec 003: Muse's model row, the command's stages and the question card (#98)

The pack draws none of them, so they are composed from this spec's components (003 T039). Seen in jsdom only: Muse is
not registered, so the real window has none to show.
