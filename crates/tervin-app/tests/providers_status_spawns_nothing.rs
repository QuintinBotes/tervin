//! Opening Model providers starts no shell and sends nothing (spec 009, review gate item 1).
//!
//! A test binary of its own, so its process starts with an empty login-PATH cache that no
//! other test has filled: the one state in which a lookup that could start a login shell
//! would. The login shell here is real `/bin/sh` with `HOME` at a temporary directory whose
//! `.profile` touches a sentinel file, so a shell that ran leaves evidence; the endpoint is a
//! real loopback listener that counts what reaches it. The last step is the control: the
//! ordinary `locate`, which does start the login shell, and after which the sentinel exists,
//! so the test can see a spawn when there is one.

mod throwaway_home;

use std::io::Read;
use std::net::TcpListener;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;

use agent_runtime::runtime::{Discovery, EndpointObservation, Presence};
use tervin_app::providers;
use tervin_app::state::AppState;

#[test]
fn the_status_path_spawns_no_shell_and_sends_nothing() {
    let home = crate::throwaway_home::ThrowawayHome::new();
    let sentinel = home.path().join("login-shell-ran");
    std::env::set_var("HOME", home.path());

    // Building the state discovers the shells for the terminal-profile bootstrap, and that
    // reads the login PATH. With `SHELL` unset the answer is a failure cached without a
    // spawn, which is then forgotten, so the status below meets an empty cache.
    std::env::remove_var("SHELL");
    let state = AppState::new().expect("application state under a temporary HOME");
    tervin_core::binaries::retry_login_search_path();
    assert!(!tervin_core::binaries::login_path_is_resolved());
    std::fs::write(
        home.path().join(".profile"),
        format!("touch '{}'\n", sentinel.display()),
    )
    .unwrap();
    std::env::set_var("SHELL", "/bin/sh");

    let recorder = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = recorder.local_addr().unwrap().port();
    let reached = Arc::new(AtomicUsize::new(0));
    {
        let reached = reached.clone();
        recorder.set_nonblocking(false).unwrap();
        std::thread::spawn(move || {
            for stream in recorder.incoming().flatten() {
                reached.fetch_add(1, Ordering::SeqCst);
                let mut stream = stream;
                let _ = stream.read(&mut [0u8; 1024]);
            }
        });
    }

    let saved: agent_runtime::SavedEndpoint = serde_json::from_value(serde_json::json!({
        "id": "local-recorder",
        "name": "Recorder",
        "base_url": format!("http://127.0.0.1:{port}/v1"),
    }))
    .unwrap();
    state.agents.write().add_saved_endpoint(&saved, None);
    // A cached discovery that names it, in the shape `discover` returns, put there without
    // asking it: what is under test is reading the cache, not filling it.
    let row = Discovery {
        runtime_id: "local-recorder".into(),
        display_name: "Recorder".into(),
        available: true,
        presence: Presence::Observed,
        checked_at: "2026-11-16T09:41:07Z".into(),
        version: None,
        path: Some(format!("http://127.0.0.1:{port}")),
        notes: Vec::new(),
        capabilities: tervin_core::Capabilities::generic_terminal(),
        endpoint: Some(EndpointObservation {
            models: 1,
            product: None,
            unset_key_variable: None,
        }),
    };
    tokio::runtime::Runtime::new()
        .unwrap()
        .block_on(state.discovery.discover(async { vec![row] }));

    let status = providers::status_from_state(&state);
    let local = status
        .rows
        .iter()
        .find(|r| r.provider == agent_runtime::models::ProviderId::Local)
        .unwrap();
    assert!(local
        .endpoints
        .iter()
        .any(|e| e.runtime_id == "local-recorder"));
    // Every CLI is "not looked for", because nothing has read the login PATH.
    for row in &status.rows {
        if let Some(cli) = &row.cli {
            assert_eq!(cli.located, None, "{}", cli.binary);
        }
    }
    std::thread::sleep(std::time::Duration::from_millis(100));
    assert!(
        !sentinel.exists(),
        "composing the status ran the login shell"
    );
    assert_eq!(
        reached.load(Ordering::SeqCst),
        0,
        "composing the status sent a request"
    );

    // Round 2: the CLI form of a press, through the body `provider_test` runs. With nothing
    // cached it cannot find `claude` without a shell, so it says so and runs nothing.
    let pressed = tokio::runtime::Runtime::new()
        .unwrap()
        .block_on(providers::test(
            agent_runtime::models::ProviderId::Anthropic,
            providers::TestAction::CliStatus,
        ))
        .expect("Anthropic offers a CLI test");
    assert_eq!(pressed.outcome, providers::TestOutcome::CouldNotCheck);
    std::thread::sleep(std::time::Duration::from_millis(100));
    assert!(!sentinel.exists(), "the CLI test ran the login shell");
    assert_eq!(reached.load(Ordering::SeqCst), 0);

    // The control: the ordinary lookup starts the login shell, and the test can see it.
    let _ = tervin_core::binaries::locate("sh");
    assert!(
        sentinel.exists(),
        "the control did not start the login shell"
    );
}
