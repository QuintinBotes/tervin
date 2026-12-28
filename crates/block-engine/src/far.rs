//! A shell inside this pane's own: at the far end of `ssh`, in a container, or a second one here
//! (#994).
//!
//! Tervin can set one up with a line the person is shown and sends. This says whether that
//! shell's prompt is waiting for a line, and reads the marks it prints afterwards.
//!
//! **What a far mark says is that machine's word, whole.** It carries the token of the offer that
//! was sent, which that machine knows, so the token keeps other output from being read as a mark
//! and proves nothing. A Block made from one is therefore never one of this machine's:
//! [`host_name`] gives it a host no machine can have, and the builder gives it no directory, no
//! project and no parsed output. `specs/remote-setup-994/plan.md` has the rest.

use crate::model::Block;
use crate::nested::{NestedEnvironment, NestedKind};
use crate::parse;
use serde::Serialize;
use std::time::{Duration, Instant};

/// How long a shell has to have printed nothing before its prompt is taken to be waiting. A
/// prompt arrives in one or two writes; this is longer than the gap between two of them on a slow
/// link, and shorter than it takes to find the button.
const QUIET: Duration = Duration::from_millis(300);

/// The most of the last line, and of one typed line, that is kept to be looked at.
const KEPT: usize = 8 * 1024;

/// The key the set-up line binds: it asks the shell what completes the line at its prompt (#1033).
/// Beside `tervin.zsh`'s own, which end in 3 to 5, so that a shell with both has each.
pub const ASK_KEY: &[u8] = b"\x1b[7376~";

/// The most names read out of one answer, and the most bytes of them. The line has the shell stop
/// at one more of each: `set_up.rs`. A menu longer than this is not read.
const MOST_OFFERS: usize = 200;
const MOST_OFFERED: usize = 9000;

/// Why a shell inside a pane is not sent the line that sets it up, or the key that asks it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FarRefusal {
    /// No shell Tervin recognises is inside this pane, or it is one of another kind or name than
    /// those the line was tried in.
    NotOffered,
    AlreadySetUp,
    FullScreen,
    /// No line editor has said it is reading since the last Return.
    NoPrompt,
    /// Something was typed since the last Return.
    HalfTyped,
    StillWriting,
    /// A line editor is reading, and it may not be the shell's.
    OtherPrompt,
    /// It looks like the shell's, and may be asking for the rest of an unfinished line.
    Unfinished,
    /// No shell here answered a set-up line, so none has the key.
    NotSetUp,
    /// It was set up, and did not say that the key is bound.
    NoKey,
    /// It was asked, and neither answered nor drew another prompt since.
    StillAsked,
    /// A key was pressed that some line editor takes for a Return, and no prompt came after it.
    MayHaveLeft,
    /// The line changed after it was asked, so the answer is not about this one.
    LineChanged,
}

/// What a set-up shell said completes the line at its prompt. All of it is that machine's text.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct FarOffers {
    /// The line as far as the cursor.
    pub line: String,
    /// Whole words that go on from the last one of `line`, in the shell's order.
    pub names: Vec<String>,
    /// There were more than were read.
    pub cut: bool,
}

/// How a question to a set-up shell ended.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FarOffered {
    Offers(FarOffers),
    /// What completes it did not end in the time the line gives it.
    TooSlow,
    /// A line that holds a substitution or more than one row, a cursor inside a word, or vi's
    /// command mode.
    NotAsked,
}

/// What became of the line that was sent.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FarAnswer {
    Waiting,
    Reporting,
    /// No answer came in time, and one that comes later is output.
    Silent,
    /// The shell it was sent to is not in the pane any more.
    Gone,
}

/// One mark a set-up shell printed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum FarMark {
    PromptStart,
    PromptEnd,
    /// The text of the command about to run.
    Command(String),
    /// bash's newest history entry, which was already the newest at the prompt: a repeat it did not
    /// keep twice, or a line it hides.
    Again(String),
    Executed,
    Finished(Option<i32>),
    /// The key is bound.
    Asks,
    Offered(FarOffered),
}

/// The token a set-up shell signs with.
struct Token {
    text: String,
    answered: bool,
    /// It said that [`ASK_KEY`] is bound.
    asks: bool,
    /// When an answer is too late.
    until: Instant,
}

impl Token {
    fn is_over(&self) -> bool {
        !self.answered && Instant::now() >= self.until
    }
}

pub(crate) struct Far {
    pub env: NestedEnvironment,
    pub command: String,
    /// The token of the line the person is being shown.
    pub offered: Option<String>,
    token: Option<Token>,
    /// A line editor turned bracketed paste on after the last Return, and has not turned it off.
    reading: bool,
    /// Something other than a Return was written since the last one.
    typed: bool,
    /// Control-C was the last thing written, so no line is unfinished.
    interrupted: bool,
    /// No line editor here has finished a line yet, so the one reading is the shell's.
    first: bool,
    /// What marks the shell's own prompt: see [`shell_mark`].
    mark: Option<char>,
    /// What was printed since the last newline.
    line: Vec<u8>,
    printed_at: Instant,
    alternate_screen: bool,
    /// What was printed after the last prompt end, which is the echo of the line typed there.
    echo: Option<Vec<u8>>,
    /// What the shell said it is about to run.
    pub pending: Option<String>,
    /// Its prompt was drawn, and no command started since.
    at_prompt: bool,
    /// Something was written since that prompt that may have run the line: see [`stays_in_the_line`].
    may_have_left: bool,
    /// The key was sent, and neither an answer nor another prompt came. One at a time, because an
    /// answer does not say which press it is for.
    owed: bool,
    /// What was asked about the line as it stands: `None` once anything is written after it.
    asked: Option<Option<FarOffered>>,
}

/// Whether Tervin offers to set up a shell reached this way. A named shell has to be one the line
/// was tried in. A shell run as another user is not offered: nobody decided that it may be. Nor is
/// one over mosh, which passes no mark on, so the line could never be answered.
pub fn offered(env: &NestedEnvironment) -> bool {
    !matches!(env.kind, NestedKind::Elevated | NestedKind::Mosh)
        && matches!(env.shell.as_deref(), None | Some("bash" | "zsh"))
}

/// Whether a set-up shell reported this Block, so nothing in it is a fact of this machine.
pub fn is_far(block: &Block) -> bool {
    is_far_host(&block.host)
}

/// [`is_far`], by a Block's host.
pub fn is_far_host(host: &str) -> bool {
    host.contains(' ')
}

/// The host of a Block from a set-up shell. The space is what no host name, and so no host a rule,
/// a grant or OSC 7 can name, has in it.
pub fn host_name(env: &NestedEnvironment) -> String {
    let what = match env.kind {
        NestedKind::Ssh => "ssh",
        NestedKind::Mosh => "mosh",
        NestedKind::Container => "container",
        NestedKind::Cluster => "pod",
        NestedKind::Subshell | NestedKind::Elevated => "shell",
    };
    let name = env.target.as_deref().or(env.shell.as_deref());
    format!("{what} {}", name.unwrap_or("inside"))
}

impl Far {
    /// `typed` says that something was already typed ahead for whatever `command` started.
    pub fn new(env: NestedEnvironment, command: String, typed: bool) -> Self {
        Self {
            env,
            command,
            offered: None,
            token: None,
            reading: false,
            typed,
            interrupted: false,
            first: true,
            mark: None,
            line: Vec::new(),
            printed_at: Instant::now(),
            alternate_screen: false,
            echo: None,
            pending: None,
            at_prompt: false,
            may_have_left: false,
            owed: false,
            asked: None,
        }
    }

    /// The shell was running before anything of it was seen: `line` is where its cursor stands, and
    /// `reading` whether its line editor waits there. What was typed before is not known, so a
    /// Control-C has to come first.
    pub fn found(mut self, line: &[u8], reading: bool) -> Self {
        self.first = false;
        self.reading = reading;
        self.line.extend_from_slice(line);
        self
    }

    /// The pane printed `bytes`, turning bracketed paste on or off at `paste`, in order.
    pub fn printed(&mut self, bytes: &[u8], paste: impl Iterator<Item = bool>, alternate: bool) {
        for on in paste {
            if self.reading && !on {
                self.first = false;
            }
            self.reading = on;
        }
        self.alternate_screen = alternate;
        if bytes.is_empty() {
            return;
        }
        self.printed_at = Instant::now();
        if let Some(newline) = bytes.iter().rposition(|&b| b == b'\n') {
            self.line.clear();
            self.line.extend_from_slice(&bytes[newline + 1..]);
        } else {
            self.line.extend_from_slice(bytes);
        }
        keep_the_end(&mut self.line);
    }

    /// Output of the pane with its marks taken out.
    pub fn echoed(&mut self, bytes: &[u8]) {
        if let Some(echo) = &mut self.echo {
            let room = KEPT.saturating_sub(echo.len());
            echo.extend_from_slice(&bytes[..bytes.len().min(room)]);
        }
    }

    /// `data` is about to be written to the pane, by whoever.
    pub fn written(&mut self, data: &[u8]) {
        if is_a_report(data) {
            return;
        }
        self.asked = None;
        self.may_have_left |= !stays_in_the_line(data);
        // Before anything is echoed after it, the line is the prompt alone.
        if self.reading && !self.typed && self.mark.is_none() {
            self.mark = self.shell_mark();
        }
        if data.iter().any(|&b| leaves_the_line(b)) {
            self.first &= !self.reading;
            self.reading = false;
        }
        self.interrupted = data.last() == Some(&0x03);
        self.typed = typed_after(self.typed, data);
    }

    fn shell_mark(&self) -> Option<char> {
        let text = parse::strip_ansi(&String::from_utf8_lossy(&self.line));
        shell_mark(text.rsplit('\r').find(|piece| !piece.trim().is_empty())?)
    }

    /// Whether the prompt that is waiting is the shell's own, with nothing before it on its line.
    ///
    /// A program started from the shell reads with a line editor too, and so does the shell for
    /// the rest of an unfinished line, where the person may have made both prompts alike. So a
    /// prompt after the first has to be marked as that one was and to have followed a Control-C,
    /// which leaves an unfinished line.
    fn is_the_shells(&self) -> Result<(), FarRefusal> {
        let mark = self.shell_mark().ok_or(FarRefusal::OtherPrompt)?;
        if self.first {
            return Ok(());
        }
        match self.mark {
            Some(own) if own != mark => Err(FarRefusal::OtherPrompt),
            Some(_) if self.interrupted => Ok(()),
            _ => Err(FarRefusal::Unfinished),
        }
    }

    /// Whether the line can be sent now.
    pub fn may_set_up(&self) -> Result<(), FarRefusal> {
        if !offered(&self.env) {
            Err(FarRefusal::NotOffered)
        } else if self.token.as_ref().is_some_and(|token| !token.is_over()) {
            Err(FarRefusal::AlreadySetUp)
        } else if self.alternate_screen {
            Err(FarRefusal::FullScreen)
        } else if self.typed {
            Err(FarRefusal::HalfTyped)
        } else if !self.reading {
            Err(FarRefusal::NoPrompt)
        } else if self.printed_at.elapsed() < QUIET {
            Err(FarRefusal::StillWriting)
        } else {
            self.is_the_shells()
        }
    }

    /// The line with this token is about to be sent, and is answered `within` this or not at all.
    pub fn expect(&mut self, token: String, within: Duration) {
        self.token = Some(Token {
            text: token,
            answered: false,
            asks: false,
            until: Instant::now() + within,
        });
    }

    /// Let go of a line that was not answered in time. Before a chunk is read, so all of it is
    /// read one way.
    pub fn expire(&mut self) {
        self.token.take_if(|token| token.is_over());
    }

    pub fn answer(&self, sent: &str) -> FarAnswer {
        match &self.token {
            Some(token) if token.text != sent => FarAnswer::Gone,
            Some(token) if token.answered => FarAnswer::Reporting,
            Some(token) if !token.is_over() => FarAnswer::Waiting,
            _ => FarAnswer::Silent,
        }
    }

    /// Whether the line that was sent has been answered, where one was.
    pub fn answered(&self) -> Option<bool> {
        self.token.as_ref().map(|token| token.answered)
    }

    /// Whether the set-up shell's own prompt has the keys. Not whether something is typed at it,
    /// and no wait for it to be quiet: a key typed there goes after what was typed before it.
    fn has_the_keys(&self) -> Result<(), FarRefusal> {
        match &self.token {
            Some(token) if token.answered && !token.asks => Err(FarRefusal::NoKey),
            Some(token) if token.answered => {
                if self.alternate_screen {
                    Err(FarRefusal::FullScreen)
                } else if !self.reading || !self.at_prompt {
                    Err(FarRefusal::NoPrompt)
                } else if self.may_have_left {
                    Err(FarRefusal::MayHaveLeft)
                } else {
                    Ok(())
                }
            }
            _ => Err(FarRefusal::NotSetUp),
        }
    }

    /// [`ASK_KEY`] is about to be sent, if it may be.
    pub fn ask(&mut self) -> Result<(), FarRefusal> {
        self.has_the_keys()?;
        if self.owed {
            return Err(FarRefusal::StillAsked);
        }
        self.owed = true;
        self.asked = Some(None);
        Ok(())
    }

    /// The key [`Self::ask`] let through was not sent after all.
    pub fn not_asked(&mut self) {
        self.owed = false;
        self.asked = None;
    }

    /// What the shell answered, or `None` while it has not.
    pub fn offered_names(&self) -> Result<Option<&FarOffered>, FarRefusal> {
        let asked = self.asked.as_ref().ok_or(FarRefusal::LineChanged)?;
        Ok(asked.as_ref())
    }

    /// Whether `rest` may be typed: the rest of a word that was offered for the line as it stands.
    pub fn may_fill(&self, rest: &str) -> Result<(), FarRefusal> {
        self.has_the_keys()?;
        let Some(FarOffered::Offers(offers)) = self.offered_names()? else {
            return Err(FarRefusal::LineChanged);
        };
        let word = last_word(&offers.line);
        let known = |name: &String| name.strip_prefix(word) == Some(rest);
        match offers.names.iter().any(known) {
            true => Ok(()),
            false => Err(FarRefusal::LineChanged),
        }
    }

    /// The payload of `sequence`, a whole OSC, without its token, if it is one this shell signed.
    pub fn signed<'a>(&self, sequence: &'a [u8]) -> Option<&'a str> {
        let token = self.token.as_ref()?;
        let inside = sequence.strip_prefix(b"\x1b]")?;
        let inside = inside
            .strip_suffix(b"\x07")
            .or_else(|| inside.strip_suffix(b"\x1b\\"))?;
        // Two sequences that ran together, as `terminal_core::marks` refuses them.
        if inside.iter().any(u8::is_ascii_control) {
            return None;
        }
        std::str::from_utf8(inside)
            .ok()?
            .strip_suffix(token.text.as_str())?
            .strip_suffix(";far=")
    }

    /// Read a payload [`Self::signed`] gave back, and take it as the answer to the line.
    pub fn read(&mut self, payload: &str) -> Option<FarMark> {
        let mark = parse_mark(payload)?;
        let token = self.token.as_mut()?;
        // Said once, before the prompt that is the answer.
        token.asks |= mark == FarMark::Asks;
        // A prompt is the answer: every shell that prints one goes on to print the rest.
        token.answered |= mark == FarMark::PromptStart;
        if !token.answered {
            return None;
        }
        match &mark {
            FarMark::PromptStart => {
                self.pending = None;
                self.echo = None;
                self.owed = false;
                self.asked = None;
            }
            FarMark::PromptEnd => {
                self.echo = Some(Vec::new());
                self.at_prompt = true;
                self.may_have_left = false;
            }
            FarMark::Command(text) => self.pending = Some(text.clone()),
            FarMark::Again(text) => self.pending = self.typed_again(text),
            FarMark::Executed => self.at_prompt = false,
            FarMark::Offered(offered) if std::mem::take(&mut self.owed) => {
                if let Some(answer) = &mut self.asked {
                    *answer = Some(offered.clone());
                }
            }
            FarMark::Finished(_) | FarMark::Asks | FarMark::Offered(_) => {}
        }
        Some(mark)
    }

    /// `text` if it is what was just typed at the prompt, to the letter. Otherwise the shell hid
    /// this line, and `text` is an older one.
    fn typed_again(&self, text: &str) -> Option<String> {
        let echo = self.echo.as_ref()?;
        let echo = parse::strip_ansi(&String::from_utf8_lossy(echo));
        (echo.trim_end_matches(['\r', '\n']) == text).then(|| text.to_string())
    }
}

/// Whether `byte` ends the line being typed: a Return, or the Control-C that drops it.
fn leaves_the_line(byte: u8) -> bool {
    matches!(byte, b'\r' | b'\n' | 0x03)
}

/// Whether `data` leaves the line at the prompt in every line editor's own keys: text, a paste, and
/// the keys that move in a line or erase in it. The rest may run it, as Control-O and zsh's Escape-a
/// do, and the mark that says so comes later than the next key can be pressed.
/// shortcut: a person who bound one of these to run the line is not seen; it needs that shell to
/// answer the key only while its editor reads.
fn stays_in_the_line(data: &[u8]) -> bool {
    match data {
        [0x1b, b'[' | b'O', .., last] => matches!(last, b'A'..=b'D' | b'F' | b'H' | b'~'),
        [0x1b, last] => matches!(last, b'b' | b'd' | b'f' | 0x7f),
        // Control-A, B, E, F, H, I, K, U, W and Y.
        _ => data
            .iter()
            .all(|&b| b >= 0x20 || matches!(b, 1 | 2 | 5 | 6 | 8 | 9 | 0x0b | 0x15 | 0x17 | 0x19)),
    }
}

/// Whether something is typed and not sent once `data` is written, where `typed` was before it.
pub(crate) fn typed_after(typed: bool, data: &[u8]) -> bool {
    match data.last() {
        Some(last) if !is_a_report(data) => !leaves_the_line(*last),
        _ => typed,
    }
}

/// The character that marks a prompt as a shell's: a `$`, `#` or `%` at its end, or the first
/// symbol that is not ASCII, as in `➜  ~` and `❯`, of one that does not end as a question does.
///
/// Not a plain `>`, which asks for the rest of a line and is `python`'s, `node`'s and `mysql`'s.
/// psql ends its prompt with a shell's `#` after a character of its own.
/// shortcut: a prompt with none of these, or with a right-hand side after it, is refused; it
/// needs a way to ask that shell which prompt this is.
fn shell_mark(line: &str) -> Option<char> {
    let line = line.trim_end();
    let mut ends = line.chars().rev();
    let (end, before) = (ends.next()?, ends.next());
    match end {
        '#' if before.is_some_and(|c| "=-'\"*!($^".contains(c)) => None,
        '$' | '#' | '%' => Some(end),
        ':' | '?' | '>' => None,
        _ => line.chars().find(|c| !c.is_ascii() && !c.is_alphanumeric()),
    }
}

/// Whether `data` is the terminal answering or telling the program something, which types nothing:
/// an operating-system or device string, or a CSI with the end of a status, mode, window or
/// focus report. An arrow key is none of these, and can bring an old line back to the prompt.
fn is_a_report(data: &[u8]) -> bool {
    match data {
        // Tervin's own key, which leaves the line as it is.
        ASK_KEY => true,
        // Whole, or it is Escape and a letter, which a line editor takes for a key.
        [0x1b, b']' | b'P', .., 0x07] | [0x1b, b']' | b'P', .., 0x1b, b'\\'] => true,
        [0x1b, b'[', .., last] => matches!(last, b'c' | b'n' | b'R' | b'y' | b't' | b'I' | b'O'),
        _ => false,
    }
}

fn keep_the_end(line: &mut Vec<u8>) {
    if line.len() > KEPT {
        line.drain(..line.len() - KEPT);
    }
}

pub(crate) fn parse_mark(payload: &str) -> Option<FarMark> {
    if let Some(mark) = payload.strip_prefix("133;") {
        return match mark.split_once(';').unwrap_or((mark, "")) {
            ("A", _) => Some(FarMark::PromptStart),
            ("B", _) => Some(FarMark::PromptEnd),
            ("C", _) => Some(FarMark::Executed),
            ("D", status) => Some(FarMark::Finished(status.parse().ok())),
            _ => None,
        };
    }
    let (key, value) = payload.strip_prefix("7373;")?.split_once('=')?;
    if key == "offers" {
        return offered_names(value).map(FarMark::Offered);
    }
    let text = decoded(value)?;
    match key {
        "cmd" => Some(FarMark::Command(text)),
        "entry" => Some(FarMark::Command(history_text(&text).to_string())),
        "asks" => Some(FarMark::Asks),
        "again" => Some(FarMark::Again(history_text(&text).to_string())),
        _ => None,
    }
}

fn decoded(value: &str) -> Option<String> {
    use base64::Engine as _;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(value)
        .ok()?;
    Some(String::from_utf8_lossy(&bytes).into_owned())
}

/// What is completed of `line`: what follows its last space, as the window reads it too.
fn last_word(line: &str) -> &str {
    line.rsplit(' ').next().unwrap_or_default()
}

/// Read `<line>:<names>`. The names end in a `.`, for the shell drops the newlines at the end, and
/// what is past the bytes that are read would be lost with them. A name with a control character is left out, as is one that does not go
/// on from the line's last word: neither can be typed.
fn offered_names(value: &str) -> Option<FarOffered> {
    let (line, names) = value.split_once(':')?;
    let line = decoded(line)?;
    match names {
        "-" => return Some(FarOffered::TooSlow),
        "-s" => return Some(FarOffered::NotAsked),
        // The word would be read wrong, and the menu shows one row.
        _ if line.chars().any(char::is_control) => return Some(FarOffered::NotAsked),
        _ => {}
    }
    let text = decoded(names)?;
    let (mut room, mut cut) = (MOST_OFFERED, false);
    let word = last_word(&line);
    let mut names: Vec<String> = Vec::new();
    let lines = text.strip_suffix('.')?.split_terminator('\n');
    for (n, name) in lines.enumerate() {
        // Also the head of a longer name, which is the last where the shell stopped.
        if n == MOST_OFFERS || name.len() >= room {
            cut = true;
            break;
        }
        room -= name.len() + 1;
        let goes_on = name.len() > word.len() && name.starts_with(word);
        if goes_on && !name.chars().any(char::is_control) && !names.iter().any(|n| n == name) {
            names.push(name.to_string());
        }
    }
    Some(FarOffered::Offers(FarOffers { line, names, cut }))
}

/// What bash's `history` prints after an entry's number: a `*` if it was changed, or a space, and
/// one more space. A space the person typed in front is kept.
fn history_text(entry: &str) -> &str {
    let after = entry
        .trim_start_matches(' ')
        .trim_start_matches(|c: char| c.is_ascii_digit());
    after.get(2..).unwrap_or("")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ssh() -> Far {
        Far::new(
            NestedEnvironment {
                kind: NestedKind::Ssh,
                target: Some("build".into()),
                shell: None,
            },
            "ssh build".into(),
            false,
        )
    }

    /// `far` as it is once it has been quiet for long enough.
    fn quiet(far: &mut Far) -> Result<(), FarRefusal> {
        far.printed_at = Instant::now()
            .checked_sub(QUIET)
            .expect("the clock has not run that long");
        far.may_set_up()
    }

    fn prompt(far: &mut Far, text: &str) {
        far.printed(text.as_bytes(), [true].into_iter(), false);
    }

    #[test]
    fn a_prompt_is_waiting_only_while_a_line_editor_says_so() {
        let mut far = ssh();
        far.printed(b"deploy@build's password: ", [].into_iter(), false);
        assert_eq!(quiet(&mut far), Err(FarRefusal::NoPrompt));
        // The password, and its Return, went to `ssh` and not to a prompt.
        far.written(b"hunter2");
        far.written(b"\r");

        prompt(&mut far, "\r\nbuild:~$ ");
        assert_eq!(far.may_set_up(), Err(FarRefusal::StillWriting));
        assert_eq!(quiet(&mut far), Ok(()));

        far.written(b"\x1b[?1;2c");
        far.written(b"\x1b[O");
        assert_eq!(
            quiet(&mut far),
            Ok(()),
            "the terminal answered, nobody typed"
        );
        far.written(b"\x1b[A");
        assert_eq!(quiet(&mut far), Err(FarRefusal::HalfTyped), "an old line");
        far.written(b"\x03");
        prompt(&mut far, "^C\r\nbuild:~$ ");
        assert_eq!(quiet(&mut far), Ok(()));
        far.written(b"l");
        assert_eq!(quiet(&mut far), Err(FarRefusal::HalfTyped));
        far.written(b"s\r");
        assert_eq!(quiet(&mut far), Err(FarRefusal::NoPrompt), "running");
        far.printed(b"\r\nfile\r\n", [false].into_iter(), false);
        assert_eq!(quiet(&mut far), Err(FarRefusal::NoPrompt), "still running");
        prompt(&mut far, "build:/srv$ ");
        let unfinished = Err(FarRefusal::Unfinished);
        assert_eq!(quiet(&mut far), unfinished, "PS2 can look like this too");
        far.written(b"\x03");
        prompt(&mut far, "^C\r\nbuild:/srv$ ");
        assert_eq!(quiet(&mut far), Ok(()));

        far.printed(b"~", [].into_iter(), true);
        assert_eq!(quiet(&mut far), Err(FarRefusal::FullScreen));
    }

    #[test]
    fn a_question_asked_before_the_shell_starts_is_not_a_prompt() {
        for (asked, may) in [
            ("db:~$ ", true),
            ("root@db:/# ", true),
            ("db% ", true),
            ("\u{279c}  ~ ", true),
            ("~/src on \u{e0a0} main\r\n\u{276f} ", true),
            ("Which environment? ", false),
            ("Press Return to go on", false),
            ("\u{2713} Choose one: ", false),
            ("> ", false),
        ] {
            let mut far = ssh();
            prompt(&mut far, asked);
            assert_eq!(quiet(&mut far).is_ok(), may, "{asked}");
        }
    }

    #[test]
    fn another_programs_prompt_is_not_taken_for_the_shells() {
        for (shell, other) in [
            ("root@db:/# ", "postgres=# "),
            ("root@db:/# ", "postgres-# "),
            ("db:~$ ", ">>> "),
            ("db:~$ ", "root@db:/# "),
            ("db:~$ ", "Password (try $1): "),
        ] {
            let mut far = ssh();
            prompt(&mut far, shell);
            assert_eq!(quiet(&mut far), Ok(()), "{shell}");
            far.written(b"x\r");
            far.printed(b"\r\n", [false].into_iter(), false);
            prompt(&mut far, other);
            far.written(b"\x03");
            prompt(&mut far, &format!("^C\r\n{other}"));
            assert_eq!(quiet(&mut far), Err(FarRefusal::OtherPrompt), "{other}");
        }
    }

    #[test]
    fn a_program_typed_ahead_of_the_first_prompt_is_not_the_shell() {
        let mut far = ssh();
        far.written(b"psql\r");
        prompt(&mut far, "db:~# ");
        far.printed(b"psql\r\n", [false].into_iter(), false);
        prompt(&mut far, "postgres=# ");
        assert_eq!(quiet(&mut far), Err(FarRefusal::OtherPrompt));
    }

    #[test]
    fn a_line_nobody_answered_in_time_is_over_and_another_may_be_sent() {
        let mut far = ssh();
        prompt(&mut far, "db% ");
        far.expect("ab12".into(), Duration::ZERO);
        assert_eq!(far.answer("ab12"), FarAnswer::Silent);
        assert_eq!(quiet(&mut far), Ok(()));
        far.expire();
        assert_eq!(far.signed(b"\x1b]133;A;far=ab12\x07"), None);
        assert_eq!(far.answer("ab12"), FarAnswer::Silent);

        far.expect("cd34".into(), Duration::from_millis(1));
        far.read("133;A").unwrap();
        std::thread::sleep(Duration::from_millis(2));
        far.expire();
        assert_eq!(far.answer("cd34"), FarAnswer::Reporting, "it had answered");
        assert_eq!(far.answer("ab12"), FarAnswer::Gone);
    }

    #[test]
    fn an_editor_that_was_killed_is_not_still_reading_after_a_return() {
        let mut far = ssh();
        prompt(&mut far, "db% ");
        far.written(b"kill -9 $$\r");
        // bash 3.2 draws the next prompt and never turns paste mode on or off.
        far.printed(b"\r\nKilled\r\nbash-3.2$ ", [].into_iter(), false);
        assert_eq!(quiet(&mut far), Err(FarRefusal::NoPrompt));
    }

    #[test]
    fn a_shell_the_line_was_never_tried_in_is_not_offered() {
        let env = |kind, shell: Option<&str>| NestedEnvironment {
            kind,
            target: None,
            shell: shell.map(String::from),
        };
        assert!(offered(&env(NestedKind::Container, Some("bash"))));
        assert!(offered(&env(NestedKind::Subshell, Some("zsh"))));
        assert!(offered(&env(NestedKind::Ssh, None)));
        assert!(!offered(&env(NestedKind::Mosh, None)));
        for shell in ["sh", "dash", "ash", "fish", "ksh", "nu"] {
            assert!(!offered(&env(NestedKind::Container, Some(shell))));
        }
        assert!(!offered(&env(NestedKind::Elevated, Some("bash"))));
    }

    #[test]
    fn a_mark_without_this_offers_token_is_not_read() {
        let mut far = ssh();
        let mark = b"\x1b]133;A;far=ab12\x07";
        assert_eq!(far.signed(mark), None, "nothing was sent yet");
        far.expect("ab12".into(), Duration::from_secs(60));
        assert_eq!(far.signed(mark), Some("133;A"));
        assert_eq!(far.signed(b"\x1b]133;A;far=ab13\x07"), None);
        assert_eq!(far.signed(b"\x1b]133;A\x07"), None);
        assert_eq!(far.signed(b"\x1b]133;D;0\x1b]133;A;far=ab12\x07"), None);
    }

    fn answer(line: &str, names: &str) -> String {
        use base64::Engine as _;
        let b64 = |text: &str| base64::engine::general_purpose::STANDARD.encode(text);
        format!("7373;offers={}:{}", b64(line), b64(&format!("{names}\n.")))
    }

    /// A shell that was set up, at its prompt.
    fn asking() -> Far {
        let mut far = ssh();
        far.expect("ab12".into(), Duration::from_secs(60));
        far.read("7373;asks=");
        far.read("133;A").unwrap();
        prompt(&mut far, "db% ");
        far.read("133;B").unwrap();
        far
    }

    fn names(far: &Far) -> Vec<String> {
        match far.offered_names() {
            Ok(Some(FarOffered::Offers(offers))) => offers.names.clone(),
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn the_key_is_sent_only_to_a_set_up_shell_that_has_it_and_is_at_its_prompt() {
        let mut far = ssh();
        prompt(&mut far, "db% ");
        assert_eq!(far.ask(), Err(FarRefusal::NotSetUp));
        far.expect("ab12".into(), Duration::from_secs(60));
        assert_eq!(far.ask(), Err(FarRefusal::NotSetUp), "not answered yet");
        far.read("133;A").unwrap();
        far.read("133;B").unwrap();
        assert_eq!(far.ask(), Err(FarRefusal::NoKey));

        let mut far = asking();
        far.written(b"git ch");
        assert_eq!(
            far.ask(),
            Ok(()),
            "a half-typed line is what is asked about"
        );
        assert_eq!(far.ask(), Err(FarRefusal::StillAsked));
        far.written(ASK_KEY);
        assert_eq!(far.offered_names(), Ok(None), "the key is no typing");

        let mut far = asking();
        far.written(b"vim\r");
        assert_eq!(far.ask(), Err(FarRefusal::NoPrompt));
        // A program that reads with a line editor is not the shell's prompt.
        far.read("133;C").unwrap();
        prompt(&mut far, ">>> ");
        assert_eq!(far.ask(), Err(FarRefusal::NoPrompt));
        far.printed(b"~", [].into_iter(), true);
        assert_eq!(far.ask(), Err(FarRefusal::FullScreen));
    }

    #[test]
    fn an_answer_counts_only_for_the_line_it_was_asked_about() {
        let mut far = asking();
        far.read(&answer("git ch", "checkout")).unwrap();
        assert_eq!(far.offered_names(), Err(FarRefusal::LineChanged), "unasked");

        far.ask().unwrap();
        far.written(b"x");
        far.read(&answer("git ch", "checkout")).unwrap();
        assert_eq!(far.offered_names(), Err(FarRefusal::LineChanged), "late");

        far.ask().unwrap();
        far.read(&answer("git ch", "checkout\ncherry\ncheckout\nadd\nch"))
            .unwrap();
        assert_eq!(names(&far), ["checkout", "cherry"]);
        assert_eq!(far.may_fill("eckout"), Ok(()));
        for rest in ["", "eckout; reboot", "eckout\r", "checkout"] {
            assert_eq!(far.may_fill(rest), Err(FarRefusal::LineChanged), "{rest}");
        }
        far.written(b"e");
        assert_eq!(far.may_fill("eckout"), Err(FarRefusal::LineChanged));

        far.ask().unwrap();
        far.read(&answer("git ch", "checkout")).unwrap();
        far.read("133;A").unwrap();
        far.read("133;B").unwrap();
        assert_eq!(far.may_fill("eckout"), Err(FarRefusal::LineChanged));
        // A prompt forgives a question nobody answered.
        far.ask().unwrap();
        far.read("133;A").unwrap();
        assert_eq!(far.ask(), Ok(()));
    }

    #[test]
    fn a_key_that_may_run_the_line_is_not_followed_by_the_question() {
        for (key, may) in [
            ("git ch", true),
            ("\x1b[D", true),
            ("\x1bOC", true),
            ("\x1b[200~git\x1b[201~", true),
            ("\x7f", true),
            ("\x1b[?1;2c", true),
            ("\x0f", false),
            ("\x18", false),
            ("\x1ba", false),
            ("\x1b[13u", false),
            ("\x1bOM", false),
        ] {
            let mut far = asking();
            far.written(key.as_bytes());
            let is = if may {
                Ok(())
            } else {
                Err(FarRefusal::MayHaveLeft)
            };
            assert_eq!(far.ask(), is, "{key:?}");
            far.read("133;A").unwrap();
            far.read("133;B").unwrap();
            assert_eq!(far.ask(), Ok(()), "{key:?}, and a new prompt");
        }
        // Escape and a letter is a key, though a report begins the same.
        for key in ["\x1bP", "\x1b]"] {
            let mut far = asking();
            far.ask().unwrap();
            far.read(&answer("git ch", "checkout")).unwrap();
            far.written(key.as_bytes());
            assert_eq!(far.offered_names(), Err(FarRefusal::LineChanged), "{key:?}");
        }
    }

    #[test]
    fn what_was_offered_is_read_within_bounds_and_as_text() {
        let read = |line: &str, names: &str| {
            let mut far = asking();
            far.ask().unwrap();
            far.read(&answer(line, names)).unwrap();
            far.offered_names().unwrap().unwrap().clone()
        };
        let offers = |line: &str, names: &str| match read(line, names) {
            FarOffered::Offers(offers) => offers,
            other => panic!("{other:?}"),
        };
        let evil = offers("ls a", "a\u{1b}[2J\na\rrm\na\u{9b}31m\nab");
        assert_eq!(evil.names, ["ab"]);
        let all: Vec<String> = (0..201).map(|n| format!("a{n:03}")).collect();
        let many = offers("ls a", &all.join("\n"));
        assert_eq!((many.names.len(), many.cut), (200, true));
        let exact = offers("ls a", &all[..200].join("\n"));
        assert_eq!((exact.names.len(), exact.cut), (200, false));
        // `a1`, `a` and two newlines are the five bytes beside the rest of the second name.
        for (more, kept, cut) in [(0, 2, false), (1, 1, true), (500, 1, true)] {
            let long = format!("a1\na{}", "b".repeat(MOST_OFFERED - 5 + more));
            let long = offers("ls a", &long);
            assert_eq!((long.names.len(), long.cut), (kept, cut), "{more}");
        }
        let first = offers("ls a", &"a".repeat(MOST_OFFERED + 500));
        assert_eq!((first.names.len(), first.cut), (0, true));
        assert_eq!(read("ls \\\na", "ab"), FarOffered::NotAsked);

        for (names, is) in [("-", FarOffered::TooSlow), ("-s", FarOffered::NotAsked)] {
            assert_eq!(
                parse_mark(&format!("7373;offers=bHM=:{names}")),
                Some(FarMark::Offered(is))
            );
        }
        // The last holds names without the end that says all of them came.
        for broken in [
            "7373;offers=",
            "7373;offers=bHM=",
            "7373;offers=%:%",
            "7373;offers=bHM=:bHM=",
        ] {
            assert_eq!(parse_mark(broken), None);
        }
    }

    #[test]
    fn a_repeat_is_named_and_a_hidden_line_is_not() {
        use base64::Engine as _;
        let entry = base64::engine::general_purpose::STANDARD.encode("  501  make test");
        let mut far = ssh();
        far.expect("ab12".into(), Duration::from_secs(60));
        far.read("133;A").unwrap();
        for (typed, said) in [("make test", Some("make test")), (" make secret", None)] {
            far.read("133;B").unwrap();
            far.echoed(format!("{typed}\r\n\x1b[?2004l\r").as_bytes());
            far.read(&format!("7373;again={entry}")).unwrap();
            assert_eq!(far.pending.as_deref(), said);
        }
        assert_eq!(history_text("  501*  spaced"), " spaced");
    }
}
