## 0. Scope and Product Definition
This is version 3 of the Tervin specification, superseding prior drafts by adding data-model detail, API contract sketches, accessibility requirements, responsive/window-size behavior, empty/error/loading states, and a component-by-component interaction spec on top of the previously confirmed visual language. Tervin is the product name. It is the fusion of two real, existing, independently shipped repositories: Tervin itself (Rust/Tauri desktop terminal, PTY-backed, Thread-based agent sessions, a permission-gate system called Tervin Rules, and a flat "Paper Chrome" design system) and Forge (a self-hosted, Apache-2.0 orchestration platform on FastAPI/LangGraph/Postgres providing a spec engine, multi-agent coordinator, sandboxed agent runtime, hybrid knowledge/RAG pipeline, native board, and human-approval system). Forge's backend is absorbed under the Tervin product; no separate product name is introduced.
## 1. Design Tokens
### 1.1 Color Tokens (New "Glow" Chrome)
Proposed as a third selectable Tervin chrome, alongside the existing Graphite and Paper themes, gated behind its own token set so it can be validated by the same kind of automated test Tervin already runs against its existing chromes.

| Token | Value | Usage |
|---|---|---|
| `--tervin-glow-bg` | `#0A0B0F` | App background |
| `--tervin-glow-panel` | `rgba(18, 19, 26, 0.72)` | Glassmorphic panel fill (requires 20px backdrop blur) |
| `--tervin-glow-panel-border` | `rgba(255, 255, 255, 0.08)` | Idle panel border |
| `--tervin-glow-well` | `#0D0E14` | Terminal grid background |
| `--tervin-glow-well-alt` | `#050506` | Alt-screen well, darkest value in the theme, no exceptions |
| `--tervin-glow-ink` | `#F2F3F7` | Primary text |
| `--tervin-glow-ink-2` | `#B8BAC6` | Secondary text |
| `--tervin-glow-muted` | `#7C7E8C` | Labels, metadata |
| `--tervin-glow-cyan` | `#22D3EE` | Primary gradient stop, running/live |
| `--tervin-glow-violet` | `#8B5CF6` | Secondary gradient stop, focus/selection |
| `--tervin-glow-gradient` | `linear-gradient(135deg, #22D3EE 0%, #8B5CF6 100%)` | Active underline, primary buttons, active node rings |
| `--tervin-glow-green` | `#4ADE80` | Passing/done/approved |
| `--tervin-glow-amber` | `#F5B860` | Waiting/pending |
| `--tervin-glow-red` | `#F0716B` | Failed/blocked/destructive |
| `--tervin-glow-shadow-cyan` | `0 0 24px rgba(34,211,238,0.35)` | Glow for running elements |
| `--tervin-glow-shadow-violet` | `0 0 24px rgba(139,92,246,0.35)` | Glow for selected/focused elements |
| `--tervin-glow-shadow-amber` | `0 0 18px rgba(245,184,96,0.30)` | Glow for waiting/pending chips |
| `--tervin-glow-scrim` | `rgba(6,6,9,0.55)` | Modal backdrop |
| `--tervin-glow-diff-add` | `color-mix(in srgb, var(--tervin-glow-green) 14%, transparent)` | Diff addition row tint |
| `--tervin-glow-diff-del` | `color-mix(in srgb, var(--tervin-glow-red) 14%, transparent)` | Diff deletion row tint |

Rule (non-negotiable, carried from Tervin's existing design philosophy): gradient and glow encode state and focus only. An idle, non-selected, non-running element never carries either, full stop — this must be enforced by a lint rule or test equivalent to Tervin's existing `chrome.test.ts`.
### 1.2 Typography
| Rung | Size / Weight / Tracking | Face | Use |
|---|---|---|---|
| Surface title | 22px / 600 | Geist | One per surface, largest UI text on the page |
| Section | 17px / 600 | Geist | Column headers, panel titles |
| Subsection | 15px / 600 | Geist | Modal field group headers |
| Body | 14px / 400 | Geist | Card copy, modal body |
| Control label | 12.5px / 500 | Geist | Form field labels |
| Secondary body | 12px / 400 | Geist | Card descriptions, helper text |
| Metadata | 11.5px / 400, tabular-nums | Geist Mono | Timestamps, durations, costs |
| Label/chip/tag | 10.5–11px / 500, uppercase, 0.06em | Geist Mono | Status pills, section labels, event tags |
| Terminal/code | 14px / 400, line-height 1.5 | User-selected monospace | Terminal grid, diffs, paths, commands |

No text renders below 10.5px anywhere in the interface, matching Tervin's existing minimum-size rule.
### 1.3 Spacing, Radius, and Elevation
| Token | Value |
|---|---|
| Radius — panel | 12px |
| Radius — card | 10px |
| Radius — chip/pill | 6px (status dot: 6px diameter, fully round) |
| Radius — modal | 16px |
| Radius — button (primary/secondary) | 8px |
| Border — idle | 1px solid `--tervin-glow-panel-border` |
| Border — active/glow | 1.5px gradient stroke (double-background technique: gradient border-image or padding-box/border-box layering) |
| Backdrop blur | 20px, `backdrop-filter: blur(20px) saturate(1.2)` |
| Grid gutter — board columns | 16px |
| Grid gutter — cards within column | 12px |
| Elevation 0 (flat panel) | none |
| Elevation 1 (card idle) | `0 1px 2px rgba(0,0,0,0.4)` |
| Elevation 2 (card hover) | `0 4px 12px rgba(0,0,0,0.5)` |
| Elevation 3 (modal) | `0 24px 64px rgba(0,0,0,0.6)` |
### 1.4 Control Height Scale
Exactly six heights permitted, mirroring Tervin's existing "pinned rung" discipline (no literal height outside this set anywhere in the codebase): **20px** (state dot container), **28px** (filter chip), **32px** (inline button, tab), **36px** (form control, shell button), **44px** (modal primary action, search pill), **56px** (top bar band height).
## 2. Layout Grid and Responsive Behavior
### 2.1 Base Grid
Desktop-first, minimum supported window width 1280px, minimum height 760px. Layout uses CSS Grid at the app-shell level: a fixed 56px top bar row, then a row split into a 64px (collapsed) or 220px (expanded) left rail column and a flexible content column.
### 2.2 Breakpoints
| Breakpoint | Width | Behavior |
|---|---|---|
| Compact | 1280–1439px | Right dock (Orchestration Graph / Agents list) auto-collapses to an icon-only flyout triggered by a toggle button; Board columns shrink to 300px |
| Standard | 1440–1919px | Full three-column Terminal layout, Board at 340px columns, this is the primary design target |
| Wide | ≥1920px | Additional whitespace added as max-width containers (1800px) centered, rather than stretching panels indefinitely; Board may show a 4th column without scrolling |
### 2.3 Window Chrome
Native OS window controls respected (macOS traffic lights inset top-left at 16px/16px margin consistent with Tervin's existing native-feel requirement). The app window itself is opaque; no transparency or blur effects apply to the OS-level window, consistent with Tervin's existing "opaque window" rule — all blur is CSS-level backdrop-filter within the app content, not a system compositor effect.
## 3. Navigation Model (Detailed)
### 3.1 Top Nav
Five primary tabs: Terminal, Board, Agents, Specs, Settings. Each tab is a text button, 32px height, 16px horizontal padding, active state shows a 2px `--tervin-glow-gradient` underline with 4px offset below the text baseline, plus text color transitioning from `--tervin-glow-muted` to `--tervin-glow-ink`. Keyboard shortcuts: ⌘1 through ⌘5 map to the five tabs respectively, continuing Tervin's existing ⌘-number surface convention.
### 3.2 Left Icon Rail
Eight items: Overview, Terminal, Board, Agents, Specs, Runs, Insights, Settings. Collapsed width 64px, each icon 24px centered in a 48px-tall hit target, 4px gap between items. Expanded width 220px reveals a text label at 12.5px/500 beside each icon. Active item shows a 2px left border in `--tervin-glow-gradient` and an icon color shift to `--tervin-glow-ink`; inactive items render icons at `--tervin-glow-muted`. Rail expand/collapse is a persisted per-user preference, toggled by a chevron control pinned to the rail's bottom edge.
### 3.3 Top Bar Contents
Left-aligned: Tervin wordmark/logo mark (28px), a glowing gradient "T" glyph at rest opacity 0.9, full opacity on hover. Center: command palette pill, 480px wide, 44px tall, placeholder "Search commands... ⌘K", opens the command palette overlay on click or ⌘K. Right-aligned, 12px gaps: model/runtime indicator chip (shows currently selected default model, dropdown on click), git branch indicator chip (branch name + dirty-state glyph), a live sparkline of aggregate token throughput (40px wide), a colored system-health dot (green/amber/red, always paired with a tooltip naming the state), notification bell with numeric badge, user avatar (28px circle) with name and role text, chevron for account menu.
## 4. Surface Specifications (Expanded)
### 4.1 Terminal Surface
**Left column — Threads list (280px, collapsible):**
Each Thread card: 88px min-height, glassmorphic panel, contents: row 1 — 24px role avatar (solid fill, role-mapped color: Planner `#5B8DEF`, Coder `#22D3EE`, Tester `#4ADE80`, Reviewer `#8B5CF6`, Custom `#B8BAC6`), agent/runtime name (14px/600), status pill right-aligned (Running/Waiting on you/Done/Failed/Paused, each a 6px dot + label + 1px outline in the matching state color, glow shadow applied only to Running and Waiting); row 2 — one-line current action, 12px/400, `--tervin-glow-ink-2`, truncated with ellipsis at approximately 42 characters; row 3 — sparkline (44px × 16px, drawn in the state color at 60% opacity, updates via 200ms slide-in animation per new data point) on the left, elapsed time (mono, tabular-nums) and cost/token-rate (mono, right-aligned, muted) on the right. Card click opens that Thread's tab in the center terminal column if not already open; middle-click opens in a new tab without switching focus. Cards support drag-reordering within the list (manual pin priority) and a right-click context menu with "Pause," "Kill," "Rename Thread," "Copy Context Bundle," "Open in new window."

Empty state (no active Threads): centered illustration-free placeholder, "No agents running" (15px/600), "Start one from the Board or type a command below" (12px/400 muted), and a "+ New Thread" button.

**Center column — terminal well:**
Tab strip, 36px tall, each tab 160px max-width showing a branch-status glyph (`[!?]` etc.), truncated working-directory name, close (×) on hover, drag-to-reorder supported, "+" button at the end opens a new plain shell tab. Below it, the scrollback area renders real PTY content; command blocks within it use a 3px left accent bar (cyan while running with a subtle pulse animation at 1.2s cycle, green on exit 0, red on nonzero exit, static — no pulse — once resolved), a header row (18px height) with agent avatar, role label (10.5px uppercase mono), command summary, duration, and status pill, and a body region rendering streamed stdout/stderr with ANSI colors preserved, diff lines using the 14%-tint tokens, and file paths rendered in `--tervin-glow-cyan` text (the one sanctioned "accent as text" exception). Blocks are collapsible via a chevron in the header; collapsed blocks show only the header row.

Composer bar beneath the well: single input, 44px tall, placeholder "Type a command or message an agent...", supports `@agent-name` mentions (autocomplete dropdown appears after `@`), a small model-selector inline within the composer (defaults to the Thread's assigned model), and a send/run button that becomes a stop/interrupt button while a command is executing.

**Right column — Orchestration Graph and Timeline (360px, collapsible):**
Graph header: "Orchestration Graph" title, "Live" pill with pulsing dot when subscribed to real-time updates, an "Auto-follow" toggle switch, an expand-to-fullscreen icon, and a settings/filter icon (filter by role, by spec, by time range). Graph canvas: nodes 56px diameter idle / 60px active, avatar-colored fill, 2px gradient ring when active, static thin ring when idle/done; a small caption below each node showing role name and current task count. Edges: 2px gradient stroke, animated 8px-dash/6px-gap pattern looping at 1.2s for active handoffs, static 40%-opacity stroke for resolved handoffs, arrowhead marker at the destination end. Pan/zoom supported via scroll and drag; a "Reset view" button returns to the default fit-to-screen layout. Below the graph, the Execution Timeline: 100% width, 48px tall track, event dots color-coded by type (start=cyan, handoff=violet, approval-request=amber, completion=green, failure=red), draggable playhead, playback controls (play/pause 32px button, speed dropdown 1x/2x/4x), a live-vs-scrubbed mode indicator, and a timestamp readout in mono at the right edge.

**Bottom status bar:** 28px tall, full width beneath the center column only (not beneath side columns), shows runtime version, package-manager version, sandbox/isolation indicator (icon + label, e.g. "Container"), CPU% and RAM% in tabular-nums updating every 1s, right-aligned zoom/font-size control.
### 4.2 Board Surface
**Stats strip:** row of 3–5 chips, 96px tall, 240px min-width, flex-wrap on narrow windows. Each chip: left icon in a 40px circular badge with a soft glow tinted to the chip's semantic color, a large number (24px/600, tabular-nums), a label beneath (12px/400 muted), and a 60px×24px sparkline anchored to the chip's right edge. Chips are: Agents Active (people icon, cyan), Specs Approved (check icon, green), Blocked (warning icon, amber) — and may extend with Cost This Week, Avg Cycle Time as additional configurable chips.

**Board columns:** default three — Specs/Backlog, In Progress, Review & Approval — each 340px wide (300px in Compact breakpoint), header row 44px tall showing title (17px/600) and a count badge (24px pill, mono number). Columns support drag-and-drop of cards between them; dropping a card into "Review & Approval" from "In Progress" automatically opens an approval request against Forge's human-approval system rather than silently changing status. An "Add spec"/"Add task" ghost button sits at the bottom of each column, 36px tall, dashed border, becomes solid on hover.

**Task card, full anatomy:** 340px wide, auto-height (typical 132px), glassmorphic panel, 10px radius, 16px internal padding. Row 1: role avatar (24px) + title (14px/600, single line truncate) + kebab menu (⋮, 24px hit target, opens on click). Row 2: description, 12px/400, `--tervin-glow-ink-2`, max 2 lines with ellipsis. Row 3: progress bar, full width, 6px tall track (`--tervin-glow-panel-border`) with gradient fill, percentage number (11.5px mono, tabular-nums) right-aligned 4px above the bar. Row 4: status pill (left) + optional secondary metadata (assignee avatar stack, due indicator) (right). Hover state lifts the card (Elevation 2) and brightens the border to 1.5px; a card belonging to a Thread currently Running also carries a permanent subtle `--tervin-glow-shadow-cyan` glow independent of hover.

**Kebab menu options:** Start Agent Run (disabled + tooltip if spec is not `approved`), Edit Spec, View History, Duplicate, Archive, Delete (destructive, requires confirm).
### 4.3 Start Agent Run Modal (Full Interaction Spec)
Trigger: kebab → "Start Agent Run," or a keyboard shortcut (⌘⏎) while a card is focused/selected. Precondition: underlying spec status must be `approved`; if `clarifying`, the menu item is disabled with a tooltip reading "Resolve open questions in this spec first," linking to the Specs surface entry.

Modal: 560px wide, centered, 16px radius, entrance 180ms ease-out (scale 0.96→1.0, opacity 0→1), backdrop `--tervin-glow-scrim` dimming the Board to 55% opacity with the same 180ms timing, exit reverses the animation over 140ms.

Field-by-field:
1. **Header** — "Start Agent Run" (16px/600) + task title subtitle chip + close button (24px ×, top-right, 16px margin).
2. **Model** — labeled select, 44px, shows provider icon (16px) + model name; clicking opens a searchable list grouped by provider (Anthropic, OpenAI, Google, Local); selecting updates the cost estimate field live via a debounced 150ms recalculation.
3. **Agent Role** — labeled select, 44px, options Planner / Coder / Tester / Reviewer / Custom, each row prefixed with the role's color swatch (12px square, 4px radius).
4. **Isolation** — three-segment control, 36px tall, equal-width segments "Worktree" / "Container" / "gVisor Sandbox," selected segment filled with `--tervin-glow-gradient`; hover on any segment shows a tooltip describing that tier's isolation guarantee, pulled verbatim from Forge's documented isolation-class definitions.
5. **Require approval before merge** — toggle row, 44px track, label left, switch right; default ON if the target spec's `repos` field includes a protected branch, default OFF otherwise (configurable per-workspace policy).
6. **Cost estimate row** — divider above, "Estimated cost" label (12.5px) left, dollar amount (14px mono, tabular-nums, `--tervin-glow-muted`) right, recalculates on Model change.
7. **Footer** — "Cancel" (36px ghost button) and "Launch Agent" (44px, `--tervin-glow-gradient` fill + `--tervin-glow-shadow-violet`, disabled/grey if Model is unset), right-aligned, 12px gap between them.

Post-submit sequence (all client-observable within 300ms of a successful API response): modal exits; source card's status pill crossfades to "Running" (240ms) with a glow-pulse (300ms fade-in); a new node scale-appears in the Orchestration Graph (320ms spring); a new Thread entry appears in the Terminal surface's left column, auto-scrolled into view if that surface is active; a toast notification appears bottom-center for 4s reading "Agent launched — [Role] on [spec title]" with a "View" action button.

Error states: if the launch API call fails (e.g., no valid credential for the selected model), the modal remains open, the "Launch Agent" button reverts to enabled, and an inline error banner appears above the footer (red-outline, 36px, icon + message, e.g. "No API key configured for Claude Opus 4.5 — add one in Settings → Model Providers").
### 4.4 Agents Surface
Table view, columns: Agent (avatar+name, sortable), Role (sortable), Spec (link, sortable), Status (pill, filterable), Duration (mono, sortable), Cost (mono, sortable), Isolation (label), Actions ("Open in Terminal" icon button). Default sort: Status priority (Waiting on you first, then Running, then Done, then Failed), then Duration descending. Row height 48px, zebra-free (hairline separators only, per Tervin's existing "no cards in dense lists" convention carried into this surface). Top of surface: filter bar with role/status/spec-name filters and a search field; the surface's top-nav badge count reflects pending-decision rows only (Status = Waiting on you), not total row count.
### 4.5 Specs Surface
List of spec cards (not board cards — a flatter, denser row style), each row expandable via chevron to reveal: requirements (bulleted), acceptance criteria (checklist style, checked items in green), open questions (each with an inline "Resolve" text input + submit button, and a running list of already-resolved questions collapsed beneath), constraints, target repos (as chips), execution mode, skill profile (badge). Lifecycle pill at the row level: `clarifying` (amber), `approved` (cyan outline), `executing` (violet, glow, pulsing), `done` (green). A spec cannot transition to `executing` from the UI directly — that only happens via a Start Agent Run action from a Board card referencing it, keeping the spec-gate authority with Forge's backend rather than duplicating it client-side.
### 4.6 Settings Surface
Grouped sections in a left-hand settings sub-nav: Appearance (chrome selector: Graphite / Paper / Glow, font/size controls, terminal palette picker), Model Providers (per-provider BYOK key fields, masked input, "Test connection" button per provider), Isolation Defaults (default isolation tier, sandbox resource limits), Integrations (GitHub App connect, Slack webhook, Jira/Linear/Asana/Monday/ClickUp/Trello/GitLab board sync toggles, MCP connector list), Policy (read-only viewer + "Open in editor" for `.tervin/policy.yaml`), Team (SSO/SCIM config, RBAC role table), Notifications (per-event toggle matrix: desktop push, email, Slack).
## 5. Component State Matrix
| Component | Idle | Hover | Focus (keyboard) | Active/Selected | Disabled |
|---|---|---|---|---|---|
| Task card | 1px border | 1.5px border + Elevation 2 | 2px focus ring `--tervin-glow-violet` at 40% opacity, 2px offset | gradient border + glow | 50% opacity, pointer-events none |
| Primary button | gradient fill + glow | brightness +8%, glow radius +4px | 2px focus ring, ring offset 2px | scale 0.98 on press | grey fill, no glow, cursor not-allowed, tooltip explains why |
| Secondary/ghost button | 1px outline, transparent fill | fill `--tervin-glow-panel` at 40% | 2px focus ring | scale 0.98 on press | 40% opacity |
| Segmented control | unselected: muted text, transparent | segment background lightens 5% | 2px focus ring on focused segment | selected: gradient fill, ink text | entire control 50% opacity |
| Toggle switch | track `--tervin-glow-panel-border`, thumb muted | thumb brightens | 2px focus ring around track | track half-gradient, thumb glow when ON | 40% opacity, no interaction |
| Graph node | dim ring, muted fill, 56px | ring brightens | 2px focus ring around node | gradient ring, glow, 60px, caption bolds | n/a |
| Status pill | outline + label + dot, no glow except Running/Waiting | n/a (non-interactive) | n/a | n/a | n/a |
| Nav tab | muted text | text brightens to ink | 2px focus ring under text | 2px gradient underline, ink text | n/a |
## 6. Motion Specification
| Interaction | Duration | Curve | Notes |
|---|---|---|---|
| Modal enter/exit | 180ms / 140ms | ease-out / ease-in | Scale 0.96↔1.0, opacity 0↔1 |
| Card status-pill change | 240ms | ease-in-out | Crossfade text+dot color; glow fades in over additional 300ms |
| Graph node appear | 320ms | spring (damping 0.7, stiffness moderate) | Slight overshoot to 1.05 scale before settling |
| Graph edge flow (active) | 1.2s loop | linear | dash-offset animation, 8px dash / 6px gap |
| Sparkline data point | 200ms | ease-out | New point slides in from right edge, no overshoot |
| Toast notification | 240ms in / 200ms out | ease-out / ease-in | Slide up + fade, auto-dismiss after 4s unless hovered |
| Tab underline movement | 200ms | ease-in-out | Underline slides between tab positions rather than fading |

Global rule: no motion exceeds 400ms; no continuous/looping animation runs faster than 1s or slower than 2s per cycle, avoiding both jitter and sluggishness.
## 7. Accessibility Requirements
Every status pill must carry a text label, never a color-only or icon-only indicator, satisfying both the visual design principle and a screen-reader requirement (`aria-label` mirrors the visible label). Focus rings are mandatory on every interactive element and must be visible against the glassmorphic panel background at a minimum 3:1 contrast ratio, independent of the decorative glow effects. All modals trap focus and return it to the triggering element on close. Color contrast for body text (`--tervin-glow-ink` on `--tervin-glow-panel`) must be measured and reported the same way Tervin's existing Paper Chrome contrast tooling works — reported, not silently enforced, but never allowed to ship unmeasured. Motion-heavy elements (graph edge animation, pulsing glow) must respect `prefers-reduced-motion`, substituting a static state (dim stroke, no pulse) when set.
## 8. Data Model Sketch (Client-Facing)
```
Spec { id, title, status: clarifying|approved|executing|done,
       requirements[], acceptance_criteria[], open_questions[],
       constraints[], repos[], execution_mode, skill_profile }

Thread { id, spec_id?, agent_name, role: planner|coder|tester|reviewer|custom,
         model, isolation: worktree|container|gvisor,
         status: running|waiting|done|failed|paused,
         started_at, cost_usd, tokens_per_sec, branch, worktree_path }

Run { id, thread_id, spec_id, events[] (RunEvent),
      require_approval: bool, approval_status?: pending|approved|denied }

RunEvent { id, run_id, type: start|handoff|approval_request|completion|failure,
           timestamp, actor_role, payload }

BoardCard { id, spec_id, column: backlog|in_progress|review,
            progress_pct, assignees[] }
```

This mirrors Forge's existing `forge_spec`, `forge_coordinator`, and `forge_board` package boundaries, with `Thread` as the client-side projection of a Forge agent run bridged through Tervin's existing local Thread concept.
## 9. API Contract Sketch

> **Retired (spec 023, FR-010).** These paths are not SCF's: its real routes, envelope and
> auth are cited in `specs/042-forge-connected/spec.md`, which is where Tervin reads SCF when
> it is connected. What Tervin took from SCF's designs without connecting to it (traceability,
> the unsigned in-toto statement) is `specs/023-forge/spec.md`. The sketch is kept as written.

```
POST /api/runs
  body: { spec_id, role, model, isolation, require_approval }
  returns: { run_id, thread_id, status: "running" }

GET /api/runs/:id/events   (SSE stream)
  emits: RunEvent objects as they occur

POST /api/runs/:id/approve | /deny
  body: { reason? }

GET /api/board
  returns: { columns: [{ id, cards: BoardCard[] }] }

GET /api/specs/:id
PATCH /api/specs/:id/open-questions/:qid/resolve
```

The Orchestration Graph and Timeline subscribe to the SSE event stream per active run rather than polling, to support the sub-second node-appearance and edge-flow-animation requirements specified in Section 6.
## 10. Open Implementation Questions (Carried Forward)
Three items remain intentionally unresolved pending engineering discovery: the exact bidirectional sync protocol between Tervin's local SQLite Thread store and Forge's Postgres-backed run store; whether the "Glow" chrome ships as a fully validated third Tervin theme subject to the existing token-enforcing test suite, or as an experimental opt-in outside that suite until proven; and the precise latency budget for SSE-driven graph/timeline updates under many (50+) concurrently running agents, which was not addressed in either source repository's current documentation.