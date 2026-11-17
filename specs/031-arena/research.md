# Research: Arena, best-of-N across hosts

Every decision below was checked against the tree at the working copy of branch `v3-p4-models`.
Line references are to that tree.

## R1. How a lane claims the Task without breaking the single-launch claim

*Amended 2026-11-17 after the board-schema review's round 1 (B1, B2, B3, B4).* The first decision
checked the Task snapshot once per lane; lane A's finish moved the Task to `in_progress`, and lane
B's check then refused the snapshot the person had consented to (B1, P1).

- **Decision**: one immediate transaction, `reserve_arena`, makes every check `claim_task_launch`
  makes today (no pending verdict departure; Task, criteria and Spec approval unchanged since the
  preview; the move to `in_progress` legal), plus two of its own (the Task has no launch record:
  `thread_id`, `branch`, `worktree` and `port` all NULL; no arena row for the Task), and writes the
  `arenas` row and one `arena_lanes` row per lane together. The shared checks move into one private
  helper both claims call. Each later lane step (port, finish, failure) names its lane and is
  refused unless that lane is `claimed` in a `launching` arena: it presents membership in the
  reservation and never re-reads the Task. `claim_task_launch` additionally refuses while the Task
  has an arena that is not `closed` or any lane whose claim is open.
- **Rationale**: `claim_task_launch` (`store.rs:1741-1813`) is the only guard against two agents on
  one card and it keys on `tasks.thread_id`. Lanes must not set that column before the pick
  (FR-004, FR-008), so the arena is a claim record of its own and both guards see each other.
  Re-reading the Task per lane would either refuse B after A moved it, or, refreshed, accept edits
  the person never previewed (B1). The arena row gives the lanes an identity and a phase (B2).
- **Alternatives considered**: setting `tasks.thread_id` to lane A's Thread (wrong Thread for every
  reader of `Task.thread_id`); a JSON list of Threads in `tasks` (no key, no per-lane port);
  refreshing each lane's expected Task from the database (B1's rejected repair).

## R2. Generalising `attempt_launch`

- **Decision**: `attempt_launch` (`work.rs:3806`) takes a private `LaunchSlot` (`Task` or
  `Lane { lane_id }`) and an optional lane-neutral prompt flag carried on `PreparedLaunch`. The
  four store calls (`:3860`, `:3916`, `:3958`, `:3997`) dispatch on the slot. The Run's `intent`
  gains `"arena": {"lane": "<letter>", "of": N}` for lanes. `task_launch` (`:4047`) passes
  `LaunchSlot::Task`.
- **Rationale**: the attempt's ordering (claim, worktree, confinement checks, port, start, seal,
  finish, and on failure seal, non-force removal, release) is the part that took review rounds to
  get right (`docs/superpowers/TODO.md`, the launch modal entry). Copying it for lanes would
  duplicate those defences.
- **Alternatives considered**: a second `attempt_lane_launch` (duplicates the defences); calling
  `attempt_launch` unchanged per lane, as the spec's prose says (impossible: the second lane's
  claim is refused at `store.rs:1707-1709`).

## R3. One base commit for every lane

- **Decision**: `preview_arena` calls `preview_launch` (`work.rs:3503`) once per lane with the same
  `base_branch` and `branch = task/<key>-<letter>`, then refuses the whole preview with "The base
  moved while the lanes were composed. Preview again." unless every lane's `base_sha` is equal.
- **Rationale**: `preview_launch` fetches and resolves the base itself (`:3540` onward); calling it
  N times reuses every refusal it already makes (archived, claimed, Spec, isolation, lifecycle,
  located, model, Role, secrets: `:3655-3700`) with no new code. A moving base between calls is
  rare and the refusal is honest.
- **Alternatives considered**: compose lane 1 and clone it for lanes 2 to N (needs every
  per-profile refusal re-run by hand, which is the duplication R2 avoids).

## R4. Lane letters, branches and worktrees

*Amended 2026-11-17: letters no longer continue across arenas, because a Task holds one arena
(plan.md D3).*

- **Decision**: letters `a` to `d` in launch order, one per lane of the one arena. Branch
  `task/<key>-<letter>` (key lowercased as the existing branch rule does); worktree
  `<worktrees>/<thread_id>` as today. Both are written on the lane row at reservation. A preview
  whose lane branch already exists refuses whole, naming the lane.
- **Rationale**: letters are what every surface names; the existing branch rule appends a Thread
  id when the name is taken, which would make lane branches unreadable.

## R5. Ports

*Amended 2026-11-17 after the board-schema review's round 1 (B6, B6a).*

- **Decision**: `allocate_arena_lane_port` allocates a lane's number in the immediate transaction
  from `TASK_PORT_RANGE` (`crates/tervin-app/src/ports.rs:20`), with `taken` = `tasks.port` union the
  `port` of every lane whose claim is open or whose checkout is `present`. The existing
  `allocate_task_port_for_claim` (`store.rs:1683-1736`) takes the same union, so a single launch
  never receives a number a lane holds. A failed attempt releases the number it allocated; a lane
  ended with its checkout removed holds none. `tasks.port` is NULL while lanes run because an arena
  is reserved only on a Task with no launch record; the pick writes the winner's.
- **Rationale**: FR-004 as written covers only the lane side. `ended_at` alone is not evidence that
  a number is free (B6a): a stopped loser's checkout may still be on disk with its server's
  configuration in it. A Task that already held a number would need a rule for passing it into an
  arena, which D3 defers (B6).

## R6. Per-lane criterion evidence and the judge's report

*Deferred whole on 2026-11-17 (plan.md D1 and D2), after the board-schema review's round 1 found
the substring join unsound as proof (B9), the cascade from criteria destructive (B8), event-id
evidence unresolvable after pruning (B10), and the judge's lines unscoped (B11). Kept below as round
1 read it, for the design that unblocks D1.*

- **Decision**: the Thread event pump (`commands.rs:4726`) calls one new function after
  `agent_blocks::apply`. For a finished Block whose `thread_id` is a candidate lane's Thread,
  `parsed.tests` is `Some` with `failed == 0` and `passed > 0`, and whose `command` contains a
  criterion's `test_name`, it upserts `observed_passing` with the Block id as evidence. For a
  `test.completed` event with `outcome: Passed` whose `suite` contains the `test_name`, the same.
  For a judge lane's `thread.completed`, it stores `result` verbatim in the judge row's `note` and
  upserts `reported` for every line of the exact form `lane <letter>: <criterion id> met`, observer
  "<Role> on <runtime display name>". Anything else in the message is drawn verbatim and not
  classified. A criterion with no `test_name` is never `observed_passing` (US3.2).
- **Rationale**: `TestSummary` has no test names (`block-engine/src/model.rs:152-157`) and only
  the Claude adapter emits `test.completed`, with `suite` set to the command
  (`claude/normalize.rs:1195-1196`); a substring of the command is the only join the tree offers.
  Recording at observation keeps evidence when Thread events are pruned (the Runs entry in
  `docs/superpowers/TODO.md` notes retention deletes events, never Blocks or Runs). A fixed line
  format keeps "reported" a parse of an exact shape rather than a reading of prose.
- **Alternatives considered**: deriving states on every `task_list` (needs the ledger store in
  `list_tasks`, which reads only the board today, and loses the judge text when events are
  pruned); free-text matching of criterion text in the judge message (a guess).

## R7. Cost words

- **Decision**: `ui/src/lib/arena.ts` reads the newest `cost.updated` snapshot of the lane's
  Thread in the window, in the manner of `observedCost` (`ui/src/surfaces/terminal/useThreads.ts:165`):
  `$x.xx` when `total_cost_usd` is present, "tokens only, N tok" when only token fields are
  present, "not reported" when no snapshot exists. No capability declaration is consulted.
- **Rationale**: the tree's rule is evidence, never configuration (`useThreads.ts:155-164`).
  The modal's "Estimated cost, N lanes" stays the phase 4 sentence, `COST_BASIS`
  (`work.rs:3361-3362`), until spec 009 lands a pricing basis.

## R8. The verdict on an arena

- **Decision**: see plan design note 3. Loser removal reuses `stop_before_retirement`
  (`work.rs:1489`) then `git.remove_worktree(.., false)`; git's refusal text is stored on the lane
  row's `note`; branches are not touched (Q1 default).
- **Rationale**: SC-004 forbids editing `give_verdict`, `squash_for_verdict` and
  `cleanup_approved`; the pick makes the winner an ordinary Task for them.

## R9. Trace clusters and trace rows

- **Decision**: no code for clusters. Each lane Run is sealed with `task_id` (`work.rs:3851-3859`),
  which is what spec 010 FR-006 clusters on. `render_run_trace_markdown` (`work.rs:872`) adds one
  line, "Arena lane B of 3.", when the Run's `intent` carries `arena`.
- **Rationale**: the lane identity rides in the sealed `intent`, so the export needs no join and
  `run_trace` stays a pure read (ruling AK in `docs/superpowers/TODO.md`).

## R10. Judge launch

*Deferred on 2026-11-17 (plan.md D2), with the judge.*

- **Decision**: `ArenaDraft.judge = true` with exactly one lane entry (the judge's profile and
  model) and a `role_id` whose Role has `tools == {read}`; the host composes the judge prompt from
  the Task's criteria (id, text, `test_name`) and the candidate lanes' worktree paths and nothing
  else, plus the fixed answer format of R6. The judge is an `arena_lanes` row of `kind = judge` with
  its own worktree from the same `base_sha`. Refused before 012 lands `Role.tools` with FR-006's
  sentence, because no Role can have the set yet.
- **Alternatives considered**: a fourth IPC command (more surface for the same composition).
