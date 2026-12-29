# Feature Specification: Pane layouts at parity with the terminals people come from, and layouts that follow the work

**Feature Branch**: `051-pane-layouts`
**Created**: 2026-11-15 (written against `57ee73c` on `spec-051-pane-layouts`, made from `redesign-shadcn`)
**Status**: Built, 2026-11-16, except T008 (built 2026-12-22), T043 (`tervin ctl split`, built 2026-12-27 as `split-pane`, #924) and what tasks.md lists as not observed. Owner decisions Q1 and Q4 are answered; Q7 was answered on 2026-12-27 and Q6 on 2026-12-28; Q2, Q3, Q5 and Q8 are not, and their defaults stand. The Context below is the tree at `57ee73c`, before this spec.
**Input**: Owner, 2026-11-15: "On the terminal we need to create parity and improve on what is out there for the most popular terminal apps in terms of splitting the screen and adding new terminal and terminal layouts."

Companion documents: [research.md](research.md) holds what each competitor does, with a primary source for every cell; [plan.md](plan.md), [tasks.md](tasks.md) and [review-gate.md](review-gate.md).

## Context

Every sentence in this section is true of the tree at `57ee73c`. "Built" means a person can reach it today; "code only" means a function exists with no caller a person can reach; "drawn" means the design pack draws it.

**The model.** A tab owns a pane tree (`ui/src/lib/store.ts:478-503`); a split is a direction (`row` is side by side, `column` is stacked), two or more children and fractions summing to 1 (`ui/src/lib/panes.ts:24-33`). `normalise` keeps no single-child split and flattens same-direction nesting (`panes.ts:353-380`). A pane can never be dragged below 8% (`MIN_FRACTION`, `panes.ts:36`). A reshape marks every pane in the tab so the teardown keeps the shell (`markReshape`, `store.ts:1433`; `ui/src/lib/panemove.ts`), and `app.panemove.dom.test.tsx` holds that split, close, swap, zoom and detach keep the same terminal, scrollback and backend pane id.

**Built today.**

| Capability | Where | Chord |
|---|---|---|
| Split right, split down, of the focused pane only, always 50/50 | `splitPane`, `panes.ts:87-101`; `splitFocusedPane`, `store.ts:5684-5716`; `runAction`, `App.tsx:3426-3433` | ⌘D, ⇧⌘D |
| New pane (also splits right; the same tree change as ⌘D) | `addPane`, `store.ts:5468-5504`; `App.tsx:3406-3409` | ⌘T |
| New tab with one pane | `addTab`, `store.ts:5593-5610`; `App.tsx:3410-3425` | ⇧⌘N |
| The `+` on the strip: a tab, or a pane by preference | `addNew`, `App.tsx:1993-2011`; `appearance.newButtonAction`, `store.ts:1046` | none |
| Split from the pane header (right only) and close from it (in a split only) | `PaneHeader.tsx:176-203`; `PANE_CHROME`, `TerminalSurface.tsx:58-65`; `TerminalPane.tsx:6285-6286` | none |
| Close pane, asking when something runs or cannot be seen | `requestClosePane`, `App.tsx:3306`; `App.tsx:3440-3449` | ⌘W |
| Close tab, asking the same | `requestCloseTab`, `App.tsx:3260-3291` | ⇧⌘W |
| Focus next and previous pane, depth-first order, wrapping | `nextPane`, `prevPane`, `panes.ts:180-195`; `focusAdjacentPane`, `store.ts:5736-5747` | ⌘], ⌘[ |
| Focus the pane that wants you (spec 036) | `nextPaneWantingYou`; `App.tsx:3534-3545` | ⌥⌘U |
| Resize by dragging a divider (absolute position, clamped) | `Divider`, `PaneTree.tsx:302-385`; `setDividerPosition`, `panes.ts:234-261`; `tests/e2e/resize.e2e.ts:123-214` | pointer |
| Resize from the keyboard, 2% a press, only with the divider itself focused | `PaneTree.tsx:370-382` | arrows on the divider |
| Zoom the focused pane; the others stay mounted and running | `toggleZoom`, `store.ts:5869-5879`; `PaneTree.tsx:16-24, 104-131` | ⇧⌘↵ |
| Swap the focused pane with the next in focus order | `swapPanes`, `panes.ts:166-177`; `swapFocusedPane`, `store.ts:5749-5765` | ⇧⌘] |
| Duplicate the pane (same program, args, env, profile) as a split right | `duplicateOf`, `App.tsx:3227-3245`; `App.tsx:3552-3561` | ⇧⌘T |
| Detach a pane into a new tab beside its own | `detachPane`, `store.ts:5767-5842` | ⌥⌘T |
| Reorder tabs by pointer drag and by chord | `TabStrip`, `App.tsx:1875`; `lib/reorder.ts`; `moveTab`, `store.ts:5648-5662` | ⌥⌘←, ⌥⌘→ |
| Go to tab N (parameterised, no default chord) | `tab.goto`, `keymap.ts:687-701`; `App.tsx:3480-3498` | user-bound |
| Tab strip on any of four sides | `appearance.tabBarPosition`, `store.ts:1025`; `TerminalSurface.tsx:192-210` | none |
| Rename a tab (double-click, menu) and a pane (header double-click, menu, palette) | `TabStrip` `beginRename`; `PaneHead`, `TerminalPane.tsx:6103-6260` | none |
| Pane header: directory, branch, program status, agent and its state, "Waiting for approval", broadcast and key-prefix badges, a 2px line on the focused pane of a split | `PaneHeader.tsx`; `PaneHead`, `TerminalPane.tsx:6037-6292` | none |
| A waiting pane is ringed (dashed) and named "waiting on you"; its tab is marked | `PaneTree.tsx:163, 211-220`; spec 036 | none |
| Dim the panes without focus (off by default) | `PaneTree.tsx:264-281`; `appearance.inactivePaneDim` | none |
| Broadcast input to every pane of the tab: membership fixed when switched on, only shrinks, holds on a password prompt, each member badged with the reachable count | `Broadcast`, `describeBroadcast`, `store.ts:605-725`; `toggleBroadcast`, `store.ts:5844-5867`; `terminal-broadcast.dom.test.tsx` | ⌥⌘B |
| Restore on relaunch: tabs, tree, ratios, each pane's directory, program, args, env, profile and name, the focused pane and tab, and 2,000 lines of history; live processes too when a daemon held them | `buildSnapshot`, `planRestore`, `session.ts`; `restoreSession`, `store.ts:5386-5446`; `tests/e2e/persistence.e2e.ts:199-671` | none |
| Launch configurations: a named arrangement saved on this machine, opened beside the open tabs, a stored command typed at the prompt and never submitted | `layouts.ts`; `saveLayout`, `openLayout`, `store.ts:7039-7140`; `ConnectionsPanel.tsx:753-830`; palette "Arrangement" rows, `CommandPalette.tsx:1091-1101` | none |
| tmux control mode: a tmux window becomes a tab and its panes a split, by reading order and not tmux's exact geometry | `attachTmuxAsTabs`, `store.ts:7896-7921` | none |
| A quick terminal on a global chord (spec 035), built and never run in the real application | `crates/tervin-app/src/quick.rs` (`HEIGHT_FRACTION = 0.4`, `:30`) | user-set |
| `tervin ctl open-tab [dir]` opens a tab, nothing else | `ctl.rs:1017`; `App.tsx:762-768` | n/a |

**Code only.** `evenSizes` (`panes.ts:295-302`), `parentOf` (`panes.ts:305-315`, its comment says "for directional focus movement") and `dividerPosition` outside `resizeSplit` have no caller a person can reach.

**Not built, and what the tree says instead.**

- **A new pane does not open where you are.** Every route builds its pane with `makePane()` and no directory (`App.tsx:3188-3201`, `:3408`, `:3424`, `:3428`, `:3432`, `:2005`, `:2010`; the palette's `freshPane`, `CommandPalette.tsx:615-627`), so it opens in the default profile's directory or the project root, which follows the focused pane's *repository* (`followFocusChanges`, `store.ts:8122-8133`; `docs/ARCHITECTURE.md`, "The project root follows the focused pane"). Split a pane sitting in `~/code/shop-api/src/checkout` and the new shell is in `~/code/shop-api`. `makePane`'s own comment says "splitting a pane in `~/src` means there", and no caller passes it.
- **No directional focus, no resize chord, no equalise.** Focus moves only in depth-first order; resizing from the keyboard needs the divider to hold focus, and nothing on a pane moves focus there.
- **No tab next or previous chord.** ⇧⌘[ and ⇧⌘], which switch tabs in iTerm2, Ghostty, kitty, WezTerm and Warp on macOS (research.md, "Tab chords, checked separately"), are unbound and Swap pane respectively here. ⌘T makes a pane, where iTerm2's, Ghostty's and Warp's ⌘T makes a tab (`specs/048-redesign-shadcn/gaps.md`, Palette item 2, records the same disagreement with the design).
- **A zoom is silent.** Nothing on the pane, its header or its tab says one pane fills the tab and others are hidden. `setActivePane` and `focusAdjacentPane` leave `zoomedPaneId` alone (`store.ts:5574-5591`, `:5736-5747`), so ⌘] while zoomed sets the keyboard's pane to one that is `display: none` (`PaneTree.tsx:128`). Found by reading; not yet observed on screen. A zoom is not restored after a relaunch (`store.ts:5432`).
- **No rearranging.** No preset (side by side, stacked, grid, main and stack), no rotate, no swap by direction, no moving a pane by dragging it, no moving a pane into another existing tab. The pane's context menu offers no split, zoom, move or close (`ContextMenu`, `TerminalPane.tsx:6906-7040`).
- **Layouts are per machine, not per project.** A launch configuration has no project; the list is every one ever saved. A committed `.tervin/layouts/*.json` is discovered, counted and fingerprinted (`block-engine/src/workspace_dir.rs:404-420, 803-824`) and then refused: "Listed here, and not adopted" (`ui/src/lib/strings.ts:329-330`; `WorkspaceDirectory.tsx:381-382`). Nothing can read one's panes: Rust reads the header only, by design (`docs/ARCHITECTURE.md`, ".tervin/ is somebody else's text").
- **A Task launched from the board has no place in the terminal.** Its Thread runs in the agent runtime, not in a pane; the Task carries `worktree`, `branch`, `thread_id` and `title` (`ui/src/lib/api.ts:4731-4743`), and nothing opens a shell there.
- **One window.** No new window, no moving a pane to one. `docs/ARCHITECTURE.md`, "What the daemon still does not do", says a second window is not built and nothing decides who would own a pane if there were one.

**Drawn.** `specs/048-redesign-shadcn/design/screens/TerminalSplit.png` draws two panes side by side, each header with its directory, branch, agent state, a split button and, on the right pane, a close button; the tab reads `shop-api, shop-web`. All of it is built. The design draws a 1px divider where the build draws 5px with a 15px hit area (`gaps.md`, shared item 10). The design pack draws nothing about zoom, presets, drag, layouts or directional movement.

## Parity, in short

Rows are capabilities, columns are products. **Y** is documented by the product, **P** is partial or needs configuration, **N** is absent from the product's documentation, **?** could not be confirmed from a primary source. Every cell is cited in [research.md](research.md). Tervin's column is **B** built (file:line above), **C** code only, **D** drawn only, **A** absent.

| Capability | iTerm2 | Ghostty | WezTerm | kitty | Warp | Win Term | tmux | Zellij | cmux | Tervin |
|---|---|---|---|---|---|---|---|---|---|---|
| Split any pane, any side | Y | Y | Y | Y | Y | Y | Y | P | Y | P: right and down only, `panes.ts:87` |
| Split at a chosen size | P | N | Y | Y | N | Y | Y | P | ? | A |
| A split opens in the focused pane's directory by default | P | Y | Y | P | P | P | P | Y | Y | A: project root, `App.tsx:3188` |
| Focus by direction | Y | Y | Y | P | Y | Y | Y | Y | Y | A |
| Focus next and previous | Y | Y | P | Y | Y | P | Y | Y | P | B ⌘] ⌘[, `store.ts:5736` |
| Next and previous tab by chord | Y | Y | Y | Y | Y | ? | ? | ? | ? | A |
| Resize from the keyboard | Y | Y | Y | Y | Y | Y | Y | Y | Y | P: divider focused only, `PaneTree.tsx:370` |
| Resize by dragging | Y | Y | Y | Y | ? | N | Y | Y | Y | B, `PaneTree.tsx:302` |
| Even out | Y | Y | N | P | N | N | Y | ? | Y | C: `evenSizes`, no caller |
| Zoom one pane | Y | Y | Y | P | Y | P | Y | Y | Y | B ⇧⌘↵, `store.ts:5869` |
| A zoom is marked on screen | Y | ? | ? | ? | ? | ? | ? | ? | ? | A |
| Swap or move by keyboard | Y | N | Y | Y | N | Y | Y | Y | Y | P: swap with next, `store.ts:5749` |
| Rotate | ? | N | Y | Y | N | P | Y | ? | ? | A |
| A pane to its own tab | Y | Y | Y | Y | Y | Y | Y | Y | ? | B ⌥⌘T, `store.ts:5767` |
| A pane into another open tab | Y | ? | Y | Y | Y | Y | Y | Y | P | A |
| Drag a pane to rearrange | Y | Y | ? | Y | Y | N | P | ? | Y | A |
| Layout presets | N | N | N | Y | N | N | Y | Y | P | A |
| The arrangement comes back after a relaunch | Y | Y | P | Y | Y | Y | P | Y | Y | B, `session.ts`, `store.ts:5386` |
| Running processes come back after quitting the app | P | ? | Y | P | ? | N | Y | P | P | P: with the opt-in daemon, `persistence.e2e.ts:615-671` |
| Named arrangements opened on purpose | Y | N | P | Y | Y | P | P | Y | ? | B: launch configurations, `layouts.ts` |
| A saved command waits for the person before it runs | ? | n/a | N | P | ? | ? | P | Y | P | B: typed, never submitted, `TerminalPane.tsx:5194` |
| Broadcast input | Y | N | N | Y | Y | Y | Y | Y | ? | B: the tab, fixed membership, `store.ts:5844` |
| A title or header on every pane | Y | P | N | P | Y | N | P | Y | Y | B: directory, branch, agent, `PaneHeader.tsx` |
| A pane that needs you is marked | Y | Y | P | Y | Y | N | P | Y | Y | B: ring, tab mark, ⌥⌘U (spec 036) |
| An agent's state on its pane | Y | N | N | N | Y | N | N | Y | Y | B: header agent and "Waiting for approval", OSC 7501 |
| Quick terminal | Y | Y | N | Y | Y | Y | N | N | ? | B, never run in the real app (spec 035) |
| A program can open a split | Y | Y | Y | Y | P | Y | Y | Y | Y | A: `ctl open-tab` only, `ctl.rs:1017` |
| More than one window | Y | Y | Y | Y | Y | Y | n/a | n/a | Y | A: one window and the quick terminal |

**Where Tervin is behind**, ranked by how often a person would feel it: a split that does not open where they are (every split); no directional focus or resize chord (every session with three or more panes); no tab next or previous chord, and ⌘T making a pane where iTerm2, Ghostty and Warp make a tab (every tab switch, and every hand arriving from one of them); no way to move a pane into another tab or by dragging; no presets; no even-out; a silent zoom; no split at a size; no program-driven split; one window.

**Where Tervin is ahead or level**: a header on every pane that says the directory, the branch and what the agent in it is doing; a pane that needs you is ringed, its tab marked, and one chord goes there; broadcast that says how many panes it reaches, never takes in a pane opened afterwards and holds on a password prompt; restore that says per pane whether the process came back; and a saved command that is typed and never submitted, which only Zellij among the others matches by default.

## What Tervin should do differently, not only the same

Grounded in what Tervin is: a terminal people run coding agents in, with Blocks, Threads, Tasks launched into worktrees and an approval gate. Each is recommended, rejected or left to the owner, with why.

1. **Recommended: a zoom is never silent, and it names a waiting agent it hides.** iTerm2 draws a dotted outline on the tab of a maximized pane; for the other eight, the sources read do not say whether a zoom is marked at all (research.md). In Tervin the cost of a silent zoom is specific: an agent waiting for approval in a hidden pane. The zoomed pane's header says "Zoomed · 2 hidden", and "· 1 waiting" when a hidden pane wants you; moving focus to a hidden pane ends the zoom rather than typing into a pane nobody can see (US4).
2. **Recommended: broadcast leaves out a pane whose program is an agent's interface, and says so.** A broadcast `y` and Return answers an agent's own in-terminal permission prompt in every member that is showing one. Tervin's gate is its hook and is unaffected, but the agent's own prompt is not Tervin's to answer by accident. Panes with a bound Thread or a program on the alternate screen are left out when broadcast is switched on, named in the notice, and can be added from the palette (US9; Q5). tmux's `synchronize-panes` is the precedent for a subset: each pane opts in. Windows Terminal, Zellij and Warp broadcast to a whole tab or window.
3. **Recommended: arranging is a tree operation over the panes you already have, never a respawn.** tmux's and kitty's presets work over live panes, Zellij's swap layouts follow the pane count, and cmux tidies panes into a grid on ⌃⌘T; iTerm2, Ghostty, WezTerm, Warp and Windows Terminal have none. Tervin keeps the shells, the scrollback and the Blocks through every preset, and holds that with the same claims `app.panemove.dom.test.tsx` already makes (US5).
4. **Recommended: a layout belongs to a project, and a committed one carries only what cannot run.** A launch configuration remembers the project it was saved in and is listed first there (US7). A committed `.tervin/layouts/*.json` opens behind the directory's existing digest consent with every pane's directory and typed command shown first, and **may not name a program, arguments, an environment or a profile**: constitution principle III forbids content arriving with `git clone` from changing an executable path or injecting environment. Directories are written relative to the repository, and a pane is started in one only where the last check before the shell starts (the window asking the host again when Open is pressed) found it inside the repository; anywhere else it is started at the repository root, and the review says which. Typed commands are typed, never submitted (US10). This is not an owner decision: the constitution decides it. The others point the same way and stop short: Zellij holds each resurrected command behind "Press ENTER to run…", tmux-resurrect reruns only a short allow-list and calls `:all:` "dangerous!", cmux runs an imported session file's commands never and a resume command only when trusted, and kitty will not restart a non-shell program after a logout because it "could have been run for their effects, like rm". None of the sources read describes a layout file that arrives with a cloned repository and is offered on its own.
5. **Recommended: a Task has a tab.** "Open a terminal in this Task's worktree" from its board card and its Agents row: a tab named after the Task, one shell in the worktree. The shell is not bound to the Thread, because a bound pane's Blocks are counted as the agent's (`builder.set_thread`), and these are the person's (US8). Warp's Tab Configs and iTerm2's "Coding Agent + Diff" Workgroup are templates a person fills in; this one is read from the Task record, so the directory and the branch are the ones the launch actually cut.
6. **Recommended: every arrangement is reachable from the keyboard and every pointer gesture has a palette row.** In Ghostty and Warp a pane moves only by dragging; neither lists a keyboard swap or move. Here a drop zone has a keyboard twin (move by direction, move to tab), as the product rule "every essential action has a chord" requires (`keymap.ts:131-137`).
7. **Answered by the owner on 2026-12-28, yes and files first (#1029); what follows is the case as it stood (Q6): non-terminal leaves in the pane tree.** cmux puts a scriptable browser beside its terminals, and iTerm2's Workgroups put chat, diff and review peers in one pane; a Thread timeline or a Review diff as a leaf would let a Task's layout be literally agent, shell and diff side by side. It changes what a leaf is (`PaneNode` holds a terminal's pane id, `panes.ts:25`) and every reader of the tree. Default: not in this spec; the Task tab (5) sits beside the existing Agents panel and Review surface.
8. **Answered by the owner on 2026-12-27, and built as `split-pane` (#924); what follows is the case as it stood (Q7): `tervin ctl split`.** cmux, tmux, WezTerm, kitty, Zellij, Windows Terminal and iTerm2 let a program open a split; cmux's `new-split --command "npm run dev"` and its tmux shim for Claude Code teammates are the agent case. Tervin's control socket is opt-in and opens tabs only. Default: not built; `[REVIEW]` if chosen.
9. **Rejected for this spec: split at a ratio, and a second window.** A split at 30% is one argument on a builder and nobody asked for it; a second window is blocked on pane ownership, which `docs/ARCHITECTURE.md` names as unresolved.

## User Scenarios & Testing

### User Story 1 - A new pane opens where you are working (Priority: P1) MVP

**Why this priority**: it is felt on every split, by everyone, and the tree already knows the directory: OSC 7 keeps `Pane.cwd` current (`pane://cwd`, `TerminalPane.tsx:4729`).

**Independent Test**: `ui/src/app.panecwd.dom.test.tsx` with the whole app mounted and a real xterm, the PTY boundary stubbed as `app.panemove.dom.test.tsx` stubs it; a real-window scenario in `tests/e2e/layouts.e2e.ts` with a real shell.

**Acceptance Scenarios**:

1. **Given** the focused pane reported `/tmp/a/b` by OSC 7, **When** ⌘D, ⇧⌘D, the header's split button or the palette's Split rows are used, **Then** the new shell is spawned in `/tmp/a/b`, and `pwd` in it prints `/tmp/a/b`.
2. **Given** the same, **When** a new tab is opened by its chord or the `+`, **Then** its shell is in `/tmp/a/b` too (Q2 may change this for tabs).
3. **Given** the focused pane is remote (`Pane.remote`, which an SSH launch sets), **Then** the new pane opens in the project root, because the remote path does not exist here, and its header shows the directory it actually got.
4. **Given** the focused pane's directory has been deleted, **Then** the new pane opens in the project root and a notice says which directory was gone.
5. **Given** a default terminal profile that names a directory, **Then** the profile's directory wins, as it does today; the person chose it.

### User Story 2 - Move, resize and even out by direction from the keyboard (Priority: P1)

**Independent Test**: `ui/src/lib/panes.test.ts` for the geometry (pure); `ui/src/app.panekeys.dom.test.tsx` with the app mounted for the chords; the real window in `tests/e2e/layouts.e2e.ts`.

**Acceptance Scenarios**:

1. **Given** `a | (b / c)` with `b` focused, **When** focus left, **Then** `a`; **when** focus down, **then** `c`; **when** focus right, **then** nothing moves and the chord is consumed (a terminal does not want ⌥⌘→).
2. **Given** a pane with neighbours on both sides at different heights, **When** focus moves toward them, **Then** it lands on the neighbour that overlaps the focused pane's centre line, else the one with the most overlap, else the top-left one.
3. **Given** the focused pane, **When** resize right is pressed, **Then** the nearest enclosing split along that axis moves its divider 2% toward the right, clamped as a drag is; **given** no split along that axis, **then** nothing changes and the chord is consumed.
4. **When** even out is pressed, **Then** every split in the tab has equal shares.
5. **Given** a zoomed tab, **When** focus moves by direction or by ⌘], **Then** the zoom ends first (US4 AS3).

### User Story 3 - Tabs answer the chords the macOS terminals share (Priority: P1)

**Independent Test**: `ui/src/app.keybindings.dom.test.tsx` (existing, every chord pressed in its context); `ui/src/lib/keymap.test.ts` for no two defaults colliding.

**Acceptance Scenarios** (the chords are Q1's default):

1. **Given** three tabs and the second active, **When** next tab, **Then** the third; **when** next tab again, **then** the first (wraps).
2. **Given** ⌘T, **Then** a tab opens; split is ⌘D as before.
3. **Given** a person who had rebound any of the moved actions, **Then** their chord is kept (`mergeBindings` overrides by id), and Settings' Keyboard section lists the new defaults.
4. **Given** `README.md` and `docs/DESIGN.md`' chord tables, **Then** they name the new defaults in the same commit (`docs.chords.test.ts`).

### User Story 4 - A zoom says so, and never hides where the keyboard is (Priority: P1)

**Independent Test**: `ui/src/app.zoom.dom.test.tsx`, the whole app mounted with a real xterm per pane; `ui/src/lib/session.test.ts` for the saved zoom.

**Acceptance Scenarios**:

1. **Given** a tab of three panes with one zoomed, **Then** its header carries a worded badge "Zoomed · 2 hidden" and the tab's title is followed by "· zoomed".
2. **Given** a hidden pane whose agent waits for approval, **Then** the badge reads "Zoomed · 2 hidden · 1 waiting" in the attention colour's text token, and ⌥⌘U ends the zoom and focuses it.
3. **Given** a zoom, **When** focus moves to any other pane by any route (chord, click on the tab marker, ⌥⌘U, a notification click), **Then** the zoom ends and the pane focused is on screen.
4. **Given** a zoomed tab and a relaunch with restore on, **Then** the same pane is zoomed (Q8 may drop this).
5. **Given** a screen reader on the zoomed pane, **Then** its name includes "zoomed, 2 other panes hidden".

### User Story 5 - Rearrange the panes you have without losing any (Priority: P2)

**Independent Test**: `ui/src/lib/panes.test.ts` (arrange and move are pure); `ui/src/app.arrange.dom.test.tsx` with the claims `app.panemove.dom.test.tsx` makes; the real window with a real shell.

**Acceptance Scenarios**:

1. **Given** four panes in any tree, **When** "Arrange: grid" is chosen, **Then** they are two rows of two in focus order, every share equal, and each pane keeps its terminal object, its scrollback and its backend pane id (no `pty_close`, no `pty_spawn`).
2. **Given** "side by side", "stacked", "grid", "main and stack" (the focused pane takes the left half, the rest stack on the right), **Then** each produces that shape for 2 to 9 panes, and for one pane does nothing and says nothing is there to arrange.
3. **Given** focus on `b` in `a | b | c`, **When** move left, **Then** `b | a | c`; the shells are the shells that were there.
4. **Given** the pane's context menu, **Then** it offers Split right, Split down, Zoom, Move to a new tab, Move to tab N for each other tab, and Close pane, each through `runAction` and each labelled with its chord.
5. **Given** a broadcast in force, **When** the tab is arranged, **Then** membership is unchanged (arranging moves no pane out of the tab).

### User Story 6 - Move a pane with the pointer (Priority: P2)

**Independent Test**: `ui/src/app.panedrag.dom.test.tsx` (pointer events, as `lib/reorder.ts` is tested); the real window, `tests/e2e/layouts.e2e.ts`, with WebDriver's pointer actions.

**Acceptance Scenarios**:

1. **Given** a press on an empty part of a pane header held past the existing 4px threshold (`REORDER_THRESHOLD_PX`, `lib/reorder.ts:56`), **Then** a drag starts; a press on the header's buttons, its name or its directory does not.
2. **Given** a drag over another pane, **Then** one of five zones is drawn: a quarter-depth band on each edge (the pane will split that side) or the centre (the two panes swap). The zone is a 2px `--primary` outline over the target, with no glow and no ghost.
3. **Given** a drop on a tab in the strip, **Then** the pane joins that tab as a split right of its focused pane, and the tab becomes active.
4. **Given** Escape, a drop on the pane's own place, or a release outside every zone, **Then** nothing changes.
5. **Given** any drop, **Then** the moved pane and every other pane keep their shells and scrollback, as US5 AS1.

### User Story 7 - Layouts belong to a project (Priority: P2)

**Independent Test**: `ui/src/lib/layouts.test.ts` (pure); `ui/src/components/connections.layouts.dom.test.tsx` and `palette.layouts.dom.test.tsx` (existing, extended).

**Acceptance Scenarios**:

1. **Given** "Save this tab as a layout" from the palette or Connections, **Then** the configuration stores the tab's tree, its panes and the project root it was saved under, in the existing `workspaces` table, with no schema change.
2. **Given** layouts saved under two projects, **Then** the palette and Connections list the current project's first, under its name, and the others after, labelled with theirs.
3. **Given** a layout whose panes sat inside the project, **When** it is opened from a different clone of the same repository, **Then** each pane opens at the same path relative to the current project root, and a path outside the old root opens unchanged.
4. **Given** a layout opened into the current tab rather than beside it (Q4), **Then** the tab's panes are replaced only after the person confirms, listing the shells that would end and anything running in them, with `requestCloseTab`'s sentence.
5. **Given** a stored command, **Then** it is typed at the prompt and never submitted, as today.

### User Story 8 - A Task has a tab (Priority: P2)

**Independent Test**: `ui/src/surfaces/board/board.dom.test.tsx` and `ui/src/surfaces/agents/agents.dom.test.tsx` (existing, extended); the real window with a real worktree.

**Acceptance Scenarios**:

1. **Given** a Task with a worktree, **When** "Open a terminal in its worktree" is pressed on its card or its Agents row, **Then** a tab opens named after the Task (pinned), with one shell whose directory is the worktree and whose header shows the worktree's branch.
2. **Given** that shell runs `npm test`, **Then** the Block is the person's: no `thread_id`, not counted against the Thread.
3. **Given** a Task with no worktree yet, or one whose worktree was removed, **Then** the control is absent or says why, and nothing opens in the project root pretending to be the worktree.
4. **Given** the tab already open, **When** the control is pressed again, **Then** that tab is brought forward rather than a second opened.
5. **Given** focus on that shell, **Then** the project root does not move into the worktree (`project_root_for` already refuses a directory Tervin cut for a Thread).

### User Story 9 - Broadcast leaves agents out unless you add them (Priority: P2)

**Independent Test**: `ui/src/components/terminal-broadcast.dom.test.tsx` (existing, extended).

**Acceptance Scenarios**:

1. **Given** a tab with three shells and one pane bound to a running Thread, **When** broadcast is switched on, **Then** the three shells are members, the agent pane is not, and the notice says "1 pane running an agent was left out".
2. **Given** a pane on the alternate screen when broadcast starts, **Then** it is left out and named the same way.
3. **Given** the palette row "Add this pane to the broadcast" on a left-out pane, **Then** it joins, and its badge carries the count like the others.
4. **Given** broadcast switched on from the palette rather than the chord, **Then** the same panes are left out (review round 1, run B).
5. **Given** a tab where leaving panes out leaves fewer than two, **Then** broadcast is not switched on, and the notice names the panes left out and why.
6. **Given** a pane already a member, or a pane in another tab, **When** it is added, **Then** membership does not change.

### User Story 10 - A committed layout opens with consent and runs nothing (Priority: P3) `[REVIEW]`

**Independent Test**: `crates/tervin-app/tests/` for the host route; `ui/src/lib/layouts.test.ts` for the reading; `WorkspaceDirectory` DOM test.

**Acceptance Scenarios**:

1. **Given** `.tervin/layouts/api.json` and no consent for the directory, **When** it is opened, **Then** the host refuses with `workspace_not_enabled`, as `workflow_plan` does, and the panel asks for consent.
2. **Given** consent, **Then** a review screen lists every pane: its directory relative to the repository and its typed command, rendered as text, before anything opens.
3. **Given** a pane naming `program`, `args`, `env`, `profileId`, `remote` or `backendId`, with any value, **Then** those fields are dropped, the review screen names which and why, and the pane opens as a login shell.
4. **Given** a directory that is absolute or climbs past the root with `..`, or a relative one that the last check before the shell starts finds missing, not a directory, or leading out of the repository through a link, **Then** that pane is started at the repository root instead and the review screen says so, naming where a link led; the root is a path, and like a resolved directory it is not checked again after that. (Decided after review round 1: a lexical check alone let a link inside the repository start a shell outside it. Qualified after round 3.)
5. **Given** a `git pull` that rewrites the file after consent, **Then** consent reads `stale` and the open is refused until it is given again.
6. **Given** a typed command holding a control character (a line break, a tab, ESC, Ctrl-O, DEL, or a C1 code), a bidirectional formatting character (U+202A to U+202E, U+2066 to U+2069, U+200E, U+200F, U+061C), a line or paragraph separator (U+2028, U+2029) or a lone surrogate, **Then** the review screen shows it refused, with the character and why, and the pane opens with nothing typed. **Given** any text the review shows from the file or the host (a name, a title, an id, a directory, a command, a refusal sentence), **Then** every control, format, separator, non-ASCII space, lone surrogate, unassigned or default-ignorable code point in it is drawn as a visible `U+XXXX` escape, the text is isolated from the review's own words, and a command that will be typed is still typed exactly as written. **Given** a command holding anything outside printable ASCII, **Then** it is marked as such and its code points can be listed in typed order. (Bidirectional characters added after review round 2; separators, surrogates, the escape set and the code-point list after round 3.)
7. **Given** the review open, **When** consent is withdrawn, the file changes, a directory's answer changes or the project changes before Open's own check, and then Open is pressed, **Then** nothing opens and the review is redrawn from what is there now. **When** the project changes while Open is checking, **Then** nothing opens, the review says the project changed, and it is read again for the project the window is in. A committed layout's panes open in the directories the review showed whatever the window's project is when they open. (Project binding added after review round 3.)
8. **Given** a directory the review showed as resolved, **Then** the review says it was resolved and contained at the last check before the shell starts, which is the window asking the host again when Open is pressed, and promises nothing about a change after that check. **Given** a directory the review showed falling back to the root, with the host's answer unchanged at that check, **Then** that pane is started at the root as the review said. (Decided after review round 2; the check named after round 3.)

### User Story 11 - A program can open a split through the control socket (Priority: P3), built 2026-12-27 (#924)

Built 2026-12-27 as `split-pane` (#924), only beside the caller's own pane. The design was: `tervin ctl split --right|--down [dir]` with `open-tab`'s containment for the directory, its audit rows, and nothing typed.

### Edge Cases

- A split while zoomed ends the zoom first, as today (`store.ts:5708-5709`).
- Directional focus with a zero-area pane (a sibling hidden by zoom) never chooses it; the zoom ends first.
- An arrangement or a move during a sliced release (spec 049) must not lose rows: a resize mid-release restarts the read (`specs/049-dom-command-cards/review-gate.md`, finding 2), and the arrange tests run one release across the reshape.
- A drag that ends over the window's own drag region (`data-tauri-drag-region` on the strip) is a drop on the strip, not a window move: the pointer is captured from the header press.
- A pane moved into another tab leaves the old tab's broadcast (`survivingBroadcast`, `store.ts:717`) and does not join the new tab's.
- Restoring a layout whose tree names a pane twice keeps one (`planRestore` already does within a tab, `session.ts:437-443`). Across tabs it does not today: both runs of review round 1 found one pane given to two tabs, and T041 makes the first tab's the only one.
- The quick terminal's pane has no tab and no chrome (`TerminalPane.tsx:6282-6286`): none of the new actions apply there, and each declines with a sentence rather than in silence.
- A remote pane split or duplicated: split opens local in the project root (US1 AS3); duplicate still reopens the same program, as today.
- Paper chrome and the light theme: badges and zones read tokens (`--primary`, `--terminal-border`, `--attention-text`), never a branch on the theme.

## Requirements

### Functional Requirements

- **FR-001**: Every route that opens a terminal beside or instead of the focused one (split, new pane, new tab, the header's split, the palette's rows, the `+`) takes the focused local pane's directory unless a profile names one; a remote focused pane gives the project root.
- **FR-002**: Directional neighbours are computed from the tree's fractions as unit rectangles by one pure function; the DOM is not measured. One function answers focus, move and resize.
- **FR-003**: New actions, each with an id in `DEFAULT_BINDINGS`, an `ACTION_STATUS` row and a `runAction` case: `pane.focus.left|right|up|down`, `pane.resize.left|right|up|down`, `pane.equalize`, `pane.move.left|right|up|down`, `tab.next`, `tab.prev`. Arrange presets are palette rows, not chords.
- **FR-004**: Default chords are Q1's answer, and no two defaults in one scope collide.
- **FR-005**: A zoom is said on the zoomed pane's header and its tab, in words, with the hidden count and the count of hidden panes that want the person; any focus change to a hidden pane ends the zoom first.
- **FR-006**: `arrange(root, preset, focusedPaneId)` and `movePane(root, paneId, targetPaneId, edge)` are pure functions in `panes.ts` that keep every pane id and call `normalise`; the store marks the tab (`markReshape`) before applying either.
- **FR-007**: Pane drag uses pointer events and `lib/reorder.ts`' threshold and capture, never HTML5 drag (`dragDropEnabled` is true; `docs/ARCHITECTURE.md`, "The window takes the operating system's drag handler").
- **FR-008**: A launch configuration carries an optional `projectRoot`; `SESSION_VERSION` does not move, for the reason `name` and `backendId` were added without one (`session.ts:92-96`). Persistence stays in the `workspaces` table through `workspace_save`; no schema change and no new command for US7.
- **FR-009**: A committed layout is read by a new host route matched against discovery's listing, gated on the directory's digest consent, and returning the bytes that digest was taken over; its directories are answered by a second host route against the repository root on disk. Its panes keep tree, name, a directory the host found inside the repository at its last check before the shell starts (else the root, said) and a typed command without control, bidirectional formatting or line and paragraph separator characters or a lone surrogate, and lose `program`, `args`, `env`, `profileId`, `remote` and `backendId` by one pure function, which names each drop. The file is refused whole past 16 levels, 128 tree nodes or 32 pane definitions, or for one pane id defined twice. Every text the review shows from the file or the host is drawn by one rule, with invisible and formatting code points as visible escapes, isolated from the review's own words. Open opens only the snapshot the review drew, with no project root for the window to rebase it by, after reading both routes again, and opens nothing if the window's project changed while it was reading. `[REVIEW]`
- **FR-010**: Nothing in this feature submits to a pane. Stored and committed commands are typed and wait for Return (`writeToPane`); `steprunner.ts` stays the only appender of a carriage return; and no stored or committed command carrying a control character is typed, because a line editor reads one as a command (refused at the review screen by T041, and at `writeToPane` by GitHub issue #190, outside this spec).
- **FR-011**: Broadcast membership excludes, at switch-on, panes bound to a Thread and panes on the alternate screen, from the chord and the palette alike, names them, does not switch on with fewer than two members left, and admits one only by an explicit row, once, from the broadcast's own tab.
- **FR-012**: The Task tab opens a login shell in `Task.worktree` with no `threadId`, under a pinned tab title, and is found again by its Task id while it is open.
- **FR-013**: No change to the PTY, the daemon protocol, the OSC scanner, Block capture, the shell-integration hooks, any SQLite schema, the rules engine or the ledger.
- **FR-014**: Per-frame state stays out of React: a drag's position and zone are written to the overlay imperatively from the pointer handler, as `Divider` does, and only the drop changes the store.

### Key Entities

- **PaneRect**: a pane id and its rectangle in the unit square of its tab, derived from the tree.
- **ArrangePreset**: `side-by-side`, `stacked`, `grid`, `main-and-stack`.
- **DropEdge**: `left`, `right`, `top`, `bottom`, `centre`.
- **LaunchConfiguration** (existing): gains `projectRoot?: string`.
- **CommittedLayout**: a `LaunchConfiguration` read from `.tervin/layouts/`, after the fields it may not carry are removed, with the list of what was removed.

## Success Criteria

- **SC-001**: In the real window with a real zsh, `cd` into a nested directory, ⌘D, `pwd` in the new pane: the nested directory, on every route FR-001 names.
- **SC-002**: Across every arrange preset, every move and every drop in the tests, no `pty_close` and no `pty_spawn` is called, and every pane's serialised history is byte-equal before and after (`no_arrangement_ends_or_restarts_a_shell`).
- **SC-003**: Every new action is pressed in its context by `app.keybindings.dom.test.tsx` and its status matches `ACTION_STATUS`.
- **SC-004**: No state of a tab hides a pane without a worded mark on screen saying how many are hidden and whether any waits.
- **SC-005**: A committed layout file naming `program`, `env` or an absolute directory opens nothing that file named to run (`a_committed_layout_cannot_choose_what_runs`).
- **SC-006**: The parity matrix's Tervin column moves from A or C to B for every row this spec builds, each cell citing its test.

## Decisions for the owner

Each has a default the tasks build if no answer comes (T046 to T053).

- **Q1** The chord table. Default, the convention research.md finds: focus by direction ⌥⌘arrows (iTerm2, Ghostty, Warp, cmux); resize ⌃⌘arrows (iTerm2, Ghostty, Warp); even out ⌃⌘= (Ghostty); tab next and previous ⇧⌘] and ⇧⌘[ (iTerm2, Ghostty, kitty, WezTerm, Warp); ⌘T new tab (iTerm2, Ghostty, Warp); move a pane by direction ⇧⌥⌘arrows (cmux moves a surface on the same chord). That moves four chords people may have learned here: Move tab earlier and later go from ⌥⌘←/→ to ⇧⌃⌘←/→, Swap pane with next loses ⇧⌘] (Move pane by direction replaces it, on ⇧⌥⌘arrows and in the palette), New pane loses ⌘T (it is the same tree change as ⌘D), and New tab moves from ⇧⌘N to ⌘T. A stored override is kept either way.
- **Q2** A new tab's directory: the focused pane's (Ghostty's default) or the project root (today). Default: the focused pane's, the same rule as a split.
- **Q3** The zoom badge's words and whether the tab says "· zoomed". Default as written in US4.
- **Q4** Opening a layout: beside the open tabs (today) or replacing the current tab. Default: beside, with "Replace this tab" as a second row that asks first.
- **Q5** Broadcast leaving agent and full-screen panes out. Default: left out, named, and addable.
- **Q6** Non-terminal leaves (a Thread timeline, a diff) in the pane tree. Answered 2026-12-28: yes, files first (#1029), then conversations (`specs/thread-pane-1029`), then a browser page (`specs/page-pane-1029`).
- **Q7** `tervin ctl split`. Answered 2026-12-27: yes, beside the caller's own pane only (#924).
- **Q8** Restoring a zoom after a relaunch. Default: restored; a zoom is part of an arrangement.
