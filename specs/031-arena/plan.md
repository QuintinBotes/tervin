# Implementation Plan: Arena, best-of-N across hosts

**Branch**: `031-arena` | **Date**: 2026-11-04 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/031-arena/spec.md`

**Converged**: 2026-11-17 against `74c3a12a` (`origin/v3-p4-models`, waves 0, 1 and 3 merged).
Line numbers below are of that commit. What the merged waves made false is under "Spec claims
checked and found false or imprecise"; what changes on a protected surface is under "Protected
surfaces", with one review brief per surface.

**Amended**: 2026-11-17, after design review round 1 said NO-GO on both surfaces (`1983c7e5`).
Documents only. The next section says what changed and why; "Deferred" says what was taken out.

## Round 1 of the two design reviews, and what round 2 asks (2026-11-17)

Round 1 ran on 2026-11-17 against `3756c587` and is on record in
`specs/031-arena/reviews/board-schema-review-round1.md` and `ipc-review-round1.md` (`1983c7e5`).
Both said NO-GO. Board schema: one P1, ten P2 and two P3 (named here B1 to B11 in the review's own
order, B4a and B6a for the P3s after findings 4 and 6, and B12 for its closing remark on
`kind = judge`). IPC: six P2 and seven P3 (I1 to I13). This amendment changes documents
only: this plan's parts A and B and design notes, `data-model.md`, `research.md`,
`contracts/ipc.md`, `tasks.md`, and a note in `spec.md`. No code changed. Each surface has a round 2
brief, `docs/superpowers/plans/2026-11-17-031-review-brief-<surface>-round2.txt`, which asks CLOSED
or OPEN for every round 1 finding and GO or NO-GO.

**The owner's answers**, 2026-11-17, "Accept all four", are under "Open questions" (Q1 to Q4).

**The coordinating session's rules, recorded as its own.** An agent's instruction does not make an
architecture decision; these were made by the session that holds the decisions and are written here
so a reader can tell them from this plan's own reasoning.

1. **Converge by narrowing.** Where a finding can be met either by more mechanism or by taking a
   feature out of 031, it is taken out, unless that leaves the arena with nothing. Each removal is
   in "Deferred" with the finding as its reason.
2. **At most three review rounds per surface.** The owner and the coordinating session agreed this
   cap on 2026-11-17. This amendment is written so round 2 can close both surfaces.
3. **The smallest arena that is correct**: lanes on worktree isolation only, with container lanes
   deferred because their quarantine and cleanup interplay is what I1 and I5 fault (D5); one fetch
   per arena; a pick bound to the lane Review showed; an outer lifecycle guard with a stated lock
   order.
4. **Every other finding is met as the review states it.**
5. **The board schema step's number is fixed only when the first of 012, 030 and 031 lands**
   (part A).

**What is left.** An arena launches 2 to 4 lanes, each in its own worktree, from one base commit and
one consented prompt, on a Task that has never been launched. The card shows every lane. A person
picks one lane, once, in Review. The verdict runs on that lane through the existing path; losing
lanes are stopped first, and after Approve their checkouts are removed non-force and their branches
kept. Taken out: per-lane criterion evidence (D1), the judge (D2), a second arena on a Task, an
arena on a launched Task and a second pick (D3), releasing a lane claim no window holds (D4), and
container lanes (D5).

**Where each round 1 finding went.**

| Finding | Sev. | Met by |
|---|---|---|
| B1 finishing lane A invalidates lane B's snapshot | P1 | Part A: `reserve_arena` checks the snapshot once and claims every lane; lane steps present membership |
| B2 no arena identity or membership | P2 | Part A: an `arenas` row with its phase and its one pick; lanes belong to it. One arena per Task (D3) |
| B3 overlapping claims; the winner's claim never retired | P2 | Part A, "Who owns the Task": the arena owns it until `decide_verdict`, which closes the arena and ends the picked lane in its own transaction |
| B4 a pick after the approval committed | P2 | Part A: `decide_verdict` closes the arena; `pick_arena_lane` needs phase `open`, no earlier pick, and a pending Pr gate |
| B4a the remaining interleavings | P3 | Part A's operation table, with preconditions, delayed calls and competing connections |
| B5 a reused schema number skips the arena tables | P2 | Part A and `data-model.md`, "The schema number" |
| B6 a later arena inherits `tasks.port` | P2 | Refused: an arena is reserved only on a Task with no launch record (D3) |
| B6a port retention and exhaustion | P3 | Part A, "Ports": `taken` counts every open claim and every present checkout; the exhaustion sentence names lanes and how to release them |
| B7 deletion destroys cleanup ownership | P2 | Part A: `delete_task` refuses in its transaction; part B: `task_delete` confirms checkouts against git first |
| B8 saving unchanged criteria erases evidence | P2 | Deferred with per-lane evidence (D1) |
| B9 `observed_passing` claims more than was observed | P2 | D1 |
| B10 evidence pointers outlive their events | P2 | D1 |
| B11 judge reports need scope and provenance | P2 | Deferred with the judge (D2) |
| B12 the judge as a kind of lane | remark | D2: no `kind` column |
| I1 the verdict needs a guard beyond `give_verdict`'s mutex | P2 | Part B: the arena guard, its lock order, and validate, stop, `give_verdict`, then bookkeeping. Its container half: D5 |
| I2 the verdict binds to the Task read at submission | P2 | Part B: the reviewed pick travels on both verdict commands. Replacement picks: D3 |
| I3 a recorded approval returns an error before losers stop | P2 | Part B: losers stop before `give_verdict`; "recorded" is read from the arena after it returns |
| I4 archive cannot reuse ordinary retirement | P2 | Part B: lane-aware Stop Thread and archive, through a removal that never deletes a branch |
| I5 the container reaper and lane claims | P2 | D5 |
| I6 `task_delete` erases running lanes' ownership | P2 | Part A's `delete_task` and part B's `task_delete` |
| I7 partial launch results | P3 | `contracts/ipc.md`, `ArenaLaunched` |
| I8 fetch once, bound to the preparation | P3 | Design note 6; `research.md` R3; T016 for `SECURITY.md` |
| I9 effort per lane | P3 | Design note 9 |
| I10 one press names N | P3 | `contracts/ipc.md`: the `Arenas` ticket and "Launch 3 agents" |
| I11 trees per listing | P3 | Part B: read in `gate_list` only, off the executor, unmeasured |
| I12 neutral prompt lines and one snapshot | P3 | Design note 2 |
| I13 no transfer between agents; the judge's reads | P3 | D2 |

## Summary

One Task that has never been launched launches 2 to 4 candidate lanes, each a full worktree
launch on its own profile, model and effort, from one base commit and one consented prompt. The
board draws every lane on the one card; Review draws the lanes, a person picks one there, and the
pick copies the winner's four launch columns onto the Task so the existing verdict path
(`give_verdict`, `squash_for_verdict`, `cleanup_approved`) runs unchanged on it. Losing lanes are
stopped before the verdict; after Approve their checkouts are removed non-force and their branches
are kept (Q1).

The approach reuses the single-launch composition rather than building a second one:
`preview_launch` is called once per lane, `attempt_launch` is generalised so its claim, port,
finish and release steps can target either the Task (today) or a lane of a reserved arena (new),
and `give_verdict` is wrapped, not edited; the store's `decide_verdict` closes the arena inside the
verdict's own transaction. New state is two board tables, `arenas` and `arena_lanes`, in one schema
step whose number is fixed when the first of 012, 030 and 031 lands. Per-lane criterion evidence,
the judge, container lanes and a second arena on one Task are deferred (see "Deferred").

## Technical Context

**Language/Version**: Rust 1.82 MSRV (verified on 1.97.1), TypeScript with React 19, Node 20+

**Primary Dependencies**: existing crates only: `tervin-work` (board store), `tervin-app` (IPC,
composition), `git-service` (`add_worktree_from` `crates/git-service/src/lib.rs:628`,
`remove_worktree` `:712`), `block-engine` (sealed `Run`, `Block`), `agent-runtime` (`LaunchConfig`,
`AcpRuntime`). No new dependency.

**Storage**: the board SQLite file (`crates/tervin-work/src/store.rs`, `SCHEMA_VERSION` 5 at
`:53`). One new step, numbered the next free `SCHEMA_VERSION` when it lands (specs 002, 012 and 013
each also claim a step; none is reserved).

**Testing**: `cargo test --workspace --no-fail-fast` with real temporary Git repositories,
in-memory board and ledger stores and ACP peers over real pipes (the `task_launch.rs` fixture,
`crates/tervin-app/tests/task_launch.rs:16-95`); `pnpm exec vitest run --maxWorkers=4` with jsdom
dom tests for the card, modal and Review.

**Target Platform**: macOS desktop (Tauri); Linux and Windows not claimed.

**Project Type**: desktop app (Rust host plus React webview).

**Performance Goals**: none new. Four lanes means four sequential `git worktree add` calls and up
to four `git fetch` calls inside one preview (see research R3); that is bounded by
`MAX_ARENA_LANES`.

**Constraints**: Constitution I to VIII; SC-004 (the verdict functions are untouched by the
landing commit); every new IPC command needs an `invoke()` caller (`ui/src/lib/ipc.registered.test.ts`).

**Scale/Scope**: at most 4 lanes per arena (FR-010), one open arena per Task.

## Constitution Check

*GATE: checked before Phase 0 and again after Phase 1.*

| Principle | How this plan meets it | Status |
|---|---|---|
| I Honesty | Lane cost words come only from observed `cost.updated` fields (research R7); a lane this window never saw says "not observed running in this window"; no criterion state is drawn for a lane, since round 1 found "observed passing" claimed more than was observed (B9; D1); no lane claim is released on a window's missing observation (D4). | Pass |
| II Real-thing testing | `arena_launch.rs` and `arena_verdict.rs` use real Git repositories, real ACP peers over pipes, real board and ledger stores; tests named as claims. Tests that need `python3` or `git` return early when absent, as `task_launch.rs:189-205` does. | Pass |
| III Consent | One preview shows the one prompt that every lane receives; the press binds to the preview ticket; `.tervin/` content cannot raise the lane count (US1.4). | Pass |
| IV Gate integrity | Schema step, three new IPC commands and four changed ones: a plan and a review precede each (T002, T003; briefs under "Protected surfaces"). Round 1 said NO-GO on both (`1983c7e5`); round 2 is owed. The judge is deferred (D2), so no read-only tool set is claimed. | Pass, with review tasks |
| V Out-of-process | No plugin, no in-process extension. | Pass |
| VI Host neutrality | Lanes are profiles behind `AgentRuntime`; nothing below the adapter knows which host a lane runs; a lane never switches host. | Pass |
| VII One list | `MAX_ARENA_LANES` defined once in `tervin-app` and sent to the UI in the preview (no second literal); lane letters derived from one function. | Pass |
| VIII Smallest change | Reuses `preview_launch`, `attempt_launch`, `Launches`'s bounded-ticket pattern, the verdict path, sealed Runs; trace clustering needs no code (research R9). After round 1, five features are deferred rather than built ("Deferred"); the departures from FR-002's tables are justified in Complexity Tracking. | Pass |

Post-design re-check (after data-model.md and contracts/): unchanged, all Pass. Re-checked after the round 1 amendment, 2026-11-17: the rows above are the amended ones.

## Project Structure

### Documentation (this feature)

```text
specs/031-arena/
├── plan.md              # this file
├── research.md          # Phase 0
├── data-model.md        # Phase 1
├── quickstart.md        # Phase 1
├── contracts/
│   ├── ipc.md           # arena_preview, arena_launch, arena_pick, task_list's lanes
│   └── surfaces.md      # the strings and slots each surface draws
└── tasks.md             # /speckit-tasks output
```

### Source Code (repository root)

```text
crates/tervin-work/src/
├── model.rs        # ArenaLane, ArenaPick, LaneCriterion, LaneKind, LaneCriterionState
└── store.rs        # schema step, arena tables in the batch, lane claim/port/finish/release,
                    # pick, lane evidence writes; claim_task_launch and port allocation
                    # read arena_lanes
crates/tervin-app/src/
├── work.rs         # ArenaDraft, ArenaPreview, MAX_ARENA_LANES, preview_arena, attempt_launch
                    # generalised over a launch slot, arena_preview/arena_launch/arena_pick IPC,
                    # give_arena_verdict wrapper, TaskCard.lanes, trace markdown lane line
├── state.rs        # AppState gains `arenas` beside `launches` (state.rs:968, :1307)
├── commands.rs     # Thread event pump (commands.rs:5340) records lane evidence;
                    # thread_stop (:6213) keeps a lane's checkout (design note 7)
└── lib.rs          # generate_handler! registers the three commands (lib.rs:1140)
crates/git-service/src/lib.rs   # resolve_tree beside resolve_commit (:484)
crates/tervin-app/tests/
├── arena_launch.rs   # new (US1)
├── arena_verdict.rs  # new (US3)
└── run_trace.rs      # extended (US4)
ui/src/lib/
├── api.ts          # ArenaDraft, ArenaPreview, Lane, TaskCard.lanes, three invoke wrappers
├── arena.ts        # new: pure lane words (cost, state, criteria note, card pill)
└── arena.test.ts   # new
ui/src/components/LaunchModal.tsx (+ launchmodal.dom.test.tsx)
ui/src/surfaces/board/useBoard.ts, BoardSurface.tsx (+ board.dom.test.tsx, useboard.test.ts)
ui/src/surfaces/review/useArena.ts (new hook), ReviewSurface.tsx, useVerdict.ts
                    (+ review.verdict.dom.test.tsx)
ui/src/surfaces/terminal/usefleet.test.ts   # US4 assertion only
docs/ARCHITECTURE.md, docs/AGENTS.md, docs/superpowers/TODO.md, CLAUDE.md (schema sentence)
```

**Structure Decision**: no new Rust module (`git-service` gains one method, not a module). FR-001 places the IPC in
`crates/tervin-app/src/work.rs`, which already owns the launch composition and the verdict path,
so no row is added to the module census in `ui/src/lib/docs.cratemap.test.ts`. The UI gains one
`ui/src/lib` module (`arena.ts`), which `exports.reachable.test.ts` will hold to having outside
readers, and one hook file in the Review folder.

## Design notes the tasks depend on

1. **The claim is the slot.** `attempt_launch` (`work.rs:4346`) calls `board.claim_task_launch`
   (`:4446`), `crate::ports::allocate_for_launch` (`:4557`), `board.finish_task_launch` (`:4642`)
   and `board.release_task_launch` (`:4720`), all keyed on `tasks.thread_id`. The arena needs the
   same four steps keyed on an `arena_lanes` row. The plan adds a private `LaunchSlot` argument
   (`Task` or `Lane { lane_id }`) that selects which store method each step calls; the single-launch
   caller passes `Task` and its behaviour and tests are unchanged. SC-004 names only the verdict
   functions, so `attempt_launch` may change.
2. **One prompt, byte-identical.** `launch_prompt` (`work.rs:4273-4294`) writes `Branch:` and
   `Port:` lines, and `attempt_launch` recomposes it with the allocated port (`:4565-4574`). Lanes
   differ in both, so per-lane prompts cannot be byte-identical as the tree stands. Plan default
   (open question Q5): an arena lane's prompt writes those two lines lane-neutrally ("the branch
   checked out in your working directory" and "the number in the PORT environment variable"), which
   is true because `LaunchConfig::with_port` sets `PORT` and `TERVIN_PORT`
   (`crates/agent-runtime/src/runtime.rs:439-449`) and the lane's cwd is its own worktree. The
   lane's branch and port are recorded on the lane row and the Run row (`run.branch`), never lost.
3. **The verdict is wrapped, not edited.** `give_arena_verdict` refuses `arena_unpicked` before a
   pick, calls `give_verdict` (`work.rs:1368`) unchanged, then stops and removes losers (Approve),
   stops losers (Send back), or keeps everything (Reject). `task_verdict` (`:1245`) and
   `answer_review_gate` (`:1342`) call the wrapper instead of `give_verdict`; the wrapper is a
   pass-through for a Task with no lanes. `archive_with_cleanup` (`:1754`) gains lane worktree
   removal for a cancelled Task. Without the guard, Approve on an unpicked arena would record an
   approval and merge nothing, because `squash_for_verdict` returns `Ok(None)` when the Task has no
   worktree, branch or Thread (`:1609-1612`). Note 8 questions the order for container lanes.
4. **Trace clustering already works.** Spec 010 FR-006 clusters by the `task_id` of each sealed
   Run (`specs/010-fleet-graph/spec.md:113`), and every lane Run carries the Task through
   `caused_by` (`work.rs:4441-4445`). US4 needs a test, not a join (research R9).
5. **Evidence is recorded when observed.** The Thread event pump (`commands.rs:5340`, inside
   `register_launched_thread` `:5229`) already turns agent commands into parsed Blocks
   (`agent_blocks::apply`). A lane's Block whose tests pass and whose command names a criterion's
   `test_name` writes an `observed_passing` row; a judge's `thread.completed.result` writes
   `reported` rows from a fixed line format (research R6). Recording at observation keeps evidence
   when Thread events are pruned.
6. **The launch fetches once, not once per lane** (added 2026-11-17). Since wave 0 a preview runs
   no fetch (`work.rs:4011`, `a_launch_preview_runs_no_fetch` at `tests/task_launch.rs:145`) and
   each attempt fetches and refuses a base that moved (`work.rs:4390-4403`). N attempts would fetch
   N times, and a base moving between lane A's fetch and lane B's would refuse B after A started.
   Plan default: `arena_launch` fetches and checks `base_sha` once, then attempts each lane with the
   fetch skipped. Put to the IPC review (its question 3).
7. **Lanes are owners before the pick** (added 2026-11-17). `stop_before_retirement`
   (`work.rs:1546-1593`), `retire_unowned_worktree` (`:1727-1752`) and `archive_with_cleanup`
   find a Task's Thread and checkout only through `tasks.thread_id` and `tasks.worktree`, so Stop
   Thread (`commands.rs:6213-6239`) on a lane before a pick would skip `stop_confirmed`'s container
   wait and retire the lane's checkout. Plan default: the three read `arena_lanes` as owners too,
   and a lane's checkout is kept until its arena's verdict or archive. Put to the IPC review
   (question 2).
8. **Container lanes and the verdict's quarantine** (added 2026-11-17). `give_verdict` refuses
   while any container record naming the Task is not confirmed removed (`work.rs:1447-1449`,
   `containers.rs:53-109`), and every lane's record names the same Task. Losers still running at
   Approve would refuse it. Plan default: the wrapper stops the losers (confirmed) before calling
   `give_verdict`, and removes their worktrees after it. Put to the IPC review (question 1).
9. **Effort per lane** (added 2026-11-17). Spec 007 added `effort` to `LaunchDraft`
   (`work.rs:3699`) and the preview refuses one the runtime does not offer (`:4156-4161`). Efforts
   differ per runtime, so `ArenaDraft.lanes[]` carries `effort` beside `model`. Put to the IPC
   review (question 4).

## Dependencies on unbuilt specs

| Spec | What this feature needs from it | Tasks that wait |
|---|---|---|
| 012 US1, FR-003 | `task_launch` refusal under an open Plan gate, reused by `preview_arena` | T039 |
| 012 US3, FR-002, FR-005 | `Role.tools` and per-host enforcement; a judge Role must have `{read}` | none in 031: the judge is deferred (D2) |
| 012 US4, 028 FR-006 | handoff arena (`kind: "handoff"`, `bundle_sha256`, `handoff.sent` per lane) | T044, T045 |
| 002 FR-007 | `routes` table; one row per lane | T040, T041 |
| 005 FR-001, FR-003 | Role on every lane's Thread row; Role instructions in the prompt | T042, T043 |
| 013 US2 | merge queue row prefix for the winner; until then Approve squashes as today | T046 |
| 010 FR-003, FR-006 | Trace cluster derivation; US4's fleet assertion | T038 |
| 023 FR-002 | same-provider judge sentence under the opt-in rule | none in 031 (D2) |

Nothing in US1's core, US2 or US3's person-pick path waits on another spec.

## Open questions

Q1 to Q4 are the owner's (the spec's "Decisions for the owner"). **The owner answered all four on
2026-11-17, in the owner's words "Accept all four"**: each is recorded below as decided, and no
task waits on the owner any more. Q5 to Q10 are design defaults put to the two reviews; each brief
names the questions it carries.

Carried from the spec, each decided by the owner on 2026-11-17.

- **Q1 (spec Decision 1), decided**: on Approve, the losing lanes' branches are kept (FR-008).
  `delete_branch` refuses unmerged commits (`lib.rs:722-733`), and nothing in this feature calls
  it on a losing lane's branch.
- **Q2 (spec Decision 2), decided**: the design gaps (the modal's Candidates control and per-lane
  model, the lane rows on the card, the Arena section in Review) are built as the spec's Design
  authority table composes them, adjusting to the redesign as it lands.
- **Q3 (spec Decision 3), decided**: the card's one pill shows the arena's state while lanes run;
  per-lane pills only on lane rows.
- **Q4 (spec Decision 4), decided**: every lane uses one Role.

Raised by planning against the tree (each has a default the plan uses; the owner may overturn):

- **Q5**: `intent.prompt` cannot be byte-identical across lanes while the prompt names the
  branch and port (design note 2). Default: lane-neutral `Branch:` and `Port:` lines in arena
  lanes only.
- **Q6**: the spec names no command that launches a judge Thread. *Deferred with the judge (D2),
  2026-11-17; the first default was `ArenaDraft.judge: bool`.*
- **Q7**: `arena_lanes` needs columns FR-002 does not list. *After round 1: `kind` is deferred with
  the judge (D2); `note` stays (the host's failure sentence, git's refusal words); `effort` and
  `checkout` are added, and `arenas` is a table of its own (part A, Complexity Tracking).*
- **Q8**: US2 says "not reported where the adapter declares `cost_reporting` below Supported";
  the tree's rule is evidence, never configuration (`ui/src/surfaces/terminal/useThreads.ts:155-164`).
  Default: evidence; "not reported" when no snapshot field is present. The spec's fixture
  (ACP reports nothing) yields the same words either way.
- **Q9**: `TestSummary` carries no test name (`crates/block-engine/src/model.rs:152-157`) and
  `test.completed` carries `suite`, which the Claude adapter sets to the command
  (`crates/agent-runtime/src/claude/normalize.rs:1511`, `:2273`). Default: a criterion is matched
  when the Block's `command` or the event's `suite` contains `Criterion.test_name`. Put to the
  board-schema review (its question 6). *Round 1 answered that a substring is a disclosed hint, not
  proof of a named test (B9); per-lane evidence is deferred (D1), 2026-11-17.*
- **Q10** (2026-11-17): effort per lane, design note 9. Default: per lane. Put to the IPC review.

## Protected surfaces

CLAUDE.md requires a plan and a review before the rules engine's policy, approvals or audit, the
ledger's seal, the SQLite schema, the IPC command surface or the shell-integration hooks change.
This feature touches two of them. Each part says exactly what changes and which tasks wait on it;
each has one brief, run read-only by the coordinating session.

### Part A: the board's SQLite schema and the store methods that write it

Brief: `docs/superpowers/plans/2026-11-17-031-review-brief-board-schema.txt`. Tasks T004 to T007
and T028; transitively every task that reads lanes.

- Three tables in the `CREATE TABLE IF NOT EXISTS` batch beside `verdicts`
  (`crates/tervin-work/src/store.rs:964`): `arena_lanes`, `arena_picks`, `arena_lane_criteria`,
  columns and keys exactly as `data-model.md`, with `kind` and `note` (Q7). No `UPGRADES` entry.
  `SCHEMA_VERSION` (`:53`) rises from 5 to the next free number at landing; the sibling worktrees
  `wave-4-012-coordinator` and `wave-4-030-steer` are also at 5, so the number is fixed only when
  this lands, and CLAUDE.md's "is at schema N" moves in the same commit
  (`ui/src/design/docs-consistency.test.ts:1021-1038`).
- `claim_task_launch` (`:1741-1813`) refuses while the Task has an open lane; its snapshot checks
  move into one private helper shared with a new `claim_arena_lane`.
- `allocate_task_port_for_claim` (`:1683-1736`) and a new `allocate_arena_lane_port` take
  `taken` from `tasks.port` and `arena_lanes.port` together.
- New methods: `claim_arena_lane`, `allocate_arena_lane_port`, `finish_arena_lane`,
  `release_arena_lane`, `fail_arena_lane`, `pick_arena_lane` (copies four columns onto `tasks`
  in one transaction, `MoveActor::Person` only), `end_arena_lanes`, `record_lane_criterion`,
  `arena_lanes(task)`.
- Who writes `arena_lane_criteria` (research R6, Q9): the Thread event pump, through
  `record_lane_criterion`.

### Part B: the IPC command surface

Brief: `docs/superpowers/plans/2026-11-17-031-review-brief-ipc.txt`. Tasks T009 to T011, T014,
T020, T026, T027, T029 and T034; transitively every UI task that calls them.

- New commands `arena_preview`, `arena_launch`, `arena_pick` in `crates/tervin-app/src/work.rs`,
  registered in `generate_handler!` (`crates/tervin-app/src/lib.rs:1140`, beside
  `work::launch_preview` and `work::task_launch` at `:1242-1243`), with `invoke()` wrappers in
  `ui/src/lib/api.ts` beside `launchPreview` and `taskLaunch` (`:5567-5568`).
- Changed commands: `task_verdict` (`work.rs:1245`) and `gate_answer` (`:1262`, through
  `answer_review_gate` `:1342`) call `give_arena_verdict`; `task_list` (`:1051`) returns
  `TaskCard.lanes` (`TaskCard` `:553-558`, `ui/src/lib/api.ts:5114`); `thread_stop`
  (`commands.rs:6213`) keeps a lane's checkout through design note 7.
- What the host composes for each lane: the lane-neutral prompt lines (Q5), one fetch per arena
  (note 6), `effort` per lane (note 9), and `intent.arena = {lane, of}` on each lane's sealed Run.
- `ArenaDraft.judge` (Q6) is in this part's shape; its build waits on spec 012.

### Not touched

- **The rules engine.** A judge's read-only tool set is enforced by spec 012 FR-005 through each
  host's own gate; this feature adds no policy, approval or audit path, and never answers `allow`
  through a Claude Code hook.
- **The ledger's seal.** Each lane's Run is an ordinary sealed Run written by `append_run`; the
  only difference is one more key in its `intent` JSON. A pick is an `arena_picks` row, never a
  Ledger row (ruling AF).
- **The workspace schema** (`block-engine`) and **the shell-integration hooks**: no change.
- **Outbound calls.** No new one. The launch's `git fetch` is the existing `git-service` row of
  `SECURITY.md`, run once per arena (note 6).

## Deferred (2026-11-17, after review round 1)

Each entry is a part of 031 taken out under the coordinating session's first rule ("Round 1 of the
two design reviews"), with the round 1 finding that took it out. A deferred task in tasks.md names
its entry. Nothing here is closed: each is a known gap, said where the product would otherwise
imply it.

- **D1. Per-lane criterion evidence** (US3's per-criterion states, FR-007, SC-003's "observed
  passing"; the `arena_lane_criteria` table; T028 and the evidence tests of T025; research R6;
  plan Q9). B8 (P2): `set_criteria` deletes and reinserts every criterion (`store.rs:2125-2147`),
  so a cascade from criteria erases every lane's evidence on a save that changed nothing. B9 (P2):
  a command containing a criterion's `test_name` and a parsed passing summary is not evidence that
  the named test ran (`cargo test parse_header` for `parse`; `cat` of a captured log; a zero-test
  `test.completed`). B10 (P2): an evidence row naming an event id loses what it points at when
  retention prunes the event. Meeting them is criteria reconciled in place by stable id with a rule
  for changed text, an observation that names the command, counts and matching basis honestly, and
  evidence kept independent of event retention: three mechanisms, none of which the arena needs to
  launch, show and merge lanes. What stays: Review's arena rows draw each lane's letter, host,
  model, effort, cost words and state, and no criterion state at all; a person reads each lane's
  work in its Thread and its checkout. Nothing draws "observed passing", so SC-003 holds by absence.
- **D2. The judge** (US3's judge Thread; FR-006's judge half and its refusal sentence; the
  `kind = judge` lane, the `reported` state and `ArenaDraft.judge`; T033 to T035; research R10;
  plan Q6, and Q7's `kind` column). B11 (P2): a judge's lines need scope checks (candidate kind,
  Task ownership, arena and judge membership) and immutable per-report provenance, which a mutable
  `note` is not. B12: a judge as a kind of lane is sound only with that scoping. I13 (P3): a judge's
  read-tool requests are a disclosure path its consent must explain. The judge already waited on
  012's `Role.tools` (FR-002, FR-005). What stays: the pick is a person's (FR-006's person half),
  and nothing passes between lanes. Unblocks with 012's tool sets and a design meeting B11 and I13.
- **D3. A second arena on a Task, an arena on a Task launched before, and a second pick** (spec
  Edge Cases, "A second arena after Send back continues the letters"; the first contract's "a later
  pick in the same arena appends a row and copies again"; research R4's continuing letters and its
  `z` refusal; `arena_picks` as an append-only table). B6 (P2): a later arena would start with the
  previous winner's `tasks.port` and no rule for that allocation. B2 (P2) asked for an arena
  identity so several arenas could be told apart; the identity is kept and the several are not. B4
  (P2) and I2 (P2): a replacement pick changes the Task a pending Pr gate showed and, after an
  approval, the Task that was merged. And one this planning found from them: the pick writes the
  winner's `thread_id`, `branch`, `worktree` and `port` over `tasks`, so on a Task that already
  held a launch's checkout it would erase the only board record of that checkout, which is B7's
  loss by another route. What stays: one arena per Task (`arenas.task_id` is unique), reserved only
  on a Task whose four launch columns are all NULL, and one pick, made in Review. A Task that wants
  another arena is a new Task. Unblocks with B6's transfer rule for an earlier allocation and
  checkout, and a repick bound to a fresh Review listing (I2's required design).
- **D4. Releasing a lane claim no window holds.** IPC finding 6: a window's missing observation
  must not authorize deleting a lane's ownership, so a lane whose Thread no window holds (after a
  restart or a crash, or a launch interrupted between reservation and `open_arena`) keeps its
  claim. Its Task can still be given a verdict and archived; it cannot be launched again or
  deleted, and the lane keeps its port (part A, "What a claim nobody holds costs"). A control by
  which a person states that such an agent is gone, recorded as that person's statement, is new
  surface and is not planned here.
- **D5. Container and gVisor lanes** (an arena Isolation other than Worktree; design note 8; T050).
  I1 (P2), its container half: a pick changing while the wrapper stops the losers leaves the
  winner's container running, and `give_verdict`'s quarantine (`work.rs:1447-1449`,
  `containers.rs:53-109`) then refuses the approval; unresolved records must keep refusing. I5
  (P2): the reaper releases only a Task's claim (`containers.rs:341`) and checks ownership only
  through `tasks.thread_id` (`:354`), so a lane whose launch answered `container_unconfirmed`
  keeps its claim after its removal is confirmed, and `arena_launch` would have to hand each
  uncertain lane to the reaper as `task_launch` does (`work.rs:5088`). Meeting them is lane-aware
  recovery in the reaper and a per-lane handoff, which the coordinating session's third rule takes
  out instead. What stays: `arena_preview` refuses any Isolation but Worktree, with "An arena runs
  each lane in its own worktree in this build. Launch a container lane on its own with Start agent
  run." Because an arena is reserved only on a Task that was never launched (D3), no container
  record names an arena's Task, and the quarantine `give_verdict` runs finds none. Unblocks with
  I5's required design and I1's container ordering.

## Spec claims checked and found false or imprecise

- Context, US1: "intent.prompt byte-identical" via `launch_prompt` is false as the tree stands
  (design note 2, Q5).
- Context, Siblings: "010 FR-006 clusters the Trace view by Task through `Task.thread_id`" is
  false; 010 FR-006 reads the sealed Run's `task_id` and says `Task.thread_id` holds only the
  current Thread (`specs/010-fleet-graph/spec.md:113`). US4's "reads `arena_lanes` beside
  `Task.thread_id`" is therefore unnecessary.
- US3 Independent Test: "lane B's peer emits `test.completed`" cannot happen on an ACP peer;
  only the Claude adapter emits `TestCompleted` (`claude/normalize.rs:1195`, `:1963`). The test
  uses a command the ACP adapter reports (`acp/normalize.rs:482`, `:523`), which becomes a parsed
  Block.
- Context: `tasks` columns cited at `store.rs:152-155` are inside migration step 3's SQL; the
  batch's `tasks` table is at `store.rs:842` (`:861-864` for the four columns). Facts unchanged.

Found false on 2026-11-17, after waves 0, 1 and 3 merged:

- Context, "`attempt_launch` refuses any tier but Worktree": false since spec 008. Container and
  gVisor launches run through a `Plan` retained at preview (`work.rs:4381-4389`, `:4498-4552`,
  `:4590-4629`). An arena takes one Isolation for every lane and each lane's preview composes its
  own Plan from its own profile; nothing in this plan assumed the worktree tier except note 8,
  which was added for it.
- Research R3, "`preview_launch` fetches and resolves the base itself": false since wave 0. The
  preview reads the base from disk and the attempt fetches (design note 6).
- Context, `LaunchDraft`: it now carries `effort` (`work.rs:3699`, spec 007); `ArenaDraft`'s
  lanes need it too (note 9).
- Context, "Claude `--disallowed-tools`, `crates/agent-runtime/src/runtime.rs:182-183`": the flag
  is written in `crates/agent-runtime/src/claude/mod.rs:493`.
- Tasks T018 and T022, "land in one commit because `exports.reachable.test.ts`": false. That test
  counts a test file as a referrer (`ui/src/lib/exports.reachable.test.ts:24-28`), so
  `ui/src/lib/arena.ts` can land with `arena.test.ts` before any surface reads it.
- Spec US2.2, "a lane is a child of the window, `work.rs:3946`": the line moved; the process is
  started by `attempt_launch`'s `start` callback (`work.rs:4630`) and registered by
  `register_launched_thread` (`commands.rs:5229`). The fact is unchanged.
- Review now has `ui/src/surfaces/review/VerdictBar.tsx` beside `useVerdict.ts`; the
  `disabledReason` is still decided in `useVerdict.ts` (`:5`, `:82-87`).

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| `arena_lanes.kind` beyond FR-002 | the judge needs a worktree, a Run with `task_id` and a Thread like any lane | a separate judge table duplicates every lane column and the claim path |
| `arena_lanes.note` beyond FR-002 | US1.2, US3.3 and the judge row each need a stored sentence | packing text into `outcome` mixes a state with prose |
