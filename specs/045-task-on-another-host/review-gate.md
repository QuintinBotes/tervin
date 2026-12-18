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
