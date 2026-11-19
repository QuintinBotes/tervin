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

**Round 2.** Both parts were NO-GO in round 1 (`reviews/board-schema-round1.md`,
`reviews/ipc-round1.md`). Every finding is answered below, mostly by narrowing: the backfill, the
numbered step and the launch prompt's `Decisions:` list are taken out rather than given more
machinery. The dispositions are listed after Part I.

### Part S: the board schema and the store

1. **No `UPGRADES` entry; the `decisions` table in the batch; `SCHEMA_VERSION` rises** to the next
   free number at merge time (6 on this branch, `crates/tervin-work/src/store.rs:56`). A new table
   is what the batch exists for, and a file stamped below the new number reaches the batch
   (`store.rs:703`), so no step is needed (012 plan.md A2 item 1 states the same mechanism). The
   table is data-model.md's, with its three indexes, the unique one `decisions_question ON
   decisions(project_root, source, question_ref)`, beside `verdicts`, outside the Ledger's seal for
   ruling AF's reason. With no step there is no shape that only this branch's step writes, so two
   branches raising the stamp in parallel cannot leave a file missing this table: whichever number
   the merge gives it, a file below it runs the batch. The one shape a development build of this
   branch could write that the other order would mishandle is a shared `paths::board_db()` stamped
   6 by it; no build of this branch is launched against that file (the tests open temporary files
   only, and this session drives no window).
2. **No backfill** (plan open question 5, answered by removing it). `spec_questions.resolution`
   keeps every answer a build before this one wrote, whoever wrote it, and stays a source the read
   draws an answer from (Part I item 2). The record starts with the first Resolve this build takes.
   Round 1 showed the predicate that would have told a person's answer from a file's
   (`resolved_at <> created_at`) cannot be made exact on every row an older build could have
   written, and that a window of an older build left open across the upgrade writes the old
   column after any backfill has run. Reading the column as an answer covers both: nothing drawn
   before is lost, and nothing is attributed to a person that the row cannot show a person chose.
3. **012's three shortcuts stay, their comments corrected, and why.** `roles.tools` is a column on
   a table that already exists, so only a numbered step can add it, and a step's number is exactly
   what two branches building in parallel cannot both own (round 1, Q2). The runtime shape checks
   (`save_role` adds the column, `role_from_row` reads a missing one as all six,
   `holds_board_rules` reads a missing table as no rules; `store.rs:2208`, `:3730`, `:3377-3388`)
   hold under any merge order, so this change does not take them out; it corrects their comments,
   which say the stamp stays at 5, and the two ARCHITECTURE.md paragraphs that say the same
   (`docs/ARCHITECTURE.md:233-236`, `:246-248`). 012's fixture `a_file_before_the_tools_step`
   writes `user_version = 5`, which is the file it names, and the comment on
   `a_board_file_stamped_before_board_rules_still_moves_its_cards`
   (`crates/tervin-work/tests/board_rule_cascade.rs:533`) says what the case now is.
4. **No `spec_questions.source`, `.detail` or `.task_id`** (a narrowing of FR-001, T004, T005 and
   data-model.md, which say so in the same commit). Nothing in US1 writes or reads them; they
   arrive with the story that writes them, as that story's own step.
5. **`WorkError::AlreadyDecided { at: Timestamp }`.**
6. **`Store::record_decision(&Decision, take_approval_off: bool, at) -> Result<()>`.** One
   `Immediate` transaction, `refuse_a_later_stamp` first (`store.rs:3368`); a plain `INSERT INTO
   decisions` (never `OR REPLACE`, never `ON CONFLICT(...) DO UPDATE`); then, when
   `take_approval_off`, the `UPDATE specs SET status = 'clarifying', spec_hash = NULL, updated_at`
   that `invalidate_approval` runs (`store.rs:1303-1316`) **on `decision.spec_id`**, the only Spec
   it can name: `take_approval_off` with no `spec_id` is `WorkError::Invalid`, and an update that
   changes no row is `SpecNotFound`, each rolling the insert back. A unique violation reads the
   row on the question key inside the transaction: found, `AlreadyDecided { at: its created_at }`;
   not found (the minted id collided with another question's row), the original error. The insert
   precedes the update, so a refused answer takes no approval off.
7. **Reads**: `Store::question(id)`; `Store::decision(project_root, source, question_ref)`;
   `Store::decisions_for_spec(&SpecId)` in `created_at, rowid` order; `Store::questions` orders by
   `created_at, rowid`, so the row a text maps to is the same on every read. `Store::resolve_question`
   is removed: nothing writes `spec_questions.resolution` on a Resolve any more.
8. **Model**: `DecisionSource` (seven arms, kebab-case words) and `Decision`, as data-model.md, in
   `crates/tervin-work/src/model.rs`; a stored source word this build does not know is reported as
   `WorkError::Unreadable` (`unwire`, `store.rs:3425`), never read as another source.
9. **Tests first** (T003), on real files: the fresh-file test asserts the stamp is the last
   number and the table and its unique index exist;
   `a_board_written_at_schema_five_gains_the_record_and_keeps_every_answer_where_it_was` (a file
   stamped 5 with one board answer and one file answer and no `decisions`: opened, the table exists
   and is empty, both `spec_questions` rows are unchanged); `a_second_decision_on_one_question_is_
   refused_and_takes_no_approval_off`; `a_decision_on_a_spec_that_is_gone_writes_nothing`;
   `a_decision_with_no_spec_takes_no_approval_off_and_writes_nothing`;
   `a_decision_outlives_its_task_and_its_spec`; `a_minted_id_that_collides_is_not_reported_as_
   already_decided`; `a_source_word_this_build_does_not_know_is_reported_and_never_read_as_another`.
   T003's `a_question_answered_by_its_file_line_is_not_recorded_as_a_persons_decision` and
   `a_step_six_that_fails_partway_leaves_the_file_at_five` have no subject without a backfill or a
   step; the existing `a_failed_migration_leaves_no_tables_behind_to_be_stamped_current_later`
   already holds the batch and the stamp to one transaction.

### Part I: US1's IPC

1. **`question_resolve`** replaces `spec_resolve_question` (`crates/tervin-app/src/work.rs:1044`,
   registered at `crates/tervin-app/src/lib.rs:1240`) in `generate_handler!`, `ui/src/lib/api.ts:4987`
   and every caller, in one commit. Arguments: `source`, `questionRef`, `shownSha256`, `answer`; no
   `chosenOption` (no source US1 answers offers options). Under the existing `spec_operation` lock
   (`work.rs:333`), and **every check before the one write, with nothing written on any refusal**:
   1. `source` other than `tervin-spec`: `source_not_built`, "Answering a <word> question here is
      not built yet; spec NNN adds it." (001 `speckit-marker`, 018 `clarify` and `orbit`, 024
      `utopia`, 025 `stint`, 003 `agent`).
   2. trimmed `answer` empty: `empty_resolution`, today's sentence (`work.rs:2685-2691`).
   3. `Store::question(questionRef)` absent: `no_such_question`, today's sentence.
   4. `row(board, root, &question.spec_id)` (`work.rs:2314`): `no_such_spec` for another project's
      Spec, unchanged.
   5. `open_spec` (`work.rs:2332`); a snapshot with a read problem: `spec_unreadable`, "This Spec's
      file could not be read: <problem>. Nothing was recorded." (round 1, IPC Q1's second
      finding: a read failure is not a change).
   6. The questions as the Specs surface draws them (item 2), built **without minting**: the
      question is current only if that list holds a row whose id is `questionRef` and
      `spec_hash` of its text is `shownSha256`; otherwise `question_changed`, "This question changed
      after it was shown. Read it again."
   7. That row already answered: `already_decided`, "Decided at HH:MM. To change it, write the
      question again in the spec." where a decision or the old column holds the answer (its
      moment, in `chrono::Local`), or "Answered in the spec's file. To change it, write the question
      again in the spec." where the file's `resolution:` line does.
   8. `Store::record_decision` with `MoveActor::Person`, `take_approval_off = true`; its
      `AlreadyDecided { at }` (a second process that won the race) maps to item 7's first sentence.
   The reply is `QuestionResolved { decision: DecisionView, spec: Option<SpecDetail>,
   reread_problem: Option<String> }`: the Spec read again after the commit, or, where that read
   fails, `None` and why. The commit is never reported as a failure because a read after it failed
   (round 1, IPC Q3).
2. **One list of a Spec's questions** (`questions_for`, `work.rs:2203`), which every count reads.
   **A question is its text within its Spec**: two bullets with the same text are one question,
   drawn once, in the order of its first appearance, so there is no second occurrence a window could
   have drawn and a person could have meant (round 1, schema Q5 and IPC Q1). The row a text maps to
   is the first stored row with that text in `created_at, rowid` order; a minting read mints once
   per text. Each row's `resolution` is the decision's answer, else the file's `resolution:` line,
   else `spec_questions.resolution`; `resolved_at` is the decision's moment, or none for a file
   line, or the stored moment for the old column (round 1, IPC Q7's P3). New fields:
   `source: DecisionSource` (always `tervin-spec` here), `text_sha256` (`spec_hash` of the text, so
   the window never hashes), and `decision: Option<DecisionView { answer, decided_at }>`. Built
   with `mint: false`, a question the board has never seen takes the file's own `resolution:` line,
   as a minted row would (round 1, IPC Q4's first finding), and is only counted, never returned.
3. **One count, `Option<usize>`.** `SpecSummary.open_questions` (`work.rs:430`) and the new
   `TaskCard.open_questions` are `None` where the Spec's file could not be read and the number of
   unanswered rows of item 2's list otherwise; `findings_for` (`work.rs:3553`) blocks on the same
   rows. `None` is drawn as nothing: the Specs row shows the file's problem, which it already does.
   `ui/src/surfaces/specs/SpecFiles.tsx:230` reads it null-safe, and `ui/src/surfaces/graph/
   fleet.fixture.ts:130` is a fixture of the type.
4. **`TaskCard`** (`work.rs:564`, `api.ts:5275`) gains `open_questions: Option<usize>` and
   `spec_slug: Option<String>`, filled by `card` (`work.rs:2772`) for every command that returns a
   card, **under `spec_operation`**, taken once per call (in `list_tasks`, `work.rs:2858`, once for
   the whole board, memoised by `spec_id`), so a card's count is read from one file and one board
   state no Tervin writer can change between the two reads (round 1, IPC Q4's second finding). No
   `card` caller holds the lock already (checked: `create_task`, `update_task`, `move_task`,
   `archive_task`, `set_task_criteria`, `approve_plan`). A Task with no Spec is `Some(0)` and `None`.
5. **No `Decisions:` list in the launch prompt in this story** (round 1, IPC Q5). Which decisions
   belong in a prompt is a question about the document the agent receives, the Spec at the pinned
   base, and the modal can refresh a prompt under a collapsed disclosure; answering both is more
   than US1 needs. US1 scenario 4 and T006's launch-prompt test are deferred with that finding.
6. **The toast** says only what the reply shows: "Question resolved. N still open." or "Question
   resolved. Nothing is open." (no claim that Approve is available, round 1 IPC Q7), or, with no
   Spec read back, "Question resolved. The Spec could not be read again: <why>".
7. **Removed in the same commit**: `spec_resolve_question`, `resolve_spec_question`,
   `specResolveQuestion`, and the doc comments that name them (`crates/tervin-core/src/work.rs:125`,
   `crates/tervin-work/src/model.rs:104`, `crates/tervin-work/src/status.rs:338`, the module doc's
   path list at `work.rs:43`).
8. **Tests that change claim** (plan Findings 2): the resolve arm of `approval_interleaving`
   becomes `a_second_answer_arriving_inside_an_in_flight_approval_waits_and_is_refused`;
   `resolving_a_question_cannot_mutate_another_specs_review_state` becomes
   `resolving_a_question_takes_off_only_its_own_specs_approval`.

### Round 1 findings and what answers each

| Finding | Answer |
|---|---|
| Schema Q2 (P2): two parallel step 6 shapes | No step (Part S 1); no development build of this branch stamps the shared board file. |
| Schema Q3 (P2): equal timestamps defeat the backfill predicate | No backfill (Part S 2); the old column is read as an answer. |
| Schema Q5 (P2), IPC Q1 (P1): one text, two rows; occurrence lost | A question is its text: one row per text, deterministic, and only that row is answerable (Part I 1.6, 2). |
| Schema Q7 (P2): an older window writes the old column after the upgrade | The old column is read as an answer, and an answered row refuses a second answer (Part I 1.7, 2). |
| Schema Q7 (P2): `invalidate` can name another Spec | The update targets `decision.spec_id` only (Part S 6). |
| Schema Q7 (P3): a minted id collision read as already decided | Looked up on the question key; otherwise the original error (Part S 6). |
| Schema Q6 (P3): the three columns are still in FR-001 and data-model.md | Both say they are deferred, in the same commit. |
| IPC Q1 (P2): an unreadable file refused as changed | `spec_unreadable` (Part I 1.5). |
| IPC Q3 (P1): an error after the commit | The reply carries `spec: None` and why (Part I 1). |
| IPC Q4 (P2): the unseen-question count ignores the file's line | The non-minting list reads it (Part I 2). |
| IPC Q4 (P2): a lock-free card mixes two states; an unreadable count says 0 | The card reads under the lock; the count is `None` when unreadable (Part I 3, 4). |
| IPC Q5 (P1, P2): a refreshed preview sends an unseen decision; the filter reads another document | No `Decisions:` list in US1 (Part I 5). |
| IPC Q7 (P2): the toast claims Approve is available | It does not (Part I 6). |
| IPC Q7 (P3): a file-line answer carries the mint moment | `resolved_at` is none for a file line (Part I 2). |
