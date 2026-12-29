# Plan: move an agent to another machine (#1035)

Spec: `spec.md`, accepted 2026-12-28. Trial: `seen.md`. It builds on spec 045 (`crates/tervin-app/src/remote.rs`).

**The rule above the others:** the agent never runs in two places and is never lost. One missing piece moves nothing,
and the agent can carry on here. A lost answer starts neither side, and the host's own answer settles it later.

## Where things go

| What | Where |
|---|---|
| The record, the check, the sheet, the steps, the settling, the three commands | `crates/tervin-app/src/remote/moving.rs` (new) |
| Reading the work and the conversation, and packing them | `crates/tervin-app/src/remote/moving/pack.rs` (new) |
| What git is asked: changed, new, removed, ignored, commits the host lacks, a bundle | `crates/git-service/src/carry.rs` (new) |
| Refusing a start, a resume, a prune and a removal here | `crates/tervin-app/src/holds.rs`, which every such path already asks |
| The Task going to its run there, and back, in one write each | `crates/tervin-work/src/store.rs`, two functions, **no schema step** |
| Whether a background command runs, the agent's process, its conversation's file | `crates/agent-runtime` |
| The sheet | `ui/src/surfaces/board/MoveAgent.tsx` |

## The record: a file, and no schema step

One file a moved Thread, `<data dir>/moves/<thread>.json`, readable by its owner alone, written whole or not at all, as
`holds/` is. `holding`, `threads` and `refuse_forget` are asked in places that have no store, and an older Tervin could
not read a new column's meaning. **A record that cannot be read refuses**, for the Thread its file is named after.

| State | Written | Means here |
|---|---|---|
| `leaving` | before the agent is stopped | nothing starts, resumes, forks, prunes or removes it. Found at a start with nobody at work on it, it is taken back: nothing can have started there |
| `starting` | before the host is sent what starts it | the same, and shown as "Not known whether it started". Never taken back by a start of Tervin |
| `moved` | once the host said it started | the Mac's copy is kept, marked Moved, and never started here |
| `ending` | where the agent was stopped, nothing was moved, and something it started still runs | it is not moved again until that is gone, and not started here while its own process runs |

It also holds the agent's process and what it started, with their start times, until all of it was seen gone.

## The Task

The run there gets a Thread id and a branch name of its own (`<branch>-moved-<tail>`), so that Fetch has a free branch
and a free worktree here. The Task then is what a launch on a host makes it: that Thread, no worktree here, a remote run.
Reconnect, Fetch, Resume, the verdict and the removal of the host's worktree work as they do for 045.
`move_to_host` and `move_back` each are one transaction that names the Thread it takes the Task from, so either changes
nothing where something else has the Task by then.

## The steps

1. **Check** (a press, before the sheet): one read-only script. It is told the folder. It answers with the tools, the
   version of Claude Code, whether that is signed in, the room, the folder's real path, and the commits its branches name.
2. **The sheet** says what goes, what stays, the checks and the first message. **Move** hands it back. All of it is read
   again, there too, and a difference shows the sheet again with nothing done.
3. Write `leaving`. Stop the agent, wait until its process is gone, and look for what it started. Something left:
   the record is taken back and the move stops.
4. **Pack** into a private folder here: each file is copied, the digest is of the copy, and then the originals are read
   again. A difference packs once more, then gives up. What the sheet showed must be what was packed. The conversation
   may only have grown, and not by a message.
5. **Send**: one file into a new folder, 0700, in the repository's own `.git` there.
6. **Check there**: the digest of the whole, then of each file; the commits; a new worktree; the files in it, checked
   again in place; the conversation at `<config>/projects/<folder's name>/<id>.jsonl`, never over a file.
7. Write `starting`, then put the Task on its run there. Then **start**: `mkdir <folder>/started` and one
   `tmux new-session`. A name exists once, so whoever makes `started` decides: the start, or a later "it did not start".
8. Write `moved`. Delete the packed files on both sides.

Anything that fails before 7 is undone on both sides. What could not be deleted there is named, and
the next move to that machine deletes it: only where the folder has this move's own mark, and only what is still as it was
made, because a person may have found it and gone on in it.

## A lost answer

**Reconnect** first asks for the folder. If it can make `started` itself, no start came before it and none can come
after it: the move is taken back and the agent can carry on here. A session, or the mark the start leaves behind, says
moved. The start says "failed" only where tmux itself says it has no such session. `started` alone, with neither, is still not known. "Carry on here anyway" is the person's own word (FR-004).

## What crosses

The script of step 1, one packed file, the script of step 6, the script of step 7. Each over a connection of its own
with no agent, port or screen forwarding, to a host key this machine knows, which is compared again before each step.
Audit rows hold the machine, counts, sizes and the end.

## Not built

Moving back; an agent other than Claude Code; a Task in Review; stopping a send halfway; a separate button that deletes
leftovers.

## Tests

The spec's table. `crates/tervin-app/tests/move_agent.rs` runs against a real `sshd` (`SshdFixture`), git and tmux, with
**a stand-in for `claude`** that reads and writes conversation files where Claude Code keeps them. No agent is run.
