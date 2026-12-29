# Tasks that merge together: review round 1

- When: 2026-12-26
- Commit: `1ec086a4`
- Command: `codex exec --sandbox read-only --ephemeral -m gpt-6.3-astra -c model_reasoning_effort=high`

Verdict, verbatim:

Reviewed `da9954d6..1ec086a4`, covering all 29 changed files. **The all-or-none guarantee does not hold.** Two separate races allow a member to merge alone.

I made no changes. I checked the queue SQL against in-memory SQLite databases, compared the extracted verdict logic with the original, and inspected the Git and React paths. I did not run the Rust or React suites because this was a read-only review.

## P1 — Wrong work can land

### 1. A withdrawn approval can shrink a set while it is starting

**Introduced.** [set.rs:269–283](crates/tervin-app/src/work/merge_queue/set.rs#L269), [store/merge_queue.rs:460–488](crates/tervin-work/src/store/merge_queue.rs#L460)

`begin_merge` claims every row in the set. `members` subsequently reads whichever rows remain. It ignores `waits`, and neither `note_merge_set` nor `land_merge_set` verifies that the supplied members constitute the original set.

**Concrete input**

1. Approve A and B in one set.
2. Pause immediately after `begin_merge` commits, before `members` reads.
3. Send B back with a note.
4. Resume the step.

A alone goes through preparation, checks and landing. B remains a member of what is now a one-Task set.

I reproduced the SQL portion in memory. A had `waits = 1` after B disappeared, yet the statements recording A's landing and closing A's approval each affected one row.

The existing test at [merge_queue.rs:2299](crates/tervin-app/tests/merge_queue.rs#L2299) withdraws approval during checks, after the vulnerable read.

### 2. A second process can make a set while Approve is deciding to merge immediately

**Introduced.** [merge_queue.rs:284–295, 340–352](crates/tervin-app/src/work/merge_queue.rs#L284), [set.rs:204–219](crates/tervin-app/src/work/merge_queue/set.rs#L204)

`admit` reads membership before acquiring the repository lock. The verdict mutex is local to each process. Making a set does not modify the Task itself, so the subsequent Task equality check cannot detect it.

**Concrete input**

- A and B are in Review, with clean branches containing the current `main`. The queue is empty.
- Process one approves A and pauses after reading `in_set = false`.
- Process two makes the set A+B and releases the repository lock.
- Process one resumes, acquires the lock and takes the immediate squash route.

A lands without B's approval or the set's checks. Membership must be established under the same lock that protects the immediate merge.

### 3. A squash hook can introduce unapproved content

**Introduced exposure through an existing Git helper.** [set.rs:527–564](crates/tervin-app/src/work/merge_queue/set.rs#L527), [git-service/lib.rs:1534–1544](crates/git-service/src/lib.rs#L1534)

The trial establishes whether Git reports conflicts. Its resulting trees are discarded. During a non-fast-forward squash, `merge_squash` takes the expected tree from the index **after** the `post-merge` hook has run.

The second member of a normal set already presents this situation.

**Concrete input**

A adds `a`, B adds `b`, both branching from the same `main`. Install this `post-merge` hook.

```sh
#!/bin/sh
if test "$1" = 1 && test -f b; then
    echo extra > unreviewed
    git add unreviewed
fi
```

The second squash accepts the index containing `unreviewed` as its expected tree. A passing project check permits that file to land. Neither approved branch contained it.

The existing hook-refusal test does not cover this case.

### 4. Checks can pass on different files from those that land

**Pre-existing weakness, inherited by sets.** [set.rs:464–476](crates/tervin-app/src/work/merge_queue/set.rs#L464), [merge_queue.rs:1395–1402](crates/tervin-app/src/work/merge_queue.rs#L1395)

The scratch checkout is checked for cleanliness after the checks. There is no equivalent verification immediately before running them.

**Concrete input**

B commits a tracked file `result` containing `bad`. A `post-commit` hook changes its working copy to `good` without staging it. Configure the project check as:

```sh
grep -qx good result && git restore result
```

The check passes and leaves the checkout clean. The fast-forward then lands `bad`.

Comparing commit trees catches a hook that commits different files. It does not catch this working-copy change.

### 5. A changed project check list can escape the final validation

**Pre-existing race, inherited by sets.** [set.rs:678–716](crates/tervin-app/src/work/merge_queue/set.rs#L678), [store.rs:3400–3440](crates/tervin-work/src/store.rs#L3400)

`still_passed` reads the configured checks and their results before opening the landing transaction. The transaction rechecks review findings, but it does not recheck the project gates.

**Concrete input**

Let the combined checks pass. Pause after `still_passed` succeeds, then save an additional required check `exit 1` from another process. Resume landing.

Saving the checks clears the recorded results without changing either Task. The verdict transaction can therefore succeed and merge the set without running the new check.

## P2 — Defects a person can encounter

### 6. Withdrawing a member can leave the entire repository waiting for an obsolete check

**Introduced.** [set.rs:587–605](crates/tervin-app/src/work/merge_queue/set.rs#L587), [gates.rs:464–470, 647–659](crates/tervin-app/src/gates.rs#L464)

Combined checks belong only to the last member. The cancellation test asks only whether that member still has a queue row.

**Concrete input:** Approve A then B. Configure a check requiring a Rules approval. While the question is open, send A back.

B remains queued, so the question survives and the step retains the repository lock. Merge next and Take apart cannot proceed until someone answers the obsolete question. Approving it can also run the combined check after A's approval was withdrawn.

### 7. An interrupted scratch checkout can prevent every subsequent set from starting

**Introduced.** [set.rs:343–363, 540–543](crates/tervin-app/src/work/merge_queue/set.rs#L343), [git-service/lib.rs:1897–1905](crates/git-service/src/lib.rs#L1897)

Every set in a repository reuses one scratch path. Cleanup assumes a single forced `git worktree remove` can clear it.

**Concrete input:** Interrupt `git worktree add` while the scratch registration is locked for initialization, leaving its directory present. Restart and press Merge next.

Git requires force twice to remove a locked worktree. Every retry encounters the same failure. A partially created directory with no usable registration presents a similar problem.

The restart test at [merge_queue.rs:2389](crates/tervin-app/tests/merge_queue.rs#L2389) constructs a successfully registered worktree and adds a loose file. It misses interruption during creation.

### 8. The trial and the eventual merge can use different orders

**Introduced.** [useMergeSets.ts:28–31](ui/src/surfaces/review/useMergeSets.ts#L28), [set.rs:150–169, 269–283](crates/tervin-app/src/work/merge_queue/set.rs#L150), [store/merge_queue.rs:116–127](crates/tervin-work/src/store/merge_queue.rs#L116)

Look uses the supplied Task order. The actual merge uses queue approval order.

**Concrete input:** A adds file `a`. B branches from A and adds file `b`. Look at A then B, make the set, and approve B before A.

The trial succeeds. During execution B contributes both files, leaving A with an empty squash that Git refuses to commit. Repeated Merge next presses retain this order and fail again.

The order should be persisted and used consistently, or the interface should explicitly describe which order was tried.

### 9. Combined check results become misleading results for an individual Task

**Introduced.** [set.rs:585–605](crates/tervin-app/src/work/merge_queue/set.rs#L585), [useBoard.ts:1043–1063](ui/src/surfaces/board/useBoard.ts#L1043)

The combined run replaces the last Task's ordinary check results. The Board subsequently treats those results as evidence about that Task's own work.

**Concrete input:** Use the existing test's A and B that pass individually and fail together. After the combined failure, take the set apart and open B's Board card.

B shows the failed check and offers Send back for a failure observed only in combination with A. The recorded result carries no distinction between those two checkouts.

### 10. Recovery after a partial target reset incorrectly retains a member's checkout

**Introduced.** [set.rs:433–434](crates/tervin-app/src/work/merge_queue/set.rs#L433), [merge_queue.rs:792–809](crates/tervin-app/src/work/merge_queue.rs#L792), [work.rs:4867–4902](crates/tervin-app/src/work.rs#L4867)

The single-Task recovery path assumes the source branch holds `row.landing`. A set deliberately leaves the source branch at `row.tip`.

**Concrete input:** Follow the test at [merge_queue.rs:2359](crates/tervin-app/tests/merge_queue.rs#L2359). Fail the board commit after A+B land, move `main` back one commit, take the set apart and record A.

A becomes Done, but cleanup reports that its branch advanced and keeps its worktree, even though A's branch never moved. The test checks the target history and content, omitting cleanup.

### 11. Make accepts members that cannot participate

**Introduced.** [set.rs:114–125, 211–217](crates/tervin-app/src/work/merge_queue/set.rs#L114), [work.rs:3941–3949, 3993–4008](crates/tervin-app/src/work.rs#L3941)

`chosen` checks for recorded checkout metadata and refuses open pull requests. It does not validate the actual checkout during Make or refuse an already merged pull request.

**Concrete inputs**

- Look at A+B, remove B's worktree outside Tervin, then press Make. The set is accepted.
- Give B a recorded merged pull request while it remains in Review with checkout metadata. Make A+B, then approve B as merged on GitHub.

The latter records B as Done outside the queue, leaving A waiting for an approval B cannot supply. Take apart is required.

### 12. Failed set attempts disappear from the Ledger

**Introduced.** [set.rs:322–338](crates/tervin-app/src/work/merge_queue/set.rs#L322), [merge_queue.rs:535–541](crates/tervin-app/src/work/merge_queue.rs#L535), [ledger.rs:77–80](crates/tervin-app/src/ledger.rs#L77)

**Concrete input:** Approve two Tasks that conflict on the same line and press Merge next.

The set records stopped queue rows but no failed merge Run. The ordinary queue records the failure, and the Ledger contract explicitly requires it. Taking the set apart or approving again can erase the remaining visible explanation.

## P3 — Incorrect or incomplete presentation

| Finding | Location | Origin |
|---|---|---|
| The queue introduction says every branch is rebased, checked and merged individually. The empty-queue sentence also promises immediate merging for eligible branches even when they belong to an unapproved set. | [strings.ts:3433–3439](ui/src/lib/strings.ts#L3433), [useMergeQueue.ts:55–57](ui/src/surfaces/review/useMergeQueue.ts#L55) | Introduced by applying existing copy to sets |
| A partial landing is reported as “Nothing of … is merged” immediately before explaining that the target holds some members. | [set.rs:330–333, 433–434](crates/tervin-app/src/work/merge_queue/set.rs#L330) | Introduced |
| Look remains valid across changes to branch tips, the target and checkout content, provided the selected IDs remain identical. Its result continues to say “just now.” | [useMergeSets.ts:24–31, 72–79](ui/src/surfaces/review/useMergeSets.ts#L24) | Introduced |
| Set steps reuse circuit-breaker and review-voice wording that describes a rebase which never happened. Circuit-breaker is also consulted only before preparation despite the plan promising another consultation after checks. | [set.rs:445–477](crates/tervin-app/src/work/merge_queue/set.rs#L445), [merge_queue.rs:578–585](crates/tervin-app/src/work/merge_queue.rs#L578) | Introduced for sets |

## What holds

- **Board transaction and ordinary crash recovery.** Given a complete, stable membership list, the set writes all landing commits together, performs one target fast-forward inside the verdict transaction, and can record a completed fast-forward after a failed board commit. The membership race in finding 1 undermines that prerequisite.
- **Existing verdict behavior.** I compared the extracted `settle` body with `da9954d6`. Its validation, gate handling, transitions, verdict recording, board rules and Send back cleanup are equivalent. I found no independent regression in Send back, Reject or `finish_merged`. An ordinary Task can intentionally pass an incomplete set.
- **Schema 26.** The new table is created within the existing immediate migration transaction before stamping. I checked the DDL against an empty in-memory database and an in-memory copy of v25, and inspected the v26 fixture. SQLite's `quick_check` passed. The absence of a membership foreign key correctly preserves deleted members.
- **Project and path boundaries.** The new commands accept IDs. Look and Make resolve Tasks through the active project's `task_row`; Break binds both set ID and project root. I found no direct cross-project lookup or caller-supplied filesystem path. Break silently succeeding for an unknown or foreign set is a minor reporting issue.
- **Independence.** The interface explicitly acknowledges that Tervin cannot establish independence. The dependency query is limited to direct recorded relationships, and the overlap and trial results are presented as observations. That part of the design holds.

The two approval races alone are release blockers. The existing tests cover withdrawal during checks and recovery after a completed Git move, but miss the intervals where membership is established and where Git is creating the scratch checkout.

**NO-GO**