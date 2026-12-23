# A Task in review is still readable after a restart (#851, item 1)

**Seen** on 2026-12-22 in the real window: after a restart, Review said a Task's worktree "is outside the open
project" and still offered Approve and merge.

**Cause.** `AppState::worktrees` is the only thing that widens the project confinement. It is filled when a Thread is
registered, so a checkout an earlier process cut is in no registry.

**Change, host.** `thread_worktrees`, which the window asks before it reads any checkout, first takes back what an
earlier Tervin recorded. It takes no argument, so nothing a caller names decides what is taken back. A checkout enters
the registry only when all of these hold:

1. git lists it as a worktree of the open project's repository, and it is not the open project itself;
2. it is `<worktrees_dir>/<thread id>`, the one place `place_thread` and a Task's launch cut one;
3. Tervin's own row for that Thread id, or for the Task of this project that holds the Thread, records that exact path;
4. the Thread did not start in a directory of the repository beside the open project, nor from another checkout of it;
5. git, asked from inside it, says it is still a checkout of that repository (`is_checkout_of`), which refuses a link
   or another repository put in its place.

The Task's row is read as well because deleting agent history deletes the Thread's, and the Task stays in review.

**Not at startup.** Each checkout costs a few git processes, and a launch should not wait for them. The sidebar's count
asks `thread_worktrees` when the window mounts, and Review asks it before each read.

**Change, window.** Approve waits until the Task's own checkout has been read, and says why when it could not be. It
does not apply where Approve is about something else: an Orbit candidate, which has its own wait, and a pull request
GitHub has already merged.

**Not changed.** No command takes a new argument, no schema changes, and `confined_to_project` still asks the registry
and never the shape of a path. A pane and an agent cannot reach `thread_worktrees`: it is the window's IPC, and
`tervin ctl` and `tervin mcp` have no verb for it. Removal is as before: git's refusal, never `--force`.

**One more field, for item 2.** `ApprovalRequest.call_id` is the runtime's own id for the call a request holds, set by
the arbiter where it already noted that id. It decides nothing and no grant is keyed on it: Trace reads it to draw that
call as waiting on a person rather than as running.

**What this does not make readable.** A worktree the stack's `stack-partner` cut is recorded on its Task but was not cut
by Tervin, so it stays outside, as before a restart too. Approve now says so instead of being offered blind.

A checkout committed in full reads as an empty diff: Review draws working-tree and index changes, and the verdict bar
says so. "Read" here means git answered for the Task's own checkout, not that every commit was shown.

## Review

One Codex review of the finished change (gpt-6.3-astra, high, read-only), 2026-12-23. Verdict: changes needed.

| # | Finding | Outcome |
| --- | --- | --- |
| 1 | High: a Thread cut from another checkout of the same repository was taken back for this one, with the wrong `repo` | Fixed: the recorded launch repository must be the open one. A row older than that record is held to the other rules. |
| 2a | High: a link put in the place of a checkout already registered was followed | Fixed for every registered checkout: a root that is a link grants nothing. |
| 2b | High: an entry survives a project switch | Not changed. A checkout this process cut has always done so, and the window lists again for the project it opened. |
| 3 | High: a link at the project's directory inside the checkout led Review out of it | Fixed in `review_dir`. |
| 4 | High: a verdict on a Task shown with no checkout can merge one attached since | Not fixed: it was so before, and binding a verdict to the checkout shown is a change to the verdict's contract. Reported. |
| 5 | High: committed work and a later commit are not in the diff that was read | Not fixed: it was so before, and the verdict bar says the first half. Reported; the text above claims no more. |
| 6 | Medium: a refresh kept Approve on the last read | Fixed: a read under way counts as not read. |
| 7 | Medium: the project's failure was drawn over a Task's change that was read | Fixed. `send_back_carries_nothing_while_the_tray_is_not_on_screen` hid its tray that way and now fails both reads. |
| 8 | Medium: after a lane is picked the project's change can stay on screen | Not fixed: it was so before, and is the arena's own flow. Reported. |
| 9 | Medium: a removal during the restore left an entry behind | Fixed: the directory is looked for again after the insert. No test: the window between the two is not one a test can hold open. |
| 10 | Low: two tests proved less than their names | Fixed: the Task is in review with its Thread's row gone, and a link to another checkout of the same repository is refused. |
