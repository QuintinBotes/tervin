# Clarify a spec-kit feature (#849, 032 T030 to T034)

"Clarify this spec" on a spec-kit feature starts an agent that reads the project, writes nothing and ends with
questions. A person answers them in Specs, and Save writes the answers into `spec.md`, as for the file's own markers.

## The owner's choice this builds on (not confirmed)

Clarify starts with **no Task**. A feature is not a Task, and claiming one of its Tasks would make that card look
started. The choice is one constant, `clarify::TASK`, which the launch record and the Thread's hold read. The sheet's
sentence about it stands beside it.

## No schema step

A Grill's rows hang from a Spec and, beside it, a Task: `spec_questions.spec_id` is `NOT NULL REFERENCES specs`. A
spec-kit feature has no `specs` row, so the rows 032 US4 names cannot be written without a step or an invented Spec.

So the questions are **read again from the Clarify Threads' last messages**, as a Grill's Assumed items are (018 T036),
one of the two homes `OWNER-BATCH.md` lists. Only an answer is stored: one `decisions` row, source `clarify`, with the
question's words. What that costs, said on the sheet: an unanswered question goes when its Thread is forgotten. An
answered one does not, saved or not.

An older build at schema 25 reads `decisions` by source, by Spec or by Task, and a `clarify` row has neither of the last
two, so it never meets the word it does not know.

## Which Threads, which message, what becomes of it

- `Store::clarifies`: a sealed `clarify_launch` Run by a person, with its feature. A Run made of a command line (it has a
  Block) or by anybody else is never one, whatever its text says.
- `Store::finished_reply`, the Grill's reader, with its bound of 64 KiB.
- The shape is `contracts/clarify-output.md`'s. Anything else is one raw row. Every question is kept, and past five the
  row says spec-kit asks five. Blank, repeated, or unable to read back as a Clarifications bullet: raw, with the reason.
- A question's key is `<feature>#clarify:<12 hex of its words' digest>`. Asked again it is the same question. One with the
  words of a marker in the file is that marker, and is not listed twice.
- It is open until `spec.md` holds a bullet with exactly its words, the marker's rule (032 decision 2).
- An open one counts where a marker counts: the Specs row, the card, and the refusals of a launch, an implementing partner
  run and an Orbit run (032 FR-004). Those read the messages when asked. Where they cannot be read, the launch is refused.

A Clarify Thread's process ends with its first finished turn, as a check's does, and until then nothing more can be sent
to it, so no other message can replace the questions. It has no launch record, so it is not resumed with its tools back.

## Consent and the hold

`clarify_sheet` composes the whole prompt and keeps it; `clarify_run` sends that prompt, once, and only while the
profile and the prompt are still the ones shown. The prompt names `spec.md` and the installed skill by path and holds no file text.
`@` is replaced, since Claude Code attaches the file an `@path` names.

Only Claude Code and Codex, the two a Grill is really held on; `codex exec` and every other agent are refused by name.
Both get the Grill's set (every kind less edit, shell and subagent) as the launch's tools and as the arbiter's hold:
Claude Code's own tools are taken away by flag and its hook, at the Plan level, refuses every other change and every MCP
call and asks the person about a web read, and Codex runs in its read-only sandbox.
Codex's MCP tools and its own subagents are not held, and the sheet says so. The profile's arguments and permission mode are
not passed on, since the sheet does not show them. It runs in the project's own directory, because the `spec.md` on screen may not
be committed and a new worktree would not hold it.

The Run holds the prompt's digest and not the prompt: `disclosure::run_row` withholds only a Task's intent.

## Commands (protected change)

- `clarify_sheet(spec_id, profile_id?)`, `clarify_run(id)`: new. `launch_preview` and `task_launch` need a Task,
  and `thread_start` takes no read-only launch from a window and shows nothing first.
- `question_resolve` takes source `clarify`; `clarifications_write` also writes those answers; `spec_grills` answers for a
  feature with its newest Clarify; `spec_read`, `spec_list` and `task_list` count them.

`DecisionSource::Clarify` is the one new word.
