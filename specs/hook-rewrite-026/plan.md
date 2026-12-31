# A call another hook rewrote (#824, spec 026 T004 to T007), and Claude's `steer` (spec 030 T011)

## What was measured

On Claude Code 2.1.358 (`specs/026-stack/seen.md`), a second `PreToolUse` hook answered with
`updatedInput`, Claude Code ran that command, and Tervin's hook had been shown the original.
The stream carried the other hook's answer in a `hook_response`: its stdout, its exit code, the
tool's name in `hook_name` (`PreToolUse:Bash`), and no `tool_use_id`. Tervin's own hook answers
a yes with exit 0 and nothing on either stream, so a yes of Tervin's and a silent answer of
another hook look the same there.

An http hook puts its body in the same stdout, and a changed call's result says `input_changed`
beside its id (measured later the same day; `seen.md`). Not known: prompt and agent hooks.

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
| nothing on either stream | nothing: Tervin's own yes, or a hook that kept the input |
| the call's result says `input_changed`, and no answer above did | "as shown to Tervin's hook" |
| JSON with no `updatedInput`, or only stderr text | nothing: a hook that rewrote nothing |
| two different rewrites of one call | "as shown to Tervin's hook" |
| no call of that tool open | nothing beside the hook run |

A `hook_started` line binds its `hook_id` to the calls of that tool open at that moment, so an
answer that arrives after another call opened is still tied to its own.

A command another hook answered on keeps the agent's words in every record, with Tervin's own words
after it: "(as the agent asked for it; another hook rewrote it)", or "may have rewritten it"
(`tervin_core::events::as_asked`). The words are part of the command, so nothing that stores, shows
or matches it can lose them, and no evidence, history or gate is read off a command that did not
run. **What the hook put in its place is in the event, the audit row's detail and the notes drawn
from them, and nowhere else**, so no reader outside the window gets a text it did not get before. A
file call is different: `patch.applied` and `file.read` take the rewrite's path, because that is the
file that changed.

Where the permission prompt asks Tervin about a marked call, the input it carries is what Tervin's
answer sends back, so it settles the call, and no later hook answer is read as about it.

This is the design after the review ([review-round1.md](review-round1.md)). The first build put the
rewrite in the command's place, and looked up elsewhere that it was one.

## Consumers of the recorded command

| Consumer | What it does now |
|---|---|
| Thread panel, log feed | the new event's sentence, covered as other secrets are; later events carry the words |
| Block, and `tervin ctl` read-block and watch, checkpoints, knowledge, a card's test command | the command with the words; a Block whose start was already said is corrected |
| Ledger Run | intent with the words, gate `observed` read off them; its id names the audit row |
| Audit record | one more row, phase `observed`, tied by `call_id`, with both commands |
| Ledger surface, Runs trace | the audit row's sentence under the intent; the row is not offered to type at a prompt |
| Trace Markdown and in-toto copy, a Thread's Markdown export | a person's own copy: the sentence with both commands is in it |
| `tervin ctl` runs and read-thread, `tervin_recent_runs` | the words, never the rewrite |
| Handoff | the command and its tests with the words |
| Agent graph | the tool's name for its tag, not the command's first word; the inspector says it |
| Criterion evidence, findings, circuit-breaker experiments, Warden steps, command history | a command with the words is not matched; for a criterion it is a run whose results are not known, so an older pass does not stand for it |
| scf runner | sends names and counts, never a command; such a call is sent as not gated |

A Run approved by a person on the prompt sheet with the rewritten command in view is still
`observed`: it claims less than happened, never more.

A Run is tied to its audit row by its id (`rewritten-<audit id>`), as a refused one already is. **No
change to the ledger's seal, the rules policy, the SQLite schema or the IPC command list.**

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

- A pane session followed by its transcript sees no hook answers.
- `PermissionRequest` hooks can carry an `updatedInput` too. Not measured and not covered.
- Where the other hook answers more than a second after Tervin's yes, the start is said without the
  words; the Block and the completion then have them.
- Evidence from a run RTK rewrote (`cargo test` to `rtk cargo test`) no longer counts for a
  criterion, since Tervin cannot say its runner was the one named.
- A file call whose rewrite is not known is recorded under the path the agent asked for.
