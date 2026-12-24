# Plan: the two open leftovers of a Task on a host (#863)

Protected surface: two existing IPC commands, `remote_resume` and `remote_fetch`, gain a refusal.
No new command, no schema step in either store, nothing in the rules engine, approvals, the seal or
the hooks.

## 1. A Resume of an earlier run while the Task is launched again

A launch claims the Task (`thread_id`) and only then replaces the host fields, in a second write. A
refused launch puts them back and then releases the claim, also in two writes. Between either pair
the Task holds a claim and names the earlier run, and `resume_refusal` reads any claim as "not sent
back". A launch on this machine has the same gap for as long as its agent takes to start. One process
never refuses itself the Task's hold, so `hold_task` does not close it.

Fix: a session's name already ends in its launch's Thread id. A run belongs to the Task's claim only
if that ending is the claim's (`session_tail`), and a Resume or Fetch of any other is refused. Both
rows can be read in either order.

## 2. A Tervin that dies during the send

The claim and the host are on the board, the status and the branch are not, and nothing finishes them.
A handoff arena cut short is settled at startup and at each preview (`arena::settle_abandoned`), under
a hold no live process has. The same is done here.

- Before the claim the launch writes a `kv` row, `remote.sending:<thread>`: its Task, the time, and
  what finishing it needs. The row goes when the launch has finished or its claim has been released.
- After the claim and before the send, the branch and the host go on the board in one write
  (`begin_host_launch`). A refusal takes both back and releases the claim in one write
  (`refuse_host_launch`). Each is made only while the launch's own claim holds.
- `remote::settle_cut_short` reads each row under `hold_if_free`:
  - the claim is not that launch's: the row goes, nothing else;
  - the board does not name that launch's session: nothing was sent, and the claim is released;
  - it does: the agent may be running. The claim stays, and a Task nobody has moved since goes to In
    progress, the transition saying that Tervin could not confirm that the agent started. That is what
    a launch whose connection drops already leaves, so Reconnect, Fetch and Send back work as they do
    there. Nothing contacts a host.
- The finish writes the status and the host in one transaction (`finish_host_launch`), so a death
  between them no longer loses the host.
- A card In progress whose host never answered says so, and so does a Reconnect that finds no session.

## Not done

- No Ledger Run is written for a launch cut short, as none is for a launch on this machine.
- On a file system with no `flock` nothing says the launch is over, so nothing is settled there.
