# Codex review of the built diff (b9291819), verbatim, and what was done

| Finding | Answer |
|---|---|
| P1 a continued session takes no hold | Fixed: `stored_session` takes it. `a_roles_session_continued_as_a_new_thread_keeps_the_roles_tools` |
| P2 `finish_merged` takes no hold | Fixed. `a_read_that_finds_the_approved_commit_merged_finishes_the_task_and_no_other` |
| P2 Stop Thread removes an archived Task's checkout another process resumed | Fixed in `retire_unowned_worktree`. It still clears the Thread's launch record first, as before. `tests/arena.rs`, the second-process test |
| P2 a refused arena spends the Task's only one (introduced) | Fixed: `arena::reserve` takes the hold and hands it to the caller. Same test |
| P3 a refused Approve keeps Orbit's reason | Fixed: held before the reason is noted. `an_approve_refused_for_another_tervins_agent_keeps_no_reason` |

One review, as the owner's rule of 2026-12-10 says; the fixes were not reviewed again.

## Findings

**P1 — A Task session can be continued without acquiring the hold.**  
[commands.rs:7152](crates/tervin-app/src/commands.rs#L7152), [commands.rs:7260](crates/tervin-app/src/commands.rs#L7260), [commands.rs:7448](crates/tervin-app/src/commands.rs#L7448). **Pre-existing path, missed by this change.**

`thread_start` accepts a `resume_id`. It retrieves the original Task, applies its Role and token restrictions, resumes the agent and records the Task ID on the new Thread. Registration unconditionally receives `None` for `task_hold`.

Concrete input: launch a resumable Task, quit Tervin, then continue its recorded session through `thread_start` with the original profile, `cwd` set to the Task checkout and `share_worktree: true`. Another Tervin can delete the Task or approve it and remove the clean checkout while the continued agent runs. [thread_resume.rs:913](crates/tervin-app/tests/thread_resume.rs#L913) already demonstrates that continuation carries the Task ID.

**P2 — Completing a merged pull request bypasses the hold.**  
[work.rs:1937](crates/tervin-app/src/work.rs#L1937), [work.rs:1843](crates/tervin-app/src/work.rs#L1843), [work.rs:1927](crates/tervin-app/src/work.rs#L1927). **Pre-existing path, missed by this change.**

A runs a Task agent in Review. Its open PR receives an Approve, which the plan deliberately permits. GitHub merges that commit. B refreshes PR status.

B calls `finish_merged` without acquiring the hold. Its local registry contains no agent to stop, so it can answer the gate, mark the Task Done, close its arena and run loser cleanup while A still owns the agent. The store writes the gate answer at [store.rs:4088](crates/tervin-work/src/store.rs#L4088). This exceeds the plan's exception for merely recording an open-PR approval.

**P2 — Stop Thread can remove another process's resumed checkout.**  
[commands.rs:9554–9567](crates/tervin-app/src/commands.rs#L9554), [work.rs:3852–3882](crates/tervin-app/src/work.rs#L3852). **Pre-existing path, missed by this change.**

Concrete sequence:

1. A rejects a resumable Task. Its registration goes away, but its clean checkout and launch record remain.
2. Reopen the cancelled Task to Backlog. B resumes its original Thread.
3. Archive the non-cancelled, non-arena Task. This is deliberately permitted.
4. Send `thread_stop` for that Thread ID to A.

A still has the worktree entry. It finds no local session, excludes archived Tasks from the ownership check and proceeds to Git removal without acquiring B's hold. It also clears the shared launch record before checking ownership.

**P2 — A refused arena launch can consume the Task's only arena.**  
[arena.rs:733](crates/tervin-app/src/work/arena.rs#L733), [arena.rs:346–351](crates/tervin-app/src/work/arena.rs#L346), [work.rs:8461](crates/tervin-app/src/work.rs#L8461). **Introduced by this change.**

A begins an ordinary launch and pauses after acquiring the hold but before writing its claim. B reserves an arena for the same previously unlaunched Task. Reservation succeeds because it does not ask for the hold. Each lane then receives `agent_elsewhere`, and B records each as failed.

B returns `arena_not_started`, leaves a closed arena on the board and cannot retry an arena for that Task. The schema allows [one arena per Task](crates/tervin-work/src/store/arena.rs#L27). A lock-directory creation failure produces the same lasting result within a single process.

Acquire the hold before reservation and keep it through lane startup.

**P3 — A refused Approve can still record an Orbit override.**  
[work.rs:3313](crates/tervin-app/src/work.rs#L3313), [work.rs:3358](crates/tervin-app/src/work.rs#L3358). **New refusal with a pre-existing ordering problem.**

With a failing Orbit verification, supply a matching override reason while another Tervin owns the Task. `note_override` persists the reason before `hold_task` returns `agent_elsewhere`. Retrying can append it again. This contradicts the plan's promise that refusal changes nothing.

## Locking and lifecycle

- **Counter and release:** The ordinary launch, arena lane and `thread_resume` paths transfer ownership correctly, including successful launches with subsequent persistence errors. I found no counter imbalance, premature release of a registered Thread's hold, or ordinary self-refusal.
- **Fork and crash:** Explicit unlock before close is correct for inherited descriptors during normal release. The crash guarantee has a small qualification. A child between fork and exec can retain the inherited lock after its parent is killed until it closes the descriptor, execs or exits.
- **Lock ordering:** I found no new opposite-order locking cycle or `TASK_HOLDS` guard spanning an await. [work.rs:3896](crates/tervin-app/src/work.rs#L3896) does perform synchronous filesystem operations on the async worker during archive. Slow filesystem operations can also delay unrelated hold acquisition and release because the registry mutex covers file creation and opening.
- **Containers:** [containers.rs:310](crates/tervin-app/src/containers.rs#L310) retires failed launches without a hold. Its failed-outcome requirement and container cleanup checks distinguish that path from a registered successful launch. I found no concrete live-agent removal through that path.
- **Single process:** Normal ownership counting preserves existing behaviour. Lock-file I/O failures introduce new refusals. The existing race between an ordinary launch and same-process deletion also remains because ordinary `launch_prepared` does not take the verdict mutex.

## Tests

The new [arena test](crates/tervin-app/tests/arena.rs#L1040) genuinely starts another process, launches ACP subprocesses, coordinates their ownership and checks release after stopping and killing the owner. The [resume test](crates/tervin-app/tests/thread_resume.rs#L481) genuinely contends with a separate Python process.

Their coverage has limits. The arena fixture manually transfers the hold into `ThreadRuntime`, bypassing production registration. The resume test checks refusal before launch but does not demonstrate that a successfully registered resume retains its hold. Neither covers the alternative continuation, merged-PR completion, stale Stop Thread or arena reservation cases above.

I reviewed the specified diff and surrounding code statically. No files were edited, and no builds or tests were run.

**NO-GO**