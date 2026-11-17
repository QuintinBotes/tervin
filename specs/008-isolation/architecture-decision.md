# Architecture decision: a container's life, its docker, and where the defaults live

**Feature**: [spec.md](spec.md) | **Gate**: [review-gate.md](review-gate.md) | **Written**:
2026-11-15, after round 1 of the wave 1 review | **Status**: decided by the owner on 2026-11-16;
round 2 of the review returned NO-GO the same day; the owner decided A2's locality contract, T002
and T003, and A1 and A3 are completed below for round 3; round 3 returned NO-GO, and A1's
cancellation and restart ends, A2's resolution and the T002 and T003 designs are completed below
for round 4, the owner's choices unchanged; round 4 returned NO-GO on two recovery points, and
A1's restart attribution and recovery disposition are completed below for round 5 ("A1 completed
after round 4", parts 8 and 9)

**Tree read**: `5fc74f1` on `wave-1-review-gates`. Every `file:line` below was read there.

## Why this file exists

Round 1 of the review (`docs/superpowers/plans/2026-11-15-wave1-review-round1.md`, section 008)
returned NO-GO and ruled two of its findings architectural:

- **P1, lifecycle**: "Specify who owns the container identity, which paths remove it, how removal
  completion is observed, and what Stop reports if removal fails. Cover version and observation
  containers too, with bounded cleanup. This is an architectural lifecycle extension and stops 008
  pending an owner-approved design."
- **P1, destination**: "Bind probe, inspect, observe, launch and cleanup to the same explicit Docker
  destination/configuration; separate agent environment from Docker client controls. Include
  destination attribution in the retained Plan."

008's own rule (`plan.md`, "Review gate"; `tasks.md`, "Gate") is that a finding needing an
architectural change stops the `[REVIEW]` tasks. This file states each problem, two or three
designs with their costs, a recommendation, and the question only the owner can answer. It also
carries a third owner question round 1 asked to be resolved explicitly: whether the per-project
defaults go into the board database at a new schema step or into a separate configuration file.

## Decided by the owner on 2026-11-16

Answered through the coordinating session's question prompt, each the recommendation below:

- **A1: Option 1, the session owns a container's life.** Each adapter's stop, reap and
  failed-launch paths remove the container they started; a startup sweep removes containers whose
  Tervin process is gone, and leaves any it cannot attribute and says so.
- **A2: Option 1, one pinned socket.** Every docker call is pinned to one local socket, and a
  profile cannot move it with `DOCKER_HOST` or a context. **Corrected after round 2**: this bullet
  first said "this Mac only" and that "a key forwarded into a container never leaves this
  machine". Round 2 showed the pin does not establish that (a socket on this Mac can forward to
  another machine's daemon), and the owner decided the narrower contract below, "A2 as decided".
- **A3: Option 2, a configuration file.** The per-project defaults live in
  `config_dir()/isolation.toml`; the board database keeps schema 5, so no other build on this
  machine is made to refuse the board.

The blocked tasks below waited on round 2 of the review of these designs, not on the owner.

## Decided by the owner on 2026-11-16, after round 2

Round 2 (`docs/superpowers/plans/2026-11-16-wave1-review-round2.md`) returned NO-GO and put three
questions back to the owner, answered through the coordinating session's question prompt:

- **A2's locality contract.** Tervin pins docker's own default local socket, refuses any other
  socket a profile names, and states "local socket; where its daemon runs is not checked". It
  makes no claim that keys stay on this Mac. Every sentence in this spec that claimed more is
  corrected ("A2 as decided" below, and the gate). What "docker's own default" resolves to is
  written there, with the reading taken.
- **T002: Container is held back for Claude profiles.** It is not offered until a real Claude in a
  container has been observed asking for permission through Tervin. Other agents may use
  containers.
- **T003: only a dedicated config directory the profile names may be mounted.** Tervin refuses the
  person's home, `~/.claude`, and any shared account directory. How "shared" is decided, and what
  cannot be decided, is written under "T002 and T003 as decided" below.

The questions as they were put, and the options weighed, follow unchanged but for three marked
corrections under A2's Option 1; each question is followed by the design as decided and, where
round 2 asked for it, completed. The part of the destination finding that stays inside the existing
architecture (keeping docker's own variables out of a profile's environment) is answered in
`review-gate.md` and is not repeated as a question here.

## What is blocked on this file

| Task | Blocked on | Why |
|---|---|---|
| T019 | A1, A2 | The launch's container needs an owner that removes it and a destination every call shares. |
| T022 | A1 | "The docker client exited" is reported by whichever layer owns the container's end. |
| T030 | A1, A2 | The gVisor launch path is T019's. |
| T050 | A1 | New: names, labels, removal, the startup sweep, and what Stop reports. |
| T051 | A2 | New: one destination for every docker call. |
| T033, T034, T037 | A3 | The tests, the store and the precedence rule are written against the storage chosen. |
| T036 | A2, A3 | `isolation_probe` runs docker (A2) and `isolation_defaults_save` writes the defaults (A3). |

Not blocked here, and still behind round 2's review: T020 (`finish_task_launch` takes the tier),
T032 (`ThreadPlacement::Isolated` gains `tier`), and the new T045 to T049, which amend the built
`isolation.rs` inside the existing architecture (`tasks.md`).

**After round 2**, every task in the table waits on round 3's GO on the designs as decided and
completed below, and on nothing further from the owner, except that T051's resolution step
follows whichever reading of "docker's own default" the owner confirms ("A2 as decided"). Round 2
also fixed an order (tasks.md,
"Dependencies"): T048, T050 and T051 land before the change that enables T019, and T020 and T032
land in that change's commit, so no tree that compiles offers a container launch whose
termination, destination or recorded tier the code does not yet hold.

**After round 3**, the same tasks wait on round 4's GO on the completions below: A1's parts 6 and
7 (the guard owns the client; a durable record and a quarantine), A2's resolution (docker answers
which selector wins; both set is refused), and the T002 and T003 corrections (the native runtime
id; every mount checked; the preview's wording).

**After round 4**, which closed every round 3 row and found two recovery defects, the same tasks
wait on round 5's GO on A1's parts 8 and 9 (the client signalled only by the identity the kernel
reports for it; recovery cleans the container and the record's outcome alone decides what happens
to the Task).

## A1. Who owns a container's life

### The problem, from the tree

- **A killed client can leave its container running.** Observed on 2026-11-15 (research.md, "A
  killed client does not always take its container with it"): with the client killed by SIGKILL,
  a container running `cat` was gone in three seconds and one running `sleep 120` was still `Up`.
  `--rm` removes a container when its own process exits, not when the client does.
- **Every adapter stops its child by killing it**, and for a container launch the child is the
  docker client: `kill_on_drop(true)` at `acp/mod.rs:304-305`, `claude/mod.rs:537`,
  `codex/runtime.rs:670`, `codex/app_server.rs:464`; ACP's `shutdown` closes stdin and then sends
  its stop signal (`acp/mod.rs:1423-1446`).
- **The host acts on "stopped" as a guarantee.** `AgentSession::shutdown_and_wait`
  (`runtime.rs:840-850`) is "end the session and observe its child process, if any, being reaped".
  The Task paths wait on it before recording a verdict or releasing a worktree:
  `work.rs:1385` (approve and send back), `:1447`, `:1465` (reject), `:1520` (Stop on a Task
  Thread, with the reason written at `:1517-1518`: "Removing its registration before it exits
  would let that approval race its final writes"). For a container launch the child that is
  reaped is the docker client, so each of those paths would proceed while the container may still
  be writing the worktree it has mounted. `LaunchOptions.observed_termination: Supported`
  (`claude/mod.rs:766`, `codex/runtime.rs:364`) would then be a declaration about the wrong
  process.
- **The two short containers have no owner either.** The version read starts an unnamed
  container (`version_args`, `isolation.rs:352-368`). `observe` removes a timed-out container only
  when `plan.name` is set (`:465-469`), with an unbounded `Command::output` (`:468`), and
  `Plan::for_worktree` sets `name: None` (`:176`).
- **The ends to cover**: Stop; the three verdict stops; a launch that fails after the client was
  spawned (initialisation not answered, the adapter returns an error); a cancelled launch; the
  agent exiting by itself (`--rm` removes it then); the client dying; Tervin quitting or crashing;
  the docker daemon restarting.

### Common to every option below

These are not the decision; each option needs them.

- **Every container Tervin starts has a name and labels.** `--name tervin-<purpose>-<id>` with
  `<purpose>` one of `launch`, `version`, `observe` and `<id>` the Thread id or a fresh UUID, and
  `--label org.tervin.purpose=<purpose>`, `--label org.tervin.thread=<id>`, `--label
  org.tervin.pid=<Tervin's process id>`.
- **Removal is one function**, `isolation::remove(&ContainerIdentity) -> Result<(), String>`:
  `docker rm -f <name>` against the destination A2 decides, bounded by `REMOVE_LIMIT` (a constant
  with its reason; ten seconds is the argued figure, a cold VM answering `rm -f`), and observed:
  exit status 0, or a following `docker container inspect <name>` answering that no such container
  exists. Anything else, including no answer within the bound, is a failure with docker's last
  stderr line or "no answer within Ns".
- **The two short containers are removed by the function that started them**, inside that
  function's own deadline (`review-gate.md`, item 1), whatever option is chosen for launches.
- **A sweep at startup** lists containers labelled `org.tervin.purpose` and removes those whose
  `org.tervin.pid` names no running Tervin process. Not "every Tervin container": several builds of
  this app run on one machine at once (each worktree's), and a sweep that removed another running
  build's containers would stop its agents. Checking the process is a liveness check on a pid,
  which can be reused; the sweep therefore also requires the container's start time to precede
  that pid's start, and otherwise leaves it and says so.

### Option 1: the session owns it (in `agent-runtime`)

`wrap` returns the identity on the config (`LaunchConfig.container: Option<ContainerIdentity>`,
`#[serde(default)]`). Each adapter's `shutdown`, its reaper and its failed-launch path call
`isolation::remove` after the client has been stopped, on the blocking pool. `shutdown_and_wait`
returns `Ok` only when the client was reaped **and** the removal was observed.

- **What changes**: the stop, reap and launch-failure paths of four adapters (ACP, Claude, Codex
  exec, Codex app-server), each calling one function. A fifth adapter has to remember to.
- **What stays true without a host change**: every host path at `work.rs:1385-1520` keeps its code
  and its meaning, because the guarantee it waits on becomes true at its source.
  `observed_termination` stays an honest declaration.
- **What Stop reports when removal fails**: `shutdown_and_wait` returns an error naming the
  container and docker's reason: "The docker client stopped; container tervin-launch-<id> could
  not be removed: <reason>. It may still be running with <worktree> mounted." The host's existing
  message at `work.rs:1520` then keeps the Thread's registration and its worktree, which is the
  right outcome, and nothing says "stopped".
- **Cost**: four adapters change in their most delicate paths; each needs a test with a real
  container that ignores stdin. Host neutrality holds: the adapters call `isolation`, which they
  already sit beside, and name no docker flag.

### Option 2: the host owns it (in `tervin-app`)

`attempt_launch` records the identity on the registered Thread, beside `state.worktrees`
(`register_launched_thread`, `commands.rs:4873`, which inserts the worktree at `:4892`). Every host path that ends a Thread calls
`isolation::remove` after `shutdown_and_wait`: `thread_stop`, the three verdict stops, a launch
error, the Thread's exit, app quit. Adapters are unchanged.

- **What changes**: every host path that ends a Thread, in `work.rs` and `commands.rs`.
- **Cost**: `shutdown_and_wait` keeps promising only the client, so every caller must remember a
  second step, and a new end path that forgets it leaves a container running with a worktree
  mounted, silently. `observed_termination` would be a declaration about the client, which the
  honesty rule would require saying wherever a container Thread is drawn. An agent that exits on
  its own is removed by `--rm`, but the host does not observe that unless it checks.

### Option 3: a supervisor process owns it

The program spawned is not docker but a small supervisor (a `tervin container-run` subcommand of
the `tervin` binary, or the existing daemon), which runs `docker run`, relays stdio, and removes
the container on stdin EOF or SIGTERM before it exits.

- **Cost**: the adapters stop their child with SIGKILL (`kill_on_drop`, and the explicit kills at
  `acp/mod.rs:422`, `claude/mod.rs:656`, `codex/runtime.rs:786`, `codex/app_server.rs:563`), which
  no process can catch, so the adapters change anyway, to close stdin and wait. It adds a process
  boundary and a dependency on a `tervin` binary on the PATH next to the app (CLAUDE.md: "Needs a
  `tervin` on your PATH" is already true of the daemon). The daemon variant survives a window
  restart, which neither other option does, and changes the daemon's protocol in
  `terminal-core`.

### Recommendation

**Option 1, with the labelled sweep.** The host's Task paths already wait on one promise,
`shutdown_and_wait`, and making that promise true for a container fixes each of them at once.
Option 2 repeats a step at every caller and leaves the declaration weaker than the paths assume.
Option 3 cannot catch the signal the adapters send, so it costs Option 1's adapter changes plus a
process.

### Question for the owner

**A1.** Option 1, 2 or 3? And: may the startup sweep remove containers that another build of
Tervin on this machine started, when their recorded process is gone (the recommendation), or only
containers this process started (which leaves a crashed build's containers for the person to
remove by hand, named in Settings)?

### A1 as decided, completed after round 2

Option 1, with the sweep. Round 2 found Option 1's Stop wording right (removal failure returns the
uncertainty message, and `work.rs:1520` keeps the registration and the checkout) and the sweep's
ordering check sound (no ordinary pid-reuse sequence removes another live build's correctly
attributed container, because the live owner starts before its container; uncertain attribution
is left alone and said, and stays so). It found one end undefined, as a P1: a launch that fails
after its client was spawned, when removal then fails. Its input: a containerised ACP peer that
ignores stdin and never answers `initialize`; the adapter stops its client; the daemon stops
answering, so removal cannot be confirmed; the adapter returns an ordinary `RuntimeError`, and
`attempt_launch`'s failure branch (`work.rs:4017-4038`) retires the checkout and releases the
Task's claim while the container may still be writing the worktree, with no registered session
left for the host to consult. Five parts complete the design.

1. **A distinct launch outcome.** `agent-runtime` gains `RuntimeError::ContainerUnconfirmed {
   container: ContainerIdentity, cause: String, removal: String }`: the launch failed for `cause`,
   and `isolation::remove` did not observe the container gone, for `removal` (docker's last
   stderr line, "no answer within Ns", or "the daemon at the socket is not the one the launch
   used"). `ContainerIdentity { name, thread: ThreadId, daemon_id: String }` is what cleanup needs
   to find the container again. Every adapter's failed-launch path, once it has spawned a client
   for a container launch, stops the client, calls `isolation::remove`, and returns the original
   error unchanged only when removal was observed; otherwise `ContainerUnconfirmed`. By adapter:
   - **ACP**: `initialize` or `session/new` failing or timing out, and any error between the spawn
     and handing the session over.
   - **Claude Code**: a failed initial delivery of the prompt, and any error between the spawn and
     handing the session over. No Claude container launch is reachable while T002 holds Claude
     back; the path is written anyway, so lifting T002 does not reopen it.
   - **Codex exec**: exec spawns one process per turn (`codex/runtime.rs:670`), so a container
     launch starts one container per turn under the session's one name, never two at once (the
     adapter runs one turn at a time). A turn that fails, is interrupted or is cancelled has its
     container removed before the turn reports finished; a turn whose removal is unconfirmed ends
     the session with `ContainerUnconfirmed` and no next turn starts. The first turn's failure is
     the launch's.
   - **Codex app-server**: the four sites that discard `shutdown_and_wait`'s result
     (`app_server.rs:619`, `:655`, `:664`, `:680`) stop discarding it, for every launch, container
     or not. At `:619` an `Err` no longer becomes `Opened::Unavailable`, so the fallback to exec
     (`codex/runtime.rs:437`) is never taken while the first process is unconfirmed. For a
     worktree launch this changes only the case where the app-server's child could not be
     confirmed reaped, which today falls back silently and runs a second Codex in the same
     worktree.
2. **No fallback and no fresh launch until cleanup is confirmed.** The app-server's fallback to
   exec runs only after `shutdown_and_wait` returned `Ok`. In the host, `attempt_launch`'s failure
   branch reads `ContainerUnconfirmed` apart from every other error: it writes the Ledger row with
   the error, which names the container; it calls neither `remove_thread_worktree` nor
   `delete_branch`; and it does not call `release_task_launch`, so the Task keeps its claim and its
   port, and `claim_task_launch` refuses a second launch of it with the sentence it already has
   (`store.rs:1708`). It returns `CommandError::new("container_unconfirmed", "The launch failed:
   <cause>. Container <name> could not be confirmed removed: <removal>. It may still be running
   with <worktree> mounted, so the worktree, its branch and the Task's launch claim are kept until
   it is.")`.
3. **A reconciliation record, and a cleanup owner that outlives the caller.** `AppState` gains a
   `ContainerReaper`, which holds the unconfirmed containers keyed by thread id (identity, Task id,
   worktree, branch, port, cause, removal reason, and when) and owns their removal. `task_launch`
   adds an entry when `attempt_launch` returns `container_unconfirmed`. The reaper retries
   `isolation::remove` for each entry every `REMOVE_RETRY`, 60 s, with its reason (a daemon that
   would not answer is most often a VM restarting, which takes tens of seconds, and asking more
   often only adds calls to a daemon that is not answering), each attempt bounded by
   `REMOVE_LIMIT` and checked against the entry's daemon `ID` (A2). When a removal is observed, it
   does what the ordinary failure branch would have done (retire the worktree unless Git refuses
   because it is dirty, delete the branch, release the claim and the port), and drops the entry.
   (**Corrected after round 4 by part 9 below**: round 4 showed this sentence reaching a
   successful launch's record after a restart. It now holds only for an entry whose record says
   the launch failed; a confirmed removal is cleanup, never evidence of a failed launch.)
   While an entry exists, the paths that release a Task's claim or retire its worktree when its
   Thread is not registered (the verdict paths at `work.rs:1385`, `:1447` and `:1465`) refuse for
   that thread with the container's sentence. The entries cross IPC in `IsolationStatus` as
   `unconfirmed`, so Settings names each one (`review-gate.md` item 1).
   (**Superseded after round 3 by part 6 below**, which keeps the guard and gives it the client's
   end as well: the paragraph that follows is kept for the record.)
   A launch future dropped after its client was spawned (cancelled, or unwound by a panic) cannot
   await a removal. From the spawn until the session is handed over, the identity is held by a
   guard; if the guard is dropped without being handed over, its `Drop` starts a thread of its own
   that calls `isolation::remove` and records the outcome in a process-wide list,
   `isolation::unconfirmed`, which the reaper drains into its map. The removal therefore runs
   whether or not anything is still waiting for the launch. Nothing cancels a Board launch today
   (`task_launch` runs it with `block_on` inside `blocking`, `work.rs:4108-4113`); the guard covers
   every other way an adapter's launch future can be dropped.
4. **"Reaped" means the client reaped and the container cleaned.** Each adapter's reaper, the one
   task that owns the child (`runtime.rs:124-127`), publishes the `reaped` observation for a
   container session only after `child.wait()` returned **and** `isolation::remove` was observed:
   `Ok(())` for both; otherwise `Err("The docker client stopped; container <name> could not be
   removed: <reason>. It may still be running with <worktree> mounted.")`. Today the ACP reaper
   publishes the client's result first (`acp/mod.rs:428-429`). `shutdown_and_wait` reads that
   observation, so Stop and the three verdict stops wait on the container as well as the client,
   and Option 1's Stop wording stands. The disconnected event's detail names the docker client and
   what removal found.
5. **After a restart.** (**Superseded after round 3 by part 7 below**: it rested on the startup
   sweep finding the container on the current default socket, and round 3 showed both ways that
   fails. Kept for the record.) The reaper's map is memory. What is durable is the Task's claim, the
   worktree, the Ledger row, and the container's own labels (`org.tervin.thread` and
   `org.tervin.pid`, whose process is gone). The startup sweep removes the container, or, when it
   cannot, adds an entry for it to the reaper's map, so the release paths keep refusing for that
   thread. A container the sweep removed leaves a Task holding a claim with no live Thread, which
   the existing paths for such a Task release as they do today.

### A1 completed after round 3: who stops the client, and what survives a restart

Round 3 (`docs/superpowers/plans/2026-11-16-wave1-review-round3.md`) kept the owner's choice, that
the session owns its container, and found two ends still undefined, both P1: a dropped launch
whose guard removed the container while the docker client could still create it, and a restart
whose recovery depended on finding the container on whatever socket is the default after the
restart. Parts 6 and 7 replace the guard paragraph of part 3 and the whole of part 5; parts 1, 2
and 4, and the rest of part 3, stand. (**After round 4**, part 8 replaces part 7's process-table
bullet, and part 9 limits part 3's retirement to a launch whose record says it failed.)

6. **A dropped launch hands the client and the container to the reaper, which stops the client
   first.** Round 3's input: the app-server's `open` spawns docker, moves the child into its
   reaper task, keeps the stop sender in `Shared.stop` (`app_server.rs:549-596`), and waits for
   `initialize`; the launch future is dropped before docker has created the container. Part 3's
   guard owned only the container's identity, so its removal ran first, `rm` and `inspect` saw no
   container, and the client, which nothing had stopped (its spawned tasks keep `Shared` and the
   child alive), created the container afterwards. Now:
   - **The guard owns the client's end as well as the container's identity.** Every adapter makes
     the same two handles where it spawns a client: the stop sender its reaper task obeys and the
     `Reaped` observation that task publishes (`runtime.rs:124-127`; ACP `acp/mod.rs:406-407`,
     Claude `claude/mod.rs:642-643`, the app-server `app_server.rs:549-550`, Codex exec per turn
     `codex/runtime.rs:710`). For a container launch, from the spawn until the session is handed
     over, `LaunchGuard { container: ContainerIdentity, stop: oneshot::Sender<()>, reaped: Reaped
     }` holds the stop sender, and nothing else does. The adapter's own failure paths before
     hand-over go through the guard (`guard.abort().await`: stop, wait for `reaped`, remove,
     confirm, returning the original error or `ContainerUnconfirmed` as part 1 says); hand-over
     moves the sender into the session (for the app-server, into `Shared.stop`, where `:596` puts
     it today) and disarms the guard.
   - **Dropped without hand-over, the guard gives both to the reaper.** `Drop` cannot await, so it
     pushes `{ container, stop, reaped }` onto `isolation::abandoned`, a process-wide list in
     `agent-runtime` with a `Notify`, and returns. The `ContainerReaper` on `AppState` is
     constructed at startup, lives as long as the process, waits on that `Notify`, and takes each
     entry into its own map, which owns it from then on. Between the push and the take the entry
     sits in a `static`, and it is lost only if the process ends, which part 7's record covers.
   - **The reaper stops the client, waits for it, and only then removes.** It sends on the stop
     sender (the adapter's reaper task then waits `SHUTDOWN_GRACE` and kills, as for any Stop,
     `app_server.rs:553-569`), waits for `reaped` to publish, and only after that calls
     `isolation::remove` on the pinned socket with the daemon `ID` check (A2). It records success
     only when `reaped` published and `docker container inspect <name>` on that socket answered
     that no such container exists. Anything else keeps the entry, retried every `REMOVE_RETRY`
     and listed in `IsolationStatus.unconfirmed`.
   - **What reaping the client settles, and what it does not.** A reaped client sends nothing
     more. A `create` it sent before it died can still complete at the daemon after `inspect`
     answered. The CLI's `run` is create, then start, both sent by the client, start only after
     create has answered (docker's description of `run`, not observed by a test here), so a
     container made that way is created and never started: it runs nothing and writes nothing. The
     confirmation therefore means "no container by that name when `inspect` answered", and the
     startup sweep (labels, a dead `org.tervin.pid`, the created time before that pid's start)
     removes such a straggler the next time Tervin starts. This is said rather than claimed away.
7. **A durable record, and a quarantine that does not depend on finding the container.** Round
   3's input: a containerised Task reaches Review with its container running; Tervin crashes;
   before the restart the default context moves from socket A to socket B; the sweep lists B,
   finds nothing and adds no entry; and Approve, seeing neither a registered session nor an entry
   (`work.rs:1372` reads an absent registration as no session to stop), retires a checkout still
   mounted by the container on A. Listing A failing gives the same result. Now:
   - **A record is written before a container launch starts.** `attempt_launch`, after it created
     the worktree and before it calls `start` (which spawns the client), writes
     `config_dir()/containers/<task-id>.<thread-id>.toml` (the directory created with mode 0700
     when absent, because a record names paths) with `paths::write_private`, then syncs
     the directory, because `write_private` syncs the file and not the rename. The record holds
     the container's name, the pinned socket, the daemon `ID`, the Task id, the thread id, the
     worktree path, the branch, the allocated port, Tervin's own process id and the time it was
     written. If the write or the sync fails, nothing is spawned and the launch fails as an
     ordinary failure, for which no container can exist. (**Round 4**: the record also gains the
     docker client's identity once it is spawned, part 8, and the launch's outcome once it is
     recorded, part 9.)
   - **It is removed only after a confirmed cleanup**: by Stop or a verdict after
     `shutdown_and_wait` returned `Ok` (client reaped and container confirmed gone, part 4); by
     `attempt_launch`'s ordinary failure branch, which an adapter's error reaches only after
     removal was observed (part 1); and by the reaper when it confirms an entry. Each removes the
     record before it releases a claim or retires a checkout. A record that cannot be removed is
     handed to the reaper as unconfirmed, and nothing is released. (**Round 4**: the reaper
     removes a record as part 9's disposition says; a record with no outcome stays, cleaned, as
     the Task's mark until its claim moves on.)
   - **One file per launch, because builds share the directory.** Several builds of Tervin on
     this machine use the same `config_dir()` and the same board. One shared file written whole
     would let one build's write drop another build's record; a file per launch has one writer and
     is removed by its own cleanup. A `write_private` temporary file left by a crash is not a
     record: the launch spawns nothing until the rename has returned, so a temporary file means
     nothing was started.
   - **Every record is read before any release path can run, and again by each release path.**
     `AppState`'s construction lists and reads the directory and gives the reaper every record
     before the window can invoke a command. (**Corrected after round 4**: what the reaper is
     given is the container's cleanup; what then happens to the Task is decided by the record's
     outcome, part 9, and a successful launch's checkout and claim are never the reaper's to
     retire.) Then, at the moment it runs, each path that records a
     verdict that releases (approve; send back when it releases the claim, `store.rs:2489`;
     reject), deletes a Task, releases a launch claim (`release_task_launch`, `store.rs:1765`) or
     retires a checkout (`remove_thread_worktree`, `work.rs:1604`, which every retirement in
     `tervin-app` calls: `commands.rs:4019`, `:4099`; `work.rs:1639`, `:4027`) reads the records
     naming that Task, so a record another build wrote after this one started is seen. A path
     whose own first step stops a session registered here (`work.rs:1385`, `:1520`) deletes the
     record after `shutdown_and_wait` returned `Ok` and then checks. Every other path refuses,
     before it writes anything, while a record names the Task (**round 4**: a record whose
     cleanup is not confirmed; a cleaned record is a mark, part 9): "Container <name>, started
     for this
     Task through <socket>, has not been confirmed removed: <why>. Its worktree, branch and launch
     claim are kept until it is; Tervin retries every 60 s. The record is <path>." This is the
     quarantine: no approve, no checkout retirement, no claim release.
   - **Unreadable is a quarantine, never a release.** A record that cannot be read (permissions,
     malformed TOML, a missing field, larger than `RECORD_LIMIT`, or a Task id inside that differs
     from its file name) quarantines the Task its file name names, and Settings names the file and
     the reason. A file in the directory whose name is neither `<task-id>.<thread-id>.toml` nor a
     `write_private` temporary file, or a directory that exists and cannot be listed, quarantines
     every Task holding a launch claim, said with the path: Tervin never writes such a name, so
     whose it is cannot be told, and releasing anything would be a guess. `RECORD_LIMIT` is 4 KiB:
     the longest field is the worktree path, at most `PATH_MAX` (1024 bytes on macOS), the socket
     path is at most 104 (`sun_path`), and the rest are two ids, a name, a daemon `ID`, a port and
     a time. (**Round 4** raises it to 8 KiB, part 8: the client's executable path is a second
     path field, which `record_client` refuses past `PATH_MAX` or with a control character, as the
     worktree path is refused with one (`review-gate.md` item 2), so each path is at most 2 KiB as
     TOML, where a `"` or `\` is escaped to two bytes, and the socket, ids, name, daemon `ID`,
     port, outcome and times stay under 1 KiB.)
   - **How many there can be.** At most one per Task holding a launch claim: a record is written
     only after `claim_task_launch` succeeded, and it refuses a second launch of a claimed Task
     (`store.rs:1708`). The directory is bounded by the board's claims, across every build sharing
     it.
   - **Cleanup goes to the recorded socket, never today's default.** The reaper retries each record
     whose owner is gone (its process id names no running process, or one started after the record
     was written: the sweep's own rule) on the socket in the record, against the daemon `ID` in
     the record. A socket that is not there, a daemon with another `ID`, or a call that fails
     leaves the record and the quarantine and says which, in Settings and in the refusal; nothing
     is concluded from the current default socket. A record whose owner is alive belongs to that
     build, which is cleaning it up; this build keeps the quarantine and does not touch it.
   - **Found while answering: a client that outlived a crash is stopped before removal.**
     (**Superseded after round 4 by part 8 below**: round 4 showed that a command line carrying
     the container name is not evidence of whose process it is. The need this bullet found stands;
     its means is replaced. Kept for the record.) The docker client is Tervin's child, and a
     crash does not kill it: it can be part-way through
     create and start when the restarted Tervin removes the container, and then start a container
     after removal was confirmed. Part 6 stops a live client through its handles; a crashed
     Tervin's client has none left. So for a record whose owner is gone, before removing, the
     reaper lists processes (`ps -axww -o pid=,command=`, through `run_briefly_bounded` with
     `REMOVE_LIMIT` and `PS_OUTPUT_LIMIT`, 8 MiB, enough for a process table of several thousand
     long command lines) and finds each process whose command line carries `--name <container
     name>`, which only that launch's client was given (`wrap` writes it; the name holds the
     thread id's 32 hex characters). It sends each one `SIGKILL` and lists again until none
     remains. A listing that fails or exceeds its cap is "could not check" and leaves the record.
     Only then does it remove and confirm, and part 6's note on a created straggler applies.
   - **When the recorded docker is gone for good.** A record whose socket will never answer again
     (that docker was uninstalled) keeps its Task quarantined, because no cleanup can be
     confirmed. The sentence names the record's path; the person can check with `docker --host
     <socket> ps -a` where that still works and delete the record by hand, which is their decision.
     No command releases it.
   - **The startup sweep stays**, as a second net and for the two short containers, which have no
     record because the function that started each removes it inside its own deadline. It reads
     only the current default socket and claims nothing about any other.

### A1 completed after round 4: whose process is signalled, and what recovery may retire

Round 4 (`docs/superpowers/plans/2026-11-16-wave1-review-round4.md`, `7be409f`) closed every round 3
row, found no cancellation exit left without a shutdown owner, kept the owner's session ownership,
and found two recovery defects: a P1, part 7's restart path signalled any process whose command
line carried the container name; and a P2, the failed-launch retirement that part 3 kept reached
every record the reaper was given after a restart, a successful launch's included. The
coordinating session, which holds the architecture decisions, decided both designs; they are
written here as decided, with what answering them found. Part 8 replaces part 7's process-table
bullet and part 9 limits part 3's retirement; the rest of parts 3 and 7, and parts 1, 2, 4 and 6,
stand.

8. **The docker client is identified by what the kernel reports about it; a command line is never
   authority.** Round 4's input: a valid orphaned record names
   `tervin-launch-thr_0123456789abcdef0123456789abcdef`, and the owner is running a process of
   their own, `8123 /usr/bin/python3 /Users/owner/container-notes.py --name
   tervin-launch-thr_0123456789abcdef0123456789abcdef`. Part 7's listing matched pid 8123 and sent
   it `SIGKILL`. Any process can carry the name in its arguments, and an exact match of the
   argument pair accepts that input too. Now:
   - **What the record holds.** Once the client is spawned, the record gains a `[client]` table of
     three values, each read from the kernel about the spawned child rather than taken from what
     Tervin asked to spawn: `pid`; `start_sec` and `start_usec`, the process's start time as
     `proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &info, sizeof info)` reports it in `pbi_start_tvsec`
     and `pbi_start_tvusec`; and `path`, the executable as `proc_pidpath(pid, buf,
     PROC_PIDPATHINFO_MAXSIZE)` reports it. Every later check makes the same two calls, so a
     comparison is always of one kernel answer with another of the same kind. `sysctl`
     `kern.proc.pid.<pid>` also carries a start time (`kp_proc.p_starttime`); it is not used, so no
     comparison crosses two interfaces.
   - **When it is written: after the spawn, before anything else.** One function in
     `isolation.rs`, `record_client(record: &Path, child: u32) -> Result<(), String>`, reads the
     three and rewrites the record whole with `paths::write_private`, then syncs the directory.
     `LaunchGuard`'s constructor (part 6) calls it, so no adapter holds a guard for a client it has
     not recorded. The record's path reaches the adapter on `ContainerIdentity`, which gains
     `record: PathBuf`. Std's `spawn` reports a failed `exec` as its own error, so a child it
     returns is already docker and the path read is docker's. Nothing is written to the client and
     no reply is awaited before `record_client` returns. If it fails (the child already gone, a
     read refused, an executable path that is not UTF-8, longer than `PATH_MAX` or holding a
     control character, the write or the sync failing) the launch fails through `guard.abort()`
     with "the docker client's identity could not be recorded: <reason>", which part 1 returns as
     the launch's failure or as `ContainerUnconfirmed`.
   - **A later client of the same record: cleared before its spawn, recorded after it.** Found
     while answering. Codex exec spawns one client per turn under the session's one name (part 1),
     and the app-server's fallback starts exec after the first client was confirmed stopped. Had
     the record kept the previous client until the next was recorded, a crash between the next
     spawn and its `record_client` would leave a record naming a client that is gone, which
     recovery reads as gone, confirming cleanup while the unrecorded client could still create the
     container. So every spawn after the first for one record is preceded, immediately, by a
     rewrite that removes the `[client]` table (made only once the previous client was reaped and
     its container confirmed removed, which part 1 already requires before a next turn), and
     followed by `record_client`; a failure of either fails that turn as above and no next turn
     starts. Between turns the record keeps the last client, which is gone and is read as gone,
     so a crash while the session waits for the person's next prompt is not a quarantine.
   - **What recovery reads, and what each answer means.** For a record whose owner is gone (part
     7's rule), before any removal, the reaper reads the recorded pid with the same two calls and
     classifies the answer:
     - *Gone*: `proc_pidinfo` fails with `ESRCH`; or it reports a start time other than the
       recorded one, so the pid now belongs to a later process; or `pbi_status` is `SZOMB`, an
       exited process waiting for launchd, its parent since the crash, to reap it, which runs
       nothing and sends nothing. Nothing is signalled.
     - *The recorded client*: the pid answers with the recorded start time and the recorded path,
       and is not a zombie. The reaper reads all three again immediately before the signal and
       sends `SIGKILL` only if they still match; then it reads again until the client is gone,
       within `REMOVE_LIMIT`. A client still there after that is "the docker client <pid> did not
       stop", and the record and its quarantine stay for the next pass.
     - *Ambiguous*: the start time matches and the path does not; a read fails other than with
       `ESRCH` (`EPERM`, a short reply, no path); or the record has no `[client]` table. Nothing
       is signalled and the Task stays quarantined, saying why: "Tervin could not tell whether
       process <pid> is the docker client it started for container <name>: <reason>. Nothing was
       signalled. Its worktree, branch and launch claim are kept. The record is <path>." The
       reaper still removes the container on the recorded socket, because it is this launch's by
       name, label and daemon `ID` and removing it stops writes to the worktree; it does not count
       that removal as cleanup, because an unattributed client could still create the container
       again, and each retry removes any such later container.
   - **A record with no `[client]` table stays quarantined until the person deletes it.** It means
     Tervin stopped between writing the record and recording the client: before the spawn, or in
     the moments after it. The two cannot be told apart, and a client in the second case could
     still create and start the container after its removal was confirmed, which is the end part 6
     exists to prevent. So, in the same terms as a record whose docker is gone for good (part 7),
     the sentence names the container, the record's path and what to look for (a process running
     docker with `--name <name>`; `docker --host <socket> ps -a`); the person deletes the record
     when satisfied, and no command releases it.
   - **The window between the check and the signal, and why it is accepted.** The last read and
     `kill(pid, SIGKILL)` are consecutive calls on one thread, and the design signals by pid: no
     call it uses ties `kill` to the start time or the path. Two sequences could still put the
     signal on a process that is not the client, and neither is excluded:
     - *Another process passes the check.* It would need the recorded pid, the recorded start time
       to the microsecond and the recorded executable path. A process started after the client
       has a later start time, so this needs the wall clock set back between the two starts, a
       fork landing on the same pid in the same microsecond, and that process running the same
       docker binary. This is the residual the decision accepts: such a process is
       indistinguishable from the client by anything the record holds.
     - *The client ends inside the gap.* It exits after the last read, launchd reaps it, and the
       pid is issued to a new process before `kill` runs; that process receives the `SIGKILL`
       whatever its start time and path. This needs the client to exit, be reaped and have its
       pid issued again, all between two system calls on one thread. It is not excluded, and it
       is written here rather than claimed away.
     Both are accepted because each needs a coincidence inside one read-and-signal step, and the
     alternative, not signalling at all, leaves the end part 7 found open for every client that
     outlived the crash: it could create the container after its removal was confirmed.
   - **Command-line text is never read.** The `ps` listing, `PS_OUTPUT_LIMIT` and the `--name`
     match are gone. The container's name and labels still identify the container to docker; they
     never identify a process.
   - **Only macOS reads it.** `proc_pidinfo` and `proc_pidpath` are macOS's, and macOS is the only
     platform CLAUDE.md claims. Elsewhere `record_client` answers that the identity cannot be
     read, so a container launch fails there with that sentence. `agent-runtime` gains a direct
     `libc` dependency for these calls and `kill`, under `cfg(unix)`, at the version
     `terminal-core` and `tervin-app` already use, so no crate is added to the lock file.
   - **Tests.** `an_unrelated_process_carrying_the_container_name_is_never_signalled` (round 4's
     input, with a process whose arguments end `--name tervin-launch-<thread>` standing in for the
     owner's; the reaper's pass runs over four records naming that container: one whose client has
     exited, one with the decoy's pid and another start time, one with the decoy's pid and start
     time and docker's path, and one with no `[client]` table; after each pass the decoy is running
     with its start time unchanged, and the last two leave the Task quarantined with the reason);
     `a_client_is_gone_signalled_or_ambiguous_by_its_pid_start_time_and_path` (no docker: the
     classification over each answer above); `arming_a_launch_guard_records_the_clients_identity_before_it_returns`
     (a real child: the record holds the pid, start time and path the kernel reports for it; with
     the record's directory unwritable, arming fails and the child is stopped and reaped);
     `a_codex_turn_never_starts_while_the_record_names_the_previous_turns_client` (a stand-in
     client that reads the record as its first act: on the second turn it finds no `[client]`
     table or its own pid, never the first turn's); and
     `a_client_that_outlived_its_tervin_is_stopped_before_the_container_is_removed`, amended: the
     client is started outside the test's process tree and recorded with `record_client`, and the
     reaper signals it only after the second read matched, sees it gone, then removes and
     confirms.
9. **Recovery cleans the container; the record's outcome alone decides what happens to the Task.**
   Round 4's input: a successfully launched Task reaches Review with committed changes and a clean
   checkout; Tervin crashes; after the restart the reaper stops the surviving client and confirms
   the container removed, and part 3's rule then retires the checkout (non-force removal succeeds
   on a clean one), deletes the branch (or Git keeps an unmerged one) and releases the claim;
   Approve then fails canonicalising the path the Task still names (`work.rs:1564`). A confirmed
   removal shows that the container is gone. It does not show that the launch failed, and
   `release_task_launch` says of itself "Never used after an agent started" (`store.rs:1762-1764`).
   Now:
   - **The record carries the launch's outcome.** `outcome` is absent when the record is written.
     `attempt_launch` writes it where it already records the launch's outcome, with
     `paths::write_private` and a directory sync:
     - in the `Ok` arm (`work.rs:3992`), after the Ledger row and `finish_task_launch` have been
       attempted, whatever they returned: `outcome = "launched"`, because `start` returned a
       handed-over session and an agent started. A write that fails is added to the launch's
       `problem`, the existing sentence that tells the person the agent started.
     - in the `Err` arm (`:4017`), before the Ledger row and before anything is retired or
       released: `outcome = "failed"`, with the error's code. In the ordinary branch the record is
       then removed and the checkout retired as today (part 7's order); for
       `container_unconfirmed` the record stays with the reaper.
     A write that fails leaves the record without an outcome, which recovery reads as uncertain,
     the cautious reading. An `outcome` holding any other word is unreadable (part 7), never
     uncertain.
   - **Cleanup and disposition are two steps.** Cleanup is the client gone (part 8; for a client
     this process still holds, `reaped`, part 6) and the container confirmed absent on the
     recorded socket under the recorded daemon `ID` (part 7). Recovery after a crash establishes
     cleanup, and cleanup decides nothing about the Task. Once cleanup is confirmed, what
     happens to the Task is decided by the record's `outcome` and by nothing else: not the
     reaper's map, not the Task's status, not the claim on the board.
     - `launched`: the record is removed and nothing else is done. The checkout, the branch, the
       claim and the port stay with the Task for the existing verdict paths, which read a Task
       whose Thread is not registered as one with no session to stop (`work.rs:1372`): Approve
       canonicalises and merges the checkout (`:1564`), Send back without a live Thread releases
       the claim (`store.rs:2385-2389`), and Reject keeps the worktree. Round 4's input now
       approves.
     - `failed`: the failed-launch retirement, as the ordinary failure branch does it
       (`work.rs:4024-4041`): the record removed first (part 7's order), then the worktree removed
       without force (Git refuses a dirty one, which is kept and said), the branch deleted unless
       Git refuses, the claim and the allocated port released. This is the only automatic
       retirement, and it needs a record that says the launch failed.
     - No outcome: uncertain. Tervin stopped after writing the record and before recording the
       outcome, so the client may never have run, or an agent may have started and written. The
       checkout, branch, claim and port are kept, and nothing is retired, deleted or released, on
       this pass or any later one. The record is rewritten with `cleaned_at` and stays as the
       Task's mark, listed in Settings (`IsolationStatus.unconfirmed`, with its state): "Tervin
       stopped while launching this Task, before it recorded whether the launch succeeded.
       Container <name> is confirmed removed. Its worktree <path>, branch <branch> and launch
       claim are kept: look at the worktree and decide what to keep. The record is <path>." A mark
       quarantines nothing, because nothing Tervin started is left to run, and the person's own
       acts on the Task proceed as they do for any Task a killed process left claimed
       (`store.rs:1686-1687`); this design adds no command for it. The reaper removes the mark on
       a later pass once the Task no longer holds the claim the record names (its `thread_id` is
       another or none, or the Task is gone).
   - **The in-process reaper reads the same field.** An entry `task_launch` hands over for
     `container_unconfirmed` (part 3), or one the reaper takes from `isolation::abandoned` (part
     6), is disposed of by its record's outcome once its removal is confirmed. A dropped launch,
     whose `Err` arm may never have run, therefore has no outcome and is uncertain, not failed.
   - **What the quarantine is now.** Part 7's refusal applies while a record names the Task and
     its cleanup is not confirmed. A `launched` or `failed` record is removed when its cleanup is
     confirmed; a cleaned record without an outcome is a mark.
   - **How many there are.** Part 7's bound holds for records whose cleanup is pending: one per
     claimed Task. A mark outlives its claim by at most one pass of the reaper, `REMOVE_RETRY`. A
     Task whose claim was released and launched again within that pass holds the mark and the new
     launch's record together; they differ in thread id and file name, and only the new one can
     quarantine.
   - **Tests.** `a_successful_launch_recovered_after_a_crash_keeps_its_checkout_for_its_verdict`
     (round 4's input against a real repository and board: a record saying `launched` whose owner
     is gone, its Task in Review with a committed change and a clean checkout, its client gone and
     its container absent on the recorded socket; after the reaper's pass the record is gone, the
     worktree, branch, claim and port are kept, and Approve then canonicalises the checkout and
     merges); `a_crash_before_the_outcome_was_recorded_keeps_the_checkout_and_claim_and_marks_the_task`
     (the same Task with no outcome in its record, and a second record standing for a dropped
     launch: after several passes the worktree, branch, claim and port are kept and the record
     holds `cleaned_at` and is listed with the mark's sentence; deleting the Task is not refused,
     and the next pass removes the mark); `only_a_record_that_says_the_launch_failed_takes_the_failed_launch_retirement`
     (`failed`: the record removed, a clean worktree retired, its branch deleted, the claim and
     port released; a dirty worktree kept by Git's refusal, and said); and
     `a_record_is_written_before_the_client_is_spawned_and_removed_only_after_a_confirmed_cleanup`,
     amended: after a `start` returning `Ok` the record says `launched` once `finish_task_launch`
     has run, and after one returning `ContainerUnconfirmed` it says `failed` before the Ledger
     row is written.

## A2. Which docker every call talks to

### The problem, from the tree

- **The probe uses Tervin's own environment.** `probe` and `inspect_image` run
  `Command::new(docker)` with nothing removed or added (`isolation.rs:378-422`), so their
  destination is whatever `DOCKER_HOST`, `DOCKER_CONTEXT` and `~/.docker/config.json`'s current
  context select at that moment.
- **A launch uses the profile's environment as well.** `wrap` leaves `env` on the config "where the
  adapter applies it to the client" (`isolation.rs:181-186`), and `apply_env`
  (`runtime.rs:312-319`) sets every pair on the docker client's process. Round 1's input: a
  profile with `DOCKER_HOST=tcp://remote.example:2375` and an API key launches against that daemon
  and forwards the key to it with `-e NAME`.
- **The person can change it between calls.** `docker context use` in a terminal changes the
  destination of every later call Tervin makes, between the probe, the preview, the launch and the
  removal.
- **A removal sent to the wrong daemon looks like success.** `docker rm -f` against a daemon that
  never held the container answers that no such container exists, which A1 reads as removed.
- **What docker reports**: `docker info --format json` carries the daemon's `ID` and `Name` and
  the client's `ClientInfo.Context` (the captured reply,
  `crates/agent-runtime/tests/fixtures/docker_info.json`, `"ID"` at line 2, `"Name"` at 85,
  `"Context"` at 291). The CLI's destination selectors are `--host`, `DOCKER_HOST`, `--context`,
  `DOCKER_CONTEXT` and the config's current context, and a TCP endpoint's TLS settings are
  `DOCKER_TLS_VERIFY` and `DOCKER_CERT_PATH` (Docker CLI reference, cited by round 1).

**Inside the existing architecture, and answered in the gate, not here**: a container launch
refuses a profile whose `env` names any docker client variable (`DOCKER_HOST`, `DOCKER_CONTEXT`,
`DOCKER_CONFIG`, `DOCKER_TLS_VERIFY`, `DOCKER_CERT_PATH`, or any other `DOCKER_` name), and no such
name is forwarded with `-e`. That separates the agent's environment from the client's controls; it
does not decide which daemon the client talks to, which is this question.

### Option 1: pin a local socket

At probe time, resolve the destination once to an endpoint: `DOCKER_HOST` in Tervin's environment
if set, otherwise the current context's endpoint (`docker context inspect --format
'{{.Endpoints.docker.Host}}'`). Accept only a `unix://` endpoint; otherwise both tiers are unmet
with "a docker daemon that is not on this machine is not offered (<scheme>)". Every later call
(inspect, version read, observe, launch, removal, sweep) passes `--host <endpoint>` and removes
`DOCKER_HOST`, `DOCKER_CONTEXT`, `DOCKER_TLS_VERIFY` and `DOCKER_CERT_PATH` from that process's
environment (empty values in `LaunchConfig.env` are removals). The endpoint and the daemon's `ID`
are on the `Probe`, in the retained Plan, in the preview and in the Ledger detail. Before a launch
and before a removal, `docker --host <endpoint> info --format '{{.ID}}'` must equal the probe's;
otherwise the launch is refused ("the docker daemon at <endpoint> is not the one the preview
named; preview again") and the removal is reported as not confirmed. **Corrected after round 2**:
the refusal sentence above implied that an accepted endpoint is on this machine; the decided
wording is "docker's default endpoint is not a local socket (<scheme>)" ("A2 as decided").

- **Cost**: a remote daemon (TCP or SSH) is not offered. (**Corrected after round 2**: a TCP or
  SSH endpoint is not used; a remote daemon behind a local socket is neither offered nor
  detected.) OrbStack and Docker Desktop both serve a
  local socket, so this machine loses nothing it uses today. One more `docker info` per launch and
  per removal. Not verified: what the CLI does with `--host` while `DOCKER_CONTEXT` is set; the
  environment removal is the primary control for that reason. (**Observed after round 3**, docker
  29.8.2 on this machine: `--host` wins over both the current context and `DOCKER_CONTEXT` in the
  environment; "A2 as decided" has the commands.)
- **Gain**: a credential forwarded into a container reaches a daemon on this machine only, so
  SECURITY.md's enumeration of where Tervin's process reaches the network needs no new row.
  **Corrected after round 2: this gain is not established.** A `unix://` endpoint is a socket on
  this machine, not a daemon on it: `/tmp/docker-forward.sock` can forward to another machine's
  `/var/run/docker.sock`, and every `--host` and daemon-`ID` comparison then succeeds while the
  container's environment reaches the remote daemon (round 2's input). The decided contract is
  "A2 as decided" below.

### Option 2: pin a context by name

At probe time, record the context name (`ClientInfo.Context`) and the daemon's `ID`. Every later
call passes `--context <name>` and removes `DOCKER_HOST` and `DOCKER_CONTEXT` from its
environment; the daemon's `ID` is checked before a launch and before a removal, as in Option 1.

- **Cost**: a remote context (TCP with TLS, or SSH) works, and so a forwarded credential crosses
  the network to another machine, a destination SECURITY.md does not list and would have to.
  `docker context update` can repoint a name; the `ID` check catches a different daemon, not a
  different route to the same one. Not verified: what the CLI does with `--context` while
  `DOCKER_HOST` is set.

### Option 3: ambient, checked

Pin nothing. Remove the profile's docker variables (as the gate already does) and check the
daemon's `ID` before a launch and before a removal.

- **Cost**: a `docker context use` between the check and the run changes the destination after it
  was checked, for the launch and for the removal; the window is small and it is not closed. The
  smallest change.

### Recommendation

**Option 1.** It is the only option under which "the container ran where the preview said" and
"the container was removed" are both checkable. (**Superseded after round 2, and corrected here
after round 3, which found it still standing**: this sentence went on to say that Option 1 "keeps
every forwarded credential on this machine". It does not: a socket on this machine can forward to
another machine's daemon, and the decided contract, "A2 as decided" below, claims a local socket
and nothing about where its daemon runs.)

### Question for the owner

**A2.** May a container launch use a docker daemon that is not on this machine? If not, Option 1.
If so, Option 2, with SECURITY.md naming a remote daemon as a place a forwarded credential goes.

### A2 as decided, clarified after round 2

Round 2 accepted the pin as the right control against redirection between calls and found its
locality conclusion stronger than its evidence (P2): a socket address on this machine says nothing
about where the daemon behind it runs. It asked the owner either to define how an accepted socket
is attributed to the intended local service, or to accept a "local socket; upstream locality not
established" contract. **The owner accepted the narrower contract on 2026-11-16**, and the design
is:

- **One socket: docker's own default, resolved once and pinned.** "Docker's own default" is read
  here as the socket docker itself would use with no `--host` and no `--context`: `DOCKER_HOST` in
  Tervin's own environment if set, otherwise the current context's endpoint (`docker context
  inspect --format '{{.Endpoints.docker.Host}}'`), which is `unix:///var/run/docker.sock` when the
  current context is docker's built-in `default`. The probe resolves it once; anything but a
  `unix://` path is refused with "docker's default endpoint is not a local socket (<scheme>);
  Tervin uses docker only through one", and both tiers are unmet. The resolved socket is pinned:
  the Probe, the retained Plan, each observation and each reaper entry carry it, and every later
  docker call for that Plan (the version read, `observe`, the launch, removal, the reaper's
  retries) passes `--host <socket>`, with `DOCKER_HOST`, `DOCKER_CONTEXT`, `DOCKER_TLS_VERIFY` and
  `DOCKER_CERT_PATH` removed from that process's environment (an empty value in
  `LaunchConfig.env` is a removal), so neither a later `docker context use` nor an environment
  change moves a Plan's calls. The startup sweep resolves the socket the same way when it runs.
  **This reading is the session's, and is said so for the owner to confirm or correct**: on this
  machine on 2026-11-16, `/var/run/docker.sock` did not exist and the current context, `orbstack`,
  named `unix:///Users/<user>/.orbstack/run/docker.sock` (absent at that moment too, with OrbStack
  not running). Read instead as the CLI's compiled-in `unix:///var/run/docker.sock` whatever the
  context says, the pin would leave both tiers unmet on this machine whenever OrbStack does not
  create that link, which nothing here has checked. (**Round 3** accepted the environment and
  context reading as the one the rest of the design is consistent with, and found its order
  wrong; the next bullet replaces the order.)
- **Corrected after round 3: docker answers which selector wins, and both set is refused.** Round 3
  pointed out that Docker's CLI reference says `DOCKER_CONTEXT` overrides `DOCKER_HOST`
  (<https://docs.docker.com/reference/cli/docker/#environment-variables>), while the bullet above
  takes `DOCKER_HOST` first; its input was `DOCKER_CONTEXT=orbstack` with
  `DOCKER_HOST=unix:///tmp/other.sock`. The installed CLI does the opposite of its documentation.
  Observed on this machine on 2026-11-16, docker 29.8.2 under OrbStack, with
  `DOCKER_HOST=unix:///tmp/tervin-probe-nonexistent.sock` and `DOCKER_CONTEXT=orbstack` both set:
  `docker context show` printed `default`; `docker context inspect --format '{{.Name}}
  {{.Endpoints.docker.Host}}'` printed `default unix:///tmp/tervin-probe-nonexistent.sock`; and
  `docker info` tried to connect to `/tmp/tervin-probe-nonexistent.sock`. With one of them alone,
  or neither, the CLI and its documentation agree: `DOCKER_HOST` alone gave its socket,
  `DOCKER_CONTEXT=default` alone gave `unix:///var/run/docker.sock`, and neither gave the current
  context's, `orbstack`'s. Also observed: `--host <socket>` wins over the current context and over
  `DOCKER_CONTEXT` in the environment. The resolution is therefore:
  1. When `DOCKER_HOST` and `DOCKER_CONTEXT` are both set and non-empty in Tervin's environment,
     both tiers are unmet with "DOCKER_HOST and DOCKER_CONTEXT are both set in Tervin's environment,
     and docker's documentation and docker <client version> disagree about which one it uses; unset
     one". Tervin picks neither, because each choice contradicts one of the two, and a person who
     set both cannot be presumed to mean either. No docker command is run for the resolution.
  2. Otherwise Tervin asks the CLI: `docker context inspect --format '{{.Endpoints.docker.Host}}'`
     with no context name, under Tervin's own environment, which is the endpoint the CLI itself
     resolves from `DOCKER_HOST`, `DOCKER_CONTEXT`, `DOCKER_CONFIG` and the current context. Tervin
     no longer re-implements docker's order. A CLI that refuses `context inspect` without a name, or
     a `DOCKER_CONTEXT` naming a context that does not exist (observed: an error naming it), fails
     the call, and both tiers say docker's destination could not be checked, never a guess.
  The rest is unchanged: only a `unix://` endpoint is accepted, the socket is checked to exist,
  and it is pinned, and the pinned calls still remove the four variables as defence although
  `--host` already wins over them.
- **Any other socket a profile names is refused.** A container launch refuses a profile whose
  `env` holds any `DOCKER_` name (T048, `review-gate.md` item 3), which is how a profile would name
  another socket or host, and nothing else in a profile reaches the client's destination.
- **When the socket is not there.** The probe checks that the resolved path exists and is a Unix
  socket, following a symbolic link. Otherwise both tiers are unmet with "docker's socket <path>
  is not present: start docker", the existing daemon-not-answering wording's sibling.
- **The daemon's `ID` is still checked** before a launch, before each removal and on each sweep,
  against the probe's (or the reaper entry's), so a different daemon behind the same socket
  between two calls refuses the launch or leaves the removal unconfirmed. That is all the `ID`
  shows: that two answers came from one daemon, not where it runs.
- **What every surface says.** The destination in the retained Plan, the preview, Settings, the
  Ledger detail and each observation is the socket and the daemon's `ID`, with the sentence
  "local socket; where its daemon runs is not checked". No sentence says the daemon, the
  container or a forwarded key is on this Mac. A profile's variables passed by name with `-e`
  reach whatever daemon answers on that socket, and Tervin does not establish where that is.
  SECURITY.md gains that sentence with the container paragraph (T041), beside the statement that
  forwarding is by name and no value is in argv; its enumeration of where Tervin's own process
  reaches the network is unchanged, because the docker client, not Tervin's process, opens the
  socket.
- **What this keeps from Option 1.** The probe, the launch and the removal talk to one socket for
  the whole life of a Plan, which is what makes "the container was removed" checkable against one
  daemon; and a TCP or SSH endpoint is never used, because only a `unix://` socket is accepted.
  What it drops is the claim that this keeps anything on this machine.

## A3. Where the per-project isolation defaults are stored

### The problem, from the tree

Round 1 confirmed the cost the gate named and asked for an explicit decision: "Retain that choice
only explicitly; moving to a configuration file is an architectural decision for the owner."

- `paths::board_db()` is one file in the user's data directory, shared by every build on the
  machine (`store.rs:45-46`).
- `refuse_a_future_schema` (`store.rs:583-614`) refuses the whole board, not one table, when the
  file is stamped above the build's `SCHEMA_VERSION` (5, `store.rs:53`). So the first time any build
  carrying a step 6 opens the board, every build without it (another worktree's, another branch's,
  an installed older app) stops opening the board until it is rebuilt with the step. This machine
  runs several worktrees' builds at once.
- A version number written by any build is spent (`store.rs:41-52`, the history of step 3), so the
  number is allocated when the step lands and never reused.
- Round 1 agreed that a new table needs no `UPGRADES` entry: the version rises and the batch's
  `CREATE TABLE IF NOT EXISTS` creates it (`store.rs:677`, `:694-712`).

### Option 1: the board database, at the next schema step

The `project_isolation` table of `review-gate.md` item 5.

- **Cost**: the compatibility break above, on the day it lands, for every other build on the
  machine. **Gain**: SQLite's locking between two builds saving at once; the migration machinery.

### Option 2: a configuration file

`config_dir()/isolation.toml`, one table per project keyed by `project_key(root)`
(`work.rs:1872-1877`), written whole with `paths::write_private` (`paths.rs:207`), beside the
files that already live there: `agents.toml` (`profile.rs:395`), `terminals.toml`
(`terminal_profile.rs:234`), `mcp.json` (`mcp.rs:58`).

- **Cost**: a reader and a writer of its own, with no migration chain (an unknown key is ignored,
  a missing file is no defaults, a malformed one is said in Settings and not used). Two builds
  saving at once: the later write wins whole (a temporary file and a rename keep the file intact,
  they do not merge two saves). Host paths in `extra_mounts` sit in a plain file, as
  `agents.toml`'s already do. **Gain**: no schema step; an older build ignores the file.

### Option 3: a separate SQLite file

- **Cost**: a second migration chain and a second refusal of future versions, for one small table.
  **Gain**: locking. Listed for completeness; not recommended.

### Recommendation

**Option 2.** The defaults are settings a person saves with a press, never written in a
transaction with Task rows, and the board's compatibility break falls on exactly the setup this
repository is built on.

### Question for the owner

**A3.** The board database at a new schema step, or `config_dir()/isolation.toml`?

### A3 as decided, corrected after round 2

Option 2. Round 2 found its location, per-project fields and older-build behaviour specified, the
precedence rule sound against `.tervin/` content, and no board migration needed. It found the
writer's contract wrong (P2). Its input: save A opens `isolation.toml.tmp-<pid>`; save B, in the
same process, finds that name, removes it as a leftover (`paths.rs:216-232`) and creates its own;
A then renames B's file while B is still writing it, so A can report success while a preview reads
B's partial TOML. Three corrections, none of which changes the storage choice:

- **One writer at a time in a process.** `isolation_defaults_save` holds a process-wide lock (a
  `static` `Mutex`, because two `AppState`s in one test process write the same file) across the
  read, the change to its project's table and the write, so two saves in one process are applied
  one after the other and neither loses the other's project. Two builds saving at once remain
  last-writer-wins for the whole file, as Option 2's cost already says; that is a separate,
  accepted behaviour and this lock does not claim to change it.
- **A temporary name no live writer can lose.** `paths::write_private` names its temporary file
  `<file>.tmp-<pid>-<uuid>` (a fresh `uuid::Uuid::new_v4()`, already a `tervin-core` dependency)
  and opens it with `create_new` as today; a file already at that name is an error, never removed.
  The old name was `<file>.tmp-<pid>`, and a file found there was removed as a dead process's
  leftover, which is exactly what a second writer in the same process looked like. The other
  callers (`agents.toml`, `terminals.toml`, `mcp.json`) get the same fix. A write that crashes
  leaves its temporary file beside the target, mode 0600 and never read; the old name was
  reclaimed only when the same pid happened to write again, so this loses nothing that worked.
  `a_private_file_kept_as_a_link_stays_a_link_and_a_link_at_the_temporary_name_is_not_followed`
  (`paths.rs:529`) plants its link at the old pid-only name, which the new writer never opens; it
  keeps that link and now asserts it is neither followed nor removed, and a new test,
  `two_private_writes_in_one_process_never_take_each_others_temporary_file`, runs two writes of
  one path on two threads many times and requires every read between them to be one whole
  version.
- **Missing is not unreadable.** Reading the file has three answers: **absent** (no file, or no
  table for this project), which is no saved defaults; **read**, a table whose known keys parse
  (unknown keys ignored); and **unusable**, with the reason (the file exists and cannot be read,
  is not valid TOML, or a known key holds a value that is not one, such as a tier word that is not
  `worktree`, `container` or `gvisor`). Settings says an unusable file's reason. `preview_launch`
  treats unusable as "the saved setting is not known", not as absent: with no tier chosen in the
  launch modal, the preview is `launch_unmet` with "The saved isolation defaults in
  <config_dir>/isolation.toml could not be read: <reason>. Fix or remove the file, or choose a
  tier for this launch."; with a tier chosen in the modal, that tier is the person's own act and
  is used, and the preview carries a line saying the saved defaults could not be read. An
  unreadable saved Container setting therefore never becomes an effective Worktree default.

## T002 and T003 as decided

Round 1 recorded both defaults as unsafe to build on, and round 2 found T019 still composing its
Plan from them (P1, 008-35). The owner decided both on 2026-11-16.

**T002: Container is held back for Claude.** It is not offered for a Claude profile until a real
Claude in a container has been observed asking for permission through Tervin; other agents may use
containers.

- *Which profiles.* A profile is a Claude profile when its runtime is `claude-code` (the Claude
  Code adapter's own id, `RUNTIME_ID` at `claude/mod.rs:60`, which the default profile uses,
  `profile.rs:153`) or `claude-code-acp` (Claude Code through its ACP bridge, `acp/mod.rs:150`),
  whatever its binary is named, or when the agent its Plan would name (the file name of
  `profile.binary`) is `claude` or `claude-code-acp`. **Corrected after round 3**: this bullet
  said runtime `claude`, which no adapter is called; round 3's profile, `id = "work"`, `runtime_id
  = "claude-code"`, `binary = "/opt/agents/claude-work"`, matched neither test and reached the
  native adapter's container branch. The test is one function beside the adapters,
  `agent_runtime::isolation::container_hold(runtime_id: &str, binary: &str) -> Option<&'static
  str>`, which reads `claude::RUNTIME_ID` itself and the bridge's id from one constant that its
  registration at `acp/mod.rs:150` also reads, so `tervin-app` holds no second spelling of either
  and renaming one is a change in one place. The host calls it at preview and at submit. The ACP
  bridge is included because the decision is about observing Claude itself ask, and no Claude has
  been observed asking from a container by either route; the ACP gate was observed in a container
  with a test peer only (T023). This is the narrower reading, said so, and the owner can widen it.
  What cannot be decided: under any other runtime, a wrapper with another name that runs Claude is
  not recognised.
- *What a person sees.* `preview_launch` gives both container segments of a Claude profile the
  `unmet` "Container is not offered for Claude Code until a Claude in a container has been
  observed asking for permission through Tervin. Use a profile for another agent, or launch in a
  worktree." The submit-time check repeats it, so a retained Plan for a Claude profile cannot
  exist. No Plan, mount or argv is composed for one.
- *How the hold ends.* T027 records a real Claude in a container sending a permission request that
  Tervin answered. Lifting the hold is a code change that cites that observation and is reviewed
  with T003's rule below; nothing lifts it at run time. The Claude adapter's built container
  branch (no hook, `CONTAINER_GATE_NOTE`, T025) stays in the tree and is unreachable from the host
  meanwhile; the protected-area table still lists it, because it exists.

**T003: only a dedicated config directory the profile names, and never a shared one.**

- *Which variable names one.* A closed list, by runtime: `CLAUDE_CONFIG_DIR` for the Claude
  adapter (`claude/mod.rs:1319`). Round 1's "and the like" is gone; adding a runtime's variable to
  the list is a change with its own review. While T002 holds Claude back, no runtime in the list
  can launch in a container, so **T019 mounts no config directory at all**, and a variable on the
  list in any other profile's env is forwarded by name like any other and mounts nothing. The rule
  below is built with the change that lifts T002 and reviewed with it.
- *Refused* (the launch is `launch_unmet` with the reason; nothing is mounted instead): a value
  that does not resolve, or does not resolve to a directory; the person's home directory or any
  ancestor of it, which includes `/`; `~/.claude` or anything under it; a directory `widens_reach`
  names (a socket, `~/.ssh` or under it); and a shared directory. Each check runs on the canonical
  path, and the prefix checks on the written path as well, so a link cannot carry a path past them.
- *Every mount, not only the config directory's* (**corrected after round 3**). Round 3's input: a
  non-Claude profile whose saved extra mounts bind `/Users/owner/.claude` to `/home/agent/.claude`.
  Extra mounts were checked only by `widens_reach`, so "no Plan mounts a config directory" did not
  hold. Now every mount in a Plan (the worktree mount, each extra mount, and after T002 lifts the
  config-directory mount) is refused at preview, and again when `attempt_launch` re-canonicalises
  the sources at submit, when its source equals, lies under, or is an ancestor of a *recognised
  config location*. The list is closed: `~/.claude`; `~/.claude.json`, Claude Code's own store
  (`instructions.rs:630` reads it as that); and every directory a profile in `agents.toml` names by
  a variable on the list above (for the config-directory mount itself, its own profile's directory
  is the one being mounted and is checked by the rules above instead). An ancestor is refused
  because it contains the location: the home directory and `/` contain `~/.claude`. Comparison is
  by path components (so `~/.claude-other` is not under `~/.claude`), on the canonical source
  against canonical locations (each canonicalised through its longest existing ancestor, so a
  location that does not exist yet is still where it would be), and on the written spelling as
  well, so a link cannot carry a path past it. A link inside a mounted directory that points at
  `~/.claude` is resolved inside the container, against the container's own filesystem, where
  nothing outside the mount set exists; checking the mount set's sources is therefore the whole
  check. Not seen: a hard link to a file inside `~/.claude` placed in a mounted directory, because
  nothing walks a mount's contents. This changes one earlier answer, said here: an extra mount of
  the home directory or an ancestor was named as widening reach and allowed (`review-gate.md` item
  2); it is now refused, because it contains `~/.claude`. A socket and `~/.ssh` stay named and not
  refused, as round 1 agreed. Other agents' own directories (`~/.codex`, `~/.gemini`) are not on
  the list: T003 was decided about Claude's, and adding one is a change with its own review; a
  mount of one is the person's explicit choice and is listed in the preview with its path, as
  every mount is.
- *How "shared" is decided.* From what Tervin can read, a directory is shared when any of these
  holds: it is not owned by the uid Tervin runs as; its mode grants any permission to group or
  other (`mode & 0o077 != 0`); or another profile in `agents.toml` names the same canonical
  directory, by any variable on the list, which is what makes it not dedicated.
- *What cannot be decided, said in the preview.* Access control lists are not read, so an ACL
  entry granting another account access is not seen; whether another program on this machine, a
  synced folder or a network volume also uses the directory is not visible; and whether the sign-in
  inside it belongs to the person is opaque. The preview's line reads (**corrected after round 3**,
  which found "closed to other accounts" stronger than a check that does not read ACLs; its input
  was an owner-owned mode-0700 directory with an ACL granting another account read and search):
  "Mounted read-write: <dir>, which <profile> names as its config directory. Tervin checked its
  owner and its mode bits: you own it, and it grants nothing to group or others; and no other
  profile names it. Access control lists were not read, so an ACL giving another account access is
  not seen, and Tervin cannot tell whether another program or a synced folder also uses it."

## The owner decisions this file does not touch

T004, T005 and T007 stay open and are not decided here or in the gate (`tasks.md`, Phase 1).
Round 1 recorded, without deciding them:

- **T004 (no git directory mounted)**: restrictive and honestly describable.
- **T005 (the level on the probe) and T007 (gVisor unmet on macOS)**: do not themselves require
  unsafe behaviour.
