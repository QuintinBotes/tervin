//! `knowledge.sqlite3`: the text of the projects somebody switched indexing on for, and
//! the full-text search over it (spec 014).
//!
//! **A file of its own**, for `tervin-work`'s reason: `PRAGMA user_version` is one number
//! per file, and this crate's schema moves by itself. Everything in it is made again from
//! the project's files, so nothing here is worth repairing and a project's rows are dropped
//! rather than fixed.
//!
//! It holds file content, so the caller asks before it fills it: nothing here knows which
//! project a person said yes to.

use crate::chunk::{chunk, CHUNK_MAX_FILE_BYTES};
use crate::Snapshot;
use rusqlite::{params, Connection, OpenFlags, OptionalExtension, TransactionBehavior};
use serde::Serialize;
use std::collections::HashMap;
use std::io::Read;
use std::path::Path;
use tervin_core::paths::CheckedDir;

/// The schema this build writes, and the only one it opens.
const SCHEMA_VERSION: i64 = 1;

/// Most words of a query that are searched for. A pasted page is not a question, and every
/// word is another term SQLite ranks every chunk by.
const MOST_WORDS: usize = 32;

#[derive(Debug, thiserror::Error)]
pub enum KnowledgeError {
    #[error("database error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("i/o error: {0}")]
    Io(#[from] std::io::Error),
    #[error("the search index is at version {found} and this Tervin reads version {SCHEMA_VERSION}, so it was left alone")]
    Newer { found: i64 },
    #[error("a newer request replaced this one")]
    Replaced,
}

type Result<T> = std::result::Result<T, KnowledgeError>;

/// What one project's last run found.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Indexed {
    pub files: i64,
    pub chunks: i64,
    /// Files the walk found and no text was taken from: binary, or too large.
    pub skipped: i64,
    /// The walk stopped at a limit, so part of the project is not here.
    pub truncated: bool,
    /// When, in RFC 3339.
    pub at: String,
}

/// Whole lines of a project's file that answer a query.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Passage {
    /// From the project's root, with `/`.
    pub path: String,
    pub start_line: i64,
    pub end_line: i64,
    /// As it was when the project was last indexed.
    pub text: String,
}

pub struct Knowledge {
    conn: Connection,
}

impl Knowledge {
    /// Open the file, making it if it is not there.
    pub fn open(path: &Path) -> Result<Self> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        private(path, true)?;
        let mut conn = Connection::open(path)?;
        conn.busy_timeout(std::time::Duration::from_secs(5))?;
        refuse_another_version(&conn)?;
        conn.pragma_update_and_check(None, "journal_mode", "WAL", |_| Ok(()))?;
        for sidecar in ["-wal", "-shm"] {
            let mut name = path.as_os_str().to_owned();
            name.push(sidecar);
            private(Path::new(&name), false)?;
        }
        // Load-bearing: a file's chunks go with it, and the triggers below take each one
        // out of the search.
        conn.pragma_update(None, "foreign_keys", "ON")?;
        // A project switched off is forgotten, not left in pages nothing points at.
        conn.pragma_update(None, "secure_delete", "ON")?;
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        tx.execute_batch(
            "CREATE TABLE IF NOT EXISTS projects (
                root      TEXT PRIMARY KEY,
                files     INTEGER NOT NULL,
                chunks    INTEGER NOT NULL,
                skipped   INTEGER NOT NULL,
                truncated INTEGER NOT NULL,
                at        TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS files (
                id           INTEGER PRIMARY KEY,
                project_root TEXT NOT NULL,
                path         TEXT NOT NULL,
                size         INTEGER NOT NULL,
                mtime        TEXT NOT NULL,
                -- A file no text was taken from is kept, so it is not read again until it
                -- changes.
                skipped      INTEGER NOT NULL,
                UNIQUE (project_root, path)
            );
            CREATE TABLE IF NOT EXISTS chunks (
                id         INTEGER PRIMARY KEY,
                file_id    INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
                start_line INTEGER NOT NULL,
                end_line   INTEGER NOT NULL,
                text       TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS chunks_file ON chunks(file_id);
            CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts
                USING fts5(text, content='chunks', content_rowid='id');
            INSERT INTO chunks_fts(chunks_fts, rank) VALUES ('secure-delete', 1);
            CREATE TRIGGER IF NOT EXISTS chunks_added AFTER INSERT ON chunks BEGIN
                INSERT INTO chunks_fts(rowid, text) VALUES (new.id, new.text);
            END;
            CREATE TRIGGER IF NOT EXISTS chunks_removed AFTER DELETE ON chunks BEGIN
                INSERT INTO chunks_fts(chunks_fts, rowid, text)
                    VALUES ('delete', old.id, old.text);
            END;",
        )?;
        tx.pragma_update(None, "user_version", SCHEMA_VERSION)?;
        tx.commit()?;
        Ok(Self { conn })
    }

    /// Open the file to search it, or `None` where there is none. Never writes.
    pub fn open_to_read(path: &Path) -> Result<Option<Self>> {
        if !path.exists() {
            return Ok(None);
        }
        let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        conn.busy_timeout(std::time::Duration::from_secs(5))?;
        refuse_another_version(&conn)?;
        Ok(Some(Self { conn }))
    }

    /// Bring one project's rows to what `walked` found, in one transaction.
    ///
    /// A file whose size and modification time have not moved is not read. `current` is
    /// asked before each one that is, and once it answers no, nothing is kept.
    pub fn index(
        &mut self,
        project: &str,
        walked: &Snapshot,
        current: impl Fn() -> bool,
    ) -> Result<Indexed> {
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        // What was there before, less each file found again: what is left has gone.
        let mut before: HashMap<String, (i64, i64, String)> = tx
            .prepare("SELECT path, id, size, mtime FROM files WHERE project_root = ?1")?
            .query_map(params![project], |row| {
                Ok((row.get(0)?, (row.get(1)?, row.get(2)?, row.get(3)?)))
            })?
            .collect::<std::result::Result<_, _>>()?;

        for entry in walked.entries.iter().filter(|entry| !entry.is_dir) {
            if !current() {
                return Err(KnowledgeError::Replaced);
            }
            let held = before.remove(&entry.path);
            // One whose name the walk could only spell lossily would be opened as another
            // file, perhaps an ignored one, so it is left out like one that cannot be opened.
            let opened = entry
                .spelled_as_on_disk
                .then(|| open(&walked.root, &entry.path))
                .flatten();
            // One that cannot be opened is left out like one that has gone.
            let Some((mut file, size, mtime)) = opened else {
                if let Some((id, ..)) = held {
                    tx.execute("DELETE FROM files WHERE id = ?1", params![id])?;
                }
                continue;
            };
            match held {
                Some((_, s, ref m)) if s == size && *m == mtime => continue,
                Some((id, ..)) => {
                    tx.execute("DELETE FROM files WHERE id = ?1", params![id])?;
                }
                None => {}
            }
            let chunks = read(&mut file, size).and_then(|bytes| chunk(&bytes));
            tx.execute(
                "INSERT INTO files (project_root, path, size, mtime, skipped)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![project, entry.path, size, mtime, chunks.is_none()],
            )?;
            let id = tx.last_insert_rowid();
            for chunk in chunks.into_iter().flatten() {
                tx.prepare_cached(
                    "INSERT INTO chunks (file_id, start_line, end_line, text)
                     VALUES (?1, ?2, ?3, ?4)",
                )?
                .execute(params![
                    id,
                    chunk.start_line as i64,
                    chunk.end_line as i64,
                    chunk.text
                ])?;
            }
        }
        for (id, ..) in before.into_values() {
            tx.execute("DELETE FROM files WHERE id = ?1", params![id])?;
        }

        tx.execute(
            "INSERT INTO projects (root, files, chunks, skipped, truncated, at)
             SELECT ?1,
                    (SELECT count(*) FROM files WHERE project_root = ?1 AND NOT skipped),
                    (SELECT count(*) FROM chunks JOIN files ON files.id = file_id
                      WHERE project_root = ?1),
                    (SELECT count(*) FROM files WHERE project_root = ?1 AND skipped),
                    ?2, ?3
             ON CONFLICT(root) DO UPDATE SET
                files = excluded.files, chunks = excluded.chunks,
                skipped = excluded.skipped, truncated = excluded.truncated,
                at = excluded.at",
            params![project, walked.truncated, tervin_core::now().to_rfc3339()],
        )?;
        let indexed = indexed(&tx, project)?;
        // Asked last, under the write lock that a switch going off waits for.
        if !current() {
            return Err(KnowledgeError::Replaced);
        }
        tx.commit()?;
        indexed.ok_or(KnowledgeError::Sqlite(rusqlite::Error::QueryReturnedNoRows))
    }

    /// Forget one project: its text, and that it was ever here.
    pub fn forget(&mut self, project: &str) -> Result<()> {
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        tx.execute(
            "DELETE FROM files WHERE project_root = ?1",
            params![project],
        )?;
        tx.execute("DELETE FROM projects WHERE root = ?1", params![project])?;
        tx.commit()?;
        // The log still holds what the tables no longer do. Best effort: a reader with the
        // file open keeps it, and the rows are gone either way.
        let _ = self
            .conn
            .query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()));
        Ok(())
    }

    /// What the project's last run found, or `None` if there was none.
    pub fn indexed(&self, project: &str) -> Result<Option<Indexed>> {
        indexed(&self.conn, project)
    }

    /// The passages of one project that best answer `query`, best first.
    pub fn search(&self, project: &str, query: &str, limit: usize) -> Result<Vec<Passage>> {
        let Some(words) = words_of(query) else {
            return Ok(Vec::new());
        };
        // Path and line after the rank, so equal passages keep one order.
        let mut stmt = self.conn.prepare(
            "SELECT files.path, start_line, end_line, chunks.text
               FROM chunks_fts
               JOIN chunks ON chunks.id = chunks_fts.rowid
               JOIN files ON files.id = chunks.file_id
              WHERE chunks_fts MATCH ?1 AND files.project_root = ?2
              ORDER BY bm25(chunks_fts), files.path, start_line
              LIMIT ?3",
        )?;
        let rows = stmt.query_map(params![words, project, limit as i64], |row| {
            Ok(Passage {
                path: row.get(0)?,
                start_line: row.get(1)?,
                end_line: row.get(2)?,
                text: row.get(3)?,
            })
        })?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }
}

/// A query as FTS5 reads it: any of its words, the last of them perhaps unfinished.
///
/// Each is quoted, so what FTS5 would read as an operator is a word. `None` where there
/// is nothing to look for.
fn words_of(query: &str) -> Option<String> {
    let words: Vec<String> = query
        .split_whitespace()
        .filter(|word| word.chars().any(char::is_alphanumeric))
        .take(MOST_WORDS)
        .map(|word| format!("\"{}\"", word.replace('"', "\"\"").replace('\0', "")))
        .collect();
    (!words.is_empty()).then(|| format!("{}*", words.join(" OR ")))
}

fn indexed(conn: &Connection, project: &str) -> Result<Option<Indexed>> {
    Ok(conn
        .query_row(
            "SELECT files, chunks, skipped, truncated, at FROM projects WHERE root = ?1",
            params![project],
            |row| {
                Ok(Indexed {
                    files: row.get(0)?,
                    chunks: row.get(1)?,
                    skipped: row.get(2)?,
                    truncated: row.get(3)?,
                    at: row.get(4)?,
                })
            },
        )
        .optional()?)
}

/// Readable by this user alone. The file holds copies of a project's text, and a copy must
/// not be readable by an account the original was not. Made with that mode where it is
/// missing (`make`), so it is never briefly wider; a file already there is narrowed. SQLite
/// gives the sidecars the mode of the file they serve.
#[cfg(unix)]
fn private(path: &Path, make: bool) -> Result<()> {
    use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
    match std::fs::symlink_metadata(path) {
        Ok(meta) if meta.is_file() => {
            std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600))?
        }
        Ok(_) => {}
        Err(e) if e.kind() == std::io::ErrorKind::NotFound && make => std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(path)
            .map(drop)?,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => return Err(e.into()),
    }
    Ok(())
}

#[cfg(not(unix))]
fn private(_path: &Path, _make: bool) -> Result<()> {
    Ok(())
}

fn refuse_another_version(conn: &Connection) -> Result<()> {
    let found: i64 = conn.pragma_query_value(None, "user_version", |row| row.get(0))?;
    if found > SCHEMA_VERSION {
        return Err(KnowledgeError::Newer { found });
    }
    Ok(())
}

/// A regular file below `root`, with its size and modification time. No link is followed
/// at any step, so a file outside the project is never read through one inside it.
fn open(root: &Path, path: &str) -> Option<(std::fs::File, i64, String)> {
    let full = root.join(path);
    let dir = CheckedDir::open(root, full.parent()?).ok()?;
    let file = dir.open_file(full.file_name()?).ok()?;
    let meta = file.metadata().ok()?;
    if !meta.is_file() {
        return None;
    }
    let mtime = meta.modified().ok()?;
    let since = mtime.duration_since(std::time::UNIX_EPOCH).ok()?;
    Some((file, meta.len() as i64, since.as_nanos().to_string()))
}

/// The whole of a file no larger than the cap, which it may have outgrown since it was
/// measured.
fn read(file: &mut std::fs::File, size: i64) -> Option<Vec<u8>> {
    if size > CHUNK_MAX_FILE_BYTES as i64 {
        return None;
    }
    let mut bytes = Vec::new();
    file.take(CHUNK_MAX_FILE_BYTES + 1)
        .read_to_end(&mut bytes)
        .ok()?;
    (bytes.len() as u64 <= CHUNK_MAX_FILE_BYTES).then_some(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Fixture {
        dir: tempfile::TempDir,
        knowledge: Knowledge,
    }

    impl Fixture {
        fn new() -> Self {
            let dir = tempfile::tempdir().expect("a directory");
            std::fs::create_dir(dir.path().join("proj")).expect("a project");
            let knowledge = Knowledge::open(&dir.path().join("knowledge.sqlite3")).expect("a file");
            Self { dir, knowledge }
        }

        fn root(&self) -> std::path::PathBuf {
            self.dir.path().canonicalize().expect("a path").join("proj")
        }

        fn write(&self, path: &str, text: impl AsRef<[u8]>) {
            let path = self.root().join(path);
            std::fs::create_dir_all(path.parent().expect("a parent")).expect("a directory");
            std::fs::write(path, text).expect("a file");
        }

        fn index(&mut self) -> Indexed {
            let root = self.root();
            let walked = crate::FileIndex::new().rebuild(&root);
            self.knowledge
                .index("/proj", &walked, || true)
                .expect("a run")
        }

        fn paths(&self, query: &str) -> Vec<String> {
            let found = self.knowledge.search("/proj", query, 10).expect("a search");
            found.into_iter().map(|passage| passage.path).collect()
        }
    }

    #[test]
    fn a_fresh_file_is_created_at_user_version_one_and_a_newer_one_is_refused() {
        let f = Fixture::new();
        let path = f.dir.path().join("knowledge.sqlite3");
        let conn = Connection::open(&path).expect("the file");
        let version: i64 = conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .expect("a version");
        assert_eq!(version, 1);
        conn.pragma_update(None, "user_version", 9)
            .expect("a later build");
        for refused in [
            Knowledge::open(&path).map(|_| ()),
            Knowledge::open_to_read(&path).map(|_| ()),
        ] {
            let said = refused.expect_err("a refusal").to_string();
            assert!(
                said.contains("version 9") && said.contains("version 1"),
                "{said}"
            );
        }
        let none = f.dir.path().join("none.sqlite3");
        assert!(Knowledge::open_to_read(&none).expect("no file").is_none());
        assert!(!none.exists());
    }

    #[cfg(unix)]
    #[test]
    fn the_file_and_its_sidecars_are_readable_by_this_user_alone() {
        use std::os::unix::fs::PermissionsExt;
        let mut f = Fixture::new();
        f.write("a.txt", "walrus\n");
        f.index();
        let path = f.dir.path().join("knowledge.sqlite3");
        for name in [
            "knowledge.sqlite3",
            "knowledge.sqlite3-wal",
            "knowledge.sqlite3-shm",
        ] {
            let mode = std::fs::metadata(f.dir.path().join(name))
                .expect("a file")
                .permissions()
                .mode();
            assert_eq!(mode & 0o777, 0o600, "{name}");
        }
        // One an earlier build left wider is narrowed when it is next opened.
        drop(f.knowledge);
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o644)).expect("widened");
        Knowledge::open(&path).expect("reopened");
        let mode = std::fs::metadata(&path)
            .expect("a file")
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o600);
    }

    #[test]
    fn a_query_for_a_sentence_unique_to_one_file_returns_that_file_first() {
        let mut f = Fixture::new();
        for n in 0..11 {
            f.write(
                &format!("src/file{n}.rs"),
                format!("fn file{n}() {{}}\n// the lazy dog\n"),
            );
        }
        f.write(
            "docs/fox.md",
            "# Fox\n\nintro\n\nThe quick brown fox jumps.\n",
        );
        f.write("blob.bin", b"fox\0fox");
        f.write("huge.txt", "fox ".repeat(200_000));
        let indexed = f.index();
        assert_eq!((indexed.files, indexed.skipped), (12, 2));

        let found = f
            .knowledge
            .search("/proj", "the quick brown fox", 10)
            .expect("a search");
        assert_eq!(found[0].path, "docs/fox.md");
        assert_eq!((found[0].start_line, found[0].end_line), (1, 5));
        assert!(found[0].text.contains("quick brown fox"));
        // The last word may still be being typed.
        assert_eq!(f.paths("quick bro"), ["docs/fox.md"]);
    }

    #[test]
    fn fts5_operators_in_a_query_are_read_as_words_not_syntax() {
        let mut f = Fixture::new();
        f.write("a.txt", "NEAR the AND gate\n");
        f.write("b.txt", "nothing of the kind\n");
        f.index();
        assert_eq!(f.paths("gate AND"), ["a.txt"]);
        for odd in [
            "\"",
            "NEAR(",
            "text:gate",
            "-gate",
            "gate*",
            "(gate",
            "g\0ate",
            "^",
            "",
        ] {
            assert!(f.knowledge.search("/proj", odd, 10).is_ok(), "{odd:?}");
        }
        assert!(f.paths("* - ( \"").is_empty());
    }

    #[test]
    fn two_projects_share_the_file_and_never_each_others_rows() {
        let mut f = Fixture::new();
        f.write("a.txt", "walrus\n");
        let mine = f.index();
        let walked = crate::FileIndex::new().rebuild(&f.root());
        f.knowledge
            .index("/other", &walked, || true)
            .expect("a run");

        f.knowledge.forget("/proj").expect("forgotten");
        assert!(f.paths("walrus").is_empty());
        assert_eq!(f.knowledge.indexed("/proj").expect("a read"), None);
        let other = f
            .knowledge
            .search("/other", "walrus", 10)
            .expect("a search");
        assert_eq!(other.len(), 1);
        assert_eq!(mine.files, 1);
        f.knowledge.forget("/other").expect("forgotten");
        for name in ["knowledge.sqlite3", "knowledge.sqlite3-wal"] {
            let bytes = std::fs::read(f.dir.path().join(name)).unwrap_or_default();
            assert!(
                !bytes.windows(6).any(|seen| seen == b"walrus"),
                "{name} still holds a forgotten project's text"
            );
        }
    }

    #[test]
    fn reindexing_replaces_what_changed_and_drops_what_has_gone() {
        let mut f = Fixture::new();
        f.write("changed.txt", "walrus\n");
        f.write("gone.txt", "walrus\n");
        f.write("same.txt", "walrus\n");
        f.index();
        assert_eq!(f.paths("walrus").len(), 3);

        f.write("changed.txt", "a badger\n");
        std::fs::remove_file(f.root().join("gone.txt")).expect("removed");
        let indexed = f.index();
        assert_eq!((indexed.files, indexed.chunks), (2, 2));
        assert_eq!(f.paths("walrus"), ["same.txt"]);
        assert_eq!(f.paths("badger"), ["changed.txt"]);
        f.knowledge
            .conn
            .execute(
                "INSERT INTO chunks_fts(chunks_fts) VALUES ('integrity-check')",
                [],
            )
            .expect("the search agrees with the rows");
    }

    #[test]
    fn a_run_that_was_replaced_keeps_nothing() {
        let mut f = Fixture::new();
        f.write("a.txt", "walrus\n");
        f.index();
        f.write("b.txt", "badger\n");
        let walked = crate::FileIndex::new().rebuild(&f.root());
        let asked = std::cell::Cell::new(0);
        let current = || asked.replace(asked.get() + 1) < 1;
        let replaced = f.knowledge.index("/proj", &walked, current);
        assert!(matches!(replaced, Err(KnowledgeError::Replaced)));
        assert_eq!(f.paths("walrus badger"), ["a.txt"]);
    }

    #[cfg(unix)]
    #[test]
    fn a_name_with_a_backslash_never_opens_the_file_its_display_form_names() {
        let mut f = Fixture::new();
        f.write("docs/report.txt", "SECRET walrus\n");
        f.write(".gitignore", "docs/report.txt\n");
        f.write("docs\\report.txt", "visible walrus\n");
        std::fs::create_dir(f.root().join(".git")).expect("a repository");
        f.index();
        let found = f.knowledge.search("/proj", "walrus", 10).expect("a search");
        assert!(
            found.iter().all(|p| !p.text.contains("SECRET")),
            "{found:?}"
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_link_is_never_read_through() {
        let mut f = Fixture::new();
        let outside = f.dir.path().join("outside");
        std::fs::create_dir(&outside).expect("a directory");
        std::fs::write(outside.join("secret.txt"), "walrus\n").expect("a file");
        std::os::unix::fs::symlink(outside.join("secret.txt"), f.root().join("link.txt"))
            .expect("a link");
        std::os::unix::fs::symlink(&outside, f.root().join("dir")).expect("a link");
        f.write(".env", "walrus\n");
        f.index();
        assert!(f.paths("walrus").is_empty());
    }
}
