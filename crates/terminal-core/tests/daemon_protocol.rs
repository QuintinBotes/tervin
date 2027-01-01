//! The daemon wire protocol, over a real socket.
//!
//! A codec tested only against its own buffer proves the encoder and the decoder
//! agree, which is the one thing that is never in doubt. What matters is what a
//! socket does to it: a read returns whatever has arrived, so a header arrives in
//! three pieces, a megabyte arrives in a thousand, and two frames arrive glued
//! together with a fragment of a third. Every test here therefore ferries its
//! bytes through a real `UnixStream` pair, in deliberately awkward pieces.
//!
//! The claim that matters most is the one about offsets. Every offset a chunk
//! carries indexes that chunk's own bytes, so a frame boundary in the wrong place
//! does not fail — it silently makes `block-engine` cut a Block at the wrong byte
//! and discard real command output. Several tests below check not that the
//! offsets came back, but that they still point at what they pointed at.

use std::io::{Read, Write};
use std::os::unix::net::UnixStream;
use std::sync::mpsc;
use std::sync::Arc;
use std::time::{Duration, Instant};
use terminal_core::daemon::protocol::{
    encode_chunk, encode_control, encode_input, ControlMessage, Decoder, Message, PaneStatus,
    ProtocolError, Request, SpawnConfig, PROTOCOL_VERSION,
};
use terminal_core::process::ChildProcess;
use terminal_core::{
    ChunkAssembler, ModeChange, PendingMarker, PositionedSignal, PrivateMode, ProgramStatus,
    PtyChunk, PtyConfig, PtyEvent, PtySession, ShellSignal, TerminalQuery,
};
use tervin_core::PaneId;

/// How long to wait for a real shell to produce its output.
///
/// Generous for the same reason `pty_roundtrip.rs` is: a shell on a real machine
/// may source a large amount of the user's own configuration first.
const TIMEOUT: Duration = Duration::from_secs(20);

/// Send `wire` through a real socket pair and decode everything that comes out.
///
/// `write_piece` and `read_piece` are deliberately unrelated to any frame length,
/// so a header or a payload is split at an offset the codec has no reason to
/// expect. The write runs on its own thread because a socket pair's buffer is far
/// smaller than the largest payload here, and a single-threaded test would
/// deadlock writing to a socket nobody is reading.
fn ferry(wire: Vec<u8>, write_piece: usize, read_piece: usize) -> Vec<Message> {
    let (mut sender, mut receiver) = UnixStream::pair().expect("could not open a socket pair");

    let writer = std::thread::spawn(move || {
        for piece in wire.chunks(write_piece) {
            sender
                .write_all(piece)
                .expect("could not write to the socket");
        }
        sender.flush().ok();
        // Dropping the sending end is the reader's end-of-stream.
        drop(sender);
    });

    let mut decoder = Decoder::new();
    let mut messages = Vec::new();
    let mut buf = vec![0u8; read_piece];
    loop {
        let read = receiver
            .read(&mut buf)
            .expect("could not read from the socket");
        if read == 0 {
            break;
        }
        decoder.feed(&buf[..read]);
        while let Some(message) = decoder.next_message().expect("could not decode a message") {
            messages.push(message);
        }
    }
    writer.join().expect("the writing thread panicked");

    assert_eq!(
        decoder.buffered(),
        0,
        "the stream ended part-way through a message"
    );
    messages
}

/// Push `wire` through a socket and ask the decoder for exactly one answer.
///
/// For the refusals: the point of each is that the decoder says no on what it has,
/// so the answer is taken from a single call rather than a drain loop.
fn decode_one(wire: &[u8]) -> Result<Option<Message>, ProtocolError> {
    let (mut sender, mut receiver) = UnixStream::pair().expect("could not open a socket pair");
    sender
        .write_all(wire)
        .expect("could not write to the socket");
    drop(sender);

    let mut decoder = Decoder::new();
    let mut received = vec![0u8; wire.len()];
    receiver
        .read_exact(&mut received)
        .expect("could not read from the socket");
    decoder.feed(&received);
    decoder.next_message()
}

fn as_control(message: Message) -> ControlMessage {
    match message {
        Message::Control(control) => control,
        other => panic!("expected a control message, got {other:?}"),
    }
}

fn as_chunk(message: Message) -> PtyChunk {
    match message {
        Message::Chunk(chunk) => chunk,
        other => panic!("expected an output chunk, got {other:?}"),
    }
}

#[test]
fn every_control_message_survives_the_socket_unchanged() {
    let pane = PaneId::from("pane_control");
    let sent = vec![
        ControlMessage::Hello {
            protocol: PROTOCOL_VERSION,
        },
        ControlMessage::Spawn {
            config: SpawnConfig {
                pane_id: pane.clone(),
                program: "/bin/zsh".to_string(),
                args: vec!["-l".to_string()],
                cwd: Some("/tmp/a directory with spaces".to_string()),
                // An empty value is an empty variable, not an absent one, and a
                // repeated key keeps its order. Both are here because a codec that
                // flattened either would still pass a test using ordinary pairs.
                env: vec![
                    ("TERVIN_PANE".to_string(), pane.to_string()),
                    ("EMPTY".to_string(), String::new()),
                    ("EMPTY".to_string(), "second".to_string()),
                ],
                cols: 213,
                rows: 57,
                term: "xterm-256color".to_string(),
                mark_key_dir: None,
                graphemes: false,
            },
        },
        ControlMessage::Attach {
            pane_id: pane.clone(),
            size: Some((213, 57)),
        },
        ControlMessage::Attach {
            pane_id: pane.clone(),
            size: None,
        },
        ControlMessage::Replayed {
            pane_id: pane.clone(),
            bytes: 4096,
            missing: Some("older lines were dropped".to_string()),
            alternate_screen: true,
            size: (213, 57),
        },
        ControlMessage::Resize {
            pane_id: pane.clone(),
            cols: 80,
            rows: 24,
        },
        ControlMessage::Hold {
            pane_id: pane.clone(),
            on: true,
        },
        ControlMessage::Close {
            pane_id: pane.clone(),
        },
        ControlMessage::List,
        ControlMessage::Panes {
            panes: vec![
                PaneStatus {
                    pane_id: pane.clone(),
                    alive: true,
                    child: Some(ChildProcess {
                        pid: 4242,
                        started_sec: 1_763_500_000,
                        started_usec: 123_456,
                    }),
                    secure_input: false,
                    size: Some((120, 40)),
                    watchers: Some(2),
                    holds: true,
                },
                PaneStatus {
                    pane_id: PaneId::from("pane_second"),
                    alive: false,
                    child: None,
                    secure_input: false,
                    size: None,
                    watchers: None,
                    holds: true,
                },
            ],
        },
        ControlMessage::Exited {
            pane_id: pane.clone(),
            exit_code: Some(130),
        },
        // A killed child has no exit status of its own, and the protocol has to be
        // able to say that rather than invent a zero.
        ControlMessage::Exited {
            pane_id: pane,
            exit_code: None,
        },
        ControlMessage::Refused {
            reason: "This daemon speaks protocol 1; the app asked for 2.".to_string(),
            about: None,
        },
        // What protocol 5 was taken for: a refusal that says which request it refuses.
        ControlMessage::Refused {
            reason: "could not resize pane pane_gone: session pane_gone is not running".to_string(),
            about: Some(Request::Resize {
                pane_id: PaneId::from("pane_gone"),
            }),
        },
    ];

    let mut wire = Vec::new();
    for message in &sent {
        encode_control(message, &mut wire).expect("a control message encodes");
    }

    // Pieces chosen to land inside a JSON object rather than between two, so the
    // decoder has to hold a partial line across several reads.
    let received: Vec<ControlMessage> = ferry(wire, 7, 13).into_iter().map(as_control).collect();
    assert_eq!(received, sent);
}

#[test]
fn a_marker_split_across_two_reads_still_indexes_the_bytes_that_arrive() {
    let pane = PaneId::from("pane_split");
    let mut assembler = ChunkAssembler::believing_every_mark();
    // The split that costs real output: a read ends inside the `133;D` that
    // follows a command, which is exactly where a burst of output puts it.
    assembler.push(b"hello\x1b]133;");
    assembler.push(b"D;0\x07world");
    let sent = assembler.take(pane.clone(), false, false);

    let mut wire = Vec::new();
    encode_chunk(&sent, &mut wire).expect("a chunk with a signal encodes");

    let messages = ferry(wire, 5, 3);
    assert_eq!(messages.len(), 1, "one chunk in, one chunk out");
    let received = as_chunk(messages.into_iter().next().expect("one message"));

    assert_eq!(received.pane_id, pane);
    assert_eq!(received.bytes, b"hello\x1b]133;D;0\x07world");
    assert_eq!(received.signals.len(), 1);
    assert_eq!(received.signed_marks, ["D;0"]);

    let signal = &received.signals[0];
    assert_eq!(
        signal.signal,
        ShellSignal::CommandFinished { exit_code: Some(0) }
    );
    // The claim: not that the numbers came back, but that they still point at the
    // marker inside the bytes that came back with them. A consumer cutting output
    // here keeps `hello` and stores none of the marker.
    let start = signal.start.expect("the head is inside these bytes");
    assert_eq!(&received.bytes[start..signal.end], b"\x1b]133;D;0\x07");
    assert_eq!(&received.bytes[..start], b"hello");
    assert_eq!(&received.bytes[signal.end..], b"world");
}

#[test]
fn a_chunk_open_on_a_marker_says_where_the_head_is() {
    let pane = PaneId::from("pane_pending");
    let mut assembler = ChunkAssembler::new();
    assembler.push(b"out\x1b]133;A");
    let sent = assembler.take(pane, false, false);
    assert_eq!(sent.pending_marker, PendingMarker::StartedAt(3));

    let mut wire = Vec::new();
    encode_chunk(&sent, &mut wire).expect("a chunk ending mid-marker encodes");
    let received = as_chunk(ferry(wire, 4, 6).into_iter().next().expect("one message"));

    // Held back, not stored: a consumer excluding marker bytes needs this offset
    // to still index the bytes it was given.
    assert_eq!(received.pending_marker, PendingMarker::StartedAt(3));
    assert_eq!(&received.bytes[..3], b"out");
}

#[test]
fn a_chunks_modes_queries_and_screen_state_survive_the_socket() {
    let pane = PaneId::from("pane_meta");
    let mut sent = PtyChunk::plain(pane, b"\x1b[?1049h\x1b[?996n".to_vec());
    sent.mode_changes = vec![ModeChange {
        mode: PrivateMode::AlternateScreen,
        enabled: true,
        end_offset: 8,
    }];
    sent.queries = vec![TerminalQuery::ColorScheme { end_offset: 15 }];
    sent.alternate_screen = true;
    sent.color_scheme_updates = true;

    let mut wire = Vec::new();
    encode_chunk(&sent, &mut wire).expect("a chunk with metadata encodes");
    let received = as_chunk(ferry(wire, 3, 5).into_iter().next().expect("one message"));

    assert_eq!(received.mode_changes, sent.mode_changes);
    assert_eq!(received.queries, sent.queries);
    // Both are per-chunk state rather than something derived from the mode
    // changes, precisely so a client attaching mid-stream is not left guessing.
    assert!(received.alternate_screen);
    assert!(received.color_scheme_updates);
    assert_eq!(received.bytes, sent.bytes);
}

#[test]
fn a_chunk_carrying_a_program_status_round_trips_through_a_frame() {
    // What protocol 4 was taken for. Both shapes of the signal, because the
    // withdrawal is a `null` where the state would be and a codec that dropped
    // nulls would turn it into a parse failure for the whole chunk.
    let pane = PaneId::from("pane_status");
    let mut sent = PtyChunk::plain(pane, b"ab".to_vec());
    sent.signals = vec![
        PositionedSignal {
            signal: ShellSignal::ProgramStatus {
                status: Some(ProgramStatus::Blocked),
            },
            start: Some(0),
            end: 1,
        },
        PositionedSignal {
            signal: ShellSignal::ProgramStatus { status: None },
            start: Some(1),
            end: 2,
        },
    ];

    let mut wire = Vec::new();
    encode_chunk(&sent, &mut wire).expect("a chunk with a program status encodes");
    let received = as_chunk(ferry(wire, 3, 5).into_iter().next().expect("one message"));

    let states = |chunk: &PtyChunk| -> Vec<(ShellSignal, Option<usize>, usize)> {
        chunk
            .signals
            .iter()
            .map(|s| (s.signal.clone(), s.start, s.end))
            .collect()
    };
    assert_eq!(states(&received), states(&sent));
}

#[test]
fn a_megabyte_of_output_arrives_whole_across_many_short_reads() {
    let pane = PaneId::from("pane_burst");
    // Deterministic but not uniform: a run of one byte would hide a codec that
    // reordered or duplicated part of the payload.
    let mut state: u32 = 0x5eed_1234;
    let payload: Vec<u8> = (0..1024 * 1024)
        .map(|_| {
            state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            (state >> 24) as u8
        })
        .collect();
    let sent = PtyChunk::plain(pane.clone(), payload.clone());

    let mut wire = Vec::new();
    encode_chunk(&sent, &mut wire).expect("a megabyte chunk encodes");

    // A kilobyte at a time: a thousand reads, none of them aligned to anything.
    let messages = ferry(wire, 8 * 1024, 1024);
    assert_eq!(
        messages.len(),
        1,
        "a chunk must arrive as one chunk; splitting it would move every offset it carries"
    );

    let received = as_chunk(messages.into_iter().next().expect("one message"));
    assert_eq!(received.pane_id, pane);
    assert_eq!(received.bytes.len(), payload.len());
    assert!(
        received.bytes == payload,
        "a megabyte of output came back altered"
    );
}

#[test]
fn input_bytes_cross_the_socket_verbatim() {
    let pane = PaneId::from("pane_input");
    // Every byte value, including the ones that are not text: a paste can contain
    // anything, and this path must not be tempted to treat it as a string.
    let mut typed: Vec<u8> = (0u8..=255).collect();
    typed.extend_from_slice(b"\x1b[200~pasted\x1b[201~");

    let mut wire = Vec::new();
    encode_input(&pane, &typed, &mut wire).expect("input encodes");

    // The invariant, checked on the wire itself rather than after decoding: the
    // bytes appear as themselves, not base64 and not a JSON array.
    assert!(
        wire.windows(typed.len()).any(|window| window == typed),
        "input bytes were transformed on the way to the socket"
    );

    let messages = ferry(wire, 9, 11);
    assert_eq!(messages.len(), 1);
    match messages.into_iter().next().expect("one message") {
        Message::Input { pane_id, bytes } => {
            assert_eq!(pane_id, pane);
            assert_eq!(bytes, typed);
        }
        other => panic!("expected input, got {other:?}"),
    }
}

#[test]
fn a_truncated_frame_asks_for_more_rather_than_failing() {
    let pane = PaneId::from("pane_truncated");
    let mut sent = PtyChunk::plain(pane, b"a partial arrival".to_vec());
    sent.signals.push(PositionedSignal {
        start: Some(0),
        end: 1,
        signal: ShellSignal::PromptStart,
    });
    let mut wire = Vec::new();
    encode_chunk(&sent, &mut wire).expect("a chunk encodes");

    let (mut sender, mut receiver) = UnixStream::pair().expect("could not open a socket pair");
    let split = wire.len() - 5;
    sender
        .write_all(&wire[..split])
        .expect("could not write the first part");

    let mut decoder = Decoder::new();
    let mut buf = vec![0u8; wire.len()];
    let read = receiver.read(&mut buf).expect("could not read");
    decoder.feed(&buf[..read]);
    assert!(
        matches!(decoder.next_message(), Ok(None)),
        "a frame that has not finished arriving is not an error"
    );

    sender
        .write_all(&wire[split..])
        .expect("could not write the rest");
    let read = receiver.read(&mut buf).expect("could not read");
    decoder.feed(&buf[..read]);
    let received = as_chunk(
        decoder
            .next_message()
            .expect("the completed frame decodes")
            .expect("the completed frame is a message"),
    );
    assert_eq!(received.bytes, b"a partial arrival");
}

#[test]
fn no_prefix_of_a_frame_is_ever_mistaken_for_a_whole_one() {
    let pane = PaneId::from("pane_prefix");
    let mut sent = PtyChunk::plain(pane, b"one two three".to_vec());
    sent.pending_marker = PendingMarker::Earlier;
    let mut wire = Vec::new();
    encode_chunk(&sent, &mut wire).expect("a chunk encodes");

    // Byte by byte, which is the pathological case the socket only reaches
    // occasionally: every prefix but the last must say "not yet", and none may
    // fail.
    let mut decoder = Decoder::new();
    for (index, byte) in wire.iter().enumerate() {
        decoder.feed(&[*byte]);
        let decoded = decoder.next_message().expect("no prefix is an error");
        if index + 1 < wire.len() {
            assert!(decoded.is_none(), "byte {index} produced a message early");
        } else {
            let received = as_chunk(decoded.expect("the last byte completes the frame"));
            assert_eq!(received.bytes, b"one two three");
            assert_eq!(received.pending_marker, PendingMarker::Earlier);
        }
    }
}

#[test]
fn a_frame_claiming_four_gigabytes_is_refused_by_size_not_allocated() {
    let pane = b"pane_liar";
    let mut wire = Vec::new();
    wire.push(1); // an output frame
    wire.extend_from_slice(&(pane.len() as u32).to_le_bytes());
    wire.extend_from_slice(pane);
    wire.push(0); // no flags
    wire.extend_from_slice(&0u32.to_le_bytes()); // no metadata
    wire.extend_from_slice(&u32::MAX.to_le_bytes()); // and four gigabytes of payload
    let header_len = wire.len();

    let refusal = decode_one(&wire).expect_err("a four-gigabyte frame is refused");
    assert!(
        matches!(
            refusal,
            ProtocolError::TooLarge {
                field: "payload",
                ..
            }
        ),
        "expected a refusal by size, got {refusal}"
    );

    // The refusal arrives on the header alone. Nothing was reserved for the length
    // the frame claimed, because the only thing that grows the decoder's buffer is
    // bytes that actually arrived — and 21 of them did.
    assert!(header_len < 64, "the header itself should be tiny");
}

#[test]
fn a_control_line_that_never_ends_is_refused_by_its_bound() {
    let mut decoder = Decoder::new();
    decoder.feed(b"{\"control\":\"list\"");
    assert!(
        matches!(decoder.next_message(), Ok(None)),
        "an unfinished line is not yet an error"
    );

    // A peer that never sends a newline must not be able to grow this buffer
    // without limit. The bound is the decoder's, not the sender's good behaviour.
    let filler = vec![b'x'; 256 * 1024];
    decoder.feed(&filler);
    let refusal = decoder
        .next_message()
        .expect_err("an endless control line is refused");
    assert!(
        matches!(refusal, ProtocolError::ControlTooLarge { .. }),
        "expected a refusal by bound, got {refusal}"
    );
}

#[test]
fn a_stream_that_has_lost_sync_is_refused_rather_than_resynchronised() {
    let refusal = decode_one(b"\xff\x00garbage").expect_err("an unknown kind is refused");
    assert!(
        matches!(refusal, ProtocolError::UnknownKind(0xff)),
        "expected an unknown-kind refusal, got {refusal}"
    );
}

#[test]
fn a_frame_whose_offsets_point_past_its_bytes_is_refused() {
    let pane = PaneId::from("pane_bad_offsets");
    let mut sent = PtyChunk::plain(pane, b"short".to_vec());
    sent.signals.push(PositionedSignal {
        start: Some(0),
        // Past the end of `bytes`. A consumer slicing here would panic, and a
        // release build aborts on panic — one bad frame would take the window.
        end: 4096,
        signal: ShellSignal::PromptEnd,
    });
    let mut wire = Vec::new();
    encode_chunk(&sent, &mut wire).expect("the encoder does not police its own caller");

    let refusal = decode_one(&wire).expect_err("an out-of-range offset is refused");
    assert!(
        matches!(
            refusal,
            ProtocolError::OffsetOutOfRange {
                offset: 4096,
                len: 5
            }
        ),
        "expected an out-of-range refusal, got {refusal}"
    );
}

#[test]
fn an_input_frame_carrying_metadata_is_refused_rather_than_interpreted() {
    let pane = b"pane_odd";
    let meta = br#"{"pending_marker":"earlier"}"#;
    let mut wire = Vec::new();
    wire.push(2); // an input frame
    wire.extend_from_slice(&(pane.len() as u32).to_le_bytes());
    wire.extend_from_slice(pane);
    wire.push(0);
    wire.extend_from_slice(&(meta.len() as u32).to_le_bytes());
    wire.extend_from_slice(&0u32.to_le_bytes());
    wire.extend_from_slice(meta);

    let refusal = decode_one(&wire).expect_err("an input frame with metadata is refused");
    assert!(
        matches!(refusal, ProtocolError::InputFrameCarriedMetadata),
        "expected a refusal, got {refusal}"
    );
}

#[test]
fn a_frame_with_flag_bits_this_build_does_not_know_is_refused() {
    let pane = b"pane_future";
    let mut wire = Vec::new();
    wire.push(1);
    wire.extend_from_slice(&(pane.len() as u32).to_le_bytes());
    wire.extend_from_slice(pane);
    wire.push(0b1000_0000); // a flag from a protocol this build has not met
    wire.extend_from_slice(&0u32.to_le_bytes());
    wire.extend_from_slice(&0u32.to_le_bytes());

    let refusal = decode_one(&wire).expect_err("an unknown flag is refused");
    assert!(
        matches!(refusal, ProtocolError::UnknownFlags(0b1000_0000)),
        "expected an unknown-flag refusal, got {refusal}"
    );
}

#[test]
fn chunks_from_a_real_pty_survive_the_socket_with_their_offsets_intact() {
    if !std::path::Path::new("/bin/sh").exists() {
        return;
    }

    let pane = PaneId::new();
    let script = "printf 'before\\033]133;C\\007middle\\033]133;D;0\\007after'";
    let config = PtyConfig::command(
        pane.clone(),
        "/bin/sh",
        vec!["-c".to_string(), script.to_string()],
        Some(std::env::temp_dir().display().to_string()),
    );

    let (tx, rx) = mpsc::channel::<PtyEvent>();
    let sink = Arc::new(move |event: PtyEvent| {
        let _ = tx.send(event);
    });
    let session = PtySession::spawn(config, sink).expect("could not open a pty");

    let mut chunks = Vec::new();
    let deadline = Instant::now() + TIMEOUT;
    loop {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            break;
        }
        match rx.recv_timeout(remaining) {
            Ok(PtyEvent::Chunk(chunk)) => chunks.push(chunk),
            // The claim here is about bytes and their offsets; a line-discipline
            // transition carries neither. `secure_input.rs` is where it is asserted.
            Ok(PtyEvent::SecureInput { .. }) => continue,
            Ok(PtyEvent::Exited { .. }) => break,
            Err(_) => break,
        }
    }
    let _ = session.kill();

    let flattened: Vec<u8> = chunks
        .iter()
        .flat_map(|chunk| chunk.bytes.clone())
        .collect();
    let text = String::from_utf8_lossy(&flattened).to_string();
    assert!(
        text.contains("before") && text.contains("after"),
        "the shell did not produce the expected output: {text:?}"
    );

    let mut wire = Vec::new();
    for chunk in &chunks {
        encode_chunk(chunk, &mut wire).expect("a chunk from a real pty encodes");
    }
    // Seventeen and twenty-three: prime, small, and unrelated to any real length,
    // so the split lands wherever it likes.
    let received: Vec<PtyChunk> = ferry(wire, 17, 23).into_iter().map(as_chunk).collect();

    assert_eq!(
        received.len(),
        chunks.len(),
        "the pump's chunk boundaries must be the socket's chunk boundaries"
    );
    for (sent, received) in chunks.iter().zip(received.iter()) {
        assert_eq!(received.pane_id, sent.pane_id);
        assert_eq!(received.bytes, sent.bytes);
        assert_eq!(received.signals.len(), sent.signals.len());
        for (sent_signal, received_signal) in sent.signals.iter().zip(received.signals.iter()) {
            assert_eq!(received_signal.signal, sent_signal.signal);
            assert_eq!(received_signal.start, sent_signal.start);
            assert_eq!(received_signal.end, sent_signal.end);
            // The offsets have to survive as offsets, not as numbers: this is the
            // slice `block-engine` takes to keep a marker out of a Block.
            assert!(received_signal.end <= received.bytes.len());
            if let Some(start) = received_signal.start {
                assert_eq!(
                    &received.bytes[start..received_signal.end],
                    &sent.bytes[start..sent_signal.end]
                );
            }
        }
        assert_eq!(received.pending_marker, sent.pending_marker);
        assert_eq!(received.alternate_screen, sent.alternate_screen);
    }

    // The marker the shell emitted is a real signal, not an artefact of the test
    // helper: if none arrived, everything above passed on empty lists.
    let signals: Vec<ShellSignal> = received
        .iter()
        .flat_map(|chunk| chunk.signals.iter().map(|signal| signal.signal.clone()))
        .collect();
    assert!(
        signals.contains(&ShellSignal::UnsignedMark {
            prompt_start: false
        }),
        "expected the OSC 133;C the script wrote to arrive as a signal, got {signals:?}"
    );
}

/// An app from before the field sends a spawn without it, and one that asks for nothing sends
/// what that app did.
#[test]
fn a_spawn_that_does_not_ask_for_joined_characters_is_the_one_an_older_build_sent() {
    let config = PtyConfig::command(PaneId::from("pane_plain"), "/bin/sh", Vec::new(), None);
    let mut asked = SpawnConfig::from(&config);
    let wire = serde_json::to_value(&asked).unwrap();
    assert!(wire.get("graphemes").is_none());
    assert_eq!(serde_json::from_value::<SpawnConfig>(wire).unwrap(), asked);

    asked.graphemes = true;
    let wire = serde_json::to_value(&asked).unwrap();
    assert!(PtyConfig::from(serde_json::from_value::<SpawnConfig>(wire).unwrap()).graphemes);
}
