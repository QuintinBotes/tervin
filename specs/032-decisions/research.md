# Research: Open questions and the decision record

Every NEEDS CLARIFICATION in the plan's Technical Context is resolved below or carried to the
plan's Open questions as an owner decision. Each entry was checked against the tree on
2026-11-04.

## R1. Where the record lives and how it is migrated

- **Decision**: a `decisions` table in the board file, created by schema step 6 as
  `Upgrade::Shaped(add_decisions)`, written twice in one commit (into the step and into the batch
  in `Store::migrate`, `store.rs:668-720`), with `SCHEMA_VERSION` raised to 6. If another feature
  lands a step first, this one takes the next free number and never edits a shipped step
  (`store.rs:82-86`).
- **Rationale**: the backfill needs SHA-256 of `text`, which SQLite cannot compute, so the step is
  `Shaped` (`store.rs:59-69`). The step repeats `CREATE TABLE IF NOT EXISTS spec_questions` at the
  schema-5 shape before touching it, for the reason step 5 repeats `roles` (`store.rs:172-181`), and
  creates `decisions` itself because "a step may not depend on a table the batch creates in the same
  commit" (`store.rs:700-706`). Columns use `add_column_if_missing` (`store.rs:301-322`).
- **Alternatives**: a `CREATE TABLE IF NOT EXISTS` in the batch alone never reaches a file stamped
  5 (`store.rs:677-679`); rejected. Storing decisions in the Ledger: rejected by ruling AF, as for
  `verdicts` (`store.rs:909-920`).

## R2. Which past answers become decisions

- **Decision**: backfill only `spec_questions` rows with `resolution IS NOT NULL AND resolved_at <> created_at`,
  as `source = 'tervin-spec'`, `question_ref = id`, actor person with empty name,
  `created_at = resolved_at`, `question_sha256 = spec_hash(text)`, `project_root` from the owning
  `specs` row. Rows minted resolved from a file `resolution:` line are left as they are and still
  drawn from the file (or the stored column as the last fallback).
- **Rationale**: `questions_for` mints a file-answered row with `resolved_at` equal to `created_at`
  (`work.rs:2031-2038`); `resolve_question` writes a later `resolved_at` (`store.rs:1283-1297`).
  Copying the first kind would record a person's decision nobody made (Constitution I).
- **Alternatives**: the spec's "every resolved row"; carried as plan open question 5 for the
  adversarial review.

## R3. Binding an answer to the text shown

- **Decision**: each question row the host returns carries `text_sha256 = block_engine::run::spec_hash(text)`;
  the UI echoes it as `shown_sha256`; the host re-reads the source (for `tervin-spec`, the Spec file
  through `open_spec`, `work.rs:2144`) and refuses "This question changed after it was shown. Read it
  again." when the question is gone or its digest differs.
- **Rationale**: the same pattern as `spec_approve`'s `reviewed` (`api.ts:4521-4537`); the UI never
  hashes.
- **Alternatives**: hashing in the UI (adds a crypto path to the webview); rejected.

## R4. When `question_list` lands

- **Decision**: `question_resolve` lands in US1; `question_list { spec_id?, task_id? }` lands in US3
  with the Board's Orbit read as its first caller; `clarifications_write` lands in US2.
- **Rationale**: `ipc.registered.test.ts` requires an `invoke()` caller for every registered command
  and `exports.reachable.test.ts` a reader for every `ui/src/lib` export. In US1 the Specs detail
  already receives its rows in `SpecDetail.questions` and the card its count in `TaskCard`, so a
  US1 `question_list` would have no reader. Both readers call one host function, so there is one list.
- **Alternatives**: all three commands in US1 with a placeholder reader; rejected (Constitution VIII).

## R5. Re-answer refusal and atomicity

- **Decision**: `Store::record_decision(decision, invalidate: Option<&SpecId>, at)` inserts the row
  and, in the same transaction, runs the `invalidate_approval` update. A unique violation
  (`is_a_duplicate`, `store.rs:2935`) maps to a new `WorkError::AlreadyDecided { at }` and
  rolls the approval change back. The host formats "Decided at HH:MM. To change it, write the
  question again in the spec." with `chrono::Local` (already used at `daemon.rs:811`).
- **Rationale**: today `resolve_spec_question` invalidates then writes in two statements
  (`work.rs:2528-2536`); a refused re-answer must not take an approval off.
- **Alternatives**: read-then-insert; rejected, races a second window (`spec_operation` locks
  per process family, but the unique key is the proof).

## R6. One open count

- **Decision**: one host function, `open_question_rows(board, root, spec, parsed)`, returns every
  source's rows for a Spec; `SpecSummary.open_questions`, `findings_for`'s blocking finding and
  `TaskCard.open_questions` all count its open rows. `list_tasks` memoises by `spec_id`.
- **Rationale**: FR-004; `summarise` counts today at `work.rs:2109` and `card` (`work.rs:2595`)
  has no count.
- **Alternatives**: counting `spec_questions` in SQL alone; rejected, because the file decides
  which questions exist (`work.rs:2008-2014`) and the two counts would diverge.

## R7. Orbit

- **Decision**: reach `orbit` with `tervin_core::binaries::locate` and `spawn_name`; an `Unproven`
  answer draws no rows and a sentence from `Located::note` (`binaries.rs:129`), never "not
  installed". `decide` runs with the answer on stdin, `-` in argv, `--json --repo <root>`, no `--by`.
  The fake is recorded from a real 0.2.2 run before its test is trusted (spec Assumptions).
- **Rationale**: FR-007; CLAUDE.md "PATH resolution is one implementation".
- **Alternatives**: reading Orbit's store files directly; rejected (Constitution V).

## R8. spec-kit append grammar

- **Decision**: insert `## Clarifications` immediately after the `## Context` section (before the
  next `## ` heading) where present, else before the first line beginning `## User Scenarios & Testing`,
  else at the end; `### Session YYYY-MM-DD` (local date) appended after the last session; bullet
  `- Q: <marker text verbatim> → A: <answer>`. Refuse when the file digest differs from `file_sha256`.
- **Rationale**: `.claude/skills/speckit-clarify/SKILL.md:187-189`; no spec in `specs/` has
  `## Clarifications` and every one has `## Context` (checked by grep on 2026-11-04).
- **Alternatives**: rewriting the requirement line; rejected, that is `/speckit-clarify` step 6's
  judgement (`SKILL.md:190-196`).

## R9. Where `DecisionSource` lives

- **Decision**: `crates/tervin-work/src/model.rs`, re-exported from `lib.rs`; the TS mirror
  `DECISION_SOURCES` in `ui/src/lib/api.ts`; the binding test reads `model.rs` as text, as
  `ui/src/lib/board.transitions.test.ts` reads `status.rs`.
- **Rationale**: only the board and the host compile against it; `tervin-core` holds vocabulary
  other crates need (`lib.rs:12-17`).
