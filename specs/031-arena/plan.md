# Implementation Plan: Arena, best-of-N across hosts

**Branch**: `031-arena` | **Date**: 2026-11-04 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/031-arena/spec.md`

## Summary

One Task launches 2 to 4 candidate lanes, each a full worktree launch on its own profile and
model, from one base commit and one consented prompt. The board draws every lane on the one card,
Review draws per-lane evidence and an optional read-only judge's recommendation, a person picks a
lane, and the pick copies the winner's four launch columns onto the Task so the existing verdict
path (`give_verdict`, `squash_for_verdict`, `cleanup_approved`) runs unchanged on it. Losers are
removed non-force after Approve and their branches are kept.

The approach reuses the single-launch composition rather than building a second one:
`preview_launch` is called once per lane, `attempt_launch` is generalised so its claim, port,
finish and release steps can target either the Task (today) or an arena lane row (new), and the
verdict path is wrapped, not edited. New state is three board tables in one schema step.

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
| I Honesty | Lane cost words come only from observed `cost.updated` fields (research R7); a lane this window never saw says "not observed running in this window"; `observed passing` needs a named test and a Block or `test.completed` (R6); a judge without an enforced tool set is drawn "observed" (012 not landed). | Pass |
| II Real-thing testing | `arena_launch.rs` and `arena_verdict.rs` use real Git repositories, real ACP peers over pipes, real board and ledger stores; tests named as claims. Tests that need `python3` or `git` return early when absent, as `task_launch.rs:189-205` does. | Pass |
| III Consent | One preview shows the one prompt that every lane receives; the press binds to the preview ticket; `.tervin/` content cannot raise the lane count (US1.4). | Pass |
| IV Gate integrity | Schema step and three new IPC commands: a plan and adversarial Codex review task precedes each (T002, T003). The judge's read-only set is enforced per host only after 012 FR-005; until then it is drawn "observed". | Pass, with review tasks |
| V Out-of-process | No plugin, no in-process extension. | Pass |
| VI Host neutrality | Lanes are profiles behind `AgentRuntime`; nothing below the adapter knows which host a lane runs; a lane never switches host. | Pass |
| VII One list | `MAX_ARENA_LANES` defined once in `tervin-app` and sent to the UI in the preview (no second literal); lane letters derived from one function. | Pass |
| VIII Smallest change | Reuses `preview_launch`, `attempt_launch`, `Launches`'s bounded-ticket pattern, the verdict path, sealed Runs; trace clustering needs no code (research R9). Two columns beyond FR-002's list are justified in Complexity Tracking. | Pass |

Post-design re-check (after data-model.md and contracts/): unchanged, all Pass.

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
├── state.rs        # AppState gains `arenas` beside `launches` (state.rs:945, :1260)
├── commands.rs     # Thread event pump (commands.rs:4726) records lane evidence
└── lib.rs          # generate_handler! registers the three commands (lib.rs:1077)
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

**Structure Decision**: no new Rust module. FR-001 places the IPC in
`crates/tervin-app/src/work.rs`, which already owns the launch composition and the verdict path,
so no row is added to the module census in `ui/src/lib/docs.cratemap.test.ts`. The UI gains one
`ui/src/lib` module (`arena.ts`), which `exports.reachable.test.ts` will hold to having outside
readers, and one hook file in the Review folder.

## Design notes the tasks depend on

1. **The claim is the slot.** `attempt_launch` (`work.rs:3806`) calls `board.claim_task_launch`
   (`:3860`), `crate::ports::allocate_for_launch` (`:3916`), `board.finish_task_launch` (`:3958`)
   and `board.release_task_launch` (`:3997`), all keyed on `tasks.thread_id`. The arena needs the
   same four steps keyed on an `arena_lanes` row. The plan adds a private `LaunchSlot` argument
   (`Task` or `Lane { lane_id }`) that selects which store method each step calls; the single-launch
   caller passes `Task` and its behaviour and tests are unchanged. SC-004 names only the verdict
   functions, so `attempt_launch` may change.
2. **One prompt, byte-identical.** `launch_prompt` (`work.rs:3768-3789`) writes `Branch:` and
   `Port:` lines, and `attempt_launch` recomposes it with the allocated port (`:3923-3931`). Lanes
   differ in both, so per-lane prompts cannot be byte-identical as the tree stands. Plan default
   (open question Q5): an arena lane's prompt writes those two lines lane-neutrally ("the branch
   checked out in your working directory" and "the number in the PORT environment variable"), which
   is true because `LaunchConfig::with_port` sets `PORT` and `TERVIN_PORT`
   (`crates/agent-runtime/src/runtime.rs:242-249`) and the lane's cwd is its own worktree. The
   lane's branch and port are recorded on the lane row and the Run row (`run.branch`), never lost.
3. **The verdict is wrapped, not edited.** `give_arena_verdict` refuses `arena_unpicked` before a
   pick, calls `give_verdict` (`work.rs:1325`) unchanged, then stops and removes losers (Approve),
   stops losers (Send back), or keeps everything (Reject). `task_verdict` (`:1203`) and
   `answer_review_gate` (`:1299`) call the wrapper instead of `give_verdict`; the wrapper is a
   pass-through for a Task with no lanes. `archive_with_cleanup` (`:1667`) gains lane worktree
   removal for a cancelled Task. Without the guard, Approve on an unpicked arena would record an
   approval and merge nothing, because `squash_for_verdict` returns `Ok(None)` when the Task has no
   worktree, branch or Thread (`:1550-1552`).
4. **Trace clustering already works.** Spec 010 FR-006 clusters by the `task_id` of each sealed
   Run (`specs/010-fleet-graph/spec.md:113`), and every lane Run carries the Task through
   `caused_by` (`work.rs:3851-3859`). US4 needs a test, not a join (research R9).
5. **Evidence is recorded when observed.** The Thread event pump (`commands.rs:4706-4728`) already
   turns agent commands into parsed Blocks (`agent_blocks.rs:193-219`). A lane's Block whose tests
   pass and whose command names a criterion's `test_name` writes an `observed_passing` row; a
   judge's `thread.completed.result` writes `reported` rows from a fixed line format (research R6).
   Recording at observation keeps evidence when Thread events are pruned.

## Dependencies on unbuilt specs

| Spec | What this feature needs from it | Tasks that wait |
|---|---|---|
| 012 US1, FR-003 | `task_launch` refusal under an open Plan gate, reused by `preview_arena` | T039 |
| 012 US3, FR-002, FR-005 | `Role.tools` and per-host enforcement; a judge Role must have `{read}` | T033, T034, T035 |
| 012 US4, 028 FR-006 | handoff arena (`kind: "handoff"`, `bundle_sha256`, `handoff.sent` per lane) | T044, T045 |
| 002 FR-007 | `routes` table; one row per lane | T040, T041 |
| 005 FR-001, FR-003 | Role on every lane's Thread row; Role instructions in the prompt | T042, T043 |
| 013 US2 | merge queue row prefix for the winner; until then Approve squashes as today | T046 |
| 010 FR-003, FR-006 | Trace cluster derivation; US4's fleet assertion | T038 |
| 023 FR-002 | same-provider judge sentence under the opt-in rule | T035 |

Nothing in US1's core, US2 or US3's person-pick path waits on another spec.

## Open questions

Carried from the spec, with the default the spec states. None is resolved here.

- **Q1 (spec Decision 1, NEEDS CLARIFICATION)**: loser branches on Approve, keep or delete?
  Default: keep (FR-008); `delete_branch` refuses unmerged commits (`lib.rs:722-733`).
- **Q2 (spec Decision 2)**: the Candidates control and per-lane Model blocks, the lane rows on
  the card, and the Arena section in Review are design gaps. Default: build as composed in the
  spec's Design authority table, named for the owner to draw.
- **Q3 (spec Decision 3)**: the card's one pill reads the arena's state. Default: as the spec
  says; per-lane pills only on lane rows.
- **Q4 (spec Decision 4)**: one Role for every lane. Default: one Role.

Raised by planning against the tree (each has a default the plan uses; the owner may overturn):

- **Q5**: `intent.prompt` cannot be byte-identical across lanes while the prompt names the
  branch and port (design note 2). Default: lane-neutral `Branch:` and `Port:` lines in arena
  lanes only.
- **Q6**: the spec names no command that launches a judge Thread. Default: `ArenaDraft.judge:
  bool` on `arena_preview`/`arena_launch` (one lane, the judge's profile and Role) rather than a
  fourth command; another IPC shape is in the adversarial review's scope (T003).
- **Q7**: `arena_lanes` needs two columns FR-002 does not list: `kind` (`candidate` or `judge`,
  so the judge's own worktree, port and Run reuse the lane path) and `note` (the host's failure
  sentence, git's refusal words, the judge's verbatim recommendation). Default: add both.
- **Q8**: US2 says "not reported where the adapter declares `cost_reporting` below Supported";
  the tree's rule is evidence, never configuration (`ui/src/surfaces/terminal/useThreads.ts:155-164`).
  Default: evidence; "not reported" when no snapshot field is present. The spec's fixture
  (ACP reports nothing) yields the same words either way.
- **Q9**: `TestSummary` carries no test name (`crates/block-engine/src/model.rs:152-157`) and
  `test.completed` carries `suite`, which the Claude adapter sets to the command
  (`crates/agent-runtime/src/claude/normalize.rs:1195-1196`). Default: a criterion is matched when
  the Block's `command` or the event's `suite` contains `Criterion.test_name`.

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
  batch's `tasks` table is at `store.rs:789`. Facts unchanged.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| `arena_lanes.kind` beyond FR-002 | the judge needs a worktree, a Run with `task_id` and a Thread like any lane | a separate judge table duplicates every lane column and the claim path |
| `arena_lanes.note` beyond FR-002 | US1.2, US3.3 and the judge row each need a stored sentence | packing text into `outcome` mixes a state with prose |
