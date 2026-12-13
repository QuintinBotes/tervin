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
