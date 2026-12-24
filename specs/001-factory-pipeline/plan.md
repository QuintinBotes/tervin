# Implementation Plan: Tervin as the factory surface

**Branch**: `001-factory-pipeline` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/001-factory-pipeline/spec.md`, checked against the tree at `74b5750`
(`wave-4-checkpoints`), and the owner's decisions of 2026-11-14 and 2026-11-15 in
`docs/superpowers/plans/2026-11-14-road-to-standard.md`.

## Summary

Spec-kit's `specs/NNN-*/` directories become a second source for the Specs view (US1), and each
`tasks.md` line becomes a Board Task keyed by its feature and T-id, with phase order and
`(depends on ...)` tails enforced as a guard on moving to In progress (US2). A per-project ordered
gate list runs on a Task's branch after its Thread ends, each gate's result drawn as that tool's
beside what Tervin observed, with a Ledger row per step (US4). A Thread launched on a feature's Task
carries the two `SPECIFY_*` variables (US5). The board's "Add task" opens a New task sheet filed in
one call (US6). Issues are composed and deduped here and sent through spec 015's GitHub connector
(US3).

The parser is a new `crates/block-engine/src/speckit.rs` that reads and never writes, held by
`no_route_here_writes_or_runs_anything`. The one write into `specs/` is ticking `[X]` in a
`tasks.md` on a person's Save, in `tervin-app`, the `spec_save` pattern.

Much of the loop is other specs' work: the route (002), containers (008), the gate tools (018 to
022), the merge queue and pull request (013), the GitHub transport (015), the handoff bundle (028),
the Settings skills inventory (004), Muse (003). This plan builds what stands alone, wires the
others where they meet this spec, and marks each blocked task with the spec it waits on.

Protected, each covered by one `review-gate.md` (T002): the board schema step (`tasks.speckit_feature`,
`speckit_task_id`, `issue_number`; `project_gates`; `task_gates`); the IPC changes (`SpecSummary.source`
and `.companions`, `speckit_import`, `tasks_md_save`, `project_gates_list`, `project_gates_save`,
`task_gates_run`, `task_file`); the gate runner, which is Tervin starting a process with nobody at
the keyboard; and gate runs as Ledger rows, new `append_run` call sites.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript for Board, the Specs view and
the card.

**Primary Dependencies**: none new. spec-kit 1.3.0's grammar as installed in `.specify/` and
`.claude/skills/speckit-*`; `specify` is not run.

**Storage**: board schema: three `tasks` columns with a unique index on `(project_root,
speckit_feature, speckit_task_id)`, and two tables, `project_gates (project_root, position, kind,
tool, argv_json)` and `task_gates (task_id, position, result, tool_text, run_id, diff_hash, at)`, in
one step, the next free `SCHEMA_VERSION` (5 today; 012, 013, 014 and 015 each want one, and a shipped
step is never edited).

**Testing**: inline unit tests in `speckit.rs` over fixture files and this repository's `specs/`;
`crates/tervin-app/tests/speckit.rs` (new) with a real board file and a temporary repository; the
loop in `crates/tervin-app/tests/factory_loop.rs` (new) with the Python ACP fixture peer
`crates/agent-runtime/tests/acp_session.rs` drives, over a real pipe, and two fake gate tools as
shell scripts on `PATH`; vitest for the surfaces.

**Constraints**: nothing in `specs/` can set a path, inject environment or change permissions;
`[X]` is written only on an explicit Save naming `tasks.md`; a line the grammar cannot read is kept
raw and counted, never guessed into a Task; a gate result Tervin did not observe is "reported";
tests are "observed" only from a `TestSummary` or `test.completed`; the verdict stays in `verdicts`,
outside the seal; nothing is sent to GitHub before a sheet names the destination.

**Scale/Scope**: one new `block-engine` module, a new `crates/tervin-app/src/gates.rs`, edits to
`work.rs`, `lib.rs`, `tervin-work`'s `store.rs` and `model.rs`; the Specs view, the card and the
New task sheet after 048 phase 4; two documents.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | "0 of N criteria" until a person or an observed test marks one (a criterion ticked by hand is Met, drawn as marked by the person, owner 2026-11-14); "reported by warden, run EXEC-7f3a" beside the exit code Tervin saw; "stopped at <gate>", never "failed tests" for a tool that is not a test runner; `NotInstalled` and `Unproven` kept apart. |
| II Real-thing testing | Pass | A temporary repository, a real board file, the ACP fixture peer over a real pipe, real gate processes. This repository's own `specs/` is the parser's corpus. |
| III Consent | Pass with required review | `specs/` is data until a launch; the launch modal shows the prompt; `[X]` only on Save; issue bodies in a sheet naming the destination before anything is sent. |
| IV Gate integrity | Pass with required review | Schema step, IPC, the unattended gate runner and its Ledger rows: T002 before every `[REVIEW]` task. `GateKind` gains no arm: a gate run is not a human decision. |
| VII One list | Pass | `project_gates` is the one gate list; spec 013's queue reads it rather than keeping its own. The issue transport is spec 015's. |
| VIII Smallest change | Pass | `spec_file.rs`'s raw-line rule, `PlanGateResult`'s replay reading, the Pr-gate guard's place in `Board::move_task`, Duplicate's compensation in `useBoard.ts`, `task_verdict`'s three endings and `thread_handoff` are reused. |

## Spec claims checked against the tree

Verified by symbol at `74b5750`: no `speckit.rs` and no `specs/` reader in `crates/*/src` or
`ui/src`; `spec_list` reading only `<project>/.tervin/specs/`; `SpecSummary` with no `source` or
`companions`; `spec_file.rs` (YAML between `---` fences, `ParsedSpec::raw`);
`no_route_here_writes_or_runs_anything` scanning `workspace_dir.rs`, `workflow.rs`, `notebook.rs` and
`spec_file.rs`; `Task` with `key`, `spec_id`, `branch`, `thread_id` and no T-id or issue number;
`Criterion { id, task_id, text, test_name, met_at }`; board `SCHEMA_VERSION` 5 and `verdicts` outside
the seal; `GateKind` `Spec | Plan | Pr`; the Ledger's five `Gate` arms; `Actor` with `External`;
`task_create` called in production only by Duplicate, then `task_criteria_set`; "Add task" and "Add
spec" as refusals in `COLUMN_FEET`; no New task sheet; no GitHub code, no `tervin-connect`, no merge
queue; `LaunchConfig.env`; no `SPECIFY_` string; no Muse adapter; no skills inventory in Settings;
`TestSummary`, `test.completed`, `cost.updated`; `${tool} (self-reported)` in `useRuns.ts`;
`ContextBundle`, `thread_handoff` and `thread_handoff_send`; `.specify/` tracked with
`check-prerequisites.sh` and no `feature.json`; `git ls-files .tervin` empty.

### Already built

- **US4 in part.** `task_launch` cuts `task/<key>` in its own worktree and writes a Ledger row per
  launch attempt; the Pr gate and `task_verdict`'s three endings; Send back's note (by `send_input` to
  a live Thread, else into the next prompt as "Review note:"); spec 028's `ContextBundle` and
  `thread_handoff`. Missing: the gate list, gate runs, their rows, and what follows the verdict (the
  queue and the PR, spec 013).
- None of US1, US2, US3, US5 or US6. Duplicate's create-then-criteria-then-delete compensation in
  `useBoard.ts` is reusable for US6.

### Where the spec is wrong or stale

1. **48 feature directories, not 33**, every `spec.md` tracked; 20 have `plan.md` and `tasks.md`
   before this plan.
2. **The Pr-gate guard is in `tervin-work`**, `Board::move_task` calling
   `refuse_pending_verdict_departure`, not in the app's `task_move`. US2's dependency guard goes beside
   it there.
3. **Send back's note reaches the next prompt only when the Thread is gone**; a live Thread receives it
   through `send_input`.
4. **`PlanGateResult.replayed` exists in Rust and not in `api.ts`.** The spec's "answers `replayed`
   (`api.ts`)" points at nothing; the import's own result carries `replayed` on both sides.
5. **`append_run` has five production call sites**, not the two `ledger.rs`'s "Two moments, and no
   others" header describes (`record_block`, `record_refusal`, `tervin mcp`, two launch rows). FR-011's
   "that argument moves in the same commit" now means rewriting a header that is already untrue.
6. **`SpecSummary` has more fields than the spec names** (`unparsed_lines`, `problem`, `hash`,
   `approved_hash` and others); `source` and `companions` are added beside them.
7. **The `TODO.md` open items** (filing a Task with its criteria in one call; a writing command taking
   the project root it was invoked for) are one paragraph at `docs/superpowers/TODO.md:250`, whose
   "no `role_*` command is registered" is itself stale.
8. **Spec 048 moves every surface this spec draws on**: the Specs surface becomes a view inside Board
   (048 T023, redrawn T061); Board's header gains "New task" (048 T060), which is US6's entry; Review's
   seven empty tabs, Launchpad among them, are removed (048 T073), so Launchpad is spec 013's view.
9. **`check-prerequisites.sh` is not needed.** The plan reads `specs/NNN-*/` directly; no task runs a
   `.specify/` script.
10. Stale line numbers (`no_route_here_writes_or_runs_anything` `workspace_dir.rs:1903`, `task_launch`
    `work.rs:4087`, `LaunchConfig.env` `runtime.rs:298`, `test.completed` `events.rs:458`). Symbols are
    unchanged.

## Where each interface task lands after spec 048

| Slot | 048 screen | 048 phase |
|---|---|---|
| spec-kit rows, companions line, open questions, "N lines not imported" | Specs view inside Board (048 T061) | 4 |
| Import tasks, the tick conflict line, Save tasks.md | Specs view inside Board (048 T061) | 4 |
| Card description `[NNN] T012 [US1]`, gate rows, "stopped at <gate>", the dependency refusal | Board card and column (048 T060) | 4 |
| New task sheet | Board header "New task" (048 T060), a Dialog | 4 |
| Gate list per project | Settings, Advanced (048 T091) | 6 |
| Gate rows on a change set | Review (048 T073) | 5 |
| Issue consent sheet | A Dialog from the Specs view | 4 |

## Open questions

Owner decisions, each with this plan's default:

- **Q1 (spec decision 1)** Wait for spec 015 US1's GitHub transport, or pull two calls into this spec?
  Default: wait; 015's plan builds `create_issue` and `list_issues` early (015 T011). T040.
- **Q2 (spec decision 3)** A spec-kit Spec's criteria: its `SC-###` lines, or its acceptance scenarios?
  Default: the `SC-###` lines. T041.
- **Q3 (spec decision 2)** The New task sheet, the Launchpad list and the queue's `stopped` state are
  composed, not drawn. Default: composed, listed in 048's `seen.md`. T042.
- **Q4 (new)** Does a gate run pass Rules before it starts, as a command a trigger runs does? Default:
  yes; the gate's argv is classified like a trigger's command, and a `RequireApproval` waits for a
  person. T043.

## Project Structure

### Documentation (this feature)

```text
specs/001-factory-pipeline/
├── spec.md
├── plan.md          # this file
├── review-gate.md   # written by T002
└── tasks.md
```

### Source Code (repository root)

```text
crates/block-engine/src/speckit.rs           # NEW: spec.md, plan.md, tasks.md, checklists reader
crates/block-engine/src/workspace_dir.rs     # the guard scans speckit.rs
crates/tervin-work/src/{store,model}.rs      # tasks columns, project_gates, task_gates, the dependency guard
crates/tervin-app/src/gates.rs               # NEW: the gate runner and its rows
crates/tervin-app/src/issues.rs              # NEW: issue composition and dedupe (pure)
crates/tervin-app/src/{work,lib}.rs          # spec_list, speckit_import, tasks_md_save, task_file, SPECIFY_* env
crates/tervin-app/tests/{speckit,factory_loop}.rs
ui/src/surfaces/specs/, ui/src/surfaces/board/, ui/src/surfaces/settings/, ui/src/lib/{api,strings}.ts
docs/ARCHITECTURE.md, docs/superpowers/TODO.md
```

## Complexity Tracking

| Departure | Why | Simpler alternative rejected because |
|---|---|---|
| A second spec source | spec-kit is what this repository writes; `.tervin/specs/` stays first | Converting `specs/` into `.tervin/specs/` files would be Tervin writing Specs it was not given |
| Thirteen of 46 tasks blocked on other specs | The loop composes 002, 003, 004, 008, 013, 015, 018 to 022, 028 | Building their pieces here would be second copies |
