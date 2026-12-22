# Data model: Arena

As built on 2026-12-22, board schema 18. The columns and their comments are in
`crates/tervin-work/src/store/arena.rs`; this says what holds between them. The model of 2026-11-17
is in this file's history.

## `arenas`, one row per Task at most

| Column | Meaning |
| --- | --- |
| `task_id` | unique; deleted with the Task |
| `base_sha` | the commit every lane was cut from |
| `picked`, `picked_at` | a lane's letter and when, null until a person picks |
| `closed_at` | null while undecided |
| `verdict` | what closed it; null where it closed because no lane started |

## `arena_lanes`, two to four rows

`letter`, `thread_id` (unique), the profile's id and name, `runtime_id`, `model`, `effort`, `branch`,
`worktree`, `port`, `prompt_sha256`, `outcome`, `claimed_at`, `ended_at` and `note`.

| Outcome | Written when |
| --- | --- |
| `claimed` | the arena is reserved, before git makes anything |
| `running` | the agent accepted its first prompt, or a stopped lane was resumed |
| `failed` | the agent did not start; `note` says why |
| `stopped` | the window holding the agent saw it stop |

`running` is what was last written, not an observation of now: after a crash nobody writes `stopped`.

## What holds

- A Task with an open arena takes no ordinary launch.
- While nothing is picked, the Task's `thread_id`, `branch`, `worktree` and `port` are null.
- A pick is made once, in Review, of a lane that did not fail, and copies those four columns.
- Approve and Send back are refused without a pick, and Reject is not.
- A verdict closes the arena in its own transaction. So does the last lane failing to start.
- A port is unique across Tasks and lanes, archived ones included.
