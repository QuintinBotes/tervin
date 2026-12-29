# Small faults, 29 December

Known faults put right, one commit each. No new command, no schema step, no change to the rules
engine's policy, approvals or audit, the ledger's seal or the shell hooks.

Two existing commands refuse where they did not. Both only narrow what happens:

1. **`git_stage`** (#1041). Before anything is staged, `git ls-files -u` is asked about the paths of
   the press. One that is unmerged refuses the whole press and is named, because `git add` would
   mark it resolved. A conflict that arrives between that read and `git add` is still staged.
2. **Every step on a host that first reads this Mac's ssh config** (`host_key` and `resolve` in
   `tervin-app/src/remote.rs`). `ssh -G` and `ssh-keygen -F` have 30 seconds each, through
   `run_bounded_whole`. No answer in time is the refusal `host_config_slow`, and nothing connects.
   It is never read as "no key" and never as agreement.

`host_copy_plan` (#1012) answers with another folder to arrive in and with `mv -n` after the copy.
It refuses what it refused before.

The rest is not on a protected surface: diffs that leave the index alone, Unstage all before the
first commit, the find bar's pattern in a thread that is ended, refused calls in a handoff packet,
and one unused dependency.
