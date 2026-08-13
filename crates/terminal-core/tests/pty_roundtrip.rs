//! End-to-end PTY tests against a real shell.
//!
//! The unit tests cover the escape-sequence tap in isolation. These cover the
//! thing that isolation cannot: that a real shell starts, that keystrokes written
//! to the PTY reach it, that its output comes back through the coalescing pump,
//! and that shell-integration markers survive the round trip.
//!
//! This is the path a screenshot cannot verify. Seeing a prompt only proves output
//! flows; it says nothing about whether input does.

use std::sync::mpsc;
use std::sync::Arc;
use std::time::{Duration, Instant};
use terminal_core::{PrivateMode, PtyChunk, PtyConfig, PtyEvent, PtySession, ShellSignal};
use tervin_core::PaneId;

/// How long to wait for a shell to produce expected output.
///
/// Generous: a login shell sources the user's rc files, which on a real machine
/// can mean version managers and completion frameworks.
const TIMEOUT: Duration = Duration::from_secs(20);

/// Collected output plus any signals seen.
struct Collected {
    text: String,
    signals: Vec<ShellSignal>,
    /// Requests the program made that the terminal is expected to answer.
    ///
    /// Collected because an empty list is itself a claim: this is the only channel a
    /// reply to the program travels on, so "Tervin sent nothing back" is exactly
    /// "nothing arrived here".
    queries: Vec<terminal_core::TerminalQuery>,
    /// Every chunk, in the order the pump emitted it.
    ///
    /// Kept whole as well as flattened, because two things about a chunk are only
    /// visible while it is still a chunk: which read a mode change arrived on, and
    /// whether its offset points at the right place in *those* bytes. Flattening
    /// first would answer both questions with a number that no longer indexes
    /// anything.
    chunks: Vec<PtyChunk>,
}

/// Run `program` in a PTY, write `input`, and collect until `done` is satisfied.
fn run(program: &str, args: &[&str], input: &[&str], done: impl Fn(&str) -> bool) -> Collected {
    let pane = PaneId::new();
    let mut config = PtyConfig::command(
        pane.clone(),
        program,
        args.iter().map(|s| s.to_string()).collect(),
        Some(std::env::temp_dir().display().to_string()),
    );
    config.cols = 80;
    config.rows = 24;

    let (tx, rx) = mpsc::channel::<PtyEvent>();
    let sink = Arc::new(move |event: PtyEvent| {
        let _ = tx.send(event);
    });

    let session = PtySession::spawn(config, sink).expect("could not open a pty");

    // No sleep before typing. `PtySession` holds input until the child has taken
    // the terminal over, which is the only thing a sleep here ever approximated.
    for line in input {
        session
            .write(line.as_bytes())
            .expect("could not write to the pty");
    }

    let mut collected = Collected {
        text: String::new(),
        signals: Vec::new(),
        queries: Vec::new(),
        chunks: Vec::new(),
    };
    let deadline = Instant::now() + TIMEOUT;

    while Instant::now() < deadline {
        match rx.recv_timeout(Duration::from_millis(250)) {
            Ok(PtyEvent::Chunk(chunk)) => {
                collected
                    .text
                    .push_str(&String::from_utf8_lossy(&chunk.bytes));
                collected
                    .signals
                    .extend(chunk.signals.iter().map(|s| s.signal.clone()));
                collected.queries.extend(chunk.queries.iter().copied());
                collected.chunks.push(chunk);
                if done(&collected.text) {
                    break;
                }
            }
            Ok(PtyEvent::Exited { .. }) => break,
            Err(mpsc::RecvTimeoutError::Timeout) => {
                if done(&collected.text) {
                    break;
                }
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }
    }

    let _ = session.kill();
    collected
}

/// Write a word so the terminal's echo of it cannot pass for the shell's output.
///
/// A PTY echoes what is typed. A test that types `echo FOO` and then waits for
/// `FOO` is therefore satisfied by its own echo, before the shell has run at all,
/// and every assertion after it is reading the input back. Splitting the word with
/// an empty quote leaves the echo reading `F''OO` while the shell still prints
/// `FOO`, so only real output can match.
///
/// This is not hypothetical. Every marker in this file was written the plain way,
/// which is why the burst test stopped collecting after 81 bytes and then reported
/// the missing lines as though the pump had dropped them.
fn only_in_output(word: &str) -> String {
    let (head, tail) = word.split_at(1);
    format!("{head}''{tail}")
}

/// Strip escape sequences so assertions match what a user would read.
fn plain(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let bytes = text.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == 0x1B {
            i += 1;
            if i >= bytes.len() {
                break;
            }
            match bytes[i] {
                b'[' => {
                    i += 1;
                    while i < bytes.len() && !(0x40..=0x7E).contains(&bytes[i]) {
                        i += 1;
                    }
                    i += 1;
                }
                b']' | b'P' | b'_' | b'^' => {
                    i += 1;
                    while i < bytes.len() {
                        if bytes[i] == 0x07 {
                            i += 1;
                            break;
                        }
                        if bytes[i] == 0x1B && i + 1 < bytes.len() && bytes[i + 1] == b'\\' {
                            i += 2;
                            break;
                        }
                        i += 1;
                    }
                }
                _ => i += 1,
            }
            continue;
        }
        out.push(bytes[i] as char);
        i += 1;
    }
    out
}

#[test]
fn a_real_shell_receives_input_and_returns_output() {
    // The input path: keystrokes written to the PTY must reach the shell and its
    // output must come back through the pump. A screenshot of a prompt proves
    // only the output half.
    let line = format!("echo {}\n", only_in_output("tervin-roundtrip-ok"));
    let collected = run("/bin/sh", &[], &[&line], |text| {
        text.contains("tervin-roundtrip-ok")
    });
    let text = plain(&collected.text);
    assert!(
        text.contains("tervin-roundtrip-ok"),
        "shell did not echo the command's output. Got:\n{text}"
    );
}

#[test]
fn output_arrives_in_order_across_several_commands() {
    // The coalescer batches reads; batching must never reorder them.
    let lines: Vec<String> = ["one", "two", "three"]
        .iter()
        .map(|w| format!("echo {}\n", only_in_output(w)))
        .collect();
    let refs: Vec<&str> = lines.iter().map(String::as_str).collect();
    let collected = run("/bin/sh", &[], &refs, |text| text.contains("three"));
    let text = plain(&collected.text);
    let one = text.find("one");
    let two = text.find("two");
    let three = text.find("three");
    assert!(
        one.is_some() && two.is_some() && three.is_some(),
        "not all output arrived. Got:\n{text}"
    );
    assert!(
        one < two && two < three,
        "output arrived out of order:\n{text}"
    );
}

#[test]
fn input_written_the_instant_a_pane_opens_is_not_eaten() {
    // The bug the input gate exists for, and the one a sleep only hid. A shell's
    // line editor calls `tcsetattr` with `TCSAFLUSH` as it starts, which discards
    // input already queued — so writing a moment too early does not arrive late, it
    // does not arrive at all, and the command runs a character short.
    //
    // Tervin writes to panes programmatically as well as on keystrokes, so this is
    // a restored session or an agent-issued command losing its leading byte, not a
    // hypothetical. Written with no delay whatsoever, which is the whole point.
    let marker = only_in_output("tervin-first-byte-intact");
    let collected = run("zsh", &[], &[&format!("echo {marker}\n")], |text| {
        text.contains("tervin-first-byte-intact")
    });
    let text = plain(&collected.text);

    assert!(
        text.contains("tervin-first-byte-intact"),
        "the command never ran:\n{text}"
    );
    // `cho` is the exact signature of the loss, and it is not a failure the shell
    // reports usefully: it is simply a command that does not exist.
    assert!(
        !text.contains("cho tervin-first-byte-intact"),
        "the leading character was eaten before the shell could read it:\n{text}"
    );
}

#[test]
fn a_multi_line_write_before_the_gate_opens_runs_every_line_in_order() {
    // The test above proves one line survives the window the input gate exists for.
    // A paste is the case that window was never asked about: it is a single `write`
    // carrying a whole body, and it is exactly what a restored session or an agent
    // replays into a pane the instant it opens.
    //
    // The gate holds input in one buffer and releases it under the same lock `write`
    // takes, so there is no path by which the first half goes early and the rest goes
    // late. That is the claim; a partial or reordered release would land here as a
    // missing marker or as two markers the wrong way round, which is a failure the
    // shell reports as nothing at all.
    //
    // zsh rather than `/bin/sh`, because ZLE is what makes the window exist: it is
    // the `tcsetattr(TCSAFLUSH)` on line-editor startup that discards queued input.
    let one = only_in_output("paste-gate-one");
    let two = only_in_output("paste-gate-two");
    let three = only_in_output("paste-gate-three");
    let body = format!("echo {one}\necho {two}\necho {three}\n");
    let collected = run("zsh", &[], &[&body], |text| {
        text.contains("paste-gate-three")
    });
    let text = plain(&collected.text);

    let first = text.find("paste-gate-one");
    let second = text.find("paste-gate-two");
    let third = text.find("paste-gate-three");
    assert!(
        first.is_some() && second.is_some() && third.is_some(),
        "a line of the paste never ran: one={first:?} two={second:?} three={third:?}\n{text}"
    );
    assert!(
        first < second && second < third,
        "the paste ran out of order:\n{text}"
    );
    // The signature of a half-eaten release, and the reason the whole-body case is
    // worth its own test: a body flushed mid-line loses a character at the seam
    // rather than a whole line, so every marker could still be present.
    assert!(
        !text.contains("cho paste-gate-"),
        "part of the paste was written before the line editor was ready:\n{text}"
    );
}

#[test]
fn a_two_line_paste_into_a_shell_without_bracketed_paste_runs_both_commands() {
    // The evidence behind a sentence Tervin shows the user. `pasteNeedsConfirmation`
    // in `ui/src/lib/links.ts` warns that "without bracketed paste the shell runs
    // each one as it arrives" — a claim about a real shell that nothing demonstrated,
    // and a warning is only honest if the thing it warns about happens.
    //
    // One `write` holding both lines, because that is the shape of a paste: the
    // newline is in the middle of the transfer, not between two of them.
    let one = only_in_output("paste-runs-one");
    let two = only_in_output("paste-runs-two");
    let pasted = format!("echo {one}\necho {two}\n");
    let collected = run("/bin/sh", &[], &[&pasted], |text| {
        text.contains("paste-runs-two")
    });
    let text = plain(&collected.text);

    // Stated rather than assumed. `/bin/sh` is chosen for being the shell that does
    // not turn bracketed paste on, and if that ever stops being true this test would
    // otherwise keep passing while proving something else.
    let bracketed = collected
        .chunks
        .iter()
        .flat_map(|c| c.mode_changes.iter())
        .any(|c| c.mode == PrivateMode::BracketedPaste && c.enabled);
    assert!(
        !bracketed,
        "this shell enabled bracketed paste, so the paste was framed and the \
         hazard under test did not exist"
    );

    let first = text.find("paste-runs-one");
    let second = text.find("paste-runs-two");
    assert!(
        first.is_some() && second.is_some(),
        "a line of an unframed two-line paste did not run: \
         one={first:?} two={second:?}\n{text}"
    );
    assert!(
        first < second,
        "the two lines ran, but not in the pasted order:\n{text}"
    );
}

#[test]
fn bracketed_paste_switched_on_mid_session_is_seen_in_a_later_read() {
    // Half of the paste-safety answer. The other half is not here, and saying which
    // is which matters more than the assertion below.
    //
    // The gate is in the UI: `TerminalPane.tsx` asks xterm, through
    // `term.modes.bracketedPasteMode`, and that is the value
    // `pasteNeedsConfirmation` decides on. Nothing in this crate is read for that
    // decision. What this crate owns is the scanner, and the scanner's hard case is
    // a mode that arrives long after the pane opened — a program enabling bracketed
    // paste on a read of its own, hundreds of reads in, with unrelated output before
    // it. A scanner that only looked at the first read, or that lost its state
    // between reads, would still pass every unit test in `osc.rs` and be wrong here.
    let settled = only_in_output("before-bracketed-paste");
    let ready = only_in_output("after-bracketed-paste");
    // The sleep is what forces a chunk boundary between the two: the pump flushes on
    // its own idle interval, so a full second guarantees the mode change is scanned
    // on a different read from the output before it.
    let script = format!("echo {settled}; sleep 1; printf '\\033[?2004h'; echo {ready}\n");
    let collected = run("/bin/sh", &[], &[&script], |text| {
        text.contains("after-bracketed-paste")
    });

    let settled_at = collected
        .chunks
        .iter()
        .position(|c| String::from_utf8_lossy(&c.bytes).contains("before-bracketed-paste"))
        .expect("the script never produced its first line");
    let enabled_at = collected
        .chunks
        .iter()
        .position(|c| {
            c.mode_changes
                .iter()
                .any(|m| m.mode == PrivateMode::BracketedPaste && m.enabled)
        })
        .unwrap_or_else(|| {
            panic!(
                "bracketed paste was never reported. Modes seen: {:?}",
                collected
                    .chunks
                    .iter()
                    .flat_map(|c| c.mode_changes.iter())
                    .collect::<Vec<_>>()
            )
        });

    assert!(
        enabled_at > settled_at,
        "the mode arrived on the same read as the output before it, so nothing here \
         says the scanner survives a later one (output chunk {settled_at}, mode chunk {enabled_at})"
    );

    // The offset has to index the chunk it was reported on, not the session. A
    // consumer cutting output at `end_offset` uses it against these bytes, and an
    // offset rebased onto the wrong batch would slice output at an arbitrary point.
    let chunk = &collected.chunks[enabled_at];
    let change = chunk
        .mode_changes
        .iter()
        .find(|m| m.mode == PrivateMode::BracketedPaste && m.enabled)
        .expect("found above");
    assert!(
        chunk.bytes[..change.end_offset].ends_with(b"\x1b[?2004h"),
        "end_offset {} does not sit one past the sequence in its own chunk: {:?}",
        change.end_offset,
        String::from_utf8_lossy(&chunk.bytes)
    );
}

#[test]
fn a_large_burst_of_output_arrives_intact() {
    // The pump flushes early at a size threshold; nothing may be dropped at the
    // boundary. 5000 lines crosses it many times over.
    let script = format!(
        "i=0; while [ $i -lt 5000 ]; do echo line-$i; i=$((i+1)); done; echo {}\n",
        only_in_output("BURST-DONE"),
    );
    let collected = run("/bin/sh", &[], &[&script], |text| {
        text.contains("BURST-DONE")
    });
    let text = plain(&collected.text);
    assert!(text.contains("BURST-DONE"), "burst never completed");
    for probe in ["line-0", "line-2500", "line-4999"] {
        assert!(
            text.contains(probe),
            "{probe} missing from a 5000-line burst"
        );
    }
}

#[test]
fn shell_integration_markers_survive_the_round_trip() {
    // Emitted by the shell, extracted by the tap, delivered on the chunk. If this
    // breaks, Blocks silently stop forming.
    let script = format!(
        concat!(
            r#"printf '\033]7373;cmd=ZWNobyBoaQ==\007';"#,
            r#"printf '\033]133;C\007';"#,
            "echo hi;",
            r#"printf '\033]133;D;0\007';"#,
            "echo {}\n",
        ),
        only_in_output("MARKERS-DONE"),
    );
    let collected = run("/bin/sh", &[], &[&script], |text| {
        text.contains("MARKERS-DONE")
    });

    let has_executed = collected
        .signals
        .iter()
        .any(|s| matches!(s, ShellSignal::CommandExecuted));
    let finished_zero = collected
        .signals
        .iter()
        .any(|s| matches!(s, ShellSignal::CommandFinished { exit_code: Some(0) }));
    let command = collected.signals.iter().find_map(|s| match s {
        ShellSignal::Meta { meta } => meta.command.clone(),
        _ => None,
    });

    assert!(
        has_executed,
        "no CommandExecuted signal: {:?}",
        collected.signals
    );
    assert!(
        finished_zero,
        "no CommandFinished(0): {:?}",
        collected.signals
    );
    assert_eq!(
        command.as_deref(),
        Some("echo hi"),
        "the base64 command did not decode"
    );
}

#[test]
fn a_bell_byte_reaches_the_renderer_untouched() {
    // The bell is the one control character Tervin deliberately does not act on here.
    // Everything else the tap recognises — OSC 133, OSC 7, OSC 0/2, OSC 52 — is lifted
    // out of the stream and delivered as a `ShellSignal`, so it would be reasonable to
    // assume BEL is consumed the same way. It is not, and the renderer is where it has
    // to arrive: xterm owns `onBell`, and a byte swallowed down here would leave the
    // visual bell wired to an event that never fires.
    //
    // `plain` is what makes this a claim about a *bare* BEL rather than about any 0x07
    // in the stream: it walks OSC and DCS sequences past their terminator, and shell
    // integration terminates every one of its own markers with 0x07. Asserting on the
    // raw text would be satisfied by a marker the tap was about to remove anyway.
    let script = format!("printf '\\a'; echo {}\n", only_in_output("BELL-DONE"));
    let collected = run("/bin/sh", &[], &[&script], |text| {
        text.contains("BELL-DONE")
    });

    // Not the shell's own echo of the line: a PTY echoes `printf '\a'` as the eight
    // characters that were typed, backslash and `a` among them, and never as 0x07.
    let text = plain(&collected.text);
    assert!(
        text.contains("BELL-DONE"),
        "the command never ran, so nothing rang:\n{text:?}"
    );
    assert!(
        text.contains('\u{7}'),
        "the bell was consumed before it reached the frontend path:\n{text:?}"
    );
}

#[test]
fn an_osc_52_write_becomes_a_request_and_an_osc_52_read_gets_no_answer() {
    // Both halves of OSC 52 in one real stream, because the two are one sequence and a
    // parser that gets the split wrong gets it wrong here rather than in isolation.
    //
    // The write is surfaced as a request carrying the decoded bytes — the terminal does
    // not touch the clipboard, which is a decision for someone who can see who is
    // asking. The read is surfaced as a refusal and answered with nothing at all: a
    // reply would put this machine's clipboard into a program that may be running on
    // another one.
    let script = format!(
        concat!(
            r#"printf '\033]52;c;aGVsbG8=\007';"#,
            r#"printf '\033]52;c;?\007';"#,
            "echo {}\n",
        ),
        only_in_output("CLIP-DONE"),
    );
    let collected = run("/bin/sh", &[], &[&script], |text| {
        text.contains("CLIP-DONE")
    });

    assert!(
        plain(&collected.text).contains("CLIP-DONE"),
        "the script never ran, so nothing asked for the clipboard:\n{:?}",
        collected.text
    );
    assert!(
        collected.signals.iter().any(|s| matches!(
            s,
            ShellSignal::ClipboardWriteRequested { selection, bytes }
                if selection == "c" && bytes == b"hello"
        )),
        "the write did not survive the round trip: {:?}",
        collected.signals
    );
    assert!(
        collected.signals.iter().any(|s| matches!(
            s,
            ShellSignal::ClipboardReadRequested { selection } if selection == "c"
        )),
        "the read was dropped rather than refused out loud: {:?}",
        collected.signals
    );

    // The claim the rest of this is in aid of. `queries` is the one list a consumer
    // answers the program from; nothing else in Tervin writes to a pane on the
    // program's behalf. An OSC 52 read leaves it empty, so there is no reply to send.
    assert!(
        collected.queries.is_empty(),
        "an OSC 52 read produced something for the terminal to answer: {:?}",
        collected.queries
    );
}

#[test]
fn a_resize_reaches_the_child() {
    // Resizing must deliver SIGWINCH, or every full-screen program reflows wrong.
    let pane = PaneId::new();
    let mut config = PtyConfig::command(
        pane,
        "/bin/sh",
        vec![],
        Some(std::env::temp_dir().display().to_string()),
    );
    config.cols = 80;
    config.rows = 24;

    let (tx, rx) = mpsc::channel::<PtyEvent>();
    let session = PtySession::spawn(
        config,
        Arc::new(move |e| {
            let _ = tx.send(e);
        }),
    )
    .unwrap();

    std::thread::sleep(Duration::from_millis(500));
    session.resize(120, 40).expect("resize failed");
    assert_eq!(session.size(), (120, 40));

    // Ask the shell what size it thinks it is.
    std::thread::sleep(Duration::from_millis(300));
    session
        .write(b"stty size 2>/dev/null || echo no-stty\n")
        .unwrap();

    let mut text = String::new();
    let deadline = Instant::now() + TIMEOUT;
    while Instant::now() < deadline {
        match rx.recv_timeout(Duration::from_millis(250)) {
            Ok(PtyEvent::Chunk(chunk)) => {
                text.push_str(&String::from_utf8_lossy(&chunk.bytes));
                if text.contains("40 120") || text.contains("no-stty") {
                    break;
                }
            }
            Ok(PtyEvent::Exited { .. }) => break,
            Err(mpsc::RecvTimeoutError::Timeout) => continue,
            Err(_) => break,
        }
    }
    let _ = session.kill();

    let plain_text = plain(&text);
    if plain_text.contains("no-stty") {
        // No `stty` here; the resize call itself still succeeded above.
        return;
    }
    assert!(
        plain_text.contains("40 120"),
        "the child did not observe the new size. Got:\n{plain_text}"
    );
}

#[test]
fn a_child_that_exits_is_reported_with_its_status() {
    // A pane must not appear to be running after its process is gone.
    let pane = PaneId::new();
    let config = PtyConfig::command(
        pane,
        "/bin/sh",
        vec!["-c".to_string(), "exit 3".to_string()],
        None,
    );

    let (tx, rx) = mpsc::channel::<PtyEvent>();
    let session = PtySession::spawn(
        config,
        Arc::new(move |e| {
            let _ = tx.send(e);
        }),
    )
    .unwrap();

    let deadline = Instant::now() + TIMEOUT;
    let mut exit = None;
    while Instant::now() < deadline {
        match rx.recv_timeout(Duration::from_millis(250)) {
            Ok(PtyEvent::Exited { exit_code, .. }) => {
                exit = Some(exit_code);
                break;
            }
            Ok(_) => continue,
            Err(mpsc::RecvTimeoutError::Timeout) => continue,
            Err(_) => break,
        }
    }

    assert_eq!(exit, Some(Some(3)), "expected an exit status of 3");
    assert!(!session.is_alive(), "session still reports as alive");
}

#[test]
fn tervin_identifies_itself_to_the_child() {
    // Shell hooks key off TERM_PROGRAM, and truecolor must be advertised or
    // prompts fall back to 256 colours.
    let collected = run(
        "/bin/sh",
        &[],
        &["echo \"[$TERM_PROGRAM|$COLORTERM|$TERM]\"\n"],
        |text| text.contains("Tervin|"),
    );
    let text = plain(&collected.text);
    assert!(
        text.contains("Tervin|truecolor|xterm-256color"),
        "got:\n{text}"
    );
}

#[test]
fn a_pane_is_not_a_continuation_of_an_agent_session() {
    // Tervin inherits these whenever it is launched from inside an agent session,
    // and a shell that inherits them is not the shell the user thinks they opened.
    // `claude` run in such a pane sees the marker, decides it is a child session,
    // and silently stops saving transcripts — which is how this was found.
    //
    // Set on this process so the child can only be clean if the pane scrubs them.
    // SAFETY: single-threaded at this point in the test; no other thread reads the
    // environment concurrently.
    unsafe {
        std::env::set_var("CLAUDE_CODE_CHILD_SESSION", "1");
        std::env::set_var("CLAUDECODE", "1");
        // The build tool that launched Tervin leaks these the same way.
        std::env::set_var("npm_lifecycle_event", "app");
        std::env::set_var("INIT_CWD", "/somewhere/else");
    }

    let marker = only_in_output("child-marker");
    let collected = run(
        "/bin/sh",
        &[],
        &[&format!(
            "echo {}${{CLAUDE_CODE_CHILD_SESSION:-none}}-${{CLAUDECODE:-none}}-${{npm_lifecycle_event:-none}}-${{INIT_CWD:-none}}\n",
            marker
        )],
        |text| text.contains("child-marker"),
    );
    let text = plain(&collected.text);

    assert!(
        text.contains("child-marker") && text.contains("none-none-none-none"),
        "the pane inherited state from whatever launched Tervin:\n{text}"
    );
}
