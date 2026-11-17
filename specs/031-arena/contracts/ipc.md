# IPC contract: arena commands

Three new Tauri commands in `crates/tervin-app/src/work.rs`, registered in `generate_handler!`
(`crates/tervin-app/src/lib.rs:1077`, beside `work::launch_preview` and `work::task_launch` at
`:1173-1174`), each with an `invoke()` wrapper in `ui/src/lib/api.ts` beside `launchPreview` and
`taskLaunch` (`api.ts:5206-5207`), as `ui/src/lib/ipc.registered.test.ts` requires. Each command's
body is a `pub` function reachable without a webview, as the existing bodies are (`work.rs:1707`).
Errors are `CommandError { code, message }`. This surface is under Constitution IV: the shapes
below go to the review in T003 before code, briefed in
`docs/superpowers/plans/2026-11-17-031-review-brief-ipc.txt`. Line numbers here were written on
2026-11-04; plan.md's "Protected surfaces", part B, has them at `74c3a12a`.

## Constants

`MAX_ARENA_LANES: usize = 4` in `work.rs`, with its reason in the comment: the precedent seats four
(pstack `arena` SKILL.md:80) and a fifth Model block scrolls the prompt out of the 560px modal
(D:416). Sent to the window as `ArenaPreview.max_lanes`; the UI has no second literal.

## arena_preview(draft: ArenaDraft) -> ArenaPreview

```text
ArenaDraft {
  task_id: String,
  lanes: [{ profile_id: String, model: Option<String>, effort: Option<String> }],
                               // 2..=MAX_ARENA_LANES, or 1 when judge; effort per lane (plan note 9)
  role_id: Option<String>,
  isolation: Option<Isolation>,
  base_branch: Option<String>,
  judge: bool,                 // plan Q6; default false
  preview_id: Option<String>,  // absent on preview, the returned id on launch
}
ArenaPreview {
  preview_id: String,
  task_id, task_key, task_title,
  max_lanes: usize,
  lanes: [{ letter: String, preview: LaunchPreview }],   // each from preview_launch (work.rs:3503)
  prompt: String,              // the one prompt every lane receives, byte-identical
  prompt_sha256: String,
  base_branch: String,
  base_sha: String,            // equal across lanes or the preview is refused (research R3)
  cost_basis: String,          // COST_BASIS until spec 009
  launch_unmet: Option<String> // first lane refusal, naming the lane: "Lane B: <sentence>"
}
```

Refusals (code, message):

- `arena_lanes_too_few`: "One lane is an ordinary launch: use Start agent run" (US1.1; not raised
  when `judge`).
- `arena_lanes_too_many`: "An arena has at most 4 lanes."
- `arena_base_moved`: "The base moved while the lanes were composed. Preview again."
- `arena_letters_exhausted`: "This Task has used every lane letter. File a new Task for another arena."
- `arena_open`: "This Task has an arena running. Pick a lane or stop its lanes before launching again."
- `arena_judge_role` (FR-006): "A judge reads and does not edit: give the Role the read tool only"
  (waits on 012's `Role.tools`; until then every judge draft is refused with it).
- `launch_unmet` per lane is surfaced as `launch_unmet` on the whole preview, naming the lane, for
  `NotInstalled`, `Unproven`, `lifecycle_unmet` and every other refusal `preview_launch` makes
  (`work.rs:3655-3700`). An open Plan gate is 012 US1's sentence through the same field.

The preview holds `PreparedLaunch` per lane in a bounded ticket store on `AppState` (`arenas`,
beside `launches` at `state.rs:945`), using the same bound and stale-ticket rule as `Launches`
(`work.rs:3463-3493`).

## arena_launch(draft: ArenaDraft) -> ArenaLaunched

```text
ArenaLaunched { task: Task, lanes: [LaneView], problems: [String] }
```

- Takes the ticket (`stale_preview` as `Launches::take` answers, `work.rs:3473-3492`).
- Fetches once and checks the one `base_sha` before any lane is claimed (plan design note 6).
- Runs `attempt_launch` with `LaunchSlot::Lane` per lane in letter order. A lane that fails to
  start is a `failed` lane row with the host's sentence in `note`, its own sealed failed Run, and
  the others continue (US1.2). Returns an error only when no lane started.
- Each lane's Run: `task_id` set through `caused_by`, `intent.kind = "task_launch"` (or
  `"handoff"` for a handoff arena, waits on 012 US4 and 028), `intent.prompt` the exact bytes,
  `intent.arena = { lane, of }`.
- The Task moves to `in_progress` once (one `task_transitions` row).
- Each started lane is registered as a Thread through `register_launched_thread`
  (`crates/tervin-app/src/commands.rs:4618`), as `task_launch` does (`work.rs:4081`).

## arena_pick(task_id: String, lane: String) -> Task

- `lane` is the letter. Refused `arena_not_open` when the Task has no open arena,
  `arena_lane_unknown` when the letter is not a candidate lane of it, `arena_lane_judge` when it
  names the judge.
- Writes an `arena_picks` row with `MoveActor::Person` and, when a judge lane of this arena has a
  stored recommendation, its `judge_thread_id`; copies `thread_id`, `branch`, `worktree` and
  `port` onto the Task in the same immediate transaction (FR-008).
- A later pick in the same arena appends a row and copies again.

## Verdict on an arena (no new command)

`task_verdict` (`work.rs:1203`) and `answer_review_gate` (`:1299`) call `give_arena_verdict`, which:

- refuses `arena_unpicked` "Pick a lane first" when the Task has an open arena and no pick;
- for container lanes, stops the losers (confirmed) before `give_verdict`, whose quarantine
  refuses while any record naming the Task is open (plan design note 8);
- otherwise calls `give_verdict` unchanged, then on Approve stops each loser
  (`stop_before_retirement`, `:1489`) and removes its worktree with `force: false`, storing git's
  refusal in the lane's `note`; on Send back stops the losers; on Reject keeps every lane. Branches
  are never deleted by this feature (Q1).

## Stop Thread on a lane (no new command)

`thread_stop` (`crates/tervin-app/src/commands.rs:6213`) finds a lane's Task through
`arena_lanes` as well as `tasks.thread_id` and `tasks.worktree` (plan design note 7), so a lane's
Thread is stopped with its container confirmed removed and its checkout is kept until its arena's
verdict or archive, answered as `WorktreeOutcome::Kept` with the lane named.

## task_list: TaskCard.lanes

`TaskCard` (`work.rs:547`, `api.ts:4780`) gains `lanes: LaneView[]` (data-model.md), the open
arena's lanes plus ended lanes of earlier arenas. Empty for a Task that never ran an arena, so
existing readers see no change.
