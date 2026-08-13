//! Turning a byte stream plus shell signals into Blocks.
//!
//! One builder per pane. It consumes coalesced PTY chunks, splits them on signal
//! boundaries so marker bytes never land in captured output, and emits Blocks as
//! they start and finish.
//!
//! Without shell integration the builder simply never opens a Block, and the pane
//! behaves as a continuous terminal. That is the honest fallback: inferring
//! command boundaries by scraping prompts guesses wrong on multi-line prompts,
//! right-hand prompts, and reflow, and a wrong boundary is worse than none.

use crate::model::{
    Block, BlockOutput, BlockStatus, GitContext, DEFAULT_MAX_SPILL, MAX_INLINE_OUTPUT,
};
use crate::parse;
use std::fs::File;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::Instant;
use terminal_core::{AgentActivity, CommandMeta, PendingMarker, PtyChunk, ShellSignal};
use tervin_core::{BlockId, PaneId, SessionId, ThreadId};

/// What the builder produces as it observes a pane.
#[derive(Debug, Clone)]
pub enum BlockEvent {
    /// A command started. The Block is `Running` and has no output yet.
    Started(Block),
    /// More output arrived for the open Block.
    Progress { block_id: BlockId, total_bytes: u64 },
    /// A command finished. This Block is complete and ready to persist.
    Finished(Block),
    /// The working directory changed, which the status rail reflects even when
    /// no command is running.
    ///
    /// The pane travels with it. Without that, a workspace with two panes cannot tell
    /// which one moved — so nothing could act on this, and nothing did.
    CwdChanged {
        pane_id: PaneId,
        cwd: String,
        host: Option<String>,
    },
    /// A program asked to write the system clipboard via OSC 52.
    ///
    /// Surfaced rather than performed: honouring it blindly would let anything
    /// running — including a process on a remote host — take the local clipboard.
    ///
    /// The pane and the host travel with it because between them they *are* the
    /// question. A write arriving over SSH is a different decision from one a local
    /// script made, and an answer worth keeping is an answer about a named machine —
    /// neither of which could be asked when the event carried only the bytes.
    ClipboardRequested {
        pane_id: PaneId,
        host: String,
        selection: String,
        bytes: Vec<u8>,
    },
    /// A program asked to *read* the system clipboard via OSC 52.
    ///
    /// Carried so the refusal can be shown rather than being silent. Tervin never
    /// answers a clipboard read, and this event is the only thing that happens as a
    /// result: there is deliberately no field here a consumer could reply with.
    ClipboardReadRefused {
        pane_id: PaneId,
        host: String,
        selection: String,
    },
    /// An agent running inside the pane reported its own lifecycle.
    ///
    /// Carried through the Block engine because it arrives in the same byte stream
    /// and the builder is what already sees every signal — but it is not a Block.
    /// The pane id travels with it so the app layer can say *which* pane an agent
    /// is working in, which is the only reason to surface it at all.
    AgentActivity {
        pane_id: PaneId,
        activity: AgentActivity,
    },
    /// A program asked for a desktop notification via OSC 777.
    ///
    /// Surfaced, never raised here: a long build finishing is worth a banner, and
    /// a process deciding that for itself is not.
    NotificationRequested {
        pane_id: PaneId,
        title: String,
        body: String,
    },
    /// The program in the pane named itself via OSC 0 or OSC 2.
    ///
    /// Not a Block, and carried here for the same reason as `AgentActivity`: it arrives
    /// in the pane's byte stream and the builder is the one thing that already sees
    /// every signal. The pane id travels with it because a title only means anything
    /// once you know which pane is wearing it.
    ///
    /// Emitted only when the title actually changed — see `last_title`.
    TitleChanged { pane_id: PaneId, title: String },
}

/// Longest title carried through, in characters.
///
/// The OSC scanner accepts a 64KB payload, which is the right bound for a sequence
/// that might be a base64 clipboard write and the wrong one for something a tab strip
/// shows about twenty characters of. A title long enough to fill this is a program
/// misusing the sequence, and keeping the rest would cost an IPC message and a store
/// entry per change for characters nothing will ever draw. Truncated on a character
/// boundary so the result is still a string.
const MAX_TITLE_CHARS: usize = 256;

/// What a pane running on this machine is called.
///
/// A name rather than an `Option<String>` because it travels to the UI as the identity a
/// clipboard answer is remembered against, and "no host" is not something a permission
/// can be keyed to. `describeHost` in the workspace turns it back into "this machine".
const LOCAL_HOST: &str = "local";

/// Where the builder is in the prompt/command cycle.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Phase {
    /// No integration seen yet, or between sessions. Output is not captured.
    Unsynced,
    /// A prompt is displayed; the user is typing.
    AtPrompt,
    /// A command is running; output is being captured.
    Executing,
}

/// Output accumulation for the Block currently running.
struct InFlight {
    block: Block,
    started: Instant,
    inline: Vec<u8>,
    /// Opened lazily once output outgrows the inline cap.
    spill: Option<(PathBuf, File)>,
    written: u64,
    truncated: bool,
}

/// Builds Blocks for one pane.
pub struct BlockBuilder {
    pane_id: PaneId,
    session_id: SessionId,
    host: String,
    cwd: String,
    shell: Option<String>,
    project: Option<String>,
    git: GitContext,
    thread_id: Option<ThreadId>,

    phase: Phase,
    /// Metadata from the most recent OSC 7373, consumed by the next command start.
    pending_meta: Option<CommandMeta>,
    current: Option<InFlight>,
    /// True while a full-screen program owns the screen.
    ///
    /// Output is then a stream of redraws, not a command's results, so it is
    /// counted but not stored — see `append_output`.
    alternate_screen: bool,
    /// Bytes produced while the alternate screen was active, so the Block can say
    /// what happened instead of appearing empty.
    alt_screen_bytes: u64,
    /// Trailing bytes of an escape sequence that a chunk cut in half.
    ///
    /// Held back rather than captured: if the next chunk completes a sequence we
    /// recognise, these bytes were marker and must be dropped; if it turns out to
    /// be something else, they were real output and get flushed.
    marker_carry: Vec<u8>,
    /// The last title announced for this pane, so an unchanged one stays quiet.
    ///
    /// zsh's default prompt rewrites the title before every prompt and again before
    /// every command, almost always with the same string. Unfiltered, that is an IPC
    /// message and a store write per prompt redraw saying nothing changed.
    last_title: Option<String>,

    spill_dir: PathBuf,
    max_spill: u64,
}

impl BlockBuilder {
    pub fn new(
        pane_id: PaneId,
        session_id: SessionId,
        cwd: impl Into<String>,
        spill_dir: impl Into<PathBuf>,
    ) -> Self {
        Self {
            pane_id,
            session_id,
            host: LOCAL_HOST.to_string(),
            cwd: cwd.into(),
            shell: None,
            project: None,
            git: GitContext::default(),
            thread_id: None,
            phase: Phase::Unsynced,
            pending_meta: None,
            current: None,
            alternate_screen: false,
            alt_screen_bytes: 0,
            marker_carry: Vec::new(),
            last_title: None,
            spill_dir: spill_dir.into(),
            max_spill: DEFAULT_MAX_SPILL,
        }
    }

    /// Attribute Blocks from this pane to an agent Thread.
    pub fn set_thread(&mut self, thread_id: Option<ThreadId>) {
        self.thread_id = thread_id;
    }

    /// Update cached Git context, resolved off the prompt path by `git-service`.
    pub fn set_git(&mut self, git: GitContext) {
        self.git = git;
    }

    pub fn set_project(&mut self, project: Option<String>) {
        self.project = project;
    }

    pub fn cwd(&self) -> &str {
        &self.cwd
    }

    /// True once shell integration has been observed on this pane.
    pub fn is_synced(&self) -> bool {
        self.phase != Phase::Unsynced
    }

    pub fn open_block_id(&self) -> Option<BlockId> {
        self.current.as_ref().map(|f| f.block.id.clone())
    }

    /// Consume one coalesced chunk of terminal output.
    pub fn consume(&mut self, chunk: &PtyChunk) -> Vec<BlockEvent> {
        let mut events = Vec::new();
        let len = chunk.bytes.len();
        let mut cursor = 0usize;
        // The chunk carries the state at its end, which is what the next chunk
        // will be governed by. Mid-chunk transitions are handled by the offsets
        // below.
        self.alternate_screen = chunk.alternate_screen;

        for sig in &chunk.signals {
            match sig.start {
                Some(start) => {
                    // This marker began inside this chunk, so anything carried
                    // from the previous chunk completed as a sequence we do not
                    // consume: those bytes were output after all.
                    self.flush_carry(&mut events);
                    let boundary = start.max(cursor).min(len);
                    if boundary > cursor {
                        self.append_output(&chunk.bytes[cursor..boundary], &mut events);
                    }
                }
                None => {
                    // The marker began in an earlier chunk; the carried bytes are
                    // its head and must not be captured.
                    self.marker_carry.clear();
                }
            }
            cursor = sig.end.min(len);
            self.handle_signal(&sig.signal, &mut events);
        }

        // Split the tail on whether it ends mid-sequence.
        match chunk.pending_marker {
            PendingMarker::StartedAt(start) if start >= cursor => {
                self.flush_carry(&mut events);
                if start > cursor {
                    self.append_output(&chunk.bytes[cursor..start], &mut events);
                }
                self.marker_carry.extend_from_slice(&chunk.bytes[start..]);
            }
            PendingMarker::Earlier => {
                // The whole remaining tail continues a sequence already open.
                self.marker_carry.extend_from_slice(&chunk.bytes[cursor..]);
            }
            _ => {
                self.flush_carry(&mut events);
                if cursor < len {
                    self.append_output(&chunk.bytes[cursor..], &mut events);
                }
            }
        }

        events
    }

    /// Emit carried bytes as ordinary output, having learned they were not part
    /// of a marker Tervin consumes.
    fn flush_carry(&mut self, events: &mut Vec<BlockEvent>) {
        if self.marker_carry.is_empty() {
            return;
        }
        let carried = std::mem::take(&mut self.marker_carry);
        self.append_output(&carried, events);
    }

    /// The pane's process exited. Close any open Block rather than leaving it
    /// running forever.
    pub fn on_session_end(&mut self, exit_code: Option<i32>) -> Vec<BlockEvent> {
        let mut events = Vec::new();
        if self.current.is_some() {
            self.finish_command(exit_code, &mut events);
        }
        self.phase = Phase::Unsynced;
        events
    }

    fn handle_signal(&mut self, signal: &ShellSignal, events: &mut Vec<BlockEvent>) {
        match signal {
            ShellSignal::PromptStart => {
                // A prompt while a command is open means we missed the completion
                // mark; close it as Unknown rather than leaving it running.
                if self.current.is_some() {
                    self.finish_command(None, events);
                }
                self.phase = Phase::AtPrompt;
            }

            ShellSignal::PromptEnd => {
                self.phase = Phase::AtPrompt;
            }

            ShellSignal::CommandExecuted => {
                self.start_command(events);
            }

            ShellSignal::CommandFinished { exit_code } => {
                if self.current.is_some() {
                    self.finish_command(*exit_code, events);
                }
                self.phase = Phase::AtPrompt;
            }

            ShellSignal::Cwd { host, path } => {
                self.cwd = path.clone();
                // Assigned on every OSC 7, including the ones naming no remote host.
                // `None` means this machine — `remote_host` returns it for the local
                // hostname and for `localhost` — and reading that as "unchanged" left a
                // pane stuck on the last host it had ever visited for the rest of its
                // life. That was cosmetic while the host only decorated a finished Block.
                // It stopped being cosmetic when a clipboard grant started being keyed to
                // it: `exit` from an SSH session, and a local script's OSC 52 write was
                // covered by a decision the user made about a build server, and announced
                // as having come from one.
                self.host = host.clone().unwrap_or_else(|| LOCAL_HOST.to_string());
                if self.phase == Phase::Unsynced {
                    self.phase = Phase::AtPrompt;
                }
                events.push(BlockEvent::CwdChanged {
                    pane_id: self.pane_id.clone(),
                    cwd: path.clone(),
                    host: host.clone(),
                });
            }

            ShellSignal::Meta { meta } => {
                if let Some(shell) = &meta.shell {
                    self.shell = Some(shell.clone());
                }
                if let Some(branch) = &meta.git_branch {
                    self.git.branch = Some(branch.clone());
                }
                if let Some(dirty) = meta.git_dirty {
                    self.git.dirty = Some(dirty);
                }
                // Merge rather than replace: the command arrives in one OSC and
                // git context may arrive in another.
                match &mut self.pending_meta {
                    Some(existing) => {
                        if meta.command.is_some() {
                            existing.command = meta.command.clone();
                        }
                        if meta.duration_ms.is_some() {
                            existing.duration_ms = meta.duration_ms;
                        }
                        if meta.exit_code.is_some() {
                            existing.exit_code = meta.exit_code;
                        }
                    }
                    None => self.pending_meta = Some(meta.clone()),
                }
                if self.phase == Phase::Unsynced {
                    self.phase = Phase::AtPrompt;
                }
            }

            ShellSignal::ClipboardWriteRequested { selection, bytes } => {
                events.push(BlockEvent::ClipboardRequested {
                    pane_id: self.pane_id.clone(),
                    // Whatever OSC 7 last said about this pane, or `local` if it never
                    // said anything — so the answer is remembered about the machine the
                    // program is actually running on rather than about the pane, which
                    // travels somewhere else the moment someone types `ssh`.
                    host: self.host.clone(),
                    selection: selection.clone(),
                    bytes: bytes.clone(),
                });
            }

            ShellSignal::ClipboardReadRequested { selection } => {
                // No reply is prepared here or anywhere else. The event exists so the
                // refusal reaches a person; the program is left unanswered, which is
                // what OSC 52 reads get and what they will keep getting.
                events.push(BlockEvent::ClipboardReadRefused {
                    pane_id: self.pane_id.clone(),
                    host: self.host.clone(),
                    selection: selection.clone(),
                });
            }

            ShellSignal::AgentActivity { activity } => {
                // Deliberately does not touch Block state. An agent's TUI runs as
                // one long-lived command, and treating a prompt as a command
                // boundary would chop that Block into fragments while the agent is
                // still running.
                events.push(BlockEvent::AgentActivity {
                    pane_id: self.pane_id.clone(),
                    activity: activity.clone(),
                });
            }

            ShellSignal::Notification { title, body } => {
                events.push(BlockEvent::NotificationRequested {
                    pane_id: self.pane_id.clone(),
                    title: title.clone(),
                    body: body.clone(),
                });
            }

            ShellSignal::Title { title } => {
                // Deliberately does not touch Block state: a title says what the
                // program calls itself, not that anything ran. It is forwarded rather
                // than dropped because the pane's tab is the only place a terminal
                // title has ever been shown, and nothing else in the pipeline sees it.
                let title: String = title.chars().take(MAX_TITLE_CHARS).collect();
                if self.last_title.as_deref() != Some(title.as_str()) {
                    self.last_title = Some(title.clone());
                    events.push(BlockEvent::TitleChanged {
                        pane_id: self.pane_id.clone(),
                        title,
                    });
                }
            }

            // A hyperlink is an attribute of the text being drawn. The renderer has
            // already applied it by the time this arrives, and a Block has nothing to
            // add to it.
            ShellSignal::Hyperlink { .. } => {}
        }
    }

    fn start_command(&mut self, events: &mut Vec<BlockEvent>) {
        // A second execute mark without a completion mark: close the previous.
        if self.current.is_some() {
            self.finish_command(None, events);
        }

        let meta = self.pending_meta.take().unwrap_or_default();
        let command = meta.command.unwrap_or_default();

        let mut block = Block::new(
            self.pane_id.clone(),
            self.session_id.clone(),
            command,
            self.cwd.clone(),
            self.host.clone(),
        );
        block.shell = self.shell.clone();
        block.project = self.project.clone();
        block.git = self.git.clone();
        block.thread_id = self.thread_id.clone();

        self.phase = Phase::Executing;
        events.push(BlockEvent::Started(block.clone()));
        self.current = Some(InFlight {
            block,
            started: Instant::now(),
            inline: Vec::with_capacity(8 * 1024),
            spill: None,
            written: 0,
            truncated: false,
        });
    }

    fn append_output(&mut self, bytes: &[u8], events: &mut Vec<BlockEvent>) {
        if bytes.is_empty() {
            return;
        }
        // Outside a command there is nothing to capture: prompts, and the shell's
        // own redraws, are not Block content.
        let Some(flight) = self.current.as_mut() else {
            return;
        };

        // A full-screen program (vim, less, htop) repaints the whole screen
        // continuously. Storing that would fill a Block with cursor movement and
        // bury whatever the command actually produced, so it is counted and
        // summarised instead. The renderer still receives every byte.
        if self.alternate_screen {
            self.alt_screen_bytes += bytes.len() as u64;
            return;
        }

        flight.written += bytes.len() as u64;

        // Fill the inline buffer first; it is what the row stores and what a
        // collapsed Block renders from.
        if flight.inline.len() < MAX_INLINE_OUTPUT {
            let room = MAX_INLINE_OUTPUT - flight.inline.len();
            let take = room.min(bytes.len());
            flight.inline.extend_from_slice(&bytes[..take]);
        }

        // Everything is mirrored to the spill file once one exists, so the raw
        // output stays complete and available.
        if flight.written > MAX_INLINE_OUTPUT as u64 {
            if flight.spill.is_none() {
                if let Some(opened) = open_spill(&self.spill_dir, &flight.block.id) {
                    let (path, mut file) = opened;
                    // Seed with the inline head so the file is the whole output.
                    let _ = file.write_all(&flight.inline);
                    flight.spill = Some((path, file));
                }
            }
            if let Some((_, file)) = flight.spill.as_mut() {
                if flight.written <= self.max_spill {
                    let _ = file.write_all(bytes);
                } else if !flight.truncated {
                    flight.truncated = true;
                    let _ = file.write_all(
                        b"\n[tervin] output exceeded the per-block capture limit and was truncated here\n",
                    );
                }
            }
        }

        events.push(BlockEvent::Progress {
            block_id: flight.block.id.clone(),
            total_bytes: flight.written,
        });
    }

    fn finish_command(&mut self, exit_code: Option<i32>, events: &mut Vec<BlockEvent>) {
        let Some(mut flight) = self.current.take() else {
            return;
        };

        if let Some((_, file)) = flight.spill.as_mut() {
            let _ = file.flush();
        }

        let duration = flight.started.elapsed();
        let mut block = flight.block;
        block.exit_code = exit_code;
        block.status = BlockStatus::from_exit_code(exit_code);
        block.ended_at = Some(tervin_core::now());
        block.duration_ms = Some(duration.as_millis() as u64);
        block.output = BlockOutput {
            inline: flight.inline,
            spill_path: flight.spill.map(|(p, _)| p),
            total_bytes: flight.written,
            truncated: flight.truncated,
        };
        // Parse the inline head only. It holds the command's first output, which
        // is where compiler errors and served URLs appear; scanning a multi-
        // gigabyte spill on the completion path would stall the UI.
        block.parsed = parse::extract(&block.output.inline_text(), &block.cwd);

        // Say what happened rather than presenting an empty Block.
        if self.alt_screen_bytes > 0 {
            block.note = Some(format!(
                "A full-screen program used this terminal. {} of screen redraws were \
                 not captured as Block output.",
                human_bytes(self.alt_screen_bytes)
            ));
            self.alt_screen_bytes = 0;
        }

        self.phase = Phase::AtPrompt;
        events.push(BlockEvent::Finished(block));
    }
}

/// Round bytes for a human-readable note.
fn human_bytes(bytes: u64) -> String {
    if bytes < 1024 {
        format!("{bytes} B")
    } else if bytes < 1024 * 1024 {
        format!("{:.0} KB", bytes as f64 / 1024.0)
    } else {
        format!("{:.1} MB", bytes as f64 / (1024.0 * 1024.0))
    }
}

fn open_spill(dir: &Path, block_id: &BlockId) -> Option<(PathBuf, File)> {
    std::fs::create_dir_all(dir).ok()?;
    let path = dir.join(format!("{block_id}.raw"));
    let file = File::create(&path).ok()?;
    Some((path, file))
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::Engine as _;
    use terminal_core::{OscScanner, PositionedSignal};

    /// Build a chunk the way the PTY pump does, so tests exercise the real
    /// offset arithmetic rather than hand-written offsets.
    fn chunk(pane: &PaneId, bytes: &[u8]) -> PtyChunk {
        let mut scanner = OscScanner::new();
        let signals = scanner
            .feed_indexed(bytes)
            .into_iter()
            .filter_map(|hit| {
                terminal_core::signals::parse(&hit.payload).map(|signal| PositionedSignal {
                    start: hit.start_offset,
                    end: hit.end_offset,
                    signal,
                })
            })
            .collect();
        PtyChunk {
            pane_id: pane.clone(),
            bytes: bytes.to_vec(),
            signals,
            pending_marker: scanner.pending_marker(),
            mode_changes: scanner.mode_changes().to_vec(),
            queries: Vec::new(),
            color_scheme_updates: false,
            alternate_screen: false,
        }
    }

    fn b64(s: &str) -> String {
        base64::engine::general_purpose::STANDARD.encode(s)
    }

    fn builder() -> (BlockBuilder, PaneId) {
        let pane = PaneId::new();
        let dir = std::env::temp_dir().join(format!("tervin-blocks-{}", uuid::Uuid::new_v4()));
        (
            BlockBuilder::new(pane.clone(), SessionId::new(), "/tmp", dir),
            pane,
        )
    }

    #[test]
    fn builds_a_block_from_a_full_command_cycle() {
        let (mut b, pane) = builder();
        let stream = format!(
            "\x1b]7373;cmd={}\x07\x1b]133;C\x07hello\r\n\x1b]133;D;0\x07",
            b64("echo hello")
        );
        let events = b.consume(&chunk(&pane, stream.as_bytes()));

        let started = events.iter().find_map(|e| match e {
            BlockEvent::Started(b) => Some(b),
            _ => None,
        });
        assert!(started.is_some(), "no Started event: {events:?}");

        let finished = events
            .iter()
            .find_map(|e| match e {
                BlockEvent::Finished(b) => Some(b),
                _ => None,
            })
            .expect("no Finished event");

        assert_eq!(finished.command, "echo hello");
        assert_eq!(finished.exit_code, Some(0));
        assert_eq!(finished.status, BlockStatus::Succeeded);
        // Critically: the output is exactly the command's output, with no
        // marker bytes and no prompt.
        assert_eq!(finished.output.inline, b"hello\r\n");
    }

    #[test]
    fn excludes_marker_bytes_and_prompt_from_output() {
        let (mut b, pane) = builder();
        let stream = format!(
            "\x1b]7373;cmd={}\x07\x1b]133;C\x07out\x1b]133;D;1\x07\x1b]7;file://h/tmp\x07\x1b]133;A\x07user@host $ ",
            b64("false")
        );
        let events = b.consume(&chunk(&pane, stream.as_bytes()));
        let finished = events
            .iter()
            .find_map(|e| match e {
                BlockEvent::Finished(b) => Some(b),
                _ => None,
            })
            .unwrap();

        assert_eq!(finished.output.inline, b"out");
        assert_eq!(finished.status, BlockStatus::Failed);
        // The prompt that followed must not have been captured.
        assert!(!finished.output.inline_text().contains("user@host"));
    }

    #[test]
    fn ignores_output_produced_outside_a_command() {
        // A bare Enter, or the shell redrawing its prompt, must not create or
        // pollute a Block.
        let (mut b, pane) = builder();
        let events = b.consume(&chunk(&pane, b"\x1b]133;A\x07prompt text here"));
        assert!(!events
            .iter()
            .any(|e| matches!(e, BlockEvent::Started(_) | BlockEvent::Finished(_))));
    }

    #[test]
    fn handles_a_cycle_split_across_chunks() {
        // Real PTY reads split anywhere, including mid-escape-sequence.
        let (mut b, pane) = builder();
        let mut scanner = OscScanner::new();
        let full = format!(
            "\x1b]7373;cmd={}\x07\x1b]133;C\x07part-one part-two\x1b]133;D;0\x07",
            b64("ls -la")
        );
        let bytes = full.as_bytes();

        // Split at an awkward point: inside the trailing completion sequence.
        let split = bytes.len() - 5;
        let mut all_events = Vec::new();
        for piece in [&bytes[..split], &bytes[split..]] {
            let signals = scanner
                .feed_indexed(piece)
                .into_iter()
                .filter_map(|hit| {
                    terminal_core::signals::parse(&hit.payload).map(|signal| PositionedSignal {
                        start: hit.start_offset,
                        end: hit.end_offset,
                        signal,
                    })
                })
                .collect();
            all_events.extend(b.consume(&PtyChunk {
                pane_id: pane.clone(),
                bytes: piece.to_vec(),
                signals,
                pending_marker: scanner.pending_marker(),
                mode_changes: scanner.mode_changes().to_vec(),
                queries: Vec::new(),
                color_scheme_updates: false,
                alternate_screen: false,
            }));
        }

        let finished = all_events
            .iter()
            .find_map(|e| match e {
                BlockEvent::Finished(b) => Some(b),
                _ => None,
            })
            .expect("no Finished event across chunk boundary");
        assert_eq!(finished.command, "ls -la");
        assert_eq!(finished.output.inline, b"part-one part-two");
    }

    #[test]
    fn a_missing_completion_mark_closes_the_block_as_unknown() {
        // If the shell dies mid-command we must not leave a Block running.
        let (mut b, pane) = builder();
        b.consume(&chunk(
            &pane,
            format!(
                "\x1b]7373;cmd={}\x07\x1b]133;C\x07working",
                b64("sleep 100")
            )
            .as_bytes(),
        ));
        let events = b.on_session_end(None);
        let finished = events
            .iter()
            .find_map(|e| match e {
                BlockEvent::Finished(b) => Some(b),
                _ => None,
            })
            .unwrap();
        assert_eq!(finished.status, BlockStatus::Unknown);
        assert_eq!(finished.exit_code, None);
    }

    #[test]
    fn a_new_prompt_closes_an_orphaned_block() {
        let (mut b, pane) = builder();
        b.consume(&chunk(
            &pane,
            format!("\x1b]7373;cmd={}\x07\x1b]133;C\x07x", b64("cmd")).as_bytes(),
        ));
        // Prompt start without a completion mark.
        let events = b.consume(&chunk(&pane, b"\x1b]133;A\x07"));
        assert!(events
            .iter()
            .any(|e| matches!(e, BlockEvent::Finished(b) if b.status == BlockStatus::Unknown)));
    }

    #[test]
    fn tracks_cwd_changes_and_stamps_them_on_later_blocks() {
        let (mut b, pane) = builder();
        let events = b.consume(&chunk(&pane, b"\x1b]7;file://mac/Users/dev/proj\x07"));
        assert!(events
            .iter()
            .any(|e| matches!(e, BlockEvent::CwdChanged { cwd, .. } if cwd == "/Users/dev/proj")));
        assert_eq!(b.cwd(), "/Users/dev/proj");

        let events = b.consume(&chunk(
            &pane,
            format!(
                "\x1b]7373;cmd={}\x07\x1b]133;C\x07\x1b]133;D;0\x07",
                b64("pwd")
            )
            .as_bytes(),
        ));
        let finished = events
            .iter()
            .find_map(|e| match e {
                BlockEvent::Finished(b) => Some(b),
                _ => None,
            })
            .unwrap();
        assert_eq!(finished.cwd, "/Users/dev/proj");
        assert_eq!(finished.host, "mac");
    }

    /// Every title this consumption announced, in order.
    fn titles(events: &[BlockEvent]) -> Vec<String> {
        events
            .iter()
            .filter_map(|e| match e {
                BlockEvent::TitleChanged { title, .. } => Some(title.clone()),
                _ => None,
            })
            .collect()
    }

    #[test]
    fn an_unchanged_title_is_announced_once_and_a_changed_one_again() {
        let (mut b, pane) = builder();

        // Both spellings, because OSC 0 sets icon *and* window title while OSC 2 sets
        // only the window title — the shell picks one and Tervin shows the same tab
        // either way.
        assert_eq!(
            titles(&b.consume(&chunk(&pane, b"\x1b]0;build\x07"))),
            ["build"]
        );

        // The reason this filter exists: zsh's default prompt rewrites the title before
        // every prompt and again before every command, nearly always with the string it
        // just wrote. Announced each time, that is an IPC message per prompt redraw
        // reporting no change.
        assert!(
            titles(&b.consume(&chunk(&pane, b"\x1b]0;build\x07"))).is_empty(),
            "the same title announced twice"
        );
        assert!(
            titles(&b.consume(&chunk(&pane, b"\x1b]2;build\x07"))).is_empty(),
            "OSC 2 re-announced a title OSC 0 had already set"
        );

        assert_eq!(
            titles(&b.consume(&chunk(&pane, b"\x1b]0;deploy\x07"))),
            ["deploy"]
        );
        // And back again: de-duplication is against the last title, not a set of every
        // title ever seen, or a shell alternating between two would go quiet.
        assert_eq!(
            titles(&b.consume(&chunk(&pane, b"\x1b]0;build\x07"))),
            ["build"]
        );
    }

    #[test]
    fn a_title_does_not_open_or_close_a_block() {
        // The title arm used to drop the signal entirely, and the risk in forwarding it
        // is that it starts participating in the prompt/command cycle. A shell titles
        // itself in the middle of a running command; if that were treated as a boundary
        // the command's output would be cut in half.
        let (mut b, pane) = builder();
        let events = b.consume(&chunk(
            &pane,
            format!(
                "\x1b]7373;cmd={}\x07\x1b]133;C\x07before\x1b]0;make\x07after\x1b]133;D;0\x07",
                b64("make")
            )
            .as_bytes(),
        ));

        assert_eq!(titles(&events), ["make"]);
        let finished = events
            .iter()
            .find_map(|e| match e {
                BlockEvent::Finished(b) => Some(b),
                _ => None,
            })
            .expect("no Finished event");
        assert_eq!(finished.output.inline, b"beforeafter");
        assert_eq!(
            events
                .iter()
                .filter(|e| matches!(e, BlockEvent::Started(_)))
                .count(),
            1
        );
    }

    #[test]
    fn a_title_longer_than_a_tab_can_show_is_cut_on_a_character_boundary() {
        // 64KB is what the OSC scanner accepts, and holding that per pane for something
        // a tab strip shows twenty characters of is a cost with no reader.
        let (mut b, pane) = builder();
        let long = "é".repeat(MAX_TITLE_CHARS + 40);
        let events = b.consume(&chunk(&pane, format!("\x1b]0;{long}\x07").as_bytes()));
        let announced = titles(&events);
        assert_eq!(announced.len(), 1);
        assert_eq!(announced[0].chars().count(), MAX_TITLE_CHARS);
    }

    #[test]
    fn surfaces_clipboard_writes_instead_of_performing_them() {
        let (mut b, pane) = builder();
        let events = b.consume(&chunk(&pane, b"\x1b]52;c;c2VjcmV0\x07"));
        assert!(events.iter().any(|e| matches!(
            e,
            BlockEvent::ClipboardRequested { bytes, .. } if bytes == b"secret"
        )));
    }

    #[test]
    fn a_clipboard_write_says_which_pane_and_which_machine_asked() {
        // The answer is a decision about one program on one machine, and neither could
        // be named while the event carried only the bytes: every request looked the
        // same, so an answer could not be remembered and a write arriving over SSH read
        // exactly like one from a local script.
        let (mut b, pane) = builder();

        let local = b.consume(&chunk(&pane, b"\x1b]52;c;bG9jYWw=\x07"));
        assert!(local.iter().any(|e| matches!(
            e,
            BlockEvent::ClipboardRequested { pane_id, host, .. }
                if pane_id == &pane && host == "local"
        )));

        // Same pane, after an OSC 7 saying its shell is somewhere else. The host on the
        // request has to follow, or an answer given about this machine would silently
        // cover a remote one.
        b.consume(&chunk(&pane, b"\x1b]7;file://build-server-07/srv\x07"));
        let remote = b.consume(&chunk(&pane, b"\x1b]52;c;cmVtb3Rl\x07"));
        assert!(remote.iter().any(|e| matches!(
            e,
            BlockEvent::ClipboardRequested { host, .. } if host == "build-server-07"
        )));
    }

    #[test]
    fn a_pane_that_leaves_an_ssh_session_asks_as_this_machine_again() {
        // The half that was missing, and it is the dangerous half. `remote_host` answers
        // `None` for the local machine, and the builder only assigned on `Some` — so a
        // pane that had ever run `ssh` kept that hostname for the rest of its life. After
        // `exit`, a local script's OSC 52 write was covered by an "always allow" the user
        // had granted to a build server, and the rail named the build server while
        // describing something that happened here. Both halves are wrong on their own.
        let (mut b, pane) = builder();
        b.consume(&chunk(&pane, b"\x1b]7;file://build-server-07/srv\x07"));

        // `exit`: the local shell redraws its prompt and reports where it is. zsh sends
        // the hostname, which `remote_host` recognises as this machine and drops.
        b.consume(&chunk(&pane, b"\x1b]7;file://localhost/Users/dev\x07"));
        let local = b.consume(&chunk(&pane, b"\x1b]52;c;bG9jYWw=\x07"));

        assert!(local.iter().any(|e| matches!(
            e,
            BlockEvent::ClipboardRequested { host, .. } if host == "local"
        )));
    }

    #[test]
    fn a_clipboard_read_is_reported_as_refused_rather_than_dropped() {
        let (mut b, pane) = builder();
        let events = b.consume(&chunk(&pane, b"\x1b]52;c;?\x07"));

        // Reported, so someone can be told why the program is waiting…
        assert!(events.iter().any(|e| matches!(
            e,
            BlockEvent::ClipboardReadRefused { pane_id, selection, .. }
                if pane_id == &pane && selection == "c"
        )));
        // …and never turned into a write, which is the shape that would put the local
        // clipboard's contents on a path towards the program that asked for them.
        assert!(!events
            .iter()
            .any(|e| matches!(e, BlockEvent::ClipboardRequested { .. })));
    }

    #[test]
    fn spills_large_output_to_disk_and_keeps_it_complete() {
        let (mut b, pane) = builder();
        b.consume(&chunk(
            &pane,
            format!("\x1b]7373;cmd={}\x07\x1b]133;C\x07", b64("yes")).as_bytes(),
        ));

        // Push past the inline cap in several chunks.
        let piece = vec![b'A'; 64 * 1024];
        for _ in 0..6 {
            b.consume(&PtyChunk {
                pane_id: pane.clone(),
                bytes: piece.clone(),
                signals: vec![],
                pending_marker: PendingMarker::None,
                mode_changes: vec![],
                queries: Vec::new(),
                color_scheme_updates: false,
                alternate_screen: false,
            });
        }
        let events = b.consume(&chunk(&pane, b"\x1b]133;D;0\x07"));
        let finished = events
            .iter()
            .find_map(|e| match e {
                BlockEvent::Finished(b) => Some(b),
                _ => None,
            })
            .unwrap();

        assert_eq!(finished.output.total_bytes, 6 * 64 * 1024);
        assert_eq!(finished.output.inline.len(), MAX_INLINE_OUTPUT);
        let spill = finished
            .output
            .spill_path
            .clone()
            .expect("expected a spill file");
        let on_disk = std::fs::metadata(&spill).unwrap().len();
        // The spill holds the whole stream, not just the overflow.
        assert_eq!(on_disk, finished.output.total_bytes);
        std::fs::remove_file(spill).ok();
    }

    #[test]
    fn a_full_screen_program_does_not_fill_the_block_with_redraws() {
        // Running `vim` inside a command would otherwise store megabytes of
        // cursor movement as that command's output.
        let (mut b, pane) = builder();
        b.consume(&chunk(
            &pane,
            format!("\x1b]7373;cmd={}\x07\x1b]133;C\x07", b64("vim notes.md")).as_bytes(),
        ));

        // Enter the alternate screen and repaint heavily.
        let redraws = vec![b'\x1b'; 200_000];
        b.consume(&PtyChunk {
            pane_id: pane.clone(),
            bytes: redraws,
            signals: vec![],
            pending_marker: PendingMarker::None,
            mode_changes: vec![],
            queries: Vec::new(),
            color_scheme_updates: false,
            alternate_screen: true,
        });

        // Leave it, then finish the command.
        let events = b.consume(&PtyChunk {
            pane_id: pane.clone(),
            bytes: b"\x1b]133;D;0\x07".to_vec(),
            signals: {
                let mut sc = terminal_core::OscScanner::new();
                sc.feed_indexed(b"\x1b]133;D;0\x07")
                    .into_iter()
                    .filter_map(|hit| {
                        terminal_core::signals::parse(&hit.payload).map(|signal| PositionedSignal {
                            start: hit.start_offset,
                            end: hit.end_offset,
                            signal,
                        })
                    })
                    .collect()
            },
            pending_marker: PendingMarker::None,
            mode_changes: vec![],
            queries: Vec::new(),
            color_scheme_updates: false,
            alternate_screen: false,
        });

        let finished = events
            .iter()
            .find_map(|e| match e {
                BlockEvent::Finished(b) => Some(b),
                _ => None,
            })
            .expect("no Finished event");

        assert_eq!(
            finished.output.total_bytes, 0,
            "redraws must not be captured as Block output"
        );
        // But the Block says what happened rather than looking empty.
        let note = finished.note.as_deref().unwrap_or("");
        assert!(note.contains("full-screen"), "note was {note:?}");
        assert!(
            note.contains("KB") || note.contains("MB"),
            "note was {note:?}"
        );
    }

    #[test]
    fn parses_diagnostics_from_captured_output() {
        let (mut b, pane) = builder();
        let stream = format!(
            "\x1b]7373;cmd={}\x07\x1b]133;C\x07error[E0308]: mismatched types\n  --> src/a.rs:3:9\n\x1b]133;D;101\x07",
            b64("cargo build")
        );
        let events = b.consume(&chunk(&pane, stream.as_bytes()));
        let finished = events
            .iter()
            .find_map(|e| match e {
                BlockEvent::Finished(b) => Some(b),
                _ => None,
            })
            .unwrap();
        assert_eq!(finished.parsed.error_count, 1);
        assert_eq!(finished.parsed.diagnostics[0].line, Some(3));
        assert!(finished.is_notable());
    }
}
