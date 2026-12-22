# One Tervin holds a Task while it runs its agent (#786)

**Problem.** Each process knows only the agents it started. A second Tervin on the same board can
delete a Task, answer its verdict or archive it, and take the checkout from under the first's agent.

**Mechanism.** One lock file for each Task, `<board file>.task-locks/<task id>`, beside the
`<board file>.spec-lock` that already orders Spec edits between processes. The process that runs a
Task's agent holds an exclusive `flock` on it (`std::fs::File::try_lock`) from before the claim is
written until the last registered Thread of that Task is let go.

- *Crash*: the kernel releases the lock with the process, so nobody is blocked by a dead owner.
- *Reused pid*: no pid is written or read, so there is none to mistake.
- *Same process*: holds are counted in this process, and it is never refused by its own. Everything
  a window does to its own agents stays as it is, two windows opened with Cmd-N included.
- *Arena*: the lock is the Task's, so any one running lane holds it.
- *No board schema step.*

**Who takes it.** `attempt_launch` (kept in `LaunchAttempt`, then `ThreadRuntime`), a resume of a
Task's Thread, and a new Thread that continues a Task's session, for as long as the Thread is
registered. `delete_task`, `decide_verdict`, `finish_merged`, `arena::reserve` to the start of its
last lane, an archive that may remove a checkout, and the removal of an archived Task's checkout by
Stop Thread take it for as long as they run, so an agent cannot start under them either. Whoever
cannot take it answers `agent_elsewhere`, and Stop Thread keeps the checkout and says why.

**New refusals (IPC surface).** `task_delete`, `task_verdict`, `gate_answer`, `task_archive` (a
cancelled Task or one with an arena), `task_launch`, `arena_launch`, `thread_resume`, and
`thread_start` where it continues a Task's session. `pr_merge` and `pr_status` leave the Task in
Review after GitHub merged it, and say so.

**Not refused.** Recording an Approve on an open pull request, which stops and removes nothing
(unless it gives a reason over Orbit's verify, which is noted under the hold), and archiving a Task whose checkout stays. Both behave as before.

**Limits.**
- An owner whose agent finished its turn, or exited, still holds the Task until its Thread is
  stopped, the verdict is given there, or that Tervin quits. That is the ownership a window already
  applies to its own Threads, and the refusal says what to do.
- An agent that outlives a killed Tervin is not seen. Container launches have their own records.
- A Tervin built before this takes no lock.
- A file system without `flock` goes on without the check, as #463 decided for file writes.

**Proof.** `tests/arena.rs` runs its own binary as the second process, which launches real ACP
agents: owner alive, owner alive after its Thread stopped, owner killed with SIGKILL. The other
paths meet the same lock held by a Python process (`tests/support/other_tervin.rs`). The existing
tests are the owner-in-the-same-process case, now with real holds.
