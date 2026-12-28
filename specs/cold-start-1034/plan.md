# Plan: an agent started from the command line with Tervin closed (#1034, box 3)

**Branch**: `cold-start-1034` | **Date**: 2026-12-28 | Builds on #911 slices 1 and 2. Answers the six
points of "Part 3" in `../agents-1034/plan.md`.

## The command

`tervin agent start --profile <id> [--in <directory>] "<prompt>"`, `tervin agent list`,
`tervin agent stop <thread-id>`. `start` prints the Thread's id alone on stdout.

1. **The launch and its window.** `launch_thread` and `register_launched_thread` take `impl window::Tells`: the
   app's handle, or `Nobody`. What is stored is the same. Only a Task's checks and the end-of-Thread notice
   ask for the window, and neither can be missed here: this launch has no Task, and it says its own failure.
2. **The same program.** `holds::opened` writes down which program an opening Tervin is. The command refuses
   unless it is that one, by its resolved path, and names the other. A link on `PATH` resolves to it.
3. **Handing over at once.** `holds::quit`, unchanged, with 20 s in place of 5. An agent it cannot let go whole is
   ended, as at a quit, and the command fails with the reason. The holder is then looked at once more.
4. **Two processes, one database.** See below.
5. **What a question means.** Nothing is answered with Tervin closed, one a rule allows included. The command,
   its help and the documents say so. Nothing tells the person that a question waits.
6. **The gate.** `start-agent <profile-id>` as a `Subject::Control` rated `Starts`, read with
   `preview_subject` as `launch-task` is: only an allow that names a rule of the person's starts it. The rules
   are read strictly first (`holds::rules_now`). The two rows are written before the launch, and one that is not
   written stops it. Every refusal by the rules has its two rows. The rows hold no prompt.

## Refused before anything runs

Any runtime whose `hold` is not usable; a profile without `keep_on_quit`; a profile with a secret by a local
address; a folder outside Git; a repository that gives no worktree (`Held::only_kept`, asked before the adapter
is called); a Codex not on its app server (after its process started, before it was sent anything).

## Two processes on the workspace database

| Question | Answer, and what holds it |
|---|---|
| Is a second process on it new? | No. `tervin mcp`, `tervin route` and a second Tervin do it. WAL, five seconds' wait for a lock |
| Does the command migrate it? | Never. `Store::open_current` refuses an older, newer or absent file |
| Does the command do what opening Tervin does? | No. `AppState::for_one_launch` prunes, settles, sweeps, indexes, follows and writes no file. Several of these act on work another process may be doing |
| Does it touch the running Threads of an open Tervin? | It does not run beside one: every open Tervin shares a lock that the command takes alone |
| Tervin opens while the command starts an agent | It opens at once. `take_back` waits for the command to end, then finds the record |
| Either process dies | The kernel drops the lock. A command that dies before the hand-over ends its agent, by the holder's rule |

`a_tervin_that_opens_while_an_agent_is_being_started_loses_no_row_and_takes_it_back` runs both processes three times
over, with 800 rows written by the one that opens, and counts them.

## What ends the agent when nobody opens Tervin

24 hours after the command, busy or idle (`hold::UNATTENDED`); a restart of the Mac; `tervin agent stop`; its own
end. A finished turn does not: Codex's app server stays, idle, until one of these.

## Protected surfaces

- **IPC**: no new command. `threads_take_back` waits for a command that is starting an agent, for as long as that runs, with a notice after
  three minutes.
- **Rules engine**: the classifier rates `tervin agent …` as it rates `tervin route run`, `tervin agent list`
  excepted. Only raises.
- **Audit**: new rows, no new column. **SQLite**: no schema change, one new way to open. **Ledger seal, hooks**: none.
- **Holder protocol**: one message more, `End`, which an older holder refuses.

## After the review (`review-round1.md`)

| # | What was done |
|---|---|
| 1 | Fixed for the command: `End` keeps the output and the ending for the next opening. The window's own Stop still throws it away, as before |
| 2 | Fixed: the audit has the failure's code, the person its message |
| 3 | Fixed: `Held::misplaced` compares the worktree's repository with the one the rules were asked about |
| 4 | Fixed: the command deletes no approval |
| 5 | Fixed for an agent that is kept. For other new Threads it is as before. The reported directory is not checked |
| 6 | Fixed: the lock is taken before the file is written, and a failure is a notice |
| 7 | Fixed: no time limit on the wait |
| 8 | Fixed: a form nobody can be shown stays open, which ends the agent and is said |
| 9 | Fixed: its own code, no second audit pair, and the worktree that was kept is named |
| 10 | Fixed: what the quit saw of the agent is said |
| 11 | The sentence is fixed. The gap in the record is as before |
| 12 | Fixed: the approved rules of each folder down to the one named are read |
| 13 | As before, and written down |
| 14 | Fixed: whether it can be kept is asked first |
| 15 | Fixed in the window: the list is read again for a Thread it does not have |
| Hand-over, two details | Fixed: an unreadable record is not an ending, and only a hand-over the holder confirms by its state is one |
| P3 | Fixed: a refusal that is not logged is said, the list's three sentences, the schema check. Left: the reason the classifier gives for `tervin agent stop`, which is rated as a start |
