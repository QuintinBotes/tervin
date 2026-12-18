# Review of `2b9776a0`

I found **three P1 defects** and several correctness issues in the refusal and backup paths. The migration transaction itself is sound. The surrounding file handling needs changes before this ships.

## P1 — Data loss or corruption

**1. Backup cleanup deletes unrelated files.**

`crates/tervin-core/src/schema_stamp.rs:105–108`

Cleanup removes every directory entry whose name begins with `<file>.before-v`, except the new copy.

**Concrete input:** A v3 workspace beside `workspace.sqlite3.before-v3.saved` and `workspace.sqlite3.before-v3.notes`. Opening it with this build deletes both files.

Restrict cleanup to exact backup filenames with a numeric version suffix. Preserve unrelated files and avoid lossy filename conversion.

**2. A relative database path causes cleanup to delete the new backup itself.**

`crates/tervin-core/src/schema_stamp.rs:103–107`

**Concrete input:** Place the v3 fixture in the current directory and call `Store::open(Path::new("workspace.sqlite3"))`.

The destination is `workspace.sqlite3.before-v4`, while `read_dir(".")` returns `./workspace.sqlite3.before-v4`. Rust preserves the leading `.` in path comparisons, so the exclusion fails. Migration proceeds without its recovery copy. [Rust path comparison](https://doc.rust-lang.org/std/path/struct.Path.html#method.components) and [directory entry documentation](https://doc.rust-lang.org/std/fs/struct.DirEntry.html#method.path).

Compare the filenames directly.

**3. The raw header read can release another SQLite connection’s locks.**

`crates/tervin-core/src/schema_stamp.rs:22–26`

**Concrete input:** On Unix, hold an immediate transaction on a rollback-journal database through one connection. In the same process, call `stamped_version` on that database. A second process can subsequently acquire a write lock that the first connection believes it still holds.

Closing the independently opened `File` releases process-owned POSIX advisory locks on that inode. SQLite normally prevents this through its own descriptor management. The raw read bypasses that protection. The bundled SQLite has additional WAL defenses, but the rollback-journal case remains. [SQLite’s explicit warning about this exact pattern](https://www.sqlite.org/howtocorrupt.html#posix_advisory_locks_canceled_by_a_separate_thread_doing_close_).

The preflight needs to preserve existing in-process SQLite locks, including during concurrent opens.

## P2 — User-visible incorrect behaviour

**4. The WAL reader can refuse a database whose committed version is current.**

`crates/tervin-core/src/schema_stamp.rs:44–55`

**Concrete input:** Start with a checkpointed v4 workspace. Keep a WAL connection open and execute:

```sql
PRAGMA user_version = 99;
PRAGMA user_version = 4;
```

SQLite reads version 4. `stamped_version` returns 99 because it takes the maximum of every page-1 version.

A crash after spilling an uncommitted page-1 frame containing version 99 produces another false refusal. The conservative choice is documented in the implementation, but it can permanently prevent the application from opening a usable database.

Track the latest valid, committed page-1 image instead.

**5. Matching salts do not establish WAL frame validity.**

`crates/tervin-core/src/schema_stamp.rs:41–55`

**Concrete input:** Take a valid v4 WAL containing a page-1 frame and change its `user_version` bytes to 99 without updating its checksum. Leave the WAL for SQLite recovery.

SQLite discards the invalid frame. Tervin reports a future schema. The reader also accepts impossible page sizes such as 100 or 513 and ignores the WAL format version, header checksum and frame checksums.

SQLite requires valid cumulative checksums and commit boundaries. [SQLite WAL format](https://www.sqlite.org/fileformat2.html#walformat).

**6. A symlink can hide the newer WAL from preflight.**

`crates/tervin-core/src/schema_stamp.rs:31–35`

**Concrete input:** `board.sqlite3` is a symlink to `/data/actual.sqlite3`. The target header contains version 14, while `/data/actual.sqlite3-wal` contains committed version 99.

Preflight looks for `board.sqlite3-wal`. SQLite resolves the database symlink and finds the target’s WAL. The later SQLite refusal still prevents migration, but SQLite can change the sidecars, and startup may already have created or migrated the workspace.

Resolve the database path consistently with SQLite before deriving the WAL name.

**7. The header and WAL can represent different checkpoint generations.**

`crates/tervin-core/src/schema_stamp.rs:22–36`

**Concrete input:** A newer writer has committed version 99 in the WAL over a version-14 board header. Between Tervin reading the header and reading the WAL, the writer completes a truncating checkpoint.

Tervin observes the old header and an empty WAL, missing a version that was committed throughout the operation. The SQLite fallback remains effective against migration, but the byte-identical startup guarantee is lost.

Detect changing snapshots and retry or refuse conservatively.

**8. The recovery instruction can cause loss of committed WAL contents.**

`crates/tervin-app/src/lib.rs:1053–1054`  
`crates/block-engine/src/store.rs:241–243`  
`crates/tervin-work/src/store.rs:911–913`

**Concrete input:** A newer build crashes with newly filed Tasks committed only in `board.sqlite3-wal`. The person follows the new alert and moves `board.sqlite3` aside, then relaunches.

The moved database lacks those Tasks. SQLite can delete the orphaned WAL when opening the newly created empty database at the original path.

The wording predates this commit, but this change presents it as actionable recovery guidance. Tell the person to close all Tervin processes and preserve the database together with its sidecars. SQLite expressly warns against separating them. [SQLite WAL persistence](https://www.sqlite.org/wal.html#the_wal_file).

**9. An unknown enum in a Task’s gate can still take down the board.**

`crates/tervin-app/src/work.rs:4862–4863, 4638–4640`  
`crates/tervin-work/src/store.rs:2901–2906`

**Concrete input:** Two readable Tasks, with one existing gate changed to:

```sql
UPDATE task_gates SET result = 'skipped'
WHERE task_id = 'T-2';
```

The Task query succeeds. Building T-2’s card encounters `WorkError::Unreadable`, and `card(board, task)?` aborts the entire list, including T-1.

Extend the row-level refusal to card assembly while continuing to propagate genuine database failures.

**10. Startup consumes an unread crash notice before refusing the database.**

`crates/tervin-app/src/lib.rs:1071–1073, 1088–1095`  
`crates/tervin-app/src/crash.rs:91–96`

**Concrete input:** A readable `crashes/unread` marker and a board stamped 99.

`run` deletes the marker before preflight. It subsequently quits without delivering the crash notice. The next successful launch cannot deliver it either.

The new startup test calls `AppState::new()`, which bypasses this part of `run`. Defer consuming the notice until startup succeeds.

## P3 — Robustness and retention

**11. The WAL is loaded into memory in its entirety.**

`crates/tervin-core/src/schema_stamp.rs:33`

**Concrete input:** A long-lived reader prevents checkpoint completion while another process grows the WAL to several gigabytes.

Startup allocates memory proportional to the entire WAL, and a successful startup repeats the scan in `Store::open`. This can exhaust memory. Read and validate frames incrementally with bounded storage.

**12. The recovery copy extends the lifetime of deliberately deleted data.**

`crates/block-engine/src/store.rs:359–369`  
`crates/tervin-app/src/state.rs:1405–1419`  
`SECURITY.md:215–221`

**Concrete input:** A v3 workspace contains expired agent transcripts and saved scrollback. Migration creates `.before-v4`, then startup prunes the live database. The expired rows remain directly queryable in the recovery copy until another migration replaces it.

This also applies to rows intentionally removed by a later migration. The same owner, directory and `0600` permissions limit exposure. There is still a privacy and retention consequence, particularly for terminal output containing secrets. Document that consequence alongside the existing deletion guarantees.

## Answers to the review questions

| Question | Assessment |
|---|---|
| **(a) Copy consistency** | The immediate transaction excludes competing SQLite writers. The read-only second connection’s [backup](https://www.sqlite.org/backup.html) includes committed WAL contents and sees the same pre-step state, assuming normal locking. No explicit checkpoint is performed. |
| **(a) Failure and permissions** | An ordinary backup or rename failure propagates before steps or stamping. The transaction rolls back. The `.partial` is removed on the normal error path, and no separate application lock file is created. Cleanup errors are ignored, so removal is best effort. Unix creation with `0600` followed by rename preserves owner-only permissions. Previous-copy cleanup runs after successful rename, subject to findings 1 and 2. |
| **(b) Deleted rows** | Yes. A recovery copy can retain deliberately deleted rows. See finding 12. |
| **(c) Ledger** | All **15 seals across v0–v4** matched the current canonical encoding and hash chain. All five Ledger heads matched after replaying the migration SQL in memory. The commit does not change the seal implementation. |
| **(d) Startup** | Both store error types reach the macOS alert on the main thread. The WAL header size, frame offsets, salt comparison, signed version decoding and handling of incomplete trailing frames are correct. A missing file returns `None`, and ordinary non-SQLite content returns zero. Findings 3–8 and 10 prevent an unconditional no-write guarantee. |
| **(e) Unknown Tasks** | An unknown `tasks.isolation`, `execution_mode` or `status` is named and skipped without rewriting it. Strict `tasks()` still fails. Worktree retirement at `crates/tervin-app/src/work.rs:3330` still uses the strict path, so it cannot silently discard an unreadable owner. Finding 9 limits the broader board guarantee. |

**Verification limitation:** I reviewed the commit and surrounding code, inspected the bundled SQLite implementation, and independently checked the fixtures using read-only inputs and in-memory migrations. Execution approval failed for both Cargo and the prebuilt Rust fixture tests, so I could not run those tests or exercise the native alert. No repository files were changed.

**NO-GO**