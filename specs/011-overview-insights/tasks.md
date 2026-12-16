# Tasks: Usage (was Insights), after the shadcn redesign

**Input**: [plan.md](plan.md) of 2026-11-16, [spec.md](spec.md) as corrected for spec 048.

**Tests**: each task names its tests first, as claims about behaviour, and they are seen failing
before the implementation in the same task is written. Dom tests mock the IPC boundary only.

**Gate**: T012 writes `review-gate.md` and the review brief. No task marked `[REVIEW]` starts
before a review round recorded in `review-gate.md` (T013) returns GO with no blocking finding
open. Round 1 returned NO-GO and is answered; round 2 is requested. Those tasks add one command,
`insights_series`, to `generate_handler!`. No SQLite schema change, no rules-engine, ledger-seal
or shell-hook change.

**Order**: Phases 1 to 3 need no review and no owner answer; Usage leaves `UNBUILT` at T010.
Phase 4 writes the gate and stops. Everything after it waits for the review.

## Format: `[ID] [P?] [REVIEW?] Description`

- **[P]** can run in parallel (different files, no dependency on an incomplete task)
- **[REVIEW]** changes the IPC command surface, or is a query whose shape is that command's
- **[BLOCKED: owner]** needs the owner's answer; the default is what the other tasks build

---

## Phase 1: Setup

- [x] T001 Re-plan against this branch: plan.md and tasks.md rewritten, spec.md corrected where spec 048 made it false. Documents only, one commit.

## Phase 2: Owner questions

None stops Phase 3. Each states the default the other tasks build.

- [x] T002 Should Usage leave `UNBUILT` on recorded data alone? **Answered by the goal of 2026-11-16** (no surface in `UNBUILT`): yes, and it names what it lacks.
- [x] T003 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] A default chord for Usage? Default: none; `surface.usage` exists with an empty default, like History and Diagnostics.
- [x] T004 Approval wait by deadline kind, which needs a `deadline_kind` field on `permission.requested` in `crates/tervin-core/src/events.rs` and every adapter? **Moot after review round 1**: approval wait from Thread events is not computed at all, because no stored answer carries its request's id (`review-gate.md`, finding 1).
- [ ] T005 **Decided 2026-12-10 by the owner: yes, a searchable list of verdicts in History.** [was BLOCKED: owner] Recent verdicts (a list of verdicts, the old Overview section) has no surface. Default: not built by 011; Usage draws verdict outcome counts from `insights_series`; a list is a later History › Decisions change with its own command.
- [ ] T006 **Decided 2026-12-10 by the owner: yes, how long tasks take.** [was BLOCKED: owner] Cycle time, whose only slot was the Board chip. Default: not computed by `insights_series`. If wanted on Usage: first `in_progress` to first `done`, a Send back does not restart the clock.
- [x] T007 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Do the Readouts switches in Settings hide Usage's figures? Default: no; Usage is where somebody goes to read them.

## Phase 3: Usage on recorded data (no review)

**Goal**: Usage is built from this window's Threads and one existing read, is offered under More, and `UnbuiltSurface.tsx` is gone.

- [x] T008 Derivations. Tests first in `ui/src/surfaces/usage/useusage.test.ts`, against pure functions exported from `ui/src/surfaces/usage/useUsage.ts`: `an_agent_that_reported_tokens_is_one_row_with_its_total_and_its_last_turn`; `an_agent_that_reported_nothing_is_not_a_row_and_not_a_zero`; `a_runtime_that_priced_nothing_says_no_cost_reported_and_never_zero_dollars`; `money_without_tokens_says_no_tokens_reported`; `a_turn_count_at_the_kept_bound_says_it_is_the_last_sixty_and_not_every_turn`; `a_thread_read_back_from_disk_has_no_turn_seen_in_this_window`; `the_last_turn_is_tokens_at_the_runtimes_own_time_and_never_a_rate`; `the_cost_sentence_counts_who_priced_their_work_and_who_did_not`; `gate_results_are_counts_of_the_runs_read_and_each_names_that_denominator`; `every_gate_word_is_a_row_even_at_zero`; `a_short_page_is_the_whole_ledger_and_a_full_page_is_the_newest_runs_only`; `it_names_what_it_cannot_show_and_why`. Then implement `agentRows`, `costSentence`, `gateResults` and `NOT_DRAWN` in `useUsage.ts`, strings in `ui/src/lib/strings.ts` under `usage.*`; export `COST_SERIES_POINTS` from `ui/src/lib/store.ts` and `runtimeName` from `ui/src/surfaces/agents/useAgents.ts`.
  Built as written, with `LEDGER_PAGE` (200) exported beside them. The last claim was renamed: the surface, not the derivation, names where the plan is (`says_what_it_cannot_show_on_its_face`), so the derivation's claim is that each reason is the missing read. Seen failing first (no module), then 12 of 12. Commit `405b799`.
- [x] T009 The surface, unmounted. Tests first in `ui/src/surfaces/usage/usage.dom.test.tsx`: `draws_this_windows_agents_and_the_ledgers_gate_results_from_one_read`; `with_no_agent_reporting_it_says_so_and_offers_to_start_one`; `a_failed_ledger_read_gives_the_hosts_reason_and_reads_again_and_leaves_the_agents_drawn`; `an_empty_ledger_says_nothing_has_run`; `draws_no_progress_bar_no_meter_no_percentage_and_no_rate`; `says_what_it_cannot_show_on_its_face`; `an_answer_that_arrives_after_unmount_is_dropped`. Then `useUsage()` (store selectors for `threads` and `costPoints`, `api.ledgerRecent(200)` on mount behind a liveness guard, `readAgain`) and `ui/src/surfaces/usage/UsageSurface.tsx` (`PageHeader`, bordered sections in Diagnostics' form, a table of agents, `Empty` for each empty state, shadcn `Button`). `empty.dom.test.tsx` gains the file in its census and its three `Empty` sites; `redrawn.ts` and `tailwind.css` gain the file.
  Built as written. No `Button` is written on the surface: the one control is the failed read's, and `Empty` draws it. The ledger answer is one tagged state (`reading`, `unread`, `empty`, `read`). Seen failing first (no component), then 7 of 7. Commit `405b799`.
- [x] T010 Usage leaves `UNBUILT` and is offered, one commit (plan.md, "What is atomic"). Tests first: `empty.dom.test.tsx` loses the `UnbuiltSurface` import, site, census entry, path-route entry and its two `describe` blocks; `app.codesplit.test.ts` gains `./surfaces/usage/UsageSurface` in the lazy list and `LAZY_MARKERS` and loses `./components/UnbuiltSurface` from `STATIC`; `app.keybindings.dom.test.tsx` holds every surface to an action, Usage included, and no surface hidden; `shell.dom.test.tsx` `more_opens_history_usage_diagnostics_and_settings` (the name 048 T020 wrote before Usage was hidden) and the mark walk over all eight; `palette.dom.test.tsx` and `palette.sources.dom.test.tsx` find Usage under Go to. Then: `App.tsx` gains the lazy import and the case, loses the `UnbuiltSurface` import and mount, and `SURFACES` loses `hidden` and its type field; `dispatchAction`, `MoreMenu.tsx` and `CommandPalette.tsx` lose their `hidden` filters; `keymap.ts` gains `surface.usage` with `keys: ""` and its `ACTION_STATUS` row; `ui/src/components/UnbuiltSurface.tsx` is deleted, with its lines in `redrawn.ts` and `tailwind.css`. Documents in the same commit: `CLAUDE.md` (the Suspense paragraph's exceptions, "Three files write surface ids a second time" becomes two, "One is not built yet" becomes eight built), `README.md` (Usage's bullet, the More sentence), `docs/ARCHITECTURE.md` (the surfaces paragraph and the code-split paragraph), `docs/DESIGN.md` (the keyboard paragraph), `.warden/requirements.yaml` and `.warden/cuj/surfaces.yaml` (the renamed shell test).
  Built as written, and the full suite found four more bound to it, all moved in the same commit: the no-default-chord lists in `lib/keymap.test.ts` (whose test is renamed `no_chord_is_bound_twice_and_four_actions_have_no_default_chord`) and `components/keyreference.dom.test.tsx`, the `NO_DEFAULT_CHORD` pair in `app.keybindings.dom.test.tsx`, and `docs/ACCESSIBILITY.md`, which named the old shell test (`docs.evidence.test.ts`). `tests/e2e/screenshots.ts`'s notice says Usage is built and not yet photographed. Seen failing first (9 claims across six files), then green. Commit `9acd313`.
- [x] T011 Look at it: `pnpm screens` and read any scenario that changed. Driving `pnpm app` with a Thread reporting tokens is recorded as done or as "not verified in the real window".
  `pnpm screens` wrote 12 of 12. Palette changed for this reason and was read: Go to lists Usage between History and Diagnostics, with no chord. No scenario draws Usage itself (`ui/src/screens.tsx` has none). Board and Wide differ between two runs of the same tree, and Main, Nested and TerminalSplit differ from the committed pictures with nothing in this change reaching them; those five were not kept. `pnpm app` was not driven: **not verified in the real window**.

**Checkpoint**: eight of eight surfaces built and reachable; `UNBUILT` and `hidden` are gone.

## Phase 4: The review gate (blocks every `[REVIEW]` task)

- [x] T012 Write `specs/011-overview-insights/review-gate.md` and `docs/superpowers/plans/2026-11-16-011-review-brief.txt`, a design and correctness review of `insights_series`: name, arguments, return shape, the four read-only queries and the index each uses, project scoping (`tasks.project_root`; the events' `project` column and a row with none), the bounds on every read and what the answer says when one is reached, local-day boundaries from the window and why, the delta-and-clamp rule and that it is `withCostPoint`'s, money only from a reported `total_cost_usd`, the request-answer pairing, a failed member answered in place, no payload text returned, not reachable from `ctl`, MCP or disclosure, and owner questions T004 to T006. **Stop here.**
  Written; the review has not been requested. Work stops here until it is recorded (T013).
- [x] T013 Record each review round in `review-gate.md` (findings, what changed, what was declined and why) and revise T014 to T021. No `[REVIEW]` task starts while a blocking finding is open.
  Round 1 (2026-11-16, NO-GO, five P1 and four P2) is recorded unedited in `review-round1.md` and answered in `review-gate.md`, "Round 1 findings and answers": the command is narrowed to the board, and cost per day and approval wait from events are not computed, each with a follow-up note that is not a task. T014 to T021 are revised below. The round 2 brief is `docs/superpowers/plans/2026-11-16-011-review-brief-round2.txt`. This task closes when a round records GO.
  Rounds 2 and 3 are recorded and answered. **Round 4 (`8f55604`) records GO for the narrowed command**, and NO-GO for the built surface on three P2s, which are answered in `review-gate.md`, "Round 4 findings and answers" (`d480e63`, `1595b4b`, `a07a3bf`) before T015 starts.

## Phase 5: `insights_series` (after review)

- [x] T014 **Withdrawn after round 1.** Event queries in `crates/block-engine/src/store.rs` (`cost.updated` and `permission.*`). Neither can give an exact figure from what is stored: no stored answer carries its request's id, and no stored usage report says whether it is a running total or one turn's (`review-gate.md`, "What this command does not compute"; findings 1 and 2). Nothing is built; the follow-up notes there say what would bring each back.
- [x] T015 [P] [REVIEW] Board reads in `crates/tervin-work/src/store.rs`: `Store::verdict_counts(project_root, since, now)` and `Store::gate_waits(project_root, since, now)`, the queries, ordered classification, scope precedence and median exactly as `review-gate.md` writes them, and the `VerdictCounts` and `GateWaits` types beside the board's other serialised types. Neither uses `verdict_from_row`, `gate_from_row` or `parse_ts`. Tests first in its `mod tests`, against a real store file, rows written through the store's own writers and, for values no writer produces, by SQL on the same connection: the fifteen named in `review-gate.md`, "Tests that will hold it", from `counts_each_outcome_of_this_project_in_the_window` to `a_time_that_does_not_parse_is_unreadable_and_never_read_as_now`.
  Built as written; the types are in `model.rs` beside `GateRequest`. The round 2 classification cases are store tests here, where the classification is, rather than host tests: `a_gate_whose_task_records_no_project_is_unscoped_though_its_spec_is_this_projects`, `an_unscoped_row_with_malformed_fields_is_only_unscoped`, `a_scoped_row_outside_the_window_with_an_unreadable_field_is_unreadable`, `a_gate_requested_at_since_is_counted_and_one_requested_at_now_is_not`, `a_zero_length_wait_is_answered_and_in_the_median` (no answered gate giving `None` is asserted in `an_answer_at_or_after_now_leaves_the_gate_open`). Twenty tests; against stubs answering zero, nineteen failed on their assertions and `a_gate_requested_before_since_is_not_counted_though_answered_inside` (an exclusion) passed vacuously; then twenty of twenty.
- [x] T016 [REVIEW] Host tests first in `crates/tervin-app/tests/insights_series.rs` against a real board file: the six named in `review-gate.md`, from `two_spellings_of_one_instant_are_one_window` to `the_mcp_server_offers_no_such_tool`, and the spec's figures through the command's own path (16, 7 and 2 of 25; a median of 2m 41s over 4 answered of 5 requests). Round 2 cases, required: a Task with an empty `project_root` whose Spec is in this project counts as unscoped, without falling back to the Spec; an unscoped row with malformed fields counts only as unscoped; a scoped out-of-window row with an unreadable selected field counts as unreadable; each member failing alone, in both directions.
  Built through `work::read_insights`, the command's body with `now` handed in, against a real board file; values no writer produces and the dropped tables go through a second connection to that file (`rusqlite` as a dev-dependency of `tervin-app`, the version `tervin-work` already locks). Eight tests: the six named, `the_specs_figures_come_through_the_commands_own_path`, and T017's `a_span_of_exactly_744_hours_is_accepted_and_one_beyond_it_refused`. The three classification cases above are store tests (T015's note). Against a stub body answering zero, six failed on their assertions; `a_30_day_window_across_a_daylight_saving_change_is_accepted` passed on the stub, which accepted everything, and `the_mcp_server_offers_no_such_tool` does not reach the body. Then eight of eight.
- [x] T017 [REVIEW] The command in `crates/tervin-app/src/work.rs` (request parsing, `MAX_SPAN` with its reason, `now` and the project captured once, each member's fixed failure sentence), its `generate_handler!` entry as `work::insights_series`, `insightsSeries` and its types in `ui/src/lib/api.ts`, and `useUsage` calling it, one commit. Bound by `every_registered_command_has_something_that_calls_it` (which reads `work::` already, `ipc.registered.test.ts:51`, so the scanner does not change) and `exports.reachable.test.ts`. No new module, so `docs.cratemap.test.ts` is not engaged. Round 2 cases, required: gates requested exactly at `since` and at `now`; zero-length answered waits; no answered gate gives `median_ms: None`; a span of exactly 744 hours accepted and one beyond it refused.
  Built as written, in one commit with T016 and T018 (the registration, its `api.ts` caller and its real caller cannot be split). The wrapper replaces `blocking`'s join-error message, which formats a panic's text, with a fixed sentence. `work.rs`'s header names the command and its own scan's count is 26. The gate cases are store tests (T015's note); the 744-hour case is a host test (T016's note).
- [x] T018 Usage draws verdict outcomes and board gate waits, tests first in `useusage.test.ts` and `usage.dom.test.tsx`: `since_is_the_local_midnight_29_days_back_across_both_daylight_saving_changes`; `a_zone_whose_midnight_is_skipped_starts_the_window_at_that_days_first_instant` (each with the process zone set for the test and restored); `verdict_outcomes_are_counts_of_decisions_with_their_sum_named_and_no_share_of_zero`; `gate_waits_name_the_median_over_answered_of_requests_and_each_exclusion`; `a_failed_member_draws_its_sentence_and_leaves_the_other_drawn`; `the_board_figures_clear_on_a_project_switch_and_a_reply_for_the_project_left_is_dropped` (`projectSwitches` and the project root, `useBoard`'s guard); `says_approval_wait_is_not_recorded_because_no_answer_is_tied_to_when_it_was_asked`; `says_why_cost_and_tokens_per_day_are_not_drawn`. `NOT_DRAWN` loses the verdicts sentence, and the other two take the reasons in plan.md, "What Usage says it cannot show".
  Built as written, with `boardFigures` and `windowStart` in `useUsage.ts` and an "On this project's board" section. Two more claims beyond the eight: `draws_the_boards_verdict_outcomes_and_gate_waits_with_their_scope` (the request's `since` is a local midnight) and the derivation half of `a_failed_member_draws_its_sentence_and_leaves_the_other_drawn`. The window tests also cross a year's end and February with and without a leap day, and assert the instant, the calendar date and the offset (round 2). Seen failing first (twelve, against the surface before the read), then 34 of 34. The not-drawn section points at `review-gate.md`, where each is argued, rather than plan.md.

## Phase 6: Polish

- [x] T019 [P] `docs/PERFORMANCE.md`: `insights_series` at 1,000 and 10,000 rows each of `verdicts` and `gate_requests` in a real board file, or the row says it was not measured. No frame budget is claimed either way.
  Measured by `times_the_insights_reads_at_one_and_ten_thousand_rows` (ignored, run by hand in release): medians of 0.53 and 0.44 ms at 1,000 rows, 6.4 and 5.6 ms at 10,000, on a machine at load average 96. Not measured, and said so: other projects' rows in the file, the window's side, contention, an idle machine.
- [ ] T020 [DEFERRED: partly done. TODO.md's Phase 5 Usage line says what Usage draws and does not (`637da70d`), which is the Usage line 048 T113 asked for, and Warden's `REQ-SURFACE-usage` holds three `usage.dom.test.tsx` claims (`9acd3139`). Not done: `review-gate.md`'s two follow-up notes as open work in TODO.md, and a requirement that holds the board figures (`insights_series`, `useusage.test.ts`). Not scheduled; the coordinating session left spec 011 out of the coming waves on 2026-11-19; unblocked when the owner schedules it] [P] `docs/superpowers/TODO.md`: Usage done with what it draws and what it does not; 048 T113's "Usage" line answered; the two follow-up notes in `review-gate.md` recorded as open work. Warden requirements for Usage's claims.
- [ ] T021 [DEFERRED: partly done. The four suites ran green on the merged tree that carries 011, at #193's merge (`1d9c333e`, gates on `857b9cd`: `cargo test` 3,286 passed, vitest 5,398 of 5,398, lint and typecheck clean); no NUL-byte sweep is recorded for this spec, and this closing run comes after T020. Not scheduled; the coordinating session left spec 011 out of the coming waves on 2026-11-19; unblocked when the owner schedules it] The NUL-byte sweep with `bash`, then the gates from the full runs only.
- [ ] T022 [DEFERRED: no design draws a stat strip or a configurable chip since spec 048 (plan.md, decision 4), and a week's cost cannot be added up from stored usage reports, which do not say whether their counts are running totals (plan.md, "What Usage says it cannot show", 1); a design that draws one and a report that says which it is unblock it. Added 2026-11-19 from `docs/superpowers/TODO.md` Phase 5] The v3 spec's configurable stat chips and "Cost this week". Cycle time is T006.

---

## What became of the 2026-11-14 tasks

| Old | What it was | Now |
|---|---|---|
| T001 | `UnbuiltSurface.tsx` counts its own table | done then; the file is deleted by T010 |
| T002 | Insights early on the ledger? | answered by the goal (T002) |
| T003 | Glow composites | obsolete: Glow is deleted (048 phase 8) |
| T004 | approval wait by deadline kind | kept as T004 |
| T005 | Overview row click | obsolete with Overview |
| T006 | the "Blocked" chip | obsolete: the stat strip is gone |
| T007 | cycle time and Send back | folded into T006 |
| T008 to T014 | Overview built on existing reads | built on 2026-11-14 in an untracked folder, then removed by 048 T024; its sections live where the plan's table says |
| T015 | drive Overview in the app | obsolete |
| T016, T017 | stat chip sparklines | obsolete: no stat strip |
| T018 to T020 | the review gate for two commands | T012, T013, for one command |
| T021 to T024 | `verdict_recent` and Recent verdicts | not built; owner question T005 |
| T025 to T028 | board and event queries, host tests | T014 to T016, without cycle time (T006) |
| T029 to T033 | Insights drawn, leaves `UNBUILT` | T008 to T010 on recorded data; T018 after review |
| T034 | cost and tokens per day | T018 |
| T035, T036 | Cost this week and cycle time chips | obsolete |
| T037 | one Thread row for Agents and Overview | obsolete with Overview; Usage reuses `runtimeName` and `railCost` instead |
| T038 to T042 | performance, documents, Warden, gates, real app | T019 to T021, T011 |

## Task count

21 tasks. `[REVIEW]`: 3 (T015 to T017; T014 withdrawn after round 1). `[BLOCKED: owner]`: 4
(T003, T005 to T007; T004 moot after round 1). Without review or owner answer: T001, T002, T008
to T013.
