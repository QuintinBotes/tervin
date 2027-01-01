//! Which Codex session a pane has open (#1006), with a real shell on a real PTY.
//!
//! No real Codex is started: this test binary, copied to a file named `codex`, holds the files
//! a real one was seen to hold on 2027-01-01.

#![cfg(target_os = "macos")]

mod throwaway_home;

use std::collections::{BTreeMap, HashMap};
use std::fs::File;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use terminal_core::process::ChildProcess;
use terminal_core::{PtyConfig, PtyEvent, PtySession};
use tervin_app::codex_panes::{look, open_session};
use tervin_app::state::{AppState, PaneState};
use tervin_core::{PaneId, SessionId};

/// Every wait is on a real process. Past this something is wrong, not slow.
const PATIENCE: Duration = Duration::from_secs(30);
const STAND_IN: &str = "TERVIN_CODEX_STAND_IN";
const ONE: &str = "01a2c348-1977-7d83-9e15-43e4abe913f6";
const DAY: &str = "sessions/2027/01/01";
const TWO: &str = "01a265f3-6431-7b81-b34d-5a2e7b83274c";

/// Not a test: what the copy named `codex` runs. A line opens the file it names, and `quit` ends it.
#[test]
fn stand_in_codex() {
    if std::env::var_os(STAND_IN).is_none() {
        return;
    }
    let mut held = Vec::new();
    println!("READY");
    for line in std::io::stdin().lines() {
        let line = line.unwrap();
        if line == "quit" {
            return;
        }
        held.push(File::create(&line).unwrap());
        println!("holds:{}", held.len());
    }
}

struct Pane {
    session: PtySession,
    output: Arc<Mutex<String>>,
    folder: tempfile::TempDir,
}

impl Pane {
    /// A pane with the stand-in started at its shell's prompt from a file called `name`.
    fn with(name: &str) -> Self {
        let folder = tempfile::tempdir().unwrap();
        for home in ["home", "other"] {
            for held in [DAY, "thread-writer-locks"] {
                std::fs::create_dir_all(folder.path().join(home).join(held)).unwrap();
            }
        }
        let agent = folder.path().join(name);
        std::fs::copy(std::env::current_exe().unwrap(), &agent).unwrap();
        let output = Arc::new(Mutex::new(String::new()));
        let args = ["-f", "-i"].map(String::from).to_vec();
        let mut config =
            PtyConfig::command(PaneId::from_external("pane_1"), "/bin/zsh", args, None);
        config.env = vec![
            ("HOME".into(), folder.path().display().to_string()),
            (STAND_IN.into(), "1".into()),
        ];
        let sink = Arc::clone(&output);
        let session = PtySession::spawn(
            config,
            Arc::new(move |event| {
                if let PtyEvent::Chunk(chunk) = event {
                    (sink.lock().unwrap()).push_str(&String::from_utf8_lossy(&chunk.bytes));
                }
            }),
        )
        .unwrap();
        let pane = Self {
            session,
            output,
            folder,
        };
        std::thread::sleep(Duration::from_millis(1500));
        pane.line(&format!(
            "{} --exact stand_in_codex --nocapture",
            agent.display()
        ));
        pane.sees("READY");
        pane
    }

    fn line(&self, line: &str) {
        self.session.write(format!("{line}\r").as_bytes()).unwrap();
    }

    fn sees(&self, what: &str) {
        self.until(what, |pane| pane.output.lock().unwrap().contains(what));
    }

    fn until(&self, what: &str, true_now: impl Fn(&Self) -> bool) {
        let until = Instant::now() + PATIENCE;
        while !true_now(self) {
            let seen = self.output.lock().unwrap().clone();
            assert!(Instant::now() < until, "never {what:?} in {seen:?}");
            std::thread::sleep(Duration::from_millis(10));
        }
    }

    fn child(&self) -> ChildProcess {
        self.session.child_process().unwrap()
    }

    /// As the kernel names it: a temporary folder is behind a link on macOS.
    fn home(&self) -> PathBuf {
        self.folder.path().join("home").canonicalize().unwrap()
    }

    fn lock(&self, home: &str, id: &str) -> PathBuf {
        let locks = self.folder.path().join(home).join("thread-writer-locks");
        locks.join(format!("{id}.lock"))
    }

    fn rollout(&self, home: &str, id: &str) -> PathBuf {
        let day = self.folder.path().join(home).join(DAY);
        day.join(format!("rollout-2027-01-01T00-27-43-{id}.jsonl"))
    }

    /// Have the stand-in open `path`, its `nth` file.
    fn holds(&self, path: &Path, nth: usize) {
        self.line(&path.display().to_string());
        self.sees(&format!("holds:{nth}"));
    }

    fn open(&self) -> Option<String> {
        open_session(&self.child(), &self.home())
    }
}

impl Drop for Pane {
    fn drop(&mut self) {
        let _ = self.session.kill();
    }
}

#[test]
fn the_one_session_a_panes_codex_has_open_is_known_and_two_are_not() {
    let pane = Pane::with("codex");
    // Held by another process, this one: it is not the pane's.
    let elsewhere = File::create(pane.rollout("home", TWO)).unwrap();
    assert_eq!(pane.open(), None, "a Codex that holds no session");
    drop(elsewhere);

    // An ordinary file of its home is no session.
    pane.holds(&pane.home().join("history.jsonl"), 1);
    assert_eq!(pane.open(), None);
    // Nor are the two locks a real one holds before its first message.
    pane.holds(&pane.lock("home", ONE), 2);
    pane.holds(&pane.lock("home", TWO), 3);
    assert_eq!(pane.open(), None);
    pane.holds(&pane.rollout("home", ONE), 4);
    assert_eq!(pane.open().as_deref(), Some(ONE));
    // The same one twice is one.
    pane.holds(&pane.rollout("home", ONE), 5);
    assert_eq!(pane.open().as_deref(), Some(ONE));
    // As after `/new` and a message.
    pane.holds(&pane.rollout("home", TWO), 6);
    assert_eq!(pane.open(), None, "one of two sessions was picked");

    pane.line("quit");
    pane.until("the shell in front", |pane| {
        terminal_core::process::doing(&pane.child()).itself
    });
    assert_eq!(pane.open(), None);
}

#[test]
fn a_session_in_another_codex_home_is_not_known() {
    let pane = Pane::with("codex");
    pane.holds(&pane.rollout("other", ONE), 1);
    assert_eq!(pane.open(), None);
    // Nor is one here beside it: which of them is on screen cannot be told.
    pane.holds(&pane.rollout("home", TWO), 2);
    assert_eq!(pane.open(), None);
}

#[test]
fn a_file_whose_name_ends_in_no_uuid_is_not_a_session() {
    let bare = ONE.replace('-', "");
    for name in [
        "--last",
        bare.as_str(),
        "01a2c348-1977-7d83-9e15-43e4abe913f6 x",
    ] {
        let pane = Pane::with("codex");
        pane.holds(&pane.rollout("home", name), 1);
        assert_eq!(pane.open(), None, "{name}");
    }
}

#[test]
fn a_program_that_is_not_codex_has_no_codex_session() {
    let pane = Pane::with("claude");
    pane.holds(&pane.rollout("home", ONE), 1);
    assert_eq!(pane.open(), None);
}

/// What each window is told, through the panes and terminals an opened Tervin has.
#[test]
fn a_look_answers_for_each_live_pane_and_leaves_out_one_that_ended() {
    let throwaway = throwaway_home::ThrowawayHome::new();
    std::env::set_var("HOME", throwaway.path());
    let state = AppState::new().unwrap();
    let home = throwaway.path().canonicalize().unwrap().join("codex-home");
    let day = home.join(DAY);
    std::fs::create_dir_all(&day).unwrap();
    let agent = throwaway.path().join("codex");
    std::fs::copy(std::env::current_exe().unwrap(), &agent).unwrap();

    let open = |id: &str, program: &str, args: &[&str]| {
        let id = PaneId::from_external(id);
        let cwd = throwaway.path().display().to_string();
        let builder = block_engine::BlockBuilder::new(
            id.clone(),
            SessionId::new(),
            cwd,
            throwaway.path().to_path_buf(),
        );
        state.panes.write().insert(
            id.clone(),
            PaneState {
                builder,
                thread_id: None,
                title: None,
                exited: false,
                supervisor_lost: None,
                window: "main".into(),
            },
        );
        let args = args.iter().map(|arg| arg.to_string()).collect();
        let mut config = PtyConfig::command(id.clone(), program, args, None);
        config.env = vec![(STAND_IN.into(), "1".into())];
        state.terminals.spawn(config, Arc::new(|_| {})).unwrap();
        id
    };
    let codex = open(
        "codex",
        agent.to_str().unwrap(),
        &["--exact", "stand_in_codex", "--nocapture"],
    );
    let other = open("other", "/bin/sh", &["-c", "sleep 60; :"]);
    let rollout = day.join(format!("rollout-2027-01-01T00-27-43-{ONE}.jsonl"));
    (state.terminals)
        .write(&codex, format!("{}\r", rollout.display()).as_bytes())
        .unwrap();

    let known = BTreeMap::from([
        (codex.clone(), Some(ONE.to_string())),
        (other.clone(), None),
    ]);
    let mut children = HashMap::new();
    let until = Instant::now() + PATIENCE;
    loop {
        let found = look(&state, &mut children, &home);
        if found == known {
            break;
        }
        assert!(Instant::now() < until, "found {found:?}");
        std::thread::sleep(Duration::from_millis(50));
    }
    state.panes.write().get_mut(&codex).unwrap().exited = true;
    let found = look(&state, &mut children, &home);
    assert_eq!(found, BTreeMap::from([(other.clone(), None)]));
    for id in [codex, other] {
        let _ = state.terminals.close(&id);
    }
}
