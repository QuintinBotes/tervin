# Tervin → ADE: the redesign brief

Two documents in one. **Part A** is the decision memo — what gets deleted, what stays,
and why. **Part B** is the prompt to paste into Claude Design.

Written 2026-09-01, against the tree at `d6f6318` (v2.2.0). Research behind it is in
`AGENTIC-INTERFACE-RESEARCH-2026-09-01.md` and `GAP-LIST-2026-09-01.md`.

---

# Part A — the decision memo

## A0. The thesis change, in one sentence

> **In an ADE the primary unit of work is a delegated task, not an open file.**

That is the industry's own definition, and it is the whole redesign. Tervin today opens
on a **Terminal** and treats Agents as the second surface. An ADE opens on **the work you
have delegated** and treats the terminal as one of the places that work happens.

Everything in Part A follows from moving one thing: **the home surface.**

## A1. What the market says you are building

From the research, four findings that constrain the design:

1. **CLI agents won.** Claude Code 39%, Codex 16% (up 5×), OpenCode 7% — all
   terminal-native, all growing. Cursor 12% and falling, Copilot 21% and falling. You are
   building for the winning half.
2. **Verification is the bottleneck, not generation.** 96% of developers do not fully
   trust AI code; only 48% verify. Agentic PRs sit **5.3× longer**. Feature-branch
   throughput is up 59% while main-branch throughput is **down 7%**.
3. **The named mechanism is the missing decision trail.** *"The reviewer receives a
   completed diff without the implementation journey or decision trail."* You already
   record that journey and describe yourself as a terminal.
4. **Oversight has four forms** — a priori control, co-planning, real-time monitoring,
   post hoc review. Tervin covers all four. The nine orchestrators surveyed cover two.

**The design consequence:** the ADE's job is not to generate faster. It is to make
*reviewing what four agents did* take less time than doing it yourself. Every surface
gets judged on that.

## A2. Delete list

Everything here exists to serve **other people installing Tervin**. You are not
distributing. Each row is dead weight in a personal ADE.

| Delete | Where | Why it goes |
| --- | --- | --- |
| **Onboarding flow** | `Onboarding.tsx`, `onboarding.rs`, `onboarding_survey`, `onboarding_apply` | A first-run survey for a user who is you. You have already answered it. |
| **Remote integration installer** | `RemoteIntegration.tsx`, `remote_integration_plan` | 4KB of encoded install script for putting shell integration on someone else's host. It is one of only two consent exceptions in the product; deleting it simplifies that rule too. |
| **Update checking** | `update.rs`, `update_check`, the AppMenu row | You build from source. It exists to tell strangers their build is old. |
| **The entire distribution surface** | `packaging/install.sh`, `packaging/homebrew/`, `Casks/`, `packaging/linux/`, `packaging/npm/`, `SHA256SUMS`, `site/`, the README install table, `release.sh`, `setup-distribution.sh` | Publishing machinery. Keep `cargo build`. This is the single biggest deletion by volume and it removes an entire category of doc-consistency test. |
| **Capability disclosure onboarding** | `disclosure.ts` first-run paths | Same reason as onboarding. Keep the runtime capability *model* (A3); delete the guided tour of it. |
| **Theme import from other terminals** | `theme_import_terminal`, `theme_image` | One-time migration aids. You have a theme and you are keeping it. |
| **Unicode picker** | `UnicodePicker.tsx` | macOS has ⌃⌘Space. |
| **Serial port support** | `session-manager` serial paths | Unless you are talking to hardware, this is a whole connection type nobody opens. |
| **zellij integration** | `zellij.rs`, `zellij_layout.rs`, `zellij_action*`, `palette.zellij` | You are building the multiplexer. Hosting a competing one is the old identity. **Keep tmux `-CC`** — see A3. |
| **The npm/`npx` remnants** | any surviving reference | Already dead at 2.0.0. |

**Deliberately NOT on the delete list, though you might expect them:**

- **The honesty machinery** (`CapabilityLevel`, `enforceable`, `runtime.unclassified`,
  "observed" vs "approved"). Delete this and you delete the thing that makes review
  possible. When four agents have touched a repo, "Tervin watched this but could not stop
  it" is the single most valuable sentence on the screen. **This is the moat. Keep all of
  it.**
- **The Ledger and its hash chain.** Same argument. This is your memory of what happened.
- **Tervin Rules.** A priori control is the oversight form the research says is
  under-served, and you have the only real implementation.

## A3. Keep-and-promote list

| Keep | Why it becomes more important, not less |
| --- | --- |
| **Threads + AgentDeck** | Becomes the **home surface**. This is the ADE. |
| **Worktree per Thread** | The convergent architecture of the whole orchestrator category. You have it and it is load-bearing for confinement. |
| **Blocks** | The commands agents ran, with exit codes and parsed tests. Nothing diff-based can have this. |
| **Tervin Rules + approval inbox** | A priori control. Unique. |
| **Ledger** | Post hoc review, and the answer to "what did agent 2 do while I watched agent 3". |
| **Review panel** | Grows into the GitKraken surface (A4). |
| **Runtime pluralism** (Claude Code, ACP, Codex, local) | Teams average four AI tools; you run at least three. |
| **Triggers** | Event-driven dispatch, which nine orchestrators failed to build. |
| **The daemon** | Agents outliving the window is table stakes for delegation. |
| **tmux `-CC`** | Keep: it is how remote work reaches native panes. |
| **`tervin mcp` + `tervin ctl` + AppleScript** | Agents driving Tervin is an ADE feature, not a distribution one. |
| **Paper Chrome** | Locked. See B2. |

## A4. What must be BUILT — the missing ADE

Grouped by the five ADE layers, with what exists and what does not.

### 1. Agent orchestration — *partly there*
- **HAVE:** Threads, Deck, per-runtime adapters, handoff.
- **BUILD: a Task as a first-class object.** Today a Thread is a conversation. An ADE's
  unit is a *delegated task* with a spec, an assignee, a state, a worktree, a diff and a
  verdict. This is the single largest new concept.
- **BUILD: a board.** Delegated → Working → Waiting on you → Ready to review → Merged.
  This is what Vibe Kanban got right before it died.
- **BUILD: dispatch.** Start a task from an issue, a failing test, a trigger, or a
  selection. Today you start a Thread and type.

### 2. Multi-threading — *there, needs surfacing*
- **HAVE:** parallel Threads proven against real processes (`parallel_threads.rs`),
  worktree isolation.
- **BUILD: port isolation per worktree.** Emdash uses `$EMDASH_PORT`. Two agents running
  `pnpm dev` collide today. This is the most-cited practical failure of parallel agents.
- **BUILD: shared-resource warnings.** Worktrees isolate files, not databases, not
  `.env`, not running services.

### 3. Context management — *the biggest hole*
- **HAVE:** `.tervin/`, instruction-file discovery, MCP config adoption.
- **BUILD: cross-session memory.** Named as unsolved across all nine orchestrators. What
  the last agent learned about this repo should reach the next one.
- **BUILD: cross-agent context.** The research's exact sentence: *"the Codex session
  doesn't know what the Claude Code session just refactored."* **You are the only product
  that can see both.** This is the strongest single feature in this document.

### 4. Permission systems — *best in class, leave alone*
- **HAVE:** everything. Do not redesign the model; only its surface.

### 5. Human-in-the-loop gates — *there*
- **HAVE:** hold, approval inbox, blast radius, per-row deadline honesty.
- **BUILD: a verdict on a task.** Approve / reject / send back with a note — the thing
  that closes a task rather than closing a conversation.

### 6. GitKraken-grade review — *the explicit ask*

What you have: status, unified + side-by-side diff, **hunk-level stage/apply/revert**,
branches, worktrees, log, `apply_patch`, attribution. That is a real foundation.

What to build, in value order:

| Build | Note |
| --- | --- |
| **Commit graph** | The flagship. An interactive DAG of branches and commits. With a worktree per agent this stops being a nicety: it is *the picture of what your fleet did*. Highest value here by a distance. |
| **3-way merge conflict editor** | Ours / theirs / result, with one-click resolution. Parallel agents on one repo means conflicts are routine, not occasional. |
| **Interactive rebase** | Drag to pick / reword / squash / drop. How an agent's twelve scrappy commits become one you would ship. |
| **Blame** | Per-line, and it should say *which agent*, not just which author. You have attribution already; this is the surface for it. |
| **Stashes** | Missing and cheap. |
| **PR create + review in-app** | GitHub first. Note: `git-service` has `remote_web_url` and nothing else; this is a new integration, and it is the one item here that needs network. |
| **Launchpad** | PRs, issues and WIP across repos. Only worth it if you work across several. |
| **Conflict prevention** | Warn before two agents' work overlaps. Needs the fleet view to be real first. |

**Explicitly not:** Cloud Patches, Workspaces-as-a-service, Insights, anything requiring
a GitKraken account or a hosted backend.

## A5. The surface list, before and after

Today's seven: Terminal · Agents · Ledger · Review · Plan · Debug · History.
(`SURFACES` in `App.tsx` is the single list; the palette reads it. Keep that invariant —
it exists because History once went missing from search.)

Proposed six:

| # | Surface | Was | Change |
| --- | --- | --- | --- |
| 1 | **Work** | Agents | **The new home.** The board. Tasks, not conversations. Opens here. |
| 2 | **Terminal** | Terminal (was home) | Demoted to second. Still a real terminal; no longer the identity. |
| 3 | **Review** | Review | Absorbs the GitKraken set. Becomes the largest surface. |
| 4 | **Ledger** | Ledger | Unchanged in purpose, gains task-scoped views. |
| 5 | **History** | History + Blocks | Merge: both answer "what happened before". |
| 6 | **Debug** | Debug | Unchanged. |

**Plan** folds into a Task (a task *has* a plan; a plan without a task was always
half an object). **Tasks** — currently hidden from the dock — is subsumed by Work.

---

# Part B — the Claude Design prompt

*Paste from here down.*

---

## B1. What you are designing

**Tervin** — an **agentic development environment** for one developer running several
coding agents at once on a real codebase, on macOS.

Not a terminal that has AI in it. Not an IDE with a chat panel. **The unit of work is a
delegated task, not an open file.** The developer's job in this product is not writing
code; it is *dispatching work to agents and deciding whether to accept what came back*.

The problem it solves, precisely: **at three or more concurrent agents, you cannot
remember what any of them did.** Reviewing their output is now slower than reviewing a
colleague's — measurably, 5.3× longer to even pick up. Tervin's answer is that it watched
all of them and kept the receipts: the plan, the files read, the files changed, the
commands run, the tests, the approvals, and the refusals.

Single user. Not distributed. No accounts, no cloud, no team features — ever.

## B2. The visual system is LOCKED

**Do not redesign the theme. Extend it.** The design system is **Paper Chrome**:

- **Two chromes**: Paper (light) and Graphite (dark). A component never branches on
  which is active — only tokens do.
- **Accent**: `#625CFF` under Graphite, `#4442D0` under Paper.
- **Type**: Geist Sans and Geist Mono. Nothing below 12px.
- **Two wells**: `#0F0E13` is the terminal well; `#050506` replaces it the moment a
  program claims the alternate screen, and that is the darkest colour in the system. The
  ordinary well sits *above* `panel` under Graphite.
- **The authority is `ui/src/design/themes.ts`**, which is machine-checked. Any design
  file that disagrees is stale.

**Instant rejects** (unchanged): gradients · glassmorphism · purple-blue AI styling ·
glowing orbs · **emoji** · big rounded cards · icons in coloured circles · chat bubbles ·
dashboard card clutter · looping animation · colour as decoration · fake feature parity ·
silent disabled controls · body text below 12px.

**Copy**: precise, candid, calm, technical. *"Agent is waiting for approval"*, not *"AI
needs your attention!"*. *"23 passed, 1 failed"*, not *"Almost there!"*. Never *magical*,
*seamless*, *AI-powered*, *supercharge*.

## B3. The rule that governs every screen

> **Tervin never claims a capability it does not have.**

This is not a tagline; it decides pixels:

- Where Tervin can *see* an action but not *stop* it, the UI says **"observed"**, never
  "approved". Design both states.
- Progress is **a count with no denominator**. No progress bars anywhere — nothing in
  this product knows how much work remains. A running thing shows that it is running and
  for how long.
- An event no adapter could classify is **kept and shown raw**, never dropped and never
  guessed at.
- A pane that lost its supervisor says it **lost sight of the process**, not that the
  process exited.
- Three agent modes: **plan → ask → auto**. There is no fourth. Do not draw `bypass`.

## B4. The six surfaces to design

### 1. Work — the home surface, and the biggest new thing

A board of **Tasks**. A Task is the ADE's unit: a spec, an agent, a worktree, a diff, a
verdict.

Columns: **Delegated · Working · Waiting on you · Ready to review · Merged.**

Design:
- A **task card**: what was asked, which agent, which worktree/branch, how long it has
  been running, files touched, tests, cost, and whether anything is blocked on you.
- **"Waiting on you" is the urgent column** and its rows carry *unequal deadlines* — an
  ACP agent waits indefinitely, a Claude Code hook waits about 3.5 seconds and then fails
  open. **Never average these.** A row that implies a 3.5-second decision can wait is the
  honesty rule broken.
- **Dispatch**: starting a task from a prompt, a failing test, a trigger, or a file
  selection.
- An empty board that teaches rather than apologises.

### 2. Terminal

The existing pane tree — arbitrary splits, zoom, swap, drag. Real `vim`, `less`, `tmux`,
`ssh`. Blocks: each command a unit with output, exit code, duration, diagnostics.
Unchanged in substance; second in the dock rather than first.

### 3. Review — absorbs GitKraken

The largest surface. Existing: changed-file list, unified and side-by-side diff,
**hunk-level accept and revert**, which checkout the diff came from, attribution.

Design these additions:
- **Commit graph** — an interactive branch/commit DAG. With one worktree per agent this
  is *the picture of what the fleet did*. This is the headline; give it room.
- **3-way merge conflict editor** — ours / theirs / result.
- **Interactive rebase** — pick / reword / squash / drop, by drag.
- **Blame that names the agent**, not just the author.
- **Stashes.**
- **PR create and review** — GitHub. The one surface here that touches the network; it
  must say so.
- Attribution everywhere: **which agent changed this line.**

### 4. Ledger

Hash-chained, append-only, verifiable. Every approval, every refusal, every unattended
action. It **may not use the words "signed", "proof" or "guarantee"** — there is nowhere
honest to keep a signing key in an unsigned app, and a test enforces that wording. Design
the check, and design it saying exactly what the check is worth.

### 5. History

Blocks and Threads, searchable months later over full-text search. Answers "what
happened", where the Ledger answers "who decided".

### 6. Debug

Diagnostics, log feed, renderer state. Unglamorous; leave it functional.

## B5. Two features that only this product can have

Design these deliberately — they are the differentiators, and no competitor can copy them
without rebuilding Tervin's foundations:

1. **Cross-agent context.** *"The Codex session doesn't know what the Claude Code session
   just refactored."* Tervin sees all of them. Design the surface where one agent's work
   informs another's — and where the developer sees the overlap **before** two agents
   collide.
2. **The decision trail as a readable artefact.** For a task, the whole journey: what was
   asked, the plan, the files read, the commands run and their exit codes, the tests, what
   was approved, what was refused, and what Tervin could only observe. This is the thing
   the industry says reviewers are missing.

## B6. Constraints

- **macOS only.** Native feel, but the chrome is Tervin's own.
- **A panel column floors at 180px** and is dragged. Design for narrow.
- **Keyboard-first.** Every action reachable by chord; the keymap is data. Unhandled keys
  must reach the terminal — that is what keeps `vim` usable.
- **Overlays take the keyboard; the terminal gives it up.** One guard.
- **No progress bars.** See B3.
- **Panes are a tree, not a list.**
- **Scrollback never enters React.** It lives in the terminal instance.

## B7. Deliverables

1. **Work surface** — board, task card, dispatch, the "waiting on you" treatment with
   unequal deadlines, empty state.
2. **Review surface** — commit graph, merge editor, rebase, blame-with-agent, hunk
   review.
3. **The task detail / decision trail** — the readable artefact from B5.2.
4. **Dock and navigation** for the six surfaces.
5. Both chromes for anything where the two differ meaningfully.
