# Plan: the queue stops when a commit hook changed the files (#825, from #857)

**The question.** A commit hook of the project can stage or amend while Tervin makes its squash, so
what lands holds something Review did not show. Until now it landed, checked but unseen.

**The decision built here** is the stricter answer, taken as a default and listed for the owner: stop,
say which files, move nothing. To undo it, revert the one `fix` commit. There is no schema step, IPC command
or setting behind it.

## What a hook can do to the content (git 2.54, each hook tried in a real repository)

| Git step | Hooks that ran | Hooks that could change the tree that lands |
|---|---|---|
| `git commit` of the squash | pre-commit, prepare-commit-msg, commit-msg, post-commit, reference-transaction, post-index-change | pre-commit and reference-transaction by staging, post-commit by amending |
| the queue's `git rebase` | pre-rebase, prepare-commit-msg, post-commit, post-checkout, post-rewrite, reference-transaction, post-index-change | prepare-commit-msg and post-commit by staging, post-commit and post-rewrite by amending; post-checkout, post-rewrite and reference-transaction by staging, which the squash then commits |
| `git merge --squash` of an Approve without the queue | post-merge | post-merge by staging, before the commit |
| `git merge --ff-only` | post-merge | none before the target has moved |

A hook that amends from inside `git commit` or the rebase itself (pre-commit, prepare-commit-msg,
commit-msg, post-checkout) makes that command fail, and what the hook committed outlives it.

## The change (as built after the review)

1. `GitService::commit_given` makes both squashes. It compares every commit made with the tree Tervin
   gave git. Where one differs, or a hook's own commit outlived a failed one, the branch is put back
   by name and only from that commit, its files follow by a two-way `git read-tree`, and the answer is
   `GitError::HookChanged` with the files and the commit that holds what the hook wrote. Trees only,
   so a hook that rewrites the message never stops anything.
2. `squash_branch` compares with the tip it was given; `merge_squash`, which Approve uses where nothing
   is ahead, with the approved commit. That path has the same gap and would be the way round the
   queue's refusal, since approving again usually takes it. The commit is made on the target there, so
   the target is put back.
3. `unhooked_rebase` compares the queue's rebase with the same commits replayed by `git merge-tree`,
   which runs no hook and is the merge the rebase itself uses. A normal rebase differs from what Review
   showed and not from this. Where the difference is no evidence of a hook (a merge driver of the
   project's own, attributes that change on the way, a replay that failed) the rebase stands.
4. `approved_at` no longer takes a hook's changed commit, left by an older step, for what was approved.

Hooks stay on, and nothing passes `--no-verify`.

**No loop.** The refusal names the files and the commit holding them. Once the branch holds them the
hook changes nothing and the next try passes. A hook that changes files at every commit (a build
number) never passes; that is the decision's cost and is in the report.
