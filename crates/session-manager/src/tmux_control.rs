//! tmux control mode (`tmux -C`).
//!
//! The one deliberate exception to this crate's "attach, do not reimplement" rule,
//! and a narrow one: Tervin still runs the user's own `tmux` binary — their config,
//! their keybindings, their server — but speaks the control-mode protocol to it over
//! pipes instead of rendering its screen into a single pane. That is what lets a
//! tmux window become a Tervin tab and a tmux pane a Tervin split. The protocol is
//! implemented; the multiplexer is not.
//!
//! What it covers, and what it does not, is stated once in [`capability_for`]
//! and shown to the user verbatim — see the honesty rule. The wire format was
//! established against a real tmux 3.7c rather than from documentation: octal
//! escaping in `%output` covers bytes below 0x20 and the backslash itself, and
//! everything else — including raw non-UTF-8 bytes — passes through untouched, which
//! is why this module reads the stream as bytes and never as `String` lines.
//! `tests/tmux_control.rs` drives that binary over a private socket and is where
//! every claim in this paragraph is re-observed.

use std::borrow::Cow;
use std::collections::VecDeque;
use std::ffi::{OsStr, OsString};
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Condvar, Mutex, PoisonError};
use std::time::Duration;

use tervin_core::binaries::Located;
use tervin_core::requests::{asked, Feature, To};
use tervin_core::CapabilityLevel;

use crate::tmux_layout::Layout;

/// The longest line read from the stream, its newline counted. The longest a real tmux sends is one captured row,
/// and tmux makes no window wider than 10,000 columns: at 72 bytes a cell, a full colour change
/// and a character of several code points in every one, that is 700 KB. `%output` carries at
/// most a few KB a line, four times over once escaped. Past this it is not tmux talking, and a
/// host could otherwise fill this machine's memory with one line (#934).
const LINE_LIMIT: usize = 1024 * 1024;

/// The longest reply held. The largest Tervin asks for is a replay of 100,000 rows, the most
/// scrollback a window here can keep; at 1,340 bytes a row, a 200-column line that changes
/// 24-bit colour every four columns, that is 128 MiB. A history painted heavier than that in
/// every row does not fit, and its connection ends each time. Only one reply is ever open, so
/// this is per connection.
const REPLY_LIMIT: usize = 128 * 1024 * 1024;

/// The most windows or panes one listing may name.
const MAX_LISTED: usize = 10_000;

/// How much of the client's stderr is kept: enough for `ssh`'s banner and the sentence saying
/// why it failed.
const STDERR_LIMIT: u64 = 64 * 1024;

/// How long an attach may take before it is reported as a failure.
///
/// An attach is one round trip to a local socket and the reply arrives in
/// milliseconds; the only thing this bound covers is a wedged server, and ten seconds
/// is long enough that a machine under real load does not produce a false "could not
/// attach" while short enough that a test against a hung server fails instead of
/// hanging the suite.
const ATTACH_TIMEOUT: Duration = Duration::from_secs(10);

/// How long a command waits for its reply, for the same reasons as [`ATTACH_TIMEOUT`].
/// A dead connection is not what this covers — EOF fails every pending command
/// immediately — only a server that has stopped answering without hanging up.
const COMMAND_TIMEOUT: Duration = Duration::from_secs(10);

/// Most control text that may wait for tmux when more input is added to it. A client that stopped
/// reading costs this much memory and no more. The same number as a PTY's queue, which here is
/// about 5 MB typed, since each byte is three characters. As there, one larger paste is still
/// taken when nothing waits.
const MAX_QUEUED_INPUT: usize = 16 * 1024 * 1024;

/// Most control text that is not input that may wait: sizes, questions, a detach. Counted
/// apart from input, so that neither refuses the other. A line is some fifty bytes and
/// a layout a few thousand, so a client that reads at all never has this much waiting.
const MAX_QUEUED_COMMANDS: usize = 1024 * 1024;

/// How long a detach waits for tmux to answer before the client is stopped instead. A host over a
/// slow network answers within a second or two, and stopping it early costs only input not yet sent.
const DETACH_WAIT: Duration = Duration::from_secs(5);

/// Bytes of input per `send-keys` command.
///
/// Each byte costs three characters on the control line (`68 `), so this keeps a large
/// paste from becoming one enormous line through tmux's command parser while costing
/// at most one extra command per 128 bytes. Keystrokes — the common case — always fit
/// in one.
const SEND_KEYS_CHUNK: usize = 128;

/// What the control-mode stream said, one line at a time.
///
/// `Unclassified` is the honesty rule applied to a protocol: tmux emits more
/// notification kinds than this handles (`%window-pane-changed`,
/// `%subscription-changed`, …), and a line this module cannot classify is carried
/// whole rather than dropped, so the caller can at least log that something was said.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Notification {
    /// Bytes a pane wrote, already decoded from tmux's octal escaping.
    Output {
        pane: String,
        bytes: Vec<u8>,
    },
    WindowAdd {
        window: String,
    },
    /// The window is gone — tmux watched its panes end and said so. This is an
    /// observation, unlike [`Notification::Exit`], which says only that *this client*
    /// stopped seeing the session.
    WindowClose {
        window: String,
    },
    WindowRenamed {
        window: String,
        name: String,
    },
    /// The window's layout string changed. A caller asks for it again ([`ARRANGED_COMMAND`])
    /// rather than read this one, which can be older than the answer to a question already sent.
    LayoutChange {
        window: String,
        layout: String,
    },
    SessionChanged {
        session: String,
        name: String,
    },
    /// Something [`Notification::LayoutChange`] does not tell: a window's place, or who else is
    /// attached. The line is kept whole; what it means is asked for again.
    Rearranged {
        line: String,
    },
    /// The control-mode client is ending. Says nothing about any process inside the
    /// session — they keep running under the server — which is why the app maps this
    /// onto the supervisor-lost pattern rather than onto an exit.
    Exit {
        reason: Option<String>,
    },
    Unclassified {
        line: String,
    },
}

/// One command's reply, body kept as bytes.
///
/// Bytes rather than `String` because a `capture-pane` body is pane content: raw
/// escape sequences and, for a pane holding non-UTF-8 output, raw bytes a lossy
/// conversion would rewrite into U+FFFD — three different bytes than the pane holds.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Reply {
    pub number: u64,
    /// Body lines joined with `\n`, exactly as tmux sent them.
    pub body: Vec<u8>,
    /// Whether the envelope closed with `%error` rather than `%end`.
    pub error: bool,
    /// Whether it answers a line this client wrote. A command a hook runs answers here too, as does
    /// the attach itself.
    pub asked: bool,
}

impl Reply {
    /// The body for callers that expect text, lossily.
    pub fn text(&self) -> Cow<'_, str> {
        String::from_utf8_lossy(&self.body)
    }
}

/// What one parsed line is.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Parsed {
    Reply(Reply),
    Notification(Notification),
}

#[derive(Debug, thiserror::Error)]
pub enum ControlError {
    #[error("could not start tmux in control mode: {0}")]
    Spawn(String),
    /// tmux answered `%error`. The body is tmux's own sentence.
    #[error("tmux refused: {0}")]
    Refused(String),
    /// The control-mode connection is over — `%exit`, EOF, or the child died.
    #[error("tmux control mode ended: {0}")]
    Ended(String),
    /// No reply within [`COMMAND_TIMEOUT`]; the server stopped answering without
    /// hanging up, so nothing more precise was observed.
    #[error("tmux did not answer within {}s", COMMAND_TIMEOUT.as_secs())]
    TimedOut,
    /// None of it was sent, and none will be: too much waits already, or its time ran out while
    /// it waited here.
    #[error("tmux has not taken what Tervin sent it before, so this was not sent")]
    NotSent,
    #[error(transparent)]
    Io(#[from] std::io::Error),
}

/// Decode `%output` data: `\ooo` (exactly three octal digits) is a byte, and
/// everything else — including raw high bytes — is itself.
///
/// This is the line a hostile stream is handled on. A backslash that does not open a
/// three-digit octal escape is not something tmux 3.7c emits, so it is kept literally
/// rather than guessed at: dropping it would silently eat pane content, and treating
/// `\9` as an escape would invent bytes the pane never wrote. Three digits can reach
/// `\777`; anything above 0o377 is not a byte and is likewise kept literally.
pub fn decode_output(data: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(data.len());
    let mut i = 0;
    while i < data.len() {
        let b = data[i];
        if b != b'\\' {
            out.push(b);
            i += 1;
            continue;
        }
        let digits = data.get(i + 1..i + 4);
        let value = digits.and_then(|d| {
            if d.iter().all(|c| (b'0'..=b'7').contains(c)) {
                let v = (u16::from(d[0] - b'0') << 6)
                    | (u16::from(d[1] - b'0') << 3)
                    | u16::from(d[2] - b'0');
                u8::try_from(v).ok()
            } else {
                None
            }
        });
        match value {
            Some(byte) => {
                out.push(byte);
                i += 4;
            }
            None => {
                out.push(b'\\');
                i += 1;
            }
        }
    }
    out
}

/// The stateful line parser: `%begin`/`%end`/`%error` envelopes and notifications.
#[derive(Debug, Default)]
pub struct Parser {
    /// The open envelope, when inside one: its number, [`Reply::asked`] and the body so far, each
    /// line with its `\n`. One buffer and not a list of lines, so an empty line costs a byte and
    /// [`REPLY_LIMIT`] bounds the memory as well as the text.
    reply: Option<(u64, bool, Vec<u8>)>,
}

impl Parser {
    pub fn new() -> Self {
        Self::default()
    }

    /// Bytes of the open reply held so far.
    fn held(&self) -> usize {
        self.reply.as_ref().map_or(0, |(_, _, body)| body.len())
    }

    /// Feed one line, without its trailing newline.
    pub fn feed(&mut self, line: &[u8]) -> Option<Parsed> {
        if let Some((number, asked, mut body)) = self.reply.take() {
            // Inside an envelope only the matching `%end`/`%error` closes it; every
            // other line is body. Matching on the command number is what keeps a
            // captured pane that happens to contain the text `%end` from truncating
            // the reply it appears inside — an attacker would have to also guess the
            // server's own command counter.
            if let Some(closing) = envelope_close(line, number) {
                body.pop();
                return Some(Parsed::Reply(Reply {
                    number,
                    body,
                    error: closing,
                    asked,
                }));
            }
            body.extend_from_slice(line);
            body.push(b'\n');
            self.reply = Some((number, asked, body));
            return None;
        }

        if let Some(rest) = line.strip_prefix(b"%begin ") {
            // `%begin <timestamp> <number> <flags>`.
            let text = String::from_utf8_lossy(rest);
            let mut words = text.split_whitespace().skip(1);
            let number = words.next().and_then(|n| n.parse().ok()).unwrap_or(0);
            self.reply = Some((number, words.next() != Some("0"), Vec::new()));
            return None;
        }

        // `%output` before the general notification parse, at byte level: its payload
        // may hold raw non-UTF-8 bytes a string conversion would rewrite.
        if let Some(rest) = line.strip_prefix(b"%output ") {
            let space = rest.iter().position(|&b| b == b' ');
            if let Some(space) = space {
                let pane = String::from_utf8_lossy(&rest[..space]).into_owned();
                let bytes = decode_output(&rest[space + 1..]);
                return Some(Parsed::Notification(Notification::Output { pane, bytes }));
            }
        }

        Some(Parsed::Notification(notification(line)))
    }
}

/// Whether `line` closes an envelope numbered `number`; `Some(true)` for `%error`.
fn envelope_close(line: &[u8], number: u64) -> Option<bool> {
    for (prefix, error) in [(&b"%end "[..], false), (&b"%error "[..], true)] {
        if let Some(rest) = line.strip_prefix(prefix) {
            let text = String::from_utf8_lossy(rest);
            if text
                .split_whitespace()
                .nth(1)
                .and_then(|n| n.parse::<u64>().ok())
                == Some(number)
            {
                return Some(error);
            }
        }
    }
    None
}

/// Classify a notification line that is not `%output`.
fn notification(line: &[u8]) -> Notification {
    let text = String::from_utf8_lossy(line).into_owned();
    let mut words = text.splitn(3, ' ');
    let head = words.next().unwrap_or("");
    let first = words.next();
    let rest = words.next();
    match (head, first, rest) {
        ("%window-add", Some(w), _) => Notification::WindowAdd { window: w.into() },
        // Both spellings, because the one a real 3.7c was observed emitting for
        // `kill-window` on the attached session is `%unlinked-window-close` — tmux
        // unlinks the window before it closes it, so at close time it is "unlinked"
        // even to the client watching the session it was killed in. A window this
        // client never mapped is ignored downstream, so hearing about a genuinely
        // unlinked one costs nothing.
        ("%window-close" | "%unlinked-window-close", Some(w), _) => {
            Notification::WindowClose { window: w.into() }
        }
        ("%window-renamed", Some(w), Some(name)) => Notification::WindowRenamed {
            window: w.into(),
            name: name.into(),
        },
        ("%layout-change", Some(w), Some(layout)) => Notification::LayoutChange {
            window: w.into(),
            layout: layout.into(),
        },
        ("%session-changed", Some(s), Some(name)) => Notification::SessionChanged {
            session: s.into(),
            name: name.into(),
        },
        ("%exit", reason, _) => Notification::Exit {
            reason: reason.map(String::from),
        },
        ("%subscription-changed" | "%client-session-changed" | "%client-detached", _, _) => {
            Notification::Rearranged { line: text }
        }
        _ => Notification::Unclassified { line: text },
    }
}

/// A window as `list-windows` reports it.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct Window {
    /// tmux's own id, `@N`. Stable for the window's life, unlike its index.
    pub id: String,
    pub name: String,
    pub active: bool,
}

/// A pane as `list-panes -s` reports it, with the geometry the layout mapping needs.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct PaneRef {
    /// tmux's own id, `%N`. The target every command about this pane names.
    pub id: String,
    pub window: String,
    pub active: bool,
    pub width: u16,
    pub height: u16,
    pub left: u16,
    pub top: u16,
    /// The process tmux started in it, which is another one once the pane was respawned.
    pub pid: String,
    /// Its terminal, on the machine tmux runs on.
    pub tty: String,
    /// The pane's working directory as tmux reports it — an observation of the
    /// server's, not a guess of ours, and current only as of the listing.
    pub path: String,
}

/// A window of a followed session: how its panes stand, and the one that fills it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Arranged {
    pub id: String,
    pub name: String,
    pub active: bool,
    pub zoomed: bool,
    /// `None` where tmux wrote one [`Layout`] does not read.
    pub layout: Option<Layout>,
}

/// Asks for [`Arranged`]. The name is last, being the one field a person writes.
pub const ARRANGED_COMMAND: &str = "list-windows -F '#{window_id} #{window_active} \
    #{window_zoomed_flag} #{window_layout} #{window_name}'";

pub fn arranged(reply: &Reply) -> Result<Vec<Arranged>, ControlError> {
    Ok(listed(reply)?
        .lines()
        .filter_map(|line| {
            let mut fields = line.splitn(5, ' ');
            Some(Arranged {
                id: tmux_id('@', fields.next()?)?,
                active: fields.next()? == "1",
                zoomed: fields.next()? == "1",
                layout: Layout::parse(fields.next()?),
                name: fields.next().unwrap_or("").to_string(),
            })
        })
        .collect())
}

/// Asks for every [`PaneRef`] of the session.
///
/// Quoted for the same comment-parsing reason as `list_windows`. The path is
/// last for the reason the window name is: it is the one field that can hold
/// commas, and `splitn` leaves the final field whole.
pub const PANES_COMMAND: &str = "list-panes -s -F \
    '#{pane_id},#{window_id},#{pane_active},#{pane_width},#{pane_height},#{pane_left},#{pane_top},#{pane_pid},#{pane_tty},#{pane_current_path}'";

pub fn panes(reply: &Reply) -> Result<Vec<PaneRef>, ControlError> {
    Ok(listed(reply)?
        .lines()
        .filter_map(|line| {
            let mut fields = line.splitn(10, ',');
            Some(PaneRef {
                id: tmux_id('%', fields.next()?)?,
                window: tmux_id('@', fields.next()?)?,
                active: fields.next()? == "1",
                width: fields.next()?.parse().ok()?,
                height: fields.next()?.parse().ok()?,
                left: fields.next()?.parse().ok()?,
                top: fields.next()?.parse().ok()?,
                pid: fields.next()?.to_string(),
                tty: fields.next()?.to_string(),
                path: fields.next().unwrap_or("").to_string(),
            })
        })
        .collect())
}

/// Asks tmux to say when the session's windows change order: a swap or a renumbering says nothing
/// of its own. tmux 3.2 and later, at most once a second.
pub const ORDER_SUBSCRIPTION: &str =
    "refresh-client -B 'tervin::#{W:#{window_id}#{P:.#{pane_pid}} }'";

/// A client of the server, and the windows of the session it is attached to.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Client {
    pub name: String,
    /// In control mode, as this one is, and not somebody's terminal.
    pub control: bool,
    /// tmux leaves it out when it sizes windows: attached read-only, for one, or suspended.
    pub uncounted: bool,
    pub windows: Vec<String>,
}

/// Asks for every [`Client`]. `W:` runs over the windows of the client's own session.
pub const CLIENTS_COMMAND: &str = "list-clients -F \
    '#{client_name} #{client_control_mode} #{client_flags} #{W:#{window_id} }'";

pub fn clients(reply: &Reply) -> Result<Vec<Client>, ControlError> {
    Ok(listed(reply)?
        .lines()
        .filter_map(|line| {
            let mut fields = line.splitn(4, ' ');
            Some(Client {
                name: fields.next()?.to_string(),
                control: fields.next()? == "1",
                uncounted: fields
                    .next()?
                    .split(',')
                    .any(|flag| matches!(flag, "ignore-size" | "suspended")),
                windows: fields
                    .next()
                    .unwrap_or("")
                    .split_whitespace()
                    .filter_map(|id| tmux_id('@', id))
                    .collect(),
            })
        })
        .collect())
}

/// tmux's own id, `@N` or `%N`. Each goes back into a command line, so a host that answers with
/// anything else is not repeated.
pub fn tmux_id(sigil: char, text: &str) -> Option<String> {
    let digits = text.strip_prefix(sigil)?;
    (!digits.is_empty() && digits.bytes().all(|b| b.is_ascii_digit())).then(|| text.to_string())
}

/// A listing's text, refused where it has more rows than anyone works in: each becomes a value
/// here, and a reply may hold millions.
fn listed(reply: &Reply) -> Result<String, ControlError> {
    let text = reply.text().into_owned();
    if text.lines().nth(MAX_LISTED).is_some() {
        return Err(ControlError::Refused(format!(
            "it listed more than {MAX_LISTED} windows or panes, so Tervin read none"
        )));
    }
    Ok(text)
}

/// How to reach the session.
#[derive(Debug, Clone, Default)]
pub struct Attach {
    pub session: String,
    /// A private server socket (`tmux -S`). Tests use one so they never touch the
    /// user's own server; the product leaves it `None` for the default socket.
    pub socket: Option<PathBuf>,
    /// A config file (`tmux -f`). Tests pass `/dev/null` so the machine's own
    /// `~/.tmux.conf` cannot change what a test observes.
    pub config: Option<PathBuf>,
    /// The binary to run. `None` resolves `tmux` through [`tervin_core::binaries`],
    /// the same answer every other launch in this crate uses.
    pub binary: Option<PathBuf>,
    /// An alias from the person's own ssh config. `Some` runs `tmux -C` on that host
    /// through `ssh`, which resolves host, user, port and keys itself; `binary`,
    /// `socket` and `config` then name paths on the host. `None` is a local child.
    pub via: Option<String>,
    /// A client config (`ssh -F`), for tests that point `via` at the sshd fixture.
    pub ssh_config: Option<PathBuf>,
    /// Give `via` [`OWN_CONNECTION`]: a connection of its own that forwards nothing.
    pub own: bool,
    /// Keep the window's tabs in step with the session's windows and splits, and let the window
    /// open and end them (#967). `false` for a Task's run and a kept shell, whose tabs only show
    /// what goes on without them.
    pub follow: bool,
    /// Start the session, in this directory, rather than attach to one that exists. `session` is
    /// then the name it is given, or empty for one tmux picks. This machine only.
    pub create_in: Option<String>,
    /// What the first pane of a session started here runs. Empty for tmux's own shell.
    pub create_with: Vec<String>,
}

/// `ssh` options for a connection that is Tervin's alone and forwards nothing, whatever the
/// person's config asks for (spec 057, Q4). First on the command line, where `ssh` takes the
/// first value it reads. A shared connection keeps the options it was opened with, so one of
/// those is neither joined nor offered.
pub const OWN_CONNECTION: [&str; 15] = [
    "-o",
    "ForwardAgent=no",
    "-o",
    "ForwardX11=no",
    "-o",
    "ClearAllForwardings=yes",
    "-o",
    "Tunnel=no",
    "-o",
    "ControlMaster=no",
    "-o",
    "ControlPath=none",
    // There is no terminal to ask in: a question would wait in one this window does not show.
    "-o",
    "BatchMode=yes",
    // Kerberos credentials: a flag, because an `ssh` built without them refuses the option.
    "-k",
];

/// [`OWN_CONNECTION`] where it is asked for.
fn own_options(own: bool) -> &'static [&'static str] {
    match own {
        true => &OWN_CONNECTION,
        false => &[],
    }
}

/// Told every notification, on the reader thread, in stream order.
pub type EventSink = Arc<dyn Fn(Notification) + Send + Sync>;

type PendingReply = Box<dyn FnOnce(Result<Reply, ControlError>) + Send>;

/// Commands queued by one call: written together, or not at all.
struct Batch {
    id: u64,
    lines: String,
    replies: Vec<PendingReply>,
    input: bool,
}

/// What is on its way to tmux, and what its answers go to.
///
/// One value behind one lock, because replies are matched to commands by order alone: a batch's
/// replies move to `pending` as its lines are taken to be written. A write to the client's stdin
/// blocks for as long as the client is not reading, so only the connection's own writer thread
/// makes one, with the lock let go; every caller serves more than this connection (#998).
#[derive(Default)]
struct Outgoing {
    waiting: VecDeque<Batch>,
    /// Bytes in `waiting`, input and not.
    input: usize,
    commands: usize,
    /// Input was refused, so all of it is until what waits has gone: a Return after a paste that
    /// was refused would run what was typed before the paste.
    refusing: bool,
    pending: VecDeque<PendingReply>,
    next_id: u64,
    /// Nothing more will be written: the stream ended, a write failed, or this was dropped.
    closed: bool,
}

impl Outgoing {
    fn held(&mut self, input: bool) -> &mut usize {
        match input {
            true => &mut self.input,
            false => &mut self.commands,
        }
    }
}

type Shared = Arc<(Mutex<Outgoing>, Condvar)>;

/// Write the queue to the client until the connection is closed or a write fails.
fn write_commands(outgoing: Shared, mut stdin: ChildStdin, child: &Mutex<Child>) {
    let (queue, wake) = &*outgoing;
    loop {
        let lines = {
            let mut queue = lock(queue);
            // One batch at a time: what is taken can no longer be withdrawn.
            let batch = loop {
                if queue.closed {
                    return;
                }
                if let Some(batch) = queue.waiting.pop_front() {
                    break batch;
                }
                queue = wake.wait(queue).unwrap_or_else(PoisonError::into_inner);
            };
            *queue.held(batch.input) -= batch.lines.len();
            queue.refusing &= queue.input > 0;
            queue.pending.extend(batch.replies);
            batch.lines
        };
        if stdin.write_all(lines.as_bytes()).is_err() {
            lock(queue).closed = true;
            // The reader then finds the stream's end, and says so to all who wait.
            stop(child);
            return;
        }
    }
}

/// Stop the client. The session and the shells in it are the server's.
fn stop(child: &Mutex<Child>) {
    let mut child = lock(child);
    let _ = child.kill();
    let _ = child.wait();
}

/// A live control-mode connection to one session.
pub struct ControlMode {
    /// Shared with the reader and the writer, which stop the client when they stop serving it.
    child: Arc<Mutex<Child>>,
    outgoing: Shared,
    ended: Arc<AtomicBool>,
}

impl ControlMode {
    /// Attach, and return only once the server has acknowledged it.
    ///
    /// The acknowledgment is the empty `%begin`/`%end` pair tmux sends every control
    /// client first; waiting for it here is what turns "the session does not exist"
    /// into an error from this call rather than a broken pipe on the first command.
    pub fn attach(spec: &Attach, sink: EventSink) -> Result<Self, ControlError> {
        let (tmux, ssh) = match &spec.via {
            // The host's tmux is found by the host's own PATH, so nothing resolves it here.
            Some(_) => (
                spec.binary.clone().unwrap_or_else(|| PathBuf::from("tmux")),
                ssh_or_refusal(&tervin_core::binaries::locate("ssh"))?,
            ),
            None => (
                match &spec.binary {
                    Some(path) => path.clone(),
                    // Resolved lazily: a spec that names its binary — every test in
                    // `tests/tmux_control.rs` does — must not pay for a login-shell probe to
                    // learn something it already stated.
                    None => binary_or_refusal(&tervin_core::binaries::locate("tmux"))?,
                },
                PathBuf::new(),
            ),
        };
        let (binary, args) = control_argv(spec, &tmux, &ssh)?;

        let mut command = Command::new(&binary);
        if spec.via.is_some() {
            command.env_clear().envs(ssh_env(std::env::vars_os()));
        }
        command
            .args(&args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            // A Tervin that is itself running inside tmux inherits `TMUX`, and tmux
            // refuses to attach under it ("sessions should be nested with care").
            // This client is pipes, not a nested terminal, so the refusal does not
            // apply to what is actually happening.
            .env_remove("TMUX");

        let mut child = command
            .spawn()
            .map_err(|e| ControlError::Spawn(format!("{}: {e}", binary.display())))?;
        if let Some(alias) = &spec.via {
            asked(Feature::HostTmux, "ssh", To::Alias(alias));
        }

        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| ControlError::Spawn("no pipe to tmux stdin".to_string()))?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| ControlError::Spawn("no pipe from tmux stdout".to_string()))?;
        let stderr = child
            .stderr
            .take()
            .ok_or_else(|| ControlError::Spawn("no pipe from tmux stderr".to_string()))?;

        // Collected so an attach that dies before its acknowledgment can say why in
        // tmux's own words — "no server running on …" beats "connection ended".
        let stderr_text = Arc::new(Mutex::new(String::new()));
        {
            let stderr_text = Arc::clone(&stderr_text);
            std::thread::spawn(move || {
                let mut text = Vec::new();
                let mut reader = stderr;
                let _ = (&mut reader).take(STDERR_LIMIT).read_to_end(&mut text);
                *lock(&stderr_text) = String::from_utf8_lossy(&text).into_owned();
                // Read on and dropped, so a client that says more is not blocked on a full pipe.
                let _ = std::io::copy(&mut reader, &mut std::io::sink());
            });
        }

        let outgoing = Shared::default();
        let ended = Arc::new(AtomicBool::new(false));

        // The acknowledgment's closure goes in before the reader starts, so the first
        // reply has somewhere to land whatever order the threads run in.
        let (ack_send, ack_recv) = mpsc::sync_channel::<Result<Reply, ControlError>>(1);
        lock(&outgoing.0).pending.push_back(Box::new(move |reply| {
            let _ = ack_send.send(reply);
        }));

        let child = Arc::new(Mutex::new(child));
        {
            let child = Arc::clone(&child);
            let outgoing = Arc::clone(&outgoing);
            let ended = Arc::clone(&ended);
            let stderr_text = Arc::clone(&stderr_text);
            std::thread::spawn(move || {
                read_stream(stdout, &child, &outgoing, &ended, &stderr_text, sink);
            });
        }

        {
            let child = Arc::clone(&child);
            let outgoing = Arc::clone(&outgoing);
            std::thread::spawn(move || write_commands(outgoing, stdin, &child));
        }

        let control = Self {
            child,
            outgoing,
            ended,
        };

        match ack_recv.recv_timeout(ATTACH_TIMEOUT) {
            Ok(Ok(_)) => Ok(control),
            Ok(Err(e)) => Err(e),
            Err(_) => Err(ControlError::TimedOut),
        }
    }

    /// Send a command and block for its reply. `%error` comes back as
    /// [`ControlError::Refused`] with tmux's own sentence.
    pub fn command(&self, cmd: &str) -> Result<Reply, ControlError> {
        self.command_first(cmd, |_| {})
    }

    /// [`Self::command`], with `first` told of a reply that is no error on the reader's thread,
    /// before the line after it is read.
    ///
    /// A command that is still waiting here when its time runs out is taken back. The person is
    /// told it did not happen, so it must not happen later.
    pub fn command_first(
        &self,
        cmd: &str,
        first: impl FnOnce(&Reply) + Send + 'static,
    ) -> Result<Reply, ControlError> {
        let (send, recv) = mpsc::sync_channel(1);
        let id = self.dispatch(
            cmd,
            Box::new(move |reply| {
                if let Ok(reply) = &reply {
                    first(reply);
                }
                let _ = send.send(reply);
            }),
        )?;
        self.answer(id, &recv)
    }

    /// Run `then` where `condition` holds for `target`, and `other` where it does not: tmux decides
    /// and acts in one step, so nothing comes between. Each of the two is one command, with no
    /// single quote in it. The answer is that command's.
    ///
    /// tmux answers the `if-shell` and then what it ran, hence two replies to one line.
    pub fn command_if(
        &self,
        target: &str,
        condition: &str,
        then: &str,
        other: &str,
    ) -> Result<Reply, ControlError> {
        let (send, recv) = mpsc::sync_channel(1);
        let on_reply = move |reply| {
            let _ = send.send(reply);
        };
        let id = self.dispatch_if(target, condition, then, other, on_reply)?;
        self.answer(id, &recv)
    }

    /// [`Self::command_if`], queued and not waited for.
    pub fn command_if_with(
        &self,
        target: &str,
        condition: &str,
        then: &str,
        other: &str,
        on_reply: impl FnOnce(Result<Reply, ControlError>) + Send + 'static,
    ) -> Result<(), ControlError> {
        self.dispatch_if(target, condition, then, other, on_reply)
            .map(drop)
    }

    fn dispatch_if(
        &self,
        target: &str,
        condition: &str,
        then: &str,
        other: &str,
        on_reply: impl FnOnce(Result<Reply, ControlError>) + Send + 'static,
    ) -> Result<u64, ControlError> {
        let line = format!("if-shell -F -t {target} '{condition}' '{then}' '{other}'");
        self.dispatch_all(
            vec![
                (line, Box::new(|_| {})),
                (String::new(), Box::new(on_reply)),
            ],
            false,
        )
    }

    fn answer(
        &self,
        id: u64,
        recv: &mpsc::Receiver<Result<Reply, ControlError>>,
    ) -> Result<Reply, ControlError> {
        match recv.recv_timeout(COMMAND_TIMEOUT) {
            Ok(result) => result,
            Err(_) if self.withdraw(id) => Err(ControlError::NotSent),
            Err(_) => Err(ControlError::TimedOut),
        }
    }

    /// Take a batch back, if no part of it was handed to the client yet.
    fn withdraw(&self, id: u64) -> bool {
        let mut queue = lock(&self.outgoing.0);
        let Some(at) = queue.waiting.iter().position(|batch| batch.id == id) else {
            return false;
        };
        if let Some(batch) = queue.waiting.remove(at) {
            *queue.held(batch.input) -= batch.lines.len();
        }
        true
    }

    /// Send a command whose reply is handled on the reader thread, in stream order.
    ///
    /// This ordering is the reason the method exists: a caller that binds an output
    /// channel and then captures the pane's current content needs "everything before
    /// this reply is in the capture; everything after it is live" to be exact, and
    /// only the thread that reads the stream can make that statement.
    pub fn command_with(
        &self,
        cmd: &str,
        on_reply: impl FnOnce(Result<Reply, ControlError>) + Send + 'static,
    ) -> Result<(), ControlError> {
        self.dispatch(cmd, Box::new(on_reply)).map(drop)
    }

    /// Two commands queued as one, so that tmux reads them together and answers both before it reads
    /// any pane again: the answers describe one moment.
    pub fn command_pair(
        &self,
        first: (
            &str,
            impl FnOnce(Result<Reply, ControlError>) + Send + 'static,
        ),
        second: (
            &str,
            impl FnOnce(Result<Reply, ControlError>) + Send + 'static,
        ),
    ) -> Result<(), ControlError> {
        self.dispatch_all(
            vec![
                (first.0.to_string(), Box::new(first.1)),
                (second.0.to_string(), Box::new(second.1)),
            ],
            false,
        )
        .map(drop)
    }

    fn dispatch(&self, cmd: &str, on_reply: PendingReply) -> Result<u64, ControlError> {
        self.dispatch_all(vec![(cmd.to_string(), on_reply)], false)
    }

    /// Queue `commands`, all or none. Never blocks, and `Ok` means queued rather than written. An
    /// empty command writes nothing (tmux detaches on an empty line) and is one more answer to the
    /// line before it.
    fn dispatch_all(
        &self,
        commands: Vec<(String, PendingReply)>,
        input: bool,
    ) -> Result<u64, ControlError> {
        // A newline inside a command would desync the reply queue from the write
        // order — the one invariant reply matching rests on — so it is refused here
        // rather than trusted never to happen.
        if commands.iter().any(|(cmd, _)| cmd.contains(['\n', '\r'])) {
            return Err(ControlError::Refused(
                "a control-mode command cannot contain a newline".to_string(),
            ));
        }
        let (lines, replies): (Vec<String>, Vec<PendingReply>) = commands.into_iter().unzip();
        let lines: String = lines
            .into_iter()
            .filter(|line| !line.is_empty())
            .map(|line| line + "\n")
            .collect();

        let (queue, wake) = &*self.outgoing;
        let mut queue = lock(queue);
        if queue.closed || self.is_ended() {
            return Err(ControlError::Ended("the connection is closed".to_string()));
        }
        let most = match input {
            true => MAX_QUEUED_INPUT,
            false => MAX_QUEUED_COMMANDS,
        };
        let held = *queue.held(input);
        if (input && queue.refusing) || (held > 0 && held + lines.len() > most) {
            queue.refusing |= input;
            return Err(ControlError::NotSent);
        }
        *queue.held(input) += lines.len();
        queue.next_id += 1;
        let id = queue.next_id;
        queue.waiting.push_back(Batch {
            id,
            lines,
            replies,
            input,
        });
        wake.notify_one();
        Ok(id)
    }

    /// Type bytes into a pane, as hex so every byte survives tmux's own parser.
    ///
    /// Fire-and-forget on purpose: this sits on the keystroke path, where a round
    /// trip per key would put socket latency in front of typing. A refused send-keys
    /// means the pane is gone, and the notification stream says so separately. One call is
    /// queued whole or refused whole, so a paste is never cut.
    pub fn send_bytes(&self, pane: &str, bytes: &[u8]) -> Result<(), ControlError> {
        let mut commands: Vec<(String, PendingReply)> = Vec::new();
        for chunk in bytes.chunks(SEND_KEYS_CHUNK) {
            let mut cmd = String::with_capacity(20 + chunk.len() * 3);
            cmd.push_str("send-keys -H -t ");
            cmd.push_str(pane);
            for byte in chunk {
                cmd.push_str(&format!(" {byte:02x}"));
            }
            commands.push((cmd, Box::new(|_| {})));
        }
        self.dispatch_all(commands, true).map(drop)
    }

    /// Ask tmux to resize a pane. Advisory: the layout decides what it can honour,
    /// which is part of why the capability note says geometry is approximate.
    pub fn resize_pane(&self, pane: &str, cols: u16, rows: u16) -> Result<(), ControlError> {
        self.command_with(
            &format!("resize-pane -t {pane} -x {cols} -y {rows}"),
            |_| {},
        )
    }

    /// State this client's size. Without one a control client counts for nothing in
    /// tmux's window sizing and a session with no other client stays at 80×24.
    pub fn refresh_client_size(&self, cols: u16, rows: u16) -> Result<(), ControlError> {
        self.command_with(&format!("refresh-client -C {cols}x{rows}"), |_| {})
    }

    pub fn list_windows(&self) -> Result<Vec<Window>, ControlError> {
        // Name last: it is the one field a user controls, and `splitn` leaves
        // whatever it contains — commas included — intact. The format is quoted
        // because tmux parses a command line the way it parses a config line, where
        // an unquoted `#` opens a comment — `-F #{…}` is a real parse error a real
        // 3.7c answered with "-F expects an argument".
        let text = listed(
            &self.command("list-windows -F '#{window_id},#{window_active},#{window_name}'")?,
        )?;
        Ok(text
            .lines()
            .filter_map(|line| {
                let mut fields = line.splitn(3, ',');
                Some(Window {
                    id: fields.next()?.to_string(),
                    active: fields.next()? == "1",
                    name: fields.next().unwrap_or("").to_string(),
                })
            })
            .collect())
    }

    pub fn list_panes(&self) -> Result<Vec<PaneRef>, ControlError> {
        panes(&self.command(PANES_COMMAND)?)
    }

    /// Detach. The session and everything in it keeps running; the stream answers with `%exit`
    /// and then ends. Blocks for tmux's answer, and stops the client where none comes: one that is
    /// not reading would otherwise stay attached for ever.
    pub fn detach(&self) -> Result<(), ControlError> {
        let (send, answered) = mpsc::sync_channel(1);
        let sent = self.command_with("detach-client", move |reply| {
            if !matches!(reply, Err(ControlError::Refused(_))) {
                let _ = send.send(());
            }
        });
        if let Err(ControlError::Ended(why)) = sent {
            return Err(ControlError::Ended(why));
        }
        // Refused here or by tmux drops the sender, so this does not wait out its time.
        if answered.recv_timeout(DETACH_WAIT).is_err() {
            self.cut();
        }
        Ok(())
    }

    /// End the connection from this side, whatever the client is doing.
    pub fn cut(&self) {
        stop(&self.child);
    }

    /// Whether the stream has ended — `%exit`, EOF, or the child dying.
    pub fn is_ended(&self) -> bool {
        self.ended.load(Ordering::Acquire)
    }
}

/// The capture command for one pane: current screen, escape sequences included, so
/// what the user sees on bind is what the pane actually shows.
pub fn capture_pane_command(pane: &str) -> String {
    format!("capture-pane -p -e -t {pane}")
}

impl Drop for ControlMode {
    fn drop(&mut self) {
        // Killing the client never touches the server or the session — that is the
        // entire design of tmux — so this is safe on every path, and after a clean
        // detach the child has already exited and the kill is a no-op. The wait is
        // what reaps it either way.
        lock(&self.outgoing.0).closed = true;
        self.outgoing.1.notify_one();
        // The writer is parked on that unless it is inside a write, which ends with the client.
        self.cut();
    }
}

/// The reader thread: parse the stream, hand replies to their commands in order,
/// hand notifications to the sink, and fail every pending command when the stream ends.
fn read_stream(
    stdout: std::process::ChildStdout,
    child: &Mutex<Child>,
    outgoing: &(Mutex<Outgoing>, Condvar),
    ended: &AtomicBool,
    stderr_text: &Mutex<String>,
    sink: EventSink,
) {
    let mut parser = Parser::new();
    let mut reader = BufReader::new(stdout);
    let mut line = Vec::new();
    let mut exit_seen = false;
    let mut over = None;
    let mut attached = false;

    loop {
        line.clear();
        // One byte past the limit, so a line that fills it is told from one that runs over.
        match (&mut reader)
            .take(LINE_LIMIT as u64 + 1)
            .read_until(b'\n', &mut line)
        {
            Ok(0) | Err(_) => break,
            Ok(_) => {}
        }
        if line.len() > LINE_LIMIT {
            over = Some(("a line", LINE_LIMIT));
            break;
        }
        if line.last() == Some(&b'\n') {
            line.pop();
        }
        if line.last() == Some(&b'\r') {
            line.pop();
        }
        match parser.feed(&line) {
            // What a hook ran, which answers no question of ours.
            Some(Parsed::Reply(reply)) if attached && !reply.asked => {}
            Some(Parsed::Reply(reply)) => {
                attached = true;
                // Out of the queue before it runs: a reply's handler may send a command.
                let waiting = lock(&outgoing.0).pending.pop_front();
                if let Some(on_reply) = waiting {
                    if reply.error {
                        on_reply(Err(ControlError::Refused(reply.text().into_owned())));
                    } else {
                        on_reply(Ok(reply));
                    }
                }
            }
            Some(Parsed::Notification(n)) => {
                if matches!(n, Notification::Exit { .. }) {
                    if std::mem::replace(&mut exit_seen, true) {
                        continue;
                    }
                    ended.store(true, Ordering::Release);
                }
                sink(n);
            }
            None if parser.held() > REPLY_LIMIT => {
                over = Some(("an answer", REPLY_LIMIT));
                break;
            }
            None => {}
        }
    }

    ended.store(true, Ordering::Release);
    if over.is_some() {
        // The client only: the session and the shells in it are the server's. Before the
        // commands hear of it, so none of them writes to a client nobody reads.
        stop(child);
    }
    // Every command still waiting gets the truth rather than a timeout, in tmux's own
    // words where it left any.
    let reason = if let Some((what, limit)) = over {
        format!(
            "Tervin closed the connection: tmux sent {what} longer than {} MiB",
            limit / (1024 * 1024)
        )
    } else {
        let text = lock(stderr_text);
        if text.trim().is_empty() {
            "the connection ended".to_string()
        } else {
            text.trim().to_string()
        }
    };
    let waiting = {
        // Closed under the same lock, so no command enters after the last one is answered.
        let mut queue = lock(&outgoing.0);
        queue.closed = true;
        outgoing.1.notify_one();
        let mut waiting = std::mem::take(&mut queue.pending);
        let unsent = std::mem::take(&mut queue.waiting);
        waiting.extend(unsent.into_iter().flat_map(|batch| batch.replies));
        waiting
    };
    for on_reply in waiting {
        on_reply(Err(ControlError::Ended(reason.clone())));
    }
    // EOF without `%exit` — the child was killed, or the server died — is still the
    // stream ending, and the sink hears it exactly once either way.
    if !exit_seen {
        sink(Notification::Exit {
            reason: Some(reason),
        });
    }
}

/// A poisoned lock here means another thread panicked mid-update; the state each
/// lock guards (a queue, a string) is valid at every intermediate point, so
/// continuing is strictly better than compounding one panic with another.
fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// What control mode can and cannot do, on the machine as it stands.
pub fn capability() -> CapabilityLevel {
    capability_for(&tervin_core::binaries::locate("tmux"))
}

/// The same answer, decided from what the search for tmux established — separated so
/// a test can hold every arm without needing a machine in any of them.
///
/// **The argument is the [`Located`] and not a path, because the two absent answers are
/// not the same claim.** This took an `Option<&Path>`, which spells `NotInstalled` and
/// `Unproven` identically, and so said "tmux was not found on either PATH Tervin checks
/// … install tmux" in the one case where Tervin had not checked both: a Finder-launched
/// bundle whose login-shell probe failed reads only the four launchd directories, and a
/// user with a Homebrew tmux and sessions running in it was told to install it.
/// CLAUDE.md pins that distinction — `Unproven { reason }` is never collapsed into
/// `NotInstalled`, which is an observation and requires the login shell to have answered
/// — and an `Option` in this position cannot hold it.
///
/// The observation half of each sentence comes from [`Located::note`] rather than being
/// written again here, for the reason that method exists: three copies of this wording
/// drifting apart is how the original PATH bug stayed three separate bugs. Only the
/// action is this module's, because only this module knows what the user would be
/// acting on.
pub fn capability_for(tmux: &Located) -> CapabilityLevel {
    match tmux {
        Located::OnPath(_) | Located::OnLoginPath(_) => CapabilityLevel::partial(
            "Exercised against tmux 3.8a, and attaching against tmux 3.7c too: a session's \
             windows are tabs and its panes are splits, and both follow what happens in tmux. \
             New tab, split, zoom, swap, resize, close, moving a tab along the strip and moving \
             a pane to another tab run in tmux, so closing one ends what runs in it. \
             While somebody's terminal shows the same window it keeps that terminal's size and \
             Tervin draws it so; with another control-mode client, or tmux before 3.2, tmux \
             keeps it no larger than Tervin's tab. \
             Each pane opens with the last 9,900 lines of its history. Closing Tervin and \
             detaching leave everything running for the next attach. Not yet: floating \
             panes, moving a divider while another tmux client holds the window at its own size, \
             and flow control beyond pipe backpressure. \
             Command cards: for a zsh or bash that New tab, split or New session here starts on \
             this machine. One that tmux already had is offered a line that sets it up, and a \
             tmux on a host has none. \
             tmux keeps what you type in its message log for a while. On this machine, what a \
             program such as sudo reads without showing it is kept out of that log. What you type \
             before it asks is not, nor is a password asked in a tmux on a host, behind an ssh \
             or a container in the pane, or with a star for each letter.",
        ),
        // Absence established: both PATHs were read and neither had it, so the action
        // is the one that changes the answer.
        Located::NotInstalled => CapabilityLevel::unsupported(format!(
            "{} Control mode runs your own tmux binary; install tmux, then Rescan in \
             Connections.",
            note(tmux)
        )),
        // Absence *not* established. Unsupported all the same — control mode needs a
        // binary to run and there is no path to hand a spawn — but the reason says
        // which of the two searches did not happen, and asks for the thing that would
        // let it happen rather than for an install the user may already have done.
        Located::Unproven { .. } => CapabilityLevel::unsupported(format!(
            "{} Control mode runs your own tmux binary and there is no path to start one \
             with. Open Tervin from a terminal, so it inherits your shell's PATH, then \
             Rescan in Connections.",
            note(tmux)
        )),
    }
}

/// The tmux an attach will run, or the sentence saying why there is none.
///
/// The sentence is [`capability_for`]'s rather than a second one written at the attach
/// site, because it is the same fact — tmux did not resolve — and the attach site made
/// the same mistake for the same reason: handed an `Option`, it said "not found on
/// either PATH Tervin checks" for an answer that means Tervin could not read the second
/// one. Taking the [`Located`] rather than resolving inside is what lets a test hold an
/// answer this machine is not in; every machine with tmux installed would otherwise skip
/// the only claim worth making here.
fn binary_or_refusal(found: &Located) -> Result<PathBuf, ControlError> {
    match found.path() {
        Some(path) => Ok(path.to_path_buf()),
        None => Err(ControlError::Spawn(
            capability_for(found)
                .note()
                .unwrap_or("tmux did not resolve")
                .to_string(),
        )),
    }
}

/// The program and arguments of a control client: `tmux -C attach-session` here, or
/// the same words quoted for the host's `sh` behind `ssh -T <alias>`. No `-A`: Tervin
/// forwards no agent, and whatever the person's own config does is theirs. The connect
/// gives up after 10 s because a waking laptop's first network seconds are slow and a
/// longer hold reads as a hang.
fn control_argv(
    spec: &Attach,
    tmux: &Path,
    ssh: &Path,
) -> Result<(PathBuf, Vec<OsString>), ControlError> {
    let mut words: Vec<OsString> = Vec::new();
    if let Some(socket) = &spec.socket {
        words.extend(["-S".into(), socket.into()]);
    }
    if let Some(config) = &spec.config {
        words.extend(["-f".into(), config.into()]);
    }
    if spec.follow {
        // Without a UTF-8 locale tmux writes each such character of a window's name as `_`, and a
        // Tervin opened from Finder has no locale at all.
        words.push("-u".into());
    }
    if let Some(dir) = &spec.create_in {
        if spec.via.is_some() {
            return Err(ControlError::Refused(
                "a session is started on this machine only".to_string(),
            ));
        }
        // tmux reads both as formats, where `#(…)` in a directory's name would run.
        let dir = dir.replace('#', "##");
        words.extend(["-C", "new-session", "-c", &dir].map(OsString::from));
        if !spec.session.is_empty() {
            let name = spec.session.replace('#', "##");
            words.extend(["-s", &name].map(OsString::from));
        }
        words.extend(spec.create_with.iter().map(OsString::from));
        return Ok((tmux.to_path_buf(), words));
    }
    let Some(alias) = &spec.via else {
        let target = match spec.follow {
            // Exactly this session, for the reason given below. The colon ends the name, which
            // tmux 3.8 allows a dot in and would otherwise read as a window and a pane.
            true => format!("={}:", spec.session),
            false => spec.session.clone(),
        };
        words.extend(["-C", "attach-session", "-t", &target].map(OsString::from));
        return Ok((tmux.to_path_buf(), words));
    };
    // `=` asks for exactly this session: tmux otherwise takes a unique prefix, and a
    // missing `tervin-T1` would attach to `tervin-T10`.
    let end = if spec.follow { ":" } else { "" };
    let target = format!("={}{end}", spec.session);
    words.extend(["-C", "attach-session", "-t", &target].map(OsString::from));
    let words: Vec<&OsStr> = std::iter::once(tmux.as_os_str())
        .chain(words.iter().map(OsString::as_os_str))
        .collect();
    let mut args: Vec<OsString> = own_options(spec.own).iter().map(OsString::from).collect();
    args.extend(host_argv(alias, spec.ssh_config.as_deref(), &words)?);
    Ok((ssh.to_path_buf(), args))
}

/// `ssh`'s arguments for running `words` on the host `alias` names: `-T`, a 10 s connect
/// limit, only a host key this machine already knows, the alias, and the words quoted into one
/// line for the account's login shell.
/// Refused before anything is sent where the alias is not a plain config alias or a word
/// could be read two ways by a login shell that is not POSIX.
pub fn host_argv(
    alias: &str,
    ssh_config: Option<&Path>,
    words: &[&OsStr],
) -> Result<Vec<OsString>, ControlError> {
    // Only a plain config alias: anything ssh would parse for itself (`user@host`,
    // `ssh://…:port`, a leading `-`) picks a user, host, port or option nobody wrote.
    if alias.is_empty()
        || alias.starts_with('-')
        || !alias
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
    {
        return Err(ControlError::Refused(format!(
            "{alias:?} is not a host alias from your ssh config"
        )));
    }
    let mut remote = Vec::new();
    for word in words {
        let word = word.to_str().ok_or_else(|| {
            ControlError::Refused(format!(
                "{word:?} is not text the host's shell can be given"
            ))
        })?;
        // ssh hands this line to the account's login shell, which may not be POSIX: fish
        // reads `\'` inside single quotes as an escaped quote, and csh reads `!` and a line
        // break. A word without these means the same inside single quotes in all of them.
        if word
            .chars()
            .any(|c| matches!(c, '\'' | '\\' | '!') || c.is_control())
        {
            return Err(ControlError::Refused(format!(
                "{word:?} cannot be sent to a host: a quote, backslash, `!` or control \
                 character could be read as a second command by the host's shell"
            )));
        }
        remote.push(sh_quote(word));
    }
    // Given here, so a config that accepts any key (`StrictHostKeyChecking no`) does not carry a
    // launch or a session to a machine whose key is not the one this machine knows.
    let mut args: Vec<OsString> = [
        "-T",
        "-o",
        "ConnectTimeout=10",
        "-o",
        "StrictHostKeyChecking=yes",
        // A minute of silence from a host that stopped answering ends the connection, which a
        // launch, a fetch or a resume would otherwise wait on for ever.
        "-o",
        "ServerAliveInterval=15",
        "-o",
        "ServerAliveCountMax=4",
    ]
    .map(OsString::from)
    .into();
    if let Some(config) = ssh_config {
        args.extend(["-F".into(), config.into()]);
    }
    args.extend([alias.into(), remote.join(" ").into()]);
    Ok(args)
}

/// `ssh` to run `words` on the host `alias` names, as [`host_argv`] composes it, with the
/// environment cleared to what ssh needs. `None` for `ssh_config` is the person's own; `own` adds
/// [`OWN_CONNECTION`].
pub fn host_command(
    alias: &str,
    ssh_config: Option<&Path>,
    words: &[&str],
    own: bool,
) -> Result<Command, ControlError> {
    let ssh = ssh_or_refusal(&tervin_core::binaries::locate("ssh"))?;
    let words: Vec<&OsStr> = words.iter().map(OsStr::new).collect();
    let mut command = Command::new(ssh);
    command
        .env_clear()
        .envs(ssh_env(std::env::vars_os()))
        .args(own_options(own))
        .args(host_argv(alias, ssh_config, &words)?);
    Ok(command)
}

/// What the `ssh` child inherits: what ssh needs to find the person's config, keys and
/// agent, and nothing a `SendEnv` in their config could carry to the host (`LANG`, `LC_*`,
/// or a key in Tervin's own environment).
pub fn ssh_env(
    inherited: impl IntoIterator<Item = (OsString, OsString)>,
) -> Vec<(OsString, OsString)> {
    const KEPT: [&str; 6] = ["HOME", "LOGNAME", "PATH", "SSH_AUTH_SOCK", "TMPDIR", "USER"];
    inherited
        .into_iter()
        .filter(|(name, _)| KEPT.iter().any(|kept| name == kept))
        .collect()
}

/// [`binary_or_refusal`] for `ssh`, whose absence must not read as tmux's.
fn ssh_or_refusal(found: &Located) -> Result<PathBuf, ControlError> {
    match found.path() {
        Some(path) => Ok(path.to_path_buf()),
        None => Err(ControlError::Spawn(
            found
                .note("ssh")
                .unwrap_or_else(|| "ssh did not resolve".to_string()),
        )),
    }
}

/// One word for a POSIX `sh`, single-quoted so nothing in it is a second command.
pub fn sh_quote(word: &str) -> String {
    format!("'{}'", word.replace('\'', "'\\''"))
}

/// [`Located::note`] for tmux, which is `Some` for every arm this file asks it about.
///
/// `note` answers `None` for a binary on Tervin's own PATH — there is nothing worth
/// saying about the ordinary case — and both callers sit inside arms where that cannot
/// be the answer.
fn note(tmux: &Located) -> String {
    tmux.note("tmux").unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A connection to a program that acknowledges the attach and then runs `then`.
    fn stand_in(then: &str) -> (tempfile::TempDir, ControlMode) {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let binary = dir.path().join("tmux");
        let script = format!("#!/bin/sh\nprintf '%%begin 1 1 0\\n%%end 1 1 0\\n'\n{then}\n");
        std::fs::write(&binary, script).unwrap();
        std::fs::set_permissions(&binary, std::fs::Permissions::from_mode(0o755)).unwrap();
        let spec = Attach {
            session: "stand-in".to_string(),
            binary: Some(binary),
            ..Attach::default()
        };
        let control = ControlMode::attach(&spec, Arc::new(|_| {})).unwrap();
        (dir, control)
    }

    fn until(what: &str, mut done: impl FnMut() -> bool) {
        let deadline = std::time::Instant::now() + Duration::from_secs(10);
        while !done() {
            assert!(std::time::Instant::now() < deadline, "{what}");
            std::thread::sleep(Duration::from_millis(10));
        }
    }

    /// Fill the pipe, so that the writer is inside a write that does not return.
    fn stick(control: &ControlMode) {
        control.send_bytes("%0", &[b'x'; 256 * 1024]).unwrap();
        until("the writer never took the first input", || {
            lock(&control.outgoing.0).waiting.is_empty()
        });
    }

    #[test]
    fn a_full_queue_refuses_input_whole_and_still_takes_a_command() {
        let (_dir, control) = stand_in("exec sleep 60");
        stick(&control);
        let held = || {
            let queue = lock(&control.outgoing.0);
            (queue.input, queue.commands, queue.waiting.len())
        };
        let paste = vec![b'x'; MAX_QUEUED_INPUT / 16 * 5];
        control.send_bytes("%0", &paste).unwrap();
        let before = held();
        let refused = control.send_bytes("%0", &paste);
        assert!(matches!(refused, Err(ControlError::NotSent)));
        // It would fit, and it would run the line the paste belonged to.
        let enter = control.send_bytes("%0", b"\r");
        assert!(matches!(enter, Err(ControlError::NotSent)));
        assert_eq!(held(), before, "part of what was refused was queued");
        // Beside the paste this is past what input may hold.
        control
            .command_with(&"a".repeat(MAX_QUEUED_COMMANDS - 50), |_| {})
            .unwrap();

        // Two commands as one, where only the first would fit.
        let first = "a".repeat(MAX_QUEUED_COMMANDS - held().1 - 1);
        let before = held();
        let refused = control.command_pair((&first, |_| {}), ("b", |_| {}));
        assert!(matches!(refused, Err(ControlError::NotSent)));
        assert_eq!(held(), before, "half of a refused pair was queued");
    }

    #[test]
    fn a_command_that_ran_out_of_time_unsent_is_never_sent() {
        // Its stdout stays open beside the file, or the connection would end there.
        let (dir, control) = stand_in(
            r#"cd "$(dirname "$0")"
while [ ! -e go ]; do sleep 0.1; done
exec 3>&1
exec cat > read"#,
        );
        stick(&control);
        let answer = control.command("kill-window -t @1");
        assert!(matches!(answer, Err(ControlError::NotSent)), "{answer:?}");
        // The client reads again, and is sent what was queued after that command and not it.
        control.command_with("after-it", |_| {}).unwrap();
        std::fs::write(dir.path().join("go"), "").unwrap();
        let read = || std::fs::read_to_string(dir.path().join("read")).unwrap_or_default();
        until("the client was sent nothing after it", || {
            read().ends_with("\nafter-it\n")
        });
        assert!(!read().contains("kill-window"));
    }

    #[test]
    fn dropping_a_connection_ends_a_writer_the_client_holds_up() {
        let (_dir, control) = stand_in("exec sleep 60");
        stick(&control);
        let outgoing = Arc::downgrade(&control.outgoing);
        drop(control);
        until("the writer or the reader is still there", || {
            outgoing.strong_count() == 0
        });
    }

    #[test]
    fn a_write_that_fails_ends_the_connection_and_answers_who_waits() {
        // Its stdin is closed while it runs on, so only the write can notice.
        let (_dir, control) = stand_in("exec sleep 60 <&-");
        let (send, answer) = mpsc::channel();
        until("no write failed", || {
            let send = send.clone();
            let sent = control.command_with("list-windows", move |reply| {
                let _ = send.send(reply);
            });
            sent.is_err()
        });
        let answer = answer.recv_timeout(Duration::from_secs(5)).unwrap();
        assert!(matches!(answer, Err(ControlError::Ended(_))), "{answer:?}");
        until("the connection's end was not said", || control.is_ended());
        assert!(lock(&control.child).try_wait().unwrap().is_some());
    }

    #[test]
    fn sh_quote_keeps_a_quote_inside_one_word() {
        assert_eq!(sh_quote("it's; rm -rf ~"), "'it'\\''s; rm -rf ~'");
    }

    #[test]
    fn a_control_client_on_a_host_is_tmux_run_by_ssh_with_a_ten_second_connect_and_no_agent_forwarding(
    ) {
        let spec = Attach {
            session: "tervin-t1".to_string(),
            via: Some("build-box".to_string()),
            ..Attach::default()
        };
        let (program, args) =
            control_argv(&spec, Path::new("tmux"), Path::new("/usr/bin/ssh")).unwrap();
        assert_eq!(program, PathBuf::from("/usr/bin/ssh"));
        let args: Vec<String> = args
            .iter()
            .map(|a| a.to_string_lossy().into_owned())
            .collect();
        assert_eq!(
            args,
            [
                "-T",
                "-o",
                "ConnectTimeout=10",
                "-o",
                "StrictHostKeyChecking=yes",
                "-o",
                "ServerAliveInterval=15",
                "-o",
                "ServerAliveCountMax=4",
                "build-box",
                "'tmux' '-C' 'attach-session' '-t' '=tervin-t1'"
            ]
        );
        assert!(!args.iter().any(|a| a == "-A"), "no agent is forwarded");
    }

    fn on(alias: &str, session: &str) -> Attach {
        Attach {
            session: session.to_string(),
            via: Some(alias.to_string()),
            ..Attach::default()
        }
    }

    #[test]
    fn a_word_a_hosts_login_shell_could_read_two_ways_is_refused() {
        // fish reads `\'` inside single quotes as an escaped quote, so these would end the
        // word early there even though POSIX sh keeps them whole.
        for session in ["demo\\'; echo CHECK #", "a'b", "a\\b", "a!b", "a\nb"] {
            let refused = control_argv(
                &on("build-box", session),
                Path::new("tmux"),
                Path::new("ssh"),
            );
            assert!(
                matches!(refused, Err(ControlError::Refused(_))),
                "{session:?} was not refused"
            );
        }
    }

    #[test]
    fn only_a_plain_config_alias_names_the_host() {
        // A destination ssh parses for itself would pick a user, host or port nobody wrote.
        for alias in [
            "",
            "-oProxyCommand=x",
            "ssh://me@192.0.2.1:2222",
            "me@box",
            "box:22",
            "a b",
        ] {
            let refused = control_argv(&on(alias, "s"), Path::new("tmux"), Path::new("ssh"));
            assert!(
                matches!(refused, Err(ControlError::Refused(_))),
                "{alias:?}"
            );
        }
        assert!(control_argv(
            &on("build-box.lan_2", "s"),
            Path::new("tmux"),
            Path::new("ssh")
        )
        .is_ok());
    }

    #[test]
    fn a_session_on_a_host_is_attached_by_its_exact_name_and_never_a_prefix() {
        let (_, args) = control_argv(
            &on("build-box", "tervin-T1"),
            Path::new("tmux"),
            Path::new("ssh"),
        )
        .unwrap();
        let remote = args.last().unwrap().to_string_lossy().into_owned();
        assert!(remote.ends_with("'-t' '=tervin-T1'"), "{remote}");
    }

    #[test]
    fn the_ssh_child_keeps_only_what_ssh_needs_so_send_env_has_nothing_to_send() {
        let inherited = [
            ("HOME", "/Users/me"),
            ("PATH", "/usr/bin"),
            ("SSH_AUTH_SOCK", "/tmp/agent"),
            ("LANG", "en_GB.UTF-8"),
            ("LC_PRIVATE", "example"),
            ("ANTHROPIC_API_KEY", "secret"),
        ]
        .map(|(k, v)| (OsString::from(k), OsString::from(v)));
        let kept: Vec<String> = ssh_env(inherited)
            .into_iter()
            .map(|(k, _)| k.to_string_lossy().into_owned())
            .collect();
        assert_eq!(kept, ["HOME", "PATH", "SSH_AUTH_SOCK"]);
    }

    #[test]
    fn a_missing_ssh_is_named_as_ssh() {
        let text = ssh_or_refusal(&Located::NotInstalled)
            .unwrap_err()
            .to_string();
        assert!(text.contains("`ssh` is not installed"), "{text}");
    }

    #[test]
    fn a_control_client_with_no_host_is_todays_local_child() {
        let spec = Attach {
            session: "s".to_string(),
            ..Attach::default()
        };
        let (program, args) =
            control_argv(&spec, Path::new("/bin/tmux"), Path::new("/usr/bin/ssh")).unwrap();
        assert_eq!(program, PathBuf::from("/bin/tmux"));
        assert_eq!(args, ["-C", "attach-session", "-t", "s"]);
    }

    #[test]
    fn octal_escapes_decode_to_the_bytes_tmux_meant() {
        // The escapes a real tmux 3.7c was observed emitting: ESC, CR, LF, BS, and
        // the backslash itself as \134.
        assert_eq!(
            decode_output(b"\\033[1m\\015\\012\\010\\134rest"),
            b"\x1b[1m\r\n\x08\\rest"
        );
    }

    #[test]
    fn a_backslash_not_forming_an_octal_escape_survives_literally() {
        // A hostile or truncated stream must corrupt nothing beyond itself: no byte
        // invented, no byte dropped.
        assert_eq!(decode_output(b"a\\x41b"), b"a\\x41b");
        assert_eq!(decode_output(b"tail\\"), b"tail\\");
        assert_eq!(decode_output(b"two\\40z"), b"two\\40z");
        // Three octal digits above 0o377 are not a byte, so they are not treated as one.
        assert_eq!(decode_output(b"\\777"), b"\\777");
    }

    #[test]
    fn utf8_and_high_bytes_pass_through_untouched() {
        // Observed on the wire: é arrives as its two raw bytes, and a lone 0x80 —
        // invalid UTF-8 — arrives raw too. Decoding must not be a string operation.
        assert_eq!(decode_output("é".as_bytes()), "é".as_bytes());
        assert_eq!(decode_output(&[b'x', 0x80, b'y']), &[b'x', 0x80, b'y']);
    }

    #[test]
    fn an_envelope_closes_only_on_its_own_number() {
        let mut parser = Parser::new();
        assert_eq!(parser.feed(b"%begin 1700000000 42 0"), None);
        // A pane whose content happens to contain an %end line for some other
        // command number must not truncate the reply it appears inside.
        assert_eq!(parser.feed(b"%end 1700000000 41 0"), None);
        assert_eq!(parser.feed(b"real line"), None);
        let parsed = parser.feed(b"%end 1700000000 42 0");
        assert_eq!(
            parsed,
            Some(Parsed::Reply(Reply {
                number: 42,
                body: b"%end 1700000000 41 0\nreal line".to_vec(),
                error: false,
                asked: false,
            }))
        );
    }

    #[test]
    fn an_error_envelope_is_a_reply_that_says_so() {
        let mut parser = Parser::new();
        assert_eq!(parser.feed(b"%begin 1700000000 7 1"), None);
        assert_eq!(parser.feed(b"no sessions"), None);
        let parsed = parser.feed(b"%error 1700000000 7 1");
        assert_eq!(
            parsed,
            Some(Parsed::Reply(Reply {
                number: 7,
                body: b"no sessions".to_vec(),
                error: true,
                asked: true,
            }))
        );
    }

    #[test]
    fn a_notification_stage_one_does_not_know_is_kept_whole_not_dropped() {
        // `%window-pane-changed` is real 3.7c traffic this module does not classify.
        let mut parser = Parser::new();
        assert_eq!(
            parser.feed(b"%window-pane-changed @0 %1"),
            Some(Parsed::Notification(Notification::Unclassified {
                line: "%window-pane-changed @0 %1".to_string(),
            }))
        );
    }

    #[test]
    fn the_notifications_stage_one_maps_parse_to_their_fields() {
        let mut parser = Parser::new();
        assert_eq!(
            parser.feed(b"%output %3 hi\\015"),
            Some(Parsed::Notification(Notification::Output {
                pane: "%3".to_string(),
                bytes: b"hi\r".to_vec(),
            }))
        );
        assert_eq!(
            parser.feed(b"%window-renamed @0 a name with spaces"),
            Some(Parsed::Notification(Notification::WindowRenamed {
                window: "@0".to_string(),
                name: "a name with spaces".to_string(),
            }))
        );
        assert_eq!(
            parser.feed(b"%exit"),
            Some(Parsed::Notification(Notification::Exit { reason: None }))
        );
        assert_eq!(
            parser.feed(b"%session-changed $0 probe"),
            Some(Parsed::Notification(Notification::SessionChanged {
                session: "$0".to_string(),
                name: "probe".to_string(),
            }))
        );
    }

    #[test]
    fn a_killed_window_is_heard_under_both_spellings_tmux_uses() {
        // `kill-window` on the attached session arrives as `%unlinked-window-close`
        // on a real 3.7c; `%window-close` is the documented sibling. A host that
        // listened for only one would keep a tab for a window tmux already ended.
        let mut parser = Parser::new();
        for line in [&b"%window-close @2"[..], &b"%unlinked-window-close @2"[..]] {
            assert_eq!(
                parser.feed(line),
                Some(Parsed::Notification(Notification::WindowClose {
                    window: "@2".to_string(),
                }))
            );
        }
    }

    #[test]
    fn the_capability_is_partial_with_the_note_when_tmux_exists_and_unsupported_with_a_reason_when_not(
    ) {
        // The honesty rule as a type: both arms carry their sentence, and neither is
        // a bare level.
        match capability_for(&Located::OnPath(PathBuf::from("/usr/bin/tmux"))) {
            CapabilityLevel::Partial { note } => {
                for named in ["tmux 3.7c", "tmux 3.8a", "9,900", "Command cards", "detach"] {
                    assert!(note.contains(named), "the note no longer names {named}");
                }
            }
            other => panic!("expected Partial, got {other:?}"),
        }
        // Found only through the login shell is still found, and control mode runs it
        // from there. An arm that read this as absent would hide the feature on every
        // Finder-launched bundle with a Homebrew tmux — which is most of them.
        assert!(
            capability_for(&Located::OnLoginPath(PathBuf::from(
                "/opt/homebrew/bin/tmux"
            )))
            .is_usable(),
            "a tmux found on the login shell's PATH is a tmux control mode can run"
        );
        match capability_for(&Located::NotInstalled) {
            CapabilityLevel::Unsupported { reason } => {
                assert!(
                    reason.contains("install tmux"),
                    "the reason stopped saying what to do: {reason}"
                );
            }
            other => panic!("expected Unsupported, got {other:?}"),
        }
    }

    #[test]
    fn a_login_shell_that_did_not_answer_is_never_reported_as_a_tmux_that_is_not_there() {
        // The case the whole `Located` argument exists for. Absent from the PATH this
        // process inherited, with the login shell's PATH unread — so nothing has been
        // established about whether tmux is installed, and a user with a Homebrew tmux
        // and sessions running in it is in exactly this state on a Finder-launched
        // bundle whose shell probe failed.
        let unproven = Located::Unproven {
            reason: "$SHELL is not set".to_string(),
        };
        let CapabilityLevel::Unsupported { reason } = capability_for(&unproven) else {
            panic!("control mode cannot run without a path, so the level is still Unsupported");
        };

        // What it must not say, and both halves matter. "Not found on either PATH" is a
        // claim about a search that did not happen; "install tmux" is advice to someone
        // who may have installed it already, on a machine where the install is not what
        // is wrong.
        assert!(
            !reason.contains("install tmux"),
            "an unproven absence was given the advice for an established one: {reason}"
        );
        assert!(
            !reason.contains("was not found on either PATH"),
            "an unchecked PATH was reported as a checked one: {reason}"
        );
        // And what it must: that the second search did not happen, in whose words, and
        // the thing that would let it happen.
        assert!(
            reason.contains(tervin_core::binaries::ABSENCE_NOT_ESTABLISHED),
            "the reason no longer says the absence was not established: {reason}"
        );
        assert!(
            reason.contains("$SHELL is not set"),
            "the reason the probe failed is dropped: {reason}"
        );
        assert!(
            reason.contains("Open Tervin from a terminal"),
            "the reason stopped saying what would answer the question: {reason}"
        );
    }

    #[test]
    fn the_attach_refusal_says_the_same_thing_the_capability_says() {
        // Two surfaces, one fact. They were separate sentences and both were the wrong
        // one; a user who reads "not found on either PATH" in Connections and then
        // something else again when the attach fails is reading two answers to the same
        // question — and on the unproven machine both answers are about a search that
        // did not happen.
        for found in [
            Located::NotInstalled,
            Located::Unproven {
                reason: "the login shell did not answer in time".to_string(),
            },
        ] {
            let Err(ControlError::Spawn(said)) = binary_or_refusal(&found) else {
                panic!("{found:?} resolves to no path, so an attach cannot start anything");
            };
            assert_eq!(
                said,
                capability_for(&found).note().unwrap_or_default(),
                "the attach path is writing its own sentence again"
            );
        }
        // And a resolution is passed straight through, whichever PATH answered.
        let tmux = PathBuf::from("/opt/homebrew/bin/tmux");
        assert_eq!(
            binary_or_refusal(&Located::OnLoginPath(tmux.clone())).ok(),
            Some(tmux)
        );
    }
}
