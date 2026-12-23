# A Grill's questions become rows a person can answer (#849, 018 T008 to T011)

## Schema: board step 24

`grill_questions_step`, one function in the batch after `merge_queue::base_step`. Three columns on `spec_questions`, as
032's `data-model.md` names them, all added with `add_column_if_missing`:

- `source TEXT NOT NULL DEFAULT 'tervin-spec'`: who asked. Every older row was read from a Spec's file.
- `detail TEXT`: the inquisitor's question as JSON (options, recommendation, `changes`, evidence). NULL on a file's row.
- `task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL`: the Task that was grilled. NULL on a file's row.

Additive, no backfill. An older build refuses a file stamped 24 (`FutureSchema`), as it refuses every newer one.
`v24.sqlite3` is the fixture, made from `v23.sqlite3` by this build's own Store.

## What is read, and when

`tervin-app/src/grill.rs`. The message is an agent's words, so nothing it says is acted on: it can only add rows a person
answers, or be drawn.

- **Which Threads.** Those a sealed `task_launch` Run with `purpose: grill` names (`Store::grills_of`). An agent's own Run
  is never one, so no command an agent runs can pass for a launch.
- **Which message.** `Store::finished_reply`: the answer of the newest turn the agent finished. A failed or stopped turn
  is never read, nor a partial message after a finished one. Codex ends an interrupted turn with `thread.completed`; that
  one is told apart by its summary.
- **Bounds.** 64 KiB a message and 10 questions, the vendored schema's own most. A longer message is one raw row, cut, that
  says so. Questions past the tenth, blank ones and repeats are one raw row, never dropped without a word.
- **Sorting.** Assumed only when `material` is false and the safe default exists with its option and its reason. Every
  other question is open, the stricter reading of a non-material question without a default.
- **Twice.** A row's id is `grill:<task>:<sha-256 of the question's text>`, inserted with `ON CONFLICT DO NOTHING`. A
  second read, a second turn or a second Grill that asks the same words adds nothing and reopens nothing (032 decision 4).

The host reads it when the turn's end has been stored. `spec_grills` reads again, for the Assumed and raw rows, and files
what a Tervin that quit in between did not. Assumed and raw rows are not stored (T036).

## What an open one stops

`questions_of` appends the Grill's rows to the file's, so the Specs row, the card and the approval's finding count by the
one `is_open` (032 FR-004). One count a Spec: a question from one Task's Grill holds every Task under that Spec, the
stricter reading. `preview_launch` refuses every purpose with "Resolve open questions in this spec first.", and
`answers_still_shown` asks again at the launch. The board alone answers it, so a Spec file that cannot be read hides none.
The grilled card is In progress (the Grill claimed it, unchanged), so it says Clarifying there too, for its own Grill's
questions only.

Filing a question takes no approval off: an agent's words do not. A person's answer does, as every 032 answer.

## Commands (protected change)

- `question_resolve`, source `orbit`, a `question_ref` that starts with `grill:`: 032 US1's path, no `orbit decide`. A run
  id cannot hold a colon, so the two cannot be confused. The Spec file's digest is not compared: the question is not read
  from the file, and its id is the digest of its own words. One `decisions` row, actor person, `spec_id` and `task_id`; no
  Ledger row. Where `changes` holds `proof`, one criterion with the answer's words and `met_at` NULL, in the same write.
- `spec_grills(spec_id)`: per Task of the Spec, its newest Grill: assumed, raw, or the sentence that says why neither.
- `grill_overturn(task_id, question_id)`: files one assumed item as an open question. The host reads the message again
  and takes the item from there; the window sends an id, never text.

## A Grill changes no file

The approved notes were written into a Grill's checkout, though its prompt names no notes file; they no longer are, and the
preview no longer lists them. The project's own checks ran in the checkout when a Grill ended; they no longer do, since
they may write there and say nothing of a Grill's work.

## T011: Codex can be held, the others cannot

Codex: the app-server already starts in its read-only sandbox, and refuses a wider one, for a Role without edit and shell
(spec 012 T023). A Grill on Codex is launched with its Role's tools, or all, less edit, shell and subagent, and the arbiter
refuses each such call it asks about. `codex exec` asks nothing, so a profile set to it is refused in the preview; a
fallback to it is refused by the adapter. MCP servers run outside the sandbox and are said not to be held.

ACP agents and Muse keep "observed, and read-only by prompt only": what they do without asking reaches nothing of ours.

## Left as it is, for the owner

A Grill claims its Task and moves it to In progress until Send back. A Grill still needs an approved Spec.

## Review

Pending.
