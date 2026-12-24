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
//! T008 is what `pty_spawn` does about it for a pane split from another: `spawn_directory`
//! looks first and takes the request's fallback. The command itself needs an `AppHandle` no
//! test here has, so that function's answer is given to the same real spawn. The first test
//! stays, because every other pane still lands in `$HOME`.
//!
//! `/bin/sh -c 'pwd -P'` rather than the user's login shell: what is under test is where
//! the process starts, and a login zsh would add the user's rc files to the answer.

use std::path::Path;
use std::sync::mpsc;
use std::sync::Arc;
use std::time::{Duration, Instant};
use terminal_core::{PtyConfig, PtyEvent};
use tervin_app::commands::{spawn_directory, SpawnRequest};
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

/// What the window sends: `program` absent is a shell.
fn request(cwd: &Path, fallback: Option<&Path>, program: Option<&str>) -> SpawnRequest {
    serde_json::from_value(serde_json::json!({
        "cwd": cwd, "fallback_cwd": fallback, "cols": 80, "rows": 24, "program": program,
    }))
    .unwrap()
}

#[test]
fn a_shell_whose_directory_has_gone_starts_in_the_fallback_the_window_named() {
    let scratch = tempfile::tempdir().expect("could not make a scratch directory");
    let base = scratch.path().canonicalize().expect("no real path");
    let (root, home) = (base.join("project"), base.join("home"));
    std::fs::create_dir(&root).unwrap();
    std::fs::create_dir(&home).unwrap();

    let asked = request(&base.join("gone"), Some(&root), None);
    let (cwd, fell_back) = spawn_directory(&asked, Path::new("/"));
    assert!(fell_back);

    let mut config = PtyConfig::command(
        PaneId::new(),
        "/bin/sh",
        vec!["-c".to_string(), "pwd -P".to_string()],
        Some(cwd),
    );
    config.env = vec![("HOME".to_string(), home.display().to_string())];
    let terminals = Terminals::in_process("a test that owns its own pane");
    let (tx, rx) = mpsc::channel::<PtyEvent>();
    terminals
        .spawn(
            config,
            Arc::new(move |event| {
                let _ = tx.send(event);
            }),
        )
        .expect("the spawn failed");
    let mut printed = String::new();
    let deadline = Instant::now() + TIMEOUT;
    while let Ok(event) = rx.recv_timeout(deadline.saturating_duration_since(Instant::now())) {
        match event {
            PtyEvent::Chunk(chunk) => printed.push_str(&String::from_utf8_lossy(&chunk.bytes)),
            PtyEvent::Exited { .. } => break,
            _ => {}
        }
    }
    assert_eq!(printed.trim(), root.display().to_string());
}

#[test]
fn only_a_shell_that_named_a_fallback_it_can_enter_is_moved() {
    use std::os::unix::fs::PermissionsExt;
    let scratch = tempfile::tempdir().expect("could not make a scratch directory");
    let (here, gone) = (scratch.path(), scratch.path().join("gone"));
    let locked = here.join("locked");
    std::fs::create_dir(&locked).unwrap();
    std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o600)).unwrap();
    let kept = |request: SpawnRequest| {
        let asked = request.cwd.clone().unwrap();
        assert_eq!(spawn_directory(&request, here), (asked, false));
    };

    kept(request(here, Some(&gone), None));
    // A Task's worktree, a committed layout's directory, a profile's own.
    kept(request(&gone, None, None));
    // An agent asked for a worktree that has gone does not run in the project's checkout.
    kept(request(&gone, Some(here), Some("claude")));
    // A relative path is the spawning process's to resolve, and that can be the daemon.
    kept(request(Path::new("src"), Some(here), None));
    kept(request(&gone, Some(Path::new(".")), None));
    kept(request(&gone, Some(&gone), None));
    // Root enters a directory nobody may, so there is nothing to refuse there.
    if !locked.join(".").is_dir() {
        kept(request(&gone, Some(&locked), None));
    }
}
