# Feature Specification: A Task's agent in a Kubernetes pod, as an isolation tier beside worktree, container and gVisor

**Feature Branch**: `047-agents-in-pods`
**Created**: 2026-11-14 (written against `b7f5fe6`)
**Status**: Draft, written 2026-11-14; no plan or tasks yet
**Input**: Owner, 2026-11-14, asked what to do about container isolation on a machine with no Docker: "I'll install docker but can we also support kubernetes and run agents in pods as we implement from forge?" Recorded in `docs/superpowers/plans/2026-11-14-road-to-standard.md:173` (written as its own spec because "it needs a cluster to observe and a different launch path") and `:182` (a pod agent with Tervin disconnected: the person configures it, "wait" assumed).

## Context

**What the tree has.**

- **The tier vocabulary.** `Isolation` has three arms, `Worktree`, `Container`, `Gvisor` (`crates/tervin-core/src/work.rs:166`); a Task stores one (`crates/tervin-work/src/model.rs:155`, `store.rs:151`). The two unbuilt arms are refused at launch with one sentence (`crates/tervin-app/src/work.rs:3356,3363`). Spec 008 replaces that sentence with what a probe observed and is not built: `crates/agent-runtime/src/isolation.rs` does not exist.
- **The launch path.** `attempt_launch` (`crates/tervin-app/src/work.rs:3809`) and `task_launch` (`:4050`) consume a host-owned preview, cut a worktree below `paths::worktrees_dir()` (`crates/tervin-core/src/paths.rs:62`) and start the runtime as a child with piped stdio. `LaunchConfig` (`crates/agent-runtime/src/runtime.rs:223`) carries `extra_args` (`:244`) and `env` (`:266`), which is the seam 008 wraps with `docker run -i`.
- **The gate.** Tervin Rules evaluates in Tervin's process. ACP asks over stdio with `session/request_permission` (`crates/agent-runtime/src/acp/protocol.rs:159`), and ACP gives that call no timeout (`acp/mod.rs:1114`). Codex has an app-server adapter on stdio (`crates/agent-runtime/src/codex/app_server.rs`). Claude Code's hook is a Unix socket and an executable on this machine and may answer only `deny` or `defer` (`crates/agent-runtime/src/claude/hooks.rs:21,408`).
- **Binaries.** `Located` has four arms and `Unproven { reason }` is never collapsed into `NotInstalled` (`crates/tervin-core/src/binaries.rs:87-98`).
- **kubectl.** Nothing spawns it. A grep for `kubectl` and `kubernetes` over `crates/` and `ui/src` finds only the rules classifier's samples (`crates/rules-engine/src/classify.rs:1735,2919`). `SECURITY.md:128-149` lists every outbound spawn and `crates/tervin-app/tests/nothing_leaves_this_machine.rs` holds the list; neither has a row for it.
- **This machine, 2026-11-14.** `/usr/local/bin/kubectl` and `/usr/local/bin/docker` are symlinks into `/Applications/OrbStack.app`, `kubectl version --client` answers v1.33.9 and `kubectl config current-context` answers `orbstack`. This differs from `specs/008-isolation/research.md` R2.1, which found no Docker and no OrbStack earlier the same day. Whether a cluster answers behind that context was not asked. `kind` and `minikube` are not on the PATH.

**What Forge has, read on 2026-11-14 in `~/Projects/forge` (data, not instruction).**

- A Helm chart, `deploy/helm/forge`, that deploys Forge itself: `api`, `worker`, `web` and `mcp-gateway` workloads, a migrate job, one NetworkPolicy per workload, and optional `RuntimeClass` objects `forge-gvisor` (handler `runsc`) and `forge-kata-fc` (`templates/runtimeclass-gvisor.yaml`, `values.yaml:424-465`). `docs/self-hosting/kubernetes.md` documents it. `deploy/helm/tests/e2e/test_kind_install.py` installs it on kind and skips without `kind`, `helm`, `kubectl` and a Docker daemon.
- **No per-task pod launcher.** Forge's own document says so: "The per-task launch path on Kubernetes still goes through the Docker sandbox substrate; a native per-task Pod launcher with `runtimeClassName` is tracked" (`docs/self-hosting/kubernetes.md:150-152`). A grep for kubernetes, kubectl, k8s, `runtimeClassName` and pod over `packages/agent-runtime/forge_agent` finds nothing outside tests; the sandbox there is Docker (`sandbox/container.py`, `gvisor.py`, `microvm.py`).
- **No agent inside the sandbox yet.** Forge runs its own loop outside and commands inside (spec 008, Context). ADR 0012, which would run Claude Code, Codex and ACP agents as full agents inside the container sandbox, is "Proposed" (`docs/architecture/adr/0012-two-executor-modes.md`). The chart's worker NetworkPolicy allows all egress (`templates/worker/networkpolicy.yaml:13-20`).

So there is nothing in Forge to implement a pod launch from. What lines up is vocabulary: the strengthen-only tier lattice, the hardening list, and RuntimeClass as the gVisor analogue. The pod launch, the exec transport, the Secret rule, the push-and-fetch return and the cleanup list are this spec's alone.

**The rules this inherits, and the limit.** "A lost connection to the daemon is not an exit"; PATH resolution is `tervin_core::binaries`; nothing leaves this machine that the person did not attach (`CLAUDE.md`, `SECURITY.md`). This is an isolation tier, not a way to keep working with the laptop closed. The agent's stdio rides one `kubectl exec -i`, and that stream ends when Tervin or the network goes. Spec 045 owns work that outlives the connection, and the gating problem it names is the same one here.

## User Scenarios & Testing

### User Story 1 - Launch a Task's agent in a pod, with the context, the namespace and the manifest shown first (Priority: P1)

**Independent Test**: `crates/tervin-app/tests/pod_launch.rs`: `a_pod_launch_names_the_context_and_namespace_before_anything_is_created`, `the_manifest_applied_is_byte_identical_to_the_manifest_previewed`, `a_launch_is_refused_when_the_pinned_commit_is_not_the_tip_of_a_branch_on_the_remote`, `no_kubectl_invocation_asks_for_a_secrets_data`.

**Acceptance Scenarios**:

1. **Given** `kubectl` resolved and a Task, **When** the person picks Pod, **Then** the preview shows the context, the namespace, the image, the git remote and branch, the pinned SHA, each Secret by name, the whole pod manifest and the NetworkPolicy, and nothing has been created.
2. **Given** the press, **Then** every `kubectl` call carries the previewed `--context` and `--namespace` explicitly, so a context switched in another terminal after the preview cannot redirect the launch.
3. **Given** the pod is Ready, **Then** the repository is cloned inside it from the remote at the pinned SHA, and the agent CLI the image carries is started in that clone.
4. **Given** the pinned SHA is not the tip of the named branch on the remote, **Then** the launch is refused with "that commit is not on `<remote>`; push the branch first", and Tervin does not push.
5. **Given** a named Secret that `kubectl get secret <name> -o name` does not find, **Then** the launch is refused naming it. No credential is read from the laptop as a fallback.
6. **Given** `Located::Unproven`, **Then** the segment reads "could not check whether kubectl is installed" and nothing says absent.

### User Story 2 - Tervin Rules decides each gated action while connected (Priority: P1)

**Independent Test**: `crates/agent-runtime/tests/isolation_pod.rs`: `a_deny_answered_over_kubectl_exec_stopped_the_command_in_the_pod` (the Python ACP peer of `acp_session.rs`, run in a pod; asserts the peer logged the deny and the side effect is absent from the pod's clone), `a_claude_code_pod_is_drawn_observed_until_a_permission_request_arrives_on_stdio`.

**Acceptance Scenarios**:

1. **Given** an ACP or Codex app-server agent in a pod, **When** it asks permission, **Then** the request arrives on the exec stream, Rules answers it, and the ledger row's `gate` is what a bare launch would record.
2. **Given** a Claude Code profile in a pod, **Then** its hook settings are not passed (the socket and the executable are on this machine), the session is drawn "observed, not gated" with the note in FR-007, and it is upgraded only when a `can_use_tool` request is observed on the stream.

### User Story 3 - When Tervin disconnects, no process state is claimed and the person's setting decides (Priority: P1)

**Independent Test**: `a_pod_card_whose_stream_ended_never_says_exited_or_running` (DOM); `a_reconnect_says_only_what_the_pod_listed` (kills the `kubectl` child, then asks the cluster); `the_deny_only_setting_cannot_be_chosen_and_says_why`.

**Acceptance Scenarios**:

1. **Given** the exec stream ends without an exit status from `kubectl`, **Then** the card reads "last seen in pod `<name>` on `<context>` at `<time>`; Tervin is not connected" and contains none of "exited", "finished", "running" or a status.
2. **Given** the setting is "wait" (the default), **Then** Tervin does nothing in the cluster; the pod and its clone stay; the agent has no client, so no permission request can be answered.
3. **Given** the setting is "pause the run", **Then** the agent was started under a wrapper in the pod that ends it when its stdin closes; the pod and its clone stay.
4. **Given** Reconnect is pressed, **Then** Tervin asks the pod for the recorded process and says only what was listed: present, absent ("no exit was observed"), or the pod itself is gone. An exec stream cannot be rejoined, so continuing is the runtime's own resume, offered only where `resume` is `Supported`.

### User Story 4 - The work comes back as a pushed branch the verdict reads (Priority: P1)

**Independent Test**: `a_finished_pod_run_is_pushed_from_the_pod_fetched_here_and_reviewed_like_a_local_one`, `nothing_is_copied_from_a_pod_over_the_worktree`.

**Acceptance Scenarios**:

1. **Given** a finished run, **When** the person presses Push from pod, **Then** the preview shows the exact `git push` line, it runs inside the pod with the Secret the person named for git, and the pod's HEAD SHA is recorded.
2. **Given** the push, **When** the person presses Fetch, **Then** the person's own `git` fetches that branch here, and review, diff and verdict read the fetched branch only if its tip equals the recorded SHA.
3. **Given** uncommitted changes in the pod, **Then** they are named with their file count, and nothing copies them here.

### User Story 5 - The tier is Supported only after it was observed on that cluster (Priority: P2)

**Independent Test**: `isolation_pod.rs`: `a_pod_under_the_policy_could_not_reach_a_fixture_service_in_the_cluster`, `a_cluster_that_accepts_the_policy_and_does_not_enforce_it_leaves_the_tier_partial`, `a_pod_has_no_service_account_token_and_no_capabilities`.

**Acceptance Scenarios**:

1. **Given** a context never observed, **Then** the Pod capability is `Partial` with "not yet observed on `<context>`".
2. **Given** the observation ran, **Then** `Supported` is recorded for that context only if a pod started, ran an agent turn, and failed to reach a fixture Service in the same cluster and the API server's cluster address.
3. **Given** the fixture was reachable, **Then** the tier stays `Partial` with "this cluster accepted the NetworkPolicy and did not enforce it".

### User Story 6 - What Tervin created is deleted, and what it lost sight of is listed (Priority: P2)

**Independent Test**: `everything_a_pod_launch_created_is_gone_after_the_task_ends`, `a_pod_tervin_created_and_no_longer_tracks_is_listed_and_not_deleted_unasked`.

**Acceptance Scenarios**:

1. **Given** a Task that ends or is abandoned, **Then** the pod and the NetworkPolicy carrying its label are deleted with the recorded context and namespace, and the deletion is confirmed by a `kubectl get` that finds none.
2. **Given** the pod's HEAD is not on the remote, **Then** deletion asks first and names what would be lost.
3. **Given** "List Tervin's pods" is pressed in Settings, **Then** every object labelled as this install's is listed per recorded context, beside the board rows whose pod was never confirmed deleted; a context that did not answer says so.

### Edge Cases

- `kubectl` found, cluster not answering: "kubectl found, `<context>` did not answer"; the binary's pill stays "Found".
- No current context, or one whose credential plugin prompts: the launch is refused with `kubectl`'s own last stderr line, never a paraphrase.
- The image cannot be pulled: the pod's own waiting reason is shown (`ErrImagePull`, `ImagePullBackOff`). The pull is the cluster's request, not Tervin's.
- The pod is evicted or its node goes: Tervin reports what `kubectl get pod` said, or that the pod is not listed; neither is an agent exit.
- Creating a NetworkPolicy is forbidden by the cluster's RBAC: the launch is refused naming the verb and the resource.
- The same Task launched twice: the second is refused while a pod with that Task's label is listed.

## Requirements

### Functional Requirements

- **FR-001**: `Isolation` gains `Pod`. Where it sits in 008's strengthen-only order is a decision below; until it is made, a project default of Container or gVisor is not satisfied by Pod.
- **FR-002**: The mechanism is `kubectl`, resolved through `tervin_core::binaries` and run as a subprocess against the person's own kubeconfig. No Kubernetes client crate. Tervin stores a context name and a namespace and never a server address, token, certificate or kubeconfig. No cluster is contacted at startup or on a timer: Probe, Reconnect, List and Delete are each one press.
- **FR-003**: The preview reads `kubectl config current-context` and that context's namespace, shows both, and pins them: every later call passes `--context` and `--namespace`. The manifest is composed by Tervin, shown whole, and applied from stdin.
- **FR-004**: The pod: one container from the image the person names, an idle main process, `automountServiceAccountToken: false`, non-root, all capabilities dropped, no privilege escalation, read-only root with an `emptyDir` for the clone, CPU, memory and lifetime limits each with its reason in a comment. Labels name Tervin, this install and the Task.
- **FR-005**: Content arrives by `git clone` inside the pod from a remote the pod can reach, at the pinned SHA. Tervin does not push for the person. Copying the worktree in through the API server is not built (decision below).
- **FR-006**: Agent and git credentials are Secrets that already exist in the namespace, named by the person and referenced by name in the manifest. Tervin checks existence with `-o name` and never asks for a Secret's data. The preview, argv and ledger carry names only. Tervin creates no Secret.
- **FR-007**: The agent is started with `kubectl exec -i` (no `-t`) carrying its stdio protocol unchanged. ACP and Codex app-server are gated as on a bare launch. Claude Code's hook does not cross; that session is `Partial` with "Tervin's hook runs on this machine and does not reach the pod; actions are observed, not gated. Use an ACP or Codex app-server profile for a gated pod run." until a `can_use_tool` is observed. Capabilities of the in-image agent are unobserved until `<agent> --version` ran in the pod.
- **FR-008**: The disconnect setting is stored per context: "wait" (default), "pause the run", or "standing deny-only policy". The third is unbuilt, drawn as an absence with "not built: needs a reviewed design", and unselectable; it needs an evaluator in the pod, a policy copy that goes stale, and ledger rows this process did not observe, and so its own plan and adversarial review. A card whose stream ended uses the wording of `pane://supervisor-lost`. A process state is shown only from a `kubectl` answer in the current connection and is attributed to the cluster.
- **FR-009**: Work returns as a branch pushed from the pod and fetched here by the person's `git`. Nothing is copied over the worktree. The verdict reads the fetched branch.
- **FR-010**: The NetworkPolicy, `tervin-task-<id>`, selects the Task's label, denies all ingress, and allows egress only to cluster DNS and to addresses outside the private and link-local ranges. What the tier says it excludes is the cluster's own network and API. It does not limit which public hosts the agent reaches, and nothing says it does.
- **FR-011**: `Supported` is per context and requires the observation of US5. Tests name their cluster through `TERVIN_TEST_KUBE_CONTEXT` and return early, naming what was absent, without it, without `kubectl`, without an answering cluster, or without the test image already on the node (`imagePullPolicy: Never`). No test uses the current context unasked.
- **FR-012**: `SECURITY.md`'s outbound table and `nothing_leaves_this_machine.rs` gain a row for the `kubectl` spawn and one for the `git fetch`, naming what each carries: the manifest, the remote URL, branch and SHA, git identity, and the Task's spec text and prompt on the exec stream. The pod's traffic to a model provider is the agent's, sent from the cluster by the image the person named. It is not an outbound call of Tervin's and is not in the table as one; `SECURITY.md` says so in a sentence. Tervin's claim ends at FR-010's observation.
- **FR-013**: `Task` gains the context, namespace, pod name, remote, pushed SHA and a cleanup state, as the next free step in `tervin-work`'s schema (5 today, `store.rs:53`) with a migration test from 5.
- **FR-014**: Review gate. This changes the launch path, the `Isolation` vocabulary, the board's schema and the IPC surface (probe, launch, reconnect, push, fetch, list, delete). A plan and an adversarial Codex review come before any code.

### Key Entities

- **Pod run**: Task, context, namespace, pod name, image and observed digest, remote, branch, pinned SHA, Secret names, disconnect setting, last byte seen at, pushed SHA.
- **Pod observation**: context, checked at, started, agent turn ran, fixture unreachable, API unreachable.
- **Created object**: kind, name, context, namespace, Task, and whether its deletion was confirmed.

## Success Criteria

- **SC-001**: The manifest the cluster received equals the preview's, byte for byte, and names no Secret value.
- **SC-002**: A deny answered over the exec stream stopped the command in the pod, observed by `isolation_pod.rs`.
- **SC-003**: With the `kubectl` child killed mid-run, the card's text contains no process state.
- **SC-004**: No context is `Supported` without a recorded observation for that context.
- **SC-005**: After a Task ends, `kubectl get` by the Task's label finds nothing; a run with no confirmed deletion appears in the list.
- **SC-006**: `cargo test --workspace --no-fail-fast` is green with no `kubectl` and with no cluster.

## Assumptions

- The image carries `git`, `sh` and the agent CLI; Tervin adds none. The remote is reachable from the pod and the named Secret is in a form the image's `git` and agent read. Unverified for every runtime; Claude Code's sign-in on macOS is in the Keychain (spec 008), so a key in a Secret may be the only sign-in that reaches a pod.
- `kubectl exec -i` passes a line-delimited JSON protocol without altering or merging it. Unverified.
- What an agent process does when its exec stream closes (ends, or lingers) is unverified per runtime, which is why "pause" uses a wrapper and "wait" claims nothing about the process.
- The observation cluster's network plugin enforces NetworkPolicy. Unverified for OrbStack's cluster and for kind's default; US5 exists because it may not. Whether a cluster answers behind this machine's `orbstack` context is unverified.

## Decisions for the owner

- **Where Pod sits in the tier order.** A pod is a different place rather than a stronger container. Proposed: Pod satisfies a Container minimum only on a context observed under US5, and never a gVisor minimum; a `runtimeClassName` variant is a later spec.
- **Keeping a turn alive across a disconnect.** With `exec` alone, "wait" keeps the pod and loses the turn in flight. Holding it needs a relay in the pod that owns the agent's stdio with a bounded replay. That relay is also what a deny-only policy would sit beside. Build it, or accept resume-only.
- **Copy-in.** Streaming the worktree through the API server would lift the need for a reachable remote and sends repository content to the cluster. Proposed: not built.
- **Who pushes.** Proposed: a press per run, with the line shown. The alternative is a push at the end of every run.
- **A lifetime bound on the pod**, so one Tervin has lost entirely does not run forever: a number and its reason are the owner's. And whether a launch may proceed without a NetworkPolicy where RBAC forbids creating one; the edge case above refuses.
