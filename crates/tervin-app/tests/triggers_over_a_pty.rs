//! Triggers against a real terminal, rather than against a description of one.
//!
//! real process on a real PTY → the OSC scanner → `BlockBuilder` → `TriggerFired`
//!
//! The unit tests in `block-engine` feed the builder bytes a test wrote. What they
//! cannot answer is whether a match survives the shape output actually arrives in: a
//! kernel that splits reads wherever it filled its buffer, a line discipline that turns
//! every `\n` into `\r\n`, and an alternate screen that comes and goes between reads
//! rather than inside one chunk.
//!
//! The shell markers here are written by `printf` rather than by an injected zsh hook.
//! That is deliberate and it is the one thing this file does not prove: that a real
//! shell emits them is `blocks_end_to_end.rs`'s claim, made against a login zsh, and
//! repeating it here would mean two test binaries starting login shells at the same
//! time — the concurrency that file documents as the cause of its worst flake. What is
//! real here is everything downstream of the bytes, which is where triggers live.

use block_engine::{BlockBuilder, BlockEvent, BlockFilter, CompiledTriggers, Store, Trigger};
use std::sync::mpsc;
use std::sync::Arc;
use std::time::{Duration, Instant};
use terminal_core::{PtyConfig, PtyEvent};
use tervin_app::trigger_capture::{self, PendingCaptures, MAX_CAPTURES_PER_BLOCK};
use tervin_core::{BlockId, PaneId, SessionId};

/// How long to wait for a process that prints a few lines and exits.
///
/// Everything driven here is `printf` and `sleep` under `/bin/sh`, measured in
/// milliseconds. Ten seconds is roughly two orders of magnitude past that, so it is
/// only ever reached when something is actually wrong — and it is short enough that a
/// wrong answer arrives as a failure rather than as a suite that appears to hang.
const TIMEOUT: Duration = Duration::from_secs(10);

/// What one pane produced.
#[derive(Default)]
struct Seen {
    fired: Vec<Fire>,
    /// Raw output, lossily, so a failure can show what the terminal actually printed
    /// rather than only that nothing matched it.
    text: String,
    /// The same, but only from chunks the pump marked as alternate-screen.
    ///
    /// Kept so a test making a negative claim about the alternate screen can show the
    /// line under test actually arrived inside one. Without it, a pump that coalesced
    /// the whole run into a single not-alternate chunk would satisfy "nothing fired
    /// while it was up" by never putting anything up.
    alt_screen_text: String,
    /// Set when the process ended, so a test can say "it exited" instead of "it timed
    /// out" — which are different failures.
    exited: bool,
}

/// One match, flattened to what a test asserts about.
#[derive(Debug, PartialEq, Eq)]
struct Fire {
    trigger: String,
    block: Option<String>,
    line: Option<u32>,
    text: String,
}

/// Run a command on a real PTY and collect every trigger match, to the end of output.
///
/// `set_launch_command` is deliberately not called: these panes are opened on `sh`,
/// which is not a handoff, and the integration state is not what is under test.
fn run(triggers: &[(&str, &str)], script: &str) -> Seen {
    drive(compile(triggers), script, |_| {})
}

/// The same, with every Block event handed to `watch` on the way past.
///
/// This is where the capture tests hook in, and they hook in here rather than at a
/// seam of their own for a reason: what they are testing is an ordering — a match
/// queued while a command runs, written when the Block that match points at reaches the
/// database — and an ordering is only real against the events in the order a terminal
/// produced them.
fn drive(
    compiled: Arc<CompiledTriggers>,
    script: &str,
    mut watch: impl FnMut(&BlockEvent),
) -> Seen {
    let pane = PaneId::new();
    let spill = Scratch::new();

    let mut config = PtyConfig::command(
        pane.clone(),
        "/bin/sh",
        vec!["-c".to_string(), script.to_string()],
        Some(std::env::temp_dir().display().to_string()),
    );
    config.cols = 100;
    config.rows = 30;

    let (tx, rx) = mpsc::channel::<PtyEvent>();
    let session = terminal_core::PtySession::spawn(
        config,
        Arc::new(move |event| {
            let _ = tx.send(event);
        }),
    )
    .expect("could not open a pty");

    let mut builder = BlockBuilder::new(
        pane,
        SessionId::new(),
        std::env::temp_dir().display().to_string(),
        spill.path().to_path_buf(),
    );
    builder.set_triggers(compiled);

    // The script writes a shell's marks by hand and holds no secret to sign them with, so
    // they are read again as if it had. What a real shell signs is `blocks_end_to_end.rs`'s.
    let mut marks = terminal_core::ChunkAssembler::believing_every_mark();
    let mut seen = Seen::default();
    let deadline = Instant::now() + TIMEOUT;
    while Instant::now() < deadline && !seen.exited {
        match rx.recv_timeout(Duration::from_millis(50)) {
            Ok(PtyEvent::Chunk(chunk)) => {
                marks.push(&chunk.bytes);
                let chunk = marks.take(
                    chunk.pane_id,
                    chunk.color_scheme_updates,
                    chunk.alternate_screen,
                );
                let text = String::from_utf8_lossy(&chunk.bytes);
                seen.text.push_str(&text);
                if chunk.alternate_screen {
                    seen.alt_screen_text.push_str(&text);
                }
                absorb(builder.consume(&chunk), &mut seen, &mut watch);
            }
            // Not what this file is about: a trigger fires on a Block, and a
            // line-discipline transition is not one. `terminal-core`'s
            // `secure_input.rs` is where it is asserted.
            Ok(PtyEvent::SecureInput { .. }) => {}
            Ok(PtyEvent::Exited { exit_code, .. }) => {
                absorb(builder.on_session_end(exit_code), &mut seen, &mut watch);
                seen.exited = true;
            }
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }
    }
    let _ = session.kill();
    seen
}

fn absorb(events: Vec<BlockEvent>, seen: &mut Seen, watch: &mut impl FnMut(&BlockEvent)) {
    for event in events {
        watch(&event);
        if let BlockEvent::TriggerFired {
            block_id,
            trigger,
            line,
            text,
            ..
        } = event
        {
            seen.fired.push(Fire {
                trigger: trigger.name.clone(),
                block: block_id.map(|id| id.to_string()),
                line,
                text,
            });
        }
    }
}

fn compile(patterns: &[(&str, &str)]) -> Arc<CompiledTriggers> {
    let triggers: Vec<Trigger> = patterns
        .iter()
        .map(|(name, pattern)| Trigger::new(*name, *pattern))
        .collect();
    compile_set(&triggers)
}

fn compile_set(triggers: &[Trigger]) -> Arc<CompiledTriggers> {
    let (compiled, problems) = CompiledTriggers::compile(triggers);
    assert!(
        problems.is_empty(),
        "a test pattern did not compile: {problems:?}"
    );
    Arc::new(compiled)
}

/// A directory under the system temp dir that cleans itself up.
///
/// Every run needs one for the builder's spill path, and no Block here grows past the
/// inline cap so nothing is written there. The capture tests put a workspace database in
/// one too, which is what keeps them off `~/Library/Application Support/tervin`: a test
/// that wrote into the account running it would be a test that edits the user's history.
/// Removed on drop, so a failing run leaves nothing behind either.
struct Scratch(std::path::PathBuf);

impl Scratch {
    fn new() -> Self {
        let dir = std::env::temp_dir().join(format!(
            "tervin-trigger-spill-{}-{}",
            std::process::id(),
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&dir).expect("could not make a scratch directory");
        Self(dir)
    }

    fn path(&self) -> &std::path::Path {
        &self.0
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        std::fs::remove_dir_all(&self.0).ok();
    }
}

/// The end of a byte stream, for a failure message that has to show terminal output.
fn tail(text: &str) -> String {
    let cut = text.char_indices().rev().nth(300).map_or(0, |(i, _)| i);
    text[cut..].to_string()
}

/// The two marks a shell writes around a command it is running.
///
/// `133;C` says the command has started, which is where a Block's output — and the
/// line numbering a match reports against it — begins. `133;D` carries the status.
const COMMAND_START: &str = "\\033]133;C\\007";
const COMMAND_DONE: &str = "\\033]133;D;101\\007";

/// The command line the shell reports before it runs one, as Tervin's own hook sends it.
///
/// Base64 of `make build`, because a command line can contain `;` and the OSC that
/// carries it is `;`-delimited. Sent so the stored Block has a command on it: a Block
/// with no command would make the search assertion below weaker than it looks, since
/// there would be no command text for the query to have matched instead of the note.
const COMMAND_META: &str = "\\033]7373;cmd=bWFrZSBidWlsZA==\\007";

#[test]
fn a_line_a_real_terminal_printed_fires_its_trigger_once_and_says_where() {
    // The claim the whole feature rests on: a pattern someone typed into Settings
    // matches a line a process actually printed, exactly once, and names the row a
    // reader would find it on.
    //
    // `\n` is written, `\r\n` arrives — the line discipline is real here — and the
    // match still has to be against the line as it reads.
    let seen = run(
        &[("Rust error", r"^error(\[E\d+\])?: ")],
        &format!(
            "printf '{COMMAND_START}'; \
             printf 'error: mismatched types\\n'; \
             printf '   expected u32, found String\\n'; \
             printf '{COMMAND_DONE}'"
        ),
    );

    assert_eq!(
        seen.fired.len(),
        1,
        "expected one match, got {:?}; output was {:?}",
        seen.fired,
        tail(&seen.text)
    );
    let fire = &seen.fired[0];
    assert_eq!(fire.trigger, "Rust error");
    assert_eq!(fire.text, "error: mismatched types");
    // Line 1 of the Block's output, which is what `block_output` numbers from and what
    // the gutter in the Blocks panel draws against. Not line 1 of the pane.
    assert_eq!(fire.line, Some(1));
    assert!(
        fire.block.is_some(),
        "a match inside a Block did not name it"
    );
}

/// How long the alternate screen is held before and after the line under test.
///
/// The PTY pump coalesces for 6ms, so this is fifty times the window it would take to
/// land the repaint and the line in one chunk — which is the shape that would make the
/// test pass for the wrong reason, by never presenting a chunk that is inside the
/// alternate screen at all.
const ALT_SCREEN_HOLD: &str = "0.3";

#[test]
fn a_full_screen_program_fires_nothing_while_it_holds_the_screen() {
    // `less` on a build log paints `error:` onto the screen again on every keystroke.
    // Those bytes are a repaint rather than output, and a trigger that matched them
    // would fire per scroll — which is why Block capture stops in the same place.
    //
    // The same line is printed twice, once inside the alternate screen and once after
    // it is given back, so the negative claim is not vacuous: a match that arrived is
    // proof the pattern and the text agree.
    let seen = run(
        &[("Rust error", "^error: ")],
        &format!(
            "printf '\\033[?1049h'; sleep {ALT_SCREEN_HOLD}; \
             printf 'error: mismatched types\\n'; sleep {ALT_SCREEN_HOLD}; \
             printf '\\033[?1049l'; sleep {ALT_SCREEN_HOLD}; \
             printf 'error: mismatched types\\n'"
        ),
    );

    // First: the line under test really did arrive while the alternate screen was up.
    // Asserted before the claim it supports, because without it "nothing fired" would
    // be satisfied by an alternate screen that was never observed.
    assert!(
        seen.alt_screen_text.contains("error: mismatched types"),
        "the line never arrived inside the alternate screen, so nothing was tested; \
         output was {:?}",
        tail(&seen.text)
    );
    assert_eq!(
        seen.fired.len(),
        1,
        "expected the second line only, got {:?}; output was {:?}",
        seen.fired,
        tail(&seen.text)
    );
    assert_eq!(seen.fired[0].text, "error: mismatched types");
}

#[test]
fn a_pane_that_never_opens_a_block_still_fires_and_says_it_has_no_row_to_point_at() {
    // A pane opened as `ssh build-server` has no local shell to bracket anything, so no
    // `133;C` ever arrives and no Block ever forms. That is the pane a trigger matters
    // most in — nothing else is watching that output — and it is the one where a line
    // number would be a lie, because there is no stored output to count against.
    let seen = run(
        &[("Rust error", "^error: ")],
        "printf 'building\\n'; printf 'error: mismatched types\\n'",
    );

    assert_eq!(
        seen.fired,
        vec![Fire {
            trigger: "Rust error".to_string(),
            block: None,
            line: None,
            text: "error: mismatched types".to_string(),
        }],
        "output was {:?}",
        tail(&seen.text)
    );
}

#[test]
fn the_last_line_of_a_command_fires_even_though_nothing_followed_it() {
    // `printf 'error: no newline'` is output, and the line a command ended on is the
    // one a person is most likely to be waiting for. Nothing else in the stream flushes
    // it: the process exits, and the match has to happen on the way out.
    let seen = run(
        &[("Rust error", "^error: ")],
        "printf 'error: build failed'",
    );

    assert_eq!(
        seen.fired.len(),
        1,
        "the final line without a newline never fired: {:?}; output was {:?}",
        seen.fired,
        tail(&seen.text)
    );
    assert_eq!(seen.fired[0].text, "error: build failed");
}

#[test]
fn a_pattern_written_against_colour_matches_the_word_the_reader_sees() {
    // `cargo` writes `\x1b[1m\x1b[31merror`, and `^error` means the word on the screen.
    // This is why matching happens in the Block engine, one crate above the raw bytes:
    // the escape sequences have to come off first, and they have to come off the same
    // way the Block preview and the search index take them off.
    let seen = run(
        &[("Rust error", "^error")],
        "printf '\\033[1m\\033[31merror\\033[0m: mismatched types\\n'",
    );

    assert_eq!(
        seen.fired.len(),
        1,
        "colour hid the word from the pattern: {:?}; output was {:?}",
        seen.fired,
        tail(&seen.text)
    );
    assert_eq!(seen.fired[0].text, "error: mismatched types");
}

// ------------------------------------------------------------------ capture
//
// The capture action, wired the way `handle_block_events` wires it. A match is queued
// while the command is still running and written once the Block it points at is in the
// database, which is the constraint the whole action turns on: `add_annotation` refuses
// a Block that is not there yet, and a Block is only there once it has finished.

/// What one capturing run left behind.
struct Captured {
    seen: Seen,
    /// Every Block that finished, in the order they did.
    blocks: Vec<BlockId>,
}

/// Run a script with capturing triggers and take the matches all the way to the store.
///
/// The order here is `handle_block_events`'s order, and it is the thing under test:
/// queue on the way past, take on `Finished`, write after the Block is persisted. It is
/// rebuilt rather than driven through `AppState` because that needs a Tauri app handle
/// to exist — but every part of it is the real one, including the terminal producing
/// the events and the SQLite database receiving the notes.
fn capture_run(store: &Store, triggers: &[Trigger], script: &str) -> Captured {
    let compiled = compile_set(triggers);
    let pending = PendingCaptures::default();
    let mut blocks: Vec<BlockId> = Vec::new();

    let seen = drive(Arc::clone(&compiled), script, |event| match event {
        BlockEvent::TriggerFired {
            block_id,
            trigger,
            line,
            text,
            ..
        } => {
            pending.observe(
                &compiled,
                block_id.as_ref(),
                *line,
                &trigger.id,
                &trigger.name,
                text,
            );
        }
        BlockEvent::Finished(block) => {
            let queued = pending.take(&block.id);
            store
                .upsert_block(block)
                .expect("could not persist a finished block");
            if let Some(queued) = queued {
                trigger_capture::write(store, &block.id, queued);
            }
            blocks.push(block.id.clone());
        }
        _ => {}
    });

    Captured { seen, blocks }
}

/// A trigger that captures, named with words that appear nowhere else in the run.
///
/// The name is what the search assertion is made with, so it has to be a phrase only the
/// note could have contributed: a name sharing a word with the command or the output
/// would make a Block that came back for the wrong reason look like a pass.
fn capturing(name: &str, pattern: &str) -> Trigger {
    Trigger::new(name, pattern).with_actions(vec![block_engine::TriggerAction::Capture])
}

/// The stored output of one Block, numbered the way an annotation's range is.
fn stored_lines(store: &Store, block: &BlockId) -> Vec<String> {
    let raw = store
        .read_full_output(block)
        .expect("read the block's output");
    let text = block_engine::parse::strip_ansi(&String::from_utf8_lossy(&raw));
    text.split('\n')
        .map(|l| l.trim_end_matches('\r').to_string())
        .collect()
}

#[test]
fn a_captured_match_is_written_onto_the_block_and_found_later_by_the_triggers_name() {
    // The whole of "a capture is retrievable later", end to end: a real process prints a
    // line, a trigger the user wrote matches it, and weeks afterwards the run is found
    // by typing the trigger's name into History — with the note sitting on the line that
    // matched rather than on the Block in general.
    //
    // On disk and reopened, because "later" is the claim. An in-memory database would
    // prove the row was inserted and nothing about it still being there.
    let scratch = Scratch::new();
    let db = scratch.path().join("workspace.db");
    let store = Store::open(&db).expect("could not open a store");

    let trigger = capturing("Cargo failure", r"^error(\[E\d+\])?: ");
    let captured = capture_run(
        &store,
        std::slice::from_ref(&trigger),
        &format!(
            "printf '{COMMAND_META}'; printf '{COMMAND_START}'; \
             printf 'building\\n'; \
             printf 'error: nope\\n'; \
             printf '{COMMAND_DONE}'"
        ),
    );

    let block = captured
        .blocks
        .first()
        .unwrap_or_else(|| {
            panic!(
                "no block finished; output was {:?}",
                tail(&captured.seen.text)
            )
        })
        .clone();
    // Line 2, not line 1: the anchor is the line that matched, and a note that always
    // landed on the first line would satisfy every other assertion here.
    assert_eq!(
        captured
            .seen
            .fired
            .iter()
            .map(|f| f.line)
            .collect::<Vec<_>>(),
        vec![Some(2)],
        "output was {:?}",
        tail(&captured.seen.text)
    );

    drop(store);
    let store = Store::open(&db).expect("could not reopen the store");

    let annotations = store.annotations_for(&block).expect("read the annotations");
    assert_eq!(
        annotations.len(),
        1,
        "expected one capture, got {annotations:?}"
    );
    let note = &annotations[0];
    assert_eq!((note.first_line, note.last_line), (2, 2));
    assert_eq!(
        note.text,
        "Trigger \u{201c}Cargo failure\u{201d} matched: error: nope"
    );
    // And that range is the matched line of the *stored* output, counted the way
    // `block_output` counts it. Without this the two numbers above are only consistent
    // with each other.
    let lines = stored_lines(&store, &block);
    assert_eq!(lines[note.first_line as usize - 1], "error: nope");

    // The Block came back for a phrase that exists nowhere in it except the note.
    let stored = store
        .get_block(&block)
        .expect("read it back")
        .expect("it is there");
    assert_eq!(stored.command, "make build");
    assert!(
        !captured.seen.text.contains("Cargo") && !stored.command.contains("Cargo"),
        "the trigger's name is in the run itself, so the search below would prove nothing"
    );
    let found = store
        .query_blocks(&BlockFilter {
            text: Some("Cargo failure".to_string()),
            ..Default::default()
        })
        .expect("query history");
    assert_eq!(
        found.iter().map(|b| b.id.clone()).collect::<Vec<_>>(),
        vec![block],
        "the trigger's own name did not find the run it fired on"
    );
}

/// How many matching lines the cap is put against.
///
/// Four times [`MAX_CAPTURES_PER_BLOCK`], so the number the overflow sentence has to
/// carry is an exact one — 300 — rather than "some". Well under the scanner's thousand
/// matches a second, so nothing here is suppressed before it reaches the queue: this
/// test is about the cap on what is *written*, and the two bounds would otherwise be
/// indistinguishable in the result.
const MATCHING_LINES: u32 = 4 * MAX_CAPTURES_PER_BLOCK as u32;

#[test]
fn a_pattern_matching_every_line_stops_at_the_cap_and_says_how_many_it_did_not_write() {
    // `^warning` against a build log is the ordinary way to write a trigger that matches
    // two hundred thousand times. Every one of those is a row in `block_annotations` and
    // an indexed row in `annotations_fts`, so "capture executes nothing" is not the same
    // as "capture costs nothing", and the bound has to hold against output that a real
    // command produced rather than against a description of it.
    let scratch = Scratch::new();
    let store = Store::open(&scratch.path().join("workspace.db")).expect("could not open a store");

    let trigger = capturing("Every line", "^error: ");
    let captured = capture_run(
        &store,
        std::slice::from_ref(&trigger),
        // A shell loop rather than `seq` or `jot`: this has to run on any POSIX sh, and
        // a test that skips itself on a missing binary would be a test nobody runs.
        &format!(
            "printf '{COMMAND_START}'; \
             i=0; while [ $i -lt {MATCHING_LINES} ]; do printf 'error: line %s\\n' \"$i\"; \
             i=$((i+1)); done; \
             printf '{COMMAND_DONE}'"
        ),
    );

    let block = captured
        .blocks
        .first()
        .unwrap_or_else(|| {
            panic!(
                "no block finished; output was {:?}",
                tail(&captured.seen.text)
            )
        })
        .clone();
    assert_eq!(
        captured.seen.fired.len(),
        MATCHING_LINES as usize,
        "the terminal did not deliver every line, so the cap was not what was tested"
    );

    let annotations = store.annotations_for(&block).expect("read the annotations");
    // The cap, and one more row that is not a capture: the sentence saying how many
    // there were. Written on the Block rather than logged, because the person it matters
    // to is the one reading the output later and wondering why the marks stop.
    assert_eq!(annotations.len(), MAX_CAPTURES_PER_BLOCK + 1);
    assert_eq!(
        annotations
            .iter()
            .take(MAX_CAPTURES_PER_BLOCK)
            .map(|a| a.first_line)
            .collect::<Vec<_>>(),
        (1..=MAX_CAPTURES_PER_BLOCK as u32).collect::<Vec<_>>(),
        "the captures that were written are not the first matches in the output"
    );
    let overflow = annotations.last().expect("the sentence about the cap");
    assert_eq!(
        overflow.text,
        format!(
            "Tervin writes at most {MAX_CAPTURES_PER_BLOCK} trigger captures on one Block. \
             {} further matches in this Block were not written.",
            MATCHING_LINES as usize - MAX_CAPTURES_PER_BLOCK
        )
    );
    // Where the marks stopped, so it is read at the point it explains.
    assert_eq!(overflow.first_line, MATCHING_LINES);
}
