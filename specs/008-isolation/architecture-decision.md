# Architecture decision: a container's life, its docker, and where the defaults live

**Feature**: [spec.md](spec.md) | **Gate**: [review-gate.md](review-gate.md) | **Written**:
2026-11-15, after round 1 of the wave 1 review | **Status**: decided by the owner on 2026-11-16;
round 2 of the review returned NO-GO the same day; the owner decided A2's locality contract, T002
and T003, and A1 and A3 are completed below for round 3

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
   While an entry exists, the paths that release a Task's claim or retire its worktree when its
   Thread is not registered (the verdict paths at `work.rs:1385`, `:1447` and `:1465`) refuse for
   that thread with the container's sentence. The entries cross IPC in `IsolationStatus` as
   `unconfirmed`, so Settings names each one (`review-gate.md` item 1).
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
5. **After a restart.** The reaper's map is memory. What is durable is the Task's claim, the
   worktree, the Ledger row, and the container's own labels (`org.tervin.thread` and
   `org.tervin.pid`, whose process is gone). The startup sweep removes the container, or, when it
   cannot, adds an entry for it to the reaper's map, so the release paths keep refusing for that
   thread. A container the sweep removed leaves a Task holding a claim with no live Thread, which
   the existing paths for such a Task release as they do today.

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
  environment removal is the primary control for that reason.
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
"the container was removed" are both checkable, and it keeps every forwarded credential on this
machine.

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
  create that link, which nothing here has checked.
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

- *Which profiles.* A profile is a Claude profile when its runtime is `claude` (the Claude Code
  adapter) or `claude-code-acp` (Claude Code through its ACP bridge, `acp/mod.rs:150`), or when the
  agent its Plan would name (the file name of `profile.binary`) is `claude` or `claude-code-acp`.
  The ACP bridge is included because the decision is about observing Claude itself ask, and no
  Claude has been observed asking from a container by either route; the ACP gate was observed in a
  container with a test peer only (T023). This is the narrower reading, said so, and the owner can
  widen it. What cannot be decided: a wrapper with another name that runs Claude is not
  recognised.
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
- *How "shared" is decided.* From what Tervin can read, a directory is shared when any of these
  holds: it is not owned by the uid Tervin runs as; its mode grants any permission to group or
  other (`mode & 0o077 != 0`); or another profile in `agents.toml` names the same canonical
  directory, by any variable on the list, which is what makes it not dedicated.
- *What cannot be decided, said in the preview.* Access control lists are not read, so an ACL
  entry granting another account access is not seen; whether another program on this machine, a
  synced folder or a network volume also uses the directory is not visible; and whether the sign-in
  inside it belongs to the person is opaque. The preview's line reads "Mounted read-write:
  <dir>, which <profile> names as its config directory. Tervin checked that it is yours, closed to
  other accounts and named by no other profile; it cannot tell whether another program or a synced
  folder also uses it."

## The owner decisions this file does not touch

T004, T005 and T007 stay open and are not decided here or in the gate (`tasks.md`, Phase 1).
Round 1 recorded, without deciding them:

- **T004 (no git directory mounted)**: restrictive and honestly describable.
- **T005 (the level on the probe) and T007 (gVisor unmet on macOS)**: do not themselves require
  unsafe behaviour.
