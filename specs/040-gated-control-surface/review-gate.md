# Review gate: the control socket's access mode, its origin, and `split-pane`

**Status**: **closed.** Round 3 ran on revision 3 the same day and returned **Part A NO-GO** (one P1,
four P2), recorded unedited in `reviews/round3.md`. Round 3 was the last, so **Part A is taken out**
under the review rule; its findings are in plan.md, "Part A taken out after round 3", and the work
built for it is kept unmerged on the local branch `wave-6-040-access-mode-held`. Part B was GO in
round 1 and is held with it, because Part A is its only consumer. Nothing in this file is built on
the wave branch.

Revision 3. Round 2 ran on revision 2 the same day and returned **Part A NO-GO** (one
P1, two P2) and **Part C NO-GO** (two P1, four P2), recorded unedited in `reviews/round2.md`.
**Part C is taken out** rather than given the mechanism its findings ask for (a rule scoped to the
socket, a byte-exact match, a decision path outside the shared pending set, a hand-off the window
acknowledges, a directory the window may not replace): its findings are recorded in plan.md and its
tasks are DEFERRED. Revision 3 answers Part A's round 2 findings in "Round 2 findings and answers"
and puts Part A alone to round 3, the last. Revision 2. Revision 1 was written 2026-11-19 against `4ee9e946` (`v3-p4-models`). Round 1
ran the same day and returned **Part A NO-GO** (three P1, two P2), **Part B GO** and **Part C NO-GO**
(two P1, one P2), recorded unedited in `reviews/round1.md`. Revision 2 answers every finding in
"Round 1 findings and answers" at the end, and the parts above are amended to match. Each round is
recorded unedited in `reviews/round<N>.md`. At most three rounds per part; a part
with no GO after round 3 is taken out and its tasks are marked DEFERRED.

This is the written plan the protected surfaces need before any change: the control socket's verbs
(every verb gains an access check in front of it), the audit's contents (the origin of an acting
request), the rules engine's policy (how a control request is rated), and the IPC surface (one
field more in the answer `ctl_status` and `ctl_set` already give). Three parts, each to be judged
GO or NO-GO on its own. `set-status` and `launch-task` are not in this round: FR-007 puts one verb
in each pull request, and this branch carries `split-pane`.

Observed facts the design rests on are in `research.md` (T001), taken on this Mac on 2026-11-19.

## Part A: who may use the socket (US1, FR-001 to FR-003, FR-009, FR-012)

1. **The setting.** A `kv` row `ctl.mode` beside `ctl.enabled`. `same-user` widens; anything else,
   the row absent, or a read that fails is `spawned`, so the gate fails narrow. Settings writes it
   through the existing `settings_set`, which already writes any row, `ctl.enabled` included, so no
   command is added. `CtlStatus` (the answer of `ctl_status` and `ctl_set`) gains `mode`, read back
   from the row, so Settings draws what the host will enforce rather than what it sent.
2. **The caller's process id.** `getsockopt(fd, SOL_LOCAL, LOCAL_PEERPID)` on the accepted stream,
   read again after each request line is read (revision 2; revision 1 read it once at accept). Observed (research.md R1): it names the connecting process; it fails with
   `ENOTCONN` once no process holds the other end, though a connection another process still holds
   keeps answering with the exited writer's id (revision 3; A.7 concedes the race that leaves); with a descriptor shared across `fork`, it names the last process that used
   the connection. `LOCAL_PEERPID` and not tokio's `peer_cred()`, which asks `LOCAL_PEEREPID`, the
   delegated id a socket may carry, because the question is which process holds the connection.
3. **Descent.** `peer.rs` walks parent ids with `proc_pidinfo(PROC_PIDTBSDINFO)` (`pbi_ppid`,
   `pbi_start_tvsec`, `pbi_start_tvusec`; the call `agent-runtime/src/isolation.rs` already makes).
   At each step, a process whose id and start time equal a recorded pane child is
   `Descended { pane_id }`. After reading a parent `X`, the walk reads the child again and requires
   its parent still to be `X`; a changed parent is `CouldNotEstablish` (revision 2, which removed a
   clock-based guard). Reaching launchd (parent id 1 or 0) is `NotDescended`. A read that
   fails (`EPERM` for another user's process, `ESRCH`) is `CouldNotEstablish` with the reason, and
   so is passing `MAX_ANCESTRY` = 64 steps (a login shell, a multiplexer and a build tool nest a
   dozen deep at most; 64 bounds a chain built to be long). `TERVIN_PANE` is never read: any
   process can set it.
4. **Recorded pane children.** `PtySession` records its child's id and start time once, right after
   spawn (`portable_pty::Child::process_id` and one `proc_pidinfo`). `TerminalRegistry` lists them;
   `AppState` asks whichever supervisor is in force. For a daemon-held pane the record crosses the
   daemon socket (Part B).
5. **The check.** Each request line is read (bounded, as today), then the mode is read, then:
   under `spawned`, anything but `Descended` is answered with a refusal and the line is not parsed,
   so no verb, read or act, is reached. The refusal names which cause (FR-012: the mode excludes
   the caller), what was established, and where to change it:
   - not descended: "Tervin answers only programs started in one of its panes. This one's parent
     chain, as it is now, reaches launchd without passing a pane Tervin has a record of; a program
     that detached from a pane, and one started by a pane that opened a moment ago, read the same. To let any program running as you use the socket, choose
     Any program running as you under Settings, in Bridge."
   - could not establish: "Tervin could not establish whether this program was started in one of its
     panes ({reason}), so it answered nothing. ..." and the same pointer. Never "not allowed".
   A refusal by the mode writes no audit row: the line was not read, so there is no actor or action
   to record, and a row per refused connection would let any program running as the user fill the
   audit table by connecting in a loop.
6. **The audit row's origin.** Every acting verb's `requested` row carries the origin in its
   `detail` column, which those rows leave empty today: `origin: descent from pane <id>'s process,
   checked when the request arrived`, `origin: same user only` (under `same-user`, a caller outside every pane),
   or `origin: could not establish (<reason>)` (under `same-user` only, since `spawned` refuses it).
   No column changes and the actor text is untouched. `answer`'s rows are `resolve_request`'s and
   gain no origin in this change; that is said in `SECURITY.md`.
7. **What `spawned` is not.** A narrowing and not a boundary against a program already running as
   the user: such a program can edit the shell startup files every pane reads, or type into a pane
   through System Events, and connect from inside. Named in the documents with it (revision 3): a
   connection shared between processes is judged by whichever used it last, so a pane process that
   hands its connection to another program, or takes one from it, vouches for every line written on
   it; a debugger attached from a pane makes its target the pane's; and a writer that exits while
   another process holds the connection leaves a window in which its id can be reused. Settings, `SECURITY.md` and `docs/AGENTS.md` say
   this in words. The mode governs the socket's twelve verbs; the two AppleScript verbs are T031, an
   owner question, and still answer under `ctl.enabled` alone, which `SECURITY.md` says.
8. **`disclosure`** gains `access_mode` and `acting_verbs`, the latter from one list in `cli.rs`
   (`CTL_ACTING`: `send-text`, `open-tab`, `answer`, `split-pane`).

Tests (T008), over a real socket: a real `tervin ctl` started inside a real `/bin/sh` on a real
`PtySession` is answered; the same binary started by the test process is refused under the
default; `same-user` answers it; a double-forked child is refused; the refusal names the setting;
the audit row's `detail` names the pane; all twelve verbs are refused from outside. The existing
tests, which connect from the test process, set `same-user` first and say why.

## Part B: a daemon-held pane's child crosses the daemon socket (T004, T005)

`PaneStatus` (the daemon's answer to a spawn and to `List`) gains `child: Option<{ pid,
started_sec, started_usec }>`, `None` when the child could not be read. `PROTOCOL_VERSION` 5 to 6,
for the reason every step before it was taken: an app at 6 reading a 5 daemon's panes would see no
child in any of them and refuse every caller in a daemon-held pane under the default, with a
"could not establish" that is about the build and not the caller. Skew is refused at hello instead,
naming both numbers. The app asks `List` once per socket connection, which is one round trip.

## Part C: `split-pane` (US2, FR-004, FR-005, FR-007), taken out after round 2

Kept as written for the record; nothing in it is built. See plan.md, "Part C taken out".

1. **Wire and CLI.** `{ "verb": "split-pane", "pane_id", "direction": "right" | "down",
   "cwd"?, "tool" }`; `tervin ctl split-pane --pane <id> [--direction right|down] [<directory>]`.
   The directory is an operand, as `open-tab`'s is, rather than the spec's `--cwd`.
2. **Order.** The pane must exist in the main window (else refused naming the id; a quick terminal
   pane is refused). The effective directory is the one given or else the pane's own working
   directory; it passes the containment rule `open-tab` passes, from the same code moved into one
   function both call, and a name holding a whitespace run or a control character is refused.
   Then the `requested` row is written, then Rules decide, then the `decided` row, then, only on an
   allow, the event. Every refusal before Rules is audited as `open-tab`'s are.
3. **Classification: held for the person by default.** `evaluate_subject(action,
   ActionKind::ToolCall, &Subject::Control { verb: "split-pane" }, ctx, Answering::Policy)`, where
   `Subject::Control` is a new arm in `rules_engine::classify::Subject`, rated High with the reason
   "`split-pane` was asked over Tervin's control socket by a program outside Tervin; a request from
   outside is held for you unless a rule you wrote allows it." No new `ActionKind`. High means every
   split is held, and the socket refuses a hold with its own sentence (round 1 answers), resolving the
   request as denied so nothing is left pending. A split happens only where no deny or always-ask
   rule matches and an **`Exact`** allow rule the person wrote equals the action text, which is
   `split-pane --pane <id> --direction <d> <dir>` with the effective directory always present.
   `decide` skips other allow patterns for `Subject::Control`. No grant can cover it: a hold is never
   approved, and `ActionContext::external` carries no Thread or workspace place.
4. **The window.** `ctl://split-pane` carrying `{ paneId, direction, cwd }`, emitted only on an
   allow, listened for in `App.tsx` beside `ctl://open-tab`, which finds the store's pane whose
   backend id is `paneId`, activates its tab and focuses it, and splits it through the pane tree's own
   split with `cwd`. The reply claims only `handed_to: "window"`, and only when the emit succeeded. No command is added.
5. **The 054 tables.** `split-pane` is named in `every_ctl_read_verb_is_one_the_cli_defines`'s
   asked list and in the asks list of `crates/rules-engine/src/classify.rs`, so `tervin ctl
   split-pane` typed in a pane asks as every non-read verb does.

Tests (T014): a deny rule opens no pane and the caller is told why; the default holds and refuses;
an allow rule the person wrote hands the window `{paneId, direction, cwd}` and the reply claims
only that; the `requested` row precedes the `decided` row and both exist on denial; a directory
outside the project and home is refused by the containment rule; a gone pane is refused by id. The
rules engine's unit test holds the new arm's level and reason.

## Round 1 findings and answers

The threat model, said once because three findings turn on it. The owner's mode narrows who can use
the socket **by default**: a script, a tool or an agent started outside Tervin gets nothing until the
person widens the setting. It is not a boundary against a program already running as the user that
sets out to get in, and A.7 already conceded that route. Revision 2 names every form of it found in
round 1, so none is a claim the mechanism does not support, and closes each form that can be closed
without a new mechanism.

**A P1-1 (a descriptor carried to an outside process). Closed.** The origin is no longer read once at
accept. After each request line is read, `LOCAL_PEERPID` is read again (it names the last process
that used the connection, research.md R1) and the walk runs again, so a request written by an outside
process that was handed an admitted descriptor is judged as that process. What stays conceded, in
A.7: a pane process the outside program controls can write after it, and is then the process judged.

**A P1-2 (the first id reused between the write and the read). Conceded and stated.** The writer
exits after writing, another outside process still holds the connection, and a pane descendant is
given the writer's id before Tervin reads it. Neither `LOCAL_PEERPID` nor `LOCAL_PEERTOKEN` can tell
(the token is looked up by the same id). The window is between the request's write and Tervin's read
of the line, which the accept loop takes at once. It needs a program running as the user that sets
out to win a race for a process id, which is A.7's case; `SECURITY.md` and Settings name it.

**A P1-3 (a debugger in a pane adopts an outside process). Conceded and stated.** Darwin reparents a
traced process to its debugger, so the chain as it stands passes the pane. The check reads the chain
at the moment of the request; birth ancestry is not readable. A pane program that adopts an outside
process vouches for it, which is A.7's case by another door, and `SECURITY.md` says so.

**A P2-4 (start times move with the calendar clock). Closed.** The parent-older-than-child guard is
removed. Mid-chain reuse is closed without a clock instead: after reading parent `X`, the walk reads
the child again and requires its parent still to be `X`. A parent that exits reparents its child to
launchd at once, so an `X` that died and was reused before it was read is caught as a changed parent.
The pane child's match compares the start time the kernel recorded for it with the one read at spawn,
which is the same stored value whatever the clock does since.

**A P2-5 (wording). Closed.** The refusal says what was read and no more: "its parent chain, as it is
now, reaches launchd without passing one of Tervin's panes; a program that detached from a pane reads
the same." The Settings sentence beside the select states A.7 and that the two AppleScript verbs
follow only the switch. "same user only" is now supported by the walk itself: it read the writer's
process, which `proc_pidinfo` answers only for this user's processes.

**A P3 (connect-time read).** FR-001's "read at connect" is met by the first request's read; nothing
is answered before a request arrives.

**B P3.** Attach answers carry the child, a remembered exit carries `None`, and the wire tests cover
both.

**C P1-1 (command rules authorising a split; whitespace collapsed by `Exact`). Closed.** Only an
`Exact` allow rule can allow a control request: `decide` skips `Prefix`, `Program` and `Regex` allows
when the subject is `Subject::Control` (deny and always-ask rules of every kind still apply, since they
only narrow). A directory whose name holds a run of whitespace or any control character is refused
before the rules, because `Exact`'s whitespace normalisation could not tell two such names apart.

**C P1-2 (an omitted directory resolved later by the window). Closed.** The host resolves the
effective directory itself: the one given, or else the named pane's own working directory. It passes
containment, it is in the action text the rules read, and it is the value handed to the window, which
opens the new pane there and nowhere else.

**C P2 (the quick pane; the leaf). Closed.** Only a pane in the main window can be split; a quick
terminal pane is refused by id. The listener translates the backend id to the store's pane, makes that
pane's tab active and that pane focused, and splits it, never whatever was focused. The emitter
reports whether the window was told, and `handed_to: "window"` is answered only then.

**C P3.** The audit rows are written as two checked writes: a `requested` row that cannot be written
refuses the split ("not recorded, so not done"). A held split is answered with its own sentence,
"A split asked over the control socket is held for you unless an exact allow rule you wrote covers
it, and the socket has no way to ask. No pane was opened; split it in Tervin." The dependency C.3
leans on is stated: `ActionContext::external` carries no Thread and no workspace place, so no standing
grant can match it.

## Round 2 findings and answers (Part A)

**A P1 (lines on a shared connection attributed to its last user). Conceded and stated, as A.7's
case.** Two processes can share one connection only through a descriptor one of them handed to the
other (`SCM_RIGHTS`, or inheritance from a process that connected first), and `LOCAL_PEERPID` names
the last process to use the connection, not the writer of each line. So when a pane process and an
outside program share a connection, an outside program's line can be judged as the pane process.
Every arrangement that produces the sharing has a pane process handing its connection out or taking
one in, which is the pane process vouching for the connection; A.7 now says that in words, with
`SECURITY.md` and the Settings sentence. On a connection only outside programs hold, round 2 found no
route to a verb or to a pane attribution.

**A P2-1 (a pane that opened a moment ago, or whose child could not be read). Closed by wording.**
The not-descended refusal now says the chain reached launchd "without passing a pane Tervin has a
record of", and names both cases that read the same: a program that detached from a pane, and one
started by a pane that opened a moment ago. The audit origin "same user only" claims no more.

**A P2-2 (A.2 and research.md overstated `ENOTCONN`). Closed.** A.2, research.md R1 and R3 now say
`ENOTCONN` holds once no process holds the other end; a connection another process still holds keeps
answering with the exited writer's id, which is the race A.7 concedes.
