# Plan: feat-remainders-e-protected

Cut from `feat-remainders-e`. Spec 021 T028 (#116) and spec 026 T036, T038 (#121). Protected
because it changes the IPC command surface: two new commands and a new refusal in `launch_preview`.
No schema, Rules policy, approval, audit or shell hook changes.

## T028: a slice Task launches on Claude Code only

`preview_launch` recognises a slice Task by its body's first line (`unknot::slice_of`, as the
verdict does). Rules and the default profile choose among Claude Code's profiles. Every other
profile is drawn with "Unknot's slice confinement runs in Claude Code hooks only.", and picking one
holds Launch with it through the field an unmet lifecycle already uses, which `attempt_launch`
checks again. A setup with no Claude Code profile refuses with the same sentence. Every launch,
an arena's lanes and a handoff included, goes through `preview_launch`.

T027 (`Shared` placement and the `/unknot:apply` prompt) is not here: it waits on the owner.

## T036: Run Ponytail

- `check_sheet` answers the Claude Code profile and the fixed text sent before the change set, or
  why no check can run: no such profile, or Claude does not list Ponytail enabled.
- `check_run` takes the text the window's sheet showed and the Task it was drawn under. Under the
  verdict lock it refuses where a check of that Task is running, the profile is not the one shown,
  the Task is in the merge queue, or git does not say the path is its checkout on its branch. It
  then starts a Thread through `start_thread_agent`, placed `Shared` in that checkout. A verdict
  that releases the Task stops it first.
- Read-only means Claude Code's own `--disallowed-tools` with every edit, shell and subagent name,
  the list a Grill already passes. An MCP server's tools are not on it and go to Tervin Rules;
  only while its hook is in place, and the sheet says so. The flag is host-only: `ThreadStartRequest.read_only` is `serde(skip)`.
- No launch record is kept, so the Thread is not resumed with its tools.
- When the Thread ends, its last message goes through `tervin_work::findings::read_findings`, and
  each finding is kept a candidate under `ponytail`. Any other message is shown whole, with the
  reason. The session is then shut down.

Not `task_launch` with `purpose = "check"`, as the task was written: that claims the card, moves
it to In progress and cuts a worktree, and a Task in Review keeps the one it has.

## T038: the section

"Checks, per the stack" in Review, between Overlap and Merge queue, only where a Task holds the
open change set. The sheet shows the whole text before Run, and Run sends what was frozen.

## Tests

`task_launch.rs` `a_slice_task_is_routed_to_claude_code_alone_and_says_why`; `lane_findings.rs`
`a_lane_thread_is_read_only_and_its_last_message_is_read_into_the_one_shape` (a stand-in `claude`
over real pipes) and `a_claude_without_ponytail_enabled_starts_no_check_and_says_which_it_is`;
`review.checks.dom.test.tsx`. Registration needs an `AppHandle` and is not driven, so the event to
the window and the shutdown after the answer are read, not run. No real Claude has answered.
