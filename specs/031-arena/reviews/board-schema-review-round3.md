# Spec 031 design review: board-schema, round 3

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-17-031-review-brief-board-schema-round3.txt` (codex-cli 0.169.0; 124,219 tokens) against a986590e on wave-4-031-arena. The final answer is recorded below unedited.

```

**NO-GO: one P2 remains in verdict-attempt attribution across independent connections.** The revised unobserved-pick Reject rule meets round 2’s ownership requirement.

Reviewed `a986590e797e50cbaae71e45ced48db1cca49b71` on `wave-4-031-arena`. No files changed; no tests run. The code under `crates/` and `ui/` is unchanged from `3756c587`.

1. **P2 — An invocation can close the arena under another invocation’s attempt id.**

   `arm_arena_verdict` permits replacing an existing arm whenever the arena is not closed. `decide_verdict` then consumes whichever id is currently on the row, without identifying its caller. Immediate transactions serialize those individual operations, but do not bind an arm to its subsequent decision. The plan explicitly permits the later arm to win and relies on an `AppState` mutex around the invocation. That mutex is local to its host. See [plan.md:573](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:573), [plan.md:610](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:610), and [plan.md:412](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:412).

   **Concrete input:** T is unarchived and `in_review`, with one pending Pr gate. Its arena R is `open`; A is picked. A and B are both stopped, claims ended, checkouts `present`, and ports retained. T’s four launch columns name A. Two hosts have independent arena/verdict mutexes and connections to the same board. Neither needs a Thread registration because both claims have ended.

   Execute:

   1. Invocation X validates **Reject**, with a note, and calls `arm_arena_verdict(R, X)`.
   2. Invocation Y validates **Approve** against the same still-current Task and calls `arm_arena_verdict(R, Y)`.
   3. X calls unchanged `give_verdict`, which calls `decide_verdict(..., Reject, ...)`. Its transaction cancels T and records Reject, but closes R with **`verdict_attempt = Y`**.
   4. Y calls `give_verdict`. T is now cancelled, so it refuses and records no approval.
   5. Under given rule (c), Y reads R as closed by Y. Its requested operation was Approve, so the specified recorded-Approve cleanup removes B’s clean checkout, although the recorded decision was Reject.

   X recorded the verdict but is not named; Y is named although it recorded none. The unchanged refusal and store call are at [work.rs:1409](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:1409) and [work.rs:1467](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:1467); the resulting cleanup follows [contracts/ipc.md:241](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/contracts/ipc.md:241).

   **Required design change:** make ownership of the entire arm–decision–classification interval exclusive across hosts sharing the board, or define an attempt-ownership protocol that prevents replacement while its caller can still decide. Specify failed-attempt retry and crash behavior. Merely requiring a non-NULL arm or checking the final id is insufficient.

   **Deferral required under this round’s cap:** defer arena verdict execution, including its transactional lane handoff and verdict-dependent cleanup. Arena Tasks must then refuse verdicts; dropping only the attempt column or cleanup would leave the attribution defect. This keeps **IR2-3 OPEN, P2**.

2. **P3 — Define path identity for checkout reconciliation.**

   Reservation stores the preview’s pathname, and `finish_arena_lane` does not replace it with Git’s observed pathname. Existing preview code joins the supplied worktree root directly, while Git explicitly resolves symlinks, including macOS `/var`. See [data-model.md:100](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/data-model.md:100), [work.rs:4108](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:4108), and [git-service/src/lib.rs:660](/Users/quintinbotes/Projects/tervin-w4-031/crates/git-service/src/lib.rs:660).

   The abstract requirement “Git’s list does not name the path” can be implemented correctly, so this is a specification clarification, not a demonstrated mandatory failure. Add a task defining physical-path comparison, retaining uncertainty when identity cannot be established, and testing a symlinked worktree root after a refused finish. A different pathname spelling must not establish absence.

The requested prior-finding dispositions are:

| Finding | Severity | Status | Reason |
|---|---|---|---|
| BR2-1 | P2 | **CLOSED** | Given (a), Approve/Send back require observation; Reject preserves an open picked claim. [plan.md:539](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:539) |
| BR2-2 | P2 | **CLOSED** | Pick requires running/stopped, present checkout, retained non-NULL port, and no Task holding it. [plan.md:570](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:570) |
| BR2-3 | P2 | **CLOSED** | Failed/refused finish leaves `unknown`; Stop preserves it; deletion refuses it. [plan.md:567](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:567) |
| BR2-4 | P2 | **CLOSED** | Failure retains the recorded port while checkout is present/unknown. [plan.md:568](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:568) |
| BR2-5 | P3 | **CLOSED** | Rule 3 covers fresh files and upgrades from versions 1–4. [data-model.md:42](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/data-model.md:42) |
| BR2-6 | P3 | **CLOSED** | Exhaustion wording includes termination and checkout conditions. [data-model.md:202](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/data-model.md:202) |
| BR2-7 | P3 | **CLOSED** | T007 explicitly requires correcting the answered-gate comment. [tasks.md:69](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/tasks.md:69) |
| B3 | P2 | **CLOSED** | Both observed Send back paths retire the lane representation safely; unobserved ownership survives Reject. |
| B4a | P3 | **CLOSED** | The transfer and checkout gaps identified by round 2 are specified. The attempt-attribution defect above is separate. |
| B6a | P3 | **CLOSED** | Retention, release and exhaustion now agree. |
| B7 | P2 | **CLOSED** | Open claims and unsettled lane checkouts transactionally block deletion. [plan.md:575](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:575) |

For the remaining questions:

**2. Checkout.** At the specified observation level, I found no sequence producing false `absent` or moving a checkout out of `absent`.

A refused/failed finish, unwritten failure record, or interrupted launch leaves `unknown` and an open claim. A confirmed stop ends only the claim. Git refusing removal preserves `present`. Reconciliation operates only after the claim ends, when the attempt can no longer create its checkout. The conditional transitions remain safe across connections. See [plan.md:567](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:567) and [data-model.md:181](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/data-model.md:181).

Deletion cannot pass while a **lane-owned** checkout remains present/unknown. A checkout transferred to `task` is deliberately exempt: deletion can leave that historical lane pathname on disk under existing Task semantics. That is the explicit handoff, rather than false absence. The path-comparison clarification above remains a P3 task.

**3. Ports.** No two independent allocations can acquire the same held number through the specified allocators and pick. Every allocator reads the same union under an immediate transaction; pick requires an allocation still held and absent from every Task row.

A Task and **its picked lane** intentionally record the same number simultaneously. They represent one allocation, including after unobserved Reject. Historical port values on ended, absent lanes are not held allocations. Pick cannot resurrect one because it requires checkout `present`. See [data-model.md:187](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/data-model.md:187).

**4. Picked-lane ownership.** Taking (a) and (b), I found no authorized path that releases the claim without confirmed termination or an observed continuing Thread.

For non-live Send back, `give_verdict` confirms termination first. Live Send back transfers ownership to the continuing Task Thread. Delivery recovery confirms termination before calling `recover_ended_return`; recovery checks the matching Thread, status and latest decision before clearing it. See [work.rs:1502](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:1502) and [store.rs:2519](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-work/src/store.rs:2519).

**5. Attempt.** The cross-connection input in finding 1 answers **yes**.

For serialized invocations, the requested ordinary cases work:

- Squash failure in `before_commit` rolls back the arena close and verdict together; the separate arm remains on an unclosed arena.
- Successful Reject and either Send back close with the current arm.
- A subsequent invocation after an unsuccessful one replaces that arm.
- A later verdict on a reopened Task intentionally writes no arena history. It must bypass arena cleanup; the old marker describes the original closure only.

The rollback boundary is [store.rs:2492](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-work/src/store.rs:2492); the reopened-Task exception is [plan.md:596](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:596).

**6. D4.** Its consequence is accurate for both an unpicked lane and the still-open picked lane. Neither Git absence nor missing registration ends a claim. Failure requires an observed pre-start return; Stop requires confirmed termination; Approve/Send back require the observation specified in (a). Unobserved picked Reject preserves ownership. Nothing in this build reacquires the lost registration, so the indefinite retention cost is real. See [plan.md:630](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:630) and [plan.md:794](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:794).

**7. Reject on the unobserved pick.** Yes: the specified transaction cancels T and closes its arena while preserving A’s outcome, `ended_at`, checkout and port, and T’s `thread_id`, branch, worktree and port. Existing Reject retains the Thread column and does not write the other three launch columns; the amendment leaves the open picked lane untouched. See [store.rs:2440](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-work/src/store.rs:2440) and [plan.md:574](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:574).

No later valid sequence listed loses A:

- Its open claim blocks launch, deletion and checkout reconciliation.
- The closed phase blocks pick, arm and launch-finalization operations.
- Reopening changes Task status, not lane ownership. Given (a), Approve/Send back still refuse; another Reject writes no arena state.
- Recovery cannot clear this alias: the latest decision is Reject.
- Given (e), archive skips the alias’s Task cleanup; given (d), it does not reconcile an open claim.
- Other allocations continue counting A’s port.

Thus A remains running/open/present with its number held indefinitely. D4 accurately states that cost.

**NO-GO for T004–T007 on the current design.** Resolve the cross-host attempt-ownership protocol, or defer arena verdict execution and its handoff/cleanup as described above. Turn the path-identity P3 into a task. T054 retains its stated landing dependency.
```
