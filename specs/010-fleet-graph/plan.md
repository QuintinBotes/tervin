# Implementation Plan: The orchestration graph dock

**Branch**: `spec-053-graphs` (made from `redesign-shadcn`) | **Date**: 2026-11-16 | **Spec**: [spec.md](spec.md)

**Input**: `spec.md`, read against this branch at `7f9e887`, after spec 048 replaced the Glow design
system with shadcn/ui on Base UI and deleted Glow in its phase 8. This plan replaces the one written
on 2026-11-14 against `v3-p4-models`. That plan's Stage A/Stage B split stands; its file paths,
several of its tasks and every design figure that came from the Glow file do not.

## Summary

The dock stops being a two-view panel with an empty edge layer and becomes a three-view aside
(Trace, Threads, Roles) with an inspector that opens in place, flags for a stall, a bottleneck and
a deadline, honest token meters, and a timeline whose Live and Scrubbed states follow the spec.

What changed since the last plan is where it is drawn and what it is drawn with:

1. **The dock is on the Terminal only, closed by default, and opened from the palette.** The
   redesign's pack draws no graph anywhere, and the owner decided on 2026-11-15 that the features
   the design does not draw are kept and opened from the palette
   (`docs/superpowers/plans/2026-11-14-road-to-standard.md`, "Decided by the owner on
   2026-11-15"). Spec 048 T054 built that. The Board mount the spec asked for is obsolete.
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
the palette a route is done, by spec 048.

## Where the graph lives in the redesigned shell

**The design pack shows none.** None of the twelve mockups under
`specs/048-redesign-shadcn/design/screens/` mentions a graph, an orchestration view or a dock
(`grep -l "graph\|Graph"` over the HTML is empty), and `design/PROMPT.md` lists the screens without
one. Spec 048's decision 3 defaulted every feature with no place in the design to "opens from the
palette; nothing is deleted", and the owner confirmed it on 2026-11-15 for the graph dock by name.

**So it stays where it is, which is the least surprising place:** the right-hand column of the
Terminal surface, closed when the Terminal opens, opened by the palette row, closed by the chevron
that is drawn while it is open. Nothing in this plan adds a route to it. Three consequences:

- **The Board mount is obsolete** (US1.1, FR-001's Board half, old T017). The redesign's Board
  (`Board.html`) has no "Show orchestration graph" button and the owner's decision put undrawn
  features behind the palette. The Board's absence row for the graph is already gone: nothing in
  `ui/src/surfaces/board/` mentions the graph.
- **The toast's "Graph" action returns to the Terminal with the dock open**, not to the Board
  (US1.3). It calls `setSurface("terminal")` and opens the dock through `toggleTerminalColumn`
  only if it is closed.
- **Spec 053's code map is a fourth view in this same dock** ("Code", beside Trace, Threads and
  Roles), opened by its own palette row. Both specs then share one canvas, one timeline and one
  open flag. Whether either picture should leave the 360px column for a surface of its own is
  053's owner question Q1, asked once for both.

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
| Quiet chrome (`appearance.quietChrome`) | Gone; the four Readouts switches. The dock is not a readout, and a flag is never one | CLAUDE.md, "Readouts are off by default" |
| Photograph under Glow and Paper (old T052) | Under the light and the dark theme | T052 |

What the redesign did **not** change: every behavioural claim. An edge only from an event that
named both ends, "observed" where Tervin cannot intercept, tokens per turn and never a rate, a
stall measured as an absence, the gap mark on a track that was not recorded from its start.

## What the dock can draw today with no new command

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
dom tests for `Graph`, `Timeline`, `Dock`, the Terminal surface); one real-window measurement under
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
- *One navigation.* The palette row and the chevron already exist. "Open in Terminal" and the
  toast's "Graph" action use ids from `SURFACES`.

**Scale/Scope**: one new UI module (`fleet.ts`), about 10 edited UI files, 7 edited or new test
files, one new e2e file, 3 documents. Stage B: one event field or variant, one write in
`send_handoff`, one match arm in `disclosure.rs`.

## Constitution Check

| Principle | Status | How |
|---|---|---|
| I Honesty | Pass | Edges only from events naming both ends; the receipt drawn as a receipt; "observed" where Tervin cannot intercept; every unreported value says so; the gap mark. |
| II Real-thing testing | Pass, with a stated limit | `fleet.ts` tested on real event shapes; jsdom lays nothing out, so fit, pan and zoom are asserted on the arithmetic and the written transform and photographed once in the real window (T052). |
| III Consent | Pass | Nothing is sent anywhere. |
| IV Gate integrity | Pass with required review | Stage B's event change has its plan in `review-gate.md` section A and an adversarial review before code. Stage A touches no rules, approvals, audit, seal, schema, command or hook. |
| V Out-of-process | Pass | No runtime linked in. |
| VI Host neutrality | Pass | `fleet.ts` reads the provider-neutral vocabulary; a `spawn` edge appears wherever `subagent.progress` does, whatever the runtime. |
| VII One list | Pass | Node, edge and flag kinds are one exported table each in `fleet.ts`; the view list is one table that 053's Code view joins. |
| VIII Smallest change | Pass | No dependency added or removed, no crate, no surface, no command. |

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

## Review gates

Stage A changes no rules, approvals, audit, seal, schema, command or hook. Calling a command that is
already registered from a second place is not a change to the surface.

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
ui/src/surfaces/terminal/
├── fleet.ts                 # NEW: pure derivation (nodes, edges, clusters, flags, rows, meters)
├── fleet.test.ts            # NEW
├── fleet.fixture.ts         # NEW: builders shared by the tests
├── useFleet.ts              # edit: playhead, selection, filter, clock; calls fleet.ts
├── usefleet.test.ts         # edit
├── Dock.tsx                 # edit: the head, alert row, legend row, inspector
└── dock.dom.test.tsx        # edit
ui/src/design/tervin/
├── graph-layout.ts          # edit: "trace" view and its lanes beside dagre; fit with a ceiling
├── graph-layout.test.ts     # edit
├── Graph.tsx                # edit: shapes, pan and zoom by ref; the heading, the Live pill and the band leave
├── graph.dom.test.tsx       # edit
├── Timeline.tsx             # edit: readout slot, gap mark, titles
└── timeline.dom.test.tsx    # edit
ui/src/surfaces/agents/      # edit: useAgents.ts role filter and its test (T041)
ui/src/lib/strings.ts        # edit: every dock sentence
ui/src/design/type-floor.test.ts   # edit only if a site is kept below 12px, with its reason
tests/e2e/fleet-scale.e2e.ts # NEW
docs/COMPONENTS.md, docs/PERFORMANCE.md, docs/superpowers/TODO.md   # edit

Stage B only:
crates/tervin-core/src/events.rs        # the handoff source
crates/tervin-app/src/commands.rs       # send_handoff writes it
crates/tervin-app/src/disclosure.rs     # the match arm
ui/src/lib/api.ts                       # the type
```

`Dock.tsx` and `useFleet.ts` are in `REDRAWN_FILES` (`ui/src/design/redrawn.ts`); `fleet.ts` joins
that list in the commit that creates it if it writes a class string, which it should not.

**Structure Decision**: the dock stays in `ui/src/surfaces/terminal/`, where its only mount is.
Derivation lives in `fleet.ts` and not in `ui/src/lib`, so `exports.reachable.test.ts` is not
engaged.

## Consistency tests this plan engages

| Test | What moves with what | Task |
|---|---|---|
| `design/tailwind-usage.test.ts` (no colour, no blur, no gradient, attention readers, Tailwind's folders) | every new class in `Graph.tsx`, `Dock.tsx`, `Timeline.tsx` | T018, T027, T030, T036, T037 |
| `design/motion.test.ts` | the live dot's pulse and the edge dash under `data-live`; one-shots under 400ms | T018, T027 |
| `design/dots.test.ts` | the alert dot, legend dots, gap mark and live dot each declare their kind | T018, T036, T037, T044 |
| `design/type-floor.test.ts` | any label under 12px | T018 |
| `design/theme.test.ts` | not engaged unless Q10 is answered "add a token" | none by default |
| `components/empty.dom.test.tsx` | the dock's "No agents running" and any new empty sentence are registered sites | T018, T031 |
| `lib/docs.evidence.test.ts`, `design/test-counts.test.ts` | any document citing a test this plan renames or deletes | T010, T053 |
| `design/design-doc.test.ts`, `docs/COMPONENTS.md` | the Graph and Timeline rows (`COMPONENTS.md:147-148`) | T053 |
| `lib/severity.test.ts` | a new event name, Stage B only | T055 |
| `docs.claudemd.test.ts`, `docs.readme.test.ts` | not engaged: the surface count stays eight | none |

## Complexity Tracking

| Deviation | Why | Simpler alternative rejected because |
|---|---|---|
| Two layout functions in `graph-layout.ts` | Trace is a column per Thread in time order, which a layered layout does not produce; Threads, Roles and 053's code map are graphs `dagre` lays out | Removing `dagre` (the last plan) would leave 053 hand-rolling a Sugiyama layout, which the module's own header refuses |
| Pan and zoom bypass React state | Per-frame state does not live in React | A `useState` transform re-renders every node per pointer move |
