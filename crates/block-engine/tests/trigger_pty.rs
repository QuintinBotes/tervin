//! Triggers against a real pseudo-terminal.
//!
//! The unit tests in `trigger.rs` feed the scanner byte slices chosen to split in the
//! awkward places. These cover what choosing cannot: that a real shell's output, cut
//! wherever a real PTY's reads happened to land and coalesced by the real pump, still
//! fires on the line a reader would point at.
//!
//! That is the claim worth testing here, because every intermediate step is a place it
//! could go wrong — the kernel's line discipline turns `\n` into `\r\n`, the pump
//! batches on a timer, and a chunk boundary can fall inside an escape sequence.

use block_engine::parse::strip_ansi;
use block_engine::trigger::{CompiledTriggers, Trigger, TriggerHit, TriggerScanner};
use std::path::Path;
use std::sync::mpsc;
use std::sync::Arc;
use std::time::{Duration, Instant};
use terminal_core::{PtyConfig, PtyEvent, PtySession};
use tervin_core::PaneId;

/// How long to wait for a shell to run a script and exit.
///
/// Generous because a loaded machine running the whole suite in parallel is the
/// normal case for this, not the exception.
const TIMEOUT: Duration = Duration::from_secs(20);

/// Run `script` under `/bin/sh`, feeding every chunk to a scanner as it arrives.
///
/// Returns the hits and the raw bytes, so a test can work out for itself what the
/// line numbers should have been rather than being told.
fn run(script: &str, triggers: &CompiledTriggers) -> (Vec<TriggerHit>, Vec<u8>) {
    let pane = PaneId::new();
    let mut config = PtyConfig::command(
        pane,
        "/bin/sh",
        vec!["-c".to_string(), script.to_string()],
        Some(std::env::temp_dir().display().to_string()),
    );
    config.cols = 80;
    config.rows = 24;

    let (tx, rx) = mpsc::channel::<PtyEvent>();
    let sink = Arc::new(move |event: PtyEvent| {
        let _ = tx.send(event);
    });
    let session = PtySession::spawn(config, sink).expect("could not open a pty");

    let mut scanner = TriggerScanner::new();
    let mut hits: Vec<TriggerHit> = Vec::new();
    let mut raw: Vec<u8> = Vec::new();
    let deadline = Instant::now() + TIMEOUT;

    while Instant::now() < deadline {
        match rx.recv_timeout(Duration::from_millis(250)) {
            // A pane's line discipline changing carries no bytes, and bytes are
            // what a trigger matches on. `terminal-core`'s `secure_input.rs` is
            // where the transition itself is asserted.
            Ok(PtyEvent::SecureInput { .. }) => {}
            Ok(PtyEvent::Chunk(chunk)) => {
                raw.extend_from_slice(&chunk.bytes);
                // Fed one chunk at a time, exactly as a pane would: the point is that
                // the boundaries are the PTY's, not the test's.
                let fired = scanner.feed(triggers, &chunk.bytes);
                assert_eq!(fired.suppressed, 0, "the fire cap should not engage here");
                hits.extend(fired.hits);
            }
            Ok(PtyEvent::Exited { .. }) => break,
            Err(mpsc::RecvTimeoutError::Timeout) => continue,
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }
    }

    // A shell's last line arrives with its newline, but `finish` is what a pane calls
    // when a command ends and it is part of the path being tested.
    hits.extend(scanner.finish(triggers).hits);
    drop(session);
    (hits, raw)
}

/// The lines as `block_output` hands them over and `BlocksPanel` numbers them: escape
/// sequences off, split on `\n`, a trailing carriage return dropped.
fn panel_lines(raw: &[u8]) -> Vec<String> {
    strip_ansi(&String::from_utf8_lossy(raw))
        .split('\n')
        .map(|l| l.trim_end_matches('\r').to_string())
        .collect()
}

fn compile(name: &str, pattern: &str) -> CompiledTriggers {
    let (compiled, problems) = CompiledTriggers::compile(&[Trigger::new(name, pattern)]);
    assert!(problems.is_empty(), "{problems:?}");
    compiled
}

#[test]
fn a_trigger_fires_on_the_line_a_real_shell_printed_it_on() {
    if !Path::new("/bin/sh").exists() {
        return;
    }
    let triggers = compile("Build failed", r"^error\[E\d+\]:");
    let (hits, raw) = run(
        "printf 'Compiling one v0.1.0\\n'\n\
         printf 'Compiling two v0.2.0\\n'\n\
         printf '\\033[1;31merror[E0308]\\033[0m: mismatched types\\n'\n\
         printf '  --> src/lib.rs:9:5\\n'\n",
        &triggers,
    );

    assert_eq!(hits.len(), 1, "{hits:?}");
    let lines = panel_lines(&raw);
    let expected = lines
        .iter()
        .position(|l| l.starts_with("error[E0308]"))
        .expect("the shell should have printed the error line")
        + 1;

    assert_eq!(
        hits[0].line as usize, expected,
        "a hit on line {} would highlight the wrong row of {lines:?}",
        hits[0].line
    );
    assert_eq!(hits[0].text, lines[expected - 1]);
    assert_eq!(&hits[0].text[hits[0].start..hits[0].end], "error[E0308]:");
    assert!(!hits[0].truncated);
}

#[test]
fn output_long_enough_to_arrive_in_several_reads_still_fires_on_the_right_line() {
    if !Path::new("/bin/sh").exists() {
        return;
    }
    // Two thousand lines is well past what one PTY read returns, so the chunk
    // boundaries here are the kernel's own and land wherever they land. This is the
    // case a scanner without carry-over state passes on a small input and fails on a
    // build log.
    let triggers = compile("Build failed", r"^error\[E\d+\]:");
    let (hits, raw) = run(
        "i=1\n\
         while [ $i -le 2000 ]; do printf '\\033[2mline %d of output\\033[0m\\n' \"$i\"; i=$((i+1)); done\n\
         printf '\\033[1;31merror[E0308]\\033[0m: mismatched types\\n'\n",
        &triggers,
    );

    let lines = panel_lines(&raw);
    let expected = lines
        .iter()
        .position(|l| l.starts_with("error[E0308]"))
        .expect("the shell should have printed the error line")
        + 1;

    assert!(
        expected > 2000,
        "the loop did not run: {} lines",
        lines.len()
    );
    assert_eq!(hits.len(), 1, "{hits:?}");
    assert_eq!(
        hits[0].line as usize,
        expected,
        "the line number drifted across {} bytes of real PTY output",
        raw.len()
    );
    assert_eq!(hits[0].text, "error[E0308]: mismatched types");
}

#[test]
fn a_pattern_anchored_to_a_line_end_matches_what_the_shell_wrote_not_the_line_ending() {
    if !Path::new("/bin/sh").exists() {
        return;
    }
    // A PTY's line discipline turns `\n` into `\r\n` on the way out, so the byte
    // before the line feed is a carriage return the user never typed and cannot see.
    // `types$` written against what is on screen has to match.
    let triggers = compile("Type error", "mismatched types$");
    let (hits, raw) = run(
        "printf '\\033[31merror\\033[0m: mismatched types\\n'\n",
        &triggers,
    );

    assert!(
        raw.windows(2).any(|w| w == b"\r\n"),
        "the pty did not translate the line ending, so this proves nothing"
    );
    assert_eq!(hits.len(), 1, "{hits:?}");
    assert_eq!(hits[0].text, "error: mismatched types");
}
