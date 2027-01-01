//! The wire protocol between the app and the PTY daemon, and its codec.
//!
//! Two shapes travel on one socket, because the two halves of the traffic have
//! opposite requirements.
//!
//! Control — spawn, resize, close, attach, enumerate, exit, refusal — is one JSON
//! object per line. It is low-rate, it changes shape as the daemon grows, and it
//! needs to be readable in a log when something goes wrong.
//!
//! Terminal bytes are a binary frame, because `ARCHITECTURE.md` says terminal
//! bytes never become JSON and this socket is not an exception: base64 would cost
//! a third more bytes and a copy in each direction on the hottest path Tervin has.
//! Output frames carry a whole [`PtyChunk`]; input frames carry keystrokes.
//!
//! The first byte of every message says which shape it is. A control message is a
//! JSON object, so it always begins with `{` (0x7B); frame kinds are small
//! integers chosen to avoid it. Nothing else is accepted — a stream that has lost
//! sync is refused rather than resynchronised, because guessing where the next
//! message starts is how a decoder hands a caller half a keystroke.
//!
//! ### One frame per chunk, never a re-split
//!
//! [`encode_chunk`] writes exactly one frame per [`PtyChunk`], and the decoder
//! yields exactly one chunk per frame. Splitting a chunk across two frames — or
//! merging two into one — would be silently wrong rather than visibly broken:
//! every offset in [`PositionedSignal`], [`ModeChange`] and [`TerminalQuery`]
//! indexes `PtyChunk::bytes`, so a boundary that is not a chunk boundary makes a
//! consumer cutting Blocks at markers discard real command output. That is the
//! defect `pty.rs` documents at length above `ChunkAssembler`, and this codec must
//! not reintroduce it one layer down.
//!
//! ### Sizes are checked before anything is held
//!
//! Every length on the wire is bounded, and the bound is checked before the
//! decoder waits for the bytes it describes. The socket lives in `runtime_dir()`,
//! whose `0700` permissions are the authentication — the same reasoning as the
//! Claude Code hook socket, which reads its own requests with an explicit bound
//! rather than an unbounded `read_line`. Anything running as this user can reach
//! it, so a length field must never become an allocation.

use crate::osc::{ModeChange, PendingMarker, TerminalQuery};
use crate::process::ChildProcess;
use crate::pty::{PositionedSignal, PtyChunk, PtyConfig};
use crate::signals::ShellSignal;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tervin_core::PaneId;

/// The protocol this build speaks, stated in [`ControlMessage::Hello`].
///
/// Bumped whenever a message changes shape in a way an older peer would read
/// wrongly. Version skew is refused and explained rather than guessed at: a
/// daemon that keeps running while the app misreads its frames produces a pane
/// that looks live and is not, which is the one failure this whole subsystem
/// exists to avoid.
/// 2 adds [`ControlMessage::SecureInput`]. An older daemon never sends one, so an
/// app that kept talking to it would gate nothing while a pane read a password and
/// have no way to know — a security gate missing in silence, which is worse than a
/// refusal that says the daemon is from another build.
/// 3 adds [`ShellSignal::Progress`] to the chunk metadata. `ShellSignal` is
/// tag-dispatched, so an older app handed a newer daemon's frame would fail to
/// parse the whole chunk — every signal and offset in it, not just the one it does
/// not know — and the pane it feeds would go quiet mid-stream.
/// 4 adds [`ShellSignal::ProgramStatus`] to the chunk metadata, for the reason 3
/// was taken: an older app would fail to parse any chunk that carries one, and a
/// coding agent reports its status on every turn.
/// 5 adds [`ControlMessage::Refused`]'s `about`. An older app would read a newer
/// daemon's refusals well enough, since it ignores the field. The step is for the
/// other direction: a newer app believes a refusal that names no request is about the
/// connection, and an older daemon names none on any of them, so its refusal of a
/// resize would still be read as the answer to a spawn by an app that claims
/// otherwise.
/// 6 adds [`PaneStatus`]'s `child`, the pane's process id and start time (spec 040,
/// Part B). An app at 6 reading a 5 daemon's panes would see no child in any of them,
/// which is a fact about the daemon's build and not about the panes, so the skew is
/// refused at hello instead.
/// 7 makes a replay a screen rather than a suffix of bytes (#336). [`ControlMessage::Attach`]
/// says what size it will be drawn at, [`ControlMessage::Replayed`] says which size it was
/// laid out for and whether it ends on the alternate screen, and [`PaneStatus`] says when
/// the pane is reading a password. An app at 6 would draw its own lines over the screen it
/// was sent, and would write to a password prompt it had not been told of yet.
/// 8 has the daemon check the marks a pane's shell signed (#161): a spawn says where to leave
/// the secret, and a chunk says which marks counted. A 7 daemon would call every mark a
/// program prints the shell's own, and its panes would look checked.
pub const PROTOCOL_VERSION: u32 = 8;

/// A frame carrying one [`PtyChunk`] of output, daemon to app.
const KIND_OUTPUT: u8 = 1;
/// A frame carrying bytes to write to a pane, app to daemon.
const KIND_INPUT: u8 = 2;
/// The first byte of a control message: a JSON object opens with `{`.
const CONTROL_START: u8 = b'{';

/// Longest control line accepted, terminator included.
///
/// A `Spawn` is the largest control message and carries the pane's extra
/// environment; 256 KiB is far more than any plausible one and still small enough
/// that a peer writing an endless line is cut off long before it matters.
const MAX_CONTROL_BYTES: usize = 256 * 1024;

/// Longest byte payload in one frame.
///
/// The pump flushes at 32 KiB and reads 64 KiB, so a real output chunk sits an
/// order of magnitude under this. The headroom is for input: a paste is one write
/// and people paste large files. Past this the caller must split — [`encode_input`]
/// says so with an error rather than truncating, because a silently shortened
/// paste is indistinguishable from a paste that worked.
///
/// Public because splitting is the caller's job and a caller cannot split at a
/// bound it has to guess.
pub const MAX_FRAME_BYTES: usize = 4 * 1024 * 1024;

/// Longest metadata blob in one frame.
///
/// Metadata is bounded in practice by the OSC payload cap of 64 KiB times the
/// handful of sequences that can land inside one 6 ms flush. A megabyte allows a
/// burst of clipboard writes without letting a corrupt length become a wait for
/// bytes that will never arrive.
const MAX_META_BYTES: usize = 1024 * 1024;

/// Longest pane identifier accepted.
///
/// A minted `PaneId` is 37 bytes (`pane_` and a simple UUID). Ids adopted from
/// elsewhere are longer, but nothing legitimate approaches this.
const MAX_PANE_ID_BYTES: usize = 256;

/// Compact the read buffer once this many consumed bytes sit in front of it.
///
/// A cursor rather than a `drain` per message, because the common case is many
/// small frames and moving the tail each time is quadratic. 64 KiB matches one PTY
/// read, so the copy happens about once per read's worth of traffic.
const COMPACT_THRESHOLD: usize = 64 * 1024;

/// `alternate_screen` was set at the end of this chunk.
const FLAG_ALTERNATE_SCREEN: u8 = 0b0000_0001;
/// The pane asked to be told about colour-scheme changes (DEC 2031).
const FLAG_COLOR_SCHEME_UPDATES: u8 = 0b0000_0010;
/// Bits with no meaning in this version. Set means the peer is speaking a
/// protocol this build does not know, which is refused rather than ignored.
const FLAG_KNOWN: u8 = FLAG_ALTERNATE_SCREEN | FLAG_COLOR_SCHEME_UPDATES;

/// Where the pane id starts: one kind byte and its four-byte length.
const PANE_AT: usize = 1 + 4;

/// Fixed part of a frame header: kind, pane length, flags, meta length, byte
/// length. The pane id sits between the first two and is counted separately.
const HEADER_FIXED: usize = PANE_AT + 1 + 4 + 4;

/// Everything that is not terminal bytes.
///
/// Internally tagged so every variant serialises as an object and therefore
/// begins with `{`, which is what tells the decoder this is a control message and
/// not a frame.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "control", rename_all = "snake_case")]
pub enum ControlMessage {
    /// First message in each direction on a new connection.
    ///
    /// Sent by both sides rather than only the client, so an app talking to a
    /// daemon left behind by an older build learns the mismatch from the daemon's
    /// own answer instead of inferring it from frames it cannot read.
    Hello { protocol: u32 },
    /// Open a pane. The daemon owns the PTY; the client never sees the fd.
    Spawn { config: SpawnConfig },
    /// Subscribe to a pane that already exists, after a reload or a crash.
    ///
    /// `size` is the columns and rows the replay will be drawn at, and the pane is resized
    /// to it first. In the request rather than in a [`ControlMessage::Resize`] after it,
    /// because a screen is laid out for one size: sent for another, the cursor lands on
    /// the wrong row and the pane's next output is drawn over its history. `None` leaves
    /// the pane at the size it has.
    Attach {
        pane_id: PaneId,
        size: Option<(u16, u16)>,
    },
    /// The window changed size. Carried as a control message rather than in-band,
    /// because it is an ioctl on the master and not part of the byte stream.
    Resize {
        pane_id: PaneId,
        cols: u16,
        rows: u16,
    },
    /// Make a pane's program wait, or let it go on, because this client has more of its output
    /// than it has drawn (#1073). Lasts one [`LEASE`](crate::hold::LEASE) unless it is sent again.
    ///
    /// Sent only to a daemon whose [`PaneStatus::holds`] says it takes it: one from before it
    /// cannot read it and would hang up. Never acknowledged, and for a pane that has gone ignored.
    Hold { pane_id: PaneId, on: bool },
    /// Terminate the child and forget the pane.
    Close { pane_id: PaneId },
    /// Ask what panes the daemon owns.
    List,
    /// The answer to [`ControlMessage::List`].
    Panes { panes: Vec<PaneStatus> },
    /// The child exited. `exit_code` is `None` when it could not be determined —
    /// a killed process has no exit status of its own.
    Exited {
        pane_id: PaneId,
        exit_code: Option<i32>,
    },
    /// The pane started, or stopped, reading input it does not echo.
    ///
    /// A control message rather than a bit on each output frame, and the reason is
    /// the same one [`ControlMessage::Replayed`] gives: the claim is about a moment,
    /// said once, and it is not a fact about any particular bytes. The daemon's own
    /// watcher reads it off the master's termios — see `PtyEvent::SecureInput` — and
    /// a pane whose fd lives in the daemon process is one this side could not read
    /// for itself, which is why it travels here at all.
    ///
    /// Sent to every subscriber on the transition. A client that attaches while a pane is
    /// holding one learns it from the answer, as [`PaneStatus::secure_input`]: the state
    /// decides whether that client may persist the pane's screen or fan its keystrokes
    /// out, so it cannot arrive after the pane is writable.
    SecureInput { pane_id: PaneId, active: bool },
    /// Where a pane's replay ends: everything sent for that pane before this is
    /// the pane as it was, and everything after it is live.
    ///
    /// The first bytes after it can be the start of an escape sequence, or of a character,
    /// that the pane had half written at the attach. They were written before it, and are
    /// sent after it because the rest of them is still to come, and a window that acts only
    /// on live output has to be given both halves of it.
    ///
    /// Sent once per [`ControlMessage::Attach`] that subscribes to a live pane,
    /// after the answer and before any live frame, so a client never has to guess
    /// which of the two it is looking at. An attach that finds a pane already
    /// finished gets [`ControlMessage::Exited`] and no boundary, because there is
    /// no live stream for one to separate a replay from.
    ///
    /// A control message rather than a bit on each frame, for two reasons. A flag
    /// would have to be carried on [`PtyChunk`], which is the in-process type the
    /// pump produces and no place for a wire concern. And the claim is about a
    /// boundary — one thing, said once, rather than the same thing repeated on
    /// every frame either side of it.
    Replayed {
        pane_id: PaneId,
        /// Bytes sent for the replay before this message.
        bytes: u64,
        /// Why the replay is less than everything the pane has written, if it is.
        ///
        /// `None` is a claim and not a default: it says the daemon knows of nothing it
        /// left out. Anything shorter has to say what is missing and why, because
        /// "some output is gone" with no reason leaves a reader unable to tell a
        /// bounded buffer from a defect.
        missing: Option<String>,
        /// Whether the replay leaves the terminal on the alternate screen.
        ///
        /// Says which screen is on display and not who is drawing it: a program can end
        /// without leaving the alternate one, and the daemon would not know.
        alternate_screen: bool,
        /// The columns and rows the replay is laid out for, which are the ones the pane had
        /// as it was made. Not the ones asked for if the pane would not take those.
        size: (u16, u16),
    },
    /// The daemon declined, and this is why.
    ///
    /// A reason is not optional. "Refused" with no explanation leaves a user
    /// looking at a pane that did not open and no way to find out what to do.
    ///
    /// `about` is the request being refused, and `None` is a claim rather than a
    /// default: the refusal is about the connection itself (version skew, a client
    /// that fell behind, a message the daemon does not accept) and ends or answers
    /// whatever is in flight. Three requests are never acknowledged when they work,
    /// resize, close and input, so their refusals arrive when no call is waiting for
    /// them, or when a different one is. Without the name, the first refusal to
    /// arrive was the answer to whichever call happened to be waiting.
    Refused {
        reason: String,
        /// Left off the wire when `None`, so the refusal that explains version skew
        /// reads the same to every release that could receive it.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        about: Option<Request>,
    },
}

/// A request a daemon can refuse, as [`ControlMessage::Refused`] names it.
///
/// The request and its pane, and nothing else of it: a client matches a refusal to
/// the one call it has in flight, and a client has at most one per pane.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "request", rename_all = "snake_case")]
pub enum Request {
    Spawn { pane_id: PaneId },
    Attach { pane_id: PaneId },
    Resize { pane_id: PaneId },
    Close { pane_id: PaneId },
    Input { pane_id: PaneId },
}

impl Request {
    /// What a refusal of `message` would name, or `None` for a message no refusal
    /// names: a hello and a list are refused only by a refusal about the connection.
    pub fn of(message: &ControlMessage) -> Option<Self> {
        match message {
            ControlMessage::Spawn { config } => Some(Self::Spawn {
                pane_id: config.pane_id.clone(),
            }),
            ControlMessage::Attach { pane_id, .. } => Some(Self::Attach {
                pane_id: pane_id.clone(),
            }),
            ControlMessage::Resize { pane_id, .. } => Some(Self::Resize {
                pane_id: pane_id.clone(),
            }),
            ControlMessage::Close { pane_id } => Some(Self::Close {
                pane_id: pane_id.clone(),
            }),
            _ => None,
        }
    }
}

/// What to launch, over the wire.
///
/// A mirror of [`PtyConfig`] rather than a serde derive on it: `terminal-core`'s
/// in-process types stay free of wire concerns, so a field can be added here for
/// the daemon without changing what the in-process path accepts, and vice versa.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SpawnConfig {
    pub pane_id: PaneId,
    pub program: String,
    pub args: Vec<String>,
    pub cwd: Option<String>,
    /// Extra environment for the child, in order.
    ///
    /// A list of pairs rather than a map, because order is meaningful when a key
    /// repeats and a map would silently keep one of them. Empty values survive the
    /// round trip unchanged — an empty variable is an empty value, not an absent
    /// one, and JSON keeps that distinction where a shell-style flattening would
    /// not.
    pub env: Vec<(String, String)>,
    pub cols: u16,
    pub rows: u16,
    pub term: String,
    /// Where the daemon leaves the secret the shell signs its marks with. The secret itself
    /// is made there and never crosses the socket.
    pub mark_key_dir: Option<PathBuf>,
    /// [`PtyConfig::graphemes`]. Left off the wire when it is not asked for. A daemon from
    /// before it existed ignores it, and then writes no mode for the window to follow, so the
    /// two still measure alike and the protocol needs no step.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub graphemes: bool,
}

impl From<&PtyConfig> for SpawnConfig {
    fn from(config: &PtyConfig) -> Self {
        Self {
            pane_id: config.pane_id.clone(),
            program: config.program.clone(),
            args: config.args.clone(),
            cwd: config.cwd.clone(),
            env: config.env.clone(),
            cols: config.cols,
            rows: config.rows,
            term: config.term.clone(),
            mark_key_dir: config.mark_key_dir.clone(),
            graphemes: config.graphemes,
        }
    }
}

impl From<SpawnConfig> for PtyConfig {
    fn from(config: SpawnConfig) -> Self {
        Self {
            pane_id: config.pane_id,
            program: config.program,
            args: config.args,
            cwd: config.cwd,
            env: config.env,
            cols: config.cols,
            rows: config.rows,
            term: config.term,
            mark_key_dir: config.mark_key_dir,
            graphemes: config.graphemes,
        }
    }
}

/// One pane the daemon owns.
///
/// Deliberately thin. Everything here is something the daemon observes directly;
/// a field it would have to infer does not belong on a list a client will believe.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PaneStatus {
    pub pane_id: PaneId,
    /// Whether the child is still running, as of the moment the list was built.
    pub alive: bool,
    /// The pane's child, read by the daemon from the kernel when it spawned it, or `None` for
    /// a pane it holds only the exit of, or whose child it could not read (protocol 6).
    pub child: Option<ChildProcess>,
    /// Whether the pane is reading input it does not echo. Everything said about it
    /// later, in [`ControlMessage::SecureInput`], follows this answer.
    pub secure_input: bool,
    /// The columns and rows the pane has, which are the ones whoever asked last gave it (#1031).
    /// `None` for a finished pane, and from a daemon that does not say. An older client ignores
    /// this and the next, and an absent one is read as "not known", so the protocol needs no step.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size: Option<(u16, u16)>,
    /// How many connections are being sent this pane's output, the one this answers included if
    /// it is one of them. `None` as for `size`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub watchers: Option<u32>,
    /// Whether this daemon takes [`ControlMessage::Hold`]. Absent from one that does not, and
    /// ignored by an older client, so the protocol needs no step and no live pane has to end.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub holds: bool,
}

/// The name of a control message, for a refusal or an error that has to say which
/// one it is about.
pub fn control_name(control: &ControlMessage) -> &'static str {
    match control {
        ControlMessage::Hello { .. } => "hello",
        ControlMessage::Spawn { .. } => "spawn",
        ControlMessage::Attach { .. } => "attach",
        ControlMessage::Resize { .. } => "resize",
        ControlMessage::Hold { .. } => "hold",
        ControlMessage::Close { .. } => "close",
        ControlMessage::List => "list",
        ControlMessage::Panes { .. } => "panes",
        ControlMessage::Exited { .. } => "exited",
        ControlMessage::SecureInput { .. } => "secure_input",
        ControlMessage::Replayed { .. } => "replayed",
        ControlMessage::Refused { .. } => "refused",
    }
}

/// One decoded message.
///
/// No `PartialEq`: [`PtyChunk`] has none, deliberately — comparing two chunks
/// whole would say nothing useful about whether their offsets still line up with
/// their bytes, which is the only equality that matters here.
#[derive(Debug, Clone)]
pub enum Message {
    Control(ControlMessage),
    /// Output, exactly as the daemon's assembler produced it.
    Chunk(PtyChunk),
    /// Bytes to write to a pane, exactly as the user typed or pasted them.
    Input {
        pane_id: PaneId,
        bytes: Vec<u8>,
    },
}

#[derive(Debug, thiserror::Error)]
pub enum ProtocolError {
    #[error("a control message reached {bytes} bytes with no end; the limit is {limit}")]
    ControlTooLarge { bytes: usize, limit: usize },
    #[error("could not read a control message: {0}")]
    Control(serde_json::Error),
    #[error("could not read a frame's metadata: {0}")]
    Meta(serde_json::Error),
    #[error("a message began with byte {0:#04x}, which is neither a frame nor a control message")]
    UnknownKind(u8),
    #[error("a frame claimed a {claimed}-byte {field}; the limit is {limit}")]
    TooLarge {
        field: &'static str,
        claimed: u64,
        limit: usize,
    },
    #[error("a frame carried a pane id that is not UTF-8")]
    PaneIdNotUtf8,
    #[error("a frame set flag bits {0:#010b}, which this build does not know")]
    UnknownFlags(u8),
    #[error("an input frame carried metadata, which only output frames may")]
    InputFrameCarriedMetadata,
    #[error("a frame's metadata pointed at offset {offset} of {len} bytes")]
    OffsetOutOfRange { offset: usize, len: usize },
}

/// The non-byte half of a [`PtyChunk`], as JSON.
///
/// Written only when there is something to say. The overwhelmingly common chunk
/// is plain output with no markers, no mode changes and no queries, and it crosses
/// the socket with `meta_len` of zero and no JSON encoded or parsed at all.
#[derive(Debug, Default, Serialize, Deserialize)]
struct ChunkMeta {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    signals: Vec<WireSignal>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    mode_changes: Vec<ModeChange>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    queries: Vec<TerminalQuery>,
    /// Absent means [`PendingMarker::None`], which is why a chunk that ends
    /// cleanly needs no metadata at all.
    #[serde(default, skip_serializing_if = "is_no_pending_marker")]
    pending_marker: PendingMarker,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    signed_marks: Vec<String>,
}

fn is_no_pending_marker(marker: &PendingMarker) -> bool {
    matches!(marker, PendingMarker::None)
}

impl ChunkMeta {
    /// Whether this chunk has anything to say beyond its bytes.
    fn is_empty(&self) -> bool {
        self.signals.is_empty()
            && self.mode_changes.is_empty()
            && self.queries.is_empty()
            && is_no_pending_marker(&self.pending_marker)
            && self.signed_marks.is_empty()
    }
}

/// [`PositionedSignal`] on the wire.
///
/// A separate type because `PositionedSignal` is an in-process shape and deriving
/// serde on it would put the wire format's stability in `pty.rs`, where nothing
/// else answers to it.
#[derive(Debug, Serialize, Deserialize)]
struct WireSignal {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    start: Option<usize>,
    end: usize,
    signal: ShellSignal,
}

/// Serialise a control message as one line, appended to `out`.
///
/// Fails rather than writes when the result would exceed the line bound, so an
/// oversized `Spawn` is a visible error at the sender instead of a connection the
/// far end drops without explanation.
pub fn encode_control(message: &ControlMessage, out: &mut Vec<u8>) -> Result<(), ProtocolError> {
    let line = serde_json::to_vec(message).map_err(ProtocolError::Control)?;
    // The terminator counts towards the bound the decoder enforces, so it counts
    // here too; otherwise a message exactly at the limit would encode and then be
    // refused on arrival.
    if line.len() + 1 > MAX_CONTROL_BYTES {
        return Err(ProtocolError::ControlTooLarge {
            bytes: line.len() + 1,
            limit: MAX_CONTROL_BYTES,
        });
    }
    out.extend_from_slice(&line);
    out.push(b'\n');
    Ok(())
}

/// Serialise one whole chunk as exactly one frame, appended to `out`.
///
/// `out` is the caller's buffer rather than a fresh `Vec` because this runs on
/// every flush of every pane; reusing one buffer is the difference between an
/// allocation per 6 ms per pane and none.
pub fn encode_chunk(chunk: &PtyChunk, out: &mut Vec<u8>) -> Result<(), ProtocolError> {
    let meta = ChunkMeta {
        signals: chunk
            .signals
            .iter()
            .map(|signal| WireSignal {
                start: signal.start,
                end: signal.end,
                signal: signal.signal.clone(),
            })
            .collect(),
        mode_changes: chunk.mode_changes.clone(),
        queries: chunk.queries.clone(),
        pending_marker: chunk.pending_marker,
        signed_marks: chunk.signed_marks.clone(),
    };

    let meta_bytes = if meta.is_empty() {
        Vec::new()
    } else {
        serde_json::to_vec(&meta).map_err(ProtocolError::Meta)?
    };

    let mut flags = 0u8;
    if chunk.alternate_screen {
        flags |= FLAG_ALTERNATE_SCREEN;
    }
    if chunk.color_scheme_updates {
        flags |= FLAG_COLOR_SCHEME_UPDATES;
    }

    write_frame(
        KIND_OUTPUT,
        &chunk.pane_id,
        flags,
        &meta_bytes,
        &chunk.bytes,
        out,
    )
}

/// Serialise bytes bound for a pane's input as one frame, appended to `out`.
pub fn encode_input(
    pane_id: &PaneId,
    bytes: &[u8],
    out: &mut Vec<u8>,
) -> Result<(), ProtocolError> {
    write_frame(KIND_INPUT, pane_id, 0, &[], bytes, out)
}

fn write_frame(
    kind: u8,
    pane_id: &PaneId,
    flags: u8,
    meta: &[u8],
    bytes: &[u8],
    out: &mut Vec<u8>,
) -> Result<(), ProtocolError> {
    let pane = pane_id.as_str().as_bytes();
    check_size("pane id", pane.len(), MAX_PANE_ID_BYTES)?;
    check_size("metadata blob", meta.len(), MAX_META_BYTES)?;
    check_size("payload", bytes.len(), MAX_FRAME_BYTES)?;

    out.reserve(HEADER_FIXED + pane.len() + meta.len() + bytes.len());
    out.push(kind);
    out.extend_from_slice(&(pane.len() as u32).to_le_bytes());
    out.extend_from_slice(pane);
    out.push(flags);
    out.extend_from_slice(&(meta.len() as u32).to_le_bytes());
    out.extend_from_slice(&(bytes.len() as u32).to_le_bytes());
    out.extend_from_slice(meta);
    // Verbatim, and the last thing written: this is the whole point of the frame.
    out.extend_from_slice(bytes);
    Ok(())
}

fn check_size(field: &'static str, len: usize, limit: usize) -> Result<(), ProtocolError> {
    if len > limit {
        return Err(ProtocolError::TooLarge {
            field,
            claimed: len as u64,
            limit,
        });
    }
    Ok(())
}

/// Reassembles messages from a stream that arrives in arbitrary pieces.
///
/// A socket read returns whatever has arrived, which is routinely half a header
/// or two frames and a fragment. Feed every read; take every message that has
/// completed. `Ok(None)` means "not yet", and is the only answer for a partial
/// message — a decoder that reported an error for a short read would turn every
/// busy moment into a dropped connection.
pub struct Decoder {
    buf: Vec<u8>,
    /// How much of `buf` has already been handed out.
    cursor: usize,
}

impl Default for Decoder {
    fn default() -> Self {
        Self::new()
    }
}

impl Decoder {
    pub fn new() -> Self {
        Self {
            buf: Vec::new(),
            cursor: 0,
        }
    }

    /// Add one read's worth of bytes.
    ///
    /// This is the only thing that grows the buffer, and it grows by exactly what
    /// arrived — never by a length a peer claimed. That is what makes an
    /// implausible length field a refusal rather than an allocation.
    pub fn feed(&mut self, data: &[u8]) {
        self.buf.extend_from_slice(data);
    }

    /// Bytes received and not yet decoded.
    pub fn buffered(&self) -> usize {
        self.buf.len() - self.cursor
    }

    /// The next complete message, or `Ok(None)` if more bytes are needed.
    pub fn next_message(&mut self) -> Result<Option<Message>, ProtocolError> {
        let Some(&first) = self.buf.get(self.cursor) else {
            return Ok(None);
        };

        let decoded = match first {
            CONTROL_START => self.decode_control()?,
            KIND_OUTPUT | KIND_INPUT => self.decode_frame(first)?,
            // Not resynchronised. Everything after a byte that cannot start a
            // message is at an unknown offset, and a decoder that guesses where
            // the stream picks up again will eventually deliver a fragment of one
            // frame as the whole of another.
            other => return Err(ProtocolError::UnknownKind(other)),
        };

        if decoded.is_some() {
            self.compact();
        }
        Ok(decoded)
    }

    fn decode_control(&mut self) -> Result<Option<Message>, ProtocolError> {
        let Some(available) = self.buf.get(self.cursor..) else {
            return Ok(None);
        };
        // Bounded search rather than a scan of everything buffered: a peer writing
        // a line with no terminator must not be able to make this walk a growing
        // buffer once per read.
        let horizon = available.len().min(MAX_CONTROL_BYTES);
        let Some(line_end) = available
            .get(..horizon)
            .and_then(|window| window.iter().position(|byte| *byte == b'\n'))
        else {
            if available.len() >= MAX_CONTROL_BYTES {
                return Err(ProtocolError::ControlTooLarge {
                    bytes: available.len(),
                    limit: MAX_CONTROL_BYTES,
                });
            }
            return Ok(None);
        };

        let Some(line) = available.get(..line_end) else {
            return Ok(None);
        };
        let message: ControlMessage =
            serde_json::from_slice(line).map_err(ProtocolError::Control)?;
        self.cursor += line_end + 1;
        Ok(Some(Message::Control(message)))
    }

    fn decode_frame(&mut self, kind: u8) -> Result<Option<Message>, ProtocolError> {
        let Some(available) = self.buf.get(self.cursor..) else {
            return Ok(None);
        };

        // Every length is checked against its bound before its bytes are waited
        // for, so a frame claiming four gigabytes is refused now rather than after
        // four gigabytes have been buffered.
        let Some(pane_len) = read_u32(available, 1) else {
            return Ok(None);
        };
        let pane_len = bounded("pane id", pane_len, MAX_PANE_ID_BYTES)?;

        let flags_at = PANE_AT + pane_len;
        let Some(&flags) = available.get(flags_at) else {
            return Ok(None);
        };
        let Some(meta_len) = read_u32(available, flags_at + 1) else {
            return Ok(None);
        };
        let meta_len = bounded("metadata blob", meta_len, MAX_META_BYTES)?;
        let Some(bytes_len) = read_u32(available, flags_at + 5) else {
            return Ok(None);
        };
        let bytes_len = bounded("payload", bytes_len, MAX_FRAME_BYTES)?;

        let header_len = HEADER_FIXED + pane_len;
        let total = header_len + meta_len + bytes_len;
        if available.len() < total {
            return Ok(None);
        }

        let (Some(pane_raw), Some(meta_raw), Some(payload)) = (
            available.get(PANE_AT..PANE_AT + pane_len),
            available.get(header_len..header_len + meta_len),
            available.get(header_len + meta_len..total),
        ) else {
            return Ok(None);
        };
        let pane_id =
            PaneId::from(std::str::from_utf8(pane_raw).map_err(|_| ProtocolError::PaneIdNotUtf8)?);

        let message = if kind == KIND_INPUT {
            // An input frame has no metadata and no flags to set. One that carries
            // either is not a frame this build wrote, and reading it as if it were
            // would mean deciding what the extra fields meant.
            if meta_len != 0 {
                return Err(ProtocolError::InputFrameCarriedMetadata);
            }
            if flags != 0 {
                return Err(ProtocolError::UnknownFlags(flags));
            }
            Message::Input {
                pane_id,
                bytes: payload.to_vec(),
            }
        } else {
            if flags & !FLAG_KNOWN != 0 {
                return Err(ProtocolError::UnknownFlags(flags & !FLAG_KNOWN));
            }
            let meta: ChunkMeta = if meta_len == 0 {
                ChunkMeta::default()
            } else {
                serde_json::from_slice(meta_raw).map_err(ProtocolError::Meta)?
            };
            let bytes = payload.to_vec();
            check_offsets(&meta, bytes.len())?;
            Message::Chunk(PtyChunk {
                pane_id,
                bytes,
                signals: meta
                    .signals
                    .into_iter()
                    .map(|wire| PositionedSignal {
                        start: wire.start,
                        end: wire.end,
                        signal: wire.signal,
                    })
                    .collect(),
                pending_marker: meta.pending_marker,
                mode_changes: meta.mode_changes,
                queries: meta.queries,
                color_scheme_updates: flags & FLAG_COLOR_SCHEME_UPDATES != 0,
                alternate_screen: flags & FLAG_ALTERNATE_SCREEN != 0,
                signed_marks: meta.signed_marks,
            })
        };

        self.cursor += total;
        Ok(Some(message))
    }

    /// Drop what has been handed out, once enough has accumulated to be worth the
    /// copy.
    fn compact(&mut self) {
        if self.cursor == self.buf.len() {
            self.buf.clear();
            self.cursor = 0;
        } else if self.cursor >= COMPACT_THRESHOLD {
            self.buf.drain(..self.cursor);
            self.cursor = 0;
        }
    }
}

/// Every offset a consumer will index `bytes` with, checked once here.
///
/// `block-engine` slices chunk bytes at these offsets to cut Blocks. A release
/// build has `panic = "abort"`, so an offset past the end would end the whole
/// window rather than one pane — and the offsets arrive from a socket, which
/// makes checking them the decoder's job and not the consumer's.
fn check_offsets(meta: &ChunkMeta, len: usize) -> Result<(), ProtocolError> {
    let out_of_range = |offset: usize| ProtocolError::OffsetOutOfRange { offset, len };

    for signal in &meta.signals {
        if signal.end > len {
            return Err(out_of_range(signal.end));
        }
        if let Some(start) = signal.start {
            if start > signal.end {
                return Err(out_of_range(start));
            }
        }
    }
    for change in &meta.mode_changes {
        if change.end_offset > len {
            return Err(out_of_range(change.end_offset));
        }
    }
    for query in &meta.queries {
        let TerminalQuery::ColorScheme { end_offset } = query;
        if *end_offset > len {
            return Err(out_of_range(*end_offset));
        }
    }
    if let PendingMarker::StartedAt(offset) = meta.pending_marker {
        if offset > len {
            return Err(out_of_range(offset));
        }
    }
    Ok(())
}

fn read_u32(bytes: &[u8], at: usize) -> Option<u32> {
    let raw: [u8; 4] = bytes.get(at..at + 4)?.try_into().ok()?;
    Some(u32::from_le_bytes(raw))
}

/// Check a wire length against its bound before it is used for anything.
fn bounded(field: &'static str, claimed: u32, limit: usize) -> Result<usize, ProtocolError> {
    if u64::from(claimed) > limit as u64 {
        return Err(ProtocolError::TooLarge {
            field,
            claimed: u64::from(claimed),
            limit,
        });
    }
    Ok(claimed as usize)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_plain_chunk_carries_no_json_at_all() {
        let chunk = PtyChunk::plain(PaneId::from("pane_hot"), b"just output".to_vec());
        let mut wire = Vec::new();
        encode_chunk(&chunk, &mut wire).expect("a plain chunk encodes");

        // The claim this protocol makes about the hot path: no metadata blob, so
        // no JSON is written on the byte path and none is parsed on arrival.
        let meta_len_at = PANE_AT + "pane_hot".len() + 1;
        assert_eq!(read_u32(&wire, meta_len_at), Some(0));
    }

    #[test]
    fn a_control_line_is_one_json_object_and_a_newline() {
        let mut wire = Vec::new();
        encode_control(&ControlMessage::List, &mut wire).expect("List encodes");
        assert_eq!(wire.first(), Some(&CONTROL_START));
        assert_eq!(wire.last(), Some(&b'\n'));
        // Exactly one terminator: an embedded newline would split one message into
        // two unreadable halves.
        assert_eq!(wire.iter().filter(|byte| **byte == b'\n').count(), 1);
    }
}
