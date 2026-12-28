# Plan: the Tasks of a folder on another machine, on the Board (#931, spec 057 slice 3)

**Input**: [spec 057](../057-remote-project/spec.md), whose slice 3 is one line: "The remote folder's Tasks on the
Board, on 045's launch." Written before the code. Base: slice 2.

## What spec 045 gives, and what is missing

045 launches a Task of the project open **on this Mac** on an alias and a typed path. Its card says "on `<alias>`",
"not gated by Tervin" and what that machine's `tmux` last said, with Reconnect, Fetch and Resume. The launch shows
every byte first, records the host key, and writes one Run.

Missing, for a folder that has no copy here:

1. The Board has no place for it. Every Task belongs to `project_root`, a path on this Mac, and every Task command
   asks for the open project.
2. The preview needs a Git repository here to name the commit it starts from.
3. While a shell kept on a host has focus the Board shows this Mac's project and does not say so.
4. A finished run waits in Review for a verdict, and Review reads a checkout here.

## The smallest complete piece

While a shell kept on a host (slice 1) has focus, the Board says which machine it is about and offers the Board of
that shell's folder. There a person files a Task (a title and criteria), launches it in that folder through 045's
launch, reconnects to its run, and ends it: to Review, sent back, rejected, done, or deleted.

### Choices

| # | Choice | Why |
|---|---|---|
| 1 | A folder there is one id, `host:` and a SHA-256 of the alias and the folder, in the column that holds a project. No schema step | FR-001: the path is not in it. Every existing Task command compares that column with the open project, so each refuses such a Task without a change |
| 2 | The Board is reached only through a kept shell's row, by its session. The host looks the alias and folder up; the window never sends them | A window cannot name a machine or a path. Forgotten shell: the Tasks stay stored and are drawn again when a shell is opened in the same folder of the same alias |
| 3 | Seven commands of its own in `remote/board.rs`. The commands of this Mac's Board are not given a second meaning | A command with no remote form refuses, as it did |
| 4 | The commit is what slice 2's status read reports, asked for on the press of Launch, under slice 2's yes. It is held in this process under a ticket for that press, with the yes it was asked under; the window sends the ticket and never a commit | No new script. A preview then redraws without a connection |
| 5 | The folder must be the top of its repository, on some commit. Otherwise a sentence, and nothing is sent | 045 makes its worktree in `<folder>/.git` |
| 6 | The branch's name there is shown and not stored: the Run says `HEAD` and the commit | Q7. The commit itself is what the launch sends, and 045 records it |
| 7 | The launch goes over a kept shell's connection: its own, forwarding nothing. It is refused unless what the alias resolves to, the account and the host keys are still what slice 2's sheet showed | Stricter than 045's |
| 8 | Not offered there: Specs, Roles, token limits, isolation, arenas, handoffs, Grill, checks, Proofmesh, SCF, Orbit, routing files | Each reads a folder on this Mac or holds an agent Tervin does not gate there |
| 9 | Fetch and Resume are not offered | Fetch needs a repository here. A run that ended is sent back and launched again |
| 10 | "Mark done" says that nothing was merged. It is an approval in the board's history, as every way to Done is | There is no checkout here to merge into |
| 11 | A Task of a project on this Mac that was launched in that folder stays on its own project's Board | It belongs to that project |
| 12 | Showing the Board, filing, and every step but Launch and Reconnect contact no host | FR-005 |
| 13 | An answer about a run (Review, send back, reject, done, delete) names the run its card showed, and is refused once the Task was launched again | Two windows can show one Task |
| 14 | What the host says when a launch fails is shown and not stored: the ledger and the board get Tervin's own words | Q7. 045 stores it for a Task of a project here, and still does |

Out of scope and unchanged: Rules, any line typed in a remote shell (FR-010, slice 4), and `.tervin/` there.

## Code

- `remote/board.rs`: the id, the list, filing, the read of the commit, the preview, the launch, the steps.
- `work.rs`: `preview_launch` takes "there" (id, commit, words) in place of a repository here; `Launches::take` is
  asked for a project id; `file_task` for a key's letters. `pull_request/branch.rs` skips a project that is no path.
- UI: `HostNote` on the Board; `HostBoard.tsx`; `LaunchModal` given where it launches; the read sheet of slice 2.

## Tests

Over the loopback `sshd` and real `tmux` (`task_on_host.rs`, in `support/host_board.rs`): a Task filed for a folder there is on that Board
and on no other; its row holds no path; nothing connects until Launch; the launch runs in a worktree of that folder at
the commit reported; the bytes sent are the bytes shown; a folder inside a repository, a repository with no commit,
and a changed host key are each refused with nothing made there; each way out of Review. In the window: the Board
always names the machine and folder, and an answer that comes after the pane changed is not drawn as another's.

One read-only Codex review of the built diff follows, because the commands are a protected surface.
