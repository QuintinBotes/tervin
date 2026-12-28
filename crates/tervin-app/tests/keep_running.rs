//! Terminals that go on after Tervin quits or updates (#992), with real supervisors, real
//! shells and the real binary.
//!
//! Every supervisor here serves a socket under a throwaway home and is stopped by the pid its
//! own lock names. The person's own is never looked for: `HOME` is moved first.

#![cfg(unix)]

mod throwaway_home;

use std::io::{BufRead, BufReader, Write};
use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use terminal_core::daemon::server::{lock_path, running_daemon_pid};
use terminal_core::daemon::PROTOCOL_VERSION;
use terminal_core::{PtyConfig, PtyEvent, TerminalRegistry};
use tervin_app::kept;
use tervin_app::state::{daemon_socket, SupervisorKind, Terminals};
use tervin_core::PaneId;
use throwaway_home::ThrowawayHome;

/// Every wait is on a process starting or ending. Past this something is wrong, not slow.
const PATIENCE: Duration = Duration::from_secs(20);

const SECRET: &str = "s3cret-value-992";

/// A home of its own, for one test at a time because `HOME` belongs to the process.
struct Sandbox {
    socket: PathBuf,
    home: ThrowawayHome,
    _alone: MutexGuard<'static, ()>,
}

impl Sandbox {
    fn new() -> Self {
        static ALONE: Mutex<()> = Mutex::new(());
        let alone = ALONE.lock().unwrap_or_else(|e| e.into_inner());
        let home = ThrowawayHome::new();
        std::env::set_var("HOME", home.path());
        std::env::remove_var("XDG_DATA_HOME");
        std::env::remove_var("XDG_CONFIG_HOME");
        std::env::remove_var("TERVIN_PANE");
        let socket = daemon_socket();
        Self {
            socket,
            home,
            _alone: alone,
        }
    }

    fn open(&self) -> Terminals {
        kept::open(&self.socket, tervin(), &|question| {
            panic!("nothing here should ask: {question}")
        })
    }

    fn pid(&self) -> u32 {
        running_daemon_pid(&self.socket).expect("no supervisor holds the lock")
    }

    /// A shell in the supervisor, once it has printed that it is ready.
    fn shell(&self, terminals: &Terminals) -> (PaneId, Said) {
        let id = PaneId::new();
        let said = Said::default();
        let mut config = PtyConfig::command(
            id.clone(),
            "/bin/sh",
            vec![],
            Some(self.home.path().display().to_string()),
        );
        config.env = vec![("PS1".into(), "ready> ".into())];
        terminals.spawn(config, said.sink()).expect("no pane");
        said.wait_for("ready> ");
        (id, said)
    }
}

impl Drop for Sandbox {
    fn drop(&mut self) {
        // By the pid that holds this sandbox's own lock, whatever the test did.
        if let Some(pid) = running_daemon_pid(&self.socket) {
            signal(pid, libc::SIGKILL);
            let deadline = Instant::now() + PATIENCE;
            while running_daemon_pid(&self.socket).is_some() && Instant::now() < deadline {
                std::thread::sleep(Duration::from_millis(20));
            }
        }
        let _ = std::fs::remove_file(&self.socket);
        let _ = std::fs::remove_file(lock_path(&self.socket));
    }
}

fn tervin() -> &'static Path {
    Path::new(env!("CARGO_BIN_EXE_tervin"))
}

fn signal(pid: u32, signal: i32) {
    // SAFETY: one signal, to a process this test started.
    unsafe { libc::kill(pid as libc::pid_t, signal) };
}

fn running(pid: u32) -> bool {
    // SAFETY: signal 0 sends nothing.
    unsafe { libc::kill(pid as libc::pid_t, 0) == 0 }
}

fn until(what: &str, mut holds: impl FnMut() -> bool) {
    let deadline = Instant::now() + PATIENCE;
    while !holds() {
        assert!(Instant::now() < deadline, "never came true: {what}");
        std::thread::sleep(Duration::from_millis(20));
    }
}

#[derive(Clone, Default)]
struct Said(Arc<Mutex<Vec<u8>>>);

impl Said {
    fn sink(&self) -> Arc<dyn Fn(PtyEvent) + Send + Sync> {
        let said = Arc::clone(&self.0);
        Arc::new(move |event| {
            if let PtyEvent::Chunk(chunk) = event {
                said.lock().unwrap().extend_from_slice(&chunk.bytes);
            }
        })
    }

    fn text(&self) -> String {
        String::from_utf8_lossy(&self.0.lock().unwrap()).into_owned()
    }

    fn wait_for(&self, what: &str) -> String {
        let deadline = Instant::now() + PATIENCE;
        while !self.text().contains(what) {
            assert!(
                Instant::now() < deadline,
                "never said {what:?}: {}",
                self.text()
            );
            std::thread::sleep(Duration::from_millis(20));
        }
        self.text()
    }
}

// --------------------------------------------------------------- started by Tervin itself

#[test]
fn a_terminal_goes_on_after_the_window_that_opened_it_and_the_next_one_lists_and_stops_it() {
    let sandbox = Sandbox::new();
    assert_eq!(kept::list(&sandbox.socket), Ok(vec![]));

    let first = sandbox.open();
    assert_eq!(first.status().kind, SupervisorKind::Daemon);
    let supervisor = sandbox.pid();
    let (id, said) = sandbox.shell(&first);
    let (other, _) = sandbox.shell(&first);
    first.write(&id, b"echo shell=$$; sleep 600\n").unwrap();
    said.wait_for("shell=");
    let shell = {
        let mut pid = None;
        until("the shell's pid", || {
            pid = said
                .text()
                .split("shell=")
                .filter_map(|rest| {
                    rest.split(|c: char| !c.is_ascii_digit())
                        .next()?
                        .parse()
                        .ok()
                })
                .next();
            pid.is_some()
        });
        pid.unwrap()
    };
    // The window goes; nothing is closed on the way out.
    drop(first);

    let second = sandbox.open();
    assert_eq!(sandbox.pid(), supervisor, "a second one was started");
    until("what runs in front is named", || {
        kept::list(&sandbox.socket).unwrap().iter().any(|kept| {
            kept.pane_id == id.as_str()
                && kept.showable
                && kept.cwd.as_deref().is_some_and(|cwd| {
                    cwd.ends_with(sandbox.home.path().file_name().unwrap().to_str().unwrap())
                })
        })
    });
    assert!(running(shell));

    kept::end(&sandbox.socket, &id).unwrap();
    until("the stopped shell is gone", || !running(shell));
    let left = kept::list(&sandbox.socket).unwrap();
    assert_eq!(left.len(), 1, "{left:?}");
    assert_eq!(left[0].pane_id, other.as_str(), "the other was ended too");

    kept::stop(&sandbox.socket).unwrap();
    assert_eq!(kept::list(&sandbox.socket), Ok(vec![]));
    drop(second);
}

#[test]
fn without_a_supervisor_terminals_open_in_the_app_and_one_line_says_so() {
    let sandbox = Sandbox::new();
    let terminals = kept::open(&sandbox.socket, Path::new("/usr/bin/false"), &|_| {
        panic!("nothing to ask")
    });
    let status = terminals.status();
    assert_eq!(status.kind, SupervisorKind::Window);
    let why = terminals.startup_notice().expect("nothing was said");
    assert!(why.contains("so they end when Tervin quits"), "{why}");
    let (id, _) = sandbox.shell(&terminals);
    assert!(!terminals.keeps(&id));
}

#[test]
fn a_new_terminal_starts_the_supervisor_again_and_the_quick_one_is_never_kept() {
    let sandbox = Sandbox::new();
    let terminals = sandbox.open();
    let first = sandbox.pid();
    signal(first, libc::SIGKILL);
    until("it has gone", || {
        running_daemon_pid(&sandbox.socket).is_none()
    });

    let (id, _) = sandbox.shell(&terminals);
    assert_ne!(sandbox.pid(), first);
    assert!(terminals.keeps(&id));

    let quick = PaneId::new();
    let said = Said::default();
    let config = PtyConfig::command(quick.clone(), "/bin/cat", vec![], None);
    terminals.spawn_here(config, said.sink()).unwrap();
    assert!(!terminals.keeps(&quick));
    terminals.write(&quick, b"typed\n").unwrap();
    said.wait_for("typed");
    let kept = kept::list(&sandbox.socket).unwrap();
    assert_eq!(kept.len(), 1, "{kept:?}");
    terminals.close(&quick).unwrap();
}

/// What a shell can see of how it was started.
const HOW_IT_STARTED: &str = "env | grep -v '^_=' | sort; umask; ulimit -a; ulimit -Ha; \
                              trap; ps -o nice= -p $$; echo END-OF-IT";

#[test]
fn a_shell_starts_as_it_does_today_when_finder_started_tervin() {
    let sandbox = Sandbox::new();
    // What launchd hands an app, plus one variable only the app has. The helper below is
    // this binary run with exactly that, opening the same shell both ways.
    let output = Command::new(std::env::current_exe().unwrap())
        .args(["--ignored", "--exact", "--nocapture", "helper_finder"])
        .env_clear()
        .env("HOME", sandbox.home.path())
        .env("PATH", "/usr/bin:/bin:/usr/sbin:/sbin")
        .env("USER", "someone")
        .env("LOGNAME", "someone")
        .env("SHELL", "/bin/zsh")
        .env("TMPDIR", std::env::temp_dir())
        .env("ONLY_THE_APP", SECRET)
        .env("TERVIN_TEST_HELPER", "1")
        .output()
        .unwrap();
    let text = String::from_utf8_lossy(&output.stdout);
    assert!(output.status.success(), "{text}{output:?}");
    assert!(text.contains("1 passed"), "the helper did not run: {text}");
}

/// Run by the test above in an environment of its own.
#[test]
#[ignore = "a helper of a_shell_starts_as_it_does_today_when_finder_started_tervin"]
fn helper_finder() {
    if std::env::var_os("TERVIN_TEST_HELPER").is_none() {
        return;
    }
    let socket = daemon_socket();
    let kept = kept::open(&socket, tervin(), &|_| false);
    assert_eq!(kept.status().kind, SupervisorKind::Daemon);
    let here = Terminals::in_process("to compare with");
    let seen = |terminals: &Terminals| {
        let said = Said::default();
        // One id, so the variable naming the pane is the same in both.
        let id = PaneId::from_external("pane_compared");
        let args = vec!["-lc".to_string(), HOW_IT_STARTED.to_string()];
        let config = PtyConfig::command(id, "/bin/zsh", args, None);
        terminals.spawn(config, said.sink()).unwrap();
        said.wait_for("END-OF-IT")
    };
    let (in_supervisor, in_app) = (seen(&kept), seen(&here));
    assert!(in_app.contains(SECRET), "{in_app}");
    assert_eq!(in_supervisor, in_app);

    // And the supervisor itself was given nothing it does not need, nor wrote it down.
    let pid = running_daemon_pid(&socket).unwrap();
    let ps = Command::new("/bin/ps")
        .args(["-Eww", "-o", "command=", "-p", &pid.to_string()])
        .output()
        .unwrap();
    let ps = String::from_utf8_lossy(&ps.stdout).into_owned();
    assert!(ps.contains("HOME="), "ps did not show an environment: {ps}");
    assert!(!ps.contains(SECRET) && !ps.contains("PATH="), "{ps}");
    let log = std::fs::read_to_string(kept::log_path()).unwrap();
    assert!(!log.contains(SECRET), "{log}");
    let listed = serde_json::to_string(&kept::list(&socket).unwrap()).unwrap();
    assert!(!listed.contains(SECRET), "{listed}");
    kept::stop(&socket).unwrap();
}

#[test]
fn a_secret_in_a_command_line_is_in_no_listing_and_in_no_file() {
    let sandbox = Sandbox::new();
    let terminals = sandbox.open();
    let mut config = PtyConfig::command(
        PaneId::new(),
        "/bin/sh",
        vec!["-c".into(), format!("sleep 600; : {SECRET}")],
        None,
    );
    config.env = vec![("TOKEN".into(), SECRET.into())];
    terminals.spawn(config, Said::default().sink()).unwrap();

    let listed = Command::new(tervin()).arg("attach").output().unwrap();
    let listed = String::from_utf8_lossy(&listed.stdout).into_owned();
    assert!(listed.contains("tervin attach <id>"), "{listed}");
    let status = Command::new(tervin())
        .args(["daemon", "status"])
        .output()
        .unwrap();
    let status = String::from_utf8_lossy(&status.stdout).into_owned();
    let shown = serde_json::to_string(&kept::list(&sandbox.socket).unwrap()).unwrap();
    assert!(
        !format!("{listed}{status}{shown}").contains(SECRET),
        "{listed}{status}{shown}"
    );
    for dir in [sandbox.home.path(), sandbox.socket.parent().unwrap()] {
        let found = Command::new("/usr/bin/grep")
            .args(["-rl", "--devices=skip", SECRET])
            .arg(dir)
            .output()
            .unwrap();
        assert!(found.stdout.is_empty(), "{found:?}");
    }
}

// ------------------------------------------------------------- one from another version

/// A supervisor of the version before this one: the real lock, a real socket, real shells.
struct Older {
    child: std::process::Child,
}

impl Older {
    fn start(socket: &Path, answers: &str) -> Self {
        tervin_core::paths::ensure_dirs().unwrap();
        tervin_core::paths::create_socket_dir(socket.parent().unwrap()).unwrap();
        let child = Command::new(std::env::current_exe().unwrap())
            .args(["--ignored", "--exact", "--nocapture", "helper_older"])
            .env("TERVIN_TEST_OLDER", socket)
            .env("TERVIN_TEST_OLDER_ANSWERS", answers)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        let older = Self { child };
        until("the older supervisor answers", || {
            std::os::unix::net::UnixStream::connect(socket).is_ok()
        });
        older
    }

    fn alive(&mut self) -> bool {
        self.child.try_wait().unwrap().is_none()
    }
}

impl Drop for Older {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[test]
#[ignore = "a helper: the older supervisor itself"]
fn helper_older() {
    let Some(socket) = std::env::var_os("TERVIN_TEST_OLDER").map(PathBuf::from) else {
        return;
    };
    let answers = std::env::var("TERVIN_TEST_OLDER_ANSWERS").unwrap();
    let mut lock = std::fs::File::create(lock_path(&socket)).unwrap();
    // SAFETY: a lock on this process's own open file, held until it ends.
    assert_eq!(
        unsafe { libc::flock(lock.as_raw_fd(), libc::LOCK_EX | libc::LOCK_NB) },
        0
    );
    write!(lock, "{}", std::process::id()).unwrap();

    let registry = TerminalRegistry::new();
    let open = |id: PaneId| {
        let args = vec!["600".to_string()];
        let config = PtyConfig::command(id, "/bin/sleep", args, Some("/usr".into()));
        registry.spawn(config, Said::default().sink()).unwrap();
    };
    if answers != "nonsense" {
        open(PaneId::from_external("pane_older"));
    }
    let _ = std::fs::remove_file(&socket);
    let listener = std::os::unix::net::UnixListener::bind(&socket).unwrap();
    for stream in listener.incoming() {
        let mut out = stream.unwrap();
        let hello =
            serde_json::json!({"control": "hello", "protocol": PROTOCOL_VERSION - 1, "pid": 1});
        let _ = writeln!(out, "{hello}");
        for line in BufReader::new(out.try_clone().unwrap()).lines() {
            let Ok(line) = line else { break };
            let said: serde_json::Value = serde_json::from_str(&line).unwrap();
            match said["control"].as_str().unwrap() {
                "list" if answers == "nonsense" => {
                    let _ = writeln!(out, "{{\"control\":\"panes\",\"terminals\":1}}");
                }
                "list" => {
                    let panes: Vec<_> = registry
                        .pane_ids()
                        .iter()
                        .filter_map(|id| Some((id.clone(), registry.get(id)?)))
                        .map(|(id, pane)| {
                            serde_json::json!({
                                "pane_id": id,
                                "alive": pane.is_alive(),
                                "child": pane.child_process(),
                            })
                        })
                        .collect();
                    let _ = writeln!(
                        out,
                        "{}",
                        serde_json::json!({"control": "panes", "panes": panes})
                    );
                }
                "close" => {
                    let id = PaneId::from_external(said["pane_id"].as_str().unwrap());
                    registry.close(&id).unwrap();
                    if answers == "one more each time" {
                        open(PaneId::new());
                    }
                }
                "hello" if said["protocol"] != PROTOCOL_VERSION - 1 => break,
                _ => {}
            }
        }
    }
}

#[test]
fn an_update_names_the_terminals_it_would_close_and_closes_none_unless_told_to() {
    let sandbox = Sandbox::new();
    let mut older = Older::start(&sandbox.socket, "one shell");
    let asked = Mutex::new(Vec::new());
    let ask = |answer: bool| {
        let asked = &asked;
        move |question: &str| {
            asked.lock().unwrap().push(question.to_string());
            answer
        }
    };

    let kept_them = kept::open(&sandbox.socket, tervin(), &ask(false));
    assert!(older.alive(), "keeping them ended them");
    let status = kept_them.status();
    assert_eq!(status.kind, SupervisorKind::Window);
    let said = kept_them.startup_notice().unwrap();
    assert!(said.contains("1 terminal from another version"), "{said}");
    let question = asked.lock().unwrap().pop().expect("it did not ask");
    assert!(question.contains("sleep in usr"), "{question}");
    let listed = kept::list(&sandbox.socket).unwrap();
    assert_eq!(listed.len(), 1);
    assert!(!listed[0].showable);

    // Told to: the old one goes, and terminals are kept again.
    let replaced = kept::open(&sandbox.socket, tervin(), &ask(true));
    assert_eq!(asked.lock().unwrap().len(), 1);
    assert_eq!(replaced.status().kind, SupervisorKind::Daemon);
    assert!(!older.alive());
}

#[test]
fn a_terminal_opened_while_the_question_is_up_is_asked_about_and_not_ended_unnamed() {
    let sandbox = Sandbox::new();
    let mut older = Older::start(&sandbox.socket, "one more each time");
    let asked = std::sync::atomic::AtomicUsize::new(0);
    let terminals = kept::open(&sandbox.socket, tervin(), &|_| {
        asked.fetch_add(1, std::sync::atomic::Ordering::SeqCst) == 0
    });
    // Asked again, about the one that came after, and told no.
    assert_eq!(asked.into_inner(), 2);
    assert_eq!(terminals.status().kind, SupervisorKind::Window);
    assert!(older.alive());
    assert!(!kept::list(&sandbox.socket).unwrap().is_empty());
}

// Which program is in front is read on macOS only; elsewhere every kept terminal is asked about.
#[cfg(target_os = "macos")]
#[test]
fn quitting_and_ending_the_terminals_ends_the_ones_named_and_no_other() {
    use tervin_app::quit::{agreed, end_terminals, question, running, Answer};
    let sandbox = Sandbox::new();
    let state = tervin_app::state::AppState::with_terminals(sandbox.open()).unwrap();
    let (first, _) = sandbox.shell(&state.terminals);
    let (second, _) = sandbox.shell(&state.terminals);
    // #1025: both shells are at their prompt.
    assert_eq!(question(&running(&state)), None);
    state.terminals.write(&second, b"sleep 600\n").unwrap();
    until("the command is in front", || {
        question(&running(&state)).is_some()
    });
    let asked = question(&running(&state)).expect("a command runs in one");
    assert_eq!(asked.ends_terminals.len(), 2);
    let (after, _) = sandbox.shell(&state.terminals);

    agreed(Answer::Quit, &asked);
    end_terminals(&state);
    assert_eq!(kept::list(&sandbox.socket).unwrap().len(), 3);

    agreed(Answer::QuitAndEndTerminals, &asked);
    end_terminals(&state);
    let left = kept::list(&sandbox.socket).unwrap();
    assert_eq!(left.len(), 1, "{first} {second} {left:?}");
    assert_eq!(left[0].pane_id, after.as_str());
}

#[test]
fn switched_off_a_kept_terminal_is_still_shown_and_a_new_one_ends_with_the_window() {
    let sandbox = Sandbox::new();
    let (before, _) = sandbox.shell(&sandbox.open());
    let off = Terminals::connect(&sandbox.socket).keeping_no_more();
    let (new, _) = sandbox.shell(&off);
    assert!(off.keeps(&before) && !off.keeps(&new));
    let kept = kept::list(&sandbox.socket).unwrap();
    assert_eq!(kept.len(), 1, "{kept:?}");

    // A caller in the new one can be told from a stranger with the supervisor gone.
    signal(sandbox.pid(), libc::SIGKILL);
    until("it has gone", || {
        running_daemon_pid(&sandbox.socket).is_none()
    });
    assert_eq!(off.pane_children().unwrap().len(), 1);
}

#[test]
fn a_supervisor_is_not_signalled_by_a_number_left_in_the_lock_file() {
    let sandbox = Sandbox::new();
    let _terminals = sandbox.open();
    let pid = sandbox.pid();
    let mut bystander = Command::new("/bin/sleep").arg("600").spawn().unwrap();
    std::fs::write(lock_path(&sandbox.socket), bystander.id().to_string()).unwrap();
    let refused = kept::stop(&sandbox.socket).unwrap_err();
    assert!(refused.contains("neither was stopped"), "{refused}");
    let spared = bystander.try_wait().unwrap().is_none();
    std::fs::write(lock_path(&sandbox.socket), pid.to_string()).unwrap();
    bystander.kill().unwrap();
    bystander.wait().unwrap();
    assert!(spared && running(pid));
}

#[test]
fn a_terminal_an_older_version_holds_can_be_stopped_from_this_one() {
    let sandbox = Sandbox::new();
    let mut older = Older::start(&sandbox.socket, "one shell");
    kept::end(&sandbox.socket, &PaneId::from_external("pane_older")).unwrap();
    assert_eq!(kept::list(&sandbox.socket), Ok(vec![]));
    assert!(older.alive());

    // With nothing left in it, an update replaces it and has nothing to ask.
    assert_eq!(sandbox.open().status().kind, SupervisorKind::Daemon);
    assert!(!older.alive());
}

#[test]
fn an_older_supervisor_whose_list_cannot_be_read_is_left_alone() {
    let sandbox = Sandbox::new();
    let mut older = Older::start(&sandbox.socket, "nonsense");
    let terminals = sandbox.open();
    assert_eq!(terminals.status().kind, SupervisorKind::Window);
    let said = terminals.startup_notice().unwrap();
    assert!(said.contains("may still be running"), "{said}");
    assert!(older.alive());
}

// ------------------------------------------------------------------------ tervin attach

/// `tervin attach` in a terminal of its own, under a shell that reads the terminal's settings
/// before and after it.
struct Attached<'a> {
    terminal: TerminalRegistry,
    id: PaneId,
    said: Said,
    home: &'a Path,
}

impl<'a> Attached<'a> {
    fn to(sandbox: &'a Sandbox, pane: &PaneId) -> Self {
        let home = sandbox.home.path();
        let script =
            "stty -g > before; sh -c 'echo $$ > pid; exec \"$0\" attach \"$1\"' \"$0\" \"$1\"; \
                      code=$?; stty -g > after; echo \"left with $code\"; sleep 600";
        let said = Said::default();
        let id = PaneId::new();
        let terminal = TerminalRegistry::new();
        let mut config = PtyConfig::command(
            id.clone(),
            "/bin/sh",
            vec![
                "-c".into(),
                script.into(),
                tervin().display().to_string(),
                pane.as_str().trim_start_matches("pane_")[..12].to_string(),
            ],
            Some(home.display().to_string()),
        );
        // A pane tells its child which one it is, and this terminal is not one of Tervin's.
        config.env = vec![("TERVIN_PANE".into(), String::new())];
        terminal.spawn(config, said.sink()).unwrap();
        Self {
            terminal,
            id,
            said,
            home,
        }
    }

    fn type_in(&self, bytes: &[u8]) {
        self.terminal.write(&self.id, bytes).unwrap();
    }

    fn pid(&self) -> u32 {
        let pid = std::fs::read_to_string(self.home.join("pid")).unwrap();
        pid.trim().parse().unwrap()
    }

    /// Wait for it to end, hold the terminal to how it was, and give what was printed.
    fn ended(self, code: i32) -> String {
        let text = self.said.wait_for(&format!("left with {code}"));
        let read = |name| std::fs::read_to_string(self.home.join(name)).unwrap();
        assert_eq!(read("before"), read("after"), "{text}");
        for put_back in [
            "\x1b[?1000l",
            "\x1b[?2004l",
            "\x1b[?25h",
            "\x1b[0m",
            "\x1b[<99u",
            "\x1b[?5l",
        ] {
            assert!(text.contains(put_back), "{put_back:?} is not in {text:?}");
        }
        text
    }
}

#[test]
fn attach_shows_a_kept_terminal_and_leaving_it_puts_the_terminal_back_and_ends_nothing() {
    let sandbox = Sandbox::new();
    let terminals = sandbox.open();
    let (pane, said) = sandbox.shell(&terminals);
    terminals.write(&pane, b"echo from-the-window\n").unwrap();
    said.wait_for("\nfrom-the-window");

    let attached = Attached::to(&sandbox, &pane);
    attached.said.wait_for("from-the-window");
    // Full screen, which leaving has to leave as well.
    attached.type_in(b"printf '\\033[?1049hdrawn''-over'\r");
    attached.said.wait_for("drawn-over");
    attached.type_in(b"\x1cd");
    let text = attached.ended(0);
    assert!(text.contains("\x1b[?1049l"), "{text:?}");
    assert!(text.contains("which goes on"), "{text}");

    terminals.write(&pane, b"echo still''-here\n").unwrap();
    said.wait_for("still-here");
}

#[test]
fn attach_puts_the_terminal_back_when_it_is_ended_by_a_signal() {
    for signalled in [libc::SIGTERM, libc::SIGHUP, libc::SIGINT] {
        let sandbox = Sandbox::new();
        let terminals = sandbox.open();
        let (pane, _) = sandbox.shell(&terminals);
        let attached = Attached::to(&sandbox, &pane);
        attached.said.wait_for("ready> ");
        signal(attached.pid(), signalled);
        attached.ended(0);
        assert_eq!(kept::list(&sandbox.socket).unwrap().len(), 1);
    }
}

#[test]
fn attach_says_a_shell_ended_with_its_status_and_never_that_a_lost_one_did() {
    let sandbox = Sandbox::new();
    let terminals = sandbox.open();
    let (pane, _) = sandbox.shell(&terminals);
    let attached = Attached::to(&sandbox, &pane);
    attached.said.wait_for("ready> ");
    attached.type_in(b"exit 7\r");
    let text = attached.ended(0);
    assert!(text.contains("ended with status 7"), "{text}");

    let (pane, _) = sandbox.shell(&terminals);
    let attached = Attached::to(&sandbox, &pane);
    attached.said.wait_for("ready> ");
    signal(sandbox.pid(), libc::SIGKILL);
    let text = attached.ended(1);
    assert!(text.contains("cannot say whether"), "{text}");
    assert!(!text.contains("ended"), "{text}");
}

#[test]
fn attach_refuses_what_it_cannot_show_and_touches_no_terminal() {
    let sandbox = Sandbox::new();
    let terminals = sandbox.open();
    let (pane, _) = sandbox.shell(&terminals);
    let attach = |wanted: &str, inside: &str| {
        let output = Command::new(tervin())
            .args(["attach", wanted])
            .env("TERVIN_PANE", inside)
            .stdin(Stdio::null())
            .output()
            .unwrap();
        assert_eq!(output.status.code(), Some(1));
        assert!(output.stdout.is_empty());
        String::from_utf8(output.stderr).unwrap()
    };
    assert!(attach("nothing-like-it", "").contains("no terminal"));
    assert!(attach(pane.as_str(), "").contains("needs a terminal"));
}

#[test]
fn attach_does_not_run_where_tervin_would_record_what_the_other_terminal_prints() {
    let sandbox = Sandbox::new();
    let terminals = sandbox.open();
    let (kept, said) = sandbox.shell(&terminals);
    let line = format!("echo {SECRET}\n");
    terminals.write(&kept, line.as_bytes()).unwrap();
    said.wait_for(&format!("\n{SECRET}"));

    // A pane of Tervin's own, which has what Tervin gives every one.
    let (inside, said) = sandbox.shell(&terminals);
    let command = format!("{} attach {}\n", tervin().display(), kept.as_str());
    terminals.write(&inside, command.as_bytes()).unwrap();
    let text = said.wait_for("Run it in another terminal");
    assert!(!text.contains(SECRET), "{text}");
}

#[test]
fn attach_ends_on_a_signal_while_its_terminal_reads_nothing() {
    let sandbox = Sandbox::new();
    let terminals = sandbox.open();
    let (pane, _) = sandbox.shell(&terminals);

    // A terminal nobody reads: `openpty` here, and its other end left alone.
    let (mut ours, mut theirs) = (0, 0);
    let mut size = libc::winsize {
        ws_row: 24,
        ws_col: 80,
        ws_xpixel: 0,
        ws_ypixel: 0,
    };
    // SAFETY: fills two descriptors; the rest is optional or one live `winsize`.
    let opened = unsafe {
        libc::openpty(
            &raw mut ours,
            &raw mut theirs,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            &raw mut size,
        )
    };
    assert_eq!(opened, 0);
    // SAFETY: both were just opened and are owned here from now on.
    let (_ours, theirs) = unsafe { (OwnedFd::from_raw_fd(ours), OwnedFd::from_raw_fd(theirs)) };
    let settings = || {
        // SAFETY: fills one `termios`.
        let mut now: libc::termios = unsafe { std::mem::zeroed() };
        assert_eq!(
            unsafe { libc::tcgetattr(theirs.as_raw_fd(), &raw mut now) },
            0
        );
        (now.c_iflag, now.c_oflag, now.c_lflag, now.c_cflag)
    };
    let before = settings();
    let mut attached = Command::new(tervin())
        .args(["attach", pane.as_str()])
        .env("TERVIN_PANE", "")
        .stdin(theirs.try_clone().unwrap())
        .stdout(theirs.try_clone().unwrap())
        .spawn()
        .unwrap();
    until("it is attached", || settings() != before);
    // More than any terminal holds unread.
    terminals.write(&pane, b"yes | head -c 300000\n").unwrap();
    std::thread::sleep(Duration::from_secs(1));
    // More resizes than a pipe holds, and then the end.
    for _ in 0..100 {
        signal(attached.id(), libc::SIGWINCH);
    }
    signal(attached.id(), libc::SIGUSR1);
    let deadline = Instant::now() + PATIENCE;
    while matches!(attached.try_wait(), Ok(None)) && Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(20));
    }
    let ended = matches!(attached.try_wait(), Ok(Some(_)));
    let _ = attached.kill();
    let _ = attached.wait();
    assert!(ended, "it did not end");
    assert_eq!(settings(), before);
    assert_eq!(kept::list(&sandbox.socket).unwrap().len(), 1);
}
