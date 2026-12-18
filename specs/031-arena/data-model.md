# Data Model: Arena

**Amended 2026-11-17** after the board-schema design review, round 1 (NO-GO,
`reviews/board-schema-review-round1.md`). The first version had three tables keyed on the Task;
this one has two, keyed on an arena: `arenas` holds the arena's identity, its phase and its one pick,
and `arena_lanes` holds its members, each with its own claim and checkout. `arena_picks` is folded
into `arenas` because an arena takes one pick (plan.md D3); `arena_lane_criteria` and the judge's
`kind` column are deferred (D1, D2). plan.md, "Round 1 of the two design reviews", maps every
finding to the change that meets it; part A has the store methods that write these rows.

**Amended again 2026-11-17** after round 2 (NO-GO, `reviews/board-schema-review-round2.md`): a lane's
checkout gains `unknown`, which reservation writes and only an observation replaces, and deletion and
port release need a confirmed `absent` (BR2-3, BR2-4); the pick needs a lane that still holds its
checkout and its number (BR2-2); `arenas` gains `verdict_attempt`, so a verdict attempt can tell its
own closing from an earlier one (IPC IR2-3); rule 3 and the exhaustion sentence are reworded (BR2-5,
BR2-6). plan.md, "Round 2 of the two design reviews", has the table.

**Amended once more 2026-11-17**, before round 3, on the coordinating session's revised decision 1
(plan.md, "Round 2 of the two design reviews"): Reject ends no claim, so a Reject on a picked lane no
window holds leaves that lane `running` with its claim, checkout and port, as an unobserved loser's.

All tables live in the board database (`crates/tervin-work/src/store.rs`). Two new tables are a
change the `CREATE TABLE IF NOT EXISTS` batch can express, so by the file's own rule (`:71-85`)
they go into the batch beside `verdicts` (`:964-973`) and need no `Upgrade` entry of their own;
`apply_upgrades` runs only the entries above a file's version and needs none per number.

## The schema number

`SCHEMA_VERSION` (`store.rs:53`) must rise when these tables ship, because `migrate` returns before
the batch on a file already stamped current (`:698-700`). **The number is fixed only when the first
of specs 012, 030 and 031 lands**, not when this branch is written. All three branches start at 5
and each may claim a step; a number two builds stamp with different tables makes a file stamped by
one return early under the other, and its tables are never created (board review B5).

1. Until 031 lands, this branch leaves `SCHEMA_VERSION` at 5. Its store tests open
   `Store::open_in_memory`, a fresh database at version 0, on which the batch runs whatever the
   number is (`:721-1005`), so they need no raised number. A build of this branch against a board
   file already stamped 5 returns before the batch: it creates no arena table and stamps nothing.
2. The commit that lands 031 is rebased onto whichever of 012 and 030 landed before it, and raises
   `SCHEMA_VERSION` to the number free at that moment, with its reason in the comment. CLAUDE.md's
   "is at schema N" moves in the same commit (`ui/src/design/docs-consistency.test.ts:1021-1038`).
3. Any board file a development build of this branch opens below version 5 runs the batch and gets
   the arena tables stamped 5: a fresh file, and a kept file it upgrades from any of versions 1 to 4
   (BR2-5). Before landing, T006 records whether any such file is one somebody keeps and whether the
   tables' shape changed after it was made. If both, the landing step is a shaped
   repair that brings either shape to the landed one, with a fixture for each; otherwise none is
   needed. No arena code exists as of this amendment, so no such file does yet.
4. A step may not depend on a table the batch creates in the same commit (`:759-762`). The arena
   tables need no step, so nothing here depends on that order; a repair under point 3 would be a
   step that rebuilds its own tables and reads none the batch makes.

## arenas

| Column | Type | Rule |
|---|---|---|
| `id` | TEXT PRIMARY KEY | minted at reservation |
| `task_id` | TEXT NOT NULL UNIQUE REFERENCES tasks(id) ON DELETE CASCADE | one arena per Task, ever (D3) |
| `phase` | TEXT NOT NULL | `launching`, `open` or `closed` |
| `reserved_at` | TEXT NOT NULL | RFC 3339 |
| `picked_lane_id` | TEXT | the one pick, a lane of this arena; NULL until a person picks |
| `picked_at` | TEXT | |
| `picked_actor_kind` | TEXT | `MoveActor` columns, the shape `verdicts` stores (`model.rs:203-205`); only `person` is written (FR-006) |
| `picked_actor_name` | TEXT | |
| `verdict_id` | TEXT | the `verdicts` row whose transaction closed the arena; NULL otherwise |
| `verdict_attempt` | TEXT | the id `give_arena_verdict` minted for the invocation now giving a verdict, written by `arm_arena_verdict` while the arena is not `closed`; `decide_verdict` closes only an armed arena, and nothing writes this once it is `closed`, so on a closed arena it names the attempt that recorded the verdict (IPC IR2-3) |
| `closed_at` | TEXT | |

`picked_lane_id` has no foreign key: the store writes it only for a lane whose `arena_id` is this
row's `id`, and a key each way between the two tables would make each table's rows depend on the
other's.

### Phases

```text
launching --open_arena, a lane not failed--> open --decide_verdict--> closed
launching --open_arena, every lane failed--> closed
launching --decide_verdict, Reject only (an interrupted launch)--> closed
```

`launching` is launch preparation: the lanes are claimed and their attempts run. `open` is picking.
`closed` is a recorded verdict (`verdict_id` set, beside the `verdict_attempt` that recorded it) or
a launch in which no lane started. A closed arena is history: a later verdict on its reopened Task
writes nothing of 031's (plan.md part A, "Which attempt closed the arena"). While the
arena guard (plan.md part B) is held, an arena in `launching` that no `arena_launch` holds is one
whose launch was interrupted; it cannot be picked, so Reject is its only verdict.

## arena_lanes

| Column | Type | Rule |
|---|---|---|
| `id` | TEXT PRIMARY KEY | |
| `arena_id` | TEXT NOT NULL REFERENCES arenas(id) ON DELETE CASCADE | membership |
| `letter` | TEXT NOT NULL | `a` to `d`, in launch order |
| `thread_id` | TEXT NOT NULL | minted by the preview, written at reservation |
| `profile_id` | TEXT NOT NULL | |
| `runtime_id` | TEXT NOT NULL | |
| `model` | TEXT | |
| `effort` | TEXT | per lane (plan.md design note 9) |
| `branch` | TEXT NOT NULL | `task/<key>-<letter>`, written at reservation, before git creates it |
| `worktree` | TEXT NOT NULL | `<worktrees>/<thread_id>`, written at reservation |
| `port` | INTEGER | allocated in the lane's attempt and never cleared; whether the number is still held is the `taken` rule's (below) |
| `prompt_sha256` | TEXT NOT NULL | lowercase hex over the exact bytes sent; equal on every lane of an arena (FR-003) |
| `claimed_at` | TEXT NOT NULL | RFC 3339 |
| `ended_at` | TEXT | NULL exactly while the lane's claim is open |
| `outcome` | TEXT NOT NULL | see below |
| `checkout` | TEXT NOT NULL | `unknown`, `absent`, `present` or `task` |
| `note` | TEXT | the host's failure sentence, or git's refusal words |

Indexes: `UNIQUE(arena_id, letter)`; `INDEX(thread_id)`, by which Stop Thread finds a lane.

The branch and worktree are written at reservation from the preview, so a lane whose launch
completion was never written is still found by its Thread or its path (IPC review I4); `checkout`
says what the board has observed about a checkout there.

### Outcome and claim

```text
claimed --finish_arena_lane--> running
claimed --fail_arena_lane (the attempt returned before its agent started)--> failed (ended)
claimed | running --end_arena_lane (a stop this window confirmed)--> stopped (ended)
running | stopped --decide_verdict Approve or Send back, the picked lane only--> won (ended)
stopped --decide_verdict Reject, the picked lane only--> won (ended)
```

Only a `running` or `stopped` lane can be picked (BR2-2), so `won` is reached from no other
outcome: a `failed` lane never started, and a `claimed` lane's start was never recorded. Reject ends
no claim: a picked lane still `running` at a Reject, which means no window saw it stop, stays
`running` with its claim open.

A lane's claim is open exactly while `ended_at IS NULL`, that is while it is `claimed` or
`running`. `running` is the host's record that a process started; whether it is still working is
the window's observation (US2) and is never written here. A lane whose agent started and whose
finish write failed or was refused stays `claimed` with its claim open and its checkout `unknown`:
the start is reported in `ArenaLaunched` (contracts/ipc.md), no claim ends because a write failed,
and no write failure is read as the checkout's absence (BR2-3).

No transition ends a claim on a window's missing observation. A lane no window holds, after a
restart, a crash or an interrupted launch, keeps its claim until a window that holds it stops it
(plan.md part A, "What a claim nobody holds costs"; D4). That includes the picked lane: `won` ends
its claim only in an Approve or Send back that followed a stop `give_verdict` confirmed, or that
keeps its live Thread as `tasks.thread_id`, because the host refuses Approve and Send back while the
picked lane's claim is open and this window does not hold its Thread; and Reject ends no claim, so a
Reject on such a lane leaves it as an unobserved loser is left (plan.md part A, "Who owns the Task",
BR2-1). Git's own worktree list never ends a claim: it settles only an ended lane's checkout.

`won` hands the lane's ownership to the Task's own columns in the verdict's transaction: from then
on `tasks.thread_id` is the claim, exactly as after a single launch. A picked lane a Reject left
`running` keeps its ownership on its own row; the Task's columns still name it, as the pick's alias
and never as a second claim.

### Checkout

```text
(reserve_arena) --> unknown
unknown --finish_arena_lane--> present
unknown --fail_arena_lane--> absent | present | unknown   (as the host observed git; below)
unknown --set_lane_checkout, git's own worktree list naming the path--> present
unknown --set_lane_checkout, git's own worktree list not naming the path--> absent
present --set_lane_checkout, a non-force removal git accepted or the list not naming the path--> absent
present --decide_verdict, the picked lane only, when it becomes won--> task
```

A Reject that leaves the picked lane's claim open leaves its checkout `present`: the lane's, not the
Task's, although `tasks.worktree` names the same path. Archive's cleanup of a cancelled Task's own
checkout runs only on a checkout no lane row still owns (plan.md design note 7).

Three values are observations and one is not (BR2-3):

- `unknown`: the board has not observed whether git holds a checkout at the lane's path. Reservation
  writes it, because the attempt that cuts the checkout runs outside the board's transaction, so a
  finish write that fails or is refused leaves `unknown` and never `absent`. An interrupted launch
  leaves it too.
- `present`: a finish wrote it, git refused a non-force removal, or git's own worktree list names the
  path.
- `absent`, which is confirmed: the attempt returned before asking git for a checkout, git accepted a
  non-force removal, or git's own worktree list does not name the path. Nothing moves a checkout out
  of `absent`, so a lane that is ended and `absent` never holds its number again (BR2-2).
- `task`, not an observation: the Task's own `worktree` column owns the checkout from the verdict on,
  and the existing verdict and archive paths treat it as a single launch's.

A stop (`end_arena_lane`) changes no checkout: it is evidence about a process, not a directory.
`set_lane_checkout` runs only on a lane whose claim has ended, so no attempt is cutting the checkout
while git's list is read.

## Ports

`taken`, in every allocation's immediate transaction, is `tasks.port` together with the `port` of
every lane whose claim is open or whose checkout is `present` or `unknown`. A lane that is ended with
its checkout a confirmed `absent` no longer holds its number: nothing it ran is still running and
nothing it wrote is still on disk under the board's record. That is the only release. No operation
clears a lane's `port`, so `fail_arena_lane` keeps the number its attempt allocated while git keeps
the checkout (`present`) or the host could not tell (`unknown`), unlike `release_task_launch`
(`store.rs:1818-1831`), which clears a Task's (BR2-4). After the pick the winner's number is also
`tasks.port`; the pick copies it only while the lane still holds it by this rule and no Task row
holds it (BR2-2), and from the verdict on the lane's checkout is `task` and its number is the
Task's. After a Reject that left the picked lane's claim open, the number is held twice over, by
`tasks.port` and by the lane's open claim, and neither is released while that claim is open.

`tasks.port` is NULL from reservation until the pick writes the winner's (FR-004), because an arena
is reserved only on a Task whose four launch columns are NULL (D3).

Exhaustion is `WorkError::PortRangeExhausted` (`store.rs:375-376`), whose sentence today names only
Tasks. It becomes (BR2-6): "Every port number in {start}..={end} is recorded against a Task or an
arena lane. A lane's number is released once its agent has been seen to stop, or never to start,
and git no longer has its checkout; archiving its Task removes those lanes' checkouts, and cannot
release a lane whose agent no window has seen stop. A Task's number is released when the Task is
deleted."

## Deletion

`delete_task` refuses, in an immediate transaction, unless every lane of the Task's arena has its
claim ended and its checkout `absent` or `task`, naming the first lane that holds it and what holds
it: an open claim, or a checkout `present` or `unknown` (BR2-3). Once none holds, the cascades remove
the arena and its lanes with the Task. A lane's branch never blocks deletion: the
branches are kept on purpose (Q1).

## Rust types (`crates/tervin-work/src/model.rs`)

- `Arena { id, task_id, phase: ArenaPhase, reserved_at, pick: Option<ArenaPick>, verdict_id,
  verdict_attempt, closed_at }`
- `ArenaPhase { Launching, Open, Closed }`
- `ArenaPick { lane_id, actor: MoveActor, picked_at }`, a value on `Arena`, not a table
- `ArenaLane { id, arena_id, letter, thread_id, profile_id, runtime_id, model, effort, branch,
  worktree, port, prompt_sha256, claimed_at, ended_at, outcome: LaneOutcome, checkout:
  LaneCheckout, note }`
- `LaneOutcome { Claimed, Running, Failed, Stopped, Won }`; `LaneCheckout { Unknown, Absent,
  Present, Task }`;
  each stored as snake_case text.

## Wire types (`crates/tervin-app/src/work.rs`, mirrored in `ui/src/lib/api.ts`)

These are the IPC surface's (plan.md part B; contracts/ipc.md).

- `TaskCard { task, criteria, arena: Option<ArenaView> }` (`work.rs:553-558`, `api.ts:5114`).
  `None` for a Task that never had an arena, so existing readers see no change.
- `ArenaView { id, phase, pick: Option<{ lane_id, letter, picked_at }>, lanes: Vec<ArenaLane> }`.
- `GateReview` (`work.rs:1156-1161`) gains `arena: Option<ArenaView>` and
  `trees: Vec<LaneTree { letter, tree_sha: Option<String> }>`, the second read only for the Task's
  candidate lanes while its arena is `open`, through `GitService::resolve_tree`
  (`crates/git-service/src/lib.rs`, T024). `None` is a branch tip that did not resolve, drawn as
  unavailable. Equal trees from one `base_sha` are identical committed diffs, which is what US3.1's
  "N lanes converged: identical diffs" asserts and all it asserts: uncommitted files are not
  compared.
  The spec's `Lane.state` and `Lane.cost` are computed in the window from its Thread state and
  events (US2), not sent by the host.
- `VerdictAnswer { task: Task, lanes: Vec<String> }`, which `task_verdict` and `gate_answer` answer in
  place of `Task` (IPC review round 2, IR2-5); `lanes` is empty for a Task without an arena.
- `ArenaDraft`, `ArenaPreview`, `ArenaLaunched` (with the arena's own `problems`, IR2-6): see
  [contracts/ipc.md](contracts/ipc.md).
