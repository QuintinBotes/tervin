//! When the projects used before are worked out (#1070): with the state, so before a pane, a
//! root or a background reader can record a folder, and never by `tervin agent start`.

mod throwaway_home;

use std::path::Path;

use tervin_app::commands::follow_project;
use tervin_app::project_extras::of;
use tervin_app::state::{AppState, LAST_PROJECT_KEY};

/// One test, because `HOME` is the whole process's.
#[test]
fn a_folder_opened_after_the_start_is_new_and_a_launch_without_a_window_decides_nothing() {
    let home = throwaway_home::ThrowawayHome::new();
    std::env::set_var("HOME", home.path());
    let folder = |name: &str| {
        let dir = home.path().join(name);
        std::fs::create_dir_all(&dir).unwrap();
        dir.canonicalize().unwrap()
    };
    let (used, new) = (folder("used"), folder("new"));
    tervin_core::paths::ensure_dirs().unwrap();
    {
        let store = block_engine::Store::open(&tervin_core::paths::workspace_db()).unwrap();
        store
            .kv_set(LAST_PROJECT_KEY, used.to_str().unwrap())
            .unwrap();
        tervin_work::Store::open(&tervin_core::paths::board_db()).unwrap();
    }
    let all_on = |state: &AppState, dir: &Path| of(&state.store, dir).screens.iter().all(|s| s.on);
    let all_off =
        |state: &AppState, dir: &Path| of(&state.store, dir).screens.iter().all(|s| !s.on);

    // `tervin agent start`, run first, sees everything on and marks nothing.
    let launch = AppState::for_one_launch(used.clone()).expect("no state for a launch");
    assert!(all_on(&launch, &used) && all_on(&launch, &new));
    drop(launch);

    let state = AppState::new().expect("could not build application state");
    // The state is back, so it is done: what the first pane does next is not history.
    state.store.record_directory(new.to_str().unwrap()).unwrap();
    follow_project(&state, new.to_str().unwrap()).expect("the project did not move");
    assert!(all_off(&state, &state.project_root()));
    assert!(all_on(&state, &used));
    drop(state);

    let again = AppState::new().expect("could not build application state again");
    assert!(all_off(&again, &new), "a second start read it as used");
}
