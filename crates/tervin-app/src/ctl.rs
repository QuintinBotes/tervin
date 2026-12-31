//! The external control socket: `ctl.sock`, off by default, gated when on.
//!
//! Slices 32.1a and 32.1b. Tervin can be driven by agents inside it and, until this
//! module, by nothing outside it. This is the deliberate opening: a Unix socket in the
//! private socket directory, speaking one JSON object per line. Four verbs act — list
//! the panes, read a Block, put text at a prompt, ask the window for a tab — and the
//! gate is the differentiator, not an apology: every submitted command passes the same
//! `RulesEngine` every trigger passes, as its own actor, and lands in the same audit
//! table — which is what none of the terminals that expose forty ungated verbs can
//! say about theirs.
//!
//! Both ends live here: the server, and at the bottom the `tervin ctl` client the
//! manual page documents — one file, so the wire has one home and the constants that
//! spell the verbs are the ones both ends use.
//!
//! ## Reading and acting are two different questions
//!
//! Nine more verbs answer and never act: `wait-block`, `list-blocks`, `try-command`,
//! `list-threads`, `read-thread`, `read-plan`, `list-runs`, `disclosure` and `list-approvals`. They are ungated for the reason [`read_block`] is —
//! nothing reaches a pane, and a process that can connect to a 0600 socket in a 0700
//! directory can read the database file itself — so the thing that bounds them is not
//! the gate but [`crate::disclosure`], which is the one place deciding what a reader
//! outside is shown at all.
//!
//! That split is the whole design of the read surface. **Reading is free and acting is
//! gated**, and the reason they can be treated so differently is that reading is bounded
//! by *what is served* rather than by *what is decided*: a verb that cannot act cannot be
//! denied, so making it safe is a question about fields rather than about policy. What is
//! served is structured state — a Thread, a plan's steps, a ledger row, a refusal — and
//! never the contents: no scrollback, no file contents, no environment. `disclosure` is
//! that table, answered on request, so a script is told what it is not being shown rather
//! than reading a short answer as a complete one.
//!
//! `contribute` and `read-form` cannot act either. They need a live sidecar nonce, both to
//! supply the name Tervin draws and to return a form answer only to the launch that asked.
//!
//! ## One switch, two transports
//!
//! `ctl.enabled` is what the Bridge toggle writes, and since slice 34.1d it is the
//! answer both external routes read. The socket needs no check of its own — while the
//! setting is off nothing is bound, so there is nothing to connect to. The AppleScript
//! handlers cannot work that way: they are registered once during setup and macOS goes
//! on delivering Apple events to them for the life of the process, so they ask
//! [`is_enabled`] on every verb and refuse with [`SWITCHED_OFF`]. Without that the
//! dictionary was a second, ungated door onto [`open_tab`] while Settings said the
//! surface was off.
//!
//! One switch means one thing drawn for it. The Bridge toggle reads
//! [`CtlStatus::enabled`] — this same row — and not whether a socket happens to be
//! bound, because the two part company in every state where the bind failed and the row
//! survived it, and in that state a box drawn from the socket denies a capability the
//! Apple event route still has.
//!
//! ## Refusing a held request, and only refusing it
//!
//! `answer` is the one verb that decides a permission (spec 030), and it takes `deny` and
//! nothing else: a grant over the socket waits on a confirmation an agent cannot give, the
//! owner's decision of 2026-11-07. Any other outcome is refused before a request is read.
//! The denial runs [`crate::commands::resolve_request`], the decision every surface in the
//! window runs, through [`CtlDeps::deny`], a closure that takes an id and an actor and no
//! outcome, so a grant cannot be expressed on this path at all. Its reason names the tool
//! rather than leaving the engine's "Denied by the user.", so the audit row says who refused.
//! Whether the agent reads that sentence is its host's: Claude Code is handed it as written
//! by its permission prompt, and after "Denied by Tervin Rules:" by its hook; an ACP agent
//! reads it on a refused `terminal/create` or file write, and an ACP permission reply
//! carries only the option chosen.
//!
//! Any process the socket admits can refuse any Thread's held request, and the `tool` it
//! names is its own claim, stored as sent: a label, not an identity.
//!
//! ## What connecting proves, and what it does not
//!
//! The socket directory is 0700 and the socket itself 0600, so a connection proves
//! the caller runs as this user. It proves nothing else: the `tool` a request names
//! is a self-report, and [`ActionContext::external`] frames it so it can never read
//! as the user or an agent in the audit table.
//!
//! Which of those callers is answered is the access mode, [`Mode`], read on every line before
//! it is parsed: by default only a program whose parent chain passes the process Tervin started
//! in one of its panes ([`crate::peer`]), and under `same-user` any of them. [`admit`] says how
//! each caller was judged, and that sentence is the `detail` of every `requested` row an acting
//! verb writes. It is a narrowing, not a boundary: a program running as the user can type into a
//! pane, and a connection two processes share is judged by whichever used it last.
//!
//! ## The picker rule, one layer down
//!
//! The fill form of `send-text` types at the prompt and sends no Return of its own (`--submit` sends what clears the line, the text, then 0x0D): a payload carrying
//! `\r` or `\n` is refused whole, never trimmed, because a silently shortened send is the
//! paste-truncation defect one layer up. That refusal holds for `submit: true` as
//! well — the gate evaluates one command, so one command is what may be sent, and the
//! trailing return is appended here after the rules have answered, the way
//! `steprunner` appends it for a consented sequence (zsh and bash get none: Tervin's hook takes
//! the command and runs it, see [`clearing`]). Every *other* control character
//! is refused with them, because a return is not the only byte that runs a line: a
//! prompt reads C0 as editing commands, and `0x0F` is accept-line in both bash and
//! zsh.
//!
//! The other half of that promise is what a submit does to the line it lands on. The
//! gate reads one command and the audit records that command as allowed, so the
//! command has to be the whole line — [`clearing`] is written first, and it carries
//! both the reason and the one case it does not cover.
//!
//! The rule's safeguard is that the text lands where the user reads it, so the one pane
//! it cannot cover is a pane whose pty has stopped echoing. Both forms are refused
//! there — see [`SECURE_INPUT_REFUSAL`] — which is the same fact the window's broadcast
//! fan-out stops on and the same one `commands::save_scrollback` refuses a screen for.
//!
//! ## Shape
//!
//! Modeled on the Claude Code hook socket in `agent-runtime/src/claude/hooks.rs` —
//! a `tokio::net::UnixListener`, a bounded read, one task per connection — and not on
//! the daemon codec, because this surface carries control and never terminal bytes.
//! [`CtlServer`] takes its dependencies as narrow closures rather than a
//! `tauri::AppHandle`, so `tests/external_control.rs` serves a real socket without a
//! webview anywhere in the process.

use std::os::fd::AsRawFd;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use terminal_core::process::ChildProcess;

use block_engine::Store;
use rules_engine::{ActionContext, ApprovalOutcome, Decision, RulesEngine};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use shell_integration::ShellAliases;
use tervin_core::BlockId;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};

use crate::commands::Unplaced;
use crate::state::{AppState, CTL_KEY};

mod acting;
pub mod agents;
pub(crate) mod ask;
mod browse;
pub mod command_line;
pub use ask::{Asks, News, Notify, Withdraw};
pub(crate) use browse::SHOWN_NOT_KEPT;
pub mod discovery;
pub mod kept;
mod keys;
pub mod parity;
pub mod screen;
pub mod screen_wait;
pub mod splits;
pub mod stand_in;
pub mod teams;
mod tmux_words;
pub mod watch;
pub mod windows;

/// The socket's file name. `paths::SOCKET_NAME_BUDGET` allows 20 bytes for a name and
/// its separator; this is 9.
pub const SOCKET_NAME: &str = "ctl.sock";

/// Where the socket lives when it is served at all.
pub fn socket_path() -> PathBuf {
    tervin_core::paths::socket_dir().join(SOCKET_NAME)
}

/// The event `open-tab` hands to the window, carrying `{ "cwd": string | null }`.
///
/// Emitted with a cwd the containment rule has already accepted — the same rule a
/// `tervin://project` link passes — so the listener has nothing left to decide about
/// the path. The listener is in `App.tsx`, which opens a tab with a pane in that
/// directory; the verb's reply still claims only that the request was handed to the
/// window, because whether a tab appeared is the window's to know.
pub const OPEN_TAB_EVENT: &str = "ctl://open-tab";

/// Longest request line accepted, in bytes.
///
/// A request is a verb and at most one command line, so real ones are hundreds of
/// bytes; 1 MiB is orders of magnitude past that. The bound exists because anything
/// running as this user can reach the socket, and an unterminated write must not be
/// able to grow the buffer without limit — the same reason the hook socket bounds its
/// reads.
pub(crate) const MAX_LINE_BYTES: usize = 1024 * 1024;

/// What clears whatever is already at the prompt, written before an allowed command.
///
/// The gate evaluates one line and the audit records that line as allowed. Without
/// this the shell runs it *appended to* whatever was sitting at the prompt — the
/// user's own half-typed command, or the text an earlier ungated fill put there — and
/// `rm -rf ~ #` left on the line turns an allowed `ls` into `rm -rf ~ #ls`. The two
/// audit rows would then name a command that never ran and say nothing about the one
/// that did, which is the record this whole module exists to be able to trust.
///
/// `0x15` alone leaves whatever was right of the cursor in bash, fish and PSReadLine, which is text
/// the rules never read (#936), so end of line, `0x05`, comes first. In zsh both of those are about
/// one line of what can be several, and end of line pressed at the end of one goes to the next, so
/// kill-buffer, `0x18 0x0b`, comes before them. bash binds nothing to that and ignores it.
///
/// Those are the default Emacs-style keys, and in vi mode or rebound they clear nothing. So zsh and
/// bash bind a key of Tervin's own in every keymap, their hooks say at each prompt whether it is
/// in place, and [`clear_line`] sends the command only once the shell has answered it. Where it is not
/// in place the submit is refused. The Emacs keys are for the other shells, whose hooks bind
/// nothing.
///
/// Those two do not get the command as typing either, which a binding such as `jj` would read
/// (#942): a second key of Tervin's own takes it, and the hook runs it without a Return.
///
/// Not sent to a shell known to be fish, where `0x18` copies the line to the clipboard. Before a pane's
/// first command its shell is not known, and it is sent: a line nobody decided on would be worse.
///
/// The person's unfinished line is lost, and Tervin does not refuse instead because it cannot
/// know there is one: no shell reports its edit buffer, and what was written to the pty since the
/// prompt says nothing (a typed line can be erased, and history or a completion puts one there).
///
/// shortcut: in fish, Nushell or PowerShell a line left at a prompt in vi mode, or with these keys
/// rebound, is not cleared and runs with the one sent; their hooks need a key as the others have.
fn clearing(pane: &PaneRow) -> Result<Clearing, String> {
    type Keys = &'static [u8];
    let (keys, asks, takes): (Keys, Keys, Option<(Keys, Keys)>) =
        match (pane.clear_key.as_deref(), pane.shell.as_deref()) {
            // Twice: a key waiting for the next one, such as `^V`, takes the first.
            (Some("zsh-takes"), _) => (
                b"\x1b[7373~\x1b[7373~",
                b"\x1b[7373~\x1b[7373~",
                Some((ZSH_TAKES, b"\x1e")),
            ),
            // Three times: that, and in vi command mode the next only goes back to inserting.
            (Some("bash-takes"), _) => (
                b"\x18\x1e\x18\x1e\x18\x1e",
                b"\x18\x1e\x18\x1e\x18\x1e\x18\x1f",
                // The end, and the key that runs what was taken. The hook binds that one only then.
                Some((BASH_TAKES, b"\x1e\x18\x00")),
            ),
            (Some(_), _) | (None, Some("zsh" | "bash")) => {
                return Err(format!(
                "the shell in pane {} does not have the key Tervin empties its line with (another \
                 key binding is in its place, line editing is off, or the shell started before \
                 Tervin was updated), so what is typed there could run with the command",
                pane.id
            ))
            }
            (None, Some("fish")) => (b"\x05\x15", b"", None),
            (None, _) => (b"\x18\x0b\x05\x15", b"", None),
        };
    Ok(Clearing { keys, asks, takes })
}

/// The key each hook takes a command with.
const ZSH_TAKES: &[u8] = b"\x1b[7374~";
const BASH_TAKES: &[u8] = b"\x18\x1d";

/// Whether `data` has a command run with one of those keys, and so with no Return in it.
pub(crate) fn runs_a_line(data: &[u8]) -> bool {
    [ZSH_TAKES, BASH_TAKES]
        .iter()
        .any(|key| data.windows(key.len()).any(|at| at == *key))
}

/// What [`clearing`] answers.
struct Clearing {
    /// Written before the command, in the same write.
    keys: &'static [u8],
    /// Written first, for the shell to answer that its line is empty; empty where it cannot.
    asks: &'static [u8],
    /// Before and after the command, where the shell's hook takes it and runs it itself (#942).
    takes: Option<(&'static [u8], &'static [u8])>,
}

/// The most zsh is sent as one line. It keeps where each word of a line starts in 16 bits, so with a
/// word past 32,767 it reads its history from the wrong place and, now and then, dies of it: zsh 5.9
/// was seen to, with nothing of Tervin's loaded. Under that by room for what it adds of its own.
const ZSH_LINE_BYTES: usize = 32_000;

/// Whether zsh would count `text` past that. It stores some bytes outside ASCII as two.
fn too_long_for_zsh(text: &str) -> bool {
    text.len() + text.bytes().filter(|b| !b.is_ascii()).count() > ZSH_LINE_BYTES
}

/// How long a shell is given to answer that its line is empty, and then that it took the command.
/// [`REPLY_TIMEOUT`] has room for both.
const CLEARED_WITHIN: std::time::Duration = std::time::Duration::from_secs(2);

/// Have the shell in `pane_id` empty its line for `text` and answer that it did, where it can, and
/// give back what to write before the command. Written again there, because a key can be pressed in between.
///
/// An error is why not, as the end of a sentence, and the sentence that says what was written.
fn clear_line(
    deps: &CtlDeps,
    pane_id: &str,
    cwd: &str,
    host: &str,
    text: &str,
) -> Result<Emptied, (String, &'static str)> {
    const NOTHING: &str = "Nothing was sent";
    // A key written to anything but a prompt is input to a program.
    if let Some(why) = ask::line_unfit(deps, pane_id, cwd, host) {
        return Err((why, NOTHING));
    }
    let row = || (deps.panes)().into_iter().find(|p| p.id == pane_id);
    let Some(pane) = row() else {
        return Err((format!("pane {pane_id} is no longer open"), NOTHING));
    };
    if pane.clear_key.as_deref() == Some("zsh-takes") && too_long_for_zsh(text) {
        let why = "zsh can crash on a line this long, so it has to be shorter or in a script";
        return Err((why.to_string(), NOTHING));
    }
    let clearing = clearing(&pane).map_err(|why| (why, NOTHING))?;
    if clearing.asks.is_empty() {
        return Ok(Emptied {
            clearing,
            answered: false,
            sent: NOTHING,
        });
    }
    (deps.pane_write)(pane_id, clearing.asks)
        .map_err(|e| (format!("the pane could not be written: {e}"), NOTHING))?;
    let until = std::time::Instant::now() + CLEARED_WITHIN;
    while std::time::Instant::now() < until {
        if row().is_some_and(|now| now.cleared > pane.cleared) {
            return Ok(Emptied {
                clearing,
                answered: true,
                sent: ONLY_KEYS,
            });
        }
        std::thread::sleep(std::time::Duration::from_millis(5));
    }
    Err((
        format!(
            "the shell in pane {pane_id} did not answer that its line is empty (a search or another \
             mode of its line editor may be open there)"
        ),
        ONLY_KEYS,
    ))
}

const ONLY_KEYS: &str = "Only the keys that empty the line were sent, and not the command";

/// A line [`clear_line`] had emptied.
struct Emptied {
    clearing: Clearing,
    answered: bool,
    /// What a refusal after this says was written.
    sent: &'static str,
}

impl Emptied {
    /// What runs `text` on that line, in one write, and the token its shell answers with where the
    /// hook takes the command. No Return then: were the key gone, the command would only be typed.
    fn running(&self, text: &str) -> (Vec<u8>, Option<String>) {
        let mut bytes = self.clearing.keys.to_vec();
        let Some((before, after)) = self.clearing.takes else {
            bytes.extend_from_slice(text.as_bytes());
            bytes.push(b'\r');
            return (bytes, None);
        };
        let token = uuid::Uuid::new_v4().simple().to_string();
        bytes.extend_from_slice(before);
        bytes.extend_from_slice(format!("{token} {} {text}", text.len()).as_bytes());
        bytes.extend_from_slice(after);
        (bytes, Some(token))
    }

    /// Why the answer does not count any more: it was about a prompt that has been left, and at
    /// the next one the key can be gone.
    fn gone(&self, deps: &CtlDeps, pane_id: &str) -> Option<String> {
        let answers = (deps.panes)()
            .into_iter()
            .find(|p| p.id == pane_id)
            .map_or(0, |p| p.cleared);
        (self.answered && answers == 0)
            .then(|| format!("pane {pane_id} came to another prompt after its line was emptied"))
    }
}

/// What the shell said of a command written with [`Emptied::running`].
#[derive(PartialEq)]
enum Taken {
    /// It accepted that line and no other. Every shell that is not asked is here too.
    Ran,
    /// It did not, and ran nothing.
    Refused,
    /// It has not said, so it may still run it.
    Unknown,
}

const NOT_TAKEN: &str = "the shell could not run exactly that line: it did not arrive whole, a \
     widget of yours changed it or an alias, or a readonly variable of yours is in the way. Nothing ran";

const UNKNOWN: &str = "the shell did not answer that it took the command, so Tervin cannot tell \
     whether it ran. Read the pane before you send it again";

/// What it has said by now.
fn answered(deps: &CtlDeps, pane_id: &str, token: Option<&str>) -> Taken {
    let Some(token) = token else {
        return Taken::Ran;
    };
    let said = (deps.panes)()
        .into_iter()
        .find(|p| p.id == pane_id)
        .and_then(|p| p.taken);
    match said.as_deref().and_then(|said| said.split_once('.')) {
        Some(("ran", of)) if of == token => Taken::Ran,
        Some((_, of)) if of == token => Taken::Refused,
        _ => Taken::Unknown,
    }
}

/// What it has said once it says something, or by the end of `wait`.
fn taken(deps: &CtlDeps, pane_id: &str, token: Option<&str>, wait: std::time::Duration) -> Taken {
    let until = std::time::Instant::now() + wait;
    loop {
        let said = answered(deps, pane_id, token);
        if said != Taken::Unknown || std::time::Instant::now() >= until {
            return said;
        }
        std::thread::sleep(std::time::Duration::from_millis(5));
    }
}

/// Go on listening to a shell that has not said, for as long as the ledger could still take a Block
/// for this submit's. One that says after all that it ran nothing gives up its claim to the next
/// Block of the same line, which is whoever typed it.
///
/// shortcut: a line typed ahead of that answer can start before it is read here, milliseconds;
/// settle it where the marks are read if somebody meets that.
fn withdraw_if_refused_late(
    deps: &CtlDeps,
    pane_id: &str,
    token: Option<String>,
    dispatch: u64,
    ticket: Option<u64>,
) {
    let (deps, pane_id) = (deps.clone(), pane_id.to_string());
    std::thread::spawn(move || {
        if taken(&deps, &pane_id, token.as_deref(), LISTENED_FOR) == Taken::Refused {
            deps.origins.withdraw(dispatch);
            if let Some(ticket) = ticket {
                deps.blocks.withdraw(ticket);
            }
        }
    });
}

/// Past the seconds a dispatch can be claimed for (`crate::origin`).
const LISTENED_FOR: std::time::Duration = std::time::Duration::from_secs(10);

/// What `send-text` answers when the pane's pty is not echoing what it reads.
///
/// The picker rule's safeguard is that a fill lands at your prompt, where you read it
/// before anything runs it. At an unechoed read there is no line to read: the bytes are
/// invisible, and the process waiting on them is one whose next act is to decide with
/// the answer — `sudo`, `ssh`, a credential helper. So both forms are refused, the fill
/// as much as the submit, and the submit is refused before the rules are consulted: the
/// trailing return an allowed command earns *is* the answer at a `read`, so `Allow` is
/// the verdict that does the damage and asking first would not have helped.
///
/// Refused whole rather than queued until the prompt closes, for the reason a held
/// approval is refused above: the socket is synchronous, and text delivered later would
/// arrive at a line nobody is expecting it on and with nobody still waiting to be told.
pub(crate) const SECURE_INPUT_REFUSAL: &str = "This pane is reading input it does not echo (a \
     password prompt), so nothing was sent. Send it again once the prompt is answered.";

/// What an external verb is told when external control is switched off.
///
/// Only the Apple event route needs it. `tervin ctl` finds nothing bound while the
/// switch is off — the socket is the gate, and [`NOT_SERVING`] is what the client says
/// about the absence — but AppleScript handlers are registered once at startup and
/// macOS keeps delivering to them whatever the setting later says, so that transport
/// has to ask [`is_enabled`] itself and refuse in words.
///
/// Naming the switch is the whole of the sentence's job. `osascript` prints a script
/// error string and exits non-zero, so this is the only thing a script author sees, and
/// a refusal they cannot act on is the silent dead end the design rules reject.
pub const SWITCHED_OFF: &str = "External control is off, so Tervin did nothing. It is the same \
     switch the tervin ctl command needs: turn on external control under Settings, in Bridge.";

/// One row of `list-panes`. Built by [`AppState::ctl_pane_rows`], which documents why
/// `alive` has three values.
#[derive(Debug, Clone, Serialize)]
pub struct PaneRow {
    pub id: String,
    /// The last title the program announced, or absent — never invented.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    pub cwd: String,
    /// `true`: no exit observed and one would have been delivered. `false`: this
    /// process watched the exit. `null`: the supervisor was lost, nothing observed.
    pub alive: Option<bool>,
    /// Why nothing is claimed, when `alive` is `null`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub supervisor_lost: Option<String>,
    /// The window holding the pane: `main`, or `quick` for the quick terminal.
    pub window: String,
    /// The host the shell reports, so a line meant for a remote pane is put to the rules as
    /// remote. Not listed: `list-panes` never named it.
    #[serde(skip)]
    pub host: String,
    /// Why a line submitted now could not be said to run in `cwd`. Not listed, as `host` is not.
    #[serde(skip)]
    pub unplaced: Option<Unplaced>,
    /// The shell its last command ran in, for [`clearing`]. Not listed either.
    #[serde(skip)]
    pub shell: Option<String>,
    /// `block_engine::BlockBuilder::line_clearing`, for [`clearing`]. Not listed either.
    #[serde(skip)]
    pub clear_key: Option<String>,
    #[serde(skip)]
    pub cleared: u64,
    /// `block_engine::BlockBuilder::line_taken`, for [`taken`]. Not listed either.
    #[serde(skip)]
    pub taken: Option<String>,
    /// `block_engine::BlockBuilder::names`, for [`reading`]. Not listed either: what an alias
    /// stands for is the person's.
    #[serde(skip)]
    pub names: Option<Arc<str>>,
}

/// What a shell with one function, `tidy`, says of its names.
#[cfg(test)]
const NAMES_SAID: &str = "7373;aliases=dGlkeQAA;other=;sig=1.2.3";

const NAMES_UNKNOWN: &str =
    "The shell in this pane has not told Tervin its aliases and functions, \
     so what this line runs is not known: it is shown as it was sent.";

/// A line as the rules read it.
#[derive(Clone, PartialEq)]
struct Reading {
    /// With the aliases of the pane put in: the risk of `deploy` is entirely the risk of what
    /// `deploy` is aliased to. As it was sent where that is not certainly what runs.
    line: String,
    /// Why it is not. Then no rule and no earlier approval says yes for the person, who reads this
    /// beside the line, and a rule that denies still denies (#1043).
    unread: Option<String>,
    /// What the aliases Tervin does know make of an unread line, for a rule that denies that.
    also: Option<String>,
}

/// `text` as the shell in `pane` would read it now.
fn reading(deps: &CtlDeps, pane: &PaneRow, text: &str) -> Reading {
    let (names, unread) = pane_names(deps, pane, text);
    let line = names.expand_command_line(text).expanded;
    if unread.is_none() {
        return Reading {
            line,
            unread,
            also: None,
        };
    }
    Reading {
        also: (line != text).then_some(line),
        line: text.to_string(),
        unread,
    }
}

/// The names `pane` said it has, or else the ones Tervin read when it started, and [`Reading`]'s
/// `unread` for `text`.
fn pane_names(deps: &CtlDeps, pane: &PaneRow, text: &str) -> (ShellAliases, Option<String>) {
    match pane.names.as_deref().and_then(ShellAliases::reported) {
        Some(names) => {
            let unread = names.unread_in(text);
            (names, unread)
        }
        // This Mac's names are not that machine's (spec 057 FR-010).
        None if !crate::commands::may_be_here(&pane.host) => {
            (ShellAliases::default(), Some(NAMES_UNKNOWN.to_string()))
        }
        None => ((deps.aliases)(), Some(NAMES_UNKNOWN.to_string())),
    }
}

/// Why a line read as `read` is not written to `pane_id` now, as the end of a sentence: its shell
/// would read `text` as another.
fn reads_otherwise(deps: &CtlDeps, pane_id: &str, text: &str, read: &Reading) -> Option<String> {
    let pane = (deps.panes)().into_iter().find(|p| p.id == pane_id)?;
    let now = reading(deps, &pane, text);
    let known = now.unread.is_none() || read.unread.is_some();
    (now.line != read.line || now.also != read.also || !known).then(|| {
        format!("the aliases or functions of pane {pane_id} changed after Tervin read the line")
    })
}

/// The single door for pane input — the same one `pty_write` uses.
pub type PaneDoor = Arc<dyn Fn(&str, &[u8]) -> anyhow::Result<()> + Send + Sync>;

/// Hand a validated `open-tab` to whoever draws tabs. The path has already passed
/// the containment rule; `None` is "the project root, your choice".
pub type OpenTab = Arc<dyn Fn(Option<&Path>) + Send + Sync>;

/// What the window is handed for an allowed pane or tab verb (#557).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum WindowAct {
    FocusPane,
    FocusTab,
    /// The window holding the pane, brought forward by the host (`windows`).
    FocusWindow,
    /// `ending`: a rule the person wrote allowed ending what runs in it. Without one the
    /// window refuses the close if it sees a command running when the event arrives, since
    /// one may have started after Tervin looked.
    ClosePane {
        ending: bool,
    },
    /// `panes`: the tab's panes as Tervin checked them. The window closes the tab only if they
    /// are still the panes in it, so a pane that joined the tab since is not closed unchecked.
    CloseTab {
        ending: bool,
        panes: Vec<String>,
    },
    /// The name, already cleaned; empty gives the pane back its ordinal.
    RenamePane(String),
    /// The name, already cleaned; empty unpins it so it follows its panes again.
    RenameTab(String),
    /// The group's name, already cleaned; empty takes the tab out of its group (#572).
    GroupTab(String),
    CollapseGroup,
    ExpandGroup,
    /// A notice on the pane (#558): the actor as its title, the text, already cleaned, as its
    /// body, raised through the path a program's OSC 777 takes.
    Notify(String),
    /// A line on the pane's header, already cleaned and capped, drawn as the actor reported it;
    /// empty takes it away (spec 040 T017).
    SetStatus(String),
    /// A pane beside this one (#924), its shell in `cwd`. `token` is the place held for it in
    /// [`splits::Splits`], which the window hands back when the shell starts.
    SplitPane {
        down: bool,
        cwd: PathBuf,
        token: String,
    },
}

/// Most characters a `set-status` line keeps: a header holds a name, a directory and a branch
/// beside it, and a status longer than this would push those off a pane of ordinary width.
pub const MOST_STATUS_CHARS: usize = 80;

impl WindowAct {
    /// The verb as `tervin ctl` spells it, which is also the event's `verb`.
    pub fn verb(&self) -> &'static str {
        match self {
            Self::FocusPane => crate::cli::VERB_FOCUS_PANE,
            Self::FocusTab => crate::cli::VERB_FOCUS_TAB,
            Self::FocusWindow => crate::cli::VERB_FOCUS_WINDOW,
            Self::ClosePane { .. } => crate::cli::VERB_CLOSE_PANE,
            Self::CloseTab { .. } => crate::cli::VERB_CLOSE_TAB,
            Self::RenamePane(_) => crate::cli::VERB_RENAME_PANE,
            Self::RenameTab(_) => crate::cli::VERB_RENAME_TAB,
            Self::GroupTab(_) => crate::cli::VERB_GROUP_TAB,
            Self::CollapseGroup => crate::cli::VERB_COLLAPSE_GROUP,
            Self::ExpandGroup => crate::cli::VERB_EXPAND_GROUP,
            Self::Notify(_) => crate::cli::VERB_NOTIFY,
            Self::SetStatus(_) => crate::cli::VERB_SET_STATUS,
            Self::SplitPane { .. } => crate::cli::VERB_SPLIT_PANE,
        }
    }
}

/// Hand an allowed act to the window holding the pane: the pane id, the actor, the act.
pub type WindowDoor = Arc<dyn Fn(&str, &str, &WindowAct) + Send + Sync>;

/// What a launch asked over the socket came to (spec 040 T020).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Launched {
    /// The agent started: its Thread's id.
    Started(String),
    /// Nothing was started: the refusal's code, never its message, which can carry Git's output.
    NotStarted(String),
    /// The launch reported a problem after its agent may have started: the code.
    Unsure(String),
}

/// Launch a task of a project as an external tool: the project root the rules read, the task id,
/// the tool. See [`task_launcher`].
pub type TaskLauncher = Arc<dyn Fn(&Path, &str, &str) -> Launched + Send + Sync>;

/// Why closing a pane would end something; see [`CtlDeps::occupied`].
pub type Occupied = Arc<dyn Fn(&str) -> Option<String> + Send + Sync>;

/// The panes sharing a pane's tab; see [`CtlDeps::tab_of`].
pub type TabOf = Arc<dyn Fn(&str) -> Option<Vec<String>> + Send + Sync>;

/// The event [`window_emitter`] emits: `{ verb, paneId, name, actor, ending, panes }`.
pub const WINDOW_EVENT: &str = "ctl://window";

/// The `window` closure production uses: [`WINDOW_EVENT`] at the window that owns the pane, or
/// for a notice the path a program's own takes.
pub fn window_emitter(app: tauri::AppHandle, state: Arc<AppState>) -> WindowDoor {
    use tauri::Emitter;
    Arc::new(move |pane_id, actor, act| {
        let pane = tervin_core::PaneId::from_external(pane_id);
        if let WindowAct::Notify(text) = act {
            return crate::commands::raise_program_notice(
                &state,
                &app,
                pane,
                actor.to_string(),
                text.clone(),
            );
        }
        if matches!(act, WindowAct::FocusWindow) {
            return windows::bring_forward(&app, crate::window::owner_of(&state, &pane));
        }
        let name = match act {
            WindowAct::RenamePane(name)
            | WindowAct::RenameTab(name)
            | WindowAct::GroupTab(name)
            | WindowAct::SetStatus(name) => Some(name.as_str()),
            _ => None,
        };
        let (ending, panes) = match act {
            WindowAct::ClosePane { ending } => (*ending, None),
            WindowAct::CloseTab { ending, panes } => (*ending, Some(panes)),
            _ => (false, None),
        };
        let split = match act {
            WindowAct::SplitPane { down, cwd, token } => Some(json!({
                "direction": if *down { "down" } else { "right" },
                "cwd": cwd, "token": token,
            })),
            _ => None,
        };
        let _ = app.emit_to(
            crate::window::owner_of(&state, &pane),
            WINDOW_EVENT,
            json!({
                "verb": act.verb(), "paneId": pane_id, "name": name, "actor": actor,
                "ending": ending, "panes": panes, "split": split,
            }),
        );
    })
}

/// Refuse one held request as `actor`, answering what `resolve_request` answers.
///
/// An id and an actor and no outcome: the closure's body is the only place an outcome is
/// built, and the one it builds is a denial, so no request on the wire can become a grant.
pub type Deny = Arc<dyn Fn(&str, &str) -> Value + Send + Sync>;

/// Tell the window a request was refused over the socket: the request id, and the tool
/// the refusal is shown as coming from.
pub type Resolved = Arc<dyn Fn(&str, &str) + Send + Sync>;

/// How a driving Thread's action is judged, given who held its token, or `None` once the
/// Thread is not running (spec 044). Made by `AppState::drive_context`.
pub type Driver = Arc<dyn Fn(&str, String) -> Option<ActionContext> + Send + Sync>;

/// Everything the server needs, as the narrowest thing that answers each question.
///
/// Closures rather than `Arc<AppState>` so the integration test can serve a real
/// socket with a recording pane door or a fixed pane list, without a Tauri context.
/// [`CtlDeps::for_state`] is the one production wiring.
#[derive(Clone)]
pub struct CtlDeps {
    pub store: Arc<Store>,
    pub rules: Arc<RulesEngine>,
    /// The aliases Tervin read at launch, for a line that names no pane and for a pane whose
    /// shell has not said its own ([`reading`]).
    pub aliases: Arc<dyn Fn() -> ShellAliases + Send + Sync>,
    pub panes: Arc<dyn Fn() -> Vec<PaneRow> + Send + Sync>,
    /// The panes that show a file, as `list-panes` prints them. Apart from `panes`, so no verb
    /// that sends to a pane or reads one can find them.
    pub files: Arc<dyn Fn() -> Vec<Value> + Send + Sync>,
    pub pane_write: PaneDoor,
    /// Whether a pane is reading input its pty does not echo, from the host's own
    /// record — [`AppState::is_secure_input`], the same answer every other gate in the
    /// crate asks for, never a guess made from the bytes.
    pub secure_input: Arc<dyn Fn(&str) -> bool + Send + Sync>,
    /// For the `open-tab` containment rule, which is per-project.
    pub project_root: Arc<dyn Fn() -> PathBuf + Send + Sync>,
    pub open_tab: OpenTab,
    /// Where a submitted command says who sent it, so the ledger does not file it as the
    /// user's. The same queue [`crate::ledger::record_block`] spends — see
    /// [`crate::origin`], which is why it is shared rather than owned here.
    pub origins: Arc<crate::origin::PendingOrigins>,
    /// Blocks seen starting and finishing, so a submit can name the Block it started and
    /// `wait-block` can answer before the row is written. See [`crate::block_watch`].
    pub blocks: Arc<crate::block_watch::BlockWatch>,
    /// What each Thread was last seen doing, and what can be said of its agent now, for
    /// `wait-thread` (#923).
    pub threads: Arc<crate::thread_watch::ThreadWatch>,
    pub followed:
        Arc<dyn Fn(&tervin_core::ThreadId) -> crate::thread_watch::Followed + Send + Sync>,
    /// `answer`'s one way to a request. See [`Deny`].
    pub deny: Deny,
    /// Called for a `denied` result and for nothing else: an `unknown` answer decided
    /// nothing, and a refused outcome reached no request, so neither has news for the
    /// window.
    pub resolved: Resolved,
    /// The submitted commands put to the person, and how each ended (#555).
    pub asks: Arc<Asks>,
    /// Tell the window one was put to the person or ended unanswered. Silent until
    /// [`CtlDeps::telling`] gives it a window.
    pub notify: Notify,
    /// Where an allowed pane or tab verb goes. Silent until [`CtlDeps::windowed`] gives it a
    /// window.
    pub window: WindowDoor,
    /// Whether the person is typing now, which `focus-window` waits out. See [`windows::typing`].
    pub typing: Arc<dyn Fn() -> bool + Send + Sync>,
    /// Why closing this pane would end something, or `None` where Tervin saw nothing running
    /// in it. See [`AppState::ctl_occupied`].
    pub occupied: Occupied,
    /// The panes sharing a tab with this one, itself included, as the window last said, or
    /// `None` where it has not said.
    pub tab_of: TabOf,
    /// Where a line submitted at a directory stands, for the rules: a Thread's worktree stands
    /// in its repository, and the project there meets its own rules (#620).
    pub ground: Arc<dyn Fn(&str) -> rules_engine::Ground + Send + Sync>,
    /// The screens the person attached, each waiting for one `read-screen`.
    pub screens: Arc<screen::Screens>,
    /// The panes callers made with `split-pane`, for the most one caller may have (#924).
    pub splits: Arc<splits::Splits>,
    /// Set once the server these were handed to has stopped. A request already running then goes
    /// on, because nothing can interrupt it, and asks this before it does anything.
    pub stopped: Arc<AtomicBool>,
    /// Which sidecar a request's nonce names, and the one this request was found to be from.
    pub nonces: Nonces,
    /// Every live pane's child as recorded at spawn: what [`admit`] walks a caller's parent
    /// chain to. See [`crate::state::Terminals::pane_children`].
    pub pane_children: PaneChildren,
    /// How the caller of the request being handled was judged, written into the `requested`
    /// audit row: set on each request's own copy of these deps, `None` before one is judged.
    pub origin: Option<String>,
    /// The pane the caller's own process lineage was traced to, set the same way. The one answer
    /// to "which pane is asking": an id a request states is never read as it.
    pub caller_pane: Option<String>,
    /// Whether this is an agent team's request (#1027), which its own switch ends as well.
    pub team: bool,
    /// Where an allowed `launch-task` goes. Launches nothing until [`CtlDeps::launching`] gives
    /// it the window's app, which a launched Thread is registered with.
    pub launch_task: TaskLauncher,
    /// The previews the person opened, which `browser-act` reaches only through the session the
    /// person let its Thread hold (spec 044).
    pub previews: Arc<crate::drive::Previews>,
    /// How a Thread's `browser-act` is judged while it runs; `None` once it is not.
    pub driver: Driver,
    /// What one agent leaves for another, and the person's assistant (#1034).
    pub agents: agents::Agents,
    /// The shells kept on a host, for a `submit` to one (spec 057). None without a window's state.
    pub kept: Option<kept::KeptShells>,
}

/// Every live pane's child, or why they could not be listed.
pub type PaneChildren = Arc<dyn Fn() -> Result<Vec<crate::peer::PaneChild>, String> + Send + Sync>;

/// Which running sidecar, by name, a nonce was handed to, with the process Tervin started for
/// that launch if it could read it; `None` when the nonce is not live.
pub type NonceLookup = Arc<dyn Fn(&str) -> Option<(String, Option<ChildProcess>)> + Send + Sync>;

/// Answers a line an extension's program sent, and `None` for one no such program did
/// ([`crate::extension_program::answer`]). The flag is whether the connection agreed a contract.
type ProgramRequest =
    Arc<dyn Fn(&Map<String, Value>, &mut bool, &Peer<'_>) -> Option<Value> + Send + Sync>;

/// Why a caller that names no program's token is not answered, when it is one's.
type Unnamed = Arc<dyn Fn(&Peer<'_>) -> Option<String> + Send + Sync>;

/// Who is on the other end, asked each time it is called.
type Peer<'a> = dyn Fn() -> Result<u32, String> + 'a;

/// Keep the nonce with the name so a restart between lookup and handling cannot inherit a request.
type SidecarRequest =
    Arc<dyn Fn(&str, &str, &str, &Map<String, Value>) -> Result<Value, String> + Send + Sync>;

/// The sidecar nonces the socket honours (spec 041), and whose a request carried.
///
/// A request with a `nonce` Tervin handed a running sidecar acts as `sidecar “<name>”`, with the
/// name Tervin gave the nonce, whatever `tool` it also sent. One with a `nonce` that is not live is
/// refused whole, never downgraded to a self-report. One with none is as it always was.
#[derive(Clone, Default)]
pub struct Nonces {
    lookup: Option<NonceLookup>,
    sidecar: Option<(String, String)>,
    /// The process the attributed launch was started as, which its caller must descend from.
    launched: Option<ChildProcess>,
    request: Option<SidecarRequest>,
    /// The programs of the person's extensions (spec 058), which reach no verb of this file.
    program: Option<ProgramRequest>,
    unnamed: Option<Unnamed>,
}

impl Nonces {
    pub fn new(lookup: NonceLookup) -> Self {
        Self {
            lookup: Some(lookup),
            ..Self::default()
        }
    }

    /// Why a request a sidecar made can no longer be acted on: the launch whose nonce it carried
    /// has ended, so an approval given afterwards is not an approval of anything running.
    pub(crate) fn retired(&self) -> Option<String> {
        let (name, nonce) = self.sidecar.as_ref()?;
        let live = self
            .lookup
            .as_ref()
            .and_then(|who| who(nonce))
            .map(|(name, _)| name);
        (live.as_deref() != Some(name.as_str()))
            .then(|| format!("sidecar “{name}”, which asked, is no longer running"))
    }

    fn answer(&self, verb: &str, fields: &Map<String, Value>) -> Value {
        match (&self.sidecar, &self.request) {
            (Some((name, nonce)), Some(request)) => {
                request(name, nonce, verb, fields).unwrap_or_else(error)
            }
            _ => error(format!(
                "`{verb}` needs the nonce Tervin handed the running sidecar."
            )),
        }
    }
}

/// The refusal for a nonce no running sidecar holds.
pub const DEAD_NONCE: &str = "This nonce is not one Tervin handed to a program that is running      now, so Tervin did nothing. A sidecar's nonce stops working when its process exits.";

impl CtlDeps {
    /// Why nothing may be done for a request now, as the end of a sentence: external control was
    /// switched off while it was being answered, or, for an agent team's, its own switch was.
    pub(crate) fn off(&self) -> Option<String> {
        if self.team && !teams::is_enabled(&self.store) {
            return Some("opening agent teams as splits was switched off".to_string());
        }
        self.stopped
            .load(Ordering::Acquire)
            .then(|| "external control was switched off".to_string())
    }

    /// The production wiring: every closure closes over the one real `AppState`.
    ///
    /// `open_tab` and `resolved` stay parameters because they are the dependencies that
    /// need a window — [`open_tab_emitter`] and [`approval_resolved_emitter`] wrap an
    /// `AppHandle`, and a test passes recorders instead.
    pub fn for_state(state: &Arc<AppState>, open_tab: OpenTab, resolved: Resolved) -> Self {
        let panes = Arc::clone(state);
        let files = Arc::clone(state);
        let writer = Arc::clone(state);
        let secure = Arc::clone(state);
        let root = Arc::clone(state);
        let resolver = Arc::clone(state);
        let withdrawer = Arc::clone(state);
        let occupied = Arc::clone(state);
        let tabs = Arc::clone(state);
        let grounds = Arc::clone(state);
        let children = Arc::clone(state);
        Self {
            store: state.store.clone(),
            rules: state.rules.clone(),
            aliases: Arc::new(crate::aliases_snapshot),
            panes: Arc::new(move || panes.ctl_pane_rows()),
            files: Arc::new(move || files.window_files.rows()),
            pane_write: Arc::new(move |pane_id, bytes| {
                let pane = tervin_core::PaneId::from_external(pane_id);
                writer.pane_write_now(&writer.pane_order(), &pane, bytes)
            }),
            secure_input: Arc::new(move |pane_id| {
                secure.is_secure_input(&tervin_core::PaneId::from_external(pane_id))
            }),
            project_root: Arc::new(move || root.project_root()),
            open_tab,
            origins: Arc::clone(&state.origins),
            blocks: Arc::clone(&state.blocks),
            threads: Arc::clone(&state.thread_watch),
            followed: {
                let state = Arc::clone(state);
                Arc::new(move |thread| state.ctl_followed(thread))
            },
            deny: Arc::new(move |request_id, actor| {
                let reason = socket_denial_reason(actor);
                crate::commands::resolve_request(
                    &resolver,
                    request_id,
                    ApprovalOutcome::Deny {
                        reason: Some(reason),
                    },
                    actor,
                )
            }),
            resolved,
            asks: Arc::new(Asks::new(
                Arc::clone(&state.holds),
                Arc::new(move |request_id, reason| {
                    crate::commands::resolve_request(
                        &withdrawer,
                        request_id,
                        ApprovalOutcome::Deny {
                            reason: Some(reason.to_string()),
                        },
                        "tervin",
                    )["result"]
                        == "denied"
                }),
                state.store.clone(),
            )),
            notify: Arc::new(|_| {}),
            window: Arc::new(|_, _, _| {}),
            typing: Arc::new(windows::typing),
            occupied: Arc::new(move |pane_id| {
                occupied.ctl_occupied(&tervin_core::PaneId::from_external(pane_id))
            }),
            tab_of: Arc::new(move |pane_id| tabs.ctl_tab_of(pane_id)),
            ground: Arc::new(move |cwd| grounds.ground_at(cwd)),
            screens: Arc::clone(&state.screens),
            splits: Arc::clone(&state.ctl_splits),
            stopped: Arc::default(),
            pane_children: Arc::new(move || children.terminals.pane_children()),
            origin: None,
            caller_pane: None,
            team: false,
            launch_task: Arc::new(|_, _, _| Launched::NotStarted("no_window".to_string())),
            previews: Arc::clone(&state.previews),
            driver: {
                let state = Arc::clone(state);
                Arc::new(move |thread, actor| state.drive_context(thread, actor))
            },
            agents: agents::Agents::for_state(state),
            kept: Some(kept::KeptShells::new(state, crate::remote::shell::ssh())),
            nonces: {
                let sidecars = Arc::clone(state);
                let mut nonces =
                    Nonces::new(Arc::new(move |nonce| sidecars.sidecars.launch(nonce)));
                let (state, asked) = (Arc::clone(state), Arc::clone(state));
                nonces.request = Some(Arc::new(move |name, nonce, verb, fields| {
                    crate::sidecar::request(&state, name, nonce, verb, fields)
                }));
                let programs = Arc::clone(&asked);
                nonces.program = Some(Arc::new(move |fields, agreed, peer| {
                    crate::extension_program::answer(&programs, fields, agreed, peer)
                }));
                nonces.unnamed = Some(Arc::new(move |peer| {
                    crate::extension_program::unnamed(&asked, peer)
                }));
                nonces
            },
        }
    }

    /// Who a request is put to the rules as: the sidecar its nonce names, or `tool`'s self-report.
    pub(crate) fn context(&self, tool: &str, cwd: impl Into<String>) -> ActionContext {
        let mut ctx = ActionContext::external(tool, cwd);
        if let Some((name, _)) = &self.nonces.sidecar {
            ctx.actor = crate::sidecar::actor(name);
        }
        ctx
    }

    /// File a dispatch to a pane under the sidecar its nonce names, or under `tool`.
    pub(crate) fn dispatched(
        &self,
        tool: &str,
        command: &str,
        cwd: &str,
        pane_id: &str,
        decision: Option<&str>,
        at: tervin_core::Timestamp,
    ) -> u64 {
        match &self.nonces.sidecar {
            Some((name, _)) => self
                .origins
                .dispatched_by_sidecar(name, command, cwd, pane_id, decision, at),
            None => self
                .origins
                .dispatched_by_external(tool, command, cwd, pane_id, decision, at),
        }
    }

    /// These deps, for one request whose line carried `nonce`; an error when it is not live.
    fn for_nonce(&self, nonce: Option<&str>) -> Result<Self, Value> {
        let Some(nonce) = nonce else {
            return Ok(self.clone());
        };
        match self.nonces.lookup.as_ref().and_then(|who| who(nonce)) {
            Some((name, launched)) => {
                let mut deps = self.clone();
                deps.nonces.sidecar = Some((name, nonce.to_string()));
                deps.nonces.launched = launched;
                Ok(deps)
            }
            None => Err(error(DEAD_NONCE)),
        }
    }

    /// The same deps, launching an allowed `launch-task` through [`task_launcher`].
    pub fn launching(mut self, launch_task: TaskLauncher) -> Self {
        self.launch_task = launch_task;
        self
    }

    /// The same deps, handing allowed pane and tab verbs to a window.
    pub fn windowed(mut self, window: WindowDoor) -> Self {
        self.window = window;
        self
    }

    /// The same deps, telling the window about the requests put to the person.
    pub fn telling(mut self, notify: Notify) -> Self {
        self.notify = notify;
        self
    }
}

/// The event the window refreshes its pending requests on when one from outside is put to the
/// person or ends unanswered: `{ "notice": string | null }`.
pub const REQUESTS_EVENT: &str = "ctl://requests";

/// The event the window reads the messages agents left again on (#1034). It carries nothing.
pub const LETTERS_EVENT: &str = "agent://letters";

/// The event a `wait-text` beginning or ending on a pane reaches the window on (#986):
/// `{ "paneId": string, "wait": number, "watching": boolean }`.
pub const SCREEN_WATCH_EVENT: &str = "ctl://screen-watch";

/// The `notify` closure production uses: the event, and the approval banner a held agent's
/// request gets.
pub fn requests_emitter(app: tauri::AppHandle, store: Arc<Store>) -> Notify {
    use tauri::Emitter;
    Arc::new(move |news| {
        let notice = match news {
            News::Asked(request, pane) => {
                let prefs = crate::state::notification_prefs_in(&store);
                if crate::macos::notify::should_notify_approval(prefs) {
                    crate::notices::deliver(
                        crate::notices::Kind::Approval,
                        &prefs,
                        &crate::macos::notify::approval::banner(request),
                        &crate::past_notices::Source {
                            pane: (!pane.is_empty())
                                .then(|| tervin_core::PaneId::from_external(pane)),
                            ..crate::past_notices::Source::request(request)
                        },
                    );
                }
                None
            }
            News::Ended(sentence) => Some(sentence.to_string()),
            News::Letter { from, to } => {
                let _ = app.emit(LETTERS_EVENT, ());
                Some(format!(
                    "A message from {from} waits above the message box of {to}. It is sent only if \
                     you send it."
                ))
            }
            News::Watching {
                pane_id,
                wait,
                watching,
            } => {
                let _ = app.emit(
                    SCREEN_WATCH_EVENT,
                    json!({ "paneId": pane_id, "wait": wait, "watching": watching }),
                );
                return;
            }
        };
        let _ = app.emit(REQUESTS_EVENT, json!({ "notice": notice }));
    })
}

/// The `resolved` closure production uses: emit `commands::APPROVAL_RESOLVED_EVENT` with
/// `via` set, the one producer of that event that sets it.
pub fn approval_resolved_emitter(app: tauri::AppHandle) -> Resolved {
    use tauri::Emitter;
    Arc::new(move |request_id, via| {
        let _ = app.emit(
            crate::commands::APPROVAL_RESOLVED_EVENT,
            json!({
                "requestId": request_id,
                "result": "denied",
                "command": Value::Null,
                "notice": Value::Null,
                "via": via,
            }),
        );
    })
}

/// How long a `launch-task` reply waits for its launch: inside the client's [`REPLY_TIMEOUT`], so a
/// launch still fetching is answered as unsure rather than read by the client as no answer.
const LAUNCH_WAIT: std::time::Duration = std::time::Duration::from_secs(8);

/// The `launch_task` closure production uses: the launch the Launch dialog composes for a draft
/// naming only the task, through [`crate::work::prepare_launch`] in the project the rules read and
/// [`crate::work::launch_prepared`], the one launch path, the Run naming the tool.
///
/// Spawned on the application's runtime and waited for here, on the request's blocking thread:
/// the agent's event pump belongs to the app, and outlives this socket being switched off.
pub fn task_launcher(app: tauri::AppHandle, state: Arc<AppState>) -> TaskLauncher {
    Arc::new(move |root, task_id, tool| {
        let draft = crate::work::LaunchDraft {
            task_id: task_id.to_string(),
            ..Default::default()
        };
        let prepared = match crate::work::prepare_launch(&state, root, &draft) {
            Ok(prepared) => prepared.launched_by_external(tool),
            Err(e) => {
                tracing::warn!("launch-task {task_id} was not prepared: {}", e.message);
                return Launched::NotStarted(e.code);
            }
        };
        let thread = prepared.thread_id.as_str().to_string();
        let (tx, rx) = std::sync::mpsc::channel();
        let (state, app) = (Arc::clone(&state), app.clone());
        tauri::async_runtime::spawn(async move {
            let _ = tx.send(crate::work::launch_prepared(state, app, prepared).await);
        });
        match rx.recv_timeout(LAUNCH_WAIT) {
            Ok(Ok(_)) => Launched::Started(thread),
            Ok(Err(e)) => {
                tracing::warn!("launch-task {task_id}: {}", e.message);
                match e.code.as_str() {
                    // The agent may be running: the runtime's start failed after it may have
                    // sent the first turn, the launch kept an agent it could not record, or a
                    // container's removal or the process's end was not confirmed.
                    "launch"
                    | "launch_persistence"
                    | "container_unconfirmed"
                    | crate::work::PROCESS_UNCONFIRMED => Launched::Unsure(e.code),
                    _ => Launched::NotStarted(e.code),
                }
            }
            // Still fetching or starting: it goes on in the app, and the caller is not told a
            // launch failed that may yet start.
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {
                Launched::Unsure("still_launching".to_string())
            }
            Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => {
                Launched::Unsure("launch_lost".to_string())
            }
        }
    })
}

/// The `open_tab` closure production uses: emit [`OPEN_TAB_EVENT`] at the window.
pub fn open_tab_emitter(app: tauri::AppHandle) -> OpenTab {
    use tauri::Emitter;
    Arc::new(move |cwd| {
        // Dropped rather than logged when there is no window: the only failure an
        // emit has is that there is nothing left to tell.
        let _ = app.emit_to(
            crate::window::front_workspace(&app),
            OPEN_TAB_EVENT,
            json!({ "cwd": cwd.map(|p| p.display().to_string()) }),
        );
    })
}

/// A JSON value in which no object gives a key twice: `Value` keeps the last, and the line is
/// parsed into one before the request is read from it.
struct Once(Value);

impl<'de> Deserialize<'de> for Once {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct Visit;
        impl<'de> serde::de::Visitor<'de> for Visit {
            type Value = Once;
            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
                f.write_str("a JSON value")
            }
            fn visit_map<A: serde::de::MapAccess<'de>>(self, mut map: A) -> Result<Once, A::Error> {
                let mut fields = serde_json::Map::new();
                while let Some(key) = map.next_key::<String>()? {
                    if fields.contains_key(&key) {
                        return Err(serde::de::Error::custom(format_args!(
                            "duplicate field `{key}`"
                        )));
                    }
                    let Once(value) = map.next_value()?;
                    fields.insert(key, value);
                }
                Ok(Once(Value::Object(fields)))
            }
            fn visit_seq<A: serde::de::SeqAccess<'de>>(self, mut seq: A) -> Result<Once, A::Error> {
                let mut items = Vec::new();
                while let Some(Once(item)) = seq.next_element()? {
                    items.push(item);
                }
                Ok(Once(Value::Array(items)))
            }
            fn visit_bool<E>(self, v: bool) -> Result<Once, E> {
                Ok(Once(Value::Bool(v)))
            }
            fn visit_i64<E>(self, v: i64) -> Result<Once, E> {
                Ok(Once(v.into()))
            }
            fn visit_u64<E>(self, v: u64) -> Result<Once, E> {
                Ok(Once(v.into()))
            }
            fn visit_f64<E>(self, v: f64) -> Result<Once, E> {
                Ok(Once(
                    serde_json::Number::from_f64(v).map_or(Value::Null, Value::Number),
                ))
            }
            fn visit_str<E>(self, v: &str) -> Result<Once, E> {
                Ok(Once(Value::String(v.into())))
            }
            fn visit_string<E>(self, v: String) -> Result<Once, E> {
                Ok(Once(Value::String(v)))
            }
            fn visit_unit<E>(self) -> Result<Once, E> {
                Ok(Once(Value::Null))
            }
            fn visit_none<E>(self) -> Result<Once, E> {
                Ok(Once(Value::Null))
            }
        }
        d.deserialize_any(Visit)
    }
}

/// A request line, as the wire carries it.
#[derive(Debug, Deserialize)]
#[serde(tag = "verb", rename_all = "kebab-case")]
enum Request {
    ListPanes,
    ReadBlock {
        block_id: String,
    },
    WaitBlock {
        block_id: String,
        #[serde(default)]
        timeout_s: Option<u64>,
    },
    WaitThread {
        thread_id: String,
        #[serde(default)]
        timeout_s: Option<u64>,
    },
    ListBlocks {
        pane_id: String,
    },
    TryCommand {
        command: String,
        #[serde(default)]
        pane_id: Option<String>,
        #[serde(default)]
        tool: Option<String>,
    },
    SendText {
        pane_id: String,
        text: String,
        #[serde(default)]
        submit: bool,
        /// Who says they are asking. A self-report — see [`ActionContext::external`].
        #[serde(default)]
        tool: Option<String>,
    },
    OpenTab {
        #[serde(default)]
        cwd: Option<String>,
        #[serde(default)]
        tool: Option<String>,
    },
    ListThreads,
    ReadThread {
        thread_id: String,
    },
    ReadPlan {
        thread_id: String,
    },
    ListRuns {
        #[serde(default)]
        thread_id: Option<String>,
    },
    Disclosure,
    ListApprovals,
    #[serde(rename = "request-status")]
    StatusOf {
        request_id: String,
        /// A Thread's token, which alone takes a read the person attached for it (034 US3).
        #[serde(default)]
        drive_token: Option<String>,
    },
    ReadScreen {
        pane_id: String,
        #[serde(default)]
        tool: Option<String>,
    },
    WaitText {
        pane_id: String,
        pattern: String,
        #[serde(default)]
        timeout_s: Option<u64>,
        #[serde(default)]
        tool: Option<String>,
    },
    FocusPane {
        pane_id: String,
        #[serde(default)]
        tool: Option<String>,
    },
    FocusTab {
        pane_id: String,
        #[serde(default)]
        tool: Option<String>,
    },
    ListWindows(windows::Nothing),
    FocusWindow {
        pane_id: String,
        #[serde(default)]
        tool: Option<String>,
    },
    ListSettings(windows::Nothing),
    GetSetting(windows::Named),
    ClosePane {
        pane_id: String,
        #[serde(default)]
        tool: Option<String>,
    },
    CloseTab {
        pane_id: String,
        #[serde(default)]
        tool: Option<String>,
    },
    RenamePane {
        pane_id: String,
        name: String,
        #[serde(default)]
        tool: Option<String>,
    },
    RenameTab {
        pane_id: String,
        name: String,
        #[serde(default)]
        tool: Option<String>,
    },
    GroupTab {
        pane_id: String,
        name: String,
        #[serde(default)]
        tool: Option<String>,
    },
    CollapseGroup {
        pane_id: String,
        #[serde(default)]
        tool: Option<String>,
    },
    ExpandGroup {
        pane_id: String,
        #[serde(default)]
        tool: Option<String>,
    },
    Notify {
        pane_id: String,
        text: String,
        #[serde(default)]
        tool: Option<String>,
    },
    SetStatus {
        pane_id: String,
        text: String,
        #[serde(default)]
        tool: Option<String>,
    },
    LaunchTask {
        task_id: String,
        #[serde(default)]
        tool: Option<String>,
    },
    BrowserAct {
        act: browse::Act,
        /// The document a click or typing was addressed to, from an earlier answer.
        #[serde(default)]
        document: Option<u64>,
        /// The asking Thread's token, which the client reads from its environment (D8).
        #[serde(default)]
        drive_token: Option<String>,
        #[serde(default)]
        tool: Option<String>,
    },
    BrowserRead {
        /// `list`, `screenshot`, `snapshot` or `console`.
        read: String,
        #[serde(default)]
        preview: Option<u64>,
        #[serde(default)]
        drive_token: Option<String>,
        #[serde(default)]
        tool: Option<String>,
    },
    SendKey {
        pane_id: String,
        keys: Vec<String>,
        #[serde(default)]
        tool: Option<String>,
    },
    Answer {
        request_id: String,
        /// Taken as a word so a grant can be refused in a sentence rather than as a
        /// parse error: `deny` is the only one that reaches a request.
        #[serde(default)]
        outcome: Option<String>,
        #[serde(default)]
        tool: Option<String>,
    },
    Capabilities,
    Watch,
    // Validate the entire object after attribution so even a malformed field is in its log.
    Contribute(Map<String, Value>),
    // The same, so a text, a submit or a pane id in one is refused by name rather than ignored.
    SplitPane(Map<String, Value>),
    MessageAgent(Map<String, Value>),
    ListAgents(Map<String, Value>),
    ProposeSplit(Map<String, Value>),
    ProposeStop(Map<String, Value>),
    /// Tervin's stand-in for `tmux`, for an agent team (#1027).
    AgentTeam(Map<String, Value>),
    ReadForm(Map<String, Value>),
}

/// What is served: how the socket is reported, and the running listener's handles.
///
/// Dropping it stops the listener and removes the socket file, so the off state is
/// reachable from every exit — a toggle, a failed start further down `run`, the end
/// of a test.
pub struct CtlServer {
    socket: PathBuf,
    /// Withdrawn when the server goes: a request waiting on a socket that is switched off
    /// would be answered for a caller with no way to learn it (#555).
    asks: Arc<Asks>,
    notify: Notify,
    /// See [`CtlDeps::stopped`].
    stopped: Arc<AtomicBool>,
    shutdown: Option<tokio::sync::oneshot::Sender<()>>,
    /// Owned rather than borrowed from Tauri's runtime, so a test can run the server
    /// with no Tauri anywhere in the process, and so stopping the listener can never
    /// stall a runtime that is also drawing windows.
    runtime: Option<tokio::runtime::Runtime>,
}

impl CtlServer {
    /// Bind the socket and serve until dropped.
    pub fn start(socket: PathBuf, mut deps: CtlDeps) -> std::io::Result<Self> {
        // This server's own, so one started later does not wake what this one left behind.
        let stopped = Arc::new(AtomicBool::new(false));
        deps.stopped = Arc::clone(&stopped);
        // Made here, not only at startup: under a deep home the temp fallback is left to
        // whoever binds in it (#407).
        if let Some(dir) = socket.parent() {
            tervin_core::paths::create_socket_dir(dir)?;
        }
        // A stale socket from a crashed session would make `bind` fail.
        let _ = std::fs::remove_file(&socket);
        // A held `browser-act` ends with its session, however that ends (044 D9). Weak, so a
        // socket stopped and started again leaves only a watcher that does nothing.
        let (asks, told) = (Arc::downgrade(&deps.asks), Arc::clone(&deps.notify));
        deps.previews.watch(Arc::new(move |record| {
            let asks = asks.upgrade().ok_or("the socket has stopped")?;
            if let crate::drive::Record::Ended { driver, why, .. } = record {
                // The window takes the sheet down, and says why.
                if let Some(sentence) = asks.end_session(driver.session, why) {
                    told(News::Ended(&sentence));
                }
            }
            Ok(())
        }));
        // So does what the assistant proposed, when the person ends it (#1034).
        let (asks, told) = (Arc::downgrade(&deps.asks), Arc::clone(&deps.notify));
        deps.agents.assistant.watch(Arc::new(move |grant| {
            if let Some(sentence) = asks
                .upgrade()
                .and_then(|asks| asks.end_session(agents::session(grant), "Tervin or the person"))
            {
                told(News::Ended(&sentence));
            }
        }));

        // One worker: this is a control surface for scripts, not a byte pump, and a
        // second thread would be capacity for a load that must never exist here.
        let runtime = tokio::runtime::Builder::new_multi_thread()
            .worker_threads(1)
            .thread_name("tervin-ctl")
            .enable_io()
            // A held request's deadline (#555).
            .enable_time()
            .build()?;

        let listener = {
            let _entered = runtime.enter();
            tokio::net::UnixListener::bind(&socket)?
        };
        set_owner_only(&socket)?;

        let (asks, notify) = (Arc::clone(&deps.asks), Arc::clone(&deps.notify));
        let keys = Arc::new(keys::Keys::default());
        let (shutdown_tx, mut shutdown_rx) = tokio::sync::oneshot::channel::<()>();
        runtime.spawn(async move {
            loop {
                let accepted = tokio::select! {
                    result = listener.accept() => result,
                    _ = &mut shutdown_rx => break,
                };
                let Ok((stream, _)) = accepted else { break };
                // One task per connection: a slow request must not delay the next
                // caller's connect.
                tokio::spawn(serve_connection(stream, deps.clone(), Arc::clone(&keys)));
            }
        });

        Ok(Self {
            socket,
            asks,
            notify,
            stopped,
            shutdown: Some(shutdown_tx),
            runtime: Some(runtime),
        })
    }

    /// Where this server is listening.
    pub fn socket(&self) -> &Path {
        &self.socket
    }

    /// Stop listening and remove the socket file. Dropping does the same; this name
    /// exists so the toggle reads as what it does.
    pub fn stop(self) {}
}

/// The platform seam, filled in by the one implementation there is.
///
/// Two questions, and both of them are answered from what [`CtlServer::start`] actually
/// did rather than from what it meant to do: the address is the path it bound, and the
/// mode bits are the two constants [`set_owner_only`] and
/// `tervin_core::paths::create_private_dir` write. A Windows implementation answers the
/// same two with a pipe name and a security descriptor, and everything above this line —
/// the bounded line read, the verb table, the audit row — is untouched by which.
impl tervin_core::platform::ControlSocket for CtlServer {
    fn address(&self) -> tervin_core::platform::control_socket::Address<'_> {
        tervin_core::platform::control_socket::Address::UnixSocket(&self.socket)
    }

    fn access_control(&self) -> tervin_core::platform::control_socket::AccessControl {
        tervin_core::platform::control_socket::AccessControl::FileMode {
            directory: DIR_MODE,
            socket: SOCKET_MODE,
        }
    }
}

impl Drop for CtlServer {
    fn drop(&mut self) {
        self.stopped.store(true, Ordering::Release);
        if self.asks.withdraw_all() {
            (self.notify)(News::Ended(ask::WITHDRAWN));
        }
        if let Some(shutdown) = self.shutdown.take() {
            let _ = shutdown.send(());
        }
        // `shutdown_background` rather than drop-in-place: dropping a runtime blocks
        // on its tasks, and the toggle runs on a thread that must not wait on a
        // connection mid-request.
        if let Some(runtime) = self.runtime.take() {
            runtime.shutdown_background();
        }
        // The file goes last, after nothing is listening behind it: a path that
        // exists but refuses connections would read as a broken server rather than a
        // switched-off one.
        let _ = std::fs::remove_file(&self.socket);
    }
}

/// How the toggle and Settings report the surface.
///
/// Two fields because there are two questions, and slice 34.1d is what made them
/// different questions. `enabled` is the switch: the stored row, which is the gate both
/// external routes read. `listening` is an observation about one of those routes. While
/// the socket was the only way in they answered the same thing in every state anyone
/// could reach; since the Apple event handlers began asking [`is_enabled`], a bind that
/// failed is a state where the switch is on and no socket is bound — and a box drawn
/// from `listening` there reads off while `new tab` still opens a tab. The tick is drawn
/// from `enabled` for that reason, and `listening` is drawn beside it as what it is.
#[derive(Debug, Clone, Serialize)]
pub struct CtlStatus {
    /// What the user chose, and therefore what both transports are gated on — the
    /// stored row, read back rather than echoed from the request.
    pub enabled: bool,
    /// Whether a listener is running right now — from what is running, never from
    /// the stored setting, which is what the user chose rather than what is true.
    pub listening: bool,
    /// The socket path, exactly when `listening`.
    pub socket: Option<String>,
    /// Who the surface answers, read back from the stored row: `spawned` or `same-user`.
    pub mode: &'static str,
    /// Whether Claude Code may open its agent teams' members as splits, through this surface.
    pub agent_teams: teams::TeamsStatus,
}

/// The status as the running process knows it.
pub fn status(state: &Arc<AppState>) -> CtlStatus {
    let socket = state
        .ctl
        .lock()
        .as_ref()
        .map(|server| server.socket().display().to_string());
    CtlStatus {
        enabled: is_enabled(&state.store),
        listening: socket.is_some(),
        socket,
        mode: Mode::read(&state.store).word(),
        agent_teams: teams::status(&state.store),
    }
}

/// Who the control surface answers (spec 040 Part A; the owner's decision of 2026-11-14).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    /// Only a program whose parent chain passes the process Tervin started in one of its panes.
    Spawned,
    /// Any program running as this user, which is what the socket's file modes already prove.
    SameUser,
}

impl Mode {
    /// The stored choice. Anything but `same-user`, an absent row and a failed read included,
    /// is the narrow mode: a check that widened because the database could not be read would
    /// be failing in the direction that costs something.
    pub fn read(store: &Store) -> Self {
        match store.kv_get(crate::state::ACCESS_MODE_KEY) {
            Ok(Some(word)) if word == Mode::SameUser.word() => Mode::SameUser,
            _ => Mode::Spawned,
        }
    }

    /// The word the row, `CtlStatus` and `disclosure` spell it with.
    pub fn word(self) -> &'static str {
        match self {
            Mode::Spawned => "spawned",
            Mode::SameUser => "same-user",
        }
    }
}

/// Where the person widens the mode, as every refusal by it names.
pub(crate) const WIDEN: &str =
    "To let any program running as you use it, choose Any program running as \
                     you under External control in Settings, Bridge.";

/// Judge a caller under the mode in force: the origin its audit rows carry, or the refusal.
///
/// `peer` names the caller's process each time it is asked, and fails once it cannot. Every
/// sentence says what the walk read and no more: "not traced" is not "outside", because a
/// program that detached from a pane reads the same.
/// The origin a live sidecar nonce gives a request: the fourth one the access mode admits
/// (spec 040 T033). The nonce proves the caller holds what Tervin handed that launch, not which
/// process it is, so [`descent`] asks that too.
fn sidecar_origin(deps: &CtlDeps) -> String {
    let name = deps
        .nonces
        .sidecar
        .as_ref()
        .map(|(name, _)| name.as_str())
        .unwrap_or_default();
    format!(
        "origin: started by Tervin as sidecar “{name}”; the request carried that launch's nonce"
    )
}

/// Whether a request carrying a live nonce is answered (spec 040 T033, spec 041 T012).
///
/// The nonce sits in the sidecar's environment, which any program running as the person can
/// read, so it is honoured only from the process Tervin started for that launch or one descended
/// from it: the walk `admit` makes, with that process (id and start time, read at the spawn) as
/// the one it looks for. The access mode is not asked: the wide one answers any program as
/// itself, not as a sidecar (#142). A refusal is recorded, as the sidecar: the nonce was live, so
/// it was read out of a running sidecar's hands or the sidecar handed it on.
pub(crate) fn descends(
    deps: &CtlDeps,
    verb: &str,
    peer: &dyn Fn() -> Result<u32, String>,
) -> Result<String, String> {
    descent(deps, peer).inspect_err(|refusal| {
        if let Some((name, _)) = deps.nonces.sidecar.as_ref() {
            // A verb Tervin knows, or none: the line's own words are not stored unread.
            let known = crate::cli::CTL.verbs.iter().any(|v| v.verb == verb);
            let action = if known { verb } else { "a request" };
            audit(
                deps,
                &crate::sidecar::actor(name),
                action,
                "denied",
                refusal,
            );
        }
    })
}

/// [`descends`] without the record, for a watch judged again at each event.
fn descent(deps: &CtlDeps, peer: &dyn Fn() -> Result<u32, String>) -> Result<String, String> {
    use crate::peer::Origin;
    let origin = sidecar_origin(deps);
    let Some((name, _)) = deps.nonces.sidecar.as_ref() else {
        return Ok(origin);
    };
    let launched = deps.nonces.launched;
    let walked = crate::peer::judge(peer, &terminal_core::process::read_lineage, &|| {
        Ok(vec![(name.clone(), launched)])
    });
    let refusal = match walked {
        Origin::Descended { .. } => {
            return Ok(format!(
                "{origin}, and the caller's process descends from the one Tervin started for it"
            ))
        }
        Origin::NotTraced { .. } if launched.is_none() => format!(
            "The program that sent sidecar “{name}”'s nonce was not answered: Tervin could not \
             read the process it started for that sidecar, so it cannot tell whether the program \
             descends from it. Stop the sidecar and start it again to have it read again."
        ),
        Origin::NotTraced { .. } => format!(
            "The program that sent sidecar “{name}”'s nonce does not descend from the process \
             Tervin started for that sidecar, so it answered nothing: a sidecar's nonce is \
             honoured only from the sidecar and the programs it starts, whatever the access mode. \
             Without the nonce the program is judged as any other is."
        ),
        Origin::CouldNotEstablish { reason } => format!(
            "The program that sent sidecar “{name}”'s nonce was not answered: Tervin could not \
             establish whether it descends from the process Tervin started for that sidecar \
             ({reason}), which it asks whatever the access mode."
        ),
    };
    Err(refusal)
}

pub fn admit(deps: &CtlDeps, peer: &dyn Fn() -> Result<u32, String>) -> Result<String, String> {
    admitted(deps, peer).map(|(origin, _)| origin)
}

/// [`admit`], and the pane the caller was traced to if it was: one walk answers both, so a caller
/// that hangs up in between is not one pane's when admitted and nobody's after (#925).
fn admitted(
    deps: &CtlDeps,
    peer: &dyn Fn() -> Result<u32, String>,
) -> Result<(String, Option<String>), String> {
    use crate::peer::Origin;
    // An Apple event has no line for the socket's own check to have read.
    if let Some(refused) = deps.nonces.unnamed.as_ref().and_then(|of| of(peer)) {
        return Err(refused);
    }
    let origin = crate::peer::judge(
        peer,
        &terminal_core::process::read_lineage,
        &*deps.pane_children,
    );
    let pane = match &origin {
        Origin::Descended { pane_id } => Some(pane_id.clone()),
        _ => None,
    };
    let said = answered_as(deps, origin)?;
    Ok((said, pane))
}

/// Whether the access mode answers a caller found to be this, and what its audit row says of it.
fn answered_as(deps: &CtlDeps, origin: crate::peer::Origin) -> Result<String, String> {
    use crate::peer::Origin;
    let widened = "answered because the access mode admits any program running as you";
    match (Mode::read(&deps.store), origin) {
        (_, Origin::Descended { pane_id }) => Ok(format!(
            "origin: the caller's process descends, as its parent chain stood when the request \
             was read, from pane {pane_id}'s process"
        )),
        (Mode::SameUser, Origin::NotTraced { .. }) => {
            Ok(format!("origin: not traced to a pane; {widened}"))
        }
        (Mode::SameUser, Origin::CouldNotEstablish { reason }) => {
            Ok(format!("origin: could not establish ({reason}); {widened}"))
        }
        (Mode::Spawned, Origin::NotTraced { unrecorded }) => {
            let unread = match unrecorded {
                0 => String::new(),
                1 => ", or in the one pane whose process Tervin could not read".to_string(),
                n => format!(", or in one of the {n} panes whose process Tervin could not read"),
            };
            Err(format!(
                "Tervin answers only programs started in one of its panes. This program's \
                 parent chain, as it is now, reaches launchd without passing a pane whose \
                 process Tervin recorded. A program that detached from a pane reads the same, as \
                 does one started in a pane that opened a moment ago{unread}. {WIDEN}"
            ))
        }
        (Mode::Spawned, Origin::CouldNotEstablish { reason }) => Err(format!(
            "Tervin could not establish whether this program was started in one of its panes \
             ({reason}), so it answered nothing. {WIDEN}"
        )),
    }
}

/// Whether the user has switched external control on.
///
/// The stored choice, not a running listener, because the choice is what governs both
/// transports and the listener is only one of them: the socket is absent while this is
/// off, and the Apple event handlers — registered once at startup, for the life of the
/// process — ask this before they act. It is also what Settings draws its tick from,
/// through [`CtlStatus::enabled`]: a box that answered the socket's question instead
/// would read off in every state where a socket is absent and this is still on.
///
/// A read that fails answers off. A gate that opened because the database could not be
/// read would be failing in the direction that costs something.
pub fn is_enabled(store: &Store) -> bool {
    store.kv_get(CTL_KEY).ok().flatten().as_deref() == Some("on")
}

/// Start or stop the listener to match `enabled`, and record the choice.
///
/// The row is written only after the state it describes exists — a bind that failed
/// leaves the setting saying off, so the stored value can never claim a socket that
/// is not there. Stopping is the reverse order for the same reason: the listener is
/// gone before the row says so.
///
/// That ordering leaves one gap it cannot close, and it is said rather than left to be
/// found: the row is the gate for the Apple event verbs as well, so a `kv_set` that
/// fails while switching *off* has stopped the socket and left those two answering. The
/// error names that state, because the sentence is the only thing the person who
/// pressed the switch will see.
pub fn apply(state: &Arc<AppState>, deps: CtlDeps, enabled: bool) -> anyhow::Result<CtlStatus> {
    if enabled {
        // Held over the write as well, so switching off cannot come between the two.
        let mut slot = state.ctl.lock();
        let started = slot.is_none();
        if started {
            *slot = Some(CtlServer::start(socket_path(), deps)?);
        }
        if let Err(e) = state.store.kv_set(CTL_KEY, "on") {
            // Left listening, it would answer programs while the switch reads as off.
            if let Some(server) = slot.take_if(|_| started) {
                server.stop();
            }
            return Err(e.into());
        }
        drop(slot);
    } else {
        if let Some(server) = state.ctl.lock().take() {
            server.stop();
        }
        state.screens.take_all_back();
        crate::assistant::stop(state, None, "External control was switched off.");
        let written = state.store.kv_set(CTL_KEY, "off");
        // Here and not at a program's next check, which could find the switch on again.
        state.programs.end_all(&format!(
            "Stopped because external control was turned off. {}",
            crate::extension_program::CONTROL_OFF
        ));
        written.map_err(|e| {
            anyhow::anyhow!(
                "The socket is stopped, but the setting could not be written: {e}. External \
                 control still reads as on, so the two AppleScript verbs still answer the programs \
                 the access mode admits until \
                 this is switched off again."
            )
        })?;
    }
    Ok(status(state))
}

/// Start the listener exactly when the stored setting says on. What `crate::run`
/// calls at startup; returns what it did so the caller can log it.
pub fn start_if_enabled(state: &Arc<AppState>, deps: CtlDeps) -> anyhow::Result<bool> {
    if !is_enabled(&state.store) {
        return Ok(false);
    }
    let mut slot = state.ctl.lock();
    if slot.is_none() {
        *slot = Some(CtlServer::start(socket_path(), deps)?);
    }
    Ok(true)
}

/// Answer one connection: a line in, a line out, until the caller hangs up.
async fn serve_connection(stream: tokio::net::UnixStream, deps: CtlDeps, keys: Arc<keys::Keys>) {
    let (read, mut write) = stream.into_split();
    let mut reader = BufReader::new(read);
    // Whether an extension's program has said on this connection which contract it speaks.
    let mut agreed = false;
    loop {
        let mut line: Vec<u8> = Vec::new();
        // Bounded per line, not per connection: `take` caps how much one request may
        // buffer, and the +1 is how "exactly at the limit" is told from "past it".
        let mut bounded = (&mut reader).take(MAX_LINE_BYTES as u64 + 1);
        match bounded.read_until(b'\n', &mut line).await {
            Ok(0) | Err(_) => return,
            Ok(_) => {}
        }
        if line.len() > MAX_LINE_BYTES {
            // The rest of the oversized line is unread, so the framing is lost;
            // answer and close rather than misread the tail as a next request.
            let _ = respond(
                &mut write,
                &error(format!(
                    "Tervin refused a request over {} bytes.",
                    MAX_LINE_BYTES
                )),
            )
            .await;
            return;
        }

        let text = String::from_utf8_lossy(&line);
        let text = text.trim();
        if text.is_empty() {
            continue;
        }

        // The nonce is read off the line first (spec 041): every verb takes it, and a live one is
        // the fourth origin the access mode admits (spec 040 T033), "started by Tervin as sidecar
        // <name>". A nonce that is not live, or not a string, is refused whole before any verb and
        // never falls back to the parent-chain walk, so it cannot read as a self-report.
        // Read through `Once`, so a field given twice is refused here as the derived requests refuse
        // it, rather than the map keeping the last one.
        let mut line = serde_json::from_str::<Once>(text).map(|once| once.0);
        // A program of an extension is answered here or not at all, whatever the line says: no verb
        // below is one it can reach (spec 058).
        if let (Ok(Value::Object(fields)), Some(program)) = (&line, &deps.nonces.program) {
            let fd = reader.get_ref().as_ref().as_raw_fd();
            let (fields, program, mut spoken) = (fields.clone(), Arc::clone(program), agreed);
            let answered = tokio::task::spawn_blocking(move || {
                let reply = program(&fields, &mut spoken, &move || crate::peer::peer_pid(fd));
                (reply, spoken)
            })
            .await
            .unwrap_or_else(|_| (Some(error("The request could not be handled.")), false));
            agreed = answered.1;
            if let Some(reply) = answered.0 {
                if respond(&mut write, &reply).await.is_err() {
                    return;
                }
                continue;
            }
        }
        // The key comes off first (#925), and what is left is read as it would be without one.
        let key = match line.as_mut().map(keys::unwrap) {
            Ok(Ok(key)) => key,
            Ok(Err(why)) => {
                if respond(&mut write, &error(why)).await.is_err() {
                    return;
                }
                continue;
            }
            Err(_) => None,
        };
        let nonce = line
            .as_mut()
            .ok()
            .and_then(Value::as_object_mut)
            .and_then(|fields| fields.remove("nonce"));
        let attributed = match nonce {
            None => None,
            Some(Value::String(nonce)) => match deps.for_nonce(Some(&nonce)) {
                Ok(theirs) => Some(theirs),
                Err(refused) => {
                    if respond(&mut write, &refused).await.is_err() {
                        return;
                    }
                    continue;
                }
            },
            Some(_) => {
                if respond(&mut write, &error("`nonce` is a string."))
                    .await
                    .is_err()
                {
                    return;
                }
                continue;
            }
        };

        // Before the line is parsed, so a refused caller reaches no verb, a read included. The
        // walk reads the process table, and a daemon-held pane's list crosses a socket, so it
        // is off the server's one worker. No audit row for a refusal: nothing was read, and a
        // row per refused line would let any program running as the user fill the table.
        let fd = reader.get_ref().as_ref().as_raw_fd();
        // A `browser-act` carrying a token Tervin handed a Thread is that Thread's (spec 044 D8),
        // wherever it runs: an agent's tools run outside every pane. The verb says so in its
        // rows. One with a token Tervin never handed is refused and recorded there too. The
        // same Thread may follow what it asked with `request-status`, by a token it was handed.
        let drive_token = line.as_ref().ok().and_then(|fields| {
            let token = fields
                .get("drive_token")
                .and_then(Value::as_str)
                .filter(|token| !token.is_empty())?;
            match fields.get("verb").and_then(Value::as_str) {
                Some(crate::cli::VERB_BROWSER_ACT | crate::cli::VERB_BROWSER_READ) => Some(token),
                // What one agent leaves for another, and the assistant's verbs, too (#1034).
                Some(verb)
                    if verb == crate::cli::VERB_REQUEST_STATUS || agents::VERBS.contains(&verb) =>
                {
                    crate::drive::thread_holding(token).map(|_| token)
                }
                _ => None,
            }
        });
        let origin = match &attributed {
            None if drive_token.is_some() => {
                let said = "origin: a drive token, judged by the verb it was sent with".to_string();
                Ok((said, None))
            }
            Some(theirs) => {
                let judging = theirs.clone();
                let verb = line
                    .as_ref()
                    .ok()
                    .and_then(|fields| fields.get("verb"))
                    .and_then(Value::as_str)
                    .unwrap_or("a request")
                    .to_string();
                tokio::task::spawn_blocking(move || {
                    descends(&judging, &verb, &|| crate::peer::peer_pid(fd))
                        .map(|origin| (origin, None))
                })
                .await
                .unwrap_or_else(|_| Err("Tervin could not check who is asking.".to_string()))
            }
            None => {
                let judging = deps.clone();
                tokio::task::spawn_blocking(move || {
                    admitted(&judging, &|| crate::peer::peer_pid(fd))
                })
                .await
                .unwrap_or_else(|_| Err("Tervin could not check who is asking.".to_string()))
            }
        };
        let (origin, from_pane) = match origin {
            Ok(admitted) => admitted,
            Err(refusal) => {
                if respond(&mut write, &error(refusal)).await.is_err() {
                    return;
                }
                continue;
            }
        };
        let deps = attributed.unwrap_or_else(|| deps.clone());

        let key = match (key, line.as_ref().ok().and_then(Value::as_object)) {
            (Some(key), Some(fields)) => Some((key, fields.clone())),
            _ => None,
        };
        let ticket = match key {
            None => None,
            Some((key, fields)) => {
                let (mut deps, keys) = (deps.clone(), Arc::clone(&keys));
                deps.origin = Some(origin.clone());
                let from_pane = from_pane.clone();
                let admitted = tokio::task::spawn_blocking(move || {
                    keys.admit(&deps, keys::caller(&deps, from_pane), &key, &fields)
                })
                .await
                .unwrap_or_else(|_| Err(error("The request could not be handled.")));
                match admitted {
                    Ok(ticket) => Some(ticket),
                    Err(answer) => {
                        if respond(&mut write, &answer).await.is_err() {
                            return;
                        }
                        continue;
                    }
                }
            }
        };

        let response = match line.and_then(serde_json::from_value::<Request>) {
            // A stream rather than an answer, so it keeps the connection (#559). One the mode
            // admitted only because it was wide ends when the mode is narrowed; one a sidecar's
            // nonce admitted ends, at its next event, once that launch has or once its caller no
            // longer descends from it.
            Ok(Request::Watch) => {
                let judging = deps.clone();
                // The fd stays this connection's for as long as the watch is served.
                let still: Arc<dyn Fn() -> bool + Send + Sync> = if judging.nonces.sidecar.is_some()
                {
                    Arc::new(move || {
                        judging.nonces.retired().is_none()
                            && descent(&judging, &|| crate::peer::peer_pid(fd)).is_ok()
                    })
                } else {
                    Arc::new(move || admit(&judging, &|| crate::peer::peer_pid(fd)).is_ok())
                };
                return watch::serve(&mut reader, &mut write, &deps.blocks.events, still).await;
            }
            Ok(request) => {
                let mut deps = deps.clone();
                deps.origin = Some(origin);
                deps.caller_pane = from_pane;
                // The handlers read SQLite and write to a pty, both blocking; off the
                // accept loop's worker so a slow disk cannot back up the listener.
                tokio::task::spawn_blocking(move || handle(request, &deps))
                    .await
                    .unwrap_or_else(|_| error("The request could not be handled."))
            }
            // Unreadable input is refused by name, never guessed at. An acting verb whose
            // arguments did not parse is still a request to act, so it is recorded as refused.
            Err(e) => {
                let why = format!("This is not a request Tervin can read: {e}.");
                let named = serde_json::from_str::<Value>(text).ok();
                let field = |key: &str| {
                    named
                        .as_ref()
                        .and_then(|v| v[key].as_str())
                        .map(str::to_string)
                };
                match field("verb").filter(|verb| crate::cli::ctl_acting().contains(&verb.as_str()))
                {
                    Some(verb) => {
                        let mut deps = deps.clone();
                        deps.origin = Some(origin);
                        let tool = field("tool").unwrap_or_default();
                        tokio::task::spawn_blocking(move || {
                            refused_unread(&deps, &tool, &verb, why)
                        })
                        .await
                        .unwrap_or_else(|_| error("The request could not be handled."))
                    }
                    None => error(why),
                }
            }
        };

        if let Some(ticket) = &ticket {
            keys.answered(ticket, &response);
        }
        if respond(&mut write, &response).await.is_err() {
            return;
        }
    }
}

async fn respond(
    write: &mut tokio::net::unix::OwnedWriteHalf,
    response: &Value,
) -> std::io::Result<()> {
    // Everything built by `handle` is maps of strings and numbers, which cannot fail
    // to serialise; the fallback is stated anyway because a silent dropped reply
    // would leave the caller waiting on a line that never comes.
    let mut bytes = serde_json::to_vec(response).unwrap_or_else(|_| {
        br#"{"ok":false,"error":"The response could not be serialised."}"#.to_vec()
    });
    bytes.push(b'\n');
    write.write_all(&bytes).await
}

fn error(reason: impl Into<String>) -> Value {
    json!({ "ok": false, "error": reason.into() })
}

/// Decide and act on one request. Synchronous, tested directly and over the socket.
fn handle(request: Request, deps: &CtlDeps) -> Value {
    match request {
        Request::ListPanes => list_panes(deps),
        Request::ReadBlock { block_id } => read_block(deps, &block_id),
        Request::WaitBlock {
            block_id,
            timeout_s,
        } => wait_block(deps, &block_id, timeout_s),
        Request::WaitThread {
            thread_id,
            timeout_s,
        } => wait_thread(deps, &thread_id, timeout_s),
        Request::ListBlocks { pane_id } => list_blocks(deps, &pane_id),
        Request::TryCommand {
            command,
            pane_id,
            tool,
        } => try_command(
            deps,
            &command,
            pane_id.as_deref(),
            tool.as_deref().unwrap_or(""),
        ),
        Request::SendText {
            pane_id,
            text,
            submit,
            tool,
        } => send_text(deps, &pane_id, &text, submit, tool.as_deref().unwrap_or("")),
        Request::OpenTab { cwd, tool } => {
            open_tab(deps, cwd.as_deref(), tool.as_deref().unwrap_or(""))
        }
        Request::SplitPane(fields) => splits::split(deps, &fields),
        Request::MessageAgent(fields) => {
            agents::answer(deps, crate::cli::VERB_MESSAGE_AGENT, &fields)
        }
        Request::ListAgents(fields) => agents::answer(deps, crate::cli::VERB_LIST_AGENTS, &fields),
        Request::ProposeSplit(fields) => {
            agents::answer(deps, crate::cli::VERB_PROPOSE_SPLIT, &fields)
        }
        Request::ProposeStop(fields) => {
            agents::answer(deps, crate::cli::VERB_PROPOSE_STOP, &fields)
        }
        Request::AgentTeam(fields) => teams::answer(deps, fields),
        Request::ListThreads => list_threads(deps),
        Request::ReadThread { thread_id } => read_thread(deps, &thread_id),
        Request::ReadPlan { thread_id } => read_plan(deps, &thread_id),
        Request::ListRuns { thread_id } => list_runs(deps, thread_id.as_deref()),
        Request::Disclosure => {
            let disclosure = crate::disclosure::Disclosure::from_store(&deps.store);
            let mut reply = disclosure.report();
            reply["ok"] = json!(true);
            // Who this surface answers and what it can be asked to do (FR-009).
            reply["access_mode"] = json!(Mode::read(&deps.store).word());
            reply["acting_verbs"] = json!(crate::cli::ctl_acting());
            reply
        }
        Request::ListApprovals => {
            let rows: Vec<Value> = deps
                .rules
                .pending_requests()
                .iter()
                .map(crate::disclosure::approval_row)
                .collect();
            json!({ "ok": true, "approvals": rows })
        }
        Request::StatusOf {
            request_id,
            drive_token,
        } => ask::status(deps, &request_id, drive_token.as_deref()),
        Request::SendKey {
            pane_id,
            keys,
            tool,
        } => acting::send_key(deps, &pane_id, &keys, &clean(tool.as_deref().unwrap_or(""))),
        Request::ReadScreen { pane_id, tool } => {
            screen::read(deps, &pane_id, &clean(tool.as_deref().unwrap_or("")))
        }
        Request::WaitText {
            pane_id,
            pattern,
            timeout_s,
            tool,
        } => screen_wait::wait(
            deps,
            &pane_id,
            &pattern,
            timeout_s,
            &clean(tool.as_deref().unwrap_or("")),
        ),
        Request::FocusPane { pane_id, tool } => {
            window_verb(deps, &pane_id, WindowAct::FocusPane, tool)
        }
        Request::FocusTab { pane_id, tool } => {
            window_verb(deps, &pane_id, WindowAct::FocusTab, tool)
        }
        Request::ListWindows(_) => windows::list(deps),
        Request::FocusWindow { pane_id, tool } => {
            window_verb(deps, &pane_id, WindowAct::FocusWindow, tool)
        }
        Request::ListSettings(_) => windows::settings(deps),
        Request::GetSetting(asked) => windows::setting(deps, &asked),
        Request::ClosePane { pane_id, tool } => {
            window_verb(deps, &pane_id, WindowAct::ClosePane { ending: false }, tool)
        }
        Request::CloseTab { pane_id, tool } => window_verb(
            deps,
            &pane_id,
            WindowAct::CloseTab {
                ending: false,
                panes: Vec::new(),
            },
            tool,
        ),
        // Cleaned as a program's notice is, so a name can carry no control or bidi character.
        Request::RenamePane {
            pane_id,
            name,
            tool,
        } => window_verb(deps, &pane_id, WindowAct::RenamePane(clean(&name)), tool),
        Request::RenameTab {
            pane_id,
            name,
            tool,
        } => window_verb(deps, &pane_id, WindowAct::RenameTab(clean(&name)), tool),
        Request::GroupTab {
            pane_id,
            name,
            tool,
        } => window_verb(deps, &pane_id, WindowAct::GroupTab(clean(&name)), tool),
        Request::CollapseGroup { pane_id, tool } => {
            window_verb(deps, &pane_id, WindowAct::CollapseGroup, tool)
        }
        Request::ExpandGroup { pane_id, tool } => {
            window_verb(deps, &pane_id, WindowAct::ExpandGroup, tool)
        }
        Request::Notify {
            pane_id,
            text,
            tool,
        } => match clean(&text) {
            text if text.is_empty() => refused_unread(
                deps,
                &clean(tool.as_deref().unwrap_or("")),
                crate::cli::VERB_NOTIFY,
                "`notify` needs some text to show.".to_string(),
            ),
            text => window_verb(deps, &pane_id, WindowAct::Notify(text), tool),
        },
        // Cleaned as a notice is and cut by characters, never mid-character.
        Request::SetStatus {
            pane_id,
            text,
            tool,
        } => {
            let text: String = clean(&text).chars().take(MOST_STATUS_CHARS).collect();
            window_verb(deps, &pane_id, WindowAct::SetStatus(text), tool)
        }
        Request::LaunchTask { task_id, tool } => {
            acting::launch_task(deps, &task_id, &clean(tool.as_deref().unwrap_or("")))
        }
        Request::BrowserAct {
            act,
            document,
            drive_token,
            tool,
        } => browse::act(
            deps,
            act,
            document,
            drive_token.as_deref(),
            &clean(tool.as_deref().unwrap_or("")),
        ),
        Request::BrowserRead {
            read,
            preview,
            drive_token,
            tool,
        } => browse::read(
            deps,
            &read,
            preview,
            drive_token.as_deref(),
            &clean(tool.as_deref().unwrap_or("")),
        ),
        Request::Answer {
            request_id,
            outcome,
            tool,
        } => answer(
            deps,
            &request_id,
            outcome.as_deref(),
            tool.as_deref().unwrap_or(""),
        ),
        Request::Capabilities => discovery::report(true),
        Request::Contribute(fields) => deps.nonces.answer(crate::cli::VERB_CONTRIBUTE, &fields),
        Request::ReadForm(fields) => deps.nonces.answer(crate::cli::VERB_READ_FORM, &fields),
        Request::Watch => error("A watch is a stream and is answered on its own connection."),
    }
}

/// The tool's own name is cleaned too: it frames the notice's title and the window's
/// "did" notice, and a bidi override in it would turn what the person reads around.
fn window_verb(deps: &CtlDeps, pane_id: &str, act: WindowAct, tool: Option<String>) -> Value {
    acting::window(deps, pane_id, act, &clean(tool.as_deref().unwrap_or("")))
}

pub(crate) fn clean(text: &str) -> String {
    crate::macos::notify::program::clean(text)
}

/// Refuse one held request, or say why nothing was read.
///
/// A `requested` row of this verb's own, with the caller's origin; `resolve_request` writes the
/// `decided` row for a denial. A refused outcome is recorded as refused.
fn answer(deps: &CtlDeps, request_id: &str, outcome: Option<&str>, tool: &str) -> Value {
    let action = format!("{} {request_id}", crate::cli::VERB_ANSWER);
    if let Some(refusal) = answer_refusal(outcome) {
        return refused_unread(deps, tool, &action, refusal.to_string());
    }
    // An attach is the person's to give or refuse, in the window (spec 034 US3 AS7).
    if deps.asks.attaches(request_id) {
        return refused_unread(
            deps,
            tool,
            &action,
            "Only the person answers a request to attach a preview's read, in Tervin's window."
                .to_string(),
        );
    }
    let ctx = deps.context(tool, (deps.project_root)().display().to_string());
    // The `decided` row is `resolve_request`'s; this one says who asked and how they were
    // judged, which that row has no column for.
    if deps
        .store
        .append_audit(
            None,
            &ctx.actor,
            &action,
            "requested",
            None,
            Some("tervin"),
            None,
            None,
            deps.origin.as_deref(),
        )
        .is_err()
    {
        return error(crate::recorder::NOT_RECORDED);
    }
    let mut reply = (deps.deny)(request_id, &ctx.actor);
    if reply["result"] == "denied" {
        let tool = tool.trim();
        // A sidecar is announced by the name Tervin gave its nonce, as the audit has it.
        let attributed = deps.nonces.sidecar.is_some() || tool.is_empty();
        (deps.resolved)(request_id, if attributed { &ctx.actor } else { tool });
    }
    reply["ok"] = json!(true);
    reply
}

/// Why an `answer` outcome is not taken, or `None` for `deny`, the one that is.
///
/// Checked before any request is read, so a grant asked for over the socket leaves the
/// request exactly as it was.
fn answer_refusal(outcome: Option<&str>) -> Option<&'static str> {
    match outcome {
        Some("deny") => None,
        Some("allow_once") => Some(
            "Tervin takes only `deny` over the control socket: a grant needs a confirmation \
             an agent cannot give, and that is not built (the owner's decision of \
             2026-11-07). Approve it in Tervin.",
        ),
        _ => Some("`answer` takes an outcome of `deny`, and nothing else."),
    }
}

/// The sentence a socket denial leaves in the audit row and hands the waiting agent.
///
/// Built here rather than left to the engine, whose default is "Denied by the user.": a
/// refusal from outside names the tool it came from, never a person.
fn socket_denial_reason(actor: &str) -> String {
    format!("Refused by {actor} over Tervin's control socket.")
}

// ------------------------------------------------------------------- the read surface
//
// Five verbs that answer and never act, so none of them is put to Tervin Rules: there
// is no command to classify, nothing reaches a pane, and a decision would be a decision
// about a question. They are ungated for `read_block`'s reason — the rows are on disk
// under this user, and anything that can connect to a 0600 socket in a 0700 directory
// can read the database file itself — and bounded instead by `crate::disclosure`, which
// is the single place deciding what a reader outside is shown at all.
//
// No audit rows either, and that is the same asymmetry `evaluate_action` draws: the
// audit table records actions and decisions, and a read is neither. A row per question
// would bury the rows that say what ran under rows that say what was asked.

/// Most Threads one `list-threads` may return.
///
/// The same order as `commands::threads_recent` hands the Deck, and for the same reason:
/// it is more than anybody works through in one sitting and small enough that the read
/// is not felt. A caller wanting a particular Thread has its id and `read-thread`.
const MOST_THREADS: usize = 200;

/// Most ledger rows one `list-runs` may return.
///
/// `mcp_server::MOST_ROWS` is a hundred because that answer goes into a model's context;
/// this one goes through `jq` on the caller's own machine, so the ceiling is the store's
/// own page size rather than a context budget. Bounded all the same — a ledger is
/// unbounded in length, and an unbounded answer on a line-framed socket is a reply
/// nothing can stream.
const MOST_RUNS: usize = 500;

/// How many rows `list-runs` reads before filtering to one Thread.
///
/// Read wide and then narrowed, for `mcp_server`'s reason: a Thread whose runs are older
/// than the newest five hundred would otherwise answer empty, which reads as "that
/// Thread ran nothing". Still bounded, and the reply says when it hit the ceiling so a
/// short answer is never mistaken for a complete one.
const RUNS_SCANNED_FOR_A_THREAD: usize = 5_000;

fn list_threads(deps: &CtlDeps) -> Value {
    let threads = match deps.store.list_threads(MOST_THREADS) {
        Ok(threads) => threads,
        // Said rather than swallowed, for the reason `mcp_server` gives: a caller told
        // "no Threads" when the database would not open would conclude none had run.
        Err(e) => return error(format!("Tervin could not read its Threads: {e}.")),
    };
    let plans = crate::disclosure::plans_among(&deps.store, &threads);
    let rows: Vec<Value> = threads
        .iter()
        .map(|thread| crate::disclosure::thread_row(thread, plans.contains(thread.id.as_str())))
        .collect();
    json!({ "ok": true, "threads": rows, "capped": rows_capped(rows.len(), MOST_THREADS) })
}

/// Whether an answer stopped because it reached its ceiling rather than its end.
///
/// A boolean rather than a total, because a total is a claim about how much there is and
/// none of these reads counts that. `false` is "this is all of it"; `true` is "there may
/// be more", which is the strongest honest form.
fn rows_capped(returned: usize, ceiling: usize) -> bool {
    returned >= ceiling
}

fn read_thread(deps: &CtlDeps, thread_id: &str) -> Value {
    let id = tervin_core::ThreadId::from_external(thread_id);
    let thread = match deps.store.get_thread(&id) {
        Ok(Some(thread)) => thread,
        Ok(None) => return error(format!("No Thread {thread_id} in this workspace.")),
        Err(e) => return error(format!("Thread {thread_id} could not be read: {e}.")),
    };
    let events = match deps
        .store
        .thread_events(&id, crate::disclosure::MOST_EVENTS)
    {
        Ok(events) => events,
        Err(e) => {
            return error(format!(
                "Thread {thread_id}'s timeline could not be read: {e}."
            ))
        }
    };
    let disclosure = crate::disclosure::Disclosure::from_store(&deps.store);
    let plans = crate::disclosure::plans_among(&deps.store, std::slice::from_ref(&thread));
    let packets = match deps.store.handed_over_prompts(&id) {
        Ok(packets) => packets,
        Err(e) => {
            return error(format!(
                "Thread {thread_id}'s handoffs could not be read: {e}."
            ))
        }
    };
    let rows = crate::disclosure::event_rows(&disclosure, &events, &packets);
    json!({
        "ok": true,
        "thread": crate::disclosure::thread_row(&thread, plans.contains(thread.id.as_str())),
        // Beside the Thread rather than inside it, because it is a fact about the
        // *timeline* and `thread_row` is built from the Thread record — putting it there
        // would give `list-threads` a field it has no evidence for and would answer
        // `null` for every row, which reads as "no gate" rather than "not asked".
        "gate": crate::disclosure::gate_evidence(&events),
        "events": rows,
        "capped": rows_capped(rows.len(), crate::disclosure::MOST_EVENTS),
    })
}

/// A Thread's newest plan, or that it has none.
///
/// `plan: null` rather than a refusal for a Thread that proposed none: the Thread was
/// found and the question was answered, and an error there would make "this agent has
/// not planned anything" indistinguishable from "you gave me an id that does not exist".
fn read_plan(deps: &CtlDeps, thread_id: &str) -> Value {
    let id = tervin_core::ThreadId::from_external(thread_id);
    match deps.store.get_thread(&id) {
        Ok(Some(_)) => {}
        Ok(None) => return error(format!("No Thread {thread_id} in this workspace.")),
        Err(e) => return error(format!("Thread {thread_id} could not be read: {e}.")),
    }
    // From the newest plan on, so a Thread longer than the read still answers with it and
    // with the approval after it (#211).
    let events = match deps.store.thread_events_from_newest(
        &id,
        "plan.proposed",
        crate::disclosure::MOST_EVENTS,
    ) {
        Ok(events) => events,
        Err(e) => {
            return error(format!(
                "Thread {thread_id}'s timeline could not be read: {e}."
            ))
        }
    };
    let disclosure = crate::disclosure::Disclosure::from_store(&deps.store);
    match crate::disclosure::plan_view(&disclosure, &events) {
        Some(plan) => json!({ "ok": true, "thread_id": thread_id, "plan": plan }),
        None => json!({ "ok": true, "thread_id": thread_id, "plan": Value::Null }),
    }
}

fn list_runs(deps: &CtlDeps, thread_id: Option<&str>) -> Value {
    let read = match thread_id {
        Some(_) => RUNS_SCANNED_FOR_A_THREAD,
        None => MOST_RUNS,
    };
    let rows = match deps.store.recent_runs(read) {
        Ok(rows) => rows,
        Err(e) => return error(format!("Tervin could not read its ledger: {e}.")),
    };
    let scanned = rows.len();
    let runs: Vec<Value> = rows
        .iter()
        .filter(|sealed| match thread_id {
            Some(wanted) => sealed.run.thread_id.as_ref().map(|t| t.as_str()) == Some(wanted),
            None => true,
        })
        .take(MOST_RUNS)
        .map(crate::disclosure::run_row)
        .collect();
    json!({ "ok": true, "runs": runs, "capped": rows_capped(scanned, read) })
}

/// How long a submit waits for its pane's prompt before it is refused: with [`SUBMIT_BLOCK_WAIT`],
/// and the seconds SQLite can take over an audit row, inside the [`REPLY_TIMEOUT`] its client waits,
/// which would otherwise not learn that nothing was sent. A prompt slower than this is refused, and
/// asking again is safe.
const PLACED_WITHIN: std::time::Duration = std::time::Duration::from_secs(3);

/// How long an allowed submit waits to be told which Block its command started.
///
/// What has to fit is the shell echoing the line and its `preexec` hook announcing it:
/// milliseconds, hundreds on a loaded machine. A pane with no shell integration announces
/// nothing, and this is what such a submit's reply is delayed by.
const SUBMIT_BLOCK_WAIT: std::time::Duration = std::time::Duration::from_secs(2);

/// What a submit says when no Block was seen for it, in place of an id.
const NO_BLOCK_SEEN: &str = "The command was sent, and no Block was seen starting for it within \
     two seconds: its shell may announce a command late, or only at the next prompt \
     (PowerShell). A Block that appears later \
     is listed by list-blocks.";

/// `wait-block`'s wait when none is asked for, in seconds.
pub const DEFAULT_WAIT_S: u64 = 60;

/// The longest `wait-block` waits, in seconds.
///
/// Each wait holds one of the server's blocking threads, and a caller that has gone away is
/// not noticed until the wait ends, so it is bounded. Ten minutes covers a build; a caller
/// wanting longer asks again.
const MOST_WAIT_S: u64 = 600;

/// Most Blocks one `list-blocks` returns.
const MOST_BLOCKS: usize = 50;

/// Read-only, so ungated: the Block is already on disk under this user, and a reader
/// that can connect to the socket can read the database file itself. A running Block is
/// not on disk yet and is answered from [`CtlDeps::blocks`].
///
/// Served field by field through [`crate::disclosure::block_row`], never whole: what the
/// command printed is withheld (spec 040 T032, the owner's decision of 2026-12-10).
fn read_block(deps: &CtlDeps, block_id: &str) -> Value {
    match known_block(deps, block_id) {
        Ok(block) => json!({ "ok": true, "block": crate::disclosure::block_row(&block) }),
        Err(refusal) => refusal,
    }
}

/// A Block from the database, or from the watch while it has no row yet.
///
/// Not one a shell set up inside a pane's own reported (#994): an agent would read that machine's
/// word for a command and its status as this one's.
fn known_block(deps: &CtlDeps, block_id: &str) -> Result<block_engine::Block, Value> {
    let id = BlockId::from_external(block_id);
    match deps.store.get_block(&id) {
        Ok(kept) => kept
            .or_else(|| deps.blocks.get(&id))
            .filter(|block| !block_engine::far::is_far(block))
            .ok_or_else(|| error(format!("No Block {block_id} in this workspace."))),
        Err(e) => Err(error(format!("Block {block_id} could not be read: {e}."))),
    }
}

/// Wait for a Block to finish and say how it ended, or that it had not by the deadline.
///
/// A read like `read-block`: nothing reaches a pane, so it is not put to the rules.
fn wait_block(deps: &CtlDeps, block_id: &str, timeout_s: Option<u64>) -> Value {
    let timeout_s = timeout_s.unwrap_or(DEFAULT_WAIT_S);
    if timeout_s > MOST_WAIT_S {
        return error(format!(
            "`{}` waits at most {MOST_WAIT_S} seconds; ask again to wait longer.",
            crate::cli::VERB_WAIT_BLOCK
        ));
    }
    let block = match known_block(deps, block_id) {
        Ok(block) if block.status != block_engine::BlockStatus::Running => block,
        Ok(running) => {
            let Some(_slot) = deps.blocks.wait_slot() else {
                return error(format!(
                    "Tervin is already answering {} waits; ask again when one ends.",
                    crate::block_watch::MOST_WAITS
                ));
            };
            match deps
                .blocks
                .until_finished(&running.id, std::time::Duration::from_secs(timeout_s))
            {
                Some(block) => block,
                // Let go of by the watch while waiting: the ended row is on disk by then.
                None => match known_block(deps, block_id) {
                    Ok(block) if block.status != block_engine::BlockStatus::Running => block,
                    // A row left `running` by an earlier session: nothing watches for its end.
                    Ok(_) => {
                        return error(format!(
                            "Block {block_id} is recorded as running and Tervin is not \
                             watching it, so its end cannot be seen."
                        ))
                    }
                    Err(refusal) => return refusal,
                },
            }
        }
        Err(refusal) => return refusal,
    };
    if block.status == block_engine::BlockStatus::Running {
        return json!({
            "ok": true,
            "block_id": block_id,
            "finished": false,
            "status": block.status,
            "timed_out_after_s": timeout_s,
        });
    }
    json!({
        "ok": true,
        "block_id": block_id,
        "finished": true,
        "status": block.status,
        "exit_code": block.exit_code,
        "ended_at": block.ended_at,
        "duration_ms": block.duration_ms,
    })
}

/// Wait for a Thread to finish its turn, need the person or end, and say which (#923).
///
/// A read, like `list-threads`, whose state words it uses: no title, message or command.
fn wait_thread(deps: &CtlDeps, thread_id: &str, timeout_s: Option<u64>) -> Value {
    use crate::thread_watch::{Outcome, Unwatched};
    let timeout_s = timeout_s.unwrap_or(DEFAULT_WAIT_S);
    if timeout_s > MOST_WAIT_S {
        return error(format!(
            "`{}` waits at most {MOST_WAIT_S} seconds; ask again to wait longer.",
            crate::cli::VERB_WAIT_THREAD
        ));
    }
    let id = tervin_core::ThreadId::from_external(thread_id);
    // Before the row is read, so a turn that ends and is followed by another during it counts.
    let began = deps.threads.order();
    let stored = match deps.store.get_thread(&id) {
        Ok(Some(thread)) => thread.state,
        Ok(None) => return error(format!("No Thread {thread_id} in this workspace.")),
        Err(e) => return error(format!("Thread {thread_id} could not be read: {e}.")),
    };
    // With no place to wait in, a state already true is still answered.
    let slot = deps.blocks.wait_slot();
    let wait = std::time::Duration::from_secs(if slot.is_some() { timeout_s } else { 0 });
    let waited = deps.threads.wait(&id, began, wait, || (deps.followed)(&id));
    let waited = match waited {
        Ok(waited) => waited,
        Err(Unwatched::Lost) => {
            return error(format!(
                "Tervin lost sight of the pane Thread {thread_id} is in, and does not know \
                 whether its agent runs."
            ))
        }
        Err(Unwatched::Never) => {
            // Over in an earlier run of Tervin. `disconnected` is a stream lost, which an SCF run
            // still being read says too, so it is not an end.
            if stored.is_terminal() && stored != tervin_core::ThreadState::Disconnected {
                return json!({
                    "ok": true,
                    "thread_id": thread_id,
                    "outcome": Outcome::Ended.word(),
                    "state": stored,
                    "not_reported": [],
                });
            }
            return error(format!(
                "Thread {thread_id} is recorded as `{}` and Tervin is not watching its agent, so \
             nothing would say when that changes.",
                stored.label()
            ));
        }
    };
    if waited.outcome == Outcome::TimedOut && slot.is_none() {
        return error(format!(
            "Tervin is already answering {} waits; ask again when one ends.",
            crate::block_watch::MOST_WAITS
        ));
    }
    let mut answer = json!({
        "ok": true,
        "thread_id": thread_id,
        "outcome": waited.outcome.word(),
        "state": waited.state.unwrap_or(stored),
        "not_reported": waited.not_reported,
    });
    if waited.outcome == Outcome::TimedOut {
        answer["timed_out_after_s"] = json!(timeout_s);
    }
    answer
}

/// A pane's newest Blocks: id, command, how each ended. Never what any of them printed.
fn list_blocks(deps: &CtlDeps, pane_id: &str) -> Value {
    // Only the five columns served: no output column is read, so no output can fail the read.
    let stored = match deps
        .store
        .pane_block_facts(&tervin_core::PaneId::from_external(pane_id), MOST_BLOCKS)
    {
        Ok(stored) => stored,
        Err(e) => return error(format!("Tervin could not read its Blocks: {e}.")),
    };
    let mut rows: Vec<(tervin_core::Timestamp, Value)> = stored
        .iter()
        .map(|b| {
            (
                b.started_at,
                crate::disclosure::block_list_row(
                    &b.id,
                    &b.command,
                    b.status,
                    b.exit_code,
                    b.started_at,
                ),
            )
        })
        .collect();
    for b in deps.blocks.in_pane(pane_id) {
        if !stored.iter().any(|s| s.id == b.id) {
            rows.push((
                b.started_at,
                crate::disclosure::block_list_row(
                    &b.id,
                    &b.command,
                    b.status,
                    b.exit_code,
                    b.started_at,
                ),
            ));
        }
    }
    if rows.is_empty() && !(deps.panes)().iter().any(|p| p.id == pane_id) {
        if (deps.files)().iter().any(|row| row["id"] == pane_id) {
            return error(no_terminal(deps, pane_id));
        }
        // Refused rather than answered empty, so a mistyped id is not read as a quiet pane.
        return error(format!(
            "No pane {pane_id} in this window, and no Block recorded from one."
        ));
    }
    rows.sort_by_key(|row| std::cmp::Reverse(row.0));
    let capped = rows_capped(rows.len(), MOST_BLOCKS);
    rows.truncate(MOST_BLOCKS);
    let blocks: Vec<Value> = rows.into_iter().map(|(_, row)| row).collect();
    json!({ "ok": true, "pane_id": pane_id, "blocks": blocks, "capped": capped })
}

/// The two audit rows every mutating verb leaves — the same rows, in the same words,
/// that `commands::evaluate_action` writes when a trigger asks. An external tool acts
/// with nobody watching, so without these a refused command would leave no record it
/// was ever proposed.
///
/// `pub(crate)` since slice 32.2: the AppleScript entry points in `macos::scripting`
/// are external tools by the same definition, and rows written by a second function
/// would drift from these words the first time either changed.
///
/// Whether the `decided` row was written: an allow is not acted on without it (#587).
pub(crate) fn audit(
    deps: &CtlDeps,
    actor: &str,
    action: &str,
    verdict: &str,
    reason: &str,
) -> bool {
    // The id is discarded here and kept by the one caller that has a command on its way to
    // a pane: nothing else is dispatched for the ledger to say a gate ran for.
    audit_pair(deps, actor, action, verdict, reason).is_some()
}

/// The same two rows, handing back the id of the `decided` one.
///
/// That id is what [`crate::origin`] carries and what `Store::gate_of_decision` reads the
/// verdict back out of, so the Run written when the command ends reports the gate that
/// actually ran for it rather than `Ungated`. `None` where the row could not be written —
/// the error is discarded here for the reason it is discarded everywhere on this path, a
/// command already at a pane is not stopped by a log — and the ledger then under-claims.
pub(crate) fn audit_pair(
    deps: &CtlDeps,
    actor: &str,
    action: &str,
    verdict: &str,
    reason: &str,
) -> Option<String> {
    audit_rows(
        &deps.store,
        actor,
        action,
        verdict,
        reason,
        deps.origin.as_deref(),
    )
}

/// [`audit_pair`] for a request that came over no socket (#1034).
pub(crate) fn audit_rows(
    store: &Store,
    actor: &str,
    action: &str,
    verdict: &str,
    reason: &str,
    origin: Option<&str>,
) -> Option<String> {
    // The `requested` row is the one that names the actor and how it was judged, so a pair
    // without it is not written and the act is not done.
    store
        .append_audit(
            None,
            actor,
            action,
            "requested",
            None,
            Some("tervin"),
            None,
            None,
            origin,
        )
        .ok()?;
    store
        .append_audit(
            None,
            "tervin",
            action,
            "decided",
            Some(verdict),
            Some("tervin"),
            None,
            None,
            Some(reason),
        )
        .ok()
}

/// Refuse an acting request before anything is evaluated, and record that it was asked: every
/// acting request an admitted caller makes leaves its two rows (SC-002), the one naming no pane
/// Tervin has included, so the origin of each is on record.
pub(crate) fn refused_unread(deps: &CtlDeps, tool: &str, action: &str, why: String) -> Value {
    // Through the context, so a request a live nonce carried is the sidecar's, not its `tool`.
    let actor = deps
        .context(tool, (deps.project_root)().display().to_string())
        .actor;
    audit(deps, &actor, action, "denied", &why);
    error(why)
}

/// Who a submitted line is put to the rules as, standing where it would run: one place, so
/// `try-command` answers under the context `send-text --submit` is decided under.
pub(crate) fn submit_context(deps: &CtlDeps, tool: &str, cwd: &str, host: &str) -> ActionContext {
    let mut ctx = deps.context(tool, cwd);
    // A project's allow speaks only on this machine (#101); a remote pane is not on it.
    ctx.host = host.to_string();
    if crate::commands::may_be_here(host) {
        ctx.ground = (deps.ground)(cwd);
    }
    // Where a relative path in the line lands, for the sheet's "where this is pointed" (#555).
    ctx.ground.cwd = cwd.to_string();
    ctx
}

/// `try-command`: what Tervin Rules would answer if `command` were submitted at `pane_id`, or in
/// the open project, the same [`crate::commands::preview_line`] Settings answers with. A read:
/// nothing is sent, held or recorded, so it is ungated like `read-block`.
fn try_command(deps: &CtlDeps, command: &str, pane_id: Option<&str>, tool: &str) -> Value {
    let (cwd, host, (names, unread)) = match pane_id {
        Some(pane_id) => match (deps.panes)().into_iter().find(|p| p.id == pane_id) {
            Some(pane) => {
                let names = pane_names(deps, &pane, command);
                (pane.cwd, pane.host, names)
            }
            None => return error(no_terminal(deps, pane_id)),
        },
        None => (
            (deps.project_root)().display().to_string(),
            "local".to_string(),
            ((deps.aliases)(), None),
        ),
    };
    // What `send-text --submit` would refuse before the rules are asked, it answers here too.
    if let Some(reason) = refusal(deps, pane_id, command, true) {
        return error(reason);
    }
    let ctx = submit_context(deps, tool, &cwd, &host);
    let mut preview = crate::commands::preview_line(&deps.rules, &names, command, &ctx);
    // As the submit answers it: put to the person whatever a rule allows, and denied where either
    // the line as sent or what is known of it is (#1043).
    if let (Some(why), "allow" | "ask") = (unread, preview.decision) {
        let sent = deps
            .rules
            .preview(command, &ctx, tervin_core::Answering::Policy);
        if let Decision::Deny { reason, .. } = sent.decision {
            (preview.decision, preview.reason, preview.rule) = ("deny", reason, sent.rule);
        } else if preview.decision == "allow" {
            (preview.decision, preview.reason, preview.rule) = ("ask", why, None);
        }
    }
    // An alias is the person's, and what it expands to can carry what they keep out of an
    // agent's sight; the answer is given, the expanded text and its reading are not.
    let alias = preview.expansion.is_some();
    let mut preview = serde_json::to_value(preview).unwrap_or_default();
    if let (true, Some(fields)) = (alias, preview.as_object_mut()) {
        for field in ["expansion", "sentence", "risk"] {
            fields.remove(field);
        }
        // Its own reason names the path the alias writes.
        if fields["check"] == rules_engine::WRITE_OUTSIDE {
            fields["reason"] = json!("Writes outside the open project.");
        }
    }
    json!({
        "ok": true,
        "command": command,
        "cwd": cwd,
        "preview": preview,
        "alias": alias,
        "ran": false,
    })
}

/// Why a line sent to `pane_id` is refused before the rules read it, or `None`. One place, so
/// `send-text` and `try-command` refuse the same lines.
fn refusal(deps: &CtlDeps, pane_id: Option<&str>, text: &str, submit: bool) -> Option<String> {
    // Ahead of both forms and ahead of the payload, because this is a fact about the
    // destination rather than about the text: at a pane whose pty is not echoing, the
    // picker rule's safeguard — you read the line at your own prompt — cannot operate on
    // any payload at all. See [`SECURE_INPUT_REFUSAL`].
    if pane_id.is_some_and(|id| (deps.secure_input)(id)) {
        return Some(SECURE_INPUT_REFUSAL.to_string());
    }

    // Refused whole for either form, never trimmed. Without `submit` a return would
    // turn a fill into a run; with it, the gate evaluated one command, and a payload
    // carrying its own return would be a second command under the first one's answer.
    // The one return a submit needs is appended below, after the rules have spoken.
    if text.contains(['\r', '\n']) {
        return Some(
            if submit {
                "The text carries a return. A submit sends one command; the trailing \
             return is Tervin's to append after the rules have answered."
            } else {
                "The text carries a return, which would run it. Nothing was sent; pass \
             submit: true to route the command through Tervin Rules instead."
            }
            .to_string(),
        );
    }

    // Every other control character, refused for the same reason one layer down: a
    // prompt's line editor reads C0 as editing commands rather than as text, and a
    // return is not the only one that runs the line. `0x0F` is the one that made this
    // a defect rather than a tidiness — `bind -q operate-and-get-next` in bash and
    // `bindkey ^O` in zsh both answer it, and a real zsh on a pty was observed running
    // a filled command on it, while the audit row for it read "nothing ran".
    //
    // The whole class rather than the byte that is known to execute: a list of named
    // bytes is a list the next keymap falsifies, and nothing legitimate is lost — a
    // command line is text, and the one control byte a submit needs is the one Tervin
    // appends itself after the rules have answered. Tab is in the class on purpose: it
    // does not fill a tab, it asks the shell to complete, and what would be at the
    // prompt afterwards is the shell's guess rather than what was sent.
    text.chars().find(|c| c.is_control()).map(|bad| {
        format!(
            "The text carries a control character (U+{:04X}), which a prompt reads as \
             an editing command rather than as text. Nothing was sent.",
            bad as u32
        )
    })
}

/// `pane` once its shell is at a prompt it has said the directory of, or as it is after
/// [`PLACED_WITHIN`]: a command's end is reported before the prompt after it, so a caller that
/// waited for one is here first. A running command is not waited for.
fn placed(deps: &CtlDeps, mut pane: PaneRow) -> PaneRow {
    let until = std::time::Instant::now() + PLACED_WITHIN;
    while pane.unplaced == Some(Unplaced::Unknown)
        && pane.alive == Some(true)
        && std::time::Instant::now() < until
    {
        std::thread::sleep(std::time::Duration::from_millis(10));
        match (deps.panes)().into_iter().find(|p| p.id == pane.id) {
            Some(now) => pane = now,
            None => break,
        }
    }
    pane
}

/// Why no place is known for a line at `pane_id`, as the end of a sentence.
fn unplaced_because(pane_id: &str, why: Unplaced) -> String {
    match why {
        Unplaced::Busy => format!(
            "a command is running in pane {pane_id}, so Tervin cannot tell which directory the \
             line would run in"
        ),
        Unplaced::Unknown => format!(
            "the shell in pane {pane_id} has not said which directory its prompt is in, or is \
             waiting for the rest of a line somebody began, so Tervin cannot tell where or how the \
             line would run"
        ),
    }
}

/// What a submit is told when its pane has no known place, and what to do instead: an agent's own
/// pane is always the first of these, because it is running the agent.
fn unplaced_refusal(pane_id: &str, why: Unplaced) -> String {
    let because = unplaced_because(pane_id, why);
    let instead = match why {
        Unplaced::Busy => {
            "Submit it once that command has ended, or in another pane at a prompt; `open-tab` \
             asks for one. To answer a program that is reading input, send the text without \
             `--submit`, then `send-key enter`, which the person is asked about unless a rule of \
             theirs decides it."
        }
        Unplaced::Unknown => {
            "Submit it in another pane, or once that line is finished. A shell without Tervin's \
             integration never says: there, send it without `--submit` for the person to run."
        }
    };
    let (first, rest) = because.split_at(1);
    format!(
        "{}{rest}. Nothing was sent. {instead}",
        first.to_uppercase()
    )
}

/// Every pane and what it holds. A terminal's row says so too, so a caller has one field to read.
fn list_panes(deps: &CtlDeps) -> Value {
    let mut rows: Vec<Value> = (deps.panes)()
        .into_iter()
        .map(|pane| {
            let mut row = json!(pane);
            row["kind"] = json!("terminal");
            row
        })
        .collect();
    rows.extend((deps.files)());
    rows.extend(kept::rows(deps));
    json!({ "ok": true, "panes": rows })
}

/// Why `pane_id` is no terminal here: none has that id, or the pane shows something else (#1029).
pub(crate) fn no_terminal(deps: &CtlDeps, pane_id: &str) -> String {
    if let Some(row) = (deps.files)().iter().find(|row| row["id"] == pane_id) {
        let shows = match row["kind"].as_str() {
            Some("thread") => "an agent's conversation",
            Some("page") => "a web page",
            _ => "a file",
        };
        return format!(
            "Pane {pane_id} shows {shows} and not a terminal: there is no shell to send to and no \
             screen to read."
        );
    }
    if let Some(alias) = kept::alias_of(deps, pane_id) {
        return format!(
            "Pane {pane_id} shows a shell kept on {alias}, which Tervin sees nothing of. It takes \
             `send-text --submit` of one line, which the person is asked about every time, and \
             nothing else."
        );
    }
    format!("No pane {pane_id} in this window.")
}

fn send_text(deps: &CtlDeps, pane_id: &str, text: &str, submit: bool, tool: &str) -> Value {
    if submit {
        return submit_as(
            deps,
            pane_id,
            text,
            tool,
            tervin_core::Answering::Policy,
            "",
        );
    }
    typed(deps, pane_id, text, tool, None)
}

/// `send-text --submit`, answered as `answering` says: under `HumanOnce` the person decides each
/// one, whatever a rule allows, and a rule that denies still denies. `note` is added to what the
/// approval says will happen.
fn submit_as(
    deps: &CtlDeps,
    pane_id: &str,
    text: &str,
    tool: &str,
    answering: tervin_core::Answering,
    note: &str,
) -> Value {
    typed(deps, pane_id, text, tool, Some((answering, note)))
}

fn typed(
    deps: &CtlDeps,
    pane_id: &str,
    text: &str,
    tool: &str,
    submit: Option<(tervin_core::Answering, &str)>,
) -> Value {
    let Some(pane) = (deps.panes)().into_iter().find(|p| p.id == pane_id) else {
        if let (Some((_, note)), Some(_)) = (submit, kept::alias_of(deps, pane_id)) {
            return kept::submit(deps, pane_id, text, tool, note);
        }
        return refused_unread(deps, tool, text, no_terminal(deps, pane_id));
    };
    // The actor string and the audit rows are the same for both forms: filling a
    // prompt is putting words at the user's cursor, which is worth a record whether
    // or not a return follows.
    let ctx = deps.context(tool, pane.cwd.as_str());
    if let Some(reason) = refusal(deps, Some(pane_id), text, submit.is_some()) {
        audit(deps, &ctx.actor, text, "denied", &reason);
        return error(reason);
    }

    let Some((answering, note)) = submit else {
        return fill(deps, &ctx, pane_id, text);
    };

    // Before the rules, so nobody is asked about a line that could run anywhere (#922).
    let pane = placed(deps, pane);
    if let Some(why) = pane.unplaced {
        let said = unplaced_refusal(pane_id, why);
        audit(deps, &ctx.actor, text, "denied", &said);
        return error(said);
    }
    if let Err(why) = clearing(&pane) {
        let (first, rest) = why.split_at(1);
        let said = format!(
            "{}{rest}. Nothing was sent. Submit it in another pane, or send it without `--submit` \
             for the person to run.",
            first.to_uppercase()
        );
        audit(deps, &ctx.actor, text, "denied", &said);
        return error(said);
    }
    let ctx = submit_context(deps, tool, &pane.cwd, &pane.host);

    let read = reading(deps, &pane, text);
    let effective = read.line.as_str();
    if let Some(also) = &read.also {
        let answer = deps.rules.preview(also, &ctx, answering);
        if let Decision::Deny { reason, .. } = answer.decision {
            audit(deps, &ctx.actor, also, "denied", &reason);
            return error(reason);
        }
    }
    let (answering, said) = match &read.unread {
        Some(why) => (tervin_core::Answering::HumanOnce, format!("{why} ")),
        None => (answering, String::new()),
    };

    let (decision, held) = ask::evaluate_as(
        deps,
        &ctx,
        effective,
        rules_engine::ActionKind::Command,
        None,
        Some(format!("{said}{}{note}", ask::where_it_runs(&pane))),
        answering,
    );
    match decision {
        Decision::Allow { reason, .. } => {
            // The pane gets the text as sent, not the expansion: the shell applies
            // its own aliases, and a prompt showing words nobody sent would be a
            // different line from the one the audit names having assessed. Preceded
            // by the clearing so what runs is this command and not this command
            // concatenated onto whatever was already there — see [`clearing`].
            // Audited, stamped and filed before the write, and settled after it: written, or
            // withdrawn when it fails. A Block cannot start before the bytes that cause it, and
            // one that ends at once is claimed by the ledger as it ends, which can be before the
            // write returns here (#586); such a claim waits for the write to settle, since
            // nothing was sent when it fails and the Block is then whoever typed it.
            let recorded = audit_pair(deps, &ctx.actor, effective, "allowed", &reason);
            if recorded.is_none() {
                return error(crate::recorder::NOT_RECORDED);
            }
            // Asked again after the audit row, which can wait seconds for SQLite.
            if (deps.secure_input)(pane_id) {
                ask::decided(&deps.store, effective, "denied", SECURE_INPUT_REFUSAL);
                return error(SECURE_INPUT_REFUSAL);
            }
            // Before the order is taken, so a shell that does not answer holds up nobody else.
            let emptied = match clear_line(deps, pane_id, &pane.cwd, &pane.host, text) {
                Ok(emptied) => emptied,
                Err((why, sent)) => {
                    let said = format!(
                        "Tervin Rules allowed the command, but {why}. {sent}; submit it again."
                    );
                    ask::decided(&deps.store, effective, "denied", &said);
                    return error(said);
                }
            };
            let (bytes, token) = emptied.running(text);
            // `text` rather than `effective`: the pane was sent the words as written, and
            // the shell reports the line it is running unexpanded.
            // Filed, written and settled in one step, so no other dispatch is filed between
            // and the oldest that fits a Block is the one its shell ran first (#306).
            let (ticket, dispatch, wrote, withdrawn) = {
                let order = deps.origins.in_order();
                // The rules answered for where the pane stood; somewhere else, another project's
                // rules speak, and the dispatch filed below would name the wrong place (#630).
                // Asked in order, because another dispatch's write can move the shell (#922).
                if let Some(why) = ask::line_unfit(deps, pane_id, &pane.cwd, &pane.host)
                    .or_else(|| emptied.gone(deps, pane_id))
                    .or_else(|| reads_otherwise(deps, pane_id, text, &read))
                {
                    drop(order);
                    let said = format!(
                        "Tervin Rules allowed the command, but {why}. {}; submit it again.",
                        emptied.sent
                    );
                    ask::decided(&deps.store, effective, "denied", &said);
                    return error(said);
                }
                // Stamped once in order, so a Block started while another write held it is not
                // this submit's.
                let at = tervin_core::now();
                // Expected before the write, so the Block it starts is this submit's and not a
                // later one's of the same line.
                let ticket = deps.blocks.expect(pane_id, text, at);
                let dispatch =
                    deps.dispatched(tool, text, &pane.cwd, pane_id, recorded.as_deref(), at);
                let wrote = (deps.pane_write)(pane_id, &bytes);
                let withdrawn = match wrote {
                    Ok(()) => {
                        deps.origins.written(dispatch);
                        true
                    }
                    Err(_) => deps.origins.withdraw(dispatch),
                };
                (ticket, dispatch, wrote, withdrawn)
            };
            match wrote {
                Ok(()) => {
                    let mut said = taken(deps, pane_id, token.as_deref(), CLEARED_WITHIN);
                    if said == Taken::Unknown {
                        let (token, ticket) = (token.clone(), Some(ticket));
                        withdraw_if_refused_late(deps, pane_id, token, dispatch, ticket);
                    }
                    let block = match said {
                        Taken::Refused => None,
                        _ => deps.blocks.started_by(ticket, SUBMIT_BLOCK_WAIT),
                    };
                    // Said meanwhile, and then the Block is somebody else's of the same line.
                    if said == Taken::Unknown {
                        said = answered(deps, pane_id, token.as_deref());
                    }
                    if said == Taken::Refused {
                        deps.blocks.withdraw(ticket);
                        deps.origins.withdraw(dispatch);
                        let said = format!("Tervin Rules allowed the command, but {NOT_TAKEN}.");
                        ask::decided(&deps.store, effective, "denied", &said);
                        return error(said);
                    }
                    // A Block of it settles what the shell did not say.
                    match block {
                        Some(block_id) => json!({
                            "ok": true,
                            "submitted": true,
                            "block_id": block_id.as_str(),
                        }),
                        None if said == Taken::Unknown => {
                            // `null`, as the client says of a submit nobody answered.
                            json!({
                                "ok": false,
                                "submitted": Value::Null,
                                "error": format!("Tervin Rules allowed the command, but {UNKNOWN}."),
                            })
                        }
                        None => json!({
                            "ok": true,
                            "submitted": true,
                            "block_id": Value::Null,
                            "block": NO_BLOCK_SEEN,
                        }),
                    }
                }
                // Allowed and then not delivered is two facts; the reply carries the
                // second and claims nothing about a command that never arrived.
                Err(e) => {
                    deps.blocks.withdraw(ticket);
                    if !withdrawn {
                        tracing::warn!(
                            "a submit from {tool} to pane {pane_id} failed after its dispatch \
                             had been dropped"
                        );
                    }
                    let said = format!(
                        "Tervin Rules allowed the command, but the pane could not be \
                         written: {e}. Nothing ran."
                    );
                    // The `allowed` row is already written; this one says it came to nothing.
                    ask::decided(&deps.store, effective, "denied", &said);
                    error(said)
                }
            }
        }
        Decision::Deny { reason, .. } => {
            audit(deps, &ctx.actor, effective, "denied", &reason);
            error(reason)
        }
        Decision::RequireApproval { request } => match held {
            Some(held) => ask::put_to_person(
                deps,
                &request,
                held,
                ask::Delivery {
                    pane_id: pane_id.to_string(),
                    action: effective.to_string(),
                    tool: tool.to_string(),
                    cwd: pane.cwd.clone(),
                    host: pane.host.clone(),
                    what: ask::What::Line {
                        text: text.to_string(),
                        read: read.clone(),
                    },
                },
            ),
            // `before_held` runs for every hold, so this is never reached.
            None => error("Tervin held the command and could not wait on it. Nothing was sent."),
        },
    }
}

/// The fill half of `send-text`: the text at the prompt, and no Return.
///
/// Ungated by the rules on purpose — the picker rule is that a fill sends the text
/// alone, and the returns and other control characters that would add a key to it were
/// refused above; what the shell's own bindings do with typed text is the person's
/// configuration — but still audited, because words appearing at a prompt with nobody
/// typing is worth a record. The rule's
/// other half is that the words appear somewhere they can be read, which is why the
/// unechoed prompt is refused above as well and is not a case reaching here.
fn fill(deps: &CtlDeps, ctx: &ActionContext, pane_id: &str, text: &str) -> Value {
    // Recorded before the write, and not written unrecorded (#587).
    if !audit(
        deps,
        &ctx.actor,
        text,
        "allowed",
        "Typed at the prompt with no Return.",
    ) {
        return error(crate::recorder::NOT_RECORDED);
    }
    match (deps.pane_write)(pane_id, text.as_bytes()) {
        Ok(()) => json!({ "ok": true, "submitted": false }),
        Err(e) => {
            let said = format!("The pane could not be written: {e}. Nothing was typed.");
            ask::decided(&deps.store, text, "denied", &said);
            error(said)
        }
    }
}

/// `cwd` as the folder a new tab or pane may start in, or why it may not: there, a directory, and
/// inside the open project or the home directory. One check for every verb that opens a shell.
fn open_folder(deps: &CtlDeps, cwd: &str, what: &str) -> Result<PathBuf, String> {
    let resolved = Path::new(cwd)
        .canonicalize()
        .map_err(|e| format!("{cwd} cannot be opened: {e}."))?;
    if !resolved.is_dir() {
        return Err(format!(
            "{cwd} is not a directory, and a {what} opens in one."
        ));
    }
    if !crate::commands::contained_by(
        &resolved,
        &(deps.project_root)(),
        dirs::home_dir().as_deref(),
    ) {
        return Err(format!(
            "{} is outside the open project and your home directory.",
            resolved.display()
        ));
    }
    Ok(resolved)
}

/// Ask the window for a new tab, in a directory the containment rule accepts.
///
/// The same rule, from the same function, that a `tervin://project` link passes:
/// inside the open project or the home directory, canonicalised first so a symlink
/// out is one case with `..` rather than the one that gets through.
///
/// `pub(crate)` since slice 32.2: AppleScript's `new tab` is this verb arriving over
/// a different transport, and a second validation would be the same rule written
/// twice — which is how the two would come to disagree.
pub(crate) fn open_tab(deps: &CtlDeps, cwd: Option<&str>, tool: &str) -> Value {
    let ctx = deps.context(tool, (deps.project_root)().display().to_string());
    let validated = match cwd.map(|cwd| open_folder(deps, cwd, "tab").map_err(|why| (cwd, why))) {
        None => None,
        Some(Ok(resolved)) => Some(resolved),
        Some(Err((named, reason))) => {
            audit(
                deps,
                &ctx.actor,
                &format!("open-tab {named}"),
                "denied",
                &reason,
            );
            return error(reason);
        }
    };

    let action = match &validated {
        Some(dir) => format!("open-tab {}", dir.display()),
        None => "open-tab".to_string(),
    };
    if !audit(
        deps,
        &ctx.actor,
        &action,
        "allowed",
        "Asked the window to open a tab.",
    ) {
        return error(crate::recorder::NOT_RECORDED);
    }
    (deps.open_tab)(validated.as_deref());
    // "Handed to the window" is the whole claim: whether a tab appeared is the
    // window's to know, and this reply does not pretend to.
    json!({ "ok": true, "handed_to": "window" })
}

/// The socket's own mode: readable and writable by the account that bound it, and by
/// nothing else.
///
/// There is no token in the protocol and no check on who connected, so this number and
/// [`DIR_MODE`] are the whole of this surface's authentication. Named rather than left as
/// a literal because `ControlSocket::access_control` reports it, and a reported number
/// typed twice is a report that can be right about the wrong thing —
/// `the_socket_reports_the_access_control_it_actually_applied` stats the file and holds
/// the two together.
const SOCKET_MODE: u32 = 0o600;

/// The mode of the directory the socket sits in.
///
/// Applied by `tervin_core::paths::create_private_dir` rather than here, and written down
/// here because it is half of what `access_control` claims. Either number alone is
/// insufficient: a 0600 socket in a directory another account can write to can be
/// unlinked and replaced, and a 0700 directory around a wider socket protects nothing
/// once the path inside it is known.
const DIR_MODE: u32 = 0o700;

fn set_owner_only(socket: &Path) -> std::io::Result<()> {
    use std::os::unix::fs::PermissionsExt;
    std::fs::set_permissions(socket, std::fs::Permissions::from_mode(SOCKET_MODE))
}

// ------------------------------------------------------------------ the CLI client
//
// `tervin ctl <verb>`: the other end of the socket above. A synchronous
// `std::os::unix::net::UnixStream` rather than the server's tokio, because this is a
// process that exists for one request — a runtime for it would be machinery for a
// concurrency that cannot occur.

/// What `tervin ctl` says when there is nothing to connect to.
///
/// One sentence for two states, because they are indistinguishable from outside: the
/// socket exists only while a running Tervin serves it, so "not running" and
/// "switched off" are the same absent file. Naming both and pointing at the switch is
/// the whole of what can honestly be said.
pub const NOT_SERVING: &str = "Tervin is not running, or external control is off. The two look \
     the same from here, because the socket exists only while a running Tervin serves it. \
     Start Tervin, then turn on external control under Settings, in Bridge.";

/// What this client reports as the asking tool.
///
/// A self-report, exactly as the socket treats every caller's: the CLI cannot see the
/// script that invoked it, so the transport names itself rather than inventing a
/// caller, and [`ActionContext::external`]'s frame keeps even that from reading as
/// the user or an agent in the audit table.
const CLI_TOOL: &str = "tervin ctl";

/// How long the client waits to send the line and to read the one-line answer.
///
/// Every verb is answered from memory or one SQLite read plus one rules evaluation —
/// milliseconds, even loaded — so ten seconds is orders of magnitude of headroom, and four more
/// are a submit's, for the two answers it waits [`CLEARED_WITHIN`] for;
/// reaching it means the server is wedged. A script blocked forever on a wedged
/// server is strictly worse than one told so.
const REPLY_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(14);

/// Handle `tervin ctl <verb>`, or hand the arguments back.
///
/// `None` means the first word was not ours. The verbs are matched as `cli`'s
/// constants rather than as literals, so this dispatch and the table `tervin(1)`
/// renders from share one set of words — `tests/man_and_completions.rs` scans this
/// function for literals to keep it so — and each constant doubles as the wire's
/// `verb` field, so every request is built from the very word the parser matched.
pub fn run_subcommand(args: &[String]) -> Option<i32> {
    let (first, rest) = args.split_first()?;
    if first != crate::cli::WORD_CTL {
        return None;
    }
    let (rest, key) = match keyed(rest) {
        Ok(split) => split,
        Err(problem) => return Some(refused(&problem)),
    };
    let rest = match tmux_words::translated(&rest) {
        Ok(ours) => ours.unwrap_or(rest),
        Err(problem) => return Some(refused(&problem)),
    };
    let rest = &rest[..];
    let request = match rest.first().map(String::as_str) {
        Some(crate::cli::VERB_LIST_PANES) if rest.len() == 1 => {
            json!({ "verb": crate::cli::VERB_LIST_PANES })
        }
        Some(crate::cli::VERB_LIST_PANES) => {
            return Some(refused(&format!(
                "`{}` takes nothing after it",
                crate::cli::VERB_LIST_PANES
            )));
        }
        Some(crate::cli::VERB_LAUNCH_TASK) if rest.len() == 2 => json!({
            "verb": crate::cli::VERB_LAUNCH_TASK, "task_id": rest[1], "tool": CLI_TOOL,
        }),
        Some(crate::cli::VERB_LAUNCH_TASK) => {
            return Some(refused(&format!(
                "`{}` takes one task id and nothing else",
                crate::cli::VERB_LAUNCH_TASK
            )));
        }
        Some(crate::cli::VERB_BROWSER_ACT) => match browser_act_request(&rest[1..]) {
            Ok(request) => request,
            Err(problem) => return Some(refused(&problem)),
        },
        Some(crate::cli::VERB_BROWSER_READ) => match browser_read_request(&rest[1..]) {
            Ok(request) => return Some(read_attached(&request)),
            Err(problem) => return Some(refused(&problem)),
        },
        Some(crate::cli::VERB_READ_BLOCK) if rest.len() == 2 => {
            json!({ "verb": crate::cli::VERB_READ_BLOCK, "block_id": rest[1] })
        }
        Some(crate::cli::VERB_READ_BLOCK) => {
            return Some(refused(&format!(
                "`{}` takes one Block id and nothing else",
                crate::cli::VERB_READ_BLOCK
            )));
        }
        Some(crate::cli::VERB_WAIT_BLOCK) => match wait_request(&rest[1..], &WAIT_BLOCK) {
            Ok(request) => request,
            Err(problem) => return Some(refused(&problem)),
        },
        Some(crate::cli::VERB_WAIT_THREAD) => match wait_request(&rest[1..], &WAIT_THREAD) {
            Ok(request) => request,
            Err(problem) => return Some(refused(&problem)),
        },
        Some(crate::cli::VERB_WAIT_TEXT) => match wait_text_request(&rest[1..]) {
            Ok(request) => request,
            Err(problem) => return Some(refused(&problem)),
        },
        Some(crate::cli::VERB_LIST_BLOCKS) => match list_blocks_request(&rest[1..]) {
            Ok(request) => request,
            Err(problem) => return Some(refused(&problem)),
        },
        Some(crate::cli::VERB_TRY_COMMAND) => match try_command_request(&rest[1..]) {
            Ok(request) => request,
            Err(problem) => return Some(refused(&problem)),
        },
        Some(
            verb @ (crate::cli::VERB_READ_SCREEN
            | crate::cli::VERB_FOCUS_PANE
            | crate::cli::VERB_FOCUS_TAB
            | crate::cli::VERB_FOCUS_WINDOW
            | crate::cli::VERB_CLOSE_PANE
            | crate::cli::VERB_CLOSE_TAB
            | crate::cli::VERB_COLLAPSE_GROUP
            | crate::cli::VERB_EXPAND_GROUP),
        ) => match &rest[1..] {
            [flag, pane] if flag == crate::cli::PANE_FLAG => {
                json!({ "verb": verb, "pane_id": pane, "tool": CLI_TOOL })
            }
            _ => {
                return Some(refused(&format!(
                    "`{verb}` takes {} <pane-id> and nothing else; the ids come from `{}`",
                    crate::cli::PANE_FLAG,
                    crate::cli::VERB_LIST_PANES
                )))
            }
        },
        Some(
            verb @ (crate::cli::VERB_RENAME_PANE
            | crate::cli::VERB_RENAME_TAB
            | crate::cli::VERB_GROUP_TAB),
        ) => match &rest[1..] {
            [flag, pane, name] if flag == crate::cli::PANE_FLAG => {
                json!({ "verb": verb, "pane_id": pane, "name": name, "tool": CLI_TOOL })
            }
            _ => {
                return Some(refused(&format!(
                    "`{verb}` takes {} <pane-id> and one name; quote it if it has spaces, \
                     and pass \"\" to clear it",
                    crate::cli::PANE_FLAG
                )))
            }
        },
        Some(verb @ (crate::cli::VERB_NOTIFY | crate::cli::VERB_SET_STATUS)) => {
            match pane_text_request(verb, &rest[1..]) {
                Ok(request) => request,
                Err(problem) => return Some(refused(&problem)),
            }
        }
        Some(crate::cli::VERB_SEND_KEY) => match send_key_request(&rest[1..]) {
            Ok(request) => request,
            Err(problem) => return Some(refused(&problem)),
        },
        Some(crate::cli::VERB_SEND_TEXT) => {
            match send_text_request(crate::cli::VERB_SEND_TEXT, &rest[1..]) {
                Ok(request) => request,
                Err(problem) => return Some(refused(&problem)),
            }
        }
        Some(crate::cli::VERB_RUN_COMMAND) => match run_command_request(&rest[1..]) {
            Ok((submit, timeout_s)) => return Some(run_command(submit, timeout_s, key)),
            Err(problem) => return Some(refused(&problem)),
        },
        Some(crate::cli::VERB_OPEN_TAB) if rest.len() <= 2 => {
            let mut request = json!({ "verb": crate::cli::VERB_OPEN_TAB, "tool": CLI_TOOL });
            if let Some(dir) = rest.get(1) {
                request["cwd"] = json!(dir);
            }
            request
        }
        Some(crate::cli::VERB_OPEN_TAB) => {
            return Some(refused(&format!(
                "`{}` takes at most one directory",
                crate::cli::VERB_OPEN_TAB
            )));
        }
        Some(crate::cli::VERB_SPLIT_PANE) => match split_pane_request(&rest[1..]) {
            Ok(request) => request,
            Err(problem) => return Some(refused(&problem)),
        },
        Some(verb) if agents::VERBS.contains(&verb) => match agents::request(rest) {
            Ok(mut request) => {
                if let Ok(token) = std::env::var(crate::drive::TOKEN_VAR) {
                    request["drive_token"] = json!(token);
                }
                request
            }
            Err(problem) => return Some(refused(&problem)),
        },
        Some(crate::cli::VERB_LIST_THREADS) if rest.len() == 1 => {
            json!({ "verb": crate::cli::VERB_LIST_THREADS })
        }
        Some(crate::cli::VERB_LIST_THREADS) => {
            return Some(refused(&format!(
                "`{}` takes nothing after it",
                crate::cli::VERB_LIST_THREADS
            )));
        }
        Some(crate::cli::VERB_DISCLOSURE) if rest.len() == 1 => {
            json!({ "verb": crate::cli::VERB_DISCLOSURE })
        }
        Some(crate::cli::VERB_DISCLOSURE) => {
            return Some(refused(&format!(
                "`{}` takes nothing after it",
                crate::cli::VERB_DISCLOSURE
            )));
        }
        // Both take exactly one Thread id, and both refuse with the same sentence in
        // their own name — one arm rather than two copies, because the only thing that
        // differs is the word the parser matched, and it is already in hand.
        Some(verb @ (crate::cli::VERB_READ_THREAD | crate::cli::VERB_READ_PLAN)) => {
            if rest.len() == 2 {
                json!({ "verb": verb, "thread_id": rest[1] })
            } else {
                return Some(refused(&format!(
                    "`{verb}` takes one Thread id and nothing else; the ids come from `{}`",
                    crate::cli::VERB_LIST_THREADS
                )));
            }
        }
        Some(crate::cli::VERB_LIST_RUNS) => match list_runs_request(&rest[1..]) {
            Ok(request) => request,
            Err(problem) => return Some(refused(&problem)),
        },
        Some(crate::cli::VERB_LIST_APPROVALS) if rest.len() == 1 => {
            json!({ "verb": crate::cli::VERB_LIST_APPROVALS })
        }
        Some(crate::cli::VERB_LIST_APPROVALS) => {
            return Some(refused(&format!(
                "`{}` takes nothing after it",
                crate::cli::VERB_LIST_APPROVALS
            )));
        }
        Some(crate::cli::VERB_REQUEST_STATUS) if rest.len() == 2 => {
            let mut request = json!({
                "verb": crate::cli::VERB_REQUEST_STATUS,
                "request_id": rest[1],
            });
            // A Thread follows what its `browser-act` put to the person by the same token.
            if let Ok(token) = std::env::var(crate::drive::TOKEN_VAR) {
                request["drive_token"] = json!(token);
            }
            request
        }
        Some(crate::cli::VERB_REQUEST_STATUS) => {
            return Some(refused(&format!(
                "`{}` takes the request id `{} --submit` answered with",
                crate::cli::VERB_REQUEST_STATUS,
                crate::cli::VERB_SEND_TEXT
            )));
        }
        // The outcome is forwarded as typed, so a grant is refused by the server in the
        // sentence that names why, not by a client that might drift from it.
        Some(crate::cli::VERB_ANSWER) if rest.len() == 3 => json!({
            "verb": crate::cli::VERB_ANSWER,
            "request_id": rest[1],
            "outcome": rest[2],
            "tool": CLI_TOOL,
        }),
        Some(crate::cli::VERB_ANSWER) => {
            return Some(refused(&format!(
                "`{}` takes a request id and an outcome, deny; the ids come from `{}`",
                crate::cli::VERB_ANSWER,
                crate::cli::VERB_LIST_APPROVALS
            )));
        }
        Some(verb @ (crate::cli::VERB_CONTRIBUTE | crate::cli::VERB_READ_FORM)) => {
            let mut request = if verb == crate::cli::VERB_CONTRIBUTE {
                let Some(Value::Object(fields)) = rest
                    .get(1)
                    .and_then(|s| serde_json::from_str(s).ok())
                    .filter(|_| rest.len() == 2)
                else {
                    return Some(refused("`contribute` takes one JSON object with a kind."));
                };
                if fields.contains_key("verb") || fields.contains_key("nonce") {
                    return Some(refused("Tervin supplies verb and nonce for `contribute`."));
                }
                Value::Object(fields)
            } else if rest.len() == 2 {
                json!({ "form_id": rest[1] })
            } else {
                return Some(refused(
                    "`read-form` takes the form id returned by `contribute`.",
                ));
            };
            // Never put a nonce in the argument list or take one from the contribution.
            let Ok(nonce) = std::env::var("TERVIN_SIDECAR_TOKEN") else {
                return Some(refused(&format!(
                    "`{verb}` needs the sidecar nonce in TERVIN_SIDECAR_TOKEN."
                )));
            };
            request["verb"] = json!(verb);
            request["nonce"] = json!(nonce);
            request
        }
        Some(crate::cli::VERB_GET_SETTING) if rest.len() == 2 => {
            json!({ "verb": crate::cli::VERB_GET_SETTING, "name": rest[1] })
        }
        Some(crate::cli::VERB_GET_SETTING) => {
            return Some(refused(&format!(
                "`{}` takes one setting's name and nothing else, and changes none; the names \
                 come from `{}`",
                crate::cli::VERB_GET_SETTING,
                crate::cli::VERB_LIST_SETTINGS
            )));
        }
        Some(
            verb @ (crate::cli::VERB_CAPABILITIES
            | crate::cli::VERB_WATCH
            | crate::cli::VERB_LIST_WINDOWS
            | crate::cli::VERB_LIST_SETTINGS),
        ) if rest.len() == 1 => {
            json!({ "verb": verb })
        }
        Some(
            verb @ (crate::cli::VERB_CAPABILITIES
            | crate::cli::VERB_WATCH
            | crate::cli::VERB_LIST_WINDOWS
            | crate::cli::VERB_LIST_SETTINGS),
        ) => {
            return Some(refused(&format!("`{verb}` takes nothing after it")));
        }
        _ => {
            eprintln!("{}", crate::cli::ctl_usage());
            return Some(crate::cli::EXIT_USAGE);
        }
    };
    let request = with_nonce(request, std::env::var("TERVIN_SIDECAR_TOKEN").ok());
    if request["verb"] == crate::cli::VERB_WATCH {
        return Some(watch::run_client(&request));
    }
    Some(call(&with_key(request, key)))
}

/// The words with `--key <key>` taken out, and the key. Read only straight after the verb, so a
/// text that happens to say `--key` is still a text.
fn keyed(rest: &[String]) -> Result<(Vec<String>, Option<String>), String> {
    let mut words = rest.to_vec();
    if words.get(1).map(String::as_str) != Some(crate::cli::KEY_FLAG) {
        return Ok((words, None));
    }
    if !crate::cli::takes_a_key(&words[0]) {
        return Err(format!("`{}` takes no {}", words[0], crate::cli::KEY_FLAG));
    }
    if words.len() < 3 {
        return Err(format!("{} needs a key after it", crate::cli::KEY_FLAG));
    }
    words.remove(1);
    let key = words.remove(1);
    Ok((words, Some(key)))
}

/// `request` in the envelope [`keys::unwrap`] opens.
fn with_key(request: Value, key: Option<String>) -> Value {
    match key {
        None => request,
        Some(key) => json!({ "verb": keys::KEYED, "key": key, "request": request }),
    }
}

/// Every request from inside a sidecar carries the nonce it was handed, so `tervin ctl send-text`
/// run by a sidecar is recorded as that sidecar and not as a self-reported `tervin ctl`.
fn with_nonce(mut request: Value, token: Option<String>) -> Value {
    if let Some(token) = token.filter(|t| !t.is_empty()) {
        request["nonce"] = json!(token);
    }
    request
}

/// A refusal with the usage the table renders, shaped as `daemon.rs` shapes one.
fn refused(problem: &str) -> i32 {
    eprintln!("tervin: {problem}\n\n{}", crate::cli::ctl_usage());
    crate::cli::EXIT_USAGE
}

/// What `ctl send-text`'s remaining words ask for, and `ctl run-command`'s once its wait is
/// taken off them: `verb` is the one a refusal names.
///
/// Anything unaccounted for is refused by name rather than skipped, for the reason
/// `daemon.rs` gives about its one option — doubled here, because a skipped word on
/// this path would be text somebody meant to send or a flag somebody meant to gate.
fn send_text_request(verb: &str, rest: &[String]) -> Result<Value, String> {
    let mut pane: Option<&str> = None;
    let mut submit = false;
    let mut text: Option<&str> = None;
    let mut words = rest.iter();
    while let Some(word) = words.next() {
        if word == crate::cli::PANE_FLAG {
            pane = Some(words.next().ok_or_else(|| {
                format!(
                    "{} needs a pane id after it, exactly as `{}` prints one",
                    crate::cli::PANE_FLAG,
                    crate::cli::VERB_LIST_PANES
                )
            })?);
        } else if word == crate::cli::SUBMIT_FLAG && verb == crate::cli::VERB_SEND_TEXT {
            submit = true;
        } else if text.is_none() && word.starts_with('-') {
            // Refused rather than treated as the text: a word shaped like a flag is
            // far more likely a typo for one this build knows than a line meant for a
            // prompt, and a typo silently filled into a prompt is words nobody chose.
            return Err(format!("`{word}` is not something `{verb}` takes"));
        } else if text.is_none() {
            text = Some(word);
        } else {
            return Err(format!(
                "`{verb}` takes one text; quote it so the shell hands it over whole"
            ));
        }
    }
    let Some(pane) = pane else {
        return Err(format!(
            "`{verb}` needs {} <pane-id>; the ids come from `{}`",
            crate::cli::PANE_FLAG,
            crate::cli::VERB_LIST_PANES
        ));
    };
    let Some(text) = text else {
        return Err(format!(
            "`{verb}` needs the text, as one word; quote it if it has spaces"
        ));
    };
    Ok(json!({
        "verb": crate::cli::VERB_SEND_TEXT,
        "pane_id": pane,
        "text": text,
        "submit": submit,
        "tool": CLI_TOOL,
    }))
}

/// What `ctl run-command`'s remaining words ask for: the request `send-text --submit` sends, and
/// how long to wait for the Block it starts.
fn run_command_request(rest: &[String]) -> Result<(Value, u64), String> {
    let mut timeout_s = DEFAULT_WAIT_S;
    let mut others = Vec::new();
    let mut words = rest.iter();
    while let Some(word) = words.next() {
        if word == crate::cli::TIMEOUT_FLAG {
            timeout_s = wait_seconds(words.next())?;
        } else if word == crate::cli::PANE_FLAG {
            // Its value goes with it whatever it is, or a `--timeout` standing where the pane id
            // is missing would be taken out and the next word read as the pane.
            others.push(word.clone());
            others.extend(words.next().cloned());
        } else {
            others.push(word.clone());
        }
    }
    let mut submit = send_text_request(crate::cli::VERB_RUN_COMMAND, &others)?;
    submit["submit"] = json!(true);
    Ok((submit, timeout_s))
}

/// Submit a command and wait for how it ended (#913): the two requests a script would send, so
/// there is one way to submit, one decision and one set of audit rows.
///
/// The exit code is ctl's own and never the command's: a command that exits 3 would otherwise
/// read as Tervin not running, and one that exits 1 as refused.
fn run_command(submit: Value, timeout_s: u64, key: Option<String>) -> i32 {
    let nonce = std::env::var("TERVIN_SIDECAR_TOKEN").ok();
    let (line, mut answer) = match asked(&with_key(with_nonce(submit, nonce.clone()), key)) {
        Ok(answered) => answered,
        Err(NoAnswer {
            code,
            unknown: true,
        }) => return submit_unknown(code),
        Err(NoAnswer { code, .. }) => return code,
    };
    // Held for the person, or sent with no Block seen to wait for: the answer says which.
    let Some(block_id) = answer["block_id"].as_str().map(str::to_string) else {
        println!("{line}");
        return crate::cli::EXIT_OK;
    };
    let wait = json!({
        "verb": crate::cli::VERB_WAIT_BLOCK,
        "block_id": block_id,
        "timeout_s": timeout_s,
    });
    match exchange(&with_nonce(wait, nonce)) {
        Ok((_, ended)) => {
            for (field, value) in ended.as_object().into_iter().flatten() {
                answer[field] = value.clone();
            }
            println!("{answer}");
            crate::cli::EXIT_OK
        }
        // Printed still, and never the "not running" code: the command was sent, and a caller
        // that read otherwise would send it again.
        Err(_) => {
            println!("{line}");
            eprintln!(
                "tervin: the command was submitted, and how it ended was not learned; ask `{}` \
                 about Block {block_id} before submitting it again",
                crate::cli::VERB_WAIT_BLOCK
            );
            crate::cli::EXIT_FAILED
        }
    }
}

/// What `ctl send-key`'s remaining words ask for: `--pane <id>` and the keys, in order. The
/// names are checked by the server, against the one table the rating is read from.
fn send_key_request(rest: &[String]) -> Result<Value, String> {
    let mut pane: Option<&str> = None;
    let mut keys: Vec<&str> = Vec::new();
    let mut words = rest.iter();
    while let Some(word) = words.next() {
        if word == crate::cli::PANE_FLAG {
            pane = Some(words.next().ok_or_else(|| {
                format!(
                    "{} needs a pane id after it, exactly as `{}` prints one",
                    crate::cli::PANE_FLAG,
                    crate::cli::VERB_LIST_PANES
                )
            })?);
        } else if word.starts_with("--") {
            return Err(format!(
                "`{word}` is not something `{}` takes",
                crate::cli::VERB_SEND_KEY
            ));
        } else {
            keys.push(word);
        }
    }
    let Some(pane) = pane else {
        return Err(format!(
            "`{}` needs {} <pane-id>; the ids come from `{}`",
            crate::cli::VERB_SEND_KEY,
            crate::cli::PANE_FLAG,
            crate::cli::VERB_LIST_PANES
        ));
    };
    if keys.is_empty() {
        return Err(format!(
            "`{}` needs at least one key, such as ctrl-c",
            crate::cli::VERB_SEND_KEY
        ));
    }
    Ok(json!({
        "verb": crate::cli::VERB_SEND_KEY,
        "pane_id": pane,
        "keys": keys,
        "tool": CLI_TOOL,
    }))
}

/// What `ctl notify`'s or `ctl set-status`'s remaining words ask for. The pane defaults to `TERVIN_PANE`, which every
/// pane Tervin spawns carries, so an agent's notice lands on its own pane; it is the caller's
/// claim either way, as the tool's name is.
fn pane_text_request(verb: &str, rest: &[String]) -> Result<Value, String> {
    let (pane, text) = match rest {
        [flag, pane, text] if flag == crate::cli::PANE_FLAG => (pane.clone(), text),
        [text] if !text.starts_with("--") => match std::env::var("TERVIN_PANE") {
            Ok(pane) if !pane.is_empty() => (pane, text),
            _ => {
                return Err(format!(
                    "`{}` needs {} <pane-id> outside a Tervin pane",
                    verb,
                    crate::cli::PANE_FLAG
                ))
            }
        },
        _ => {
            return Err(format!(
                "`{}` takes [{} <pane-id>] and one text; quote it if it has spaces",
                verb,
                crate::cli::PANE_FLAG
            ))
        }
    };
    Ok(json!({
        "verb": verb,
        "pane_id": pane,
        "text": text,
        "tool": CLI_TOOL,
    }))
}

/// What `ctl list-runs`'s remaining words ask for.
///
/// Shaped like [`send_text_request`] and refusing anything unaccounted for by name, for
/// the same reason: a skipped word here is a filter somebody meant to apply, and a
/// filter silently dropped answers with the whole ledger under the impression it is one
/// Thread's.
fn list_runs_request(rest: &[String]) -> Result<Value, String> {
    let mut thread: Option<&str> = None;
    let mut words = rest.iter();
    while let Some(word) = words.next() {
        if word == crate::cli::THREAD_FLAG {
            thread = Some(words.next().ok_or_else(|| {
                format!(
                    "{} needs a Thread id after it, exactly as `{}` prints one",
                    crate::cli::THREAD_FLAG,
                    crate::cli::VERB_LIST_THREADS
                )
            })?);
        } else {
            return Err(format!(
                "`{word}` is not something `{}` takes",
                crate::cli::VERB_LIST_RUNS
            ));
        }
    }
    let mut request = json!({ "verb": crate::cli::VERB_LIST_RUNS });
    if let Some(thread) = thread {
        request["thread_id"] = json!(thread);
    }
    Ok(request)
}

/// What `ctl browser-act`'s remaining words ask for: one act, its operands, and the document a
/// click or typing was addressed to. The token is read from this process's environment and
/// never from its arguments, which other programs on this Mac can read (spec 044 D8).
fn browser_act_request(rest: &[String]) -> Result<Value, String> {
    let verb = crate::cli::VERB_BROWSER_ACT;
    let usage = || {
        format!(
            "`{verb}` takes navigate <address>, click <selector>, type <selector> <text>, \
             wait-for-text <text>, console, network or capture, then its flags"
        )
    };
    // Flags go before the act or after its words, never among them: the act's words are taken
    // by count, so text that looks like a flag is text.
    let mut document: Option<u64> = None;
    let mut seconds: Option<u64> = None;
    let mut flag = |flag: &str, value: Option<&String>| -> Result<(), String> {
        let slot = match flag {
            crate::cli::DOCUMENT_FLAG => &mut document,
            crate::cli::SECONDS_FLAG => &mut seconds,
            _ => return Err(usage()),
        };
        if slot.is_some() {
            return Err(format!("{flag} is given once"));
        }
        *slot = Some(
            value
                .and_then(|v| v.parse::<u64>().ok())
                .ok_or_else(|| format!("{flag} takes a whole number"))?,
        );
        Ok(())
    };
    let mut at = 0;
    while rest.get(at).is_some_and(|w| w.starts_with("--")) {
        flag(&rest[at], rest.get(at + 1))?;
        at += 2;
    }
    let rest = &rest[at.min(rest.len())..];
    let taken = match rest.first().map(String::as_str) {
        Some("navigate" | "click" | "wait-for-text") => 2,
        Some("type") => 3,
        Some("console" | "network" | "capture") => 1,
        _ => return Err(usage()),
    };
    if rest.len() < taken {
        return Err(usage());
    }
    let (words, flags) = rest.split_at(taken);
    let mut flags = flags.iter();
    while let Some(name) = flags.next() {
        flag(name, flags.next())?;
    }
    if seconds.is_some() && words[0] != "wait-for-text" {
        return Err(format!(
            "{} is for wait-for-text alone",
            crate::cli::SECONDS_FLAG
        ));
    }
    let words: Vec<&str> = words.iter().map(String::as_str).collect();
    let act = match words.as_slice() {
        ["navigate", to] => json!({ "kind": "navigate", "to": to }),
        ["click", target] => json!({ "kind": "click", "target": target }),
        ["type", target, text] => json!({ "kind": "type", "target": target, "text": text }),
        ["wait-for-text", text] => {
            json!({ "kind": "wait-for-text", "text": text, "seconds": seconds })
        }
        [kind] => json!({ "kind": kind }),
        _ => return Err(usage()),
    };
    let mut request = json!({
        "verb": verb,
        "act": act,
        "document": document,
        "tool": CLI_TOOL,
        // The preview's answer can take its longest wait and a little more.
        "timeout_s": crate::preview_control::LONGEST_WAIT.as_secs() + 10,
    });
    if let Ok(token) = std::env::var(crate::drive::TOKEN_VAR) {
        request["drive_token"] = json!(token);
    }
    Ok(request)
}

/// What `ctl browser-read`'s remaining words ask for: one read, and the preview it is of. The
/// token is read from this process's environment, as `browser-act`'s is.
fn browser_read_request(rest: &[String]) -> Result<Value, String> {
    let verb = crate::cli::VERB_BROWSER_READ;
    let usage = || {
        format!(
            "`{verb}` takes list, screenshot, snapshot or console, and {} <n> when more than \
             one preview is open",
            crate::cli::PREVIEW_FLAG
        )
    };
    let mut read: Option<&str> = None;
    let mut preview: Option<u64> = None;
    let mut words = rest.iter();
    while let Some(word) = words.next() {
        if word == crate::cli::PREVIEW_FLAG && preview.is_none() {
            preview = Some(
                words
                    .next()
                    .and_then(|n| n.parse().ok())
                    .ok_or_else(|| format!("{} takes a whole number", crate::cli::PREVIEW_FLAG))?,
            );
        } else if read.is_none()
            && matches!(
                word.as_str(),
                "list" | "screenshot" | "snapshot" | "console"
            )
        {
            read = Some(word);
        } else {
            return Err(usage());
        }
    }
    let mut request = json!({
        "verb": verb,
        "read": read.ok_or_else(usage)?,
        "preview": preview,
        "tool": CLI_TOOL,
        // The read is taken from the preview before the person is asked.
        "timeout_s": crate::preview_control::LONGEST_WAIT.as_secs() + 10,
    });
    if let Ok(token) = std::env::var(crate::drive::TOKEN_VAR) {
        request["drive_token"] = json!(token);
    }
    Ok(request)
}

/// Ask for a read, then wait until the person answers: print what they attached, or say why
/// nothing was (spec 034 US3 AS1 to AS3).
fn read_attached(request: &Value) -> i32 {
    let (line, asked) = match exchange(request) {
        Ok(answer) => answer,
        Err(code) => return code,
    };
    let Some(request_id) = asked["request_id"]
        .as_str()
        .filter(|_| asked["held"] == true)
    else {
        // `list`, answered at once.
        println!("{line}");
        return crate::cli::EXIT_OK;
    };
    let status = json!({
        "verb": crate::cli::VERB_REQUEST_STATUS,
        "request_id": request_id,
        "drive_token": request["drive_token"],
    });
    // The server ends it at its hold; this only outlasts that.
    let until = std::time::Instant::now() + ask::LIFETIME + std::time::Duration::from_secs(60);
    loop {
        std::thread::sleep(std::time::Duration::from_millis(250));
        let (line, now) = match exchange(&status) {
            Ok(answer) => answer,
            Err(code) => return code,
        };
        if !now["attached"].is_null() {
            println!("{line}");
            return crate::cli::EXIT_OK;
        }
        let deciding =
            now["state"] == "waiting" || (now["state"] == "allowed" && now["sent"].is_null());
        if deciding && std::time::Instant::now() < until {
            continue;
        }
        let why = now["detail"]
            .as_str()
            .unwrap_or("the person did not attach it, and Tervin gave no reason");
        eprintln!("tervin: {why}");
        return crate::cli::EXIT_FAILED;
    }
}

/// What `ctl try-command`'s remaining words ask for. Anything else is refused by name.
fn try_command_request(rest: &[String]) -> Result<Value, String> {
    let mut pane: Option<&str> = None;
    let mut command: Option<&str> = None;
    let mut operands = false;
    let mut words = rest.iter();
    while let Some(word) = words.next() {
        if !operands && word == "--" {
            // After `--` a command that starts with `-` is the command.
            operands = true;
        } else if !operands && word == crate::cli::PANE_FLAG && pane.is_some() {
            return Err(format!(
                "`{}` takes one {}",
                crate::cli::VERB_TRY_COMMAND,
                crate::cli::PANE_FLAG
            ));
        } else if !operands && word == crate::cli::PANE_FLAG {
            pane = Some(words.next().ok_or_else(|| {
                format!(
                    "{} needs a pane id after it, exactly as `{}` prints one",
                    crate::cli::PANE_FLAG,
                    crate::cli::VERB_LIST_PANES
                )
            })?);
        } else if command.is_none() && (operands || !word.starts_with('-')) {
            command = Some(word);
        } else {
            return Err(format!(
                "`{word}` is not something `{}` takes; quote the command so the shell hands it \
                 over whole",
                crate::cli::VERB_TRY_COMMAND
            ));
        }
    }
    let Some(command) = command else {
        return Err(format!(
            "`{}` needs the command, as one word; quote it if it has spaces",
            crate::cli::VERB_TRY_COMMAND
        ));
    };
    let mut request = json!({
        "verb": crate::cli::VERB_TRY_COMMAND,
        "command": command,
        "tool": CLI_TOOL,
    });
    if let Some(pane) = pane {
        request["pane_id"] = json!(pane);
    }
    Ok(request)
}

/// The seconds after `--timeout`, or why they are not some the server would wait.
fn wait_seconds(value: Option<&String>) -> Result<u64, String> {
    let flag = crate::cli::TIMEOUT_FLAG;
    let value = value.ok_or_else(|| format!("{flag} needs a number of seconds after it"))?;
    value
        .parse()
        .ok()
        .filter(|s| *s <= MOST_WAIT_S)
        .ok_or_else(|| {
            format!(
                "{flag} takes a whole number of seconds up to {MOST_WAIT_S}, and `{value}` is \
                 not one"
            )
        })
}

/// A waiting verb: its word, the field its one operand is sent as, and what to say without one.
struct WaitVerb {
    verb: &'static str,
    field: &'static str,
    needs: &'static str,
}

const WAIT_BLOCK: WaitVerb = WaitVerb {
    verb: crate::cli::VERB_WAIT_BLOCK,
    field: "block_id",
    needs: "needs a Block id, as `send-text` --submit or `list-blocks` prints one",
};

const WAIT_THREAD: WaitVerb = WaitVerb {
    verb: crate::cli::VERB_WAIT_THREAD,
    field: "thread_id",
    needs: "needs a Thread id, as `list-threads` prints one",
};

/// What a waiting verb's remaining words ask for. Anything else is refused by name.
fn wait_request(rest: &[String], wait: &WaitVerb) -> Result<Value, String> {
    let mut id: Option<&str> = None;
    let mut timeout_s = DEFAULT_WAIT_S;
    let mut words = rest.iter();
    while let Some(word) = words.next() {
        if word == crate::cli::TIMEOUT_FLAG {
            timeout_s = wait_seconds(words.next())?;
        } else if id.is_none() && !word.starts_with('-') {
            id = Some(word);
        } else {
            return Err(format!("`{word}` is not something `{}` takes", wait.verb));
        }
    }
    let Some(id) = id else {
        return Err(format!("`{}` {}", wait.verb, wait.needs));
    };
    let mut request = json!({ "verb": wait.verb, "timeout_s": timeout_s });
    request[wait.field] = json!(id);
    Ok(request)
}

/// What `ctl wait-text`'s remaining words ask for: a pane, a pattern and how long to wait. The
/// pattern is judged by the server, which is what matches it.
fn wait_text_request(rest: &[String]) -> Result<Value, String> {
    let verb = crate::cli::VERB_WAIT_TEXT;
    let (mut pane, mut pattern, mut timeout_s) = (None, None, DEFAULT_WAIT_S);
    let mut words = rest.iter();
    while let Some(word) = words.next() {
        if word == crate::cli::TIMEOUT_FLAG {
            timeout_s = wait_seconds(words.next())?;
        } else if word == crate::cli::PANE_FLAG && pane.is_none() {
            pane = words.next();
        } else if pattern.is_none() && !word.starts_with('-') {
            pattern = Some(word);
        } else {
            return Err(format!(
                "`{word}` is not something `{verb}` takes; quote a pattern with spaces, and \
                 write one that starts with a dash as [-]"
            ));
        }
    }
    let (Some(pane), Some(pattern)) = (pane, pattern) else {
        return Err(format!(
            "`{verb}` needs {} <pane-id> and a pattern; the ids come from `{}`",
            crate::cli::PANE_FLAG,
            crate::cli::VERB_LIST_PANES
        ));
    };
    Ok(json!({
        "verb": verb, "pane_id": pane, "pattern": pattern, "timeout_s": timeout_s, "tool": CLI_TOOL,
    }))
}

/// What `ctl split-pane`'s remaining words ask for. The folder is always sent, and whole: the
/// rules, the audit and the window are all given the one the pane opens in, and a relative one
/// means the caller's directory rather than Tervin's.
fn split_pane_request(rest: &[String]) -> Result<Value, String> {
    let verb = crate::cli::VERB_SPLIT_PANE;
    let (direction, folder) = match rest {
        [direction] => (direction, None),
        [direction, folder] => (direction, Some(folder)),
        _ => {
            return Err(format!(
                "`{verb}` takes a direction, right or down, and at most one directory"
            ))
        }
    };
    if !matches!(direction.as_str(), "right" | "down") {
        return Err(format!(
            "`{verb}` takes right or down first, and `{direction}` is neither"
        ));
    }
    let here = std::env::current_dir()
        .map_err(|e| format!("`{verb}` could not read the directory it was run in: {e}"))?;
    let cwd = folder.map_or_else(|| here.clone(), |folder| here.join(folder));
    Ok(json!({
        "verb": verb, "direction": direction, "cwd": cwd, "tool": CLI_TOOL,
    }))
}

/// What `ctl list-blocks`'s remaining words ask for. Anything else is refused by name.
fn list_blocks_request(rest: &[String]) -> Result<Value, String> {
    match rest {
        [flag, pane] if flag == crate::cli::PANE_FLAG => Ok(json!({
            "verb": crate::cli::VERB_LIST_BLOCKS,
            "pane_id": pane,
        })),
        _ => Err(format!(
            "`{}` takes {} <pane-id> and nothing else; the ids come from `{}`",
            crate::cli::VERB_LIST_BLOCKS,
            crate::cli::PANE_FLAG,
            crate::cli::VERB_LIST_PANES
        )),
    }
}

/// Connect to the socket, or say why not and give the exit code a script branches on.
fn connect() -> Result<std::os::unix::net::UnixStream, i32> {
    let socket = socket_path();
    match std::os::unix::net::UnixStream::connect(&socket) {
        Ok(stream) => Ok(stream),
        // `NotFound` is no socket file; `ConnectionRefused` is a file nothing listens
        // behind, which a crashed session can leave. Both mean nothing is serving,
        // and the difference is not the caller's problem.
        Err(e)
            if matches!(
                e.kind(),
                std::io::ErrorKind::NotFound | std::io::ErrorKind::ConnectionRefused
            ) =>
        {
            eprintln!("tervin: {NOT_SERVING}");
            Err(crate::cli::EXIT_NOT_RUNNING)
        }
        Err(e) => {
            eprintln!("tervin: could not reach {}: {e}", socket.display());
            Err(crate::cli::EXIT_FAILED)
        }
    }
}

/// One request over the socket, and the exit code its answer earns.
///
/// `ok: true` prints the server's line verbatim on stdout — it is already the one
/// JSON line a script parses, and re-serialising it here could only reorder what the
/// server said. `ok: false` puts the server's reason on stderr, so a pipe never
/// mistakes a refusal for data.
fn call(request: &Value) -> i32 {
    match asked(request) {
        Ok((line, _)) => {
            println!("{line}");
            crate::cli::EXIT_OK
        }
        Err(NoAnswer {
            code,
            unknown: true,
        }) if request["submit"] == true || request["request"]["submit"] == true => {
            submit_unknown(code)
        }
        // Nothing serving is still an answer for this one: the table, every verb off (#560).
        Err(NoAnswer {
            code: crate::cli::EXIT_NOT_RUNNING,
            ..
        }) if request["verb"] == crate::cli::VERB_CAPABILITIES => discovery::not_serving(),
        Err(NoAnswer { code, .. }) => code,
    }
}

/// Say on stdout that a submit was never answered, so that nothing there keeps meaning the line
/// has not run.
fn submit_unknown(code: i32) -> i32 {
    println!("{}", json!({ "ok": false, "submitted": Value::Null }));
    eprintln!(
        "tervin: whether the command was submitted is not known; look in the pane before \
         submitting it again"
    );
    code
}

/// Why no answer was read. A wait that ran out is said in words, not as the system's "Resource
/// temporarily unavailable", and says nothing of the act: Tervin may have done it, or yet do it.
fn unanswered(e: &std::io::Error, waited: std::time::Duration) -> String {
    use std::io::ErrorKind::{TimedOut, WouldBlock};
    if matches!(e.kind(), WouldBlock | TimedOut) {
        format!(
            "Tervin did not answer within {} seconds. Whether it did what was asked, or still \
             will, is not known: look in Tervin before asking again.",
            waited.as_secs()
        )
    } else {
        format!("no answer arrived: {e}")
    }
}

/// One request over the socket: the server's line and what it says when it said `ok: true`, or
/// the exit code, with the reason already on stderr.
fn exchange(request: &Value) -> Result<(String, Value), i32> {
    asked(request).map_err(|no| no.code)
}

/// Why [`asked`] has no `ok: true` to give.
struct NoAnswer {
    code: i32,
    /// The request may have reached Tervin and nothing readable came back, so whether it did what
    /// was asked is not known.
    unknown: bool,
}

/// [`exchange`], for a caller to whom "refused" and "never answered" are two things.
fn asked(request: &Value) -> Result<(String, Value), NoAnswer> {
    use std::io::{BufRead, BufReader, Write};

    let socket = socket_path();
    let refused = |code| NoAnswer {
        code,
        unknown: false,
    };
    let unanswered_request = || NoAnswer {
        code: crate::cli::EXIT_FAILED,
        unknown: true,
    };
    let mut stream = connect().map_err(refused)?;
    // A wait the server was asked for is added to the reply's own allowance.
    let waits = std::time::Duration::from_secs(
        request
            .get("timeout_s")
            .and_then(Value::as_u64)
            .unwrap_or(0)
            .min(MOST_WAIT_S),
    );
    let wait = REPLY_TIMEOUT + waits;
    if stream.set_read_timeout(Some(wait)).is_err()
        || stream.set_write_timeout(Some(REPLY_TIMEOUT)).is_err()
    {
        eprintln!("tervin: could not bound the wait on {}", socket.display());
        return Err(refused(crate::cli::EXIT_FAILED));
    }

    let mut line = request.to_string();
    line.push('\n');
    if let Err(e) = stream.write_all(line.as_bytes()) {
        eprintln!("tervin: the request could not be sent: {e}");
        return Err(unanswered_request());
    }

    let mut answer = String::new();
    match BufReader::new(&stream).read_line(&mut answer) {
        Ok(0) => {
            eprintln!("tervin: the server hung up without answering");
            Err(unanswered_request())
        }
        Err(e) => {
            eprintln!("tervin: {}", unanswered(&e, wait));
            Err(unanswered_request())
        }
        Ok(_) => match serde_json::from_str::<Value>(answer.trim()) {
            Ok(response) if response.get("ok") == Some(&Value::Bool(true)) => {
                Ok((answer.trim().to_string(), response))
            }
            Ok(response) => {
                let reason = response
                    .get("error")
                    .and_then(Value::as_str)
                    .unwrap_or("the server said no and gave no reason");
                eprintln!("tervin: {reason}");
                Err(NoAnswer {
                    code: crate::cli::EXIT_FAILED,
                    unknown: response.get("submitted") == Some(&Value::Null),
                })
            }
            Err(e) => {
                eprintln!("tervin: the answer was not readable: {e}");
                Err(unanswered_request())
            }
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_wait_that_ran_out_is_said_in_words_and_claims_nothing_of_the_act() {
        use std::io::Read;
        let (mut ours, _silent) = std::os::unix::net::UnixStream::pair().unwrap();
        ours.set_read_timeout(Some(std::time::Duration::from_millis(20)))
            .unwrap();
        let ran_out = ours.read(&mut [0u8; 1]).unwrap_err();
        let said = unanswered(&ran_out, std::time::Duration::from_secs(50));
        assert!(said.contains("did not answer within 50 seconds"), "{said}");
        assert!(said.contains("is not known"), "{said}");
        assert!(!said.contains("unavailable"), "{said}");
    }

    #[test]
    fn browser_act_reads_its_flags_only_after_the_acts_own_words() {
        let words =
            |w: &[&str]| browser_act_request(&w.iter().map(|s| s.to_string()).collect::<Vec<_>>());
        // Typed text and waited-for text that look like flags are text.
        let typed = words(&["type", "#q", "--document", "--document", "7"]).unwrap();
        assert_eq!(typed["act"]["text"], "--document", "{typed}");
        assert_eq!(typed["document"], 7, "{typed}");
        let waited = words(&["wait-for-text", "--seconds", "--seconds", "3"]).unwrap();
        assert_eq!(waited["act"]["text"], "--seconds", "{waited}");
        assert_eq!(waited["act"]["seconds"], 3, "{waited}");
        // A flag goes before the act or after its words, once, and only where it means something.
        let before = words(&["--document", "7", "click", "#b"]).unwrap();
        assert_eq!(before["document"], 7, "{before}");
        assert!(words(&["click", "#b", "--document", "7", "extra"]).is_err());
        assert!(words(&["click", "#b", "--document", "7", "--document", "8"]).is_err());
        assert!(words(&["click", "#b", "--seconds", "3"]).is_err());
        assert!(words(&["console", "--document", "7"]).is_ok());
    }
    use std::sync::Mutex;

    type Calls = Arc<Mutex<Vec<(String, String)>>>;

    /// Deps whose `deny` records each `(request id, actor)` it is handed, so a refusal can be
    /// shown to have reached no request at all.
    fn recording() -> (CtlDeps, Calls) {
        let calls: Calls = Arc::new(Mutex::new(Vec::new()));
        let seen = Arc::clone(&calls);
        let deps = CtlDeps {
            store: Arc::new(Store::open_in_memory().expect("could not open a database")),
            rules: Arc::new(RulesEngine::new()),
            aliases: Arc::new(ShellAliases::default),
            panes: Arc::new(Vec::new),
            files: Arc::new(Vec::new),
            pane_write: Arc::new(|_, _| panic!("an answer wrote to a pane")),
            secure_input: Arc::new(|_| false),
            project_root: Arc::new(std::env::temp_dir),
            open_tab: Arc::new(|_| panic!("an answer opened a tab")),
            origins: Arc::new(crate::origin::PendingOrigins::default()),
            blocks: Arc::new(crate::block_watch::BlockWatch::default()),
            threads: Arc::default(),
            followed: Arc::new(|_| crate::thread_watch::Followed::No),
            nonces: Nonces::default(),
            deny: Arc::new(move |id, actor| {
                seen.lock()
                    .unwrap()
                    .push((id.to_string(), actor.to_string()));
                json!({ "result": "unknown", "command": null })
            }),
            resolved: Arc::new(|_, _| {}),
            asks: Arc::new(Asks::new(
                Arc::new(crate::state::Holds::default()),
                Arc::new(|_, _| panic!("an answer withdrew a request")),
                Arc::new(Store::open_in_memory().expect("could not open a database")),
            )),
            notify: Arc::new(|_| {}),
            window: Arc::new(|_, _, _| panic!("an answer acted on the window")),
            typing: Arc::new(|| false),
            occupied: Arc::new(|_| None),
            tab_of: Arc::new(|_| None),
            ground: Arc::new(|cwd| rules_engine::Ground {
                cwd: cwd.to_string(),
                ..Default::default()
            }),
            screens: Arc::default(),
            splits: Arc::default(),
            stopped: Arc::default(),
            pane_children: Arc::new(|| Ok(Vec::new())),
            launch_task: Arc::new(|_, _, _| Launched::NotStarted(String::new())),
            agents: Default::default(),
            kept: None,
            driver: Arc::new(|_, _| None),
            previews: Arc::new(crate::drive::Previews::new(
                PathBuf::new(),
                Arc::new(|_: &crate::drive::Record| Ok(())),
            )),
            origin: None,
            caller_pane: None,
            team: false,
        };
        (deps, calls)
    }

    #[test]
    fn every_request_from_inside_a_sidecar_carries_its_nonce() {
        let sent = with_nonce(json!({ "verb": "send-text" }), Some("abc".into()));
        assert_eq!(sent["nonce"], json!("abc"));
        assert!(with_nonce(json!({ "verb": "list-panes" }), None)
            .get("nonce")
            .is_none());
        assert!(
            with_nonce(json!({ "verb": "list-panes" }), Some(String::new()))
                .get("nonce")
                .is_none()
        );
    }

    #[test]
    fn a_sidecars_refusal_is_announced_as_the_sidecar_not_its_tool() {
        let (mut deps, _) = recording();
        deps.deny = Arc::new(|_, _| json!({ "result": "denied", "command": "ls" }));
        let said = Arc::new(Mutex::new(Vec::<String>::new()));
        let heard = Arc::clone(&said);
        deps.resolved = Arc::new(move |_, who| heard.lock().unwrap().push(who.to_string()));
        deps.nonces = Nonces::new(Arc::new(|token| {
            (token == "live").then(|| ("indexer".into(), None))
        }));
        let attributed = deps.for_nonce(Some("live")).unwrap();
        super::answer(&attributed, "r1", Some("deny"), "build-helper");
        assert_eq!(*said.lock().unwrap(), ["sidecar “indexer”"]);
    }

    #[test]
    fn sidecar_verbs_need_a_nonce_and_hand_every_field_to_the_attributed_handler() {
        let (mut deps, _) = recording();
        let parse = |line: Value| serde_json::from_value::<Request>(line).unwrap();
        let status = json!({"verb": "contribute", "kind": "status", "text": "busy", "total": 3});
        let read = json!({"verb": "read-form", "form_id": "form-1"});
        for line in [&status, &read] {
            let reply = handle(parse(line.clone()), &deps);
            assert!(
                reply["error"].as_str().unwrap().contains("nonce"),
                "{reply}"
            );
        }

        deps.nonces = Nonces::new(Arc::new(|token| {
            (token == "live").then(|| ("indexer".into(), None))
        }));
        deps.nonces.request = Some(Arc::new(|name, token, verb, fields| {
            assert_eq!((name, token), ("indexer", "live"));
            let mut line = Value::Object(fields.clone());
            assert!(line.get("verb").is_none());
            line["verb"] = json!(verb);
            Ok(line)
        }));
        let attributed = deps.for_nonce(Some("live")).unwrap();
        for line in [status, read] {
            assert_eq!(handle(parse(line.clone()), &attributed), line);
        }
        assert!(deps.store.recent_audit(1).unwrap().is_empty());
    }

    /// A line tried at a pane in a Thread's worktree stands in the repository it was cut from,
    /// so that project's rules meet it (#620).
    #[test]
    fn a_try_from_a_worktree_meets_its_repositorys_rules() {
        let (repo, worktree) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let repo = std::fs::canonicalize(repo.path()).unwrap();
        let worktree = std::fs::canonicalize(worktree.path()).unwrap();
        let (mut deps, _) = recording();
        let mut rule = rules_engine::PolicyRule::new(
            "Keep dist",
            rules_engine::Pattern::Prefix {
                prefix: "rm -rf dist".to_string(),
            },
            rules_engine::Effect::Deny,
        );
        rule.within = Some(repo.display().to_string());
        deps.rules.add_rule(rule);
        let at = worktree.display().to_string();
        let row = PaneRow {
            id: "p1".to_string(),
            title: None,
            cwd: at.clone(),
            alive: Some(true),
            supervisor_lost: None,
            window: "main".to_string(),
            host: "local".to_string(),
            unplaced: None,
            shell: None,
            clear_key: None,
            cleared: 0,
            taken: None,
            names: Some(NAMES_SAID.into()),
        };
        deps.panes = Arc::new(move || vec![row.clone()]);
        let (wt, rp) = (at.clone(), repo.display().to_string());
        deps.ground = Arc::new(move |cwd| rules_engine::Ground {
            cwd: cwd.to_string(),
            worktree_root: Some(wt.clone()),
            repository: Some(rp.clone()),
            ..Default::default()
        });
        let answer = try_command(&deps, "rm -rf dist", Some("p1"), "t");
        assert_eq!(answer["preview"]["decision"], json!("deny"), "{answer}");
    }

    /// `try-command` refuses what `send-text --submit` refuses, and gives an agent the answer
    /// for an alias without what the alias expands to (#101 review).
    #[test]
    fn a_try_refuses_as_a_send_would_and_keeps_an_alias_body_back() {
        let (mut deps, _) = recording();
        deps.panes = Arc::new(|| {
            vec![PaneRow {
                id: "p1".to_string(),
                title: None,
                cwd: "/tmp".to_string(),
                alive: Some(true),
                supervisor_lost: None,
                window: "main".to_string(),
                host: "local".to_string(),
                unplaced: None,
                shell: None,
                clear_key: None,
                cleared: 0,
                taken: None,
                // It said none, so the ones of launch are read.
                names: None,
            }]
        });
        deps.secure_input = Arc::new(|_| true);
        let held = try_command(&deps, "ls", Some("p1"), "t");
        assert_eq!(held["ok"], json!(false), "{held}");
        deps.secure_input = Arc::new(|_| false);
        let tab = try_command(&deps, "ls\tx", Some("p1"), "t");
        assert_eq!(tab["ok"], json!(false), "{tab}");

        deps.aliases = Arc::new(|| {
            let mut aliases = ShellAliases::default();
            aliases.aliases.insert(
                "deploy".to_string(),
                "curl -H 'token: s3cret' x".to_string(),
            );
            aliases
        });
        let answer = try_command(&deps, "deploy", Some("p1"), "t");
        assert_eq!(answer["alias"], json!(true), "{answer}");
        assert!(!answer.to_string().contains("s3cret"), "{answer}");
        // Nor the path one writes outside the project (#521).
        deps.ground = Arc::new(|cwd| rules_engine::Ground {
            cwd: cwd.to_string(),
            project_root: Some("/tmp".to_string()),
            ..Default::default()
        });
        deps.aliases = Arc::new(|| {
            let mut aliases = ShellAliases::default();
            let line = "cp a /etc/s3cret".to_string();
            aliases.aliases.insert("deploy".to_string(), line);
            aliases
        });
        let answer = try_command(&deps, "deploy", Some("p1"), "t");
        assert_eq!(answer["preview"]["decision"], json!("ask"), "{answer}");
        assert_eq!(answer["preview"]["check"], json!("write.outside_project"));
        assert!(!answer.to_string().contains("s3cret"), "{answer}");
        let answer = try_command(&deps, "cp a /etc/x", Some("p1"), "t");
        assert_eq!(
            answer["preview"]["risk"]["level"],
            json!("high"),
            "{answer}"
        );

        let parsed = try_command_request(&["--".to_string(), "-x".to_string()]).unwrap();
        assert_eq!(parsed["command"], json!("-x"));
        let twice = ["--pane", "a", "--pane", "b", "ls"].map(String::from);
        assert!(try_command_request(&twice).is_err());
    }

    #[test]
    fn a_block_let_go_of_while_waited_on_is_answered_from_the_database() {
        // Review round 1, finding 7: the watch can drop a Block a waiter is holding out for,
        // and its end is then on disk rather than nowhere.
        let (deps, _) = recording();
        let pane = tervin_core::PaneId::new();
        let running = block_engine::Block::new(
            pane.clone(),
            tervin_core::SessionId::new(),
            "cargo build",
            "/tmp",
            "local",
        );
        deps.blocks.started(&running);
        let mut ended = running.clone();
        ended.status = block_engine::BlockStatus::Failed;
        ended.exit_code = Some(101);
        let (store, watch) = (Arc::clone(&deps.store), Arc::clone(&deps.blocks));
        let churn = std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(50));
            store.upsert_block(&ended).unwrap();
            // A watch full of running Blocks lets go of its oldest, which is this one.
            for _ in 0..300 {
                watch.started(&block_engine::Block::new(
                    pane.clone(),
                    tervin_core::SessionId::new(),
                    "sleep 1",
                    "/tmp",
                    "local",
                ));
            }
        });
        let reply = handle(
            Request::WaitBlock {
                block_id: running.id.as_str().to_string(),
                timeout_s: Some(10),
            },
            &deps,
        );
        churn.join().unwrap();
        assert_eq!(reply["finished"], json!(true), "{reply}");
        assert_eq!(reply["exit_code"], json!(101));
    }

    fn answer(outcome: Option<&str>) -> Request {
        Request::Answer {
            request_id: "req_1".to_string(),
            outcome: outcome.map(str::to_string),
            tool: Some("telegram-bridge".to_string()),
        }
    }

    #[test]
    fn an_allow_once_from_the_socket_is_refused_naming_the_owners_decision() {
        let refusal = answer_refusal(Some("allow_once")).expect("allow_once was taken");
        assert!(refusal.contains("only `deny`"), "{refusal}");
        assert!(refusal.contains("2026-11-07"), "{refusal}");
        let (deps, calls) = recording();
        let reply = handle(answer(Some("allow_once")), &deps);
        assert_eq!(reply["ok"], json!(false), "{reply}");
        assert_eq!(reply["error"], json!(refusal), "{reply}");
        assert!(calls.lock().unwrap().is_empty());
    }

    #[test]
    fn an_outcome_that_is_not_deny_is_refused_before_the_request_is_read() {
        let (deps, calls) = recording();
        for outcome in [
            Some("approve"),
            Some("allow_always"),
            Some("Deny"),
            Some(""),
            None,
        ] {
            let reply = handle(answer(outcome), &deps);
            assert_eq!(reply["ok"], json!(false), "{outcome:?}: {reply}");
            assert!(
                reply["error"].as_str().unwrap_or_default().contains("deny"),
                "{outcome:?}: {reply}"
            );
        }
        assert!(
            calls.lock().unwrap().is_empty(),
            "a refused outcome reached a request"
        );
        assert_eq!(answer_refusal(Some("deny")), None);
    }

    #[test]
    fn a_socket_denial_gives_a_reason_that_names_the_tool_and_no_person() {
        let actor = ActionContext::external("telegram-bridge", "/").actor;
        let reason = socket_denial_reason(&actor);
        assert_eq!(
            reason,
            "Refused by external tool \u{201c}telegram-bridge\u{201d} over Tervin's control socket."
        );
        assert!(!reason.contains("user"), "{reason}");
        // A blank name is still a tool and never a person.
        assert_eq!(
            socket_denial_reason(&ActionContext::external("  ", "/").actor),
            "Refused by an unnamed external tool over Tervin's control socket."
        );
        // And the verb hands `deny` that framed actor, never the caller's bare word.
        let (deps, calls) = recording();
        let reply = handle(answer(Some("deny")), &deps);
        assert_eq!(reply["ok"], json!(true), "{reply}");
        assert_eq!(*calls.lock().unwrap(), vec![("req_1".to_string(), actor)]);
    }

    /// Deps with one pane `p1` whose write runs `on_write` in place of a pty: a stand-in for
    /// the shell starting and finishing the command before `send_text` gets the CPU back.
    fn one_pane(
        origins: Arc<crate::origin::PendingOrigins>,
        on_write: impl Fn() + Send + Sync + 'static,
    ) -> CtlDeps {
        let (mut deps, _) = recording();
        deps.panes = Arc::new(|| {
            vec![PaneRow {
                id: "p1".to_string(),
                title: None,
                cwd: "/work".to_string(),
                alive: Some(true),
                supervisor_lost: None,
                window: "main".to_string(),
                host: "local".to_string(),
                unplaced: None,
                shell: None,
                clear_key: None,
                cleared: 0,
                taken: None,
                names: Some(NAMES_SAID.into()),
            }]
        });
        deps.origins = origins;
        deps.pane_write = Arc::new(move |_, _| {
            on_write();
            Ok(())
        });
        deps
    }

    fn finished_at_once(command: &str) -> block_engine::Block {
        let mut block = block_engine::Block::new(
            tervin_core::PaneId::from_external("p1"),
            tervin_core::SessionId::new(),
            command,
            "/work",
            "local",
        );
        block.status = block_engine::BlockStatus::Succeeded;
        block.exit_code = Some(0);
        block.ended_at = Some(block.started_at);
        block
    }

    #[test]
    fn a_block_started_while_a_submit_waits_its_turn_is_not_that_submit() {
        // Review of #586, P2.2: stamped before waiting for another dispatch's write, so the
        // person's identical line, started meanwhile, took the tool's name and gate.
        let origins = Arc::new(crate::origin::PendingOrigins::default());
        let deps = Arc::new(one_pane(Arc::clone(&origins), || {}));
        let other = origins.in_order();
        let submit = {
            let deps = Arc::clone(&deps);
            std::thread::spawn(move || send_text(&deps, "p1", "pwd", true, "agent-x"))
        };
        std::thread::sleep(std::time::Duration::from_millis(200));
        let persons = finished_at_once("pwd");
        std::thread::sleep(std::time::Duration::from_millis(20));
        drop(other);
        assert_eq!(submit.join().unwrap()["ok"], json!(true));
        assert_eq!(origins.claim(&persons), None);
    }

    #[test]
    fn a_submit_that_ends_before_send_text_resumes_is_still_the_tools() {
        // #586: the ledger claims the Block's origin the moment it ends, which for `true`
        // can be before the write returns.
        let origins = Arc::new(crate::origin::PendingOrigins::default());
        let claimed = Arc::new(Mutex::new(None));
        let (ledger, seen) = (Arc::clone(&origins), Arc::clone(&claimed));
        let deps = one_pane(origins, move || {
            let ledger = Arc::clone(&ledger);
            *seen.lock().unwrap() = Some(std::thread::spawn(move || {
                ledger.claim(&finished_at_once("pwd"))
            }));
        });
        let reply = send_text(&deps, "p1", "pwd", true, "agent-x");
        assert_eq!(reply["ok"], json!(true), "{reply}");
        let claimed = claimed.lock().unwrap().take().expect("nothing was written");
        let claimed = claimed
            .join()
            .unwrap()
            .expect("the Block found no dispatch and became the person's");
        assert_eq!(
            claimed.actor,
            block_engine::run::Actor::External {
                tool: "agent-x".to_string()
            }
        );
        assert!(claimed.decision.is_some(), "the Block lost its gate");
    }

    #[test]
    fn the_persons_block_that_ends_while_a_failing_submit_is_written_stays_theirs() {
        // #586's remainder: the person runs the same line in that pane between the filing and
        // a write that then fails, and their Block ends meanwhile.
        let origins = Arc::new(crate::origin::PendingOrigins::default());
        let mut deps = one_pane(Arc::clone(&origins), || {});
        let ledger = Arc::clone(&origins);
        let claim = Arc::new(Mutex::new(None));
        let joined = Arc::clone(&claim);
        deps.pane_write = Arc::new(move |_, _| {
            let ledger = Arc::clone(&ledger);
            let claimed = std::thread::spawn(move || ledger.claim(&finished_at_once("pwd")));
            std::thread::sleep(std::time::Duration::from_millis(100));
            *joined.lock().unwrap() = Some(claimed);
            Err(anyhow::anyhow!("the pane is closing"))
        });
        let reply = send_text(&deps, "p1", "pwd", true, "agent-x");
        assert_eq!(reply["ok"], json!(false), "{reply}");
        let claimed = claim.lock().unwrap().take().expect("nothing was written");
        assert_eq!(
            claimed.join().unwrap(),
            None,
            "the person's Block was filed under the tool"
        );
    }

    #[test]
    fn an_allowed_submit_is_not_sent_once_the_pane_moved_while_it_was_recorded() {
        // #630: an allow read where the pane stood is not an allow wherever it went next.
        let mut deps = one_pane(Arc::default(), || panic!("sent to a pane that had moved"));
        let asked = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        deps.panes = Arc::new(move || {
            let n = asked.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            vec![PaneRow {
                id: "p1".to_string(),
                title: None,
                cwd: if n == 0 { "/work" } else { "/elsewhere" }.to_string(),
                alive: Some(true),
                supervisor_lost: None,
                window: "main".to_string(),
                host: "local".to_string(),
                unplaced: None,
                shell: None,
                clear_key: None,
                cleared: 0,
                taken: None,
                names: Some(NAMES_SAID.into()),
            }]
        });
        let reply = send_text(&deps, "p1", "pwd", true, "agent-x");
        assert_eq!(reply["ok"], json!(false), "{reply}");
        let last = deps.store.recent_audit(1).unwrap().remove(0);
        assert_eq!(
            last.decision.as_deref(),
            Some("denied"),
            "{:?}",
            last.detail
        );
    }

    #[test]
    fn an_allowed_submit_is_not_sent_once_its_pane_is_busy_when_its_turn_comes() {
        // #922: another dispatch's write, which this one waits for, can start a command there.
        let mut deps = one_pane(Arc::default(), || panic!("sent to a busy pane"));
        let busy = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let (panes, now) = (Arc::clone(&deps.panes), Arc::clone(&busy));
        deps.panes = Arc::new(move || {
            let mut rows = panes();
            if now.load(std::sync::atomic::Ordering::SeqCst) {
                rows[0].unplaced = Some(Unplaced::Busy);
            }
            rows
        });
        let deps = Arc::new(deps);
        let other = deps.origins.in_order();
        let submitting = Arc::clone(&deps);
        let submit =
            std::thread::spawn(move || send_text(&submitting, "p1", "pwd", true, "agent-x"));
        let until = std::time::Instant::now() + std::time::Duration::from_secs(10);
        let last = || deps.store.recent_audit(1).unwrap().pop();
        while last().is_none_or(|row| row.decision.as_deref() != Some("allowed")) {
            assert!(std::time::Instant::now() < until, "never allowed");
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
        busy.store(true, std::sync::atomic::Ordering::SeqCst);
        drop(other);
        let reply = submit.join().unwrap();
        assert_eq!(reply["ok"], json!(false), "{reply}");
        let row = last().unwrap();
        assert_eq!(row.decision.as_deref(), Some("denied"), "{row:?}");
        assert!(row.detail.unwrap().contains("a command is running"));
    }

    #[test]
    fn a_submit_the_pane_refused_leaves_nothing_to_claim_and_says_so_in_the_audit() {
        let origins = Arc::new(crate::origin::PendingOrigins::default());
        let mut deps = one_pane(Arc::clone(&origins), || {});
        deps.pane_write = Arc::new(|_, _| Err(anyhow::anyhow!("the pane is gone")));
        let reply = send_text(&deps, "p1", "pwd", true, "agent-x");
        assert_eq!(reply["ok"], json!(false), "{reply}");
        assert_eq!(origins.claim(&finished_at_once("pwd")), None);
        let last = deps.store.recent_audit(1).unwrap().remove(0);
        assert_eq!(
            last.decision.as_deref(),
            Some("denied"),
            "{:?}",
            last.detail
        );
    }

    #[test]
    fn a_command_tervin_could_not_record_is_never_written_to_the_pane() {
        // #587: for both forms, and for open-tab, nothing happens that the Ledger cannot show.
        let (store, _dir) = crate::recorder::will_not_record();
        let mut deps = one_pane(Arc::default(), || {
            panic!("an unrecorded command was written")
        });
        deps.store = Arc::new(store);
        deps.open_tab = Arc::new(|_| panic!("an unrecorded tab was opened"));
        for submit in [true, false] {
            let reply = send_text(&deps, "p1", "pwd", submit, "agent-x");
            assert_eq!(reply["ok"], json!(false), "{reply}");
            assert!(
                reply["error"].as_str().unwrap().contains("audit log"),
                "{reply}"
            );
        }
        let reply = open_tab(&deps, None, "agent-x");
        assert_eq!(reply["ok"], json!(false), "{reply}");
        assert_eq!(deps.origins.claim(&finished_at_once("pwd")), None);
    }

    // ------------------------- round 7 of spec 040 Part C, the findings it left standing

    fn row_at(id: &str, cwd: &Path) -> PaneRow {
        PaneRow {
            id: id.to_string(),
            title: None,
            cwd: cwd.display().to_string(),
            alive: Some(true),
            supervisor_lost: None,
            window: "main".to_string(),
            host: "local".to_string(),
            unplaced: None,
            shell: None,
            clear_key: None,
            cleared: 0,
            taken: None,
            names: Some(NAMES_SAID.into()),
        }
    }

    fn control_rule(
        request: &str,
        effect: rules_engine::Effect,
        within: Option<&Path>,
    ) -> rules_engine::PolicyRule {
        let mut rule = rules_engine::PolicyRule::new(
            request,
            rules_engine::Pattern::Control {
                request: request.to_string(),
            },
            effect,
        );
        rule.within = within.map(|w| w.display().to_string());
        rule
    }

    fn project() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let at = std::fs::canonicalize(dir.path()).unwrap();
        (dir, at)
    }

    type Written = Arc<Mutex<Vec<(String, Vec<u8>)>>>;

    fn writing(deps: &mut CtlDeps) -> Written {
        let written: Written = Arc::default();
        let into = Arc::clone(&written);
        deps.pane_write = Arc::new(move |pane, bytes| {
            into.lock()
                .unwrap()
                .push((pane.to_string(), bytes.to_vec()));
            Ok(())
        });
        written
    }

    type Handed = Arc<Mutex<Vec<WindowAct>>>;

    fn handing(deps: &mut CtlDeps) -> Handed {
        let handed: Handed = Arc::default();
        let into = Arc::clone(&handed);
        deps.window = Arc::new(move |_, _, act| into.lock().unwrap().push(act.clone()));
        handed
    }

    /// Round 7, finding 3: a close that ends what runs in a tab ends it in every pane of the
    /// tab, so each pane's project must allow it, not only the one the request named.
    #[test]
    fn a_close_tab_ending_another_projects_pane_needs_that_projects_rule_too() {
        let ((_a, a), (_b, b)) = (project(), project());
        let (mut deps, _) = recording();
        deps.rules.vouch_with(Arc::new(|_, _, _| true));
        deps.rules.add_rule(control_rule(
            "close-tab",
            rules_engine::Effect::Allow,
            Some(&a),
        ));
        let (p, q) = (row_at("p", &a), row_at("q", &b));
        deps.panes = Arc::new(move || vec![p.clone(), q.clone()]);
        deps.tab_of = Arc::new(|_| Some(vec!["p".to_string(), "q".to_string()]));
        deps.occupied = Arc::new(|id| (id == "q").then(|| "a command runs in it".to_string()));
        let handed = handing(&mut deps);
        let close = || WindowAct::CloseTab {
            ending: false,
            panes: Vec::new(),
        };

        let reply = acting::window(&deps, "p", close(), "agent-x");
        assert_eq!(reply["ok"], json!(false), "{reply}");
        assert!(
            handed.lock().unwrap().is_empty(),
            "B's pane was ended on A's rule"
        );
        assert!(deps.rules.pending_requests().is_empty());

        deps.rules.add_rule(control_rule(
            "close-tab",
            rules_engine::Effect::Allow,
            Some(&b),
        ));
        let reply = acting::window(&deps, "p", close(), "agent-x");
        assert_eq!(reply["ok"], json!(true), "{reply}");
        assert!(matches!(
            handed.lock().unwrap()[..],
            [WindowAct::CloseTab { ending: true, .. }]
        ));
    }

    /// Round 7, finding 4: a rule about one key is the pane's project's, read where the pane
    /// stands: another project's deny does not refuse it, and the pane's own does on the first
    /// request that meets that project.
    #[test]
    fn a_rule_about_one_key_is_read_where_the_pane_stands() {
        let ((_a, a), (_b, b)) = (project(), project());
        let (mut deps, _) = recording();
        deps.rules.add_rule(control_rule(
            "send-key ctrl-z",
            rules_engine::Effect::Deny,
            Some(&b),
        ));
        let p = row_at("p", &a);
        deps.panes = Arc::new(move || vec![p.clone()]);
        let written = writing(&mut deps);
        let keys = ["up", "ctrl-z"].map(String::from);
        let reply = acting::send_key(&deps, "p", &keys, "agent-x");
        assert_eq!(reply["ok"], json!(true), "{reply}");
        assert_eq!(written.lock().unwrap().len(), 1);
    }

    #[test]
    fn a_rule_about_one_key_is_met_on_the_first_request_from_its_project() {
        let (_a, a) = project();
        let (mut deps, _) = recording();
        let p = row_at("p", &a);
        deps.panes = Arc::new(move || vec![p.clone()]);
        let written = writing(&mut deps);
        let keys = ["up", "ctrl-z"].map(String::from);
        // The pane's project, met only once the pane is placed, as `meet` does.
        let (engine, at) = (Arc::clone(&deps.rules), a.clone());
        deps.ground = Arc::new(move |cwd| {
            if engine.rules().is_empty() {
                engine.add_rule(control_rule(
                    "send-key ctrl-z",
                    rules_engine::Effect::Deny,
                    Some(&at),
                ));
            }
            rules_engine::Ground {
                cwd: cwd.to_string(),
                ..Default::default()
            }
        });
        let reply = acting::send_key(&deps, "p", &keys, "agent-x");
        assert_eq!(reply["ok"], json!(false), "{reply}");
        assert!(written.lock().unwrap().is_empty(), "a denied key was sent");
    }

    /// Round 7, finding 5: the audit row can wait on SQLite, and a key allowed at once is not
    /// sent to a pane that has since begun reading a password or moved.
    #[test]
    fn an_allowed_key_is_checked_again_after_its_audit_row() {
        let (_a, a) = project();
        let (_b, b) = project();
        let (mut deps, _) = recording();
        let p = row_at("p", &a);
        deps.panes = Arc::new(move || vec![p.clone()]);
        let asked = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let count = Arc::clone(&asked);
        deps.secure_input =
            Arc::new(move |_| count.fetch_add(1, std::sync::atomic::Ordering::SeqCst) > 0);
        let written = writing(&mut deps);
        let tab = ["tab".to_string()];
        let reply = acting::send_key(&deps, "p", &tab, "agent-x");
        assert_eq!(reply["ok"], json!(false), "{reply}");
        assert!(
            written.lock().unwrap().is_empty(),
            "sent to a password prompt"
        );

        deps.secure_input = Arc::new(|_| false);
        let looked = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let (p, q) = (row_at("p", &a), row_at("p", &b));
        deps.panes = Arc::new(move || {
            let n = looked.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            vec![if n == 0 { p.clone() } else { q.clone() }]
        });
        let reply = acting::send_key(&deps, "p", &tab, "agent-x");
        assert_eq!(reply["ok"], json!(false), "{reply}");
        assert!(written.lock().unwrap().is_empty(), "sent to a moved shell");
    }

    /// Round 7, finding 8: a busy close is decided without holding, all the way through, so a
    /// reader of the pending set never sees it, even when its rule is withdrawn in between.
    #[test]
    fn a_busy_close_never_passes_through_the_pending_set() {
        let (_a, a) = project();
        let (mut deps, _) = recording();
        deps.rules.add_rule(control_rule(
            "close-pane",
            rules_engine::Effect::Allow,
            Some(&a),
        ));
        // Vouched for at the first look and not at the second: the approval withdrawn between.
        let asked = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        deps.rules.vouch_with(Arc::new(move |_, _, _| {
            asked
                .fetch_add(1, std::sync::atomic::Ordering::SeqCst)
                .is_multiple_of(2)
        }));
        let p = row_at("p", &a);
        deps.panes = Arc::new(move || vec![p.clone()]);
        deps.occupied = Arc::new(|_| Some("a command runs in it".to_string()));
        let handed = handing(&mut deps);
        let done = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let watcher = {
            let (rules, done) = (Arc::clone(&deps.rules), Arc::clone(&done));
            std::thread::spawn(move || {
                let mut seen = false;
                while !done.load(std::sync::atomic::Ordering::SeqCst) {
                    seen |= rules.pending_count() > 0;
                }
                seen
            })
        };
        for _ in 0..300 {
            let reply = acting::window(
                &deps,
                "p",
                WindowAct::ClosePane { ending: false },
                "agent-x",
            );
            assert_eq!(reply["ok"], json!(false), "{reply}");
        }
        done.store(true, std::sync::atomic::Ordering::SeqCst);
        assert!(!watcher.join().unwrap(), "a busy close was seen pending");
        assert!(handed.lock().unwrap().is_empty());
    }
}
