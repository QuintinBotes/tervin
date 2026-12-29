# Plan: a newer build of Tervin takes a held Codex back (#911, spec 056 slice 2, and T015)

**Branch**: `held-update-911` | **Date**: 2026-12-28 | **Spec**: `../056-thread-survives-window/spec.md`

## What is there

A holder is a running process of the Tervin that started it. An update replaces the file and not the
process, so the holder stays as old as it was, and everything new has to be in the app that comes back.
Slice 1 compares a digest of the two programs and refuses any difference.

The pane daemon has one number, refuses every other one at its first message and never tries to speak an
older protocol (`terminal-core/src/daemon/protocol.rs`). That is right for a supervisor a person can
restart. Here it would end the feature at each update, so this takes its number and its rule for when to
raise it, and adds that a newer build speaks the older one.

## What two builds rely on

There are three forms, each with an owner and a rule.

| Form | Where | Rule |
|---|---|---|
| **Look and Stop**: `Hello`, `Stop`, and the fields of `Welcome`, `Exited`, `Refused` | socket | Frozen. They gain fields only, and an unknown field is ignored. Every build can look at and end any holder |
| **Going on with it**: `Left`, `Take`, `Write`, `Done`, `Detach`, output | socket | `hold::PROTOCOL`, now 2. Any new or changed message raises it. The app says which one it speaks, and it is the holder's |
| **What was left with the agent**: the adapter's state and the host's | the holder's memory | `hold::STATE`, 1. It is in `Welcome`, and `Left` says the state itself, so an app has read it before it takes anything |
| **The record** | `holds/<thread>.json` | The fields without a default are frozen. `holder` and `agent` have three fields and never another. A new field beside them has a default. What a build does not know it keeps when it writes the file again |

| Met | What happens |
|---|---|
| An unknown field in `Welcome` or in the record | Ignored in the first, kept in the second |
| An unknown field in the state, at any depth | The agent is not gone on with. The state is written out again after it was read, and anything missing from that, a `null` included, is refused by name. The agent was never taken, so its time alone, what it printed and its owners are as they were |
| An unknown message to the holder | Refused with a sentence, as in slice 1. The agent goes on |
| An unknown message from the holder | Cannot come from one whose number is known. If it does the connection ends, as in slice 1, which ends the agent |
| An older holder (protocol 1) | "Held by another build of Tervin, an older one, which gives an agent back to itself alone." Stop works |
| An older holder (2 and later) | Gone on with, spoken to in its own protocol |
| A newer holder, or a newer state in any holder | "Held by another build of Tervin, in a form this one does not know." Stop works |
| A `Take` in another protocol than the holder's | Refused by the holder too, which is what a slice 1 app would meet |
| A `Take` after another Tervin had the agent since it was looked at | Refused by the holder: it names how often the agent had been taken, so what was read is what is taken |
| A take-back that fails | The holder is asked again. Only one that still answers, taken by nobody since, is said to have its agent "as it was" |

The state is not frozen, it is checked. A new field with a default is read by newer builds and refused by
older ones with no number to remember. A field that changes its meaning or goes needs `STATE` raised.
`tests/fixtures/held_state_1.json` is a whole state of today, read by the real take-back in a test, so a
change to `Block`, `TervinEvent` or anything else inside it that would strand a running agent fails there.

Asking what was left (`Left`) needs what a `Take` needs, is not counted, and shows what the agent was in the middle of
to a program that got past the check. One that did could take the agent, which shows it the same.

## Who is on the other end

- **The holder's check does not change**: only the program at the path it was given, not descended from
  the agent. An update puts the new build at that path. A Tervin anywhere else is refused everything, so
  the app says so without asking, and names the path. Nothing is widened for a build that is not there.
- **The app's check of the holder** compared the program's path, which an update takes away (next section).
  Until a holder is in the record its path is still compared. After that it is told by the process id and
  start time in the record, read on the same connection. What that gives up: a program that can write the
  data folder could name a process of its own. It could already write the history there.

## What macOS does to a holder whose program was replaced

Observed on macOS 27 (Darwin 27.3.0, Apple silicon) on 2026-12-28 with a copied debug build in a bundle-shaped
folder, linker-signed only, a shell script as the agent, and another process connecting after each step.

| What was done to the program | The holder, its agent and its socket | The path the kernel names for it |
|---|---|---|
| Its bundle moved aside | Go on; a new connection works | The new place |
| A new bundle put there | The same | Still the moved one |
| The moved one deleted | The same; the agent was taken over, had printed on without a gap, and was stopped | None: `ENOENT` |
| Deleted without moving, then a new one put there | The same | None, then the path again |
| Another build renamed over the file | The same | The same path |
| Another build written into the same file | The same, for the four seconds it was watched | The same path |

So the process survives and its identity by path does not. Slice 1 would have called a moved holder "not Tervin", and one
whose file was deleted one it "could not tell" about: `Process::now` read the path beside the start time, and
no longer does. The same was true of an agent whose own program was updated.

**Not observed**: a signed or notarised bundle, a downloaded one under quarantine or translocation, a real update in
`/Applications`, a hardened runtime, and a long run after the file was written over, where a page not yet read could
come from the new file.

## What is not done

**Slice 4, a crash that loses and repeats nothing.** There is no sound design yet, and these stand in its way:

1. A crash leaves no state. The adapter's and the host's parts are written once, at the quit, after everything
   settled. Going on from a crash needs them saved with each handled line, or a replay from an earlier state.
2. A replay makes new events. Their ids, and a Block's without a call, are random at the time of reading, so a
   repeated line cannot be told from a new one. They would have to come from the byte the line started at.
3. One line becomes an event, a Block, a Run, a state, a notice and Task evidence, written separately. A cursor is
   true only if it is stored in one transaction with all of them, in two databases.
4. An answer can be in the agent's pipe while neither its row nor the holder's `Wrote` was seen. Asking again would
   ask about something that has run.
5. The holder ends an agent whose owner goes without a word, which is also what stops one after a window that hung.

1 and 2 come first and need no schema. The rest does.

## Protected surfaces

IPC: no new command. The standings are the same; `other_build` has new sentences. Approvals: none changed;
a request is asked again by the path slice 1 built. SQLite, ledger seal, hooks, pane daemon: none.
