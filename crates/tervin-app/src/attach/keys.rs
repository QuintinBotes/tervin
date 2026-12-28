//! What is typed at `tervin attach`'s tabs: the prefix, what follows it, and a paste (#1031).
//!
//! Everything else goes to the pane as it came. The outer terminal always brackets a paste for
//! this, so a prefix in pasted text is text and not a key.

use std::path::PathBuf;

use super::arrange::read_bounded;

const PASTE: &[u8] = b"\x1b[200~";
const PASTE_ENDS: &[u8] = b"\x1b[201~";

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Typed {
    /// For the pane.
    Send(Vec<u8>),
    /// The key after the prefix.
    Command(Vec<u8>),
    PasteStarts,
    Pasted(Vec<u8>),
    PasteEnds,
}

pub struct Keys {
    prefix: u8,
    after_prefix: bool,
    pasting: bool,
    /// The start of a sequence whose end has not been read.
    held: Vec<u8>,
    /// What [`Self::flush`] gave up waiting on. If it was a paste after all, on a slow line, the
    /// rest must still not be read as keys.
    flushed: Vec<u8>,
}

impl Keys {
    pub fn new(prefix: u8) -> Self {
        Self {
            prefix,
            after_prefix: false,
            pasting: false,
            held: Vec::new(),
            flushed: Vec::new(),
        }
    }

    /// Whether [`Self::flush`] is owed if nothing more is read soon.
    ///
    /// Only what a person can have typed alone: the start of a longer sequence, or of the end of
    /// a paste, is always followed by the rest.
    pub fn holds(&self) -> bool {
        !self.pasting && (1..=2).contains(&self.held.len())
    }

    /// What was held was whole: Escape alone, or Alt and `[`.
    pub fn flush(&mut self) -> Vec<Typed> {
        let held = std::mem::take(&mut self.held);
        if held.is_empty() {
            return Vec::new();
        }
        self.flushed.extend_from_slice(&held);
        match std::mem::take(&mut self.after_prefix) {
            true => vec![Typed::Command(held)],
            false => vec![Typed::Send(held)],
        }
    }

    pub fn read(&mut self, read: &[u8]) -> Vec<Typed> {
        let mut all = std::mem::take(&mut self.held);
        all.extend_from_slice(read);
        let mut rest = all.as_slice();
        let mut out = Vec::new();
        if !self.flushed.is_empty() {
            let whole = [self.flushed.as_slice(), rest].concat();
            if whole.starts_with(PASTE) {
                self.pasting = true;
                out.push(Typed::PasteStarts);
                rest = &rest[PASTE.len() - self.flushed.len()..];
            } else if PASTE.starts_with(&whole) {
                self.held = all;
                return out;
            }
            self.flushed.clear();
        }
        while !rest.is_empty() {
            if self.pasting {
                let (text, after) = match find(rest, PASTE_ENDS) {
                    Some(at) => (&rest[..at], Some(&rest[at + PASTE_ENDS.len()..])),
                    None => rest
                        .split_at_checked(rest.len() - cut(rest, PASTE_ENDS))
                        .map_or((rest, None), |(text, held)| {
                            self.held = held.to_vec();
                            (text, None)
                        }),
                };
                if !text.is_empty() {
                    out.push(Typed::Pasted(text.to_vec()));
                }
                let Some(after) = after else { break };
                out.push(Typed::PasteEnds);
                self.pasting = false;
                rest = after;
                continue;
            }
            if rest.starts_with(PASTE) {
                self.pasting = true;
                self.after_prefix = false;
                out.push(Typed::PasteStarts);
                rest = &rest[PASTE.len()..];
                continue;
            }
            if self.after_prefix {
                let Some(length) = key_length(rest) else {
                    self.held = rest.to_vec();
                    break;
                };
                let (key, after) = rest.split_at(length);
                self.after_prefix = false;
                out.push(match key == [self.prefix] {
                    true => Typed::Send(vec![self.prefix]),
                    false => Typed::Command(key.to_vec()),
                });
                rest = after;
                continue;
            }
            // A key at a time, so that a prefix such as `;` is not found inside the bytes of one.
            let mut keys = 0;
            while keys < rest.len() && rest[keys] != self.prefix && !rest[keys..].starts_with(PASTE)
            {
                let Some(length) = key_length(&rest[keys..]) else {
                    self.held = rest[keys..].to_vec();
                    break;
                };
                keys += length;
            }
            if keys > 0 {
                out.push(Typed::Send(rest[..keys].to_vec()));
            }
            if !self.held.is_empty() {
                break;
            }
            rest = &rest[keys..];
            if rest.first() == Some(&self.prefix) {
                self.after_prefix = true;
                rest = &rest[1..];
            }
        }
        out
    }
}

fn find(bytes: &[u8], what: &[u8]) -> Option<usize> {
    bytes.windows(what.len()).position(|part| part == what)
}

/// How much of the end of `bytes` could be the start of `what`.
fn cut(bytes: &[u8], what: &[u8]) -> usize {
    (1..what.len())
        .rev()
        .find(|n| bytes.ends_with(&what[..*n]))
        .unwrap_or(0)
}

/// How many bytes the first key takes, or `None` where its end has not been read.
fn key_length(bytes: &[u8]) -> Option<usize> {
    let length = match bytes {
        [0x1b] | [0x1b, b'[' | b'O'] | [] => return None,
        [0x1b, b'[', rest @ ..] => match rest.iter().position(|b| !(0x20..=0x3f).contains(b)) {
            Some(end) if (0x40..=0x7e).contains(&rest[end]) => end + 3,
            // Cut off by something else, which is a key of its own.
            Some(end) => end + 2,
            // A key is never this long, so what has no end is not one.
            None if bytes.len() < 32 => return None,
            None => bytes.len(),
        },
        [0x1b, b'O', ..] => 3,
        // Escape, and then a control key: Alt is not looked for there, because the prefix is one.
        [0x1b, 0x00..=0x1f, ..] => 1,
        [0x1b, ..] => 2,
        [first, ..] => match first {
            0xf0.. => 4,
            0xe0.. => 3,
            0xc0.. => 2,
            _ => 1,
        },
    };
    (length <= bytes.len()).then_some(length)
}

// --------------------------------------------------------------------------- the prefix

/// Ctrl-b, tmux's own.
pub const DEFAULT: u8 = 0x02;

/// A key as `C-a`, `^A` or `ctrl+a`, or one punctuation character. As the byte it sends.
///
/// Not a letter, a digit, Return, Tab or Escape, which could then hardly be typed.
pub fn byte_of(key: &str) -> Option<u8> {
    let key = key.trim();
    let lower = key.to_ascii_lowercase();
    let held = ["ctrl+", "ctrl-", "control+", "c-", "^"]
        .iter()
        .find_map(|start| lower.strip_prefix(start))
        .filter(|rest| !rest.is_empty());
    let byte = match held {
        Some("space" | "@") => 0,
        Some(rest) => match rest.as_bytes() {
            [c @ b'a'..=b'z'] => c - b'a' + 1,
            [c @ b'\\'..=b'_'] => c - b'@',
            _ => return None,
        },
        None => match key.as_bytes() {
            [c] if c.is_ascii_punctuation() => *c,
            _ => return None,
        },
    };
    (!matches!(byte, b'\t' | b'\r' | 0x1b)).then_some(byte)
}

/// The key as a person reads it.
pub fn name_of(prefix: u8) -> String {
    match prefix {
        0 => "Ctrl-Space".to_string(),
        1..=26 => format!("Ctrl-{}", char::from(prefix + b'a' - 1)),
        27..=31 => format!("Ctrl-{}", char::from(prefix + b'@')),
        _ => char::from(prefix).to_string(),
    }
}

/// The `prefix` a tmux configuration sets last, as it is written there.
///
/// shortcut: a file it sources and a condition are not followed; ask tmux itself if that matters.
fn from_tmux(conf: &str) -> Option<String> {
    conf.lines()
        .filter_map(|line| {
            let mut words = line.split_whitespace();
            if !matches!(words.next()?, "set" | "set-option") {
                return None;
            }
            let mut words = words.skip_while(|word| word.starts_with('-'));
            (words.next()? == "prefix").then(|| words.next())?
        })
        .next_back()
        .map(|key| key.trim_matches(['"', '\'']).replace("\\\\", "\\"))
}

/// The files tmux reads, in its order: a later one wins.
fn tmux_files() -> Vec<PathBuf> {
    let home = dirs::home_dir().unwrap_or_default();
    let config = std::env::var_os("XDG_CONFIG_HOME")
        .filter(|dir| !dir.is_empty())
        .map(PathBuf::from);
    [
        Some(home.join(".tmux.conf")),
        config.map(|dir| dir.join("tmux/tmux.conf")),
        Some(home.join(".config/tmux/tmux.conf")),
    ]
    .into_iter()
    .flatten()
    .collect()
}

/// The prefix, and a line to say where it is not simply Ctrl-b.
///
/// Tervin's setting, then the person's tmux.conf, then Ctrl-b. `--prefix` is before all three.
pub fn chosen(setting: Option<&str>) -> (u8, Option<String>) {
    let tmux = tmux_files()
        .iter()
        .filter_map(|file| read_bounded(file))
        .filter_map(|text| from_tmux(&text))
        .next_back();
    decide(setting, tmux.as_deref())
}

fn decide(setting: Option<&str>, tmux: Option<&str>) -> (u8, Option<String>) {
    let mut unusable = None;
    let sources = [(setting, "Tervin's settings"), (tmux, "your tmux.conf")];
    for (key, source) in sources {
        let Some(key) = key.map(str::trim).filter(|key| !key.is_empty()) else {
            continue;
        };
        if let Some(byte) = byte_of(key) {
            let from = format!("{} is the prefix, from {source}", name_of(byte));
            return (byte, Some(unusable.unwrap_or(from)));
        }
        let key = crate::macos::notify::program::clean_to(key, 20);
        unusable.get_or_insert(format!("`{key}` in {source} cannot be the prefix here"));
    }
    (DEFAULT, unusable)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn send(text: &[u8]) -> Typed {
        Typed::Send(text.to_vec())
    }
    fn command(key: &[u8]) -> Typed {
        Typed::Command(key.to_vec())
    }
    fn pasted(text: &[u8]) -> Typed {
        Typed::Pasted(text.to_vec())
    }

    #[test]
    fn keys_reach_the_pane_unchanged_and_the_prefix_twice_sends_itself() {
        let mut keys = Keys::new(2);
        let all = "ls é\r\x1b[A\x1bOB\x1bx\x03\x7f".as_bytes();
        assert_eq!(keys.read(all), [send(all)]);
        assert_eq!(
            keys.read(b"a\x02cb"),
            [send(b"a"), command(b"c"), send(b"b")]
        );
        assert_eq!(keys.read(b"\x02\x02d"), [send(b"\x02"), send(b"d")]);
        assert_eq!(keys.read(b"\x02"), []);
        assert_eq!(keys.read("é".as_bytes()), [command("é".as_bytes())]);
        assert_eq!(
            keys.read(b"\x02\x1b[1;5Cx"),
            [command(b"\x1b[1;5C"), send(b"x")]
        );
        assert_eq!(keys.read(b"\x02\x1bOA"), [command(b"\x1bOA")]);
    }

    #[test]
    fn a_prefix_in_a_paste_is_text_however_the_paste_is_cut_into_reads() {
        let whole = b"a\x1b[200~x\x02&y\x1b[31m\x1b[201~b\x02c";
        for size in 1..=whole.len() {
            let mut keys = Keys::new(2);
            let mut text = Vec::new();
            let mut commands = Vec::new();
            let mut sent = Vec::new();
            for typed in whole.chunks(size).flat_map(|part| keys.read(part)) {
                match typed {
                    Typed::Pasted(part) => text.extend(part),
                    Typed::Command(key) => commands.push(key),
                    Typed::Send(part) => sent.extend(part),
                    Typed::PasteStarts | Typed::PasteEnds => {}
                }
            }
            assert_eq!(text, b"x\x02&y\x1b[31m", "{size}");
            assert_eq!(commands, [b"c"], "{size}");
            assert_eq!(sent, b"ab", "{size}");
        }
    }

    #[test]
    fn escape_alone_is_held_only_until_nothing_follows() {
        let mut keys = Keys::new(2);
        assert_eq!(keys.read(b"\x1b"), []);
        assert!(keys.holds());
        assert_eq!(keys.flush(), [send(b"\x1b")]);
        assert_eq!(keys.flush(), []);
        assert_eq!(keys.read(b"\x02\x1b"), []);
        assert_eq!(keys.flush(), [command(b"\x1b")]);
        assert_eq!(keys.read(b"x"), [send(b"x")]);
        assert_eq!(
            keys.read(b"\x1b[200~x\x1b"),
            [Typed::PasteStarts, pasted(b"x")]
        );
        assert!(!keys.holds());
        assert_eq!(keys.read(b"\x1b[201~"), [pasted(b"\x1b"), Typed::PasteEnds]);
    }

    #[test]
    fn a_paste_whose_first_bytes_came_late_is_still_no_command() {
        for cut in 1..PASTE.len() {
            let mut keys = Keys::new(b'#');
            let mut typed = keys.read(&PASTE[..cut]);
            if keys.holds() {
                typed.extend(keys.flush());
            }
            typed.extend(keys.read(&[&PASTE[cut..], b"#xy\x1b[201~#d"].concat()));
            let rest = [
                Typed::PasteStarts,
                pasted(b"#xy"),
                Typed::PasteEnds,
                command(b"d"),
            ];
            assert!(typed.ends_with(&rest), "{cut}: {typed:?}");
            assert!(typed.len() <= rest.len() + 1, "{cut}: {typed:?}");
        }
    }

    #[test]
    fn a_prefix_that_is_a_sign_is_not_found_inside_another_key() {
        let mut keys = Keys::new(b';');
        let all = b"\x1b[1;5C\x1b;\x1b[200;1;2~";
        assert_eq!(keys.read(all), [send(all)]);
        for cut in 1..6 {
            let mut keys = Keys::new(b';');
            let mut typed = keys.read(&all[..cut]);
            typed.extend(keys.read(&all[cut..6]));
            let sent = typed.iter().flat_map(|one| match one {
                Typed::Send(part) => part.clone(),
                other => panic!("{cut}: {other:?}"),
            });
            assert_eq!(sent.collect::<Vec<_>>(), &all[..6], "{cut}");
        }
        assert_eq!(keys.read(b";5"), [command(b"5")]);
        // Escape and the prefix at once, as a slow line has them.
        assert_eq!(
            Keys::new(2).read(b"\x1b\x02d"),
            [send(b"\x1b"), command(b"d")]
        );
    }

    #[test]
    fn a_key_is_read_as_tmux_and_as_tervin_write_it() {
        for (written, byte) in [
            ("C-a", Some(1)),
            ("^A", Some(1)),
            ("ctrl+a", Some(1)),
            ("Ctrl-B", Some(2)),
            ("C-Space", Some(0)),
            ("C-\\", Some(0x1c)),
            ("`", Some(b'`')),
            ("M-a", None),
            ("a", None),
            ("1", None),
            ("C-m", None),
            ("C-i", None),
            ("C-[", None),
            ("F1", None),
            ("C-", None),
            ("", None),
        ] {
            assert_eq!(byte_of(written), byte, "{written}");
        }
        assert_eq!(
            [0, 1, 0x1c, b'`'].map(name_of),
            ["Ctrl-Space", "Ctrl-a", "Ctrl-\\", "`"]
        );
    }

    #[test]
    fn tervins_setting_is_before_tmux_conf_and_one_that_cannot_be_used_is_named() {
        let conf = "# set -g prefix C-x\nset -g prefix C-s\nset-option -g prefix 'C-a'\n\
                    set -g prefix2 C-q\nbind C-a send-prefix\n";
        assert_eq!(from_tmux(conf).as_deref(), Some("C-a"));
        assert_eq!(decide(Some("ctrl+t"), Some("C-a")).0, 0x14);
        let (byte, said) = decide(Some(" "), Some("C-a"));
        assert_eq!(byte, 1);
        assert_eq!(
            said.as_deref(),
            Some("Ctrl-a is the prefix, from your tmux.conf")
        );
        let (byte, said) = decide(Some("M-a"), Some("C-a"));
        assert_eq!(byte, 1);
        assert!(said.unwrap().contains("`M-a` in Tervin's settings cannot"));
        assert_eq!(decide(None, None), (DEFAULT, None));
    }
}
