# Review round 1 (Codex gpt-6.3-astra, read-only, of commit 5c68739d)

## What was done with each finding

- P2 stale passing run: pre-existing in spec 001. `task_gates` carries no snapshot of the work, and the card shows the same pass; this change reads it and introduces no new way to make it stale. Reported for the coordinator (a person's Run checks mid-turn, and a handoff send that does not call `thread_sent`).
- P2 following the refusal cannot satisfy it: the behaviour the issue asks for (no completion without Tervin's own evidence, and Tervin runs checks only when the turn completes). The reason now says so: only Tervin's own run counts, it runs when the turn completes, leave the task open.
- P2 separate reads: fixed by reading the check list before the results; changing the list forgets the results in the same write, so the results read after it are never older than it.
- P2 claimed card before `in_progress`: pre-existing in spec 001's `task_on_thread`, which its own checks use; the window is the launch's own bookkeeping before the agent's first reply. Reported, not changed.
- P2 board contention: the read now runs on `spawn_blocking`, off the hook server's workers. A completion that waits out the hook's timeout goes through unchecked, which the contract already says (the runtime ignores `onFailure` here); the audit row records Tervin's decision, as the arbiter's `decided` rows do.
- P3 wording: fixed (no result / did not pass when Tervin last ran it / could not verify).
- P3 stale scenario and `gate_events` doc: fixed.

## Verdict as given

## Review of `5c68739d`

**Five P2 findings and two P3 findings. No P1 findings.**

The reply rendering and dependency injection look sound. The main correctness problems are in establishing whether a passing result belongs to the current work and how the agent can satisfy the gate.

## Findings

### P2 — A stale passing run can authorize changed work

[**gates.rs:229–243**](crates/tervin-app/src/gates.rs#L229)

`unpassed` matches results by position, name and command. None identifies the worktree contents that passed.

**Concrete input:** Run the configured `sh two.sh` check successfully, change `two.sh` to `exit 3`, then send `TaskCompleted` without another Board check run.

**Wrong outcome:** Exit 0. The stored result still says `Pass`.

There is a practical route to this through the Board's **Run checks** action while an agent is working. The agent can continue editing after the check passes. A handoff to an existing Thread also sends a prompt without calling `thread_sent` ([commands.rs:8278](crates/tervin-app/src/commands.rs#L8278)).

The existing invalidation machinery helps, but it does not establish freshness. Bind results to a worktree snapshot or equivalent reliable change indicator. Spec 001 FR-006 originally anticipated a diff hash.

### P2 — Following the refusal instructions cannot satisfy the gate

[**gates.rs:244–247**](crates/tervin-app/src/gates.rs#L244)

The refusal tells the agent to run the command and fix what it finds. Only Tervin's check runner writes `task_gates`.

**Concrete input:** A fresh Board Task has one check, `npm test`. Claude attempts completion, receives the refusal, runs `npm test` successfully through Bash and retries completion.

**Wrong outcome:** Exit 2 again, with the same claim that the check has not run. Repeating the instructions cannot change the answer.

Automatic checks start on `ThreadState::Completed` ([commands.rs:7136](crates/tervin-app/src/commands.rs#L7136)). A subsequent ordinary prompt clears their results again ([commands.rs:7720](crates/tervin-app/src/commands.rs#L7720)).

This creates a genuine retry loop for an agent trying to complete a task within its turn. Give it a way to request a Tervin-managed check run, or explicitly direct it to wait for a Board check and provide a continuation path that preserves valid results.

### P2 — Separate SQLite reads can combine incompatible snapshots

[**gates.rs:230–238**](crates/tervin-app/src/gates.rs#L230)

The three Board queries acquire and release the connection lock independently.

**Concrete input:**

1. Project checks are `A` and `B`. `A` passed and `B` failed.
2. `unpassed` reads those results.
3. Someone removes `B` in Settings. `save_project_gates` atomically clears the old results.
4. `unpassed` reads the new project list containing only `A`.

**Wrong outcome:** Exit 0 using the old pass for `A`, although the Board now has no results. Neither consistent snapshot permits completion.

Read the task association, configured checks and results in one Board read transaction. The invalidation transaction already exists in [store.rs:2466–2506](crates/tervin-work/src/store.rs#L2466).

### P2 — A claimed Board Task can temporarily look like an off-board Thread

[**gates.rs:230–232**](crates/tervin-app/src/gates.rs#L230)

`task_on_thread` only returns unarchived tasks in `in_progress` or `in_review`.

During launch, the Board records the Thread ID before starting Claude. Claude receives its prompt before `finish_task_launch` advances the card to `in_progress`.

**Concrete input:** Launch a `ready_for_agent` card with an outstanding check. Delay the launch Ledger write while Claude sends `TaskCompleted`.

**Wrong outcome:** Exit 0 because the lookup returns `None`, despite the Thread belonging to the claimed Task.

See [work.rs:6131–6150](crates/tervin-app/src/work.rs#L6131) and [store.rs:2510–2522](crates/tervin-work/src/store.rs#L2510). A completion-specific lookup should account for the launch claim, which already exists before the agent starts.

### P2 — Board contention can stall the hook and lose the refusal

[**gates.rs:207**](crates/tervin-app/src/gates.rs#L207)

The synchronous read is normally cheap. The practical problem is the shared connection mutex.

`Store::settle` holds it across the external verdict operation ([store.rs:3296](crates/tervin-work/src/store.rs#L3296), [store.rs:3424](crates/tervin-work/src/store.rs#L3424)). That operation can perform a Git squash and commit, including repository hooks and signing.

**Concrete input:** Approve Task A while its commit hook takes 70 seconds. During that operation, Task B with failed checks sends `TaskCompleted`.

**Wrong outcome:** The hook can exceed its 60-second timeout. Claude proceeds unchecked, and Tervin may subsequently record a refusal that never reached Claude.

Move the read off the Tokio worker with `spawn_blocking` and give the lookup a bounded deadline. Ideally, use a separate read connection so an unrelated verdict cannot monopolize it. `spawn_blocking` alone addresses worker starvation but leaves the timeout problem.

### P3 — The refusal wording overstates the evidence

[**gates.rs:239–247**](crates/tervin-app/src/gates.rs#L239)

- A missing result establishes that Tervin has no recorded run. The agent may already have run the command.
- `Unverified` can mean a command was refused before execution. Calling that its “last run” is misleading.
- Automatic checks depend on successful Thread completion. “When this turn ends” is stronger than the implementation guarantees.

Prefer wording such as “Tervin has no passing result recorded for this check.” Include the recorded observation separately.

### P3 — The acceptance scenario and comments are stale

[**spec.md:73**](specs/029-host-hooks/spec.md#L73) still requires observed `test.completed` evidence since the last prompt and specifies a different refusal sentence. The updated tasks document explains the design change, but the acceptance scenario still describes the earlier behaviour.

The `gate_events` documentation also says every refusal produces two rows, while completion deliberately produces one.

## Answers to the remaining questions

| Area | Assessment |
|---|---|
| Reply rendering | **Correct.** Exit 2 is restricted to `PreToolUse` and an explicit `TaskCompleted` denial. |
| Stdout | **Correct.** No reply path writes to stdout. |
| Board read errors | **Correct.** `protocol_error`, stderr and exit 1 for `TaskCompleted`. |
| Never-run, failed, unverified, partial runs | **Correct** for a consistent Board snapshot. Only `Pass` satisfies a configured check. |
| Changed check definitions | **Correct** under normal sequential operation. Position, name and command must match. |
| Changed worktree contents | **Incorrect.** Covered by the first finding. |
| No Board Task or no checks | **Correct** for genuinely unrelated Threads and empty configurations. |
| Timeline and audit | **Correctly scoped.** One Tervin denial, no fabricated permission request, and a `decided`/`denied` audit row. No claim of confirmed enforcement or additional Ledger run. |
| `RuntimeRegistry::new` | **Compatible.** Existing callers retain their previous behaviour. |
| Older hook clients | **Compatible with the socket contract.** A completion denial carries legacy `exit_code: 1` and `decision: null`. Older clients therefore cannot enforce this new refusal. |
| Public Rust API | Adding `task_subject` breaks external exhaustive `HookRequest` struct literals. Existing repository callers are covered. |

The separation between `HostHooks` and `PermissionArbiter` is a good design choice. It keeps Board dependencies out of `agent-runtime` and avoids changing permission arbitration.

I ran `git show HEAD` and reviewed the surrounding implementation, contracts and tests. This was a read-only review. I did not run the test suite or modify files.

**NO-GO**