//! The local workspace database.
//!
//! One SQLite file holds Blocks, the agent event stream, Threads, the audit log,
//! and saved workspaces. It is local-first with no remote counterpart: nothing in
//! this module can talk to a network.
//!
//! List queries return [`BlockSummary`] rather than whole Blocks. A Block can
//! carry a quarter-megabyte of inline output, and a history list that loaded that
//! per row would stall on scroll — so the row carries a bounded preview and the
//! full output is fetched only when something expands.

use crate::model::{
    Annotation, Block, BlockOutput, BlockStatus, CommandHit, GitContext, ParsedOutput, RecentDir,
    MAX_ANNOTATION,
};
use crate::parse::{OutputScan, SgrState};
use crate::query::{BlockFact, BlockFilter, BlockSummary, SortOrder, PREVIEW_CHARS};
use jiff::SignedDuration;
use rusqlite::{params, params_from_iter, Connection, OptionalExtension, Row};
use std::collections::VecDeque;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use tervin_core::{BlockId, PaneId, SessionId, ThreadId, Timestamp};

/// The schema this build writes, and the highest one it will open.
///
/// One was the first number, and it was one rather than a count back through the
/// schema's history: nothing this project had written to disk recorded a `user_version`
/// at all, so there was no earlier number for it to be distinct from.
///
/// **Two is phase 3's `runs.task_id` and `runs.spec_hash`, and the bump is about the
/// seal rather than about the columns.** A column an older build cannot see is usually
/// harmless, since it writes NULL into it and reads the rest positionally. These two are
/// inside the hash chain. An older binary opening a file this one has written would
/// recompute the seal of a row carrying a `task_id` without that field in the canonical
/// form, find a digest that does not match, and tell its user the ledger has been
/// tampered with. Refusing the file says the true thing instead, which is that this
/// build is older than the one that wrote it.
///
/// **Three is the ledger's recorded end (`runs_head`, #155)**, whose one-off step records
/// the end of a ledger written before it. A trigger in the file moves it, so an older
/// process that already had the file open moves it with each append as well.
///
/// **Four is spec 005's `runs.role_id` and `runs.role_name`**, inside the seal for two's
/// reason: a schema-3 build that opened a file holding a Role row would reseal it without
/// them and tell its user the ledger was tampered with. No step: the columns are `ADDED`.
const SCHEMA_VERSION: i64 = 4;

/// The version a database written before versioning existed is taken to be at.
///
/// Still one now that [`SCHEMA_VERSION`] is two, which is the moment this was a separate
/// name for: a file nothing ever stamped was written by a build at schema 1, whatever
/// the current build is at, and an ordered step numbered 2 would have to run on it.
///
/// **Adopting such a file is safe rather than optimistic, and the reason is in the
/// schema's history.** By the time this number is used, the batch in
/// [`Store::migrate`] has made it true: `CREATE TABLE IF NOT EXISTS` has supplied every
/// table, index and trigger the file was missing, and `add_missing_columns` has
/// supplied the one column that was ever added to a table after that table shipped.
/// `git blame` over the batch says there is no third case: every other column in this
/// schema was introduced in the same commit as the table holding it, and nothing has
/// ever been dropped or renamed, so an installed database can only be *missing* schema
/// objects and never hold one a fresh database lacks. That is asserted rather than
/// trusted, in
/// `the_schema_an_adopted_database_ends_up_with_is_the_one_a_fresh_database_gets`.
const ADOPTED_VERSION: i64 = 1;

/// Ordered steps that bring an older database forward, oldest first.
///
/// Empty, and the shape is what this is for. Most schema changes need no entry: a new
/// table is one more `CREATE TABLE IF NOT EXISTS` in the batch, and a new column on an
/// existing table is a row in `ADDED`. A step belongs here when neither of those can
/// express the change, which in practice means a table that has to be rebuilt, a column
/// whose stored meaning changed under it, or a backfill that must run once rather than
/// on every open.
///
/// Such a change is written twice, in one commit: into the batch, so a fresh database
/// is created holding it, and as an entry here, so a database that already exists is
/// brought to it. [`SCHEMA_VERSION`] rises to the new step's number in the same commit
/// or the step never runs, and the entries stay in ascending order because they are
/// applied in slice order. `no_upgrade_step_is_numbered_above_the_schema_version` holds
/// both halves of that.
///
/// A step runs only when the file's recorded version is below its number, so it runs at
/// most once per database, and it runs in the same transaction as the version stamp so
/// a failure leaves the file at the version it already had.
const UPGRADES: &[(i64, &str)] = &[(3, RECORD_THE_LEDGERS_END)];

/// Schema 3: record the end of a ledger written before the end was recorded (#155).
///
/// Once, rather than whenever the record is missing, because a missing record on a file
/// already at 3 is evidence that it was removed, and re-seeding it would erase that.
const RECORD_THE_LEDGERS_END: &str = "INSERT INTO runs_head (only, seq, run_id, hash) \
     SELECT 1, seq, id, hash FROM runs ORDER BY seq DESC LIMIT 1;";

/// The `kv` key holding the id this database's spill directory is named by (#312).
const SPILL_OWNER_KEY: &str = "spill_owner";

#[derive(Debug, thiserror::Error)]
pub enum StoreError {
    #[error("database error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("serialisation error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("i/o error: {0}")]
    Io(#[from] std::io::Error),
    #[error("block {0} not found")]
    NotFound(BlockId),
    /// Input the caller could fix, as opposed to something that went wrong. Separate so
    /// the UI can show the message as guidance rather than as a failure.
    #[error("{0}")]
    Invalid(String),
    /// A write for a Thread forgotten in this process, which was not made (#130).
    #[error("Thread {0} was forgotten, so nothing more is recorded for it")]
    Forgotten(ThreadId),
    /// A database written by a build newer than this one.
    ///
    /// Refused rather than opened, because SQLite will happily read and write a file
    /// whose schema it does not understand. A build that opened one would insert rows
    /// with nothing in the columns it cannot see and would prune, rewrite and reindex
    /// tables against a shape that is not the one on disk, so the newer build would
    /// come back to a file with holes in it. Nothing here can migrate backwards, so
    /// stopping before the first write is the whole of what this crate can do about it.
    ///
    /// The sentence is composed rather than formatted out of the fields, because
    /// telling somebody to move a file aside is useless without naming the file and
    /// only [`Store::open`] has one to name.
    #[error("{message}")]
    FutureSchema {
        /// The `user_version` the file records.
        found: i64,
        /// The highest `user_version` this build can read.
        expected: i64,
        /// What the person who opened it is shown.
        message: String,
    },
    /// A lock [`Store::open`] needs was still held when the busy timeout ran out, so nothing
    /// was run, or what was run was rolled back.
    ///
    /// The sentence says a connection rather than a Tervin process or a migration,
    /// because SQLite's single-writer lock says neither who holds it nor why: an older
    /// build's ordinary write holds it exactly as a migration does.
    #[error(
        "Another connection is writing to this database ({}); nothing was changed. Open it \
         again when that finishes.",
        .path.display()
    )]
    Busy { path: PathBuf },
}

type Result<T> = std::result::Result<T, StoreError>;

/// Every saved workspace's id and JSON, and one `kv` value ([`Store::peek`]).
pub type Peeked = (Vec<(String, String)>, Option<String>);

/// The workspace database.
pub struct Store {
    conn: parking_lot::Mutex<Connection>,
    /// Threads forgotten in this process, asked under `conn`'s lock. An agent still running goes
    /// on writing under its Thread's id, and would put back what was forgotten (#130).
    forgotten: parking_lot::Mutex<std::collections::HashSet<String>>,
    /// Threads an event, Run or audit row was not stored of since launch, whoever wrote it. Never
    /// cleared: what is missing stays so (#911).
    unstored: parking_lot::Mutex<std::collections::HashSet<ThreadId>>,
}

impl Store {
    /// Open (and migrate) the database at `path`.
    ///
    /// Fails with [`StoreError::FutureSchema`] when the file was written by a newer
    /// Tervin, and with [`StoreError::Busy`] when another connection held its write lock
    /// past the busy timeout, or a reader held its commit past it where SQLite declined
    /// WAL. Either way the migration wrote nothing: no step, no table, index or column, no
    /// stamp. That is the migration's guarantee and not the whole
    /// open's: `configure` runs before the lock is taken and can switch the file to WAL,
    /// which persists, so a `Busy`, or a newer stamp found after `configure`, can follow a
    /// journal-mode change. Only a newer stamp seen before `configure` leaves the file
    /// untouched.
    pub fn open(path: &Path) -> Result<Self> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        // Before SQLite opens the file at all, because reading it through SQLite takes a
        // read mark in its `-shm`, or recovers and folds in a WAL nobody holds.
        Self::refuse_if_newer(path)?;
        let mut conn = Connection::open(path)?;
        // Before `configure`, not after: switching the journal mode rewrites the
        // database header, and a file this build has decided it must not write to is
        // one it must not write to for its own convenience either. `migrate` asks the
        // same question again, which is not redundant — it is what makes the refusal a
        // property of migrating rather than of the order of two lines in this function.
        // A read a writer outlasts is named like the migration's lock is (#311).
        Self::refuse_a_future_schema(&conn, Some(path))
            .map_err(|err| Self::busy_by_name(err, Some(path)))?;
        Self::configure(&conn, Some(path))?;
        Self::migrate(&mut conn, Some(path))?;
        Ok(Self {
            conn: parking_lot::Mutex::new(conn),
            forgotten: Default::default(),
            unstored: Default::default(),
        })
    }

    /// The database as the app left it, for a command that runs beside the app or without it
    /// (#1034). Creates no file, migrates nothing and leaves the journal mode alone: a database
    /// that is not there or is an older one's is refused, for the app to make and upgrade.
    pub fn open_current(path: &Path) -> Result<Self> {
        // For the reason `open` gives.
        Self::refuse_if_newer(path)?;
        let conn = Connection::open_with_flags(
            path,
            rusqlite::OpenFlags::SQLITE_OPEN_READ_WRITE
                | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX
                | rusqlite::OpenFlags::SQLITE_OPEN_URI,
        )?;
        let found =
            Self::schema_version(&conn).map_err(|err| Self::busy_by_name(err, Some(path)))?;
        Self::refuse_a_stamp(found, Some(path))?;
        if found < SCHEMA_VERSION {
            return Err(StoreError::Invalid(format!(
                "This workspace database records schema version {found} and this build reads \
                 version {SCHEMA_VERSION}. Open Tervin once to bring it to this version."
            )));
        }
        Self::configure_connection(&conn)?;
        Ok(Self {
            conn: parking_lot::Mutex::new(conn),
            forgotten: Default::default(),
            unstored: Default::default(),
        })
    }

    /// An ephemeral database, used by tests.
    pub fn open_in_memory() -> Result<Self> {
        let mut conn = Connection::open_in_memory()?;
        Self::configure(&conn, None)?;
        Self::migrate(&mut conn, None)?;
        Ok(Self {
            conn: parking_lot::Mutex::new(conn),
            forgotten: Default::default(),
            unstored: Default::default(),
        })
    }

    /// What `PRAGMA user_version` says, which is 0 for a file nothing has stamped.
    fn schema_version(conn: &Connection) -> Result<i64> {
        Ok(conn.pragma_query_value(None, "user_version", |row| row.get(0))?)
    }

    /// Stop before touching a database a newer build wrote.
    ///
    /// `path` is `None` only for an in-memory database, which the process that opens it
    /// creates empty and so cannot reach this. The branch exists anyway, because a
    /// guard that one caller skips is not a guard.
    fn refuse_a_future_schema(conn: &Connection, path: Option<&Path>) -> Result<()> {
        Self::refuse_a_stamp(Self::schema_version(conn)?, path)
    }

    /// Refuse the file at `path` if a newer build wrote it, asked so that every byte, its
    /// WAL's and `-shm`'s included, stays as it was (spec 046, US4). Nothing at `path` is
    /// nothing to refuse.
    pub fn refuse_if_newer(path: &Path) -> Result<()> {
        let header = |uri: &str| {
            Connection::open_with_flags(
                uri,
                rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_URI,
            )
            .and_then(|conn| {
                conn.pragma_update(None, "writable_schema", true)?; // see `schema_stamp`, #854
                conn.pragma_query_value(None, "user_version", |row| row.get(0))
            })
            .map_err(std::io::Error::other)
        };
        match tervin_core::schema_stamp::stamped_version(path, header)? {
            Some(found) => Self::refuse_a_stamp(found, Some(path)),
            None => Ok(()),
        }
    }

    fn refuse_a_stamp(found: i64, path: Option<&Path>) -> Result<()> {
        if found <= SCHEMA_VERSION {
            return Ok(());
        }
        let message = match path {
            Some(path) => format!(
                "This workspace database was written by a newer version of Tervin. It \
                 records schema version {found}, and this build reads version \
                 {SCHEMA_VERSION}. Opening it would risk destroying history this build \
                 cannot see, so nothing was written to it. Update Tervin to the version \
                 that wrote it, or quit Tervin and move {} aside, with its -wal and -shm files \
                 if they are there, to start a new database.",
                path.display()
            ),
            None => format!(
                "An in-memory database reports schema version {found}, and this build \
                 reads version {SCHEMA_VERSION}. Nothing was written to it. An \
                 in-memory database is created empty by the process that opens it, so \
                 this is a defect in Tervin rather than something to act on."
            ),
        };
        Err(StoreError::FutureSchema {
            found,
            expected: SCHEMA_VERSION,
            message,
        })
    }

    /// Which version the ordered steps have to bring this file forward from.
    ///
    /// Must be asked *before* the batch in [`Self::migrate`] runs, because the batch is
    /// what makes the question unanswerable: afterwards every database holds every
    /// table, so "did this file already exist" can no longer be asked of it.
    fn version_to_upgrade_from(conn: &Connection) -> Result<i64> {
        let stamped = Self::schema_version(conn)?;
        if stamped > 0 {
            return Ok(stamped);
        }
        // Zero is two different databases wearing one number. One holds tables and
        // predates versioning, so it is at [`ADOPTED_VERSION`] and every step above
        // that has to run on it. The other is a file SQLite created a moment ago, and
        // the batch builds the current shape into it outright, so no step should run at
        // all: a step is written to bring an *older* file forward and would collide
        // with what the batch has already created.
        if Self::holds_a_table(conn)? {
            Ok(ADOPTED_VERSION)
        } else {
            Ok(SCHEMA_VERSION)
        }
    }

    /// Whether anything has ever created a table in this database.
    ///
    /// `sqlite_%` is SQLite's own reserved prefix — `sqlite_sequence`, `sqlite_stat1` —
    /// and those appear without this crate having created anything, so a file holding
    /// only those is still an empty one.
    fn holds_a_table(conn: &Connection) -> Result<bool> {
        let tables: i64 = conn.query_row(
            "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
            [],
            |row| row.get(0),
        )?;
        Ok(tables > 0)
    }

    fn configure(conn: &Connection, path: Option<&Path>) -> Result<()> {
        // WAL keeps reads from blocking while a Block is being written, which is
        // what stops history queries stalling during heavy output.
        //
        // A busy here is named like the migration's lock (#311). On a file not yet in WAL
        // the switch waits for every reader, and SQLite refuses one of two openers
        // switching at once without waiting at all, to avoid a deadlock; either way the
        // header was not changed.
        let mode: String = conn
            .pragma_update_and_check(None, "journal_mode", "WAL", |row| row.get(0))
            .map_err(|err| Self::named_if_busy(err, path))?;
        // SQLite declines by answering with the mode it kept, not with an error. The store
        // works in that mode, so it is said rather than refused (#371).
        if let Some(path) = path.filter(|_| mode != "wal") {
            tracing::warn!(
                path = %path.display(),
                mode,
                "SQLite declined WAL, so reads and writes of this database wait for each other"
            );
        }
        Self::configure_connection(conn)
    }

    fn configure_connection(conn: &Connection) -> Result<()> {
        conn.pragma_update(None, "synchronous", "NORMAL")?;
        conn.pragma_update(None, "foreign_keys", "ON")?;
        // Also how long `migrate` waits for its write lock when another connection holds
        // it. Past it the open fails as `StoreError::Busy` having run nothing, because no
        // wait can promise to outlast a migration of unbounded length.
        conn.busy_timeout(std::time::Duration::from_secs(5))?;
        Ok(())
    }

    /// Bring the database to [`SCHEMA_VERSION`], or refuse it.
    ///
    /// **All of it happens under one write lock, taken before the version is read.** The
    /// app and a `tervin mcp` process open this file independently, and each used to read
    /// the stamp and then write without a lock: a second opener could add a column the
    /// first had just added, interleave its annotation reindex with the first one's, or,
    /// being an older build that read the stamp before a newer one committed, write to a
    /// file stamped beyond it. An immediate transaction makes a second opener wait for
    /// the first, and everything below it reads the file as the first one left it. A
    /// wait longer than the busy timeout `configure` sets fails as [`StoreError::Busy`]
    /// before any statement has run.
    ///
    /// Then, in order, and the order is load-bearing. A stamp from a newer build is
    /// refused again, now that nothing can change it. The version is read before the
    /// batch, because the batch erases the evidence of what the file used to be. The
    /// batch supplies everything a fresh database needs and everything an existing one
    /// is missing, and the columns, indexes and annotation reindex after it run on every
    /// open, a current file included: they are added without a version step, and the
    /// reindex is what repairs an index an earlier race left doubled. Only the ordered
    /// steps and the stamp are skipped on a current file. Every statement is inside the
    /// one transaction, so a step that fails leaves a file at the version and the shape
    /// it already had rather than one claiming a shape it does not have.
    fn migrate(conn: &mut Connection, path: Option<&Path>) -> Result<()> {
        Self::refuse_a_future_schema(conn, path).map_err(|err| Self::busy_by_name(err, path))?;
        let tx = conn
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
            .map_err(|err| Self::named_if_busy(err, path))?;
        Self::refuse_a_future_schema(&tx, path)?;
        let stamped = Self::schema_version(&tx)?;
        let from = Self::version_to_upgrade_from(&tx)?;
        // One copy of the file as it was, WAL included, before a step changes it (spec 046,
        // FR-009). Read through a second connection, because SQLite refuses a backup from
        // one holding a write transaction; the lock this one holds keeps every other writer
        // out, so the copy is the file the steps run on. A fresh file has nothing to keep.
        if let Some(path) = path.filter(|_| from < SCHEMA_VERSION) {
            tervin_core::schema_stamp::keep_one_copy(path, SCHEMA_VERSION, |copy| {
                Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
                    .and_then(|reader| {
                        reader.backup(
                            rusqlite::MAIN_DB,
                            copy,
                            None::<fn(rusqlite::backup::Progress)>,
                        )
                    })
                    .map_err(std::io::Error::other)
            })?;
        }

        tx.execute_batch(
            r#"
            CREATE TABLE IF NOT EXISTS blocks (
                id               TEXT PRIMARY KEY,
                pane_id          TEXT NOT NULL,
                session_id       TEXT NOT NULL,
                thread_id        TEXT,
                command          TEXT NOT NULL,
                cwd              TEXT NOT NULL,
                host             TEXT NOT NULL,
                shell            TEXT,
                project          TEXT,
                started_at       TEXT NOT NULL,
                ended_at         TEXT,
                duration_ms      INTEGER,
                exit_code        INTEGER,
                status           TEXT NOT NULL,
                output_inline    BLOB NOT NULL,
                output_spill     TEXT,
                output_total     INTEGER NOT NULL,
                output_truncated INTEGER NOT NULL,
                git_repo         TEXT,
                git_branch       TEXT,
                git_dirty        INTEGER,
                git_head         TEXT,
                parsed           TEXT NOT NULL,
                tags             TEXT NOT NULL,
                note             TEXT,
                bookmarked       INTEGER NOT NULL DEFAULT 0,
                artifacts        TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS blocks_started  ON blocks(started_at DESC);
            CREATE INDEX IF NOT EXISTS blocks_project  ON blocks(project);
            CREATE INDEX IF NOT EXISTS blocks_thread   ON blocks(thread_id);
            CREATE INDEX IF NOT EXISTS blocks_status   ON blocks(status);
            CREATE INDEX IF NOT EXISTS blocks_pane     ON blocks(pane_id);
            CREATE INDEX IF NOT EXISTS blocks_bookmark ON blocks(bookmarked);
            -- Branch earns an index for the same reason project does, and pays less for
            -- it: the column is written once when a Block is finished and never updated,
            -- and its cardinality is a working set of branches rather than one value per
            -- row, so the index is small and every write costs one insert into it. What
            -- it buys is the branch filter not being a scan of every command ever run.
            CREATE INDEX IF NOT EXISTS blocks_branch   ON blocks(git_branch);

            CREATE VIRTUAL TABLE IF NOT EXISTS blocks_fts USING fts5(
                block_id UNINDEXED,
                command,
                output,
                tags,
                note,
                tokenize = 'unicode61'
            );

            -- Notes anchored to a range of lines inside one Block's output.
            --
            -- A separate table rather than more columns on `blocks`: a Block carries any
            -- number of these, and the one it carries at most one of — the note about the
            -- command as a whole — is already the `note` column.
            --
            -- `ON DELETE CASCADE` rather than a sweep that runs later. The line numbers
            -- mean nothing except against that Block's output, so an annotation that
            -- outlived its Block would point at text that no longer exists. `foreign_keys`
            -- is ON for every connection this module opens, in `configure`.
            CREATE TABLE IF NOT EXISTS block_annotations (
                id         TEXT PRIMARY KEY,
                block_id   TEXT NOT NULL REFERENCES blocks(id) ON DELETE CASCADE,
                -- 1-based and inclusive, over the output as `block_output` returns it.
                first_line INTEGER NOT NULL,
                last_line  INTEGER NOT NULL,
                text       TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            -- Every read is "the annotations on this Block"; nothing asks the question
            -- the other way round.
            CREATE INDEX IF NOT EXISTS block_annotations_block ON block_annotations(block_id);

            -- What a note says, searchable from History alongside the output it points at.
            --
            -- A table of its own rather than a fifth column on `blocks_fts`. SQLite
            -- refuses `ALTER TABLE ... ADD COLUMN` on a virtual table, so widening that
            -- one means dropping it and rebuilding every row from `blocks` — including
            -- re-stripping every spilled output — on the first launch after an upgrade,
            -- to store text that has nothing to do with what the command printed. Folding
            -- the notes into its `note` column instead would make a column named after one
            -- thing hold two, and `set_note` would evict them every time the Block's own
            -- note was edited.
            --
            -- `block_id` is what the search needs back; the annotation's own id is here so
            -- `remove_annotation` can take one row out without rebuilding the rest.
            CREATE VIRTUAL TABLE IF NOT EXISTS annotations_fts USING fts5(
                annotation_id UNINDEXED,
                block_id UNINDEXED,
                text,
                tokenize = 'unicode61'
            );

            CREATE TABLE IF NOT EXISTS events (
                id          TEXT PRIMARY KEY,
                thread_id   TEXT,
                ts          TEXT NOT NULL,
                kind        TEXT NOT NULL,
                runtime_id  TEXT NOT NULL,
                summary     TEXT NOT NULL,
                project     TEXT,
                cwd         TEXT,
                payload     TEXT NOT NULL,
                links       TEXT NOT NULL,
                raw_pointer TEXT
            );
            -- Indexed on thread_id only: `rowid` cannot appear in an index, and
            -- entries under one key are already stored in rowid order, so
            -- `ORDER BY rowid` needs no extra sort.
            CREATE INDEX IF NOT EXISTS events_thread ON events(thread_id);
            CREATE INDEX IF NOT EXISTS events_kind   ON events(kind);
            -- Retention prunes by age, so the timestamp needs an index of its own.
            CREATE INDEX IF NOT EXISTS events_ts     ON events(ts);
            -- Which agent said something is not a question this table was built to be
            -- asked, and the agent filter asks it twice per search: once over the prompts
            -- themselves and once as the subquery that turns a runtime into the set of
            -- Threads it ran. Without an index that subquery is a scan of the whole event
            -- stream — the largest table here, and the one retention lets grow for thirty
            -- days — on every keystroke that reaches the host.
            CREATE INDEX IF NOT EXISTS events_runtime ON events(runtime_id);

            -- Full-text search over what was said, not over the whole event stream.
            --
            -- Only prompts and agent replies are indexed. A `tool.requested` summary or
            -- a state transition would flood every result with rows nobody is looking
            -- for, and the point of this index is a specific question: "what did I ask
            -- an agent about this, and what did it say?" A shell keeps command history;
            -- nothing keeps that.
            CREATE VIRTUAL TABLE IF NOT EXISTS prompts_fts USING fts5(
                event_id UNINDEXED,
                thread_id UNINDEXED,
                kind UNINDEXED,
                text,
                tokenize = "unicode61 remove_diacritics 2"
            );

            CREATE TABLE IF NOT EXISTS raw_payloads (
                pointer   TEXT PRIMARY KEY,
                kind      TEXT NOT NULL,
                body      TEXT NOT NULL,
                redacted  INTEGER NOT NULL,
                byte_len  INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS threads (
                id         TEXT PRIMARY KEY,
                updated_at TEXT NOT NULL,
                state      TEXT NOT NULL,
                json       TEXT NOT NULL,
                -- Denormalised out of `json` so a session can be matched back to
                -- its Thread with an index rather than by scanning every row.
                resume_id  TEXT
            );

            CREATE TABLE IF NOT EXISTS audit (
                id        TEXT PRIMARY KEY,
                ts        TEXT NOT NULL,
                thread_id TEXT,
                actor     TEXT NOT NULL,
                action    TEXT NOT NULL,
                phase     TEXT NOT NULL,
                decision  TEXT,
                authority TEXT,
                scope     TEXT,
                risk      TEXT,
                detail    TEXT,
                -- The host's id for the call this row decided about, where it gave one
                -- (#303). NULL from a writer that knows nothing of it.
                call_id   TEXT
            );
            CREATE INDEX IF NOT EXISTS audit_ts ON audit(ts DESC);

            CREATE TABLE IF NOT EXISTS workspaces (
                id         TEXT PRIMARY KEY,
                name       TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                json       TEXT NOT NULL
            );

            -- Saved terminal output, so a pane can be restored with its history rather
            -- than as an empty rectangle.
            --
            -- Keyed by the pane id recorded in the saved session, not by the id the pane
            -- gets on the next run: those are generated per process, so restoring has to
            -- map old key to new pane.
            CREATE TABLE IF NOT EXISTS pane_scrollback (
                pane_key   TEXT PRIMARY KEY,
                saved_at   TEXT NOT NULL,
                -- The command the pane was running. Restoring output from a different
                -- program would put someone else's session on screen.
                program    TEXT,
                cwd        TEXT,
                body       TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS pane_scrollback_saved ON pane_scrollback(saved_at);

            -- Commands worth keeping, with their varying parts named.
            CREATE TABLE IF NOT EXISTS saved_commands (
                id          TEXT PRIMARY KEY,
                name        TEXT NOT NULL,
                template    TEXT NOT NULL,
                description TEXT,
                uses        INTEGER NOT NULL DEFAULT 0,
                created_at  TEXT NOT NULL,
                last_used   TEXT
            );
            -- Names are how people find these, so two with the same name is a mistake
            -- rather than a feature.
            CREATE UNIQUE INDEX IF NOT EXISTS saved_commands_name ON saved_commands(name);
            -- Directories visited, so `cd` can offer somewhere you have actually been.
            --
            -- Both a count and a timestamp, because neither alone ranks well: pure
            -- recency loses the directory you live in the moment you visit anywhere
            -- else, and a pure count keeps a place you abandoned months ago at the top.
            CREATE TABLE IF NOT EXISTS recent_dirs (
                path      TEXT PRIMARY KEY,
                visits    INTEGER NOT NULL DEFAULT 1,
                last_used TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS recent_dirs_used ON recent_dirs(last_used DESC);

            CREATE TABLE IF NOT EXISTS kv (
                key   TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            -- How many times the answer about each project's `.tervin/` has been written or
            -- taken back (#493). Beside the answer rather than in it, because a withdrawal
            -- deletes the answer, and never lowered or deleted, so no two answers share one.
            CREATE TABLE IF NOT EXISTS consent_revisions (
                key      TEXT PRIMARY KEY,
                revision INTEGER NOT NULL
            );
            -- Moved by the database, as `runs_head` is, so a Tervin that knows nothing of it
            -- moves it too. Two plain statements rather than an upsert: inside a trigger, the
            -- `OR REPLACE` of the statement that fired it overrides an inner `OR` clause.
            CREATE TRIGGER IF NOT EXISTS consent_moves_on_insert
                AFTER INSERT ON kv WHEN NEW.key GLOB 'workspace_dir.consent*'
            BEGIN
                INSERT INTO consent_revisions (key, revision)
                SELECT NEW.key, 0
                 WHERE NOT EXISTS (SELECT 1 FROM consent_revisions WHERE key = NEW.key);
                UPDATE consent_revisions SET revision = revision + 1 WHERE key = NEW.key;
            END;
            CREATE TRIGGER IF NOT EXISTS consent_moves_on_update
                AFTER UPDATE ON kv WHEN NEW.key GLOB 'workspace_dir.consent*'
            BEGIN
                INSERT INTO consent_revisions (key, revision)
                SELECT NEW.key, 0
                 WHERE NOT EXISTS (SELECT 1 FROM consent_revisions WHERE key = NEW.key);
                UPDATE consent_revisions SET revision = revision + 1 WHERE key = NEW.key;
            END;
            CREATE TRIGGER IF NOT EXISTS consent_moves_on_delete
                AFTER DELETE ON kv WHEN OLD.key GLOB 'workspace_dir.consent*'
            BEGIN
                INSERT INTO consent_revisions (key, revision)
                SELECT OLD.key, 0
                 WHERE NOT EXISTS (SELECT 1 FROM consent_revisions WHERE key = OLD.key);
                UPDATE consent_revisions SET revision = revision + 1 WHERE key = OLD.key;
            END;

            -- The ledger: one row per thing that ran, sealed into a chain.
            --
            -- A table rather than more columns on `blocks`, and the reason is not
            -- tidiness. `blocks` holds a command *and its output*, is written while the
            -- command is still running, and is updated as it goes — and a hash chain
            -- cannot survive a row being updated. A ledger row is written once, at the
            -- moment the outcome is known, and never touched again. The two have
            -- different lifetimes, so they are different tables and one points at the
            -- other.
            --
            -- It also covers what `blocks` cannot: an agent's turn is a thing that ran
            -- and has no command line, and a refusal is a thing that was asked for and
            -- did not run at all. A record only of what executed would be a record with
            -- the refusals edited out, which is the opposite of what this table is for.
            --
            -- Never pruned, for the reason `blocks` is not: it is the record somebody
            -- goes back to in order to find out what happened, and a retention rule that
            -- quietly removed the middle of it would break every seal after the gap as
            -- well as losing the row. `seq` is the chain's order and is assigned on
            -- insert under the same lock that computes the hash.
            CREATE TABLE IF NOT EXISTS runs (
                id          TEXT PRIMARY KEY,
                seq         INTEGER NOT NULL UNIQUE,
                parent_id   TEXT,
                actor_kind  TEXT NOT NULL,
                actor_name  TEXT NOT NULL,
                intent      TEXT NOT NULL,
                cwd         TEXT NOT NULL,
                repo_root   TEXT,
                worktree    TEXT,
                branch      TEXT,
                started_at  TEXT NOT NULL,
                ended_at    TEXT NOT NULL,
                exit_code   INTEGER,
                outcome     TEXT NOT NULL,
                gate        TEXT NOT NULL,
                thread_id   TEXT,
                block_id    TEXT,
                cost        TEXT,
                prev_hash   TEXT NOT NULL,
                hash        TEXT NOT NULL,
                -- Appended at the end, and appended to `ADDED` in the same commit so a
                -- database that already exists gains them too. Spec section 8.3 puts
                -- both inside the hash chain: `run.rs` pushes each only where it is
                -- present, so a row written before they existed seals to the bytes it
                -- sealed to then. NULL is no Task and no Spec; an empty string is
                -- refused by `append_run` rather than stored, because the seal can tell
                -- the two apart and a reader cannot.
                task_id     TEXT,
                spec_hash   TEXT,
                -- Spec 005: the Role a Task launch ran under, by id and by the name it had
                -- then. Inside the chain, pushed only where present, as the two above.
                role_id     TEXT,
                role_name   TEXT
            );
            -- The ledger is read newest-first and walked oldest-first to verify, so the
            -- one index serves both: SQLite reads an index backwards as happily as
            -- forwards.
            CREATE INDEX IF NOT EXISTS runs_seq ON runs(seq);
            -- "what did this Thread do" is the second question anybody asks of it.
            CREATE INDEX IF NOT EXISTS runs_thread ON runs(thread_id);

            -- Append-only as a mechanism rather than a promise.
            --
            -- Every other table in this file is append-only by convention, and the
            -- convention is enforced by nobody: a future `UPDATE` compiles, passes review
            -- because it looks like every other write in the crate, and silently breaks
            -- every seal after the row it touched. The failure would surface as a ledger
            -- that reports itself broken, which reads as tampering — the one thing this
            -- table exists to be able to say truthfully.
            --
            -- So the database refuses. A statement that would change or remove a sealed
            -- row aborts with a sentence rather than succeeding, and the code that tried
            -- it fails loudly at the point of the mistake.
            --
            -- This is not a security boundary and must never be described as one:
            -- anything that can write this file can also drop these triggers. It defends
            -- the chain against Tervin's own future code, which is the realistic threat
            -- to it.
            CREATE TRIGGER IF NOT EXISTS runs_refuse_update
                BEFORE UPDATE ON runs
            BEGIN
                SELECT RAISE(ABORT, 'the ledger is append-only: a sealed run cannot be changed');
            END;
            CREATE TRIGGER IF NOT EXISTS runs_refuse_delete
                BEFORE DELETE ON runs
            BEGIN
                SELECT RAISE(ABORT, 'the ledger is append-only: a sealed run cannot be removed');
            END;

            -- Which circuit-breaker session was open while a Run went on (spec 022 T025).
            -- Beside the ledger and outside its seal: it is what another program printed
            -- and not part of what Tervin observed the Run do.
            CREATE TABLE IF NOT EXISTS run_breaker_sessions (
                run_id      TEXT PRIMARY KEY,
                session_id  TEXT NOT NULL
            );

            -- The row the ledger recorded as its last (#155). A chain cut at its tail
            -- still agrees with itself, so the end is kept beside it. One row, or none
            -- before the first append.
            CREATE TABLE IF NOT EXISTS runs_head (
                only    INTEGER PRIMARY KEY CHECK (only = 1),
                seq     INTEGER NOT NULL,
                run_id  TEXT NOT NULL,
                hash    TEXT NOT NULL
            );
            -- Moved by the database rather than by `append_run`, so a writer that knows
            -- nothing of the record (a schema-2 build already holding the file open)
            -- moves it too, inside its own insert. Moved only from the row it names, all
            -- three fields, so an append after a cut or an edit keeps the evidence.
            CREATE TRIGGER IF NOT EXISTS runs_move_head
                AFTER INSERT ON runs
            BEGIN
                UPDATE runs_head SET seq = NEW.seq, run_id = NEW.id, hash = NEW.hash
                 WHERE only = 1
                   AND seq = NEW.seq - 1
                   AND run_id = (SELECT id FROM runs WHERE seq = NEW.seq - 1)
                   AND hash = (SELECT hash FROM runs WHERE seq = NEW.seq - 1);
                INSERT INTO runs_head (only, seq, run_id, hash)
                SELECT 1, NEW.seq, NEW.id, NEW.hash
                 WHERE NEW.seq = 1 AND NOT EXISTS (SELECT 1 FROM runs_head);
            END;
            "#,
        )?;

        Self::add_missing_columns(&tx)?;
        // Schema 1 has neither attribution column until the addition above. These
        // additive indexes also run on current files, without rewriting a sealed row.
        tx.execute_batch(
            "-- A Task's runs are read by exclusive sequence cursor, newest first.
             CREATE INDEX IF NOT EXISTS runs_task_seq ON runs(task_id, seq);
             -- A Spec-only filter must seek without scanning Tasks it did not name.
             CREATE INDEX IF NOT EXISTS runs_spec_seq ON runs(spec_hash, seq);
             -- Both filters together must not scan one attribution to find the other.
             CREATE INDEX IF NOT EXISTS runs_task_spec_seq ON runs(task_id, spec_hash, seq);
             -- A call's own decision, and whether a Block already has its Run (#303).
             CREATE INDEX IF NOT EXISTS audit_call ON audit(thread_id, call_id);
             CREATE INDEX IF NOT EXISTS runs_block ON runs(block_id);",
        )?;
        Self::reindex_annotations(&tx)?;

        // No step and no stamp once the file already says it is current. `from` equals
        // `stamped` on that path and every step is numbered at or below
        // `SCHEMA_VERSION`, so no step could apply — and re-stamping a version that has
        // not changed would write a header page on every launch for no reason.
        if stamped != SCHEMA_VERSION {
            Self::apply_upgrades(&tx, from, UPGRADES)?;
            // The stamp is inside the transaction with the steps, so the two cannot
            // disagree: a version recorded without the step that earns it is a database
            // that will never be offered that step again.
            tx.pragma_update(None, "user_version", SCHEMA_VERSION)?;
        }
        // Where WAL was declined, a commit waits for every reader as well (#371).
        tx.commit().map_err(|err| Self::named_if_busy(err, path))?;
        Ok(())
    }

    /// [`Self::named_if_busy`], for an error already converted.
    fn busy_by_name(err: StoreError, path: Option<&Path>) -> StoreError {
        match err {
            StoreError::Sqlite(err) => Self::named_if_busy(err, path),
            other => other,
        }
    }

    /// [`StoreError::Busy`] for a lock still held when the busy timeout ran out, and the
    /// error as it came for anything else.
    fn named_if_busy(err: rusqlite::Error, path: Option<&Path>) -> StoreError {
        match err {
            rusqlite::Error::SqliteFailure(e, _) if e.code == rusqlite::ErrorCode::DatabaseBusy => {
                StoreError::Busy {
                    // An in-memory database has one connection, so this arm is unreachable
                    // for it; SQLite's own name for one is what it would be called.
                    path: path.map_or_else(|| PathBuf::from(":memory:"), Path::to_path_buf),
                }
            }
            other => other.into(),
        }
    }

    /// Run the steps a database at `from` has not had, in slice order.
    ///
    /// `steps` is a parameter rather than [`UPGRADES`] read directly, so the selection
    /// can be exercised against steps that exist: that slice is empty, and a seam
    /// nothing has ever run is a seam whose shape nobody knows. See
    /// `an_ordered_step_runs_on_a_database_behind_it_and_never_on_one_that_is_not`.
    fn apply_upgrades(conn: &Connection, from: i64, steps: &[(i64, &str)]) -> Result<()> {
        for (version, sql) in steps {
            if *version > from {
                conn.execute_batch(sql)?;
            }
        }
        Ok(())
    }

    /// Rebuild the annotation search index from the annotations themselves.
    ///
    /// Outright, on every open, and that is cheaper than it sounds: annotations are notes
    /// somebody typed by hand a few lines at a time, so this table is tens of rows where
    /// `blocks` is tens of thousands. Any scheme for working out which rows were missing
    /// would be longer than the two statements and would have a state to get wrong.
    ///
    /// It is also the backfill. A database written before this index existed already
    /// holds annotations, and they become findable at the next launch rather than only
    /// the ones written from now on — which is the difference between a feature that
    /// arrived and one that arrived for new notes.
    fn reindex_annotations(conn: &Connection) -> Result<()> {
        conn.execute_batch(
            "DELETE FROM annotations_fts;
             INSERT INTO annotations_fts (annotation_id, block_id, text)
                  SELECT id, block_id, text FROM block_annotations;",
        )?;
        Ok(())
    }

    /// Add columns that were introduced after a database was first created.
    ///
    /// `CREATE TABLE IF NOT EXISTS` above does nothing to a table that already
    /// exists, so a new column never reaches an installed database — the schema
    /// would be right on a fresh machine and wrong on every upgrade. Adding it here
    /// keeps both cases in step.
    ///
    /// This stays the home for a plain column addition even now that [`UPGRADES`]
    /// exists, and the reason is that the two answer different questions. A row here is
    /// checked against the table rather than against a number, so it is correct on a
    /// database at any version and on one that has never had a version at all. That is
    /// what makes [`ADOPTED_VERSION`] a true statement rather than a hopeful one: an
    /// unstamped file is brought to the current shape by this function and the batch
    /// above, before anything reads the version it is being given. An ordered step is
    /// for a change this loop cannot express.
    fn add_missing_columns(conn: &Connection) -> Result<()> {
        // (table, column, definition)
        const ADDED: &[(&str, &str, &str)] = &[
            ("threads", "resume_id", "TEXT"),
            // Phase 3, spec 8.3. `ALTER TABLE ADD COLUMN` puts each at the end, which is
            // where the batch above puts them too, so an adopted database and a fresh
            // one hold the same column order and the positional reader below is reading
            // the same shape in both.
            ("runs", "task_id", "TEXT"),
            ("runs", "spec_hash", "TEXT"),
            // Spec 005, at the end for the same reason, and inside the seal.
            ("runs", "role_id", "TEXT"),
            ("runs", "role_name", "TEXT"),
            // #303. Not inside any seal, so an older writer leaving it NULL is harmless.
            ("audit", "call_id", "TEXT"),
        ];

        // Both statements in this loop are built with `format!`, and the only thing
        // that makes them safe is `ADDED` being string literals in this file. A name
        // that arrived at runtime could not be rescued by binding it: `ALTER TABLE ?
        // ADD COLUMN ...` is a syntax error, because SQLite binds values and never
        // identifiers. So a column that has to be decided at run time is not a
        // parameter — it is a lookup against a fixed list, resolved before it reaches
        // either string.
        for (table, column, definition) in ADDED {
            // `{table}` is `ADDED.0`, a literal. This statement alone could bind it —
            // `pragma_table_info(?)` does accept a parameter — but binding only here
            // would leave the `ALTER TABLE` below taking the same name from the same
            // constant, which is a guard that looks total and is not. The constant is
            // the invariant; the shape of this statement is not.
            let exists: bool = conn
                .prepare(&format!("SELECT * FROM pragma_table_info('{table}')"))?
                .query_map([], |r| r.get::<_, String>("name"))?
                .filter_map(std::result::Result::ok)
                .any(|name| name == *column);
            if !exists {
                // All three come from `ADDED`. `definition` is SQL rather than a value
                // — `TEXT`, `INTEGER NOT NULL DEFAULT 0` — so this line cannot be
                // parameterised even in principle, and a `definition` that came from
                // outside this file would be a statement written by whoever supplied it.
                conn.execute_batch(&format!(
                    "ALTER TABLE {table} ADD COLUMN {column} {definition};"
                ))?;
            }
        }

        // Only now that the column is guaranteed to exist. Creating this index in the
        // batch above would fail on an upgrade — the table is not recreated, so the
        // column is not there yet, and `Store::open` would error before the ALTER ran.
        conn.execute_batch("CREATE INDEX IF NOT EXISTS threads_resume ON threads(resume_id);")?;

        // Backfill from the JSON the column was denormalised out of, so an upgrade
        // can match existing Threads rather than starting duplicates for sessions
        // that are already recorded.
        conn.execute_batch(
            "UPDATE threads
                SET resume_id = json_extract(json, '$.resume_id')
              WHERE resume_id IS NULL
                AND json_extract(json, '$.resume_id') IS NOT NULL;",
        )?;
        Ok(())
    }

    // ---------------------------------------------------------------- blocks

    /// Insert or replace a Block, keeping the search index in step.
    pub fn upsert_block(&self, block: &Block) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = conn.transaction()?;

        tx.execute(
            r#"
            INSERT INTO blocks (
                id, pane_id, session_id, thread_id, command, cwd, host, shell, project,
                started_at, ended_at, duration_ms, exit_code, status,
                output_inline, output_spill, output_total, output_truncated,
                git_repo, git_branch, git_dirty, git_head,
                parsed, tags, note, bookmarked, artifacts
            ) VALUES (
                ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9,
                ?10, ?11, ?12, ?13, ?14,
                ?15, ?16, ?17, ?18,
                ?19, ?20, ?21, ?22,
                ?23, ?24, ?25, ?26, ?27
            )
            ON CONFLICT(id) DO UPDATE SET
                thread_id = excluded.thread_id,
                command = excluded.command,
                ended_at = excluded.ended_at,
                duration_ms = excluded.duration_ms,
                exit_code = excluded.exit_code,
                status = excluded.status,
                output_inline = excluded.output_inline,
                output_spill = excluded.output_spill,
                output_total = excluded.output_total,
                output_truncated = excluded.output_truncated,
                git_repo = excluded.git_repo,
                git_branch = excluded.git_branch,
                git_dirty = excluded.git_dirty,
                git_head = excluded.git_head,
                parsed = excluded.parsed,
                tags = excluded.tags,
                note = excluded.note,
                bookmarked = excluded.bookmarked,
                artifacts = excluded.artifacts
            "#,
            params![
                block.id.as_str(),
                block.pane_id.as_str(),
                block.session_id.as_str(),
                block.thread_id.as_ref().map(|t| t.as_str()),
                block.command,
                block.cwd,
                block.host,
                block.shell,
                block.project,
                rfc3339(&block.started_at),
                block.ended_at.map(|t| rfc3339(&t)),
                block.duration_ms.map(|d| d as i64),
                block.exit_code,
                status_str(block.status),
                block.output.inline,
                block
                    .output
                    .spill_path
                    .as_ref()
                    .map(|p| p.to_string_lossy().to_string()),
                block.output.total_bytes as i64,
                block.output.truncated as i32,
                block.git.repo_root,
                block.git.branch,
                block.git.dirty.map(|d| d as i32),
                block.git.head_sha,
                serde_json::to_string(&block.parsed)?,
                serde_json::to_string(&block.tags)?,
                block.note,
                block.bookmarked as i32,
                serde_json::to_string(&block.artifacts)?,
            ],
        )?;

        // FTS5 has no upsert, so replace the row outright.
        tx.execute(
            "DELETE FROM blocks_fts WHERE block_id = ?1",
            params![block.id.as_str()],
        )?;
        tx.execute(
            "INSERT INTO blocks_fts (block_id, command, output, tags, note) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                block.id.as_str(),
                block.command,
                crate::parse::strip_ansi(&block.output.inline_text()),
                block.tags.join(" "),
                block.note.clone().unwrap_or_default(),
            ],
        )?;

        tx.commit()?;
        Ok(())
    }

    pub fn get_block(&self, id: &BlockId) -> Result<Option<Block>> {
        let conn = self.conn.lock();
        conn.query_row(
            "SELECT * FROM blocks WHERE id = ?1",
            params![id.as_str()],
            row_to_block,
        )
        .optional()
        .map_err(StoreError::from)
    }

    /// The Block of a Thread that ended last, whichever began first. One that never ended counts
    /// from when it began.
    pub fn last_ended_block(&self, thread: &ThreadId) -> Result<Option<Block>> {
        let conn = self.conn.lock();
        conn.query_row(
            "SELECT * FROM blocks WHERE thread_id = ?1
             ORDER BY COALESCE(ended_at, started_at) DESC, started_at DESC, rowid DESC LIMIT 1",
            params![thread.as_str()],
            row_to_block,
        )
        .optional()
        .map_err(StoreError::from)
    }

    /// The directory this database's spill files are written to, under `blocks` (#312).
    ///
    /// Named by an id kept in the database itself, beside the file it was given to, so a
    /// database moved aside takes its files with it in name, and a sweep run for another
    /// database never reaches them. A copy, or a backup put back, is another file, and is given
    /// an id of its own: its rows still name the files they name, and no sweep of it reaches the
    /// directory the original goes on writing to. Two processes opening it at once are given one
    /// id: the first write wins and both read it back.
    pub fn spill_dir(&self, blocks: &Path) -> Result<PathBuf> {
        let file = self.file_identity();
        for _ in 0..3 {
            let held = self.kv_get(SPILL_OWNER_KEY)?;
            let owner = held.as_deref().and_then(|held| held.split_once(' '));
            match owner {
                // A directory name and nothing more, whatever was written there.
                Some((id, of))
                    if of == file
                        && !id.is_empty()
                        && id.bytes().all(|b| b.is_ascii_alphanumeric()) =>
                {
                    return Ok(blocks.join(id));
                }
                _ => {
                    let fresh = format!("{} {file}", uuid::Uuid::new_v4().simple());
                    self.kv_swap(SPILL_OWNER_KEY, held.as_deref(), &fresh)?;
                }
            }
        }
        Err(StoreError::Invalid(
            "This database's spill directory could not be settled.".into(),
        ))
    }

    /// Which file this database is, as the file system tells files apart.
    fn file_identity(&self) -> String {
        use std::os::unix::fs::MetadataExt;
        let conn = self.conn.lock();
        match conn
            .path()
            .filter(|path| !path.is_empty())
            .map(std::fs::metadata)
        {
            Some(Ok(meta)) => format!("{}:{}", meta.dev(), meta.ino()),
            _ => "memory".into(),
        }
    }

    /// Every spill file a Block in this database names, as it was stored.
    pub fn spill_paths(&self) -> Result<Vec<PathBuf>> {
        let conn = self.conn.lock();
        let mut stmt =
            conn.prepare("SELECT output_spill FROM blocks WHERE output_spill IS NOT NULL")?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        let mut out = Vec::new();
        for row in rows {
            out.push(PathBuf::from(row?));
        }
        Ok(out)
    }

    /// Full raw output, reading the spill file when the Block has one.
    ///
    /// This is what backs "the raw terminal output is always available".
    pub fn read_full_output(&self, id: &BlockId) -> Result<Vec<u8>> {
        let block = self
            .get_block(id)?
            .ok_or_else(|| StoreError::NotFound(id.clone()))?;
        match &block.output.spill_path {
            Some(path) if path.exists() => Ok(std::fs::read(path)?),
            _ => Ok(block.output.inline),
        }
    }

    /// The page of a Block's stored output that ends at byte `before`, or at its end: at most
    /// `lines` lines and at most `bytes` bytes, whichever is less (spec 049, FR-004).
    ///
    /// Asked for from the end because a card shows its last lines first. The offset a page
    /// starts at is the next call's `before`, and it stays good: output is written once, when
    /// the command ends. A page is whole lines. Output with a line longer than `bytes`, or that
    /// moves the cursor off its own line anywhere, has no pages: see [`OutputPage::pane_only`].
    ///
    /// Reads from the first byte whatever page is asked for, since the graphic state a page
    /// starts in is known no other way. That is one pass over at most
    /// [`crate::model::DEFAULT_MAX_SPILL`] in a fixed buffer.
    ///
    /// A spill file that is gone, or that holds less than the command wrote, is an error and
    /// not a shorter answer: [`Store::read_full_output`]'s fallback to the inline head would
    /// put the first lines of the output where the last ones belong.
    pub fn read_output_page(
        &self,
        id: &BlockId,
        before: Option<u64>,
        lines: usize,
        bytes: usize,
    ) -> Result<OutputPage> {
        let output = self
            .get_block(id)?
            .ok_or_else(|| StoreError::NotFound(id.clone()))?
            .output;
        match &output.spill_path {
            Some(path) => {
                let unreadable = |e: std::io::Error| {
                    StoreError::Invalid(format!(
                        "The stored output of block {id} is not readable: {e}"
                    ))
                };
                let file = std::fs::File::open(path).map_err(unreadable)?;
                let held = file.metadata().map_err(unreadable)?.len();
                refuse_a_part(id, held, &output)?;
                let mut page = page_of(file, held, before, lines, bytes)?;
                if before.is_none_or(|b| b >= held) {
                    let blank = crate::builder::blanked_tail(&page.bytes);
                    page.bytes.truncate(page.bytes.len() - blank);
                }
                Ok(page)
            }
            None => {
                let held = output.inline.len() as u64;
                refuse_a_part(id, held, &output)?;
                page_of(
                    std::io::Cursor::new(&output.inline),
                    held,
                    before,
                    lines,
                    bytes,
                )
            }
        }
    }

    /// Query Blocks, returning bounded summaries.
    pub fn query_blocks(&self, filter: &BlockFilter) -> Result<Vec<BlockSummary>> {
        let conn = self.conn.lock();

        let mut wheres: Vec<String> = Vec::new();
        let mut binds: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();

        // Full-text terms go through FTS5; everything else is plain SQL so the
        // indexes apply.
        if let Some(text) = filter.text.as_ref().filter(|t| !t.trim().is_empty()) {
            // Two indexes, one query. A Block is a hit if the words are in what it ran or
            // printed, or in a note anchored to a range of its output — the annotation
            // that says "flaky, rerun passed" is exactly the thing somebody comes back for
            // three weeks later, and the search box is the only way they have of finding
            // which Block it was on. Parenthesised as one clause because the rest of the
            // filters are joined with `AND`, and bound twice because SQLite numbers
            // positional parameters by occurrence.
            wheres.push(
                "(b.id IN (SELECT block_id FROM blocks_fts WHERE blocks_fts MATCH ?) \
                 OR b.id IN (SELECT block_id FROM annotations_fts WHERE annotations_fts MATCH ?))"
                    .to_string(),
            );
            binds.push(Box::new(fts_query(text)));
            binds.push(Box::new(fts_query(text)));
        }
        if let Some(p) = &filter.project {
            wheres.push("b.project = ?".to_string());
            binds.push(Box::new(p.clone()));
        }
        if let Some(c) = &filter.cwd_prefix {
            wheres.push("b.cwd LIKE ? ESCAPE '\\'".to_string());
            binds.push(Box::new(format!("{}%", escape_like(c))));
        }
        if let Some(h) = &filter.host {
            wheres.push("b.host = ?".to_string());
            binds.push(Box::new(h.clone()));
        }
        if let Some(b) = &filter.branch {
            wheres.push("b.git_branch = ?".to_string());
            binds.push(Box::new(b.clone()));
        }
        if let Some(a) = &filter.agent {
            // A Block records which Thread it belongs to and nothing about the runtime;
            // the runtime is on every event that Thread produced. So the set of Threads a
            // runtime ran is the subquery, and `blocks_thread` and `events_runtime` are
            // the two indexes that make it cheap.
            //
            // `thread_id IS NOT NULL` inside is not redundant with the NULL semantics
            // outside. Without it the subquery yields a NULL row, and while `NULL IN (…)`
            // is still never true, the comparison then has to be evaluated against it for
            // every Block rather than against a set SQLite can probe.
            wheres.push(
                "b.thread_id IN (SELECT DISTINCT thread_id FROM events \
                 WHERE runtime_id = ? AND thread_id IS NOT NULL)"
                    .to_string(),
            );
            binds.push(Box::new(a.clone()));
        }
        if let Some(t) = &filter.thread_id {
            wheres.push("b.thread_id = ?".to_string());
            binds.push(Box::new(t.as_str().to_string()));
        }
        if let Some(p) = &filter.pane_id {
            wheres.push("b.pane_id = ?".to_string());
            binds.push(Box::new(p.as_str().to_string()));
        }
        if !filter.statuses.is_empty() {
            let holes = vec!["?"; filter.statuses.len()].join(", ");
            wheres.push(format!("b.status IN ({holes})"));
            for s in &filter.statuses {
                binds.push(Box::new(status_str(*s).to_string()));
            }
        }
        if filter.bookmarked_only {
            wheres.push("b.bookmarked = 1".to_string());
        }
        if filter.errors_only {
            // The count lives inside the `parsed` JSON rather than in a column of its
            // own, so this reads it out with SQLite's own JSON1 functions. No index: the
            // value is derived from the output at write time and a partial index over an
            // expression would have to be rebuilt whenever the parser's idea of an error
            // changed. This narrowing is only ever combined with a text query or another
            // filter, so what it scans is already a bounded set.
            wheres.push("json_extract(b.parsed, '$.error_count') > 0".to_string());
        }
        for tag in &filter.tags {
            // Tags are a JSON array; match the quoted element to avoid `api`
            // matching `api-tests`. That is `tag_filter_does_not_match_a_longer_tag` in
            // `lib.rs` — named here because the only tag test *in this file* asserts an
            // injection payload matches nothing, and a reader who finds that one first
            // concludes this clause is untried when it is not.
            wheres.push("b.tags LIKE ? ESCAPE '\\'".to_string());
            binds.push(Box::new(format!("%\"{}\"%", escape_like(tag))));
        }
        if let Some(since) = &filter.since {
            wheres.push("b.started_at >= ?".to_string());
            binds.push(Box::new(rfc3339(since)));
        }
        if let Some(until) = &filter.until {
            wheres.push("b.started_at <= ?".to_string());
            binds.push(Box::new(rfc3339(until)));
        }
        if let Some(cmd) = &filter.command_contains {
            wheres.push("b.command LIKE ? ESCAPE '\\'".to_string());
            binds.push(Box::new(format!("%{}%", escape_like(cmd))));
        }

        let where_clause = if wheres.is_empty() {
            String::new()
        } else {
            format!("WHERE {}", wheres.join(" AND "))
        };

        let order = match filter.sort {
            SortOrder::NewestFirst => "b.started_at DESC, b.rowid DESC",
            SortOrder::OldestFirst => "b.started_at ASC, b.rowid ASC",
            SortOrder::LongestFirst => "b.duration_ms DESC NULLS LAST",
        };

        // Slice the preview in SQL so a 256 KB blob never crosses into Rust for a
        // row the user is only scrolling past.
        //
        // The three interpolated pieces are all written above and none of them carries
        // a value: `where_clause` joins the literal predicates pushed onto `wheres`,
        // `order` is one of three arms of a match over `SortOrder`, and `PREVIEW_CHARS`
        // is a `usize` constant. Everything the caller supplied — including the LIKE
        // patterns and the FTS5 expression — went into `binds` and arrives as a
        // parameter. A filter field appended to this string instead would be the one
        // place in this file where a Block's own text could become SQL.
        let sql = format!(
            r#"
            SELECT b.id, b.pane_id, b.thread_id, b.command, b.cwd, b.host, b.project,
                   b.started_at, b.duration_ms, b.exit_code, b.status,
                   b.bookmarked, b.tags, b.note, b.output_total, b.output_truncated,
                   b.git_branch, b.parsed,
                   substr(CAST(b.output_inline AS TEXT), 1, {PREVIEW_CHARS}) AS preview
            FROM blocks b
            {where_clause}
            ORDER BY {order}
            LIMIT ? OFFSET ?
            "#
        );

        binds.push(Box::new(filter.limit as i64));
        binds.push(Box::new(filter.offset as i64));

        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map(
            params_from_iter(binds.iter().map(|b| b.as_ref())),
            row_to_summary,
        )?;

        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    /// One pane's newest Blocks, newest first, reading no output column: what was printed
    /// cannot be served from here, and cannot make the read fail either.
    ///
    /// Not what a shell set up inside the pane's own reported (#994), whose host has a space.
    pub fn pane_block_facts(&self, pane_id: &PaneId, limit: usize) -> Result<Vec<BlockFact>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT id, command, status, exit_code, started_at FROM blocks \
             WHERE pane_id = ?1 AND instr(host, ' ') = 0 \
             ORDER BY started_at DESC, rowid DESC LIMIT ?2",
        )?;
        let rows = stmt.query_map(params![pane_id.as_str(), limit as i64], |row| {
            Ok(BlockFact {
                id: BlockId::from_external(row.get::<_, String>(0)?),
                command: row.get(1)?,
                status: status_from(&row.get::<_, String>(2)?),
                exit_code: row.get(3)?,
                started_at: parse_ts(&row.get::<_, String>(4)?),
            })
        })?;
        rows.collect::<rusqlite::Result<Vec<_>>>()
            .map_err(StoreError::from)
    }

    pub fn count_blocks(&self) -> Result<u64> {
        let conn = self.conn.lock();
        let n: i64 = conn.query_row("SELECT COUNT(*) FROM blocks", [], |r| r.get(0))?;
        Ok(n as u64)
    }

    pub fn set_bookmark(&self, id: &BlockId, bookmarked: bool) -> Result<()> {
        let conn = self.conn.lock();
        conn.execute(
            "UPDATE blocks SET bookmarked = ?2 WHERE id = ?1",
            params![id.as_str(), bookmarked as i32],
        )?;
        Ok(())
    }

    pub fn set_tags(&self, id: &BlockId, tags: &[String]) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = conn.transaction()?;
        tx.execute(
            "UPDATE blocks SET tags = ?2 WHERE id = ?1",
            params![id.as_str(), serde_json::to_string(tags)?],
        )?;
        tx.execute(
            "UPDATE blocks_fts SET tags = ?2 WHERE block_id = ?1",
            params![id.as_str(), tags.join(" ")],
        )?;
        tx.commit()?;
        Ok(())
    }

    pub fn set_note(&self, id: &BlockId, note: Option<&str>) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = conn.transaction()?;
        tx.execute(
            "UPDATE blocks SET note = ?2 WHERE id = ?1",
            params![id.as_str(), note],
        )?;
        tx.execute(
            "UPDATE blocks_fts SET note = ?2 WHERE block_id = ?1",
            params![id.as_str(), note.unwrap_or("")],
        )?;
        tx.commit()?;
        Ok(())
    }

    /// Distinct tags in use, for filter chips and autocomplete.
    pub fn all_tags(&self) -> Result<Vec<String>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare("SELECT DISTINCT tags FROM blocks WHERE tags != '[]'")?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        let mut set = std::collections::BTreeSet::new();
        for r in rows {
            if let Ok(list) = serde_json::from_str::<Vec<String>>(&r?) {
                set.extend(list);
            }
        }
        Ok(set.into_iter().collect())
    }

    /// Distinct hosts Blocks were recorded on, most recently used first.
    ///
    /// Recency rather than alphabetical, unlike [`all_tags`](Self::all_tags): the
    /// question this filter answers is almost always "the machine I was on an hour
    /// ago", and a machine name is not something anyone scans a sorted list for.
    ///
    /// Empty names are skipped. The column is `NOT NULL`, but a Block recorded before
    /// OSC 7 had said anything carries `""` — and a filter offering an unnamed machine
    /// would be a control the user cannot act on.
    pub fn all_hosts(&self) -> Result<Vec<String>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT host FROM blocks WHERE host != '' GROUP BY host ORDER BY MAX(started_at) DESC",
        )?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        Ok(rows.collect::<rusqlite::Result<Vec<String>>>()?)
    }

    /// Distinct branches Blocks were recorded on, most recently used first.
    ///
    /// **From the Blocks, never from `git branch`.** The two answer different questions
    /// and only this one is the right one here: a branch that was merged and deleted last
    /// month still has every command anybody ran on it, and a vocabulary built from the
    /// live repository would hide exactly those. It would also be wrong in the other
    /// direction — a branch created five minutes ago and never worked in would be offered
    /// as a filter with nothing behind it.
    ///
    /// Recency for the same reason as [`all_hosts`](Self::all_hosts): the branch somebody
    /// filters by is nearly always one they were on recently, and nobody scans an
    /// alphabetical list of branch names.
    pub fn all_branches(&self) -> Result<Vec<String>> {
        let conn = self.conn.lock();
        // `git_branch` is nullable — a Block from a pane outside a repository, or one
        // whose shell hook reported nothing, has no branch — and an unnamed entry is a
        // control the user cannot act on.
        let mut stmt = conn.prepare(
            "SELECT git_branch FROM blocks WHERE git_branch IS NOT NULL AND git_branch != '' \
             GROUP BY git_branch ORDER BY MAX(started_at) DESC",
        )?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        Ok(rows.collect::<rusqlite::Result<Vec<String>>>()?)
    }

    /// Distinct agent runtimes that have produced events, most recently heard from first.
    ///
    /// From the event stream rather than from the runtime registry, which is the same
    /// argument [`all_hosts`](Self::all_hosts) makes about the SSH config: a runtime that
    /// is installed and configured but has never run is a filter with no answer behind
    /// it, and offering it would be upgrading a capability on the strength of
    /// configuration.
    ///
    /// Note that this vocabulary outlives what it describes in one direction only —
    /// retention prunes events by age, so a runtime nobody has used for longer than the
    /// window drops out of the list while the Blocks its Threads ran remain.
    pub fn all_agents(&self) -> Result<Vec<String>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT runtime_id FROM events WHERE runtime_id != '' \
             GROUP BY runtime_id ORDER BY MAX(ts) DESC",
        )?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        Ok(rows.collect::<rusqlite::Result<Vec<String>>>()?)
    }

    // ----------------------------------------------------------- annotations

    /// Attach a note to a range of lines in a Block's output.
    ///
    /// **Only a Block's output can carry one, and that is a decision rather than an
    /// omission.** What a line number needs, to still mean the same region tomorrow, is
    /// text that is never rewritten — which is exactly what `output_inline` and
    /// `output_spill` are: written once when the command ends, read back byte for byte
    /// afterwards. Live scrollback has nothing of the kind. `pane_scrollback` holds one
    /// serialised blob per run under a `pane_key` that is minted per process, and reflow
    /// re-wraps every row the moment the window changes width, so "line 12 of that pane"
    /// would point at different text after the next restore and would say nothing about
    /// it. An anchor that drifts silently is worse than a refusal that is written down,
    /// so this takes a [`BlockId`] and there is no pane-scoped counterpart.
    ///
    /// The range is not checked against the output's length. Doing that would mean
    /// reading the whole spill file — up to [`crate::model::DEFAULT_MAX_SPILL`] — and
    /// stripping it a second time to count lines the same way `block_output` does, and
    /// the two counts drifting apart is a worse failure than the one it would catch. The
    /// interface only offers lines that exist, and an annotation whose range runs past
    /// the end is still listed with its numbers rather than hidden.
    pub fn add_annotation(
        &self,
        block_id: &BlockId,
        first_line: u32,
        last_line: u32,
        text: &str,
    ) -> Result<Annotation> {
        let text = text.trim();
        if text.is_empty() {
            return Err(StoreError::Invalid(
                "An annotation needs something written on it.".to_string(),
            ));
        }
        if text.len() > MAX_ANNOTATION {
            return Err(StoreError::Invalid(format!(
                "That annotation is {} bytes and the limit is {}.",
                text.len(),
                MAX_ANNOTATION
            )));
        }
        // Numbered from 1 because that is what the reader is looking at. Line 0 is not a
        // line anybody can point to on screen.
        if first_line == 0 {
            return Err(StoreError::Invalid(
                "Lines are numbered from 1, so an annotation cannot start at line 0.".to_string(),
            ));
        }
        if last_line < first_line {
            return Err(StoreError::Invalid(format!(
                "An annotation over lines {first_line} to {last_line} ends before it starts."
            )));
        }

        let annotation = Annotation {
            id: format!("ann_{}", uuid::Uuid::new_v4().simple()),
            block_id: block_id.clone(),
            first_line,
            last_line,
            text: text.to_string(),
            created_at: tervin_core::now(),
        };

        let mut conn = self.conn.lock();
        // The foreign key would refuse this on its own, and it stays there because it is
        // what makes the cascade work. This lookup is for the sentence: "FOREIGN KEY
        // constraint failed" tells whoever just wrote the note nothing they can act on.
        let known = conn
            .query_row(
                "SELECT 1 FROM blocks WHERE id = ?1",
                params![block_id.as_str()],
                |_| Ok(()),
            )
            .optional()?
            .is_some();
        if !known {
            return Err(StoreError::Invalid(
                "That Block is not in the database, so there is no output to anchor a note to."
                    .to_string(),
            ));
        }

        // Both rows or neither. A note that was stored but not indexed is the failure this
        // whole table exists to fix, and it would be invisible until somebody searched for
        // a word they had written three weeks earlier and got nothing back.
        let tx = conn.transaction()?;
        tx.execute(
            "INSERT INTO block_annotations (id, block_id, first_line, last_line, text, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                annotation.id,
                block_id.as_str(),
                first_line,
                last_line,
                annotation.text,
                rfc3339(&annotation.created_at),
            ],
        )?;
        tx.execute(
            "INSERT INTO annotations_fts (annotation_id, block_id, text) VALUES (?1, ?2, ?3)",
            params![annotation.id, block_id.as_str(), annotation.text],
        )?;
        tx.commit()?;
        Ok(annotation)
    }

    /// Every annotation on a Block, in the order they appear in its output.
    ///
    /// Output order rather than newest first: these are read against the lines they
    /// point at, and a list that jumped up and down the output would have to be
    /// re-sorted by eye. Two notes on the same line keep the order they were written in.
    pub fn annotations_for(&self, block_id: &BlockId) -> Result<Vec<Annotation>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT id, block_id, first_line, last_line, text, created_at
             FROM block_annotations WHERE block_id = ?1
             ORDER BY first_line ASC, last_line ASC, created_at ASC",
        )?;
        let rows = stmt.query_map(params![block_id.as_str()], |r| {
            Ok(Annotation {
                id: r.get(0)?,
                block_id: BlockId::from_external(r.get::<_, String>(1)?),
                first_line: r.get::<_, i64>(2)?.max(0) as u32,
                last_line: r.get::<_, i64>(3)?.max(0) as u32,
                text: r.get(4)?,
                created_at: parse_ts(&r.get::<_, String>(5)?),
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    /// Forget one annotation. The Block and its output are untouched.
    ///
    /// The index goes with it in the same transaction: a note removed but left searchable
    /// would put its Block in a result for a word that is no longer written anywhere.
    pub fn remove_annotation(&self, id: &str) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = conn.transaction()?;
        tx.execute("DELETE FROM block_annotations WHERE id = ?1", params![id])?;
        tx.execute(
            "DELETE FROM annotations_fts WHERE annotation_id = ?1",
            params![id],
        )?;
        tx.commit()?;
        Ok(())
    }

    // ---------------------------------------------------------------- events

    /// Append an event, storing its raw payload separately.
    pub fn append_event(
        &self,
        event: &tervin_core::TervinEvent,
        raw_body: Option<&str>,
    ) -> Result<()> {
        self.noted(
            event.thread_id.as_ref(),
            self.insert_event_row(event, raw_body),
        )
    }

    fn insert_event_row(
        &self,
        event: &tervin_core::TervinEvent,
        raw_body: Option<&str>,
    ) -> Result<()> {
        let mut conn = self.conn.lock();
        self.not_forgotten(event.thread_id.as_ref())?;
        let tx = conn.transaction()?;

        if let (Some(raw), Some(body)) = (&event.raw, raw_body) {
            tx.execute(
                "INSERT OR REPLACE INTO raw_payloads (pointer, kind, body, redacted, byte_len) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![raw.pointer, raw.kind, body, raw.redacted as i32, raw.byte_len as i64],
            )?;
        }

        insert_event(&tx, event)?;

        // Index what was actually said, so it can be found later.
        if let Some(text) = searchable_text(&event.payload) {
            tx.execute(
                "INSERT INTO prompts_fts (event_id, thread_id, kind, text) VALUES (?1, ?2, ?3, ?4)",
                params![
                    event.id.as_str(),
                    event.thread_id.as_ref().map(|t| t.as_str()),
                    event.kind(),
                    text,
                ],
            )?;
        }

        tx.commit()?;
        Ok(())
    }

    /// Search prompts and agent replies.
    ///
    /// The question this answers is one nothing else can: a shell keeps command
    /// history, and no agent keeps a searchable record of what you asked it. Reasoning
    /// passages are excluded — see [`searchable_text`].
    pub fn search_prompts(&self, query: &str, limit: usize) -> Result<Vec<PromptHit>> {
        self.search_prompts_filtered(query, limit, &PromptFilter::default())
    }

    /// The same search, narrowed by what an event records about itself.
    ///
    /// Separate from [`search_prompts`](Self::search_prompts) rather than an extra
    /// argument on it, because the unnarrowed question is the one nearly every caller
    /// asks and a `&PromptFilter::default()` at four call sites would be noise around
    /// the one that means something.
    ///
    /// **Only the four fields an event actually carries.** There is no branch, host, tag
    /// or exit status here, and adding one by joining through something else would be
    /// inventing a fact about a prompt. What a filter cannot narrow is reported by the
    /// caller as a source that was not searched, rather than quietly ignored here.
    pub fn search_prompts_filtered(
        &self,
        query: &str,
        limit: usize,
        filter: &PromptFilter,
    ) -> Result<Vec<PromptHit>> {
        let mut wheres: Vec<&'static str> = Vec::new();
        let mut binds: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();

        // Tested on the *input*: `fts_query` deliberately returns an expression that
        // matches nothing for empty input, which is right for Blocks and wrong here. An
        // empty query means "the most recent", so it contributes no clause at all.
        if !query.trim().is_empty() {
            wheres.push("prompts_fts MATCH ?");
            binds.push(Box::new(fts_query(query)));
        }
        if let Some(agent) = &filter.agent {
            wheres.push("e.runtime_id = ?");
            binds.push(Box::new(agent.clone()));
        }
        if let Some(project) = &filter.project {
            wheres.push("e.project = ?");
            binds.push(Box::new(project.clone()));
        }
        if let Some(since) = &filter.since {
            wheres.push("e.ts >= ?");
            binds.push(Box::new(rfc3339(since)));
        }
        if let Some(until) = &filter.until {
            wheres.push("e.ts <= ?");
            binds.push(Box::new(rfc3339(until)));
        }

        let where_clause = if wheres.is_empty() {
            String::new()
        } else {
            format!("WHERE {}", wheres.join(" AND "))
        };
        // The same rule `query_blocks` states at length: the only thing interpolated into
        // this string is text written in this function. Every value the caller supplied —
        // the sanitised FTS5 expression included — arrives as a bound parameter, so a
        // runtime id or a project name can never become SQL.
        let sql = format!(
            r#"SELECT f.event_id, f.thread_id, f.kind, f.text, e.ts, e.runtime_id, e.project
               FROM prompts_fts f JOIN events e ON e.id = f.event_id
               {where_clause}
               ORDER BY e.ts DESC LIMIT ?"#
        );
        binds.push(Box::new(limit as i64));

        let conn = self.conn.lock();
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map(
            params_from_iter(binds.iter().map(|b| b.as_ref())),
            prompt_hit,
        )?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }

    /// Delete events, raw payloads, and prompt text older than `days`.
    ///
    /// Returns how many events went. Blocks are deliberately **not** pruned: a command
    /// and its output are small and are the thing people search for years later, while
    /// an agent transcript is large and stops being useful quickly. Treating them the
    /// same would either throw away the valuable half or keep the expensive one forever.
    pub fn prune_events(&self, days: u32) -> Result<usize> {
        self.prune_events_reporting(days, &[])
            .map(|(removed, _)| removed)
    }

    /// [`Self::prune_events`], sparing `held`, and the Threads whose rows it deleted.
    ///
    /// `held` is the Threads whose sessions the host still holds: their events and rows
    /// are left whole however old, because a window draws and stops a held session from
    /// its row (#355).
    ///
    /// Named inside the transaction that deletes them, because a caller asking afterwards
    /// which rows survived can be answered by a row a still-running pump has upserted again
    /// since: what has to be invalidated is what this prune deleted, not what is absent now.
    pub fn prune_events_reporting(
        &self,
        days: u32,
        held: &[ThreadId],
    ) -> Result<(usize, Vec<ThreadId>)> {
        let Some(cutoff) = days_ago(days) else {
            return Ok((0, Vec::new()));
        };
        let cutoff = rfc3339(&cutoff);
        let places = (2..held.len() + 2)
            .map(|i| format!("?{i}"))
            .collect::<Vec<_>>()
            .join(",");
        // An event with no Thread belongs to no held session, and `NOT IN` alone is NULL for it.
        let spared = format!("(thread_id IS NULL OR thread_id NOT IN ({places}))");
        let aged = format!("ts < ?1 AND {spared}");
        let binds: Vec<&str> = std::iter::once(cutoff.as_str())
            .chain(held.iter().map(|id| id.as_str()))
            .collect();
        let binds = || params_from_iter(binds.iter());

        let mut conn = self.conn.lock();

        // Ask whether there is anything to do before doing it.
        //
        // This runs on the main thread before the window exists, and its cost used to be
        // a function of how big `prompts_fts` is rather than of how much is old enough to
        // delete. The dominant statement below — `DELETE FROM prompts_fts WHERE event_id
        // IN (...)` — is a full `SCAN prompts_fts VIRTUAL TABLE`, because `event_id` is
        // UNINDEXED in the FTS table and no `WHERE` on it can be anything else. Measured
        // against a real profile: 11-19 ms at 2,235 events, 1.03 s at 36k, and **3.96 s
        // at 143k**, every one of those runs removing zero rows.
        //
        // Almost every launch is that case. Retention is in days and Tervin is opened
        // more than once a day, so the overwhelmingly common answer is "nothing has aged
        // out" — and this is an index seek on `events_ts` that stops at the first row,
        // against four statements that scan. It buys nothing on the launch that does have
        // something to delete, and that launch is the one where the work is real.
        let anything = conn
            .prepare_cached("SELECT 1 FROM events WHERE ts < ?1 LIMIT 1")?
            .exists(params![cutoff])?;
        if !anything {
            return Ok((0, Vec::new()));
        }

        let tx = conn.transaction()?;

        // Only these can lose their last event here. A sweep of every row with no events
        // also took a Thread persisted at launch before its first event, whose row a later
        // state change only updates and so never comes back (#355).
        let touched: Vec<String> = tx
            .prepare(&format!(
                "SELECT DISTINCT thread_id FROM events WHERE {aged} AND thread_id IS NOT NULL"
            ))?
            .query_map(binds(), |r| r.get(0))?
            .collect::<std::result::Result<_, _>>()?;

        // Raw payloads and the search index first: both are reached through `events`,
        // so deleting that first would orphan them permanently.
        tx.execute(
            &format!(
                "DELETE FROM raw_payloads WHERE pointer IN \
                 (SELECT raw_pointer FROM events WHERE {aged} AND raw_pointer IS NOT NULL)"
            ),
            binds(),
        )?;
        tx.execute(
            &format!(
                "DELETE FROM prompts_fts WHERE event_id IN (SELECT id FROM events WHERE {aged})"
            ),
            binds(),
        )?;
        let removed = tx.execute(&format!("DELETE FROM events WHERE {aged}"), binds())?;

        // A Thread with no remaining events is a title and nothing else.
        let mut threads = Vec::new();
        for id in touched {
            let gone = tx.execute(
                "DELETE FROM threads WHERE id = ?1 \
                 AND NOT EXISTS (SELECT 1 FROM events WHERE thread_id = ?1)",
                params![id],
            )?;
            if gone > 0 {
                threads.push(ThreadId::from(id));
            }
        }

        tx.commit()?;
        Ok((removed, threads))
    }

    /// A Thread's timeline in insertion order.
    pub fn thread_events(
        &self,
        thread_id: &ThreadId,
        limit: usize,
    ) -> Result<Vec<tervin_core::TervinEvent>> {
        self.thread_events_read(thread_id, limit)
            .map(|(events, _)| events)
    }

    /// A bounded Thread timeline and the number of stored rows inspected.
    ///
    /// An unreadable row still consumes the SQL limit. Counting only decoded events
    /// would let a caller report a partial page as the Thread's complete history.
    pub fn thread_events_read(
        &self,
        thread_id: &ThreadId,
        limit: usize,
    ) -> Result<(Vec<tervin_core::TervinEvent>, usize)> {
        let conn = self.conn.lock();
        read_thread_events(&conn, thread_id, limit)
    }

    /// [`Self::thread_events_read`], and how many events the Thread has stored, from one hold
    /// of the connection, so the count and the page describe the same instant. A packet built
    /// from them can then name exactly what it left out of the record as it stood when it was
    /// read; anything recorded later is after the packet, not missing from it.
    pub fn thread_events_counted(
        &self,
        thread_id: &ThreadId,
        limit: usize,
    ) -> Result<(Vec<tervin_core::TervinEvent>, usize, usize)> {
        let conn = self.conn.lock();
        let (events, rows_read) = read_thread_events(&conn, thread_id, limit)?;
        let stored: i64 = conn.query_row(
            "SELECT COUNT(*) FROM events WHERE thread_id = ?1",
            params![thread_id.as_str()],
            |r| r.get(0),
        )?;
        Ok((events, rows_read, stored as usize))
    }

    /// A Thread as a window opens it: its newest `limit` events whole, and of the older ones
    /// every kind not in `may_omit`, oldest first, with a count of what is not there (spec 037
    /// US9).
    ///
    /// Heartbeats neither count nor are counted: the first and the newest of each are what a
    /// live Thread keeps, and a reasoning count restated several times a second would otherwise
    /// be most of the newest `limit`.
    ///
    /// Three events stay whatever their kind, because a view reads them: the oldest one stored,
    /// which is when the Thread began; the newest thing the agent said; and one just before a
    /// `file.read`, which tells a read that happened from one that was only asked for.
    pub fn thread_page(
        &self,
        thread_id: &ThreadId,
        limit: usize,
        may_omit: &[String],
    ) -> Result<ThreadPage> {
        let conn = self.conn.lock();
        // One snapshot: another process can append between two statements, and the count has to
        // be of the record the rows came from.
        let tx = conn.unchecked_transaction()?;
        let thread = thread_id.as_str();
        let first: i64 = tx
            .query_row(
                &format!(
                    "SELECT MIN(rowid) FROM (SELECT rowid FROM events
                     WHERE thread_id = ?1 AND kind NOT IN {HEARTBEATS} ORDER BY rowid DESC LIMIT ?2)"
                ),
                params![thread, limit.max(1) as i64],
                |r| r.get::<_, Option<i64>>(0),
            )?
            .unwrap_or(0);
        // The newest of the older calls and reads that has to go, where there are too many.
        let too_old: Option<i64> = tx
            .query_row(
                &format!(
                    "SELECT rowid FROM events WHERE thread_id = ?1 AND rowid < ?2 AND kind IN {CALLS}
                     ORDER BY rowid DESC LIMIT 1 OFFSET ?3"
                ),
                params![thread, first, MOST_OLDER_CALLS as i64],
                |r| r.get(0),
            )
            .optional()?;
        let rows = page_rows(
            &tx,
            &format!(
                "e.thread_id = ?1
                 AND (e.kind NOT IN {HEARTBEATS} OR e.rowid IN (
                   SELECT MIN(rowid) FROM events WHERE thread_id = ?1 AND kind IN {HEARTBEATS} GROUP BY {BEAT}
                   UNION ALL
                   SELECT MAX(rowid) FROM events WHERE thread_id = ?1 AND kind IN {HEARTBEATS} GROUP BY {BEAT}))
                 AND (e.rowid >= ?2
                   OR (e.kind IN {CALLS} AND e.rowid > ?4)
                   OR (e.kind NOT IN {CALLS} AND e.kind NOT IN (SELECT value FROM json_each(?3)))
                   OR e.rowid = (SELECT MIN(rowid) FROM events WHERE thread_id = ?1 AND kind NOT IN {HEARTBEATS})
                   OR e.rowid = (SELECT MAX(rowid) FROM events WHERE thread_id = ?1 AND kind = 'agent.message'
                       AND CASE WHEN json_valid(payload)
                         THEN COALESCE(json_extract(payload, '$.is_reasoning'), 0) = 0 END)
                   OR (e.kind NOT IN {CALLS} AND (SELECT n.kind FROM events n WHERE n.thread_id = ?1 AND n.rowid > e.rowid
                       ORDER BY n.rowid LIMIT 1) = 'file.read'))
                 ORDER BY e.rowid"
            ),
            params![thread, first, serde_json::to_string(may_omit)?, too_old.unwrap_or(0)],
        )?;

        let shown = |row: &PageRow| {
            row.event
                .as_ref()
                .is_some_and(|event| !event.kind().ends_with(".progress"))
        };
        // Where what is older begins: the oldest event of the newest ones the window will hold,
        // or the oldest row of them where none of those can be read.
        let newest = || rows.iter().filter(|row| row.rowid >= first);
        let edge = newest().find(|row| shown(row)).or_else(|| newest().next());
        let edge_rowid = edge.map_or(first, |row| row.rowid);
        let edge_id = edge.map(|row| row.id.clone());
        let older: i64 = tx.query_row(
            &format!(
                "SELECT COUNT(*) FROM events
                 WHERE thread_id = ?1 AND rowid < ?2 AND kind NOT IN {HEARTBEATS}"
            ),
            params![thread, edge_rowid],
            |r| r.get(0),
        )?;
        let kept = rows
            .iter()
            .filter(|row| row.rowid < edge_rowid && shown(row))
            .count();
        let omitted = older as usize - kept;
        Ok(ThreadPage {
            omitted,
            cut: too_old.is_some(),
            // One that is older than the edge is among the omitted until its page is asked for.
            unreadable: newest()
                .filter(|row| row.rowid >= edge_rowid && row.event.is_none())
                .count(),
            before: edge_id.filter(|_| omitted > 0),
            events: rows.into_iter().filter_map(|row| row.event).collect(),
        })
    }

    /// The `limit` events of a Thread just older than `before`, oldest first and with none left
    /// out between them but heartbeats, which no timeline draws.
    pub fn thread_page_before(
        &self,
        thread_id: &ThreadId,
        before: &str,
        limit: usize,
    ) -> Result<ThreadPage> {
        let conn = self.conn.lock();
        let tx = conn.unchecked_transaction()?;
        let edge: Option<i64> = tx
            .query_row(
                "SELECT rowid FROM events WHERE id = ?1 AND thread_id = ?2",
                params![before, thread_id.as_str()],
                |r| r.get(0),
            )
            .optional()?;
        let Some(edge) = edge else {
            // Pruned or forgotten since: everything older went first, or with it.
            return Err(StoreError::Invalid(
                "Those earlier events are no longer stored.".to_string(),
            ));
        };
        let limit = limit.max(1);
        let mut rows = page_rows(
            &tx,
            &format!(
                "e.thread_id = ?1 AND e.rowid < ?2 AND e.kind NOT IN {HEARTBEATS}
                 ORDER BY e.rowid DESC LIMIT ?3"
            ),
            params![thread_id.as_str(), edge, limit as i64 + 1],
        )?;
        let more = rows.len() > limit;
        rows.truncate(limit);
        rows.reverse();
        Ok(ThreadPage {
            omitted: 0,
            cut: false,
            unreadable: rows.iter().filter(|row| row.event.is_none()).count(),
            // The oldest row read, readable or not, so a page nobody can read is not a wall.
            before: rows.first().filter(|_| more).map(|row| row.id.clone()),
            events: rows.into_iter().filter_map(|row| row.event).collect(),
        })
    }

    /// A Thread's events from its newest of `kind` on, in insertion order, at most `limit`.
    ///
    /// For a question about a Thread's latest something, its plan above all. Searching the
    /// oldest `limit` events backwards answered from an older one in a Thread longer than
    /// the limit (#211). Empty when the Thread has none of that kind.
    pub fn thread_events_from_newest(
        &self,
        thread_id: &ThreadId,
        kind: &str,
        limit: usize,
    ) -> Result<Vec<tervin_core::TervinEvent>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            r#"SELECT id, thread_id, ts, runtime_id, summary, project, cwd, payload, links, raw_pointer
               FROM events WHERE thread_id = ?1 AND rowid >=
                 (SELECT MAX(rowid) FROM events WHERE thread_id = ?1 AND kind = ?2)
               ORDER BY rowid ASC LIMIT ?3"#,
        )?;
        let rows = stmt.query_map(params![thread_id.as_str(), kind, limit as i64], |row| {
            Ok(row_to_event(row))
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.extend(row?);
        }
        Ok(out)
    }

    /// What a Thread was asked, answered and closed since the last prompt sent to it, in insertion
    /// order: a question of an earlier turn went with that turn.
    pub fn question_events(&self, thread_id: &ThreadId) -> Result<Vec<tervin_core::TervinEvent>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            r#"SELECT id, thread_id, ts, runtime_id, summary, project, cwd, payload, links, raw_pointer
               FROM events WHERE thread_id = ?1
                 AND kind IN ('question.asked', 'question.answered', 'question.closed')
                 AND rowid > COALESCE((SELECT MAX(rowid) FROM events
                                       WHERE thread_id = ?1 AND kind = 'user.prompted'), 0)
               ORDER BY rowid ASC"#,
        )?;
        let rows = stmt.query_map(params![thread_id.as_str()], |row| Ok(row_to_event(row)))?;
        let mut out = Vec::new();
        for row in rows {
            out.extend(row?);
        }
        Ok(out)
    }

    /// What a Thread's agent said last: not its reasoning, and not a subagent's words.
    pub fn newest_report(&self, thread: &ThreadId) -> Result<Option<String>> {
        let conn = self.conn.lock();
        Ok(conn
            .query_row(
                "SELECT json_extract(payload, '$.text') FROM events
                  WHERE thread_id = ?1 AND kind = 'agent.message' AND json_valid(payload)
                    AND COALESCE(json_extract(payload, '$.is_reasoning'), 0) = 0
                    AND json_extract(payload, '$.parent_tool_use_id') IS NULL
                  ORDER BY rowid DESC LIMIT 1",
                params![thread.as_str()],
                |row| row.get::<_, Option<String>>(0),
            )
            .optional()?
            .flatten()
            .filter(|text| !text.trim().is_empty()))
    }

    /// The answer of the newest turn a Thread's agent finished, or `None` while there is none.
    ///
    /// The words an ending carries itself, or what the agent last said in that turn: not its
    /// reasoning, not a subagent's, and never part of a later turn that was stopped or failed.
    /// Muse ends a turn by going idle, and writes one message as many: what it said since its last
    /// tool is joined. `stopped` is the summary of the `thread.completed` one runtime also writes
    /// for a turn a person interrupted, which is not an answer. At most `max` characters.
    pub fn finished_reply(
        &self,
        thread: &ThreadId,
        stopped: &str,
        max: usize,
    ) -> Result<Option<String>> {
        let conn = self.conn.lock();
        let said = |text: Option<String>| text.filter(|text| !text.trim().is_empty());
        let ending = conn
            .query_row(
                "SELECT rowid, substr(json_extract(payload, '$.result'), 1, ?3) FROM events
                  WHERE thread_id = ?1 AND json_valid(payload) AND (
                    (kind = 'thread.completed' AND summary <> ?2) OR
                    (kind = 'thread.state' AND json_extract(payload, '$.state') = 'idle'))
                  ORDER BY rowid DESC LIMIT 1",
                params![thread.as_str(), stopped, max as i64],
                |row| Ok((row.get::<_, i64>(0)?, row.get::<_, Option<String>>(1)?)),
            )
            .optional()?;
        let Some((ending, result)) = ending else {
            return Ok(None);
        };
        if let Some(result) = said(result) {
            return Ok(Some(result));
        }
        let mut stmt = conn.prepare(
            "WITH turn AS (SELECT rowid AS at, kind, payload, runtime_id FROM events
               WHERE thread_id = ?1 AND rowid < ?2 AND rowid > COALESCE((
                 SELECT MAX(rowid) FROM events WHERE thread_id = ?1 AND rowid < ?2 AND (
                   kind IN ('user.prompted', 'thread.completed', 'thread.failed') OR
                   (kind = 'thread.state' AND json_valid(payload)
                     AND json_extract(payload, '$.state') = 'interrupted'))), 0))
             SELECT runtime_id = 'muse', substr(json_extract(payload, '$.text'), 1, ?3) FROM turn
              WHERE kind = 'agent.message' AND json_valid(payload)
                AND COALESCE(json_extract(payload, '$.is_reasoning'), 0) = 0
                AND json_extract(payload, '$.parent_tool_use_id') IS NULL
                AND (runtime_id <> 'muse' OR at > COALESCE((SELECT MAX(at) FROM turn
                  WHERE kind LIKE 'tool.%' OR kind LIKE 'command.%'
                    OR (kind = 'agent.message' AND json_valid(payload)
                      AND json_extract(payload, '$.is_reasoning') = 1)), 0))
              ORDER BY at DESC",
        )?;
        let mut rows = stmt.query(params![thread.as_str(), ending, max as i64])?;
        let (mut parts, mut held) = (Vec::new(), 0);
        while let Some(row) = rows.next()? {
            let part = row.get::<_, Option<String>>(1)?.unwrap_or_default();
            held += part.len();
            parts.push(part);
            // Past the bound the caller reads none of it, so the rest need not be fetched.
            if !row.get::<_, bool>(0)? || held > max {
                break;
            }
        }
        parts.reverse();
        Ok(said(Some(parts.concat())))
    }

    /// A Thread's newest event of any of `kinds`; `None` where it has none, or cannot be read.
    pub fn newest_thread_event(
        &self,
        thread: &ThreadId,
        kinds: &[&str],
    ) -> Result<Option<tervin_core::TervinEvent>> {
        let conn = self.conn.lock();
        Ok(conn
            .query_row(
                "SELECT id, thread_id, ts, runtime_id, summary, project, cwd, payload, links, raw_pointer
                   FROM events WHERE thread_id = ?1
                    AND kind IN (SELECT value FROM json_each(?2))
                  ORDER BY rowid DESC LIMIT 1",
                params![thread.as_str(), serde_json::json!(kinds).to_string()],
                |row| Ok(row_to_event(row)),
            )
            .optional()?
            .flatten())
    }

    /// The prompts of a Thread its handoff receipts name, wherever in the timeline a receipt is:
    /// a page of events can hold the prompt and end before it.
    pub fn handed_over_prompts(
        &self,
        thread: &ThreadId,
    ) -> Result<std::collections::HashSet<String>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT json_extract(payload, '$.prompt_event_id') FROM events
              WHERE thread_id = ?1 AND kind = 'handoff.received' AND json_valid(payload)",
        )?;
        let rows = stmt.query_map(params![thread.as_str()], |row| row.get(0))?;
        Ok(rows
            .collect::<rusqlite::Result<Vec<Option<String>>>>()?
            .into_iter()
            .flatten()
            .collect())
    }

    /// Which Thread changed which file, newest first.
    ///
    /// `patch.applied` and `file.changed` are the only two events that say a file's
    /// contents changed, so they are the whole of what attribution can be built from.
    /// A change made any other way — an agent rewriting a file through a shell tool, a
    /// Tier 3 pane Tervin can only watch — produces neither, and is therefore absent
    /// from this list rather than assigned to whichever Thread happened to be running.
    /// Guessing an author is the quiet lie; saying nothing is the honest answer.
    ///
    /// Ordered on `ts` because that is what an interface shows, with `rowid` breaking
    /// ties: two events recorded in the same millisecond are otherwise unordered, and
    /// "newest" would then be whichever SQLite felt like returning first.
    ///
    /// `limit` bounds the events read, not the claims returned — one `patch.applied`
    /// for a ten-file edit is a single row and ten entries.
    pub fn file_attributions(&self, limit: usize) -> Result<Vec<FileAttribution>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            r#"SELECT thread_id, runtime_id, cwd, ts, payload
               FROM events
               WHERE kind IN ('patch.applied', 'file.changed') AND thread_id IS NOT NULL
               ORDER BY ts DESC, rowid DESC LIMIT ?1"#,
        )?;
        let rows = stmt.query_map(params![limit as i64], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, Option<String>>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, String>(4)?,
            ))
        })?;

        // Decoded here rather than with `json_extract`, because `patch.applied` carries
        // an array of files: one row is one claim per file in it, and SQL would have to
        // unnest the array to say that.
        let mut out = Vec::new();
        for row in rows {
            let (thread_id, runtime_id, cwd, ts, payload) = row?;
            let Ok(payload) = serde_json::from_str::<tervin_core::EventPayload>(&payload) else {
                // A payload this build cannot parse was written by a newer one. The
                // event itself is still in the timeline with its raw body; what is not
                // done here is inventing a path for it.
                continue;
            };
            let changes = match payload {
                tervin_core::EventPayload::PatchApplied { files, .. } => files,
                tervin_core::EventPayload::FileChanged { change } => vec![change],
                // The `kind` filter above selects exactly those two. Anything else here
                // means a wire name and its variant have drifted apart.
                _ => continue,
            };
            for change in changes {
                out.push(FileAttribution {
                    path: change.path,
                    thread_id: thread_id.clone(),
                    runtime_id: runtime_id.clone(),
                    cwd: cwd.clone(),
                    ts: ts.clone(),
                });
            }
        }
        Ok(out)
    }

    /// What each runtime has sent that no adapter could classify, counted.
    ///
    /// Counted in SQL rather than over the Threads a session happens to have loaded.
    /// "Per runtime" is a claim about everything this machine has recorded, and the
    /// store is the only thing that has seen all of it — counting the in-memory
    /// Threads would report a number that shrinks when the app restarts, which reads
    /// as a blind spot closing rather than as a window narrowing.
    ///
    /// Each row carries its newest example as well as the number, because a count on
    /// its own says only that a blind spot exists. `raw_pointer` is what makes it
    /// answerable: the adapter stashed what the runtime actually said, and
    /// [`Store::raw_payload`] hands it back.
    ///
    /// A runtime with nothing unclassified produces no row. Drawing "0" for every
    /// installed runtime would claim Tervin has looked at everything each of them
    /// sends, which it only knows for the ones that have sent something.
    ///
    /// Newest is `max(rowid)` rather than `max(ts)`: `ts` is RFC3339 text and two
    /// runtimes need not agree on a UTC offset, so comparing it as a string can order
    /// events by their timezone. Insertion order is what "most recently recorded"
    /// means here, and it is what the rowid is.
    pub fn unclassified_counts(&self) -> Result<Vec<UnclassifiedRuntime>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            // The newest example is joined back in by rowid rather than taken as a bare
            // column beside the aggregate. SQLite would allow the latter next to a
            // single `max()`, but that is a dialect quirk, and this query would then
            // change meaning if a second aggregate were ever added to it.
            r#"SELECT e.runtime_id, g.n, e.summary, e.ts, e.raw_pointer, r.redacted
               FROM (SELECT runtime_id, count(*) AS n, max(rowid) AS newest
                     FROM events WHERE kind = 'runtime.unclassified'
                     GROUP BY runtime_id) AS g
               JOIN events AS e ON e.rowid = g.newest
               LEFT JOIN raw_payloads AS r ON r.pointer = e.raw_pointer
               ORDER BY g.n DESC, e.runtime_id ASC"#,
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(UnclassifiedRuntime {
                runtime_id: row.get(0)?,
                // SQLite counts in `i64` and this side of the boundary counts in
                // `u64`. `count(*)` is never negative, so the floor is only there so a
                // dialect that surprised us would send a zero rather than wrap into
                // eighteen quintillion unclassified messages.
                count: row.get::<_, i64>(1)?.max(0) as u64,
                newest_summary: row.get(2)?,
                newest_ts: row.get(3)?,
                raw_pointer: row.get(4)?,
                // NULL here is the outer join finding no body, which is a different
                // answer from `false`: "nothing was stored" rather than "stored
                // whole". Only the second is safe to show as the runtime's own words.
                raw_redacted: row.get::<_, Option<i64>>(5)?.map(|v| v != 0),
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    /// The stored raw payload behind an event, for the "show raw" affordance.
    pub fn raw_payload(&self, pointer: &str) -> Result<Option<String>> {
        let conn = self.conn.lock();
        conn.query_row(
            "SELECT body FROM raw_payloads WHERE pointer = ?1",
            params![pointer],
            |r| r.get(0),
        )
        .optional()
        .map_err(StoreError::from)
    }

    // --------------------------------------------------------------- threads

    pub fn upsert_thread(&self, thread: &tervin_core::thread::Thread) -> Result<()> {
        let conn = self.conn.lock();
        self.not_forgotten(Some(&thread.id))?;
        conn.execute(
            "INSERT OR REPLACE INTO threads (id, updated_at, state, json, resume_id) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                thread.id.as_str(),
                rfc3339(&thread.updated_at),
                serde_json::to_string(&thread.state)?,
                serde_json::to_string(thread)?,
                thread.resume_id.as_deref(),
            ],
        )?;
        Ok(())
    }

    /// Whether the Thread row exists, independently of whether its JSON is readable.
    ///
    /// A trace's missing-history notice must not turn malformed JSON into a claim
    /// that the Thread row is gone.
    pub fn thread_exists(&self, id: &ThreadId) -> Result<bool> {
        let conn = self.conn.lock();
        Ok(conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM threads WHERE id = ?1)",
            params![id.as_str()],
            |row| row.get(0),
        )?)
    }

    /// Find a Thread by the handle its runtime uses to resume it.
    ///
    /// This is what stops a restart of Tervin, or `claude --resume`, from creating a
    /// second Thread for a conversation that already has one.
    pub fn thread_by_resume_id(
        &self,
        resume_id: &str,
    ) -> Result<Option<tervin_core::thread::Thread>> {
        if resume_id.is_empty() {
            return Ok(None);
        }
        let conn = self.conn.lock();
        let json: Option<String> = conn
            .query_row(
                // Newest wins: an id could in principle have been reused.
                "SELECT json FROM threads WHERE resume_id = ?1 ORDER BY updated_at DESC LIMIT 1",
                params![resume_id],
                |r| r.get(0),
            )
            .optional()?;
        Ok(json.and_then(|j| serde_json::from_str(&j).ok()))
    }

    /// Every Thread that ran this session, oldest first, whether it is the one the Thread is on
    /// now or an earlier one its runtime reported and moved on from: the runtime still opens
    /// both. A UUID is matched however it is asked for, since a runtime reads any form of one.
    ///
    /// An unreadable row is an error rather than left out: the caller asks what the session was
    /// restricted to, and an absence would answer "nothing".
    pub fn threads_of_session(&self, resume_id: &str) -> Result<Vec<tervin_core::thread::Thread>> {
        let issued = uuid::Uuid::try_parse(resume_id)
            .map(|u| u.hyphenated().to_string())
            .unwrap_or_else(|_| resume_id.to_string());
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT json FROM threads WHERE resume_id IN (?1, ?2) OR id IN \
             (SELECT thread_id FROM events WHERE kind = 'thread.started' \
              AND json_extract(payload, '$.resume_id') IN (?1, ?2)) \
             ORDER BY updated_at",
        )?;
        let rows = stmt.query_map(params![resume_id, issued], |r| r.get::<_, String>(0))?;
        rows.map(|row| Ok(serde_json::from_str(&row?)?)).collect()
    }

    pub fn list_threads(&self, limit: usize) -> Result<Vec<tervin_core::thread::Thread>> {
        let conn = self.conn.lock();
        let mut stmt =
            conn.prepare("SELECT json FROM threads ORDER BY updated_at DESC LIMIT ?1")?;
        let rows = stmt.query_map(params![limit as i64], |r| r.get::<_, String>(0))?;
        let mut out = Vec::new();
        for r in rows {
            if let Ok(t) = serde_json::from_str(&r?) {
                out.push(t);
            }
        }
        Ok(out)
    }

    /// Every stored Thread with what its agent reported using, oldest event first, and how many
    /// Thread rows could not be read (#914).
    ///
    /// Read through a connection of its own: this is the whole history, and an approval's audit
    /// write waits on `conn` against a deadline.
    pub fn usage_records(&self) -> Result<(Vec<ThreadUsage>, usize)> {
        let path = self.conn.lock().path().map(std::path::PathBuf::from);
        let path = path.unwrap_or_default();
        let mut conn =
            Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        conn.busy_timeout(std::time::Duration::from_secs(5))?;
        // One snapshot: a Thread written between two statements would be half here.
        let tx = conn.transaction()?;
        let mut threads: Vec<ThreadUsage> = Vec::new();
        let mut at = std::collections::HashMap::new();
        let mut unreadable = 0;
        {
            let mut stmt = tx.prepare("SELECT json FROM threads ORDER BY updated_at DESC")?;
            let mut rows = stmt.query([])?;
            while let Some(row) = rows.next()? {
                match serde_json::from_str::<tervin_core::thread::Thread>(&row.get::<_, String>(0)?)
                {
                    Ok(thread) => {
                        at.insert(thread.id.to_string(), threads.len());
                        threads.push(ThreadUsage {
                            thread,
                            tasks: Vec::new(),
                            entries: Vec::new(),
                            from_the_start: false,
                        });
                    }
                    Err(_) => unreadable += 1,
                }
            }
            let mut stmt = tx.prepare(
                "SELECT thread_id, payload FROM events
                  WHERE kind IN ('cost.updated', 'thread.started', 'thread.failed')
                    AND thread_id IS NOT NULL ORDER BY rowid",
            )?;
            let mut rows = stmt.query([])?;
            while let Some(row) = rows.next()? {
                if let Some(&i) = at.get(&row.get::<_, String>(0)?) {
                    use tervin_core::EventPayload as P;
                    let entry = match serde_json::from_str(&row.get::<_, String>(1)?) {
                        Ok(P::CostUpdated { snapshot }) => UsageEntry::Report(snapshot),
                        Ok(P::ThreadStarted { resume_id, .. }) => UsageEntry::Started(resume_id),
                        Ok(P::ThreadFailed { .. }) => UsageEntry::Failed,
                        _ => UsageEntry::Unreadable,
                    };
                    threads[i].entries.push(entry);
                }
            }
            // The launch's own Run names its Task for good; the Thread's launch record goes when
            // it is stopped.
            let mut stmt = tx.prepare(
                "SELECT DISTINCT thread_id, task_id FROM runs
                  WHERE thread_id IS NOT NULL AND task_id IS NOT NULL",
            )?;
            let mut rows = stmt.query([])?;
            while let Some(row) = rows.next()? {
                if let Some(&i) = at.get(&row.get::<_, String>(0)?) {
                    let task = tervin_core::TaskId::from_external(row.get::<_, String>(1)?);
                    threads[i].tasks.push(task);
                }
            }
            let mut first =
                tx.prepare("SELECT kind FROM events WHERE thread_id = ?1 ORDER BY rowid LIMIT 1")?;
            for usage in &mut threads {
                let id = usage.thread.id.as_str();
                let kind: Option<String> = first.query_row([id], |r| r.get(0)).optional()?;
                usage.from_the_start = kind.as_deref() == Some("thread.started");
            }
        }
        tx.commit()?;
        Ok((threads, unreadable))
    }

    /// Which of these Threads ever proposed a plan.
    ///
    /// Asked as one question rather than per row: the Deck draws sixty of them and sixty
    /// round trips to answer "is there a plan" would be sixty for a link. `events_thread`
    /// indexes the column this filters on, and `kind` is indexed too.
    ///
    /// A set rather than a flag on the Thread, because it is a fact about the *events*
    /// and the Thread row is written by a different path — putting it there would give
    /// two places to disagree about whether a plan exists.
    pub fn threads_with_plans(
        &self,
        ids: &[ThreadId],
    ) -> Result<std::collections::HashSet<String>> {
        if ids.is_empty() {
            return Ok(std::collections::HashSet::new());
        }
        let conn = self.conn.lock();
        let places = std::iter::repeat_n("?", ids.len())
            .collect::<Vec<_>>()
            .join(",");
        let mut stmt = conn.prepare(&format!(
            "SELECT DISTINCT thread_id FROM events \
             WHERE kind = 'plan.proposed' AND thread_id IN ({places})"
        ))?;
        let params = rusqlite::params_from_iter(ids.iter().map(|id| id.as_str()));
        let rows = stmt.query_map(params, |r| r.get::<_, String>(0))?;
        let mut out = std::collections::HashSet::new();
        for row in rows {
            out.insert(row?);
        }
        Ok(out)
    }

    /// Record that a Thread has moved to a new state.
    ///
    /// The row is written once by `thread_start` and was never written again, so every
    /// Thread on disk said `starting` however far it got — and a window that read them
    /// back listed nine finished agents as working. `announces_state` already decides
    /// what the new state is for the event stream; this is the same answer reaching the
    /// table the Deck is rebuilt from.
    ///
    /// `json_set` rather than read-modify-write: the row is one JSON blob written by
    /// several paths, and a full round trip through this process would drop any field a
    /// concurrent writer had just added. `updated_at` moves with it, because that is
    /// what `list_threads` orders by and a state change is the Thread being touched.
    pub fn set_thread_state(&self, id: &ThreadId, state: tervin_core::ThreadState) -> Result<()> {
        // Through serde rather than a `Display`, so the string written here is the one
        // `serde_json::from_str` will read back into the enum.
        let encoded = serde_json::to_value(state)?;
        let Some(name) = encoded.as_str() else {
            return Ok(());
        };
        let now = rfc3339(&tervin_core::now());
        let conn = self.conn.lock();
        conn.execute(
            "UPDATE threads SET json = json_set(json, '$.state', ?2, '$.updated_at', ?3), \
             updated_at = ?3 WHERE id = ?1",
            params![id.as_str(), name, now],
        )?;
        Ok(())
    }

    /// Record the session id a Thread's runtime reported, in the row and its indexed column.
    ///
    /// One field, in place: a whole-row write from a reader that loaded the row earlier would
    /// put back whatever was cleared since.
    pub fn set_thread_resume_id(&self, id: &ThreadId, resume_id: &str) -> Result<()> {
        let conn = self.conn.lock();
        conn.execute(
            "UPDATE threads SET json = json_set(json, '$.resume_id', ?2), resume_id = ?2 \
             WHERE id = ?1",
            params![id.as_str(), resume_id],
        )?;
        Ok(())
    }

    /// Set or clear how a Thread was launched, in place, for [`Self::set_thread_resume_id`]'s
    /// reason.
    pub fn set_thread_launch(
        &self,
        id: &ThreadId,
        launch: Option<&tervin_core::thread::LaunchRecord>,
    ) -> Result<()> {
        let conn = self.conn.lock();
        match launch {
            Some(launch) => conn.execute(
                "UPDATE threads SET json = json_set(json, '$.launch', json(?2)) WHERE id = ?1",
                params![id.as_str(), serde_json::to_string(launch)?],
            )?,
            None => conn.execute(
                "UPDATE threads SET json = json_remove(json, '$.launch') WHERE id = ?1",
                params![id.as_str()],
            )?,
        };
        Ok(())
    }

    /// The mode a launched Thread's adapter accepted, written into its launch record if it
    /// still has one. A Thread with none (stopped, or never launched by Tervin) gains none.
    pub fn set_thread_launch_mode(&self, id: &ThreadId, mode: &str) -> Result<()> {
        let conn = self.conn.lock();
        conn.execute(
            "UPDATE threads SET json = json_set(json, '$.launch.permission_mode', ?2) \
             WHERE id = ?1 AND json_type(json, '$.launch') = 'object'",
            params![id.as_str(), mode],
        )?;
        Ok(())
    }

    /// Rename a Thread in place. `false` when there is no such row.
    pub fn set_thread_title(&self, id: &ThreadId, title: &str) -> Result<bool> {
        let conn = self.conn.lock();
        let changed = conn.execute(
            "UPDATE threads SET json = json_set(json, '$.task_title', ?2) WHERE id = ?1",
            params![id.as_str(), title],
        )?;
        Ok(changed > 0)
    }

    /// Forget one Thread: its row, its events, and everything they reached through.
    ///
    /// The same order `prune_events` uses and for the same reason — raw payloads and the
    /// search index are reached *through* `events`, so deleting that first would orphan
    /// them permanently. Blocks are deliberately not touched: a command an agent ran is
    /// the same kind of thing as one you ran, and forgetting the conversation is not a
    /// reason to lose the command history it produced.
    pub fn forget_thread(&self, id: &ThreadId) -> Result<usize> {
        let mut conn = self.conn.lock();
        let tx = conn.transaction()?;
        tx.execute(
            "DELETE FROM raw_payloads WHERE pointer IN \
             (SELECT raw_pointer FROM events WHERE thread_id = ?1 AND raw_pointer IS NOT NULL)",
            params![id.as_str()],
        )?;
        tx.execute(
            "DELETE FROM prompts_fts WHERE event_id IN (SELECT id FROM events WHERE thread_id = ?1)",
            params![id.as_str()],
        )?;
        let removed = tx.execute(
            "DELETE FROM events WHERE thread_id = ?1",
            params![id.as_str()],
        )?;
        tx.execute("DELETE FROM threads WHERE id = ?1", params![id.as_str()])?;
        tx.commit()?;
        self.forgotten.lock().insert(id.as_str().to_string());
        Ok(removed)
    }

    /// Note that something of `thread` was not stored, so an agent of it is not left to go on past
    /// a quit (#911).
    pub fn not_stored(&self, thread: &ThreadId) {
        self.unstored.lock().insert(thread.clone());
    }

    /// Whether anything of `thread` was not stored since launch.
    pub fn has_unstored(&self, thread: &ThreadId) -> bool {
        self.unstored.lock().contains(thread)
    }

    fn noted<T>(&self, thread: Option<&ThreadId>, written: Result<T>) -> Result<T> {
        if let (Some(thread), Err(_)) = (thread, &written) {
            self.not_stored(thread);
        }
        written
    }

    /// Refuses a write for `thread` if it was forgotten, asked while holding `conn`.
    fn not_forgotten(&self, thread: Option<&ThreadId>) -> Result<()> {
        match thread {
            Some(id) if self.forgotten.lock().contains(id.as_str()) => {
                Err(StoreError::Forgotten(id.clone()))
            }
            _ => Ok(()),
        }
    }

    /// Forget every Thread. Returns how many rows were removed.
    ///
    /// Blocks survive, for `forget_thread`'s reason. This is the whole of the agent
    /// history and nothing else.
    pub fn forget_all_threads(&self) -> Result<usize> {
        let mut conn = self.conn.lock();
        // Immediate: the read of the ids below would otherwise take a snapshot another writer can
        // make stale before the first delete, and the delete would fail (`SQLITE_BUSY_SNAPSHOT`).
        let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let ids = tx
            .prepare("SELECT id FROM threads UNION SELECT thread_id FROM events WHERE thread_id IS NOT NULL")?
            .query_map([], |row| row.get::<_, String>(0))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        tx.execute(
            "DELETE FROM raw_payloads WHERE pointer IN \
             (SELECT raw_pointer FROM events WHERE raw_pointer IS NOT NULL)",
            [],
        )?;
        tx.execute("DELETE FROM prompts_fts", [])?;
        let removed = tx.execute("DELETE FROM events", [])?;
        tx.execute("DELETE FROM threads", [])?;
        tx.commit()?;
        self.forgotten.lock().extend(ids);
        Ok(removed)
    }

    pub fn get_thread(&self, id: &ThreadId) -> Result<Option<tervin_core::thread::Thread>> {
        let conn = self.conn.lock();
        let json: Option<String> = conn
            .query_row(
                "SELECT json FROM threads WHERE id = ?1",
                params![id.as_str()],
                |r| r.get(0),
            )
            .optional()?;
        Ok(json.and_then(|j| serde_json::from_str(&j).ok()))
    }

    // ----------------------------------------------------------------- audit

    /// Append an audit record. Nothing changes a row afterwards but its age
    /// ([`Store::erase_audit_rows`]).
    ///
    /// Returns the id of the row it wrote, which is what [`Store::gate_of_decision`]
    /// reads a decision back by. Most callers discard it — a row nobody has to find
    /// again is the ordinary case — and the two that keep it are the unattended
    /// dispatchers, which have a command on its way to a pane and need the ledger to be
    /// able to say later which decision let it through.
    #[allow(
        clippy::too_many_arguments,
        reason = "the arguments are the audit record's columns; a struct would only \
                  move the same list one layer away from the SQL that consumes it"
    )]
    pub fn append_audit(
        &self,
        thread_id: Option<&ThreadId>,
        actor: &str,
        action: &str,
        phase: &str,
        decision: Option<&str>,
        authority: Option<&str>,
        scope: Option<&str>,
        risk_json: Option<&str>,
        detail: Option<&str>,
    ) -> Result<String> {
        self.append_call_audit(
            thread_id, actor, action, phase, decision, authority, scope, risk_json, detail, None,
        )
    }

    /// [`Store::append_audit`] for a row about one host call, which [`Store::gate_of_call`]
    /// finds again by that call's id (#303).
    #[allow(
        clippy::too_many_arguments,
        reason = "append_audit's columns and the call id"
    )]
    pub fn append_call_audit(
        &self,
        thread_id: Option<&ThreadId>,
        actor: &str,
        action: &str,
        phase: &str,
        decision: Option<&str>,
        authority: Option<&str>,
        scope: Option<&str>,
        risk_json: Option<&str>,
        detail: Option<&str>,
        call_id: Option<&str>,
    ) -> Result<String> {
        let id = uuid::Uuid::new_v4().to_string();
        let conn = self.conn.lock();
        let written = self.noted(
            thread_id,
            conn.execute(
            r#"INSERT INTO audit (id, ts, thread_id, actor, action, phase, decision, authority, scope, risk, detail, call_id)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)"#,
            params![
                id,
                rfc3339(&tervin_core::now()),
                thread_id.map(|t| t.as_str()),
                actor,
                action,
                phase,
                decision,
                authority,
                scope,
                risk_json,
                detail,
                call_id,
            ],
        )
        .map_err(StoreError::from)
        // A trigger's `RAISE(IGNORE)` takes nothing and reports no error: not a row written.
        .and_then(|written| match written {
            1 => Ok(()),
            _ => Err(StoreError::Invalid(
                "SQLite took no audit row for this decision".to_string(),
            )),
        }));
        written.map(|()| id)
    }

    /// What the gate decided for one host call in one Thread, or nothing (#303).
    ///
    /// The newest `decided` row for the call whose word is a decision: a call held for a
    /// person has a `held` row and then the person's answer, and only the answer decided.
    /// Keyed by the host's own id and never by text, for the reason
    /// [`Store::gate_of_decision`] is.
    pub fn gate_of_call(
        &self,
        thread_id: &ThreadId,
        call_id: &str,
    ) -> Result<Option<crate::run::Gate>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT decision, scope IS NOT NULL FROM audit
              WHERE thread_id = ?1 AND call_id = ?2 AND phase = 'decided'
              ORDER BY rowid DESC",
        )?;
        let words = stmt.query_map(params![thread_id.as_str(), call_id], |r| {
            Ok((r.get::<_, Option<String>>(0)?, r.get::<_, bool>(1)?))
        })?;
        // An approval the agent did not hear (`undelivered`, written after it) decided
        // nothing for this call: what stood is whatever came before it. A refusal not known
        // to have stopped the call (`undelivered` or `delivered`) did not stop one that ran
        // (#651), so that call was only seen; nor did an unanswered hold told to it (#660).
        // An approval's `undelivered` carries its scope and is about the approval alone, so a
        // hold that ran out between the two is still read as it ended (#688); one written
        // without a scope, as every one was before, is about the decision before it.
        let (mut unheard, mut approval_unheard) = (false, false);
        for word in words {
            let (word, scoped) = word?;
            match word.as_deref() {
                Some("undelivered") if scoped => approval_unheard = true,
                Some("undelivered" | "delivered") => unheard = true,
                Some("approved")
                    if std::mem::take(&mut approval_unheard) || std::mem::take(&mut unheard) => {}
                Some("denied" | "unanswered") if unheard => {
                    return Ok(Some(crate::run::Gate::Observed))
                }
                Some(word) => {
                    if let Some(gate) = gate_recorded_as(word) {
                        return Ok(Some(gate));
                    }
                }
                None => {}
            }
        }
        Ok(None)
    }

    /// The newest audit row saying another hook answered on this call (#824).
    pub fn rewrite_of_call(&self, thread_id: &ThreadId, call_id: &str) -> Result<Option<String>> {
        let conn = self.conn.lock();
        conn.query_row(
            "SELECT id FROM audit
              WHERE thread_id = ?1 AND call_id = ?2 AND phase = 'observed'
                AND decision IN ('rewritten', 'as shown')
              ORDER BY rowid DESC LIMIT 1",
            params![thread_id.as_str(), call_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(Into::into)
    }

    /// What each of these audit rows about a rewritten call says, for those that still say it.
    pub fn rewrites(&self, ids: &[String]) -> Result<std::collections::HashMap<String, String>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT id, detail FROM audit
              WHERE id IN (SELECT value FROM json_each(?1))
                AND phase = 'observed' AND typeof(detail) = 'text'",
        )?;
        let rows = stmt.query_map(params![serde_json::json!(ids).to_string()], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })?;
        rows.collect::<std::result::Result<_, _>>()
            .map_err(Into::into)
    }

    /// The audit entries older than the window, for [`Store::erase_audit_rows`].
    ///
    /// Apart from the write, so no other process waits while stubs already erased are passed over.
    pub fn aged_audit(
        &self,
        key: &str,
        window: impl FnOnce(Option<String>) -> Result<u32>,
    ) -> Result<Vec<i64>> {
        let conn = self.conn.lock();
        let Some(cutoff) = audit_cutoff(&conn, key, window)? else {
            return Ok(Vec::new());
        };
        let mut stmt = conn
            .prepare("SELECT rowid FROM audit WHERE ts < ?1 AND (actor <> '' OR action <> '')")?;
        let rows = stmt.query_map(params![cutoff], |r| r.get(0))?;
        rows.collect::<std::result::Result<_, _>>()
            .map_err(Into::into)
    }

    /// Erase these audit entries, at most [`AUDIT_BATCH`] to a call, and say how many (#162).
    ///
    /// Erased to a stub and never deleted: a Run is sealed when its command ends, with the
    /// decision [`Store::gate_of_decision`] or [`Store::gate_of_call`] then finds, and a command,
    /// or a transcript read again, can outlast any window. A row that went could also take a
    /// correction with it and leave the approval it corrected. So the ids, the date, the verdict's
    /// word and whether there was a scope stay; what was asked, by whom and why goes.
    ///
    /// The window is read again under the write lock, and each row's date against it: one another
    /// process has just lengthened, or one that cannot be read, erases nothing.
    pub fn erase_audit_rows(
        &self,
        rows: &[i64],
        key: &str,
        window: impl FnOnce(Option<String>) -> Result<u32>,
    ) -> Result<usize> {
        let mut conn = self.conn.lock();
        let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let Some(cutoff) = audit_cutoff(&tx, key, window)? else {
            return Ok(0);
        };
        let erased = tx.execute(
            "UPDATE audit SET actor = '', action = '', authority = NULL, risk = NULL,
                    detail = NULL, scope = CASE WHEN scope IS NULL THEN NULL ELSE '' END,
                    phase = CASE WHEN phase IN ('requested', 'decided') THEN phase ELSE '' END,
                    decision = CASE WHEN phase = 'decided' THEN decision END
              WHERE rowid IN (SELECT value FROM json_each(?1)) AND ts < ?2
                AND (actor <> '' OR action <> '')",
            params![serde_json::json!(rows).to_string(), cutoff],
        )?;
        tx.commit()?;
        Ok(erased)
    }

    /// Append one run to the ledger, sealing it against the row before it.
    ///
    /// **The whole of the write path, and the only one.** The seal is computed inside the
    /// same transaction that reads the previous row and assigns the sequence number, because
    /// the three are one operation: two appends with the read outside it would compute both
    /// seals from the same predecessor and choose the same `seq`, and `seq`'s uniqueness
    /// would refuse the second, losing that recording.
    ///
    /// **Two processes append, so the store's mutex is not enough.** It orders this
    /// process's appends; the app and `tervin mcp` each open the file with a connection of
    /// their own (#208). The transaction is immediate, so SQLite's write lock is taken before
    /// the tail is read and a second process's append waits for it on the busy timeout
    /// [`Store::configure`] sets, then reads the row the first one wrote. A wait past that
    /// timeout fails the append with nothing written, as any write past it does.
    ///
    /// Returns the sealed row, so a caller can show the position and the seal without
    /// reading back what it just wrote. Its id is the caller's with a mark on the end
    /// ([`crate::run::Run::marked_id`]), and is the one the row is found by.
    pub fn append_run(&self, run: &crate::run::Run) -> Result<crate::run::SealedRun> {
        self.noted(run.thread_id.as_ref(), self.append_run_if(run, false))?
            .ok_or_else(|| StoreError::Invalid("the ledger refused the row".to_string()))
    }

    /// [`Store::append_run`], unless a Run already names this run's Block, asked in the
    /// same transaction as the append so two writers of one replayed call write one (#303).
    pub fn append_run_once_for_block(
        &self,
        run: &crate::run::Run,
    ) -> Result<Option<crate::run::SealedRun>> {
        self.noted(run.thread_id.as_ref(), self.append_run_if(run, true))
    }

    fn append_run_if(
        &self,
        run: &crate::run::Run,
        once_for_block: bool,
    ) -> Result<Option<crate::run::SealedRun>> {
        // Before the lock and before the seal, because the row must not exist. `None`
        // and `Some("")` are the same sentence to a reader and different bytes to the
        // seal, and `Run::caused_by` refuses the pair for a caller that goes through
        // it. Every field on `Run` is public, though, a struct literal can set one
        // directly, and this is the only door into the table. A stored empty string
        // would be a sealed field whose whole content is absence, and the first code that
        // normalised it to NULL on its way in or out would break that row's seal and
        // report the file tampered with.
        if let Some(refused) = run.refused_cause() {
            return Err(StoreError::Invalid(refused.to_string()));
        }
        if run.has_mark() {
            return Err(StoreError::Invalid(format!(
                "{} is the id of a run already in the ledger",
                run.id.as_str()
            )));
        }
        let mut run = run.clone();
        run.id = run.marked_id();
        let mut conn = self.conn.lock();
        let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        if let (true, Some(block)) = (once_for_block, &run.block_id) {
            let named = tx
                .query_row(
                    "SELECT 1 FROM runs WHERE block_id = ?1 LIMIT 1",
                    params![block.as_str()],
                    |_| Ok(()),
                )
                .optional()?;
            if named.is_some() {
                return Ok(None);
            }
        }
        // `ORDER BY seq DESC LIMIT 1` rather than `MAX(seq)`, so the hash comes from the
        // same row as the number and the two cannot describe different rows.
        let tail: Option<(i64, String)> = tx
            .query_row(
                "SELECT seq, hash FROM runs ORDER BY seq DESC LIMIT 1",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        let (seq, prev_hash) = match tail {
            Some((last_seq, last_hash)) => (last_seq + 1, last_hash),
            None => (1, crate::run::GENESIS.to_string()),
        };
        let hash = run.seal(&prev_hash);

        tx.execute(
            r#"INSERT INTO runs (id, seq, parent_id, actor_kind, actor_name, intent, cwd,
                                 repo_root, worktree, branch, started_at, ended_at,
                                 exit_code, outcome, gate, thread_id, block_id, cost,
                                 prev_hash, hash, task_id, spec_hash, role_id, role_name)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15,
                       ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24)"#,
            params![
                run.id.as_str(),
                seq,
                run.parent_id.as_ref().map(|p| p.as_str()),
                run.actor.kind(),
                run.actor.name(),
                run.intent,
                run.cwd,
                run.repo_root,
                run.worktree,
                run.branch,
                rfc3339(&run.started_at),
                rfc3339(&run.ended_at),
                run.exit_code,
                run.outcome.as_str(),
                run.gate.as_str(),
                run.thread_id.as_ref().map(|t| t.as_str()),
                run.block_id.as_ref().map(|b| b.as_str()),
                run.cost_json,
                prev_hash,
                hash,
                run.task_id.as_ref().map(|t| t.as_str()),
                run.spec_hash,
                run.role_id.as_ref().map(|r| r.as_str()),
                run.role_name,
            ],
        )?;
        tx.commit()?;

        Ok(Some(crate::run::SealedRun {
            run,
            seq,
            prev_hash,
            hash,
        }))
    }

    /// What the gate decided in one named `decided` row.
    ///
    /// **The only way a decision is found.** The key is the row's own id, kept by whoever
    /// wrote it, and it is deliberately the narrowest key available rather than the
    /// loosest one that would usually work. The alternative — the action text, within a
    /// Thread or a window — cannot tell two decisions about one command line apart, and
    /// the pair it would confuse is an `allowed` and a `denied`. A lookup by Thread and
    /// text was here until #226 and #313: it sealed a later run of a line with whatever
    /// the newest decision about that line in that Thread had been, of any age.
    /// Reporting `EnforcedDeny` beside a command that ran is wrong in a way a reader
    /// cannot detect, and `EnforcedAllow` beside one nothing let through is the
    /// mis-attribution this whole area exists to avoid. `Ungated` is the under-claim it
    /// is documented to fail towards; a confident wrong verdict is not.
    ///
    /// `phase = 'decided'` is asserted rather than assumed, even though the id is a
    /// primary key: a caller holding the id of the `requested` half of a pair is then
    /// answered `None`, instead of that row's empty decision being read as anything.
    pub fn gate_of_decision(&self, audit_id: &str) -> Result<Option<crate::run::Gate>> {
        let conn = self.conn.lock();
        let decision: Option<Option<String>> = conn
            .query_row(
                "SELECT decision FROM audit WHERE id = ?1 AND phase = 'decided'",
                params![audit_id],
                |r| r.get(0),
            )
            .optional()?;
        Ok(decision.flatten().as_deref().and_then(gate_recorded_as))
    }

    /// Whether the ledger says an agent ran this Block, rather than a person in its session.
    pub fn an_agent_ran(&self, block: &BlockId) -> Result<bool> {
        let conn = self.conn.lock();
        Ok(conn.query_row(
            "SELECT EXISTS (SELECT 1 FROM runs WHERE block_id = ?1 AND actor_kind = 'agent')",
            params![block.as_str()],
            |r| r.get(0),
        )?)
    }

    /// Write what `receipt` makes of every handoff in the ledger whose receiving Thread has no
    /// receipt for it, oldest first, and say how many. One write, so no other Tervin forgets or
    /// prunes the Thread, or writes the receipt itself, in between.
    ///
    /// Only the row the host writes for a person's press, with no Block: a command's Run holds its
    /// command line, which anyone can type to read like one. Only one that matches its own seal.
    /// And not where the Thread's events begin after the handoff: retention that removed those
    /// before it removed the receipt too.
    pub fn restore_receipts(
        &self,
        receipt: impl Fn(
            &crate::run::Run,
            tervin_core::thread::Thread,
        ) -> Option<tervin_core::TervinEvent>,
    ) -> Result<usize> {
        let mut conn = self.conn.lock();
        let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let missing: Vec<(crate::run::SealedRun, bool)> = tx
            .prepare(&format!(
                "{RUN_COLUMNS}
                  WHERE block_id IS NULL AND actor_kind = 'human'
                    AND thread_id IN (SELECT id FROM threads)
                    AND CASE WHEN json_valid(intent)
                          THEN json_extract(intent, '$.kind') = 'handoff'
                           AND json_extract(intent, '$.to_thread') = thread_id END
                    AND COALESCE((SELECT MIN(ts) FROM events
                                   WHERE events.thread_id = runs.thread_id) <= runs.ended_at, 1)
                    AND NOT EXISTS (SELECT 1 FROM events
                                     WHERE events.thread_id = runs.thread_id
                                       AND kind = 'handoff.received'
                                       AND json_extract(payload, '$.prompt_event_id')
                                         = json_extract(runs.intent, '$.prompt_event_id'))
                  ORDER BY seq"
            ))?
            .query_map([], |r| {
                let sealed = run_from_row(r)?;
                let unlike = stored_unlike_decoded(r, &sealed.run)?.is_some();
                Ok((sealed, unlike))
            })?
            .collect::<std::result::Result<_, _>>()?;
        let mut written = 0;
        for (sealed, unlike) in missing {
            if unlike || !sealed.keeps_its_seal() {
                tracing::warn!(
                    "a handoff's Run does not match its seal, so no receipt is made of it"
                );
                continue;
            }
            let to: Option<String> = tx
                .query_row(
                    "SELECT json FROM threads WHERE id = ?1",
                    params![sealed.run.thread_id.as_ref().map(|t| t.as_str())],
                    |r| r.get(0),
                )
                .optional()?;
            let to = to.and_then(|json| serde_json::from_str(&json).ok());
            if let Some(event) = to.and_then(|to| receipt(&sealed.run, to)) {
                insert_event(&tx, &event)?;
                written += 1;
            }
        }
        tx.commit()?;
        Ok(written)
    }

    /// Whether any stored Thread's agent was started for this Task.
    pub fn ran_for(&self, task: &tervin_core::TaskId) -> Result<bool> {
        let conn = self.conn.lock();
        let mut stmt = conn
            .prepare("SELECT 1 FROM threads WHERE json_extract(json, '$.launch.task_id') = ?1")?;
        Ok(stmt.exists(params![task.as_str()])?)
    }

    /// Every Task that was grilled.
    pub fn grilled_tasks(&self) -> Result<Vec<tervin_core::TaskId>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT DISTINCT task_id FROM runs
              WHERE task_id IS NOT NULL AND thread_id IS NOT NULL AND actor_kind <> 'agent'
                AND CASE WHEN json_valid(intent) THEN
                  json_extract(intent, '$.purpose') = 'grill' END",
        )?;
        let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
        Ok(rows
            .collect::<std::result::Result<Vec<_>, _>>()?
            .into_iter()
            .map(tervin_core::TaskId::from_external)
            .collect())
    }

    /// The Threads started to grill a Task, oldest first, by the sealed rows of their launches.
    /// Never an agent's own row, whose intent is whatever command the agent ran.
    pub fn grills_of(&self, task: &tervin_core::TaskId) -> Result<Vec<ThreadId>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT thread_id FROM runs
              WHERE task_id = ?1 AND thread_id IS NOT NULL AND actor_kind <> 'agent'
                AND outcome = 'ok' AND CASE WHEN json_valid(intent) THEN
                  json_extract(intent, '$.kind') = 'task_launch'
                  AND json_extract(intent, '$.purpose') = 'grill' END
              ORDER BY seq",
        )?;
        let rows = stmt.query_map(params![task.as_str()], |row| row.get::<_, String>(0))?;
        Ok(rows
            .collect::<std::result::Result<Vec<_>, _>>()?
            .into_iter()
            .map(ThreadId::from_external)
            .collect())
    }

    /// The Threads a person started to clarify a spec-kit feature of the project at `root`, each
    /// with that feature, oldest first.
    ///
    /// By a person's sealed launch alone: the intent of any other row can be the text of a command
    /// an agent ran, and one a Block ran is a command line too.
    pub fn clarifies(&self, root: &str) -> Result<Vec<(String, ThreadId)>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(&format!(
            "SELECT json_extract(intent, '$.feature'), thread_id FROM runs
              WHERE cwd = ?1 AND thread_id IS NOT NULL AND {CLARIFY_LAUNCH} ORDER BY seq"
        ))?;
        let rows = stmt.query_map(params![root], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })?;
        Ok(rows
            .collect::<std::result::Result<Vec<_>, _>>()?
            .into_iter()
            .map(|(feature, thread)| (feature, ThreadId::from_external(thread)))
            .collect())
    }

    /// The most recent runs, newest first.
    pub fn recent_runs(&self, limit: usize) -> Result<Vec<crate::run::SealedRun>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(&format!("{RUN_COLUMNS} ORDER BY seq DESC LIMIT ?1"))?;
        let rows = stmt.query_map(params![limit as i64], run_from_row)?;
        rows.collect::<std::result::Result<Vec<_>, _>>()
            .map_err(Into::into)
    }

    /// One named sealed row, read with the same field preservation as the ledger.
    pub fn get_run(&self, id: &tervin_core::RunId) -> Result<Option<crate::run::SealedRun>> {
        let conn = self.conn.lock();
        conn.query_row(
            &format!("{RUN_COLUMNS} WHERE id = ?1"),
            params![id.as_str()],
            run_from_row,
        )
        .optional()
        .map_err(Into::into)
    }

    /// Keep which circuit-breaker session was open while `run` went on. The first word stands.
    /// An error through [`Store::open_current`] on a database no app of this version has opened
    /// yet, which has no such table: the caller then keeps nothing and the Run claims nothing.
    pub fn keep_breaker_session(&self, run: &tervin_core::RunId, session: &str) -> Result<()> {
        let conn = self.conn.lock();
        conn.execute(
            "INSERT OR IGNORE INTO run_breaker_sessions (run_id, session_id) VALUES (?1, ?2)",
            params![run.as_str(), session],
        )?;
        Ok(())
    }

    /// The circuit-breaker session kept for `run`, where one was seen while it went on.
    pub fn breaker_session_of(&self, run: &tervin_core::RunId) -> Result<Option<String>> {
        let conn = self.conn.lock();
        Ok(conn
            .query_row(
                "SELECT session_id FROM run_breaker_sessions WHERE run_id = ?1",
                params![run.as_str()],
                |r| r.get(0),
            )
            .optional()?)
    }

    /// A bounded newest-first page, optionally restricted to a Task and Spec hash.
    ///
    /// The exclusive sequence cursor is stable when newer rows arrive. An offset
    /// would move under an append and repeat rows on the next page.
    pub fn list_runs(
        &self,
        task_id: Option<&tervin_core::TaskId>,
        spec_hash: Option<&str>,
        limit: u32,
        before_seq: Option<i64>,
    ) -> Result<Vec<crate::run::SealedRun>> {
        let (sql, binds) = run_list_query(task_id, spec_hash, limit, before_seq)?;
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map(params_from_iter(binds.iter()), run_from_row)?;
        rows.collect::<std::result::Result<Vec<_>, _>>()
            .map_err(Into::into)
    }

    /// Whether anything an agent did for a Task or on its Thread is recorded as seen and not stoppable
    /// ([`crate::run::Gate::Observed`]).
    pub fn ran_ungateable(
        &self,
        task: &tervin_core::TaskId,
        thread: Option<&ThreadId>,
    ) -> Result<bool> {
        Ok(self.conn.lock().query_row(
            "SELECT EXISTS(SELECT 1 FROM runs
              WHERE gate = ?1 AND actor_kind = 'agent' AND (task_id = ?2 OR thread_id = ?3))",
            params![
                crate::run::Gate::Observed.as_str(),
                task.as_str(),
                thread.map(|id| id.as_str())
            ],
            |row| row.get(0),
        )?)
    }

    /// Every run, oldest first, for a pass that has to walk the chain in order.
    ///
    /// Reads the whole ledger rather than paging it, and that is a deliberate limit
    /// rather than an oversight: a chain cannot be verified from the middle, because the
    /// point of the first row a pass looks at is that it follows the one before it. A
    /// paged verification would be a verification of a page, which is not the claim.
    pub fn all_runs(&self) -> Result<Vec<crate::run::SealedRun>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(&format!("{RUN_COLUMNS} ORDER BY seq ASC"))?;
        let rows = stmt.query_map([], run_from_row)?;
        rows.collect::<std::result::Result<Vec<_>, _>>()
            .map_err(Into::into)
    }

    /// Walk the whole ledger and report whether its seals still agree.
    ///
    /// The decision is `crate::run::verify`, which is pure and takes the rows — so what
    /// is here is the read, and the claim is tested against sequences nobody had to write
    /// to a database first.
    ///
    /// The rows and the recorded end are read in one transaction, so an append by the
    /// other process between the two reads cannot look like a ledger that ends short.
    pub fn verify_ledger(&self) -> Result<crate::run::Verification> {
        let mut conn = self.conn.lock();
        let tx = conn.transaction()?;
        let (rows, unlike): (Vec<_>, Vec<_>) = {
            let mut stmt = tx.prepare(&format!("{RUN_COLUMNS} ORDER BY seq ASC"))?;
            let rows = stmt.query_map([], |r| {
                let sealed = run_from_row(r)?;
                let unlike = stored_unlike_decoded(r, &sealed.run)?;
                Ok((sealed, unlike))
            })?;
            rows.collect::<std::result::Result<Vec<_>, _>>()?
                .into_iter()
                .unzip()
        };
        let end = tx
            .query_row(
                "SELECT seq, run_id, hash FROM runs_head WHERE only = 1",
                [],
                |r| {
                    Ok(crate::run::LedgerEnd {
                        seq: r.get(0)?,
                        run_id: tervin_core::RunId::from_external(r.get::<_, String>(1)?),
                        hash: r.get(2)?,
                    })
                },
            )
            .optional()?;
        tx.commit()?;
        // The seal is recomputed over the decoded Run, so a stored value the reader
        // normalises (a name on a person, an exit code past `i32`, a respelled time) has to
        // be caught here, in chain order with everything `verify` checks (#646).
        if let Some(at) = unlike.iter().position(Option::is_some) {
            let walked = crate::run::verify(&rows[..=at]);
            if !matches!(walked, crate::run::Verification::Intact { .. }) {
                return Ok(walked);
            }
            let field = unlike[at].unwrap_or_default();
            return Ok(crate::run::Verification::Broken {
                checked: at,
                at_seq: rows[at].seq,
                run_id: rows[at].run.id.clone(),
                detail: format!(
                    "this row's {field} on disk is not a value the ledger writes, so it was \
                     changed after the row was sealed"
                ),
            });
        }
        Ok(crate::run::verify_with_end(&rows, end.as_ref()))
    }

    /// Who refused, and why, for each of these audit rows that is a denial and says both.
    pub fn denials(
        &self,
        ids: &[String],
    ) -> Result<std::collections::HashMap<String, (String, String)>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT id, authority, detail FROM audit
              WHERE id IN (SELECT value FROM json_each(?1))
                AND decision = 'denied' AND typeof(authority) = 'text' AND typeof(detail) = 'text'",
        )?;
        let rows = stmt.query_map(params![serde_json::json!(ids).to_string()], |r| {
            Ok((r.get(0)?, (r.get(1)?, r.get(2)?)))
        })?;
        rows.collect::<std::result::Result<_, _>>()
            .map_err(Into::into)
    }

    /// Recent audit records, newest first.
    ///
    /// By the order they were written and not by `ts`, which is a clock somebody can set
    /// back: the newest of two decisions about one request is the one that stood (#440).
    /// Rows are only added, and none is deleted, so `rowid` is that order.
    pub fn recent_audit(&self, limit: usize) -> Result<Vec<AuditRecord>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            // `asked_at` by the `audit_call` index, over the whole table and not only the rows
            // listed, so a second request outside the page still makes the pair ambiguous.
            r#"SELECT a.id, a.ts, a.thread_id, a.actor, a.action, a.phase, a.decision, a.authority,
                      a.scope, a.risk, a.detail,
                      CASE WHEN a.phase = 'decided' THEN
                          (SELECT CASE WHEN COUNT(*) = 1 THEN MAX(q.ts) END FROM audit q
                           WHERE q.thread_id = a.thread_id AND q.call_id = a.call_id
                             AND q.phase = 'requested' AND q.rowid < a.rowid)
                      END
               FROM audit a WHERE a.actor <> '' OR a.action <> ''
               ORDER BY a.rowid DESC LIMIT ?1"#,
        )?;
        let rows = stmt.query_map(params![limit as i64], |r| {
            Ok(AuditRecord {
                id: r.get(0)?,
                ts: r.get(1)?,
                thread_id: r.get(2)?,
                actor: r.get(3)?,
                action: r.get(4)?,
                phase: r.get(5)?,
                decision: r.get(6)?,
                authority: r.get(7)?,
                scope: r.get(8)?,
                risk: r.get(9)?,
                detail: r.get(10)?,
                unrecorded: None,
                call_id: None,
                asked_at: r.get(11)?,
            })
        })?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    // -------------------------------------------------------- recent directories

    /// How many directories are remembered.
    ///
    /// Enough to cover months of real work, small enough that ranking them all in memory
    /// is cheaper than asking SQLite to do it.
    pub const MAX_RECENT_DIRS: usize = 500;

    /// Note that a directory was visited.
    pub fn record_directory(&self, path: &str) -> Result<()> {
        let path = path.trim_end_matches('/');
        // The root is not a place anyone means to go back to, and an empty path is not a
        // place at all.
        if path.is_empty() {
            return Ok(());
        }
        let conn = self.conn.lock();
        conn.execute(
            "INSERT INTO recent_dirs (path, visits, last_used) VALUES (?1, 1, ?2)
             ON CONFLICT(path) DO UPDATE SET visits = visits + 1, last_used = ?2",
            params![path, rfc3339(&tervin_core::now())],
        )?;

        // Trimmed here rather than by a background job: the table is tiny and this keeps
        // the bound true at all times instead of eventually.
        conn.execute(
            "DELETE FROM recent_dirs WHERE path NOT IN (
                 SELECT path FROM recent_dirs ORDER BY last_used DESC LIMIT ?1
             )",
            params![Self::MAX_RECENT_DIRS as i64],
        )?;
        Ok(())
    }

    /// Every directory on this machine that a recorded command ran in.
    pub fn local_block_directories(&self) -> Result<Vec<String>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare("SELECT DISTINCT cwd FROM blocks WHERE host = 'local'")?;
        let rows = stmt.query_map([], |r| r.get(0))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Every remembered directory with its visit count and age in hours.
    ///
    /// Returned unranked so the caller can combine this with a fuzzy match on the query —
    /// ranking here and filtering there would apply the two in the wrong order.
    pub fn recent_directories(&self) -> Result<Vec<RecentDir>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT path, visits, last_used FROM recent_dirs ORDER BY last_used DESC LIMIT ?1",
        )?;
        let now = tervin_core::now();
        let rows = stmt.query_map(params![Self::MAX_RECENT_DIRS as i64], |r| {
            let path: String = r.get(0)?;
            let visits: i64 = r.get(1)?;
            let last: String = r.get(2)?;
            Ok((path, visits, last))
        })?;

        let mut out = Vec::new();
        for row in rows {
            let (path, visits, last) = row?;
            let age_hours = Timestamp::parse_rfc3339(&last)
                .map(|t| (now - t).as_mins() as f64 / 60.0)
                .unwrap_or(f64::MAX);
            out.push(RecentDir {
                path,
                visits: visits.max(0) as u32,
                age_hours: age_hours.max(0.0),
            });
        }
        Ok(out)
    }

    /// Forget a directory — used when it no longer exists.
    pub fn forget_directory(&self, path: &str) -> Result<()> {
        let conn = self.conn.lock();
        conn.execute("DELETE FROM recent_dirs WHERE path = ?1", params![path])?;
        Ok(())
    }

    // ------------------------------------------------------- pane scrollback

    /// Largest scrollback kept for one pane.
    ///
    /// A pane with 10,000 lines of colourised output serialises to megabytes, and a
    /// dozen of those would make startup read tens of megabytes before drawing
    /// anything. Restoring the most recent screenfuls is what people actually want;
    /// the full history is what the Blocks store is for.
    pub const MAX_SCROLLBACK_BYTES: usize = 256 * 1024;

    /// Save a pane's output.
    ///
    /// Over-long text is trimmed from the *front*, keeping the end: the newest output
    /// is what a restored pane should show, and cutting the tail would restore a
    /// screen that stops mid-session.
    pub fn save_scrollback(
        &self,
        pane_key: &str,
        program: Option<&str>,
        cwd: Option<&str>,
        body: &str,
    ) -> Result<()> {
        let trimmed = if body.len() > Self::MAX_SCROLLBACK_BYTES {
            let mut start = body.len() - Self::MAX_SCROLLBACK_BYTES;
            // Never split a multi-byte character; the result is written to a terminal.
            while start < body.len() && !body.is_char_boundary(start) {
                start += 1;
            }
            &body[start..]
        } else {
            body
        };

        let conn = self.conn.lock();
        conn.execute(
            "INSERT OR REPLACE INTO pane_scrollback (pane_key, saved_at, program, cwd, body)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                pane_key,
                rfc3339(&tervin_core::now()),
                program,
                cwd,
                trimmed
            ],
        )?;
        Ok(())
    }

    /// Load a pane's saved output, if it was running the same program.
    ///
    /// The program is checked rather than trusted: a saved session is keyed by pane id,
    /// and restoring a shell's history into what is now an SSH session — or an agent's
    /// TUI — would show output that never belonged to it.
    pub fn load_scrollback(&self, pane_key: &str, program: Option<&str>) -> Result<Option<String>> {
        self.load_scrollback_within(pane_key, program, 0)
    }

    /// [`Self::load_scrollback`], for output no older than `days`, where 0 is any age.
    ///
    /// The window [`Self::prune_scrollback`] deletes by, asked again here because that can
    /// fail and only its caller's log says so: a row it left behind is not restored.
    pub fn load_scrollback_within(
        &self,
        pane_key: &str,
        program: Option<&str>,
        days: u32,
    ) -> Result<Option<String>> {
        let oldest = days_ago(days).filter(|_| days > 0).map(|ts| rfc3339(&ts));
        let conn = self.conn.lock();
        let row: Option<(Option<String>, String)> = conn
            .query_row(
                "SELECT program, body FROM pane_scrollback
                 WHERE pane_key = ?1 AND (?2 IS NULL OR saved_at >= ?2)",
                params![pane_key, oldest],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        Ok(match row {
            Some((saved_program, body)) if saved_program.as_deref() == program => Some(body),
            _ => None,
        })
    }

    /// Forget saved output for panes that no longer exist in the saved session.
    ///
    /// Without this the table grows for the lifetime of the install, holding output from
    /// panes closed months ago — which is both waste and a needless amount of old
    /// terminal output sitting on disk.
    pub fn retain_scrollback(&self, keep: &[String]) -> Result<usize> {
        let conn = self.conn.lock();
        if keep.is_empty() {
            return Ok(conn.execute("DELETE FROM pane_scrollback", [])?);
        }
        // The only thing interpolated is a run of `?` characters, and the length of
        // that run comes from `keep.len()` — a count, computed here, never text from
        // the caller. Every pane key is bound below through `params_from_iter`.
        // Inlining the keys to save the binds would look harmless, because a pane key
        // is a short internal string; it is also stored data read back off disk, so
        // that version of this line would let the database decide what statement runs
        // against it.
        let placeholders = std::iter::repeat_n("?", keep.len())
            .collect::<Vec<_>>()
            .join(",");
        let sql = format!("DELETE FROM pane_scrollback WHERE pane_key NOT IN ({placeholders})");
        let params = rusqlite::params_from_iter(keep.iter());
        Ok(conn.execute(&sql, params)?)
    }

    /// Drop saved output older than the retention window.
    pub fn prune_scrollback(&self, days: u32) -> Result<usize> {
        let Some(cutoff) = days_ago(days).filter(|_| days > 0) else {
            return Ok(0);
        };
        let conn = self.conn.lock();
        Ok(conn.execute(
            "DELETE FROM pane_scrollback WHERE saved_at < ?1",
            params![rfc3339(&cutoff)],
        )?)
    }

    // --------------------------------------------------------- command history

    /// Commands you have run, deduplicated and ranked.
    ///
    /// This is the thing a shell's own history search cannot do. `Ctrl-R` searches *this*
    /// shell's history: one machine, one session's ancestry, no idea whether the command
    /// worked. Tervin already records every command with its exit status, directory and
    /// project, so it can answer "that command I ran last week in the other repo" and say
    /// whether it succeeded when you last ran it.
    ///
    /// Ranked by frecency over the *distinct* command text, so running something twenty
    /// times makes it easy to find rather than filling the list with twenty rows.
    /// No query parameter: a `LIKE` prefilter would exclude the non-contiguous matches a
    /// fuzzy search exists to find, so the newest distinct commands are returned and the
    /// caller ranks them.
    pub fn command_history(&self, project: Option<&str>, limit: usize) -> Result<Vec<CommandHit>> {
        let conn = self.conn.lock();
        // Grouped in SQL rather than in Rust: the blocks table is the largest thing here,
        // and pulling every row out to deduplicate would defeat the index.
        let mut sql = String::from(
            "SELECT command,
                    COUNT(*) AS uses,
                    MAX(started_at) AS last_used,
                    -- The status of the most recent run, not the best or the worst one:
                    -- what someone wants to know is whether it worked *last time*.
                    (SELECT b2.status FROM blocks b2
                      WHERE b2.command = b1.command AND instr(b2.host, ' ') = 0
                      ORDER BY b2.started_at DESC LIMIT 1) AS last_status
               FROM blocks b1
                -- Not what a set-up shell inside a pane reported (#994): `far::host_name`.
              WHERE TRIM(command) <> '' AND instr(host, ' ') = 0
                -- Nor what another hook replaced: `tervin_core::events::as_asked` (#824).
                AND instr(command, ' (as the agent asked for it; another hook ') = 0",
        );
        if project.is_some() {
            sql.push_str(" AND project = ?2");
        }
        sql.push_str(" GROUP BY command ORDER BY last_used DESC LIMIT ?1");

        let now = tervin_core::now();
        let mut stmt = conn.prepare(&sql)?;
        // A generous window before ranking, because the fuzzy match happens in the caller
        // and the newest rows are not necessarily the ones that match.
        let scan = (limit.max(1) * 20).min(2_000) as i64;

        let map = |r: &Row<'_>| -> rusqlite::Result<(String, i64, String, String)> {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
        };
        let rows: Vec<(String, i64, String, String)> = match project {
            Some(project) => stmt
                .query_map(params![scan, project], map)?
                .collect::<rusqlite::Result<_>>()?,
            None => stmt
                .query_map(params![scan], map)?
                .collect::<rusqlite::Result<_>>()?,
        };

        Ok(rows
            .into_iter()
            .map(|(command, uses, last_used, last_status)| {
                let age_hours = Timestamp::parse_rfc3339(&last_used)
                    .map(|t| (now - t).as_mins() as f64 / 60.0)
                    .unwrap_or(f64::MAX)
                    .max(0.0);
                CommandHit {
                    command,
                    uses: uses.max(0) as u32,
                    age_hours,
                    last_status,
                }
            })
            .collect())
    }

    // ----------------------------------------------------------- saved commands

    /// Save a command, replacing one with the same name.
    ///
    /// Replacing rather than erroring: someone refining a command they saved yesterday
    /// expects to overwrite it, and a duplicate-name error at that moment is an obstacle
    /// rather than a safeguard.
    pub fn upsert_saved_command(&self, command: &crate::saved::SavedCommand) -> Result<()> {
        let name = command.name.trim();
        let template = command.template.trim();
        if name.is_empty() || template.is_empty() {
            return Err(StoreError::Invalid(
                "A saved command needs a name and a command.".to_string(),
            ));
        }
        if template.len() > crate::saved::MAX_TEMPLATE {
            return Err(StoreError::Invalid(format!(
                "That command is {} bytes and the limit is {}.",
                template.len(),
                crate::saved::MAX_TEMPLATE
            )));
        }

        let conn = self.conn.lock();
        // Keyed on the name so a save overwrites — but the existing id and use count
        // survive, because refining a command should not reset how often you have used it.
        conn.execute(
            "INSERT INTO saved_commands (id, name, template, description, uses, created_at)
             VALUES (?1, ?2, ?3, ?4, 0, ?5)
             ON CONFLICT(name) DO UPDATE SET template = ?3, description = ?4",
            params![
                command.id,
                name,
                template,
                command.description.as_deref().map(str::trim),
                rfc3339(&tervin_core::now()),
            ],
        )?;
        Ok(())
    }

    /// Every saved command, most used first.
    pub fn saved_commands(&self) -> Result<Vec<crate::saved::SavedCommand>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT id, name, template, description, uses FROM saved_commands
             ORDER BY uses DESC, last_used DESC, name ASC",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(crate::saved::SavedCommand {
                id: r.get(0)?,
                name: r.get(1)?,
                template: r.get(2)?,
                description: r.get(3)?,
                uses: r.get::<_, i64>(4)?.max(0) as u32,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    /// Note that a saved command was used, so the list ranks by what you reach for.
    pub fn record_saved_command_use(&self, id: &str) -> Result<()> {
        let conn = self.conn.lock();
        conn.execute(
            "UPDATE saved_commands SET uses = uses + 1, last_used = ?2 WHERE id = ?1",
            params![id, rfc3339(&tervin_core::now())],
        )?;
        Ok(())
    }

    pub fn delete_saved_command(&self, id: &str) -> Result<()> {
        let conn = self.conn.lock();
        conn.execute("DELETE FROM saved_commands WHERE id = ?1", params![id])?;
        Ok(())
    }

    // ------------------------------------------------------------ workspaces

    pub fn save_workspace(&self, id: &str, name: &str, json: &str) -> Result<()> {
        let conn = self.conn.lock();
        conn.execute(
            "INSERT OR REPLACE INTO workspaces (id, name, updated_at, json) VALUES (?1, ?2, ?3, ?4)",
            params![id, name, rfc3339(&tervin_core::now()), json],
        )?;
        Ok(())
    }

    pub fn load_workspace(&self, id: &str) -> Result<Option<String>> {
        let conn = self.conn.lock();
        conn.query_row(
            "SELECT json FROM workspaces WHERE id = ?1",
            params![id],
            |r| r.get(0),
        )
        .optional()
        .map_err(StoreError::from)
    }

    /// Forget a saved workspace row.
    ///
    /// Deliberately not special-cased by id. The saved session is a row in this table
    /// like any other, and deleting it is exactly what turning session restore off
    /// already does — so a rule here saying "not that one" would protect nothing and
    /// would put knowledge of the UI's id scheme in the store.
    pub fn delete_workspace(&self, id: &str) -> Result<()> {
        let conn = self.conn.lock();
        conn.execute("DELETE FROM workspaces WHERE id = ?1", params![id])?;
        Ok(())
    }

    /// Every saved workspace's id and JSON, and the value of one `kv` key, for a process that is
    /// not the window. Read only: [`Store::open`] would bring the file up to date under a window
    /// that has it open. A file a newer build wrote is refused, as there.
    pub fn peek(path: &Path, key: &str) -> Result<Peeked> {
        Self::refuse_if_newer(path)?;
        let conn = Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        conn.busy_timeout(std::time::Duration::from_secs(2))?;
        let mut stmt = conn.prepare("SELECT id, json FROM workspaces")?;
        let saved = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<rusqlite::Result<_>>()?;
        let read = "SELECT value FROM kv WHERE key = ?1";
        let value = conn
            .query_row(read, params![key], |r| r.get(0))
            .optional()?;
        Ok((saved, value))
    }

    pub fn list_workspaces(&self) -> Result<Vec<(String, String)>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare("SELECT id, name FROM workspaces ORDER BY updated_at DESC")?;
        let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r?);
        }
        Ok(out)
    }

    pub fn kv_set(&self, key: &str, value: &str) -> Result<()> {
        let conn = self.conn.lock();
        conn.execute(
            "INSERT OR REPLACE INTO kv (key, value) VALUES (?1, ?2)",
            params![key, value],
        )?;
        Ok(())
    }

    /// Set a key only if it is there, and say whether it was.
    ///
    /// One statement, so no other connection can remove the key in between.
    pub fn kv_replace(&self, key: &str, value: &str) -> Result<bool> {
        let conn = self.conn.lock();
        let set = conn.execute(
            "UPDATE kv SET value = ?2 WHERE key = ?1",
            params![key, value],
        )?;
        Ok(set == 1)
    }

    /// Set a key only if it still holds `expected`, and say whether it did. `None` expects it
    /// absent, or holding what [`Self::kv_get`] cannot read as text.
    ///
    /// One statement, so no other connection can change the key in between.
    pub fn kv_swap(&self, key: &str, expected: Option<&str>, value: &str) -> Result<bool> {
        let conn = self.conn.lock();
        let set = match expected {
            Some(expected) => conn.execute(
                "UPDATE kv SET value = ?3 WHERE key = ?1 AND value = ?2",
                params![key, expected, value],
            )?,
            None => conn.execute(
                "INSERT OR REPLACE INTO kv (key, value) SELECT ?1, ?2 \
                 WHERE NOT EXISTS (SELECT 1 FROM kv WHERE key = ?1 AND typeof(value) = 'text')",
                params![key, value],
            )?,
        };
        Ok(set == 1)
    }

    /// Remove a key only if it still holds `expected`, and say whether it did.
    ///
    /// One statement, so no other connection can change the key in between.
    pub fn kv_take(&self, key: &str, expected: &str) -> Result<bool> {
        let conn = self.conn.lock();
        let taken = conn.execute(
            "DELETE FROM kv WHERE key = ?1 AND value = ?2",
            params![key, expected],
        )?;
        Ok(taken == 1)
    }

    /// Set `marker` and every absent one of `rows`, unless `marker` is there. Says whether it was not.
    ///
    /// One transaction, so the marker never stands over half of the rows.
    pub fn kv_once(&self, marker: &str, value: &str, rows: &[(String, String)]) -> Result<bool> {
        let mut conn = self.conn.lock();
        let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let absent = "INSERT OR IGNORE INTO kv (key, value) VALUES (?1, ?2)";
        if tx.execute(absent, params![marker, value])? == 0 {
            return Ok(false);
        }
        for (key, value) in rows {
            tx.execute(absent, params![key, value])?;
        }
        tx.commit()?;
        Ok(true)
    }

    pub fn kv_get(&self, key: &str) -> Result<Option<String>> {
        let conn = self.conn.lock();
        conn.query_row("SELECT value FROM kv WHERE key = ?1", params![key], |r| {
            r.get(0)
        })
        .optional()
        .map_err(StoreError::from)
    }

    /// The answer about a project's `.tervin/` stored under `key`, and its revision, for
    /// [`Self::consent_grant`]. `None` for no answer, or one that is not text.
    ///
    /// One statement, so the two are of one moment (#493).
    pub fn consent_read(&self, key: &str) -> Result<(Option<String>, i64)> {
        let conn = self.conn.lock();
        Ok(conn.query_row(
            "SELECT (SELECT value FROM kv WHERE key = ?1 AND typeof(value) = 'text'),
                    COALESCE((SELECT revision FROM consent_revisions WHERE key = ?1), 0)",
            params![key],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?)
    }

    /// Store an answer under `key` only if none was given or taken back since `revision`, and
    /// say whether it was.
    ///
    /// One statement, so no other connection can answer in between.
    pub fn consent_grant(&self, key: &str, revision: i64, value: &str) -> Result<bool> {
        let conn = self.conn.lock();
        let set = conn.execute(
            "INSERT OR REPLACE INTO kv (key, value) SELECT ?1, ?2
             WHERE COALESCE((SELECT revision FROM consent_revisions WHERE key = ?1), 0) = ?3",
            params![key, value, revision],
        )?;
        Ok(set == 1)
    }

    /// Take back the answer under `key`, whatever its revision, and move the revision.
    ///
    /// Written before it is deleted, so that it moves where nothing was stored as well: a
    /// grant from a listing read before this is older than it all the same.
    pub fn consent_withdraw(&self, key: &str) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        tx.execute(
            "INSERT OR REPLACE INTO kv (key, value) VALUES (?1, '')",
            params![key],
        )?;
        tx.execute("DELETE FROM kv WHERE key = ?1", params![key])?;
        tx.commit()?;
        Ok(())
    }

    /// Write settings and the audit row each one is recorded by, all of them or none (spec 006).
    ///
    /// One transaction, so a rule never comes back at the next launch, or fails to, without a
    /// row that says a person did it.
    pub fn record_settings(&self, changes: &[RecordedSetting]) -> Result<()> {
        self.record_settings_as("user", changes)
    }

    /// [`Self::record_settings`], with the audit rows naming `actor`: Tervin, where it drops an
    /// approval nobody withdrew.
    pub fn record_settings_as(&self, actor: &str, changes: &[RecordedSetting]) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        for c in changes {
            match &c.value {
                Some(value) => tx.execute(
                    "INSERT OR REPLACE INTO kv (key, value) VALUES (?1, ?2)",
                    params![c.key, value],
                )?,
                None => tx.execute("DELETE FROM kv WHERE key = ?1", params![c.key])?,
            };
            tx.execute(
                "INSERT INTO audit (id, ts, actor, action, phase, decision, authority, detail)
                 VALUES (?1, ?2, ?7, ?3, ?4, ?5, 'tervin', ?6)",
                params![
                    uuid::Uuid::new_v4().to_string(),
                    rfc3339(&tervin_core::now()),
                    c.action,
                    c.phase,
                    c.decision,
                    c.detail,
                    actor,
                ],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    /// Every key under `prefix` and its value, in the order they were first stored. A row that
    /// is not text is an error of its own, and the others are still read.
    pub fn kv_under(
        &self,
        prefix: &str,
    ) -> Result<Vec<std::result::Result<(String, String), String>>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            // A key stored as bytes is not the text one a removal would name.
            "SELECT CAST(key AS BLOB), CAST(value AS BLOB), typeof(key) = 'text' FROM kv
             WHERE substr(CAST(key AS BLOB), 1, length(?1)) = ?1 ORDER BY rowid",
        )?;
        let rows = stmt.query_map(params![prefix.as_bytes()], |r| {
            let (key, value, is_text): (Vec<u8>, Vec<u8>, bool) = (r.get(0)?, r.get(1)?, r.get(2)?);
            let text = |bytes: Vec<u8>| {
                String::from_utf8(bytes)
                    .map_err(|e| String::from_utf8_lossy(e.as_bytes()).into_owned())
            };
            Ok(text(key).and_then(|key| match text(value) {
                Ok(value) if is_text => Ok((key, value)),
                _ => Err(key),
            }))
        })?;
        rows.map(|row| row.map_err(StoreError::from)).collect()
    }

    /// Remove a key, whether or not it was there.
    ///
    /// Deleting rather than writing a "no" is what a withdrawal of consent needs: a
    /// setting can be false, but "the user has not been asked" and "the user answered
    /// and then took it back" have to lead to the same place — being asked again — and
    /// a sentinel value that means "absent" is one both readers have to remember.
    pub fn kv_delete(&self, key: &str) -> Result<()> {
        let conn = self.conn.lock();
        conn.execute("DELETE FROM kv WHERE key = ?1", params![key])?;
        Ok(())
    }
}

/// One setting a person changed, for [`Store::record_settings`], and what the audit says of it.
#[derive(Debug, Clone)]
pub struct RecordedSetting {
    pub key: String,
    /// `None` removes the key.
    pub value: Option<String>,
    pub action: String,
    pub phase: &'static str,
    pub decision: &'static str,
    pub detail: String,
}

/// One row of the audit log.
#[derive(Debug, Clone, Default, serde::Serialize, serde::Deserialize)]
pub struct AuditRecord {
    pub id: String,
    pub ts: String,
    pub thread_id: Option<String>,
    pub actor: String,
    pub action: String,
    pub phase: String,
    pub decision: Option<String>,
    pub authority: Option<String>,
    pub scope: Option<String>,
    pub risk: Option<String>,
    pub detail: Option<String>,
    /// Why this row is not in the database, for one that is not. No row read from it has one.
    #[serde(default)]
    pub unrecorded: Option<String>,
    /// The host's id for the call this row is about (#303). Written, never read back here.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub call_id: Option<String>,
    /// On a `decided` row: when its request was written, where exactly one `requested` row
    /// before it has its Thread and call id (spec 016 T025). Read, never written.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub asked_at: Option<String>,
}

// ------------------------------------------------------------------ helpers

/// What a person's launch of a Clarify is in `runs` (spec 032 US4).
const CLARIFY_LAUNCH: &str = "actor_kind = 'human' AND block_id IS NULL AND outcome = 'ok'
    AND CASE WHEN json_valid(intent) THEN json_extract(intent, '$.kind') = 'clarify_launch'
      AND json_type(intent, '$.feature') = 'text' END";

/// The ledger's columns, in the order [`run_from_row`] reads them.
///
/// One string shared by every reader, because a `SELECT *` and a positional reader are
/// the pair that silently mis-assigns every field the moment a column is added in the
/// middle — and the columns here are `intent` and `cwd` and `gate`, where a shift by one
/// puts a directory where a command line should be, in the one record the product asks to
/// be believed about.
const RUN_COLUMNS: &str = "SELECT id, seq, parent_id, actor_kind, actor_name, intent, cwd, \
     repo_root, worktree, branch, started_at, ended_at, exit_code, outcome, gate, \
     thread_id, block_id, cost, prev_hash, hash, task_id, spec_hash, role_id, role_name FROM runs";

/// The actual listing query is also what the planner tests inspect, so an index
/// existing is not mistaken for SQLite using it. Optional predicates are omitted,
/// rather than written as nullable OR clauses that prevent an attribution seek.
fn run_list_query(
    task_id: Option<&tervin_core::TaskId>,
    spec_hash: Option<&str>,
    limit: u32,
    before_seq: Option<i64>,
) -> Result<(String, Vec<rusqlite::types::Value>)> {
    // A page holds at most 200 sealed rows so opening Runs stays bounded as the
    // append-only ledger grows. This bounds rows, not each recorded intent's size.
    if !(1..=200).contains(&limit) {
        return Err(StoreError::Invalid(
            "A run page limit must be between 1 and 200.".into(),
        ));
    }
    if before_seq.is_some_and(|seq| seq <= 0) {
        return Err(StoreError::Invalid(
            "A run cursor must be a positive ledger sequence.".into(),
        ));
    }
    let mut predicates = Vec::new();
    let mut binds = Vec::new();
    if let Some(task_id) = task_id {
        predicates.push("task_id = ?");
        binds.push(rusqlite::types::Value::Text(task_id.as_str().to_string()));
    }
    if let Some(spec_hash) = spec_hash {
        predicates.push("spec_hash = ?");
        binds.push(rusqlite::types::Value::Text(spec_hash.to_string()));
    }
    if let Some(before_seq) = before_seq {
        predicates.push("seq < ?");
        binds.push(rusqlite::types::Value::Integer(before_seq));
    }
    let mut sql = RUN_COLUMNS.to_string();
    if !predicates.is_empty() {
        sql.push_str(" WHERE ");
        sql.push_str(&predicates.join(" AND "));
    }
    sql.push_str(" ORDER BY seq DESC LIMIT ?");
    binds.push(rusqlite::types::Value::Integer(i64::from(limit)));
    Ok((sql, binds))
}

/// One ledger row, as [`RUN_COLUMNS`] selects it.
///
/// An unreadable `outcome`, `gate` or actor kind does **not** drop the row and does not
/// guess: it reads as `Unreadable` (#195, #304). A known word in its place was drawn as
/// something the row never said, and `verify` resealed the row over bytes it never held,
/// so a row changed to an unknown word verified intact.
fn run_from_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<crate::run::SealedRun> {
    let exit_code: Option<i64> = r.get(12)?;
    let outcome: String = r.get(13)?;
    let gate: String = r.get(14)?;
    let parent: Option<String> = r.get(2)?;
    let thread: Option<String> = r.get(15)?;
    let block: Option<String> = r.get(16)?;
    let task: Option<String> = r.get(20)?;
    let actor_kind: String = r.get(3)?;
    let actor_name: String = r.get(4)?;
    let started: String = r.get(10)?;
    let ended: String = r.get(11)?;
    Ok(crate::run::SealedRun {
        run: crate::run::Run {
            id: tervin_core::RunId::from_external(r.get::<_, String>(0)?),
            parent_id: parent.map(tervin_core::RunId::from_external),
            actor: crate::run::Actor::from_columns(&actor_kind, &actor_name),
            intent: r.get(5)?,
            cwd: r.get(6)?,
            repo_root: r.get(7)?,
            worktree: r.get(8)?,
            branch: r.get(9)?,
            started_at: parse_ts(&started),
            ended_at: parse_ts(&ended),
            // Narrowed rather than truncated. An exit status is a byte on every platform
            // Tervin runs on, so a value that does not fit is a row written by something
            // that was not an exit status — and `None` says "not observed", which is the
            // only true thing left to say about it.
            exit_code: exit_code.and_then(|c| i32::try_from(c).ok()),
            outcome: crate::run::Outcome::parse(&outcome)
                .unwrap_or(crate::run::Outcome::Unreadable),
            gate: crate::run::Gate::parse(&gate).unwrap_or(crate::run::Gate::Unreadable),
            thread_id: thread.map(tervin_core::ThreadId::from_external),
            block_id: block.map(tervin_core::BlockId::from_external),
            cost_json: r.get(17)?,
            // Verbatim, and an empty string is never folded into `None` here. The row
            // was sealed over whatever is stored, so a reader that tidied one value on
            // the way out would recompute a different seal and report the file tampered
            // with. `append_run` is where an empty one is refused, which is before it
            // can be stored rather than after.
            task_id: task.map(tervin_core::TaskId::from_external),
            spec_hash: r.get(21)?,
            // Verbatim, for `task_id`'s reason.
            role_id: r
                .get::<_, Option<String>>(22)?
                .map(tervin_core::RoleId::from),
            role_name: r.get(23)?,
        },
        seq: r.get(1)?,
        prev_hash: r.get(18)?,
        hash: r.get(19)?,
    })
}

/// The first column [`run_from_row`] read into something other than what is stored.
///
/// Those are the columns `append_run` would write differently from the decoded Run, so the
/// row on disk is not the row the seal was recomputed over (#646). A gate, outcome or actor
/// kind this build cannot read is left to `verify`, which names it unreadable.
fn stored_unlike_decoded(
    r: &rusqlite::Row<'_>,
    run: &crate::run::Run,
) -> rusqlite::Result<Option<&'static str>> {
    if run.unreadable_field().is_some() {
        return Ok(None);
    }
    let actor_name: String = r.get(4)?;
    let started: String = r.get(10)?;
    let ended: String = r.get(11)?;
    let exit_code: Option<i64> = r.get(12)?;
    Ok(if actor_name != run.actor.name() {
        Some("actor name")
    } else if started != rfc3339(&run.started_at) {
        Some("started_at")
    } else if ended != rfc3339(&run.ended_at) {
        Some("ended_at")
    } else if exit_code != run.exit_code.map(i64::from) {
        Some("exit_code")
    } else {
        None
    })
}

/// How many audit entries one transaction erases. Another Tervin's write waits for the whole of
/// it, against a five-second timeout, so this is some milliseconds' work and not the backlog's.
pub const AUDIT_BATCH: usize = 500;

/// Before when an audit entry is erased, by `window` of what is stored under `key`. `None` for a
/// window of zero days, which is for ever.
fn audit_cutoff(
    conn: &Connection,
    key: &str,
    window: impl FnOnce(Option<String>) -> Result<u32>,
) -> Result<Option<String>> {
    let stored = conn
        .query_row("SELECT value FROM kv WHERE key = ?1", params![key], |r| {
            r.get(0)
        })
        .optional()?;
    let days = window(stored)?;
    Ok(days_ago(days)
        .filter(|_| days > 0)
        .map(|cutoff| rfc3339(&cutoff)))
}

/// The gate a `decided` audit row's `decision` column records, or nothing.
///
/// Its own function so the reading of a verdict word has one implementation, beside the
/// one reader ([`Store::gate_of_decision`]) and its tests.
///
/// `held` is not a decision: it is the row written on the way *into* a wait, and the
/// wait's own outcome is a later row. Reading it as one would report a decision that had
/// not been taken. Every other word is one this build does not know, and `None` is the
/// only honest answer to it — `Ungated` understates an unknown gate and `Observed`
/// overstates it, which is [`crate::run::Gate::parse`]'s argument one layer up.
fn gate_recorded_as(decision: &str) -> Option<crate::run::Gate> {
    Some(match decision {
        "allowed" | "approved" => crate::run::Gate::EnforcedAllow,
        "denied" => crate::run::Gate::EnforcedDeny,
        "unanswered" => crate::run::Gate::EnforcedUnanswered,
        _ => return None,
    })
}

/// When a window of `days` starts. `None` for one longer than the calendar goes back, which
/// only a database edited by hand names (#505): nothing is older than that.
fn days_ago(days: u32) -> Option<Timestamp> {
    tervin_core::now().checked_sub(SignedDuration::from_hours(i64::from(days) * 24))
}

/// One event's own row.
fn insert_event(tx: &rusqlite::Transaction<'_>, event: &tervin_core::TervinEvent) -> Result<()> {
    tx.execute(
        r#"INSERT OR REPLACE INTO events
           (id, thread_id, ts, kind, runtime_id, summary, project, cwd, payload, links, raw_pointer)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)"#,
        params![
            event.id.as_str(),
            event.thread_id.as_ref().map(|t| t.as_str()),
            rfc3339(&event.ts),
            event.kind(),
            event.agent.runtime_id,
            event.summary,
            event.project,
            event.cwd,
            serde_json::to_string(&event.payload)?,
            serde_json::to_string(&event.links)?,
            event.raw.as_ref().map(|r| r.pointer.clone()),
        ],
    )?;
    Ok(())
}

fn rfc3339(ts: &Timestamp) -> String {
    ts.to_rfc3339()
}

fn parse_ts(s: &str) -> Timestamp {
    Timestamp::parse_rfc3339(s).unwrap_or_else(|_| tervin_core::now())
}

fn status_str(s: BlockStatus) -> &'static str {
    match s {
        BlockStatus::Running => "running",
        BlockStatus::Succeeded => "succeeded",
        BlockStatus::Failed => "failed",
        BlockStatus::Interrupted => "interrupted",
        BlockStatus::Unknown => "unknown",
    }
}

fn status_from(s: &str) -> BlockStatus {
    match s {
        "running" => BlockStatus::Running,
        "succeeded" => BlockStatus::Succeeded,
        "failed" => BlockStatus::Failed,
        "interrupted" => BlockStatus::Interrupted,
        _ => BlockStatus::Unknown,
    }
}

/// Escape `LIKE` wildcards so a user searching for `_` or `%` gets a literal match.
fn escape_like(input: &str) -> String {
    input
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_")
}

/// Turn user input into a safe FTS5 query.
///
/// FTS5's query syntax would otherwise let stray quotes or operators raise a
/// parse error mid-typing. Each term is quoted and given a prefix wildcard so
/// search feels incremental.
/// One Thread's recorded claim on one file.
///
/// File-level, and that is a limit of the events rather than of this type.
/// `patch.applied` carries no line ranges; only `patch.proposed` has an optional
/// `unified_diff`, and only two of the four adapters emit it. So "the same file" is
/// derivable and "the same region" is not, and anything built on this says the first.
///
/// The line counts on `FileChange` are deliberately not carried: no adapter fills them
/// in, and Review computes real ones from `git diff` for the file it is showing.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct FileAttribution {
    /// The path exactly as the runtime reported it — absolute for every adapter Tervin
    /// has, but nothing in the event vocabulary requires that, which is why `cwd`
    /// comes with it.
    pub path: String,
    pub thread_id: String,
    pub runtime_id: String,
    /// The directory the event was recorded in, for resolving a relative `path`.
    pub cwd: Option<String>,
    /// RFC3339, as stored.
    pub ts: String,
}

/// One runtime's blind spot, sized.
///
/// The count is the whole point of the type: an unmodelled message is already kept as
/// `runtime.unclassified`, so the question this answers is not "is anything being
/// dropped" but "how much, and by which runtime" — which is what turns a protocol
/// change from a bug report into a glance.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct UnclassifiedRuntime {
    pub runtime_id: String,
    pub count: u64,
    /// The newest example's summary — the adapter's own one-line description of what
    /// it could not classify, e.g. `Unrecognised runtime message: rate_limit_event`.
    pub newest_summary: String,
    /// RFC3339, as stored.
    pub newest_ts: String,
    /// Key into `raw_payloads` for the newest example, absent when the adapter stashed
    /// no body with it. Nothing is inspectable in that case, and saying so is the
    /// honest row.
    pub raw_pointer: Option<String>,
    /// Whether the stored body had anything stripped before it was written.
    ///
    /// `None` means no body is stored under `raw_pointer` at all, which is not the
    /// same as `Some(false)`: showing a payload without the mark claims it is the
    /// runtime's message verbatim.
    pub raw_redacted: Option<bool>,
}

/// One prompt or reply found by search.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct PromptHit {
    pub event_id: String,
    pub thread_id: Option<String>,
    /// `user.prompted` or `agent.message`.
    pub kind: String,
    pub text: String,
    pub ts: String,
    pub runtime_id: String,
    pub project: Option<String>,
}

/// The ways a prompt search can be narrowed.
///
/// Exactly the four things an event row records about itself, and no more. A prompt has
/// no branch, no host, no tag and no exit status, so there is nothing here for those —
/// see [`Store::search_prompts_filtered`].
#[derive(Debug, Clone, Default)]
pub struct PromptFilter {
    /// The runtime that said it, or that it was said to.
    pub agent: Option<String>,
    pub project: Option<String>,
    pub since: Option<Timestamp>,
    pub until: Option<Timestamp>,
}

fn prompt_hit(row: &rusqlite::Row<'_>) -> rusqlite::Result<PromptHit> {
    Ok(PromptHit {
        event_id: row.get(0)?,
        thread_id: row.get(1)?,
        kind: row.get(2)?,
        text: row.get(3)?,
        ts: row.get(4)?,
        runtime_id: row.get(5)?,
        project: row.get(6)?,
    })
}

/// The text worth indexing from an event, if any.
///
/// Prompts and non-reasoning replies only. Reasoning is excluded because it is long,
/// model-specific, and would swamp a search for something the user actually wrote —
/// the same reason a Context Bundle leaves it out. What was attached to a prompt is left out too:
/// the prompt history puts this text back in the composer as typed, and there a command's output
/// would pass for the person's own words (#1001).
fn searchable_text(payload: &tervin_core::EventPayload) -> Option<String> {
    match payload {
        tervin_core::EventPayload::UserPrompted { text, attached } => {
            let typed: String = text.chars().skip(attached.unwrap_or(0)).collect();
            (!typed.is_empty()).then_some(typed)
        }
        tervin_core::EventPayload::AgentMessage {
            text,
            is_reasoning: false,
            ..
        } => Some(text.clone()),
        _ => None,
    }
}

/// Turn what somebody typed into an FTS5 `MATCH` expression.
///
/// Every term becomes a quoted phrase with a prefix marker, so `AND`, `NEAR(` and
/// `foo(` typed mid-thought are matched as text instead of parsed as operators, and a
/// term with nothing to search for is dropped rather than carried. That is about not
/// erroring on a half-typed query, not about safety: the string this returns is bound
/// as a parameter at both call sites, so nothing here can reach the statement.
fn fts_query(input: &str) -> String {
    let terms: Vec<String> = input
        .split_whitespace()
        // A term with nothing the tokenizer would index — `--`, `*`, `';` — becomes an
        // empty phrase, and an empty phrase matches no row at all. Left in the `AND`
        // chain it takes the rest of the query down with it, so `-- hello` would find
        // nothing while `hello` found rows: a search box reporting "no matches" about a
        // document it can see. Both indexes are declared `tokenize = 'unicode61'`, which
        // indexes letters and numbers and treats every other character as a separator,
        // so `is_alphanumeric` asks the same question in Rust. Where the two disagree
        // the term survives and the query matches nothing, which is what it did before.
        .filter(|t| t.chars().any(char::is_alphanumeric))
        .map(|t| {
            // A quote would close the phrase early and turn the rest of the term into
            // operators; a space cannot, and splits it into two tokens of one phrase.
            let cleaned = t.replace('"', " ");
            format!("\"{}\"*", cleaned.trim())
        })
        .collect();
    if terms.is_empty() {
        // Matches nothing rather than erroring on an empty query. "Nothing" and not
        // "everything": input that is only punctuation is not a request for the whole
        // database.
        return "\"\"".to_string();
    }
    terms.join(" AND ")
}

/// Part of a Block's stored output, as [`Store::read_output_page`] cuts it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OutputPage {
    /// The byte this page starts at. Zero is the beginning of the output.
    pub start: u64,
    /// Whole lines of output above this page.
    pub lines_above: u64,
    /// The graphic state at `start`, as one SGR sequence or nothing.
    pub prefix: Vec<u8>,
    /// The output's own bytes.
    pub bytes: Vec<u8>,
    /// Only the pane that ran the command can draw this output, and there are no bytes here: it
    /// moves the cursor off its line, or has a line longer than a page.
    pub pane_only: bool,
}

/// Refuse output of which the store holds only a part, unless the Block itself says it was cut.
fn refuse_a_part(id: &BlockId, held: u64, output: &BlockOutput) -> Result<()> {
    if held < output.total_bytes && !output.truncated {
        return Err(StoreError::Invalid(format!(
            "The store holds {held} of the {} bytes block {id} printed.",
            output.total_bytes
        )));
    }
    Ok(())
}

/// The page of `source`, `held` bytes long, that ends at `before`.
fn page_of(
    mut source: impl Read + Seek,
    held: u64,
    before: Option<u64>,
    lines: usize,
    bytes: usize,
) -> Result<OutputPage> {
    let end = before.unwrap_or(held).min(held);
    let floor = end.saturating_sub(bytes as u64);
    // The last `lines` line starts. A page begins on one, where no sequence, no character and no
    // line being drawn over is open.
    let mut starts: VecDeque<(u64, u64, SgrState)> = VecDeque::with_capacity(lines + 1);
    let mut scan = OutputScan::default();
    let mut at_line_start = true;
    let mut line = 0u64;
    let mut longest = 0u64;
    let mut at = 0u64;
    let mut buffer = vec![0u8; 64 * 1024];
    while at < end {
        let want = buffer.len().min((end - at) as usize);
        let got = source.read(&mut buffer[..want])?;
        if got == 0 {
            return Err(StoreError::Invalid(format!(
                "The stored output ended at byte {at} of {end}."
            )));
        }
        for &b in &buffer[..got] {
            if at_line_start {
                if starts.len() == lines.max(1) {
                    starts.pop_front();
                }
                starts.push_back((at, scan.lines, scan.sgr));
                line = at;
            }
            at_line_start = scan.step(b);
            at += 1;
            longest = longest.max(at - line);
        }
    }
    if scan.pane_only() || longest > bytes as u64 {
        return Ok(OutputPage {
            start: 0,
            lines_above: 0,
            prefix: Vec::new(),
            bytes: Vec::new(),
            pane_only: true,
        });
    }
    let (start, lines_above, sgr) = starts
        .into_iter()
        .find(|(offset, ..)| *offset >= floor)
        .unwrap_or_default();
    let mut page = Vec::new();
    source.seek(SeekFrom::Start(start))?;
    source.take(at - start).read_to_end(&mut page)?;
    Ok(OutputPage {
        start,
        lines_above,
        prefix: sgr.sequence(),
        bytes: page,
        pane_only: false,
    })
}

fn row_to_block(row: &Row<'_>) -> rusqlite::Result<Block> {
    let parsed: String = row.get("parsed")?;
    let tags: String = row.get("tags")?;
    let artifacts: String = row.get("artifacts")?;
    let spill: Option<String> = row.get("output_spill")?;

    Ok(Block {
        id: BlockId::from_external(row.get::<_, String>("id")?),
        pane_id: PaneId::from_external(row.get::<_, String>("pane_id")?),
        session_id: SessionId::from_external(row.get::<_, String>("session_id")?),
        thread_id: row
            .get::<_, Option<String>>("thread_id")?
            .map(ThreadId::from_external),
        command: row.get("command")?,
        cwd: row.get("cwd")?,
        host: row.get("host")?,
        shell: row.get("shell")?,
        project: row.get("project")?,
        started_at: parse_ts(&row.get::<_, String>("started_at")?),
        ended_at: row
            .get::<_, Option<String>>("ended_at")?
            .map(|s| parse_ts(&s)),
        duration_ms: row.get::<_, Option<i64>>("duration_ms")?.map(|d| d as u64),
        exit_code: row.get("exit_code")?,
        status: status_from(&row.get::<_, String>("status")?),
        output: BlockOutput {
            inline: row.get("output_inline")?,
            spill_path: spill.map(PathBuf::from),
            total_bytes: row.get::<_, i64>("output_total")? as u64,
            truncated: row.get::<_, i32>("output_truncated")? != 0,
        },
        git: GitContext {
            repo_root: row.get("git_repo")?,
            branch: row.get("git_branch")?,
            dirty: row.get::<_, Option<i32>>("git_dirty")?.map(|d| d != 0),
            head_sha: row.get("git_head")?,
        },
        parsed: serde_json::from_str(&parsed).unwrap_or_default(),
        tags: serde_json::from_str(&tags).unwrap_or_default(),
        note: row.get("note")?,
        bookmarked: row.get::<_, i32>("bookmarked")? != 0,
        artifacts: serde_json::from_str(&artifacts).unwrap_or_default(),
    })
}

fn row_to_summary(row: &Row<'_>) -> rusqlite::Result<BlockSummary> {
    let parsed: ParsedOutput = serde_json::from_str(&row.get::<_, String>(17)?).unwrap_or_default();
    let tags: Vec<String> = serde_json::from_str(&row.get::<_, String>(12)?).unwrap_or_default();
    // The preview comes back as raw bytes cast to TEXT, so strip escapes here.
    let preview_raw: String = row.get::<_, Option<String>>(18)?.unwrap_or_default();

    Ok(BlockSummary {
        id: BlockId::from_external(row.get::<_, String>(0)?),
        pane_id: PaneId::from_external(row.get::<_, String>(1)?),
        thread_id: row
            .get::<_, Option<String>>(2)?
            .map(ThreadId::from_external),
        command: row.get(3)?,
        cwd: row.get(4)?,
        host: row.get(5)?,
        project: row.get(6)?,
        started_at: parse_ts(&row.get::<_, String>(7)?),
        duration_ms: row.get::<_, Option<i64>>(8)?.map(|d| d as u64),
        exit_code: row.get(9)?,
        status: status_from(&row.get::<_, String>(10)?),
        bookmarked: row.get::<_, i32>(11)? != 0,
        tags,
        note: row.get(13)?,
        output_total: row.get::<_, i64>(14)? as u64,
        output_truncated: row.get::<_, i32>(15)? != 0,
        git_branch: row.get(16)?,
        error_count: parsed.error_count,
        warning_count: parsed.warning_count,
        tests: parsed.tests,
        ports: parsed.ports,
        preview: crate::parse::strip_ansi(&preview_raw),
    })
}

fn row_to_event(row: &Row<'_>) -> Option<tervin_core::TervinEvent> {
    use tervin_core::{events::RawRef, AgentIdentity, EventId, Tier};

    let payload: tervin_core::EventPayload =
        serde_json::from_str(&row.get::<_, String>(7).ok()?).ok()?;
    let links = serde_json::from_str(&row.get::<_, String>(8).ok()?).unwrap_or_default();
    let runtime_id: String = row.get(3).ok()?;

    Some(tervin_core::TervinEvent {
        id: EventId::from_external(row.get::<_, String>(0).ok()?),
        thread_id: row
            .get::<_, Option<String>>(1)
            .ok()?
            .map(ThreadId::from_external),
        ts: parse_ts(&row.get::<_, String>(2).ok()?),
        // The stored row keeps the runtime key; display name and tier are
        // re-resolved from the live registry when rendering.
        agent: AgentIdentity::new(runtime_id.clone(), runtime_id, Tier::Structured),
        project: row.get(5).ok()?,
        cwd: row.get(6).ok()?,
        summary: row.get(4).ok()?,
        raw: row.get::<_, Option<String>>(9).ok()?.map(|pointer| RawRef {
            kind: String::new(),
            pointer,
            byte_len: 0,
            redacted: false,
        }),
        links,
        payload,
    })
}

/// A Thread and what its agent reported using, for [`Store::usage_records`].
#[derive(Debug, Clone)]
pub struct ThreadUsage {
    pub thread: tervin_core::thread::Thread,
    /// The Tasks its Runs in the ledger name.
    pub tasks: Vec<tervin_core::TaskId>,
    /// In the order they were recorded.
    pub entries: Vec<UsageEntry>,
    /// Whether the oldest event kept is the session's start, so retention took no report.
    pub from_the_start: bool,
}

#[derive(Debug, Clone)]
pub enum UsageEntry {
    /// The session began, or went on, under this id.
    Started(Option<String>),
    Report(tervin_core::events::CostSnapshot),
    /// A turn ended without an answer, so what it used was not reported.
    Failed,
    /// A row this build cannot read, which may have been a report.
    Unreadable,
}

/// Part of a Thread, oldest first, with what was left out of it.
#[derive(Debug, Clone, serde::Serialize)]
pub struct ThreadPage {
    pub events: Vec<tervin_core::TervinEvent>,
    /// Older stored events that are not here, heartbeats aside. Zero on a page asked for with
    /// a cursor, which leaves nothing out.
    pub omitted: usize,
    /// Whether some of those are tool calls or file reads, because there were more than
    /// [`MOST_OLDER_CALLS`] of them.
    pub cut: bool,
    /// Stored rows this build cannot decode.
    pub unreadable: usize,
    /// The event to ask for what is older than, or `None` where nothing older is left out.
    pub before: Option<String>,
}

/// The kinds a run makes thousands of, which are bounded where every other kind a view derives
/// from is read whole: a plan, a request, a cost report or a state change is never the one that
/// has to go.
const CALLS: &str = "('tool.requested', 'tool.completed', 'file.read')";

/// How many of those are read beside the newest events: three times the largest page a window
/// asks for, at about the most one IPC answer should carry.
const MOST_OLDER_CALLS: usize = 15_000;

/// The kinds that restate a running count, and what makes two of them the same count.
const HEARTBEATS: &str = "('reasoning.progress', 'subagent.progress')";
const BEAT: &str =
    "kind, CASE WHEN json_valid(payload) THEN json_extract(payload, '$.tool_use_id') END";

/// One stored row of a page. The event is `None` where this build cannot decode it.
struct PageRow {
    rowid: i64,
    id: String,
    event: Option<tervin_core::TervinEvent>,
}

fn page_rows(
    conn: &rusqlite::Connection,
    condition: &str,
    params: impl rusqlite::Params,
) -> Result<Vec<PageRow>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT e.id, e.thread_id, e.ts, e.runtime_id, e.summary, e.project, e.cwd, e.payload,
                e.links, e.raw_pointer, e.rowid
         FROM events e WHERE {condition}"
    ))?;
    let rows = stmt.query_map(params, |row| {
        Ok(PageRow {
            rowid: row.get(10)?,
            id: row.get(0)?,
            event: row_to_event(row),
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

/// One Thread's events in insertion order, at most `limit` rows, and how many rows were read.
fn read_thread_events(
    conn: &rusqlite::Connection,
    thread_id: &ThreadId,
    limit: usize,
) -> Result<(Vec<tervin_core::TervinEvent>, usize)> {
    let mut stmt = conn.prepare(
        r#"SELECT id, thread_id, ts, runtime_id, summary, project, cwd, payload, links, raw_pointer
           FROM events WHERE thread_id = ?1 ORDER BY rowid ASC LIMIT ?2"#,
    )?;
    let rows = stmt.query_map(params![thread_id.as_str(), limit as i64], |row| {
        Ok(row_to_event(row))
    })?;
    let mut out = Vec::new();
    let mut rows_read = 0;
    for r in rows {
        rows_read += 1;
        if let Some(ev) = r? {
            out.push(ev);
        }
    }
    Ok((out, rows_read))
}

#[cfg(test)]
mod ledger_tests {
    use super::*;
    use crate::run::{Actor, Gate, Outcome, Run, Verification};

    fn store() -> (Store, tempfile::TempDir) {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("workspace.sqlite3")).unwrap();
        (store, dir)
    }

    fn run(intent: &str) -> Run {
        Run {
            id: tervin_core::RunId::new(),
            parent_id: None,
            actor: Actor::Agent {
                runtime_id: "claude-code".to_string(),
            },
            intent: intent.to_string(),
            cwd: "/tmp/project".to_string(),
            repo_root: Some("/tmp/project".to_string()),
            worktree: None,
            branch: Some("main".to_string()),
            started_at: tervin_core::now(),
            ended_at: tervin_core::now(),
            exit_code: Some(0),
            outcome: Outcome::Ok,
            gate: Gate::EnforcedAllow,
            thread_id: None,
            block_id: None,
            cost_json: None,
            task_id: None,
            spec_hash: None,
            role_id: None,
            role_name: None,
        }
    }

    #[test]
    fn a_ledger_written_through_the_store_verifies_end_to_end() {
        // The round trip, against a real database rather than the in-memory sequences
        // `run.rs` checks. What this adds is everything between: the columns, their
        // order, the timestamp format, and the sequence assigned on insert.
        let (store, _dir) = store();
        for intent in ["ls", "cargo test", "git push"] {
            store.append_run(&run(intent)).unwrap();
        }
        assert!(
            matches!(store.verify_ledger().unwrap(), Verification::Intact { checked, .. } if checked == 3)
        );
    }

    #[test]
    fn the_first_row_chains_from_genesis_and_the_rest_from_their_predecessor() {
        let (store, _dir) = store();
        let first = store.append_run(&run("ls")).unwrap();
        let second = store.append_run(&run("pwd")).unwrap();
        assert_eq!(first.seq, 1);
        assert_eq!(first.prev_hash, crate::run::GENESIS);
        assert_eq!(second.seq, 2);
        assert_eq!(second.prev_hash, first.hash);
    }

    #[test]
    fn the_database_itself_refuses_to_change_a_sealed_run() {
        // The constraint that makes the chain worth having. Without it, "append-only" is
        // prose: a future `UPDATE` compiles, looks like every other write in this crate,
        // and breaks every seal after the row it touches — which surfaces as a ledger
        // reporting itself broken, and reads as tampering.
        let (store, _dir) = store();
        store.append_run(&run("rm -rf /tmp/x")).unwrap();
        let conn = store.conn.lock();
        let changed = conn.execute("UPDATE runs SET intent = 'echo hello'", []);
        assert!(changed.is_err(), "a sealed run was rewritten");
        assert!(
            changed.unwrap_err().to_string().contains("append-only"),
            "the refusal should say why"
        );
    }

    #[test]
    fn the_database_itself_refuses_to_remove_a_sealed_run() {
        // Deletion is the edit a chain exists for, and the one a retention rule would
        // reach for by habit.
        let (store, _dir) = store();
        store.append_run(&run("rm -rf /tmp/x")).unwrap();
        let conn = store.conn.lock();
        assert!(conn.execute("DELETE FROM runs", []).is_err());
    }

    #[test]
    fn retention_does_not_touch_the_ledger() {
        // `prune_events` walks several tables by age. The ledger is not one of them, and
        // this is the test that says so rather than the reader having to check.
        let (store, _dir) = store();
        store.append_run(&run("ls")).unwrap();
        store.prune_events(1).unwrap();
        assert_eq!(store.recent_runs(10).unwrap().len(), 1);
        assert!(
            matches!(store.verify_ledger().unwrap(), Verification::Intact { checked, .. } if checked == 1)
        );
    }

    /// Every audit row, `days` older than it was written.
    fn age_audit(store: &Store, days: i64) {
        let then = tervin_core::now() - SignedDuration::from_hours(24 * days);
        let conn = store.conn.lock();
        conn.execute("UPDATE audit SET ts = ?1", params![rfc3339(&then)])
            .unwrap();
    }

    fn audit_row(store: &Store, action: &str) -> String {
        store
            .append_audit(
                None,
                "user",
                action,
                "decided",
                Some("allowed"),
                None,
                None,
                None,
                None,
            )
            .unwrap()
    }

    /// The setting as a plain number, 30 where none is stored.
    fn window(stored: Option<String>) -> Result<u32> {
        stored.map_or(Ok(30), |days| {
            days.parse()
                .map_err(|_| StoreError::Invalid("not a number of days".to_string()))
        })
    }

    /// One pass of what `tervin-app` runs in batches: how many entries it erased.
    fn age_once(store: &Store) -> Result<usize> {
        store.erase_audit_rows(&store.aged_audit("w", window)?, "w", window)
    }

    #[test]
    fn an_old_audit_entry_is_erased_and_blocks_and_the_ledger_stay() {
        let (store, dir) = store();
        let mut block = crate::Block::new(
            tervin_core::PaneId::new(),
            tervin_core::SessionId::new(),
            "make",
            "/tmp",
            "local",
        );
        block.started_at = tervin_core::now() - SignedDuration::from_hours(24 * 300);
        store.upsert_block(&block).unwrap();
        store.append_run(&run("ls")).unwrap();
        store
            .append_audit(
                None,
                "actor-word",
                "action-word",
                "decided",
                Some("allowed"),
                Some("authority-word"),
                Some("scope-word"),
                Some("risk-word"),
                Some("detail-word"),
            )
            .unwrap();
        // A row whose phase and word say what was done, rather than how a request went.
        store
            .append_audit(
                None,
                "actor-word",
                "action-word",
                "phase-word",
                Some("decision-word"),
                None,
                None,
                None,
                None,
            )
            .unwrap();
        age_audit(&store, 31);
        audit_row(&store, "new");

        assert_eq!(age_once(&store).unwrap(), 2);
        assert_eq!(age_once(&store).unwrap(), 0);
        let left = store.recent_audit(10).unwrap();
        assert_eq!(left.len(), 1);
        assert_eq!(left[0].action, "new");
        // Nothing said in either is in any column, and both rows are there.
        let other = Connection::open(dir.path().join("workspace.sqlite3")).unwrap();
        let mut stmt = other.prepare("SELECT * FROM audit").unwrap();
        let columns = stmt.column_count();
        let rows: Vec<String> = stmt
            .query_map([], |r| {
                (0..columns)
                    .map(|n| Ok(format!("{:?} ", r.get_ref(n)?.as_str_or_null().unwrap())))
                    .collect()
            })
            .unwrap()
            .collect::<std::result::Result<_, _>>()
            .unwrap();
        assert_eq!(rows.len(), 3);
        assert!(!rows.concat().contains("word"), "{rows:?}");
        assert!(store.get_block(&block.id).unwrap().is_some());
        assert!(
            matches!(store.verify_ledger().unwrap(), Verification::Intact { checked, .. } if checked == 1)
        );
    }

    #[test]
    fn a_window_of_for_ever_one_that_cannot_be_read_or_one_just_lengthened_erases_nothing() {
        let (store, _dir) = store();
        audit_row(&store, "old");
        age_audit(&store, 4000);
        store.kv_set("w", "0").unwrap();
        assert_eq!(age_once(&store).unwrap(), 0);
        store.kv_set("w", "a month").unwrap();
        assert!(age_once(&store).is_err());
        store.kv_set("w", "30").unwrap();
        let rows = store.aged_audit("w", window).unwrap();
        assert_eq!(rows.len(), 1);
        for longer in ["0", "5000"] {
            store.kv_set("w", longer).unwrap();
            assert_eq!(store.erase_audit_rows(&rows, "w", window).unwrap(), 0);
        }
        assert_eq!(store.recent_audit(10).unwrap().len(), 1);
    }

    #[test]
    fn a_decision_another_tervin_erased_still_says_which_gate_ran() {
        let (ours, dir) = store();
        let theirs = Store::open(&dir.path().join("workspace.sqlite3")).unwrap();
        let thread = ThreadId::new();
        let row = |call: &str, word: &str, scope: Option<&str>| {
            ours.append_call_audit(
                Some(&thread),
                "tervin",
                "make",
                "decided",
                Some(word),
                None,
                scope,
                None,
                None,
                Some(call),
            )
            .unwrap();
        };
        row("allowed", "held", None);
        row("allowed", "approved", Some("once"));
        row("refused", "denied", None);
        // Half of this one's rows are erased and half are not, and what it says rests on which
        // `undelivered` had a scope (#688).
        row("unheard", "unanswered", None);
        row("unheard", "approved", Some("once"));
        row("unheard", "undelivered", Some("once"));
        let dispatched = audit_row(&ours, "make");
        age_audit(&theirs, 31);
        row("unheard", "undelivered", None);
        let gates = || {
            let mut gates = ["allowed", "refused", "unheard"]
                .map(|call| ours.gate_of_call(&thread, call).unwrap())
                .to_vec();
            gates.push(ours.gate_of_decision(&dispatched).unwrap());
            gates
        };
        let before = gates();
        assert_eq!(
            before,
            [
                Some(Gate::EnforcedAllow),
                Some(Gate::EnforcedDeny),
                Some(Gate::Observed),
                Some(Gate::EnforcedAllow)
            ]
        );
        assert_eq!(age_once(&theirs).unwrap(), 7);
        assert_eq!(gates(), before);
        assert_eq!(ours.recent_audit(10).unwrap().len(), 1);
    }

    /// The variable that turns this test binary into the second process of
    /// [`two_processes_appending_at_once_both_keep_every_run_in_one_chain`].
    const SECOND_WRITER: &str = "TERVIN_TEST_LEDGER_SECOND_WRITER";

    /// Rows each process appends. Enough that the two loops overlap for many appends on a
    /// fast machine once both have passed the barrier; one collision is the failure.
    const APPENDS_EACH: usize = 400;

    #[test]
    fn two_processes_appending_at_once_both_keep_every_run_in_one_chain() {
        // The app and `tervin mcp` open this file with a connection each, so the store's
        // mutex orders one process's appends and not the other's. Two real processes, the
        // second being this test binary re-executed, because two connections in one process
        // would be a weaker stand-in for the case the issue (#208) names.
        let wait_for = |path: &std::path::Path| {
            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(30);
            while !path.exists() {
                assert!(
                    std::time::Instant::now() < deadline,
                    "{} never appeared",
                    path.display()
                );
                std::thread::sleep(std::time::Duration::from_millis(1));
            }
        };
        if let Ok(dir) = std::env::var(SECOND_WRITER) {
            let dir = std::path::PathBuf::from(dir);
            let store = Store::open(&dir.join("workspace.sqlite3")).unwrap();
            std::fs::write(dir.join("ready"), "").unwrap();
            wait_for(&dir.join("go"));
            for i in 0..APPENDS_EACH {
                store.append_run(&run(&format!("second {i}"))).unwrap();
            }
            return;
        }

        let (store, dir) = store();
        let second = std::process::Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "store::ledger_tests::two_processes_appending_at_once_both_keep_every_run_in_one_chain",
                "--test-threads",
                "1",
                "--nocapture",
            ])
            .env(SECOND_WRITER, dir.path())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .spawn()
            .unwrap();
        wait_for(&dir.path().join("ready"));
        std::fs::write(dir.path().join("go"), "").unwrap();
        let mut lost = Vec::new();
        for i in 0..APPENDS_EACH {
            if let Err(e) = store.append_run(&run(&format!("first {i}"))) {
                lost.push(e.to_string());
            }
        }
        let out = second.wait_with_output().unwrap();

        assert!(
            lost.is_empty(),
            "this process lost {} runs: {:?}",
            lost.len(),
            lost.first()
        );
        assert!(
            out.status.success(),
            "the second process lost a run: {}{}",
            String::from_utf8_lossy(&out.stdout),
            String::from_utf8_lossy(&out.stderr)
        );
        // Every intent submitted, each exactly once: a count alone would pass a lost row
        // beside a duplicated one.
        let mut stored: Vec<String> = store
            .all_runs()
            .unwrap()
            .into_iter()
            .map(|r| r.run.intent)
            .collect();
        let mut submitted: Vec<String> = (0..APPENDS_EACH)
            .flat_map(|i| [format!("first {i}"), format!("second {i}")])
            .collect();
        stored.sort();
        submitted.sort();
        assert_eq!(stored, submitted);
        assert!(
            matches!(store.verify_ledger().unwrap(), Verification::Intact { checked, .. } if checked == 2 * APPENDS_EACH)
        );
    }

    /// Fifty rows, then a second connection drops the delete trigger and runs `sql`, as
    /// something other than Tervin would: removing rows needs no knowledge of the seal.
    fn fifty_rows_then(sql: &str) -> (Store, tempfile::TempDir) {
        let (store, dir) = store();
        for i in 0..50 {
            store.append_run(&run(&format!("echo {i}"))).unwrap();
        }
        let other = Connection::open(dir.path().join("workspace.sqlite3")).unwrap();
        other
            .execute_batch(&format!("DROP TRIGGER runs_refuse_delete; {sql}"))
            .unwrap();
        drop(other);
        (store, dir)
    }

    #[test]
    fn a_ledger_cut_at_its_tail_is_named_as_ending_short_of_its_recorded_end() {
        let (store, _dir) = fifty_rows_then("DELETE FROM runs WHERE seq > 40;");
        let Verification::EndMismatch {
            checked,
            recorded_seq,
            last_seq,
            ..
        } = store.verify_ledger().unwrap()
        else {
            panic!("a ledger cut at its tail still verified intact");
        };
        assert_eq!((checked, recorded_seq, last_seq), (40, Some(50), Some(40)));
    }

    #[test]
    fn an_append_after_a_cut_keeps_the_evidence_of_the_cut() {
        let (store, _dir) = fifty_rows_then("DELETE FROM runs WHERE seq > 40;");
        store.append_run(&run("echo after")).unwrap();
        let Verification::EndMismatch {
            checked,
            recorded_seq,
            last_seq,
            ..
        } = store.verify_ledger().unwrap()
        else {
            panic!("an append after the cut wrote over its evidence");
        };
        assert_eq!((checked, recorded_seq, last_seq), (41, Some(50), Some(41)));
    }

    #[test]
    fn a_ledger_whose_recorded_end_was_removed_is_not_intact() {
        let (store, _dir) =
            fifty_rows_then("DELETE FROM runs WHERE seq > 40; DELETE FROM runs_head;");
        let Verification::EndMismatch {
            recorded_seq,
            last_seq,
            ..
        } = store.verify_ledger().unwrap()
        else {
            panic!("a cut that took the recorded end with it verified intact");
        };
        assert_eq!((recorded_seq, last_seq), (None, Some(40)));
    }

    #[test]
    fn a_ledger_emptied_but_still_recording_an_end_is_not_intact() {
        let (store, _dir) = fifty_rows_then("DELETE FROM runs;");
        let Verification::EndMismatch {
            checked,
            recorded_seq,
            last_seq,
            ..
        } = store.verify_ledger().unwrap()
        else {
            panic!("an emptied ledger verified intact");
        };
        assert_eq!((checked, recorded_seq, last_seq), (0, Some(50), None));
    }

    #[test]
    fn an_append_keeps_a_recorded_end_that_names_another_row() {
        // Review finding 1: the append compared seq and hash only, so a record whose run id
        // had been changed was written over by the next append and read intact again.
        let (store, dir) = store();
        for intent in ["ls", "pwd", "id"] {
            store.append_run(&run(intent)).unwrap();
        }
        Connection::open(dir.path().join("workspace.sqlite3"))
            .unwrap()
            .execute_batch("UPDATE runs_head SET run_id = 'other';")
            .unwrap();
        store.append_run(&run("whoami")).unwrap();
        assert!(matches!(
            store.verify_ledger().unwrap(),
            Verification::EndMismatch { .. }
        ));
    }

    #[test]
    fn a_row_appended_by_a_writer_that_knows_nothing_of_the_end_still_moves_it() {
        // Review finding 2: a schema-2 process already holding the file open appends with
        // no knowledge of `runs_head`, and a legitimate ledger read as ending short.
        let (store, dir) = store();
        for intent in ["ls", "pwd", "id"] {
            store.append_run(&run(intent)).unwrap();
        }
        let tail = store.all_runs().unwrap().pop().unwrap();
        let mut older = run("written by an older build");
        older.id = older.marked_id();
        let hash = older.seal(&tail.hash);
        Connection::open(dir.path().join("workspace.sqlite3"))
            .unwrap()
            .execute(
                "INSERT INTO runs (id, seq, actor_kind, actor_name, intent, cwd, repo_root,
                                   branch, started_at, ended_at, exit_code, outcome, gate,
                                   prev_hash, hash)
                 VALUES (?1, 4, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
                params![
                    older.id.as_str(),
                    older.actor.kind(),
                    older.actor.name(),
                    older.intent,
                    older.cwd,
                    older.repo_root,
                    older.branch,
                    rfc3339(&older.started_at),
                    rfc3339(&older.ended_at),
                    older.exit_code,
                    older.outcome.as_str(),
                    older.gate.as_str(),
                    tail.hash,
                    hash,
                ],
            )
            .unwrap();
        assert!(
            matches!(store.verify_ledger().unwrap(), Verification::Intact { checked, .. } if checked == 4)
        );
    }

    #[test]
    fn a_ledger_that_was_never_written_is_intact_and_records_no_end() {
        let (store, _dir) = store();
        assert!(
            matches!(store.verify_ledger().unwrap(), Verification::Intact { checked, .. } if checked == 0)
        );
    }

    /// Three rows, the second with `column` set to `word` behind the store's back.
    fn second_row_reading(column: &str, word: &str) -> (Store, tempfile::TempDir) {
        let (store, dir) = store();
        for intent in ["ls", "pwd", "id"] {
            store.append_run(&run(intent)).unwrap();
        }
        let other = Connection::open(dir.path().join("workspace.sqlite3")).unwrap();
        other
            .execute_batch(&format!(
                "DROP TRIGGER runs_refuse_update; UPDATE runs SET {column} = '{word}' WHERE seq = 2;"
            ))
            .unwrap();
        (store, dir)
    }

    #[test]
    fn a_word_this_build_cannot_read_is_never_read_as_a_known_one() {
        // #195 and #304: `observed`, `unobserved` and an outside tool were substituted, so
        // the row was drawn as something it never said and sealed over a word it never held.
        for (column, word, field) in [
            ("gate", "future_gate", "gate"),
            ("outcome", "paused", "outcome"),
            ("actor_kind", "scheduler", "actor kind"),
        ] {
            let (store, _dir) = second_row_reading(column, word);
            let second = &store.all_runs().unwrap()[1].run;
            assert_eq!(second.unreadable_field(), Some(field), "{column}");
            let Verification::Unreadable {
                checked,
                at_seq,
                field: named,
                ..
            } = store.verify_ledger().unwrap()
            else {
                panic!("a row whose {column} this build cannot read was verified");
            };
            assert_eq!((checked, at_seq, named.as_str()), (1, 2, field));
        }
    }

    #[test]
    fn a_calls_gate_is_its_own_latest_decision_and_never_another_calls() {
        // #303: the decision is found by the host's call id, never by the command's text.
        let (store, _dir) = store();
        let (thread, other) = (ThreadId::new(), ThreadId::new());
        let row = |thread: &ThreadId, call: &str, word: &str| {
            store
                .append_call_audit(
                    Some(thread),
                    "tervin",
                    "echo ok",
                    "decided",
                    Some(word),
                    None,
                    None,
                    None,
                    None,
                    Some(call),
                )
                .unwrap();
        };
        row(&thread, "a", "held");
        assert_eq!(store.gate_of_call(&thread, "a").unwrap(), None);
        row(&thread, "a", "approved");
        row(&thread, "b", "denied");
        // Review round 1: a late approval the agent never heard is not the call's decision.
        for word in ["held", "unanswered", "approved", "undelivered"] {
            row(&thread, "late", word);
        }
        assert_eq!(
            store.gate_of_call(&thread, "late").unwrap(),
            Some(Gate::EnforcedUnanswered)
        );
        row(&other, "a", "denied");
        store
            .append_audit(
                Some(&thread),
                "tervin",
                "echo ok",
                "decided",
                Some("denied"),
                None,
                None,
                None,
                None,
            )
            .unwrap();
        assert_eq!(
            store.gate_of_call(&thread, "a").unwrap(),
            Some(Gate::EnforcedAllow)
        );
        assert_eq!(
            store.gate_of_call(&thread, "b").unwrap(),
            Some(Gate::EnforcedDeny)
        );
        assert_eq!(store.gate_of_call(&thread, "c").unwrap(), None);
        // #651: a refusal passed on, or not, and never known to have stopped the call; and an
        // unanswered hold told to the runtime as one (#660).
        for (call, said, told) in [
            ("d", "denied", "delivered"),
            ("e", "denied", "undelivered"),
            ("f", "unanswered", "delivered"),
            ("g", "unanswered", "undelivered"),
        ] {
            row(&thread, call, said);
            row(&thread, call, told);
            assert_eq!(
                store.gate_of_call(&thread, call).unwrap(),
                Some(Gate::Observed),
                "{told}"
            );
        }
        // #688: an approval's `undelivered` carries its scope and is about the approval alone,
        // whichever refusal came between; a refusal's own delivery row still says it was seen.
        let scoped = |call: &str, word: &str, scope: Option<&str>| {
            store
                .append_call_audit(
                    Some(&thread),
                    "tervin",
                    "echo ok",
                    "decided",
                    Some(word),
                    None,
                    scope,
                    None,
                    None,
                    Some(call),
                )
                .unwrap();
        };
        let once = Some("once");
        for (call, rows, gate) in [
            (
                "h",
                &[
                    ("approved", once),
                    ("unanswered", None),
                    ("undelivered", once),
                ][..],
                Some(Gate::EnforcedUnanswered),
            ),
            (
                "i",
                &[
                    ("approved", once),
                    ("unanswered", None),
                    ("delivered", None),
                    ("undelivered", once),
                ][..],
                Some(Gate::Observed),
            ),
            (
                "j",
                &[
                    ("approved", once),
                    ("unanswered", None),
                    ("undelivered", once),
                    ("undelivered", None),
                ][..],
                Some(Gate::Observed),
            ),
            (
                "k",
                &[
                    ("unanswered", None),
                    ("delivered", None),
                    ("approved", once),
                    ("undelivered", once),
                ][..],
                Some(Gate::Observed),
            ),
            (
                "l",
                &[("held", None), ("approved", once), ("undelivered", once)][..],
                None,
            ),
        ] {
            for (word, scope) in rows {
                scoped(call, word, *scope);
            }
            assert_eq!(store.gate_of_call(&thread, call).unwrap(), gate, "{call}");
        }
    }

    #[test]
    fn an_edit_the_reader_would_normalise_away_is_not_intact() {
        // #646: each of these decoded to the Run that was sealed, so the recomputed seal
        // matched a row that is no longer on disk.
        for edit in [
            "UPDATE runs SET actor_name = 'someone' WHERE seq = 2",
            "UPDATE runs SET exit_code = 2147483648 WHERE seq = 2",
            "UPDATE runs SET started_at = replace(started_at, '+00:00', 'Z') WHERE seq = 2",
            "UPDATE runs SET ended_at = replace(ended_at, '+00:00', '-00:00') WHERE seq = 2",
        ] {
            let (store, dir) = store();
            for intent in ["ls", "pwd", "id"] {
                let mut quiet = run(intent);
                quiet.actor = Actor::Human;
                quiet.exit_code = None;
                quiet.outcome = Outcome::Unobserved;
                quiet.gate = Gate::Observed;
                store.append_run(&quiet).unwrap();
            }
            let other = Connection::open(dir.path().join("workspace.sqlite3")).unwrap();
            other
                .execute_batch("DROP TRIGGER runs_refuse_update;")
                .unwrap();
            assert_eq!(other.execute(edit, []).unwrap(), 1, "{edit}");
            let Verification::Broken {
                checked, at_seq, ..
            } = store.verify_ledger().unwrap()
            else {
                panic!("{edit} verified as the row that was sealed");
            };
            assert_eq!((checked, at_seq), (1, 2), "{edit}");
        }
    }

    #[test]
    fn a_row_sealed_over_a_known_word_and_changed_to_an_unknown_one_is_not_intact() {
        // #304's input: `unobserved` changed to `paused` read back as `unobserved`, the
        // word it was sealed over, and the edit verified intact.
        let (store, _dir) = store();
        let mut quiet = run("sleep 1");
        quiet.outcome = Outcome::Unobserved;
        quiet.gate = Gate::Observed;
        store.append_run(&quiet).unwrap();
        let other = Connection::open(_dir.path().join("workspace.sqlite3")).unwrap();
        other
            .execute_batch(
                "DROP TRIGGER runs_refuse_update; UPDATE runs SET outcome = 'paused' WHERE seq = 1;",
            )
            .unwrap();
        assert!(!matches!(
            store.verify_ledger().unwrap(),
            Verification::Intact { .. }
        ));
    }

    #[test]
    fn a_row_this_build_cannot_read_is_never_appended() {
        let (store, _dir) = store();
        for row in [
            Run {
                gate: Gate::Unreadable,
                ..run("ls")
            },
            Run {
                outcome: Outcome::Unreadable,
                ..run("ls")
            },
            Run {
                actor: Actor::Unreadable,
                ..run("ls")
            },
        ] {
            assert!(matches!(
                store.append_run(&row),
                Err(StoreError::Invalid(_))
            ));
        }
        assert!(store.all_runs().unwrap().is_empty());
    }

    #[test]
    fn a_row_edited_behind_the_stores_back_is_named_when_the_ledger_is_checked() {
        // The threat the seal is actually for: something that is not Tervin editing the
        // file. The triggers are dropped first, because an attacker with write access can
        // do that too — and the claim is that the *seal* catches it even then.
        let (store, _dir) = store();
        store.append_run(&run("ls")).unwrap();
        let second = store.append_run(&run("rm -rf /tmp/x")).unwrap();
        store.append_run(&run("git status")).unwrap();

        {
            let conn = store.conn.lock();
            conn.execute_batch("DROP TRIGGER runs_refuse_update;")
                .unwrap();
            conn.execute(
                "UPDATE runs SET intent = 'echo harmless' WHERE id = ?1",
                params![second.run.id.as_str()],
            )
            .unwrap();
        }

        let Verification::Broken { at_seq, run_id, .. } = store.verify_ledger().unwrap() else {
            panic!("an edit made outside the store went unnoticed");
        };
        assert_eq!(at_seq, 2);
        assert_eq!(run_id, second.run.id);
    }

    #[test]
    fn an_absent_column_made_empty_is_named_when_the_ledger_is_checked() {
        for column in [
            "parent_id",
            "repo_root",
            "worktree",
            "branch",
            "thread_id",
            "block_id",
            "cost",
        ] {
            let (store, _dir) = store();
            let mut sparse = run("ls");
            sparse.repo_root = None;
            sparse.worktree = None;
            sparse.branch = None;
            let sealed = store.append_run(&sparse).unwrap();
            assert!(
                store.append_run(&sealed.run).is_err(),
                "one run went in twice"
            );
            let conn = store.conn.lock();
            let edited = conn
                .execute_batch("DROP TRIGGER runs_refuse_update;")
                .and_then(|()| {
                    conn.execute(
                        &format!("UPDATE runs SET {column} = '' WHERE {column} IS NULL"),
                        [],
                    )
                })
                .unwrap();
            assert_eq!(edited, 1, "{column} was not absent to begin with");
            drop(conn);
            assert!(
                matches!(
                    store.verify_ledger().unwrap(),
                    Verification::Broken { at_seq: 1, .. }
                ),
                "an edit to {column} verified"
            );
        }
    }

    #[test]
    fn a_refusal_is_in_the_ledger_rather_than_missing_from_it() {
        // A record only of what executed would be a record with the refusals edited out,
        // and "an agent asked to do this and was told no" is exactly what somebody opens
        // the ledger to find.
        let (store, _dir) = store();
        let mut refused = run("rm -rf /");
        refused.outcome = Outcome::Refused;
        refused.gate = Gate::EnforcedDeny;
        refused.exit_code = None;
        store.append_run(&refused).unwrap();

        let back = store.recent_runs(1).unwrap();
        assert_eq!(back[0].run.outcome, Outcome::Refused);
        assert_eq!(back[0].run.gate, Gate::EnforcedDeny);
        assert_eq!(
            back[0].run.exit_code, None,
            "nothing ran, so nothing exited"
        );
    }

    #[test]
    fn every_field_survives_the_round_trip_including_the_ones_that_are_absent() {
        // A positional reader against a column list is the pair that silently
        // mis-assigns fields when a column is added in the middle — and the fields here
        // are the command line, the directory and the gate.
        let (store, _dir) = store();
        let parent = tervin_core::RunId::new();
        let mut full = run("cargo test --workspace");
        full.parent_id = Some(parent.clone());
        full.actor = Actor::External {
            tool: "some-script".to_string(),
        };
        full.worktree = Some("/tmp/project/.worktrees/thr1".to_string());
        full.exit_code = Some(101);
        full.outcome = Outcome::Failed;
        full.gate = Gate::Observed;
        full.thread_id = Some(tervin_core::ThreadId::new());
        full.block_id = Some(tervin_core::BlockId::new());
        full.cost_json = Some(r#"{"total_cost_usd":0.12}"#.to_string());
        store.append_run(&full).unwrap();
        full.id = full.marked_id();

        let mut sparse = Run {
            parent_id: None,
            repo_root: None,
            worktree: None,
            branch: None,
            exit_code: None,
            outcome: Outcome::Unobserved,
            thread_id: None,
            block_id: None,
            cost_json: None,
            ..run("a shell that went away")
        };
        store.append_run(&sparse).unwrap();
        sparse.id = sparse.marked_id();

        let back = store.recent_runs(10).unwrap();
        // Newest first.
        assert_eq!(back[1].run, full);
        assert_eq!(back[0].run, sparse);
        assert!(
            matches!(store.verify_ledger().unwrap(), Verification::Intact { checked, .. } if checked == 2)
        );
    }

    #[test]
    fn an_empty_ledger_verifies_rather_than_erroring() {
        // A fresh profile, where nothing has run. An error here would teach somebody the
        // seal is unreliable before they had used the product at all.
        let (store, _dir) = store();
        assert!(
            matches!(store.verify_ledger().unwrap(), Verification::Intact { checked, .. } if checked == 0)
        );
    }

    /// A workspace database as a build that had never heard of `task_id` or `spec_hash`
    /// left it, committed as the bytes that build wrote.
    ///
    /// **Made before the canonical form was touched, and by the code that predates it.**
    /// It was written at ab4d001 by a throwaway `tests/` binary that opened a `Store`,
    /// appended six runs through `Store::append_run` and copied the file here: a person
    /// at a prompt with nothing gating them, an agent's turn with a Thread, a Block, a
    /// cost and an enforceable allow, a refusal that never ran, a trigger in a worktree
    /// whose end nobody saw, a self-reported external tool under a parent run with a
    /// newline and a curly quote in its intent, and a sparse row with every optional
    /// field absent. The ids and the timestamps are fixed, so the same code at that
    /// commit produces the same seals again.
    ///
    /// A fixture generated by the code it is meant to test is worth nothing, and this
    /// file says on its own face that it is not one:
    /// `a_ledger_written_before_these_columns_existed_still_verifies` reads its
    /// `user_version` and its `runs` columns before opening it, and a database written
    /// after this commit carries a 2 and two more columns. It is binary, which no
    /// reviewer can read in a diff, so it is `sqlite3 <path> .dump` that shows what is in
    /// it; `CLAUDE.md`'s NUL sweep walks `*.rs`, `*.ts` and `*.tsx` and does not reach
    /// here.
    const LEDGER_SCHEMA_1: &str = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/tests/fixtures/ledger-schema-1.sqlite3"
    );

    /// The fixture copied somewhere writable, because opening one migrates it.
    ///
    /// `Store::open` sets the journal mode, adds the two columns and stamps the version,
    /// so a test that opened the committed file would rewrite the evidence it exists to
    /// hold and would pass a second time for the wrong reason.
    fn schema_1_ledger() -> (PathBuf, tempfile::TempDir) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("workspace.sqlite3");
        std::fs::copy(LEDGER_SCHEMA_1, &path).unwrap();
        (path, dir)
    }

    #[test]
    fn a_ledger_written_before_these_columns_existed_still_verifies() {
        // **The test this whole change exists for.** `Run::canonical` is positional and
        // carries no version, so two fields appended unconditionally would change the
        // bytes of every row ever sealed and every ledger on every machine would report
        // itself broken at seq 1, which reads as tampering in the one record the product
        // asks to be believed about, caused by an upgrade. The fields are pushed only
        // where they are present, and this is a real file written before they existed,
        // opened and migrated by the build that has them.
        let (path, _dir) = schema_1_ledger();

        // Read first, so the claim about the fixture's provenance is made against the
        // file as committed rather than against what the open below turns it into.
        {
            let conn = Connection::open(&path).unwrap();
            let version: i64 = conn
                .pragma_query_value(None, "user_version", |row| row.get(0))
                .unwrap();
            assert_eq!(version, 1, "the fixture was not written at schema 1");
            let columns = conn
                .prepare("SELECT name FROM pragma_table_info('runs')")
                .unwrap()
                .query_map([], |row| row.get::<_, String>(0))
                .unwrap()
                .collect::<rusqlite::Result<Vec<_>>>()
                .unwrap();
            assert_eq!(columns.len(), 20);
            for absent in ["task_id", "spec_hash"] {
                assert!(
                    !columns.contains(&absent.to_string()),
                    "the fixture already has {absent}, so it was written after this change"
                );
            }
        }

        let store = Store::open(&path).unwrap();
        assert!(
            matches!(store.verify_ledger().unwrap(), Verification::Intact { checked, .. } if checked == 6),
            "a ledger written before these columns existed no longer verifies"
        );

        // The rows are the old ones rather than a table the migration recreated, and
        // the two new columns are absent on every one of them, which is what makes them
        // seal to the bytes they sealed to then.
        let rows = store.all_runs().unwrap();
        assert_eq!(rows[0].run.id.as_str(), "run_fixture_01");
        assert_eq!(rows[0].prev_hash, crate::run::GENESIS);
        // Checked rather than assumed, because the rule that no sealed field carries a
        // NUL is now asked at verification and would fail a real ledger that broke it.
        // These six rows are the evidence available here that rows Tervin actually
        // writes are clean; they are not evidence about anybody else's file, and a file
        // that does hold one is meant to stop verifying, since such a row cannot be
        // sealed unambiguously and its attribution is what an attacker would move.
        for row in &rows {
            assert_eq!(
                row.run.field_carrying_the_separator(),
                None,
                "the fixture's own row {} carries the separator",
                row.seq
            );
        }
        assert!(rows.iter().all(|r| r.run.task_id.is_none()));
        assert!(rows.iter().all(|r| r.run.spec_hash.is_none()));
        assert_eq!(
            rows[4].run.intent,
            "deploy \u{201c}staging\u{201d}\nmake release"
        );

        // The upgrade is the whole of what an existing file gets, and it has to be able
        // to take a new row beside the old ones without the chain noticing a seam.
        let mut caused = run("cargo build");
        caused.task_id = Some(tervin_core::TaskId::from_external("task_seven"));
        caused.spec_hash = Some("a".repeat(64));
        store.append_run(&caused).unwrap();
        assert!(
            matches!(store.verify_ledger().unwrap(), Verification::Intact { checked, .. } if checked == 7)
        );
    }

    /// A ledger as the build before spec 005's Role columns left it, at schema 3: the
    /// archived fixture `tests/fixtures/schema/fixtures.toml` describes, whose rows name a
    /// Task and a Spec inside the seal.
    const LEDGER_SCHEMA_3: &str = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/tests/fixtures/schema/v3.sqlite3"
    );

    #[test]
    fn a_ledger_written_at_schema_three_verifies_intact_after_the_upgrade() {
        // Spec 005 T010. The Role is pushed into the seal only where it is present, so the
        // task-launch rows sealed before the field existed keep their bytes. This is a file
        // that build wrote, opened by this one, not a row built here to look like one.
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("workspace.sqlite3");
        std::fs::copy(LEDGER_SCHEMA_3, &path).unwrap();
        {
            let conn = Connection::open(&path).unwrap();
            let version: i64 = conn
                .pragma_query_value(None, "user_version", |row| row.get(0))
                .unwrap();
            assert_eq!(version, 3, "the fixture was not written at schema 3");
            let columns = conn
                .prepare("SELECT name FROM pragma_table_info('runs')")
                .unwrap()
                .query_map([], |row| row.get::<_, String>(0))
                .unwrap()
                .collect::<rusqlite::Result<Vec<_>>>()
                .unwrap();
            for absent in ["role_id", "role_name"] {
                assert!(
                    !columns.contains(&absent.to_string()),
                    "the fixture already has {absent}"
                );
            }
        }
        let store = Store::open(&path).unwrap();
        assert_eq!(
            Store::schema_version(&store.conn.lock()).unwrap(),
            SCHEMA_VERSION
        );
        assert!(
            matches!(store.verify_ledger().unwrap(), Verification::Intact { checked, .. } if checked == 3),
            "a ledger written at schema 3 no longer verifies"
        );
        let rows = store.all_runs().unwrap();
        assert!(rows[1].run.task_id.is_some() && rows[2].run.spec_hash.is_some());
        assert!(rows
            .iter()
            .all(|r| r.run.role_id.is_none() && r.run.role_name.is_none()));

        // A launch under a Role appends beside them without the chain noticing a seam, and
        // reads back carrying its Role.
        let launched = run("task launch")
            .caused_by(Some(tervin_core::TaskId::from_external("task_four")), None)
            .unwrap()
            .launched_as(
                Some(tervin_core::RoleId::from("role_t".to_string())),
                Some("tester".to_string()),
            )
            .unwrap();
        store.append_run(&launched).unwrap();
        assert!(
            matches!(store.verify_ledger().unwrap(), Verification::Intact { checked, .. } if checked == 4)
        );
        let back = store.recent_runs(1).unwrap();
        assert_eq!(
            back[0].run.role_id.as_ref().map(|r| r.as_str()),
            Some("role_t")
        );
        assert_eq!(back[0].run.role_name.as_deref(), Some("tester"));
    }

    #[test]
    fn a_role_edited_in_the_file_breaks_the_seal_at_its_row() {
        // Inside the chain, not beside it: a Run re-attributed to another Role, or stripped
        // of one, in the database with nothing resealed is named at that row.
        for edit in [
            "UPDATE runs SET role_name = 'coder' WHERE seq = 1",
            "UPDATE runs SET role_id = 'role_u' WHERE seq = 1",
            "UPDATE runs SET role_id = NULL, role_name = NULL WHERE seq = 1",
        ] {
            let (store, _dir) = store();
            let launched = run("task launch")
                .launched_as(
                    Some(tervin_core::RoleId::from("role_t".to_string())),
                    Some("tester".to_string()),
                )
                .unwrap();
            store.append_run(&launched).unwrap();
            {
                let conn = store.conn.lock();
                conn.execute_batch("DROP TRIGGER runs_refuse_update;")
                    .unwrap();
                conn.execute_batch(edit).unwrap();
            }
            assert!(
                matches!(
                    store.verify_ledger().unwrap(),
                    Verification::Broken { at_seq: 1, .. }
                ),
                "{edit} still verified"
            );
        }
    }

    #[test]
    fn the_schema_is_four_so_a_schema_three_build_refuses_a_file_this_one_wrote() {
        // The Role columns are inside the seal, so a schema-3 build that opened a file this
        // one wrote would reseal a Role row without them and call the ledger tampered. The
        // number is what stops it at open; the refusal itself is
        // `a_database_from_a_newer_build_is_refused_rather_than_opened`. A schema-3 process
        // already holding the file open is not stopped by it (spec 005 review).
        assert_eq!(SCHEMA_VERSION, 4);
        assert!(UPGRADES.iter().all(|(step, _)| *step <= SCHEMA_VERSION));
    }

    #[test]
    fn the_two_new_columns_agree_across_the_three_places_that_are_positional() {
        // `RUN_COLUMNS`, `run_from_row`'s hand-indexed read and `append_run`'s INSERT
        // agree by position and by nothing else, so a column added to one and not the
        // others mis-assigns a field silently, and the fields either side of these two
        // are the seal itself. A row written and read back carrying what it was given is
        // what says the three agree.
        let (store, _dir) = store();
        let mut caused = run("cargo test -p tervin-work");
        caused.task_id = Some(tervin_core::TaskId::from_external("task_0c3f"));
        caused.spec_hash = Some("bd1f".repeat(16));
        let sealed = store.append_run(&caused).unwrap();
        caused.id = caused.marked_id();

        let back = store.recent_runs(1).unwrap();
        assert_eq!(back[0].run, caused, "a field landed in the wrong column");
        assert_eq!(back[0].hash, sealed.hash);
        assert!(
            matches!(store.verify_ledger().unwrap(), Verification::Intact { checked, .. } if checked == 1),
            "what was read back does not reseal to what was written"
        );
    }

    #[test]
    fn a_task_id_carrying_the_separator_cannot_be_substituted_for_two_fields() {
        // **The forgery an adversarial review found, and the reason the two fields are
        // counted rather than only named.** A tag tells two ordinary values apart and
        // can do nothing about a delimiter carried inside one of them: with the values
        // alone, `task_id = "task_x\0spec_hash\0abc"` beside no spec hash produced the
        // same canonical bytes as `task_id = "task_x"` beside `spec_hash = "abc"`, so
        // one could be substituted for the other and the chain still verified. That is
        // changed attribution with no resealing, which is the one thing this table
        // exists to make impossible.
        //
        // Written as an edit made outside the store, because that is the seal's own
        // threat model: the guards in `Run::caused_by` and `append_run` stop Tervin
        // producing such a row, and neither is in the way of something else writing the
        // file.
        let (store, _dir) = store();
        let mut caused = run("cargo build");
        caused.task_id = Some(tervin_core::TaskId::from_external("task_x"));
        caused.spec_hash = Some("abc".to_string());
        let sealed = store.append_run(&caused).unwrap();

        {
            let conn = store.conn.lock();
            conn.execute_batch("DROP TRIGGER runs_refuse_update;")
                .unwrap();
            conn.execute(
                "UPDATE runs SET task_id = ?1, spec_hash = NULL WHERE id = ?2",
                params!["task_x\u{0}spec_hash\u{0}abc", sealed.run.id.as_str()],
            )
            .unwrap();
        }

        // The substitution has to have survived storage for the rest of this to mean
        // anything: SQLite keeps a NUL inside a TEXT value, and so does the reader.
        let back = store.all_runs().unwrap();
        assert_eq!(
            back[0].run.task_id.as_ref().map(|t| t.as_str()),
            Some("task_x\u{0}spec_hash\u{0}abc"),
            "the NUL did not survive the round trip, so this test proves nothing"
        );
        assert!(back[0].run.spec_hash.is_none());

        // `Unsealable` rather than `Broken`, and the difference is the honest one: this
        // row's hash agrees with its own bytes, because those bytes are what the other
        // arrangement sealed. Nothing here observed a change to it. What is true is that
        // its seal cannot decide, and that is what the answer says.
        let Verification::Unsealable { at_seq, field, .. } = store.verify_ledger().unwrap() else {
            panic!("a run's attribution was rewritten and the chain still verified");
        };
        assert_eq!(at_seq, 1);
        assert_eq!(field, "task_id");
    }

    #[test]
    fn a_cost_carrying_a_counted_suffix_cannot_stand_in_for_the_fields_after_it() {
        // **The second forgery the review found, one field to the left of the first.**
        // Counting makes the two new fields unambiguous among themselves and cannot
        // defend them from the field in front of them, because that one is separated and
        // not counted: its own bytes can spell a well-formed counted sequence. A row with
        // no cost, `task_id = "task_x"` and `spec_hash = "abc"` has exactly the canonical
        // bytes of a row whose cost is "\0task_id\06\0task_x\0spec_hash\03\0abc" and whose
        // attribution is cleared, so an edit made outside the product erases which Task
        // caused a run with nothing resealed.
        //
        // What closes it is the rule that no field entering the canonical form may carry
        // the separator, checked at verification as well as on the way in. A check that
        // only ran on the way in could not see this at all: the row was written clean.
        let (store, _dir) = store();
        let mut caused = run("cargo build");
        caused.cost_json = None;
        caused.task_id = Some(tervin_core::TaskId::from_external("task_x"));
        caused.spec_hash = Some("abc".to_string());
        let sealed = store.append_run(&caused).unwrap();
        assert!(
            matches!(store.verify_ledger().unwrap(), Verification::Intact { checked, .. } if checked == 1),
            "the row this test moves was not intact to begin with"
        );

        {
            let conn = store.conn.lock();
            conn.execute_batch("DROP TRIGGER runs_refuse_update;")
                .unwrap();
            conn.execute(
                "UPDATE runs SET cost = ?1, task_id = NULL, spec_hash = NULL WHERE id = ?2",
                params![
                    "\u{0}task_id\u{0}6\u{0}task_x\u{0}spec_hash\u{0}3\u{0}abc",
                    sealed.run.id.as_str()
                ],
            )
            .unwrap();
        }

        let back = store.all_runs().unwrap();
        assert!(
            back[0].run.task_id.is_none() && back[0].run.spec_hash.is_none(),
            "the attribution was not cleared, so this test proves nothing"
        );
        assert!(
            back[0]
                .run
                .cost_json
                .as_deref()
                .is_some_and(|c| c.contains('\u{0}')),
            "the NUL did not survive the round trip, so this test proves nothing"
        );

        let outcome = store.verify_ledger().unwrap();
        assert!(
            !matches!(outcome, Verification::Intact { .. }),
            "a run's attribution was erased through the field in front of it and the \
             chain still verified: {outcome:?}"
        );
    }

    #[test]
    fn the_ledger_refuses_a_row_whose_task_or_spec_is_an_empty_string() {
        // `Run::caused_by` refuses the same pair, and this is the guard that holds when
        // nobody went through it: every field on `Run` is public, a struct literal can
        // set one directly, and `append_run` is the only door into the table. A stored
        // `Some("")` would seal over a field whose whole content is absence, and the
        // first thing that normalised it to NULL on the way in or out would break that
        // row's seal and report the file tampered with.
        let (store, _dir) = store();
        let mut empty_task = run("ls");
        empty_task.task_id = Some(tervin_core::TaskId::from_external(""));
        let Err(StoreError::Invalid(message)) = store.append_run(&empty_task) else {
            panic!("a row with an empty task id was written to the ledger");
        };
        assert!(
            message.contains("task"),
            "the refusal should say which: {message}"
        );

        let mut empty_spec = run("ls");
        empty_spec.spec_hash = Some(String::new());
        assert!(matches!(
            store.append_run(&empty_spec),
            Err(StoreError::Invalid(_))
        ));

        assert!(
            store.recent_runs(10).unwrap().is_empty(),
            "a refused row reached the table anyway"
        );
    }

    #[test]
    fn the_ledger_refuses_a_time_it_could_not_read_back() {
        // #384: under chrono a year-10000 time rendered `+10000-…`, which `parse_ts` could
        // not read, so the untouched row verified `Broken`. jiff's range ends in 9999, so
        // such a time can no longer be built at all (#386).
        let (store, _dir) = store();
        let last_second = Timestamp::from(jiff::Timestamp::MAX);
        assert!(last_second
            .checked_add(SignedDuration::from_secs(1))
            .is_none());

        // The last second the reader can parse is still recorded, and verifies.
        let mut last = run("ls");
        last.ended_at = last_second;
        store.append_run(&last).unwrap();
        assert!(matches!(
            store.verify_ledger().unwrap(),
            Verification::Intact { checked: 1, .. }
        ));
    }

    #[test]
    fn a_run_lookup_returns_only_the_named_sealed_row_and_preserves_every_field() {
        let (store, _dir) = store();
        let mut selected = run("selected");
        selected.parent_id = Some(tervin_core::RunId::from_external(""));
        selected.thread_id = Some(ThreadId::from_external(""));
        selected.block_id = Some(BlockId::from_external(""));
        selected.repo_root = Some(String::new());
        selected.worktree = Some(String::new());
        selected.branch = Some(String::new());
        selected.cost_json = Some(" { \"tokens\" : 2 } \n".to_string());
        let mut sealed = store.append_run(&selected).unwrap();
        let other = store.append_run(&run("unrelated")).unwrap();
        assert_ne!(
            sealed.run.id, other.run.id,
            "the fixture needs two distinct runs"
        );

        // A pre-existing row may carry values today's writer refuses. Reading it must
        // preserve the bytes its seal covers, even if another program wrote the row.
        selected.task_id = Some(tervin_core::TaskId::from_external(""));
        selected.spec_hash = Some(String::new());
        selected.id = sealed.run.id.clone();
        sealed.run = selected;
        sealed.hash = sealed.run.seal(&sealed.prev_hash);
        {
            let conn = store.conn.lock();
            conn.execute_batch("DROP TRIGGER runs_refuse_update;")
                .unwrap();
            conn.execute(
                "UPDATE runs SET task_id = '', spec_hash = '', hash = ?1 WHERE id = ?2",
                params![sealed.hash, sealed.run.id.as_str()],
            )
            .unwrap();
        }

        let back = store.get_run(&sealed.run.id).unwrap().unwrap();
        assert_eq!(back.run, sealed.run);
        assert_eq!(back.seq, sealed.seq);
        assert_eq!(back.prev_hash, sealed.prev_hash);
        assert_eq!(back.hash, sealed.hash);
        assert_eq!(back.run.seal(&back.prev_hash), back.hash);
        assert!(store.get_run(&tervin_core::RunId::new()).unwrap().is_none());
        let listed = store.list_runs(None, None, 2, None).unwrap();
        assert_eq!(
            listed[1].run, sealed.run,
            "listing also preserves sealed fields"
        );
    }

    #[test]
    fn run_filters_select_task_and_spec_separately_and_together_newest_first() {
        let (store, _dir) = store();
        let task_a = tervin_core::TaskId::from_external("task_a");
        let task_b = tervin_core::TaskId::from_external("task_b");
        let cases = [
            (None, None),
            (Some(task_a.clone()), Some("spec_a")),
            (Some(task_b.clone()), Some("spec_a")),
            (Some(task_a.clone()), Some("spec_b")),
            (Some(task_a.clone()), Some("spec_a")),
        ];
        for (task_id, spec_hash) in cases {
            let mut row = run("filtered");
            row.task_id = task_id;
            row.spec_hash = spec_hash.map(str::to_string);
            store.append_run(&row).unwrap();
        }
        let seqs = |rows: Vec<crate::run::SealedRun>| {
            rows.into_iter().map(|row| row.seq).collect::<Vec<_>>()
        };
        assert_eq!(
            store.all_runs().unwrap().len(),
            5,
            "the fixture must distinguish both filters"
        );
        assert_eq!(
            seqs(store.list_runs(None, None, 200, None).unwrap()),
            [5, 4, 3, 2, 1]
        );
        assert_eq!(
            seqs(store.list_runs(Some(&task_a), None, 200, None).unwrap()),
            [5, 4, 2]
        );
        assert_eq!(
            seqs(store.list_runs(None, Some("spec_a"), 200, None).unwrap()),
            [5, 3, 2]
        );
        assert_eq!(
            seqs(
                store
                    .list_runs(Some(&task_a), Some("spec_a"), 200, None)
                    .unwrap()
            ),
            [5, 2]
        );
        assert!(store
            .list_runs(Some(&task_b), Some("spec_b"), 200, None)
            .unwrap()
            .is_empty());
        assert!(store
            .list_runs(None, Some("' OR 1=1 --"), 200, None)
            .unwrap()
            .is_empty());
    }

    #[test]
    fn run_pages_use_an_exclusive_sequence_cursor_even_after_a_new_append() {
        let (store, _dir) = store();
        for intent in ["oldest", "middle", "newest"] {
            store.append_run(&run(intent)).unwrap();
        }
        let first = store.list_runs(None, None, 2, None).unwrap();
        assert_eq!(first.iter().map(|row| row.seq).collect::<Vec<_>>(), [3, 2]);
        store
            .append_run(&run("arrived after the first page"))
            .unwrap();
        let second = store.list_runs(None, None, 2, Some(first[1].seq)).unwrap();
        assert_eq!(second.iter().map(|row| row.seq).collect::<Vec<_>>(), [1]);
        assert!(store.list_runs(None, None, 2, Some(1)).unwrap().is_empty());
    }

    #[test]
    fn run_listing_refuses_a_limit_or_cursor_that_would_make_its_bound_untrue() {
        let (store, _dir) = store();
        for limit in [0, 201, u32::MAX] {
            assert!(matches!(
                store.list_runs(None, None, limit, None),
                Err(StoreError::Invalid(_))
            ));
        }
        for cursor in [0, -1, i64::MIN] {
            assert!(matches!(
                store.list_runs(None, None, 1, Some(cursor)),
                Err(StoreError::Invalid(_))
            ));
        }
        for limit in [1, 200] {
            assert!(store
                .list_runs(None, None, limit, Some(i64::MAX))
                .unwrap()
                .is_empty());
        }
    }

    fn assert_run_filter_indexes(store: &Store) {
        let conn = store.conn.lock();
        for (index, expected) in [
            ("runs_task_seq", vec!["task_id", "seq"]),
            ("runs_spec_seq", vec!["spec_hash", "seq"]),
            ("runs_task_spec_seq", vec!["task_id", "spec_hash", "seq"]),
        ] {
            let columns = conn
                .prepare("SELECT name FROM pragma_index_info(?1) ORDER BY seqno")
                .unwrap()
                .query_map(params![index], |row| row.get::<_, String>(0))
                .unwrap()
                .collect::<rusqlite::Result<Vec<_>>>()
                .unwrap();
            assert_eq!(
                columns, expected,
                "{index} must serve its filter and sequence cursor"
            );
        }
    }

    #[test]
    fn run_filter_indexes_exist_on_a_fresh_database() {
        let (store, _dir) = store();
        assert_run_filter_indexes(&store);
    }

    #[test]
    fn run_filter_indexes_are_added_when_a_current_database_reopens() {
        let (store, dir) = store();
        {
            let conn = store.conn.lock();
            assert_eq!(Store::schema_version(&conn).unwrap(), SCHEMA_VERSION);
            conn.execute_batch(
                "DROP INDEX IF EXISTS runs_task_seq;
                DROP INDEX IF EXISTS runs_spec_seq;
                DROP INDEX IF EXISTS runs_task_spec_seq;",
            )
            .unwrap();
            let count: i64 = conn
                .query_row(
                    "SELECT count(*) FROM sqlite_master WHERE type = 'index' AND name IN
                ('runs_task_seq', 'runs_spec_seq', 'runs_task_spec_seq')",
                    [],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(
                count, 0,
                "the fixture must lack the indexes before reopening"
            );
        }
        drop(store);
        assert_run_filter_indexes(&Store::open(&dir.path().join("workspace.sqlite3")).unwrap());
    }

    #[test]
    fn run_filter_indexes_are_created_after_schema_one_gains_their_columns() {
        let (path, _dir) = schema_1_ledger();
        {
            let conn = Connection::open(&path).unwrap();
            assert_eq!(Store::schema_version(&conn).unwrap(), 1);
            let columns: i64 = conn.query_row(
                "SELECT count(*) FROM pragma_table_info('runs') WHERE name IN ('task_id', 'spec_hash')",
                [], |r| r.get(0),
            ).unwrap();
            assert_eq!(
                columns, 0,
                "the fixture already has the columns whose migration must precede indexes"
            );
        }
        let store = Store::open(&path).unwrap();
        assert_run_filter_indexes(&store);
        assert!(
            matches!(store.verify_ledger().unwrap(), Verification::Intact { checked, .. } if checked == 6)
        );
    }

    #[test]
    fn every_run_filter_seeks_its_index_instead_of_scanning_the_ledger() {
        let (store, _dir) = store();
        let task = tervin_core::TaskId::from_external("task_a");
        for (task_id, spec_hash, index) in [
            (Some(&task), None, "runs_task_seq"),
            (None, Some("spec_a"), "runs_spec_seq"),
            (Some(&task), Some("spec_a"), "runs_task_spec_seq"),
        ] {
            let (sql, binds) = run_list_query(task_id, spec_hash, 200, Some(99)).unwrap();
            let conn = store.conn.lock();
            let plan = conn
                .prepare(&format!("EXPLAIN QUERY PLAN {sql}"))
                .unwrap()
                .query_map(params_from_iter(binds.iter()), |row| {
                    row.get::<_, String>(3)
                })
                .unwrap()
                .collect::<rusqlite::Result<Vec<_>>>()
                .unwrap()
                .join("\n");
            assert!(
                plan.contains(&format!("SEARCH runs USING INDEX {index}")),
                "{plan}"
            );
            assert!(
                !plan.contains("SCAN runs") && !plan.contains("TEMP B-TREE"),
                "{plan}"
            );
        }
    }
}

#[cfg(test)]
mod history_tests {
    use super::*;
    use tervin_core::{AgentIdentity, EventPayload, TervinEvent, Tier};

    fn agent() -> AgentIdentity {
        AgentIdentity::new("claude-code", "Claude Code", Tier::Structured)
    }

    /// An event at a chosen age, so retention can be tested without waiting.
    fn aged(payload: EventPayload, days_ago: i64) -> TervinEvent {
        let mut event = TervinEvent::new(agent(), "summary", payload);
        event.ts = tervin_core::now() - SignedDuration::from_hours(24 * days_ago);
        event.thread_id = Some(tervin_core::ThreadId::new());
        event
    }

    fn prompt(text: &str, days_ago: i64) -> TervinEvent {
        aged(
            EventPayload::UserPrompted {
                text: text.to_string(),
                attached: None,
            },
            days_ago,
        )
    }

    #[test]
    fn a_bounded_thread_read_counts_unreadable_rows_and_excludes_other_threads() {
        let store = Store::open_in_memory().unwrap();
        let thread = ThreadId::new();
        let other_thread = ThreadId::new();
        assert_ne!(thread, other_thread, "the fixture needs two Threads");
        let mut selected = prompt("selected", 0);
        selected.thread_id = Some(thread.clone());
        let mut unreadable = prompt("unreadable", 0);
        unreadable.thread_id = Some(thread.clone());
        let mut later = prompt("past the cap", 0);
        later.thread_id = Some(thread.clone());
        let mut other = prompt("unrelated", 0);
        other.thread_id = Some(other_thread.clone());
        for event in [&other, &selected, &unreadable, &later] {
            store.append_event(event, None).unwrap();
        }
        {
            let conn = store.conn.lock();
            conn.execute(
                "UPDATE events SET payload = 'invalid JSON' WHERE id = ?1",
                params![unreadable.id.as_str()],
            )
            .unwrap();
            let count: i64 = conn
                .query_row("SELECT count(*) FROM events", [], |r| r.get(0))
                .unwrap();
            assert_eq!(
                count, 4,
                "the fixture must retain an unreadable event beside three readable ones"
            );
        }
        let (events, rows_read) = store.thread_events_read(&thread, 2).unwrap();
        assert_eq!(
            rows_read, 2,
            "an unreadable row still consumes the read cap"
        );
        assert_eq!(
            events.iter().map(|event| &event.id).collect::<Vec<_>>(),
            [&selected.id]
        );
        assert!(events
            .iter()
            .all(|event| event.id != other.id && event.id != later.id));
        let (events, rows_read) = store.thread_events_read(&thread, 3).unwrap();
        assert_eq!(rows_read, 3);
        assert_eq!(
            events.iter().map(|event| &event.id).collect::<Vec<_>>(),
            [&selected.id, &later.id]
        );
        assert_eq!(store.thread_events(&thread, 2).unwrap().len(), 1);
        assert_eq!(store.thread_events_read(&ThreadId::new(), 2).unwrap().1, 0);
    }

    /// A Thread's events on disk, in the order given.
    fn long_thread(
        payloads: Vec<EventPayload>,
    ) -> (Store, tempfile::TempDir, ThreadId, Vec<String>) {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("workspace.sqlite3")).unwrap();
        let thread = ThreadId::new();
        let ids = payloads
            .into_iter()
            .map(|payload| {
                // Every one at the same instant: the order is the order of insertion.
                let mut event = aged(payload, 0);
                event.thread_id = Some(thread.clone());
                store.append_event(&event, None).unwrap();
                event.id.as_str().to_string()
            })
            .collect();
        (store, dir, thread, ids)
    }

    fn said(text: &str) -> EventPayload {
        EventPayload::AgentMessage {
            text: text.to_string(),
            is_reasoning: false,
            parent_tool_use_id: None,
        }
    }

    fn page_ids(page: &ThreadPage) -> Vec<String> {
        page.events
            .iter()
            .map(|event| event.id.as_str().to_string())
            .collect()
    }

    fn talk() -> Vec<String> {
        vec!["agent.message".to_string()]
    }

    #[test]
    fn a_long_thread_s_newest_page_is_its_newest_rows_in_insertion_order() {
        let (store, _dir, thread, ids) =
            long_thread((0..601).map(|n| said(&n.to_string())).collect());
        let page = store.thread_page(&thread, 500, &talk()).unwrap();
        // With the oldest, which is when the Thread began.
        assert_eq!(page_ids(&page)[0], ids[0]);
        assert_eq!(page_ids(&page)[1..], ids[101..]);
        assert_eq!(page.omitted, 100);
        assert_eq!(page.before.as_ref(), Some(&ids[101]));
        assert!(!page.cut);

        // The whole of a shorter one, with nothing said to be missing.
        let page = store.thread_page(&thread, 601, &talk()).unwrap();
        assert_eq!(page_ids(&page), ids);
        assert_eq!((page.omitted, page.before), (0, None));
        // The packet's read is still from the beginning (review round 1: do not reverse it).
        let (oldest, _) = store.thread_events_read(&thread, 2).unwrap();
        assert_eq!(oldest[0].id.as_str(), ids[0]);
    }

    #[test]
    fn an_older_event_a_view_derives_from_is_read_beside_the_newest_ones() {
        let beat = |tool: &str, uses| EventPayload::SubagentProgress {
            tool_use_id: tool.to_string(),
            subagent_type: "general".to_string(),
            description: "looking".to_string(),
            tool_uses: uses,
            total_tokens: 0,
            elapsed_ms: 0,
        };
        let (store, _dir, thread, ids) = long_thread(vec![
            EventPayload::UserPrompted {
                text: "fix it".to_string(),
                attached: None,
            },
            said("left out"),
            said("before a read"),
            EventPayload::FileRead {
                path: "a.rs".to_string(),
                lines: None,
            },
            beat("one", 1),
            beat("one", 2),
            beat("one", 3),
            said("newest but one"),
            said("newest"),
        ]);
        let page = store.thread_page(&thread, 2, &talk()).unwrap();
        // The first and newest heartbeat, as a live Thread keeps, and neither is counted.
        let expected = [0, 2, 3, 4, 6, 7, 8].map(|n: usize| ids[n].clone());
        assert_eq!(page_ids(&page), expected);
        assert_eq!(page.omitted, 1);
        assert_eq!(page.before.as_ref(), Some(&ids[7]));
    }

    #[test]
    fn only_tool_calls_and_reads_are_cut_from_a_long_run_and_a_plan_waiting_on_you_is_not() {
        let mut payloads = vec![
            EventPayload::UserPrompted {
                text: "the task".to_string(),
                attached: None,
            },
            EventPayload::PlanProposed {
                steps: Vec::new(),
                raw_text: Some("the plan".to_string()),
            },
        ];
        payloads.extend((0..MOST_OLDER_CALLS + 5).map(|n| EventPayload::FileRead {
            path: n.to_string(),
            lines: None,
        }));
        let (store, _dir, thread, ids) = long_thread(payloads);
        let page = store.thread_page(&thread, 2, &talk()).unwrap();
        assert!(page.cut);
        assert_eq!(page_ids(&page)[..2], ids[..2]);
        // Two before, the most that are read, and the newest two.
        assert_eq!(page.events.len(), 2 + MOST_OLDER_CALLS + 2);
        assert_eq!(page.omitted, 3);
        assert_eq!(page_ids(&page)[2], ids[5]);
    }

    #[test]
    fn when_a_thread_began_and_what_its_agent_last_said_are_read_whatever_their_age() {
        let output = || EventPayload::RuntimeUnclassified {
            source_type: "x".to_string(),
        };
        let thought = EventPayload::AgentMessage {
            text: "hm".to_string(),
            is_reasoning: true,
            parent_tool_use_id: None,
        };
        let (store, _dir, thread, ids) = long_thread(vec![
            output(),
            said("first"),
            said("last"),
            thought,
            output(),
            output(),
        ]);
        let may_omit = ["agent.message", "runtime.unclassified"].map(str::to_string);
        let page = store.thread_page(&thread, 2, &may_omit).unwrap();
        assert_eq!(page_ids(&page), [0, 2, 4, 5].map(|n: usize| ids[n].clone()));
        assert_eq!(page.omitted, 2);
    }

    #[test]
    fn undecodable_rows_in_the_newest_page_are_counted_and_not_shown() {
        let (store, _dir, thread, ids) =
            long_thread((0..6).map(|n| said(&n.to_string())).collect());
        for id in [&ids[0], &ids[4]] {
            store
                .conn
                .lock()
                .execute(
                    "UPDATE events SET payload = 'invalid JSON' WHERE id = ?1",
                    params![id],
                )
                .unwrap();
        }
        let page = store.thread_page(&thread, 3, &talk()).unwrap();
        assert_eq!(page_ids(&page), [ids[3].clone(), ids[5].clone()]);
        assert_eq!((page.unreadable, page.omitted), (1, 3));
        // The one that is older is counted by the page it is on, and once.
        let page = store.thread_page_before(&thread, &ids[3], 10).unwrap();
        assert_eq!(page_ids(&page), ids[1..3]);
        assert_eq!((page.unreadable, page.before), (1, None));
    }

    #[test]
    fn newest_rows_nobody_can_read_still_lead_to_the_older_ones_that_can_be() {
        let (store, _dir, thread, ids) =
            long_thread((0..6).map(|n| said(&n.to_string())).collect());
        for id in &ids[4..] {
            store
                .conn
                .lock()
                .execute(
                    "UPDATE events SET payload = 'invalid JSON' WHERE id = ?1",
                    params![id],
                )
                .unwrap();
        }
        let page = store.thread_page(&thread, 2, &talk()).unwrap();
        assert_eq!(page_ids(&page), [ids[0].clone(), ids[3].clone()]);
        assert_eq!((page.unreadable, page.omitted), (2, 2));
        let page = store
            .thread_page_before(&thread, &page.before.unwrap(), 10)
            .unwrap();
        assert_eq!(page_ids(&page), ids[..4]);
    }

    #[test]
    fn events_before_a_cursor_are_the_page_just_older_than_it_and_in_order() {
        let (store, _dir, thread, ids) =
            long_thread((0..10).map(|n| said(&n.to_string())).collect());
        let page = store.thread_page_before(&thread, &ids[7], 4).unwrap();
        assert_eq!(page_ids(&page), ids[3..7]);
        assert_eq!(page.before.as_ref(), Some(&ids[3]));
        let page = store.thread_page_before(&thread, &ids[3], 4).unwrap();
        assert_eq!(page_ids(&page), ids[..3]);
        assert_eq!(page.before, None);

        // Another Thread's event is not a place in this one, and nor is one that is gone.
        for (of, cursor) in [(&ThreadId::new(), ids[3].as_str()), (&thread, "evt_gone")] {
            let refused = store.thread_page_before(of, cursor, 4).unwrap_err();
            assert_eq!(
                refused.to_string(),
                "Those earlier events are no longer stored."
            );
        }
    }

    #[test]
    fn thread_presence_counts_a_stored_row_even_when_its_json_cannot_be_read() {
        let store = Store::open_in_memory().unwrap();
        let thread = ThreadId::new();
        {
            let conn = store.conn.lock();
            conn.execute(
                "INSERT INTO threads (id, updated_at, state, json) VALUES (?1, ?2, 'idle', 'not JSON')",
                params![thread.as_str(), rfc3339(&tervin_core::now())],
            ).unwrap();
        }
        assert!(
            store.get_thread(&thread).unwrap().is_none(),
            "the fixture's JSON must actually be unreadable"
        );
        assert!(store.thread_exists(&thread).unwrap());
        assert!(!store.thread_exists(&ThreadId::new()).unwrap());
    }

    #[test]
    fn prompts_are_searchable_by_their_text() {
        // The gap this closes: a shell keeps command history, and no agent keeps a
        // searchable record of what you asked it.
        let store = Store::open_in_memory().unwrap();
        store
            .append_event(&prompt("fix the flaky auth test in the gateway", 0), None)
            .unwrap();
        store
            .append_event(&prompt("add a retention policy to the store", 0), None)
            .unwrap();

        let hits = store.search_prompts("flaky", 20).unwrap();
        assert_eq!(hits.len(), 1);
        assert!(hits[0].text.contains("gateway"));
        assert_eq!(hits[0].kind, "user.prompted");

        // Both, when the query matches both.
        assert_eq!(store.search_prompts("the", 20).unwrap().len(), 2);
    }

    #[test]
    fn an_empty_query_returns_the_most_recent_rather_than_everything() {
        let store = Store::open_in_memory().unwrap();
        for i in 0..5 {
            store
                .append_event(&prompt(&format!("prompt number {i}"), i), None)
                .unwrap();
        }
        let hits = store.search_prompts("", 3).unwrap();
        assert_eq!(hits.len(), 3);
        // Newest first: day 0 is the most recent.
        assert!(hits[0].text.contains("number 0"), "{:?}", hits[0].text);
    }

    #[test]
    fn agent_replies_are_indexed_but_reasoning_is_not() {
        // Reasoning is long, model-specific, and would swamp a search for something
        // the user actually wrote.
        let store = Store::open_in_memory().unwrap();
        store
            .append_event(
                &aged(
                    EventPayload::AgentMessage {
                        text: "The deadlock is in permissions().".into(),
                        is_reasoning: false,
                        parent_tool_use_id: None,
                    },
                    0,
                ),
                None,
            )
            .unwrap();
        store
            .append_event(
                &aged(
                    EventPayload::AgentMessage {
                        text: "Maybe the mutex, maybe not, let me think about deadlock".into(),
                        is_reasoning: true,
                        parent_tool_use_id: None,
                    },
                    0,
                ),
                None,
            )
            .unwrap();

        let hits = store.search_prompts("deadlock", 20).unwrap();
        assert_eq!(hits.len(), 1, "reasoning must not be searchable");
        assert_eq!(hits[0].kind, "agent.message");
    }

    #[test]
    fn a_search_operator_typed_mid_query_does_not_error() {
        // Someone typing `foo(` should get no results, not a database error.
        let store = Store::open_in_memory().unwrap();
        store.append_event(&prompt("some text", 0), None).unwrap();
        for query in ["foo(", "a AND", "\"unclosed", "*", "NEAR("] {
            assert!(
                store.search_prompts(query, 10).is_ok(),
                "query {query:?} errored"
            );
        }
    }

    #[test]
    fn retention_prunes_old_agent_history_and_keeps_recent() {
        let store = Store::open_in_memory().unwrap();
        store
            .append_event(&prompt("ancient question", 90), None)
            .unwrap();
        store
            .append_event(&prompt("recent question", 3), None)
            .unwrap();

        let removed = store.prune_events(30).unwrap();
        assert_eq!(removed, 1);

        let hits = store.search_prompts("question", 20).unwrap();
        assert_eq!(hits.len(), 1);
        assert!(hits[0].text.contains("recent"));
    }

    #[test]
    fn a_threads_state_is_written_again_when_it_changes() {
        // The row was written once by `thread_start` and never again, so every Thread on
        // disk said `starting` however far it got — and a window that read them back
        // listed nine finished agents as working.
        let store = Store::open_in_memory().unwrap();
        let mut thread = tervin_core::thread::Thread::new(
            agent(),
            "/repo".to_string(),
            "do the thing".to_string(),
        );
        thread.state = tervin_core::ThreadState::Starting;
        store.upsert_thread(&thread).unwrap();

        store
            .set_thread_state(&thread.id, tervin_core::ThreadState::Completed)
            .unwrap();

        let back = store.get_thread(&thread.id).unwrap().unwrap();
        assert_eq!(back.state, tervin_core::ThreadState::Completed);
        // And the rest of the row survived: this is a field update, not a rewrite, so a
        // concurrent writer's addition is not dropped by a round trip through here.
        assert_eq!(back.task_title, "do the thing");
        assert_eq!(back.cwd, "/repo");
    }

    #[test]
    fn forgetting_a_thread_takes_its_events_and_leaves_the_blocks_alone() {
        // A command an agent ran is the same kind of thing as one you ran — searchable
        // and bookmarkable with the rest of your history — so forgetting the
        // conversation is not a reason to lose the command history it produced.
        let store = Store::open_in_memory().unwrap();
        let mut old = prompt("find the bug", 1);
        let thread_id = old.thread_id.clone().unwrap();
        old.raw = Some(tervin_core::events::RawRef {
            kind: "claude-code/stream-json".into(),
            pointer: "ptr-gone".into(),
            byte_len: 4,
            redacted: false,
        });
        store.append_event(&old, Some("{\"a\":1}")).unwrap();

        assert_eq!(store.forget_thread(&thread_id).unwrap(), 1);

        assert!(store.search_prompts("find", 20).unwrap().is_empty());
        assert!(store.raw_payload("ptr-gone").unwrap().is_none());
        assert!(store.get_thread(&thread_id).unwrap().is_none());
    }

    #[test]
    fn a_forgotten_thread_is_not_recorded_again_by_its_agent_still_running() {
        // #130: the event pump went on appending, and a state change upserted the row again,
        // so the Thread came back with the rest of its conversation.
        let store = Store::open_in_memory().unwrap();
        let first = prompt("before forgetting", 1);
        let id = first.thread_id.clone().unwrap();
        let mut thread = tervin_core::thread::Thread::new(agent(), "/repo".to_string(), "t");
        thread.id = id.clone();
        store.upsert_thread(&thread).unwrap();
        store.append_event(&first, None).unwrap();
        store.forget_thread(&id).unwrap();

        let mut late = prompt("after forgetting", 1);
        late.thread_id = Some(id.clone());
        // Refused, so a caller can tell it was not saved and does not show it as saved.
        let refused = store.append_event(&late, None);
        assert!(
            matches!(refused, Err(StoreError::Forgotten(_))),
            "{refused:?}"
        );
        let refused = store.upsert_thread(&thread);
        assert!(
            matches!(refused, Err(StoreError::Forgotten(_))),
            "{refused:?}"
        );
        assert!(store.get_thread(&id).unwrap().is_none());
        assert!(store.search_prompts("forgetting", 10).unwrap().is_empty());

        // Clear history fences every Thread it removed, and a new one is still recorded.
        let other = prompt("another thread", 1);
        store.append_event(&other, None).unwrap();
        store.forget_all_threads().unwrap();
        assert!(store.append_event(&other, None).is_err());
        assert!(store.search_prompts("another", 10).unwrap().is_empty());
        store.append_event(&prompt("a new one", 1), None).unwrap();
        assert_eq!(store.search_prompts("new", 10).unwrap().len(), 1);
    }

    #[test]
    fn forgetting_everything_leaves_a_database_that_still_works() {
        // Not a drop and recreate: the tables have to be there for the next Thread.
        let store = Store::open_in_memory().unwrap();
        store.append_event(&prompt("one", 1), None).unwrap();
        store.append_event(&prompt("two", 1), None).unwrap();

        assert_eq!(store.forget_all_threads().unwrap(), 2);
        assert!(store.list_threads(10).unwrap().is_empty());

        // And it still takes a new one.
        store.append_event(&prompt("three", 1), None).unwrap();
        assert_eq!(store.search_prompts("three", 10).unwrap().len(), 1);
    }

    #[test]
    fn a_prune_with_nothing_old_enough_stops_before_it_touches_the_search_index() {
        // The launch this runs on almost every time, and the one that used to cost the
        // most. Retention is in days and Tervin is opened more than once a day, so the
        // common answer is "nothing has aged out" — and the four statements that answer
        // it include a full scan of the FTS virtual table, which measured 3.96 s at 143k
        // events while removing zero rows.
        //
        // A timing assertion here would be flaky and would measure this machine rather
        // than the query plan, so what is asserted is the behaviour the short-circuit
        // has to preserve: it answers zero, and everything is still there afterwards —
        // including the search index and the raw payload, which are what the skipped
        // statements would have reached through.
        let store = Store::open_in_memory().unwrap();
        let mut recent = prompt("recent question", 3);
        recent.raw = Some(tervin_core::events::RawRef {
            kind: "claude-code/stream-json".into(),
            pointer: "ptr-keep".into(),
            byte_len: 4,
            redacted: false,
        });
        store.append_event(&recent, Some("{\"a\":1}")).unwrap();

        assert_eq!(store.prune_events(30).unwrap(), 0);

        let hits = store.search_prompts("question", 20).unwrap();
        assert_eq!(
            hits.len(),
            1,
            "the search index was touched by a prune that had nothing to do"
        );
        assert!(store.raw_payload("ptr-keep").unwrap().is_some());
    }

    #[test]
    fn a_prune_with_nothing_stored_at_all_is_still_a_no_op() {
        // First launch on a fresh profile, which is the other common case and the one
        // where a scan would be cheap but a wrong answer would not.
        let store = Store::open_in_memory().unwrap();
        assert_eq!(store.prune_events(30).unwrap(), 0);
    }

    #[test]
    fn pruning_also_removes_the_search_index_and_raw_payloads() {
        // Otherwise the index keeps returning rows whose events are gone, and raw
        // payloads become unreachable garbage that grows forever.
        let store = Store::open_in_memory().unwrap();
        let mut old = prompt("ancient", 90);
        old.raw = Some(tervin_core::events::RawRef {
            kind: "claude-code/stream-json".into(),
            pointer: "ptr-1".into(),
            byte_len: 4,
            redacted: false,
        });
        store.append_event(&old, Some("{\"a\":1}")).unwrap();

        store.prune_events(30).unwrap();
        assert!(store.search_prompts("ancient", 20).unwrap().is_empty());
        // The payload went with it.
        assert!(store.raw_payload("ptr-1").unwrap().is_none());
    }

    #[test]
    fn blocks_survive_pruning_because_they_are_the_valuable_half() {
        // A command and its output are small and stay useful for years; an agent
        // transcript is large and stops being useful quickly. Treating them the same
        // would throw away the wrong one.
        let store = Store::open_in_memory().unwrap();
        let mut block = crate::model::Block::new(
            tervin_core::PaneId::new(),
            tervin_core::SessionId::new(),
            "cargo test",
            "/tmp",
            "local",
        );
        block.started_at = tervin_core::now() - SignedDuration::from_hours(24 * 300);
        store.upsert_block(&block).unwrap();

        store.prune_events(30).unwrap();
        assert!(
            store.get_block(&block.id).unwrap().is_some(),
            "a 300-day-old Block must survive"
        );
    }

    #[test]
    fn pruning_removes_threads_left_with_no_events() {
        let store = Store::open_in_memory().unwrap();
        let event = prompt("ancient", 90);
        let thread_id = event.thread_id.clone().unwrap();
        let mut thread =
            tervin_core::thread::Thread::new(agent(), "/tmp".to_string(), "old task".to_string());
        thread.id = thread_id.clone();
        store.upsert_thread(&thread).unwrap();
        store.append_event(&event, None).unwrap();

        store.prune_events(30).unwrap();
        assert!(
            store.get_thread(&thread_id).unwrap().is_none(),
            "a Thread with no remaining events is a title and nothing else"
        );
    }

    #[test]
    fn pruning_with_nothing_old_enough_removes_nothing() {
        let store = Store::open_in_memory().unwrap();
        store.append_event(&prompt("recent", 1), None).unwrap();
        assert_eq!(store.prune_events(30).unwrap(), 0);
        assert_eq!(store.search_prompts("recent", 10).unwrap().len(), 1);
    }

    /// A `patch.applied` from one Thread, at a chosen age so ordering is not a race.
    fn applied(
        runtime_id: &str,
        thread_id: &tervin_core::ThreadId,
        path: &str,
        minutes_ago: i64,
    ) -> TervinEvent {
        let mut event = TervinEvent::new(
            AgentIdentity::new(runtime_id, runtime_id, Tier::Structured),
            format!("Changed {path}"),
            EventPayload::PatchApplied {
                files: vec![tervin_core::events::FileChange {
                    path: path.to_string(),
                    kind: tervin_core::events::FileChangeKind::Modified,
                    added_lines: None,
                    removed_lines: None,
                }],
                authority: tervin_core::events::DecisionAuthority::ProviderNative,
            },
        );
        event.ts = tervin_core::now() - SignedDuration::from_mins(minutes_ago);
        event.thread_id = Some(thread_id.clone());
        event.cwd = Some("/work/project".to_string());
        event
    }

    #[test]
    fn two_threads_editing_one_file_both_keep_their_claim_on_it() {
        // The overlap case, and the reason attribution is a list rather than a field:
        // the newer claim must not evict the older one, because "Codex also changed
        // this" is the whole of what §4.1 asks Tervin to surface.
        let store = Store::open_in_memory().unwrap();
        let claude = tervin_core::ThreadId::new();
        let codex = tervin_core::ThreadId::new();

        // Appended oldest first, so passing cannot come from insertion order alone.
        store
            .append_event(
                &applied("codex", &codex, "/work/project/src/lib.rs", 20),
                None,
            )
            .unwrap();
        store
            .append_event(
                &applied("claude-code", &claude, "/work/project/src/lib.rs", 5),
                None,
            )
            .unwrap();

        let rows = store.file_attributions(100).unwrap();
        assert_eq!(rows.len(), 2, "both claims survive: {rows:?}");

        assert_eq!(rows[0].thread_id, claude.as_str(), "newest first");
        assert_eq!(rows[0].runtime_id, "claude-code");
        assert_eq!(rows[0].path, "/work/project/src/lib.rs");
        assert_eq!(rows[0].cwd.as_deref(), Some("/work/project"));

        assert_eq!(rows[1].thread_id, codex.as_str());
        assert_eq!(
            rows[1].runtime_id, "codex",
            "each claim carries the runtime that made it, not the newest one"
        );
    }

    #[test]
    fn a_change_with_no_event_behind_it_has_no_author() {
        // An agent that rewrote a file through a shell tool produces a command, not a
        // `file.changed`. Attributing that to the Thread that ran the command would be
        // a guess dressed as a record, so the file simply has no claim on it.
        let store = Store::open_in_memory().unwrap();
        let thread = tervin_core::ThreadId::new();
        let mut event = TervinEvent::new(
            agent(),
            "$ sed -i '' s/a/b/ src/lib.rs",
            EventPayload::CommandStarted {
                command: "sed -i '' s/a/b/ src/lib.rs".to_string(),
                block_id: None,
                allowed: false,
                call_id: None,
                by_person: false,
            },
        );
        event.thread_id = Some(thread);
        store.append_event(&event, None).unwrap();

        assert!(store.file_attributions(100).unwrap().is_empty());
    }

    #[test]
    fn a_file_change_outside_any_thread_is_not_attributed_to_one() {
        // Events without a Thread exist — a pane Tervin is watching, an import. They
        // have no author to name, and a row here would invite one to be invented.
        let store = Store::open_in_memory().unwrap();
        let event = TervinEvent::new(
            agent(),
            "Changed src/lib.rs",
            EventPayload::FileChanged {
                change: tervin_core::events::FileChange {
                    path: "/work/project/src/lib.rs".to_string(),
                    kind: tervin_core::events::FileChangeKind::Modified,
                    added_lines: None,
                    removed_lines: None,
                },
            },
        );
        store.append_event(&event, None).unwrap();

        assert!(store.file_attributions(100).unwrap().is_empty());
    }

    #[test]
    fn one_patch_over_several_files_is_one_claim_per_file() {
        // `limit` counts events, and this is why that distinction is written down: a
        // ten-file edit is one row in `events` and ten things Review can attribute.
        let store = Store::open_in_memory().unwrap();
        let thread = tervin_core::ThreadId::new();
        let file = |path: &str| tervin_core::events::FileChange {
            path: path.to_string(),
            kind: tervin_core::events::FileChangeKind::Modified,
            added_lines: None,
            removed_lines: None,
        };
        let mut event = TervinEvent::new(
            agent(),
            "Changed 2 files",
            EventPayload::PatchApplied {
                files: vec![file("/work/project/a.rs"), file("/work/project/b.rs")],
                authority: tervin_core::events::DecisionAuthority::Tervin,
            },
        );
        event.thread_id = Some(thread);
        store.append_event(&event, None).unwrap();

        let paths: Vec<String> = store
            .file_attributions(1)
            .unwrap()
            .into_iter()
            .map(|a| a.path)
            .collect();
        assert_eq!(paths, vec!["/work/project/a.rs", "/work/project/b.rs"]);
    }

    /// An unmodelled message from one runtime, with the body the adapter stashed.
    fn unclassified(runtime_id: &str, source_type: &str, body: Option<&str>) -> TervinEvent {
        let event = TervinEvent::new(
            AgentIdentity::new(runtime_id, runtime_id, Tier::Structured),
            format!("Unrecognised runtime message: {source_type}"),
            EventPayload::RuntimeUnclassified {
                source_type: source_type.to_string(),
            },
        );
        match body {
            Some(body) => {
                // The event's own id, which is what the adapters use: unique per event
                // without a second counter to keep in step.
                let pointer = event.id.to_string();
                event.with_raw(tervin_core::RawRef {
                    kind: format!("{runtime_id}/stream-json"),
                    pointer,
                    byte_len: body.len(),
                    redacted: false,
                })
            }
            None => event,
        }
    }

    #[test]
    fn each_runtimes_unclassified_events_are_counted_against_that_runtime() {
        // The claim the Settings row makes. Two runtimes, different numbers, and the
        // point is that neither number is the total: a single count would say Tervin
        // has a blind spot without saying whose protocol moved.
        let store = Store::open_in_memory().unwrap();
        for source in ["rate_limit_event", "compact_boundary", "rate_limit_event"] {
            store
                .append_event(&unclassified("claude-code", source, Some("{}")), Some("{}"))
                .unwrap();
        }
        store
            .append_event(&unclassified("codex", "item turn.diff", None), None)
            .unwrap();
        // Present, classified, and therefore not a blind spot. Without this the query
        // could be counting every event and still pass.
        store
            .append_event(&prompt("do the thing", 0), None)
            .unwrap();

        let rows = store.unclassified_counts().unwrap();
        assert_eq!(
            rows.len(),
            2,
            "one row per runtime, and only those: {rows:?}"
        );

        // Ordered by size, because the runtime dropping the most is the one worth
        // looking at first.
        assert_eq!(rows[0].runtime_id, "claude-code");
        assert_eq!(rows[0].count, 3);
        assert_eq!(rows[1].runtime_id, "codex");
        assert_eq!(rows[1].count, 1);
    }

    #[test]
    fn a_runtime_with_nothing_unclassified_produces_no_row_at_all() {
        // The honesty half: drawing "0 unclassified" for a runtime would claim Tervin
        // has looked at everything it sends, which it only knows for one that has sent
        // something. Nothing to say means nothing drawn.
        let store = Store::open_in_memory().unwrap();
        store
            .append_event(&prompt("do the thing", 0), None)
            .unwrap();
        store
            .append_event(
                &applied("codex", &tervin_core::ThreadId::new(), "/a.rs", 1),
                None,
            )
            .unwrap();

        assert!(store.unclassified_counts().unwrap().is_empty());
    }

    #[test]
    fn the_newest_unclassified_event_carries_the_body_the_runtime_actually_sent() {
        // The count is only actionable if the payload behind it can be read, and the
        // newest example is the one that describes the protocol as it is now. The
        // pointer has to lead somewhere: `raw_payload` returning nothing for it would
        // make the row's disclosure a control that does nothing.
        let store = Store::open_in_memory().unwrap();
        let old = unclassified("claude-code", "compact_boundary", Some(r#"{"old":true}"#));
        let new = unclassified("claude-code", "rate_limit_event", Some(r#"{"new":true}"#));
        store.append_event(&old, Some(r#"{"old":true}"#)).unwrap();
        store.append_event(&new, Some(r#"{"new":true}"#)).unwrap();

        let rows = store.unclassified_counts().unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(
            rows[0].newest_summary,
            "Unrecognised runtime message: rate_limit_event"
        );
        let pointer = rows[0]
            .raw_pointer
            .clone()
            .expect("a stashed body has a pointer");
        assert_eq!(
            store.raw_payload(&pointer).unwrap().as_deref(),
            Some(r#"{"new":true}"#)
        );
        assert_eq!(
            rows[0].raw_redacted,
            Some(false),
            "a body that is stored whole says so, so the row can mark one that is not"
        );
    }

    #[test]
    fn an_unclassified_event_with_no_stored_body_says_so_rather_than_pointing_nowhere() {
        // Not hypothetical: `pane_agents` and `tasks` both append events with no raw
        // body. A row that offered "show raw" for one of those would open an empty
        // sheet, and `raw_redacted` would be claiming a payload was stored intact.
        let store = Store::open_in_memory().unwrap();
        store
            .append_event(&unclassified("codex", "item turn.diff", None), None)
            .unwrap();

        let rows = store.unclassified_counts().unwrap();
        assert_eq!(rows[0].count, 1);
        assert_eq!(rows[0].raw_pointer, None);
        assert_eq!(rows[0].raw_redacted, None);
    }
}

/// What the search box does with input nobody meant as a query.
///
/// Both search paths build an FTS5 expression with [`fts_query`] and bind it as a
/// parameter, so the question is not whether a quote can close the statement — it
/// cannot — but whether an operator, an unbalanced quote, or something written to end
/// the statement changes what the statement *means*, and what the user is told when it
/// does. Driven through [`Store::query_blocks`] and [`Store::search_prompts`] against a
/// real database on disk with real rows in it: a statement that damaged the schema
/// would have to damage a file for the claim to be worth making.
#[cfg(test)]
mod search_tests {
    use super::*;
    use tervin_core::{AgentIdentity, EventPayload, TervinEvent, Tier};

    /// Input nobody typed as a search: FTS5 operators, unbalanced punctuation, and a
    /// payload written to close the statement and drop the table it reads from.
    ///
    /// `don't` is in the list because it is the one entry somebody types on purpose,
    /// and it is the one that tells the two mistakes apart. A sanitised expression
    /// pasted into the statement instead of bound survives every other probe here —
    /// `fts_query` emits double quotes and never a single one — and stops surviving
    /// the moment an apostrophe reaches it.
    const ADVERSARIAL: &[&str] = &[
        "\"",
        "--",
        "NEAR(a b)",
        "*",
        "a OR b",
        "foo(",
        "don't stop",
        "'; DROP TABLE blocks; --",
        "",
    ];

    fn on_disk(dir: &tempfile::TempDir) -> Store {
        Store::open(&dir.path().join("workspace.db")).unwrap()
    }

    fn block(command: &str, output: &str) -> Block {
        let mut b = Block::new(PaneId::new(), SessionId::new(), command, "/proj", "local");
        b.status = BlockStatus::Succeeded;
        b.output.inline = output.as_bytes().to_vec();
        b.output.total_bytes = output.len() as u64;
        b
    }

    /// The window is told of a Block by an event and reads the same Block from here later. A
    /// field that differed between the two would change under the person with nothing run.
    #[test]
    fn a_block_is_announced_as_the_store_would_read_it_back() {
        let dir = tempfile::tempdir().unwrap();
        let store = on_disk(&dir);
        let mut b = block(
            "make",
            &format!("\u{1b}[31mé{}\u{1b}[0m", "x".repeat(9_000)),
        );
        b.thread_id = Some(ThreadId::new());
        b.exit_code = Some(2);
        b.duration_ms = Some(12);
        b.project = Some("proj".into());
        b.git.branch = Some("main".into());
        b.tags = vec!["slow".into()];
        b.note = Some("why".into());
        b.bookmarked = true;
        b.parsed.error_count = 3;
        b.parsed.warning_count = 4;
        b.parsed.ports = vec![5173];
        b.output.truncated = true;
        store.upsert_block(&b).unwrap();
        let read = store.query_blocks(&BlockFilter::default()).unwrap();
        assert_eq!(
            serde_json::to_value(BlockSummary::from(&b)).unwrap(),
            serde_json::to_value(&read[0]).unwrap()
        );
    }

    fn prompt(text: &str) -> TervinEvent {
        TervinEvent::new(
            AgentIdentity::new("claude-code", "Claude Code", Tier::Structured),
            "asked something",
            EventPayload::UserPrompted {
                text: text.to_string(),
                attached: None,
            },
        )
    }

    /// A Block whose output went past the inline head, with the real file it spilled to.
    fn spilled(dir: &tempfile::TempDir, output: &[u8]) -> Block {
        let mut b = block("make", "");
        let path = dir.path().join(format!("{}.raw", b.id));
        std::fs::write(&path, output).unwrap();
        b.output.inline = output[..output.len().min(crate::model::MAX_INLINE_OUTPUT)].to_vec();
        b.output.total_bytes = output.len() as u64;
        b.output.spill_path = Some(path);
        b
    }

    fn page_text(page: &OutputPage) -> String {
        String::from_utf8(page.bytes.clone()).unwrap()
    }

    #[test]
    fn what_was_attached_to_a_prompt_is_not_given_back_as_what_the_person_typed() {
        let store = Store::open_in_memory().unwrap();
        let sent = |text: &str, attached| {
            let mut event = prompt(text);
            event.payload = EventPayload::UserPrompted {
                text: text.into(),
                attached: Some(attached),
            };
            store.append_event(&event, None).unwrap();
        };
        // Counted in characters: the crab is four bytes.
        sent("🦀 printed\n\nwhy does this fail?", 11);
        sent("only attached\n\n", 15);
        let texts = |query| -> Vec<String> {
            let hits = store.search_prompts(query, 10).unwrap();
            hits.into_iter().map(|hit| hit.text).collect()
        };
        assert_eq!(texts(""), ["why does this fail?"]);
        assert_eq!(texts("printed"), Vec::<String>::new());
    }

    #[test]
    fn a_page_of_inline_output_is_the_bytes_between_its_line_breaks() {
        let store = Store::open_in_memory().unwrap();
        let b = block("seq 5", "1\r\n2\r\n3\r\n4\r\n5");
        store.upsert_block(&b).unwrap();
        let last = store.read_output_page(&b.id, None, 2, 1024).unwrap();
        assert_eq!((page_text(&last).as_str(), last.lines_above), ("4\r\n5", 3));
        let middle = store
            .read_output_page(&b.id, Some(last.start), 2, 1024)
            .unwrap();
        assert_eq!(
            (page_text(&middle).as_str(), middle.lines_above),
            ("2\r\n3\r\n", 1)
        );
        let first = store
            .read_output_page(&b.id, Some(middle.start), 2, 1024)
            .unwrap();
        assert_eq!(
            (page_text(&first).as_str(), first.lines_above, first.start),
            ("1\r\n", 0, 0)
        );
        // Past either end there is nothing, and asking is not an error.
        assert_eq!(
            store
                .read_output_page(&b.id, Some(0), 2, 1024)
                .unwrap()
                .bytes,
            b""
        );
        assert_eq!(
            store
                .read_output_page(&b.id, Some(u64::MAX), 2, 1024)
                .unwrap(),
            last
        );
    }

    #[test]
    fn a_page_past_the_inline_head_is_read_from_the_spill() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open_in_memory().unwrap();
        let output: String = (1..=60_000).map(|n| format!("line {n}\r\n")).collect();
        assert!(output.len() > crate::model::MAX_INLINE_OUTPUT);
        // zsh's end-of-line mark, blanked again, which is not output (#188).
        let b = spilled(&dir, format!("{output}%   \r \r").as_bytes());
        store.upsert_block(&b).unwrap();
        let page = store.read_output_page(&b.id, None, 2, 1024).unwrap();
        // The blanked mark is a line of the file, so two lines is one of the output's.
        assert_eq!(
            (page_text(&page).as_str(), page.lines_above),
            ("line 60000\r\n", 59_999)
        );
        // Every page, joined, is the output byte for byte.
        let mut whole = page.bytes.clone();
        let mut start = page.start;
        while start > 0 {
            let above = store
                .read_output_page(&b.id, Some(start), 7_000, 1 << 20)
                .unwrap();
            assert!(above.start < start);
            start = above.start;
            whole.splice(0..0, above.bytes);
        }
        assert_eq!(String::from_utf8(whole).unwrap(), output);
    }

    #[test]
    fn a_page_that_starts_inside_a_colour_carries_that_colour() {
        let store = Store::open_in_memory().unwrap();
        let b = block("ls", "\x1b[1;32mone\r\ntwo\r\n\x1b[0mthree\r\n");
        store.upsert_block(&b).unwrap();
        let page = store.read_output_page(&b.id, None, 2, 1024).unwrap();
        assert_eq!(page_text(&page), "two\r\n\x1b[0mthree\r\n");
        assert_eq!(page.prefix, b"\x1b[0;1;32m");
        let last = store.read_output_page(&b.id, None, 1, 1024).unwrap();
        assert_eq!(
            (page_text(&last).as_str(), last.prefix.len()),
            ("\x1b[0mthree\r\n", 9)
        );
    }

    /// Pages are parsed on their own, so what one line did to another cannot survive the cut:
    /// the whole output is judged, whichever page was asked for.
    #[test]
    fn output_only_its_pane_can_draw_has_no_pages() {
        let store = Store::open_in_memory().unwrap();
        let tail = "tail\r\n".repeat(50);
        for (what, output) in [
            (
                "erased above the last page",
                format!("before\r\n\x1b[2J\x1b[H{tail}"),
            ),
            (
                "a line longer than a page",
                format!("needle{}\r\nend\r\n", "X".repeat(100)),
            ),
            (
                "an image",
                format!("one\r\n\x1b]1337;File=:{}\x07", "A".repeat(9_000)),
            ),
            ("cut inside a sequence", format!("{tail}\x1b[3")),
        ] {
            let b = block(what, &output);
            store.upsert_block(&b).unwrap();
            let page = store.read_output_page(&b.id, None, 10, 100).unwrap();
            assert!(page.pane_only && page.bytes.is_empty(), "{what}");
        }
        let b = block("progress", &format!("1%\r\x1b[K2%\r\n{tail}"));
        store.upsert_block(&b).unwrap();
        let page = store.read_output_page(&b.id, None, 10, 100).unwrap();
        assert!(!page.pane_only);
        assert_eq!(page_text(&page), "tail\r\n".repeat(10));
    }

    #[test]
    fn a_missing_spill_file_is_an_error_naming_the_block_not_an_empty_page() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open_in_memory().unwrap();
        let b = spilled(&dir, &b"x\n".repeat(200_000));
        store.upsert_block(&b).unwrap();
        std::fs::remove_file(b.output.spill_path.as_ref().unwrap()).unwrap();
        let error = store
            .read_output_page(&b.id, None, 10, 1024)
            .unwrap_err()
            .to_string();
        assert!(error.contains(b.id.as_str()), "{error}");
    }

    #[test]
    fn output_the_store_holds_a_part_of_is_refused_unless_the_block_says_it_was_cut() {
        let store = Store::open_in_memory().unwrap();
        // The spill could not be written, so only the head was kept: its last lines are not
        // the output's last lines.
        let mut b = block("make", "head\n");
        b.output.total_bytes = 900_000;
        store.upsert_block(&b).unwrap();
        let error = store
            .read_output_page(&b.id, None, 10, 1024)
            .unwrap_err()
            .to_string();
        assert!(
            error.contains(b.id.as_str()) && error.contains("900000"),
            "{error}"
        );
        b.output.truncated = true;
        store.upsert_block(&b).unwrap();
        assert!(store.read_output_page(&b.id, None, 10, 1024).is_ok());
    }

    fn find_blocks(store: &Store, text: &str) -> usize {
        store
            .query_blocks(&BlockFilter {
                text: Some(text.to_string()),
                ..Default::default()
            })
            .unwrap()
            .len()
    }

    /// The tables the database actually has, read back rather than assumed.
    fn tables(store: &Store) -> Vec<String> {
        let conn = store.conn.lock();
        let mut stmt = conn
            .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
            .unwrap();
        stmt.query_map([], |r| r.get::<_, String>(0))
            .unwrap()
            .collect::<rusqlite::Result<Vec<String>>>()
            .unwrap()
    }

    #[test]
    fn an_adversarial_search_query_cannot_change_what_the_statement_means() {
        let dir = tempfile::tempdir().unwrap();
        let store = on_disk(&dir);
        let seeded = block("echo hi", "hi there");
        store.upsert_block(&seeded).unwrap();
        store
            .append_event(&prompt("what does this do"), None)
            .unwrap();

        let schema = tables(&store);
        assert!(
            schema.contains(&"blocks".to_string()),
            "the fixture is wrong: {schema:?}"
        );

        for probe in ADVERSARIAL {
            let blocks = store.query_blocks(&BlockFilter {
                text: Some((*probe).to_string()),
                ..Default::default()
            });
            assert!(
                blocks.is_ok(),
                "searching Blocks for {probe:?} errored: {:?}",
                blocks.err()
            );

            let prompts = store.search_prompts(probe, 10);
            assert!(
                prompts.is_ok(),
                "searching prompts for {probe:?} errored: {:?}",
                prompts.err()
            );

            // "It did not error" is the weak half. A statement that ran the payload
            // would also return cleanly, so the schema and the rows are what say it
            // did not: the table is still there and still holds what it held.
            assert_eq!(
                tables(&store),
                schema,
                "the schema changed while searching for {probe:?}"
            );
            assert!(
                store.get_block(&seeded.id).unwrap().is_some(),
                "the Block did not survive a search for {probe:?}"
            );
            assert_eq!(
                store.search_prompts("", 10).unwrap().len(),
                1,
                "the prompt index did not survive a search for {probe:?}"
            );
        }
    }

    #[test]
    fn a_search_mixing_punctuation_with_a_word_still_finds_the_word() {
        // `--` holds no character `unicode61` indexes, so it tokenises to an empty
        // phrase, and an empty phrase matches no row. Joined with ` AND ` it took the
        // rest of the query with it: `-- hello` found nothing while `hello` found the
        // row, which is a search box saying "no matches" about a document it can see.
        // Nobody types `--` deliberately, but `-->`, a pasted diff marker and the
        // injection payload above all arrive with a fragment like it.
        let dir = tempfile::tempdir().unwrap();
        let store = on_disk(&dir);
        store
            .upsert_block(&block("cargo test", "hello from the fixture"))
            .unwrap();
        store
            .append_event(&prompt("hello, can you look at this"), None)
            .unwrap();

        assert_eq!(find_blocks(&store, "hello"), 1, "the fixture is wrong");
        assert_eq!(
            find_blocks(&store, "-- hello"),
            1,
            "a fragment with nothing to search for swallowed the rest of the query"
        );
        assert_eq!(find_blocks(&store, "hello --"), 1);
        assert_eq!(store.search_prompts("-- hello", 10).unwrap().len(), 1);

        // The other half, or dropping the fragment would be a widening: input that is
        // only punctuation is unsearchable, and unsearchable means no rows rather than
        // every row.
        assert_eq!(
            find_blocks(&store, "--"),
            0,
            "a query with nothing to match returned rows"
        );
        assert_eq!(store.search_prompts("-- ;", 10).unwrap().len(), 0);
    }

    #[test]
    fn an_injection_payload_is_searched_for_as_text() {
        // What the statement means, stated positively. The words in that payload are
        // ordinary words, and someone who ran the command and is looking for it again
        // should get the Block back — the same answer the search gives for any other
        // text, which is the point.
        let dir = tempfile::tempdir().unwrap();
        let store = on_disk(&dir);
        store
            .upsert_block(&block(
                "psql tervin",
                "tervin=# DROP TABLE blocks;\nERROR:  permission denied for table blocks",
            ))
            .unwrap();

        assert_eq!(find_blocks(&store, "'; DROP TABLE blocks; --"), 1);
        assert!(
            tables(&store).contains(&"blocks".to_string()),
            "the table named in the payload is gone"
        );
    }
}

/// Which machine a Block ran on, and getting one machine's Blocks back on their own.
///
/// `host` has been on the model and in the filter since Blocks existed; what these
/// pin down is that the two agree, and that the vocabulary a filter control is built
/// from is the set of machines actually recorded rather than a list someone typed.
#[cfg(test)]
mod host_tests {
    use super::*;

    /// A finished Block on a named machine, aged so recency is a decided fact rather
    /// than the order two rows happened to be written in the same millisecond.
    fn recorded(store: &Store, command: &str, host: &str, minutes_ago: i64) -> Block {
        let mut block = Block::new(PaneId::new(), SessionId::new(), command, "/proj", host);
        block.status = BlockStatus::Succeeded;
        block.started_at = tervin_core::now() - SignedDuration::from_mins(minutes_ago);
        store.upsert_block(&block).unwrap();
        block
    }

    fn commands(store: &Store, host: Option<&str>) -> Vec<String> {
        store
            .query_blocks(&BlockFilter {
                host: host.map(str::to_string),
                ..Default::default()
            })
            .unwrap()
            .into_iter()
            .map(|b| b.command)
            .collect()
    }

    #[test]
    fn blocks_from_two_hosts_are_separated_by_the_filter() {
        let store = Store::open_in_memory().unwrap();
        recorded(&store, "cargo test", "local", 5);
        recorded(&store, "systemctl status tervin", "build-server-07", 1);

        assert_eq!(commands(&store, Some("local")), vec!["cargo test"]);
        assert_eq!(
            commands(&store, Some("build-server-07")),
            vec!["systemctl status tervin"]
        );
        // No host asked for is every host, not the local one: History without a host
        // selected is the whole record, which is the point of keeping it.
        assert_eq!(commands(&store, None).len(), 2);
        // An exact match, not a prefix. `build-server-0` is a different machine, or no
        // machine at all, and returning its neighbour's commands would be a lie about
        // where they ran.
        assert!(commands(&store, Some("build-server-0")).is_empty());
    }

    #[test]
    fn the_host_vocabulary_holds_every_machine_seen_most_recent_first() {
        let store = Store::open_in_memory().unwrap();
        recorded(&store, "ls", "local", 90);
        recorded(&store, "uptime", "build-server-07", 10);
        // A second Block on the older machine, newer than anything else. The order is
        // by the most recent Block on each host, so this must move `local` to the
        // front — grouping that kept the first row seen would leave it behind.
        recorded(&store, "git status", "local", 1);

        assert_eq!(
            store.all_hosts().unwrap(),
            vec!["local".to_string(), "build-server-07".to_string()]
        );
    }

    #[test]
    fn a_block_with_no_host_recorded_offers_nothing_to_filter_by() {
        // `host` is NOT NULL, so a Block written before OSC 7 said anything carries an
        // empty string. Offering it as a filter would put a nameless control in the
        // row that selects a machine nobody can identify.
        let store = Store::open_in_memory().unwrap();
        recorded(&store, "echo hi", "", 1);
        assert!(store.all_hosts().unwrap().is_empty());

        recorded(&store, "echo there", "local", 1);
        assert_eq!(store.all_hosts().unwrap(), vec!["local".to_string()]);
    }

    #[test]
    fn a_fresh_install_has_no_hosts_to_offer() {
        // What makes the History control render nothing rather than an empty dropdown:
        // a machine that has never had a remote Block has a one-word vocabulary at
        // most, and the surface is built to show no control below two.
        let store = Store::open_in_memory().unwrap();
        assert!(store.all_hosts().unwrap().is_empty());
    }
}

/// The two filters the schema could not answer before: branch, and agent.
///
/// Everything here runs against a real database on disk rather than an in-memory one,
/// because both filters lean on indexes created in `migrate` and an index is exactly the
/// thing that is right in the abstract and absent in the file.
///
/// The claims worth stating up front, because each one is a decision:
///
/// - **A branch filter answers from the Blocks, not from the repository.** A branch that
///   was merged and deleted still holds every command run on it, and a vocabulary built
///   from `git branch` would hide precisely those. Proved against a real repository with
///   a real deleted branch.
/// - **An agent filter reaches Blocks through the Threads that runtime ran**, because a
///   Block has no runtime column. A Block with no Thread is therefore *excluded*, which
///   is the correct answer — nobody's agent ran it — and is the sentence the interface
///   has to say out loud rather than let somebody infer from a shorter list.
/// - **Every filter value is a bound parameter.** `query_blocks` assembles its statement
///   from literals it writes itself; a value appended into that string instead would be
///   the one place a Block's own text becomes SQL.
#[cfg(test)]
mod filter_tests {
    use super::*;
    use tervin_core::{AgentIdentity, EventPayload, TervinEvent, Tier};

    fn on_disk(dir: &tempfile::TempDir) -> Store {
        Store::open(&dir.path().join("workspace.db")).unwrap()
    }

    /// A finished Block, optionally on a branch and optionally belonging to a Thread.
    fn recorded(
        store: &Store,
        command: &str,
        branch: Option<&str>,
        thread: Option<&ThreadId>,
    ) -> Block {
        let mut block = Block::new(PaneId::new(), SessionId::new(), command, "/proj", "local");
        block.status = BlockStatus::Succeeded;
        block.git.branch = branch.map(str::to_string);
        block.thread_id = thread.cloned();
        store.upsert_block(&block).unwrap();
        block
    }

    /// One event from a runtime, on a Thread, so `events.runtime_id` has something in it.
    fn spoke(store: &Store, runtime: &str, thread: &ThreadId, text: &str) {
        let mut event = TervinEvent::new(
            AgentIdentity::new(runtime, runtime, Tier::Structured),
            "asked something",
            EventPayload::UserPrompted {
                text: text.to_string(),
                attached: None,
            },
        );
        event.thread_id = Some(thread.clone());
        store.append_event(&event, None).unwrap();
    }

    fn commands(store: &Store, filter: BlockFilter) -> Vec<String> {
        let mut out: Vec<String> = store
            .query_blocks(&filter)
            .unwrap()
            .into_iter()
            .map(|b| b.command)
            .collect();
        // Two Blocks written in the same millisecond come back in whatever order the
        // index yields, and nothing here is a claim about ordering.
        out.sort();
        out
    }

    /// The tables the database actually has, read back rather than assumed.
    fn tables(store: &Store) -> Vec<String> {
        let conn = store.conn.lock();
        let mut stmt = conn
            .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
            .unwrap();
        stmt.query_map([], |r| r.get::<_, String>(0))
            .unwrap()
            .collect::<rusqlite::Result<Vec<String>>>()
            .unwrap()
    }

    /// Run git in `dir`, or `None` when git is not installed.
    ///
    /// A contributor without git should not see a red suite — the same rule the PTY
    /// tests follow about `vim`.
    fn git(dir: &Path, args: &[&str]) -> Option<String> {
        let out = std::process::Command::new("git")
            .args(args)
            .current_dir(dir)
            // The contributor's own git configuration is not part of any claim here, and
            // a test that read it would pass or fail on a setting the test never mentions
            // — `commit.gpgsign = true` alone would break the commit below. So the
            // committer comes from the environment rather than from a config file, and
            // both config files are read out of the picture. Nothing the user owns is
            // read, and nothing is written outside the temporary directory.
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("GIT_CONFIG_SYSTEM", "/dev/null")
            .env("GIT_AUTHOR_NAME", "Tervin Test")
            .env("GIT_AUTHOR_EMAIL", "test@example.invalid")
            .env("GIT_COMMITTER_NAME", "Tervin Test")
            .env("GIT_COMMITTER_EMAIL", "test@example.invalid")
            .output()
            .ok()?;
        out.status
            .success()
            .then(|| String::from_utf8_lossy(&out.stdout).to_string())
    }

    #[test]
    fn blocks_can_be_narrowed_to_one_branch() {
        let dir = tempfile::tempdir().unwrap();
        let store = on_disk(&dir);
        recorded(&store, "cargo test", Some("v1"), None);
        recorded(&store, "cargo clippy", Some("v1"), None);
        recorded(&store, "npm run build", Some("main"), None);
        // A pane outside a repository records no branch at all, which is a third answer
        // and not a member of either branch.
        recorded(&store, "uptime", None, None);

        assert_eq!(
            commands(
                &store,
                BlockFilter {
                    branch: Some("v1".to_string()),
                    ..Default::default()
                }
            ),
            vec!["cargo clippy", "cargo test"]
        );
        assert_eq!(
            commands(
                &store,
                BlockFilter {
                    branch: Some("main".to_string()),
                    ..Default::default()
                }
            ),
            vec!["npm run build"]
        );
        // No branch asked for is every Block, including the one that has no branch.
        assert_eq!(commands(&store, BlockFilter::default()).len(), 4);
        // An exact match rather than a prefix: `v` is not a branch, and returning `v1`'s
        // commands for it would be a claim about where they ran.
        assert!(commands(
            &store,
            BlockFilter {
                branch: Some("v".to_string()),
                ..Default::default()
            }
        )
        .is_empty());
    }

    #[test]
    fn a_branch_filter_still_finds_blocks_from_a_deleted_branch() {
        // The whole reason the vocabulary is `SELECT DISTINCT git_branch` and not
        // `git branch`: work done on a branch outlives the branch, and it is precisely
        // the deleted ones somebody comes looking for. Against a real repository, with a
        // real `git branch -D`, because "the store never asks git" is only worth
        // asserting where git would have given a different answer.
        let repo = tempfile::tempdir().unwrap();
        let Some(_) = git(repo.path(), &["init", "--quiet"]) else {
            return; // No git installed; nothing to prove against.
        };
        std::fs::write(repo.path().join("README"), "x").unwrap();
        git(repo.path(), &["add", "README"]).unwrap();
        git(repo.path(), &["commit", "--quiet", "-m", "first"]).unwrap();
        git(repo.path(), &["branch", "hotfix"]).unwrap();

        let store = on_disk(&repo);
        recorded(&store, "cargo test --lib", Some("hotfix"), None);
        recorded(&store, "npm run build", Some("main"), None);

        git(repo.path(), &["branch", "-D", "hotfix"]).unwrap();
        assert_eq!(
            git(repo.path(), &["branch", "--list", "hotfix"]).unwrap(),
            "",
            "the fixture is wrong: the branch was not deleted"
        );

        // Still offered, and still filters.
        assert!(store
            .all_branches()
            .unwrap()
            .contains(&"hotfix".to_string()));
        assert_eq!(
            commands(
                &store,
                BlockFilter {
                    branch: Some("hotfix".to_string()),
                    ..Default::default()
                }
            ),
            vec!["cargo test --lib"]
        );
    }

    #[test]
    fn an_agent_filter_narrows_blocks_through_the_threads_that_runtime_ran() {
        let dir = tempfile::tempdir().unwrap();
        let store = on_disk(&dir);

        let claude = ThreadId::new();
        let codex = ThreadId::new();
        spoke(&store, "claude-code", &claude, "fix the flaky auth test");
        spoke(&store, "codex", &codex, "add a retention policy");

        recorded(&store, "cargo test -p rules-engine", None, Some(&claude));
        recorded(&store, "cargo fmt", None, Some(&claude));
        recorded(&store, "npm run typecheck", None, Some(&codex));

        assert_eq!(
            commands(
                &store,
                BlockFilter {
                    agent: Some("claude-code".to_string()),
                    ..Default::default()
                }
            ),
            vec!["cargo fmt", "cargo test -p rules-engine"]
        );
        assert_eq!(
            commands(
                &store,
                BlockFilter {
                    agent: Some("codex".to_string()),
                    ..Default::default()
                }
            ),
            vec!["npm run typecheck"]
        );
        // A runtime nobody has run is not a runtime with everybody's Blocks.
        assert!(commands(
            &store,
            BlockFilter {
                agent: Some("gemini".to_string()),
                ..Default::default()
            }
        )
        .is_empty());

        // And the vocabulary a control is built from is what has actually spoken.
        let mut agents = store.all_agents().unwrap();
        agents.sort();
        assert_eq!(agents, vec!["claude-code".to_string(), "codex".to_string()]);
    }

    #[test]
    fn a_block_with_no_thread_is_excluded_by_an_agent_filter_rather_than_silently_included() {
        // The limit of the filter, asserted rather than described. A command typed into a
        // plain pane has no Thread and therefore no runtime, so an agent filter cannot
        // claim it — and cannot pretend it never happened either, which is why the
        // interface says this out loud instead of letting a shorter list imply it.
        let dir = tempfile::tempdir().unwrap();
        let store = on_disk(&dir);

        let thread = ThreadId::new();
        spoke(&store, "claude-code", &thread, "run the tests");
        recorded(&store, "cargo test", None, Some(&thread));
        recorded(&store, "ls -la", None, None);

        assert_eq!(
            commands(
                &store,
                BlockFilter {
                    agent: Some("claude-code".to_string()),
                    ..Default::default()
                }
            ),
            vec!["cargo test"],
            "a Block with no Thread was folded into an agent's results"
        );
        // It is still there with no agent asked for, which is what makes the exclusion a
        // narrowing rather than a deletion.
        assert_eq!(
            commands(&store, BlockFilter::default()),
            vec!["cargo test", "ls -la"]
        );
    }

    #[test]
    fn a_filter_value_containing_sql_is_matched_as_text() {
        // The bound-parameter proof, and both halves of it matter. A value appended into
        // the statement would either execute — which the schema check catches — or change
        // what the statement means, which the positive match catches: a branch whose name
        // is that payload is found by asking for that payload, the same as any other name.
        let dir = tempfile::tempdir().unwrap();
        let store = on_disk(&dir);
        let payload = "v1'; DROP TABLE blocks; --";

        let thread = ThreadId::new();
        spoke(&store, payload, &thread, "what does this do");
        recorded(&store, "git switch weird", Some(payload), Some(&thread));
        recorded(&store, "cargo test", Some("v1"), None);

        let schema = tables(&store);
        assert!(
            schema.contains(&"blocks".to_string()),
            "the fixture is wrong: {schema:?}"
        );

        assert_eq!(
            commands(
                &store,
                BlockFilter {
                    branch: Some(payload.to_string()),
                    ..Default::default()
                }
            ),
            vec!["git switch weird"]
        );
        assert_eq!(
            commands(
                &store,
                BlockFilter {
                    agent: Some(payload.to_string()),
                    ..Default::default()
                }
            ),
            vec!["git switch weird"]
        );
        // A tag and a host carry the same payload through two different clauses — one a
        // `LIKE` with an escape, one an equality — so neither is proved by the other.
        assert!(commands(
            &store,
            BlockFilter {
                tags: vec![payload.to_string()],
                ..Default::default()
            }
        )
        .is_empty());
        assert!(commands(
            &store,
            BlockFilter {
                host: Some(payload.to_string()),
                ..Default::default()
            }
        )
        .is_empty());

        // "It returned rows" is the weak half: a statement that ran the payload would
        // also return cleanly. The schema and the rows are what say it did not.
        assert_eq!(tables(&store), schema, "the schema changed while filtering");
        assert_eq!(commands(&store, BlockFilter::default()).len(), 2);
        assert_eq!(store.search_prompts("", 10).unwrap().len(), 1);
    }

    #[test]
    fn two_filters_narrow_further_than_either_on_its_own() {
        // The spec's own exit criterion for this slice, asserted where the narrowing
        // actually happens. Every predicate is joined with `AND`, so this is a claim
        // about the statement rather than about the interface stacking two requests.
        let dir = tempfile::tempdir().unwrap();
        let store = on_disk(&dir);

        let mut failed = Block::new(
            PaneId::new(),
            SessionId::new(),
            "cargo test",
            "/proj",
            "local",
        );
        failed.status = BlockStatus::Failed;
        failed.git.branch = Some("v1".to_string());
        store.upsert_block(&failed).unwrap();

        recorded(&store, "cargo build", Some("v1"), None);
        let mut elsewhere = Block::new(
            PaneId::new(),
            SessionId::new(),
            "npm test",
            "/proj",
            "local",
        );
        elsewhere.status = BlockStatus::Failed;
        elsewhere.git.branch = Some("main".to_string());
        store.upsert_block(&elsewhere).unwrap();

        let branch_only = BlockFilter {
            branch: Some("v1".to_string()),
            ..Default::default()
        };
        let status_only = BlockFilter {
            statuses: vec![BlockStatus::Failed],
            ..Default::default()
        };
        let both = BlockFilter {
            branch: Some("v1".to_string()),
            statuses: vec![BlockStatus::Failed],
            ..Default::default()
        };

        assert_eq!(commands(&store, branch_only).len(), 2);
        assert_eq!(commands(&store, status_only).len(), 2);
        assert_eq!(commands(&store, both), vec!["cargo test"]);
    }

    #[test]
    fn an_errors_filter_finds_a_command_that_printed_errors_and_still_exited_zero() {
        // Why this is not the status filter wearing a different name. A build that
        // printed forty errors and exited zero is the case somebody is looking for, and
        // `status = failed` is exactly the filter that misses it.
        let dir = tempfile::tempdir().unwrap();
        let store = on_disk(&dir);

        let mut noisy = Block::new(PaneId::new(), SessionId::new(), "make -k", "/proj", "local");
        noisy.status = BlockStatus::Succeeded;
        noisy.exit_code = Some(0);
        noisy.parsed.error_count = 40;
        store.upsert_block(&noisy).unwrap();
        recorded(&store, "cargo build", None, None);

        assert_eq!(
            commands(
                &store,
                BlockFilter {
                    errors_only: true,
                    ..Default::default()
                }
            ),
            vec!["make -k"]
        );
        assert!(commands(
            &store,
            BlockFilter {
                statuses: vec![BlockStatus::Failed],
                ..Default::default()
            }
        )
        .is_empty());
    }

    #[test]
    fn an_agent_filter_narrows_prompts_to_what_that_runtime_said() {
        let dir = tempfile::tempdir().unwrap();
        let store = on_disk(&dir);
        let claude = ThreadId::new();
        let codex = ThreadId::new();
        spoke(
            &store,
            "claude-code",
            &claude,
            "why does the retry loop stop",
        );
        spoke(&store, "codex", &codex, "why does the retry loop stop");

        let hits = store
            .search_prompts_filtered(
                "retry",
                10,
                &PromptFilter {
                    agent: Some("claude-code".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].runtime_id, "claude-code");

        // Unfiltered still finds both, so the narrowing is the filter and not the query.
        assert_eq!(store.search_prompts("retry", 10).unwrap().len(), 2);
    }
}

/// Upgrading a database that already exists, and refusing one from the future.
///
/// `CREATE TABLE IF NOT EXISTS` is silent about a table it does not create, so a
/// column added later reaches a fresh install and no installed one. These build a
/// database with the pre-`resume_id` schema and then open it with the current code,
/// which is the only way to catch that.
///
/// Every one of them uses a real SQLite file under a temporary directory. An in-memory
/// database is created empty by whoever opens it, so it can say nothing at all about
/// what happens to a file that was already there.
#[cfg(test)]
mod migration_tests {
    use super::*;
    use std::collections::BTreeMap;

    /// The `threads` table exactly as it shipped before `resume_id`.
    const OLD_SCHEMA: &str = r#"
        CREATE TABLE threads (
            id         TEXT PRIMARY KEY,
            updated_at TEXT NOT NULL,
            state      TEXT NOT NULL,
            json       TEXT NOT NULL
        );
    "#;

    /// A Block on disk, so an upgrade can be checked against data rather than against
    /// an empty file.
    fn stored_block(store: &Store, command: &str) -> BlockId {
        let mut block = Block::new(PaneId::new(), SessionId::new(), command, "/proj", "local");
        block.output.inline = b"the output this Block must still have afterwards\n".to_vec();
        block.output.total_bytes = block.output.inline.len() as u64;
        store.upsert_block(&block).unwrap();
        block.id
    }

    /// `PRAGMA user_version`, read from outside the `Store` that wrote it.
    fn stamped_version(path: &Path) -> i64 {
        Connection::open(path)
            .unwrap()
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .unwrap()
    }

    /// Write a `user_version` directly, standing in for a build that is not this one.
    fn stamp(path: &Path, version: i64) {
        Connection::open(path)
            .unwrap()
            .pragma_update(None, "user_version", version)
            .unwrap();
    }

    /// The schema as a shape that can be compared: every object by name, and every
    /// table by its columns.
    ///
    /// Names and columns rather than the `sql` text in `sqlite_master`, because
    /// `ALTER TABLE ADD COLUMN` appends to the stored `CREATE` rather than rewriting
    /// it, so an adopted database's text differs from a fresh one's by whitespace and
    /// comments while describing the same table. What a read or a write actually
    /// depends on is which columns exist, which is what this compares.
    fn shape(path: &Path) -> BTreeMap<String, Vec<String>> {
        let conn = Connection::open(path).unwrap();
        let mut objects = conn
            .prepare("SELECT type, name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'")
            .unwrap()
            .query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })
            .unwrap()
            .collect::<rusqlite::Result<Vec<_>>>()
            .unwrap();
        objects.sort();

        let mut out = BTreeMap::new();
        for (kind, name) in objects {
            // Bound rather than interpolated: SQLite takes a parameter for a
            // table-valued function's argument, and nothing here needs the argument to
            // become part of the statement.
            let columns = conn
                .prepare("SELECT name FROM pragma_table_info(?1) ORDER BY cid")
                .unwrap()
                .query_map(params![&name], |row| row.get::<_, String>(0))
                .unwrap()
                .collect::<rusqlite::Result<Vec<_>>>()
                .unwrap();
            out.insert(format!("{kind} {name}"), columns);
        }
        out
    }

    #[test]
    fn a_fresh_database_records_the_current_schema_version() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("workspace.db");
        drop(Store::open(&path).unwrap());

        // Without this the next build has nothing to compare against, and the whole
        // scheme is a pragma nobody ever writes.
        assert_eq!(stamped_version(&path), SCHEMA_VERSION);
    }

    #[test]
    fn an_existing_versionless_database_is_adopted_rather_than_treated_as_empty() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("workspace.db");

        // A database as every installed Tervin left it: the current tables, and no
        // version stamp at all because nothing wrote one.
        let id = {
            let store = Store::open(&path).unwrap();
            stored_block(&store, "cargo test")
        };
        stamp(&path, 0);
        assert_eq!(stamped_version(&path), 0, "the fixture did not take");

        let store = Store::open(&path).unwrap();
        assert_eq!(
            stamped_version(&path),
            SCHEMA_VERSION,
            "a versionless database was not adopted"
        );
        // Adoption has to be a stamp and nothing else. A scheme that treated an
        // unstamped file as empty would be free to recreate it, and this is the row
        // that would be gone.
        assert!(
            store.get_block(&id).unwrap().is_some(),
            "adopting the database lost what was in it"
        );
        assert_eq!(store.count_blocks().unwrap(), 1);
    }

    #[test]
    fn the_schema_an_adopted_database_ends_up_with_is_the_one_a_fresh_database_gets() {
        // The claim `ADOPTED_VERSION` rests on, checked instead of assumed: after an
        // open, a database that predates the version stamp is not merely readable, it
        // is the same shape as one created from nothing. If it were not, the stamp
        // would be a build asserting a schema the file does not have, which is the
        // failure this whole scheme exists to prevent rather than cause.
        let dir = tempfile::tempdir().unwrap();

        let old = dir.path().join("old.db");
        {
            let conn = Connection::open(&old).unwrap();
            conn.execute_batch(OLD_SCHEMA).unwrap();
        }
        drop(Store::open(&old).unwrap());

        let fresh = dir.path().join("fresh.db");
        drop(Store::open(&fresh).unwrap());

        let (old, fresh) = (shape(&old), shape(&fresh));
        // A `shape` that read nothing would agree with itself, and this comparison
        // would be two empty maps passing. Named objects rather than a count, so a
        // future rename fails here rather than sliding under a threshold: `blocks` is
        // an ordinary table, `blocks_fts` is a virtual one, `runs_refuse_update` is a
        // trigger, and `blocks_branch` is an index, which is every kind the batch
        // creates.
        for object in [
            "table blocks",
            "table blocks_fts",
            "index blocks_branch",
            "trigger runs_refuse_update",
        ] {
            assert!(fresh.contains_key(object), "`shape` did not read {object}");
        }
        assert!(
            fresh["table blocks"].contains(&"artifacts".to_string()),
            "`shape` read no columns"
        );

        assert_eq!(
            old, fresh,
            "an adopted database is not the shape a fresh one is"
        );
    }

    #[test]
    fn a_command_beside_the_app_neither_makes_nor_migrates_a_database() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("workspace.db");
        assert!(Store::open_current(&path).is_err());
        assert!(!path.exists(), "the command made a database");

        drop(Store::open(&path).unwrap());
        assert!(Store::open_current(&path).is_ok());
        for found in [SCHEMA_VERSION - 1, SCHEMA_VERSION + 1] {
            stamp(&path, found);
            assert!(Store::open_current(&path).is_err(), "{found} was opened");
            let conn = Connection::open(&path).unwrap();
            assert_eq!(Store::schema_version(&conn).unwrap(), found);
        }
    }

    #[test]
    fn a_database_from_a_newer_build_is_refused_rather_than_opened() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("workspace.db");
        drop(Store::open(&path).unwrap());
        stamp(&path, SCHEMA_VERSION + 1);

        // `let Err(..)` rather than `expect_err`, which would need `Store: Debug`.
        let Err(err) = Store::open(&path) else {
            panic!("a database from a newer build was opened");
        };
        let StoreError::FutureSchema {
            found,
            expected,
            message,
        } = &err
        else {
            panic!("the wrong error came back: {err}");
        };
        assert_eq!(*found, SCHEMA_VERSION + 1);
        assert_eq!(*expected, SCHEMA_VERSION);

        // The three things the sentence has to carry. A refusal that does not say which
        // file it is about leaves the user nothing to act on, and one that does not say
        // what to do leaves them with a product that will not start.
        assert!(
            message.contains(&format!("schema version {}", SCHEMA_VERSION + 1)),
            "the message does not say what was found: {message}"
        );
        assert!(
            message.contains(&format!("reads version {SCHEMA_VERSION}")),
            "the message does not say what was expected: {message}"
        );
        assert!(
            message.contains(&path.display().to_string()),
            "the message does not name the file: {message}"
        );
        assert!(
            message.contains("Update Tervin"),
            "the message does not say what to do: {message}"
        );
        // The owner's rule, and `ui/src/design/emdash.test.ts` says in its own header
        // that it cannot reach Rust.
        assert!(
            !message.contains('\u{2014}'),
            "an em dash reached a user-facing string: {message}"
        );
    }

    #[test]
    fn a_refused_database_is_left_exactly_as_it_was() {
        // Refusing is only worth anything if the refusal happens before the first
        // write. A build that reported the error after setting the journal mode, or
        // after running `CREATE TABLE IF NOT EXISTS`, would have already touched a file
        // it just said it must not touch.
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("workspace.db");
        {
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch(
                "CREATE TABLE a_table_this_build_does_not_know (id TEXT PRIMARY KEY);
                 INSERT INTO a_table_this_build_does_not_know (id) VALUES ('kept');",
            )
            .unwrap();
        }
        stamp(&path, SCHEMA_VERSION + 7);
        let before = shape(&path);

        assert!(Store::open(&path).is_err());

        assert_eq!(
            stamped_version(&path),
            SCHEMA_VERSION + 7,
            "the refused database was re-stamped"
        );
        assert_eq!(before, shape(&path), "the refused database gained a table");
        let kept: String = Connection::open(&path)
            .unwrap()
            .query_row(
                "SELECT id FROM a_table_this_build_does_not_know",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(kept, "kept");
        // The journal mode, and not the presence of a `-wal` file beside the database:
        // SQLite checkpoints and removes that file when the last connection closes, so
        // it is gone by the time a test could look for it and its absence proves
        // nothing. The mode itself is written into the header and persists, which is
        // exactly why it counts as a write. The fixture above never asked for WAL, so
        // anything but the default here means `configure` ran on a file that had
        // already been refused.
        let mode: String = Connection::open(&path)
            .unwrap()
            .pragma_query_value(None, "journal_mode", |row| row.get(0))
            .unwrap();
        assert_eq!(
            mode, "delete",
            "the journal mode was changed on a database that was refused"
        );
    }

    /// Every file in `dir` by name, as its length and SHA-256, so a lock file left behind
    /// shows up as a name and a changed byte as a digest.
    fn every_file_in(dir: &Path) -> BTreeMap<String, (usize, String)> {
        use sha2::Digest;
        std::fs::read_dir(dir)
            .unwrap()
            .map(|entry| {
                let entry = entry.unwrap();
                let bytes = std::fs::read(entry.path()).unwrap();
                let digest = sha2::Sha256::digest(&bytes);
                let hex = digest.iter().map(|b| format!("{b:02x}")).collect();
                (
                    entry.file_name().to_string_lossy().into_owned(),
                    (bytes.len(), hex),
                )
            })
            .collect()
    }

    #[test]
    fn a_refused_database_is_byte_identical_after_the_refusal() {
        use rusqlite::config::DbConfig;
        // Both ways a newer build leaves a WAL: still running, and gone without the
        // checkpoint a clean close makes. Either way the frames, the stamp among them,
        // are the newer build's, and folding them into the file is a write. And through a
        // link, because SQLite opens the target and finds the WAL beside that.
        for (live, linked) in [(true, false), (false, false), (false, true)] {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join("workspace.db");
            drop(Store::open(&path).unwrap());
            let writer = Connection::open(&path).unwrap();
            writer
                .set_db_config(DbConfig::SQLITE_DBCONFIG_NO_CKPT_ON_CLOSE, true)
                .unwrap();
            writer
                .pragma_update(None, "user_version", SCHEMA_VERSION + 1)
                .unwrap();
            let writer = live.then_some(writer);
            let links = tempfile::tempdir().unwrap();
            let opened = if linked {
                let link = links.path().join("linked");
                std::os::unix::fs::symlink(&path, &link).expect("a link");
                link
            } else {
                path.clone()
            };
            let before = every_file_in(dir.path());
            assert!(
                before.contains_key("workspace.db-wal") && before.contains_key("workspace.db-shm"),
                "the newer build left no WAL to test against: {before:?}"
            );

            let Err(StoreError::FutureSchema { .. }) = Store::open(&opened) else {
                panic!("a database from a newer build was not refused");
            };

            assert_eq!(
                before,
                every_file_in(dir.path()),
                "the refusal changed the files (writer live: {live}, through a link: {linked})"
            );
            drop(writer);
        }
    }

    #[test]
    fn asking_whether_a_file_is_newer_keeps_the_lock_another_connection_holds() {
        // Closing any descriptor on a file drops every POSIX lock this process holds on it.
        // Another process is the only one that can see a lock go, so this needs the
        // `sqlite3` macOS ships; without it there is nothing to observe.
        let sqlite3 = Path::new("/usr/bin/sqlite3");
        if !sqlite3.exists() {
            return;
        }
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("workspace.db");
        drop(Store::open(&path).unwrap());
        Connection::open(&path)
            .unwrap()
            .pragma_update(None, "journal_mode", "DELETE")
            .unwrap();
        let mut holder = Connection::open(&path).unwrap();
        let tx = holder
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
            .unwrap();
        tx.execute_batch("CREATE TABLE held (x)").unwrap();

        Store::refuse_if_newer(&path).expect("a current file");

        let other = std::process::Command::new(sqlite3)
            .arg(&path)
            .arg("BEGIN IMMEDIATE; CREATE TABLE taken (x); COMMIT;")
            .output()
            .unwrap();
        assert!(
            !other.status.success() || !other.stderr.is_empty(),
            "another process took the write lock this connection still holds"
        );
        tx.rollback().unwrap();
    }

    /// #854 with two real processes: this test binary runs itself again as the one that closes.
    ///
    /// The last connection to close folds the WAL into the file, page 1 first, so for a moment
    /// the header counts pages the file does not have yet.
    #[test]
    fn a_file_another_process_is_closing_is_not_called_damaged() {
        if let Some(file) = std::env::var_os(CLOSING_PROCESS_FILE) {
            for _ in 0..60 {
                let conn = Connection::open(&file).unwrap();
                conn.execute_batch(
                    "PRAGMA wal_autocheckpoint = 0;
                     CREATE TABLE IF NOT EXISTS grown (x);
                     INSERT INTO grown VALUES (zeroblob(2000000));",
                )
                .unwrap();
            }
            return;
        }

        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("workspace.db");
        drop(Store::open(&path).unwrap());
        let mut closing = std::process::Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "store::migration_tests::a_file_another_process_is_closing_is_not_called_damaged",
            ])
            .env(CLOSING_PROCESS_FILE, &path)
            .stdout(std::process::Stdio::null())
            .spawn()
            .expect("the closing process");
        let (mut asked, mut refused) = (0, Vec::new());
        let status = loop {
            asked += 1;
            if let Err(e) = Store::refuse_if_newer(&path) {
                refused.push(e.to_string());
            }
            if let Some(status) = closing.try_wait().unwrap() {
                break status;
            }
        };
        assert!(status.success(), "the closing process failed");
        assert!(
            refused.is_empty(),
            "{} of {asked} asks were refused: {}",
            refused.len(),
            refused[0]
        );
        // A name that matches no test exits well having written nothing.
        let grown: i64 = Connection::open(&path)
            .unwrap()
            .query_row("SELECT COUNT(*) FROM grown", [], |row| row.get(0))
            .unwrap();
        assert_eq!(grown, 60, "the closing process did not write");
    }

    /// The count of pages is not asked of the header alone (#854), so the open has to ask it.
    #[test]
    fn a_workspace_cut_short_is_still_refused_by_the_open_that_follows() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("workspace.db");
        drop(Store::open(&path).unwrap());
        let whole = std::fs::read(&path).unwrap();
        std::fs::write(&path, &whole[..whole.len() / 2]).unwrap();

        Store::refuse_if_newer(&path).expect("no newer build wrote it");
        let refused = Store::open(&path)
            .err()
            .expect("a damaged workspace opened");
        assert!(refused.to_string().contains("malformed"), "{refused}");
        assert_eq!(std::fs::read(&path).unwrap(), &whole[..whole.len() / 2]);
    }

    #[test]
    fn reopening_an_up_to_date_database_is_a_no_op() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("workspace.db");
        let id = {
            let store = Store::open(&path).unwrap();
            stored_block(&store, "ls")
        };
        let before = shape(&path);

        let store = Store::open(&path).unwrap();
        assert_eq!(stamped_version(&path), SCHEMA_VERSION);
        assert_eq!(before, shape(&path), "reopening changed the schema");
        assert!(store.get_block(&id).unwrap().is_some());
        assert_eq!(store.count_blocks().unwrap(), 1);
    }

    #[test]
    fn an_ordered_step_runs_on_a_database_behind_it_and_never_on_one_that_is_not() {
        // `UPGRADES` is empty, so the selection it feeds is exercised here against
        // steps that do exist, on a real database. Without this the seam is a loop
        // nothing has ever run, and whoever adds the first step would be writing its
        // first test at the same time as the step.
        const STEPS: &[(i64, &str)] = &[
            (2, "INSERT INTO marks (mark) VALUES ('two');"),
            (3, "INSERT INTO marks (mark) VALUES ('three');"),
        ];
        fn marks(conn: &Connection) -> Vec<String> {
            conn.prepare("SELECT mark FROM marks ORDER BY rowid")
                .unwrap()
                .query_map([], |row| row.get::<_, String>(0))
                .unwrap()
                .collect::<rusqlite::Result<Vec<_>>>()
                .unwrap()
        }

        let dir = tempfile::tempdir().unwrap();
        let conn = Connection::open(dir.path().join("workspace.db")).unwrap();
        conn.execute_batch("CREATE TABLE marks (mark TEXT NOT NULL);")
            .unwrap();

        // A database left at 1 by an older build has had neither, and gets both in
        // order.
        Store::apply_upgrades(&conn, 1, STEPS).unwrap();
        assert_eq!(marks(&conn), ["two", "three"]);

        // The same file once it records 3. A step that ran a second time would apply a
        // change to a schema that already has it, which is the failure a version
        // counter exists to prevent.
        Store::apply_upgrades(&conn, 3, STEPS).unwrap();
        assert_eq!(marks(&conn), ["two", "three"], "a step ran twice");

        // Partway, which is the case a plain "has it been migrated" flag cannot express
        // and is the reason the version is a number.
        conn.execute_batch("DELETE FROM marks;").unwrap();
        Store::apply_upgrades(&conn, 2, STEPS).unwrap();
        assert_eq!(marks(&conn), ["three"], "the wrong step was selected");
    }

    #[test]
    fn no_upgrade_step_is_numbered_above_the_schema_version() {
        // Vacuous while `UPGRADES` is empty, and written for the commit that adds the
        // first entry. A step numbered above `SCHEMA_VERSION` would never run, because
        // `migrate` returns early on a file already stamped at the current version; one
        // out of order would run after a later step. Both are silent, and both produce
        // a database that says it has a shape it does not have.
        let mut previous = 0;
        for (version, _) in UPGRADES {
            assert!(
                *version > previous,
                "upgrade step {version} is not after step {previous}"
            );
            assert!(
                *version <= SCHEMA_VERSION,
                "upgrade step {version} is above SCHEMA_VERSION ({SCHEMA_VERSION}), so it \
                 would never run"
            );
            previous = *version;
        }
        assert_eq!(
            previous.max(SCHEMA_VERSION),
            SCHEMA_VERSION,
            "the newest upgrade step and SCHEMA_VERSION have to agree"
        );
    }

    fn thread_json(id: &str, resume: Option<&str>) -> String {
        let mut thread = tervin_core::thread::Thread::new(
            tervin_core::AgentIdentity::new(
                "claude-code",
                "Claude Code",
                tervin_core::Tier::EnhancedCli,
            ),
            "/proj".to_string(),
            "an old thread".to_string(),
        );
        thread.id = ThreadId::from_external(id);
        thread.resume_id = resume.map(String::from);
        serde_json::to_string(&thread).unwrap()
    }

    #[test]
    fn an_existing_database_gains_the_column_and_keeps_its_rows() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("workspace.db");

        // A database as an earlier build left it, holding a Thread with a resume id
        // recorded only inside the JSON.
        {
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch(OLD_SCHEMA).unwrap();
            conn.execute(
                "INSERT INTO threads (id, updated_at, state, json) VALUES (?1, ?2, ?3, ?4)",
                params![
                    "thr_old",
                    "2026-07-01T00:00:00Z",
                    "\"idle\"",
                    thread_json("thr_old", Some("sess-abc")),
                ],
            )
            .unwrap();
        }

        // Opening it must not fail, and must not lose the row.
        let store = Store::open(&path).unwrap();
        assert_eq!(store.list_threads(10).unwrap().len(), 1);

        // Backfilled from the JSON, so a session already on disk is adopted rather
        // than duplicated on the next notification.
        let found = store.thread_by_resume_id("sess-abc").unwrap();
        assert_eq!(
            found.map(|t| t.id.as_str().to_string()),
            Some("thr_old".to_string()),
            "the resume id was not backfilled out of the existing JSON"
        );
    }

    #[test]
    fn a_thread_stored_before_its_role_field_reads_back_with_no_role_and_keeps_one_through_a_state_change(
    ) {
        // Spec 005: `Thread.role` rides in the JSON column with no step, so a row written
        // before the key existed must read as "no Role", and `set_thread_state`'s
        // `json_set` must leave a recorded one where the launch put it.
        let store = Store::open_in_memory().unwrap();
        let mut old: serde_json::Value =
            serde_json::from_str(&thread_json("thr_before", None)).unwrap();
        old.as_object_mut().unwrap().remove("role");
        store
            .conn
            .lock()
            .execute(
                "INSERT INTO threads (id, updated_at, state, json) VALUES (?1, ?2, ?3, ?4)",
                params![
                    "thr_before",
                    "2026-07-01T00:00:00Z",
                    "\"idle\"",
                    old.to_string()
                ],
            )
            .unwrap();
        let mut launched: tervin_core::thread::Thread =
            serde_json::from_str(&thread_json("thr_role", None)).unwrap();
        launched.role = Some(tervin_core::ThreadRole {
            id: tervin_core::RoleId::from_external("role_t".to_string()),
            name: "tester".into(),
            glyph: Some(tervin_core::RoleGlyph::Tester),
            colour: "#4ADE80".into(),
            permission: tervin_core::PermissionLevel::Ask,
            tools: None,
        });
        store.upsert_thread(&launched).unwrap();
        store
            .set_thread_state(&launched.id, tervin_core::ThreadState::Completed)
            .unwrap();
        let read = store.list_threads(10).unwrap();
        let by = |id: &str| read.iter().find(|t| t.id.as_str() == id).unwrap();
        assert_eq!(by("thr_before").role, None);
        assert_eq!(by("thr_role").role, launched.role);
    }

    #[test]
    fn each_database_owns_a_spill_directory_of_its_own() {
        // #312: a database moved aside kept its spill files in the one shared directory, where
        // nothing could tell them from the new database's.
        let dir = tempfile::tempdir().unwrap();
        let blocks = dir.path().join("blocks");
        let path = dir.path().join("workspace.db");
        let first = Store::open(&path).unwrap().spill_dir(&blocks).unwrap();
        assert_eq!(
            Store::open(&path).unwrap().spill_dir(&blocks).unwrap(),
            first
        );
        assert!(first.starts_with(&blocks) && first != blocks);

        std::fs::rename(&path, dir.path().join("workspace.db.aside")).unwrap();
        let second = Store::open(&path).unwrap().spill_dir(&blocks).unwrap();
        assert_ne!(second, first);
        let aside = Store::open(&dir.path().join("workspace.db.aside")).unwrap();
        assert_eq!(aside.spill_dir(&blocks).unwrap(), first);
        drop(aside);

        // Review of #312: a copy put back is not the file the directory was given to.
        let copy = dir.path().join("workspace.db.copy");
        std::fs::copy(dir.path().join("workspace.db.aside"), &copy).unwrap();
        let copied = Store::open(&copy).unwrap().spill_dir(&blocks).unwrap();
        assert!(copied != first && copied != second);
        assert_eq!(
            Store::open(&copy).unwrap().spill_dir(&blocks).unwrap(),
            copied
        );
        let aside = Store::open(&dir.path().join("workspace.db.aside")).unwrap();
        assert_eq!(aside.spill_dir(&blocks).unwrap(), first);
    }

    #[test]
    fn the_spill_files_named_are_every_blocks() {
        let store = Store::open_in_memory().unwrap();
        let mut block = Block::new(PaneId::new(), SessionId::new(), "cat big", "/tmp", "local");
        block.output.spill_path = Some(PathBuf::from("/data/blocks/a.raw"));
        store.upsert_block(&block).unwrap();
        store
            .upsert_block(&Block::new(
                PaneId::new(),
                SessionId::new(),
                "ls",
                "/tmp",
                "local",
            ))
            .unwrap();
        assert_eq!(
            store.spill_paths().unwrap(),
            vec![PathBuf::from("/data/blocks/a.raw")]
        );
    }

    #[test]
    fn opening_twice_is_harmless() {
        // `ALTER TABLE ADD COLUMN` fails on a column that already exists, so the
        // second open is the one that would break.
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("workspace.db");
        drop(Store::open(&path).unwrap());
        assert!(
            Store::open(&path).is_ok(),
            "reopening a current database failed"
        );
    }

    #[test]
    fn a_session_is_found_by_any_id_its_thread_ran_and_an_unreadable_row_is_an_error() {
        const FIRST: &str = "9443933a-9e17-4bee-9255-59879e365cca";
        let store = Store::open_in_memory().unwrap();
        let thread: tervin_core::thread::Thread =
            serde_json::from_str(&thread_json("thr_a", Some("sess-later"))).unwrap();
        store.upsert_thread(&thread).unwrap();
        let mut started = tervin_core::TervinEvent::new(
            thread.agent.clone(),
            "started",
            tervin_core::EventPayload::ThreadStarted {
                tier: tervin_core::Tier::Structured,
                task_title: None,
                resume_id: Some(FIRST.into()),
            },
        );
        started.thread_id = Some(thread.id.clone());
        store.append_event(&started, None).unwrap();
        for id in ["sess-later", FIRST, &FIRST.to_uppercase()] {
            let found = store.threads_of_session(id).unwrap();
            assert_eq!(found.len(), 1, "{id}");
            assert_eq!(found[0].id, thread.id, "{id}");
        }
        assert!(store.threads_of_session("sess-other").unwrap().is_empty());

        store
            .conn
            .lock()
            .execute("UPDATE threads SET json = '{}'", [])
            .unwrap();
        assert!(store.threads_of_session("sess-later").is_err());
    }

    #[test]
    fn a_thread_with_no_resume_id_is_not_matched_by_an_empty_lookup() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("workspace.db")).unwrap();

        let mut thread = tervin_core::thread::Thread::new(
            tervin_core::AgentIdentity::new(
                "claude-code",
                "Claude Code",
                tervin_core::Tier::Structured,
            ),
            "/proj".to_string(),
            "launched by Tervin".to_string(),
        );
        thread.resume_id = None;
        store.upsert_thread(&thread).unwrap();

        // Every Tervin-launched Thread has a null resume_id. If an empty lookup
        // matched them, the first observed pane session would adopt an unrelated
        // Thread and append its events to someone else's conversation.
        assert!(store.thread_by_resume_id("").unwrap().is_none());
    }

    #[test]
    fn a_launch_record_cleared_by_a_stop_is_not_put_back_by_a_rename() {
        let store = Store::open_in_memory().unwrap();
        let mut thread = tervin_core::thread::Thread::new(
            tervin_core::AgentIdentity::new("codex", "Codex", tervin_core::Tier::Structured),
            "/proj".to_string(),
            "launched".to_string(),
        );
        thread.launch = Some(tervin_core::thread::LaunchRecord {
            profile_id: "codex".into(),
            identity: "digest".into(),
            model: None,
            effort: None,
            permission_mode: Some("read-only".into()),
            reported_mode: None,
            project: Some("proj".into()),
            repo: None,
            commit: None,
            tier: tervin_core::Isolation::Worktree,
            task_id: None,
            port: None,
            continues: None,
            can_fork: false,
        });
        store.upsert_thread(&thread).unwrap();
        store.set_thread_resume_id(&thread.id, "sess-1").unwrap();
        store
            .set_thread_launch_mode(&thread.id, "workspace-write")
            .unwrap();
        let read = store.get_thread(&thread.id).unwrap().unwrap();
        assert_eq!(read.resume_id.as_deref(), Some("sess-1"));
        assert_eq!(
            read.launch.as_ref().unwrap().permission_mode.as_deref(),
            Some("workspace-write")
        );
        assert_eq!(
            store.thread_by_resume_id("sess-1").unwrap().map(|t| t.id),
            Some(thread.id.clone()),
            "the session id did not reach the indexed column"
        );

        // A rename that read the row before the stop writes after it.
        store.set_thread_launch(&thread.id, None).unwrap();
        assert!(store.set_thread_title(&thread.id, "renamed").unwrap());
        let read = store.get_thread(&thread.id).unwrap().unwrap();
        assert_eq!(read.task_title, "renamed");
        assert!(
            read.launch.is_none(),
            "the rename put the cleared record back"
        );
        // And a mode accepted afterwards does not make a record out of nothing.
        store.set_thread_launch_mode(&thread.id, "plan").unwrap();
        assert!(store
            .get_thread(&thread.id)
            .unwrap()
            .unwrap()
            .launch
            .is_none());
    }

    // ------------------------------------------- two openers, one lock (spec 037 US9.2)
    //
    // The app and a `tervin mcp` process open this file independently, so each test below
    // is two real connections to one real file, and one is a real second process. The
    // deterministic ones release a held lock only once every opener is known to be
    // waiting on it, which is what a busy handler that reports its first call is for: a
    // sleep before the release would let an opener that had not reached the lock yet
    // pass for the wrong reason.

    /// The committed schema-1 workspace file: every table, the attribution columns
    /// `task_id` and `spec_hash` missing, stamped 1. The same file `tests` reads for the
    /// ledger; that module's own constant is private to it.
    const SCHEMA_1: &str = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/tests/fixtures/ledger-schema-1.sqlite3"
    );

    fn schema_1_copy(dir: &Path) -> PathBuf {
        let path = dir.join("workspace.db");
        std::fs::copy(SCHEMA_1, &path).unwrap();
        path
    }

    /// Test threads that have met a held write lock, by thread name. A busy handler is a
    /// plain `fn` and can reach nothing but statics, and the tests in this binary run in
    /// parallel, so each test names its own threads and looks only for those.
    static WAITED: std::sync::Mutex<Vec<String>> = std::sync::Mutex::new(Vec::new());

    thread_local! {
        /// How many five-millisecond retries this thread's busy handler allows: the short
        /// busy timeout each waiting opener sets on its own connection.
        static PATIENCE: std::cell::Cell<i32> = const { std::cell::Cell::new(0) };
    }

    fn note_the_wait(tries: i32) -> bool {
        if tries == 0 {
            let name = std::thread::current().name().unwrap_or("").to_string();
            WAITED.lock().unwrap().push(name);
        }
        std::thread::sleep(std::time::Duration::from_millis(5));
        tries < PATIENCE.with(std::cell::Cell::get)
    }

    /// Open `path` as a second opener would, and migrate it, on a connection whose busy
    /// handler says when it starts waiting and gives up after `patience` retries.
    fn open_waiting(path: &Path, patience: i32) -> Result<()> {
        let mut conn = Connection::open(path)?;
        Store::configure(&conn, Some(path))?;
        PATIENCE.with(|p| p.set(patience));
        conn.busy_handler(Some(note_the_wait))?;
        Store::migrate(&mut conn, Some(path))
    }

    /// An opener on a thread of its own, named so `until_waiting` can find it.
    fn opener(name: &str, path: &Path, patience: i32) -> std::thread::JoinHandle<Result<()>> {
        let path = path.to_path_buf();
        std::thread::Builder::new()
            .name(name.to_string())
            .spawn(move || open_waiting(&path, patience))
            .unwrap()
    }

    /// Block until every named thread has met the lock.
    fn until_waiting(names: &[&str]) {
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(30);
        while !names
            .iter()
            .all(|name| WAITED.lock().unwrap().iter().any(|w| w == name))
        {
            assert!(
                std::time::Instant::now() < deadline,
                "{names:?} never reached the lock"
            );
            std::thread::sleep(std::time::Duration::from_millis(2));
        }
    }

    /// A connection holding the write lock, standing in for whatever else is writing.
    fn holder(path: &Path) -> Connection {
        let conn = Connection::open(path).unwrap();
        conn.execute_batch("BEGIN IMMEDIATE;").unwrap();
        conn
    }

    /// A patience long enough that only the holder letting go ends the wait.
    const OUTWAITS_THE_HOLDER: i32 = 6_000;

    fn columns_named(path: &Path, table: &str, column: &str) -> i64 {
        Connection::open(path)
            .unwrap()
            .query_row(
                "SELECT count(*) FROM pragma_table_info(?1) WHERE name = ?2",
                params![table, column],
                |row| row.get(0),
            )
            .unwrap()
    }

    fn has_index(path: &Path, name: &str) -> bool {
        Connection::open(path)
            .unwrap()
            .query_row(
                "SELECT count(*) FROM sqlite_master WHERE type = 'index' AND name = ?1",
                params![name],
                |row| row.get::<_, i64>(0),
            )
            .unwrap()
            == 1
    }

    /// Each annotation's index rows, grouped by annotation id rather than counted in
    /// total, so a doubled row and a missing one cannot cancel out.
    fn index_rows_by_annotation(path: &Path) -> BTreeMap<String, Vec<String>> {
        let conn = Connection::open(path).unwrap();
        let mut out: BTreeMap<String, Vec<String>> = BTreeMap::new();
        for (id, text) in conn
            .prepare("SELECT annotation_id, text FROM annotations_fts")
            .unwrap()
            .query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })
            .unwrap()
            .collect::<rusqlite::Result<Vec<_>>>()
            .unwrap()
        {
            out.entry(id).or_default().push(text);
        }
        out
    }

    /// What the index must hold: each annotation once, with its own text.
    fn annotations_by_id(path: &Path) -> BTreeMap<String, Vec<String>> {
        Connection::open(path)
            .unwrap()
            .prepare("SELECT id, text FROM block_annotations")
            .unwrap()
            .query_map([], |row| {
                Ok((row.get::<_, String>(0)?, vec![row.get::<_, String>(1)?]))
            })
            .unwrap()
            .collect::<rusqlite::Result<BTreeMap<_, _>>>()
            .unwrap()
    }

    fn the_named_sentence(path: &Path) -> String {
        format!(
            "Another connection is writing to this database ({}); nothing was changed. \
             Open it again when that finishes.",
            path.display()
        )
    }

    #[test]
    fn a_workspace_opener_waits_for_a_migration_in_progress_and_then_finds_it_done() {
        let dir = tempfile::tempdir().unwrap();
        let path = schema_1_copy(dir.path());

        // Another opener partway through bringing the file to schema 2.
        let migrating = holder(&path);
        migrating
            .execute_batch(
                "ALTER TABLE runs ADD COLUMN task_id TEXT;
                 ALTER TABLE runs ADD COLUMN spec_hash TEXT;
                 PRAGMA user_version = 2;",
            )
            .unwrap();

        let waiting = opener("workspace-finds-it-done", &path, OUTWAITS_THE_HOLDER);
        until_waiting(&["workspace-finds-it-done"]);
        migrating.execute_batch("COMMIT;").unwrap();

        // An opener that read the file before the lock would add a column the first one
        // already added, and SQLite refuses a column twice.
        waiting
            .join()
            .unwrap()
            .expect("an opener that waited for the migration could not open the file");
        assert_eq!(columns_named(&path, "runs", "task_id"), 1);
        assert_eq!(columns_named(&path, "runs", "spec_hash"), 1);
        assert_eq!(stamped_version(&path), SCHEMA_VERSION);
    }

    #[test]
    fn a_newer_stamp_committed_while_a_workspace_opener_waits_is_refused_and_left_as_it_is() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("workspace.db");
        {
            let store = Store::open(&path).unwrap();
            let block = stored_block(&store, "ls");
            store.add_annotation(&block, 1, 1, "kept").unwrap();
        }

        // A newer build migrating the file while this one waits.
        let newer = holder(&path);
        newer
            .pragma_update(None, "user_version", SCHEMA_VERSION + 1)
            .unwrap();
        let waiting = opener("workspace-newer-stamp", &path, OUTWAITS_THE_HOLDER);
        until_waiting(&["workspace-newer-stamp"]);
        newer.execute_batch("COMMIT;").unwrap();
        let before = (shape(&path), index_rows_by_annotation(&path));

        // The early, unlocked check passed: the file read 2 when the opener began. Only a
        // second look under the lock sees what the newer build committed.
        match waiting.join().unwrap() {
            Err(StoreError::FutureSchema { found, .. }) => {
                assert_eq!(found, SCHEMA_VERSION + 1)
            }
            Err(other) => panic!("the wrong error came back: {other}"),
            Ok(()) => panic!("an opener wrote to a file a newer build had just stamped"),
        }
        assert_eq!(stamped_version(&path), SCHEMA_VERSION + 1);
        assert_eq!(
            before,
            (shape(&path), index_rows_by_annotation(&path)),
            "the refused file was changed"
        );
    }

    /// A file not yet in WAL, a reader that outlasts the wait for the switch: the open
    /// fails by name, not with SQLite's own busy error (#311).
    #[test]
    fn an_opener_whose_switch_to_wal_is_outlasted_fails_by_name() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("workspace.db");
        let reader = Connection::open(&path).unwrap();
        reader
            .execute_batch("CREATE TABLE held (x); BEGIN; SELECT count(*) FROM held;")
            .unwrap();
        let err = Store::open(&path)
            .map(|_| ())
            .expect_err("the switch got past a reader");
        assert!(
            matches!(err, StoreError::Busy { .. }),
            "a held read came back as something other than the named error: {err}"
        );
        let mode: String = reader
            .pragma_query_value(None, "journal_mode", |row| row.get(0))
            .unwrap();
        assert_ne!(mode.to_lowercase(), "wal", "the header changed");
    }

    /// Where SQLite declines WAL, a reader lets the migration take its lock and run, and
    /// blocks only its commit. That busy is named too, and the rollback changes nothing (#371).
    #[test]
    fn a_migration_whose_commit_is_outlasted_in_rollback_mode_fails_by_name() {
        let dir = tempfile::tempdir().unwrap();
        let path = schema_1_copy(dir.path());
        let before = shape(&path);
        let reader = Connection::open(&path).unwrap();
        reader
            .execute_batch("PRAGMA journal_mode = DELETE; BEGIN; SELECT count(*) FROM blocks;")
            .unwrap();

        // Not `configure`d, so it stays in the mode a volume that declines WAL leaves it in.
        let mut conn = Connection::open(&path).unwrap();
        conn.busy_timeout(std::time::Duration::from_millis(20))
            .unwrap();
        let err = Store::migrate(&mut conn, Some(&path)).expect_err("a commit got past a reader");
        assert!(
            matches!(err, StoreError::Busy { .. }),
            "a held read came back as something other than the named error: {err}"
        );
        drop(reader);
        assert_eq!(before, shape(&path), "the file's schema changed");
    }

    /// A writer that outlasts the wait before the first read is named too (#311).
    #[test]
    fn an_opener_whose_first_read_is_outlasted_fails_by_name() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("workspace.db");
        let holder = Connection::open(&path).unwrap();
        holder
            .execute_batch("CREATE TABLE held (x); BEGIN EXCLUSIVE; INSERT INTO held VALUES (1);")
            .unwrap();
        let err = Store::open(&path)
            .map(|_| ())
            .expect_err("an opener read past an exclusive lock");
        assert!(
            matches!(err, StoreError::Busy { .. }),
            "a held lock came back as something other than the named error: {err}"
        );
    }

    #[test]
    fn a_workspace_opener_that_cannot_get_the_lock_fails_by_name_and_changes_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let path = schema_1_copy(dir.path());
        let before = shape(&path);

        let writing = holder(&path);
        // Twenty retries: a short wait, so the holder outlasts it.
        let err = open_waiting(&path, 20).expect_err("an opener got a lock that was held");
        assert!(
            matches!(err, StoreError::Busy { .. }),
            "a held lock came back as something other than the named error: {err}"
        );
        assert_eq!(err.to_string(), the_named_sentence(&path));
        drop(writing);

        assert_eq!(stamped_version(&path), 1, "the file was stamped");
        assert_eq!(before, shape(&path), "the file's schema changed");
    }

    #[test]
    fn opening_a_current_workspace_still_repairs_a_doubled_annotation_index() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("workspace.db");
        let id = {
            let store = Store::open(&path).unwrap();
            let block = stored_block(&store, "make");
            store
                .add_annotation(&block, 1, 1, "the flaky step")
                .unwrap()
                .id
        };
        // What two opens racing without the lock could leave: the annotation indexed twice.
        Connection::open(&path)
            .unwrap()
            .execute(
                "INSERT INTO annotations_fts (annotation_id, block_id, text)
                      SELECT id, block_id, text FROM block_annotations",
                [],
            )
            .unwrap();
        assert_eq!(index_rows_by_annotation(&path)[&id].len(), 2, "no fixture");
        assert_eq!(stamped_version(&path), SCHEMA_VERSION);

        // A file already at the current version still gets its maintenance: a lock that
        // skipped everything on a current file would leave this doubled for good.
        drop(Store::open(&path).unwrap());
        assert_eq!(index_rows_by_annotation(&path), annotations_by_id(&path));
    }

    #[test]
    fn two_openers_of_a_schema_one_workspace_add_its_attribution_columns_and_indexes_once() {
        let dir = tempfile::tempdir().unwrap();
        let path = schema_1_copy(dir.path());

        let writing = holder(&path);
        let a = opener("schema-one-a", &path, OUTWAITS_THE_HOLDER);
        let b = opener("schema-one-b", &path, OUTWAITS_THE_HOLDER);
        until_waiting(&["schema-one-a", "schema-one-b"]);
        writing.execute_batch("ROLLBACK;").unwrap();

        a.join().unwrap().expect("the first opener failed");
        b.join().unwrap().expect("the second opener failed");
        // `UPGRADES` is empty, so the claim is about the columns and the three indexes
        // `migrate` adds outside any numbered step, not about a step.
        assert_eq!(columns_named(&path, "runs", "task_id"), 1);
        assert_eq!(columns_named(&path, "runs", "spec_hash"), 1);
        for index in ["runs_task_seq", "runs_spec_seq", "runs_task_spec_seq"] {
            assert!(has_index(&path, index), "{index} is missing");
        }
        assert_eq!(stamped_version(&path), SCHEMA_VERSION);
    }

    #[test]
    fn the_annotation_index_holds_each_annotation_once_after_two_opens_at_once() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("workspace.db");
        {
            let store = Store::open(&path).unwrap();
            let block = stored_block(&store, "cargo test");
            store.add_annotation(&block, 1, 1, "first note").unwrap();
            store.add_annotation(&block, 1, 1, "second note").unwrap();
        }

        let writing = holder(&path);
        let a = opener("two-opens-a", &path, OUTWAITS_THE_HOLDER);
        let b = opener("two-opens-b", &path, OUTWAITS_THE_HOLDER);
        until_waiting(&["two-opens-a", "two-opens-b"]);
        writing.execute_batch("ROLLBACK;").unwrap();
        a.join().unwrap().expect("the first opener failed");
        b.join().unwrap().expect("the second opener failed");

        assert_eq!(index_rows_by_annotation(&path), annotations_by_id(&path));
    }

    #[test]
    fn a_second_process_holding_the_write_lock_makes_a_workspace_opener_fail_by_name_and_then_open_once_it_lets_go(
    ) {
        let sqlite3 = Path::new("/usr/bin/sqlite3");
        if !sqlite3.exists() {
            eprintln!("skipped: /usr/bin/sqlite3 is not here to be the second process");
            return;
        }
        let dir = tempfile::tempdir().unwrap();
        let path = schema_1_copy(dir.path());
        // `-bail`, so a BEGIN that fails ends the process and its output rather than leaving
        // one that holds nothing.
        let mut other = std::process::Command::new(sqlite3)
            .arg("-bail")
            .arg(&path)
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .spawn()
            .unwrap();
        let mut input = other.stdin.take().unwrap();
        let mut output = std::io::BufReader::new(other.stdout.take().unwrap());
        std::io::Write::write_all(&mut input, b"BEGIN IMMEDIATE;\n.print locked\n").unwrap();
        // Known held when the other process says so, after its BEGIN succeeded. A probe of
        // our own raced it: sqlite3 waits for no lock, so a BEGIN landing while the probe held
        // one failed for good, and a probe failing for another reason read as the lock held.
        let mut said = String::new();
        std::io::BufRead::read_line(&mut output, &mut said).unwrap();
        assert_eq!(said, "locked\n", "the other process did not take the lock");

        let err = open_waiting(&path, 20).expect_err("an opener got a lock another process held");
        assert_eq!(err.to_string(), the_named_sentence(&path));
        assert_eq!(stamped_version(&path), 1, "the file was stamped");

        std::io::Write::write_all(&mut input, b"ROLLBACK;\n").unwrap();
        drop(input);
        assert!(other.wait().unwrap().success());

        drop(Store::open(&path).expect("the file did not open once the other process let go"));
        assert_eq!(columns_named(&path, "runs", "task_id"), 1);
        assert_eq!(stamped_version(&path), SCHEMA_VERSION);
    }

    /// Stress, and named as such: it is not the proof, the deterministic tests above are.
    /// Twenty rounds of two openers released together, each through `Store::open` and its
    /// own five-second wait, on a schema-1 file holding one annotation.
    #[test]
    fn stress_two_workspace_openers_released_together_twenty_times() {
        for round in 0..20 {
            let dir = tempfile::tempdir().unwrap();
            let path = schema_1_copy(dir.path());
            Connection::open(&path)
                .unwrap()
                .execute_batch(
                    "INSERT INTO blocks (id, pane_id, session_id, command, cwd, host,
                         started_at, status, output_inline, output_total, output_truncated,
                         parsed, tags, artifacts)
                     VALUES ('blk_stress', 'pane', 'session', 'ls', '/proj', 'local',
                         '2026-11-16T00:00:00Z', '\"finished\"', x'', 0, 0, '{}', '[]', '[]');
                     INSERT INTO block_annotations (id, block_id, first_line, last_line,
                         text, created_at)
                     VALUES ('ann_stress', 'blk_stress', 1, 1, 'a note',
                         '2026-11-16T00:00:00Z');",
                )
                .unwrap();

            let barrier = std::sync::Arc::new(std::sync::Barrier::new(2));
            let both: Vec<_> = (0..2)
                .map(|_| {
                    let (path, barrier) = (path.clone(), barrier.clone());
                    std::thread::spawn(move || {
                        barrier.wait();
                        Store::open(&path).map(drop)
                    })
                })
                .collect();
            for opened in both {
                if let Err(err) = opened.join().unwrap() {
                    panic!("round {round}: an opener failed: {err}");
                }
            }
            assert_eq!(columns_named(&path, "runs", "task_id"), 1, "round {round}");
            assert_eq!(
                index_rows_by_annotation(&path),
                annotations_by_id(&path),
                "round {round}"
            );
            assert_eq!(stamped_version(&path), SCHEMA_VERSION, "round {round}");
        }
    }

    /// Names the database to the process that closes it over and over (#854).
    const CLOSING_PROCESS_FILE: &str = "TERVIN_BLOCK_ENGINE_CLOSING_PROCESS_FILE";

    /// Set in the second process of the test below: the file it brings forward.
    const SECOND_PROCESS_FILE: &str = "TERVIN_BLOCK_ENGINE_SECOND_PROCESS_FILE";

    /// The second process's busy handler: one flushed line the first time it waits. A
    /// thread name does not cross a process boundary and a line on a pipe does, and
    /// `--nocapture` is what lets it through. Thirty seconds of patience, after which the
    /// process fails and exits, so the first process's read of the pipe always ends.
    fn say_waiting(tries: i32) -> bool {
        if tries == 0 {
            println!("waiting for the lock");
            std::io::Write::flush(&mut std::io::stdout()).ok();
        }
        std::thread::sleep(std::time::Duration::from_millis(5));
        tries < OUTWAITS_THE_HOLDER
    }

    /// #163 with two real processes, because the app and `tervin mcp` are two programs and
    /// the tests above stand the second one in with a thread or with `/usr/bin/sqlite3`.
    /// This test binary runs itself again as the second process.
    ///
    /// The claim is narrower than two launches. Each process runs `configure` and `migrate`,
    /// not `Store::open`, with a busy handler in place of the five-second timeout so it can
    /// say when it is waiting, on the committed schema-1 fixture, which is in WAL mode as
    /// every file a Tervin build wrote is. What it shows is that two migrations of one file a
    /// version behind, in two processes, both succeed and leave the schema and the
    /// annotation index as one migration would.
    #[test]
    fn two_processes_bringing_a_schema_one_workspace_forward_at_once_both_succeed_and_index_each_annotation_once(
    ) {
        if let Some(file) = std::env::var_os(SECOND_PROCESS_FILE) {
            let path = PathBuf::from(file);
            let mut conn = Connection::open(&path).expect("the second process's connection");
            Store::configure(&conn, Some(&path)).expect("the second process's configure");
            conn.busy_handler(Some(say_waiting)).unwrap();
            Store::migrate(&mut conn, Some(&path)).expect("the second process's migration");
            return;
        }

        let dir = tempfile::tempdir().unwrap();
        let path = schema_1_copy(dir.path());
        Connection::open(&path)
            .unwrap()
            .execute_batch(
                "INSERT INTO blocks (id, pane_id, session_id, command, cwd, host,
                     started_at, status, output_inline, output_total, output_truncated,
                     parsed, tags, artifacts)
                 VALUES ('blk_two', 'pane', 'session', 'make', '/proj', 'local',
                     '2026-11-20T00:00:00Z', '\"finished\"', x'', 0, 0, '{}', '[]', '[]');
                 INSERT INTO block_annotations (id, block_id, first_line, last_line,
                     text, created_at)
                 VALUES ('ann_one', 'blk_two', 1, 1, 'the flaky step',
                         '2026-11-20T00:00:00Z'),
                        ('ann_two', 'blk_two', 2, 2, 'passed on rerun',
                         '2026-11-20T00:00:00Z');",
            )
            .unwrap();

        // Both meet a held lock, so neither can finish before the other has started.
        let writing = holder(&path);
        let mut second = std::process::Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "store::migration_tests::two_processes_bringing_a_schema_one_workspace_forward_at_once_both_succeed_and_index_each_annotation_once",
                "--nocapture",
            ])
            .env(SECOND_PROCESS_FILE, &path)
            .stdout(std::process::Stdio::piped())
            .spawn()
            .expect("the second process");
        // Read on a thread of its own, so this process's wait for the line has a deadline
        // even if the second one stalls before it prints anything.
        let (lines, said) = std::sync::mpsc::channel();
        let pipe = second.stdout.take().unwrap();
        std::thread::spawn(move || {
            for line in std::io::BufRead::lines(std::io::BufReader::new(pipe))
                .map_while(std::result::Result::ok)
            {
                if lines.send(line).is_err() {
                    break;
                }
            }
        });
        // Twice the second process's own thirty seconds of patience.
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(60);
        // The harness prints its own lines first.
        loop {
            let left = deadline.saturating_duration_since(std::time::Instant::now());
            match said.recv_timeout(left) {
                Ok(line) if line == "waiting for the lock" => break,
                Ok(_) => continue,
                Err(_) => {
                    let _ = second.kill();
                    panic!("the second process never reached the lock");
                }
            }
        }
        let mine = opener("two-processes-this-one", &path, OUTWAITS_THE_HOLDER);
        until_waiting(&["two-processes-this-one"]);
        writing.execute_batch("ROLLBACK;").unwrap();

        mine.join()
            .unwrap()
            .expect("this process's migration failed");
        let status = second.wait().unwrap();
        // The pipe closed with the process, so this ends.
        let rest: Vec<String> = said.iter().collect();
        assert!(status.success(), "the second process failed: {rest:?}");
        assert!(
            rest.iter().any(|line| line.contains("1 passed")),
            "the second process ran no test: {rest:?}"
        );

        // Read through plain connections: another `Store::open` would repair a doubled index.
        assert_eq!(columns_named(&path, "runs", "task_id"), 1);
        assert_eq!(columns_named(&path, "runs", "spec_hash"), 1);
        for index in ["runs_task_seq", "runs_spec_seq", "runs_task_spec_seq"] {
            assert!(has_index(&path, index), "{index} is missing");
        }
        assert_eq!(index_rows_by_annotation(&path), annotations_by_id(&path));
        assert_eq!(index_rows_by_annotation(&path).len(), 2, "no fixture");
        assert_eq!(stamped_version(&path), SCHEMA_VERSION);
    }
}

/// Saved terminal output for restoring a pane.
#[cfg(test)]
mod scrollback_tests {
    use super::*;

    #[test]
    fn round_trips_output_for_the_same_program() {
        let store = Store::open_in_memory().unwrap();
        store
            .save_scrollback("pane_1", Some("/bin/zsh"), Some("/proj"), "$ ls\nsrc\n")
            .unwrap();
        assert_eq!(
            store.load_scrollback("pane_1", Some("/bin/zsh")).unwrap(),
            Some("$ ls\nsrc\n".to_string())
        );
    }

    #[test]
    fn refuses_to_restore_output_from_a_different_program() {
        // A saved session is keyed by pane id, and ids are reused across runs. Restoring
        // a local shell's history into what is now an SSH session would put output on
        // screen that never belonged to it — and on a remote host, that is misleading in
        // a way that matters.
        let store = Store::open_in_memory().unwrap();
        store
            .save_scrollback("pane_1", Some("/bin/zsh"), None, "local output")
            .unwrap();

        assert_eq!(store.load_scrollback("pane_1", Some("ssh")).unwrap(), None);
        assert_eq!(store.load_scrollback("pane_1", None).unwrap(), None);
    }

    #[test]
    fn an_ssh_panes_output_is_not_returned_to_a_plain_shell_with_the_same_key() {
        // The other direction, and the one that matters once the hook can be installed
        // on a remote host: a pane that was `ssh build-server-07` last run holds a local
        // shell this run, and the remote's output — its prompt, its paths, its hostname —
        // must not appear in it. Pane ids are reused across runs, so the program is the
        // only thing standing between the two.
        //
        // Carrying the integration marker to a host (spec 04.4) added an *argument* to
        // `ssh`, not a program, so this key is unchanged by it. Anyone widening the key
        // to make a restore more forgiving should fail here first.
        let store = Store::open_in_memory().unwrap();
        let remote = "build-server-07% systemctl status tervin";
        store
            .save_scrollback("pane_1", Some("ssh"), None, remote)
            .unwrap();

        assert_eq!(store.load_scrollback("pane_1", None).unwrap(), None);
        assert_eq!(
            store.load_scrollback("pane_1", Some("/bin/zsh")).unwrap(),
            None
        );
        // And it does still come back to the pane it belongs to. Without this the
        // refusal above could be a broken restore rather than a guard.
        assert_eq!(
            store.load_scrollback("pane_1", Some("ssh")).unwrap(),
            Some(remote.to_string())
        );
    }

    #[test]
    fn a_plain_shell_pane_is_matched_by_its_absent_program() {
        // A pane with no explicit program is the user's default shell. `None` has to
        // match `None`, or an ordinary pane would never restore.
        let store = Store::open_in_memory().unwrap();
        store
            .save_scrollback("pane_1", None, None, "output")
            .unwrap();
        assert_eq!(
            store.load_scrollback("pane_1", None).unwrap(),
            Some("output".to_string())
        );
    }

    #[test]
    fn over_long_output_keeps_the_end_and_stays_valid_utf8() {
        let store = Store::open_in_memory().unwrap();
        // Multi-byte, so a byte-wise trim would split a character and produce output
        // that renders as a replacement glyph in the restored pane.
        let filler = "é".repeat(Store::MAX_SCROLLBACK_BYTES);
        let body = format!("{filler}THE-NEWEST-LINE");
        store.save_scrollback("pane_1", None, None, &body).unwrap();

        let loaded = store.load_scrollback("pane_1", None).unwrap().unwrap();
        assert!(loaded.len() <= Store::MAX_SCROLLBACK_BYTES);
        // The newest output is what a restored pane should show; cutting the tail would
        // restore a screen that stops mid-session.
        assert!(
            loaded.ends_with("THE-NEWEST-LINE"),
            "the end of the output was discarded"
        );
        // Valid UTF-8 by construction — `String` would not have survived otherwise, but
        // assert the boundary was respected rather than relying on that.
        assert!(!loaded.starts_with('\u{FFFD}'));
    }

    #[test]
    fn saving_again_replaces_rather_than_accumulates() {
        let store = Store::open_in_memory().unwrap();
        store
            .save_scrollback("pane_1", None, None, "first")
            .unwrap();
        store
            .save_scrollback("pane_1", None, None, "second")
            .unwrap();
        assert_eq!(
            store.load_scrollback("pane_1", None).unwrap(),
            Some("second".to_string())
        );
    }

    #[test]
    fn retaining_drops_panes_that_are_no_longer_in_the_session() {
        let store = Store::open_in_memory().unwrap();
        for key in ["a", "b", "c"] {
            store.save_scrollback(key, None, None, "x").unwrap();
        }

        let removed = store
            .retain_scrollback(&["a".to_string(), "c".to_string()])
            .unwrap();
        assert_eq!(removed, 1);
        assert!(store.load_scrollback("a", None).unwrap().is_some());
        assert!(store.load_scrollback("b", None).unwrap().is_none());
        assert!(store.load_scrollback("c", None).unwrap().is_some());
    }

    #[test]
    fn retaining_nothing_clears_everything() {
        // The case that matters: session restore turned off should not leave old
        // terminal output sitting on disk.
        let store = Store::open_in_memory().unwrap();
        store.save_scrollback("a", None, None, "x").unwrap();
        assert_eq!(store.retain_scrollback(&[]).unwrap(), 1);
        assert!(store.load_scrollback("a", None).unwrap().is_none());
    }

    #[test]
    fn pruning_respects_the_retention_window_and_forever_means_forever() {
        let store = Store::open_in_memory().unwrap();
        store.save_scrollback("recent", None, None, "x").unwrap();

        // Nothing is old enough yet.
        assert_eq!(store.prune_scrollback(30).unwrap(), 0);
        // 0 days is "keep indefinitely", not "delete everything" — the same meaning the
        // history retention control uses, and getting it backwards would silently
        // destroy data.
        assert_eq!(store.prune_scrollback(0).unwrap(), 0);
        assert!(store.load_scrollback("recent", None).unwrap().is_some());
    }

    #[test]
    fn output_older_than_the_window_is_not_loaded_though_nothing_pruned_it() {
        // The startup prune can fail, and what it failed to delete is still past its window.
        let store = Store::open_in_memory().unwrap();
        store.save_scrollback("old", None, None, "x").unwrap();
        store.save_scrollback("recent", None, None, "x").unwrap();
        let past = tervin_core::now() - SignedDuration::from_hours(24 * 31);
        store
            .conn
            .lock()
            .execute(
                "UPDATE pane_scrollback SET saved_at = ?1 WHERE pane_key = 'old'",
                params![rfc3339(&past)],
            )
            .unwrap();

        let within = |key: &str, days| store.load_scrollback_within(key, None, days).unwrap();
        assert_eq!(within("old", 30), None);
        assert!(within("recent", 30).is_some());
        assert!(within("old", 60).is_some());
        // 0 keeps indefinitely, as it does for the prune.
        assert!(within("old", 0).is_some());
    }

    #[test]
    fn a_pane_with_no_saved_output_simply_has_none() {
        let store = Store::open_in_memory().unwrap();
        assert_eq!(store.load_scrollback("never-seen", None).unwrap(), None);
    }
}

/// Saved commands: storage, replacement, and ranking.
#[cfg(test)]
mod saved_command_tests {
    use super::*;
    use crate::saved::SavedCommand;

    fn cmd(name: &str, template: &str) -> SavedCommand {
        SavedCommand {
            id: format!("sc_{name}"),
            name: name.to_string(),
            template: template.to_string(),
            description: None,
            uses: 0,
        }
    }

    #[test]
    fn round_trips_a_saved_command() {
        let store = Store::open_in_memory().unwrap();
        store
            .upsert_saved_command(&cmd("deploy", "deploy {{env:staging}}"))
            .unwrap();

        let all = store.saved_commands().unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].name, "deploy");
        assert_eq!(all[0].template, "deploy {{env:staging}}");
    }

    #[test]
    fn saving_the_same_name_refines_it_without_resetting_its_use_count() {
        // Someone tweaking yesterday's command expects to overwrite it, and losing the
        // ranking as a side effect would push it back down the list for no reason.
        let store = Store::open_in_memory().unwrap();
        store.upsert_saved_command(&cmd("deploy", "old")).unwrap();
        let id = store.saved_commands().unwrap()[0].id.clone();
        store.record_saved_command_use(&id).unwrap();
        store.record_saved_command_use(&id).unwrap();

        let mut refined = cmd("deploy", "new and better");
        // A caller that generates a fresh id must not create a second row.
        refined.id = "sc_different".to_string();
        store.upsert_saved_command(&refined).unwrap();

        let all = store.saved_commands().unwrap();
        assert_eq!(all.len(), 1, "a duplicate row was created");
        assert_eq!(all[0].template, "new and better");
        assert_eq!(all[0].uses, 2, "the use count was reset");
        assert_eq!(all[0].id, id, "the id changed under existing references");
    }

    #[test]
    fn ranks_by_what_you_reach_for() {
        let store = Store::open_in_memory().unwrap();
        for name in ["alpha", "beta", "gamma"] {
            store.upsert_saved_command(&cmd(name, "x")).unwrap();
        }
        let beta = store
            .saved_commands()
            .unwrap()
            .into_iter()
            .find(|c| c.name == "beta")
            .unwrap();
        store.record_saved_command_use(&beta.id).unwrap();

        assert_eq!(store.saved_commands().unwrap()[0].name, "beta");
    }

    #[test]
    fn unused_commands_are_ordered_predictably() {
        // With no use counts to separate them the list must not shuffle between opens.
        let store = Store::open_in_memory().unwrap();
        for name in ["gamma", "alpha", "beta"] {
            store.upsert_saved_command(&cmd(name, "x")).unwrap();
        }
        let names: Vec<String> = store
            .saved_commands()
            .unwrap()
            .into_iter()
            .map(|c| c.name)
            .collect();
        assert_eq!(names, vec!["alpha", "beta", "gamma"]);
    }

    #[test]
    fn a_command_with_no_name_or_no_body_is_refused_with_a_reason() {
        let store = Store::open_in_memory().unwrap();
        for (name, template) in [("", "ls"), ("  ", "ls"), ("name", ""), ("name", "   ")] {
            let err = store
                .upsert_saved_command(&cmd(name, template))
                .expect_err("empty input should be refused");
            // Guidance, not a failure: the message is shown to the person who typed it.
            assert!(matches!(err, StoreError::Invalid(_)), "{err:?}");
            assert!(err.to_string().contains("needs a name"));
        }
        assert!(store.saved_commands().unwrap().is_empty());
    }

    #[test]
    fn an_absurdly_long_command_is_refused_and_says_the_limit() {
        let store = Store::open_in_memory().unwrap();
        let huge = "x".repeat(crate::saved::MAX_TEMPLATE + 1);
        let err = store
            .upsert_saved_command(&cmd("pasted", &huge))
            .expect_err("an over-long template should be refused");
        assert!(err
            .to_string()
            .contains(&crate::saved::MAX_TEMPLATE.to_string()));
    }

    #[test]
    fn name_and_body_are_trimmed_so_a_stray_space_is_not_a_new_command() {
        let store = Store::open_in_memory().unwrap();
        store
            .upsert_saved_command(&cmd("deploy", "  deploy  "))
            .unwrap();
        store
            .upsert_saved_command(&cmd("  deploy  ", "again"))
            .unwrap();

        let all = store.saved_commands().unwrap();
        assert_eq!(all.len(), 1, "a trailing space created a second command");
        assert_eq!(all[0].template, "again");
    }

    #[test]
    fn deleting_removes_only_that_command() {
        let store = Store::open_in_memory().unwrap();
        store.upsert_saved_command(&cmd("keep", "x")).unwrap();
        store.upsert_saved_command(&cmd("drop", "y")).unwrap();

        let drop_id = store
            .saved_commands()
            .unwrap()
            .into_iter()
            .find(|c| c.name == "drop")
            .unwrap()
            .id;
        store.delete_saved_command(&drop_id).unwrap();

        let names: Vec<String> = store
            .saved_commands()
            .unwrap()
            .into_iter()
            .map(|c| c.name)
            .collect();
        assert_eq!(names, vec!["keep"]);
    }

    #[test]
    fn recording_a_use_for_something_gone_is_harmless() {
        let store = Store::open_in_memory().unwrap();
        assert!(store.record_saved_command_use("sc_never").is_ok());
        assert!(store.delete_saved_command("sc_never").is_ok());
    }
}

/// Recent directories: recording, bounding, and what frecency is for.
#[cfg(test)]
mod recent_dir_tests {
    use super::*;
    use crate::model::RecentDir;

    #[test]
    fn records_a_visit_and_counts_repeats() {
        let store = Store::open_in_memory().unwrap();
        store.record_directory("/proj/app").unwrap();
        store.record_directory("/proj/app").unwrap();
        store.record_directory("/proj/docs").unwrap();

        let dirs = store.recent_directories().unwrap();
        let app = dirs.iter().find(|d| d.path == "/proj/app").unwrap();
        assert_eq!(app.visits, 2);
        assert_eq!(dirs.len(), 2);
    }

    #[test]
    fn a_trailing_slash_is_the_same_directory() {
        // OSC 7 reports a trailing slash on some shells and not others. Two entries for
        // one directory would split its visit count and rank it lower than it deserves.
        let store = Store::open_in_memory().unwrap();
        store.record_directory("/proj/app").unwrap();
        store.record_directory("/proj/app/").unwrap();

        let dirs = store.recent_directories().unwrap();
        assert_eq!(dirs.len(), 1);
        assert_eq!(dirs[0].visits, 2);
    }

    #[test]
    fn a_reading_that_is_cut_short_leaves_neither_its_marker_nor_a_row() {
        let store = Store::open_in_memory().unwrap();
        let rows = ["a", "b"].map(|key| (key.to_string(), "new".to_string()));
        let break_b = "CREATE TRIGGER cut BEFORE INSERT ON kv WHEN NEW.key = 'b'
                       BEGIN SELECT RAISE(ABORT, 'cut'); END";
        store.conn.lock().execute_batch(break_b).unwrap();
        assert!(store.kv_once("done", "1", &rows).is_err());
        assert_eq!(store.kv_get("done").unwrap(), None);
        assert_eq!(store.kv_get("a").unwrap(), None);

        store.conn.lock().execute_batch("DROP TRIGGER cut").unwrap();
        store.kv_set("a", "kept").unwrap();
        assert!(store.kv_once("done", "1", &rows).unwrap());
        assert!(!store.kv_once("done", "2", &rows).unwrap());
        let read = |key: &str| store.kv_get(key).unwrap();
        assert_eq!(read("a").as_deref(), Some("kept"));
        assert_eq!(read("b").as_deref(), Some("new"));
        assert_eq!(read("done").as_deref(), Some("1"));
    }

    #[test]
    fn an_empty_path_is_not_a_place() {
        let store = Store::open_in_memory().unwrap();
        store.record_directory("").unwrap();
        store.record_directory("/").unwrap();
        // `/` normalises to empty once the trailing slash is stripped, and nobody means
        // to navigate back to the root from a picker.
        assert!(store.recent_directories().unwrap().is_empty());
    }

    #[test]
    fn the_table_stays_bounded() {
        let store = Store::open_in_memory().unwrap();
        for i in 0..Store::MAX_RECENT_DIRS + 40 {
            store.record_directory(&format!("/proj/dir{i}")).unwrap();
        }
        // Trimmed on write, so the bound holds at all times rather than eventually.
        assert_eq!(
            store.recent_directories().unwrap().len(),
            Store::MAX_RECENT_DIRS
        );
    }

    #[test]
    fn forgetting_removes_one_directory() {
        let store = Store::open_in_memory().unwrap();
        store.record_directory("/proj/gone").unwrap();
        store.record_directory("/proj/here").unwrap();
        store.forget_directory("/proj/gone").unwrap();

        let paths: Vec<String> = store
            .recent_directories()
            .unwrap()
            .into_iter()
            .map(|d| d.path)
            .collect();
        assert_eq!(paths, vec!["/proj/here".to_string()]);
    }

    #[test]
    fn a_freshly_recorded_directory_reads_as_recent() {
        let store = Store::open_in_memory().unwrap();
        store.record_directory("/proj/app").unwrap();
        // The age is computed at read time, so a just-recorded directory must land in
        // the "today" band rather than at some default.
        assert!(store.recent_directories().unwrap()[0].age_hours < 1.0);
    }

    /// The ranking itself, which is the part that decides whether the feature feels
    /// right. Tested on the value rather than through the database, so each case is one
    /// clear comparison.
    #[test]
    fn frecency_prefers_where_you_actually_work() {
        let dir = |visits, age_hours| RecentDir {
            path: "/x".to_string(),
            visits,
            age_hours,
        };

        // The case pure recency gets wrong: you glance at a directory once, and it
        // outranks the one you have been in fifty times today.
        let daily = dir(50, 2.0);
        let glanced = dir(1, 0.1);
        assert!(daily.frecency() > glanced.frecency());

        // The case a pure visit count gets wrong: somewhere you lived in months ago and
        // have not opened since stays at the top forever.
        let abandoned = dir(80, 24.0 * 90.0);
        let current = dir(10, 3.0);
        assert!(current.frecency() > abandoned.frecency());

        // And within the same band, more visits wins.
        assert!(dir(9, 3.0).frecency() > dir(3, 3.0).frecency());
        // While across bands, the same count decays.
        assert!(dir(5, 1.0).frecency() > dir(5, 24.0 * 10.0).frecency());
    }

    #[test]
    fn frecency_never_goes_negative_or_undefined() {
        // `age_hours` is clamped at read time, but a row with a corrupt timestamp reads
        // as f64::MAX and must still produce a usable ordering rather than a NaN that
        // makes the sort comparator arbitrary.
        let broken = RecentDir {
            path: "/x".to_string(),
            visits: 0,
            age_hours: f64::MAX,
        };
        assert!(broken.frecency().is_finite());
        assert!(broken.frecency() >= 0.0);
    }
}

/// Command history: the thing a shell's own `Ctrl-R` cannot do.
#[cfg(test)]
mod command_history_tests {
    use super::*;
    use crate::model::CommandHit;

    fn block_at(
        command: &str,
        status: BlockStatus,
        project: Option<&str>,
        minutes_ago: i64,
    ) -> Block {
        let mut b = Block::new(
            PaneId::from_external("pane_1"),
            SessionId::new(),
            command,
            "/proj",
            "local",
        );
        b.status = status;
        b.project = project.map(str::to_string);
        b.started_at = tervin_core::now() - SignedDuration::from_mins(minutes_ago);
        b
    }

    #[test]
    fn deduplicates_a_command_run_many_times() {
        // Twenty rows for one command would fill the list rather than making it findable.
        let store = Store::open_in_memory().unwrap();
        for i in 0..5 {
            store
                .upsert_block(&block_at("cargo test", BlockStatus::Succeeded, None, i))
                .unwrap();
        }
        store
            .upsert_block(&block_at("cargo build", BlockStatus::Succeeded, None, 10))
            .unwrap();

        let hits = store.command_history(None, 50).unwrap();
        assert_eq!(hits.len(), 2);
        let test = hits.iter().find(|h| h.command == "cargo test").unwrap();
        assert_eq!(test.uses, 5);
    }

    #[test]
    fn a_command_a_set_up_shell_reported_is_no_command_that_was_run_here() {
        let store = Store::open_in_memory().unwrap();
        let ours = block_at("make", BlockStatus::Failed, None, 5);
        let mut far = block_at("make", BlockStatus::Succeeded, None, 1);
        far.pane_id = ours.pane_id.clone();
        far.host = "ssh build".into();
        let mut only_there = far.clone();
        only_there.id = BlockId::new();
        only_there.command = "reboot".into();
        for block in [&ours, &far, &only_there] {
            store.upsert_block(block).unwrap();
        }

        let hits = store.command_history(None, 10).unwrap();
        assert_eq!(hits.len(), 1, "{hits:?}");
        assert_eq!((hits[0].uses, hits[0].failed_last_time()), (1, true));
        let facts = store.pane_block_facts(&ours.pane_id, 10).unwrap();
        assert_eq!(facts.len(), 1, "{facts:?}");
        assert_eq!(facts[0].id, ours.id);
        assert!(
            store.get_block(&far.id).unwrap().is_some(),
            "kept, and drawn"
        );
    }

    #[test]
    fn reports_the_status_of_the_most_recent_run_not_the_best_one() {
        // What someone wants to know before reusing a command is whether it worked *last
        // time*. Reporting the best outcome would be reassuring and wrong.
        let store = Store::open_in_memory().unwrap();
        store
            .upsert_block(&block_at("flaky", BlockStatus::Succeeded, None, 120))
            .unwrap();
        store
            .upsert_block(&block_at("flaky", BlockStatus::Failed, None, 5))
            .unwrap();

        let hit = &store.command_history(None, 10).unwrap()[0];
        assert_eq!(hit.last_status, "failed");
        assert!(hit.failed_last_time());
    }

    #[test]
    fn a_command_that_succeeded_most_recently_is_not_flagged() {
        let store = Store::open_in_memory().unwrap();
        store
            .upsert_block(&block_at("ok", BlockStatus::Failed, None, 120))
            .unwrap();
        store
            .upsert_block(&block_at("ok", BlockStatus::Succeeded, None, 5))
            .unwrap();
        assert!(!store.command_history(None, 10).unwrap()[0].failed_last_time());
    }

    #[test]
    fn scopes_to_a_project_when_asked() {
        let store = Store::open_in_memory().unwrap();
        store
            .upsert_block(&block_at(
                "in-tervin",
                BlockStatus::Succeeded,
                Some("tervin"),
                1,
            ))
            .unwrap();
        store
            .upsert_block(&block_at(
                "in-other",
                BlockStatus::Succeeded,
                Some("other"),
                2,
            ))
            .unwrap();

        let scoped: Vec<String> = store
            .command_history(Some("tervin"), 10)
            .unwrap()
            .into_iter()
            .map(|h| h.command)
            .collect();
        assert_eq!(scoped, vec!["in-tervin"]);
        // And unscoped sees both, because "that command from the other repo" is the whole
        // reason this beats a shell's own history.
        assert_eq!(store.command_history(None, 10).unwrap().len(), 2);
    }

    #[test]
    fn an_empty_command_is_not_history() {
        let store = Store::open_in_memory().unwrap();
        store
            .upsert_block(&block_at("   ", BlockStatus::Succeeded, None, 1))
            .unwrap();
        assert!(store.command_history(None, 10).unwrap().is_empty());
    }

    #[test]
    fn a_fresh_command_reads_as_recent() {
        let store = Store::open_in_memory().unwrap();
        store
            .upsert_block(&block_at("just now", BlockStatus::Succeeded, None, 0))
            .unwrap();
        assert!(store.command_history(None, 10).unwrap()[0].age_hours < 1.0);
    }

    #[test]
    fn frecency_prefers_what_you_actually_run() {
        let hit = |uses, age_hours| CommandHit {
            command: "x".to_string(),
            uses,
            age_hours,
            last_status: "succeeded".to_string(),
        };
        // The case pure recency gets wrong.
        assert!(hit(40, 3.0).frecency() > hit(1, 0.1).frecency());
        // The case a pure count gets wrong.
        assert!(hit(10, 2.0).frecency() > hit(90, 24.0 * 120.0).frecency());
        // And a corrupt timestamp must still order rather than produce a NaN.
        assert!(hit(0, f64::MAX).frecency().is_finite());
    }

    #[test]
    fn no_query_filter_is_applied_so_a_fuzzy_match_can_still_find_things() {
        // A SQL `LIKE` prefilter would exclude the non-contiguous matches a fuzzy search
        // exists to find, which is why the query is not a parameter here at all.
        let store = Store::open_in_memory().unwrap();
        store
            .upsert_block(&block_at(
                "cargo test --workspace",
                BlockStatus::Succeeded,
                None,
                1,
            ))
            .unwrap();
        // `ctw` matches nothing by substring but everything by subsequence.
        assert_eq!(store.command_history(None, 10).unwrap().len(), 1);
    }
}

/// Annotations anchored to a range of a Block's output.
///
/// On disk in a temporary directory rather than in memory, because the claim these
/// exist for is that a line range written today is still there after the process that
/// wrote it is gone — and an in-memory database cannot be reopened at all.
#[cfg(test)]
mod annotation_tests {
    use super::*;

    fn stored_block(store: &Store) -> BlockId {
        let mut b = Block::new(
            PaneId::new(),
            SessionId::new(),
            "cargo test --workspace",
            "/proj",
            "local",
        );
        b.status = BlockStatus::Failed;
        b.output.inline = b"running 12 tests\nthread 'a' panicked\ntest result: FAILED\n".to_vec();
        b.output.total_bytes = b.output.inline.len() as u64;
        store.upsert_block(&b).unwrap();
        b.id
    }

    #[test]
    fn an_annotation_survives_reopening_the_database() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("workspace.db");

        let id = {
            let store = Store::open(&path).unwrap();
            let id = stored_block(&store);
            store
                .add_annotation(&id, 2, 3, "the panic is in the fixture, not the code")
                .unwrap();
            id
        };

        // A new connection to the same file, which is what a relaunch is.
        let store = Store::open(&path).unwrap();
        let found = store.annotations_for(&id).unwrap();
        assert_eq!(found.len(), 1, "{found:?}");
        // The range and not just the text: an annotation that came back pointing at
        // different lines would be a note about output nobody wrote it against.
        assert_eq!((found[0].first_line, found[0].last_line), (2, 3));
        assert_eq!(found[0].text, "the panic is in the fixture, not the code");
        assert_eq!(found[0].block_id, id);
    }

    #[test]
    fn deleting_a_block_takes_its_annotations_with_it() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("workspace.db")).unwrap();
        let kept = stored_block(&store);
        let doomed = stored_block(&store);
        store.add_annotation(&kept, 1, 1, "still relevant").unwrap();
        store.add_annotation(&doomed, 1, 2, "about to go").unwrap();

        // Through the store's own connection deliberately: `ON DELETE CASCADE` only
        // fires where `foreign_keys` is ON, and that pragma is per-connection. A second
        // connection opened by the test would delete the Block and silently leave the
        // annotation behind, which would prove the opposite of what this claims.
        {
            let conn = store.conn.lock();
            conn.execute("DELETE FROM blocks WHERE id = ?1", params![doomed.as_str()])
                .unwrap();
        }

        assert!(
            store.annotations_for(&doomed).unwrap().is_empty(),
            "the annotation outlived the output its line numbers refer to"
        );
        assert_eq!(store.annotations_for(&kept).unwrap().len(), 1);
    }

    #[test]
    fn an_annotation_on_a_block_that_was_never_stored_is_refused_with_a_reason() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("workspace.db")).unwrap();
        let err = store
            .add_annotation(&BlockId::from_external("blk_nothing"), 1, 1, "nowhere")
            .unwrap_err();
        // Guidance rather than a failure, and in words: the alternative is SQLite's own
        // "FOREIGN KEY constraint failed" reaching the person who wrote the note.
        assert!(matches!(err, StoreError::Invalid(_)), "{err:?}");
        assert!(err.to_string().contains("Block"), "{err}");
    }

    #[test]
    fn an_annotation_with_no_words_is_refused_rather_than_stored_empty() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("workspace.db")).unwrap();
        let id = stored_block(&store);
        // A blank annotation is a marked region that says nothing, which on screen is a
        // border with no explanation for it.
        let err = store.add_annotation(&id, 1, 1, "   \n ").unwrap_err();
        assert!(matches!(err, StoreError::Invalid(_)), "{err:?}");
        assert!(store.annotations_for(&id).unwrap().is_empty());
    }

    #[test]
    fn an_annotation_longer_than_the_ceiling_is_refused_with_both_numbers() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("workspace.db")).unwrap();
        let id = stored_block(&store);
        let pasted = "x".repeat(MAX_ANNOTATION + 1);
        let err = store.add_annotation(&id, 1, 1, &pasted).unwrap_err();
        assert!(matches!(err, StoreError::Invalid(_)), "{err:?}");
        // Both numbers, so the message says how much to cut rather than that it is too
        // long — the same shape `upsert_saved_command` uses for the same reason.
        let message = err.to_string();
        assert!(
            message.contains(&(MAX_ANNOTATION + 1).to_string()),
            "{message}"
        );
        assert!(message.contains(&MAX_ANNOTATION.to_string()), "{message}");
    }

    #[test]
    fn a_range_that_ends_before_it_starts_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("workspace.db")).unwrap();
        let id = stored_block(&store);
        assert!(matches!(
            store.add_annotation(&id, 9, 4, "backwards").unwrap_err(),
            StoreError::Invalid(_)
        ));
        // And line 0, which is a line nobody can point at: the first line a reader sees
        // is 1, so a region starting at 0 marks nothing on screen.
        assert!(matches!(
            store.add_annotation(&id, 0, 3, "from nowhere").unwrap_err(),
            StoreError::Invalid(_)
        ));
        assert!(store.annotations_for(&id).unwrap().is_empty());
    }

    #[test]
    fn annotations_come_back_in_the_order_they_appear_in_the_output() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("workspace.db")).unwrap();
        let id = stored_block(&store);
        store.add_annotation(&id, 30, 31, "third").unwrap();
        store.add_annotation(&id, 1, 1, "first").unwrap();
        store.add_annotation(&id, 4, 9, "second").unwrap();

        // Written out of order, read in reading order: these are looked at beside the
        // lines they point at, not as a feed.
        let texts: Vec<String> = store
            .annotations_for(&id)
            .unwrap()
            .into_iter()
            .map(|a| a.text)
            .collect();
        assert_eq!(texts, vec!["first", "second", "third"]);
    }

    #[test]
    fn removing_one_annotation_leaves_the_others_and_the_block() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("workspace.db")).unwrap();
        let id = stored_block(&store);
        let gone = store.add_annotation(&id, 1, 1, "wrong line").unwrap();
        store.add_annotation(&id, 2, 2, "right line").unwrap();

        store.remove_annotation(&gone.id).unwrap();

        let left = store.annotations_for(&id).unwrap();
        assert_eq!(left.len(), 1, "{left:?}");
        assert_eq!(left[0].text, "right line");
        // Removing a note about output must not touch the output.
        assert!(store.get_block(&id).unwrap().is_some());
    }

    #[test]
    fn an_installed_database_gains_the_annotations_table() {
        // The table is new, and `CREATE TABLE IF NOT EXISTS` runs on every open rather
        // than only on a fresh file — which is the whole of the upgrade path here, since
        // nothing was added to an existing table. A database that already exists is the
        // case a fresh-install test cannot see.
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("workspace.db");
        {
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch("CREATE TABLE something_older (id TEXT PRIMARY KEY);")
                .unwrap();
        }

        let store = Store::open(&path).unwrap();
        let id = stored_block(&store);
        store
            .add_annotation(&id, 1, 2, "written after the upgrade")
            .unwrap();
        assert_eq!(store.annotations_for(&id).unwrap().len(), 1);
    }

    /// A file from before the table opens with its answer standing, and an older Tervin's grant,
    /// which is a plain update of the row, moves the revision (#493).
    #[test]
    fn an_answer_from_before_the_revision_stands_and_a_plain_update_moves_it() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("workspace.db");
        let key = "workspace_dir.consent:/p";
        let store = Store::open(&path).unwrap();
        store.kv_set(key, "old answer").unwrap();
        drop(store);
        let old = rusqlite::Connection::open(&path).unwrap();
        old.execute_batch(
            "DROP TRIGGER consent_moves_on_insert; DROP TRIGGER consent_moves_on_update;
             DROP TRIGGER consent_moves_on_delete; DROP TABLE consent_revisions;",
        )
        .unwrap();

        let store = Store::open(&path).unwrap();
        assert_eq!(
            store.consent_read(key).unwrap(),
            (Some("old answer".to_string()), 0)
        );
        old.execute("UPDATE kv SET value = 'older grant' WHERE key = ?1", [key])
            .unwrap();
        assert_eq!(store.consent_read(key).unwrap().1, 1);
        assert!(!store.consent_grant(key, 0, "late grant").unwrap());
    }
}
