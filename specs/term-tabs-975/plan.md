# Side tabs that show the pull request (#974): the one new IPC command

## What is needed

A side tab names the pull request of the branch its folder is on: its number and state. No
command answers that. `pr_status` takes a Task and reads checks, review threads and the board.
`launchpad` lists the first fifty open pull requests with no branch, so it cannot match one.

## The command

`tab_pull_request(path)` in `crates/tervin-app/src/pull_request.rs`, called by
`api.tabPullRequest` from `ui/src/surfaces/terminal/sidetabs.ts`.

1. It reads the row `tabs.pullRequests`. Unless that is `true` it refuses with `switched_off`,
   before git or `gh` is looked for, and it reads it once more just before `gh` runs.
2. `path` goes through `status_of`, so `confined_to_project` decides it: the open project, or a
   worktree Tervin cut from the open project's repository and no other's. The branch is git's
   answer and never the caller's.
3. `origin` must name one repository on github.com (`pr_destination`, `is_repository`).
4. One `gh pr list --repo --head --state all`, the run `pr_status` already makes, through the same
   `Gh`. The answer is the checkout, the branch, the number, the state and whether it is a draft: no title.

It writes nothing: no board row, no Task, no audit row.

## The switch

The row `tabs.pullRequests`, off by default, under Settings, Layout. It is not in the appearance
record (review round 1): each window writes that record whole, so a second window would put back a
yes taken back in the first. `settings.toml` does not hold it, because a file a program can write
must not turn on a request that leaves the machine. The switch draws what was stored, so a write
that failed leaves it where it was and says so.

## When it runs

When a side tab is on a branch not read before, and when Tervin reads the branch again (a command
ended, the window got focus, the tabs or their settings changed) and the last answer is over two minutes old. One at a time. Nothing at
startup unless the switch is on and the tabs stand at the side. No timer.

## Branch and changed lines

`git_status` and `git_diff`, unchanged. A folder outside the open project is refused by both: the
tab keeps the last answer and says it is old, or says it was not read.

## Tests

- `nothing_is_asked_of_gh_while_the_switch_is_off` drives the command's body with a recording `gh`.
- `a_side_tab_reads_only_the_branch_git_reports_for_a_folder_in_the_project`.
- `nothing_leaves_this_machine` and `SECURITY.md` name the read.
