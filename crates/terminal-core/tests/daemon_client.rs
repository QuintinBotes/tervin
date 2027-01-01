//! The client, over a real socket, against real programs.
//!
//! Two kinds of test live here. The first kind is not written here at all: the
//! claims in `harness::claims` are the ones `pty_roundtrip.rs` and `editors.rs`
//! make about a pane opened in this process, and they are run again below against a
//! pane opened through the daemon. That is the whole point of the client wearing
//! the registry's surface, and one shared copy of the assertions is what keeps
//! "the same claims" from quietly becoming "similar claims".
//!
//! The second kind is what only the client can get wrong. Chief among them is
//! `a_write_from_inside_the_sink_does_not_deadlock_the_client`: `tervin-app`
//! answers a program's light/dark question by writing to the pane *from inside the
//! sink that reported it* (`crates/tervin-app/src/commands.rs:520`), so a client
//! holding one lock across reading and writing would deadlock the first time any
//! program asked. That test drives the real DEC 2031 path end to end — a real
//! shell, a real query, a real reply arriving back at the program.

mod harness;

use harness::{wait_until, Daemon};
use parking_lot::Mutex;
use std::io::{Read, Write};
use std::os::unix::net::UnixListener;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use terminal_core::daemon::{
    encode_control, ClientError, ControlMessage, DaemonClient, PaneStatus, Request,
    MAX_FRAME_BYTES, PROTOCOL_VERSION,
};
use terminal_core::{ColorScheme, PtyConfig, PtyEvent, TerminalQuery};
use tervin_core::PaneId;

// ------------------------------------------------- the claims, a second time round

#[test]
fn a_real_shell_receives_input_and_returns_output_through_the_socket() {
    harness::claims::a_real_shell_receives_input_and_returns_output(&Daemon::start());
}

#[test]
fn shell_integration_markers_survive_the_socket() {
    harness::claims::shell_integration_markers_survive_the_round_trip(&Daemon::start());
}

#[test]
fn a_programs_own_progress_number_survives_the_socket() {
    // Protocol 3 exists for this variant; passing here is what "the new signal
    // survives the chunk-metadata framing" means in practice.
    harness::claims::a_programs_own_progress_number_survives_the_round_trip(&Daemon::start());
}

#[test]
fn every_state_the_protocol_defines_survives_the_socket() {
    // Protocol 4 exists for this variant, as 3 does for the one above.
    harness::claims::every_state_the_protocol_defines_survives_a_real_terminal(&Daemon::start());
}

#[test]
fn an_osc_52_write_becomes_a_request_and_an_osc_52_read_gets_no_answer_through_the_socket() {
    harness::claims::an_osc_52_write_becomes_a_request_and_an_osc_52_read_gets_no_answer(
        &Daemon::start(),
    );
}

#[test]
fn a_large_burst_of_output_arrives_intact_through_the_socket() {
    harness::claims::a_large_burst_of_output_arrives_intact(&Daemon::start());
}

#[test]
fn vim_enters_the_alternate_screen_and_leaves_it_cleanly_through_the_socket() {
    // The alternate screen is carried in a frame's flags byte rather than in the
    // bytes, so this is also the claim that the flag means the same thing on both
    // sides of the socket. Block capture pauses on it; a flag lost in transit stores
    // a screenful of vim redraws as a command's output.
    harness::claims::vim_enters_the_alternate_screen_and_leaves_it_cleanly(&Daemon::start());
}

#[test]
fn a_resize_through_the_client_reaches_the_child() {
    harness::claims::a_resize_reaches_the_child(&Daemon::start());
}

#[test]
fn a_child_that_exits_through_the_socket_is_reported_with_its_status() {
    // The one event on this stream that is a value rather than bytes, which is what
    // makes it the one an encoder can lose without any output going missing: a pane
    // would still say the process was gone and would have nothing to say about how.
    harness::claims::a_child_that_exits_is_reported_with_its_status(&Daemon::start());
}

#[test]
fn a_control_byte_reaches_the_child_through_the_socket_unaltered() {
    harness::claims::a_control_byte_reaches_the_child_unaltered(&Daemon::start());
}

#[test]
fn escape_reaches_a_full_screen_program_through_the_socket() {
    // A lone `\x1b` is both a keystroke and the first byte of every sequence anything
    // reading this stream has to parse, so it is the byte most likely to be tidied up
    // in transit — and the one whose loss leaves vim in insert mode with `:wq` in the
    // file.
    harness::claims::escape_reaches_a_full_screen_program(&Daemon::start());
}

// --------------------------------------------------- what only the client can break

/// A shell that subscribes to colour-scheme changes, asks the question, and then
/// echoes whatever it is sent.
///
/// `stty raw -echo` comes first, deliberately, and for the reason
/// `tervin-app/tests/system_color_scheme.rs` gives: with echo off, bytes coming back
/// out of the PTY are evidence that `cat` received them rather than evidence that
/// the line discipline saw them.
const SUBSCRIBE_AND_ASK: &str = "stty raw -echo 2>/dev/null; printf '\\033[?2031h\\033[?996n'; cat";

#[test]
fn a_write_from_inside_the_sink_does_not_deadlock_the_client() {
    let daemon = Daemon::start();
    let client = daemon.client();
    let pane_id = PaneId::new();

    let output = Arc::new(Mutex::new(Vec::<u8>::new()));
    let subscribed = Arc::new(AtomicBool::new(false));
    let answered = Arc::new(AtomicBool::new(false));

    let sink_output = Arc::clone(&output);
    let sink_subscribed = Arc::clone(&subscribed);
    let sink_answered = Arc::clone(&answered);
    // `Weak`, because the client owns the sink: an `Arc` here would be a cycle, and
    // it is the same reason the supervisor's own sink holds one.
    let weak = Arc::downgrade(client);

    let sink = Arc::new(move |event: PtyEvent| {
        let PtyEvent::Chunk(chunk) = event else {
            return;
        };
        sink_output.lock().extend_from_slice(&chunk.bytes);
        if chunk.color_scheme_updates {
            sink_subscribed.store(true, Ordering::SeqCst);
        }
        if !chunk
            .queries
            .iter()
            .any(|query| matches!(query, TerminalQuery::ColorScheme { .. }))
        {
            return;
        }
        let Some(client) = weak.upgrade() else {
            return;
        };
        // The shape `answer_color_scheme` has, and the reason this test exists: the
        // reply to a question the sink was handed is written back to the same pane,
        // from inside the sink, on the thread that is reading the socket.
        client
            .write(&chunk.pane_id, ColorScheme::Dark.report())
            .expect("could not answer the colour-scheme query from inside the sink");
        sink_answered.store(true, Ordering::SeqCst);
    });

    let config = PtyConfig::command(
        pane_id.clone(),
        "/bin/sh",
        vec!["-c".to_string(), SUBSCRIBE_AND_ASK.to_string()],
        Some(std::env::temp_dir().display().to_string()),
    );
    let status = client.spawn(config, sink).expect("could not open a pane");
    assert!(
        status.alive,
        "the daemon answered with a pane that is not running"
    );

    // The report coming back out of `cat` is the claim: the program received it. A
    // client that read and wrote under one lock never gets here, because the write
    // above is waiting for the reader thread that is running it.
    let report = ColorScheme::Dark.report();
    wait_until(
        "the colour-scheme reply reaching the program (if it never does, a write from \
         inside the sink is waiting on a lock the reader thread is holding)",
        || {
            output
                .lock()
                .windows(report.len())
                .any(|window| window == report)
        },
    );

    assert!(
        answered.load(Ordering::SeqCst),
        "the reply arrived without the sink having written it, which means it did not \
         come from the path under test"
    );
    assert!(
        subscribed.load(Ordering::SeqCst),
        "the pane enabled mode 2031 and the client never saw it: the subscription rides \
         in the frame's flags, not in its bytes"
    );

    client.close(&pane_id).expect("could not close the pane");
}

#[test]
fn closing_a_pane_through_the_client_ends_the_child_and_the_sink_is_told() {
    let daemon = Daemon::start();
    let client = daemon.client();
    let pane_id = PaneId::new();

    let output = Arc::new(Mutex::new(String::new()));
    let exit = Arc::new(Mutex::new(None::<Option<i32>>));

    let sink_output = Arc::clone(&output);
    let sink_exit = Arc::clone(&exit);
    let sink = Arc::new(move |event: PtyEvent| match event {
        PtyEvent::Chunk(chunk) => sink_output
            .lock()
            .push_str(&String::from_utf8_lossy(&chunk.bytes)),
        // Collected by neither of this file's fixtures: what they assert is that
        // output and an exit status survive the socket. `secure_input.rs` asserts
        // that a transition does too, over this same client.
        PtyEvent::SecureInput { .. } => {}
        PtyEvent::Exited { exit_code, .. } => *sink_exit.lock() = Some(exit_code),
    });

    let config = PtyConfig::command(
        pane_id.clone(),
        "/bin/sh",
        vec![
            "-c".to_string(),
            "while :; do printf 'tick\\n'; sleep 1; done".to_string(),
        ],
        Some(std::env::temp_dir().display().to_string()),
    );
    client.spawn(config, sink).expect("could not open a pane");
    wait_until("the pane producing output", || {
        output.lock().contains("tick")
    });

    client.close(&pane_id).expect("could not close the pane");

    // The in-process path delivers `Exited` to the sink after an explicit close —
    // the registry kills the child and the pump reports it — so this one must too.
    // A client that forgot the pane when it asked for the close would swallow it.
    wait_until("the sink being told the child exited", || {
        exit.lock().is_some()
    });
    wait_until("the daemon reaping the closed pane", || {
        !daemon.supervisor().pane_ids().contains(&pane_id)
    });
}

#[test]
fn a_write_to_a_pane_this_client_never_opened_is_refused_here_rather_than_at_the_daemon() {
    // The registry answers a write to a pane it does not have immediately, and
    // `answer_color_scheme` depends on that answer arriving before it moves on. A
    // client that sent the bytes and waited for a refusal would turn a local `Err`
    // into a round trip on the keystroke path.
    let daemon = Daemon::start();
    let pane_id = PaneId::from("pane_never_opened");

    match daemon.client().write(&pane_id, b"ls\n") {
        Err(ClientError::NoSuchPane(named)) => assert_eq!(named, pane_id),
        Err(other) => panic!("expected a refusal naming the pane, got {other}"),
        Ok(()) => panic!("a write to a pane this client never opened reported success"),
    }
}

#[test]
fn a_write_larger_than_one_frame_reaches_the_child_whole_and_in_order() {
    // A frame is capped, and a paste is not: people paste files. The protocol says
    // the caller must split, and the client is the caller — so the claim is that a
    // write no single frame can carry still arrives at the child exactly as it was
    // handed over, in one piece and in order.
    let daemon = Daemon::start();
    let client = daemon.client();
    let dir = tempfile::tempdir().expect("could not make a temporary directory");
    let pane_id = PaneId::new();

    let sink = Arc::new(|_: PtyEvent| {});
    let config = PtyConfig::command(
        pane_id.clone(),
        "/bin/sh",
        vec![
            "-c".to_string(),
            // Raw, so the line discipline neither echoes the paste nor tries to
            // hold four megabytes of it in a canonical-mode line buffer.
            "stty raw -echo 2>/dev/null; cat > pasted.bin".to_string(),
        ],
        Some(dir.path().display().to_string()),
    );
    client.spawn(config, sink).expect("could not open a pane");

    // Printable ASCII with a period that does not divide the frame size, so two
    // frames delivered out of order or one delivered twice cannot compare equal.
    let payload: Vec<u8> = (0..MAX_FRAME_BYTES + 4096)
        .map(|i| 32 + (i % 95) as u8)
        .collect();
    let written = dir.path().join("pasted.bin");

    client
        .write(&pane_id, &payload)
        .expect("could not write a payload larger than one frame");

    wait_until("the child receiving the whole write", || {
        std::fs::metadata(&written).map(|m| m.len()).unwrap_or(0) == payload.len() as u64
    });
    let received = std::fs::read(&written).expect("could not read what the child wrote");
    assert!(
        received == payload,
        "the child received {} bytes of a {}-byte write, and not the same ones",
        received.len(),
        payload.len()
    );

    client.close(&pane_id).expect("could not close the pane");
}

#[test]
fn a_daemon_speaking_another_protocol_version_is_refused_before_a_pane_is_opened() {
    // Version skew is refused and explained, never guessed at. A client that kept
    // talking to a daemon whose frames it misreads is the "looks live and is not"
    // failure this subsystem exists to remove.
    let dir = tempfile::tempdir().expect("could not make a temporary directory");
    let socket = dir.path().join("d.sock");
    let listener = UnixListener::bind(&socket).expect("could not bind a socket");

    // A daemon left behind by a later build: it speaks the protocol, and says so.
    let older = std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().expect("nothing connected");
        let mut wire = Vec::new();
        encode_control(
            &ControlMessage::Hello {
                protocol: PROTOCOL_VERSION + 1,
            },
            &mut wire,
        )
        .expect("could not encode a hello");
        let _ = stream.write_all(&wire);
        // Held open until the client hangs up, so the refusal below is the client's
        // own decision about the version rather than a reaction to a closed socket.
        let mut buf = [0u8; 64];
        let _ = stream.read(&mut buf);
    });

    match DaemonClient::connect(&socket) {
        Err(ClientError::VersionSkew { daemon, client }) => {
            assert_eq!(daemon, PROTOCOL_VERSION + 1);
            assert_eq!(client, PROTOCOL_VERSION);
            // Both numbers, and what to do about it: a refusal a user cannot act on
            // is a dead end with extra words.
            let said = ClientError::VersionSkew { daemon, client }.to_string();
            assert!(
                said.contains(&daemon.to_string()) && said.contains(&client.to_string()),
                "a version refusal has to name both versions: {said}"
            );
        }
        Err(other) => panic!("expected a version refusal, got {other}"),
        Ok(_) => panic!("a client connected to a daemon speaking a protocol it does not know"),
    }

    older.join().expect("the stand-in daemon panicked");
}

#[test]
fn a_refusal_no_call_was_waiting_for_is_kept_rather_than_dropped() {
    // A refusal that names no request is matched to one by order alone, which means
    // one that answers nothing has nowhere to be delivered. It is
    // still the daemon's own account of something that did not work, and the
    // alternative to keeping it is a failure with no record anywhere.
    //
    // A stand-in daemon rather than the supervisor, because the supervisor only
    // refuses in answer to something: producing one out of turn is the point here,
    // and this is the only way to ask for it deterministically.
    let dir = tempfile::tempdir().expect("could not make a temporary directory");
    let socket = dir.path().join("d.sock");
    let listener = UnixListener::bind(&socket).expect("could not bind a socket");
    let reason = "pane pane_gone could not be resized: session pane_gone is not running";

    let stand_in = std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().expect("nothing connected");
        let mut wire = Vec::new();
        encode_control(
            &ControlMessage::Hello {
                protocol: PROTOCOL_VERSION,
            },
            &mut wire,
        )
        .expect("could not encode a hello");
        encode_control(
            &ControlMessage::Refused {
                reason: reason.to_string(),
                about: None,
            },
            &mut wire,
        )
        .expect("could not encode a refusal");
        // Both in one write, because that is the harder arrival: the refusal reaches
        // the client in the same read as the greeting the handshake is waiting for.
        // Whether it is filed as it lands or drained when the handshake takes its
        // answer is a scheduling detail, and this asserts what must hold either way.
        let _ = stream.write_all(&wire);
        let mut buf = [0u8; 64];
        let _ = stream.read(&mut buf);
    });

    let client = DaemonClient::connect(&socket).expect("could not connect to the stand-in daemon");
    wait_until("the refusal being kept", || {
        client.last_unprompted().is_some()
    });
    assert_eq!(
        client.last_unprompted().as_deref(),
        Some(reason),
        "the daemon's own words are what was kept, not a paraphrase of them"
    );

    drop(client);
    stand_in.join().expect("the stand-in daemon panicked");
}

/// A stand-in daemon that greets, waits for one spawn, and answers it with `answers`.
///
/// A stand-in for the reason the test above gives: the supervisor refuses only in
/// answer to something, and what is under test is a refusal for one request arriving
/// while another is waiting. Nothing is written until the spawn has been read, so the
/// client is inside its call when the first answer lands, on every run.
fn stand_in_answering_a_spawn(
    answers: Vec<ControlMessage>,
) -> (
    tempfile::TempDir,
    std::path::PathBuf,
    std::thread::JoinHandle<()>,
) {
    let dir = tempfile::tempdir().expect("could not make a temporary directory");
    let socket = dir.path().join("d.sock");
    let listener = UnixListener::bind(&socket).expect("could not bind a socket");
    let stand_in = std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().expect("nothing connected");
        let mut wire = Vec::new();
        encode_control(
            &ControlMessage::Hello {
                protocol: PROTOCOL_VERSION,
            },
            &mut wire,
        )
        .expect("could not encode a hello");
        stream.write_all(&wire).expect("could not greet the client");

        let mut heard = Vec::new();
        let mut buf = [0u8; 4096];
        while !String::from_utf8_lossy(&heard).contains("\"spawn\"") {
            match stream.read(&mut buf) {
                Ok(0) | Err(_) => return,
                Ok(read) => heard.extend_from_slice(&buf[..read]),
            }
        }

        let mut wire = Vec::new();
        for answer in &answers {
            encode_control(answer, &mut wire).expect("could not encode an answer");
        }
        let _ = stream.write_all(&wire);
        // Held open until the client hangs up.
        while matches!(stream.read(&mut buf), Ok(read) if read > 0) {}
    });
    (dir, socket, stand_in)
}

fn a_pane_nobody_will_run(pane_id: &PaneId) -> PtyConfig {
    PtyConfig::command(pane_id.clone(), "/bin/sh", Vec::new(), None)
}

#[test]
fn a_refusal_about_a_resize_is_not_taken_as_the_answer_to_a_spawn() {
    let pane_id = PaneId::from("pane_new");
    let resize = "could not resize pane pane_gone: session pane_gone is not running";
    let (_dir, socket, stand_in) = stand_in_answering_a_spawn(vec![
        ControlMessage::Refused {
            reason: resize.to_string(),
            about: Some(Request::Resize {
                pane_id: PaneId::from("pane_gone"),
            }),
        },
        ControlMessage::Panes {
            panes: vec![PaneStatus {
                pane_id: pane_id.clone(),
                alive: true,
                child: None,
                secure_input: false,
                size: None,
                watchers: None,
                holds: true,
            }],
        },
    ]);

    let client = DaemonClient::connect(&socket).expect("could not connect to the stand-in daemon");
    let status = client
        .spawn(a_pane_nobody_will_run(&pane_id), Arc::new(|_: PtyEvent| {}))
        .expect("a spawn the daemon answered was reported as refused, on a refusal for a resize");
    assert!(status.alive);
    assert_eq!(
        client.last_unprompted().as_deref(),
        Some(resize),
        "the refusal for the resize was dropped instead of kept"
    );

    drop(client);
    stand_in.join().expect("the stand-in daemon panicked");
}

#[test]
fn a_refusal_about_another_panes_spawn_is_not_this_spawns_answer() {
    let pane_id = PaneId::from("pane_new");
    let (_dir, socket, stand_in) = stand_in_answering_a_spawn(vec![
        ControlMessage::Refused {
            reason: "pane pane_other is already open in this daemon".to_string(),
            about: Some(Request::Spawn {
                pane_id: PaneId::from("pane_other"),
            }),
        },
        ControlMessage::Refused {
            reason: "pane pane_new is already open in this daemon".to_string(),
            about: Some(Request::Spawn {
                pane_id: pane_id.clone(),
            }),
        },
    ]);

    let client = DaemonClient::connect(&socket).expect("could not connect to the stand-in daemon");
    match client.spawn(a_pane_nobody_will_run(&pane_id), Arc::new(|_: PtyEvent| {})) {
        Err(ClientError::Refused(reason)) => assert!(
            reason.contains("pane_new"),
            "the spawn was answered with another pane's refusal: {reason}"
        ),
        Err(other) => panic!("expected the spawn's own refusal, got {other}"),
        Ok(status) => panic!("a refused spawn came back as {status:?}"),
    }

    drop(client);
    stand_in.join().expect("the stand-in daemon panicked");
}

#[test]
fn an_untagged_refusal_still_answers_the_request_that_is_waiting() {
    // A refusal that names no request is about the connection, which is what a call
    // in flight is using. The daemon's own example is a client that fell behind.
    let pane_id = PaneId::from("pane_new");
    let reason = "this client fell more than 8 MiB behind the panes it subscribes to";
    let (_dir, socket, stand_in) = stand_in_answering_a_spawn(vec![ControlMessage::Refused {
        reason: reason.to_string(),
        about: None,
    }]);

    let client = DaemonClient::connect(&socket).expect("could not connect to the stand-in daemon");
    match client.spawn(a_pane_nobody_will_run(&pane_id), Arc::new(|_: PtyEvent| {})) {
        Err(ClientError::Refused(said)) => assert_eq!(said, reason),
        Err(other) => panic!("expected the connection's refusal, got {other}"),
        Ok(status) => panic!("a refused spawn came back as {status:?}"),
    }

    drop(client);
    stand_in.join().expect("the stand-in daemon panicked");
}

#[test]
fn a_daemon_that_goes_away_leaves_writes_failing_rather_than_appearing_to_succeed() {
    let daemon = Daemon::start();
    let client = Arc::clone(daemon.client());
    let pane_id = PaneId::new();

    let output = Arc::new(Mutex::new(String::new()));
    let exit = Arc::new(Mutex::new(None::<Option<i32>>));

    let sink_output = Arc::clone(&output);
    let sink_exit = Arc::clone(&exit);
    let sink = Arc::new(move |event: PtyEvent| match event {
        PtyEvent::Chunk(chunk) => sink_output
            .lock()
            .push_str(&String::from_utf8_lossy(&chunk.bytes)),
        // Collected by neither of this file's fixtures: what they assert is that
        // output and an exit status survive the socket. `secure_input.rs` asserts
        // that a transition does too, over this same client.
        PtyEvent::SecureInput { .. } => {}
        PtyEvent::Exited { exit_code, .. } => *sink_exit.lock() = Some(exit_code),
    });

    let config = PtyConfig::command(
        pane_id.clone(),
        "/bin/sh",
        vec![
            "-c".to_string(),
            "while :; do printf 'tick\\n'; sleep 1; done".to_string(),
        ],
        Some(std::env::temp_dir().display().to_string()),
    );
    client.spawn(config, sink).expect("could not open a pane");
    wait_until("the pane producing output", || {
        output.lock().contains("tick")
    });

    // The daemon stops serving. It does not kill anything: the child is still
    // running, and this side has simply lost the ability to see it.
    daemon.supervisor().shutdown();
    wait_until("the client noticing the connection ended", || {
        client.connection_ended().is_some()
    });

    match client.write(&pane_id, b"anything\n") {
        Err(ClientError::Disconnected(reason)) => assert!(
            !reason.is_empty(),
            "a disconnect has to say what happened, not just that something did"
        ),
        Err(other) => panic!("expected the write to fail on the connection, got {other}"),
        Ok(()) => panic!("a write reported success after the daemon was gone"),
    }

    // The client does not invent an observation it never made. The child may well
    // still be running under a daemon this process can no longer reach, and
    // reporting it as exited would be a different lie from reporting it as live.
    assert!(
        exit.lock().is_none(),
        "the client synthesised an exit for a pane it had only lost sight of"
    );
}

// ------------------------------------------------------------------- reattaching

/// A pane that says one thing, then echoes whatever it is sent.
///
/// `stty raw -echo` first, for the reason `SUBSCRIBE_AND_ASK` has it: with echo off,
/// bytes coming back out of the PTY are evidence that `cat` received them rather
/// than evidence that the line discipline saw them. That is what makes "after"
/// below a fact about the live pane and not about the terminal.
const SAY_THEN_ECHO: &str = "stty raw -echo 2>/dev/null; printf 'before\\n'; cat";

#[test]
fn a_second_client_attaching_is_shown_the_output_it_missed_before_anything_live() {
    // The whole of stage 1 in one claim: the process that opened the pane is gone,
    // another one asks for the pane by id, and what comes back is the pane's history
    // and then the pane. The boundary is what makes the two tellable apart — without
    // it a reattached pane is a screenful of text with no way to know which half of
    // it is still happening.
    let daemon = Daemon::start();
    let pane_id = PaneId::new();

    let opened = Arc::new(Mutex::new(String::new()));
    let opened_sink = Arc::clone(&opened);
    let first = DaemonClient::connect(daemon.socket()).expect("could not connect");
    first
        .spawn(
            PtyConfig::command(
                pane_id.clone(),
                "/bin/sh",
                vec!["-c".to_string(), SAY_THEN_ECHO.to_string()],
                Some(std::env::temp_dir().display().to_string()),
            ),
            Arc::new(move |event: PtyEvent| {
                if let PtyEvent::Chunk(chunk) = event {
                    opened_sink
                        .lock()
                        .push_str(&String::from_utf8_lossy(&chunk.bytes));
                }
            }),
        )
        .expect("could not open a pane");
    wait_until("the pane saying something before anything detaches", || {
        opened.lock().contains("before")
    });

    // The app dying. Dropping the client hangs up and closes nothing, which is what
    // makes the next few lines a question about the daemon rather than about this
    // process.
    drop(first);

    let received = Arc::new(Mutex::new(Vec::<u8>::new()));
    // Where the replay stopped, measured in bytes already delivered to the sink.
    // Recorded from inside the boundary closure, which is the only place that can
    // answer it: on the reader thread, between two chunks.
    let boundary_at = Arc::new(Mutex::new(None::<(usize, terminal_core::Replay)>));

    let sink_received = Arc::clone(&received);
    let boundary_received = Arc::clone(&received);
    let boundary_seen = Arc::clone(&boundary_at);

    let second = DaemonClient::connect(daemon.socket()).expect("could not reconnect");
    let status = second
        .attach(
            &pane_id,
            None,
            Arc::new(move |event: PtyEvent| {
                if let PtyEvent::Chunk(chunk) = event {
                    sink_received.lock().extend_from_slice(&chunk.bytes);
                }
            }),
            Box::new(move |replay| {
                let at = boundary_received.lock().len();
                *boundary_seen.lock() = Some((at, replay));
            }),
        )
        .expect("could not attach to the pane the first client left running");

    assert_eq!(status.pane_id, pane_id);
    assert!(
        status.alive,
        "the daemon answered an attach with a pane that is not running"
    );

    wait_until("the replay ending", || boundary_at.lock().is_some());
    let (at, replay) = boundary_at.lock().clone().expect("the boundary is set");

    let before_boundary = String::from_utf8_lossy(&received.lock()[..at]).to_string();
    assert!(
        before_boundary.contains("before"),
        "the pane said `before` while nothing was attached and the replay did not carry \
         it; what arrived was {before_boundary:?}"
    );
    assert_eq!(
        replay.pane_id, pane_id,
        "the boundary named a pane other than the one attached"
    );
    assert!(
        replay.missing.is_none(),
        "the daemon held every byte this pane wrote and still reported {:?} missing",
        replay.missing
    );

    // And the pane is live, not a recording of one. This byte was never buffered by
    // anybody: it is typed now, into a child the previous process started.
    second
        .write(&pane_id, b"after\n")
        .expect("could not write to the reattached pane");
    wait_until("the reattached pane echoing what was typed into it", || {
        String::from_utf8_lossy(&received.lock()).contains("after")
    });

    let all = String::from_utf8_lossy(&received.lock()).to_string();
    let after_at = all.find("after").expect("`after` arrived");
    assert!(
        after_at >= at,
        "output produced after the attach was delivered inside the replay, at byte \
         {after_at} of a replay that ended at {at}"
    );

    second.close(&pane_id).expect("could not close the pane");
}

#[test]
fn an_attach_to_a_pane_whose_child_has_finished_reports_it_finished_and_owes_no_boundary() {
    // A pane the daemon watched end is a different answer from a pane it never had,
    // and a caller has to tell them apart: the first means "start a fresh shell in
    // this pane", the second means "this snapshot is describing a machine that is
    // not this one". Neither may be reported as a live pane.
    let daemon = Daemon::start();
    let pane_id = PaneId::new();

    let exited = Arc::new(AtomicBool::new(false));
    let exited_sink = Arc::clone(&exited);
    let first = DaemonClient::connect(daemon.socket()).expect("could not connect");
    first
        .spawn(
            PtyConfig::command(
                pane_id.clone(),
                "/bin/sh",
                vec!["-c".to_string(), "printf 'done\\n'".to_string()],
                Some(std::env::temp_dir().display().to_string()),
            ),
            Arc::new(move |event: PtyEvent| {
                if matches!(event, PtyEvent::Exited { .. }) {
                    exited_sink.store(true, Ordering::SeqCst);
                }
            }),
        )
        .expect("could not open a pane");
    wait_until("the child finishing on its own", || {
        exited.load(Ordering::SeqCst)
    });
    drop(first);

    let boundary = Arc::new(AtomicBool::new(false));
    let boundary_fired = Arc::clone(&boundary);
    let second = DaemonClient::connect(daemon.socket()).expect("could not reconnect");
    let status = second
        .attach(
            &pane_id,
            None,
            Arc::new(|_: PtyEvent| {}),
            Box::new(move |_| boundary_fired.store(true, Ordering::SeqCst)),
        )
        .expect("attaching to a pane the daemon remembers must not be an error");

    assert!(
        !status.alive,
        "the daemon reported a finished pane as running, which is the pane that looks \
         live and is not"
    );
    // A boundary separates a replay from a live stream, and there is neither here.
    // One sent anyway would tell a caller that what it had just been shown was
    // history and something was still to come.
    assert!(
        !boundary.load(Ordering::SeqCst),
        "a finished pane was given a replay boundary"
    );
}

#[test]
fn an_attach_sent_the_moment_a_pane_is_said_to_have_exited_owes_no_boundary() {
    // `Exited` is the end of every claim a pane made, so whoever has heard it and attaches
    // must find the pane finished rather than a session still waiting to be reaped (#503).
    // Asked from inside the callback that hears it, the narrowest gap a client can make.
    let daemon = Daemon::start();
    let second = Arc::new(DaemonClient::connect(daemon.socket()).expect("could not connect"));
    for round in 0..40 {
        let pane_id = PaneId::new();
        let answer = Arc::new(Mutex::new(None));
        let (asker, answered, id) = (Arc::clone(&second), Arc::clone(&answer), pane_id.clone());
        let first = DaemonClient::connect(daemon.socket()).expect("could not connect");
        first
            .spawn(
                PtyConfig::command(
                    pane_id.clone(),
                    "/bin/sh",
                    vec!["-c".to_string(), "printf 'done\\n'".to_string()],
                    Some(std::env::temp_dir().display().to_string()),
                ),
                Arc::new(move |event: PtyEvent| {
                    if matches!(event, PtyEvent::Exited { .. }) {
                        let boundary = Arc::new(AtomicBool::new(false));
                        let fired = Arc::clone(&boundary);
                        let status = asker.attach(
                            &id,
                            None,
                            Arc::new(|_: PtyEvent| {}),
                            Box::new(move |_| fired.store(true, Ordering::SeqCst)),
                        );
                        *answered.lock() =
                            Some((status.map(|s| s.alive), boundary.load(Ordering::SeqCst)));
                    }
                }),
            )
            .expect("could not open a pane");
        wait_until("the attach answering", || answer.lock().is_some());
        let (alive, boundary) = answer.lock().take().expect("answered");
        assert_eq!(
            alive.ok(),
            Some(false),
            "round {round}: not answered finished"
        );
        assert!(
            !boundary,
            "round {round}: a pane said to have exited was given a boundary"
        );
    }
}

#[test]
fn an_attach_to_a_pane_no_daemon_ever_had_is_refused_with_a_reason_naming_it() {
    // The snapshot on disk outlives the daemon that ran its panes. A saved id that
    // means nothing here has to be refused in words a caller can act on, because
    // "start a shell instead" is the correct response and silence is not.
    let daemon = Daemon::start();
    let pane_id = PaneId::from("pane_from_another_life");

    match daemon.client().attach(
        &pane_id,
        None,
        Arc::new(|_: PtyEvent| {}),
        Box::new(|_| panic!("a pane that does not exist was given a replay boundary")),
    ) {
        Err(ClientError::Refused(reason)) => assert!(
            reason.contains(pane_id.as_str()),
            "a refusal has to name the pane it is about: {reason}"
        ),
        Err(other) => panic!("expected a refusal, got {other}"),
        Ok(status) => panic!("a pane the daemon never had came back as {status:?}"),
    }
}
