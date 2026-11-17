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
`:53`). One new step. Its number is fixed only when the first of specs 012, 030 and 031 lands; this
branch stays at 5 until then (part A; data-model.md, "The schema number"). Specs 002 and 013 also
claim a step; none is reserved.

**Testing**: `cargo test --workspace --no-fail-fast` with real temporary Git repositories,
in-memory board and ledger stores and ACP peers over real pipes (the `task_launch.rs` fixture,
`crates/tervin-app/tests/task_launch.rs:16-95`); `pnpm exec vitest run --maxWorkers=4` with jsdom
dom tests for the card, modal and Review.

**Target Platform**: macOS desktop (Tauri); Linux and Windows not claimed.

**Project Type**: desktop app (Rust host plus React webview).

**Performance Goals**: none new. A preview runs no fetch. A launch runs one `git fetch` and then
up to four sequential `git worktree add` calls and agent starts, bounded by `MAX_ARENA_LANES`
(design note 6; research R3). Review's listing reads one tree per lane of each open arena it shows
(I11); that cost is unmeasured and is not claimed to be acceptable at scale.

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
├── model.rs        # Arena, ArenaPhase, ArenaPick, ArenaLane, LaneOutcome, LaneCheckout
└── store.rs        # arenas and arena_lanes in the batch; reserve_arena and the lane steps;
                    # pick_arena_lane; end_arena_lane; set_lane_checkout; claim_task_launch,
                    # port allocation, decide_verdict and delete_task read the arena
crates/tervin-app/src/
├── work.rs         # ArenaDraft, ArenaPreview, ArenaLaunched, MAX_ARENA_LANES, Arenas,
                    # preview_arena, attempt_launch over a launch slot, arena_preview,
                    # arena_launch, arena_pick, give_arena_verdict, lane cleanup in archive
                    # and delete, TaskCard.arena, GateReview.arena and trees, trace lane line
├── state.rs        # AppState gains `arenas` beside `launches` (state.rs:968, :1307) and
                    # `arena_guard` beside `verdicts` (:970)
├── commands.rs     # thread_stop (:6214) takes the arena guard and keeps a lane's checkout
└── lib.rs          # generate_handler! registers the three commands
crates/git-service/src/lib.rs   # resolve_tree beside resolve_commit (:484)
crates/tervin-app/tests/
├── arena_launch.rs   # new (US1)
├── arena_verdict.rs  # new (US3)
└── run_trace.rs      # extended (US4)
ui/src/lib/
├── api.ts          # ArenaDraft, ArenaPreview, ArenaLaunched, ArenaView, TaskCard.arena,
                    # GateReview.arena and trees, reviewedPick on the two verdict wrappers,
                    # three new invoke wrappers
├── arena.ts        # pure lane words (cost, state, card pill)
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

*Amended 2026-11-17 after round 1. Notes 1 to 3 and 6 to 9 are rewritten; note 5 is deferred; notes
10 and 11 are new.*

1. **The claim is the slot, and the slot proves membership.** `attempt_launch` (`work.rs:4346`)
   calls `board.claim_task_launch` (`:4446`), `crate::ports::allocate_for_launch` (`:4557`),
   `board.finish_task_launch` (`:4642`) and `board.release_task_launch` (`:4720`), all keyed on
   `tasks.thread_id`. A private `LaunchSlot` argument selects which store method each step calls:
   `Task`, which the single launch passes with its behaviour and tests unchanged, or `Lane { arena,
   lane, base }`. A lane's claim is not made in the attempt: `reserve_arena` made it for every lane
   before the first attempt (part A, B1), so the lane slot's claim step is a membership check and its
   port, finish and failure steps are `allocate_arena_lane_port`, `finish_arena_lane` and
   `fail_arena_lane`. SC-004 names only the verdict functions, so `attempt_launch` may change.
2. **One prompt, one snapshot, the retained bytes** (I12). `launch_prompt` (`work.rs:4273-4294`)
   writes `Branch:` and `Port:` lines, and `attempt_launch` recomposes the prompt with the allocated
   port (`:4565-4574`). One renderer gains an arena mode that writes the two lines lane-neutrally
   ("the branch checked out in your working directory", "the number in the PORT environment
   variable"), which is true because `LaunchConfig::with_port` sets `PORT` and `TERVIN_PORT`
   (`crates/agent-runtime/src/runtime.rs:439-449`) and each lane's working directory is its own
   worktree. Ordinary launches keep their lines. `preview_arena` refuses the whole preview unless
   every lane's preview read the same Task row, criteria and Spec approval hash and rendered the
   same bytes; equal base SHAs alone do not establish that. The ticket retains those bytes, and a
   lane attempt submits them unchanged: the lane slot skips the recomposition at `:4565-4574`. The
   lane's branch and port are on its lane row and its Run's `branch` column.
3. **`give_verdict` is wrapped; the arena closes in the verdict's transaction** (I1, I3; B3, B4).
   `task_verdict` (`work.rs:1245`) and `answer_review_gate` (`:1342`) call `give_arena_verdict`,
   which under the arena guard (note 10) validates everything first, stops and ends the losers
   this window holds, calls `give_verdict` (`:1368`) unchanged, then reads from the arena whether
   the verdict was recorded and, after Approve, removes the losers' checkouts non-force with their
   branches kept. `decide_verdict` (store) closes the arena and ends the picked lane inside the
   verdict's own transaction (part A). Without the arena check, Approve on an unpicked arena would
   record an approval and merge nothing, because `squash_for_verdict` returns `Ok(None)` when the
   Task has no worktree, branch or Thread (`:1609-1612`); the check refuses it in the store, and
   the wrapper refuses it first with "Pick a lane first". contracts/ipc.md has the steps.
4. **Trace clustering already works.** Spec 010 FR-006 clusters by the `task_id` of each sealed
   Run (`specs/010-fleet-graph/spec.md:113`), and every lane Run carries the Task through
   `caused_by` (`work.rs:4441-4445`). US4 needs a test, not a join (research R9).
5. **Evidence is recorded when observed.** *Deferred with per-lane evidence (D1).* The Thread event
   pump (`commands.rs:5340`) gains nothing in 031.
6. **The launch fetches once, bound to the retained preparation** (I8). Since wave 0 a preview runs
   no fetch (`work.rs:4011`, `a_launch_preview_runs_no_fetch` at `tests/task_launch.rs:145`) and
   each attempt fetches and refuses a base that moved (`work.rs:4390-4403`). N attempts would fetch
   N times, and a base moving between lane A's fetch and lane B's would refuse B after A started.
   `arena_launch` fetches once and checks the retained `base_sha` before reserving, and that check
   returns a private `CheckedBase` that only it constructs; `LaunchSlot::Lane` carries a reference
   to it, and an attempt holding one skips its own fetch and base check. No caller-controlled flag
   exists, and the single launch fetches as it does today. `SECURITY.md`'s `git-service` row
   (`:153`) gains "once per arena launch" in T016, in the commit that builds it; the fetch's
   destinations, payload and consent do not change.
7. **Lanes are owners before the pick, and lane cleanup never retires a branch** (I4, I6). Stop
   Thread recognizes a lane by its Thread or its checkout path on the lane row, stops it with
   `stop_confirmed`, ends its claim once confirmed, and answers `WorktreeOutcome::Kept` naming the
   Task and lane; `retire_unowned_worktree` (`work.rs:1727-1752`) and `retire_worktree`
   (`commands.rs:4281-4317`), which deletes a branch with `git branch -d`, are never reached for a
   lane. Archive enumerates the lanes
   and removes each ended lane's present checkout non-force through `remove_thread_worktree`
   (`work.rs:1661`) with no branch deletion. `task_delete` confirms present checkouts against git's
   worktree list, then the store refuses while a claim is open or a checkout present.
8. **Container lanes and the verdict's quarantine.** *Deferred (D5).* An arena's lanes are
   worktrees; `arena_preview` refuses any other Isolation.
9. **Effort per lane** (I9). Spec 007 added `effort` to `LaunchDraft` (`work.rs:3699`) and the
   preview refuses one the runtime does not offer (`:4156-4161`). `ArenaDraft.lanes[]` carries
   `effort` beside `model`; each lane's pair is checked against its own runtime at preview and
   again at submission, by the checks `preview_launch` and `attempt_launch` already make
   (`:4156-4161`, `:4358-4380`). Two lanes differing only in effort are a sound comparison, and
   identical selections are a sound repeated attempt. The effort is on the lane row and drawn
   beside each lane's model.
10. **The arena guard and the lock order** (I1). `AppState` gains `arena_guard: tokio::sync::Mutex<()>`
    beside `verdicts` (`state.rs:970`). Taken first, and held for the whole command, by
    `arena_launch`, `arena_pick`, `give_arena_verdict` (that is, `task_verdict` and `gate_answer`),
    `thread_stop`, `task_archive` and `task_delete`. The order is: `arena_guard`, then `verdicts`
    (taken inside `give_verdict` at `work.rs:1375`, inside `archive_with_cleanup` at `:1755`, and by
    `thread_stop` at `commands.rs:6219`), then the board's connection mutex (inside each store call,
    on a blocking worker), then the `threads` and `worktrees` locks (never held across an `await` or
    a store call). Nothing that holds `verdicts` takes `arena_guard`, and the wrapper never holds
    `verdicts` while calling `give_verdict`, which takes it itself. One guard for the window rather
    than one per Task: an arena launch holds it for up to four agent starts, so a Stop Thread or a
    verdict on any Task waits for that launch to finish; that cost is accepted and unmeasured.
    Because only the app process runs `arena_launch`, an arena found in `launching` by a command
    holding the guard is one whose launch was interrupted (part A).
11. **One logical owner of the Task** (B3). Part A, "Who owns the Task", is the rule; the host never
    writes `tasks.thread_id`, `branch`, `worktree` or `port` for an arena except through
    `pick_arena_lane`, and never ends a lane's claim except through `fail_arena_lane` (an attempt it
    saw return before start), `end_arena_lane` (a stop it confirmed) or the verdict.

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
  lanes only. *Round 1 accepted it (I12) with one shared renderer, one snapshot across the lanes'
  previews, and the retained bytes submitted unchanged: design note 2.*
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
  *Round 1 accepted it (I9), each pair checked against its own runtime and drawn beside its lane.*

## Protected surfaces

CLAUDE.md requires a plan and a review before the rules engine's policy, approvals or audit, the
ledger's seal, the SQLite schema, the IPC command surface or the shell-integration hooks change.
This feature touches two of them. Each part says exactly what changes and which tasks wait on it;
each has one brief per review round, run read-only by the coordinating session, and at most three
rounds (the coordinating session's second rule).

### Part A: the board's SQLite schema and the store methods that write it

Briefs: round 1, `docs/superpowers/plans/2026-11-17-031-review-brief-board-schema.txt` (NO-GO,
`reviews/board-schema-review-round1.md`); round 2,
`docs/superpowers/plans/2026-11-17-031-review-brief-board-schema-round2.txt`. Tasks T004 to T007;
transitively every task that reads lanes. T028 is deferred (D1). *Amended after round 1: every
paragraph below replaces the first version; the findings each one meets are named in it.*

**Tables.** `arenas` and `arena_lanes` in the `CREATE TABLE IF NOT EXISTS` batch beside `verdicts`
(`crates/tervin-work/src/store.rs:964-973`), columns, keys, phases and states exactly as
`data-model.md`. No `UPGRADES` entry. An arena has an identity, its members, its one pick and a
phase that tells launch preparation (`launching`) from picking (`open`) from a recorded verdict
(`closed`, with the verdict's id) (B2). There is no `kind` column and no evidence table (D1, D2).

**The number (B5).** Fixed only when the first of specs 012, 030 and 031 lands. Until then this
branch keeps `SCHEMA_VERSION` at 5: its store tests run on fresh in-memory files, where the batch
runs at any number, and a build of it against a file stamped 5 creates nothing and stamps nothing.
The landing commit is rebased onto whichever sibling landed first and takes the number free then. A
shaped repair is written only if a kept file was given an earlier shape of these tables by a
development build; T006 records whether one was. data-model.md, "The schema number", has the four
rules.

**Who owns the Task (B3).** One logical owner at every moment.

- Before an arena: the Task's own claim, `tasks.thread_id`, as today.
- From reservation to the verdict: the arena. Each lane whose claim is open is the claim on its own
  agent, and `claim_task_launch` refuses while the Task has an arena that is not `closed` or a lane
  whose claim is open. After the pick, `tasks.thread_id` names the picked lane's Thread: an alias of
  that lane's claim, written by the pick in the transaction that records it, never a second claim.
- At the verdict, in `decide_verdict`'s own transaction: the arena closes with the verdict's id and
  the picked lane ends `won`, handing its ownership to `tasks.thread_id` exactly as after a single
  launch. That column is kept on Approve, Reject and a live Send back and cleared on a Send back
  whose Thread is not live (`store.rs:2432-2440`); `recover_ended_return` (`:2507-2571`) clears it
  later on the conditional path and touches only `tasks`, because the arena and its picked lane
  are already ended. So neither Send back path leaves a lane open (B3's two inputs).
- Losing lanes this window holds are stopped, confirmed, and ended `stopped` before the verdict
  (part B). A losing lane no window holds keeps its claim (below).

**The operations (B1, B4, B4a).** Each is its own immediate transaction; "member" means the lane's
`arena_id` is the arena named.

| Operation | Refused unless, inside the transaction | Writes |
|---|---|---|
| `reserve_arena(expected, criteria, approved_hash, lanes)` (B1) | the checks `claim_task_launch` makes today, moved into one private helper both call (`:1759`, `:1763-1806`); the Task's `thread_id`, `branch`, `worktree` and `port` all NULL; no `arenas` row for the Task; 2 to 4 lanes with distinct letters | one `arenas` row, `launching`; one `arena_lanes` row per lane, `claimed`, checkout `absent`, with the thread id, branch and worktree its preview named |
| `claim_task_launch` | today's checks, plus: no arena of the Task that is not `closed`, and no lane whose claim is open | unchanged |
| `allocate_arena_lane_port(lane)` | the lane is `claimed` and a member of a `launching` arena | the lane's `port` |
| `finish_arena_lane(lane, role, isolation)` | the lane is `claimed` and a member of a `launching` arena; no pending verdict departure (`:1759`'s check) | the lane `running`, checkout `present`; the arena's first finish moves the Task to `in_progress` with one transition row and writes `role_id` and `isolation`, in the shape of `finish_task_launch` (`:1872-1882`) |
| `fail_arena_lane(lane, allocated_port, checkout, note)` | the lane is `claimed` and a member of a `launching` arena; the host saw the attempt return before its agent started | the lane `failed` and ended; the number its attempt allocated released; `checkout` as git's removal left it; the host's sentence in `note` |
| `open_arena(arena)` | phase `launching` | `open`, or `closed` when every lane is `failed` |
| `pick_arena_lane(arena, lane, actor)` (B4) | `actor` is `MoveActor::Person`; phase `open`; no pick yet; the lane is a member; the Task is `in_review`, not archived, with exactly one pending Pr gate; the Task's four launch columns NULL | the arena's `picked_*` columns; the lane's `thread_id`, `branch`, `worktree` and `port` onto `tasks` |
| `end_arena_lane(lane)` | the lane's claim is open; the caller confirmed its agent stopped | the lane `stopped` and ended; checkout unchanged |
| `set_lane_checkout(lane, checkout, note)` | the lane's claim is ended; `checkout` is `absent` or `present` | `checkout` and `note` |
| `decide_verdict` (B3, B4) | today's checks (`:2364-2505`); and, when the Task has an arena that is not `closed`: Approve and Send back need phase `open`, a pick, and `tasks.thread_id` equal to the picked lane's Thread; Reject needs neither | today's writes; the arena `closed` with this verdict's id; the picked lane, if any, `won`, ended if a stop had not already ended it, checkout `task` |
| `delete_task` (B7) | no lane of the Task's arena with its claim open or its checkout `present` | today's delete, now inside an immediate transaction; the cascades take the arena and its lanes |
| `release_task_launch`, `finish_task_launch`, `recover_ended_return`, `set_criteria` | unchanged | unchanged |

The snapshot is checked once, at reservation. A lane step presents membership and never re-reads
the Task: lane B starts on the snapshot the person consented to after lane A moved the Task to
`in_progress` (B1's input), and an edit made after the preview is never accepted on B's behalf.

`decide_verdict` is a store method and this part's surface; SC-004 names `give_verdict`,
`squash_for_verdict` and `cleanup_approved`, which part B leaves untouched. The arena check runs
before the squash in `before_commit`, so an Approve whose squash fails rolls the arena's close back
with the rest. A pick after an approval committed finds the arena `closed` and is refused (B4's
input); a pick while a verdict is being prepared waits on the arena guard (part B).

*Delayed calls.* A finish, failure or port allocation arriving after its arena left `launching`
matches no `claimed` member of a `launching` arena and is refused; the host reports it against
that lane and ends nothing (part B). An end for an ended lane is refused and changes nothing. A pick
after the verdict is refused (B4).

*Competing connections.* Two reservations of one Task serialize on SQLite's write lock, and the
second finds the `arenas` row. A reservation and a `claim_task_launch` exclude each other through
the launch-record and open-arena checks, in either order. A reservation and a `delete_task` exclude
each other: delete finds the reservation's open claims, or reservation finds no Task. A pick and a
`decide_verdict` exclude each other through the phase.

*No agent without an owner, and no two owners.* A lane's claim ends only on a failed attempt the
host saw return before its agent started, a stop this window confirmed, or the verdict that hands
the picked lane to `tasks.thread_id`. `tasks.thread_id` is NULL until the pick and is written then
only as the alias of a lane whose arena still owns the Task; `claim_task_launch` refuses on the
arena whatever that column holds.

**What a claim nobody holds costs (D4).** A lane whose Thread no window holds (the app restarted or
crashed while it ran, or a launch was interrupted between reservation and `open_arena`) keeps its
claim, because nothing observed it stop and I6 forbids a window's missing observation from
releasing ownership. Its Task can still be given a verdict (an interrupted, `launching` arena only
Reject, since it cannot be picked) and archived. It cannot be launched again or deleted, and the
lane keeps its port. Today's single launch has the weaker form of this: a killed process leaves a
thread id to reconcile (`store.rs:1739-1740`), and `task_delete` passes it when this window holds no
such Thread (`crates/tervin-app/src/work.rs:2911`).

**Ports (B6, B6a).** An arena is reserved only on a Task whose four launch columns are NULL, so
`tasks.port` is NULL from reservation until the pick writes the winner's (FR-004), and no earlier
allocation has to pass into an arena: that case is refused and deferred with a second arena (D3).
The refusal: "This Task was launched before. An arena starts from a Task that has never been
launched: file a new Task for it." `taken` counts `tasks.port` and every lane whose claim is open or
whose checkout is `present` (data-model.md, "Ports"); the exhaustion sentence names lane
allocations and how each kind is released. Exhaustion stays reachable in principle: 16,384 numbers,
held only by Tasks and by lanes whose checkouts git still holds.

**Deletion (B7).** As the table: refused while a lane's claim is open or its checkout is
`present`, with "Lane B of <key> <still has its claim: its agent may be running | still has its
checkout at <path>>. Stop its Thread, or archive the Task to remove its checkout, before deleting
it." Part B's `task_delete` first confirms each `present` checkout against git's own worktree list,
so a checkout the person removed by hand is recorded `absent` (git's observation) rather than
refusing for ever.

**Not in this schema.** Per-lane evidence and the judge (D1, D2), which is how B8 to B12 are met.
`set_criteria` (`:2125-2147`) is unchanged: no 031 row references a criterion, so its
delete-and-reinsert removes nothing of 031's. Every write above is an INSERT or a conditional
UPDATE; none is `INSERT OR REPLACE` (docs/ARCHITECTURE.md:389-401).

### Part B: the IPC command surface

Briefs: round 1, `docs/superpowers/plans/2026-11-17-031-review-brief-ipc.txt` (NO-GO,
`reviews/ipc-review-round1.md`); round 2,
`docs/superpowers/plans/2026-11-17-031-review-brief-ipc-round2.txt`. Tasks T008 to T012, T014,
T019, T020, T025 to T027, T029, T048, T049 and T051 to T053; transitively every UI task that calls
them. T034
and T050 are deferred (D2, D5). *Amended after round 1; contracts/ipc.md is the contract and has
every shape, refusal and step.*

- **New commands** `arena_preview`, `arena_launch`, `arena_pick` in `crates/tervin-app/src/work.rs`,
  registered in `generate_handler!` (`crates/tervin-app/src/lib.rs`, beside `work::launch_preview`
  and `work::task_launch` at `:1242-1243`), with `invoke()` wrappers in `ui/src/lib/api.ts` beside
  `launchPreview` and `taskLaunch` (`:5567-5568`). No judge field (D2).
- **Changed shapes.** `task_verdict` (`work.rs:1245`) and `gate_answer` (`:1262`) gain
  `reviewed_pick` and call `give_arena_verdict`; `gate_list` (`:1220`) returns `GateReview.arena`,
  with the pick the verdict must name, and `GateReview.trees`; `task_list` (`:1051`) returns
  `TaskCard.arena`. `useVerdict.ts` (`:98-100`) sends the listed pick.
- **Changed behaviour, same shape.** `thread_stop` (`commands.rs:6214`), `task_archive`
  (`work.rs:1104`) and `task_delete` (`:1110`) take the arena guard and are lane-aware (design
  note 7).
- **The guard** (I1): design note 10, with the lock order.
- **The verdict** (I1, I2, I3): validate everything, including the reviewed pick, before stopping
  anything; stop and end the losers this window holds, confirmed; call `give_verdict` unchanged;
  read "recorded" from the arena; after Approve remove the losers' checkouts non-force and keep
  their branches; report a later failure without inviting another approval (contracts/ipc.md,
  "Verdict on an arena"). A replacement pick is refused while a Pr gate is pending, and so is any
  pick on an archived or terminal Task or during a verdict (D3; part A's pick precondition).
- **Stop, archive, delete** (I4, I6): design note 7; contracts/ipc.md has the sentences.
- **The launch** (I7, I8, I10, I12): one ticket binding the whole ordered draft and the retained
  preparation; one fetch yielding `CheckedBase`; `reserve_arena`; per-lane attempts that submit the
  retained bytes; an `ArenaLaunched` that names every started lane with its Thread, placement and
  its own problems, and registers it, and never marks a started lane `failed`. The press reads
  "Launch N agents" and the window says each agent uses its own model's quota.
- **Review's trees** (I11): read in `gate_list` only, on its existing blocking worker, for an open
  arena's lanes; a tip that does not resolve is unavailable; equal trees mean identical committed
  diffs and nothing about uncommitted files. Unmeasured; batching by tip commit waits on a
  measurement.
- **What the host composes for each lane**: the arena-mode prompt lines (note 2), one fetch per
  arena (note 6), `effort` per lane (note 9), and `intent.arena = {lane, of}` on each lane's sealed
  Run.
- **Nothing passes between agents** (I13): no lane's output, diff or file contents is sent to
  another lane; with the judge deferred, no agent is given another's worktree path.

### Not touched

- **The rules engine.** This feature adds no policy, approval or audit path, and never answers
  `allow` through a Claude Code hook. (The judge, whose read-only set spec 012 would enforce, is
  deferred, D2.)
- **The ledger's seal.** Each lane's Run is an ordinary sealed Run written by `append_run`; the
  only difference is one more key in its `intent` JSON. A pick is four columns of its `arenas` row,
  never a Ledger row (ruling AF).
- **The workspace schema** (`block-engine`) and **the shell-integration hooks**: no change.
- **Outbound calls.** No new one. The launch's `git fetch` is the existing `git-service` row of
  `SECURITY.md`, run once per arena launch (note 6); T016 adds those words to that row.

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

Found by review round 1 on 2026-11-17, and corrected in this amendment:

- Research R3, "`preview_launch` fetches and resolves the base itself", and this plan's
  performance paragraph, "up to four `git fetch` calls inside one preview", described the tree
  before wave 0 (I8). Both now say a preview runs no fetch and a launch runs one.
- `arena_picks` "append-only; the newest row is the pick" let a pick land after the approval it
  should have preceded (B4). An arena now takes one pick, held on its own row.

Found when this plan was written, 2026-11-04:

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
| An `arenas` table, which FR-002 does not list (round 1, B2) | an arena needs an identity, its members, a phase and one pick; lanes keyed only by Task cannot tell one arena from another or launch preparation from picking | phase columns repeated on every lane row disagree with each other mid-transition; a Task column would put arena state on every Task |
| `arena_picks` folded into `arenas` (FR-002 lists it as a table) | an arena takes one pick (D3), so the pick is four columns of its arena | an append-only table whose newest row is the pick is what let a pick land after an approval (B4) |
| `arena_lanes.note` beyond FR-002 | US1.2 and US3.3 each need a stored sentence: the host's failure, git's refusal | packing text into `outcome` mixes a state with prose |
| `arena_lanes.effort` and `checkout` beyond FR-002 | effort differs per lane (I9); whether git still holds a lane's checkout decides deletion and port reuse (B6a, B7) | `ended_at` alone says a claim ended, not that its checkout is gone |
| *Removed after round 1:* `arena_lanes.kind` | the judge is deferred (D2) | |
