//! Pausing an idle agent in a pane (#1006), with real shells on real PTYs.
//!
//! The agent is a stand-in and no real one is started: this test binary, copied to a file named
//! `claude`, which says on the terminal what Claude Code says and echoes the keys it is given.

#![cfg(target_os = "macos")]

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use terminal_core::job;
use terminal_core::process::{self, ChildProcess};
use terminal_core::{
    AgentActivity, AgentEvent, ProgramStatusChange, PtyConfig, PtyEvent, PtySession, ShellSignal,
};
use tervin_app::agent_pause::AgentPause;
use tervin_core::PaneId;

/// Every wait is on a real process. Past this something is wrong, not slow.
const PATIENCE: Duration = Duration::from_secs(30);
/// The time a pane counts as unused in these tests, and the time between two looks.
const IDLE: Duration = Duration::from_millis(300);
const BETWEEN: Duration = Duration::from_millis(700);

const STAND_IN: &str = "TERVIN_PAUSE_STAND_IN";
const PAUSER: &str = "TERVIN_PAUSE_FROM_A_PROCESS_THAT_DIES";
const STOP: &str = "\x1b]777;notify;warp://cli-agent;{\"v\":1,\"agent\":\"claude\",\"event\":\"stop\",\"session_id\":\"s1\"}\x07";
const STARTED: &str = "\x1b]777;notify;warp://cli-agent;{\"v\":1,\"agent\":\"claude\",\"event\":\"session_start\",\"session_id\":\"s1\"}\x07";
const ASKED: &str = "\x1b]777;notify;warp://cli-agent;{\"v\":1,\"agent\":\"claude\",\"event\":\"prompt_submit\",\"session_id\":\"s1\",\"query\":\"x\"}\x07";

/// Not a test: what the copy named `claude` runs. Each key does one thing.
#[test]
fn stand_in_agent() {
    use std::os::unix::process::CommandExt as _;
    let Ok(left) = std::env::var(STAND_IN) else {
        return;
    };
    extern "C" fn hung_up(_: libc::c_int) {
        // SAFETY: both are async-signal-safe, and the name is a literal with its own NUL. The
        // folder is the stand-in's own.
        unsafe {
            libc::mkdir(c"cleaned-up".as_ptr(), 0o700);
            libc::_exit(0);
        }
    }
    std::env::set_current_dir(left).unwrap();
    // SAFETY: installs the handler above, and puts this process's own terminal in raw mode.
    unsafe {
        libc::signal(libc::SIGHUP, hung_up as *const () as libc::sighandler_t);
        let mut tty: libc::termios = std::mem::zeroed();
        libc::tcgetattr(0, &mut tty);
        libc::cfmakeraw(&mut tty);
        libc::tcsetattr(0, libc::TCSANOW, &tty);
    }
    let say = |text: &str| {
        let mut out = std::io::stdout().lock();
        out.write_all(text.as_bytes()).unwrap();
        out.flush().unwrap();
    };
    say(STARTED);
    say("READY\r\n");
    let mut kept = Vec::new();
    let mut key = [0u8; 1];
    // Waits and then reads, as an agent's event loop does.
    let mut typed = || {
        let mut ready = libc::pollfd {
            fd: 0,
            events: libc::POLLIN,
            revents: 0,
        };
        // SAFETY: one `pollfd`, and then one byte into a buffer of one. A signal ends the poll early.
        unsafe {
            while libc::poll(&mut ready, 1, -1) < 1 {}
            libc::read(0, key.as_mut_ptr().cast(), 1) == 1
        }
        .then_some(key[0])
    };
    while let Some(key) = typed() {
        match key {
            b'.' => say(STOP),
            b'p' => say(ASKED),
            b'?' => say("\x1b]7501;state=blocked\x07"),
            // As Claude Code runs a command: in a group of its own.
            b'c' => kept.push(
                Command::new("/bin/sleep")
                    .arg("300")
                    .process_group(0)
                    .spawn(),
            ),
            // As it runs its own servers: in the group it is in itself.
            b'm' => kept.push(Command::new("/bin/sleep").arg("301").spawn()),
            // At work, and silent.
            b'b' => drop(std::thread::spawn(|| loop {
                std::hint::black_box(0);
            })),
            other => say(&format!("got:{}\r\n", other as char)),
        }
    }
    for child in kept.into_iter().flatten() {
        let mut child = child;
        let _ = child.kill();
    }
}

/// Not a test: a Tervin that pauses the agent of a pane it does not hold, and then dies.
#[test]
fn a_process_that_pauses_and_dies() {
    let Ok(pid) = std::env::var(PAUSER) else {
        return;
    };
    let child = process::read(pid.parse().unwrap()).unwrap();
    let pause = AgentPause::default();
    let pane = PaneId::from_external("pane_1");
    let word = pause.said(&pane, &activity(STOP));
    pause.spoke(&pane, word, false, child);
    std::thread::sleep(IDLE);
    for _ in 0..2 {
        std::thread::sleep(BETWEEN);
        pause.look(IDLE, &|_| false);
    }
    assert!(pause.is_paused(&pane));
    println!("PAUSED");
    std::thread::sleep(PATIENCE);
}

fn activity(raw: &str) -> AgentActivity {
    let mut parser = terminal_core::ChunkAssembler::new();
    parser.push(raw.as_bytes());
    let chunk = parser.take(PaneId::from_external("x"), false, false);
    (chunk.signals.into_iter())
        .find_map(|at| match at.signal {
            ShellSignal::AgentActivity { activity } => Some(activity),
            _ => None,
        })
        .expect("the parser no longer reads what Claude Code says")
}

/// The shells there are here. One that is not installed is not tested, and the run says so.
fn shells() -> Vec<(PathBuf, Vec<String>)> {
    let path = std::env::var_os("PATH").unwrap_or_default();
    let mut dirs: Vec<_> = std::env::split_paths(&path).collect();
    dirs.push("/bin".into());
    [
        ("zsh", vec!["-f", "-i"]),
        ("bash", vec!["--norc", "--noprofile", "-i"]),
        ("fish", vec!["--no-config", "-i"]),
    ]
    .into_iter()
    .filter_map(|(name, args)| {
        let found = dirs.iter().map(|dir| dir.join(name)).find(|p| p.exists());
        if found.is_none() {
            eprintln!("{name} is not installed, so it was not tested");
        }
        Some((found?, args.into_iter().map(String::from).collect()))
    })
    .collect()
}

struct Pane {
    session: PtySession,
    pause: Arc<AgentPause>,
    id: PaneId,
    output: Arc<Mutex<String>>,
    told: Arc<Mutex<Vec<bool>>>,
    folder: tempfile::TempDir,
}

impl Pane {
    /// A pane on `shell` with the stand-in started in it, wired as `commands.rs` wires one.
    fn with_agent(shell: &Path, args: &[String]) -> Self {
        Self::with_agent_after(shell, args, "")
    }

    /// The same, with the line `first` given to the shell before it.
    fn with_agent_after(shell: &Path, args: &[String], first: &str) -> Self {
        let folder = tempfile::tempdir().unwrap();
        let agent = folder.path().join("claude");
        std::fs::copy(std::env::current_exe().unwrap(), &agent).unwrap();
        let id = PaneId::from_external("pane_1");
        let pause = Arc::new(AgentPause::default());
        let told = Arc::new(Mutex::new(Vec::new()));
        let output = Arc::new(Mutex::new(String::new()));
        pause.announce_to({
            let told = Arc::clone(&told);
            move |_, paused| told.lock().unwrap().push(paused)
        });
        let (tx, rx) = std::sync::mpsc::channel();
        let mut config =
            PtyConfig::command(id.clone(), shell.to_str().unwrap(), args.to_vec(), None);
        config.env = vec![
            ("HOME".into(), folder.path().display().to_string()),
            ("PS1".into(), "$ ".into()),
            (STAND_IN.into(), folder.path().display().to_string()),
        ];
        let session = PtySession::spawn(config, {
            let (pause, output) = (Arc::clone(&pause), Arc::clone(&output));
            Arc::new(move |event| {
                let PtyEvent::Chunk(chunk) = event else {
                    return;
                };
                (output.lock().unwrap()).push_str(&String::from_utf8_lossy(&chunk.bytes));
                let signals = || chunk.signals.iter().map(|at| &at.signal);
                for change in terminal_core::program_status_changes(signals()) {
                    pause.claimed(&chunk.pane_id, &change);
                }
                pause.printed(&chunk.pane_id);
                for signal in signals() {
                    if let ShellSignal::AgentActivity { activity } = signal {
                        let started = activity.event == AgentEvent::SessionStart;
                        let _ = tx.send((pause.said(&chunk.pane_id, activity), started));
                    }
                }
            })
        })
        .unwrap();
        let child = session.child_process().unwrap();
        std::thread::spawn({
            let (pause, id) = (Arc::clone(&pause), id.clone());
            move || {
                for (word, started) in rx {
                    pause.spoke(&id, word, started, child);
                }
            }
        });
        let pane = Self {
            session,
            pause,
            id,
            output,
            told,
            folder,
        };
        // fish asks the terminal what it is, and waits for the answer.
        pane.session.write(b"\x1b[?62;22c").unwrap();
        std::thread::sleep(Duration::from_millis(1500));
        pane.session.write(b"\x15").unwrap();
        pane.type_line(first);
        std::thread::sleep(Duration::from_millis(300));
        pane.type_line(&format!(
            "{} --exact stand_in_agent --nocapture",
            agent.display()
        ));
        pane.sees("READY");
        pane
    }

    fn type_line(&self, line: &str) {
        self.session.write(format!("{line}\r").as_bytes()).unwrap();
    }

    fn sees(&self, what: &str) {
        let until = Instant::now() + PATIENCE;
        while !self.output.lock().unwrap().contains(what) {
            let seen = self.output.lock().unwrap().clone();
            assert!(Instant::now() < until, "never saw {what:?} in {seen:?}");
            std::thread::sleep(Duration::from_millis(10));
        }
    }

    fn child(&self) -> ChildProcess {
        self.session.child_process().unwrap()
    }

    fn agent(&self) -> ChildProcess {
        job::leader(&self.child()).unwrap()
    }

    /// Leave it alone for long enough that an idle agent is paused.
    fn leave_alone(&self) {
        std::thread::sleep(IDLE);
        for _ in 0..3 {
            std::thread::sleep(BETWEEN);
            self.pause.look(IDLE, &|_| false);
        }
    }

    fn paused(&self) -> bool {
        self.pause.is_paused(&self.id)
    }

    /// A key typed now reaches the agent, and not its shell.
    fn answers(&self, key: char) {
        self.session.write(key.to_string().as_bytes()).unwrap();
        self.sees(&format!("got:{key}"));
    }

    fn end_it(self) {
        let (child, agent) = (self.child(), self.agent());
        self.pause.forget(&self.id);
        self.session.kill().unwrap();
        gone(&child);
        gone(&agent);
    }
}

fn gone(process: &ChildProcess) {
    let until = Instant::now() + PATIENCE;
    while process::read(process.pid) == Some(*process) {
        assert!(Instant::now() < until, "{process:?} is still there");
        std::thread::sleep(Duration::from_millis(10));
    }
}

fn zsh() -> Pane {
    let (shell, args) = shells().remove(0);
    Pane::with_agent(&shell, &args)
}

#[test]
fn an_idle_agent_is_paused_and_its_shell_notices_neither_that_nor_the_going_on() {
    if std::env::var_os(STAND_IN).is_some() || std::env::var_os(PAUSER).is_some() {
        return;
    }
    for (shell, args) in shells() {
        let pane = Pane::with_agent(&shell, &args);
        // With a server of its own, which is there before it is asked anything.
        pane.session.write(b"m").unwrap();
        std::thread::sleep(Duration::from_millis(2100));
        pane.session.write(b"p.").unwrap();
        pane.sees("stop");
        let before = pane.output.lock().unwrap().len();
        pane.leave_alone();
        assert!(pane.paused(), "{shell:?}: an idle agent was not paused");
        let agent = pane.agent();
        assert!(job::stopped(&agent));

        pane.pause.looked_at("main", Some(pane.id.clone()));
        assert!(!pane.paused() && !job::stopped(&agent));
        assert!(!job::stopped(&pane.child()), "{shell:?} was left stopped");
        assert_eq!(*pane.told.lock().unwrap(), [true, false]);
        std::thread::sleep(Duration::from_millis(300));
        let since = pane.output.lock().unwrap()[before..].to_string();
        assert_eq!(since, "", "{shell:?} said something about it");
        pane.answers('x');
        pane.end_it();
    }
}

#[test]
fn an_agent_at_work_or_waiting_or_unknown_or_looked_at_is_never_paused() {
    // Each is what is typed at the stand-in, and why it stays as it is.
    for (keys, why) in [
        ("", "it never said a turn ended"),
        (".p", "it was given a prompt"),
        ("c.", "it runs a command"),
        ("pm.", "it runs something it started after it was asked"),
        ("b.", "it is at work without a word"),
        (".?", "it says it waits for an answer"),
    ] {
        let pane = zsh();
        pane.session.write(format!("{keys}z").as_bytes()).unwrap();
        pane.sees("got:z");
        pane.leave_alone();
        assert!(!pane.paused(), "paused although {why}");
        pane.end_it();
    }

    let pane = zsh();
    pane.session.write(b".z").unwrap();
    pane.sees("got:z");
    pane.pause.looked_at("main", Some(pane.id.clone()));
    pane.leave_alone();
    assert!(!pane.paused(), "paused under the person's own keyboard");
    pane.pause.looked_at("main", None);
    std::thread::sleep(IDLE);
    for _ in 0..3 {
        std::thread::sleep(BETWEEN);
        pane.pause.look(IDLE, &|_| true);
    }
    assert!(
        !pane.paused(),
        "paused although something waits for a person there"
    );
    // The same pane, with nothing left against it.
    pane.leave_alone();
    assert!(pane.paused());
    pane.end_it();
}

#[test]
fn a_program_that_only_passes_on_what_a_far_agent_says_is_not_paused() {
    let pane = zsh();
    let child = pane.child();
    pane.session.write(b"\x03").unwrap();
    // What `ssh` and `tmux` are to Tervin: a program in front with another name.
    let word = {
        let mut other = activity(STOP);
        other.agent = "codex".into();
        pane.pause.said(&pane.id, &other)
    };
    pane.pause.spoke(&pane.id, word, false, child);
    pane.leave_alone();
    assert!(!pane.paused());
    pane.end_it();
}

#[test]
fn an_agent_given_a_line_is_not_paused_on_what_it_said_before_it() {
    let pane = zsh();
    pane.session.write(b".z").unwrap();
    pane.sees("got:z");
    // Its word that it was asked something can be lost: one too long is not read at all.
    pane.pause.given_a_line(&pane.id);
    pane.leave_alone();
    assert!(!pane.paused());
    pane.session.write(b".y").unwrap();
    pane.sees("got:y");
    pane.leave_alone();
    assert!(pane.paused());
    pane.end_it();
}

#[test]
fn an_agent_that_shares_its_shells_group_is_left_alone() {
    let (shell, args) = shells()
        .into_iter()
        .find(|(shell, _)| shell.ends_with("bash"))
        .expect("macOS ships bash");
    let pane = Pane::with_agent_after(&shell, &args, "set +m; sleep 302 &");
    pane.session.write(b".z").unwrap();
    pane.sees("got:z");
    assert_eq!(
        pane.agent(),
        pane.child(),
        "the shell is not in front as this test needs"
    );
    pane.leave_alone();
    assert!(!pane.paused());
    pane.session.write(b"q").unwrap();
    pane.end_it();
}

#[test]
fn what_is_typed_from_elsewhere_reaches_a_paused_agent_and_the_pane_says_it_goes_on() {
    let pane = zsh();
    pane.session.write(b".z").unwrap();
    pane.sees("got:z");
    pane.leave_alone();
    assert!(pane.paused());
    // `tervin attach` writes to the terminal itself and never asks the window.
    pane.session.write(b"y").unwrap();
    std::thread::sleep(Duration::from_millis(100));
    assert!(!pane.pause.check(), "what was typed was not seen");
    pane.sees("got:y");
    assert_eq!(*pane.told.lock().unwrap(), [true, false]);
    pane.end_it();
}

#[test]
fn a_paused_agent_whose_terminal_is_ended_can_still_clean_up() {
    let pane = zsh();
    pane.session.write(b".z").unwrap();
    pane.sees("got:z");
    pane.leave_alone();
    let (child, agent) = (pane.child(), pane.agent());
    assert!(pane.paused());
    // Not through the window: this is what the daemon does by itself.
    pane.session.kill().unwrap();
    pane.pause.check();
    gone(&child);
    gone(&agent);
    assert!(pane.folder.path().join("cleaned-up").exists());
}

#[test]
fn an_agent_paused_by_a_tervin_that_was_killed_goes_on() {
    let pane = zsh();
    pane.session.write(b".z").unwrap();
    pane.sees("got:z");
    let agent = pane.agent();
    let mut tervin = Command::new(std::env::current_exe().unwrap())
        .args(["--exact", "a_process_that_pauses_and_dies", "--nocapture"])
        .env(PAUSER, pane.child().pid.to_string())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut said = String::new();
    let mut out = tervin.stdout.take().unwrap();
    while !said.contains("PAUSED") {
        let mut some = [0u8; 256];
        let n = out.read(&mut some).unwrap();
        assert!(n > 0, "it paused nothing: {said}");
        said.push_str(&String::from_utf8_lossy(&some[..n]));
    }
    assert!(job::stopped(&agent) && job::stopped(&pane.child()));
    tervin.kill().unwrap();
    tervin.wait().unwrap();
    let until = Instant::now() + PATIENCE;
    while job::stopped(&agent) || job::stopped(&pane.child()) {
        assert!(Instant::now() < until, "nobody let it go on");
        std::thread::sleep(Duration::from_millis(10));
    }
    // To the agent: the shell did not take the prompt while Tervin was dying.
    pane.answers('w');
    pane.end_it();
}

#[test]
fn an_agent_that_was_killed_while_paused_gives_its_shell_back() {
    let pane = zsh();
    pane.session.write(b".z").unwrap();
    pane.sees("got:z");
    pane.leave_alone();
    let (child, agent) = (pane.child(), pane.agent());
    assert!(pane.paused());
    // SAFETY: the stand-in this test started, by the id the kernel gave with its start time.
    unsafe { libc::kill(agent.pid as libc::pid_t, libc::SIGKILL) };
    let until = Instant::now() + PATIENCE;
    while job::stopped(&child) {
        assert!(Instant::now() < until, "the shell stayed stopped");
        pane.pause.check();
        std::thread::sleep(Duration::from_millis(50));
    }
    pane.type_line("echo back-$((40+2))");
    pane.sees("back-42");
    pane.pause.forget(&pane.id);
}

#[test]
fn it_is_off_until_a_time_is_chosen() {
    let store = block_engine::Store::open_in_memory().unwrap();
    let wanted = || tervin_app::agent_pause::wanted(&store);
    assert_eq!(wanted(), None);
    store.kv_set("appearance", r#"{"theme":"dark"}"#).unwrap();
    assert_eq!(wanted(), None);
    store
        .kv_set("appearance", r#"{"pauseAgentsAfter":0}"#)
        .unwrap();
    assert_eq!(wanted(), None);
    store
        .kv_set("appearance", r#"{"pauseAgentsAfter":30}"#)
        .unwrap();
    assert_eq!(wanted(), Some(Duration::from_secs(1800)));
    // Withdrawn is a change this reads, not only a report.
    let pause = AgentPause::default();
    pause.claimed(&PaneId::from_external("p"), &ProgramStatusChange::Withdrawn);
}
