//! A database a newer Tervin wrote, met at startup (spec 046, T012).
//!
//! One test in a binary of its own, for `completion_notice.rs`'s reason: building
//! `AppState` reads the user's data directory, pointing it elsewhere means redirecting
//! `HOME`, and `HOME` is process-wide.

mod throwaway_home;

use std::collections::BTreeMap;
use std::path::Path;

use tervin_app::state::AppState;

/// Every file and directory under `root`, by path, with a file's bytes.
fn everything_under(root: &Path) -> BTreeMap<String, Option<Vec<u8>>> {
    let mut found = BTreeMap::new();
    let mut pending = vec![root.to_path_buf()];
    while let Some(dir) = pending.pop() {
        for entry in std::fs::read_dir(&dir).expect("a directory") {
            let path = entry.expect("an entry").path();
            let name = path.display().to_string();
            if path.is_dir() {
                found.insert(name, None);
                pending.push(path);
            } else {
                found.insert(name, Some(std::fs::read(&path).expect("its bytes")));
            }
        }
    }
    found
}

#[test]
fn a_newer_database_at_startup_is_stated_with_the_file_and_both_versions_and_nothing_is_created() {
    let home = throwaway_home::ThrowawayHome::new();
    std::env::set_var("HOME", home.path());
    let board = tervin_core::paths::board_db();
    std::fs::create_dir_all(board.parent().expect("the data directory")).expect("made");
    rusqlite::Connection::open(&board)
        .expect("a board")
        .pragma_update(None, "user_version", 99)
        .expect("stamped by a newer build");
    let before = everything_under(home.path());

    let Err(err) = AppState::new() else {
        panic!("a board from a newer build was opened");
    };
    let said = tervin_app::refused_database(&err).expect("the refusal is named as one");

    assert!(said.contains(&board.display().to_string()), "{said}");
    assert!(said.contains("schema version 99"), "{said}");
    assert!(said.contains("this build reads version"), "{said}");
    assert!(
        before == everything_under(home.path()),
        "the refusal created or changed a file: the workspace store was opened, or a \
         directory was made, beside the refused board"
    );
    drop(home);
}
