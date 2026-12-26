# Tasks that merge together (#829: 012 T036 and 013 T018)

Protected: one board schema step, three IPC commands, and what an Approve and a merge step do.

## Why the rows were taken out, and what changed since

- 012 D11 (IPC round 1, B2.1): three Tasks of one plan can each need the one before. Being in one
  plan never showed independence, and nothing recorded a dependency.
- 013 queue round 1: the first queue merged beside a step, tested other content than it landed, and
  could not tell a finished squash from an unfinished one after a crash.
- Since then: `speckit_tasks.depends_on` (only for Tasks imported from a `tasks.md`), Overlap over
  each checkout's changed files, and a queue that writes the commit it is about to land on the row,
  checks that commit, and lands it by a fast-forward or not at all. A row whose commit the target
  holds is known to have landed, and is only recorded.

None of these shows that two Tasks are independent. Two branches can merge with no conflict and
still break each other, and an import without a dependency only means that no line named one.

## What is built

**A person makes the set.** Nothing proposes one, and no plan is read. In Review, under Merge queue,
the person ticks two or more Tasks in Review and presses Look. Tervin answers with what it saw:

- direct dependencies the Board records between them, and that only imported Tasks record any;
- files that more than one of them changed;
- whether their committed branches merge one after another on the target, tried with
  `git merge-tree`, which moves no branch and writes no file in a checkout;
- which of them have changes that no commit holds.

The best it says is "not seen to overlap". It never says "independent". Make a set is offered only
for the Tasks looked at.

**The queue lands a set whole or not at all.**

1. An Approve of a member is always a row, never a merge at once. While a member has no row the set
   waits. A waiting set does not hold up the rows behind it. A Send back or Reject takes its row
   out, so the set waits again.
2. When every member has a row, the step asks of each what a step asks of one: its Thread is
   stopped, its branch is at the approved commit and clean, the target is where Review showed it,
   Unknot, circuit-breaker, review-voice, no pull request.
3. The members are tried in turn with `merge-tree`. A conflict stops the set and names the Task,
   the ones before it and the files.
4. In a detached scratch worktree each member becomes one commit on the one before it, of the files
   the trial came to, with the project's hooks. One whose files a hook changed stops the set. **No Task's branch or worktree is written before the set lands**, so there is
   nothing to put back.
5. The rows get their commits (`landing`) in one transaction. Then the project's checks run once, on
   the last commit, which holds all of them.
6. Everything in 2 but circuit-breaker is asked again, and that the project's checks are still the
   ones that ran. In one board transaction every member's verdict is written, then
   the target is fast-forwarded once to the last commit, then the transaction commits.

**A crash.**

| Ended | Git | Board | Next step |
|---|---|---|---|
| before the fast-forward | target unmoved, a scratch worktree left | rows `merging` | shown as stopped; the scratch is removed and the set starts again |
| after it, before the commit | target holds every `landing` | rows still there | records every member, merges nothing |
| after the commit | merged | Done | worktrees not yet removed are left, as for one Task today |

If the target holds some of the commits and not others (a person moved it back), the set stops and
says so. Taken apart, each row is then recorded or merged by the step for one Task.

**Schema (next free number, 26).** `merge_set_tasks(task_id PRIMARY KEY, set_id, project_root,
key)`. It has no foreign key on purpose: a deleted Task stays a member that has no approval, so the
set waits and says so, rather than landing fewer Tasks than were chosen.

**IPC.** `merge_set_look(tasks)`, `merge_set_make(tasks)`, `merge_set_break(set)`. None takes a
path. `merge_queue_list` also answers the sets. Make and Break hold the repository's merge lock, so
neither comes between a step and its rows.

**Refused as members:** a Task outside Review, with no worktree or branch, in another set, with an
open or merged pull request, or with Orbit's candidate in Review. A set with a member
whose agent works in a container stops where the project has checks, as such a Task does alone.

## Not built

- `fan_out` in the coordinator stays out, for D11's reason. A set is a person's choice.
- The commits between the first and the last are not checked one by one. Review says the checks
  run once on all of them together.
- The checks run in a fresh checkout, so one that needs installed packages has to install them.
