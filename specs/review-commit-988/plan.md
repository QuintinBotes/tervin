# Review commits, pushes, compares and edits a line (#988)

Owner, 2026-12-27: commit and push are two buttons, on the person's own press in the window. Push
shows the remote and the branch first, passes Tervin Rules and never forces. This replaces 045 T033
for this button only.

## New IPC commands (`tervin-app/src/review_commit.rs`)

Each names a checkout exactly as Review's other git views do (`review_git::checkout`): the project's
own, or a worktree Tervin cut and holds. None is reachable from `tervin ctl`, the MCP server, a
trigger, a routine or an agent; a test names every file that may mention them.

| Command | Does |
| --- | --- |
| `git_commit_offer(root)` | Branch, HEAD, the tree `git write-tree` makes of the index, that tree's diff against HEAD, and who git would name as author |
| `git_commit(root, shown, message)` | One `git commit -F -` |
| `git_push_offer(root)` | Remote, its push addresses without credentials, the remote branch, what would go, and the exact command |
| `git_push(root, shown)` | That one command |
| `git_compare(root, with)` | The commits since HEAD forked from a typed branch or commit, as one diff |
| `git_edit_line(root, path, shown, line, text)` | One line of one file |

## Rules each holds

**Commit**
- `shown` is the branch, HEAD and tree that were drawn. They are read again right before git runs,
  and any difference refuses. The diff drawn is of that tree object, not of the index, so what was
  read and what is compared are the same thing.
- git runs on a copy of the index, made while Tervin holds the index lock and found to be the shown
  tree. The copy becomes the index afterwards. Another git that stages meanwhile is refused.
- git's own staged-set commit: no `-a`, no path, so nothing unstaged is added.
- Hooks, signing and filters run as the person's own git runs them, with the login shell's PATH.
  A hook may change what is committed (a formatter does). Tervin does not undo that: it reads the
  commit back and names the files that differ from what was shown.
- The message goes on standard input. An empty one is refused.
- Refused during a merge, rebase, cherry-pick, revert or bisect, with a conflict unsettled, and
  while the agent in that copy says it is in a turn.
- Bounded at ten minutes; then SIGTERM to the whole session, and SIGKILL five seconds later. The
  branch is read afterwards whatever git answered, so a commit that landed before a slow post-commit hook is
  reported as made.

**Push**
- The remote is git's own answer (`branch.<name>.pushRemote`, `remote.pushDefault`,
  `branch.<name>.remote`), else `origin`, else the only remote. The remote branch is always the same
  name. A Task's branch cut from `origin/main` has that as its upstream, and is not pushed there.
- The refspec is `<the full commit id shown>^0:refs/heads/<branch>`: no `+`, no `--force` in any form,
  and a configured `remote.<name>.push` or `push.default` is not consulted. `--no-follow-tags` and
  `--recurse-submodules=no`, because neither a tag nor another repository was shown.
- The offer is read, compared with what was shown, put to Rules, and read and compared again,
  because a rule that wants a fingerprint can take minutes.
- A branch known to be behind the remote gets a reason and no button. A rejection is reported as
  one. No forceful step is named or offered.
- A branch with no upstream gets one after the push, by `git branch --set-upstream-to`.
- A remote fetched from another address than it is pushed to is not described by what was fetched.
- A run that timed out or failed with no rejection is `Unobserved`: nobody saw whether it landed.

**Both** carry the checkout they were drawn in, and are refused in any other. Both pass Tervin Rules as the person's own command and publish-guard where installed (026 T042:
at commit and at push), and append one Run to the Ledger.

**Compare**: the typed text goes to `git rev-parse --verify --end-of-options <text>^{commit}`; only
the full ids that answers reach `git diff`.

**Edit a line**: `shown` is the blob id in the drawn diff's header. The file on disk must hash to
it, or nothing is written. The write is Reject's own (`reject_hunks`, #589): beside the file, then
renamed over it, with its mode kept and the file checked once more. `.git` and any path through a
link are refused. The line's own ending is kept.

## Known limits

- git reads the remote's address itself. One changed in the moment between Tervin's last reading and
  git's is not caught: git takes no address that it would also track.
- The line writer is Reject's: a folder swapped for a link, or another editor's save, in the moment
  between its last check and its rename is not caught.
- `git add` of an untracked file is still done in a pane: Review stages tracked changes only.
- `push.default=upstream` with another name on the remote is not followed; the target shown is.
