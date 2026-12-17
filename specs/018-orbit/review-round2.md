# Spec 018 — Orbit review, round 2 (the fixes after round 1 only)

Codex (`gpt-6.3-astra`, read-only, reasoning high) reviewed the diff from `e2026f4f` that answers round-1 findings 4, 7, 9, 10 and 12. Its report follows as written; the resolutions are after it.

---

I found **4 P1 and 8 P2 defects** in the diff. Line numbers refer to the changed working tree against `e2026f4f`. This was a static, read-only review. I did not edit files, build, run tests, or invoke Orbit, Claude or Codex.

### P1 — Consent and ledger integrity

#### 1. Merge can miss a failed verification through a project path alias

`crates/tervin-app/src/work.rs:1551–1554`

Merge uses the canonical `task.project_root` to find Orbit records. Launch stores the original `host.root` spelling, and `approval()` compares paths directly.

**Trigger:** Open `/tmp/repo` on macOS, launch and verify through that path, then reopen `/private/tmp/repo`. The same Task and approved PR are available, but the FAIL record stored under `/tmp/repo` is invisible to the merge check. Merge proceeds without a reason.

**Fix:** Use the same canonical project identity for Orbit persistence, lookup, reconciliation and merge. Account for existing records stored under aliases.

#### 2. A reason for one verification can override a different verification

`ui/src/surfaces/review/useVerdict.ts:156`  
`ui/src/surfaces/review/usePullRequest.ts:193–196`  
`crates/tervin-app/src/work.rs:1549–1555`

The new merge request carries only the reason. The host applies it to whichever failing verification it finds when processing the request.

**Trigger:** In window A, enter a reason for a flaky test failure. In window B, verify the same run again and obtain a different FAIL or INCOMPLETE. Merge from A. The host accepts the old reason against the new verdict and records it as though the person had reviewed that verdict.

The verdict mutex does not prevent this sequence because the second verification has already completed.

**Fix:** Give each authoritative verification an identity. Include the displayed run and verification identity in `MergeShown`, compare them under the verdict mutex, and reject stale overrides. Clear the UI reason when that identity changes.

#### 3. A successful detached launch can be sealed as Failed

`crates/tervin-app/src/orbit.rs:1593–1601, 1627–1630`

The new `abandon` path treats a failure to save an accepted run's record as a failed start. A detached launcher's exit cannot stop the work handed to Orbit's service.

**Trigger:** Orbit accepts a detached run, returns its ID and exits successfully. The record save fails, for example because the returned ID already has a record. Tervin appends `Failed` with no exit code, deletes the pending attempt and rolls back the card while the service can continue running.

**Fix:** Separate startup refusal from post-acceptance persistence failure. Preserve the accepted run ID in recoverable storage, collect the launcher's actual exit status, and retain recovery information until the run can be reconciled.

#### 4. Reconciliation permanently skips older unsealed attempts

`crates/tervin-app/src/orbit.rs:2190–2208`

The new `seen` filter excludes every older record for a Task before checking whether its child needs sealing. The previous loop considered every unfinished child.

**Trigger:** A ledger append fails transiently when run A exits. Its record remains `ended: false`, but the claim is released. Launch run B for the same Task and let it finish. Every subsequent reconciliation encounters B first and skips A. A never receives its ledger row.

**Fix:** Recover the ledger end of every unfinished attempt. Apply the newest-run restriction only to card movement and ongoing observation.

### P2 — Recovery and supervision

#### 5. Project reconciliation is attached to the first Orbit command, not project opening

`crates/tervin-app/src/work.rs:1329–1337`  
`crates/tervin-app/src/lib.rs:1228–1230`

The added hook runs through `orbit_for()`. The actual project-opening path, `commands::open_project` at `commands.rs:11619`, does not invoke it.

**Trigger:** Start in project B, switch to A while using Terminal or Diagnostics, and inspect the ledger without visiting Board, Review or Agents. A's interrupted attempt remains unreconciled.

There is also a first-read race in Review. `gateList()` and `orbitRuns()` run concurrently, so the former can finish before reconciliation creates the Review gate.

**Fix:** Schedule reconciliation from the shared project-opening path using the captured project root. Provide a completion notification or await reconciliation before reading dependent board and verdict data.

#### 6. A recovered detached follower can hold the Task forever

`crates/tervin-app/src/orbit.rs:1846–1848, 1885–1894, 2212–2220`

The new reconciliation path starts a follower with a claim and no supervising waiter. Its only startup checks are the state and `paused` flag. It never checks whether Orbit has a live controller.

**Trigger:** Close Tervin during a detached run, stop Orbit's service, then reopen Tervin. Status reports a nonterminal state with `paused: false` and no live heartbeat. Reconciliation starts `timeline --follow`, which can poll indefinitely. The Task stays claimed and displays Running. Pausing an already-followed detached run creates the same outcome.

**Fix:** Retain `service_running`, read controller liveness from status, and supervise detached followers independently. Stop and reap them when paused or no controller remains, then release the claim and show Paused.

#### 7. The foreground timeout can miss the follower entirely

`crates/tervin-app/src/orbit.rs:1851–1859, 1937–1951, 2006–2013`

The timeout checks the shared child slot exactly once. The follower owns another reference to the claim throughout its lifetime.

**Trigger:** A resumed child pauses quickly while the follower is still parsing a large existing trace. The five-second grace expires before the follower publishes its child handle. The waiter finds `None`, finishes its bounded drain and returns. The follower subsequently starts and polls the paused run indefinitely.

A second race exists when the follower takes the handle out of the slot before its blocking `wait()`.

**Fix:** Use persistent cancellation state checked before and during child registration. Keep termination possible until the child has actually exited, and make the follower's read and wait paths cancellable.

#### 8. Failed Resume removes the person's ability to retry

`crates/tervin-app/src/orbit.rs:1667–1671, 1680–1687`

Resume now persists `state = None` before spawning. On spawn failure, it seals the failed attempt and restores the board column, but never restores the previous Orbit state.

**Trigger:** Resume a BLOCKED run with no open questions while the executable becomes unavailable. Restore the executable. The card is Blocked, but `Record::view()` sees `CREATED` and sets `resume_offered = false`. The Board no longer offers Resume.

The new test at `tests/orbit_run.rs:1627–1652` checks the board column and ledger but misses this control.

**Fix:** Preserve the previous state and paused flag until spawning succeeds, or restore them alongside the failed attempt's end. Assert that Resume remains offered after failure.

#### 9. A terminal timeline entry can suppress the final card update after a crash

`crates/tervin-app/src/orbit.rs:1842–1863, 2197–2199`

The waiter seals the child before performing the final status read. The follower independently persists terminal timeline transitions. Reconciliation assumes that an ended child with a terminal or BLOCKED state requires no further work.

**Trigger:** The follower persists `SUCCEEDED`, the waiter seals the child, and Tervin exits before `read_back()` moves the card. On restart, reconciliation skips the record. The card remains In Progress despite Orbit reporting success.

**Fix:** Persist whether authoritative status was successfully applied to the board. Clear that marker only after the final read and card update succeed. Reconcile outstanding markers even for terminal states.

#### 10. An early-ending Resume follower can lose the next question

`crates/tervin-app/src/orbit.rs:1898–1912, 2209–2215`

The new final read refreshes questions only when the follower observed a new question entry. Reconciliation also reads status without refreshing questions.

**Trigger:** Resume a previously BLOCKED run. The follower exits immediately on the old BLOCKED state, as in the new test. Resume then progresses and blocks on a different material question. The final status read correctly sees BLOCKED, but `asked` is false. The saved question list remains empty, the inbox misses the question, and Resume is incorrectly offered.

**Fix:** Refresh questions whenever the authoritative final or recovered status is BLOCKED, regardless of what the follower captured.

#### 11. Pending recovery discards a failed card rollback

`crates/tervin-app/src/orbit.rs:2176–2181`

Reconciliation removes the pending file even when `undo_card()` cannot restore the original status.

**Trigger:** Launch from Backlog and close Tervin after the spawn but before the record save. Recovery seals the attempt as Unobserved and requests `InProgress → Backlog`. The transition table at `crates/tervin-work/src/status.rs:163–179` forbids that edge. The rollback logs a warning, the pending file disappears, and the card remains In Progress permanently.

**Fix:** Implement a transactional, conditional rollback for an unestablished launch, preserving the existing transition policy. Retain recovery state when rollback fails.

#### 12. The once-only guard records completion before reconciliation succeeds

`crates/tervin-app/src/orbit.rs:2131–2134, 2149–2156, 2200–2211`

`OPENED` is populated before reconciliation begins. Concurrent callers proceed immediately, and failures never remove the entry.

**Trigger:** Open a project containing an unfinished detached run while Orbit is temporarily unavailable. The status read fails. Restore Orbit and reopen the project in the same process. Every subsequent call skips reconciliation, so observation never resumes. A concurrent command can also acquire a claim before recovery reaches its Task, causing that Task to be skipped for the session.

**Fix:** Track reconciliation as in-progress, completed or retryable. Coordinate concurrent callers and retain failed or skipped work for a later attempt.

**Verdict: REQUEST CHANGES — the merge consent and ledger integrity defects are blocking, and detached supervision and crash recovery remain incomplete.**
---

# Resolutions (feat-orbit-018, after round 2)

| # | Finding | Resolution | Test |
|---|---|---|---|
| 1 | Merge misses a FAIL through a path alias | Fixed for Merge and Approve alike: a record's root matches the Task's when they are equal or canonicalise to the same path (`same_root`), in `approval`, `candidate` and `note_override`. | `a_merge_after_a_later_orbit_fail_is_refused_until_a_reason_is_given` (record written through a link) |
| 2 | A reason given for one verify overrides another | **Standing, for the owner.** Approve has the same shape: the reason is sent without naming the verify it answers. Binding it needs a verify identity Orbit's reply does not give today (its `tree_hash` could serve); that is a protocol choice. | — |
| 3 | An accepted detached run sealed Failed | Fixed: once Orbit gave a run id, a record that cannot be kept seals the attempt `Unobserved` with the run's timeline id, not `Failed`. | `a_run_orbit_accepted_whose_record_cannot_be_kept_is_unobserved_not_failed` |
| 4 | Reconcile skips older unsealed attempts | Fixed: every child with no end is sealed; only the newest run of a Task is read and followed. | `an_older_run_with_no_end_is_sealed_even_when_a_newer_run_of_the_task_exists` |
| 5 | Reconcile tied to the first Orbit command | Fixed: `open_project` (every way a project is opened) reconciles that project off-thread, once per process; start-up does the same. The first-read race with Review's gate list is left (P3: the next read shows it). | none (wiring; `opening_a_project_reconciles_its_runs_once` covers `orbit::opened`) |
| 6 | A recovered detached follower can hold forever | Fixed in part: a detached run is followed again only while `orbit service status` exits 0; otherwise the run says plainly that Tervin is not following it. **Standing:** a service that stops after the follow began; Orbit's status gives no controller heartbeat to read. | none |
| 7 | The grace can miss a follow not yet started | Fixed: the waiter marks the follow stopped; a follow stopped before it starts its `timeline` child kills that child at once. | none (a timing window) |
| 8 | Failed Resume loses Resume | Fixed: a resume whose child cannot start puts the run's state and paused flag back. | `a_resume_whose_child_cannot_start_is_sealed_failed_and_the_card_goes_back` |
| 9 | Crash between seal and the final status read | **Left (P3).** The window is between two local writes; a later `refresh` reads status again. | — |
| 10 | A resume that blocks again loses the question | Fixed: open questions are read whenever the final or reconciled status is BLOCKED. | `a_resume_that_blocks_again_brings_the_new_question_the_follow_did_not_see` |
| 11 | Pending recovery discards a failed card rollback | **Not changed.** The same `undo_card` and its transition table serve the live launch path; a column the table forbids going back to is logged, as before. | — |
| 12 | Once-only guard records success first | Fixed: a reconcile that could not seal or read a run leaves the project for the next open to try again. | none |
