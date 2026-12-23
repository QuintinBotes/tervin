# Review gate, spec 045

One read-only Codex review (`gpt-6.3-astra`, reasoning high) of the built diff `f1df6a74..87cf6125`,
on 2026-12-18. It covered gate items (a) in part (the `ssh <alias>` spawn for control mode and its
row in `SECURITY.md` and `OUTBOUND`) and (c) (the board schema step). Items (b) for a launch, (d),
(e), (f) and (g) cover code not yet built and are not reviewed here.

## Brief

Design and correctness review of a built diff in this repository (Tervin, Rust). Read-only.

Diff: `git diff f1df6a74..HEAD` (branch feat-remote-045). Spec: specs/045-task-on-another-host/{spec,plan,tasks}.md. Policy: CLAUDE.md.

What changed:
1. crates/session-manager/src/tmux_control.rs: `Attach.via: Option<String>` (an ssh alias from the person's ~/.ssh/config) and `Attach.ssh_config` (tests only). With `via` set, the control-mode client is `ssh -T -o ConnectTimeout=10 [-F cfg] <alias> <remote command>`, the remote command being the tmux words each single-quoted for the host's sh by `sh_quote`. No -A. An alias starting with '-' or empty is refused. New outbound row for this spawn in crates/tervin-app/tests/nothing_leaves_this_machine.rs (OUTBOUND) and SECURITY.md.
2. crates/tervin-work/src/store.rs: board schema step 14 adding six nullable TEXT columns to `tasks` (host_alias, remote_repo, remote_worktree, supervisor_session, host_key_fingerprint, last_seen_at), in both the CREATE batch and the step; `RemoteRun`, `Store::remote_run`, `set_task_remote`, `set_task_last_seen`. Kept off `Task` so `update_task` (a whole-row save from the UI) cannot erase them. A v14 fixture file.
3. A test helper crates/tervin-app/tests/task_on_host.rs (no tests yet).

Questions: Can any input make the remote command line run a second command on the host, or make ssh take an option the person did not write? Is the schema step correct on every file shape that can carry stamp 13 (and fresh files), and does it follow the store's migration rules (a shipped step never edited, refusal of a future schema, the write lock)? Do the SECURITY.md / OUTBOUND rows state truthfully what the spawn reaches and carries? Anything else that is a real defect introduced by this diff.

Report each finding as P1/P2/P3 with file:line and a concrete input that shows it. A P1 or P2 needs a concrete input. End with GO or NO-GO.

## Verdict (NO-GO), verbatim

## Findings

**P1 — Remote command injection on a host using fish.**  
`crates/session-manager/src/tmux_control.rs:817–830`

Concrete input, with fish as the remote account's login shell:

```rust
session: r"demo\'; echo CHECK #".into()
```

`sh_quote` produces `'demo\'\''; echo CHECK #'`. POSIX `sh` preserves this as one argument. Fish interprets the two `\'` sequences as escaped quotes, leaving the following quote to terminate the argument. `echo CHECK` becomes a second command.

OpenSSH executes commands through the [account's login shell](https://man.openbsd.org/sshd.8), and [fish's single-quote rules](https://fishshell.com/docs/current/language.html#quotes) differ from POSIX. The same issue applies to caller-supplied paths. Restrict remote arguments to a safe vocabulary or use a transport that keeps arbitrary data outside the login shell's command string.

**P2 — A missing session can attach to another Task's session.**  
`crates/session-manager/src/tmux_control.rs:811`

Concrete input: `session = "tervin-T1"`, with that session gone and only `tervin-T10` remaining on the host.

[tmux accepts unique session-name prefixes](https://man.openbsd.org/tmux.1). The attach can succeed against `tervin-T10`, exposing its output and accepting input intended for T1. This violates US3's missing-session requirement. Use an exact target such as `=tervin-T1` for remote Task sessions.

**P2 — The alias restriction is unenforced.**  
`crates/session-manager/src/tmux_control.rs:383–392,824`  
`SECURITY.md:165` · `crates/tervin-app/tests/nothing_leaves_this_machine.rs:347–353`

Concrete input:

```rust
via: Some("ssh://fixture@192.0.2.1:2222".into())
```

This passes validation. I confirmed with local `ssh -G -F /dev/null` that OpenSSH selects user `fixture`, host `192.0.2.1`, and port `2222` without any corresponding config stanza. Both outbound rows claim a narrower destination than the API enforces. `set_task_remote` can also persist that entire string.

Require a selected, validated config alias at the trusted boundary. The current application has no production remote caller yet, so this is a defect in the new transport contract.

**P2 — The outbound description omits inherited environment forwarding.**  
`crates/session-manager/src/tmux_control.rs:406–416`  
`SECURITY.md:165` · `crates/tervin-app/tests/nothing_leaves_this_machine.rs:351–353`

Concrete input: launch Tervin with `LC_PRIVATE=example`, then attach to a host accepting `LC_*`. The child inherits that variable. This machine's system SSH configuration contains `SendEnv LANG LC_*`, which I confirmed with `ssh -G`.

[OpenSSH forwards matching environment variables](https://man.openbsd.org/ssh_config.5#SendEnv). The rows omit this possibility, which matters under `CLAUDE.md`'s environment rule. The absence of `-A` is accurate, but configured `ForwardAgent yes` also remains effective, as the spec explicitly permits.

**P2 — The schema bump breaks an existing consistency test.**  
`crates/tervin-work/src/store.rs:59` · `CLAUDE.md:546`

The current tree is the concrete reproducer. `ui/src/design/docs-consistency.test.ts:1042–1044` compares the two numbers. I evaluated its extraction expressions against HEAD and obtained **14 versus 13**. Update the policy document's status sentence.

**P3 — Missing SSH is reported as missing tmux.**  
`crates/session-manager/src/tmux_control.rs:391,786–793`

With `via = Some("build-box")` and SSH absent from both searched paths, `binary_or_refusal` calls the tmux-specific `capability_for`. The resulting installation advice names tmux. Preserve the actual binary name and the `Unproven` distinction.

**P3 — An existing local Task is reported as nonexistent.**  
`crates/tervin-work/src/store.rs:2483–2487`

Call `set_task_last_seen` on an existing local Task. The `host_alias IS NOT NULL` predicate excludes it, and the method returns `TaskNotFound`. Distinguish an existing local Task from a missing Task.

## Checks that passed

- **SSH option injection:** I found no direct argv option injection through `via`. The leading-hyphen guard, separate arguments, and quoted remote command prevent that. The destination-URI issue above is separate.
- **Migration:** Step 14 is sound for the known shipped shapes. No shipped step was edited. Fresh files receive all six nullable TEXT columns. I exercised the migration SQL in memory against the v13 fixture and all 64 subsets of the six columns. All passed. Both fixtures passed SQLite integrity and foreign-key checks.
- **Locking:** Migration retains the immediate transaction, future-version recheck under the write lock, and atomic stamp. Both new writers use `writing()`. `update_task` preserves the remote fields.
- **Outbound inventory:** Both enumerations contain the same 20 paths. Their descriptions need the qualifications above.

The required T002 review record is also absent despite T004, T006 and T007 being marked complete.

Read-only review of `f1df6a74..87cf6125`. No files changed. I did not run the full suites or live SSH tests. Neither tmux nor fish was installed locally, so the shell and target-selection findings rely on parser semantics and upstream documentation.

**NO-GO**
## Resolutions

Every finding was introduced by this diff, and each is fixed with a test that failed first.

- **P1 fish reads `\'` inside single quotes.** A word holding `'`, `\`, `!` or a control character
  is refused before anything is sent (`a_word_a_hosts_login_shell_could_read_two_ways_is_refused`).
  Without those, a single-quoted word means the same in sh, bash, zsh, fish and csh.
- **P2 tmux prefix match.** A session on a host is attached as `=<session>`
  (`a_session_on_a_host_is_attached_by_its_exact_name_and_never_a_prefix`).
- **P2 alias not enforced.** Only letters, digits, `.`, `_` and `-` are accepted
  (`only_a_plain_config_alias_names_the_host`).
- **P2 `SendEnv` could carry the environment.** The `ssh` child's environment is cleared to
  `HOME`, `LOGNAME`, `PATH`, `SSH_AUTH_SOCK`, `TMPDIR` and `USER`
  (`the_ssh_child_keeps_only_what_ssh_needs_so_send_env_has_nothing_to_send`); both rows say so,
  and that a `ForwardAgent` in the person's config is theirs.
- **P2 `CLAUDE.md` still said schema 13.** Now 14; `ui/src/design/docs-consistency.test.ts` passes.
- **P3 a missing `ssh` was described as tmux.** `ssh_or_refusal` (`a_missing_ssh_is_named_as_ssh`).
- **P3 `set_task_last_seen` on a local Task said not found.** It now says the Task is local
  (`a_task_launched_on_a_host_reads_back_its_alias_path_session_and_fingerprint`).

## Part 2 (feat-remote-045b): review refused by the provider, 2026-12-18

One read-only Codex review (`gpt-6.3-astra`, reasoning high, `codex exec --sandbox read-only --ephemeral`) of `git diff 7313d9f9..aaf8d722` was started with the brief below. Codex read the diff and the spec for about 100k tokens and then stopped with:

> ERROR: This content was flagged for possible cybersecurity risk. If this seems wrong, try rephrasing your request.

No verdict was written. The brief was not reworded and the review was not run again: a refusal is reported, not worked around. So gate items (b) for a launch, (d), (e), (f) and (g) have **no external review**; the owner or the coordinator decides how they get one.

### Brief

Design and correctness review of a built diff in this repository (Tervin: Rust workspace plus a React UI). Read-only.

Diff: `git diff 7313d9f9..HEAD` (branch feat-remote-045b, part 2 of spec 045 "Task on another host"). Spec: specs/045-task-on-another-host/{spec,plan,tasks}.md. Policy: CLAUDE.md, SECURITY.md.

What changed:
1. crates/tervin-app/src/remote.rs (new): a launch on a host the person names by an alias from their own ~/.ssh/config. One `ssh -T -o ConnectTimeout=10 <alias> 'sh' '-s'` (built by `tmux_control::host_command`, env cleared to HOME, LOGNAME, PATH, SSH_AUTH_SOCK, TMPDIR, USER) whose stdin is a POSIX sh script shown byte for byte in the launch preview: worktree add at a pinned commit under `<repo>/.git/tervin-worktrees/<session>`, the prompt in a quoted heredoc, `tmux new-session` running the agent CLI with `remain-on-exit`. Refuses profiles that turn off the CLI's own permission prompts (`unprompted`). `reconnect` (host-key compare, `test -d`, control-mode attach through `TmuxCc`, `list-panes` for live/dead/status, replay of tmux history with a gap line and a marker), `fetch` (`GitService::fetch_from_host`: `git fetch ssh://<alias><worktree> refs/heads/<branch>` then a local worktree), `remove_after_merge` (status --porcelain, then `git worktree remove` without --force, after an approve), the per-host disconnect setting (kv row; "pause" adds tmux `client-detached`/`client-attached` hooks that SIGSTOP/SIGCONT the pane's process group except the pane's own sh), and `resume` (a new tmux window running `claude --continue` or `codex resume --last` where the runtime declares resume Supported).
2. crates/session-manager/src/tmux_control.rs: `host_argv`/`host_command` extracted from the control-mode spawn (alias validation, refusal of words a login shell could read two ways, sh_quote).
3. crates/tervin-app/src/work.rs: `LaunchDraft.host`, `LaunchPreview.host`, the remote branch of `preview_launch`/`launch_prepared`/`prepare_launch`, Tauri commands `remote_reconnect`, `remote_fetch`, `remote_resume`, `remote_disconnect_settings`, `remote_disconnect_setting_save`, and the approve hook calling `remove_after_merge`. crates/tervin-app/src/tmux_cc.rs: replay, `CcEvent::Ended.last_heard_at`, `command`, `cut`. crates/git-service/src/lib.rs: `fetch_from_host`.
4. OUTBOUND rows in crates/tervin-app/tests/nothing_leaves_this_machine.rs and SECURITY.md; UI in ui/src (LaunchModal host picker, board card Reconnect/Fetch/Resume, Settings hosts disconnect choice); tests in crates/tervin-app/tests/task_on_host.rs against a loopback sshd fixture.

Protected surfaces touched: the agent boundary (an agent on a host is not gated by Tervin; the CLI's own prompt is the only gate there), outbound network (ssh and git fetch to a host), and IPC (new commands, the draft and preview shapes).

Questions:
- Can any input (Task title, body, criteria, spec path, branch name, repository path, alias, profile args, model name, CLI binary name) make the script or command line run something other than what the preview shows, run a second command on the host, or make ssh or git take an option the person did not write?
- Are the bytes sent at Launch exactly the bytes the preview showed? Can the window's draft choose anything that is meant to come from the app (for example the disconnect setting)?
- Is any state claim on the card (live, ended, missing, resumed) made without a report from the host's tmux on that connection?
- Can fetch, worktree removal after an approve, or resume destroy or overwrite work (here or on the host) the person did not ask to lose?
- Do the SECURITY.md and OUTBOUND rows state truthfully what each spawn reaches and carries?
- Anything else that is a real defect introduced by this diff.

Report each finding as P1/P2/P3 with file:line and a concrete input that shows it. A P1 or P2 needs a concrete input. End with GO or NO-GO.

## Part 2: independent Claude review instead, 2026-12-18 (REPAIR_REQUIRED)

The coordinator ran an independent Claude review of `7313d9f9..aaf8d722` in place of the refused Codex run: 2 P1, 5 P2, 7 P3, all introduced by part 2. Codex was not run again on this diff. The findings, verbatim:


All findings introduced by part 2. Each fix needs a test seen failing first.

- P1-1 work.rs Launches::take (~6631), remote.rs:48-50, prepare_launch: with a host set to Pause, prepare_launch puts disconnect=Pause into the prepared draft, but HostDraft.disconnect is #[serde(skip)], so the UI's draft carries Wait and take() refuses every launch ("The project or launch fields changed"). Pause tests call preview_launch directly. Test: save Pause, prepare_launch, remember, take with the UI's draft; expect success. Fix: compare with disconnect normalised, or apply the stored value after take.
- P1-2 remote.rs:911 hooks, :942 `sh -c` wrapper: dash (>=0.5.11) and bash >=5.1 exec the last command of -c, so the agent IS #{pane_pid} and `grep -vx #{pane_pid}` excludes it: Pause stops at most its children on Debian/Ubuntu. Fix: keep the wrapper alive (e.g. `; exit $?` / wait after the agent), or signal by pgid handling tmux's SIGCONT. Test under dash where available.
- P2-1 remote.rs:911: hooks have no pane_dead guard; with remain-on-exit, a reused #{pane_pid} as another group's pgid gets SIGSTOPped on detach. Guard both hooks with !pane_dead (and session_attached==0 for STOP). Test: end run, detach, no kill.
- P2-2 remote.rs:588-600: a signal death leaves #{pane_dead_status} empty (#{pane_dead_signal} set); parse falls to host_unreached, HEARD never Ended/Missing, fetch/resume refused for ever. Read pane_dead_signal; report "killed by signal N, as tmux recorded it". Test: SIGKILL the pane group, reconnect.
- P2-3 remote.rs:461/299/372/747/985: host-key compare only on Reconnect, and silently skipped when no fingerprint was recorded (HostKeyAlias, cert-authority, global known_hosts only, no ssh-keygen). One check_host_key every path calls before its first connection; with none recorded, refuse or say so on the card. Tests for fetch, resume, remove after a changed key, and None.
- P2-4 remote.rs:894: preview accepts a repo path with `'`, `\` or `!`; launch works (stdin script) but reconnect/fetch/remove refuse it via host_argv. Run host_argv over repo and worktree in preview. Test.
- P2-5 remote.rs:672-707: prompt-off refusal misses Gemini `-y`, `--approval-mode yolo`/`=yolo`; Codex `-a never`, `--ask-for-approval never`, `-c approval_policy=never`; Copilot `--allow-all-tools`. Extend table and test list.
- P3-1 work.rs:8186, remote.rs:734: host launch skips refuse_another_program_on_a_built_in and accepts an ACP bridge profile (stdio JSON-RPC, not a CLI). Refuse non own-UI CLIs in preview.
- P3-2 remote.rs:515: closing the Reconnect tab of an ended run removes the Ended report (heard.remove for any report); remove only Live. Also an Ended arriving before the HEARD insert (:623) leaves a stale "live".
- P3-3 remote.rs:789-801, 856: Resume shows no preview, does not re-apply Pause hooks on a new session, drops profile args/model, and the card claims "as it reports". Word it "started <cli> --continue on <alias>"; reuse hooks or name their absence.
- P3-4 remote.rs:395-418: remove_after_merge deletes gitignored files (.env, build output), does not check the session is dead or that the host tip equals the fetched sha. Refuse while a live pane exists; compare rev-parse HEAD with the fetched sha and name any difference. Test with an ignored file.
- P3-5 remote.rs:937: relaunching the same Task on a host fails (branch from the first launch still exists; remove never deletes it). Test: launch, send back, launch again.
- P3-6 remote.rs:75-78, host_argv: Pause fires only on client-detached; after a lid close the host keeps the client attached until sshd timeouts (hours); no ServerAliveInterval. Say so in the setting's sentence or add -o ServerAliveInterval for control-mode attaches. A never-attached session is never paused.
- P3-7 ui/src/surfaces/board/board.dom.test.tsx:1645: the out-of-reach card test asserts on a string it supplies, after removing the risky phrase; it cannot fail. Keep as a UI no-added-words test; point FR-005 in tasks.md at the Rust test.

### Resolutions

Every P1 and P2 has a test in `crates/tervin-app/tests/task_on_host.rs` that was seen failing before the fix.

- **P1-1 fixed.** `Launches::take` compares the window's draft with the setting the held draft carries, since that setting is the app's and the window's never has it. Test: `a_pause_launch_is_taken_with_the_windows_draft_which_never_carries_the_setting` (failed with "The project or launch fields changed").
- **P1-2 fixed.** The launch wrapper is `sh -c '"$@" "$(cat "$p")"; exit $?'`, so no `sh` can exec the agent in its own place; the agent is always the pane `sh`'s child. Resume runs its CLI through the same kind of `sh`. Test: `pause_stops_the_agent_where_the_hosts_sh_is_dash`, with `sh` on the host's PATH linked to `/bin/dash` (failed: no agent under the pane).
- **P2-1 fixed.** Both hooks run only when `pane_dead` is 0 (`remote::STOP_WHEN`, `remote::CONTINUE_WHEN`). Test: `the_pause_hooks_never_signal_a_dead_pane` evaluates the installed conditions on a live and on a dead pane (failed with the old, unguarded conditions).
- **P2-2 fixed.** The listing is `|`-separated and reads `#{pane_dead_signal}`; a pane killed by a signal is "ended on `<alias>` by signal `<tmux's word>`, as tmux recorded it". Test: `a_run_killed_by_a_signal_reports_the_signal_tmux_recorded` (failed: "answered the listing with").
- **P2-3 fixed.** One `check_host_key` runs before the first connection of reconnect, fetch, resume and removal after a merge, and refuses a changed key and one never recorded. A launch reads the key before it claims or sends anything, and is refused when none can be read. `host_key` now honours `HostKeyAlias` and `GlobalKnownHostsFile`. The sshd fixture writes its host key into its own `known_hosts` at start, as a host the person has reached before. Tests: `fetch_resume_and_removal_refuse_a_host_key_that_changed_or_was_never_recorded`, `a_launch_is_refused_when_no_host_key_for_the_alias_can_be_read`.
- **P2-4 fixed.** The preview runs `host_argv` over the repository and worktree paths. Test: `a_repository_path_a_host_shell_could_read_two_ways_is_refused_at_preview`.
- **P2-5 fixed.** `unprompted` also refuses `-y`, `--allow-all-tools`, `--approval-mode yolo` and `=yolo`, `-a never`, `--ask-for-approval never` and `=never`, and `-c`/`--config approval_policy=never`, quoted or not. The existing flag test lists each one.
- **P3-1 fixed.** A profile of a built-in ACP runtime is refused for a host in the preview. Test: `a_profile_that_speaks_acp_is_not_launched_on_a_host`. The resume test's ACP case went with it: such a run cannot exist now.
- **P3-2 fixed in part.** A stream ending removes only a Live report; Ended and Missing stay. The race where an Ended event arrives before the report is stored is left: closing it needs the connection's liveness from `TmuxCc` at insert time, and the cost is a stale "live" until the next Reconnect.
- **P3-3 fixed in part.** The card says "started `<cli> <words>` on `<alias>`". A session made again by a resume gets this host's pause hooks. Left: no preview before Resume, and the profile's own arguments and model are not repeated. Both need the launch's profile at resume time, which Tervin does not keep for a host run.
- **P3-4 fixed in part.** Removal refuses while any pane of the session is alive, and `status --porcelain --ignored` names ignored files and leaves the worktree. Test: `removal_after_the_merge_leaves_ignored_files_and_a_live_pane_alone`. Left: comparing the host's HEAD with the fetched commit. Removing the worktree does not delete its branch on the host, so no commit is lost; the comparison needs the fetched sha kept for the Task.
- **P3-5 left.** A relaunch of the same Task on a host fails on the existing branch. The fixes on offer (`-B`, or deleting the branch) can destroy commits not yet fetched, so it needs a decision about what a relaunch does with the first run's branch.
- **P3-6 fixed as words.** The pause sentence, in `disconnect_note` and in Settings, says that a closed lid counts only once the host notices, which can take hours, and that a session no one has attached is never paused. A client-side `ServerAliveInterval` would not make the host notice sooner.
- **P3-7 fixed as words.** T015's line in `tasks.md` says the UI test only holds that the card adds no words, and points FR-005 at the Rust tests.

## Merged with integration-97, 2026-12-22

The branch was brought up to `d57bf1c1`; what integration had gained since is respected as follows.
The independent review of this result is somebody else's.

- **No schema step.** The host columns shipped as step 14; the board is at 21.
- **#786.** `launch`, `fetch` and `resume` hold the Task, and refuse where another Tervin does.
- **Spec 013.** A merge landed by the queue goes on to the host's worktree (`remote::after_merge`),
  and an Approve of a run not fetched is refused before anything is stopped.
- **Spec 012.** A Task whose agent ran on a host is not handed on. A launch here clears the host
  columns, so a Task launched again on this Mac is not still called a host's.
- **Specs 018 and 021.** A Grill and a slice Task are refused a host.
- **Specs 002 and 032.** The repository's routing consent and the answers in the prompt are asked
  again at the press.
- **No path is NULL, not `""`.** Every path starts with an empty one, so a Task on a host would have
  owned every directory on this Mac to `knowledge::project_of`.

### Eight older gaps closed, 2026-12-22

- A launch on a host forgets what was heard of the Task's earlier run, once the new one has started.
- A Role that asks, only plans or lacks some tools, and a token limit, are refused a host (`remote::unheld`) at the
  preview and again at the press.
- A chosen effort is passed as `--effort` or `-c model_reasoning_effort=`, and refused for another CLI.
- Send back, Reject, Archive and Delete answer that a run on a host was not stopped, and with the command that
  stops it (`remote::not_stopped`). Tervin sends no kill.
- A token limit is refused for a Task whose run is on a host, by the board's own write, until a launch
  on this machine clears the host fields.
- A report from a Reconnect to an earlier run is dropped where the Task has been launched again
  (`remote::hear` compares the run's host and session). This closes no other race: P3-2's stands.
