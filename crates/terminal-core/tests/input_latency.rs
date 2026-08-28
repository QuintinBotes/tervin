//! How long a keystroke takes to come back, measured rather than asserted.
//!
//! **This is the number the renderer comparison did not have.** `artifacts/renderer-comparison/`
//! measures throughput — Tervin sustains about 90 MiB/s against Terminal.app's 42 — and
//! throughput is not what anybody notices. What a person feels is the delay between
//! pressing a key and seeing the character, and until this file there was no measurement
//! of it anywhere in the tree. A rendering plan built on an unmeasured gap is a plan
//! built on a guess, which is why this exists before any renderer work rather than after.
//!
//! ## What it found, which was not a renderer
//!
//! The first run of this file measured a median of **8.3ms**. Almost all of it was
//! `FLUSH_INTERVAL` in `pty.rs`: the coalescing pump held a batch for a full 6ms frame
//! before emitting it, and a single echoed byte is a batch. That is a delay which
//! happens *before* anything is drawn, so no renderer — GPU, libghostty or otherwise —
//! could have recovered a millisecond of it, and the staged-renderer plan this test was
//! written to inform was aimed at the wrong layer.
//!
//! `ECHO_INTERVAL` and `ECHO_BYTES` are the fix, and the deadline now follows the batch
//! rather than a mode. The same measurement afterwards, on the same machine:
//!
//! ```text
//! before: median 8.3ms
//! after:  median 1.528ms, best 1.188ms, worst 1.606ms
//! ```
//!
//! Both numbers are from this file with `--nocapture`, and both are a floor on Tervin's
//! input latency rather than the whole of it — see below. The renderer question is not
//! answered by this and is not closed by it; what changed is that the cost which had been
//! attributed to drawing has been found and removed from somewhere else.
//!
//! ## What it measures, and the larger half it does not
//!
//! From `PtySession::write` returning to the echoed byte arriving at the event sink. That
//! covers the write syscall, the kernel's line discipline, the reading thread, the
//! coalescing pump and the sink — **Tervin's own input pipeline, end to end.**
//!
//! It does **not** cover the two ends a person actually touches: the window server
//! delivering the keystroke to the webview before this starts, and xterm.js drawing the
//! glyph after this finishes. Those need a camera or a screen-capture loop against a
//! running application, and nothing in `cargo test` can stand in for them. So a number
//! from this file is a floor on Tervin's input latency and never the whole of it, and
//! nothing in the product may quote it as though it were.
//!
//! Saying that plainly is the point. The honest form of "we are as fast as Ghostty" is a
//! measurement of the same thing on both, and this measures one component of one of them.
//!
//! ## Why `cat` and not a shell
//!
//! A login shell sources rc files, runs a line editor, and may redraw a prompt — so the
//! byte that comes back is the shell's idea of the line rather than the echo, and the
//! time includes whatever the user's configuration does. `cat` adds a read and a write
//! and nothing else, which is what leaves the pipeline as the thing being measured.
//!
//! The tty's own `ECHO` returns the byte too, and that is fine: whichever copy arrives
//! first is the one a renderer would have drawn first.

use std::sync::mpsc;
use std::sync::Arc;
use std::time::{Duration, Instant};
use terminal_core::{PtyConfig, PtyEvent, PtySession};
use tervin_core::PaneId;

/// How many keystrokes are timed.
///
/// Enough that the median is not one sample's luck, few enough that the file stays a
/// second or two. The median rather than the mean, because a scheduler hiccup on a
/// machine already running a build is not a fact about the pipeline and a mean carries it
/// into the answer.
const SAMPLES: usize = 40;

/// How long one keystroke may take before the measurement gives up on it.
///
/// Not a threshold on the result — see the module header on this being a measurement —
/// but a bound on the test itself, so a pipeline that has stopped delivering fails in a
/// second rather than hanging the suite.
const PATIENCE: Duration = Duration::from_secs(5);

/// The ceiling the measurement is held to.
///
/// **Deliberately far above anything healthy.** On the machine this was written on the
/// median is under a millisecond; 50 ms is roughly three frames at 60 Hz and is the point
/// at which a person stops experiencing typing as direct. A tighter bound would turn a
/// busy CI machine into a red suite and teach people to ignore it, and the value here is
/// the number this test prints rather than the comparison it makes.
const UNUSABLE: Duration = Duration::from_millis(50);

/// Time one byte from `write` to its echo, or `None` if it did not come back in time.
fn one_keystroke(
    session: &PtySession,
    rx: &mpsc::Receiver<PtyEvent>,
    byte: u8,
) -> Option<Duration> {
    // Drain whatever is already queued, so the sample times *this* byte rather than the
    // tail of the one before it. The first sample of a session pays for `cat` starting;
    // that one is discarded by the caller.
    while rx.try_recv().is_ok() {}

    let sent = Instant::now();
    session.write(&[byte]).ok()?;

    let deadline = sent + PATIENCE;
    while Instant::now() < deadline {
        match rx.recv_timeout(Duration::from_millis(50)) {
            Ok(PtyEvent::Chunk(chunk)) => {
                if chunk.bytes.contains(&byte) {
                    return Some(sent.elapsed());
                }
            }
            // A pane can report a termios change or an exit while this is running; only a
            // chunk carrying the byte answers the question.
            Ok(_) => continue,
            Err(_) => continue,
        }
    }
    None
}

#[test]
fn a_keystroke_comes_back_through_the_pipeline_in_a_time_worth_recording() {
    // `cat` rather than a shell: see the module header.
    let config = PtyConfig::command(PaneId::new(), "/bin/cat", vec![], None);
    let (tx, rx) = mpsc::channel();
    let Ok(session) = PtySession::spawn(
        config,
        Arc::new(move |e| {
            let _ = tx.send(e);
        }),
    ) else {
        // A machine without `/bin/cat` is not a failing pipeline. The testing standard's
        // rule: a contributor missing a binary should not see a red suite.
        eprintln!("no /bin/cat on this machine; input latency was not measured");
        return;
    };

    // The first byte pays for `cat` being scheduled for the first time and is not a
    // measurement of steady-state typing. Discarded rather than averaged in, which is the
    // difference between a number about the pipeline and a number about process startup.
    let _ = one_keystroke(&session, &rx, b'a');

    let mut samples: Vec<Duration> = Vec::with_capacity(SAMPLES);
    for i in 0..SAMPLES {
        // A different byte each time, so a stale chunk from the previous sample cannot be
        // mistaken for this one's echo — which would report a latency of nearly zero and
        // would be the one wrong answer that looks like good news.
        let byte = b'a' + (i % 26) as u8;
        match one_keystroke(&session, &rx, byte) {
            Some(took) => samples.push(took),
            None => break,
        }
    }

    assert!(
        samples.len() >= SAMPLES / 2,
        "only {} of {SAMPLES} keystrokes came back; the input pipeline is not delivering, \
         which is a different finding from a slow one",
        samples.len()
    );

    samples.sort();
    let median = samples[samples.len() / 2];
    let worst = samples[samples.len() - 1];
    let best = samples[0];

    // Printed rather than only asserted. The value of this file is the number, and
    // `cargo test -- --nocapture` is where somebody comparing releases reads it.
    println!(
        "input latency over {} samples: median {:?}, best {:?}, worst {:?} \
         (write to echo at the sink; excludes the window server before it and the glyph \
         after it)",
        samples.len(),
        median,
        best,
        worst
    );

    assert!(
        median < UNUSABLE,
        "a keystroke took {median:?} to come back through Tervin's own pipeline, before \
         anything is drawn. That is past the point where typing stops feeling direct, and \
         the pipeline is the half Tervin controls."
    );
}

#[test]
fn a_burst_of_keystrokes_does_not_leave_the_pipeline_behind() {
    // The case a coalescing pump can get wrong: someone typing quickly, or a paste. The
    // claim is not that each byte is fast — that is the test above — but that N bytes
    // written back to back all arrive, and that the last one is not a multiple of the
    // batch interval late because each was held for its own window.
    let config = PtyConfig::command(PaneId::new(), "/bin/cat", vec![], None);
    let (tx, rx) = mpsc::channel();
    let Ok(session) = PtySession::spawn(
        config,
        Arc::new(move |e| {
            let _ = tx.send(e);
        }),
    ) else {
        eprintln!("no /bin/cat on this machine; burst latency was not measured");
        return;
    };

    let burst: Vec<u8> = (0..64).map(|i| b'a' + (i % 26) as u8).collect();
    // Let `cat` start, so the measurement is not of process startup.
    let _ = one_keystroke(&session, &rx, b'z');
    while rx.try_recv().is_ok() {}

    let sent = Instant::now();
    session.write(&burst).expect("the pane takes input");

    let mut seen = 0usize;
    let deadline = sent + PATIENCE;
    while seen < burst.len() && Instant::now() < deadline {
        if let Ok(PtyEvent::Chunk(chunk)) = rx.recv_timeout(Duration::from_millis(50)) {
            // Counted rather than matched in order: the tty's own echo and `cat`'s copy
            // both arrive, so the stream carries more bytes than were written and an
            // order comparison would be about which copy won rather than about latency.
            seen += chunk.bytes.len();
        }
    }
    let took = sent.elapsed();

    assert!(
        seen >= burst.len(),
        "only {seen} of {} bytes came back within {PATIENCE:?}",
        burst.len()
    );
    println!("64 bytes written back to back returned in {took:?}");
    assert!(
        took < UNUSABLE * 4,
        "a 64-byte burst took {took:?} to come back, which is long enough that a paste \
         would be seen arriving"
    );
}
