# IPC contract: Arena

As built on 2026-12-22. The types are in `crates/tervin-app/src/work/arena.rs` and mirrored in
`ui/src/lib/api.ts`. The contract of 2026-11-17 is in this file's history.

## Commands

| Command | Takes | Answers |
| --- | --- | --- |
| `arena_preview` | `ArenaDraft`: a Task, two to four lanes (profile, model, effort), a Role, a base, one isolation tier | `ArenaPreview`: each lane's `LaunchPreview`, the one prompt, and why it cannot launch, if it cannot |
| `arena_launch` | the same draft with the `preview_id` it was answered with | the Task, and for each lane whether it started and what was said |
| `arena_pick` | a Task id and a lane's letter | the Task, now holding that lane's work |
| `arena_judge_sheet` | a Task id and, if one was chosen, a profile id | `JudgeSheet`: the whole message, the lanes in it, and the profile it would go to. Starts nothing |
| `arena_judge_run` | that sheet's id, once | the judge's Thread. `arena://judged` says when its opinion was kept |

No command takes a path. A preview is taken once, and any change to the draft needs another.

## Refusals

`arena_lanes_too_few`, `arena_lanes_too_many`, `stale_preview`, `launch_unmet`, `arena_not_started`
(with every lane's sentence), `arena_pick`, `arena_judge`,
`container_unconfirmed`, and `arena_unpicked` from the verdict commands.

## Changed answers

- `TaskCard.arena`: the arena with its lanes, open or closed.
- `GateReview.arena`: an open arena with, per lane, its branch's commit, the files changed since the
  base, how many of those are outside the open project, how many are not committed, the last test run its Blocks hold, and whether every lane that
  ran committed the same content. A null is "could not be read".
- `GateReview.arena` also has, per lane, what was seen of the test each criterion names, and for the
  arena the judges' `opinions` and whether one is running.
- `task_verdict` and `gate_answer` need `head`, the commit Review showed, for an arena's Approve.
- `task_verdict`, `gate_answer`, `task_delete`, `task_archive`, `thread_stop` and `thread_resume` take
  what they took. `task_delete` is refused while this window holds a lane's agent.
