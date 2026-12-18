# Review gate: spec 046's data-format tasks (T002)

One independent, read-only Codex review of the built diff (owner's rule of 2026-12-10:
one review, of the built diff). The brief is below; the verdict and what was done with
each finding follow it.

## Brief

You are reviewing a built change in the Tervin repository for design and correctness.
Read the diff of commit `2b9776a0` against its parent (`git show 2b9776a0`), and the code
around it. Report each real defect as P1 (loses or corrupts data, weakens security), P2
(wrong behaviour a person meets) or P3, each with a concrete input that shows it and the
file and line. Say "GO" or "NO-GO" at the end.

What the change does (spec `specs/046-distribution/`, tasks T010 to T016):

1. A database written by a newer Tervin is refused before SQLite opens it, by reading
   `user_version` from the file's header and from page-1 frames in its `-wal`
   (`crates/tervin-core/src/schema_stamp.rs::stamped_version`), so the refusal leaves the
   file, the `-wal` and the `-shm` byte-identical and creates nothing beside them. Both
   `Store::open`s (`crates/block-engine/src/store.rs`, `crates/tervin-work/src/store.rs`)
   call it first; the SQLite-based refusals remain behind it.
2. At launch, `AppState::with_terminals` (`crates/tervin-app/src/state.rs`) asks both files
   before opening either or making any directory; `run` (`crates/tervin-app/src/lib.rs`)
   shows the store's sentence in an `NSAlert` and returns the error.
3. `tervin_work::Store::tasks_naming_unreadable` returns a board's readable Tasks and names
   each row a newer build wrote (an unknown `isolation`, say), leaving it as stored;
   `work::list_tasks` uses it. `tasks()` still fails whole.
4. Before a step brings an existing file to the current version, inside the migration's
   immediate transaction, one copy is written beside it as `<file>.before-v<N>` with mode
   0600, through a read-only second connection's SQLite backup
   (`schema_stamp::keep_one_copy`); earlier copies are removed after; a copy that cannot be
   written fails the open before any step runs.

Questions to answer:

- (a) The copy: is it consistent with the file the steps run on (WAL content included),
  given the immediate transaction this connection holds? What happens when it cannot be
  written: does any step or stamp run, is a `.partial` or a lock file left behind? Is
  `0600` held on the final file? Can an earlier copy be removed before the new one exists?
- (b) Can a step's copy keep a row a later step deleted on purpose? (It is the same
  person's data in the same directory; say whether that matters.)
- (c) The committed fixtures' Ledger rows still verify under today's seal code
  (`crates/block-engine/tests/schema_fixtures.rs`); nothing here edits the seal.
- (d) The startup path: is a `FutureSchema` from either store stated before quitting,
  with nothing written? Is `stamped_version`'s WAL reading right: frame layout, salts,
  page size, a WAL left from an earlier generation, a truncated frame, a file that is not
  SQLite? Can it miss a newer stamp SQLite would see, or refuse a file SQLite would read
  as current?
- (e) An unknown stored enum value: is it a refusal of that row rather than of the board,
  and can a caller that decides what a Task owns now decide without that row?

## Verdict

Codex `gpt-6.3-astra`, read-only, of `2b9776a0`: **NO-GO**, three P1, seven P2, two P3. The
full verdict is [review-round1.md](review-round1.md). It confirmed (c): all fifteen seals in
the v0 to v4 workspace fixtures verify under today's seal code, which the change does not
touch. What was done with each finding, in the commit after `2b9776a0`:

| # | Finding | Introduced? | Done |
| --- | --- | --- | --- |
| 1 | P1: removing earlier copies took any name starting `<file>.before-v` | introduced | Only `<file>.before-v<digits>` is removed. `a_second_step_replaces_the_copy_rather_than_adding_one` now keeps a `.before-v3.saved`; it failed with the old match. |
| 2 | P1: a relative path made the new copy look like an earlier one | introduced | Names are compared, not paths. |
| 3 | P1: the raw read of the database closed a descriptor, dropping this process's POSIX locks | introduced | The header is read through an `immutable` SQLite connection, whose descriptor SQLite manages; only the `-wal`, which carries no lock, is read as bytes. `asking_whether_a_file_is_newer_keeps_the_lock_another_connection_holds` failed with a raw read (another process took the lock) and passes. |
| 4 | P2: the highest page-1 version in the WAL, committed or not | introduced | Only a committed transaction's page 1 counts. Unit test `only_a_committed_frame_that_checksums_counts`. |
| 5 | P2: salts alone did not make a frame valid | introduced | The header and every frame are checksummed as SQLite's recovery does, the format version and page size checked; reading stops at the first frame that fails. Same unit test. |
| 6 | P2: a link hid the target's WAL | introduced | The path is resolved first. The byte-identical test gained a case through a link, which failed before. |
| 7 | P2: the header and the WAL read across a checkpoint | introduced | The WAL is read first: a checkpoint writes into the file before the WAL lets go, so a stamp moving between them is seen in one. No test: it needs a checkpoint timed between two reads. |
| 8 | P2: "move the file aside" without its `-wal` loses committed rows | pre-existing wording, now in an alert | Both sentences now say to quit Tervin and move the file with its `-wal` and `-shm`. |
| 9 | P2: an unknown value in a Task's gate (or another per-card read) still fails the whole board list | pre-existing | Not changed: T014 is the Task row's own columns. Reported to the coordinator. |
| 10 | P2: `run` took the unread crash notice before the refusal | pre-existing order, reached by the new path | `run` asks both files first, before the crash notice; `state::refuse_newer_databases` is the one function both call. No test: `run` opens a window. |
| 11 | P3: the WAL was read into memory whole | introduced | Read a frame at a time. |
| 12 | P3: the copy keeps rows deleted after it was taken | the copy is what FR-009 asks for | Said in `SECURITY.md` beside the other places deleted rows can stay. |
