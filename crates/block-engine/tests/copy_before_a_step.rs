//! The copy kept beside the workspace database before a numbered step runs (spec 046, FR-009, T015).
//!
//! Each test starts from the committed fixture one version behind, copied into a
//! temporary directory, so the step that runs is a real one on a file a real build wrote.

use block_engine::Store;
use rusqlite::config::DbConfig;
use rusqlite::Connection;
use std::path::{Path, PathBuf};
use tempfile::TempDir;

/// A fixture a build behind this one wrote, and its stamp.
const BEHIND: &str = "v3.sqlite3";
const BEHIND_AT: i64 = 3;

/// The version a fresh database is stamped with, which is what a step brings a file to.
fn current() -> i64 {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("fresh.sqlite3");
    drop(Store::open(&path).unwrap());
    stamp(&path)
}

fn behind() -> (TempDir, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("workspace.sqlite3");
    std::fs::copy(
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/schema")
            .join(BEHIND),
        &path,
    )
    .unwrap();
    (dir, path)
}

fn copies(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = std::fs::read_dir(dir)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .filter(|name| name.contains(".before-v"))
        .collect();
    names.sort();
    names
}

fn stamp(path: &Path) -> i64 {
    Connection::open(path)
        .unwrap()
        .pragma_query_value(None, "user_version", |row| row.get(0))
        .unwrap()
}

#[test]
fn a_numbered_step_on_an_existing_file_keeps_one_copy_beside_it_taken_after_a_checkpoint() {
    let (dir, path) = behind();
    // A row only the WAL holds, left by a build that closed without checkpointing. A copy
    // of the file alone would not have it.
    {
        let conn = Connection::open(&path).unwrap();
        conn.set_db_config(DbConfig::SQLITE_DBCONFIG_NO_CKPT_ON_CLOSE, true)
            .unwrap();
        conn.pragma_update(None, "journal_mode", "WAL").unwrap();
        conn.execute_batch(
            "CREATE TABLE only_in_the_wal (said TEXT);
             INSERT INTO only_in_the_wal VALUES ('kept');",
        )
        .unwrap();
    }

    drop(Store::open(&path).expect("the step runs"));

    assert_eq!(
        copies(dir.path()),
        [format!("workspace.sqlite3.before-v{}", current())]
    );
    let copy = dir
        .path()
        .join(format!("workspace.sqlite3.before-v{}", current()));
    assert_eq!(
        stamp(&copy),
        BEHIND_AT,
        "the copy is not of the file before the step"
    );
    let said: String = Connection::open(&copy)
        .unwrap()
        .query_row("SELECT said FROM only_in_the_wal", [], |row| row.get(0))
        .expect("the copy holds what the WAL held");
    assert_eq!(said, "kept");
    assert_eq!(stamp(&path), current());
}

#[test]
fn a_second_step_replaces_the_copy_rather_than_adding_one() {
    let (dir, path) = behind();
    // What the step before this one left.
    std::fs::write(
        dir.path().join("workspace.sqlite3.before-v3"),
        b"an earlier copy",
    )
    .unwrap();
    // A name the person gave, which only looks like one.
    std::fs::write(
        dir.path().join("workspace.sqlite3.before-v3.saved"),
        b"theirs",
    )
    .unwrap();

    drop(Store::open(&path).expect("the step runs"));

    assert_eq!(
        copies(dir.path()),
        [
            "workspace.sqlite3.before-v3.saved".to_string(),
            format!("workspace.sqlite3.before-v{}", current())
        ]
    );
}

#[test]
fn a_fresh_file_makes_no_copy() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("workspace.sqlite3");
    drop(Store::open(&path).expect("a fresh database"));
    drop(Store::open(&path).expect("the same database, current"));
    assert!(copies(dir.path()).is_empty(), "{:?}", copies(dir.path()));
}

#[test]
fn a_copy_that_cannot_be_written_stops_the_step_and_says_why() {
    let (dir, path) = behind();
    // A directory where the copy goes, which no file can be renamed over.
    let blocked = dir
        .path()
        .join(format!("workspace.sqlite3.before-v{}", current()));
    std::fs::create_dir(&blocked).unwrap();

    let Err(err) = Store::open(&path) else {
        panic!("the step ran without its copy");
    };
    let said = err.to_string();
    assert!(said.contains("copy"), "{said}");
    assert!(said.contains(&path.display().to_string()), "{said}");
    assert_eq!(stamp(&path), BEHIND_AT, "the step ran without its copy");
    assert!(blocked.is_dir());
    assert_eq!(
        copies(dir.path()),
        [format!("workspace.sqlite3.before-v{}", current())]
    );
}

#[cfg(unix)]
#[test]
fn the_copy_is_readable_only_by_its_owner() {
    use std::os::unix::fs::PermissionsExt;
    let (dir, path) = behind();
    drop(Store::open(&path).expect("the step runs"));
    let mode = std::fs::metadata(
        dir.path()
            .join(format!("workspace.sqlite3.before-v{}", current())),
    )
    .unwrap()
    .permissions()
    .mode();
    assert_eq!(mode & 0o777, 0o600);
}
