# Tervin v3, Glow: the Claude Design prompt, second edition

Paste everything below the rule into Claude Design. It replaces the first edition and
the earlier Paper Chrome brief in full. Every difference from the "Full Design &
Engineering Specification v3" is a decision made on 2026-09-01 and is stated where it
applies. The rule behind this edition: **everything the specification describes is
built.** Where a number in the specification had no honest source, the same feature is
drawn in the most honest form it can take, and nothing is dropped.

---

## 0. The reference screenshots are the visual authority

Six screenshots are attached with this prompt. **Match their visual language exactly**:
the near-black ground, the frosted glass panels, the thin cyan-to-violet gradient
borders on live elements, the state-coloured pills with their dots, the sparklines, the
node cards in the graph, the timeline scrubber, the rail and top bar proportions, the
type sizes and weights. Do not reinterpret the look, soften it, or bring in any other
style. **Where a screenshot and this document disagree, this document wins. Where this
document is silent, the screenshot wins.** Every disagreement is listed here, by
screenshot, so nothing else needs to change.

**Reference A, the Terminal screenshot** (Threads list at left, terminal well with agent
blocks in the centre, orchestration graph and execution timeline at right). The
authority for glass, gradient borders, sparklines, thread cards, block accent bars, the
graph's node cards and dashed handoff edges, the timeline, and the status bar. Changes:

- The five-icon rail becomes the twelve-item rail of section 5, and the tab row of five
  is added to the top bar.
- The avatar at top right becomes the git identity and project of section 5, and a bell
  with a badge sits beside it.
- The composer under the well gains the Agent | Terminal pressed pair; its placeholder
  restates the route.
- The graph header gains the Threads | Roles view switch; the timeline gains the Live
  or Scrubbed indicator.
- The status bar gains the isolation indicator and the agents' share on hover.
- A thread card's sparkline appears only where the runtime reports tokens, so one card
  in the column is drawn without it.

**Reference B, the Board screenshot** (stat chips, three columns of cards with progress
bars, the role-ring graph, the timeline). The authority for the stats strip, the columns,
the card anatomy, the count pills, the ghost add buttons, and the dock. Changes:

- "Arjun Mehta, Owner" becomes the git identity and project. "System Healthy" becomes
  the health dot whose tooltip names the daemon state.
- The eight-item rail becomes the twelve-item rail; the five tabs stay.
- The percentage on every card is criteria met over criteria written, and a card with
  no criteria has no bar. Keep the bar exactly as drawn otherwise.
- The "waiting" pill reads "Waiting on you" and names the deadline kind.
- The role-ring graph is the Roles view, and its edges are observed handoffs summed by
  role rather than the drawn cycle; a role pair with no handoff between them has no
  edge.
- The stats strip gains the two configurable chips, Cost this week and Average cycle
  time.

**Reference C, the Agent Threads screenshot** (terminal with a plan being orchestrated,
Agent Threads column with role rows, the "2 waiting on you" pill). The authority for the
waiting-on-you pill, the role rows, and the runtime block summary with its Summary and
Artifacts table. Changes:

- The rail becomes the twelve; the sun and gear at the rail's foot stay as the chrome
  and Settings controls.
- The orchestration shown in the block, six agents dispatched from a plan, is the plan
  gate: the proposed task list appears on the Specs surface for approval before any
  agent is launched, and the block then shows the dispatch as it happens.

**Reference D, the Start Agent Run modal screenshot.** The authority for the modal's
geometry, the model list with provider names, the segmented isolation control, the
toggle row, the gradient Launch button and the cost line. Changes:

- Every model row carries its runtime at the right, and a row whose runtime is absent
  is greyed with the reason. A line under the field names the runtime once chosen.
- The isolation segments say their unmet need on their face, and a mounts line appears
  under the control for Container and gVisor.
- "Estimated cost per run: $0.42 est." becomes "Estimated cost" with the amount and its
  basis on hover, or "No run history yet in this role".
- The role row shows its default mode in muted text.

**References E and F, the two Nexus concept screenshots** (the terminal with the Agent
Runs column and the phased agent run block; Mission Control with the review and merge
queue and the inline diff). Use these for three things only: the phased run block with
Plan, Execute and Test, which is the shape of the Runs trace; the Agent Runs cards with
cost and tokens, which is the shape of the Runs list; and the review queue with an
inline diff and an Approve and Request Changes pair, which is the shape of the verdict
bar. Everything else in them, the name, the "Pro Plan", the GPT chip, the Cockpit and
Flows and Reports navigation, is superseded by this document.

**The two flat Paper Chrome screenshots** are not visual references. They record the
interaction model that carries forward, the seven surfaces and the approval banner
above a diff in Review, and nothing of their look.

## 1. What you are designing

**Tervin** is an agentic development environment for a developer running several coding
agents at once on a real codebase, on macOS. A Rust and Tauri desktop app with a React
interface. It is not a terminal with AI in it and not an IDE with a chat panel. **The
unit of work is a delegated task.** The developer writes a spec, dispatches Tasks under it
to agents, watches them run, and decides whether to accept what came back.

The problem it solves: at three or more concurrent agents you cannot remember what any of
them did. Tervin watched all of them and kept the receipts: the spec, the plan, the files
read, the commands run and their exit codes, the tests, the approvals, the refusals, and
what it could only observe.

**Primarily one developer, with an optional accounts layer.** The app runs fully with no
sign-in. A Team section in Settings offers single sign-on, SCIM provisioning and a role
table, and until an identity provider has been connected and a sign-in observed, every
screen in that section says so in words. The top bar's identity is the git identity and
the current project, not an account.

## 2. The visual system: three chromes, Glow by default

Glow is the default chrome. Paper (light, flat) and Graphite (dark, flat) remain
selectable in Settings. **Design everything in Glow.** A component never branches on the
chrome; only tokens do, so the flat chromes will render the same layouts with blur,
gradient and glow tokens set to none. Draw the two flat chromes only where deliverable
14 asks.

### 2.1 Colour tokens

| Token | Value | Usage |
|---|---|---|
| `--tervin-glow-bg` | `#0A0B0F` | App background |
| `--tervin-glow-panel` | `rgba(18, 19, 26, 0.72)` | Glass panel fill, with `backdrop-filter: blur(20px) saturate(1.2)` |
| `--tervin-glow-panel-border` | `rgba(255, 255, 255, 0.08)` | Idle panel border |
| `--tervin-glow-well` | `#0D0E14` | Terminal grid background |
| `--tervin-glow-well-alt` | `#050506` | Alt-screen well. The darkest value in the theme, no exceptions |
| `--tervin-glow-ink` | `#F2F3F7` | Primary text |
| `--tervin-glow-ink-2` | `#B8BAC6` | Secondary text |
| `--tervin-glow-muted` | `#7C7E8C` | Labels, metadata |
| `--tervin-glow-cyan` | `#22D3EE` | Primary gradient stop, running and live |
| `--tervin-glow-violet` | `#8B5CF6` | Secondary gradient stop, focus and selection |
| `--tervin-glow-gradient` | `linear-gradient(135deg, #22D3EE 0%, #8B5CF6 100%)` | Active underline, primary buttons, active node rings |
| `--tervin-glow-green` | `#4ADE80` | Passing, done, approved |
| `--tervin-glow-amber` | `#F5B860` | Waiting, pending |
| `--tervin-glow-red` | `#F0716B` | Failed, blocked, destructive |
| `--tervin-glow-shadow-cyan` | `0 0 24px rgba(34,211,238,0.35)` | Glow for running elements |
| `--tervin-glow-shadow-violet` | `0 0 24px rgba(139,92,246,0.35)` | Glow for selected and focused elements |
| `--tervin-glow-shadow-amber` | `0 0 18px rgba(245,184,96,0.30)` | Glow for waiting and pending chips |
| `--tervin-glow-scrim` | `rgba(6,6,9,0.55)` | Modal backdrop |
| `--tervin-glow-diff-add` | `color-mix(in srgb, var(--tervin-glow-green) 14%, transparent)` | Diff addition row |
| `--tervin-glow-diff-del` | `color-mix(in srgb, var(--tervin-glow-red) 14%, transparent)` | Diff deletion row |

Role colours: Planner `#5B8DEF`, Coder `#22D3EE`, Tester `#4ADE80`, Reviewer `#8B5CF6`,
Custom `#B8BAC6`.

**The rule that governs every pixel of colour:** gradient and glow encode state and
focus only. An idle, unselected, not-running element carries neither. The product
machine-checks this, so a mockup that glows at rest will be corrected to match the rule.

Glass is honest about where it shows. Blur over the flat background is invisible, so the
glass reads on overlays, the palette, modals, the right dock, and anything drawn over the
terminal well. Board columns will look near-opaque. Do not fake depth behind them.

### 2.2 Type

Geist Sans and Geist Mono, both shipped in the product.

| Rung | Size / weight / tracking | Face | Use |
|---|---|---|---|
| Surface title | 22px / 600 | Geist | One per surface |
| Section | 17px / 600 | Geist | Column headers, panel titles |
| Subsection | 15px / 600 | Geist | Modal field group headers |
| Body | 14px / 400 | Geist | Card copy, modal body |
| Control label | 12.5px / 500 | Geist | Form field labels |
| Secondary body | 12px / 400 | Geist | Card descriptions, helper text |
| Metadata | 11.5px / 400, tabular-nums | Geist Mono | Timestamps, durations, costs |
| Label, chip, tag | 10.5 to 11px / 500, uppercase, 0.06em | Geist Mono | Status pills, section labels, event tags |
| Terminal and code | 14px / 400, line-height 1.5 | User's monospace | Terminal grid, diffs, paths, commands |

Nothing renders below 10.5px. Body text never goes below 12px.

### 2.3 Radius, border, elevation, blur

| Token | Value |
|---|---|
| Radius: panel | 12px |
| Radius: card | 10px |
| Radius: chip and pill | 6px. Status dot 6px diameter, round |
| Radius: modal | 16px |
| Radius: button | 8px |
| Border: idle | 1px solid `--tervin-glow-panel-border` |
| Border: active | 1.5px gradient stroke, padding-box over border-box |
| Backdrop blur | 20px, saturate 1.2 |
| Gutter: board columns | 16px |
| Gutter: cards in a column | 12px |
| Elevation 0 | none |
| Elevation 1, card idle | `0 1px 2px rgba(0,0,0,0.4)` |
| Elevation 2, card hover | `0 4px 12px rgba(0,0,0,0.5)` |
| Elevation 3, modal | `0 24px 64px rgba(0,0,0,0.6)` |

### 2.4 Control heights

Exactly six: **20px** state-dot container, **28px** filter chip, **32px** inline button
and tab, **36px** form control and shell button, **44px** modal primary action and search
pill, **56px** top bar. No literal height outside this set.

### 2.5 Instant rejects, for Glow

Emoji · Chat bubbles · Icons in coloured circles as decoration (a stat chip badge is
tinted, and glows only while its count is live) · Ambient gradient or glow on anything
idle · Looping animation on anything not live · Colour as the only statement of a state
· Fake feature parity · Silent disabled controls · Body text below 12px · A progress bar
whose denominator is not the criteria you wrote · Gradient on text (the one
accent-as-text exception is cyan on file paths).

### 2.6 Copy

Precise, candid, calm, technical. "Agent is waiting for approval", not "AI needs your
attention!". "23 passed, 1 failed", not "Almost there!". Never magical, seamless,
supercharge, AI-powered. **No em-dashes anywhere in the interface.** State is always a
word beside its colour. A disabled control always has its reason beside it in a
sentence, never only in a tooltip.

## 3. The rules that decide pixels

> **Tervin never claims a capability it does not have.**

- **Observed is not approved.** Where Tervin can see an action but not stop it, the
  interface says "observed". Draw both states wherever a gate appears.
- **The progress bar's denominator is yours.** A card's bar is continuous with a
  percentage, as drawn, and the percentage is acceptance criteria met over criteria
  written in the spec. A criterion is met when you check it or when a test it names has
  been observed passing. A task with no criteria has no bar.
- **A number Tervin did not observe is absent, not zero.** Cost appears where the runtime
  reports it. Tokens per second and sparklines appear where tokens are reported.
- **An estimate shows its basis.** The launch modal's "Estimated cost" is the chosen
  model's published price per token times the median tokens of past runs in this role,
  recalculated on model change, with the basis one hover away. With no runs in this role
  the line reads "No run history yet in this role".
- **Isolation has three tiers, and each says what it needs.** Worktree is always
  available. Container needs docker on PATH. gVisor needs docker to report the runsc
  runtime. A tier whose need is unmet says so on its own segment.
- **A model names its runtime.** The Model list is grouped by provider, and every row
  says which runtime runs it: Claude Code, Codex, Gemini CLI, or the local model adapter.
  A model whose runtime is not on PATH is greyed with "codex not found on PATH", never
  hidden. Choosing a model shows its runtime beneath the field. A local chat model is
  conversational, has no tools and writes no files, and the modal and card say so.
- **Team is Partial until observed.** Every screen in Team says "No identity provider
  connected, nothing observed" until a sign-in has happened.
- **Three agent modes: plan, ask, auto.** There is no fourth. Do not draw bypass.
- **A pane that lost its supervisor says it lost sight of the process**, never that the
  process exited.
- **The Ledger may not say "signed", "proof" or "guarantee".** It is hash-chained and
  append-only, and it says exactly what that check is worth.
- **Unequal deadlines are never averaged.** A row waiting on you says which kind: an ACP
  agent waits indefinitely, a Claude Code hook waits about 3.5 seconds and then fails
  open. A row that implies a 3.5-second decision can wait is a defect.
- **The network says so.** Every surface that reaches GitHub, Slack or a tracker shows
  where it is sending and what.

## 4. Layout and window

Desktop first. Minimum window 1280 by 760. The app shell is a CSS grid: a 56px top bar,
then a left rail column at 64px collapsed or 220px expanded, then the content column.
macOS traffic lights sit at 16px by 16px. The window is opaque; every blur is CSS inside
the content, never the system compositor.

| Breakpoint | Width | Behaviour |
|---|---|---|
| Compact | 1280 to 1439 | Right dock collapses to an icon flyout behind a toggle. Board columns 300px |
| Standard | 1440 to 1919 | Full three-column Terminal layout. Board columns 340px. **Primary target** |
| Wide | 1920 and up | Content capped at 1800px and centred. Board may show a fourth column without scrolling |

## 5. Navigation: one list, two renderings

There is exactly one list of surfaces in the product and it is drawn twice.

**The tab row**, in the top bar, shows five: **Terminal · Board · Agents · Specs ·
Settings** on ⌘1 to ⌘5. Each tab is a 32px text button with 16px horizontal padding;
active shows a 2px gradient underline 4px below the baseline and text from muted to ink;
the underline slides between tabs over 200ms.

**The rail**, at the left, shows all twelve: **Overview · Terminal · Board · Agents ·
Specs · Runs · Insights · Review · Ledger · History · Debug · Settings.** 64px collapsed
with each 24px icon centred in a 48px hit target and a 4px gap; 220px expanded with a
12.5px/500 label. Active: 2px gradient left border and icon at ink. Inactive: icon at
muted. A chevron pinned to the rail's bottom edge toggles expansion and the preference
persists. Surfaces off the tab row are on ⌘6 to ⌘9 and ⌘0 in rail order, and every
surface is in the command palette.

Board is the home surface. The app opens on it.

**Top bar, left to right:** wordmark mark, 28px, a gradient "T" at 0.9 opacity and 1.0 on
hover · the tab row · the command palette pill, 480 by 44, placeholder "Search commands"
with a ⌘K keycap · then right-aligned with 12px gaps: a **default agent and model chip**
showing what a new launch will use, with a dropdown · the **git branch chip** with the
dirty-state glyph · an **aggregate token sparkline**, 40px wide, drawn only when some
running agent reports tokens · a **health dot** whose tooltip names the state, green
"Daemon connected", amber "Daemon reconnecting", red "Daemon lost" · a **bell** with a
numeric badge over a notification list · the **identity**: a 28px circle with the git
identity's initial, the git name, and the current project beneath, with a chevron to an
account menu that holds Sign in when Team is configured and nothing otherwise.

## 6. The twelve surfaces

### 6.1 Overview

The dashboard of the fleet. Top: the stats strip from 6.3. Then three panels: **Waiting
on you**, every pending decision with its deadline kind; **Running now**, one compact row
per live Thread with role, task and elapsed; **Recent verdicts**, the last ten Tasks to
leave Review with Approved, Sent back or Rejected. A fourth panel, **Knowledge**, shows
the index state: files indexed, last indexed, embeddings model, and "Indexing" while the
count rises with no bar. Empty state teaches: "Nothing running. Write a spec on the
Specs surface, then add a Task to the Board."

### 6.2 Terminal

Three columns.

**Left, Threads, 280px, collapsible:** one glass card per Thread, 88px minimum. Row 1:
24px role avatar with the runtime logo, agent name 14px/600, status pill right (Running,
Waiting on you, Done, Failed, Paused: 6px dot, label, 1px outline in the state colour,
glow only for Running and Waiting on you). Row 2: current action, 12px ink-2, one line,
about 42 characters. Row 3: a 44 by 16 sparkline in the state colour at 60%, present
where tokens are reported; elapsed time and tokens per second right-aligned in mono.
Click opens the Thread's tab in the centre; middle-click opens without focusing. Drag to
reorder. Context menu: Pause, Kill, Rename Thread, Copy context bundle, Open in new
window. Empty state: "No agents running", "Start one from the Board or type a command
below", "+ New Thread".

**Centre, the well:** tab strip 36px, each tab 160px maximum with a branch glyph, the
working directory name, close on hover, drag to reorder, and "+" for a plain shell. The
scrollback is real PTY output. Command blocks carry a 3px left accent bar: cyan with a
1.2s pulse while running, green on exit 0, red otherwise, static once resolved. Block
header 18px: agent avatar, role label in 10.5px uppercase mono, command summary,
duration, status pill, collapse chevron. Body: streamed output with ANSI preserved, diff
rows in the 14% tints, file paths in cyan.

**Composer beneath the well, 44px.** One composer, two routes, and you hold the switch:
an **Agent | Terminal** pressed pair beside the controls, and the placeholder restates
the route in force. Never a box that guesses. Routed at Agent, typing `@` opens an
autocomplete over live Threads and the mention addresses that Thread. An inline model
selector shows the Thread's model and opens only when its adapter supports changing it.
Send becomes Stop while a turn runs. Routed at Terminal the text fills the prompt and
never submits.

**Right, 360px, collapsible:** the orchestration graph and timeline, section 8.

**Status bar, 28px, under the centre column only:** runtime version, package manager
version, isolation indicator with an icon ("Worktree", "Container", "gVisor"), CPU and
RAM of the machine in tabular-nums updated each second, and on hover of either the
agents' share labelled "agents 8% of 34%", then a zoom control at the right.

### 6.3 Board (home)

**Stats strip:** chips 96px tall, 240px minimum, flex-wrap. Each: a 40px circular badge
tinted to the chip's colour that glows only while its count is live, a 24px/600 tabular
number, a 12px muted label, and a 60 by 24 sparkline at the right edge. Default chips:
**Agents active** (cyan), **Specs approved** (green), **Blocked** (amber). Configurable
additional chips: **Cost this week** (observed, where reported), **Average cycle time**
(from Tasks that reached Done). Draw the strip with all five.

**Three columns:** **Backlog · In progress · Review & approval**, 340px each, 300px at
Compact, a fourth visible at Wide. Header 44px with a 17px/600 title and a 24px mono
count pill. A dashed ghost button, 36px, at each column's foot, solid on hover: "Add
spec" under Backlog, "Add task" under the others.

A card lives in one column by its status:

- **Backlog:** written, not launched. A card whose spec is still clarifying wears that
  pill and its Start action is disabled with the reason in the menu.
- **In progress:** has a live Thread. When the agent is blocked on you the card wears an
  amber "Waiting on you" pill naming the deadline kind. Blocked and cancelled are pills.
- **Review & approval:** the Thread finished and the diff awaits your verdict. A done
  card leaves when its branch merges.

**Drag rules:** a drag consults the legal-transition table and cannot land where the
table refuses; a refused column shows no drop target. Dropping into In progress opens the
launch modal; cancelling returns the card. Dropping into Review & approval creates a
verdict request rather than silently changing status.

**Task card:** 340px wide, auto height, glass panel, 10px radius, 16px padding.
Row 1: 24px role avatar with the runtime logo beside it, title 14px/600 single line,
kebab 24px hit target.
Row 2: description 12px/400 ink-2, two lines, ellipsis.
Row 3: progress bar, full width, 6px track in panel-border with gradient fill, and the
percentage in 11.5px mono right-aligned 4px above the bar, where the percentage is
criteria met over criteria written. No criteria, no row.
Row 4: status pill left; right in 11.5px mono: elapsed, files touched, tests as "23
passed, 1 failed", cost where reported, and an **overlap badge** "3 files also changed by
Coder on AUTH-102" when another live Task touched the same paths.
Hover: Elevation 2 and border to 1.5px. A running card carries the cyan glow
permanently. Focus: 2px violet ring at 40%, 2px offset.

**Kebab menu:** Start agent run (disabled with "Resolve open questions in this spec
first" when the spec is clarifying) · Edit spec · View trail (opens Runs) · Duplicate ·
Archive · Delete (destructive, confirm).

**Empty board:** a short paragraph on what a Task is and one "Add spec" button.

**Right dock:** the orchestration graph and timeline, 360px, collapsible.

### 6.4 Agents

Above the table, the **Needs your answer** inbox: every pending decision, one amber-edged
row each with the deadline kind, and the answer controls on the row. Then a table:
Agent (avatar and name), Role, Spec (link), Status (pill, filterable), Duration (mono),
Cost (mono, blank where not reported), Isolation (Worktree, Container, gVisor), Actions
(Open in Terminal). Default sort: Waiting on you, Running, Done, Failed, then duration
descending. Row 48px, hairline separators, no zebra, no cards. Filter bar with role,
status and spec filters and a search field. The tab badge counts waiting-on-you rows.

### 6.5 Specs

A flat, dense row list. Each row: title, the file path `.tervin/specs/<slug>.md` in
mono, target repos as chips, execution mode ("single agent" or "supervised multi-agent"),
a skill profile badge, a lifecycle pill, and a chevron. Pills: **draft** (muted outline),
**clarifying** (amber), **approved** (cyan outline), **executing** (violet, glowing,
pulsing), **done** (green).

Expanded: requirements as bullets; acceptance criteria as a checklist where a checked
item is green and says whether you checked it or a named test was observed passing;
open questions each with an inline "Resolve" input and submit, resolved questions
collapsed beneath; constraints; decisions as a short ADR list; the Tasks under this
spec as compact rows linking to the Board; and the **traceability table**, requirement
to criteria to task to test, with a satisfied mark per row. An **Approve spec** button
appears on a clarifying spec with no open questions left. A spec becomes executing only
when a Task under it launches.

**The plan gate.** When a spec's execution mode is supervised multi-agent, a Planner run
proposes a task list. It appears here as **Proposed tasks**, each with a role, a title
and its criteria, and two actions on the group: **Approve task list**, which creates the
Tasks in Backlog, and **Send back** with a note. Nothing is dispatched before this.

### 6.6 Runs

The decision trail. Left, a list of agent runs: run id, role, task, runtime, status,
started, duration, cost where reported. Right, the **run trace** of the selected run, a
vertical timeline: the spec and plan it read, each file read, each command with its exit
code and duration, each test result, each approval with who answered and how long it
waited, each refusal, each handoff, and each action Tervin could only observe, labelled
"observed". The trace has a **Copy as Markdown** action and a **Verify chain** control
that reports the hash check and what it is worth. Draw a trace with at least one refusal
and one observed action.

### 6.7 Insights

Observed metrics only. Cost per day, per agent and per role; tokens per day; average
cycle time from Backlog to Done; verdict outcomes over time; approval wait times by
deadline kind. Line and bar charts in the state colours, each with its unit and its
time range on the chart, and "No data yet" where a series is empty. No forecasts.

### 6.8 Review

The largest surface. A tab strip inside it: **Changes · Graph · Conflicts · Rebase ·
Blame · Stashes · Pull requests · Launchpad.**

- **Changes:** the changed-file list with per-file counts, unified and side-by-side
  diff, hunk-level accept and revert, and attribution on every hunk naming **which agent**
  wrote it. When the diff belongs to a Task in Review & approval, a **verdict bar** at
  the top: task title, agent, tests as observed, and **Approve and merge**, **Send back**
  with a note, **Reject**. An overlap panel lists paths also touched by other live Tasks.
- **Graph:** the commit graph, an interactive DAG of branches and commits with one lane
  per worktree, each lane labelled with the agent and Task that owns it, commit rows
  showing hash, message, author, and the agent badge where an agent committed. Click a
  commit for its diff. This is the picture of what the fleet did; give it room.
- **Conflicts:** the three-way merge editor. Ours, theirs and result in three columns,
  each conflict block with Take ours, Take theirs, Take both, and an editable result, a
  conflict counter, and Mark resolved. Draw a conflict between two agents' branches.
- **Rebase:** interactive rebase as a draggable list of commits with pick, reword, squash
  and drop per row, a preview of the resulting history, and Run rebase.
- **Blame:** per-line blame that names the agent and the Task, not just the author, with
  a link from any line to the run trace that wrote it.
- **Stashes:** list, apply, pop, drop, with the diff of the selected stash.
- **Pull requests:** create a PR from a Task's branch to its base with title and body
  prefilled from the spec and the trace, and review an open PR with its checks and
  comments. The panel header says "Sends to github.com" with the repository name.
- **Launchpad:** open PRs, issues and work in progress across every repo Tervin knows,
  with a Dispatch action on an issue that creates a Task from it.

### 6.9 Ledger

The hash-chained record of every approval, refusal and unattended action, newest first,
with a **Verify** control whose result says what the check proves and what it does not.

### 6.10 History

Blocks and prompts, searchable months later, with filters by agent, Task and time.

### 6.11 Debug

Diagnostics, the log feed, renderer state, daemon state. Functional and unglamorous.

### 6.12 Settings

A left sub-nav of sections in a 720px overlay, opened by the tab, the rail, or ⌘,.

- **Appearance:** chrome selector Glow / Graphite / Paper with a small preview of each,
  font and size, terminal palette picker.
- **Model providers:** Anthropic, OpenAI, Google, Local. Each: a masked key field, a
  **Test connection** button, and the result in words with a timestamp: "Reached
  api.openai.com, 3 models listed, 09:41". The Local row lists the endpoints discovered
  on this machine, LM Studio and Ollama among them, each with what it answered.
- **Isolation defaults:** default tier, container image (a text field that says "No
  image set" when empty, and Tervin ships none), the mounted directories list showing
  the three that are always mounted (the worktree, the runtime's config directory, git
  identity as environment) and nothing else, resource limits for CPU and memory, and a
  line showing whether docker and the runsc runtime were found.
- **Integrations:** GitHub App connect with the installation state; Slack webhook URL
  with Test; board sync toggles for Jira, Linear, Asana, Monday, ClickUp, Trello and
  GitLab, each with its connection state and what it syncs; the MCP connector list.
- **Policy:** read-only viewer of `.tervin/policy.yaml` with Open in editor.
- **Team:** SSO with an OIDC and a SAML tab, SCIM with the endpoint the daemon serves
  and its token, and a role table with admin, member, viewer and agent-runner and what
  each may do in Tervin Rules terms. Every panel here carries "No identity provider
  connected, nothing observed" until a sign-in has happened. Draw it in that state.
- **Notifications:** a matrix of events by channel, desktop, email and Slack, with
  toggles, and the channel's own state ("Slack: no webhook set") at the column head.

## 7. The launch modal

Trigger: kebab "Start agent run", ⌘⏎ on a focused card, or a drag into In progress.
Precondition: the spec is approved. 560px wide, centred, 16px radius, Elevation 3.
Enter 180ms ease-out (scale 0.96 to 1.0, opacity 0 to 1) with the scrim over the same
180ms; exit reverses over 140ms. Focus is trapped and returns to the trigger.

1. **Header:** "Start agent run", the task title as a subtitle chip, close top right.
2. **Model:** 44px select showing a provider icon and the model name. Open, a searchable
   list grouped by Anthropic, OpenAI, Google and Local, each row with its runtime at the
   right in muted text. A row whose runtime is not on PATH is greyed with the reason. On
   selection a line beneath the field reads "Runs on Claude Code 2.1 at
   /opt/homebrew/bin/claude". When that runtime has several profiles, a **Profile** select
   appears beneath. A local model shows "Conversational: this runtime writes no files".
3. **Agent role:** 44px select. Planner, Coder, Tester, Reviewer, Custom, each with a
   12px colour swatch and its default mode in muted text.
4. **Isolation:** three-segment control, 36px, **Worktree | Container | gVisor**,
   selected segment in the gradient. A segment whose need is unmet reads it on its face:
   "docker not found on PATH", "runsc runtime not reported by docker". A line beneath
   shows the branch name `task/<slug>`, editable, and for Container and gVisor the
   mounts: "Mounts: worktree, ~/.claude, git identity".
5. **Require approval before merge:** 44px toggle row, default on, and on when the
   spec's repos include a protected branch.
6. **Estimated cost:** divider, then "Estimated cost" left and the amount right in 14px
   mono, recalculated on model change after 150ms, with "from median tokens of 5 runs in
   this role at published Opus pricing" on hover. "No run history yet in this role" when
   there is none.
7. **Footer:** Cancel (36px ghost) and **Launch agent** (44px, gradient fill, violet
   glow), disabled grey with the reason beside it when Model is unset.

Post-submit, within 300ms: modal exits; the card's pill crossfades to Running over
240ms with the glow fading in over 300ms; the card moves to In progress; a node
spring-appears in the graph over 320ms; a Thread card appears in Terminal's left column;
a toast at bottom centre for 4s: "Agent launched: Coder on Implement auth service" with
a View action.

Error: the modal stays open, Launch re-enables, a red-outline banner above the footer,
36px, icon and message: "No API key configured for Claude Opus 4.5. Add one in Settings,
Model providers", or "Worktree could not be created: branch task/auth already exists".

Draw five states: default; the model list open; a local model chosen; gVisor unmet and
Container chosen with mounts shown; the error banner.

## 8. Orchestration graph and timeline

One component, docked in Terminal and Board, and fullscreen on demand.

**Header:** "Orchestration graph", a **Live** pill with a pulsing dot while subscribed,
an **Auto-follow** toggle, expand-to-fullscreen, and a filter icon with role, spec and
time range filters and a **View** switch: **Threads** or **Roles**.

**Threads view.** A node per Thread, 56px idle, 60px active, filled in the role colour
with the runtime logo, a 2px gradient ring while active and a thin static ring when idle
or done. Caption: role and task title. Threads under one Spec sit in a labelled cluster.

**Roles view.** A node per role with the current task count as the caption, 56px, the
role colour, and the runtime logos of its live Threads as small badges.

**Edges, in both views, are observed.** An edge exists only where a handoff was recorded
between two Threads or a Task was dispatched from its Spec; in Roles view the same
edges are summed between roles. Active handoff: 2px gradient stroke, 8px dash and 6px
gap animating on a 1.2s loop. Resolved: static at 40%. Arrowhead at the destination.
Draw no ring, cycle or template edge for something that did not happen. Pan and zoom by
scroll and drag, "Reset view" fits to screen. Empty: "No agents running".

**Timeline beneath, 48px track:** every Thread's stored events on one track, dots by
kind: start cyan, handoff violet, approval request amber, completion green, failure red.
A draggable playhead; dragging it re-renders the graph as it was at that moment. Play and
pause at 32px, speed 1x, 2x, 4x, a **Live** or **Scrubbed** indicator, and a mono
timestamp at the right.

## 9. Dispatch

A Task can be created from four places, and each shows the same **New task** sheet
prefilled: from a Backlog "Add task"; from a **failing test** in a Block's diagnostics,
with the test name as the title; from a **trigger** in the Triggers list, as an action
"Create task"; from a **selection** in a diff or a file, with the path and lines in the
description; and from an **issue** on Launchpad. Draw the sheet opened from a failing
test.

## 10. Isolation warnings

Two lines that appear on a card and in the Thread panel when true, both observed:

- **Port isolation:** each worktree gets its own `PORT` and `TERVIN_PORT`, shown as
  "Port 3001" on the card, so two agents running a dev server do not collide.
- **Shared resources:** "This worktree shares .env and the database with 2 other Tasks",
  when files ignored by git or an external service are in play.

## 11. Component state matrix

| Component | Idle | Hover | Focus | Active or selected | Disabled |
|---|---|---|---|---|---|
| Task card | 1px border | 1.5px border, Elevation 2 | 2px violet ring 40%, 2px offset | gradient border, glow | 50% opacity, no pointer |
| Primary button | gradient fill, glow | brightness +8%, glow +4px | 2px ring, 2px offset | scale 0.98 on press | grey fill, no glow, reason beside it |
| Ghost button | 1px outline, transparent | panel fill at 40% | 2px ring | scale 0.98 | 40% opacity, reason beside it |
| Segmented control | muted text, transparent | segment lightens 5% | 2px ring on the segment | gradient fill, ink text | segment at 50% with its reason on its face |
| Toggle | track panel-border, thumb muted | thumb brightens | 2px ring round the track | track half-gradient, thumb glows when on | 40%, no interaction |
| Graph node | dim ring, muted fill, 56px | ring brightens | 2px ring | gradient ring, glow, 60px, caption bolds | none |
| Status pill | outline, label, dot; glow only Running and Waiting | none | none | none | none |
| Nav tab | muted text | text to ink | 2px ring under text | 2px gradient underline, ink text | none |
| Rail item | muted icon | icon to ink | 2px ring | 2px gradient left border, ink icon | none |

## 12. Motion

| Interaction | Duration | Curve | Notes |
|---|---|---|---|
| Modal enter / exit | 180ms / 140ms | ease-out / ease-in | scale 0.96 to 1.0, opacity |
| Card pill change | 240ms | ease-in-out | crossfade; glow fades in over a further 300ms |
| Graph node appear | 320ms | spring, damping 0.7 | overshoot to 1.05 |
| Active edge flow | 1.2s loop | linear | dash-offset, 8px dash, 6px gap |
| Sparkline point | 200ms | ease-out | slides in from the right |
| Toast | 240ms in / 200ms out | ease-out / ease-in | slide up and fade, 4s unless hovered |
| Tab underline | 200ms | ease-in-out | slides between tabs |
| Rail active border | 200ms | ease-in-out | slides between items |
| Running block accent | 1.2s loop | ease-in-out | opacity pulse, stops on exit |

No motion exceeds 400ms. Movement is by transform only. No loop is faster than 1s or
slower than 2s, and a loop runs only on something live. Under `prefers-reduced-motion`
every loop becomes its static state and every enter is a fade.

## 13. Accessibility

Every pill has its word. Focus rings on every interactive element, visible against glass
at 3:1 or better, independent of any glow. Modals trap focus and return it. Body text
contrast on the glass panel is measured and reported. Keyboard first: every action in
the palette, every surface on a chord, and unhandled keys reach the terminal.

## 14. Deliverables

1. **Board**, populated at Standard with all five stat chips, populated at Compact, and
   empty; one card carrying an overlap badge and a Waiting on you pill.
2. **Overview**, populated and empty.
3. **Specs**, one row expanded with an open question being resolved and the
   traceability table; and the plan gate with a proposed task list.
4. **The launch modal** in its five states.
5. **Terminal**, three columns, a running block and a resolved one, the composer routed
   at Agent with an `@` autocomplete open, the status bar with the agents' share on
   hover.
6. **Agents**, inbox plus table, two rows waiting on you with different deadline kinds.
7. **Runs**, the list and a trace with a refusal and an observed action.
8. **Insights**, populated and with one empty series.
9. **Review**, all eight tabs: Changes with the verdict bar and the overlap panel;
   Graph with three agent lanes; Conflicts mid-resolution; Rebase with a squash pending;
   Blame naming an agent; Stashes; Pull requests with the network notice; Launchpad with
   a Dispatch action.
10. **Orchestration graph and timeline**: Threads view live, Roles view, scrubbed to an
    earlier moment, and empty.
11. **The rail** collapsed and expanded, the tab row, and the top bar with the bell at
    zero and at two.
12. **Settings**, every section, Team in its unobserved state, Model providers with one
    tested connection and the Local row listing LM Studio.
13. **Dispatch**, the New task sheet opened from a failing test.
14. **Board and Terminal in Graphite and in Paper**, once each, to show the flat chromes
    are the same layout with the glow tokens at none.
15. **The toast**, **the empty Threads column**, and **the notification list**.

Every screen at 1440 by 900 unless the deliverable says Compact. Real product copy in
every mock, no lorem, no em-dashes, no emoji.
