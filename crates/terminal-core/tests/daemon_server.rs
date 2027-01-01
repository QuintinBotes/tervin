//! The supervisor, over a real socket, against real shells.
//!
//! Every test here binds an actual `UnixListener`, connects a client that speaks
//! the wire protocol by hand, and drives `/bin/sh`. Nothing is mocked: the claim
//! being tested is that a pane opened through the socket behaves like a pane, and
//! a fake PTY or an in-process shortcut would answer a different question.
//!
//! The one that matters most is `a_client_that_disconnects_does_not_kill_the_pane`.
//! `PtySession`'s `Drop` kills the child, so "the pane survived" is a claim about
//! ownership, not about bookkeeping — and the only proof that it is the *same*
//! child is its pid, which is why the shells here print `$$`.
//!
//! The last one in the file is not about a feature. It holds two connections on one
//! live pane at the same moment and asserts the daemon prefers neither of them, which
//! is all that is settled about a second window: the fan-out works, and nothing
//! decides who would own the pane if it were used.

use std::collections::VecDeque;
use std::io::{Read, Write};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use tempfile::TempDir;
use terminal_core::daemon::protocol::{
    encode_control, encode_input, ControlMessage, Decoder, Message, PaneStatus, Request,
    SpawnConfig, MAX_FRAME_BYTES, PROTOCOL_VERSION,
};
use terminal_core::daemon::server::lock_path;
use terminal_core::daemon::{Supervisor, SupervisorError};
use tervin_core::PaneId;

/// How long to wait for a real shell to say something.
///
/// Generous for the same reason `pty_roundtrip.rs` is: a shell on a real machine
/// may source a large amount of the user's own configuration first, and input is
/// held until the child has taken the terminal over.
const TIMEOUT: Duration = Duration::from_secs(20);

/// How long a single read from the daemon may block before the deadline is
/// re-checked.
const POLL: Duration = Duration::from_millis(50);

// ------------------------------------------------------------------- the client

/// A client that speaks the protocol by hand.
///
/// Deliberately not a library client: this slice builds the server half, and a
/// test that drove it through code written in the same commit would prove the two
/// agree rather than that either is right.
struct RawClient {
    stream: UnixStream,
    decoder: Decoder,
    ready: VecDeque<Message>,
    /// Output bytes from every chunk, in arrival order. Each test drives one pane,
    /// so a single buffer is unambiguous.
    output: Vec<u8>,
    /// Every control message seen, in order.
    controls: Vec<ControlMessage>,
    eof: bool,
    /// Bytes per read, and how long to wait between reads.
    ///
    /// Only the backlog test changes these: to make the daemon's queue fill, the
    /// client has to be slower than a pane writing at memory speed.
    read_piece: usize,
    dawdle: Duration,
}

impl RawClient {
    fn connect(socket: &Path) -> Self {
        let stream = UnixStream::connect(socket).expect("could not connect to the daemon");
        stream
            .set_read_timeout(Some(POLL))
            .expect("could not set a read timeout");
        Self {
            stream,
            decoder: Decoder::new(),
            ready: VecDeque::new(),
            output: Vec::new(),
            controls: Vec::new(),
            eof: false,
            read_piece: 64 * 1024,
            dawdle: Duration::ZERO,
        }
    }

    fn send(&mut self, message: &ControlMessage) {
        let mut wire = Vec::new();
        encode_control(message, &mut wire).expect("could not encode a control message");
        self.stream
            .write_all(&wire)
            .expect("could not write to the daemon");
    }

    fn send_input(&mut self, pane_id: &PaneId, bytes: &[u8]) {
        let mut wire = Vec::new();
        encode_input(pane_id, bytes, &mut wire).expect("could not encode an input frame");
        self.stream
            .write_all(&wire)
            .expect("could not write to the daemon");
    }

    /// Exchange hellos, which the protocol requires before anything else.
    fn handshake(&mut self) {
        self.send(&ControlMessage::Hello {
            protocol: PROTOCOL_VERSION,
        });
        match self.expect_control() {
            ControlMessage::Hello { protocol } => assert_eq!(
                protocol, PROTOCOL_VERSION,
                "the daemon greeted with a protocol version this build does not speak"
            ),
            other => panic!("expected the daemon's hello, got {other:?}"),
        }
    }

    /// The next message, or `None` once the stream ends or the deadline passes.
    fn next_message(&mut self, deadline: Instant) -> Option<Message> {
        loop {
            if let Some(message) = self.ready.pop_front() {
                return Some(message);
            }
            if self.eof || Instant::now() >= deadline {
                return None;
            }
            if !self.dawdle.is_zero() {
                std::thread::sleep(self.dawdle);
            }
            let mut buf = vec![0u8; self.read_piece];
            match self.stream.read(&mut buf) {
                Ok(0) => self.eof = true,
                Ok(read) => {
                    self.decoder.feed(&buf[..read]);
                    while let Some(message) = self
                        .decoder
                        .next_message()
                        .expect("the daemon sent something this build cannot decode")
                    {
                        self.ready.push_back(message);
                    }
                }
                Err(err)
                    if matches!(
                        err.kind(),
                        std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut
                    ) => {}
                Err(err) => panic!("could not read from the daemon: {err}"),
            }
        }
    }

    /// Pull messages until one is a control message, keeping any output seen.
    fn expect_control(&mut self) -> ControlMessage {
        let deadline = Instant::now() + TIMEOUT;
        while let Some(message) = self.next_message(deadline) {
            match message {
                Message::Control(control) => {
                    self.controls.push(control.clone());
                    return control;
                }
                Message::Chunk(chunk) => self.output.extend_from_slice(&chunk.bytes),
                Message::Input { .. } => panic!("the daemon sent an input frame"),
            }
        }
        panic!("the daemon sent no control message within {TIMEOUT:?}");
    }

    fn expect_panes(&mut self) -> Vec<PaneStatus> {
        match self.expect_control() {
            ControlMessage::Panes { panes } => panes,
            ControlMessage::Refused { reason, .. } => panic!("the daemon refused: {reason}"),
            other => panic!("expected a pane list, got {other:?}"),
        }
    }

    /// Collect output until `done` is satisfied, or the deadline passes.
    ///
    /// Returns what was collected either way, so a failing assertion can show what
    /// the shell actually said.
    fn output_until(&mut self, done: impl Fn(&str) -> bool) -> String {
        let deadline = Instant::now() + TIMEOUT;
        loop {
            let text = String::from_utf8_lossy(&self.output).to_string();
            if done(&text) {
                return text;
            }
            match self.next_message(deadline) {
                Some(Message::Chunk(chunk)) => self.output.extend_from_slice(&chunk.bytes),
                Some(Message::Control(control)) => self.controls.push(control),
                Some(Message::Input { .. }) => panic!("the daemon sent an input frame"),
                None => return String::from_utf8_lossy(&self.output).to_string(),
            }
        }
    }

    /// Read until the daemon hangs up, returning every control message seen.
    fn drain_to_end(&mut self) -> Vec<ControlMessage> {
        let deadline = Instant::now() + TIMEOUT;
        while let Some(message) = self.next_message(deadline) {
            match message {
                Message::Control(control) => self.controls.push(control),
                Message::Chunk(chunk) => self.output.extend_from_slice(&chunk.bytes),
                Message::Input { .. } => panic!("the daemon sent an input frame"),
            }
        }
        assert!(
            self.eof,
            "the daemon did not hang up within {TIMEOUT:?}; it sent {} control messages",
            self.controls.len()
        );
        assert_eq!(
            self.decoder.buffered(),
            0,
            "the connection ended part-way through a message"
        );
        self.controls.clone()
    }
}

// ------------------------------------------------------------------- fixtures

/// A socket path inside a temporary directory.
///
/// The name is one character because a Unix socket path is capped near 104 bytes,
/// far below `PATH_MAX`, and a temporary directory has already spent half of it.
fn socket_in(dir: &TempDir) -> PathBuf {
    dir.path().join("d.sock")
}

fn shell(pane_id: &PaneId, script: &str) -> SpawnConfig {
    SpawnConfig {
        pane_id: pane_id.clone(),
        program: "/bin/sh".to_string(),
        args: vec!["-c".to_string(), script.to_string()],
        cwd: Some(std::env::temp_dir().display().to_string()),
        env: Vec::new(),
        cols: 80,
        rows: 24,
        term: "xterm-256color".to_string(),
        mark_key_dir: None,
        graphemes: false,
    }
}

/// Open a pane and wait for the daemon's answer.
fn open_pane(client: &mut RawClient, pane_id: &PaneId, script: &str) {
    client.send(&ControlMessage::Spawn {
        config: shell(pane_id, script),
    });
    let panes = client.expect_panes();
    let child = panes.first().and_then(|pane| pane.child);
    assert!(
        child.is_some(),
        "a spawn is answered with its child: {panes:?}"
    );
    assert_eq!(
        panes,
        vec![PaneStatus {
            pane_id: pane_id.clone(),
            alive: true,
            child,
            secure_input: false,
            size: Some((80, 24)),
            watchers: Some(1),
            holds: true,
        }],
        "a spawn is answered with the pane it opened"
    );
}

/// Join a pane another connection opened, and read through to the end of the replay.
///
/// The daemon answers an attach with the pane, then whatever it had buffered, then
/// the boundary. Stopping at the boundary here is what lets a later `output_until`
/// be a claim about *live* output rather than about the replay that preceded it.
fn attach_pane(client: &mut RawClient, pane_id: &PaneId) {
    client.send(&ControlMessage::Attach {
        pane_id: pane_id.clone(),
        size: None,
    });
    let panes = client.expect_panes();
    let child = panes.first().and_then(|pane| pane.child);
    assert!(
        child.is_some(),
        "an attach is answered with the child: {panes:?}"
    );
    assert_eq!(
        panes,
        vec![PaneStatus {
            pane_id: pane_id.clone(),
            alive: true,
            child,
            secure_input: false,
            size: Some((80, 24)),
            watchers: panes[0].watchers,
            holds: true,
        }],
        "an attach to a live pane is answered with that pane"
    );
    match client.expect_control() {
        ControlMessage::Replayed { pane_id: ended, .. } => assert_eq!(
            &ended, pane_id,
            "the replay boundary named a different pane than the attach"
        ),
        other => panic!("expected the replay boundary, got {other:?}"),
    }
}

/// Wait for a condition the daemon reaches on its own threads.
fn wait_until(what: &str, mut ready: impl FnMut() -> bool) {
    let deadline = Instant::now() + TIMEOUT;
    while Instant::now() < deadline {
        if ready() {
            return;
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    panic!("{what} did not happen within {TIMEOUT:?}");
}

/// The pid a `tick <pid>` line reports.
///
/// Looked for anywhere in a line: a replay moves the cursor before it writes the first one.
fn pid_in(text: &str) -> &str {
    text.lines()
        .find_map(|line| line.split_once("tick "))
        .map(|(_, pid)| pid.trim())
        .unwrap_or_else(|| panic!("no `tick <pid>` line in: {text:?}"))
}

// ---------------------------------------------------------------------- tests

#[test]
fn a_write_reaches_the_child_and_its_reply_comes_back_through_the_protocol() {
    let dir = TempDir::new().expect("could not make a temporary directory");
    let socket = socket_in(&dir);
    let _supervisor = Supervisor::bind(&socket).expect("could not bind the daemon socket");

    let mut client = RawClient::connect(&socket);
    client.handshake();

    let pane = PaneId::from("pane_echo");
    open_pane(&mut client, &pane, "read x; echo got-$x");

    client.send_input(&pane, b"tervin\n");

    // `got-` is on the front so the pty's own echo of what was typed cannot pass
    // for the shell having run.
    let text = client.output_until(|text| text.contains("got-tervin"));
    assert!(
        text.contains("got-tervin"),
        "the child never saw the write; it said {text:?}"
    );

    match client.expect_control() {
        ControlMessage::Exited { pane_id, exit_code } => {
            assert_eq!(pane_id, pane);
            assert_eq!(
                exit_code,
                Some(0),
                "the daemon reports the child's own status, not a guess"
            );
        }
        other => panic!("expected the child's exit, got {other:?}"),
    }
}

#[test]
fn a_resize_is_seen_by_the_child() {
    let dir = TempDir::new().expect("could not make a temporary directory");
    let socket = socket_in(&dir);
    let _supervisor = Supervisor::bind(&socket).expect("could not bind the daemon socket");

    let mut client = RawClient::connect(&socket);
    client.handshake();

    let pane = PaneId::from("pane_resize");
    // Opened at 80x24 and asked about after the resize, so the answer cannot be
    // the size it was spawned with.
    open_pane(&mut client, &pane, "read x; stty size");

    client.send(&ControlMessage::Resize {
        pane_id: pane.clone(),
        cols: 100,
        rows: 40,
    });
    client.send_input(&pane, b"go\n");

    let text = client.output_until(|text| text.contains("40 100"));
    assert!(
        text.contains("40 100"),
        "the child's terminal was not resized; `stty size` said {text:?}"
    );
}

#[test]
fn a_client_that_disconnects_does_not_kill_the_pane() {
    let dir = TempDir::new().expect("could not make a temporary directory");
    let socket = socket_in(&dir);
    let supervisor = Supervisor::bind(&socket).expect("could not bind the daemon socket");

    let pane = PaneId::from("pane_survivor");
    let first_pid;
    {
        let mut client = RawClient::connect(&socket);
        client.handshake();
        open_pane(
            &mut client,
            &pane,
            "while :; do printf 'tick %s\\n' \"$$\"; sleep 1; done",
        );
        let text = client.output_until(|text| text.contains("tick "));
        first_pid = pid_in(&text).to_string();
        // Dropping the connection is what a crashed or reloaded app looks like
        // from here.
    }

    wait_until("the daemon noticing the disconnect", || {
        supervisor.client_count() == 0
    });
    assert!(
        supervisor.pane_ids().contains(&pane),
        "the pane was closed when its client went away"
    );

    let mut client = RawClient::connect(&socket);
    client.handshake();
    client.send(&ControlMessage::List);
    let listed = client.expect_panes();
    // Spec 040, Part B: the child a later connection is told about is the shell that printed
    // its own `$$`, the one a reconnecting client has to recognise.
    let child = listed.first().and_then(|pane| pane.child);
    assert_eq!(
        child.map(|child| child.pid.to_string()),
        Some(first_pid.clone()),
        "the list named a different child than the one the pane runs"
    );
    assert_eq!(
        listed,
        vec![PaneStatus {
            pane_id: pane.clone(),
            alive: true,
            child,
            secure_input: false,
            size: Some((80, 24)),
            watchers: Some(0),
            holds: true,
        }],
        "the daemon lost track of a pane it is still running"
    );

    client.send(&ControlMessage::Attach {
        pane_id: pane.clone(),
        size: None,
    });
    assert_eq!(
        client.expect_panes(),
        vec![PaneStatus {
            pane_id: pane.clone(),
            alive: true,
            child,
            secure_input: false,
            size: Some((80, 24)),
            watchers: Some(1),
            holds: true,
        }]
    );

    let text = client.output_until(|text| text.contains("tick "));
    assert_eq!(
        pid_in(&text),
        first_pid,
        "the pane is producing output, but from a different child than before"
    );
}

#[test]
fn closing_a_pane_ends_the_child_and_a_later_attach_is_told_why_it_is_gone() {
    let dir = TempDir::new().expect("could not make a temporary directory");
    let socket = socket_in(&dir);
    let supervisor = Supervisor::bind(&socket).expect("could not bind the daemon socket");

    let mut client = RawClient::connect(&socket);
    client.handshake();

    let pane = PaneId::from("pane_closed");
    open_pane(
        &mut client,
        &pane,
        "while :; do printf 'tick\\n'; sleep 1; done",
    );
    client.output_until(|text| text.contains("tick"));

    client.send(&ControlMessage::Close {
        pane_id: pane.clone(),
    });
    match client.expect_control() {
        ControlMessage::Exited { pane_id, .. } => assert_eq!(pane_id, pane),
        other => panic!("expected the child's exit, got {other:?}"),
    }
    wait_until("the closed pane being reaped", || {
        supervisor.pane_ids().is_empty()
    });

    // The pane is gone, and this is the difference between "it finished" and "it
    // never existed" — which a client cannot tell apart from a refusal.
    client.send(&ControlMessage::Attach {
        pane_id: pane.clone(),
        size: None,
    });
    assert_eq!(
        client.expect_panes(),
        vec![PaneStatus {
            pane_id: pane.clone(),
            alive: false,
            child: None,
            secure_input: false,
            size: None,
            watchers: None,
            holds: true,
        }]
    );
    match client.expect_control() {
        ControlMessage::Exited { pane_id, .. } => assert_eq!(pane_id, pane),
        other => panic!("expected the recorded exit, got {other:?}"),
    }
}

#[test]
fn input_for_a_pane_the_daemon_does_not_have_is_refused_rather_than_swallowed() {
    let dir = TempDir::new().expect("could not make a temporary directory");
    let socket = socket_in(&dir);
    let _supervisor = Supervisor::bind(&socket).expect("could not bind the daemon socket");

    let mut client = RawClient::connect(&socket);
    client.handshake();

    let pane = PaneId::from("pane_absent");
    client.send_input(&pane, b"ls\n");

    match client.expect_control() {
        ControlMessage::Refused { reason, .. } => assert!(
            reason.contains("pane_absent"),
            "the refusal does not say which pane the input was lost for: {reason}"
        ),
        other => panic!("expected a refusal, got {other:?}"),
    }
}

/// A pane whose program never reads, with its input gate already open.
///
/// The gate holds input for the first moments of a pane's life, so a write that early
/// proves nothing about a write to the terminal. The echo of one byte is the terminal
/// itself answering: canonical mode echoes what it accepted, and it accepted this.
fn open_a_pane_that_never_reads(client: &mut RawClient, pane_id: &PaneId) {
    // Ten minutes, so no wait in this file can be rescued by the child exiting.
    open_pane(client, pane_id, "exec sleep 600");
    client.send_input(pane_id, b"@");
    let text = client.output_until(|text| text.contains('@'));
    assert!(
        text.contains('@'),
        "the terminal never echoed, so the gate may still be shut: {text:?}"
    );
}

/// Whole lines, because that is what fills a terminal nobody reads: in canonical mode
/// the kernel discards a line that runs past its limit and blocks on finished ones.
fn lines_of_input(bytes: usize) -> Vec<u8> {
    let line = [b"a".repeat(63), b"\n".to_vec()].concat();
    line.repeat(bytes / line.len())
}

#[test]
fn a_pane_whose_program_is_not_reading_does_not_stop_input_to_another() {
    let dir = TempDir::new().expect("could not make a temporary directory");
    let socket = socket_in(&dir);
    let _supervisor = Supervisor::bind(&socket).expect("could not bind the daemon socket");

    let mut client = RawClient::connect(&socket);
    client.handshake();

    let stuck = PaneId::from("pane_stuck");
    open_a_pane_that_never_reads(&mut client, &stuck);
    let other = PaneId::from("pane_other");
    open_pane(&mut client, &other, "read x; echo size-$(stty size)");

    client.send_input(&stuck, &lines_of_input(64 * 1024));
    client.send(&ControlMessage::Resize {
        pane_id: other.clone(),
        cols: 100,
        rows: 40,
    });
    client.send_input(&other, b"go\n");

    let text = client.output_until(|text| text.contains("size-40 100"));
    assert!(
        text.contains("size-40 100"),
        "a pane that is not reading held up the resize and the input of another: the \
         other pane said {:?}",
        text.replace("a".repeat(63).as_str(), "")
    );
}

#[test]
fn input_to_a_pane_that_stopped_reading_is_refused_past_the_bound_and_says_how_much() {
    let dir = TempDir::new().expect("could not make a temporary directory");
    let socket = socket_in(&dir);
    let _supervisor = Supervisor::bind(&socket).expect("could not bind the daemon socket");

    let mut client = RawClient::connect(&socket);
    client.handshake();

    let stuck = PaneId::from("pane_stuck");
    open_a_pane_that_never_reads(&mut client, &stuck);

    // One frame, or two if they arrive together, is taken by the writer and sits in a
    // terminal nobody reads. Four more are the bound exactly, so the seventh is past it
    // whichever way that went.
    let frame = lines_of_input(MAX_FRAME_BYTES);
    for _ in 0..7 {
        client.send_input(&stuck, &frame);
    }

    let deadline = Instant::now() + TIMEOUT;
    let reason = loop {
        match client.next_message(deadline) {
            Some(Message::Control(ControlMessage::Refused { reason, .. })) => break reason,
            Some(_) => {}
            None => panic!("input past the bound vanished without a refusal"),
        }
    };
    assert!(
        reason.contains("pane_stuck") && reason.contains(&frame.len().to_string()),
        "the refusal does not name the pane and how many bytes were not written: {reason}"
    );
}

#[test]
fn a_client_that_stops_reading_is_told_it_lost_output_instead_of_being_shown_a_prefix() {
    let dir = TempDir::new().expect("could not make a temporary directory");
    let socket = socket_in(&dir);
    let _supervisor = Supervisor::bind(&socket).expect("could not bind the daemon socket");

    let mut client = RawClient::connect(&socket);
    client.handshake();

    let pane = PaneId::from("pane_flood");
    open_pane(&mut client, &pane, "cat /dev/zero");

    // Nothing is read at all, for longer than the panes behind it are made to wait (#1073). One
    // that is only slow is waited for: `a_client_slower_than_its_pane_is_waited_for`.
    std::thread::sleep(terminal_core::hold::LEASE + Duration::from_secs(1));

    let controls = client.drain_to_end();
    let last = controls
        .last()
        .unwrap_or_else(|| panic!("the daemon hung up without saying anything"));
    match last {
        ControlMessage::Refused { reason, .. } => assert!(
            reason.contains("the output it had not read is gone"),
            "the client was disconnected without being told it had lost output: {reason}"
        ),
        other => panic!("expected a refusal explaining the disconnect, got {other:?}"),
    }
}

/// Everything `client` is sent of `pane`, up to its exit.
fn output_until_exit(client: &mut RawClient, pane: &PaneId) -> Vec<u8> {
    let deadline = Instant::now() + Duration::from_secs(60);
    // With what came before the answer that opened it.
    let mut output = std::mem::take(&mut client.output);
    loop {
        match client.next_message(deadline) {
            Some(Message::Chunk(chunk)) => output.extend(chunk.bytes),
            Some(Message::Control(ControlMessage::Exited { pane_id, .. })) if pane_id == *pane => {
                return output
            }
            Some(Message::Control(ControlMessage::Refused { reason, .. })) => panic!("{reason}"),
            Some(_) => {}
            None => panic!("no exit came after {} bytes", output.len()),
        }
    }
}

#[test]
fn a_client_slower_than_its_pane_is_waited_for() {
    let dir = TempDir::new().expect("could not make a temporary directory");
    let socket = socket_in(&dir);
    let _supervisor = Supervisor::bind(&socket).expect("could not bind the daemon socket");
    let mut client = RawClient::connect(&socket);
    client.handshake();

    // Three times what is queued for a connection, read at a few MB a second.
    let pane = PaneId::from("pane_fast");
    // `-opost`, because the macOS terminal driver writes some `\r` twice when it is full.
    open_pane(&mut client, &pane, "stty -opost; seq -f %.0f 1 3000000");
    client.read_piece = 16 * 1024;
    client.dawdle = Duration::from_millis(1);

    let output = output_until_exit(&mut client, &pane);
    let whole: String = (1..=3_000_000).map(|n| format!("{n}\n")).collect();
    assert!(
        output == whole.as_bytes(),
        "{} bytes arrived of {}, or not in order",
        output.len(),
        whole.len()
    );
}

#[test]
fn a_quiet_pane_beside_a_busy_one_is_not_made_to_wait_with_it() {
    let dir = TempDir::new().expect("could not make a temporary directory");
    let socket = socket_in(&dir);
    let _supervisor = Supervisor::bind(&socket).expect("could not bind the daemon socket");
    let mut behind = RawClient::connect(&socket);
    behind.handshake();
    let quiet = PaneId::from("pane_quiet");
    open_pane(&mut behind, &quiet, "exec cat");
    open_pane(&mut behind, &PaneId::from("pane_busy"), "cat /dev/zero");
    // Reads nothing more, so its queue is over the mark and stays there.
    std::thread::sleep(Duration::from_secs(1));

    let mut other = RawClient::connect(&socket);
    other.handshake();
    attach_pane(&mut other, &quiet);
    let asked = Instant::now();
    for word in ["one", "two", "three"] {
        other.send_input(&quiet, format!("{word}\n").as_bytes());
        other.output_until(|output| output.contains(word));
    }
    assert!(
        asked.elapsed() < Duration::from_secs(3),
        "it waited with it"
    );
}

#[test]
fn a_client_that_reads_one_large_frame_slowly_is_not_taken_for_one_that_stopped() {
    let dir = TempDir::new().expect("could not make a temporary directory");
    let socket = socket_in(&dir);
    let _supervisor = Supervisor::bind(&socket).expect("could not bind the daemon socket");
    let mut client = RawClient::connect(&socket);
    client.handshake();
    // Inside synchronized output, so the pump hands over a whole batch at a time.
    let pane = PaneId::from("pane_slow");
    open_pane(&mut client, &pane, "printf '\\033[?2026h'; cat /dev/zero");
    client.read_piece = 4 * 1024;
    client.dawdle = Duration::from_millis(100);

    // Past the lease, when the pane goes on and the daemon looks at how long nothing was taken.
    let deadline = Instant::now() + terminal_core::hold::LEASE + Duration::from_secs(4);
    while let Some(message) = client.next_message(deadline) {
        if let Message::Control(ControlMessage::Refused { reason, .. }) = message {
            panic!("{reason}");
        }
    }
    assert!(!client.eof, "the daemon hung up");
}

#[test]
fn closing_a_program_that_closed_its_terminal_ends_it_and_holds_nobody_up() {
    let dir = TempDir::new().expect("could not make a temporary directory");
    let socket = socket_in(&dir);
    let _supervisor = Supervisor::bind(&socket).expect("could not bind the daemon socket");
    let mut client = RawClient::connect(&socket);
    client.handshake();
    let (gone, quiet) = (PaneId::from("pane_gone"), PaneId::from("pane_quiet"));
    open_pane(&mut client, &quiet, "exec cat");
    open_pane(
        &mut client,
        &gone,
        "exec sleep 30 </dev/null >/dev/null 2>&1",
    );
    // Long enough for the reader to have seen the terminal close.
    std::thread::sleep(Duration::from_millis(500));
    let asked = Instant::now();
    client.send(&ControlMessage::Close {
        pane_id: gone.clone(),
    });
    client.send_input(&quiet, b"still here\n");
    client.output_until(|output| output.contains("still here"));
    // Its exit may have come before that.
    let over = |said: &ControlMessage| matches!(said, ControlMessage::Exited { pane_id, .. } if *pane_id == gone);
    if !client.controls.iter().any(over) {
        output_until_exit(&mut client, &gone);
    }
    assert!(asked.elapsed() < Duration::from_secs(5), "it waited for it");
}

#[test]
fn a_connection_that_ends_lets_go_of_the_panes_it_held() {
    let dir = TempDir::new().expect("could not make a temporary directory");
    let socket = socket_in(&dir);
    let _supervisor = Supervisor::bind(&socket).expect("could not bind the daemon socket");
    let mut holder = RawClient::connect(&socket);
    holder.handshake();
    let pane = PaneId::from("pane_held");
    open_pane(&mut holder, &pane, "read go; seq 1 200000; echo over");
    let mut other = RawClient::connect(&socket);
    other.handshake();
    attach_pane(&mut other, &pane);

    holder.send(&ControlMessage::Hold {
        pane_id: pane.clone(),
        on: true,
    });
    // Answered after the hold is taken, because one connection's messages are read in order.
    holder.send(&ControlMessage::List);
    holder.expect_panes();
    holder.send_input(&pane, b"\n");
    std::thread::sleep(Duration::from_millis(500));
    drop(holder);

    let left = Instant::now();
    let output = output_until_exit(&mut other, &pane);
    assert!(left.elapsed() < terminal_core::hold::LEASE / 2);
    assert!(output.ends_with(b"over\r\n"));
}

#[test]
fn a_client_speaking_a_different_protocol_version_is_refused_and_told_both_numbers() {
    let dir = TempDir::new().expect("could not make a temporary directory");
    let socket = socket_in(&dir);
    let _supervisor = Supervisor::bind(&socket).expect("could not bind the daemon socket");

    let mut client = RawClient::connect(&socket);
    client.send(&ControlMessage::Hello {
        protocol: PROTOCOL_VERSION + 1,
    });

    let controls = client.drain_to_end();
    let last = controls
        .last()
        .unwrap_or_else(|| panic!("the daemon hung up without saying why"));
    match last {
        ControlMessage::Refused { reason, .. } => {
            assert!(
                reason.contains(&PROTOCOL_VERSION.to_string())
                    && reason.contains(&(PROTOCOL_VERSION + 1).to_string()),
                "a version refusal has to name both versions: {reason}"
            );
        }
        other => panic!("expected a refusal, got {other:?}"),
    }
}

#[test]
fn an_app_from_the_protocol_2_release_is_refused_not_half_understood() {
    // The concrete skew this build creates, not a hypothetical offset: protocol 3
    // added `ShellSignal::Progress` to the chunk metadata, and a v2 app reading a
    // v3 daemon's frames would fail to parse whole chunks the moment a program
    // reported progress — a pane that looks live and goes quiet mid-stream. The
    // refusal has to land at the handshake, before any pane exists to feed.
    let dir = TempDir::new().expect("could not make a temporary directory");
    let socket = socket_in(&dir);
    let supervisor = Supervisor::bind(&socket).expect("could not bind the daemon socket");

    let mut client = RawClient::connect(&socket);
    client.send(&ControlMessage::Hello { protocol: 2 });

    let controls = client.drain_to_end();
    let last = controls
        .last()
        .unwrap_or_else(|| panic!("the daemon hung up without saying why"));
    match last {
        ControlMessage::Refused { reason, .. } => assert!(
            reason.contains("2") && reason.contains(&PROTOCOL_VERSION.to_string()),
            "the skew message has to name the old release's version and this one's: {reason}"
        ),
        other => panic!("expected a refusal, got {other:?}"),
    }
    assert!(
        supervisor.pane_ids().is_empty(),
        "a pane was opened for an app from another release"
    );
}

#[test]
fn an_app_from_the_release_before_pane_child_pids_is_refused_not_half_understood() {
    // Protocol 6 added `PaneStatus::child` (spec 040, Part B). A v5 peer would see no child in
    // any pane, which is about its build and not the panes, so the skew is refused at hello.
    // The literal 5 is the release this change leaves behind.
    let dir = TempDir::new().expect("could not make a temporary directory");
    let socket = socket_in(&dir);
    let supervisor = Supervisor::bind(&socket).expect("could not bind the daemon socket");

    let mut client = RawClient::connect(&socket);
    client.send(&ControlMessage::Hello { protocol: 5 });

    let controls = client.drain_to_end();
    match controls.last() {
        Some(ControlMessage::Refused { reason, .. }) => assert!(
            reason.contains("5") && reason.contains(&PROTOCOL_VERSION.to_string()),
            "the skew message has to name the old release's version and this one's: {reason}"
        ),
        other => panic!("expected a refusal, got {other:?}"),
    }
    assert!(
        supervisor.pane_ids().is_empty(),
        "a pane was opened for an app from another release"
    );
}

#[test]
fn an_app_from_the_release_before_screen_replays_is_refused_not_half_understood() {
    // Protocol 7 made a replay a screen (#336). A v6 app would write its own lines over a
    // full-screen program's, and its attach says no size to lay the screen out for. The
    // literal 6 is the release this change leaves behind.
    let dir = TempDir::new().expect("could not make a temporary directory");
    let socket = socket_in(&dir);
    let supervisor = Supervisor::bind(&socket).expect("could not bind the daemon socket");

    let mut client = RawClient::connect(&socket);
    client.send(&ControlMessage::Hello { protocol: 6 });

    let controls = client.drain_to_end();
    match controls.last() {
        Some(ControlMessage::Refused { reason, .. }) => assert!(
            reason.contains("6") && reason.contains(&PROTOCOL_VERSION.to_string()),
            "the skew message has to name the old release's version and this one's: {reason}"
        ),
        other => panic!("expected a refusal, got {other:?}"),
    }
    assert!(
        supervisor.pane_ids().is_empty(),
        "a pane was opened for an app from another release"
    );
}

#[test]
fn an_app_from_the_release_before_program_status_is_refused_not_half_understood() {
    // Protocol 4 added `ShellSignal::ProgramStatus` to the chunk metadata. A v3 app
    // reading a v4 daemon's frames would fail to parse whole chunks the moment a
    // program reported its status, which for a coding agent is every turn. The
    // literal 3 is the release this change leaves behind, so the test keeps its
    // meaning when a later change takes the number after 4.
    let dir = TempDir::new().expect("could not make a temporary directory");
    let socket = socket_in(&dir);
    let supervisor = Supervisor::bind(&socket).expect("could not bind the daemon socket");

    let mut client = RawClient::connect(&socket);
    client.send(&ControlMessage::Hello { protocol: 3 });

    let controls = client.drain_to_end();
    let last = controls
        .last()
        .unwrap_or_else(|| panic!("the daemon hung up without saying why"));
    match last {
        ControlMessage::Refused { reason, .. } => assert!(
            reason.contains("3") && reason.contains(&PROTOCOL_VERSION.to_string()),
            "the skew message has to name the old release's version and this one's: {reason}"
        ),
        other => panic!("expected a refusal, got {other:?}"),
    }
    assert!(
        supervisor.pane_ids().is_empty(),
        "a pane was opened for an app from another release"
    );
}

#[test]
fn an_app_from_the_release_before_refusals_named_their_request_is_refused_not_half_understood() {
    // Protocol 5 added `about` to a refusal. A v4 app reads a v5 daemon well enough;
    // it is a v5 app on a v4 daemon that would be wrong, and one number serves both
    // directions. The literal 4 is the release this change leaves behind, so the test
    // keeps its meaning when a later change takes the number after 5.
    let dir = TempDir::new().expect("could not make a temporary directory");
    let socket = socket_in(&dir);
    let supervisor = Supervisor::bind(&socket).expect("could not bind the daemon socket");

    let mut client = RawClient::connect(&socket);
    client.send(&ControlMessage::Hello { protocol: 4 });

    let controls = client.drain_to_end();
    let last = controls
        .last()
        .unwrap_or_else(|| panic!("the daemon hung up without saying why"));
    match last {
        ControlMessage::Refused { reason, about } => {
            assert!(
                reason.contains("4") && reason.contains(&PROTOCOL_VERSION.to_string()),
                "the skew message has to name the old release's version and this one's: {reason}"
            );
            assert_eq!(
                about, &None,
                "version skew is about the connection, and an app from any release has to \
                 be able to read it as that"
            );
        }
        other => panic!("expected a refusal, got {other:?}"),
    }
    assert!(
        supervisor.pane_ids().is_empty(),
        "a pane was opened for an app from another release"
    );
}

#[test]
fn a_refusal_names_the_request_it_refuses() {
    let dir = TempDir::new().expect("could not make a temporary directory");
    let socket = socket_in(&dir);
    let _supervisor = Supervisor::bind(&socket).expect("could not bind the daemon socket");

    let mut client = RawClient::connect(&socket);
    client.handshake();
    let pane = PaneId::from("pane_absent");

    // The three a client never waits on, then the one it does: none of these panes
    // exists, so each is refused, in the order it was asked.
    client.send(&ControlMessage::Resize {
        pane_id: pane.clone(),
        cols: 80,
        rows: 24,
    });
    client.send_input(&pane, b"ls\n");
    client.send(&ControlMessage::Close {
        pane_id: pane.clone(),
    });
    client.send(&ControlMessage::Attach {
        pane_id: pane.clone(),
        size: None,
    });

    let named: Vec<Option<Request>> = (0..4)
        .map(|_| match client.expect_control() {
            ControlMessage::Refused { about, .. } => about,
            other => panic!("expected a refusal, got {other:?}"),
        })
        .collect();
    assert_eq!(
        named,
        vec![
            Some(Request::Resize {
                pane_id: pane.clone()
            }),
            Some(Request::Input {
                pane_id: pane.clone()
            }),
            Some(Request::Close {
                pane_id: pane.clone()
            }),
            Some(Request::Attach { pane_id: pane }),
        ]
    );
}

#[test]
fn a_message_before_the_handshake_is_refused_rather_than_acted_on() {
    let dir = TempDir::new().expect("could not make a temporary directory");
    let socket = socket_in(&dir);
    let supervisor = Supervisor::bind(&socket).expect("could not bind the daemon socket");

    let mut client = RawClient::connect(&socket);
    let pane = PaneId::from("pane_ungreeted");
    client.send(&ControlMessage::Spawn {
        config: shell(&pane, "sleep 60"),
    });

    let controls = client.drain_to_end();
    assert!(
        controls
            .iter()
            .any(|control| matches!(control, ControlMessage::Refused { .. })),
        "an ungreeted client was not refused: {controls:?}"
    );
    assert!(
        supervisor.pane_ids().is_empty(),
        "a pane was opened for a client that had not stated its protocol version"
    );
}

/// The mode bits of a path, with the file type stripped off.
fn mode_of(path: &Path) -> u32 {
    use std::os::unix::fs::PermissionsExt;
    std::fs::metadata(path)
        .unwrap_or_else(|e| panic!("could not stat {}: {e}", path.display()))
        .permissions()
        .mode()
        & 0o777
}

/// Set the process umask and hand back what it was.
///
/// Held for as long as one `bind` takes and no longer. Every other test in this binary
/// runs alongside this one and they share the value; the ones that create files create
/// them in temporary directories and assert nothing about their modes, so a moment of
/// 0 costs them nothing.
fn set_umask(mask: libc::mode_t) -> libc::mode_t {
    // SAFETY: `umask` swaps one integer inside the process and touches nothing else.
    unsafe { libc::umask(mask) }
}

/// The socket carries every keystroke and every byte of output of every pane. Its mode
/// bits, and the mode bits of the directory holding it, are the whole of the daemon's
/// authentication: there is no token in the protocol and no check on who connected, so
/// what stops another account on the machine from opening a pane as this user — or
/// reading one — is that it cannot reach the file. `SECURITY.md` §"Local attack surface"
/// is where that reasoning is written down; this is where it is observed.
///
/// Bound under a cleared umask on purpose. A umask of 077 would narrow a socket nobody
/// narrowed deliberately to 0700 and a lock file nobody narrowed at all to 0600, so a
/// green run on such a machine would be about the machine rather than about the code.
/// With the mask at 0, every number below is one this workspace set.
#[test]
fn a_daemon_socket_is_owner_only_in_an_owner_only_directory() {
    let dir = TempDir::new().expect("could not make a temporary directory");
    // Made the way the app makes it — `paths::ensure_socket_dir_for` calls this — rather
    // than by using the temporary directory itself, whose mode is `tempfile`'s decision
    // and not a claim this workspace gets to make.
    let run = dir.path().join("run");
    tervin_core::paths::create_private_dir(&run).expect("could not create a private directory");
    let socket = run.join("d.sock");

    let umask = set_umask(0);
    let supervisor = Supervisor::bind(&socket).expect("could not bind the daemon socket");
    set_umask(umask);

    assert_eq!(
        mode_of(&socket),
        0o600,
        "another account on this machine can reach the socket every pane's bytes cross"
    );
    assert_eq!(
        mode_of(&run),
        0o700,
        "the directory is the daemon's authentication and it is not owner-only"
    );
    // The lock file names the daemon's pid and is what decides whether a second daemon
    // may take the socket. Nobody else's to read, and emphatically nobody else's to
    // write: a lock another account holds is a daemon this user cannot start.
    assert_eq!(
        mode_of(&lock_path(&socket)),
        0o600,
        "the single-instance lock is reachable by other accounts"
    );

    // Asserted last, so the modes above are the modes of a socket that is actually
    // serving rather than of a file that happened to be created.
    let mut client = RawClient::connect(&socket);
    client.handshake();
    assert!(supervisor.client_count() >= 1);
}

#[test]
fn a_socket_left_behind_by_a_dead_daemon_is_replaced() {
    let dir = TempDir::new().expect("could not make a temporary directory");
    let socket = socket_in(&dir);

    // A listener dropped without unlinking is exactly what a daemon that was
    // killed leaves on disk: the file is there and nothing answers it.
    let stale = UnixListener::bind(&socket).expect("could not bind a stale socket");
    drop(stale);
    assert!(
        socket.exists(),
        "the stale socket file should still be there"
    );

    let _supervisor = Supervisor::bind(&socket).expect("a stale socket must not block a daemon");
    let mut client = RawClient::connect(&socket);
    client.handshake();
}

#[test]
fn a_second_daemon_refuses_to_take_over_a_live_socket() {
    let dir = TempDir::new().expect("could not make a temporary directory");
    let socket = socket_in(&dir);
    let first = Supervisor::bind(&socket).expect("could not bind the daemon socket");

    let pane = PaneId::from("pane_incumbent");
    let mut client = RawClient::connect(&socket);
    client.handshake();
    open_pane(
        &mut client,
        &pane,
        "while :; do printf 'tick\\n'; sleep 1; done",
    );
    client.output_until(|text| text.contains("tick"));

    match Supervisor::bind(&socket) {
        Err(SupervisorError::AlreadyRunning(path)) => assert_eq!(path, socket),
        Err(other) => panic!("expected a refusal naming the live daemon, got {other}"),
        Ok(_) => panic!("a second daemon took over a socket with live panes behind it"),
    }

    // The incumbent is untouched: its pane is still running and still reachable.
    assert!(first.pane_ids().contains(&pane));
    let text = client.output_until(|text| text.matches("tick").count() >= 2);
    assert!(
        text.matches("tick").count() >= 2,
        "the incumbent daemon stopped serving after the second one was refused"
    );
}

/// The half of stage 3 that exists, and the half that does not.
///
/// Stage 3 is a second window on one pane. This is the part of it the socket already
/// does, said properly: two connections subscribed to one live pane **at the same
/// moment**, rather than one after the other, which is what every other multi-client
/// test in this workspace actually does — each of them drops the first connection and
/// waits for the daemon to notice before the second one attaches.
///
/// It is also the record of what the fan-out does not settle. The daemon treats the
/// two connections symmetrically: both are sent the same bytes, and a keystroke from
/// either reaches the child, because there is one terminal and no notion here of a
/// read-only attachment. So nothing on this socket nominates one of them as the
/// pane's owner — and two Tervin processes attached this way would each assemble a
/// Block from these bytes and write both into one SQLite. Deciding who assembles is
/// the first thing stage 3 needs and the reason it is not merely UI work.
///
/// This test is where that decision would show up. Anything that makes one of the
/// two a reader turns it red, which is the point: the rule should be changed
/// deliberately, not discovered afterwards.
#[test]
fn two_clients_attached_at_once_are_fed_the_same_pane_and_the_daemon_prefers_neither() {
    let dir = TempDir::new().expect("could not make a temporary directory");
    let socket = socket_in(&dir);
    let supervisor = Supervisor::bind(&socket).expect("could not bind the daemon socket");

    // The shell waits on a file rather than a clock. "After both were attached" is a
    // claim about order, and a sleep long enough to be probably-true on a loaded
    // machine is how a suite acquires a test that fails once a fortnight.
    let gate = dir.path().join("both-attached");
    let pane = PaneId::from("pane_two_windows");

    let mut first = RawClient::connect(&socket);
    first.handshake();
    open_pane(
        &mut first,
        &pane,
        &format!(
            "printf 'ONE-ATTACHED\\n'; \
             until [ -f {gate} ]; do sleep 0.05; done; \
             printf 'BOTH-ATTACHED\\n'; \
             read a; printf 'typed-%s\\n' \"$a\"; \
             read b; printf 'typed-%s\\n' \"$b\"; \
             sleep 60",
            gate = gate.display()
        ),
    );
    first.output_until(|text| text.contains("ONE-ATTACHED"));

    let mut second = RawClient::connect(&socket);
    second.handshake();
    attach_pane(&mut second, &pane);
    assert_eq!(
        supervisor.client_count(),
        2,
        "the daemon is not holding both connections, so nothing below is about two at once"
    );

    // Released only now, so `BOTH-ATTACHED` cannot have reached the second client in
    // the replay: it is output the pane produced while both were subscribed.
    std::fs::write(&gate, b"").expect("could not release the pane");

    let one = first.output_until(|text| text.contains("BOTH-ATTACHED"));
    let two = second.output_until(|text| text.contains("BOTH-ATTACHED"));
    assert!(
        one.contains("BOTH-ATTACHED"),
        "the connection that opened the pane stopped receiving it once a second one \
         attached: {one:?}"
    );
    assert!(
        two.contains("BOTH-ATTACHED"),
        "the second connection was not sent live output: {two:?}"
    );

    // Typed at the second connection. `typed-` is on the front so the pty's own echo
    // of the keystrokes cannot pass for the shell having read them.
    second.send_input(&pane, b"from-the-second\n");
    let one = first.output_until(|text| text.contains("typed-from-the-second"));
    let two = second.output_until(|text| text.contains("typed-from-the-second"));
    assert!(
        one.contains("typed-from-the-second"),
        "a keystroke from the second connection did not reach the first one's screen: {one:?}"
    );
    assert!(
        two.contains("typed-from-the-second"),
        "the second connection typed into the pane and was not shown the reply: {two:?}"
    );

    // And the other way round, because "symmetric" is two claims. The line above says
    // the second connection is not a reader; this one says attaching it did not hand
    // the pane to whoever asked last and leave the first connection watching.
    first.send_input(&pane, b"from-the-first\n");
    let one = first.output_until(|text| text.contains("typed-from-the-first"));
    let two = second.output_until(|text| text.contains("typed-from-the-first"));
    assert!(
        one.contains("typed-from-the-first"),
        "the connection that opened the pane could no longer type into it: {one:?}"
    );
    assert!(
        two.contains("typed-from-the-first"),
        "the second connection was not shown what the first one typed: {two:?}"
    );

    assert_eq!(
        supervisor.client_count(),
        2,
        "one of the two connections was dropped during the exchange"
    );
}

/// What `tervin attach` puts back when it leaves, and how it knows whether anybody else answers a
/// program's questions (#1031).
#[test]
fn an_attach_is_told_the_size_the_pane_had_and_a_list_the_one_it_has_and_who_watches() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let socket = socket_in(&dir);
    let _supervisor = Supervisor::bind(&socket).expect("bind the daemon socket");
    let pane = PaneId::from("pane_sized");
    let mut first = RawClient::connect(&socket);
    first.handshake();
    open_pane(&mut first, &pane, "cat");

    let mut second = RawClient::connect(&socket);
    second.handshake();
    second.send(&ControlMessage::Attach {
        pane_id: pane.clone(),
        size: Some((40, 10)),
    });
    let answer = second.expect_panes();
    assert_eq!(
        (answer[0].size, answer[0].watchers),
        (Some((80, 24)), Some(2))
    );
    assert!(matches!(
        second.expect_control(),
        ControlMessage::Replayed { size: (40, 10), .. }
    ));
    first.send(&ControlMessage::List);
    assert_eq!(first.expect_panes()[0].size, Some((40, 10)));
}

#[test]
fn a_pane_goes_back_to_the_size_of_who_is_still_there_whichever_viewer_leaves_first() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let socket = socket_in(&dir);
    let _supervisor = Supervisor::bind(&socket).expect("bind the daemon socket");
    let pane = PaneId::from("pane_shared");
    let mut window = RawClient::connect(&socket);
    window.handshake();
    open_pane(&mut window, &pane, "cat");
    let attach = |size| {
        let mut client = RawClient::connect(&socket);
        client.handshake();
        client.send(&ControlMessage::Attach {
            pane_id: pane.clone(),
            size: Some(size),
        });
        client.expect_panes();
        client.expect_control();
        client
    };
    let mut settles = |size, watchers| {
        let until = Instant::now() + Duration::from_secs(5);
        loop {
            window.send(&ControlMessage::List);
            let is = window.expect_panes()[0].clone();
            if (is.size, is.watchers) == (Some(size), Some(watchers)) {
                return;
            }
            assert!(Instant::now() < until, "{:?} {:?}", is.size, is.watchers);
            std::thread::sleep(Duration::from_millis(20));
        }
    };

    let (first, second) = (attach((40, 10)), attach((60, 12)));
    settles((60, 12), 3);
    drop(first);
    settles((60, 12), 2);
    drop(second);
    settles((80, 24), 1);

    let (first, second) = (attach((40, 10)), attach((60, 12)));
    settles((60, 12), 3);
    drop(second);
    settles((40, 10), 2);
    drop(first);
    settles((80, 24), 1);
}
