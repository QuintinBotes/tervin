# Tasks: Checkpoints, a record per Block, and the view that replays a Thread

**Input**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and must be watched failing first. Tests needing `git` return early with the
reason when it is absent.

**Outcome, 2026-11-19**: T003's review ran three rounds and returned NO-GO for the writer, its
retention, the trigger and the read each time (`review-round1.md`, `review-round2.md`,
`review-round3.md`). Under the rule for a review that does not converge, the checkpoint half is
taken out rather than given more mechanism: the writer, its bounded runner and the ref deletion on
removal (built in #180) are removed from the tree, and every task that writes, keeps, lists or draws
a checkpoint is DEFERRED below with the finding that stopped it. Replay (T018, T019) is built.

**Outcome, 2026-12-13 (`feat-checkpoints`)**: resumed on the owner's principle that the person can
rewind what an agent did. The writer is restored from `98e3a908` and rebuilt on round 3's "What must
change": a bare store per Thread under Tervin's data directory with no alternates, membership read
from the project's own `ls-files` rather than the store's index, no global or system
configuration and attributes from the empty tree, and `contained` for every child (deadline, no
hook, no fetch). The trigger is before each prompt (`thread_send`, a launch's first prompt, a
Task's launch), not after a Block, which removes findings 7 and 8: Tervin knows the worktree and
the moment itself. A restore verb is built (T024, asked for by the coordinator's brief): Review's
Checkpoints, refused for the project directory and mid-turn, taking a checkpoint first and moving
with `read-tree -m -u`. The per-Block chip and the Runs rows (T012 to T017) stay deferred.

**Gate**: T003 writes `review-gate.md` and runs the adversarial review (read-only Codex, `codex exec
--sandbox read-only`, allowed by the owner on 2026-11-14) before the `[REVIEW]` tasks (T012, T013:
`checkpoint_list` and `RunFilter.thread_id`) and before T007, which first writes into a person's
repository on every finished Block. No SQLite schema changes.

**IPC rule**: `checkpoint_list` and the reshaped `run_list` land in the same commit as their first
`invoke()` caller (T015), as `ipc.registered.test.ts` and `exports.reachable.test.ts` require.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [ ] T001 DEFERRED: built in #180, taken out on 2026-11-19 with the writer it served (round 3 NO-GO, [review-round3.md](review-round3.md)). In `crates/git-service/src/lib.rs`'s test module, add a `TempRepo::with_worktree(thread)` helper that cuts a worktree with `add_worktree_from` and a `snapshot()` helper capturing `git status --porcelain=v2 -z`, `git stash list`, `git branch --list`, `git rev-parse HEAD` and the worktree's index file bytes. No behaviour change.

## Phase 2: Foundational

- [ ] T002 DEFERRED: built in #180 and taken out with the writer, its only caller; round 3 finding 5 also asked for output and lifetime limits this runner did not have. Failing test in `crates/git-service/src/lib.rs`: `a_git_child_past_its_deadline_is_killed_and_reported` (a child that cannot finish in 1 ms is killed, is not running afterwards, and the error names the deadline). Implement a bounded runner beside `run` and `run_write` that spawns, waits with a deadline, kills on expiry and keeps both streams; the existing runners are unchanged. *Built as `run_bounded` with a `Deadline`; `sh` stands in for the hanging child because a git that hangs on demand does so through an alias, which makes the hanging process a grandchild. 300 ms rather than 1 ms so `sh` can write its pid before the kill.*
- [x] T003 *Done 2026-11-19: three rounds, recorded verbatim in `review-round1.md` (NO-GO c, d; GO e), `review-round2.md` (NO-GO a to d; GO e) and `review-round3.md` (NO-GO A to D, a separate-store redesign). Round 1's P1 on symbolic refs was fixed and closed in round 2 (`98e3a908`), then removed with the writer. Issues filed from the review: #238 (a missing directory reported as a missing git), #241 (git children in a worktree run programs its configuration names), #243 (a Codex Block records the previous command's directory).* Write `specs/017-checkpoints/review-gate.md` and run the adversarial review before T007, T012 and T013. The brief covers: the five git children and their environment, and the list of what is never written (`HEAD`, `refs/heads/*`, `refs/stash`, the worktree's index, any working file); the temporary index copied from the worktree's own and deleted on every exit; author and committer `Tervin <checkpoint@tervin.invalid>` through the environment so a repository with no identity does not fail; the ref namespace outside `refs/heads` and `refs/tags`; ignored files never captured and an untracked secret staying in the local object store; serialisation per worktree path; the budget and the kill; the trigger after `block://finished` on a detached thread; the removal of refs on every worktree removal path and their keeping with a kept worktree; `checkpoint_list { thread_id }` and `RunFilter.thread_id`, reads only. Record findings and resolutions in the same file. *Not run on `wave-4-checkpoints`: this is the adversarial review itself, and it stays with whoever runs reviews for this wave. T006, T007, T012 and T013 wait on it. The writer it reviews is now in the tree (`git-service/src/checkpoint.rs`, commit 8f188f4), so the brief can point at code rather than at the plan.*

---

## Phase 3: User Story 1 - A Block that finishes in a Thread worktree leaves a checkpoint (Priority: P1) MVP

- [x] T004 [US1] *Rebuilt 2026-12-13 as `git-service/src/checkpoint.rs`'s seven tests (store outside the project, membership, restore, link refusal, no program).* DEFERRED: built in #180, taken out with the writer (round 2: a write into the project repository reaches a branch, a configured program or a mirror push; round 3: a separate store still freshens project objects and cannot prove it is Tervin's). Failing tests in a new `crates/git-service/src/checkpoint.rs`: `a_checkpoint_holds_the_tracked_and_untracked_files_and_touches_nothing_git_status_can_see` (edited `a.rs`, untracked `new.txt`, ignored `big.bin`, deleted `old.rs`, a stash on the repository; the ref's commit holds `a.rs` and `new.txt`, lacks `big.bin` and `old.rs`, has HEAD as its parent; T001's snapshot is byte-identical before and after); `a_block_that_changed_nothing_reuses_the_previous_commit_and_says_unchanged_since`; `a_tree_equal_to_heads_is_reported_clean`; `a_repository_with_no_identity_still_checkpoints`; `the_temporary_index_is_gone_on_every_exit_including_a_failure`; `a_missing_git_refuses_with_its_own_sentence`. *Watched failing against a stub: six of seven; the missing-git test passed vacuously because the stub returned that refusal. `checkpoints_lists_one_threads_refs_and_delete_removes_only_those` added for `checkpoints` and `delete_checkpoints`.*
- [x] T005 [US1] *Rebuilt 2026-12-13: `checkpoint`, `checkpoints`, `restore_checkpoint` on a store path rather than project refs.* DEFERRED: as T004. Implement `GitService::write_checkpoint(&self, worktree, thread, block, budget) -> Result<Checkpoint, CheckpointRefusal>` in `crates/git-service/src/checkpoint.rs` per FR-002 and FR-003 on T002's runner, plus `checkpoints(repo, thread)` (one `for-each-ref` under the prefix) and `delete_checkpoints(repo, thread)`. *Two departures from FR-002: the message carries `Block:` and `Thread:` trailers and no `Command:`, because the signature has no command and a command line can hold a token that would then sit in the object store; and the write is six children, not five (`rev-parse` for the index path, HEAD and its tree; `for-each-ref` for the newest checkpoint). Reuse needs the same tree and the same parent, and a tie in the newest commit second reuses nothing.* Name the module in `docs/ARCHITECTURE.md`'s worktree section in the same commit (bound by `ui/src/lib/docs.cratemap.test.ts`). T004 passes.
- [ ] T006 [US1] DEFERRED: round 3 NO-GO on the trigger (finding 7: an agent Block does not establish where its command ran, #243; finding 8: a capture after a finish can hold the next command's bytes). Failing tests in `crates/tervin-app/tests/thread_worktrees.rs`: `a_block_finishing_in_a_thread_worktree_writes_its_ref_after_block_finished_is_emitted`; `a_block_finishing_in_the_project_checkout_writes_nothing`; `an_agent_block_is_checkpointed_from_either_caller_of_apply`; `two_blocks_finishing_together_in_one_worktree_are_written_one_after_the_other`; `a_failed_persist_still_emits_finished_and_still_checkpoints`. *Waiting on T003: the tests would be written against T007's trigger, which T003 gates.*
- [x] T007 [US1] *Rebuilt 2026-12-13 as `tervin-app/src/checkpoints.rs`, before each prompt rather than after each Block; a refusal is a notice beside the prompt.* DEFERRED: as T006. Implement `crates/tervin-app/src/checkpoints.rs` (after T003): `after_finish(&state, &app, &block)` on a detached thread, called after `block://finished` is emitted on the PTY path in `commands.rs` and inside `agent_blocks::apply` (both its callers); a Block qualifies when `ended_at` is set and its `cwd` is at or under a registered `ThreadWorktree.path`; writes are serialised per worktree path; emits `block://checkpoint { block_id, thread_id, checkpoint | null, refusal | null }`. Name the module and the event spelling in `docs/ARCHITECTURE.md` (beside `block://started` and `block://finished`) in the same commit. T006 passes. *Waiting on T003.*

**Checkpoint**: every finished Block in a Thread worktree leaves a ref, and the worktree does not notice.

---

## Phase 4: User Story 6 - A slow worktree costs a bounded amount and says so (Priority: P3)

Placed here because T007 runs the writer on every Block; the budget lands before anything draws it.

- [ ] T008 [US6] DEFERRED: built in #180, taken out with the writer. Failing test in `crates/git-service/src/checkpoint.rs`: `a_write_past_its_budget_is_killed_writes_no_ref_and_names_the_budget` (1 ms budget, a 64 MiB untracked file; no ref for the Block; the refusal reads "No checkpoint: the write exceeded 1 ms"; the git child is not running; the temporary index is gone). *Not watched failing: the runner's deadline already existed from T002 when this test was written. With 1 ms the deadline is usually spent before or during the first child, so the kill of a child that was hashing the 64 MiB file is not what this test observes; the kill itself is T002's claim.*
- [ ] T009 [US6] DEFERRED: as T006. *Deferred with T007: the budget path is built and tested in `git-service` (T008); the constant belongs to `checkpoints.rs`, which T007 creates, and a module holding only an unused constant would be dead code.* Implement the budget path and `CHECKPOINT_BUDGET = 5 s` in `crates/tervin-app/src/checkpoints.rs`, its comment giving the reason (nothing waits on the write, so it bounds occupancy and disk work; above the non-held hook's 3.5 s `HOLD_BUDGET`). T008 passes.

---

## Phase 5: User Story 5 - The refs leave with the worktree and stay with a kept one (Priority: P2)

- [ ] T010 [US5] DEFERRED: built in #180, taken out: with nothing writing a checkpoint, deleting refs on every removal ran git children in the project repository for refs nothing makes, and round 2 found it could delete `main` through a planted symbolic ref. `remove_thread_worktree` stays as the one removal function, now for the container quarantine check alone, and its source scan is renamed `no_thread_worktree_is_removed_except_through_the_function_that_checks_its_quarantine`. Failing tests in `crates/tervin-app/tests/thread_worktrees.rs`: `removing_a_worktree_deletes_its_checkpoint_refs_and_a_kept_worktree_keeps_them` (through `thread_stop`); `the_verdicts_removal_deletes_the_refs` (`cleanup_approved`); `a_failed_task_launch_deletes_the_refs_its_runtime_left`; `a_failed_thread_start_deletes_the_refs`; `archiving_a_cancelled_task_deletes_its_threads_refs`; `a_task_owned_checkout_kept_by_thread_stop_keeps_its_refs`. *Built: the first in `thread_worktrees.rs` through `retire_worktree`, which `thread_stop` reaches through `retire_unowned_worktree`; the verdict, archive, failed Task launch and Task-owned tests in `tests/task_verdict.rs`, where the board fixture is (its launched Task's checkout is now named by its Thread, as a real launch names it). `a_failed_thread_start_deletes_the_refs` was not written: `thread_start` needs a live `AppState` and runtime, and its failure path is `retire_worktree`, which the first test drives. Watched failing: four of five; the Task-owned test passed before the change, as a guard that the kept path deletes nothing should.*
- [x] T011 [US5] *Rebuilt 2026-12-13: `remove_thread_worktree` deletes the Thread's store once git has removed the checkout; a kept one keeps it.* DEFERRED: as T010. Implement one function in `crates/tervin-app/src/work.rs` that removes a Thread worktree and then its refs, before the branch goes; `retire_worktree`, `retire_unowned_worktree`, `cleanup_approved`, the failed Task launch cleanup and `thread_start`'s failure path all call it. Add a source-scan test in the same file, `no_thread_worktree_is_removed_except_through_the_function_that_deletes_its_checkpoints`, which fails on a new `remove_worktree` call elsewhere in `crates/tervin-app/src`. T010 passes. *`remove_thread_worktree(git, repo, path)` reads the Thread from the directory's name, which `place_thread` and the Task launch both set to the Thread id, rather than reshaping `ThreadWorktree` (it is `Serialize` and crosses IPC). A sixth path, `place_thread` undoing a checkout whose directory is absent at HEAD, goes through it too; no test drives refs on that path, since nothing can have checkpointed a checkout made a moment before. A failed ref deletion is logged, not returned: the checkout is gone, and reporting the removal as failed would be false.*

---

## Phase 6: User Story 2 - The Runs panel draws the design's rows from what the refs hold (Priority: P1)

- [ ] T012 [REVIEW] [US2] DEFERRED: round 3 NO-GO on the read (findings 9 and 10: availability and baseline sentences without their facts; per-call cost and continuation unbounded). The store's thread filter round 1 passed was built (`3b3f7cba`) and reverted when its one reader, "the last point before the gate refused", was taken out (round 2 finding 8). Failing tests in `crates/tervin-app/tests/thread_worktrees.rs` (after T003): `checkpoint_rows_are_oldest_first_and_joined_to_their_blocks`, `a_row_is_clean_unchanged_since_or_a_shortstat_and_never_two_of_them`, `a_refused_write_is_a_row_with_no_tag_and_the_refusal`, `a_removed_worktree_lists_no_rows`; in `crates/tervin-app/tests/run_trace.rs` (or the test holding `run_list`): `run_list_by_thread_returns_that_threads_refusals_and_no_others`. The refusal row needs the refusal remembered: T007 keeps the last refusal per Block in memory for the session, and the test says so.
- [ ] T013 [REVIEW] [US2] DEFERRED: as T012. Implement `checkpoint_list { thread_id } -> CheckpointRow[]` in `crates/tervin-app/src/commands.rs` (refs read through T005, `git diff --shortstat` per row, `clean` against `HEAD^{tree}`, joined to `blocks_query(for_thread)` by Block id), registered in `lib.rs`; `RunFilter.thread_id` in `crates/tervin-app/src/work.rs` and `run_list`; `checkpointList` and the `RunFilter` field in `ui/src/lib/api.ts`. Committed with T015. T012 passes.
- [ ] T014 [US2] DEFERRED: needs T013's read, deferred. (048 phase 6 is built: History's Runs tab.) Failing tests in `ui/src/surfaces/runs/runs.dom.test.tsx`: `draws_one_checkpoint_row_per_ref_and_says_from_which_facts_each_sentence_came` (two refs and a running Block: three rows in order, the third `live` with "No checkpoint until this Block finishes."); `the_row_before_a_refused_run_says_it_was_the_last_point_before_the_gate_refused`; `a_refused_write_draws_no_tag_and_the_hosts_sentence`; `worktree_clean_is_never_drawn_for_a_tree_that_differs_from_head` (SC-004); `each_empty_state_says_why` (no checkpoints yet; ran in the project checkout; worktree removed); `rewind_in_terminal_is_absent_where_the_thread_has_no_pane_here`.
- [ ] T015 [US2] DEFERRED: as T014. Implement the Checkpoints panel in History's Runs tab (048 T080), shown for the selected Run's Thread beside `RunTrace`: title "Checkpoints on run_<8 hex of the Thread id>", rows from `checkpointList`, `blocksQuery` and `runList({ thread_id })`, sentences per FR-007, refreshed on `block://checkpoint`; "Rewind in Terminal" opens the Terminal on the Thread's pane. Strings in `ui/src/lib/strings.ts`. T014 passes.

---

## Phase 7: User Story 3 - The header chip names a checkpoint, and only one that exists (Priority: P2)

- [ ] T016 [US3] DEFERRED: built (`692a5f3d`, `d76f9ed9`, both tests watched failing) and taken out (`97092da4`): round 2 finding 5 showed a shell Block's host cannot be told from a remote shell reporting `local`, so round 3 checkpointed agent Blocks only, and an agent Block has no card in a pane; `cp_live` would have promised a checkpoint for a shell Block that never gets one. Failing test in `ui/src/terminal/blockheader.dom.test.tsx`: `the_chip_names_a_checkpoint_only_after_an_event_names_one_and_reads_live_while_running` (no chip on a sealed card without one; `cp_<7hex>` with the design's title after `block://checkpoint`; `cp_live` titled "No checkpoint until this Block finishes." on a running Block in a Thread worktree; no chip on a running Block outside one, while the write is in flight, or after a refusal). The pointer tests on the header keep passing.
- [ ] T017 [US3] DEFERRED: as T016. Implement: `CardMeta.checkpoint` in `ui/src/terminal/blockcards.ts`; one `block://checkpoint` listener beside the `block://finished` listener in `ui/src/App.tsx`; the chip in `ui/src/terminal/BlockHeader.tsx` in 048 T045's card style. `docs/COMPONENTS.md` gains the chip and its absence rule. T016 passes.

---

## Phase 8: User Story 4 - Replay plays one Thread's recorded events and runs nothing (Priority: P2)

- [x] T018 [US4] *Built in `ui/src/surfaces/graph/agentgraph.dom.test.tsx` rather than `dock.dom.test.tsx`: spec 010 moved the track to the Graph surface and the Terminal's dock is a preview with no track. `replay_scopes_the_track_to_one_thread_starts_from_zero_and_calls_no_host` and `live_ends_the_replay_and_draws_every_thread_again`, watched failing (no `replayThread`); and in `ui/src/surfaces/runs/runs.dom.test.tsx`, `replay_plays_the_runs_thread_on_the_graph_and_says_what_a_replay_proves`, watched failing, and `draws_no_replay_for_a_run_that_names_no_thread`, a guard that passed before. One departure: Replay opens the Graph's Trace view rather than leaving the reader where they were, because the track is mounted nowhere else and a toast saying a replay is running while no playhead moves would be a claim nothing performs; so the toast carries no "Trace" action.* Failing test in `ui/src/surfaces/terminal/dock.dom.test.tsx`: `replay_scopes_the_track_to_one_thread_starts_from_zero_and_calls_no_host` (two Threads with events; "Replay run_X" in the Runs tab leaves the surface where it is, shows the toast "Replaying from the recorded trace. No model is called and no file is written.", the ticks span only Thread X, `live` false, `position` 0, `playing` true, no `api` call but reads; the toast's "Trace" opens the Terminal with the dock on its Trace view and the scope kept). `moves_auto_follow_and_the_tracks_live_together_because_they_are_one_boolean` keeps passing.
- [x] T019 [US4] *Built: `fleetReplay`, `replayThread` and `endReplay` in `ui/src/lib/store.ts`; the scope in `ui/src/surfaces/graph/useFleet.ts`, which the present (Live, the right edge, the end of the track) ends; the design's toast verbatim; the Replay panel under a selected Run that names a Thread in `ui/src/design/tervin/Runs.tsx`, its own panel rather than a row of the deferred Checkpoints panel, with the design's two sentences verbatim. Not observed in the real window (T029).* Implement `scope: string | null` in `ui/src/surfaces/terminal/useFleet.ts` filtering the track's rows; the Replay row in the Runs tab's panel (the design's "Replay is deterministic" sentence verbatim); the toast with its "Trace" action. T018 passes.

---

## Phase 9: Measurements, documents and the journey

- [ ] T020 DEFERRED: nothing writes a checkpoint, so there is no write to measure. (Round 3's gate records a probe, not the product: `git add -A` of this repository's 1,784 tracked files into a fresh store took 0.70 s, a second 0.04 s, load average 110.) Measure the write on this repository's own worktree (wall time, tracked-file count, load average beside it) during the e2e journey and add the row to `docs/PERFORMANCE.md` (SC-002). A number taken under load says so. *Deferred: the row is taken during the e2e journey, which needs T007 wired and the interface (T022).*
- [ ] T021 [P] DEFERRED: no capture exists, so `SECURITY.md` gains no sentence; `docs/superpowers/TODO.md`'s checkpoint items stay open and now name this outcome. `docs/superpowers/TODO.md`: close the checkpoint items near `:317-320` and mark the checkpoint clause answered, leaving spec 010's and spec 013's clauses open (FR-011). `SECURITY.md`: refs under `refs/tervin/` stay local and an untracked secret captured in one is in the local object store only. *Deferred to T007: until a finished Block writes a ref, the `SECURITY.md` sentence would describe a capture the product does not make, and the `TODO.md` items close only when the chip and the panel exist.*
- [ ] T022 DEFERRED: the journey is of checkpoints, which are deferred. `tests/e2e/well.e2e.ts` journey (SC-003): a real zsh in a Thread worktree runs three commands; the Runs tab's panel draws the live row until the third ends, then the chip appears on the Block and the row gains its tag.

---

## Phase 10: Owner questions

- [ ] T023 BLOCKED: an owner decision, moot until checkpoints are resumed; the owner unblocks it. Checkpoint the project checkout too? Default: no; only Thread worktrees, which have a removal moment for their refs. *Default taken on `wave-4-checkpoints`: no; only a Thread worktree is checkpointed.*
- [x] T024 *Built 2026-12-13 on the coordinator's brief: `checkpoint_restore` and Review's Checkpoints.* BLOCKED: an owner decision; the owner unblocks it. A "Restore worktree to here" verb? Default: no, a follow-on spec: it is a High write under Rules with an approval and a Ledger row. The titles name the ref so `git checkout <ref> -- .` stays the person's own classified command. *Default taken: no restore verb; nothing built writes a worktree from a checkpoint.*
- [ ] T025 BLOCKED: an owner decision; the owner unblocks it. The rewind display half ("Rewind here") was planned in `.superpowers/` files that are not in this repository. Should it be re-specified, or dropped? Default: out of this spec; the chip and the panel ship without it. *Default taken: rewind is out of this spec; nothing built draws it.*
- [ ] T026 BLOCKED: an owner decision, moot while the panel and the chip are deferred; the owner unblocks it. The Checkpoints panel, its empty sentences and the `cp_live` title are composed; 048's pack draws none of them. Default: composed as the spec words them, listed in 048's `seen.md` as composed. *Default taken for when T015 and T017 are built: composed as the spec words them. Nothing built yet draws them.*

---

## Phase 11: Gates

- [x] T027 *Run on `wave-4-017-checkpoints` for what this branch changed: `cargo fmt` and `cargo clippy -p <crate> --all-targets -- -D warnings` for git-service, block-engine and tervin-app, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files, `pnpm typecheck:ui` and `eslint` on the changed TypeScript.* `cargo fmt`, `cargo clippy --workspace --all-targets`, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed files. *Run for the host half on `wave-4-checkpoints` (fmt per crate, clippy workspace clean, NUL sweep over the changed files clean); left open until the interface tasks land.*
- [ ] T028 BLOCKED: the full suites run in the coordinating session, one at a time, under the load rule this wave works by; it unblocks this. Run here instead: `cargo test -p git-service --lib`, `cargo test -p tervin-app --test thread_worktrees --test task_verdict`, the `no_thread_worktree` scan, and single vitest files (graph, runs, history, terminal, `ui/src/lib/docs*`, the design scans). `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record totals and the consistency tests bound (`docs.cratemap.test.ts` for T005 and T007, `ipc.registered.test.ts` for T013 with T015, `docs.claudemd.test.ts` unchanged) (SC-001, SC-005). *Partly run for the host half: `cargo test --workspace --no-fail-fast` and `pnpm exec vitest run docs`; the full vitest run, `pnpm lint` and `pnpm typecheck` were not, since no TypeScript changed. Left open until the interface tasks land.*
- [ ] T029 BLOCKED: observe in the real app; the screen was locked on 2026-11-19. A person at the Mac unblocks it; what is left to see is Replay from the Runs tab. Real window, after 048 phase 7: launch a Thread into a worktree, run commands, see the chip and the panel, replay the Thread, stop it and confirm with `git for-each-ref refs/tervin/` in a shell that the refs left with the worktree. Write what was and was not seen.

---

## Dependencies and execution order

- T001 first; T002 before T005. T003 before T007, T012 and T013.
- US1 (T004 to T007) before everything that reads a checkpoint. US6 (T008, T009) right after T007.
- US5 (T010, T011) after T005.
- US2 host (T012, T013) after T007; its UI (T014, T015) after 048 phase 6 and commits with T013.
- US3 (T016, T017) after T007 and 048 phase 3. US4 (T018, T019) after 048 phase 7 and T015.

## Parallel opportunities

- T002 beside T003.
- T010 and T011 beside T006 and T007 once T005 is in.
- T016, T017 beside T012, T013.

## Implementation strategy

1. Writer and its bound: T001, T002, T004, T005, T008, T009 (git-service only).
2. Review, then the trigger and removal: T003, T006, T007, T010, T011.
3. Reads and the panel with 048 phase 6; the chip with 048 phase 3; Replay with 048 phase 7.
4. Measurement, journey, gates.
