//! The daemon as a *process*: one per socket, replacing what a dead one left behind,
//! refusing a build it cannot talk to, outliving whatever started it, and ending in one
//! of the ways it is allowed to end.
//!
//! Everything here drives the real `tervin` binary — `env!("CARGO_BIN_EXE_tervin")`,
//! the same executable a user runs — over real Unix sockets, with real signals. There
//! is nothing to mock: the claims are all about what happens to an operating-system
//! process, and a fake process would be a fake answer.
//!
//! Each test gets a throwaway `HOME`, and the socket path comes out of the binary's own
//! `daemon status` rather than being recomputed here. That matters: under a temporary
//! home the data directory is long enough that `paths::socket_dir` moves the socket out
//! of `run/` and into a hashed directory under the temp directory, and a test that
//! guessed the path would quietly test a path nothing uses.

mod throwaway_home;

use std::io::Write;
use std::os::unix::net::{UnixListener, UnixStream};
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use terminal_core::daemon::server::{lock_path, running_daemon_pid};
use terminal_core::daemon::{encode_control, ControlMessage, DaemonClient, PROTOCOL_VERSION};
use terminal_core::{PtyConfig, PtyEvent, ShellSignal};
use tervin_core::PaneId;

/// How long any of these tests will wait for something to become true.
///
/// Every wait here is on a process start or a signal being delivered, both of which are
/// milliseconds on a machine that is not thrashing. Five seconds is the same patience
/// the daemon's own handshake uses and is generous enough that a loaded CI box does not
/// produce a red suite for being busy.
const PATIENCE: Duration = Duration::from_secs(5);

/// How often a wait looks again.
const POLL: Duration = Duration::from_millis(25);

/// Long enough for a `SIGKILL` to have taken effect if it was going to.
///
/// A signal that will kill a process kills it before the sender's next scheduling
/// slice; this is two orders of magnitude more than that, so "still answering after
/// this" is a real observation and not a race the test happened to win.
const AFTER_A_KILL: Duration = Duration::from_millis(300);

fn tervin() -> PathBuf {
    PathBuf::from(env!("CARGO_BIN_EXE_tervin"))
}

/// How long a test with an idle timeout in it waits before believing a daemon stayed.
///
/// Two and a half times [`SHORT_IDLE`], so a daemon that ignored what was holding it
/// would have gone twice over by the time this is read. Any less and "it is still here"
/// would be a claim about the scheduler.
const WELL_PAST_IDLE: Duration = Duration::from_millis(5_000);

/// The idle timeout the lifetime tests run a daemon with.
///
/// Two seconds: long enough that connecting a client and opening a pane cannot lose a
/// race against it, short enough that a test asserting a daemon outlived it costs five
/// seconds rather than fifteen minutes. The default is five minutes, which is why the
/// timeout is configurable at all — see `--idle-timeout` in `daemon.rs`.
const SHORT_IDLE: &str = "2s";

/// A throwaway home and the socket the binary computes under it.
struct Sandbox {
    home: PathBuf,
    socket: PathBuf,
    /// Every daemon this sandbox started, so cleanup never depends on the code under
    /// test working. A `stop` that quietly did nothing is exactly what a broken build
    /// produces, and a suite that then blocks forever on `wait` reports a hang where it
    /// owes a failure.
    started: Mutex<Vec<Child>>,
    /// Daemons that are not this process's children, because detaching is the point.
    /// Only a pid to signal; there is nothing to reap.
    detached: Mutex<Vec<u32>>,
}

impl Sandbox {
    fn new() -> Self {
        let home = std::env::temp_dir().join(format!("tervin-daemon-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&home).expect("could not create a throwaway home");
        let socket = ask_for_the_socket_path(&home);
        std::fs::create_dir_all(socket.parent().expect("a socket always has a directory"))
            .expect("could not create the socket directory");
        Self {
            home,
            socket,
            started: Mutex::new(Vec::new()),
            detached: Mutex::new(Vec::new()),
        }
    }

    /// Take responsibility for a daemon this process did not fork.
    fn adopt(&self, pid: u32) {
        self.detached
            .lock()
            .expect("the sandbox's own list was poisoned")
            .push(pid);
    }

    /// The binary, pointed at this sandbox rather than at the developer's own Tervin.
    fn tervin(&self) -> Command {
        let mut command = Command::new(tervin());
        self.point_here(&mut command);
        command
    }

    /// The same, run by a shell that has cleared the umask first.
    ///
    /// For the one test that reads mode bits back. Anything a process does not set
    /// explicitly comes out as `0666 & ~umask`, so under the usual 022 a file the code
    /// narrowed to 0600 and one it never narrowed at all are told apart — but under a
    /// umask of 077 they are not, and a green run on such a machine would be about the
    /// machine. Cleared in a shell rather than by calling `umask(2)` here, because the
    /// umask belongs to the whole process and every other test in this file runs
    /// alongside that one. `$0` carries the binary and `$@` the arguments, so no path
    /// has to survive quoting.
    fn tervin_under_a_cleared_umask(&self) -> Command {
        let mut command = Command::new("/bin/sh");
        command
            .arg("-c")
            .arg("umask 0; exec \"$0\" \"$@\"")
            .arg(tervin());
        self.point_here(&mut command);
        command
    }

    fn point_here(&self, command: &mut Command) {
        command.env("HOME", &self.home);
        // `dirs` prefers the XDG variables over `$HOME` on Linux, and a socket under
        // the real data directory would be the developer's actual daemon. Removed
        // rather than overridden so the platform's own default applies inside the
        // throwaway home.
        command.env_remove("XDG_DATA_HOME");
        command.env_remove("XDG_CONFIG_HOME");
    }

    /// Start a daemon by running the binary in its serving mode, wait until it answers,
    /// and hand back its process id.
    fn serve(&self) -> u32 {
        self.serve_with(&[])
    }

    /// The same, with extra arguments to the serving run.
    ///
    /// Its own output goes to a file rather than to the terminal: a daemon's log lines
    /// interleaved with cargo's help nobody, and the one place they matter — why a
    /// daemon exited, in its own words — is read back through [`Sandbox::said`].
    fn serve_with(&self, extra: &[&str]) -> u32 {
        let log = std::fs::File::create(self.log())
            .expect("could not open a file for the daemon's own output");
        let child = self
            .tervin()
            .arg("--tervin-daemon")
            .arg(&self.socket)
            .args(extra)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(log)
            .spawn()
            .expect("could not start the daemon");
        let pid = child.id();
        self.started
            .lock()
            .expect("the sandbox's own list was poisoned")
            .push(child);
        wait_until("the daemon answers its socket", || {
            UnixStream::connect(&self.socket).is_ok()
        });
        pid
    }

    fn log(&self) -> PathBuf {
        self.home.join("daemon.err")
    }

    /// Everything the daemon has written about itself.
    fn said(&self) -> String {
        std::fs::read_to_string(self.log()).unwrap_or_default()
    }

    /// How a daemon this sandbox started ended, once it has.
    ///
    /// `None` while it is still running. Asked through `try_wait` rather than by
    /// signalling the id, because a process that has exited and not been reaped still
    /// answers `kill(pid, 0)` — a zombie would read as a daemon that never went.
    fn exit_status_of(&self, pid: u32) -> Option<std::process::ExitStatus> {
        let mut started = self
            .started
            .lock()
            .expect("the sandbox's own list was poisoned");
        let child = started.iter_mut().find(|child| child.id() == pid)?;
        child.try_wait().ok().flatten()
    }
}

impl Drop for Sandbox {
    fn drop(&mut self) {
        // Asked first, because that is the path a user takes and the one worth
        // exercising even in cleanup: left to the idle timeout, a stray daemon lives
        // five minutes, and the next run of this test would find a socket it did not
        // create.
        let _ = self
            .tervin()
            .args(["daemon", "stop"])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();

        for mut child in self
            .started
            .lock()
            .expect("the sandbox's own list was poisoned")
            .drain(..)
        {
            // Killed unconditionally rather than waited for. One already stopped is a
            // zombie holding its own pid until it is reaped, so this signal reaches
            // nothing else; one still running is a build under test that did not do
            // what it said, and waiting on it would hang the suite instead of failing.
            let pid = libc::pid_t::try_from(child.id()).unwrap_or(0);
            // SAFETY: one signal to one process id this sandbox started itself.
            unsafe { libc::kill(pid, libc::SIGKILL) };
            let _ = child.wait();
        }

        for pid in self
            .detached
            .lock()
            .expect("the sandbox's own list was poisoned")
            .drain(..)
        {
            // Nothing reaps these — a detached daemon belongs to init — so a signal is
            // all there is, and a pid that has already gone simply fails to receive it.
            if let Ok(pid) = libc::pid_t::try_from(pid) {
                // SAFETY: one signal to one process id this sandbox caused to exist.
                unsafe { libc::kill(pid, libc::SIGKILL) };
            }
        }

        // The socket directory usually is not inside the home — see the module docs —
        // so removing the home alone would leave it behind. A daemon killed above leaves
        // its own two files in it.
        let _ = std::fs::remove_file(&self.socket);
        let _ = std::fs::remove_file(lock_path(&self.socket));
        throwaway_home::remove_socket_dir(&self.home);
        let _ = std::fs::remove_dir_all(&self.home);
    }
}

/// Whether a process id still names something alive.
///
/// Signal 0 is the "check, do not send" form: it runs the permission and existence
/// checks and delivers nothing.
fn still_running(pid: u32) -> bool {
    let Ok(pid) = libc::pid_t::try_from(pid) else {
        return false;
    };
    // SAFETY: signal 0 sends nothing; it only asks whether the id could be signalled.
    unsafe { libc::kill(pid, 0) == 0 }
}

/// Where this binary would put its socket under `home`, asked of the binary itself.
fn ask_for_the_socket_path(home: &Path) -> PathBuf {
    let out = Command::new(tervin())
        .args(["daemon", "status"])
        .env("HOME", home)
        .env_remove("XDG_DATA_HOME")
        .env_remove("XDG_CONFIG_HOME")
        .output()
        .expect("could not run `tervin daemon status`");
    let said = String::from_utf8_lossy(&out.stdout);
    let line = said
        .lines()
        .find_map(|line| line.strip_prefix("socket"))
        .unwrap_or_else(|| panic!("`daemon status` named no socket; it said:\n{said}"));
    PathBuf::from(line.trim())
}

fn wait_until(what: &str, mut done: impl FnMut() -> bool) {
    let deadline = Instant::now() + PATIENCE;
    while Instant::now() < deadline {
        if done() {
            return;
        }
        std::thread::sleep(POLL);
    }
    panic!("waited {PATIENCE:?} for {what} and it never happened");
}

fn kill_now(pid: u32) {
    let pid = libc::pid_t::try_from(pid).expect("a process id that could not exist");
    // SAFETY: one signal to one process id; nothing in this process is touched.
    assert_eq!(
        unsafe { libc::kill(pid, libc::SIGKILL) },
        0,
        "could not kill pid {pid}: {}",
        std::io::Error::last_os_error()
    );
}

/// The session a process belongs to, which is what `setsid` changes.
fn session_of(pid: u32) -> i32 {
    let pid = libc::pid_t::try_from(pid).expect("a process id that could not exist");
    // SAFETY: `getsid` reads one process's session id and writes nothing.
    unsafe { libc::getsid(pid) }
}

/// #161: a window that takes a pane back is told what the window before it was, that the shell
/// printed its secret and no mark of its counts. Without it the pane waits for Blocks for ever.
#[test]
fn a_window_that_takes_a_pane_back_is_told_its_shell_printed_the_secret() {
    use block_engine::{BlockBuilder, BlockEvent, PaneIntegration};
    let sandbox = Sandbox::new();
    let _daemon = sandbox.serve();
    let files = tempfile::tempdir().unwrap();
    let injection = shell_integration::prepare_injection(
        shell_integration::Shell::Bash,
        "/bin/bash",
        files.path(),
        shell_integration::InjectionMode::Automatic,
    );
    let pane = PaneId::from("pane_printed");
    let mut config = PtyConfig::command(
        pane.clone(),
        "/bin/bash",
        injection.apply_args(&[]),
        Some(files.path().display().to_string()),
    );
    config.env.extend(injection.env.clone());
    config.mark_key_dir = Some(files.path().join("run"));

    let watching = || {
        let (tx, rx) = std::sync::mpsc::channel();
        let sink: Arc<dyn Fn(PtyEvent) + Send + Sync> = Arc::new(move |event| {
            if let PtyEvent::Chunk(chunk) = event {
                let _ = tx.send(chunk);
            }
        });
        (sink, rx)
    };
    let until = |rx: &std::sync::mpsc::Receiver<terminal_core::PtyChunk>, signal: ShellSignal| {
        let deadline = Instant::now() + Duration::from_secs(20);
        loop {
            let left = deadline.saturating_duration_since(Instant::now());
            let chunk = rx
                .recv_timeout(left)
                .unwrap_or_else(|_| panic!("never saw {signal:?}"));
            if chunk.signals.iter().any(|at| at.signal == signal) {
                return chunk;
            }
        }
    };

    let first = DaemonClient::connect(&sandbox.socket).unwrap();
    let (sink, rx) = watching();
    first.spawn(config, sink).unwrap();
    until(&rx, ShellSignal::PromptEnd);
    // bash lists every variable, the hook's own among them.
    first.write(&pane, b"set\r").unwrap();
    until(&rx, ShellSignal::SecretPrinted);
    drop(first);

    let second = DaemonClient::connect(&sandbox.socket).unwrap();
    let live = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let (tx, rx) = std::sync::mpsc::channel();
    let sink: Arc<dyn Fn(PtyEvent) + Send + Sync> = {
        let live = Arc::clone(&live);
        // Only what follows the boundary reaches a builder, as `pane_sink` has it.
        Arc::new(move |event| match event {
            PtyEvent::Chunk(chunk) if live.load(std::sync::atomic::Ordering::Acquire) => {
                let _ = tx.send(chunk);
            }
            _ => {}
        })
    };
    let boundary = Box::new(move |_| live.store(true, std::sync::atomic::Ordering::Release));
    second.attach(&pane, None, sink, boundary).unwrap();
    let chunk = until(&rx, ShellSignal::SecretPrinted);
    let mut builder = BlockBuilder::new(
        pane.clone(),
        tervin_core::SessionId::new(),
        "/".to_string(),
        files.path().join("spill"),
    );
    assert!(builder.consume(&chunk).iter().any(|event| matches!(
        event,
        BlockEvent::IntegrationChanged {
            state: PaneIntegration::SecretPrinted,
            ..
        }
    )));
    let _ = second.close(&pane);
}

// ---------------------------------------------------------------- one daemon per socket

#[test]
fn a_second_daemon_refuses_the_socket_the_first_holds() {
    let sandbox = Sandbox::new();
    let first = sandbox.serve();

    // The refusal is only worth anything if there is something behind it to protect, so
    // the incumbent is given a pane that is actually running.
    let client = DaemonClient::connect(&sandbox.socket).expect("could not reach the first daemon");
    let pane = PaneId::from("pane_incumbent");
    let quiet: Arc<dyn Fn(PtyEvent) + Send + Sync> = Arc::new(|_| {});
    client
        .spawn(
            PtyConfig::command(
                pane.clone(),
                "/bin/sh",
                vec!["-c".into(), "while :; do sleep 1; done".into()],
                None,
            ),
            quiet,
        )
        .expect("the first daemon could not open a pane");

    let second = sandbox
        .tervin()
        .arg("--tervin-daemon")
        .arg(&sandbox.socket)
        .output()
        .expect("could not run a second daemon");

    assert!(
        !second.status.success(),
        "a second daemon on a live socket exited successfully, which means it believed it was \
         serving"
    );
    let said = String::from_utf8_lossy(&second.stderr);
    assert!(
        said.contains("already listening") && said.contains(&sandbox.socket.display().to_string()),
        "the refusal has to name what is already there; it said:\n{said}"
    );

    // The incumbent is untouched: still alive, still the process the socket belongs to,
    // and still running the pane it was given. Being refused must cost the first daemon
    // nothing — it is the one with the user's processes in it.
    assert!(
        still_running(first),
        "the first daemon exited when the second one was refused"
    );
    assert_eq!(
        running_daemon_pid(&sandbox.socket),
        Some(first),
        "the socket should still belong to the daemon that was already holding it"
    );
    let panes = client.list().expect("the first daemon stopped answering");
    assert!(
        panes
            .iter()
            .any(|status| status.pane_id == pane && status.alive),
        "the incumbent's pane should still be running, got {panes:?}"
    );

    // And the one command that *is* allowed to end it says what ending it costs. Every
    // other path here refuses rather than kills; `stop` kills, so the count it prints
    // before it does is the difference between an explicit choice and a surprise.
    drop(client);
    let stopped = sandbox
        .tervin()
        .args(["daemon", "stop"])
        .output()
        .expect("could not run `tervin daemon stop`");
    let told = String::from_utf8_lossy(&stopped.stdout);
    assert!(
        told.contains("1 running pane ends with it"),
        "`daemon stop` must name what it is about to end; it said:\n{told}"
    );
    assert!(
        running_daemon_pid(&sandbox.socket).is_none(),
        "`daemon stop` reported success while the daemon still held its socket"
    );
}

#[test]
fn a_stale_socket_left_by_a_killed_daemon_is_replaced() {
    let sandbox = Sandbox::new();
    let killed = sandbox.serve();
    assert_eq!(
        running_daemon_pid(&sandbox.socket),
        Some(killed),
        "a serving daemon must hold the lock for its own socket"
    );

    // `SIGKILL`: no handler runs, no destructor runs, nothing is unlinked. This is what
    // a crash, an OOM kill or a `killall` leaves on disk.
    kill_now(killed);
    wait_until("the killed daemon is gone", || {
        // A zombie is still `still_running`, and the sandbox reaps it on the way out;
        // what matters here is that its socket no longer answers, asserted just below.
        !still_running(killed) || UnixStream::connect(&sandbox.socket).is_err()
    });

    // Both halves of "stale" asserted, because a test that skipped them would still pass
    // against a daemon that had tidied up after itself — and would then be proving
    // nothing at all.
    assert!(
        sandbox.socket.exists(),
        "a killed daemon leaves its socket file behind; with no file there is nothing stale to \
         replace and this test proves nothing"
    );
    wait_until("the dead daemon's socket stops answering", || {
        UnixStream::connect(&sandbox.socket).is_err()
    });
    assert!(
        running_daemon_pid(&sandbox.socket).is_none(),
        "the kernel releases a dead process's lock, so nothing should still look like an incumbent"
    );

    // The claim: a socket file nothing answers does not keep the next daemon out.
    let replacement = sandbox.serve();
    assert_ne!(
        replacement, killed,
        "the daemon answering should be the new one, not a memory of the old"
    );
    assert_eq!(
        running_daemon_pid(&sandbox.socket),
        Some(replacement),
        "the replacement must own the socket it took over"
    );
    let client =
        DaemonClient::connect(&sandbox.socket).expect("the replacement daemon refused a handshake");
    assert!(
        client.list().is_ok(),
        "a daemon that binds but cannot answer has replaced the socket without replacing the \
         service"
    );
}

// ------------------------------------------------------------------------ version skew

#[test]
fn an_app_speaking_a_newer_protocol_refuses_an_old_daemon_and_says_so() {
    // Checked at compile time, because the subtraction below has to have an answer:
    // there must be a version older than this build's for an old daemon to speak.
    const { assert!(PROTOCOL_VERSION >= 1) };
    let older = PROTOCOL_VERSION - 1;

    let sandbox = Sandbox::new();

    // A daemon from an older build, played by hand rather than mocked: it binds the real
    // socket, speaks the real protocol, and states a version this build does not. There
    // is no way to get an old daemon out of a new binary, and the alternative — a
    // version this build could be told to lie about — would be a test hook shipping in
    // production code.
    let listener = UnixListener::bind(&sandbox.socket).expect("could not bind an old daemon");
    let serving = Arc::new(AtomicBool::new(true));
    let stop = serving.clone();
    let old_daemon = std::thread::spawn(move || {
        let mut hello = Vec::new();
        encode_control(&ControlMessage::Hello { protocol: older }, &mut hello)
            .expect("could not encode a hello");
        for stream in listener.incoming() {
            if !stop.load(Ordering::SeqCst) {
                break;
            }
            let Ok(mut stream) = stream else { break };
            let _ = stream.write_all(&hello);
            let _ = stream.flush();
            // The connection stays open. The refusal has to be about the version the
            // client was told, not about a socket that hung up on it.
            std::thread::sleep(AFTER_A_KILL);
        }
    });

    let out = sandbox
        .tervin()
        .args(["daemon", "status"])
        .output()
        .expect("could not run `tervin daemon status`");
    let said = String::from_utf8_lossy(&out.stderr);

    assert!(
        !out.status.success(),
        "an app that cannot read a daemon's frames must not report success; it said:\n{said}"
    );

    // The sentence, not just the failure. Each clause is a separate promise: name both
    // versions so the user can tell which half is old, say what stopping the daemon
    // costs, and give the exact words that would do it.
    let names_both =
        format!("this daemon speaks protocol {older} and this build speaks {PROTOCOL_VERSION}");
    assert!(
        said.contains(&names_both),
        "the message must name both versions; expected `{names_both}` in:\n{said}"
    );
    assert!(
        said.contains("the panes it owns end with it"),
        "the message must say what stopping the old daemon would cost; it said:\n{said}"
    );
    assert!(
        said.contains("tervin daemon stop"),
        "the message must name the command that would do it; it said:\n{said}"
    );

    // And nothing was stopped on the strength of a version number. The old daemon is
    // still there to be talked to, which is the whole reason its removal is left to the
    // person who knows what is running inside it.
    assert!(
        UnixStream::connect(&sandbox.socket).is_ok(),
        "the old daemon was killed to make room, which is exactly what must not happen"
    );

    serving.store(false, Ordering::SeqCst);
    let _ = UnixStream::connect(&sandbox.socket);
    let _ = old_daemon.join();
}

// -------------------------------------------------------------------------- detachment

#[test]
fn the_daemon_outlives_the_process_that_spawned_it() {
    let sandbox = Sandbox::new();

    // `tervin daemon start` is the spawner. It is put in a process group of its own so
    // the group can be killed the way a closing terminal kills one — which is the death
    // the daemon has to survive, and the one an ordinary child would not.
    let mut spawner = sandbox
        .tervin()
        .args(["daemon", "start"])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .process_group(0)
        .spawn()
        .expect("could not run `tervin daemon start`");
    let group = spawner.id();
    let started = spawner.wait().expect("could not wait for the spawner");
    assert!(started.success(), "`tervin daemon start` failed: {started}");

    let daemon = running_daemon_pid(&sandbox.socket)
        .expect("`daemon start` reported success, so a daemon must hold the lock");
    // Handed to the sandbox before anything can fail: this daemon is nobody's child, so
    // an assertion below that panics would otherwise leave it running.
    sandbox.adopt(daemon);
    assert_ne!(
        daemon, group,
        "the daemon must be a process of its own, not the command that started it"
    );

    // The mechanism, asserted directly: `setsid` put it in a session of its own, so a
    // hangup on the terminal this test is running under can never reach it.
    let ours = session_of(std::process::id());
    assert_ne!(
        session_of(daemon),
        ours,
        "the daemon is still in the session that spawned it, so it would die with that terminal"
    );

    // The claim itself. The spawner has already exited; this kills anything left in its
    // process group, which is where a daemon that had merely been forked would be.
    let group_pid = libc::pid_t::try_from(group).expect("a process id that could not exist");
    // SAFETY: a negative pid signals a process group. Nothing in this process is in
    // that group — `process_group(0)` put only the spawner and its descendants there.
    unsafe { libc::kill(-group_pid, libc::SIGKILL) };
    std::thread::sleep(AFTER_A_KILL);

    assert_eq!(
        running_daemon_pid(&sandbox.socket),
        Some(daemon),
        "the daemon went with the process group that spawned it"
    );
    let client = DaemonClient::connect(&sandbox.socket)
        .expect("the daemon is still there but no longer answering");
    assert!(
        client.list().is_ok(),
        "the daemon survived but stopped serving, which is the 'looks live and is not' failure"
    );

    // And the explicit end of its life works: `stop` is the way out, and it reports the
    // daemon gone rather than merely signalled.
    drop(client);
    let stopped = sandbox
        .tervin()
        .args(["daemon", "stop"])
        .output()
        .expect("could not run `tervin daemon stop`");
    assert!(
        stopped.status.success(),
        "`tervin daemon stop` failed: {}",
        String::from_utf8_lossy(&stopped.stderr)
    );
    assert!(
        running_daemon_pid(&sandbox.socket).is_none(),
        "`daemon stop` returned success while the daemon was still holding its lock"
    );
}

// ------------------------------------------------------------- what it leaves on disk

/// The mode bits of a path, with the file type stripped off.
fn mode_of(path: &Path) -> u32 {
    use std::os::unix::fs::PermissionsExt;
    std::fs::metadata(path)
        .unwrap_or_else(|e| panic!("could not stat {}: {e}", path.display()))
        .permissions()
        .mode()
        & 0o777
}

/// The log the daemon wrote, found rather than computed.
///
/// `paths::runtime_dir` resolves against the home of whatever process asks, and this
/// process's home is not the sandbox's — recomputing the path here would be this test's
/// arithmetic rather than the binary's answer, which is the mistake the module docs
/// describe for the socket. `daemon status` has no line for the log, so it is looked for
/// under the throwaway home, the only place the binary could have put it.
fn the_log_under(dir: &Path) -> Option<PathBuf> {
    for entry in std::fs::read_dir(dir).ok()?.flatten() {
        let path = entry.path();
        if path.is_dir() {
            if let Some(found) = the_log_under(&path) {
                return Some(found);
            }
        } else if path.file_name().is_some_and(|name| name == "daemon.log") {
            return Some(path);
        }
    }
    None
}

/// Nothing on this socket asks who is connecting. There is no token in the protocol and
/// no check on the peer, so what stops another account on the machine from opening a
/// pane as this user — or reading every keystroke of one already open — is the four
/// numbers below. `SECURITY.md` §"Local attack surface" is where that reasoning is
/// written down; this is where the shipped binary is observed doing it.
///
/// The `terminal-core` half of this asserts the same modes on a `Supervisor` bound in
/// process. This is the end-to-end form: the paths are the ones `tervin daemon start`
/// chose, read back off a daemon it left running.
#[test]
fn everything_a_daemon_leaves_on_disk_is_readable_only_by_its_owner() {
    let sandbox = Sandbox::new();

    // `daemon start` rather than a serving run: the log is opened by the command that
    // spawns the daemon, so `--tervin-daemon` on its own never creates one.
    let started = sandbox
        .tervin_under_a_cleared_umask()
        .args(["daemon", "start"])
        .output()
        .expect("could not run `tervin daemon start`");
    assert!(
        started.status.success(),
        "`tervin daemon start` failed: {}",
        String::from_utf8_lossy(&started.stderr)
    );

    let daemon = running_daemon_pid(&sandbox.socket)
        .expect("`daemon start` reported success, so a daemon must hold the lock");
    // Adopted before the first assertion can panic: this daemon is nobody's child.
    sandbox.adopt(daemon);

    let dir = sandbox
        .socket
        .parent()
        .expect("a socket always has a directory");
    let log = the_log_under(&sandbox.home)
        .unwrap_or_else(|| panic!("the daemon left no log under {}", sandbox.home.display()));

    assert_eq!(
        mode_of(&sandbox.socket),
        0o600,
        "another account can reach the socket every pane's bytes cross"
    );
    // Narrowed by the binary rather than inherited: `Sandbox::new` created this
    // directory itself, at whatever this test's own umask gave it, and `daemon start`
    // runs `paths::ensure_dirs` over it before serving.
    assert_eq!(
        mode_of(dir),
        0o700,
        "the directory holding the socket is enterable by other accounts"
    );
    assert_eq!(
        mode_of(&lock_path(&sandbox.socket)),
        0o600,
        "the single-instance lock is reachable by other accounts"
    );
    assert_eq!(
        mode_of(&log),
        0o600,
        "the log recording when panes were open and what ended them is readable by \
         other accounts"
    );

    // The daemon is still the one those paths belong to, rather than one that exited
    // and left them behind.
    assert!(still_running(daemon));
}

// ---------------------------------------------------------------------- how it ends

/// Everything a pane has said since it opened.
///
/// A pane is asked for its own process id and answers over the pseudo-terminal, which is
/// the only source for it that is not this test guessing at a process tree.
#[derive(Clone, Default)]
struct PaneOutput(Arc<Mutex<Vec<u8>>>);

impl PaneOutput {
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
}

/// The shell script a pane in these tests runs.
///
/// It says its own process id and then *becomes* the long sleep, so the pane is one
/// process with one id rather than a shell supervising a child — which is what makes
/// "this exact process is gone afterwards" a claim with no ambiguity in it. The duration
/// is long enough that nothing here can outlast it.
fn announce_and_wait(marker: &str) -> String {
    format!("printf '{marker}=%s\\n' $$; exec sleep 5400")
}

/// Open a pane running [`announce_and_wait`] and return the process id it reported.
fn open_a_pane_that_says_its_pid(client: &DaemonClient, pane: &PaneId, marker: &str) -> u32 {
    let output = PaneOutput::default();
    client
        .spawn(
            PtyConfig::command(
                pane.clone(),
                "/bin/sh",
                vec!["-c".into(), announce_and_wait(marker)],
                None,
            ),
            output.sink(),
        )
        .unwrap_or_else(|e| panic!("the daemon could not open {}: {e}", pane.as_str()));

    let needle = format!("{marker}=");
    let mut said = String::new();
    wait_until(
        &format!("the pane running {marker} reports its pid"),
        || {
            said = output.text();
            said.contains(&needle) && said[said.find(&needle).unwrap_or(0)..].contains('\n')
        },
    );
    let after = &said[said.find(&needle).expect("just matched") + needle.len()..];
    let digits: String = after.chars().take_while(char::is_ascii_digit).collect();
    digits
        .parse()
        .unwrap_or_else(|_| panic!("the pane did not report a usable pid; it said: {said}"))
}

#[test]
fn an_idle_daemon_exits_on_its_own() {
    // The middle of the three endings `daemon.rs` allows, and the only one that costs
    // nothing by construction: no client is watching and no pane is running, so there is
    // no build to lose. It is also the ending that makes a forgotten `daemon start`
    // harmless, which is why the timeout is short here and five minutes in a real one.
    let sandbox = Sandbox::new();
    let daemon = sandbox.serve_with(&["--idle-timeout", SHORT_IDLE]);

    let client = DaemonClient::connect(&sandbox.socket).expect("could not reach the daemon");
    let pane = PaneId::from("pane_holding_it_open");
    let held = open_a_pane_that_says_its_pid(&client, &pane, "held");

    // The window goes and the build does not. This is stage 2 stated as a lifetime: from
    // here there is no client at all, and the only thing keeping this daemon alive is a
    // pane nobody is watching — which is precisely the situation a person walks away
    // from and comes back to.
    drop(client);

    // A daemon that timed out on the clock regardless of what it was holding would pass
    // a test that only watched an idle one go, and it would be ending people's builds.
    // Well past the timeout, with nothing attached, it is still here and still serving.
    std::thread::sleep(WELL_PAST_IDLE);
    assert!(
        sandbox.exit_status_of(daemon).is_none(),
        "the daemon exited after {WELL_PAST_IDLE:?} with a pane running in it and no client \
         watching, which is the state this whole subsystem exists to make possible; it said: {}",
        sandbox.said()
    );
    let watching = DaemonClient::connect(&sandbox.socket)
        .expect("the daemon stopped answering while it was holding a pane");
    let panes = watching
        .list()
        .expect("the daemon stopped serving while it was holding a pane");
    assert!(
        panes
            .iter()
            .any(|status| status.pane_id == pane && status.alive),
        "the daemon should still be running the pane that kept it alive, got {panes:?}"
    );
    assert!(
        still_running(held),
        "the pane's own process ended, so nothing was holding the daemon open after all"
    );
    drop(watching);

    // Now nothing is holding it. The pane's own process is killed rather than closed
    // through the protocol, so what the daemon reacts to is the child ending — the same
    // thing it would see if the build had simply finished while nobody was looking.
    kill_now(held);

    wait_until("the idle daemon exits on its own", || {
        sandbox.exit_status_of(daemon).is_some()
    });
    let status = sandbox
        .exit_status_of(daemon)
        .expect("the wait above returned, so it has exited");
    assert!(
        status.success(),
        "an idle daemon should exit having done what it was for, and exited {status}"
    );

    // And it said why, in the number it was actually running to rather than the default
    // — the line is the only account anybody gets of a process that ended while nobody
    // was looking at it.
    let said = sandbox.said();
    assert!(
        said.contains("no client and no pane for 2 seconds"),
        "the daemon should write down why it exited, and its log said:\n{said}"
    );
    assert!(
        !said.contains("pane ends with it") && !said.contains("panes end with it"),
        "an idle daemon ended nothing, and must not be written down as though it had:\n{said}"
    );
    // Nothing is left claiming the socket, so the next `daemon start` is not refused by
    // the ghost of this one.
    assert!(
        running_daemon_pid(&sandbox.socket).is_none(),
        "a daemon that exited is still holding its lock"
    );
}

#[test]
fn tervin_daemon_stop_ends_it_and_says_what_it_killed() {
    // The explicit ending, and the one that *can* cost a user something. The claim is in
    // two halves and both matter: the count is right before anything is signalled, and
    // the processes it named are actually gone afterwards. A `stop` that printed a
    // number and left the shells running would be the worse failure of the two.
    let sandbox = Sandbox::new();
    let daemon = sandbox.serve();

    let client = DaemonClient::connect(&sandbox.socket).expect("could not reach the daemon");
    let first = PaneId::from("pane_first");
    let second = PaneId::from("pane_second");
    let first_pid = open_a_pane_that_says_its_pid(&client, &first, "first");
    let second_pid = open_a_pane_that_says_its_pid(&client, &second, "second");
    assert_ne!(
        first_pid, second_pid,
        "two panes reported the same process id, so one of them is not what it says"
    );

    // Dropped before the stop: the count `stop` prints is read over its own connection,
    // and a client of this test still attached would be one more thing to explain in a
    // failure that is about something else.
    drop(client);

    let stopped = sandbox
        .tervin()
        .args(["daemon", "stop"])
        .output()
        .expect("could not run `tervin daemon stop`");
    let told = String::from_utf8_lossy(&stopped.stdout);
    assert!(
        stopped.status.success(),
        "`tervin daemon stop` failed: {}",
        String::from_utf8_lossy(&stopped.stderr)
    );

    // What it is about to end, named before it ends it. This is the difference between
    // an explicit choice and a surprise, and it is printed rather than logged because
    // the person reading it is standing at the prompt they typed it into.
    assert!(
        told.contains(&format!("stopping the daemon at pid {daemon}")),
        "`daemon stop` should name the process it is stopping; it said:\n{told}"
    );
    assert!(
        told.contains("2 running panes end with it"),
        "`daemon stop` should say how much was running in it; it said:\n{told}"
    );
    // Observed rather than assumed: "stopped" is printed only after the lock is gone,
    // which is the process itself ending rather than a signal having been sent.
    assert!(
        told.contains("stopped"),
        "`daemon stop` should report the daemon gone rather than merely signalled; it said:\n{told}"
    );

    wait_until("the daemon that was asked to stop has gone", || {
        sandbox.exit_status_of(daemon).is_some()
    });
    assert!(
        running_daemon_pid(&sandbox.socket).is_none(),
        "`daemon stop` reported success while the daemon still held its socket"
    );

    // And the two processes it counted are gone. The count above is a claim about
    // exactly these process ids; without this, `stop` could print any number at all.
    wait_until("the panes the daemon was running have ended", || {
        !still_running(first_pid) && !still_running(second_pid)
    });

    // Asked twice, because reaching a state that already holds is not a failure — and a
    // second `stop` that reported an error would make it one in every script that runs
    // it on the way out.
    let again = sandbox
        .tervin()
        .args(["daemon", "stop"])
        .output()
        .expect("could not run `tervin daemon stop` a second time");
    assert!(
        again.status.success(),
        "stopping a daemon that has already stopped should not be an error: {}",
        String::from_utf8_lossy(&again.stderr)
    );
    assert!(
        String::from_utf8_lossy(&again.stdout).contains("no daemon is listening"),
        "the second stop should say plainly that there was nothing to stop; it said:\n{}",
        String::from_utf8_lossy(&again.stdout)
    );
}

#[test]
fn a_started_daemon_holds_to_the_idle_timeout_it_was_started_with() {
    // The other half of `an_idle_daemon_exits_on_its_own`, which serves the daemon by
    // hand. This is the route a person takes: `daemon start` parses the duration, passes
    // it to the process it detaches, and that process runs to it. Every link in that
    // chain is invisible from the outside except through the daemon's own lifetime,
    // which is what this waits for.
    let sandbox = Sandbox::new();

    let started = sandbox
        .tervin()
        .args(["daemon", "start", "--idle-timeout", SHORT_IDLE])
        .output()
        .expect("could not run `tervin daemon start`");
    assert!(
        started.status.success(),
        "`tervin daemon start --idle-timeout {SHORT_IDLE}` failed: {}",
        String::from_utf8_lossy(&started.stderr)
    );
    let told = String::from_utf8_lossy(&started.stdout);
    // Said back, because a daemon that ends in two seconds is a surprise unless the
    // command that set it says so at the prompt where it was typed.
    assert!(
        told.contains("it exits after 2 seconds with no client and no pane"),
        "`daemon start` should state the lifetime it just set; it said:\n{told}"
    );

    if let Some(pid) = running_daemon_pid(&sandbox.socket) {
        // Nobody's child: `setsid` detached it, so the sandbox has only a pid to signal
        // if the assertion below fails and leaves it running.
        sandbox.adopt(pid);
    }

    // Nothing has attached — `start` confirms by connecting and hanging up — so this
    // daemon is idle from its first tick and the timeout it was given is the whole of
    // what decides when it goes. A build that dropped the flag would sit here for five
    // minutes and this would fail after `PATIENCE`.
    wait_until(
        "the daemon started with a short timeout exits on its own",
        || running_daemon_pid(&sandbox.socket).is_none(),
    );

    // And it is genuinely gone rather than merely not holding a lock.
    assert!(
        UnixStream::connect(&sandbox.socket).is_err(),
        "the daemon released its lock but is still answering its socket"
    );
}
