# Implementation Plan: A Thread survives the window

**Branch**: `spec-thread-daemon-911` | **Date**: 2026-12-26 | **Spec**: [spec.md](spec.md)

This plans the first slice only: a new Codex app-server Thread from the composer, in its own worktree, a
clean quit, the same build.

## Where the build stands

T001 to T004 are built (2026-12-26), without the `hold` capability: until T005 to T010 nothing set
`LaunchConfig.hold`, and a capability nobody can use would be a claim. Sections 1 and 2 below say what
was built where it differs from the first draft. Sections 3 and 4 are still a plan.

## 1. The holder (`crates/agent-runtime/src/holder.rs`; its protocol and client in `hold.rs`)

`tervin --tervin-hold <socket> <client> <build> <unattended ms> <program> <args…>`, dispatched in
`main.rs` before `--tervin-daemon`, before a window or database exists. The app starts it with the
agent's folder and environment already applied (`apply_env`) and `setsid`. It takes a `flock` on a lock
file **beside the socket** and named from it, so two holders never share a name, spawns the agent in a
process group of its own, and says on stdout that it runs or why it did not, so `not installed` still
reads as it does. The socket's path is the caller's, and T007 is to use
`a-<12 characters of the Thread id>.sock`: 19 bytes, inside the budget in `paths.rs:100`. A socket
left at that path is replaced under the lock; anything else there is left alone and the start refused.

Every message is a length, a kind and a body: JSON for control, bytes for output. One framing instead
of the daemon's two, because a handed-over state can be as long as output. It is a protocol of its
own, version 1.

| App to holder | Holder to app |
|---|---|
| `Hello`: look, own nothing | `Welcome { protocol, build, agent, owners, owned_by, ended }` |
| `Take { build }`: become the owner | `Taken { through, state }`, then output from that byte |
| `Write { id, line }` | `Wrote { id }`, or `WriteFailed { id, reason }` |
| `Done { through }`: handled, free it | output: stream, offset, time, bytes |
| `Detach { through, state }` | `CaughtUp`: everything printed before this `Take` came before it |
| `Stop`: accepted first, and the same in every version | `Detached`, `Exited`, `Refused { reason }` |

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
- `CaughtUp` is sent when all that was read is sent and the pipe is empty, looked at under the lock the
  reader reads under. An agent that prints for 30 s without a pause gets it then, so a withdrawal is
  also honoured after it.
- `Detach` waits until each line its owner sent is in the agent's pipe or refused by it. An offset the
  owner was not sent, or that goes back, is refused.
- Each pipe has a reader of its own, and `Exited` follows the last output byte. If something the agent
  started still holds the pipe 1 s after it, `Exited` says the output was `cut`. stderr keeps its last
  64 KiB and says how much it dropped: it is diagnostics and never protocol.
- After 24 h with no owner it ends the agent and goes on holding the ending and the unread output.
- The peer is read with `LOCAL_PEERTOKEN` and its program with `proc_pidpath_audittoken`, on every message,
  before its body is read. `peer.rs:162` has the second half only, for Apple events. Unreadable is refused.
- An agent nobody ever took is ended after 30 s: the launch that asked for it is gone.
- `SIGTERM` is Stop. The holder leaves when the agent is gone and either an app
  has taken the ending or Stop asked for it.

It logs nothing the agent said and nothing from the environment.

## 2. The adapter

`LaunchConfig` gains `hold: Option<Hold>`; `None` is today's spawn, unchanged. With it,
`codex/app_server.rs::open` gets its stdin, stdout, stderr and end from the holder instead of a child.
Two calls are added to the runtime interface, refused by default as `fork` is, and offered as a
capability with a reason where absent:

- `AgentSession::detach() -> HeldState`, then `hand_over(state, host)`, which is the `Detach` itself:
  between the two the app stores what the adapter read, and can still end the agent instead. `detach`
  waits without a limit of its own, so the app gives it one. It is: take no input; wait for `Wrote` on what was sent and for the
  answer to every request of Tervin's own (a steer acknowledged later would lose its prompt event);
  keep the byte the line being read started at; answer nothing; close the event channel; return the offset and the state.
  An open MCP form makes it refuse, and so does anything Tervin sent that has no answer, given up on or
  not, and a turn that was told to stop and still runs.
- `AgentRuntime::take_back(config) -> (LaunchedSession, host)`, the holder being `config.hold`: no `initialize`, no `thread/start`, no
  prompt. It restores the state and reads to `CaughtUp` before it returns, keeping requests in one ordered list from which
  `serverRequest/resolved` removes its own. What is left is then put to the arbiter. Today admission is a
  task of its own and a resolution removes nothing (`app_server.rs:1002-1039`, `:1062-1073`).

Codex's state is what `Shared` and `CodexNormalizer` hold that a later line depends on: session id,
model, sandbox in force, pending and applying, active turn, next request id, open requests **with their
parameters** (today only the id and kind are kept), ids seen, decided, accepted and declined, waiting,
bridge confirmed, tokens, raw counter. Beside it goes the host's part, as bytes the adapter does not
read: `AgentBlocks`' commands in flight with their output, start and attribution. Only the same build
reads either, so slice 1 owes no format to a later one.

Codex stays on `decide`: `decide_reporting` would change what the ledger seals for a person who has not
turned this on, and an answer's delivery is already waited for, because `detach` waits for every approval
to end and each ends after `Wrote`. It gives the arbiter no
report, so T005 needs one of its own for the gate below. `detach`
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

## Decided for T005 to T011, before they were built (2026-12-26)

- **The record is a file and no schema changes.** `<data dir>/holds/<thread id>.json`, 0600 in a 0700
  folder, written beside itself, synced and renamed. It holds the Thread, Codex's session id, the folder
  and worktree, the profile's id, the build, the three paths a `Hold` needs, the holder's and the agent's
  process id with start time, the launch record while Tervin is closed (whose `identity` is a digest) and
  why it was not handed over. No title, prompt, output, environment or secret. One that cannot be read
  still speaks for the Thread its file is named after, so a refusal does not go away with it.
- **Whether a holder is there is read from its process id and start time**, not from its lock: a lock file
  that something cleaned away would read as free.
- **One lock over the `holds` folder** (`holds/lock`), held while a first record is written and while history
  is deleted, so a Forget all in another Tervin cannot delete the history of an agent that is being held.
  Who may take an agent back needs none: it is settled by its holder, which has one owner.
- **The build** is the version with a digest of the running program, read from the file that was open at
  start, the first time it is needed. One that cannot be read holds nothing and takes nothing back.
- **What is held**: a press of Start in the composer, with the profile's switch on, on a runtime whose
  `hold` capability is usable, in a worktree of its own. A resume, a fork, a session continued by id, a shared folder and `codex
  exec` go on unheld, and the start says so. The first prompt is sent after the record is on disk.
- **The switch** is `keep_on_quit` on the agent profile, absent where off. A profile with a
  `secret_address` is refused in both directions in Settings and again by every launch.
- **`unstored`** is a set of Thread ids in `Store`, which notes it itself for an event, a Run or an audit
  row, whoever writes it; the drain notes a Block and a state. It is never cleared.
- **The launch record has one writer at a time**, the record's own lock, held by the task that moves it
  until it is done. A hand-over given up on waits for it and writes on from what it wrote.
- **The holder and the agent are compared on the connection that takes or stops**, not on an earlier one.
- **Each agent comes back on its own**, and is registered as soon as it is back. One that takes a minute is
  let go of, which ends it.
- **A Thread whose holder was lost is stored as `Unknown`**, not `Disconnected`, which the Deck files
  with what failed.
- **The gate** is a count and a flag per Thread in `state::Holds`, which both `resolve_request` and the
  arbiter already hold. An answer enters before the request leaves the pending set. Once the Thread is
  leaving an answer is `not_now`, the request stays, and a wait that ends writes `left_waiting` alone: no
  refusal Run, because nothing was refused. If the agent is ended after all, the row and the Run any agent
  that stopped waiting leaves are written after it. A change of mode is counted as an answer is.
- **Reading the rules again only adds denies and asks.** Taking one out, or an allow in, stays the
  window's own commands' (`only_the_windows_commands_can_loosen_the_rules`).
- **Rules are read again strictly** at a take-back and before each approval of a held Thread: the stored
  ones and every project file the action would meet. One that cannot be read answers `not_now`.
- **At quit the launch record moves into the file, then off the row**, in that order, so a crash
  between the two leaves both. It is put back by the next Tervin and by nothing at quit.
- **A block's start and end are its events' own times.** They were the times Tervin read them, which is
  the same moment for an agent that is attached.
- **Stop of a Thread another Tervin has open is refused by its holder** (T001), as D4 asks. When no
  Tervin has it, any build stops it.
- **What is told** is one of `back`, `ended`, `lost`, `other_tervin`, `other_build` and `kept`, with the
  host's sentence. `lost` is not a new Thread state: a state is what the agent said.
- **How often it was taken over** (`owners`) is in the record, compared at a take-back. One more than
  Tervin's own count means something else held it meanwhile, which is told and is not proof of who.
- **Whether a lost Thread can be resumed** (`can_resume`) is the host's to say: only when both the holder
  and the agent are proven gone. A process that could not be looked at is `kept`, never `lost`.
- **A launch into a held session is refused before its record is read**, so the reason given is the hold
  and not the missing record.

## Protected surfaces

| Surface | Change |
|---|---|
| IPC | One command, `threads_take_back`; new refusals in the commands named above |
| Approvals and audit | The `left_waiting` row, withdrawal at quit, requests asked again after a return, the rules read again at an approval |
| Rules policy, ledger seal, SQLite schema, shell hooks, pane daemon protocol | None |

The built diff gets the one Codex review that CLAUDE.md and the brief ask for.

## What T005 to T011 must not assume

From the review of the built part (`reviews/round2.md`), where it still holds:

- **T005**: a `detach` that succeeded says nothing about what the app stored, and an arbiter wait that is
  dropped still writes the "stopped waiting" row.
- **T006**: a request asked again was open when the agent was taken back. Whether the rules still allow
  asking is not looked at.
- **T007**: `take_back` returns caught up, so the app's own part must be ready before the first event is
  read. The record must outlive a `Detach` whose answer was lost.
- **T008**: `shutdown_and_wait` is an error where the process group is not empty or the end was not seen.
  A command that left the group is seen by neither.
- **T009**: `look` and `take` are two connections. Compare the holder's process id with the record at the
  `take`.
- **T010**: a launch that asked for a hold is not a held session. Ask `AgentSession::held`.
- **T011**: `Disconnected` is also what Codex closing its own Thread becomes. The lost holder needs
  something of its own to be told by.

## Not known, and how each is found out

- Whether Codex gives up on a request left for hours, and whether a real turn goes on with no Tervin:
  T016, live and paid, the owner's.
- Whether macOS ends a holder whose app bundle was replaced: it did not, for an unsigned copy
  (`../held-update-911/plan.md`). A signed bundle and a real update were not tried.
- Whether an agent asks macOS for folder access differently once the app is gone: T016.
- What one holder costs in memory: T015.
