# Spec 031 design review: ipc, round 1

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-17-031-review-brief-ipc.txt` (codex-cli 0.169.0; 125,128 tokens) against 3756c587 on wave-4-031-arena. The final answer is recorded below unedited.

```

Reviewed `wave-4-031-arena` at `3756c587`. No files changed; no tests run. The findings below concern the proposed implementation, not existing arena code.

1. **P2 — The verdict wrapper needs serialization beyond `give_verdict`’s mutex.**  
   **Input:** Task `ARE-1`, Container isolation, running lanes A and B on installed profiles `codex-a` and `codex-b`, with supported models. A is picked and the Task is in Review. `task_verdict(Approve)` snapshots B as the loser; concurrently, `arena_pick(B)` changes the Task. The wrapper stops B, then `give_verdict` reads B as the winner. A’s container remains running, so quarantine refuses the approval.

   Proposal 5’s original order also refuses Approve whenever a loser has an unremoved container record. The contract already corrects that ordering at [ipc.md:97](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/contracts/ipc.md:97), but does not specify how the winner remains stable across it. The relevant checks are [work.rs:1375](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:1375), [work.rs:1447](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:1447), and [containers.rs:68](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/containers.rs:68).

   **Required design:** use an outer arena-operation guard, shared by picks and conflicting lifecycle operations. Under that guard, validate the Task, requested gate, pick and note **before stopping anything**; confirm loser shutdown; call unchanged `give_verdict`; then finish lane bookkeeping and cleanup. Do not hold the existing verdict mutex while calling `give_verdict`, which acquires it itself. Specify one lock order.

   Reject must stop loser containers too while retaining their checkouts. Send back must stop losers before the Task can become available for another launch. Missing registrations do not prove container removal; unresolved records must continue to refuse the verdict.

2. **P2 — A verdict currently binds to the Task read during submission, not the pick displayed in Review.**  
   **Input:** Task `ARE-2`, Worktree isolation, lanes A/B on installed ACP profiles `peer-a`/`peer-b`. Pick A, move the Task to Review, and call `gate_list`; the window displays A. Another window calls `arena_pick(B)`. The first window submits `gate_answer(gate, Approve)`. Its request carries only the gate ID, verdict and note. The host reads B and merges B.

   A later pick is explicitly permitted by [ipc.md:90](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/contracts/ipc.md:90). Review retains its listed Task, but submits no checkout or pick identity at [useVerdict.ts:98](/Users/quintinbotes/Projects/tervin-w4-031/ui/src/surfaces/review/useVerdict.ts:98). The equality check at [store.rs:2385](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-work/src/store.rs:2385) compares against the host’s newly read Task; it cannot detect this stale window.

   **Required design:** refuse replacement picks while a Pr gate is pending, and all picks on archived/terminal Tasks or during a verdict. If the first pick remains available in Review, require a fresh Review listing afterward. Return a reviewed pick identity/revision from the listing and require it on both verdict commands; check it under the outer guard before effects. Window-only reachability is sufficient for recording `MoveActor::Person`; it does not solve stale consent.

3. **P2 — A recorded approval can return an error before the wrapper stops Worktree losers.**  
   **Input:** Task `ARE-3`, Worktree isolation, A/B on `peer-a`/`peer-b`. A has a committed change plus an untracked file; B remains running. Pick A, move to Review, approve. The squash and board commit succeed. Winner cleanup refuses the untracked file, so `give_verdict` returns `verdict_cleanup`. A wrapper that propagates that error before its “then stop losers” step leaves B running after the Task is Done.

   This is an existing, intentional partial-success result at [work.rs:1475](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:1475); the proposed sequence is [plan.md:146](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:146).

   **Required design:** distinguish “no verdict recorded” from “verdict recorded, later effect failed.” Complete loser shutdown and bookkeeping for a durably recorded verdict even when `give_verdict` returns an error afterward. Associate recovery with that exact decision, and report incomplete cleanup without inviting another approval. A Git commit followed by a failed board commit still requires reconciliation, as today.

4. **P2 — Archive cannot reuse ordinary retirement unchanged while promising to keep loser branches.**  
   **Input:** Task `ARE-4`, Worktree isolation, A/B on `peer-a`/`peer-b`, both clean at the base commit. Pick A, move to Review, Reject with a note, then archive. T027 routes lane cleanup through `retire_unowned_worktree`. Once archival releases ownership, that reaches `retire_worktree`, which removes the checkout and executes `git branch -d`; B’s branch is merged already, so deletion succeeds. That violates the promised loser-branch retention.

   See [tasks.md:104](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/tasks.md:104), [work.rs:1751](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:1751), and [commands.rs:4309](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/commands.rs:4309).

   **Required design:** distinguish ownership lookup from authorized arena cleanup. Stop Thread must recognize a lane by Thread claim **or** checkout path, including when completion metadata was never written. After confirmed shutdown it returns `WorktreeOutcome::Kept`, naming the Task and lane; it retains the checkout registration. Shutdown uncertainty returns an error and retains ownership.

   Archive must enumerate every retained lane, check each lane’s lifecycle, and remove eligible checkouts non-force through a path that preserves loser branches. Merely making every retained lane an owner would instead prevent archive cleanup indefinitely.

5. **P2 — The container reaper also needs lane-aware claim release.**  
   **Input:** Task `ARE-5`, Container isolation, A/B on `codex-a`/`codex-b`. A starts successfully. B’s launch returns `container_unconfirmed`, retaining its lane claim and port. The launcher hands B to the reaper; a later pass confirms removal. The existing reaper retires B’s checkout but calls `release_task_launch`. Since `tasks.thread_id` does not name B, that update releases nothing. B’s lane claim remains open after cleanup.

   The uncertain-launch path deliberately retains ownership at [work.rs:4695](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:4695). Recovery currently releases only Task claims at [containers.rs:341](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/containers.rs:341); cleaned-mark ownership also checks only `tasks.thread_id` at [containers.rs:354](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/containers.rs:354).

   **Required design:** extend deferred recovery to locate and release the matching lane claim and allocation, update its outcome, and retain uncertainty when ownership cannot be established. `arena_launch` must hand **each** uncertain lane to the reaper, matching [task_launch’s handoff](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:5088). The four synchronous `LaunchSlot` dispatches are insufficient.

6. **P2 — `task_delete` can erase the only board ownership records for running lanes.**  
   **Input:** Task `ARE-6`, Worktree isolation, running A/B on `peer-a`/`peer-b`, before any pick. Call `task_delete(ARE-6)`. There are no container records, and `tasks.thread_id` is null. The host’s live-thread guard passes; deletion cascades through the proposed lane rows. Both agents remain running, with neither a Task nor a lane row naming them.

   The host checks only the Task’s Thread at [work.rs:2911](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:2911), then deletes at [work.rs:2921](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:2921). The proposed cascade is [data-model.md:20](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/data-model.md:20).

   **Required design:** add `task_delete` to the affected host surface. Check lane ownership and lifecycle, and serialize deletion against lane launch claims. Refuse deletion while a lane is claimed, running, uncertain, or still owns a checkout requiring reconciliation. A window’s missing observation must not authorize deleting that ownership.

7. **P3 — Specify partial launch results using process-start facts.**  
   A completion-write failure is not a failed start. `attempt_launch` returns a launched session plus problems at [work.rs:4667](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:4667), and registration retains the session even if Thread persistence fails at [commands.rs:5276](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/commands.rs:5276).

   `ArenaLaunched` should explicitly identify every confirmed started lane, its Thread and actual placement, with lane-attributed persistence problems. Register those sessions and continue the other lanes. Do not mark them `failed`, release their claims, or return an “nothing started” error because registration reported a persistence problem.

   The pre-start lane claim already names the Thread, so a failed finish write **alone** does not orphan it. Finding 6 supplies the concrete path that does. `container_unconfirmed` must remain a distinct uncertain result, including when no lane was confirmed started.

8. **P3 — Fetch once is correct; bind the skip to the retained arena preparation.**  
   Fetch and validate the shared base once before claims, then create every checkout from the retained SHA. Skip both repeated fetches and repeated checks of a moving base ref inside lane attempts. A private arena preparation value is preferable to an unrelated caller-controlled “skip fetch” flag.

   Single launches retain their existing fetch behavior. This does not change the destinations, payload or consent boundary of [SECURITY.md:153](/Users/quintinbotes/Projects/tervin-w4-031/SECURITY.md:153); clarify “once per arena launch” there. Research R3 and the plan’s performance paragraph still describe preview fetches and should be corrected: [research.md:44](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/research.md:44), [plan.md:48](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:48).

9. **P3 — Effort belongs per lane; repeated models remain valid.**  
   Validate each model/effort pair against its own runtime at preview and submission, retaining the current checks at [work.rs:4156](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:4156) and [work.rs:4371](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:4371). Two lanes differing only in effort are sound comparisons; identical selections are also valid repeated attempts. Display effort beside each lane so the distinction remains visible.

10. **P3 — One press is enough, but it should explicitly name the number of agents.**  
    Use “Launch 3 agents,” with visible copy explaining that each agent independently uses the selected model’s quota. Keep “No cost basis in this build”; unknown cost is not zero cost.

    Bind the entire ordered draft and retained preparation to one single-use, project-scoped arena ticket: count, profiles, models, efforts, Role, isolation, base and prompt. Any change requires another preview, following [Launches::take](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:3912). No additional confirmation dialog is necessary.

11. **P3 — Per-listing tree resolution is acceptable initially; recording once at lane completion is not equivalent.**  
    `resolve_tree` reads committed branch content at [git-service/lib.rs:500](/Users/quintinbotes/Projects/tervin-w4-031/crates/git-service/src/lib.rs:500). A person can subsequently commit or graft changes into an ended lane. A completion-time value would then be stale.

    Keep the reads off the async executor and represent missing refs as unavailable. Four lanes bounds one arena, not the entire board; measure before claiming the refresh cost is acceptable at scale. Batch or cache by branch-tip commit if needed. Equal trees support “identical committed diffs,” not equality of uncommitted files.

12. **P3 — Arena-only neutral prompt lines satisfy FR-003 without changing ordinary launches.**  
    `with_port` makes the environment reference true at [runtime.rs:439](/Users/quintinbotes/Projects/tervin-w4-031/crates/agent-runtime/src/runtime.rs:439). Keep a shared renderer with an arena mode.

    Also explicitly require one common Task/criteria snapshot and equality of the complete rendered prompt across preparations; equal base SHAs alone do not establish that. Retain the approved bytes and submit them unchanged, rather than treating neutral Branch/Port lines as sufficient proof. The current recomposition point is [work.rs:4565](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:4565).

13. **P3 — The proposal adds no automatic transfer of lane contents between agents.**  
    The judge preparation names criteria and paths, not lane output, diffs or file contents: [research.md:120](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/research.md:120). Keep judge launch separately previewed and consented; do not attach contents or forward recommendations automatically.

    A judge’s subsequent read-tool requests are a distinct disclosure path that its consent must explain. `{read}` limits editing; it does not mean that read content stays off a provider connection. The existing distinction between Tervin and an agent’s own network traffic remains [SECURITY.md:157](/Users/quintinbotes/Projects/tervin-w4-031/SECURITY.md:157). No hook `allow` path is needed.

**NO-GO for starting T009–T011, T014, T020, T026, T027 and T029 on this design.** Amend it to specify the outer lifecycle guard and lock order; reviewed-pick binding and pick-state restrictions; cleanup after durably recorded verdicts that return errors; lane-aware stop/archive/delete ownership with loser-branch retention; lane-aware container recovery; explicit started-versus-uncertain launch results; and complete retained prompt/ticket consent, visibly naming N. `give_verdict`, `squash_for_verdict` and `cleanup_approved` can remain untouched. T034 remains blocked on spec 012.
```
