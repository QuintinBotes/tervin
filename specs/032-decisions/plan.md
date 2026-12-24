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

**Round 3, the last.** Round 1 (`reviews/*-round1.md`) and round 2 (`reviews/*-round2.md`) were
NO-GO on both parts. Each round has been answered by narrowing rather than by mechanism, and round 3
narrows again: no schema number is claimed at all, the old answers are drawn exactly as before with
a person's decision on top, a question written twice cannot be answered here, and the Board card's
count is deferred with the launch prompt's list. What round 3 still cannot close is listed at the
end of Part I as filed residuals, each older than 032.

### Part S: the board schema and the store (round 3)

1. **No `SCHEMA_VERSION` change and no `UPGRADES` entry.** The `decisions` table, with
   data-model.md's three indexes and the unique key `decisions_question ON decisions(project_root,
   source, question_ref)`, is in the batch (`crates/tervin-work/src/store.rs:778`), so a fresh file
   holds it; and **the one write that needs it creates it where it is missing**, inside its own
   transaction, from the same statement text, the pattern spec 012 uses for `roles.tools`
   (`save_role`, `store.rs:2208`). Reads find no table as no decisions, the pattern of
   `holds_board_rules` (`store.rs:3377-3388`). Round 2 showed that a stamp is a number two branches
   building in parallel both write (Q1, Q2: a board stamped 6 by spec 001's development build has
   `speckit_tasks` and no `decisions`, and a build of this branch at 6 would skip the batch); a
   table this build creates when it first needs it does not depend on the stamp at all, so every
   file, whoever stamped it, works. The two checks carry `shortcut:` comments: they are removed by
   whichever spec lands the next numbered step, whose stamp rise sends every file below it through
   the batch. CLAUDE.md's "at schema 5" stays true.
2. **No backfill**, as round 2: `spec_questions.resolution` keeps every answer an older build wrote
   and the read draws it (Part I item 2).
3. **012's three shortcuts are untouched**: with no stamp change their comments stay true.
4. **No `spec_questions.source`, `.detail` or `.task_id`**, as round 2.
5. **`WorkError::AlreadyDecided { at: Timestamp }`.**
6. **`Store::record_decision(&Decision, at) -> Result<()>`**, one `Immediate` transaction:
   `refuse_a_later_stamp` (`store.rs:3368`); create the table where missing (item 1); for a
   `tervin-spec` decision, the `spec_questions` row named by `question_ref` must exist and belong to
   `decision.spec_id`, else `WorkError::Invalid` (round 2, schema Q4: the Spec whose approval comes
   off is the question's own, checked where it is written); a plain `INSERT` (never `OR REPLACE`,
   never `ON CONFLICT(...) DO UPDATE`); then, **whenever `decision.spec_id` is set**, the `UPDATE
   specs SET status = 'clarifying', spec_hash = NULL, updated_at` that `invalidate_approval` runs
   (`store.rs:1303-1316`) on that Spec, `SpecNotFound` when it changes no row. There is no flag to
   skip it: an answer to a Spec's question changes what the Spec says (round 2, schema Q4). A unique
   violation reads the row on the question key: found, `AlreadyDecided { at: its created_at }`; not
   found (an id collision), the original error. Any error rolls the whole transaction back.
7. **Reads**: `Store::question(id)`; `Store::decision(project_root, source, question_ref)`;
   `Store::decisions_for_spec(&SpecId)` in `created_at, rowid` order; `Store::questions` ordered
   `created_at, rowid`. `Store::resolve_question` is removed.
8. **Model**: `DecisionSource` and `Decision` (`crates/tervin-work/src/model.rs`); an unknown stored
   source word is `WorkError::Unreadable`.
9. **Tests first** (T003), on real files: `a_fresh_board_holds_the_decision_record_and_its_key`;
   `a_board_an_earlier_build_wrote_keeps_every_answer_and_gains_the_record_on_its_first_decision`
   (a file whose `decisions` table is dropped, holding a board answer and a file answer: reads
   find no decisions and change nothing, the first `record_decision` creates the table, the
   stamp is unchanged); `a_second_decision_on_one_question_is_refused_and_takes_no_approval_off`;
   `a_decision_on_a_spec_that_is_gone_writes_nothing`;
   `a_decision_for_another_specs_question_takes_no_approval_off_and_writes_nothing`;
   `a_decision_outlives_its_task_and_its_spec`; `a_minted_id_that_collides_is_not_reported_as_
   already_decided`; `a_source_word_this_build_does_not_know_is_reported_and_never_read_as_another`.

### Part I: US1's IPC (round 3)

Round 2 was NO-GO (`reviews/ipc-round2.md`). Round 3 narrows again: the Board card's count, and
with it every change to `TaskCard` and every new lock on a board read, is taken out of this story;
two bullets with one text are no longer folded into one question, and such a question cannot be
answered here at all.

1. **`question_resolve`** replaces `spec_resolve_question` (`crates/tervin-app/src/work.rs:1044`,
   registered at `crates/tervin-app/src/lib.rs:1240`) in `generate_handler!`, `ui/src/lib/api.ts:4987`
   and every caller, in one commit. Arguments: `source`, `questionRef`, `shownSha256`, `answer`; no
   `chosenOption`. Under the existing `spec_operation` lock (`work.rs:333`), every check before the
   one write, nothing written on any refusal:
   1. `source` other than `tervin-spec`: `source_not_built`, "Answering <a/an> <word> question
      here is not built yet; spec NNN adds it."
   2. trimmed `answer` empty: `empty_resolution`, today's sentence (`work.rs:2685-2691`).
   3. `Store::question(questionRef)` absent: `no_such_question`, today's sentence.
   4. `row(board, root, &question.spec_id)` (`work.rs:2314`): `no_such_spec` for another
      project's Spec, unchanged.
   5. `open_spec` (`work.rs:2332`); a snapshot with a read problem: `spec_unreadable`, "This
      Spec's file could not be read: <problem>. Nothing was recorded."
   6. The question list (item 2), built without minting: current only if it holds a row whose id
      is `questionRef` and whose text's `spec_hash` is `shownSha256`; else `question_changed`, "This
      question changed after it was shown. Read it again."
   7. **Ambiguous text** (round 2, IPC Q2 and Q5): the question's text appears on more than one
      bullet of the file, or on more than one stored row of this Spec: `question_ambiguous`, "This
      question is written more than once in this Spec, so an answer here could not say which one
      it settles. Make each question's text different in the file, then answer it." Nothing about
      such a question is folded, chosen or reconciled; it is drawn exactly as today.
   8. Already answered: `already_decided`. "Decided at HH:MM. To change it, write the question
      again in the spec in different words." where a decision answers it (its moment, in
      `chrono::Local`, the one moment this build observed a person choose); "Already answered. To
      change it, write the question again in the spec in different words." where the file's line
      or the old column answers it (no moment is claimed: the column's moment may be when a file
      line was first read, round 2 Q6).
   9. `Store::record_decision` (Part S 6) with `MoveActor::Person` and the question's own Spec as
      `spec_id`; its `AlreadyDecided { at }` (a process that won the race) maps to item 8's first
      sentence.
   Reply: `QuestionResolved { decision: DecisionView, spec: Option<SpecDetail>, reread_problem:
   Option<String> }`, the Spec read again after the commit, or `None` and why when that read is an
   error. A read that returns a detail whose file could not be read carries it as is: its
   `summary.open_questions` is `None` and its `read_problem` says why.
2. **The question list** (`questions_for`, `work.rs:2203`) keeps today's shape: one entry per
   bullet, in file order, joined to the first stored row with the same text (`Store::questions`
   ordered `created_at, rowid`, so that row is the same on every read). Two changes: a minting
   read mints once per text, so this build never writes two rows for one text (today's code mints
   one per bullet from a list read before the loop); and each entry carries its answer by the
   precedence below. `resolved_at` is the decision's moment, else the stored moment, as today. New fields on `SpecQuestionView`: `source` (always
   `tervin-spec` here), `text_sha256`, `decision: Option<DecisionView { answer, decided_at }>`.
   Built without minting, a bullet with no stored row takes its own line and an empty id, and is
   only counted, never returned.
   **The precedence is today's with the decision on top** (round 2, schema Q3): the decision, then
   `spec_questions.resolution`, then the bullet's own line, so every answer an older build drew is
   drawn the same; and an answer that is blank after trimming, from any of the three, is no
   answer (round 2, IPC Q2).
3. **One count, `Option<usize>`**: `SpecSummary.open_questions` (`work.rs:430`) is `None` where the
   file could not be read, else the entries of item 2's list with no answer; `findings_for`
   (`work.rs:3553`) blocks on the same entries. `ui/src/surfaces/specs/SpecFiles.tsx:230` reads it
   null-safe.
4. **No Board card count in this story** (round 2, IPC Q4: a consistent card count needs the Spec
   lock, and a board read taking it waits behind any slow Spec write). `TaskCard` is unchanged;
   the card's Clarifying pill, its count line and the disabled Start agent run (T011, T017) are
   deferred with that finding.
5. **No `Decisions:` list in the launch prompt** (round 1, IPC Q5), deferred as before.
6. **The toast**: "Question resolved. N still open." or "Question resolved. Nothing is open." when
   the reply's Spec has a count; "Question resolved. The Spec could not be read again: <why>" when
   it has none, with `reread_problem` or the detail's `read_problem` as the why.
7. **Removed in the same commit**: `spec_resolve_question`, `resolve_spec_question`,
   `specResolveQuestion`, and the doc comments naming them (`crates/tervin-core/src/work.rs:125`,
   `crates/tervin-work/src/model.rs:104`, `crates/tervin-work/src/status.rs:338`, `work.rs:43`).
   `contracts/ipc.md` and `tasks.md` are brought to this plan in the same commit as it (round 2,
   Q1's second finding).
8. **Tests that change claim**: the resolve arm of `approval_interleaving` becomes
   `a_second_answer_arriving_inside_an_in_flight_approval_waits_and_is_refused`;
   `resolving_a_question_cannot_mutate_another_specs_review_state` becomes
   `resolving_a_question_takes_off_only_its_own_specs_approval`.

**Residuals, filed rather than built** (each older than 032):
- A window of a build before this one, open across the upgrade, writes the old column and takes
  an approval off by its own meaning, after this build has recorded a decision (round 2 Q1).
  #249: an open handle writes by its own build's meaning after a newer build migrated the file.
  032 cannot change the older build; this build reads the column only where no decision exists.
- Validate replaces the findings and keeps the questions they were computed from (round 2 Q4).
  #247. 032 makes the stale view's Resolve refuse rather than overwrite.

### What answers each blocking finding of round 2

| Finding | Answer |
|---|---|
| Schema Q1, Q2 (P2): a board stamped 6 by another branch lacks `decisions` | No stamp change; the write creates the table where missing, reads find none as none (Part S 1). |
| Schema Q1 (P2), IPC Q1 (P2): an older window answers after this build decided | Older than 032 and outside its reach (the older build cannot change): #249. |
| Schema Q3 (P2), IPC Q2 (P1): a legacy duplicate row carries an answer, another row becomes answerable | A text on more than one stored row or bullet cannot be answered here (Part I 1.7). |
| Schema Q3 (P2): a legacy answer hidden by the new precedence | Today's precedence with the decision on top (Part I 2). |
| IPC Q1 (P2): the contract and tasks describe the old reply | Brought to this plan in the same commit. |
| IPC Q2 (P2): a blank `resolution:` line refuses a first answer | A blank answer from any source is none (Part I 2). |
| IPC Q4 (P2): a board read waits behind the Spec lock | No Board card count in this story (Part I 4). |
| IPC Q4 (P2): Validate shows findings from another moment | Older than 032: #247; 032's Resolve now refuses from such a view. |
| IPC Q5 (P2): two bullets of one text with different file answers | Not folded: each bullet is drawn with its own line, and the text cannot be answered here (Part I 1.7, 2). |
| IPC Q6 (P2): the reread succeeds with an unreadable file | The toast reads the detail's count and `read_problem` (Part I 6). |
| IPC Q6 (P2): "Decided at" for a moment nobody chose | Only a decision's moment is named (Part I 1.8). |

### Round 3 outcome: NO-GO on both parts at the cap, and nothing protected is built

Recorded in `reviews/board-schema-round3.md` and `reviews/ipc-round3.md`. Round 3 closed the refusal
order (nothing a refusal path does writes), the reply after the commit, the Board lock, the blank
answer and the decision-only moment. What it left open, and why each is not closed by more
mechanism:

- **P1, both parts: a stale view of two bullets with one text can record an answer against the
  bullet the person did not pick** (one bullet reworded in another window between the draw and the
  press). A question's identity in this tree is its text within its Spec, and no check on the text
  can tell two occurrences apart. Pre-existing in its other forms: #250.
- **P2, schema: an older build launched fresh after this one decided** accepts stamp 5, reads the
  old column, and records a second answer. Only a stamp rise stops a fresh older opener, and a
  stamp rise needs a schema number nobody else is writing in parallel (rounds 1 and 2).
- **P2, both parts: a board stamped 6 by spec 001's development build** is refused by a build of
  this branch at 5 (`FutureSchema`), and a merged build that retires the runtime check would skip
  the batch on it.
- **P2: duplicate bullets with different file answers** are drawn with one answer (#250), and the
  ambiguity refusal can name a duplicate only the board's history holds.

**Disposition.** The rule for a review that does not converge is to take the feature out rather
than add machinery, so US1 is not built in this pass: no table, no command, no shape change, and
the model types written while waiting on round 1 are not committed. Every US1 task is deferred with
these findings. A next attempt needs two decisions that are not this spec's to make alone:
1. **The next board schema number assigned by the integrating session**, so the stamp rises (an
   older build then refuses the file instead of answering a decided question) without colliding
   with spec 001's step.
2. **An owner decision on a question's identity** (#250): refuse duplicate question text in one
   Spec where the file is read, or give each question an id in the file.
With both, the round 3 design (decision table, `question_resolve`, the read's precedence, the
toast) is what to put to a fresh review. Pre-existing defects found on the way: #247, #249, #250,
#251.
