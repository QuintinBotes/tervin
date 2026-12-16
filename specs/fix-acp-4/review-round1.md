# Review — fix-acp-4

**NO-GO.** I found two introduced correctness regressions, a pre-existing deadlock in a changed function, and incomplete fixes for #133 and #130.

I reviewed all five commits, the surrounding code, and the bodies and comments of [#664](https://github.com/QuintinBotes/tervin/issues/664), [#515](https://github.com/QuintinBotes/tervin/issues/515), [#133](https://github.com/QuintinBotes/tervin/issues/133) and [#130](https://github.com/QuintinBotes/tervin/issues/130). A sixth commit, `a2c28f51`, arrived during the review. I checked it too. It only introduces a test type alias.

## Correctness findings

### 1. P2 — Clear history can fail under concurrent database activity

**Introduced by #130.** [store.rs:2158–2174](crates/block-engine/src/store.rs#L2158)

- **Input:** Clear history while another Tervin process writes to the same workspace database. The other process commits after the new `SELECT ... UNION ...` begins and before the first deletion.
- **Expected:** Clear history completes, serialised against the other writer.
- **Actual:** `conn.transaction()` starts a deferred transaction. The new query establishes a read snapshot before the transaction acquires its write lock. In WAL mode, upgrading that stale snapshot fails with `SQLITE_BUSY_SNAPSHOT`. The deletion rolls back.

Previously the first statement was a `DELETE`, so it acquired write access immediately. The five-second busy timeout does not repair a stale snapshot.

Use `transaction_with_behavior(TransactionBehavior::Immediate)`, as this Store already does elsewhere. [SQLite documents this exact failure and remedy](https://sqlite.org/isolation.html).

### 2. P2 — Review can deadlock against Thread registration or removal

**Pre-existing, retained by #133.** [review_git.rs:36–53](crates/tervin-app/src/review_git.rs#L36), [work.rs:1801–1809](crates/tervin-app/src/work.rs#L1801)

- **Input:** Review calls `Seen::of` while another task registers or removes a Thread.
- **Expected:** Review obtains a snapshot and both operations finish.
- **Actual:** The temporary read guard used to collect `busy` survives through construction of the `Self` expression. If a writer queues behind that guard, `running_names` attempts another read of the same lock. That read can wait behind the writer, which is waiting for the first read to finish.

This is precisely the recursive-read deadlock described by [parking_lot](https://docs.rs/parking_lot/latest/parking_lot/type.RwLock.html). The relevant temporary lifetime follows [Rust's temporary scope rules](https://doc.rust-lang.org/reference/destructors.html#temporary-scopes).

The previous inline runtime-name collection had the same problem. Collect the Thread-derived fields under one explicitly scoped read guard.

### 3. P2 — Review still attributes a running Thread's edits to the replacement agent

**Pre-existing, missed by #133.** [commands.rs:2539–2550](crates/tervin-app/src/commands.rs#L2539), [commands.rs:3036–3042](crates/tervin-app/src/commands.rs#L3036)

- **Input:** Start `Helper`, let it write `src/main.rs` through ACP, add `HELPER` under the same runtime id, then open Review.
- **Expected:** The file's author remains `Helper`.
- **Actual:** `review_attribution` builds its name map from the current registry. `attribute_paths` looks up the recorded runtime id and returns `HELPER`, despite having the original Thread id available.

This reaches the actual [Review author label](ui/src/surfaces/review/useChanges.ts#L63). The checkout and file attribution can now disagree about the same running Thread.

### 4. P2 — A handoff can name the wrong originating agent

**Pre-existing, missed by #133.** [commands.rs:7594–7601](crates/tervin-app/src/commands.rs#L7594), [commands.rs:7644–7649](crates/tervin-app/src/commands.rs#L7644)

- **Input:** Start `Helper`, add `HELPER`, then prepare a handoff from the original running Thread.
- **Expected:** The packet identifies `Helper` as its origin.
- **Actual:** `prepare_handoff` replaces the display names on the recorded events using the current registry. `ContextBundle::from_events` takes its origin from that rewritten `ThreadStarted` event.

The receiving Thread's receipt already uses its launch identity. The originating packet still has the original problem.

The Agents surface also resolves the displayed profile name from the current configuration at [useAgents.ts:544–615](ui/src/surfaces/agents/useAgents.ts#L544), so the replacement can visibly rename the running row there too.

### 5. P2 — A forgotten pane Thread can reappear in the window

**Pre-existing, incompletely addressed by #130.** [pane_agents.rs:199–219](crates/tervin-app/src/pane_agents.rs#L199), [commands.rs:1417–1429](crates/tervin-app/src/commands.rs#L1417), [store.ts:8557](ui/src/lib/store.ts#L8557)

- **Input:** Start Claude Code in a pane. After its session-start notification but before its first prompt, use Clear history. Then submit the first prompt.
- **Expected:** The forgotten Thread remains absent while its agent continues running.
- **Actual:** The first prompt generates an updated Thread with its title. The new Store guard discards the upsert, but the caller still emits `thread://observed`. The UI's `observeThread` recreates the row.

The database stays clear. The person nevertheless sees the forgotten Thread return, and its displayed conversation has no corresponding persisted history.

### 6. P2 — A discarded handoff receipt is reported as successfully saved

**Introduced by #130.** [store.rs:1485–1488](crates/block-engine/src/store.rs#L1485), [commands.rs:7995–8030](crates/tervin-app/src/commands.rs#L7995)

- **Input:** Send a handoff to a running target. Clear history after delivery begins and before the receiving Thread's receipt is appended.
- **Expected:** Delivery succeeds, but the response accurately reports that the receipt was not saved.
- **Actual:** The Store discards the event and returns `Ok(())`. `deliver_handoff` interprets that as successful persistence, returns a receipt, emits it to the UI and leaves `receipt_problem` empty.

The Store needs a way to distinguish a deliberately discarded write from a persisted one. That distinction would also help finding 5.

### 7. P2 — Terminal creation now requires directory read permission

**Introduced by #515.4.** [acp/mod.rs:3355–3358](crates/agent-runtime/src/acp/mod.rs#L3355)

- **Input:** An otherwise permitted `/bin/pwd` request in a project subdirectory owned by the user with mode `0111`.
- **Expected:** The command starts. The user has permission to enter the directory.
- **Actual:** Opening the directory with `.read(true)` requires read permission and can return `EACCES` before the child starts.

The old `current_dir` implementation only needed search permission. Apple's [chdir](https://developer.apple.com/library/archive/documentation/System/Conceptual/ManPages_iPhoneOS/man2/chdir.2.html) and [open](https://developer.apple.com/library/archive/documentation/System/Conceptual/ManPages_iPhoneOS/man2/open.2.html) documentation distinguish these requirements.

### 8. P3 — An executable error can be reported as a replaced working directory

**Introduced by #515.4.** [acp/mod.rs:3095–3103](crates/agent-runtime/src/acp/mod.rs#L3095)

- **Input:** Run an executable whose installation contains a circular symbolic link, in an unchanged project directory.
- **Expected:** A launch failure identifying the executable problem.
- **Actual:** The `ELOOP` match covers the entire `spawn_in` result, including `command.spawn()`. It reports that the working directory was replaced.

Distinguish directory-open errors from child-launch errors.

## Tests that give insufficient evidence

| Severity | Origin | Test and concrete gap |
|---|---|---|
| P3 | Introduced by #664 | [acp_session.rs:1749–1758](crates/agent-runtime/tests/acp_session.rs#L1749) expects the owner's output request to succeed. An error reply with no `result` also yields `Value::Null` through JSON indexing, satisfying the assertion. Assert a successful result containing `exitStatus`. |
| P3 | Introduced by #515.5 | [acp/mod.rs:3545–3559](crates/agent-runtime/src/acp/mod.rs#L3545) creates the competing file immediately after the initial look. Moving resolution back before that look, while retaining the hook after it, would still pass this test. It proves refusal after observation, without proving the required ordering of observation and resolution. |
| P3 | Introduced by #133 | [task_verdict.rs:1642](crates/tervin-app/tests/task_verdict.rs#L1642) supplies `"Claude Code"` directly, with no matching entry in `names`. The previous implementation's fallback would return the same string. A conflicting registry mapping is needed to distinguish the implementations. |
| P3 | Coverage weakened by #130 | [handoff_snapshots.rs:142–160](crates/tervin-app/tests/handoff_snapshots.rs#L142) appends through the same Store that forgot the Thread. That append is now discarded. The test no longer establishes its stated condition of events existing without a Thread row. Use a second Store connection and assert that the late event exists before preparing the packet. |

## Other conclusions

- **#130 locking:** The new Store paths consistently acquire `conn` before `forgotten`. I found no reverse acquisition. The deletion and in-memory update are correctly ordered for callers sharing that Store.
- **New and resumed Threads:** I found no ordinary fresh Thread-id collision. Composer and Task launches allocate fresh ids. Explicit resume requires an existing stored Thread and is serialised against Forget by `verdicts`. A second Store or process remains outside the in-memory suppression mechanism, as the commit acknowledges.
- **`pre_exec`:** The directory descriptor remains owned through the synchronous spawn call. The closure performs `fchdir` and captures the OS error on failure. I found no descriptor lifetime defect in the current single-use caller.
- **Non-macOS:** The implementation explicitly leaves the current-path portion of `still_inside` macOS-only. The corresponding move test is also macOS-only. Additionally, `root` becomes unused on other Unix targets, producing a warning under strict linting.
- **Scope:** This was a static correctness review. I did not perform adversarial security-bypass analysis or execute the test suite. `git diff --check` passed. No files were edited.

The Store suppression design is reasonable for its stated single-Store scope. The concurrent deletion failure, misleading persistence result, remaining identity readers and Review deadlock warrant another revision before merging.

**NO-GO**
---

## What was done with each finding (builder, after the review)

1. P2 Clear history and a stale snapshot (introduced, #130): **fixed** in 1d783ca7. `forget_all_threads` opens an immediate transaction. No test: the schedule needs a second process committing between two statements.
2. P2 `Seen::of` holding one read of `threads` while taking another (pre-existing): **fixed** in a5d72cc3. Each read is its own statement. No test: the deadlock needs a writer queued between two reads.
3. P2 Review attribution naming a running Thread by the registry (pre-existing, in #133's scope): **fixed** in a5d72cc3. `attribute_paths` takes the running Threads' names first. Test: `a_running_threads_edit_is_named_as_the_agent_it_started_as`.
4. P2 a handoff naming its origin by the registry (pre-existing, in #133's scope): **fixed** in a5d72cc3. `thread_handoff` names a running Thread's runtime id as it started. No test of its own: the command needs a window; the swap is one insert into the map `prepare_handoff` is already tested with. The Agents surface's profile name (UI) is **not fixed**: it reads the current profiles file.
5. P2 a forgotten pane Thread drawn back (pre-existing): **fixed** in 1d783ca7. A write for a forgotten Thread is now `StoreError::Forgotten`, and the pane observer draws nothing for it. Blocks are still bridged, as Forget keeps them.
6. P2 a discarded handoff receipt reported as saved (introduced, #130): **fixed** in 1d783ca7 by the same error; `deliver_handoff` already reports an `Err` as `receipt_problem`. Test: the store test asserts the refusal.
7. P2 terminal creation needing read permission (introduced, #515.4): **fixed** in 9c1d7a6b. Opened with `O_SEARCH` (macOS) / `O_PATH` (Linux). Test: `a_command_starts_where_it_may_enter_and_its_own_link_loop_is_not_the_directorys`.
8. P3 a program's link loop reported as the directory replaced (introduced): **fixed** in 9c1d7a6b, same test.
Tests: #664's answer is asserted to be a result (2a635843); #515.5's test now shows the path is resolved after the look (9c1d7a6b); task_verdict's live-name case has a conflicting registry entry (a5d72cc3); handoff_snapshots appends through a second Store, the case it names (1d783ca7). Non-macOS unused `root`: fixed.
