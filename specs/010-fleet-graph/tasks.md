# Tasks: The agent graph

**Input**: Design documents from `specs/010-fleet-graph/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [review-gate.md](review-gate.md)

**Re-planned 2026-11-16** against `spec-053-graphs` (from `redesign-shadcn`, at `7f9e887`). Task ids
are the 2026-11-14 ids, kept so that the references to them elsewhere (`road-to-standard.md` names
T001 to T008) still land. A task the redesign built is marked `[x] [BUILT: ...]`; a task it made
pointless is marked `[x] [OBSOLETE: ...]` with the reason, so nothing picks either up. A task whose
substance stands but whose files or figures moved is rewritten in place.

**Amended the same day for the owner's placement decision (T068).** The graph is the Agents view of
a new Graph surface, and the dock's column on the Terminal is its preview. T068 to T070 are new. A
task whose place changed is rewritten in place and marked "(placement)": the dock's head, canvas,
inspector, flags and timeline tasks become the Agents view's (T001, T016, T018, T021 to T023, T031,
T033, T036, T037, T040, T046, T049, T052, T057, T065); the open flag, its palette row and its
chevron become the preview's (T011, T012, and T070 for what the column now draws); the rest are
unchanged.

**Tests**: required (Principle II). Every task names its test first, as a claim about behaviour, and
that test must fail before the implementation in the same task is written. A dom test reads the class
or the attribute. jsdom lays nothing out, so fit, pan and zoom are asserted on the arithmetic and the
written `transform`, and T052 photographs them once in the real window.

**Gate**: Stage A (T009 to T053, T069, T070) changes no rules, approvals, audit, seal, SQLite schema,
Tauri command or shell hook. The Graph surface is a row in `SURFACES` and window code, none of
those, and the host keeps no list of surfaces. Stage B: `review-gate.md` section A and its
adversarial review before T055 and T056. No task takes a `SCHEMA_VERSION`.

**The rule every edge task carries**: an edge is drawn only from an event that named both of its
ends. Nothing is joined by list order, a shared directory, a title, or text inside a prompt.

**The rules every drawing task carries** (spec 048): no colour outside the theme file, no blur, no
gradient, glow only under `data-live`, the attention colour only in the files allowed it, one radius,
12px text, and a state always said in a glyph or a word as well as a colour.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an incomplete task)
- **[Story]**: US1 to US6 from spec.md
- **[REVIEW]**: changes a surface CLAUDE.md gates; its plan in `review-gate.md` and the review come first
- **[BLOCKED: owner]**: an owner decision, with the question and the default the plan assumes

---

## Phase 0: Owner decisions

Only Stage B waits on an answer, and both of its questions are answered. The others have a default
Stage A builds on; an answer that differs reopens the task named beside it.

- [ ] T001 [BLOCKED: owner] (placement) Where do the legend, view note and filter sit, given no design draws a slot for them? Default: one row under the alert row of the Graph surface's Agents view, legend left, filter right, at the stock control height (spec decision 1). The preview draws none of the three. Reopens T037.
- [x] T002 [OBSOLETE: spec 048] The design's off-scale numbers (22, 26, 30 and 34px controls, radius 7, 10.5 and 11px labels). The redesign has one geometry: the stock components' heights, one radius (`the_radius_is_one_value`), and a 12px floor (`draws_no_text_below_it_but_the_sites_named_as_kept`). There is nothing left to round.
- [ ] T003 [BLOCKED: owner] Is a Thread with no role absent from the Roles view, or drawn in a "no role" bucket? Default: absent, per R5 (spec decision 3). Reopens T039.
- [x] T004 [DECIDED by the owner 2026-11-14: spec 010] Spec 010 builds the recorded source of a handoff (`road-to-standard.md`, "The handoff edge"). Phase 9.
- [x] T005 [DECIDED by the owner 2026-11-14: not built] `fleet_events_since(seq)` is not built; the existing reads serve the relaunch case (`road-to-standard.md`). Phase 10 is closed; `review-gate.md` section B records what would reopen it.
- [ ] T006 [BLOCKED: owner] Does the timeline's stamp slot show the readout ("live, 12m 48s so far") or the wall clock? Default: the readout, with the wall clock as its `title` and `aria-valuetext` (spec decision 4). Reopens T044.
- [ ] T007 [BLOCKED: owner] `permission.requested` names no tool call, so is the gate joined to the agent only, or also to its tool by a line labelled as inferred? Default: the agent only (plan.md, "Not drawable today"). Reopens T025.
- [x] T008 [OBSOLETE: decided 2026-11-15, built by spec 048 T054] Re-opening the dock on the Terminal. The palette row "Show the agent graph dock" opens it; the chevron in the tab band, drawn only while the dock is open, closes it.
- [ ] T066 [BLOCKED: owner] (new) May a node waiting on you read the attention colour? `Graph.tsx` would have to join the files `the_attention_colour_is_read_by_the_waiting_components_and_no_other_file` allows. Default: no; the node says "Waiting" in words with its dashed ring, and the sidebar's waiting slot is where the colour lives (plan Q9). Reopens T025.
- [ ] T067 [BLOCKED: owner] (new) The theme has no amber, cyan or violet token. Is one added for flags and edge kinds? Default: no, since a token is a change to the design pack's `tervin-theme.css` that `every_token_holds_the_value_the_design_pack_gives_it` holds; kinds are told apart by dash and word, flags by glyph and sentence, and only a deadline that fails open is `destructive` (plan Q10). Reopens T027, T033 to T036.
- [x] T068 [DECIDED by the owner 2026-11-16, through the coordinating session: its own surface] Where the graph is drawn. The graphs get their own surface, "Graph", under More in the sidebar, full width, with Agents (this spec) and Code (spec 053) as its two views; the Terminal's column stays as a small live preview of the agent graph. This answers spec 053's D1 for both specs and replaces the 2026-11-15 placement in the dock (`plan.md`, "Where the graph lives"). Built by T069 and T070.

---

## Phase 1: Setup

- [x] T009 (placement) Create `ui/src/surfaces/graph/fleet.fixture.ts`: builders `thread(overrides)`, `event(type, payload, ts)`, `task(overrides)`, `role(overrides)` and `sealedRun(overrides)` returning the real `ThreadView`, `api.TervinEvent`, `api.Task`, `api.Role` and `api.SealedRun` shapes, moved from the local helpers at the top of `usefleet.test.ts` so that file and the new ones share one. No behaviour; `usefleet.test.ts` stays green.
- [x] T010 [P] Census before any test is renamed, moved or deleted: `grep -rn` every test name in `ui/src/surfaces/terminal/dock.dom.test.tsx`, `usefleet.test.ts`, `terminal.dom.test.tsx`, `ui/src/design/tervin/graph.dom.test.tsx`, `graph-layout.test.ts` and `timeline.dom.test.tsx`, and the paths `surfaces/terminal/Dock.tsx`, `dock.dom.test.tsx`, `useFleet.ts` and `usefleet.test.ts`, across `docs/`, `CLAUDE.md`, `README.md`, `specs/048-redesign-shadcn/seen.md` and `.warden/`. T069 moves two of those files and half of a third. Record each citation in this file under "Citations found" (add the heading). `ui/src/lib/docs.evidence.test.ts` and `ui/src/design/test-counts.test.ts` fail on a shipped document citing a test or a count that no longer exists.

---

## Phase 2: Foundational (blocks every story)

- [x] T011 [BUILT: spec 048 T054, differently] One open flag in the store, persisted under the existing key `terminalDockOpen`: `graphDockOpen` (`store.ts:1921`), toggled by `toggleTerminalColumn("dock")` (`useTerminalSurface.ts:55`). It defaults to **closed**, not open, and `the_terminal_opens_with_the_well_alone_and_both_columns_are_one_palette_row_away` holds that. (placement) It is the preview's flag now; T070 changes what the column draws, not the flag.
- [x] T012 [BUILT: spec 048 T054, differently] The Terminal reads the store's flag; its chevron is drawn only while the dock is open and is labelled "Hide the dock"; opening is the palette's row. Nothing in this spec changes it. (placement) They open and close the preview.
- [x] T013 Tests first, in `ui/src/design/tervin/graph-layout.test.ts`: `a_thread_is_a_column_and_its_events_are_rows_down_it` (the Trace lanes: a column per Thread, rows in event order), `the_trace_lanes_are_the_same_twice_and_sorted_by_thread_id`, `the_threads_and_roles_views_are_still_laid_out_by_dagre`, `a_cluster_box_is_the_box_of_its_members_and_never_holds_a_stranger`, `one_node_is_never_fitted_above_135_percent` (the fit's scale clamped to 0.2..1.35 with 16px padding; closes the one-node defect, `docs/superpowers/TODO.md`), `the_fit_and_reset_return_the_same_transform`. Keep `produces_the_same_layout_twice_for_the_same_graph`, `produces_the_same_layout_when_the_caller_returns_its_threads_in_another_order`, `draws_no_edge_and_no_node_for_a_handoff_naming_something_that_is_not_here` and `lays_out_an_empty_graph_without_throwing`.
- [x] T014 Implement T013 in `ui/src/design/tervin/graph-layout.ts`: `GraphView` gains `"trace"`; `GraphNodeInput` gains `kind` (`agent | tool | gate | you | join`), `flag`, `selected` and `at`; `GraphNodeState` gains `failed` and `stalled`; `GraphEdgeInput` gains `kind`; a second exported function lays out Trace lanes; export `fitTransform(box, viewport, inspectorHeight)`. **`dagre` stays** for Threads, Roles and spec 053's code view; the module header's argument for it stands and gains one paragraph on why Trace is not a layered graph.
- [x] T015 (placement) Tests first, in a new `ui/src/surfaces/graph/fleet.test.ts`: `a_thread_is_under_a_task_only_where_a_sealed_run_names_both`, `a_thread_started_from_the_composer_has_no_task_and_no_cluster`, `a_role_is_named_and_drawn_by_its_glyph_and_never_by_a_colour` (replaces the old colour-join claim: the theme has no role hues, `design/tervin/roles.tsx:1-6`), `a_failed_thread_is_drawn_failed_and_not_idle` (moves `draws_a_failed_thread_still_rather_than_borrowing_a_live_state_for_its_colour` from `usefleet.test.ts:59`; do not keep both).
- [x] T016 (placement) [BUILT 2026-11-16, narrower: `specList` is not read and `NODE_KINDS`, `EDGE_KINDS` and `FLAG_KINDS` are not written until a task draws from them (T038 for Spec boxes; T024, T027 and T033 for the tables), because a read or a table nothing draws from is a promise with no reader; `deriveFleet` takes `now` with T033 and `specs` with T038] Implement T015: create `ui/src/surfaces/graph/fleet.ts` exporting the pure `deriveFleet({ threads, tasks, specs, roles, runs, view, now, cut })` and the tables `NODE_KINDS`, `EDGE_KINDS`, `FLAG_KINDS`. In `useFleet.ts` (in `surfaces/graph/` since T069), read `api.taskList()`, `api.specList()`, `api.roleList()` and `api.runList({ limit })` when `useFleet` mounts, and again when any Thread's state changes, with no timer; a failed read leaves the previous answer and draws no cluster, never an error over the graph. `useFleet` mounts in two places: the Graph surface, and the preview while it is open and the Terminal is on screen (T070). The four commands are registered and already called; none is added. The `runList` limit is a named constant with its reason. Nothing is read at launch: the surface is lazy and the preview is closed by default.
- [x] T069 (placement) The Graph surface, in one commit with T070, because every count below is bound to another by a test. Tests first:
  - In a new `ui/src/surfaces/graph/graphsurface.dom.test.tsx`: `the_graph_surface_is_a_place_under_more_and_not_a_row_of_the_sidebar` (More lists History, Graph, Diagnostics and Settings in that order; the four primary rows and ⌘1 to ⌘4 are unchanged), `the_graph_surface_opens_on_the_agents_view_with_the_graph_over_the_timeline_at_full_width`, `no_view_switch_is_drawn_while_agents_is_the_only_view` (spec 053 T009 adds Code and the claim for two), `leaving_the_graph_surface_and_returning_keeps_the_view_and_opens_live`, `the_palette_offers_graph_as_a_place_from_the_one_list`.
  - In `ui/src/app.codesplit.test.ts`: `./surfaces/graph/GraphSurface` joins `LAZY` (from `App.tsx`) and `LAZY_MARKERS` as `graph-surface`, the `data-testid` on `GraphSurface`'s root and never on `Graph.tsx`, which the static Terminal's preview still carries in the entry chunk. Its header's "Five are fetched by `App.tsx`" becomes six.
  - In `ui/src/app.keybindings.dom.test.tsx`: `surface.graph` joins `NO_DEFAULT_CHORD`. `every_surface_in_the_one_list_has_an_action_and_a_status_and_no_other_id_does` is red from the `SURFACES` row until the keymap has it.
  - In `ui/src/components/empty.dom.test.tsx`: the census (`accounts_for_every_component_and_not_for_a_component_that_is_gone`) gains every new file under `surfaces/graph/`, and `counts_the_surfaces_it_draws_an_absence_for` reads "of the nine surfaces".
  Then:
  - `App.tsx`: `{ id: "graph", label: "Graph", primary: false }` after History in `SURFACES`; `const GraphSurface = lazy(...)` beside the five lazy surfaces; `{s.surface === "graph" && <GraphSurface />}` inside the one boundary.
  - `store.ts`: `"graph"` in `Surface`; `graphView: "agents" | "code"`, default `"agents"`, not persisted, and `showGraph(view)` beside `showBoard` and `showHistory`.
  - `lib/keymap.ts`: `{ id: "surface.graph", label: "Graph surface", keys: "", when: "global" }` and `"surface.graph": { where: "window" }`, after History's in both tables. No default chord: More's members have none (`app.keybindings.dom.test.tsx:286-291`), and ⌘5 to ⌘0 reach the program in the pane.
  - `shell/nav-icons.ts`: `graph: Network`.
  - `surfaces/graph/GraphSurface.tsx`: a `PageHeader` named Graph, the view switch from one list `GRAPH_VIEWS` (Agents only, so no switch is drawn), the view, and the timeline at the foot. `surfaces/graph/AgentGraph.tsx`: `Dock.tsx`'s head and canvas, moved unchanged, at full width. `GraphSurface` calls `useFleet` once and hands the graph to `AgentGraph` and the track to `Timeline` at its foot, so the playhead is the surface's and outlives a change of view. `useFleet.ts` and `usefleet.test.ts` move beside them; every claim in `dock.dom.test.tsx` about the head, the band, the canvas or the timeline moves to `surfaces/graph/agentgraph.dom.test.tsx` unchanged (T018 rewrites them there).
  - `design/redrawn.ts` and `design/tailwind.css`: `surfaces/graph` joins `REDRAWN_FOLDERS` with its `@source` line; `surfaces/terminal/useFleet.ts` leaves `REDRAWN_FILES` with its own.
  - Every count, in the same commit: CLAUDE.md ("There are nine surfaces and exactly one list of them"; More holds History, Graph, Diagnostics and Settings; "the six lazy ones" with Graph named; the keymap's action table "writes the eight that can be reached"; `nav-icons.ts` "writes all nine"; "Eight are built and reachable"); the README ("## Nine surfaces"; Graph under More with "an action with no default chord"; a **Graph** bullet that says what it draws on the day it lands, the dock's picture at full width, and nothing it does not yet; "eight are built"); `docs/ARCHITECTURE.md` (the invariant's count, its list of ids and More's members); `docs/ACCESSIBILITY.md` and `docs/COMPONENTS.md` (More's members); `UnbuiltSurface.tsx` ("One of the nine surfaces is not built"); and the comments that count in `App.tsx` (the `SURFACES` docblock, "the seven above"), `store.ts` (the `Surface` docblock), `lib/keymap.ts`, `shell/MoreMenu.tsx`, `components/CommandPalette.tsx` ("the seven places") and `design/columns.test.ts`. `shell/shell.dom.test.tsx`'s `marks_the_place_you_are_on_exactly_once_with_more_open_or_closed` and `components/accessibility.dom.test.tsx`'s per-surface sweep read `SURFACES` and must pass with no edit.
  The message names `docs.claudemd.test.ts`, `docs.readme.test.ts`, `app.codesplit.test.ts`, `app.keybindings.dom.test.tsx`, `empty.dom.test.tsx` and `tailwind-usage.test.ts` as the tests that bound it. Depends on T010. Needs nothing from T013 to T016: the Agents view starts as the dock's picture, moved.
- [x] T070 (placement) The preview, in T069's commit, because between them the column would either draw nothing or draw the whole graph a second time. Tests first, in `ui/src/surfaces/terminal/dock.dom.test.tsx`: `the_preview_draws_every_thread_live_in_the_threads_view_and_nothing_else` (no view switch, timeline, alert row, legend, inspector or Reset), `the_previews_one_control_opens_the_graph_surface_on_the_agents_view`, `a_node_in_the_preview_is_a_picture_and_not_a_control`, `the_preview_derives_nothing_and_runs_no_clock_while_the_terminal_is_not_on_screen`, `the_preview_says_no_agents_running_with_none`. Keep `the_terminal_opens_with_the_well_alone_and_both_columns_are_one_palette_row_away` and the chevron's claims in `terminal.dom.test.tsx`. Then `Dock.tsx` draws `Graph` from `useFleet` (imported from `../graph/useFleet`) with the view fixed to Threads and the playhead Live, and one stock `Button`, "Open the graph", that calls `showGraph("agents")`; `TerminalSurface.tsx` hands it `visible`, and while that is false `useFleet` is not mounted. The flag, the 360px width, the palette rows and the chevron are unchanged. The sentence goes in `strings.ts`, and the empty sentence is a registered site in `empty.dom.test.tsx`.

### Citations found (T010, 2026-11-16)

Every test name in `dock.dom.test.tsx`, `usefleet.test.ts`, `terminal.dom.test.tsx`, `graph.dom.test.tsx`,
`graph-layout.test.ts` and `timeline.dom.test.tsx` (81 names), and the paths `surfaces/terminal/Dock.tsx`,
`dock.dom.test.tsx`, `useFleet.ts` and `usefleet.test.ts`, searched with `grep -rnF` across `docs/`, `CLAUDE.md`,
`README.md`, `specs/048-redesign-shadcn/seen.md` and `.warden/`.

- **Shipped documents** (read by `docs.evidence.test.ts`): one, `docs/INDICATION.md:633`, citing
  `is_a_slider_that_reports_where_the_reader_put_it` in `timeline.dom.test.tsx`, which no task moves or renames.
  `docs/ACCESSIBILITY.md:123` cites `more_opens_history_diagnostics_and_settings_and_does_not_offer_usage`
  (`shell/shell.dom.test.tsx`, outside the census but renamed by T069 to
  `more_opens_history_graph_diagnostics_and_settings_and_does_not_offer_usage`); T069 fixed the citation.
- **`specs/048-redesign-shadcn/seen.md:754`** names `Dock` and `useFleet` among the terminal surface's files: a
  record of what spec 048 saw, left as written. `useFleet.ts` is in `surfaces/graph/` since T069.
- **Not shipped** (`docs/research/`, `docs/superpowers/`, which `docs.evidence.test.ts` skips): `dock.dom.test.tsx:54`
  and `says_no_handoffs_recorded_rather_than_leaving_the_space_between_nodes_blank` in
  `docs/research/2026-11-03-factory/premises-010-017.md:23,28`; `Dock.tsx`, `dock.dom.test.tsx`, `useFleet.ts` and
  `usefleet.test.ts` by path and line in `design-graph.md`, `design-terminal.md`, `design-components.md`,
  `design-board-shell.md`, `premises-001-009.md`, `premises-010-017.md`, `2026-09-19-design-parity.md` and
  `docs/superpowers/plans/2026-09-02-v3-phase-2c-surfaces.md`. Research notes with the line numbers of their day;
  left as written.
- `CLAUDE.md`, `README.md` and `.warden/`: none.

**Checkpoint**: one layout module, one derivation module, and the Graph surface with the dock's picture on it; the Terminal's column is the preview. Nothing else visible has changed except a failed Thread's ring.

---

## Phase 3: User Story 1 - The Agents view's head, and an inspector in place (P1) MVP

**Goal**: the head the spec describes, built from stock components, and an inspector that opens inside the Graph surface's Agents view.

**Independent Test**: `pnpm exec vitest run --maxWorkers=4 ui/src/surfaces/graph ui/src/surfaces/terminal/dock.dom.test.tsx ui/src/design/tervin/graph.dom.test.tsx`.

- [x] T017 [OBSOLETE: spec 048 and the owner's decision of 2026-11-15] Mounting the dock on the Board with a "Show orchestration graph" button. The redesign's Board draws no graph and no such button, the owner put the features the design does not draw behind the palette, and the Board's absence row for the graph is already gone. The dock has one mount, on the Terminal.
- [x] T018 [US1] (placement) [BUILT 2026-11-16, two claims moved: `switching_the_view_clears_the_selection` is written with T022, which adds the selection it clears, and `reset_says_the_zoom_it_will_leave` with T021, which adds the zoom; the tips are each option's `title`, not the stock `Tooltip`, which opens on a hover jsdom does not perform and so would have been a tip no test reads] Tests first, in `ui/src/surfaces/graph/agentgraph.dom.test.tsx` (where T069 moved the dock's claims): `the_head_offers_trace_threads_and_roles_with_a_tip_each_and_trace_is_where_it_opens`, `the_agents_view_has_no_orchestration_heading_no_auto_follow_no_control_band_and_no_close` (the surface's `PageHeader` names it Graph; a surface is left from the sidebar, so the dock's Close does not come with it), `the_live_dot_is_drawn_only_while_a_thread_is_in_flight_and_the_playhead_is_live`, `switching_the_view_clears_the_selection`, `reset_says_the_zoom_it_will_leave`. Delete the claims that rest on the band and on Auto-follow: `moves_auto_follow_and_the_tracks_live_together_because_they_are_one_boolean`, `draws_the_head_the_control_band_and_the_canvas_in_that_order_above_the_track`, `hands_the_docks_own_controls_into_the_band_rather_than_drawing_a_row_of_its_own`, `puts_reset_view_in_the_band_beside_them_rather_than_beside_the_panels_name`, `orders_the_band_as_the_switch_then_the_word_then_the_switch_the_word_names`; rewrite `offers_threads_and_roles_as_one_choice_with_the_names_a_reader_sees` for three views; fix every citation T010 found. Then: `Graph.tsx` drops the heading, the Live pill and the `controls` band (`Graph.tsx:106-121`), and `graph.dom.test.tsx`'s `draws_the_live_pill_only_while_the_panel_is_subscribed`, `pulses_the_live_pill_on_the_fleet_rather_than_on_the_subscription`, `offers_reset_view_and_calls_back`, `draws_the_panels_controls_in_a_band_of_their_own_under_the_head` and `keeps_the_band_and_its_reset_where_no_caller_passed_any_controls` leave or move to `agentgraph.dom.test.tsx` with them; `AgentGraph.tsx` draws the head from the stock `ToggleGroup`, `Tooltip` and `Button` (`size="icon-xs"` for Reset); `useFleet` exposes `viewOptions` with `tip` and defaults to `"trace"`. Sentences go in `ui/src/lib/strings.ts`. The live dot pulses only under `data-live` and declares its kind for `dots.test.ts`. Text is 12px; run `type-floor.test.ts` and `tailwind-usage.test.ts`.
- [x] T019 [OBSOLETE: spec 048] Glass on `.terminal-dock` and `chrome.test.ts`'s `GLASS` list. No file may blur a backdrop (`nothing_blurs_a_backdrop_and_nothing_draws_a_gradient_but_the_logo`); `chrome.test.ts` and `terminal.css` are deleted; the dock is `bg-card` with `border-l` (`TerminalSurface.tsx:263`).
- [x] T020 [OBSOLETE: spec 048] Named height and radius exceptions in `components.test.ts`. The file is deleted and the redesign uses the stock components' heights and one radius; T018 runs the 12px floor instead.
- [x] T021 [US1] [BUILT 2026-11-16; a wheel step is one discrete event and writes React state per step, where a drag writes it once at its end] Tests first, in `ui/src/design/tervin/graph.dom.test.tsx`: `a_drag_writes_a_transform_on_the_canvas_and_renders_nothing` (a render count stays flat across twenty pointer moves), `the_wheel_zooms_between_35_and_300_percent_and_stops_there`, `reset_returns_to_the_fit_and_leaves_the_view_the_playhead_and_live_alone`, `the_cursor_says_grab_and_grabbing`. Then implement pan and wheel zoom in `Graph.tsx` with a ref on the canvas group, using `ui/src/lib/drag.ts` where its contract fits; React state is written once at gesture end. Remove `onResetView`'s reset of view, position and Live (`useFleet.ts:274-278`). Re-measure with a `ResizeObserver`, not a timer. Spec 053's Code view inherits this. (placement) The preview does not: `the_preview_neither_pans_nor_zooms_and_fits_one_node_under_the_ceiling` in `dock.dom.test.tsx`, with pan and zoom off by a prop `Graph` takes.
- [x] T022 [US1] (placement) [BUILT 2026-11-16, with `switching_the_view_clears_the_selection` from T018, and two more claims: `escape_closes_it_only_while_focus_is_inside_it` and `an_absence_in_the_inspector_is_said_in_the_muted_ink`. The rows are `inspectorRows` in `fleet.ts` (runtime, state, role, task) and T029 adds the rest; the ring is a second circle outside the body, `graph-node-selected`] Tests first, in `agentgraph.dom.test.tsx`: `a_node_click_opens_the_inspector_in_place_and_the_surface_does_not_change`, `a_second_click_or_the_close_control_shuts_it`, `the_selected_node_is_ringed_and_says_so_to_a_screen_reader` (`aria-pressed`, never colour alone). Then add the sheet to `AgentGraph.tsx` as a stock `Card` at the canvas foot (rows from `fleet.ts`, absences in `text-muted-foreground`), and replace `setSurface("agents")` at `useFleet.ts:235-241` with selection. `Escape` closes it only while focus is inside it, so an unhandled key still goes where it went before. The preview has no inspector (T070).
- [x] T023 [US1] (placement) [BUILT 2026-11-16, narrower in one respect: the node chosen is the store's `fleetSelection`, beside `fleetView`, rather than `activeThread`, because the inspector's Close and second click shut it and shutting it must not clear the window's active Thread; T038's `a_click_in_the_threads_view_also_makes_that_thread_active` is still T038's. Open is a button in the inspector, and the preview draws no selection ring] Test first, in `agentgraph.dom.test.tsx`: `open_makes_the_thread_active_and_the_toast_offers_the_way_back_to_the_graph` (the toast reads "Following <name> across every pane"; its "Graph" action opens the Graph surface on the Agents view's Threads view, where that node is selected because the Threads view's selection is `activeThread`). Then implement through `setActiveThread`, `setSurface`, `showGraph("agents")` and the toast host; the Agents view's own view (Trace, Threads, Roles) moves from `useFleet`'s state into the store as `fleetView`, not persisted, so the toast can set it; surface ids from `SURFACES`.

**Checkpoint**: US1 ships alone. The graph still has no edges; `dock-no-edges` (in `AgentGraph.tsx` since T069) stays until T031, which made it the inspector's Handoffs row.

---

## Phase 4: User Story 2 - The Trace view draws the recorded events, and only those (P1)

**Independent Test**: `pnpm exec vitest run --maxWorkers=4 ui/src/surfaces/terminal/fleet.test.ts`.

- [x] T024 [US2] [BUILT 2026-11-16, in Trace only; a tool is still drawn as a circle until T030 and a `calls` edge in the existing dash with its word on the line until T027. Durations are `formatDuration`'s, whole seconds past ten. Also: `a_tool_call_after_the_playhead_is_not_on_the_graph` (the tool half of T047's first claim), `the_canvas_counts_threads_and_handoffs_and_not_tool_calls` in `graph.dom.test.tsx`, because the canvas's name counted every node as a Thread and every edge as a handoff, and `the_preview_is_the_threads_view_whatever_view_the_graph_surface_was_left_on` in `dock.dom.test.tsx`, since the preview shares `useFleet` and now passes it `"threads"`] Tests first, in `fleet.test.ts`: `a_tool_call_is_a_node_named_by_the_first_word_of_what_it_ran`, `a_tool_call_says_succeeded_or_failed_and_how_long_and_never_an_exit_code`, `a_tool_call_with_no_completion_is_still_open`, `the_agent_is_joined_to_a_tool_by_the_event_that_named_that_tool`. Then implement agent and tool nodes and `calls` edges in `fleet.ts`.
- [ ] T025 [US2] Tests first, in `fleet.test.ts`: `a_permission_request_is_a_gate_joined_to_the_agent_that_was_asked`, `no_line_joins_a_gate_to_a_tool_because_no_event_names_both`, `an_open_request_is_drawn_waiting_with_no_verdict_yet`, `a_gate_says_refused_or_allowed_from_the_answer_that_carried_its_request_id`, `an_answer_with_no_request_id_closes_no_gate`, `a_request_tervin_could_only_watch_reads_observed`. Then implement gate nodes with `gate` and `blocked` edges from the agent. An open request is the node state `waiting` (dashed ring and the word), not a colour. Depends on T007 and T066's defaults.
- [x] T026 [US2] [BUILT 2026-11-16, in Trace. A subagent is a node of kind `agent` whose id is not its Thread's, so the canvas's name counts it as neither a Thread nor a handoff; its `spawn` edge ("started") is drawn only where the `Task` call its progress names is on the graph] Tests first, in `fleet.test.ts`: `a_subagent_is_joined_to_the_task_call_its_own_event_names`, `a_tool_a_subagent_ran_hangs_off_the_subagent`, `a_runtime_that_reports_no_subagents_gets_no_spawn_edge_and_no_sentence_about_one`. Then implement. Nothing tests the runtime id: the edge follows the event.
- [ ] T027 [US2] Tests first, in `graph.dom.test.tsx`: `each_edge_kind_has_its_own_dash_and_its_word_is_the_paths_title` (no label pill; `stroke-muted-foreground` at rest), `the_dash_travels_only_on_a_live_edge_under_a_live_playhead`. Then draw the four observed kinds in `Graph.tsx`; the travelling dash is the existing `edge-flow` keyframe (`design/tervin/app.css:20`) under `data-live` only. `motion.test.ts` and `tailwind-usage.test.ts` must pass unchanged. `handoff` and `join` are defined in `EDGE_KINDS` and nothing in Stage A emits them. Depends on T067's default.
- [x] T028 [US2] [BUILT 2026-11-16 over T024 and T026; T025 is not built (it waits on T007 and T066), so the property check covers `calls` and, through T026's tests, `spawn`, and is extended to gates by T025] Test first, in `fleet.test.ts`: `an_edge_is_drawn_only_from_an_event_that_named_both_ends` (a fixture with no `subagent.*`, no `permission.*` and no handoff source yields only `calls` edges; a property check over every emitted edge) and `two_threads_under_one_task_are_not_joined`, replacing `reports_no_edges_between_two_threads_that_merely_share_a_project` (`usefleet.test.ts:44`). No implementation: the guard on T024 to T026, kept for Stage B.
- [x] T029 [US2] [BUILT 2026-11-16 for agents, tools and subagents; a gate's rows come with T025, and the agent's Tokens, Elapsed and Cost rows with T040's meters, which read `costPoints`. Runtime is the runtime id: `agent.display_name` and `agent.version` are on events, and choosing which event's to show is T040's too] Tests first, in `fleet.test.ts`: `every_inspector_row_the_runtime_did_not_report_says_so_in_the_muted_ink`, `finish_reason_is_still_running_then_the_failure_then_not_reported`, `the_ledger_row_is_the_hash_of_the_run_with_that_thread_id_or_pending`. Then implement `rows` per node kind, every sentence in `strings.ts`.
- [x] T030 [US2] [BUILT 2026-11-16. The glyph is `ROLE_ICONS`' path in a 12px nested `svg` above the tag, since a `RoleIcon` is a `span` and cannot sit inside SVG; a tool's words start under its rectangle rather than under a circle's radius; the selection ring is the node's own shape grown 5px. A running node with a `flag` is ringed and not bloomed. `in_the_light_theme_...` passed before the change, since the ring and the word were already there; it was seen failing by removing the ring's width] Tests first, in `graph.dom.test.tsx`: `a_tool_is_a_rectangle_a_gate_a_diamond_and_an_agent_a_circle`, `a_node_with_a_role_carries_its_glyph_and_its_name`, `a_live_unflagged_node_blooms_under_data_live_and_an_idle_one_carries_nothing`, `in_the_light_theme_a_live_node_is_told_by_its_ring_and_word_alone` (the light theme's `--live-filter` is `none`). Then implement shapes and the role glyph (`RoleIcon` from `design/tervin/roles.tsx`, inside the HTML overlay or as the glyph's path in SVG) in `Graph.tsx`; rewrite `rings_an_active_node_and_blooms_only_the_one_that_is_running` and `falls_back_to_a_plain_node_for_a_role_nobody_named` if their claims move.
- [x] T031 [US2] (placement) [BUILT 2026-11-16. The row reads "began from a packet Tervin built" from any `handoff.received`, whether or not it names a source, and the test's receipt names none, so T057 can join the two Threads from one that does without contradicting it. `says_no_handoffs_recorded_...` became `handoffs_reads_none_recorded_where_no_receipt_exists`, and `insets_the_edges_sentence_...` left with the sentence; `empty.dom.test.tsx` registered no site for it, so nothing moved there] Tests first, in `fleet.test.ts` and `agentgraph.dom.test.tsx`: `a_thread_that_began_from_a_tervin_packet_says_so_and_is_joined_to_nothing`, `the_packets_own_text_and_the_threads_title_never_make_an_edge`, `handoffs_reads_none_recorded_where_no_receipt_exists`. Then implement, and move the sentence from the standalone `dock-no-edges` span (`Dock.tsx:86-88` today, in `AgentGraph.tsx` since T069) into the inspector's Handoffs row; `says_no_handoffs_recorded_rather_than_leaving_the_space_between_nodes_blank` and `insets_the_edges_sentence_itself_because_the_bands_above_it_run_edge_to_edge` are rewritten or leave with it, and `empty.dom.test.tsx`'s site for that sentence moves with it.
- [x] T032 [US2] [BUILT 2026-11-16, by T014's `layoutTrace` and T016's derivation: both tests passed on their first run, and were seen failing by mutation (the label written as the Task id; `CLUSTER_PAD` at 0, which leaves a tool's rectangle outside its box). Nothing was drawn new] Tests first: in `fleet.test.ts` `a_cluster_is_labelled_with_the_tasks_key_from_the_sealed_run`; in `graph.dom.test.tsx` `a_thread_with_no_task_stands_in_its_own_column_with_no_box`. Then draw Trace clusters.

**Checkpoint**: US1 and US2 together are the Trace view (SC-003).

---

## Phase 5: User Story 3 - Flags, the alert row, and Flagged only (P2)

**Independent Test**: `fleet.test.ts` with `now` passed in, never read.

- [ ] T033 [US3] Tests first, in `fleet.test.ts`: `a_running_thread_silent_for_longer_than_the_bound_is_stalled_by_the_age_of_its_last_event_of_any_kind`, `a_thread_streaming_messages_is_never_stalled`, `a_finished_thread_is_never_stalled`, `the_stall_sentence_blames_a_tool_only_while_one_is_open_and_no_request_is`. Then implement `STALL_AFTER_MS = 120_000` with the reason from FR-007 beside it (verify the `subagent.progress` cadence in `crates/agent-runtime/src/claude/normalize.rs` before citing it). (placement) The clock feeding `now` runs only while some Thread is `inFlight` and `useFleet` is mounted, which is the Graph surface, or the preview while it is open and the Terminal is on screen: `the_stall_clock_does_not_exist_while_nothing_is_in_flight_or_no_graph_is_on_screen` in `usefleet.test.ts`.
- [ ] T034 [US3] Tests first, in `fleet.test.ts`: `a_tool_open_longer_than_the_bound_and_every_completed_one_is_the_bottleneck`, `the_ratio_is_named_only_when_a_completed_span_exists_to_divide_by`. Then implement.
- [ ] T035 [US3] Tests first, in `fleet.test.ts`: `a_held_request_is_flagged_with_the_time_its_own_holds_until_leaves`, `the_deadline_figure_is_read_from_the_request_and_never_written_as_a_literal`, `a_request_with_no_holds_until_waits_indefinitely_and_is_not_flagged`. Then implement through `deadlineKind` (`ui/src/lib/deadline.ts:43`); do not restate `HOLD_BUDGET`.
- [ ] T036 [US3] (placement) Tests first, in `agentgraph.dom.test.tsx`: `the_alert_row_is_absent_with_no_flags_and_the_canvas_does_not_move`, `three_flags_read_three_nodes_need_a_look_and_open_on_a_press`, `pressing_an_alert_selects_its_node`, `a_flag_is_a_glyph_and_a_sentence_and_only_a_deadline_is_destructive`. Then draw the row in `AgentGraph.tsx` as a stock `Button` with `aria-expanded` (no collapsible is vendored in `ui/src/components/ui/`, and one row does not need one); the chevron's transition is under the 400ms ceiling. Depends on T067's default.
- [ ] T037 [US3] (placement) Tests first, in `agentgraph.dom.test.tsx`: `flagged_only_is_a_toggle_that_says_on_or_off_in_its_label_and_dims_every_unflagged_node`, `the_legend_draws_one_glyph_per_stored_role_with_its_name`. Then add the legend, note and filter row to `AgentGraph.tsx` with the stock `Toggle` (`aria-pressed`); the dim is an opacity utility, and a dimmed label stays at or above the floor's contrast in both themes (`foreground_on_each_surface_meets_contrast_in_both_themes` reads the tokens, not this opacity, so the dom test asserts the opacity applies to the node group and not to the inspector). Depends on T001's default.

---

## Phase 6: User Story 4 - Threads and Roles views, with honest meters (P2)

- [ ] T038 [US4] Tests first, in `fleet.test.ts`: `the_threads_view_is_one_circle_per_thread_captioned_with_its_elapsed_time_and_state`, `threads_are_boxed_by_the_spec_their_task_belongs_to`, `the_designs_results_artifacts_and_task_edges_are_not_drawn_because_nothing_reports_them`, `a_click_in_the_threads_view_also_makes_that_thread_active`. Then implement the Threads view, its inspector rows and the actions "Open in Terminal" and "Full trail".
- [ ] T039 [US4] Tests first, in `fleet.test.ts`: `the_roles_view_is_one_circle_per_stored_role`, `a_thread_with_no_role_is_in_no_node`, `a_role_says_waiting_while_any_of_its_threads_waits_on_you`, `no_line_joins_two_roles_until_a_handoff_names_both_threads`. Then implement the Roles fold. Depends on T003's default.
- [ ] T040 [US4] Tests first, in `fleet.test.ts`: `a_meter_reads_tokens_last_turn_and_how_long_ago`, `a_role_meter_says_how_many_of_its_threads_reported`, `a_runtime_that_never_reported_tokens_reads_no_tokens_reported`, `no_slot_in_the_graph_or_its_preview_draws_a_rate` (placement: the string `tok/s` occurs nowhere in `fleet.ts`, `useFleet.ts`, `AgentGraph.tsx`, `GraphSurface.tsx`, `Dock.tsx`, `Graph.tsx` or the graph's entries in `strings.ts`). Then implement from `costPoints`.
- [ ] T041 [US4] Test first, in `ui/src/surfaces/agents/useagents.test.ts`: `filtering_by_a_role_keeps_only_threads_launched_as_that_role_and_says_which_role_is_on`. Then add the filter to `useAgents.ts` and `AgentsSurface.tsx` by `ThreadView.role.id`, with a visible way to clear it, and wire the Roles inspector's "Filter Agents by role". The redesigned Agents groups by Waiting on you, Running and Finished; the filter narrows all three and says so in the header.

---

## Phase 7: User Story 5 - Live and Scrubbed (P2)

- [ ] T042 [US5] Tests first, in `usefleet.test.ts`: `a_tool_call_alone_puts_no_approval_on_the_track`, `a_permission_request_is_the_approval_dot`, `a_run_shorter_than_a_second_draws_one_tick_and_a_three_second_run_draws_four`. Update `puts_only_the_five_kinds_it_has_a_word_for_on_the_track`. Then change `kindOf` (`useFleet.ts:88-94`) and the ticks (`:187-190`).
- [ ] T043 [US5] Tests first, in `usefleet.test.ts`: `a_scrub_past_995_thousandths_is_live_again`, `playback_reaching_the_end_is_live`, `playback_covers_six_thousandths_of_the_track_a_second_at_1x`. Rewrite `takes_the_playhead_off_the_present_when_it_is_scrubbed_and_not_before`, `moves_the_playhead_while_play_is_pressed_and_stops_it_at_the_end` and `covers_the_trace_faster_at_a_higher_speed_because_the_number_is_a_multiplier`. Then replace `TRACE_PER_SECOND` (`useFleet.ts:42`), its comment saying why a full replay takes about 167 seconds at 1x.
- [ ] T044 [US5] Tests first, in `ui/src/design/tervin/timeline.dom.test.tsx`: `the_stamp_slot_reads_how_far_into_how_long_and_the_wall_clock_is_its_title`, `a_track_that_does_not_begin_at_a_start_says_from_when_it_was_recorded`, `play_and_the_speed_control_are_titled`. Then add `readout`, `stampTitle` and `gap` to `Timeline.tsx` and compute them in `useFleet.ts` (`the_readout_is_live_so_far_or_a_position_of_the_span`). The gap mark declares its kind for `dots.test.ts`; no progressbar role is added (`nothing_draws_a_progress_bar`). Depends on T006's default.
- [ ] T045 [US5] Test first, in `usefleet.test.ts`: `a_handoff_dot_is_drawn_only_from_a_receipt_the_host_wrote`. Then map `handoff.received` in `kindOf`.
- [ ] T046 [US5] (placement; amended for review round 1, finding 5) Tests first, in `usefleet.test.ts`: `a_stored_thread_on_the_graph_gets_its_recorded_events_through_the_existing_command` (once per Thread with none loaded, never per render, and only while the Graph surface is open; the preview, which draws no timeline, loads none), `a_thread_whose_events_hit_the_5000_cap_says_its_later_events_were_not_loaded` (spec US5.6: a mark at the track's right edge naming the Thread, and no left-edge gap mark for it, because `thread_events` returns the first 5,000 in insertion order and the beginning is there), and in `timeline.dom.test.tsx` `the_end_mark_is_titled_with_what_was_not_loaded_and_declares_its_kind`. Then load them through `api.threadEvents` without changing the active Thread, mark a Thread whose answer's length is the limit as cut short (the store's `openThread`, which reads the same 5,000, sets the same mark, so spec 053's overlay can say it too), and add the end mark to `Timeline.tsx` beside T044's `gap`. The read is not changed (`review-gate.md` section B says why). A stated limit, written in the test's comment: `thread_events` returns events and not the rows it read, so a capped answer in which one stored row could not be decoded is one event short of the limit and draws no mark; `thread_events_read` already counts rows, and carrying that count to the window changes an IPC payload, which goes to review first. This is the relaunch case the owner's T005 answer rests on.
- [x] T071 [US5] [BUILT 2026-11-16, review round 1, finding 6] Test first, in `usefleet.test.ts`: `spans_every_recorded_event_and_draws_dots_only_for_the_milestones` (`thread.started` at 10:00 and `file.read` at 10:05: one dot, a five-minute track, and a scrub to the middle stands at 10:02:30). Then `useFleet`'s bounds take every event with a parseable stamp and its dots stay `kindOf`'s five; `stamp` and `cut` read "anything recorded" rather than "any milestone". `puts_only_the_five_kinds_it_has_a_word_for_on_the_track` is unchanged and passes.
- [ ] T047 [US5] Tests first, in `fleet.test.ts`: `a_tool_or_gate_that_had_not_happened_yet_is_absent_from_a_scrubbed_graph`, `nothing_is_ringed_live_blooms_or_travels_while_scrubbed`. Keep `leaves_a_thread_that_had_not_started_off_a_scrubbed_graph`. Then implement `cut` in `deriveFleet`. Spec 053's overlay reads the same `cut`.

---

## Phase 8: User Story 6, first half - Scale is measured, not asserted (P3)

- [ ] T048 [US6] Test first, in `fleet.test.ts`: `five_hundred_threads_derive_five_hundred_nodes_and_none_is_thinned`, using `syntheticFleet(n)` in `fleet.fixture.ts`.
- [ ] T049 [US6] Write `tests/e2e/fleet-scale.e2e.ts`: read `tests/e2e/fixture.ts` and `tests/e2e/ipc.ts` first and seed 200 and then 500 Threads by a route the harness already has. If the only route is a new host command or e2e hook, stop: that is `review-gate.md` section C, and this task is recorded as not done with that reason. (placement) The test opens the Graph surface through the palette's Graph row, records `requestAnimationFrame` gaps over a 5 s drag and over 4x playback, and writes the median, the 95th percentile and the worst gap to the run's artefacts. It asserts nothing about the figures; it fails only if the Agents view draws fewer nodes than it was given.
- [ ] T050 [US6] Take the measurement: `pnpm e2e:build`, then T049's file three times on an idle machine, load average stated.
- [ ] T051 [US6] Record it in `docs/PERFORMANCE.md` ("The orchestration graph, at 200 and 500 nodes") with method, machine, macOS version and what was not measured; rewrite the comment on `SVG_NODE_CEILING` (`Graph.tsx:72-79`) with the figure; update `records_the_threshold_the_canvas_path_is_measured_against_in_phase_five`.
- [ ] T052 [US6] (placement) Photograph in the real window, light and dark themes, the Graph surface at the default window width and the preview beside a terminal: one node (the fit ceiling), a sub-second run (one tick), a flagged stall with the alert row open, the inspector open on a gate, a live node in each theme. What a frame shows that a test did not goes to `docs/superpowers/TODO.md`.
- [ ] T053 Documents, in one commit with the last Stage A change they describe: rewrite the `Graph.tsx` and `Timeline.tsx` rows of `docs/COMPONENTS.md` (`:147-148`) for three views, shapes and no band, which `design/design-doc.test.ts` reads, and (placement) the `toggle-group.tsx` row's "the dock" (`:42`), which is the Graph surface once T018 has moved the switch there; mark the two TODO defects (one-node fit, six identical ticks) done with what closed them; rewrite the phase 5 row that names `fleet_graph` and `fleet_events_since` (`docs/superpowers/TODO.md:387`): `fleet_graph` retired because the graph is a pure function of events, `fleet_events_since` not built by the owner's decision; fix every citation T010 found.

**Checkpoint**: Stage A complete.

---

## Phase 9: The handoff edge (Stage B, review first)

T004 is answered: spec 010 builds it.

- [x] T054 [DONE 2026-11-16: section A GO, recorded at `docs/superpowers/plans/2026-11-16-graphs-review-round1.md`] Request the review of `review-gate.md` section A (`codex exec --sandbox read-only`), before T055 and T056, and write its findings and their resolution into that section. Stop if a finding needs an architectural change. The two findings against this spec (5 and 6) are in their own tasks, T046 and T071; neither is against section A.
- [x] T055 [REVIEW] [BUILT 2026-11-16, after section A's GO; `ui/src/lib/api.ts` types every payload as `{ type } & Record<string, unknown>`, so there was no receipt type to extend there, and no new name, so `severity.test.ts` is unchanged. A.1's scan is `no_adapter_constructs_a_handoff_receipt` in `crates/agent-runtime/src/handoff.rs`] Tests first, in the `mod tests` of `crates/tervin-core/src/events.rs` beside `a_handoff_receipt_names_its_prompt_and_is_quiet`: `a_handoff_names_the_thread_it_was_built_from`, `a_receipt_stored_before_the_source_was_recorded_still_reads_and_names_none`. Then add the reviewed shape to `EventPayload` and `kind()`. In the same commit: the match arm in `crates/tervin-app/src/disclosure.rs:689`, the type in `ui/src/lib/api.ts`, and `ui/src/lib/severity.test.ts` if a new name was chosen. No SQLite schema change.
- [x] T056 [REVIEW] [BUILT 2026-11-16, in T055's commit, as the review required of the test constructors and exhaustive patterns (`handoff.rs`'s `receipt_for`, `handoff_send.rs`'s destructuring). The source is read from `taken.snapshot()` before `taken.spend()`. `a_sent_packet_records_the_thread_it_came_from` is new; the queued and failed claims were already held by `a_queued_send_writes_no_receipt_and_spends_the_packet`, `a_send_that_may_have_gone_spends_the_packet_and_claims_nothing` and `a_busy_acp_thread_refuses_without_sending_and_the_packet_is_still_prepared`, which find no receipt at all and so no source, and were not written a second time] Tests first, in `crates/tervin-app/tests/handoff_send.rs`, against a real `Store` in a temporary directory: `a_sent_packet_records_the_thread_it_came_from`, `a_packet_that_was_only_queued_records_no_source`, `a_failed_send_records_nothing`. Then write the source in `send_handoff` (`commands.rs:5395`) from `taken.snapshot().from_thread` (`:5474`), beside the receipt it already writes (`:5567`). The `thread_handoff_send` command's arguments and return type do not change; if the review finds they must, that is a second IPC change and returns to T054.
- [ ] T057 [US4] Tests first, in `fleet.test.ts`: `a_handoff_edge_joins_the_two_threads_its_event_names`, `a_handoff_whose_source_thread_is_not_on_the_graph_draws_no_edge_and_keeps_its_receipt_row` (placement: was `..._not_on_the_dock_...`; `review-gate.md` A.5 cites it), `the_edge_travels_only_while_both_threads_are_in_flight_under_a_live_playhead`. Extend `an_edge_is_drawn_only_from_an_event_that_named_both_ends`. Then emit `handoff` edges for Trace and Threads.
- [ ] T058 [US4] Test first, in `fleet.test.ts`: `two_roles_are_joined_by_the_number_of_handoffs_recorded_between_their_threads`. Then emit the Roles view's counted edges.

---

## Phase 10: The host feed (closed)

T005 is answered: not built. `review-gate.md` section B records what `thread_events` and
`threads_recent` already serve and what would reopen it.

- [x] T059 [OBSOLETE: owner decision T005] Plan and review `fleet_events_since`.
- [x] T060 [OBSOLETE: owner decision T005] Rust tests for the cursor.
- [x] T061 [OBSOLETE: owner decision T005] The command, its `generate_handler!` entry and `fleet.rs`.
- [x] T062 [OBSOLETE: owner decision T005] Reading the feed in `useFleet.ts`; T046 is the route instead.

---

## Phase 11: Polish and gates

- [ ] T063 `cargo fmt` and `cargo clippy --workspace` (Stage B only), `pnpm lint`, and the NUL-byte sweep from `CLAUDE.md` with `bash`.
- [ ] T064 Run `pnpm exec vitest run --maxWorkers=4`, `cargo test --workspace --no-fail-fast`, `pnpm lint`, `pnpm typecheck` and record each result in the commit message. Name `tailwind-usage.test.ts`, `motion.test.ts`, `dots.test.ts`, `type-floor.test.ts`, `design-doc.test.ts` and `empty.dom.test.tsx` in the commit that moved each bound pair, and for T069's commit also `docs.claudemd.test.ts`, `docs.readme.test.ts`, `app.codesplit.test.ts` and `app.keybindings.dom.test.tsx`.
- [ ] T065 (placement) Write what was not verified into `docs/superpowers/TODO.md`: the Graph surface and the preview under a screen reader (and add it to `docs/ACCESSIBILITY.md`'s honest list if nobody listened); frame time on a real fleet as opposed to a synthetic one; a graph with handoff edges at scale.

---

## Dependencies and execution order

- T009 before every test task. T010 before any task that deletes, renames or moves a test (T015, T018, T030, T031, T043, T069).
- Foundational: T013 before T014; T014 before T021, T027, T030, T032; T015 before T016; T016 before every US2 to US5 task.
- (placement) T069 and T070 are one commit and need nothing from T013 to T016. Every task that draws on the Agents view (T018, T021 to T023, T031, T036, T037) comes after them.
- US1 (T018, T021 to T023) depends on Foundational. MVP.
- US2 (T024 to T032) depends on T016 and T022. T028 after T024 to T026.
- US3 (T033 to T037) depends on US2.
- US4 (T038 to T041) depends on T016 and T022; beside US3 only in a separate worktree, since both edit `fleet.ts`.
- US5 (T042 to T047) depends on T016; T047 after T024 to T026.
- Phase 8 after US2; T053 last in Stage A.
- Phase 9: T054, then T055, then T056, then T057, then T058.
- **Spec 053** (placement) adds `code` to the Graph surface's `GRAPH_VIEWS` and a `code` branch to `graph-layout.ts`'s `GraphView`; it does not touch the Agents view's `viewOptions`. 053's view task (its T009) waits on T069 only, which waits on nothing in either spec. Whichever of T014 and 053's T006 lands second rebases onto the other's `GraphView`.

## Implementation strategy

1. MVP: T009, T010, T069 and T070, T013 to T016, T018, T021 to T023. The Graph surface and its preview, the head, a fit that cannot blow one node up, an inspector in place.
2. Trace: T024 to T032.
3. Flags, views, timeline: T033 to T047.
4. Measure and document: T048 to T053.
5. Stage B: T054 to T058, behind section A's review.

Commit per task group. Each message says which consistency tests bound it and what was verified and how.
