# fix-security-19

Two changes on protected surfaces (the agent boundary's disclosure table; the IPC command
surface and the audit), reviewed once as a built diff (owner, 2026-12-10).

## #701: a runtime's own words that can echo the prompt

`disclosure::payload_row` served three fields a runtime fills from its own text verbatim to a
reader outside (`tervin ctl read-thread`, the MCP server):

- `ThreadFailed.reason`: a Codex app-server turn that fails echoes the prompt, Role
  instructions included. Now withheld under `prompt_text`, as `user.prompted` is;
  `recoverable` stays served.
- `PermissionDenied.reason` where the authority is `provider_native`: a Claude hook's
  stderr (a `UserPromptSubmit` hook can quote the prompt), a Codex hook's message, Codex's
  auto-review rationale. Withheld under `prompt_text`. Tervin's own reasons stay served.
- `RuntimeUnclassified.source_type`: Codex appends the first 200 characters of the raw
  item after " · ". Only the part before it is served.

Checked and left as they were: `PermissionRequested/Granted/Denied.action` (the approval
sheet's own text, served on purpose and by `list-approvals` too); `DiagnosticDetected.message`
(the compiler's sentence, parsed from what a command printed; not prompt text, but
`read-block` withholds the same messages; listed for the coordinator); `QuestionClosed.outcome`,
`SubagentProgress.subagent_type`, `TestStarted.suite` (short runtime vocabulary). Fields
already withheld or never served: `ToolRequested.input_summary`, `ToolCompleted.output_summary`,
`ContextAttached.description`, `SubagentProgress.description`, `CommandOutput.excerpt`,
`ThreadStarted.task_title` (the event's; the Thread row's title is served by design).

## Spec 016 T073-T075: the trigger loop guard

`block_engine::trigger::LOOP_GUARD_PER_MINUTE = 10` (D:1449). Counted where the action is
carried out, not where `TriggerFired` is handled (review round 1, P1: the renderer holds most
matches back, so counting matches tripped ordinary triggers and let waiting Blocks through):
`commands::match_acts` in `pty_write` (one write per command) and before the launch in
`start_thread_agent` calls `AppState::count_match_action`, which runs `guard_dispatch` per
trigger (a project's keyed by its project) over the last 60 s. The eleventh trips: it is refused
as `trigger_withheld` with the guard's sentence, which the step runner and the Thread launcher
already say in the rail; `switch_off_tripped` writes an audit row and, for a trigger from
Settings, stores it `enabled = false` with `tripped = at` through `save_triggers_over`, re-read
on a conflict and abandoned if a person turned it on meanwhile. `CompiledTriggers::compile`
lists a disabled trigger with `tripped` as `TriggerTrouble::LoopGuard`, so the Triggers overlay
shows it off with its sentence. A tripped trigger stays held in memory (`match_refusal` refuses
its matches too) until a person turns it on: `set_global_triggers`, which every path that
replaces the user's set goes through, re-arms only on an off-to-on change, and `triggers_save`
clears `tripped` on every enabled trigger. The guard never writes `enabled = true`, and leaves a
trigger already off untouched. A project's trigger is held for the session; Tervin does not
write `.tervin/`.
