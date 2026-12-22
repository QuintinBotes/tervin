//! circuit-breaker's session over the real application state (spec 022): where a Thread that is
//! still being launched stands, which project a person's press is about, and what a quit waits
//! for. What `cb` itself says is `circuit_breaker_contract.rs`; the `cb` here is a stand-in that
//! only notes where it ran.

mod throwaway_home;

use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use tervin_app::circuit_breaker::{Breaker, Verb};
use tervin_app::commands::tell_breaker;
use tervin_app::state::{AppState, ThreadWorktree};
use tervin_core::ThreadId;

/// `HOME` is the process's, so one state at a time.
static HOME: Mutex<()> = Mutex::new(());

struct World {
    _one: MutexGuard<'static, ()>,
    home: throwaway_home::ThrowawayHome,
    state: Arc<AppState>,
    project: PathBuf,
}

fn git(dir: &Path, args: &[&str]) {
    let out = std::process::Command::new("git")
        .args(["-c", "user.name=t", "-c", "user.email=t@example.invalid"])
        .args(["-c", "core.hooksPath=/dev/null"])
        .args(args)
        .current_dir(dir)
        .output()
        .unwrap();
    assert!(out.status.success(), "{args:?}: {out:?}");
}

/// A repository with a `sub` directory, open as the project.
fn world() -> World {
    let one = HOME.lock().unwrap_or_else(|e| e.into_inner());
    let home = throwaway_home::ThrowawayHome::new();
    std::env::set_var("HOME", home.path());
    let state = AppState::new().expect("the application state");
    let project = std::fs::canonicalize(home.path()).unwrap().join("project");
    std::fs::create_dir_all(project.join("sub")).unwrap();
    std::fs::write(project.join("sub/a.txt"), "a\n").unwrap();
    git(&project, &["init", "-q"]);
    git(&project, &["add", "."]);
    git(&project, &["commit", "-qm", "one"]);
    *state.project_root.lock() = project.clone();
    World {
        _one: one,
        home,
        state,
        project,
    }
}

impl World {
    /// A stand-in `cb` that takes `seconds`, then writes `ran` where it stands.
    fn cb(&self, seconds: &str) -> PathBuf {
        let tool = self.home.path().join("tool");
        std::fs::create_dir_all(tool.join("bin")).unwrap();
        std::fs::write(tool.join("package.json"), r#"{"name":"circuit-breaker"}"#).unwrap();
        let cb = tool.join("bin/cb");
        let script = format!("#!/bin/sh\nsleep {seconds}\necho $1 > ran\necho closed\n");
        std::fs::write(&cb, script).unwrap();
        std::fs::set_permissions(&cb, std::fs::Permissions::from_mode(0o755)).unwrap();
        cb
    }

    fn worktree(&self, path: &Path) -> ThreadWorktree {
        ThreadWorktree {
            path: path.to_path_buf(),
            cwd: path.join("sub"),
            repo: self.project.clone(),
            branch: "task/a".into(),
        }
    }
}

fn session_in(dir: &Path) {
    std::fs::create_dir_all(dir.join(".claude/circuit-breaker")).unwrap();
    std::fs::write(dir.join(".claude/circuit-breaker/state.json"), "{}").unwrap();
}

#[test]
fn a_thread_still_being_launched_is_known_by_where_it_starts() {
    let w = world();
    let (shared, board, up) = (ThreadId::new(), ThreadId::new(), ThreadId::new());
    let starts = w.project.clone();
    w.state
        .starting
        .write()
        .insert(shared.clone(), starts.clone());
    let worktree = w.worktree(Path::new("/wt"));
    w.state
        .placing
        .write()
        .insert(board.clone(), worktree.clone());
    w.state.worktrees.write().insert(up.clone(), worktree);
    assert_eq!(w.state.started_in(&shared), Some(starts));
    let sub = Some(PathBuf::from("/wt/sub"));
    assert_eq!(w.state.started_in(&board), sub);
    assert_eq!(w.state.started_in(&up), sub);
    assert_eq!(w.state.started_in(&ThreadId::new()), None);
}

#[test]
fn a_press_drawn_for_a_project_that_is_no_longer_open_tells_nothing() {
    let w = world();
    session_in(&w.project);
    let cb = w.cb("0");
    let find = || Breaker::at(&cb);
    let drawn = w.project.display().to_string();
    let e = tell_breaker(&w.state, "/another/project", None, &Verb::End, &find).unwrap_err();
    assert_eq!(e.code, "project_changed");
    assert!(!w.project.join("ran").exists());
    tell_breaker(&w.state, &drawn, None, &Verb::End, &find).unwrap();
    assert!(w.project.join("ran").exists());
}

#[test]
fn a_press_about_a_copy_reaches_the_session_its_agent_was_started_in() {
    let w = world();
    let copy = std::fs::canonicalize(w.home.path()).unwrap().join("copy");
    let at = copy.display().to_string();
    git(&w.project, &["worktree", "add", "-q", "-b", "task/a", &at]);
    let worktree = w.worktree(&copy);
    w.state.worktrees.write().insert(ThreadId::new(), worktree);
    session_in(&copy.join("sub"));
    let cb = w.cb("0");
    let drawn = w.project.display().to_string();
    let find = || Breaker::at(&cb);
    tell_breaker(&w.state, &drawn, Some(&at), &Verb::End, &find).unwrap();
    assert!(copy.join("sub/ran").exists());
}

#[test]
fn a_quit_waits_for_the_row_of_a_verb_that_started() {
    let w = world();
    session_in(&w.project);
    let cb = w.cb("1");
    let drawn = w.project.display().to_string();
    let state = Arc::clone(&w.state);
    let press = std::thread::spawn(move || {
        tell_breaker(&state, &drawn, None, &Verb::End, &|| Breaker::at(&cb)).unwrap()
    });
    std::thread::sleep(Duration::from_millis(400));
    assert!(w.state.close_recorder(Duration::from_secs(5)));
    let runs = w.state.store.recent_runs(5).unwrap();
    assert_eq!(runs.len(), 1);
    assert!(runs[0].run.intent.ends_with("cb end"));
    press.join().unwrap();
}
