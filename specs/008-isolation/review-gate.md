# Review gate: Container and gVisor isolation

**Feature**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md), section "Review gate" |
**Written**: 2026-11-15 | **Blocks**: T019, T020, T032, T034, T036, T037

**Tree read**: branch `wave-1-review-gates` at `5fc74f1`. Every `file:line` below was read there
on 2026-11-15. Line numbers move daily in this tree; each is given with its symbol.

**Status of the review: not run.** The Codex call is refused to the session that wrote this
file. The owner runs it with `docs/superpowers/plans/2026-11-15-wave1-review-brief.txt`, which
covers this gate and those of specs 007 and 009. No `[REVIEW]` task may start until a verdict and
its findings are recorded at the end of this file and each finding is resolved. A finding that
needs an architectural change stops every `[REVIEW]` task.

## What changes and what does not

| Protected area | Touched? | Where |
|---|---|---|
| IPC command surface | Yes: two new commands (items 1, 2), two reshaped payloads (items 3, 4) | `generate_handler!` at `crates/tervin-app/src/lib.rs:1089` |
| SQLite schema | Yes: the board's, not `block-engine`'s (item 5) | `crates/tervin-work/src/store.rs:53` |
| A board store write | Yes (item 6) | `store.rs:1783-1830` |
| The ledger's seal | No. New keys inside the sealed `intent` string (item 7), with the argument that the seal does not move | `crates/block-engine/src/run.rs:349-431` |
| Rules engine policy, approvals, audit | No | No file under `crates/rules-engine/`. A container is not a gate (item 8, threat 3). |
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
T006 was answered on 2026-11-14: this machine runs the docker-backed tests. **The five below have
not been decided by the owner.** Each row is the default the plan and the built code rest on; an
answer that differs reopens the named tasks.

| Task | Question | Default built on | Reopens |
|---|---|---|---|
| T002 | Claude Code in a container: observed-only until a permission request arrives over stdio, or held back? | Allowed, drawn observed. The adapter installs no hook; the session carries `CONTAINER_GATE_NOTE` until a `can_use_tool` arrives. | T025 |
| T003 | Runtime config directory: mounted read-write, and may the default `~/.claude` be mounted? | `Plan::for_worktree` (`isolation.rs:158-178`) mounts the worktree and nothing else. For T019: only a directory the profile's own env names; never `~/.claude`. | T019's `Plan` |
| T004 | Git inside the container: the common git dir read-write, read-only, or a standalone clone? | None mounted. The preview row reads "git: not available inside the container; the repository's git directory is not mounted". | T019's `Plan` |
| T005 | Where a tier's level lives: a row in `Capabilities`, or on the probe? | On the probe: `Probe.container` and `Probe.gvisor` (`isolation.rs:257-258`), held by `a_tier_that_is_not_supported_says_why` (`isolation.rs:826`). Not in `Capabilities` (`crates/tervin-core/src/capability.rs:99-141`). | T014 |
| T007 | gVisor on macOS: ship the segment permanently unmet if Docker Desktop cannot register `runsc`? | Unmet, reading `RUNSC_NOT_REPORTED` (`isolation.rs:31`). `docker info` here lists `runc` only. | T030 |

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
    /// The last `observe` answer for this tier and image id, with when it was taken.
    pub observed: Vec<IsolationObservation>,
    pub defaults: Option<ProjectIsolation>,   // item 5's row, None before the first save
}

#[tauri::command]
pub async fn isolation_probe(
    state: State<'_, Arc<AppState>>,
    observe: bool,
) -> Result<IsolationStatus>
```

The project root is read from `state.project_root()`, as `launch_preview` does
(`work.rs:4052`), and not taken from the window. The earlier draft of this file listed the root
as an argument; the reviewer rules which.

**What it runs**, all on the blocking pool, through `binaries::locate` and
`run_briefly_for_status`: `docker info --format json` (`INFO_LIMIT`, 10 s, `isolation.rs:62`),
`docker image inspect --format {{.Id}} <tag>` (`INSPECT_LIMIT`, 5 s, `:65`), and
`docker run --rm --pull never --network none <image id> <agent> --version` (`RUN_LIMIT`, 30 s,
`:70`; argv at `:352-368`). With `observe: true`, one more container under the launch's own flags
(`observe`, 30 s). Worst case for one call: 10 + 5 + 30 + 30 = 75 s.

**What it never does**: pull an image (`--pull never` on both `run`s; `image inspect` reads the
local store), build one, or return `Supported` from the probe alone (`level`, `isolation.rs:291-305`).

**What a caller sees**: Settings and the preview's segments read one answer. `IsolationStatus`
crosses as JSON; `Probe` already derives `Serialize` (`isolation.rs:244`).

**What could go wrong**:

- *Agent name*: `probe(image, agent)` needs the agent's name inside the image. The plan does not
  say where `isolation_probe` gets it (the default profile's binary name is the obvious source).
- *An unhardened container on a probe*: the version read runs with docker's defaults: the
  image's own user (often root), default capabilities, writable root filesystem, no mount, no
  network. It is not the container a launch runs. If Settings calls `isolation_probe` when it
  opens, opening Settings starts a container. The plan does not say whether the probe runs at
  mount or on a press.
- *A leaked container*: `run_briefly_for_status` kills the client at the limit and does not stop
  the container. The version read has no `--name` (`isolation.rs:352-368`), and `observe` removes
  a timed-out container only when `plan.name` is set (`:466-469`). `Plan::for_worktree` leaves it
  `None` (`:176`).
- *`--entrypoint` is not set*, in `wrap` or the version read. An image with an `ENTRYPOINT`
  receives `<agent> --version` as arguments to its entrypoint, so `agent_in_image` is whatever the
  entrypoint printed, and a launch runs the entrypoint, not the agent the preview names.
- *Stale answers*: the plan keeps the last `Probe` and each `observe` result in `AppState`, in
  memory, per tier and image id. Docker reconfigured while Tervin is open is not detected.
- *Secrets*: none crosses. `Probe` holds paths, a server version, runtime names, a tag, an image
  id and one line of the agent's `--version` output.

**Tests**: in the tree, `a_docker_that_could_not_be_checked_is_never_reported_as_not_installed`,
`a_found_docker_whose_daemon_does_not_answer_says_to_start_it`,
`an_image_absent_locally_names_the_build_line_and_never_pulls`,
`gvisor_is_unmet_until_docker_lists_runsc`, `a_tier_that_is_not_supported_says_why`
(`isolation.rs:702-826`); `observing_a_tier_reports_supported_only_when_every_check_held`
(`crates/agent-runtime/tests/isolation_container.rs:90`). With T036: the binding tests
`ipc.registered.test.ts` and `exports.reachable.test.ts`, and T035's Settings dom tests. `probe`'s
version read has no automated test (research.md, "The version read").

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

**Rule, as the plan states it**: strengthen-only, `worktree < container < gvisor`. A save that
lowers the stored tier is refused unless it is the user's own Settings action. A `.tervin/` file
can never lower it.

**What a caller sees**: the saved row, read back.

**What could go wrong**:

- *The rule may be vacuous where it is enforced.* Every `invoke` comes from the window, and the
  only caller of this command is Settings, which the rule exempts. `.tervin/` files never reach
  this command: they are read in `prepare_launch` (T037). So "strengthen-only" constrains nothing
  at the store unless some other caller exists. The real rule is in T037: a `.tervin/` file may
  only raise the tier and may name an image only when its digest equals `consented_digest`.
- *Consent to what the user saw*: a digest sent by the window must be compared with the file's
  digest as `dockerfile()` reads it at save time, and the save refused if they differ. Taking the
  window's string unchecked records consent to bytes nobody verified; recomputing and storing
  the host's digest records consent to bytes the user may not have seen.
- *Consent binds the file, not the image.* The image a launch runs is whatever the tag points at
  (`tervin/<project-slug>`, built by the user from a pane, T040). Nothing binds that image id to
  the consented Dockerfile's bytes.
- *Mounts*: `extra_mounts` is user text. A host path holding `:` is split by `wrap`'s `-v`
  syntax (`isolation.rs:203-213`, marked `shortcut:`). A mount of the docker socket or of
  `~/.ssh` hands the container far more than a worktree. The plan names no refusal list.
- *Secrets*: none stored. No environment value is a column.

**Tests** (T033, with T034): `a_saved_default_tier_is_the_one_the_next_preview_preselects`,
`a_file_in_the_repository_cannot_lower_the_tier_the_user_set_and_the_preview_says_why`,
`an_image_named_by_an_unconsented_file_is_not_used`,
`consent_is_to_the_files_bytes_and_a_changed_file_needs_it_again`, in
`crates/tervin-app/tests/isolation_defaults.rs`.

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
+    /// `None` for the worktree tier. Composed from the one `Plan` the argv is built from.
+    pub isolation_detail: Option<IsolationDetail>,
     ...
 }

+#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
+pub struct IsolationDetail {
+    pub image: String,              // the tag the user named
+    pub digest: String,             // the image id the container starts from
+    pub network: String,            // Network::sentence(), "network: bridge, egress open"
+    pub agent_in_image: Option<String>,
+    pub git: String,                // T004's sentence
+    pub gate_note: Option<String>,  // CONTAINER_GATE_NOTE for a Claude profile
+    pub level: CapabilityLevel,     // observed with its time, or configured, not yet observed
+}
```

`ISOLATION_UNMET` and `ISOLATION_SEGMENT_UNMET` are deleted. `IsolationOption.unmet` becomes
`isolation::unmet(&probe, tier)`; the two refusals use the probe's sentence. `prepare_launch` takes
a `&Probe` read from `AppState`, never a fresh one, so a preview starts no container.
`attempt_launch` composes one `Plan`, derives `view.mounts` from `Plan.mounts`, and calls
`isolation::wrap(config, &plan)` after `with_port` and before `start`. `Plan.name` is set on every
launch (threat 6).

**What a caller sees**: the segments say what the probe saw. For a container tier the preview
names each mount with its mode, the image and its id, the network, the agent's version inside the
image, git, the gate note and the level. A worktree preview is unchanged and keeps "Direct host
access; no container mounts or container sandbox."

**What could go wrong**:

- *Honesty*: what is on screen before launch must be what runs (FR-003, SC-002). The preview and
  the argv must read one `Plan` value, not two compositions.
- *Stale preview*: the tier is in `LaunchDraft`, so a tier changed after the preview is
  `stale_preview` (`Launches::take`, `work.rs:3511-3513`). A probe that changes between preview
  and submit is not: the submit path must re-read it (T029 asks this for gVisor). An image whose
  tag moved does not change what runs, because `wrap` starts the container from the image id
  (`isolation.rs:235`).
- *Secrets*: `wrap` passes `-e NAME` for each non-empty `env` key plus the git identity, `PORT`
  and `TERVIN_PORT` (`isolation.rs:215-229`). A key is profile text from `agents.toml`. A key
  holding `=` (`"A=sk-..."`) would be an assignment in argv, and one beginning with `-` would be
  read by docker as a flag. Nothing validates the name.
- *Ordering with spec 007*: 007 T009 adds `effort` to the same draft and preview. Whichever lands
  second is rebased and its ticket claim re-read.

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
`a_worktree_launch_has_no_isolation_detail_and_keeps_its_direct_host_access_sentence`.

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
  Thread from before a restart. So T032's "a placement written before this field reads as
  `Worktree` (`#[serde(default)]`)" has nothing to act on; the sentence should go from the task.
- *Tests that destructure*: `crates/tervin-app/tests/thread_worktrees.rs:123`, `:821` and `:870`
  match `Isolated { worktree }` and stop compiling until they gain `..`.
- *Honesty*: the tier word must never read as approved, gated or safe (threat 3).

**Tests** (T031): `a_container_thread_reads_container_in_the_band_and_a_thread_with_no_placement_draws_nothing`,
`the_isolation_column_reads_the_threads_own_tier_and_not_recorded_without_one`,
`the_tier_word_comes_from_the_placements_own_field`.

### 5. Board schema step: `project_isolation` (T034)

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
is harmless. The reviewer rules which. `tasks.isolation` has no `CHECK` (`store.rs:151`, `:807`),
and none is proposed here, for the same reason.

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
- *Is the board the right file?* The defaults are per project root and survive a restart (FR-006).
  The board database is the only per-machine store with migrations; a file under
  `config_dir()` would avoid the schema step and the shared-file hazard and would need its own
  reader. The plan chose the board. The reviewer may weigh it.
- *Root spelling*: `project_key` canonicalises (`work.rs:1872-1877`). A root read another way is
  a second row for the same project.
- *Secrets*: no column holds an environment value. `extra_mounts` holds host paths.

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
`attempt_launch` actually wrapped. Pass the `Plan.tier` the argv was built from.

**Tests**: `a_container_launch_is_recorded_on_the_task_as_a_container_launch` (T020).

### 7. Keys added inside the sealed `intent` string (T019)

**Current**: three `serde_json::json!({"kind":"task_launch", ...})` sites in `attempt_launch`,
`work.rs:3866` (the closure used for the row's first value), `:3990` (success) and `:4019`
(failure), each with `"mounts": view.mounts`. Nothing parses that JSON back: the three writers are
the only non-test occurrences of `"task_launch"` with `"kind"` in `crates/` and `ui/src`.

**Proposed**: one key beside `"mounts"`, `"isolation_detail"`, holding the same serde value the
preview carries (item 3), and omitted for a worktree launch so a worktree row's string is what it
is today. The earlier draft said "the `IsolationDetail` keys"; one nested key makes "equal to the
preview, byte for byte" (T018) true by construction. The reviewer rules which.

**Argument that the seal is unchanged.** `Run::canonical` (`crates/block-engine/src/run.rs:349-431`)
is positional: it pushes `intent` as one NUL-terminated field (`:359`) between `actor.name` and
`cwd`. Adding keys changes the string for new rows and changes no column, no field order, no hash
input list and no verification rule. A row written before still verifies, because its stored
string is the one that was sealed. The one way a value could break the encoding is a NUL inside
it: `field_carrying_the_separator` (`run.rs:508-535`) refuses any row whose `intent` holds one
(`:514`), and `serde_json` writes U+0000 as the escape `\u0000`, so a JSON string never holds a
raw NUL. The reviewer is asked to confirm this against `run.rs` and not against this paragraph.

**What could go wrong**: an image tag, a mount path or an agent's `--version` line in the row.
None is an environment value. `agent_in_image` is text an image printed, which a hostile image
controls; it is recorded, not executed.

**Tests**: `the_ledger_row_records_the_same_detail_the_preview_showed`,
`no_environment_value_reaches_the_preview_or_the_ledger_row` (T018); in the tree,
`a_row_carrying_neither_of_phase_threes_fields_seals_as_it_did_before_they_existed`
(`run.rs:869`) and `a_ledger_written_before_these_columns_existed_still_verifies`
(`crates/block-engine/src/store.rs:3251`).

### 8. Threats to attack

1. **A variable's value reaching argv, the preview or the Ledger.** `wrap` passes `-e NAME` and
   leaves the value on `LaunchConfig.env` (`isolation.rs:215-229`). What crosses: the names, and
   one constant assignment, `-e HOME=/home/agent`. Inputs to try: an env key holding `=`; a key
   beginning with `-`; an empty value (a removal, `:221-224`).
2. **A `.tervin/` file lowering a tier or naming an image without consent.** `dockerfile()`
   returns a digest. T037 must compare it with `consented_digest` before using anything from the
   file, and never go below the user's tier.
3. **The tier read as a gate.** No surface may say approved, gated or safe for a tier. A Claude
   Thread in a container has no hook; `CONTAINER_GATE_NOTE` says it is observed.
4. **A stale observation shown as current.** `observe`'s answer is about one image id and the
   docker that ran it, kept in memory per tier and image id. Docker reconfigured while Tervin is
   open is not detected.
5. **A mount wider than the preview said.** `wrap` mounts exactly `Plan.mounts`
   (`nothing_is_mounted_that_the_plan_did_not_list`). The preview must be derived from that value.
6. **A container that outlives its Thread.** Observed here: killing the docker client with
   SIGKILL ended a container whose process reads stdin (`cat`) and did not end one whose process
   does not (`sleep 120` stayed `Up`). Every adapter stops its child by killing it (for ACP,
   `kill_on_drop`, `crates/agent-runtime/src/acp/mod.rs:304-305`). So T019 must set `Plan.name`
   on every launch and stop must run `docker kill <name>`, or a stopped Thread can leave an agent
   running with the worktree mounted. Not built.
7. **A path with `:` in it.** `wrap` writes `-v host:guest[:ro]` (`isolation.rs:203-213`). A
   worktree path never holds a colon; a profile-named config directory or an `extra_mounts`
   entry is user text and could. T019 must move to `--mount` or refuse such a path.
8. **The container's user.** `Plan::for_worktree` runs as the worktree directory's owner
   (`isolation.rs:166-175`). Under OrbStack a write by uid 501 reached the host as the user's
   file. A Linux host with a different uid mapping was not observed.
9. **The entrypoint.** Neither `wrap` nor the version read sets `--entrypoint`, so an image's
   `ENTRYPOINT` runs instead of the agent named in the preview, and decides what `--version`
   prints.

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

## Findings and resolutions

None recorded. The review has not run. One finding was observed before it and is carried as
threat 6: a killed docker client leaves running a container whose process ignores stdin.

| # | Finding | Severity | Resolution | Task affected |
|---|---|---|---|---|
| | | | | |
