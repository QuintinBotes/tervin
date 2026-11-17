# Spec 031 design review: ipc, round 3

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-17-031-review-brief-ipc-round3.txt` (codex-cli 0.169.0; 170,350 tokens) against a986590e on wave-4-031-arena. The final answer is recorded below unedited.

```

Reviewed `wave-4-031-arena` at `a986590e`. No files changed; no tests run. These are findings about the proposed design against the unchanged code.

**Two P2 gaps remain. The revised Reject sequence protects the unobserved picked lane, but the closed-arena shortcut and failed-verdict retry path are still unsafe or incomplete.**

1. **P2 — A live Send back can move the ownership-loss bug into the closed-arena path.**

   **Input:** Task `ARE-31`, Worktree isolation, lanes A/B on installed ACP profiles `peer-a`/`peer-b`, with supported models and sessions that accept another prompt. Both start successfully.

   Sequence:

   - Move the Task to Review, pick A, and give Send back with a note while A is live.
   - B is stopped and ended. The decision closes the arena, ends A’s lane claim as `won`, records checkout `task`, and keeps the continuing A as `tasks.thread_id`.
   - Crash and reopen while A’s process survives; this window has no registration for A.
   - Move the Task from InProgress to InReview, list pick A, and submit Send back again.
   - The closed-arena check only refuses when A’s **lane claim is open**. It is already ended, so the wrapper calls unchanged `give_verdict`.
   - `give_verdict` observes no registration, confirms no stop, and passes `thread_live=false`. The store clears `tasks.thread_id` and returns ReadyForAgent.

   The arena is closed and every lane claim is ended, so ordinary launch is now permitted while the original A may still run. Alternatively, archive can remove B, and deletion can pass with A’s checkout marked `task`. A second **Approve** instead can reach squash and Task-checkout cleanup without confirming A stopped.

   This follows from the closed-arena exemption in [ipc.md:199](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/contracts/ipc.md:199), the live handoff in [plan.md:532](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:532), the missing-registration observation in [work.rs:1415](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:1415), and claim clearing in [store.rs:2440](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-work/src/store.rs:2440). Approval cleanup removes the checkout and force-deletes its branch at [work.rs:1701](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:1701).

   **Required change:** protection must survive the live handoff to Task ownership; an ended lane claim does not establish that its continuing Thread stopped. Under this round’s deferral rule, take **live picked-lane continuation through Send back** out of 031 unless that subsequent ownership is protected. Calling the arena “history” cannot authorize relinquishing or cleaning up that continuing lane.

2. **P2 — A refused approval strands a confirmed-stopped pick as permanently unobserved.**

   **Input:** Task `ARE-32`, Worktree isolation, running A/B on the same installed ACP profiles and supported models. Pick A in Review. Make the project destination dirty, then submit Approve.

   The wrapper arms the arena and stops/ends B. Unchanged `give_verdict` confirms A’s stop and removes A’s registration **before** attempting the squash. The dirty destination refuses the squash, so the decision transaction rolls back: the arena remains open and A’s lane claim remains open.

   After repairing the destination, another Approve or Send back hits `verdict_pick_unobserved`. `thread_stop(A)` also finds no registration and keeps the claim. Reject remains possible, but leaves that already-stopped A’s claim, checkout and number held indefinitely.

   Thus the claim that only quit or crash can produce an unobserved picked lane is false. The first error also directs the person toward repairing and refreshing Review, although that cannot restore the required registration.

   See stop and registration removal at [work.rs:1428](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:1428), dirty-destination refusal at [work.rs:1630](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:1630), rollback at [plan.md:582](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:582), and the new refusal at [ipc.md:212](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/contracts/ipc.md:212).

   **Required change:** retain durable evidence of the confirmed picked-lane stop even when no verdict records. Under the deferral rule, take **implicit termination of a still-claimed picked lane inside `give_verdict`** out of 031. Requiring an explicit, successful lane Stop before Approve or Send back is a concrete narrowing that avoids this gap while leaving SC-004’s functions unchanged.

3. **P3 — `arena_not_started` can falsely say nothing holds the Task.**

   Let both agents fail before a successful launch return. A’s failed startup leaves an untracked file, so non-force removal refuses; its failure is recorded with checkout `present` and an allocated port. B fails cleanly. Every failure was recorded, so `open_arena` closes the arena.

   The specified ending now says, “The arena is closed and nothing holds the Task.” A’s checkout and number remain held, and deletion refuses. Closing the arena establishes neither checkout absence nor allocation release.

   See [ipc.md:122](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/contracts/ipc.md:122), [ipc.md:141](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/contracts/ipc.md:141), and the existing dirty-checkout failure cleanup at [work.rs:4706](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:4706).

   **Task required:** determine the ending from retained claims **and checkouts/allocations**. A recorded failure with a retained checkout must name that checkout and held number.

4. **P3 — Successful launch problems have a wire shape but no specified UI consumption.**

   `ArenaLaunched` correctly carries starts, failures, lane problems and arena problems. T014 specifies launch controls and API integration; T015 specifies a launch toast. Neither requires displaying those successful-response problems before the modal closes. The existing success path closes the modal after handing off the Task.

   Consequently, a started agent with a refused finish or failed `open_arena` can reach the UI as an ordinary successful launch unless implementation adds behavior the tasks do not specify.

   See [ipc.md:95](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/contracts/ipc.md:95), [tasks.md:87](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/tasks.md:87), and [LaunchModal.tsx:161](/Users/quintinbotes/Projects/tervin-w4-031/ui/src/components/LaunchModal.tsx:161).

   **Task required:** render every lane’s failure/problems and the arena’s problems, and distinguish requested lanes from confirmed starts in the notice.

5. **P3 — The losing-branch promise still conflicts with failed-start cleanup.**

   With A successfully started and B failing cleanly before start, existing `attempt_launch` removes B’s checkout and executes `git.delete_branch`. T009’s listed generalization does not change that branch-deletion path. B is an unpicked arena lane, but the contract promises that a losing lane’s branch is never deleted by anything in 031.

   See [work.rs:4716](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:4716), [tasks.md:82](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/tasks.md:82), and [ipc.md:298](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/contracts/ipc.md:298).

   **Task required:** preserve failed lanes’ branches too, or explicitly exempt failed-start cleanup from the promise. The picked-checkout/archive clarification itself is correct.

The requested dispositions are:

| Finding | Severity | Status | Assessment |
|---|---|---|---|
| IR2-1 | P2 | **OPEN** | The original open-claim restart case is protected, but finding 1 still clears the continuing picked Thread without a confirmed stop. |
| IR2-2 | P2 | **CLOSED** | Reservation starts `unknown`; Stop preserves it; ended-lane settlement uses Git; deletion refuses unresolved lane ownership. [ipc.md:269](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/contracts/ipc.md:269) |
| IR2-3 | P2 | **CLOSED** | Fresh armed attempt identity fixes decision attribution; closed arenas perform no arena cleanup. [ipc.md:220](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/contracts/ipc.md:220) |
| IR2-4 | P3 | **OPEN** | Picked Task-checkout behavior is clarified, but the remaining universal losing-branch promise has finding 5’s exception. |
| IR2-5 | P3 | **CLOSED** | `VerdictAnswer.lanes`, error-message preservation and Review consumption meet the requested response change. [ipc.md:250](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/contracts/ipc.md:250) |
| IR2-6 | P3 | **OPEN** | The two finalization-write failures now retain ownership correctly; findings 3 and 4 leave reporting incomplete. |
| I3 | P2 | **CLOSED** | Losers stop before the decision; cleanup attribution uses this attempt, including recorded decisions returning cleanup errors. |
| I6 | P2 | **OPEN** | Finding 1 permits another launch and eventual deletion while the continuing picked process may survive. |
| I7 | P3 | **OPEN** | Started-session preservation is specified; complete person-facing launch outcomes still need findings 3 and 4’s tasks. |

For the remaining questions:

- **2 — Picked ownership:** **Yes**, finding 1 supplies a sequence that clears `tasks.thread_id` without any confirmed stop of A. For an **open picked-lane claim**, the amended refusal and Reject treatment prevent the original loss. `verdict_pick_unobserved` accurately offers Reject and describes its retained ownership, but its “only after quit or crash” assertion is false because of finding 2. It also fails to cover the continuing Task-owned A in finding 1.

- **3 — Checkout:** In the specified lane-owned lifecycle, I found no remaining false-absence sequence from a refused finish, failed failure record, interrupted launch, Stop, loser cleanup or archive. Unknown persists until appropriate Git evidence; open claims prevent settlement and deletion. There **is** an intentional exception to the literal deletion question: after a confirmed-stop Reject makes A’s checkout `task`, deletion can succeed while that Task-owned checkout remains on disk. That is the expressly given `task` exception, not a failure of unknown-checkout reconciliation. Finding 1 makes that exception unsafe when the handoff left A continuing. See [ipc.md:305](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/contracts/ipc.md:305).

- **4 — Attempt:** I found no incorrect attribution in the amended arena-closing test. IR2-3’s reopened Task takes the closed branch; a squash refusal leaves the arena unclosed; a subsequent armed attempt replaces an earlier unsuccessful attempt; and `recover_ended_return` changes the Task without replacing the arena’s recorded attempt. Finding 2 can prevent a second attempt from reaching arming, but does not falsely attribute a decision. The arm adds no lock inversion: its board transaction finishes under `arena_guard` before `give_verdict` acquires `verdicts`; registry snapshots release their locks before store calls. [plan.md:412](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:412), [plan.md:588](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:588), [work.rs:1504](/Users/quintinbotes/Projects/tervin-w4-031/crates/tervin-app/src/work.rs:1504).

- **5 — Answers:** **Not every outcome is accurately carried through to the person.** Findings 2–4 identify the misleading retry implication, false “nothing holds” ending, and missing successful-launch UI consumption. The verdict response shape otherwise addresses IR2-5: stopped losers remain reportable when no verdict records, and retained/removed checkouts have explicit sentences.

- **6 — D4:** Its consequences are accurate for a lane whose **lane claim remains open**: pick refuses; Approve/Send back refuse for an unobserved pick; Reject retains ownership; Stop without the registration confirms nothing; archive retains the checkout; delete and relaunch refuse; allocation keeps the number. Its account of how a picked lane becomes unobserved misses finding 2, and it does not protect the later Task-owned continuation in finding 1. [plan.md:794](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/plan.md:794).

- **7 — Revised Reject:** **Yes, that particular sequence releases nothing.** Assuming A/B survive the quit or crash, Reject stops neither. A remains recorded `running`, with its open claim, `present` checkout, branch and number; the Task’s Thread, worktree and port remain A’s aliases. The answer names both lanes as unheld and unstopped, with the additional picked-lane consequence for A. This reports lack of a stop rather than claiming renewed observation of either process.

  Archive skips the cancelled Task’s ordinary checkout retirement because A still owns that path. Lane cleanup leaves both open claims untouched. Delete refuses; Stop by Thread or checkout identification cannot substitute a different Thread’s stop for A’s; single launch refuses; another Task cannot receive A’s number. After reopening and returning to Review, Approve/Send back still refuse, and another Reject changes no arena ownership or checkout. The relevant protections are explicit at [ipc.md:228](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/contracts/ipc.md:228), [ipc.md:269](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/contracts/ipc.md:269), and [ipc.md:285](/Users/quintinbotes/Projects/tervin-w4-031/specs/031-arena/contracts/ipc.md:285). This sequence never takes finding 1’s live-Send-back handoff.

Under the three-round cap, the concrete narrowing that resolves both P2s is to **defer Approve and Send back while the picked lane’s claim is open**, requiring an explicit confirmed lane Stop first. That removes live picked-lane continuation and implicit picked-lane stopping from 031. Keep the revised unobserved Reject behavior. Amend the closed-arena wording, D4, contract and T025/T027 accordingly, and add tasks for the three P3 findings.

**NO-GO** for starting T008–T012, T014, T019, T020, T025–T027, T029, T048, T049 and T051–T053 on the current design. T034 and T050 remain deferred.
```
