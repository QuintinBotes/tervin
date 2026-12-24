//! Every way the pane supervisor can fail this window, stated and driven.
//!
//! 09.6, whose exit criterion is one test per failure mode and *"no path produces a pane
//! that looks live and is not"*. A daemon is a new way to fail: it can be missing when
//! Tervin starts, it can be a build that does not agree with this one, it can go away
//! while panes are running, and the connection to it can end while the daemon itself is
//! fine. Each of those has a defined behaviour and each of them is below, driven against
//! a real `tervin --tervin-daemon` process over a real Unix socket with real `/bin/sh`
//! children on real pseudo-terminals.
//!
//! The one that matters most is the third, and it is the reason the vocabulary in this
//! area had to grow. Tervin already had a way to say a pane stopped — `pane://exited`,
//! `markPaneExited`, the Disconnected strip — and all of it is about a *process
//! finishing*, with a status this process watched it finish with. A window that reused
//! any of it here would be inventing an observation: the connection ended, and the child
//! behind it may well still be running under a daemon nothing here can reach. So what is
//! asserted is not that an event fired but what the window ended up *recording* about
//! each pane, because that record is what every surface reads.
//!
//! Nothing here touches the user's own daemon. Every socket is under a throwaway
//! directory in the temp directory, every daemon started is this process's own child and
//! is killed on the way out, and `HOME` is overridden so no real profile is written to.

mod throwaway_home;

use std::io::{Read, Write};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};
use terminal_core::daemon::{encode_control, ControlMessage, PROTOCOL_VERSION};
use terminal_core::{Disconnect, PtyConfig, PtyEvent};
use tervin_app::state::{AppState, PaneState, SupervisorKind, Terminals};
use tervin_core::{PaneId, SessionId};

/// How long anything here waits for something to become true.
///
/// Every wait is on a process start, a fork, a `printf`, or a socket noticing that the
/// process at the other end has gone — milliseconds on a machine that is not thrashing.
/// Twenty seconds is the same patience `DaemonClient` gives a spawn and for the same
/// reason: past it something is wrong rather than slow, and a loaded machine should not
/// produce a red suite for being busy.
const PATIENCE: Duration = Duration::from_secs(20);

/// How often a wait looks again.
const POLL: Duration = Duration::from_millis(25);

/// `HOME` is process-wide, and `AppState` opens a database under it.
///
/// A poisoned lock only means an earlier test panicked while holding it; every test here
/// sets `HOME` before it builds anything that reads it, so there is no state to have
/// been corrupted.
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
/// already about half of that before anything is put in it.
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
        // The `HOME` the tests that set one make in here; nothing for the ones that do not.
        throwaway_home::remove_socket_dir(&self.0.join("h"));
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// A real daemon process on a socket a test chose.
///
/// The socket is an argument rather than something this owns, because two of the tests
/// below start a *second* daemon on the same path after killing the first — which is
/// what a person does when they notice their supervisor has gone.
struct Daemon {
    socket: PathBuf,
    log: PathBuf,
    child: Child,
}

impl Daemon {
    fn start(socket: &Path, home: &Path) -> Self {
        let log = socket.with_extension("log");
        let stderr = std::fs::File::create(&log).expect("could not open the daemon's log");

        let child = Command::new(tervin())
            .arg("--tervin-daemon")
            .arg(socket)
            .env("HOME", home)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(stderr)
            .spawn()
            .expect("could not start the daemon binary");

        let daemon = Self {
            socket: socket.to_path_buf(),
            log,
            child,
        };
        daemon.wait_until_listening();
        daemon
    }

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

    /// End this daemon the way a crash or an `OOM` kill would, and wait for it to go.
    ///
    /// `SIGKILL` rather than the `SIGTERM` `tervin daemon stop` sends, because a clean
    /// shutdown is the case the window is *least* likely to be caught out by: it hangs up
    /// on its clients on the way down. What has to be survived is the daemon vanishing
    /// with no warning at all, which is the one that leaves the socket open until the
    /// kernel closes it.
    fn kill(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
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
        // Killed whatever the test did. A daemon left running would hold a pty and a
        // scratch directory for the rest of the suite, and a suite that depends on the
        // code under test to clean up after it reports a hang where it owes a failure.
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

    /// Wait for the pane to have said `marker`, or fail naming everything it did say.
    fn wait_for(&self, marker: &str) -> String {
        let deadline = Instant::now() + PATIENCE;
        loop {
            let text = self.text();
            if text.contains(marker) {
                return text;
            }
            if Instant::now() >= deadline {
                panic!("the pane never said `{marker}`; it said: {text}");
            }
            std::thread::sleep(POLL);
        }
    }
}

/// Application state with a chosen supervisor, under a throwaway profile.
///
/// The real `AppState`, which is what makes the assertions below about the window's own
/// record rather than about a stand-in for it: this is the map `pty_spawn` writes to and
/// every surface reads.
fn window(home: &Path, terminals: Terminals) -> Arc<AppState> {
    std::env::set_var("HOME", home);
    AppState::with_terminals(terminals).expect("could not open application state")
}

/// Open a pane through `state`'s supervisor and record it the way `pty_spawn` does.
///
/// The two halves are what `pty_spawn` does either side of its own bookkeeping: a
/// `PaneState` in the map, and a session in whoever owns the pseudo-terminals. Written
/// out here because `pty_spawn` is a Tauri command and needs a window; what it is
/// standing in for is only the precondition, and everything asserted afterwards is the
/// shipped path.
fn open_pane(state: &Arc<AppState>, pane_id: &PaneId, script: &str) -> Output {
    let cwd = state.project_root().display().to_string();
    state.panes.write().insert(
        pane_id.clone(),
        PaneState {
            builder: block_engine::BlockBuilder::new(
                pane_id.clone(),
                SessionId::new(),
                cwd.clone(),
                state.spill_dir.clone(),
            ),
            thread_id: None,
            title: None,
            exited: false,
            supervisor_lost: None,
            window: "main".to_string(),
        },
    );

    let output = Output::default();
    state
        .terminals
        .spawn(
            PtyConfig::command(
                pane_id.clone(),
                "/bin/sh",
                vec!["-c".to_string(), script.to_string()],
                Some(cwd),
            ),
            output.sink(),
        )
        .expect("the supervisor could not open a pane");
    output
}

/// What the window recorded about a pane, as every surface would read it.
fn recorded_loss(state: &Arc<AppState>, pane_id: &PaneId) -> Option<String> {
    state
        .panes
        .read()
        .get(pane_id)
        .and_then(|pane| pane.supervisor_lost.clone())
}

fn wait_until(what: &str, mut ready: impl FnMut() -> bool) {
    let deadline = Instant::now() + PATIENCE;
    while Instant::now() < deadline {
        if ready() {
            return;
        }
        std::thread::sleep(POLL);
    }
    panic!("{what} did not happen within {PATIENCE:?}");
}

// ------------------------------------------------------- 1. absent when Tervin starts

#[test]
fn a_window_that_finds_no_daemon_opens_panes_itself_and_says_they_end_with_it() {
    let _guard = one_at_a_time();
    let dir = Scratch::new("tervin-fm1-");
    let socket = dir.path().join("daemon.sock");

    let terminals = Terminals::connect(&socket);
    let status = terminals.status();

    // Falling back rather than failing. `09-daemon.md` allows either answer to a daemon
    // that is absent — spawn one, or run in-process and say so — and this build takes the
    // second; what it may not do is either of them silently.
    assert_eq!(status.kind, SupervisorKind::Window);
    let reason = status
        .reason
        .expect("a window supervisor carries its reason");
    assert!(
        reason.contains(&socket.display().to_string()),
        "the reason should name the socket that was tried, and said: {reason}"
    );
    assert!(
        reason.contains("panes end when this window does"),
        "the reason should say what owning the panes here costs, and said: {reason}"
    );

    // And nothing is put on the rail for it. This is the state every terminal before
    // tmux is in permanently, it is what Settings states without interrupting anyone,
    // and a notice on every launch is how a user learns to dismiss notices unread.
    assert!(
        terminals.startup_notice().is_none(),
        "the ordinary fallback should not interrupt a launch: {:?}",
        terminals.startup_notice()
    );

    // The half that makes the fallback a fallback rather than a failure: this window
    // opens a real pane on a real pseudo-terminal and it works.
    let output = Output::default();
    let pane_id = PaneId::new();
    terminals
        .spawn(
            PtyConfig::command(
                pane_id.clone(),
                "/bin/sh",
                vec!["-c".to_string(), "printf 'no-daemon-needed\\n'".to_string()],
                Some(dir.path().display().to_string()),
            ),
            output.sink(),
        )
        .expect("a window with no daemon could not open a pane of its own");
    output.wait_for("no-daemon-needed");

    let _ = terminals.close(&pane_id);
}

// ------------------------------------------------------------------- 2. version skew

#[test]
fn a_daemon_speaking_another_protocol_is_refused_by_name_and_said_at_startup() {
    let _guard = one_at_a_time();
    let dir = Scratch::new("tervin-fm2-");
    let socket = dir.path().join("daemon.sock");

    // A real peer on a real socket speaking the real protocol, and disagreeing about one
    // number. Not a mock of the thing under test — the thing under test is this build's
    // refusal — and written with `encode_control` so it cannot drift from the wire the
    // daemon actually speaks.
    let listener = UnixListener::bind(&socket).expect("could not bind the stand-in daemon");
    let ahead = PROTOCOL_VERSION + 1;
    let peer = std::thread::spawn(move || {
        let Ok((mut stream, _)) = listener.accept() else {
            return;
        };
        let mut wire = Vec::new();
        encode_control(&ControlMessage::Hello { protocol: ahead }, &mut wire)
            .expect("could not encode a hello");
        let _ = stream.write_all(&wire);
        let _ = stream.flush();
        // Held open, so the refusal below is about the version and not about a socket
        // that closed underneath it.
        std::thread::sleep(Duration::from_millis(500));
    });

    let terminals = Terminals::connect(&socket);
    let status = terminals.status();

    // Refused and explained, never guessed at: a client that kept talking to a daemon
    // whose frames it misreads is the direct route to a pane that looks live and is not.
    assert_eq!(status.kind, SupervisorKind::Window);
    let reason = status
        .reason
        .expect("a window supervisor carries its reason");
    assert!(
        reason.contains(&ahead.to_string()) && reason.contains(&PROTOCOL_VERSION.to_string()),
        "the refusal should name both protocol versions, and said: {reason}"
    );
    // The part that decides what somebody does next, and the part it would be dishonest
    // to leave out: the incumbent is not stopped to make room, because it is the one
    // holding their running processes.
    assert!(
        reason.contains("tervin daemon stop"),
        "the refusal should say how to stop the incumbent, and said: {reason}"
    );
    assert!(
        reason.contains("end with it"),
        "the refusal should say what stopping the incumbent costs, and said: {reason}"
    );

    // And unlike a daemon that was simply absent, this one is announced. A daemon that
    // answered is one the user started and is holding processes for them; Tervin
    // declining to use it is a surprise, and a surprise only Settings knows about is one
    // they find out about by losing a build on quit.
    let notice = terminals
        .startup_notice()
        .expect("a daemon that answered and could not be used should be said at startup");
    assert_eq!(
        notice, reason,
        "the notice and the Settings row should be the same sentence"
    );

    let _ = peer.join();
}

// ------------------------------------------- 3. killed while panes are live: the event

#[test]
fn no_pane_looks_live_after_its_supervisor_goes() {
    let _guard = one_at_a_time();
    let dir = Scratch::new("tervin-fm3-");
    let home = dir.path().join("h");
    std::fs::create_dir_all(&home).expect("could not create the window's home");
    let socket = dir.path().join("d.sock");

    let mut daemon = Daemon::start(&socket, &home);
    let terminals = Terminals::connect(&socket);
    assert_eq!(
        terminals.status().kind,
        SupervisorKind::Daemon,
        "the daemon was listening but was not used: {:?}; it said: {}",
        terminals.status().reason,
        daemon.said()
    );

    let state = window(&home, terminals);

    // Two panes, because the claim is about *every* pane a lost connection was carrying.
    // A window that marked the one it happened to be looking at would leave the other
    // showing a cursor over output nothing is adding to.
    let first = PaneId::new();
    let second = PaneId::new();
    let watching = open_pane(&state, &first, "printf 'first-is-running\\n'; sleep 600");
    let building = open_pane(&state, &second, "printf 'second-is-running\\n'; sleep 600");
    watching.wait_for("first-is-running");
    building.wait_for("second-is-running");

    // The window is told, and it is told by the same mechanism that ships: the client's
    // reader thread notices, and `AppState` records it. Registered the way `run` does.
    let noted = Arc::clone(&state);
    let seen: Arc<Mutex<Option<Disconnect>>> = Arc::new(Mutex::new(None));
    let recording = Arc::clone(&seen);
    state
        .terminals
        .watch_disconnect(Arc::new(move |lost: Disconnect| {
            // First, because the wait below ends on the record the next line writes.
            *recording.lock().unwrap_or_else(|e| e.into_inner()) = Some(lost.clone());
            noted.note_supervisor_lost(&lost);
        }));

    daemon.kill();

    // The claim, read out of the window's own record rather than off an event. This map
    // is what `pty_write`, the pane's strip, the broadcast count and the tab all read.
    wait_until(
        "both panes were marked as having lost their supervisor",
        || recorded_loss(&state, &first).is_some() && recorded_loss(&state, &second).is_some(),
    );

    let reason = recorded_loss(&state, &first).unwrap_or_default();
    assert_eq!(
        recorded_loss(&state, &second),
        Some(reason.clone()),
        "both panes lost the same connection and should carry the same account of it"
    );
    assert!(
        !reason.is_empty(),
        "a pane that lost its supervisor must say why, and said nothing"
    );
    // Never worded as an ending. Nothing observed either child exit — they may still be
    // running, and a window that said otherwise would have invented the observation.
    let forbidden = ["exited", "exit status", "finished"];
    for word in forbidden {
        assert!(
            !reason.contains(word),
            "a lost connection must not be reported as an exit, and said: {reason}"
        );
    }

    // The panes the window was told about are exactly the panes it had open. A window
    // told about fewer would leave one looking live; told about more, it would be
    // marking panes nothing happened to.
    let lost = seen
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone()
        .expect("the window was never told the connection ended");
    let mut told: Vec<String> = lost.panes.iter().map(|pane| pane.to_string()).collect();
    let mut opened = vec![first.to_string(), second.to_string()];
    told.sort();
    opened.sort();
    assert_eq!(
        told, opened,
        "the window should be told about every pane the connection was carrying"
    );

    // And input stops going anywhere. This is what the pane's own write gate is built on:
    // a supervisor that has gone cannot be written to, and a call that answered `Ok` here
    // would have the window swallowing keystrokes for a shell it cannot reach.
    let err = state
        .terminals
        .write(&first, b"x")
        .expect_err("a pane whose supervisor has gone still accepted input");
    assert!(
        err.to_string().contains("connection"),
        "a refused write should say the connection went, and said: {err}"
    );
}

#[test]
fn a_supervisor_that_went_before_anyone_was_watching_is_still_reported() {
    let _guard = one_at_a_time();
    let dir = Scratch::new("tervin-fm5-");
    let home = dir.path().join("h");
    std::fs::create_dir_all(&home).expect("could not create the window's home");
    let socket = dir.path().join("d.sock");

    // The gap between the two lines in `run`: `Terminals::connect` happens before Tauri
    // exists, and the watcher can only be registered once there is a window to tell. A
    // daemon that goes inside that window would, with a plain subscription, be a
    // disconnection nobody ever hears about — and every pane it was holding would sit
    // there looking live for the rest of the session. This is a real span of time on a
    // cold launch, not a theoretical one: the database is opened in it.
    let mut daemon = Daemon::start(&socket, &home);
    let terminals = Terminals::connect(&socket);
    let state = window(&home, terminals);

    let pane_id = PaneId::new();
    let output = open_pane(
        &state,
        &pane_id,
        "printf 'open-before-the-gap\\n'; sleep 600",
    );
    output.wait_for("open-before-the-gap");

    daemon.kill();
    wait_until("the connection ended", || {
        state.terminals.status().lost.is_some()
    });

    // Only now, with the connection already gone.
    let noted = Arc::clone(&state);
    state
        .terminals
        .watch_disconnect(Arc::new(move |lost: Disconnect| {
            noted.note_supervisor_lost(&lost);
        }));

    wait_until("the pane was marked despite the late subscription", || {
        recorded_loss(&state, &pane_id).is_some()
    });
}

// ---------------------------------------- 4. unreachable mid-session: what is offered

#[test]
fn a_window_that_lost_its_supervisor_asks_a_live_one_rather_than_a_dead_connection() {
    let _guard = one_at_a_time();
    let dir = Scratch::new("tervin-fm4-");
    let home = dir.path().join("h");
    std::fs::create_dir_all(&home).expect("could not create the window's home");
    let socket = dir.path().join("d.sock");

    let mut first_daemon = Daemon::start(&socket, &home);
    let terminals = Terminals::connect(&socket);
    assert_eq!(
        terminals.status().kind,
        SupervisorKind::Daemon,
        "the daemon was listening but was not used; it said: {}",
        first_daemon.said()
    );
    let state = window(&home, terminals);

    let pane_id = PaneId::new();
    let output = open_pane(&state, &pane_id, "printf 'held-by-the-first\\n'; sleep 600");
    output.wait_for("held-by-the-first");

    first_daemon.kill();
    wait_until("the window noticed the connection end", || {
        state.terminals.status().lost.is_some()
    });

    // Settings stops claiming a working connection at the same moment. A row that still
    // showed only the socket would be the one surface saying everything is fine while
    // every pane says otherwise.
    let status = state.terminals.status();
    assert_eq!(
        status.kind,
        SupervisorKind::Daemon,
        "a daemon still owns those panes; the window has lost sight of it, which is a \
         different fact from owning them itself"
    );
    assert!(status.lost.is_some());

    // What a person does next: start a supervisor again. This one has never heard of the
    // pane — it is a new process, and the session died with the one that held it.
    let second_daemon = Daemon::start(&socket, &home);

    // The offer the pane makes. What is asserted is *whose* answer comes back: a window
    // that gave up on its dead connection would answer out of its own client and say the
    // connection ended, which is a fact about this process. What the user needs is the
    // supervisor's own account, and getting one means this window went and found a live
    // supervisor to ask.
    let err = state
        .terminals
        .attach(
            &pane_id,
            None,
            Arc::new(|_| {}),
            Box::new(|_| panic!("a daemon that never had this pane announced a replay")),
        )
        .expect_err("a fresh daemon handed back a pane it has never heard of");
    let said = err.to_string();
    assert!(
        said.contains(pane_id.as_str()),
        "the refusal should be the supervisor's own, naming the pane it was asked for, \
         and said: {said}; the daemon's log has: {}",
        second_daemon.said()
    );

    // And the window is not broken for the rest of its life by one daemon going. A new
    // pane opens through the daemon that is listening now.
    let fresh = PaneId::new();
    let after = open_pane(&state, &fresh, "printf 'held-by-the-second\\n'; sleep 600");
    after.wait_for("held-by-the-second");
    assert_eq!(
        state.terminals.status().lost,
        None,
        "the window reconnected but still reports the connection it replaced as lost"
    );

    let _ = state.terminals.close(&fresh);
}
