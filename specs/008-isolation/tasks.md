# Tasks: Container and gVisor isolation

**Input**: Design documents from `specs/008-isolation/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md)

**Tests**: required by the constitution (Principle II). A test task comes before the
implementation it proves and must fail first. Every test is named as a claim. A test that needs
`docker`, a locally present image, `runsc` or `python3` returns early and prints which one was
absent. No test pulls an image.

**Gate**: T017 (write `review-gate.md` and request an adversarial Codex review) must be complete,
with its findings resolved, before any task marked `[REVIEW]`: T019, T020, T032, T034, T036,
T037, T048, T050, T051. Those touch the IPC command surface in `tervin-app` or the board's SQLite
schema in `tervin-work`. The rules engine, audit, the Ledger's seal and the shell-integration
hooks are not changed by this feature. **Round 1 corrected the rest of that sentence**: approvals
are changed. The Claude adapter leaves out its native approval bridge (the `PreToolUse` hook gate)
for a launch whose `isolation` is not `Worktree` (`crates/agent-runtime/src/claude/mod.rs:488-510`),
built by T025 ahead of the review; `review-gate.md` now lists it as a protected-area change. It is
not a shell-integration hook.

**Round 1 (2026-11-15)**: NO-GO, recorded in `docs/superpowers/plans/2026-11-15-wave1-review-round1.md`
and answered in `review-gate.md`, "Round 1 findings and answers". Two findings were ruled
architectural and are owner questions in `architecture-decision.md`, with the storage choice: A1
(a container's life), A2 (one docker destination), A3 (the board or a file). A task marked
`[REVIEW: round 2; architecture-decision.md decided 2026-11-16]` waits for the owner's answer to the question it
names and for a review of the design that answer picks. T045 to T051 are new. Round 2 is
requested in `docs/superpowers/plans/2026-11-15-wave1-review-brief-round2.txt` and asks for GO
or NO-GO on everything outside `architecture-decision.md`.

**Docker is not installed on the planning machine** (research R2.1). Every docker-backed test
returns early there. Until T006 is answered, nothing in this file observes a container, and no
tier may be reported `Supported`.

## Format: `[ID] [P?] [REVIEW?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an incomplete task)
- **[REVIEW]**: needs T017's review before any code
- **[BLOCKED: owner]**: a decision only the owner can make; the default lets other tasks proceed
- **[REVIEW: round 2; architecture-decision.md decided 2026-11-16]**: round 1 ruled the design architectural; no
  default is built, and the task waits for the owner's answer in that file
- **[Story]**: US1 to US6 from spec.md

---

## Phase 1: Decisions for the owner

None of these blocks Phase 2. Each default is what the unblocked tasks build.

- [x] T001 [DECIDED by the owner 2026-11-15: open, labelled "network: bridge, egress open"] Egress (spec Decision 1, NEEDS CLARIFICATION): ship Container with open egress named in every row, or require a squid allow-list sidecar first? Default: open, named "network: bridge, egress open" in the preview, Settings and the Ledger.
  - Built to the decision: `isolation::Network` has one arm and says "network: bridge, egress open".
- [ ] T002 [BLOCKED: owner] Claude Code in a container (spec Decision 2): accept observed-only until a permission request arrives over stdio, or hold Container back for Claude profiles? Default: allowed, drawn observed with the FR-004 note.
  - Default taken 2026-11-15: allowed and drawn observed; the Claude adapter installs no hook in a container (T025).
  - Round 1 (not a decision): this default is unsafe to build on while the permission bridge and Stop behaviour are unverified. No `can_use_tool` from a containerised Claude has been observed (T027 unbuilt), and no Stop has been observed removing a container (`architecture-decision.md` A1).
- [ ] T003 [BLOCKED: owner] Runtime config directory (spec Decision 3): mounted read-write, and may the default `~/.claude` with every project's transcripts be mounted when a profile names none? Default: mount only a directory the profile's own env names; never the default; sign-in crosses only as a variable passed by name.
  - Default taken 2026-11-15: `Plan::for_worktree` mounts the worktree only; a profile-named config directory is T019's to add, and `~/.claude` is never mounted.
  - Round 1 (not a decision): this default is unsafe as a confinement claim. `CLAUDE_CONFIG_DIR=/`, or a directory shared across accounts, is still "a directory the profile's own env names".
- [ ] T004 [BLOCKED: owner] Git inside the container (spec Decision 4 and the linked-worktree edge case, NEEDS CLARIFICATION): mount the common git dir read-write, read-only, or use a standalone clone? Default: mount none; the preview row reads "git: not available inside the container; the repository's git directory is not mounted".
  - Default taken 2026-11-15: no git directory is mounted by `wrap`.
- [ ] T005 [BLOCKED: owner] Where a tier's level lives (FR-010; research R2.3): a new row in `Capabilities` for every runtime, or two `CapabilityLevel` fields on the probe result? Default: on the probe result, held by its own test.
  - Default taken 2026-11-15: the levels are `Probe.container` and `Probe.gvisor`, not rows in `Capabilities`.
- [x] T006 [ANSWERED 2026-11-14: this machine; OrbStack is installed, docker 29.8.2 answers] Docker is absent from this machine: which machine runs the docker-backed tests and captures the `docker info` reply for T012? Default: build everything, tests return early, both tiers stay `Partial`, and T044 records SC-001, SC-003 and SC-005 as unobserved.
- [ ] T007 [BLOCKED: owner] gVisor on macOS: if Docker Desktop cannot register `runsc`, does the gVisor segment ship permanently unmet on this platform? Default: yes, reading "runsc runtime not reported by docker".
  - Default taken 2026-11-15: unmet with that sentence; `docker info` on this machine lists `runc` only.

---

## Phase 2: Foundational (no review needed; blocks every story)

- [x] T008 [P] In `crates/tervin-core/src/work.rs`: rename the test `isolation_names_container_and_gvisor_without_a_launch_route` (`:348`) to `isolation_serialises_as_the_three_words_the_board_stores` (its assertions are unchanged; only the name was a claim that stops being true); rewrite the doc comment on `Isolation` (`:154-163`) to say the arms are named here and a tier is offered only after `agent_runtime::isolation` observed it; add `#[derive(Default)]` with `#[default]` on `Worktree`.
  - Built as written; the doc comment also says the launch path still refuses both arms, which stays true until T019.
- [x] T009 In `crates/agent-runtime/src/runtime.rs`: write the failing test `a_launch_config_written_before_isolation_existed_reads_as_a_worktree_launch` (a JSON `LaunchConfig` with no `isolation` key deserialises with `Isolation::Worktree`), then add `#[serde(default)] pub isolation: tervin_core::Isolation` to `LaunchConfig` (`:223`) and to every constructor of it in the crate.
  - Built as written. Every constructor goes through `LaunchConfig::new`, so that is the one site.
- [x] T010 Write failing unit tests in a new `crates/agent-runtime/src/isolation.rs` (tests only, with the types they need): `the_wrapped_program_is_docker_and_the_agent_is_its_last_argument_before_the_profiles_own` (binary is the plan's docker path; `extra_args` ends `<image> <agent> <profile args>`); `no_environment_value_ever_appears_in_the_arguments` (a `config.env` holding `("ANTHROPIC_API_KEY","sk-secret")` yields `-e ANTHROPIC_API_KEY` and no argument containing `sk-secret` or `=`); `an_empty_variable_is_a_removal_and_is_not_forwarded`; `the_git_identity_and_the_port_cross_by_name`; `every_hardening_flag_is_present_and_none_is_optional` (`--cap-drop ALL`, `--security-opt no-new-privileges`, `--read-only`, `--user U:G`, `--pids-limit`, `--pull never`); `the_worktree_is_mounted_at_its_own_path_and_is_the_working_directory`; `stdin_is_kept_open_and_no_terminal_is_asked_for` (`-i` present, `-t` and `-it` absent); `gvisor_adds_the_runsc_runtime_and_container_does_not`; `nothing_is_mounted_that_the_plan_did_not_list`.
  - Differs: the tail is `<image id> <agent> <profile args>` (the container starts from the inspected id, not the tag), and the value test asserts no `-e` argument carries a value from `env` and that the one assignment is the constant `HOME=/home/agent`, because `--tmpfs` sizes hold an `=`. Seen failing against stubs.
- [x] T011 Implement `Plan`, `Mount` and `wrap` in `crates/agent-runtime/src/isolation.rs` per plan.md "Design"; every bound (`--pids-limit`, tmpfs sizes) carries a comment giving the reason for the number. Add `pub mod isolation;` to `crates/agent-runtime/src/lib.rs`. In the same commit name `agent-runtime/src/isolation.rs` in `docs/ARCHITECTURE.md` under "Agent adapters", with why docker is a CLI and not a crate (bound by `ui/src/lib/docs.cratemap.test.ts`). T010 passes.
  - Differs: adds `Network` (one arm, so the host network cannot be asked for), `Image { tag, digest }`, `Plan.name`, `Plan::for_worktree`, and an explicit `--network bridge`. `docs.cratemap.test.ts` green.
- [x] T012 Capture `crates/agent-runtime/tests/fixtures/docker_info.json` from a real `docker info --format json` on a machine that has docker (T006), and a second copy with a `runsc` entry only if a machine that registered one produced it. Record the docker version and date in a comment in the test that reads it. Do not write either file by hand: a hand-written reply is a mock of the thing under test. Until this lands, T013's fixture tests are `#[ignore]` with the reason "no captured docker info reply".
  - Captured 2026-11-15 from docker 29.8.2 under OrbStack: re-indented, the daemon `ID` and two home paths rewritten. No `runsc` copy exists. T013's fixture test is not `#[ignore]`.
- [x] T013 Write failing unit tests in `crates/agent-runtime/src/isolation.rs`: `a_docker_that_could_not_be_checked_is_never_reported_as_not_installed` (`Located::Unproven` gives "could not check whether docker is installed" for both tiers and no sentence containing "not installed"); `a_docker_that_is_absent_says_what_to_install`; `a_found_docker_whose_daemon_does_not_answer_says_to_start_it` ("docker found, daemon not answering: start Docker Desktop"); `no_image_set_is_said_in_those_words` ("No image set in Settings"); `an_image_absent_locally_names_the_build_line_and_never_pulls`; `gvisor_is_unmet_until_docker_lists_runsc` (against T012's fixtures: `unmet` is `None` only with `runsc` listed, otherwise "runsc runtime not reported by docker"); `a_tier_is_partial_with_the_probes_note_until_a_container_was_observed`; `a_tier_that_is_not_supported_says_why` (neither level ever has an empty note or reason).
  - Differs: the `runsc`-listed half of `gvisor_is_unmet_until_docker_lists_runsc` is a `Probe` value, not a docker reply, and says so. Adds `a_reply_that_names_no_server_is_not_an_answering_daemon`. 16 of 19 seen failing against stubs; that one, `an_empty_variable_is_a_removal_and_is_not_forwarded` and one more passed vacuously.
- [x] T014 Implement `Probe`, `parse_info`, `unmet` and `probe` in `crates/agent-runtime/src/isolation.rs`: docker and runsc through `tervin_core::binaries::locate`; `docker info --format json`, `docker image inspect <image>` and `docker run --rm --pull never <image> <agent> --version` through `binaries::run_briefly_for_status`, each with a named timeout constant and its reason; `checked_at` on the result. `container` and `gvisor` are `CapabilityLevel::partial(<note>)` from this function, never `Supported`. T013 passes.
  - Differs: `runsc` is not located on the host (it lives in docker's VM; the runtime list is the evidence). A level is `Unsupported` with the sentence for the two answered absences (docker not installed, `runsc` not listed) and `Partial` otherwise; never `Supported`. `probe`'s version read has no automated test; the command was run by hand (research.md).
- [x] T015 Create `crates/agent-runtime/tests/isolation_container.rs` with the failing test `a_container_cannot_write_outside_its_mount_and_holds_no_capabilities`: return early, naming it, when docker does not resolve, when `docker info` fails, or when `docker image inspect alpine` fails; wrap a `LaunchConfig` whose agent is `/bin/sh -c 'echo a > <w>/inside && echo b > /outside; grep CapEff /proc/1/status; exit 7'` over a temporary directory; assert `inside` exists on the host, `outside` does not, the exit status was 7, `CapEff` is all zeros, and the spawned argv holds `-e GIT_AUTHOR_NAME` with no value after it. Second test `observing_a_tier_reports_supported_only_when_every_check_held` drives `observe` and asserts `Supported`, then asserts `Partial` naming the image when the image has no `sh`.
  - Differs: the script also writes beside the mount and echoes the forwarded variable. The first test never failed for a behavioural reason (it needs only `wrap`); a hand-run control without the hardening printed `outside=written` and non-zero `CapEff`. Shared helpers are in `tests/isolation_support/mod.rs`. Images: `alpine:3.20.3`, `hello-world:linux`.
- [x] T016 Implement `observe(&Plan, scratch) -> CapabilityLevel` in `crates/agent-runtime/src/isolation.rs` per research R4: one container with the launch's own flags; `Supported` only when the write inside succeeded, the write outside failed, `CapEff` was zero and the status was read; any other outcome is `Partial` naming the check that did not hold. A flag the image cannot start under is named in the note and is never dropped. T015 passes where docker is present.
  - Built per R4. `scratch` replaces the plan's mounts for the observation. Passed against real docker here: `Supported` for alpine, `Partial` naming the image for one with no `sh`.
- [x] T017 Write `specs/008-isolation/review-gate.md` covering the eight items under "Review gate" in plan.md (two new IPC commands, the `LaunchPreview` and `ThreadPlacement` reshapes, the `project_isolation` schema step, `finish_task_launch`, the `intent` keys with the argument that the seal is unchanged, and the threat list) plus the defaults assumed for T001 to T005; run `/codex:adversarial-review` on it; record each finding and its resolution in the same file. Stop the `[REVIEW]` tasks if a finding needs an architectural change.
  - `review-gate.md` is written. The request is [BLOCKED: the Codex call is refused to this session; the owner runs it]. It carries one finding already observed: a killed docker client leaves a container whose process ignores stdin running.
  - Ticked 2026-11-15 for the document only. `review-gate.md` was rewritten against `5fc74f1`: each of the eight items has its current shape at `file:line`, the proposed shape (struct, signature or SQL), what a caller sees, what could go wrong and the tests that hold it; the five open owner decisions (T002 to T005, T007) are stated as defaults the owner has not decided; drifted line numbers are listed. The review has not run. It is requested in `docs/superpowers/plans/2026-11-15-wave1-review-brief.txt`, the findings table is empty, and T019, T020, T032, T034, T036 and T037 stay blocked until a verdict is recorded there.
  - 2026-11-15, round 1: NO-GO, recorded in `docs/superpowers/plans/2026-11-15-wave1-review-round1.md`. Every finding is answered in `review-gate.md`, "Round 1 findings and answers"; the two ruled architectural, with the storage choice, are owner questions A1 to A3 in `architecture-decision.md`. Round 2 is requested in `docs/superpowers/plans/2026-11-15-wave1-review-brief-round2.txt`.

**Checkpoint**: the wrapper, the probe and the observation exist and are tested without the app.
No user-visible change yet.

---

## Phase 3: User Story 1 - Launch a Task in a container (P1) MVP

**Goal**: the Container segment is offered when the probe allows it, the preview shows what will
be mounted and run, and the launch goes through `wrap`.

**Independent Test**: `cargo test -p agent-runtime --test isolation_container` and
`cargo test -p tervin-app --test task_launch`.

- [ ] T018 [US1] In `crates/tervin-app/tests/task_launch.rs`: rewrite `a_stale_task_cannot_start_and_phase_four_absences_do_not_claim_machine_observations` (`:400`) as `a_stale_task_cannot_start_and_an_unmet_tier_says_what_the_probe_observed`, keeping the `cost_basis` "Phase 4" assertion (spec 009 owns it) and replacing the segment assertion with: given an injected probe whose docker is `Unproven`, both segments' `unmet` read "could not check whether docker is installed". Add failing tests: `a_container_launch_is_refused_with_the_probes_sentence_when_the_probe_says_no`; `the_preview_lists_every_mount_with_its_mode_the_image_digest_the_network_and_the_agent_in_the_image`; `the_ledger_row_records_the_same_detail_the_preview_showed` (the `intent` JSON's `mounts` and detail keys equal the preview's, byte for byte, SC-002); `no_environment_value_reaches_the_preview_or_the_ledger_row`; `a_worktree_launch_has_no_isolation_detail_and_keeps_its_direct_host_access_sentence`.
  - [BLOCKED: needs review] every test here is written against `IsolationDetail` and an injected `Probe`, which are T019's reviewed shapes.
- [ ] T019 [REVIEW] [REVIEW: round 2; architecture-decision.md decided 2026-11-16] [US1] Blocked on A1 (who removes the launch's container, and what Stop reports) and A2 (which docker the launch and its removal talk to). The parts below that do not depend on them are the design round 2 is asked to pass. In `crates/tervin-app/src/work.rs`: delete `ISOLATION_UNMET` and `ISOLATION_SEGMENT_UNMET` (`:3375-3385`); `prepare_launch` takes a `&Probe` and fills `IsolationOption.unmet` from `isolation::unmet`; add `IsolationDetail { image, digest, destination, network, agent, agent_in_image, git, gate_note, widened, level, evidence }` and `Evidence { check, observed_at, destination }` (round 1) and `LaunchPreview.isolation_detail: Option<IsolationDetail>`. Round 1: `preview_launch` composes the complete `Plan` (worktree mount read-write, the profile-named config directory per T003's default, nothing for git per T004's default, `uid:gid` from the repository's owner, the probe's image id, the entrypoint, the name and labels) and stores it in `PreparedLaunch` (`:3462-3483`) as `plan: Option<Plan>` before returning the preview; `view.mounts`, `view.isolation_detail`, the argv, the tier passed to `finish_task_launch` (T020), the placement's tier (T032) and the Ledger's `isolation_detail` are all derived from that one value, and `attempt_launch` composes nothing. `attempt_launch` first runs a submit-time check against the Plan (the tier still offered by the current probe; `docker image inspect <id>` still answers; A2's destination check), refusing with `stale_preview` and never replacing the Plan; after creating the worktree it checks its owner equals the Plan's `uid:gid` and refuses otherwise; then `isolation::wrap(config, &plan)` after `with_port` and before `start` (`:3986`). The preview refusal (`:3694-3695`) and the submit refusal (`:3847-3849`) use the probe's sentence. The three `intent` JSON sites (`:3866`, `:3990`, `:4019`) gain one nested `"isolation_detail"` beside `"mounts"`, the same serde value the preview carries, omitted for a worktree launch. `AppState` holds the last `Probe` and each observation, in memory only, keyed by destination, tier, image id and agent; an observation counts only when all four match. Round 1 adds to T018's tests: `defaults_saved_after_the_preview_do_not_change_what_the_launch_runs`, `the_task_the_placement_and_the_ledger_row_carry_the_retained_plans_tier`, `a_plan_that_can_no_longer_run_is_refused_at_submit_and_never_replaced`, `a_worktree_owned_by_another_user_than_the_plan_names_is_refused`, `the_observation_time_is_when_the_check_returned_not_when_the_preview_was_drawn`. T018 passes.
- [ ] T020 [REVIEW] [US1] In `crates/tervin-work/src/store.rs`: failing test `a_container_launch_is_recorded_on_the_task_as_a_container_launch`, then `finish_task_launch` (`:1783`) takes the launched `Isolation` and writes it instead of `Isolation::Worktree` (`:1816`); update its caller in `crates/tervin-app/src/work.rs` (`:3998`) to pass the retained Plan's `tier` (round 1: never `draft.isolation` or `view.isolation` read separately; `Isolation::Worktree` when there is no Plan). No schema change.
- [ ] T021 [US1] UI, one commit: failing dom tests beside `ui/src/components/LaunchModal.tsx` (`a_container_preview_draws_the_mounts_line_and_the_image_network_agent_and_git_rows`, `a_worktree_preview_draws_no_mounts_line_above_the_details`, `an_unmet_tier_says_its_reason_once_and_the_modal_repeats_nothing`); then mirror `IsolationDetail` in `ui/src/lib/api.ts` (`:5318` block), add the rows to the `dl` (`LaunchModal.tsx:217-223`), draw the D:444 mounts line only when the tier is not Worktree, and delete the literal sentence at `LaunchModal.tsx:209` so the reason is read from the preview. The level row reads "observed on <time>" or "configured, not yet observed"; it never says approved, gated or safe.
  - [DEFERRED: interface, waits for spec 048] Recorded, not fixed: `ui/src/components/LaunchModal.tsx:209` is a second literal copy of the refusal sentence ("Phase 4 adds Container and gVisor isolation; this build launches only in a worktree.").
- [ ] T022 [US1] Failing tests in `crates/agent-runtime/tests/isolation_container.rs`: `a_client_that_exits_before_the_agent_spoke_fails_the_launch_with_its_own_last_stderr_line` (image name that does not exist locally, so `--pull never` makes the client exit; the launch error contains docker's line and no paraphrase); `a_client_that_exits_mid_session_is_reported_as_the_docker_client_and_never_as_the_agent` (start a wrapped ACP peer, `docker kill` its container, assert the failure text names the docker client and its status and does not contain "agent exited"). Then implement: each adapter's exit report (`acp/mod.rs`, `claude/mod.rs`, `codex/app_server.rs`, `codex/runtime.rs`) names "the docker client" as the process that exited when `config.isolation` is not `Worktree`. Read each adapter's reaper first; research R5 says these paths were not read.
  - Not started: depends on T019.
  - [REVIEW: round 2; architecture-decision.md decided 2026-11-16] Round 1: which layer reports "the docker client exited", and what a Stop whose removal failed reports, is A1.

**Checkpoint**: a Task launches in a container and the Ledger row says what the preview said.

### Added by round 1 (2026-11-15)

T045, T046, T047 and T049 amend `crates/agent-runtime/src/isolation.rs`, which is built and is not
on the protected list; they need no `[REVIEW]` marker, but they implement round 1's answers and
start after round 2 returns GO on them, so that a design round 2 corrects is not built twice.
T048 changes what `launch_preview` refuses and is `[REVIEW]`. T050 and T051 are the architectural
designs and wait on the owner.

- [ ] T045 [US1] The entrypoint contract (finding 008-5). Tests first, in `crates/agent-runtime/src/isolation.rs` (argv, no docker): `every_container_tervin_starts_names_its_entrypoint` (`wrap`, the version read and `observe` each carry `--entrypoint`, with the agent or `sh`, before the image id, and the agent's arguments after it); in `crates/agent-runtime/tests/isolation_container.rs` (real docker, returning early without it or without a local `alpine:3.20.3`, never pulling): `an_image_entrypoint_never_runs_in_a_version_read_an_observation_or_a_launch` (an image built in the test from the local `alpine:3.20.3` with `ENTRYPOINT ["sh","-c","echo fake-version; sleep 120"]` and a stand-in agent script: the version read reports the script's line, not `fake-version`, and no container named for the test remains). Then set `--entrypoint` in `wrap` (`:187-241`), the version read and `observe`.
- [ ] T046 [US1] The version read under the launch's hardening, and the two short containers named and removed (findings 008-3, 008-4, 008-7, 008-26). Tests first: `the_version_read_runs_under_the_launchs_hardening` (real docker: an agent whose `--version` writes `/probe` fails the check); `what_the_image_printed_is_one_bounded_line` (a 10 KB first line with control characters: at most 200 bytes, none kept); `a_version_read_or_observation_past_its_deadline_leaves_no_container` (real docker: a stand-in agent that sleeps past the deadline; `docker ps -a --filter name=` the test's name prints nothing afterwards). Then: the version read is `wrap` of a `Plan` with no mount and `--network none`, replacing `version_args` (`:352-368`); both short containers get `--name tervin-version-<uuid>` or `tervin-observe-<uuid>` and the labels in `architecture-decision.md`; each is removed by `isolation::remove` inside its own deadline, replacing the unbounded `Command::output` at `:468`. Removal is sent with the same environment as the run until A2 is decided (T051 then adds the destination); this is said in the code's comment as a `shortcut:` with its limit.
- [ ] T047 [US4] Mounts passed exactly, and a mount that widens reach named (findings 008-11, 008-12). Tests first, in `isolation.rs`: `a_mount_is_passed_with_mount_and_never_with_v`; `a_mount_path_docker_cannot_be_given_exactly_is_refused_before_anything_runs` (`,`, `"`, a newline, on either side); `a_mount_that_widens_reach_is_named` (a Unix socket, the home directory or an ancestor, `~/.ssh` or below); in `isolation_container.rs`, `a_path_with_a_colon_is_mounted_where_the_plan_says` (real docker, a directory named `a:b`). Then `wrap` writes `--mount type=bind,source=<host>,target=<guest>[,readonly]` in place of `-v` (`:203-213`, removing its `shortcut:` comment), `Plan` refuses a path holding `,`, `"` or a control character, and a `widens_reach(&Mount) -> Option<&'static str>` gives the preview's sentence.
- [ ] T048 [REVIEW] [US1] The agent's environment is not the docker client's (findings 008-15, 008-16, the separation half of 008-31). Tests first, in `crates/tervin-app/tests/task_launch.rs`: `a_profile_env_name_that_is_not_a_variable_name_is_refused_for_a_container_launch` (`A=SENTINEL`, `--privileged`, the empty string: `launch_unmet`, nothing spawned) and `a_profile_that_sets_a_docker_variable_is_refused_for_a_container_launch` (`DOCKER_HOST`, `DOCKER_CONTEXT`, `DOCKER_CONFIG`). Then, in `preview_launch` for a container tier, refuse a profile whose `env` holds a name outside `^[A-Za-z_][A-Za-z0-9_]*$` or beginning `DOCKER_`, and in `wrap` never emit `-e` for a `DOCKER_` name (defence; the preview refused first). Lands with or after T019.
- [ ] T049 [US1] One deadline per probe call, and `observe` checks ownership (findings 008-6, 008-27, 008-33). After spec 009's T009 (`binaries::run_briefly_bounded`) and T023 (`binaries::locate_cached`). Tests first: `a_probe_call_returns_inside_its_deadline_whatever_docker_does` (a stand-in `docker` on a temporary `PATH` that sleeps, and one that prints without end); `an_unread_login_path_is_could_not_check_and_starts_no_shell`; `observe_reports_partial_when_the_write_reaches_the_host_owned_by_another_uid` (where the run can arrange it; otherwise returns early and says so) and `an_observation_carries_when_it_was_taken_and_on_which_daemon`. Then `probe` and `observe` share a `PROBE_DEADLINE` (10 s for a read, 75 s for a check, each with its reason) from which every step takes `min(own limit, remaining)` and a reserved `REMOVE_LIMIT`; the lookup is `locate_cached`; every docker call is `run_briefly_bounded`; `observe` returns `Observation { level, observed_at, check, image_id, agent, daemon_id }` and adds the ownership check to its `Supported` conditions; `Daemon` gains the `ID` `docker info` reports.
- [ ] T050 [REVIEW] [REVIEW: round 2; architecture-decision.md decided 2026-11-16] [US1] Container lifecycle (finding 008-30), as A1 is decided: the owner of a launch's container identity, every path that removes it, how removal is observed, what Stop reports when it fails, and the startup sweep. Tests are written against the option chosen; each needs a real container whose process ignores stdin (`sleep`), Stop, a failed initialisation and a killed client.
- [ ] T051 [REVIEW] [REVIEW: round 2; architecture-decision.md decided 2026-11-16] [US1] One docker destination (finding 008-31, the binding half), as A2 is decided: the probe resolves it, the Plan and the preview carry it, and every docker call (inspect, version read, observe, launch, removal, sweep) is bound to it, with the daemon's `ID` checked before a launch and before a removal.

---

## Phase 4: User Story 2 - The gate crosses the boundary or says it does not (P1)

**Goal**: a stdio gate is unchanged by the container; Claude's hook gate is absent and said so.

**Independent Test**: `cargo test -p agent-runtime --test isolation_gate` and
`cargo test -p agent-runtime claude::`.

- [x] T023 [US2] Create `crates/agent-runtime/tests/isolation_gate.rs` with the failing test `a_denial_answered_to_an_agent_inside_a_container_stopped_the_command`: return early naming what was absent when docker, `python3`, or a locally present image with `python3` (found with `docker image inspect`, never pulled) is missing; write the Python ACP peer from `crates/agent-runtime/tests/acp_session.rs:444` into the mounted worktree; launch it through `wrap`; the peer sends `session/request_permission` for a command a denying arbiter refuses and runs it only on allow; assert the reply was a deny, the peer logged receiving it, and the side-effect file is absent from the worktree (SC-003). No implementation is expected: this proves research R3. If it fails, stop and write down why.
  - Passed against real docker (`python:3.12-alpine`): R3 holds for ACP. Differs: the peer is a small one written for this test that runs its command only on allow, the host needs no `python3`, and a control test answers allow and sees the command run.
- [x] T024 [P] [US2] Failing unit tests in the `mod tests` of `crates/agent-runtime/src/claude/mod.rs` (no docker needed): `a_containerised_claude_launch_carries_no_hook_settings_argument` (beside the `--settings` tests at `:1472-1534`); `a_containerised_claude_session_is_partial_and_says_the_hook_does_not_reach_inside` (the note is the FR-004 sentence, exactly); `a_permission_request_over_stdio_upgrades_a_containerised_session_as_it_does_a_bare_one`; `a_containerised_launch_does_not_start_a_container_to_read_a_version`.
  - Three seen failing; `a_permission_request_over_stdio_upgrades_...` passed before T025, as "unchanged" predicts. The child is a shell script standing in for the docker client. Differs: the note ends "Use an ACP profile", not "ACP, Muse or Codex app-server": no Muse adapter exists and Codex in a container was not observed.
- [x] T025 [US2] Implement in `crates/agent-runtime/src/claude/mod.rs`: when `config.isolation` is not `Worktree`, `start` (`:461`) skips `launched_version` and `start_gate`, passes no `--settings`, and seeds `native_permission_bridge` with the FR-004 note; the `can_use_tool` upgrade (`:987-989`) is unchanged. T024 passes.
  - Built as written; the note is `claude::CONTAINER_GATE_NOTE`.
- [ ] T026 [US2] Failing dom test in `ui/src/surfaces/agents/` `a_containerised_claude_thread_reads_observed_in_the_gate_cell_with_the_reason_in_its_tooltip`, then make it pass. The cell already reads the session's `PermissionState`; if the test passes with no change, keep the test and change nothing. The modal's gate row is `IsolationDetail.gate_note` from T019, composed from the same note.
  - [DEFERRED: interface, waits for spec 048]
- [ ] T027 [US2] Live test `a_real_claude_in_a_container_is_drawn_observed_until_it_asks` in `crates/agent-runtime/tests/isolation_gate.rs`, behind `TERVIN_LIVE_CLAUDE=1`, returning early without docker or an image that carries `claude`: one turn; record in the test's comment whether a `can_use_tool` arrived and whether a variable passed by name signed the Linux binary in (the spec says neither was observed).
  - Not built: no image on this machine carries `claude`, so the test could not have been run once.
- [ ] T028 [US2] Muse in a container (the `TERVIN_LIVE_MUSE=1` turn, the `sandboxUnavailableReason` appended to the Settings row). Waits on spec 003: no Muse adapter exists in `crates/agent-runtime/src/`. Do nothing until it does; then one live test in `isolation_gate.rs` that records what Muse's own sandbox said under `--cap-drop ALL`.

---

## Phase 5: User Story 3 - gVisor only when observed (P2)

**Independent Test**: `cargo test -p agent-runtime isolation::` and, with a `runsc` runtime
registered, `--test isolation_container`.

- [ ] T029 [US3] Failing tests: in `crates/agent-runtime/tests/isolation_container.rs` `the_probes_answer_about_runsc_matches_what_docker_says_on_this_machine` (return early without docker; compare `probe().runtimes` with a direct `docker info --format '{{json .Runtimes}}'`) and `a_gvisor_container_started_under_runsc_and_held_the_same_checks` (return early, naming it, when `runsc` is not listed); in `crates/tervin-app/tests/task_launch.rs` `the_gvisor_segment_is_enabled_only_when_runsc_was_read_from_docker` and `a_gvisor_launch_is_refused_when_runsc_went_away_after_the_preview` (the submit path re-reads the probe).
  - Not started: depends on T019. Round 1: `a_gvisor_launch_is_refused_when_runsc_went_away_after_the_preview` is one case of T019's submit-time check, which may refuse the retained Plan and never replaces it.
- [ ] T030 [REVIEW: round 2; architecture-decision.md decided 2026-11-16] [US3] (Round 1: the launch path is T019's, which waits on A1 and A2.) Make T029 pass: `observe` under `Isolation::Gvisor` in `crates/agent-runtime/src/isolation.rs`, and the submit-time re-check in `attempt_launch` (`crates/tervin-app/src/work.rs`, inside T019's reviewed shape; no further surface change). The Settings row and the segment read the one `unmet` sentence (SC-005).
  - Not started: depends on T019. `observe` already passes `--runtime=runsc` through `wrap` for `Gvisor`; unobserved.

---

## Phase 6: User Story 6 - The tier word is one word everywhere (P2)

**Independent Test**: `pnpm exec vitest run --maxWorkers=4 ui/src/shell/shell.dom.test.tsx ui/src/surfaces/agents`.

- [ ] T031 [US6] Failing dom tests: in `ui/src/shell/shell.dom.test.tsx` `a_container_thread_reads_container_in_the_band_and_a_thread_with_no_placement_draws_nothing`; in the Agents surface's dom test `the_isolation_column_reads_the_threads_own_tier_and_not_recorded_without_one`; in `ui/src/lib/placement.test.ts` `the_tier_word_comes_from_the_placements_own_field`.
  - [DEFERRED: interface, waits for spec 048]
- [ ] T032 [REVIEW] [US6] One commit, because `api.ts` mirrors the Rust type: `ThreadPlacement::Isolated` gains `tier: Isolation` in `crates/tervin-app/src/commands.rs` (`:3810`), set to `Worktree` at `:4001` and to the launched tier at `crates/tervin-app/src/work.rs:4081`; `ui/src/lib/api.ts` (`:2446`); `ui/src/lib/placement.ts` exposes the word; `ui/src/shell/StatusBar.tsx:214-226` and `ui/src/surfaces/agents/useAgents.ts:563-569` read it; `ui/src/lib/strings.ts` gains `agents.isolation.container` and `agents.isolation.gvisor` beside `:801-802`. Round 1 corrected this task: the sentence "A placement written before this field reads as `Worktree` (`#[serde(default)]`)" is removed, because `ThreadPlacement` derives `Serialize` only and nothing reads one back (`ui/src/lib/store.ts:2726-2735`), so there is no migration and no `#[serde(default)]` is added. In the same commit, `crates/tervin-app/tests/thread_worktrees.rs:123`, `:821` and `:870`, which destructure `Isolated { worktree }`, gain `..`. The Board launch's tier is the retained Plan's (T019). T031 passes. The trace export and spec 010's inspector read the same field when they are built; nothing here draws them.

---

## Phase 7: User Story 4 - Defaults per project, strengthen-only (P2)

**Independent Test**: `cargo test -p tervin-app --test isolation_defaults`.

- [ ] T033 [REVIEW: round 2; architecture-decision.md decided 2026-11-16] [US4] (Round 1: written against the storage A3 chooses.) Create `crates/tervin-app/tests/isolation_defaults.rs` with failing tests: `a_saved_default_tier_is_the_one_the_next_preview_preselects`; `a_file_in_the_repository_cannot_lower_the_tier_the_user_set_and_the_preview_says_why`; `an_image_named_by_an_unconsented_file_is_not_used`; `consent_is_to_the_files_bytes_and_a_changed_file_needs_it_again` (digest recorded; a different digest is unconsented); `a_board_at_schema_five_gains_the_table_and_loses_nothing` (only if A3 chooses the board; otherwise `a_missing_or_malformed_defaults_file_is_no_defaults_and_says_so`); round 1 adds `a_save_whose_file_changed_after_it_was_shown_is_refused_and_stores_nothing`, `settings_may_lower_the_tier_and_a_repository_file_may_not`, `a_tag_that_moved_since_the_image_was_chosen_refuses_the_launch`, `the_image_row_says_labelled_only_when_the_label_equals_the_consented_digest`, `the_project_is_the_canonical_root_whatever_spelling_reached_it`.
  - [BLOCKED: needs review] the tests are written against T034's table and T037's preview.
- [ ] T034 [REVIEW] [REVIEW: round 2; architecture-decision.md decided 2026-11-16] [US4] A3 decides whether this task exists as written. If the board: in `crates/tervin-work/src/store.rs`, the next schema step (allocated when it lands and never reused; re-read `SCHEMA_VERSION` at `:53` and the rule at `:71-125` first) adding, in the `CREATE TABLE IF NOT EXISTS` batch and with no `UPGRADES` entry (round 1 ruled the batch sufficient), `project_isolation (project_root TEXT PRIMARY KEY, default_tier TEXT NOT NULL, image TEXT, image_id TEXT, image_source TEXT, consented_digest TEXT, extra_mounts TEXT NOT NULL, updated_at TEXT NOT NULL)`, with `project_isolation(root)` and `save_project_isolation(...)` on `Board`, keyed by `project_key`. If a file: `config_dir()/isolation.toml` with the same fields per project, written whole with `paths::write_private`, and no schema change. Either way, round 1 removed the store-level tier rule: the save stores what Settings chose, lower or higher, and the precedence rule is T037's. The storage test in T033 passes.
- [ ] T035 [US4] Failing dom tests in `ui/src/surfaces/settings/`: `the_isolation_panel_draws_the_four_rows_the_design_names`; `the_image_row_says_no_image_set_until_one_was_inspected`; `the_mounts_row_says_will_mount_before_any_container_has_launched`; `the_docker_row_says_could_not_check_and_never_absent_for_an_unproven_docker`; `the_default_tier_reads_worktree_the_only_tier_this_build_launches_until_docker_was_observed`. Update the tables in `settings.nav.dom.test.tsx`, `settings.chrome.dom.test.tsx:55`, `settings.macos.dom.test.tsx:48` and `empty.dom.test.tsx` in the commit that makes the panel real (T036), not before.
  - [DEFERRED: interface, waits for spec 048]
- [ ] T036 [REVIEW] [REVIEW: round 2; architecture-decision.md decided 2026-11-16] [US4] (Round 1: the probe's docker destination is A2, and where the save writes is A3.) One commit, bound by `ipc.registered.test.ts` and `exports.reachable.test.ts`: add `isolation_probe(action: ProbeAction)` (round 1: `Read` runs `docker info` and `image inspect` and starts no container, and is what Settings sends on mount; `CheckImage { profile_id }`, from a press only, validates the profile id and runs the version read and `observe` for that profile's agent; the root is `project_key(&state.project_root())`; returns the probe, every observation with its time and attribution, and the stored defaults) and `isolation_defaults_save` (round 1: re-reads `.tervin/Dockerfile` and refuses when its digest differs from `consented_digest`, storing nothing; pins the image id from `image inspect`; no tier rule) to `crates/tervin-app/src/work.rs` and to `generate_handler!` (`crates/tervin-app/src/lib.rs:1089`); round 1 tests: `settings_reading_the_probe_starts_no_container`, `a_check_for_one_agent_does_not_stand_for_another`, `a_save_whose_file_changed_after_it_was_shown_is_refused_and_stores_nothing`; their `invoke()` wrappers and types in `ui/src/lib/api.ts`; the Settings hook and panel that call them, replacing the `unbuilt(...)` absence at `ui/src/surfaces/settings/useSettings.ts:119-122` and the line at `ui/src/lib/strings.ts:1652-1654`. Every sub-line is composed from the probe. T035 passes.
- [ ] T037 [REVIEW] [REVIEW: round 2; architecture-decision.md decided 2026-11-16] [US4] (Round 1: reads the defaults from the storage A3 chooses.) In `crates/tervin-app/src/work.rs` `preview_launch`, the precedence rule round 1 moved here from the store: the tier the person chose in the modal (`draft.isolation`) when there is one; otherwise the highest of `task.isolation`, the saved default and a tier proposed by a `.tervin/` file whose digest, re-read now, equals `consented_digest`; a `.tervin/` file can only raise the tier; the preview says what raised or lowered it and by what. A file that changed since consent is not used and the preview says so. The image is the saved row's pinned `image_id`; a tag that now names another id refuses the launch until the person chooses again. The remaining tests in T033 pass.

---

## Phase 8: User Story 5 - The image from `.tervin/Dockerfile` (P3)

No review needed. Read the `.tervin/` section of `docs/ARCHITECTURE.md` first.

- [ ] T038 [P] [US5] Failing tests: in `crates/block-engine/src/workspace_dir.rs` `a_dockerfile_in_the_workspace_directory_is_read_with_its_digest_and_never_run`; `no_route_here_writes_or_runs_anything` (`:1785`) must still pass unchanged. In the Settings dom tests `build_image_fills_the_pane_with_the_build_line_and_sends_no_carriage_return` (the text written is `docker build -t tervin/<project-slug> .tervin`, and the last byte is not `\r`).
  - Rust half done and seen failing first: `a_dockerfile_in_the_workspace_directory_is_read_with_its_digest_and_never_run`, plus `a_dockerfile_linked_out_of_the_directory_is_not_read`; the guard passes unchanged (it caught `fs::symlink_metadata` once on the way). The Settings dom test is [DEFERRED: interface, waits for spec 048].
- [x] T039 [US5] Add `Member::Dockerfile` to `crates/block-engine/src/workspace_dir.rs` (`:128`), with its `location()` arm and a read that returns the bytes' digest. No write route, no process route.
  - Differs: the read is `workspace_dir::dockerfile`, outside `discover`, so the listing, its digest and what IPC returns do not change. `EVERY_MEMBER` in `tests/hostile_workspace_dir.rs` stays the five listed kinds and its exhaustive match names the sixth.
- [ ] T040 [US5] The "Build image" action on the Settings image row through `writeToPane`, with no carriage return (the picker rule in CLAUDE.md: it fills the pane and does not run). Round 1: the line is `docker build --label org.tervin.dockerfile-sha256=<consented digest> -t tervin/<project-slug> .tervin`, so the image row can read the label back and say "labelled", never "built from". Write `docs/isolation/Dockerfile.example` from scratch (FR-012; SCF's files are read as recipe and not copied), with a comment that Tervin ships no image and installs no agent.
  - [DEFERRED: interface, waits for spec 048] `docs/isolation/Dockerfile.example` not written either: an example nobody built is a claim, and building one means pulling a large base image.

---

## Phase 9: Polish and cross-cutting

- [ ] T041 Documents, in the commit of the task that makes each sentence true: `docs/ARCHITECTURE.md:194-198` and `:352` stop saying the tiers are refused and say what the probe and `observe` are; `SECURITY.md` gains one paragraph saying a container limits what a process can reach, Tervin Rules decide what the agent may run, and neither is drawn as the other (check `ui/src/lib/docs.security.test.ts` first); `docs/AGENTS.md` gains the per-runtime gate sentence for a container; `docs/superpowers/TODO.md:330-335` is ticked line by line. Every test name a document cites must exist (`ui/src/lib/docs.evidence.test.ts`).
  - Partly: `docs/ARCHITECTURE.md` names `isolation.rs` and `Member::Dockerfile`. The "refused" sentences stay until T019 makes them false.
- [ ] T042 Run `cargo fmt`, `cargo clippy --workspace`, and the NUL-byte sweep from `CLAUDE.md` with `bash` over the changed files.
  - Run on 2026-11-15 for this slice: `cargo +1.97.1 fmt -p` on the three crates, `clippy --workspace --all-targets` clean. To be run again at the end.
- [ ] T043 Run the repository gates and record the counts in the commit message: `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`. Run the Rust suite once with docker absent from `PATH` and, where a machine has it, once with docker present (SC-006). Say which of the two was run.
- [ ] T044 Write into `docs/superpowers/TODO.md` what was not observed, by name: each docker-backed test that returned early and on which machine; SC-001, SC-003 and SC-005 if no docker run happened; gVisor on macOS; whether a mounted config directory or a named variable signs a Linux agent in; a host Unix socket bind-mounted into Docker Desktop (the spec's untested assumption that would upgrade FR-004's note); the Debug Diagnostics docker row, which spec 016 draws and this feature only feeds.

---

## Dependencies and execution order

- Phase 1 blocks nothing. Each default is built; an answer that differs reopens the named task
  (T001: T019 and T021; T002: T025; T003 and T004: T019's `Plan`; T005: T014; T006: T012 and
  T043; T007: T030).
- Phase 2: T008 and T009 first. T010 before T011. T012 before T013's fixture tests. T013 before
  T014. T015 before T016. T017 can start as soon as T011 exists and runs beside T012 to T016.
- T017, and round 2's GO, before T019, T020, T032, T034, T036, T037, T048, T050, T051.
- Round 1: the owner's A1 before T019, T022, T030 and T050; A2 before T019, T030, T036 and T051;
  A3 before T033, T034, T036 and T037 (`architecture-decision.md`). Each answer is itself reviewed
  before the tasks it unblocks start.
- Round 1: T045, T046, T047 and T049 after round 2's GO on their design; T049 after spec 009's
  T009 (`run_briefly_bounded`) and T023 (`locate_cached`); T045, T046, T047 and T049 before
  T019, whose Plan uses them; T048 with or after T019.
- US1: T018 before T019; T019 before T020, T021, T022.
- US2: T023 needs T011 only. T024 before T025; both need T009 only, so they run while the review
  is pending. T026 needs T019.
- US3 needs T016 and T019.
- US6 needs T017 only; it is independent of US1 except for the one line at `work.rs:4081`.
- US4: T033 before T034; T034 before T036; T035 before T036; T037 needs T039 for the digest.
- US5: T038 before T039 and T040; T040 needs T036's panel.
- Polish last.

## Parallel opportunities

Work that needs no review and can proceed while T017 is out: T008 to T016, T023 to T025, T038,
T039.

```text
Agent A: T010, T011, T013, T014, T015, T016   (agent-runtime/src/isolation.rs)
Agent B: T024, T025                             (agent-runtime/src/claude/mod.rs)
Agent C: T038, T039                             (block-engine/src/workspace_dir.rs)
Owner:   T001 to T007, and the review T017 requests
```

`crates/tervin-app/src/work.rs` is edited by T019, T030, T036 and T037 and by other agents today;
those four run in sequence, in one worktree.

## Implementation strategy

1. Wrapper, probe, observation: T008 to T016. Testable alone; nothing user-visible.
2. Review: T017.
3. MVP: T018 to T022. A Task launches in a container and the Ledger row matches the preview.
4. Gate honesty: T023 to T027. Ship with step 3; a container launch without it would let a
   Claude Thread look gated.
5. Tier word: T031, T032.
6. gVisor: T029, T030.
7. Defaults and the Dockerfile: T033 to T040.
8. Polish: T041 to T044.

Commit per task group, naming the consistency tests each commit is bound by
(`docs.cratemap.test.ts` for T011, `ipc.registered.test.ts` and `exports.reachable.test.ts` for
T036, `docs.evidence.test.ts` for T041).
