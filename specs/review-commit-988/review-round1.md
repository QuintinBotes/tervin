# Review of #988 — NO-GO

Reviewed commit `77647a99` against `origin/v3-p4-models`. This was a read-only review. I ran no builds or tests. I checked the relevant Git behaviour against Git's documentation and source.

The change has several release blockers, including ways to publish a different commit, report an unobserved push as rejected, and overwrite the wrong file.

## P1 — Release blockers

### 1. A push can send a different commit from the one shown

`crates/git-service/src/publish.rs:99–110, 494–509`

The refspec uses the full hexadecimal commit ID as its source. Git's push implementation first tries to match that string against local ref names, then resolves it as an object ID. [Git's refspec matching implementation](https://github.com/git/git/blob/master/remote.c#L1167-L1190) confirms that order.

**Concrete input:** `main` points to commit A. Another local branch has A's full hexadecimal ID as its name and points to commit B, a descendant of A. The remote is behind both. Open Commit and push, read the offer for A, then press Push.

The offer and both rechecks name A. Git can select B as the refspec source. The UI subsequently says A was pushed.

Use an unambiguous object expression for the source and verify the actual update against the offered ID.

**Introduced by this change.**

### 2. A lost push acknowledgement is reported as a rejection

`crates/git-service/src/publish.rs:173–177, 510–533`  
`crates/tervin-app/src/review_commit.rs:200–204`

Every output line beginning with `!\t` is treated as a rejection for a single-address remote.

**Concrete input:** Push to one remote. The remote updates its branch, but the connection breaks before Git receives the final status. Git can emit `!` with `[remote failure]`.

Git explicitly distinguishes this case from rejection. Its [push documentation](https://git-scm.com/docs/git-push#_output) and [status implementation](https://github.com/git/git/blob/master/transport.c#L784-L795) confirm that distinction.

Tervin says the remote rejected the push, says its branch is unchanged and records `Failed`. All three claims can be wrong.

The parser also reads hook output and Git's porcelain output from the same pipe. A failing pre-push hook printing an exclamation mark followed by a tab can produce the same false classification.

Parse the actual porcelain record separately from diagnostics. Treat missing status, remote failure and inconclusive termination as `Unobserved`.

**Introduced by this change.**

### 3. The push destination remains mutable after validation

`crates/git-service/src/publish.rs:108, 427–434, 494–509`

The comparison checks the displayed URLs, but the eventual command passes the remote's name. Git resolves that name again from configuration.

**Concrete input:** `origin` points to repository A. Open the offer. During the final validation, after `remote get-url` has answered but while the subsequent history queries run, another process changes `origin`'s push URL to repository B. Both repositories accept the branch.

The completed offer still matches A. The command can publish to B.

There is an additional mismatch because the equality check compares credential-stripped addresses. Two different authenticated destinations can have the same displayed address.

The execution needs to be bound to the exact destination approved by the person, with sensitive destination information retained only by the host.

**Introduced by this change.**

### 4. Opening the commit view can run a configured hook

`crates/git-service/src/publish.rs:260–275, 291–299`  
`crates/git-service/src/lib.rs:393–404, 434–448`  
`ui/src/surfaces/review/useCommit.ts:16`

`write-tree` is missing from `RUNS_PROGRAMS`. Consequently, the contained runner does not disable configuration-defined hooks for this command.

**Concrete input:** On a Git version supporting configuration-defined hooks, configure a `post-index-change` hook and stage a change that invalidates the index's cached tree. Open Commit and push without pressing either action.

Git can rewrite the index's cache-tree extension and run that hook. This follows directly from Git's [cache-tree writeback](https://github.com/git/git/blob/master/cache-tree.c#L778-L785), [index writer](https://github.com/git/git/blob/master/read-cache.c#L3028-L3036) and [configured hook support](https://git-scm.com/docs/git-hook).

A hook that performs an automatic commit can therefore commit during the offer read, before either gate.

**Pre-existing omission in the contained runner. The automatic Review route is new.**

### 5. The final staged-set check does not bind the commit

`crates/git-service/src/publish.rs:304–329, 349–361`

**Concrete input:** Stage `a.txt` and open the commit offer. Press Commit. Another Git process stages `b.txt` after the final `write-tree` check and before `git commit` acquires its index lock.

The commit includes both files. The later comparison may correctly name `b.txt`, but the unapproved file is already committed and was absent from the earlier scan.

The plan acknowledges this at `specs/review-commit-988/plan.md:66–67`. It still fails the requested exact-set-or-refuse guarantee.

The repository already has a relevant locking design in `crates/git-service/src/conflict.rs:397–447`. The commit implementation needs an equivalent transaction that accommodates Git's own hooks and index handling.

**Introduced by this change.**

### 6. A changed HEAD is insufficient evidence that this press committed

`crates/git-service/src/publish.rs:330–374`  
`crates/tervin-app/src/review_commit.rs:168–176`  
`ui/src/surfaces/review/useCommit.ts:64–66`

**Concrete input:** A commit reaches a slow post-commit hook. While the hook runs, another process switches the checkout to another existing branch. When the hook finishes, Review reads that branch's HEAD.

Tervin returns the other branch's commit ID as the commit this person just made and records it as `Ok`. The branch-change note does not correct that attribution.

The reverse error is possible too. A successful commit followed by a failed HEAD or tree read is recorded as `Failed` with “no commit was made”. `head_commit` already collapses read errors into absence at `crates/git-service/src/lib.rs:785–789`.

Record independently established commit identity and preserve uncertainty when observation fails.

**New attribution and Ledger errors, relying on a pre-existing lossy HEAD reader.**

### 7. A stale offer can act on another project

`crates/tervin-app/src/review_commit.rs:67–84, 255–266, 289–299, 326–331`  
`crates/tervin-app/src/commands.rs:3901–3905, 14343–14358`  
`ui/src/surfaces/review/ReviewSurface.tsx:48`

Neither offer carries the identity of the checkout that supplied it. `root: null` means whichever project is open when the host handles the request.

**Concrete input:** Two clones A and B have identical branches, HEADs and staged trees. Open A's commit offer in one workspace window. In another window, switch the shared project to B. Press Commit in the first window before its project-change event is processed.

The host captures B as the current project. Its staged values match A's offer, so B receives the commit. The project check in `Presses::of` compares B with B.

The same problem applies to a line edit with matching path and blob. A push can run B's hooks and credentials against an otherwise identical offer.

Bind each offer to a host-validated checkout identity and project generation. Also key the view's message and result state by project.

**The shared-project transition gap predates this change. These new mutation paths do not close it.**

### 8. Line editing can overwrite the wrong file

`crates/git-service/src/diff.rs:262–278, 291–294`  
`ui/src/surfaces/review/useChanges.ts:427–439`  
`crates/git-service/src/publish.rs:600–604`

The existing diff parser trims filenames. The new editor uses the resulting string as the write target.

**Concrete input:** A repository contains `note` and `note `, the second ending in a space. Change only `note ` so its contents now equal `note`. Open the changed file in Review, edit a line and save.

The parser removes the trailing space. The editor sends `note` to the host. Its matching contents satisfy the blob check, and Review overwrites the unchanged file.

Preserve Git's filename bytes through parsing and bind the edit to that exact path.

**Pre-existing parser defect, newly exposed as a direct write.**

### 9. The line writer can follow a substituted parent directory and lose concurrent edits

`crates/git-service/src/lib.rs:591–610, 2139–2147, 2171–2208`  
`crates/git-service/src/publish.rs:593–604`

**Concrete input:** Review displays `src/a.txt`. During Save, after the parent-link check, another process replaces `src` with a link to a directory containing an identical `a.txt`.

`O_NOFOLLOW` protects the final filename. The subsequent open, temporary-file creation and rename still resolve the parent by path. The destination outside the project can pass the content and metadata checks.

Separately, a save by another editor between the last metadata check and `rename` is overwritten. The existing comment at lines 2204–2205 acknowledges this.

Use a held directory descriptor and validate its location, following the existing approach in `commands.rs:13320–13343`. Preserve displaced contents until the replacement has been verified.

**Both weaknesses existed in Reject's writer. This change reuses them.**

### 10. Remote credentials can reach the window

`crates/git-service/src/publish.rs:228–251, 427–434, 536–539`  
`ui/src/design/tervin/ReviewCommit.tsx:22–31, 70–77`

**Concrete input:** Configure a remote whose HTTPS address carries an access token in a query parameter. Open the push offer.

`without_credentials` only removes authority user information. The query token is displayed unchanged.

A second example is a credential-bearing HTTPS remote and a diagnostic pre-push hook that prints its destination argument. Git supplies that address to the hook, as documented in [githooks](https://git-scm.com/docs/githooks#_pre_push). The captured output goes straight to the window.

The normal Ledger intent contains the remote name and commit ID. I found no direct URL field in that row. The window exposure alone breaks the guarantee.

**New exposure paths. The older `normalise_remote_url` at `lib.rs:2480–2496` also preserves HTTPS user information.**

## P2 — Reachable wrong results

### 11. Push history can describe the wrong repository

`crates/git-service/src/publish.rs:435–479`  
`ui/src/surfaces/review/useCommit.ts:72–83`

**Concrete input:** Configure `origin` to fetch from A and push to B. Fetch A, where `main` equals local HEAD. B is behind. Open Commit and push.

The offer displays B's push address but uses A's tracking ref to conclude that the remote already has everything. The push button disappears.

Likewise, an absent tracking ref does not establish that the remote branch will be created. A newly cloned single-branch repository can lack a tracking ref for an existing remote branch.

Describe locally known history conditionally and distinguish fetch history from push destinations.

**Introduced by this change.**

### 12. Repeating Compare can return an old comparison, and the branch picker can select a tag

`ui/src/surfaces/review/useCommit.ts:106–125`  
`crates/git-service/src/lib.rs:1261–1271, 1293–1300`

Two concrete cases:

- Compare against `main`, commit another change in a pane, then press Compare again with `main` unchanged. The state setter receives the existing value, the memoized read stays identical and no new comparison is requested.
- Create a branch and tag both named `release` at different commits. Choose the branch from the picker. It passes the short name, for which [Git gives the tag precedence](https://git-scm.com/docs/gitrevisions#_specifying_revisions).

Also, a commit followed by its revert produces an empty tree diff. Line 125 then incorrectly says there are no commits absent from the other branch.

**Introduced by this change.**

### 13. A hook can outlive the stated timeout

`crates/git-service/src/publish.rs:216–226`  
`crates/tervin-core/src/binaries.rs:983–996`

**Concrete input:** A hook starts a long-running child that ignores SIGTERM. The parent Git process exits during the five-second grace period.

The code calls `end_whole` only if Git itself remains alive. The child can continue running, even though the interface says Tervin stopped it.

**Introduced by this change's timeout handling.**

### 14. The new reachability test has a deterministic false positive

`crates/tervin-app/tests/review_commit.rs:264–290`

The test searches for the substring `Presses`. This also matches the existing `usePresses` hook.

Reading the source with the test's search terms returned twelve files. Its expected list contains six. The additional six include `usePresses.ts:16`, `useConflicts.ts:5`, `useRewrite.ts:6` and `ReviewGit.tsx:18`.

This is a static finding. I did not execute the test.

The test also omits direct raw IPC names from its search terms. Tighten the match to the intended symbols and include the actual command names.

**Introduced by this change.**

## What holds

- The new commit and push IPC handlers check the workspace window. I found no direct caller from `ctl`, MCP, triggers, routines, agents or Rules.
- The explicit push arguments contain no force flag or `+` refspec. Tag following and submodule recursion are disabled.
- Both actions call publish-guard when located, then Rules, then revalidate the offer.
- The commit message reaches Git through standard input. The guard receives its scan payload through standard input too.
- Compare resolves the typed name after `--end-of-options` and passes validated IDs into the range diff.
- Ordinary line saves check the blob, preserve CRLF or LF and preserve permission bits.
- `SECURITY.md:192` and `tests/nothing_leaves_this_machine.rs:702–714` both enumerate the new outbound site. Their stronger claims about the exact destination and commit exceed what the implementation guarantees.

## Verdict against the seven requirements

| # | Requirement | Verdict |
|---|---|---|
| 1 | Only a person's press can commit or push | **Not held** — direct IPC routing holds, but the offer read can execute a configured hook. |
| 2 | Exact, gated, non-force push with truthful outcomes | **Not held** |
| 3 | Exact staged commit, bounded hooks and truthful reporting | **Not held** |
| 4 | Option-safe, read-only compare | **Held** — comparison-result defects remain. |
| 5 | Confined, current-file-only line edit with ending and mode preserved | **Not held** |
| 6 | Truthful outbound inventory and credential protection | **Not held** |
| 7 | Accurate preview bound to the correct checkout and state | **Not held** |

**NO-GO.** The most important fixes are binding execution to the approved objects and checkout, separating observed outcomes from uncertainty, and making the line writer safe against wrong-file replacement. These remain blockers even if the build and test suites otherwise pass.

## What was done (the builder's answer, not reviewed again)

| Finding | Answer |
| --- | --- |
| 1 | Fixed: the refspec's source is `<id>^0`. `a_branch_named_like_the_commit_is_not_pushed_in_its_place` |
| 2 | Fixed: only git's own line for this ref, saying rejected, is a rejection. `a_push_with_no_answer_from_the_remote_is_not_called_rejected` holds the hook's case; a dropped connection is not tested. |
| 3 | Narrowed: the addresses are compared whole, as a hash, and read last before git starts. A change inside that moment stands. |
| 4 | Fixed: `write-tree` is contained. `reading_what_is_staged_runs_no_hook_the_configuration_names` |
| 5 | Fixed: the commit runs under the index lock. `what_another_git_stages_during_a_commit_is_refused_and_not_in_it` |
| 6 | Fixed: the commit is read from the branch and its parent, and an unread one is Unobserved. `a_hook_that_leaves_the_branch_does_not_change_which_commit_was_made` |
| 7 | Fixed: an offer carries its checkout and an edit its project. `an_offer_drawn_in_another_copy_of_the_repo_is_refused` |
| 8 | Fixed in the parser. `a_name_that_ends_in_a_space_is_edited_and_not_the_one_without` |
| 9 | Narrowed, in Reject's writer from before this change: the folders above are checked again right before the rename. What is left of both races stands. |
| 10 | Fixed for a query, and for the address in what is printed. `an_address_is_shown_without_its_credentials` |
| 11 | Fixed. `a_remote_pushed_to_elsewhere_is_not_described_by_what_was_fetched` |
| 12 | Fixed: the same name is read again, and a chosen branch goes by its full name. |
| 13 | Fixed: the group is ended whether or not git is gone. `nothing_a_hook_started_outlives_the_limit` |
| 14 | Fixed: the test names the two commands and no longer matches `usePresses`. |
