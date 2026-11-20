# Round 3: the access mode (revision 3), the last round

Run 2026-11-19 by the worktree session with `codex exec --sandbox read-only -c model_reasoning_effort=high`, brief `docs/superpowers/plans/2026-11-19-040-review-brief-round3.txt`, against review-gate.md revision 3, Part A only. The verdict below is everything after the last `tokens used` line of the run, unedited.

```text
133,387
P1. An outside request can be handled and audited as coming from a pane after the sole client closes. An outside client sends `{"verb":"open-tab"}`. Tervin samples its PID, then the client exits before the process lookup. If ordinary process churn reuses that PID for a pane descendant, the walk checks the replacement, `open_tab` emits the event, and the `requested` row names the pane. The dead client cannot receive the reply, but the handler and audit run before Tervin tries to write it. A.7 names reuse while another process holds the connection. This case needs no second holder because Tervin already saved the PID. The working tree widens the gap by queuing the walk and obtaining the pane list before the first process read. See `ctl.rs:690–701`, `ctl.rs:333–338`, and `peer.rs:125–145`. [XNU peer PID lookup](https://github.com/apple-oss-distributions/xnu/blob/main/bsd/kern/uipc_usrreq.c#L810-L832)

P2. Round 2’s `ENOTCONN` finding is partly closed. Revision 3 correctly concedes that another holder can keep the endpoint connected after the writer exits. A.2 and research R1/R3 still equate “no process holds the other end” with disconnection. If an outside client passes the descriptor in an `SCM_RIGHTS` message and closes its copy before the recipient receives it, the queued message can still hold the endpoint open. The kernel checks whether the endpoint is connected. The working-tree comment in `peer.rs:84–89` also retains the broader claim that closure prevents matching a reused PID. [XNU queued descriptor references](https://github.com/apple-oss-distributions/xnu/blob/main/bsd/kern/uipc_usrreq.c#L2149-L2164)

P2. Round 2’s startup refusal is partly closed. A.5 now acknowledges that a newly opened pane can be missing from the lookup. A pane can also be visible and recorded while its spawn-time child identity is `None`. A startup `{"verb":"list-panes"}` can then get “without passing a pane Tervin has a record of.” The walk established that it found no matching recorded child identity. The working tree still uses the round 2 sentence, “without passing one of Tervin’s panes.” A.6’s description of `same user only` also overreaches. A detached pane process sending `{"verb":"open-tab"}` under `same-user` can get that origin even though it started in a pane. See `peer.rs:49–78`, `registry.rs:58–64`, and `state.rs:908–922`.

P2. The refusal points to a setting the working tree does not expose. Enable External control in Bridge, leave `ctl.mode` unset, and send `{"verb":"list-panes"}` from outside. The refusal directs the caller to “Any program running as you.” Bridge has only the enable switch and still says any program running as the user can reach the socket. The host already reports `mode`, but Bridge does not draw it. `SECURITY.md` and `docs/AGENTS.md` also lack the promised A.7 wording. See `ctl.rs:574–585`, `agents.tsx:671–745`, and `strings.ts:2071–2072`.

P2. A.7, A.8, and the test paragraph still count `split-pane` after its removal. An admitted `{"verb":"disclosure"}` would advertise an unavailable action if A.8 were followed literally. The tree correctly serves eleven verbs and reports three acting verbs. See `cli.rs:43–71` and `ctl.rs:747–802`.

P2. The audit completeness claim exceeds the existing handler. From a recorded pane, send `{"verb":"send-text","pane_id":"gone","text":"hello"}` after the target has been removed. The handler returns “No pane gone in this window” before writing a `requested` row. A.6 needs to account for this path if it is to satisfy SC-002’s promise for admitted acting requests. See `ctl.rs:1078–1092`.

P3. Round 2’s shared-connection finding stands as conceded. A.7 covers the case where a pane process and an outside process use the same connection, including an ordinary pane write that causes the outside process’s earlier line to inherit its attribution. I found no additional route that returns a successful verb reply to a live outside client under `spawned`.

This was a read-only source review. I changed no files and ran no tests.

Part A: NO-GO
```
