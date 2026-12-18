//! A config file that is a link to something not there is left alone at startup (#532).

mod throwaway_home;

use tervin_app::state::AppState;

#[test]
fn a_link_to_agents_toml_whose_target_is_missing_is_not_overwritten() {
    let home = throwaway_home::ThrowawayHome::new();
    std::env::set_var("HOME", home.path());
    let dir = tervin_core::paths::config_dir();
    std::fs::create_dir_all(&dir).expect("config dir");
    let link = dir.join("agents.toml");
    let gone = home.path().join("unmounted/agents.toml");
    std::os::unix::fs::symlink(&gone, &link).expect("link");

    let state = AppState::new().expect("application state under a temporary HOME");

    assert_eq!(std::fs::read_link(&link).expect("still a link"), gone);
    assert!(!gone.exists(), "nothing was written through the link");
    let notices = state.startup_notices.read();
    assert!(
        notices
            .iter()
            .any(|n| n.contains("agents.toml") && n.contains("could not be read")),
        "{notices:?}"
    );
}
