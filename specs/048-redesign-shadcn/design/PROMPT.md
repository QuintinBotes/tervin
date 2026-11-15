You are redesigning the interface of Tervin, a macOS desktop app (Rust, Tauri v2,
TypeScript, xterm.js). Tervin is a terminal for people who run AI coding agents. It
groups each command and its output into a card, shows what each agent is doing, and
asks the person before an agent runs anything risky, recording every answer.

Goal: a window where the terminal is the main thing and everything else is one step
away. Replace the custom dark glass theme with shadcn/ui.

## Before you write code
1. Read the front-end code and tell me the framework, styling setup, and how views
   and navigation are wired today.
2. If the front end is React, use shadcn/ui with Base UI primitives and Tailwind v4.
   If it is not React, stop and tell me which shadcn port fits before going further.
3. Propose a phased plan where the app still runs after every phase. Wait for my OK.

## Design inputs (in design/)
- tervin-theme.css: shadcn tokens for light and dark, plus Tervin additions
  (terminal, attention, success, live). Use these tokens; do not hardcode colours.
- tervin-logo.svg and tervin-icon-1024.png: the new logo. Use the SVG in the sidebar
  header and regenerate the app icons from the PNG with `tauri icon`.
- screens/: one PNG and one static HTML mockup per screen. Look at the PNGs first.
  Use the HTML for exact layout, spacing, wording, and which token goes where. The
  HTML is a mockup, not code to copy: its class names are shorthand, and its short
  token names are defined at the top of each file.
- Fonts: Inter for chrome (14px base, 12px minimum), JetBrains Mono 13px for terminal.

Screens in design/screens/:
- Main: terminal, one pane, nothing waiting.
- TerminalSplit: terminal, two panes.
- Approval and ApprovalLight: an agent waiting for approval, dark and light themes.
- Board, Agents, Review, Settings, and Palette (the command palette).
- Narrow: 900px window with the sidebar collapsed to an icon rail.
- Wide: 1600px window with the optional pinned Agents panel.
- Logo: the logo at each size, the wordmark, and the palette.

## Navigation: one sidebar, nothing else
- shadcn Sidebar, 256px wide, collapsing to a 64px icon rail below about 1000px.
- Permanent items: Terminal (Cmd+1), Board (Cmd+2), Agents (Cmd+3), Review (Cmd+4).
- Bottom: Search (Cmd+K, opens the command palette) and More.
- More contains History, Usage, Diagnostics, and Settings (Cmd+,).
- Remove the top bar, the bottom status bar, and Overview.
- Merge Specs into Board (a spec is a link on its task card). Merge Runs, Ledger,
  and History into one History view with commands, runs, and decisions. Rename
  Insights to Usage and Debug to Diagnostics. Merging views must not drop stored data.
- Git branch and working directory move into each terminal pane header.

## The "waiting on you" signal
- A fixed slot at the top of the sidebar, always present.
- Nothing waiting: a quiet outlined row, "Nothing is waiting on you".
- Something waiting: a solid block in the attention colour, "2 agents are waiting on
  you", listing each agent and what it needs. Clicking an item jumps to it.
- In the icon rail it becomes a solid square with a pause glyph and the count.
- The attention colour (neon magenta) is used for this and for nothing else.

## Screens
- Terminal: tab strip, one pane or a two-pane split. Each pane has a header (folder,
  branch, agent state, split button) and a stack of command cards (command, exit
  state as glyph plus word, duration, output, "Show N more lines").
- Approval: inline in the pane where the command would run. Header "Agent is waiting
  for approval" with agent name and wait time. Body: the command, "Why this was
  flagged" (the reason and the matching rule, with an Edit rule link), "Agent's
  stated reason" labelled "Not verified by Tervin", and where it runs. Buttons:
  Allow once (Cmd+Return) and Deny (Cmd+.). Footer: "Your answer is recorded in
  History."
- Board: columns To do, In progress, In review, Done. Cards show the task, repo, and
  the agent with its state. Unassigned cards have "Assign agent".
- Agents: grouped as Waiting on you, Running, and Finished. Waiting rows can be
  answered in place (Allow once, Deny, or the answer options for a question).
- Review: list of change sets on the left, diff on the right with line numbers and
  plus or minus signs, Accept file and Reject file per file, and Accept all and
  Reject all per change set. Show test results as "23 passed, 1 failed".
- Settings: one scrolling page with sections Appearance, Approvals (toggles plus a
  rules table), Notifications, Readouts, Agent tools, Account, and Advanced.
- Command palette: shadcn Command in a Dialog. Groups in this order: Waiting on you,
  Go to, Terminal, Show.

## Calm default
Token use, cost, machine load, and tool versions are hidden by default. They can be
turned on in Settings under Readouts or called from the command palette. Problems
appear as one row at the bottom of the sidebar, only when a problem exists.

## Rules the UI must keep
- The terminal is its own surface with its own tokens and is the darkest surface in
  the dark theme.
- Neon blue (primary) is for primary buttons, focus, and the active item. Glow is
  only for something running: spinners and the card of a live command. No glass and
  no decorative gradients.
- Never show state by colour alone; pair it with a glyph, shape, or word.
- No emoji, no chat bubbles, no icons in coloured circles.
- No looping animation unless something is running. Respect prefers-reduced-motion.
- No progress bars with a made-up end point. Show a count instead.
- Wording is plain and exact: "Agent is waiting for approval", "23 passed, 1 failed".
  Never "magical", "seamless", or "AI-powered".
- If Tervin can see something but cannot stop it, say "observed", never "approved".
  Agents started outside Tervin get an Observed state with no Stop button.

## Constraints
- Do not change the Rust backend, PTY handling, or xterm.js behaviour, except what
  the new layout strictly needs.
- Use stock shadcn components first: Sidebar, Resizable, Tabs, Command, Dialog,
  DropdownMenu, Tooltip, Button, Badge, Card, Switch, Select, ToggleGroup,
  ScrollArea, and Kbd. Build custom only for CommandCard, ApprovalCard,
  WaitingBlock, DiffView, and a StateGlyph that pairs icon and word.
- Work on a new branch. Run the typecheck, linter, and tests after each phase and
  fix what you break. Remove the old glass theme only in the final phase.
- Do not commit or push until I ask.
