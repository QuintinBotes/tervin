# Implementation Plan: A Thread survives the window

**Branch**: `spec-thread-daemon-911` | **Date**: 2026-12-26 | **Spec**: [spec.md](spec.md)

This plans the first slice only: a new Codex app-server Thread from the composer, in its own worktree, a
clean quit, the same build.

## 1. The holder (`crates/agent-runtime/src/hold.rs`, new)

`tervin --tervin-hold <socket> -- <program> <args…>`, dispatched in `main.rs` beside `--tervin-daemon`,
before a window or database exists. The app starts it with the agent's folder and environment already
applied (`apply_env`) and `setsid`. It takes a `flock` on
the hold record, spawns the agent in a process group of its own, and reports `Ready` or why the spawn failed, so `not installed` still reads as it does.
The socket is `a-<12 characters of the Thread id>.sock`: 19 bytes, inside the budget in `paths.rs:100`.

Control is one JSON object per line and output is a binary frame, as on the daemon's socket. It is a
protocol of its own, version 1.

| App to holder | Holder to app |
|---|---|
| `Hello { protocol, build }`: look, own nothing | `Welcome { protocol, build, holder, agent, owners, owned, ended }` |
| `Take`: become the owner | `Taken { through, state }`, then output from that byte |
| `Write { id, line }` | `Wrote { id }`, or `WriteFailed { id, reason }` |
| `Done { through }`: handled, free it | `Output { stream, offset, at, bytes }` |
| `Detach { through, state }` | `CaughtUp { offset }`: everything before it was printed before this `Take` |
| `Stop`: accepted before `Hello`, and the same in every version | `Detached`, `Exited { status, at }`, `Refused { reason }` |

- **Looking is free.** A connection that never sent `Take` changes nothing when it goes. There is one
  owner; another `Take` is refused with the owner's process id.
- **The holder decides who owned the agent last.** If it processed `Detach`, the agent is held, whether
  or not the app read `Detached`. If the owner's connection ends without one, it ends the agent. The next
  app asks the holder and assumes neither.
- `Wrote` is sent after the bytes are in the agent's pipe, so an approval's delivery report means what it
  means now (`Delivery::PassedOn`). Writes are done on a thread of their own, so an agent that is not
  reading never stops `Stop`.
- Ending the agent is: close stdin, 3 s, kill its process group, reap it, then look at the group again
  and report what is left. The holder is the parent and has not reaped yet, so the id cannot be another's.
  A command that left the group is not seen; ARCHITECTURE.md says so.
- `Done` frees bytes; only `Detach` is a hand-over. Unhandled output past 64 MiB stops the read. The
  number is far above a turn's text and small enough for several Threads on a 16 GB Mac.
- Each pipe has a reader of its own, and `Exited` follows the last output byte. stderr keeps its last
  64 KiB and says how much it dropped: it is diagnostics and never protocol.
- After 24 h with no client it ends the agent and goes on holding the ending and the unread output.
- The peer is read with `LOCAL_PEERTOKEN` and its program with `proc_pidpath_audittoken`, on every message
  that owns or stops. `peer.rs:162` has the second half only, for Apple events. Unreadable is refused.
- `SIGTERM` is Stop. The holder leaves when the agent is gone and either an app
  has taken the ending or Stop asked for it.

It logs nothing the agent said and nothing from the environment.

## 2. The adapter

`LaunchConfig` gains `hold: Option<Hold>`; `None` is today's spawn, unchanged. With it,
`codex/app_server.rs::open` gets its stdin, stdout, stderr and end from the holder instead of a child.
Two calls are added to the runtime interface, refused by default as `fork` is, and offered as a
capability with a reason where absent:

- `AgentSession::detach() -> HeldState`: take no input; wait for `Wrote` on what was sent and for the
  answer to every request of Tervin's own (a steer acknowledged later would lose its prompt event);
  finish the line being read; answer nothing; close the event channel; return the offset and the state.
  An open MCP form makes it refuse.
- `AgentRuntime::take_back(held, config) -> LaunchedSession`: no `initialize`, no `thread/start`, no
  prompt. It restores the state and reads to `CaughtUp`, keeping requests in one ordered list from which
  `serverRequest/resolved` removes its own. What is left is then put to the arbiter. Today admission is a
  task of its own and a resolution removes nothing (`app_server.rs:1002-1039`, `:1062-1073`).

Codex's state is what `Shared` and `CodexNormalizer` hold that a later line depends on: session id,
model, sandbox in force, pending and applying, active turn, next request id, open requests **with their
parameters** (today only the id and kind are kept), ids seen, decided, accepted and declined, waiting,
bridge confirmed, tokens, raw counter. Beside it goes the host's part, as bytes the adapter does not
read: `AgentBlocks`' commands in flight with their output, start and attribution. Only the same build
reads either, so slice 1 owes no format to a later one.

Codex's approvals move from `decide` to `decide_reporting`, so an answer's delivery is reported. `detach`
must not reach `cancel_open`, and dropping the arbiter's wait must write `left_waiting` and not the
"stopped waiting" row. Events are stamped with the arrival time of the line's last byte.

## 3. The app (`crates/tervin-app/src/holds.rs`, new)

**The record**: `<data dir>/holds/<thread id>.json`, written and synced before the first prompt; if it
cannot be, the launch fails. `holds::refuse(thread, session, folder)` is the one question every path that
starts, resumes, forks, forgets, prunes, restores a checkpoint or removes a worktree asks, under a lock on
the `holds` folder so that two Tervins cannot both be told no. The start-up prune is handed the held
Threads (`state.rs:1429`), which today is an empty set. A Codex that falls back to `exec` is not held.

**One gate per held Thread** covers an answer from the press to `Wrote`: the rules read again, the row
recorded, the write confirmed. Detach takes the same gate, so an answer is either finished before it or
refused after it. A press refused this way says Tervin is quitting and the request will be asked again.

**One flag per held Thread**, `unstored`, set by any failed write of an event, Block, Run or audit row,
and never cleared. A Thread with it set is not detached.

**At quit**, in `RunEvent::Exit`, before the recorder closes: all held Threads side by side, five
seconds in all (`QUIT_WAIT`). Take the gate; withdraw the requests; `detach`; wait for the drain to end;
write the `left_waiting` rows and wait for them; check the flag; move the launch record off the row;
`Detach`. A Thread that misses any step is not detached.

**At start**: the window calls the new command `threads_take_back` after it has loaded the stored
Threads. For each record:

1. its lock is free: lost. Put the launch record back, read the agent's process id and start time, and
   say which of the three it is. `ESRCH` is not there; any other error is could not check
   (`terminal-core/src/process.rs:18` gives `None` for both today). Not there: the record goes;
2. connect, check the holder against the record, `Hello`. Another build, or owned: leave it, say why;
3. verify the placement as Resume does (`resume_placement`, `commands.rs:9508`), and read the stored rules
   and the project's again, strictly. Either fails: leave it, offer Stop;
4. register the worktree and notes folder, then `Take`, `take_back`, and the drain. The Thread keeps the
   state it had; registration must not set it to Starting (`commands.rs:8509-8514`).

The profile is not compared: the process is already running as what it was. Stop for a held Thread uses
`shutdown_and_wait`, and the record and the worktree stay until the end is confirmed.

## 4. The window

A switch in Settings, off. On the Deck: "held while Tervin was closed", "lost", "held by another
Tervin", "held by another build of Tervin", each from the host's answer. One notice after a return: how many
agents went on, and how many requests wait. Two texts call every `Disconnected` an ending today, the
inspector (`strings.ts:570`) and the Slack notice (`connect.rs:381`); a lost Thread gets its own. The
timeline merges the stored events with the new ones by id, because a launch announcement clears
`storedOnly` and with it the reason to load the older ones (`store.ts:5531`).

## Protected surfaces

| Surface | Change |
|---|---|
| IPC | One command, `threads_take_back`; new refusals in the commands named above |
| Approvals and audit | The `left_waiting` row, withdrawal at quit, requests asked again after a return, the rules read again at an approval, Codex on `decide_reporting` |
| Rules policy, ledger seal, SQLite schema, shell hooks, pane daemon protocol | None |

The built diff gets the one Codex review that CLAUDE.md and the brief ask for.

## Not known, and how each is found out

- Whether Codex gives up on a request left for hours, and whether a real turn goes on with no Tervin:
  T016, live and paid, the owner's.
- Whether macOS ends a holder whose app bundle was replaced: slice 2. Until then Settings does not say an
  update keeps the agent.
- Whether an agent asks macOS for folder access differently once the app is gone: T016.
- What one holder costs in memory: T015.
