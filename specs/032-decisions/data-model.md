# Data model: Open questions and the decision record

## decisions (new table, board file; no schema number)

*(2026-11-19, review round 3)* No numbered step and no stamp change: the batch creates the table on
a fresh file, and `record_decision` creates it inside its own transaction where it is missing;
reads find no table as no decisions (plan.md, Protected surfaces, Part S 1).

```sql
CREATE TABLE IF NOT EXISTS decisions (
    id                 TEXT PRIMARY KEY,           -- mint_id("dec")
    project_root       TEXT NOT NULL,
    source             TEXT NOT NULL,              -- DecisionSource wire word
    question_ref       TEXT NOT NULL,              -- per-source key, below
    question           TEXT NOT NULL,              -- the text as shown
    question_sha256    TEXT NOT NULL,              -- spec_hash(question)
    chosen_option      TEXT,                       -- option label, where options were offered
    answer             TEXT NOT NULL,              -- trimmed, never blank
    spec_id            TEXT REFERENCES specs(id) ON DELETE SET NULL,
    task_id            TEXT REFERENCES tasks(id) ON DELETE SET NULL,
    unblocks           TEXT NOT NULL DEFAULT '[]', -- JSON array of strings
    foreign_id         TEXT,                       -- orbit's decision_id
    written_to_file_at TEXT,                       -- US2 Save
    actor_kind         TEXT NOT NULL,
    actor_name         TEXT NOT NULL,
    created_at         TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS decisions_question ON decisions(project_root, source, question_ref);
CREATE INDEX IF NOT EXISTS decisions_spec ON decisions(spec_id);
CREATE INDEX IF NOT EXISTS decisions_task ON decisions(task_id);
```

Rust: `tervin_work::Decision { id, project_root, source: DecisionSource, question_ref, question,
question_sha256, chosen_option: Option<String>, answer, spec_id: Option<SpecId>,
task_id: Option<TaskId>, unblocks: Vec<String>, foreign_id: Option<String>,
written_to_file_at: Option<Timestamp>, actor: MoveActor, created_at }`.

Rules:
- Written only by a person's Resolve: `actor` is `MoveActor::Person`, `actor_name` is `""`
  (`model.rs:246-253`). No `tervin ctl` verb, agent route or hook writes one.
- Plain `INSERT`, never `INSERT OR REPLACE` and never `ON CONFLICT(...) DO UPDATE` (`store.rs:2904-2928`).
  A violation of the question key is `WorkError::AlreadyDecided { at }`; an id collision is the
  original error (plan.md Part S 6).
- `written_to_file_at` is the only column updated after insert (US2 Save).
- Outside the Ledger's seal, as `verdicts` (ruling AF).

### question_ref per source

| source | wire word | question_ref | story |
|---|---|---|---|
| `.tervin/specs` question | `tervin-spec` | `spec_questions.id` | US1 |
| spec-kit marker | `speckit-marker` | `<feature dir>#<first 12 hex of spec_hash(marker text)>` | US2 |
| Clarify Thread | `clarify` | `<feature dir>#clarify:<first 12 hex of the digest of its words>`; the question is read from the Thread, not stored (`specs/clarify-849/plan.md`) | US4 |
| Orbit | `orbit` | `<run_id>#<question id>`; a Grill row (no run) uses `spec_questions.id` | US3 |
| Utopia | `utopia` | `<base id>:<entity>:<predicate>:<recorded_at>` | US5 |
| Stint | `stint` | drawn only; no decision row (owner decision 1) | US5 |
| host `question.asked` | `agent` | `<thread id>#<question_id>` | US5 |

## DecisionSource (new enum, `crates/tervin-work/src/model.rs`)

Seven arms, serde kebab-case wire words: `TervinSpec` "tervin-spec", `SpeckitMarker`
"speckit-marker", `Clarify` "clarify", `Orbit` "orbit", `Utopia` "utopia", `Stint` "stint",
`Agent` "agent". Mirrored by `DECISION_SOURCES` in `ui/src/lib/api.ts`; the tag word drawn is
`spec-kit` for `speckit-marker`, the runtime id for `agent`, none for `tervin-spec`, else the wire word.

## spec_questions (existing table, three new columns, deferred)

*(2026-11-19, review round 2)* Deferred to the story that writes them: nothing in US1 writes or
reads `source`, `detail` or `task_id` (plan.md Part S 4). The table is unchanged in US1.

| column | type | meaning |
|---|---|---|
| `source` | `TEXT NOT NULL DEFAULT 'tervin-spec'` | the producer; existing rows are all `.tervin/specs` questions |
| `detail` | `TEXT` | JSON `{ options[{label, description, consequences}], recommendation{option, reason}, changes, evidence[], safe_default, material }`, nullable |
| `task_id` | `TEXT REFERENCES tasks(id) ON DELETE SET NULL` | the Task a row attaches to (Orbit, Clarify) |

`resolution` and `resolved_at` stay and are no longer written by Resolve; they remain the read's
last fallback for rows minted resolved from a file line (research R2).

`SpecQuestion` gains `source: DecisionSource`, `detail: Option<serde_json::Value>`,
`task_id: Option<TaskId>`; `save_question` (`store.rs:1247`) writes them.

## Step 6 backfill (not built)

*(2026-11-19, review round 2)* Taken out: the predicate below cannot be made exact on every row an
older build could have written, and `spec_questions.resolution` stays a source the read draws an
answer from, so nothing drawn before is lost (plan.md Part S 2). Kept below as the record of what
was planned.

For each `spec_questions` row with `resolution IS NOT NULL AND resolved_at <> created_at` joined to
its `specs` row: insert a decision with `source 'tervin-spec'`, `question_ref = id`,
`question = text`, `question_sha256 = spec_hash(text)` computed in Rust, `answer = resolution`,
`spec_id`, `project_root = specs.project_root`, `actor_kind 'person'`, `actor_name ''`,
`created_at = resolved_at`. Idempotent under the unique index (`INSERT` skipped where a row exists,
by `NOT EXISTS`, not by `OR IGNORE` on a different key).

## View shapes (host, `crates/tervin-app/src/work.rs`)

*(2026-11-19, review round 3; plan.md Part I is the authority.)*

- `SpecQuestionView` gains `source`, `text_sha256` and `decision: Option<DecisionView>`;
  `resolution` reads the decision's answer, then `spec_questions.resolution`, then the bullet's own
  `resolution:` line, a blank answer from any of them counting as none.
- `DecisionView { answer, decided_at }`; the US2 and US3 fields arrive with those stories.
- `SpecSummary.open_questions` is `Option<usize>`, `None` where the file could not be read.
- `QuestionResolved { decision: DecisionView, spec: Option<SpecDetail>, reread_problem:
  Option<String> }` is `question_resolve`'s answer.
- `TaskCard` is unchanged in US1 (deferred, plan.md Part I item 4).

## State

*(2026-11-19, review round 3)* A question row is answered when a decision exists for it, or, where
none does, when `spec_questions.resolution` or its bullet's own `resolution:` line holds a
non-blank answer (that order, which is the order an older build drew); open otherwise (and, for
`speckit-marker`, until its bullet is in `spec.md`). There is no transition out of answered (owner
decision 4).
