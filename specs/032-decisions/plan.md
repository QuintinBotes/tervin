# Implementation Plan: Open questions and the decision record

**Branch**: `032-decisions` | **Date**: 2026-11-04 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/032-decisions/spec.md`, planned against the working
tree on `v3-p4-models` (HEAD `f4d0a10` plus uncommitted changes; none of the files this plan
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
