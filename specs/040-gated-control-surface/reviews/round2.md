# Round 2: access mode and split-pane (revision 2)

Run 2026-11-19 by the worktree session with `codex exec --sandbox read-only -c model_reasoning_effort=high`, brief `docs/superpowers/plans/2026-11-19-040-review-brief-round2.txt`, against review-gate.md revision 2. Part B was GO in round 1 and was not asked again. The verdict below is everything after the last `tokens used` line of the run, unedited.

```text
121,414
A P1. The per-line lookup closes the round 1 descriptor handoff when the outside process is the last writer. It still cannot attribute individual lines on a shared connection. Suppose an outside helper writes `{"verb":"open-tab","tool":"helper"}` and a pane client sharing the connection writes its own `{"verb":"list-panes"}` before Tervin samples `LOCAL_PEERPID`. The helper’s line is first in the buffer, but the PID names the pane client. The tab request can pass the gate and get a `requested` row naming the pane. The pane client can be making its own ordinary request, with neither process trying to defeat the gate. I found no route that reaches a verb or produces a pane attribution on a connection used only by outside processes, within the stated threat model. [XNU peer PID lookup](https://github.com/apple-oss-distributions/xnu/blob/main/bsd/kern/uipc_usrreq.c#L810-L832)

A P2. A pane’s startup request can receive a refusal that overstates the evidence. With the in-process supervisor, let a new shell’s startup script call `tervin ctl list-panes` before `TerminalRegistry::spawn` inserts the session. The caller’s real chain passes through that pane’s child. The origin lookup has no record to match and can reach launchd, producing “without passing one of Tervin’s panes.” The same distinction matters when a live pane’s spawn-time identity could not be read. A.5 can say the walk found no recorded match, or report that the lookup was incomplete. See `registry.rs:23`, `registry.rs:58`, and `peer.rs:139`.

A P2. A.2 still says an exited caller can never be matched to a replacement PID. A connection can remain open in another outside holder after the writer exits. If the PID is reused before the process lookup, `ENOTCONN` does not protect that lookup. The deliberate PID race itself is P3 under A.7, as is the debugger case. The round 1 answer concedes both, but A.2 and research R1/R3 still make the stronger claim. Removing the timestamp-order test closes the clock rollback refusal. Re-reading the child’s parent catches the ordinary case where its parent exits and the child survives. The Settings caveat and AppleScript scope described in revision 2 are appropriate. [XNU connection and PID checks](https://github.com/apple-oss-distributions/xnu/blob/main/bsd/kern/uipc_usrreq.c#L810-L832)

C P1. Filtering to `Exact` still allows a different directory from the one in the rule. Take an allow for `split-pane --pane P --direction right /Users/me/project/build cache`. Send `{"verb":"split-pane","pane_id":"P","direction":"right","cwd":"/Users/me/project/build\u00a0cache"}`, where the second existing directory has a single nonbreaking space. Neither name has consecutive whitespace or a control character. `split_whitespace().join(" ")` makes them equal. A single trailing space in a directory name also disappears under that comparison. The round 1 whitespace finding remains open. See `policy.rs:95` and `policy.rs:934`.

C P1. An existing Exact allow written for a shell command can still authorize a socket action. If the owner has a shell utility called `split-pane` and wrote an Exact allow for `split-pane --pane P --direction right /Users/me/project/build`, a socket request with those fields matches that rule too. C.3 filters on pattern type. The current rule carries no subject scope, so the gate has no evidence that the owner authorized the socket request. See `policy.rs:180` and `policy.rs:645`.

C P2. Resolving omitted `cwd` on the host closes the round 1 profile-directory substitution at policy time. The approved directory can still disappear before spawn. For example, an Exact rule allows a split into `/Users/me/project/build`, and an ordinary clean removes `build` after the event is emitted. The PTY builder checks `is_dir` and falls back to `$HOME`. The shell then starts in a directory the rule did not name. See `pty.rs:709` and portable-pty 0.9.0 `src/cmdbuilder.rs:498`.

C P2. A successful event emission does not establish `handed_to: "window"`. An exact-allowed request can pass the host’s pane check just before the main webview reloads and loses its listener. Tauri’s emitter can return `Ok(())` with zero matching listeners, so the socket can report a hand-off when no window received it. See Tauri 2.11.5 `src/event/listener.rs:269`.

C P2. A held split can appear as an actionable approval. With no Exact allow, send a valid split while the window refreshes its approvals for an unrelated agent request. `evaluate_subject` inserts the split into the shared pending set before returning. The refresh can capture it before the socket removes it, leaving an approval card for a request the socket has already refused. C.3 needs a decision path that keeps the split out of the shared pending set. See `policy.rs:735`, `commands.rs:2489`, and `store.ts:7766`.

C. The written main-window check excludes the quick terminal, and the listener targets the named backend pane’s leaf. If that leaf is gone at delivery, there is no split target. The written emit order is correct. It requires a Rules allow and two successful audit writes before emission. The `decided` row can record the Rules verdict even when delivery later fails.

This was a read-only design review. I changed no files and ran no tests.

Part A: NO-GO
Part C: NO-GO
```
