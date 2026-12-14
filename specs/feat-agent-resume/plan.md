# Plan: a Thread Tervin launched survives a restart (spec 055 US5, as the owner reworded it)

Owner, 2026-12-13: agents are first-class citizens. After Tervin restarts, a Thread it launched
(Claude Code, Codex, ACP) is listed with what it was doing and can be resumed with its runtime's
own resume, in its own worktree, under the same Role, permission level and token limit. Nothing
resumes on its own: the person presses Resume. Where a runtime cannot resume, the row says so.

This replaces D2's "automatically" (spec.md) with a press. That removes round 2's P1 (a turn
started before anyone typed, by an automatic launch): a press is the person starting the agent,
the same consent `thread_start` already has. Every other IPC finding (I1 to I7) is answered
below.

## What is recorded at launch (FR-010's replacement)

`Thread.launch: Option<LaunchRecord>` in `tervin-core`, `serde(default)`, in the `threads.json`
column. No schema change: the row is JSON and `resume_id` already has its column.

`LaunchRecord { profile_id, model, effort, permission_mode, project, repo, tier, task_id, port }`
- `permission_mode` is the mode the adapter was started with, `None` where none was passed, so a
  resume passes exactly what the launch passed (I3: no literal `default` substituted).
- Written by `register_launched_thread` for both launch paths (composer and Board).
- A container or gVisor launch records nothing (I1): it is listed, and the row says it cannot be
  resumed on the host.

`resume_id` is written to the row (column and JSON) by the drain, from `thread.started`, only when
it is a short token (`[A-Za-z0-9._-]{1,128}`, not starting with `-`), because it becomes argv.

`thread_set_permission_mode` writes the new mode into the record only after the adapter accepted
it; the Claude adapter now treats a `control_response` of subtype `error` as a refusal (I3).

`thread_stop` clears the record after the session is stopped, so a Thread the person stopped is
not offered again (I6). `thread_rename` becomes a targeted `json_set` of the title, so it cannot
write back a record Stop cleared (I6's race).

## `thread_resume(thread_id)` (new IPC command)

Held under `state.verdicts`, as `thread_stop` and the verdicts are, so a stop, a verdict or a
second press is ordered before or after it, never between (I6, round 1 P2). Checks, each a
plain sentence:
1. Not already running in this window.
2. The row exists and has a launch record; else "Tervin did not record how this Thread was
   launched (it was started before Tervin kept that, or from a pane, or in a container), so it
   cannot resume it."
3. A session id; else "<runtime> reported no session id for this Thread, so there is nothing to
   resume." (ACP without `loadSession` reports none.)
4. The exact profile, by id, still exists and is for the same runtime (I4: no default
   substituted); then `resolve_launch`'s own checks (secrets, built-in binary, model, effort).
5. The runtime's `resume` capability is not `unsupported`.
6. Placement: an isolated Thread's worktree directory exists, git still lists it on the recorded
   branch in the recorded repository, and the recorded `cwd` resolves inside it (I5). A shared
   Thread's directory exists. Its grant is registered again as at launch.
7. A Task's Thread: the Task exists, is not archived, Done or Cancelled, and still names this
   Thread (I6: a Send back that cleared it refuses the resume). The Thread is held to its Role's
   level and its Task's token limit (`hold_to`) before the agent exists, as `task_launch` does.

Then `runtime.resume(id, config)` with `prompt: None`, the same Thread id, the recorded model,
effort, mode, project, port and the profile's environment and binary. The stored row is kept
(its title, timeline and counts) and set to `starting`; the window is told through
`thread://launched`. On a failed resume the hold is released and the row is unchanged.

## Not claimed (said on the row and in the notice)

- Tervin sends the agent nothing; what the runtime does on resume (a `SessionStart` hook, a
  deferred tool) is the runtime's.
- The turn in flight when Tervin closed is not continued by Tervin.
- Codex app-server's fork-on-mismatch (I5) and the `exec` fallback (I4) are the adapter's, as at
  launch.

## The review and what was done (review-round1.md, NO-GO at `7003b8a1`)

Fixed, each with a test in `crates/tervin-app/tests/thread_resume.rs` unless named:
- P1 profile changed to another account or program: the record keeps a digest of the profile's
  runtime, program, arguments, environment and secret values (`execution_identity`); a change
  refuses. One profile read serves both the checks and the launch.
  (`a_thread_whose_profile_now_runs_as_someone_else_is_not_resumed`)
- P1 a replacement checkout at the worktree's path: asked from inside it (`is_checkout_of` the
  recorded repository, current branch the recorded one). A shared Thread records the commit it ran
  on, and a directory that does not hold it is another checkout.
  (`a_different_checkout_put_where_the_worktree_was_is_not_resumed`,
  `a_shared_thread_is_not_resumed_in_another_checkout_at_its_path`)
- P1 a session id read as a name: Claude Code and Codex ids are kept only as the UUID they issue;
  an ACP id, which goes back in JSON, is kept as sent (also the P2 about `urn:` ids).
  (`a_cli_session_id_is_kept_only_as_the_uuid_it_issues_and_an_acp_id_as_sent`)
- P1 two agents on one Thread, same process: a Thread observed in a pane is refused. (No test: it
  needs a pane observation.) Two Tervin processes on one database stay unsupported (055 T039).
- P1 Task deleted, or Thread forgotten, during a resume: `task_delete`, `thread_forget` and
  `threads_forget_all` take the verdict lock the resume holds. (No race test.)
- P1 raw bodies overwritten: a resumed Thread's raw pointers carry a per-resume suffix. (No test:
  it is in the drain, which needs an `AppHandle`.)
- P1 Codex `exec` fallback and P1 ACP mode refused: after the resume the session must be in the
  recorded mode, or accept it when asked again, and a Codex resume on `exec` it did not launch on
  is refused; either stops the agent. (`a_resume_whose_mode_the_agent_refuses_is_stopped_and_refused`)
- P1 a stale mode on disk: the session's mode as it is at the write, one write at a time; a failed
  write clears the record rather than leaving an older mode.
- P1 registration undoing Forget or Rename: a resume sets the state in place and refuses a row
  gone meanwhile; it no longer writes the row read before the await.
- P2 Codex tokens counted twice: a token-limited Codex Task is refused with the reason.
- P2 Stop half done: the record is cleared before the stop, and a failure is logged, not returned.
- P2 Resume offered after a Stop: the stop outcome takes it away
  (`no_longer_offers_resume_once_the_thread_was_stopped`); the tooltip no longer promises a
  worktree to a shared Thread.
- P2 success claimed early: the notice says Tervin started it with its saved session and sent
  nothing, and that whether the runtime took it back shows when it answers.
- P2 history: after a resume the stored timeline is read and merged under the live one.
- P3 hold left after a failed resume: released. (`a_failed_resume_leaves_no_hold_on_its_task`)

Not fixed: ACP agents that replay old tool calls during `session/load` put them on the timeline
again with fresh ids (the adapter's load replay, 055 I2/T034). Archived Tasks are still offered in
the Deck and refused by the host on the press.
