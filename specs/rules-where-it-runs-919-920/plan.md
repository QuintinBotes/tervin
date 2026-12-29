# Plan: a line is decided for the place it runs in (#919, #920)

**Surface**: what a check and a workflow step put to Tervin Rules, and `pty_write` (protected).
One Codex review, of the built diff of both.

## #919: a Task's check in its worktree

`gates.rs` named the worktree and the project to the rules and left `Ground::repository` empty, so
nothing mapped the worktree to its project, and it never read that project's file.

1. `allowed` sets `ground.repository` to the top of the repository `task.project_root` is in, which
   may be above the project, then calls `project_rules::meet`, as `AppState::ground_for` does. A
   merge queue's check takes the same path; it only has no Thread.
2. `meet` takes the engine and the recorder, all it used of `AppState`, because a check's `Host` has
   both and no `AppState`.

Every other ground was read: the agent's, a line's, a preview's, a sidecar's, the socket's and a
Thread's drive all come from `ground_for` or `ground_at`. A pull request's lines stand in the open
project itself. A partner run is put to the rules for the open project and starts in the Task's
checkout: found by the review, not changed here.

3. A project directory that is a link to another directory of the worktree is refused, as one that
   leads out of it was: the check would run where the project's rules do not speak.

## #920: a workflow, notebook or trigger step

The host already decides a step for where its pane stands (`line_place`), and the pane can move
before the write.

1. **The check is the host's, at the write.** The host reads the pane's directory out of the
   shell's marks and the window's copy follows it. A dispatch already keeps the directory it was
   decided for; it now keeps the host too. `pty_write` with a dispatch id compares both with the
   pane's, immediately before the bytes go, and refuses with a sentence the run ends on. `tervin
   ctl` has compared its pane's last reported place since #630.
2. `BlockBuilder::standing` is the pane's host and directory only while its own shell is at a prompt
   it reported its directory on the way to, with no command seen since. While a command runs, before
   the first prompt seen, at a prompt that came without a report, or where another machine's unsigned
   report is the last word, it is `None`: refused, and said.
3. `rules_evaluate` waits up to fifteen seconds for that before it decides a step, and refuses
   without asking anyone where it does not come, or at once where a command is running. A command's
   end is reported before its shell's new directory, so a step after a `cd` would otherwise be
   decided for the old one.
4. The runner writes no step that came without a dispatch id: the host would take it for typing.

**What changes for a person.** A step for a pane that is running a command is refused rather than
typed ahead, and a pane taken over after a restart takes a step only after its next prompt.

**What is left.** The directory is the one the shell reported. Not seen: a person's own Return in the
instant between the check and the write; a bash `PROMPT_COMMAND`, or a prompt function, that moves the
shell after the hook reported; and a command still running in PowerShell, whose hook marks one only
once it has ended. Closing the last two needs a change to the hooks.

**Not changed.** The schema, the hooks, the command surface, what a person approves.

**Review.** One round, NO-GO (`review-round1.md`). Fixed: 2, 4 (in the runner), 5, 9, 10, 12 and the
endless wait in the test. Not changed: 11, because the check has to be under the dispatch order to be
the last thing before the write, and the lock it waits for is held for one chunk of output. 1, 3, 6,
7, 8 and 13 were there before and are in the hand-back. 1 and 3 are limits of #920 and are in the docs.
