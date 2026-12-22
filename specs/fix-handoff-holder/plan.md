# A Task handed on has one agent at a time (#844)

The three findings left open in `specs/feat-unblocked-2/review-031.md`. No SQLite schema step and no
change to the ledger's seal. Protected here: a new refusal in `thread_start`, and when a launch's
claim is released.

## 1. A session goes on only under a Thread that still holds its Task

`stored_session` reads what a session was launched with, takes the Task's lock and never asks who the
Task names. It will, after the lock: the Task's Thread must be one of the session's own, or one of an
undecided arena's lanes must be. Otherwise `resume_task_held`, naming who holds the Task and what to do.
A Task that names no Thread and has no open arena is held by nobody, and its session goes on as before.

A session can go on under a new id (Codex forks where the directory differs), so the new Thread's own
record would no longer lead to the Thread the Task names. `LaunchRecord` keeps that Thread
(`continues`), a JSON field that is absent on older rows. An older forked continuation is refused, with
the same sentence.

The check and the registration are under `AppState::verdicts`, as `thread_resume`'s are: a handoff takes
that lock, so it lands before the check or finds the continued Thread registered. The handoff's own
refusal looked for the maker's Thread and for Threads in its checkout; it also looks for a live Thread
that was started for the Task, which a continued session in a worktree of its own is.

## 2. A failed launch answers once its process is gone

The shared path is the adapters: ACP and Claude returned the failure while their reaper still had up to
`SHUTDOWN_GRACE` to go, and Codex had one exit that stopped nothing. Every failure after a spawn waits
for the child to be reaped, so everything that releases on a failed launch (the Task's claim, a lane, a
worktree) is right without knowing. Where the end cannot be observed the error is
`RuntimeError::ProcessUnconfirmed`, code `process_unconfirmed`: `attempt_launch` keeps the worktree, the
branch and the claim, an arena keeps the lane claimed, and the sentence says so and how to let go.

## 3. The receipt is written again from the ledger

`deliver_handoff` appends the Run and then the receipt. At start, after retention, each handoff Run whose
receiving Thread is still stored and has no receipt gets it from the Run. The receipt's id is made from
the prompt's, so two Tervins, or a repair beside the send itself, write one row. The Run's intent gains
`snapshot_built_at`, the one fact of the receipt it did not hold; a Run written before it is left alone,
since the time is not known. Only the host's own row counts (a person's, with no Block), as the trace
already asks: a command's Run holds text anyone can type. A Thread whose record was pruned past the Run
gets nothing back.

## Tests

- `a_session_whose_task_was_handed_on_is_not_continued_as_a_new_thread`, and that it still is before that
- `a_task_is_not_handed_on_while_its_makers_session_goes_on_in_another_worktree`
- one per adapter: a failed launch answers only after its process is gone
- `a_launch_whose_process_cannot_be_seen_to_end_keeps_the_task`
- `a_handoff_in_the_ledger_with_no_receipt_gets_it_at_the_next_start`, with what must not get one
