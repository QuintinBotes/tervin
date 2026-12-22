# Review of spec 020, issue #115

**Overall verdict — NO-GO.** Round 4 fixes several earlier findings, particularly the moving checkout HEAD, nested convention discovery, and the direct-child registration race. There are still consent, process-lifetime and Ledger defects that prevent shipping this version.

I reviewed all three commits through `e8ab8e4b` against `eb1d9726`, including the tests and the installed review-voice 1.30.0 source. This was a **read-only static review**. I ran no builds, tests, reviewer processes or live Claude calls.

References below use `review_voice.rs` and `review_voice_run.rs` under `crates/tervin-app/src/`. `RV/` denotes the supplied review-voice 1.30.0 `src` directory.

## P1 — Wrong or unsafe in ordinary use

### 1. A Thread worktree bypasses the open project's boundary

**`review_voice_run.rs:648–659,284–290` · `commands.rs:2361–2395`**

Open `/repo/frontend` as the project. Give a Thread a worktree of `/repo`, select that worktree in Review and prepare a review. Include a commit that changes both `frontend/` and `backend/`.

Ordinary Review deliberately narrows the worktree to `frontend/`. Review Voice passes the whole worktree through `confined_to_project`, then verifies that its root is a Git top level. That check succeeds. The snapshot contains the whole repository, including `backend/`, and the agents can read it.

The Round 4 top-level check closes the direct project case but leaves this route open.

**Fix:** Apply the existing `review_dir` confinement before the top-level check, using `thread_worktrees()` with their repository identities. Refuse the review when the resulting scope is narrower than the repository.

### 2. The sheet understates what Claude can read

**`useReviewVoice.ts:142–147` · `RV/review/driver.ts:370,454–468,512,527–545,1013–1015` · `RV/agents/claude-cli.ts:124–145`**

Consider a repository with an owner configuration naming several private repositories, a synced corpus containing teammates' reviews, and a branch with a `Co-authored-by` trailer.

The agent receives access to the entire run directory through `--add-dir`. That directory can contain:

- The merge-base configuration and resolved policy, including reviewer identity, allowlist and configured commands.
- Authorship evidence derived from up to 500 commits.
- The manifest, structural evidence and symbol reports.
- Precedents containing other reviewers' identities, repository names and comment excerpts.

`RV/retrieval/retrieve.ts:436–448,499–522` confirms that the retrieved evidence can include team reviews and learned outcomes. The sheet describes excerpts of **your own** past reviews.

The manifest and symbol report are explicitly requested by the agent prompt at `RV/review/prompts.ts:80–92`. The other files are available to its tools. I would distinguish those two facts, since the source does not establish that every accessible file was actually read.

There is also a direct route for undisclosed text. A failed Claude invocation can have its stderr incorporated into the next prompt at `RV/agents/claude-cli.ts:170–176` and `RV/review/driver.ts:375–378`.

**Fix:** Give agents a deliberately constructed input directory containing only disclosed evidence. Name the additional evidence classes and the actual scope of stored precedent on the sheet.

### 3. The sheet asserts an account and billing arrangement it never observed

**`review_voice_run.rs:75–103,415–425,503–526` · `useReviewVoice.ts:142–143`**

Prepare a sheet using a work Claude account, switch Claude Code to a personal account in the same configuration directory, then press Run. Alternatively, prepare with Claude installed but signed out.

Both produce the sentence “signed in as you” and promise use of the person's allowance or credit. Tervin found an executable and copied environment variables. It never established an authenticated identity or billing source.

Clearing `ANTHROPIC_API_KEY` is worthwhile. It does not bind the subsequent CLI invocation to an account.

**Fix:** State which executable and configuration directory will be used and that the account is unverified. If account identity is part of consent, establish and recheck it before sending.

### 4. Approve can activate a materially broader rule than the person read

**Pre-existing in review-voice, exposed by this change.**

**`reviewvoice.tsx:131–154` · `RV/policy/compile.ts:269–304` · `RV/policy/versions.ts:57–79` · `RV/scoring/score.ts:354–370`**

Dismiss three minor findings of the same eligible category and lane under `src/billing/`. Propose rules.

The displayed proposal can say that it suppresses findings at minor severity unless they name a concrete failure mode. The executable suppression contains a rule ID and glob. The matching function checks neither severity nor whether the candidate names a concrete failure mode.

A subsequent important finding with the same rule ID and path can therefore be suppressed despite the apparent restriction supplied for approval.

Tervin faithfully repeats upstream prose, but it presents that prose as the object of an approval decision.

**Fix:** Correct the upstream rule representation or show the actual effective matching conditions before enabling Approve.

## P2 — Concrete inputs and races

### 5. Preview and review independently reconstruct their inputs

**`review_voice_run.rs:336–383,550–552` · `RV/review/config.ts:44–49,85–101` · `RV/conventions/discover.ts:705–710`**

Two reproducible cases follow.

- A valid 17 MiB configuration containing padding comments and `review.first_party_paths` is within Tervin's 32 MiB stdout limit. The review driver's configuration read has a 16 MiB limit and falls back to defaults. A changed `vendor/foo.ts` can consequently have different inclusion decisions.
- A convention blob temporarily fails to read during preview. Discovery records it in `skipped`, which Tervin discards. If the read succeeds during review, the agent receives a document absent from the sheet.

The comparison happens **after** the review and covers only the diff. Even a detected mismatch cannot revoke an already transmitted input.

**Fix:** Bind the run to the prepared evidence, including configuration and conventions, with a pre-agent verification step. Treat incomplete discovery separately from absence.

### 6. Program and store identities can change after consent

**`review_voice.rs:195–215,243–251,392–399` · `review_voice_run.rs:278,503–526`**

Prepare the sheet, then replace the Claude executable symlink, replace Node, or move `review-voice.db` aside before Run.

The saved `Programs` contains paths, not executable identities. Run rechecks only the bundle. It neither rechecks the database's presence nor compares its identity with the file present during preparation. Upstream `RV/store/db.ts:319–327` creates a missing database.

The bundle's own identity check also fails open when its initial metadata lookup returns `None`. The review path does not perform the post-run bundle check that the store verbs perform.

**Fix:** Retain and revalidate the identities of the selected programs and database. Require an initial fingerprint. An upstream existing-only database open is needed to close the final check/open race.

### 7. A stopped review can still start, and quit admits another review

**`review_voice_run.rs:620–633,677–706` · `review_voice.rs:490–499,543–549`**

Start a review while its board lookup is slow, then press Stop. `RUNNING` already contains the stop flag. When the lookup completes, `run()` spawns the child before examining that flag.

Similarly, `stop_all()` sets existing stop flags, waits up to eight seconds, and only then closes child admission. A second prepared review admitted during that wait has a fresh, unset flag and can start sending.

**Fix:** Close review admission at the beginning of shutdown. Check cancellation as part of the synchronized spawn decision.

### 8. The lifetime guarantee does not cover the actual process tree

**`review_voice_run.rs:59–62,517–526` · `review_voice.rs:132–149,462–476` · `RV/git-exec.ts:133–146` · `RV/agents/claude-cli.ts:78–95,199–205`**

Concrete failures include:

- Kill Tervin while a preview or store verb is hanging. Those calls have no parent-death watcher.
- Force-kill review-voice while a detached Git call is blocked. Git has its own process group and its timeout belonged to the dead Node process.
- Kill the driver after spawning an agent watchdog but before that watchdog captures `process.ppid`. It can capture its adoptive parent and lose the parent-death detection.

The shell watcher also tests existence of a numerical parent PID, which is susceptible to reuse.

There is a separate shutdown problem. `Running::start` holds the global registry lock across `Command::spawn()`. A stalled executable lookup or `exec` on a dead mount can therefore hold `stop_all()` itself indefinitely.

**Fix:** Make the supervision mechanism cover all admitted children and detached descendants, and make shutdown independent of a potentially blocked spawn.

### 9. Upstream can signal a reused process-group ID

**Pre-existing in review-voice.**

**`RV/agents/claude-cli.ts:206–229,243–250,275–282` · `RV/evidence/run.ts:436–445,470–492`**

Let a child exit while a descendant outside its process group retains a pipe. Node can reap the leader before emitting `close`. The timer and tracking set remain active until `close`. If the old group ID is reused during that interval, timeout or Stop can signal the replacement group.

Tervin's direct-child `waitid(WNOWAIT)` discipline is sound for this particular race. It cannot provide that protection to these upstream process groups.

### 10. Ledger recovery can claim an unstarted or still-running review

**`review_voice_run.rs:509–529,543–548,589–606` · `lib.rs:1271–1273`**

Three distinct sequences matter:

- Tervin dies after committing the marker but before spawning. Startup records an `Unobserved` review that never started, contradicting `ledger.rs:69`.
- Start a second Tervin process sharing the workspace database while the first is reviewing. Startup reconciliation has no owner or liveness check. It can seal the first process's live review as `Unobserved` and remove its marker.
- Tervin dies after `append_run` commits and before marker deletion. Reconciliation attempts the same row again. The stable marked ID and primary key prevent a duplicate, but the marker remains indefinitely because the duplicate is treated as an ordinary error.

A failed append also leaves the original pre-run marker, losing an observed exit and outcome on subsequent recovery.

**Fix:** Give markers an owner and phase, persist observed completion, and reconcile idempotently. Commit the final row and marker removal together where possible.

### 11. Stop targets a checkout, not the review the person stopped

**`review_voice_run.rs:721–738` · `useReviewVoice.ts:96–102`**

Press Stop for review A, delay the IPC handler, allow A to finish, and start review B in the same checkout. The delayed handler looks up the current flag by path and stops B.

A project switch makes this worse for the main checkout because the UI passes `null`, which the host resolves against the current project. A removed worktree can also become impossible to stop because the command requires fresh filesystem confinement.

**Fix:** Stop by the immutable review ID and compare it with the registered run. Report a missed stop explicitly instead of silently restoring the button.

### 12. A late sheet can replace a newer sheet, and cancellation is only visual

**`review_voice_run.rs:612–616,648–667,677–695` · `useReviewVoice.ts:76–82,154–155`**

Start preparing A, then prepare B in another checkout. B finishes first and displays its sheet. A finishes later and replaces the sole host-side sheet. Pressing Run on B now refuses the sheet the person just read.

Cancel clears only React state. Its host-side ID remains usable and its snapshot remains on disk until replaced or dropped. A prepared sheet also survives a project switch without a fresh project check at Run.

The ID comparison prevents substituting A for B, which is good. The remaining problem is stale authorization and inconsistent ownership.

**Fix:** Track request generations and project ownership. Explicitly invalidate canceled sheets and clean up their snapshots.

### 13. Late feedback and explanation answers attach to another run

**`useReviewVoice.ts:85–93,108–131,169–176` · `ReviewVoice.tsx:127–140`**

Request Why or Keep on run A. Start a new review before that request answers. Run B also has `rv_01`.

The old completion updates `said.rv_01` or `why` without comparing run IDs. B can display A's feedback receipt or explanation. `run()` also leaves `asking` intact.

Separately, switching directly between completed checkouts with the same finding IDs can preserve the `Say` component's unsent rewrite text through React reconciliation.

**Fix:** Key pending operations and finding components by run ID plus finding ID. Discard completions whose run is no longer displayed.

### 14. `-h` is accepted as feedback text and turns the operation into help

**`review_voice.rs:912–930` · `useReviewVoice.ts:118–119` · `RV/cli.ts:128–137`**

Submit a rewrite whose replacement is exactly `-h`, or dismiss with `-h` as the reason.

The host rejects `--` prefixes but accepts this single-dash argument. review-voice scans every argument for `-h`, prints help and returns zero before reaching its feedback handler. Tervin appends “In review-voice's store.”

Nothing was recorded.

**Fix:** Reject this reserved spelling and require a matching feedback receipt before claiming persistence.

### 15. Two policy scopes can still appear identical

**`reviewvoice.tsx:85–89,134–151` · `RV/cli/policy.ts:33–35`**

Generate pending version 1 for `path:src/a b/**` and `path:src/a  b/**`, with one and two ordinary spaces respectively.

The JavaScript strings differ, so `alike()` returns false. HTML collapses the spaces in the scope and rule spans. Both Approve buttons are offered against visually identical descriptions.

The previously identified approve race also remains. A terminal can approve and supersede a version between `policy show` and `policy approve` at `review_voice.rs:785–788`. Upstream `RV/policy/versions.ts:198–240` does not enforce pending status in the transaction.

**Fix:** Render lossless scope labels with stable IDs. Require an atomic upstream approve-if-pending operation.

### 16. The press deadline abandons its worker without canceling its authority

**`review_voice.rs:155–169,780–788,997–1005`**

Block a data-directory lookup for more than 120 seconds during Propose rules. Tervin reports that it stopped waiting. Retry successfully, then restore the blocked mount.

The first worker can resume and start another calibration after its caller timed out. The serialization lock prevents simultaneous calibration but permits both sequential writes. The initial `configured()` database read is also outside the stated press deadline.

**Fix:** Carry a deadline or cancellation token through lookup and store admission. An expired operation should never initiate a new mutation.

### 17. The webview can select executable code through an ordinary setting

**`commands.rs:11191–11206,11275–11290` · `review_voice.rs:243–251,298–315`**

The webview can save an absolute path ending in `review-voice.mjs` and request Status. Node executes that file to obtain its version before anything establishes that it belongs to a trusted installation.

The host checks the filename before canonicalization, so even the canonical target need not have that name.

The generic settings writer predates this change. Giving that setting executable meaning is new. Round 1 explicitly accepted trusting the webview here, but the host cannot claim independent program authorization under that design. The same trust applies to the webview obtaining a sheet ID and invoking Run without displaying it.

**Fix:** Treat program selection as a dedicated trust decision if the host must enforce it. Otherwise document this boundary explicitly.

### 18. Why can report that no review exists when only the requested run is missing

**Pre-existing in review-voice.**

**`RV/cli/explain.ts:26–34` · `RV/store/runs.ts:1390–1401` · `useReviewVoice.ts:126–130`**

Request an otherwise valid run UUID that has been purged from a database containing other reviews. `runDetail` returns null for that UUID. The CLI prints “No review has been recorded yet.” and exits zero.

Tervin repeats this as the explanation. The observation establishes only that the requested run was unavailable.

## P3 — Smaller correctness and documentation issues

- **Partial reports.** `useReviewVoice.ts:25–33,187–197` accepts any JSON containing two arrays and treats exit zero as sufficient for the no-finding headline. A failed challenger can leave all candidates held while the branch review exits zero (`RV/review/driver.ts:1149–1176,1317–1320`). The held reasons are drawn, which is good, but the headline should mention them. A missing diff comparison should also be distinguished from a successful comparison.
- **Unobserved process errors.** `useReviewVoice.ts:91–92` converts every rejected Run IPC promise into “It did not run.” A lost response or failed blocking worker does not prove that.
- **Branch attribution.** `review_voice_run.rs:316–321,572` reads the branch separately from HEAD. A checkout switch between those reads can produce a truthful commit and a false Ledger branch.
- **Previous store-selection race.** `review_voice.rs:725–739` detects replacement across the two Status reads, but `policy`, `feedback` and `explain` independently resolve their store again. The previously documented single-open creation race remains.
- **Documentation counts.** `SECURITY.md:155–158` says twenty-three sites and that the test fails when a twenty-third appears. Its category counts still total twenty-two. `docs/ARCHITECTURE.md:2732–2744` says eleven Ledger moments. That count was already stale before this change and should now be thirteen.
- **Documentation guarantees.** `docs/ARCHITECTURE.md:3106–3130`, `docs/AGENTS.md:1416–1434`, `SECURITY.md:176` and `ledger.rs:66–69` overstate store noncreation, process-tree termination, disclosed evidence, approval freshness or recovery. The `/var/empty` and `/` description applies to store verbs, not the review.
- **Gate documentation.** `specs/020-review-voice/tasks.md:71,87,109,130` still describes several built tasks as absent or deferred.

## What is sound

- The private snapshot and resolved base SHA address ordinary checkout HEAD movement. The main review command carries `--expect-head`.
- Store verbs clear inherited environment variables and use fixed argument structures. UUID checking, explicit finding references and the feedback action enum are appropriate.
- The host's own unreaped-child registry and `waitid(WNOWAIT)` ordering address direct PID reuse. Registration and the final close sweep are synchronized.
- The Ledger marker precedes the review spawn, its prefix is protected from generic settings writes, and ordinary completion uses one stable row identity.
- Save no longer implicitly reads or migrates the store. Normal nonzero exits and explicit stops are distinguished from successful reviews.
- I found no ordinary branch-review route to GitHub posting, repository evidence commands or a configured external runner.

## Command gate

| Command | Verdict | Blocking findings |
|---|---|---|
| `review_voice_status` | **NO-GO** | Program trust, child lifetime, ambiguous policy rows, store race |
| `review_voice_policy` | **NO-GO** | Effective rule differs from displayed rule, stale approval, expired writes |
| `review_voice_prepare` | **NO-GO** | Worktree confinement, incomplete disclosure, independently reconstructed evidence |
| `review_voice_run` | **NO-GO** | Consent identity, process lifetime, shutdown admission, Ledger recovery |
| `review_voice_stop` | **NO-GO** | Checkout-based targeting, cancellation before spawn, detached descendants |
| `review_voice_feedback` | **NO-GO** | `-h` false success, stale receipts, expired writes |
| `review_voice_explain` | **NO-GO** | Stale explanations, misleading missing-run response, shared process and store defects |
---

# What was done with each finding (the builder, 2026-12-22)

One review was allowed, so nothing below was reviewed again.

| Finding | Done |
|---|---|
| P1 1 | **Fixed.** Review's own narrowing decides the checkout, so a worktree is reduced to the open project's place in it and then refused for not being a whole repository: `a_threads_worktree_is_narrowed_to_the_open_projects_place_in_it` |
| P1 2 | **Disclosure fixed, reach not.** The sheet, SECURITY.md and the outbound table name everything in the review's folder and say past reviews can be other people's and from other repositories. Giving agents a folder that holds less is review-voice's to do |
| P1 3 | **Fixed.** The sheet names the program and the configuration folder and says Tervin has not checked the account |
| P1 4 | **Shown, not cured.** The rule review-voice applies is drawn under its sentence, with the words that a suppression ignores severity. The two disagreeing is review-voice's |
| P2 5 | **Mostly fixed.** A configuration over 1 MiB has no sheet, and a convention document review-voice left out is named on it. The comparison of the diff is still made after the run, and the result says so |
| P2 6 | **Fixed as far as Tervin can.** `node`, `claude`, `git` and the store are compared again at Run, and a program that cannot be fingerprinted is refused: `a_program_or_a_store_changed_since_the_sheet_runs_nothing`. The moment between that and the open is review-voice's |
| P2 7 | **Fixed**: `a_stop_pressed_before_the_spawn_starts_nothing`, `a_stop_names_one_review_and_quitting_admits_no_other` |
| P2 8 | **Partly.** The watcher compares the review's parent instead of looking for a pid, and quitting waits at most two seconds for a spawn in flight. A preview or a store verb still has no watcher: it sends nothing and is bounded at 60 s, by Tervin while it lives. Process groups review-voice makes for git and agents are its own |
| P2 9 | **Not fixed**: in review-voice |
| P2 10 | **Fixed.** A marker holds its Tervin's pid and, once seen, the ending; a live Tervin's marker is left alone and a row already written is not written twice: `a_missed_review_is_recorded_once_with_what_was_seen_of_its_end`. A pid reused by another program keeps a marker until that program ends. A review Tervin died while starting is recorded as unobserved, which `ledger.rs` now says |
| P2 11 | **Fixed.** Stop names the review, and a stop that reached nothing says so |
| P2 12 | **Fixed.** One sheet for each checkout, Cancel discards it and its snapshot, and Run refuses a checkout the open project no longer holds |
| P2 13 | **Fixed**: `an_answer_about_an_earlier_run_is_not_drawn_on_a_later_one` |
| P2 14 | **Fixed.** `-h` is refused, and only review-voice's own receipt is drawn as recorded: `a_press_counts_as_recorded_only_on_review_voices_own_receipt` |
| P2 15 | **Labels fixed**, spaces are drawn as they are. The approve race needs review-voice to check in its transaction |
| P2 16 | **Fixed**: `a_press_that_has_ended_starts_nothing_when_its_lookup_comes_back` |
| P2 17 | **Accepted, as in round 1.** The webview is trusted to save the bundle's path and to press Run; the host does not claim to authorise either on its own |
| P2 18 | **Fixed.** An account that is not of the run asked for is said to be none |
| P3 | Fixed: the headline counts what was held back, a missing diff comparison is said, a lost answer is not "It did not run", the Ledger's branch is kept only where it names the reviewed commit, and the counts and claims in the documents. Left: `policy`, `feedback` and `explain` each find the store again before review-voice opens it |
