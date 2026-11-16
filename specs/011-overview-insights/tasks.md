# Tasks: Usage (was Insights), after the shadcn redesign

**Input**: [plan.md](plan.md) of 2026-11-16, [spec.md](spec.md) as corrected for spec 048.

**Tests**: each task names its tests first, as claims about behaviour, and they are seen failing
before the implementation in the same task is written. Dom tests mock the IPC boundary only.

**Gate**: T012 writes `review-gate.md` and the review brief. No task marked `[REVIEW]` starts
before the review is recorded in `review-gate.md` (T013) with no blocking finding open. Those
tasks add one command, `insights_series`, to `generate_handler!`. No SQLite schema change, no
rules-engine, ledger-seal or shell-hook change.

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
- [ ] T003 [BLOCKED: owner] A default chord for Usage? Default: none; `surface.usage` exists with an empty default, like History and Diagnostics.
- [ ] T004 [BLOCKED: owner] Approval wait by deadline kind, which needs a `deadline_kind` field on `permission.requested` in `crates/tervin-core/src/events.rs` and every adapter? Default: group by the stored `runtime_id` and add no field.
- [ ] T005 [BLOCKED: owner] Recent verdicts (a list of verdicts, the old Overview section) has no surface. Default: not built by 011; Usage draws verdict outcome counts from `insights_series`; a list is a later History › Decisions change with its own command.
- [ ] T006 [BLOCKED: owner] Cycle time, whose only slot was the Board chip. Default: not computed by `insights_series`. If wanted on Usage: first `in_progress` to first `done`, a Send back does not restart the clock.
- [ ] T007 [BLOCKED: owner] Do the Readouts switches in Settings hide Usage's figures? Default: no; Usage is where somebody goes to read them.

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
- [ ] T013 Record the review in `review-gate.md` (findings, what changed, what was declined and why) and revise T014 to T018. No `[REVIEW]` task starts while a blocking finding is open.

## Phase 5: `insights_series` (after review)

- [ ] T014 [P] [REVIEW] Event queries in `crates/block-engine/src/store.rs`, tests first in its `mod tests`: `cost_snapshots_since_returns_each_threads_snapshots_in_stored_order`; `permission_events_since_returns_requests_and_answers_with_their_runtime_and_time`; `both_reads_stop_at_their_ceiling_and_say_they_did`; `neither_read_returns_an_event_of_another_kind`.
- [ ] T015 [P] [REVIEW] Board queries in `crates/tervin-work/src/store.rs`, tests first: `verdicts_since_counts_each_outcome_in_one_project_and_nothing_older`; `gate_waits_since_pairs_a_request_with_its_own_answer_and_leaves_the_open_ones_unanswered`.
- [ ] T016 [REVIEW] Host tests first in `crates/tervin-app/tests/insights_series.rs` against real in-memory stores: spec US1 and US2's figures (16, 7 and 2 of 25; a median of 2m 41s over four answers and one open; $1.20 from totals 0.5, 1.2, 1.2; a falling total clamped at zero; a day with no money reported is absent and not zero; a boundary either side of a daylight-saving change; one member failing is answered in place).
- [ ] T017 [REVIEW] `crates/tervin-app/src/insights.rs` with the command, its `generate_handler!` entry, `insightsSeries` and its types in `ui/src/lib/api.ts`, and `useUsage` calling it, one commit; `docs/ARCHITECTURE.md` names the module. Bound by `every_registered_command_has_something_that_calls_it`, `exports.reachable.test.ts` and `docs.cratemap.test.ts`.
- [ ] T018 Usage draws the day series, verdict outcomes and approval wait, tests first in `useusage.test.ts` and `usage.dom.test.tsx`; the matching sentences leave `NOT_DRAWN`.

## Phase 6: Polish

- [ ] T019 [P] `docs/PERFORMANCE.md`: `insights_series` at 10,000 and 100,000 stored events, measured against the real app, or the row says it was not measured.
- [ ] T020 [P] `docs/superpowers/TODO.md`: Usage done with what it draws and what it does not; 048 T113's "Usage" line answered. Warden requirements for Usage's claims.
- [ ] T021 The NUL-byte sweep with `bash`, then the gates from the full runs only.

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

21 tasks. `[REVIEW]`: 4 (T014 to T017). `[BLOCKED: owner]`: 5 (T003 to T007). Without review or
owner answer: T001, T002, T008 to T013.
