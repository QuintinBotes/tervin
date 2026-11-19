# Implementation Plan: Open questions and the decision record

**Branch**: `032-decisions` | **Date**: 2026-11-04 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/032-decisions/spec.md`, planned against the working
tree on `v3-p4-models` (HEAD `4a5c3a9` plus uncommitted changes; none of the files this plan
touches is modified in the working tree except `crates/agent-runtime/tests/acp_session.rs`, see
Findings 5).

## Summary

One `decisions` table in the board file records a person's answer to a question Tervin carries,
whatever produced the question. US1 replaces `spec_resolve_question` with `question_resolve`,
which binds the answer to the digest of the question text shown, writes one `decisions` row
instead of `spec_questions.resolution`, takes the Spec's approval off as today, and refuses a
second answer through the table's unique key. Board schema step 6 (`Upgrade::Shaped`) creates the
table, adds three `spec_questions` columns and backfills the board's own past answers. One
counting function feeds the Specs row, the Board card and the kebab sentence. US2 to US5 add
producers (spec-kit markers and the Save into `spec.md`, Orbit through `orbit decide`, a Clarify
Thread, Utopia, Stint and host `question.asked`), each of which depends on another spec landing
first. Only US1 is buildable on today's tree.

## Technical Context

**Language/Version**: Rust 1.82 MSRV (workspace), TypeScript with React 19 in `ui/`.

**Primary Dependencies**: `rusqlite` 0.40.1 bundled and `sha2` 0.11.0, both already in
`crates/tervin-work/Cargo.toml:20-23`; `chrono` (workspace, `Cargo.toml:43`); `block_engine::run::spec_hash`
(`crates/block-engine/src/run.rs:572`); `tervin_core::binaries` (`locate`, `spawn_name`,
`run_briefly`, `crates/tervin-core/src/binaries.rs:232, 282, 509`). No new dependency.

**Storage**: the board SQLite file opened by `tervin_work::Store::open` (`store.rs:547`),
`SCHEMA_VERSION` 5 (`store.rs:53`), steps in `UPGRADES` (`store.rs:126-245`).

**Testing**: `cargo test --workspace --no-fail-fast`; `pnpm exec vitest run --maxWorkers=4`;
`pnpm lint`; `pnpm typecheck`. Real temporary Git repositories and real files for every
`decisions.rs` case; real SQLite files for the migration; a fake `orbit` shell script on a
temporary PATH for US3 (Orbit is external and its fake is recorded from a real run first); the
real-pipe fake ACP agent for US4.

**Target Platform**: macOS (the only exercised platform, `CLAUDE.md` Status).

**Project Type**: desktop app (Tauri host in `crates/tervin-app`, React UI in `ui/src`).

**Performance Goals**: `task_list` stays one pass: the open-question count reads each distinct
Spec file once per call, not once per card (memoised by `spec_id` inside `list_tasks`,
`work.rs:2677`). No timer and no polling (US3 reads Orbit on surface open only).

**Constraints**: Constitution III (no write to `specs/` except Save; Orbit gets only the answer the
person typed, on stdin), IV (schema and IPC changes need a plan and an adversarial Codex review
before code), VII (one source list, one count function, one row component).

**Scale/Scope**: one table, three `spec_questions` columns, three IPC commands (one replaced),
one new UI component, one new Rust integration test file.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Verdict | How |
|---|---|---|
| I Honesty | Pass | D:1322's sub and D:1321's toast are replaced with true sentences (spec Design authority); an `Unproven` orbit draws no rows and is never "not installed"; a model-written question is tagged with its producer (FR-008); a Stint answer is not recorded as Tervin's. The backfill must not attribute a file-sourced answer to a person: Findings 1. |
| II Real thing | Pass | `decisions.rs` drives real files in a real temporary Git repository and asserts `git diff`; the migration test opens a real schema-5 file; US3's fake `orbit` is an external tool stand-in recorded from a real run; US4 uses the real-pipe fake ACP agent. |
| III Consent | Pass | Reads never write `specs/` (FR-006, US2 scenario 3); Save writes only the named lines and only on a digest match; the Stint fill writes no carriage return; the Clarify prompt is shown in the launch modal before any send; the launch `Decisions:` list is shown in the modal and the sent prompt is the shown one (Findings 6). |
| IV Gate integrity | Pass, gated | Schema step 6 and the IPC change (`question_resolve` replacing `spec_resolve_question`, `question_list`, `clarifications_write`, and US4's `LaunchDraft.purpose = "clarify"`) each get a written plan and an adversarial Codex review task before implementation (tasks T002, T019, T024, T030). An answer binds to `shown_sha256`. |
| V Out of process | Pass | Orbit only as a subprocess through `tervin_core::binaries` (FR-007); Tervin draws every row. |
| VI Host neutrality | Pass | The Clarify Thread is routed by 002; `source: agent` rows carry the runtime id, no crate below the adapter learns which host asked. |
| VII One list | Pass | `DecisionSource` in Rust with a TS mirror bound by `the_question_sources_the_row_draws_are_the_ones_the_record_stores`; one count function bound by `the_three_open_counts_are_one_number`; IPC pair moved in one commit under `ipc.registered.test.ts` and `exports.reachable.test.ts`. |
| VIII Smallest change | Pass | Reuses `spec_hash`, `invalidate_approval`, `MoveActor`, `add_column_if_missing`, `is_a_duplicate`, `Upgrade::Shaped`, `LaunchPreview.prompt`. No new module under `crates/*/src`; `question_list` lands with its first reader (research R4). |

Post-design re-check: unchanged. No violation needs the Complexity Tracking table.

## Dependencies on other specs

| Story | Needs first | Why |
|---|---|---|
| US1 | nothing | Works on `.tervin/specs` questions, which exist today. |
| US2 | 001 US1 (`crates/block-engine/src/speckit.rs`, a `specs` row per spec-kit feature, `SpecSummary.source`) | No spec-kit reader exists: `git grep "NEEDS CLARIFICATION" -- crates ui/src` finds only `ui/src/lib/docs.evidence.test.ts`. |
| US3 | 018 FR-001 (`crates/tervin-app/src/orbit.rs`, the Task launched for a run) | No `orbit.rs` in `crates/tervin-app/src/`. |
| US4 | 018 FR-004 (`LaunchDraft.purpose`), 002 routing | `LaunchDraft` (`work.rs:3375`) has no `purpose` field. |
| US5 | 024 US1, 025 US3, 003 FR-010, 027 US2 | `utopia_panel.rs`, Stint rows and `question.asked` do not exist in the tree. |

## Findings against the tree

1. **The backfill would attribute file answers to a person.** `questions_for` mints a row already
   resolved when the file carries a `resolution:` line, with `resolved_at` and `created_at` both
   `now` (`work.rs:2031-2038`). The spec's step 6 copies "every resolved `spec_questions` row" into
   `decisions` with actor person, which would record an answer nobody pressed Resolve for, against
   FR-002 and US4's own argument that a file line does not show who chose. Plan default (flagged as
   open question 5 for the adversarial review): backfill only rows with `resolved_at <> created_at`,
   which is the shape `resolve_question` (`store.rs:1283-1297`) leaves; keep `spec_questions.resolution`
   as the read's last fallback so every existing resolution is still drawn (SC-003).
2. **Two existing tests assume what US1 removes.** `a_question_resolution_cannot_finish_inside_an_in_flight_spec_approval`
   (`work.rs:4236-4238`, via `approval_interleaving(.., true)` at `:4128`) answers the same question
   twice ("Initial answer", then "Revised answer"); US1 scenario 3 refuses the second. And
   `resolving_a_question_cannot_mutate_another_specs_review_state`
   (`crates/tervin-app/tests/spec_paths_and_identity.rs:582-603`) pairs one Spec's id with another's
   question, which `question_resolve` (no `spec_id`, FR-003) cannot express. Both are rewritten in
   T009/T014 to the claims that remain true; neither is deleted.
3. **The toast has no action slot.** `pushNotice` takes one string (`ui/src/lib/store.ts:3828`).
   The sentence ships; "View" (D:1321) does not, because the reader is already on the Specs
   surface. Open question 6.
4. **The Board card has no deadline line yet.** `BoardCardView` (`ui/src/surfaces/board/useBoard.ts:81-109`)
   and the render (`BoardSurface.tsx:86-130`) draw no D:145 line, so the amber count line is new
   rather than sharing a slot. `PillState` already has `"clarifying"` (`ui/src/design/glow/Pill.tsx:47`).
5. **Line drift.** `fake_acp_agent.py` is written at `acp_session.rs:322` at HEAD and `:332` in the
   working tree (uncommitted edit); the spec cites `:313-322`. No design effect.
6. **The launch prompt is built twice.** `launch_prompt` (`work.rs:3768`) is called by
   `preview_launch` (`:3735`) and again by `attempt_launch` (`:3923`). The `Decisions:` list is
   read once at preview and carried on `PreparedLaunch` (`work.rs:3441`, beside `review_note`) so
   the prompt sent is the prompt shown.
7. **`question_resolve` names no Spec.** For `tervin-spec` the Spec is the one owning the
   `spec_questions` row named by `question_ref`; the project check is `row()` (`work.rs:2126`), so
   `refuse_another_projects_spec("resolve")` keeps its `no_such_spec` code.

## Open questions

Carried from the spec's "Decisions for the owner", each with the spec's default:

1. Stint's answers stay Stint's, no decision row (025 Decisions 1), against ruling 14.
   [NEEDS CLARIFICATION: overturn it and US5 writes a row with `source: "stint"` and no answer
   text when Stint's `sharpen.answered` arrives]. Default: no row.
2. A spec-kit answer counts as open until Save writes it into `spec.md`. Default: open until Save.
   Alternative: answered at Resolve.
3. Design gaps (answer field, source tag, Decided section, card amber count line, Save control) and
   two design-file defects (D:1322's sub, D:1321's toast). Default: accept as composed in the spec.
4. No Reopen: changing a decision is writing the question again. Default: no Reopen control.

Raised by this plan:

5. Backfill scope (Findings 1). Default: only board-answered rows (`resolved_at <> created_at`).
6. Toast action "View" (Findings 3). Default: sentence only, no action.

## Project Structure

### Documentation (this feature)

```text
specs/032-decisions/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── ipc.md
│   ├── speckit-clarifications.md
│   ├── orbit-cli.md
│   └── clarify-output.md
└── tasks.md
```

### Source Code (repository root)

```text
crates/tervin-work/src/model.rs       Decision, DecisionSource; SpecQuestion gains source, detail, task_id
crates/tervin-work/src/store.rs       step 6, batch, record_decision, decisions_for, question, WorkError::AlreadyDecided
crates/tervin-work/src/lib.rs         re-exports
crates/tervin-app/src/work.rs         question rows, one open count, question_resolve, TaskCard fields,
                                      launch Decisions list, question_list (US3), clarifications_write (US2)
crates/tervin-app/src/lib.rs          generate_handler! entries
crates/tervin-app/tests/decisions.rs  new integration test file
ui/src/lib/api.ts                     wrappers, types, DECISION_SOURCES
ui/src/lib/decisions.sources.test.ts  new mirror test
ui/src/components/OpenQuestion.tsx    the one row component
ui/src/surfaces/specs/                SpecFiles.tsx, useSpecs.ts and their tests
ui/src/surfaces/board/                useBoard.ts, BoardSurface.tsx and their tests
ui/src/components/empty.dom.test.tsx  SURFACES entry for OpenQuestion.tsx, SITES rows for new sentences
docs/ARCHITECTURE.md                  "A Spec has five states" section (:172)
docs/superpowers/TODO.md              factory section line
```

**Structure Decision**: the record and its migration live in `tervin-work` (the board's rows,
`lib.rs:1-21`); everything that reads files, runs `orbit` or speaks IPC lives in
`tervin-app/src/work.rs`, the module that already owns `spec_*` and `task_*`. No new module
under `crates/*/src`, so `docs.cratemap.test.ts` is unaffected (FR-009).

## Complexity Tracking

None.

## Protected surfaces (2026-11-19, read at `9ca8a96a`)

Only US1 is buildable: `crates/block-engine/src/speckit.rs` (001), `crates/tervin-app/src/orbit.rs`
(018), `LaunchDraft.purpose` (018 FR-004), Utopia (024) and Stint's rows (025) are not in the tree.
So this section plans two protected surfaces, the board schema and US1's IPC; the reviews owed by
T019 (`clarifications_write`), T024 (`question_list`, `orbit decide`) and T030 (`purpose =
"clarify"`) wait for the producer specs, because a plan for a reader that does not exist would be a
review of a guess. Line numbers are `9ca8a96a`'s.

### Part S: the board schema step and the store

1. **The number.** The next free `SCHEMA_VERSION` at merge time: 6 on this branch, whose base is
   at 5 (`crates/tervin-work/src/store.rs:56`). Spec 001 also plans a board step in parallel; this
   one is never shared with it. If 001 lands first, this entry is renumbered 7 and nothing inside
   it changes, because every statement in it is true of a file that already holds what it installs
   (below). No build from this branch is launched against the shared `paths::board_db()`: the
   tests open temporary files only, so no file on this machine is stamped 6 by this branch.
2. **One `UPGRADES` entry, `Upgrade::Shaped(add_decisions)`**, written also into the batch so a
   fresh file is created holding it (`store.rs:778`), in this order:
   - **012's `roles.tools`, numbered here.** `add_column_if_missing(conn, "roles", "tools",
     "TEXT NOT NULL DEFAULT '<ROLE_TOOLS_DEFAULT>'")`. 012 put `tools` and `board_rules` in the
     batch under the development stamp with three `shortcut:` lines to remove "once the step is
     numbered and the stamp rises" (`store.rs:2208`, `:3379-3388`, `:3730-3734`). This step raises
     the stamp, so a file an earlier build stamped 5 now reaches the batch, which creates
     `board_rules` whole (`CREATE TABLE IF NOT EXISTS`, no step needed, as 012 plan.md A2 item 1
     said), and reaches this line, which gives `roles` the column with all six as its default,
     the meaning 012's reader already gives a missing column. The three shortcuts are removed:
     `holds_board_rules` and its call in `rules_of`; `save_role`'s `add_column_if_missing`;
     `role_from_row`'s `InvalidColumnName` arm. 012's fixtures that make "a file an earlier build
     stamped 5" (`a_file_before_the_tools_step`, `store.rs` tests; `a_board_file_stamped_before_
     board_rules_still_moves_its_cards`, `crates/tervin-work/tests/board_rule_cascade.rs:533`)
     today drop the column or table and leave the stamp at `SCHEMA_VERSION`; they also write
     `user_version = 5`, which is the file they describe, and the cascade test additionally asserts
     the table exists after the open. If 001 lands first and numbers 012's step itself, this line
     finds the column and adds nothing.
   - `CREATE TABLE IF NOT EXISTS spec_questions` at its schema-5 shape, for the reason step 5
     repeats `roles` (`store.rs:172-181`): a step runs before the batch.
   - `CREATE TABLE IF NOT EXISTS decisions` exactly as data-model.md, and its three indexes, the
     unique one `decisions_question ON decisions(project_root, source, question_ref)`. Created by
     the step as well as the batch because the backfill below writes it, and "a step may not
     depend on a table the batch creates in the same commit" (`store.rs:772-775`).
   - **No `spec_questions.source`, `.detail` or `.task_id` in this step** (a narrowing of T004
     and T005). Nothing in US1 writes or reads them: every row US1 knows is a `.tervin/specs`
     question, so its source is a constant, and options, a run's Task and evidence arrive with
     US3 and US4, whose readers are not in the tree. They arrive in the step of the story that
     writes them.
   - **The backfill (plan open question 5), board answers only.** For every `spec_questions`
     row with `resolution IS NOT NULL AND resolved_at IS NOT NULL AND resolved_at <> created_at`,
     joined to its `specs` row: one `decisions` row with `id = mint_id("dec")`, `project_root =
     specs.project_root`, `source = 'tervin-spec'`, `question_ref = spec_questions.id`,
     `question = text`, `question_sha256 = spec_hash(text)` computed in Rust with `sha2` (the
     crate already depends on it, `crates/tervin-work/Cargo.toml:16-20`; `block_engine::run::
     spec_hash` is lowercase hex SHA-256 of the UTF-8 bytes), `answer = resolution`, `spec_id`,
     `actor_kind = 'person'`, `actor_name = ''`, `created_at = resolved_at`, every other column
     NULL or its default; inserted only `WHERE NOT EXISTS` a row on the unique key. Why that
     predicate: `questions_for` mints a row already answered from a file's `resolution:` line with
     `created_at` and `resolved_at` both `now` (`crates/tervin-app/src/work.rs:2221-2228`), and
     `resolve_question` is the only other writer of `resolved_at` (`store.rs:1377-1390`), with a
     later instant, and timestamps are stored as `to_rfc3339()` at nanosecond precision
     (`store.rs:3483`), so equality is the file's answer and inequality is a person's Resolve.
     Copying the first kind would record a decision nobody made. A file answer that a person then
     answered again on the board has a later `resolved_at` and is backfilled with the person's
     answer, which is what they pressed. `spec_questions.resolution` and `resolved_at` are left as
     they are, and stay the read's last fallback (Part I item 2), so every answer drawn before the
     step is drawn after it.
3. **The batch** gains the same `decisions` table and indexes, beside `verdicts`, with a comment
   that it is outside the Ledger's seal for ruling AF's reason.
4. **`WorkError::AlreadyDecided { at: Timestamp }`.**
5. **`Store::record_decision(&Decision, invalidate: Option<&SpecId>, at) -> Result<()>`**: one
   `Immediate` transaction, `refuse_a_later_stamp` first (`store.rs:3368`), a plain `INSERT INTO
   decisions` (never `OR REPLACE`, never `ON CONFLICT(...) DO UPDATE`, `store.rs:3440-3481`), then,
   where `invalidate` names a Spec, the same `UPDATE specs SET status = 'clarifying', spec_hash =
   NULL, updated_at = ?` `invalidate_approval` runs (`store.rs:1303-1316`), refusing
   `SpecNotFound` when it changes no row; commit. A unique violation (`is_a_duplicate`) reads the
   existing row's `created_at` inside the same transaction and returns `AlreadyDecided { at }`
   with nothing written: the insert precedes the update, so a refused second answer cannot take an
   approval off. Today the two writes are two statements in the opposite order
   (`work.rs:2707-2714`).
6. **Reads**: `Store::question(id) -> Option<SpecQuestion>`; `Store::decision(project_root,
   source, question_ref) -> Option<Decision>`; `Store::decisions_for_spec(&SpecId) ->
   Vec<Decision>` in `created_at` order. No `decisions_for_task`: nothing in US1 writes
   `decisions.task_id`.
7. **Model** (`crates/tervin-work/src/model.rs`): `DecisionSource`, seven arms, kebab-case wire
   words (data-model.md), and `Decision` as data-model.md with `actor: MoveActor`; a stored source
   word this build does not know is reported as `WorkError::Unreadable`, as a glyph is
   (`unwire`, `store.rs:3425`), never read as another source. `SpecQuestion` is unchanged.
8. **Tests first** (T003), each against a real file: a schema-5 file built by a real fresh store
   then given `user_version = 5` and the decisions table dropped, holding one board-answered and
   one file-answered question; `a_board_written_at_schema_five_keeps_every_board_answer_as_one_
   decision`, `a_question_answered_by_its_file_line_is_not_recorded_as_a_persons_decision`,
   `a_step_six_that_fails_partway_leaves_the_file_at_five` (the pattern of
   `a_failed_migration_leaves_no_tables_behind_to_be_stamped_current_later`),
   `a_second_decision_on_one_question_is_refused_and_takes_no_approval_off`,
   `a_decision_outlives_its_task_and_its_spec`, and the fresh-file stamp test asserting the new
   version; plus 012's three fixtures moved to `user_version = 5` as item 2 says.

### Part I: US1's IPC

1. **`question_resolve`** replaces `spec_resolve_question` (`work.rs:1044`, registered at
   `crates/tervin-app/src/lib.rs:1240`) in `generate_handler!`, `ui/src/lib/api.ts:4987` and every
   caller, in one commit. Arguments: `source: DecisionSource`, `questionRef: string`,
   `shownSha256: string`, `answer: string`. **No `chosenOption` in US1** (a narrowing of
   contracts/ipc.md): a `.tervin/specs` question offers no options, so the field would be input
   nothing checks; it arrives with the story that offers options. Order, under the existing
   `spec_operation` lock (`work.rs:333`), each refusal writing nothing:
   1. `source` other than `tervin-spec` → `source_not_built`, "Answering a <tag> question here is
      not built yet; spec NNN adds it." (001 for `speckit-marker`, 018 for `clarify` and `orbit`,
      024 `utopia`, 025 `stint`, 003 `agent`).
   2. trimmed `answer` empty → `empty_resolution`, today's sentence (`work.rs:2685-2691`).
   3. `Store::question(questionRef)` absent → `no_such_question`, today's sentence.
   4. `row(board, root, &question.spec_id)` (`work.rs:2314`) → `no_such_spec` for another
      project's Spec, unchanged.
   5. `open_spec` (`work.rs:2332`) and parse; the question is current only if a parsed question's
      text equals the row's text **and** `spec_hash(row.text) == shownSha256`; otherwise
      `question_changed`, "This question changed after it was shown. Read it again." (A row's
      text is fixed at mint, `questions_for` matches rows by text, so an edit to the question on
      disk leaves the row's text absent from the file.)
   6. `record_decision` with `MoveActor::Person`, `invalidate = Some(spec_id)`, `chosen_option`,
      `task_id`, `foreign_id`, `written_to_file_at` NULL, `unblocks` `[]`; `AlreadyDecided { at }`
      → `already_decided`, "Decided at HH:MM. To change it, write the question again in the
      spec." with `at` in `chrono::Local`.
   Answer: `QuestionResolved { decision: DecisionView, still_open: usize, spec: SpecDetail }`, the
   Spec read again under the same lock (`read_spec_locked`); `still_open` is
   `spec.summary.open_questions`. `spec` is not optional in US1: every source US1 answers has one.
2. **`SpecQuestionView`** (`work.rs:474`) gains `source: DecisionSource` (always `tervin-spec` in
   US1), `text_sha256: String` (`spec_hash(text)`, so the UI never hashes) and `decision:
   Option<DecisionView>`, where `DecisionView { answer, decided_at }` (narrowed from data-model.md:
   the other four fields belong to US2 and US3). `resolution` reads the decision's answer, then the
   file's `resolution:` line, then `spec_questions.resolution`; `resolved_at` reads the decision's
   `created_at`, then the stored column. `questions_for` (`work.rs:2203`) reads
   `decisions_for_spec` once per call.
3. **One count.** `fn open_questions(views: &[SpecQuestionView]) -> usize` is the only count:
   `summarise` (`work.rs:2295`), the blocking findings in `findings_for` (`work.rs:3553`) and the
   card read it. `questions_for` gains a `mint: bool`: the Specs reads mint a row for a question
   the board has not seen (today's behaviour, under the lock); the card's read does not mint and
   takes no lock (it writes nothing, so it cannot deadlock a caller that holds the lock or race a
   mint), and counts an unseen question as open, which it is.
4. **`TaskCard`** (`work.rs:564`, `api.ts:5275`) gains `open_questions: usize` and `spec_slug:
   Option<String>`, filled by `card` (`work.rs:2772`) for every command that returns a card, from
   the Task's Spec through `open_spec` and item 3's read; `list_tasks` (`work.rs:2858`) memoises
   by `spec_id` so a board reads each Spec's file once per call. A Task with no Spec has 0 and
   `None`. A Spec whose file cannot be read counts 0: the card then draws nothing, which is an
   absence rather than a sentence saying nothing is open, and the Specs surface carries the
   file's problem.
5. **The launch prompt's `Decisions:` list** (US1 scenario 4). `preview_launch` (`work.rs:4073`)
   reads `decisions_for_spec(task.spec_id)` once, keeps those whose question is still among the
   questions parsed from the Spec's file at preview (the file decides which questions exist, the
   rule `questions_for` follows; a decision whose question was rewritten is history, and sending
   it would hand the agent an answer the person replaced), and carries the lines on
   `PreparedLaunch` (`work.rs:3999`) beside `review_note`; `launch_prompt` (`work.rs:4409`)
   appends `\nDecisions:\n- <question> -> <answer>` per decision, in `created_at` order, and
   nothing when there are none. `attempt_launch` rebuilds the prompt from the carried lines
   (`work.rs:4701`), so the prompt sent is the one shown in the modal, and a decision recorded
   after the preview is not in it. Only the question and the answer cross, both of which the
   person wrote or answered on screen; no other file content. This is the only new file read
   on the launch path, and it reads the Spec through the same `open_spec` door every Spec route
   takes.
6. **Removed in the same commit**: `spec_resolve_question`, `resolve_spec_question`,
   `specResolveQuestion`; the four doc comments that name them (`crates/tervin-core/src/work.rs:125`,
   `crates/tervin-work/src/model.rs:104`, `crates/tervin-work/src/status.rs:338`, the module
   doc's path list, `work.rs:43`) name `question_resolve`.
7. **Tests that change claim** (plan Findings 2): the resolve arm of `approval_interleaving`
   becomes `a_second_answer_arriving_inside_an_in_flight_approval_waits_and_is_refused`;
   `resolving_a_question_cannot_mutate_another_specs_review_state` becomes
   `resolving_a_question_takes_off_only_its_own_specs_approval`.
