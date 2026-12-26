# Implementation Plan: A Thread survives the window

**Branch**: `spec-thread-daemon-911` | **Date**: 2026-12-26 | **Spec**: [spec.md](spec.md)

This plans the first slice only: Codex app-server, composer Threads, a clean quit.

## 1. The holder (`crates/agent-runtime/src/hold.rs`, new)

`tervin --tervin-hold <socket> -- <program> <args…>`, dispatched in `main.rs` beside `--tervin-daemon`,
before a window or database exists. The app starts it with the agent's folder and environment already
applied (`apply_env`) and `setsid`. It takes a `flock` on `<socket>.lock`, spawns the agent in a process
group of its own, and reports `Ready` or why the spawn failed, so `not installed` still reads as it does.
The socket is `a-<12 characters of the Thread id>.sock`: 19 bytes, inside the budget in `paths.rs:100`.

Control is one JSON object per line and output is a binary frame, as on the daemon's socket. It is a
protocol of its own, version 1.

| App to holder | Holder to app |
|---|---|
| `Hello { protocol }` | `Welcome { protocol, holder, agent, attach, detached: { through, state }, ended }` |
| `Write { id, line }` | `Wrote { id }`, or `WriteFailed { id, reason }` |
| `Done { through }`: handled, free it | `Output { stream, offset, at, bytes }` |
| `Stop` | `CaughtUp { offset }`: everything before it was printed before this attach |
| `Detach { through, state }` | `Detached`, `Exited { status, at }`, `Refused { reason }` |

- It accepts one client. A second is refused with the first one's process id.
- `Wrote` is sent after the bytes are in the agent's pipe, so an approval's delivery report means what it
  means now (`Delivery::PassedOn`). Writes are done on a thread of their own, so an agent that is not
  reading never stops `Stop`.
- A connection that ends without `Detach` ends the agent: close stdin, 3 s, kill the group.
- `Done` frees bytes; only `Detach` is a hand-over. Unhandled output past 64 MiB stops the read. The
  number is far above a turn's text and small enough for several Threads on a 16 GB Mac.
- stderr keeps its last 64 KiB and says how much it dropped: it is diagnostics and never protocol.
- After 24 h with no client it ends the agent and goes on holding the ending and the unread output.
- `SIGTERM` is Stop, whatever the protocol. The holder leaves when the agent is gone and either an app
  has taken the ending or Stop asked for it.

It logs nothing the agent said and nothing from the environment.

## 2. The adapter

`LaunchConfig` gains `hold: Option<Hold>`; `None` is today's spawn, unchanged. With it,
`codex/app_server.rs::open` gets its stdin, stdout, stderr and end from the holder instead of a child.
Two calls are added to the runtime interface, refused by default as `fork` is, and offered as a
capability with a reason where absent:

- `AgentSession::detach() -> HeldState`: stop taking input; wait for `Wrote` on what was sent; finish the
  line being read; answer nothing; close the event channel; return the byte offset and the state.
- `AgentRuntime::take_back(held, config) -> LaunchedSession`: no `initialize`, no `thread/start`, no
  prompt. It restores the state, reads to `CaughtUp`, and only then puts open requests to the arbiter.

Codex's state is what `Shared` and `CodexNormalizer` hold that a later line depends on: session id,
model, sandbox in force, pending and applying, active turn, next request id, open requests **with their
parameters** (today only the id and kind are kept, `app_server.rs:224-227`), ids seen, decided, accepted
and declined, waiting, bridge confirmed, tokens, raw counter. It is a struct with a version number. A
recorded copy of each released version is a test fixture, so a build that can no longer read one fails
here and not on somebody's Mac. The next request id carries on, so a late answer to the old app's
request matches nothing.

`detach` must not reach `cancel_open`, and dropping the arbiter's wait must write `left_waiting` and not
the "stopped waiting" row. Events are stamped with the arrival time of the line's last byte.

## 3. The app (`crates/tervin-app/src/holds.rs`, new)

**At launch**: eligible when the setting is on and the Thread is Codex app-server on the host with no
Role, Task or limit. The holder's and agent's ids and start times go in `LaunchRecord.held` before the
first prompt; if that cannot be saved the launch fails. It is the JSON column, so there is no schema
change. A Codex that falls back to `exec` is not held.

**At quit**, in `RunEvent::Exit`, before the recorder closes: all held Threads side by side, five
seconds in all (`QUIT_WAIT`). Withdraw their requests so that a late press finds nothing; `detach`; wait
for the event drain to end with every row stored; write the `left_waiting` rows and settle the recorder;
then `Detach`. A Thread that misses any step is not detached.

**At start**: the window calls the new command `threads_take_back` after it has loaded the stored
Threads. The host has by then read `rules.toml` and the project's rules. Under `state.verdicts`, for each
row with `held`:

1. the lock is free: lost. Read the agent's process id and start time and say which of the three it is;
2. connect; the peer's id and start time must be the row's; `Hello`;
3. refused, or a state this build cannot read: leave it, and say why;
4. verify the placement as Resume does (`resume_placement`, `commands.rs:9508`) and register it, the
   notes folder and the project's rules **before** a request can be asked. If the placement does not
   verify, do not take it back; offer Stop;
5. `take_back`, register through `register_launched_thread`, start the drain.

The profile is not compared: the process is already running as what it was.

`thread_resume`, `thread_forget`, `threads_forget_all`, `thread_fork`, `thread_stop`, checkpoint restore
and `remove_thread_worktree` ask one function, `holds::standing(thread)`, before they act. Stop on a
Thread not taken back signals the holder, then waits for its lock and for the agent's process to go; if
that is not seen, it is unconfirmed and the worktree stays.

## 4. The window

A switch in Settings, off. On the Deck: "held while Tervin was closed", "lost", "held by another
Tervin", "held by an earlier Tervin", each from the host's answer. One notice after a return: how many
agents went on, and how many requests wait.

## Protected surfaces

| Surface | Change |
|---|---|
| IPC | One command, `threads_take_back`; new refusals in the commands named above |
| Approvals and audit | The `left_waiting` row, withdrawal at quit, requests asked again after a return |
| Rules policy, ledger seal, SQLite schema, shell hooks, pane daemon protocol | None |

The built diff gets the one Codex review that CLAUDE.md and the brief ask for.

## Not known, and how each is found out

- Whether Codex gives up on a request left for hours, and whether a real turn goes on with no Tervin:
  T016, live and paid, the owner's.
- Whether macOS ends a holder whose app bundle was replaced: T013 with a copied binary; the owner's real
  `.app` in T016.
- Whether an agent asks macOS for folder access differently once the app is gone: T016.
- What one holder costs in memory: T015.
