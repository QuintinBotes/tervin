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
that was started for the Task, which a continued session in a worktree of its own is. So do an ordinary
launch, a resume, another continuation and a verdict (findings 1 to 3 below).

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

## Codex review of the finished diff

One round, read-only, `gpt-6.3-astra` at high effort, on `73156db0`: 13 findings (6 P1, 5 P2, 2 P3). They
came from reading, so each was checked against the code. No second round: what the answers below changed
has been tested and not reviewed again.

| # | Finding | Severity | Answer |
| --- | --- | --- | --- |
| 1 | A session can be continued while its own Thread runs, or its Thread resumed while the continuation does | P1 | Fixed: `refuse_beside`, for both, under the verdict lock. Another lane of an open arena is not counted. `a_tasks_session_runs_as_one_thread_at_a_time`. |
| 2 | A continuation whose stream closed, or that was stopped, may still write when the Task is handed on | P1 | Fixed: `confirm_maker_ended` covers every Thread started for the Task, the reading of who is live comes before it, and Stop waits for such a Thread's process. `a_task_is_not_handed_on_while_its_makers_session_goes_on_in_another_worktree`. |
| 3 | A verdict frees the Task while a continuation works, and an ordinary launch does not see one | P1 | Fixed: a verdict stops every Thread started for the Task or is refused, and an ordinary launch is refused beside one. It takes the verdict lock where a stored Thread ran for the Task. `a_task_sent_back_is_not_launched_beside_a_session_of_it_that_went_on`. |
| 4 | A continuation or resume not seen to end loses its hold on the Task | P1 | Fixed: `AppState::unseen` keeps the hold until this Tervin quits, and every start on the Task is refused with that sentence. No test drives a real runtime there: no process here outlives a kill. The refusal is tested. |
| 5 | Sending a packet and Send back take the checkpoint's lock and the verdict lock in opposite orders | P1 | Older than this change, and fixed, since a continuation now waits on the same lock: the send takes them in a verdict's order. No test: it needs both held at one instant. |
| 6 | Claude Code that stops reading blocks the first prompt's write for ever | P1 | Fixed after the review, at the coordinator's request, since a launch of a Task that ran before now holds the verdict lock. Every write to Claude Code has `FIRST_PROMPT`, 90 s, and so has an ACP prompt sent after the start, which had no limit either. Past it the session is ended and the error says the prompt may have been read. ACP's start had 30 s, Codex and Muse 5 s a write and 60 s an answer; `codex exec` takes its prompt as an argument. `a_claude_launch_fails_when_its_agent_never_reads_the_first_prompt`, and one each for a prompt sent later. |
| 7 | The wait for the process to end has no bound | P2 | Fixed: 30 s for a failed launch, then `ProcessUnconfirmed`. Not for a container launch, whose reaper has a record of its own. |
| 8 | A Thread that is a continuation cannot be resumed after a restart | P2 | Fixed where the Task still names the Thread it went on from. For a continued lane nobody picked, still refused. |
| 9 | The repair can write for a Thread forgotten or pruned meanwhile, or over the receipt itself | P2 | Fixed: found and written in one immediate transaction (`Store::restore_receipts`). |
| 10 | The repair believes a Run that does not match its seal | P2 | Fixed: skipped and logged. In the test of the repair. |
| 11 | The way out the sentence names is not right for a lane, and "No lane started" is not known | P2 | Fixed, both. |
| 12 | The test accepts a broken ledger | P3 | Fixed: `Intact`. |
| 13 | The lane test never reached a port, so recovery was not tested | P3 | Fixed: through `attempt_launch`, then recovery with the hold let go. |
