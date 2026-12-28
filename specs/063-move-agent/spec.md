# Feature Specification: Move a running agent to another machine

**Feature Branch**: `designs-1228` (cut from `origin/v3-p4-models` at `d7773235`)
**Created**: 2026-12-28
**Status**: Accepted. The owner accepted every recommended answer on 2026-12-28. T001 is done (`seen.md`); how it is built is in `plan.md`.
**Input**: issue #1035. It builds on spec 045 (a Task on another machine).

## In short

A person moves an agent from this Mac to a machine they reach by `ssh`, for example to close the laptop. Its
conversation and its uncommitted work go together, or nothing goes. It is never running in both places: Tervin stops
it here first, and starts it there only when everything has arrived whole.

"Move" means stop here and carry on there. It is not the same process, and a command that was running does not come
along. Once there, **Tervin cannot stop its commands or ask you about them**, and the sheet says so before you agree.

## What the owner has already decided

| When | Answer |
|---|---|
| 2026-12-27/28 | Yes, knowing that Tervin cannot stop its commands there |
| 045 T030 | No Tervin gate on the host. "Wait" is the agent's own question in its pane |
| 045 T031 | Shown in the Ledger, marked "not gated by Tervin" |
| 045 T032, T033 | The host's `tmux` keeps it alive. Tervin does not push |

## What a person sees and does

1. On a Task whose agent is resting: **Move to another machine…** While it works or waits for an answer the button is
   off and says why.
2. They choose a machine from their own `ssh` settings and the project's folder there.
3. **Check** asks that machine what it has. It is told the folder's path and nothing else. The sheet then shows, before
   any of the work or the conversation is sent:
   - The machine and its key. **"There, Tervin cannot stop its commands or ask you about them. The agent's own
     questions will wait in its pane."**
   - What goes: commits not on the machine, changed files by name, new files by name, and sizes.
   - The conversation, with its size: **"It holds everything the agent read or printed here, also any secret."** It is
     one file, and for a larger one also the folder `<id>/` beside it (`subagents/`, `tool-results/`). Both go.
   - What stays: ignored files by name (such as `.env`), any background command, and Claude Code's `file-history/`, so
     `/rewind` there cannot bring files back from before the move.
   - Checks made there: git, tmux, the same version of Claude Code, room on the disk.
4. **Move** or **Cancel**. Then each step is named: Stopping here. Packing. Sending. Checking there. Starting there.
5. The Task then says "On build-1, not gated by Tervin", with its pane. The Mac's copy stays, marked **Moved**, and
   cannot be started here.
6. If it fails before starting there: "Nothing was moved. It is stopped here, and you can carry on here."
7. If the connection is lost at the last step: "Not known whether it started on build-1." Neither side starts.
   **Reconnect** asks the machine and settles it.
8. Finished work comes back with **Fetch**, as in 045. The conversation does not come back in this version.

## What is already in the tree

| Fact | Where |
|---|---|
| A Task's launch on a host, its limits and its words | `crates/tervin-app/src/remote.rs:40`, `:45`, `:1880` |
| Refusing an agent that has its own questions turned off | `remote.rs:1260` |
| The host's key compared at reconnect | `remote.rs:864`, `:912` |
| Resume there, where `tmux` decides that nothing else runs | `remote.rs:1439` |
| A record made before sending, so a cut leaves "refused" and "not known" apart | `remote.rs:2124-2136`, `:2158`, `:2225` |
| Fetch of the work | `remote.rs:579` |
| A file made on the host with a limit, never over another | `crates/tervin-app/src/remote/picture.rs:17-23` |
| A snapshot of changed and new files, ignored ones left out | `crates/git-service/src/checkpoint.rs:110`, `:436` |
| Finding Claude Code's conversation file | `crates/agent-runtime/src/claude/mod.rs:2291` |
| Noticing that a conversation went on while it was copied | `crates/agent-runtime/src/claude/fork.rs:47` |
| Stop and wait until the process is gone | `crates/agent-runtime/src/runtime.rs:1670` |
| One question that every way to start or touch a held agent already asks | `crates/tervin-app/src/holds.rs:473` |
| The run on a host, on the board | `crates/tervin-work/src/store.rs:971` |

Claude Code's [documents](https://code.claude.com/docs/en/sessions) say that `claude --resume` takes the path of a
conversation file; that two resumes of one conversation both write to it; that background commands are not brought
back; and that the file's form changes between versions. The last is why both sides must have the same version.

## Order of work, and why

1. **Check** the host. Nothing has changed yet, and a "no" costs nothing.
2. **Write "leaving"** on this Mac. From here every start, resume, fork, prune and removal here is refused.
3. **Stop** the agent and wait until it is gone. If that is not confirmed, take the record back and stop there.
4. **Pack**: commits as a git bundle, the snapshot, the conversation file, and a list with a digest of each. If
   anything changes meanwhile, start packing again once, then give up.
5. **Send** to a new private folder there, mode 0700.
6. **Check there**: every digest, and the snapshot restored in a **new** worktree of its own. Nothing of the person's
   on that machine is touched.
7. **Start there**, in one `tmux` step that fails if that session exists.
8. **Write "moved"**, and delete the packed files on both sides.

Steps 1 to 6 can be taken back in full. Only step 7 can end in "not known".

## Requirements

- **FR-001** Claude Code only, for a Task with a worktree of its own, at rest, with nothing waiting and no command
  running. Every other agent's row says it cannot be moved and why.
- **FR-002** All or nothing: conversation, commits, changed and new files. A file that cannot be read, a submodule with
  changes, or a file over the limit refuses the move and is named.
- **FR-003** While the record says leaving, not known or moved, no path in Tervin starts that conversation here.
- **FR-004** "Not known" is ended only by an answer from the host, or by the person, who is told: "If it is running
  there, it will then be running twice."
- **FR-005** What is sent is what the sheet showed. If the work differs at packing, the sheet is shown again.
- **FR-006** It sends over a connection of its own with no agent, port or screen forwarding, and pushes to no remote.
- **FR-007** It starts there with its questions on, whatever it had here. A setting that belonged to this Mac's Tervin
  (its gate, its MCP servers, its variables) does not go, and the sheet lists what the agent will miss.
- **FR-008** Audit: the machine's name, the counts, the sizes and the end. No file names, no text.

## Failure cases

| Case | Answer | What is left |
|---|---|---|
| The network drops while sending | The host's folder is unused; the Mac takes the record back | Packed files may stay there until next contact. Named and offered for deletion |
| It drops while starting | "Not known"; neither starts | The person waits for the machine |
| The machine never comes back | FR-004. The Mac's copy is whole up to the move | Work done there is lost |
| Tervin or the Mac ends midway | The record is read at start; steps 1 to 6 are taken back | |
| Something the agent started still runs here | Stopping reports what is left; the move stops | A process that left its group is not seen |
| The person runs `claude --resume` by hand | Not prevented. The sheet says so | Two would write apart, in two copies |
| The host lies, or is somebody else's | Its key is shown and compared. Before Move it is told only the path of the folder | **Everything sent is then that machine's to read.** So is the agent's sign-in there |
| A secret is in the conversation | Said before. Tervin does not claim to have searched it | |
| The conversation names paths of this Mac | The agent is told, as its first message there, that its folder changed. The sheet shows that message | It may still try an old path |

## What it will honestly not do

- It does not move a process, its memory, or a running command.
- It does not gate or stop commands there. Closing the Mac does not stop it.
- It does not sign the agent in there. If it is not signed in, the check says so and nothing goes.
- It does not bring the conversation back yet.

## The smallest first slice

Claude Code, Mac to host, over the `ssh` test server in the tree. Up to and including "Checking there" first, which
starts nothing; then the start. **Touches protected surfaces:** IPC commands, the audit, and the board's schema, if the
record goes on the Task's row. Plan and Codex review first.

| Task | Test that holds it |
|---|---|
| T001 (done) Trial by the owner's leave, since it is a paid run: does a conversation copied to another machine and folder resume by its path? | Written in `seen.md`. If not, the work stops |
| T002 (built) The record and its refusals | `an_agent_that_is_leaving_or_moved_is_never_started_here` |
| T003 (built) Pack | `a_pack_holds_uncommitted_and_new_files_and_names_the_ignored_ones`; `a_file_that_changes_while_packing_is_never_sent_half` |
| T004 (built) Send and check there | `one_missing_piece_moves_nothing_and_the_agent_can_carry_on_here` |
| T005 (built) Start there | `an_agent_is_stopped_here_before_it_starts_there`; `a_lost_answer_starts_neither_side` |
| T006 (built) Reconnect settles it | `the_hosts_answer_settles_a_move_nobody_heard_the_end_of` |
| T007 (built) The sheet | `the_sheet_says_tervin_cannot_stop_its_commands_before_anything_is_sent` |

Tests use a stand-in for the agent and a real `sshd`, git and tmux, as 045's do.

**Success:** an agent with one commit, one changed and one new file is moved to a real other machine, continues the
conversation and sees the same three things. With the network cut at any step, it runs in at most one place.

## Questions for the owner

| # | Question | Recommended |
|---|---|---|
| Q1 | Start with Claude Code only, from the Mac to the other machine, not back? | Yes |
| Q2 | Refuse to move while it is working, waiting for your answer or running a command? | Yes |
| Q3 | Refuse if the other machine has a different version of Claude Code? | Yes |
| Q4 | If the connection drops at the last moment, start it in neither place until the other machine answers? | Yes |
| Q5 | Leave ignored files such as `.env` behind, and tell you which? | Yes |

## Not verified

- That a conversation resumes in another folder was seen once, on one Mac, by its path (`seen.md`). On another machine
  it was not tried, and Claude Code's documents do not promise it.
- That Claude Code goes on in the file it is given when that file already lies at
  `<config>/projects/<folder's name>/<id>.jsonl`, where the build puts it. Later turns were seen written as `<id>.jsonl`
  beside the file given.
- Whether a resume needs the folder `<id>/`. It is sent.
- Moving a Codex conversation was not looked into far enough to say anything.
- 045 has been seen only on the test server on this Mac, by its own words (`remote.rs:45-49`), not on a real host.
