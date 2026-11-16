# Implementation Plan: The agent graph

**Branch**: `spec-053-graphs` (made from `redesign-shadcn`) | **Date**: 2026-11-16, amended the same day for the owner's placement decision | **Spec**: [spec.md](spec.md)

**Input**: `spec.md`, read against this branch at `7f9e887`, after spec 048 replaced the Glow design
system with shadcn/ui on Base UI and deleted Glow in its phase 8. This plan replaces the one written
on 2026-11-14 against `v3-p4-models`. That plan's Stage A/Stage B split stands; its file paths,
several of its tasks and every design figure that came from the Glow file do not.

## Summary

The graph leaves the Terminal's 360px column for a surface of its own, **Graph**, under More and
full width, where it is the **Agents** view beside spec 053's **Code** view. There it stops being a
two-view panel with an empty edge layer and becomes a three-view picture (Trace, Threads, Roles)
with an inspector that opens in place, flags for a stall, a bottleneck and a deadline, honest token
meters, and a timeline whose Live and Scrubbed states follow the spec. The Terminal's column stays,
closed by default and opened from the palette, as a compact live preview of the Threads view whose
one control opens the Graph surface.

What changed since the last plan is where it is drawn and what it is drawn with:

1. **The graph has its own surface, and the dock is its preview** (decided by the owner on
   2026-11-16, through the coordinating session). The redesign's pack draws no graph anywhere, the
   owner decided on 2026-11-15 that the features the design does not draw are kept and opened from
   the palette (`docs/superpowers/plans/2026-11-14-road-to-standard.md`, "Decided by the owner on
   2026-11-15"), and spec 048 T054 built the dock that way. On 2026-11-16 the owner gave both graphs
   a surface: "Where the graph lives" below. The Board mount the spec asked for stays obsolete.
2. **Every colour, material and size the spec took from the Glow file is replaced by the theme's
   tokens and the stock components.** No glass, no gradient, no role hues, one radius, a 12px
   floor. Each replacement is named below with the test that holds it.
3. **`dagre` stays.** The last plan removed it in favour of the old design's lane arithmetic.
   Spec 053's code map draws a package dependency graph, which is the layered DAG `dagre` is in
   the tree for (`graph-layout.ts:1-29` argues it). The Trace view gets its lanes as a second,
   small layout function beside `dagre`, not instead of it.

Stage A (no review) is still everything the window can draw from data that already crosses IPC.
Stage B (review first) is still the recorded source of a handoff. The host feed
`fleet_events_since` is **not built**, by the owner's decision (T005), and that is recorded in
`review-gate.md` rather than planned.

## What is built on this branch

| Built | Where | Held by |
|---|---|---|
| The dock: graph over timeline, 360px, on the Terminal surface | `ui/src/surfaces/terminal/Dock.tsx`; mounted at `TerminalSurface.tsx:260-268`; `DOCK_WIDTH` at `useTerminalSurface.ts:34` | `dock.dom.test.tsx` (13 claims) |
| One open flag in the store, persisted under `terminalDockOpen`, **closed by default** | `graphDockOpen` (`ui/src/lib/store.ts:1921`, default `:4849`); `toggleTerminalColumn` (`useTerminalSurface.ts:55`) | `the_terminal_opens_with_the_well_alone_and_both_columns_are_one_palette_row_away` (`terminal.dom.test.tsx:46`) |
| Opened from the palette: "Show the agent graph dock" / "Hide the agent graph dock", category Show | `ui/src/components/CommandPalette.tsx:940-947` | the palette's own tests |
| Closed by a chevron in the tab band, drawn only while the dock is open, labelled "Hide the dock" | `TerminalSurface.tsx:158-169,188`; `useTerminalSurface.ts:103` | `terminal.dom.test.tsx` |
| The graph: Threads and Roles views, circles 56 idle / 60 active, `dagre` left to right, compound clusters | `ui/src/design/tervin/Graph.tsx`, `graph-layout.ts` (moved from `design/glow/` by 048 T098) | `graph.dom.test.tsx` (20), `graph-layout.test.ts` (12) |
| A running node blooms through `--live-filter` under `data-live`; a live edge's dash travels under `data-live` | `Graph.tsx:202-205,242-246`; `@keyframes edge-flow` in `ui/src/design/tervin/app.css:20` | `a_class_starts_a_loop_only_on_something_live` (`motion.test.ts`) |
| The head still has the old structure: "Orchestration graph", a Live pill, and a control band holding the view switch, Auto-follow and Reset view | `Graph.tsx:106-121`; `Dock.tsx:43-77` | `dock.dom.test.tsx`, `graph.dom.test.tsx` |
| The timeline: five kinds, three speeds, Live and Scrubbed, client-side replay | `ui/src/design/tervin/Timeline.tsx` (`TimelineEventKind` at `:59`); `ui/src/surfaces/terminal/useFleet.ts` | `timeline.dom.test.tsx` (16), `usefleet.test.ts` (12) |
| Still as the spec describes it: no edges and "No handoffs recorded" (`useFleet.ts:253-256`), no clusters, a failed Thread drawn idle (`:69-78`), `tool.requested` drawn as an approval (`:88-94`), a node click that leaves for Agents (`:235-241`), `TRACE_PER_SECOND = 1/20` (`:42`), Reset that also resets the view, the playhead and Live (`:274-278`), no pan or zoom and a fit with no ceiling (`Graph.tsx:136`) | | |

So US1 to US6 are all still open, but the part of US1 that moved the flag into the store and gave
the palette a route is done, by spec 048. Under the placement decision that flag, its palette row,
its chevron and the 360px column are the preview's, and the head, the canvas, the timeline and every
claim on them move to the Graph surface (T069, T070).

## Where the graph lives: the Graph surface, and a preview on the Terminal

**Decided by the owner on 2026-11-16, through the coordinating session: the graphs get their own
surface.** The design pack draws no graph (none of the twelve mockups under
`specs/048-redesign-shadcn/design/screens/` mentions a graph, an orchestration view or a dock, and
`design/PROMPT.md` lists the screens without one), so the 2026-11-15 rule put the dock behind the
palette on the Terminal, and this plan's previous revision kept it there. The owner has now given
both pictures, this spec's and spec 053's, one surface with room for them, and kept the Terminal's
column as a preview. That also answers spec 053's D1, which was asked once for both specs.

**The surface.** On this branch `SURFACES` (`ui/src/App.tsx:321`) holds eight: Terminal, Board,
Agents and Review are `primary`; History, Usage (`hidden`, not built), Diagnostics and Settings are
not, so seven are reachable and More holds three. Graph makes nine, eight reachable, and More four.

- Id **`graph`**, label "Graph", one row in `SURFACES`, `primary: false`, placed after History. The
  More menu reads every member that is neither `primary` nor `hidden`
  (`ui/src/shell/MoreMenu.tsx:43`), so it holds History, Graph, Diagnostics and Settings, and the
  sidebar's four places and ⌘1 to ⌘4 do not move.
- **Lazy, inside the one `Suspense` boundary**, a conditional child like Review and History:
  `GraphSurface` in a new `ui/src/surfaces/graph/GraphSurface.tsx`, fetched when it is opened. The
  Terminal stays the only static sibling of the boundary.
- **An action and a status in `lib/keymap.ts`**: `surface.graph` in the action table with
  `keys: ""`, and `{ where: "window" }` in the status table. **No default chord**, as History,
  Diagnostics and Settings have none: spec 048 handed ⌘5 to ⌘0 back to the program in the pane,
  and a default here would take one back. Settings binds it for whoever wants one.
- **A glyph** in `shell/nav-icons.ts`: `Network` from `lucide-react` (present in the installed
  1.66.0). The table is a `Record<Surface, LucideIcon>`, so the union gaining `"graph"` without it
  does not compile.
- **Not in `UNBUILT`.** It lands built: on the day it lands its Agents view draws what the dock drew.
- **A `PageHeader` named Graph**, whose action is the view switch, Agents and Code, drawn only while
  there are two views; until spec 053 lands there is one, and no switch. The view is
  `graphView: "agents" | "code"` in the store, not persisted, set by `showGraph(view)`, the way
  `boardView` and `historyView` are (`store.ts:1937,1946,5010-5025`).
- **One timeline at the surface's foot, under both views.** The playhead is the surface's, so spec
  053's overlay reads the same `cut` and switching views keeps the position. Leaving the surface
  and coming back opens Live.

**The Agents view** is everything this plan builds that the dock drew or was to draw, at full width:
the head (Trace, Threads, Roles, the live dot, Reset), the alert row, the legend row, the canvas with
pan and zoom, and the inspector in place. It has no Close: a surface is left from the sidebar.

**The preview** is the Terminal's right-hand column as spec 048 T054 built it: 360px (`DOCK_WIDTH`,
`useTerminalSurface.ts:34`), the store's `graphDockOpen` persisted as `terminalDockOpen`, closed by
default, opened by the palette's "Show the agent graph dock", closed by the chevron drawn while it is
open. What it draws changes: the Threads view, Live, fitted under the 1.35 ceiling, with no view
switch, no timeline, no alert row, no legend, no inspector, no pan or zoom, and nodes that are a
picture rather than controls; and one control, "Open the graph", which calls `showGraph("agents")`.
It is fed by the same `useFleet`, so a state or a flag the Threads view draws on a Thread, the preview
draws too. It derives nothing and runs no clock while the Terminal is not the surface on screen
(`TerminalSurface`'s `visible`): the Terminal is never unmounted, so without that a second
derivation would run behind the Graph surface. The width stays 360, because nothing has measured a
narrower one and `specs/048-redesign-shadcn/seen.md` measured this one.

Consequences:

- **The Board mount stays obsolete** (US1.1, FR-001's Board half, old T017). The redesign's Board
  (`Board.html`) has no "Show orchestration graph" button, and nothing in `ui/src/surfaces/board/`
  mentions the graph.
- **The toast's "Graph" action opens the Graph surface** on the Agents view's Threads view with that
  Thread selected (US1.3). In the Threads view the selection is `activeThread` (FR-008), so the action
  is `showGraph("agents")` plus the Agents view's own view, which T023 moves into the store.
- **Spec 053's code map is the surface's Code view**, not a fourth view of the dock. Its palette row
  "Show the code map" calls `showGraph("code")`.
- **What loads at launch.** The preview is drawn by the static Terminal, so `Graph.tsx`,
  `graph-layout.ts`, `dagre` and `useFleet.ts` stay in the entry chunk, where the dock already has
  them. What the surface adds, `GraphSurface.tsx`, the Agents view's head, alert row, legend and
  inspector, and all of spec 053's window code, is in the lazy chunk. `app.codesplit.test.ts` holds
  that with a marker on `GraphSurface`'s root, never on `Graph.tsx`, which the entry chunk carries.

## What the redesign changed, and what replaces each Glow figure

Each line names the spec text it corrects (spec.md now carries the same list) and what holds the
replacement.

| The spec says (from the Glow file `D`) | Under spec 048 | Held by |
|---|---|---|
| Aside ground `rgba(13,14,20,0.5)` under `--glass` blur; `.terminal-dock` joins `GLASS` in `chrome.test.ts` | `bg-card` with `border-l`, as `TerminalSurface.tsx:263` draws it. No file blurs a backdrop | `nothing_blurs_a_backdrop_and_nothing_draws_a_gradient_but_the_logo` (`design/tailwind-usage.test.ts`); `chrome.test.ts` and `terminal.css` are deleted |
| Trace selected on `--grad`; the timeline's elapsed rail on `--grad` | The pressed `ToggleGroupItem` state; the elapsed rail in `bg-primary` | the same test |
| Node tint = `Role.colour` at 15%; `#B8BAC6`, `#F5B860`, `#8B5CF6`, cyan and red per kind | No hex anywhere in a redrawn file. A role is told apart by its glyph and its name (`RoleIcon`, `design/tervin/roles.tsx:1-6`: "the theme has no role hues"). Node fill stays `fill-primary/15` | `no_colour_is_written_outside_the_theme_file` (`tailwind-usage.test.ts`) |
| Edge kinds by colour: cyan handoff, amber gate, red blocked, violet spawn and join | Edge kinds by dash pattern and the word in the path's `<title>`; `stroke-muted-foreground`, and `stroke-primary` only while live. The theme has no amber, cyan or violet token | the same test; owner question Q10 |
| Flags in `#F5B860` (stalled, bottleneck) and `#F0716B` (deadline) | A flag is a glyph and a sentence. Stalled and bottleneck in `foreground`; a deadline that fails open in `destructive` | `every_dot_says_whether_it_is_the_state_or_only_the_colour_on_it` (`dots.test.ts`); Q10 |
| A "You" node for an open request | The node says "Waiting" in words with the dashed ring it already draws (`Graph.tsx:247,285-295`). It does not read `--attention`: `Graph.tsx` is not one of the files allowed to | `the_attention_colour_is_read_by_the_waiting_components_and_no_other_file`; owner question Q9 |
| Controls at 22, 26, 30 and 34px, radius 7; decision 2 | The stock components' own heights (`Button` sizes, `ToggleGroup`), one radius | `the_radius_is_one_value` (`theme.test.ts`). Decision 2 is obsolete |
| Mono labels at 10.5 and 11px | 12px, or a site named in `type-floor.test.ts` with its reason | `draws_no_text_below_it_but_the_sites_named_as_kept` |
| `Chip` gains an amber tone for Flagged only (FR-010) | A stock `Toggle` with `aria-pressed` and a label that says on or off | the dom test in T037 |
| The node spring-in in `glow.css` | Already gone with `glow.css`; nothing replaces it | `nothing_of_the_old_system_remains` |
| Pulse and dash under selectors listed in `design/live.ts` | `live.ts` is deleted; a loop is allowed only under `data-[live]` or a `[data-live]` selector, 1 to 2 seconds, with a reduced-motion stop | `a_class_starts_a_loop_only_on_something_live`, `every_infinite_keyframe_runs_between_one_and_two_seconds` (`motion.test.ts`) |
| Quiet chrome (`appearance.quietChrome`) | Gone; the four Readouts switches. Neither the graph nor its preview is a readout, and a flag is never one | CLAUDE.md, "Readouts are off by default" |
| Photograph under Glow and Paper (old T052) | Under the light and the dark theme | T052 |

What the redesign did **not** change: every behavioural claim. An edge only from an event that
named both ends, "observed" where Tervin cannot intercept, tokens per turn and never a rate, a
stall measured as an absence, the gap mark on a track that was not recorded from its start.

**Amended 2026-11-16 for review round 1** (`docs/superpowers/plans/2026-11-16-graphs-review-round1.md`,
findings 5 and 6). The track's bounds are every recorded event's timestamp, and its dots stay the
milestones (built: `spans_every_recorded_event_and_draws_dots_only_for_the_milestones`), because the
playhead cuts reads and patches too and one after the last milestone has to be reachable. And a stored
Thread whose events reach `thread_events`' 5,000 cap lacks its **end**, not its beginning:
`read_thread_events` (`crates/block-engine/src/store.rs`) reads `ORDER BY rowid ASC LIMIT`. The read is
kept and the track says so at its right edge (T046), for the reason in `review-gate.md` section B.

## What the graph can draw today with no new command

Unchanged from the last plan, re-checked on this branch:

| Drawn | From | Already crosses IPC as |
|---|---|---|
| A node per Thread, with `failed` as its own state | `ThreadView.state` | `thread://state`, `thread_start` |
| Tool nodes and `calls` edges | `tool.requested` / `tool.completed`, joined by `tool_use_id` (`crates/tervin-core/src/events.rs:312-330`) | the Thread's event stream |
| Gate nodes, `gate` and `blocked` edges from the agent | `permission.requested` / `granted` / `denied`, joined by `request_id` (`events.rs:484-511`) | the Thread's event stream |
| Subagent nodes and `spawn` edges | `subagent.progress` / `subagent.finished` (`events.rs:338-359`); `tool.requested.parent_tool_use_id` | the Thread's event stream |
| "Launched from Task T-14": a cluster and an inspector row | a sealed Run carrying `thread_id` and `task_id` (`ui/src/lib/api.ts:1636,1648`) | `run_list` |
| Task key, Spec slug | `Task.key`, `Task.spec_id`, `SpecSummary.slug` | `task_list`, `spec_list` |
| The Roles fold and Default mode | `ThreadView.role.id` joined to `role_list`'s `Role` | `role_list` (`crates/tervin-app/src/work.rs:1236`) |
| "Began from a packet Tervin built" | `handoff.received` (`events.rs:559-564`), written by the host at `crates/tervin-app/src/commands.rs:5567` | the Thread's event stream |
| Stall, bottleneck and deadline flags | event `ts`, `duration_ms`, `ApprovalRequest.holds_until` through `deadlineKind` (`ui/src/lib/deadline.ts:43`) | events, `ThreadView.permissions` |
| Tokens last turn, with the gap named | `costPoints` (`COST_SERIES_POINTS = 60`, `store.ts:4672`) | `cost.updated` |
| The track of a Thread from an earlier session | stored events | `thread_events` (`commands.rs:5161`, capped at 5000) |

All six commands are in `generate_handler!` with an `invoke()` caller in `api.ts` today.

**Not drawable today, and not drawn** (unchanged): a handoff edge between two Threads (the receipt
names the prompt, not the source Thread; the source is known to the host as
`taken.snapshot().from_thread`, `commands.rs:5474`, and nowhere recorded); "launched by" between two
Threads (no field records a parent Thread); an edge from a tool node to its gate
(`permission.requested` carries no `tool_use_id`).

## Technical Context

**Language/Version**: TypeScript (React 19) for Stage A; Rust 1.82 MSRV for Stage B only.

**Primary Dependencies**: none added and none removed. `dagre` stays (see Summary, item 3).

**Storage**: none. No SQLite schema change in either stage; a new event field is stored as JSON in
the existing events table and takes no `SCHEMA_VERSION`.

**Testing**: `pnpm exec vitest run --maxWorkers=4` (pure tests for `fleet.ts` and `graph-layout.ts`;
dom tests for `Graph`, `Timeline`, the Graph surface and its Agents view, the preview, the Terminal
surface); one real-window measurement under
`tests/e2e`; `cargo test --workspace --no-fail-fast` for Stage B against a real `Store` in a
temporary directory.

**Target Platform**: macOS.

**Performance Goals**: none asserted. Frame time at 200 and 500 nodes is measured (T050) and
written to `docs/PERFORMANCE.md` (T051).

**Constraints**:

- *An edge is drawn only if an event named both of its ends.* Unchanged.
- *State that changes per frame does not live in React.* Pan and wheel zoom write a `transform`
  through a ref; React state is written once, at the gesture's end, for the Reset title.
- *Glow marks something running, and nothing else.* The bloom and the travelling dash only under
  `data-live`; the light theme sets `--live-glow` and `--live-filter` to `none`, so the light-theme
  picture is told by ring and word alone, which the dom tests assert in both themes.
- *The attention colour means waiting on you.* The graph does not read it (Q9).
- *No colour outside the theme file.* Every ink is a token utility.
- *A count has no denominator.* "3m 12s of 12m 48s" is a position on a recorded span the reader
  set; "live, 12m 48s so far" is an elapsed time. No bar is added.
- *No rate without its interval.* R8 stands.
- *One navigation, one list.* The Graph surface is one row in `SURFACES`; the sidebar's More menu,
  the palette's place rows and the keymap's dispatch read it. The preview's palette row and chevron
  already exist. "Open in Terminal", "Open the graph" and the toast's "Graph" action use ids from
  `SURFACES`.
- *The Terminal is the only static sibling of the `Suspense` boundary.* The Graph surface is lazy
  and conditional inside it, like Review and History.

**Scale/Scope**: one new surface folder, `ui/src/surfaces/graph/` (the surface, its Agents view,
`fleet.ts`, and `useFleet.ts` moved from `surfaces/terminal/`); about 16 edited UI files, counting the
six that write a surface id or a surface count; about 9 edited or new test files; one new e2e file;
CLAUDE.md, the README and 5 documents under `docs/`, most of them for one count in T069's commit.
Stage B: one event field or variant, one write in `send_handoff`, one match arm in `disclosure.rs`.

## Constitution Check

| Principle | Status | How |
|---|---|---|
| I Honesty | Pass | Edges only from events naming both ends; the receipt drawn as a receipt; "observed" where Tervin cannot intercept; every unreported value says so; the gap mark. |
| II Real-thing testing | Pass, with a stated limit | `fleet.ts` tested on real event shapes; jsdom lays nothing out, so fit, pan and zoom are asserted on the arithmetic and the written transform and photographed once in the real window (T052). |
| III Consent | Pass | Nothing is sent anywhere. |
| IV Gate integrity | Pass with required review | Stage B's event change has its plan in `review-gate.md` section A and an adversarial review before code. Stage A touches no rules, approvals, audit, seal, schema, command or hook. |
| V Out-of-process | Pass | No runtime linked in. |
| VI Host neutrality | Pass | `fleet.ts` reads the provider-neutral vocabulary; a `spawn` edge appears wherever `subagent.progress` does, whatever the runtime. |
| VII One list | Pass | Node, edge and flag kinds are one exported table each in `fleet.ts`; the Graph surface is one row in `SURFACES`, and its views are one list (`GRAPH_VIEWS`) that 053's Code view joins. The preview and the Agents view read one `useFleet`, so they cannot disagree. |
| VIII Smallest change | Pass | No dependency added or removed, no crate, no command. One surface, by the owner's decision of 2026-11-16, which is a row in the one list and not a second navigation. |

## Spec claims checked against this branch

Re-verified on 2026-11-16: every location in the "What is built" table; `GraphView = "threads" |
"roles"` (`graph-layout.ts:34`) and four states (`:37`); 56 and 60 (`:132-133`); `rankdir: "LR"`
(`:170`); `fleet_graph`, `fleet_events_since`, `fleet_status` and `fleet://` absent from `crates`,
`ui/src` and `tests`; `ThreadView.role` as `{ id, name }` (`store.ts:2829`); `handoff.received` and no
`handoff.sent`; `from_thread` held only in `handoff_snapshots.rs:37` and `commands.rs:5269,5474`;
`deadlineKind` at `deadline.ts:43`; `edge-flow` at `design/tervin/app.css:20`.

Found false on this branch, beyond the findings the last plan recorded (which stand):

1. **Every `ui/src/design/glow/` path** in spec.md and the old tasks is now `ui/src/design/tervin/`
   (048 T098). `glow.css`, `Chip.tsx`, `terminal.css`, `live.ts`, `chrome.test.ts`,
   `components.test.ts`, `dim.test.ts`, `tokens.test.ts` and `base.css` no longer exist.
2. **The dock defaults to closed**, not open (FR-001 said "defaults to open"; 048 T054 and
   `seen.md` "The Threads column and the dock (T054)": with both columns open at the default window
   the terminal held 60 columns).
3. **The Terminal re-open question is answered** (decision 5): the palette opens, the chevron
   closes.
4. **`useAgents.ts` still draws every row as `custom`** for the role glyph (`useAgents.ts:250-253`),
   so the Roles inspector's "Filter Agents by role" (T041) lands on a surface that does not yet
   group by role. The filter is still by `ThreadView.role.id`; it is unaffected.

## Open questions

Each is a task in `tasks.md` Phase 0 with the default this plan builds on.

- **Q1** (decision 1) Where the legend, view note and filter sit. Default: one row under the alert
  row, stock control heights.
- **Q2** obsolete: the redesign's one geometry answers it.
- **Q3** (decision 3) Threads with no role in the Roles view. Default: in no node.
- **Q4** decided 2026-11-14: spec 010 builds the recorded handoff source.
- **Q5** decided 2026-11-14: `fleet_events_since` is not built; `thread_events` serves the
  relaunch case.
- **Q6** (decision 4) Readout or wall clock in the stamp slot. Default: the readout, the wall clock
  as its `title`.
- **Q7** The tool-to-gate edge. Default: the gate is joined to the agent only.
- **Q8** obsolete: decided 2026-11-15 and built by 048 T054.
- **Q9** (new) May a node waiting on you read the attention colour? `Graph.tsx` would join the list
  in `the_attention_colour_is_read_by_the_waiting_components_and_no_other_file`. Default: no; the
  waiting slot at the top of the sidebar already says it, and the node says "Waiting" in words.
- **Q10** (new) The theme has no amber, cyan or violet token. Default: no token is added (adding one
  changes the design pack's `tervin-theme.css`, which `every_token_holds_the_value_the_design_pack_gives_it`
  holds), and kinds and flags are told apart by dash, glyph and word, with `destructive` only for a
  deadline that fails open.
- **Q11** decided 2026-11-16 by the owner, through the coordinating session: the graphs get their own
  surface, Graph, under More, with Agents and Code as its views; the Terminal column stays as a live
  preview of the agent graph (`tasks.md` T068).

## Review gates

Stage A changes no rules, approvals, audit, seal, schema, command or hook. Calling a command that is
already registered from a second place is not a change to the surface.

**The placement adds no gated change.** A surface is a row in `SURFACES`, a lazy import and a branch
in `App.tsx`, a member of the `Surface` union and a view field in `store.ts`, an action and a status
in `lib/keymap.ts`, and a glyph: window code. It adds no Tauri command, event, SQLite schema or
shell hook, and touches neither the rules engine nor the ledger. The host keeps no list of surfaces
(nothing under `crates/tervin-app/src` names a window surface; checked 2026-11-16), and a keymap
action is not an IPC command. `review-gate.md`
is amended only where it said "the dock" inside a claim (sections A.5 and B); no proposal in it
changes, and section A's question is the same.

| Change | Why it is gated | Where planned | Gated tasks |
|---|---|---|---|
| The source Thread of a handoff becomes a recorded fact | A change to the event vocabulary that crosses IPC as a payload, to what the host writes in `send_handoff`, and to an event `disclosure.rs:689` reads | `review-gate.md`, section A | T055, T056 |
| `fleet_events_since(seq)` | A new Tauri command | `review-gate.md`, section B: **not built** by the owner's decision; the section says what would reopen it | none |
| An e2e route to seed 200 Threads, only if T049 finds none | Would be a new command or e2e hook | `review-gate.md`, section C | T049 stops and is recorded as not done |

The review is requested as `codex exec --sandbox read-only` against `review-gate.md`, which the
owner allowed on 2026-11-14, and its findings and their resolution are written into the same file.

## Project Structure

### Documentation (this feature)

```text
specs/010-fleet-graph/
├── spec.md          # kept; corrected where the redesign made it false
├── plan.md          # this file
├── tasks.md         # re-planned
└── review-gate.md   # sections A to C
```

### Source Code (repository root)

```text
ui/src/surfaces/graph/                 # NEW folder (T069); joins REDRAWN_FOLDERS whole
├── GraphSurface.tsx                   # NEW: PageHeader, the view switch, the view, the timeline
├── graphsurface.dom.test.tsx          # NEW
├── AgentGraph.tsx                     # moved from terminal/Dock.tsx by T069: the head, alert row, legend row, canvas, inspector
├── agentgraph.dom.test.tsx            # the graph's claims, moved from terminal/dock.dom.test.tsx by T069
├── fleet.ts                           # NEW: pure derivation (nodes, edges, clusters, flags, rows, meters)
├── fleet.test.ts                      # NEW
├── fleet.fixture.ts                   # NEW: builders shared by the tests
├── useFleet.ts                        # moved from terminal/ by T069; playhead, selection, filter, clock; calls fleet.ts
└── usefleet.test.ts                   # moved with it
ui/src/surfaces/terminal/
├── Dock.tsx                           # edit (T070): the preview
├── dock.dom.test.tsx                  # edit (T070): the preview's claims
└── TerminalSurface.tsx                # edit (T070): hands the preview its `visible`
ui/src/App.tsx                         # T069: the SURFACES row, the lazy import, the branch
ui/src/lib/store.ts                    # T069: `graph` in Surface, graphView, showGraph; T023: the Agents view's view
ui/src/lib/keymap.ts                   # T069: surface.graph, no default chord, and its status
ui/src/shell/nav-icons.ts              # T069: the glyph
ui/src/design/redrawn.ts, design/tailwind.css   # T069: surfaces/graph in, terminal/useFleet.ts out
ui/src/design/tervin/
├── graph-layout.ts          # edit: "trace" view and its lanes beside dagre; fit with a ceiling
├── graph-layout.test.ts     # edit
├── Graph.tsx                # edit: shapes, pan and zoom by ref; the heading, the Live pill and the band leave
├── graph.dom.test.tsx       # edit
├── Timeline.tsx             # edit: readout slot, gap mark, titles
└── timeline.dom.test.tsx    # edit
ui/src/surfaces/agents/      # edit: useAgents.ts role filter and its test (T041)
ui/src/lib/strings.ts        # edit: every sentence of the graph and the preview
ui/src/design/type-floor.test.ts   # edit only if a site is kept below 12px, with its reason
tests/e2e/fleet-scale.e2e.ts # NEW
docs/COMPONENTS.md, docs/PERFORMANCE.md, docs/superpowers/TODO.md   # edit
CLAUDE.md, README.md, docs/ARCHITECTURE.md, docs/ACCESSIBILITY.md   # T069: the surface count and More's members

Stage B only:
crates/tervin-core/src/events.rs        # the handoff source
crates/tervin-app/src/commands.rs       # send_handoff writes it
crates/tervin-app/src/disclosure.rs     # the match arm
ui/src/lib/api.ts                       # the type
```

`Dock.tsx` and `useFleet.ts` are in `REDRAWN_FILES` (`ui/src/design/redrawn.ts`) today. `Dock.tsx`
stays there; `useFleet.ts` leaves with its `@source` line when T069 moves it, because
`surfaces/graph` joins `REDRAWN_FOLDERS` whole: it is a new folder with no old class name in it,
which is the condition `redrawn.ts` sets for a folder.

**Structure Decision**: the graph moves to `ui/src/surfaces/graph/`, the folder of the surface it is
drawn on. The preview stays in `ui/src/surfaces/terminal/` as `Dock.tsx`, keeping the file, the flag,
the palette row and the chevron spec 048 built, and imports `useFleet` across the folder. Derivation
lives in `fleet.ts` and not in `ui/src/lib`, so `exports.reachable.test.ts` is not engaged.

## Consistency tests this plan engages

| Test | What moves with what | Task |
|---|---|---|
| `design/tailwind-usage.test.ts` (no colour, no blur, no gradient, attention readers, Tailwind's folders) | every new class in `Graph.tsx`, `AgentGraph.tsx`, `GraphSurface.tsx`, `Dock.tsx`, `Timeline.tsx` | T018, T027, T030, T036, T037, T069, T070 |
| `design/motion.test.ts` | the live dot's pulse and the edge dash under `data-live`; one-shots under 400ms | T018, T027 |
| `design/dots.test.ts` | the alert dot, legend dots, gap mark and live dot each declare their kind | T018, T036, T037, T044 |
| `design/type-floor.test.ts` | any label under 12px | T018 |
| `design/theme.test.ts` | not engaged unless Q10 is answered "add a token" | none by default |
| `components/empty.dom.test.tsx` | the graph's and the preview's "No agents running" and any new empty sentence are registered sites; the census gains every new file under `surfaces/graph/`; `UnbuiltSurface.tsx`'s "One of the eight surfaces is not built" and the pattern `counts_the_surfaces_it_draws_an_absence_for` reads it with both say nine | T018, T031, T069, T070 |
| `lib/docs.evidence.test.ts`, `design/test-counts.test.ts` | any document citing a test this plan renames, moves or deletes | T010, T053, T069 |
| `design/design-doc.test.ts`, `docs/COMPONENTS.md` | the Graph and Timeline rows (`COMPONENTS.md:147-148`) | T053 |
| `lib/severity.test.ts` | a new event name, Stage B only | T055 |
| `lib/docs.claudemd.test.ts` | CLAUDE.md's "There are nine surfaces and exactly one list of them", against `SURFACES` | T069 |
| `lib/docs.readme.test.ts` | the README's "## Nine surfaces", and "Graph" in that section | T069 |
| `app.codesplit.test.ts` | `./surfaces/graph/GraphSurface` in `LAZY`, and in `LAZY_MARKERS` as `graph-surface` | T069 |
| `app.keybindings.dom.test.tsx` | `surface.graph` in the action and status tables (`every_surface_in_the_one_list_has_an_action_and_a_status_and_no_other_id_does`) and in `NO_DEFAULT_CHORD` | T069 |
| `design/tailwind-usage.test.ts` (the `@source` lines held equal to `redrawn.ts`) | `surfaces/graph` in `REDRAWN_FOLDERS`; `surfaces/terminal/useFleet.ts` out of `REDRAWN_FILES` | T069 |
| `components/accessibility.dom.test.tsx`, `shell/shell.dom.test.tsx` | read `SURFACES`, so the new surface is swept for unnamed controls and walked for the current-place mark with no edit; they must pass | T069 |

## Complexity Tracking

| Deviation | Why | Simpler alternative rejected because |
|---|---|---|
| Two layout functions in `graph-layout.ts` | Trace is a column per Thread in time order, which a layered layout does not produce; Threads, Roles and 053's code map are graphs `dagre` lays out | Removing `dagre` (the last plan) would leave 053 hand-rolling a Sugiyama layout, which the module's own header refuses |
| Pan and zoom bypass React state | Per-frame state does not live in React | A `useState` transform re-renders every node per pointer move |
| The graph is drawn in two places, the surface and the preview | The owner's decision: the surface has the room, and the Terminal keeps sight of its agents | A second, lighter derivation for the preview would be two answers to "what state is this Thread in" that could disagree; one `useFleet` feeds both |
