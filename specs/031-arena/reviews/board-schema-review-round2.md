# Spec 031 design review: board-schema, round 2

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-17-031-review-brief-board-schema-round2.txt` (codex-cli 0.169.0; 118,712 tokens) against c6b05c58 on wave-4-031-arena. The final answer is recorded below unedited.

```

**NO-GO for starting T004–T007.** Four concrete P2s remain in the amended operation table.

Reviewed `c6b05c580d953fff70dd36caaca9f733a8fa78c6` on `wave-4-031-arena`, read-only. No files changed or tests run.

1. **P2 — A verdict can release an unobserved picked agent, contrary to D4.**

   Concrete input: T is unarchived and `in_review`, with one pending Pr gate and four NULL launch columns. Its arena is `open`; A is `running` with an open claim and a present checkout; B is stopped. After a restart, this window holds neither Thread.

   Execute `pick_arena_lane(A, Person)`, then Send back through the proposed wrapper. The unchanged `give_verdict` finds no registration for A, sets `thread_live = false`, and performs no `stop_confirmed`. The proposed `decide_verdict` nevertheless ends A as `won`, changes its checkout to `task`, and clears `tasks.thread_id`.

   Now the arena is closed, every lane claim is ended, and T has no Thread claim. `claim_task_launch` can succeed while A may still be running. This is an ownership loss, followed by permission to start another agent on the same Task.

   Reject with that pick exposes another consequence: it retains `tasks.thread_id`, but ends A’s lane claim. `delete_task` then permits deletion because no lane claim is open and no lane checkout is `present`; the host’s existing check also permits it when A is absent from this window.

   The unconditional handoff is at [plan.md:416](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:416). The unchanged paths are [work.rs:1415](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:1415), [work.rs:1431](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:1431), [store.rs:2440](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-work/src/store.rs:2440), and [work.rs:2911](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:2911).

   **Required change:** apply D4 to the picked lane too. Missing registration must not authorize ending its claim. Specify how that claim survives a verdict unless termination was confirmed or ownership passes to an observed continuing Thread.

2. **P2 — The pick can resurrect a released port allocation.**

   Concrete input: T satisfies every pick precondition. A is a stopped member, with `port = 49152` and checkout `present`.

   Execute:

   - Git removes A’s checkout; `set_lane_checkout(A, absent, …)` records that observation.
   - Another Task U allocates 49152. This is permitted: A is ended and absent, so its historical port is outside `taken`.
   - `pick_arena_lane(A, Person)` succeeds and copies 49152 onto T.

   Two Tasks now record the same allocation. `set_lane_checkout` writes only checkout and note; the pick has no checkout, outcome, or retained-allocation precondition. The existing Task schema has no unique constraint on `port`.

   The same pick preconditions admit a `failed` lane whose agent never started and whose checkout was removed, although the outcome diagram excludes `failed → won`.

   References: [plan.md:413](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:413), [plan.md:415](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:415), [data-model.md:103](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/data-model.md:103), [data-model.md:135](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/data-model.md:135), and [store.rs:863](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-work/src/store.rs:863).

   **Required change:** define eligible lane outcomes and require that the checkout and allocation being transferred are still held. Membership alone is insufficient.

3. **P2 — A failed finish can leave a real checkout recorded as absent, allowing deletion without cleanup.**

   Concrete sequence:

   - Start with an unlaunched T in `in_progress`, with four NULL launch columns.
   - `reserve_arena(T, [A, B])`; B fails before creating a checkout and is ended.
   - A creates its worktree, allocates a port, and starts.
   - `move_task(T, InReview)` creates the pending Pr gate.
   - `finish_arena_lane(A)` refuses because of that gate. A remains `claimed`, checkout `absent`.
   - This window confirms A stopped and calls `end_arena_lane(A)`. Checkout remains `absent`.
   - `delete_task(T)` succeeds and cascades the arena rows, although Git still holds A’s checkout.

   This is outside D4: this window held and stopped A. Part B’s deletion preflight cannot repair it, because it examines only rows already recorded `present`.

   References: [plan.md:407](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:407), [plan.md:410](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:410), [plan.md:414](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:414), [data-model.md:111](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/data-model.md:111), [contracts/ipc.md:204](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/contracts/ipc.md:204), and the existing gate insertion at [store.rs:2053](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-work/src/store.rs:2053).

   **Required change:** make checkout ownership survive a failed finish. Record its creation before agent start, or reconcile it before ending the claim. An unwritten finish must not count as evidence of absence.

4. **P2 — Failed-attempt port release contradicts retention for a present checkout.**

   Concrete input: A is claimed in a launching arena and has allocated 49152. Its attempt returns before agent start, but Git refuses removal of its dirty checkout.

   Execute `fail_arena_lane(A, 49152, present, note)`, then allocate B’s port. The table requires A’s new number to be released. Consequently B can receive 49152 despite A’s retained checkout—the case the stated retention policy expressly protects.

   Keeping `checkout = present` cannot protect a number that the failure operation has cleared or otherwise released.

   References: [plan.md:411](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:411), [data-model.md:135](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/data-model.md:135), and [research.md:87](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/research.md:87).

   **Required change:** release a failed attempt’s allocation only when its checkout is absent; retain the recorded number when Git keeps the checkout.

The round 1 disposition is:

| Finding | Severity | Status | Reason |
|---|---|---|---|
| B1 | P1 | **CLOSED** | Reservation validates once and claims every lane atomically; later finishes do not invalidate another lane’s snapshot. [plan.md:407](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:407) |
| B2 | P2 | **CLOSED** | Arena identity, membership and phases are explicit; multiple arenas are deferred. [data-model.md:40](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/data-model.md:40) |
| B3 | P2 | **OPEN** | The ordinary observed Send back paths are repaired, but unobserved picked-lane retirement still loses ownership: finding 1. |
| B4 | P2 | **CLOSED** | Closing the arena in the verdict transaction prevents a post-approval pick. [plan.md:416](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:416) |
| B4a | P3 | **OPEN** | The table still lacks safe transfer and checkout rules: findings 1–3. |
| B5 | P2 | **CLOSED** | Keeping development stamps below sibling steps and rebasing before assigning the landing number avoids the original collision. Audit clarification below. [data-model.md:24](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/data-model.md:24) |
| B6 | P2 | **CLOSED** | The problematic later-arena input is refused and deferred. [plan.md:561](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:561) |
| B6a | P3 | **OPEN** | Retention contradicts failure release; the exhaustion sentence also overstates reclamation: finding 4 and clarification below. |
| B7 | P2 | **OPEN** | The guard protects accurately recorded claims/checkouts, but failed finishes can produce false absence: finding 3. |
| B8 | P2 | **CLOSED** | Per-lane evidence is deferred; no retained arena row references criteria. [plan.md:540](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:540) |
| B9 | P2 | **CLOSED** | The unsupported observation and its display are removed under D1. [plan.md:550](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:550) |
| B10 | P2 | **CLOSED** | No retained evidence pointer exists under D1. [data-model.md:7](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/data-model.md:7) |
| B11 | P2 | **CLOSED** | Judge reports and their provenance are deferred. [plan.md:553](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:553) |
| B12 | P3, remark | **CLOSED** | The judge and `kind` column are removed under D2. [plan.md:554](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:554) |

For **question 2**, finding 1 supplies a sequence that loses agent ownership and permits another launch. SQLite serialization does not prevent it: each transaction accepts the preceding transaction’s result. I found no separate unavoidable lane-claim leak beyond D4; confirmed stops can still end the other open claims.

For **question 3**, the arena phase/pick check itself fits the unchanged verdict paths, but its unconditional retirement rule does not:

| Path | Result |
|---|---|
| Approve | The check accepts a valid pick. A registered winner is confirmed stopped first. An unregistered winner receives no termination observation, exposing finding 1’s deletion problem. |
| Reject without a pick | Closes the arena; unobserved lanes retain their claims. This matches D4. |
| Reject with a pick | Unconditionally ends the picked claim, including the unobserved case in finding 1. |
| Send back with a live Thread | Transfers the picked claim to the continuing Task Thread correctly. |
| Send back with a registered but non-continuable Thread | `stop_confirmed` precedes the decision; releasing the claim is justified. |
| Send back with no registration | Missing observation is treated as termination: finding 1. |
| Send back, then `recover_ended_return` | Recovery follows confirmed termination and conditionally clears only the matching Task claim. No picked lane remains open on this observed path. |

The relevant wrapper paths are [work.rs:1428](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:1428) and [work.rs:1496](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:1496); recovery’s conditions are at [store.rs:2519](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-work/src/store.rs:2519).

**A squash failure does leave the arena open.** With the proposed arena writes inside the same transaction, an error from `before_commit` rolls them back with the verdict. Earlier confirmed loser stops remain recorded; they are separate transactions. [store.rs:2492](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-work/src/store.rs:2492)

For **question 4**, distinguish the deliberate development limitation from a permanent migration skip. A prelanding arena build at 5 **will** skip its batch on an existing version-5 file without arena tables; arena queries then lack those tables. The plan acknowledges this. Once the landing build rebases and uses a number above every incorporated sibling step, that file receives the tables, and arena development files stamped 5 cannot skip sibling steps numbered above 5. [store.rs:698](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-work/src/store.rs:698), [store.rs:763](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-work/src/store.rs:763)

**P3 — Rule 3’s audit wording is incomplete if “fresh” is literal.** A development build also runs the batch when upgrading a kept version-1–4 file. Such a file can acquire an earlier arena shape stamped 5 and need the same repair. T006’s broader “any development build … created these tables” wording covers this; make rule 3 equally broad. [data-model.md:31](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/data-model.md:31), [tasks.md:65](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/tasks.md:65)

For **question 5**, requiring four NULL Task columns adequately prevents overwriting an earlier Task launch record. The pending gate is not itself a blocker: its NULL `thread_id` records the request’s original context. Current Review and verdict code join the gate by Task identity and use the current Task’s Thread and checkout, rather than `gate.thread_id`. [store.rs:2061](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-work/src/store.rs:2061), [work.rs:1330](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:1330), [work.rs:1387](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:1387)

Nevertheless, the pick’s complete precondition is **insufficient**, because it can transfer an absent checkout and a released allocation, as finding 2 shows. The existing comment claiming that the answered gate records the reviewed Thread also needs adjustment for arena gates. [store.rs:2437](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-work/src/store.rs:2437)

For **question 6**, the `taken` predicate is correct **provided its inputs remain truthful**:

- Open claims retain their ports, including a started lane whose finish failed.
- Ended lanes with present checkouts retain theirs.
- Ended, absent lanes release theirs.
- A `won` lane’s allocation remains represented by `tasks.port`, including after non-live Send back clears only the Thread column.

Findings 2–4 break those assumptions. Likewise, deletion’s predicate is sufficient only when checkout state is accurate and an unobserved picked claim has not been retired. Accepting Git’s own worktree list as the specified absence authority does not fix a checkout incorrectly recorded absent from the outset.

**P3 — The exhaustion sentence needs the open-claim condition.** “A lane’s number is released when its checkout is removed” is false for an open claim, including D4. Say that both the claim must be ended and the checkout absent; explain that archive cannot release an unobserved open claim. [data-model.md:145](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/data-model.md:145)

For **question 7**, D4’s consequence is accurate for an **unpicked lane or an unobserved loser**: a verdict can close the arena, archive can hide the Task, and its open claim continues blocking launch and deletion while retaining any allocated port. It is inaccurate for an unobserved **picked** lane. The verdict ends that claim without observing termination, and non-live Send back clears its replacement Task claim. Finding 1 is exactly a route by which the claim ends without observing that its agent stopped or never started. [plan.md:447](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:447)

Before code, amend the design to preserve unobserved picked claims, restrict picks to transferable checkout/allocation states, preserve checkout ownership across failed finishes, and retain failed-lane allocations when Git keeps their checkouts. Add those four concrete sequences to T005 and align the audit and exhaustion wording.

**NO-GO for T004–T007. T054 remains subject to the stated landing dependency.**
```
