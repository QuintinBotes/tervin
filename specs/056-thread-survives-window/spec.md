# Feature Specification: A Thread survives the window

**Feature Branch**: `spec-thread-daemon-911` (cut from `origin/gate-115` at `8b5968e2`)
**Created**: 2026-12-26
**Status**: Draft. Documents only; nothing is built. One design review (`reviews/round1.md`).
**Input**: issue #911: "a Thread survives the window, as cmux 2 keeps agent sessions in a daemon."
What cmux does is read from its own documentation, not tried, and none of its code was read.

Companions: [plan.md](plan.md), [tasks.md](tasks.md).

## In short

Each Thread's agent gets a small process of its own, the **holder**. It owns the agent and its three
pipes and nothing else. It cannot read what the agent says, has no rules, answers nothing and never
opens the database. When Tervin quits, the holder keeps the agent running and keeps what it prints.
When Tervin opens again it reads the current rules, takes the agent back, records what it missed and
puts any waiting request to the person.

So with no Tervin running, an agent goes on until it needs a decision, and then waits. That is the
whole claim. It is less than cmux's, and it needs no second place where rules are decided.

## What happens today

| Fact | Where |
|---|---|
| The adapter spawns the agent as a child of the app and holds its pipes | `agent-runtime/src/codex/app_server.rs:553-585`, `claude/mod.rs:893-940`, `acp/mod.rs:393-404` |
| **The red button already keeps Threads.** On macOS it hides the window and the process goes on. What ends a Thread is ⌘Q, a crash, or replacing the app | `tervin-app/src/window.rs:320-328`, `lib.rs:1180-1190` |
| The quit handler stops tunnels, sidecars and partner runs, and says nothing to a Thread, which loses its pipes | `lib.rs:1802-1829` |
| The pane daemon holds pseudo-terminals only | `docs/ARCHITECTURE.md`, "What the daemon still does not do" |
| An **idle** Thread already comes back, on a press: `thread_resume` | `tervin-app/src/commands.rs:8882-8909` |
| Tervin's rules, grants and waiting requests are in the app's memory | `rules-engine/src/policy.rs:959-972` |

What is lost today is therefore a **turn in progress** and a **request that was waiting**. Those are
what this spec is about. The issue and README say "the window"; the README line is corrected by T014.

## Decisions

### D1. A holder per Thread owns the agent

`tervin --tervin-hold …`, the same binary, started by the app with `setsid` as the pane daemon is
(`tervin-app/src/daemon.rs:742-775`). One holder, one agent, one socket, one lock.

| Option | Why not, or why |
|---|---|
| The pane daemon | It is `terminal-core`, and its protocol has moved eight times (`daemon/protocol.rs:85`), each time refusing every pane of an older daemon. Threads would be refused with them, one crash would lose both, and a person must start it by hand |
| One agent daemon that also decides | Best parity with cmux. But it moves the arbiter, the audit, the recorder and grants out of the app (`state.rs:4394`), and makes a second process whose rules can be older than the person's. That is a separate spec, not a first step |
| **A holder per Thread** | One failure costs one Thread. An old holder can keep running its old build beside a new app. It lives as long as its agent. The cost is one more process per Thread, to be measured (T015) |

It lives in `agent-runtime` as pipes and bytes and names no agent, so the rule that only an adapter
knows which agent is running holds. It is used from the start of the Thread: a running child cannot be
given to another process that could still read its exit status.

### D2. No window, no decision

**The holder writes to the agent only bytes a window sent it.** So nothing can pass while no window
is there, and no process with old rules can decide, because the holder has none.

- **A request that needs a person waits.** Codex asks over the pipe and Tervin already gives it no
  deadline (`codex/app_server.rs:1407-1412`: `wait: None`, `Answering::HumanOnce`).
- **What Codex's sandbox allows goes on, unattended.** Tervin observes that today and does not gate it
  (`codex/app_server.rs:8-15`). Settings says so in those words before the person turns this on.
- **On return, waiting requests are asked again, from the start,** by the app that took the agent back,
  after it has loaded the person's rules and the project's. First it reads everything the agent said
  while away, so a request the agent has since withdrawn is never shown.
- **Grants do not come back.** They were in the old app's memory, so the person is asked again.
- **Audit stays in the app.** At quit it writes one `left_waiting` row for each open request: Tervin
  quit and nobody had answered. Today's path would write "the agent stopped waiting"
  (`state.rs:5055-5090`), which would be false here, and closing the pipe answers `cancel`
  (`codex/app_server.rs:1081`). The detach path must do neither.
- **If the agent itself gives up waiting,** what it says is kept and shown on return as its own act.
  Whether Codex ever does has not been observed.
- **Claude Code is different, and is not in the first slice.** Its gate is a hook with a 60 s limit
  (`claude/hooks.rs:98`). With nobody to answer, 2.1.295 and later block the call, so the agent would
  be refused each tool call and keep trying. Older ones let the call **run** (`hooks.rs:116-125`) and
  are never held. D6 says what it needs.

### D3. The app is the only writer, and hands over at a known byte

The holder keeps the agent's output in memory as bytes with the time each piece arrived. It writes no
event, no audit row and no file. **So there is no second writer on the database.**

At quit, for each held Thread the app:

1. stops taking answers and prompts, and waits until the holder confirms those already sent;
2. handles every whole line it has read, and waits until its events, Blocks and audit rows are stored;
3. sends `Detach` with the byte it stopped at and the adapter's own state (its open requests, counters
   and the current turn). The holder drops what is before that byte and confirms.

The next app starts at that byte. Nothing before it is read twice and nothing after it is skipped. A
request that was already on the timeline is asked again without a second timeline row. Events from the
time away carry the time the bytes arrived, not the time they were read.

**If any step fails, there is no detach.** The connection just ends, the holder ends the agent, and the
Thread reads as interrupted, as today. The first slice does the same after a crash: exactly-once after a
crash needs a stored cursor and repeat-safe Blocks, Runs and notices, because the current drain writes
each of those separately (`commands.rs:8602-8790`; `store.rs:1645-1678`). That is slice 3.

Output kept is bounded at 64 MiB per Thread. At the bound the holder stops reading, so the agent blocks
on its own pipe. Nothing is dropped.

### D4. Endings, and what each may be called

| What happens | What Tervin does and says |
|---|---|
| Stop, attached | The holder closes stdin, waits 3 s as the adapters do, kills the agent's process group and reports the status it read. Only then may the worktree go |
| Agent ends while nobody is there | The holder keeps the status, the time and the unread output until an app takes them. "Ended at 14:02 while Tervin was closed" |
| Holder dies | **Lost, not ended**: "Tervin lost the process holding this agent at 14:02 and did not see the agent end." State `Disconnected`, never `Failed` or `Completed`. Tervin checks the recorded process id *and* start time, and says still running, not found, or could not check. While it runs or could not be checked, Resume, worktree removal and checkpoint restore are refused |
| Reboot or logout | The same, because nothing distinguishes them: lost, not found. Resume is offered |
| New build, same protocol and state version | It takes the agent back. The holder protocol carries only bytes, so it should rarely change |
| New build that cannot read this holder | It does not touch it: "held by an earlier Tervin; this one cannot take it back." The agent stays paused at its next question. Stop works at any version, because it is a signal to a holder checked by id, start time and lock |
| Two Tervins on one database | A holder takes one client. The second shows "held by another Tervin" and may not Resume, Forget, fork or Stop it |
| Two windows of one Tervin | No change: they are one process |
| Nobody comes back | After 24 h with no app attached the holder ends the agent and keeps that answer (Q2) |
| Forget, while held | Refused until it is stopped, so a running agent never loses its row |

### D5. What the holder keeps

- **Environment.** The app sets the environment and folder on the holder as it does on the agent today
  (`runtime.rs:461`), and the agent inherits them. The values are in the holder's memory, as they are in
  the agent's. They are never sent on the socket, written to disk or logged.
- **Output and adapter state**: in memory only, and gone when the holder ends. They can hold whatever
  the agent printed.
- **On disk**: a `0600` socket and lock in the `0700` socket folder, and on the Thread's row the
  holder's and agent's process ids and start times. No key, no output, no request.
- **Who may attach.** One client, whose program file is Tervin's own and which does not descend from the
  agent, checked from the kernel's token (`tervin-app/src/peer.rs:162`). **This is a narrowing and not a
  boundary.** A program running as you that gets past it could answer the agent while no Tervin is
  attached. That is new: today only the app holds that pipe. The holder counts attaches, and the next
  app says so if the count is not its own. SECURITY.md must say all of this, and Q5 asks the owner.

### D6. Which runtimes

| Runtime | Can be claimed | What it needs |
|---|---|---|
| **Codex, app-server** | First slice. `Partial` until a real turn is seen to finish with no Tervin running | Nothing new from Codex: one process, every question on the pipe |
| Claude Code 2.1.295 or later | Slice 2 | The holder must own the hook socket and keep a call open until an app answers, and the hook's timeout in the settings file must be hours. Nobody has seen Claude Code honour that. If it does not, it is not offered |
| Claude Code before 2.1.295 | No | Its hook lets a call run when nobody answers |
| Codex, `exec` | No | One process per turn, and nothing it does can be asked about |
| ACP agents | Not yet | Tervin runs their commands and file writes itself (`acp/mod.rs:3254`), so those processes would need holding too. No real ACP agent has been run |
| Muse | No | Tervin does not launch it yet |
| Model endpoints | No | There is no agent process: the conversation is in the app's memory |
| Containers | No | The child is the docker client, and the container's record belongs to the app that started it |

Each "no" is a sentence on the capability with what to do instead, as the honesty rule asks.

## The first slice

**Quit or replace Tervin during a Codex turn, open it again, and the turn went on.** Its output is in
the Thread, and a command it asked about is still waiting and has not run.

In: Codex app-server Threads started from the composer, on the host, with no Role, Task or token limit;
a clean quit; a setting, off by default, that applies to Threads started after it is turned on.

Out, and said where a person would look: a crash (the agent ends, as today), Tasks and Roles (their hold
is a lock and a limit in the app), and every other runtime.

It is safe alone because every failure in it lands on today's behaviour or on "lost".

### User stories

**US1 (P1). A turn goes on through a quit.**
1. **Given** the setting on and a Codex turn running a build, **when** I press ⌘Q and open Tervin a
   minute later, **then** the same process is still there, the Thread is live, and the output from that
   minute is on the timeline once, in order, at the times it happened.
2. **Given** the turn ended while Tervin was closed, **then** the Thread reads as completed at that time.
3. **Given** the setting off, **then** a quit does what it does today.

**US2 (P1). A question waits.**
1. **Given** Codex asks to run a command while no Tervin is open, **then** the command has not run, and
   when Tervin opens it is put to me with today's rules.
2. **Given** a request was on screen when I quit, **then** it is asked again, the timeline has it once,
   and the audit log says it was left waiting.
3. **Given** I add a rule that denies that command before I open Tervin, **then** it is denied.

**US3 (P1). Tervin says what it knows.**
1. **Given** the holder was killed, **then** the Thread says lost, never ended, exited or failed.
2. **Given** the agent outlived its holder, **then** Resume is refused and Stop ends that process.
3. **Given** a holder this build cannot read, **then** it is left alone and Stop ends it.

### Success criteria

- **SC-001** A scripted app-server under the real holder writes numbered lines across a detach and a
  reattach: every number is stored once and in order.
- **SC-002** With no client attached, a waiting command's marker file never appears.
- **SC-003** The real window is quit and reopened during a scripted turn, and the agent's process id and
  start time are unchanged.
- **SC-004** After `kill -9` of the holder no sentence on the Thread says exited, ended or failed.

## Later slices, in order

2. Claude Code (D6). Begins with a live observation of the hook timeout; if that fails, it stops there.
3. A crash of Tervin: a cursor stored with the events, repeat-safe Blocks, Runs and notices, and adapter
   state sent during the turn. Schema change.
4. Threads of a Task or a Role, with the holder keeping the Task's lock.
5. ACP, once a real ACP agent has been run.
6. Rules deciding with no window open. A spec of its own, and the only one that would let an agent pass
   a gate unattended.

## Questions for the owner

| | Question | Recommended |
|---|---|---|
| Q1 | On or off by default? | **Off.** It leaves an agent running after you quit, which the pane daemon was made opt-in for |
| Q2 | How long may an agent run with no Tervin attached? | **24 h**, then it is ended. The pane daemon allows 7 days |
| Q3 | Codex first, then Claude Code? | **Yes.** Codex's questions wait on the pipe today. Claude Code's need the timeout nobody has observed |
| Q4 | Will you run the live turns? They are paid | **Yes, one each**, before either is called `Supported` |
| Q5 | Accept that a program running as you could answer an agent while Tervin is closed (D5)? | **Only with Q1 off** and the risk written in Settings and SECURITY.md. The alternative is not to build this |
