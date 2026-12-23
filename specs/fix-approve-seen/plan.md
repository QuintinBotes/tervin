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

- `checkout`: its path and branch, the merge base, the head commit, the branch it lands on (`into`, or `pull_request`
  for the branch an open one merges into on GitHub) and `work`, an id of what no commit holds;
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

## Review

One read-only Codex review (gpt-6.3-astra) of the finished diff: CHANGES REQUESTED, 18 findings. "Before" marks one the
change did not introduce.

| # | Finding | Outcome |
| --- | --- | --- |
| 1 | The branch named beside Approve came from another read than the one sent | Fixed: `the_branch_named_beside_approve_is_the_one_it_sends_and_not_the_listings` |
| 2 | A checkout attached between the listing and the change read was approvable while Review said there was none | Fixed: the identity holds path and branch, the window compares them and the host again. `a_checkout_attached_while_review_was_reading_is_not_offered_until_the_listing_names_it` |
| 3 | `admit` recorded its own reading of the branch | Fixed: the row takes the commit that was shown. No test can act between the two reads |
| 4 | The branch a squash lands on was read again and not compared | Fixed in the squash and at admission, `lands_where_shown`. Git has no lock for the moment between that read and `git merge`, so that gap stays. No test can act between the two reads |
| 5 | A queued row keeps no merge base, so a target reset below it widens what lands (before) | Not fixed: the row needs a column, which is a schema step |
| 6 | A conflict a person settled can carry other edits within the same number of commits (before) | Not changed: ARCHITECTURE.md records that what a person makes of the conflict is what is merged. Owner's decision |
| 7 | An arena's Approve beside an open pull request became a local squash once it was closed (before) | Fixed: `an_approve_of_a_lanes_open_pull_request_squashes_nothing_once_it_is_closed` |
| 8 | An open pull request's change was drawn from the project's branch, not the one GitHub merges into | Fixed: `an_open_pull_requests_change_is_drawn_from_the_branch_it_merges_into`. The base is not kept with the verdict, which would be a schema step; Merge names it again and refuses one that moved since that was drawn |
| 9 | Orbit's candidate was drawn for the project's directory only, and merged whole (before) | Fixed for every committed range: `review_is_given_every_file_a_squash_takes_and_none_of_what_no_commit_holds` |
| 10 | A replacement ref lets git merge other files than Review read (before) | Fixed by refusing, as a rebase does: `a_task_whose_commit_is_replaced_by_another_is_not_merged` |
| 11 | A partner's checkout is outside the project, so Review cannot read it and Approve stays off (before, #851) | Not changed: which paths outside the project Review may read is a decision of its own. Send back and Reject work |
| 12 | A press that ended after another Task was chosen read the first one again | Fixed: `a_press_that_ends_after_another_task_was_chosen_reads_that_task_again` |
| 13 | Orbit's override reason was kept although the Approve was then refused | Fixed: `an_approve_refused_because_the_change_moved_keeps_no_reason` |
| 14 | Three refusals said something had moved when that was not observed | Fixed, and their words are asserted |
| 15 | `Store::open_current` could fold in a newer board's WAL while refusing it (before) | Fixed: `a_refused_database_is_byte_identical_after_the_refusal` now opens both ways |
| 16 | An arena test sent an identity the host would refuse | Fixed |
| 17 | The closing-process test could pass with no writer, and nothing showed a short current file is refused | Fixed: the rows are counted; `a_workspace_cut_short_is_still_refused_by_the_open_that_follows` |
| 18 | "Not shown here" beside the committed change | Fixed |
