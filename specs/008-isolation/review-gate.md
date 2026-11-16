# Review gate: Container and gVisor isolation

**Status**: brief written 2026-11-15. **The review has not been requested.** The Codex call
(`/codex:adversarial-review`) is refused to the session that wrote this file, so the owner runs
it. No `[REVIEW]` task (T019, T020, T032, T034, T036, T037) may start until the findings section
at the end of this file is filled in and each finding is resolved.

**What a reviewer is asked to do**: attack the eight changes below and the threat list after
them. Each change names the symbol it touches; line numbers move daily in this tree, so find by
symbol. A finding that needs an architectural change stops every `[REVIEW]` task.

## What exists already, and needed no review

Built and tested on 2026-11-15, with no IPC, schema, rules-engine, seal or shell-hook change:

- `crates/agent-runtime/src/isolation.rs`: `probe`, `unmet`, `parse_info`, `wrap`, `observe`,
  `inspect_image`, and the types `Plan`, `Mount`, `Mode`, `Network`, `Image`, `Daemon`, `Probe`.
- `LaunchConfig.isolation` (`#[serde(default)]`, `Worktree` by default).
- The Claude adapter leaves out its hook and its version read when `isolation` is not `Worktree`
  and says so on the session (`claude::CONTAINER_GATE_NOTE`).
- `block_engine::workspace_dir::dockerfile` and `Member::Dockerfile`.

Nothing in `tervin-app` calls any of it. Both tiers are still refused at launch by
`ISOLATION_UNMET` in `crates/tervin-app/src/work.rs`.

Observed against docker 29.8.2 under OrbStack on this machine (commands and output in
[research.md](research.md), "Observed on 2026-11-15"): a container under `wrap`'s flags wrote
inside its mount, was refused outside it, held `CapEff` of zero and forwarded a variable passed
by name; a deny answered to an ACP peer inside a container stopped its command and an allow let
it run. Not observed: anything under `runsc`, any real agent in an image, Codex app-server in a
container.

## The eight changes

### 1. `isolation_probe`, a new IPC command

- **Where**: `crates/tervin-app/src/work.rs`, registered in `generate_handler!` in
  `crates/tervin-app/src/lib.rs`, with an `invoke()` wrapper in `ui/src/lib/api.ts`
  (`ipc.registered.test.ts`, `exports.reachable.test.ts`).
- **Arguments**: the project root, and a flag asking for an observation.
- **Returns**: `isolation::Probe` and the stored defaults for that project (change 5).
- **What it runs**: `docker info --format json` (10s limit), `docker image inspect` (5s),
  `docker run --rm --pull never --network none <image id> <agent> --version` (30s). With the
  flag, `observe`: one more container under the launch's own flags (30s). All through
  `tervin_core::binaries::locate` and `run_briefly_for_status`.
- **What it never does**: pull an image, build one, or return `Supported` from the probe alone.
- **Why**: FR-002. The preview's segments and Settings must say what was read from docker, and
  both must read one answer.

### 2. `isolation_defaults_save`, a new IPC command

- **Arguments**: project root, default tier, image tag, extra mounts, and the Dockerfile digest
  the user consented to.
- **Rule**: strengthen-only. `worktree < container < gvisor`. A save that lowers the stored tier
  is refused unless it is the user's own Settings action. A `.tervin/` file can never lower it.
- **Why**: FR-006 and Constitution III.

### 3. `launch_preview` returns `isolation_detail`

- **Where**: `LaunchPreview` in `crates/tervin-app/src/work.rs` and its mirror in `api.ts`.
- **Shape**: `isolation_detail: Option<IsolationDetail>`, `None` for the worktree tier, else
  `{ image, digest, network, agent_in_image, git, gate_note, level }`.
- **Also changes**: `IsolationOption.unmet` stops being the literal `"Phase 4"` and becomes
  `isolation::unmet(&probe, tier)`. `prepare_launch` takes a `&Probe`. `view.mounts` is derived
  from the one `Plan` the argv is built from.
- **Why**: FR-003 and SC-002. What is on screen before launch must be what runs.

### 4. `ThreadPlacement::Isolated` gains `tier`

- **Where**: `ThreadPlacement` in `crates/tervin-app/src/commands.rs`, on every command that
  returns a placement, and `api.ts`.
- **Shape**: `Isolated { worktree, tier: Isolation }`, set to `Worktree` where a Thread is given
  a worktree outside the board and to the launched tier in `work.rs`.
- **Why**: FR-005. The band, the Agents column and the inspector read one word from one field.
- **Note for the reviewer**: the enum derives `Serialize` only. T032's "a placement written
  before this field reads as `Worktree` (`#[serde(default)]`)" has nothing to act on in Rust. If
  a placement is persisted anywhere, it is by the UI, and that reader needs the default.

### 5. Board schema step: `project_isolation`

- **Where**: `crates/tervin-work/src/store.rs`. `SCHEMA_VERSION` is 5 today. This takes the
  next free number, which must be re-read at the time: other specs are landing steps.
- **Shape**: `project_isolation (project_root TEXT PRIMARY KEY, default_tier TEXT NOT NULL,
  image TEXT, image_source TEXT, consented_digest TEXT, extra_mounts TEXT NOT NULL,
  updated_at TEXT NOT NULL)`. A new table only: written into the `CREATE` batch and as one
  `Upgrade::Sql` step, per the rule above `UPGRADES` that a shipped step is never edited.
- **Upgrade from 5**: adds the table and touches no existing row.
- **Why**: FR-006. A default is per project root and has to survive a restart.

### 6. `finish_task_launch` takes the launched tier

- **Where**: `Board::finish_task_launch` in `crates/tervin-work/src/store.rs` and its caller in
  `work.rs`.
- **Today**: the `UPDATE` writes `wire(Isolation::Worktree)` whatever was launched.
- **Change**: a new `Isolation` parameter is written instead. No schema change: `tasks.isolation`
  exists.
- **Why**: without it a container launch is recorded on the Task as a worktree launch.

### 7. Keys added inside the sealed `intent` string

- **Where**: the three `serde_json::json!({"kind":"task_launch", ...})` sites in `attempt_launch`.
- **Change**: the `IsolationDetail` keys are added beside `"mounts"`.
- **Argument that the seal is unchanged**: `SealedRun.intent` is one string column. The seal is
  computed over that string as written. Adding keys changes the string for new rows and no
  column, no hash input list and no verification rule. A row written before the change still
  verifies, because its string is the one that was sealed. The reviewer is asked to confirm this
  against the seal's code and not against this paragraph.

### 8. Threats to attack

1. **A variable's value reaching argv, the preview or the Ledger.** `wrap` passes `-e NAME` and
   leaves the value on `LaunchConfig.env`. Two things do cross: the names themselves, and one
   constant assignment, `-e HOME=/home/agent`. Is a variable's name ever a secret?
2. **A `.tervin/` file lowering a tier or naming an image without consent.** `dockerfile` returns
   a digest. T037 must compare it with `consented_digest` before using anything from the file.
3. **The tier read as a gate.** No surface may say approved, gated or safe for a tier. A Claude
   Thread in a container has no hook, and `CONTAINER_GATE_NOTE` says it is observed.
4. **A stale observation shown as current.** `observe`'s answer is about one image id and the
   docker that ran it. The plan keeps it in memory per tier and image id. `wrap` starts the
   container from the image id, not the tag, so a tag that moved after the probe cannot change
   what runs. What still can go stale: docker itself being reconfigured while Tervin is open.
5. **A mount wider than the preview said.** `wrap` mounts exactly `Plan.mounts`, held by
   `nothing_is_mounted_that_the_plan_did_not_list`. The preview must be derived from the same
   `Plan` value and not recomposed.
6. **A container that outlives its Thread.** Observed here: killing the docker client with
   SIGKILL ended a container whose process reads stdin (`cat`) and did not end one whose process
   does not (`sleep 120` stayed `Up`). Every adapter stops its child by killing it. So T019 must
   set `Plan.name` on every launch and stop must run `docker kill <name>`, or a stopped Thread
   can leave an agent running with the worktree mounted. This is not built.
7. **A path with `:` in it.** `wrap` writes `-v host:guest[:ro]`. A worktree path never holds a
   colon. A config directory named by a profile is the user's text and could. T019 must move to
   `--mount` or refuse such a path before it mounts anything user-named.
8. **The container's user.** `Plan::for_worktree` runs as the worktree directory's owner. Under
   OrbStack a write by uid 501 inside reached the host as the user's file. On a Linux host with
   a different uid mapping this was not observed.

## Defaults assumed while the owner decides (T002 to T005, T007), and T001 as decided

| Task | Default built on |
|---|---|
| T001 Egress (decided by the owner 2026-11-15, not a default) | Open. `Network` has one arm, `Bridge`, and its sentence is "network: bridge, egress open". No allow-list exists and nothing claims one. |
| T002 Claude in a container | Allowed, drawn observed. The adapter installs no hook and the session carries `CONTAINER_GATE_NOTE` until a `can_use_tool` arrives. |
| T003 Runtime config directory | Not built here. `Plan::for_worktree` mounts the worktree and nothing else. The default for T019 is: only a directory the profile's own env names, never `~/.claude`. |
| T004 Git inside the container | None mounted. `wrap` adds no git directory. |
| T005 Where a tier's level lives | On the probe result: `Probe.container` and `Probe.gvisor`, held by `a_tier_that_is_not_supported_says_why`. Not in `Capabilities`. |
| T007 gVisor on macOS | Unmet, reading "runsc runtime not reported by docker". `docker info` here lists `runc` only. |

## Where the build differs from the plan, for the reviewer to rule on

- **Levels.** The plan says both levels are `Partial` from the probe. Built: `Unsupported` with
  the sentence for the two absences something answered about (docker not installed, `runsc` not
  listed), `Partial` for everything else. Neither is ever `Supported` or blank. `Partial` reads
  "works, with a caveat", which is wrong for a docker that is not there.
- **The Claude note.** FR-004's sentence ends "Use an ACP, Muse or Codex app-server profile".
  Built: "Use an ACP profile". No Muse adapter exists, and Codex app-server in a container was
  not observed.
- **`runsc` on the host.** T014 says to locate `runsc` through `binaries`. Not built: the runtime
  lives inside docker's VM on macOS, so a host binary would prove nothing. `docker info`'s
  runtime list is the only evidence read.
- **The image argument.** `wrap` ends `<image id> <agent> <profile args>`, not `<image tag>`.
- **`Plan.name`.** Not in the plan's `Plan`. Added because of threat 6.

## Findings

None yet. The review has not run.
