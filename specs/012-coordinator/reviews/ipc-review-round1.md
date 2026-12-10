# Spec 012 design review: ipc, round 1

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-17-012-review-brief-ipc.txt` (codex-cli 0.169.0; 114,610 tokens) against 20a01240 on wave-4-012-coordinator. The final answer is recorded below unedited.

```

Reviewed `wave-4-012-coordinator` at `20a012404ad0e27b8f733f2279237537956e2208`. No files changed; no tests run. These are findings against the proposed design, with the board-schema proposal taken as given. The already-built Plan-gate launch refusal is outside this review.

**B1 — Proposed rows carry Roles**

**P2 — The Role scope check must share the filing transaction.** Concrete interleaving:

1. Window A calls `plan_gate_approve` for project A with `tasks: [{title: "Implement", body: "", roleId: "r"}]`. Role `r` has `project_root = ''`; A’s proposed `board.roles(project)` read accepts it.
2. Window B saves `r` through `role_save` in project B, binding the legacy Role to B.
3. A calls `Store::file`. It writes A’s Task with `role_id = r`: the foreign key checks existence, not project membership.

That produces exactly the cross-project assignment the proposed validation promises to refuse. Saving binds legacy Roles to the current project; filing currently copies `NewCard.role_id` without rechecking its scope. References: [work.rs:3180](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/work.rs:3180), [store.rs:858](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:858), [store.rs:1534](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:1534).

The answers to the three questions are:

- **Keep Roles out of the digest under the explicitly specified replay contract.** Approval files once; later Role selections do not edit those cards. A misleading sequence exists with today’s notice: A files the plan with Coder; stale window B selects Reviewer and presses Approve; the host replays Coder’s cards, while the notice merely says the plan was already filed. The proposed explicit notice—“Already filed; these Role selections were not applied. Change Roles on the Board”—addresses that sequence. The digest itself need not change. References: [store.rs:2811](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:2811), [useSpecs.ts:425](/Users/quintinbotes/Projects/tervin-w4-012/ui/src/surfaces/specs/useSpecs.ts:425).
- **Refuse a first filing when a selected Role disappeared.** File nothing and identify the affected row. Substituting no Role changes what the person approved. A deletion after filing retains the existing `ON DELETE SET NULL` behavior; that is a separate operation.
- **Accept a legacy empty-root Role.** Both scoped Role readers intentionally include it. Approval must not implicitly bind it to a project. Reference: [store.rs:2257](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:2257).

**P3 — Specify replay before current Role validation.** An already-filed plan should replay even if a Role in the stale request has subsequently disappeared. Validate titles/bodies and the stored plan identity, resolve replay, then validate Roles transactionally only for a new filing. Replay returns current cards; it does not restore their original Roles after later edits or deletion. Reference: [store.rs:1410](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:1410).

**B2 — Pattern on the launch preview**

**P2 — Sharing a plan does not establish independence.** Concrete input: approve one plan containing “Add database column,” “Implement API using that column,” and “Implement UI using that API.” Their bodies state those dependencies, but no structured dependency rows exist. Previewing any card with two counted siblings makes `pattern` return `fan_out` and “3 independent Tasks.” The implementation only received a count; it cannot establish that claim. References: [coordinator.rs:106](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/coordinator.rs:106), [coordinator.rs:191](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/coordinator.rs:191).

Until dependency recording exists, say:

> “3 Tasks share this plan. Dependencies are not recorded or checked; parallel execution has not been established. Each merges on its own verdict.”

Do not return an unqualified `fan_out` classification from that count. Describing “independent” as meaning merely “not recorded as dependent” still makes the misleading claim.

**P3 — B2 can precede B3 with explicit provisional wording.** Supplying all six kinds means no target qualifies as maker-checker; that is honest. A readable rule can still yield a handoff description. Until tool sets exist, say that Role tool restrictions are unavailable and that a read-only checker has not been established. Retain the proposed “does not yet propose or launch a handoff” suffix. References: [coordinator.rs:175](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/coordinator.rs:175), [plan.md:191](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:191).

**P3 — One additional indexed count per preview is acceptable initially.** There is already an index on `(project_root, plan_id)`. Scope the count by project and a non-null plan identity, exclude the current Task, and define whether archived siblings count. The function adds one to its sibling count. Retain the result on the preview ticket; cross-preview caching is not required without a measured problem and an invalidation design. References: [store.rs:891](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:891), [coordinator.rs:199](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/coordinator.rs:199).

**B3 — Tool line on the launch preview**

**P3 — “Covers a whole kind” lacks a sound definition.** Concrete deciding fixture: an all-six Role plus an enabled deny rule:

```text
name = "no-fetch"
pattern = Prefix { prefix: "WebFetch " }
effect = Deny
```

`WebFetch https://example.com` matches; `WebSearch cats` does not. Removing `web` because a representative WebFetch action matched would falsely turn a partial restriction into a whole-kind subtraction. Conversely, a deny regex `^[\s\S]*$` covers every rendered action, including shell commands that contain no tool name.

The proposed inference algorithm is absent, so this is a design gap rather than an assertion that HEAD misclassifies those rules. Patterns match rendered action text; shell requests use the command itself, while other requests use a tool name and summarized input. References: [policy.rs:95](/Users/quintinbotes/Projects/tervin-w4-012/crates/rules-engine/src/policy.rs:95), [state.rs:2619](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/state.rs:2619).

The deciding tests must use the actual action renderer and policy evaluator. Require:

- `no-fetch` retains `web`; its matching requests remain denied individually.
- Disabled and non-deny rules remove nothing.
- A recognized universal denial removes every covered kind.
- Every recognized whole-kind form covers **all** supported actions in that kind, across the relevant runtime mappings.

Use a conservative, documented set of provable forms. Sampling tool names cannot prove coverage of arbitrary arguments or regexes. Ambiguous rules remain per-action restrictions.

**P2 — The proposed unconditional enforcement sentences overclaim before observation.** Concrete input: `launch_preview` for a fresh Claude session whose hook has never called in, or a fresh Codex app-server launch with an arbiter but no confirmed approval response. The proposed sentences say “enforced”; the existing capabilities say `Partial` and explicitly call the session unproven. Codex may also fall back to ungated `exec`. References: [claude/mod.rs:1084](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/mod.rs:1084), [app_server.rs:1365](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/codex/app_server.rs:1365).

All three gate descriptions must read **`Capabilities.native_permission_bridge`**, preserving its level and caveat:

| Runtime path | Required wording |
|---|---|
| Claude | Hook installed/intended, unproven before confirmation; enforced only on the session’s evidence |
| Codex app-server | Approvals bridge unproven before confirmation; retain its coverage caveat and fallback warning |
| Codex exec | Observed; no Tervin gate |
| ACP | Enforced **for requests made through `session/request_permission`**; calls made without asking are observed |

Claude’s `hooks: Supported` is not proof of a working permission bridge. ACP’s bridge is declared supported with the explicit limitation that the agent chooses which actions to ask about. References: [capability.rs:105](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-core/src/capability.rs:105), [acp/mod.rs:243](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/acp/mod.rs:243), [CLAUDE.md:233](/Users/quintinbotes/Projects/tervin-w4-012/CLAUDE.md:233).

Keep the proposed profile-argument conflict notice, including `--allowed-tools Edit` against a Role without `edit`; configuration does not upgrade enforcement.

**B4 — Handoff proposal on Task listing**

**P2 — Zero executed tests must not satisfy “tests pass.”** Concrete state: Task T points to Thread M, its rule is `to Reviewer when tests pass`, and M’s newest qualifying Block has `{passed: 0, failed: 0, skipped: 12}`. The proposed predicate produces “tests passed” despite no passing test. Require a completed successful Block with `passed > 0 && failed == 0`. For `test.completed`, also require a successful outcome; the event’s existence alone is insufficient. References: [plan.md:198](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:198), [model.rs:152](/Users/quintinbotes/Projects/tervin-w4-012/crates/block-engine/src/model.rs:152), [events.rs:459](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-core/src/events.rs:459).

**P2 — B4’s rule selection can contradict B2.** Concrete Role rules, in order:

```text
to Fixer when the Thread ends
to Reviewer when tests pass
```

Fixer has `edit`; Reviewer lacks it. `pattern` chooses Reviewer because maker-checker takes precedence. B4’s “first readable rule” chooses Fixer. After the Thread ends, the card proposes a different recipient from the launch preview’s declared pattern. Share one target-selection contract between both paths, or change both to the same documented precedence. References: [coordinator.rs:175](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/coordinator.rs:175), [plan.md:196](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:196).

**P3 — Keep the proposal in `task_list`; constrain the reads.** One IPC request with indexed local reads is reasonable for this application. The current listing already deliberately pays one criteria query per card to avoid per-card IPC. Read Roles once, query only applicable Threads, and fetch bounded evidence summaries rather than entire event histories. Existing workspace indexes cover Block and event Thread IDs. References: [work.rs:2777](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/work.rs:2777), [store.rs:328](/Users/quintinbotes/Projects/tervin-w4-012/crates/block-engine/src/store.rs:328), [store.rs:407](/Users/quintinbotes/Projects/tervin-w4-012/crates/block-engine/src/store.rs:407).

**P3 — Old evidence needs historical wording, not an arbitrary expiry.** An old passing Block can still support a proposal when its Thread remains the Task’s current maker and no handoff was sent. US4 expressly preserves proposals after the maker is gone. Say “tests passed in Block b12 on [date],” not that the current worktree passes now. Specify how later failed runs supersede that evidence; selecting the newest *qualifying* pass otherwise skips newer failures. Reference: [spec.md:67](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/spec.md:67).

**P3 — Evidence identity must represent events without Blocks.** `TestCompleted.block_id` is optional and `ThreadCompleted` has no Block ID. Make `blockId` nullable and provide an event reference, preferably through a discriminated evidence field. Also state the proposal-only limitation while handoff launch and `handoff.sent` remain unbuilt. Reference: [events.rs:465](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-core/src/events.rs:465).

**B5 — Role tools and board rules in Settings**

**P3 — The single-module name scan does not guarantee that rules cannot launch.** HEAD has no evaluator, so there is no existing board-rule launch defect to report. The current `work::move_task → Store::move_task` route only changes board state. However, an evaluator can call another helper without naming any forbidden symbol. Existing launch routes include:

```text
thread_start → launch_thread → start_thread_agent
thread_handoff_send → send_handoff → supplied launcher → launch_thread
```

None requires one of the four scanned names. References: [work.rs:2863](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/work.rs:2863), [commands.rs:4969](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/commands.rs:4969), [commands.rs:5763](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/commands.rs:5763).

Give the evaluator only a restricted effect interface: validated board move, scoped Role assignment, notification, and proposal storage. Do not give it `AppState`, a runtime registry, or a launcher callback. Keep the scan as a supplementary check and test all four effects against the real board, asserting no Thread, gate answer, verdict, or merge is produced.

**P3 — All four named transition sources should trigger evaluation.**

| Source | Required behavior and deciding case |
|---|---|
| Person’s drag | Include: otherwise “enters Ready → notify” misses the ordinary user move |
| Verdict’s move | Include: otherwise Approve entering Done misses “Done → notify” |
| Successful launch’s move | Include: otherwise “In progress → notify” never runs; evaluate after launch metadata commits, not when the claim is acquired |
| Rule’s move | Include: otherwise Ready → Backlog → Ready never exercises the specified loop guard |

Also include Spec-approval promotions and other committed status changes. Same-status no-ops must not fire. Use a bounded queue rather than recursive evaluation, preserve `Automation` attribution, and preserve the transition table’s pending-verdict refusals. References: [store.rs:2038](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:2038), [store.rs:1879](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:1879), [store.rs:2490](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:2490), [work.rs:2538](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/work.rs:2538).

Rejecting a **move action targeting** `in_progress` does not prohibit a rule from reacting to entry into that status. A rule move must never acquire verdict authority merely because its destination is also reachable through a verdict.

**P3 — Specify an input draft distinct from the stored automation row.** `automation_save` and `automation_list` must derive the project from `AppState`. An edit ID must resolve within that project **and `kind = board`**. The host owns `kind`, project, actor attribution, creation timestamps, `sub`, `tripped_at`, and `tripped_count`. Referenced Roles must pass the same project/legacy scope rules as B1.

An ordinary editor save must preserve a tripped rule’s disabled state. Re-arming needs an explicit user intent, checked against the current trip state; a stale editor’s `enabled: true` must not silently undo a trip. Reference: [spec.md:115](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/spec.md:115).

The six-word validation for `RoleDraft.tools` is appropriate. Keep schema-level tool/policy reconciliation under its separate review.

All parts must retain the stated atomic IPC/API commits. The new automation wrappers also need an external reference to satisfy export reachability; updating registration and adding unused wrappers alone is insufficient. Reference: [exports.reachable.test.ts:26](/Users/quintinbotes/Projects/tervin-w4-012/ui/src/lib/exports.reachable.test.ts:26).

| Part | Verdict for starting code | Required design change |
|---|---|---|
| **B1** | **NO-GO** | Validate Role scope inside the filing transaction after replay resolution; specify replay’s Role notice and behavior after deletion |
| **B2** | **NO-GO** | Stop deriving independence/fan-out from plan membership; specify provisional tool wording and exact sibling-count semantics |
| **B3** | **NO-GO** | Define sound, conservative whole-kind coverage and preserve permission-bridge levels, observation requirements, and runtime caveats |
| **B4** | **NO-GO** | Exclude zero-test/unsuccessful evidence; align rule selection with B2; define supersession, historical wording, and event-only evidence identity |
| **B5** | **NO-GO** | Define restricted evaluator effects, all committed transition triggers, and a scoped draft with explicit re-arm intent and host-owned trip fields |
```
