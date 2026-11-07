# Data Model: Arena

All tables live in the board database (`crates/tervin-work/src/store.rs`). Three new tables are a
change the `CREATE TABLE IF NOT EXISTS` batch can express, so by `store.rs`'s own rule
(`:72-80`) they go into the batch (beside `verdicts`, `store.rs:911`) and need no `Upgrade`
entry; `apply_upgrades` runs only the entries above the file's version and does not require one
per number (`store.rs:965-975`). `SCHEMA_VERSION` must still rise, to the next free number at
landing, because `migrate` returns before the batch on a file stamped current
(`store.rs:677-679`). CLAUDE.md's "is at schema N" sentence moves in the same commit
(`ui/src/design/docs-consistency.test.ts:1021-1023`). A shipped number is never reused
(`store.rs:82`). If another spec's step has landed first and its tables are created in a step,
the "mirror constraint" at `store.rs:704-709` applies: a step may not depend on a table the batch
creates in the same commit.

## arena_lanes

| Column | Type | Rule |
|---|---|---|
| `id` | TEXT PRIMARY KEY | uuid |
| `task_id` | TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE | |
| `kind` | TEXT NOT NULL | `candidate` or `judge` (plan Q7) |
| `letter` | TEXT NOT NULL | `a` to `z` for candidates; `judge` rows use the next unused letter too, so every row is named once |
| `thread_id` | TEXT NOT NULL | the Thread the lane's launch named, written at claim |
| `profile_id` | TEXT NOT NULL | |
| `runtime_id` | TEXT NOT NULL | |
| `model` | TEXT | |
| `branch` | TEXT | written by the lane's finish step |
| `worktree` | TEXT | written by the lane's finish step |
| `port` | INTEGER | allocated per lane, FR-004 |
| `prompt_sha256` | TEXT NOT NULL | lowercase hex over the exact bytes sent |
| `launched_at` | TEXT NOT NULL | RFC 3339 |
| `ended_at` | TEXT | null while the lane holds the Task's claim |
| `outcome` | TEXT NOT NULL | see states |
| `note` | TEXT | host failure sentence, git's refusal words, or the judge's verbatim final message (plan Q7) |

Indexes: `UNIQUE(task_id, letter)`; `INDEX(thread_id)` (the event pump looks lanes up by Thread).

Validation: at most `MAX_ARENA_LANES` (4) candidate rows per arena launch; one arena open per Task
(any row with `ended_at IS NULL` is a claim, R1); `kind = judge` rows require a Role with
`tools == {read}` (FR-006, waits on 012).

### Lane outcome states

```text
claimed --start ok--> running --verdict Approve, picked--> picked (ended)
   |                     |----verdict Approve, not picked--> removed | kept (ended; note = git's words)
   |                     |----verdict Send back--> stopped (ended)
   |                     |----verdict Reject--> held (ended; worktree kept until archive)
   |                                              held --archive--> removed | kept
   +--start failed--> failed (ended; note = host sentence; worktree removed non-force as today)
```

`running` is the host's record that a process started; whether it is still working is the
window's observation (US2) and is never written here.

## arena_picks

| Column | Type | Rule |
|---|---|---|
| `id` | TEXT PRIMARY KEY | |
| `task_id` | TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE | |
| `lane_id` | TEXT NOT NULL REFERENCES arena_lanes(id) ON DELETE CASCADE | a `candidate` lane of the Task's open arena |
| `actor_kind` | TEXT NOT NULL | `MoveActor` columns, the shape `verdicts` uses (`model.rs:203-205`); only `person` is accepted (FR-006) |
| `actor_name` | TEXT | |
| `judge_thread_id` | TEXT | set when the person picked from a recommendation |
| `picked_at` | TEXT NOT NULL | |

A pick is append-only; the newest row for the open arena is the pick. Writing it copies the lane's
`thread_id`, `branch`, `worktree` and `port` onto `tasks` in the same immediate transaction
(FR-008). Not a Ledger row (ruling AF).

## arena_lane_criteria

| Column | Type | Rule |
|---|---|---|
| `lane_id` | TEXT NOT NULL REFERENCES arena_lanes(id) ON DELETE CASCADE | |
| `criterion_id` | TEXT NOT NULL REFERENCES task_criteria(id) ON DELETE CASCADE | verify `task_criteria`'s key column at task time (`store.rs:847`) |
| `state` | TEXT NOT NULL | `observed_passing` or `reported`; `open` is the absence of a row |
| `evidence` | TEXT NOT NULL | Block id, `test.completed` event id, or judge Thread id |
| `observer` | TEXT NOT NULL | "Block <id> of lane B", or "<Role> on <runtime>" |
| PRIMARY KEY | (`lane_id`, `criterion_id`, `state`) | |

`observed_passing` outranks `reported` when both rows exist; neither is ever derived from a count
an agent printed.

## Rust types (`crates/tervin-work/src/model.rs`)

- `ArenaLane { id, task_id, kind: LaneKind, letter, thread_id, profile_id, runtime_id, model,
  branch, worktree, port, prompt_sha256, launched_at, ended_at, outcome: LaneOutcome, note }`
- `LaneKind { Candidate, Judge }`; `LaneOutcome { Claimed, Running, Failed, Picked, Removed,
  Kept, Stopped, Held }`, stored as snake_case text.
- `ArenaPick { id, task_id, lane_id, actor: MoveActor, judge_thread_id, picked_at }`
- `LaneCriterion { lane_id, criterion_id, state: LaneCriterionState, evidence, observer }`

## Wire types (`crates/tervin-app/src/work.rs`, mirrored in `ui/src/lib/api.ts`)

- `TaskCard { task, criteria, lanes: Vec<LaneView> }` (`work.rs:547`, `api.ts:4780`).
- `LaneView { id, kind, letter, thread_id, profile_id, runtime_id, model, branch, worktree, port,
  prompt_sha256, launched_at, ended_at, outcome, note, criteria: Vec<LaneCriterion>, picked: bool,
  tree_sha: Option<String> }`. `tree_sha` is the lane branch tip's tree, read by `task_list` for
  candidate lanes of an open arena through a new `GitService::resolve_tree` beside
  `resolve_commit` (`crates/git-service/src/lib.rs:478-489`, which appends `^{commit}` and so
  cannot name a tree). Equal trees from one `base_sha` are identical committed diffs, which is
  what US3.1's "N lanes converged: identical diffs" asserts, and the tip is what the squash merges
  (`work.rs:1578-1584`).
  The spec's `Lane.state` and `Lane.cost` are computed in the window from its Thread state and
  events (US2), not sent by the host.
- `ArenaDraft`, `ArenaPreview`: see [contracts/ipc.md](contracts/ipc.md).
