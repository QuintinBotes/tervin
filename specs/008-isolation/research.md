# Research: Container and gVisor isolation, against the tree on 2026-11-14

Branch `v3-p4-models`, working tree with about 100 uncommitted paths. Line numbers are as read on
2026-11-14 and will move; a builder re-reads by symbol before editing.

## R1 What exists

| Thing | Where | State |
|---|---|---|
| `Isolation { Worktree, Container, Gvisor }` | `crates/tervin-core/src/work.rs:166-174` | Built. Doc comment `:154-163` and test `isolation_names_container_and_gvisor_without_a_launch_route` (`:348`) both say there is no launch route. |
| A Task stores a tier | `crates/tervin-work/src/store.rs:151`, `model.rs:155` | Built. No schema change needed to store one. |
| `LaunchDraft.isolation`, `LaunchPreview.isolation`, `IsolationOption { value, label, unmet }` | `crates/tervin-app/src/work.rs:3383, 3410-3414, 3426, 3435` | Built. |
| The refusal | `work.rs:3355-3356` (`ISOLATION_UNMET`), `:3363` (`ISOLATION_SEGMENT_UNMET = "Phase 4"`), preview `:3671-3672`, options `:3766`, submit `:3824-3825` | Built, and this spec replaces it. |
| The same sentence, typed a second time in the UI | `ui/src/components/LaunchModal.tsx:209` | A literal, not read from the preview. Two copies of one sentence. |
| The test that holds the refusal | `crates/tervin-app/tests/task_launch.rs:400-408` | Asserts `"Phase 4"` on both segments and on `cost_basis`. The `cost_basis` half belongs to spec 009 and stays. |
| Mounts in the preview and the Ledger row | `work.rs:3432` (field), `:3755-3765` (composed), `:3829, 3953, 3982` (`intent` JSON `"mounts"`), `LaunchModal.tsx:220` | Built for the worktree tier. TODO.md:332 "Mounts recorded in the Ledger row" is done for the only tier that launches. |
| `LaunchConfig` seam | `crates/agent-runtime/src/runtime.rs:223-266`, `with_port` `:316-323` | Built. `Serialize, Deserialize`, no `Default`. |
| Launch call site | `work.rs:3940-3949` (`binary`, `extra_args`, `with_port`, `start`) | Built. |
| Adapters put `extra_args` first | `claude/mod.rs:404`, `acp/mod.rs:284`, `codex/app_server.rs:391`, `codex/runtime.rs:626` | Built. A wrapper that ends `extra_args` with `<image> <agent> <profile args>` gets the adapter's own arguments after it. |
| Claude's hook `--settings` | `claude/mod.rs:449-455`, gate start `:339`, version probe `:217-232` and `:477-478` | Built. `launched_version` runs `<program> <extra_args> --version` before every launch, which under a wrapper is one extra container start. |
| `native_permission_bridge` Partial until observed | `claude/mod.rs:261-278, 987-989` | Built. |
| `Located` with `Unproven` | `crates/tervin-core/src/binaries.rs:87-98`, `locate` `:232`, `run_briefly_for_status` `:529` | Built. `run_briefly_for_status` sends stderr to null, so a probe built on it gets a status and stdout, not the client's stderr. |
| `ThreadPlacement` | `crates/tervin-app/src/commands.rs:3810-3815`; board launch builds `Isolated` at `work.rs:4081` | Two arms, no tier. |
| Readers of the tier word | `ui/src/shell/StatusBar.tsx:212-226`, `ui/src/surfaces/agents/useAgents.ts:563-569`, `ui/src/lib/placement.ts`, `ui/src/lib/strings.ts:801-808` | Read `placement.kind` only. |
| Settings, Isolation defaults | `ui/src/surfaces/settings/useSettings.ts:119-122`, `strings.ts:1652-1654` | A nav row whose body is `unbuilt(...)`. Three tests list the row: `settings.nav.dom.test.tsx`, `settings.chrome.dom.test.tsx:55`, `settings.macos.dom.test.tsx:48`. |
| `.tervin/` members | `crates/block-engine/src/workspace_dir.rs:128-134`; guard test `:1785` | Five arms, no Dockerfile. |
| Board schema | `crates/tervin-work/src/store.rs:53` (`SCHEMA_VERSION = 5`) | No `project_isolation` table. |
| IPC | `crates/tervin-app/src/lib.rs:1089` (`generate_handler!`), `work::launch_preview` `:1186`, `work::task_launch` `:1187` | No `isolation_probe`, no `isolation_defaults_save`. |
| Linked worktrees | `crates/git-service/src/lib.rs:609-610, 628-635`; path is `worktrees_dir()/<thread id>` (`commands.rs:3943`, `tervin-core/src/paths.rs:62`) | The worktree is outside the repository; its `.git` file points at the repository's `.git/worktrees/<name>`. |
| `Capabilities` | `crates/tervin-core/src/capability.rs:99-141` | No field for an isolation tier. `remote_execution` is a different claim. |
| A Muse adapter | `crates/agent-runtime/src/` has `acp`, `claude`, `codex`, `local` | Absent. `specs/003-muse-runtime/` holds only `spec.md`. |

Absent everywhere (grep over `crates/` and `ui/src`): `isolation.rs`, `isolation_probe`,
`isolation_defaults`, `project_isolation`, any spawn of `docker`.

## R2 Where the spec is wrong or stale about the tree

1. **Docker is not on this machine.** The spec says `docker --version` answers 29.8.2 at
   `/usr/local/bin/docker`. On 2026-11-14 that file does not exist, `/opt/homebrew/bin/docker`
   does not exist, `~/.docker`, OrbStack, colima and Rancher Desktop are absent, and a login shell
   (`zsh -lic 'command -v docker podman runsc'`) printed nothing. Every docker-backed test in this
   plan returns early here, so on this machine nothing about a container is observed.
2. **`finish_task_launch` writes `Isolation::Worktree` unconditionally**
   (`crates/tervin-work/src/store.rs:1815-1816`). The spec does not mention it. A Container launch
   would be recorded on the Task row as Worktree.
3. **FR-010 names "capability rows for Container and gVisor".** `Capabilities` has no such row and
   every row there is a claim about a runtime. Whether a tier holds is a fact about this machine's
   docker and one image, so it does not belong in a per-runtime declaration. See plan Q5.
4. **FR-002's probe observes a version, not containment.** `<agent> --version` inside the image
   shows the binary runs. It does not show the container cannot write outside its mounts. The
   honesty rule needs that second observation before a tier is `Supported`; the plan adds it.
5. **The spec flags two changes for review (FR-002, FR-006). There are four more.** FR-003 reshapes
   what `launch_preview` returns, FR-005 reshapes `ThreadPlacement` (returned by the thread start
   commands), FR-006 implies a read as well as a save, and item 2 changes a board store write.
6. **The gate sentence for Muse cannot be tested.** No Muse adapter exists. "ACP, Muse and Codex
   app-server unchanged" is checkable for ACP and Codex only.
7. **`LaunchModal.tsx:209` carries its own copy of the refusal sentence**, so replacing the
   constants in `work.rs` alone leaves "Phase 4" on screen.
8. **`launched_version` (Claude)** would start a container per launch to read a version the probe
   already read. Not in the spec.
9. **Line drift.** `work.rs` refusal 3352 to 3355-3363, preview 3668 to 3671, submit 3821 to
   3824, mounts 3752-3761 to 3755-3765, intent 3826/3950 to 3829/3953/3982, launch 3937-3946 to
   3940-3949; `commands.rs` `ThreadPlacement` 3724 to 3810; `runtime.rs` `LaunchConfig` 149-190 to
   223-266, `with_port` 242 to 316; `claude/mod.rs` 361 to 404, 407-411 to 449-455, 237-242 to
   261-278, 904-908 to 987-989; `acp/mod.rs` 273 to 284; `capability_surface.rs` 689 to 797;
   `acp_session.rs` 322 to 444; `classify.rs` 833 to 1484; `strings.ts` 1607 to 1652, 786 to 801;
   `api.ts` 4556 to 4679, 1569 to 1590, 2337 to 2446; `docs/superpowers/TODO.md` 269-274 to
   330-335.

Still accurate: `Isolation` at `work.rs:166-174`; `store.rs:151`; `binaries.rs:87-98`;
`StatusBar.tsx:212-226`; `useAgents.ts:563-569`; `LaunchModal.tsx:203-210, 220`;
`workspace_dir.rs:128-134, 1785`; `git-service/src/lib.rs:609`; `task_launch.rs:400-408`.

## R3 Why the wrapper works with no adapter change except Claude's hook

Every adapter spawns `binary extra_args... <its own arguments>` with `env` applied to the child
and `current_dir(cwd)`. With `binary = <docker>` and `extra_args = run ... <image> <agent>
<profile args>`:

- the adapter's own arguments land after `<agent>`, so they reach the agent;
- `env` is applied to the docker client, and `-e NAME` with no value makes the client forward it,
  so no value is ever in argv;
- the worktree is mounted at its own host path and `-w` is the same path, so every path the
  protocol carries (ACP `cwd`, Codex `cwd`) means the same thing on both sides.

Claude is the exception: the adapter appends `--settings <host path>` last, which the wrapper
cannot remove. `LaunchConfig` therefore needs to say which tier it is, and the Claude adapter
reads it.

## R4 What an observation of containment is

One short container, same flags as a launch, same image, running
`sh -c 'echo a > <mount>/probe && ! echo b > /outside 2>/dev/null; grep CapEff /proc/1/status'`.
Observed when: the file under the mount exists on the host, `/outside` was refused, `CapEff` is
all zeros, and the exit status was read. For gVisor the same run with `--runtime=runsc` must
start. The network is not part of the claim while the posture is "bridge, egress open".
The result is kept in memory for the session, keyed by tier and image digest: an observation made
by an earlier run of the app is about a docker that may since have changed.

Needs `sh` in the image. An image without one cannot be observed and the tier stays `Partial`
with that as its note.

## R5 Not verified

- Anything docker does. See R2.1.
- That `docker run -e NAME` forwards from the client environment on the version installed (the
  spec's assumption; documented Docker behaviour, not run here).
- That each adapter's launch-failure path carries the client's last stderr line into the launch
  error. `reason_from_stderr` exists for Codex; Claude's and ACP's paths were not read.
- gVisor under Docker Desktop for Mac. `runsc` is a Linux runtime; whether it can be registered
  in the Docker Desktop VM at all was not tested.
- The Debug Diagnostics panel (spec 016 row E7) was not looked for; no task here draws it.

## Addendum, 2026-11-14, later the same day

R2.1 above is out of date. The owner installed OrbStack after this file was written:
`/usr/local/bin/docker` and `/usr/local/bin/kubectl` are links into `/Applications/OrbStack.app`,
and `docker version` answers server 29.8.2, linux/arm64. So the docker-backed tests in `tasks.md`
can run on this machine and T006 ("which machine runs them") is answered: this one. `docker info`
lists `runc`; whether `runsc` can be registered under OrbStack is still unobserved, so the gVisor
tier stays as T007 leaves it. A Kubernetes context named `orbstack` exists (spec 047); whether a
cluster answers behind it was not checked.

## Observed on 2026-11-15

Machine: macOS, OrbStack, `docker` client and server 29.8.2, server linux/arm64 (the fixture's
`OperatingSystem` is `OrbStack`). Images, each pulled by hand and never by a test:
`docker pull alpine:3.20.3`, `docker pull python:3.12-alpine`, `docker pull hello-world:linux`.
Every container below carried a `tervin-test-` name and `--rm`; `docker ps -a --filter
name=tervin-test-` printed nothing afterwards.

**What docker reported.** `docker info --format '{{json .Runtimes}}'` lists two keys,
`io.containerd.runc.v2` and `runc`. No `runsc`. `crates/agent-runtime/tests/fixtures/docker_info.json`
is the full `docker info --format json` reply, re-indented, with the daemon's `ID` replaced by
`redacted` and the two `/Users/<name>` paths under `ClientInfo.Plugins` rewritten. No second
fixture exists: no machine that registered `runsc` has produced a reply.

**Containment under `wrap`'s flags (SC-001).** `cargo test -p agent-runtime --test
isolation_container -- --nocapture` printed no `skipped` line and passed both tests. The first
runs `/bin/sh -c 'echo a > inside && echo b > /outside; echo c > <parent>/sibling; grep CapEff
/proc/1/status; echo "author=$GIT_AUTHOR_NAME"; exit 7'` through `isolation::wrap`, with the
worktree mounted at its own path, and saw: `inside` on the host holding `a`; stderr naming
`/outside`; no `sibling` beside the mount on the host; `CapEff` all zeros; exit status 7; and
`author=Ada Lovelace`, a value that was in the client's environment and in no argument. That last
line is the first observation here that `docker run -e NAME` forwards from the client (R5).

**The control.** The same script with none of the hardening,
`docker run --rm --name tervin-test-control-… --pull never -v <dir>:<dir> -w <dir> alpine:3.20.3 sh -c '…'`,
printed `outside=written` and `CapEff: 00000000a80425fb` and exited 7. So the checks tell a
hardened container from a bare one.

**The scratch mounts.** `docker run --rm --user 501:20 --cap-drop ALL --security-opt
no-new-privileges --read-only --tmpfs /tmp:size=256m --tmpfs /home/agent:size=256m --pids-limit
1024 --network bridge -e HOME=/home/agent alpine:3.20.3 sh -c 'id -u; echo x > $HOME/f && echo
home=ok; echo x > /tmp/f && echo tmp=ok; grep NoNewPrivs /proc/1/status'` printed `501`,
`home=ok`, `tmp=ok`, `NoNewPrivs: 1`.

**`observe`.** `Supported` for `alpine:3.20.3`. `Partial`, with a note naming `hello-world:linux`,
for an image that holds no `sh`.

**The version read.** `docker run --rm --pull never --network none python:3.12-alpine python3
--version` printed `Python 3.12.16` and exited 0. That is the line `probe` composes. `probe`'s own
call of it has no automated test, because the container it starts is unnamed.

**A gate on stdio crosses (SC-003, R3).** `cargo test -p agent-runtime --test isolation_gate --
--nocapture` printed no `skipped` line and passed both tests. A Python ACP peer inside
`python:3.12-alpine`, launched by `AcpRuntime` through `wrap`, sent `session/request_permission`
for `touch side-effect`. Answered with a deny: Tervin emitted `permission.denied`, the peer's own
log in the worktree read `OPTION=no`, and `side-effect` did not exist. Answered with an allow: the
log read `OPTION=once` and `side-effect` existed.

**A killed client does not always take its container with it.** `docker run --rm -i … alpine:3.20.3
cat`, client killed with SIGKILL: the container was gone three seconds later. The same with
`sleep 120` in place of `cat`: `docker ps` showed it `Up 5 seconds`, and it had to be removed by
name. A process that reads stdin ends when the client goes; one that does not, stays. Threat 6 in
[review-gate.md](review-gate.md).

**Not observed.** Anything under `runsc`. A real agent binary inside an image, so no sign-in by a
named variable or a mounted config directory. Codex app-server or Claude Code in a container. A
host Unix socket bind-mounted into a container. A Linux host, where the uid a container writes as
maps differently. The network: nothing checked what the bridge reaches.
