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
- **Sorting.** Assumed only when `material` is false and the safe default exists with its reason and an option it offers. Every
  other question is open, the stricter reading of a non-material question without a default.
- **Twice.** A row's id is `grill:<task>:<sha-256 of the question's text>`, inserted with `ON CONFLICT DO NOTHING`. A
  second read, a second turn or a second Grill that asks the same words adds nothing and reopens nothing (032 decision 4).

The host reads it when the turn's end has been stored, and at the next start where Tervin quit before that
(`recover`, the newest Grill of each Task, before the window opens). `spec_grills` reads again, for the Assumed and raw rows, and files
what a Tervin that quit in between did not. Assumed and raw rows are not stored (T036).

## What an open one stops

`questions_of` appends the Grill's rows to the file's, so the Specs row, the card and the approval's finding count by the
one `is_open` (032 FR-004). One count a Spec: a question from one Task's Grill holds every Task under that Spec, the
stricter reading. `preview_launch` refuses every purpose with "Resolve open questions in this spec first.", and
`answers_still_shown` asks again at the launch, and `check_launch` in the claim's transaction. Resuming a Thread, a
remote agent or an Orbit run, and a partner's review, are not asked, as 032's own check does not ask them. The board alone answers it, so a Spec file that cannot be read hides none.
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

One read-only Codex review of the built diff (gpt-6.3-astra, 2026-12-23, `833f9ca4`): request changes. It found the
schema step, the one-transaction answer, the ids and the agent's lack of authority sound. Each finding, by its number:

1. P1, fixed. The same words from two Tasks' Grills drew neither answer box.
   `two_tasks_grills_that_ask_the_same_words_are_each_answered_here`.
2. P1, fixed. With its Spec file gone, an open question refused launches and was listed nowhere.
   `a_question_whose_spec_file_is_gone_is_still_listed_and_answered`.
3. P1, sentence fixed, paths left. A partner's review and a resumed Thread, remote agent or Orbit run are not refused. The
   issue asks for Start agent run, and 032's check covers no more. The Overturn line said "no agent starts"; it now says
   which do not. For the owner, if resuming should wait too.
4. P1, fixed. A Grill that ended as Tervin quit held nothing until its Spec was opened.
   `a_finished_grill_tervin_never_read_is_read_at_the_next_start`.
5. P1, fixed. Muse streams one message as many, and only the last was read.
   `an_answer_muse_streams_in_parts_is_read_whole`. Words Muse says just before its JSON, with no tool or thinking
   between, make it one raw row.
6. P2, fixed. A question filed while a sibling's launch made its checkout did not stop it. Asked in the claim, before the
   agent starts. `a_grills_question_is_filed_once_and_its_proof_is_written_with_the_answer_or_not_at_all`.
7. P2, fixed. Codex cut a message at 16 KiB; an agent message is now kept to 64 KiB, the bound a Grill is read to.
   `over_long_text_is_truncated_visibly_at_a_character_boundary`.
8. P2, fixed. A bare ending after a stopped turn read that turn's words, and an ending that was not stored had the one
   before it read. `a_bare_ending_after_a_stopped_turn_does_not_make_its_words_an_answer`; the second half has no test.
9. P2, fixed. The bound is in the query, and keys past twenty share one row.
   `a_message_past_its_bound_files_nothing_and_questions_past_theirs_are_kept_raw`.
10. P2, fixed. A second Overturn is told it is a question already, and Overturn files nothing else. A newer Grill with the
    same words and another default is not told apart: the same question is opened either way.
11. P2, fixed. `a_grill_that_ends_while_its_spec_is_open_is_drawn_without_a_press`.
12. P2, fixed. The Codex line and note say what runs without asking, and that its subagents are not held. No test.
13. P2, half fixed. A Thread that cannot be told from a Grill is not checked. A launch whose ledger row failed to write is
    still not known as a Grill, so its checks run, and its questions are not read; the launch says that row failed.
14. P3, fixed. A default is Assumed only where it is an option offered, drawn with what that option means.
15. P3, left. An unknown Spec id answers no Grills; the window only sends ids it was given.
16. P3, for the coordinator: CLAUDE.md's schema number.
