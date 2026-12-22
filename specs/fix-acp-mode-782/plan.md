# fix-acp-mode-782: a session launched with no mode named keeps the one its agent reported (#782)

An ACP agent chooses its own mode when none is named, and says which in its answer to `session/new`.
Tervin did not record it, so the same session loaded in another mode was continued with nothing said.

## What is recorded

`LaunchRecord.reported_mode`: the mode the agent itself said it was in when the session opened.
Beside `permission_mode`, never in it, since that one is what a person or a profile asked for. A
JSON field on the Thread's row with a default, so no schema step. Only ACP fills it.

- **A mode the agent changes itself** (`current_mode_update`) is an event on the timeline and moves
  neither field. Nobody at Tervin chose it, and recording it would let an agent that widened itself
  be put back there by the next resume. The cost: a session whose agent left `plan` by itself is
  resumed in `plan`.
- **A mode a person sets** is recorded as the one the adapter accepted. It was the session's mode as
  read at the write, which could be the agent's own next one, and for Codex was the sandbox still in
  force rather than the one just accepted.

## What a continue or a resume does

`resumed_as_launched`, on both routes and before any prompt: the mode asked for, else the one
reported. Already in it: nothing is sent. In another, or the agent says none: Tervin sets the
recorded one. A refusal, or an agent that accepts it and says it is in another, stops the session.
Modes are only ever compared for equality.

- **Nothing on record, and the agent reports a mode** (a session from before this, or an agent that
  reported none before): continued, with a notice that its mode was not checked. Refusing would
  strand every ACP session on disk. The new Thread records what the agent reported, so the next
  continuation is held to that.
- **The agent reports no mode, and none is on record:** nothing to compare. Continued.
- **The mode reported was a bypass**, by its id or its name: kept as an observation and never set.
  The session goes on only where the agent loads it in that mode itself.
- **Two Threads of one session that reported different modes, with none asked for:** refused as
  ambiguous, as two that asked for different ones already are.

## The other adapters

Claude Code is always started with `--permission-mode` (`auto` where none was named), Codex with a
`sandbox` (`workspace-write`) and Muse with an `approvalMode` (`promptUnmatched`), on a launch and a
resume alike. None has this gap.

## Not changed

The IPC shape (the notice travels in `attachment_notices`, which already carries other notices), the
SQLite schema, the arbiter and the audit.

## The review of the built diff (`review-round1.md`), and what was done

NO-GO, seven findings. Fixed, each with a test unless said:

- 1: the mode is taken from the opening answer alone, never an update ahead of it.
- 2: read again after the agent accepts, on the last step before the prompt. One that says it moved
  on after that read is not caught: ACP has no message that says an agent is done reporting.
- 3: `thread_resume` finds the mode on another Thread of the session, as `thread_start` did.
- 4: a mode excluded by its name is marked on the record and never set.
- 6: the notice reads what the agent last reported. No test of its own.
- 7: the sentence this change wrote no longer says the session was stopped, a refused mode is
  "on record", and the window says no prompt was sent. Codex's older sentence stands.

Not changed: 5, there before. An asked-for mode is set by the adapter and, where that failed, once
more by the host. The session still goes on only in that mode.
