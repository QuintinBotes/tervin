# The build beside the design: visible gaps

Each `screens-now/<Name>.png` was rendered by `pnpm screens` from commit `b860309` plus the
harness, and read beside `design/screens/<Name>.png`. Each list puts the most visible
difference first. Each item names the file that draws the thing. Where an item is a decision
recorded in the code rather than an oversight, it says so, because the fix there is a
conversation with the owner, not an edit.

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

## Every terminal screen (Main, TerminalSplit, Approval, ApprovalLight, Narrow, Wide, Palette)

These recur on every screen that shows the Terminal. They are listed once here, not seven
times.

1. **A toolbar row the design removed.** Above the panes there is a strip with a `>`
   collapse button, the tab strip, `⇧⌘E files`, "recording every line", "show inspector", an
   agent chip "claude-code | Claude Code" and a `<` button. The design has only the tabs at
   the very top of the window (y = 0), with nothing to their right. PROMPT.md says "Remove
   the top bar". The tabs and buttons are in `ui/src/App.tsx`. The right-hand chips are
   `ui/src/surfaces/terminal/Readouts.tsx` and `DefaultAgentChip.tsx`, mounted by
   `TerminalSurface.tsx`.
2. **A large composer under the panes.** "Describe a task…", Agent and Terminal toggle, the
   profile select, "Start Thread", "Share the project directory" and a paragraph. Together
   they take about 250 px of every terminal screen. The design has none of it. Main and
   TerminalSplit show only a one-line `❯ Message claude-1     esc to interrupt` inside the
   pane, and only when an agent is running. Approval has nothing at all. The composer is
   `ui/src/surfaces/terminal/Composer.tsx`.
3. **The well is inset and framed.** The terminal area starts about 22 px from the top and
   right edges and sits on a slightly lighter panel. The design's pane runs to the window
   edges with a single 1 px divider. See the layout in `TerminalSurface.tsx` and
   `ui/src/surfaces/terminal/terminal.css`.
4. **Cards sit at the top of the pane, not the bottom.** The design anchors the card stack
   to the bottom of the pane, with empty space above it, the way a terminal fills. The build
   draws the cards from the top and leaves the space below. This comes from the xterm buffer
   filling from row 0, in `ui/src/components/TerminalPane.tsx`.
5. **Command cards are cramped and touch each other.** The design's cards have about 12 px
   gaps between them, a 10 px corner, a 1 px border, and padded bodies with the output
   indented about 20 px from the card edge. The build's cards butt together. The output text
   starts at the card's left edge, outside the header's inset. The header band is about
   36 px against the design's 50 px. The body has no padding above or below. This is
   `ui/src/terminal/blockcards.ts` (row tints and the header decoration) and
   `ui/src/terminal/BlockHeader.tsx`. Note that `blockcards.ts` documents why a decoration
   cannot add vertical space, so the design's gaps and padding may need form C
   (`terminal/WellColumn.tsx`) rather than a CSS tweak.
6. **A timestamp on every output row.** "16:13:38" is drawn at the right of each output row.
   The design has none. This is a recorded owner decision (`paintRowTime` in
   `ui/src/terminal/blockcards.ts`, "the owner's decision of 2026-11-14"), so it needs an
   owner call, not a fix.
7. **The header reads in the wrong order and loses the dot.** The design has
   `✓ exit 0 · 0.1 s`, which is glyph, word, code, a middle dot, and the duration with a
   space before `s`. The build has `0.1s ✓ exit 0`, with the duration first, no separator
   and no space. Running cards show only "Running", without `claude-1 · Running · 3 min`.
   See `ui/src/terminal/BlockHeader.tsx`.
8. **Tabs are named "Shell", not by project.** The design's tabs read `shop-api` and
   `shop-web`, `shop-api · waiting`, and for a split `shop-api, shop-web`. The build's read
   `Shell`, `Shell · waiting` and `Shell ·2`, with a `[...]` glyph and a close `×` on the
   active tab. The design shows no close button and no glyph on an idle tab. The tab strip
   is in `ui/src/App.tsx`. The title comes from the pane's `title` (`makePane` in `App.tsx`)
   and not from its project.
9. **Pane header extras.** The build appends `↑1` (ahead count) to the branch and shows the
   agent as `claude-code · Running`, which is the runtime id. The design shows
   `claude-1 · Running`. In a half-width pane the build truncates `~/code/sho…` and
   `fix/checkou…` and cuts "Running" to "Ru". The design wraps instead. See
   `ui/src/design/tervin/PaneHeader.tsx`.
10. **Agent identity.** The design names agents `claude-1`, `codex-1` and `claude-2`.
    `ThreadView.title` in the store is the task title (`observeThread` in
    `ui/src/lib/store.ts`), so the waiting block, Board and Agents print "Fix flaky checkout
    test" or a runtime id ("claude-code", "codex") where the design prints the agent's name.
    Only the approval card's `actor` reaches the screen as `claude-1`. This is a data-model
    gap, not styling.
11. **Missing "Show N more lines" and "Show 6 earlier steps by claude-1".** Neither link is
    drawn. That follows from item 5's note in `blockcards.ts`, which says there is no
    collapse.
12. **Review count badge missing.** The design shows `Review   2` in the sidebar. The build
    shows no count. See `ui/src/shell/Sidebar.tsx`.
13. **Sidebar icons differ.** Board is drawn as `I'|` bars, not the design's two-rectangle
    columns glyph. Terminal is boxed in a square, where the design has a bare `>_`. See
    `ui/src/shell/nav-icons.ts`.

## Main

1. The toolbar row and composer, items 1 and 2 above, are the largest difference.
2. The second tab is "Shell", where the design has `shop-web` (item 8).
3. The cards are top-anchored and cramped, and their output has timestamps (items 4 to 6).
4. The design's agent card nests the agent's own command (`$ npm test -- checkout`,
   `allowed by your rule npm test*`, `Running · 6 s`) as an inner card. The build prints it
   as plain lines inside the claude card, with no nested header and no "allowed by your
   rule" note. See `ui/src/terminal/blockcards.ts`. Whether Tervin can attribute an agent's
   subcommand to a rule at all is a data question.
5. The `❯ Message claude-1    esc to interrupt` line inside the pane is absent. The
   full-width composer stands in for it (`Composer.tsx`).

## TerminalSplit

1. The toolbar row and the composer (items 1 and 2).
2. Tab label: `Shell ·2` against the design's `shop-api, shop-web`, and the design's second
   tab `docs` (item 8).
3. The left pane's header is truncated (`~/code/sho…`, `fix/checkou…`, "Ru"). The design
   keeps the full path and branch and wraps. See `PaneHeader.tsx`.
4. The right pane's cards sit at its top, with about 500 px empty below. The design puts
   them at the bottom (item 4).
5. The active-pane indicator is a 2 px accent line over the right pane's header. The design
   puts it over the left (focused) pane. Which pane has focus depends on the harness's split
   (the new pane takes focus), so this item is weak. The line itself matches.

## Approval

1. **The card's body has two columns, not three.** The design has "Why this was flagged",
   "Agent's stated reason" with the quote and "Not verified by Tervin.", and "Where" with the
   task name. The build has no stated-reason column, because `api.ApprovalRequest` has no
   field for it (see the fixture note in `ui/src/screens.tsx`). It also has no "Task: Fix
   flaky checkout test" line. See `ui/src/design/tervin/ApprovalCard.tsx`. The missing
   column is a data gap first.
2. **Button copy and set.** The design has `Allow once ⌘↵` and `Deny ⌘.` with kbd chips.
   The build has `Allow once`, `Don't run it` and `More answers ▾`, with no kbd chips. The
   chords are deliberately unbound (see the header of `app.approval.inline.dom.test.tsx`).
   The wording is `ApprovalCard.tsx` with `ui/src/lib/strings.ts`.
3. **Rule line.** The design has "Matches your rule `git push --force*`, set to Ask every
   time. Edit rule", with the rule in mono and a link. The build has "Matches your rule git
   push --force*." in body font, with no setting and no link. See `ApprovalCard.tsx`.
4. **Waiting block items.** The design has `claude-1 · approval` / `git push
   --force-with-lease` and `codex-1 · question` / `Which migration runs first?`. The build
   has "Fix flaky checkout test · approval" (wrapping to two lines) with the command
   truncated "origin …", and "Migrate orders.status to enum · question" / "awaiting input".
   Item 10 covers the naming. The question text has no source. See
   `ui/src/design/tervin/WaitingBlock.tsx` and `waitingItems` in `ui/src/lib/store.ts`.
5. The item cards in the waiting block are a darker magenta than the design's light pink
   (`#ff9ad5`-like) panels with dark text. See the tokens in `WaitingBlock.tsx`.
6. The status line reads "claude-1 is paused until you answer. Typing in this pane is held
   until you answer." The design stops after the first sentence (`ui/src/lib/strings.ts`).
7. The pause glyph is an outlined double bar in the build. The design uses two thin solid
   bars. See `StateGlyph.tsx`.

## ApprovalLight

1. **Finished output rows are black bars with dark text.** Every output row of a finished
   card is painted near-black under dark-grey text, so it cannot be read. The design has
   white rows with dark text. This was observed with the theme set before the workspace
   mounted, so it is not a theme switch leaving stale colours. The row tint in
   `ui/src/terminal/blockcards.ts` takes a dark colour under the light theme. This was seen
   under the DOM renderer and not checked under WebGL.
2. **The toolbar and composer are present (items 1 and 2).** In light they are white
   panels, which makes them more prominent than in dark.
3. **The Agent toggle is indigo-violet, not the design's blue.** The design's primary in
   light is `#0a5ce6`-like blue, and "Allow once" matches it. The composer's Agent segment
   uses a violet, as in the dark gradient. See `Composer.tsx`.
4. The other Approval items apply. The light waiting block and approval card colours match
   the design closely.

## Board

1. **Raw status words on every card.** `ready_for_agent`, `in_progress`, `in_review` and
   `done` are drawn as badges. The design has none. `STATUS_WORD` in
   `ui/src/surfaces/board/useBoard.ts` maps these to `null`, meaning "no word", but line 764
   reads `STATUS_WORD[task.status] ?? task.status`, which falls back to the raw id. That
   looks like a bug, not a styling gap.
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

## Narrow (900 px)

1. The icon rail and its waiting square (pause glyph plus count) match the design well.
2. Items 1 and 2 apply and hurt more here. At 900 px the toolbar truncates
   ("recording e…") and the composer takes the bottom 26 % of the window. The design has no
   composer.
3. The tab strip starts after the rail with a `>` button. The design's tabs start at the
   rail edge. See `App.tsx`.
4. The approval card items from Approval apply (two columns, button copy, rule line).
5. The logo tile in the rail is a dark rounded square in the build. The design shows the
   cyan `T` on a dark square of the same size, which is close. The only difference is the
   rail's top padding, which is smaller in the build.

## Wide (1600 px)

1. **The agents panel is on the wrong side and is a different component.** The design pins
   "Agents · Pinned ×" as a right-hand column of compact cards: `◌ Running  claude-1`, the
   task, and the current command, with Observed and Finished variants and "Review changes".
   The build opens the old "THREADS 5" column on the left, between the sidebar and the
   terminal. It has a filter box, `WORKING · 4` and `DONE · 1` groups, uppercase state
   badges (`EXECUTING`, `EDITING`), "can be stopped", "no tokens reported / not reported",
   and a teal glow around every card. See `ui/src/surfaces/terminal/ThreadsColumn.tsx` and
   its placement in `TerminalSurface.tsx`.
2. **The glow on idle cards** in that column breaks the rule that glow is only for something
   running. Every card glows, including the completed one. See `ThreadsColumn.tsx` and its
   CSS.
3. **No problem row** ("1 problem  MCP server "github" is disconnected") above Search. The
   fixtures report no problem, so this is not a gap in the build. It is noted so the next
   run adds a problem fixture.
4. Items 1 to 9 apply to the two panes, which here show the same truncation as TerminalSplit.
