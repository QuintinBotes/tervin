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
Thread's drive all come from `ground_for` or `ground_at`. Pull request and partner lines stand in
the open project itself, not in a worktree of it.

## #920: a workflow, notebook or trigger step

The host already decides a step for where its pane stands (`line_place`), and the pane can move
before the write.

1. **The check is the host's, at the write.** The host reads the pane's directory out of the
   shell's marks and the window's copy follows it. A dispatch already keeps the directory it was
   decided for; it now keeps the host too. `pty_write` with a dispatch id compares both with the
   pane's, immediately before the bytes go, and refuses with a sentence the run ends on. `tervin
   ctl` has had the same check since #630.
2. `BlockBuilder::standing` is the pane's host and directory only while its own shell is at a prompt
   it has started since its last command. While a command runs, before the first prompt seen, or
   where another machine's unsigned report is the last word, it is `None`: refused, and said.
3. `rules_evaluate` waits up to two seconds for that before it decides a step, and refuses without
   asking anyone where it does not come. A command's end is reported before its shell's new
   directory, so a step after a `cd` would otherwise be decided for the old one.

**What changes for a person.** A step for a pane that is running a command is refused rather than
typed ahead, and a pane taken over after a restart takes a step only after its next prompt.

**What is left.** The directory is the one the shell last reported. A person's own Return in the
instant between the check and the write still wins that race, as it does on the control socket.

**Not changed.** The schema, the hooks, the command surface, what a person approves.
