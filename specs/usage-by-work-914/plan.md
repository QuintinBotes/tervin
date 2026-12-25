# Usage by Task, branch and pull request (#914)

## What is recorded already

| Link | Where it is recorded |
|---|---|
| Thread to Task | the launch's own Run in the ledger (`runs.thread_id`, `runs.task_id`), `Thread.launch.task_id`, `tasks.thread_id` for the holder now |
| Thread to branch | `Thread.git_branch`, written from the worktree Tervin cut; the Task's own branch for the Thread that holds it |
| Task to pull request | `pull_requests`, what `gh` last reported for the Task's branch |
| Thread to conversation | the session id each `thread.started` carries, `launch.continues` |

No existing command returns the ledger's Task links, or a recorded pull request without running
`gh`, and reading every Thread's events through `thread_events` would send whole timelines to the
window to add up four numbers. So this adds **one read-only command, `usage_by_work`**, with no
argument. **No schema change.** The host scopes it to the open project, as `insights_series` is.

## What a total is made of

The unit is a conversation, not a Thread: Threads that share a runtime's session id (a UUID), or
that record which Thread they went on from, are one.

- `token_scope: running_total`: the largest report of the conversation, never a sum.
- `token_scope: turn`: the reports are added up.
- no scope: the adapter did not establish it. The largest report, always marked incomplete, since
  what it covers is not known.
- Money (`total_cost_usd`) is a running total from both runtimes that report it.
- A total that went down, a fork, a Thread it went on from that is no longer stored, a report
  without its input or output count, a turn that failed or reported none after the last total, and
  events deleted by retention under a sum each mark the figure incomplete.
- Two forks of one Thread are one conversation also when that Thread was deleted.
- A conversation that also ran outside the project is in no total, because its report cannot be
  divided. How many there are is said.
- A pull request holds a conversation only where its Task ran on one branch: `pull_requests` does
  not record the branch it was noted for.
- A conversation that reported nothing is counted as one that did not report, never as zero.
- A conversation linked to two Tasks, or two branches, cannot be split and is "not linked".

## What changes outside the command

- `claude/normalize.rs` marks its counts `running_total` where the result's `modelUsage` states
  them all (#194's recorded session, and the vendor's cost-tracking page, which also says a resume
  restores the total). The fallback without `modelUsage` stays unmarked, and a result that states
  no money no longer repeats the last one's.
- `local/mod.rs` marks its counts `turn` and forgets the last turn's before the next, which a
  server that reported none would otherwise have repeated.
- A session continued under a new Thread records that Thread in `lineage.continued_from`, a new
  field in the Thread's JSON. Codex may give the session a new id, and nothing else says so.
  `lineage.parent` is a fork's (#915) and is only read here. Whether a fork's running total starts
  at zero or goes on from its parent's has not been observed, so the two are never added, the
  figure is incomplete, and a sentence under the tables says why.

## What it does not do

No price table, no estimate, no chart. No link from a name: a project is matched by path.
