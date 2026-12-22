# fix-resume-hold: a continued session keeps what it was launched with (#718)

`thread_start` with a `resume_id` made a new Thread and called `runtime.resume` with no Role hold,
whatever the session had run under. Decided: rebuild the hold from the stored Thread, and refuse
where the record cannot say what it was. Nothing is continued wider.

## The routes to `runtime.resume`

1. `thread_start` -> `launch_thread` -> `start_thread_agent`, when `resume_id` is set. Unheld.
2. `thread_resume` -> `resume_thread_agent`. Held from the record, except a Role stored before its
   tools were (`ThreadRole.tools` is `None`), which was resumed unchecked.

A handoff also reaches `launch_thread`, always with no `resume_id`; a board launch only launches.

## What `thread_start` does with a `resume_id`

Before a worktree is cut (`stored_session`):

- An id that is not a session token of the runtime is refused. Claude Code and Codex also read a
  session's *name* there, which no record can be looked up by.
- The Thread is looked up by the id on its row and by every id a `thread.started` event reported
  for it, since a runtime may move a Thread to a new session (`/clear`, a fork) and the earlier one
  still opens. A UUID is matched in its one written form. A row that cannot be read is an error.
  Of several Threads on one session, those with a Role decide; where they disagree on mode, level
  or tools the session is refused.
- No row, or a session only seen in a pane: as before.
- A row with no launch record (stopped, a container, a Grill, older): refused. A Role cannot be
  ruled out there, and a Grill's or container's restrictions are in no record.
- The profile must run as the recorded one did (`execution_identity`): its arguments and account
  are part of what the session was restricted to.
- A permission mode other than the recorded one is refused rather than replaced: Tervin cannot
  order two runtimes' mode names, and running wider than asked is as wrong as wider than recorded.
- The hold is `stored_hold`, shared with `thread_resume`: level, Task (its token limit) and tools.
  A Role with no recorded tools or Task is refused, on both routes. This replaces spec 012's
  "resumed unchecked, as it ran" for `thread_resume`: such a Thread may have run in Codex's
  read-only sandbox, which its record does not say.

Then the hold is installed before `runtime.resume`, and the prompt is sent only after
`resumed_as_launched` has seen the session in its recorded mode, as an adapter may load it in
another. The new Thread is recorded with the Role and the Task, so the next continuation is held.

## Not changed

The IPC shape, the SQLite schema, the arbiter and the audit.

## The review of the built diff (`review-round1.md`), and what was done

NO-GO, ten findings. Fixed, each with a test: 1 (`thread_resume` on a Role-less Thread of a Role's
session, now refused), 2 (disagreeing records, refused), 4 (Codex `exec`), 6 (Muse's effort, which
a handoff lost too), 7 (attachments with no prompt), 9 (in part). Fixed without one: 8 (the bound is
90s, past the adapters' own 60s, and says the prompt may have been read), 10 (base merged), and a
failed start now waits for the agent to end before its hold goes.

- 3, pre-existing, stands: an ACP session launched with no mode has no mode on record, so one the
  agent loads in a wider mode of its own is not noticed. The Role's tools are still held.
- 5 is intended: the Task still names the first Thread, so the new one is not resumed as the Task's.
  Its session is continued again through `thread_start`, held.
- 9, the rest is intended: a Role's record is held to whichever runtime names its session, since
  two adapters can drive one program. An unrelated agent that issues the same id is refused.
