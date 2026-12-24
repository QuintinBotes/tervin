# Tervin v3, phase 2c: every existing surface re-composed. Implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every surface that exists today (Terminal, Agents, Review, Ledger, History, Debug, Settings, and Plan under Specs until phase 3) becomes one folder under `ui/src/surfaces/`, a composition of Glow components over one data hook, holding no business rule; the rules those components carried move into `ui/src/lib` hooks and helpers (one `time.ts`, one `changekind.ts`); the old classes and `Surface.tsx` retire as their last reader goes; the surfaces are code-split with `React.lazy` and the bundle evaluation is measured before and after.

**Architecture:** A surface folder holds `<Name>Surface.tsx` (JSX only, Glow components, no `api.*` call, no store action beyond what the hook returns), `use<Name>.ts` (the one hook: selectors, IPC calls, actions, derived words), `<name>.dom.test.tsx` (the surface's claims, mounted) and `use<Name>.test.ts` (the hook's rules against real store state and real `api` responses through the existing harness). `App.tsx`'s switch lazy-loads each folder. The Terminal surface is the design's three columns: Threads (280, collapsible), the well with its tab strip and composer and status bar, and the dock (360, collapsible) with the Graph and Timeline over observed data.

**Spec:** `docs/superpowers/specs/2026-09-01-tervin-v3-glow-design.md` sections 3 (the shape), 6 (the twelve surfaces and their honesty clauses), 13 (code-split); design prompt sections 6.2 (Terminal), 6.4 (Agents), 6.8 Changes tab, 6.9 to 6.12, 8 (graph and timeline); `Tervin.dc.html` lines 164 to 272 (Terminal) and 274 to 303 (the panel surfaces); the surfaces survey `docs/superpowers/plans/2026-09-02-v3-phase-2-surfaces-survey.md`.

## Global Constraints

As 2a's and 2b's, plus:
- **A surface holds no business rule.** Sorting, grouping, state words, deadline kinds, cost formatting, "observed" wording and honesty clauses live in the hook or in `ui/src/lib`; the survey's section D per component is the list to move. A reviewer finding a derivation inside a `*Surface.tsx` is a spec finding.
- **Every honesty clause of spec section 6 is a test**: Terminal's sparkline only where tokens are reported and the route always on screen; Agents' deadline kind per row and never averaged; Review's "Sends to github.com" (phase 7, not here); Ledger's wording test unchanged; History and Debug unchanged in behaviour.
- **State is a word beside its colour**, and the Pill carries it.
- **No test is deleted without its claim moving.** A test file that mounted an old component moves into the surface's folder and mounts the new one; the count of claims is not allowed to fall silently: each moved file's `it` names are listed in the task's commit message with where each went.

---

### Task 1: `lib/time.ts` and `lib/changekind.ts`, and the six formatters become one

Files: create `ui/src/lib/time.ts` (`formatElapsed(ms)` for a ticking clock, `formatDuration(ms)` for a completed measurement, `formatClock(iso, now)` for today-vs-date, `dayLabel`), `ui/src/lib/changekind.ts` (`markerFor(kind)`, the one table, with the GitPanel collision fixed and its test naming `untracked` and `unmerged` apart); tests; modify every caller in the survey's "duplicated formatters" list and the three `markerFor` copies. Commit: `One clock and one change marker, where there were six and three`.

### Task 2: Terminal: the three columns, the composer, the dock

Files: `ui/src/surfaces/terminal/TerminalSurface.tsx`, `ThreadsColumn.tsx` (Cards over `useThreads()`: avatar, name, `Pill`, current action, `Sparkline` where tokens, elapsed and rate in mono, deadline kind; click opens the tab, middle-click without focus, `beginReorderDrag` to reorder, context menu Pause/Kill/Rename/Copy context bundle/Open in new window; empty state per the design), `Composer.tsx` (from `ThreadPanel.tsx`'s composer: the Agent|Terminal pair, `@` autocomplete over live Threads, Send becomes Stop while a turn runs, inline model selector only where the adapter supports changing it, the terminal route fills the prompt and never submits), `Dock.tsx` (the design's dock: Graph header with Live pill, Auto-follow, Reset view, Threads|Roles; Graph over `useFleet()` which in phase 2 reads `s.threads` for nodes and reports no edges with the sentence "No handoffs recorded"; Timeline over the stored events of every Thread, replaying by re-rendering the graph as of the playhead), `useTerminalSurface.ts`, `useThreads.ts`, `useFleet.ts`; the well stays `TerminalPane` with the tab strip at 36 and the status bar from 2b beneath; tests moved from `agentdeck.*`, `threadpanel.*`, `threadpane.route`, `universal-input`; `docs/UNIVERSAL-INPUT.md` updated for the pair's new drawing. Commit: `Terminal is three columns: Threads, the well, and the dock`.

### Task 3: Agents: the inbox and the table

Files: `ui/src/surfaces/agents/AgentsSurface.tsx` (the Needs-your-answer inbox from `ApprovalInbox` as amber-edged rows with the deadline kind and the answer controls; then a `Table`: Agent, Role (from the profile until phase 3's roles), Spec (absent until phase 3, the column reads "no spec" honestly), Status Pill, Duration, Cost where reported, Isolation (Worktree or Shared from placement), Actions; default sort Waiting on you, Running, Done, Failed, then duration descending; filter bar; the tab badge counts waiting rows), `useAgents.ts` (the sort, the deadline kind from `answerStillReaches` and the request's runtime, the cost from the event walk in one place), tests moved from `agents.dom`, `approvalinbox.dom`, `approvals.dom`, `deck.tasks.dom` (background work stays in the Deck section at the foot as the spec says). Commit: `Agents is an inbox over a table, and a deadline is a kind`.

### Task 4: Review, Ledger, History, Debug

One task each for the four, same shape: Review's Changes tab in `Tabs` (the other seven tabs render `Empty` naming phase 7 until then), `DiffView` over `useChanges()`; Ledger over `Table` with `useLedger()` and the wording test unchanged; History's chips and `BlocksPanel` restyled (BlocksPanel stays a component for now: the Block card work is 2d's); Debug's panels over `Panel` and `Table`. Four commits.

### Task 5: Settings as the design draws it

Files: `ui/src/surfaces/settings/SettingsSurface.tsx` with a left sub-nav of the design's sections (Appearance, Model providers, Isolation defaults, Integrations, Policy, Team, Notifications, Board rules) mapped onto today's twelve sections where content exists and `Empty` naming the phase for the rest (Model providers and Isolation defaults phase 4, Integrations and Team phase 8, Board rules phase 6, Notifications' matrix phase 8 with today's macOS prefs shown); every `Field`, `Toggle`, `Select`, `Segmented` from Glow; the twenty-nine test files moved into the folder. Commit: `Settings is a surface with the design's sections`.

### Task 6: Code-split, measured

Files: `App.tsx`'s switch with `React.lazy` per surface folder and one `Suspense` boundary drawing nothing (a blank surface for one frame is honest; a spinner is a claim); Board (the `Empty` until phase 3) is the only surface in the first chunk; `tests/e2e/` bundle-evaluation marks per `PERFORMANCE.md`'s method before and after, five launches each; `docs/PERFORMANCE.md` row. Commit: `Surfaces load when opened, and the bundle's first evaluation is measured`.

### Task 7: Retire what nothing reads

`Surface.tsx`, `AgentDeck.tsx`, `ApprovalInbox.tsx`, `LedgerSurface.tsx`, `ReviewPanel.tsx`, `DebugSurface.tsx`, `HistorySurface.tsx`, `SettingsPanel.tsx` and every old class in `base.css` with no reader; `components/reachable.test.ts` and `tokens.test.ts` say what is left; `docs/COMPONENTS.md`'s old vocabulary section becomes a paragraph saying it was retired and where each rule went. Full suite. Commit: `The old surface vocabulary is retired, and the documents name where each rule went`.
