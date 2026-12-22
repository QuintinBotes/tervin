# Plan: the merge queue, and what else is left of spec 013 (#108)

Protected surfaces touched: the board's schema (step 20, one new table; 19 is the routines
branch's), new IPC commands, one new Ledger moment. The one review is of the built diff.

## What changed since `reviews/queue-round1.md` said NO-GO

Each finding, and the shape that answers it:

1. **Two squashes can bypass the rebase.** Approve merges at once only where nothing is queued
   ahead of it *and* the branch already contains the target's tip, so there is nothing to rebase
   on. Anything else is queued and goes through the one step. The step and an Approve that merges
   hold one lock file per repository, which the system lets go when a process ends. The target's
   tip is read again right before the squash and a different one stops the step.
2. **A queued Task can be moved or archived.** Approve on a queued Task records no verdict and
   leaves the Pr gate open: the queue row holds the approval and its note. The gates that keep a
   Task in Review keep it there, and the verdict, the gate's answer, Done and the row's removal
   are one transaction with the squash inside it. Any other verdict removes the row in its own
   transaction.
3. **A crash between git and SQLite.** The row records the target's tip and the rebased tip
   before the squash. The next step looks at the first commit after that target: where it has
   exactly the rebased tree, the squash landed, and the Task is finished without a second one.
   A row left `merging` whose lock nobody holds is drawn as stopped, with why.
4. **An old test summary passes.** Not read. The step runs the project's own checks (spec 001,
   `project_gates`, which did not exist then) on the rebased commit in a clean checkout, and
   merges only if each passed. A project with no checks merges without any, and Review says so.
5. **The Ledger.** One Run per step, `Actor::Human` and `ungated`: the press is the consent. The
   Run of a merge is appended after git committed and before the board does.
6. **The schema.** A merged row is deleted, so a Task reopened later can be queued again;
   `task_id` is unique with `ON DELETE CASCADE`, and the position is SQLite's own counter.

## Not built, and why

- Fan-out sets (T018): the coordinator no longer files one (012 T036, D11).
- Warden, review-voice and circuit-breaker rows of their own (T020): a project's check is any
  command, so each can be one today; their own rows wait for 019, 020 and 022.

## The other parts of this branch

- `launchpad_list` and `launchpad_take` (T033) take the project the window was drawn for and an
  issue number, read the one repository `origin` names through `gh`, and send nothing. An issue's
  text becomes a Task's body, which is a prompt only after a person launches it and reads the
  preview; the body says whose words it is.
- `pr_create` runs publish-guard over the title and the body before Rules (T034), a new refusal.
- `gate_list` carries `gate_observed` and `queued` (T044, T022). `git_log` reads the squash's own
  trailer, and the badge says what the message names (T024).
