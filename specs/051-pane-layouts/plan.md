# Implementation Plan: Pane layouts at parity, and layouts that follow the work

**Branch**: `051-pane-layouts` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/051-pane-layouts/spec.md`, checked against the tree at `57ee73c` (`spec-051-pane-layouts`, made from `redesign-shadcn`). Competitors: [research.md](research.md).

## Summary

Almost all of this is the window's own tree and keymap. The pane tree in `ui/src/lib/panes.ts` gains four pure functions: the unit rectangle of every pane, the neighbour in a direction, an arrangement preset, and a move of one pane beside or onto another. The store applies them with the marking it already does before every reshape, so no shell, scrollback or Block is lost. New actions are rows in `DEFAULT_BINDINGS` with `runAction` cases. A new pane takes the focused pane's directory, which the store already holds. A zoom gets a worded badge and ends whenever focus moves to a pane it hides. Pane drag is the tab strip's pointer gesture pointed at panes. Layouts gain a project and stay in the `workspaces` table they are already in. A Task gets a tab from data the window already has.

Two pieces touch protected areas, both in [review-gate.md](review-gate.md): two host routes that open a committed `.tervin/layouts/*.json` behind the directory's digest consent, one returning the text discovery hashed and one saying where its directories lead (the IPC command surface and the `.tervin/` boundary), and, only if the owner says yes to Q7, `tervin ctl split` (the control socket). Broadcast's membership rule is not on `CLAUDE.md`'s protected list, but it decides what is sent to a pane, so it goes to the same review. No SQLite schema change, no shell-hook change, nothing in the rules engine or the ledger. Round 1 of that review ran twice and is answered in review-gate.md; the US9 and US10 notes below are the design it produced, which round 2 reads.

## Technical Context

**Language/Version**: TypeScript (React 19, `@xterm/xterm` 6.0.0) for all but US10 and US11; Rust 1.82 MSRV, verified on 1.97.1, for one command (US10) and one `ctl` verb (US11, blocked).

**Primary Dependencies**: none new. Pointer drag reuses `ui/src/lib/reorder.ts` (threshold, capture, item boxes). The interface uses `ui/src/components/ui` (Button, Dialog, Kbd) and `ui/src/design/tervin` (PaneHeader, Board, Agents, RowMenu), with the design pack's tokens (`--primary`, `--terminal-border`, `--terminal-muted`, `--attention`, `--attention-text`). Nothing from the deleted Glow system.

**Not used, and why**: shadcn's `Resizable` (`react-resizable-panels`) is a list of panels per group, and spec 048 already decided `PaneTree.tsx` keeps its own splits for the tree invariant (`specs/048-redesign-shadcn/plan.md`, "Panes are a tree"). HTML5 drag and drop does not reach the page while `dragDropEnabled` is true (`docs/ARCHITECTURE.md`, "The window takes the operating system's drag handler"). Measuring panes in the DOM for directional focus would make the answer depend on layout jsdom does not perform and on a zoomed pane's hidden siblings measuring zero; the tree's fractions give the same rectangles without either.

**Storage**: the `workspaces` table (`crates/block-engine/src/store.rs:428-433`), through the existing `workspace_save`, `workspace_load`, `workspace_list` and `workspace_delete` (`crates/tervin-app/src/commands.rs:7708-7744`). A launch configuration's JSON gains an optional `projectRoot`; a saved session's `SavedTab` gains an optional `zoomedPaneId`. Neither moves `SESSION_VERSION`, for the reason `name` and `backendId` did not (`ui/src/lib/session.ts:92-96, 156-161`). Why not the settings table: a layout is a `SessionSnapshot`, `session.ts` is its one parser, and the table that holds the saved session already holds every launch configuration under `layout:` ids (`ui/src/lib/layouts.ts:52-63`). Why not a new table: it would be a schema change for a field.

**Testing**: pure tree functions in `ui/src/lib/panes.test.ts`. Window behaviour with the whole app mounted and a real xterm in jsdom, the PTY boundary stubbed exactly as `ui/src/app.panemove.dom.test.tsx` stubs it and says so in its header; the claims are about the terminal object, its serialised history and the backend pane id, not about the tree. Real window over WebDriver in a new `tests/e2e/layouts.e2e.ts`, with a real zsh, real directories and real `pwd` and `echo $$`, using `tests/e2e/pane.ts`' helpers. The host route in `crates/tervin-app/tests/` against a real temporary repository with a real `.tervin/layouts/` file, as `workspace_dir.rs`' tests build theirs.

**Constraints**: `CLAUDE.md`'s load-bearing invariants. Panes are a tree, and every new operation is a tree function that calls `normalise`. Scrollback lives in each xterm: no operation remounts a terminal without `markReshape`. Unhandled keys reach the terminal: a new chord that cannot act returns `held` and says why, or `unhandled` where the program should have it. Overlays take the keyboard: a drag is not an overlay, but Escape during one is answered by the drag and does not reach the pane. Terminal bytes never become JSON: nothing here carries terminal bytes.

**Scale/Scope**: about eight UI modules touched, two design components extended, one host command, one test file per story, three documents (`README.md` and `docs/DESIGN.md` chord tables, `docs/ARCHITECTURE.md`).

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | A zoom says what it hides; a split into a remote pane's path says where it actually opened; a committed layout's dropped fields are named; nothing claims a process came back that did not |
| II Real-thing testing | Pass | A real xterm for every pane claim, a real zsh for every directory claim, a real temporary repository for the host route; the stubbed PTY boundary is named in each file's header as `app.panemove.dom.test.tsx` names it |
| III Consent | Pass with required review | Nothing submits to a pane, and no stored or committed command carrying a control character is typed (FR-010). A committed layout reaches a prompt only after the directory's digest consent and a screen listing every line, opens only what that screen drew, and cannot choose a program, an environment or a directory outside the repository (FR-009) |
| IV Gate integrity | Pass | No change to the rules engine, approvals or audit; broadcast already says nothing gates it, and that sentence stays |
| VII One list | Pass | One neighbour function for focus, move and resize; arrange presets are one table read by the palette and the context menu; the new actions are rows in `DEFAULT_BINDINGS`, which Settings, the reference sheet and the palette already read |
| VIII Smallest change | Pass | `evenSizes`, `swapPanes`, `detachPane`, `resizeSplit`, `markReshape`, `reorder.ts`, `workspace_save` and `writeToPane` are reused; the only host code is the US10 route |

## Spec claims checked against the tree

Verified by reading at `57ee73c`:

- `PaneNode`, `MIN_FRACTION = 0.08`, `splitPane`, `closePane`, `detachPane`, `swapPanes`, `nextPane`, `prevPane`, `setDividerPosition`, `resizeSplit`, `evenSizes`, `parentOf`, `normalise`, `deserialise` in `ui/src/lib/panes.ts:22-414`. `evenSizes` and `parentOf` have no caller outside the module and its test.
- `Tab.zoomedPaneId` (`store.ts:497`); `toggleZoom` sets it to the focused pane or null (`:5869-5879`); `setActivePane` (`:5574-5591`) and `focusAdjacentPane` (`:5736-5747`) do not read it; `PaneTree` hides the other branches with `display: none` (`PaneTree.tsx:104-131`); nothing else in `ui/src` outside tests reads `zoomedPaneId` except `TerminalSurface.tsx:119`.
- `makePane(cwd?)` (`App.tsx:3188-3201`) is called without a directory by `pane.new`, `tab.new`, `pane.split.right`, `pane.split.down` (`:3406-3433`) and the `+` (`:2005`, `:2010`); with one only by `ctl open-tab` (`:767`). The palette builds its own `freshPane` with the same rule (`CommandPalette.tsx:615-627`). The header's split calls `runAction("pane.split.right")` (`TerminalSurface.tsx:58-62`).
- `Pane.cwd` is kept current from OSC 7 by the pane's `pane://cwd` listener (`TerminalPane.tsx:4729`); `followFocusChanges` resolves the project root to the enclosing repository (`store.ts:8122-8133`; `docs/ARCHITECTURE.md`, "The project root follows the focused pane").
- `pty_spawn` uses `request.cwd` or the project root and does not contain it (`commands.rs:339-352`).
- `DEFAULT_BINDINGS` pane and tab rows (`keymap.ts:140-170`); `input.broadcast` on ⌥⌘B (`:343-348`); `tab.goto` parameterised (`:687-701`); `ACTION_STATUS` (`:450-`). No `tab.next`, `tab.prev`, directional focus, resize or equalise id exists.
- `toggleBroadcast` takes every pane of the active tab (`store.ts:5844-5867`); the alternate screen is tracked in `altScreenPanes`, module state in `TerminalPane.tsx`, read by `useAltScreen` (`:2492-2501`).
- `PaneChrome { split, close, readouts }` (`components/panechrome.ts:11-17`) is how `TerminalPane` reaches workspace actions without importing `App.tsx`, which imports it.
- The pane context menu has Copy, Paste, Select all, Open with default application, Send selection to agent, Search in this pane, Rename pane and Clear terminal (`TerminalPane.tsx:6906-7040`).
- `fromWorkspace`, `parseLayout`, `toTabs`, `LAYOUT_PREFIX` (`layouts.ts`); `saveLayout`, `forgetLayout`, `openLayout` (`store.ts:7039-7140`); a stored command is typed through `writeToPane`, which refuses a line break (`TerminalPane.tsx:5194-5205`).
- `.tervin/layouts/*.json` is `Member::Layout`, parsed for `id`, `name`, `version`, `savedAt` and a pane count only (`workspace_dir.rs:404-420, 803-824, 1000-1013`); its consent is the directory digest; the UI says it is "Listed here, and not adopted" (`strings.ts:329-330`).
- `Task { title, branch, worktree, thread_id, ... }` (`api.ts:4731-4743`).
- `lib/reorder.ts` exports `REORDER_THRESHOLD_PX = 4` (`:56`) and finds the item under the pointer from the container's item boxes.

### Where the request or earlier documents are wrong or stale

1. **`makePane`'s comment** says "splitting a pane in `~/src` means there". No caller does it. US1 makes the comment true.
2. **`specs/048-redesign-shadcn/gaps.md`, Palette item 2** says "⌘T is New pane and ⇧⌘N does the same thing". ⇧⌘N makes a tab (`App.tsx:3410-3425`); the sentence describes a defect fixed before it was written down. It is corrected when Q1 lands.
3. **`parentOf`'s comment** says it exists "for directional focus movement". Directional movement needs geometry across the whole tree, not a parent; US2 uses `paneRects` and `parentOf` is deleted if nothing else calls it.
4. **`keymap.ts:684-686`** says "the only keyboard route along the strip is ⌥⌘arrow one step at a time". ⌥⌘arrow moves a tab and does not select one; there is no keyboard route along the strip but the palette's tab rows. US3 closes it.

## Design notes

**Geometry (`panes.ts`).** `paneRects(root)` walks the tree with a unit rectangle, dividing it by each split's fractions along its direction (`row` divides x, `column` divides y). `neighbour(rects, from, dir)` keeps the panes whose rectangle lies wholly beyond `from`'s edge in `dir` (within `EPSILON`) and overlaps it on the other axis, then takes the smallest gap, then the one crossing `from`'s centre line on the other axis, then the most overlap, then the top-left. One function answers focus, move and the drop zone's keyboard twin.

**Resize by direction.** The nearest ancestor split along the axis (`row` for left and right, `column` for up and down). The divider moves the way the arrow points: on the focused child's far side when it has one, otherwise its near side. `resizeSplit` does the clamping it already does. `RESIZE_STEP = 0.02` moves out of `PaneTree.tsx:371` into `panes.ts` so the divider and the chord share it.

**Arrange (`panes.ts`).** `arrange(root, preset, focused)` reads `listPanes(root)` and builds:

| Preset | Shape |
|---|---|
| `side-by-side` | one `row` split, equal shares |
| `stacked` | one `column` split, equal shares |
| `grid` | `cols = ceil(sqrt(n))`, `rows = ceil(n / cols)`; a `column` split of `row` splits, filled in focus order, the last row holding the remainder at equal shares |
| `main-and-stack` | a `row` split of the focused pane and a `column` split of the rest, 0.5 and 0.5 |

For one pane every preset returns the tree unchanged. Leaves are rebuilt with fresh node ids, so React remounts them; the store calls `markReshape` first and the shells survive, which is what `app.panemove.dom.test.tsx` already proves for split, swap and zoom.

**Move (`panes.ts`).** `movePane(root, paneId, targetId, edge)`: `centre` is `swapPanes`; any other edge takes the leaf out with `detachPane` and replaces the target leaf with a split in the edge's direction, the moved leaf first for `left` and `top`. A move onto itself returns the tree unchanged. Across tabs, the store's `movePaneToTab(paneId, tabId, edge)` detaches from one tree and inserts beside the other tab's focused pane; a source tab left empty is removed without deleting the moved pane's record (`closeTab` deletes records and is not reused for this).

**Moving by direction** is a swap with `neighbour(...)`: the tree keeps its shape and two panes trade places, which is tmux's `swap-pane` and the least surprising thing a key can do to a layout.

**Zoom.** One rule in `setActivePane`: if the tab is zoomed on another pane, `zoomedPaneId` becomes null in the same `set`. `focusAdjacentPane` and the new directional focus call `setActivePane` rather than writing `activePaneId`, so ⌥⌘U, a click, a tab marker and a notification click all pass through the rule. The badge is computed in `PaneHead` from the tab's tree, `zoomedPaneId` and `paneWantsYou` for each hidden pane, and drawn by `PaneHeader` beside the broadcast badge in the same pill. `SavedTab.zoomedPaneId` is written only when set and remapped by `planRestore`.

**Directory (US1).** `makePane(cwd?)` gains the rule once: an explicit argument, else the default profile's directory, else the focused pane's `cwd` when it is local and not `.`, else the project root. The palette's `freshPane` calls the same function (exported from where `defaultPaneFields` lives) rather than restating it. A directory that has gone is not checked before the spawn; `pty_spawn` fails into the existing spawn-error path, and the retry uses the project root with a notice. Whether `pty_spawn`'s failure for a missing directory reaches the window as a sentence is checked by T007 before anything relies on it.

**What T007 observed (2026-11-15), which overturns the sentence above.** `pty_spawn` does not fail for a directory that has gone. `Terminals::spawn`, the call `pty_spawn` makes, returns `Ok`, and the child starts in `$HOME` (`crates/tervin-app/tests/spawn_into_a_gone_directory.rs`, `a_spawn_into_a_directory_that_has_gone_succeeds_and_starts_the_shell_in_home`, a real PTY and `/bin/sh -c 'pwd -P'`). The cause is below `PtyConfig`: `portable_pty::CommandBuilder::as_command` (0.9.0) drops a `cwd` that is not a directory and uses `$HOME`, with no error and nothing said, for a login shell and a managed command alike, and in the daemon too, which spawns through the same builder. So there is no spawn-error path for T008 to use, and until OSC 7 corrects it the window's `Pane.cwd`, and the `BlockBuilder` `pty_spawn` builds with the requested directory, name a directory the shell is not in. This was already true before spec 051 for a profile's directory and a restored pane's.

T008 as written cannot be built without changing the host, either `pty_spawn` refusing a missing directory or `SpawnResponse` saying which directory the shell got, and that is the IPC command surface `CLAUDE.md` puts behind a plan and an adversarial review. A check from the window before the spawn, through a read the host already offers, would avoid the host change but races the deletion and is not the design this plan chose. T008 is stopped until that is decided.

**Pane drag.** The press starts in `PaneHeader` on an element that is not a button, input or the name, through a new `PaneChrome.beginDrag(paneId, event)`; the gesture is `reorder.ts`' threshold and capture. Panes under the pointer are found from `[data-pane]` boxes in the tab's container; tabs from `[data-tab]` boxes, as the strip already finds them. The zone is one absolutely positioned element in the panes container, moved by writing its style from the pointer handler (FR-014). `DROP_EDGE = 0.25`: a quarter-deep band per edge leaves the centre half the pane's area, so a swap is the easy drop and a split the deliberate one.

**Broadcast (US9), amended after review round 1.** The first version put the exclusions in `runAction`, which the palette row does not go through: it calls `s.toggleBroadcast()` itself (`CommandPalette.tsx:824-833`), so a pane left out by the chord would have joined from the palette (run B, (c)1). So the exclusions are decided in the one place both call:

- `toggleBroadcast()` keeps its signature and leaves out every pane of the tab that is bound to a Thread (`pane.threadId`) or on the alternate screen. The alternate-screen set and its listeners move out of `TerminalPane.tsx` (`:2468-2483`) into `ui/src/lib/altscreen.ts`, with `isOnAltScreen(paneId)` beside them; `useAltScreen` stays in `TerminalPane.tsx` and reads them. The store imports a library module and no component, and neither entry point has an argument it could leave out.
- **Fewer than two panes left in:** broadcast is not switched on. The notice names each pane left out and why, and says broadcast needs at least two panes it does not leave out. That is a promise about eligible members only: whether a member can be reached (its shell exited, its session not yet started, its supervisor lost) is a separate fact, disclosed on each member's mark by `describeBroadcast` and skipped at delivery by `broadcastTargets`, so a broadcast of two eligible members can still reach nobody from a given pane (review round 2, (c)2). A broadcast of one member is ordinary typing with a mark over it (`survivingBroadcast` ends one at that point already), and of none is a mark over nothing. The cost, which Q5 (T050) is where the owner decides it: a tab of one shell and one agent cannot broadcast to both, and the "Add this pane" row is not offered there, because there is no broadcast in force to add to (round 2, question g).
- **The focused pane left out while two others are in:** switched on, and the notice adds that what is typed in this pane reaches only it, because `broadcastTargets` fans out only from a member (`TerminalPane.tsx:1833-1836`).
- The notice that it is on stays the fixed `BROADCAST_NOTICE`, so `clearNotice` takes it back by text. The left-out sentence is a second notice whose exact text is kept with the broadcast (`Broadcast.leftOut`), and is taken back with the first by `withdrawBroadcastNotices`, which every route that can end a broadcast calls. Built as literals in `store.ts` beside `BROADCAST_NOTICE`, as that file's notices are, and not in `strings.ts`; the palette row's label is in `strings.ts` with the other palette labels.
- `addToBroadcast(paneId)` acts only while a broadcast is on, only on a pane in the broadcast's tab (its current tree), and changes nothing for a pane already a member; otherwise it appends the pane and says so, replacing the left-out sentence, which named that pane as out. The palette offers "Add this pane to the broadcast" on a left-out pane of the broadcast's tab while that tab is in front.
- Membership **never grows by itself**: it shrinks as panes leave, and grows only by that row. `Broadcast`'s comment (`store.ts:624`, "only ever shrinks") and `survivingBroadcast`'s (`:727`, "Only shrinks, never grows") are corrected to say so. A member that starts an agent afterwards stays a member (Q5's default; both runs held it).

**Task tab (US8).** `openTaskTab(task)` finds an open tab carrying `taskId === task.id` and activates it, or adds a tab with `taskId`, a pinned title from `task.title`, and one pane from `makePane(task.worktree)` with `threadId: null`. `Tab.taskId` is not saved: after a relaunch the tab comes back as an ordinary pinned tab in the same directory, which is true.

**Committed layout (US10), amended after review round 1.** `[REVIEW]` The first version matched the handle against discovery, checked consent, and then read the file again by its path, and resolved each pane's directory lexically in the window. Both runs of round 1 found that the second read returns bytes consent never covered, that the existing reader follows a link, has no cap while reading and opens a FIFO, that a directory linked out of the repository or deleted from it passes a lexical check, and that a command with no line break still runs through Ctrl-O. Every finding and its answer is in review-gate.md. The design that answers them:

1. **Discovery keeps what it hashed** (T039, `crates/block-engine/src/workspace_dir.rs`). `read_member` reads a layout through one handle: `.tervin/` is opened as a directory and the layout is reached from it by `openat`, one component at a time, with `O_NOFOLLOW` at every component and `O_DIRECTORY` on the directories, so no link is followed below `.tervin/`, the layouts directory included, and no ancestor can be swapped under the open. The file is opened `O_NONBLOCK`, so a FIFO is answered rather than waited on; `fstat`ed on the handle, so a FIFO, a socket or a device is a problem rather than a read; and read through `take(MAX_MEMBER_BYTES + 1)`, so a file that grew after `fstat` is too large rather than read to its end. Those bytes are hashed into the digest and kept in the layout's `Found`, not serialised into the listing. A layout reached through a link is a problem with its own sentence, so the listing names it rather than dropping it, and the digest moves for a repository that commits one (consent is asked again: the safe direction). Every other member gets the non-blocking open, the regular-file check on the handle and the bound while reading, which close the hang and the unbounded read for them too; their admission of a link that resolves inside `.tervin/` is the module's written rule (`workspace_dir.rs:44-62`, `:653-659`) and is unchanged, and so is the ancestor race for them, which this spec does not close. The opener is rustix's safe `openat` and `fstat` (rustix 1.1.4 is in the lockfile through `tempfile`; `block-engine` names it, adding no new code), so `workspace_dir.rs` gains no `unsafe` and no `OpenOptions`, both of which `no_route_here_writes_or_runs_anything` forbids; the guard gains rustix's writing forms (`OFlags::WRONLY`, `OFlags::RDWR`, `OFlags::CREATE`, `OFlags::TRUNC`, `OFlags::APPEND`, and `unlinkat`, `renameat` and the like) as needles. **Amended after round 2 (question b):** the needles are a tripwire, not a capability boundary, because they match spellings (`use rustix::fs::OFlags as F` and `F::RDWR` pass them). Built: every open goes through one function, `open_read_only`, whose flags are written once, read-only, close-on-exec and non-blocking, and the guard checks positively that every `openat` and `OFlags` in the shipped file sits inside it.
2. **`workspace_layout_read(path)`** (T039, `crates/tervin-app/src/commands.rs`). Its core is `pub fn committed_layout(store, root, found: &Workspace, path) -> Result<CommittedLayout>`: consent `given` for `found.digest`, else `workspace_not_enabled`; `path` matched against `found`'s `Member::Layout` entries, never joined, `layout_unusable` with the problem's sentence for a listed problem and `no_such_layout` otherwise; then the text `found` kept, the canonical root and the digest. The Tauri command is `discover(root)` and then this, with nothing between, and nothing reads the file a second time. Taking `found` is also what lets a test put a rewrite, a growth or a link between discovery and the return, which is the window round 1 found.
3. **`workspace_layout_dirs(dirs)`** (T039). Its core is `pub fn committed_directories(root, dirs) -> Result<Vec<DirectoryAnswer>, CommandError>` (built: a list past `MAX_LAYOUT_DIRS = 32` is refused whole, and a string past `MAX_LAYOUT_DIR_BYTES = 4096` is answered `too_long` without being looked up), one answer per string: `not_relative` without touching the disk for an absolute, empty or NUL-holding string; otherwise joined onto the root, canonicalised, and answered `resolved` with the canonical path when it is a directory inside the root, or `missing`, `not_a_directory`, or `outside` with a sentence naming where it led. The command validates against the current project root and returns that root with the answers. The list is bounded by the window's pane bound and each string by a length bound, each with its reason. Not consent-gated: it says where a directory in the open project leads, which `fs_list_dir` already says, destination included (`commands.rs:10660-10692`). Rust still parses no pane: the window sends strings. **Not closed, and the promise narrowed to match (decided after round 2):** the spawn is given the resolved path, and `pty_spawn` changes directory by path (`commands.rs:339-352`), so a link swapped in after the answer is followed, as for every caller, and a directory removed after it starts the shell in `$HOME` with nothing said (T007). So the review promises only that each directory was **resolved and contained at the last check before the shell starts**, and SECURITY.md says the same. Closing it needs the spawn to consume a host-held directory handle, through the daemon too, with no silent fallback, which FR-013 keeps out of this spec; it is a follow-up spec of its own (tasks.md).
4. **`fromCommitted(text, root, answers?)`** (T041, `ui/src/lib/layouts.ts`), pure, returning the review and the configuration Open would open (`config`, null while anything is refused or a directory is unanswered). In order:
   - The text is parsed in a `try`; each tab's tree string is parsed in a `try` and walked with an explicit stack, never recursively, and the file is refused whole past `MAX_COMMITTED_DEPTH = 16` (at even shares each level halves one axis, so 16 levels is 1/256 of the tab each way, about 15 pixels of a 3840-pixel display: no terminal), `MAX_COMMITTED_NODES = 128` (a normalised tree of 32 leaves has 31 splits; the rest is room for the single-child and same-direction splits a hand-edited file carries and `normalise` removes) or `MAX_COMMITTED_PANES = 32` (the review lists every pane's directory and command, and consent to a list nobody reads is not consent: `MAX_FILE_TRIGGERS`' argument). Only then does anything reach `deserialise`.
   - Each pane is classified from the raw object by `COMMITTED_PANE_FIELDS`, typed `satisfies Record<keyof SavedPane, "kept" | "dropped" | "directory">`, so a field added to `SavedPane` does not compile until it is classified: kept `id`, `title`, `name`, `command`; directory `cwd`; dropped `program`, `args`, `env`, `profileId`, `remote`, `backendId`. A dropped key present is named whatever its value, which is why this reads the raw object and not `parseSnapshot`'s, which drops `program: 7` silently (`session.ts:340`). The pane is built from kept fields only.
   - A command holding any `\p{Cc}` character (C0, which takes in CR, LF, tab and ESC; DEL; C1) is refused: the review shows it, its code point and the reason, and the pane opens with nothing typed. This is the refusal at the review; the same class is refused at `writeToPane` by #190. **Added after round 2:** a command holding a bidirectional formatting character (U+202A to U+202E, U+2066 to U+2069, U+200E, U+200F, U+061C) is refused the same way and for a different reason: it is not a terminal control, but it makes the review draw the command in an order other than the one that would be typed (`printf '%s' '\u202Eabc\u202C'` passes the Cc check). Refused at the review only; #190's predicate is not widened. One refusal table, `COMMITTED_REFUSED`, holds both classes with the reason for each, and the review names the class, the code point and the reason.
   - The file-wide bounds are counted across every tab: depth per tree, nodes and panes summed (round 2, (b)4).
   - A directory that is absolute or climbs past the root lexically opens at the root with a sentence and is not sent to the host; an empty one opens at the root. A relative one is in `unresolved` until `answers` holds it; `resolved` opens there, and any refusal opens at the root with the host's sentence. The review says where each pane opens, and for a fallback that its command is typed there.
5. **The shared path, fixed for every snapshot** (T041). `planRestore` gives a pane to the first tab whose tree names it and drops later references, which collapse as a missing pane's do; a tab left with none is not opened (`session.ts:457` checked one tab only). **The normaliser is built (`ab858f3`), ahead of the rest, after round 2 found that checking inputs left outputs at zero:** `rebalance`, through which every split's shares pass, gives equal shares unless the largest share is finite and positive, divides by the largest before summing when it is past 1 (so `[1e308, 1e308]` cannot sum to Infinity) and sums as they are otherwise (so an ordinary tree keeps its exact fractions), divides by the sum, and gives equal shares if any result is not finite and strictly positive (`[5e-324, 1e308]`, or a flattened product that underflowed). `fromShape` passes a missing or non-number share as NaN, so that split is laid out equally. A small positive share that survives is kept, because `MIN_FRACTION` is a drag's clamp. `paneFromSaved` copies `name` (`store.ts:4492`). A restored session and a layout saved here go through all three. The depth and size bounds are applied at the committed boundary only: a session or a layout saved on this machine is the machine's own file, and keeps today's recursive `fromShape`.
6. **The review screen and Open** (T041, `ui/src/components/WorkspaceDirectory.tsx` with `Dialog`). Every pane's directory (where it opens, and why if not where the file said), its command (typed, or refused and why), every dropped field, every structural note and every whole-file refusal, as text. Every string from the file other than a refused command — a pane's name and title, the layout's name, a tab's title, a directory as written — is drawn with each bidirectional formatting character as a visible escape (`U+202E`) and inside its own `<bdi>`, so it cannot reorder the review's own words beside it (round 2, question e). The directories carry one sentence for the screen: each was **resolved and contained at the last check before the shell starts**, and one moved, replaced or removed after that is not checked again. Open is the only control that opens. Pressing it calls both routes again and compares the text, the digest, the root and every directory answer with those the review was drawn from, and tells four things apart (round 2, (b)8):
   - a **route failure** (either route answers an error, or the call fails): nothing opens; the review is redrawn and names the route and its sentence;
   - a **whole-file refusal** of the text read again: nothing opens; the review is redrawn from it;
   - a **refused command**: not a reason to stop; that pane opens with nothing typed, as reviewed;
   - an **accepted directory fallback**, a refused directory answer unchanged from the review: not a reason to stop; that pane opens at the root, as reviewed.

   Any difference between the two readings, a fallback whose reason or destination moved included, opens nothing and the review says what changed. Otherwise it hands the `config` that review drew to `openLayout`, and nothing else is opened.

**Depends on #190.** `writeToPane` refuses only CR and LF today (`TerminalPane.tsx:1594-1597`), and both runs ran a command carrying Ctrl-O in a real zsh without a Return. The fix, refusing C0, DEL and C1 at the picker write boundary, is GitHub issue #190 on its own branch (`fix-picker-control-chars`, from the wave 0 head), and is not made here. **T041 and T042 depend on it**: T041 must not merge before it, and T042's control-character case is run against a build that has it. The refusal at the review screen is this spec's own and is T041's.

**Chords (Q1, decided by the owner on 2026-11-15: this table).**

| Action | Default | Was | Why this one |
|---|---|---|---|
| `pane.focus.left/right/up/down` | ⌥⌘←→↑↓ | none | the default in iTerm2, Ghostty, Warp and cmux (research.md) |
| `pane.resize.left/right/up/down` | ⌃⌘←→↑↓ | none | the default in iTerm2, Ghostty and Warp (research.md) |
| `pane.equalize` | ⌃⌘= | none | Ghostty's `equalize_splits`; ⌘= is font size here |
| `pane.move.left/right/up/down` | ⇧⌥⌘←→↑↓ | none | the focus chord plus Shift; cmux moves a surface to the neighbouring pane on the same chord |
| `tab.next`, `tab.prev` | ⇧⌘], ⇧⌘[ | none | iTerm2, Ghostty, kitty, WezTerm and Warp on macOS (research.md) |
| `tab.new` | ⌘T | ⇧⌘N | iTerm2, Ghostty and Warp |
| `tab.move.prev/next` | ⇧⌃⌘←→ | ⌥⌘←→ | gives ⌥⌘ to focus, the more frequent act. Warp moves tabs on ⌃⇧←→, which a program in the pane could read; a chord holding ⌘ never reaches the PTY |
| `pane.swap` | none | ⇧⌘] | replaced by move by direction |
| `pane.new` | none | ⌘T | the same tree change as ⌘D |

Each new and moved chord is checked against `reservedByTerminal` by the keymap's own tests, and against macOS on the machine in T002 rather than assumed. iTerm2, Ghostty and Warp all ship ⌥⌘arrows and ⌃⌘arrows as macOS defaults, which is evidence that macOS lets an application have them and not proof that nothing on this machine takes them first. ⇧⌃⌘arrows has no precedent in research.md and is the least certain of the table.

**What T002 established (2026-11-16), by reading the machine's settings and not by pressing keys.** Darwin 27.2.0, the owner's machine.

- `defaults read com.apple.symbolichotkeys AppleSymbolicHotKeys` stores nineteen entries. Twelve (15 to 26) are disabled. 60 and 61 are enabled with their chords written out: ⌃Space and ⌃⌥Space, the input-source switch. 79 to 82, the "move a space" group, are enabled with no parameters, which means macOS's built-in chords apply; this plist does not spell them, and on the macOS versions documented they are ⌃← and ⌃→ with no ⌘. Entry 164 is disabled. **No stored symbolic hotkey names any chord in the table above.** Every hotkey this plist does not list (Mission Control, application windows, the screenshot chords) runs on the operating system's default, which this file cannot show.
- `defaults read -g NSUserKeyEquivalents` does not exist: no per-application menu shortcut has been set by hand.
- Input sources: U.S. and ABC enabled, ABC selected (`com.apple.HIToolbox`). Both put `[`, `]` and `=` where the U.S. layout does, so ⇧⌘[ ⇧⌘] and ⌃⌘= are the physical keys the table assumes. The Character Palette input method is enabled, whose default chord (⌃⌘Space or the Globe key) is not in the table.
- No third-party hotkey or window tool is installed in `/Applications` or running: no Rectangle, Magnet, Raycast, BetterTouchTool, Karabiner, Moom, Amethyst, AeroSpace, yabai, skhd, Hammerspoon, Keyboard Maestro, Alfred.
- The window's own menu: Tervin sets no application menu (the only `set_menu` in `crates/tervin-app/src/lib.rs` is the menu bar extra's, which has no accelerators), so Tauri 2.11.5's `Menu::default` applies. Read from its source (`tauri-2.11.5/src/menu/menu.rs:142-241`): Hide ⌘H, Hide Others ⌥⌘H, Quit ⌘Q, Close Window ⌘W, Undo ⌘Z, Redo ⇧⌘Z, Cut, Copy, Paste and Select All, Enter Full Screen ⌃⌘F, Minimize ⌘M, and Zoom with no chord. **None of them is in the table.**

**What this could not establish.** Whether WindowServer or AppKit takes any of these chords at runtime: an operating-system default that the plist does not write out (macOS 27's window tiling and its Spaces chords included), items AppKit adds to the Window menu on its own (window tabbing's Show Previous Tab and Show Next Tab), and whether WKWebView hands a ⌘ chord to the page before the menu sees it. Each needs the chord pressed in a running window with a key logger, which T002 asked for and was not done: the dev build is a full Tauri build on a machine running at a load average far above its core count. So the table is clear of everything this machine stores and of everything the window's menu declares, and is **unverified against a key actually pressed**.

**Why the e2e harness cannot press them either (2026-11-16).** `tauri-plugin-wdio-webdriver` 1.3.0 serves WebDriver from inside the page, and a key action is a `KeyboardEvent` it builds in script and dispatches at `document.activeElement` (`src/platform/executor.rs:1068-1380`); an arrow key's event carries no modifier flags at all (`:1187-1237`). Nothing it sends passes through macOS, an input source, AppKit's menu or WKWebView's own key handling, so it cannot see any of them take a chord, and a chord it delivers says nothing about whether a real one would arrive. `tests/e2e/layouts.e2e.ts` dispatches the table's chords the same way, for T009, T014 and T025, and its header says that this is not T002. The question stays open until someone presses each chord in a running window over a `cat -v` pane. A tool that posts operating-system events to the window (`cmux-cua` is installed here) would reach AppKit and WKWebView but, by delivering without taking the keyboard, probably not the path a global hotkey is taken on; it was not tried.

## Where each interface task lands

| Slot | Component | File |
|---|---|---|
| Zoom badge, "· N waiting" | `PaneHeader` (existing), pill as the broadcast badge | `ui/src/design/tervin/PaneHeader.tsx` |
| Drag start on the header | `PaneHeader` (existing), new `onDragStart` | `ui/src/design/tervin/PaneHeader.tsx` |
| Drop zone | `PaneTree` (existing), one overlay element | `ui/src/components/PaneTree.tsx` |
| Tab "· zoomed", drop on a tab | `TabStrip` (existing) | `ui/src/App.tsx` |
| Split, Zoom, Move, Close rows | the pane's `ContextMenu` (existing) through `PaneChrome` | `ui/src/components/TerminalPane.tsx`, `components/panechrome.ts` |
| Arrange, Move, Save this tab, Add to broadcast rows | `CommandPalette` (existing) | `ui/src/components/CommandPalette.tsx` |
| "Open a terminal in its worktree" | `Board` card and `Agents` row, `Button` from `components/ui` | `ui/src/design/tervin/Board.tsx`, `Agents.tsx` |
| Committed layout review screen | `Dialog` from `components/ui`, rows as text | `ui/src/components/WorkspaceDirectory.tsx` |

## Open questions

Q1 to Q8 in the spec, each a task (T046 to T053) with its default built. Q1 and Q4 were decided by the owner on 2026-11-15 (the convention; beside the current tabs); the other six are `[BLOCKED: owner]` with their defaults.

## Project Structure

### Documentation (this feature)

```text
specs/051-pane-layouts/
├── spec.md
├── research.md      # every competitor cell, with its source
├── plan.md          # this file
├── review-gate.md   # the brief for the [REVIEW] tasks, and round 1's findings and answers
├── review-round1.md, review-round1b.md   # round 1, two runs, unedited
└── tasks.md
```

### Source Code (repository root)

```text
ui/src/lib/panes.ts                 # paneRects, neighbour, arrange, movePane, RESIZE_STEP
ui/src/lib/session.ts               # SavedTab.zoomedPaneId; planRestore: one tab per pane
ui/src/lib/layouts.ts               # projectRoot, relative reopen, fromCommitted, COMMITTED_PANE_FIELDS
ui/src/lib/altscreen.ts             # NEW: the alternate-screen set, out of TerminalPane.tsx (T036)
ui/src/lib/keymap.ts                # new actions and the Q1 table
ui/src/lib/store.ts                 # setActivePane's zoom rule, movePaneToTab, arrangeTab,
                                    # toggleBroadcast's exclusions, addToBroadcast, openTaskTab
ui/src/App.tsx                      # makePane's directory rule, runAction cases, TabStrip
ui/src/components/PaneTree.tsx      # drop zone overlay
ui/src/components/TerminalPane.tsx  # context menu rows, isOnAltScreen, PaneHead zoom facts
ui/src/components/panechrome.ts     # act, beginDrag
ui/src/components/CommandPalette.tsx
ui/src/components/WorkspaceDirectory.tsx   # committed layout review screen (US10)
ui/src/design/tervin/PaneHeader.tsx, Board.tsx, Agents.tsx
crates/tervin-app/src/commands.rs, lib.rs  # workspace_layout_read, workspace_layout_dirs [REVIEW]
crates/tervin-app/tests/committed_layout.rs # T038, written and ignored until T039
crates/block-engine/src/workspace_dir.rs   # discovery's read through one handle; a layout's text kept
crates/block-engine/Cargo.toml             # rustix named (already in the lockfile)
tests/e2e/layouts.e2e.ts            # NEW
README.md, docs/DESIGN.md, docs/ARCHITECTURE.md, specs/048-redesign-shadcn/gaps.md
```

## Complexity Tracking

| Departure | Why | Simpler alternative rejected because |
|---|---|---|
| Geometry from fractions rather than the DOM | One answer in jsdom and in the window, and hidden panes have a rectangle | `getBoundingClientRect` is zero for a zoomed-away pane and undefined in jsdom, so the tests would assert a stub |
| A host route for committed layouts | The window cannot read `.tervin/` and consent is the host's | Reading through the file explorer would bypass the digest consent the directory already has |
| A second host route, for directories | Where a relative directory leads is a fact about the disk, and round 1 showed a lexical answer is wrong for a link and a deleted directory | Parsing panes in Rust to resolve them with the read would give the host an opinion about a pane, which `workspace_dir.rs` refuses on purpose; `fs_list_dir` answers containment but not the resolved path, and counts Thread worktrees as inside |
| Discovery reads a layout by descriptor, not by path | The bytes hashed have to be the bytes returned, and no link may be followed at any component | Checking the path and then opening it is the race round 1 found; `std::fs::OpenOptions` and `unsafe` are both forbidden in `workspace_dir.rs`, and rustix's safe `openat` is already in the lockfile |
| Three chords moved | Parity with the conventions research.md finds | Leaving them makes the new actions take unconventional chords, which is the gap the owner asked to close; Q1 lets the owner keep the old ones |
