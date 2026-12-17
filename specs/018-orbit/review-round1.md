# Spec 018 — Orbit design and correctness review

**Verdict summary: changes required.** I found gaps in consent binding, ledger recovery, process supervision and the Approve gate.

I reviewed `git diff origin/v3-p4-models..HEAD` and read the implementation, tests and specifications. The branch is three commits ahead and 23 behind that reference, so I also checked the merge-base diff to distinguish Orbit changes from unrelated upstream changes. I checked the CLI contract against the sibling Orbit checkout at `76b34cf`, the revision named by T001.

This was a static, read-only review. I did not edit files, build, run tests, or invoke Orbit, Cargo or pnpm.

All findings below are **introduced by this change** unless explicitly marked otherwise. Line numbers refer to the reviewed HEAD, `bf80166b`.

## P1 — Security or data loss

### 1. Consent can cover a different configuration from the one Orbit executes

`crates/tervin-app/src/orbit.rs:795–809, 865–870, 1309–1315`  
`crates/tervin-app/src/commands.rs:11478–11494, 11585–11587`

Open `/repo/packages/widget` as the Tervin project. Give that directory its own `.orbit/config.yaml`, while `/repo/.orbit/config.yaml` contains different checks and provider settings.

Tervin previews and re-hashes the nested file. Orbit resolves `--repo` to the Git top level and loads the repository-level file (`../orbit/src/cli/context.ts:124–136`, `src/policy/config.ts:478–482`). Both digest checks pass while Orbit uses commands and provider settings the person never saw.

There is also a remaining race between the final hash and Orbit reopening the file. The held descriptor is gone by then.

**Fix:** Bind consent to the canonical repository Orbit will use and supply the reviewed configuration through a stable snapshot or equivalent CLI-supported binding. Refuse ambiguous project roots.

### 2. Launch can send a goal the person never reviewed

`crates/tervin-app/src/orbit.rs:748–755, 1281–1297, 1313–1314`  
`ui/src/lib/api.ts:6179–6185`

Preview Task A, edit its body or criteria in another window, then submit the original sheet. The config digest and command line still match. Launch recomputes the goal and sends the edited text.

The same sheet can also be submitted for another Task in the same project because `Shown` contains neither the Task identity nor the goal.

This contradicts `SECURITY.md:165`, which says the new run receives the goal the person saw.

**Fix:** Bind a preview to the Task, canonical project, exact goal bytes, configuration, executable and argv. Refuse a stale submission.

### 3. The sheet understates what Orbit can execute and where repository data can go

`crates/tervin-app/src/orbit.rs:658–663, 762–793, 872–901`  
`SECURITY.md:165`  
`crates/tervin-app/tests/nothing_leaves_this_machine.rs:368–375`

Two concrete examples from the Orbit revision used for the fixtures:

- Configure an eligible Muse reviewer and select it through `review.providers`. The sheet describes Claude and Codex only. Orbit supports Muse review.
- Configure a check with a separate `tests_command`. Orbit can run it for criterion verification, but the sheet deserializes and displays only `command`.

Orbit also supports partner implementers, distinct provider IDs and configured provider executables. `doctor` performs provider capability discovery even without `--probe` (`../orbit/src/cli/commands/doctor.ts:505–531, 1075, 1119`). The current design treats this as safe before reviewing the configuration.

**Fix:** Establish the supported configuration surface explicitly. Disclose all applicable providers and executable commands, or refuse configurations the sheet cannot describe accurately. Include capability discovery in the consent analysis.

### 4. A started child can disappear from the ledger completely

`crates/tervin-app/src/orbit.rs:1298–1330, 1357–1362, 1437–1465, 1488–1498`

Launch against a dirty repository where Orbit refuses admission and exits before printing `started`. Alternatively, close Tervin after the child starts but before its first line arrives.

The attempt exists only in memory until `supervise` saves it. The startup-error path kills or waits for the child and returns without appending a row. A crash in that interval leaves nothing for reconciliation. Resume has the same spawn-before-save interval.

The card has already moved to In Progress, even when the final digest check, version lookup or spawn fails.

**Fix:** Persist a recoverable attempt before starting the child. Record startup failures and reconcile the card when no run was established.

### 5. Reading a report can overwrite a concurrent Task edit

`crates/tervin-app/src/orbit.rs:1838–1847`  
`crates/tervin-work/src/store.rs:2280–2305`

Let a report return a new branch. After `task_row` reads the Task, have another window save a changed title or body before `update_task` executes.

`update_task` writes the entire stale row, including title, body, worktree, thread, port and archive state. The concurrent edit is lost.

The broad update method is **pre-existing**. Its new use here introduces the race. `work.rs:3991–3995` already explains why other editing paths use transactional field-specific updates.

**Fix:** Write only the branch and timestamp in a board transaction, with a check that this is still the applicable run.

## P2 — Wrong behaviour a person can hit

### 6. Crash recovery looks up the wrong ledger ID

`crates/tervin-app/src/orbit.rs:1211–1237, 1348–1352, 1729–1732`  
`crates/block-engine/src/store.rs:2351–2355, 2390–2392, 2504–2512`

Close Tervin after `append_run` commits but before `record.child.ended` is saved.

The store appends a marked ID. Orbit retains the original unmarked ID. On restart, `get_run(&child.row)` misses the existing row and retries the append. The primary key prevents a duplicate, but the retry fails and the record remains unfinished. Resume subsequently refuses it.

The store's ID marking is **pre-existing**. The incorrect recovery lookup is new.

**Fix:** Give the store an idempotent append or lookup operation using the actual sealed identity. Test interruption immediately after commit.

### 7. Reconciliation misses other projects and detached runs

`crates/tervin-app/src/lib.rs:1223–1229`  
`crates/tervin-app/src/orbit.rs:1091–1097, 1707–1711, 1721–1742`

Two sequences demonstrate this:

- Start a foreground run in project A, switch to B, close Tervin, and reopen B. Startup considers B only. Opening A later does not invoke reconciliation. A's missing ledger end remains missing.
- Start detached, let the launcher exit successfully, then close Tervin while the actual run continues. The child is already marked ended, so startup skips it even if Orbit subsequently succeeds. Manual Refresh calls `status(..., false)` and does not move the card.

**Fix:** Separate child accounting from ongoing run observation. Recover all outstanding attempts and refresh unfinished runs when their projects reopen.

### 8. Resume can duplicate the timeline and double-count cost

`crates/tervin-app/src/orbit.rs:1536–1548, 1571–1587`  
`crates/tervin-app/tests/orbit_run.rs:227–234`

Run until BLOCKED with $0.42 recorded, then resume and spend another $0.08.

Real `orbit timeline --follow` emits the existing backlog on each invocation (`../orbit/src/cli/commands/timeline.ts:65–67, 77–92`). Tervin appends those entries again and adds their costs again. The resulting total can be $0.92 instead of $0.50.

The fake's second timeline contains only new entries, concealing this behaviour.

**Fix:** Deduplicate on Orbit's stable entry key across follows. Test a resumed stream containing the complete backlog.

### 9. A paused or stalled run can hold the Task indefinitely

`crates/tervin-app/src/orbit.rs:1033–1041, 1503–1529, 1557–1566, 1678–1681`

Pause a foreground run from another terminal. Orbit exits 20, but its run remains in a nonterminal state with `paused: true`. The timeline follower continues polling until a terminal state. Tervin ignores the paused flag and retains the shared `Claim` until the follower finishes.

The Task can therefore remain live, display Running and refuse Resume indefinitely. A detached reply with `service_running: false` creates a similar problem because that field is discarded at `orbit.rs:1443–1445`.

**Fix:** Supervise the follower independently, recognise paused and unavailable-service states, and explicitly stop and reap the follower when appropriate.

### 10. The follower can finish before Resume actually resumes the run

`crates/tervin-app/src/orbit.rs:1361–1362, 1505–1528`

Resume a BLOCKED run while Orbit is slow to clear the block. The follower starts immediately, sees the old terminal BLOCKED state and exits. Its one status read can also see BLOCKED.

The resume child can later succeed, but its waiter only seals the row. Nothing performs a final status read after that success. The card remains blocked.

**Fix:** Coordinate child completion and follower completion, with an authoritative final status read after the foreground child exits.

### 11. The verification gate can silently disappear or use an older verdict

`crates/tervin-app/src/orbit.rs:1056–1078, 1878–1915, 1922–1935`

Three concrete sequences:

- Verify returns FAIL. Verify again during a CLI conflict and receive exit 5. The second call stores `NoVerdict`, replacing FAIL. Approve then succeeds without a reason.
- Run A verifies PASS, run B verifies FAIL, and B's JSON record becomes truncated. `records()` skips B and Approve reads A's PASS.
- Reverse the two verdicts and damage B. The historical FAIL now incorrectly blocks Approve.

A new unverified run also hides a previous failed verification because `approval()` selects the newest run before looking for a verdict. It filters by Task ID alone, unlike `Host::newest`, which also checks the project.

**Fix:** Define and persist the last authoritative verification separately from unsuccessful verification attempts. Detect damage to the applicable record and surface an explicit recovery state. Preserve isolation between unrelated Tasks.

### 12. Verify and Approve can race

`crates/tervin-app/src/orbit.rs:1912–1918`  
`crates/tervin-app/src/work.rs:2447–2478, 2502–2506, 2542–2552`

Start Verify, then Approve while Verify is still running. Let Approve read the previous PASS, then let Verify persist FAIL before the board records the approval.

Approve holds the verdict mutex. Verify does not participate in that mutex. The board's expected-Task comparison cannot detect a change in a separate JSON file.

There is a related gap at `work.rs:1524–1527`: approve an open PR, run Verify and obtain FAIL, then merge the previously approved head. The PR merge path checks the existing approval without consulting the later Orbit result.

**Fix:** Serialize verification publication with approval and merge, and bind an override to the verification it supersedes.

### 13. Approve can mark an Orbit Task Done without merging its candidate

`crates/tervin-app/src/orbit.rs:1810–1822, 1838–1847`  
`crates/tervin-app/src/work.rs:2790–2795`

Complete a fresh supervised Task whose report has `revision.branch: null`, then Approve it. With no Tervin worktree, branch or thread, `squash_for_verdict` returns `Ok(None)`. The board records Done while the candidate remains solely under Orbit's ref.

A non-null report branch on a fresh Task instead leaves incomplete checkout metadata and fails approval.

The existing checkout requirements are **pre-existing**. The integration gap is new. T031 records the decision to cut `task/<key>` at the candidate on the person's press, but that behaviour is absent from this implementation.

**Fix:** Implement the T031 decision or explicitly refuse this approval until the candidate can be merged.

### 14. Report summaries can attribute an obsolete review to the current candidate

`crates/tervin-app/src/orbit.rs:1799–1807`

Have Orbit review candidate A, invalidate that review, then review candidate B successfully.

Tervin takes `reviews.first()`. Orbit supplies reviews oldest first and includes invalidated records (`../orbit/src/controller/report.ts:278, 337–338, 373–375`). The verdict sub can show candidate A's reviewer and verdict against candidate B.

**Fix:** Use the standing reviewer and the matching candidate tree. Respect Orbit's explicit no-standing-review indication.

### 15. Range validation establishes hexadecimal syntax, not commit identity

`crates/git-service/src/lib.rs:133–150, 887–905, 925–931`

Supply two full existing tree object IDs as `Range.base` and `Range.candidate`. Both pass `is_object_id`, and Git can produce a tree diff although the API promises two commits. A nonexistent 40-character hexadecimal value also reaches Git.

The validator additionally accepts 40-character abbreviations in SHA-256 repositories.

**Fix:** Require the repository's full object-ID width and verify both stored objects are commits before diffing.

### 16. Status lookup stops working once the run leaves Orbit's default page

`crates/tervin-app/src/orbit.rs:1683–1692`

Start a long-running Task, then start ten newer Orbit runs in the same repository. Refresh the original Task.

Tervin asks for unqualified `orbit status --json`. The CLI returns ten runs by default (`../orbit/src/cli/commands/status.ts:249`). The original run is missing, so status refresh and reconciliation report an error despite the run existing.

**Fix:** Request status for the specific validated run ID.

## P3 — Minor findings and residual risks

| Finding | Location | Assessment |
|---|---|---|
| Project paths are passed as display strings without an absolute-path requirement. Relative roots can resolve differently after `current_dir(root)`, and joined command lines lose argument boundaries for spaces and newlines. | `orbit.rs:521–529, 589–598, 915` | Introduced. Canonicalize the root and render argv unambiguously. |
| An observed signal termination becomes `Unobserved` because `ExitStatus::code()` returns `None`. The ledger defines signal interruption separately. | `orbit.rs:415–422, 1507` | Introduced. Preserve signal information. |
| The timeline writer uses path-based `OpenOptions` with `O_NOFOLLOW` on the final component, while the reader uses a held directory. | `orbit.rs:1538–1545` | Introduced. Use equivalent directory confinement for capture. |
| Trace truncation at 8 MiB can turn the final partial JSON line into a raw entry. There is no structured truncation indicator. | `work.rs:924–945` | Introduced. Expose truncation and stop at a complete line. |
| Record reads have no byte limit, and every approval scans and deserializes the entire Orbit directory. | `orbit.rs:1013, 1056–1078, 1923` | Introduced. Bound records and index by Task. |
| `LIVE`, `THREADS` and `WRITER` coordinate one process only. No durable ownership mechanism distinguishes a live child in another process from an interrupted one. | `orbit.rs:1146–1151, 1726–1729` | Introduced. Establish process ownership if multiple app processes are supported. |
| Infallible thread creation can panic under resource exhaustion. The release profile aborts on panic. | `orbit.rs:1373, 1408, 1505, 1513, 1736`, `Cargo.toml:65` | Introduced. Use fallible thread creation and preserve child cleanup on failure. |

## Checks that passed

| Area | Result |
|---|---|
| IPC registration | All nine commands are registered at `lib.rs:1441–1449` and have TypeScript invoke wrappers. |
| Person-initiated actions | No timer, automation or startup path starts Run, Resume, Verify or Initialise. All four consult `permit`. Actual UI presses and consent sheets remain unverified because the UI tasks are deferred. |
| Arguments | Modes are restricted to `supervised` and `autonomous`. Persisted run IDs reject leading dashes and path separators. The goal uses stdin. No explicit `--probe` or `--force` is added. |
| Ledger actor and gate | `External { tool: "orbit" }`, Task attribution and the gate returned by Rules are carried into `append_run`. The numeric exit table matches the requested mapping. |
| Trace reading | Only external Orbit rows qualify. The final intent line names the file, `CheckedDir` confines the read, regular-file status is checked, and reads are bounded. The filename is sealed and the NDJSON contents remain outside the seal. |
| MoveActor | `external` and `orbit` round-trip through the existing columns. The older `from_columns` fallback preserves both as `Unknown`. |
| Git writers | `git_apply_hunks`, `review_deletions` and `old_side` explicitly refuse Range. Revision strings cannot become Git options through the hexadecimal validator. |
| Branch syntax | `safe_branch` rejects leading options, empty components, control characters, forbidden ref syntax, `.lock` components and `HEAD`. |
| Override handling | Both verdict commands converge on `decide_verdict`. A nonblank override is required for a readable applicable FAIL or INCOMPLETE, and the reason is added to the verdict note. Ordinary notes do not count as overrides. |

I found no ordinary double-append path that successfully inserts two sealed rows for the same attempt, and no routine zombie leak on the normal child-wait paths. The recovery-ID mismatch and unbounded follower lifetime are the significant lifecycle defects. The fake-script tests cover the expected sequential path but miss these interruption and concurrency cases.

**Verdict: REQUEST CHANGES — resolve the P1 consent and recording defects and the P2 recovery, supervision and approval failures before merging.**
---

# Resolutions (feat-orbit-018, after the review)

Each finding was read against the code. All were introduced by this change except where the review says pre-existing. Fixed ones carry a test that failed first.

| # | Finding | Done | Test |
|---|---|---|---|
| 1 | Consent covers a nested project's file | Fixed in part: preview and launch refuse a project root that is not the Git top level (`orbit_not_top_level`). **Standing:** the window between Tervin's last hash and Orbit reopening the file; closing it needs Orbit to take a config snapshot or digest. | `a_project_below_the_repository_top_is_refused_before_anything_spawns` |
| 2 | Launch can send a goal never reviewed | Fixed: `Shown` carries the goal; launch refuses on any change (`orbit_goal_changed`), which also refuses another Task's sheet. | `a_goal_changed_after_the_sheet_refuses_the_spawn` |
| 3 | Sheet understates what Orbit runs; doctor runs providers before consent | Fixed: the sheet carries the whole `.orbit/config.yaml` and each check's `tests_command`; doctor runs only on a press, and where the file exists only with the digest of the file shown on the sheet; the Board no longer runs doctor when a menu opens. **Standing:** Muse, partner implementers and provider executables are disclosed by the file text only, not as sentences. | `the_sheet_carries_the_whole_config_and_each_checks_tests_command`, `doctor_with_a_config_runs_only_with_the_digest_of_the_config_shown`, `run_with_orbit_is_in_the_card_menu_and_opening_the_menu_asks_orbit_nothing`, `doctor_runs_on_a_press_on_the_sheet_with_the_digest_shown_and_its_first_fix_holds_launch` |
| 4 | A started child can vanish from the ledger | Fixed: launch writes the attempt (`<row>.pending`, with the card's column before) before the spawn and removes it once the run's record is saved; a spawn or start failure seals it `Failed`. Reconcile seals a leftover attempt with no record `Unobserved` and moves the card back. Resume saves the new child on the run's record before the spawn, and seals it `Failed` when the spawn fails. There is still no ledger start row by design: the attempt file is the start. | `a_start_orbit_refuses_is_sealed_and_the_card_goes_back`, `the_attempt_is_on_file_before_orbit_starts_and_a_crash_after_the_spawn_is_found`, `an_attempt_whose_window_closed_before_any_run_is_sealed_unobserved_and_the_card_goes_back`, `a_resume_whose_child_cannot_start_is_sealed_failed_and_the_card_goes_back` |
| 5 | Report's branch write overwrites a concurrent edit | Fixed: `Store::set_task_branch` writes only the branch. | `set_task_branch_writes_the_branch_and_keeps_an_edit_made_since_the_read` (tervin-work) |
| 6 | Recovery looks up the unmarked id | Fixed: the ledger is searched by the id's prefix within the Task's rows. | `a_row_sealed_before_the_record_saw_it_is_found_and_not_appended_again` |
| 7 | Reconcile misses other projects and detached runs | Fixed: every Orbit command reconciles its project the first time this process opens it (`orbit::opened`), as start-up does. Reconcile reads the status of each Task's newest run whose child ended in a state that is not final or BLOCKED, and follows a detached run that is still going. | `opening_a_project_reconciles_its_runs_once`, `a_detached_run_is_read_again_after_its_launcher_exits_and_tervin_restarts` |
| 8 | Resume duplicates the timeline and cost | Fixed: entries already captured are skipped by Orbit's key. | `a_resumed_follow_that_replays_the_backlog_counts_each_entry_once` |
| 9 | Paused or stalled run holds the Task | Fixed: when a foreground child ends, its follow gets 5 s, then Tervin stops the `timeline --follow` child it started, by its own handle, and the claim goes. Status's `paused` is kept; a paused run, or one nothing of Tervin's runs or follows, shows Paused with Orbit's state, not Running. | `a_paused_run_says_paused_and_does_not_hold_the_task` |
| 10 | Follower finishes before resume clears BLOCKED | Fixed: for a foreground child, status (and open questions) are read after the child exits and the follow ended; only a detached run's follow reads them itself. | `status_is_read_after_the_resume_child_exits_so_the_card_leaves_blocked` |
| 11 | Verify gate can vanish or read an older verdict | Fixed in part: a verify with no verdict keeps an earlier FAIL or INCOMPLETE; Approve reads only this project's runs. **Standing:** a damaged record for the applicable run is skipped (logged), and the newest run's verdict replaces an older run's by design. | `a_verify_without_a_verdict_keeps_the_last_fail_and_another_projects_run_is_not_read` |
| 12 | Verify and Approve race | Fixed: `orbit_verify` holds the verdict lock Approve holds, and Merge asks what Approve asks under the same lock: a FAIL or INCOMPLETE on the Task's newest run refuses (`orbit_verify_refuses`) until a reason is given, which is kept on that run's record. Review sends the reason typed in the Orbit panel; Merge waits for one. | `a_merge_after_a_later_orbit_fail_is_refused_until_a_reason_is_given` |
| 13 | Approve marks Done without merging the candidate | Fixed by refusal: Approve on a Task Orbit ran with no Tervin checkout is refused (`orbit_candidate_unmerged`) until T031's branch cut is built. | `approve_on_an_orbit_task_with_no_tervin_checkout_is_refused_until_the_branch_cut_is_built`, `task_verdicts_three_endings_are_unchanged` |
| 14 | Report names an obsolete review | Fixed: the latest review of the reported tree, else "no review of this tree stands". | `the_report_names_the_review_of_the_reported_tree_and_not_the_first` |
| 15 | Range accepts trees and absent ids | Fixed: both ends must be commits in the repository. | `a_range_diff_between_two_commits_lists_the_files_and_hunks_git_does` (extended) |
| 16 | Status misses runs beyond the default page | Fixed: `orbit status <run> --json`. Fixtures `status-blocked.json` and `status-succeeded.json` rewritten to that shape. | `status_is_asked_for_the_one_run` |
| P3 | Seven minor findings | **Standing**, as listed above. | — |
