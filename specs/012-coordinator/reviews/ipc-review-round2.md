# Spec 012 design review: ipc, round 2

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-17-012-review-brief-ipc-round2.txt` (codex-cli 0.169.0; 198,518 tokens) against 5aee66c7 on wave-4-012-coordinator. The final answer is recorded below unedited.

```

Reviewed `wave-4-012-coordinator` at `5aee66c7406d3f8853f9c1fe30d7551c882a0c37`. No files changed; no tests run. The neighbouring schema and approval designs are taken as given.

**B1 — Proposed rows carry Roles**

| Round 1 finding | Status | Assessment |
|---|---|---|
| B1.1 — P2, transactional scope check | **CLOSED** | The new-filing check and inserts share the immediate transaction. |
| B1.2 — P3, replay ordering and notice | **OPEN** | Ordering, deleted Roles, legacy Roles and returning current cards are settled. The notice has no workable carrier as specified. |

**P3 — `PlanGateResult.status` cannot carry the notice under the unchanged contract.** The amendment calls it a status sentence, but it is a Rust `TaskStatus` and a TypeScript `TaskStatus`. Moreover, the replay consumer ignores that field and displays its own fixed notice. Putting prose into it requires changing its type and consumer; merely adding `roleId` to `api.ts` does not deliver the notice. References: [plan.md:378](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:378), [work.rs:768](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/work.rs:768), [api.ts:5199](/Users/quintinbotes/Projects/tervin-w4-012/ui/src/lib/api.ts:5199), [useSpecs.ts:425](/Users/quintinbotes/Projects/tervin-w4-012/ui/src/surfaces/specs/useSpecs.ts:425).

There is **no offending first-filing interleaving** under the amended transaction. A competing save or delete commits before filing’s write lock, in which case validation sees it, or afterwards. A later binding can leave an existing Task holding a now-foreign legacy Role, but that is explicitly retained behaviour, not a violation at the filing’s commit. References: [store.rs:1400](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:1400), [store.rs:2204](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:2204), [store.rs:2336](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:2336), [plan.md:382](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:382).

The proposed notice is semantically true **about this replay**: it applied no Role selections. That remains true if the first approval originally used identical selections, or someone subsequently changed the cards’ Roles on the Board. Replay returns current cards and does not restore original assignments. Reference: [store.rs:1459](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:1459).

**B2 — Pattern on the launch preview**

| Round 1 finding | Status | Assessment |
|---|---|---|
| B2.1 — P2, unsupported independence | **CLOSED** | T047 removes the classification and sentence that claimed it. |
| B2.2 — P3, wording before tool sets exist | **CLOSED** | T012 explicitly waits for T016. |
| B2.3 — P3, sibling-count semantics | **CLOSED** | The count and its consumer are removed. |

These closures are supported by [plan.md:393](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:393), [tasks.md:67](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/tasks.md:67) and [tasks.md:129](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/tasks.md:129).

No kept sentence calls plan siblings independent or promises a merge set. Remaining references describe history or explicitly deferred work. `single` truthfully describes this Task’s coordination pattern; it does not assert that the plan contains only one Task.

The shared contract gives preview and card the same selection **for equal inputs**, not across later Settings changes. For example, with rules `to Reviewer` followed by `to Fixer`, deleting or renaming Reviewer—or binding a legacy Reviewer elsewhere—can make a later listing select Fixer. That is current-state recomputation, not the original precedence contradiction. No launch-time handoff-target snapshot is specified or needed to close that finding. References: [plan.md:399](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:399), [store.rs:2286](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:2286).

“Whose Role holds no edit” is true at preview time when selected from that Role’s stored set. It promises neither a read-only process nor successful runtime enforcement. The separate B3 defects do not invalidate this sentence.

**B3 — Tool line on the launch preview**

| Round 1 finding | Status | Assessment |
|---|---|---|
| B3.1 — P3, whole-kind coverage | **CLOSED** | D12 removes that inference entirely. |
| B3.2 — P2, enforcement overclaims | **OPEN** | Preserving capability levels is correct, but the mandatory wording still needs corrections. |

Reference: [plan.md:421](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:421).

**P2 — Codex’s verbatim note promises a person an answer opportunity that the amended arbiter removes.** Concrete input: preview and launch Task T on Codex’s app-server under a Role with `tools = ["read"]`; Codex requests approval for `touch /tmp/tervin-review-probe`, without network/grant/stdin fields. The request reaches the arbiter as `shell`. C1 refuses it before Rules or a person is asked. Yet the mandatory capability note says Tervin puts **each** such command to the person “to allow once or deny.” The refusal is correct; the preview’s promise is false. References: [app_server.rs:1117](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/codex/app_server.rs:1117), [app_server.rs:1349](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/codex/app_server.rs:1349), [plan.md:532](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:532).

Keep the capability level, but amend the adapter’s declared note to distinguish automatic Role refusals from requests presented for a person’s answer; then copy that corrected note verbatim.

**P3 — ACP’s clause omits `terminal/create`.** ACP execution through that route reaches `decide("execute", …)` even without a separate `session/request_permission`. The clause must include terminal commands alongside permission requests and host file writes. Its final “without asking” sentence should mean actions the agent performs itself, not actions it asks Tervin to execute. References: [plan.md:436](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:436), [acp/mod.rs:2230](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/acp/mod.rs:2230).

**P3 — Specify the pre-session capability source and Claude’s unknown-version case precisely.**

- **Claude:** use its runtime declaration before launch, not the session method cited in B3. The declaration is appropriately `Partial`. Fail-closed settings require a successfully recognised version; a failed version probe also produces settings without `onFailure: block`, even if the binary is actually recent. The clause must include that case. References: [claude/mod.rs:311](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/mod.rs:311), [claude/mod.rs:561](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/mod.rs:561), [claude/mod.rs:580](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/mod.rs:580), [hooks.rs:289](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/hooks.rs:289).
- **Codex app-server:** the pre-session declaration is `runtime_capabilities`, which preserves `Partial`, confirmation requirements and the possible exec fallback. The session’s `permissions()` explanation is not the preview source. References: [app_server.rs:1365](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/codex/app_server.rs:1365), [app_server.rs:1529](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/codex/app_server.rs:1529).
- **Explicit `codex exec`:** select the exec declaration, `Unsupported`, from the prepared profile’s mode. A generic `runtime.capabilities()` call instead returns the app-server-first `Partial` declaration. References: [codex/runtime.rs:252](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/codex/runtime.rs:252), [codex/runtime.rs:375](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/codex/runtime.rs:375), [codex/runtime.rs:482](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/codex/runtime.rs:482).
- **ACP:** `Supported` before a session exists is appropriate for the binding protocol bridge. It carries no note; the following coverage clause supplies the limitation. Reference: [acp/mod.rs:243](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/acp/mod.rs:243).

The Codex table clause itself accurately describes command admission and automatic file/network refusals; the exec clause is accurate. Claude’s all-tool hook matcher reaches the arbiter, including MCP names. Claude containers are already blocked on this command surface, so their absent hook is **not** a reachable counterexample here. References: [app_server.rs:1004](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/codex/app_server.rs:1004), [hooks.rs:292](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/hooks.rs:292), [work.rs:3506](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/work.rs:3506).

**P3 — T021 also needs an enforcement dependency.** It currently waits only for T016, although its clauses describe C1’s Role check. Make it wait for T020, so the line cannot land before the enforcement it describes. Reference: [tasks.md:81](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/tasks.md:81).

**B4 — Handoff proposal on Task listing**

| Round 1 finding | Status | Assessment |
|---|---|---|
| B4.1 — P2, zero-test success | **CLOSED** | Both accepted evidence forms require a passing test and successful completion. |
| B4.2 — P2, conflicting rule selection | **CLOSED** | Both paths use the same selection contract. |
| B4.3 — P3, listing reads | **OPEN** | Query count is bounded per applicable Task; scanned/materialised evidence is not. |
| B4.4 — P3, history and supersession | **OPEN** | Historical wording is settled; ordering and error supersession are incomplete. |
| B4.5 — P3, event identity and proposal-only limit | **OPEN** | Event identity is settled; the staged Launch action remains inconsistent. |

References: [plan.md:451](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:451), [tasks.md:94](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/tasks.md:94).

**P2 — An errored test run can leave the older passing proposal in place.** Concrete state: unarchived Task T’s maker Thread M has a completed passing test Block, followed by `cargo test` exiting 101 because compilation failed. The later Block has no `TestSummary`; no `test.completed` is emitted. Calling `task_list({filter: {}})` under the amended search finds the old summary and retains “Handoff ready,” despite B4 explicitly saying a newer errored run withdraws it. This is a normal producer path, not a hand-edited database. References: [plan.md:455](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:455), [claude/normalize.rs:1493](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/claude/normalize.rs:1493), [acp/normalize.rs:573](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/acp/normalize.rs:573), [codex/normalize.rs:854](/Users/quintinbotes/Projects/tervin-w4-012/crates/agent-runtime/src/codex/normalize.rs:854).

The design must either accept evidence that detects that superseding failure, or explicitly narrow the promise to the evidence it can recognise. Under rule 6, unsupported evidence cases should be dropped rather than implicitly claimed.

**P3 — “Newest” is not yet a complete ordering contract.** A Block has both `started_at` and `ended_at`; an event has `ts`. Existing Block “newest first” means **start time**, which need not order completions. Equal timestamps between separate runs have no specified tie rule. A linked event makes its Block authoritative, but does not specify the run’s ordering timestamp, or how an unfinished/no-summary Block affects the comparison. References: [model.rs:191](/Users/quintinbotes/Projects/tervin-w4-012/crates/block-engine/src/model.rs:191), [events.rs:25](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-core/src/events.rs:25), [block-engine/store.rs:995](/Users/quintinbotes/Projects/tervin-w4-012/crates/block-engine/src/store.rs:995).

Thus:

- An unlinked event is representable and can qualify.
- A linked event’s counts cannot override its Block.
- Separate runs at the same instant remain unspecified.
- An unlinked running Block is excluded by “finished Block”; a linked unfinished Block needs an explicit rule.

Define completion ordering and linked-run deduplication before comparison. Narrowing ambiguous cases to no proposal is sufficient; no new orchestration mechanism is required.

**P3 — Two queries do not bound the evidence search.** “Read until the first test summary” reads every Block when none has one. The Thread indexes locate a Thread’s rows; they do not index test-summary presence or completion ordering. Across A applicable Tasks, query count is at most `2A`, but work can grow with the sum of their histories. References: [plan.md:466](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:466), [block-engine/store.rs:328](/Users/quintinbotes/Projects/tervin-w4-012/crates/block-engine/src/store.rs:328), [block-engine/store.rs:407](/Users/quintinbotes/Projects/tervin-w4-012/crates/block-engine/src/store.rs:407).

Specify bounded summary projections and stopping/incomplete-result behaviour, including access to an event’s authoritative Block, or drop the evidence path requiring an unbounded host scan. Do not describe the existing Thread indexes as providing a fixed history-size bound.

**P3 — The historical line may remain after a panel handoff, but the available action must match the stage.** A panel send does not change the historical test observation, and today’s receipt cannot identify its source Thread. Keeping that observation is honest. However, T029 offers “Handoff ready” **with Launch** after T026 alone, before T028 implements claim transfer. The existing preview and claim refuse any retained `thread_id`, even after its maker ends. References: [commands.rs:5962](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/commands.rs:5962), [tasks.md:94](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/tasks.md:94), [work.rs:4131](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/work.rs:4131), [store.rs:1760](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:1760).

Before T028, make this an explicitly non-launchable proposal, or defer that action until T028. Also qualify the unconditioned “never proposed again” claim for panel sends while `handoff.sent` is absent. Reference: [spec.md:93](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/spec.md:93).

**P3 — The missing-target warning lacks a wire representation.** B4 requires “nothing is proposed and says so,” but `handoff: null` carries no warning, and the remaining `TaskCard` fields contain neither the selected rule nor its resolution failure. Give that host-decided warning a carrier, or defer the card warning and retain it only on B2’s existing `warnings`. References: [plan.md:451](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:451), [plan.md:483](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:483), [work.rs:554](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/work.rs:554).

**B5 — Role tools and board rules in Settings**

| Round 1 finding | Status | Assessment |
|---|---|---|
| B5.1 — P3, name scan insufficient | **CLOSED** | Restricted move-only effects, dependency direction and the real-file cascade test replace reliance on the scan. |
| B5.2 — P3, transition sources | **CLOSED** | Kept sources are covered; launch and creation reactions are explicitly removed. |
| B5.3 — P3, scoped draft and re-arm | **CLOSED** | The draft excludes stored ownership fields and requires acknowledgement of the current trip. |

Reference: [plan.md:486](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:486).

No draft field directly supplies a host-owned column. `id` selects a project-scoped row; `seenTrippedAt` acknowledges a stored trip rather than choosing its timestamp. Clearing trip fields after a valid re-arm is a host operation.

The crate boundary alone cannot prevent gate/verdict writes, because those methods also live in `tervin-work`. The **combined** design is sound: the evaluator receives only the transaction-scoped move effect, allowed destinations exclude Review and terminal outcomes, and the cascade test checks its writes. I found no retained path by which a rule launches, answers or requests a gate, records a verdict, or merges. References: [plan.md:504](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/plan.md:504), [store.rs:2060](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:2060).

The status-writer list is complete for current runtime paths:

| Operation | Fires rules? |
|---|---|
| Person’s move; Spec promotion | Yes, through `move_task` |
| Verdict status change | Yes |
| Retained Send back recovery | Yes |
| Successful launch’s status change | Explicitly excluded |
| Creation | Explicitly excluded |
| Archive, claim, release, allocation, ordinary update/patch | No status change; no firing |

References: [work.rs:2552](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-app/src/work.rs:2552), [store.rs:1815](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:1815), [store.rs:1832](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:1832), [store.rs:1877](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:1877), [store.rs:1911](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:1911), [store.rs:2102](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:2102), [store.rs:2482](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:2482), [store.rs:2551](/Users/quintinbotes/Projects/tervin-w4-012/crates/tervin-work/src/store.rs:2551).

T032 preceding T033 is honest: it installs storage and evaluation without claiming a usable Settings editor. T033 lands the commands, wrappers and actual surface together. Reference: [tasks.md:107](/Users/quintinbotes/Projects/tervin-w4-012/specs/012-coordinator/tasks.md:107).

All parts retain the atomic IPC/API commits and host-owned project, actor and gate decisions.

| Part | Verdict for starting code | Exactly what remains |
|---|---|---|
| **B1** | **NO-GO** | Preserve `status` as `TaskStatus`; specify a real notice path and its consumer. A fixed replay notice rendered from the existing host `replayed` answer can avoid another wire field. |
| **B2** | **GO** | Nothing further. Equality is for equal inputs, not an immutable recipient across Settings edits. |
| **B3** | **NO-GO** | Correct Codex’s person-answer promise; include ACP terminal execution; specify pre-session/path-specific capability selection and unknown Claude versions; order T021 after T020. |
| **B4** | **NO-GO** | Resolve errored-run supersession; define evidence ordering, ties and linked unfinished Blocks; bound fetched evidence; stage Launch behind T028; provide or defer the missing-target card warning and qualify panel-send suppression. |
| **B5** | **GO** | Nothing further within this IPC review’s scope. |
```
