# Review round 1: the merge queue, Launchpad and the rest of 013 (#108)

- **When**: 2026-12-22.
- **Commit**: `b33ac284`, against `92e6cc6f` of `v3-p4-models`.
- **Command**: `codex exec --sandbox read-only -c model_reasoning_effort=high -`, the brief on stdin, from the worktree root.
- **Brief**: `specs/feat-review-013b/review-brief.txt`.
- **Verdict**: NO-GO. One round was allowed, so what follows was fixed and not reviewed again.

## What was done about each

Tests are in `crates/tervin-app/tests/merge_queue.rs` unless another file is named.

1. **Recovery can mistake another commit.** Fixed. The branch is made one commit before the checks, the row
   holds it, and landed means the target holds that commit: `the_same_files_committed_by_someone_else_are_not_taken_for_this_merge`.
2. **Checks can pass on files not committed.** Fixed. The worktree must be clean at that commit when it
   lands: `a_check_that_passed_on_work_no_commit_holds_merges_nothing`. A file changed and changed back while a
   check runs is not seen.
3. **An earlier pass can be read.** Fixed. The step claims the run and reads that run's own answer:
   `a_run_that_began_on_the_branch_as_it_was_does_not_pass_it_as_it_is`.
4. **The target and the staged tree.** Fixed for the queue. Hooks run before the checks and the target takes a
   fast-forward or nothing: `a_target_that_moved_during_the_checks_is_not_merged_into`,
   `a_branch_squashed_in_place_lands_by_fast_forward_or_not_at_all` (git-service). An Approve that merges at once
   still squashes on the target as it did before this branch, and runs no checks.
5. **A pull request, Orbit or Unknot during the checks.** Fixed: each is asked again right before the merge.
   `a_pull_request_opened_during_the_checks_takes_the_approval_out_of_the_queue`. Orbit's and Unknot's second ask
   share that code and have no test of their own.
6. **The approval loses its commit.** Fixed: `an_operation_the_queue_did_not_start_leaves_the_approval_of_that_commit_alone`,
   `work_added_to_a_settled_conflict_is_not_what_was_approved`.
7. **A project switch redirects a merge.** Fixed: the project is read once, at the press. No test: the
   command needs a running window.
8. **A pull request under another project's Rules.** Fixed: refused where the open project changed. No test, for
   the same reason.
9. **A legacy Task leaves Review while queued.** Fixed: `a_queued_task_whose_review_predates_gates_leaves_review_only_by_a_verdict` (tervin-work).
10. **A landed merge loses its approval.** Fixed: landed is asked first, and a verdict on such a Task is
    refused. `a_merge_git_made_and_the_board_could_not_record_is_recorded_next_and_not_made_twice`.
11. **Crash boundaries.** After the rebase and before its note: still asks for the approval again. Between the
    squash and its commit: the branch is put back and the target is never left dirty. The board failing after git:
    said as it is (the test in 10). After the board and before the cleanup: the worktree and the branch stay, as with
    every Approve today; not changed.
12. **The lock covers too little.** Fixed: keyed on the shared git directory, and an Orbit candidate's Approve
    takes it. `two_worktrees_of_one_repository_opened_as_projects_merge_one_at_a_time`. The Orbit half has no test.
13. **A held check keeps the lock.** Fixed: `a_send_back_withdraws_the_check_a_person_was_asked_about_and_ends_the_step`.
14. **A resumed agent.** Fixed: `a_thread_resumed_since_the_approval_keeps_its_checkout`. Only a Thread of
    the same Tervin process is seen.
15. **A Task with no Thread.** Said, not run: `a_task_with_no_thread_says_its_checks_cannot_run_and_approve_still_merges_it`.
16. **The Ledger.** Fixed: one row per merged commit, and a row that could not be written is said (the test in
    10 counts the row).
17. **Launchpad's duplicates.** Fixed: a lock across processes, and a Task whose body names the issue holds it.
    `a_task_made_just_before_tervin_ended_is_not_made_again` (`speckit_issues.rs`).
18. **Another repository's issue.** Fixed: `a_list_of_one_repository_files_nothing_from_the_one_origin_names_now` (`speckit_issues.rs`).
19. **A person's action called the agent's.** Fixed: `a_gate_review_names_the_runtime_last_recorded_and_the_current_role` (`task_verdict.rs`).
20. **A later run drawn as this one's.** Fixed: `a_later_run_of_the_checks_is_not_drawn_as_what_stopped_the_merge`,
    `a_stopped_row_whose_checks_were_run_again_since_still_says_approve_skips_them` (`review.queue.dom.test.tsx`).
21. **The queue and the verdict bar disagree.** Fixed: one function answers both.
22. **The queue's words.** Fixed in `strings.ts`.
23. **Launchpad's words.** Fixed in `strings.ts`, SECURITY.md, ARCHITECTURE.md and `plan.md`.

Everything below the rule is Codex's answer verbatim.

---

**NO-GO.** The queue fixes several failures from round one, including the ordinary Send back race and the use of old test summaries. It still permits unchecked merges, false recovery of a squash, and approval of work other than what was reviewed.

## P1 — Merge correctness and security

1. **Recovery can mistake another commit for the squash.** Introduced.  
   `crates/git-service/src/lib.rs:1450–1471`, `crates/tervin-app/src/work/merge_queue.rs:443–446, 481`

   `note_merge` persists the two commits **before checks run**. Let a check fail, then independently commit the same tree on the target. Merge next considers the squash landed, skips checks, records Approve and removes the checkout.

   I verified a counterexample against this repository's actual history. With `onto=ec7cfbf0` and `tip=4699aa15`, the predicate accepts `92e6cc6f`, which is a two-parent GitHub merge commit. Its first parent and tree satisfy both comparisons. It cannot be Tervin's squash.

   Recovery needs durable identification of the particular attempted commit and evidence that publication was reached.

2. **Checks can pass on files different from those committed.** Introduced.  
   `crates/tervin-app/src/work/merge_queue.rs:465–481, 542–562`, `crates/tervin-app/src/gates.rs:458–470`

   Queue a branch containing a failing tracked file. Configure a check that waits for a marker before testing that file. While it waits, fix the file without committing, then release the check. It passes. The source commit remains unchanged, so Tervin squashes the failing version. Cleanup may subsequently complain about the dirty worktree, after the merge has landed.

   Cleanliness is checked before rebase. Neither the individual checks nor publication establish that the tested contents still equal the recorded tree.

3. **A concurrent check can let the queue consume an earlier passing result.** Introduced through reuse of an existing check runner.  
   `crates/tervin-app/src/gates.rs:86–94, 116–124, 367–382`

   Start with passing results from before the rebase. Let `pass_now` observe `is_running == false`. Start a manual or Thread-completion run immediately afterwards, pausing it after insertion into `RUNNING` and before `begin_task_gates`. The queue's `run` then merely requests another run and returns success. `first_unpassed` can still read the old passes and permit publication.

   The queue needs an exclusive check attempt whose own completed results it consumes, identified by run and commit.

4. **The final target and staged tree are not protected through publication.** Pre-existing Git helper, newly relied upon for the queue's checked-merge guarantee.  
   `crates/tervin-app/src/work/merge_queue.rs:545–562`, `crates/tervin-app/src/work.rs:3679–3707`, `crates/git-service/src/lib.rs:1438–1444`

   Advance `main` from a terminal after the final target comparison and before `git merge --squash`. A clean, nonconflicting advance can produce a combined tree that was never checked. Independently, a normal pre-commit formatting hook that stages changes can alter the committed tree after checks passed.

   The repository lock coordinates participating Tervin operations only. The squash helper never verifies the resulting commit's parent or tree.

5. **A pull request opened during checks can be merged over locally.** Introduced.  
   `crates/tervin-app/src/work/merge_queue.rs:335–361, 395–405, 534–562`, `crates/tervin-app/src/pull_request.rs:1156–1201`

   Start a queued merge with a long-running check. Open a PR for that Task and let Tervin record it as open. Release the check. The landing transaction checks the Task and queue ownership, but the PR lives in another table and is never consulted again. The local squash can land and delete the branch while the PR remains open.

   The same timing gap applies to a newly failing Orbit verification or withdrawn Unknot acceptance. Those holds are evaluated before the checks.

6. **A queued approval can lose its binding to the reviewed commit.** Introduced.  
   `crates/tervin-app/src/work/merge_queue.rs:449–463`, `crates/tervin-work/src/store/merge_queue.rs:207–216`

   Approve a picked arena lane. Before its turn, leave an unrelated Git operation in progress in that lane. Merge next treats *any* operation as a conflict and clears `tip`. Abort the operation, add unrelated commits, then retry. The approved-tip comparison is now disabled, including for the arena pick.

   The documented allowance for a person's conflict resolution needs to be confined to the queue's own interrupted rebase. Currently even an aborted operation grants that allowance.

7. **A project switch can redirect a merge to another repository.** Introduced.  
   `crates/tervin-app/src/work/merge_queue.rs:658–670, 676–705`, `crates/tervin-app/src/work.rs:2405–2412`

   Have queued work in projects A and B. Press Merge next in A. Switch the open project after the first queue read but before the spawned future constructs `verdict_host`. The future reads B's root and steps B's queue. The automatic start following Approve has the same gap.

   Capture the intended project and queue head when the action is requested, then validate both when claiming the step.

8. **A PR can be evaluated under another project's Rules.** Pre-existing, with a larger window introduced by the guard scan.  
   `crates/tervin-app/src/work.rs:1382–1409`, `crates/tervin-app/src/pull_request.rs:1153–1178`

   Give project A a rule denying PR creation and project B a policy permitting it. Start Create in A and switch to B while publish-guard runs. The PR object retains A's root and destination, while `permit` obtains the currently open root from application state. The action for A can therefore be judged under B's policy.

   The issue-creation path already checks for this class of project change in `issues.rs:691`.

## P2 — State, recovery and locking

9. **Legacy Review Tasks can still bypass their queued approval.** Introduced.  
   `crates/tervin-work/src/store/merge_queue.rs:117–125`, `crates/tervin-work/src/store.rs:5277–5289, 5549–5565`, `crates/tervin-app/src/work.rs:3008–3037`

   Open an existing board containing an `in_review` Task with a checkout and no pending Pr gate. These cards are explicitly supported. Queue it, then move it to Done. The departure guard sees no gate and the move deletes the queue row without a squash. Moving it to Cancelled and archiving can retire its clean checkout.

   Queue membership must independently protect Review departure.

10. **An already landed squash can permanently lose its approval.** Introduced.  
    `crates/tervin-app/src/work/merge_queue.rs:331–333, 395–445`, `crates/tervin-work/src/store/merge_queue.rs:263–274`

    Kill Tervin after Git commits and before SQLite commits. Before retrying, have a PR recorded as open. Merge next deletes the queue row before it asks whether the squash landed. The original approval and its recovery evidence disappear. A Send back or Reject after the crash can likewise remove that evidence.

    Reconcile a possibly published attempt before allowing another decision to discard it.

11. **Several crash boundaries require manual intervention, and the failure message can contradict Git.** Introduced for queued merges.  
    `crates/tervin-app/src/work/merge_queue.rs:247–261, 421–481, 564–574`, `crates/tervin-work/src/store.rs:4136–4140`

    - Kill after rebase but before `note_merge`. Retry sees a differing source tip and demands approval again.
    - Kill after `merge --squash` but before `commit`. Retry encounters a dirty target and stops, leaving the index for manual repair.
    - Let Git commit successfully and make the board commit fail. The returned sentence says the Task **“is not merged”** despite Git having committed it.
    - Kill after the board commits but before cleanup. The queue row is gone, so subsequent steps cannot retry cleanup.

    The third case is particularly misleading because the code already knows the Git operation succeeded.

12. **The repository lock covers fewer operations than the design claims.** Introduced limitation.  
    `crates/tervin-app/src/work/merge_queue.rs:45–50, 203–206`, `crates/tervin-app/src/work.rs:3376–3392`, `crates/git-service/src/lib.rs:740–761`

    Open two linked worktrees of one repository as separate projects. Each obtains a different lock because the key uses `--show-toplevel`, although both have the same Git common directory. An Orbit candidate approval also bypasses `admit` entirely. Approve an Orbit candidate while another Task's queue check is running and the candidate can squash during that step.

    The shared board write transaction offers additional serialization of actual Git writes for processes using that board. It does not serialize the entire merge operation or enforce the promised repository-wide exclusion.

13. **Cancelling a queued Task does not release a held check's merge lock.** Introduced.  
    `crates/tervin-app/src/work/merge_queue.rs:224–242, 346–361`, `crates/tervin-app/src/gates.rs:531–532, 573–589`

    Start a check requiring human approval. Send the Task back or Reject it without answering the check. The queue row disappears, but the step remains blocked on the approval receiver indefinitely, holding the repository lock. Subsequent merges are refused until somebody answers the obsolete request or the process exits.

    I found no ordinary circular wait between `serial` and the file locks. `try_lock` is nonblocking, and the approval resolver can answer without `serial`. The problem is the missing cancellation path.

14. **A resumed agent can still own the checkout when the queue removes it.** Introduced.  
    `crates/tervin-app/src/commands.rs:8201–8223`, `crates/tervin-app/src/work.rs:3475–3492`, `crates/tervin-app/src/work/merge_queue.rs:534–572`

    Queue a resumable Task, restart Tervin and resume its Thread while it remains in Review. Resume accepts the retained Task claim. Merge next neither checks the live Thread registry nor stops the resumed session. A clean checkout can be removed underneath it.

    The initial stop at Approve is insufficient for an approval that can wait across launches.

15. **Some valid queued Tasks cannot run project checks.** Introduced integration defect.  
    `crates/tervin-app/src/gates.rs:372–377`, `crates/tervin-app/src/partner.rs:1161–1167`, `crates/tervin-app/src/work/merge_queue.rs:346–359`

    Have a partner implementation supply a Task's branch and worktree without a Thread. Put it in Review, advance the target, and approve with project checks configured. The queue can rebase it, but the check runner refuses because `thread_id` is absent. Every retry encounters the same refusal. The remaining direct-approval escape bypasses the intended checks.

16. **The Ledger can omit a completed step or record publication twice.** Introduced.  
    `crates/tervin-app/src/work/merge_queue.rs:255–272, 289–313, 564–566`

    Fail `append_run` while leaving Git and the board writable. The error is logged and the board still commits, permanently losing the Run. Alternatively, kill the app after the successful Ledger append and before the board commit. Recovery appends another successful merge Run with a fresh ID for the same publication.

    A recovery step should identify what it recovered. A durable attempt identity would also allow idempotent recording.

## P2 — Launchpad and interface honesty

17. **Launchpad's duplicate prevention is neither atomic nor cross-process.** Introduced.  
    `crates/tervin-app/src/issues.rs:387–445`, `crates/tervin-work/src/store.rs:516–521, 4267–4275`

    Have two Tervin processes take issue #9 before either writes its association. Both can create a Task because the mutex is process-local and the issue table makes only `task_id` unique. A crash between Task creation and `note_issue` also leaves an unlinked Task that a retry duplicates.

18. **Make a Task can import a different repository's issue.** Introduced.  
    `ui/src/surfaces/review/useLaunchpad.ts:18–23`, `crates/tervin-app/src/issues.rs:390–412`

    Display repository A's issue #9, change `origin` to repository B without changing the project directory, then press Make a Task. The request supplies only the project path and number. It fetches B's #9 and files it under the action drawn for A's issue.

19. **The observed-gate sentence can attribute a person's action to an agent.** Introduced.  
    `crates/block-engine/src/store.rs:2597–2615`, `crates/tervin-app/src/ledger.rs:314–325`, `ui/src/lib/strings.ts:3080–3081`

    A host-reported command executed by the person can produce `Actor::Human` with `Gate::Observed`. The new query considers the Task or Thread and gate, but ignores the actor. Review then says Tervin saw something the Task's agent did.

20. **Queue check results can describe a different run.** Introduced.  
    `crates/tervin-app/src/work/merge_queue.rs:612–619`, `ui/src/surfaces/review/useMergeQueue.ts:58–65`

    Let a queue check fail. Run the Task's checks manually afterwards and obtain a pass. The queue listing selects current Task results by timestamp, so it displays the later pass beside the earlier stopped attempt. It can also hide the explanation of the unchecked approval override.

## P3 — Remaining discrepancies

21. **The queue and verdict bar disagree after restart.** Introduced.  
    `crates/tervin-app/src/work/merge_queue.rs:621–626`, `crates/tervin-app/src/work.rs:2331–2337`, `ui/src/surfaces/review/useVerdict.ts:293–294`

    The queue converts an abandoned `merging` row to Stopped for display. The verdict bar reads the stored state directly and disables Approve as though the step were still running.

22. **The queue copy invents a reason and implies automatic progression.** Introduced.  
    `ui/src/lib/strings.ts:3071–3078`, `ui/src/surfaces/review/useMergeQueue.ts:39–44`

    Shared files are presented as the cause of queue ordering, although admission uses approval order regardless of overlap. The approval notice also implies automatic merging when a Task's turn arrives. The implementation starts one step and does not drain subsequent rows.

23. **Launchpad's disclosure and prompt description are inaccurate.** Introduced documentation and interface discrepancy.  
    `ui/src/lib/strings.ts:3046–3047`, `crates/tervin-app/src/issues.rs:394–405, 421–429`, `crates/tervin-app/src/work.rs:8142–8154`

    Make a Task performs another authenticated GitHub read, which discloses the repository and issue number. “Nothing is sent” is too broad. Separately, the ordinary launch prompt intentionally excludes the Task body, so the plan's claim that the imported issue body becomes the launch prompt is incorrect.

## Other review conclusions

- **Schema migration:** The new table is created inside the existing migration transaction. I applied its DDL to an in-memory copy of the v18 fixture. All four Tasks remained, the queue was empty, and SQLite reported no foreign-key violations. Both the v18 and v20 fixtures passed integrity checks. The eventual routines integration must account for files already stamped 20, since migration returns early at the current stamp.
- **Send back, Reject and arena picks:** The normal landing transaction correctly requires the attempt's queue row. A completed Send back or Reject prevents that attempt from squashing. The arena store also prevents replacing an existing pick. The exceptions above concern recovery, changed source commits and resumed sessions.
- **Publish-guard:** The new invocation includes both the trimmed title and body before Rules. I found no new direct external upload in that scan. The provided test uses a stand-in, so actual plugin interpretation remains unverified.
- **Outbound traffic:** Launchpad uses the existing `gh` transport. Queue checks also reuse existing opt-in Slack notifications at `gates.rs:178–187, 446–455`, potentially including command text, Thread title and Task key. That route is documented in `SECURITY.md`, but omitted from this plan. Project commands and Git hooks retain their own network behavior.
- **Verification scope:** Read-only source review, Git history checks, SQLite fixture checks and `git diff --check`. I did not run the application or write-producing test suites. No worktree files were changed.

**NO-GO**
