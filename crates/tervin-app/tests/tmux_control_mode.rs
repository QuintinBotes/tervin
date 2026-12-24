//! The app side of tmux control mode, against a real tmux.
//!
//! `session-manager/tests/tmux_control.rs` proves the protocol client; these tests
//! prove what the app builds on it — the maps between tmux's names and Tervin's,
//! the single write door, the capture-then-live ordering an opened pane sees, and
//! the honesty of what is said when the stream ends. Same harness discipline: a
//! private socket in a tempdir, `-f /dev/null`, `kill-server` on drop, and an early
//! return on a machine with no tmux.
//!
//! The last three are about the party this host does not control. Stage one has no
//! remote: `ControlMode::attach` spawns a local `tmux -C attach-session` by argv with
//! no shell, so the untrusted side is a *second client of the same local server* —
//! anybody who can reach the socket, including a program the user ran themselves. What
//! that client can make tmux say to this connection is bounded by three claims: output
//! for a pane this connection never mapped reaches no sink, a line stage one cannot
//! classify is recorded rather than dropped, and the record of it has a length this
//! host chooses rather than that client.

use std::path::PathBuf;
use std::process::Command;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use session_manager::tmux_control::Attach;
use tervin_app::tmux_cc::{CcEvent, TmuxCc};

/// The ceiling a loaded machine gets before an absence is called a failure; every
/// wait ends at the first matching observation.
const WAIT: Duration = Duration::from_secs(15);

struct TestServer {
    binary: PathBuf,
    socket: PathBuf,
    _dir: tempfile::TempDir,
}

impl TestServer {
    fn start(session: &str) -> Option<Self> {
        let binary = tervin_core::binaries::locate("tmux")
            .path()
            .map(|p| p.to_path_buf())?;
        let dir = tempfile::tempdir().ok()?;
        let socket = dir.path().join("sock");
        let server = Self {
            binary,
            socket,
            _dir: dir,
        };
        let status = server
            .tmux()
            .args([
                "new-session",
                "-d",
                "-s",
                session,
                "-x",
                "80",
                "-y",
                "24",
                "/bin/sh",
            ])
            .status()
            .ok()?;
        status.success().then_some(server)
    }

    fn tmux(&self) -> Command {
        let mut cmd = Command::new(&self.binary);
        cmd.arg("-S").arg(&self.socket).arg("-f").arg("/dev/null");
        cmd.env_remove("TMUX");
        cmd
    }

    fn spec(&self, session: &str) -> Attach {
        Attach {
            session: session.to_string(),
            socket: Some(self.socket.clone()),
            config: Some(PathBuf::from("/dev/null")),
            binary: Some(self.binary.clone()),
            ..Attach::default()
        }
    }
}

impl Drop for TestServer {
    fn drop(&mut self) {
        let _ = self.tmux().arg("kill-server").status();
    }
}

fn wait_until(what: &str, mut done: impl FnMut() -> bool) {
    let deadline = Instant::now() + WAIT;
    while !done() {
        assert!(
            Instant::now() < deadline,
            "{what} did not happen in {WAIT:?}"
        );
        std::thread::sleep(Duration::from_millis(25));
    }
}

#[derive(Clone, Default)]
struct Events(Arc<Mutex<Vec<CcEvent>>>);

impl Events {
    fn sink(&self) -> tervin_app::tmux_cc::CcEventSink {
        let inner = Arc::clone(&self.0);
        Arc::new(move |e| inner.lock().unwrap().push(e))
    }
}

#[test]
fn an_attach_mints_a_tervin_pane_per_tmux_pane_and_a_window_per_tab() {
    let Some(server) = TestServer::start("mapping") else {
        return; // No tmux here; the capability tells the user so.
    };
    assert!(server
        .tmux()
        .args(["new-window", "-t", "mapping", "-n", "second", "/bin/sh"])
        .status()
        .unwrap()
        .success());
    assert!(server
        .tmux()
        .args(["split-window", "-v", "-t", "mapping:1", "/bin/sh"])
        .status()
        .unwrap()
        .success());

    let cc = TmuxCc::new();
    let attached = cc
        .attach_with(server.spec("mapping"), 200, 50, Events::default().sink())
        .unwrap();

    assert_eq!(attached.windows.len(), 2);
    assert_eq!(attached.panes.len(), 3);
    // Every pane got a fresh Tervin id, distinct from tmux's own, so nothing
    // downstream can confuse the two namespaces.
    for pane in &attached.panes {
        assert!(
            pane.pane_id.starts_with("pane_"),
            "minted id: {}",
            pane.pane_id
        );
        assert!(pane.tmux_id.starts_with('%'), "tmux id: {}", pane.tmux_id);
        assert!(
            attached.windows.iter().any(|w| w.id == pane.window),
            "every pane names a window the payload also carries"
        );
    }
    let ids: std::collections::HashSet<_> = attached.panes.iter().map(|p| &p.pane_id).collect();
    assert_eq!(ids.len(), attached.panes.len(), "no two panes share an id");
}

#[test]
fn an_opened_pane_paints_its_screen_first_then_streams_and_input_routes_by_tervin_id() {
    let Some(server) = TestServer::start("roundtrip") else {
        return;
    };
    let cc = TmuxCc::new();
    let attached = cc
        .attach_with(server.spec("roundtrip"), 80, 24, Events::default().sink())
        .unwrap();
    let pane = &attached.panes[0];

    // Something is on screen before the pane is opened, written by a real command
    // through the plain CLI so the test is about the capture, not our input path.
    assert!(server
        .tmux()
        .args([
            "send-keys",
            "-t",
            &pane.tmux_id,
            "echo before-open-$((40 + 2))",
            "Enter",
        ])
        .status()
        .unwrap()
        .success());
    // The capture is taken when the bind happens, so the marker must be on screen
    // by then; asking tmux for its own capture first is the same observation the
    // bind will make, without racing it.
    wait_until("the marker reached the pane's screen", || {
        let out = server
            .tmux()
            .args(["capture-pane", "-p", "-t", &pane.tmux_id])
            .output()
            .unwrap();
        String::from_utf8_lossy(&out.stdout).contains("before-open-42")
    });

    let received: Arc<Mutex<Vec<u8>>> = Arc::new(Mutex::new(Vec::new()));
    let sink = {
        let received = Arc::clone(&received);
        Arc::new(move |bytes: &[u8]| received.lock().unwrap().extend_from_slice(bytes))
    };
    assert!(cc.open_pane(&pane.pane_id, sink).unwrap());

    // The screen the user left is the first thing the channel carries.
    wait_until("the capture arrived on the pane's sink", || {
        String::from_utf8_lossy(&received.lock().unwrap()).contains("before-open-42")
    });

    // Input through the host, addressed by the *Tervin* id — the exact call
    // `AppState::pane_write` routes — reaches the real shell, which proves it by
    // computing something the input bytes do not contain.
    cc.write(&pane.pane_id, b"echo after-open-$((6 * 7))\r")
        .expect("the pane is routed")
        .expect("the write was accepted");
    wait_until("the shell answered through the live stream", || {
        String::from_utf8_lossy(&received.lock().unwrap()).contains("after-open-42")
    });

    // A pane the host never mapped is not claimed: the router says "not ours" and
    // the caller's next stop is the PTY registry.
    assert!(cc.write("pane_someone_elses", b"x").is_none());
}

#[test]
fn a_detach_ends_control_mode_without_claiming_any_process_exited() {
    let Some(server) = TestServer::start("ending") else {
        return;
    };
    let cc = TmuxCc::new();
    let events = Events::default();
    let attached = cc
        .attach_with(server.spec("ending"), 80, 24, events.sink())
        .unwrap();
    let pane_id = attached.panes[0].pane_id.clone();

    cc.detach(&attached.connection_id).unwrap();

    // The `Ended` event names the connection and every pane it mapped — and its
    // vocabulary has no way to carry an exit status, which is the honesty rule as
    // a type: none was observed, so none can be stated.
    wait_until("the ended event arrived", || {
        events.0.lock().unwrap().iter().any(|e| {
            matches!(e, CcEvent::Ended { connection_id, pane_ids, .. }
                if *connection_id == attached.connection_id && pane_ids.contains(&pane_id))
        })
    });

    // The routes went with it: a write now finds no control-mode pane, rather than
    // reaching a closed pipe.
    wait_until("the route was withdrawn", || {
        cc.write(&pane_id, b"x").is_none()
    });

    // And the session survived — everything kept running under the server, which a
    // fresh attach proves.
    let again = cc
        .attach_with(server.spec("ending"), 80, 24, Events::default().sink())
        .unwrap();
    assert_eq!(again.panes.len(), 1, "the same session, still there");
}

#[test]
fn the_connections_payload_carries_the_control_mode_note_never_a_bare_level() {
    // The payload the Connections panel is drawn from, serialised exactly as the
    // wire sees it. Whichever machine runs this, the answer must carry its
    // sentence: `Partial` its note, `Unsupported` its reason. A bare level — or a
    // `Supported` nothing has earned — fails.
    let capability = session_manager::tmux_control::capability();
    let json = serde_json::to_value(&capability).unwrap();
    match json["level"].as_str() {
        Some("partial") => {
            let note = json["note"].as_str().unwrap_or("");
            for named in ["tmux 3.7c", "Block capture", "detach"] {
                assert!(
                    note.contains(named),
                    "the note stopped naming {named}: {note}"
                );
            }
        }
        Some("unsupported") => {
            // Two machines reach this arm and they are owed different sentences: one
            // where both PATHs were read and tmux was on neither, and one where the
            // login shell's PATH could not be read at all. Only the first may be told
            // to install anything. Which of the two this machine is cannot be chosen
            // here, so the assertion is that the reason is one of them and names an
            // action — the arm-by-arm wording is pinned in `session-manager`, where a
            // test can hold an answer the machine is not in.
            let reason = json["reason"].as_str().unwrap_or("");
            assert!(
                reason.contains("install tmux")
                    || reason.contains(tervin_core::binaries::ABSENCE_NOT_ESTABLISHED),
                "the reason stopped saying what to do: {reason}"
            );
        }
        other => panic!("control mode claimed {other:?}, which nothing has earned"),
    }

    // And the field rides the payload the `connections` command actually returns,
    // under the name the UI reads.
    let connections = session_manager::Connections {
        tmux_control_mode: capability,
        ..session_manager::Connections::default()
    };
    let wire = serde_json::to_value(&connections).unwrap();
    assert!(
        wire.get("tmux_control_mode").is_some(),
        "the capability travels on the connections payload"
    );
}

/// A tmux that acknowledges the attach, answers the three commands the attach makes,
/// and then stops reading its stdin for good.
///
/// **The server is the part that is stood in for, and only because a real one cannot
/// be asked to wedge.** Everything the claim below turns on is real: real pipes, real
/// `write_all` into a pipe nobody drains, the real `ControlMode` client, and the real
/// `TmuxCc` registry. What a real tmux will not do on request is stop draining its
/// client's stdin — the state `COMMAND_TIMEOUT` exists for — and killing it instead
/// produces EOF, which is the opposite of this: EOF ends every pending command at once
/// rather than blocking one.
///
/// `sleep` rather than a wait on stdin, and bounded rather than endless: the process is
/// orphaned when the test binary exits, so an unbounded sleep would leave one behind for
/// as long as it lasted. Thirty seconds outlives a test that finishes in under two.
const WEDGED_TMUX: &str = r#"#!/bin/sh
printf '%%begin 0 0 1\n%%end 0 0 1\n'
n=0
while [ "$n" -lt 3 ]; do
  IFS= read -r line || exit 0
  n=$((n + 1))
  printf '%%begin 0 %s 1\n' "$n"
  case "$line" in
    list-windows*) printf '%s\n' '@0,1,shell' ;;
    list-panes*) printf '%s\n' '%0,@0,1,80,24,0,0,/tmp' ;;
  esac
  printf '%%end 0 %s 1\n' "$n"
done
sleep 30
"#;

/// Wait for Linux to agree a just-written file can be executed.
///
/// `ETXTBSY` is raised while any process holds the file open for writing, and a child
/// forked by another thread mid-write holds a copy of that descriptor until it execs. The
/// window is small and this suite starts enough processes to hit it. Returns either way:
/// a spawn that still fails is the test's to report, not this helper's to hide.
fn wait_until_executable(program: &std::path::Path) {
    for _ in 0..50 {
        match std::process::Command::new(program)
            .arg("--version")
            .output()
        {
            Err(e) if e.raw_os_error() == Some(26) => {
                std::thread::sleep(std::time::Duration::from_millis(20));
            }
            _ => return,
        }
    }
}

#[test]
fn a_detach_blocked_on_a_wedged_server_does_not_hold_the_pane_registry_shut() {
    use std::sync::atomic::{AtomicBool, Ordering};

    let dir = tempfile::tempdir().expect("a temporary directory");
    let fake = dir.path().join("tmux");
    std::fs::write(&fake, WEDGED_TMUX).expect("writing the wedged tmux");
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&fake, std::fs::Permissions::from_mode(0o755)).expect("chmod +x");
    }
    // Linux refuses to exec a file any process still holds open for writing — `ETXTBSY`,
    // and this fixture met it on CI as `Spawn("…/tmux: Text file busy (os error 26)")`.
    // A child forked by another thread while the write above was open keeps a copy of that
    // descriptor until it execs, and this suite starts processes constantly. macOS does
    // not enforce it, which is why it only ever failed there.
    //
    // The wait establishes the fixture's precondition — that a file it just wrote can be
    // run — and nothing about the behaviour under test is retried.
    wait_until_executable(&fake);

    let cc = Arc::new(TmuxCc::new());
    let session = cc
        .attach_with(
            Attach {
                session: "wedged".to_string(),
                socket: None,
                config: None,
                binary: Some(fake),
                ..Attach::default()
            },
            80,
            24,
            Events::default().sink(),
        )
        .expect("the fake acknowledged the attach");
    let pane = session.panes[0].pane_id.clone();

    // Fill the pipe. The child has read its last line, so this cannot be absorbed: a
    // pipe buffer is tens of kilobytes and this is megabytes, which is why the writer
    // being blocked below is the operating system's guarantee rather than a timing
    // assumption.
    let writing = Arc::new(AtomicBool::new(false));
    let wrote = Arc::new(AtomicBool::new(false));
    {
        let (cc, pane) = (Arc::clone(&cc), pane.clone());
        let (writing, wrote) = (Arc::clone(&writing), Arc::clone(&wrote));
        std::thread::spawn(move || {
            writing.store(true, Ordering::Release);
            let _ = cc.write(&pane, &vec![b'x'; 8 * 1024 * 1024]);
            wrote.store(true, Ordering::Release);
        });
    }
    wait_until("the writer started", || writing.load(Ordering::Acquire));
    // A bound on scheduling, not a measurement of anything: the write above blocks in
    // its first syscall, and all this waits for is the thread to reach it. Getting it
    // wrong can only make this test pass while the defect stands — never fail while it
    // does not — which is the side of that trade a suite can live with.
    std::thread::sleep(Duration::from_millis(200));
    assert!(
        !wrote.load(Ordering::Acquire),
        "8 MiB went into a pipe nobody is reading, so this is not the wedged server the \
         rest of this test is about"
    );

    // Now the detach, which cannot finish either: its own write is behind the same full
    // pipe. The question is what it holds while it waits.
    {
        let (cc, id) = (Arc::clone(&cc), session.connection_id.clone());
        std::thread::spawn(move || {
            let _ = cc.detach(&id);
        });
    }
    std::thread::sleep(Duration::from_millis(200));

    // The claim. `close` touches no pipe — it drops a route and a pane binding — so the
    // only thing that can stop it is the connections lock, and a `detach` that held that
    // lock across its blocking write stops every other pane's keystrokes and the reader
    // thread's own `%exit` cleanup with it.
    let (send, recv) = std::sync::mpsc::channel();
    {
        let (cc, pane) = (Arc::clone(&cc), pane.clone());
        std::thread::spawn(move || {
            let _ = send.send(cc.close(&pane));
        });
    }
    match recv.recv_timeout(Duration::from_secs(5)) {
        Ok(closed) => assert!(closed, "the pane was routed, so closing it answers true"),
        Err(_) => panic!(
            "the pane registry was still locked five seconds into a detach that is \
             blocked writing to a server that has stopped reading"
        ),
    }
}

// ===================================================== what the far side can say

/// Every `tracing` event this test binary emits, one string per event, fields and all.
///
/// A subscriber written out by hand rather than pulled from `tracing-subscriber`: what
/// is under test is that `tmux_cc` *records* a control line it cannot classify, and the
/// smallest thing that can watch the real macro do it is a subscriber. Everything on the
/// recording path stays real — the event, its fields, the dispatcher, and the connection's
/// own reader thread it is emitted from — and only the sink at the far end is the test's.
struct Capture(Arc<Mutex<Vec<String>>>);

impl tracing::Subscriber for Capture {
    /// No filter: the level a line is recorded at is `tmux_cc`'s decision to make, and a
    /// subscriber that dropped `debug` here would be the test grading its own homework.
    fn enabled(&self, _: &tracing::Metadata<'_>) -> bool {
        true
    }

    /// Nothing here reads a span and an `Id` may not be zero, so every span gets the
    /// same one.
    fn new_span(&self, _: &tracing::span::Attributes<'_>) -> tracing::span::Id {
        tracing::span::Id::from_u64(1)
    }

    fn record(&self, _: &tracing::span::Id, _: &tracing::span::Record<'_>) {}
    fn record_follows_from(&self, _: &tracing::span::Id, _: &tracing::span::Id) {}
    fn enter(&self, _: &tracing::span::Id) {}
    fn exit(&self, _: &tracing::span::Id) {}

    fn event(&self, event: &tracing::Event<'_>) {
        let mut fields = Flattened(String::new());
        event.record(&mut fields);
        self.0.lock().unwrap().push(fields.0);
    }
}

/// One event's fields as `name=value`, joined. `record_debug` is the only visit that has
/// to be written: every other `record_*` on the trait forwards to it by default, so a
/// field recorded as a string, a number or a `Display` all arrive here.
struct Flattened(String);

impl tracing::field::Visit for Flattened {
    fn record_debug(&mut self, field: &tracing::field::Field, value: &dyn std::fmt::Debug) {
        use std::fmt::Write;
        let _ = write!(self.0, "{}={value:?} ", field.name());
    }
}

/// The recorded events, installing the subscriber the first time they are asked for.
///
/// Global rather than per test because the line under test is emitted on the
/// connection's reader thread, which is not the thread the test runs on, and a
/// thread-local default would not be in scope there. Every test in this binary shares
/// the buffer, so a reader filters it by its own connection id.
fn recorded() -> &'static Arc<Mutex<Vec<String>>> {
    static LINES: OnceLock<Arc<Mutex<Vec<String>>>> = OnceLock::new();
    LINES.get_or_init(|| {
        let lines = Arc::new(Mutex::new(Vec::new()));
        tracing::subscriber::set_global_default(Capture(Arc::clone(&lines)))
            .expect("nothing else in this binary installs a subscriber");
        lines
    })
}

/// The unclassified-line records belonging to one connection.
fn unclassified_for(connection_id: &str) -> Vec<String> {
    recorded()
        .lock()
        .unwrap()
        .iter()
        .filter(|line| {
            line.contains("unclassified tmux control line") && line.contains(connection_id)
        })
        .cloned()
        .collect()
}

#[test]
fn an_unclassified_control_line_is_recorded_rather_than_dropped() {
    let Some(server) = TestServer::start("unclassified") else {
        return;
    };
    // Asked for before the attach so the subscriber is installed before the connection's
    // reader thread exists; a subscriber set afterwards would still be seen by it, but
    // this way the test does not depend on that.
    let _ = recorded();

    let cc = TmuxCc::new();
    let attached = cc
        .attach_with(
            server.spec("unclassified"),
            80,
            24,
            Events::default().sink(),
        )
        .unwrap();
    let tmux_pane = attached.panes[0].tmux_id.clone();

    // A notification stage one does not map, produced by a real tmux rather than by a
    // hand-written line: `%pane-mode-changed` is not in the parser's table, so it
    // reaches this host as `Unclassified` — the shape `session-manager` deliberately
    // keeps whole and the host used to discard with `=> {}`.
    assert!(server
        .tmux()
        .args(["copy-mode", "-t", &tmux_pane])
        .status()
        .unwrap()
        .success());

    wait_until("the unclassified line was recorded", || {
        unclassified_for(&attached.connection_id)
            .iter()
            // Whole, and not merely the verb: the pane tmux named is in the record, so
            // somebody reading the log has the line rather than a category for it.
            //
            // Quoted, which is the third property of the record and the one that is a
            // keystroke to lose: `for_the_log` writes the far side's text through
            // `{:?}`, so the line a real tmux produced arrives inside quotes and an
            // escape in it would arrive as `\u{1b}`. What that escaping does to a
            // control byte is `tmux_cc`'s own
            // `an_escape_in_an_unclassified_control_line_is_quoted_rather_than_written_out`
            // — this half is that the quoting is applied on the real path, since tmux
            // itself refuses to put a control character in a name and cannot produce
            // the input that would show it here.
            .any(|line| line.contains(&format!("line: \"%pane-mode-changed {tmux_pane}")))
    });
}

#[test]
fn a_long_control_line_from_another_client_is_recorded_bounded_and_marked() {
    let Some(server) = TestServer::start("bounded") else {
        return;
    };
    let _ = recorded();

    let cc = TmuxCc::new();
    let attached = cc
        .attach_with(server.spec("bounded"), 80, 24, Events::default().sink())
        .unwrap();

    // The untrusted party stage one actually has: a second client of the same server,
    // here naming a window of its own with 800 characters. tmux forwards the whole name
    // to every control client as one `%unlinked-window-renamed`, which stage one does
    // not map — so the length of that client's string decides the length of this
    // window's log line unless the host bounds it.
    let long = "n".repeat(800);
    assert!(server
        .tmux()
        .args(["new-session", "-d", "-s", "elsewhere", "/bin/sh"])
        .status()
        .unwrap()
        .success());
    assert!(server
        .tmux()
        .args(["rename-window", "-t", "elsewhere:0", &long])
        .status()
        .unwrap()
        .success());

    // Long enough to be that name and nothing else, short enough to survive the bound.
    let marker = &long[..64];
    wait_until("the renamed window reached the log", || {
        unclassified_for(&attached.connection_id)
            .iter()
            .any(|line| line.contains(marker))
    });
    let entry = unclassified_for(&attached.connection_id)
        .into_iter()
        .find(|line| line.contains(marker))
        .expect("the record just waited for");

    assert!(
        !entry.contains(&long),
        "the whole 800-character name reached the log ({} chars)",
        entry.len()
    );
    assert!(
        entry.contains("...(truncated)"),
        "a shortened record has to say it is one: {entry}"
    );
    // Bounded, not merely shorter than what arrived: the 200 characters `tmux_cc` keeps,
    // plus the sentence and the connection id around them, are well inside this.
    assert!(
        entry.len() < 400,
        "the record is not bounded by this host ({} chars)",
        entry.len()
    );
}

#[test]
fn output_from_a_pane_this_connection_never_mapped_reaches_no_sink() {
    let Some(server) = TestServer::start("unmapped") else {
        return;
    };
    let cc = TmuxCc::new();
    let attached = cc
        .attach_with(server.spec("unmapped"), 80, 24, Events::default().sink())
        .unwrap();
    assert_eq!(
        attached.panes.len(),
        1,
        "one pane at attach, and the map holds exactly it"
    );
    let pane = attached.panes[0].clone();

    // Bind the one pane there is, and prove the binding before anything else happens:
    // a sink that was never wired could not receive the wrong bytes either, and this
    // test would pass while saying nothing.
    let received: Arc<Mutex<Vec<u8>>> = Arc::new(Mutex::new(Vec::new()));
    let sink = {
        let received = Arc::clone(&received);
        Arc::new(move |bytes: &[u8]| received.lock().unwrap().extend_from_slice(bytes))
    };
    assert!(server
        .tmux()
        .args([
            "send-keys",
            "-t",
            &pane.tmux_id,
            "echo mapped-pane-$((40 + 2))",
            "Enter",
        ])
        .status()
        .unwrap()
        .success());
    wait_until("the marker reached the mapped pane's screen", || {
        let out = server
            .tmux()
            .args(["capture-pane", "-p", "-t", &pane.tmux_id])
            .output()
            .unwrap();
        String::from_utf8_lossy(&out.stdout).contains("mapped-pane-42")
    });
    assert!(cc.open_pane(&pane.pane_id, sink).unwrap());
    wait_until("the mapped pane's sink is live", || {
        String::from_utf8_lossy(&received.lock().unwrap()).contains("mapped-pane-42")
    });

    // Now a pane this connection never mapped: a second client splits the window, and
    // tmux streams the new pane's output to every control client attached to the
    // session — this one included, which the raw protocol shows as `%output %1 …`.
    // Tervin minted no id for it and bound no sink to it, and it is not offered one
    // mid-session: stage one builds its panes at attach.
    let split = server
        .tmux()
        .args([
            "split-window",
            "-P",
            "-F",
            "#{pane_id}",
            "-t",
            &pane.window,
            "/bin/sh",
        ])
        .output()
        .unwrap();
    assert!(split.status.success());
    let unmapped = String::from_utf8_lossy(&split.stdout).trim().to_string();
    assert_ne!(unmapped, pane.tmux_id, "the split made a second pane");
    assert!(server
        .tmux()
        .args([
            "send-keys",
            "-t",
            &unmapped,
            "echo split-secret-42",
            "Enter"
        ])
        .status()
        .unwrap()
        .success());
    wait_until("the unmapped pane wrote its secret", || {
        let out = server
            .tmux()
            .args(["capture-pane", "-p", "-t", &unmapped])
            .output()
            .unwrap();
        String::from_utf8_lossy(&out.stdout).contains("split-secret-42")
    });

    // The barrier that makes the absence below a fact rather than a race. One reader
    // thread handles the stream in order, and tmux emitted the unmapped pane's output
    // before it emitted this — sent only after the capture above observed it on screen —
    // so a sink that has seen this line has already been past every `%output %1`.
    cc.write(&pane.pane_id, b"echo mapped-again-$((6 * 7))\r")
        .expect("the pane is routed")
        .expect("the write was accepted");
    wait_until("the mapped pane answered after the split", || {
        String::from_utf8_lossy(&received.lock().unwrap()).contains("mapped-again-42")
    });

    let text = String::from_utf8_lossy(&received.lock().unwrap()).into_owned();
    assert!(
        !text.contains("split-secret"),
        "output for an unmapped pane landed in a mapped pane's sink"
    );
}
