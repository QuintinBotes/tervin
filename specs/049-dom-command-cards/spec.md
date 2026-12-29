# Feature Specification: Command cards drawn as DOM, folding and nesting

**Feature Branch**: `049-dom-command-cards`
**Created**: 2026-11-15 (written against `95f5eca` on `redesign-shadcn`)
**Status**: Draft. Nothing built. A spike (tasks T002 to T009) decides whether the rest is built.
**Input**: Owner, 2026-11-15: command cards become real DOM cards, so a finished command's output folds ("Show 41 more lines") and an agent's own commands nest as cards inside its card, as `specs/048-redesign-shadcn/design/screens/Main.png` draws them. 048's fidelity pass calls this "form C" and leaves gaps 1, 2 and 3 of "Every terminal screen" in `specs/048-redesign-shadcn/gaps.md` to this spec (also `seen.md`, "Not matched until spec 049").

## Context

Every sentence is true of the tree at `95f5eca`.

- **Form A ships.** A Block's card is xterm decorations over the live grid: a header drawn over the prompt row, one tint per row, an accent bar (`ui/src/terminal/blockcards.ts`, `BlockHeader.tsx`, `pathdecorations.ts`). A decoration cannot insert vertical space or take a row's height away, so there is no gap between cards, no padding, and no fold. The chevron was removed on 2026-09-20 as a control promising a fold it could not perform (R17; `docs/ARCHITECTURE.md`, "The glass well is decorations, and what a decoration cannot do").
- **Form C was built and measured, and was not adopted.** `ui/src/terminal/wellc.ts` (reads a Block's rows out of xterm's buffer into runs of styled text through the public `IBufferCell` API, inverse included), `WellColumn.tsx` (draws them as a `div` per row and a `span` per run under the real `BlockHeader`) and `wellc-probe.ts` (the instrument) are in the tree and imported by nothing shipped. `docs/PERFORMANCE.md`, "The glass well, form C", measured them on 2026-09-19 against a real window:
  - **Proved.** Fifty cards build in 6 ms (form B, a terminal per card, took 2,369 ms). No GL context is opened and the pane stayed on `webgl` in all fifteen runs. The resident set did not move beyond run-to-run noise. A selection inside a card works and copies.
  - **Disproved, or not answered.** A native selection cannot cross from a card into the grid: on the WebGL rung the grid has no text node. ⌘F searches the grid only. Vi-mode scrollback stops at the boundary. And the one that decided it: the prototype removed finished rows with `term.clear()`, which removes everything above the cursor, so after a daemon reattach the next finished command took the grid from 10,011 rows to 11 and nothing held a copy. Paint and composite cost, a real pointer drag, the `dom` rung, styled output and 500 cards were not measured.
  - The section's own recommendation was "not to adopt form C" for those behaviour losses, and named a variant it did not measure. This spec is the owner reopening the question on 2026-11-15, and it must answer each loss rather than inherit it.
- **Where a Block's output is stored.** `BlockOutput { inline, spill_path, total_bytes, truncated }` (`crates/block-engine/src/model.rs:74-87`): raw bytes with ANSI intact, the first 256 KiB in the row (`MAX_INLINE_OUTPUT`, `:8`), the whole of it mirrored to a spill file once it outgrows that, up to 64 MiB (`DEFAULT_MAX_SPILL`, `:12`). Capture runs from `133;C` to `133;D` and pauses on the alternate screen, which the Block records as skipped bytes (`builder.rs:900-905, 1069-1075`). `Store::read_full_output` reads the spill or the inline bytes (`store.rs:818-829`). The only command that returns output is `block_output`, which strips escape sequences and returns a JSON string (`crates/tervin-app/src/commands.rs:1906-1916`); `block_get` returns the inline head base64 inside JSON (`model.rs:96-114`). No command returns a Block's raw bytes, or any part of them.
- **The live grid.** `TerminalPane.tsx` already reads `133;A`, `C` and `D` in a parser handler at the byte where each sits (`term.parser.registerOscHandler(133, …)`, `:4971`), pairs start and end rows with `block://started` and `block://finished`, and clears a pane by disposing cards before `term.clear()` (`clearPane`, `:1994-2006`). A pane's history for relaunch is `SerializeAddon.serialize({ scrollback: 2000 })` (`serialisePane`, `:1966-1976`) stored in `pane_scrollback` under a key minted per process; a restored pane gets a fresh id and keeps the old one as `restoreKey` (`ui/src/lib/session.ts`). Panes are bottom-anchored by a `top` offset on `.xterm-screen` until the buffer fills (`anchorToBottom`, `:4212`). ⌘↑ and ⌘↓ are `block.prev` and `block.next` (`ui/src/lib/keymap.ts:367-368`).
- **An agent's commands are already Blocks, tagged with the agent's Thread.** Claude Code, Codex and ACP agents run their shell tools in their own subprocesses, not in the pane's PTY, so no OSC 133 Block exists for them. `AgentBlocks::observe` makes one from the Thread's `command.started`, `command.output` and `command.completed` events (`crates/tervin-app/src/agent_blocks.rs:94-124`) with `thread_id` set and a synthetic `pane_id` of `thread:<id>`, output kept to 64 KiB (`MAX_OUTPUT`, `:49`) and always marked truncated, and emits `block://started` and `block://finished`. A pane Block carries `thread_id` when the pane was opened for a Thread (`builder.set_thread`); a `claude` started by hand is bound to its pane by `PaneAgents` (`pane_agents.rs`). `blocksQuery({ thread_id })` answers "the Blocks this Thread ran" today (`ui/src/surfaces/review/useChanges.ts:284`).
- **What does not join.** `command.*` events carry no `tool_use_id` (`crates/tervin-core/src/events.rs:361-392`), so a Block cannot be tied to the tool call, the turn, or the approval that let it run. `block_id` on those events is `None` except for ACP-hosted terminals. The design's "allowed by your rule npm test*" has no source.

## User Scenarios & Testing

### User Story 1 - A finished command is a card with a height of its own (Priority: P1) MVP

When a command finishes, its card leaves the terminal grid and becomes DOM above it: a 1px border, 10px corners, a header band, a padded body, 12px between cards, as `Main.png` draws them. The running command stays in xterm, exactly as it runs today.

**Why this priority**: every other story needs a card that is DOM. Without it the Main screen cannot match the design.

**Independent Test**: `ui/src/terminal/history.dom.test.ts` drives real OSC 133 bytes into a real xterm and asserts the column; a real-window scenario in `tests/e2e/well.e2e.ts` runs real commands in a real shell.

**Acceptance Scenarios**:

1. **Given** `seq 30` finishes in a pane with shell integration, **When** the next prompt mark arrives, **Then** a card for it is drawn above the grid, the grid holds the prompt line and nothing above it, and every row the command printed is in the card.
2. **Given** a command printing in colour (`ls -G`, `git diff --color`), **Then** the card draws the same colours the grid drew, from the Block's stored bytes.
3. **Given** a command still running, **Then** it is in the grid with form A's header over its prompt row, and nothing about it is DOM.
4. **Given** a pane whose shell sends no OSC 133 marks (integration off, a plain SSH shell, `tmux`), **Then** nothing moves out of the grid and the pane behaves as it does today.
5. **Given** the grid holds rows no Block owns (a reattach replay, a restored session, output from before integration loaded), **When** the next release happens, **Then** those rows become one card that says what they are, before the grid is cleared. No row leaves the grid without a card holding it.

### User Story 2 - Long output folds, and the fold says what it hides (Priority: P1)

A finished card longer than the fold shows its last lines and a control naming how many are hidden. Pressing it opens the card in place.

**Independent Test**: `ui/src/design/tervin/commandcard.dom.test.tsx` and `ui/src/terminal/history.dom.test.ts`.

**Acceptance Scenarios**:

1. **Given** a finished Block of 45 output lines and a fold of 4, **Then** the card shows the last 4 and a control reading "Show 41 more lines", which is a button with `aria-expanded="false"`.
2. **When** it is pressed, **Then** all 45 lines are drawn in place, the control reads "Show fewer lines", and the reader's scroll position does not jump.
3. **Given** a Block that fits the fold, or hides fewer than three lines, **Then** no control is drawn.
4. **Given** a spilled Block over the size a line count is taken for, **Then** the control reads "Show the full output (12.4 MB)" rather than inventing a line count, and the opened card draws pages as they are scrolled to.
5. **Given** a Block whose output was cut at the spill ceiling, **Then** the opened card ends with the existing truncation sentence. **Given** a Block that ran a full-screen program, **Then** the card carries the skipped-bytes sentence the Block already records.

### User Story 3 - Copy, select, find and open links across the history (Priority: P1)

**Independent Test**: `ui/src/terminal/historyfind.dom.test.ts`, `ui/src/design/tervin/commandcard.dom.test.tsx`, a real-window selection scenario.

**Acceptance Scenarios**:

1. **Given** a drag from one card into the next, **Then** the selection spans both and ⌘C copies its text with line breaks where the output had them, and no break where a long line merely wrapped.
2. **Given** a drag from a card toward the grid, **Then** the selection stops at the card's edge, and nothing claims otherwise. Starting a selection in either clears the other, so ⌘C copies exactly one.
3. **Given** a folded card, **Then** its "Copy output" action copies the whole stored output, and a drag copies only what is drawn.
4. **Given** ⌘F with a needle in two finished commands and on screen, **Then** the find bar counts both, steps through the cards oldest to newest and then the grid, opens a folded card to show its match, and says "in 2 commands and on screen".
5. **Given** a URL or a path in a card, **Then** it is a link opened through the same route and the same confirmation as the grid's link provider.

### User Story 4 - Every transition keeps the history true (Priority: P1)

**Independent Test**: `ui/src/terminal/history.dom.test.ts`; real-window scenarios for `vim`, a resize, a reattach and a relaunch.

**Acceptance Scenarios**:

1. **`clear`**: **Given** `clear` runs, **Then** the cards scroll out of view above the grid and are not deleted; ⌘K removes them from the pane, and the Blocks stay in History.
2. **Full-screen program**: **Given** `vim` takes the alternate screen, **Then** the grid fills the pane and the column is out of view; **when** `vim` exits, the column returns and the `vim` Block's card is released at the next prompt with its skipped-bytes sentence.
3. **Resize**: **Given** the pane narrows, **Then** cards rewrap in CSS without re-reading anything, and the grid resizes as it does today.
4. **Scrollback limit**: **Given** a running command prints past the grid's scrollback, **Then** the grid trims as today and the released card holds every line the store holds, which is more than the grid kept.
5. **Reattach**: **Given** a daemon reattach replays 10,000 rows, **When** the next command finishes, **Then** the replay is one card ("Output the pane supervisor replayed") and the grid is cleared only after it exists. The 10,011-to-11 loss in `docs/PERFORMANCE.md` cannot recur.
6. **Relaunch**: **Given** a restored pane, **Then** its restored history is one card ("Restored from the last session"), drawn once and not also held in the grid.

### User Story 5 - A screen reader and a keyboard reach every card (Priority: P2)

**Independent Test**: `ui/src/accessibility.dom.test.tsx`.

**Acceptance Scenarios**:

1. **Given** a screen reader in the history, **Then** it is a `feed` of `article`s, each named by its command, its status in words and its duration, and each body is text it can read line by line.
2. **Given** a folded card, **Then** the hidden part is announced as "Showing the last 4 of 45 lines", and the button says what pressing it does.
3. **Given** ⌘↑ in the grid, **Then** focus moves to the newest card; ⌘↑ and ⌘↓ walk the cards; Escape returns to the grid. The grid keeps xterm's own screen reader mode.

### User Story 6 - Thousands of commands stay cheap (Priority: P2)

**Independent Test**: real-window measurement extending `tests/e2e/well.e2e.ts`, recorded in `docs/PERFORMANCE.md`.

**Acceptance Scenarios**:

1. **Given** 2,000 finished folded cards in one pane, **Then** scrolling the column and typing in the grid stay within the budgets the plan sets, measured on the real window and written down with what the measurement does not cover.
2. **Given** a card scrolled far out of view, **Then** its opened pages are released and it keeps only its folded rows.
3. **Given** more than the pane's card ceiling, **Then** the oldest are replaced by one row "N older commands are in History" that opens History filtered to this pane.

### User Story 7 - An agent's own commands nest inside its card (Priority: P2)

**Independent Test**: `ui/src/terminal/nesting.test.ts` (the join as a pure function); `ui/src/design/tervin/commandcard.dom.test.tsx`; `crates/tervin-app/tests` for the Blocks an agent produces (existing).

**Acceptance Scenarios**:

1. **Given** `claude "fix the flaky checkout test"` ran in a pane bound to Thread T, and T ran `npm test -- checkout`, **When** the `claude` command's card is finished, **Then** the agent's command is a card nested inside it, in the order it started, with its own fold.
2. **Given** an agent command whose Thread is bound to no pane, or whose start falls outside every pane Block on that pane, **Then** it is not nested anywhere it cannot be shown to belong; it stays in History and the Thread. With the Thread bound but no enclosing Block, the pane draws one group card "Commands claude-1 ran in this pane, outside a command Tervin captured".
3. **Given** a nested card, **Then** its header says the agent ran it, and its body says "As the agent reported it. It may be incomplete." because agent Blocks are excerpts.
4. **Given** the design's "allowed by your rule npm test*", **Then** nothing is drawn: no record ties a command to the rule that allowed it (the join is T050, blocked).
5. **Given** the agent's command is still running, **Then** the nested card is not drawn inside the live grid; the default is the pane header's count (owner question Q6).

### Edge Cases

- `133;A` arrives with a command still open (the builder closes it as Unknown): the open Block's rows are released with it.
- Two prompt marks with nothing between them: nothing is released, and no empty card is drawn.
- A release whose Block's stored page has not arrived yet: the card is drawn from the rows read off the grid at release and replaced in place by the stored rendering when it arrives. The two differ only where the grid had already trimmed the Block's head.
- `block://finished` never arrives (the backend is gone): the snapshot card stays and says its output was read from the screen, not the store.
- A multi-line prompt: `133;A` sits before the prompt's first line, so the line kept by the clear is the prompt's first line.
- A command whose output contains `133` marks of its own (nested shell, `ssh` with integration): pairing is unchanged from today; release follows the outer shell's marks only where pairing accepted them.
- Binary output: xterm 6.0.0's parser drops invalid UTF-8 (it does not draw U+FFFD, as this sentence first said; `spike.md`, finding 5) and drops control bytes, in the card exactly as in the grid.
- The pane is closed: its cards go with it. The Blocks are in History.
- Paper chrome: cards read the well tokens, never a branch on the chrome.

## Requirements

### Functional Requirements

- **FR-001**: A pane is one scroll column: the finished cards, then the live grid. The grid's terminal keeps the pane's full rows and columns; its box is as tall as the rows in use and grows with output up to the pane's height, so no card or fold ever resizes the PTY.
- **FR-002**: Release happens at `133;A` on the normal buffer, after the rows above the cursor line have been read into cards: rows a paired Block owns go to its card, rows no Block owns to one unattributed card that names its source (replay, restore, before integration, unpaired). Only then is the grid cleared. A release never runs on the alternate screen or in a pane without OSC 133.
- **FR-003**: A card's body is drawn from the Block's stored bytes, parsed by an xterm `Terminal` that is never opened (no renderer, no GL context), read with the `wellc.ts` reader into logical lines of styled runs. Until the stored bytes arrive, the rows read at release stand in.
- **FR-004**: A new command returns a page of a Block's stored output as raw bytes over `tauri::ipc::Response`, never as JSON or base64, prefixed by the SGR state in effect at the page's first byte so a page that starts inside a colour is drawn in it. `[REVIEW]`
- **FR-005**: A card holds in memory its header, its folded rows and its line count; opened pages are held while in or near view and released after.
- **FR-006**: The fold shows the last `FOLD_ROWS` lines; the control names the hidden count when the line count is cheap to know and the byte size otherwise.
- **FR-007**: Selection inside and across cards is the platform's. It never crosses into the grid; the two selections are exclusive. "Copy output" copies the whole stored output through `block_output`.
- **FR-008**: ⌘F searches the cards and the grid in one bar: the pane's Blocks through `blocks_query({ pane_id, text })`, then the text of each matching card, then xterm's search addon over the grid.
- **FR-009**: Links in a card come from `findLinks`, the matcher the grid's link provider and path decorations use, and open through the same route.
- **FR-010**: The column is a `feed` of `article`s; ⌘↑ and ⌘↓ move focus between cards.
- **FR-011**: Nesting is a pure function over Blocks: an agent Block nests in a pane Block when its Thread is bound to that pane and it started inside the pane Block's interval. Nothing is nested by matching command text.
- **FR-012** (replaced by #969: a card's menu types the command at the prompt with no Return; nothing on a card runs anything): Nothing on a card writes to a pane. No "Rerun", no "Insert". The picker invariant in `CLAUDE.md` is untouched.
- **FR-013**: Card list changes are per Block, not per frame; the grid box's height and the follow-output scroll are written imperatively from xterm's render callbacks, never through React state.
- **FR-014**: No Block schema change, no change to the shell-integration hooks, the OSC scanner or Block capture.

### Key Entities

- **HistoryCard**: Block id (or an unattributed source), header fields, folded rows, line count or byte size, the source of its body (snapshot or stored), nested cards.
- **OutputPage**: Block id, first line, lines, the bytes, the SGR prefix.

## Success Criteria

- **SC-001**: Across every release in the tests, every row cleared from the grid is in a card first (`no_row_leaves_the_grid_without_a_card_holding_it`).
- **SC-002**: A card's text equals `block_output`'s text for the same Block, line for line, for every fixture.
- **SC-003**: `vim`, `less`, `htop` and Claude Code's own interface behave in the grid as they do at `95f5eca`: the editors test and the real-window journey pass.
- **SC-004**: Main.png's three gaps (spacing, fold, nesting) close, read beside `screens-now/Main.png` and recorded in `gaps.md`.
- **SC-005**: The performance numbers for 500 and 2,000 cards are measured on the real window and published with their caveats before the feature is called done.

## Decisions for the owner

Each has a default the tasks build if no answer comes (T043 to T049).

- **Q1** The fold: how many lines, and head or tail. Default: the last 10, because a runner's summary and its first failure are at the end; `Main.png` shows 4. **Built with the design's 4** on the owner's instruction for the build (2026-11-15), the last lines; `FOLD_ROWS` in `design/tervin/CommandCard.tsx`.
- **Q2** After a relaunch: one "Restored from the last session" card (nothing lost, nothing doubled), or per-command cards rebuilt from the store for `restoreKey` (finer, but drops output no Block owns). Default: one card.
- **Q3** Vi-mode scrollback walks the grid only, and history is reached by ⌘↑ and ⌘↓. This is a loss against today. Default: accept it and say so in the mode's strip.
- **Q4** `clear` scrolls cards out of view; ⌘K removes them from the pane. Default as written.
- **Q5** A setting to keep form A for everything. Default: no setting; panes without OSC 133 are form A already.
- **Q6** A running agent's commands: not nested until the agent's command finishes, with a count in the pane header meanwhile. Nesting inside a live grid would take rows from the agent's own interface and send it a resize. Default: the count.
- **Q7** Selection never crosses the card and grid boundary. Default: accept, as measured.
