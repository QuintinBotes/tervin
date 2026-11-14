# Phase 3: the work model and the board

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:subagent-driven-development to
> implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a Spec is a file in the repository with state in SQLite, a Task is a card on a
board that can be launched into a worktree and answered with a verdict, and a Run can be
traced back to the Task and the Spec that caused it.

**Architecture:** one new crate, `tervin-work`, owns the vocabulary, the transition table and
the persistence for specs, tasks, roles, gates and verdicts. `block-engine` gains a read-only
parser for the spec file under its existing no-write guard. `tervin-app` gains the command
group and the flows that compose git, the runtime and the ledger. Three surfaces are built or
migrated in `ui/src/surfaces/`, and `ui/src/lib/board.ts` mirrors the transition table so a
drag is refused in the interface for the same reason the Rust side refuses the write.

**Tech stack:** Rust 1.82 MSRV, rusqlite bundled, Tauri 2, React 19, the Glow component
library, vitest and cargo test.

**Spec:** `docs/superpowers/specs/2026-09-01-tervin-v3-glow-design.md`, sections 6, 7, 8 and
the Worktree arm of 9, with the decision log in section 2.

## Global Constraints

- No em-dash (U+2014) on any added or rewritten line, in code, comments, tests, documents or
  a commit message. No bare " : " or " - " as a dash substitute in prose. **Check it with
  `git add -A` first**, because `git diff` alone never shows an untracked file, so the usual
  `git diff | grep '^+' | grep -c` is blind to every file a task creates. Task 2 found two
  em-dashes in a new module that the recipe in this plan would have passed.
- Every commit ends with a `Verified:` paragraph naming each command run and its last line,
  then the trailers `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>` and
  `Claude-Session: https://claude.ai/code/session_015sLQQJTUfXwGkmoyb93E8q`.
- **Every task's commit updates `docs/superpowers/TODO.md`'s line for that task in the same
  commit.** The list's own first rule, and the habit `4439347` recorded breaking.
- The honesty rule decides every pixel and every sentence: a capability is `Supported` only
  when it has been observed working, an absence says why, and an observation is never
  presented as a gate.
- Tests are named as claims about behaviour and are run against the real thing: real
  temporary git repositories, a real SQLite file, a real xterm where a terminal is involved.
- `pnpm exec vitest run --maxWorkers=4`, `cargo test --workspace --no-fail-fast`, `pnpm lint`
  and `pnpm typecheck` before any task is called done. macOS has no `timeout`.
- Four consistency tests bind two halves each and force atomic commits: `ipc.registered`
  (a registered command needs an `invoke()` caller), `exports.reachable` (a `ui/src/lib`
  export needs a reader outside its module), `empty.dom` (set equality over the surfaces on
  disk and the `UNBUILT` table), `docs.cratemap` (every crate and every module named in both
  `CLAUDE.md` and `docs/ARCHITECTURE.md`). Rust and UI halves land together or not at all.

---

## The rulings this plan makes, because the spec does not

A plan that repeated the specification's gaps would hand each one to whichever implementer
reached it first. Twelve are closed here, each with what it costs if the ruling is wrong.

**R1. The ledger's seal keeps every existing row valid.** Section 8.3 puts `task_id` and
`spec_hash` "inside the hash chain", and `Run::canonical` is positional and unversioned, so
appending two fields rewrites the bytes of every row ever sealed and every existing ledger
would verify as broken at seq 1. The two fields are pushed **only when present**: a row with
neither produces exactly the bytes it produces today, and a row with either produces those
bytes plus the field and its NUL. Neither may ever be `Some("")`, which is what keeps absence
and emptiness apart, the same rule the `exit_code` comment already argues one line above.
*Cost if wrong:* a ledger that verifies when it should not, which is why Task 3 carries an
adversarial review and a test that opens an existing ledger written before the change.

**R2. The board's identifier is `TaskId` and the background one is renamed.** `tervin-core`
exported a `TaskId` with the prefix `tsk` for background work, and section 3 retires the
surface that noun was named for. That identifier became `BackgroundTaskId` in Task 1, one
mechanical commit that changed nothing else, and `work.rs` takes the plain name. *Cost if
wrong:* a wide rename to undo, which is why it is first and alone.

**R3. The transition table is Tervin's, seeded from Forge's.** Section 8.4 says "Forge's
`TASK_STATUS_TRANSITIONS` verbatim", and verbatim breaks two of the spec's own flows: decision
28's send-back fallback needs `in_review` to `ready_for_agent`, and decision 25 puts every
Task under an unapproved Spec in `backlog`, which a drag into In progress must be able to
leave. Forge's table is the base; each added edge is written with the flow that demands it
beside it, and `board.transitions.test.ts` reads the Rust and the TypeScript and fails on any
difference. *Cost if wrong:* a board that refuses a drag the product's own flow requires.

**R4. A column has one drop status.** `legalTargets(src)` intersected with a column's statuses
yields two or three candidates in half the directions and the spec never says which. Each
column declares a single drop status: Backlog drops to `ready_for_agent`, In progress to
`in_progress`, Review and approval to `in_review`. The other statuses in a column are drawn
and never dropped into, which is also what makes decision 25's "`ready` is reached only by
hand and shows as Held" true. *Cost if wrong:* a card lands in a status nobody chose.

**R5. Spec approval decides the status, and the plan gate decides only existence.** Section 7
says Approve task list creates Tasks "in Backlog"; decision 25 says approval of a Spec moves
every Task under it to `ready_for_agent`. Read together: the plan gate creates Tasks on the
board, and decision 25 decides which status they are created in, `ready_for_agent` under an
approved Spec and `backlog` otherwise. *Cost if wrong:* tasks that look held when they are
ready, or launch before anybody approved them.

**R6. A trace is an assembly, defined here.** Nothing in the spec or the tree says what a
trace is, and `run_trace`, `run_trace_markdown`, decision 27's commit trailer and section 10's
Blame all rest on it. A trace is the sealed Run row, the Blocks whose `run_id` matches, and
the Thread events carrying that run's thread id, assembled read-only in `run_trace` and
rendered by `run_trace_markdown`. It observes and never derives: an event Rules saw but could
not stop is labelled observed, per section 6's clause for Runs. *Cost if wrong:* a trace that
claims a causal chain nobody recorded.

**R7. Board is a static import, not a lazy one.** `store.ts` opens on Board at every launch,
so a lazy Board puts a network fetch in front of the first frame, which is exactly the reason
the Terminal is a sibling of the Suspense boundary rather than a child of it. Board joins it,
with the reason written in `app.codesplit.test.ts` beside the existing two. *Cost if wrong:* a
blank first frame on every launch.

**R8. Specs is a migration, not a new surface.** `components/PlanSurface.tsx` draws it today
and it is absent from `UNBUILT`; Board and Runs are greenfield folders. The Specs task moves
that component into `ui/src/surfaces/specs/`, folds the plan gate into it, and takes the last
readers of the retired v2 vocabulary with it. *Cost if wrong:* a surface built twice.

**R9. The board's drag is a pointer-event gesture, written for this.** `dragDropEnabled` in
`tauri.conf.json` means an HTML5 `dragover` never fires inside this window, which is why
`lib/reorder.ts` exists at all, and `reorder.ts` resolves an item inside one container and
cannot express a column under the pointer, a hand-off between columns, or a drop into an empty
one. `ui/src/lib/boarddrag.ts` is new, and it is tested for the refused drop as well as the
accepted one. *Cost if wrong:* a gesture that works in a browser and not in the product.

**R10. What reaches into a later phase is drawn absent, never disabled.** The Board reads
`overlap_report` (phase 7), `launch_preview` returns docker and runsc findings and a cost
basis (phase 4), two of dispatch's five sources are phases 6 and 7, and the launch prompt
names a memory file (phase 8). Section 0 forbids a silent disabled control, so each is drawn
as an absence with its own sentence naming the phase that fills it, and none is drawn as a
control that does nothing. *Cost if wrong:* the product claims a capability it does not have,
which is the one rule that outranks the rest.

**R11. Every command's arguments and return type are specified in its task.** Twenty-four of
the twenty-five commands in section 8.5 have a name and nothing else. Each task below carries
the signature it introduces; an implementer inventing one is a plan defect, not a licence.

**R12. The gates are persisted, and the rules engine's are not reused.** `rules-engine`'s
approvals live in an in-memory map that is lost on restart, and its `ApprovalOutcome` has no
arm for Send back, which is not Deny. `gate_requests` is a table in `tervin-work` and the
verbs are modelled on the rules engine without sharing its storage. *Cost if wrong:* a gate
request that disappears when the window closes.

**Sequencing.** Decision 23 branches each phase off `main`. `main` is at the 2c merge and 2d
is not merged, because its last line waits on the owner's choice of well form. So phase 3's
branch is cut from `main` once 2d merges. If the owner would rather phase 3 start before that
choice, it is cut from `v3-phase-2d` and rebased when 2d lands; nothing in this plan depends
on which well form ships.

---

## File structure

```
crates/tervin-work/src/lib.rs        the crate's own doc comment and re-exports
crates/tervin-work/src/status.rs     TaskStatus, SpecStatus, the transition table
crates/tervin-work/src/model.rs      Spec, Task, Role, Verdict, GateRequest, Criterion
crates/tervin-work/src/store.rs      the tables, their migrations and every query
crates/tervin-core/src/work.rs       the shared vocabulary: ids, ExecutionMode, Isolation, GateKind
crates/block-engine/src/spec_file.rs the read-only parser for .tervin/specs/<slug>.md
crates/tervin-app/src/work.rs        the flows: launch, verdict, plan gate, dispatch
ui/src/lib/board.ts                  the transition table mirrored, legalTargets, the columns
ui/src/lib/boarddrag.ts              the pointer gesture: column under the pointer, hand-off
ui/src/surfaces/board/               BoardSurface, BoardColumn, TaskCard, useBoard
ui/src/surfaces/specs/               SpecsSurface, SpecRow, useSpecs (PlanSurface migrated)
ui/src/surfaces/runs/                RunsSurface, RunTrace, useRuns
ui/src/components/LaunchModal.tsx    the worktree tier of the launch modal
```

---

## Task 1: the background task is renamed, and nothing else changes

**Files:** Modify `crates/tervin-core/src/ids.rs`, and every reader of `TaskId` across the
workspace. Test: the existing suites are the test.

- [ ] **Step 1: rename.** `TaskId` becomes `BackgroundTaskId` in `ids.rs`, its doc comment
      saying that the board's Task took the plain name in phase 3 and that this one is the
      retention-pruned background work of `tervin-core/src/task.rs`.
- [ ] **Step 2: follow the compiler.** `cargo build --workspace` names every reader; change
      each and nothing else. `ui/src/lib/api.ts`'s TypeScript mirror moves with it.
- [ ] **Step 3: verify.** `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run
      --maxWorkers=4`, `pnpm typecheck`.
- [ ] **Step 4: commit.** `The background task's id says which task it is`.

## Task 2: the vocabulary, in `tervin-core/src/work.rs`

**Files:** Create `crates/tervin-core/src/work.rs`; modify `crates/tervin-core/src/lib.rs`,
`docs/ARCHITECTURE.md`, `CLAUDE.md`. Test: `crates/tervin-core/src/work.rs`'s own module tests.

**Interfaces produced:** `SpecId`, `TaskId`, `RoleId` (prefixed ids in the existing shape);
`SpecStatus { Draft, Clarifying, Approved, Executing, Done }`; `ExecutionMode`;
`Isolation { Worktree, Container, Gvisor }`; `GateKind { Spec, Plan, Pr }`; `Verdict`.

- [ ] **Step 1: write the failing test** that `SpecStatus` has five arms and that each id's
      prefix round-trips through its string form, in the shape `ids.rs` already uses.
- [ ] **Step 2: write the vocabulary.** `SpecStatus` is Tervin's five and not Forge's eight,
      with the comment saying so; `Isolation`'s Container and Gvisor arms exist here and are
      refused by phase 3's launch with a sentence naming phase 4, per R10.
- [ ] **Step 3: name the module in both documents** in this commit, or `docs.cratemap` fails.
- [ ] **Step 4: verify and commit.** `The work vocabulary is tervin-core's, and a spec has
      five states`.

## Task 3: the ledger carries the task and the spec, and old rows still verify

**Files:** Modify `crates/block-engine/src/run.rs`, `crates/block-engine/src/store.rs`,
`docs/ARCHITECTURE.md`. Test: `crates/block-engine/src/run.rs`'s tests and a new fixture.

**This task touches the seal and the schema, so CLAUDE.md requires a written plan and an
adversarial Codex review before it lands.** R1 is that plan; the review is dispatched on the
diff before the commit is merged.

- [ ] **Step 1: write the failing test.** An existing ledger, written before this change and
      committed as a fixture, verifies `Intact` after the change; a row with a `task_id` seals
      differently from the same row without one; `Some("")` is refused at construction.
- [ ] **Step 2: the canonical form.** Push `task_id` and `spec_hash` only when present, with
      the reason written beside the existing `exit_code` argument they extend.
- [ ] **Step 3: the columns.** `RUN_COLUMNS`, `run_from_row`'s hand-indexed read and
      `append_run`'s positional INSERT move together, appending at the end, because splitting
      them corrupts reads silently.
- [ ] **Step 4: the schema version** is bumped so an older build refuses a newer file, and
      `refuse_a_future_schema` covers it.
- [ ] **Step 5: verify, review, commit.** `The ledger records which task and which spec, and
      every row written before it still verifies`.

## Task 4: the spec file is parsed and never written by the parser

**Files:** Create `crates/block-engine/src/spec_file.rs`; modify
`crates/block-engine/src/lib.rs`, `docs/ARCHITECTURE.md`, `CLAUDE.md`. Test: the module's own
tests over real temporary `.tervin/specs/` directories.

**Interfaces produced:** `parse(path) -> ParsedSpec` with `frontmatter`, `requirements`,
`criteria: Vec<Criterion>`, `questions: Vec<Question>`, `constraints`, `decisions`, `raw:
Vec<String>`.

- [ ] **Step 1: write the failing tests.** A file with every section parses; a file with an
      unrecognised heading keeps those lines under `raw`; a criterion naming a test is read as
      naming it; a question with a `resolution:` line is read as resolved.
- [ ] **Step 2: the parser**, in the shape `workflow.rs` and `notebook.rs` already take, and
      inside the same guard: `no_route_here_writes_or_runs_anything` must cover the new module,
      so its name joins that test in this commit.
- [ ] **Step 3: verify and commit.** `A spec file is read, and what it cannot classify it
      keeps`.

## Task 5: `tervin-work`, the crate

**Files:** Create `crates/tervin-work/` with `lib.rs`, `status.rs`, `model.rs`, `store.rs`;
modify the workspace `Cargo.toml`, `docs/ARCHITECTURE.md`, `CLAUDE.md`. Test: each module's
own tests, against a real SQLite file.

**Interfaces produced:** `TASK_STATUS_TRANSITIONS`, `legal_targets(status) -> &[TaskStatus]`,
`Store::{specs, tasks, roles, verdicts, gates}` with their queries.

- [ ] **Step 1: write the failing test** for the transition table: every edge Forge's table
      carries is present, the two edges R3 adds are present with the flow named beside each,
      and an edge outside the table is refused.
- [ ] **Step 2: the tables**, following `block-engine`'s migration mechanism exactly, which
      runs `CREATE TABLE IF NOT EXISTS` on every open and numbers a step only when a column is
      added to an existing table. `tasks` carries: id, spec_id, key, title, body, status,
      role_id, execution_mode, isolation, branch, worktree, port, thread_id, created_at,
      updated_at, archived_at. `task_criteria` carries id, task_id, text, test_name, met_at.
      Every other table follows section 8.3's field names.
- [ ] **Step 3: the eleventh crate** is named in both documents in this commit.
- [ ] **Step 4: verify and commit.** `tervin-work holds the board's vocabulary and its rows`.

## Task 6: the spec commands, and the surface that reads them

**Files:** Create `crates/tervin-app/src/work.rs`, `ui/src/surfaces/specs/`; modify
`crates/tervin-app/src/lib.rs`, `ui/src/lib/api.ts`, `ui/src/App.tsx`; delete
`ui/src/components/PlanSurface.tsx`. Test: the surface's dom tests and the hook's.

**Interfaces produced:** `spec_list() -> Vec<SpecSummary>`, `spec_read(id) -> SpecDetail`,
`spec_save(id, text) -> SpecDetail`, `spec_approve(id) -> ApprovalResult`,
`spec_resolve_question(id, question_id, resolution)`, `spec_validate(id) -> Vec<Finding>`.

- [ ] **Step 1: the commands**, each crossing `blocking()` because they are database work, and
      each taking a path argued in the `//!` header per the path audit.
- [ ] **Step 2: the surface**, migrated from `PlanSurface` per R8, with the plan gate folded
      in and unparsed lines shown raw per section 6's clause.
- [ ] **Step 3: both halves in one commit**, or `ipc.registered` and `exports.reachable` fail.
- [ ] **Step 4: verify and commit.** `Specs is a surface over the files, and what it could not
      parse it shows`.

## Task 7: the board's data, mirrored on both sides

**Files:** Create `ui/src/lib/board.ts`, `ui/src/lib/board.transitions.test.ts`; modify
`crates/tervin-app/src/work.rs`, `crates/tervin-app/src/lib.rs`, `ui/src/lib/api.ts`.

**Interfaces produced:** `task_list(filter) -> Vec<Task>`, `task_create(draft) -> Task`,
`task_update(id, patch) -> Task`, `task_move(id, status, actor) -> Task`, `task_archive(id)`,
`task_delete(id)`, `task_criteria_set(id, criteria)`; and in TypeScript the same transition
table, `legalTargets`, and the three columns with their single drop status per R4.

- [ ] **Step 1: write the failing test.** `board.transitions.test.ts` reads
      `crates/tervin-work/src/status.rs` and `ui/src/lib/board.ts` and fails on any edge
      present in one and not the other.
- [ ] **Step 2: the commands and the mirror**, in one commit.
- [ ] **Step 3: verify and commit.** `The transition table is one table, read from both
      sides`.

## Task 8: the Board surface

**Files:** Create `ui/src/surfaces/board/`; modify `ui/src/App.tsx`,
`ui/src/components/UnbuiltSurface.tsx`, `ui/src/components/empty.dom.test.tsx`,
`ui/src/app.codesplit.test.ts`, `ui/src/shell/TopBar.tsx`.

- [ ] **Step 1: the surface**, composed from Glow: the stats strip from `StatChip`, the three
      columns, the card with its criteria `Bar` drawn only where criteria exist per decision 8,
      and the kebab. `Card.onKebab` draws its own trigger, so the card uses that callback
      rather than nesting a `Kebab`.
- [ ] **Step 2: the census.** A row per `.tsx` under the folder, a `SITES` entry per `<Empty>`
      with its kind and route, `UNBUILT` loses `board`, and Board becomes a static import with
      its reason per R7.
- [ ] **Step 3: verify and commit.** `Board is three columns over the transition table`.

## Task 9: the drag, written for this window

**Files:** Create `ui/src/lib/boarddrag.ts` and its test; modify `ui/src/surfaces/board/`.

- [ ] **Step 1: write the failing tests.** A pointer path from a card in one column to another
      reports the target column; a path ending outside every column reports a cancel; a drop
      into an empty column is expressible; a drop whose target is not in `legalTargets` is
      refused and says which statuses were legal.
- [ ] **Step 2: the gesture**, pointer events only, with the reason written at the module: an
      HTML5 `dragover` never fires in this window because `dragDropEnabled` is on, which is the
      same reason `lib/reorder.ts` exists.
- [ ] **Step 3: verify and commit.** `A card is dragged with pointer events, and a refused
      column says why`.

## Task 10: what a launch needs from git, measured against real repositories

**Files:** Modify `crates/git-service/src/lib.rs`. Test: the crate's own tests over real
temporary repositories.

**Interfaces produced:** `add_worktree_from(base, name) -> Worktree` (the existing
`add_worktree` checks out at HEAD and takes no base), `fetch_if_remote(repo) -> Fetched`,
`merge_squash(branch, message) -> Merged`, `delete_branch_force(name) -> Deleted`.

- [ ] **Step 1: write the failing tests**, each against a real repository: a worktree cut from
      a named base at its tip; a fetch that is skipped with a reason when no remote exists; a
      squash merge whose message carries the task key, the spec id and the agent as co-author
      per decision 27; and the branch deleted after a squash merge, which `git branch -d`
      refuses because the commits are not ancestors, and which is why the force variant exists
      and is named for what it does.
- [ ] **Step 2: the functions**, each a subprocess wrapper in the shape the crate already uses.
- [ ] **Step 3: verify and commit.** `A worktree is cut from a named base, and a squashed
      branch can be deleted`.

## Task 11: the port, allocated and delivered

**Files:** Create `crates/tervin-app/src/ports.rs`; modify
`crates/agent-runtime/src/lib.rs`'s `LaunchConfig` readers. Test: the module's own tests.

- [ ] **Step 1: write the failing test.** An allocated port is free at the moment it is
      returned; two allocations never collide; a port is released when its task is archived;
      an exhausted range says so rather than returning a port in use.
- [ ] **Step 2: the allocator**, with the range and its reason written at the constant. It
      reaches the agent through `LaunchConfig.env` as `PORT` and `TERVIN_PORT`, remembering
      that an empty value there is a removal and not an empty string.
- [ ] **Step 3: verify and commit.** `A task's port is allocated from a range that says why it
      is that range`.

## Task 12: the launch, composed

**Files:** Modify `crates/tervin-app/src/work.rs`, `crates/tervin-app/src/lib.rs`,
`ui/src/lib/api.ts`, `ui/src/components/LaunchModal.tsx`.

**Interfaces produced:** `launch_preview(draft) -> Preview` (the runtime with its `Located`
arm, the profiles, the branch and base sha, the mounts, the cost basis, and the docker and
runsc findings drawn absent per R10); `task_launch(draft) -> Task`.

- [ ] **Step 1: write the failing tests.** A preview names the sha the launch will actually cut
      from, which means the fetch happens before the sha is read, per decision 26; a launch
      writes the ledger row before the thread starts, so a failure to start is a row that says
      it did not; a failure is shown in the runtime's own words.
- [ ] **Step 2: the flow**, in order: fetch if a remote exists, cut the worktree from the base
      at its tip, allocate the port, write the Ledger row with the mounts and the spec hash,
      compose the prompt from the accepted default, start the Thread.
- [ ] **Step 3: the modal**, debounced at 150ms, rendering what the preview returns and
      nothing it invents.
- [ ] **Step 4: verify and commit.** `A launch cuts from the base at its tip, and says what it
      will do before it does it`.

## Task 13: the verdict, with its three post-conditions

**Files:** Modify `crates/tervin-app/src/work.rs`, `crates/tervin-work/src/store.rs`,
`ui/src/surfaces/review/`.

**Interfaces produced:** `task_verdict(id, verdict, note) -> Task`, `gate_list()`,
`gate_answer(id, outcome, note)`.

- [ ] **Step 1: write the failing tests**, one per post-condition from decision 28: Send back
      with a live Thread returns the task to `in_progress` with the note as the next prompt;
      Send back with no live Thread returns it to `ready_for_agent` with the note attached;
      Reject cancels and keeps the worktree until archived; Approve and merge deletes the
      worktree and the branch after the merge lands. A note is required for Send back and
      Reject. Every verdict writes a Ledger row.
- [ ] **Step 2: the verdict bar** in Review Changes, answering the gate the drag created.
- [ ] **Step 3: verify and commit.** `A verdict has three different endings, and each one is a
      ledger row`.

## Task 14: Runs, and what a trace is

**Files:** Create `ui/src/surfaces/runs/`; modify `crates/tervin-app/src/work.rs`,
`ui/src/components/UnbuiltSurface.tsx`, `ui/src/components/empty.dom.test.tsx`.

**Interfaces produced:** `run_list(filter) -> Vec<SealedRun>`, `run_trace(id) -> Trace`,
`run_trace_markdown(id) -> String`, with `Trace` as R6 defines it.

- [ ] **Step 1: write the failing tests.** A trace assembles the run, its blocks and its
      thread events and derives nothing; an action Rules observed but could not stop is
      labelled observed; the markdown renders what the trace holds and no more.
- [ ] **Step 2: the surface**, with `UNBUILT` losing `runs` and the census rows added.
- [ ] **Step 3: verify and commit.** `Runs is a list over the ledger, and a trace is what was
      observed`.

## Task 15: the documents describe the tree

**Files:** Modify `docs/ARCHITECTURE.md`, `CLAUDE.md`, `docs/DESIGN.md`,
`docs/superpowers/TODO.md`.

- [ ] **Step 1:** the eleven crates, every new module, the `work://` events and the fact that
      nothing checks an event name across the boundary, which is true and worth writing.
- [ ] **Step 2:** the surface count, the consent exceptions and the status line.
- [ ] **Step 3: verify and commit.** `The documents describe the tree phase 3 leaves`.

---

## Self-review

**Spec coverage.** Section 8.1 is Task 2; 8.2 is Task 4; 8.3 is Tasks 3 and 5; 8.4 is Tasks 5
and 7; 8.5's phase 3 groups are Tasks 6, 7, 12, 13 and 14. Section 7's launch is Task 12, its
verdict Task 13, its plan gate Task 6, its drag Tasks 7 and 9. Its dispatch is **not** covered:
three of its five sources are phases 6 and 7, and a New task sheet prefilled from a failing
test is written as a later line rather than built half-way here.

**Gaps this plan leaves open on purpose.** `knowledge_*`, `memory_*` and `identity` tables from
8.3 belong to phase 8 and are not created early. `overlap_report` is drawn absent per R10. The
`runs` surface reads the ledger the Ledger surface already reads, and the two commands are kept
apart rather than merged, because section 6 says Ledger is unchanged.

**Type consistency.** `TaskId` after Task 1 means the board's task everywhere. `Isolation` has
three arms from Task 2 and phase 3 refuses two of them with a sentence. `Verdict` is written
once in `work.rs` and read by Tasks 13 and 14.
