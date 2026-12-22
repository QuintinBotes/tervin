# Review of `ac2fdadde`

**NO-GO.** I found two P1 issues in the window’s handling of persisted findings. The SQLite migration and the host’s handling of reviewer-supplied state look sound.

I compared the commit with `HEAD~1`, read the plan and spec, and exercised the actual React hook in memory with controlled IPC replies. I also checked the new SQL against all 22 earlier board fixtures using in-memory copies. I made no repository changes and did not run the full build or test suites.

## P1

### 1. A finding can appear under another Task when a checkout changes hands

**Introduced by this change.** `ui/src/surfaces/review/useFindings.ts:114,157,245` and `crates/tervin-app/src/reviewers.rs:439–455`.

The host deliberately captures the Task before starting the reviewer. The window associates the resulting findings with the checkout path alone. It never checks the returned `task_id` against the Task currently holding that checkout.

**Trigger**

1. Start a reviewer on Task A’s checkout W.
2. While it runs, finish A and let Task B take W.
3. Switch away and back so Review loads B’s findings.
4. Let A’s reviewer answer.

I reproduced this with controlled replies. The window drew A’s finding alongside B’s findings. The host correctly refuses to judge A’s row through B, but the window has already presented it under B.

There is a related gap before launch. The sheet freezes the diff without freezing its Task identity. If ownership changes between opening the sheet and pressing Run, the host can save A’s diff against B.

**Fix:** Bind the frozen review and displayed findings to the Task ID as well as the checkout. Refuse a changed association at launch and reconcile late answers against the current owner.

### 2. A late Verify reply resurrects a dropped finding

**Introduced by this change.** `ui/src/surfaces/review/useFindings.ts:201–213,240–245`.

Verify and Drop remain available while a judgement is outstanding. Each reply replaces the finding unconditionally.

**Trigger**

1. Press Verify, then Drop before Verify answers.
2. The board records Verify followed by Drop.
3. Deliver the Drop reply first, then the earlier Verify reply.

I reproduced this. The finding disappeared, then returned as **Verified by you**, with **Comment with it** available. The board still held it as dropped.

This breaks the promise that a dropped finding stays dropped and makes a finding eligible for a comment when its recorded state no longer permits that.

**Fix:** Serialize judgements per finding or reject superseded replies. A dropped row must never be revived by an older observation.

## P2

### 3. A list and a run answer can draw the same finding twice

**Introduced by this change.** `ui/src/surfaces/review/useFindings.ts:108–115,153–157`.

**Trigger:** Start a reviewer, switch checkout and return while it finishes. Let `finding_list` observe the committed rows before `reviewer_run` delivers its answer.

The list installs the rows. The run answer blindly appends them. I reproduced two rows with the same finding ID and React key.

The `changes` counter protects the opposite reply order only. Merge persisted findings by ID.

### 4. A later visit cannot report that the reviewed change set moved

**Introduced for persisted findings.** `ui/src/surfaces/review/useFindings.ts:287–295` and `crates/tervin-work/src/model.rs:650–673`.

**Trigger:** Review two files, verify a finding on the first, leave Review, change or commit the second file, then reopen Review with the first hunk unchanged.

The earlier run always has `changed: null`. The window retains the reviewer’s claimed head and individual patches, but no independently observed head or identity of the complete reviewed diff.

Consequently, a warning available during the original visit disappears on reopening. User Story 2, acceptance scenario 4, remains unmet. The parent already lacked a true HEAD comparison, but persistence introduces this additional loss of information.

### 5. A verified finding can be offered for a hunk Review is not drawing

**Pre-existing, carried forward.** `ui/src/surfaces/review/useChanges.ts:292–306,474` and `ui/src/surfaces/review/useFindings.ts:220–241`.

**Trigger:** Stage one change in a file, make a separate unstaged change in that file, and verify a reviewer finding on the staged hunk.

Findings compare against `whole`. The visible diff and comment freshness check prefer `pending`. The window can therefore offer **Comment with it** for a hunk absent from the displayed diff, then immediately classify the resulting comment as stale.

Use the same hunk selection for presentation, proposal and comment freshness.

### 6. A project switch can miss Stop while the board lookup is outstanding

**The new lookup widens a pre-existing race.** `crates/tervin-app/src/reviewers.rs:209–220,439–448` and `ui/src/surfaces/review/useFindings.ts:129–136`.

**Trigger:** Hold the board connection busy, press Run, then leave Review before `task_holding` returns.

The cleanup sends Stop and discards the active ID. The host has not registered the run yet, so Stop returns false. Once the lookup finishes, the reviewer can start unseen.

Registration should cover the entire asynchronous launch, including the board lookup.

## P3

### 7. The public store API permits an invalid judgement transition

**Introduced.** `crates/tervin-work/src/store/findings.rs:109–129`.

`judge_finding` accepts `FindingState::Candidate`. An internal caller can therefore change a verified row back into a candidate while attaching a judge and timestamp. The IPC enum prevents this today. The shared store should enforce the same invariant before specs 020 and 026 acquire writers.

### 8. The architecture document contradicts the implemented storage model

**Introduced by leaving the earlier statement in place.** `docs/ARCHITECTURE.md:319–320,439–443`.

The earlier paragraph still says nothing stores a finding and no command exists. The later paragraph documents both.

## What holds

| Question | Assessment |
|---|---|
| Host Task isolation | Project filtering, exclusion of archived and finished Tasks, refusal of ambiguous ownership, and SQL matching both Task and finding ID are correct for a stable checkout. |
| Reviewer-controlled fields | The parser ignores reviewer-supplied judgement fields. The writer mints the ID, uses the configured reviewer name and initializes candidate state. |
| Agent and verdict delivery | I found no direct route from reviewer output to an agent, comment or verdict. The normal path requires verification, a comment draft and explicit delivery. Finding 2 compromises the current-state check. |
| Save failure | The inserts are transactional. A save error preserves the original `RunAnswer` and supplies `not_kept`. I found no change to the exit, overflow, partial-input or stopped-run classification. |
| Migration | The table and index are created inside the migration transaction before stamping 21. The unconditional creation batch covers fresh and earlier boards. The new SQL succeeded on all 22 historical fixtures. The v21 fixture passed SQLite integrity and foreign-key checks. |

## Test assessment

The storage tests provide useful coverage of rollback, reopening, judgement attribution, cross-Task refusal and terminal Drop. The real subprocess test also exercises a genuine foreign-key failure during saving.

There are three important gaps:

- **P3 — Introduced.** `review.findings.dom.test.tsx:274–291` claims verification happens only once recorded. It checks rejection and eventual success, but never holds a successful reply pending to assert that the row remains a candidate throughout.
- **P3 — Introduced.** The same test returns `run_id: "x"` for a newly generated run. This exercises the earlier-run grouping instead of the actual current-run grouping.
- **P3 — Introduced.** `review_findings.rs:424–453` checks that two findings survive a failed save, but does not check the complete original findings, the run outcome, exit status, input accounting or an empty `kept` result.

The new DOM tests also need controlled reply-order and checkout-reassignment cases. Those are the cases that exposed both P1s and the duplicate-row defect.

**NO-GO.**
---

# What was done with each finding (the one review; no second was asked for)

| # | Done |
|---|---|
| 1 (P1) | Fixed. The sheet holds the Task it opened under; the host keeps findings only where that Task still holds the checkout as the run starts; the window draws no kept finding under another Task, and says where they are. `a_checkout_another_task_took_since_the_sheet_opened_keeps_nothing_on_it`, `a_reviewer_that_answers_after_another_task_took_the_checkout_draws_nothing_under_it`. |
| 2 (P1) | Fixed. A reply never replaces a dropped finding. `a_late_verify_reply_does_not_bring_a_dropped_finding_back`. |
| 3 (P2) | Fixed. Merged by id. `a_finding_the_list_and_the_answer_both_hold_is_drawn_once`. |
| 4 (P2) | Fixed. Each row keeps the window's mark of the whole diff sent. `a_later_visit_says_the_diff_changed_where_the_findings_own_hunk_did_not`. The comparison is with the diff, not HEAD, as it was before. |
| 5 (P2) | Pre-existing, not changed: reported to the coordinator. The comment it makes is marked as moved at once. |
| 6 (P2) | The part this change added is fixed: the board is asked beside the run, not before it. `a_stop_reaches_a_run_whose_board_has_not_answered`. The wait on `confined_to_project` before it is pre-existing. |
| 7 (P3) | Fixed: the store refuses a judgement back to candidate. `verifying_records_by_whom_and_when`. |
| 8 (P3) | Fixed in `docs/ARCHITECTURE.md`. |
| Tests (P3) | The Verify reply is held pending in the test for 2; `a_kept_finding_is_drawn_under_the_run_of_this_window_that_found_it` uses the run's own id; the failed-save test compares the whole answer. |
