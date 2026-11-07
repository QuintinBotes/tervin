# Contract: IPC commands

All three are `#[tauri::command]` functions in `crates/tervin-app/src/work.rs`, registered in
`generate_handler!` (`crates/tervin-app/src/lib.rs:1077`, the work block at `:1164-1170`), each
crossing `blocking()`, each scoped by `state.project_root()`, with an `invoke()` wrapper in
`ui/src/lib/api.ts` and a reader in the same commit (`ui/src/lib/ipc.registered.test.ts`,
`ui/src/lib/exports.reachable.test.ts`). Plan and adversarial Codex review before code
(Constitution IV, `CLAUDE.md` repository policy).

## question_resolve (US1; replaces `spec_resolve_question`)

```ts
questionResolve(req: {
  source: DecisionSource;      // wire word
  questionRef: string;
  shownSha256: string;         // the row's text_sha256 as drawn
  chosenOption?: string | null;
  answer: string;
}) => Promise<QuestionResolved>
```

Refusals (`CommandError { code, message }`), each writing nothing:

| code | message | when |
|---|---|---|
| `empty_resolution` | "A resolution cannot be blank. Leave the question open rather than answering it with nothing." | trimmed answer empty and no option (`work.rs:2508-2515`) |
| `no_such_question` | "That question does not belong to this Spec. Read the Spec again." | `question_ref` names no row |
| `no_such_spec` | existing `row()` message | the row's Spec is another project's (`work.rs:2126`) |
| `question_changed` | "This question changed after it was shown. Read it again." | source text gone or its digest is not `shownSha256` |
| `already_decided` | "Decided at HH:MM. To change it, write the question again in the spec." | unique key `(project_root, source, question_ref)` |
| `source_not_built` | "Answering a <tag> question here is not built yet; spec NNN adds it." | a source whose story has not landed |
| `orbit_refused` (US3) | Orbit's first stderr line | `orbit decide` exit is non-zero |

On success: one `decisions` row, the owning Spec's approval taken off in the same transaction
(`tervin-spec`, `speckit-marker`, `clarify`), and `QuestionResolved { decision, still_open, spec }`.
`spec_resolve_question`, `resolve_spec_question` and `specResolveQuestion` are removed in the same
commit.

## question_list (US3)

```ts
questionList(filter: { specId?: string; taskId?: string }) => Promise<QuestionRow[]>
```

Every source's rows for the Spec or Task, open and decided, in 001's Open question row shape plus
`decision`. Runs `orbit questions --pending --json --repo <root>` once per call when `orbit` is
`Located::Found`; never on a timer. The same host function builds `SpecDetail.questions`.

## clarifications_write (US2)

```ts
clarificationsWrite(req: { specId: string; fileSha256: string }) => Promise<SpecDetail>
```

Writes every unsaved `speckit-marker` decision of that feature into its `spec.md` per
[speckit-clarifications.md](speckit-clarifications.md), then sets `written_to_file_at`. Refuses
`file_changed` "spec.md changed since it was shown" when the file's `spec_hash` is not
`fileSha256`; refuses when nothing is unsaved. Never writes any other file.

## Changed shapes

- `TaskCard` gains `open_questions: number` and `spec_slug: string | null` (`api.ts:4780`).
- `SpecQuestionView` gains `source`, `text_sha256`, `detail`, `decision` (`api.ts:4444` area).
- `DECISION_SOURCES` exported from `api.ts`, bound to `DecisionSource` in `model.rs`.
