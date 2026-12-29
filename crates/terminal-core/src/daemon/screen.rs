//! A pane's screen, kept in the daemon so a window attaching later is given it back.
//!
//! One terminal per pane is fed the bytes the pane's subscribers are sent, off to the
//! side: live output still reaches the window exactly as the program wrote it, and the
//! OSC scanner in `osc.rs` is still what finds every signal. Only a replay is made from
//! this. It is written as escape sequences, so it travels as ordinary output and the
//! window needs no second decoder.
//!
//! ### What a replay is made of
//!
//! The shell's screen with its history, then the full-screen program's over it if one is
//! up, so leaving the program shows the shell where it was. The library's own formatter
//! writes each; what this file adds is what the formatter does not do:
//!
//! - it only reaches the screen on display, so the shell's is read from a copy that has
//!   been taken off the alternate one;
//! - it assumes a terminal in its starting state, so [`BETWEEN_SCREENS`] puts one back
//!   there between the two;
//! - it does not write the cursor's shape, which [`Watch`] reads on the way past.
//!
//! ### A model that failed says so and steps aside
//!
//! Any error leaves [`Screen::replay`] with a reason instead of a screen, and the pane
//! falls back to the bytes `server.rs` keeps for every pane whatever happens here.
//!
//! ### What it costs the pane
//!
//! A replay is made under the pane's lock, so its output waits. That is under a
//! millisecond for a pane at a prompt and about 20 ms for the heaviest that can be sent,
//! which `the_heaviest_pane_holds_its_output_up_for_less_than_a_tenth_of_a_second`
//! measures. Were it more, the formatting would have to be done on a copy.
//!
//! macOS only, which is where Tervin runs and where upstream's prebuilt library is
//! linked from. Elsewhere every pane is answered from its bytes.

/// A pane rebuilt for one attach.
pub(super) struct ScreenReplay {
    pub bytes: Vec<u8>,
    /// Whether it leaves the window on the alternate screen.
    pub alternate: bool,
    /// The start of an escape sequence or character whose end the pane has not written
    /// yet. Owed to the window after everything else, directly ahead of live output.
    pub unfinished: Vec<u8>,
    /// What the pane wrote that `bytes` does not hold.
    pub missing: Option<String>,
}

#[cfg(target_os = "macos")]
pub(super) use model::{Screen, MAX_SIDE};
#[cfg(not(target_os = "macos"))]
pub(super) use none::Screen;

#[cfg(all(test, target_os = "macos"))]
mod tests;

#[cfg(not(target_os = "macos"))]
mod none {
    use super::ScreenReplay;

    /// No model on this system, so every replay is the pane's bytes.
    pub struct Screen;

    impl Screen {
        pub fn new(_cols: u16, _rows: u16, _graphemes: bool) -> Self {
            Self
        }
        pub fn feed(&mut self, _bytes: &[u8]) {}
        pub fn resize(&mut self, _cols: u16, _rows: u16) {}
        /// No reason, because nothing failed: this is what the daemon does here.
        pub fn replay(&self) -> Result<ScreenReplay, Option<String>> {
            Err(None)
        }
    }
}

#[cfg(target_os = "macos")]
mod model {
    use super::ScreenReplay;
    use crate::daemon::vt::{Format, Terminal, VtError};

    /// Fewest lines of history kept for a pane that has written that many.
    ///
    /// The memory decision (#336): a pane that has filled this costs about 1.6 MiB at 120
    /// columns, so fifty of them cost about 80 MiB, and xterm's own 10,000 would cost ten
    /// times that.
    const HISTORY_LINES: usize = 1_000;

    /// Cells in one page of the library's history, rounded up.
    ///
    /// Past its limit the library drops a whole page, so a limit of exactly
    /// [`HISTORY_LINES`] would leave a pane 40 columns wide with one line. This much is
    /// asked for on top, measured from 1.1.0:
    /// `a_thousand_lines_are_kept_at_any_width_and_a_full_pane_costs_a_mebibyte_or_two`
    /// fails if a later version's pages are larger.
    const PAGE_CELLS: usize = 48_000;

    /// Longest side of a pane that is modelled, in cells.
    ///
    /// A size arrives over the socket as two `u16`s, and a grid of that many cells would be
    /// tens of gigabytes. No display shows a thousand columns of readable text, and at
    /// this size the history above is still about 10 MB.
    pub(in crate::daemon) const MAX_SIDE: u16 = 1_000;

    /// Longest unfinished escape sequence kept, so a window attaching inside one gets its
    /// start. Large enough for a picture sent in one sequence, and only held while the
    /// sequence is open.
    const MAX_UNFINISHED_BYTES: usize = 1024 * 1024;

    /// Most bytes one replay may be, with the unfinished sequence that follows it.
    ///
    /// A client's queue holds 8 MiB and is hung up on past that, and when a window asks
    /// for its panes one after another, one pane's replay can still be queued as the next is
    /// added. Two of these leave room for live output beside them. An ordinary pane's is
    /// a few hundred KiB; what reaches this is a screen of truecolor cells a thousand
    /// lines deep.
    pub(super) const MAX_SCREEN_BYTES: usize = 3 * 1024 * 1024;

    /// Most bytes a pane under a full-screen program may take to copy.
    ///
    /// Truecolor on both screens takes 12 MiB at a thousand columns by sixty rows, and the
    /// copy made from it as much again and half more, for as long as one attach takes. Only
    /// a pane of close to a million cells passes this, and its program is sent alone.
    const MAX_COPY_BYTES: usize = 16 * 1024 * 1024;

    /// Take a copy off the alternate screen, whichever of its three modes put it there.
    /// The first restores the shell's cursor, and after it the other two only clear
    /// their flag, which the formatter would otherwise write back.
    const LEAVE_ALTERNATE: &[u8] = b"\x1b[?1049l\x1b[?1047l\x1b[?47l";

    /// Onto the alternate screen, and back to a terminal's starting state on it.
    ///
    /// Entered here, before anything is reset, because entering is what saves the shell's
    /// cursor and pen for when the program quits. The rest are the things the shell's half
    /// may have set that would misplace or colour the program's: origin mode, insert mode,
    /// margins, scroll region, pen, link, protection and character sets. The program's own
    /// half writes back whichever of them it uses.
    const BETWEEN_SCREENS: &[u8] =
        b"\x1b[?1049h\x1b[?6l\x1b[4l\x1b[?69l\x1b[r\x1b[0m\x1b]8;;\x1b\\\x1b[0\"q\x1b(B\x1b)B\x0f\x1b[2J\x1b[H";

    pub struct Screen {
        /// The model, or why this pane no longer has one.
        pub(in crate::daemon) terminal: Result<Terminal, String>,
        size: (u16, u16),
        /// Whether a reset leaves the pane measuring by grapheme cluster.
        graphemes: bool,
        /// Whether history has been seen reaching [`HISTORY_LINES`]. Remembered, because
        /// a wider window rejoins wrapped lines and can bring the count back under it.
        filled: bool,
        watch: Watch,
    }

    impl Screen {
        /// `graphemes` is how the pane was opened to measure text ([`PtyConfig::graphemes`]).
        ///
        /// [`PtyConfig::graphemes`]: crate::pty::PtyConfig::graphemes
        pub fn new(cols: u16, rows: u16, graphemes: bool) -> Self {
            let size = (cols.max(1), rows.max(1));
            let terminal = modelled(size).and_then(|()| {
                Terminal::new(size.0, size.1, history_limit(size.0), MAX_UNFINISHED_BYTES)
                    .and_then(|terminal| terminal.set_graphemes(graphemes).map(|()| terminal))
                    .map_err(|err| err.to_string())
            });
            Self {
                terminal,
                size,
                graphemes,
                filled: false,
                watch: Watch::default(),
            }
        }

        /// Take what the pane just wrote, after it has gone to everyone watching.
        pub fn feed(&mut self, bytes: &[u8]) {
            let Ok(terminal) = &mut self.terminal else {
                return;
            };
            self.watch.read(bytes);
            terminal.feed(bytes);
            self.filled |= has_filled(terminal);
        }

        /// Follow the pane to the size its program has been told.
        pub fn resize(&mut self, cols: u16, rows: u16) {
            let size = (cols.max(1), rows.max(1));
            if size == self.size {
                return;
            }
            let narrower = size.0 < self.size.0;
            self.size = size;
            let Ok(terminal) = &mut self.terminal else {
                return;
            };
            let limit = history_limit(size.0);
            let resized = modelled(size).and_then(|()| {
                // Room first when it is about to be needed, and given up only once it is
                // not: a narrower pane wraps the same history into more lines.
                if narrower {
                    terminal.keep_lines(limit).map_err(|err| err.to_string())?;
                }
                terminal
                    .resize(size.0, size.1)
                    .and_then(|()| terminal.keep_lines(limit))
                    .map_err(|err| err.to_string())
            });
            self.filled |= has_filled(terminal);
            // Dropped rather than kept at the old size, where every later cursor move
            // would land in the wrong place.
            if let Err(reason) = resized {
                self.terminal = Err(reason);
            }
        }

        /// Take what the pane wrote, and what the library answers to it. For `view.rs`: the
        /// daemon's own screens answer nothing.
        pub fn feed_answering(&mut self, bytes: &[u8], answers: &mut Vec<u8>) {
            let Ok(terminal) = &mut self.terminal else {
                return;
            };
            self.watch.read(bytes);
            if let Err(why) = terminal.feed_answering(bytes, answers) {
                self.terminal = Err(why.to_string());
            }
        }

        /// The last cursor shape a program asked for, by its DECSCUSR number.
        pub fn cursor_shape(&self) -> u8 {
            self.watch.cursor_shape.unwrap_or(0)
        }

        pub fn size(&self) -> (u16, u16) {
            self.size
        }

        /// The pane as it stands, or why it cannot be given.
        pub fn replay(&self) -> Result<ScreenReplay, Option<String>> {
            let terminal = self.terminal.as_ref().map_err(|why| Some(why.clone()))?;
            self.rebuild(terminal).map_err(|err| Some(err.to_string()))
        }

        fn rebuild(&self, terminal: &Terminal) -> Result<ScreenReplay, VtError> {
            if terminal.damaged()? {
                return Err(VtError::Damaged);
            }
            let mut missing = Vec::new();
            let unfinished = terminal.unfinished().unwrap_or_else(|_| {
                missing.push(format!(
                    "the pane is part-way through an escape sequence longer than the {} KiB the \
                     daemon keeps of one, so the rest of it may show as text",
                    MAX_UNFINISHED_BYTES / 1024
                ));
                Vec::new()
            });
            let shape = match self.watch.cursor_shape {
                Some(shape) => format!("\x1b[{shape} q"),
                None => String::new(),
            };
            // Ahead of any text, because it decides the cells the text takes. The window keeps
            // the first as what a reset goes back to.
            let widths = match (self.graphemes, terminal.graphemes()?) {
                (false, false) => String::new(),
                (reset, now) => measuring(reset) + &measuring(now),
            };
            // What the parts that are always sent leave for the rest.
            let left = |used: usize| {
                MAX_SCREEN_BYTES.saturating_sub(used + widths.len() + unfinished.len())
            };

            let alternate = terminal.alternate()?;
            let mut bytes;
            if alternate {
                let around = BETWEEN_SCREENS.len() + shape.len();
                let program = terminal.format(Format::Vt, 0, left(around))?;
                // The program's screen is the one on display, so it is not held up by the
                // one it covers.
                bytes = terminal
                    .copy(MAX_COPY_BYTES)
                    .and_then(|mut shell| {
                        shell.feed(LEAVE_ALTERNATE);
                        self.newest(&shell, left(around + program.len()), &mut missing)
                    })
                    .or_else(|err| match err {
                        VtError::TooLarge => {
                            missing.push(
                                "the screen under the one on display was too large to send with it"
                                    .to_string(),
                            );
                            Ok(Vec::new())
                        }
                        err => Err(err),
                    })?;
                bytes.extend_from_slice(BETWEEN_SCREENS);
                bytes.extend_from_slice(&program);
            } else {
                bytes = self.newest(terminal, left(shape.len()), &mut missing)?;
            }
            bytes.extend_from_slice(shape.as_bytes());
            bytes.splice(0..0, widths.into_bytes());

            if self.watch.pictures {
                missing.push(
                    "image or file data was seen in this pane's output, and the daemon keeps none"
                        .to_string(),
                );
            }
            if self.watch.saved_cursor {
                missing.push(
                    "a program saved a cursor position to come back to, and the daemon cannot \
                     read it"
                        .to_string(),
                );
            }
            if terminal.recoloured()? {
                missing.push(
                    "a program changed the terminal's own colours, and that was not kept"
                        .to_string(),
                );
            }
            Ok(ScreenReplay {
                bytes,
                alternate,
                unfinished,
                missing: (!missing.is_empty()).then(|| missing.join("; ")),
            })
        }

        /// A screen with as much of its newest history as fits in `room`.
        fn newest(
            &self,
            terminal: &Terminal,
            room: usize,
            missing: &mut Vec<String>,
        ) -> Result<Vec<u8>, VtError> {
            match terminal.format(Format::Vt, 0, room) {
                Err(VtError::TooLarge) => {}
                whole => {
                    if self.filled || has_filled(terminal) {
                        missing.push(format!(
                            "the daemon keeps at least the last {HISTORY_LINES} lines of each pane, \
                             and may have dropped older ones"
                        ));
                    }
                    return whole;
                }
            }
            // Rows cost anything from two bytes to forty a cell, so how many fit is found
            // and not worked out: `skip` leaves few enough, and `over` too many.
            let history = terminal.history()?;
            let (mut over, mut skip) = (0, history);
            let mut newest = terminal.format(Format::Vt, skip, room)?;
            while skip - over > 1 {
                let half = over + (skip - over) / 2;
                match terminal.format(Format::Vt, half, room) {
                    Ok(more) => (newest, skip) = (more, half),
                    Err(VtError::TooLarge) => over = half,
                    Err(err) => return Err(err),
                }
            }
            missing.push(format!(
                "only the newest {} of the {history} lines above this pane's screen fit in the {} \
                 MiB sent on a reattach",
                history - skip,
                MAX_SCREEN_BYTES / (1024 * 1024)
            ));
            Ok(newest)
        }
    }

    fn measuring(graphemes: bool) -> String {
        format!("\x1b[?2027{}", if graphemes { 'h' } else { 'l' })
    }

    /// What the library is asked to keep, so that dropping a page leaves [`HISTORY_LINES`].
    fn history_limit(cols: u16) -> usize {
        // Pages stop growing taller somewhere below any width text is read at.
        HISTORY_LINES + PAGE_CELLS / usize::from(cols.max(20))
    }

    /// Whether the history has reached the length where some may have been dropped.
    ///
    /// The alternate screen has none, so this says no while a program holds the pane,
    /// which is why the flag it sets is never cleared by it.
    fn has_filled(terminal: &Terminal) -> bool {
        terminal.history().is_ok_and(|rows| rows >= HISTORY_LINES)
    }

    fn modelled((cols, rows): (u16, u16)) -> Result<(), String> {
        if cols <= MAX_SIDE && rows <= MAX_SIDE {
            Ok(())
        } else {
            Err(format!(
                "it is {cols} by {rows} cells, and the daemon models panes up to {MAX_SIDE} on a side"
            ))
        }
    }

    /// Longest start of a sequence [`Watch`] looks at to know what it is. What needs the
    /// room is the list of keys a kitty graphics command opens with.
    const MAX_INTRODUCER: usize = 128;

    /// What the model cannot be asked for afterwards, read off the bytes on the way in.
    #[derive(Default)]
    struct Watch {
        /// Whether anything in the form pictures are sent in went past since the terminal
        /// was last reset. The model is text, so it is lost, and a replay has to say so.
        /// Not whether one was drawn: the same forms carry files, and can be given up on.
        pictures: bool,
        /// Whether a program has saved the cursor. The library holds where and does not
        /// say, so it is lost too.
        saved_cursor: bool,
        /// The last cursor shape a program asked for, by its DECSCUSR number.
        cursor_shape: Option<u8>,
        /// An introducer a chunk ended inside.
        held: Vec<u8>,
    }

    enum Introducer {
        Picture,
        CursorShape(u8),
        SavedCursor,
        Reset,
        Unfinished,
        Other,
    }

    impl Watch {
        fn read(&mut self, bytes: &[u8]) {
            let joined;
            let bytes = if self.held.is_empty() {
                bytes
            } else {
                self.held.extend_from_slice(bytes);
                joined = std::mem::take(&mut self.held);
                &joined
            };
            let mut from = 0;
            while let Some(at) = bytes[from..].iter().position(|byte| *byte == 0x1b) {
                let start = from + at;
                from = start + 1;
                match introducer(&bytes[from..]) {
                    Introducer::Picture => self.pictures = true,
                    // Zero is the window's own shape, which is what it starts with.
                    Introducer::CursorShape(shape) => {
                        self.cursor_shape = (shape != 0).then_some(shape);
                    }
                    Introducer::SavedCursor => self.saved_cursor = true,
                    Introducer::Reset => *self = Self::default(),
                    Introducer::Unfinished => self.held = bytes[start..].to_vec(),
                    Introducer::Other => {}
                }
            }
        }
    }

    /// What the bytes after an escape begin.
    fn introducer(bytes: &[u8]) -> Introducer {
        let bytes = &bytes[..bytes.len().min(MAX_INTRODUCER)];
        let ran_out = |matched: bool| match matched && bytes.len() < MAX_INTRODUCER {
            true => Introducer::Unfinished,
            false => Introducer::Other,
        };
        let Some((first, rest)) = bytes.split_first() else {
            return Introducer::Unfinished;
        };
        let numbers = rest
            .iter()
            .take_while(|byte| byte.is_ascii_digit() || **byte == b';')
            .count();
        match first {
            b'c' => Introducer::Reset,
            b'7' => Introducer::SavedCursor,
            // Kitty's graphics. A program asking whether pictures work, or deleting one,
            // has drawn nothing.
            b'_' => match rest.split_first() {
                None => Introducer::Unfinished,
                Some((b'G', keys)) => {
                    match keys.iter().position(|byte| matches!(byte, b';' | 0x1b)) {
                        None if bytes.len() < MAX_INTRODUCER => Introducer::Unfinished,
                        end => {
                            let keys = &keys[..end.unwrap_or(keys.len())];
                            let mut keys = keys.split(|byte| *byte == b',');
                            match keys.any(|key| matches!(key, b"a=q" | b"a=d")) {
                                true => Introducer::Other,
                                false => Introducer::Picture,
                            }
                        }
                    }
                }
                Some(_) => Introducer::Other,
            },
            // iTerm2's, whole or in parts.
            b']' => {
                let starts = [&b"1337;File="[..], b"1337;MultipartFile="];
                if starts.iter().any(|start| rest.starts_with(start)) {
                    return Introducer::Picture;
                }
                ran_out(starts.iter().any(|start| start.starts_with(rest)))
            }
            // Sixel.
            b'P' => match rest.get(numbers) {
                Some(b'q') => Introducer::Picture,
                Some(_) => Introducer::Other,
                None => ran_out(true),
            },
            b'[' if rest.starts_with(b"s") || rest.starts_with(b"?1048h") => {
                Introducer::SavedCursor
            }
            b'[' if b"?1048h".starts_with(rest) => ran_out(true),
            b'[' => match (rest.get(numbers), rest.get(numbers + 1)) {
                (Some(b' '), Some(b'q')) => {
                    let shape = std::str::from_utf8(&rest[..numbers]).unwrap_or_default();
                    Introducer::CursorShape(shape.parse().unwrap_or(0))
                }
                (None, _) | (Some(b' '), None) => ran_out(true),
                _ => Introducer::Other,
            },
            _ => Introducer::Other,
        }
    }
}
