//! The project root follows the focused pane's working directory.
//!
//! The decision was the owner's, taken on 2026-08-22 after an agent edited
//! `~/Projects/tervin` while the pane footer read `tervin-testbed`: four surfaces
//! disagreed about which project was open, and the one deciding where the agent wrote
//! was the wrong one.
//!
//! Which project a directory belongs to is settled in `state.rs` against real
//! directories. What is driven here is the half that needs an `AppState`: that a move
//! goes through `open_project` and therefore actually changes what the window is
//! pointed at, that an unchanged root is not a move, and that a pane sitting in a
//! checkout Tervin cut for a Thread moves nothing at all.

mod throwaway_home;

use std::sync::{Arc, Mutex, MutexGuard};
use tervin_app::commands::{follow_project, open_project};
use tervin_app::state::AppState;

/// One test at a time for the ones that build an `AppState`.
///
/// `HOME` is process-wide, and without redirecting it `AppState::new` opens the
/// developer's own workspace database and writes their own config files. Two running at
/// once would each be reading the other's.
fn one_at_a_time() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    // A poisoned lock only means an earlier test panicked while holding it. The next
    // test sets `HOME` itself before touching anything, so there is no state to have
    // been corrupted.
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

/// Application state on a home directory of this test's own.
///
/// The temporary directory comes back with it: dropping it removes the database, and a
/// state whose database has been deleted underneath it is not what these tests mean to
/// assert against.
fn app_state() -> (Arc<AppState>, crate::throwaway_home::ThrowawayHome) {
    let home = crate::throwaway_home::ThrowawayHome::new();
    std::env::set_var("HOME", home.path());
    let state = AppState::new().expect("could not build application state");
    (state, home)
}

/// A repository at `<home>/<name>`, with `sub/` inside it.
fn repo(home: &std::path::Path, name: &str) -> std::path::PathBuf {
    let root = home.join(name);
    std::fs::create_dir_all(root.join(".git")).expect("could not make a repository");
    std::fs::create_dir_all(root.join("sub")).expect("could not make a subdirectory");
    root
}

#[test]
fn a_pane_that_moved_to_another_repository_moves_the_window_with_it() {
    let _serial = one_at_a_time();
    let (state, home) = app_state();
    let here = repo(home.path(), "thing");
    let there = repo(home.path(), "testbed");
    open_project(&state, &here);

    let moved = follow_project(&state, &there.join("sub").display().to_string());

    assert_eq!(moved.as_deref(), Some(there.display().to_string().as_str()));
    // The answer is not a report: the window is pointed there, which is the whole
    // finding — the footer was right and nothing else had been told.
    assert_eq!(*state.project_root.lock(), there);
}

#[test]
fn a_pane_that_moved_within_the_project_does_not_move_the_window() {
    let _serial = one_at_a_time();
    let (state, home) = app_state();
    let here = repo(home.path(), "thing");
    open_project(&state, &here);

    let moved = follow_project(&state, &here.join("sub").display().to_string());

    assert!(moved.is_none(), "a cd inside the project reported a move");
    assert_eq!(*state.project_root.lock(), here);
}

#[test]
fn a_pane_inside_a_thread_worktree_does_not_move_the_window() {
    let _serial = one_at_a_time();
    let (state, home) = app_state();
    let here = repo(home.path(), "thing");
    open_project(&state, &here);

    // Where `place_thread` puts a Thread's checkout, reached the way this command
    // reaches it — through `paths::worktrees_dir()`, which is under the redirected
    // `HOME` and so is this test's own. That directory is outside the project on
    // purpose, and the registry that names it is the only thing widening the project
    // confinement, so following a pane in there would point the window at a directory
    // Tervin cut for an agent.
    let checkout = tervin_core::paths::worktrees_dir().join("thing-a1b2c3");
    std::fs::create_dir_all(checkout.join("sub")).expect("could not make a worktree");
    std::fs::write(checkout.join(".git"), "gitdir: /elsewhere\n").expect("could not write .git");

    let moved = follow_project(&state, &checkout.join("sub").display().to_string());

    assert!(
        moved.is_none(),
        "the window followed a pane into a worktree"
    );
    assert_eq!(*state.project_root.lock(), here);
}

#[test]
fn two_project_changes_in_a_row_leave_the_index_describing_the_second() {
    let _serial = one_at_a_time();
    let (state, home) = app_state();
    let here = repo(home.path(), "thing");
    let there = repo(home.path(), "testbed");
    // A file of its own in each, so what the index ends up holding is checked rather
    // than only which directory it says it walked.
    std::fs::write(here.join("here.txt"), b"x").expect("could not write a file");
    std::fs::write(there.join("there.txt"), b"x").expect("could not write a file");

    // Two project changes with nothing between them, which is what hopping between two
    // repositories in the focused pane now is: `open_project` was reachable only from
    // the picker and a `tervin://` link before the root started following a `cd`.
    open_project(&state, &here);
    let moved = follow_project(&state, &there.join("sub").display().to_string());
    assert_eq!(moved.as_deref(), Some(there.display().to_string().as_str()));

    // Waited for rather than slept through: the walker retiring is observable, and a
    // fixed sleep would be asserting how fast this machine walks two directories. The
    // ceiling is `WALK_BUDGET` plus room for the second walk, because a walk that hits
    // its own budget is still a walk that finishes.
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(45);
    while state.index_is_walking() && std::time::Instant::now() < deadline {
        std::thread::sleep(std::time::Duration::from_millis(10));
    }
    assert!(
        !state.index_is_walking(),
        "the index walker had not finished 45 seconds after two small directories"
    );

    let snapshot = state.files.snapshot();
    assert_eq!(
        snapshot.root, there,
        "the index describes the project the window has left"
    );
    // The half a root comparison would miss: `@path` completion reads the entries, so a
    // snapshot labelled with one project and holding another's offers paths from a tree
    // nothing on screen names.
    let names: Vec<&str> = snapshot.entries.iter().map(|e| e.path.as_str()).collect();
    assert!(names.contains(&"there.txt"), "entries were {names:?}");
    assert!(!names.contains(&"here.txt"), "entries were {names:?}");
}
