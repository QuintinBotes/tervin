# Tasks: Warden inside Tervin

**Input**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and must be watched failing first. A host test that needs the Warden CLI resolves
it by the script's rule (`--warden`, `$WARDEN_CLI`, `DEFAULT_WARDEN_CLI`) and returns early naming the
path it looked at when nothing is there.

**Gate**: T002 writes `review-gate.md` and runs the adversarial review (read-only Codex, `codex exec
--sandbox read-only`, allowed by the owner on 2026-11-14) before every `[REVIEW]` task: the optional
field on `run_trace`'s `Trace`, the commands `warden_coverage`, `warden_gate` and `warden_probe`, and
the queue's write into 013's `merge_gate_results`.

**Warden**: not on this machine at `2336885` (no `warden` on PATH, `$WARDEN_CLI` unset, no
`../warden` checkout, none in the plugin cache). Every task whose correctness rests on a Warden CLI
command, flag, output line or JSON field is `[BLOCKED: warden not available to check]` until T003
has read the CLI and recorded its version.

**IPC rule**: a reshaped or new command lands in the same commit as its first `invoke()` caller, as
`ipc.registered.test.ts` and `exports.reachable.test.ts` require, so a `[REVIEW]` host task whose
caller is a `[UI: after 048 phase N]` task commits with it.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [x] T001 Done 2026-12-18: `fixtures/warden/ctrf/passed.json`, `failed.json` (each parsed by Warden 0.4.2's `CTRFReportSchema`, `ctrfTestIdentity` giving the two keys) and `requirements.yaml`; `warden_coverage.rs` and `warden_gate.rs` compile with zero tests and a `cli()` helper. `run_trace_warden.rs` was already written with its tests (T018) and reads no CLI, so it got no helper. Fixtures, no behaviour: `crates/tervin-app/tests/fixtures/warden/` with two CTRF files (one `passed`, one `failed` with a two-line message) and a requirements file linking both keys in the `<filePath>::<name>` form `.warden/requirements.yaml` uses; empty `crates/tervin-app/tests/run_trace_warden.rs`, `warden_coverage.rs` and `warden_gate.rs`, each with a helper that resolves the CLI and returns early with the path looked at. Each compiles with zero tests.

## Phase 2: Foundational

- [x] T002 Written 2026-12-17 as one review of the built diff (owner, 2026-12-10); findings in review-gate.md. Write `specs/019-warden/review-gate.md` and run the adversarial review before every `[REVIEW]` task. The brief covers: (a) `Trace.warden_steps: Option<Vec<TraceStepRow>>` and how `run_trace` finds `run.json` (only `<Block.project>/artifacts/warden/run.json`, a regular file, not a link, under a size bound with its reason, joined only when the Block's command names `scripts/warden.mjs` and the file's `started` lies inside the Block's span); (b) `warden_coverage(project_root, keys)`, `warden_gate(reports_dir)` and `warden_probe(project_root)`: `node` through `tervin_core::binaries::locate`, the CLI by the script's rule, an argv and never a shell string, a timeout with its reason, `project_root` confined to a known project, no Warden store opened, no network; (c) the queue step writing `tool = "warden"` rows into 013's `merge_gate_results` and its Run with `task_id`, under 013's own review; (d) that no Tervin path starts the pipeline's `agent` step (Q2); (e) that Tervin never invokes `report aggregate`. Record findings and resolutions in the same file.
- [x] T003 Done 2026-12-17: Warden 0.4.2 at `0de8b07`, recorded in plan.md. Read the Warden CLI as it is: record `node <cli> --version`, the checkout's branch and commit, and from `packages/cli/src/program.ts` whether `coverage` and `gate` exist and with which flags, the exact `ingest` output lines (`ingested ... as EXEC-...`, `unlinked:`), the `GateReport` and `CoverageStatus` shapes and `evaluateGate`'s reasons. Write them into this plan's "Spec claims checked against the tree" with the date. Where a command does not exist, the tasks that need it stay blocked and say "warden lacks `<command>`".
- [x] T004 [P] Failing unit tests in a new `crates/tervin-app/src/warden.rs`: `a_key_with_a_path_or_suite_and_a_name_is_in_wardens_form`, `a_key_without_a_separator_is_refused_with_the_sentence_naming_the_form`, `the_cli_is_found_by_environment_then_sibling_checkout_in_the_scripts_order` (the host has no `--warden` flag to read), `an_absent_cli_answers_the_path_looked_at_and_the_build_sentence`. These read no Warden output.
- [x] T005 Implement the pure half of `crates/tervin-app/src/warden.rs`: the key-form check (no hashing, no derivation) and the CLI resolution. `mod warden` in `crates/tervin-app/src/lib.rs`; named in `docs/ARCHITECTURE.md` in the same commit (bound by `ui/src/lib/docs.cratemap.test.ts`). T004 passes.

**Checkpoint**: the CLI is found the way the script finds it; nothing calls Warden yet.

---

## Phase 3: User Story 1 - The traceability panel's test hop is Warden's (Priority: P1)

- [x] T006 [REVIEW] [US1] Failing tests in `crates/tervin-app/tests/warden_coverage.rs` (after T002, T003): ingest T001's fixtures into a temporary store with the real CLI, then `a_passing_key_reads_observed_passing_with_the_execution_id_ingest_printed`, `a_failing_key_reads_failed_with_the_first_line_of_its_error`, `a_key_no_execution_holds_reads_not_tested`, `a_key_in_no_requirement_reads_unlinked_and_names_the_requirements_file`, `a_criterion_with_no_test_name_is_never_sent_to_warden`, `with_no_cli_every_row_reads_warden_not_found_with_the_path`. **Built 2026-12-30.** The CLI commands are Warden pull request 64. The tests return early, naming the path, where it is absent.
- [x] T007 [REVIEW] [US1] Implement `warden_coverage` in `crates/tervin-app/src/warden.rs` over the CLI command T003 found, its JSON pinned by T006 and never reimplemented; `CoverageRow` in `ui/src/lib/api.ts`. Commits with T009. T006 passes. **Built 2026-12-30.** As `warden_coverage` for the overview and `spec_trace_warden` for one Spec. Both run the CLI only on a press, never when a surface opens: the CLI lies outside the project and runs as the person.
- [x] T008 [US1] [UI: after 048 phase 4] Failing tests in `ui/src/surfaces/specs/specs.traceability.dom.test.tsx`: `each_of_the_five_warden_words_is_drawn_with_its_tone_and_its_execution_id`, `a_criterion_with_no_test_reads_not_written_and_open`, `warden_not_found_is_drawn_once_and_the_hops_before_it_still_draw`, `met_at_is_a_sub_line_and_never_the_tag`, `with_no_criterion_naming_a_test_the_empty_sentence_names_the_key_form`. The R and C hops are 023 US1's, which has a spec only. **Built 2026-12-30.** In 023's Traceability panel.
- [x] T009 [US1] [UI: after 048 phase 4] Implement the test hop in 023's panel in the Specs view as 048 T061 redraws it; strings in `ui/src/lib/strings.ts`; `go` opens the pipeline Run whose `run.json` carries the execution id (T019), else no `go`. T008 passes. **Built 2026-12-30.** The answer is asked for with a press, **Ask Warden**, a departure from US1's "when Specs opens" for the reason at T007.
- [x] T010 [US1] Failing then passing test in a new `ui/src/lib/warden-boundary.test.ts`: `satisfied_is_drawn_nowhere_in_ui_src` (SC-003), a source scan over `ui/src`.

---

## Phase 4: User Story 2 - The gate is `evaluateGate`, never the snapshot (Priority: P1)

- [x] T011 [US2] Failing then passing test in `ui/src/lib/warden-boundary.test.ts`: `no_route_reads_the_dashboard_snapshot`, a scan of `crates/*/src` and `ui/src` for `data.json` and `snapshot.mjs` readers.
- [x] T012 [REVIEW] [US2] Failing tests in `crates/tervin-app/tests/warden_gate.rs` (after T002, T003), each against the real CLI and a CTRF directory: `one_failing_result_reads_block_with_wardens_reason`, `all_passing_reads_pass`, `zero_results_reads_warn_no_tests_ran_and_is_treated_as_a_stop`, `the_row_equals_evaluate_gate_over_the_same_three_fixtures` (SC-002), `with_no_cli_the_answer_names_the_path_and_is_never_a_pass`. **Built 2026-12-30.**
- [x] T013 [REVIEW] [US2] Implement `warden_gate` in `crates/tervin-app/src/warden.rs`, answering `GateReport.gate` verbatim; `api.ts` type. Commits with T015. T012 passes. **Built 2026-12-30.** A host function with no IPC command: the queue is its one caller, and a command no window calls would be reach for nothing.
- [x] T014 [REVIEW] [US2] The queue's Warden step, 013 T020's Warden third. Failing tests in `crates/tervin-app/tests/merge_queue.rs`: `a_queued_task_whose_vitest_fails_one_test_stops_at_block_and_nothing_merges`, `an_unlinked_line_stops_the_entry_and_the_gate_is_never_asked`, `with_no_cli_the_entry_stops_naming_the_path`, `the_row_records_tool_warden_the_execution_id_and_each_suites_observed_exit`. Then the step: `node scripts/warden.mjs --suite vitest,cargo,convert,ingest --artifacts-dir <data dir>/warden/<queue id>` in the rebased worktree, then T013's gate over its CTRF directory; a Run with `task_id`. **Built 2026-12-30.** In the queue's worktree of the merge result, for a Task alone and for a set. Its artifacts are in `<data dir>/warden/<task id>`, which the next entry of that Task replaces, and it ingests into a copy of the project's store there. Approving a Task with nothing ahead of it and an up-to-date branch merges at once and asks no queue check, Warden included, as before.
- [x] T015 [US2] [UI: after 048 phase 5] The gate row under a queue entry: `tag` `warden`, "{decision}: {reason}" verbatim, the sub naming what ran and what did not, the execution id as meta. Test in 013's Review tests: `the_warden_row_is_wardens_words_and_says_e2e_agent_and_snapshot_were_not_run`. **Built 2026-12-30.**

---

## Phase 5: User Story 3 - The pipeline is a Run (Priority: P2) MVP

- [x] T016 [US3] Failing tests in `ui/src/lib/warden-pipeline.test.ts`, with the existing `fakeWarden`: `a_run_writes_its_step_summary_beside_its_logs` (`--suite convert` with no suite output writes `run.json` with `schema: "tervin.warden-run/1"` and one step whose `exit` is null and whose `refused_because` is the script's "nothing to convert" sentence), `a_dry_run_writes_no_summary`, `the_summary_carries_the_endpoint_sentence_only_when_the_agent_step_was_planned`, `a_run_refused_before_its_first_step_writes_the_refusal_as_its_only_row`, `a_vitest_only_run_holds_one_step_and_no_skipped_ones`.
- [x] T017 [US3] Implement FR-001 in `scripts/warden.mjs` from the same step list `printPlan` prints, `execution_id: null` until T022; never on `--dry-run`. T016 passes.
- [x] T018 [REVIEW] [US3] Failing tests in `crates/tervin-app/tests/run_trace_warden.rs` (after T002), real block store and real files: `a_pipeline_blocks_trace_carries_the_steps_its_run_json_wrote`, `a_run_json_started_outside_the_blocks_span_is_not_joined`, `a_block_whose_command_is_not_the_pipeline_reads_no_file`, `a_run_json_that_is_a_link_or_over_the_bound_is_not_read`, `a_run_json_under_another_artifacts_dir_is_not_found_and_the_trace_says_so`.
- [x] T019 [REVIEW] [US3] Implement `Trace.warden_steps` (built as `Trace.warden: Option<PipelineTrace { looked_at, run }>`, so a pipeline Block's trace can say where it looked and carry the endpoint sentence) in `crates/tervin-app/src/work.rs` (`read_run_trace`) and `ui/src/lib/api.ts`. Commits with T021. T018 passes.
- [x] T020 [US3] [UI: after 048 phase 6] Failing tests in `ui/src/surfaces/runs/runs.dom.test.tsx`: `a_pipeline_runs_trace_draws_one_row_per_step_with_argv_exit_and_duration`, `a_step_never_spawned_is_refused_with_the_scripts_sentence`, `the_endpoint_sentence_is_the_first_rows_note_only_when_the_agent_was_planned`, `the_rows_are_labelled_as_written_by_the_script`, `without_run_json_the_trace_draws_the_absence_sentence_and_the_blocks_exit`.
- [x] T021 [US3] [UI: after 048 phase 6] Implement the rows in `ui/src/surfaces/runs/RunTrace.tsx` as 048 T080 redraws it inside History's Runs view; strings in `strings.ts`. T020 passes.
- [x] T022 [US3] `execution_id` parsed from `ingest`'s output: `the_summary_names_the_execution_id_ingest_printed` in `warden-pipeline.test.ts`, the fake printing the line exactly as T003 recorded it. **Built 2026-12-30.**

---

## Phase 6: User Story 4 - Coverage and flakes on Usage (Priority: P2)

- [x] T023 [US4] Failing tests in `ui/src/surfaces/usage/usage.warden.dom.test.tsx` over a recorded answer of T007's command with no keys: `each_requirement_is_a_row_with_wardens_coverage_word_verbatim`, `a_not_tested_requirement_names_its_unlinked_key`, `a_flaky_key_reads_quarantined_or_flaky_with_its_event_count`, `with_no_store_the_empty_sentence_names_the_path_and_the_command`. **Built 2026-12-30.**
- [x] T024 [US4] Implement the two sections from 011's `Section` and `Row`. T023 passes. **Built 2026-12-30.**

---

## Phase 7: User Story 5 and the Settings row (Priority: P3)

- [x] T025 [US5] Failing then passing test in `ui/src/lib/warden-boundary.test.ts`: `tervin_never_runs_report_aggregate`, a scan of `crates/*/src` and `ui/src`. The endpoint sentence itself is built (`names_the_endpoint_the_run_will_call_before_it_builds_anything`) and T016 carries it into `run.json`.
- [x] T026 [REVIEW] Failing tests in `crates/tervin-app/src/warden.rs`: `the_probe_runs_only_version_and_names_the_cli_path_and_the_store_path`, `with_no_cli_the_answer_is_not_found_with_the_build_sentence`, `the_probe_never_answers_connected`. Whether the CLI answers `--version` is T003's to find.
- [x] T027 [REVIEW] Implement `warden_probe` and register it in `crates/tervin-app/src/lib.rs`; `api.ts` caller. Commits with T028. T026 passes.
- [x] T028 [UI: after 048 phase 6] The Warden row in Settings, Advanced (048 T091): sub = CLI path and store path, pill = the version or `not found`. Test in `ui/src/surfaces/settings/settings.dom.test.tsx`: `the_warden_row_names_the_cli_and_store_and_never_says_connected`.

---

## Phase 8: Documents

- [x] T029 FR-006, corrected (plan, "Where the spec is wrong" 3): rewrite `warden.config.ts`'s browser comment to say what `docs/TESTING.md` records (8 of 8 journey steps walked on `455a347` through the XPath route, against the tab row) and keep `.warden/cuj/surfaces.yaml`'s statement that the rail journey has not been run; the 2026-09-06 measurement stays as history. Test in `ui/src/lib/warden-pipeline.test.ts`: `the_config_does_not_say_click_and_fill_fail_without_the_walk_testing_md_records`. Lands after or with 048 T035 and T111, which rewrite the same yaml.

---

## Phase 9: Blocked on the tool and owner questions

- [x] T030 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Coverage and flake sections on Usage, composed with no design slot, or left to Warden's dashboard? Default: composed, listed in 048's `seen.md` as a gap (T023, T024).
- [x] T031 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] May anything but a person at a pane run the pipeline's `agent` step, which sends page text and screenshots to a model provider? Default: no; Tervin adds no launcher, and a future routine running the pipeline drops `agent` from `--suite`. The spec's default was yes with the endpoint in the note.
- [ ] T032 [BLOCKED: owner] (A checkout is now at `../warden`, release-0.4.2 `0de8b07`, 2026-12-17; the two branches are still not pushed and not on it.) Push Warden's `tervin-reality` and `webdriver-engine` branches (SC-001), and place a checkout on this machine. Default: `../warden`, where `DEFAULT_WARDEN_CLI` looks. Unblocks T003.
- [x] T033 FR-007: a full `node scripts/warden.mjs` run timed per step from `run.json`, a row in `docs/PERFORMANCE.md`, and the script's "twenty minutes" comment replaced by the measured figure. **Done 2026-12-30** for `vitest`, `cargo`, `convert`, `ingest` and `snapshot`: 44 min 43 s. `e2e` needs the window and `agent` cannot run on this CLI, so neither was timed.

---

## Phase 10: Gates

- [ ] T034 `cargo fmt`, `cargo clippy --workspace --all-targets`, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files.
- [ ] T035 `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record totals, how many Warden tests returned early for an absent CLI, and the consistency tests bound (`docs.cratemap.test.ts` for T005, `ipc.registered.test.ts` for T007, T013, T019, T027) (SC-005).
- [ ] T036 Real window, after 048 phase 6: run `node scripts/warden.mjs --suite vitest` in a pane and open its Run in History; see the step row and the label. With a Warden CLI present, a criterion's tag on the Specs view. Write what was and was not seen.

---

## Dependencies and execution order

- T001 first. T004 before T005. T002 before every `[REVIEW]` task. T003 (needs T032) before every task blocked on Warden.
- US1: T006, T007 after T003 and T005; T008, T009 after 048 phase 4 and spec 023 US1. T010 any time.
- US2: T011 any time; T012, T013 after T003; T014 after 013 T003 and T019 and after T013; T015 after 048 phase 5 and 013.
- US3: T016 then T017 need nothing else; T018, T019 after T002 and T017; T020, T021 after 048 phase 6; T022 after T003.
- US4: after spec 011 and T007.
- Settings: T026, T027 after T002 and T003; T028 after 048 phase 6.
- T029 after or with 048 T035 and T111.

## Parallel opportunities

- T004 beside T002. T010, T011, T025 (one new test file, written in sequence) beside the review.
- T016, T017 (script) beside T004, T005 (host).

## Implementation strategy

1. MVP: T001, T004, T005, T016, T017. The pipeline leaves a summary a trace can read, and the CLI is found.
2. Review (T002), then the trace's step rows (T018, T019; the rows with 048 phase 6).
3. The boundary scans (T010, T011, T025) and the corrected comment (T029).
4. When a Warden checkout exists (T032, T003): coverage, the gate, the probe, then the queue with 013 and Usage with 011.
5. Gates.
