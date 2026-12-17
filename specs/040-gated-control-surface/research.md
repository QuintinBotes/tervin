# Research: who is on the other end of `ctl.sock`

Observed on this Mac (Darwin 27.2.0) on 2026-11-19 with a throwaway program, Python's `socket` and
`ctypes` calling the same libc functions the Rust code calls, a Unix socket in a temporary
directory and real child processes. Not taken from memory. The Rust unit tests in
`crates/tervin-app/src/peer.rs` observe the same answers through the code that ships.

## R1: the peer's process id (T001 a)

| Case | `LOCAL_PEERPID` | `LOCAL_PEEREPID` |
|---|---|---|
| A child process connected and still alive | the child's id | the child's id |
| The same, after the child exited | `ENOTCONN` (57) | not asked |
| A child that connected, wrote, and exited before `accept` | `ENOTCONN` | not asked |
| This process connected, then a forked child wrote on the inherited descriptor | the forked child's id | the forked child's id |

So the id names the process that last used the connection, which is the connecting process at
accept. Once the endpoint is no longer connected the call fails rather than naming an id that may
have been reused; an endpoint stays connected while any descriptor for it exists, in another process
or in flight in an `SCM_RIGHTS` message (review round 3), so a failure says the connection is gone
and never that no process could hold it. A connection that another process still holds keeps answering with the last user's id
even after that process has exited, so its id can be reused while it is still named (review round 2;
the plan concedes that race in review-gate.md A.7). tokio's `UnixStream::peer_cred()` asks `LOCAL_PEEREPID`, the effective id a delegated
socket can carry; the plan asks `LOCAL_PEERPID` directly, because the question is which process
holds the connection rather than on whose behalf it says it acts.

## R2: a process's parent and start time (T001 b)

`proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &info, 136)` returns 136 bytes for a process of this user,
with `pbi_ppid` and `pbi_start_tvsec`/`pbi_start_tvusec`. For a process of another user it fails
with `EPERM`: launchd (pid 1, root), a root daemon and `_corespeechd` all did. A pid that does not
exist fails with `ESRCH`. So a walk upward from a shell in Terminal.app stops at `login`, which is
root's, with `EPERM`; a walk from a Tervin pane's shell reaches the pane's child before any process
of another user, because Tervin starts the shell directly.

## R3: the reuse window (T001 c)

`LOCAL_PEERTOKEN` is available and returns an audit token, whose sixth and eighth words are the id
and the id's version (`(…, 59633, 100021, 90489353)`). It would not close reuse even for the first
link: review round 1 read XNU's code, which builds the token from whatever process holds the last
user's id when it is asked, and nothing reads a parent's version, so the rest of the chain would
still be read by id.

Chosen instead: start times. A recorded pane child is matched only when its id and its start time
both equal what was read when the pane was spawned, so a dead pane's id reused by another process
does not match. Along the chain, a parent always started before its child, so a parent whose start
time is later than its child's is a reused id and the walk answers "could not establish".

Revised after review round 1 (start times move with the calendar clock, so the order of two of them
proves nothing) and round 2: the parent-older-than-child guard is gone. Each parent is read, then the
child again, and the child's parent must be unchanged, since a parent that exits reparents its child
to launchd at once. The pane child's match still compares start times, but as two copies of one
stored kernel value, which no clock change alters. The first link is guarded since the re-plan
(`replan-part-a.md`, item 3.5): the peer and its process are read again after the walk, so a sole
client that left is refused; the case where another holder keeps the connection is conceded.
