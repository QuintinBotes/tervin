Reviewed all three commits on `fix-acp-3` against `origin/v3-p4-models`. Both the unstaged and staged diffs are empty. The review was read-only. I inspected the implementation, tests, and relevant callers without running the test suite.

**I found 12 issues, including five P1s.** The most serious are potential data loss during spill cleanup, signaling unrelated processes, and an ACP deadlock.

## P1 — Merge blockers

### 1. Spill sweep can delete a completed command's output

**Introduced by #312.**

`crates/block-engine/src/builder.rs:1098,1198–1231`  
`crates/tervin-app/src/state.rs:1344–1346`  
`crates/tervin-app/src/commands.rs:1337–1338`

- **Trigger:** Process A runs a command producing 1 MiB of output, then remaining silent for 15 minutes. Process B starts and snapshots `spill_paths()`. The command finishes, dropping its file lock. A persists the Block. B subsequently reaches that file during its background sweep.
- **Expected:** The completed Block retains its full output.
- **Actual:** The snapshot excludes the file, its modification time exceeds the age threshold, and the lock is available. B deletes a file that a committed Block now references.

The age measures time since **last output**, which can precede command completion by hours. Hold the lock through persistence and revalidate database ownership after acquiring the sweep lock.

### 2. A stale process-group ID can kill unrelated processes

**Introduced by #516.**

`crates/agent-runtime/src/acp/mod.rs:1044–1045,3188–3192,3230–3240`

- **Trigger:** A command exits with no surviving descendants. Its terminal handle remains registered over a long session. The OS subsequently reuses its PID for an unrelated process-group leader. The session stops.
- **Expected:** Only processes belonging to the original command receive SIGKILL.
- **Actual:** `killpg` signals the unrelated group, potentially terminating other user applications and losing unsaved work.

The comment acknowledges this possibility. The repository already addresses this lifetime problem in `proofmesh_watch.rs:457–477` using `waitid` with `WNOWAIT`. The ACP implementation needs an equally reliable ownership mechanism.

### 3. The semaphore can deadlock the protocol reader

**Introduced by #516.**

`crates/agent-runtime/src/acp/mod.rs:1804–1806,1867–1869,1943–1955,3296–3315`

- **Trigger:** Start a terminal that runs indefinitely. Send two `terminal/wait_for_exit` requests with approximately 31 MiB of additional parameters each, followed by an `fs/read_text_file` request and then `terminal/kill`. Continue reading replies normally.
- **Expected:** The kill reaches the handler, allowing both waits to complete.
- **Actual:** The waits hold approximately 62 MiB of permits. The file request requires another 4 MiB plus overhead. The sole reader waits for permits and never reaches the kill that would free them.

This is a circular dependency even with a fully responsive agent. A bounded overload refusal or separately reserved capacity for control operations is needed.

### 4. Proofmesh trust checks fail open when the two listings disagree

**Introduced by #636.**

`crates/tervin-app/src/proofmesh.rs:727–742`  
`crates/tervin-app/src/proofmesh_watch.rs:351–360,490`

- **Trigger:** During the final watch check, the MCP catalog returns repository A at `/project`. Before `repo list` runs, its registration moves to `/other` with build trust enabled. The CLI reports A at `/other`.
- **Expected:** Refuse the watch because the registration changed or its trust cannot be established.
- **Actual:** The trusted line containing `/project` is absent, so `registration()` returns `(A, false)`. The watch starts by ID, potentially indexing the moved, trusted repository.

The previous implementation refused a missing root match. Require positive confirmation of the exact **untrusted** registration as well, and reject inconsistencies.

### 5. The sweep can delete unrelated `.raw` files through a directory symlink

**Introduced by #312.**

`crates/tervin-app/src/state.rs:1340–1346`  
`crates/block-engine/src/builder.rs:1204–1231`

- **Trigger:** The database's spill directory is replaced by a symlink to another directory containing old, unlocked `.raw` files. Restart Tervin.
- **Expected:** Cleanup refuses a directory whose ownership cannot be established.
- **Actual:** `create_dir_all` accepts the existing directory symlink, `read_dir` follows it, and `symlink_metadata` checks only individual entries. Unrelated regular files become eligible for deletion.

The sweep also accepts any `.raw` filename, including names Tervin never generates. Validate the directory itself, restrict filenames to the generated Block ID format, and perform deletion relative to a verified directory handle.

## P2 — Correctness and reliability

### 6. An unsolicited response can publish the wrong session ID

**Introduced by #516.**

`crates/agent-runtime/src/acp/mod.rs:1768–1779`

- **Trigger:** While `session/new` is pending, receive an unsolicited response with ID `9999` and `result.sessionId = "foreign"`, followed by the legitimate response naming `"real"` and an immediate file request naming `"foreign"`.
- **Expected:** Only the correlated `session/new` response establishes the session identity.
- **Actual:** The unsolicited response populates `session_id` before pending-request correlation. The legitimate response cannot replace it in the reader, and the foreign request can pass validation before the startup task corrects it.

Correlate the response ID and pending method before publishing the identity.

### 7. The 64 MiB budget substantially undercounts retained replies

**Pre-existing memory problem, incompletely fixed by #516.**

`crates/agent-runtime/src/acp/mod.rs:1175–1179,1324–1326,1948–1955,2768`

- **Trigger:** Request fifteen reads of a 4 MiB UTF-8 file containing NUL characters while withholding reads from the agent's stdin.
- **Expected:** Outstanding reply memory stays near the advertised 64 MiB budget.
- **Actual:** Each read reserves approximately 4 MiB, but JSON serialization expands each NUL into six bytes. The serialized replies alone can occupy approximately **360 MiB**, plus their retained `Value` and content allocations.

Serialization also happens before acquiring the stdin mutex. Account for encoded size and retained copies, or defer serialization until the writer owns the pipe.

### 8. Terminal release can still leave descendants running after shutdown completes

**Pre-existing orphan problem, incompletely fixed by #516.**

`crates/agent-runtime/src/acp/mod.rs:3159–3192,3336–3342,1704–1710`

- **Trigger:** A shell starts a background child inheriting stdout and exits. The agent observes the exit, releases the terminal, then immediately shuts down.
- **Expected:** `shutdown_and_wait()` guarantees that command cleanup has completed.
- **Actual:** Release removes the terminal from the map. The reaped signal has already been published, but the waiter can spend another two seconds draining inherited pipes before processing `kill_rx`. Shutdown can return during that interval. Runtime teardown can prevent the deferred group kill altogether.

Track group cleanup independently from the leader's exit status and include it in the shutdown barrier.

### 9. `CutScan` regresses valid JSON with escaped envelope keys

**Introduced by #516.**

`crates/agent-runtime/src/acp/protocol.rs:258–273,305–329`

- **Trigger:** An oversized response begins `{"\u0069d":7,"result":{"text":"...` with more than 32 MiB of content.
- **Expected:** The escaped key decodes to `id`, and pending request 7 fails immediately.
- **Actual:** The scanner compares raw key bytes against `b"id"`, returns `Cut::Other`, and leaves the turn waiting indefinitely.

The previous Serde visitor decoded escaped keys. The streaming implementation needs bounded JSON key decoding.

### 10. Unexpected MCP response shapes can abort Tervin

**Introduced by #636.**

`crates/tervin-app/src/proofmesh.rs:711–716`  
`Cargo.toml:62–65`

- **Trigger:** Proofmesh returns `{"jsonrpc":"2.0","id":2,"result":{"structuredContent":{"data":[]}}}`.
- **Expected:** Repository resolution returns `Unanswered::Failed`.
- **Actual:** Calling `as_array_mut()` makes the chained indexing use Serde's mutable indexing implementation. Indexing the array `data` with `"repositories"` panics. The release profile uses `panic = "abort"`, so the entire application exits.

Use fallible `get_mut` traversal or `pointer_mut`, and validate the response envelope before extracting repositories.

### 11. Database copies share destructive spill ownership

**Introduced by #312.**

`crates/block-engine/src/store.rs:945–960`  
`crates/tervin-app/src/state.rs:1340–1346`

- **Trigger:** Back up a database after its owner ID is established. Create additional completed commands with spill files. Move the newer database aside and restore the older backup. Start Tervin after ten minutes.
- **Expected:** The newer database's referenced files survive.
- **Actual:** Both databases contain the same owner ID. The restored database sweeps the newer database's spill files because its older snapshot contains no corresponding rows.

The ownership guarantee holds for independently initialized databases and renames. It breaks for copies and restores.

### 12. Foreign-session terminal requests remain accepted

**Pre-existing, still present after #516.**

`crates/agent-runtime/src/acp/mod.rs:1866–1869,2007–2029,3253–3259`

- **Trigger:** Establish session A and create a terminal. Send `terminal/output` or `terminal/kill` containing session B's ID and A's terminal ID.
- **Expected:** Refuse the request as belonging to another session.
- **Actual:** `elsewhere` is computed but enforced only for filesystem requests in `handle_request`. Terminal handlers use the terminal ID alone. The foreign request can retrieve output or terminate the command.

Apply the session check consistently before dispatching session-scoped operations.

## Verdict

The new tests cover several important successful recovery paths. They miss the ownership transitions and circular waits that create the highest-risk failures.

I would block merging on findings **1–5**, particularly the irreversible deletion and process-group lifetime issues.

**NO-GO**