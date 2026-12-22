# Feature Specification: The interface redrawn on shadcn/ui, with one sidebar and two themes

**Feature Branch**: `048-redesign-shadcn`
**Created**: 2026-11-14 (written against `b7f5fe6` on `wave-0-land-what-exists`, with 122 uncommitted paths in the tree)
**Status**: Built, and seen in the real window on a locked screen. See "State on 2026-12-22" for what is owed.
**Input**: Owner, 2026-11-14: `specs/048-redesign-shadcn/design/PROMPT.md` and the design pack beside it (`tervin-theme.css`, `tervin-logo.svg`, `tervin-icon-1024.png`, twelve screens in `screens/` as PNG and HTML). "A window where the terminal is the main thing and everything else is one step away. Replace the custom dark glass theme with shadcn/ui."

## Context

**What the brief asks, in one paragraph.** One sidebar (256px, a 64px icon rail below about 1000px) with Terminal, Board, Agents and Review, then Search and More at the foot; a fixed "waiting on you" slot at its top in a colour used for nothing else; no top bar, no status bar, no Overview; Specs folded into Board; Runs, Ledger and History folded into one History; Insights renamed Usage and Debug renamed Diagnostics; branch and directory in each pane's header; approvals answered inline in the pane; token use, cost, machine load and tool versions hidden until asked for; a light and a dark theme from shadcn tokens; stock shadcn components first and five custom ones (CommandCard, ApprovalCard, WaitingBlock, DiffView, StateGlyph). The Rust backend, PTY handling and xterm.js behaviour do not change except where the layout strictly needs it.

**What the tree has** (read on 2026-11-14; line numbers are from the working tree and a builder re-reads by symbol):

- **Stack.** React 19.2.8, Vite 8.2.2, TypeScript 6.0.3, Vitest 4.1.11, Zustand 5, `@xterm/xterm` 6.0.0, one root `package.json` (no `ui/package.json`, no workspace file), `pnpm@10.32.1`. No Tailwind, PostCSS config, Radix, Base UI, icon library, `clsx`, `components.json` or `@/` path alias. `vite.config.ts` has `plugins: [react()]` and two pages, `ui/index.html` and `ui/quick.html`.
- **Styling.** 9,161 lines of CSS under `ui/src`: `design/base.css` 4,932, `design/glow/glow.css` 3,418, `surfaces/terminal/terminal.css` 460, `design/fonts.css` 147, `surfaces/board/board.css` 96, `surfaces/history/history.css` 84, `components/launch.css` 24. Twenty-four components in `ui/src/design/glow/` with 28 test files. Three chromes (Glow, Graphite, Paper) in `ui/src/design/themes.ts`; `applyChrome` (`:2008`) writes 64 `--tervin-*` properties on the root. Fifteen terminal palettes plus up to 64 custom ones are a separate choice (`PALETTES`, `customThemes`), and `toXtermTheme` (`:2149`) takes the background from the chrome's well and the ANSI colours from the palette.
- **Surfaces.** `SURFACES` in `ui/src/App.tsx:333-362`, twelve entries of `{id, label, primary}`: primary are Terminal, Board, Agents, Specs, Review, Settings; under More are Overview, Runs, Insights, Ledger, History, Debug. The showing one is `WorkspaceState.surface` (`ui/src/lib/store.ts:1741`, default `"terminal"`, not persisted). No router. Terminal is static and a sibling of the one `Suspense` boundary (`App.tsx:1173-1182`, `:1208-1242`); Board is static inside it; the rest are `React.lazy`. `TAB_SURFACES` and the top bar's tab row, which `CLAUDE.md` still describes, are gone from the code (`App.tsx:317-321`).
- **Shell.** `ui/src/shell/Shell.tsx` draws `TopBar`, `SurfaceRail` (64 or 220) beside `<main>`, `KeyHintBar` and `ToastHost`. `TopBar.tsx` holds two hidden `role="status"` live regions (`:171-178` agent waiting, `:185-192` command finished elsewhere), `DefaultAgentChip`, `GitChip`, `TokenSparkline`, `HealthDot`, `Bell` and `Identity`. `StatusBar.tsx` (1,195 lines) is drawn only under the Terminal well (`surfaces/terminal/TerminalSurface.tsx:245`).
- **Terminal.** A command's card is xterm decorations (`ui/src/terminal/blockcards.ts:528`, `:829`) with a portalled `BlockHeader.tsx` that shows the command, the duration and a status word; no exit number, no folding. `PaneHead` (`ui/src/components/TerminalPane.tsx:5869-6235`) shows the pane name, cwd and facts. A pane may host a Thread (`Pane.threadId`, `store.ts`), and a Thread names its pane (`windowPaneId`). Beside the well sit a Threads column (`surfaces/terminal/ThreadsColumn.tsx`, 280px) and the graph dock (`surfaces/terminal/Dock.tsx`, 360px).
- **Approvals.** `ui/src/components/ApprovalSheet.tsx` is a modal dialog, counted by `overlayOpen()` (`store.ts:1621`) through `approvalSheetOpen`. It binds no answer key, and `no_chord_answers_a_pending_permission_request` (`ui/src/app.keybindings.dom.test.tsx:406`) holds that on purpose: `strings.ts` says a chord "would have to pick one without saying which". `ApprovalRequest` (`ui/src/lib/api.ts:452-489`) carries `action`, `cwd`, `host`, `thread_id`, `actor`, `risk` (with `reasons`, `matched_rule`, `enforceable`), `blast`, `reason`, `interceptable`, `holds_until`, `created_at`, `available_scopes`, `once_only`. It carries no pane id and no runtime name.
- **Keys.** `ui/src/lib/keymap.ts` binds ⌘1 Terminal, ⌘2 Board, ⌘3 Agents, ⌘4 Specs, ⌘5 Settings, ⌘6 Overview, ⌘7 Runs, ⌘8 Insights, ⌘9 Review, ⌘0 Ledger, ⇧⌘8 History, ⇧⌘9 Debug, ⌘, Settings, ⌘K palette globally and `terminal.clear` inside a pane, ⌘. `agent.stop`, ⌘↵ `composer.send` (composer scope), ⌘B `inspector.toggle`. Overrides are stored under `keybindings` and `keybindings.custom`.
- **Fonts.** Geist (400 to 700) and Geist Mono (400) from `@fontsource`, latin woff2, in `ui/src/design/fonts.css`. `fonts.test.ts:388` fails if `docs/DESIGN.md` names Inter or JetBrains Mono, and its build test counts every `url()` in the built CSS. The CSP in `crates/tervin-app/tauri.conf.json` allows `font-src 'self' data:` and no remote host.
- **Window.** `tauri.conf.json`: 1440 by 900, `minWidth` 1280, `minHeight` 760, `titleBarStyle: "Overlay"`, `backgroundColor: "#141514"`. No breakpoint logic exists in `ui/src` (`NARROW=860` was deleted, `App.tsx:483-498`).
- **Tests.** 366 test files under `ui/src`; about 95 name `design/glow`, `base.css`, `glow.css` or `design/themes` (a grep count, comment mentions included). `tests/e2e/baselines/` holds 14 PNGs named for Graphite and Paper. `.warden/requirements.yaml` cites design and shell tests by name, and `.warden/cuj/surfaces.yaml` clicks rail buttons by accessible name.

**What the tree decided before, that this spec reverses.** Each is named so the reversal is deliberate:

1. Three chromes with the terminal well dark under all of them (`chrome.test.ts`: `both_wells_are_dark_under_every_chrome_including_the_light_one`). The brief has two themes and a light terminal (`--terminal: #f8fafd`) with an "Always dark" choice.
2. Glass, gradient and glow as tokens every chrome fills. The brief: no glass, no decorative gradient, glow only on something running.
3. A type floor of 10.5px (`type-floor.test.ts`). The brief: 12px.
4. No chord answers an approval. The brief: ⌘↵ allows once and ⌘. denies.
5. ⌘K clears the terminal when a pane has the keyboard. The brief draws ⌘K beside Search.
6. A minimum window width of 1280. The brief draws a 900px window.
7. Quiet chrome, added today (`appearance.quietChrome`, default on). The brief's Readouts replace it.

**Related specs.** 006 (rules editing), 003 (question events), 011 (Overview and Insights), 013 (review in full), 016 (design parity), 035 (quick terminal), 036 (pane attention). This spec depends on none of them and says where a screen waits for one.

## User Scenarios & Testing

### User Story 1 - One sidebar, and the thing waiting on you is at its top (Priority: P1)

Screens: `Main.png`, `Approval.png`, `Narrow.png`, `Wide.png` (problem row).

**Independent Test**: `ui/src/shell/shell.dom.test.tsx`: `the_sidebar_is_the_only_navigation_and_names_four_places_search_and_more`, `the_waiting_slot_is_present_with_nothing_waiting_and_says_so`, `a_waiting_agent_is_listed_with_what_it_needs_and_a_click_goes_to_it`, `a_waiting_agent_is_announced_and_not_only_drawn`, `the_problem_row_is_absent_until_a_problem_exists`.

**Acceptance Scenarios**:

1. **Given** nothing is waiting, **Then** the slot is an outlined row with a check glyph reading "Nothing is waiting on you", and nothing on screen uses the attention colour.
2. **Given** one approval and one waiting Thread, **Then** the slot is a solid block reading "2 agents are waiting on you" with a pause glyph, one row per agent (name, kind, the command or the question), and a click on a row shows that pane or that Agents row.
3. **Given** the count changes, **Then** a `role="status"` region speaks the same sentence the slot draws (the region `TopBar.tsx:171-178` holds today).
4. **Given** the sidebar, **Then** it lists Terminal, Board, Agents, Review, then Search with its bound chord and More; More opens History, Usage, Diagnostics and Settings; the current place is marked once with `aria-current`.
5. **Given** the daemon is lost, a log error is unseen, or Blocks could not be placed, **Then** one row above Search says "1 problem" and the problem in words; with none, the row is absent.
6. **Given** any surface, **Then** no top bar and no status bar is drawn, and the window can still be dragged by the sidebar head and the tab strip.

### User Story 2 - The terminal: tabs, a pane header, command cards (Priority: P1)

Screens: `Main.png`, `TerminalSplit.png`.

**Independent Test**: `ui/src/app.panehead.dom.test.tsx`: `a_pane_header_names_its_folder_its_branch_and_what_its_agent_is_doing`, `a_branch_tervin_could_not_read_is_not_drawn`; `ui/src/terminal/blockcards.test.ts`: `a_finished_card_says_its_exit_in_a_glyph_and_a_word_and_its_duration`, `only_a_running_card_carries_the_live_border`; `tests/e2e/terminal-pane.e2e.ts` for real `vim` after the restyle.

**Acceptance Scenarios**:

1. **Given** a pane, **Then** its 34px header shows the folder folded to `~`, the branch with a branch glyph when Tervin read one, the agent and its state as glyph plus word when the pane hosts a Thread, and a Split button; in a split the focused pane's header carries a 2px primary line and the other panes add Close.
2. **Given** a finished command, **Then** its card header reads `$ command`, then `✓ exit 0` or `✕ exit 1` and the duration; a running one shows a spinner, "Running" and the elapsed time, and is the only card with the live border and, in the dark theme, the glow.
3. **Given** the terminal, **Then** its colours come from the terminal tokens and its font from the stored terminal font; in the dark theme no chrome surface is darker than it.
4. **Given** `vim`, `less` or a shell prompt, **Then** every key they received before the redesign still reaches them.

### User Story 3 - An approval is answered in the pane it concerns (Priority: P1)

**Corrected 2026-12-23 (#851).** A Thread Tervin launches is a child of the app on a pipe and has no pane, so its
request is the sheet's, the waiting slot's and the Agents surface's (AS5). An agent started in a pane by hand is
observed and sends Tervin no request. What is left for the card (AS1) is a launched session a person has continued by
hand in a pane, which Tervin matches by its session id. The first text read as if every launched Thread sat in a pane.

Screens: `Approval.png`, `ApprovalLight.png`, `Narrow.png`.

**Independent Test**: `ui/src/components/approvals.dom.test.tsx`: `plain_return_with_an_approval_pending_answers_nothing`, `cmd_return_allows_once_only_the_request_in_the_focused_pane`, `cmd_period_denies_it_and_does_not_stop_the_agent`, `a_request_tervin_cannot_stop_says_observed_and_offers_no_allow`, `an_expired_hold_does_not_offer_an_answer_that_would_not_reach_the_agent`, `a_request_with_no_pane_is_still_answerable`.

**Acceptance Scenarios**:

1. **Given** a pending request whose Thread sits in a pane, **Then** that pane draws a card with a 2px attention border: head "Agent is waiting for approval" with the agent and "waiting N min"; "Command `<agent>` wants to run" and the command in mono; "Why this was flagged" with Tervin's reason, the matching rule and an "Edit rule" link; "Agent's stated reason" with the agent's words and "Not verified by Tervin."; "Where" with the directory and the task; "Allow once ⌘↵", "Deny ⌘."; "Your answer is recorded in History."
2. **Given** the card is on screen, **When** Return is pressed, **Then** no request is answered.
3. **Given** the card's pane has the keyboard, **When** ⌘↵ is pressed, **Then** `rules_resolve` is called once with allow-once for that request and for no other.
4. **Given** the request is not interceptable, **Then** the head reads "Observed", the buttons are the acknowledgement the sheet offers today, and the words "Allow" and "approved" do not appear.
5. **Given** the request names no Thread or its Thread has no pane, **Then** it is answerable from the waiting slot and the Agents surface, and it is not drawn in a pane Tervin guessed.
6. **Given** the tab is not selected, **Then** its tab reads "`<name>` · waiting" with a pause glyph, and the pane header shows a "Waiting for approval" badge.

### User Story 4 - Board, with the spec on the card (Priority: P2)

Screen: `Board.png`.

**Independent Test**: `ui/src/surfaces/board/board.dom.test.tsx`: `every_stored_task_is_in_one_of_the_four_columns`, `a_card_with_a_spec_links_to_it_and_one_without_draws_no_link`, `an_unassigned_card_offers_assign_agent`, `a_card_says_its_agents_state_in_a_glyph_and_a_word`.

**Acceptance Scenarios**:

1. **Given** the tasks `task_list` returns, **Then** each appears once under To do, In progress, In review or Done, with the column's count beside its name and no bar.
2. **Given** a task with `spec_id`, **Then** its card has a "Spec" link that opens the spec view the Specs surface draws today; every spec `spec_list` returns is reachable.
3. **Given** a task with no Thread, **Then** the card reads "No agent" and offers "Assign agent", which opens today's launch flow.
4. **Given** a task whose agent waits, **Then** the card carries the attention badge with the pause or question glyph and the words.

### User Story 5 - Agents, grouped by who is waiting (Priority: P2)

Screens: `Agents.png`, `Wide.png`.

**Independent Test**: `ui/src/surfaces/agents/agents.dom.test.tsx`: `agents_are_grouped_as_waiting_running_and_finished`, `a_waiting_approval_is_answered_in_place`, `an_observed_agent_has_no_stop_button_and_says_why`, `the_pinned_panel_appears_only_when_eighty_columns_remain`.

**Acceptance Scenarios**:

1. **Given** Threads in several states, **Then** the surface has three groups, Waiting on you, Running and Finished, each with a count.
2. **Given** a waiting approval, **Then** its row offers Allow once, Deny and "Open in terminal".
3. **Given** an agent Tervin can see and cannot stop, **Then** its state reads "Observed" with an eye glyph, the row says "Tervin can see this agent's commands but cannot pause or stop them.", and no Stop button is drawn.
4. **Given** a window wide enough to keep 80 terminal columns, **When** the person pins the Agents panel, **Then** a 340px column beside the terminal lists the same agents and stays until unpinned.

### User Story 6 - Review: change sets and a diff (Priority: P2)

Screen: `Review.png`.

**Independent Test**: `ui/src/surfaces/review/review.dom.test.tsx`: `each_tree_with_changes_is_one_change_set`, `a_diff_line_says_added_or_removed_in_a_sign_and_not_only_a_colour`, `accept_file_applies_every_hunk_of_that_file_and_no_other`, `a_file_that_failed_to_apply_is_named_and_the_rest_are_counted`.

**Acceptance Scenarios**:

1. **Given** the project tree and kept Thread worktrees with changes, **Then** each is one change set on the left with its agent, file count and line counts.
2. **Given** a file, **Then** the diff shows old and new line numbers and a plus or minus sign per changed line, with "Reject file" and "Accept file".
3. **Given** a change set, **Then** "Reject all" and "Accept all N files" act on every file in it and report in words which files did not apply.
4. **Given** a test result Tervin recorded for that agent, **Then** it reads "Tests: 23 passed, 1 failed"; given none, the line is absent.

### User Story 7 - History: commands, runs and decisions in one place (Priority: P2)

No screen is drawn; the palette names it "History: commands, runs, and decisions".

**Independent Test**: `ui/src/surfaces/history/history.dom.test.tsx`: `history_has_three_views_and_each_reads_the_command_it_read_before`, `every_ledger_row_drawn_before_the_merge_is_drawn_after_it`.

**Acceptance Scenarios**:

1. **Given** History, **Then** three tabs, Commands, Runs and Decisions, draw what `blocks_query`, `run_list` with `run_trace`, and `ledger_recent` return.
2. **Given** an approval answered in a pane, **Then** it appears under Decisions with its gate word, and an observed command reads "observed".
3. **Given** the Ledger's seal check and prompt history search, **Then** each opens from the command palette.

### User Story 8 - Settings on one page, and Readouts (Priority: P2)

Screen: `Settings.png`.

**Independent Test**: `ui/src/surfaces/settings/settings.dom.test.tsx`: `settings_is_one_page_with_seven_sections_in_order`, `a_readout_is_absent_until_switched_on`, `a_tool_tervin_could_not_check_does_not_read_not_found`, `no_control_is_drawn_that_nothing_saves`.

**Acceptance Scenarios**:

1. **Given** Settings, **Then** one scrolling page (720px column) has Appearance, Approvals, Notifications, Readouts, Agent tools, Account and Advanced.
2. **Given** a new workspace, **Then** token use, cost, machine load and tool versions are drawn nowhere; switching one on draws it in the pane header of the agent it belongs to.
3. **Given** a person who had Quiet chrome off, **Then** the four readouts start on.
4. **Given** Approvals, **Then** the rules `rules_list` returns are listed with each rule's effect in words, and a line says agents started outside Tervin are "Observed only".

### User Story 9 - The command palette (Priority: P2)

Screen: `Palette.png`.

**Independent Test**: `ui/src/components/palette.dom.test.tsx`: `the_groups_are_waiting_on_you_go_to_terminal_and_show_in_that_order`, `a_row_shows_the_chord_the_person_actually_bound`, `every_feature_the_design_does_not_draw_has_a_row`.

**Acceptance Scenarios**:

1. **Given** ⌘K, **Then** a 600px dialog opens with the field "Type a command or search" and groups Waiting on you, Go to, Terminal, Show.
2. **Given** a waiting agent, **Then** the first row is "Answer `<agent>`: approve `<command>`"; Return on it shows the request and does not answer it.
3. **Given** the Show group, **Then** it offers token use for this pane, cost today and machine load whether or not the readouts are on.

### User Story 10 - Two themes (Priority: P2)

Screens: `Approval.png` against `ApprovalLight.png`.

**Independent Test**: `ui/src/design/theme.test.ts`: `every_token_holds_the_value_the_design_pack_gives_it`, `the_terminal_is_the_darkest_colour_the_dark_theme_writes`; `ui/src/app.themeswitch.dom.test.tsx`: `a_stored_chrome_becomes_the_theme_of_the_same_appearance`, `a_switch_changes_one_class_on_the_root_and_no_component`.

**Acceptance Scenarios**:

1. **Given** Theme set to System, Dark or Light, **Then** the root carries or drops `dark` and `color-scheme` follows.
2. **Given** a stored `chromeId` of `paper`, **Then** the first launch is Light; `glow` and `graphite` become Dark; `themeSync: true` becomes System; an unknown id becomes Dark and a notice says so.
3. **Given** Terminal colours set to "Always dark", **Then** the terminal uses the dark terminal tokens under the light theme.
4. **Given** a stored terminal palette or custom palette, **Then** it is still applied.

### User Story 11 - Narrow and wide (Priority: P3)

Screens: `Narrow.png`, `Wide.png`.

**Independent Test**: `tests/e2e/shell-width.e2e.ts`: `at_nine_hundred_the_sidebar_is_a_rail_and_nothing_scrolls_sideways`, `the_waiting_square_shows_the_count_and_has_the_sentence_as_its_name`.

**Acceptance Scenarios**:

1. **Given** a window under 1000px, **Then** the sidebar is a 64px rail of icons, each with its place as its accessible name, and the waiting slot is a 44 by 48 solid square with a pause glyph and the count.
2. **Given** 900px, **Then** the terminal still holds 80 columns at the default font.

### Edge Cases

- A pending request whose `holds_until` has passed: the card says the agent has stopped waiting and offers no Allow.
- Two requests for one pane: the oldest is drawn, the head says "1 more after this", and ⌘↵ answers only the one drawn.
- An approval arrives while the person is typing in that pane: focus does not move, and nothing typed answers it.
- A `once_only` request: only Allow once and Deny, as today (`approval.onceonly.dom.test.tsx`).
- A request that needs Touch ID (`approval.touchid.dom.test.tsx`): ⌘↵ starts the same prompt the button does.
- A pane whose directory is outside the project root: the header draws no branch rather than the project's.
- A stored key override for a surface that no longer exists (`surface.specs`): kept as an orphan, dispatches nothing, listed in Settings as today.
- A custom binding on ⌘4: reported by `Keymap.conflicts` against Review.
- Reduced motion: the spinner does not turn and "Running" still reads.
- The supervisor is lost: the pane keeps `SupervisorLostStrip` and the problem row says so; nothing says a process exited.
- The alternate screen: no card, header badge or approval card is drawn over it; a request arriving then is in the slot and on the tab.
- Tailwind's reset and the old stylesheets on screen together between phases: a surface not yet redrawn looks as it did.

## Requirements

### Functional Requirements

- **FR-001**: One navigation, a shadcn Sidebar at 256px that is a 64px rail below 1000px of window width. No top bar, no status bar.
- **FR-002**: `SURFACES` stays the one list and holds eight: Terminal, Board, Agents, Review (primary) and History, Usage, Diagnostics, Settings (under More). The sidebar, the palette, the keymap and every test read it.
- **FR-003**: A waiting slot is always present. Its text, the rail square, the tab marker, the pane badge and the palette's first group derive from one selector (`bellItems`, `ui/src/lib/store.ts:8336`), and a `role="status"` region announces it. The second live region, a command finished elsewhere, is kept.
- **FR-004**: The attention token is read only by the waiting slot, the rail square, the approval card, the waiting badge and the tab's pause glyph. A test holds the list of files.
- **FR-005**: A problem row is drawn only while a problem exists: a lost supervisor, unseen log errors, Blocks not placed or not drawn, a remote session disconnected.
- **FR-006**: Merged views read the same stored data through the same commands. No Tauri command is added, removed or reshaped by this spec, and `ipc.registered.test.ts` stays green without edits. No stored row, setting or file is deleted or rewritten except the appearance record's new `theme` and `readouts` fields.
- **FR-007**: Each pane header shows the pane's own directory and, when `git_status` answers for that directory, its branch. A branch Tervin did not read is not drawn.
- **FR-008**: A command card states its exit as glyph plus word and its duration. Under the default (Decision 1, Option A) cards remain xterm decorations and output is not folded.
- **FR-009**: An approval for a Thread in a pane (US3 says which those are) is drawn in that pane and takes no focus. Return never answers. ⌘↵ and ⌘. answer only the request drawn in the focused pane, only while it is interceptable and its hold has not expired. Every other scope the request offers stays reachable from the card.
- **FR-010**: "Observed" is the word wherever `interceptable` or `enforceable` is false. Such a row has no Allow and no Stop. Stop is drawn only where the Thread is live and its runtime declares `interrupt` supported, as today.
- **FR-011**: Token use, cost, machine load and tool versions are off by default, switched in Settings under Readouts, and reachable from the palette's Show group.
- **FR-012**: Two themes from `design/tervin-theme.css`, selected as System, Dark or Light. No component branches on the theme. No colour is written outside the theme file.
- **FR-013**: Terminal palettes, custom palettes, the terminal font and every other stored appearance field keep working.
- **FR-014**: Inter and JetBrains Mono are bundled in the application. No font, stylesheet or script is fetched from a network host, and the CSP is unchanged.
- **FR-015**: The logo SVG is drawn in the sidebar head and the app icons are regenerated from the 1024px PNG.
- **FR-016**: Rules the brief keeps, each with a test: no state by colour alone; no looping animation unless something is running; glow only on something running; no glass and no decorative gradient; the terminal the darkest surface in the dark theme; no text under 12px; `prefers-reduced-motion`; no bar with an invented end; no emoji, chat bubble or icon in a coloured circle.
- **FR-017**: Every load-bearing invariant in `CLAUDE.md` holds after every phase (plan.md, "Invariants").
- **FR-018**: A feature the design does not draw is still reachable, from the command palette at least, and nothing is deleted without the owner saying so.
- **FR-019**: After every phase the app runs and `pnpm exec vitest run --maxWorkers=4`, `pnpm typecheck` and `pnpm lint` pass, with `cargo test --workspace --no-fail-fast` where Rust, `tauri.conf.json` or the icons changed.
- **FR-020**: `CLAUDE.md`, `README.md`, `docs/DESIGN.md`, `docs/COMPONENTS.md`, `docs/ACCESSIBILITY.md`, `docs/INDICATION.md`, `.warden/` and the e2e baselines describe the new interface when the old one is removed, and the document tests that bind them move in the same commits.

### Key Entities

- **Surface**: `{id, label, primary}`; eight ids.
- **Waiting item**: agent name, kind (approval, question, plan), what it needs, where a click goes. Derived, never stored.
- **Problem**: a sentence and where a click goes. Derived.
- **Theme**: `system`, `dark` or `light`, stored in the appearance record; `terminalColours`: `follow` or `dark`.
- **Readouts**: four booleans in the appearance record.
- **Change set**: a tree with changes (the project or a kept worktree), named by its task or Thread. Derived from `thread_worktrees` and `git_diff`.

## Success Criteria

- **SC-001**: `ipc.registered.test.ts` passes at every phase gate with no edit to `generate_handler!` or to any command's arguments.
- **SC-002**: With one approval pending, no key sequence without Command answers it, in a DOM test and in the real window.
- **SC-003**: With nothing waiting, a scan of the rendered window finds the attention colour nowhere.
- **SC-004**: Every row `ledger_recent`, `run_list`, `blocks_query` and `spec_list` returned before the merges is drawn after them (fixture tests in each merged surface).
- **SC-005**: After the last phase `ui/src` contains no `--tervin-` property, no `design/glow` import, no `backdrop-filter` and no gradient outside the logo file.
- **SC-006**: `tests/e2e/terminal-pane.e2e.ts`, `pickers.e2e.ts`, `permission-gate.e2e.ts`, `reattach.e2e.ts` and `failure-modes.e2e.ts` pass unchanged in what they assert about behaviour.
- **SC-007**: At 900px the terminal holds 80 columns and no element is wider than the window.

## Assumptions

- shadcn's Base UI variant, Tailwind v4, React 19.2 and Vite 8 install and build together here. Unverified: nothing was installed while planning. T004 is the spike that proves it, with the fallback written in plan.md.
- Tailwind's cascade layers let the old stylesheets and the new utilities share a page for seven phases. Unverified until T004.
- `git_status(path)` answers for a pane's own directory. Unverified; the host is believed to confine it to the project.
- `ApprovalRequest.reason` is the agent's own stated reason and `risk.reasons` is Tervin's. Unverified; T046 reads the host before the card labels either.
- The design's agent names ("claude-1") are Thread names. A request names its Thread and not its runtime, so the runtime is joined through `thread_id`.
- The icon PNG has a transparent margin. Unverified (T012).
- One builder, working phases in order. Sizes in plan.md assume that.

## Decisions for the owner

Each has the default the plan builds on. Items 1 to 4 came with the commission; 5 to 16 were found while reading the code against the screens.

1. **Command cards.** A: restyle today's decorations; no folding, no "Show 41 more lines", no nested cards for an agent's steps. B: finished commands as DOM cards above a live xterm area, which is a rebuild of scrolling, selection and search. **Default: A.** B is its own later spec.
2. **Usage.** Insights was never built. **Default: Usage is listed under More and says it is not built.**
3. **Features with no place in the design**: the quick terminal, the graph dock, the Threads column, prompt history search, the Ledger's seal view. **Default: each opens from the palette; nothing is deleted.** The same default covers what the reading added to the list: the file explorer, the context inspector, saved commands, workflows, notebooks, triggers, connections, directory jump, paste history, the key reference, the palette editor and the key hint bar.
4. **Overview.** **Default: `ui/src/surfaces/overview/` (untracked) is deleted when the surface list changes.**
5. **Chords that answer an approval.** This reverses a tested decision. **Default: ⌘↵ and ⌘. as the brief says, bound in a new `approval` key context that exists only while the focused pane draws an answerable request; ⌘. is Deny there and Stop everywhere else.** Needs a plan and an adversarial review first.
6. **⌘K.** Today it clears the terminal when a pane has the keyboard. **Default: ⌘K opens the palette everywhere and `terminal.clear` moves to ⇧⌘K.** A stored override is kept.
7. **Surface chords.** **Default: ⌘1 to ⌘4 and ⌘, only. ⌘5 to ⌘0, ⇧⌘8 and ⇧⌘9 become unbound; History, Usage and Diagnostics have an action and no default chord.**
8. **Terminal palettes.** The design shows "Follow theme" and "Always dark" and no palette picker. **Default: the picker and custom palettes stay, as a row under Terminal colours; the theme's terminal tokens supply background, selection and card colours.**
9. **The light terminal.** Today the well is dark under every chrome. **Default: as designed, the terminal follows the theme.**
10. **Scopes beyond Allow once.** Today a request may also offer "for this task", "for this workspace", "edit and run" and "send to the queue". **Default: a "More" menu beside the two buttons holds whatever `available_scopes` offers.**
11. **Rule editing.** The design draws toggles, "Add rule" and a per-rule select; the host has `rules_list` and no command that saves a rule. **Default: the table is read-only and the controls are not drawn, until spec 006 lands.**
12. **Questions.** The design draws answer buttons for an agent's question; the host has no question event (spec 003). **Default: the row says "Waiting for an answer" and offers "Answer in terminal".**
13. **Account.** The design draws "Signed in as" and "Sign out"; Tervin has no account. **Default: the section shows the git identity `git_identity` returns, says where it came from, and has no Sign out.**
14. **Minimum window width.** **Default: `minWidth` drops from 1280 to 900 and `backgroundColor` becomes `#0d111c` in `tauri.conf.json`.** These two lines are the only host change the default plan makes.
15. **Default terminal font.** The stored stack starts with Nerd Fonts a prompt may need. **Default: the stored value is kept; bundled JetBrains Mono replaces the unbundled name in the stack, so it is what a machine without the others gets.**
16. **The menu-bar mark** is drawn in Rust (`crates/tervin-app/src/macos.rs:1246`) and is the old mark. **Default: left alone.**
17. **Specs with no task, and a plan awaiting approval.** **Default: Board gains a "Specs" view opened from the palette and from a card's link; a plan awaiting approval is a waiting item of kind "plan".**
18. **Accept and Reject.** **Default: Accept file stages every hunk of the file and Reject file reverts them (`git_apply_hunks`); per-hunk actions stay in the diff; the task verdict keeps its own bar.**

## State on 2026-12-22

US1 to US11's screens are built and the old design system is gone. Every screen in the pack was put beside the
real app at the pack's size in both themes; `seen.md`, "The real window, on a locked screen", has a line for each.

**Less than the stories say:**

- A command's card is made when it ends; a running one is drawn in the grid (Option A, 049 Q6). So there are no
  nested steps, and a fold shows ten lines.
- An approval from a launched Thread is a modal sheet and never the card in a pane: a launched Thread has no pane
  (US3, corrected 2026-12-23).
- An agent started outside Tervin has no row of its own on Agents.

**Not observed:** VoiceOver on any screen, reduced motion, dragging the window by the sidebar's head, macOS
changing its appearance under the System theme, the Dock icon and the built `.app`, the quick terminal, the
approval card in a pane with Return, ⌘↵ and ⌘., a profile from before the redesign, and any real agent.
