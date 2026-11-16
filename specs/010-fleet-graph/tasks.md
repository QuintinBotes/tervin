# Tasks: The orchestration graph dock

**Input**: Design documents from `specs/010-fleet-graph/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: required by the constitution (Principle II). Every task names its test first, as a
claim about behaviour, and that test must fail before the implementation in the same task is
written. A dom test reads the rule or the attribute. jsdom lays nothing out, so anything about
fit, pan or zoom is asserted on the arithmetic and on the written `transform`, and T052 photographs
it once in the real window.

**Gate**: Stage A (T009 to T053) changes no rules, approvals, audit, seal, SQLite schema, Tauri
command or shell hook, and needs no review. Stage B does: T054 (plan and adversarial Codex review)
must be complete before T055 and T056, and T059 before T060 and T061. No task in this file changes
a SQLite schema in `block-engine` or `tervin-work`; no `SCHEMA_VERSION` is taken.

**The rule every edge task carries**: an edge is drawn only from an event that named both of its
ends. Nothing is joined by list order, a shared directory, a title, or text inside a prompt.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an incomplete task)
- **[Story]**: US1 to US6 from spec.md
- **[REVIEW]**: changes a surface CLAUDE.md gates; the plan-and-review task before it must be done
- **[BLOCKED: owner]**: an owner decision, with the question and the default the plan assumes

---

## Phase 0: Owner decisions

Only T004 and T005 stop work (Phases 9 and 10). The other six have a default Stage A builds on; an
answer that differs from the default reopens the task named beside it.

- [ ] T001 [BLOCKED: owner] Where do the legend, view note and filter sit, given the design's markup has no slot for them? Default: one 34px row under the alert row at its inset, legend left, filter right (spec decision 1). Reopens T037.
- [ ] T002 [BLOCKED: owner] Does the dock keep the design's off-scale numbers (22, 26, 30 and 34px controls, radius 7, and mono labels at 10.5 and 11px) or round to the rungs, corners and the 12px type floor? Default: the design's numbers as named exceptions (spec decision 2). Reopens T020.
- [ ] T003 [BLOCKED: owner] Is a Thread with no role absent from the Roles view, or drawn in a "no role" bucket? Default: absent, per R5 (spec decision 3). Reopens T039.
- [x] T004 [DECIDED by the owner 2026-11-14: spec 010] Does spec 010 or spec 028 build the recorded source of a handoff that the handoff edge needs (`docs/superpowers/plans/2026-11-14-028-stage7-handover.md:74-77`)? Default: 010, as Phase 9 here; nothing in Phase 9 starts before the answer.
- [x] T005 [DECIDED by the owner 2026-11-14: not built] Is `fleet_events_since(seq)` built at all, now that `thread_events` already returns a stored Thread's events (plan.md, finding 2)? Default: not built; Phase 10 stays unstarted and T053 rewrites `docs/superpowers/TODO.md:379` to say why.
- [ ] T006 [BLOCKED: owner] Does the timeline's stamp slot show the readout ("live, 12m 48s so far") or the wall clock? Default: the readout, with the wall clock as its `title` and `aria-valuetext` (spec decision 4). Reopens T044.
- [ ] T007 [BLOCKED: owner] `permission.requested` names no tool call, so is the gate joined to the agent only, or also to its tool by a line labelled as inferred? Default: the agent only; no tool-to-gate line is drawn (plan.md, finding 3). Reopens T025.
- [ ] T008 [BLOCKED: owner] Does the Terminal keep a control that re-opens the dock, which the design does not draw? Default: the band chevron stays, labelled "Show orchestration graph" / "Collapse dock" (spec decision 5). Reopens T012.

---

## Phase 1: Setup

- [ ] T009 Create `ui/src/surfaces/terminal/fleet.fixture.ts`: builders `thread(overrides)`, `event(type, payload, ts)`, `task(overrides)`, `role(overrides)` and `sealedRun(overrides)` returning the real `ThreadView`, `api.TervinEvent`, `api.Task`, `api.Role` and `api.SealedRun` shapes, moved from the local helpers at the top of `ui/src/surfaces/terminal/usefleet.test.ts` so that file and the new ones share one. No behaviour; `usefleet.test.ts` stays green.
- [ ] T010 [P] Census before any test is renamed or deleted: `grep -rn` the thirteen test names in `ui/src/surfaces/terminal/dock.dom.test.tsx`, the names in `usefleet.test.ts`, `ui/src/design/glow/graph.dom.test.tsx` and `graph-layout.test.ts`, across `docs/`, `CLAUDE.md`, `README.md`, `.warden/requirements.yaml` and `.warden/cuj/surfaces.yaml`. Record each citation in this file under "Citations found" (add the heading). `ui/src/lib/docs.evidence.test.ts` and `ui/src/design/test-counts.test.ts` fail on a document citing a test or a count that no longer exists, so every later task that removes a cited test edits the citing line in the same commit.

---

## Phase 2: Foundational (blocks every story)

- [ ] T011 Test first, in `ui/src/surfaces/terminal/dock.dom.test.tsx`: `one_flag_opens_and_closes_the_dock_and_a_stored_preference_survives` (the store's `dockOpen` is read from the existing settings key `terminalDockOpen`, defaults to open, and a toggle writes that same key). Then implement `dockOpen` and `toggleDock` in `ui/src/lib/store.ts`, with the settings read where `useTerminalSurface.ts:56` does it today.
- [ ] T012 Test first, in `ui/src/surfaces/terminal/terminal.dom.test.tsx`: `the_terminal_reads_the_shared_dock_flag_and_its_chevron_says_which_way_it_goes` (labels "Show orchestration graph" and "Collapse dock"). Then remove the local `dockOpen` state from `ui/src/surfaces/terminal/useTerminalSurface.ts:52,79-84,91-94` in favour of the store's, and update `ui/src/surfaces/terminal/TerminalSurface.tsx:170-183,295-303`. `DOCK_WIDTH` stays where `docs/COMPONENTS.md` pins it.
- [ ] T013 Tests first, in `ui/src/design/glow/graph-layout.test.ts`: `a_thread_is_a_column_and_its_events_are_rows_down_it` (Trace columns at `74 + i*118`, rows from 96 stepping 78), `every_task_group_is_laid_out_and_none_is_dropped_past_the_third`, `the_threads_and_roles_views_sit_on_the_same_lane_grid`, `a_cluster_box_is_the_box_of_its_members_and_never_holds_a_stranger`, `one_node_is_never_fitted_above_135_percent` (the fit's `k` is clamped to 0.2..1.35 with 16px padding; closes `docs/superpowers/TODO.md:218`), `the_fit_and_reset_return_the_same_transform`. Keep `produces_the_same_layout_twice_for_the_same_graph`, `produces_the_same_layout_when_the_caller_returns_its_threads_in_another_order`, `draws_no_edge_and_no_node_for_a_handoff_naming_something_that_is_not_here` and `lays_out_an_empty_graph_without_throwing`.
- [ ] T014 Implement T013 in `ui/src/design/glow/graph-layout.ts`: `GraphView` gains `"trace"`; `GraphNodeInput` gains `kind` (`agent | tool | gate | you | join`), `flag`, `selected` and `at` (the node's own first event time); `GraphNodeState` gains `failed` and `stalled`; `GraphEdgeInput` gains `kind`; the layout is the lane arithmetic, deterministic by sorted id as today; export `fitTransform(box, viewport, inspectorHeight)`. Remove the `dagre` import. If `grep -rn "dagre" ui/src` is then empty, remove `dagre` and `@types/dagre` from `ui/package.json` and run `pnpm install` so `pnpm-lock.yaml` moves in the same commit; rewrite the module's header comment, which argues for dagre.
- [ ] T015 Tests first, in a new `ui/src/surfaces/terminal/fleet.test.ts`: `a_thread_is_under_a_task_only_where_a_sealed_run_names_both` (the join is `SealedRun.thread_id` with `SealedRun.task_id`, never `Task.thread_id`, which holds only the current Thread), `a_thread_started_from_the_composer_has_no_task_and_no_cluster`, `a_role_colour_is_the_stored_roles_and_a_role_id_with_no_row_takes_the_no_role_ink`, `a_failed_thread_is_drawn_failed_and_not_idle` (this replaces `draws_a_failed_thread_still_rather_than_borrowing_a_live_state_for_its_colour` in `usefleet.test.ts:59`; move that claim, do not keep both).
- [ ] T016 Implement T015: create `ui/src/surfaces/terminal/fleet.ts` exporting the pure `deriveFleet({ threads, tasks, specs, roles, runs, view, now, cut })` and the tables `NODE_KINDS`, `EDGE_KINDS`, `FLAG_KINDS` (one list each, Constitution VII). In `ui/src/surfaces/terminal/useFleet.ts`, read `api.taskList()`, `api.specList()`, `api.roleList()` and `api.runList({ limit })` on mount and again when any Thread's state changes, with no timer; a failed read leaves the previous answer and draws no cluster, and never an error over the graph. These four commands are already registered and already called (`api.ts:1653,4626,4850,4993`); no command is added. The `runList` limit is a named constant with its reason.

**Checkpoint**: one flag, one layout, one derivation module. Nothing user-visible has changed except a failed Thread's ring.

---

## Phase 3: User Story 1 - The dock is the design's, on Board and Terminal (P1) MVP

**Goal**: the same 360px aside on both surfaces, the design's head, an inspector that opens in place.

**Independent Test**: `pnpm exec vitest run --maxWorkers=4 ui/src/surfaces/terminal/dock.dom.test.tsx ui/src/surfaces/board/board.dom.test.tsx`.

- [ ] T017 [US1] Tests first, in `ui/src/surfaces/board/board.dom.test.tsx`: `the_board_offers_show_orchestration_graph_only_while_the_dock_is_closed`, `the_board_mounts_the_same_dock_the_terminal_does`, `closing_the_dock_on_one_surface_closes_it_on_the_other`. Then mount `<Dock/>` in `ui/src/surfaces/board/BoardSurface.tsx` at `DOCK_WIDTH` and add the 28px header button. In the same commit remove the absence row "The orchestration graph and timeline" from `ui/src/surfaces/board/useBoard.ts:289-292` and its assertion at `board.dom.test.tsx:190`, and check `ui/src/empty.dom.test.tsx` still passes: a row left behind paints an absence over something built.
- [ ] T018 [US1] Tests first, in `ui/src/surfaces/terminal/dock.dom.test.tsx`: `the_head_offers_trace_threads_and_roles_with_a_tip_each_and_trace_is_where_it_opens`, `the_dock_has_no_heading_and_no_auto_follow`, `the_live_dot_is_drawn_only_while_a_thread_is_in_flight_and_the_playhead_is_live`, `switching_the_view_clears_the_selection`, `reset_says_the_zoom_it_will_leave`. Delete the five claims that rest on the removed band (`:114`, `:162`, `:186`, `:204`, `:211`) and rewrite `:130` for three views, fixing any citation T010 found. Then: `ui/src/design/glow/Graph.tsx` drops the heading, the Live pill and `controls` (and `graph.dom.test.tsx:204,218,229,239,268,276` leave or move with them); `ui/src/surfaces/terminal/Dock.tsx` draws the 44px head; `useFleet` exposes `viewOptions` with `tip` and defaults to `"trace"`. Sentences go in `ui/src/lib/strings.ts`. The live dot declares its kind for `ui/src/design/dots.test.ts` and pulses under `[data-live]`, a selector already in `ui/src/design/live.ts`.
- [ ] T019 [P] [US1] Test first, in `ui/src/design/chrome.test.ts`: add `.terminal-dock` to the `GLASS` list (`:434-446`; the comment at `:430-432` asks for it when drawn). Then give `.terminal-dock` in `ui/src/surfaces/terminal/terminal.css:454-460` the half-strength well and `--tervin-glass-blur`. All three chromes must answer: under Paper and Graphite glass is the panel, so no chrome is branched on.
- [ ] T020 [US1] Test first, in `ui/src/design/components.test.ts`: add the dock's heights 22, 26, 30, 34 and its radius 7 to the named exceptions beside the nine graphics (`:361`, `:487`), each with the design line it comes from. Read `ui/src/design/type-floor.test.ts` before writing any 10.5 or 11px label: if it refuses mono labels under 12px with no exemption route, stop and put the question to T002 instead of weakening the test. Then write the sizes in `ui/src/surfaces/terminal/terminal.css`. Depends on T002's default.
- [ ] T021 [US1] Tests first, in `ui/src/design/glow/graph.dom.test.tsx`: `a_drag_writes_a_transform_on_the_canvas_and_renders_nothing` (a spy on the component's render count stays flat across twenty pointer moves), `the_wheel_zooms_between_35_and_300_percent_and_stops_there`, `reset_returns_to_the_fit_and_leaves_the_view_the_playhead_and_live_alone`, `the_cursor_says_grab_and_grabbing`. Then implement pan and wheel zoom in `ui/src/design/glow/Graph.tsx` with a ref on the canvas group, using `ui/src/lib/drag.ts` where its absolute-position contract fits; React state is written once at gesture end, for the Reset title. Remove `onResetView`'s reset of view, position and Live at `ui/src/surfaces/terminal/useFleet.ts:274-278`. The re-measure the design runs every 400ms is a `ResizeObserver`, not a timer.
- [ ] T022 [US1] Tests first, in `dock.dom.test.tsx`: `a_node_click_opens_the_inspector_in_the_dock_and_the_surface_does_not_change`, `a_second_click_or_the_close_control_shuts_it`, `the_selected_node_is_ringed_and_says_so_to_a_screen_reader` (the ring plus `aria-pressed`, since colour is never the only statement). Then add the sheet to `Dock.tsx` (rows from `fleet.ts`, absences in the muted ink), and replace `onNodeClick`'s `setSurface("agents")` at `useFleet.ts:235-241` with selection. The sheet takes focus order after the canvas and `Escape` closes it only while focus is inside it, so an unhandled key still reaches the terminal.
- [ ] T023 [US1] Test first, in `dock.dom.test.tsx`: `open_makes_the_thread_active_on_the_terminal_and_the_toast_offers_the_way_back` (the toast reads "Following <name> across every pane"; its "Graph" action sets the surface to Board, the view to Threads and that node selected). Then implement the action in `useFleet.ts` through `setActiveThread`, `setSurface` and the existing toast host; surface ids come from `SURFACES`, none is written here.

**Checkpoint**: US1 ships alone. The graph still has no edges, and the dock says so in the inspector's Handoffs row once T031 lands; until then `dock-no-edges` stays.

---

## Phase 4: User Story 2 - The Trace view draws the recorded events, and only those (P1)

**Goal**: one column per Thread, built from its own events.

**Independent Test**: `pnpm exec vitest run --maxWorkers=4 ui/src/surfaces/terminal/fleet.test.ts`.

- [ ] T024 [US2] Tests first, in `fleet.test.ts`: `a_tool_call_is_a_node_named_by_the_first_word_of_what_it_ran`, `a_tool_call_says_succeeded_or_failed_and_how_long_and_never_an_exit_code` (the Exit code row reads "not reported by this runtime"), `a_tool_call_with_no_completion_is_still_open`, `the_agent_is_joined_to_a_tool_by_the_event_that_named_that_tool` (a `calls` edge exists because `tool.requested` is on that Thread and carries the `tool_use_id`). Then implement agent and tool nodes and `calls` edges in `fleet.ts`.
- [ ] T025 [US2] Tests first, in `fleet.test.ts`: `a_permission_request_is_a_gate_joined_to_the_agent_that_was_asked`, `no_line_joins_a_gate_to_a_tool_because_no_event_names_both` (plan.md finding 3), `an_open_request_is_drawn_as_you_with_no_verdict_yet`, `a_gate_says_refused_or_allowed_from_the_answer_that_carried_its_request_id`, `an_answer_with_no_request_id_closes_no_gate` (`permission.granted` and `denied` carry an optional `request_id`; one without it is kept as its own row on the agent and never matched by `action` text), `a_request_tervin_could_only_watch_reads_observed` (FR-015: `interceptable: false` or `tervin_can_intercept: false` gives "observed" in the Verdict row and no gate word). Then implement gate and You nodes with `gate` and `blocked` edges from the agent. Depends on T007's default.
- [ ] T026 [US2] Tests first, in `fleet.test.ts`: `a_subagent_is_joined_to_the_task_call_its_own_event_names` (`subagent.progress.tool_use_id` is the parent's `Task` call, so the `spawn` edge runs from that tool node), `a_tool_a_subagent_ran_hangs_off_the_subagent` (`tool.requested.parent_tool_use_id`), `a_runtime_that_reports_no_subagents_gets_no_spawn_edge_and_no_sentence_about_one`. Then implement. Nothing here tests the runtime id: the edge follows the event.
- [ ] T027 [US2] Tests first, in `graph.dom.test.tsx`: `each_edge_kind_has_its_own_dash_and_its_word_is_the_paths_title` (no label pill), `the_dash_travels_only_on_a_live_edge_under_a_live_playhead`. Then draw the four observed kinds in `Graph.tsx` and `ui/src/design/glow/glow.css`, the travelling dash under `.glow-graph-edge[data-live]` only. Run `ui/src/design/motion.test.ts`: `a_loop_runs_only_on_something_live` must pass with no selector added to `ui/src/design/live.ts`. `handoff` and `join` are defined in `EDGE_KINDS` and nothing in Stage A emits them.
- [ ] T028 [US2] Test first, in `fleet.test.ts`: `an_edge_is_drawn_only_from_an_event_that_named_both_ends` (SC-003: a fixture with no `subagent.*`, no `permission.*` and no handoff source yields only `calls` edges; a property check over every emitted edge asserts both ids occur in one event's payload or on its Thread), and `two_threads_under_one_task_are_not_joined`, replacing `reports_no_edges_between_two_threads_that_merely_share_a_project` (`usefleet.test.ts:44`) with the stronger claim. No implementation: this is the guard on T024 to T026 and stays for Stage B.
- [ ] T029 [US2] Tests first, in `fleet.test.ts`: `every_inspector_row_the_runtime_did_not_report_says_so_in_the_muted_ink` (Finish reason, Exit code, Tokens, Cost, Isolation "not recorded"), `finish_reason_is_still_running_then_the_failure_then_not_reported`, `the_ledger_row_is_the_hash_of_the_run_with_that_thread_id_or_pending`. Then implement `rows` per node kind in `fleet.ts`, with every sentence in `ui/src/lib/strings.ts`.
- [ ] T030 [US2] Tests first, in `graph.dom.test.tsx`: `a_tool_is_a_rectangle_a_gate_a_diamond_and_an_agent_a_circle`, `a_node_takes_its_roles_stored_colour_as_an_attribute_and_not_as_a_custom_property`, `a_live_unflagged_node_blooms_and_an_idle_one_carries_neither_gradient_nor_glow`, `a_node_appears_without_a_spring`. Then implement shapes, halo and bloom in `Graph.tsx` and `glow.css`; delete the spring-in rule (`glow.css:2680-2689`, `@keyframes glow-node-in` at `:3386`, the reduced-motion override near `:3415`) and the test `springs_a_node_in_over_the_node_rung_with_a_curve_that_overshoots_once` (`graph.dom.test.tsx:346`). `ui/src/design/tokens.test.ts`, `chrome.test.ts`'s `a_gradient_a_glow_or_a_blur_appears_only_under_a_live_state_selector` and `motion.test.ts` must pass.
- [ ] T031 [US2] Tests first, in `fleet.test.ts` and `dock.dom.test.tsx`: `a_thread_that_began_from_a_tervin_packet_says_so_and_is_joined_to_nothing` (a `handoff.received` gives the agent's inspector a row "Began from a packet Tervin built" with "unedited" or "edited before it was sent", and no edge, because the receipt names the prompt and not the source Thread), `the_packets_own_text_and_the_threads_title_never_make_an_edge` (a prompt containing "Built by Tervin from Thread <id>" and a title "Handoff from X" produce no edge), `handoffs_reads_none_recorded_where_no_receipt_exists`. Then implement, and move the sentence from the standalone `dock-no-edges` span (`Dock.tsx:72-78`) into the inspector's Handoffs row; `says_no_handoffs_recorded_rather_than_leaving_the_space_between_nodes_blank` (`dock.dom.test.tsx:54`) and `insets_the_edges_sentence_itself_because_the_bands_above_it_run_edge_to_edge` (`:226`) are rewritten or leave with it.
- [ ] T032 [US2] Tests first: in `fleet.test.ts` `a_cluster_is_labelled_with_the_tasks_key_from_the_sealed_run`; in `graph.dom.test.tsx` `a_thread_with_no_task_stands_in_its_own_column_with_no_box`. Then draw Trace clusters in `Graph.tsx` with labels in the HTML overlay.

**Checkpoint**: US1 and US2 together are the Trace view (SC-003).

---

## Phase 5: User Story 3 - Flags, the alert row, and Flagged only (P2)

**Independent Test**: `fleet.test.ts` with `now` passed in, never read.

- [ ] T033 [US3] Tests first, in `fleet.test.ts`: `a_running_thread_silent_for_longer_than_the_bound_is_stalled_by_the_age_of_its_last_event_of_any_kind`, `a_thread_streaming_messages_is_never_stalled`, `a_finished_thread_is_never_stalled`, `the_stall_sentence_blames_a_tool_only_while_one_is_open_and_no_request_is`. Then implement `STALL_AFTER_MS = 120_000` in `fleet.ts` with the reason from spec FR-007 written beside it (verify `crates/agent-runtime/src/claude/normalize.rs` still says a `subagent.progress` arrives about every hundred tokens before citing it). In `useFleet.ts` add the clock that feeds `now`, running only while some Thread is `inFlight`, the same predicate `useThreads` uses; test `the_stall_clock_does_not_exist_while_nothing_is_in_flight` in `usefleet.test.ts`.
- [ ] T034 [US3] Tests first, in `fleet.test.ts`: `a_tool_open_longer_than_the_bound_and_every_completed_one_is_the_bottleneck`, `the_ratio_is_named_only_when_a_completed_span_exists_to_divide_by` (otherwise "the only open span"). Then implement.
- [ ] T035 [US3] Tests first, in `fleet.test.ts`: `a_held_request_is_flagged_with_the_time_its_own_holds_until_leaves`, `the_deadline_figure_is_read_from_the_request_and_never_written_as_a_literal`, `a_request_with_no_holds_until_waits_indefinitely_and_is_not_flagged`. Then implement through `deadlineKind` in `ui/src/lib/deadline.ts`, the one shared reading; do not restate `HOLD_BUDGET` in the UI.
- [ ] T036 [US3] Tests first, in `dock.dom.test.tsx`: `the_alert_row_is_absent_with_no_flags_and_the_canvas_does_not_move`, `three_flags_read_three_nodes_need_a_look_and_open_on_a_press`, `pressing_an_alert_selects_its_node`, `the_alert_dot_is_a_statement_and_the_sentence_beside_it_is_the_state`. Then draw the row in `Dock.tsx`; the dot declares its kind for `ui/src/design/dots.test.ts`, and the chevron's 160ms sits under the 400ms ceiling `motion.test.ts` holds.
- [ ] T037 [US3] Tests first: in `ui/src/design/glow/chip.dom.test.tsx` `an_amber_chip_says_on_or_off_in_its_label_and_not_only_in_its_colour`; in `dock.dom.test.tsx` `flagged_only_dims_every_unflagged_node_and_says_how_many_it_is_showing`, `the_legend_draws_one_dot_per_stored_role_in_that_roles_colour`. Read `ui/src/design/dim.test.ts` first: the 0.22 dim has to pass whatever it holds about dimmed text, or the figure goes to T002. Then add the amber tone to `ui/src/design/glow/Chip.tsx` and the legend, note and filter row to `Dock.tsx`. Depends on T001's default.

---

## Phase 6: User Story 4 - Threads and Roles views, with honest meters (P2)

**Independent Test**: `fleet.test.ts` on a fixture of four Threads: two with a role and token reports, one with a role and none, one with no role.

- [ ] T038 [US4] Tests first, in `fleet.test.ts`: `the_threads_view_is_one_circle_per_thread_captioned_with_its_elapsed_time_and_state`, `threads_are_boxed_by_the_spec_their_task_belongs_to`, `the_designs_results_artifacts_and_task_edges_are_not_drawn_because_nothing_reports_them`, `a_click_in_the_threads_view_also_makes_that_thread_active`. Then implement the Threads view and its inspector rows (Runtime, State, Doing, Elapsed, Tokens, Cost, Isolation, Deadline kind) and the actions "Open in Terminal" and "Full trail".
- [ ] T039 [US4] Tests first, in `fleet.test.ts`: `the_roles_view_is_one_circle_per_stored_role`, `a_thread_with_no_role_is_in_no_node`, `a_role_is_haloed_while_any_of_its_threads_waits_on_you`, `no_line_joins_two_roles_until_a_handoff_names_both_threads`. Then implement the Roles fold and its rows; Default mode is `Role.default_mode`. Depends on T003's default.
- [ ] T040 [US4] Tests first, in `fleet.test.ts`: `a_meter_reads_tokens_last_turn_and_how_long_ago`, `a_role_meter_says_how_many_of_its_threads_reported`, `a_runtime_that_never_reported_tokens_reads_no_tokens_reported`, `no_slot_in_the_dock_draws_a_rate` (the string `tok/s` occurs nowhere in `fleet.ts`, `useFleet.ts`, `Dock.tsx`, `Graph.tsx` or the dock's entries in `strings.ts`; SC-002). Then implement from the store's `costPoints`; verify `COST_SERIES_POINTS` in `ui/src/lib/store.ts` by symbol before relying on it.
- [ ] T041 [US4] Test first, in `ui/src/surfaces/agents/useagents.test.ts`: `filtering_by_a_role_keeps_only_threads_launched_as_that_role_and_says_which_role_is_on`. Then add the filter to `ui/src/surfaces/agents/useAgents.ts` and `AgentsSurface.tsx` by `ThreadView.role.id`, with a visible way to clear it, and wire the Roles inspector's "Filter Agents by role".

---

## Phase 7: User Story 5 - Live and Scrubbed (P2)

**Independent Test**: `usefleet.test.ts` driving the playhead; `timeline.dom.test.tsx`.

- [ ] T042 [US5] Tests first, in `usefleet.test.ts`: `a_tool_call_alone_puts_no_approval_on_the_track`, `a_permission_request_is_the_approval_dot`, `a_run_shorter_than_a_second_draws_one_tick_and_a_three_second_run_draws_four` (labels deduplicated by text; closes `docs/superpowers/TODO.md:219`). Update `puts_only_the_five_kinds_it_has_a_word_for_on_the_track` (`:105`). Then change `kindOf` (`useFleet.ts:88-94`) and the ticks (`:187-190`).
- [ ] T043 [US5] Tests first, in `usefleet.test.ts`: `a_scrub_past_995_thousandths_is_live_again`, `playback_reaching_the_end_is_live`, `playback_covers_six_thousandths_of_the_track_a_second_at_1x`. Rewrite `takes_the_playhead_off_the_present_when_it_is_scrubbed_and_not_before` (`:144`), `moves_the_playhead_while_play_is_pressed_and_stops_it_at_the_end` (`:168`) and `covers_the_trace_faster_at_a_higher_speed_because_the_number_is_a_multiplier` (`:240`). Then replace `TRACE_PER_SECOND` (`useFleet.ts:42`) with the design's rate, its comment saying why a full replay now takes about 167 seconds at 1x, and set Live at the end.
- [ ] T044 [US5] Tests first, in `ui/src/design/glow/timeline.dom.test.tsx`: `the_stamp_slot_reads_how_far_into_how_long_and_the_wall_clock_is_its_title`, `a_track_that_does_not_begin_at_a_start_says_from_when_it_was_recorded` (a 6px mark at the left edge titled "Recorded from <time>; earlier events were not kept by this window", and nothing on the track claims a start), `play_and_the_speed_control_are_titled`. Keep `:298-337`. Then add `readout`, `stampTitle` and `gap` props to `ui/src/design/glow/Timeline.tsx` and compute them in `useFleet.ts` (test `the_readout_is_live_so_far_or_a_position_of_the_span` in `usefleet.test.ts`). The mark declares its kind for `dots.test.ts`. The `role="slider"` exemption in `docs/INDICATION.md` section 8 covers the playhead only: add no progressbar role and no bar element. Depends on T006's default.
- [ ] T045 [US5] Test first, in `usefleet.test.ts`: `a_handoff_dot_is_drawn_only_from_a_receipt_the_host_wrote` (a `handoff.received` gives one `handoff` dot at its own `ts`; a prompt that merely looks like a packet gives none). Then map it in `kindOf`.
- [ ] T046 [US5] Tests first, in `usefleet.test.ts`: `a_stored_thread_on_the_dock_gets_its_recorded_events_through_the_existing_command` (`api.threadEvents` is called once per Thread that has none loaded, never per render), `a_thread_whose_events_hit_the_5000_cap_keeps_the_gap_mark`. Then load them in `useFleet.ts` through the store's existing `openStoredThread` path or `api.threadEvents` directly, without changing the active Thread. `thread_events` is already in `generate_handler!`; no command is added.
- [ ] T047 [US5] Tests first, in `fleet.test.ts`: `a_tool_or_gate_that_had_not_happened_yet_is_absent_from_a_scrubbed_graph` (each node by its own `ts`), `nothing_is_ringed_live_blooms_or_travels_while_scrubbed`. Keep `leaves_a_thread_that_had_not_started_off_a_scrubbed_graph` (`usefleet.test.ts:264`). Then implement the `cut` filter in `deriveFleet`.

---

## Phase 8: User Story 6, first half - Scale is measured, not asserted (P3)

- [ ] T048 [US6] Test first, in `fleet.test.ts`: `five_hundred_threads_derive_five_hundred_nodes_and_none_is_thinned`, using a generator `syntheticFleet(n)` added to `ui/src/surfaces/terminal/fleet.fixture.ts` (each Thread with a start, three tool calls and one gate). Dropping nodes to stay fast is the same defect as inventing edges.
- [ ] T049 [US6] Write `tests/e2e/fleet-scale.e2e.ts`: read `tests/e2e/fixture.ts` and `tests/e2e/ipc.ts` first and seed 200 and then 500 Threads by whatever route the harness already has for putting Threads in a window. If the only route is a new host command or a new e2e hook, stop: that is an addition to the IPC surface and goes to T059's review, and this task is recorded as not done with that reason. The test records `requestAnimationFrame` gaps over a 5 s scripted drag and over 4x playback, and writes the median, the 95th percentile and the worst gap to the run's artefacts. It asserts nothing about the figures; it fails only if the dock draws fewer nodes than it was given. It returns early with the reason when the e2e binary is absent.
- [ ] T050 [US6] Take the measurement: `pnpm e2e:build`, then run T049's file three times on an idle machine (state the load average, as `docs/PERFORMANCE.md`'s method paragraphs do), webgl and dom well renderers both if the figure differs.
- [ ] T051 [US6] Record it: add a section "## The orchestration graph, at 200 and 500 nodes" to `docs/PERFORMANCE.md` with the method, the machine, the macOS version, the three runs and what was not measured (a real fleet's event rate, a graph with handoff edges). Then rewrite the comment on `SVG_NODE_CEILING` in `ui/src/design/glow/Graph.tsx:75-82` to state the figure measured in place of "nobody has run this at 200 nodes yet", and update `records_the_threshold_the_canvas_path_is_measured_against_in_phase_five` (`graph.dom.test.tsx:356`). If 200 nodes miss a 16.7ms frame, say so and open a follow-up; do not switch renderer in this spec.
- [ ] T052 [US6] Photograph in the real window, both chromes that differ (Glow and Paper): one node (the fit ceiling), a sub-second run (one tick), a flagged stall with the alert row open, the inspector open on a gate. What a frame shows that a test did not goes to `docs/superpowers/TODO.md`. This is the verification jsdom cannot give; "looked right" is not written down as one.
- [ ] T053 Documents, in one commit with the last Stage A code change they describe: rewrite `docs/COMPONENTS.md:529-577` (Graph: three views, 30 active and 28 idle, shapes, no spring-in) and `:959-963` (Dock: no Auto-follow, no control band), which `ui/src/design/design-doc.test.ts` reads; mark `docs/superpowers/TODO.md:218`, `:219` and `:380` done with what closed them, rewrite `:379` (`fleet_graph` retired, since the graph is a pure function of events; `fleet_events_since` per T005) and `:319` (R8 re-read: tokens per turn stands, the Trace view derives from events and not from Thread state alone); fix every citation T010 found. Run `ui/src/lib/docs.evidence.test.ts` and `ui/src/design/test-counts.test.ts`.

**Checkpoint**: Stage A complete. Everything above ran on data that already crossed IPC.

---

## Phase 9: The handoff edge (Stage B, review first)

Starts only after T004 is answered "010". If the answer is "028", T054 to T056 are deleted here and T057 and T058 wait for 028's event.

- [ ] T054 Write `specs/010-fleet-graph/review-gate.md`, section A, and request an adversarial Codex review of it (`/codex:adversarial-review`), before T055 and T056. It must cover: the two shapes (an optional `from_thread` on `handoff.received`, or a separate `handoff.sent` written on the source Thread, which is 028 `tasks.md` T033's shape) and which is chosen; that the host alone writes it, and only after `send_input` reports `handed_over` (`crates/tervin-app/src/commands.rs:5475-5500`); that no adapter's normaliser can produce it; what a stored event from before the change deserialises to (the field absent, so no edge, never a guess); what `crates/tervin-app/src/disclosure.rs:689` lets a reader outside the process see of a Thread id; what happens when the source Thread is forgotten; and that `ui/src/components/ThreadPanel.tsx:486-496` keeps reading the receipt unchanged. Record the findings and their resolution in the same file. Stop if a finding needs an architectural change.
- [ ] T055 [REVIEW] Tests first, in the `mod tests` of `crates/tervin-core/src/events.rs` (beside `a_handoff_receipt_names_its_prompt_and_is_quiet`, `:675`): `a_handoff_names_the_thread_it_was_built_from`, `a_receipt_stored_before_the_source_was_recorded_still_reads_and_names_none`. Then add the reviewed shape to `EventPayload` and `kind()`. In the same commit: the match arm in `crates/tervin-app/src/disclosure.rs:689`, the type in `ui/src/lib/api.ts`, and the event name in `ui/src/lib/severity.test.ts:70` if a new name was chosen. No SQLite schema changes: the payload is stored as JSON.
- [ ] T056 [REVIEW] Tests first, in `crates/tervin-app/tests/handoff_send.rs`, against a real `Store` in a temporary directory: `a_sent_packet_records_the_thread_it_came_from`, `a_packet_that_was_only_queued_records_no_source` (no receipt means no edge), `a_failed_send_records_nothing`. Then write the source in `send_handoff` in `crates/tervin-app/src/commands.rs` from `taken.snapshot().from_thread`. Another agent was editing this file on 2026-11-14: rebase onto its work first and re-read by symbol. The `thread_handoff_send` command's arguments and return type do not change; if the review finds they must, that is a second IPC change and returns to T054.
- [ ] T057 [US4] Tests first, in `fleet.test.ts`: `a_handoff_edge_joins_the_two_threads_its_event_names`, `a_handoff_whose_source_thread_is_not_on_the_dock_draws_no_edge_and_keeps_its_receipt_row`, `the_edge_travels_only_while_both_threads_are_in_flight_under_a_live_playhead`. Extend `an_edge_is_drawn_only_from_an_event_that_named_both_ends` (T028) to cover it. Then emit `handoff` edges in `deriveFleet` for the Trace and Threads views and name the source in the receiving node's Handoffs row.
- [ ] T058 [US4] Test first, in `fleet.test.ts`: `two_roles_are_joined_by_the_number_of_handoffs_recorded_between_their_threads`. Then emit the Roles view's counted edges.

---

## Phase 10: The host feed (Stage B, review first)

Starts only after T005 is answered "build it". Under the default, none of these is done.

- [ ] T059 Write `specs/010-fleet-graph/review-gate.md`, section B, and request an adversarial Codex review of it, before T060 and T061. It must cover: what `fleet_events_since(seq) -> { seq, events }` returns that `thread_events` and `threads_recent` do not (one cursor across Threads, no 5000 cap) and why that is worth a command; where `seq` comes from without a schema change (if it needs a new column or index in `block-engine`, that is a schema change with its own plan and review, and this phase stops); the bound on one answer and what is said when it is hit; that it reads stored events only and sends nothing anywhere; that event names are one exported list read by `ui/src/lib/ipc.registered.test.ts` and by a Rust test; and, if T049 stopped for want of a seeding route, whether an e2e-only hook belongs here.
- [ ] T060 [REVIEW] Tests first, in a new `crates/tervin-app/tests/fleet_events.rs`, against a real `Store` in a temporary directory: `events_after_a_cursor_come_back_in_the_order_they_were_stored`, `a_cursor_at_the_newest_event_returns_nothing_and_the_same_cursor`, `an_answer_cut_at_the_bound_says_so_and_names_where_to_resume`, `no_event_is_dropped_between_two_pages`. They fail to compile until T061; that is the failing state.
- [ ] T061 [REVIEW] Implement `fleet_events_since` in a new `crates/tervin-app/src/fleet.rs` and add it to `generate_handler!` in `crates/tervin-app/src/lib.rs`. In the same commit, because each pair is bound: `docs/ARCHITECTURE.md` names `tervin-app/src/fleet.rs` (`ui/src/lib/docs.cratemap.test.ts`); `ui/src/lib/api.ts` gains `fleetEventsSince` with its `invoke()` call (`ui/src/lib/ipc.registered.test.ts`) and a reader outside `api.ts` (`ui/src/lib/exports.reachable.test.ts`), which is T062's hook, so T062 lands in this commit too. Say in the message which tests bound it.
- [ ] T062 [US6] Tests first, in `usefleet.test.ts`: `a_window_opened_over_a_finished_session_draws_the_track_a_live_window_drew`, `the_gap_mark_is_gone_once_the_host_has_handed_back_the_start`. Then read the feed in `useFleet.ts` in place of T046's per-Thread calls.

---

## Phase 11: Polish and gates

- [ ] T063 Run `cargo fmt`, `cargo clippy --workspace` (Stage B only), `pnpm lint`, and the NUL-byte sweep from `CLAUDE.md` with `bash` over the tree. Two answers under `not text:` are expected and are not damage: a zero-length file and `ui/src/lib/markdown.test.ts`.
- [ ] T064 Run the repository gates and record each result in the commit message: `pnpm exec vitest run --maxWorkers=4`, `cargo test --workspace --no-fail-fast`, `pnpm lint`, `pnpm typecheck` (SC-006). Name `chrome.test.ts`, `motion.test.ts`, `components.test.ts`, `dots.test.ts`, `design-doc.test.ts` and, for Stage B, `docs.cratemap.test.ts` and `ipc.registered.test.ts` in the commit that moved each bound pair.
- [ ] T065 Write what was not verified into `docs/superpowers/TODO.md`: the design's `D:line` citations not re-read against `Tervin.dc.html`; the dock under a screen reader (add the dock to the honest list in `docs/ACCESSIBILITY.md` if nobody listened to it); frame time on a real fleet as opposed to a synthetic one; a graph with handoff edges at scale; and the six design bindings the spec reports to the owner's Claude Design file ("Changes outside this repository").

---

## Dependencies and execution order

- T009 before every test task. T010 before any task that deletes or renames a test (T018, T030, T031, T043).
- Foundational: T011 before T012 and T017; T013 before T014; T014 before T021, T027, T030, T032; T015 before T016; T016 before every US2 to US5 task.
- US1 (T017 to T023) depends on Foundational. MVP.
- US2 (T024 to T032) depends on T016 and T022 (the inspector draws its rows). T028 after T024 to T026.
- US3 (T033 to T037) depends on US2: flags sit on Trace nodes.
- US4 (T038 to T041) depends on T016 and T022; it can run beside US3 only in a separate worktree, since both edit `fleet.ts`.
- US5 (T042 to T047) depends on T016; T047 depends on T024 to T026.
- Phase 8: T048 and T049 after US2; T050 after T049; T051 after T050; T053 last in Stage A.
- Phase 9: T004, then T054, then T055, then T056, then T057, then T058.
- Phase 10: T005, then T059, then T060, then T061 with T062.
- Polish last.

## Parallel opportunities

- T010 beside T009.
- T019 (`chrome.test.ts`, `terminal.css`) beside T018 (`Dock.tsx`, `Graph.tsx`).
- T041 (`surfaces/agents/`) beside any `fleet.ts` task.
- T044's `Timeline.tsx` half beside T042 and T043 (`useFleet.ts`).

```text
Agent A: T024 → T025 → T026 → T028 → T029   (fleet.ts)
Agent B: T027 → T030 → T032                  (Graph.tsx, glow.css)
```

## Implementation strategy

1. MVP: T009 to T023. The design's dock on both surfaces, a fit that cannot blow one node up, an inspector in place.
2. Trace: T024 to T032. The feature's point: recorded events drawn, and only those.
3. Flags, views, timeline: T033 to T047, in the spec's priority order.
4. Measure and document: T048 to T053.
5. Stage B only after the owner answers T004 and T005, each behind its review.

Commit per task group. Each commit message says which consistency tests bound it and what was verified and how; "tested manually" is not a verification.
