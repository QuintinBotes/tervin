//! A restored pane never shows output that belonged somewhere else.
//!
//! `Store::load_scrollback` is keyed on `(pane_key, program)`, and pane ids are
//! generated per run — so that key is the only thing between a saved SSH session's
//! output and whatever local shell takes the pane's place next time. `block-engine`
//! tests the refusal against literal program strings; what it cannot see is whether
//! the strings are the ones a pane is actually launched with.
//!
//! These close that seam. The program comes from `session_manager::resolve`, the same
//! call `connection_launch_spec` makes and the same value `ConnectionsPanel` puts on
//! the pane, and the store is a real `block_engine::Store` on a real SQLite file.
//! Widening the key, or moving what identifies an SSH pane out of `program`, fails
//! here rather than showing a remote host's scrollback in a local shell.

use block_engine::Store;
use session_manager::{resolve, SessionKind};

/// The program an SSH pane is opened with, resolved rather than assumed.
fn ssh_launch(alias: &str) -> session_manager::LaunchSpec {
    resolve(
        &SessionKind::Ssh {
            alias: alias.to_string(),
        },
        &[],
        None,
    )
}

fn store() -> (tempfile::TempDir, Store) {
    let dir = tempfile::tempdir().expect("could not make a temporary directory");
    let store = Store::open(&dir.path().join("tervin.db")).expect("could not open the store");
    (dir, store)
}

#[test]
fn an_ssh_panes_saved_output_is_not_returned_to_a_plain_shell_with_the_same_key() {
    let (_dir, store) = store();
    let ssh = ssh_launch("build-server-07");
    // Whatever this machine's default shell is, resolved the same way a shell pane
    // resolves it. A literal here would test the literal, not the pane.
    let shell = resolve(
        &SessionKind::Shell {
            profile_id: "does-not-exist".to_string(),
        },
        &[],
        None,
    );
    assert_ne!(
        ssh.program, shell.program,
        "the fixture is wrong: both panes resolved to the same program"
    );

    let remote = "build-server-07% systemctl status tervin\nactive (running)\n";
    store
        .save_scrollback("pane_1", Some(&ssh.program), None, remote)
        .unwrap();

    // The pane id is the same on purpose: that is the situation this guards.
    assert_eq!(
        store
            .load_scrollback("pane_1", Some(&shell.program))
            .unwrap(),
        None,
        "a remote host's output was restored into a local shell"
    );
    // A pane with no program recorded is the user's default shell, which is the
    // commonest way a reused id arrives.
    assert_eq!(store.load_scrollback("pane_1", None).unwrap(), None);
    // And it does still return to a pane running the same thing, or the refusal above
    // would be a broken restore rather than a guard.
    assert_eq!(
        store.load_scrollback("pane_1", Some(&ssh.program)).unwrap(),
        Some(remote.to_string())
    );
}

#[test]
fn carrying_the_integration_marker_to_a_host_left_the_scrollback_key_alone() {
    // Spec 04.4 made an SSH pane send `LC_TERVIN`, so a hook installed on the far side
    // can tell it is inside Tervin. That went into the arguments and the environment;
    // the program is still `ssh`, which is what the refusal is keyed on.
    let spec = ssh_launch("build-server-07");
    assert_eq!(spec.program, "ssh");
    assert!(
        spec.args
            .iter()
            .any(|a| a == &format!("SendEnv={}", tervin_core::SSH_INTEGRATION_MARKER)),
        "the marker is no longer sent, so this test asserts nothing: {:?}",
        spec.args
    );
}

#[test]
fn two_ssh_panes_share_a_program_and_are_told_apart_only_by_their_pane_id() {
    // Stated rather than implied, because it is the limit of what the key can do and
    // reading `load_scrollback` alone does not show it: `ssh build-server-07` and
    // `ssh staging-02` resolve to the same program, so the pane id is the whole of
    // what separates their saved output.
    //
    // That is sound today because a pane id is minted when the pane is opened and is
    // never pointed at a second connection — `ConnectionsPanel::openSpec` creates a
    // new pane per connection, and restore maps a saved id onto the pane taking its
    // place. It stops being sound the moment an id is reused for a different host,
    // which is why the second assertion below is written down as behaviour rather
    // than left to be discovered.
    let (_dir, store) = store();
    let build = ssh_launch("build-server-07");
    let staging = ssh_launch("staging-02");
    assert_eq!(build.program, staging.program);

    store
        .save_scrollback("pane_1", Some(&build.program), None, "on build-server-07")
        .unwrap();

    // A different pane: nothing, which is the case that actually occurs.
    assert_eq!(
        store
            .load_scrollback("pane_2", Some(&staging.program))
            .unwrap(),
        None
    );
    // The same pane, another host: the program matches, so the body comes back. Only
    // the id's uniqueness stands here — not the program check.
    assert_eq!(
        store
            .load_scrollback("pane_1", Some(&staging.program))
            .unwrap(),
        Some("on build-server-07".to_string()),
    );
}
