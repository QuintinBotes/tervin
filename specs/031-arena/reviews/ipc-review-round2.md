# Spec 031 design review: ipc, round 2

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-17-031-review-brief-ipc-round2.txt` (codex-cli 0.169.0; 164,766 tokens) against c6b05c58 on wave-4-031-arena. The final answer is recorded below unedited.

```

Reviewed `wave-4-031-arena` at `c6b05c58`. The code under `crates/` and `ui/` is unchanged from `3756c587`. No files changed; no tests run.

**Three P2 correctness gaps remain.** The lock order and the binding to the displayed arena pick are sound.

1. **P2 — An unobserved picked lane can lose its ownership through Send back, contrary to D4.**

   **Input:** Task `ARE-21`, Worktree isolation, lanes A/B on installed ACP profiles `peer-a`/`peer-b`, each using its configured supported model. Launch both, stop B with confirmation, move the Task to Review, pick A, then crash the host while A remains running. After restart, list Review and submit `gate_answer(SendBack, note, reviewed_pick=A)`.

   The wrapper finds no held losing Thread. Unchanged `give_verdict` finds no registered A session and computes `thread_live=false`. The given store operation then ends picked A and clears `tasks.thread_id`. Absence has released the remaining claim without confirming A stopped.

   Ordinary launch is now permitted. Archive can remove B’s checkout; delete can subsequently remove the Task and both lane rows while A remains running. The remaining Task-checkout live check does not protect A in this window.

   This follows from [ipc.md:159](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/contracts/ipc.md:159), [plan.md:393](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:393), [work.rs:1415](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:1415), [store.rs:2440](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-work/src/store.rs:2440), and [work.rs:2911](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:2911).

   **Required change:** before calling `give_verdict`, refuse a verdict that would relinquish an open picked-lane claim when this window cannot establish the required continuation or confirmed termination. With part A’s operations taken as given, narrowing this case to a refusal is sufficient. Update D4’s verdict consequence accordingly.

2. **P2 — A failed finish write leaves a real checkout marked absent, and Stop makes that false absence sufficient for deletion.**

   **Input:** Task `ARE-22`, Worktree isolation, A/B on `peer-a`/`peer-b` with supported models. During `arena_launch`, A starts and finishes its board write. While B’s ACP initialization is pending, call `task_move(InReview)`. B then starts successfully, but its finish is refused by the pending-verdict check.

   B is correctly registered and reported started. Its lane row remains `claimed`, checkout `absent`. Next:

   - `thread_stop(B)` confirms shutdown and ends B; the given operation leaves checkout unchanged.
   - Reject the unpicked arena with a note and `reviewed_pick=None`; A is stopped and ended.
   - Archive removes A’s `present` checkout but skips B’s `absent` checkout.
   - Delete passes: neither lane has an open claim or a `present` checkout. B’s actual retained checkout loses its authoritative board record. Its port can also become reusable prematurely.

   `task_move` does not take the arena guard. The refusal and resulting state follow directly from [plan.md:410](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:410), [plan.md:414](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:414), [store.rs:2693](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-work/src/store.rs:2693), and archive/delete’s filters at [ipc.md:198](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/contracts/ipc.md:198) and [ipc.md:204](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/contracts/ipc.md:204).

   **Required change:** specify how a started lane whose finish failed obtains accurate checkout ownership before ending its claim can authorize deletion or port reuse. The update and claim release need a safe failure/interleaving rule. If the given operations cannot express that safely, retain the claim and report reconciliation required.

3. **P2 — “Closed with a verdict_id” can identify an earlier decision, not this verdict attempt.**

   **Input:** Task `ARE-23`, Worktree isolation, A/B on `peer-a`/`peer-b` with supported models and clean lane checkouts. Pick A and Reject with a note. The arena closes with verdict V1, and B’s checkout is retained.

   Reopen using `task_move(Backlog)`, `task_move(InProgress)`, then `task_move(InReview)`. List the unchanged pick A. With the project checkout dirty, submit Approve with `reviewed_pick=A`.

   `give_verdict` refuses the squash and records no new approval. The wrapper nevertheless reads the arena as `closed` with V1 and enters its recorded-Approve cleanup, removing B’s checkout. The contract promised to keep it when this attempt recorded nothing.

   Reopening is legal at [status.rs:209](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-work/src/status.rs:209); the squash refusal is at [work.rs:1630](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:1630). The insufficient recording test is [ipc.md:167](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/contracts/ipc.md:167). Part A only applies its arena-close checks to an arena that is not already closed: [plan.md:416](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:416).

   **Required change:** bind recovery and cleanup to the decision made by this invocation. Define the treatment of an already-closed arena on subsequent Task reviews; an existing `verdict_id` must never establish that the current attempt recorded a verdict.

4. **P3 — Archive’s universal branch-retention sentence conflicts with its retained Task cleanup.**

   For a clean-at-base A/B arena, pick A, Reject, then archive. A is now the Task’s checkout. Existing archive cleanup reaches `retire_unowned_worktree`, then `retire_worktree`, and successfully deletes A’s branch. B’s branch is preserved.

   Thus “A lane’s branch is never deleted” at [ipc.md:200](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/contracts/ipc.md:200) is false through the retained path at [work.rs:1773](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:1773) and [commands.rs:4309](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/commands.rs:4309).

   Clarify that this promise covers losing lanes after the winner’s valid handoff to Task ownership, or route the picked checkout through branch-preserving cleanup too. Q1’s losing-branch promise itself is met.

5. **P3 — The verdict response does not yet specify how successful partial outcomes reach the person.**

   The contract requires naming unheld losers and reporting each cleanup outcome. Both existing verdict commands return `Result<Task>`; the amendment adds an argument but specifies no successful response carrying those outcomes. Appending information to errors only covers error responses.

   Define the response and its UI consumption for recorded verdicts with retained claims or refused loser cleanup. See [ipc.md:163](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/contracts/ipc.md:163), [ipc.md:172](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/contracts/ipc.md:172), and [work.rs:1251](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:1251).

6. **P3 — Launch finalization failures need an explicit result and ownership disposition.**

   The Ledger, lane-finish and Thread-persistence cases are specified correctly. The remaining fallible host writes are not: `open_arena` can fail after starts, and `fail_arena_lane` can fail after a confirmed pre-start return.

   In the latter case, “no lane started” does not establish “closed and nothing holds the Task”: the given operation table can still contain a claimed lane. Specify reporting and retained ownership for these failures, including how finalization problems accompany every observed start instead of escaping as a bare error. See [ipc.md:108](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/contracts/ipc.md:108), [ipc.md:115](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/contracts/ipc.md:115), and [plan.md:412](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:412).

The round 1 dispositions are:

| Finding | Severity | Status | Assessment |
|---|---|---|---|
| I1 | P2 | **CLOSED** | Outer serialization, lock order, validation and confirmed loser shutdown are specified. Container half deferred. [plan.md:280](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:280) |
| I2 | P2 | **CLOSED** | Single pick plus required listed identity prevents pick substitution. [ipc.md:149](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/contracts/ipc.md:149) |
| I3 | P2 | **OPEN** | Shutdown-before-verdict fixes the original cleanup-error case, but exact-decision recovery is still missing: finding 3. |
| I4 | P2 | **CLOSED** | Thread/path recognition and branch-preserving losing-lane cleanup meet its required change. Findings 2 and 4 expose additional state/wording gaps. [plan.md:262](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:262) |
| I5 | P2 | **CLOSED** | Container lanes and their recovery are deferred by D5. [plan.md:582](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:582) |
| I6 | P2 | **OPEN** | Ownership can still disappear for an uncertain picked agent or a retained checkout: findings 1 and 2. |
| I7 | P3 | **OPEN** | Started-session handling is corrected, but host finalization failures remain incomplete: finding 6. |
| I8 | P3 | **CLOSED** | One fetch, retained preparation, private `CheckedBase`; research/performance corrections and T016 are present. [plan.md:252](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:252) |
| I9 | P3 | **CLOSED** | Per-lane effort, runtime checks and display are specified. [plan.md:273](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:273) |
| I10 | P3 | **CLOSED** | Whole-draft ticket, named agent count and quota copy meet the requirement. [ipc.md:67](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/contracts/ipc.md:67) |
| I11 | P3 | **CLOSED** | Per-listing blocking-worker reads, unavailable tips, committed-diff wording and unmeasured cost are explicit. [plan.md:511](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:511) |
| I12 | P3 | **CLOSED** | Shared renderer, snapshot equality and unchanged retained bytes are required. [plan.md:226](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:226) |
| I13 | P3 | **CLOSED** | Judge disclosure path deferred; no retained automatic transfer between lanes. [plan.md:553](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:553) |

For the remaining questions:

- **Lock order:** I found no inversion in the amended call graph. `give_verdict` and `archive_with_cleanup` take the verdict mutex internally; `thread_stop` takes it after the proposed arena guard. Registry snapshots release their locks before awaits or store calls. `register_launched_thread` releases its worktree lock before persistence and later takes the Thread lock separately. Store verdict callbacks perform Git work without reacquiring these host locks. The menu’s preliminary registry read ends before it returns `MenuAnswer::Stop`; [lib.rs:431](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/lib.rs:431) calls the same command without holding the verdict mutex. No traced path awaits `arena_guard` while holding that mutex.

- **Verdict order:** A loser can correctly be stopped without a verdict being recorded: another loser’s stop can fail, the picked Thread’s stop can fail, or the squash can refuse a dirty destination, missing checkout or conflict. A later board failure can also prevent recording. On a first arena decision, the specified error plus stopped-lane outcomes accurately describes this partial effect. Finding 3 breaks the recording classification on later reviews. I found no first-decision path that records a verdict while an open-claim loser this window holds remains running: confirmed stops precede the call that records it.

- **Reviewed pick:** No two-window listing/pick/verdict sequence substitutes an unlisted arena pick. A listing showing no pick submits `None` and is refused after another window picks. A listing showing A can never be followed by a successful replacement pick B. This protection concerns pick identity; it does not resolve finding 3’s later-decision handling.

- **Stop and archive:** The specified lane Stop path neither removes the checkout nor deletes its branch, and only ends a claim after confirmed shutdown. Archive’s lane enumeration neither ends claims nor removes open-claim checkouts. The retained Task-owned picked-checkout path can delete its branch, as finding 4 shows. Finding 2 separately prevents accurate retained-checkout cleanup.

- **Launch:** Reservation names every lane’s Thread before any start. Ledger, finish and Thread-persistence failures therefore do not themselves orphan a started agent, and the contract correctly requires registration and `started=true`. The failed-finish row is a permitted `claimed` state, but its subsequent checkout lifecycle is unsafe under finding 2. Final host-write failures remain unspecified under finding 6. Later deletion under finding 1 can leave an actually running agent with no lane row.

- **Consent and transfer:** The ordered, retained ticket, visible prompt, “Launch N agents,” quota copy and “No cost basis” give the person the required information for this launch. No retained path automatically sends a lane’s output, diff, file contents or worktree path to another agent. Send back sends the person’s note to the picked session. The judge is deferred, and no hook `allow` path is introduced.

- **D4’s cost:** Its consequence is accurate for an unresolved **losing** claim: Stop reports no confirmed action; verdict retains it; archive leaves it; delete refuses it. It is inaccurate as a blanket statement about an unobserved picked lane because of finding 1.

**NO-GO** for starting T008–T012, T014, T019, T020, T025–T027, T029, T048, T049 and T051–T053. Before code, amend the design to protect unobserved picked ownership; preserve accurate checkout ownership after failed finishes; bind cleanup to this invocation’s decision; resolve the archive branch promise; and specify complete verdict and launch partial-result reporting. T034 and T050 remain deferred.
```
