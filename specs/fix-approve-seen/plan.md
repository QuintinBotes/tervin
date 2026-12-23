# Approve merges only what Review showed (#853), and a closing database is not called damaged (#854)

## #853

**Today.** Approve sends a Task id. The host merges whatever commit the Task's branch is at when it gets there. Review
draws uncommitted changes only, so the commits that are merged were never on screen, and a commit made after the read,
or a checkout attached after it, goes in with the rest.

**What each route already binds.**

| Route | Bound today by | Change |
| --- | --- | --- |
| Plain Task, squashed at once | nothing | `shown`, below |
| Merge queue | the row's `tip`, `target` and `settling`, from the approval on | the approval itself takes `shown`; the row binds the rest as before |
| Arena lane, picked | `head`, the lane's commit | `shown` as well, which also covers its uncommitted files and the branch merged into |
| Attached checkout | nothing | `shown`: a Task drawn with no checkout says so, and is refused once it has one |
| Orbit's candidate | `orbitCut`, compared whole, and the diff of that range on screen | none |
| Open pull request | `head`, then `MergeShown` and `--match-head-commit` | `shown` as well, so the commit recorded is one Review drew |
| Pull request GitHub merged | nothing: an Approve with no commit was taken as this | `shown` names the pull request's number; nothing is merged here |

**The identity.** `work::Shown` is one of three things a person can have been shown:

- `checkout`: the merge base, the head commit, the branch it is merged into and `work`, an id of what no commit holds;
- `nothing`: the Task has no checkout, so an Approve merges nothing;
- `merged`: GitHub has merged pull request `number`.

**Reading it.** `task_change(task_id)` is one new read-only IPC command. It answers with `Shown` for the Task's recorded
checkout and, for a checkout, the diff of base..head over the whole repository, because that is what a squash takes.
The window names a Task and never a path or a commit. The checkout goes through `review_root`, as every read of one
does, so a worktree that is outside the project stays unread and Approve stays closed on it.

**Order.** The window asks `task_change` first and reads the uncommitted diff after it. A change between the two makes
the identity older than what is drawn, and the host refuses. The other order would let it through.

**Checking it.** `still_shown` reads the same thing again and refuses with a sentence that names what moved. It runs
under the verdict lock, for every Approve that is not of Orbit's candidate:

1. before anything is stopped or recorded, so a stale press does not stop an agent;
2. in `merge_queue::admit`, after the Thread has been confirmed ended, which is the last look before a row is queued;
3. in `squash_for_verdict`, inside the board's transaction and just before `git merge --squash`, which is given the
   commit id and not the branch.

A missing `shown` is refused (`verdict_unseen`). An older window that sends none gets that sentence.

**`work`** is `GitService::work_id`: git's status with every untracked file, the diff of tracked files, and an untracked
file's size and times. Contents of untracked files are not read, since one can be of any size. Nothing of it is merged;
it is here because Review showed it, and because an edit an agent made after the read is a reason to look again. It
shares its reading with the token `operation_continue` already checks.

**Window.** Review draws the committed change with the component Orbit's candidate has, above the uncommitted one.
Approve waits until both are read for the chosen Task. After a lane is picked the change set on screen is the lane's:
the choice was made before the list knew the checkout, and was dropped.

**Not changed.** No schema step. `thread_start` and launch failure are not touched. Send back and Reject take no
identity: neither merges.

**Tests seen to fail without it.** With the comparison always passing: `what_moved_after_review_was_read_is_named_and_not_merged`,
`a_checkout_attached_after_review_showed_none_is_not_merged`,
`an_approve_pressed_before_github_merged_the_pull_request_is_not_taken_as_one_after_it`,
`a_commit_an_agent_made_while_it_was_being_stopped_is_neither_merged_nor_queued` and
`an_approval_of_what_review_no_longer_shows_is_not_queued`. With check 1 alone removed:
`an_approve_that_does_not_say_what_was_shown_is_refused_with_and_without_a_checkout`. With checks 2 and 3 removed: the
one about an agent being stopped. Check 3 has no test of its own: nothing in a test can act between it and check 2.

## #854

**Reproduced** by `a_file_another_process_is_closing_is_not_called_damaged`: this test binary, run again as a second
process, writes 2 MB and closes, over and over, while the first asks `refuse_if_newer`.

**Cause.** The last connection to close folds the WAL into the file from page 1 up. Page 1 holds the new page count
before the file has grown to it. `stamped_version` reads through an `immutable` connection, which takes no lock, and
SQLite calls a file shorter than its own count malformed (`lockBtree`, `nPage>nPageFile`).

**Change.** The two callers' connection sets `PRAGMA writable_schema = ON` before it asks. In SQLite that turns this one
comparison off for the connection; it is opened read-only and `immutable`, so nothing can be written through it. The
check still takes no lock, still opens no descriptor of its own on the database, and still leaves every byte as it was.
A file that really is short is found so by the ordinary open that follows, which waits for the lock first.

Not chosen: trying again after an error, which guesses how long a close takes, and reading the header with
`std::fs::File`, which drops this process's POSIX locks on the file.
