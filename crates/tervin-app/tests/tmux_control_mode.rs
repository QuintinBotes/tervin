//! The app side of tmux control mode, against a real tmux.
//!
//! `session-manager/tests/tmux_control.rs` proves the protocol client; these tests
//! prove what the app builds on it — the maps between tmux's names and Tervin's,
//! the single write door, the capture-then-live ordering an opened pane sees, and
//! the honesty of what is said when the stream ends. Same harness discipline: a
//! private socket in a tempdir, `-f /dev/null`, `kill-server` on drop, and an early
//! return on a machine with no tmux.

use std::path::PathBuf;
use std::process::Command;
use std::sync::{Arc, Mutex};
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
            for named in ["tmux 3.7c", "Block capture", "zellij", "detach"] {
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

    let cc = Arc::new(TmuxCc::new());
    let session = cc
        .attach_with(
            Attach {
                session: "wedged".to_string(),
                socket: None,
                config: None,
                binary: Some(fake),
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
