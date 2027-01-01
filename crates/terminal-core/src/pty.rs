//! PTY sessions.
//!
//! One `PtySession` owns one pseudo-terminal and the process group inside it.
//! Reading is done on a dedicated OS thread because the PTY read is blocking and
//! must never be able to stall the UI.
//!
//! Output takes two paths from a single read: the bytes go to the renderer
//! verbatim, and a tap extracts shell-integration signals. Both arrive in one
//! chunk with signal offsets, so consumers can reconstruct exact ordering.

use crate::hold::Hold;
use crate::marks::{Marks, MARK_KEY_VAR};
use crate::osc::TerminalQuery;
use crate::osc::{ModeChange, OscScanner, PendingMarker, PrivateMode};
use crate::process::ChildProcess;
use crate::signals::{self, ShellSignal};
use parking_lot::{Condvar, Mutex};
use portable_pty::{Child, CommandBuilder, MasterPty, PtySize};
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tervin_core::PaneId;

/// Flush the coalescing buffer at least this often. Chosen to sit under one
/// frame at 60Hz so a batch that is genuinely accumulating still lands inside a
/// frame.
///
/// This is the ceiling rather than the only interval; see [`ECHO_INTERVAL`] for
/// the case it was measurably wrong for.
const FLUSH_INTERVAL: Duration = Duration::from_millis(6);

/// The flush deadline while a batch is still small enough to be a keystroke.
///
/// **This exists because the rendering plan was built on a guess and the
/// measurement contradicted it.** `tests/input_latency.rs` was written to find the
/// gap a GPU renderer was supposed to close, and it found the gap here: a single
/// echoed byte was held for the full [`FLUSH_INTERVAL`] before anything downstream
/// saw it, so 6 of the 8.3ms median was this timer rather than any drawing. No
/// renderer can recover a delay that happens before it is called.
///
/// One millisecond rather than zero. Zero would flush per byte, and a terminal
/// echoing a paste one byte at a time is the pathology coalescing exists to
/// prevent — a `recv_timeout(0)` also degenerates into a spin. One is below the
/// threshold at which a person can distinguish the delay from none at all, and it
/// is long enough that the bytes of a fast burst still arrive together.
const ECHO_INTERVAL: Duration = Duration::from_millis(1);

/// The batch size above which [`FLUSH_INTERVAL`] takes over from [`ECHO_INTERVAL`].
///
/// A keystroke is one byte; its echo is one byte, or a handful once a line editor
/// redraws. 512 is comfortably above anything typing produces and far below the
/// [`FLUSH_BYTES`] threshold a build log crosses in microseconds, so the short
/// deadline applies to interaction and the long one to throughput without either
/// having to know which is happening.
///
/// The switch is on the batch rather than on a mode, because there is no mode to
/// read: a pane running `vim` is interactive and a pane running `cargo build` is
/// not, and the only thing that tells them apart at this layer is how much came
/// back.
const ECHO_BYTES: usize = 512;

/// The two invariants between the constants above, checked when the crate is built.
///
/// `const _: () = assert!(…)` rather than a `#[test]`, and clippy asked the question that
/// makes it the right shape: an assertion over two constants has a value the compiler
/// already knows, so a test asserting it runs at the wrong time. A build that cannot
/// produce the guarantee should not produce a binary.
///
/// What each one is guarding is a plausible future edit rather than a typo. Equalising
/// the two intervals silently restores the 6.8ms this removed; taking `ECHO_INTERVAL` to
/// zero turns `recv_timeout` into a spin and flushes per byte, which is the pathology the
/// coalescing pump exists to prevent.
const _: () = assert!(
    ECHO_INTERVAL.as_micros() < FLUSH_INTERVAL.as_micros(),
    "a keystroke is waiting as long as a build log again"
);
const _: () = assert!(
    ECHO_INTERVAL.as_micros() > 0,
    "a zero flush deadline flushes per byte and spins"
);

/// The threshold sits strictly between a keystroke and a build, checked at build time.
///
/// Non-vacuity for `ECHO_BYTES` itself. At zero every batch takes the long deadline and
/// at `FLUSH_BYTES` every batch takes the short one; either satisfies `flush_deadline`'s
/// own test while deleting the distinction the constant exists to draw.
const _: () = assert!(
    ECHO_BYTES > 1,
    "a line editor's redraw is more than one byte"
);
const _: () = assert!(
    ECHO_BYTES < FLUSH_BYTES,
    "the short deadline must reach every batch that does not flush on size alone"
);

/// How long to wait before flushing a batch of `len` bytes.
///
/// Named rather than inlined so `the_flush_deadline_follows_the_batch_rather_than_a_mode`
/// can assert the rule itself instead of the behaviour it produces.
fn flush_deadline(len: usize) -> Duration {
    if len <= ECHO_BYTES {
        ECHO_INTERVAL
    } else {
        FLUSH_INTERVAL
    }
}

/// DEC mode 2027, see [`PtyConfig::graphemes`].
pub(crate) const GRAPHEMES_ON: &[u8] = b"\x1b[?2027h";

/// Flush early once a batch reaches this size, to bound per-message cost during
/// heavy output such as a build log or `cat` of a large file.
const FLUSH_BYTES: usize = 32 * 1024;

/// Size of each blocking PTY read.
const READ_BUF: usize = 64 * 1024;

/// Most reads that may wait for the pump.
///
/// Bounded so that a [`Hold`] is not outrun by what was read before it. macOS hands over 1 KiB a
/// read, which makes this 256 KiB there, eight of the pump's flushes; at a full [`READ_BUF`]
/// each it is 16 MiB, which the window's own limit still has room for.
const READS_AHEAD: usize = 256;

/// How often to ask whether the child has taken over the terminal.
const INPUT_GATE_POLL: Duration = Duration::from_millis(5);

/// Longest to hold input waiting for a child that may never take over.
///
/// Bounded because plenty of programs read in canonical mode for their whole life
/// and are perfectly able to receive input. They discard nothing, so gating them
/// would delay real keystrokes for no benefit.
const INPUT_GATE_MAX: Duration = Duration::from_millis(1500);

/// Most input that may wait behind input the terminal has not taken yet.
///
/// A terminal whose program is not reading accepts about a kilobyte and then blocks
/// the writer, so what a person types after that waits here. The bound is what one
/// stuck pane may cost in memory, and it is four of the daemon's largest input frames
/// because a paste is the largest honest input and the client cuts a paste into frames
/// of [`MAX_FRAME_BYTES`](crate::daemon::protocol::MAX_FRAME_BYTES): a pane that is
/// reading, only slowly, has to be able to take a large one whole. Past it a write is
/// refused and says so, because input that is neither written nor refused is the one
/// thing a person cannot see for themselves.
const MAX_QUEUED_INPUT: usize = 4 * crate::daemon::protocol::MAX_FRAME_BYTES;

/// How often the pane's line discipline is read once its input gate is open.
///
/// The window this has to close is between a program printing `Password:` and a
/// person reaching for the keyboard, which is several hundred milliseconds at the
/// very fastest. 20 ms is an order under that and costs one `tcgetattr` — a single
/// ioctl into the tty driver, no allocation and no lock — fifty times a second per
/// pane. While the gate is still closed the poll runs at [`INPUT_GATE_POLL`]
/// instead, because that loop is already awake at 5 ms and a managed `ssh` can ask
/// for a passphrase inside the gate's own patience.
const SECURE_INPUT_POLL: Duration = Duration::from_millis(20);

/// Whether the child has put the terminal into a mode it reads input from itself.
///
/// A line editor — zsh's ZLE, bash's readline — clears `ICANON` as it takes over,
/// and it does so with a `tcsetattr` that discards input already queued. Once the
/// flag is clear that call has happened, so anything written from here on survives.
///
/// The master's termios reports the pty's line discipline, which makes this the
/// child's own answer rather than a guess from elapsed time or from output, both of
/// which say only that a prompt was *printed* — a different and earlier moment.
#[cfg(unix)]
fn accepts_input(fd: std::os::unix::io::RawFd) -> bool {
    // SAFETY: `fd` is the pty master, owned by this session and open for as long as
    // the watcher runs. `tcgetattr` only reads, and only into the local struct.
    unsafe {
        let mut settings: libc::termios = std::mem::zeroed();
        if libc::tcgetattr(fd, &mut settings) != 0 {
            return false;
        }
        settings.c_lflag & libc::ICANON == 0
    }
}

/// Whether the pane is reading a line it will not echo — a password prompt.
///
/// `ECHO` cleared **while `ICANON` is set**, and the second half carries all of the
/// discrimination. A line editor clears `ECHO` too: zsh's ZLE and bash's readline
/// draw every character themselves, and they clear `ICANON` in the same `tcsetattr`
/// — as does every full-screen program. So `ECHO` on its own reads as true at an
/// idle zsh prompt and inside `vim`, and a signal that is true for the whole session
/// would pause capture for the whole session, which is the failure mode that matters
/// more than the one it was trying to prevent.
///
/// A canonical read with echo suppressed is what `getpass(3)` does, and with it
/// `sudo`, `ssh`'s `readpassphrase`, `read -s` in both zsh and bash, and a bare
/// `stty -echo`. All four were driven over a real pty while this was written, along
/// with `cat`, `less`, `vim` and an idle prompt, which are the ones that must read as
/// false; `tests/secure_input.rs` keeps that comparison.
///
/// Read off this master rather than from `IsSecureEventInputEnabled()`. The Carbon
/// flag is process-global — it answers for whichever application called
/// `EnableSecureEventInput`, which may not even be Tervin, and it cannot say *which*
/// pane. This pty belongs to exactly one.
///
/// `None` when the master cannot be read, which is deliberately not `false`. A pane
/// whose fd has gone answers nothing, and turning a failed `tcgetattr` into "no
/// longer reading a password" would re-open capture on the strength of an error.
#[cfg(unix)]
fn reading_unechoed_line(fd: std::os::unix::io::RawFd) -> Option<bool> {
    // SAFETY: as `accepts_input` above — `fd` is this session's pty master, owned by
    // the session and open for as long as the watcher runs, and `tcgetattr` only
    // reads, and only into the local struct.
    unsafe {
        let mut settings: libc::termios = std::mem::zeroed();
        if libc::tcgetattr(fd, &mut settings) != 0 {
            return None;
        }
        Some(settings.c_lflag & libc::ICANON != 0 && settings.c_lflag & libc::ECHO == 0)
    }
}

/// Whether a line is read unshown at the terminal `tty`, whose master another program holds, as
/// tmux does. `None` where that cannot be told, as of a terminal that belongs to another account.
/// One that is not there has nobody reading.
///
/// Opened and closed each time: that program sees its pane end only once nothing has this open.
pub fn reads_unechoed_line(tty: &std::path::Path) -> Option<bool> {
    #[cfg(unix)]
    {
        use std::os::fd::AsRawFd;
        use std::os::unix::fs::OpenOptionsExt;
        let opened = std::fs::OpenOptions::new()
            .read(true)
            // Never this process's own terminal, and never a wait for one that is gone.
            .custom_flags(libc::O_NOCTTY | libc::O_NONBLOCK)
            .open(tty);
        match opened {
            Ok(tty) => reading_unechoed_line(tty.as_raw_fd()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Some(false),
            Err(_) => None,
        }
    }
    #[cfg(not(unix))]
    {
        let _ = tty;
        None
    }
}

/// Longest a synchronized-output frame may hold back a flush.
///
/// An application that sets DEC 2026 and then blocks — or crashes before
/// clearing it — must not be able to freeze the pane. Past this the batch is
/// released regardless, trading a possible tear for a responsive terminal.
const MAX_SYNC_HOLD: Duration = Duration::from_millis(120);

/// Most a synchronized-output hold may accumulate before it is released anyway.
///
/// 120 ms of `cat` is megabytes, and the daemon refuses a frame past
/// [`MAX_FRAME_BYTES`](crate::daemon::protocol::MAX_FRAME_BYTES) and closes the
/// pane's subscribers. A quarter of that limit, so a held chunk can always be
/// framed; a frame that large is not one a program was repainting atomically.
const MAX_SYNC_BYTES: usize = crate::daemon::protocol::MAX_FRAME_BYTES / 4;

/// Whether the pump is holding its batch for a synchronized-output frame.
#[derive(Default)]
struct SyncHold {
    since: Option<Instant>,
}

impl SyncHold {
    fn set(&mut self, enabled: bool, now: Instant) {
        if !enabled {
            self.since = None;
        } else if self.since.is_none() {
            // Only the first `?2026h` starts the clock. A program that repeats it
            // without ever clearing it would otherwise restart the hold each time,
            // and the pane would never be drawn again.
            self.since = Some(now);
        }
    }

    fn holding(&self, now: Instant, held: usize) -> bool {
        held < MAX_SYNC_BYTES
            && self
                .since
                .is_some_and(|since| now.duration_since(since) < MAX_SYNC_HOLD)
    }
}

#[derive(Debug, thiserror::Error)]
pub enum PtyError {
    #[error("failed to open pty: {0}")]
    Open(String),
    #[error("failed to spawn `{program}`: {source}")]
    Spawn {
        program: String,
        source: anyhow_lite::Error,
    },
    #[error("pty i/o error: {0}")]
    Io(#[from] std::io::Error),
    #[error("session {0} is not running")]
    NotRunning(PaneId),
    #[error(
        "session {pane} is not reading its input: {waiting} bytes are already waiting to be \
         written to it"
    )]
    NotReading { pane: PaneId, waiting: usize },
}

/// A tiny error wrapper so this crate does not take an `anyhow` dependency just
/// to carry `portable-pty`'s boxed errors.
pub mod anyhow_lite {
    #[derive(Debug)]
    pub struct Error(pub String);

    impl std::fmt::Display for Error {
        fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            f.write_str(&self.0)
        }
    }

    impl std::error::Error for Error {}
}

/// What to launch, and how the terminal should present itself.
#[derive(Debug, Clone)]
pub struct PtyConfig {
    pub pane_id: PaneId,
    pub program: String,
    pub args: Vec<String>,
    pub cwd: Option<String>,
    /// Extra environment on top of the inherited environment.
    pub env: Vec<(String, String)>,
    pub cols: u16,
    pub rows: u16,
    /// Advertised via `$TERM`.
    pub term: String,
    /// Where to leave the secret this pane's shell signs its marks with, for a pane whose
    /// shell loads Tervin's hook. `None` for every other program, and then no prompt mark in
    /// the pane counts (#161).
    pub mark_key_dir: Option<PathBuf>,
    /// Measure this pane's text by grapheme cluster, DEC mode 2027 (#1013).
    ///
    /// The session's first bytes set the mode, ahead of the program's own. In the stream and
    /// not beside it, so everything that measures the pane turns it on at the same byte.
    pub graphemes: bool,
}

impl PtyConfig {
    /// A login shell for the given pane, using the user's own `$SHELL`.
    pub fn login_shell(pane_id: PaneId, cwd: Option<String>) -> Self {
        let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".to_string());
        Self {
            pane_id,
            program: shell,
            // `-l` so the user's real environment, PATH, and prompt apply. A
            // terminal that silently runs a non-login shell surprises people.
            //
            // Shell integration may take this flag over before the launch happens
            // — `shell_integration::Injection::apply_args` removes it for bash and
            // reproduces the login startup in the file it injects, because a login
            // bash reads no `--init-file` and would otherwise load no hook at all.
            // What a pane asks for is stated here; what survives to `argv` is that
            // function's business, and this crate deliberately knows nothing about
            // it.
            args: vec!["-l".to_string()],
            cwd,
            env: Vec::new(),
            cols: 80,
            rows: 24,
            term: "xterm-256color".to_string(),
            mark_key_dir: None,
            graphemes: false,
        }
    }

    /// An arbitrary managed command — the Tier 3 agent case.
    pub fn command(
        pane_id: PaneId,
        program: impl Into<String>,
        args: Vec<String>,
        cwd: Option<String>,
    ) -> Self {
        Self {
            pane_id,
            program: program.into(),
            args,
            cwd,
            env: Vec::new(),
            cols: 80,
            rows: 24,
            term: "xterm-256color".to_string(),
            mark_key_dir: None,
            graphemes: false,
        }
    }
}

/// A signal and the span of bytes that carried it.
#[derive(Debug, Clone)]
pub struct PositionedSignal {
    /// Offset of the sequence's first byte within `PtyChunk::bytes`, or `None`
    /// when the sequence started in an earlier chunk.
    ///
    /// An earlier *chunk*, not an earlier read: [`ChunkAssembler`] carries the
    /// head across the reads it coalesces, so `None` here means the bytes are not
    /// in `PtyChunk::bytes` at all and a consumer has nothing to exclude. It also
    /// means nothing between the consumer's cursor and this signal can be output,
    /// because a sequence open at the start of a chunk is the first thing in it
    /// that can end.
    pub start: Option<usize>,
    /// Offset into `PtyChunk::bytes` one past the sequence that produced it.
    pub end: usize,
    pub signal: ShellSignal,
}

/// One coalesced batch of terminal output.
#[derive(Debug, Clone)]
pub struct PtyChunk {
    pub pane_id: PaneId,
    /// Raw bytes, exactly as the program wrote them. Forward verbatim.
    pub bytes: Vec<u8>,
    /// Signals found in `bytes`, ordered by offset.
    pub signals: Vec<PositionedSignal>,
    /// Set when `bytes` ends part-way through an escape sequence, so a consumer
    /// capturing output can hold those trailing bytes back instead of storing a
    /// fragment of a marker.
    pub pending_marker: PendingMarker,
    /// DEC private mode changes inside `bytes`, in order.
    pub mode_changes: Vec<ModeChange>,
    /// Requests the program made that the terminal is expected to answer.
    ///
    /// Surfaced rather than answered in the pump, for the same reason as an OSC 52
    /// clipboard write: replying is a decision, and the reply goes back as input to the
    /// program — so it belongs where the rest of Tervin's writes are made.
    pub queries: Vec<TerminalQuery>,
    /// Whether the program asked to be told about colour-scheme changes (mode 2031).
    ///
    /// Carried on every chunk rather than derived from `mode_changes`, so a consumer
    /// that starts mid-stream still knows whether this pane wants the report. Without
    /// it, sending one to a shell that never subscribed would put stray text on the
    /// command line.
    pub color_scheme_updates: bool,
    /// Whether the alternate screen is active at the end of this chunk.
    ///
    /// Carried on every chunk rather than derived from `mode_changes`, so a
    /// consumer that starts mid-stream still knows the current state.
    pub alternate_screen: bool,
    /// The OSC 133 payloads in `bytes` that were signed by the pane's shell, in order, as
    /// they were written after `133;`, and its list of aliases (#1008), whole from `7373;`.
    ///
    /// The window reads the same marks out of the same bytes and cannot check them, so it
    /// is told which ones counted.
    pub signed_marks: Vec<String>,
}

impl PtyChunk {
    /// A chunk of plain output, with no markers, queries or mode changes.
    ///
    /// For tests and for callers that synthesise output. A constructor rather than
    /// `Default`, because a chunk without a pane is not a meaningful value — and every
    /// field added since has meant editing a dozen struct literals.
    pub fn plain(pane_id: PaneId, bytes: Vec<u8>) -> Self {
        Self {
            pane_id,
            bytes,
            signals: Vec::new(),
            pending_marker: PendingMarker::None,
            mode_changes: Vec::new(),
            queries: Vec::new(),
            color_scheme_updates: false,
            alternate_screen: false,
            signed_marks: Vec::new(),
        }
    }
}

/// Everything a session emits.
#[derive(Debug, Clone)]
pub enum PtyEvent {
    Chunk(PtyChunk),
    /// The pane started, or stopped, reading input it does not echo.
    ///
    /// Emitted on the transition only — the state is polled, and a consumer told the
    /// same thing fifty times a second would have to de-duplicate it before it could
    /// say when the window opened and closed.
    ///
    /// It comes from the termios watcher rather than the pump, so it is **not**
    /// ordered against [`PtyEvent::Chunk`], and it cannot be: nothing puts a mark in
    /// the byte stream at the moment a program calls `tcsetattr`. A consumer uses
    /// this to decide what it does with a pane — whether to persist its screen,
    /// whether to duplicate its keystrokes elsewhere — never to cut a stream at an
    /// offset.
    ///
    /// [`PtyEvent::Exited`] ends this claim along with every other the pane made. A
    /// pane that has gone is reading nothing, and an `active: false` racing the exit
    /// would arrive after the pane it names.
    SecureInput {
        pane_id: PaneId,
        active: bool,
    },
    /// The child exited. `exit_code` is `None` if it could not be determined.
    Exited {
        pane_id: PaneId,
        exit_code: Option<i32>,
    },
}

type EventSink = Arc<dyn Fn(PtyEvent) + Send + Sync>;

/// One coalesced [`PtyChunk`] under construction, read by read.
///
/// The kernel hands over whatever has arrived, so a chunk is several reads glued
/// together and every offset a consumer sees has to be relative to the chunk
/// rather than to the read it was found in. That rebasing is a type rather than
/// four locals in the pump loop for two reasons.
///
/// The first is the defect the four locals hid. [`OscScanner`] reports no start
/// offset for a sequence that began in an earlier *call*, which for a batched
/// reader means an earlier read of the same chunk — with the marker's head bytes
/// already sitting inside `bytes`. Passing that straight through told the
/// consumer the head was in a previous chunk, and a consumer cutting output at
/// markers answers that by discarding everything between its cursor and the end
/// of the marker: real command output, silently, and likeliest right after a
/// burst, because that is when a read boundary lands in the middle of the
/// `133;D` that follows it.
///
/// The second is that a test cannot split a read where it wants to unless the
/// splitting is separable from the thread that blocks on the PTY. `block-engine`
/// used to hand-write this arithmetic in its own test helper, which is why its
/// tests agreed with the pump about an answer they were both getting wrong.
pub struct ChunkAssembler {
    scanner: OscScanner,
    bytes: Vec<u8>,
    signals: Vec<PositionedSignal>,
    modes: Vec<ModeChange>,
    queries: Vec<TerminalQuery>,
    pending: PendingMarker,
    /// Where the head of a still-open sequence sits within `bytes`.
    ///
    /// `None` both when nothing is open and when the head arrived in a chunk that
    /// has already been emitted, because a consumer treats those the same way:
    /// in neither is there anything in *these* bytes to hold back.
    marker_head: Option<usize>,
    /// Kept across [`Self::take`]: an OSC 99 notification may be split across
    /// sequences that land in different chunks.
    osc99: signals::Osc99Accumulator,
    marks: Marks,
    signed_marks: Vec<String>,
}

impl Default for ChunkAssembler {
    fn default() -> Self {
        Self::new()
    }
}

impl ChunkAssembler {
    /// For bytes that came from no signing shell, so that no prompt mark in them counts.
    pub fn new() -> Self {
        Self::with_marks(Marks::default())
    }

    /// For bytes the caller wrote itself, which is a test: every mark counts, signed or not.
    #[doc(hidden)]
    pub fn believing_every_mark() -> Self {
        Self::with_marks(Marks::believing_every_mark())
    }

    /// For a shell somebody else's terminal runs, a tmux's: its secret is left in a new private
    /// file in `dir`, whose path is for [`MARK_KEY_VAR`] in that shell's environment.
    pub fn signing(dir: &std::path::Path) -> std::io::Result<(Self, std::path::PathBuf)> {
        let (marks, path) = Marks::issue(dir)?;
        Ok((Self::with_marks(marks), path))
    }

    /// Output was missed from here on. A half-read sequence is dropped, and the secret and the
    /// count are kept, so no mark that was read counts again.
    pub fn resume(&mut self) {
        *self = Self::with_marks(std::mem::take(&mut self.marks));
    }

    /// Look for the secret in text that is not read for marks.
    pub fn watch(&mut self, text: &[u8]) {
        self.marks.watch(text);
    }

    /// Whether the shell given the secret ever signed a mark that came through here.
    pub fn heard(&self) -> bool {
        self.marks.heard()
    }

    /// Whether the shell signed marks that never came through here, since this was last asked.
    pub fn take_skipped(&mut self) -> bool {
        self.marks.take_skipped()
    }

    fn with_marks(marks: Marks) -> Self {
        Self {
            scanner: OscScanner::new(),
            bytes: Vec::with_capacity(FLUSH_BYTES),
            signals: Vec::new(),
            modes: Vec::new(),
            queries: Vec::new(),
            pending: PendingMarker::None,
            marker_head: None,
            osc99: signals::Osc99Accumulator::default(),
            marks,
            signed_marks: Vec::new(),
        }
    }

    /// Fold one PTY read into the chunk, returning the mode changes it carried.
    ///
    /// The return value is the reason the caller does not have to re-scan: the
    /// pump reads `alternate_screen` and the synchronized-output hold from these,
    /// and both decide whether the chunk may be flushed at all.
    pub fn push(&mut self, data: &[u8]) -> &[ModeChange] {
        let base = self.bytes.len();
        self.marks.watch(data);

        for hit in self.scanner.feed_indexed(data) {
            // Taken rather than read, and taken whether or not the payload parses:
            // an OSC Tervin does not model still ends here, and a head left behind
            // would be handed to the next sequence as if that one began there.
            let start = match hit.start_offset {
                Some(offset) => Some(base + offset),
                None => self.marker_head.take(),
            };
            let signal = match hit.payload.strip_prefix(b"99;") {
                Some(rest) => self.osc99.feed(rest),
                None => self.read_mark_or_parse(&hit.payload),
            };
            let end = base + hit.end_offset;
            if let Some(signal) = signal {
                let command_ended = matches!(signal, ShellSignal::CommandFinished { .. });
                self.signals.push(PositionedSignal { start, end, signal });
                if command_ended && self.marks.forget_if_printed() {
                    self.signals.push(PositionedSignal {
                        start: Some(end),
                        end,
                        signal: ShellSignal::SecretPrinted,
                    });
                }
            }
        }

        self.pending = match self.scanner.pending_marker() {
            PendingMarker::StartedAt(offset) => {
                self.marker_head = Some(base + offset);
                PendingMarker::StartedAt(base + offset)
            }
            // The head is in an earlier read. Inside this chunk that is a position
            // the consumer can use; only a head from a chunk already emitted stays
            // `Earlier`, which is the one case the consumer is holding the bytes
            // for itself.
            PendingMarker::Earlier => match self.marker_head {
                Some(head) => PendingMarker::StartedAt(head),
                None => PendingMarker::Earlier,
            },
            PendingMarker::None => {
                self.marker_head = None;
                PendingMarker::None
            }
        };

        let added = self.modes.len();
        // Copied rather than borrowed, because the rebased copies go back into
        // `self`. The slice is empty on all but a handful of reads in a session's
        // life and an empty `to_vec` does not allocate, so the hot path pays
        // nothing for it.
        for change in self.scanner.mode_changes().to_vec() {
            self.modes.push(ModeChange {
                end_offset: base + change.end_offset,
                ..change
            });
        }
        // Rebased for the same reason as the signals': a consumer cutting output
        // at them would otherwise capture the query's own bytes.
        for query in self.scanner.queries().to_vec() {
            self.queries.push(match query {
                TerminalQuery::ColorScheme { end_offset } => TerminalQuery::ColorScheme {
                    end_offset: base + end_offset,
                },
            });
        }

        self.bytes.extend_from_slice(data);
        &self.modes[added..]
    }

    /// Read one payload, asking of a prompt mark, a command's metadata or a directory
    /// whether this pane's own shell signed it.
    ///
    /// Here and nowhere above, so everything that reads signals has the same answer.
    fn read_mark_or_parse(&mut self, payload: &[u8]) -> Option<ShellSignal> {
        let directory = payload.starts_with(b"7;");
        let prompt_mark = payload.strip_prefix(b"133;");
        if !directory && prompt_mark.is_none() && !payload.starts_with(b"7373;") {
            return signals::parse(payload);
        }
        let read = self.marks.read(payload);
        if read.signed {
            if let Some(mark) = prompt_mark {
                self.signed_marks
                    .push(String::from_utf8_lossy(mark).into_owned());
            } else if payload.starts_with(b"7373;aliases=") {
                // Whole, so the window cannot take it for a prompt mark.
                self.signed_marks
                    .push(String::from_utf8_lossy(payload).into_owned());
            }
            return signals::parse(read.body);
        }
        if !directory {
            return Some(ShellSignal::UnsignedMark {
                prompt_start: prompt_mark.is_some_and(|mark| mark.starts_with(b"A")),
            });
        }
        // Common and legitimate unsigned: a remote shell, an editor. Where this pane's shell
        // signs its own, another's may say the pane has gone to a different machine and never
        // that it is on this one. That can borrow a clipboard grant given to the named host.
        match signals::parse(payload) {
            Some(ShellSignal::Cwd { host, path }) if self.marks.signs() => {
                host.map(|host| ShellSignal::Away { host, path })
            }
            other => other,
        }
    }

    pub fn is_empty(&self) -> bool {
        self.bytes.is_empty()
    }

    pub fn len(&self) -> usize {
        self.bytes.len()
    }

    /// Emit what has accumulated and begin the next chunk.
    ///
    /// `alternate_screen` and `color_scheme_updates` are the session's state at
    /// this moment rather than the assembler's: both are read from mode changes
    /// that may have arrived in any earlier chunk, and carrying them here would
    /// make this type the second place that answer lives.
    pub fn take(
        &mut self,
        pane_id: PaneId,
        color_scheme_updates: bool,
        alternate_screen: bool,
    ) -> PtyChunk {
        let chunk = PtyChunk {
            pane_id,
            bytes: std::mem::take(&mut self.bytes),
            signals: std::mem::take(&mut self.signals),
            pending_marker: self.pending,
            mode_changes: std::mem::take(&mut self.modes),
            queries: std::mem::take(&mut self.queries),
            color_scheme_updates,
            alternate_screen,
            signed_marks: std::mem::take(&mut self.signed_marks),
        };
        self.bytes.reserve(FLUSH_BYTES);
        self.pending = PendingMarker::None;
        // A head inside the chunk just emitted is no longer addressable: the
        // consumer was told where it was in *those* bytes and holds them itself
        // from here, so the next chunk must say `Earlier` rather than point into
        // bytes it does not have.
        self.marker_head = None;
        chunk
    }
}

/// Input on its way to the terminal, and the one thread that writes it.
///
/// A write to a pty master blocks once the terminal's own queue is full, which is
/// whenever the program is not reading. Every caller of [`PtySession::write`] is a
/// thread that serves more than this pane: the daemon reads all of a connection's
/// panes on one thread, and the app writes from a command handler. So nothing but the
/// session's own writer thread ever touches the master, and a pane that stopped
/// reading stops only itself.
struct InputQueue {
    bytes: Vec<u8>,
    /// Shut while the child is still taking over the terminal; see
    /// [`PtySession::write`]. The writer leaves the queue alone until it opens, so
    /// held input and later input leave in the order they arrived with no second path.
    gated: bool,
    /// Nothing more will be written: the session was dropped, or a write failed.
    closed: bool,
}

type Input = Arc<(Mutex<InputQueue>, Condvar)>;

/// Write the queue to the terminal until the session closes it or a write fails.
fn write_input(input: Input, mut writer: Box<dyn Write + Send>) {
    let (queue, wake) = &*input;
    loop {
        let bytes = {
            let mut queue = queue.lock();
            while !queue.closed && (queue.gated || queue.bytes.is_empty()) {
                wake.wait(&mut queue);
            }
            if queue.closed {
                return;
            }
            std::mem::take(&mut queue.bytes)
        };
        // Outside the lock: this is the call that blocks, and `write` must be able to
        // queue, or refuse, while it does.
        if writer
            .write_all(&bytes)
            .and_then(|()| writer.flush())
            .is_err()
        {
            // The terminal is gone. Closed so a later write is told the pane is not
            // running rather than queued for a writer that has left.
            queue.lock().closed = true;
            return;
        }
    }
}

/// A live pseudo-terminal and its child process.
pub struct PtySession {
    pane_id: PaneId,
    /// Behind a mutex so the session is `Sync`.
    ///
    /// `MasterPty` is `Send` but not `Sync`, and the session is shared across
    /// threads by the pane registry and every IPC command that touches it.
    master: Mutex<Box<dyn MasterPty + Send>>,
    /// Shared with the writer thread, and with the readiness watcher, which opens
    /// its gate.
    input: Input,
    /// What the reader thread asks before each read.
    hold: Arc<Hold>,
    child: Arc<Mutex<Box<dyn Child + Send + Sync>>>,
    /// The child as the kernel described it just after the spawn, read once, so a later
    /// reader can tell it from a process that reused its id (spec 040, Part B).
    child_process: Option<ChildProcess>,
    alive: Arc<AtomicBool>,
    size: Mutex<(u16, u16)>,
}

impl PtySession {
    /// Open a PTY, spawn the program, and start pumping output to `sink`.
    ///
    /// Four threads are started. A reader does blocking PTY reads and a pump
    /// coalesces those reads into batches; splitting them is what lets coalescing be
    /// time-bounded without ever interrupting a read. A writer does the blocking PTY
    /// writes, for the reason [`InputQueue`] gives, and a watcher reads the line
    /// discipline.
    pub fn spawn(config: PtyConfig, sink: EventSink) -> Result<Self, PtyError> {
        let pty_system = portable_pty::native_pty_system();
        let pair = pty_system
            .openpty(PtySize {
                rows: config.rows,
                cols: config.cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| PtyError::Open(e.to_string()))?;

        let mut cmd = CommandBuilder::new(&config.program);
        for arg in &config.args {
            cmd.arg(arg);
        }
        if let Some(cwd) = &config.cwd {
            cmd.cwd(cwd);
        }

        // Identify ourselves so shell hooks and programs can adapt, and declare
        // truecolor support up front.
        cmd.env("TERM", &config.term);
        cmd.env("COLORTERM", "truecolor");
        cmd.env("TERM_PROGRAM", "Tervin");
        cmd.env("TERM_PROGRAM_VERSION", env!("CARGO_PKG_VERSION"));
        cmd.env("TERVIN_PANE", config.pane_id.as_str());

        // A pane is a fresh shell, not a continuation of whatever started Tervin.
        //
        // These mark a process as living inside an agent session. Tervin inherits
        // them whenever it is launched from one — from a Claude Code session, or
        // from a terminal that was itself started by an agent — and a shell that
        // inherits them is not the shell the user thinks they opened: `claude` run
        // in that pane sees the marker, concludes it is a child session, and stops
        // saving transcripts, which is how this was noticed.
        //
        // The agent runtime already scrubs these for Threads and says why. The same
        // reasoning applies to panes and was simply never applied there.
        for key in [
            "CLAUDECODE",
            "CLAUDE_CODE_SESSION_ID",
            "CLAUDE_CODE_CHILD_SESSION",
            "CLAUDE_CODE_ENTRYPOINT",
            "CLAUDE_PID",
            "CLAUDE_PARENT_SESSION_ID",
            // Tervin's own mark on the Threads it launches (spec 021), inherited by a
            // Tervin started from one.
            "TERVIN_AGENT",
        ] {
            cmd.env_remove(key);
        }

        // The other half of the same problem: the build tool that started Tervin.
        //
        // `pnpm app` exports eighteen of these, and every one reaches the user's
        // shell — `INIT_CWD` pointing at wherever the build was run, an
        // `npm_config_user_agent` claiming this shell is pnpm, `npm_lifecycle_event`
        // saying it is running a script called `app`. A shell that believes it is
        // inside `npm run` is not a shell anyone opened, and tools that check these
        // will behave differently in a Tervin pane than in Terminal for no reason
        // the user can see.
        //
        // Matched by prefix because the set is open-ended and grows with the
        // package manager. `NODE_` is deliberately not swept: `NODE_OPTIONS` and
        // friends are things a user may genuinely set for themselves.
        let inherited: Vec<String> = std::env::vars()
            .map(|(k, _)| k)
            .filter(|k| k.starts_with("npm_") || k.starts_with("PNPM_") || k == "INIT_CWD")
            .collect();
        for key in inherited {
            cmd.env_remove(key);
        }

        // Not `TERVIN_AGENT` either: a pane is never a Thread, whoever asked for the pair.
        for (k, v) in config.env.iter().filter(|(k, _)| k != "TERVIN_AGENT") {
            cmd.env(k, v);
        }

        // After the caller's pairs, so none of them can name a file of its own.
        cmd.env_remove(MARK_KEY_VAR);
        let marks = match config.mark_key_dir.as_deref().map(Marks::issue) {
            Some(Ok((marks, path))) => {
                cmd.env(MARK_KEY_VAR, path);
                marks
            }
            // The pane still opens. Its marks are then unsigned, and the pane says so.
            Some(Err(e)) => {
                tracing::warn!("could not leave a pane the secret for its marks: {e}");
                Marks::default()
            }
            None => Marks::default(),
        };

        let child = pair.slave.spawn_command(cmd).map_err(|e| PtyError::Spawn {
            program: config.program.clone(),
            source: anyhow_lite::Error(e.to_string()),
        })?;

        let reader = pair
            .master
            .try_clone_reader()
            .map_err(|e| PtyError::Open(e.to_string()))?;
        let writer = pair
            .master
            .take_writer()
            .map_err(|e| PtyError::Open(e.to_string()))?;

        let child_process = child.process_id().and_then(crate::process::read);
        let alive = Arc::new(AtomicBool::new(true));
        let child = Arc::new(Mutex::new(child));

        // Reader thread: blocking reads, forwarded immediately and unparsed.
        let (tx, rx) = mpsc::sync_channel::<Vec<u8>>(READS_AHEAD);
        let hold = Arc::new(Hold::default());
        {
            let hold = hold.clone();
            let alive = alive.clone();
            let pane = config.pane_id.clone();
            std::thread::Builder::new()
                .name(format!("tervin-pty-read-{pane}"))
                .spawn(move || {
                    let mut reader = reader;
                    let mut buf = vec![0u8; READ_BUF];
                    loop {
                        hold.wait();
                        match reader.read(&mut buf) {
                            Ok(0) => break,
                            Ok(n) => {
                                if tx.send(buf[..n].to_vec()).is_err() {
                                    break;
                                }
                            }
                            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
                            Err(_) => break,
                        }
                    }
                    alive.store(false, Ordering::SeqCst);
                })
                .map_err(PtyError::Io)?;
        }

        // Cloned before the pump takes ownership: the termios watcher below emits on
        // the same sink, so a consumer has one place to learn everything a pane says.
        let watch_sink = sink.clone();

        // Pump thread: coalesce reads into batches and run the OSC tap.
        {
            let pane = config.pane_id.clone();
            let child_for_exit = child.clone();
            let graphemes = config.graphemes;
            std::thread::Builder::new()
                .name(format!("tervin-pty-pump-{pane}"))
                .spawn(move || {
                    let mut batch = ChunkAssembler::with_marks(marks);
                    if graphemes {
                        batch.push(GRAPHEMES_ON);
                    }
                    let mut first_byte_at: Option<Instant> = None;
                    // Screen and repaint state, tracked across the whole session.
                    let mut alternate_screen = false;
                    // Whether this pane asked to be told about colour-scheme changes.
                    let mut color_scheme_updates = false;
                    let mut sync = SyncHold::default();

                    // Emit whatever has accumulated, if anything.
                    macro_rules! flush {
                        () => {
                            if !batch.is_empty() {
                                sink(PtyEvent::Chunk(batch.take(
                                    pane.clone(),
                                    color_scheme_updates,
                                    alternate_screen,
                                )));
                                first_byte_at = None;
                            }
                        };
                    }

                    loop {
                        // The deadline follows the batch: a keystroke's echo is
                        // flushed within a millisecond, a build's output coalesces
                        // for the full frame. `saturating_sub` matters more here
                        // than it did — a batch that crosses `ECHO_BYTES` while
                        // waiting has already outlived the short deadline, and the
                        // subtraction is what turns that into "flush now" rather
                        // than a negative duration.
                        let timeout = match first_byte_at {
                            Some(start) => {
                                flush_deadline(batch.len()).saturating_sub(start.elapsed())
                            }
                            None => FLUSH_INTERVAL,
                        };

                        match rx.recv_timeout(timeout) {
                            Ok(data) => {
                                for change in batch.push(&data) {
                                    match change.mode {
                                        PrivateMode::AlternateScreen => {
                                            alternate_screen = change.enabled
                                        }
                                        PrivateMode::SynchronizedOutput => {
                                            sync.set(change.enabled, Instant::now());
                                        }
                                        PrivateMode::ColorSchemeUpdates => {
                                            color_scheme_updates = change.enabled
                                        }
                                        _ => {}
                                    }
                                }

                                if first_byte_at.is_none() {
                                    first_byte_at = Some(Instant::now());
                                }
                                // Synchronized output: the application has asked
                                // not to be repainted mid-frame. Holding the
                                // batch removes tearing and costs nothing, since
                                // the pump already batches — but the hold is
                                // bounded, because a program that sets 2026 and
                                // then blocks must not freeze the pane.
                                if !sync.holding(Instant::now(), batch.len())
                                    && batch.len() >= FLUSH_BYTES
                                {
                                    flush!();
                                }
                            }
                            Err(RecvTimeoutError::Timeout) => {
                                // Not the mode a pane opens with on its own: a chunk is
                                // read above as the program having written something.
                                if first_byte_at.is_some()
                                    && !sync.holding(Instant::now(), batch.len())
                                {
                                    flush!();
                                }
                            }
                            Err(RecvTimeoutError::Disconnected) => {
                                // Final flush before exiting. Written out rather
                                // than reusing `flush!` because resetting the
                                // timer here would be dead code.
                                if !batch.is_empty() {
                                    sink(PtyEvent::Chunk(batch.take(
                                        pane.clone(),
                                        color_scheme_updates,
                                        alternate_screen,
                                    )));
                                }
                                break;
                            }
                        }
                    }

                    // The reader hit EOF, so the child is gone or going. Reap it
                    // for the real status rather than reporting a guess.
                    //
                    // Asked and not waited for, because a program can close its terminal and live
                    // on, and a wait with the lock held would keep `kill` out for as long.
                    let mut pause = Duration::from_millis(1);
                    let exit_code = loop {
                        let status = child_for_exit.lock().try_wait();
                        match status {
                            Ok(None) => std::thread::sleep(pause),
                            Ok(Some(status)) => break Some(status.exit_code() as i32),
                            Err(_) => break None,
                        }
                        pause = (pause * 2).min(Duration::from_millis(250));
                    };
                    sink(PtyEvent::Exited {
                        pane_id: pane.clone(),
                        exit_code,
                    });
                })
                .map_err(PtyError::Io)?;
        }

        let master = Mutex::new(pair.master);
        let input: Input = Arc::new((
            Mutex::new(InputQueue {
                bytes: Vec::new(),
                // Nothing opens the gate where nothing watches the line discipline.
                gated: cfg!(unix),
                closed: false,
            }),
            Condvar::new(),
        ));
        {
            let input = input.clone();
            std::thread::Builder::new()
                .name(format!("tervin-pty-write-{}", config.pane_id))
                .spawn(move || write_input(input, writer))
                .map_err(PtyError::Io)?;
        }

        // Release input as soon as the child can actually receive it, then keep
        // watching the same line discipline for the pane's whole life.
        //
        // One thread for both because both questions are `tcgetattr` on this master,
        // and because the first has to be answered before the second is interesting:
        // a pane whose gate is still shut has not yet run anything that could ask for
        // a password. The watch does run during the gate's own patience, though —
        // `ssh` spawned straight into a pane asks for a passphrase well inside 1.5 s
        // and never clears `ICANON`, so a watcher that only started afterwards would
        // miss the whole prompt.
        #[cfg(unix)]
        {
            let fd = master.lock().as_raw_fd();
            let input = input.clone();
            let alive = alive.clone();
            let pane = config.pane_id.clone();
            let sink = watch_sink;
            std::thread::Builder::new()
                .name(format!("tervin-pty-termios-{}", config.pane_id))
                .spawn(move || {
                    // Transitions only. `None` — an unreadable master — leaves this
                    // exactly as it was, so capture is never re-opened by an error.
                    let mut secure = false;
                    let mut report = |now: Option<bool>| {
                        if let Some(now) = now {
                            if now != secure {
                                secure = now;
                                sink(PtyEvent::SecureInput {
                                    pane_id: pane.clone(),
                                    active: now,
                                });
                            }
                        }
                    };

                    let deadline = Instant::now() + INPUT_GATE_MAX;
                    while Instant::now() < deadline
                        && alive.load(Ordering::SeqCst)
                        && !fd.is_some_and(accepts_input)
                    {
                        report(fd.and_then(reading_unechoed_line));
                        std::thread::sleep(INPUT_GATE_POLL);
                    }

                    // Open the gate either way. A child that never leaves canonical
                    // mode — `cat`, a pager reading lines — discards nothing and must
                    // not be gated.
                    input.0.lock().gated = false;
                    input.1.notify_one();

                    while alive.load(Ordering::SeqCst) {
                        report(fd.and_then(reading_unechoed_line));
                        std::thread::sleep(SECURE_INPUT_POLL);
                    }
                    // Nothing is emitted on the way out. `Exited` is already on its
                    // way from the pump and ends every claim this pane made; a
                    // trailing `active: false` would race it and arrive after the
                    // pane it names had been forgotten.
                })
                .map_err(PtyError::Io)?;
        }
        #[cfg(not(unix))]
        {
            // Nothing here watches the line discipline, so no pane on this platform
            // ever reports secure input. That is a stated absence rather than a quiet
            // one: `PtySession` is Unix-only in practice — `portable-pty` opens a
            // console pty on Windows, whose termios does not exist — and macOS is the
            // only platform Tervin claims.
            let _ = watch_sink;
        }

        Ok(Self {
            pane_id: config.pane_id,
            master,
            input,
            hold,
            child,
            child_process,
            alive,
            size: Mutex::new((config.cols, config.rows)),
        })
    }

    /// The process this session started, with its start time, or `None` when it could not be
    /// read. Still the value read at the spawn after the child exits: it names that process.
    pub fn child_process(&self) -> Option<ChildProcess> {
        self.child_process
    }

    pub fn pane_id(&self) -> &PaneId {
        &self.pane_id
    }

    pub fn is_alive(&self) -> bool {
        self.alive.load(Ordering::SeqCst)
    }

    pub fn size(&self) -> (u16, u16) {
        *self.size.lock()
    }

    /// Write user input to the PTY.
    ///
    /// Input written before the child has taken over the terminal is held rather
    /// than sent. A shell's line editor calls `tcsetattr` with `TCSAFLUSH` when it
    /// starts reading, and that **discards whatever is already queued** — so input
    /// sent a moment too early is not delayed, it is destroyed. Tervin writes to a
    /// pane programmatically as well as on keystrokes, and a restored session or an
    /// agent-issued command lands squarely in that window: the symptom is a command
    /// that runs with its first character missing.
    ///
    /// Held input and later input are one queue with one writer, so a write arriving
    /// after the gate opens can never overtake one that was held.
    ///
    /// **This never blocks, and `Ok` means queued rather than written.** The terminal
    /// takes the bytes when its program reads, which for a program that is not reading
    /// is never; see [`InputQueue`] for who would otherwise wait with it. What cannot
    /// be queued is refused with [`PtyError::NotReading`]. A single write larger than
    /// the bound is still taken when nothing is waiting, because the caller is already
    /// holding those bytes and refusing them would make the largest paste impossible
    /// rather than slow.
    pub fn write(&self, data: &[u8]) -> Result<(), PtyError> {
        if !self.is_alive() {
            return Err(PtyError::NotRunning(self.pane_id.clone()));
        }
        let (queue, wake) = &*self.input;
        let mut queue = queue.lock();
        if queue.closed {
            return Err(PtyError::NotRunning(self.pane_id.clone()));
        }
        let waiting = queue.bytes.len();
        if waiting > 0 && waiting + data.len() > MAX_QUEUED_INPUT {
            return Err(PtyError::NotReading {
                pane: self.pane_id.clone(),
                waiting,
            });
        }
        queue.bytes.extend_from_slice(data);
        wake.notify_one();
        Ok(())
    }

    /// Resize the PTY, which also delivers `SIGWINCH` to the child so full-screen
    /// programs reflow.
    pub fn resize(&self, cols: u16, rows: u16) -> Result<(), PtyError> {
        let cols = cols.max(1);
        let rows = rows.max(1);
        self.master
            .lock()
            .resize(PtySize {
                rows,
                cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| PtyError::Open(e.to_string()))?;
        *self.size.lock() = (cols, rows);
        Ok(())
    }

    /// What makes this pane's program wait. Its own handle, so a holder keeps no session alive.
    pub fn hold(&self) -> Arc<Hold> {
        Arc::clone(&self.hold)
    }

    /// Ask the child to terminate.
    pub fn kill(&self) -> Result<(), PtyError> {
        // Its exit is behind whatever it had printed, which nobody may hold back any more.
        self.hold.end();
        let _ = self.child.lock().kill();
        Ok(())
    }
}

/// The platform seam, filled in by the one implementation there is.
///
/// It adds no behaviour and is not a wrapper: every method forwards to the inherent one
/// above, which is what the registry, the daemon and every IPC command still call. What
/// it buys is a shape a second implementation has to match — ConPTY behind the same six
/// methods — and a compile error the day one of them changes without the other arm
/// changing too.
///
/// Writing it did prove one thing about the shape, which is the only reason to write a
/// trait against existing code at all: the six methods fit `PtySession` unchanged. A
/// seam that had needed the session to grow a method would have been a seam drawn in the
/// wrong place.
impl tervin_core::platform::Pty for PtySession {
    type Error = PtyError;

    // Called as `PtySession::…(self)` rather than `self.…()`. Four of these share a name
    // with the trait method they implement, and while inherent methods do win resolution,
    // a reader should not have to know that rule to be sure this is a forward and not a
    // recursion — and an edit that removed an inherent method would turn the subtle
    // version into a stack overflow instead of a compile error.
    fn pane(&self) -> &PaneId {
        PtySession::pane_id(self)
    }

    fn size(&self) -> (u16, u16) {
        PtySession::size(self)
    }

    fn is_alive(&self) -> bool {
        PtySession::is_alive(self)
    }

    fn write(&self, bytes: &[u8]) -> Result<(), PtyError> {
        PtySession::write(self, bytes)
    }

    fn resize(&self, cols: u16, rows: u16) -> Result<(), PtyError> {
        PtySession::resize(self, cols, rows)
    }

    fn kill(&self) -> Result<(), PtyError> {
        PtySession::kill(self)
    }
}

impl Drop for PtySession {
    fn drop(&mut self) {
        // The writer is parked on this unless it is inside a write, and a write ends
        // when the child below does.
        self.input.0.lock().closed = true;
        self.input.1.notify_one();
        self.hold.end();
        // A dropped session must not leave an orphaned process holding the PTY.
        let _ = self.child.lock().kill();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_synchronized_hold_is_measured_from_the_first_request_and_bounded_in_bytes() {
        let start = Instant::now();
        let half = MAX_SYNC_HOLD / 2;
        let mut sync = SyncHold::default();
        assert!(!sync.holding(start, 0), "nothing asked for a hold");

        sync.set(true, start);
        assert!(sync.holding(start + half, 0));
        // Asked again before the bound ran out: the clock does not restart.
        sync.set(true, start + half);
        assert!(!sync.holding(start + MAX_SYNC_HOLD, 0));

        // Cleared and asked again is a new frame, with a new clock.
        sync.set(false, start + MAX_SYNC_HOLD);
        sync.set(true, start + MAX_SYNC_HOLD);
        assert!(sync.holding(start + MAX_SYNC_HOLD + half, 0));

        // Inside the time bound, a held batch at the byte bound is released.
        assert!(sync.holding(start + MAX_SYNC_HOLD + half, MAX_SYNC_BYTES - 1));
        assert!(!sync.holding(start + MAX_SYNC_HOLD + half, MAX_SYNC_BYTES));
    }

    #[test]
    fn the_flush_deadline_follows_the_batch_rather_than_a_mode() {
        // The rule, asserted directly. There is no interactive mode to read at this
        // layer — `vim` and `cargo build` are the same pipe — so the only thing that
        // tells typing apart from throughput is how much came back, and a batch small
        // enough to be a keystroke gets the short deadline.
        assert_eq!(flush_deadline(0), ECHO_INTERVAL);
        assert_eq!(
            flush_deadline(1),
            ECHO_INTERVAL,
            "one echoed byte is a keystroke"
        );
        assert_eq!(flush_deadline(ECHO_BYTES), ECHO_INTERVAL);
        assert_eq!(
            flush_deadline(ECHO_BYTES + 1),
            FLUSH_INTERVAL,
            "past the threshold the batch is accumulating and coalescing pays"
        );
        assert_eq!(flush_deadline(FLUSH_BYTES), FLUSH_INTERVAL);
    }

    /// Fold `reads` into one chunk, exactly as the pump does when they arrive
    /// inside one flush interval.
    fn coalesce(reads: &[&[u8]]) -> PtyChunk {
        let mut batch = ChunkAssembler::believing_every_mark();
        for read in reads {
            batch.push(read);
        }
        batch.take(PaneId::new(), false, false)
    }

    /// Where a consumer would cut output for the first signal in `chunk`.
    fn first_signal(chunk: &PtyChunk) -> (Option<usize>, usize) {
        let signal = chunk.signals.first().expect("no signal in the chunk");
        (signal.start, signal.end)
    }

    #[test]
    fn a_marker_split_between_two_reads_still_says_where_it_began() {
        // The split that costs output: the read boundary lands inside the OSC
        // payload, which is where it lands whenever a burst of output fills the
        // read buffer and the `133;D` after it arrives on the next read.
        let chunk = coalesce(&[b"command output\x1b]133", b";D;0\x07"]);

        let (start, end) = first_signal(&chunk);
        assert_eq!(
            start,
            Some(14),
            "the marker's head is inside these bytes and the chunk did not say so"
        );
        assert_eq!(end, chunk.bytes.len());
        assert_eq!(&chunk.bytes[..start.unwrap()], b"command output");
    }

    #[test]
    fn a_progress_report_split_between_two_reads_still_carries_the_programs_number() {
        // OSC 9;4 rides the same tap as the Block markers, so the read boundary
        // that lands inside its payload is the case the test above pins down. What
        // earns this its own test is the number: the 42 that comes out has to be
        // the program's own, whichever read the sequence straddled.
        let chunk = coalesce(&[b"copying\x1b]9;4", b";1;42\x07"]);

        let (start, end) = first_signal(&chunk);
        assert_eq!(start, Some(7));
        assert_eq!(end, chunk.bytes.len());
        assert_eq!(
            chunk.signals[0].signal,
            ShellSignal::Progress {
                progress: crate::signals::ProgressState::Percent { percent: 42 }
            }
        );
    }

    #[test]
    fn a_status_report_split_between_two_reads_is_one_signal_over_its_whole_span() {
        // OSC 7501 is one sequence per report, so it needs no accumulator: the
        // scanner already carries a payload across reads, and this pins that the
        // state that comes out is the one the two halves spell together.
        let chunk = coalesce(&[
            b"deploying\x1b]7501;state=blo",
            b"cked:kind=permission\x1b\\ok",
        ]);

        assert_eq!(chunk.signals.len(), 1);
        let (start, end) = first_signal(&chunk);
        assert_eq!(start, Some(9));
        assert_eq!(&chunk.bytes[end..], b"ok");
        assert_eq!(
            chunk.signals[0].signal,
            ShellSignal::ProgramStatus {
                status: Some(crate::signals::ProgramStatus::Blocked)
            }
        );
    }

    #[test]
    fn a_marker_split_between_esc_and_its_introducer_still_says_where_it_began() {
        // One byte narrower than the case above and lost the same way: the scanner
        // has seen `ESC` but not yet the `]` that says what kind of sequence it is.
        let chunk = coalesce(&[b"command output\x1b", b"]133;D;0\x07"]);

        let (start, end) = first_signal(&chunk);
        assert_eq!(start, Some(14));
        assert_eq!(end, chunk.bytes.len());
    }

    #[test]
    fn a_marker_split_across_two_chunks_reports_its_head_to_the_first_chunk() {
        // Across a *flush*, not a read: the head really is in bytes the consumer
        // already has, so it is told to hold them back rather than given an offset
        // into a chunk it has finished with.
        let mut batch = ChunkAssembler::believing_every_mark();
        batch.push(b"command output\x1b]133");
        let first = batch.take(PaneId::new(), false, false);
        batch.push(b";D;0\x07");
        let second = batch.take(PaneId::new(), false, false);

        assert!(first.signals.is_empty(), "the marker had not ended yet");
        assert_eq!(
            first.pending_marker,
            PendingMarker::StartedAt(14),
            "the first chunk must point at the head it is still holding"
        );
        let (start, end) = first_signal(&second);
        assert_eq!(
            start, None,
            "the head is in a chunk already emitted; an offset here would index the wrong bytes"
        );
        assert_eq!(end, second.bytes.len());
        assert_eq!(second.pending_marker, PendingMarker::None);
    }

    #[test]
    fn a_second_marker_in_the_same_chunk_does_not_inherit_the_first_ones_head() {
        // The head is consumed by the sequence that ended, so the next one is
        // located on its own offsets. Inheriting it would put the cut fourteen
        // bytes early and take real output out of the Block with it.
        let chunk = coalesce(&[b"command output\x1b]133", b";D;0\x07between\x1b]133;A\x07"]);

        assert_eq!(chunk.signals.len(), 2, "{:?}", chunk.signals);
        assert_eq!(chunk.signals[0].start, Some(14));
        assert_eq!(
            chunk.signals[1].start,
            Some(chunk.signals[0].end + b"between".len())
        );
    }

    #[test]
    fn offsets_stay_inside_the_chunk_when_several_reads_carry_markers() {
        // Every offset a chunk hands out is an index into its own `bytes`. This is
        // the property the split cases above are specialisations of, and the one a
        // consumer slicing on them relies on to not panic.
        let chunk = coalesce(&[
            b"\x1b]133;A\x07prompt $ ",
            b"\x1b]133;C\x07first",
            b" second\x1b]133;D;0\x07\x1b]7;file://h/tm",
            b"p\x07",
        ]);

        assert_eq!(chunk.signals.len(), 4, "{:?}", chunk.signals);
        for signal in &chunk.signals {
            assert!(signal.end <= chunk.bytes.len(), "{signal:?}");
            if let Some(start) = signal.start {
                assert!(start < signal.end, "{signal:?}");
                assert_eq!(chunk.bytes[start], 0x1b, "{signal:?} is not on an ESC");
            }
        }
    }

    #[test]
    fn a_mode_change_found_in_a_later_read_is_reported_against_the_whole_chunk() {
        // The pump reads alternate-screen state off these, and an offset relative
        // to the read it was found in would point into the middle of the previous
        // command's output.
        let mut batch = ChunkAssembler::believing_every_mark();
        batch.push(b"some output");
        let changes = batch.push(b"\x1b[?1049h");
        assert_eq!(changes.len(), 1);
        assert_eq!(changes[0].mode, PrivateMode::AlternateScreen);
        assert!(changes[0].enabled);
        assert_eq!(changes[0].end_offset, b"some output\x1b[?1049h".len());
    }
}
