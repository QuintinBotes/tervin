//! A pane drawn in a part of somebody else's terminal: `tervin attach` with splits (#1031).
//!
//! The pane's bytes go into the same model the daemon keeps ([`Screen`]), and what comes out is
//! its cells. Nothing a program writes passes through: [`plain_and_styled`] keeps printable
//! characters, `CSI … m` and a step to the right, so no title, clipboard write, link, query or mode can reach the
//! terminal this is drawn in, whatever the library's formatter writes.
//!
//! What a program asks its terminal is answered by the model, and only on [`View::feed`]'s
//! return: the caller knows whether another viewer answers already.

use crate::daemon::screen::{Screen, MAX_SIDE};
use crate::daemon::vt::{MODE_BRACKETED_PASTE, MODE_CURSOR_KEYS, MODE_CURSOR_VISIBLE, MODE_KEYPAD};

/// Longest one row may be, styled. A thousand cells of truecolor text is under 50 KB, and a cell
/// can hold a pile of combining marks. A longer row is drawn empty.
const MAX_ROW_BYTES: usize = 256 * 1024;

/// What the keys a person types, and the cursor they see, depend on.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Modes {
    pub cursor_keys: bool,
    pub keypad: bool,
    pub bracketed_paste: bool,
    /// The DECSCUSR number a program asked for, or 0.
    pub cursor_shape: u8,
}

/// One pane's screen, at the size the pane has.
pub struct View(Screen);

impl View {
    pub fn new(cols: u16, rows: u16) -> Self {
        // The replay states how the pane measures text, ahead of any of it.
        Self(Screen::new(cols, rows, false))
    }

    /// Take output, and give back what the terminal answers to it.
    pub fn feed(&mut self, bytes: &[u8]) -> Vec<u8> {
        let mut answers = Vec::new();
        self.0.feed_answering(bytes, &mut answers);
        only_reports(&answers)
    }

    pub fn resize(&mut self, cols: u16, rows: u16) {
        self.0.resize(cols, rows);
    }

    pub fn size(&self) -> (u16, u16) {
        self.0.size()
    }

    /// Why there is no screen to draw, if there is none.
    pub fn failed(&self) -> Option<&str> {
        self.0.terminal.as_ref().err().map(String::as_str)
    }

    /// The first `cols` cells of `count` rows from `top`, each safe to write to a terminal where
    /// the cells are blank: text, `CSI … m` and `CSI n C`, which steps over blanks.
    pub fn rows(&self, top: u16, count: u16, cols: u16) -> Vec<String> {
        let (all, last) = (self.size().0, self.size().1);
        (top..top.saturating_add(count).min(last))
            .map(|y| {
                self.0
                    .terminal
                    .as_ref()
                    .ok()
                    .and_then(|terminal| terminal.row(y, cols.min(all).max(1), MAX_ROW_BYTES).ok())
                    .map(|row| plain_and_styled(&row))
                    .unwrap_or_default()
            })
            .collect()
    }

    /// Where the cursor is, from the top left, and whether it is shown.
    pub fn cursor(&self) -> ((u16, u16), bool) {
        let Ok(terminal) = &self.0.terminal else {
            return ((0, 0), false);
        };
        (
            terminal.cursor().unwrap_or_default(),
            terminal.mode(MODE_CURSOR_VISIBLE).unwrap_or(true),
        )
    }

    pub fn modes(&self) -> Modes {
        let on = |mode| {
            let terminal = self.0.terminal.as_ref().ok();
            terminal.is_some_and(|terminal| terminal.mode(mode).unwrap_or(false))
        };
        Modes {
            cursor_keys: on(MODE_CURSOR_KEYS),
            keypad: on(MODE_KEYPAD),
            bracketed_paste: on(MODE_BRACKETED_PASTE),
            cursor_shape: self.0.cursor_shape().min(6),
        }
    }
}

/// The printable characters of `bytes`, its `CSI … m` and its `CSI n C`. Every other sequence goes
/// whole, and every other control character.
///
/// The formatter writes coloured blanks as `CSI n X` and `CSI n C`. Those come out as spaces,
/// because not every terminal erases in the colour that is set.
fn plain_and_styled(bytes: &[u8]) -> String {
    let text = String::from_utf8_lossy(bytes);
    let mut out = String::with_capacity(text.len());
    let mut rest = text.as_ref();
    // Blanks just written as spaces, which the step that follows them would pass twice.
    let mut drawn = 0;
    while let Some(first) = rest.chars().next() {
        if first != '\x1b' {
            if !first.is_control() {
                out.push(first);
            }
            rest = &rest[first.len_utf8()..];
            continue;
        }
        let after = &rest[1..];
        if let Some(csi) = after.strip_prefix('[') {
            let end = csi
                .find(|c: char| !matches!(c, ' '..='?'))
                .unwrap_or(csi.len());
            let style = |c: char| c.is_ascii_digit() || matches!(c, ';' | ':');
            // No row is longer, so a larger number is not the formatter's.
            let steps = csi[..end]
                .parse()
                .ok()
                .filter(|n| *n <= usize::from(MAX_SIDE));
            match (csi[end..].chars().next(), steps) {
                (Some('m'), _) if csi[..end].chars().all(style) => {
                    out.push_str(&rest[..end + 3]);
                }
                (Some('X'), Some(n)) => {
                    out.extend(std::iter::repeat_n(' ', n));
                    drawn = n;
                }
                (Some('C'), Some(n)) if n != std::mem::take(&mut drawn) => {
                    out.push_str(&rest[..end + 3]);
                }
                _ => {}
            }
            let last = csi[end..].chars().next().map_or(0, char::len_utf8);
            rest = &csi[end + last..];
        } else if after.starts_with([']', 'P', '_', '^', 'X']) {
            // To its end: `BEL`, or `ESC \`. One that has none takes the rest of the row.
            let bell = after.find('\x07').map(|at| at + 1);
            let st = after.find("\x1b\\").map(|at| at + 2);
            let end = match (bell, st) {
                (Some(bell), Some(st)) => bell.min(st),
                (bell, st) => bell.or(st).unwrap_or(after.len()),
            };
            rest = &after[end..];
        } else {
            // Its other bytes are controls or one final character, and are dropped with it.
            let end = after
                .find(|c: char| !matches!(c, ' '..='/'))
                .unwrap_or(after.len());
            let last = after[end..].chars().next().map_or(0, char::len_utf8);
            rest = &after[end + last..];
        }
    }
    out
}

/// The answers that are a `CSI` of numbers and separators.
///
/// The rest can carry text a program chose, and would be typed at whatever reads next. And not
/// the kitty keyboard's report: it would say keys are spelled out, and they are not.
fn only_reports(answers: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    for part in answers.split(|byte| *byte == 0x1b).skip(1) {
        let Some((last, numbers)) = part.strip_prefix(b"[").and_then(<[u8]>::split_last) else {
            continue;
        };
        let said = numbers
            .iter()
            .all(|b| b.is_ascii_digit() || matches!(b, b';' | b'?' | b'>' | b'$'));
        if said && matches!(last, b'c' | b'n' | b'R' | b'y') {
            out.push(0x1b);
            out.extend_from_slice(part);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_a_pane_prints_is_drawn_as_cells_and_none_of_its_sequences_come_out() {
        let mut view = View::new(20, 3);
        view.feed(
            b"\x1b]0;title\x07\x1b]52;c;aGk=\x07\x1b[?1000h\x1b[?1049h\x1b[31mred\x1b[0m \
              \x1b]8;;https://example.com\x1b\\link\x1b]8;;\x1b\\\r\nsecond \xe4\xbd\xa0",
        );
        let rows = view.rows(0, 3, 20);
        let all = rows.concat();
        assert!(all.contains("red") && all.contains("link"), "{rows:?}");
        assert!(rows[1].starts_with("second 你"), "{rows:?}");
        assert!(
            all.contains("\x1b[31m") || all.contains("\x1b[38;5;1m"),
            "{rows:?}"
        );
        for (at, _) in all.match_indices('\x1b') {
            let rest = &all[at + 1..];
            let end = rest.find(|c: char| c.is_ascii_alphabetic());
            assert!(
                matches!(end.map(|end| &rest[end..=end]), Some("m" | "C")),
                "{rows:?}"
            );
        }
        for gone in ["title", "aGk=", "example.com", "1000", "1049"] {
            assert!(!all.contains(gone), "{gone} is in {rows:?}");
        }
    }

    #[test]
    fn a_row_keeps_the_blanks_a_program_coloured_and_is_cut_where_asked() {
        let mut view = View::new(10, 2);
        view.feed(b"abcdefghij\x1b[2;1H\x1b[44m\x1b[K");
        assert_eq!(view.rows(0, 1, 4), ["abcd"]);
        let row = &view.rows(1, 1, 10)[0];
        assert_eq!(row.matches(' ').count(), 10, "{row:?}");
        assert!(row.contains("\x1b["), "{row:?}");
    }

    #[test]
    fn only_text_and_styles_pass_the_filter() {
        for (given, kept) in [
            (
                "a\x1b[1;38:2::1:2:3mb\x1b[0m",
                "a\x1b[1;38:2::1:2:3mb\x1b[0m",
            ),
            ("a\x1b[3X\x1b[3Cb\x1b[2Cc", "a   b\x1b[2Cc"),
            ("a\x1b[9999Cb\x1b[9999Xc\x1b[1;2Cd\x1b[2Ae", "abcde"),
            ("a\x1b[2Jb\x1b[?25lc\x1b[>4;1mc", "abcc"),
            ("a\x1b]0;x\x07b\x1b]52;c;eA==\x1b\\c", "abc"),
            ("a\x1bP$q\x1b\\b\x1b_Gx\x1b\\c", "abc"),
            ("a\x07\x08\r\n\u{9b}31mb", "a31mb"),
            ("a\x1bcb\x1b(0c\x1b7d", "abcd"),
            ("a\x1b", "a"),
            ("a\x1b[", "a"),
            ("a\x1b[3", "a"),
            ("a\x1b]0;never ends", "a"),
            ("a\x1b[é b", "a b"),
        ] {
            assert_eq!(plain_and_styled(given.as_bytes()), kept, "{given:?}");
        }
    }

    #[test]
    fn a_question_is_answered_and_never_with_text_the_pane_chose() {
        let mut view = View::new(20, 5);
        assert_eq!(view.feed(b"\x1b[2;3H\x1b[6n"), b"\x1b[2;3R");
        assert!(view.feed(b"\x1b[c").starts_with(b"\x1b[?6"));
        // A mode, in one sequence that is read in two pieces.
        assert_eq!(view.feed(b"\x1b[?20"), b"");
        assert_eq!(view.feed(b"04$p"), b"\x1b[?2004;2$y");
        // The title, a setting, the name and the spelled-out keyboard.
        view.feed(b"\x1b]2;rm -rf\x07");
        for asked in ["\x1b[21t", "\x1bP$qm\x1b\\", "\x1b[>q", "\x1b[?u", "\x05"] {
            assert_eq!(view.feed(asked.as_bytes()), b"", "{asked:?}");
        }
        assert_eq!(
            only_reports(b"\x1b]l;x\x1b\\\x1b[?1;2c\x1b[ls\r"),
            b"\x1b[?1;2c"
        );
    }

    #[test]
    fn the_modes_the_keys_depend_on_are_read_from_the_pane() {
        let mut view = View::new(20, 5);
        assert_eq!(view.modes(), Modes::default());
        assert!(view.cursor().1);
        view.feed(b"\x1b[?1h\x1b=\x1b[?2004h\x1b[5 q\x1b[?25l\x1b[3;4H");
        let all = Modes {
            cursor_keys: true,
            keypad: true,
            bracketed_paste: true,
            cursor_shape: 5,
        };
        assert_eq!(view.modes(), all);
        assert_eq!(view.cursor(), ((3, 2), false));
    }
}
