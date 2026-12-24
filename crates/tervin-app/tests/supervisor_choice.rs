//! Which process owns the panes, and what it hands them.
//!
//! 09.7. `AppState::terminals` is no longer a registry; it is a choice between one and a
//! daemon, made once at launch. Two things follow from that, and both are asserted here
//! against the real thing — a real `tervin --tervin-daemon` process, over a real Unix
//! socket, with a real `/bin/sh` on a real pty.
//!
//! The first is the one that is easy to get wrong invisibly. `CommandBuilder::new`
//! snapshots the environment of whichever process calls it, and once the PTY is opened in
//! a daemon that process is no longer the app: it is something started by an earlier
//! login, possibly days ago. A pane would then get that login's `PATH`, its
//! `SSH_AUTH_SOCK`, its virtualenv — and nothing would look wrong until a build failed
//! for a reason nobody could see. So the app states its environment explicitly, and the
//! test that says so runs the daemon with a *different* environment on purpose: the same
//! variable set to different values on each side, and a third the daemon has never heard
//! of.
//!
//! The second is that the choice is visible. A window that ended up owning its own panes
//! has to say why, because "in-process" alone reads the same for a Tervin that never
//! looked for a daemon and one that found a daemon it could not speak to.
//!
//! Nothing here touches the user's own daemon: every socket is under a throwaway
//! directory in the temp directory, and every daemon started is this process's own child
//! and is killed on the way out.

use std::io::Read;
use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};
use terminal_core::{PtyConfig, PtyEvent};
use tervin_app::state::{daemon_socket, SupervisorKind, Terminals};
use tervin_core::PaneId;

/// How long anything here waits for something to become true.
///
/// Every wait is on a process start, a fork, or a `printf` — milliseconds on a machine
/// that is not thrashing. Twenty seconds is the same patience `DaemonClient` gives a
/// spawn and for the same reason: past it something is wrong rather than slow, and a
/// loaded machine should not produce a red suite for being busy.
const PATIENCE: Duration = Duration::from_secs(20);

/// How often a wait looks again.
const POLL: Duration = Duration::from_millis(25);

/// `HOME`, `TERM` and the probe variables are process-wide.
///
/// A poisoned lock only means an earlier test panicked while holding it; every test here
/// sets the variables it reads before it reads them, so there is no state to have been
/// corrupted.
fn one_at_a_time() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

fn tervin() -> PathBuf {
    PathBuf::from(env!("CARGO_BIN_EXE_tervin"))
}

/// A short throwaway directory, removed however the test ends.
///
/// Short on purpose: a Unix socket path is capped at 103 bytes, and `$TMPDIR` on macOS is
/// already about half of that before anything is put in it. Eight hex digits are enough
/// that two runs of this suite cannot collide and few enough to leave room for the socket.
///
/// Removed from `Drop` rather than at the end of each test, because a failing assertion
/// unwinds past the end of the test and every directory it made would survive the run.
struct Scratch(PathBuf);

impl Scratch {
    fn new(prefix: &str) -> Self {
        let id = uuid::Uuid::new_v4().simple().to_string();
        let dir = std::env::temp_dir().join(format!("{prefix}{}", &id[..8]));
        std::fs::create_dir_all(&dir).expect("could not create a scratch directory");
        Self(dir)
    }

    fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// A real daemon process, and the socket it serves on.
///
/// Started with an environment deliberately unlike this process's, which is the whole
/// point: a pane it opens must not carry any of it.
struct Daemon {
    socket: PathBuf,
    home: PathBuf,
    log: PathBuf,
    child: Child,
    /// Dropped last, so the directory goes after the process holding things in it.
    _dir: Scratch,
}

impl Daemon {
    fn start() -> Self {
        let dir = Scratch::new("tervin-sup-");
        let socket = dir.path().join("daemon.sock");
        let home = dir.path().join("dh");
        std::fs::create_dir_all(&home).expect("could not create the daemon's home");
        let log = dir.path().join("daemon.log");
        let stderr = std::fs::File::create(&log).expect("could not open the daemon's log");

        let child = Command::new(tervin())
            .arg("--tervin-daemon")
            .arg(&socket)
            // The daemon's own environment. Every one of these is a variable the app has
            // too, with a different value, or one the app has and this must not.
            .env("HOME", &home)
            .env("TERVIN_SUPERVISOR_PROBE", "daemon")
            .env("TERM", "dumb")
            // Removed rather than left inherited, and this is what sharpens the two
            // claims below. `PtySession::spawn` strips the agent markers and the package
            // manager's variables from its *own* environment; taking them out here means
            // that strip finds nothing, so if either reaches the child it can only have
            // come from what the app sent.
            .env_remove("TERVIN_SUPERVISOR_APP_ONLY")
            .env_remove("CLAUDECODE")
            .env_remove("npm_config_tervin_probe")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(stderr)
            .spawn()
            .expect("could not start the daemon binary");

        let daemon = Self {
            socket,
            home,
            log,
            child,
            _dir: dir,
        };
        daemon.wait_until_listening();
        daemon
    }

    /// Block until the socket accepts a connection, or say what the daemon wrote instead.
    fn wait_until_listening(&self) {
        let deadline = Instant::now() + PATIENCE;
        while Instant::now() < deadline {
            if UnixStream::connect(&self.socket).is_ok() {
                return;
            }
            std::thread::sleep(POLL);
        }
        panic!(
            "the daemon never answered on {}; it said: {}",
            self.socket.display(),
            self.said()
        );
    }

    /// Whatever the daemon wrote to its log, for a failure that has to name a cause.
    fn said(&self) -> String {
        let mut text = String::new();
        match std::fs::File::open(&self.log) {
            Ok(mut file) => {
                let _ = file.read_to_string(&mut text);
            }
            Err(e) => text = format!("(its log could not be read: {e})"),
        }
        if text.trim().is_empty() {
            text = "(nothing)".to_string();
        }
        text
    }
}

impl Drop for Daemon {
    fn drop(&mut self) {
        // Killed rather than asked, and killed whatever the test did. A daemon left
        // running would hold a pty and a scratch directory for the rest of the suite,
        // and a suite that depends on the code under test to clean up after it reports a
        // hang where it owes a failure. The directory goes with `_dir`, after this.
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// Everything a pane has said since it opened.
#[derive(Clone, Default)]
struct Output(Arc<Mutex<Vec<u8>>>);

impl Output {
    fn sink(&self) -> Arc<dyn Fn(PtyEvent) + Send + Sync> {
        let seen = Arc::clone(&self.0);
        Arc::new(move |event| {
            if let PtyEvent::Chunk(chunk) = event {
                seen.lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .extend_from_slice(&chunk.bytes);
            }
        })
    }

    fn text(&self) -> String {
        String::from_utf8_lossy(&self.0.lock().unwrap_or_else(|e| e.into_inner())).into_owned()
    }

    /// Wait for the pane to have said `marker`, or return everything it did say.
    fn wait_for(&self, marker: &str) -> String {
        let deadline = Instant::now() + PATIENCE;
        loop {
            let text = self.text();
            if text.contains(marker) || Instant::now() >= deadline {
                return text;
            }
            std::thread::sleep(POLL);
        }
    }
}

/// One line naming every variable this test has an opinion about.
///
/// Bracketed so an unset variable is an empty pair of brackets rather than a missing
/// field — the difference between "the child saw nothing" and "the child saw a space".
const REPORT_THE_ENVIRONMENT: &str = "printf 'PROBE=[%s] ONLY=[%s] HOME=[%s] TERM=[%s] AGENT=[%s] NPM=[%s]\\n' \"$TERVIN_SUPERVISOR_PROBE\" \"$TERVIN_SUPERVISOR_APP_ONLY\" \"$HOME\" \"$TERM\" \"$CLAUDECODE\" \"$npm_config_tervin_probe\"";

#[test]
fn a_pane_opened_through_the_daemon_inherits_the_apps_environment_not_the_daemons() {
    let _guard = one_at_a_time();

    let daemon = Daemon::start();
    let app_home = Scratch::new("tervin-ah-");
    // A value nothing but this run could produce, so finding it in the child is proof it
    // travelled rather than proof something else happened to be set.
    let token = uuid::Uuid::new_v4().simple().to_string();

    // The app's environment, which is this process's. Each of these disagrees with the
    // daemon's on purpose, and `HOME` disagrees by pointing at a different real directory.
    std::env::set_var("HOME", app_home.path());
    std::env::set_var("TERVIN_SUPERVISOR_PROBE", "app");
    std::env::set_var("TERVIN_SUPERVISOR_APP_ONLY", &token);
    std::env::set_var("TERM", "vt52");
    std::env::set_var("CLAUDECODE", "1");
    std::env::set_var("npm_config_tervin_probe", "1");

    let terminals = Terminals::connect(&daemon.socket);
    assert_eq!(
        terminals.status().kind,
        SupervisorKind::Daemon,
        "the daemon was listening but was not used: {:?}; it said: {}",
        terminals.status().reason,
        daemon.said()
    );

    let pane_id = PaneId::new();
    let output = Output::default();
    terminals
        .spawn(
            PtyConfig::command(
                pane_id.clone(),
                "/bin/sh",
                vec!["-c".to_string(), REPORT_THE_ENVIRONMENT.to_string()],
                Some(app_home.path().display().to_string()),
            ),
            output.sink(),
        )
        .expect("the daemon could not open a pane");

    let said = output.wait_for("PROBE=[");

    // The claim. The same variable is set on both sides and the app's value is the one
    // the child has; a pane that had inherited the daemon's would say `daemon` here, and
    // would have said it just as quietly for `PATH`.
    assert!(
        said.contains("PROBE=[app]"),
        "the pane should carry the app's value for a variable both processes set, and said: {said}"
    );
    // And a variable the daemon has never heard of arrives at all, which is the half the
    // one above cannot show: an override could be explained by the daemon happening to
    // have the same value.
    assert!(
        said.contains(&format!("ONLY=[{token}]")),
        "a variable only the app has should reach the pane, and it said: {said}"
    );
    // `HOME` is the one a user would notice: two real directories, and the pane is in the
    // app's. This is the failure that would otherwise put a shell's history, its rc files
    // and its ssh keys in whatever home started the daemon.
    assert!(
        said.contains(&format!("HOME=[{}]", app_home.path().display())),
        "the pane should be in the app's home rather than the daemon's ({}), and said: {said}",
        daemon.home.display()
    );

    // The other half of sending an environment explicitly: what must *not* be sent.
    //
    // The pane's own identity is the PTY layer's to set, and it sets it before the extra
    // pairs are applied — so a `TERM` copied out of this process would land on top of it
    // and tell the child it is a vt52.
    assert!(
        said.contains("TERM=[xterm-256color]"),
        "the pane's own terminal type should survive the app's, and it said: {said}"
    );
    // And the markers that say "you are inside an agent session", which the daemon was
    // started without: reaching the child at all means the app put them back.
    assert!(
        said.contains("AGENT=[]"),
        "a pane must not be told it is inside an agent session, and it said: {said}"
    );
    assert!(
        said.contains("NPM=[]"),
        "a pane must not be told it is inside `npm run`, and it said: {said}"
    );

    // Closing goes over the same socket, and a pane the daemon has forgotten is a pane
    // this side may no longer write to. Asserted because `close` is one of the four calls
    // the enum dispatches and the only one with nothing else in this file exercising it.
    terminals.close(&pane_id).expect("could not close the pane");
    let deadline = Instant::now() + PATIENCE;
    while terminals.write(&pane_id, b"x").is_ok() && Instant::now() < deadline {
        std::thread::sleep(POLL);
    }
    assert!(
        terminals.write(&pane_id, b"x").is_err(),
        "a closed pane should not still accept input"
    );
}

#[test]
fn a_window_that_found_no_daemon_says_which_socket_and_what_that_costs() {
    // No process, no lock: this is the path every ordinary launch takes today, and it
    // reads nothing process-wide.
    let dir = Scratch::new("tervin-no-");
    let socket = dir.path().join("daemon.sock");

    let terminals = Terminals::connect(&socket);
    let status = terminals.status();

    assert_eq!(status.kind, SupervisorKind::Window);
    // Nothing to point at, and saying otherwise would offer a socket to inspect that
    // never answered.
    assert!(status.socket.is_none());

    let reason = status
        .reason
        .expect("a window supervisor must carry its reason");
    // Which socket was looked at, because a user comparing this against `tervin daemon
    // status` has no other way to find out whether the two agree.
    assert!(
        reason.contains(&socket.display().to_string()),
        "the reason should name the socket that was tried, and said: {reason}"
    );
    // And what it costs, which is the part that changes what someone does next.
    assert!(
        reason.contains("panes end when this window does"),
        "the reason should say what owning the panes here costs, and said: {reason}"
    );
}

#[test]
fn the_app_looks_for_a_daemon_on_the_socket_the_daemon_command_serves() {
    let _guard = one_at_a_time();

    // The path is spelled twice — once in this library and once in the binary's own
    // `daemon` module, which the library cannot reach — so the two are compared rather
    // than trusted. A divergence here would not fail anything loudly: the app would look
    // on a socket nothing listens on and fall back for ever, reporting that no daemon is
    // running while one is.
    let home = Scratch::new("tervin-sp-");
    std::env::set_var("HOME", home.path());
    let expected = daemon_socket();

    let printed = Command::new(tervin())
        .args(["daemon", "status"])
        .env("HOME", home.path())
        .output()
        .expect("could not run `tervin daemon status`");
    let text = String::from_utf8_lossy(&printed.stdout);
    let named = text
        .lines()
        .find_map(|line| line.strip_prefix("socket"))
        .map(str::trim)
        .unwrap_or_else(|| panic!("`daemon status` named no socket; it said: {text}"));

    assert_eq!(
        Path::new(named),
        expected,
        "the app and `tervin daemon` must look on the same socket"
    );
}

#[test]
fn a_pane_left_in_the_daemon_is_taken_back_by_the_window_that_comes_after() {
    // 09.9, at the layer the app actually calls. Two `Terminals` in one process stand in
    // for two runs of Tervin: the first opens a pane and is dropped — which is what a
    // crash looks like from the daemon's side, since `DaemonClient` deliberately closes
    // nothing on the way out — and the second asks for the same pane by the id the
    // supervisor knows it by.
    let _guard = one_at_a_time();

    let daemon = Daemon::start();
    let app_home = Scratch::new("tervin-at-");
    std::env::set_var("HOME", app_home.path());
    let pane_id = PaneId::new();

    let first = Terminals::connect(&daemon.socket);
    assert_eq!(
        first.status().kind,
        SupervisorKind::Daemon,
        "the daemon was listening but was not used: {:?}; it said: {}",
        first.status().reason,
        daemon.said()
    );

    let opened = Output::default();
    first
        .spawn(
            PtyConfig::command(
                pane_id.clone(),
                "/bin/sh",
                // Raw and echoless, so what comes back out is evidence that `cat`
                // received it rather than evidence the line discipline saw it.
                vec![
                    "-c".to_string(),
                    "stty raw -echo 2>/dev/null; printf 'before-the-crash\\n'; cat".to_string(),
                ],
                Some(app_home.path().display().to_string()),
            ),
            opened.sink(),
        )
        .expect("the daemon could not open a pane");
    let said = opened.wait_for("before-the-crash");
    assert!(
        said.contains("before-the-crash"),
        "the pane never said anything to miss, and said: {said}"
    );

    drop(first);

    let second = Terminals::connect(&daemon.socket);
    let taken = Output::default();
    let boundary: Arc<Mutex<Option<usize>>> = Arc::new(Mutex::new(None));
    let at_boundary = Arc::clone(&boundary);
    let seen_so_far = taken.clone();
    let status = second
        .attach(
            &pane_id,
            None,
            taken.sink(),
            Box::new(move |_| {
                *at_boundary.lock().unwrap_or_else(|e| e.into_inner()) =
                    Some(seen_so_far.text().len());
            }),
        )
        .expect("the second window could not take the pane back");

    assert!(
        status.alive,
        "the daemon handed back a pane it says is not running"
    );

    // What the second window is shown before anything live: the output the first one was
    // looking at when it died. A pane that reattached to an empty screen is
    // indistinguishable from a build that has said nothing.
    let replayed = taken.wait_for("before-the-crash");
    assert!(
        replayed.contains("before-the-crash"),
        "the replay carried none of what the pane had already written, and had: {replayed}"
    );
    let deadline = Instant::now() + PATIENCE;
    while boundary.lock().unwrap_or_else(|e| e.into_inner()).is_none() && Instant::now() < deadline
    {
        std::thread::sleep(POLL);
    }
    let ended_at = boundary
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .expect("the daemon never said where the replay ended");

    // And the pane is live rather than a recording of one. This byte was never buffered
    // by anybody: it is written now, to a child the previous `Terminals` started.
    second
        .write(&pane_id, b"after-the-crash\n")
        .expect("could not write to the reattached pane");
    let echoed = taken.wait_for("after-the-crash");
    let after_at = echoed
        .find("after-the-crash")
        .unwrap_or_else(|| panic!("the reattached pane never echoed what was typed: {echoed}"));
    assert!(
        after_at >= ended_at,
        "output produced after the attach arrived inside the replay, at byte {after_at} of \
         a replay that ended at {ended_at}"
    );

    second.close(&pane_id).expect("could not close the pane");
}

#[test]
fn a_window_that_owns_its_own_panes_refuses_an_attach_and_says_why() {
    // The in-process arm has no answer to this and must not pretend to one. A window
    // that owns its own pseudo-terminals has none left from the window before it, and
    // the refusal has to carry the reason that supervisor is the one in force — the same
    // sentence Settings shows — because "could not reattach" alone reads like a fault
    // rather than like the ordinary state of a Tervin with no daemon.
    let terminals =
        Terminals::in_process("No daemon was asked for; panes end when this window does.");
    let pane_id = PaneId::from("pane_from_a_window_that_has_gone");

    let err = terminals
        .attach(
            &pane_id,
            None,
            Arc::new(|_| {}),
            Box::new(|_| panic!("a window that owns its panes announced a replay boundary")),
        )
        .expect_err("a window with no daemon reported that it had taken a pane back");

    let said = err.to_string();
    assert!(
        said.contains(pane_id.as_str()),
        "the refusal should name the pane it is about, and said: {said}"
    );
    assert!(
        said.contains("panes end when this window does"),
        "the refusal should carry the reason this supervisor is the one in force, and \
         said: {said}"
    );
}
