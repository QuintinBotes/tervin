//! Interpreting OSC payloads as shell-integration signals.
//!
//! Tervin speaks the established sequences rather than inventing its own where
//! one exists: OSC 7 for cwd, OSC 8 for hyperlinks, OSC 52 for clipboard, and
//! OSC 133 (semantic prompt) for prompt and command boundaries. A terminal that
//! already emits these gets Blocks with no Tervin-specific setup.
//!
//! A program asking for a desktop notification is read in the three forms
//! programs send: plain OSC 9 (iTerm2), OSC 99 (kitty, assembled by
//! [`Osc99Accumulator`]) and OSC 777;notify (urxvt). Each is surfaced here and
//! performed, if at all, by the app on the person's own switch.
//!
//! OSC 777;notify serves a second purpose as well: when the title names
//! `warp://cli-agent`, it is a coding agent reporting its own lifecycle from
//! inside a pane. Tervin reads the sequence
//! agents already emit rather than asking them to emit a second Tervin-shaped one.
//!
//! The one addition is OSC 7373, which carries what OSC 133 has no field for —
//! most importantly the submitted command text. Scraping the command off the
//! screen between the `B` and `C` marks is what other terminals do, and it is
//! unreliable with multi-line prompts, right-hand prompts, and reflow. Having
//! the shell state it explicitly is exact.

use crate::osc::split_params;
use base64::Engine as _;
use serde::{Deserialize, Serialize};

/// Tervin's private OSC number for metadata the standard sequences omit.
pub const TERVIN_OSC: &str = "7373";

/// A recognised shell-integration or terminal signal.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "signal", rename_all = "snake_case")]
pub enum ShellSignal {
    /// OSC 133;A — the shell is about to draw a prompt.
    PromptStart,
    /// OSC 133;B — prompt drawn; the user is now typing.
    PromptEnd,
    /// OSC 133;C — the shell is handing off to the command.
    CommandExecuted,
    /// OSC 133;D[;exit] — the command finished.
    CommandFinished { exit_code: Option<i32> },
    /// OSC 7 — current working directory, and the host that owns it.
    Cwd { host: Option<String>, path: String },
    /// OSC 0 / OSC 2 — window or icon title.
    Title { title: String },
    /// OSC 8 — hyperlink open (`uri` non-empty) or close (`uri` empty).
    Hyperlink { uri: String, id: Option<String> },
    /// OSC 52 — the program asked to write the system clipboard.
    ///
    /// Deliberately surfaced as a request rather than performed here: a remote
    /// host must not silently take the local clipboard.
    ClipboardWriteRequested { selection: String, bytes: Vec<u8> },
    /// OSC 52 with `?` — the program asked to *read* the system clipboard.
    ///
    /// Recognised so the refusal can be said out loud. Tervin never answers one:
    /// replying would hand the local clipboard to whatever asked, including a process
    /// on a remote host. Nothing downstream can turn this into an answer — a reply to
    /// the program is a `TerminalQuery`, and this is deliberately not one — so the
    /// signal exists only to be reported, never to be honoured.
    ClipboardReadRequested { selection: String },
    /// OSC 7373 — Tervin metadata for the current command.
    Meta { meta: CommandMeta },
    /// OSC 9 text, OSC 99 or OSC 777;notify — a desktop notification request.
    ///
    /// Always surfaced, and performed only on the person's own switch: a process,
    /// possibly on a remote host, must not be able to raise a system notification
    /// unless the person turned that on. The app shows every one on its notice rail
    /// and decides the banner itself (`tervin-app`'s `macos::notify::program`).
    Notification { title: String, body: String },
    /// OSC 777;notify;`warp://cli-agent` — a coding agent reporting its own
    /// lifecycle from inside a pane.
    AgentActivity { activity: AgentActivity },
    /// OSC 9;4 — a program stating its own progress, in ConEmu's taskbar states.
    ///
    /// The one signal here that carries a denominator: the sequence itself says
    /// "out of 100", so the number is the program's and is shown as stated.
    /// `tervin_core::TaskProgress` deliberately cannot express this — its counts
    /// have no total — which is why this is its own shape rather than a reuse.
    Progress { progress: ProgressState },
}

/// What OSC 9;4 said, one variant per state the sequence defines.
///
/// The states that carry no number have no field for one, so nothing downstream
/// can draw a determinate bar from `Indeterminate` — the honesty rule enforced by
/// the type rather than by discipline at each call site.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum ProgressState {
    /// st=0 — the program removed its indicator.
    Clear,
    /// st=1 — determinate: the program counts itself `percent` of 100 done.
    Percent { percent: u8 },
    /// st=2 — the operation failed, at the stated point if the program named one.
    Error { percent: Option<u8> },
    /// st=3 — working, and no number exists, so none can be shown for this state.
    Indeterminate,
    /// st=4 — paused, at the stated point if the program named one.
    Paused { percent: Option<u8> },
}

/// The notification title an agent uses to mark its payload as machine-readable
/// rather than something to show a person.
///
/// The `warp://` scheme is Warp's, and Tervin reads it rather than asking agents
/// to emit a second Tervin-shaped sequence: the point is to work with agents as
/// they already ship. Nothing about handling it is Warp-specific.
pub const AGENT_NOTIFY_TARGET: &str = "warp://cli-agent";

/// What an agent said it was doing.
///
/// Modelled on the envelope Claude Code 2.1.220 actually emits, captured from a
/// real PTY:
///
/// ```text
/// OSC 777 ; notify ; warp://cli-agent ; {"v":1,"agent":"claude",
///   "event":"prompt_submit","session_id":"…","cwd":"…","project":"…",
///   "query":"reply with only the word ok"} BEL
/// ```
///
/// Only the interactive TUI emits it — `claude -p` does not — and it is *not*
/// gated on `TERM_PROGRAM`, which was worth verifying: Tervin sets its own, so a
/// Warp-only check would have made this dead code.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AgentActivity {
    /// Which agent, as it names itself: `claude`, and whatever else adopts this.
    pub agent: String,
    pub event: AgentEvent,
    /// The agent's own session identifier, stable across a whole session. This
    /// is what lets separate notifications be stitched into one Thread.
    pub session_id: String,
    pub cwd: Option<String>,
    pub project: Option<String>,
    /// The prompt text, on `prompt_submit`.
    pub query: Option<String>,
    /// The reply, on `stop`. Claude Code sends this empty and points at the
    /// transcript instead.
    pub response: Option<String>,
    /// Path to the session transcript, on `stop`.
    ///
    /// The useful field: it means a session someone ran themselves in a pane can
    /// be read in full, rather than reconstructed from what happened to be
    /// announced.
    pub transcript_path: Option<String>,
    /// Envelope version. Recorded rather than enforced — refusing an unknown
    /// version would break on the next release for no benefit, since every field
    /// is already optional.
    pub v: Option<u32>,
    pub plugin_version: Option<String>,
}

/// The lifecycle points an agent reports.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AgentEvent {
    /// The agent started and is waiting for a prompt.
    SessionStart,
    /// The user submitted a prompt. Carries the text.
    PromptSubmit,
    /// The agent finished a turn and is idle again.
    Stop,
    /// Something this build does not model.
    ///
    /// Kept rather than discarded, and reported as unrecognised rather than
    /// guessed at — the same rule the runtime adapters follow. An agent adding an
    /// event type must not make Tervin drop the session.
    #[serde(untagged)]
    Other(String),
}

impl AgentEvent {
    /// A stable name for display and storage.
    pub fn as_str(&self) -> &str {
        match self {
            Self::SessionStart => "session_start",
            Self::PromptSubmit => "prompt_submit",
            Self::Stop => "stop",
            Self::Other(other) => other,
        }
    }
}

/// Per-command metadata reported by the shell hook.
///
/// Every field is optional: the hooks degrade gracefully, and a shell without
/// Git installed simply reports no branch rather than failing.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct CommandMeta {
    /// The submitted command line, exactly as the user entered it.
    pub command: Option<String>,
    pub git_branch: Option<String>,
    pub git_dirty: Option<bool>,
    pub git_repo: Option<String>,
    pub host: Option<String>,
    pub user: Option<String>,
    pub shell: Option<String>,
    /// Duration the shell itself measured, in milliseconds.
    pub duration_ms: Option<u64>,
    pub exit_code: Option<i32>,
}

impl CommandMeta {
    fn is_empty(&self) -> bool {
        *self == Self::default()
    }
}

/// Interpret one OSC payload.
///
/// Returns `None` for sequences Tervin does not consume — which is most of them.
/// Unrecognised sequences are simply not our business; they still reach the
/// renderer untouched.
pub fn parse(payload: &[u8]) -> Option<ShellSignal> {
    let parts = split_params(payload, 2);
    let code = std::str::from_utf8(parts[0]).ok()?;
    let rest: &[u8] = if parts.len() > 1 { parts[1] } else { b"" };

    match code {
        "0" | "2" => Some(ShellSignal::Title {
            title: String::from_utf8_lossy(rest).to_string(),
        }),
        "7" => parse_osc7(rest),
        "8" => parse_osc8(rest),
        "9" => parse_osc9(rest),
        "52" => parse_osc52(rest),
        "133" => parse_osc133(rest),
        "777" => parse_osc777(rest),
        TERVIN_OSC => parse_tervin(rest),
        _ => None,
    }
}

/// `OSC 7 ; file://host/percent/encoded/path`
fn parse_osc7(rest: &[u8]) -> Option<ShellSignal> {
    let url = std::str::from_utf8(rest).ok()?;
    let after_scheme = url.strip_prefix("file://").unwrap_or(url);
    let (host, raw_path) = match after_scheme.find('/') {
        Some(i) => (&after_scheme[..i], &after_scheme[i..]),
        None => ("", after_scheme),
    };
    let path = percent_decode(raw_path);
    if path.is_empty() {
        return None;
    }
    Some(ShellSignal::Cwd {
        host: remote_host(host),
        path,
    })
}

/// The host in an `OSC 7`, but only when it is somewhere else.
///
/// `Some` has to mean *remote*, because that is what every consumer uses it for:
/// a remote path does not exist locally, so Tervin declines to record it, to `cd`
/// into it, or to point a Thread at it.
///
/// The shells announce a hostname rather than nothing — zsh sets `$HOST`, and the
/// integration falls back to `localhost` — so a bare "is it empty" test classified
/// every local `cd` on this machine as remote. Nothing was recorded, the pane's
/// directory never moved from where it was spawned, and the Thread that follows
/// the focused pane followed a value that never changed.
///
/// Comparing against the local hostname is what OSC 7 is specified for and what
/// other terminals do with it.
fn remote_host(host: &str) -> Option<String> {
    if host.is_empty()
        || host.eq_ignore_ascii_case("localhost")
        || host == "127.0.0.1"
        || host == "::1"
    {
        return None;
    }
    // Compared without the domain on either side: `foo` and `foo.local` are one
    // machine, and the shells disagree about which of the two they report.
    let short = host.split('.').next().unwrap_or(host);
    if local_hostname().is_some_and(|local| local.eq_ignore_ascii_case(short)) {
        return None;
    }
    Some(host.to_string())
}

/// This machine's hostname, looked up once.
///
/// Cached because it cannot change usefully within a session and this is called
/// from the PTY pump, which is on the path of every byte the terminal receives.
fn local_hostname() -> Option<&'static str> {
    static HOSTNAME: std::sync::OnceLock<Option<String>> = std::sync::OnceLock::new();
    HOSTNAME
        .get_or_init(|| {
            #[cfg(unix)]
            {
                // `libc::c_char` and not `i8`, which is what this said and what made it
                // a macOS-only line. `c_char` is signed on macOS and on x86_64 Linux and
                // **unsigned on aarch64 Linux**, so a hardcoded `i8` compiles on the two
                // platforms anybody was building and fails on the third. It is written as
                // the alias so the compiler picks per target rather than the author
                // picking once.
                //
                // Worth recording how this was found, because it says something about
                // where the gap was: an x86_64 Linux CI runner would have compiled it
                // happily. It took building on aarch64 Linux — the same architecture as
                // the Macs this is developed on, which is the coincidence that makes it
                // easy to miss — for the mismatch to appear at all.
                // Annotated rather than cast. `[0 as libc::c_char; 256]` also compiles,
                // and on aarch64 Linux — where `c_char` is `u8` — clippy calls that an
                // `unnecessary_cast` and `-D warnings` fails the build on it. The literal
                // needs no cast at all once the array's type is stated.
                let mut buf: [libc::c_char; 256] = [0; 256];
                // `len() - 1`, so the last byte stays the NUL the zero-initialiser put
                // there whatever `gethostname` wrote. POSIX leaves it unspecified whether
                // a truncated name is terminated at all, so reserving the byte is what
                // makes "this buffer holds a C string" true rather than usually true.
                //
                // SAFETY: `gethostname` writes at most `len - 1` bytes into the buffer,
                // which is owned here and outlives the call.
                let ok = unsafe { libc::gethostname(buf.as_mut_ptr(), buf.len() - 1) } == 0;
                if !ok {
                    return None;
                }
                // Read as a C string rather than walking the array and casting each
                // element, and the reason is the same signedness the comment above is
                // about — pointed at the other half of the problem. `*c as u8` is a
                // *necessary* cast where `c_char` is `i8` and an `unnecessary_cast` where
                // it is `u8`, so under `-D warnings` there is no single cast that
                // compiles on macOS, x86_64 Linux and aarch64 Linux at once. A `#[allow]`
                // would silence the lint on all three and hide a real one later. Taking
                // the bytes through `CStr` removes the cast instead of arguing about it:
                // `to_bytes()` is `&[u8]` on every target, and the NUL search this used to
                // hand-roll with `take_while` is what `CStr` is.
                //
                // SAFETY: `buf` is NUL-terminated by the reserved byte above, and it
                // outlives the borrow, which ends at the `to_owned` below.
                let name = unsafe { std::ffi::CStr::from_ptr(buf.as_ptr()) }
                    .to_str()
                    .ok()?
                    .to_owned();
                // `foo.local` and `foo` are the same machine, and the shells differ
                // on which they report.
                Some(name.split('.').next().unwrap_or(&name).to_string())
            }
            #[cfg(not(unix))]
            {
                None
            }
        })
        .as_deref()
}

/// `OSC 8 ; params ; uri` — params may carry `id=…`.
fn parse_osc8(rest: &[u8]) -> Option<ShellSignal> {
    let parts = split_params(rest, 2);
    if parts.len() < 2 {
        return None;
    }
    let params = std::str::from_utf8(parts[0]).unwrap_or("");
    let uri = std::str::from_utf8(parts[1]).ok()?.to_string();
    let id = params
        .split(':')
        .find_map(|kv| kv.strip_prefix("id="))
        .map(|s| s.to_string());
    Some(ShellSignal::Hyperlink { uri, id })
}

/// `OSC 9 ; 4 ; st ; pr` — ConEmu's taskbar progress — and plain `OSC 9 ; text`,
/// iTerm2's and kitty's desktop-notification request.
///
/// The two share a code, and the first field tells them apart: ConEmu's
/// sub-commands are a bare integer there (`9;1` sleep, `9;3` tab title, `9;9`
/// cwd, …, `9;12`), and only `4` is one Tervin reads. Any other bare integer is
/// ConEmu asking for something Tervin does not do, so it is refused rather than
/// shown as notification text. Text that merely begins with a digit is not a bare
/// integer, and is a notification.
fn parse_osc9(rest: &[u8]) -> Option<ShellSignal> {
    // Limit 3: the sequence defines no fourth field, so a stray `;` lands in the
    // percent slot and fails its parse — refused whole rather than half-read.
    let parts = split_params(rest, 3);
    let first = std::str::from_utf8(parts.first()?).ok()?;
    if first != "4" {
        if first.is_empty() || first.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        // The whole remainder is the text: a notification may contain `;`.
        let body = String::from_utf8_lossy(rest).to_string();
        return Some(ShellSignal::Notification {
            title: String::new(),
            body,
        });
    }
    let st = std::str::from_utf8(parts.get(1)?).ok()?;

    // The program's own number, 0–100 because that is the range the sequence
    // defines. Out of range or non-numeric refuses the whole signal rather than
    // clamping: a clamped value would be Tervin's number wearing the program's
    // name. Outer `None` is that refusal; inner `None` is "the program stated no
    // number", which for the states below that allow it is an answer, not an error.
    let stated = || -> Option<Option<u8>> {
        let raw = match parts.get(2) {
            // Absent and empty are the same statement: no number was made.
            None | Some([]) => return Some(None),
            Some(raw) => raw,
        };
        let value: u8 = std::str::from_utf8(raw).ok()?.trim().parse().ok()?;
        (value <= 100).then_some(Some(value))
    };

    let progress = match st {
        "0" => ProgressState::Clear,
        // A determinate claim needs its number: st=1 with none stated has said
        // nothing a percentage could honestly be drawn from.
        "1" => ProgressState::Percent {
            percent: stated()??,
        },
        "2" => ProgressState::Error { percent: stated()? },
        // The sequence defines no number for this state, so none is read even if
        // one was written: `Indeterminate` has no field a consumer could draw.
        "3" => ProgressState::Indeterminate,
        "4" => ProgressState::Paused { percent: stated()? },
        // A state this build does not model is a later revision of the sequence,
        // not licence to guess which of the five it meant.
        _ => return None,
    };
    Some(ShellSignal::Progress { progress })
}

/// `OSC 52 ; selection ; base64`
fn parse_osc52(rest: &[u8]) -> Option<ShellSignal> {
    let parts = split_params(rest, 2);
    if parts.len() < 2 {
        return None;
    }
    let selection = String::from_utf8_lossy(parts[0]).to_string();
    let b64 = std::str::from_utf8(parts[1]).ok()?;
    // `?` is a read request, which Tervin never answers: replying would leak the
    // local clipboard to whatever is running, including a remote host. Named rather
    // than dropped — a refusal nobody is told about is indistinguishable from the
    // sequence not being understood, and only one of those two is true here.
    if b64 == "?" {
        return Some(ShellSignal::ClipboardReadRequested { selection });
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(b64.trim())
        .ok()?;
    Some(ShellSignal::ClipboardWriteRequested { selection, bytes })
}

/// `OSC 133 ; A|B|C|D [; exit] [; k=v …]`
fn parse_osc133(rest: &[u8]) -> Option<ShellSignal> {
    let parts = split_params(rest, 3);
    let kind = parts.first()?;
    match kind.first()? {
        b'A' => Some(ShellSignal::PromptStart),
        b'B' => Some(ShellSignal::PromptEnd),
        b'C' => Some(ShellSignal::CommandExecuted),
        b'D' => {
            let exit_code = parts
                .get(1)
                .and_then(|p| std::str::from_utf8(p).ok())
                .and_then(|s| s.trim().parse::<i32>().ok());
            Some(ShellSignal::CommandFinished { exit_code })
        }
        _ => None,
    }
}

/// `OSC 777 ; notify ; title ; body`
///
/// The sequence is urxvt's desktop-notification request, which agents overload:
/// the title slot names a machine-readable target and the body carries JSON. Both
/// readings are handled, because a real notification from a long build is a thing
/// a terminal should surface too.
fn parse_osc777(rest: &[u8]) -> Option<ShellSignal> {
    // Limit 3, so the body keeps any `;` of its own — a prompt containing one is
    // ordinary, and splitting on it would truncate the JSON into invalid text.
    let parts = split_params(rest, 3);
    if parts.first()? != b"notify" {
        return None;
    }
    let title = String::from_utf8_lossy(parts.get(1).copied().unwrap_or(b"")).to_string();
    let body = String::from_utf8_lossy(parts.get(2).copied().unwrap_or(b"")).to_string();

    if title == AGENT_NOTIFY_TARGET {
        // A malformed envelope is dropped rather than surfaced as a notification:
        // showing a person raw JSON would be worse than showing nothing.
        let activity = parse_agent_activity(&body)?;
        return Some(ShellSignal::AgentActivity { activity });
    }

    if title.is_empty() && body.is_empty() {
        return None;
    }
    Some(ShellSignal::Notification { title, body })
}

/// Open OSC 99 notifications a pane may hold at once. kitty's own examples use
/// one id at a time; a program that opens ids and never sends `d=1` would
/// otherwise grow this without limit, so past the bound the oldest is dropped.
const OSC99_MAX_OPEN: usize = 8;

/// Bytes one OSC 99 notification may accumulate across its chunks. A banner shows
/// a line or two and the notice rail not much more; an entry past this is refused
/// whole rather than shown cut, because a cut body is Tervin's text in the
/// program's name.
const OSC99_MAX_BYTES: usize = 4096;

#[derive(Default)]
struct Osc99Entry {
    title: String,
    body: String,
    /// Past [`OSC99_MAX_BYTES`]. Kept open, empty, until its last chunk, so the
    /// chunks after the overflow are swallowed with it rather than starting a new
    /// notification that shows only the tail.
    refused: bool,
}

/// kitty's `OSC 99 ; metadata ; payload`, assembled across the chunks a program
/// may split one notification into.
///
/// It lives in the [`crate::ChunkAssembler`] rather than in [`parse`] because a
/// `d=0` chunk is "not done, hold it": the notification is a property of a run of
/// sequences, and `parse` sees one at a time.
#[derive(Default)]
pub(crate) struct Osc99Accumulator {
    open: Vec<(String, Osc99Entry)>,
}

impl Osc99Accumulator {
    /// Feed the part of an OSC payload after `99;`. Returns a notification when
    /// this chunk completes one.
    pub fn feed(&mut self, rest: &[u8]) -> Option<ShellSignal> {
        let parts = split_params(rest, 2);
        let metadata = std::str::from_utf8(parts.first()?).ok()?;
        let payload = parts.get(1).copied().unwrap_or(b"");

        let (mut id, mut done, mut part, mut encoded) = (None, true, "title", false);
        for pair in metadata.split(':').filter(|p| !p.is_empty()) {
            let (key, value) = pair.split_once('=')?;
            match key {
                "i" => id = Some(value.to_string()),
                "d" => done = value != "0",
                "p" => part = value,
                "e" => encoded = value == "1",
                // kitty defines urgency, icons, buttons and more; none of them
                // changes what the text says, so they are not read.
                _ => {}
            }
        }
        // `?` asks the terminal what it supports, and the other parts are not
        // text. Tervin answers no queries and shows no icons.
        if part != "title" && part != "body" {
            return None;
        }
        let text = if encoded {
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(payload)
                .ok()?;
            String::from_utf8_lossy(&bytes).to_string()
        } else {
            String::from_utf8_lossy(payload).to_string()
        };

        let Some(id) = id else {
            if !done {
                // Held with nothing to finish it by: no later chunk can name it.
                return None;
            }
            return Self::finish(match part {
                "body" => Osc99Entry {
                    body: text,
                    ..Osc99Entry::default()
                },
                _ => Osc99Entry {
                    title: text,
                    ..Osc99Entry::default()
                },
            });
        };

        let index = match self.open.iter().position(|(open, _)| *open == id) {
            Some(index) => index,
            None => {
                // shortcut: an evicted id's later chunks start a fresh entry and can
                // show only the tail; it takes nine notifications open at once, and the
                // upgrade is a bounded set of evicted ids refused like an overflow.
                if self.open.len() == OSC99_MAX_OPEN {
                    self.open.remove(0);
                }
                self.open.push((id, Osc99Entry::default()));
                self.open.len() - 1
            }
        };
        let entry = &mut self.open[index].1;
        if !entry.refused {
            match part {
                "body" => entry.body.push_str(&text),
                _ => entry.title.push_str(&text),
            }
            if entry.title.len() + entry.body.len() > OSC99_MAX_BYTES {
                *entry = Osc99Entry {
                    refused: true,
                    ..Osc99Entry::default()
                };
            }
        }
        if !done {
            return None;
        }
        let (_, entry) = self.open.remove(index);
        if entry.refused {
            return None;
        }
        Self::finish(entry)
    }

    fn finish(entry: Osc99Entry) -> Option<ShellSignal> {
        if entry.title.is_empty() && entry.body.is_empty() {
            return None;
        }
        Some(ShellSignal::Notification {
            title: entry.title,
            body: entry.body,
        })
    }
}

/// Parse the agent envelope, treating every field as optional.
///
/// Hand-mapped rather than derived, so that empty strings become `None`. Claude
/// Code sends `"query":""` and `"response":""` on `stop`, and recording those
/// verbatim would put blank rows in prompt history — which is exactly the kind of
/// thing that makes a search feature feel broken.
fn parse_agent_activity(body: &str) -> Option<AgentActivity> {
    let json: serde_json::Value = serde_json::from_str(body).ok()?;
    let obj = json.as_object()?;

    let text = |key: &str| -> Option<String> {
        obj.get(key)
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from)
    };

    // Without a session id there is nothing to attribute activity to, and two
    // unrelated sessions in two panes would merge into one Thread.
    let session_id = text("session_id")?;
    let event = obj.get("event").and_then(|v| v.as_str())?;

    Some(AgentActivity {
        agent: text("agent").unwrap_or_else(|| "agent".to_string()),
        event: match event {
            "session_start" => AgentEvent::SessionStart,
            "prompt_submit" => AgentEvent::PromptSubmit,
            "stop" => AgentEvent::Stop,
            other => AgentEvent::Other(other.to_string()),
        },
        session_id,
        cwd: text("cwd"),
        project: text("project"),
        query: text("query"),
        response: text("response"),
        transcript_path: text("transcript_path"),
        v: obj.get("v").and_then(|v| v.as_u64()).map(|v| v as u32),
        plugin_version: text("plugin_version"),
    })
}

/// `OSC 7373 ; k=v ; k=v …` — values that can contain `;` or newlines are
/// base64-encoded by the shell hook.
fn parse_tervin(rest: &[u8]) -> Option<ShellSignal> {
    let text = std::str::from_utf8(rest).ok()?;
    let mut meta = CommandMeta::default();

    for field in text.split(';') {
        let (key, value) = match field.split_once('=') {
            Some(kv) => kv,
            None => continue,
        };
        match key {
            "cmd" => meta.command = decode_b64_utf8(value),
            "branch" => meta.git_branch = decode_b64_utf8(value),
            "repo" => meta.git_repo = decode_b64_utf8(value),
            "dirty" => meta.git_dirty = Some(value == "1"),
            "host" => meta.host = Some(value.to_string()),
            "user" => meta.user = Some(value.to_string()),
            "shell" => meta.shell = Some(value.to_string()),
            "dur" => meta.duration_ms = value.parse().ok(),
            "exit" => meta.exit_code = value.parse().ok(),
            _ => {}
        }
    }

    if meta.is_empty() {
        return None;
    }
    Some(ShellSignal::Meta { meta })
}

fn decode_b64_utf8(value: &str) -> Option<String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(value)
        .ok()?;
    Some(String::from_utf8_lossy(&bytes).to_string())
}

/// Decode `%XX` escapes. Invalid escapes are passed through literally rather
/// than dropped, so an odd path is still openable.
fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).ok();
            if let Some(v) = hex.and_then(|h| u8::from_str_radix(h, 16).ok()) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_semantic_prompt_marks() {
        assert_eq!(parse(b"133;A"), Some(ShellSignal::PromptStart));
        assert_eq!(parse(b"133;B"), Some(ShellSignal::PromptEnd));
        assert_eq!(parse(b"133;C"), Some(ShellSignal::CommandExecuted));
        assert_eq!(
            parse(b"133;D;130"),
            Some(ShellSignal::CommandFinished {
                exit_code: Some(130)
            })
        );
        // A shell that reports no status still marks the boundary.
        assert_eq!(
            parse(b"133;D"),
            Some(ShellSignal::CommandFinished { exit_code: None })
        );
    }

    #[test]
    fn parses_cwd_with_host_and_percent_escapes() {
        assert_eq!(
            parse(b"7;file://some-other-box/Users/dev/my%20project"),
            Some(ShellSignal::Cwd {
                host: Some("some-other-box".to_string()),
                path: "/Users/dev/my project".to_string()
            })
        );
    }

    #[test]
    fn a_cwd_on_this_machine_is_not_a_remote_one() {
        // The bug this exists for. `Some(host)` means *remote* to every consumer:
        // a remote path is not recorded, not offered to `cd` into, and not used as
        // a Thread's directory. The shells announce a hostname rather than nothing
        // — zsh sets `$HOST`, and the integration falls back to `localhost` — so a
        // bare emptiness test classified every local `cd` as remote. Nothing was
        // recorded, the pane's directory never moved from where it was spawned,
        // and a Thread following the focused pane followed a value frozen at spawn.
        for host in ["", "localhost", "LOCALHOST", "127.0.0.1", "::1"] {
            let osc = format!("7;file://{host}/Users/dev/proj");
            assert_eq!(
                parse(osc.as_bytes()),
                Some(ShellSignal::Cwd {
                    host: None,
                    path: "/Users/dev/proj".to_string()
                }),
                "{host:?} is this machine"
            );
        }
    }

    #[test]
    fn this_machines_own_hostname_is_local() {
        // What zsh actually sends, and the case that broke it in practice.
        let Some(local) = super::local_hostname() else {
            return;
        };
        let osc = format!("7;file://{local}/Users/dev/proj");
        assert_eq!(
            parse(osc.as_bytes()),
            Some(ShellSignal::Cwd {
                host: None,
                path: "/Users/dev/proj".to_string()
            })
        );

        // And with the domain suffix, since the shells disagree about which they
        // report for the same machine.
        let osc = format!("7;file://{local}.local/Users/dev/proj");
        assert!(matches!(
            parse(osc.as_bytes()),
            Some(ShellSignal::Cwd { host: None, .. })
        ));
    }

    #[test]
    fn a_genuinely_remote_cwd_is_still_remote() {
        // The other half. Over SSH the path does not exist locally, and treating it
        // as local would point completion, `cd` and a Thread at nothing.
        assert!(matches!(
            parse(b"7;file://build-server-07/srv/app"),
            Some(ShellSignal::Cwd { host: Some(h), .. }) if h == "build-server-07"
        ));
    }

    #[test]
    fn parses_hyperlink_id() {
        assert_eq!(
            parse(b"8;id=abc;https://example.com/x"),
            Some(ShellSignal::Hyperlink {
                uri: "https://example.com/x".to_string(),
                id: Some("abc".to_string())
            })
        );
    }

    #[test]
    fn a_clipboard_read_is_named_as_a_refusal_and_never_answered() {
        // Two claims, and the second is the one that matters.
        //
        // The read is recognised, so the refusal can be stated. It used to parse to
        // `None`, which made a request Tervin deliberately declines look exactly like a
        // sequence it had not understood — and the program went on waiting for a reply
        // nobody had told the user about.
        assert_eq!(
            parse(b"52;c;?"),
            Some(ShellSignal::ClipboardReadRequested {
                selection: "c".to_string()
            })
        );
        assert!(!matches!(
            parse(b"52;c;?"),
            Some(ShellSignal::ClipboardWriteRequested { .. })
        ));

        // And nothing goes back down the pty. A reply to the program is a
        // `TerminalQuery` — the only thing the scanner collects for a caller to answer —
        // and an OSC 52 read leaves that list empty, so there is no answer for any
        // consumer to send. The colour-scheme query is scanned beside it because an
        // assertion that a list is empty is worth nothing unless the list can fill.
        let mut refused = crate::osc::OscScanner::new();
        refused.feed(b"\x1b]52;c;?\x07");
        assert!(refused.queries().is_empty());

        let mut answerable = crate::osc::OscScanner::new();
        answerable.feed(b"\x1b[?996n");
        assert!(!answerable.queries().is_empty());
    }

    #[test]
    fn surfaces_clipboard_writes_as_requests() {
        let sig = parse(b"52;c;aGVsbG8=").unwrap();
        assert_eq!(
            sig,
            ShellSignal::ClipboardWriteRequested {
                selection: "c".to_string(),
                bytes: b"hello".to_vec()
            }
        );
    }

    #[test]
    fn parses_tervin_metadata_with_encoded_command() {
        let cmd = base64::engine::general_purpose::STANDARD.encode("git commit -m 'a;b'");
        let branch = base64::engine::general_purpose::STANDARD.encode("main");
        let payload = format!("7373;cmd={cmd};branch={branch};dirty=1;dur=1234;exit=0");
        let sig = parse(payload.as_bytes()).unwrap();
        match sig {
            ShellSignal::Meta { meta } => {
                // The semicolon inside the command survives, which is the whole
                // reason the value is base64-encoded.
                assert_eq!(meta.command.as_deref(), Some("git commit -m 'a;b'"));
                assert_eq!(meta.git_branch.as_deref(), Some("main"));
                assert_eq!(meta.git_dirty, Some(true));
                assert_eq!(meta.duration_ms, Some(1234));
                assert_eq!(meta.exit_code, Some(0));
            }
            other => panic!("expected Meta, got {other:?}"),
        }
    }

    #[test]
    fn ignores_unknown_osc_codes() {
        assert_eq!(parse(b"1337;File=name"), None);
        assert_eq!(parse(b"4;1;rgb:00/00/00"), None);
    }

    // The exact bytes Claude Code 2.1.220 wrote to a PTY, captured rather than
    // written from the documentation — the fields below are what it really sends,
    // including the ones it sends empty.
    const CLAUDE_SESSION_START: &[u8] = br#"777;notify;warp://cli-agent;{"v":1,"agent":"claude","event":"session_start","session_id":"c3a5583d-3934-47a5-9b21-0549acae939e","cwd":"/tmp/scratch","project":"scratch","plugin_version":"2.1.0"}"#;

    const CLAUDE_PROMPT: &[u8] = br#"777;notify;warp://cli-agent;{"v":1,"agent":"claude","event":"prompt_submit","session_id":"c3a5583d","cwd":"/tmp/scratch","project":"scratch","query":"reply with only the word ok"}"#;

    const CLAUDE_STOP: &[u8] = br#"777;notify;warp://cli-agent;{"v":1,"agent":"claude","event":"stop","session_id":"c3a5583d","cwd":"/tmp/scratch","project":"scratch","query":"","response":"","transcript_path":"/Users/dev/.claude/projects/scratch/c3a5583d.jsonl"}"#;

    fn activity(payload: &[u8]) -> AgentActivity {
        match parse(payload) {
            Some(ShellSignal::AgentActivity { activity }) => activity,
            other => panic!("expected agent activity, got {other:?}"),
        }
    }

    #[test]
    fn reads_a_real_session_start_notification() {
        let a = activity(CLAUDE_SESSION_START);
        assert_eq!(a.agent, "claude");
        assert_eq!(a.event, AgentEvent::SessionStart);
        assert_eq!(a.session_id, "c3a5583d-3934-47a5-9b21-0549acae939e");
        assert_eq!(a.cwd.as_deref(), Some("/tmp/scratch"));
        assert_eq!(a.project.as_deref(), Some("scratch"));
        assert_eq!(a.plugin_version.as_deref(), Some("2.1.0"));
        assert_eq!(a.v, Some(1));
    }

    #[test]
    fn reads_a_real_prompt_submission() {
        let a = activity(CLAUDE_PROMPT);
        assert_eq!(a.event, AgentEvent::PromptSubmit);
        assert_eq!(a.query.as_deref(), Some("reply with only the word ok"));
    }

    #[test]
    fn a_stop_gives_a_transcript_path_and_no_empty_prompt() {
        let a = activity(CLAUDE_STOP);
        assert_eq!(a.event, AgentEvent::Stop);
        // The whole point of the stop event: the transcript is on disk, so the
        // session can be read in full rather than pieced together.
        assert!(a.transcript_path.as_deref().unwrap().ends_with(".jsonl"));
        // Sent as "", and must not become a blank row in prompt history.
        assert_eq!(a.query, None);
        assert_eq!(a.response, None);
    }

    #[test]
    fn a_prompt_containing_a_semicolon_survives_parameter_splitting() {
        // OSC parameters are `;`-separated, and a prompt may legitimately contain
        // one. Splitting past the body would truncate the JSON into garbage.
        let a = activity(
            br#"777;notify;warp://cli-agent;{"agent":"claude","event":"prompt_submit","session_id":"s1","query":"run: a; then b"}"#,
        );
        assert_eq!(a.query.as_deref(), Some("run: a; then b"));
    }

    #[test]
    fn an_unmodelled_event_type_is_kept_rather_than_dropped() {
        // An agent adding a lifecycle event must not make Tervin lose the session.
        let a = activity(
            br#"777;notify;warp://cli-agent;{"agent":"claude","event":"tool_use_start","session_id":"s1"}"#,
        );
        assert_eq!(a.event, AgentEvent::Other("tool_use_start".to_string()));
        assert_eq!(a.event.as_str(), "tool_use_start");
    }

    #[test]
    fn an_agent_that_is_not_claude_is_read_the_same_way() {
        // Nothing here is Claude-specific; any agent adopting the envelope works.
        let a = activity(
            br#"777;notify;warp://cli-agent;{"agent":"codex","event":"session_start","session_id":"abc"}"#,
        );
        assert_eq!(a.agent, "codex");
    }

    #[test]
    fn a_plain_desktop_notification_is_not_mistaken_for_an_agent() {
        assert_eq!(
            parse(b"777;notify;Build finished;42 tests passed"),
            Some(ShellSignal::Notification {
                title: "Build finished".to_string(),
                body: "42 tests passed".to_string(),
            })
        );
    }

    #[test]
    fn a_malformed_agent_envelope_is_dropped_not_shown_as_a_notification() {
        // Raw JSON in a notification banner is worse than no notification.
        assert_eq!(parse(b"777;notify;warp://cli-agent;not json at all"), None);
        // No session id: there would be nothing to attribute the activity to, and
        // two panes' sessions would merge into one Thread.
        assert_eq!(
            parse(br#"777;notify;warp://cli-agent;{"agent":"claude","event":"stop"}"#),
            None
        );
    }

    #[test]
    fn osc_777_that_is_not_a_notify_request_is_ignored() {
        assert_eq!(parse(b"777;precmd;something"), None);
        assert_eq!(parse(b"777;notify"), None);
    }

    /// The `parse(b"9;4;…")` result, unwrapped to the state it carried.
    fn progress(payload: &[u8]) -> ProgressState {
        match parse(payload) {
            Some(ShellSignal::Progress { progress }) => progress,
            other => panic!("expected a progress signal, got {other:?}"),
        }
    }

    #[test]
    fn parses_each_conemu_progress_state_with_the_programs_own_number() {
        assert_eq!(progress(b"9;4;0"), ProgressState::Clear);
        assert_eq!(
            progress(b"9;4;1;42"),
            ProgressState::Percent { percent: 42 }
        );
        // The endpoints are numbers a program legitimately states, not edge noise.
        assert_eq!(progress(b"9;4;1;0"), ProgressState::Percent { percent: 0 });
        assert_eq!(
            progress(b"9;4;1;100"),
            ProgressState::Percent { percent: 100 }
        );
        // Error and paused each keep the number only when the program stated one.
        assert_eq!(
            progress(b"9;4;2;17"),
            ProgressState::Error { percent: Some(17) }
        );
        assert_eq!(progress(b"9;4;2"), ProgressState::Error { percent: None });
        assert_eq!(progress(b"9;4;3"), ProgressState::Indeterminate);
        assert_eq!(
            progress(b"9;4;4;80"),
            ProgressState::Paused { percent: Some(80) }
        );
        assert_eq!(progress(b"9;4;4"), ProgressState::Paused { percent: None });
    }

    #[test]
    fn a_number_the_program_did_not_state_is_refused_rather_than_invented() {
        // st=1 is a determinate claim; without its number there is nothing honest
        // to report, and reporting 0 would invent a start nobody stated.
        assert_eq!(parse(b"9;4;1"), None);
        assert_eq!(parse(b"9;4;1;"), None);
        // Out of range is refused, not clamped: 150 shown as 100 would be
        // Tervin's number wearing the program's name.
        assert_eq!(parse(b"9;4;1;101"), None);
        assert_eq!(parse(b"9;4;2;150"), None);
        assert_eq!(parse(b"9;4;1;-1"), None);
        assert_eq!(parse(b"9;4;1;abc"), None);
        // A fourth field is a payload the sequence does not define.
        assert_eq!(parse(b"9;4;1;42;junk"), None);
        // And an unmodelled state number is a later revision, not a guess to make.
        assert_eq!(parse(b"9;4;9;50"), None);
    }

    fn notification(body: &str) -> Option<ShellSignal> {
        Some(ShellSignal::Notification {
            title: String::new(),
            body: body.to_string(),
        })
    }

    #[test]
    fn a_plain_osc_9_is_a_notification_and_progress_is_still_progress() {
        assert_eq!(
            progress(b"9;4;1;50"),
            ProgressState::Percent { percent: 50 }
        );
        // Text that begins with a digit is what a naive prefix check would have
        // turned into a progress bar.
        assert_eq!(parse(b"9;Build finished"), notification("Build finished"));
        assert_eq!(parse(b"9;42 tests passed"), notification("42 tests passed"));
        assert_eq!(parse(b"9;4pm reminder"), notification("4pm reminder"));
        assert_eq!(
            parse(b"9;done; 3 warnings"),
            notification("done; 3 warnings")
        );
        // A bare "4" is ConEmu's progress with no state, which states nothing.
        assert_eq!(parse(b"9;4"), None);
    }

    #[test]
    fn a_conemu_sub_command_tervin_does_not_do_is_not_shown_as_text() {
        assert_eq!(parse(b"9;1;500"), None);
        assert_eq!(parse(b"9;3;my tab"), None);
        assert_eq!(parse(b"9;9;/tmp"), None);
        assert_eq!(parse(b"9;12"), None);
        assert_eq!(parse(b"9;"), None);
    }

    fn titled(title: &str, body: &str) -> Option<ShellSignal> {
        Some(ShellSignal::Notification {
            title: title.to_string(),
            body: body.to_string(),
        })
    }

    #[test]
    fn an_osc_99_held_with_d0_is_one_notification_when_done() {
        let mut acc = Osc99Accumulator::default();
        assert_eq!(acc.feed(b"i=1:d=0;Build"), None);
        assert_eq!(acc.feed(b"i=1:p=body;done"), titled("Build", "done"));
        // The id was finished, so the same id starts afresh.
        assert_eq!(acc.feed(b"i=1;Again"), titled("Again", ""));
        // A held body is appended to across chunks.
        assert_eq!(acc.feed(b"i=2:d=0;T"), None);
        assert_eq!(acc.feed(b"i=2:d=0:p=body;one "), None);
        assert_eq!(acc.feed(b"i=2:p=body;two"), titled("T", "one two"));
        // `signals::parse` sees one sequence at a time and so never reads 99.
        assert_eq!(parse(b"99;;Build"), None);
    }

    #[test]
    fn an_osc_99_with_no_id_is_one_notification_by_itself() {
        let mut acc = Osc99Accumulator::default();
        assert_eq!(acc.feed(b";Hello"), titled("Hello", ""));
        assert_eq!(acc.feed(b"p=body;Only a body"), titled("", "Only a body"));
        // Held with no id: nothing later could finish it.
        assert_eq!(acc.feed(b"d=0;Lost"), None);
        assert_eq!(acc.feed(b"e=1;SGVsbG8="), titled("Hello", ""));
        assert_eq!(acc.feed(b"e=1;not base64!"), None);
        assert_eq!(acc.feed(b";"), None);
    }

    #[test]
    fn unknown_osc_99_keys_are_ignored() {
        let mut acc = Osc99Accumulator::default();
        assert_eq!(acc.feed(b"u=2:o=unfocused:zz=9;Hi"), titled("Hi", ""));
        // A part that is not text is not shown as text, and a query is not
        // answered.
        assert_eq!(acc.feed(b"p=icon;abc"), None);
        assert_eq!(acc.feed(b"p=?;"), None);
        // Metadata that is not key=value is refused whole.
        assert_eq!(acc.feed(b"garbage;Hi"), None);
    }

    #[test]
    fn open_osc_99_ids_are_bounded() {
        let mut acc = Osc99Accumulator::default();
        for i in 0..=OSC99_MAX_OPEN {
            let chunk = format!("i={i}:d=0;title {i}");
            assert_eq!(acc.feed(chunk.as_bytes()), None);
        }
        assert_eq!(acc.open.len(), OSC99_MAX_OPEN);
        // The oldest was dropped to make room, so finishing it yields only what
        // this chunk carried.
        assert_eq!(acc.feed(b"i=0:p=body;late"), titled("", "late"));
        // The newest is still whole.
        let last = format!("i={OSC99_MAX_OPEN}:p=body;b");
        assert_eq!(
            acc.feed(last.as_bytes()),
            titled(&format!("title {OSC99_MAX_OPEN}"), "b")
        );

        // An entry past the byte bound is refused whole, not shown cut: the chunks
        // after the overflow go with it, and only its last chunk closes the id.
        let big = format!("i=x:d=0;{}", "a".repeat(OSC99_MAX_BYTES + 1));
        assert_eq!(acc.feed(big.as_bytes()), None);
        assert_eq!(acc.feed(b"i=x:d=0:p=body;more"), None);
        assert_eq!(acc.feed(b"i=x:p=body;tail"), None);
        assert_eq!(acc.feed(b"i=x;fresh"), titled("fresh", ""));
    }
}
