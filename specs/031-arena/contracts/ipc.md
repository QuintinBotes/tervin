# IPC contract: arena commands

**Amended 2026-11-17** after the IPC design review, round 1 (NO-GO, `reviews/ipc-review-round1.md`).
plan.md, "Round 1 of the two design reviews", maps every finding to the change that meets it, and
"Deferred" says what left 031: the judge (D2), a second pick (D3) and container lanes (D5) are no
longer in this contract.

Three new Tauri commands in `crates/tervin-app/src/work.rs`, registered in `generate_handler!`
(`crates/tervin-app/src/lib.rs`, beside `work::launch_preview` and `work::task_launch` at
`:1242-1243`), each with an `invoke()` wrapper in `ui/src/lib/api.ts` beside `launchPreview` and
`taskLaunch` (`:5567-5568`), as `ui/src/lib/ipc.registered.test.ts` requires. Four existing commands
change shape: `task_verdict` and `gate_answer` gain an argument, `gate_list` and `task_list` gain
fields. `thread_stop`, `task_archive` and `task_delete` change behaviour and keep their shape. Each command's body is a `pub` function
reachable without a webview, as the existing bodies are. Errors are `CommandError { code, message }`.
Line numbers are of `74c3a12a`, which is what plan.md part B cites.

## Constants

`MAX_ARENA_LANES: usize = 4` in `work.rs`, with its reason in the comment: the precedent seats four
(pstack `arena` SKILL.md:80) and a fifth model block scrolls the prompt out of the 560px modal
(D:416). Sent to the window as `ArenaPreview.max_lanes`; the UI has no second literal.

## arena_preview(draft: ArenaDraft) -> ArenaPreview

```text
ArenaDraft {
  task_id: String,
  lanes: [{ profile_id: String, model: Option<String>, effort: Option<String> }],  // 2..=MAX_ARENA_LANES, ordered
  role_id: Option<String>,     // one Role for every lane (Q4)
  isolation: Option<Isolation>,// Worktree or absent; anything else is refused (D5)
  base_branch: Option<String>,
  preview_id: Option<String>,  // absent on preview, the returned id on launch
}
ArenaPreview {
  preview_id: String,
  task_id, task_key, task_title,
  max_lanes: usize,
  lanes: [{ letter: String, preview: LaunchPreview }],   // each from preview_launch (work.rs:3945)
  prompt: String,              // the one prompt every lane receives, byte-identical
  prompt_sha256: String,
  base_branch: String,
  base_sha: String,            // read from disk once; no fetch (plan design note 6)
  cost_basis: String,          // COST_BASIS until spec 009
  launch_unmet: Option<String> // first lane refusal, naming the lane: "Lane B: <sentence>"
}
```

The preview calls `preview_launch` once per lane, then refuses the whole preview unless every lane
read one Task row, one criteria list and one Spec approval hash, every lane's rendered prompt is the
same bytes, and every lane names the same `base_sha` (plan design note 2). It runs no fetch, as
`a_launch_preview_runs_no_fetch` holds for one launch (`crates/tervin-app/tests/task_launch.rs:145`).

Refusals (code, message):

- `arena_lanes_too_few`: "One lane is an ordinary launch: use Start agent run" (US1.1).
- `arena_lanes_too_many`: "An arena has at most 4 lanes."
- `arena_isolation`: "An arena runs each lane in its own worktree in this build. Launch a container
  lane on its own with Start agent run." (D5)
- `arena_task_launched`: "This Task was launched before. An arena starts from a Task that has never
  been launched: file a new Task for it." (D3; the store refuses it again at reservation)
- `arena_snapshot`: "The Task changed while the lanes were composed. Preview again." (note 2)
- `launch_unmet` per lane is surfaced as `launch_unmet` on the whole preview, naming the lane, for
  `NotInstalled`, `Unproven`, `lifecycle_unmet`, a model or effort the lane's runtime does not offer
  (`work.rs:4156-4161`), and every other refusal `preview_launch` makes. An open Plan gate is 012
  US1's sentence through the same field (T039).

**The ticket.** The preview keeps one `PreparedArena` in a bounded store on `AppState`, `arenas`,
beside `launches` (`state.rs:968`), with the bound and the stale-ticket rule of `Launches`
(`work.rs:3898-3933`). It is single-use and project-scoped, and binds the whole ordered draft (the
count, each lane's profile, model and effort, the Role, the isolation and the base) together with
what the preview retained: each lane's `PreparedLaunch`, the prompt bytes, `prompt_sha256` and
`base_sha`. `arena_launch` with any field different answers `stale_preview`, as `Launches::take`
does; any change needs another preview (I10).

**What the window shows.** The press reads "Launch N agents" with N the lane count, beside visible
copy "Each agent runs on its own model and uses that model's quota." The cost row keeps "No cost
basis in this build": unknown cost is not zero cost (I10). Each lane's model block shows its effort
beside its model (I9). No confirmation dialog is added.

## arena_launch(draft: ArenaDraft) -> ArenaLaunched

```text
ArenaLaunched {
  task: Task,
  arena_id: String,
  lanes: [{
    letter: String,
    thread_id: String,
    started: bool,             // a process start the host observed in this attempt
    branch: String, worktree: String, port: Option<u16>,  // where it runs, from the lane row
    problems: [String],        // persistence problems after a start, attributed to this lane
    failure: Option<String>,   // the host's sentence for a lane that did not start
  }],
}
```

Under the arena guard (plan design note 10), in this order:

1. Takes the ticket (`stale_preview` as above).
2. Fetches once (`git.fetch_if_remote`) and refuses `stale_preview` if the base ref no longer
   resolves to the retained `base_sha`, before anything is claimed. The check yields a private
   value, `CheckedBase`, that only this step constructs (plan design note 6).
3. `reserve_arena` (plan.md part A): one transaction checks the retained snapshot and claims every
   lane. A refusal there starts nothing.
4. Runs `attempt_launch` per lane in letter order with `LaunchSlot::Lane { arena, lane, base:
   &CheckedBase }`, which selects the lane's port, finish and failure store calls and skips the
   attempt's own fetch and base check; each lane submits the retained prompt bytes unchanged.
   - A lane whose attempt returns before its agent started is `fail_arena_lane`: its own sealed
     failed Run, its worktree removed non-force, its port released, `failure` set, and the others
     continue (US1.2).
   - A lane whose agent started is `started: true` and is registered as a Thread through
     `register_launched_thread` (`crates/tervin-app/src/commands.rs:5229`), as `task_launch` does,
     even when its Ledger row, its finish write or its Thread persistence failed: those are
     `problems` on that lane, its claim stays open, and it is never marked `failed` (I7).
5. `open_arena`: `open`, or `closed` when no lane started.

Returns an error only when no lane started, `arena_not_started`, naming each lane's sentence; the
arena is then `closed` and nothing holds the Task. A lane's Run: `task_id` set through `caused_by`,
`intent.kind = "task_launch"`, `intent.prompt` the exact bytes, `intent.arena = { lane, of }`. The
Task moves to `in_progress` once, at the first lane's finish (one `task_transitions` row).

## arena_pick(task_id: String, lane: String) -> Task

Under the arena guard. `lane` is the letter. Refused:

- `arena_not_open` when the Task has no arena, or its arena is `launching` or `closed`;
- `arena_lane_unknown` when the letter is not a lane of it;
- `arena_picked` "This arena's pick is lane A. Send the Task back or reject it to change course."
  when a pick exists (D3);
- `arena_pick_state` "Pick a lane in Review: move the Task to Review first." unless the Task is in
  Review, not archived, with its one pending Pr gate.

Otherwise `pick_arena_lane` records the pick with `MoveActor::Person` and copies the lane's
`thread_id`, `branch`, `worktree` and `port` onto the Task in one immediate transaction (FR-008).
Its only caller is Review's Arena section (T031).

## gate_list: GateReview.arena and GateReview.trees

`GateReview` (`work.rs:1156-1161`, `api.ts:4934`) gains `arena: Option<ArenaView>` and `trees:
Vec<LaneTree { letter, tree_sha: Option<String> }>` (data-model.md, "Wire types"). `arena.pick`
carries the pick's lane id: **the reviewed pick** the window sends back with its verdict. `trees`
is read only for an arena that is `open`, through `GitService::resolve_tree` on the blocking worker
that already runs `list_review_gates`; `None` is a branch tip that did not resolve, drawn as
unavailable. Equal trees support "N lanes converged: identical committed diffs" and nothing about
uncommitted files (I11).

## Verdict on an arena: task_verdict and gate_answer

Both gain one argument, `reviewed_pick: Option<String>`: the lane id of `GateReview.arena.pick` from
the listing the verdict was given on, `None` when that listing showed no pick or no arena
(`useVerdict.ts:98-100` sends it). Both call `give_arena_verdict`, which, under the arena guard:

1. Reads the Task and its arena. Without an arena it requires `reviewed_pick == None` and calls
   `give_verdict` unchanged.
2. **Validates before stopping anything** (I1): the Task is in Review and not archived; a requested
   gate is the Task's open Pr gate; Send back and Reject carry a note; `reviewed_pick` equals the
   arena's pick (`verdict_pick_changed` "The pick changed after Review listed this Task. Refresh
   Review." otherwise, I2); Approve and Send back have a pick (`arena_unpicked` "Pick a lane first").
3. **Stops the losers** (I1): every lane but the picked one whose claim is open and whose Thread
   this window holds is stopped through `stop_confirmed` (`work.rs:1193`) and, once confirmed, ended
   by `end_arena_lane`. A stop that cannot be confirmed refuses the verdict (`verdict_stop`), naming
   the lane; lanes already stopped stay stopped and say so. A losing lane this window does not hold
   is left with its claim and named in the result (plan.md part A, D4). For Reject without a pick,
   every lane is a loser.
4. Calls `give_verdict` (`work.rs:1368`) unchanged. It takes the verdict mutex itself; the wrapper
   never holds it. `decide_verdict` inside it closes the arena and ends the picked lane (part A).
5. **Reads whether the verdict was recorded** (I3) from the arena, not from `give_verdict`'s
   result: `closed` with a `verdict_id` is recorded. If recorded, on Approve each ended loser's
   checkout is removed non-force by `remove_thread_worktree` (`work.rs:1661`), never followed by a
   branch deletion (Q1), and `set_lane_checkout` records `absent`, or `present` with git's refusal
   in `note`. This runs whether `give_verdict` returned `Ok` or a later error such as
   `verdict_cleanup`, and the answer carries both: the error as `give_verdict` wrote it, then each
   loser's outcome. Nothing in it invites another approval. If not recorded, the error is returned
   with which losers were stopped; their checkouts are kept.

Reject and Send back keep every loser's checkout until archive. Send back's losers are stopped
before the Task can be launched again, and `claim_task_launch` refuses while any lane claim is open
(part A).

## Stop Thread on a lane: thread_stop (no new shape)

`thread_stop` (`crates/tervin-app/src/commands.rs:6214-6239`, also called from `lib.rs:431`) takes
the arena guard and then the verdict mutex. It recognizes a lane by its Thread **or** its checkout
path on the lane row, both written at reservation, so a lane whose finish was never written is
still recognized (I4). For a lane: the agent is stopped through `stop_confirmed`; once confirmed,
`end_arena_lane` ends its claim and the answer is `WorktreeOutcome::Kept` naming the Task and the
lane ("Lane B of ARE-4 keeps its checkout until the Task's verdict or archive."), with the checkout
registration retained. A stop that cannot be confirmed is an error and the lane keeps its claim.
A lane whose Thread this window does not hold is not stopped and keeps its claim; the answer says
so ("This window does not hold lane B's Thread, so nothing was stopped and its claim is kept.").
`retire_unowned_worktree` and `retire_worktree` are never reached for a lane, so a lane's branch is
never deleted by Stop.

## Archive: task_archive (no new shape)

`task_archive` takes the arena guard, then `archive_with_cleanup` (`work.rs:1754`), which keeps its
verdict mutex and its handling of the Task's own checkout. For an arena it then enumerates every
lane: a lane whose claim is open is left as it is and named; each ended lane whose checkout is
`present` is removed non-force through `remove_thread_worktree` with no branch deletion, recorded
`absent`, or kept with git's words. A lane's branch is never deleted (I4, Q1).

## task_delete (no new shape)

`task_delete` (`work.rs:1110-1121`) takes the arena guard. For a Task with an arena it first lists
git's worktrees once and records `absent` for every `present` lane checkout whose path git no
longer lists; then `delete_task` runs the store's transactional refusal (part A), whose sentence
names the lane and what holds it (I6). The window's live-Thread check stays as it is for the
Task's own Thread; it never authorizes deleting a lane.

## task_list: TaskCard.arena

`TaskCard` (`work.rs:553-558`, `api.ts:5114`) gains `arena: Option<ArenaView>`, `None` for a Task
that never had one, so existing readers see no change. No tree is read here.
