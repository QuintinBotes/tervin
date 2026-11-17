# Review gate: Container and gVisor isolation

**Feature**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md), section "Review gate" |
**Written**: 2026-11-15, amended after round 1 the same day and after rounds 2, 3 and 4 on 2026-11-16 |
**Blocks**: T019, T020, T032, T034, T036, T037, T048, T050, T051 | **Owner decisions**:
[architecture-decision.md](architecture-decision.md)

**Tree read**: branch `wave-1-review-gates` at `5fc74f1`. Every `file:line` below was read there
on 2026-11-15. Line numbers move daily in this tree; each is given with its symbol.

**Status of the review: round 1 returned NO-GO; this file is amended for round 2, and two
findings wait on the owner.** Round 1 ran on 2026-11-15 against `7657e03` and is recorded unedited
in `docs/superpowers/plans/2026-11-15-wave1-review-round1.md`. It confirmed most of this gate's
"What could go wrong" items and added four P1 and two P2 findings. It ruled two of them
architectural: **who owns a container's life** and **binding every docker call to one
destination**. Under 008's own rule those stop the feature, so they are written up, with options,
costs and a recommendation, in [architecture-decision.md](architecture-decision.md) (A1, A2), with
the storage choice round 1 asked to be made explicitly (A3), and the tasks that depend on them are
marked `[BLOCKED: owner, architecture-decision.md]`. Every other finding is answered here, in the
items below (each change marked **Round 1**), in plan.md and in tasks.md, and listed in "Round 1
findings and answers" at the end. The amendments cite `5fc74f1`, whose code HEAD has not changed.
Round 2 is requested with `docs/superpowers/plans/2026-11-15-wave1-review-brief-round2.txt` and
asks for GO or NO-GO on the parts outside `architecture-decision.md` only. No `[REVIEW]` task
starts before that GO, and none that `architecture-decision.md` blocks starts before the owner's
answer and a review of the design it picks.

**Round 2 returned NO-GO on 2026-11-16, including the three decided designs; this file is amended
for round 3.** The owner decided A1, A2 and A3 on 2026-11-16 and round 2 reviewed those designs
with the rest; it ran against `ce69d93` and is recorded unedited in
`docs/superpowers/plans/2026-11-16-wave1-review-round2.md`. It closed twenty-seven of the
thirty-six round 1 rows and raised two P1 and four P2 findings. A1 needed completing (a failed
launch whose removal fails), A2's locality claim was stronger than its evidence, A3's writer
could lose a concurrent save, the retained Plan did not keep the guest working directory, the
probe's lookup could wait past its deadline, and T019 still built on the T002 and T003 defaults.
Through the coordinating session the owner then decided A2's locality contract, T002 and T003.
A1 and A3 are completed in `architecture-decision.md` ("A1 as decided", "A3 as decided"); A2's
contract and T002 and T003 are there too; every other answer is in the items below, marked
**Round 2**, and in "Round 2 findings and answers" at the end. Round 3 is requested with
`docs/superpowers/plans/2026-11-16-wave1-review-brief-round3.txt` and asks for GO or NO-GO on the
whole of 008, the decided designs included.

**Round 3 returned NO-GO on 2026-11-16, including the decided and completed designs; this file is
amended for round 4.** Round 3 is recorded unedited in
`docs/superpowers/plans/2026-11-16-wave1-review-round3.md` (`3abc3b8`). It closed 008-13, 008-14,
008-28 to 008-31, 008-N3, 008-N4, 008-N7 and 008-N8, and kept the owner's choices: A1's session
ownership, A2's narrower contract, A3's storage, and T002 and T003. It left seven rows open and
raised three P1, three P2 and one P3: A1's guard did not own the docker client, so a dropped launch
could remove the container before the client created it; A1's restart recovery depended on
finding the container on the default socket after the restart; the Claude hold tested the wrong
native runtime id; T003's refusals did not reach extra mounts; the resolution of docker's default
took `DOCKER_HOST` before `DOCKER_CONTEXT`, against docker's documentation; the T003 preview
claimed more than a mode-bit check; one locality sentence was uncorrected; and the probe's lookup
inherited spec 009's deadline gap. A1 needed architectural completion, which
`architecture-decision.md` gives ("A1 completed after round 3", parts 6 and 7) within the owner's
choice; every other answer is in the items below, marked **Round 3**, in that file's "A2 as
decided" and "T002 and T003 as decided", and in "Round 3 findings and answers" at the end. One
answer disagrees in part with the direction it was given (008-R3-5, the selector order), and says
why with what docker did on this machine. Round 4 is requested with
`docs/superpowers/plans/2026-11-16-wave1-review-brief-round4.txt`.

**Round 4 returned NO-GO on 2026-11-16 for exactly two recovery defects; this file is amended for
round 5.** Round 4 is recorded unedited in `docs/superpowers/plans/2026-11-16-wave1-review-round4.md`
(`7be409f`). It closed every round 3 row (008-33, 008-35, 008-36, 008-N1, 008-N2, 008-N5, 008-N6
and 008-R3-1 to 008-R3-7), found no cancellation exit left without a shutdown owner, accepted the
selector answer on the recorded observation, and raised one P1 and one P2, both in A1's restart
path: the reaper signalled any process whose command line carried the container name, and a
confirmed removal after a restart retired the checkout of a launch that had succeeded. The
coordinating session, which holds the architecture decisions, decided both designs, and they are
written in `architecture-decision.md`, "A1 completed after round 4" (parts 8 and 9); the answers are
in "Round 4 findings and answers" at the end, and in item 1 and threat 6 below, marked **Round 4**.
Round 5 is requested with `docs/superpowers/plans/2026-11-16-wave1-review-brief-round5.txt`, for
008 only.

## What changes and what does not

| Protected area | Touched? | Where |
|---|---|---|
| IPC command surface | Yes: two new commands (items 1, 2), two reshaped payloads (items 3, 4) | `generate_handler!` at `crates/tervin-app/src/lib.rs:1089` |
| SQLite schema | **No.** The owner's A3 chose `config_dir()/isolation.toml`; the board stays at schema 5 and item 5 is not built (round 2 closed 008-19 to 008-21 on that). | `crates/tervin-work/src/store.rs:53`; `architecture-decision.md` A3 |
| A board store write | Yes (item 6) | `store.rs:1783-1830` |
| The ledger's seal | No. One new nested key inside the sealed `intent` string (item 7); round 1 confirmed the seal does not move | `crates/block-engine/src/run.rs:349-431` |
| Rules engine policy, approvals, audit | **Round 1: approvals, yes.** No file under `crates/rules-engine/` changes, but "no rules-engine file" is not "no approval change": the Claude adapter leaves out its native approval bridge, the `PreToolUse` hook gate, for any launch whose `isolation` is not `Worktree` (`crates/agent-runtime/src/claude/mod.rs:488-510`, the branch at `:498`). That conditional removal was built with T025 ahead of this review and is listed here as the approval-path change it is. It is not a shell-integration hook change: the hook is Claude Code's settings hook, registered per launch with `--settings`. A Claude Thread in a container is therefore observed, not gated, until a `can_use_tool` arrives over stdio (`CONTAINER_GATE_NOTE`, `:148`), and no surface may draw the tier as an approval (threat 3). **Round 2**: the owner's T002 holds Container back for Claude profiles, so no host path reaches this branch until a Claude in a container has been observed asking; it stays listed because it is built. | `claude/mod.rs:488-510`; T025 (built); item 3's `gate_note` |
| Shell-integration hooks | No | No file under `crates/shell-integration/`. |

## What exists already, and needed no review

Built and tested on 2026-11-15, with no IPC, schema, rules-engine, seal or shell-hook change.
Nothing in `tervin-app` calls any of it, and both tiers are still refused at launch by
`ISOLATION_UNMET` (`crates/tervin-app/src/work.rs:3377-3378`).

- `crates/agent-runtime/src/isolation.rs`: `probe` (`:392-422`), `unmet` (`:309-332`),
  `parse_info` (`:337-350`), `wrap` (`:187-241`), `observe` (`:439-507`), `inspect_image`
  (`:378-386`), and the types `Plan` (`:140-179`), `Mount`, `Mode`, `Network`, `Image`,
  `Daemon`, `Probe` (`:244-289`).
- `LaunchConfig.isolation` (`crates/agent-runtime/src/runtime.rs:304`, `#[serde(default)]`,
  `Worktree` by default; `Isolation` derives `Default` at `crates/tervin-core/src/work.rs:163-174`).
- The Claude adapter leaves out its hook and its version read when `isolation` is not
  `Worktree` (`crates/agent-runtime/src/claude/mod.rs:498`) and says so on the session
  (`CONTAINER_GATE_NOTE`, `:148`).
- `block_engine::workspace_dir::dockerfile` (`crates/block-engine/src/workspace_dir.rs:926`) and
  `Member::Dockerfile`, read outside `discover`, under the guard
  `no_route_here_writes_or_runs_anything` (`workspace_dir.rs:1903`).

Observed against docker 29.8.2 under OrbStack (commands and output in [research.md](research.md),
"Observed on 2026-11-15"): a container under `wrap`'s flags wrote inside its mount, was refused
outside it, held `CapEff` of zero and forwarded a variable passed by name; a deny answered to an
ACP peer inside a container stopped its command and an allow let it run. Not observed: anything
under `runsc`, any real agent in an image, Codex app-server or Claude Code in a container, a
Linux host.

## The owner decisions still open

T001 was decided by the owner on 2026-11-15: open egress, labelled "network: bridge, egress open".
T006 was answered on 2026-11-14: this machine runs the docker-backed tests. **Round 2: T002 and
T003 were decided by the owner on 2026-11-16**, after round 2 found T019 still composing its Plan
from their unsafe defaults (008-35). The design that follows each is in `architecture-decision.md`,
"T002 and T003 as decided":

| Task | Decided | What the design does |
|---|---|---|
| T002 | Container is held back for Claude profiles until a real Claude in a container has been observed asking for permission through Tervin; other agents may use containers. | A profile whose runtime is `claude-code` (**round 3**; round 2 wrote `claude`, which no adapter is called) or `claude-code-acp`, whatever its binary, or whose agent is named `claude` or `claude-code-acp`, has both container segments unmet with the hold's sentence, at preview and at submit; no Plan is composed for it. T025's branch is unreachable meanwhile. |
| T003 | Only a dedicated config directory the profile names may be mounted; the person's home, `~/.claude` and any shared account directory are refused. | The variable list is closed (`CLAUDE_CONFIG_DIR`, the Claude adapter's), so while T002 holds Claude back T019 mounts no config directory. The refusal rule, how "shared" is decided (owner uid, group or other permission bits, another profile naming it) and what cannot be (ACLs, other programs, synced folders) are written for the change that lifts T002. |

**The three below have not been decided by the owner.** Each row is the default the plan and the
built code rest on; an answer that differs reopens the named tasks.

| Task | Question | Default built on | Reopens |
|---|---|---|---|
| T004 | Git inside the container: the common git dir read-write, read-only, or a standalone clone? | None mounted. The preview row reads "git: not available inside the container; the repository's git directory is not mounted". | T019's `Plan` |
| T005 | Where a tier's level lives: a row in `Capabilities`, or on the probe? | On the probe: `Probe.container` and `Probe.gvisor` (`isolation.rs:257-258`), held by `a_tier_that_is_not_supported_says_why` (`isolation.rs:826`). Not in `Capabilities` (`crates/tervin-core/src/capability.rs:99-141`). | T014 |
| T007 | gVisor on macOS: ship the segment permanently unmet if Docker Desktop cannot register `runsc`? | Unmet, reading `RUNSC_NOT_REPORTED` (`isolation.rs:31`). `docker info` here lists `runc` only. | T030 |

**Round 1 recorded two warnings, and round 2 found T019 still building on both; the owner's
decisions above replace both defaults.** T002's default was unsafe to build on while the
permission bridge and Stop behaviour were unverified: a containerised Claude takes the no-hook
branch (`claude/mod.rs:498`) and no `can_use_tool` from one has been observed (T027 is unbuilt);
the hold removes the launch rather than the warning. T003's default was unsafe as a confinement
claim, because `CLAUDE_CONFIG_DIR=/` or a directory shared across accounts was still "a directory
the profile's own env names"; the decided rule refuses `/` as an ancestor of home and decides
"shared" from what can be read. T004's default is restrictive and honestly describable; T005's
and T007's do not themselves require unsafe behaviour.

Three further owner questions arose from round 1 and are decided in `architecture-decision.md`: A1
(who owns a container's life), A2 (which docker every call talks to) and A3 (where the defaults
are stored), each completed or clarified there after round 2.

## The eight items

### 1. `isolation_probe`, a new IPC command (T036)

**Current**: no such command. `generate_handler!` (`lib.rs:1089`) holds `work::launch_preview`
(`:1186`) and `work::task_launch` (`:1187`) and nothing about isolation. Settings draws an
absence for the row (`ui/src/surfaces/settings/useSettings.ts:119-122`).

**Proposed**, in `crates/tervin-app/src/work.rs` (so `ipc.registered.test.ts`'s `work::`
pattern sees it), registered beside `work::launch_preview`:

```rust
#[derive(Debug, Serialize)]
pub struct IsolationStatus {
    pub probe: agent_runtime::isolation::Probe,
    /// Every observation kept, each with what it was about and when it was taken.
    pub observed: Vec<IsolationObservation>,
    pub defaults: Option<ProjectIsolation>,   // item 5's row, None before the first save
    /// Round 2: containers whose removal was not observed (A1 as decided, part 3).
    pub unconfirmed: Vec<UnconfirmedContainer>,
}

/// Round 1: what a call may do, as a closed choice. Nothing else selects a container.
#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ProbeAction {
    /// `docker info` and `image inspect` only. Starts no container. What Settings sends on mount.
    Read,
    /// The above, then the version read and `observe` for one profile's agent, each in a
    /// container under the launch's own flags. Sent only by a press.
    CheckImage { profile_id: String },
}

#[tauri::command]
pub async fn isolation_probe(
    state: State<'_, Arc<AppState>>,
    action: ProbeAction,
) -> Result<IsolationStatus>
```

**Round 1: the root.** The project is `project_key(&state.project_root())` (`work.rs:1872-1877`),
as `launch_preview` reads it (`work.rs:4052`) and `Launches::take` compares it (`:3511`), in this
command, in `isolation_defaults_save` and in the store. Neither command takes a root from the
window, so `{root: "/another/project"}` has nowhere to go, and `/tmp/project` and its canonical
spelling cannot become two rows.

**Round 1: the agent the image is checked for.** `CheckImage` names a profile by id, which must be
one of `state.profiles` (else `no_profile`, nothing run); the agent is that profile's binary name
as it will be named inside the image (the file name of `profile.binary`, which is what a launch's
`Plan.agent` is). Every observation is keyed by **destination, tier, image id and agent**
(**round 2**: the destination is A2's pinned socket and the daemon's `ID` from `docker info`,
`architecture-decision.md` "A2 as decided"), so a check made for
the default `claude` profile says nothing about a launch of a `codex` profile from the same
image: that launch's preview reads "not yet checked for codex in this image".

**What it runs.** `Read`: `docker info --format json` and `docker image inspect --format {{.Id}}
<tag>`, which start no container. `CheckImage`: those two, then **round 1** the version read
**under the launch's own flags** (`wrap`'s user, `--cap-drop ALL`, `no-new-privileges`,
`--read-only`, the two tmpfs, `--pids-limit`, `--pull never`, and `--entrypoint <agent>`), with
`--network none` and no mount, replacing `version_args`' docker defaults (`isolation.rs:352-368`);
then `observe`. An image whose agent's `--version` writes to its root filesystem now fails the
check as it would fail the launch, instead of passing a check the launch does not resemble.
**Settings sends `Read` when it opens and `CheckImage` only from a button**, so opening Settings
starts no container. The earlier `observe: bool` did not mean "starts no container": the version
read ran either way.

**Round 1: the entrypoint contract.** Every container Tervin starts sets `--entrypoint`: the
version read and the launch set `--entrypoint <agent>` and pass the agent's arguments after the
image id; `observe` sets `--entrypoint sh` and passes `-c <script>`. An image's own `ENTRYPOINT`
and `CMD` never run. Round 1's input, an image with `ENTRYPOINT ["sh","-c","echo fake-version;
sleep 120"]`, controlled both the reported version and what a launch ran; with the contract it
does neither. Built by T045, in `wrap` (`isolation.rs:187-241`) and both short containers.

**Round 1: the deadline, end to end.** The earlier "worst case 75 s" was wrong:
`run_briefly_for_status` waits a second full `limit` for the pipe after the child exits
(`binaries.rs:567-570`), the docker lookup can start a login shell (`LOGIN_PATH_TIMEOUT`, 10 s,
`binaries.rs:57`), and `observe`'s cleanup is an unbounded `Command::output`
(`isolation.rs:468`). The design now has **one deadline per call**, `PROBE_DEADLINE`, from which
every step takes `min(its own limit, what is left)`: the lookup is `binaries::locate_cached` (spec
009's T023), which starts no shell (an unread login PATH gives "could not check whether docker is
installed" and the person presses Check again after any launch has read it). **Round 2: the lookup
does not wait past the deadline either.** Round 2's input: discovery's login shell exits near ten
seconds after backgrounding a process that keeps stdout open, so the unchanged PATH runner waits a
second drain interval holding `LOGIN_PATH`, and a `Read` blocked on that lock outlives its own ten
seconds. `locate_cached` now takes the probe's deadline (`locate_cached("docker", deadline)`, spec
009's item 1): it polls the lock with `try_lock` until the deadline and never blocks on it, keeps
the guard across the check and the lookup once taken, and past the deadline answers `Unproven`
with "could not check while PATH discovery is in flight", which the probe reports for both tiers.
**Round 3: the deadline covers the lookup's filesystem calls too.** Round 3's input: a cached
answer, and an inherited PATH beginning on a mount that withholds metadata replies; once the
guard was held, `locate_with`'s `metadata` calls had no deadline. Spec 009's round 3 answer (item
1 there) runs the whole lookup on a worker the caller waits for only until the deadline, answers
"could not check in time", a reason that claims no cause, and discards a late answer; the probe
reports that reason under "could not check whether docker is installed" for both tiers, never "not
installed". One fix serves both features. Every docker call
runs through `binaries::run_briefly_bounded` (spec 009's T009), whose pipe drain shares the
deadline and whose output is capped; and a removal is given a reserved `REMOVE_LIMIT` out of the
deadline so it is never starved. `PROBE_DEADLINE` is 10 s for `Read` and 75 s for `CheckImage`,
each with its reason, and those are now the actual bounds. Built by T049.

**Round 1: the two short containers are named, labelled and removed** by the function that
started them, inside its deadline, as `architecture-decision.md` describes under "Common to every
option". **Round 2**: the removal goes to the probe's pinned socket and checks the daemon's `ID`
(A2 as decided); the startup sweep and the reaper of unconfirmed containers are A1's, and
`IsolationStatus.unconfirmed` lists the reaper's entries, each with its container name, thread,
Task, worktree, the reason removal was not observed and when, so Settings names every one. The
`destination` an observation carries reads "local socket; where its daemon runs is not checked",
never "this machine". **Round 3**: the entries are every container record in
`config_dir()/containers/` (`architecture-decision.md`, A1 part 7), so one written before a crash,
or by another build sharing the directory, is listed too; each `UnconfirmedContainer` also carries
the record's path, whether its owner process is alive (another build cleaning it up) or gone
(this build's reaper retrying it), and for an unreadable record the reason it could not be read.
**Round 4**: each also carries the record's outcome (`launched`, `failed` or none) and its state:
cleanup pending, with what is not yet established (the client not attributed, the client not
stopped, or the container not confirmed absent), or cleaned and waiting on the person, which is
the mark an uncertain record leaves (`architecture-decision.md`, A1 parts 8 and 9). These are
fields inside `IsolationStatus`, a payload this gate already lists.

**What it never does**: pull an image (`--pull never` on both `run`s; `image inspect` reads the
local store), build one, or return `Supported` from the probe alone (`level`, `isolation.rs:291-305`).

**What a caller sees**: Settings and the preview's segments read one answer. `IsolationStatus`
crosses as JSON; `Probe` already derives `Serialize` (`isolation.rs:244`).

**Round 1: an observation is dated and attributed.** `IsolationObservation` is `{ destination,
tier, image_id, agent, level, observed_at, check }`: `observed_at` is the time `observe` returned
(not the time anything was shown), `check` names what was run (`version read`, `observe`), and
`destination` is what A2 decides, with the daemon's `ID` until then. The preview and Settings
read an observation only when its destination, tier, image id and agent equal the current
probe's and the launch's; otherwise the level is `Partial` with "observed earlier on another
docker daemon" or "not yet checked for <agent> in this image". It is evidence about the moment it
names, never a current guarantee, and the words say "observed at HH:MM", not "supported".

**What could go wrong**:

- *Agent name*: answered above (round 1 confirmed: a check for the default profile's agent
  cannot stand for a launch of another).
- *An unhardened container on a probe*: answered above (round 1 confirmed, with an image whose
  `--version` writes `/probe`).
- *A leaked container*: round 1 confirmed (an entrypoint running `sleep 120` outlives a killed
  client). The two short containers are answered above; a launch's is A1.
- *`--entrypoint` is not set*: answered by the entrypoint contract above.
- *Stale answers*: answered by dating and attributing each observation above. A change of
  daemon is detected when the daemon's `ID` differs; a change of the daemon's own configuration
  under the same `ID` is not, and the words do not claim it is.
- *Secrets* (**Round 1**, reworded): no profile environment value crosses, because `probe` takes
  none. But "none crosses" was too absolute: `agent_in_image` is text the image printed, and an
  image printing `credential=SENTINEL` sends that text into `Probe`, the preview and the Ledger
  detail. It is bounded (the first line, at most 200 bytes, control characters removed) and is
  described as "what the image printed", never as incapable of holding a secret.

**Tests**: in the tree, `a_docker_that_could_not_be_checked_is_never_reported_as_not_installed`,
`a_found_docker_whose_daemon_does_not_answer_says_to_start_it`,
`an_image_absent_locally_names_the_build_line_and_never_pulls`,
`gvisor_is_unmet_until_docker_lists_runsc`, `a_tier_that_is_not_supported_says_why`
(`isolation.rs:702-826`); `observing_a_tier_reports_supported_only_when_every_check_held`
(`crates/agent-runtime/tests/isolation_container.rs:90`). With T036: the binding tests
`ipc.registered.test.ts` and `exports.reachable.test.ts`, and T035's Settings dom tests. `probe`'s
version read has no automated test today (research.md, "The version read"); **round 1** adds,
against real docker and returning early without it or without `alpine:3.20.3` present locally
(T045, T046, T049): `an_image_entrypoint_never_runs_in_a_version_read_an_observation_or_a_launch`
(an image built in the test from the local `alpine:3.20.3`, never pulled, with `ENTRYPOINT
["sh","-c","echo fake-version; sleep 120"]`: the reported version is the agent's, and no container
named for the test is left running), `the_version_read_runs_under_the_launchs_hardening` (an agent
whose `--version` writes `/probe` fails the check), `a_version_read_or_observation_past_its_deadline_leaves_no_container`,
`settings_reading_the_probe_starts_no_container` (`ProbeAction::Read`: `docker ps -a --filter
label=org.tervin.purpose` is unchanged), `a_check_for_one_agent_does_not_stand_for_another`, and
`an_observation_carries_when_it_was_taken_and_on_which_daemon`; **round 2**
`while_path_discovery_is_in_flight_both_tiers_say_so_inside_the_deadline`, which **round 3**
renames `a_docker_lookup_that_cannot_answer_in_time_is_could_not_check_for_both_tiers` (`unmet`
for a probe whose docker lookup answered `Unproven` with "could not check in time": both tiers say
docker could not be checked, with that reason, never "not installed"; the lookup's own deadline is
held by spec 009's `a_cached_lookup_returns_by_its_deadline_while_the_login_shell_is_being_read`
and `a_cached_lookup_returns_by_its_deadline_while_the_filesystem_does_not_answer`).

### 2. `isolation_defaults_save`, a new IPC command (T036, with item 5)

**Current**: no such command, no table (item 5).

**Proposed**:

```rust
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IsolationDefaultsDraft {
    pub default_tier: Isolation,
    pub image: Option<String>,
    pub image_source: Option<ImageSource>,       // Settings | Dockerfile
    pub extra_mounts: Vec<agent_runtime::isolation::Mount>,
    /// The `.tervin/Dockerfile` digest the window showed when the user consented.
    pub consented_digest: Option<String>,
}

#[tauri::command]
pub async fn isolation_defaults_save(
    state: State<'_, Arc<AppState>>,
    draft: IsolationDefaultsDraft,
) -> Result<ProjectIsolation>
```

Where the row is written is the owner's A3 (`architecture-decision.md`): the board's
`project_isolation` table (item 5) or `config_dir()/isolation.toml`. The command's shape and the
rules below are the same either way. **Round 2: A3 chose the file**, and round 2 corrected its
writer (`architecture-decision.md`, "A3 as decided"): the command holds a process-wide lock across
reading the file, changing this project's table and writing it whole, so two saves in one process
cannot lose each other's project; `paths::write_private` takes a temporary name with a fresh UUID
in it and never removes a file it finds there, so one writer can no longer delete and rename over
another's half-written file (round 2's input); and reading has three answers, absent, read and
unusable with its reason, with unusable never read as absent (item 3).

**Round 1: the strengthen-only rule moves out of the store and into launch preparation.** The
earlier draft enforced "a save that lowers the stored tier is refused unless it is the user's own
Settings action" at the store. Round 1 confirmed it was vacuous: the only caller is Settings, which
it exempts, and repository files never reach the store. The store now has no tier rule at all:
Settings saves what the person chose, lower or higher. The precedence rule lives in
`preview_launch` (T037), where `.tervin/` content is actually read, and is:

1. The tier the person chose in the launch modal (`draft.isolation`), when there is one, is the
   tier. It is the person's own act.
2. Otherwise the tier is the highest of the Task's own tier (`task.isolation`), the project's
   saved default, and a tier proposed by a `.tervin/` file whose digest equals the consented one.
   A `.tervin/` file can therefore only raise the tier, never lower it.
3. Whatever was lowered from or raised to, and by what, is a line in the preview.

**Round 1: consent is re-read and compared at save.** `consented_digest` is the digest the window
showed. The command re-reads `.tervin/Dockerfile` with `block_engine::workspace_dir::dockerfile`
(`workspace_dir.rs:926`) and computes its digest. If they differ, the save is refused with
"`.tervin/Dockerfile` changed after you read it; read it again" and nothing is stored: neither the
window's digest (consent to bytes nobody verified) nor the host's (consent to bytes the person may
not have seen). Round 1's input: display file A and digest A, replace the file with B, submit
digest A. At launch, the same re-read and comparison decides whether the file's proposal is used
at all; a file that changed since consent is not used and the preview says so.

**Round 1: consent binds the file, and the image is bound separately and honestly.** Tervin never
builds an image, so it cannot establish that an image was built from the consented bytes. Two
things are recorded instead, and the words claim no more than they establish:

- **The image is pinned by id when the person chooses it.** The saved row holds `image_id`, the
  id `docker image inspect` printed at save, beside the tag. A launch runs that id (as `wrap`
  already does, `isolation.rs:235`). A tag that has since moved to another id is shown as "the tag
  `tervin/<project>` now names a different image than the one you chose; choose again", and the
  launch is refused until the person does.
- **The build line labels the image with the file's digest.** The "Build image" line Settings
  fills in a pane (T040) is `docker build --label org.tervin.dockerfile-sha256=<digest> -t
  tervin/<project-slug> .tervin`, and the image row reads the label back from `image inspect`. The
  row says "labelled as built from `.tervin/Dockerfile` <short digest>" when the label equals the
  consented digest, and "no build label" or "labelled with another digest" otherwise. A label is
  the image's own statement, which anyone building an image can write; the row says "labelled",
  never "built from".

Round 1's input, consent to Dockerfile A, build image A, then retag an unrelated image B as
`tervin/project`: the pinned id refuses B until it is chosen, and B's row says "no build label".

**Round 1: mounts are passed with `--mount` and refused when they cannot be passed exactly.**
`wrap` writes `-v host:guest[:ro]` (`isolation.rs:203-213`), and a `:` in either path changes
what docker reads (round 1's input: `/Users/owner/a:b`). It moves to `--mount
type=bind,source=<host>,target=<guest>[,readonly]`. Docker reads `--mount`'s value as
comma-separated fields, so a `,` in a path would split it (round 1's input: `/Users/owner/a,b`); a
path holding `,`, `"` or any control character, on either side, is refused with
"Tervin cannot pass this path to docker exactly: <which character>", for the worktree as for an
extra mount. A `:` is then an ordinary character. Quoting the field as CSV was the other choice;
refusal is chosen because it needs no claim about docker's CSV reader that a test would have to
pin, and a worktree path under the user's data directory holds none of those characters unless
the home directory's name does, in which case the container tiers say so instead of guessing.
Built by T047.

**Round 1: a mount that reaches past a worktree is named, not banned.** Round 1 agreed that an
owner's explicit choice to mount the docker socket or `~/.ssh` is not to be refused, and that the
preview and the capability words must account for it. A mount is marked as widening reach when
its host path is a Unix socket (`file_type().is_socket()`), is the home directory or one of its
ancestors, or is `~/.ssh` or under it. The preview names each such mount on its own line, for
example "mounts the docker socket: the container can start other containers with any mount, which
this isolation does not limit", and the level's sentence says the observation did not cover it.
Built by T047. **Round 3 changes one case**: a mount of the home directory or an ancestor is now
refused, not named, because it contains `~/.claude`, which T003 refuses wherever it would be
mounted (`architecture-decision.md`, "T002 and T003 as decided", "Every mount"). A Unix socket and
`~/.ssh` stay named and allowed.

**What a caller sees**: the saved row, read back, with its `image_id` and the label it read.

**What could go wrong**:

- *The rule may be vacuous where it is enforced*: confirmed in round 1 and answered above.
- *Consent to what the user saw*: confirmed in round 1 and answered above.
- *Consent binds the file, not the image*: confirmed in round 1 and answered above, without a
  claim Tervin cannot back.
- *Mounts*: confirmed in round 1 and answered above.
- *Secrets* (**Round 1**, reworded): no environment value is stored. Host paths are sensitive
  metadata nonetheless, and a mount path can itself hold a secret a person typed into it; they are
  stored and shown as paths, and nothing describes them as free of one.

**Tests** (T033, with T034 or the file of A3): `a_saved_default_tier_is_the_one_the_next_preview_preselects`,
`a_file_in_the_repository_cannot_lower_the_tier_the_user_set_and_the_preview_says_why`,
`an_image_named_by_an_unconsented_file_is_not_used`,
`consent_is_to_the_files_bytes_and_a_changed_file_needs_it_again`, in
`crates/tervin-app/tests/isolation_defaults.rs`; **round 1** adds
`a_save_whose_file_changed_after_it_was_shown_is_refused_and_stores_nothing`,
`settings_may_lower_the_tier_and_a_repository_file_may_not` (the store takes Settings' lower
tier; a `.tervin/` proposal below the saved default changes nothing),
`a_tag_that_moved_since_the_image_was_chosen_refuses_the_launch` (real docker: two images built
in the test from the local `alpine:3.20.3`, the tag moved between them),
`the_image_row_says_labelled_only_when_the_label_equals_the_consented_digest`,
`a_mount_path_docker_cannot_be_given_exactly_is_refused_before_anything_runs` (`,`, `"`, a
newline), `a_path_with_a_colon_is_mounted_where_the_plan_says` (real docker, a directory named
`a:b`), `a_mount_that_widens_reach_is_named_in_the_preview` (a Unix socket, the home directory,
`~/.ssh`; **round 3**: the home directory leaves this test for item 3's
`no_mount_reaches_a_claude_config_location_by_any_spelling`, which refuses it), and `the_project_is_the_canonical_root_whatever_spelling_reached_it`; **round 2**
`two_saves_in_one_process_keep_both_projects_and_never_leave_a_partial_file` (two threads saving
different projects many times: the file is whole TOML after every save and holds both projects'
last values), `a_missing_defaults_file_is_no_defaults_and_an_unreadable_one_is_not`
(no file and a file without this project's table preview the Task's own tier; malformed TOML, a
mode-000 file and `default_tier = "sandbox"` each give the preview `launch_unmet` with the file's
path and reason when no tier was chosen in the modal), and
`a_tier_chosen_in_the_modal_launches_when_the_defaults_cannot_be_read_and_the_preview_says_so`.

### 3. `launch_preview` returns `isolation_detail`; the segments read the probe (T019)

**Current**, `crates/tervin-app/src/work.rs`:

- `ISOLATION_UNMET` (`:3377-3378`) and `ISOLATION_SEGMENT_UNMET = "Phase 4"` (`:3385`).
- `IsolationOption { value, label, unmet }` (`:3431-3436`); `LaunchPreview.isolation` (`:3448`),
  `mounts: Vec<String>` (`:3455`), `isolation_options` (`:3457`).
- The tier is `draft.isolation.unwrap_or(task.isolation)` (`:3661`); the preview refuses any
  non-worktree tier (`:3694-3695`); `mounts` is composed as prose (`:3778-3788`); every
  non-worktree segment's `unmet` is the literal "Phase 4" (`:3789`).
- `attempt_launch` refuses a non-worktree view (`:3847-3849`), builds `LaunchConfig`
  (`:3958-3985`) and calls `start(config.with_port(Some(port)))` (`:3986`).
- The UI carries a second literal copy of the refusal sentence
  (`ui/src/components/LaunchModal.tsx:209`). Mirror of the preview at `api.ts:5334-5357`.

**Proposed**:

```diff
 pub struct LaunchPreview {
     ...
     pub mounts: Vec<String>,
+    /// `None` for the worktree tier. Derived from the retained `Plan`, as the argv is.
+    pub isolation_detail: Option<IsolationDetail>,
     ...
 }

+#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
+pub struct IsolationDetail {
+    pub image: String,              // the tag the user named
+    pub digest: String,             // the image id the container starts from
+    pub destination: String,        // Round 2: the pinned socket and the daemon's ID; never a place
+    pub network: String,            // Network::sentence(), "network: bridge, egress open"
+    pub agent: String,              // Round 1: the executable the entrypoint names
+    pub agent_in_image: Option<String>,  // what the image printed, bounded; never a claim
+    pub git: String,                // T004's sentence
+    pub gate_note: Option<String>,  // CONTAINER_GATE_NOTE for a Claude profile
+    pub widened: Vec<String>,       // Round 1: one sentence per mount that reaches past a worktree
+    pub level: CapabilityLevel,     // observed or configured, never "approved"
+    pub evidence: Option<Evidence>, // Round 1: what `level` rests on, and when
+}
+
+#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
+pub struct Evidence {
+    pub check: String,              // "observe": the check that produced the level
+    pub observed_at: String,        // RFC 3339, when that check returned; not the preview's time
+    pub destination: String,        // the docker it ran against
+}
```

`ISOLATION_UNMET` and `ISOLATION_SEGMENT_UNMET` are deleted. `IsolationOption.unmet` becomes
`isolation::unmet(&probe, tier)`; the two refusals use the probe's sentence. `prepare_launch` takes
a `&Probe` read from `AppState`, never a fresh one, so a preview starts no container.

**Round 1: the complete Plan is composed at preview and retained.** The earlier draft had
`attempt_launch` compose the `Plan` and derive `view.mounts` from it, after the person had already
seen the preview. Round 1's input: preview image A and mount X, save defaults selecting image B and
mount Y, submit the unchanged draft; composing at attempt time runs B and Y under A and X's ticket.
Now:

- `preview_launch` composes one `agent_runtime::isolation::Plan` for a container tier and stores
  it in `PreparedLaunch` (`work.rs:3462-3483`) as `plan: Option<Plan>`, before the preview is
  returned. `PreparedLaunch` is never serialised (its doc comment, `:3462-3463`), so the Plan,
  which sits beside the profile's environment there, crosses no IPC except as the derived detail.
- **Everything is derived from that one value**: `view.mounts` and `view.isolation_detail` at
  preview; the argv (`isolation::wrap(config, &plan)`, after `with_port` and before `start`); the
  tier passed to `finish_task_launch` (item 6); the tier on `ThreadPlacement::Isolated` (item 4);
  and the `isolation_detail` key in the Ledger row (item 7). `attempt_launch` composes nothing.
- **The worktree does not exist at preview**: it is created by `attempt_launch`. The Plan's
  `uid:gid` therefore comes from the repository root's owner (`std::fs::metadata(repo)`), where
  `Plan::for_worktree` (`isolation.rs:158-178`) reads the worktree's. After `attempt_launch`
  creates the worktree, it checks the worktree's owner equals the Plan's `uid:gid` and refuses
  otherwise; it never re-reads them into the Plan.
- **A submit-time check may refuse the Plan, never replace it.** Before any claim, worktree, fetch
  or Ledger row, `attempt_launch` checks that the Plan can still run: the tier is still offered
  by the current probe (`isolation::unmet` is `None`; this is T029's gVisor check, for both
  tiers), the pinned image id is still present (`docker image inspect <id>`), and the destination
  is the one the Plan names (A2's check). A failure is `stale_preview` with the sentence, and the
  window previews again. Saved defaults, a moved tag or a new probe never change a retained Plan.
- **Round 2: the Plan keeps the guest working directory, and every host path in it is canonical
  before the preview.** Round 2's input: `paths::worktrees_dir()` is a symbolic link to
  `/Volumes/worktrees`. The preview's mount used the link's spelling, while `attempt_launch`
  canonicalises the checkout and the project directory (`work.rs:3930-3952`) and `wrap` writes `-w`
  from `config.cwd` (`isolation.rs:230`), so docker was told to start in
  `/Volumes/worktrees/<id>`, a path that was not mounted, and the container could fail before its
  agent started; the `uid:gid` check does not see it. Now:
  - `preview_launch` composes the worktree mount from `view.worktree`, the checkout path the
    preview already shows (under `paths::worktrees_dir()`, `work.rs:4073`), with its longest
    existing ancestor canonicalised and the rest appended, because the checkout and possibly its
    parent do not exist until `attempt_launch` creates them (`work.rs:3910-3915`); host and guest
    are that one path. An ancestor that cannot be resolved makes both container segments unmet
    with "the worktree directory <path> could not be resolved: <error>".
  - Each extra mount's host path is canonicalised at preview, and one that does not resolve is
    refused ("the mount source <path> does not exist"); the Plan holds the canonical source and the
    guest path the person wrote. `widens_reach` (item 2) is applied to both the written and the
    canonical source, so a link cannot carry `~/.ssh` past it.
  - `Plan` gains `workdir: PathBuf`, the guest working directory: the worktree mount's guest path
    joined with `prepared.project_subdir`, the same relative path `attempt_launch` joins inside
    the checkout (`work.rs:3918-3922`). The preview shows it; `wrap` writes `-w` from
    `plan.workdir` and never from `config.cwd`.
  - After `attempt_launch` creates the worktree and canonicalises it, it requires the canonical
    checkout to equal the Plan's worktree mount source and the canonical project directory to
    equal `plan.workdir`, and it re-canonicalises each extra mount's source and requires the
    Plan's. Any difference is `stale_preview` with "the worktree resolves to <path>, not the <path>
    the preview mounted; preview again" (or the mount's equivalent); the worktree it just created
    is retired as on any failed launch, and no guest location is derived anew. A project
    directory reached through a link inside the checkout resolves elsewhere and is refused the
    same way; that is a container launch this design does not offer, said, rather than one it
    guesses at. With the mount
    host-equals-guest, `config.cwd == plan.workdir` then holds, so the working directory an
    adapter sends over its protocol (ACP's `session/new`, the app-server's `thread/start`) names
    a mounted path too.
- **Round 2: T002 and T003, as decided.** For a Claude profile (`architecture-decision.md`, "T002
  and T003 as decided") both container segments are unmet with the hold's sentence, the submit-time
  check repeats it, and no Plan is composed. No Plan mounts a config directory while that hold
  stands, because the only variable on T003's closed list is Claude's; the earlier "the
  profile-named config directory per T003's default" is gone from T019. **Round 3**: a Claude
  profile is one whose runtime is `claude-code` (the native adapter's `RUNTIME_ID`,
  `claude/mod.rs:60`; round 2 wrote `claude`, which no adapter is called) or `claude-code-acp`,
  whatever its binary is named, or whose binary's file name is `claude` or `claude-code-acp`;
  the test is `agent_runtime::isolation::container_hold`, which reads the adapters' own constants.
  And "no Plan mounts a config directory" now holds for extra mounts too: every mount's source,
  canonical and as written, is refused when it equals, lies under or contains `~/.claude`,
  `~/.claude.json`, or a directory any profile names by `CLAUDE_CONFIG_DIR`, so an extra mount of
  `/Users/owner/.claude`, a link to it, or the home directory that contains it is refused with the
  mount named (`architecture-decision.md`, "Every mount").
- **Round 2: the destination, as decided.** `IsolationDetail.destination` and `Evidence.destination`
  are the pinned socket and the daemon's `ID`, drawn with "local socket; where its daemon runs is
  not checked". Nothing in the preview, Settings or the Ledger says a container or a forwarded key
  is on this Mac (`architecture-decision.md`, "A2 as decided"). **Round 3**: the socket is the
  endpoint docker itself reports (`docker context inspect` with no name, under Tervin's
  environment), and with `DOCKER_HOST` and `DOCKER_CONTEXT` both set both tiers are unmet with the
  sentence naming both, because docker 29.8.2 on this machine gave `DOCKER_HOST` precedence while
  its documentation gives `DOCKER_CONTEXT` precedence (observed; "A2 as decided" has the commands).

**Round 1: the profile's environment is checked before it becomes a docker client's.** For a
container tier, `preview_launch` refuses (with `launch_unmet`) a profile whose `env` holds:

- **a name that is not an environment variable name**, `^[A-Za-z_][A-Za-z0-9_]*$`. Round 1's
  input `"A=SENTINEL"` with value `x` puts `-e A=SENTINEL` into `wrap`'s argv. The earlier draft
  also said a key beginning with `-` "would be read by docker as a flag"; round 1 refuted that:
  docker's flag parser (pflag) takes the argument after `-e` as its value even when it begins with
  `-`, so `-e --privileged` sets a variable named `--privileged`. The name is validated anyway,
  and the gate no longer states that exploit. What the adapters' `apply_env`
  (`runtime.rs:312-319`) does with a key holding `=` when it sets the client's own environment
  was not tested, and the refusal makes it unreachable.
- **any docker client variable**: `DOCKER_HOST`, `DOCKER_CONTEXT`, `DOCKER_CONFIG`,
  `DOCKER_TLS_VERIFY`, `DOCKER_CERT_PATH`, or any other name beginning `DOCKER_`, with "Profile
  <name> sets <variable>, which would choose the docker daemon for this launch; a container launch
  does not take that from a profile". None is ever forwarded with `-e`. This separates the agent's
  environment from the client's controls, inside the existing architecture. Which daemon the
  client talks to is A2 (`architecture-decision.md`).

Built by T048. **Round 2**: round 2 found this split sound (T048 rejects profile controls within
the adapter and configuration boundary; A2 owns the destination) and ruled that T048 must land
before the change that enables T019, not with or after it; tasks.md now says so. Under A2 as
decided, this refusal is also what "refuses any other socket a profile names" means.

**What a caller sees**: the segments say what the probe saw. For a container tier the preview
names each mount with its mode, the image and its id, the docker socket and daemon it runs on
(round 2: "local socket; where its daemon runs is not checked"), the network, the
agent the entrypoint names and what the image printed for its version, git, the gate note, each
mount that widens reach, and the level with what it rests on: "observed at 10:02 against
<destination>" or "configured, not yet observed". The preview's own time is never shown as the
observation's. A worktree preview is unchanged and keeps "Direct host access; no container mounts
or container sandbox."

**What could go wrong**:

- *Honesty*: what is on screen before launch must be what runs (FR-003, SC-002). **Round 1**:
  answered by the retained Plan above; round 2 is asked for any field of the argv, the Task, the
  placement or the Ledger row that is not derived from it.
- *Stale preview*: the tier is in `LaunchDraft`, so a tier changed after the preview is
  `stale_preview` (`Launches::take`, `work.rs:3511-3513`); round 1 agreed. A changed probe, saved
  defaults, image or configuration with an unchanged draft was not covered by that comparison;
  **round 1**: the retained Plan and the submit-time check above cover it. An image whose tag moved
  does not change what runs, because `wrap` starts the container from the image id
  (`isolation.rs:235`), which round 1 confirmed.
- *Secrets*: `wrap` passes `-e NAME` for each non-empty `env` key plus the git identity, `PORT`
  and `TERVIN_PORT` (`isolation.rs:215-229`). **Round 1**: a key is validated as above; a value
  never enters argv.
- *Observation time*: **round 1** confirmed that `CapabilityLevel::Supported` carries no time and
  the earlier `IsolationDetail` had none; `Evidence.observed_at` is the time the check returned.
- *Ordering with spec 007*: 007 T009 adds `effort` to the same draft and preview. Whichever lands
  second is rebased and its ticket claim re-read. Round 1: either order preserves draft equality
  if rebased correctly; neither protects recomposed state, which the retained Plan here and 007's
  submit-time check there answer. **Round 2**: rebasing signatures does not keep both checks, so
  `attempt_launch` runs 007's catalogue check first and this Plan check second, both before any
  claim, and whichever of 007's T009 and this T019 lands second writes
  `the_catalogue_check_and_the_plan_check_both_refuse_at_submit_and_neither_replaces_the_other`
  (007's gate, "Two things the plan did not say": a withdrawn effort, a tier the injected current
  probe no longer offers, and both; each `stale_preview` with its own sentence, nothing started).

**Tests**: in the tree, `the_wrapped_program_is_docker_and_the_agent_is_its_last_argument_before_the_profiles_own`,
`no_environment_value_ever_appears_in_the_arguments` (`isolation.rs:564`),
`nothing_is_mounted_that_the_plan_did_not_list` (`isolation.rs:651`),
`a_container_cannot_write_outside_its_mount_and_holds_no_capabilities`
(`isolation_container.rs:24`). With T019 (T018):
`a_stale_task_cannot_start_and_an_unmet_tier_says_what_the_probe_observed` (rewriting
`a_stale_task_cannot_start_and_phase_four_absences_do_not_claim_machine_observations`,
`crates/tervin-app/tests/task_launch.rs:453`),
`a_container_launch_is_refused_with_the_probes_sentence_when_the_probe_says_no`,
`the_preview_lists_every_mount_with_its_mode_the_image_digest_the_network_and_the_agent_in_the_image`,
`the_ledger_row_records_the_same_detail_the_preview_showed`,
`no_environment_value_reaches_the_preview_or_the_ledger_row`,
`a_worktree_launch_has_no_isolation_detail_and_keeps_its_direct_host_access_sentence`; **round 1**:
`defaults_saved_after_the_preview_do_not_change_what_the_launch_runs` (preview A and X, save B and
Y, submit: the argv holds A's id and X, or the launch is refused; never B or Y),
`the_task_the_placement_and_the_ledger_row_carry_the_retained_plans_tier`,
`a_plan_that_can_no_longer_run_is_refused_at_submit_and_never_replaced` (the image id removed
between preview and submit), `a_worktree_owned_by_another_user_than_the_plan_names_is_refused`,
`the_observation_time_is_when_the_check_returned_not_when_the_preview_was_drawn`; **round 2**
`the_guest_working_directory_is_the_one_the_preview_mounted_when_the_worktrees_directory_is_a_link`
(a temporary data directory whose `worktrees` is a link to another temporary directory: the Plan's
mount and `workdir` are the canonical spelling, and the argv's `-w` equals `plan.workdir`),
`a_worktree_that_resolves_elsewhere_than_the_preview_mounted_is_refused_and_nothing_starts` (the
link repointed between preview and submit: `stale_preview`, the `start` closure never called),
`a_mount_source_that_moved_after_the_preview_is_refused`,
`a_claude_profile_is_not_offered_a_container_and_another_agent_is` (`claude` and `claude-code-acp`
profiles, and an ACP profile whose binary is named `claude-code-acp`: both segments carry the
hold's sentence and no Plan is retained; an ACP test profile is offered both as the probe allows),
`no_container_plan_mounts_a_config_directory_while_claude_is_held_back` (a profile setting
`CLAUDE_CONFIG_DIR` on a non-Claude runtime: its Plan's mounts are the worktree and the extra
mounts only), and `the_destination_is_named_as_a_local_socket_and_never_as_this_machine`;
**round 3** adds to the first of those a native profile `id = "work"`, `runtime_id =
"claude-code"`, `binary = "/opt/agents/claude-work"` (held: both segments carry the hold's
sentence, no Plan retained, and the submit-time check refuses a draft naming it), and
`no_mount_reaches_a_claude_config_location_by_any_spelling` (a temporary `HOME`; a non-Claude
profile whose extra mounts are, one per case, `$HOME/.claude`, `$HOME/.claude/projects`, a link
in a temporary directory pointing at `$HOME/.claude`, `$HOME/.claude.json`, `$HOME` itself, `/`,
and a directory another profile names by `CLAUDE_CONFIG_DIR`: each makes both container segments
unmet with the refusal naming that mount and no Plan retained; a Unix socket and `$HOME/.ssh` are
still allowed and named as widening reach; `$HOME/.claude-other` is allowed); and,
with T048,
`a_profile_env_name_that_is_not_a_variable_name_is_refused_for_a_container_launch` (`A=SENTINEL`,
`--privileged`, the empty string) and `a_profile_that_sets_a_docker_variable_is_refused_for_a_container_launch`
(`DOCKER_HOST`, `DOCKER_CONTEXT`).

### 4. `ThreadPlacement::Isolated` gains `tier` (T032)

**Current**, `crates/tervin-app/src/commands.rs:3837-3844`:

```rust
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ThreadPlacement {
    Isolated { worktree: ThreadWorktree },
    Shared { path: PathBuf, reason: String },
}
```

Built at `commands.rs:4030-4039` (`place_thread`) and `work.rs:4118-4120` (`task_launch`). It
crosses IPC two ways: in `ThreadStartResponse.placement` (`commands.rs:4684-4697`), returned by
`thread_start` (`:4700-4709`) and by `launch_thread` (`:4768`), and in the `thread://launched`
event payload (`commands.rs:4939-4946`). Mirror at `api.ts:2481-2483`.

**Proposed**:

```diff
-    Isolated { worktree: ThreadWorktree },
+    Isolated { worktree: ThreadWorktree, tier: Isolation },
```

`Worktree` at `commands.rs:4030`; the launched tier at `work.rs:4118`. In `api.ts`:
`{ kind: "isolated"; worktree: ThreadWorktree; tier: Isolation }`.

**What a caller sees**: the band, the Agents column and the inspector read one word from one
field.

**What could go wrong**:

- *Persistence*: the enum derives `Serialize` only and nothing in Rust reads one back. The window
  does not persist it either: `ui/src/lib/store.ts:2726-2735` says a placement is absent for a
  Thread from before a restart. **Round 1 confirmed: no migration is needed**, and T032's
  invented "a placement written before this field reads as `Worktree` (`#[serde(default)]`)" is
  removed from the task. No `#[serde(default)]` is added.
- *Tests that destructure*: `crates/tervin-app/tests/thread_worktrees.rs:123`, `:821` and `:870`
  match `Isolated { worktree }` and stop compiling until they gain `..`; round 1 confirmed, and
  T032 now edits them in the same commit.
- *Which tier*: **round 1**: the Board launch's placement carries the retained Plan's tier (item
  3), never `view.isolation` read separately; the composer's `place_thread`
  (`commands.rs:4030`) is always `Worktree`.
- *Honesty*: the tier word must never read as approved, gated or safe (threat 3). Round 1
  confirmed this matters concretely: a Claude Thread in a container has no hook gate
  (`claude/mod.rs:498`), so "Container" beside it must not suggest a functioning permission
  bridge; the gate cell reads the session's `PermissionState` and says "observed".

**Tests** (T031): `a_container_thread_reads_container_in_the_band_and_a_thread_with_no_placement_draws_nothing`,
`the_isolation_column_reads_the_threads_own_tier_and_not_recorded_without_one`,
`the_tier_word_comes_from_the_placements_own_field`.

### 5. Board schema step: `project_isolation` (T034)

**Round 2: this item is not built.** The owner's A3 chose `config_dir()/isolation.toml`, round 2
closed 008-19 to 008-21 on that choice, and the board stays at schema 5. The file holds the same
fields per project (`default_tier`, `image`, `image_id`, `image_source`, `consented_digest`,
`extra_mounts`, `updated_at`), one table per `project_key(root)`, written whole under the lock
and with the temporary name in item 2, and read as absent, read or unusable
(`architecture-decision.md`, "A3 as decided"). The rest of this item is kept as the record of the
option that was not chosen.

**Round 1: whether this item happens at all is the owner's A3** (`architecture-decision.md`),
between this table and a configuration file, `config_dir()/isolation.toml`; the recommendation
there is the file. Round 1 ruled the board "a valid possible store, not a necessity", confirmed
the compatibility cost below, and asked for the choice to be made explicitly. If the board is
chosen, this item stands as written, with two round 1 rulings applied: no `UPGRADES` entry (the
batch is enough), and the number allocated when the step lands and never reused. The table gains
`image_id TEXT` (item 2, the pinned image). If the file is chosen, this item is replaced by the
file's shape and T034 is rewritten.

**Current**: `SCHEMA_VERSION = 5` (`crates/tervin-work/src/store.rs:53`). The rule for steps is
the doc comment on `UPGRADES` (`store.rs:71-125`): a change belongs in a numbered step only when
the `CREATE TABLE IF NOT EXISTS` batch cannot express it, and **a step that has shipped is never
edited again** (`:82-85`; the version-3 history at `:41-52` is why). `migrate` (`:668-954`)
returns early on a file stamped current (`:677`), runs the steps before the batch (`:694-710`),
then the batch (`:712-946`), then stamps the version inside the same transaction (`:951`).

**Proposed SQL**, in the batch, with `SCHEMA_VERSION` raised to the next free number (6 if still
free when T034 lands; re-read `:53` then):

```sql
-- One row per project root: the user's isolation defaults for launches there.
CREATE TABLE IF NOT EXISTS project_isolation (
    project_root     TEXT PRIMARY KEY,   -- project_key(root), work.rs:1872
    default_tier     TEXT NOT NULL,      -- "worktree" | "container" | "gvisor", as tasks.isolation
    image            TEXT,               -- a tag; NULL until one is set
    image_source     TEXT,               -- "settings" | "dockerfile"
    consented_digest TEXT,               -- SHA-256 of .tervin/Dockerfile the user consented to
    extra_mounts     TEXT NOT NULL,      -- JSON array of isolation::Mount; '[]' for none
    updated_at       TEXT NOT NULL       -- RFC 3339
);
```

A new table is something the batch can express, so by the rule at `store.rs:73-80` it needs no
`UPGRADES` entry: on a file stamped 5, `from` is 5, no step runs, the batch creates the table and
the stamp becomes 6. The version must still rise, because `migrate` returns at `:677` on a file
stamped current and the batch would never run there. The earlier draft of this file also wrote
the table as an `Upgrade::Sql` step; a step that repeats the batch's `CREATE TABLE IF NOT EXISTS`
is harmless. **Round 1 ruled: no `UPGRADES` entry.** Raising the version and adding the table to
the batch is sufficient (`store.rs:677`, `:694-712`), and a redundant step is not added for
symmetry. `tasks.isolation` has no `CHECK` (`store.rs:151`, `:807`), and none is proposed here,
for the same reason.

**Upgrade from 5**: adds one empty table and touches no existing row.

**What a caller sees**: nothing until item 2's command writes a row.

**What could go wrong**:

- *An older build reading a newer database.* `refuse_a_future_schema` (`store.rs:583-614`)
  refuses a file stamped above `SCHEMA_VERSION`, and the refusal is the whole board, not the new
  table. `paths::board_db()` is one file in the user's data directory that every worktree's build
  shares (`store.rs:45-46`). The first time any build carrying step 6 opens it, every build
  without that step, on any branch or worktree on this machine, stops opening the board until it
  is rebuilt with the step.
- *Two specs, one number.* Another spec landing a step 6 on another branch makes two shapes
  stamped 6, which is the failure `store.rs:41-52` records for 3. The number is decided at land
  time, and only once.
- *Is the board the right file?* **Round 1**: the owner's A3, above and in
  `architecture-decision.md`. Round 1 confirmed the older-build refusal and the spent-number
  hazard above as real costs.
- *Root spelling*: `project_key` canonicalises (`work.rs:1872-1877`). A root read another way is
  a second row for the same project. **Round 1** confirmed the hazard if any path bypasses
  `project_key`; item 1 now names `project_key(&state.project_root())` as the only key, in both
  commands and the store.
- *Secrets*: no column holds an environment value. `extra_mounts` holds host paths, which round 1
  noted are sensitive metadata and can themselves hold a secret a person typed into a path.

**Tests**: `a_board_at_schema_five_gains_the_table_and_loses_nothing` (T033); in the tree, the
migration tests the step rides on, `a_failed_migration_leaves_no_tables_behind_to_be_stamped_current_later`
(`store.rs:6439`) and `a_database_written_by_a_newer_build_is_refused_before_anything_is_written`
(`store.rs:4108`).

### 6. `finish_task_launch` takes the launched tier (T020)

**Current**, `crates/tervin-work/src/store.rs:1783-1790`:

```rust
pub fn finish_task_launch(
    &self, id: &TaskId, thread: &ThreadId, branch: &str, worktree: &str,
    role: Option<&RoleId>,
) -> Result<Task>
```

whose `UPDATE` writes `wire(Isolation::Worktree)?` whatever was launched (`:1815-1816`). Callers:
`work.rs:3998-4004` and one test, `store.rs:3524`.

**Proposed**:

```diff
     role: Option<&RoleId>,
+    isolation: Isolation,
 ) -> Result<Task>
```

and the `UPDATE` writes `wire(isolation)?`. No schema change: `tasks.isolation` exists
(`store.rs:151`).

**What a caller sees**: a container launch is recorded on the Task as a container launch. A card
can already hold `container` before launch (it is editable, `store.rs:1916-1917`; the round trip
is tested at `store.rs:4426-4445`), and today the launch overwrites it with `worktree`.

**What could go wrong**: a caller passing `view.isolation` from a draft rather than the tier
`attempt_launch` actually wrapped. **Round 1 confirmed** (input: pass the draft's tier while
wrapping another, and the Task records a false tier). The caller passes the retained Plan's
`tier` (item 3), the value the argv was built from, and `Isolation::Worktree` when there is no
Plan.

**Tests**: `a_container_launch_is_recorded_on_the_task_as_a_container_launch` (T020).

### 7. Keys added inside the sealed `intent` string (T019)

**Current**: three `serde_json::json!({"kind":"task_launch", ...})` sites in `attempt_launch`,
`work.rs:3866` (the closure used for the row's first value), `:3990` (success) and `:4019`
(failure), each with `"mounts": view.mounts`. Nothing parses that JSON back: the three writers are
the only non-test occurrences of `"task_launch"` with `"kind"` in `crates/` and `ui/src`.

**Proposed**: one key beside `"mounts"`, `"isolation_detail"`, holding the same serde value the
preview carries (item 3), and omitted for a worktree launch so a worktree row's string is what it
is today. The earlier draft said "the `IsolationDetail` keys"; one nested key makes "equal to the
preview, byte for byte" (T018) true by construction. **Round 1 ruled: one nested
`isolation_detail` value shared with the preview**, and both are derived from the retained Plan
(item 3).

**Argument that the seal is unchanged.** `Run::canonical` (`crates/block-engine/src/run.rs:349-431`)
is positional: it pushes `intent` as one NUL-terminated field (`:359`) between `actor.name` and
`cwd`. Adding keys changes the string for new rows and changes no column, no field order, no hash
input list and no verification rule. A row written before still verifies, because its stored
string is the one that was sealed. The one way a value could break the encoding is a NUL inside
it: `field_carrying_the_separator` (`run.rs:508-535`) refuses any row whose `intent` holds one
(`:514`), and `serde_json` writes U+0000 as the escape `\u0000`, so a JSON string never holds a
raw NUL. The reviewer is asked to confirm this against `run.rs` and not against this paragraph.
**Round 1 confirmed it**: `run.rs:359` seals `intent` as one existing field, new keys change new
rows' contents and not the canonical format or old seals, and agent output holding U+0000 becomes
an escaped sequence while a raw NUL in `intent` is refused by `run.rs:508-535`.

**What could go wrong**: an image tag, a mount path or an agent's `--version` line in the row.
None is an environment value. `agent_in_image` is text an image printed, which a hostile image
controls; it is recorded, not executed. **Round 1** confirmed this as image- and user-controlled
recorded data that needs bounding and must not be advertised as incapable of holding a secret:
`agent_in_image` is the first line only, at most 200 bytes, control characters removed (item 1);
the tag, the mount paths and the destination are recorded as given; nothing in the gate or the
documents says the row cannot hold a secret, only that no environment value is written into it.

**Tests**: `the_ledger_row_records_the_same_detail_the_preview_showed`,
`no_environment_value_reaches_the_preview_or_the_ledger_row` (T018); in the tree,
`a_row_carrying_neither_of_phase_threes_fields_seals_as_it_did_before_they_existed`
(`run.rs:869`) and `a_ledger_written_before_these_columns_existed_still_verifies`
(`crates/block-engine/src/store.rs:3251`).

### 8. Threats round 1 was asked to try, and where each now stands

Round 1 gave the nine threats these dispositions ("The numbered threats have the same
dispositions"); the answer to each is beside it.

1. **A variable's value reaching argv, the preview or the Ledger.** Needs environment validation:
   answered in item 3 (names validated; docker client variables refused; values never in argv).
   Round 1 refuted the `-` prefix as flag injection and confirmed `=`.
2. **A `.tervin/` file lowering a tier or naming an image without consent.** Needs
   launch-preparation enforcement and digest comparison: answered in item 2 (the precedence rule in
   `preview_launch`, the re-read and comparison at save and at launch).
3. **The tier read as a gate.** Needs observed-only wording: the protected-area table now lists
   the Claude adapter's omitted approval bridge; item 4 and the gate cell say "observed".
4. **A stale observation shown as current.** Answered in item 1: each observation is dated,
   attributed and read only when its destination, tier, image and agent match.
5. **A mount wider than the preview said.** Needs a retained Plan and correct mount encoding:
   answered in items 2 and 3.
6. **A container that outlives its Thread.** Needs container lifecycle ownership: **architectural,
   `architecture-decision.md` A1**. The earlier sentence here ("stop must run `docker kill
   <name>`") was a sketch; the options there replace it. **Round 2** left this open for one end,
   a failed initialisation followed by a failed removal reaching the host's ordinary failed-launch
   cleanup (008-28, 008-30); "A1 as decided" now gives that end its own outcome,
   `container_unconfirmed`, which keeps the checkout and the claim, and a reaper that owns the
   removal. **Round 4**: after a restart the reaper signals only the docker client the record
   identifies by pid, start time and executable path, and a confirmed removal retires a checkout
   only when the record says the launch failed (`architecture-decision.md`, A1 parts 8 and 9).
7. **A path with `:` in it.** Answered in item 2: `--mount`, with a refusal for what `--mount`
   cannot carry exactly.
8. **The container's user.** Unverified across uid mappings. Round 1's concrete case: a host
   worktree owned by uid 1000 under a daemon that maps that uid differently. **Round 1**: `observe`
   gains a check (T049): the file it writes inside the mount must reach the host owned by the
   Plan's `uid:gid`, read with `std::fs::metadata(..).uid()`; otherwise the level stays `Partial`
   with "a write inside the mount reached the host owned by uid <n>, not <m>". Under OrbStack
   the write by uid 501 reached the host as the user's file; nothing else was observed, and the
   level says what was.
9. **The entrypoint.** Answered in item 1 by the entrypoint contract (T045).

## Where the build differs from the plan, for the reviewer to rule on

- **Levels.** The plan says both levels are `Partial` from the probe. Built: `Unsupported` with
  the sentence for the two absences something answered about (docker not installed, `runsc` not
  listed), `Partial` for everything else (`isolation.rs:291-305`). Neither is ever `Supported` or
  blank.
- **The Claude note.** FR-004's sentence ends "Use an ACP, Muse or Codex app-server profile".
  Built: "Use an ACP profile". No Muse adapter exists, and Codex app-server in a container was
  not observed.
- **`runsc` on the host.** Not located: the runtime lives inside docker's VM on macOS, so
  `docker info`'s runtime list is the only evidence read.
- **The image argument.** `wrap` ends `<image id> <agent> <profile args>`, not `<image tag>`.
- **`Plan.name`.** Not in the plan's `Plan`. Added because of threat 6.

## Line numbers in plan.md and tasks.md that had drifted

| Plan or task said | Now |
|---|---|
| `work.rs:3355-3363` (`ISOLATION_UNMET`, `ISOLATION_SEGMENT_UNMET`) | `:3375-3385` |
| `work.rs:3383`, `:3432` (`LaunchDraft.isolation`, `mounts`) | `:3405`, `:3455` |
| `work.rs:3671`, `:3824` (the two refusals) | `:3694-3695`, `:3847-3849` |
| `work.rs:3755-3765` (mounts composed) | `:3778-3788` |
| `work.rs:3829`, `:3953`, `:3982` (`intent` sites) | `:3866`, `:3990`, `:4019` |
| `work.rs:3949` (`start`) | `:3986` |
| `work.rs:4081` (`Isolated` on a Board launch) | `:4118` |
| `commands.rs:3810-3815`, `:4001` (`ThreadPlacement`, `Isolated` in `place_thread`) | `:3837-3844`, `:4030` |
| `store.rs:73-90` (the step rule) | `:71-125`, the rule itself at `:73-85` |
| `workspace_dir.rs:1785` (`no_route_here_writes_or_runs_anything`) | `:1903` |
| `task_launch.rs:400` | `:453` |
| `api.ts:2446`, `:5318` | `:2481`, `:5334-5357` |

Unchanged: `lib.rs:1089`, `store.rs:53`, `store.rs:1783`, `store.rs:1815-1816`,
`useSettings.ts:119-122`, `LaunchModal.tsx:209`.

## Round 1 findings and answers

Round 1: NO-GO, 2026-11-15, against `7657e03` (`docs/superpowers/plans/2026-11-15-wave1-review-round1.md`,
section "008"). One row per finding. "Accepted" means the design changed as the answer says;
"Agreed, no change" means the reviewer refuted a risk the gate raised; "Owner" means the finding
is architectural and is written up in `architecture-decision.md` for the owner; "Disputed" would
mean this file disagrees, with the line that shows why. No finding is disputed. One finding is
split, and the split is a judgment this file makes and states (008-31). Each cited line was
re-read at `5fc74f1`.

The finding observed before the review, and carried as threat 6 (a killed docker client leaves
running a container whose process ignores stdin), is 008-30's input and is answered there.

| # | Round 1 finding | Answer | Where it now lives |
|---|---|---|---|
| 008-1 | IPC root: the `AppState` root is correct; arbitrary-root selection REFUTED when neither command takes a root; use `project_key` consistently | Accepted: `project_key(&state.project_root())` in both commands and the store. | Item 1 "the root"; T036 |
| 008-2 | Probe agent name: CONFIRMED underspecification (default profile `claude`, launch profile `codex`, an image holding only Codex) | Accepted: `CheckImage { profile_id }`, validated against the profiles; observations keyed by destination, tier, image id and agent. | Item 1; T036, T049 |
| 008-3 | Unhardened version container: CONFIRMED (`isolation.rs:352-368` against `:193-231`); opening Settings starts it if mount calls the probe | Accepted: the version read runs under `wrap`'s flags with `--network none`; Settings sends `Read`, which starts no container; only a press sends `CheckImage`. | Item 1; T046, T036 |
| 008-4 | Probe and observation leaks: CONFIRMED (unnamed version read; `observe` removes only a named container, `:465-469`; `for_worktree` sets `None`, `:176`) | Accepted for the two short containers: named, labelled, removed by the function that started them inside its deadline. The removal's destination is A2's. | Item 1; T046; `architecture-decision.md` "Common to every option" |
| 008-5 | ENTRYPOINT: CONFIRMED (an image entrypoint controls the reported version and the launch; `:352-368`, `:235`) | Accepted: `--entrypoint` on every container Tervin starts; a real-docker test with an image whose entrypoint lies. | Item 1 "the entrypoint contract"; plan.md amendment 4; T045 |
| 008-6 | Stale observations: CONFIRMED (a tier and image cache presents evidence from another daemon) | Accepted: each observation is dated (`observed_at`), attributed (destination, check) and read only when it matches; otherwise `Partial` with the reason. | Item 1; item 3 `Evidence`; T049, T036 |
| 008-7 | Probe secrets: REFUTED for profile environment; "none crosses" too absolute for image-printed text | Accepted as wording: `agent_in_image` is bounded and described as what the image printed. | Item 1 "Secrets"; item 7; T046 |
| 008-8 | Store-level strengthen-only: CONFIRMED vacuous (the sole writer is exempt; repository files never call it) | Accepted: no tier rule in the store; the precedence rule is in `preview_launch`, where `.tervin/` is read. | Item 2; plan.md amendment 3; T034 or A3's file, T037 |
| 008-9 | File consent race: CONFIRMED (display A, replace with B, submit digest A) | Accepted: the save re-reads and compares, and refuses on a difference, storing nothing; the launch compares again. | Item 2; T036, T037 |
| 008-10 | File consent against the image: CONFIRMED (retag an unrelated image; pinning the id does not establish the build) | Accepted: the image id is pinned at save, a moved tag refuses the launch, and the build line writes a label the row reads back as "labelled", never "built from". | Item 2; T036, T037, T040 |
| 008-11 | Mount text: CONFIRMED for `-v` with `:`; after `--mount`, `,` needs encoding or refusal | Accepted: `--mount`, and a refusal for `,`, `"` and control characters on either side. | Item 2; plan.md amendment 4; T047 |
| 008-12 | Docker socket and `~/.ssh` mounts: CONFIRMED exposure, not an automatic ban | Accepted: such a mount is named in the preview as widening reach, and the level says the observation did not cover it. | Item 2, item 3 `widened`; T047, T019 |
| 008-13 | Preview and argv agreement: CONFIRMED unresolved (the Plan composed at attempt time, after the preview) | Accepted, with P1 008-29: the Plan is retained. | Item 3 |
| 008-14 | Changed tier draft: REFUTED by `work.rs:3511-3513`; changed probe, defaults, image or configuration with an unchanged draft CONFIRMED; running the retained image id protected by `isolation.rs:235` | Accepted: the retained Plan and a submit-time check that refuses and never replaces. | Item 3; T019 |
| 008-15 | Environment key `=`: CONFIRMED in `wrap`'s argv; do not claim a demonstrated container assignment without testing the client spawn in between | Accepted: names validated before anything runs; the gate says the `apply_env` behaviour was not tested and is made unreachable. | Item 3; T048 |
| 008-16 | Environment key beginning `-`: REFUTED as flag injection (pflag takes the next argument as the value) | Agreed; the exploit sentence is withdrawn and the name is validated anyway. | Item 3; T048 |
| 008-17 | `ThreadPlacement` persistence: REFUTED as a migration requirement; remove T032's serde-default sentence; the destructuring tests stop compiling | Accepted: the sentence is gone from T032, no `#[serde(default)]`, and the three tests gain `..` in the same commit. | Item 4; T032 |
| 008-18 | Tier as approval: CONFIRMED if rendered so (a Claude container launch takes the no-hook branch, `claude/mod.rs:498`) | Accepted: the protected-area table lists the omitted approval bridge; the tier word never reads as approved. | Protected-area table; item 4; threat 3 |
| 008-19 | Schema batch without an `UPGRADES` entry: REFUTED as a defect | Agreed: no step is added, if the board is chosen (A3). | Item 5 |
| 008-20 | Older builds: CONFIRMED (a schema-6 board refuses every older build sharing `board_db()`, `store.rs:588-614`); the number is allocated at landing and never reused | Owner: the storage choice is A3, with this cost written there. | Item 5; `architecture-decision.md` A3 |
| 008-21 | Board against a configuration file: the board is valid, not necessary; moving to a file is the owner's decision | Owner: A3, recommending the file. | `architecture-decision.md` A3; T033, T034, T036, T037 blocked |
| 008-22 | Root spelling: CONFIRMED if any path bypasses `project_key` | Accepted, as 008-1. | Items 1, 2, 5 |
| 008-23 | Schema secrets: REFUTED for environment columns; host paths are sensitive metadata and a mount path can hold a sentinel | Agreed; the wording says so. | Items 2, 5 |
| 008-24 | `finish_task_launch` tier: CONFIRMED (`draft.isolation` while wrapping another tier records a false Task; `store.rs:1815-1816`) | Accepted: the retained Plan's tier. | Item 6; T020 |
| 008-25 | Seal change: REFUTED (`run.rs:359`, `:508-535`); keep one nested `isolation_detail` shared with the preview | Agreed; the nested key is chosen. | Item 7 |
| 008-26 | Image, mount and version text in `intent`: CONFIRMED as recorded user- and image-controlled data; bound it; do not advertise it as secret-free | Accepted. | Items 1, 7; T046 |
| 008-27 | Threat 8: unverified across uid mappings; retain `Partial` when write ownership was not observed | Accepted: `observe` checks the owner of the file it wrote. | Threat 8; T049 |
| 008-28 | The numbered threats' dispositions (1 to 9) | Answered one by one in item 8. | Item 8 |
| 008-29 | P1 the reviewed Plan is not retained (`review-gate.md:235-239`; `work.rs:3500-3520`) | Accepted: the complete Plan is in `PreparedLaunch` before the preview returns; preview, argv, Task tier, placement and Ledger detail are derived from it; a submit-time check may refuse it and never replaces it. Found while answering: the worktree does not exist at preview, so `uid:gid` come from the repository's owner and the created worktree is checked against them. | Item 3; plan.md amendment 1; T019 |
| 008-30 | P1 Docker needs lifecycle ownership beyond the child process (`isolation.rs:176`, `:465-469`; `acp/mod.rs:304-305`); architectural | Owner: A1, three options, recommending that the session own it so `shutdown_and_wait` is true for a container. The tasks that need it are marked `[BLOCKED: owner, architecture-decision.md]`. | `architecture-decision.md` A1; T019, T022, T030, T050 |
| 008-31 | P1 profile environment can change the daemon after the probe (`isolation.rs:187-239`, `runtime.rs:312-319`); bind every call to one destination; separate the agent's environment from the client's controls; architectural | Split. The separation is inside the existing architecture and is answered: a container launch refuses a profile that sets any docker client variable and forwards none (item 3, T048). Binding every call to one explicit destination, and attributing it in the Plan, is the owner's A2. Round 1 ruled the finding architectural as a whole; this file reads the separation as needing no new owner or component, and round 2 is asked whether that split is sound. | Item 3; `architecture-decision.md` A2; T048, T051 |
| 008-32 | P1 the protected-area inventory omits an approval-path change (`tasks.md:110-112`; `claude/mod.rs:498`) | Accepted: listed in the table, with the already-built slice (T025) named. | Protected-area table; tasks.md "Gate" |
| 008-33 | P2 the advertised time bound is wrong (`binaries.rs:567-571`; cleanup at `isolation.rs:468` unbounded) | Accepted: one end-to-end deadline per call, including the lookup, the drain and a reserved removal bound; the bounds stated are the real ones. | Item 1 "the deadline"; plan.md amendment 5; T049 |
| 008-34 | P2 the preview cannot carry the observation time (`CapabilityLevel::Supported` has none) | Accepted: `IsolationDetail.evidence` with `observed_at`, the check and the destination. | Item 3; T019, T021 |
| 008-35 | Owner decisions T002 to T005 and T007 not decided; T002's and T003's defaults unsafe to build on, with reasons | Recorded, not decided, in "The owner decisions still open" and `architecture-decision.md`. | Owner decisions; `architecture-decision.md` |
| 008-36 | Verdict: amend the snapshot design, entrypoint and probe execution and cleanup, client-environment separation, consent and image binding, mount validation and capability wording; correct T032 and the inventory; resolve storage; lifecycle and destination stop 008 | Every non-architectural item is amended above; storage, lifecycle and destination are A3, A1 and A2. Round 2 is asked for GO or NO-GO on the parts outside `architecture-decision.md`. | This file; `architecture-decision.md` |

A finding that needs an architectural change stops every `[REVIEW]` task it touches. Round 1
named two; with the storage choice they are the three questions in `architecture-decision.md`.

## Round 2 findings and answers

Round 2: NO-GO, 2026-11-16, against `ce69d93` (`docs/superpowers/plans/2026-11-16-wave1-review-round2.md`,
section "008"), including the three decided designs. It closed every round 1 row but 008-13,
008-14, 008-28 to 008-31, 008-33, 008-35 and 008-36, and the closed rows are not repeated here.
One row per item it left open or raised; the new findings are numbered 008-N1 onwards in the
record's order, and its two cross-gate corrections are 008-N7 and 008-N8. "Accepted" means the
design changed as the answer says; "Owner" means the owner decided it on 2026-11-16 and the design
follows; "Disputed" would mean this file disagrees, with the line that shows why. Nothing is
disputed. Each cited line was re-read at `5fc74f1`.

| # | Round 2 said | Answer | Where it now lives |
|---|---|---|---|
| 008-13 | OPEN: with `worktrees_dir` a link to `/Volumes/worktrees`, the retained mount uses the link's spelling while `wrap`'s `-w` uses the later canonical `config.cwd` | Accepted. Host paths are canonical before the preview; the Plan retains `workdir`, from which `-w` is written; at submit a canonical checkout, project directory or mount source that differs from the Plan's is `stale_preview`, never a new guest location. | Item 3 "the Plan keeps the guest working directory"; plan.md "Round 2 amendments" 4; T019 |
| 008-14 | OPEN: the same input passes the `uid:gid` check and still changes the working directory apart from the Plan | Accepted, as 008-13. | Item 3; T019 |
| 008-28 | OPEN: a failed initialisation followed by a failed removal reaches the host's ordinary failed-launch cleanup (threat 6) | Accepted: the `container_unconfirmed` outcome keeps the checkout, the branch and the claim; the reaper owns the removal. | Item 8, threat 6; `architecture-decision.md` "A1 as decided" 1 to 3; T050 |
| 008-29 | OPEN: `-w` is derived from the canonical `LaunchConfig.cwd`, not from a retained guest working directory | Accepted, as 008-13. | Item 3; T019 |
| 008-30 | OPEN: an ACP initialisation timeout with an unconfirmed removal returns a launch error, and `work.rs:4024-4038` retires the checkout and releases the claim | Accepted: `RuntimeError::ContainerUnconfirmed`, which `attempt_launch` handles apart from every other error. | `architecture-decision.md` "A1 as decided" 1, 2; T050 |
| 008-31 | OPEN: `DOCKER_HOST=unix:///tmp/docker-forward.sock`, forwarding to another machine's daemon, passes A2 while credentials leave the machine | Owner: the contract is "local socket; where its daemon runs is not checked", and no sentence claims a key stays on this Mac. In Tervin's own environment that `DOCKER_HOST` is docker's default and is pinned as a local socket, which is now all that is claimed of it; in a profile it is refused (T048). | `architecture-decision.md` "A2 as decided"; item 3; T041, T051 |
| 008-33 | OPEN: a login-PATH probe holding `LOGIN_PATH` about 19 s makes `Read`'s blocking `locate_cached` outlive its 10 s deadline | Accepted: `locate_cached` takes the probe's deadline, polls the lock with `try_lock`, and answers "could not check while PATH discovery is in flight". | Item 1 "the deadline"; spec 009 item 1; T049 |
| 008-35 | OPEN: T019 still adds the profile-named config directory and permits the undecided Claude default; `CLAUDE_CONFIG_DIR=/` exercises it | Owner: T002 holds Container back for Claude profiles and T003 allows only a dedicated, unshared directory. T019 refuses Claude profiles and mounts no config directory; `/` is refused as an ancestor of home when T003's rule is built. | "The owner decisions"; `architecture-decision.md` "T002 and T003 as decided"; T002, T003, T019 |
| 008-36 | OPEN: A1's failed-initialisation case and A2's forwarding socket remain | Answered by 008-30 and 008-31. | `architecture-decision.md` A1, A2 |
| 008-N1 | P1: A1 does not define safe failed-launch behaviour when removal fails (`architecture-decision.md:120-134`; `work.rs:4017-4038`), across ACP, Claude's failed initial delivery, Codex exec and the app-server, whose `shutdown_and_wait` errors are discarded (`app_server.rs:619`, `:655`, `:664`, `:680`); the reaped notification must mean client reaped and container cleaned | Accepted: the distinct outcome with the cleanup identity; checkout and claim kept; a reconciliation record in the reaper, drained from a process-wide list for dropped launch futures; no fallback or fresh launch until removal is confirmed; the four app-server sites stop discarding; `reaped` is published only after both. | `architecture-decision.md` "A1 as decided"; T050 |
| 008-N2 | P2: A2 establishes a local socket address, not a local daemon (`architecture-decision.md:215-232`) | Owner: the narrower contract, with every locality sentence corrected (the decided bullet, Option 1's "Gain", and the surfaces). How "docker's own default" resolves is written down as a reading for the owner to confirm. | `architecture-decision.md` "Decided ... after round 2", "A2 as decided" |
| 008-N3 | P2: the retained Plan omits the guest working directory (`review-gate.md:418-426`; `isolation.rs:230`) | Accepted, as 008-13. | Item 3; T019 |
| 008-N4 | P2: A3's writer is not whole-file atomic for two saves in one process (`architecture-decision.md:294-303`; `paths.rs:216-239`); missing and unreadable defaults must differ | Accepted: a process-wide lock across read, change and write; a UUID temporary name never removed as a leftover; absent, read and unusable as three answers, and unusable never becomes the Worktree default. | `architecture-decision.md` "A3 as decided"; item 2; T034, T037 |
| 008-N5 | P2: the probe deadline does not bound waiting for `LOGIN_PATH` (`review-gate.md:168-175`; `tasks.md:130`) | Accepted, as 008-33. | Item 1; T049 |
| 008-N6 | P1: T019 still builds on the two unsafe undecided defaults (`tasks.md:108`; `plan.md:169-177`) | Owner, as 008-35. | Item 3 "T002 and T003, as decided"; T019 |
| 008-N7 | Cross-gate: make T048, T050 and T051 prerequisites of enabling T019, and land the Task and placement tier changes with that change | Accepted: T045 to T051 land first, with container launches still refused; T019, T020 and T032 land in one commit. | tasks.md "Dependencies"; T019, T020, T032, T048 |
| 008-N8 | Cross-gate: keep both 007's options validation and this retained-Plan validation in `attempt_launch`, with a combined regression test in whichever lands second | Accepted: the order is fixed and the test is named in both gates. | Item 3 "Ordering with spec 007"; T019; 007's T009 |

Round 2's other checks hold and the design keeps them: `Read` starts no container; explicit
entrypoints suppress an image's `ENTRYPOINT` and `CMD`; observation keys and `Evidence` keep one
agent's, image's or daemon's evidence from another's launch; consent is compared, never updated
silently; image labels are described as labels; `finish_task_launch` and the placement take the
retained tier; the Ledger gains one nested value without changing `Run::canonical`; the split of
008-31 (environment validation here, destination in A2) is sound; Option 1's Stop wording is
right; and the sweep's ordering check stays. No further protected area was found.

Round 2 ruled A1 and A2 architectural and A3's storage choice sound with its writer corrected. A1
is completed and A2 clarified in `architecture-decision.md`, with the owner's decisions; every
other answer is inside `isolation.rs`, `work.rs`, `paths.rs` and the adapters' launch and reap
paths.

## Round 3 findings and answers

Round 3: NO-GO, 2026-11-16 (`docs/superpowers/plans/2026-11-16-wave1-review-round3.md`, section
"008"), including the decided and completed designs. It closed 008-13, 008-14, 008-28 to 008-31,
008-N3, 008-N4, 008-N7 and 008-N8, which are not repeated here. One row per item it left open and
one per new finding, numbered 008-R3-1 onwards in the record's order. "Accepted" means the design
changed as the answer says; "Disputed in part" means this file disagrees with part of the record,
or of the direction it was answered under, with the evidence. The owner's choices (A1 Option 1,
A2's narrower contract, A3's file, T002 and T003) are unchanged; the coordinating session, which
holds the architecture decisions, directed the completions below. Each cited line was re-read at
HEAD, whose code is `5fc74f1`'s.

| # | Round 3 said | Answer | Where it now lives |
|---|---|---|---|
| 008-33 | OPEN: a cached lookup doing `metadata` on a stalled `/Volumes/paused/bin` after taking `LOGIN_PATH` can outlive `Read`'s deadline | Accepted: spec 009's round 3 `locate_cached` runs the whole lookup on a worker and waits only until the deadline; "could not check in time"; a late answer is discarded. | Item 1 "the deadline"; spec 009 item 1; T049 |
| 008-35 | OPEN: `runtime_id = "claude-code"`, `binary = "/opt/agents/claude-work"` misses the hold; an extra mount of `~/.claude` bypasses the no-config-directory rule | Accepted, both halves, as 008-R3-1 and 008-R3-4. | `architecture-decision.md` "T002 and T003 as decided"; item 3; T019, T047 |
| 008-36 | OPEN: restart onto another default socket leaves an old container undiscovered and the memory-only map empty; a verdict can then retire its checkout | Accepted, as 008-R3-3: a durable record per launch, read before any release path and by each one, with cleanup on the recorded socket. | `architecture-decision.md` A1 part 7; T050 |
| 008-N1 | OPEN: dropping app-server `open` after spawn can run removal before the client creates its container; restart recovery depends on enumerating the current socket | Accepted, as 008-R3-2 (the guard owns the client's end; the reaper stops and reaps it before removing) and 008-R3-3 (the record). | `architecture-decision.md` A1 parts 6 and 7; T050 |
| 008-N2 | OPEN: D:384 still says Option 1 keeps every forwarded credential on this machine | Accepted, as 008-R3-7. | `architecture-decision.md` A2 "Recommendation" |
| 008-N5 | OPEN: the stalled-filesystem lookup still escapes the probe's deadline | Accepted, as 008-33. | Item 1; T049 |
| 008-N6 | OPEN: the native Claude profile with `runtime_id = "claude-code"` and another binary name is still offered Container under D:549 | Accepted, as 008-R3-1. | `architecture-decision.md` "Which profiles"; T019 |
| 008-R3-1 | P1: the Claude hold checks the wrong native runtime id (`architecture-decision.md:549`; `claude/mod.rs:60`, `profile.rs:153`) | Accepted. The predicate is `claude-code` or `claude-code-acp`, whatever the binary, or a binary named `claude` or `claude-code-acp`; it lives in `agent_runtime::isolation::container_hold` and reads the adapters' own constants, so `tervin-app` holds no second spelling. Tested with round 3's profile. | `architecture-decision.md` "Which profiles"; item 3 tests; T019 |
| 008-R3-2 | P1: the cancellation guard does not own client termination (`architecture-decision.md:276`; `app_server.rs:549-596`) | Accepted, as directed. `LaunchGuard` holds the client's stop sender and `Reaped` observation with the container's identity until hand-over; dropped, it pushes all three to `isolation::abandoned`, which the `ContainerReaper` on `AppState` takes; the reaper stops the client, waits for `reaped`, then removes on the pinned socket, and records success only when the client was reaped and `inspect` on that socket found no container. Written down as well: a create the client sent before it died can still complete afterwards, giving a created container that nothing starts, which the next startup sweep removes. | `architecture-decision.md` A1 part 6; T050 |
| 008-R3-3 | P1: restart recovery loses unconfirmed ownership when enumeration cannot find the old container (`architecture-decision.md:293`; `work.rs:1372`) | Accepted, as directed, and extended where answering found a gap. A record per launch in `config_dir()/containers/`, written with `write_private` and a directory sync before the client is spawned, removed only after a confirmed cleanup; read by `AppState` before any command can run and by each release path when it runs; every recorded Task quarantined (no approve, no checkout retirement, no claim release) until removal is confirmed on the recorded socket and daemon `ID`; a failed call keeps the quarantine and says which. Bounded by the board's claims (one per claimed Task), each file by `RECORD_LIMIT` (4 KiB, with its reason). Unreadable quarantines its Task; an unexpected file name or an unlistable directory quarantines every claimed Task. One file per launch because builds share `config_dir()`. Found while answering: a crash leaves the docker client running, and it can start the container after the restart removed it, so before removing, the reaper finds processes whose command line carries `--name <container name>`, kills them, and confirms none remains. (**Round 4** replaced that command-line match, 008-R4-1, and limited the reaper's retirement to a record that says the launch failed, 008-R4-2.) | `architecture-decision.md` A1 part 7; T050 |
| 008-R3-4 | P2: extra mounts bypass the T003 refusal (`review-gate.md:520`) | Accepted. Every mount's source, written and canonical, is refused when it equals, lies under or contains a recognised config location (`~/.claude`, `~/.claude.json`, any directory a profile names by `CLAUDE_CONFIG_DIR`). Because the home directory contains `~/.claude`, a home or ancestor mount moves from named to refused; socket and `~/.ssh` mounts stay named. A hard link to a file inside `~/.claude` is not seen and is said. | `architecture-decision.md` "Every mount"; item 2; item 3 tests; T019, T047 |
| 008-R3-5 | P2: default resolution differs from Docker when both selector variables exist (`architecture-decision.md:402`); Docker gives `DOCKER_CONTEXT` precedence | **Disputed in part.** The documentation says so, and the direction this answer was written under said to take `DOCKER_CONTEXT` first. Docker 29.8.2 on this machine does the opposite: with both set, `docker context show` printed `default` and `docker info` dialled the `DOCKER_HOST` socket (commands in `architecture-decision.md`, "A2 as decided"). Pinning `DOCKER_CONTEXT`'s endpoint would therefore put Tervin on a different daemon from the one the person's own `docker` reaches in the same environment, which is not "the socket docker would use". The answer satisfies the finding's input without choosing: both set is refused with a sentence naming both and the disagreement, and otherwise the endpoint is the one docker reports (`docker context inspect` with no name), so Tervin no longer re-implements docker's order. Tests set both. | `architecture-decision.md` "A2 as decided"; T051 |
| 008-R3-6 | P2: the T003 preview says "closed to other accounts" though ACLs are not inspected (`architecture-decision.md:589`) | Accepted. The line names the check made (owner, and mode bits granting nothing to group or others) and says access control lists were not read. | `architecture-decision.md` "What cannot be decided" |
| 008-R3-7 | P3: one locality claim remains (`architecture-decision.md:384`) | Accepted. The clause is withdrawn in place and marked superseded, with why. | `architecture-decision.md` A2 "Recommendation" |

Round 3's other checks found nothing to change and the design keeps them: A3's lock, UUID
temporary name and three answers resolve the concurrent-save and unreadable-default defects, and
the `paths.rs:529` test has the right new expectation; the guest working directory design refuses
a repointed ancestor and a project directory reached through a link, so the protocol cwd and `-w`
agree for accepted mappings; the four discarded app-server results are covered, with no fallback
until cleanup succeeds; Codex exec's per-turn removal and the delayed `reaped` are right; the
environment and context reading of docker's default is the one the rest of the design is
consistent with; the host pinning and the profile `DOCKER_` refusal are consistent; the combined
submit-time test fails when either check is lost; and no unlisted protected area was found.

Round 3 ruled A1's cancellation and restart ends architectural, within the owner's session
ownership; parts 6 and 7 complete them. The other answers are corrections inside `isolation.rs`,
`work.rs` and the adapters' launch paths. On the protected list: the record directory is a file
under `config_dir()` and not a SQLite schema, `UnconfirmedContainer` gains three fields inside an
IPC payload this gate already lists, and no rules-engine, seal or shell-hook file is added.

## Round 4 findings and answers

Round 4: NO-GO, 2026-11-16, against `7428c9a` (`docs/superpowers/plans/2026-11-16-wave1-review-round4.md`,
section "For 008", `7be409f`), for exactly two recovery defects, including the decided and completed
designs. It closed 008-33, 008-35, 008-36, 008-N1, 008-N2, 008-N5, 008-N6 and 008-R3-1 to 008-R3-7,
which are not repeated here, and said the original round 3 inputs are otherwise resolved. One row
per new finding, numbered 008-R4-1 and 008-R4-2 in the record's order. Both were directed by the
coordinating session, which holds the architecture decisions; "Accepted, as directed" means the
design follows that direction, and anything answering it found beyond the direction is said in the
row. The owner's choices (A1 Option 1, A2's narrower contract, A3's file, T002 and T003) are
unchanged. Each cited line was re-read at HEAD, whose code is `5fc74f1`'s.

| # | Round 4 said | Answer | Where it now lives |
|---|---|---|---|
| 008-R4-1 | P1: restart recovery does not establish that the process it kills is the launch's docker client (`architecture-decision.md:428`). Input: an orphaned record naming `tervin-launch-thr_0123456789abcdef0123456789abcdef`, and an owner-started `8123 /usr/bin/python3 /Users/owner/container-notes.py --name tervin-launch-thr_0123456789abcdef0123456789abcdef`, which the matcher selects and sends `SIGKILL`; the named test has no decoy | Accepted, as directed. The record gains the client's identity once it is spawned: its pid, its start time as `proc_pidinfo` `PROC_PIDTBSDINFO` reports it (`pbi_start_tvsec`, `pbi_start_tvusec`) and its executable as `proc_pidpath` reports it, written by `isolation::record_client` with `write_private` and a directory sync, which `LaunchGuard`'s constructor calls before the adapter does anything else with the client. On restart a process is signalled only when all three match, read again immediately before the `SIGKILL`; a pid that is gone, reissued (another start time) or a zombie is not signalled; a path that differs, a read refused, or a record without the identity is ambiguous, nothing is signalled, and the Task stays quarantined saying why. Command-line text is never read; the `ps` listing and `PS_OUTPUT_LIMIT` are gone. The window between the last read and the signal is written with its two residuals: a process with the client's pid, start time to the microsecond and executable path; and the client exiting, being reaped and its pid being reissued between those two calls. Neither is excluded; both are accepted, with the reason, because not signalling leaves a surviving client free to create the container after its removal was confirmed. Found while answering: a crash between the record's write and the identity's leaves a record that cannot tell "never spawned" from "spawned, not recorded", so it is quarantined until the person deletes it, as a record whose docker is gone for good already is; a later client of the same record (each Codex exec turn, and exec after the app-server's fallback) is preceded by a rewrite that clears the previous client, so a finished client is never read as the live one (`a_codex_turn_never_starts_while_the_record_names_the_previous_turns_client`); outside macOS the identity cannot be read and a container launch fails with that sentence; `RECORD_LIMIT` rises to 8 KiB for the executable path; `agent-runtime` gains a direct `libc` edge already in the lock file. Negative test: `an_unrelated_process_carrying_the_container_name_is_never_signalled`. | `architecture-decision.md` A1 part 8; plan.md "Round 4 amendments" 1; T050 |
| 008-R4-2 | P2: successful launches' recovery records inherit failed-launch retirement (`architecture-decision.md:387`, with `:277` and `:318`). Input: a successful Task in Review with a committed change and a clean checkout; a crash; the reaper stops the client, confirms removal, and retires the checkout, deletes the branch and releases the claim; Approve then fails canonicalising the path (`work.rs:1564`). T050 has no successful-recovery case | Accepted, as directed. The record carries the launch's outcome, written by `attempt_launch` with `write_private` and a directory sync where it records the outcome today: `launched` in the `Ok` arm after the Ledger row and `finish_task_launch`, `failed` with the error's code first in the `Err` arm. Recovery cleans the container (the client gone, the container confirmed absent on the recorded socket and daemon `ID`) and decides nothing else; disposition follows the outcome alone: `launched` removes the record and keeps the checkout, branch, claim and port for the existing verdict paths; `failed` takes the failed-launch retirement, the only automatic one; no outcome is uncertain, keeps everything on every pass, and leaves the record, cleaned, as the Task's mark for the person, which quarantines nothing and which the reaper removes once the Task's claim has moved on. Part 3's retirement sentence now holds only for a record that says `failed`, in process as after a restart, so a dropped launch is uncertain, not failed. Tests: `a_successful_launch_recovered_after_a_crash_keeps_its_checkout_for_its_verdict` (round 4's input, then Approve merges), `a_crash_before_the_outcome_was_recorded_keeps_the_checkout_and_claim_and_marks_the_task`, `only_a_record_that_says_the_launch_failed_takes_the_failed_launch_retirement`. | `architecture-decision.md` A1 part 9, and the markers in parts 3 and 7; plan.md "Round 4 amendments" 2; T019, T050 |

Round 4's other checks found nothing to change and the design keeps them: no adapter exit leaves an
abandoned client without a shutdown owner; the created-and-never-started residue is described
correctly against docker's `run`; T002's predicate holds either Claude runtime with any binary
name; T003's mount comparison resolves spelling, links and containment, refusing a home mount
follows the owner's decision, and leaving `~/.codex` and `~/.gemini` off the closed list is
consistent with it; the recorded docker observation supports refusing both selectors; no locality
or ACL overclaim remains; and no unlisted protected area was found.

Round 4 ruled both findings a completion of A1's recovery architecture within the owner's session
ownership. On the protected list: the record stays a file under `config_dir()` and not a SQLite
schema; `UnconfirmedContainer` gains an outcome and a state inside an IPC payload this gate already
lists; `attempt_launch`'s two arms gain a file write and no board write; and no rules-engine, seal
or shell-hook file is touched.
