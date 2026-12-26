# Fork a Thread into a new worktree (#915)

**Surface**: one new IPC command, `thread_fork(thread_id) -> ThreadStartResponse`. No schema column.

1. `Capabilities.fork`. Partial on Codex's app-server: `thread/fork` into another directory was
   accepted live on codex-cli 0.169.0 under a new id
   (`a_real_thread_resumes_where_it_ran_and_forks_anywhere_else`); no live prompt has been sent to
   the copy. Unsupported, with what to do instead, everywhere else, `codex exec` included.
2. `AgentRuntime::fork`, refused by default. Codex always sends `thread/fork`, never `thread/resume`,
   and never falls back to `codex exec`, whose resume would write into the original conversation.
3. `thread_fork` builds a `ThreadStartRequest` from the parent's launch record and goes through
   `launch_thread`, so placement, the profile check, the mode check, the arbiter and registration are
   a composer launch's. It passes no prompt.
4. Never wider than the parent: same profile identity, same recorded mode or no fork. A Thread of a
   Task or a Role is refused: its hold is one agent's, and a copy without it would be wider. Session
   grants are keyed by Thread id, so none carry over.
5. The worktree is cut at HEAD of where the parent runs, and the repository on its record stays the
   parent's (that is where the deny rules are read). No worktree, no fork: it never shares a tree.
   Uncommitted changes are not carried over, and the question on the card says so before the press.
6. The parent is `Thread.lineage.parent`, a field already in the `threads.json` column and unused
   until now. Nothing writes the parent's row, conversation or worktree.
7. Refused during a turn: what a copy of half a turn holds has not been observed. Asked before the
   worktree is cut and again before the agent starts.
8. `LaunchRecord.can_fork`, in the same JSON column, is what the parent's own session said: a Codex
   that fell back to `exec` is on record in no sandbox a copy could be held to.
