# What waits after an Approve lands only as Review showed it (#857)

Extends `specs/fix-approve-seen/plan.md`, findings 5, 8 and 11. Finding 6 (edits made while settling a conflict) is
documented behaviour and is not touched.

## Schema: board step 23

Two nullable columns, both added by `merge_queue::base_step` in the batch, after both tables exist:
`merge_queue.base`, the merge base Review showed, and `verdicts.base`, the branch the approved pull request merged into.
Additive, no backfill. NULL means "a build before 23 wrote this, and nobody can say what was shown", and is refused.

## 1. A queued row and its merge base

`admit` stores `Shown::Checkout.base`, or the base of Orbit's cut. `approved`, which runs before a step writes anything for
the row, compares it with `merge_base(target now, the approved commit)` and stops the row if they differ.

Once a step has rebased the branch, or a person has settled its conflict, the approved commits sit on `onto` and the base
is `onto`. That needs no second column: the branch holds `onto` exactly when a step put it there.

A target that only moved forward has the same merge base, so the ordinary queue is unchanged. One that took some of the
branch's own commits has another, and is refused too although less would land: the person was shown something else.

A row with no base stops with "approved in an older Tervin", and Approve in Review replaces it. A row whose commit is on the
target already is still only recorded: `recovered` runs first.

## 2. A pull request's base

`approve_commit` stores `Shown::Checkout.pull_request`. `merge_refusal`, which both the window and Merge read, refuses
where it is not the branch the pull request merges into now, and where an older build stored none; Approve again records it.
The read that finishes a Task whose approved commit GitHub merged asks the same, so a pull request pointed elsewhere and
merged on GitHub waits for a person's Approve.

The base is GitHub's branch name. That branch being reset on GitHub is not seen by this.

## 3. A checkout outside the project

**Which the partner makes**: `stack-partner implement` runs `git -C "$root" worktree add -q -b "$branch" "$wt" HEAD`
(`plugins/stack/bin/stack-partner`, line 528), so it is a worktree of the project's repository and shares its objects.
`partner::observe` finds it in the same `git worktree list` and writes that path and branch on the Task;
`a_finished_implement_run_sets_the_tasks_branch_and_worktree_from_git_and_not_from_stdout` holds that with the real
wrapper. No partner was run for this.

**Rule** (the coordinator's decision): `commands::review_read_root` admits a path outside the project that is not a
Thread's only where one unfinished Task of this project records exactly that path, git's worktree listing for the
project's repository names it on the branch that Task records, and git still says it is a checkout of that repository
(`is_checkout_of`, so a link or a rewritten `.git` in its place is not one). It is then narrowed to the open project's
place in it, as a Thread's is.

**Reads only.** `task_change`, `git_diff` and `review_attribution` use it. `git_apply_hunks` and everything else keep the
narrower rule, so Accept and Reject are refused there; `TaskChange.outside` tells the window, which then says so instead of
offering them.

A separate clone fails the listing. Approve stays off, and the sentence says how to bring its branch into the project's
repository at the same path, after which it is read.

## Tests

Real repositories, real SQLite. Each refusal was run once with its fix taken out, and these failed:

| Taken out | Failed |
| --- | --- |
| the queue's comparison of bases | the two `a_target_moved_back_below_...` tests in `merge_queue.rs` |
| `onto` as the base after a rebase | 11 in `merge_queue.rs`, ordinary retries among them |
| the queue's refusal of a row with no base | `an_approval_an_older_tervin_queued_...` |
| Merge's comparison of the pull request's base | `an_approve_does_not_stand_for_...` in `pr_loop.rs` |
| Merge's refusal of an Approve with no base | `an_approve_an_older_tervin_recorded_...` |
| the same comparison before a Task finishes by itself | `an_approve_does_not_stand_for_...` |
| the Task's record, its branch, or git's listing, each alone | `a_worktree_no_task_of_this_project_...` in `review_outside_checkout.rs` |
| git's word that it is still a checkout of the repository | `another_repository_or_a_link_...` |
| `outside` in the window | `a_checkout_tervin_did_not_cut_...` in `review.verdict.dom.test.tsx` |

An Orbit candidate whose target moved back is stopped by an older refusal, "not where its candidate meets the current
branch", before this one is reached.

## Review

