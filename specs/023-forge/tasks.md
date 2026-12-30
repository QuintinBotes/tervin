# Tasks: What Tervin takes from SCF

**Input**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and must be watched failing first.

**Gate**: T002 writes `review-gate.md` and runs the adversarial review (read-only Codex, `codex exec
--sandbox read-only`, allowed by the owner on 2026-11-14) before every `[REVIEW]` task: the board
schema step for `task_criteria.spec_criterion`, the IPC reshapes (`SpecDetail`, `CriterionDraft`,
`ProposedTask`, the `traceability` finding kind) and the new command `run_trace_statement`.

**IPC rule**: a reshaped or new command lands in the same commit as its first `invoke()` caller and
the first reference to each new `api.ts` export, as `ipc.registered.test.ts` and
`exports.reachable.test.ts` require, so a `[REVIEW]` host task whose caller is a
`[UI: after 048 phase N]` task commits with it.

**SCF**: nothing here runs SCF, spawns `forge-cli` or `scf-cli`, or reads a token (FR-011). SCF was read
at `origin/main` `363b6b8` for the designs ported; no task is blocked on the tool.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [x] T001 Fixtures, no behaviour: a new `crates/tervin-app/tests/traceability.rs` that creates a temporary repository holding `.tervin/specs/t.md` (`R1`, `R2`, `C1: ... (for: R1) (test: ui/src/x.test.ts::name)`) and a real board file with one Task under that Spec; a sealed fixture Run row in a real ledger store for US4. Compiles with zero tests.
  - Done 2026-12-17: `crates/tervin-app/tests/traceability.rs`'s `Fixture` (a temporary project named `tervin` holding `.tervin/specs/t.md`, a real board file, a Task under the Spec) and `sealed` (one sealed Run in a real ledger store). It holds the tests below, so it was never a file with zero tests.

## Phase 2: Foundational

- [x] T002 Write `specs/023-forge/review-gate.md` and run the adversarial review before every `[REVIEW]` task. The brief covers: (a) `task_criteria.spec_criterion TEXT NULL` as the next free board schema step, every existing criterion upgraded unlinked, and how it orders against specs 002, 012 and 030's steps; (b) `CriterionDraft.spec_criterion` and `task_criteria_set` refusing an id the Task's Spec does not write, or any id on a Task with no Spec, writing nothing on refusal; (c) `ProposedTask.criteria: CriterionDraft[]` written by `plan_gate_approve` in the transaction that files the card, beside spec 012 T006's `roleId`, a bad id refusing the whole filing, and a replay keeping the first filing's criteria; (d) `SpecDetail.requirement_rows` and `.trace`, and the `traceability` finding kind that never blocks approval; (e) `run_trace_statement`: reads `read_run_trace` only, never writes the ledger or a file, leaves the process only through `lib/clipboard.ts`, carries `task_id` and `spec_hash` to the person's own clipboard while `disclosure::run_row` stays unchanged, and contains no `signatures` key; (f) confirmation that no change opens a connection, spawns a process or reads an environment variable. Record findings and resolutions in the same file.
  - Done 2026-12-17 as one review of the built diff (owner, 2026-12-10), `review-gate.md`: NO-GO with six P2s, all introduced and all fixed with tests; P3s fixed or read as recorded there.
- [x] T003 Move `spec_file::Criterion` to `tervin_core::work::SpecCriterion { id: Option<String>, text, met, test_name: Option<String>, req_refs: Vec<String> }` and add `tervin_core::work::Requirement { id: Option<String>, text }` in `crates/tervin-core/src/work.rs`; `crates/block-engine/src/spec_file.rs` fills them with `id: None` and empty `req_refs`. No behaviour change: every existing test in `spec_file.rs` passes unchanged, and `SpecCriterion` in `ui/src/lib/api.ts` gains the two fields as optional. The `tervin-core/src/work.rs` paragraph of `docs/ARCHITECTURE.md` names both types in the same commit.
  - Done 2026-12-17: `tervin_core::work::{SpecCriterion, Requirement}`; `block_engine::SpecCriterion` and `tervin-app`'s `SpecCriterion` are that type; ARCHITECTURE.md names both. Every earlier `spec_file.rs` test passes unchanged.

**Checkpoint**: one criterion type and one requirement type; nothing reads the new fields.

---

## Phase 3: User Story 2 - A spec file names its requirements and what proves them (Priority: P1)

US2 comes before US1 because the rows are built from what this grammar reads.

- [x] T004 [P] [US2] Failing unit tests in `crates/block-engine/src/spec_file.rs`: `an_r_prefixed_requirement_line_has_its_id`, `an_unprefixed_requirement_line_has_no_id_and_the_prose_join_is_unchanged`, `a_c_prefixed_criterion_carries_its_id_and_req_refs`, `for_is_read_case_insensitive_with_or_without_backticks_and_stripped_from_the_text` (`- [x] C1: text (for: r1)` gives `req_refs ["R1"]` and `met` true), `for_and_test_parentheticals_are_read_in_either_order`, `an_unmarked_file_parses_exactly_as_before`.
  - Done 2026-12-17: the six tests, watched failing (five; `an_unmarked_file_parses_exactly_as_before` is the guard and passed before and after).
- [x] T005 [US2] Implement the `R<n>:` and `C<n>:` prefixes and the `(for: ...)` parenthetical in `crates/block-engine/src/spec_file.rs`, read beside the existing `(test: ...)` splitter. The module stays inside `no_route_here_writes_or_runs_anything` (`crates/block-engine/src/workspace_dir.rs`). T004 passes.
  - Done 2026-12-17: `extract_parentheticals`, `split_id` and `requirement_rows` in `spec_file.rs`; `ParsedSpec.requirement_rows`. `no_route_here_writes_or_runs_anything` passes.
- [x] T006 [REVIEW] [US2] Failing tests in `crates/tervin-app/tests/traceability.rs` (after T002): `an_orphan_requirement_is_one_traceability_finding_and_approval_is_not_refused` (SC-002), `a_criterion_naming_an_unwritten_requirement_is_a_finding_naming_it`, `a_criterion_without_an_id_is_a_finding_saying_no_task_can_name_it`, `two_criteria_with_one_id_are_a_finding_and_the_second_is_ignored`, `a_file_with_no_r_line_raises_no_traceability_finding`, `the_fixture_round_trips_through_spec_save_unchanged`.
  - Done 2026-12-17: the six tests in `tests/traceability.rs`, watched failing. The id-less criterion's finding quotes its text (“…” has no id, so no Task can name it), since it has no C-number to name.
- [x] T007 [REVIEW] [US2] Implement the `traceability` kind on `Finding` (`crates/tervin-app/src/work.rs`), `blocks_approval: false`, with the four sentences from the spec, raised from the same read as the panel (FR-005); `SpecDetail.requirement_rows: Requirement[]` in `work.rs` and `ui/src/lib/api.ts`, with `requirements` kept a string. Update the `Finding` kinds doc comment. T006 passes.
  - Done 2026-12-17: `traceability_findings` in `work.rs`, kind `traceability`, never blocking, built in `trace_rows` from the same inputs as the rows; `SpecDetail.requirement_rows`; `Finding` kinds doc and `api.ts`. Only a file writing an `R1:` is held to the convention.

---

## Phase 4: User Story 1 - The Traceability panel draws each hop only where a link exists (Priority: P1) MVP

- [x] T008 [P] [US1] Failing table tests in a new `crates/tervin-work/src/traceability.rs` (SC-001, ten rows): `a_requirement_with_no_criterion_reads_no_criterion_no_task_not_written_and_open`, `a_criterion_no_task_names_reads_no_task`, `an_unmet_task_criterion_with_no_store_is_open_with_the_no_store_sub`, `a_met_task_criterion_is_met_and_its_sub_names_task_criteria_set_and_the_date`, `two_tasks_naming_one_criterion_list_both_keys_and_are_met_only_when_both_are`, `a_test_answer_is_the_tag_and_its_sub_names_the_execution_and_date`, `observed_passing_is_never_the_tag_without_an_execution_id`, `a_task_criterion_naming_a_criterion_the_file_no_longer_writes_is_on_no_row`, `a_requirement_without_an_id_has_no_row`, `equal_inputs_give_equal_rows`.
  - Done 2026-12-17: the ten tests in `traceability.rs`, watched failing against a stub returning no rows.
- [x] T009 [US1] Implement `crates/tervin-work/src/traceability.rs`: `rows(&[Requirement], &[SpecCriterion], &[(String, Criterion)], &[TestAnswer]) -> Vec<TraceRow>`, `TraceRow { requirement_id, text, criterion_ids, task_keys, test_keys, tag, sub }`, `TestAnswer { key, word, execution_id, at }`, pure with no I/O. `pub mod traceability` in `crates/tervin-work/src/lib.rs`; named in `docs/ARCHITECTURE.md`'s list of the crate's modules in the same commit (`ui/src/lib/docs.cratemap.test.ts`). T008 passes.
  - Done 2026-12-17: `rows` implemented (by Codex gpt-6.3-astra from a written brief, read and checked here); `pub mod traceability`; ARCHITECTURE.md names it (`docs.cratemap.test.ts` passes). The test hop's sub also says "C1 names no test" when no linked criterion names one.
- [x] T010 [REVIEW] [US1] Failing tests in `crates/tervin-app/tests/traceability.rs` (after T002): `the_fixture_reads_two_rows_r1_open_with_the_no_store_sub_and_r2_with_every_position_empty` (the spec's Independent Test), `setting_met_at_through_task_criteria_set_turns_row_one_met`, `a_test_completed_event_never_sets_a_tag`.
  - Done 2026-12-17: the three tests, watched failing. `a_test_completed_event_never_sets_a_tag` is a source check that `trace_rows` reads no event.
- [x] T011 [REVIEW] [US1] Implement `SpecDetail.trace: TraceRow[]` in `crates/tervin-app/src/work.rs` and `ui/src/lib/api.ts`: the Spec's Requirements and criteria from `spec_file.rs`, its Tasks' criteria paired with each Task's `key` from `crates/tervin-work/src/store.rs`, and no `TestAnswer` until T013. Commits with T016. T010 passes.
  - Done 2026-12-17: `SpecDetail.trace` from `trace_rows` (the Spec's unarchived Tasks' linked criteria, paired with each key), no `TestAnswer`; committed with T016.
- [x] T012 [US1] FR-010: mark `docs/superpowers/specs/2026-09-01-tervin-v3-source-spec.md:178-188` retired, naming this spec for what is ported and spec 042 for SCF's real routes. Commits with T011.
  - Done 2026-12-17: section 9 of the v3 source spec carries a retired note naming 023 and 042.
- [x] T013 [US1] Warden answers: `TestAnswer` from 019's reader, keyed `<filePath>::<name>` or `<suite>::<name>` as `.warden/requirements.yaml` spells it (FR-008); the no-store sub "no Warden store; `node scripts/warden.mjs` builds one". Tests in `crates/tervin-app/tests/traceability.rs`: `a_store_whose_latest_execution_passed_turns_the_row_observed_passing_with_its_exec_id`, `a_failed_execution_turns_the_row_failed_naming_the_test`. Spec 019 has a spec only and no reader. **Built 2026-12-30.** Asked for with a press (019 T007).
- [x] T014 [US1] [BLOCKED: spec 001 T004] A spec-kit Spec's `FR-###` and `SC-###` lines fill the same `Requirement` and `SpecCriterion`, with `req_refs` only where an `SC-###` line names an `FR-###`. 001 T004 builds the reader and does not name `req_refs`; until it does, every FR draws `no criterion`, which is true of it.
  - Done 2026-12-17 (001 T004 and its `speckit::read` exist now): FR lines fill `requirement_rows`, SC lines `SpecCriterion` with `req_refs` read from the `FR-###` their text names, and `trace` is built by the same `rows`; the feature panel draws it when it has rows. `fr_and_sc_lines_fill_requirements_and_criteria_and_draw_every_fr_without_a_link_as_open` watched failing; the DOM test `draws_its_fr_lines_in_the_traceability_panel_and_no_panel_without_one` was written with the panel and not seen failing.
- [x] T015 [US1] [UI: after 048 phase 4] Failing tests in `ui/src/surfaces/specs/specs.files.dom.test.tsx`: `the_traceability_panel_draws_one_mono_row_per_requirement_in_file_order_with_its_tag_and_sub`, `a_file_with_no_ids_draws_the_one_sentence_saying_how_to_start`, `with_ids_and_no_task_every_task_position_reads_no_task`, `observed_passing_is_drawn_only_with_an_execution_id_in_the_sub` (SC-003, with and without a fixture answer), `no_tag_reads_satisfied`.
  - Done 2026-12-17: the five tests in `specs.files.dom.test.tsx`, watched failing.
- [x] T016 [US1] [UI: after 048 phase 4] Implement the panel in `ui/src/surfaces/specs/SpecFiles.tsx` and `useSpecs.ts` as 048 T061 redraws them: title "Traceability", rows `R1 text  ->  C1  ->  Task TERV-1  ->  key`, `Open` and `Met` in the design's two state colours through tokens, never a hex in the component. T015 passes.
  - Done 2026-12-17: the panel in `SpecFiles.tsx`, strings and `traceLine` in `useSpecs.ts`. `Met` is `text-success`; `Open` is muted ink with its word, because the theme has no amber token and `--attention` is reserved for waiting on you. A Warden word whose sub names no execution is drawn `Open`.

---

## Phase 5: User Story 3 - A Task criterion names the Spec criterion it proves (Priority: P2)

- [x] T017 [REVIEW] [US3] Failing tests in `crates/tervin-work/src/store.rs` (after T002): `a_board_file_before_the_spec_criterion_step_upgrades_with_every_criterion_unlinked`, `a_criterion_saved_with_a_spec_criterion_reads_back_with_it`.
  - Done 2026-12-17: both tests in `store.rs`, watched failing (no column; read back `None`).
- [x] T018 [REVIEW] [US3] Implement `task_criteria.spec_criterion` as the next free board schema step in `crates/tervin-work/src/store.rs`, `Criterion.spec_criterion: Option<String>` in `crates/tervin-work/src/model.rs`; update the board schema paragraph in `docs/ARCHITECTURE.md` in the same commit. T017 passes.
  - Done 2026-12-17: step 13, `spec_criterion_step`, one function; `SCHEMA_VERSION` 13; `v13.sqlite3` fixture and its `schema_fixtures.rs` assertion; ARCHITECTURE.md's stability row and the board paragraph. Reviewed in the one review of the built diff (T002).
- [x] T019 [REVIEW] [US3] Failing tests (after T002) in `crates/tervin-app/tests/traceability.rs`: `naming_c1_on_a_task_under_a_spec_writing_c1_links_and_the_row_names_the_task`, `naming_c9_is_refused_with_this_spec_writes_no_c9_and_writes_nothing`, `a_spec_criterion_on_a_task_with_no_spec_is_refused`, `a_task_naming_a_removed_c2_is_on_no_row_and_validation_names_the_task_key`; in `crates/tervin-app/tests/board_tasks_and_the_plan_gate.rs`: `a_proposed_rows_criteria_are_filed_with_the_card_and_keep_their_spec_criterion`, `a_draft_naming_c9_refuses_the_whole_filing_and_files_no_card`, `a_replayed_filing_keeps_the_first_filings_criteria`.
  - Done 2026-12-17: the four tests in `tests/traceability.rs` and the three in `board_tasks_and_the_plan_gate.rs`, watched failing (the plan-gate three against a build that filed no criteria).
- [x] T020 [REVIEW] [US3] Implement `CriterionDraft.spec_criterion` and its validation in `task_criteria_set`, and `ProposedTask.criteria: Vec<CriterionDraft>` written by `approve_plan_gate` in the transaction that files the card (`crates/tervin-app/src/work.rs`), with `specCriterion` and `criteria` in `ui/src/lib/api.ts`. The existing `taskCriteriaSet` and `planGateApprove` callers carry the fields, so no new caller is needed. Coordinate with spec 012 T006, which adds `roleId` to the same struct: whichever lands second extends the first's review. T019 passes.
  - Done 2026-12-17: `CriterionDraft.spec_criterion`, `ProposedTask.criteria`, `checked_spec_criteria` (reads the Spec's file; refuses "This Spec writes no C9" and a link on a Task with no Spec) used by `task_criteria_set`, `task_create`'s criteria and `approve_plan_gate`, which files them in the card's transaction; `specCriterion` and `criteria` in `api.ts`.
- [x] T021 [US3] Built 2026-12-22: `SpeckitLine.criteria`, on new Tasks only, and only an id the feature's `spec.md` writes; `an_import_links_each_new_task_to_the_criteria_its_line_names_and_they_can_be_ticked` (`crates/tervin-app/tests/speckit.rs`). 001's `tasks.md` import writes the `SC-###` a task line names into `spec_criterion`.

---

## Phase 6: User Story 4 - A Run's trace copies as an unsigned in-toto statement (Priority: P3)

- [x] T022 [REVIEW] [US4] Failing unit tests beside `render_run_trace_markdown` in `crates/tervin-app/src/work.rs` (after T002): `the_statement_parses_and_its_first_subject_digest_is_the_rows_hash`, `a_row_with_a_spec_hash_has_a_second_subject`, `a_row_without_one_has_one_subject_and_a_null_spec_hash`, `the_statement_has_no_signatures_key_and_no_word_signed` (SC-004), `the_predicate_type_is_urn_tervin_run_trace_1`, `a_markdown_copy_and_a_statement_copy_of_one_run_name_the_same_gate_outcome_and_event_count`.
  - Done 2026-12-17: the six tests, in `tests/traceability.rs` over a real ledger store rather than beside the renderer, watched failing against a stub.
- [x] T023 [REVIEW] [US4] Implement `render_run_trace_statement(&Trace) -> Result<String>` and `run_trace_statement(id)` in `crates/tervin-app/src/work.rs` over `read_run_trace`: `_type "https://in-toto.io/Statement/v1"`, `subject` from `SealedRun.hash` and `spec_hash`, `predicateType "urn:tervin:run-trace:1"`, `predicate` the `Trace`; no DSSE envelope. Register in `crates/tervin-app/src/lib.rs` beside `run_trace_markdown`; `runTraceStatement` in `ui/src/lib/api.ts`. Commits with T025 (IPC rule). T022 passes.
  - Done 2026-12-17: `render_run_trace_statement` and `run_trace_statement`, registered beside `run_trace_markdown`; `runTraceStatement` in `api.ts`; committed with T025.
- [x] T024 [US4] [UI: after 048 phase 6] Failing tests in `ui/src/surfaces/runs/runs.dom.test.tsx`: `copy_as_in_toto_statement_copies_and_says_unsigned_and_not_a_signature` (the sentence contains D:1390's "This is not a signature"), `a_refused_clipboard_says_the_clipboard_refused_the_statement_and_draws_no_copied`.
  - Done 2026-12-17: both tests in `runs.dom.test.tsx`, watched failing.
- [x] T025 [US4] [UI: after 048 phase 6] Implement the action beside "Copy as Markdown" in `ui/src/surfaces/runs/RunTrace.tsx` and `useRuns.ts`, as 048 T080 redraws the Runs view in History, through `ui/src/lib/clipboard.ts`. T024 passes.
  - Done 2026-12-17: "Copy as in-toto statement" beside "Copy as Markdown" in `design/tervin/Runs.tsx` (where 048 drew the Runs view), one `copyAs` route in `useRuns.ts` through `lib/clipboard.ts`.

---

## Phase 7: Cross-cutting

- [x] T026 [P] SC-003 and FR-009 as source scans in `crates/tervin-app/tests/traceability.rs`: `no_string_satisfied_exists_in_tervin_work_or_the_specs_view` (over `crates/tervin-work/src/` and `ui/src/surfaces/specs/`), `no_text_this_spec_writes_beside_the_statement_says_signed` (over the statement renderer and `ui/src/surfaces/runs/`).
  - Done 2026-12-17: both scans in `tests/traceability.rs`.
- [x] T027 [P] `docs/ARCHITECTURE.md` names `traceability.rs`, the two shared types and the schema step, in the commits of T003, T009 and T018.
  - Done 2026-12-17: in the commits of T003, T009 and T018.
- [ ] T028 **Still open; the block on spec 012 is stale (checked 2026-12-22).** 012 is built and has no such option. The nearest thing is 026's partner review, which a person starts from Review and whose sheet names the partner the code goes to (`crates/tervin-app/src/partner.rs`). What is missing is the option on a launch: `LaunchDraft` (`crates/tervin-app/src/work.rs`) has no field for a second reviewer, and nothing starts a partner run when a Thread ends. [BLOCKED: spec 012] FR-002: SCF's red-team step, a reviewer on a different provider, is a launch option off by default whose consent sheet names the destination. Spec 012 owns it and has no task for it; nothing here builds it.
- [x] T029 [P] FR-011 guard in `crates/tervin-app/tests/traceability.rs`: `nothing_this_spec_adds_names_forge_cli_scf_cli_or_a_token_variable` scans `spec_file.rs`, `traceability.rs` and the statement functions for `forge-cli`, `scf-cli`, `FORGE_`, `SCF_` and `Command::new`. `crates/tervin-app/tests/nothing_leaves_this_machine.rs` gains no row.
  - Done 2026-12-17: `nothing_this_spec_adds_names_forge_cli_scf_cli_or_a_token_variable`; `nothing_leaves_this_machine.rs` is unchanged.

---

## Phase 8: Owner questions

- [ ] T030 [BLOCKED: owner] Decision 2: may SCF's code be relicensed from Apache-2.0 into this MIT tree? Default: the question stays unanswered and nothing is copied (FR-001); every port here is a reimplementation, so no task waits on it.
- [x] T031 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Decision 3, FR-007: is a person's recorded tick the tag `Met`, or only a sub under 019's five words? Default: `Met` with the sub "met {date}, recorded through `task_criteria_set`", and 019 FR-004 names `Met` beside its five words.
- [x] T032 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Decision 1: MCP gateway rules, replay cassettes and `unpriced` cost have no owner spec. Default: left recorded in this spec's table; no task here.
- [x] T033 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Decision 4: port SCF's designs, or consume them from SCF when connected? Default: (a), keep the ports; this spec is the absent half and 042 the connected half.
- [x] T034 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Decision 5: specs 012 to 014 when SCF is connected? Default: (a), SCF is a read-only view beside Tervin's board, since no write seam is merged on SCF's `main` at `363b6b8`.
- [x] T035 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Decision 8: answering SCF's approvals and running as its runner (seams 4 and 5)? Default: no Tervin spec builds against either until it is merged on SCF's `main`; an answer posted to SCF is then a network write with its own consent and egress row. **Superseded 2026-12-24 by the owner**: Tervin may send approvals, Task text and a run's events, changes and results to the SCF server in Settings. Answering is built by 042 US4 (`specs/scf-act-042/plan.md`); the runner is `specs/scf-runner-328/plan.md`.
- [x] T036 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] The statement action has no design slot (ruling 4). Default: composed from the component sheet beside "Copy as Markdown", listed in 048's `seen.md`.

---

## Phase 9: Gates

- [ ] T037 `cargo fmt`, `cargo clippy --workspace --all-targets`, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files.
- [ ] T038 `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record totals and the consistency tests bound (`docs.cratemap.test.ts` for T009, `ipc.registered.test.ts` and `exports.reachable.test.ts` for T007, T011, T020, T023).
- [ ] T039 [PARTLY SEEN: the e2e build in its own window, scratch profile, WebDriver input rather than a person's, on an unlocked screen, 2026-12-26. Seen: two rows, R1 and R2, and one traceability finding, "R2 has no criterion naming it", beside a note that the frontmatter has no id; R1 reading "Met" once a Task criterion was linked and ticked; a Run copied as an unsigned in-toto statement, which `JSON.parse` reads and whose subject digest is the Run's hash. NOT SEEN: linking and ticking by hand, which were sent as commands, because no control in the window calls `task_criteria_set`; the real clipboard, as the copy was caught in the page. LEFT: those two.] Real window, after 048 phases 4 and 6: open a Spec with `R1`, `R2` and `C1 (for: R1)`, see two rows and one finding; link a Task criterion and tick it, see `Met`; copy a Run as a statement and paste it into a JSON parser. Write what was and was not seen.

---

## Dependencies and execution order

- T001 first. T003 before T004. T002 before every `[REVIEW]` task.
- US2: T004, T005 after T003; T006, T007 after T005 and T002.
- US1: T008, T009 after T003; T010, T011, T012 after T007 and T009; T013 after spec 019 has a reader; T014 after spec 001 T004; T015, T016 after T011 and 048 phase 4.
- US3: T017, T018 after T002; T019, T020 after T018 and T011; coordinate T020 with spec 012 T006; T021 after spec 001 T009.
- US4: T022, T023 after T002; T024, T025 after T023 and 048 phase 6.
- T026, T029 after the code they scan exists; T027 rides with T003, T009, T018.

## Parallel opportunities

- T004 (block-engine) beside T008 (tervin-work), both after T003.
- T017 (board schema) beside T022 (statement renderer), both after T002.
- T026 and T029 beside any story once their files exist.

## Implementation strategy

1. MVP: T001, T003 to T005, T008, T009. The grammar reads ids and the pure rows exist.
2. Review (T002), then findings and the trace on `SpecDetail` (T006, T007, T010 to T012).
3. The criteria link (T017 to T020), the change that touches the board schema.
4. The statement (T022, T023), landing with its Runs action after 048 phase 6.
5. The panel after 048 phase 4; the Warden tag when 019 has a reader.
6. Gates.
