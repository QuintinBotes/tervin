# Implementation Plan: Container and gVisor isolation

**Branch**: `008-isolation` | **Date**: 2026-11-14 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/008-isolation/spec.md`, reconciled with the tree in
[research.md](research.md).

## Summary

A Task can be launched inside a container. One new module, `crates/agent-runtime/src/isolation.rs`,
does three things: it asks docker what it has (`probe`), it rewrites a `LaunchConfig` so the docker
client is the program and the agent is its last argument (`wrap`), and it runs one short container
to see whether the hardening holds (`observe`). The launch preview's segments stop saying
"Phase 4" and say what the probe saw. The Ledger row records what the preview showed.

Nothing here is built. The tier vocabulary, the refusal, the mounts line in the preview and the
`"mounts"` key in the Ledger row exist (research R1); every story is new work on top of them.

The wrapper needs no adapter change except one (research R3): Claude's hook is a host path, so a
containerised Claude Thread launches without it and is drawn observed until a permission request
arrives over stdio.

A tier is `Supported` only after `observe` saw a container start, write inside its mount, fail to
write outside it, and hold no capabilities. Before that it is `Partial` with the probe's note.
A sandbox is not a gate: Tervin Rules still answer what the agent asks, and no surface draws the
tier as an approval.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript and React 19 for the UI.

**Primary Dependencies**: none new. `tokio::process`, `serde_json`, `tervin_core::binaries`.
Docker is a CLI and its JSON output (FR-007); no docker crate. Round 4: `agent-runtime` gains a
direct `libc` edge under `cfg(unix)` for `proc_pidinfo`, `proc_pidpath` and `kill`, at the version
`terminal-core` and `tervin-app` already use, so no crate is added to the lock file.

**Storage**: **pending the owner (round 1; `architecture-decision.md` A3).** Either one new
table, `project_isolation`, in the board store (`crates/tervin-work/src/store.rs`), taking the
next free `SCHEMA_VERSION` (5 today) when it lands, or a configuration file,
`config_dir()/isolation.toml`, with no schema step; the recommendation is the file, because a
schema step makes every other build on the machine refuse the board. The block-engine schema and
the Ledger's seal are not touched: the new facts are one nested key inside the existing sealed
`intent` string.

**Testing**: `cargo test --workspace --no-fail-fast` and `pnpm exec vitest run --maxWorkers=4`.
Container tests drive a real `docker` and return early, naming what was absent, when
`binaries::locate("docker")` does not resolve, `docker info` does not answer, or the image is not
present locally. No test pulls an image.

**Target Platform**: macOS. Docker Desktop for Mac with a Linux engine is assumed and is not
installed on the planning machine.

**Project Type**: desktop app (Tauri host, Rust crates, React UI).

**Constraints**: honesty rule; no value of any environment variable in argv, the preview or the
Ledger; `--pull never` on every `docker run`; a `.tervin/Dockerfile` is read and never built by
Tervin; Tervin Rules gate, the container does not.

**Scale/Scope**: one new module (est. 500 to 700 lines with unit tests), three new integration
test files, edits to about 8 Rust files, about 8 UI files and 3 documents.

## What cannot be verified on a machine without docker

Docker is absent from the planning machine (research R2.1). There, and on any contributor's
machine without it:

- every test in `isolation_container.rs`, `isolation_gate.rs` and the docker half of
  `isolation_defaults.rs` returns early and proves nothing;
- no tier is ever `Supported`; both stay `Partial`, which is the correct reading;
- the probe's parser is tested against a `docker info` reply that somebody captured elsewhere, so
  the capture (T012) is a prerequisite and may not be written by hand;
- SC-001, SC-003 and SC-005 are unobserved. The tasks write that into `docs/superpowers/TODO.md`
  rather than leaving it to be found.

What is verifiable with no docker: the argv `wrap` produces, the absence of values in it, the
sentences for `NotInstalled` and `Unproven`, the refusal when the probe says no, the Claude
adapter leaving out `--settings`, the tier word in the UI, the defaults table, the Dockerfile
member under the no-write guard.

gVisor has a second gap: `runsc` is a Linux runtime, and whether Docker Desktop for Mac can
register it was not tested (research R5). On macOS the gVisor segment may never become available.
That is an owner question (Q7), not something this plan works around.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | `Supported` needs `observe`; "docker found" and "image set" are `Partial` with a note. `Unproven` is "could not check", never "not installed". A stopped daemon is "docker client exited", never "agent exited". Claude in a container is "observed". |
| II Real-thing testing | Pass with a stated gap | Real docker, real container, real ACP peer over the container's stdio. Returns early without docker. See the section above for what that leaves unobserved. |
| III Consent | Pass | Only named variables cross, by name. `--pull never`. A `.tervin/Dockerfile` proposes and the user consents to its bytes by digest. "Build image" fills a pane and sends no carriage return. |
| IV Gate integrity | Pass with required review; two findings wait on the owner | T017 writes `review-gate.md` and requests an adversarial Codex review before any `[REVIEW]` task: two new IPC commands, two reshaped IPC payloads, one board schema step or a configuration file (A3), one board store write. Round 1 corrected the inventory: the Claude adapter omits its native approval bridge for a container launch (`claude/mod.rs:498`, built with T025), which is an approvals change and is now listed. Rules, audit, the seal and the shell hooks are not changed. Round 1 ruled two findings architectural (A1, A2), which stops the tasks they touch until the owner decides. |
| V Out-of-process | Pass | The agent stays a child over stdio; docker is one more process in front of it. |
| VI Host neutrality | Pass | The wrapper knows no runtime. The one runtime-specific fact (Claude's hook) stays in `claude/mod.rs`. |
| VII One list | Pass | One probe composes every sentence (segment, modal, Settings). One field carries the tier word. The UI's second copy of the refusal sentence (`LaunchModal.tsx:209`) is deleted. |
| VIII Smallest change | Pass | No new crate or dependency. Reuses `binaries::locate`, `run_briefly_for_status`, `IsolationOption.unmet`, the existing `mounts` vector and `intent` JSON, `Segmented`'s unmet face. |

## Spec claims checked against the tree

Full table in [research.md](research.md) R1 and R2. The ones that change the plan:

1. Docker is not installed here; the spec says it is.
2. `finish_task_launch` (`crates/tervin-work/src/store.rs:1815-1816`) writes `Isolation::Worktree`
   whatever was launched. T020 passes the tier through.
3. FR-010's "capability rows" have no home in `Capabilities`. Default: the two levels live on the
   probe result (Q5).
4. FR-002's probe observes a version, not containment. `observe` is added (research R4).
5. Four more changes need review than the spec marks: `LaunchPreview` and `ThreadPlacement`
   reshapes, a defaults read, and item 2.
6. No Muse adapter exists. Muse tasks wait on spec 003.
7. `LaunchModal.tsx:209` is a second copy of the refusal sentence.
8. Claude's `launched_version` would start a container per launch; it is skipped for a
   containerised launch and the probe's version is used.
9. Line numbers drifted throughout (research R2.9).

## Story status

| Story | Status | Evidence |
|---|---|---|
| US1 Launch in a container | Unbuilt. Vocabulary, preview field, mounts line and Ledger `"mounts"` key exist. | `work.rs:3383, 3432, 3755-3765, 3829`; refusal at `:3671, 3824` |
| US2 The gate crosses or says not | Unbuilt. The stdio gates it relies on exist for ACP and Codex app-server; Muse is absent. | `acp/mod.rs`, `codex/app_server.rs`, `claude/mod.rs:449-455` |
| US3 gVisor only when observed | Unbuilt. | no probe anywhere |
| US4 Defaults per project | Unbuilt. Settings draws an absence. | `useSettings.ts:119-122`; `store.rs:53` |
| US5 Image from `.tervin/Dockerfile` | Unbuilt. | `workspace_dir.rs:128-134` |
| US6 One tier word | Unbuilt. | `commands.rs:3810-3815` |

TODO.md:332 "Mounts recorded in the Ledger row" is already true for the worktree tier and needs
only the container detail added.

## Design

### `crates/agent-runtime/src/isolation.rs`

```text
Plan   { tier, docker: PathBuf, image, digest, mounts: Vec<Mount>, network, agent, uid, gid }
Mount  { host, guest, mode: Ro | Rw }
Probe  { docker: Located, daemon: Option<Daemon>, runtimes: Vec<String>,
         image: Option<Image>, agent_in_image: Option<String>,
         container: CapabilityLevel, gvisor: CapabilityLevel, checked_at }

parse_info(&[u8]) -> Option<Daemon + runtimes>      pure, tested on a captured reply
unmet(&Probe, Isolation) -> Option<String>           pure: the one sentence per tier
wrap(LaunchConfig, &Plan) -> LaunchConfig            pure: argv only
probe(image: Option<&str>, agent: Option<&str>) -> Probe      runs docker, bounded
observe(&Plan, scratch: &Path) -> CapabilityLevel    runs one container, research R4
```

`wrap` sets `binary` to docker's path, sets `isolation` on the config, and makes `extra_args`:
`run --rm -i [--runtime=runsc] --user U:G --cap-drop ALL --security-opt no-new-privileges
--read-only --tmpfs /tmp --tmpfs <home> --pids-limit N --pull never -v ... -e NAME ... -w <cwd>
<image> <agent> <profile args>`. `-e NAME` is emitted for the four git identity names, `PORT`,
`TERVIN_PORT` and each key of `config.env` whose value is not empty. An empty value is a removal
and emits nothing. `env` is left on the config so the client inherits it.

Round 1 changes to this module (amendments 4, 5, 6 and 8 above; T045 to T049): `--entrypoint
<agent>` before the image id, and `<image id> <profile args>` after it; `--mount
type=bind,...` in place of `-v`, with a refusal for a path it cannot carry exactly; `Plan` gains
`name` and `labels` (round 1 found `Plan.name` already built, `isolation.rs:176`, and never set),
and, when A2 is decided, the destination; the version read is `wrap` of a Plan with no mount and
`--network none`; `observe` returns an observation `{ level, observed_at, check, image_id, agent,
daemon_id }` and checks the owner of what it wrote; every docker call runs under one deadline.

`LaunchConfig` gains `#[serde(default)] pub isolation: Isolation` (`Worktree` by default). The
Claude adapter reads it: no hook gate, no `--settings`, no `launched_version` run, and the
FR-004 note on the session until a `can_use_tool` arrives.

### Defaults this plan builds while the owner decides

- **Git inside the container (Decision 4)**: nothing extra is mounted. The agent's edits land in
  the worktree; git inside the container does not find a repository; the preview has a row that
  says so. This exposes the least and needs no new code.
- **Runtime config directory (Decision 3)**: **decided by the owner on 2026-11-16 (T003)**: only
  a dedicated config directory the profile names, never the person's home, `~/.claude` or a
  shared account directory. The variable list is closed (`CLAUDE_CONFIG_DIR`), so while Claude is
  held back nothing mounts a config directory; sign-in reaches a container only as a variable
  passed by name.
- **Egress (Decision 1)**: docker's default bridge, named "network: bridge, egress open".
- **Claude (Decision 2)**: **decided by the owner on 2026-11-16 (T002)**: held back. Container is
  not offered for a Claude profile until a real Claude in a container has been observed asking for
  permission through Tervin.

Round 1 recorded two warnings: the Claude default was unsafe to build on while the permission
bridge and Stop behaviour were unverified, and the config-directory default was unsafe as a
confinement claim (`CLAUDE_CONFIG_DIR=/` was still "a directory the profile names"). Round 2 found
T019 still building on both; the owner's decisions replace both defaults, and the rules are in
`architecture-decision.md`, "T002 and T003 as decided".

### What the UI reads

`LaunchPreview.isolation_options[].unmet` carries the probe's sentence. `LaunchPreview` gains
`isolation_detail: Option<IsolationDetail>` (`image`, `digest`, `network`, `agent_in_image`,
`git`, `gate_note`, `level`), `None` for the worktree tier. `ThreadPlacement::Isolated` gains
`tier`. Settings reads one command, `isolation_probe`, which returns the probe and the stored
defaults together, and writes through `isolation_defaults_save`.

## Review gate

`specs/008-isolation/review-gate.md` (T017) covers, in one document:

1. `isolation_probe` (new IPC): arguments, what it runs, its time bounds, that it never pulls.
2. `isolation_defaults_save` (new IPC) and the strengthen-only rule.
3. `launch_preview`'s return type gaining `isolation_detail`.
4. `ThreadPlacement::Isolated` gaining `tier`, on every command that returns a placement.
5. Board schema step: `project_isolation`, its columns, its upgrade from 5.
6. `finish_task_launch` taking the tier instead of writing `Worktree`.
7. The `intent` keys added beside `"mounts"`, with the argument that the seal is unchanged.
8. Threats the reviewer is asked to attack: a variable's value reaching argv or the Ledger; a
   `.tervin/` file lowering a tier or naming an image without consent; the tier being read as a
   gate anywhere; a stale observation being shown as current; a mount wider than the preview said.

A finding that needs an architectural change stops the `[REVIEW]` tasks. Every task not marked
`[REVIEW]` needs no review and proceeds meanwhile.

### Round 1 amendments (2026-11-15)

Round 1 returned NO-GO (`docs/superpowers/plans/2026-11-15-wave1-review-round1.md`). It ruled
two findings architectural, container lifecycle ownership and binding every docker call to one
destination; they are written up with the storage choice in
[architecture-decision.md](architecture-decision.md) as owner questions A1, A2 and A3, and the
tasks that depend on them are `[BLOCKED: owner, architecture-decision.md]`. Everything else
stays inside the existing architecture and is now the design:

1. **The complete Plan is retained.** `preview_launch` composes the `Plan` and stores it in
   `PreparedLaunch` before returning the preview; the preview's mounts and detail, the argv, the
   Task's tier, the placement's tier and the Ledger's `isolation_detail` are all derived from it.
   A submit-time check (tier still offered, image id still present, destination unchanged) may
   refuse it and never replaces it. `uid:gid` come from the repository's owner, and the worktree
   `attempt_launch` creates is checked against them.
2. **The probe has a closed action.** `Read` starts no container and is what Settings sends on
   mount; `CheckImage { profile_id }` runs the version read and `observe` for that profile's
   agent, on a press only. The project is always `project_key(&state.project_root())`.
3. **The strengthen-only rule lives in launch preparation**, not the store: the person's modal
   choice wins; otherwise the highest of the Task's tier, the saved default and a consented
   `.tervin/` proposal. Consent is re-read and compared at save and at launch. The chosen image is
   pinned by id and read back with the label the build line writes ("labelled", never "built
   from").
4. **Every container obeys an entrypoint contract and every mount is passed exactly.**
   `--entrypoint` on the launch, the version read and `observe`; the version read runs under the
   launch's hardening with `--network none`; mounts go through `--mount`, refusing a path docker
   cannot be given exactly; a mount that reaches past a worktree is named in the preview.
5. **Bounds are real.** One deadline per probe call, covering the lookup (`locate_cached`, from
   spec 009), each docker call (`run_briefly_bounded`, from spec 009) and a reserved removal
   bound. The two short containers are named, labelled and removed inside it.
6. **Evidence is dated and attributed.** Each observation records when it returned, which check
   ran and against which docker; the preview shows "observed at HH:MM" and never the preview's own
   time; an observation for another daemon, image or agent does not count.
7. **The agent's environment is not the docker client's.** A container launch refuses a profile
   env name that is not a variable name, and any `DOCKER_` variable; none is forwarded. Which
   daemon the client talks to is A2.
8. **`observe` checks ownership.** The file it writes inside the mount must reach the host owned by
   the Plan's `uid:gid`, or the level stays `Partial` saying whose it was.

### Round 2 amendments (2026-11-16)

Round 2 returned NO-GO (`docs/superpowers/plans/2026-11-16-wave1-review-round2.md`), including
the three decided designs, and the owner then decided A2's locality contract, T002 and T003.
`review-gate.md`'s "Round 2 findings and answers" maps each finding to one of these:

1. **A1 is completed for a launch whose removal fails.** A distinct outcome,
   `container_unconfirmed`, carries the container's identity; the checkout, branch and Task claim
   are kept; a reaper on `AppState` owns the removal, retries it and then does the deferred
   cleanup; a dropped launch future hands its container to that reaper; no fallback or fresh
   launch runs until removal is confirmed; the app-server stops discarding `shutdown_and_wait`'s
   errors; and `reaped` means the client reaped and the container cleaned
   (`architecture-decision.md`, "A1 as decided").
2. **A2 claims a local socket and nothing more.** Docker's own default socket is resolved once and
   pinned, any other socket a profile names is refused, and every surface says "local socket;
   where its daemon runs is not checked" (`architecture-decision.md`, "A2 as decided").
3. **A3's writer serialises its saves and keeps missing apart from unreadable**: a process-wide
   lock, a temporary name with a UUID that is never removed as a leftover, and unusable defaults
   that refuse a launch with no tier chosen rather than read as Worktree.
4. **The Plan keeps the guest working directory.** Host paths are canonical before the preview,
   `-w` is written from `Plan.workdir`, and a mapping that changed by submit is refused.
5. **The probe's lookup is bounded by its deadline**, answering "could not check while PATH
   discovery is in flight" instead of waiting on `LOGIN_PATH`.
6. **T002 and T003 as decided.** Claude profiles are not offered a container; no config directory
   is mounted while that holds; T003's refusal rule is written for the change that lifts it.
7. **Order.** T045 to T051 land before T019 enables container launches, and T019, T020 and T032
   land in one commit; 007's catalogue check and this Plan check both stay in `attempt_launch`,
   with a combined test in whichever lands second.

### Round 3 amendments (2026-11-16)

Round 3 returned NO-GO (`docs/superpowers/plans/2026-11-16-wave1-review-round3.md`), including the
decided and completed designs, and kept the owner's choices. `review-gate.md`'s "Round 3 findings
and answers" maps each finding to one of these:

1. **The guard owns the docker client as well as the container** (A1 part 6). Until hand-over the
   launch guard holds the client's stop sender and its `Reaped` observation; dropped, it hands
   both and the container's identity to the reaper on `AppState`, which stops the client, waits
   for it to be reaped, then removes the container on the pinned socket, and records success only
   when both were observed.
2. **A durable record and a quarantine** (A1 part 7). One record per container launch in
   `config_dir()/containers/`, written before the client is spawned and removed only after a
   confirmed cleanup; read before any release path can run and by each release path when it runs;
   a recorded Task is not approved, its checkout not retired and its claim not released until
   removal is confirmed on the recorded socket. Unreadable records quarantine; a client that
   outlived a crash is found by its container name and stopped before removal. (**Round 4**
   replaced "found by its container name" with the client's recorded identity, and limited
   "until removal is confirmed" to the container's cleanup: what then happens to the Task follows
   the record's outcome. Both are in "Round 4 amendments" below.)
3. **The Claude hold reads the adapters' own ids**: `claude-code` and `claude-code-acp`, whatever
   the binary is named, through one function in `agent_runtime::isolation`.
4. **T003's refusals reach every mount**: no mount source may equal, lie under or contain
   `~/.claude`, `~/.claude.json` or a directory a profile names by `CLAUDE_CONFIG_DIR`, by either
   spelling. A home-directory mount moves from named to refused.
5. **Docker answers which selector wins.** Both `DOCKER_HOST` and `DOCKER_CONTEXT` set is refused,
   because docker's documentation and the installed CLI disagree (observed); otherwise the
   endpoint is what `docker context inspect` with no name reports.
6. **Wording.** The T003 preview names the mode-bit check and says ACLs are not read; the last
   locality sentence (D:384) is withdrawn.
7. **The probe's lookup** takes spec 009's round 3 `locate_cached`, which bounds the whole lookup
   and answers "could not check in time".

### Round 4 amendments (2026-11-16)

Round 4 returned NO-GO (`docs/superpowers/plans/2026-11-16-wave1-review-round4.md`) for exactly two
recovery defects, and closed every round 3 row. The coordinating session, which holds the
architecture decisions, decided both designs. `review-gate.md`'s "Round 4 findings and answers"
maps each finding to one of these:

1. **The client is signalled only by the identity the kernel reports for it** (A1 part 8). Once
   the docker client is spawned, and before the adapter does anything else with it,
   `isolation::record_client` writes its pid, its start time (`proc_pidinfo`, `PROC_PIDTBSDINFO`)
   and its executable path (`proc_pidpath`) into the launch's record; a later client of the same
   record (a Codex exec turn) is preceded by clearing the last one. After a restart, a process is
   signalled only when all three still match, read again immediately before the signal; a gone,
   reissued or exited pid is not signalled; anything ambiguous or unreadable, a record without the
   identity included, is not signalled and the Task stays quarantined, saying why. Command-line
   text is never read. The window between the last read and the signal is written with its
   residuals, and a process whose arguments carry the container name is a negative test.
2. **Recovery cleans the container; the record's outcome decides the Task** (A1 part 9).
   `attempt_launch` writes `launched` into the record after recording a successful launch and
   `failed` first when a launch fails. After a confirmed cleanup, `launched` keeps the checkout,
   branch, claim and port for the existing verdict paths; `failed` takes the failed-launch
   retirement, the only automatic one; no outcome is uncertain, keeps everything, and leaves the
   record as the Task's mark for the person. The in-process reaper follows the same field.

### Code review round 2 amendments (2026-11-16)

The code review's round 2 (`docs/superpowers/plans/2026-11-16-wave1-code-review-round2.md`)
closed round 1's six findings and found two more. The coordinating session decided both:

1. **N1: a container session is offered no Tervin-hosted file methods**, as round 1 decided for
   terminals. `fs/read_text_file` and `fs/write_text_file` are refused before Tervin Rules and
   any filesystem call, with the reason, and a session on the host keeps them unchanged. A writer
   confined by descriptor is a new design with its own review (T053, for the owner).
2. **N2: container records are read, listed and removed inside the records directory opened by
   descriptor**, `O_NOFOLLOW | O_DIRECTORY` below the configuration directory, then `openat`,
   `fdopendir` and `unlinkat` relative to it (`paths::CheckedDir`), as they were already
   written. A linked records directory is refused rather than followed, by Stop's removal and
   the failed-stop handoff's read as by the listing.

## Open questions

Each is a `[BLOCKED: owner]` task in tasks.md with the default above.

- **Q1** (Decision 1, NEEDS CLARIFICATION) Open egress named everywhere, or a squid allow-list
  before Container is offered? Default: open, named.
- **Q2** (Decision 2) Claude in a container as observed-only, or held back? **Decided
  2026-11-16 (T002): held back** until a real Claude in a container has been observed asking for
  permission through Tervin.
- **Q3** (Decision 3) Config directory read-write, and may the default `~/.claude` be mounted?
  **Decided 2026-11-16 (T003)**: only a dedicated directory the profile names; never the home
  directory, `~/.claude` or a shared account directory.
- **Q4** (Decision 4, NEEDS CLARIFICATION, twice in the spec) Common git dir read-write,
  read-only, or a standalone clone? Default: none mounted, said in the preview.
- **Q5** Where the tier's `CapabilityLevel` lives. Default: on the probe result, with its own
  test, not in `Capabilities`.
- **Q6** Docker is not installed on this machine. Which machine runs the docker-backed tests and
  captures the `docker info` reply? Default: build, return early, record as unverified.
- **Q7** gVisor on macOS: if Docker Desktop cannot register `runsc`, does the segment ship as
  permanently unmet on this platform? Default: yes, with the sentence D:503 gives.
- **A1, A2, A3** (round 1, in [architecture-decision.md](architecture-decision.md)): who owns a
  container's life; which docker every call talks to; the board or a configuration file.
  **Decided 2026-11-16**: the session owns it, one pinned socket with the narrower locality
  contract, and the file; completed after rounds 2, 3 and 4 in that document.

## Project Structure

### Documentation (this feature)

```text
specs/008-isolation/
├── spec.md
├── plan.md           # this file
├── research.md       # what the tree holds today
├── tasks.md
├── review-gate.md    # written by T017, before any [REVIEW] task
└── architecture-decision.md   # round 1: A1, A2, A3 for the owner
```

### Source Code (repository root)

```text
crates/tervin-core/src/work.rs            # edit: Isolation doc comment and test name; Default
crates/agent-runtime/
├── src/isolation.rs                      # NEW
├── src/lib.rs                            # edit: pub mod isolation
├── src/runtime.rs                        # edit: LaunchConfig.isolation
├── src/claude/mod.rs                     # edit: no hook in a container; FR-004 note
├── tests/isolation_container.rs          # NEW, real docker
├── tests/isolation_gate.rs               # NEW, real docker and python3
└── tests/fixtures/docker_info.json       # NEW, captured, never hand-written
crates/block-engine/src/workspace_dir.rs  # edit: Member::Dockerfile
crates/tervin-work/src/store.rs           # edit [REVIEW]: project_isolation; finish_task_launch
crates/tervin-app/
├── src/work.rs                           # edit [REVIEW]: probe sentences, detail, wrap, intent
├── src/commands.rs                       # edit [REVIEW]: ThreadPlacement.tier
├── src/lib.rs                            # edit [REVIEW]: two commands in generate_handler!
├── tests/task_launch.rs                  # edit: the Phase 4 assertion moves
└── tests/isolation_defaults.rs           # NEW
ui/src/lib/api.ts, strings.ts, placement.ts
ui/src/components/LaunchModal.tsx
ui/src/shell/StatusBar.tsx
ui/src/surfaces/agents/useAgents.ts
ui/src/surfaces/settings/                 # the Isolation defaults panel replaces the absence
docs/ARCHITECTURE.md                      # names isolation.rs; :194-198 and :352 stop saying refused
docs/isolation/Dockerfile.example         # NEW, written from scratch
docs/superpowers/TODO.md                  # :330-335
```

**Structure Decision**: the wrapper lives in `agent-runtime` beside `LaunchConfig`, because it is
a transformation of one. The probe lives with it so the sentences and the argv come from one
module. `tervin-app` composes; it does not know docker's flags.

## Consistency tests each change is bound by

| Change | Test | What moves in the same commit |
|---|---|---|
| `agent-runtime/src/isolation.rs` | `ui/src/lib/docs.cratemap.test.ts` | `docs/ARCHITECTURE.md` names the module |
| `isolation_probe`, `isolation_defaults_save` | `ui/src/lib/ipc.registered.test.ts` | an `invoke()` caller in `ui/src/lib/api.ts` |
| the two `api.ts` exports | `ui/src/lib/exports.reachable.test.ts` | the Settings hook that calls them |
| Settings panel replaces an absence | `settings.nav.dom.test.tsx`, `settings.chrome.dom.test.tsx`, `settings.macos.dom.test.tsx`, `empty.dom.test.tsx` | their tables |
| a test name cited in a document | `ui/src/lib/docs.evidence.test.ts` | the test exists under that name |
| `Member::Dockerfile` | `no_route_here_writes_or_runs_anything` (`workspace_dir.rs:1785`) | nothing; it must stay green |
| the refusal sentence goes | `a_stale_task_cannot_start_...` (`task_launch.rs:400`) | the test is rewritten in the same commit |

The surface count does not change, so `docs.claudemd.test.ts` and `docs.readme.test.ts` are not
bound.

## Complexity Tracking

No violations to justify.
