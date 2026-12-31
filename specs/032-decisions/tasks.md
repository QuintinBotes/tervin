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
- [x] T003 Write the failing store tests in the `#[cfg(test)]` module of `crates/tervin-work/src/store.rs`, modelled on `a_board_written_at_schema_four_keeps_its_roles_and_gets_the_project_scoped_key` (`store.rs:6099`): `a_board_written_at_schema_five_keeps_every_board_answer_as_one_decision` (a real schema-5 file with one `.tervin/specs` question answered through the board opens at the new version with one `decisions` row: `source` `tervin-spec`, `question_ref` the row id, `actor_kind` `person`, `actor_name` empty, `created_at` the old `resolved_at`, `question_sha256` equal to `block_engine::run::spec_hash` of the text, and the `resolution` column untouched); `a_question_answered_by_its_file_line_is_not_recorded_as_a_persons_decision` (a row with `resolved_at = created_at` gets no decision; plan Findings 1); `a_step_six_that_fails_partway_leaves_the_file_at_five` (reuse the pattern of `a_failed_migration_leaves_no_tables_behind_to_be_stamped_current_later`, `store.rs:6439`); `a_second_decision_on_one_question_is_refused_and_takes_no_approval_off` (`WorkError::AlreadyDecided`, the Spec's `status` and `spec_hash` unchanged, one row); `a_decision_outlives_its_task_and_its_spec` (`ON DELETE SET NULL` on both); extend `a_fresh_database_is_stamped_and_reopening_it_changes_nothing` (`store.rs:4083`) to assert the stamp is the new version. If `block_engine` is not a dependency of `tervin-work`, compute the expected digest with `sha2` the way `crates/tervin-work/Cargo.toml:16-20` already justifies, and assert it equals a fixed hex literal taken from `spec_hash`. **Built 2026-12-18 at board step 16** (the integrator's number; no backfill, the old column stays drawn, plan.md Part S 2): the decision tests in `crates/tervin-work/src/store.rs` (`a_decision_is_a_persons_answer_and_takes_its_specs_approval_off_in_the_same_write`, `a_second_decision_on_one_question_is_refused_and_takes_no_approval_off`, `a_minted_id_that_collides_is_not_reported_as_already_decided`, `a_decision_for_another_specs_question_writes_nothing_and_takes_no_approval_off`, `a_decision_on_a_spec_that_is_gone_writes_nothing`, `a_decision_outlives_its_task_and_its_spec`, `a_source_word_this_build_does_not_know_is_reported_and_never_read_as_another`, `a_board_at_the_schema_before_the_decision_step_opens_and_gains_the_record`), and the v15 fixture in `tests/schema_fixtures.rs`.
- [x] T004 Add `DecisionSource` (seven arms, kebab-case wire words per data-model.md) and `Decision` to `crates/tervin-work/src/model.rs`; add `source`, `detail` and `task_id` to `SpecQuestion` (`model.rs:105-114`); re-export both from `crates/tervin-work/src/lib.rs:47-50`. Comments say why (ruling AF, ruling 14), never what. **Built 2026-12-18**: three arms, not seven: Utopia and Stint are not wanted (024, 025 closed by the owner), Clarify waits on 018 FR-004 and `agent` on a runtime that answers `question.asked` (Muse is paused); `spec_questions` gains no columns (nothing here writes them, plan.md Part S 4).
- [x] T005 Implement in `crates/tervin-work/src/store.rs`: `SCHEMA_VERSION` to the next free number (6 at `4a5c3a9`; if another step has landed, the next one, never a shared step); a new `UPGRADES` entry `Upgrade::Shaped(add_decisions)` that first repeats `CREATE TABLE IF NOT EXISTS spec_questions` at its schema-5 shape, creates `decisions` and its indexes, adds the three columns with `add_column_if_missing` (`store.rs:301`), and backfills per data-model.md; the same `decisions` table and the three columns in the batch (`store.rs:744-752` area) so a fresh file is created holding them; `WorkError::AlreadyDecided { at }`; `record_decision(&Decision, invalidate: Option<&SpecId>, at)` as a plain `INSERT` plus the `invalidate_approval` update in one transaction, mapping `is_a_duplicate` (`store.rs:2935`) to `AlreadyDecided`; `decision(project_root, source, question_ref)`, `decisions_for_spec`, `decisions_for_task`, `question(id)`; `save_question` and `question_from_row` carry the new columns. Make T003 pass. **Built 2026-12-18**: step 16 `decisions_step` (15 is 002's `routes`), run by the batch too; `record_decision` (insert and approval off in one transaction, `AlreadyDecided` from the unique key), `decision`, `decisions_for_spec`, `decisions_for_task`, `decisions_from`, `mark_decisions_written`, `question`.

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

- [x] T006 [P] [US1] Create `crates/tervin-app/tests/decisions.rs` on a real temporary Git repository (pattern: the `Fixture` in `crates/tervin-app/tests/spec_files_and_review_state.rs`) with `.tervin/specs/glow-chrome.md` holding two Open questions and one Task filed under it: `one_resolve_writes_one_decision_and_leaves_the_spec_file_byte_identical` (summary 2 before, 1 after; one row with `source` `tervin-spec`, `actor_kind` `person`, `actor_name` empty; status `Clarifying`; the file's bytes and `git status --porcelain` unchanged; `list_tasks` card `open_questions` 1 and `spec_slug` `glow-chrome`); `an_answer_to_text_that_changed_after_it_was_shown_writes_nothing` (digest taken, question text edited on disk, refusal `question_changed`, zero rows); `a_blank_answer_writes_no_decision` (existing sentence, `work.rs:2508-2515`); `a_decided_question_refuses_a_second_answer_and_keeps_the_approval` (message begins "Decided at " and ends "To change it, write the question again in the spec."; still one row); `a_question_from_another_project_is_refused_and_records_nothing`; `the_three_open_counts_are_one_number` (FR-004: `SpecSummary.open_questions`, `TaskCard.open_questions` and the count behind the blocking `Finding` agree; at this story the fixture holds the one source that exists, and each later story adds its source's question to the same fixture); `the_launch_prompt_lists_the_decisions_on_the_task_and_its_spec` (call `work::preview_launch`, `work.rs:3503`, as `crates/tervin-app/tests/task_launch.rs:84` does; the prompt holds `Decisions:` and `- <question> -> <answer>`, and the prompt `attempt_launch` sends carries the same lines). **Built 2026-12-18**: `crates/tervin-app/tests/decisions.rs` (`one_resolve_writes_one_decision_and_leaves_the_spec_file_byte_identical`, `the_three_open_counts_are_one_number`, `an_answer_to_a_file_that_changed_after_it_was_shown_writes_nothing`, `a_blank_answer_writes_no_decision`, `a_decided_question_refuses_a_second_answer_and_keeps_the_approval`, `a_question_written_twice_cannot_be_answered_here`, `a_question_from_another_project_is_refused_and_records_nothing`, `a_card_under_a_spec_with_nothing_open_counts_none`); the launch case is `the_launch_prompt_lists_the_decisions_on_the_task_and_its_spec` in `task_launch.rs`. The digest shown is the Spec file's, as #476 already made it, not the question text's.
- [x] T007 [P] [US1] Move the existing callers of `work::resolve_spec_question` to `work::question_resolve` in `crates/tervin-app/tests/spec_files_and_review_state.rs` (`:391`, `:420`) and `crates/tervin-app/tests/spec_paths_and_identity.rs` (`:516`, `:535`, `:595`), passing the row's `text_sha256`; in the `"resolve"` arm of `refuse_another_projects_spec` also assert the `decisions` rows are unchanged; rewrite `resolving_a_question_cannot_mutate_another_specs_review_state` (`:582`) to the claim that remains, `resolving_a_question_takes_off_only_its_own_specs_approval` (plan Findings 2). **Built 2026-12-18**: both files call `work::resolve_question` through a local `resolve`; the resolve arm also asserts the decisions unchanged; `resolving_a_question_takes_off_only_its_own_specs_approval` replaces the old test.
- [x] T008 [P] [US1] Create `ui/src/lib/decisions.sources.test.ts` with `the_question_sources_the_row_draws_are_the_ones_the_record_stores`: read `crates/tervin-work/src/model.rs` as text, as `ui/src/lib/board.transitions.test.ts` reads `status.rs`, extract `DecisionSource`'s wire words and assert set equality with `DECISION_SOURCES` from `ui/src/lib/api.ts`. **Built 2026-12-18**: `ui/src/lib/decisions.sources.test.ts`, seen failing with a word added to the TS list.
- [x] T009 [P] [US1] Create `ui/src/components/openquestion.dom.test.tsx`: the row draws the question as `main`, no tag for `tervin-spec`, the amber section, a disabled Resolve with the blank-answer reason while the field is empty, a Resolve that calls back with the text and the row's `text_sha256`, and a decided row drawing "Resolved: <answer>" with no field. **Built 2026-12-18 in `specs.files.dom.test.tsx`**: the row stays `Question` in `SpecFiles.tsx` rather than a new `OpenQuestion.tsx` (one reader: Stint's Board row is not wanted); `draws_a_question_decided_here_once_and_offers_no_second_answer`, and the blank-answer and Resolve cases already there now spy on `questionResolve`.
- [x] T010 [P] [US1] Update `ui/src/surfaces/specs/specs.files.dom.test.tsx` (`:295`) and `ui/src/surfaces/specs/usespecs.test.ts` (`:388`, `:441`) to spy on `api.questionResolve`, and add: the toast reads "Question resolved. 1 still open." with one left and "Question resolved. Nothing is open; Approve this Spec is available." with none; no string on the surface says the Spec moved to approved. **Built 2026-12-18**: `usespecs.test.ts` `names_how_many_are_left_and_never_says_the_spec_is_approved` and `says_nothing_is_open_or_why_the_spec_could_not_be_read_again` (plan.md Part I 6's sentences), seen failing; the existing cases spy on `questionResolve`.
- [x] T011 [P] [US1] Update `ui/src/surfaces/board/board.dom.test.tsx` and `ui/src/surfaces/board/useboard.test.ts`: a backlog, ready or ready_for_agent card whose `open_questions` is 2 draws the `clarifying` pill labelled "Clarifying", the amber line "2 open questions on glow-chrome" ("1 open question on ..." for one), and "Start agent run" disabled with the kebab reason "Resolve open questions in this spec first"; a card with 0 draws none of the three; an `in_review` card keeps its existing kebab reason (`useBoard.ts:813`). **Built 2026-12-18**: `useboard.test.ts` `is_clarifying_with_its_count_and_offers_no_agent_run_until_they_are_answered`, `draws_none_of_it_with_nothing_open_and_keeps_a_review_cards_own_reason`; `board.dom.test.tsx` `says_how_many_of_its_specs_questions_are_open_and_nothing_when_none_are`. The status word is the card's Clarifying (no Pill on this card).
- [x] T012 [US1] In the `#[cfg(test)]` module of `crates/tervin-app/src/work.rs`, rewrite the resolve arm of `approval_interleaving` (`:4128`) and its test `a_question_resolution_cannot_finish_inside_an_in_flight_spec_approval` (`:4236`) to the claim that remains true once a decided question cannot be answered again: `a_second_answer_arriving_inside_an_in_flight_approval_waits_and_is_refused`, asserting contention was observed, the second `question_resolve` returns `already_decided`, the approval stands, and the file is `text`. Keep the two save arms unchanged. **Built 2026-12-18**: `a_second_answer_arriving_inside_an_in_flight_approval_waits_and_is_refused`.

### Implementation for User Story 1

- [x] T013 [US1] Implement in `crates/tervin-app/src/work.rs`: one function returning a Spec's question rows (today `questions_for`, `:2015`) with `source`, `text_sha256` (`block_engine::run::spec_hash`), `detail` and `decision`, reading the answer as decision, then the file's `resolution:` line, then the stored column; `summarise` (`:2109`) and `findings_for` (`:3238`) count from it; `question_resolve` (pure fn plus `#[tauri::command]`) per contracts/ipc.md, using `spec_operation` (`:316`), `row` (`:2126`) and `open_spec` (`:2144`), refusing every case in the contract and calling `Board::record_decision` with the Spec to invalidate; delete `spec_resolve_question` and `resolve_spec_question` and update the module doc (`:43`) and `SpecQuestionView`'s doc (`:454`); `TaskCard` (`:547`) gains `open_questions` and `spec_slug`, filled by `card` (`:2595`) through the same count, memoised by `spec_id` inside `list_tasks` (`:2677`); `launch_prompt` (`:3768`) gains a `Decisions:` list read once in `preview_launch` and carried on `PreparedLaunch` (`:3441`) so `attempt_launch` (`:3923`) sends the lines that were shown. Format the refusal time with `chrono::Local` (as `daemon.rs:811` does). Make T006, T007 and T012 pass. **Built 2026-12-18**: `resolve_question` (command `question_resolve`), `questions_of` with a non-minting read, `is_open`, `TaskCard.open_questions`/`spec_slug` read without the Spec lock and memoised per listing, `launch_decisions` carried on `PreparedLaunch` (each side a JSON string). Refusals: `empty_resolution`, `no_such_question`, `no_such_spec`, `spec_unreadable`, `spec_changed`, `question_ambiguous` (#250), `already_decided`, `source_not_built`.
- [x] T014 [US1] In `crates/tervin-app/src/lib.rs` replace `work::spec_resolve_question` (`:1169`) with `work::question_resolve`; in `ui/src/lib/api.ts` replace `specResolveQuestion` (`:4545-4546`) with `questionResolve`, add `DecisionSource`, `DECISION_SOURCES`, `QuestionResolved`, the new `SpecQuestionView` fields (`:4444` area) and `TaskCard.open_questions`/`spec_slug` (`:4780`). This task, T013 and T015 to T018 are one commit: `ui/src/lib/ipc.registered.test.ts` and `ui/src/lib/exports.reachable.test.ts` bind them, and the message names both. **Built 2026-12-18**: `question_resolve` registered in place of `spec_resolve_question`; `questionResolve`, `DECISION_SOURCES`, `DecisionView`, `QuestionResolved` and the new fields in `api.ts`.
- [x] T015 [US1] Create `ui/src/components/OpenQuestion.tsx`, the one row component (spec Key Entities): amber section per open question (D:1321-1322), source tag from `DECISION_SOURCES` (D:288), note slot for evidence and recommendation (D:292), meta "blocks AC-n" when present (D:296), lettered option buttons with the recommended one in the approve colour (D:298, D:1310), and the "How this was settled" field under the row (`SpecFiles.tsx:512`); sub sentence "Answer it here. Approve names the text on disk once nothing is open." for `tervin-spec`. Add its entry to `SURFACES` and any new sentence to `SITES` in `ui/src/components/empty.dom.test.tsx` (`accounts_for_every_component_and_not_for_a_component_that_is_gone`, `:1413`; FR-010). Make T009 pass. **Built 2026-12-18 in place**: the row stays `Question` in `SpecFiles.tsx` and gained the decided line, which T029 moved to the Decided section; no new component or sentence for `empty.dom.test.tsx` (T009's note).
- [x] T016 [US1] In `ui/src/surfaces/specs/SpecFiles.tsx` replace the local `Question` (`:481-535`) with `OpenQuestion` and render the open-question block (`:311-325`) through it; in `ui/src/surfaces/specs/useSpecs.ts` (`:465-478`) call `api.questionResolve` with the row's `text_sha256` and push the toast sentence from `still_open` through `pushNotice` (`ui/src/lib/store.ts:3828`; no View action, plan open question 6). Make T010 pass. **Built 2026-12-18**: `useSpecs.resolve` calls `questionResolve` with the row and pushes `resolvedNotice`.
- [x] T017 [US1] In `ui/src/surfaces/board/useBoard.ts` add the card's amber line and pill override to `BoardCardView` (`:81-109`) and `view` (`:785-817`): `clarifying` pill only for statuses whose pill describes a position (`backlog`, `ready`, `ready_for_agent`; `Pill.tsx:56`), the count sentence, and "Start agent run" disabled with its reason in `menuFor` (`:676`); in `ui/src/surfaces/board/BoardSurface.tsx` draw the amber line under the pill row (D:145; a composition, spec Design authority). Make T011 pass. **Built 2026-12-18**: `clarifying` in `useBoard.ts` (backlog, ready, ready_for_agent), the count line `board-card-questions` in `design/tervin/Board.tsx` in the muted ink (`tailwind-usage.test.ts` keeps the attention colour to the waiting components), Start agent run disabled with the kebab reason.
- [x] T018 [US1] In `docs/ARCHITECTURE.md` "A Spec has five states" (`:172`) add a paragraph on the decision record (a person's answer, outside the Ledger's seal like `verdicts`, one row per question, a re-answer is a new question); in `docs/superpowers/TODO.md` factory section (`:18-25`) add 032 US1's line in the same commit as T013 (Constitution workflow 5). **Built 2026-12-18**: the paragraph in ARCHITECTURE's five-states section, and the 032 line in `docs/superpowers/TODO.md`.

**Checkpoint**: US1 complete and shippable alone; run the quickstart US1 commands and the full gate (T041).

---

## Phase 4: User Story 2 - spec-kit markers resolve into spec.md's own Clarifications (P1)

**Starts after**: 001 US1 lands `crates/block-engine/src/speckit.rs` and a `specs` row per feature.

**Independent Test**: `cargo test -p tervin-app --test decisions -- speckit` (quickstart.md, US2).

- [x] T019 [US2] Write a plan and request an adversarial Codex review for `clarifications_write` (new IPC command, writes a tracked file under `specs/`): the digest check, the insertion rules in contracts/speckit-clarifications.md, and what happens to `written_to_file_at` if the write succeeds and the row update fails. **Done 2026-12-22** on decision 2 (open until Save writes it): `specs/feat-decisions-032c/plan.md`; the one review of the built diff is `specs/feat-decisions-032c/review-round1.md`. A row update that fails after the write changes nothing: the file decides what is saved.

### Tests for User Story 2

- [x] T020 [P] [US2] Add to `crates/tervin-app/tests/decisions.rs`, on a temporary Git repository with `specs/001-x/spec.md` holding markers on FR-006 and FR-007: `two_markers_are_two_rows_and_reading_them_writes_nothing` (`git status` clean after `list_specs` and `read_spec`); `resolving_a_marker_records_it_and_leaves_spec_md_untouched` (`git diff` empty; the row reads "Answered here; Save writes it into spec.md's Clarifications." and still counts open); `save_adds_only_the_clarifications_lines_before_user_scenarios` (the diff adds exactly `## Clarifications`, a blank line, `### Session <date>`, a blank line and one bullet; `git diff --stat` one file); `save_puts_clarifications_after_the_context_section`; `a_second_save_on_one_day_appends_under_the_same_session`; `an_answer_saved_on_a_new_day_follows_the_last_session`; `a_save_against_a_file_edited_since_it_was_shown_is_refused_and_writes_nothing`; `approve_refuses_while_an_answer_is_unsaved`; `a_marker_that_moves_lines_is_the_same_question`; and add a spec-kit question to `the_three_open_counts_are_one_number`. **Built 2026-12-22**: the spec-kit tests of `crates/tervin-app/tests/decisions.rs`. The three counts for a spec-kit question are asserted in `an_imported_card_is_open_and_not_launched_until_the_answers_are_on_disk`; the Context and new-day cases are unit tests in `speckit.rs` (`clarifications_go_where_the_file_has_a_place_for_them`, `a_new_day_follows_the_last_session_and_one_day_is_one_session`). One blank line more than listed separates the bullet from the next heading. Approve refuses every spec-kit feature (`speckit_spec`), answered or not.
- [x] T021 [P] [US2] Add Save-control cases to `ui/src/surfaces/specs/specs.files.dom.test.tsx`: the control appears only with an unsaved spec-kit answer, sends the shown file digest, and draws the refusal sentence on mismatch. **Built 2026-12-22**: `says_an_answer_is_held_here_and_its_question_is_open_until_save`, `saves_naming_the_file_it_showed_and_a_refused_save_stays_open_with_the_reason_beside_it`, `draws_the_files_own_answer_where_it_is_not_the_one_given_here`.

### Implementation for User Story 2

- [x] T022 [US2] Implement in `crates/tervin-app/src/work.rs`: `speckit-marker` rows from 001's parser with `question_ref` `<feature dir>#<first 12 hex of spec_hash(text)>`; a pure insertion function per contracts/speckit-clarifications.md with unit tests in the same file's test module written first; `clarifications_write` (pure fn plus command) checking the file digest, writing the file, then marking the decisions written; add `Store::mark_decisions_written(ids, at)` in `crates/tervin-work/src/store.rs`. Make T020 pass. **Built 2026-12-22** in `crates/tervin-app/src/speckit.rs` (`resolve`, `save_answers`, `with_clarifications`), where the feature's reads and its one other write live; `work.rs` holds the command, the card's count (`spec_count`) and the launch's refusal (`feature_questions_open`). `mark_decisions_written` was already in the store. No schema step.
- [x] T023 [US2] Register `work::clarifications_write` in `crates/tervin-app/src/lib.rs`, add `clarificationsWrite` to `ui/src/lib/api.ts`, add the Save control to `ui/src/surfaces/specs/SpecFiles.tsx` and `ui/src/surfaces/specs/useSpecs.ts`, any new sentence to `ui/src/components/empty.dom.test.tsx` `SITES`, and the spec-kit sub "Save writes it into spec.md's Clarifications." to `ui/src/components/OpenQuestion.tsx`; update the 032 line in `docs/superpowers/TODO.md`. One commit with T022. Make T021 pass. **Built 2026-12-22**: `clarifications_write`, `clarificationsWrite`, and the Save control in `SpecFiles.tsx`, whose `Question` row (T015) draws the marker. No new empty state, so nothing for `SITES`.

---

## Phase 5: User Story 3 - Orbit's pending questions answered through orbit decide (P2)

**Starts after**: 018 FR-001 lands `crates/tervin-app/src/orbit.rs` and the Task-for-run link (function names there are unverified until it exists).

**Independent Test**: `cargo test -p tervin-app --test decisions -- orbit` (quickstart.md, US3).

- [x] T024 [US3] Write a plan and request an adversarial Codex review for `question_list` (new IPC command) and the `orbit decide` route (answer on stdin, no `--by`, record only after exit 0). Done 2026-12-18 as the one review of the built diff (owner 2026-12-10, "One review"), recorded in `specs/feat-decisions-032/review-round1.md`; `question_list` was not built (see T029).
- [x] T025 [US3] Record a real `orbit questions --pending --json` and `orbit decide ... --json` run of the installed version in a scratch repository and keep the outputs as string constants for T026; if no run can be made, say so in the test's header comment and in the task's report (spec Assumptions). Done 2026-12-18 without a new recording: 018's stand-in fixtures for `questions --pending --json` and `decide --json` carry the shapes, and no live run is made from this branch.

### Tests for User Story 3

- [x] T026 [P] [US3] Add to `crates/tervin-app/tests/decisions.rs` a fake `orbit` shell script written into a temporary directory placed on the PATH the host resolves through `tervin_core::binaries`, answering T025's JSON and logging argv and stdin: `two_pending_orbit_questions_are_two_rows_tagged_orbit`; `an_orbit_answer_goes_on_stdin_with_no_login_name` (`-` and `--json` in argv, `B` on stdin, no `--by`, `foreign_id` `dec-answer-q-1`); `an_orbit_refusal_records_nothing_and_shows_orbits_line` (exit 5 with the SUCCEEDED sentence); `an_unproven_orbit_draws_no_rows_and_is_never_called_not_installed`; add an Orbit question to `the_three_open_counts_are_one_number`. Done 2026-12-18 in `crates/tervin-app/tests/orbit_run.rs`, beside 018's stand-in `orbit` script: `an_orbit_answer_goes_on_stdin_with_no_login_name_and_is_recorded_once`, `an_orbit_refusal_records_nothing_and_shows_orbits_line`, `an_orbit_question_that_changed_since_it_was_shown_is_not_sent_and_none_is_answered_twice`. The rows and the unproven gate are 018's existing tests.
- [x] T027 [P] [US3] Add to `ui/src/surfaces/board/board.dom.test.tsx` and `ui/src/surfaces/specs/specs.files.dom.test.tsx`: an Orbit row draws the `orbit` tag and sub "Answer it here; orbit decide records it for run <id>."; the Decided section draws "recorded by orbit as dec-answer-q-8f50" and has no header action. Partly built 2026-12-18: the answer field and "Answer it here; orbit decide records it for run <id>." are on the Agents surface's Orbit card, where 018 draws the pending question (`an_open_orbit_question_is_answered_in_place_through_orbit_decide`). **The Decided section, built 2026-12-22**: `draws_every_decision_in_a_section_with_no_control_and_none_where_there_is_none`. Built to decision 3's recommendation (accept as composed); **the owner has not confirmed it.**

### Implementation for User Story 3

- [x] T028 [US3] Implement in `crates/tervin-app/src/work.rs`: Orbit rows from 018's reader mapped 1:1 from `QuestionRecord` (contracts/orbit-cli.md), the `decide` call through `tervin_core::binaries::spawn_name` before the record, `question_list` (pure fn plus command) built by the same row function as `SpecDetail.questions`. Make T026 pass. Done 2026-12-18 as `orbit::decide` (in `orbit.rs`, not `work.rs`, because the run record and the permit gate live there), reached through `question_resolve` with source `orbit`. `question_list` was not built: `orbit_runs` already carries each run's pending questions.
- [x] T029 [US3] Register `work::question_list` in `crates/tervin-app/src/lib.rs`, add `questionList` to `ui/src/lib/api.ts`, call it from `ui/src/surfaces/board/useBoard.ts` on surface open (no timer), draw the Decided section in `ui/src/surfaces/specs/SpecFiles.tsx`, add new sentences to `ui/src/components/empty.dom.test.tsx` `SITES`, update the 032 line in `docs/superpowers/TODO.md`. One commit with T028. Make T027 pass. **Built 2026-12-22** as `SpecDetail.decided` (`decided_rows` in `work.rs`, `Feature::settled` in `speckit.rs`) and the Decided section of `SpecFiles.tsx`; `a_spec_lists_every_decision_on_record_and_says_when_its_question_was_reworded`, `a_feature_lists_an_answer_as_decided_only_once_its_file_holds_it`. Built to decision 3's recommendation (accept as composed); **the owner has not confirmed it.** `question_list` is not built and not needed: the pending rows come from `orbit_runs`. The row has no control to open the Task (`go`): it names the Task's key. No empty state, so nothing for `SITES`. Not opened in a running window.

---

## Phase 6: User Story 4 - A Clarify run fills the same rows (P2)

**Starts after**: 018 FR-004 (`LaunchDraft.purpose`, `work.rs:3375` has none today) and 002's routing.

**Independent Test**: `cargo test -p tervin-app --test decisions -- clarify` (quickstart.md, US4).

- [x] T030 [US4] Write a plan and request an adversarial Codex review for `LaunchDraft.purpose = "clarify"` (an IPC shape change) and the read-only launch it implies per host (write tools refused, or the Thread drawn "observed"). **Built 2026-12-23 on a recommendation the owner has not confirmed: a Clarify has no Task**, so `LaunchDraft` and `LaunchPurpose` are unchanged and two commands carry it, `clarify_sheet` and `clarify_run`. Plan `specs/clarify-849/plan.md`, the one review `specs/clarify-849/review-round1.md`. Only Claude Code and Codex are offered, each held as a Grill holds it; any other profile is refused with the reason.

### Tests for User Story 4

- [x] T031 [P] [US4] Add to `crates/tervin-app/tests/decisions.rs` a fake ACP agent over a real pipe, modelled on the one `crates/agent-runtime/tests/acp_session.rs` writes (`fake_acp_agent.py`, `:322` at HEAD, `:332` in the working tree), answering canned JSON per contracts/clarify-output.md: `a_clarify_thread_s_three_questions_become_three_clarify_rows` (options and the recommended one in `detail`); `prose_from_a_clarify_thread_makes_one_raw_row_and_no_question`; `six_clarify_questions_are_all_kept_and_the_row_says_spec_kit_asks_five`; `a_clarify_thread_leaves_the_worktree_and_specs_byte_identical`; `the_clarify_prompt_is_in_the_launch_modal_before_any_send`. Return early with the reason when Python is absent. **Built 2026-12-23** in `crates/tervin-app/tests/clarify.rs` under these five names and more, with a stand-in `claude` and `codex app-server` over real pipes instead of an ACP agent, because Clarify refuses an ACP one. The rows need no `source` or `detail` column: a question is read again from its Thread's last message, and only an answer is stored. The byte-identical test holds Tervin's half; no stand-in tries to write. No real agent was asked.
- [x] T032 [P] [US4] Add to `ui/src/surfaces/specs/specs.files.dom.test.tsx`: "Clarify this spec" appears only on a spec-kit feature and opens the launch modal rather than sending. **Built 2026-12-23**: `is_offered_only_on_a_spec_kit_feature_and_opens_the_sheet_instead_of_sending`.

### Implementation for User Story 4

- [x] T033 [US4] Implement in `crates/tervin-app/src/work.rs`: the clarify prompt (naming `spec.md`, the installed skill's rules and the JSON shape, and the one-at-a-time departure), the third `purpose` value, and the reader turning the last assistant message into `clarify` rows or one raw row. Make T031 pass. **Built 2026-12-23** in `crates/tervin-app/src/clarify.rs`, with no third `purpose` (T030).
- [x] T034 [US4] Add "Clarify this spec" to `ui/src/surfaces/specs/SpecFiles.tsx` and `ui/src/surfaces/specs/useSpecs.ts` through the existing launch modal, any new sentence to `ui/src/components/empty.dom.test.tsx` `SITES`, `api.ts` shape changes, and update the 032 line in `docs/superpowers/TODO.md`. One commit with T033. Make T032 pass. **Built 2026-12-23** with a sheet in the feature's panel (`design/tervin/Clarify.tsx`, `useClarify.ts`) and not the launch modal, which previews a Task. No new empty state, so nothing for `SITES`. Not opened in a running window.

---

## Phase 7: User Story 5 - Utopia's, Stint's and the hosts' rows in the one shape (P3)

**Starts after**: 024 US1 (Utopia), 025 US3 (Stint), 003 FR-010 and 027 US2 (`question.asked`). None exists in the tree; each sub-part ships when its producer does.

**Independent Test**: one assertion per producer (spec US5).

### Tests for User Story 5

- [x] T035 [P] [US5] In 024's `utopia_panel.rs` (path unverified until 024 lands) add `a_resolved_utopia_fact_writes_one_utopia_decision`. **Closed, not wanted: Utopia (024) and Stint (025) are closed as not wanted (owner, SPEC-DECISIONS).**
- [x] T036 [P] [US5] In 025 US3's dom test (file unverified until 025 lands) add `the_stint_resolve_fills_the_pane_and_calls_no_decision_command` (no carriage return in the filled text; `questionResolve` never called; owner decision 1). **Closed, not wanted: Utopia (024) and Stint (025) are closed as not wanted (owner, SPEC-DECISIONS).**
- [x] T037 [P] [US5] **Done 2026-12-31** in `crates/tervin-app/tests/agent_questions.rs`, through a real launch and the scripted Muse on a pipe. Differs in one point: an agent's question is **not** in the three open counts, as an Orbit run's is not, because those stop an approval and a launch and it can stop neither; `an_agents_question_leaves_the_three_open_counts_as_they_are` holds that (`specs/agent-questions-032/plan.md`). As written: Add to `crates/tervin-app/tests/decisions.rs` `a_hosts_question_asked_is_one_row_tagged_with_its_runtime_and_one_agent_decision` (the decision written only after the adapter reports the reply sent; the row closes on `question.answered`); add agent questions (Utopia's part is not wanted) to `the_three_open_counts_are_one_number`.

### Implementation for User Story 5

- [x] T038 [US5] **Done 2026-12-31** in `crates/tervin-app/src/agent_questions.rs`, for Muse, the only runtime whose adapter delivers an answer. The rows are the cards in Agents and the agent's pane; there is no `OpenQuestion.tsx`. As written: Implement the `agent` source (the `utopia` one is not wanted) in `crates/tervin-app/src/work.rs` (rows, `question_ref` per data-model.md, `question_resolve` arms handing the agent answer to the adapter reply 003/027 own). Make T037 pass.
- [x] T039 [US5] Draw Utopia, Stint and agent rows through `ui/src/components/OpenQuestion.tsx`, with Stint's Resolve filling `stint answer <task> <Qn> <letter>` into the focused pane with no carriage return; update `ui/src/components/empty.dom.test.tsx` `SITES` for new sentences and the 032 line in `docs/superpowers/TODO.md`. Make T036 pass. **Closed, not wanted: Utopia (024) and Stint (025) are closed as not wanted (owner, SPEC-DECISIONS).** The agent rows it names go with T038.

---

## Phase 8: Polish and cross-cutting

- [x] T040 Request `/codex:adversarial-review` of each story's implementation diff before it merges (Constitution workflow 4), and read the actual diff and every new file yourself; agreement is not proof. Done 2026-12-18 as one review of the built diff (owner 2026-12-10), recorded in `specs/feat-decisions-032/review-round1.md`; its four P2s are fixed.
- [ ] T041 Run the NUL-byte sweep from `CLAUDE.md` under `bash` over the tree, then `cargo fmt`, `cargo clippy`, `pnpm exec vitest run --maxWorkers=4`, `cargo test --workspace --no-fail-fast`, `pnpm lint`, `pnpm typecheck`; compare with T001's baseline and report the counts (SC-004). **DEFERRED: the coordinating session runs the gates on the merged tree; this branch ran the whole vitest, the tervin-work and tervin-app crates, lint, typecheck and clippy.**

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

## Seen with a real Claude (2026-12-29, 2.1.358, Haiku, one turn)

`a_real_claude_s_clarify_is_read_into_questions`: four questions read into rows, and no file changed. A fifth quoted the spec's own `[NEEDS CLARIFICATION: ...]` marker; the marker is a row of its own already, so that one is kept as written and not listed. In a run whose hook program was broken every read was refused, and Claude said so and asked nothing. #849.
