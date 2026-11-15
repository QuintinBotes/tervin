# The build beside the design: visible gaps

Each `screens-now/<Name>.png` was rendered by `pnpm screens` and read beside
`design/screens/<Name>.png`. First written at `b860309`; the terminal screens were re-rendered
and re-read after the terminal pass (see `seen.md`, "The terminal pass"), and the items it
closed are struck from this list rather than kept. Each list puts the most visible difference
first and names the file that draws it. An item that is not a styling gap says so: "a data gap"
means the app has no field for what the design shows, and it stays an honest absence.

## What the harness distorts, so it is not read as a gap

- **No macOS title bar or traffic lights.** The design draws three window dots at the top
  left. The render is a browser page, so that row is empty. Not a gap.
- **Chromium, not WKWebView.** Inter and JetBrains Mono are the app's own bundled faces
  (`design/fonts.css`) and they load, but Chromium rasterises them. Weights and widths can
  differ by a pixel from the real window.
- **DOM terminal renderer.** WebGL in the headless shell drew the grid without its text, so
  the harness pins `tervin.renderer.force = dom`, the last rung of the app's own fallback
  ladder. Cell metrics are the same. Glyph rendering is not identical to WebGL.
- **Fixture data, not a session.** Threads are registered with `observeThread`, approvals put
  in `pendingApprovals`, Blocks made from OSC 133 bytes plus `block://started` and
  `block://finished` events, and Board, Review and the rules table are answered from
  fixtures in `ui/src/screens.tsx`. The content matches the design's (shop-api, shop-web,
  `git push --force-with-lease`, the tasks, the payment-session change set). Where the app
  has no field for something the design shows, the gap is real, and the item says so.
- **Shell prompts are a bare `$`.** There is no real shell, so the line under each finished
  card is the fixture's own prompt.
- **The approval fixture has no `blast`.** That is why the "Where" column says "Tervin did
  not work this out: this request is not a command line." A real request from the rules
  engine carries one.
- **The aider Thread is a guess.** Nothing in the fixtures models an agent started outside
  Tervin, so it appears as runtime `observed` in state `executing`. How the Board and Agents
  draw an observed agent is not shown faithfully.
- **Harness toasts are stripped.** The renderer-pin notice and "no fixture" notices are
  removed from the store. Every other notice is left alone.
- **Settings is a full-page capture** of the scrolling column, like the design's. The
  sidebar therefore stretches to the page height.
- **Not rendered:** Logo. It is a brand sheet, not a screen of the app.

## Every terminal screen (Main, TerminalSplit, Approval, ApprovalLight, Narrow, Wide)

Closed by the terminal pass: the extra band (files, recording note, inspector, agent chip,
chevrons), the 250px composer, the inset well, top-anchored cards, the per-row timestamp, the
header order, tabs named "Shell", the `·2` suffix, the resting `[ ]` glyph and the close mark on
the selected tab, and the black output rows under the light theme. What remains:

1. **Cards touch and have no padding; output starts at the card edge.** The design's cards have
   about 12px between them, a 1px border on all four sides, a header band about 50px tall, and
   a body padded about 20px from the card's edge. Form A draws a card out of xterm decorations,
   which cannot insert vertical space or move a row's text (`terminal/blockcards.ts`, header).
   Closing this needs form C, a finished Block drawn as DOM above the live grid
   (`terminal/WellColumn.tsx`, `wellc.ts`, measured in `docs/PERFORMANCE.md`), which changes
   how copy, search and scroll reach a finished command. That is an architecture decision for
   the owner, not a styling fix, and it was not taken here.
2. **No "Show N more lines" and no "Show 6 earlier steps by claude-1".** The same limit: a
   decoration cannot fold rows away (`blockcards.ts`, R17).
3. **The agent's own command is not a nested card.** The design nests `npm test -- checkout`
   with "allowed by your rule npm test*" inside the claude card. Nested agent cards wait for
   spec 049, and whether a subcommand can be tied to a rule is a data question. Not a styling
   gap.
4. **Agent names.** The design says `claude-1`; the build says the runtime id (`claude-code`)
   in the pane header and the Thread's title elsewhere. `ThreadView` has no agent name. A data
   gap, not styling.
5. **The composer line is drawn when no agent runs, and reads "Describe a task for a new
   agent".** The design draws the line only beside a running agent, and draws none on
   Approval. It stays so the launcher has a door on screen; it is one 40px line.
6. **No `esc to interrupt`.** Escape interrupts nothing in this product. The line offers Stop
   where the runtime declares a turn can be interrupted, and the send chord otherwise.
7. **A running command on a background tab draws `[…]`.** The design's second tab draws no
   glyph. That tab has a dev server running in the fixture; the marker is the only place that
   fact is shown for a tab out of sight, so it stays.
8. **`↑1` after the branch** in the pane header, which the design does not draw. It is the
   ahead count the status bar used to carry (`design/tervin/PaneHeader.tsx`).
9. **Sidebar:** no Review count badge, and the Board glyph is bars rather than two rectangles
   (`ui/src/shell/Sidebar.tsx`, `nav-icons.ts`).
10. **The split divider is about 6px of border colour**, where the design's is 1px
    (`components/PaneTree.tsx`).

## Main

Matches apart from the shared items: the cards' spacing (1), the nested agent command (3), the
runtime id in the pane header (4), and the composer placeholder (5). The second tab reads
`[…] shop-web` (7).

## TerminalSplit

Matches apart from the shared items. The tab reads `shop-api, shop-web` as designed; the
design's second tab `docs` is fixture data the harness does not open. The left pane's header
still truncates (`~/code/sho…`, `fix/checkou…`, `Run`) where the design wraps
(`PaneHeader.tsx`).

## Approval and ApprovalLight

The light theme's rows are readable now. What remains:

1. **The card's body has two columns, not three.** No "Agent's stated reason" (and no "Not
   verified by Tervin.") because `api.ApprovalRequest` has no such field, and no "Task: Fix
   flaky checkout test" line. A data gap, not styling (`design/tervin/ApprovalCard.tsx`).
2. **Buttons.** The design has `Allow once ⌘↵` and `Deny ⌘.`; the build has `Allow once`,
   `Don't run it` and `More answers ▾`, with no chords, which are deliberately unbound (see the
   header of `app.approval.inline.dom.test.tsx`).
3. **The rule line** has no "set to Ask every time" and no "Edit rule": rule editing is not in
   the app. Not a styling gap. The rule is in body font where the design sets it in mono.
4. **The waiting block's items** read the Thread's title ("Fix flaky checkout test ·
   approval") and "awaiting input" where the design has `claude-1 · approval` and the question
   text. Shared item 4, plus no question text: a data gap. Their panels are now the design's
   `rgba(255,255,255,.4)`.
5. **The status line** keeps its second sentence, "Typing in this pane is held until you
   answer.", which the design does not have. It states a real hold on input and stays.
6. **The pause glyph** is outlined bars where the design has two thin solid bars
   (`StateGlyph.tsx`).

## Narrow (900 px)

Matches apart from the Approval items. The inspector control is no longer drawn at this width
unless the inspector was asked for.

## Wide (1600 px)

1. **The agents panel.** The design pins "Agents · Pinned ×" as a right-hand column of compact
   cards (state, name, task, current command; Observed and Finished variants; "Review
   changes"). The build's Threads column opens on the left with a filter, groups, pills, "can
   be stopped" and token lines (`surfaces/terminal/ThreadsColumn.tsx`). A different component;
   not redrawn in this pass.
2. **The Threads column says "can be stopped" on a completed Thread.** That reads as a claim
   about something finished. It is the gate word from `useThreads.ts` (`gate.stoppable`, from
   `status.enforceable`) and is not about the turn. A wording defect, recorded here and not
   fixed in this pass.
3. The glow is only on the four running cards; the finished card has none. The earlier note
   that every card glowed does not hold at this commit.
4. **No problem row** above Search: the fixtures report no problem, so this is not a gap in the
   build.

## Board

1. ~~Raw status words on every card.~~ Fixed: `useBoard.ts` read `STATUS_WORD[task.status] ??
   task.status`, which treated the intended `null` ("no word") as missing.
2. **A "Not built yet" panel at the bottom** with four paragraphs: New task, files changed
   and tests, when accepted, and agents started outside Tervin. The design has none of it.
   It also has a "+ New task" primary button where the build has a `Tasks | Specs` toggle.
   See `ui/src/design/tervin/Board.tsx`.
3. **Task keys and kebab menus.** Each card shows `shop-api · T-4` and a `⋮` menu. The design
   shows only the repo. See `Board.tsx`.
4. **Agent line.** The design has `claude-1` under the badge and `claude-2 · Running` with a
   spinner. The build shows the runtime id (`claude-code`, `codex`). In review, the design
   has `claude-3 · 9 files changed`, `✗ 23 passed, 1 failed` and `aider · Observed` with
   an eye glyph. The build has `claude-code · ✓ Finished` and `observed · Running`. The
   files and tests rows are absent by design (the "Not built yet" panel says so). See
   `Board.tsx` and `useBoard.ts`.
5. **Done cards.** The design has `✓ Accepted yesterday`. The build has a `done` badge plus
   `✓ Done` (the panel explains that there is no accepted-at date).
6. The board is inset in a framed panel, like the terminal (item 3). The design's header
   rule runs edge to edge.

## Agents

1. **Extra explanatory lines.** These include "2 of 5 agents need you", "1 decision waiting
   on you · ordered by what they reach", "Tervin found no paths here, so where it reaches is
   not known.", "can be stopped", "waits for your answer", a "Detail" link, and "The sheet
   answers whichever request was asked first, not this one. Answer it here instead." None
   of them is in the design. See `ui/src/design/tervin/Agents.tsx` and
   `ui/src/surfaces/agents/useAgents.ts`.
2. **The question card.** The design shows the question, "Two migrations change
   orders.status. Which should run first?", and two answer buttons in mono. The build has
   "Tervin receives no question event from an agent, so it cannot draw the answers here"
   and only "Answer in terminal". That is a data gap the copy states honestly. See
   `Agents.tsx`.
3. **Header line.** The design has `claude-1  Claude Code · shop-api · fix/checkout-retry`
   and `waiting 2 min`. The build has `Claude 1  claude-code · shop-api` and `held 2m 01s`,
   with no branch, the runtime id in place of the product name, and a different time format.
   See `Agents.tsx`.
4. **Running and Finished rows.** The design's rows have a second line (`Claude Code ·
   shop-web`), an activity line (`Editing src/cart/CartSummary.tsx`), `6 files changed ·
   running 14 min`, and `Open` plus `Stop`. The build has `editing · not recorded`, `Open`
   and a `⋮` menu, no Stop, and no second identity line. The observed aider row should read
   `Observed` with an eye glyph and the observation note, but the fixture cannot show that
   (see the harness notes).
5. "Start agent" has no `+` icon. The flag sentence reads "Flagged because Force push…",
   with a capital mid-sentence, where the design lower-cases it. See `Agents.tsx`.

## Review

1. **A "Repository" column the design does not have.** The left 520 px is the old
   `GitPanel` (`REPOSITORY`, branch, upstream, `↑1`, "Tervin never commits on your
   behalf…"). It squeezes Review into the right 60 % of the window. In the design the change
   set list sits directly beside the sidebar. This is `ReviewWithRepository` in
   `ui/src/App.tsx`, mounting `ui/src/components/GitPanel.tsx`.
2. **A "Task verdict" bar** (`TASK VERDICT`, `Refresh verdicts`, "No Task is awaiting a
   verdict…") above the content, and a `Refresh` button in the header. Neither is in the
   design. See `ui/src/surfaces/review/VerdictBar.tsx` and `ReviewSurface.tsx`.
3. **Change sets are named by branch.** The design has the title "Rename PaymentIntent to
   PaymentSession" and `claude-3 · 9 files · +84 −61`. The build has
   `refactor/payment-session` and `9 files · +84 −61`. The detail header lacks the agent and
   repo (`claude-3 · shop-api · …`) and the tests line "✗ Tests: 23 passed, 1 failed  Show
   failed test". Part of that is fixture data (no Block with `tests` was given). The title
   is a data question, a change set to Task link. See `ui/src/design/tervin/Review.tsx` and
   `ui/src/surfaces/review/useChanges.ts`.
4. **The file header wraps into three rows.** "changed by Claude Code", `Reject file` and
   `Accept file` stack under the filename because the column is narrow, plus an extra
   attribution paragraph ("Uncommitted. Authored by Claude Code in thread de_3…"). The
   design has one row with the two buttons at the right. Fixing item 1 relieves most of
   this. See `Review.tsx` and `ui/src/design/tervin/DiffView.tsx`.
5. **The diff is clipped horizontally** at about 60 % of its lines, and file names wrap
   mid-word (`src/payments/webho / ok.ts`). Both follow from the narrow column. "Accept all"
   sits under the title, not at the top right.
6. The "Not reviewed" state carries a dashed-circle glyph that the design does not draw.
   The design shows the text alone, with a check for "Accepted".

## Settings

1. **Two and a half times as long.** The page is 5354 px against the design's 2006, because
   it keeps every pre-redesign control. Under Appearance alone there is an 18-palette grid,
   a font family list, size and line-height sliders, dim inactive panes, window opacity,
   eight toggles, scrollback, ligatures, renderer, reopen session, paste history,
   accessibility, layout and prompt editing. The design has Theme, Terminal colours and one
   "Terminal font" select. The sections are in `ui/src/surfaces/settings/` (`appearance.tsx`,
   `rules.tsx`, `SettingsSurface.tsx` and others) and `ui/src/design/tervin/Settings.tsx`.
2. **Gradient segmented controls.** Prompt editing, How much Tervin explains, and Clipboard
   writes draw the selected segment as a cyan to violet gradient. The design uses the flat
   shadcn ToggleGroup seen on Theme. See `ui/src/surfaces/settings/controls.tsx`.
3. **The rules table shows raw JSON.** Rows read `{"command":"git push --force*"}`, with the
   effect as plain text. The design shows `git push --force*` in mono and a Select (`Ask
   every time ▾`), plus `+ Add rule`. See `ui/src/surfaces/settings/rules.tsx`.
4. **Missing sections and rows.** There are no Approvals category toggles (deleting outside
   the project, force push, installing packages, sudo, network). The Notifications toggles
   are absent (the area shows an error line, partly from the harness: `macos_status` has no
   fixture). There is no Account section. Agent tools shows "Tervin could not check which
   agent tools are installed" because `agents_discovery` has no fixture, so this item is
   unverified. Advanced is a long list of `Show >` rows (Roles, Keyboard, Shell integration,
   Hosts, Ledger, macOS, About) where the design has two rows.
5. **Extra subsections.** "How much Tervin explains", "Clipboard writes from programs",
   "Policy rules", "Audit log" and "Triggers" are not in the design.

## Palette

1. **A category column on every row.** "Waiting", "Surface" and "Workspace" are drawn as a
   left column, with no icons. The design has an icon per row (pause, question, `>_`, the
   board glyph, `···`, `+`, split, eye) and no category text. See
   `ui/src/components/CommandPalette.tsx`.
2. **Copy.** The build has "Go to Terminal" and the rest. The design has "Terminal",
   "Board", "History: commands, runs, and decisions" and "Usage: tokens and cost". The build
   also lists `Specs (on the Board)`, `Runs (in History)` and `Decisions, the Ledger (in
   History)` as separate rows, which the design folds into History. Usage is missing.
3. **Terminal group.** The design has `New tab ⌘T`, `Split right ⌘D` and `Start an agent in
   this pane`. The build shows `New pane ⌘T` first. In this build ⌘T is "New pane" and a new
   tab is ⌘⇧N (`ui/src/lib/keymap.ts`), which disagrees with the design's chord.
4. **No Show group** (token use, cost today, machine load) is visible in the first screen.
   The list may continue below, so this is unverified past the fold.
5. The dialog sits about 75 px lower than the design's (top at y ≈ 150 against 75). Waiting
   rows have no `↵` hint on the selected row. The dimmed backdrop matches.
