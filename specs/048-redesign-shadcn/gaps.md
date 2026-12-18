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
- **`Nested` has no design PNG.** It is Main's pane after `claude` finished, the one place the
  nested agent commands of spec 049 are seen in a browser. It is not a comparison.
- **Not rendered:** Logo. It is a brand sheet, not a screen of the app.

## Every terminal screen (Main, TerminalSplit, Approval, ApprovalLight, Narrow, Wide)

Closed by the terminal pass: the extra band (files, recording note, inspector, agent chip,
chevrons), the 250px composer, the inset well, top-anchored cards, the per-row timestamp, the
header order, tabs named "Shell", the `·2` suffix, the resting `[ ]` glyph and the close mark on
the selected tab, and the black output rows under the light theme. What remains:

1. **Closed by spec 049 for finished commands; the running command is still form A.** A
   finished command is now a DOM card above the prompt (`design/tervin/CommandCard.tsx`,
   `terminal/HistoryColumn.tsx`): 10px between cards, a 1px border on four sides, an 8px
   corner, a header band padded 6px 12px with the command, the glyph, `exit N` and the
   duration, and a body padded 8px 12px. Read beside `Main.png`, `Approval.png` and
   `ApprovalLight.png` on 2026-11-15, the finished cards match in spacing, padding and the
   header line. What remains: the *running* command (`claude "fix the flaky checkout test"` on
   Main) is still form A's decorations in the grid, because it is the agent's own interface and
   cannot be DOM while it runs (spec 049, Q6). The design draws it as a live DOM card.
2. **"Show 41 more lines" is drawn; "Show 6 earlier steps by claude-1" is not.** A finished
   card longer than four lines (the design's fold, recorded as the default taken for spec Q1)
   shows its last four and the control. The earlier-steps link folds a Thread's steps, which are
   Thread events and not terminal output; spec 049 does not draw them.
3. **The agent's own command is counted, not nested, while the agent runs.** The pane header
   says "claude-code · Running · 1 command running". When the `claude` command finishes, its
   card nests the agent's commands (`terminal/nesting.ts`: the Thread bound to the pane and a
   start inside the command's interval, never command text), each saying the agent ran it and
   that its output is an excerpt. Main's design shows the nesting inside a running card, which
   spec Q6 refuses. "allowed by your rule npm test*" is not drawn: `command.*` events carry no
   `tool_use_id`, so no record ties a command to a rule (spec 049 T050, blocked on data).
4. **Agent names.** The design says `claude-1`; the build says the runtime id (`claude-code`)
   in the pane header and the Thread's title elsewhere. `ThreadView` has no agent name. A data
   gap, not styling.
5. **The composer line is drawn when no agent runs, and reads "Describe a task for a new
   agent".** The design draws the line only beside a running agent, and draws none on
   Approval. It stays so the launcher has a door on screen; it is one 40px line.
6. **Closed (T052): `esc to interrupt`** is drawn where the runtime declares a turn can be
   interrupted, and Escape in the native composer interrupts it. In the vim and emacs modes the
   hint names ⌘. instead, and Stop stays beside it for a pointer.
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

Re-read after the fidelity pass. The design's "Agents · Pinned ×" panel is drawn at the
Terminal's right (`PinnedAgentsPanel` in `design/tervin/Agents.tsx`, read through
`surfaces/agents/PinnedAgents.tsx` from `useAgents()`, the Agents surface's own hook). It is
optional and off by default: the palette's "Show the pinned Agents panel" opens it (store flag
`agentsPanelOpen`) and its close mark shuts it. The Threads column is no longer the Wide
screen's default; the palette's "Show the Threads column" still opens it. Its "can be stopped"
under a completed Thread is fixed (the Agents commit). What remains:

1. **Agent names are runtime ids** (`claude-code`, `codex`, `observed`) where the design has
   `claude-1`, `claude-2`, `codex-1`, `aider`. Shared item 4.
2. **The activity line is the state word** ("Editing", "Reading") where the design names the
   command or file (`npm test -- checkout`, `Editing src/cart/CartSummary.tsx`). No event in
   the fixture carries it, and the build has no "current command" field per Thread.
3. **The first card reads Observed** because the harness attaches that Thread to a pane, which
   is how the store marks an agent started outside Tervin; the aider card reads Running with
   runtime `observed`. Harness, as in the Board and Agents notes.
4. **The finished card has no "Finished 14:05 · 9 files changed · 23 passed, 1 failed" and no
   Review changes** in the harness: the time, files and tests are data gaps (Agents 3), and
   Review changes is offered only where Tervin gave the agent a worktree, which the fixture's
   Threads do not have.
5. **The panel takes 336px from the well without the inspector's arithmetic** (`columns.test.ts`
   knows nothing of it). It is off unless asked for; the window's widths with it open were not
   measured.
6. **No problem row** above Search: the fixtures report no problem.

## Board

Re-read after the fidelity pass. The "Not built yet" panel, the task keys and the resting
`⋮` menus are gone from the cards. What remains, and why:

1. **The header keeps the `Tasks | Specs` toggle where the design has "+ New task".** Not a
   styling gap. No form files a Task by hand: Tasks arrive when a plan is approved under
   Specs. A "New task" button that only switched to Specs would not do what it says, so the
   toggle, which is the real route, stays.
2. **Agent names.** The design has `claude-1`, `codex-1`, `claude-2`; the build names the
   profile, else the runtime id (`claude-code`, `codex`). `ThreadView` has no per-agent
   name. A data gap, shared with the terminal screens (item 4 there).
3. **The in-review cards** draw `claude-code · ✓ Finished` where the design has `claude-3 ·
   9 files changed` and `✗ 23 passed, 1 failed`; the aider card draws `observed · Running`
   where the design has an eye and `aider · Observed` (harness: the fixture has no observed
   agent).
4. **Done cards say `✓ Done`, never "Accepted yesterday".** A Task can reach Done from In
   progress without a verdict (`status.rs`), so "Accepted" would be false for some cards,
   and it records when it last changed rather than when a verdict was given, so there is no
   date to print.
5. **The task key and the menu are not gone, only out of sight.** The key is read by a
   screen reader after the repo and named by the delete dialog; the `⋮` menu is laid over
   the card's top right corner and drawn under the pointer, under the keyboard, or while
   open (`ui/src/design/tervin/Board.tsx`).

### What the board does not draw (ruling R10)

These were a panel at the foot of the board until the fidelity pass. The design draws no
such panel, so they are named here; `board.dom.test.tsx` reads this list. None is a styling
gap.

- **New task.** Tasks arrive on this board when a plan is approved under Specs. There is no
  form here that files one by hand yet.
- **Files changed and test results on a card.** Nothing this board reads counts the files a
  Task changed or the tests it ran. Review shows both for the change set.
- **When a card was accepted.** A Task records when it last changed and not when its verdict
  was given, so a Done card says Done and gives no date.
- **Agents started outside Tervin.** No command lists an agent Tervin did not start, so a
  card only names an agent running in a Thread this window holds.

## Agents

Re-read after the fidelity pass. Gone from the screen: "2 of 5 agents need you", "1 decision
waiting on you · ordered by what they reach", "Tervin found no paths here…", "can be stopped",
"waits for your answer", the dim Detail and the sheet sentence beside it, the resting `⋮`, and
"not recorded" in the running rows. Each is still said where it is news (a gate Tervin cannot
hold, a hook's deadline, a known reach, Detail on the one request the sheet shows) and is
otherwise left for a screen reader or a title. The header reads `claude-1  Claude Code ·
shop-api` and `waiting 2 min`; "Start agent" has its `+`; the flag sentence is lower-case. What
remains:

1. **The question card.** The design shows the question and two answer buttons in mono. The
   build says "Tervin receives no question event from an agent, so it cannot draw the answers
   here" and offers "Answer in terminal". A data gap the copy states (spec 003), not styling.
2. **No branch in the header line** (`fix/checkout-retry`). A Thread carries no branch. A
   data gap.
3. **Running rows.** No `Editing src/cart/CartSummary.tsx` (the state word only: no event
   names the file being edited), no `6 files changed` (nothing counts them per Thread), and
   no Stop in the harness: Stop is drawn where the runtime declares a turn can be interrupted,
   and the fixture's Threads are observed ones with no capabilities. No repo on the rows: an
   observed Thread's `cwd` is not kept by `observeThread` (harness and data gap).
4. **The aider row** reads `observed` / `aider` / Running: the fixture cannot model an agent
   started outside Tervin (see the harness notes). Agent names are runtime ids (shared item 4).
5. **Deny reads "Don't run it"**, the approval card's word everywhere in the build (see
   Approval item 2).
6. **The composer under the groups** (Agent/Terminal, profile picker, "Share the project
   directory", the prompt box) is not in the design. It is how a reply reaches the selected
   agent from this surface, and stays.

## Review

Re-read after the fidelity pass. The Repository column is no longer in Review's default
layout: the palette's "Show the repository beside Review" opens it (store flag
`repositoryColumnOpen`), the way it opens the Terminal surface's undrawn columns. The change-set
list now sits beside the sidebar, the file header is one row with Reject file and Accept file at
the right, Accept all is at the top right, the diff grows to its longest line and scrolls inside
its box, file names no longer wrap, and Not reviewed is the word alone. The verdict bar is drawn
only while a Task waits for a verdict; otherwise it is screen-reader text and the header's
Refresh reads verdicts again too. What remains:

1. **The header keeps `Refresh`.** Not a styling gap: nothing watches a worktree, so a change
   an agent makes after the read is not on screen until something reads again.
2. **Change sets are named by branch in the harness** (`refactor/payment-session`, no
   `claude-3`). `useChanges` names a set by the Task awaiting a verdict on that worktree, else
   the Thread Tervin placed there, else the branch; the fixture has neither link. Harness and
   data, not styling.
3. **No tests line** ("✗ Tests: 23 passed, 1 failed  Show failed test"). It is drawn from the
   newest Block with test results in the set's Thread; the fixture gives no Thread, so no Block.
4. **"All inside the agent's own copy of the repo."** under the meta line, and "changed by
   Claude Code" in the file header, are not in the design. Each says where the files are and
   who changed them, and is one short line; they stay. The attribution's long form is the
   title on "changed by" and screen-reader text.
5. "1 change set" against the design's 2: the fixture has one worktree.

## Settings

Re-read after the fidelity pass. Was 5354 px tall (11164 px of capture at 2x before the pass);
now 2378 px against the design's 2006, every setting still on the page. What changed: the old
Appearance controls (palettes, font, size, cursor, scrollback, ligatures, renderer, session,
paste history, accessibility, layout, prompt editing) are folded under one row, "Terminal font
and more"; How much Tervin explains, Clipboard writes, Policy rules and the Audit log are folded
under "More approval settings"; Advanced's seven groups are folded under "More advanced
settings". The folds are native `details`, so their contents stay mounted and read from the host
when they did. The rules table draws each rule as its pattern in mono and its effect in a word,
read only, with the rule's name only where it says more than the pattern. The page now carries
`.tv`, so its borders are the theme's `--border` rather than the old chrome's bright line. The
segmented controls are flat at this commit; the gradient the first pass saw is not in this
render. What remains:

1. **Notifications are the host's four rows**, each with its Partly badge and "Nobody has
   observed one from the built app.", where the design has three switches (macOS
   notification, Count on the Dock icon, Sound). Not a styling gap: these are the rows
   `macos.rs` reports, and the badge is the honesty rule. This is most of the remaining
   height.
2. **No Approvals category switches** (deleting outside the project, force push, installing
   packages, sudo, network). Nothing in the rules engine is keyed on those categories as
   switches. A data gap.
3. **No `+ Add rule` and no effect Select.** Nothing in this build saves a rule (spec 006);
   the row says so ("Tervin cannot add or change a rule from here yet").
4. **No Account section.** Tervin has no account. Not a styling gap.
5. **"Terminal font and more" is a fold, not the design's "JetBrains Mono, 13 px" select.**
   The font picker inside it is the old one, with a Nerd Font list and a preview.
6. **Gemini CLI has no Locate.** Nothing in this build points Tervin at a binary by hand.
7. Extra rows the design does not have: Terminal profiles, Triggers, Agents, Bridge. Each is
   one closed row.
8. The harness now answers `macos_status`, `notification_settings` and `agents_discovery`
   from fixtures (the host's own notification rows, verbatim; the design's three tools).

## Palette

Re-read after the fidelity pass. Untyped, the palette is the design's menu: a glyph per row in
place of the category column (the category is screen-reader text; the attention glyph on
waiting rows is `StateGlyph`'s `WaitingGlyph`), the places under their own names, History
named "History: commands, runs, and decisions", Specs, Runs and Decisions found by typing
rather than listed, the Terminal and Show groups three rows each so all four groups are on
screen, `↵` on the selected row, and the dialog at 6vh (design: about 6vh; it was 12vh). Once
something is typed the category column returns, because results of every kind are mixed there,
and a place is "Go to Board" again, so a search for "go to" still finds it. What remains:

1. **Waiting rows name the Thread's title** ("Answer Fix flaky checkout test: approve …") where
   the design says `claude-1`, and the question row says "awaiting input" where the design
   has the question. Agent names and question text are data gaps (shared item 4; Agents 1).
2. **Terminal group: `New tab ⌘T`, `Split right ⌘D`, `New Thread ⇧⌘I`** where the design has
   `New tab ⌘T`, `Split right ⌘D`, `Start an agent in this pane`. The first two match since spec
   051 (2026-11-16) put New tab on ⌘T and gave the palette a New tab row; until then ⌘T was New
   pane, and this item said ⇧⌘N made a pane too, which a fix had already made untrue when it was
   written. What remains is the third row: a new Thread starts on Agents rather than in a pane.
   Behaviour, not styling.
3. **No Usage row.** Usage is not built, and the owner's decision is that nothing offers it
   until it is.
4. **"Cost reported in this window"** where the design says "Cost today": Tervin keeps no
   per-day cost, so "today" would be a claim it cannot make.
