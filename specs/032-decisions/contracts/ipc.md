# Contract: IPC commands

All three are `#[tauri::command]` functions in `crates/tervin-app/src/work.rs`, registered in
`generate_handler!` (`crates/tervin-app/src/lib.rs:1077`, the work block at `:1164-1170`), each
crossing `blocking()`, each scoped by `state.project_root()`, with an `invoke()` wrapper in
`ui/src/lib/api.ts` and a reader in the same commit (`ui/src/lib/ipc.registered.test.ts`,
`ui/src/lib/exports.reachable.test.ts`). Plan and adversarial Codex review before code
(Constitution IV, `CLAUDE.md` repository policy).

## question_resolve (US1; replaces `spec_resolve_question`)

*(2026-11-19, review round 3; plan.md Part I item 1 is the authority.)*

```ts
questionResolve(req: {
  source: DecisionSource;      // wire word; only "tervin-spec" is answered in this build
  questionRef: string;         // the row id as drawn
  shownSha256: string;         // the row's text_sha256 as drawn
  answer: string;
}) => Promise<QuestionResolved>
// QuestionResolved = { decision: { answer, decided_at }, spec: SpecDetail | null,
//                      reread_problem: string | null }
```

No `chosenOption` in US1: no source it answers offers options. Refusals (`CommandError { code,
message }`), each writing nothing, in the order checked:

| code | message | when |
|---|---|---|
| `source_not_built` | "Answering a <word> question here is not built yet; spec NNN adds it." | any source but `tervin-spec` |
| `empty_resolution` | "A resolution cannot be blank. Leave the question open rather than answering it with nothing." | trimmed answer empty |
| `no_such_question` | "That question does not belong to this Spec. Read the Spec again." | `questionRef` names no row |
| `no_such_spec` | existing `row()` message | the row's Spec is another project's |
| `spec_unreadable` | "This Spec's file could not be read: <why>. Nothing was recorded." | the file could not be read |
| `question_changed` | "This question changed after it was shown. Read it again." | no drawn row with that id and digest |
| `question_ambiguous` | "This question is written more than once in this Spec, so an answer here could not say which one it settles. Make each question's text different in the file, then answer it." | the text is on two bullets or two stored rows |
| `already_decided` | "Decided at HH:MM. To change it, write the question again in the spec in different words." or "Already answered. To change it, write the question again in the spec in different words." | a decision; or the old column or the file's line |
| `orbit_refused` (US3) | Orbit's first stderr line | `orbit decide` exit is non-zero |

On success: one `decisions` row and the owning Spec's approval taken off, in one transaction; the
reply carries the Spec read again, or `null` and why when that read fails. A failed read after the
commit is never reported as a failed Resolve. `spec_resolve_question`, `resolve_spec_question` and
`specResolveQuestion` are removed in the same commit.

*(2026-12-22, US2)* `question_resolve` also answers `speckit-marker`, and then takes
`expectedProject: string`, the project the list was drawn for: two checkouts can hold the same
`spec.md` byte for byte, so the reference and the digest do not say whose question it is. Another
project is refused with `project_moved`, and nothing is recorded. The answer is held on the board and
the question stays open until `clarifications_write` has put it in the file.

*(2026-12-31, US5)* `question_resolve` also answers `agent`, with `labels: string[]`, the options picked
exactly as offered. The adapter sends first and the row is written after its runtime accepted. `decision`
in the reply is `null` when the answer is held until the prompt's other questions have one. Refusals, each
writing no row: `empty_resolution`, `no_such_question`, `no_thread`, `question_not_open`, `question_changed`,
`already_decided`, `answer_question` (the runtime did not take it). `board_unwritable` says the agent took
the answer and Tervin could not record it. `thread_answer_question` is removed.

## agent_question (US5)

```ts
agentQuestion(questionRef: string) => Promise<{ text_sha256: string }>
```

Whether an agent's question can be answered now, asked of its running session. Refuses with why not.

## question_list (US3)

```ts
questionList(filter: { specId?: string; taskId?: string }) => Promise<QuestionRow[]>
```

Every source's rows for the Spec or Task, open and decided, in 001's Open question row shape plus
`decision`. Runs `orbit questions --pending --json --repo <root>` once per call when `orbit` is
`Located::Found`; never on a timer. The same host function builds `SpecDetail.questions`.

## clarifications_write (US2)

```ts
clarificationsWrite(expectedProject: string, specId: string, shownSha256: string) => Promise<number>
```

*(Built 2026-12-22; specs/feat-decisions-032c/plan.md.)* Writes every unsaved `speckit-marker`
decision of that feature into its `spec.md` per
[speckit-clarifications.md](speckit-clarifications.md), then sets `written_to_file_at`, and answers
how many. Never writes any other file. Refusals, each writing nothing and leaving the answers open:
`project_moved`, `no_such_spec`, `spec_unreadable`, `file_changed` (the file's `spec_hash` is not
`shownSha256`), `spec_too_large` (the file would pass the size Tervin reads), `changed_on_disk` (it changed during the save), `nothing_to_save`,
`clarification_unreadable`, `write_failed`. Two Saves run one after the other, under the board's
one Spec operation lock.

## Changed shapes

- `SpecSummary.open_questions` is `number | null`: `null` where the file could not be read.
- `SpecQuestionView` gains `source`, `text_sha256` and `decision: { answer, decided_at } | null`
  (`detail` waits for the story that writes it).
- `DECISION_SOURCES` exported from `api.ts`, bound to `DecisionSource` in `model.rs`.
- *(Deferred, review round 3)* `TaskCard.open_questions` and `spec_slug`: a consistent card count
  needs the Spec lock, and a board read taking it waits behind a slow Spec write.
