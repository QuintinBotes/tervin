# Review of the built diff, round 1 (#931)

One review by Codex, read only, of the staged diff. It said **NO-GO**. There was no second review: what is below was
settled by the author with tests, and nobody else has read the fixes.

| # | From | What was done |
|---|---|---|
| 1 | older, used here | Fixed in `resolve`, for launches and kept shells too: `ssh -G` is given the options and a command. `the_sheet_names_the_machine_a_command_goes_to_and_not_a_login_s` |
| 2 | this change | Fixed. A host key this Mac holds that the sheet did not show asks for a new yes. A key `ssh` takes from a `KnownHostsCommand`, DNS or a certificate is not on the sheet and is not compared. `nothing_is_sent_before_the_sheet_is_agreed_to_or_after_it_changed` |
| 3 | this change | Fixed: `--submodule=short`. `a_changed_submodule_starts_none_of_the_programs_its_own_config_names` |
| 4 | older, not on this path | **Not fixed.** "Stage all" in a second window can act on another project. Reported |
| 5 | older, used here | Fixed for reads: one limit over the ssh config, the sign-in and the answer. Launches and kept shells still wait without one. `a_config_that_never_answers_is_left_within_the_limit_and_nothing_is_sent` |
| 6 | this change | Fixed: a Git older than 2.15 is refused. Tried with a stand-in that says its version, not with an old Git. `a_git_that_cannot_read_without_writing_is_not_asked_to` |
| 7 | this change | Fixed: trace2 is off, and a split index is refused. The test now compares times as well as contents. `git_there_writes_nothing_and_starts_none_of_the_programs_its_config_names` |
| 8 | this change | Fixed: the limit is on what is between the marks. `a_file_near_the_limit_is_all_of_itself_and_nothing_else` |
| 9 | this change | Fixed: what Git or `find` complains of makes the answer "Not all of it was read". `a_search_that_could_not_open_a_file_says_so` |
| 10 | this change | Fixed: a carriage return alone counts as a line, and a hit's line is turned into the row drawn. `a_line_git_counted_is_the_row_that_is_marked` |
| 11 | this change | Fixed: an answer with a note never says there is nothing. `a_part_of_an_answer_never_says_that_there_is_nothing` |
| 12 | this change | Fixed, "Show this Mac" and a pane that closes included. `an_answer_or_a_yes_that_comes_after_show_this_mac_changes_nothing_on_screen` |
| 13 | this change | Fixed. The same test |
| 14 | this change | Fixed: each read names the yes its rows came under. `a_row_read_under_another_yes_is_not_asked_for_and_goes_with_it` |
| 15 | this change | Fixed: a staged row and an unstaged row are two diffs. `what_is_staged_and_what_is_not_are_two_diffs_and_a_conflict_is_said` |
| 16 | older, not on this path | **Not fixed.** Staging a file whose name is a pattern can stage others. Reported |
| 17 | this change | Fixed: the sheet shows the wrapper. `what_is_sent_is_the_sheet_s_own_text_under_one_word_assignments` |
| 18 | this change | Fixed: spaces in names are kept. No test |
| 19 | older, not on this path | **Not fixed.** An upstream's name that ends in a no-break space loses it. Reported |
| 20 | this change | Not changed: the need for `find -print0` and for Git is in the tasks, and a host without them says it could not answer |

## The reviewer's text

I reviewed the staged diff against the plan, spec and called code. **There are release blockers in destination selection, Git's read-only guarantees and the handling of incomplete answers.**

Line numbers below refer to the index. I found two unstaged edits addressing one of the window findings. I have kept them separate from the review.

### P1

1. **The destination preview can describe a different machine from the one receiving the read.** `crates/tervin-app/src/remote.rs:1801–1812`, `crates/session-manager/src/tmux_control.rs:1397–1404` — **Pre-existing, inherited by this change.** With an SSH configuration that selects `exec.example` for `Match sessiontype exec` and defaults to `shell.example`, the preview resolves `shell.example`. The actual command resolves `exec.example`. I reproduced both resolutions locally with OpenSSH 10.6 using `ssh -G`. If both machines are known, strict host checking does not correct the discrepancy. Resolve using the actual connection options and remote command. [OpenSSH configuration reference](https://man.openbsd.org/ssh_config#Match).

2. **The agreed fingerprint is not necessarily the fingerprint SSH accepts.** `crates/tervin-app/src/remote/read.rs:274–281,303–308`, `remote.rs:881–883` — **Introduced in the read agreement, with a pre-existing underlying check.** Suppose the shell was opened with key A. The known-hosts file subsequently contains A and B, and the server presents B. The intersection check succeeds, `same()` explicitly discards the fingerprints, and SSH can accept B. No renewed agreement is required. The existing reconnect policy deliberately tolerates key rotation, but this does not establish the stronger claim made for reads. The read agreement needs to bind the accepted identity or describe the weaker guarantee accurately.

3. **A submodule diff can start programs the sheet says cannot run.** `crates/tervin-app/src/remote/read.rs:145–146,194–195` — **Introduced for remote reads.** Take a repository with `diff.submodule=diff`, a checked-out submodule whose recorded commit changed, and a configured textconv driver in that submodule. Git constructs another `git diff` without forwarding the parent's `--no-textconv` or `--no-ext-diff`. `--ignore-submodules=dirty` does not suppress a changed gitlink. Force `--submodule=short`, as the local range-diff implementation already does at `crates/git-service/src/lib.rs:894`. [Git's implementation](https://github.com/git/git/blob/v2.54.0/submodule.c#L607-L679).

4. **Stage all can act on the wrong local repository in a second window.** `ui/src/lib/store.ts:8580–8585,8704–8707`, `ui/src/components/GitPanel.tsx:45–68`, `crates/tervin-app/src/commands.rs:3389–3405` — **Pre-existing.** Window A displays project A's unstaged `src/main.rs`. Window B moves the process-wide project root to B, which also has a modified `src/main.rs`. Before A's refresh completes, pressing Stage all in A stages B's file. A late status response can extend this interval. The write needs the identity of the checkout that supplied the displayed status, verified by the backend.

### P2

5. **The 60-second limit does not cover the whole read.** `crates/tervin-app/src/remote/read.rs:485,509`, `remote.rs:1811,1851–1855` — **Pre-existing unbounded helpers, newly used by every read.** An SSH configuration containing a `Match exec` condition that takes 90 seconds delays the first resolution beyond the advertised limit. `sheet()` performs three resolutions before `hear()` starts its clock. Both resolution and key lookup use unbounded `output()`. Use one deadline for the entire operation, including the sheet and its local subprocesses.

6. **Older Git can write the index and acquire its lock.** `crates/tervin-app/src/remote/read.rs:143–146,185` — **Introduced.** On Git 2.14 with a tracked file rewritten with identical contents and a different modification time, `git status` can refresh and rewrite `.git/index`. That Git understands porcelain v2 but predates optional-lock suppression. Establish and enforce a minimum Git version before promising read-only status. [Git 2.15 release notes](https://github.com/git/git/blob/master/Documentation/RelNotes/2.15.0.adoc), [Git status background refresh](https://git-scm.com/docs/git-status#_background_refresh).

7. **Current Git can also write during a read.** `crates/tervin-app/src/remote/read.rs:143–146,235–244` — **Introduced in the remote guarantee.** A repository using a split index has its shared index's modification time refreshed when Git reads it. An account with a global `trace2.eventTarget` pointing at a file also appends records during these commands. The test at `crates/tervin-app/tests/remote_read.rs:185–201,542–586` compares names and contents under the checkout, missing both effects. The sheet's filter exception is insufficient. [Git split-index handling](https://github.com/git/git/blob/v2.54.0/read-cache.c#L2221-L2250), [Git configuration](https://git-scm.com/docs/git-config#Documentation/git-config.txt-trace2eventTarget).

8. **A file near the byte limit acquires text that was never in it.** `crates/tervin-app/src/remote/read.rs:431,461–464,564–566` — **Introduced.** With no startup output and a file containing exactly 1,048,519 ASCII `a` characters, the 47-byte opening marker leaves ten bytes of the closing marker inside the 1 MiB buffer. `between()` returns those bytes as file content, including `\ntervin-` and two random digits. The window also reports that the answer was cut although the complete file fits. Reserve space for the framing and apply the content limit after separating it.

9. **A search can silently omit unreadable files.** `crates/tervin-app/src/remote/read.rs:203–205,513–514,545–551` — **Introduced.** Search for `needle` in a folder where the only file containing it is unreadable to the SSH account. Git grep can report a file error on stderr and return 1 because it found no readable match. The script calls that `done`, discards the diagnostic and displays “Nothing found”. The same problem occurs with partial successful results. [Git's file-reading implementation](https://github.com/git/git/blob/v2.54.0/grep.c#L1832-L1863) and [exit-status calculation](https://github.com/git/git/blob/v2.54.0/builtin/grep.c#L1196-L1217).

10. **The 10,000-line bound and the viewer disagree.** `crates/tervin-app/src/remote/read.rs:598–606,653`, `ui/src/components/FileView.tsx:98–101` — **Introduced by the integration.** A file containing `"x\r"` repeated 100,000 times fits comfortably under the byte limit. Rust counts zero line breaks, while React renders 100,001 rows without a truncation notice. A search result's line number can also highlight the wrong row in a file containing bare carriage returns.

11. **Truncated results can claim there were no results.** `ui/src/components/HostProject.tsx:298,340`, `ui/src/components/HostText.tsx:49–50` — **Introduced.** Search file names in a tree whose first 4 MiB contain no match and whose next name matches. The UI displays both a cutoff note and “Nothing found on … in the folder”. Similarly, a changed file with a first diff line longer than the byte limit can produce “Git there reports no change in the text”. An incomplete answer cannot establish either absence.

12. **A late file or diff takes the keyboard from another pane.** `ui/src/components/HostProject.tsx:144–146`, `ui/src/lib/hostread.ts:67–70` — **Introduced.** Press a remote file, focus a local pane while waiting, then let the answer arrive. `shown()` only checks whether any pane still holds the session. The remote dialog opens over the local pane. **The unstaged edits address this particular focus change.** They do not cover pressing Show this Mac while remaining in the same kept shell. The dialog also lacks a session identity for cleanup when its last pane disappears.

13. **An outstanding agreement can undo Show this Mac.** `ui/src/components/HostProject.tsx:70–80,120–123` — **Introduced.** Press Agree and read, then Show this Mac while `remoteReadAgree` is resolving. When it returns, `holdHost` restores host mode and starts a read. Closing the last pane during the same wait can recreate a discarded store entry and still issue the request. The continuation needs to verify that its sheet is still current.

14. **A second window can change what an existing panel's next press refers to.** `crates/tervin-app/src/remote/read.rs:136–137,307,487–495`, `ui/src/lib/hostread.ts:33–38` — **Introduced.** Window A holds a listing for `alice@build`. Change the alias's user to `bob` on the same host and agree to the new sheet in window B. A still displays Alice's cached listing, but pressing its `config` row now reads Bob's `config`. The process-wide agreement has changed while A's answers remain keyed only by session. Bind cached answers and subsequent requests to the agreement that produced them.

15. **Staged and unstaged rows open the same combined diff.** `ui/src/components/GitPanel.tsx:94–98`, `ui/src/components/HostProject.tsx:279–283`, `crates/tervin-app/src/remote/read.rs:193–195` — **Introduced.** Commit `one`, stage `two`, then restore the working file's contents to `one` without changing the index. Status correctly lists both changes. Pressing either row compares HEAD with the working file and reports no text change. Carry the requested side through the IPC and use the appropriate comparison.

16. **Local staging still interprets literal filenames as Git pathspecs.** `crates/git-service/src/lib.rs:2032–2037,2042–2045` — **Pre-existing.** A tracked file literally named `*.txt` is modified, and `private.txt` is untracked. Stage all on the unstaged group passes `*.txt` to `git add`, which can stage `private.txt` too. `--` ends option parsing but leaves pathspec matching enabled. The remote read script already uses `GIT_LITERAL_PATHSPECS=1`. [Git add documentation](https://git-scm.com/docs/git-add#Documentation/git-add.txt-ltpathspecgt82308203).

### P3

17. **The sheet does not contain the complete script bytes.** `crates/tervin-app/src/remote/read.rs:260–268,365–371`, `ui/src/components/HostProject.tsx:108–115` — **Introduced.** Even `Status`, with no user-supplied path, sends an opening group and closing `} </dev/null` that the sheet omits. Changing that wrapper would not invalidate an agreement. The six bodies and shared start do match their constants. Include the wrapper in the displayed and compared template.

18. **Different names can look identical.** `ui/src/components/HostProject.tsx:246,349–350`, `ui/src/components/GitPanel.tsx:160` — **Introduced for host results.** Files named `a b` and `a  b` produce indistinguishable labels under normal HTML whitespace handling. `Runs` preserves the characters in the DOM but does not preserve ordinary spaces visually. `Literal` already supplies that behavior.

19. **The shared status parser still trims an upstream name.** `crates/git-service/src/lib.rs:2382–2387,2492–2493` — **Pre-existing.** An upstream named `origin/feature` followed by U+00A0 is reported as `origin/feature`. Git accepts the former ref. The branch-name parser already deliberately preserves this character.

20. **The fallback file search needs capabilities older installations may lack.** `crates/tervin-app/src/remote/read.rs:199–204,208–212` — **Introduced.** Outside a repository, a BusyBox build without `FEATURE_FIND_PRINT0` fails the names search. A machine with ordinary `grep` but no Git cannot perform the text search at all. The latter is disclosed on failure. Document the required tools and versions or supply a compatible fallback. [BusyBox find build options](https://github.com/mirror/busybox/blob/master/findutils/find.c).

### What held up

- The six request variants form a closed list. The variable assignments use POSIX single-word quoting, including embedded quotes and newlines. The SSH command itself contains only the fixed `sh` and `-s` words.
- The ordinary missing-final-marker case rejects a disconnected answer. The byte-limit boundary needs the correction above.
- I found no route taking a **new read result's** path into a local file opener, `project_root`, session persistence or an index. The previously agreed shell folder is already persisted in `Kept` by slice 1.
- The `parse_status` extraction preserves the ordinary, rename, copy, conflict and dirty-state logic. The two intended filename fixes are correct. I found no additional parsing regression.
- I found no automatic remote file read on mount, focus or search-field typing.

**Verification performed:** `git diff --cached --check` passed. I exercised all six staged script bodies locally under `/bin/dash` and `/bin/bash` with Apple Git 2.54.0, and checked destination resolution with synthetic SSH configuration without connecting. I made no edits. I did not run the write-producing workspace suites, loopback SSH fixture, a real remote host, BusyBox ash or historical Git binaries.

**NO-GO**
