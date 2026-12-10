# Pull requests through `gh` (spec 043 US3, #144)

Decided by the owner on 2026-12-10: build it now, through `gh`; every create and every merge is the
person's press; approving a Task with an open pull request records the verdict and its commit and
leaves the branch alone; Merge is its own button; no timer.

## Protected surfaces

- **IPC, four commands in `work.rs`.** `pr_status(task_id)` reads. `pr_check_log(task_id, link)`
  reads one failed job's log. `pr_create(task_id, shown)` and `pr_merge(task_id, shown)` write,
  each carrying what the person was shown, and each refused when the host no longer finds the same.
  `task_verdict` and `gate_answer` gain `head`, the commit the window showed beside Approve.
- **Board schema, one step (6), one function `pull_request_step`.** `verdicts.head` and a
  `pull_requests` table holding the pull request GitHub last reported for a Task. The table is what
  Approve reads, so an approve offline still leaves an open pull request's branch alone.
- **Outbound.** `locate("gh")` in `tervin-app/src/pull_request.rs`: `SECURITY.md` and
  `nothing_leaves_this_machine.rs`.
- **Ledger.** A fifth moment: each `gh` write is a Run, `Actor::Human`, naming host and repository
  and never the title or body. The seal is unchanged.
- **Rules engine: unchanged.** The press goes through `RulesEngine::evaluate` as the person's
  command: a deny refuses, an ask is answered by the press itself through `resolve_request`, so the
  audit rows and the fingerprint setting apply.

## Merge, in order

Task in Review; the pull request open, not a draft, and the one shown; the newest verdict an
Approve on the pull request's current commit; every check passed or skipped; no merge queue; Rules; all of that again; then
`gh pr merge N --repo github.com/o/r --squash --match-head-commit <approved commit>`, so GitHub
itself refuses any other commit. Never `--auto`, `--admin` or `--delete-branch`.

## Where this departs from tasks.md

- No `pr_send_to_agent`: the window sends the ticked rows it drew through `thread_send`, as US1's
  comments do. Reading them again in the host would send text nobody was shown.
- The commit is the branch's tip, not the worktree's `HEAD`: the pull request is from the branch.
