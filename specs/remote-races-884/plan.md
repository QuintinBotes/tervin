# Plan: one agent on one run on a host (#884)

Protected surface: `remote_resume`, `remote_fetch`, `remote_reconnect` and the commands that take a
Task's hold (`task_verdict`, `gate_answer`, `task_delete`, a launch) gain a refusal. No new command, no
schema step in either store, nothing in the rules engine, approvals, the seal or the hooks.

## The cause

The issue suspected that Resume, Fetch and Reconnect check and act without one hold over both. Half of
that is right. Resume and Fetch do take the Task's hold (`hold_task`, a lock file both Tervins see) over
the check and the act. It fails them in three ways, and Reconnect takes none:

1. What they check is a report this process heard earlier, and no hold makes that report current. The
   host is the only one that knows whether an agent is there. (Rows 1 and 2.)
2. A process never refuses itself the hold, so the same window can send the Task back in the middle.
   (Row 3.)
3. A Reconnect's writes name the Task and not the run they are about. (Row 4.)

So: act only on what the host says under the hold, make the hold exclusive for the length of the act,
and write about a run only where the board still names it.

## What changes

- **The host decides.** A resume's script gives tmux one `if-shell -F`: where every pane of the run's
  session is dead, open the agent's window. tmux runs the test and the window in one client's command
  with no other client's between, so two scripts that both saw the run ended start one agent, however
  late one of them is and whatever became of the session meanwhile. A session that is gone is made
  again, and tmux refuses a second of one name. An answer tmux does not give starts nothing. Fetch asks
  the same question before it fetches, with the call removal after a merge already made. (The first
  version listed the panes and named the next window number. The review showed that the number can be
  given again: see review-round1.md.)
- **The agent's own `sh` enters the worktree** or ends, because tmux starts a pane in the home directory
  where its `-c` is gone.
- **`hold_task_alone`**, for Resume and Fetch. While it is held this process refuses its other holds of
  the Task, saying what it is doing, and it is refused while there are any. Nothing waits: no lock and no
  transaction is held over the connection, only a mark on this one Task, and other Tasks are untouched.
- **The board says a run was seen.** A resume that started records `last_seen_at`. A report that a run
  ended or was gone counts only if that time has not changed since the host was asked, so the other
  Tervin's card stops saying "ended" and its Fetch and Resume ask for a Reconnect.
- **A write names its run.** `set_task_last_seen` and the new `end_host_run` take the session and refuse,
  in their transaction, where the board names another; `end_host_run` also where this run was seen
  since. A time never goes backwards. The record of which CLI ran names its session too.
- **A Reconnect the board refuses detaches**, and Fetch lets the Task go before it asks what is left.

## Not done

- A resume whose connection drops after the host was ready may start its agent a moment later. Another
  Tervin's Fetch in that moment sees no agent: it fetches what was committed, and the late agent's work
  is not fetched. Where the worktree has been removed by then, the CLI does not start.
- A command on the host that never ends keeps its Resume or Fetch, and so the hold, until the window is
  closed. `ssh` ends a connection that is lost, not a command that hangs.
- "No session" is read as "no agent", as before. An agent that outlived its tmux session is not seen.
- A launch is not made exclusive. Two launches never share a worktree.
