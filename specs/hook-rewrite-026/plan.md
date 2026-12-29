# A call another hook rewrote (#824, spec 026 T004 to T007), and Claude's `steer` (spec 030 T011)

## What was measured

On Claude Code 2.1.358 (`specs/026-stack/seen.md`), a second `PreToolUse` hook answered with
`updatedInput`, Claude Code ran that command, and Tervin's hook had been shown the original.
The stream carried the other hook's answer in a `hook_response`: its stdout, its exit code, the
tool's name in `hook_name` (`PreToolUse:Bash`), and no `tool_use_id`. Tervin's own hook answers
a yes with exit 0 and nothing on either stream, so a yes of Tervin's and a silent answer of
another hook look the same there.

Not known: what a hook of a kind other than `command` (prompt, http, agent) puts on the stream.

## An observation, never a gate

The stream says so after the hooks have answered, when the rewritten command is already on its
way or running. Nothing here can stop it, and nothing here says it could.

**The rewrite is not given a risk.** `command.proposed` keeps the original and its risk, which is
what was assessed. A risk badge on the rewrite would read as an assessment made before it ran, so
the sentence says "which Tervin's hook did not assess" and no classifier runs on it.

## What is said, and when

A new event, `tool.rewritten`, holds the call's id, the hook's name, what Tervin was shown, and
the rewritten command or nothing. Its summary is the whole sentence, so every surface that draws a
summary says the same thing.

| The other hook's answer | Said |
|---|---|
| `updatedInput`, and one call of that tool open | both commands |
| `updatedInput`, and two calls of that tool open | "as shown to Tervin's hook", on each |
| stdout that is not JSON, or no stdout field at all | "as shown to Tervin's hook" |
| nothing on either stream, once per call | nothing: that is Tervin's own yes |
| nothing on either stream, a second time | "as shown to Tervin's hook" |
| JSON with no `updatedInput`, or only stderr text | nothing: a hook that rewrote nothing |
| two different rewrites of one call | "as shown to Tervin's hook" |
| no call of that tool open | nothing beside the hook run |

A `hook_started` line binds its `hook_id` to the calls of that tool open at that moment, so an
answer that arrives after another call opened is still tied to its own.

After a known rewrite, `command.started`, `command.completed`, `patch.applied`, `file.read` and
`test.completed` name the rewritten input, since that is what Claude Code was told to run.

Where the permission prompt then asks Tervin about a marked call, the input it carries is what
Tervin's answer sends back, so it settles the command.

## Consumers of the recorded command

| Consumer | What it does now |
|---|---|
| Event stream, Thread panel, log feed | the new event, and later events name the rewrite |
| Block | a live Block takes the rewritten command; an unknown one keeps the original, no note |
| Ledger Run | intent is the rewrite, gate `observed`; the row's note is read from the audit record |
| Audit record | one more row, phase `observed`, tied by `call_id` |
| Ledger surface, Runs trace, trace Markdown | the note; the Markdown says it without the command outside its fence |
| `tervin ctl` runs, `tervin_recent_runs` | a fixed sentence, no command text |
| Handoff | the command record names the rewrite, or says "as shown to Tervin's hook" |
| Agent graph | the tool's tag is the rewrite's; its Command row is the sentence |
| Evidence matched by command text (circuit-breaker experiments, a finding's failing case) | a Block whose command is not known to be the one that ran is not matched |
| scf runner | sends tool names and counts only, never a command: unchanged |

A Run approved by a person on the prompt sheet with the rewritten command in view is still
`observed`: it claims less than happened, never more.

A Run is tied to its audit row by its id (`rewritten-<audit id>`, `as-shown-<audit id>`), as a
refused one already is. **No change to the ledger's seal, the rules policy, the SQLite schema or
the IPC command list.** Command text shown to a person goes through the masking other command text
goes through. Nothing new leaves this machine.

## T006

`--settings` survived `--setting-sources`, so the second branch: a test that a launch with a
profile's `--setting-sources` still carries Tervin's own hook and lists no user hook run.

## Part 2: `steer`

`steer` becomes `Partial`, and `ClaudeSession::steer` writes to stdin as `send_input` does. One
prompt was read inside a running turn on 2.1.358 and Claude Code gives no receipt, so the note
says that whether the next one is read in the turn or after it is not known. Implementing the call
is what keeps the level true: the default refuses. `turn_active` stays false for Claude Code, so
the host's dispatch and the composer's "sent into the running turn" do not switch on; the
composer's "joins" sentence must keep holding for it, which is the one interface change.

## Limits

- A Block of the not-known kind carries no words of its own: `tervin ctl` read-block and watch,
  checkpoints, a card's test command and the knowledge transcript show the command as the agent
  asked for it. Its Run, trace, Thread and handoff say so.
- A pane session followed by its transcript sees no hook answers.
- `PermissionRequest` hooks can carry an `updatedInput` too. Not measured and not covered.
- Where the other hook answers more than a second after Tervin's yes, the start is said with the
  original first; the Block and the completion are then corrected.
