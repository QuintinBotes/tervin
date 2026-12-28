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
//! A program stating its own status is read from OSC 7501, the Program Status
//! Protocol kitty 0.50.0 ships. It is the program's claim and is surfaced as one.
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
    /// OSC 7 this pane's shell did not sign, in a pane whose shell signs: something in it
    /// says the prompt is on another machine. Never a claim about this one (#161).
    Away { host: String, path: String },
    /// An OSC 133 or 7373 the pane's shell did not sign. It is output: it opens, closes and
    /// names nothing. Kept as a signal so a pane whose marks all look like this can say so.
    UnsignedMark { prompt_start: bool },
    /// The shell printed the secret it signs with, which was forgotten when the command
    /// that printed it ended. No later mark in this pane counts.
    SecretPrinted,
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
    /// OSC 7501 — a program stating its own status, for the pane's root record.
    ///
    /// The program's claim and nothing more: any process can print it, including
    /// one on a remote host, and nothing here can check it. `None` is the
    /// program withdrawing what it said (`state=clear`), which the protocol calls
    /// "Not a state" and which therefore has no variant.
    ProgramStatus { status: Option<ProgramStatus> },
}

/// What OSC 7501 said, one variant per state revision 0.4 of the protocol defines.
///
/// No catch-all: a state this build does not model is refused by the parser, "so a
/// state added later never turns into idle on an older terminal", in the
/// protocol's own words.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum ProgramStatus {
    /// `state=idle` — "At rest, waiting for the user's next instruction."
    Idle,
    /// `state=working` — "Running."
    Working,
    /// `state=done` — "Finished a piece of work."
    Done,
    /// `state=blocked` — "Cannot continue until the user does something."
    Blocked,
    /// `state=error` — "Failed and stopped."
    Error,
}

/// What one chunk of output did to a pane's program status.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "change", rename_all = "snake_case")]
pub enum ProgramStatusChange {
    /// The program reported this state, replacing whatever stood.
    Reported { status: ProgramStatus },
    /// The program withdrew its report.
    Withdrawn,
    /// A shell prompt began (OSC 133;A) after the last report. The protocol ends
    /// `working` and `blocked` there, because a program that was killed never says
    /// it stopped; which states go is the holder's rule, since only the holder
    /// knows what stands.
    PromptStarted,
}

/// The changes a chunk's signals leave for the host to announce, oldest first.
///
/// At most two. Only the last report travels: each one replaces the record
/// completely, so the earlier ones were superseded within the same flush. A prompt
/// that began before that report is superseded with them; one that began after it
/// still has to be told.
pub fn program_status_changes<'a>(
    signals: impl IntoIterator<Item = &'a ShellSignal>,
) -> Vec<ProgramStatusChange> {
    let mut changes = Vec::new();
    for signal in signals {
        match signal {
            ShellSignal::ProgramStatus { status } => {
                changes.clear();
                changes.push(match status {
                    Some(status) => ProgramStatusChange::Reported { status: *status },
                    None => ProgramStatusChange::Withdrawn,
                });
            }
            // An unsigned one as well: the status it ends is itself only a program's claim,
            // and an agent killed on a remote host would otherwise read as working for good.
            ShellSignal::PromptStart | ShellSignal::UnsignedMark { prompt_start: true }
                if changes.last() != Some(&ProgramStatusChange::PromptStarted) =>
            {
                changes.push(ProgramStatusChange::PromptStarted);
            }
            _ => {}
        }
    }
    changes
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
    /// Which of Tervin's own keys this shell has (`zsh-takes`, `bash-takes`, `no`), said at each
    /// prompt; `done` when one has emptied the line (#936); and `ran.` or `refused.` with the token of
    /// the command one was given (#942).
    pub clear: Option<String>,
    /// What the shell's programs run in, said at each prompt (#1010). An older daemon sends none.
    #[serde(default)]
    pub runs_in: Option<RunsIn>,
}

/// What a shell's own variables and PATH say its programs run in, as its hook wrote it (#1010).
///
/// Text for a label and nothing more. Empty where the shell has none, or will not say.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct RunsIn {
    /// `VIRTUAL_ENV`.
    pub venv: String,
    /// `CONDA_DEFAULT_ENV`: a name, or a path for an environment without one.
    pub conda: String,
    /// The `node` file a line would start. Empty behind a function or an alias of that name.
    pub node: String,
    /// The files `kubectl` would read, joined with `:`.
    pub kube: String,
    /// This shell names a command only once it has ended, as PowerShell does.
    pub late: bool,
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
        "7501" => parse_osc7501(rest),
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

/// The longest OSC 7501 body read, everything after `7501;`.
///
/// The protocol caps the whole sequence, "OSC through ST", at 4096 bytes: this is
/// that less the seven bytes of `ESC ] 7501 ;` and the two of `ESC \`. A report
/// ended with BEL is held one byte tighter than the protocol allows, which it
/// permits ("Terminals MAY choose lower limits") and which spares the parser
/// knowing which terminator the scanner saw.
const PROGRAM_STATUS_MAX_BODY: usize = 4096 - 7 - 2;

/// Base64 as OSC 7501 writes `msg` and `title`: the standard alphabet, and
/// "Padding is optional".
const PROGRAM_STATUS_TEXT: base64::engine::GeneralPurpose = base64::engine::GeneralPurpose::new(
    &base64::alphabet::STANDARD,
    base64::engine::GeneralPurposeConfig::new()
        .with_decode_padding_mode(base64::engine::DecodePaddingMode::Indifferent),
);

/// `OSC 7501 ; key=value[:key=value…]` — the Program Status Protocol.
///
/// VERIFIED_AGAINST: revision 0.4 of the specification at
/// <https://www.superlogical.com/rex/docs/build/program-status>, which is the
/// revision kitty 0.50.0 says it implements at
/// <https://sw.kovidgoyal.net/kitty/misc-protocol/#program-status>; both read on
/// 2026-11-15 and quoted in `specs/039-program-status/research.md`. Every rule
/// below is that document's, and every number is from its Limits table, where "a
/// report that breaks a limit is discarded whole". The sequences in this
/// repository's tests were printed by the tests: no program has been observed
/// emitting one.
///
/// Forgiving about a pair and strict about the report, as the document is: a
/// malformed or unknown pair is skipped, and a report that is over a limit,
/// carries text that does not decode, or names no state this build models
/// yields nothing at all. Nothing is defaulted, so no input produces a state the
/// program did not spell.
///
/// The feature-detection query (`?`) yields nothing and is answered with
/// nothing: a reply is a write to a program that may be on another host.
///
// shortcut: the root record only. A report carrying an `id` addresses a child
// record, which this build does not hold, so it is refused whole (it must never
// fall back to the root, where a `clear` would remove everything). `kind`,
// `progress`, `app`, `title` and `msg` are validated where the document requires
// and not carried. Upgrade when a program is seen reporting child records.
fn parse_osc7501(rest: &[u8]) -> Option<ShellSignal> {
    if rest.len() > PROGRAM_STATUS_MAX_BODY {
        return None;
    }
    // `[A-Za-z0-9_.,+/=-]*`, the document's value set.
    let in_value_set = |value: &[u8]| {
        value
            .iter()
            .all(|b| b.is_ascii_alphanumeric() || b"_.,+/=-".contains(b))
    };
    // The decoded text is checked and dropped: this build draws none of it, but a
    // report whose text is bad is one the document says was never made.
    let text_is_sound = |encoded: &[u8], max_decoded: usize| -> bool {
        PROGRAM_STATUS_TEXT
            .decode(encoded)
            .ok()
            .filter(|bytes| bytes.len() <= max_decoded)
            .and_then(|bytes| String::from_utf8(bytes).ok())
            .is_some_and(|text| !text.chars().any(char::is_control))
    };

    // The last value of each key wins, so these are overwritten as pairs go by
    // and judged once at the end.
    let (mut state, mut title, mut msg) = (None, None, None);
    for pair in rest.split(|b| *b == b':') {
        let Some(eq) = pair.iter().position(|b| *b == b'=') else {
            continue;
        };
        let (key, value) = (pair[..eq].trim_ascii(), pair[eq + 1..].trim_ascii());
        // Limits are checked on every pair, a replaced one included, and before
        // the value set is: an over-long value is over-long whatever is in it.
        let over_limit = key.len() > 16
            || match key {
                b"app" => value.len() > 32,
                b"title" => value.len() > 256,
                b"msg" => value.len() > 2732,
                _ => false,
            };
        if over_limit || key == b"id" {
            return None;
        }
        if !in_value_set(value) {
            continue;
        }
        match key {
            b"state" => state = Some(value),
            b"title" => title = Some(value),
            b"msg" => msg = Some(value),
            _ => {}
        }
    }
    if title.is_some_and(|t| !text_is_sound(t, 192)) || msg.is_some_and(|m| !text_is_sound(m, 2048))
    {
        return None;
    }

    let status = match state? {
        b"idle" => Some(ProgramStatus::Idle),
        b"working" => Some(ProgramStatus::Working),
        b"done" => Some(ProgramStatus::Done),
        b"blocked" => Some(ProgramStatus::Blocked),
        b"error" => Some(ProgramStatus::Error),
        // "Not a state": the program withdrew its report.
        b"clear" => None,
        // A state from a later revision, "so a state added later never turns
        // into idle on an older terminal".
        _ => return None,
    };
    Some(ShellSignal::ProgramStatus { status })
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
            "clear" => meta.clear = Some(value.to_string()),
            "venv" => runs_in(&mut meta).venv = percent_decode(value),
            "conda" => runs_in(&mut meta).conda = percent_decode(value),
            "node" => runs_in(&mut meta).node = percent_decode(value),
            "kube" => runs_in(&mut meta).kube = percent_decode(value),
            "late" => runs_in(&mut meta).late = value == "1",
            _ => {}
        }
    }

    if meta.is_empty() {
        return None;
    }
    Some(ShellSignal::Meta { meta })
}

fn runs_in(meta: &mut CommandMeta) -> &mut RunsIn {
    meta.runs_in.get_or_insert_default()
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
    fn a_percent_encoded_bel_in_a_working_directory_is_decoded_as_a_byte_of_the_path() {
        // The parser half of the hooks' encoding: a BEL inside the directory's name now
        // reaches the parser as `%07`, inside the sequence, and comes back out as a byte of
        // the path rather than as the sequence's end.
        assert_eq!(
            parse(b"7;file://localhost/tmp/a%07b%1B%5D133;A"),
            Some(ShellSignal::Cwd {
                host: None,
                path: "/tmp/a\u{7}b\u{1b}]133;A".to_string()
            })
        );
    }

    #[test]
    fn a_path_byte_that_is_not_utf8_is_recorded_as_a_replacement_character() {
        // The limit `SECURITY.md` states, pinned so the sentence has evidence: `Cwd` holds a
        // `String`, and `percent_decode` decodes the bytes it gathers lossily, so an encoded
        // byte that is not part of valid UTF-8 is recorded as U+FFFD.
        assert_eq!(
            parse(b"7;file://localhost/tmp/x%FF"),
            Some(ShellSignal::Cwd {
                host: None,
                path: "/tmp/x\u{FFFD}".to_string()
            })
        );
        // And what a hook writing the byte raw got instead, which is why the U+FFFD is the
        // percent-decoder's result and not what an unencoded hook produced: the payload is
        // not UTF-8, so no directory is recorded at all.
        assert_eq!(parse(b"7;file://localhost/tmp/x\xFF"), None);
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
    fn what_a_pane_runs_in_is_read_and_an_empty_answer_is_still_one() {
        let read = |payload: &[u8]| match parse(payload) {
            Some(ShellSignal::Meta { meta }) => meta.runs_in,
            other => panic!("expected Meta, got {other:?}"),
        };
        assert_eq!(
            read(b"7373;venv=/w/a%3Bb/.venv;conda=;node=/n/bin/node;kube=/k/a%3A/k/b"),
            Some(RunsIn {
                venv: "/w/a;b/.venv".into(),
                conda: String::new(),
                node: "/n/bin/node".into(),
                kube: "/k/a:/k/b".into(),
                late: false,
            })
        );
        // Which is how leaving an environment takes its name away.
        assert_eq!(
            read(b"7373;venv=;conda=;node=;kube="),
            Some(RunsIn::default())
        );
        assert_eq!(read(b"7373;clear=no"), None);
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

    /// Every variant, for the count the document holds this build to. The match is
    /// what fails to compile when a variant is added without a row here.
    const EVERY_STATUS: [(&str, ProgramStatus); 5] = [
        ("idle", ProgramStatus::Idle),
        ("working", ProgramStatus::Working),
        ("done", ProgramStatus::Done),
        ("blocked", ProgramStatus::Blocked),
        ("error", ProgramStatus::Error),
    ];

    fn reported(status: ProgramStatus) -> Option<ShellSignal> {
        Some(ShellSignal::ProgramStatus {
            status: Some(status),
        })
    }

    #[test]
    fn each_state_the_protocol_defines_parses_to_its_own_variant() {
        for (spelling, status) in EVERY_STATUS {
            let payload = format!("7501;state={spelling}");
            assert_eq!(parse(payload.as_bytes()), reported(status), "{payload}");
        }
        // The document's own examples, with the keys this build does not carry.
        assert_eq!(
            parse(b"7501;state=working:app=rsync:progress=40"),
            reported(ProgramStatus::Working)
        );
        assert_eq!(
            parse(b"7501;state=blocked:kind=auth:app=brew:msg=UGFzc3dvcmQgcmVxdWlyZWQgdG8gaW5zdGFsbCB1cGRhdGVz"),
            reported(ProgramStatus::Blocked)
        );
        // "Whitespace around keys and values is removed", "Unknown keys MUST be
        // ignored", "If a key repeats, the last value wins", and base64 "Padding
        // is optional".
        assert_eq!(
            parse(b"7501; state = done :later=yes"),
            reported(ProgramStatus::Done)
        );
        assert_eq!(
            parse(b"7501;state=idle:state=error"),
            reported(ProgramStatus::Error)
        );
        assert_eq!(
            parse(b"7501;state=done:msg=SGVhbHRoeQ"),
            reported(ProgramStatus::Done)
        );
    }

    #[test]
    fn the_variant_count_equals_the_states_the_document_defines() {
        // research.md, T003: five rows.
        assert_eq!(EVERY_STATUS.len(), 5);
        for (_, status) in EVERY_STATUS {
            match status {
                ProgramStatus::Idle
                | ProgramStatus::Working
                | ProgramStatus::Done
                | ProgramStatus::Blocked
                | ProgramStatus::Error => {}
            }
        }
    }

    #[test]
    fn a_withdrawn_report_is_not_a_state() {
        assert_eq!(
            parse(b"7501;state=clear"),
            Some(ShellSignal::ProgramStatus { status: None })
        );
    }

    #[test]
    fn a_state_this_build_does_not_model_is_refused_and_not_guessed() {
        assert_eq!(parse(b"7501;state=paused"), None);
        assert_eq!(parse(b"7501;state=waiting:app=cargo"), None);
        // The last value wins, so a later unknown state is not rescued by an
        // earlier known one.
        assert_eq!(parse(b"7501;state=working:state=thinking"), None);
    }

    #[test]
    fn a_malformed_status_report_yields_no_signal() {
        assert_eq!(parse(b"7501"), None);
        assert_eq!(parse(b"7501;"), None);
        // No `=`: the pair is skipped, and a report with no state is ignored.
        assert_eq!(parse(b"7501;stateworking"), None);
        assert_eq!(parse(b"7501;working"), None);
        // A byte outside the value set, here not UTF-8 either.
        assert_eq!(parse(b"7501;state=work\xffing"), None);
        assert_eq!(parse(b"7501;state=work ing"), None);
        // Keys are lower case.
        assert_eq!(parse(b"7501;STATE=working"), None);
        // A malformed pair is skipped "and the rest of the report is still
        // processed": it takes nothing else down with it.
        assert_eq!(
            parse(b"7501;state=working:oops:=x:state=bad value"),
            reported(ProgramStatus::Working)
        );
    }

    #[test]
    fn a_query_is_read_as_nothing_and_answered_with_nothing() {
        // `parse` returns a `ShellSignal`, which is not a `TerminalQuery`, so no
        // path from here writes to the program. The reply a supporting terminal
        // would send carries no state and is nothing either when echoed back.
        assert_eq!(parse(b"7501;?"), None);
        assert_eq!(
            parse(b"7501;?:states=idle,working,done,blocked,error:kinds=permission,question,auth"),
            None
        );
    }

    #[test]
    fn a_report_for_a_child_record_never_touches_the_root() {
        assert_eq!(parse(b"7501;state=blocked:id=eu-west"), None);
        assert_eq!(parse(b"7501;state=clear:id=us-east"), None);
        // A malformed id must not fall back to the root record, where a `clear`
        // would remove everything.
        assert_eq!(parse(b"7501;state=clear:id=a b"), None);
        assert_eq!(parse(b"7501;state=working:id="), None);
    }

    #[test]
    fn a_report_that_breaks_a_limit_or_carries_bad_text_is_discarded_whole() {
        let engine = base64::engine::general_purpose::STANDARD;
        let msg = |text: &[u8]| format!("7501;state=working:msg={}", engine.encode(text));

        assert_eq!(
            parse(msg(b"Installing updates").as_bytes()),
            reported(ProgramStatus::Working)
        );
        // 2048 decoded bytes is the limit, and it is 2732 encoded.
        assert_eq!(
            parse(msg(&[b'a'; 2048]).as_bytes()),
            reported(ProgramStatus::Working)
        );
        assert_eq!(parse(msg(&[b'a'; 2049]).as_bytes()), None);
        // Control characters, the C1 range included, and text that is not UTF-8.
        assert_eq!(parse(msg(b"two\nlines").as_bytes()), None);
        assert_eq!(parse(msg(b"tab\there").as_bytes()), None);
        assert_eq!(parse(msg("c1\u{85}".as_bytes()).as_bytes()), None);
        assert_eq!(parse(msg(b"\xff\xfe").as_bytes()), None);
        // Base64 that does not decode.
        assert_eq!(parse(b"7501;state=working:msg=a"), None);

        let title = |n: usize| format!("7501;state=done:title={}", engine.encode(vec![b't'; n]));
        assert_eq!(parse(title(192).as_bytes()), reported(ProgramStatus::Done));
        assert_eq!(parse(title(193).as_bytes()), None);

        // A key over 16 bytes, an app over 32, and a value over its limit that a
        // later pair replaces: "Check every pair".
        assert_eq!(parse(b"7501;state=idle:abcdefghijklmnopq=1"), None);
        assert_eq!(
            parse(b"7501;state=idle:abcdefghijklmnop=1"),
            reported(ProgramStatus::Idle)
        );
        let app = |n: usize| format!("7501;state=idle:app={}", "a".repeat(n));
        assert_eq!(parse(app(32).as_bytes()), reported(ProgramStatus::Idle));
        assert_eq!(parse(app(33).as_bytes()), None);
        assert_eq!(parse(format!("{}:app=ok", app(33)).as_bytes()), None);

        // The whole sequence, at this build's bound on the body.
        let padded = |len: usize| {
            let head = "7501;state=idle";
            let mut body = String::from(head);
            while body.len() < "7501;".len() + len {
                let room = "7501;".len() + len - body.len();
                // Unknown keys with values short enough to break no other limit.
                body.push_str(&format!(
                    ":k={}",
                    "v".repeat(room.saturating_sub(3).min(900))
                ));
            }
            body.truncate("7501;".len() + len);
            body
        };
        assert_eq!(
            parse(padded(PROGRAM_STATUS_MAX_BODY).as_bytes()),
            reported(ProgramStatus::Idle)
        );
        assert_eq!(parse(padded(PROGRAM_STATUS_MAX_BODY + 1).as_bytes()), None);
    }

    #[test]
    fn no_payload_produces_a_state_the_payload_did_not_spell() {
        // SC-002 over near-misses of every spelling: each is refused, or is
        // exactly a state whose spelling it is.
        let spelled = |candidate: &str| {
            EVERY_STATUS
                .iter()
                .find(|(spelling, _)| *spelling == candidate)
                .map(|(_, status)| *status)
        };
        let mut candidates: Vec<String> = Vec::new();
        for (spelling, _) in EVERY_STATUS.iter().chain(&[("clear", ProgramStatus::Idle)]) {
            candidates.push(spelling.to_string());
            candidates.push(spelling.to_uppercase());
            candidates.push(format!("{spelling}{spelling}"));
            candidates.push(format!("{spelling}s"));
            candidates.push(format!("x{spelling}"));
            for cut in 0..spelling.len() {
                candidates.push(spelling[..cut].to_string());
                let mut changed = spelling.as_bytes().to_vec();
                changed[cut] = changed[cut].wrapping_add(1);
                candidates.push(String::from_utf8(changed).expect("ascii stays ascii"));
            }
        }
        for candidate in candidates {
            let got = parse(format!("7501;state={candidate}").as_bytes());
            match spelled(&candidate) {
                Some(status) => assert_eq!(got, reported(status), "{candidate}"),
                None if candidate == "clear" => {
                    assert_eq!(got, Some(ShellSignal::ProgramStatus { status: None }))
                }
                None => assert_eq!(got, None, "{candidate} was read as a state"),
            }
        }
    }

    #[test]
    fn only_the_last_report_and_a_prompt_after_it_are_left_to_announce() {
        let report = |status| ShellSignal::ProgramStatus { status };
        let working = report(Some(ProgramStatus::Working));
        let blocked = report(Some(ProgramStatus::Blocked));
        let prompt = ShellSignal::PromptStart;

        assert_eq!(program_status_changes(&[]), vec![]);
        assert_eq!(
            program_status_changes(&[working.clone(), ShellSignal::PromptEnd, blocked.clone()]),
            vec![ProgramStatusChange::Reported {
                status: ProgramStatus::Blocked
            }]
        );
        assert_eq!(
            program_status_changes(&[blocked.clone(), report(None)]),
            vec![ProgramStatusChange::Withdrawn]
        );
        // A killed program never says it stopped; the prompt that follows does.
        assert_eq!(
            program_status_changes(&[blocked, prompt.clone(), prompt.clone()]),
            vec![
                ProgramStatusChange::Reported {
                    status: ProgramStatus::Blocked
                },
                ProgramStatusChange::PromptStarted
            ]
        );
        // A prompt before the report is superseded with everything else before it.
        assert_eq!(
            program_status_changes(&[prompt.clone(), working]),
            vec![ProgramStatusChange::Reported {
                status: ProgramStatus::Working
            }]
        );
        assert_eq!(
            program_status_changes(&[prompt]),
            vec![ProgramStatusChange::PromptStarted]
        );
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
