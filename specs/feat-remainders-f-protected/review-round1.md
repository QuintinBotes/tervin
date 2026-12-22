# Review round 1, 2026-12-22

One read-only Codex review (`gpt-6.3-astra`, high) of `ba47e2f0` and `b27c20fc`. What was done for each
finding is in `plan.md`, "After the review". No second review was asked for. The verdict, as given:

**NO-GO.** T031 has a merge correctness defect and several ways to report the wrong evidence. T026's audit-ID design is sound for the normal recording paths, with a smaller failure-handling issue.

I reviewed `git diff feat-remainders-f...HEAD`, the surrounding implementations, spec 022, and both local circuit-breaker contracts referenced by the spec. This was a read-only review. I ran no tests, agents, or `cb` processes.

## P1 findings

### 1. An unapproved commit can enter the merge while `cb` runs

**Introduced exposure, widening a pre-existing race.** `crates/tervin-app/src/work/merge_queue.rs:740–762,820–839`

Approve branch A while it is behind main. Let `cb` take several seconds. During that interval, commit B on the Task branch from another terminal. Let `cb` return 0 or time out.

`approved_at` checked A before the subprocess started. `rebase_plan` subsequently reads HEAD afresh and plans the replay including B. The rebase returns the new tip, which becomes the recorded tip and is squashed and checked. Passing project checks can land B without anyone approving it.

The verdict mutex does not exclude external Git writers. The old code had a shorter race between validation and rebase. This change puts potentially slow subprocesses squarely inside it.

**Smallest fix:** Revalidate the exact checkout, approved tip and cleanliness after the consultation. Require the rebase plan's `head_sha` to equal that approved tip before running it. Discard the consultation result if the checkout changed.

### 2. A previous attempt's verification can appear on a new approval

**Introduced.** `crates/tervin-app/src/work/merge_queue.rs:54,312,466,1041` and `crates/tervin-work/src/store/merge_queue.rs:170–175`

1. `cb` reports verified on A.
2. A project check fails. The cached answer remains.
3. Send the Task back, change its branch to B, and queue it again behind another Task.
4. Read the queue before B's step begins.

The new queue row displays A's verification. Reapproval resets the board's attempt fields, but the cache is keyed solely by Task ID. A retry in another Tervin process can similarly leave this process displaying an earlier answer.

**Smallest fix:** Bind cached words to the attempt, using at least the Task ID and `started_at`, and require an exact match when reading. Keep the final sentence's answer local to the executing step. Remove obsolete entries when approvals leave the queue.

## P2 findings

### 3. Exit 2 with empty stdout does not stop the queue

**Introduced in the queue, inherited from the existing parser.** `crates/tervin-app/src/circuit_breaker.rs:192–196,302–308` and `work/merge_queue.rs:457`

Have `status` return an open session and `check-stop` exit 2 with its explanation on stderr only. The parser returns `Err`, `check_stop` becomes `None`, and the queue proceeds.

This contradicts the stated exit-2 contract. It does not bypass the pre-existing project checks.

**Smallest fix:** Preserve an observed exit 2 independently of whether stdout contains a usable explanation. Stop with a factual fallback explaining that no reason was readable.

### 4. The queue can consult a different session from Review

**Introduced in the queue.** `crates/tervin-app/src/work/merge_queue.rs:732,752` and `circuit_breaker.rs:117–124,621–624`

Two concrete cases exist.

- Open `repo/packages/app` as the project. Its Task runs in `worktree/packages/app`, where a session file exists. Review uses the Thread's working directory (`commands.rs:2902–2906`). The queue starts at `worktree` and cannot discover the session below it.
- With circuit-breaker `97f63ab`, a linked worktree without its own session can inherit a session above it. That version's `projectDir` walks through the worktree boundary. A verified parent session can therefore supply the Task's verification.

The subprocess also inherits repository-selecting Git variables that `git-service/src/lib.rs:219–245` explicitly removes.

**Smallest fix:** Resolve the Task's actual project directory inside its checkout, constrain session discovery to that checkout, and clear the repository-selecting Git environment for `cb`.

### 5. A stopped recovery attempt can move the branch

**Pre-existing recovery behaviour, newly exposed by the `cb` stop.** `crates/tervin-app/src/work/merge_queue.rs:685–692,741–752`

Use the interrupted-squash setup from `tests/merge_queue.rs:584`. Restart with the branch pointing at the squash commit, then have `cb` return 2. `approved_at` moves the branch back to the recorded tip before `cb` runs.

The target remains untouched, but the Task branch has changed. In the interrupted soft-reset case, the staged state relative to HEAD changes too.

**Smallest fix:** Separate recovery from approval inspection. Defer the ref mutation until consultation succeeds where the trees are equal. Explicitly handle and document recovery states that require restoration before consultation.

The ordinary exit-2 path correctly writes a stopped queue row and a failed ledger Run, while retaining the Task in Review. The board is therefore intentionally changed.

### 6. A slow consultation blocks unrelated verdicts and Stop

**Introduced.** `crates/tervin-app/src/work/merge_queue.rs:502–517` and `circuit_breaker.rs:39,294–305`

Let `status` take fourteen seconds and `check-stop` time out after fifteen. An unrelated Task's verdict or a Thread Stop waits behind the shared mutex for approximately thirty seconds. `commands.rs:10178` takes that same mutex for Stop.

The consultation also performs Review's unnecessary Block-evidence queries under the lock. I found no direct lock cycle, but the responsiveness defect is real.

**Smallest fix:** Consult outside the verdict mutex, retain the repository and Task holds, then reacquire the mutex and revalidate the approval and checkout before writing Git. Give the queue a lightweight consultation that omits Review's evidence join.

### 7. A subagent's message can stand in for the Task's report

**Introduced in the queue, with similar pre-existing behaviour in Review.** `crates/tervin-app/src/work/merge_queue.rs:442–453`

A root agent reports completion. A subagent subsequently emits a non-reasoning message saying “not verified.” The newest event is selected without checking `parent_tool_use_id`. That message becomes the report supplied to `cb`, potentially changing its answer.

`tervin-core/src/events.rs:307–317` explicitly distinguishes these messages.

**Smallest fix:** Select the latest eligible root-agent report, excluding subagent messages. Apply the same selection rule in Review and the queue.

### 8. One unreadable audit detail can make the whole ledger page unavailable

**Introduced.** `crates/block-engine/src/store.rs:2941–2950` and `crates/tervin-app/src/ledger.rs:425–426`

A matching denial with a BLOB in `detail`, for example after database damage, satisfies `IS NOT NULL` but fails `r.get::<_, String>`. Collecting the query fails the entire `ledger_recent` request, including otherwise readable sealed Runs.

**Smallest fix:** Exclude non-text authority and detail values, tolerate individual undecodable enrichment rows, and surface audit-read failure separately from the sealed ledger read.

## P3 findings

### 9. The new tests do not establish several of their central claims

**Introduced.**

| Location | Gap | Smallest fix |
|---|---|---|
| `crates/tervin-app/tests/merge_queue.rs:996–998,1037–1068` | The stand-in returns “the report says so” with no stored report. It overwrites its observation on retry and compares the commit subject, which survives a rebase. | Store a real message event, assert argv, and record each invocation's exact HEAD SHA against the expected SHA. |
| `crates/tervin-app/tests/merge_queue.rs:1008–1033` | The unsupported test checks commit count and Task HEAD, but misses index, worktree contents, approval metadata and interrupted recovery. | Compare both refs, porcelain status, Task status and approval fields. Add the interrupted-squash case. |
| `crates/tervin-app/src/state.rs:6572–6601` | Both denials have identical reasons. Swapping their audit IDs would pass. | Use distinct reasons and call IDs, reverse delivery order, and assert each marked Run names its own audit UUID. Include failed audit insertion and raised-limit retry. |

The fake executable is appropriate for queue control-flow tests. The existing real-tool contract tests do not cover the queue's selection of the report or tree.

### 10. Documentation overstates the guarantees

**Introduced.**

- `docs/ARCHITECTURE.md:1643–1649` claims the stop precedes Git writes and that a resolved conflict requires reverification or ending the session. Recovery can already have moved a ref. Missing or unreadable `cb` also permits progress, and explicit reapproval of an up-to-date branch remains available.
- `docs/AGENTS.md:208–209` implies every refusal has circuit-breaker's words. Human refusals, missing audit records, and unconfirmed delivery do not.
- `specs/feat-remainders-f-protected/plan.md:56–59` names two tests differently from their implemented names.

**Smallest fix:** Qualify the guarantees with the actual recovery, delivery and fallback conditions, and correct the test references.

## What holds up

**Existing merge gates.** I found no direct control-flow path by which a `cb` answer grants approval, suppresses the project's configured checks, bypasses their Rules questions, or skips the later approval checks. The already-landed recovery path and explicit human reapproval override both predate this change. Finding 1 concerns which work those checks are applied to.

**Refusal attribution.** The per-decision `OnceLock`, ordered recorder, and fresh recursive decision after `AskAgain` handle late delivery and concurrent calls correctly. Failed audit insertion falls back to an independent Run ID. `PassedOn` and `Unheard` do not manufacture enforced refusals. Tervin's own failed consultation retains `tervin` as authority. Older `run_` IDs do not join. The audit text remains mutable and outside the seal, as disclosed by the tooltip.

**Run IDs.** I found no incompatible reader. The ID is opaque, the existing presence mark is appended before sealing, and trace lookup and export use the complete stored ID. The new prefix does not interfere with the existing merge-specific or Orbit-specific handling.

**Verdict:** T026 is largely sound. T031 needs the approved-tree race and stale-answer attribution fixed before landing, along with regression tests that distinguish the actual attempts and commits.

**NO-GO**