# Tasks: Overview, Insights and stat chips

**Input**: Design documents from `specs/011-overview-insights/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md)

**Tests**: required by the constitution (Principle II). Each task names its tests first, as
claims about behaviour, and they fail before the implementation in the same task is written. Host
tests open real in-memory SQLite stores. Dom tests mock the IPC boundary only, in the shape of
`ui/src/surfaces/runs/runs.dom.test.tsx`.

**Gate**: T019 (write `review-gate.md` and request an adversarial Codex review) and T020 (close
its blocking findings) must be complete before any task marked `[REVIEW]`. Those tasks add two
commands to `generate_handler!` in `crates/tervin-app/src/lib.rs`. No SQLite schema changes in
this feature: the board file stays at schema 5 and the workspace file at 2, and no index is added.
No rules-engine, ledger-seal or shell-hook change.

**Order**: Phases 1 to 4 use only data that already crosses IPC and need no review. Overview
leaves `UNBUILT` at T014. Everything from Phase 5 on is behind the gate.

**Line numbers** are as read on `v3-p4-models` on 2026-11-14 with about 110 uncommitted paths in
the tree. Re-read by symbol before editing.

## Format: `[ID] [P?] [REVIEW?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an incomplete task)
- **[REVIEW]**: changes the IPC command surface, or is a query whose shape is that command's;
  may not start before T019 and T020
- **[BLOCKED: owner]**: needs the owner's answer; the default is what the other tasks build
- **[Story]**: US1 to US4 from spec.md

---

## Phase 1: Setup

- [x] T001 Fix the unbound count in `ui/src/components/UnbuiltSurface.tsx:47` (spec FR-010). Test first, in `ui/src/components/empty.dom.test.tsx` beside `counts_the_surfaces_it_draws_an_absence_for` (`:2469-2486`): `the_sentence_above_the_table_counts_the_table`, which reads `/The (\w+), in \`SURFACES\` order/` out of the source and asserts the word equals `UNBUILT.length`. It fails today on "three" against two. Then change `:47` to "The two". No other file moves.

---

## Phase 2: Owner decisions

None of these stops Phases 3 and 4. Each states the default the later tasks build; an answer that
differs changes the task named.

- [ ] T002 [BLOCKED: owner] Should Insights leave `UNBUILT` early on ledger data alone (Runs by outcome, gates enforced against observed, over the rows `ledger_recent` reads), which the design does not draw? Default: no; Insights waits for `insights_series` (T031). A yes inserts a phase after Phase 4.
- [ ] T003 [BLOCKED: owner] Add Glow composites for pixel parity with the design's panel renderer (D:276-303), given `Row` is already taken by `ui/src/design/glow/Table.tsx` and `Chart` already draws labelled bars? Default: no new composite; compose from `Panel`, `Table`, `Chart`, `Pill`, `Empty`. A yes adds a task before T012 and moves CLAUDE.md's "twelve composites" and `docs/COMPONENTS.md`.
- [ ] T004 [BLOCKED: owner] Group approval wait by deadline kind, which needs a `deadline_kind` field on `permission.requested` in `crates/tervin-core/src/events.rs` and in every adapter, because the stored event has none? Default: group by the stored `runtime_id` and add no field (T027, T030).
- [ ] T005 [BLOCKED: owner] A click on an Overview Thread row: open the Terminal (spec US3.5) or select the Thread and show Agents, which is how `useAgents.ts:428-441` opens one today? Default: Agents (T008, T010).
- [ ] T006 [BLOCKED: owner] The "Blocked" chip: the design's value (Threads waiting on you, D:760) or the product's (cards in `blocked`)? Default: keep the product's; `useboard.test.ts`'s existing claim stands and FR-008's second half is not built.
- [ ] T007 [BLOCKED: owner] Cycle time: does a Send back restart the clock? Default: no; one span from the first `to_status = in_progress` to the first `to_status = done` (T025, T028).

---

## Phase 3: User Story 3 - Overview on data that already crosses IPC (spec P2, built first) MVP

**Goal**: Overview stops saying "not built yet". It draws Waiting on you, Running now, Gates open,
Tasks, Recent runs, Repository and Knowledge, and names Recent verdicts as the section it does not
draw yet.

**Independent Test**: `pnpm exec vitest run --maxWorkers=4 ui/src/surfaces/overview` passes, and
the only commands the surface invokes are `gate_list`, `task_list`, `ledger_recent` and
`path_index_status`.

- [x] T008 [US3] Thread rows. Tests first in `ui/src/surfaces/overview/useoverview.test.ts` (shape of `ui/src/surfaces/board/useboard.test.ts`), against pure functions exported from `useOverview.ts`: `a_thread_with_two_open_requests_is_one_row_that_says_two_decisions_waiting`; `the_waiting_count_is_threads_and_is_the_same_number_the_bell_reads` (uses `waitingOnYou`, `ui/src/lib/store.ts:8138`); `a_gate_tervin_can_only_observe_says_observed_in_the_rows_words` (the pill label carries `· observed` when `threadStatus(...).enforceable` is false); `a_thread_with_no_role_draws_no_role_rather_than_a_placeholder`; `a_working_thread_is_under_running_now_and_a_finished_one_is_under_neither`; `the_row_carries_the_weakest_deadline_among_its_requests` (`deadlineFor`, `ui/src/lib/deadline.ts:63`). Then implement `threadRows(threads, pendingApprovals, now)` in `ui/src/surfaces/overview/useOverview.ts` using `deckGroup`, `threadStatus`, `deadlineFor` and `ThreadView.role`; row `onOpen` is `setActiveThread` (or `openStoredThread` for a stored row) then `setSurface("agents")` (T005's default).
- [x] T009 [US3] Board, ledger and index rows. Tests first in the same `useoverview.test.ts`: `counts_tasks_per_board_column_and_says_how_many_are_in_no_column` (`columnFor`, `ui/src/lib/board.ts:157`); `criteria_met_is_out_of_the_criteria_somebody_wrote_and_says_none_written_at_zero`; `an_open_gate_row_names_its_kind_its_task_and_how_long_it_has_been_open`; `a_run_tervin_only_observed_is_labelled_observed_and_never_approved` (`GATE_LABEL`, `gateWasEnforceable`); `a_capped_walk_says_walk_capped_beside_the_file_count`; `a_running_walk_is_a_count_and_a_unit_with_no_total` (asserts the row object has no `total`, `percent` or `fraction` key); `with_no_walk_running_the_row_says_how_long_the_last_one_took`; `embeddings_says_none_and_that_tervin_indexes_paths_not_content`; `recent_verdicts_is_named_as_not_drawn_and_says_which_command_it_waits_on`. Then implement `taskCounts`, `gateRows`, `runRows`, `repositoryRow`, `knowledgeRows` and the `absences` list (shape of `BoardAbsence`, `ui/src/surfaces/board/useBoard.ts:264`) in `useOverview.ts`.
  Built as written, plus `repositoryRow` with its own claim, `a_project_with_no_git_status_says_so_instead_of_a_branch`: the store keeps null for both no repository and a failed status read, so the row says "no Git status" and names both causes. Knowledge is three rows (Files indexed, Indexing, Embeddings); the spec's "Last indexed" row is not drawn.
- [x] T010 [US3] The surface, mounted. Tests first in `ui/src/surfaces/overview/overview.dom.test.tsx`: `draws_every_section_from_four_reads_that_already_exist_and_invokes_nothing_else` (records every mocked `invoke` and asserts the set is exactly `gate_list`, `task_list`, `ledger_recent`, `path_index_status`); `says_nothing_is_waiting_on_you_in_the_same_words_as_the_agents_inbox`; `says_nothing_running_and_routes_to_specs`; `the_thread_sections_say_they_are_this_windows_threads`; `a_failed_read_names_the_section_it_took_gives_the_hosts_reason_and_leaves_the_others_drawn`; `read_again_reads_again_and_the_surface_says_when_it_last_read`; `opening_a_thread_row_selects_the_thread_and_shows_agents`; `a_waiting_row_states_waiting_in_words_and_not_only_in_amber`; `draws_no_progress_bar_no_meter_and_no_percentage` (no `role="progressbar"`, `<progress>`, `<meter>` or `aria-valuenow` in the container, and no `%` in its text); `is_drawn_the_same_with_quiet_chrome_on_and_off`; `an_answer_that_arrives_after_unmount_is_dropped` (the generation guard `useRuns.ts` uses).
  Built as written, plus `an_older_answer_that_arrives_after_a_newer_read_is_dropped`, which is the generation guard's observable half. `an_answer_that_arrives_after_unmount_is_dropped` can assert only that nothing was reported, because React 19 is silent about a state write after unmount.
- [x] T011 [US3] Implement `useOverview()` in `ui/src/surfaces/overview/useOverview.ts`: store selectors for `threads`, `pendingApprovals`, `gitStatus`, `tasks`; four reads on mount (`gateList`, `taskList`, `ledgerRecent(10)`, `pathIndexStatus`), each with its own `reading` and `problem` and a generation guard; `readAgain`; `readAt` as a clock string. Ten ledger rows because the section is a glance and the Runs surface is one press away; write that beside the constant. Every string the surface draws is decided here. T008 to T010's hook-level assertions pass.
  One generation covers the four reads rather than one each: Read again starts all four together, and each still lands and fails on its own. The reads also run again when the project changes under the open surface. `now` ticks once a second only while a Thread is waiting, and the hook reads no `holds_until` of its own: `lib/deadline.ts` is the one derivation.
- [x] T012 [US3] Implement `ui/src/surfaces/overview/OverviewSurface.tsx`: root `<div data-testid="overview-surface">`, the design's title and blurb ("The fleet at a glance. Every number here was observed."), one `Panel` per section with a `Table` of rows, `Pill` for a state word, `Chip` for a count, `Empty` for each empty and failed section with a route, and the `absences` list at the foot in the Board's form. No gradient and no glow outside a waiting or running row's live-state selector; no inline colour. T010 passes.
  The `Empty` sentences and routes come from `useOverview` through one `Section`, so the surface has two `Empty` sites (`section.unread`, `section.empty`). Tasks is drawn as a count chip per board column and two sentences, not a `Table`. An empty Gates open routes to the Board, because the production writers open a gate only when a Task reaches review. The absences list also names the span, cost and sparkline of a Thread row (T037). The surface line is one sentence, "The fleet at a glance, and every number here was observed.", because `design/prose.test.ts` holds every surface to one; the design's blurb is two.
- [x] T013 [US3] Read-only check before the atomic commit, recorded in `specs/011-overview-insights/research.md` under R5: whether `tests/e2e/visual.e2e.ts` or `tests/e2e/baselines/` holds a baseline of the Overview absence, whether `.warden/cuj/surfaces.yaml` or `.warden/requirements.yaml` names `unbuilt-overview`, and whether any test binds `docs/ARCHITECTURE.md`'s "ten are built". Each hit joins T014's file list.
- [x] T014 [US3] Overview leaves `UNBUILT`, one commit (plan.md "What is atomic", 1). Tests first: in `ui/src/components/empty.dom.test.tsx` change the expected set at `:2352` to `["insights"]`, reword `counts_the_surfaces_it_draws_an_absence_for` (`:2469-2486`) so its pattern reads a singular count, add Overview's `Empty` sites to the site table (`:546-556` neighbourhood) and `surfaces/overview/OverviewSurface.tsx` to the census; in `ui/src/app.codesplit.test.ts` add `"./surfaces/overview/OverviewSurface": "overview-surface"` to `LAZY_MARKERS` (`:67-76`). Then: `ui/src/App.tsx` gains `const OverviewSurface = lazy(...)` beside `:173-194` and `{s.surface === "overview" && <OverviewSurface />}` inside the `Suspense` at `:1205-1238`; `ui/src/components/UnbuiltSurface.tsx` drops the `overview` entry and its header and `:47` say one; `ui/src/lib/keymap.ts:283`'s comment stops saying four. Documents in the same commit: `CLAUDE.md:296-299`, `:333` and `:336-341` (one is not built yet, Insights; eleven are built; Overview is lazy and is drawn from reads that already existed), `README.md:71`, `docs/ARCHITECTURE.md:2134-2135` and `:2145`, `docs/superpowers/TODO.md` ("Overview surface" marked done with the date and what it does not draw). Bound by `names_only_surfaces_the_one_list_has_and_none_that_the_app_renders_a_component_for`, the empty-state census, the code-split census and `docs.claudemd.test.ts`; say so in the commit message.
  Not committed: this pass was told not to commit, so the atomic set is in the working tree together. Also moved, from T013: `tests/e2e/screenshots.ts`'s notice and `.warden/requirements.yaml`'s `REQ-SURFACE-overview`. `README.md` gained an Overview bullet beside the reworded count. The header sentence reads "one of them is built by a later phase" and the pattern takes either number. `useRuns.ts` exports `actor` so Recent runs names an actor in the Runs surface's words.
- [ ] T015 [US3] Drive it in the real app (`pnpm app`): open Overview with `mod+6` and from More, with a Thread waiting, one working and none; with and without a Git repository; press Read again. Record in the commit or PR text what was seen and what was not exercised. If the app cannot be run, say "not verified in the real window".

**Checkpoint**: Overview is built on existing data, lazy, honest about Recent verdicts. Eleven of
twelve surfaces built. Shippable alone.

---

## Phase 4: User Story 4 - Stat chip sparklines from the Board's own reads (P3, no review)

**Goal**: the three chips the Board draws gain a sparkline once two reads exist (FR-008, first half).

**Independent Test**: `pnpm exec vitest run --maxWorkers=4 ui/src/surfaces/board` passes.

- [ ] T016 [US4] Tests first in `ui/src/surfaces/board/useboard.test.ts`: `one_board_read_gives_no_series` (`series` is `null`); `two_reads_give_a_series_of_what_was_read_in_order`; `the_ring_keeps_the_last_twelve_reads_and_drops_the_oldest`; `the_chips_title_says_how_many_reads_this_window`; `a_failed_spec_read_adds_no_sample_for_specs_approved` (an unread count is not a zero); and remove "The stat chips' sparklines" from the expected absences (`:229-230` neighbourhood). Then in `ui/src/surfaces/board/useBoard.ts`: a `useRef` ring of at most 12 samples of the three counts, appended on each completed board read and each Thread-count change, twelve because the design draws twelve points (D:764), written beside the constant; `BoardStat` gains `series: number[] | null` and `title`; the sparkline row leaves `FIXED_ABSENCES` (`:264-300`).
- [ ] T017 [US4] Tests first in `ui/src/surfaces/board/board.dom.test.tsx`: `no_chip_draws_a_sparkline_after_one_read`; `each_chip_draws_a_sparkline_after_two_reads_and_names_the_window_in_its_title`; `the_stat_strip_is_drawn_with_quiet_chrome_on`; update `:186-187` for the absence that left. Then `ui/src/surfaces/board/BoardSurface.tsx` passes `series` and `title` to `StatChip` (`:425-452` neighbourhood). `ui/src/design/chrome.test.ts` stays green: a sparkline is neither gradient nor glow.

**Checkpoint**: everything drawable without a new command is drawn.

---

## Phase 5: The review gate (blocks every `[REVIEW]` task)

- [ ] T018 Re-read the tree for the gate: `crates/tervin-app/src/lib.rs`'s `generate_handler!` (`:1089`), `crates/tervin-app/src/work.rs` (`gate_list` `:1177`, `task_verdict` `:1203`), `crates/tervin-work/src/store.rs` (`verdicts` `:2539`, `transitions` `:2106`, tables `:864-943`), `crates/block-engine/src/store.rs` (`events` `:352-378`, `thread_events` `:1472`), `crates/tervin-app/src/disclosure.rs` and `mcp_server.rs` (to state that neither command is added there), and the history retention reader. Correct plan.md "The two commands" where the tree has moved.
- [ ] T019 Write `specs/011-overview-insights/review-gate.md` and request an adversarial Codex review of it. It covers: the two commands' names, arguments and return shapes (plan.md "The two commands"); the six read-only queries and the indexes each uses; that no table, column or index is added and no `SCHEMA_VERSION` is taken; project scoping by `tasks.project_root` and by the events' `project`, and what happens to a row with neither; the bounds on every read (verdict limit, at most 31 day boundaries, a ceiling on events scanned, and what the series says when the ceiling is reached); that day boundaries come from the window and why; the delta-and-clamp rule and that it matches `withCostPoint` (`ui/src/lib/store.ts:4543-4565`); that money is only a reported `total_cost_usd`; that a failed member is reported in place; that the note text of a verdict is not returned; that neither command is reachable from `ctl`, MCP or disclosure; open questions Q2 and Q6. Ask the reviewer to attack: a figure with a denominator nothing stored, a count that mixes projects, an unbounded scan, a pairing of a request to the wrong answer, and any path by which a stored payload leaves the machine.
- [ ] T020 Record the review in `review-gate.md` (findings, what changed, what was declined and why) and revise plan.md and T021 to T031 to match. No `[REVIEW]` task starts while a blocking finding is open.

---

## Phase 6: User Story 3 - Recent verdicts (after review)

**Goal**: Overview draws Recent verdicts and the absence row leaves.

**Independent Test**: `cargo test -p tervin-app --test verdict_recent` and the Overview dom tests pass.

- [ ] T021 [REVIEW] [US3] Query. Tests first in the `mod tests` of `crates/tervin-work/src/store.rs`: `the_newest_verdicts_of_one_project_come_back_newest_first_and_bounded`; `a_verdict_filed_in_another_project_is_not_returned`; `a_verdict_whose_task_was_archived_is_still_returned`. Then implement `Store::verdicts_recent(project_root, limit)` beside `verdicts` (`:2539`), a join of `verdicts` to `tasks` ordered by `created_at` descending. No index is added.
- [ ] T022 [REVIEW] [US3] Host tests first in `crates/tervin-app/tests/verdict_recent.rs` (shape of `crates/tervin-app/tests/task_verdict.rs`; `tervin_work::Store::open_in_memory()` and an in-memory `block_engine::Store`): `a_verdict_names_the_thread_of_the_run_that_preceded_it_and_not_the_tasks_current_thread` (file a Run, Send back, relaunch; the first verdict still names the first Thread); `a_verdict_with_no_run_has_no_runtime_and_no_test_count`; `tests_come_from_a_block_of_the_verdicts_thread_or_are_absent`; `observed_gates_counts_only_ledger_rows_whose_gate_was_observed`; `the_note_text_is_not_returned`; `the_limit_has_a_ceiling`. They fail to compile until T023.
- [ ] T023 [REVIEW] [US3] Implement `verdict_recent` and its caller, one commit (plan.md "What is atomic", 2). Create `crates/tervin-app/src/insights.rs` with `#[tauri::command] pub async fn verdict_recent(state, limit: Option<usize>) -> Result<Vec<VerdictRow>>` on the blocking pool; `mod insights` and the handler entry in `crates/tervin-app/src/lib.rs` (`:1089`); `verdictRecent` and `VerdictRow` in `ui/src/lib/api.ts`; `useOverview.ts` calls it as a fifth read; `docs/ARCHITECTURE.md` names `insights.rs` under `tervin-app`. Bound by `every_registered_command_has_something_that_calls_it`, `exports.reachable.test.ts` and `docs.cratemap.test.ts`. T022 passes.
- [ ] T024 [US3] Draw it. Tests first: in `useoverview.test.ts`, `a_verdict_whose_task_has_no_thread_says_no_role_runtime_not_recorded_and_no_test_run_observed`; `a_verdict_over_an_observed_gate_says_the_gate_was_observed_not_approved`; `each_verdict_states_its_outcome_as_a_word`; and delete `recent_verdicts_is_named_as_not_drawn_and_says_which_command_it_waits_on`. In `overview.dom.test.tsx`, `no_verdict_yet_says_so_and_routes_to_review`; `a_failed_verdict_read_leaves_the_other_sections_drawn`; update the invoked-set claim from T010 to five commands. Then `verdictRows` in `useOverview.ts`, the section in `OverviewSurface.tsx`, and the absence row leaves. Update `CLAUDE.md` and `docs/superpowers/TODO.md` where T014 said what Overview does not draw.

---

## Phase 7: User Story 1 - Insights: verdict outcomes and approval wait (P1, after review)

**Goal**: Insights is built and leaves `UNBUILT`; `UnbuiltSurface.tsx` is deleted.

**Independent Test**: `cargo test -p tervin-app --test insights_series` reproduces every figure
from seeded rows; `pnpm exec vitest run --maxWorkers=4 ui/src/surfaces/insights` draws them.

- [ ] T025 [P] [REVIEW] [US1] Board queries. Tests first in the `mod tests` of `crates/tervin-work/src/store.rs`: `verdicts_since_counts_each_outcome_in_one_project_and_nothing_older`; `gate_waits_since_pairs_a_request_with_its_own_answer_and_leaves_the_open_ones_unanswered`; `a_task_started_twice_is_one_span_from_its_first_start_to_its_first_finish`; `a_task_never_started_or_never_finished_has_no_span`; `a_span_is_in_the_window_by_when_it_finished`. Then implement `verdicts_since`, `gate_waits_since` and `cycle_spans_since`, each taking `(project_root, since)`.
- [ ] T026 [P] [REVIEW] [US1] Event queries. Tests first in the `mod tests` of `crates/block-engine/src/store.rs`: `cost_snapshots_since_returns_each_threads_snapshots_in_stored_order`; `permission_events_since_returns_requests_and_answers_with_their_runtime_and_time`; `both_reads_stop_at_their_ceiling_and_say_they_did`; `neither_read_returns_an_event_of_another_kind`. Then implement `cost_snapshots_since(ts, ceiling)` and `permission_events_since(ts, ceiling)` beside `thread_events` (`:1472`), through `events_kind` and `events_ts`. The ceiling's number carries its reasoning in a comment.
- [ ] T027 [REVIEW] [US1] Host tests first in `crates/tervin-app/tests/insights_series.rs`, US1's claims: `sixteen_seven_and_two_verdicts_are_sixteen_seven_and_two_of_twenty_five`; `no_verdict_gives_an_empty_series_and_no_share_of_nothing`; `four_answered_requests_and_one_open_have_a_median_of_2m_41s_and_five_of_five` (answers at 1m, 2m, 3m 22s, 4m); `a_runtime_with_requests_and_no_answer_says_none_answered_yet`; `a_request_tervin_could_only_observe_is_in_no_row_and_in_the_uncounted_figure`; `an_answer_with_no_request_id_is_paired_with_nothing`; `a_request_answered_twice_is_counted_once_by_its_first_answer`; `board_gates_are_their_own_row_from_the_boards_own_table`; `each_series_carries_the_sentence_that_says_what_was_counted`.
- [ ] T028 [REVIEW] [US2] [US4] Host tests first in the same `insights_series.rs`, the remaining members so the command's shape is reviewed and tested once: `cost_per_day_is_the_sum_of_deltas_and_not_the_last_total` (Claude totals 0.5, 1.2, 1.2 give 1.20); `a_total_that_falls_is_clamped_at_zero`; `a_runtime_that_reports_no_money_adds_tokens_and_no_cost`; `a_day_with_no_money_reported_is_absent_and_is_not_zero`; `tokens_are_counted_only_for_days_that_have_ended`; `a_snapshot_is_counted_on_the_local_day_the_window_named` (boundaries either side of a daylight-saving change); `coverage_names_every_registered_adapters_cost_reporting_level`; `events_kept_days_is_reported_when_retention_is_shorter_than_the_window`; `three_tasks_done_after_2h_3h_and_5h_have_a_mean_of_three_point_three_hours_over_three_tasks`; `no_task_done_in_the_window_gives_no_mean`; `one_member_failing_is_reported_in_place_and_the_others_answer`.
- [ ] T029 [US1] UI derivations. Tests first in `ui/src/surfaces/insights/useinsights.test.ts`: `a_share_bar_names_its_denominator_in_the_same_row` ("16 of 25"); `the_verdict_section_title_says_how_many_verdicts_and_over_which_window`; `approval_wait_is_one_row_per_runtime_that_was_stored_and_names_the_runtime`; `a_row_with_no_answer_says_none_answered_yet_and_draws_no_bar_length`; `the_uncounted_row_is_drawn_only_above_zero`; `every_outcome_is_a_word_before_it_is_a_tone`. Then implement the pure functions in `ui/src/surfaces/insights/useInsights.ts` that turn an `InsightsSeries` into `ChartBar` rows (`ui/src/design/glow/Chart.tsx`) and prose rows.
- [ ] T030 [US1] The surface, mounted. Tests first in `ui/src/surfaces/insights/insights.dom.test.tsx`: `draws_verdict_outcomes_and_approval_wait_from_one_read`; `no_verdict_says_no_verdict_has_been_given_yet_and_draws_no_bar`; `no_stored_request_says_so_rather_than_drawing_empty_rows`; `a_failed_member_is_said_in_its_own_panel_and_the_others_are_drawn`; `the_blurb_says_observed_metrics_only_no_forecasts`; `draws_no_progress_bar_no_meter_and_nothing_about_work_in_flight`; `read_again_reads_again_and_says_when_it_last_read`. Panels for cost and tokens are not asserted here; they are US2.
- [ ] T031 [REVIEW] [US1] Implement `insights_series` and its caller, one commit (plan.md "What is atomic", 2). In `crates/tervin-app/src/insights.rs`: `#[tauri::command] pub async fn insights_series(state, request: InsightsRequest) -> Result<InsightsSeries>` on the blocking pool, every member computed independently into `ok` or `failed`; the delta-and-clamp rule written once with the reason `withCostPoint` gives; coverage read from the registered adapters' capabilities. Handler entry in `crates/tervin-app/src/lib.rs`; `insightsSeries` and its types in `ui/src/lib/api.ts`; `useInsights()` computes the local-midnight boundaries and calls it. T027 and T028 pass. Bound by `every_registered_command_has_something_that_calls_it` and `exports.reachable.test.ts`.
- [ ] T032 [US1] Implement `ui/src/surfaces/insights/InsightsSurface.tsx`: root `<div data-testid="insights-surface">`, title and blurb, a `Panel` per series holding a `Chart` of kind `bar` (its first caller) or an `Empty`, and the prose rows. Cost and tokens panels draw a stated absence ("not drawn yet") until T034 so the surface never shows a blank where the design shows a panel. T030 passes. If `Chart`'s doc comment on `proportion` ("of the largest row rather than of a total") is no longer true of every caller, correct the comment in the same commit and add the state to `ui/src/design/glow/chart.dom.test.tsx`.
- [ ] T033 [US1] Insights leaves `UNBUILT` and the file goes, one commit (plan.md "What is atomic", 3). Tests first: in `ui/src/components/empty.dom.test.tsx` delete the `UnbuiltSurface` site (`:546-556`), the `describe` blocks at `:2293-2410` and `:2469-2486` and the import at `:126`, and add Insights' `Empty` sites and file to the tables; in `ui/src/app.codesplit.test.ts` add `"./surfaces/insights/InsightsSurface": "insights-surface"` to `LAZY_MARKERS` and remove `./components/UnbuiltSurface` from `STATIC` (`:92-105`). Then: `ui/src/App.tsx` gains the lazy import and the case, and loses the `UnbuiltSurface` import (`:115`) and mount (`:1237`); delete `ui/src/components/UnbuiltSurface.tsx`. Documents in the same commit: `CLAUDE.md:296-299` (the exceptions list loses the component), `:325-341` ("Three files write surface ids a second time" becomes two; twelve are built), `README.md:71`, `docs/ARCHITECTURE.md:2134-2135` and `:2145`, `docs/superpowers/TODO.md`. Check: `rtk grep -rn "UnbuiltSurface\|not built in this tree yet" ui/src CLAUDE.md README.md docs/ARCHITECTURE.md` names only the Settings sections and Review tabs other specs own.

**Checkpoint**: twelve of twelve surfaces built (SC-002).

---

## Phase 8: User Story 2 - Tokens and cost per day (P2)

**Goal**: the two day series are drawn, partial and saying so.

**Independent Test**: T028's host claims pass; the Insights dom tests below pass.

- [ ] T034 [US2] Tests first. In `useinsights.test.ts`: `cost_bars_are_against_the_highest_day_shown_and_the_row_says_which`; `a_day_with_no_money_reported_says_no_cost_reported_and_never_zero_dollars`; `today_is_labelled_today_so_far`; `the_coverage_row_names_who_reports_money_and_who_does_not`; `tokens_are_never_drawn_as_money`; `the_series_says_how_many_days_of_events_are_kept_when_that_is_under_the_window`. In `insights.dom.test.tsx`: `tokens_per_day_draws_the_designs_no_data_sentence_when_only_today_has_events`; `cost_per_day_draws_five_local_days_newest_last`. Then implement the two panels in `useInsights.ts` and `InsightsSurface.tsx` and remove T032's two stated absences. If the cost bars wear the gradient, the fill is `Chart`'s violet tone or `.glow-bar-fill`, and `a_gradient_a_glow_or_a_blur_appears_only_under_a_live_state_selector` in `ui/src/design/chrome.test.ts` stays green with its list of three unchanged.

---

## Phase 9: User Story 4 - Cost this week and Average cycle time (P3)

**Goal**: the Board draws five chips and no absence row for cost or cycle time (FR-006, FR-007, FR-009).

**Independent Test**: `useboard.test.ts` and `board.dom.test.tsx` assert five chips.

- [ ] T035 [US4] Tests first in `ui/src/surfaces/board/useboard.test.ts`: `cost_this_week_is_the_sum_of_seven_days_where_reported`; `cost_this_week_says_none_reported_when_no_day_reported_money_and_has_no_sparkline`; `the_cost_chip_is_never_live`; `average_cycle_time_is_the_mean_in_hours_and_its_title_names_the_mean_the_count_and_the_window`; `average_cycle_time_says_none_yet_with_no_task_done`; `a_failed_series_read_puts_both_chips_back_in_the_absences_with_the_hosts_reason`; and remove the two absence rows from the expected list (`:229-230` neighbourhood). Then `ui/src/surfaces/board/useBoard.ts` reads `insightsSeries` on each board read, builds chips 4 and 5, and drops "Cost this week, where reported" and "Average cycle time" from `FIXED_ABSENCES` (`:264-276`).
- [ ] T036 [US4] Tests first in `ui/src/surfaces/board/board.dom.test.tsx`: `draws_five_chips_and_no_absence_for_cost_or_cycle_time`; `the_cost_chip_has_no_glow_at_any_value`; update `:182-194`. Then `ui/src/surfaces/board/BoardSurface.tsx` draws the two chips (`:425-452`, `:503-525`).

---

## Phase 10: User Story 3 - One Thread row for Agents and Overview (FR-005, second half)

- [ ] T037 [US3] Lift the row. Tests first in `ui/src/lib/threadrow.test.ts`: `a_row_with_no_cost_reported_says_not_reported`; `a_row_with_no_span_says_not_recorded`; `the_tag_is_derived_from_the_runtime_id_with_no_table`; `a_spark_is_offered_only_from_two_points_up`. Then create `ui/src/lib/threadrow.ts` holding `observedCost` and `spanOf` (moved from `ui/src/surfaces/agents/useAgents.ts:148,175`) and `tagFor` (moved from `useFleet.ts:62-66` if that file exists by then; otherwise leave the tag out and say so); `useAgents.ts` and `useOverview.ts` both import them in the same commit, which is what `exports.reachable.test.ts` requires. Overview's rows gain span, cost and, from two `costPoints`, a sparkline. `ui/src/surfaces/agents/useagents.test.ts` stays green unchanged.

---

## Phase 11: Polish and gates

- [ ] T038 [P] `docs/PERFORMANCE.md` gains a row for `insights_series` at 10,000 and 100,000 stored events, measured against the real app with the method written beside the numbers (FR-011). If it was not measured, the row says so and gives no number.
- [ ] T039 [P] `docs/COMPONENTS.md`: entries for `OverviewSurface` and `InsightsSurface`, and `Chart`'s entry names its caller. `docs/superpowers/TODO.md`: "Insights surface with `insights_series`" and the stat chips line marked done with the date; "Configurable stat chips" stays open and says five fixed chips were built. Report upward in TODO.md, not in code, the design-file gaps the spec lists: no `empty` on Recent verdicts (D:1291) and Verdict outcomes (D:1362), fixed "Day N" labels (D:1357), and approval wait drawn by deadline kind where the stored data has only a runtime (D:1358).
- [ ] T040 [P] Warden: add the requirements and the journey for the two surfaces to `.warden/requirements.yaml` and `.warden/cuj/surfaces.yaml` in the form the other surfaces use, naming the tests from T010, T030 and T027 as the holders of each claim.
- [ ] T041 Run the NUL-byte sweep from `CLAUDE.md` with `bash`, then the gates: `pnpm exec vitest run --maxWorkers=4`, `cargo test --workspace --no-fail-fast`, `pnpm lint`, `pnpm typecheck`, `cargo fmt`, `cargo clippy`. Report counts from the full runs only.
- [ ] T042 Drive both surfaces in the real app (`pnpm app`) against a project with verdicts, a Claude Thread that reported money and a Codex Thread that reported tokens only; compare three figures on Insights by hand against `sqlite3` reads of the two database files. Record what was verified and what was not. Check SC-001 by eye: no bar whose row does not name its denominator.

---

## Dependencies and execution order

- Phase 1 and Phase 2 first; no Phase 2 task blocks Phases 3 and 4.
- Phase 3 (T008 to T015) in order; T014 needs T008 to T013.
- Phase 4 (T016, T017) is independent of Phase 3 and can run beside it.
- Phase 5 (T018 to T020) can be written while Phases 3 and 4 are built. It blocks T021 to T023, T025 to T028 and T031.
- Phase 6 needs T014 and Phase 5. Phase 7 needs Phase 5; T025 and T026 are parallel; T031 needs T025 to T030; T033 needs T032.
- Phase 8 and Phase 9 need T031. Phase 10 needs T014 and is independent of the review.
- Phase 11 last.

## Task count

42 tasks. `[REVIEW]`: 8 (T021, T022, T023, T025, T026, T027, T028, T031). `[BLOCKED: owner]`: 6
(T002 to T007). Without review: T001, T008 to T017, T037.
