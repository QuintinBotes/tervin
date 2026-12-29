# Review edits a run of lines, and opens a pull request from any pushed branch (#1016)

## New and changed IPC commands

| Command | Does |
| --- | --- |
| `git_edit_lines(root, path, shown, first, count, lines, drawn_in)` | Replaces `git_edit_line`: `count` neighbouring lines from `first` become `lines`, which may be more, fewer or none |
| `git_pull_offer(root, branch, base)` | Reads one pushed branch of `origin`: what its pull request would hold, one GitHub already has, or why there is none to open |
| `git_pull_create(root, at, draft)` | One `gh pr create`, on a press in a workspace window |

The two pull request commands are `tervin-app/src/pull_request/branch.rs`, a child of the module that
holds a Task's: the same `gh`, the same argument list, publish-guard scan, Rules, Ledger row and lock.

## Edit lines

- Held to the blob id in the drawn diff's header, as #988's one line is: the whole file on disk must hash
  to it, so the lines are the ones that were drawn. The write is Reject's own (`replace_drawn`), which
  keeps the mode and refuses a link. `.git` is refused.
- A line that is typed back as it was keeps its own ending. A new or changed line takes the ending of the
  line in its place, else of the last one opened. No line that was not opened is touched, with one
  exception: a file with no newline after its last line stays so when that line is removed.
- Refused: a line that is not UTF-8, or that holds a carriage return of its own, which a text box would
  turn into a line break.
- In the window: Edit opens one line; every other line of that hunk then says "Edit to here" and takes the
  run up to itself, keeping what was typed. ⌘Return saves, Escape gives back, Remove lines removes them.
  The window names the files its file panel holds unsaved, and the host refuses one of them.
- What is typed is kept under its project, checkout and file until it is saved or let go, and is read-only
  while a save is out. Where the file changed since, it stays on screen as text.

## Pull request from a branch

- Pushed means: this clone has it under `refs/remotes/origin/`. Nothing is fetched and nothing is pushed.
  A branch not there gets a sentence, the button to Commit and push, and no read of GitHub.
- An `origin` pushed to another address than it is fetched from is refused: what this clone holds under
  `origin/` may be the other repository's.
- Head and base are chosen among the pushed branches; base starts at the repository's default, which `gh`
  says, and which may be one this clone has not fetched: the view then says it cannot name the commits. Title and text start from the pushed commits the base lacks, and are the person's to change.
- An open pull request of the branch is shown in place of the draft. A merged one too, until the branch
  has moved on.
- Create sends back the repository, branch, base and the pushed commit it showed. All are read again
  before Rules and again after, because a rule can wait minutes for a fingerprint.
- Rules and publish-guard read it in the checkout it was drawn in.
- It takes the lock every verdict takes. An unfinished Task whose branch it is gets the pull request noted
  on the board, so an Approve waiting on that lock finds it open.
- Nothing in `ctl`, MCP, triggers, routines or agents reaches Create:
  `tervins_own_create_and_merge_are_reached_only_from_the_window` names the new files and commands.

## Known limits

- One run of lines inside one hunk at a time. More context has to be typed or edited in an editor.
- Forks are refused, as for a Task.
- What GitHub holds of the branch can be newer than this clone last saw; the commits named are this
  clone's, and the view says so.
- The writer's two races are Reject's (specs/review-commit-988/plan.md).
