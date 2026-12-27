//! What a launch says about whether Tervin was used here before (#968).
//!
//! One test in a binary of its own, for `refused_database.rs`'s reason: `HOME` is process-wide.

mod throwaway_home;

use tervin_app::state::AppState;

#[test]
fn only_the_first_launch_on_a_machine_says_it_is_the_first() {
    let home = throwaway_home::ThrowawayHome::new();
    std::env::set_var("HOME", home.path());
    let first_run = || {
        let state = AppState::new().expect("it starts");
        state.store.kv_get("firstRun").expect("read")
    };
    assert_eq!(first_run().as_deref(), Some("true"));
    // A profile file taken away to have it written again is not a new machine.
    std::fs::remove_file(agent_runtime::ProfileConfig::path()).expect("the profile file");
    assert_eq!(first_run().as_deref(), Some("false"));
}
