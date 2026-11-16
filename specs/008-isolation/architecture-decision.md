# Architecture decision: a container's life, its docker, and where the defaults live

**Feature**: [spec.md](spec.md) | **Gate**: [review-gate.md](review-gate.md) | **Written**:
2026-11-15, after round 1 of the wave 1 review | **Status**: decided by the owner on 2026-11-16;
the designs go to round 2 of the review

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
- **A2: Option 1, this Mac only.** Every docker call is pinned to the local socket; a profile cannot
  move it with `DOCKER_HOST` or a context, so a key forwarded into a container never leaves this
  machine. A remote daemon is not offered.
- **A3: Option 2, a configuration file.** The per-project defaults live in
  `config_dir()/isolation.toml`; the board database keeps schema 5, so no other build on this
  machine is made to refuse the board.

The blocked tasks below now wait on round 2 of the review of these designs, not on the owner.

The questions as they were put, and the options weighed, follow unchanged. The part of the destination finding that stays inside the existing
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
named; preview again") and the removal is reported as not confirmed.

- **Cost**: a remote daemon (TCP or SSH) is not offered. OrbStack and Docker Desktop both serve a
  local socket, so this machine loses nothing it uses today. One more `docker info` per launch and
  per removal. Not verified: what the CLI does with `--host` while `DOCKER_CONTEXT` is set; the
  environment removal is the primary control for that reason.
- **Gain**: a credential forwarded into a container reaches a daemon on this machine only, so
  SECURITY.md's enumeration of where Tervin's process reaches the network needs no new row.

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

## The owner decisions this file does not touch

T002 to T005 and T007 stay open and are not decided here or in the gate (`tasks.md`, Phase 1).
Round 1 recorded, without deciding them:

- **T002 (Claude Code in a container), default "allowed, drawn observed"**: unsafe to build on
  while the permission bridge and Stop behaviour are unverified. A Claude launch in a container
  takes the branch that installs no hook (`claude/mod.rs:498`), and nothing has observed a
  `can_use_tool` arriving from a containerised Claude (T027 is unbuilt), nor a Stop removing its
  container (A1).
- **T003 (runtime config directory), default "only a directory the profile's env names, never
  `~/.claude`"**: unsafe as a confinement claim, because `CLAUDE_CONFIG_DIR=/` or a directory
  shared across accounts is still "a directory the profile names".
- **T004 (no git directory mounted)**: restrictive and honestly describable.
- **T005 (the level on the probe) and T007 (gVisor unmet on macOS)**: do not themselves require
  unsafe behaviour.
