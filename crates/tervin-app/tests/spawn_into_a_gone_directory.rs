//! What a pane's spawn does when the directory it was asked for has been deleted.
//!
//! Spec 051, T007, and an observation rather than a design: US1 opens a new pane in the
//! focused pane's directory, and that directory can be gone by the time somebody splits.
//! The plan assumed `pty_spawn` would fail into the window's existing spawn-error path. It
//! does not, and this file is the record of what it does instead, written against the real
//! call: `Terminals::spawn` is what `commands::pty_spawn` hands its `PtyConfig` to, on a
//! real pseudo-terminal with a real `/bin/sh`.
//!
//! The answer comes from `portable_pty::CommandBuilder::as_command` (0.9.0): a `cwd` that
//! is not a directory is dropped and the child starts in `$HOME`, with no error and nothing
//! said. That happens below `PtyConfig`, so it is the same for a login shell and for a
//! managed command, and the same in the daemon, which spawns through the same builder.
//!
//! `/bin/sh -c 'pwd -P'` rather than the user's login shell: what is under test is where
//! the process starts, and a login zsh would add the user's rc files to the answer.

use std::sync::mpsc;
use std::sync::Arc;
use std::time::{Duration, Instant};
use terminal_core::{PtyConfig, PtyEvent};
use tervin_app::state::Terminals;
use tervin_core::PaneId;

/// How long to wait for `sh` to print one line and exit.
///
/// Milliseconds of work. Twenty seconds is far past that even on a machine running the
/// whole workspace's tests at once, so reaching it means something is wrong, and it is
/// short enough that the wrong answer arrives as a failure rather than a hang.
const TIMEOUT: Duration = Duration::from_secs(20);

#[test]
fn a_spawn_into_a_directory_that_has_gone_succeeds_and_starts_the_shell_in_home() {
    let scratch = tempfile::tempdir().expect("could not make a scratch directory");
    let gone = scratch.path().join("a").join("b");
    std::fs::create_dir_all(&gone).expect("could not make the directory to delete");
    std::fs::remove_dir_all(scratch.path().join("a")).expect("could not delete it");
    assert!(!gone.exists(), "the directory under test is still there");

    // A home of the test's own, so where the shell landed is a path this test chose and
    // not whatever `$HOME` the runner has.
    let home = scratch.path().join("home");
    std::fs::create_dir(&home).expect("could not make a home");

    let mut config = PtyConfig::command(
        PaneId::new(),
        "/bin/sh",
        vec!["-c".to_string(), "pwd -P".to_string()],
        Some(gone.display().to_string()),
    );
    config.env = vec![("HOME".to_string(), home.display().to_string())];
    let pane = config.pane_id.clone();

    let terminals = Terminals::in_process("a test that owns its own pane");
    let (tx, rx) = mpsc::channel::<PtyEvent>();
    let spawned = terminals.spawn(
        config,
        Arc::new(move |event| {
            let _ = tx.send(event);
        }),
    );

    // The observation the plan's design turned on: no error reaches the caller, so
    // `pty_spawn` answers the window as though the directory it was asked for were there.
    assert!(
        spawned.is_ok(),
        "the spawn refused a directory that has gone, which is the path the plan assumed: {:?}",
        spawned.err().map(|e| e.to_string())
    );

    let mut printed = String::new();
    let mut exited = false;
    let deadline = Instant::now() + TIMEOUT;
    while Instant::now() < deadline && !exited {
        match rx.recv_timeout(Duration::from_millis(50)) {
            Ok(PtyEvent::Chunk(chunk)) => printed.push_str(&String::from_utf8_lossy(&chunk.bytes)),
            Ok(PtyEvent::Exited { .. }) => exited = true,
            Ok(_) => {}
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }
    }
    let _ = terminals.close(&pane);

    assert!(exited, "sh never exited; it printed: {printed:?}");
    // `pwd -P` and a canonical path, because the scratch directory is under a symlink on
    // macOS (`/var` is `/private/var`) and the physical path is the one a shell can print.
    let landed = home
        .canonicalize()
        .expect("could not resolve the home directory");
    assert!(
        printed.contains(&landed.display().to_string()),
        "the shell did not start in $HOME; it printed: {printed:?}"
    );
    assert!(
        !printed.contains(&gone.display().to_string()),
        "the shell printed the directory that was deleted: {printed:?}"
    );
}
