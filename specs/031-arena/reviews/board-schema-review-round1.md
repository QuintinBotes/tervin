# Spec 031 design review: board-schema, round 1

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-17-031-review-brief-board-schema.txt` (codex-cli 0.169.0; 135,961 tokens) against 3756c587 on wave-4-031-arena. The final answer is recorded below unedited.

```

The batch-only table addition is sound for known schema histories. The proposed claim lifecycle and evidence contract need changes before implementation.

Reviewed branch head `3756c587`, read-only. One baseline correction: [ui/src/lib/arena.ts:24](/Users/quintinbotes/Projects/tervin-w4-031/ui/src/lib/arena.ts:24) already contains `laneCost`; no arena persistence code exists. No files changed or tests run.

1. **P1 — Finishing lane A invalidates lane B’s consented snapshot.**

   Input: Task T is `ready_for_agent`, with no claim. Both lane previews retain T’s same snapshot. Execute `claim_arena_lane(A)`, allocate A’s port, start A, then `finish_arena_lane(A)`. The proposed finish changes T to `in_progress`. The following `claim_arena_lane(B)` runs the shared snapshot check and rejects because current T differs from previewed T.

   This follows directly from the proposed sequential attempts and shared checks: [contracts/ipc.md:72](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/contracts/ipc.md:72), [research.md:8](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/research.md:8), and the existing comparison at [store.rs:1763](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-work/src/store.rs:1763).

   **Required change:** validate the consented Task, criteria and approval once while atomically reserving the arena and its candidate claims. Subsequent attempts must present membership in that reservation. Refreshing B’s expected Task from the database would also accept unrelated edits the person never previewed.

2. **P2 — The schema cannot identify which lanes belong to one arena.**

   Concrete state: T has lanes A, B and C ended as failed, and D open. There are no picks. This state can represent either:

   - One four-candidate arena, where A remains an eligible failed candidate.
   - An earlier failed A/B arena followed by a C/D arena, where A must be refused.

   With equal prompts and otherwise matching launch facts, the proposed columns do not distinguish these histories. “Another arena,” “the open arena,” candidate limits and judge membership therefore cannot be implemented reliably. Continuing letters identifies rows, not launches. See [data-model.md:19](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/data-model.md:19), [data-model.md:38](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/data-model.md:38), and [contracts/ipc.md:84](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/contracts/ipc.md:84).

   **Required change:** persist an arena identity and explicit membership, including its judges and picks. Persist enough phase information to distinguish launch preparation, picking and a completed verdict.

3. **P2 — Picking creates overlapping claim representations, and the winner’s claim has no complete retirement rule.**

   Input: A and B have started; both rows remain open. `pick_arena_lane(A)` sets `tasks.thread_id = A.thread_id` while A and B remain open. Now give Send back after A has ended. `decide_verdict(..., SendBack, live_thread=false)` clears `tasks.thread_id`; the proposed `end_arena_lanes` ends losers, leaving picked A open. Every subsequent ordinary launch is refused.

   The same leak occurs when Send back initially observes A live, but `recover_ended_return` subsequently releases its Task claim. The proposed lane lifecycle ends the picked winner only on Approve, and supplies no corresponding winner rule for Send back. See [data-model.md:32](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/data-model.md:32), [data-model.md:45](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/data-model.md:45), [plan.md:263](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:263), [store.rs:2440](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-work/src/store.rs:2440), and [store.rs:2543](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-work/src/store.rs:2543).

   Ending only the winner at pick does not establish exclusivity: the losers still have open claims. Ending every lane at pick would abandon their protection while they can still run.

   **Required change:** define one *logical owner* of T. My recommendation is that the arena owns T until the verdict, and `tasks.thread_id` is explicitly the picked lane’s alias during that period. `pick_arena_lane` changes that alias and appends the pick atomically; it need not reopen lanes. At the verdict, transactional store logic must retire the arena claims and either hand ownership to the live winner’s ordinary Task claim or release ownership after confirmed termination. Include the picked row in that rule, with conditional recovery for Send back.

4. **P2 — A pick can change the Task after its approval has committed.**

   Input: T is in Review, A is picked, and A/B remain open. Execute `decide_verdict(Approve)` for A; its transaction commits the approval and merges A. Before the wrapper ends the arena, execute `pick_arena_lane(B)`.

   The proposed pick checks still find an open arena and a candidate B. It appends a pick and copies B’s metadata onto an already approved Task, although A was merged. The existing Task snapshot comparison protects repicks *before* the verdict transaction, not this later call. See [contracts/ipc.md:84](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/contracts/ipc.md:84), [contracts/ipc.md:99](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/contracts/ipc.md:99), and [store.rs:2385](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-work/src/store.rs:2385).

   **Required change:** the verdict transaction must validate the expected arena/pick and close its picking phase. `pick_arena_lane` must reject once that phase closes. “A later pick” must mean before that arena’s verdict.

   **P3 — The remaining claim interleavings are underspecified.** The complete set of ownership-changing operations can be reduced to this table; repeated finishes and other intervening calls do not add another class:

   | Operation | Effect on Task claim / open lane claims |
   |---|---|
   | `claim_task_launch` | Sets Task claim only when neither representation is occupied |
   | `claim_arena_lane` | Adds a lane claim while Task claim is absent; needs arena membership |
   | `finish_*` | Must preserve ownership and verify its existing claim |
   | `pick_arena_lane` | As proposed, sets Task claim while lane claims remain open |
   | `release_task_launch` | Clears the matching Task claim |
   | `release_arena_lane`, `fail_arena_lane` | End the matching lane claim |
   | `decide_verdict` | Clears Task claim on non-live Send back; otherwise retains it |
   | `recover_ended_return` | Conditionally clears the returned Task claim |
   | `end_arena_lanes` | Ends its targeted lane claims |

   Thus the two claim calls exclude one another in either transaction order; the specified pick creates the overlap. A claimless state is reached by clearing the Task claim when no lane remains, or ending the last lane when the Task claim is absent. That is safe only when no protected agent can still start or continue.

   There is no valid claimless-running trace from the documented “release only before start” discipline alone. The new methods’ missing preconditions prevent a stronger exhaustive assurance. Specify identity checks, allowed predecessor states, pending-start handling, confirmed-stop requirements and delayed-call behavior. A failed finish must retain the claim, as today’s [store.rs:1833](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-work/src/store.rs:1833) requires. Transaction isolation cannot compensate for an incorrect release rule.

5. **P2 — Reusing a sibling’s schema number silently skips the arena migration.**

   Concrete input: sibling 012 writes a database stamped 6 without arena tables. Arena also builds with `SCHEMA_VERSION = 6`. Opening that file returns at [store.rs:698](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-work/src/store.rs:698); the batch never runs, and arena queries fail with missing tables. Merging both branches while retaining 6 preserves the defect.

   The migration cases are:

   | File | Result with an arena build at a genuinely new version |
   |---|---|
   | Fresh, version 0 | Skips numbered steps; batch creates the current schema |
   | Version 5 | Runs applicable later steps, then creates arena tables |
   | Versions 1–4 | Runs existing upgrades, including the version-3 repair, then the batch |
   | Unseen sibling version 6, build still at 5 | Correctly refuses as `FutureSchema` |
   | Sibling version 6, arena build also at 6 | Incorrectly returns before creating arena tables |
   | Sibling version 6, merged build at 7 with sibling history incorporated | Creates arena tables; sibling step 6 is already satisfied |

   No `UPGRADES` entry is needed for these new tables alone. However, raising the merged version to 7 does **not** repair a file written by a conflicting arena-only version 6: that file skips the sibling’s step 6.

   **Required change:** coordinate numbers before any runnable build consumes them, not merely at landing. If conflicting numbered builds have existed, add a new shaped repair covering both database shapes and fixtures for both. Preserve the step-before-batch constraint. See [data-model.md:7](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/data-model.md:7), [store.rs:41](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-work/src/store.rs:41), [store.rs:606](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-work/src/store.rs:606), and [store.rs:759](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-work/src/store.rs:759).

6. **P2 — A subsequent arena does not start with `tasks.port` NULL.**

   Input: T’s previous winner owns port 49152. Non-live Send back clears its Thread claim but retains its port. Start another arena: the proposed claims write lane rows, and allocations select other numbers. Nothing clears `tasks.port`, so T still contains 49152 throughout the new arena, contradicting FR-004. See [store.rs:2475](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-work/src/store.rs:2475), [spec.md:216](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/spec.md:216), and [plan.md:259](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:259).

   **Required change:** define the transition from an existing Task allocation into a new arena. Clear the Task column in the arena reservation transaction only with an explicit rule for retaining or releasing the previous allocation.

   **P3 — Port retention needs an explicit reclamation policy.** Include every recorded reservation in `taken`, including ended lanes whose worktrees are held or whose termination remains uncertain. `ended_at` alone is not evidence that a number is reusable. A failed attempt confirmed never started can release its allocation.

   Exhaustion is reachable: 4,096 retained four-candidate arenas consume all 16,384 numbers, even after their Tasks are archived; copied winner ports add no distinct numbers. Judges consume additional numbers. The next allocation returns `PortRangeExhausted`, currently saying every number belongs to a Task and instructing the person to delete a Task. See [ports.rs:16](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/ports.rs:16) and [store.rs:375](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-work/src/store.rs:375).

   Retention is a defensible local-machine policy, but the error must name lane allocations and offer a usable reclamation path, especially if deletion is restricted as below.

7. **P2 — Task deletion destroys outstanding lane cleanup ownership.**

   Input: Reject leaves T’s loser B with a recorded worktree containing uncommitted work. `delete_task(T)` executes its unconditional delete; the proposed cascades remove B and its cleanup/refusal history without removing anything on disk. Before a pick, the existing host check also misses running candidates because it consults only `tasks.thread_id`.

   See [data-model.md:20](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/data-model.md:20), [store.rs:2108](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-work/src/store.rs:2108), and [work.rs:2911](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:2911).

   **Required change:** refuse deletion transactionally while any lane claim remains or a recorded lane worktree has not been confirmed removed. Alternatively, preserve cleanup ownership independently of the deleted Task. Cascades are appropriate after those obligations are settled. Kept branches need not prevent deletion forever, since retaining them is deliberate.

   Thread and Run records can also retain paths, so this is loss of authoritative board ownership and cleanup state, rather than necessarily the last copy of a pathname.

8. **P2 — Saving unchanged criteria erases all lane evidence.**

   Input: criterion C belongs to T; `(B, C, observed_passing)` exists. Call `set_criteria(T, [the identical C])`. The method deletes C, firing the proposed cascade, then reinserts C. The evidence remains deleted and Review shows it open.

   This is independent of `INSERT OR REPLACE`: the existing explicit delete/reinsert has the same consequence. See [store.rs:2125](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-work/src/store.rs:2125), [data-model.md:77](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/data-model.md:77), and its ordinary caller at [work.rs:2975](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:2975).

   **Required change:** reconcile criteria in place by stable ID, deleting only removed criteria. Define whether changing a criterion’s text or `test_name` invalidates its earlier evidence; preserving the ID alone must not silently prove a changed requirement.

9. **P2 — `observed_passing` asserts more than the proposed observation establishes.**

   Concrete inputs:

   - C names test `parse`; B runs `cargo test parse_header`, whose summary is one passed and zero failed. R6 marks C observed passing although the distinct test `parse` was not selected.
   - B runs `cat fixtures/parse.log`, printing a previously captured passing summary. The command contains `parse`, so R6 again records observed passing.
   - Claude reports a parsed zero-test run with `outcome: Passed`. R6’s event path accepts it even though its Block path requires `passed > 0`.

   The summary has no test identities, and Blocks parse bounded excerpts regardless of command success. See [research.md:74](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/research.md:74), [plan.md:233](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:233), [model.rs:152](/Users/quintinbotes/Projects/tervin-w4-031/crates/block-engine/src/model.rs:152), [agent_blocks.rs:268](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/agent_blocks.rs:268), and [normalize.rs:1501](/Users/quintinbotes/Projects/tervin-w4-031/crates/agent-runtime/src/claude/normalize.rs:1501).

   **Required change:** either obtain evidence identifying the proving test, or name the weaker observation honestly: the exact command emitted output parsed as a passing summary. Store/display the command, counts, matching basis and excerpt limitation. A command substring is acceptable as a disclosed association hint; it is insufficient proof of a named test. Cargo’s substring filtering does not make this join sound. Apply consistent nonzero-count and command-outcome rules to both paths.

10. **P2 — Evidence pointers can become unresolvable despite the stated retention goal.**

    Input: a Claude command produces both a finished Block and `test.completed`. The Block observation upserts evidence as Block ID K; the later event upserts the same primary key with event ID E. Retention then deletes E and its raw payload. The durable row survives, but its evidence cannot be inspected.

    See [data-model.md:79](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/data-model.md:79), [research.md:85](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/research.md:85), and [block-engine/store.rs:1504](/Users/quintinbotes/Projects/tervin-w4-031/crates/block-engine/src/store.rs:1504).

    **Required change:** retain the necessary observation independently of event retention, or preserve a durable Block reference when available. An event ID alone does not preserve evidence.

11. **P2 — Judge report writes need scoped validation and immutable provenance.**

    Input: T has candidate B and criterion C1; another Task owns globally valid criterion C2. Judge J emits:

    ```text
    lane b: C2 met
    lane b: C1 met
    lane b: C1 met
    lane z: C1 met
    ```

    The proposed independent foreign keys permit `record_lane_criterion(B, C2, reported, ...)`: both IDs exist, despite belonging to different Tasks. A nonexistent criterion instead causes a foreign-key error. Duplicate valid lines target the same primary key. The design does not specify handling these different cases. See [data-model.md:76](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/data-model.md:76) and [research.md:78](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/research.md:78).

    **Required change:** the store must verify candidate kind, Task ownership, arena membership and the reporting judge’s membership. Unknown or out-of-scope references must produce no evidence row. Preserve diagnostics and continue processing valid lines; repeated identical assertions should be idempotent through an in-place conflict update, never `REPLACE`.

    Verbatim `note` is insufficient provenance by itself. For example, J first completes with `lane b: C1 met`, then completes another turn with different text. R6 overwrites J’s note while the earlier criterion row still points only to J’s Thread. After event pruning, its originating message is gone. Preserve each report’s message and completion identity immutably; keep mutable failure/cleanup notes separate. See [data-model.md:34](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/data-model.md:34) and [events.rs:524](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-core/src/events.rs:524).

`kind = judge` is a reasonable reuse of the lane launch machinery: its worktree, port and claim require the same ownership protections. A separate judge table would duplicate those facts. Enforce candidate-only picking in the store, exclude judges from the candidate count, and attach them to the explicit arena identity. The `note` column is useful for mutable operational sentences; it should not be the sole evidence archive. See [plan.md:340](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:340).

Before code, revise the design to specify arena identity and atomic reservation; ownership, repick and verdict boundaries; collision-safe migration numbering; port transfer/reclamation; deletion guards; criterion reconciliation; and honest, scoped, durable evidence writes. Update T005’s cases to cover these concrete sequences, including both Send back paths and competing connections.

**NO-GO for starting T004–T007 and T028 on the current design.**
```
