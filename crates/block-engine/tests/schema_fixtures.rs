use block_engine::{BlockStatus, Store, Verification};
use rusqlite::{Connection, OpenFlags};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use tempfile::TempDir;
use tervin_core::BlockId;

const FIXTURES: &[(i64, &str)] = &[
    (1, "v1.sqlite3"),
    (2, "v2.sqlite3"),
    (3, "v3.sqlite3"),
    (4, "v4.sqlite3"),
    (0, "v0.sqlite3"),
];

fn fixture(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures/schema")
        .join(name)
}

fn stamp(path: &Path) -> i64 {
    Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .unwrap()
        .pragma_query_value(None, "user_version", |row| row.get(0))
        .unwrap()
}

fn copy_fixture(version: i64, name: &str) -> (TempDir, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join(name);
    fs::copy(fixture(name), &path).unwrap_or_else(|err| panic!("copy {name}: {err}"));
    assert_eq!(stamp(&path), version, "{name} original stamp");
    (dir, path)
}

fn open(path: &Path) -> Store {
    Store::open(path).unwrap_or_else(|err| panic!("open {}: {err}", path.display()))
}

fn run_ids_before_open(path: &Path) -> Vec<(String, Option<String>)> {
    let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY).unwrap();
    let mut statement = conn
        .prepare("SELECT id, parent_id FROM runs ORDER BY seq")
        .unwrap();
    statement
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap()
}

#[test]
fn every_schema_this_product_ever_stamped_opens_at_the_current_one_with_its_rows_intact() {
    let fresh = tempfile::tempdir().unwrap();
    let fresh_path = fresh.path().join("fresh.sqlite3");
    let _fresh_store = Store::open(&fresh_path).unwrap();
    let current = stamp(&fresh_path);
    for &(version, name) in FIXTURES {
        let (_dir, path) = copy_fixture(version, name);
        // Some historical writers encoded metadata in the run id. Preserve the exact
        // encoded ids and parent references, not an id reconstructed from intent.
        let original_ids = run_ids_before_open(&path);
        let store = open(&path);
        assert_eq!(stamp(&path), current, "{name}");
        assert_eq!(store.count_blocks().unwrap(), 2, "{name}");
        for (n, command) in ["printf one", "printf two"].into_iter().enumerate() {
            let id = BlockId::from_external(format!("block_fixture_{n}"));
            let block = store
                .get_block(&id)
                .unwrap()
                .unwrap_or_else(|| panic!("{name} lost {id}"));
            assert_eq!(block.command, command, "{name}");
            assert_eq!(block.cwd, "/fixture/project", "{name}");
            assert_eq!(block.status, BlockStatus::Succeeded, "{name}");
            assert_eq!(block.exit_code, Some(0), "{name}");
            assert_eq!(block.output.inline, command.as_bytes(), "{name}");
        }
        for (key, value) in [("shell_injection", "off"), ("history.retention_days", "30")] {
            assert_eq!(
                store.kv_get(key).unwrap().as_deref(),
                Some(value),
                "{name}: {key}"
            );
        }
        let rows = store.all_runs().unwrap();
        assert_eq!(rows.len(), 3, "{name}");
        assert_eq!(original_ids.len(), rows.len(), "{name}");
        for (n, (row, intent)) in rows
            .iter()
            .zip(["fixture first", "fixture second", "fixture third"])
            .enumerate()
        {
            assert_eq!(row.seq, n as i64 + 1, "{name}");
            assert_eq!(row.run.id.as_str(), original_ids[n].0, "{name}");
            assert_eq!(row.run.intent, intent, "{name}");
            assert_eq!(
                row.run.parent_id.as_ref().map(|id| id.as_str()),
                original_ids[n].1.as_deref(),
                "{name}"
            );
            assert_eq!(
                row.run.block_id.as_ref().map(|id| id.as_str()),
                ["block_fixture_0", "block_fixture_1"].get(n).copied(),
                "{name}"
            );
            assert_eq!(
                row.run.task_id.as_ref().map(|id| id.as_str()),
                (version >= 2 && n == 1).then_some("task_fixture"),
                "{name}"
            );
            assert_eq!(
                row.run.spec_hash.as_deref(),
                (version >= 2 && n == 2).then_some("fixture-spec-hash"),
                "{name}"
            );
        }
    }
}

#[test]
fn the_sealed_ledger_in_each_older_fixture_still_verifies() {
    for &(version, name) in FIXTURES {
        let (_dir, path) = copy_fixture(version, name);
        let store = open(&path);
        assert!(
            matches!(store
                .verify_ledger()
                .unwrap_or_else(|err| panic!("verify {name}: {err}")), Verification::Intact { checked, .. } if checked == 3),
            "{name}"
        );
    }
}

#[test]
fn no_fixture_on_disk_is_written_by_this_test() {
    for &(version, name) in FIXTURES {
        let digest = || {
            Sha256::digest(
                fs::read(fixture(name)).unwrap_or_else(|err| panic!("read {name}: {err}")),
            )
        };
        let before = digest();
        let (_dir, path) = copy_fixture(version, name);
        drop(open(&path));
        assert_eq!(digest(), before, "{name}");
    }
}
