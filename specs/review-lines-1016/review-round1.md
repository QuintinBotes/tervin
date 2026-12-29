# Correctness review — #1016

Reviewed `git diff origin/batch-4...HEAD` through `7bd3dce7`. **NO-GO.** There are reproducible draft-loss cases and gaps in the guarantees around publishing and approval.

## P1 — Data loss, unintended disclosure, or weakened gates

### 1. Saving lines discards subsequent typing

**Pre-existing, retained by this change.** `ui/src/design/tervin/DiffView.tsx:82–95`, `ui/src/surfaces/review/useChanges.ts:450–463`

Type `first`, press ⌘Return, then type `first and second` before the IPC call finishes.

The textarea remains editable while saving. The host receives `first`, and success unconditionally clears `editing`, losing the additional text.

Reproduced with the actual component and hook using delayed IPC.

### 2. Opening another file's editor destroys the previous draft

**Pre-existing, incompletely addressed.** `ui/src/surfaces/review/useChanges.ts:137,430–437,585–589`

Edit `a.txt`, type `keep this`, select `b.txt`, press Edit there, then return to `a.txt`.

There is one `editing` slot. Opening B replaces A's draft without saving or discarding it. The new `keptRun` recovery only covers a changed drawing of the currently selected file.

Reproduced.

### 3. An edit follows you into another project

**Introduced.** `ui/src/surfaces/review/useChanges.ts:143–157,430–437,450`

Open two clones, `/A` and `/B`, each with the same modified `a.txt` and identical postimage blob. Type `only for A` in Review, then change the open project to `/B`.

The draft reappears in B. Save now submits `/B` as `drawnIn`, which passes the host's project check.

The draft identity includes the checkout key, path and blob, but the project's own checkout key is always `""`. The project reset leaves `editing` intact.

Reproduced, including the resulting IPC arguments.

### 4. Pull-request drafts can disappear without a discard

**Introduced.** `ui/src/surfaces/review/useBranchPull.ts:22–23,49–52,82–89`, `ui/src/design/tervin/ReviewPull.tsx:62–71`

Two concrete cases:

- Type a title on `feature`, choose `other`, then return to `feature`. The custom title is gone.
- Press Create, then continue editing the body while Rules or GitHub answers. Success clears both fields, including everything entered after the press.

Both reproduced. Changing checkout or leaving the view also unmounts the draft.

### 5. A changed origin receives a branch name before the repository check

**Introduced.** `crates/tervin-app/src/pull_request/branch.rs:95–122,206–216`

Draw a draft for `private/repo`, branch `customer-migration`. Change the fetch and push URL of `origin` to `other/repo`, leaving the existing remote-tracking refs intact. Press Create.

`as_shown` calls `read_branch`, which runs `gh pr list` against `other/repo` for `customer-migration` before comparing the repository with the one drawn.

Creation is subsequently refused, but the branch name has already been sent to an unintended repository. The same issue applies to the second check after Rules.

### 6. A successful Create can still be followed by a local squash

**Introduced on the branch path, inherited failure mode from Task Create.** `crates/tervin-app/src/pull_request/branch.rs:238–245`, `crates/tervin-app/src/pull_request.rs:1210–1232,1347–1356`, `crates/tervin-app/src/work.rs:4473–4484,4530`

Use an InReview Task with a clean worktree on `task/change`. Have an Approve already drawn for a local squash wait behind Create.

Let GitHub accept Create, then have `gh` lose its response, time out, or exit successfully without a parseable URL. Alternatively, let the board write fail.

No open-PR record is guaranteed before the verdict lock is released. The waiting Approve sees no record and can take `OnGithub::No`, proceeding to squash.

An ordinary branch Refresh does not repair the missing board record either. The new test at `pr_loop.rs:1790–1813` covers only a successful, parseable creation and successful board write.

### 7. A Task belonging to another project folder in the same repository is missed

**Introduced.** `crates/tervin-app/src/pull_request/branch.rs:250–267`, `crates/tervin-app/src/review_git.rs:133–142`

Create a Task under project `/repo`, on the pushed branch `task/change`. Open `/repo/packages/api` as a project and create a PR from that branch.

Both projects use the same Git repository and remote-tracking refs. `note_holders` searches only Tasks whose project key is `/repo/packages/api`. The actual Task receives no note.

A previously drawn approval, or a queued approval checked before a fresh Task status read, can consequently proceed as a local merge. This contradicts the guarantee in `docs/ARCHITECTURE.md:469–471`.

### 8. The selected worktree's Rules can be omitted

**Introduced on the branch path.** `crates/tervin-app/src/pull_request/branch.rs:305–315`, `crates/tervin-app/src/work.rs:1745–1765`, `crates/tervin-app/src/pull_request.rs:1111–1115`

Select a held worktree whose `.tervin/policy.yaml` denies the command prefix `gh pr create`, with no corresponding denial in the main project.

The host obtains the checkout but retains only its path. Publish-guard receives the main project as its working directory, and Rules receives `ground_for(None, project_root)`.

The selected worktree's restriction is therefore absent from the evaluation. The existing commit/push implementation preserves this context at `review_commit.rs:86–100`.

### 9. The submitted title can differ from the displayed title

**Introduced for branch drafts.** `crates/git-service/src/pushed.rs:115–117`, `ui/src/design/tervin/ReviewPull.tsx:62`, `crates/tervin-app/src/pull_request.rs:713–721`

Use a commit subject containing an internal carriage return, `Release\rnotes`.

The single-line input displays `Releasenotes`. With no manual edit, the hook submits `Release\rnotes`. The host rejects embedded LF but accepts this CR.

I reproduced the discrepancy with the actual title input and hook. Ordinary leading and trailing spaces are also silently trimmed by the host, a behavior inherited from Task Create.

## P2 — Reachable wrong results

### 10. Unchanged interior lines lose their original endings

**Introduced.** `crates/git-service/src/publish.rs:788–813`

Replace this run:

```text
a\r\nb\nc\r\n
```

with `["x", "a", "b", "C"]`.

The result is:

```text
x\r\na\nb\r\nC\r\n
```

Both unchanged lines have exchanged their ending styles. The algorithm recognizes only an unchanged prefix and suffix. It misses unchanged interior lines when an insertion and another edit occur together.

This contradicts `docs/ARCHITECTURE.md:2493–2495`.

### 11. An empty last line and Remove become indistinguishable

**Introduced as a multiline-editor behavior.** `crates/git-service/src/publish.rs:800–813`, `ui/src/surfaces/review/useChanges.ts:590–591`

Start with `a\nb`, without a final newline. Open line 2.

- Clear the box and press Save line, submitting `[""]`.
- Press Remove line, submitting `[]`.

Both produce `a\n`. The advertised distinction between an empty line and removing a line disappears at an unterminated EOF. This case needs an explicit representation rule or refusal.

### 12. Refresh can attach a draft to a different branch

**Introduced.** `ui/src/surfaces/review/useBranchPull.ts:18–32,49–54`

Open Pull request on the current branch `feature`, type a custom body, switch the checkout externally to `other`, then press Refresh.

The default branch selection remains `null`, so the new offer is for `other`. The old body survives because only the explicit branch picker resets it. The resulting draft combines `other`'s title and commits with `feature`'s text.

Reproduced. Create still requires a press, but the draft has silently changed destination.

### 13. The file-panel draft check can identify the wrong file

**Introduced.** `ui/src/surfaces/review/lineedit.ts:32–37`

With repository root `/work/pkg`, put an unsaved draft at `/work/pkg/a.txt`. Edit the distinct repository-relative file `pkg/a.txt`.

`unsavedIn("/work/pkg", "pkg/a.txt")` returns true because it tries a second, guessed path by stripping `pkg/`.

The inverse also occurs when the project is opened through a symlink with a different basename and the draft is keyed under the canonical path. Both cases reproduced.

### 14. A lossy branch name can be queried even though the clone has never seen that name

**Introduced.** `crates/git-service/src/pushed.rs:58–73`, `crates/tervin-app/src/pull_request/branch.rs:116–122`

Given a remote-tracking ref with bytes `refs/remotes/origin/topic-\xff`, `run_lossy` produces the Unicode name `topic-�`. Selecting it passes the membership check and queries GitHub before Git resolves the branch.

Git accepts both spellings as distinct ref names. I verified that with `git check-ref-format`.

This violates the origin-membership guarantee in `SECURITY.md:203` and `tests/nothing_leaves_this_machine.rs:538–544`.

### 15. The default base bypasses the pushed-branch requirement

**Introduced.** `crates/tervin-app/src/pull_request/branch.rs:150–154,181–199`, `crates/git-service/src/pushed.rs:99–101`

Use a single-branch clone containing only `origin/feature`. Have GitHub report `main` as its default branch.

`main` is accepted as known solely because it is the default. `bringing.count` is `None`, yet Create is offered with `--base main`.

The plan explicitly says both head and base are chosen among pushed branches. The implementation makes an undocumented exception for the default base.

### 16. The displayed pushed commits can come from replacement objects

**Introduced.** `crates/git-service/src/pushed.rs:80–126`, `crates/git-service/src/lib.rs:692–699,736–740`

Let `origin/feature` point to commit A, and configure a local Git replacement of A with commit B having a different subject, body or parent.

The ordinary `run` and `run_lossy` calls used for `rev-list` and `log` honor replacement objects. The displayed head remains A while the draft and commit list can describe B.

Review already has `run_stored` for reading objects as their IDs name them.

### 17. The existing-PR lookup can miss an open PR

**Pre-existing, reused by this change.** `crates/tervin-app/src/pull_request.rs:417–423,1368–1387`

An open PR from `feature` into `main` is older than 1,000 newer closed PRs matching that head name. The bounded `--state all --limit 1000` response contains no open PR.

Review offers Create. Choosing a different base can result in another PR from that branch.

The lookup needs an affirmative open-PR check independent of the historical listing.

### 18. GitHub reads occur outside the documented triggers

**Introduced.** `ui/src/surfaces/review/useBranchPull.ts:24`, `ui/src/surfaces/review/useHostRead.ts:12–33`, `ui/src/lib/store.ts:8506`

Leave Pull request open while the focused pane reports a directory change within the same project. `beginProjectSwitch()` increments `projectSwitches` even when the project ultimately stays put.

That invalidates the read and issues another `git_pull_offer`, without opening the view, choosing a branch, pressing Refresh or pressing Create.

Reproduced the additional offer call. Neither `SECURITY.md:203` nor `tests/nothing_leaves_this_machine.rs:538–541` describes this trigger.

## Pre-existing writer limitation

**P1 — documented race.** `crates/git-service/src/lib.rs:2202–2226`

An external editor saves the file after the final metadata comparison and before Tervin's rename. Tervin overwrites that save. A directory replacement in the same interval also defeats the last path check.

This is explicitly acknowledged in `specs/review-commit-988/plan.md` and inherited by #1016. It means the absolute write guarantee still has exceptions.

## What held

- The ordinary edit path checks the raw whole-file blob, validates the requested range, preserves bytes outside it, restores the mode and refuses ordinary symlinks, `.git` components and out-of-scope IPC paths.
- The new Create endpoint checks the workspace window, uses the existing publish-guard and Rules sequence, and rechecks the local pushed head after Rules.
- I found no explicit fetch or push in the new PR path.
- The Task Create refactor preserves its ordinary argument construction, board note and Ledger behavior. The Task Merge implementation is unchanged.

**Verification:** Read-only diff and source inspection, Git ref-format checks, and in-memory React/jsdom reproductions with mocked IPC. `git diff --check` passed and the working tree is clean. I did not run the full Rust or frontend suites, or contact GitHub, to keep the review read-only.

**NO-GO**

## What was done (the builder's answer, not reviewed again)

| Finding | Answer |
| --- | --- |
| 1 | Fixed: the box is read-only while a save is out. `nothing_can_be_typed_after_the_save_until_it_is_answered` |
| 2, 3 | Fixed: what is typed is kept under its project, checkout and file. `what_is_typed_stays_with_its_own_file_and_its_own_project` |
| 4 | Fixed: kept under its repository and branch, through a look elsewhere, and read-only while Create is out. `another_base_keeps_what_was_typed_and_another_branch_starts_from_its_own_commits`, `nothing_can_be_typed_after_the_press_until_it_is_answered` |
| 5 | Fixed: the repository is compared before `gh` runs. `a_branch_that_moved_since_it_was_shown_even_while_rules_was_asked_is_not_opened` |
| 6 | Narrowed, on the Task's own Create too: after a create that named no pull request, GitHub is asked once which one is open, and that is noted. `a_create_that_failed_after_github_took_it_is_still_known_to_the_task`. Where that read fails too, or the board cannot be written, an Approve already waiting can still squash. |
| 7 | Fixed: every unfinished Task of the repository with that branch. `a_task_of_another_folder_of_the_repository_is_told_too` |
| 8 | Fixed: Rules and publish-guard read it in the checkout, as a commit and a push are. Held by review only: the wiring needs a running app. |
| 9 | Fixed: control characters are out of the draft and refused in a title. Spaces around a title are still cut by the host. |
| 10 | Fixed: the lines both have are matched. `a_run_of_lines_grows_shrinks_or_goes_and_every_line_that_stays_keeps_its_ending` |
| 11 | Fixed: a file with no final newline stays so when its last line is removed. The same test. |
| 12 | Fixed with 4. `a_refresh_after_the_checkout_went_to_another_branch_does_not_carry_the_text_over` |
| 13 | Fixed: the host compares the files themselves. `a_file_with_an_unsaved_edit_in_the_file_panel_is_not_written` |
| 14 | Fixed: a name that is not UTF-8 is not listed. `the_branches_are_the_ones_origin_was_seen_to_hold_and_not_the_local_ones` |
| 15 | Kept, and now in the plan: the default branch is GitHub's own word that it has it. |
| 16 | Fixed: commits are read as stored. `the_draft_is_of_the_pushed_commits_and_the_ones_that_are_not_are_counted` |
| 17 | Stands, from before this change: past 1,000 pull requests of one branch name. |
| 18 | Kept, and now in SECURITY.md and the outbound test: every view of Review reads again then. |
| Writer's race | Stands, from before this change (specs/review-commit-988/plan.md). |
