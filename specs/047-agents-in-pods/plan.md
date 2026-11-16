# Implementation Plan: A Task's agent in a Kubernetes pod

**Branch**: `047-agents-in-pods` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/047-agents-in-pods/spec.md`, checked against the tree at `5049452` (`plans-018-022`).

## Summary

`Isolation` gains `Pod`. A pure composer in a new `crates/agent-runtime/src/isolation/pod.rs` (beside
spec 008's container code, which now exists) turns a Task, a pinned context and namespace, an image,
a remote and branch and the named Secrets into one pod manifest, one NetworkPolicy and the `kubectl`
argument lists, every one carrying `--context` and `--namespace`. The launch applies the manifest from
stdin, clones inside the pod at the pinned SHA, and starts the agent over `kubectl exec -i`, so ACP and
the Codex app-server are gated by Tervin Rules exactly as on a bare launch; a Claude Code pod is
drawn observed. The work comes back as a branch the pod pushes on a press and the person's `git`
fetches. A per-context disconnect setting (owner decision: "wait" by default, configurable), reach
from spec 045's `Reach`, and a per-context `Supported` only after US5's observation. `kubectl` is the
person's, resolved through `tervin_core::binaries`; no Kubernetes client crate.

This rides spec 008's launch wiring, which is not built: `work.rs` still refuses every tier but
Worktree with `ISOLATION_UNMET`. 008 T019 (`prepare_launch` taking a `&Probe`) is the seam; this plan
orders its launch tasks after it and builds the pure composer, the schema step and the vocabulary
first.

Protected, each covered by one `review-gate.md` (T002): `Isolation::Pod` (vocabulary stored in the
board), the board schema step, the IPC (`pod_probe`, the preview reshape, `pod_reconnect`, `pod_push`,
`pod_fetch`, `pod_list`, `pod_delete`, the disconnect setting), the new outbound spawns (`kubectl`,
`git ls-remote`, `git fetch`), and the gate path for an agent whose stdio crosses `kubectl exec`.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript for the launch modal, the card
and Settings.

**Primary Dependencies**: none new. `kubectl` and `git` are the person's.

**Storage**: board schema, one step (the next free `SCHEMA_VERSION`, 5 today; spec 008 T034 and specs
012, 030 and 045 also want one): `tasks.kube_context`, `kube_namespace`, `pod_name`, `remote`,
`pushed_sha`, `cleanup_state`. The per-context disconnect setting and the per-context observation are
`kv` rows in the workspace store (`crates/block-engine/src/store.rs:477`), so no workspace step.

**Testing**: pure unit tests on the composer; `crates/tervin-app/tests/pod_launch.rs` and
`crates/agent-runtime/tests/isolation_pod.rs` against a real cluster only when
`TERVIN_TEST_KUBE_CONTEXT` names one, returning early, naming what was absent, without the variable,
without `kubectl`, without an answer from that context, or without the test image on the node
(`imagePullPolicy: Never`). No test reads or uses the current context. On this machine the owner may
set `TERVIN_TEST_KUBE_CONTEXT=orbstack`; nothing sets it for them. The ACP peer is the Python one from
`crates/agent-runtime/tests/acp_session.rs`, baked into a test image built from a committed
Dockerfile.

**Constraints**: no cluster contacted at startup or on a timer; every `kubectl` call pinned; the
manifest applied equals the previewed one byte for byte; Secrets by name only, existence checked with
`-o name`; nothing copied over the worktree; no process state without a `kubectl` answer in this
connection; `cargo test --workspace --no-fail-fast` green with no `kubectl` and no cluster (SC-006).

**Scale/Scope**: one new module and its tests, edits to `isolation.rs`, `tervin-core/src/work.rs`,
`tervin-work`'s model and store, `work.rs`, the modal, the card, Settings, three documents.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | `Supported` per context only after the observation; "this cluster accepted the NetworkPolicy and did not enforce it" when a fixture Service was reachable; Claude Code in a pod is "observed, not gated"; egress to public hosts is said to be open. |
| II Real-thing testing | Pass | A real cluster and a real ACP peer over a real `kubectl exec`, gated behind a variable naming a test context. |
| III Consent | Pass | Context, namespace, image, Secret names, manifest and NetworkPolicy shown whole before anything is created; the push line shown before it runs. |
| IV Gate integrity | Pass with required review | Vocabulary, schema, IPC, outbound spawns and the exec gate path: T002 before every `[REVIEW]` task. No hook answers `allow`. |
| VII One list | Pass | `Isolation` stays one enum; `Reach` is spec 045's type, not a copy. |
| VIII Smallest change | Pass | `kubectl` as a subprocess, `LaunchConfig` wrapped as 008 wraps it for `docker run -i`. |

## Spec claims checked against the tree

Verified by symbol at `5049452`: `Isolation` (`crates/tervin-core/src/work.rs:165`) with `Worktree`,
`Container`, `Gvisor`; `ISOLATION_UNMET` (`crates/tervin-app/src/work.rs:3377`) and
`ISOLATION_SEGMENT_UNMET` "Phase 4" (`:3385`), applied at `:3695`, `:3789` and in `attempt_launch`
(`:3832`, refusal at `:3848`); `task_launch` (`:4087`); `LaunchConfig` with `extra_args` and `env`
(`crates/agent-runtime/src/runtime.rs:255`, `:276`, `:298`); `Located`'s four arms; the Codex
app-server adapter; nothing spawning `kubectl` (the only hits are the classifier's samples and test
text in `commands.rs`, `explain.rs`, `saved.rs`, `aliases.rs` and `workspace_dir.rs`).

### Already built

- **Spec 008's container half of `crates/agent-runtime/src/isolation.rs`** (845 lines): `Probe`,
  `Plan::for_worktree`, `wrap` (the `docker run -i` seam), `Network::Bridge` with the sentence
  "network: bridge, egress open", `unmet`, `observe`, and the sentences `COULD_NOT_CHECK`,
  `NOT_INSTALLED`, `DAEMON_NOT_ANSWERING`. 008 has 15 of 44 tasks done; its launch wiring (T019), its
  schema step (T034) and its IPC (T036) are open.
- None of US1 to US6's own work: no `Pod` arm, no composer, no `kubectl` spawn, no pod fields.

### Where the spec is wrong or stale

1. **`crates/agent-runtime/src/isolation.rs` exists.** The spec says it does not. The pod composer goes
   beside it as a submodule and reuses its `Probe` shape and its unmet-sentence pattern.
2. **Line numbers moved**: `attempt_launch` is `:3832` (not `:3809`), `task_launch` `:4087` (not
   `:4050`), the refusals `:3377` and `:3385` (not `:3356`, `:3363`), `LaunchConfig` `:255` (not `:223`).
3. **The outbound table has nine rows**, not the count the spec implies; the pod adds three (`kubectl`,
   `git ls-remote` for the pinned-commit check, `git fetch`), not two. US1.4 needs to know whether the
   SHA is the tip of a branch on the remote, and only `ls-remote` answers that without fetching.
4. **The owner's network decision for containers (2026-11-15) is "open, and the preview says so".** The
   spec's FR-010 goes further for a pod and excludes the cluster's own addresses. This plan keeps
   FR-010's exclusion, says public egress is open in the same words 008 uses, and asks whether the
   exclusion should stay (Q7).
5. **"Disconnect setting per context" matches the owner's "per host"** with "wait" as default; the
   deny-only choice stays unselectable, as the spec says.
6. **A stored `Isolation::Pod` is a format change an older build cannot read** without a schema step
   telling it so; spec 046 T014 makes the older build name the row. This plan's schema step carries
   the arm, so a build at 5 refuses the file rather than misreading a row.
7. **Claude Code in a container is still an open owner question** (008 T002, default "allowed, drawn
   observed"). The pod follows that answer.

## Where each interface task lands after spec 048

| Slot | 048 screen | 048 phase |
|---|---|---|
| The Pod segment and its whole preview; the push line | `LaunchModal` (048 T067) | 4 |
| Reach, Reconnect, Push from pod, Fetch, the uncommitted count | Board card (048 T060) | 4 |
| The fetched branch in Review | Review (048 T073) | 5 |
| Per-context disconnect setting, the per-context capability, "List Tervin's pods" | Settings, Advanced, beside 008's isolation controls (048 T091) | 6 |

## Open questions

Each with this plan's default:

- **Q1** Where Pod sits in the tier order. Default: satisfies a Container minimum only on a context
  observed under US5, never a gVisor minimum. T027.
- **Q2** A relay in the pod that keeps a turn alive across a disconnect, or resume-only? Default:
  resume-only. T028.
- **Q3** Copy the worktree in through the API server? Default: not built. T029.
- **Q4** Who pushes. Default: a press per run, with the line shown. T030.
- **Q5** A lifetime bound on the pod. Default: `activeDeadlineSeconds` of 12 hours, a placeholder
  marked as the owner's to replace, so a pod Tervin lost entirely does not run for ever. T031.
- **Q6** Launch without a NetworkPolicy where RBAC forbids creating one? Default: refuse, naming the
  verb and the resource. T032.
- **Q7** Keep FR-010's exclusion of the cluster's own addresses, or leave pod egress fully open like a
  container's? Default: keep it, and say public egress is open. T033.

## Project Structure

### Documentation (this feature)

```text
specs/047-agents-in-pods/
├── spec.md
├── plan.md          # this file
├── review-gate.md   # written by T002
└── tasks.md
```

### Source Code (repository root)

```text
crates/tervin-core/src/work.rs                     # Isolation::Pod
crates/agent-runtime/src/isolation.rs              # becomes isolation/mod.rs, or keeps its file with `mod pod;`
crates/agent-runtime/src/isolation/pod.rs          # NEW: manifest, NetworkPolicy, argv, wrap for exec
crates/agent-runtime/tests/isolation_pod.rs        # NEW
crates/agent-runtime/tests/fixtures/pod/Dockerfile # NEW: git, sh, python3, the ACP peer
crates/tervin-work/src/{model,store}.rs            # pod fields, one schema step
crates/tervin-app/src/pod.rs                       # NEW: probe, launch, reconnect, push, fetch, list, delete
crates/tervin-app/src/{work,lib}.rs                # preview reshape, commands registered
crates/tervin-app/tests/{pod_launch,nothing_leaves_this_machine,capability_surface}.rs
ui/src/components/LaunchModal.tsx, ui/src/surfaces/{board,settings}/, ui/src/lib/api.ts
docs/ARCHITECTURE.md, docs/AGENTS.md, SECURITY.md
```

## Complexity Tracking

| Departure | Why | Simpler alternative rejected because |
|---|---|---|
| Launch tasks wait on spec 008 T019 | 008 owns the probed-tier seam in `prepare_launch` | A second seam for pods would be a second launch path, which 008's review exists to prevent |
| A committed test image Dockerfile | US2's deny must be observed in a pod, and the image must be on the node | Pulling a public image is a network call by the test and a moving target |
