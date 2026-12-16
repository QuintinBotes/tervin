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

`block_engine::trigger::LOOP_GUARD_PER_MINUTE = 10` (D:1449). `AppState::guard_dispatch` counts,
per trigger (a project's keyed by its project), the distinct Blocks its `run`/`start_thread`
was carried out for in the last 60 s; a repeat Block is not counted, so a build printing fifty
matching lines is one. The eleventh trips: that match carries nothing to run or start
(`trigger_fired_payload` empties both when `note_match` answers `None`), `trigger://tripped`
puts the host's sentence on the rail, and `switch_off_tripped` (on its own thread) writes an
audit row and, for a trigger from Settings, stores it `enabled = false` with `tripped = at`
through `save_triggers_over`, re-read on a conflict. `CompiledTriggers::compile` lists a
disabled trigger with `tripped` as `TriggerTrouble::LoopGuard`, so the Triggers overlay shows
it off with its sentence. A tripped trigger stays held in memory (and `match_refusal` refuses
matches noted before the trip) until a person turns it on: `put_global_in_force` re-arms only
on an off-to-on change, and `triggers_save` clears `tripped` on every enabled trigger. The
guard never writes `enabled = true`, and leaves a trigger already off untouched.
A project's trigger is held for the session; Tervin does not write `.tervin/`.
