---

description: "Task list for 032-decisions: open questions and the decision record"
---

# Tasks: Open questions and the decision record

**Input**: Design documents from `specs/032-decisions/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md),
[data-model.md](data-model.md), [contracts/](contracts/), [quickstart.md](quickstart.md)

**Tests**: required by the constitution (Principle II). Every test task precedes the
implementation it proves and must fail before that implementation lands. Test names are claims.

**Organization**: grouped by user story. Only US1 is buildable on today's tree; US2 to US5 each
start only after the spec named in their phase header lands (plan.md, Dependencies).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: different files from every other open task in the same phase, no dependency on one.
- Paths are repository-relative.

---

## Phase 1: Setup

- [ ] T001 Record the baseline on a fresh worktree of the integration branch: run `pnpm exec vitest run --maxWorkers=4`, `cargo test --workspace --no-fail-fast`, `pnpm lint`, `pnpm typecheck` and note any failure that exists before this feature, so later runs are compared against it (no file changes; keep the notes outside tracked files). **DEFERRED: the coordinating session runs the four gates one at a time on the merged tree.**

---

## Phase 2: Foundational (blocks every story)

**Purpose**: the record, its migration and its store API. Schema change: Constitution IV.

- [x] T002 Write a plan and request an adversarial Codex review (`/codex:adversarial-review`) before any code, covering: schema step 6 as `Upgrade::Shaped` in `crates/tervin-work/src/store.rs` (the `decisions` table, the three `spec_questions` columns, the backfill and its scope, plan open question 5), `Store::record_decision` invalidating the approval in the same transaction, and US1's IPC change (`question_resolve` replacing `spec_resolve_question`, the new `TaskCard` and `SpecQuestionView` fields). Put the plan where this repository keeps them, `docs/superpowers/plans/` (dated file), and record the review's findings and their dispositions in it. Do not proceed past a finding that is unresolved. **Done 2026-11-19 by grouping by surface**: Part S (board schema, store) and Part I (US1's IPC), plan.md "Protected surfaces"; briefs `docs/superpowers/plans/2026-11-19-032-review-brief-{board-schema,ipc}{,-round2,-round3}.txt`; verdicts `reviews/board-schema-round{1,2,3}.md` and `reviews/ipc-round{1,2,3}.md`, all NO-GO, with each round's dispositions in plan.md. At the cap the feature is taken out of this pass (plan.md "Round 3 outcome"), so T003 to T018 do not proceed. Pre-existing defects filed: #247, #249, #250, #251.
- [x] T003 Write the failing store tests in the `#[cfg(test)]` module of `crates/tervin-work/src/store.rs`, modelled on `a_board_written_at_schema_four_keeps_its_roles_and_gets_the_project_scoped_key` (`store.rs:6099`): `a_board_written_at_schema_five_keeps_every_board_answer_as_one_decision` (a real schema-5 file with one `.tervin/specs` question answered through the board opens at the new version with one `decisions` row: `source` `tervin-spec`, `question_ref` the row id, `actor_kind` `person`, `actor_name` empty, `created_at` the old `resolved_at`, `question_sha256` equal to `block_engine::run::spec_hash` of the text, and the `resolution` column untouched); `a_question_answered_by_its_file_line_is_not_recorded_as_a_persons_decision` (a row with `resolved_at = created_at` gets no decision; plan Findings 1); `a_step_six_that_fails_partway_leaves_the_file_at_five` (reuse the pattern of `a_failed_migration_leaves_no_tables_behind_to_be_stamped_current_later`, `store.rs:6439`); `a_second_decision_on_one_question_is_refused_and_takes_no_approval_off` (`WorkError::AlreadyDecided`, the Spec's `status` and `spec_hash` unchanged, one row); `a_decision_outlives_its_task_and_its_spec` (`ON DELETE SET NULL` on both); extend `a_fresh_database_is_stamped_and_reopening_it_changes_nothing` (`store.rs:4083`) to assert the stamp is the new version. If `block_engine` is not a dependency of `tervin-work`, compute the expected digest with `sha2` the way `crates/tervin-work/Cargo.toml:16-20` already justifies, and assert it equals a fixed hex literal taken from `spec_hash`. **Built 2026-12-18 at board step 15** (the integrator's number; no backfill, the old column stays drawn, plan.md Part S 2): the decision tests in `crates/tervin-work/src/store.rs` (`a_decision_is_a_persons_answer_and_takes_its_specs_approval_off_in_the_same_write`, `a_second_decision_on_one_question_is_refused_and_takes_no_approval_off`, `a_minted_id_that_collides_is_not_reported_as_already_decided`, `a_decision_for_another_specs_question_writes_nothing_and_takes_no_approval_off`, `a_decision_on_a_spec_that_is_gone_writes_nothing`, `a_decision_outlives_its_task_and_its_spec`, `a_source_word_this_build_does_not_know_is_reported_and_never_read_as_another`, `a_board_at_the_schema_before_the_decision_step_opens_and_gains_the_record`), and the v15 fixture in `tests/schema_fixtures.rs`.
- [x] T004 Add `DecisionSource` (seven arms, kebab-case wire words per data-model.md) and `Decision` to `crates/tervin-work/src/model.rs`; add `source`, `detail` and `task_id` to `SpecQuestion` (`model.rs:105-114`); re-export both from `crates/tervin-work/src/lib.rs:47-50`. Comments say why (ruling AF, ruling 14), never what. **Built 2026-12-18**: four arms, not seven: Utopia and Stint are not wanted (024, 025 closed by the owner) and Clarify waits on 018 FR-004; `spec_questions` gains no columns (nothing here writes them, plan.md Part S 4).
- [x] T005 Implement in `crates/tervin-work/src/store.rs`: `SCHEMA_VERSION` to the next free number (6 at `4a5c3a9`; if another step has landed, the next one, never a shared step); a new `UPGRADES` entry `Upgrade::Shaped(add_decisions)` that first repeats `CREATE TABLE IF NOT EXISTS spec_questions` at its schema-5 shape, creates `decisions` and its indexes, adds the three columns with `add_column_if_missing` (`store.rs:301`), and backfills per data-model.md; the same `decisions` table and the three columns in the batch (`store.rs:744-752` area) so a fresh file is created holding them; `WorkError::AlreadyDecided { at }`; `record_decision(&Decision, invalidate: Option<&SpecId>, at)` as a plain `INSERT` plus the `invalidate_approval` update in one transaction, mapping `is_a_duplicate` (`store.rs:2935`) to `AlreadyDecided`; `decision(project_root, source, question_ref)`, `decisions_for_spec`, `decisions_for_task`, `question(id)`; `save_question` and `question_from_row` carry the new columns. Make T003 pass. **Built 2026-12-18**: step 15 `decisions_step`, run by the batch too; `record_decision` (insert and approval off in one transaction, `AlreadyDecided` from the unique key), `decision`, `decisions_for_spec`, `decisions_for_task`, `decisions_from`, `mark_decisions_written`, `question`.

**Checkpoint**: `cargo test -p tervin-work` green; no IPC or UI change yet.

---

## Phase 3: User Story 1 - One answer, one record, from every Tervin-held question (P1) MVP

*(2026-11-19)* The protected-surface reviews narrowed US1 three times (plan.md, Protected surfaces,
and `reviews/`): no schema number, no backfill, no three `spec_questions` columns, no Board card
count (T011, T017 and the `TaskCard` half of T013 and T014), no launch-prompt `Decisions:` list
(the last case of T006 and the `launch_prompt` half of T013), and a toast that does not say Approve
is available (T010). plan.md is the authority where a task below says more.

**Goal**: Resolve on a `.tervin/specs` question writes one `decisions` row bound to the text shown,
takes the approval off, refuses a second answer, and the Specs row, the Board card and the launch
prompt read the record.

**Independent Test**: `cargo test -p tervin-app --test decisions` on a temporary Git repository
(quickstart.md, US1).

### Tests for User Story 1 (write first, see them fail)

- [ ] T006 [P] [US1] Create `crates/tervin-app/tests/decisions.rs` on a real temporary Git repository (pattern: the `Fixture` in `crates/tervin-app/tests/spec_files_and_review_state.rs`) with `.tervin/specs/glow-chrome.md` holding two Open questions and one Task filed under it: `one_resolve_writes_one_decision_and_leaves_the_spec_file_byte_identical` (summary 2 before, 1 after; one row with `source` `tervin-spec`, `actor_kind` `person`, `actor_name` empty; status `Clarifying`; the file's bytes and `git status --porcelain` unchanged; `list_tasks` card `open_questions` 1 and `spec_slug` `glow-chrome`); `an_answer_to_text_that_changed_after_it_was_shown_writes_nothing` (digest taken, question text edited on disk, refusal `question_changed`, zero rows); `a_blank_answer_writes_no_decision` (existing sentence, `work.rs:2508-2515`); `a_decided_question_refuses_a_second_answer_and_keeps_the_approval` (message begins "Decided at " and ends "To change it, write the question again in the spec."; still one row); `a_question_from_another_project_is_refused_and_records_nothing`; `the_three_open_counts_are_one_number` (FR-004: `SpecSummary.open_questions`, `TaskCard.open_questions` and the count behind the blocking `Finding` agree; at this story the fixture holds the one source that exists, and each later story adds its source's question to the same fixture); `the_launch_prompt_lists_the_decisions_on_the_task_and_its_spec` (call `work::preview_launch`, `work.rs:3503`, as `crates/tervin-app/tests/task_launch.rs:84` does; the prompt holds `Decisions:` and `- <question> -> <answer>`, and the prompt `attempt_launch` sends carries the same lines). **DEFERRED: the protected-surface reviews ended NO-GO at round 3 (plan.md, "Round 3 outcome"; `reviews/board-schema-round3.md`, `reviews/ipc-round3.md`), so US1 is not built; it waits for the integrator to assign the next board schema number and for the owner's decision on a question's identity (#250).**
- [ ] T007 [P] [US1] Move the existing callers of `work::resolve_spec_question` to `work::question_resolve` in `crates/tervin-app/tests/spec_files_and_review_state.rs` (`:391`, `:420`) and `crates/tervin-app/tests/spec_paths_and_identity.rs` (`:516`, `:535`, `:595`), passing the row's `text_sha256`; in the `"resolve"` arm of `refuse_another_projects_spec` also assert the `decisions` rows are unchanged; rewrite `resolving_a_question_cannot_mutate_another_specs_review_state` (`:582`) to the claim that remains, `resolving_a_question_takes_off_only_its_own_specs_approval` (plan Findings 2). **DEFERRED: the protected-surface reviews ended NO-GO at round 3 (plan.md, "Round 3 outcome"; `reviews/board-schema-round3.md`, `reviews/ipc-round3.md`), so US1 is not built; it waits for the integrator to assign the next board schema number and for the owner's decision on a question's identity (#250).**
- [ ] T008 [P] [US1] Create `ui/src/lib/decisions.sources.test.ts` with `the_question_sources_the_row_draws_are_the_ones_the_record_stores`: read `crates/tervin-work/src/model.rs` as text, as `ui/src/lib/board.transitions.test.ts` reads `status.rs`, extract `DecisionSource`'s wire words and assert set equality with `DECISION_SOURCES` from `ui/src/lib/api.ts`. **DEFERRED: the protected-surface reviews ended NO-GO at round 3 (plan.md, "Round 3 outcome"; `reviews/board-schema-round3.md`, `reviews/ipc-round3.md`), so US1 is not built; it waits for the integrator to assign the next board schema number and for the owner's decision on a question's identity (#250).**
- [ ] T009 [P] [US1] Create `ui/src/components/openquestion.dom.test.tsx`: the row draws the question as `main`, no tag for `tervin-spec`, the amber section, a disabled Resolve with the blank-answer reason while the field is empty, a Resolve that calls back with the text and the row's `text_sha256`, and a decided row drawing "Resolved: <answer>" with no field. **DEFERRED: the protected-surface reviews ended NO-GO at round 3 (plan.md, "Round 3 outcome"; `reviews/board-schema-round3.md`, `reviews/ipc-round3.md`), so US1 is not built; it waits for the integrator to assign the next board schema number and for the owner's decision on a question's identity (#250).**
- [ ] T010 [P] [US1] Update `ui/src/surfaces/specs/specs.files.dom.test.tsx` (`:295`) and `ui/src/surfaces/specs/usespecs.test.ts` (`:388`, `:441`) to spy on `api.questionResolve`, and add: the toast reads "Question resolved. 1 still open." with one left and "Question resolved. Nothing is open; Approve this Spec is available." with none; no string on the surface says the Spec moved to approved. **DEFERRED: the protected-surface reviews ended NO-GO at round 3 (plan.md, "Round 3 outcome"; `reviews/board-schema-round3.md`, `reviews/ipc-round3.md`), so US1 is not built; it waits for the integrator to assign the next board schema number and for the owner's decision on a question's identity (#250).**
- [ ] T011 [P] [US1] Update `ui/src/surfaces/board/board.dom.test.tsx` and `ui/src/surfaces/board/useboard.test.ts`: a backlog, ready or ready_for_agent card whose `open_questions` is 2 draws the `clarifying` pill labelled "Clarifying", the amber line "2 open questions on glow-chrome" ("1 open question on ..." for one), and "Start agent run" disabled with the kebab reason "Resolve open questions in this spec first"; a card with 0 draws none of the three; an `in_review` card keeps its existing kebab reason (`useBoard.ts:813`). **DEFERRED: the protected-surface reviews ended NO-GO at round 3 (plan.md, "Round 3 outcome"; `reviews/board-schema-round3.md`, `reviews/ipc-round3.md`), so US1 is not built; it waits for the integrator to assign the next board schema number and for the owner's decision on a question's identity (#250).**
- [ ] T012 [US1] In the `#[cfg(test)]` module of `crates/tervin-app/src/work.rs`, rewrite the resolve arm of `approval_interleaving` (`:4128`) and its test `a_question_resolution_cannot_finish_inside_an_in_flight_spec_approval` (`:4236`) to the claim that remains true once a decided question cannot be answered again: `a_second_answer_arriving_inside_an_in_flight_approval_waits_and_is_refused`, asserting contention was observed, the second `question_resolve` returns `already_decided`, the approval stands, and the file is `text`. Keep the two save arms unchanged. **DEFERRED: the protected-surface reviews ended NO-GO at round 3 (plan.md, "Round 3 outcome"; `reviews/board-schema-round3.md`, `reviews/ipc-round3.md`), so US1 is not built; it waits for the integrator to assign the next board schema number and for the owner's decision on a question's identity (#250).**

### Implementation for User Story 1

- [ ] T013 [US1] Implement in `crates/tervin-app/src/work.rs`: one function returning a Spec's question rows (today `questions_for`, `:2015`) with `source`, `text_sha256` (`block_engine::run::spec_hash`), `detail` and `decision`, reading the answer as decision, then the file's `resolution:` line, then the stored column; `summarise` (`:2109`) and `findings_for` (`:3238`) count from it; `question_resolve` (pure fn plus `#[tauri::command]`) per contracts/ipc.md, using `spec_operation` (`:316`), `row` (`:2126`) and `open_spec` (`:2144`), refusing every case in the contract and calling `Board::record_decision` with the Spec to invalidate; delete `spec_resolve_question` and `resolve_spec_question` and update the module doc (`:43`) and `SpecQuestionView`'s doc (`:454`); `TaskCard` (`:547`) gains `open_questions` and `spec_slug`, filled by `card` (`:2595`) through the same count, memoised by `spec_id` inside `list_tasks` (`:2677`); `launch_prompt` (`:3768`) gains a `Decisions:` list read once in `preview_launch` and carried on `PreparedLaunch` (`:3441`) so `attempt_launch` (`:3923`) sends the lines that were shown. Format the refusal time with `chrono::Local` (as `daemon.rs:811` does). Make T006, T007 and T012 pass. **DEFERRED: the protected-surface reviews ended NO-GO at round 3 (plan.md, "Round 3 outcome"; `reviews/board-schema-round3.md`, `reviews/ipc-round3.md`), so US1 is not built; it waits for the integrator to assign the next board schema number and for the owner's decision on a question's identity (#250).**
- [ ] T014 [US1] In `crates/tervin-app/src/lib.rs` replace `work::spec_resolve_question` (`:1169`) with `work::question_resolve`; in `ui/src/lib/api.ts` replace `specResolveQuestion` (`:4545-4546`) with `questionResolve`, add `DecisionSource`, `DECISION_SOURCES`, `QuestionResolved`, the new `SpecQuestionView` fields (`:4444` area) and `TaskCard.open_questions`/`spec_slug` (`:4780`). This task, T013 and T015 to T018 are one commit: `ui/src/lib/ipc.registered.test.ts` and `ui/src/lib/exports.reachable.test.ts` bind them, and the message names both. **DEFERRED: the protected-surface reviews ended NO-GO at round 3 (plan.md, "Round 3 outcome"; `reviews/board-schema-round3.md`, `reviews/ipc-round3.md`), so US1 is not built; it waits for the integrator to assign the next board schema number and for the owner's decision on a question's identity (#250).**
- [ ] T015 [US1] Create `ui/src/components/OpenQuestion.tsx`, the one row component (spec Key Entities): amber section per open question (D:1321-1322), source tag from `DECISION_SOURCES` (D:288), note slot for evidence and recommendation (D:292), meta "blocks AC-n" when present (D:296), lettered option buttons with the recommended one in the approve colour (D:298, D:1310), and the "How this was settled" field under the row (`SpecFiles.tsx:512`); sub sentence "Answer it here. Approve names the text on disk once nothing is open." for `tervin-spec`. Add its entry to `SURFACES` and any new sentence to `SITES` in `ui/src/components/empty.dom.test.tsx` (`accounts_for_every_component_and_not_for_a_component_that_is_gone`, `:1413`; FR-010). Make T009 pass. **DEFERRED: the protected-surface reviews ended NO-GO at round 3 (plan.md, "Round 3 outcome"; `reviews/board-schema-round3.md`, `reviews/ipc-round3.md`), so US1 is not built; it waits for the integrator to assign the next board schema number and for the owner's decision on a question's identity (#250).**
- [ ] T016 [US1] In `ui/src/surfaces/specs/SpecFiles.tsx` replace the local `Question` (`:481-535`) with `OpenQuestion` and render the open-question block (`:311-325`) through it; in `ui/src/surfaces/specs/useSpecs.ts` (`:465-478`) call `api.questionResolve` with the row's `text_sha256` and push the toast sentence from `still_open` through `pushNotice` (`ui/src/lib/store.ts:3828`; no View action, plan open question 6). Make T010 pass. **DEFERRED: the protected-surface reviews ended NO-GO at round 3 (plan.md, "Round 3 outcome"; `reviews/board-schema-round3.md`, `reviews/ipc-round3.md`), so US1 is not built; it waits for the integrator to assign the next board schema number and for the owner's decision on a question's identity (#250).**
- [ ] T017 [US1] In `ui/src/surfaces/board/useBoard.ts` add the card's amber line and pill override to `BoardCardView` (`:81-109`) and `view` (`:785-817`): `clarifying` pill only for statuses whose pill describes a position (`backlog`, `ready`, `ready_for_agent`; `Pill.tsx:56`), the count sentence, and "Start agent run" disabled with its reason in `menuFor` (`:676`); in `ui/src/surfaces/board/BoardSurface.tsx` draw the amber line under the pill row (D:145; a composition, spec Design authority). Make T011 pass. **DEFERRED: the protected-surface reviews ended NO-GO at round 3 (plan.md, "Round 3 outcome"; `reviews/board-schema-round3.md`, `reviews/ipc-round3.md`), so US1 is not built; it waits for the integrator to assign the next board schema number and for the owner's decision on a question's identity (#250).**
- [ ] T018 [US1] In `docs/ARCHITECTURE.md` "A Spec has five states" (`:172`) add a paragraph on the decision record (a person's answer, outside the Ledger's seal like `verdicts`, one row per question, a re-answer is a new question); in `docs/superpowers/TODO.md` factory section (`:18-25`) add 032 US1's line in the same commit as T013 (Constitution workflow 5). **DEFERRED: the protected-surface reviews ended NO-GO at round 3 (plan.md, "Round 3 outcome"; `reviews/board-schema-round3.md`, `reviews/ipc-round3.md`), so US1 is not built; it waits for the integrator to assign the next board schema number and for the owner's decision on a question's identity (#250).**

**Checkpoint**: US1 complete and shippable alone; run the quickstart US1 commands and the full gate (T041).

---

## Phase 4: User Story 2 - spec-kit markers resolve into spec.md's own Clarifications (P1)

**Starts after**: 001 US1 lands `crates/block-engine/src/speckit.rs` and a `specs` row per feature.

**Independent Test**: `cargo test -p tervin-app --test decisions -- speckit` (quickstart.md, US2).

- [ ] T019 [US2] Write a plan and request an adversarial Codex review for `clarifications_write` (new IPC command, writes a tracked file under `specs/`): the digest check, the insertion rules in contracts/speckit-clarifications.md, and what happens to `written_to_file_at` if the write succeeds and the row update fails. **BLOCKED: the plan and review for `clarifications_write` read 001 US1's parser and a `specs` row per spec-kit feature, neither in the tree (`crates/block-engine/src/speckit.rs` is absent); unblocked by spec 001 US1 landing, and by US1 here.**

### Tests for User Story 2

- [ ] T020 [P] [US2] Add to `crates/tervin-app/tests/decisions.rs`, on a temporary Git repository with `specs/001-x/spec.md` holding markers on FR-006 and FR-007: `two_markers_are_two_rows_and_reading_them_writes_nothing` (`git status` clean after `list_specs` and `read_spec`); `resolving_a_marker_records_it_and_leaves_spec_md_untouched` (`git diff` empty; the row reads "Answered here; Save writes it into spec.md's Clarifications." and still counts open); `save_adds_only_the_clarifications_lines_before_user_scenarios` (the diff adds exactly `## Clarifications`, a blank line, `### Session <date>`, a blank line and one bullet; `git diff --stat` one file); `save_puts_clarifications_after_the_context_section`; `a_second_save_on_one_day_appends_under_the_same_session`; `an_answer_saved_on_a_new_day_follows_the_last_session`; `a_save_against_a_file_edited_since_it_was_shown_is_refused_and_writes_nothing`; `approve_refuses_while_an_answer_is_unsaved`; `a_marker_that_moves_lines_is_the_same_question`; and add a spec-kit question to `the_three_open_counts_are_one_number`. **BLOCKED: needs 001 US1 (`crates/block-engine/src/speckit.rs`, a `specs` row per spec-kit feature) and US1's record here, which is deferred; unblocked by spec 001 US1 and a GO on US1.**
- [ ] T021 [P] [US2] Add Save-control cases to `ui/src/surfaces/specs/specs.files.dom.test.tsx`: the control appears only with an unsaved spec-kit answer, sends the shown file digest, and draws the refusal sentence on mismatch. **BLOCKED: needs 001 US1 (`crates/block-engine/src/speckit.rs`, a `specs` row per spec-kit feature) and US1's record here, which is deferred; unblocked by spec 001 US1 and a GO on US1.**

### Implementation for User Story 2

- [ ] T022 [US2] Implement in `crates/tervin-app/src/work.rs`: `speckit-marker` rows from 001's parser with `question_ref` `<feature dir>#<first 12 hex of spec_hash(text)>`; a pure insertion function per contracts/speckit-clarifications.md with unit tests in the same file's test module written first; `clarifications_write` (pure fn plus command) checking the file digest, writing the file, then marking the decisions written; add `Store::mark_decisions_written(ids, at)` in `crates/tervin-work/src/store.rs`. Make T020 pass. **BLOCKED: needs 001 US1 (`crates/block-engine/src/speckit.rs`, a `specs` row per spec-kit feature) and US1's record here, which is deferred; unblocked by spec 001 US1 and a GO on US1.**
- [ ] T023 [US2] Register `work::clarifications_write` in `crates/tervin-app/src/lib.rs`, add `clarificationsWrite` to `ui/src/lib/api.ts`, add the Save control to `ui/src/surfaces/specs/SpecFiles.tsx` and `ui/src/surfaces/specs/useSpecs.ts`, any new sentence to `ui/src/components/empty.dom.test.tsx` `SITES`, and the spec-kit sub "Save writes it into spec.md's Clarifications." to `ui/src/components/OpenQuestion.tsx`; update the 032 line in `docs/superpowers/TODO.md`. One commit with T022. Make T021 pass. **BLOCKED: needs 001 US1 (`crates/block-engine/src/speckit.rs`, a `specs` row per spec-kit feature) and US1's record here, which is deferred; unblocked by spec 001 US1 and a GO on US1.**

---

## Phase 5: User Story 3 - Orbit's pending questions answered through orbit decide (P2)

**Starts after**: 018 FR-001 lands `crates/tervin-app/src/orbit.rs` and the Task-for-run link (function names there are unverified until it exists).

**Independent Test**: `cargo test -p tervin-app --test decisions -- orbit` (quickstart.md, US3).

- [ ] T024 [US3] Write a plan and request an adversarial Codex review for `question_list` (new IPC command) and the `orbit decide` route (answer on stdin, no `--by`, record only after exit 0). **BLOCKED: the plan and review for `question_list` and `orbit decide` read 018 FR-001's `crates/tervin-app/src/orbit.rs` and the Task-for-run link, not in the tree; unblocked by spec 018 FR-001, and by US1 here.**
- [ ] T025 [US3] Record a real `orbit questions --pending --json` and `orbit decide ... --json` run of the installed version in a scratch repository and keep the outputs as string constants for T026; if no run can be made, say so in the test's header comment and in the task's report (spec Assumptions). **BLOCKED: the recorded `orbit` outputs are string constants for T026's test, which waits on 018 FR-001 and US1; a recording made now would be of a version the test may never run against. Unblocked with T024.**

### Tests for User Story 3

- [ ] T026 [P] [US3] Add to `crates/tervin-app/tests/decisions.rs` a fake `orbit` shell script written into a temporary directory placed on the PATH the host resolves through `tervin_core::binaries`, answering T025's JSON and logging argv and stdin: `two_pending_orbit_questions_are_two_rows_tagged_orbit`; `an_orbit_answer_goes_on_stdin_with_no_login_name` (`-` and `--json` in argv, `B` on stdin, no `--by`, `foreign_id` `dec-answer-q-1`); `an_orbit_refusal_records_nothing_and_shows_orbits_line` (exit 5 with the SUCCEEDED sentence); `an_unproven_orbit_draws_no_rows_and_is_never_called_not_installed`; add an Orbit question to `the_three_open_counts_are_one_number`. **BLOCKED: needs 018 FR-001 (`crates/tervin-app/src/orbit.rs`, absent) and US1's record here, which is deferred; unblocked by spec 018 FR-001 and a GO on US1.**
- [ ] T027 [P] [US3] Add to `ui/src/surfaces/board/board.dom.test.tsx` and `ui/src/surfaces/specs/specs.files.dom.test.tsx`: an Orbit row draws the `orbit` tag and sub "Answer it here; orbit decide records it for run <id>."; the Decided section draws "recorded by orbit as dec-answer-q-8f50" and has no header action. **BLOCKED: needs 018 FR-001 (`crates/tervin-app/src/orbit.rs`, absent) and US1's record here, which is deferred; unblocked by spec 018 FR-001 and a GO on US1.**

### Implementation for User Story 3

- [ ] T028 [US3] Implement in `crates/tervin-app/src/work.rs`: Orbit rows from 018's reader mapped 1:1 from `QuestionRecord` (contracts/orbit-cli.md), the `decide` call through `tervin_core::binaries::spawn_name` before the record, `question_list` (pure fn plus command) built by the same row function as `SpecDetail.questions`. Make T026 pass. **BLOCKED: needs 018 FR-001 (`crates/tervin-app/src/orbit.rs`, absent) and US1's record here, which is deferred; unblocked by spec 018 FR-001 and a GO on US1.**
- [ ] T029 [US3] Register `work::question_list` in `crates/tervin-app/src/lib.rs`, add `questionList` to `ui/src/lib/api.ts`, call it from `ui/src/surfaces/board/useBoard.ts` on surface open (no timer), draw the Decided section in `ui/src/surfaces/specs/SpecFiles.tsx`, add new sentences to `ui/src/components/empty.dom.test.tsx` `SITES`, update the 032 line in `docs/superpowers/TODO.md`. One commit with T028. Make T027 pass. **BLOCKED: needs 018 FR-001 (`crates/tervin-app/src/orbit.rs`, absent) and US1's record here, which is deferred; unblocked by spec 018 FR-001 and a GO on US1.**

---

## Phase 6: User Story 4 - A Clarify run fills the same rows (P2)

**Starts after**: 018 FR-004 (`LaunchDraft.purpose`, `work.rs:3375` has none today) and 002's routing.

**Independent Test**: `cargo test -p tervin-app --test decisions -- clarify` (quickstart.md, US4).

- [ ] T030 [US4] Write a plan and request an adversarial Codex review for `LaunchDraft.purpose = "clarify"` (an IPC shape change) and the read-only launch it implies per host (write tools refused, or the Thread drawn "observed"). **BLOCKED: `LaunchDraft.purpose` (018 FR-004) and 002's routing are not in the tree (`git grep purpose crates/tervin-app/src/work.rs` finds none); unblocked by spec 018 FR-004 and spec 002, and by US1 and US2 here.**

### Tests for User Story 4

- [ ] T031 [P] [US4] Add to `crates/tervin-app/tests/decisions.rs` a fake ACP agent over a real pipe, modelled on the one `crates/agent-runtime/tests/acp_session.rs` writes (`fake_acp_agent.py`, `:322` at HEAD, `:332` in the working tree), answering canned JSON per contracts/clarify-output.md: `a_clarify_thread_s_three_questions_become_three_clarify_rows` (options and the recommended one in `detail`); `prose_from_a_clarify_thread_makes_one_raw_row_and_no_question`; `six_clarify_questions_are_all_kept_and_the_row_says_spec_kit_asks_five`; `a_clarify_thread_leaves_the_worktree_and_specs_byte_identical`; `the_clarify_prompt_is_in_the_launch_modal_before_any_send`. Return early with the reason when Python is absent. **BLOCKED: needs 018 FR-004 (`LaunchDraft.purpose`) and 002's routing, both absent, and US1 and US2 here; unblocked by specs 018 and 002 and a GO on US1.**
- [ ] T032 [P] [US4] Add to `ui/src/surfaces/specs/specs.files.dom.test.tsx`: "Clarify this spec" appears only on a spec-kit feature and opens the launch modal rather than sending. **BLOCKED: needs 018 FR-004 (`LaunchDraft.purpose`) and 002's routing, both absent, and US1 and US2 here; unblocked by specs 018 and 002 and a GO on US1.**

### Implementation for User Story 4

- [ ] T033 [US4] Implement in `crates/tervin-app/src/work.rs`: the clarify prompt (naming `spec.md`, the installed skill's rules and the JSON shape, and the one-at-a-time departure), the third `purpose` value, and the reader turning the last assistant message into `clarify` rows or one raw row. Make T031 pass. **BLOCKED: needs 018 FR-004 (`LaunchDraft.purpose`) and 002's routing, both absent, and US1 and US2 here; unblocked by specs 018 and 002 and a GO on US1.**
- [ ] T034 [US4] Add "Clarify this spec" to `ui/src/surfaces/specs/SpecFiles.tsx` and `ui/src/surfaces/specs/useSpecs.ts` through the existing launch modal, any new sentence to `ui/src/components/empty.dom.test.tsx` `SITES`, `api.ts` shape changes, and update the 032 line in `docs/superpowers/TODO.md`. One commit with T033. Make T032 pass. **BLOCKED: needs 018 FR-004 (`LaunchDraft.purpose`) and 002's routing, both absent, and US1 and US2 here; unblocked by specs 018 and 002 and a GO on US1.**

---

## Phase 7: User Story 5 - Utopia's, Stint's and the hosts' rows in the one shape (P3)

**Starts after**: 024 US1 (Utopia), 025 US3 (Stint), 003 FR-010 and 027 US2 (`question.asked`). None exists in the tree; each sub-part ships when its producer does.

**Independent Test**: one assertion per producer (spec US5).

### Tests for User Story 5

- [ ] T035 [P] [US5] In 024's `utopia_panel.rs` (path unverified until 024 lands) add `a_resolved_utopia_fact_writes_one_utopia_decision`. **BLOCKED: needs 024 US1 (Utopia, absent) or 025 US3 (Stint rows, absent) and US1's record here, which is deferred; each sub-part unblocks when its producer lands and US1 has a GO.**
- [ ] T036 [P] [US5] In 025 US3's dom test (file unverified until 025 lands) add `the_stint_resolve_fills_the_pane_and_calls_no_decision_command` (no carriage return in the filled text; `questionResolve` never called; owner decision 1). **BLOCKED: 025 US3's dom test does not exist (spec 025 is not built); unblocked by spec 025 US3.**
- [ ] T037 [P] [US5] Add to `crates/tervin-app/tests/decisions.rs` `a_hosts_question_asked_is_one_row_tagged_with_its_runtime_and_one_agent_decision` (the decision written only after the adapter reports the reply sent; the row closes on `question.answered`); add Utopia and agent questions to `the_three_open_counts_are_one_number`. **BLOCKED: the producer exists (`EventPayload::QuestionAsked` in `crates/agent-runtime`, 003 FR-010), but the decision record this test writes into is deferred with US1; unblocked by a GO on US1.**

### Implementation for User Story 5

- [ ] T038 [US5] Implement the `utopia` and `agent` sources in `crates/tervin-app/src/work.rs` (rows, `question_ref` per data-model.md, `question_resolve` arms handing the agent answer to the adapter reply 003/027 own). Make T035 and T037 pass. **BLOCKED: needs 024 US1 (Utopia, absent) or 025 US3 (Stint rows, absent) and US1's record here, which is deferred; each sub-part unblocks when its producer lands and US1 has a GO.**
- [ ] T039 [US5] Draw Utopia, Stint and agent rows through `ui/src/components/OpenQuestion.tsx`, with Stint's Resolve filling `stint answer <task> <Qn> <letter>` into the focused pane with no carriage return; update `ui/src/components/empty.dom.test.tsx` `SITES` for new sentences and the 032 line in `docs/superpowers/TODO.md`. Make T036 pass. **BLOCKED: needs 024 US1 (Utopia, absent) or 025 US3 (Stint rows, absent) and US1's record here, which is deferred; each sub-part unblocks when its producer lands and US1 has a GO.**

---

## Phase 8: Polish and cross-cutting

- [ ] T040 Request `/codex:adversarial-review` of each story's implementation diff before it merges (Constitution workflow 4), and read the actual diff and every new file yourself; agreement is not proof. **DEFERRED: no implementation diff exists to review; the design reviews are T002's (six rounds recorded under `reviews/`).**
- [ ] T041 Run the NUL-byte sweep from `CLAUDE.md` under `bash` over the tree, then `cargo fmt`, `cargo clippy`, `pnpm exec vitest run --maxWorkers=4`, `cargo test --workspace --no-fail-fast`, `pnpm lint`, `pnpm typecheck`; compare with T001's baseline and report the counts (SC-004). **DEFERRED: the coordinating session runs the four gates one at a time on the merged tree.**

---

## Dependencies and execution order

- T001, then T002 (review) before T003-T005; T003 before T005.
- US1 (T006-T018) needs Phase 2. T006-T011 are [P] (disjoint files). T012 before T013 (same file). T013-T018 are one commit.
- US2 needs US1 and 001 US1. US3 needs US1 and 018 FR-001. US4 needs US1, US2's write path and 018 FR-004. US5 needs US1 and its producers.
- Each review task (T002, T019, T024, T030) gates every implementation task in its phase.
- T040 and T041 close each story before it merges.

## Parallel example: User Story 1

```text
T006 crates/tervin-app/tests/decisions.rs
T007 crates/tervin-app/tests/spec_files_and_review_state.rs, spec_paths_and_identity.rs
T008 ui/src/lib/decisions.sources.test.ts
T009 ui/src/components/openquestion.dom.test.tsx
T010 ui/src/surfaces/specs/specs.files.dom.test.tsx, usespecs.test.ts
T011 ui/src/surfaces/board/board.dom.test.tsx, useboard.test.ts
```

## Implementation strategy

- **MVP**: T001-T018 plus T040-T041 on US1's diff. That ships the record, the migration, the one
  count and the card line for `.tervin/specs` questions with no other spec landed.
- Then US2 (P1) once 001 lands, US3 and US4 (P2) once 018 lands, US5 (P3) per producer.
- Stop and report if an adversarial review overturns the backfill scope (plan open question 5) or
  if a later step has taken schema number 6.
