# Implementation Plan: Checkpoints, a record per Block, and the view that replays a Thread

**Branch**: `017-checkpoints` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/017-checkpoints/spec.md`, checked against the tree at `baa2418` (`wave-3-gate-reach`).

**Status, 2026-11-19**: only Replay (US4) is built. The review T003 owed ran three rounds and
returned NO-GO for the writer, retention, trigger and read; the checkpoint half is deferred and the
writer built in #180 is taken out. See spec.md, "Status after review", and tasks.md.

## Summary

When a Block finishes in a Thread's worktree, Tervin writes a checkpoint: a commit of the worktree's
tracked and untracked (not ignored) files, built through a temporary index and named by a ref under
`refs/tervin/checkpoints/<thread>/<block>`, so `git status`, the index, `HEAD`, the branches and the
stash are untouched. The write runs after `block://finished` on a detached thread, is bounded by a
budget, and announces itself with `block://checkpoint`. The Block header draws a `cp_<7hex>` chip
once that event names one. History's Runs tab gains a Checkpoints panel for a Run's Thread and a
Replay action that plays the Thread's recorded events in the dock and runs nothing. The refs leave
with the worktree.

Protected: one new IPC command (`checkpoint_list`) and a reshaped `run_list` filter
(`RunFilter.thread_id`). The checkpoint writer is not a protected area by `CLAUDE.md`'s list, but it
writes objects and refs into the person's repository, so the same review brief covers it and the
review runs before the writer is wired to finishing Blocks (T003 before T007).

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript for the chip, the panel and the dock.

**Primary Dependencies**: none new. `git` is shelled out through `git-service` as today.

**Storage**: none in SQLite. The ref is the record. No `SCHEMA_VERSION` is taken.

**Testing**: real `git` in `git-service`'s `TempRepo` with a worktree from `add_worktree_from`;
`crates/tervin-app/tests/thread_worktrees.rs` for removal; `pnpm exec vitest run --maxWorkers=4` for
the chip, the panel and the dock; one `tests/e2e/well.e2e.ts` journey with a real zsh in a Thread
worktree. Tests needing `git` return early with the reason.

**Performance Goals**: `CHECKPOINT_BUDGET = 5 s`, a bound on thread occupancy and disk work, since
nothing waits on the write. The measured cost on this repository goes into `docs/PERFORMANCE.md`.

**Constraints**: never write `HEAD`, `refs/heads/*`, `refs/stash`, the worktree's index or any
working file; ignored files are never captured; a card seals exactly when it does today; "Worktree
clean" only for a tree equal to HEAD's; no restore verb.

**Scale/Scope**: two new modules (`git-service/src/checkpoint.rs`, `tervin-app/src/checkpoints.rs`),
one bounded runner in `git-service`, edits to the two finish paths, every worktree removal path,
`work.rs`'s `RunFilter`, the Runs tab, the Block header, the dock, four documents.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | A chip appears only after an event names a checkpoint; a running Block draws `cp_live` titled "No checkpoint until this Block finishes."; a refused write says why; Replay says no model is called and no file is written. |
| II Real-thing testing | Pass | Real `git`, a real worktree, byte comparisons of `git status`, the index file, `HEAD`, the branch list and the stash list before and after; a real kill of a git child past its budget. |
| III Consent | Pass | Refs stay in the local object store; nothing is pushed or sent. An untracked secret in a checkpoint is in the local object store and nowhere else (`SECURITY.md` gains the sentence). |
| IV Gate integrity | Pass with required review | `checkpoint_list` and `RunFilter.thread_id` change the IPC surface: T003 before T012 and T013. No restore verb, so no Rules change. |
| VII One list | Pass | One removal function for a Thread worktree, used by every path, held by a source scan. |
| VIII Smallest change | Pass | No table; the ref is the record; the dock's existing playhead replays. |

## Spec claims checked against the tree

Verified by symbol at `baa2418`: nothing writes a checkpoint (`git grep -i checkpoint` finds a WAL
comment, a doc comment and the test helper `spec_checkpoint`); `Block`, `GitContext { head_sha }`
(stored, never written by the builder), `TestSummary`, `BlockSummary.tests`; the PTY finish path
(`upsert_block`, `record_block`, then `block://finished`, emitting even when persisting fails) and
the agent path (`agent_blocks::apply`, synthetic pane `thread:<id>`, upsert and emit synchronously);
`ThreadWorktree { path, cwd, repo, branch }`, `worktree_roots()`, `thread_worktree()`,
`worktrees_dir()`; `git-service`'s `run` and `run_write`, `status --untracked-files=normal`,
`for-each-ref`, `add_worktree_from`, `merge_squash`'s `.invalid` co-author, `remove_worktree`,
`delete_branch`, `GitError::GitMissing`, `TempRepo`; `record_refusal`; `RunFilter { task_id,
spec_hash, limit, cursor }`; `SealedRun`; Runs as a `Table`, 50 a page; the dock's `live`, `position`,
`playing`, `speed`, `TRACE_PER_SECOND`, `PLAY_TICK_MS`; `BlockHeader.tsx` has no control;
`CardMeta { command, agent, role?, onNormalBuffer }`; the classifier's `git.reset_hard` and
`git.clean`; every test file and document the spec names exists.

### Already built

- **US4's foundation**: the dock's playhead (`ui/src/surfaces/terminal/useFleet.ts`) plays every
  stored Thread's events. It has no `scope` and no Replay action.
- Nothing else: US1, US2, US3, US5 and US6 are unbuilt.

### Where the spec is wrong or stale

1. **The rewind display half is not in this repository.** The spec delegates "Rewind here" to
   `.superpowers/sdd/2026-09-19-design-fidelity/spec-rewind.md`, `plan-rewind.md` and
   `review-rewind.md`; `.superpowers/` does not exist and has no history here (`BlockHeader.tsx`'s
   header also cites a missing `rulings.md` there). No "Rewind here" control exists. This plan builds
   the record and leaves rewind to an owner decision (T025).
2. **FR-004's "the child is killed" has nothing to build on**: every `git-service` runner uses a
   blocking `Command::output()` with no deadline. T002 adds a bounded runner.
3. **FR-008 lists too few removal paths.** Besides `retire_worktree` and the verdict's removal, a
   Thread worktree is removed by `thread_start`'s launch failure (`commands.rs`, `retire_worktree`),
   `archive_with_cleanup` (cancelled Tasks, through `retire_unowned_worktree`), and the failed Task
   launch cleanup in `work.rs`. `thread_stop` now goes through `work::retire_unowned_worktree`,
   which keeps a checkout a Task owns. The verdict's path is `cleanup_approved`, which force-deletes
   the branch (`delete_branch_force`). T011 routes all of them through one function.
4. **`run_write` sets only `GIT_TERMINAL_PROMPT`**, not `GIT_OPTIONAL_LOCKS`, on purpose. The writer
   follows `run_write` for `update-ref` and `run` for the read steps.
5. **The agent finish path has two callers** of `agent_blocks::apply` (the launch event loop and the
   observed-pane thread), and `apply` does not call `record_block`. Hooking `apply` once covers both.
6. **FR-004 compares the budget with "a hook's 3.5 s hold"**: that is `HOLD_BUDGET`, the non-held
   hook; a held hook waits 58.5 s (`hold_budget(true)`). The constant's comment names the first.
7. **Under spec 048 the Runs list is a tab in History** and has no per-Thread grouping (spec 016
   E10 is unbuilt). The panel is attached to the selected Run's Thread instead of to a Thread row.
8. **The dock is no longer on Board.** 048 closes the graph dock by default and opens it from the
   palette in the Terminal surface (048 T054, T098). Replay's toast action "Trace" therefore opens the
   Terminal with the dock on its Trace view, not Board.
9. Line numbers throughout have drifted; `docs/ARCHITECTURE.md`'s worktree section starts near
   `:971` and the `TODO.md` items moved to near `:317-320`.

## Where each interface task lands after spec 048

| Slot | 048 screen | 048 phase |
|---|---|---|
| Block header chip (`cp_<7hex>`, `cp_live`) | card restyle (048 T045) | 3 |
| Checkpoints panel and Replay action | History, Runs tab, beside `RunTrace` (048 T080) | 6 |
| Dock scope and the toast's "Trace" | dock redraw (048 T098) | 7 |

## Open questions

- **Q1 (spec Decision 1)** Checkpoint the project checkout too? Default: no. T023.
- **Q2 (spec Decision 2)** A "Restore worktree to here" verb? Default: no; a follow-on spec with a
  High-risk Rules classification and a Ledger row. T024.
- **Q3 (new)** The rewind display half's documents are missing from the repository. Default: rewind
  is out of this spec; the chip and the panel ship alone. T025.
- **Q4 (spec Decision 3)** The panel's three empty sentences and the `cp_live` title are composed, not
  drawn; 048's pack draws no Checkpoints panel. Default: composed as the spec words them. T026.

## Project Structure

### Documentation (this feature)

```text
specs/017-checkpoints/
├── spec.md
├── plan.md          # this file
├── review-gate.md   # written by T003
└── tasks.md
```

### Source Code (repository root)

```text
crates/git-service/src/lib.rs            # bounded runner
crates/git-service/src/checkpoint.rs     # NEW: write_checkpoint, list, delete under a thread prefix
crates/tervin-app/src/checkpoints.rs     # NEW: after_finish, serialisation per worktree, the event
crates/tervin-app/src/commands.rs        # PTY finish path; checkpoint_list; worktree removal
crates/tervin-app/src/agent_blocks.rs    # agent finish path
crates/tervin-app/src/work.rs            # RunFilter.thread_id; removal paths
crates/tervin-app/tests/thread_worktrees.rs
ui/src/App.tsx, ui/src/terminal/{blockcards.ts,BlockHeader.tsx}
ui/src/surfaces/runs/, ui/src/surfaces/terminal/useFleet.ts
docs/ARCHITECTURE.md, docs/COMPONENTS.md, docs/PERFORMANCE.md, docs/superpowers/TODO.md, SECURITY.md
tests/e2e/well.e2e.ts
```

## Complexity Tracking

No violations to justify.
