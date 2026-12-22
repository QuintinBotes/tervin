# Correctness review — `8bc8c5f4`

**NO-GO.** The most serious new defect is that a background capture can delete an entire checkpoint store without confirmation that its worktree was retired. Restore also has two reproducible undo failures, and the queue does not establish a reliable boundary around restore.

I reviewed `HEAD` against `HEAD~1`, the implementation plan, architecture, previous findings and their dispositions, and the new tests. This was read-only. I did not run tests or create Git fixtures. The inputs below are regression cases derived from the code. Where Git's behavior matters, I checked upstream Git 2.54.0 source.

## P1 — File safety and recovery

### 1. A background capture can destroy the only remaining copy of a person's work

**Introduced.** [checkpoints.rs:174–190](crates/tervin-app/src/checkpoints.rs#L174) · [checkpoints.rs:313–334](crates/tervin-app/src/checkpoints.rs#L313)

**Input:** Capture a checkpoint containing an untracked `notes.txt`. Delete `notes.txt` from the worktree. While the next command's capture is running, move the worktree to another directory with `git worktree move`.

The second `worktree.is_dir()` returns false. The worker calls `forget`, which recursively deletes the entire store, including the checkpoint containing `notes.txt`.

A temporary filesystem error produces the same decision. Neither case establishes that Tervin successfully retired the checkout.

**Fix:** Make confirmed retirement the sole authority for store deletion. Coordinate it with pending captures under the Thread gate and retain the store whenever checkout identity or availability is uncertain.

### 2. An ignored file created during restore can still be overwritten without a backup

**Pre-existing.** [checkpoint.rs:404–421](crates/git-service/src/checkpoint.rs#L404) · [checkpoint.rs:500–524](crates/git-service/src/checkpoint.rs#L500)

**Input:** Checkpoint A contains a previously tracked `local.txt` and a `.gitignore` covering it. Remove it from the project index and disk. Start restoring A. After `in_the_way` checks `local.txt`, save new, irreplaceable contents there from an editor.

The safety checkpoint contains no `local.txt`. The separate preflight has already passed. Git permits `read-tree -m -u` to overwrite the newly created ignored file.

This is the remaining concurrent-save case from the previous review. The new link handling does not close it. [Git's read-tree behavior](https://github.com/git/git/blob/v2.54.0/builtin/read-tree.c#L210-L219) · [Git's ignored-file overwrite decision](https://github.com/git/git/blob/v2.54.0/unpack-trees.c#L2270-L2276)

**Fix:** Preserve displaced files at replacement time, or enforce collision protection throughout application. The unconditional “so nothing is lost” confirmation is unsafe meanwhile.

### 3. Opening a subdirectory of a Thread checkout as the project permits restoring the open project

**Pre-existing.** [review_git.rs:119–161](crates/tervin-app/src/review_git.rs#L119) · [review_git.rs:490–497](crates/tervin-app/src/review_git.rs#L490) · [commands.rs:12398–12400](crates/tervin-app/src/commands.rs#L12398)

**Input:** Tervin holds checkout `/worktrees/thr_1`. Open `/worktrees/thr_1/src` as the project. Make an uncommitted edit there, stop the agent and restore the Thread's earlier checkpoint.

Review resolves the project's Git root to `/worktrees/thr_1`, which qualifies as the registered checkout. The restore guard compares the checkout with `/worktrees/thr_1/src` and allows the operation.

The open project's files are consequently replaced. The safety checkpoint provides recovery in the ordinary case, but the explicit exclusion of the person's project is ineffective.

**Fix:** Compare the verified physical Git checkout roots, including projects opened below the checkout root.

## P2 — Restore semantics and capture

### 4. Restoring a directory over a link succeeds, but restoring its undo checkpoint fails

**Pre-existing refusal, newly exposed by this commit's tracked-directory support.** [checkpoint.rs:500–522](crates/git-service/src/checkpoint.rs#L500) · [checkpoint.rs:1301–1330](crates/git-service/src/checkpoint.rs#L1301)

**Input:** Extend `a_tracked_directory_replaced_by_a_link_is_still_checkpointed_and_put_back`. Save the SHA returned by its restore, then restore that SHA.

The original restore replaces link `d` with directory `d/f.txt`. Undo now wants to write `d` as a link. `had` contains `d/f.txt`, but no entry called `d`. The directory exists and is the final path, so `in_the_way` refuses it.

It also incorrectly says Git ignores `d`. The contents were captured.

**Fix:** Distinguish a directory completely represented by captured descendants from one containing uncaptured files. Test both directions of the transition.

I found no evidence that the new `linked` check itself writes through a stationary parent symlink in the tested forward direction.

### 5. An empty submodule cannot be restored to its empty state

**Introduced.** [checkpoint.rs:254–265](crates/git-service/src/checkpoint.rs#L254) · [checkpoint.rs:392–405](crates/git-service/src/checkpoint.rs#L392)

**Input:** Take checkpoint A with initialized submodule `lib` containing `lib.c`. Delete every tracked and non-ignored file in `lib`, leaving its `.git` administration intact. Restore A, then restore the returned undo SHA.

The safety checkpoint represents the empty submodule with no paths. Undo interprets that absence as “this checkpoint knows nothing about the submodule,” excludes the current `lib.c` from its own safety capture and leaves it on disk. It can return success.

**Fix:** Record submodule coverage independently of file membership. An observed empty submodule and an unobserved submodule require different restore behavior.

### 6. A nested clone can be mistaken for a tracked submodule, and restore can write into an untracked clone

**Introduced misclassification. The restore-side omission also existed before.** [checkpoint.rs:226–265](crates/git-service/src/checkpoint.rs#L226) · [checkpoint.rs:394–421](crates/git-service/src/checkpoint.rs#L394)

**Input A:** Track a regular file `vendor`. Remove it from disk without changing the index, then put an independent Git clone at `vendor`. Capture.

The cached listing still names `vendor`. It is now a directory containing `.git`, so `members` recurses into it. No check establishes that the index entry is a gitlink.

**Input B:** Capture A containing ordinary `vendor/old.txt`. Remove that directory from the project index and replace it with an untracked clone lacking `old.txt`. Restore A.

The safety capture skips the clone. The collision check permits its existing directory as an ancestor of the absent file. Restore can create `old.txt` inside the clone. Undo skips the clone again.

**Fix:** Identify gitlinks using the project index mode `160000`. Protect independent repository roots on both sides of restore.

### 7. Capture still writes project metadata, now including submodule metadata

**Pre-existing behavior, newly extended to submodules.** [checkpoint.rs:227–239](crates/git-service/src/checkpoint.rs#L227) · [checkpoint.rs:260](crates/git-service/src/checkpoint.rs#L260) · [lib.rs:219–246](crates/git-service/src/lib.rs#L219)

**Input:** Enable a split index in an initialized submodule. Record the mtime of its `sharedindex.*`, then take a checkpoint without changing any files.

Git refreshes the backing file's mtime while reading the split index. Comparing index bytes and object counts misses this write. [Git's split-index read](https://github.com/git/git/blob/v2.54.0/read-cache.c#L2224-L2249)

The inherited Trace2 environment case from the previous review also remains.

I found no additional demonstrated route to a project-configured hook or filter through the new ordinary `ls-files` and `rev-parse` calls. They use the existing contained runner. The project-write guarantee nevertheless fails.

## P2 — Queue, publication and retirement

### 8. Restore silently discards eligible commands, even when restore fails

**Introduced.** [review_git.rs:501–510](crates/tervin-app/src/review_git.rs#L501) · [checkpoints.rs:212–220](crates/tervin-app/src/checkpoints.rs#L212)

**Input:** Queue a finished pane command while restore is ahead of its worker at the Thread gate. Request restoration of an unknown, syntactically valid SHA.

`drop_waiting` discards the command before Git checks checkpoint membership. Restore then refuses. The worker finds an empty queue. No checkpoint and no refusal are emitted for the command, although the files never changed.

The new test at [checkpoints.rs:438–440](crates/tervin-app/src/checkpoints.rs#L438) explicitly asserts the silence.

**Fix:** Settle every drained command with a checkpoint or explicit refusal. Preserve pending work when restore fails before applying.

### 9. A command can receive a checkpoint containing files from after a restore

**Introduced.** [commands.rs:1382–1428](crates/tervin-app/src/commands.rs#L1382) · [checkpoints.rs:146–169](crates/tervin-app/src/checkpoints.rs#L146) · [review_git.rs:509–510](crates/tervin-app/src/review_git.rs#L509)

**Input:** A pane command finishes and writes `a.txt = new`. Delay its persistence thread. Restore a checkpoint containing `a.txt = old`. Allow the persistence thread to finish and enqueue the command.

The restore drained the queue before the command entered it. The worker captures `old` and announces that SHA for the command that wrote `new`.

The same outcome occurs when a command enters the queue after restore's drain but before its write.

**Fix:** Reserve the command's position at the original finish event. Associate reservations with a restore generation and explicitly refuse obsolete reservations.

### 10. Retirement can recreate a store or publish a stale chip

**Introduced command race, with a pre-existing prompt race.** [checkpoints.rs:156–190](crates/tervin-app/src/checkpoints.rs#L156) · [work.rs:3708–3722](crates/tervin-app/src/work.rs#L3708) · [commands.rs:8761–8775](crates/tervin-app/src/commands.rs#L8761)

**Input A:** Let a queued worker retain a checkout path. Retire the clean checkout and delete its store. Recreate an ordinary directory at that pathname before the worker takes the gate.

Both directory checks pass. `open_store` runs before repository membership is established, so even a failed capture can recreate the retired store.

**Input B:** Let the worker complete its final directory check. Retire the worktree and emit `checkpoint://forgotten` before its announcement loop emits `block://checkpoint`.

The window removes the chip and then adds it again for a nonexistent store. A waiting `thread_send` can likewise recreate a removed store using its earlier worktree lookup.

**Fix:** Serialize retirement, admission and publication against the registered worktree's lifetime. Directory existence cannot establish that lifetime.

### 11. A failed Block-ref update falsely reports that no checkpoint was taken

**Introduced.** [checkpoint.rs:127–148](crates/git-service/src/checkpoint.rs#L127) · [checkpoint.rs:318–332](crates/git-service/src/checkpoint.rs#L318) · [checkpoints.rs:191–197](crates/tervin-app/src/checkpoints.rs#L191)

**Input:** Start with a valid store. Make the `refs/tervin/blocks` directory unwritable while leaving `refs/tervin/checkpoints` writable. Change a file and finish a command.

`capture` publishes the new chain commit. The separate Block-ref update fails. The window receives “No checkpoint was taken after this command,” while Review can list that very checkpoint under the command's label.

**Fix:** Publish both references atomically where possible, or distinguish a saved checkpoint from a failed association.

### 12. The gate can remain occupied beyond the advertised deadline, and lock age does not establish ownership

**Mixed.** [checkpoint.rs:131–136](crates/git-service/src/checkpoint.rs#L131) · [checkpoint.rs:553–559](crates/git-service/src/checkpoint.rs#L553) · [checkpoint.rs:583–594](crates/git-service/src/checkpoint.rs#L583) · [lib.rs:323–330](crates/git-service/src/lib.rs#L323) · [lib.rs:670–674](crates/git-service/src/lib.rs#L670)

**Input:** Stall the worktree's `rev-parse` while a prompt waits behind the command worker. It receives the shared five-minute deadline. Stall an existing store's configuration read and that subprocess has no deadline at all.

Separately, suspend a Git child holding `index.lock` and leave it suspended past the stale-lock threshold. The timeout sends SIGTERM and returns without confirming termination. A later capture removes the still-owned lock on age alone.

The configuration read and incomplete termination are inherited. The longer command capture and age-based removal are new.

I found no direct mutex-order cycle in the new waiting-map code. These are nevertheless concrete progress and lock-ownership failures.

## P2 — The byte limit and IPC read

### 13. The 2 GiB limit is an estimate that allows unbounded growth

**Introduced.** [checkpoint.rs:278–285](crates/git-service/src/checkpoint.rs#L278) · [checkpoint.rs:429–470](crates/git-service/src/checkpoint.rs#L429) · [checkpoint.rs:143–148](crates/git-service/src/checkpoint.rs#L143)

**Input:** Start with a store at its limit, then repeatedly create uniquely named empty files and finish commands. Alternatively, repeatedly finish unchanged commands.

`adding == 0` returns success without checking the store. Empty files still produce trees, commits and index growth. Unchanged commands still produce new loose refs. `count-objects -v` excludes the index and refs, and summing raw file lengths excludes new tree and commit overhead.

A first over-limit capture also initializes the store before checking capacity.

**The restore exemption is correct.** [checkpoint.rs:404](crates/git-service/src/checkpoint.rs#L404) explicitly passes `None`, so the restore safety capture never invokes `within`.

### 14. `checkpoint_blocks` bounds returned rows but leaves the underlying read unbounded

**Introduced.** [checkpoint.rs:161–185](crates/git-service/src/checkpoint.rs#L161) · [checkpoint.rs:190–211](crates/git-service/src/checkpoint.rs#L190) · [checkpoints.rs:256–269](crates/tervin-app/src/checkpoints.rs#L256)

**Input:** Give a Thread 500,000 unchanged command refs pointing at one checkpoint. Open its Run repeatedly.

Every request enumerates every ref, buffers the complete output, constructs a vector and then another hash map. It also computes shortstats for up to 200 commits before selecting 50 Blocks. Large changed blobs make that independently expensive.

**Thread isolation:** The SQL predicate at [store.rs:1194–1197](crates/block-engine/src/store.rs#L1194) does correctly restrict returned Block records to the supplied Thread. I found no ordinary cross-Thread Block join in the IPC response.

### 15. The read can return an empty list for a Thread that has checkpoints

**Introduced.** [checkpoints.rs:264–270](crates/tervin-app/src/checkpoints.rs#L264) · [store.rs:1249–1252](crates/block-engine/src/store.rs#L1249) · [useRunCheckpoints.ts:52–55](ui/src/surfaces/runs/useRunCheckpoints.ts#L52)

**Input:** Record one checkpointed command followed by 50 refused or otherwise uncheckpointed Blocks on the same Thread.

SQLite selects the newest 50 Blocks before the checkpoint join. All are discarded. The existing checkpoint disappears from the answer, and Runs can say “No checkpoints yet.”

The plan requires the newest 50 commands **having checkpoints**. Apply the limit after establishing membership.

## P2 — Interface claims

### 16. Runs attributes another Thread's or a person's refused command to the selected Thread

**Introduced.** [checkpoints.rs:98–101](crates/tervin-app/src/checkpoints.rs#L98) · [checkpoints.rs:201–207](crates/tervin-app/src/checkpoints.rs#L201) · [useRunCheckpoints.ts:27–46](ui/src/surfaces/runs/useRunCheckpoints.ts#L27)

**Input:** Open a person's shell with no Thread association in Thread A's worktree. Finish a command whose checkpoint exceeds the limit.

The refusal event carries A's ID because A owns the worktree. Runs appends the person's command under A's Run. Had capture succeeded, the exact SQL Thread filter would have excluded that same command.

The event needs separate worktree-owner and originating-Thread fields.

### 17. “Worktree clean at this point” exceeds the evidence

**Introduced.** [checkpoint.rs:128–137](crates/git-service/src/checkpoint.rs#L128) · [useRunCheckpoints.ts:11](ui/src/surfaces/runs/useRunCheckpoints.ts#L11)

**Input:** Start with committed `a.txt = one`. Stage `a.txt = two`, then change its working contents back to `one` without changing the index. Finish a command.

The captured tree equals HEAD's tree, so Runs says the worktree was clean. Git reports staged and unstaged changes. The implementation compared file trees and never established index cleanliness.

“Checkpoint files match HEAD” accurately describes the observation.

## P3 — Display and test coverage

### 18. Runs invents completion times and eventually stops refreshing

**Introduced.** [useRunCheckpoints.ts:17–35](ui/src/surfaces/runs/useRunCheckpoints.ts#L17) · [agent_blocks.rs:379–380](crates/tervin-app/src/agent_blocks.rs#L379) · [store.ts:5788–5793](ui/src/lib/store.ts#L5788)

**Input A:** A command lasts ten minutes and its adapter supplies no duration. The host records a real `ended_at`, but the IPC projection omits it. Runs displays its start time as its completion time.

**Input B:** Accumulate 2,000 announcements for one Thread, then finish another command while viewing its Run. Insertion evicts one old announcement, leaving the count unchanged. The refresh effect never runs.

Return the recorded completion time and refresh on event identity or revision.

### 19. The new end-to-end assertion expects a label that deduplication deliberately omits

**Introduced.** [layouts.e2e.ts:862–898](tests/e2e/layouts.e2e.ts#L862) · [checkpoint.rs:303–310](crates/git-service/src/checkpoint.rs#L303)

**Input:** Run the added journey on a stable checkout after its initial prompt checkpoint. Its commands are `pwd -P`, `git branch --show-current` and `true`.

All can reuse the existing checkpoint. The final card receives a valid SHA, but Review retains the earlier commit's label. The test waits for a row containing the final command text, which need never exist.

Assert the SHA association, or deliberately change a fixture file before expecting a new commit label.

---

The release blockers are the unconfirmed deletion of checkpoint history, the remaining overwrite race, the project-directory exclusion gap and the unreliable restore boundary. The submodule coverage and link-undo failures also need round-trip regression tests before the interface can promise recovery.

**NO-GO**
---

# What was done about each (2026-12-22)

The text above is the reviewer's, of commit `8bc8c5f4`. One review, so what follows was not reviewed again.

| # | Outcome |
|---|---|
| 1 | Fixed. Only `remove_thread_worktree` retires a Thread, and only a retired Thread's store is deleted: `only_a_removal_deletes_a_store_and_nothing_makes_it_again`. |
| 2 | Fixed, though older. The files are now moved by `git checkout --no-overwrite-ignore`: `a_file_saved_while_a_restore_is_starting_is_not_overwritten`. What is left is the instant between git's own check of one file and its write of it. |
| 3 | Fixed, though older. A project opened anywhere inside the copy refuses the restore: `checkpoints_are_kept_only_for_an_agents_copy_and_never_restored_while_an_agent_runs`. |
| 4 | Fixed. A directory whose every file is in the checkpoint just taken is no longer in the way; one holding any other file still is, and is named: `a_tracked_directory_replaced_by_a_link_is_still_checkpointed_and_put_back`. |
| 5 | Fixed. A checkpoint's message names the submodules it holds, an empty one too: `an_empty_submodule_is_put_back_empty`. |
| 6 | Fixed. A submodule is what the project's index says is one, and a restore refuses to write into any other repository: `a_clone_where_a_tracked_file_was_is_neither_read_nor_written`. |
| 7 | Left, as it was before this change. git touches the time of a split index's shared file, and `GIT_TRACE2_*` is inherited; no content of the project's is written. |
| 8, 9 | Fixed. A command keeps the count of restores from the moment it ended. One that ended before a restore wrote is told so, and one waiting through a restore that was refused is still checkpointed: `commands_that_finish_together_share_a_checkpoint_and_one_a_restore_wrote_over_is_told_so`. |
| 10 | Fixed with 1. A store made while its worktree was being removed is deleted again, and the announcement and the removal share a lock. |
| 11 | Fixed. The checkpoint and its commands' names are one ref transaction: `a_checkpoint_its_command_cannot_be_recorded_with_is_not_kept`. |
| 12 | Partly. Every `git` here now has the 60-second deadline. The stale lock is still judged by age: to be wrong, a `git` told to stop has to have been suspended for more than five minutes, and what it could spoil is Tervin's copy of the index. |
| 13 | Partly. A full store now takes no new file of any size: `a_full_store_takes_no_more_files_however_small`. The few bytes a command's own ref adds are not counted. |
| 14 | Partly. The comparison is made for the 50 rows drawn and no others. Every command's ref in the Thread's store is still read. |
| 15 | Fixed. The commands are read a page at a time until 50 with a checkpoint are found: `a_threads_list_joins_its_commands_to_their_checkpoints_oldest_first`. |
| 16 | Fixed. The event names the Thread that ran the command beside the one whose copy it is, and Runs reads the first. |
| 17 | Fixed. "The same files as the commit checked out." |
| 18 | Fixed. No time is drawn where the runtime gave no duration, and a refresh follows the newest checkpoint rather than how many there are. |
| 19 | Fixed. The journey looks for the checkpoint by its id. It has not been run. |
