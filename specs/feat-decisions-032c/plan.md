# Plan: a spec-kit answer, and the Save that writes it (spec 032 US2, #128)

Decision 2, taken 2026-12-22: an answer to a spec-kit question counts as open until Save has
written it into `spec.md`. Protected surface: the IPC command surface (one new command, one
command that answers a source it refused, one new launch refusal). **No board schema step**: step
16 already has `written_to_file_at`, and nothing here needs another column.

## The one rule

**The file says whether a question is open, and the decision row never does.** A marker is
answered when `block_engine::speckit::parse_spec` reads a `## Clarifications` bullet for it, and at
no other time. The row says only that a person gave an answer. So:

- `SpecQuestionView.resolution` of a spec-kit question is the file's; `decision` is the row beside
  it; `is_open` is unchanged. The Specs row, the detail and the Board card count from the file.
- An answer is *unsaved* when its marker is open in the file now, whatever `written_to_file_at`
  says. A write whose row update then failed, and a bullet reverted by `git checkout`, are both read
  right with no repair: the first is answered, the second is open and can be saved again.
  `written_to_file_at` is a record of when, set on the next Save where it was missed.

## Commands

- `question_resolve { source: "speckit-marker", questionRef: "<feature dir>#<12 hex>",
  shownSha256, answer }`: refuses a blank, a feature not in the open project, a file whose digest is
  not the one shown (`spec_changed`), a marker the file no longer holds, one the file answers, and a
  second answer. Writes one row (`spec_id` null: a feature has no board row) and no file.
- `clarifications_write { expectedProject, specId, shownSha256 } -> number of answers written`. The
  contract said it returns the Spec; it answers a count, as `speckit_save_ticks` beside it does, and
  the window reads the Spec again the same way.
  1. The project is the one the list was drawn for; the feature is one its `specs/` lists.
  2. The file's digest is the one shown, else `file_changed` and nothing written.
  3. The bullets are inserted by a pure function per `contracts/speckit-clarifications.md`.
  4. **The new text is parsed before it is written**: it must hold the same questions, each saved
     one answered with its own answer and every other one as it was, else `clarification_unreadable`
     and nothing written. This is what stops an answer that itself holds a marker, a question holding
     `→ A:`, or an unclosed fence from being reported as saved.
  5. `replace_beside` writes it, comparing the bytes again and holding the directory below the
     project, as `save_ticks` does.
  6. The rows are marked. A failure there is logged and is not a failed Save: the file has the answer.
- `task_launch_preview` and `task_launch`: an imported Task whose feature has an open question is
  refused, naming the feature. Its card counts the feature's open questions, so it reads Clarifying
  and offers no agent run, as a card under a `.tervin/specs` Spec does.
- `spec_approve` on a feature refuses, as before: Tervin approves no spec-kit file.

## After the review

`review-round1.md` has each finding and what was done. What it changed here:

- `question_resolve` takes `expectedProject` for a spec-kit question, and both it and Save hold the
  board's Spec operation lock, so two windows' Saves cannot each write over the other.
- Save refuses a file it would push past the size the reader accepts (`spec_too_large`): a file
  that cannot be read back has no open questions to count.
- A launch refuses a feature whose `spec.md` exists and cannot be read. A feature with no `spec.md`
  asks nothing and is launched.
- Every way to start work on the Task refuses, not only the Board's: Orbit, and a partner asked to
  implement. The Board's launch looks again after its fetch, and refuses `stale_preview` where the
  answers the prompt was built from are no longer the file's.

## block-engine

`parse_spec` reads and writes nothing, as `no_route_here_writes_or_runs_anything` holds. One
change: a bullet whose question is exactly one marker's text answers that marker only. Matching is
by "contains", so the bullet for "which colour is the border?" also answered a marker "which
colour", which nobody had answered. After the review: only a bullet under `## Clarifications` and
with an answer on it counts, and a tilde fence is a code block as a backtick one is.

## Not done here

US4 (no launch without a Task), the Decided section (no design), `question_list` (nothing reads it).
