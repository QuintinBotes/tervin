**The new command is not ready to ship.** The stored switch is checked, but its value can be restored by an unrelated settings change in another window. There are also gaps in project confinement and in how cached answers are associated with a checkout.

I reviewed `git diff HEAD`, all five untracked files, the plan, and the relevant existing implementations. I made no edits and ran no builds or tests. The reproductions below are derived from the code.

## 1. Command and consent

### P1 — Another window can silently restore revoked consent

`ui/src/lib/store.ts:7688–7712`, `crates/tervin-app/src/commands.rs:13825–13829`

1. Enable pull requests and open a second workspace window.
2. Disable pull requests in the first window. Wait for the write to finish.
3. Increase the font size in the second window.
4. Open a tab on a previously unread branch in that window.

The second window saves its entire appearance record, including its stale `sideTabPullRequests: true`. The host accepts that record and subsequently permits `gh`.

`appearanceStored()` only waits for writes in the current window. It cannot resolve this disagreement.

**Before this change:** Whole-record writes and independent window copies existed. Their ability to reinstate permission for this network request is new.

### P1 — The switch can be off before `gh` starts

`crates/tervin-app/src/pull_request.rs:1421–1443`

Start a lookup with the switch on in a slow repository. While `status_of` or `Gh::find` is running, disable the switch and let the settings write complete.

The command proceeds to `listed` using the earlier permission decision. No second check occurs before spawning `gh`. The same gap applies to a project change during the read.

**Before this change:** New.

### P1 — A retained worktree from another project remains eligible

`crates/tervin-app/src/pull_request.rs:1406–1407`, `crates/tervin-app/src/state.rs:2360–2366`, `crates/tervin-app/src/commands.rs:14417–14450`

Keep a Thread worktree belonging to project A, leave a tab in it, then explicitly open unrelated project B. Enable the side-tab lookup.

`worktree_roots()` returns the process-wide registry. Opening B does not clear it or restrict it to B. The lookup can therefore send A’s repository and branch while B is open.

The plan’s choice of `status_of` inherits a broader permission than the stated requirement that the worktrees belong to the open project.

**Before this change:** The broader local-read boundary existed. Sending those answers through `gh` is new.

### P2 — The branch name can differ from Git’s actual answer

`crates/git-service/src/lib.rs:2386–2392`, `crates/tervin-app/src/pull_request.rs:1430–1443`

Use a branch whose name ends in a nonbreaking space, such as `feature\u00a0`. Git permits that character. The parser applies Rust’s Unicode `trim()`, yielding `feature`. The command sends `--head feature`, potentially asking about a different branch.

**Before this change:** The branch parser already trimmed names. This outbound use is new.

### P2 — A failed disable is silently forgotten on restart

`ui/src/lib/store.ts:7703–7709`

With the stored switch on, let an appearance write fail while disabling it. The window shows the switch off. The error handler returns silently because `restoreSession` did not change. Restart with side tabs enabled and the persisted `true` permits requests again.

**Before this change:** The best-effort persistence behavior existed. Applying it to outbound consent is new.

## 2. Side-tab correctness and scheduling

### P2 — A stale branch can retain a current-looking PR number

`ui/src/surfaces/terminal/sidetabs.ts:99–103,196,224–235`

Read `/api` on `feature` with PR #12 open. Move the project elsewhere so the next `/api` status request is refused.

The branch and changes acquire `old`. The PR still reads `#12 open` because its stale flag examines only `pull.problem`. No PR request was attempted to set that problem. Hiding the branch and changes makes the omission particularly misleading.

**Before this change:** New.

### P2 — Partial and unknown line counts are presented as exact totals

`ui/src/surfaces/terminal/sidetabs.ts:70–82`, `ui/src/design/tervin/SideTabFacts.tsx:69–78`

Two concrete inputs demonstrate this.

- Modify only a binary file. The diff parser supplies zero line counters, and the tab displays `+0 −0`.
- Add an untracked directory containing 250 one-line files. Status uses `--untracked-files=normal`, so the directory counts as one entry and passes the 100-entry guard. The host limits untracked diffs to 200 files. The tab reports `+200 −0` for 250 added lines.

See `crates/git-service/src/lib.rs:808,1094`, `crates/git-service/src/diff.rs:66–67,96–97` and `crates/tervin-app/src/commands.rs:2942`.

**Before this change:** The host’s representations and limit existed. Claiming an exact side-tab total is new.

### P2 — A different checkout’s PR can be cached against the original checkout

`ui/src/surfaces/terminal/sidetabs.ts:104–116`, `crates/tervin-app/src/pull_request.rs:1375–1378`

Have two repositories A and B inside the project, both on `main`, with different GitHub origins. A tab’s directory is a link resolving to A. Change that link to B between `gitStatus(folder)` and `tabPullRequest(folder)`.

The second call returns B’s PR. The branch comparison succeeds because both branches are `main`. The result is stored under A’s root and branch, so another tab actually in A can draw B’s PR.

The response needs enough repository identity to validate the association.

**Before this change:** New.

### P2 — A refresh can stop happening indefinitely

`ui/src/surfaces/terminal/sidetabs.ts:153–161`, `ui/src/lib/store.ts:8358–8364`

Open a non-Git project containing a nested Git repository and leave a side tab in that repository. Once its initial facts are drawn, change its branch externally and return to the window.

The project’s `gitStatus` remains `null`. Zustand sees no change in the selected value, so the effect does not run. Repeated focus events and finished commands can leave the original facts displayed indefinitely.

**Before this change:** The status-based refresh pattern exists in pane facts. Its use for these new fields is new.

### P2 — Queued requests survive removal of their tabs

`ui/src/surfaces/terminal/sidetabs.ts:85–117,124–161`

Begin reading several previously unread repositories. While the first lookup is pending, move the strip to the top or close a later tab.

The current batch continues through its original folder list. The check at line 109 verifies only the PR switch. It can start a fresh `gh` request for a tab that no longer exists or when the strip is horizontal.

A result arriving after the switch is disabled can also repopulate the cache cleared at line 157.

**Before this change:** New.

### P3 — The caches grow without eviction

`ui/src/surfaces/terminal/sidetabs.ts:60,102,116`

Visit thousands of different working directories over a long-running session. Every status record, including its file list, remains in `folders` after the directory disappears from every tab. Branch entries likewise accumulate while the switch stays on.

**Before this change:** New.

## 3. Search and layout

### P2 — A filtered-out tab can be picked and moved or closed

`ui/src/App.tsx:2602,2638–2642,2944–2946,2991`, `ui/src/lib/taborder.ts:37–39`

Make A active and filter the strip so only B and C remain. Command-click B with no existing selection.

`toggled` implicitly picks A alongside B, even though A is invisible. Dragging B moves both. The context menu’s multi-tab close also includes A, and observable idle tabs can close without a confirmation dialog.

Shift-click has been adjusted for filtering. Command-click and existing selections have not. Enter in the search box also bypasses the ordinary click’s selection clearing.

**Before this change:** Multi-selection existed. Search introduces this new way to include invisible tabs.

### P3 — Renaming a search result can lose keyboard focus

`ui/src/App.tsx:2238–2250,2484–2494,2540–2545`

Filter by a uniquely renamed tab called `api`. Rename it to `server` and press Return. With no remaining match, the tab disappears and the focus restoration effect finds neither its button nor a group heading. Keyboard focus is lost instead of returning to the search field.

**Before this change:** New.

### P3 — The search box can overlap an invisible drop target

`ui/src/App.tsx:2320–2344,2987–3001`, `ui/src/lib/reorder.ts:88–99`

Scroll a long vertical tab list until an earlier tab is clipped above the scroll viewport. Drag another tab over the search box where that earlier tab’s unclipped rectangle extends.

The hit test examines the tab’s bounding rectangle without checking the strip’s visible bounds. Releasing there can reorder against the clipped tab.

**Before this change:** The hit-testing limitation existed. The new fixed search area provides another place it can occur.

## 4. Documentation and unchanged behavior

### P3 — The outbound descriptions understate the actual triggers

`SECURITY.md:180`, `crates/tervin-app/tests/nothing_leaves_this_machine.rs:525–529`, `docs/ARCHITECTURE.md:462–464`

Leave an answer older than two minutes, then change the side-tab branch display setting. The effect at `sidetabs.ts:159–161` can initiate another request without a finished command or window focus event. Changing the folder set can do likewise.

The descriptions also need to account for the worktree and outstanding-request cases above. The architecture paragraph correctly describes the initial stored-row check and absence of board writes, but does not establish continuing permission.

**Before this change:** The side-tab descriptions are new.

### Checks that passed static review

- **`settings.toml`** cannot directly enable the switch. `settings_file.rs:135–138,218–221` refuses it, and the ordinary settings history excludes it. A file writer can change the strip position when consent is already on.
- **Initial host gate** correctly rejects missing, malformed, false and string-valued settings before Git or `gh` discovery. An ordinary unrelated directory outside all accepted roots is refused.
- **Existing PR commands** retain the same arguments, field selection, limit, error propagation and `the_one` selection behavior after extracting `listed`. I found no regression in `pr_status`, `pr_create` or `pr_merge`.
- **Scheduling** has no self-triggering read loop or polling timer. The queue coalesces pending requests and serializes batches. Continued external events can keep it busy, and individual IPC promises have no additional frontend deadline.
- **Waiting indicators** use `paneWantsYou` for filtered-out tabs, covering bells, waiting Threads and blocked programs across split panes. I found no ordinary search case that silently suppresses those three indicators.

The recording-`gh` and DOM tests cover useful steady-state behavior. They do not establish consent revocation during a read, independent window writes, retained worktrees across project switches, checkout identity changes, or incomplete diff totals.

**New command verdict — NO-GO**

---

## What was done with each finding

| Finding | Action |
|---|---|
| P1 another window restores a yes taken back | Fixed: the switch is a row of its own, `tabs.pullRequests`. `stays_off_when_another_setting_is_saved_by_a_window_with_an_old_copy`, `goes_off_here_when_the_host_says_it_is_off` |
| P1 switched off before `gh` starts | Fixed: the host reads the row again after `gh` is found, just before it runs. `switched_off_while_gh_is_looked_for_it_is_not_run`. A project opened during one read is not checked again: the folder was in the open project when it was asked about |
| P1 a worktree of another project | Fixed for the request that leaves the machine: only worktrees cut from the open project's repository. `a_worktree_is_asked_about_only_while_its_own_project_is_open`. The local git reads keep the boundary they had |
| P2 a branch ending in a no-break space | Fixed in the parser. `a_branch_that_ends_in_a_no_break_space_keeps_it` |
| P2 a failed switch-off is forgotten | Fixed: the switch draws what was stored, and a notice says it was not saved. `stays_where_the_host_has_it_when_it_could_not_be_saved` |
| P2 a number looks current on an old branch | Fixed. `draws_the_number_as_old_once_the_branch_is` |
| P2 line counts that are partial or none | Fixed: files are counted instead. `counts_the_files_where_no_line_changed_or_the_host_may_have_left_some_out` |
| P2 another checkout's pull request | Fixed: the answer names its checkout. `drops_an_answer_about_another_checkout` |
| P2 no refresh below a project that is not a repository | Fixed: the reads are counted. `reads_a_repository_below_a_project_that_is_not_one` |
| P2 requests outlive their tabs | Fixed: asked again before each folder and each request. `asks_nothing_more_once_the_strip_is_not_at_the_side` |
| P2 a hidden tab is picked | Fixed: typing in the search lets go of the picked tabs, and the tab in front is not added while hidden. `never_acts_on_a_picked_tab_it_hides` |
| P3 the caches grow | Fixed: `prune` in `sidetabs.ts` |
| P3 focus lost after a rename | Fixed: focus goes to the search box. Not tested |
| P3 a clipped tab as a drop target | Not changed: `lib/reorder.ts` did this before |
| P3 the documents understate when it asks | Fixed in `SECURITY.md`, the outbound list and the plan |
