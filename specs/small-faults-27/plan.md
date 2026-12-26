# A host that does not answer lets go of its Task (#884)

Fetch, Resume, a launch and the cleanup after a merge hold the Task while `ssh` or `git` talks to
the host. `ServerAliveInterval` ends a connection that died. Nothing ends one that is alive while
the program on the host hangs, so the Task stays held until the window closes.

- Every wait in `tervin-app/src/remote.rs` gets a bound. Five minutes for a question, a launch and
  a resume: `git-service` gives the same to a `git` on this machine, because a checkout of a large
  repository is slow and not stalled. Thirty minutes for `git fetch`, which moves data.
- Past it Tervin ends its own `ssh`, answers, and the Task is free again. It sends no kill to the host.
- The answer says Tervin stopped waiting. It never says the run failed, ended or was not there:
  - asked whether an agent still runs: the existing "did not say" refusal, so nothing is fetched,
    resumed or removed;
  - a launch or resume before the part that starts anything was sent: the existing refusal;
  - after it: the existing "may have started" answer, and the claim stays;
  - removing the worktree: it may still go.
- No new command, argument, event or error code. No schema change.
- Not bounded: `ssh -G` and `ssh-keygen`, which are local; Reconnect's attach, which has its own limit.

Tests: `tests/task_on_host.rs`, a real `sshd` on loopback whose `tmux` or `git` is a script that
sleeps, with the bound set to seconds.
