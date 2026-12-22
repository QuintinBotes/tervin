# Review, round 1

One read-only Codex review (`gpt-6.3-astra`, high) of `9a3c7bf5` and `25bd8b2f`, 2026-12-22.
Verdict: fix first. 2 P1, 8 P2, 4 P3. The fixes are in the commit that adds this file; there is no
second review.

| # | Finding | From | Done |
| --- | --- | --- | --- |
| 1 | A slice can be handed to a partner to implement, and to Orbit | before | Partner: refused, `an_unknot_slice_is_not_handed_to_a_partner_to_implement`. Orbit stands |
| 2 | A check starts in another repository at the Task's path | introduced | Fixed: git's own answer and the branch, `a_check_starts_only_in_the_tasks_own_checkout_and_under_the_profile_that_was_shown` |
| 3 | A resume does not ask whether the Task is a slice | before | Stands |
| 4 | A body edited to a slice after the claim, while the launch prepares | before | Stands |
| 5 | The sheet promises MCP calls reach Rules; without a hook they do not | introduced | Fixed: the sheet and the prompt say only what is withheld, and that Rules needs its hook |
| 6 | The profile, and the plugin list, are not bound to the sheet | introduced | Fixed for the profile: its identity is held, same test as 2. The sheet says the plugin list is `claude`'s own and that the profile's arguments go too |
| 7 | A verdict removes the checkout under a running check | introduced | Fixed: started under the verdict lock, refused in the merge queue, stopped by a releasing verdict, `one_check_of_a_task_runs_at_a_time_and_a_reject_stops_it_and_keeps_nothing`. The queue refusal has no test |
| 8 | A check whose record was not saved is said not to have started | introduced | Fixed, `a_check_that_started_without_its_record_is_said_to_be_running_and_offers_no_second_run` |
| 9 | A process that exits straight after its result can lose it to the reaper | before, newly relied on | Stands: Claude Code stays until its input closes. A result with no text is said as not the shape |
| 10 | Two checks of one checkout end each other's status | introduced | Fixed: one per Task, refused by the host, and the end names the Task; same test as 7 |
| 11 | A slow earlier findings read undoes the refresh | before | Fixed in `useFindings.ts`; no test |
| 12 | An ended check keeps its registration and hook socket | introduced | Fixed in the event pump; not driven, as registration needs a window |
| 13 | 101 findings are said to be 100 | introduced | Fixed, in `a_lane_thread_is_read_only_and_its_last_message_is_read_into_the_one_shape` |
| 14 | A profile with an unmet lifecycle hides the slice reason | introduced | Fixed: the slice reason is said first; no test |

## The review as it was given

Reviewed `git diff HEAD~2 HEAD` (`9a3c7bf5`, `25bd8b2f`) and followed the launch, resume, registration, verdict, findings and Review call paths.

**I found 2 P1s, 8 P2s and 4 P3s.** The most important issues are the incomplete slice restriction, checkout identity, and the difference between what the check sheet promises and what the runtime actually guarantees.

## P1

### 1. A slice can still be handed to Codex or Muse for implementation

**Pre-existing route, missed by the new restriction.**

`crates/tervin-app/src/partner.rs:864–914, 1304–1324`  
`ui/src/surfaces/board/useBoard.ts:818–821`

1. File `From Unknot slice UK-0001 of CMP-1` as a Task with no branch.
2. Choose **Hand to a partner**, select Codex, provide the campaign spec and an implementation scope.
3. With a clean repository and the partner checks satisfied, confirm the run.

`partner::prepare` checks the branch, open questions, repository and partner availability. It never checks `slice_of`. The wrapper starts `stack-partner implement codex`, and `partner.rs:1232–1234` can subsequently record its checkout on the slice Task.

This directly contradicts Unknot's prohibition on handing implementation to another agent.

Orbit is another independent execution route. `orbit.rs:924–947, 1612–1659` constructs a goal containing the slice body and starts Orbit without the new restriction. Orbit's workers use Claude, but this route does not establish that the Task runs under the selected Claude Code profile with Unknot's confinement.

### 2. A check can start in a different repository occupying the Task's recorded path

**Introduced.**

`crates/tervin-app/src/lane_findings.rs:198–215`  
`crates/tervin-app/src/commands.rs:6438–6444`

1. Open a check sheet for Task A, whose recorded worktree is `/w/a`.
2. Move that worktree elsewhere and put a different checkout, or a symbolic link to one, at `/w/a`.
3. Press Run.

`task_holding` compares the stored path string. `is_dir()` accepts the replacement. Shared placement returns that directory unchanged. Claude receives A's frozen diff while running in the replacement checkout, where it can read unrelated files.

There is already a stronger implementation to follow in `commands.rs:8831–8873`. Resume verifies repository identity, the current branch and the resolved directory. The new check performs none of those checks.

## P2

### 3. Resume bypasses the slice restriction

**Pre-existing route, missed by the new restriction.**

`crates/tervin-app/src/commands.rs:7869–7901, 8713–8743`

Launch a slice under Codex on the previous build, leave its resumable Task Thread recorded, upgrade and resume it.

The resume path validates the original profile, session, placement, Task ownership and permissions. It never examines the current Task body. Codex can therefore resume work on a slice. Continuing a recorded session through `thread_start` also reaches `stored_hold` without the slice check.

The same applies to a previously launched ordinary Task whose body subsequently acquires a valid slice marker.

### 4. An edit after the launch claim can invalidate the routing decision

**Pre-existing race exposed by the new restriction.**

`crates/tervin-app/src/work.rs:9095–9112, 9404–9406`  
`crates/tervin-work/src/store.rs:3035–3051`  
`crates/tervin-work/src/store/arena.rs:270–271`

Preview an ordinary Task under Codex. Submit it, then use `task_update` to add the slice marker after the claim succeeds, while checkout creation or launch preparation is still underway.

The claim compares the complete Task against the preview, which correctly catches earlier edits. The subsequent body update is permitted, and the last checks before `start(config)` do not reread the slice classification.

An arena makes this easier to reproduce. Edit the body after reservation while lane A is starting. Lane B checks only its unspent reservation.

Separately, removing the marker before a fresh preview loses the Task's slice identity altogether. That limitation follows from the existing editable-body representation explicitly chosen in the plan.

### 5. The sheet promises MCP gating that the launch does not require

**Introduced claim over existing adapter behaviour.**

`ui/src/lib/strings.ts:130–131`  
`crates/agent-runtime/src/claude/mod.rs:648–666, 819–874`  
`crates/tervin-app/src/commands.rs:7990–7994`

Configure an MCP server with a tool that can modify files. Start a check where Tervin cannot create the hook socket or settings file, for example because the runtime directory is unwritable.

The adapter records a diagnostic and continues without the hook for this launch. A check has neither a strict permission level nor a narrowed Role that would require the gate. MCP tools are outside the disallowed list.

Consequently, a call Claude permits itself need never reach Tervin Rules, despite the sheet saying it does. The prompt at `lane_findings.rs:109` also makes an unconditional claim about having no tool capable of editing or running commands.

### 6. The profile and Ponytail installation are not bound to the sheet

**Introduced.**

`crates/tervin-app/src/lane_findings.rs:127–129, 191–197, 342–362`  
`crates/tervin-app/src/host_plugins.rs:160–164`  
`crates/tervin-app/src/commands.rs:7976–7993`

Two concrete cases:

- The ambient `claude` has Ponytail enabled, while the selected work profile uses a different binary or `CLAUDE_CONFIG_DIR` without it. The sheet succeeds and the paid launch proceeds.
- Open the sheet for profile `work`, then save different account settings under the same ID before pressing Run. The host resolves the new profile and accepts it because its runtime is still `claude-code`.

The second case can send the diff to a different account from the one the person reviewed. The host also accepts `check_run` without establishing that `check_sheet` succeeded.

Profile arguments are forwarded unchanged, including arguments capable of selecting an existing session or adding instructions. The frozen user message itself is correct, but the sheet cannot establish the complete launch context it claims.

### 7. A verdict can remove the checkout while a check is starting or running

**Introduced.**

`crates/tervin-app/src/lane_findings.rs:198–241, 372–383`  
`crates/tervin-app/src/work.rs:3579–3582, 3711–3739`

Start a check, then reject the Task while Claude is starting or still reading files.

The checkout ownership test precedes several asynchronous operations. The check neither takes the verdict lock nor acquires a Task hold. Registration passes `None` for the hold. Verdict cleanup finds the Task's original Thread by ID and does not stop the check.

The checkout can disappear under the check. A late successful answer can still be inserted against the finished Task, but `reviewers.rs:557` cannot retrieve it through the normal findings list once the Task no longer qualifies as a holder.

The stored Task ID remains A's. The failure is lifecycle coordination and accessibility of the result.

### 8. Registration failure is reported as a launch that never happened

**Introduced.**

`crates/tervin-app/src/commands.rs:8050–8082, 8310–8312`  
`crates/tervin-app/src/lane_findings.rs:372–383`  
`ui/src/surfaces/review/useCheck.ts:53–58`

Make the Thread store fail its `upsert_thread` after the agent has received the prompt, for example through a persistent database write failure.

Registration retains the session, announces it and starts the event pump. It then returns `launch_persistence`, explicitly saying the agent started.

`useCheck` treats every rejection as **The check did not start** and enables another paid run. The first run can still produce findings. Retrying can consequently keep two sets of findings from two paid checks.

### 9. The first terminal event can discard the actual answer

**Introduced dependency on an existing adapter race.**

`crates/tervin-app/src/lane_findings.rs:255–264`  
`crates/agent-runtime/src/claude/mod.rs:947–958, 989–1009`  
`crates/agent-runtime/src/claude/normalize.rs:1836–1839, 2011–2023`

Have a Claude-compatible process write a successful result containing findings and exit immediately.

The stdout reader and child reaper run independently. If the reaper publishes `disconnected` before the reader processes the buffered result, `check_ended` removes the pending entry on `ThreadFailed`. The later `ThreadCompleted` cannot save its answer.

There is a second mismatch with US3. A final assistant text containing valid findings followed by a successful result without a `result` string is read as empty. The implementation never retains the actual last assistant message as a fallback.

### 10. Run state belongs to a path, so concurrent checks interfere with one another

**Introduced.**

`crates/tervin-app/src/lane_findings.rs:246–250`  
`ui/src/surfaces/review/useCheck.ts:24–37, 53–64`

Start a check, leave Review, return before it finishes and start another on the same checkout. Two windows can produce the same sequence.

The running guard is component-local. The host has no corresponding single-run guard, the returned Thread ID is ignored, and the completion event carries neither Thread ID nor Task ID.

When the first check ends, it clears the running indication for the second and enables a third run. A reused checkout path can also display an earlier Task's completion or raw answer under its new holder.

## P3

### 11. An older findings read can overwrite the completion refresh

**Existing race extended to checks.**

`ui/src/surfaces/review/useFindings.ts:127–154`

Let the initial `findingList` read obtain an empty result but delay its delivery. Finish a check and deliver the completion-triggered read first. Deliver the original empty response last.

Both reads have the same generation and `changes.current`. The stale response removes the newly drawn findings. The database retains them, and revisiting Review restores them.

### 12. Completed checks retain their runtime and hook resources

**Introduced.**

`crates/tervin-app/src/commands.rs:8294–8301`  
`crates/agent-runtime/src/claude/mod.rs:264–266, 1467–1478`  
`crates/agent-runtime/src/claude/hooks.rs:414–422`

Run several checks to completion. The pump calls `shutdown()` but leaves each session in `state.threads`. The session retains `Shared`, including its hook gate and event sender. Hook socket and settings cleanup occurs on drop.

Repeated one-shot checks accumulate registrations and associated resources until another cleanup path or process exit.

### 13. The completion count can understate what Ponytail reported

**Introduced.**

`crates/tervin-app/src/lane_findings.rs:306–325`  
`crates/tervin-work/src/findings.rs:118–134`

Return 101 valid findings. The existing reader retains 100 and records one as `not_drawn`. The new status says Ponytail **reported 100 findings**. The reviewer section separately knows about the omitted finding.

The cap is intentional. The reported count should include the omitted count or explicitly describe how many were kept.

### 14. Some non-Claude profiles never show the slice-specific reason

**Introduced.**

`crates/tervin-app/src/work.rs:8137–8141`

Give a slice Task a non-Claude profile whose adapter already has an unmet termination lifecycle. `lifecycle_refusal` wins the `or_else`, so the picker shows only the lifecycle reason. The launch is still refused, but the plan's requirement that every other profile explain Unknot's confinement is unmet.

## Checks that held

- **Ordinary launch, Task handoff, arena preview, `tervin ctl` and routines** reach the restricted preparation path. Explicitly choosing a non-Claude profile does not defeat `attempt_launch`. The MCP server exposes no independent Task-launch operation.
- **Edits before the claim** are caught by the full Task comparison at `tervin-work/src/store.rs:5547`. Arena reservation uses that comparison too.
- **The initial prompt** is the frozen lead plus the frozen diff, with an empty attachment list. I found no automatic addition of scrollback, Task body, knowledge notes or file contents to that message.
- **The built-in tool list** contains the existing Grill exclusions. `serde(skip)` prevents the window from supplying `read_only`. I found no change to the exclusions a Grill receives.
- **An ordinary fast completion** is handled correctly. The pending entry exists before registration starts draining events, and the UI sets its running state before invoking `check_run`.
- **Duplicate terminal events** cannot save the same pending check twice. Findings are inserted transactionally as candidates against the captured Task ID. Reviewer-supplied state cannot promote them. The existing person and Block verification routes remain.
- **Ordinary stop and failure** consume the pending entry without parsing a failure as findings. A project switch alone does not redirect an existing check's database writes to another Task.
- **Existing reviewer runs and ordinary Threads** retain their previous launch and persistence behaviour in the paths inspected.

This was a static, read-only review. I did not run tests, launch Claude or modify the workspace. The supplied tests exercise a stand-in process and a mocked UI, but leave registration, event-pump ordering and the lifecycle races above untested.

VERDICT: fix first
