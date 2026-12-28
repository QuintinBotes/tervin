//! `daemon_status` against a real `tervin --tervin-daemon` on a socket in a throwaway
//! directory (spec 016 E7). Never the person's own daemon: every socket here is made by
//! the test, and the daemon it starts is killed by the pid it was started with.

use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Arc;
use std::time::{Duration, Instant};
use terminal_core::daemon::DaemonClient;
use terminal_core::PtyConfig;
use tervin_app::state::{probe_daemon, DaemonPane, DaemonStatus, Terminals};
use tervin_core::PaneId;

const PATIENCE: Duration = Duration::from_secs(20);

/// A short directory, because a Unix socket path is capped at 103 bytes.
struct Scratch(PathBuf);

impl Scratch {
    fn new() -> Self {
        let id = uuid::Uuid::new_v4().simple().to_string();
        let dir = std::env::temp_dir().join(format!("tds{}", &id[..8]));
        std::fs::create_dir_all(&dir).expect("a scratch directory");
        Self(dir)
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

struct Daemon(Child);

impl Daemon {
    fn start(socket: &Path, home: &Path) -> Self {
        let child = Command::new(env!("CARGO_BIN_EXE_tervin"))
            .arg("--tervin-daemon")
            .arg(socket)
            .env("HOME", home)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .expect("the daemon binary starts");
        let deadline = Instant::now() + PATIENCE;
        while UnixStream::connect(socket).is_err() {
            assert!(Instant::now() < deadline, "the daemon never listened");
            std::thread::sleep(Duration::from_millis(25));
        }
        Self(child)
    }
}

impl Drop for Daemon {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

#[test]
fn a_running_daemon_answers_with_its_panes() {
    let scratch = Scratch::new();
    let socket = scratch.0.join("d.sock");
    let _daemon = Daemon::start(&socket, &scratch.0);

    // A pane opened over another connection: the list is every pane the daemon owns.
    let other = DaemonClient::connect(&socket).expect("a second client connects");
    let pane = PaneId::new();
    other
        .spawn(
            PtyConfig::command(
                pane.clone(),
                "/bin/sh",
                vec!["-c".to_string(), "sleep 30".to_string()],
                Some(scratch.0.display().to_string()),
            ),
            Arc::new(|_| {}),
        )
        .expect("the daemon opens a pane");

    let terminals = Terminals::connect(&socket);
    match terminals.daemon_status() {
        DaemonStatus::Daemon {
            socket: said,
            reachable,
            panes,
            error,
        } => {
            assert!(reachable, "{error:?}");
            assert_eq!(said, socket.display().to_string());
            assert_eq!(error, None);
            assert!(
                panes.contains(&DaemonPane {
                    pane_id: pane.as_str().to_string(),
                    alive: true
                }),
                "{panes:?}"
            );
        }
        other => panic!("a connected window answered {other:?}"),
    }
}

#[test]
fn a_socket_nobody_listens_on_answers_unreachable_and_never_connected() {
    let scratch = Scratch::new();
    let socket = scratch.0.join("d.sock");

    // Asked directly: nothing listens, so nothing is reached.
    match probe_daemon(&socket, Duration::from_secs(2)) {
        DaemonStatus::Daemon {
            reachable, error, ..
        } => {
            assert!(!reachable);
            assert!(error.is_some());
        }
        other => panic!("{other:?}"),
    }

    // A window that connected, whose daemon then went: unreachable now, not connected.
    let daemon = Daemon::start(&socket, &scratch.0);
    let terminals = Terminals::connect(&socket);
    drop(daemon);
    match terminals.daemon_status() {
        DaemonStatus::Daemon {
            reachable, panes, ..
        } => {
            assert!(!reachable);
            assert!(panes.is_empty());
        }
        other => panic!("{other:?}"),
    }
}

#[test]
fn a_daemon_that_does_not_answer_is_asked_once_at_a_time() {
    let scratch = Scratch::new();
    let socket = scratch.0.join("d.sock");
    // Accepts, and never says hello.
    let listener = std::os::unix::net::UnixListener::bind(&socket).expect("a socket");
    let held = std::thread::spawn(move || listener.accept().map(|(stream, _)| stream));

    let started = Instant::now();
    match probe_daemon(&socket, Duration::from_millis(500)) {
        DaemonStatus::Daemon {
            reachable, error, ..
        } => {
            assert!(!reachable);
            assert!(error.unwrap().contains("did not answer within"));
        }
        other => panic!("{other:?}"),
    }
    assert!(started.elapsed() < Duration::from_secs(2));
    // The first question is still waiting on its thread, so no second connection is made.
    match probe_daemon(&socket, Duration::from_millis(500)) {
        DaemonStatus::Daemon { error, .. } => {
            assert!(error
                .unwrap()
                .contains("has not answered the last question"));
        }
        other => panic!("{other:?}"),
    }
    drop(held);
}

#[test]
fn in_process_ptys_answer_no_daemon() {
    assert_eq!(
        Terminals::in_process("No daemon is listening.").daemon_status(),
        DaemonStatus::NoDaemon {
            reason: "No daemon is listening.".to_string()
        }
    );
}

/// #1043: a daemon that finds nobody behind its socket removes the file, so a word of a message must
/// never name one.
#[test]
fn a_hidden_flag_in_a_message_starts_nothing_and_deletes_nothing() {
    let scratch = Scratch::new();
    let notes = scratch.0.join("notes.txt");
    std::fs::write(&notes, "kept").unwrap();
    for flag in ["--tervin-daemon", "--tervin-hook"] {
        let mut sent = Command::new(env!("CARGO_BIN_EXE_tervin"))
            .args(["ctl", "send-text", "some-pane", "--", flag])
            .arg(&notes)
            .env("HOME", &scratch.0)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        let deadline = Instant::now() + PATIENCE;
        let status = loop {
            if let Some(status) = sent.try_wait().unwrap() {
                break Some(status);
            }
            if Instant::now() > deadline {
                break None;
            }
            std::thread::sleep(Duration::from_millis(25));
        };
        let _ = sent.kill();
        let _ = sent.wait();
        assert_eq!(
            std::fs::read_to_string(&notes).ok().as_deref(),
            Some("kept"),
            "{flag}"
        );
        // What `tervin ctl` ends with where no Tervin listens, or for words it does not take.
        let code = status.and_then(|status| status.code());
        assert!(matches!(code, Some(2 | 3)), "{flag}: {code:?}");
    }
}
