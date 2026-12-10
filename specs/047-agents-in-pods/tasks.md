# Tasks: A Task's agent in a Kubernetes pod

**Input**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and must be watched failing first. A cluster is used only when
`TERVIN_TEST_KUBE_CONTEXT` names it; every cluster test returns early, naming what was absent,
without the variable, without `kubectl`, without an answer from that context, or without the test
image on the node. No test reads or uses the current context.

**Gate**: T002 writes `review-gate.md` and runs the adversarial review (read-only Codex, `codex exec
--sandbox read-only`, allowed by the owner on 2026-11-14) before every `[REVIEW]` task:
`Isolation::Pod`, the board schema step, the IPC, the three outbound spawns and the gate path over
`kubectl exec`.

**IPC rule**: a reshaped or new command lands in the same commit as its first `invoke()` caller, as
`ipc.registered.test.ts` and `exports.reachable.test.ts` require, so a `[REVIEW]` host task whose
caller is a `[UI: after 048 phase N]` task commits with it.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [ ] T001 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] Fixtures, no behaviour: `crates/agent-runtime/tests/fixtures/pod/Dockerfile` (a small base with `git`, `sh`, `python3` and the ACP peer script from `crates/agent-runtime/tests/acp_session.rs`, running as a non-root user); a helper in a new `crates/agent-runtime/tests/isolation_pod.rs` and a new `crates/tervin-app/tests/pod_launch.rs` that reads `TERVIN_TEST_KUBE_CONTEXT`, resolves `kubectl` through `tervin_core::binaries`, asks `kubectl --context <it> get --raw /readyz` once, checks the test image is on the node, and returns early naming the first thing absent. Each test namespace is created per run and deleted at the end. Compiles with zero tests.

## Phase 2: Foundational

- [ ] T002 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] Write `specs/047-agents-in-pods/review-gate.md` and run the adversarial review before every `[REVIEW]` task. The brief covers: (a) `Isolation::Pod` stored as `"pod"` in `tasks.isolation`, and why the schema step carries it so an older build refuses the file; (b) the board schema step and its six nullable columns; (c) `pod_probe`, `LaunchPreview.pod`, `pod_reconnect`, `pod_push`, `pod_fetch`, `pod_list`, `pod_delete` and the disconnect setting command; (d) the three outbound rows: `kubectl` (carries the manifest, the remote URL, branch and SHA, Secret names, and the Task's spec text and prompt on the exec stream), `git ls-remote` and `git fetch` (git's protocol to the person's remote); (e) every `kubectl` argv carrying `--context` and `--namespace` from the preview, and never `get secret -o yaml|json`; (f) the agent's stdio over `kubectl exec -i` reaching the same arbiter in `crates/tervin-app/src/state.rs` with the same `Gate` values as a bare launch, and a Claude Code pod given no hook settings; (g) the "pause" wrapper in the pod and that it can only end the agent; (h) delete by label with the recorded context and namespace, asking first when the pod's HEAD is not on the remote. Record findings and resolutions in the same file.
- [ ] T003 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] [P] Failing unit tests in a new `crates/agent-runtime/src/isolation/pod.rs`: `equal_inputs_compose_byte_identical_manifests`, `the_pod_drops_every_capability_runs_non_root_with_a_read_only_root_and_mounts_no_service_account_token`, `every_limit_in_the_manifest_carries_its_reason`, `secrets_are_referenced_by_name_and_no_value_appears_anywhere`, `every_kubectl_argv_carries_the_pinned_context_and_namespace`, `no_argv_asks_for_a_secrets_data`, `the_network_policy_denies_all_ingress_and_egress_to_private_and_link_local_ranges_except_cluster_dns`, `labels_name_tervin_this_install_and_the_task`, `the_agent_starts_under_exec_i_without_t`.
- [ ] T004 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] Implement `crates/agent-runtime/src/isolation/pod.rs`: `PodPlan { context, namespace, image, remote, branch, sha, secrets, task }`, `manifest()`, `network_policy()`, `kubectl_argv(verb)`, `wrap(LaunchConfig, &PodPlan) -> LaunchConfig` in the shape of 008's `wrap`, all pure. Declared from `crates/agent-runtime/src/isolation.rs`; named in `docs/ARCHITECTURE.md` in the same commit (bound by `docs.cratemap.test.ts`). The 12-hour `activeDeadlineSeconds` is Q5's placeholder and its comment says so. T003 passes.
- [ ] T005 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] [REVIEW] Failing tests then implementation (after T002): `Isolation::Pod` in `crates/tervin-core/src/work.rs`; `a_task_stored_as_pod_reads_back_as_pod` in `crates/tervin-work/src/store.rs`; `a_pod_does_not_satisfy_a_container_or_gvisor_minimum_on_an_unobserved_context` wherever spec 008 places the minimum check. `api.ts` mirrors the type in the same commit.

**Checkpoint**: the pod is a tested pure plan and a word in the vocabulary; nothing launches.

---

## Phase 3: User Story 1 - Launch a Task's agent in a pod, with the context, the namespace and the manifest shown first (Priority: P1) MVP

- [ ] T006 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] [REVIEW] [US1] Failing tests in `crates/tervin-work/src/store.rs` (after T002): `a_board_at_schema_five_opens_with_no_task_in_a_pod`, `a_pod_task_reads_back_its_context_namespace_pod_remote_and_cleanup_state`, `no_column_holds_a_server_address_token_or_certificate`.
- [ ] T007 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] [REVIEW] [US1] Implement the next free board schema step in `crates/tervin-work/src/store.rs` and the fields on `Task` in `model.rs`; update the schema paragraph in `docs/ARCHITECTURE.md` and add the fixture spec 046 T004 requires for the new version. T006 passes.
- [ ] T008 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] [REVIEW] [US1] Failing tests in `crates/tervin-app/tests/pod_launch.rs` (after T002): `a_pod_launch_names_the_context_and_namespace_before_anything_is_created`, `the_manifest_applied_is_byte_identical_to_the_manifest_previewed` (read back with `kubectl get pod -o yaml` and compared on the fields Tervin wrote) (SC-001), `a_launch_is_refused_when_the_pinned_commit_is_not_the_tip_of_a_branch_on_the_remote` (and no `git push` ran), `no_kubectl_invocation_asks_for_a_secrets_data`, `a_missing_secret_is_refused_by_name_and_nothing_is_read_from_this_machine`, `a_context_switched_after_the_preview_does_not_redirect_the_launch`, `a_second_launch_of_one_task_is_refused_while_its_pod_is_listed`, `rbac_forbidding_a_network_policy_refuses_the_launch_naming_the_verb_and_the_resource`, `an_image_that_cannot_be_pulled_shows_the_pods_own_waiting_reason`; and, needing no cluster, `located_unproven_reads_could_not_check_and_never_absent`, `a_context_that_does_not_answer_says_so_and_kubectl_stays_found`.
- [ ] T009 [REVIEW] [US1] [BLOCKED: spec 008 T019] Implement `crates/tervin-app/src/pod.rs`: `pod_probe` (reads `kubectl config current-context` and its namespace once, on a press), `LaunchPreview.pod` in `crates/tervin-app/src/work.rs` and `ui/src/lib/api.ts`, and the launch (`git ls-remote`, `kubectl get secret <name> -o name` per Secret, `kubectl apply -f -`, wait for Ready, `git clone` and `git checkout <sha>` in the pod's `emptyDir`, then `attempt_launch` with T004's `wrap`). Needs 008 T019's `prepare_launch(&Probe)`; the preview half can land first. Name the module in `docs/ARCHITECTURE.md`. Commits with T011. T008 passes.
- [ ] T010 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] [REVIEW] [US1] The three outbound rows (`kubectl`, `git ls-remote`, `git fetch`) in `OUTBOUND` in `crates/tervin-app/tests/nothing_leaves_this_machine.rs` and in `SECURITY.md`'s table, in the same commit, with the sentence that the pod's traffic to a model provider is the agent's, sent from the cluster by the image the person named, and not a call of Tervin's (FR-012).
- [ ] T011 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] [US1] [UI: after 048 phase 4] Failing tests in `ui/src/components/launchmodal.dom.test.tsx`: `the_pod_segment_shows_context_namespace_image_remote_branch_sha_secret_names_manifest_and_policy_before_launch`, `the_pod_preview_says_public_egress_is_open`; implement in `LaunchModal.tsx` as 048 T067 rebuilds it.

---

## Phase 4: User Story 2 - Tervin Rules decides each gated action while connected (Priority: P1)

- [ ] T012 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] [REVIEW] [US2] Failing tests in `crates/agent-runtime/tests/isolation_pod.rs` (after T002): `a_deny_answered_over_kubectl_exec_stopped_the_command_in_the_pod` (the peer logged the deny and the file is absent from the pod's clone) (SC-002), `exec_i_carries_line_delimited_json_unaltered_both_ways`, `a_claude_code_pod_is_drawn_observed_until_a_permission_request_arrives_on_stdio`, `the_in_image_agents_capabilities_are_unobserved_until_its_version_ran_in_the_pod`.
- [ ] T013 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] [REVIEW] [US2] Implement: the Pod arm in `isolation.rs`'s `wrap` dispatch; for a Claude profile, no hook settings and the FR-007 note as a `Partial` capability on the session; the ledger row's `gate` from the same arbiter as a bare launch. T012 passes.

---

## Phase 5: User Story 3 - When Tervin disconnects, no process state is claimed and the person's setting decides (Priority: P1)

- [ ] T014 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] [US3] Failing tests in `crates/tervin-app/tests/pod_launch.rs`: `a_reconnect_says_only_what_the_pod_listed` (kill the `kubectl` child, then ask the cluster: present, absent with "no exit was observed", or the pod gone) (SC-003), `wait_does_nothing_in_the_cluster_and_the_pod_and_clone_stay`, `pause_ends_the_agent_when_its_stdin_closes_and_keeps_the_pod`, `the_deny_only_setting_cannot_be_chosen_and_says_why`, `the_disconnect_setting_is_per_context_and_defaults_to_wait`.
- [ ] T015 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] [REVIEW] [US3] Implement in `crates/tervin-app/src/pod.rs`: spec 045's `Reach` on the stream's end with the `pane://supervisor-lost` wording; the setting as a `kv` row per context and its save command; "pause" as a `sh` wrapper in the exec argv that ends the agent's process group when its stdin reaches end of file; `pod_reconnect` registered with its caller; resume offered only where the runtime declares `resume` `Supported`. Commits with T016. T014 passes.
- [ ] T016 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] [US3] [UI: after 048 phase 4 and phase 6] Failing tests then implementation: `a_pod_card_whose_stream_ended_never_says_exited_or_running` in `ui/src/surfaces/board/board.dom.test.tsx`; `each_context_has_its_own_disconnect_choice_and_deny_only_is_unselectable_with_its_reason` in `ui/src/surfaces/settings/settings.dom.test.tsx`.

---

## Phase 6: User Story 4 - The work comes back as a pushed branch the verdict reads (Priority: P1)

- [ ] T017 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] [REVIEW] [US4] Failing tests in `crates/tervin-app/tests/pod_launch.rs` (after T002): `a_finished_pod_run_is_pushed_from_the_pod_fetched_here_and_reviewed_like_a_local_one`, `nothing_is_copied_from_a_pod_over_the_worktree`, `a_fetched_tip_that_differs_from_the_recorded_sha_is_not_reviewed`, `uncommitted_changes_in_the_pod_are_named_with_their_file_count`. The remote is a bare repository the test serves to the cluster from a pod in the test namespace, so no public host is used.
- [ ] T018 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] [REVIEW] [US4] Implement `pod_push` (the shown `git push` line, run by `kubectl exec` with the git Secret the person named; records the pod's HEAD) and `pod_fetch` (the person's `git` through `crates/git-service/src/lib.rs`) in `crates/tervin-app/src/pod.rs`, registered with their callers. T017 passes.
- [ ] T019 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] [US4] [UI: after 048 phase 4 and phase 5] Push from pod and Fetch on the card, the push line shown before it runs, the fetched branch in Review. Test in `board.dom.test.tsx`: `push_from_pod_shows_the_exact_line_before_it_runs`.

---

## Phase 7: User Story 5 - The tier is Supported only after it was observed on that cluster (Priority: P2)

- [ ] T020 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] [US5] Failing tests in `crates/agent-runtime/tests/isolation_pod.rs`: `a_pod_under_the_policy_could_not_reach_a_fixture_service_in_the_cluster`, `a_pod_could_not_reach_the_api_servers_cluster_address`, `a_cluster_that_accepts_the_policy_and_does_not_enforce_it_leaves_the_tier_partial`, `a_pod_has_no_service_account_token_and_no_capabilities` (read from inside the pod).
- [ ] T021 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] [US5] Implement `observe_pod` in `crates/agent-runtime/src/isolation/pod.rs` in the shape of 008's `observe`, recording the observation per context as a `kv` row; the Pod capability `Partial` with "not yet observed on `<context>`" or "this cluster accepted the NetworkPolicy and did not enforce it", `Supported` only with a recorded observation (SC-004). Test `no_context_is_supported_without_a_recorded_observation` in `crates/tervin-app/tests/capability_surface.rs`. T020 passes.

---

## Phase 8: User Story 6 - What Tervin created is deleted, and what it lost sight of is listed (Priority: P2)

- [ ] T022 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] [REVIEW] [US6] Failing tests in `crates/tervin-app/tests/pod_launch.rs` (after T002): `everything_a_pod_launch_created_is_gone_after_the_task_ends` (a `kubectl get` by the Task's label finds nothing) (SC-005), `a_pod_whose_head_is_not_on_the_remote_asks_before_deletion_and_names_what_would_be_lost`, `a_pod_tervin_created_and_no_longer_tracks_is_listed_and_not_deleted_unasked`, `a_context_that_did_not_answer_the_list_says_so`.
- [ ] T023 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] [REVIEW] [US6] Implement `pod_list` and `pod_delete` in `crates/tervin-app/src/pod.rs`, by label with each recorded context and namespace, and `cleanup_state` written only after the confirming `get`. Registered with their callers. T022 passes.
- [ ] T024 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] [US6] [UI: after 048 phase 6] "List Tervin's pods" in Settings, Advanced, beside 008's isolation controls. Test in `settings.dom.test.tsx`: `the_list_shows_each_contexts_objects_and_runs_with_no_confirmed_deletion`.

---

## Phase 9: Blocked on other specs

- [ ] T025 [BLOCKED: spec 008 T002] Whether a Claude Code profile may launch in a pod at all follows 008's answer for containers. Default there: allowed, drawn observed. T013 builds the observed drawing either way.
- [ ] T026 [BLOCKED: spec 008 T034] The minimum-tier check that T005's `a_pod_does_not_satisfy_...` test is written against is 008's `project_isolation` step; until it lands the test asserts against `prepare_launch`'s preselection.

---

## Phase 10: Owner questions

- [x] T027 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Where Pod sits in the tier order. Default: satisfies a Container minimum only on a context observed under US5, never gVisor.
- [x] T028 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] A relay in the pod that holds the agent's stdio with a bounded replay, or resume-only? Default: resume-only.
- [x] T029 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Copy the worktree in through the API server? Default: not built.
- [x] T030 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Who pushes: a press per run, or a push at the end of every run? Default: a press, with the line shown.
- [x] T031 **Decided 2026-12-10 by the owner: 12 hours, changeable per Task.** [was BLOCKED: owner] A lifetime bound on the pod: the number and its reason. Default: 12 hours, written as a placeholder.
- [x] T032 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] May a launch proceed without a NetworkPolicy where RBAC forbids creating one? Default: refuse, naming the verb and the resource.
- [x] T033 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Keep FR-010's exclusion of the cluster's own addresses, or leave pod egress fully open as the 2026-11-15 decision does for containers? Default: keep it, and say public egress is open.

---

## Phase 11: Gates

- [ ] T034 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] Documents in the commit of the task that makes each sentence true: `docs/ARCHITECTURE.md` (the submodule, `tervin-app/src/pod.rs`, the schema step), `docs/AGENTS.md` (Pod, what is gated and what is observed), `SECURITY.md` (T010's rows and sentence).
- [ ] T035 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] `cargo fmt`, `cargo clippy --workspace --all-targets`, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files.
- [ ] T036 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] `cargo test --workspace --no-fail-fast` twice, once with `TERVIN_TEST_KUBE_CONTEXT` unset and `kubectl` off the PATH (SC-006), once with it set by the owner; `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record totals, which cluster tests returned early and why, and the consistency tests bound (`docs.cratemap.test.ts` for T004 and T009, `ipc.registered.test.ts` for T009, T015, T018, T023, `docs.security.test.ts` for T010).
- [ ] T037 [DEFERRED: not in the road's waves; unblocked when the owner schedules it] Real cluster, with the owner's `TERVIN_TEST_KUBE_CONTEXT=orbstack` or another context they name: run US5's observation, launch an ACP Task, deny a write, kill the stream, reconnect, push, fetch, delete. Record what was and was not seen, including whether OrbStack's cluster enforces NetworkPolicy.

---

## Dependencies and execution order

- T001 first. T003 before T004. T002 before every `[REVIEW]` task.
- T005 after T002. US1: T006, T007 after T002; T008 after T001; T009 after T004, T007 and spec 008 T019; T010 with T009; T011 after 048 phase 4.
- US2 after T009. US3 after US1 and spec 045's T005 (`Reach`). US4 after US1. US5 after US2. US6 after US1.
- T037 before T036, which records its result.

## Parallel opportunities

- T003 beside T002. T006 (tervin-work) beside T008 (tervin-app tests).
- US5's tests (T020) beside US3 and US4 once US2 is in.

## Implementation strategy

1. Without a cluster and before 008's wiring: T001 to T008, T010. The plan, the vocabulary, the schema and the refusals.
2. After 008 T019: the launch (T009) and the gate over exec (T012, T013).
3. Reach, push and fetch, then the observation that can make a context `Supported`.
4. Cleanup and the list, then the real cluster, then the gates.
