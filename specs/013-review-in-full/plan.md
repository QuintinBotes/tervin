# Implementation Plan: Review in full

**Branch**: `013-review-in-full` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/013-review-in-full/spec.md`, checked against the tree at `74b5750`
(`wave-4-checkpoints`), and spec 048's redraw of Review (048 T070 to T078).

## Summary

Review today is one built tab (Changes) and seven that state their absence. This plan builds the git
behind the other seven and the merge queue, and draws them inside the Review that spec 048 phase 5
redraws as a list of change sets: overlap and conflict resolution (US1), a merge queue that rebases
each approved Task on the one before it and re-runs its gates before the squash (US2), a graph and a
blame that name the agent (US3), rebase and stashes (US4), and a pull-request draft composed offline
(US5), whose send is spec 015's.

Every git operation is a new function in `crates/git-service/src/lib.rs` on a real subprocess,
returning git's own words on failure; nothing passes `--force`, and Tervin never commits, pushes or
resolves on its own. The queue lives in the board as two tables and runs under the verdict mutex
that `give_verdict` already holds.

Spec 048 removes the seven empty tabs (048 T073). Where the design does not draw a page, the owner's
rule of 2026-11-15 applies: the feature is kept and opened from the palette. So Overlap, the merge
queue and Conflicts are sections of 048's Review page, and Graph, Blame, Rebase, Stashes, Pull
requests and Launchpad are views inside Review opened from the palette and from a row on the change
set they concern (Q1).

Protected, each covered by one `review-gate.md` (T002): the board schema step for `merge_queue` and
`merge_gate_results`; seventeen new IPC commands and the reshape of `ThreadClaim` and `GateReview`;
and the queue's Runs, a new `append_run` call site.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript for Review and the Board card.

**Primary Dependencies**: none new. `git` as a subprocess, as `git-service` already runs it.

**Storage**: board schema: `merge_queue` and `merge_gate_results` in one step, the next free
`SCHEMA_VERSION` (5 today; 001, 012, 014 and 015 each want one, and a shipped step is never edited).
A rebase plan's todo file is written under the data directory and removed after the run.

**Testing**: Rust tests on real temporary repositories with real worktrees, returning early without
`git`: inline in `crates/git-service/src/lib.rs` for each git operation, and new
`crates/tervin-app/tests/{overlap,merge_queue,git_history,pr_compose}.rs` beside
`review_attribution.rs` and `task_verdict.rs`; fake gate tools as shell scripts on `PATH` that exit
0 or 1 with JSON; `pnpm exec vitest run --maxWorkers=4` for Review and the card.

**Constraints**: every root confined by `confined_to_project`; a resolution writes a patch through
`apply_patch` and `stage`, never by Tervin editing the file; two approved Tasks never squash in
parallel; nothing sends a byte on the pull-request path before a sheet names the destination; no row
claims a test count, a liveness, a Role or a gate result that nothing observed.

**Scale/Scope**: about fifteen new functions in `git-service`, a new
`crates/tervin-app/src/merge_queue.rs`, edits to `work.rs`, `commands.rs`, `lib.rs`, `tervin-work`'s
`store.rs` and `model.rs`; Review and the card after 048 phases 4 and 5; two documents.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | Overlap names its observer ("per git status at 10:42" beside "per recorded events"); a gate row says "reported by {tool}" beside Tervin's exit code and diff hash; an absent tool is an absence row, never a pass; a Thread this window did not start is "not observed running in this window". |
| II Real-thing testing | Pass | Real repositories, real worktrees, a real conflict, a real `rebase -i` driven by `GIT_SEQUENCE_EDITOR`, real fake-tool processes. |
| III Consent | Pass | A conflict block, a rebase plan and a stash drop are each a person's press with the exact command shown; nothing is sent until spec 015's sheet. |
| IV Gate integrity | Pass with required review | One schema step, seventeen commands, two reshaped records, one new Ledger moment: T002 before every `[REVIEW]` task. The verdict stays in `verdicts`, outside the seal. |
| VII One list | Pass | The queue's gate list is spec 001's `project_gates` once it lands, not a second list; until then the queue runs the tests gate only. One `overlap_report` feeds the card, Overlap and the Thread panel. |
| VIII Smallest change | Pass | `squash_for_verdict`, `cleanup_approved`, `add_worktree_from`, `apply_patch`, `stage`, `status`, the verdict mutex and `tasks.plan_id` are reused. |

## Spec claims checked against the tree

Verified by symbol at `74b5750`: `ui/src/surfaces/review/` with `ReviewSurface.tsx`, `VerdictBar.tsx`,
`useChanges.ts` (`TABS`, eight, one built), `useVerdict.ts` (picker, six facts, three buttons with
`disabled()` reasons); `review_attribution`, `ThreadClaim { thread_id, runtime_id, runtime_name, ts }`,
`PathAttribution { path, author, also }`; `GateReview { gate, task, thread_live, merge_target }`,
`gate_list`, `give_verdict` under `AppState.verdicts`, `squash_for_verdict` passing `source_tip`,
`cleanup_approved` refusing a branch that advanced; in `git-service`: `status`, `detect_operation`,
`resolve_commit`, `worktrees`, `add_worktree_from`, `merge_squash`, `log`, `stage`, `apply_patch`,
`remote_web_url`, `StageState::Conflicted`, `ChangeKind::Unmerged`, and no `rebase`, `stash`, `blame`,
`GIT_SEQUENCE_EDITOR`, `--continue` or `--abort` outside tests; the registered `git_*` commands,
`thread_worktrees`, `gate_list`, `gate_answer`, `task_verdict`, `run_trace`, `run_trace_markdown`; no
`overlap_report`, `merge_queue*`, `git_conflicts`, `git_graph`, `git_blame*`, `git_rebase*`,
`git_stash*`, `pr_*` or `launchpad*`; `confined_to_project`; `tasks.plan_id` with its index; board
`SCHEMA_VERSION` 5; the overlap badge listed as absent in `useBoard.ts`; no overlap line in
`ThreadPanel.tsx`; `TestSummary` and `test.completed`.

### Already built

- None of US1 to US5. What is reused: the Changes tab with hunk stage, unstage and revert; file-level
  attribution and its overlap line for the active file; the verdict bar and its three endings; the
  squash and its cleanup; `add_worktree_from`; `remote_web_url`; `run_trace_markdown`.

### Where the spec is wrong or stale

1. **`append_run` has five production call sites, not two**: `ledger.rs` (`record_block`,
   `record_refusal`), `mcp_server.rs`, and two in `work.rs` for launches. The queue's Runs are a sixth,
   and `ledger.rs`'s "Two moments, and no others" header is already untrue; T002 covers rewriting it.
2. **Nothing writes `Tervin-Session:`.** `git_log` keys `external` on that marker (`TERVIN_COMMIT_MARKER`
   in `commands.rs`), and `merge_squash` writes only `Co-Authored-By: {runtime} <{runtime}@tervin.invalid>`,
   so every squash Tervin made reads as external today. US3 keys attribution on the trailer `merge_squash`
   already writes, and `git_log` is corrected to read it too (T024).
3. **`detect_operation` is private**; it is reached through `status().operation_in_progress`.
4. **`Pill` has no `queued`, `merging`, `stopped` or `merged` state**, and spec 048 replaces Pill with
   `StateGlyph` and Badge. The queue states join `StateGlyph`'s table (048 T014), with `merging` the
   only live one.
5. **The `Task` type in `api.ts` has no `plan_id`**, though the column exists. A fan-out entry needs it
   host-side only; `QueueRow.plan_id` carries it to the page.
6. **`git-service` has a fifth module, `checkpoint.rs`** (spec 017), not in the spec's list.
7. **Spec 048 redraws Review as change sets and deletes the seven tabs** (048 T073). The spec's
   "stacked page" from the design file is superseded by 048's `Review.png`; this plan places 013's
   sections and views in 048's page (Q1).
8. **The gates the queue re-runs are unbuilt elsewhere**: Warden (019), review-voice (020) and circuit
   breaker (022) have a spec only, and spec 001's per-project gate list (`project_gates`) does not
   exist. The queue runs the tests gate until those land.
9. Stale line numbers throughout (`confined_to_project` is `commands.rs:10660`, the registered git
   commands `lib.rs:1115-1123`, `GateReview` `api.ts:4754`, `SECURITY.md`'s outbound table `:138-156`).
   Symbols are unchanged.

## Where each interface task lands after spec 048

| Slot | 048 screen | 048 phase |
|---|---|---|
| Overlap section, Conflicts section, merge queue section | Review (048 T073) | 5 |
| Verdict sub with Role, runtime and observed tests | `VerdictBar` restyled (048 T074) | 5 |
| Graph, Blame, Rebase, Stashes, Pull requests, Launchpad views | Review, opened from the palette (048 T031) and from a change set's row | 5 |
| Card badge "N files also changed by {Role} on {KEY}" | Board card (048 T060) | 4 |
| Overlap line in the Thread panel | `ThreadPanel.tsx` moved to the new tokens (048 T097) | 7 |

## Open questions

Owner decisions, each with this plan's default:

- **Q1 (new, from 048)** Where the seven pages go once 048 removes the tab strip. Default: Overlap,
  the queue and Conflicts as sections of Review; Graph, Blame, Rebase, Stashes, Pull requests and
  Launchpad as views inside Review opened from the palette and from a change set, under the owner's
  2026-11-15 rule for features the design does not draw. T037.
- **Q2 (spec decision 3)** Approve and merge merges at once when the queue is empty. Default: as
  written; the alternative is that every merge waits for Merge next. T038.
- **Q3 (spec decision 1)** The queue's `stopped` state and the seven views are composed, not drawn.
  Default: composed, listed in 048's `seen.md`. T039.
- **Q4 (from spec 043)** Whether `gh` is a second transport for Create beside spec 015's connector.
  Default: no second transport in this spec; 043 asks the owner itself. T040.

## Project Structure

### Documentation (this feature)

```text
specs/013-review-in-full/
├── spec.md
├── plan.md          # this file
├── review-gate.md   # written by T002
└── tasks.md
```

### Source Code (repository root)

```text
crates/git-service/src/lib.rs            # conflicts, continue/abort, rebase plan and run, stashes, graph, blame
crates/git-service/src/conflict.rs       # NEW: conflict block parser (pure)
crates/tervin-work/src/{store,model}.rs  # merge_queue, merge_gate_results
crates/tervin-app/src/merge_queue.rs     # NEW: queue step, trial merge, gate rows
crates/tervin-app/src/{work,commands,lib}.rs
crates/tervin-app/tests/{overlap,merge_queue,git_history,pr_compose}.rs
ui/src/surfaces/review/, ui/src/surfaces/board/, ui/src/components/ThreadPanel.tsx, ui/src/lib/{api,strings}.ts
docs/ARCHITECTURE.md, docs/superpowers/TODO.md
```

## Complexity Tracking

| Departure | Why | Simpler alternative rejected because |
|---|---|---|
| Seventeen commands | Each is one git operation with its own confinement and its own failure words | One generic "run git" command would put an arbitrary argv behind the IPC surface |
| A queue table, not an in-memory list | A queue survives a restart and a `stopped` entry must still be there tomorrow | An in-memory queue loses an approval the person already gave |
| Five tasks blocked on other specs | The gates come from 001, 019, 020 and 022, the send from 015 | Building their pieces here would be second copies |
