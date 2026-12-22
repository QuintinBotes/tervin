//! Recovering structure from terminal output.
//!
//! Everything here is best-effort and clearly labelled as such. The parsed
//! results drive affordances — open this file at this line, follow this port,
//! jump to this error — while the raw output remains authoritative. When a
//! pattern does not match, the correct outcome is no affordance, never a guess
//! presented as fact.

use crate::model::{ParsedDiagnostic, ParsedOutput, PathHit, TestSummary};
use regex::Regex;
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::LazyLock;
use tervin_core::events::Severity;

/// Cap on filesystem checks per Block, so parsing a huge log cannot turn into
/// thousands of stat calls on the UI's critical path.
const MAX_EXISTENCE_CHECKS: usize = 200;

/// Cap on how much output we scan for structure. Beyond this the raw text is
/// still kept in full; only the affordance extraction stops.
const MAX_PARSE_BYTES: usize = 2 * 1024 * 1024;

/// Remove ANSI escape sequences, yielding plain text suitable for parsing,
/// search indexing, and plain-text export.
///
/// Deliberately conservative: it drops escape sequences and leaves every other
/// byte alone, including UTF-8 multi-byte sequences, so CJK text and emoji
/// survive intact.
///
/// A thin wrapper over [`AnsiStrip`] rather than a second copy of the same state
/// machine. An incomplete sequence at the end of `input` is dropped, which is what
/// makes this a *whole-output* routine: a caller that has more bytes coming wants
/// [`AnsiStrip`] directly, so the state carries.
pub fn strip_ansi(input: &str) -> String {
    let mut out: Vec<u8> = Vec::with_capacity(input.len());
    AnsiStrip::new().feed(input.as_bytes(), &mut out);
    String::from_utf8_lossy(&out).to_string()
}

/// The escape-sequence state machine behind [`strip_ansi`], able to carry its state
/// from one read to the next.
///
/// A PTY read splits wherever the kernel filled the buffer, which can be in the
/// middle of a CSI sequence or between the `ESC` and the `\` that ends an OSC. A
/// one-shot function keeps that state on its stack and throws it away; anything
/// stripping a *live* stream has to keep it. This is that same machine with its state
/// in a struct, and `strip_ansi` calls it, so there is one answer in this crate to
/// "is this byte something the user sees". Two answers is how the Block preview, the
/// search index and a trigger's line numbers end up disagreeing about one output.
///
/// Emits bytes rather than text on purpose: a multi-byte character can be split
/// across reads too, so the decision about where a `String` boundary is belongs to
/// the caller, which knows where its own record boundaries are.
#[derive(Debug, Clone, Default)]
pub struct AnsiStrip {
    state: AnsiState,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
enum AnsiState {
    #[default]
    Text,
    /// `ESC` seen; the next byte says which family this is.
    Escape,
    /// Inside CSI parameters and intermediates, until a final byte 0x40..=0x7E.
    Csi,
    /// Inside a string sequence — OSC, DCS, APC, PM, SOS — until BEL or ST.
    Str,
    /// `ESC` seen inside a string sequence. Only `\` after it is the terminator.
    StrEsc,
    /// The final byte of a charset designator, such as the `B` of `ESC ( B`.
    SkipOne,
}

impl AnsiStrip {
    pub fn new() -> Self {
        Self::default()
    }

    /// Append the displayed bytes of `input` to `out`, carrying any partial
    /// sequence into the next call.
    pub fn feed(&mut self, input: &[u8], out: &mut Vec<u8>) {
        for &b in input {
            if self.step(b) {
                out.push(b);
            }
        }
    }

    /// Advance over one byte; true when it is one the user sees.
    fn step(&mut self, b: u8) -> bool {
        let mut shown = false;
        self.state = match self.state {
            AnsiState::Text => {
                if b == 0x1B {
                    AnsiState::Escape
                } else {
                    shown = true;
                    AnsiState::Text
                }
            }
            AnsiState::Escape => match b {
                b'[' => AnsiState::Csi,
                b']' | b'P' | b'_' | b'^' | b'X' => AnsiState::Str,
                b'(' | b')' | b'*' | b'+' => AnsiState::SkipOne,
                // Two-byte escapes such as `ESC =` or `ESC 7`: this byte is the
                // second one, so the sequence is already over.
                _ => AnsiState::Text,
            },
            AnsiState::Csi => {
                if (0x40..=0x7E).contains(&b) {
                    AnsiState::Text
                } else {
                    AnsiState::Csi
                }
            }
            AnsiState::Str => match b {
                0x07 => AnsiState::Text,
                0x1B => AnsiState::StrEsc,
                _ => AnsiState::Str,
            },
            // The same three arms as `Str`, because an `ESC` that is not followed
            // by `\` was part of the payload and the string continues from it —
            // including the case where it is followed by another `ESC`, which may
            // itself be the start of the real terminator.
            AnsiState::StrEsc => match b {
                b'\\' | 0x07 => AnsiState::Text,
                0x1B => AnsiState::StrEsc,
                _ => AnsiState::Str,
            },
            AnsiState::SkipOne => AnsiState::Text,
        };
        shown
    }

    /// True when the machine is part-way through a sequence and waiting for more
    /// bytes. Nothing is emitted for a sequence that never completes.
    pub fn mid_sequence(&self) -> bool {
        self.state != AnsiState::Text
    }
}

/// The graphic state (`CSI … m`) in effect after the bytes it was fed, for a page of output
/// that starts part-way through (spec 049, FR-004).
///
/// Held as parsed numbers and written back by [`SgrState::sequence`], never as the output's own
/// bytes, so what goes in front of a page can style it and can do nothing else.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct SgrState {
    /// One bit per attribute code 1 to 9, and bit 0 for double underline (21).
    attrs: u16,
    fg: Colour,
    bg: Colour,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
enum Colour {
    #[default]
    Default,
    /// The code itself: 30 to 37, 90 to 97, and the background's 40 to 47 and 100 to 107.
    Named(u8),
    Indexed(u8),
    Rgb(u8, u8, u8),
}

impl Colour {
    fn write(self, base: u8, out: &mut String) {
        match self {
            Colour::Default => {}
            Colour::Named(code) => out.push_str(&format!(";{code}")),
            Colour::Indexed(n) => out.push_str(&format!(";{base};5;{n}")),
            Colour::Rgb(r, g, b) => out.push_str(&format!(";{base};2;{r};{g};{b}")),
        }
    }
}

impl SgrState {
    /// The sequence that puts a fresh terminal in this state; empty for the default state.
    pub fn sequence(&self) -> Vec<u8> {
        if *self == Self::default() {
            return Vec::new();
        }
        let mut out = String::from("\x1b[0");
        for code in 1..=9u16 {
            if self.attrs & (1 << code) != 0 {
                out.push_str(&format!(";{code}"));
            }
        }
        if self.attrs & 1 != 0 {
            out.push_str(";21");
        }
        self.fg.write(38, &mut out);
        self.bg.write(48, &mut out);
        out.push('m');
        out.into_bytes()
    }

    /// Apply the parameters of one `CSI … m`. Anything else, a private marker or an
    /// intermediate byte included, is not a graphic rendition and changes nothing.
    fn apply(&mut self, params: &[u8]) {
        if !params
            .iter()
            .all(|b| b.is_ascii_digit() || matches!(b, b';' | b':'))
        {
            return;
        }
        // Each `;` field with its `:` sub-parameters; an empty one is `None`.
        let fields: Vec<Vec<Option<u32>>> = params
            .split(|&b| b == b';')
            .map(|field| {
                field
                    .split(|&b| b == b':')
                    .map(|n| std::str::from_utf8(n).ok()?.parse().ok())
                    .collect()
            })
            .collect();
        let mut i = 0;
        while i < fields.len() {
            let field = &fields[i];
            i += 1;
            let code = field[0].unwrap_or(0);
            match code {
                0 => *self = Self::default(),
                // `4:0` is no underline; the other styles are drawn as one.
                4 if field.get(1) == Some(&Some(0)) => self.attrs &= !(1 | 1 << 4),
                1..=9 => self.attrs |= 1 << code,
                21 => self.attrs |= 1,
                22 => self.attrs &= !(1 << 1 | 1 << 2),
                24 => self.attrs &= !(1 | 1 << 4),
                25 => self.attrs &= !(1 << 5 | 1 << 6),
                23 | 27 | 28 | 29 => self.attrs &= !(1 << (code - 20)),
                30..=37 | 90..=97 => self.fg = Colour::Named(code as u8),
                39 => self.fg = Colour::Default,
                40..=47 | 100..=107 => self.bg = Colour::Named(code as u8),
                49 => self.bg = Colour::Default,
                38 | 48 | 58 => {
                    // `38:2:<space>:r:g:b` and `38:5:n` in one field, or `38;2;r;g;b` and
                    // `38;5;n` across the fields after it.
                    let args: Vec<u32> = if field.len() > 1 {
                        let mut subs: Vec<u32> =
                            field[1..].iter().map(|n| n.unwrap_or(0)).collect();
                        if subs[0] == 2 && subs.len() > 4 {
                            subs.remove(1);
                        }
                        subs
                    } else {
                        let kind = fields.get(i).and_then(|f| f[0]).unwrap_or(0);
                        let take = match kind {
                            2 => 4,
                            5 => 2,
                            _ => 1,
                        };
                        let rest = fields[i..].iter().take(take);
                        let args = rest.map(|f| f[0].unwrap_or(0)).collect();
                        i += take;
                        args
                    };
                    let byte = |at: usize| args.get(at).map(|&n| n.min(255) as u8);
                    let colour = match (args.first(), byte(1), byte(2), byte(3)) {
                        (Some(5), Some(n), ..) => Colour::Indexed(n),
                        (Some(2), Some(r), Some(g), Some(b)) => Colour::Rgb(r, g, b),
                        _ => continue,
                    };
                    match code {
                        38 => self.fg = colour,
                        48 => self.bg = colour,
                        // An underline's own colour, which a card does not carry.
                        _ => {}
                    }
                }
                _ => {}
            }
        }
    }
}

/// The longest run of SGR parameters read. The widest real one, every attribute and two
/// truecolours, is under 60 bytes; past this it is not a rendition anybody wrote.
const MAX_SGR_PARAMS: usize = 256;

/// The longest OSC string output may carry and still be drawn from the store: a hyperlink's
/// target or a title, and not an inline image. It also keeps every sequence far inside one line.
const MAX_OSC: usize = 4096;

/// Reads output for its lines and its graphic state, on the one escape machine this crate has,
/// and for whether it can be drawn anywhere but in the pane it ran in.
#[derive(Debug, Clone, Default)]
pub(crate) struct OutputScan {
    strip: AnsiStrip,
    params: Vec<u8>,
    osc: usize,
    last: u8,
    pane_only: bool,
    pub(crate) sgr: SgrState,
    /// Newlines seen outside escape sequences: the lines above the next byte.
    pub(crate) lines: u64,
}

impl OutputScan {
    /// Advance over one byte; true when it ended a line.
    pub(crate) fn step(&mut self, b: u8) -> bool {
        let was = self.strip.state;
        let shown = self.strip.step(b);
        // A list of what is known to stay on its own line, and not of what is known to leave it:
        // `AnsiStrip` is a stripper and calls some sequences over before a terminal does, which
        // costs a page boundary only if one of those is ever paged.
        let known = match was {
            AnsiState::Text => !matches!(b, 0x0B | 0x0C | 0x0E | 0x18 | 0x1A),
            AnsiState::Escape => matches!(b, b'[' | b']' | b'(' | b'=' | b'>'),
            AnsiState::SkipOne => b == b'B',
            AnsiState::Csi if (0x40..=0x7E).contains(&b) => self.stays_on_its_line(b),
            AnsiState::Csi => b >= 0x20 && self.params.len() < MAX_SGR_PARAMS,
            AnsiState::Str => !matches!(b, 0x18 | 0x1A) && self.osc < MAX_OSC,
            AnsiState::StrEsc => b == b'\\',
        };
        // A C1 control written as UTF-8 (`C2 9B` is a CSI) is one to a terminal and is text here.
        let c1 = self.last == 0xC2 && (0x80..=0x9F).contains(&b);
        self.pane_only |= !known || c1;
        self.last = b;
        match (was, self.strip.state) {
            (AnsiState::Escape, AnsiState::Csi) => self.params.clear(),
            (AnsiState::Escape, AnsiState::Str) => self.osc = 0,
            (AnsiState::Str, AnsiState::Str) => self.osc += 1,
            (AnsiState::Csi, AnsiState::Csi) if self.params.len() < MAX_SGR_PARAMS => {
                self.params.push(b)
            }
            (AnsiState::Csi, AnsiState::Text) if b == b'm' => {
                let params = std::mem::take(&mut self.params);
                self.sgr.apply(&params);
            }
            _ => {}
        }
        let ended = shown && b == b'\n';
        self.lines += u64::from(ended);
        ended
    }

    /// Colour, erasing in a line, moving along one, and the two modes a progress line and a
    /// line editor set that draw nothing: a hidden cursor and bracketed paste.
    fn stays_on_its_line(&self, last: u8) -> bool {
        match last {
            b'm' | b'K' | b'C' | b'D' | b'G' => self
                .params
                .iter()
                .all(|b| b.is_ascii_digit() || matches!(b, b';' | b':')),
            b'h' | b'l' => matches!(self.params.as_slice(), b"?25" | b"?2004"),
            _ => false,
        }
    }

    /// Whether only the pane that ran this could draw it: it moved off its line, changed how
    /// later text is read, or stopped part-way through a sequence.
    pub(crate) fn pane_only(&self) -> bool {
        self.pane_only || self.strip.mid_sequence()
    }
}

// Every pattern below is a literal, so `Regex::new` cannot fail on anything a user
// can type; the only way to reach one of these `unwrap`s is to mistype one of these
// strings. It is still worth stating, because a `LazyLock` runs its initialiser at
// first *use* rather than at startup: a bad pattern would surface on whichever thread
// happened to parse a Block's output, and `panic = "abort"` would take the window with
// it. `every_output_pattern_compiles` forces all of them, so the claim is observed
// rather than asserted.
#[allow(clippy::unwrap_used, reason = "literal pattern; see the note above")]
static RE_URL: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"https?://[^\s"'<>)\]}\\]+"#).unwrap());

/// `path:line[:col]` — the form most toolchains and editors agree on.
#[allow(clippy::unwrap_used, reason = "literal pattern; see the note above")]
static RE_PATH_LOC: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?P<path>(?:[A-Za-z]:)?[~.]?[\w./\-+@]*[\w\-+]\.[A-Za-z][\w]*):(?P<line>\d{1,7})(?::(?P<col>\d{1,7}))?")
        .unwrap()
});

/// A bare path with a directory separator, anchored so prose is not mistaken for
/// a filename.
#[allow(clippy::unwrap_used, reason = "literal pattern; see the note above")]
static RE_BARE_PATH: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(?:^|[\s'"(\[])(?P<path>(?:\./|\.\./|/|~/)[\w./\-+@]*[\w\-+/])"#).unwrap()
});

#[allow(clippy::unwrap_used, reason = "literal pattern; see the note above")]
static RE_HOST_PORT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|::1):(?P<port>\d{2,5})").unwrap()
});

#[allow(clippy::unwrap_used, reason = "literal pattern; see the note above")]
static RE_PORT_WORD: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\bport\s+:?(?P<port>\d{2,5})\b").unwrap());

/// rustc / cargo: `error[E0433]: message` and `warning: message`.
#[allow(clippy::unwrap_used, reason = "literal pattern; see the note above")]
static RE_RUSTC: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?m)^(?P<sev>error|warning)(?:\[(?P<code>E\d+)\])?(?:\([^)]*\))?: (?P<msg>.+)$")
        .unwrap()
});

/// rustc's location line: `  --> src/main.rs:10:5`.
#[allow(clippy::unwrap_used, reason = "literal pattern; see the note above")]
static RE_RUSTC_LOC: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?m)^\s*-->\s*(?P<path>[^\s:]+):(?P<line>\d+):(?P<col>\d+)").unwrap()
});

/// TypeScript: `src/a.ts(12,3): error TS2304: message`.
#[allow(clippy::unwrap_used, reason = "literal pattern; see the note above")]
static RE_TSC: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?m)^(?P<path>[^\s(]+)\((?P<line>\d+),(?P<col>\d+)\):\s*(?P<sev>error|warning)\s+(?P<code>TS\d+):\s*(?P<msg>.+)$")
        .unwrap()
});

/// clang / gcc / eslint: `path:line:col: error: message`.
#[allow(clippy::unwrap_used, reason = "literal pattern; see the note above")]
static RE_GCC: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?m)^\s*(?P<path>[^\s:]+):(?P<line>\d+):(?P<col>\d+):\s*(?P<sev>error|warning|note):\s*(?P<msg>.+)$")
        .unwrap()
});

/// Python tracebacks.
#[allow(clippy::unwrap_used, reason = "literal pattern; see the note above")]
static RE_PY_TRACE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"(?m)^\s*File "(?P<path>[^"]+)", line (?P<line>\d+)"#).unwrap());

/// `test result: ok. 17 passed; 0 failed; 0 ignored` (cargo).
#[allow(clippy::unwrap_used, reason = "literal pattern; see the note above")]
static RE_CARGO_TESTS: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"test result:\s*(?P<outcome>\w+)\.\s*(?P<passed>\d+) passed;\s*(?P<failed>\d+) failed;\s*(?P<ignored>\d+) ignored")
        .unwrap()
});

/// `Tests:  1 failed, 2 passed, 3 total` (jest / vitest).
#[allow(clippy::unwrap_used, reason = "literal pattern; see the note above")]
static RE_JEST_TESTS: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)tests:\s*(?:(?P<failed>\d+) failed,\s*)?(?:(?P<skipped>\d+) skipped,\s*)?(?P<passed>\d+) passed")
        .unwrap()
});

/// `=== 3 passed, 1 failed in 0.42s ===` (pytest).
#[allow(clippy::unwrap_used, reason = "literal pattern; see the note above")]
static RE_PYTEST: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?P<passed>\d+) passed(?:,\s*(?P<failed>\d+) failed)?(?:,\s*(?P<skipped>\d+) skipped)?",
    )
    .unwrap()
});

/// Extract structure from a Block's output.
///
/// `cwd` is used to resolve relative paths for existence checks; nothing is read,
/// only stat'ed, and only up to [`MAX_EXISTENCE_CHECKS`] times.
pub fn extract(raw_output: &str, cwd: &str) -> ParsedOutput {
    let text = strip_ansi(raw_output);
    let scan: &str = if text.len() > MAX_PARSE_BYTES {
        // Cut on a char boundary so we never slice a multi-byte sequence.
        let mut end = MAX_PARSE_BYTES;
        while end > 0 && !text.is_char_boundary(end) {
            end -= 1;
        }
        &text[..end]
    } else {
        &text
    };

    let mut parsed = ParsedOutput::default();
    let mut seen_paths: BTreeSet<(String, Option<u32>)> = BTreeSet::new();
    let mut checks = 0usize;

    let mut push_path = |parsed: &mut ParsedOutput,
                         path: &str,
                         line: Option<u32>,
                         column: Option<u32>,
                         checks: &mut usize| {
        let path = path.trim_end_matches([':', ',', '.', ')', ']', '"', '\'']);
        if path.is_empty() || path.len() > 512 {
            return;
        }
        let key = (path.to_string(), line);
        if !seen_paths.insert(key) {
            return;
        }
        let exists = if *checks < MAX_EXISTENCE_CHECKS {
            *checks += 1;
            resolve(path, cwd).map(|p| p.exists()).unwrap_or(false)
        } else {
            false
        };
        parsed.paths.push(PathHit {
            path: path.to_string(),
            line,
            column,
            exists,
        });
    };

    // URLs.
    let mut seen_urls = BTreeSet::new();
    for m in RE_URL.find_iter(scan) {
        let url = m.as_str().trim_end_matches(['.', ',', ')', ']', '"', '\'']);
        if seen_urls.insert(url.to_string()) {
            parsed.urls.push(url.to_string());
        }
    }

    // Ports, both `host:port` and prose like "listening on port 3000".
    let mut seen_ports = BTreeSet::new();
    for caps in RE_HOST_PORT
        .captures_iter(scan)
        .chain(RE_PORT_WORD.captures_iter(scan))
    {
        if let Some(port) = caps
            .name("port")
            .and_then(|m| m.as_str().parse::<u16>().ok())
        {
            if port > 0 && seen_ports.insert(port) {
                parsed.ports.push(port);
            }
        }
    }

    // Structured diagnostics, most specific patterns first.
    for caps in RE_TSC.captures_iter(scan) {
        let severity = severity_from(&caps["sev"]);
        parsed.diagnostics.push(ParsedDiagnostic {
            severity,
            message: format!("{} {}", &caps["code"], &caps["msg"]),
            path: Some(caps["path"].to_string()),
            line: caps["line"].parse().ok(),
            column: caps["col"].parse().ok(),
            source: Some("tsc".to_string()),
        });
        push_path(
            &mut parsed,
            &caps["path"],
            caps["line"].parse().ok(),
            caps["col"].parse().ok(),
            &mut checks,
        );
    }

    for caps in RE_GCC.captures_iter(scan) {
        let severity = severity_from(&caps["sev"]);
        parsed.diagnostics.push(ParsedDiagnostic {
            severity,
            message: caps["msg"].to_string(),
            path: Some(caps["path"].to_string()),
            line: caps["line"].parse().ok(),
            column: caps["col"].parse().ok(),
            source: None,
        });
    }

    // rustc reports the message and the location on separate lines; pair each
    // message with the next location that follows it.
    let rustc_locs: Vec<(usize, &str, u32, u32)> = RE_RUSTC_LOC
        .captures_iter(scan)
        .filter_map(|c| {
            let m = c.get(0)?;
            Some((
                m.start(),
                c.name("path")?.as_str(),
                c.name("line")?.as_str().parse().ok()?,
                c.name("col")?.as_str().parse().ok()?,
            ))
        })
        .collect();

    for caps in RE_RUSTC.captures_iter(scan) {
        // Group 0 is the whole match, and `captures_iter` only yields a `Captures`
        // when the pattern matched, so group 0 always participated. A named group
        // could be absent; this one cannot.
        #[allow(
            clippy::unwrap_used,
            reason = "group 0 is the match that produced `caps`"
        )]
        let whole = caps.get(0).unwrap();
        let severity = severity_from(&caps["sev"]);
        let loc = rustc_locs.iter().find(|(pos, ..)| *pos > whole.start());
        let message = match caps.name("code") {
            Some(code) => format!("[{}] {}", code.as_str(), &caps["msg"]),
            None => caps["msg"].to_string(),
        };
        parsed.diagnostics.push(ParsedDiagnostic {
            severity,
            message,
            path: loc.map(|(_, p, ..)| p.to_string()),
            line: loc.map(|(_, _, l, _)| *l),
            column: loc.map(|(.., c)| *c),
            source: Some("rustc".to_string()),
        });
    }

    for caps in RE_PY_TRACE.captures_iter(scan) {
        push_path(
            &mut parsed,
            &caps["path"],
            caps["line"].parse().ok(),
            None,
            &mut checks,
        );
    }

    // Paths with locations, then bare paths.
    for caps in RE_PATH_LOC.captures_iter(scan) {
        push_path(
            &mut parsed,
            &caps["path"],
            caps.name("line").and_then(|m| m.as_str().parse().ok()),
            caps.name("col").and_then(|m| m.as_str().parse().ok()),
            &mut checks,
        );
    }
    for caps in RE_BARE_PATH.captures_iter(scan) {
        push_path(&mut parsed, &caps["path"], None, None, &mut checks);
    }

    parsed.tests = extract_tests(scan);

    parsed.error_count = parsed
        .diagnostics
        .iter()
        .filter(|d| d.severity == Severity::Error)
        .count() as u32;
    parsed.warning_count = parsed
        .diagnostics
        .iter()
        .filter(|d| d.severity == Severity::Warning)
        .count() as u32;

    parsed
}

fn severity_from(s: &str) -> Severity {
    match s.to_ascii_lowercase().as_str() {
        "error" => Severity::Error,
        "warning" => Severity::Warning,
        "note" => Severity::Info,
        _ => Severity::Info,
    }
}

/// Resolve a possibly relative or `~`-prefixed path against a working directory.
fn resolve(path: &str, cwd: &str) -> Option<PathBuf> {
    if let Some(rest) = path.strip_prefix("~/") {
        return dirs_home().map(|h| h.join(rest));
    }
    let p = Path::new(path);
    if p.is_absolute() {
        Some(p.to_path_buf())
    } else {
        Some(Path::new(cwd).join(p))
    }
}

fn dirs_home() -> Option<PathBuf> {
    std::env::var_os("HOME").map(PathBuf::from)
}

/// Recognise a test-runner summary line.
fn extract_tests(text: &str) -> Option<TestSummary> {
    // cargo prints one summary per test target; sum them so a workspace run
    // reports its true total rather than only the last target's.
    let mut cargo: Option<TestSummary> = None;
    for caps in RE_CARGO_TESTS.captures_iter(text) {
        let entry = cargo.get_or_insert(TestSummary {
            runner: "cargo".to_string(),
            passed: 0,
            failed: 0,
            skipped: 0,
        });
        entry.passed += caps["passed"].parse::<u32>().unwrap_or(0);
        entry.failed += caps["failed"].parse::<u32>().unwrap_or(0);
        entry.skipped += caps["ignored"].parse::<u32>().unwrap_or(0);
    }
    if cargo.is_some() {
        return cargo;
    }

    if let Some(caps) = RE_JEST_TESTS.captures(text) {
        return Some(TestSummary {
            runner: "jest".to_string(),
            passed: caps
                .name("passed")
                .and_then(|m| m.as_str().parse().ok())
                .unwrap_or(0),
            failed: caps
                .name("failed")
                .and_then(|m| m.as_str().parse().ok())
                .unwrap_or(0),
            skipped: caps
                .name("skipped")
                .and_then(|m| m.as_str().parse().ok())
                .unwrap_or(0),
        });
    }

    // pytest's summary lives inside a `===` banner; requiring that avoids
    // matching the words "3 passed" in arbitrary prose.
    if text.contains("passed")
        && text
            .lines()
            .any(|l| l.starts_with("===") || l.contains("= "))
    {
        if let Some(caps) = RE_PYTEST.captures(text) {
            return Some(TestSummary {
                runner: "pytest".to_string(),
                passed: caps
                    .name("passed")
                    .and_then(|m| m.as_str().parse().ok())
                    .unwrap_or(0),
                failed: caps
                    .name("failed")
                    .and_then(|m| m.as_str().parse().ok())
                    .unwrap_or(0),
                skipped: caps
                    .name("skipped")
                    .and_then(|m| m.as_str().parse().ok())
                    .unwrap_or(0),
            });
        }
    }

    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_colour_but_keeps_text() {
        assert_eq!(strip_ansi("\x1b[1;31merror\x1b[0m: bad"), "error: bad");
    }

    #[test]
    fn strips_osc_sequences_including_shell_marks() {
        assert_eq!(strip_ansi("\x1b]133;A\x07$ ls\x1b]133;C\x07"), "$ ls");
    }

    #[test]
    fn an_escape_sequence_split_across_feeds_is_still_stripped() {
        // What `strip_ansi` cannot do and the state machine behind it can. A PTY read
        // ends wherever the kernel filled the buffer, so the second half of a CSI
        // arriving as fresh text is not a hypothetical — it is the marker-splitting
        // bug `terminal-core` already carries a comment about, one crate up.
        let raw = "\x1b[1;31merror\x1b[0m: bad\x1b]0;title\x07 end";
        let whole = strip_ansi(raw);
        assert_eq!(whole, "error: bad end");

        // Split as bytes rather than as text, because a read boundary is a byte
        // boundary and does not respect characters either.
        let bytes = raw.as_bytes();
        for cut in 1..bytes.len() {
            let mut strip = AnsiStrip::new();
            let mut out = Vec::new();
            strip.feed(&bytes[..cut], &mut out);
            strip.feed(&bytes[cut..], &mut out);
            assert_eq!(String::from_utf8_lossy(&out), whole, "split at {cut}");
        }
    }

    #[test]
    fn an_incomplete_sequence_at_the_end_leaves_the_machine_waiting() {
        // The distinction between the two entry points: `strip_ansi` has all the
        // bytes, so a half-finished sequence at the end is simply dropped. A stream
        // has more coming, and the machine has to say it is still inside one rather
        // than start emitting parameters as text.
        let mut strip = AnsiStrip::new();
        let mut out = Vec::new();
        strip.feed(b"text\x1b[1;3", &mut out);
        assert_eq!(String::from_utf8_lossy(&out), "text");
        assert!(strip.mid_sequence());
        strip.feed(b"1mmore", &mut out);
        assert_eq!(String::from_utf8_lossy(&out), "textmore");
        assert!(!strip.mid_sequence());
    }

    #[test]
    fn an_escape_inside_an_osc_payload_does_not_end_it_early() {
        // Only `ESC \` or BEL terminates a string sequence. Treating any ESC as the
        // terminator would spill the rest of a title into the text.
        assert_eq!(strip_ansi("\x1b]0;a\x1bb\x1b\\kept"), "kept");
        assert_eq!(strip_ansi("\x1b]0;a\x1b\x1b\\kept"), "kept");
        assert_eq!(strip_ansi("\x1b]0;a\x1b\x07kept"), "kept");
    }

    #[test]
    fn preserves_multibyte_text() {
        // Terminal correctness includes not mangling CJK or emoji on the way to
        // the search index.
        let input = "\x1b[32m日本語テスト 🚀\x1b[0m";
        assert_eq!(strip_ansi(input), "日本語テスト 🚀");
    }

    #[test]
    fn finds_rust_diagnostics_with_locations() {
        let out = "error[E0433]: failed to resolve\n  --> src/main.rs:10:5\n   |\nwarning: unused import\n  --> src/lib.rs:2:1\n";
        let p = extract(out, "/tmp");
        assert_eq!(p.error_count, 1);
        assert_eq!(p.warning_count, 1);
        let err = p
            .diagnostics
            .iter()
            .find(|d| d.severity == Severity::Error)
            .unwrap();
        assert!(err.message.contains("E0433"));
        assert_eq!(err.path.as_deref(), Some("src/main.rs"));
        assert_eq!(err.line, Some(10));
    }

    #[test]
    fn finds_typescript_diagnostics() {
        let out = "src/app.ts(12,3): error TS2304: Cannot find name 'foo'.";
        let p = extract(out, "/tmp");
        assert_eq!(p.error_count, 1);
        let d = &p.diagnostics[0];
        assert_eq!(d.source.as_deref(), Some("tsc"));
        assert_eq!(d.line, Some(12));
        assert_eq!(d.column, Some(3));
    }

    #[test]
    fn finds_urls_and_trims_trailing_punctuation() {
        let p = extract(
            "see https://example.com/a/b. also (http://localhost:5173)",
            "/tmp",
        );
        assert!(p.urls.contains(&"https://example.com/a/b".to_string()));
        assert!(p.urls.contains(&"http://localhost:5173".to_string()));
    }

    #[test]
    fn finds_ports_from_addresses_and_prose() {
        let p = extract(
            "Server listening on port 8080\nready at http://127.0.0.1:5173/",
            "/tmp",
        );
        assert!(p.ports.contains(&8080));
        assert!(p.ports.contains(&5173));
    }

    #[test]
    fn sums_cargo_test_summaries_across_targets() {
        // A workspace run prints one line per target; reporting only the last
        // would understate the result.
        let out = "test result: ok. 17 passed; 0 failed; 0 ignored\n\
                   test result: FAILED. 3 passed; 2 failed; 1 ignored\n";
        let t = extract(out, "/tmp").tests.unwrap();
        assert_eq!(t.runner, "cargo");
        assert_eq!(t.passed, 20);
        assert_eq!(t.failed, 2);
        assert_eq!(t.skipped, 1);
    }

    #[test]
    fn finds_jest_summary() {
        let t = extract(
            "Tests:       1 failed, 2 skipped, 9 passed, 12 total",
            "/tmp",
        )
        .tests
        .unwrap();
        assert_eq!(t.failed, 1);
        assert_eq!(t.skipped, 2);
        assert_eq!(t.passed, 9);
    }

    #[test]
    fn does_not_invent_a_test_summary_from_prose() {
        // "passed" in ordinary output must not fabricate a test result.
        assert!(extract("the deadline passed without incident", "/tmp")
            .tests
            .is_none());
    }

    #[test]
    fn marks_paths_that_actually_exist() {
        // Existence is checked so the UI only offers to open real files.
        let dir = std::env::temp_dir();
        let name = format!("tervin-parse-{}.txt", std::process::id());
        let file = dir.join(&name);
        std::fs::write(&file, b"x").unwrap();

        let out = format!("wrote ./{name} and ./definitely-missing-{name}");
        let p = extract(&out, dir.to_str().unwrap());

        let found = p.paths.iter().find(|h| h.path.ends_with(&name) && h.exists);
        assert!(
            found.is_some(),
            "existing file was not marked: {:?}",
            p.paths
        );
        assert!(p
            .paths
            .iter()
            .any(|h| h.path.contains("definitely-missing") && !h.exists));

        std::fs::remove_file(&file).ok();
    }

    #[test]
    fn every_output_pattern_compiles() {
        // Each pattern is built by a `LazyLock`, which runs at first use rather than
        // at startup, so a mistyped literal would not show up until some thread parsed
        // output that reached it — and under `panic = "abort"` that ends the process,
        // not the parse. Forcing every one here is what turns "these cannot fail" from
        // an assertion into an observation. `is_match` is called so the pattern is
        // actually executed, not merely constructed.
        let patterns = [
            ("RE_URL", &RE_URL),
            ("RE_PATH_LOC", &RE_PATH_LOC),
            ("RE_BARE_PATH", &RE_BARE_PATH),
            ("RE_HOST_PORT", &RE_HOST_PORT),
            ("RE_PORT_WORD", &RE_PORT_WORD),
            ("RE_RUSTC", &RE_RUSTC),
            ("RE_RUSTC_LOC", &RE_RUSTC_LOC),
            ("RE_TSC", &RE_TSC),
            ("RE_GCC", &RE_GCC),
            ("RE_PY_TRACE", &RE_PY_TRACE),
            ("RE_CARGO_TESTS", &RE_CARGO_TESTS),
            ("RE_JEST_TESTS", &RE_JEST_TESTS),
            ("RE_PYTEST", &RE_PYTEST),
        ];
        for (name, re) in patterns {
            let _ = re.is_match("probe");
            assert!(
                !re.as_str().is_empty(),
                "{name} compiled to an empty pattern"
            );
        }

        // A pattern added to the module and not to the list above would leave an
        // `unwrap` that nothing forces, which is the failure this test exists to stop.
        let declared = include_str!("parse.rs")
            .lines()
            .filter(|l| l.starts_with("static RE_"))
            .count();
        assert_eq!(
            declared,
            patterns.len(),
            "the module declares {declared} patterns but only {} are forced here",
            patterns.len()
        );
    }

    #[test]
    fn handles_output_larger_than_the_parse_cap() {
        // Parsing stops, but must not panic or slice a char boundary.
        let mut big = "x".repeat(MAX_PARSE_BYTES + 10);
        big.push_str("日本語");
        let p = extract(&big, "/tmp");
        assert_eq!(p.error_count, 0);
    }

    fn state_after(bytes: &str) -> String {
        let mut scan = OutputScan::default();
        for b in bytes.bytes() {
            scan.step(b);
        }
        String::from_utf8(scan.sgr.sequence()).unwrap()
    }

    #[test]
    fn the_graphic_state_is_what_is_in_effect_and_not_what_was_written() {
        assert_eq!(state_after("plain"), "");
        assert_eq!(state_after("\x1b[32mgreen"), "\x1b[0;32m");
        assert_eq!(state_after("\x1b[1;31mx\x1b[0m"), "");
        assert_eq!(state_after("\x1b[1;4;31mx\x1b[22;39m"), "\x1b[0;4m");
        assert_eq!(state_after("\x1b[38;5;208;1mx"), "\x1b[0;1;38;5;208m");
        assert_eq!(
            state_after("\x1b[38;2;1;2;3;48;5;9mx"),
            "\x1b[0;38;2;1;2;3;48;5;9m"
        );
        // The colon form, with and without its colour-space field.
        assert_eq!(state_after("\x1b[38:2::1:2:3m"), "\x1b[0;38;2;1;2;3m");
        assert_eq!(state_after("\x1b[38:2:1:2:3m"), "\x1b[0;38;2;1;2;3m");
        assert_eq!(state_after("\x1b[4:3mx\x1b[4:0m"), "");
        // An underline's colour takes its arguments with it rather than reading them as codes.
        assert_eq!(state_after("\x1b[58;5;1;3m"), "\x1b[0;3m");
        // `CSI > 4 ; 2 m` sets a keyboard mode and `CSI ? 4 m` asks for one: neither is SGR.
        assert_eq!(state_after("\x1b[>4;2m\x1b[?4m"), "");
    }

    #[test]
    fn the_sgr_prefix_never_carries_cursor_movement_or_osc() {
        let hostile =
            "\x1b[2J\x1b[H\x1b]0;title\x07\x1b]52;c;aGk=\x1b\\\x1b[31;999;1m\x1b[5A\x1b[?1049h\
                       \x1b[99999999999999999999m\x1b[38;5;70000m\x1bP1$r\x1b\\\x1b[4";
        let prefix = state_after(hostile);
        let inner = prefix
            .strip_prefix("\x1b[")
            .and_then(|p| p.strip_suffix('m'))
            .unwrap();
        assert!(
            inner.bytes().all(|b| b.is_ascii_digit() || b == b';'),
            "{prefix:?}"
        );
    }

    #[test]
    fn output_is_drawn_anywhere_only_when_all_of_it_stays_on_its_own_lines() {
        let pane_only = |text: &str| {
            let mut scan = OutputScan::default();
            text.bytes().for_each(|b| {
                scan.step(b);
            });
            scan.pane_only()
        };
        for plain in [
            "caf\u{e9} \u{6f22}\u{a0}\tx\x08y\x07\r\n",
            "\x1b[1;38:2::1:2:3mred\x1b(B\x1b[m",
            "10%\r\x1b[K\x1b[?25l20%\x1b[3D\x1b[2C\x1b[1G30%\x1b[?25h",
            "\x1b]8;;https://a.test\x1b\\link\x1b]8;;\x07",
        ] {
            assert!(!pane_only(plain), "{plain:?}");
        }
        let image = format!("\x1b]1337;File=:{}\x07", "A".repeat(5_000));
        for placed in [
            "\x1b[2J",
            "\x1b[1A",
            "\x1b[!p",
            "\x1b7",
            "\x1b8",
            "\x1bc",
            "\x1b#8",
            "\x1b(0",
            "\x1bPq\x07AAA\x1b\\",
            "\x1b[?1049h",
            "\x1b[>4;2m",
            "\x1b[3\n1m",
            "\u{9b}2J",
            "\x0b",
            "\x1b[3",
            "\x1b]0;never ended",
            image.as_str(),
        ] {
            assert!(pane_only(placed), "{placed:?}");
        }
    }
}
