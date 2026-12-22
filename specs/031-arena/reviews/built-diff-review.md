# Spec 031: the one review of the built diff

Run on 2026-12-22 with `codex exec -m gpt-6.3-astra --sandbox read-only --ephemeral -c
model_reasoning_effort=high` against `a611d069`. Verdict: NO-GO. The answer is below, unedited.
There was no second review, so nobody but the builder and the tests has read the fixes.

## What was done with each finding

| # | Answer |
| --- | --- |
| 1 | Fixed. Lanes whose Roles were read differently launch neither. `a_role_whose_permission_changed_between_two_lanes_previews_launches_neither` |
| 2 | Fixed by refusing: a Task or project that launches in a container takes no arena. `a_project_that_launches_in_a_container_is_refused_an_arena` |
| 3 | Fixed for arenas. Approve carries the commit Review showed, and the squash refuses another after the agent has stopped; the branch is read by its full ref. `an_approve_merges_only_the_commit_review_showed_of_the_picked_lane`. An ordinary Task's Approve still names no commit, as before |
| 4 | Said, not changed. Files git ignores have always gone with a worktree Tervin removes, and keeping every worktree with a `node_modules` in it would keep them all. Review and docs/AGENTS.md now say so before the press |
| 5 | Fixed. An open arena's card moves to In progress without a launch, by drag or from its menu, and from there to Review and a Reject. `an_interrupted_arena_goes_back_to_in_progress_without_a_second_launch`, `an_arena_interrupted_before_any_lane_started_can_be_rejected_and_launched_again` |
| 6 | Not fixed; it was there before arenas. Two separately started Tervin processes on one board do not know of each other's agents. Refusing on a row that says running would also refuse every Task whose window crashed. It needs an owner recorded across processes, for every launch and not only a lane's |
| 7 | Plan gate fixed: `a_plan_a_lane_proposes_opens_the_plan_gate_of_a_supervised_spec`. Checks in part: they start on the lane that is picked, at the pick. An unpicked lane's agent is not told of a check that has not passed, because results are kept per Task and a lane's would overwrite another's |
| 8 | Fixed. The pull request is read again when the Task's branch changes, and Approve waits for it. Held in `an_unpicked_arena_takes_a_pick_before_an_approval_and_the_verdict_is_then_about_that_lane` |
| 9 | Fixed. The Task is read again after its arena. `review_counts_what_a_lane_changed_outside_the_open_project` |
| 10 | Fixed by saying it: Review counts the files outside the open project that an approval merges. Same test |
| 11 | Fixed. A Thread read back from disk is a lane not observed. `a_lane_read_back_from_disk_was_not_seen_to_stop` |
| 12 | Fixed: lane A's coordination sentence is not drawn for an arena, a refused resume leaves the row saying stopped, the verdict line names the picked lane's own Run, and this file exists. Not changed: the launch window's sentence about a fetch, which was there before |

## The review

# Arena review — NO-GO

Reviewed commit `a611d069` against `origin/v3-p4-models`, including the as-built design, earlier reviews, implementation, and tests. The schema change is sound. The remaining blockers concern launch consent, ownership across processes, recovery, and what an approval actually merges.

**The distinction between two windows and two processes matters.** Workspace windows created by ⌘N share an `AppState` and its verdict mutex. Two independently started Tervin processes opening the same board do not. Several protections work in the first case and fail in the second.

No files were edited. I exercised the schema SQL against fresh in-memory SQLite databases and in-memory copies of the v17 and v18 fixtures. I did not run Cargo, Vitest, or the desktop application because this was a read-only review. The runtime sequences below are code-path findings, not claims of reproduced executions.

## Answers to the seven questions

| Question | Assessment |
|---|---|
| 1. Worktree, branch and merge safety | **Fails.** Normal tracked and untracked changes benefit from Git's non-force removal. There are gaps for ignored files, unobserved agents, and the identity of the commit being approved. |
| 2. Can a Task become stranded? | **Yes.** An interrupted reservation can leave a Task without a usable route to Review. |
| 3. Can an agent lose its checkout or ownership? | **Yes.** Independent processes can remove another process's checkout or delete its board ownership records. |
| 4. Schema, cascading deletion and ports | **Pass with qualifications.** Step 18 is correct. The allocator excludes recorded Task and lane ports. Cross-process deletion can release a number still in use. |
| 5. Ordinary launch and verdict | **No material regression found** for a Task without an arena. The existing verdict and cleanup limitations remain. |
| 6. Consent and truthful presentation | **Fails.** The shared prompt is handled correctly. Role consistency, isolation selection, review evidence and several status claims need work. |
| 7. Protected invariants | **Fails in part.** The authorization and honesty issues below are material. The other relevant boundaries appear intact. |

## What holds

- **Schema 18.** The upgrade entry and fresh batch call the same idempotent function. The migration rechecks the version under an immediate transaction and stamps inside it. My SQLite checks produced matching arena table columns, indexes and foreign keys for fresh and upgraded files. Deleting the fixture Task left zero arena and lane rows. See `tervin-work/src/store.rs:264,1127,1178–1186,1518–1525` and `store/arena.rs:21–63`.
- **Reservation and pick.** The immediate transaction excludes a competing ordinary claim. A pick is single-assignment and copies all four ownership columns together. The verdict transaction refuses an unpicked Approve or Send back and rolls back arena closure if the squash fails. This resolves the earlier verdict-attempt attribution problem.
- **Ports.** `store.rs:5241–5254` reads both tables, including archived owners, inside the allocating transaction. The picked Task deliberately repeats its own lane's port. As before, whole-row writers have no database uniqueness constraint.
- **Prompt and ordinary launch.** Each arena preview is bound to the draft and project and consumed once. Prompt inequality refuses the arena, and `work.rs:8253–8254` sends the retained prompt unchanged. The ordinary launch retains its previous port substitution, fetch, claim and verdict paths.
- **Other boundaries.** I found no new pane submission, terminal-byte serialization, shell integration, capability upgrade, Claude `allow` reply, or ledger-seal change. The new IPC commands take identifiers and choices rather than checkout paths. Worktree removal still passes through container quarantine.

## Numbered findings

Paths below are relative to `crates/tervin-app/src/` unless otherwise indicated.

### 1. P1 — Separate lane previews can authorize different Role permissions

**New.** Start a two-lane preview with a Role set to Plan. After A reads the Role, change its permission to AsRules in another window. Let B read it, then restore Plan before submitting.

- `work/arena.rs:138–172` prepares each lane separately.
- `work.rs:7504–7509` reads the Role separately for each preparation.
- `work/arena.rs:197–205` compares only prompt and base. Permission changes leave the prompt identical.
- `work/arena.rs:272–280` validates only A's Role at reservation. A still matches the restored Plan permission.
- `work.rs:8283–8289` applies each lane's retained permission and tools independently.

B can therefore operate under AsRules while the single Role selector shows Plan. The selector comes from A's preview at `LaunchModal.tsx:265–270,419–450`. The same race applies to a tool-set change.

Require one consistent Role snapshot across preparations, including permissions and tools, before reservation. Test the change-and-restore sequence.

### 2. P1 — Arena launch bypasses the project's isolation selection

**New.** Configure a project with Container or gVisor as its saved default. Open Start arena run and launch two agents without choosing a lower tier.

`work/arena.rs:139–147` supplies `Some(Isolation::Worktree)` for every lane. `isolation_defaults.rs:227–254` treats that value as an explicit personal choice, overriding the saved default and even the unreadable-default refusal. `LaunchModal.tsx:474–521` hides the isolation selector and the lowering explanation in arena mode.

The per-lane mounts do disclose direct host access. However, the application has manufactured the choice that authorizes the downgrade. That contradicts the isolation precedence documented in `SECURITY.md:1064–1071`.

Keep arenas worktree-only, but require an explicit downgrade where the effective default is stronger, or refuse the arena.

### 3. P1 — Approval can merge a different commit from the one Review displayed

**Pre-existing local verdict weakness, materially worsened by the new committed-diff comparison.**

Pick A while its branch is at commit X. Expand its committed diff. Allow A to make another commit Y, then press Approve and merge without refreshing.

- `work/arena.rs:617` records X for the comparison.
- `useVerdict.ts:341` and `VerdictBar.tsx:218–245` display the comparison ending at X.
- `useVerdict.ts:250–259` submits a head only for the GitHub approval path.
- `work.rs:3214–3219,3507–3528` stops the session, rereads the checkout and squashes Y.

There is also a deterministic identity mismatch without any timing race. A tag named `task/are-1-a` can resolve ahead of the same-named branch in the unqualified `rev-parse` used at `work/arena.rs:617,632`. The squash uses the actual checkout head.

I found no direct route through the ordinary local verdict that approves an open arena without any pick. The defect is that the chosen lane's **reviewed work** is not bound to the approval.

Resolve `refs/heads/<branch>` explicitly and require the reviewed commit to match after shutdown, before squashing.

### 4. P1 — Non-force cleanup can still delete uncommitted ignored files

**Pre-existing Git cleanup limitation, extended to every losing lane.**

Use a repository that ignores `scratch/`. Have B write its only copy of a result to `scratch/result.txt`, with no other changes. Pick A and approve.

`work/arena.rs:462–464,510–525` removes B through `work.rs:3540–3553` and `git-service/src/lib.rs:1453–1461`. Git's normal dirty-worktree check excludes ignored files. The checkout can consequently be removed along with that result.

This is distinct from the ordinary untracked-file case covered by `tervin-app/tests/arena.rs:649–675`.

If the promised guarantee covers all uncommitted work, cleanup needs to account for ignored content. Otherwise the consent and documentation must explicitly narrow that guarantee.

### 5. P2 — An interrupted reservation can strand a Task

**New.** Start an arena on a Ready for agent Task. Kill Tervin immediately after the reservation commits and before the first successful lane completion. Restart.

`tervin-work/src/store/arena.rs:232–266` has recorded the arena and claimed lanes. The Task is moved to In progress only at `:315–345`. No failure handler ran to close the arena.

The resulting card has no usable ordinary recovery path.

- A fresh launch is refused by `work.rs:7615–7619`.
- Another arena is excluded by `useBoard.ts:789–795`.
- A drop into In progress opens the refused launch modal at `useBoard.ts:693–696`.
- Ready for agent cannot go directly to Review under `tervin-work/src/status.rs:154–165`.
- The verdict list includes only Tasks already in Review, at `work.rs:2907–2917`.

Dragging an existing arena from In progress back to Ready for agent creates the same problem without a crash.

Provide a board action that restores an undecided arena to In progress without launching again, and a recovery path for reservations where no start was confirmed.

### 6. P2 — Independent hosts can remove live checkouts and orphan running lanes

**Pre-existing process-local ownership limitation, extended to multiple arena agents.**

Host X launches A and B. Host Y opens the same board in a separate process.

**Deletion:** Y's live set is empty. `work.rs:2158–2165,5550–5565` and `work/arena.rs:552–572` allow deletion. SQLite cascades away both lane rows while X still runs both agents. Their ports become available to another Task.

**Cleanup:** Instead, let Y pick A and approve while A has committed work and a currently clean checkout. `work.rs:3328–3346` skips shutdown because Y has no registration. `:3574–3586` removes A's checkout and force-deletes its branch. Y can subsequently archive the Task and remove B's clean checkout through `work/arena.rs:477–490`, while X still runs B.

The new test at `tervin-app/tests/arena.rs:727–748` actually removes the registrations before approval. It checks the losing checkouts, but never asserts that the still-unobserved winner retained its checkout.

The local mutex cannot establish ownership in another process. Use durable ownership or an equivalent interprocess exclusion mechanism. Preserve uncertain checkouts and claims until ownership is resolved.

### 7. P2 — Unpicked lanes bypass existing completion checks and supervised Plan gates

**New integration gap.** Configure a project check, then launch a Claude lane under an approved supervised Spec. Before anybody picks, let it propose a plan and report task completion.

The Task deliberately has no `thread_id` yet. Both existing lookups depend exclusively on that column.

- `commands.rs:7614–7619` → `work.rs:7279–7292` → `tervin-work/src/store.rs:4549–4564` finds no Planner and opens no Plan gate.
- `gates.rs:179–188,254–261` → `tervin-work/src/store.rs:3091–3102` finds no Task, schedules no checks and returns no completion objection.
- `agent-runtime/src/claude/hooks.rs:591–604` consequently returns `NoObjection`.

An ordinary launched Task would have been recognized. The new path also permits another Task under that Spec to launch without the Plan gate the first proposal should have opened.

Resolve lane ownership in these consumers. Check results must remain associated with the checkout that produced them.

### 8. P2 — A pick leaves the pull-request view attached to the pre-pick Task

**New.** Let A push its branch and open a GitHub pull request. Select the unpicked Task in Review, wait for the pull-request read, then pick A.

`pull_request.rs:718–725` initially reports no branch. `useVerdict.ts:201–219` refreshes the verdict rows after the pick, but `usePullRequest.ts:102–105,120–149` keys the held response and read effect by project and Task ID. Neither changes when the pick supplies a branch.

The old response can continue to offer local Approve and merge. With no previously recorded PR, `work.rs:3371–3402` takes the local squash path, and the approved checkout and branch are removed while the GitHub PR remains open.

Invalidate the PR read when the Task's branch or launch identity changes. Hold approval until the new read completes.

### 9. P2 — Review can combine an unpicked Task with a subsequently picked arena

**New, reproducible by interleaving two ordinary workspace windows.**

Window X begins `gate_list` and reads the Task before a pick. Window Y picks B. X then reads the arena.

`work.rs:2372–2376` assembles these in separate reads. `list_review_gates` retains the old Task, while `work/arena.rs:604–640` supplies the newer picked arena.

`useVerdict.ts:197–200,217–229,312–323` now enables Approve while saying there is no worktree and approval performs no merge. The host rereads the actual Task at `work.rs:3137–3156` and can merge B.

Read the Task, gate and arena from one database snapshot, or reject an inconsistent response and reread it. A one-time pick alone does not make an older Task snapshot current.

### 10. P2 — The committed comparison can hide files that approval merges

**New presentation defect over an existing repository-wide squash.**

Open a project at `repo/packages/client`. Have A commit only a change to `repo/packages/server/config.ts`. Choose Show what Lane A committed.

`VerdictBar.tsx:218–245` requests a range through `gitDiff`. `commands.rs:2413–2432,2463–2475,2486–2514` scopes it to the open project directory. The result is empty, so the component says nothing was committed.

`work.rs:3498–3528` subsequently squashes the entire repository commit, including the server change.

The comparison must disclose out-of-scope changes or refuse approval until the whole merge can be reviewed. An empty scoped diff cannot establish that the lane committed nothing.

### 11. P2 — Restored history is mistaken for observed lane completion

**New.** Relaunch with two arena agents whose stored states were executing. Load their persisted Thread rows without registering either runtime.

`ui/src/lib/store.ts:5247–5250,6164–6198` converts those rows to idle and marks them `storedOnly` and interrupted. `panefacts.ts:63–76` returns no glyph for idle. `lanes.ts:48–59,75–79` nevertheless assigns each a Thread ID, which defeats its unseen-lane check.

The card can say **“No lane is still working. Pick one in Review.”** Neither lane was observed stopping.

Treat historical rows, unknown states and absent runtime observations separately. Only confirmed terminal states should support that conclusion.

### 12. P3 — Several smaller consent and reporting inconsistencies remain

- `LaunchModal.tsx:380` says opening the preview fetches the remote. `work.rs:7295–7300,7367–7370` explicitly does not fetch until submission. This was present before the change.
- `LaunchModal.tsx:525–528` displays A's coordination sentence for the whole arena. `tervin-work/src/coordinator.rs:225–236` can describe a two-to-four-agent launch as “Single agent”.
- `commands.rs:7920–7965` changes a lane to running before checking all resume refusals. A refused Codex resume with a token limit can overwrite a stopped outcome without starting anything.
- `work.rs:2274–2288` falls back to the newest Run on the Task. After restarting and picking A, this can name B's runtime on the verdict line. The fallback predates arenas, but the new many-Thread relationship makes the attribution unreliable.
- `plan.md:42–44` and `tasks.md` reference `reviews/built-diff-review.md`. That file is absent from the reviewed commit.

**Verdict: NO-GO.** Keep the schema and the transactional pick and closure design. Resolve the authorization, reviewed-commit, ownership and recovery findings before merging. The most valuable additional tests are interrupted reservation recovery, independent-host lifecycle tests, a Role change between lane previews, and approval after the reviewed branch advances.
