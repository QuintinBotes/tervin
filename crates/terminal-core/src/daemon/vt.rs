//! The part of libghostty-vt 1.1.0's C interface the daemon uses, and a safe handle
//! over it.
//!
//! Declared by hand against the 1.1.0 headers rather than generated: it is seventeen
//! functions, and upstream's 1.x promise is that a release only adds to them. What a
//! replay is made of is decided in `screen.rs`; this file only says what the library
//! was asked and whether it answered.
//!
//! ### The daemon never answers a program
//!
//! The library replies to a query, a device attribute request or a cursor report only
//! through a callback installed with `GHOSTTY_TERMINAL_OPT_WRITE_PTY`. The daemon installs
//! none: the window's own xterm answers those, and a second answer would arrive at the
//! program as typing. [`Terminal::feed_answering`] installs one for the length of one write,
//! for `view.rs`, whose panes no window may be showing (#1031).
//!
//! ### Threads
//!
//! A terminal has no thread it belongs to, and calls on one terminal have to be
//! serialised by the caller. So [`Terminal`] is `Send` and not `Sync`: the daemon keeps
//! each one inside its pane's own lock. `ghostty_sys_set`, the one process-wide call the
//! library has, is never made.

use std::ffi::{c_int, c_void};
use std::ptr;

type Handle = *mut c_void;

/// `GhosttyWriter`: a callback and what it is handed, passed by value.
#[repr(C)]
struct Writer {
    write: extern "C" fn(*mut c_void, *const u8, usize) -> bool,
    userdata: *mut c_void,
}

/// `GhosttyTerminalModeConfig`, whose layout upstream has frozen.
#[repr(C)]
struct ModeConfig {
    mode: u16,
    value: bool,
}

/// `GhosttyPoint`, with the coordinate half of its union spelled out and the rest padding.
#[repr(C)]
struct Point {
    tag: c_int,
    at: Coordinate,
}

#[repr(C, align(8))]
struct Coordinate {
    x: u16,
    y: u32,
    _padding: u64,
}

/// `GhosttyGridRef`: a cell, good until the terminal next changes.
#[repr(C)]
struct GridRef {
    node: *mut c_void,
    x: u16,
    y: u16,
}

/// `GhosttySelection`, both ends included.
#[repr(C)]
struct Selection {
    start: GridRef,
    end: GridRef,
    rectangle: bool,
}

/// `GhosttyTerminalMemoryUsage`, sized: the library fills the fields `size` covers.
#[repr(C)]
#[derive(Default)]
struct MemoryUsage {
    size: usize,
    compression_supported: bool,
    /// Pages, virtual, resident, compressed pages, compressed bytes and image bytes, for
    /// the primary screen and then for the alternate one.
    counts: [u64; 12],
}

extern "C" {
    fn ghostty_terminal_new(alloc: *const c_void, out: *mut Handle, cols: u16, rows: u16) -> c_int;
    fn ghostty_terminal_free(terminal: Handle);
    fn ghostty_terminal_resize(
        terminal: Handle,
        cols: u16,
        rows: u16,
        cell_width_px: u32,
        cell_height_px: u32,
    ) -> c_int;
    fn ghostty_terminal_set(terminal: Handle, option: c_int, value: *const c_void) -> c_int;
    fn ghostty_terminal_get(terminal: Handle, data: c_int, out: *mut c_void) -> c_int;
    fn ghostty_terminal_grid_ref(terminal: Handle, point: Point, out: *mut GridRef) -> c_int;
    fn ghostty_terminal_vt_write(terminal: Handle, data: *const u8, len: usize);
    fn ghostty_terminal_continuation_write(terminal: Handle, writer: Writer) -> c_int;
    fn ghostty_formatter_terminal_new(
        alloc: *const c_void,
        out: *mut Handle,
        terminal: Handle,
    ) -> c_int;
    fn ghostty_formatter_set(formatter: Handle, option: c_int, value: *const c_void) -> c_int;
    fn ghostty_formatter_format(formatter: Handle, writer: Writer) -> c_int;
    fn ghostty_formatter_free(formatter: Handle);
    fn ghostty_snapshot_encode(terminal: Handle, writer: Writer) -> c_int;
    fn ghostty_snapshot_decoder_new_buf(
        alloc: *const c_void,
        out: *mut Handle,
        bytes: *const u8,
        len: usize,
    ) -> c_int;
    fn ghostty_snapshot_decoder_decode(decoder: Handle, out: *mut Handle) -> c_int;
    fn ghostty_snapshot_decoder_free(decoder: Handle);
    #[cfg(test)]
    fn ghostty_unicode_codepoint_width(cp: u32) -> u8;
    #[cfg(test)]
    fn ghostty_unicode_grapheme_width(cps: *const u32, len: usize, width: *mut u8) -> usize;
}

/// The cells the library gives one character on its own.
#[cfg(test)]
pub(super) fn width_of(cp: u32) -> u8 {
    // SAFETY: a pure function, total over every `u32`.
    unsafe { ghostty_unicode_codepoint_width(cp) }
}

/// How many of these characters the library joins into the first cluster, and its cells.
#[cfg(test)]
pub(super) fn cluster_of(cps: &[u32]) -> (usize, u8) {
    let mut width = 0;
    // SAFETY: the pointer and length are one live slice, and `width` is writable.
    let taken = unsafe { ghostty_unicode_grapheme_width(cps.as_ptr(), cps.len(), &mut width) };
    (taken, width)
}

// From terminal.h, formatter.h and types.h at vt-1.1.0.
const SUCCESS: c_int = 0;
const NO_VALUE: c_int = -4;
const OPT_USERDATA: c_int = 1;
const OPT_WRITE_PTY: c_int = 2;
const OPT_KITTY_IMAGE_STORAGE_LIMIT: c_int = 16;
const OPT_APC_MAX_BYTES: c_int = 20;
const OPT_SCROLLBACK_MAX_BYTES: c_int = 28;
const OPT_SCROLLBACK_MAX_LINES: c_int = 29;
const OPT_CONTINUATION_MAX_BYTES: c_int = 32;
const OPT_MODE_DEFAULT: c_int = 34;
const OPT_MODE: c_int = 35;
const DATA_COLS: c_int = 1;
const DATA_ROWS: c_int = 2;
const DATA_CURSOR_X: c_int = 3;
const DATA_CURSOR_Y: c_int = 4;
const DATA_ACTIVE_SCREEN: c_int = 6;
const DATA_SCROLLBACK_ROWS: c_int = 15;
const DATA_COLOR_FOREGROUND: c_int = 18;
const DATA_COLOR_BACKGROUND: c_int = 19;
const DATA_COLOR_CURSOR: c_int = 20;
const DATA_COLOR_PALETTE: c_int = 21;
const DATA_COLOR_PALETTE_DEFAULT: c_int = 25;
const DATA_VT_PROCESSING_ERROR: c_int = 33;
const DATA_MODE: c_int = 37;
const DATA_MEMORY_USAGE: c_int = 42;
const FORMATTER_OPT_EMIT: c_int = 1;
const FORMATTER_OPT_UNWRAP: c_int = 2;
const FORMATTER_OPT_TRIM: c_int = 3;
const FORMATTER_OPT_SELECTION: c_int = 4;
const FORMATTER_OPT_EXTRAS: c_int = 5;
const POINT_ACTIVE: c_int = 0;
const POINT_SCREEN: c_int = 2;
const FORMAT_PLAIN: c_int = 0;
const FORMAT_VT: c_int = 1;
/// Every extra but the palette (bit 0). The palette is the window's theme: written back,
/// it would repaint a themed pane in the library's own 256 colours.
const EXTRAS: u32 = 0xFFF & !1;
/// DECAWM, a DEC private mode, so the ANSI bit is clear.
const MODE_WRAPAROUND: u16 = 7;
/// Application cursor keys, the application keypad, bracketed paste and a visible cursor.
pub(super) const MODE_CURSOR_KEYS: u16 = 1;
pub(super) const MODE_KEYPAD: u16 = 66;
pub(super) const MODE_BRACKETED_PASTE: u16 = 2004;
pub(super) const MODE_CURSOR_VISIBLE: u16 = 25;
/// Measuring a whole emoji sequence as one character, also a DEC private mode.
const MODE_GRAPHEME_CLUSTER: u16 = 2027;

/// A call the library refused, and which one.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub(super) enum VtError {
    #[error("libghostty-vt's {call} returned {code}")]
    Call { call: &'static str, code: i32 },
    /// The output passed the bound it was asked for under.
    #[error("the screen is larger than one replay may be")]
    TooLarge,
    /// The library recorded an error that may have left the screen wrong.
    #[error("the terminal library reported an error while reading this pane's output")]
    Damaged,
}

fn check(call: &'static str, code: c_int) -> Result<(), VtError> {
    if code == SUCCESS {
        Ok(())
    } else {
        Err(VtError::Call { call, code })
    }
}

/// Where a [`Writer`] puts bytes, and the most it takes.
struct Sink {
    bytes: Vec<u8>,
    limit: usize,
    full: bool,
}

extern "C" fn collect(userdata: *mut c_void, data: *const u8, len: usize) -> bool {
    // SAFETY: `userdata` is the `Sink` `written` put on its own stack, exclusively
    // borrowed for the length of the call this callback runs inside.
    let sink = unsafe { &mut *userdata.cast::<Sink>() };
    if sink.bytes.len() + len > sink.limit {
        sink.full = true;
        return false;
    }
    // SAFETY: the library hands over `len` readable bytes, non-null, for the length of
    // this callback.
    sink.bytes
        .extend_from_slice(unsafe { std::slice::from_raw_parts(data, len) });
    true
}

/// `GhosttyTerminalWritePtyFn`.
type WritePty = extern "C" fn(Handle, *mut c_void, *const u8, usize);

extern "C" fn answer(_terminal: Handle, userdata: *mut c_void, data: *const u8, len: usize) {
    if data.is_null() {
        return;
    }
    // SAFETY: `userdata` is the `Vec` `feed_answering` was given, exclusively borrowed for the
    // length of the write this runs inside, and `data` is `len` readable bytes for that long.
    let (out, said) = unsafe {
        (
            &mut *userdata.cast::<Vec<u8>>(),
            std::slice::from_raw_parts(data, len),
        )
    };
    out.extend_from_slice(said);
}

/// Run one call that writes its output through a callback.
fn written(
    call: &'static str,
    limit: usize,
    run: impl FnOnce(Writer) -> c_int,
) -> Result<Vec<u8>, VtError> {
    let mut sink = Sink {
        bytes: Vec::new(),
        limit,
        full: false,
    };
    let code = run(Writer {
        write: collect,
        userdata: ptr::from_mut(&mut sink).cast(),
    });
    if sink.full {
        return Err(VtError::TooLarge);
    }
    check(call, code)?;
    Ok(sink.bytes)
}

/// What to turn a screen into.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Format {
    /// Its text.
    #[cfg_attr(
        not(test),
        allow(dead_code, reason = "only the tests read a screen as text")
    )]
    Plain,
    /// The escape sequences that draw it in another terminal.
    Vt,
}

/// One libghostty-vt terminal, freed when this is dropped.
pub(super) struct Terminal(Handle);

// SAFETY: a terminal owns all of its state and keeps nothing per thread; what the
// library asks is that calls on one are serialised, which `&mut self` and not being
// `Sync` give it.
unsafe impl Send for Terminal {}

impl Terminal {
    /// A terminal of this size keeping `lines` of history.
    ///
    /// `continuation` is the longest unfinished escape sequence it can hand back, which
    /// is also the most it will hold for one.
    pub(super) fn new(
        cols: u16,
        rows: u16,
        lines: usize,
        continuation: usize,
    ) -> Result<Self, VtError> {
        let mut handle = ptr::null_mut();
        // SAFETY: a null allocator means the default one, and `handle` outlives the call.
        check("terminal_new", unsafe {
            ghostty_terminal_new(ptr::null(), &mut handle, cols, rows)
        })?;
        let terminal = Self(handle);
        terminal.set(OPT_CONTINUATION_MAX_BYTES, &continuation)?;
        // Pictures are not in what a formatter writes, so holding their pixels would be
        // memory nothing reads. Zero turns the protocol off, and with it the buffer an
        // unfinished one is collected in.
        terminal.set(OPT_KITTY_IMAGE_STORAGE_LIMIT, &0u64)?;
        terminal.set(OPT_APC_MAX_BYTES, &0usize)?;
        // The byte limit starts at 10,000, which one page already passes, so lines would
        // never be what decides.
        terminal.set(OPT_SCROLLBACK_MAX_BYTES, &usize::MAX)?;
        terminal.keep_lines(lines)?;
        Ok(terminal)
    }

    /// Bound the history, dropping what is past the bound.
    pub(super) fn keep_lines(&self, lines: usize) -> Result<(), VtError> {
        self.set(OPT_SCROLLBACK_MAX_LINES, &lines)
    }

    /// Set an option. `T` has to be the type the header gives for `option`.
    fn set<T>(&self, option: c_int, value: &T) -> Result<(), VtError> {
        // SAFETY: the handle is live until `drop`, and `value` is read during the call.
        check("terminal_set", unsafe {
            ghostty_terminal_set(self.0, option, ptr::from_ref(value).cast())
        })
    }

    /// Read a value into `out`, `false` when the terminal has none. `T` has to be the
    /// type the header gives for `data`.
    fn get<T>(&self, data: c_int, out: &mut T) -> Result<bool, VtError> {
        // SAFETY: the handle is live until `drop`, and `out` is a writable `T`.
        match unsafe { ghostty_terminal_get(self.0, data, ptr::from_mut(out).cast()) } {
            NO_VALUE => Ok(false),
            code => check("terminal_get", code).map(|()| true),
        }
    }

    pub(super) fn feed(&mut self, bytes: &[u8]) {
        // SAFETY: the pointer and length are one live slice, and `&mut self` keeps every
        // other call on this terminal out.
        unsafe { ghostty_terminal_vt_write(self.0, bytes.as_ptr(), bytes.len()) }
    }

    /// [`Self::feed`], with what the library answers a program's questions added to `answers`.
    pub(super) fn feed_answering(
        &mut self,
        bytes: &[u8],
        answers: &mut Vec<u8>,
    ) -> Result<(), VtError> {
        let write: WritePty = answer;
        let set = self
            .point(OPT_USERDATA, ptr::from_mut(answers).cast())
            .and_then(|()| self.point(OPT_WRITE_PTY, write as *const c_void));
        if set.is_ok() {
            self.feed(bytes);
        }
        // Taken out again before `answers` can go, also after a failure: nothing may be left
        // pointing at it.
        let write_out = self.point(OPT_WRITE_PTY, ptr::null());
        let data_out = self.point(OPT_USERDATA, ptr::null());
        set.and(write_out).and(data_out)
    }

    /// Set an option whose value is itself a pointer.
    fn point(&self, option: c_int, value: *const c_void) -> Result<(), VtError> {
        // SAFETY: the handle is live until `drop`; `feed_answering`, the one caller, keeps
        // what the pointer names alive until it has set it back to null.
        check("terminal_set", unsafe {
            ghostty_terminal_set(self.0, option, value)
        })
    }

    /// Measure text by grapheme cluster (mode 2027), or not, from here and after a reset.
    pub(super) fn set_graphemes(&self, on: bool) -> Result<(), VtError> {
        let config = ModeConfig {
            mode: MODE_GRAPHEME_CLUSTER,
            value: on,
        };
        self.set(OPT_MODE_DEFAULT, &config)?;
        self.set(OPT_MODE, &config)
    }

    /// Whether text is being measured by grapheme cluster now.
    pub(super) fn graphemes(&self) -> Result<bool, VtError> {
        self.mode(MODE_GRAPHEME_CLUSTER)
    }

    pub(super) fn mode(&self, mode: u16) -> Result<bool, VtError> {
        let mut config = ModeConfig { mode, value: false };
        self.get(DATA_MODE, &mut config)?;
        Ok(config.value)
    }

    pub(super) fn resize(&mut self, cols: u16, rows: u16) -> Result<(), VtError> {
        // Zero pixels, as the pty itself is told: only pictures and size reports read
        // them, and this terminal draws none and sends none.
        // SAFETY: the handle is live until `drop`, and `&mut self` is exclusive.
        check("terminal_resize", unsafe {
            ghostty_terminal_resize(self.0, cols, rows, 0, 0)
        })
    }

    /// Whether the alternate screen is the one on display.
    pub(super) fn alternate(&self) -> Result<bool, VtError> {
        let mut screen: c_int = 0;
        self.get(DATA_ACTIVE_SCREEN, &mut screen)?;
        Ok(screen == 1)
    }

    /// Rows above the visible ones, on the screen on display.
    pub(super) fn history(&self) -> Result<usize, VtError> {
        let mut rows = 0usize;
        self.get(DATA_SCROLLBACK_ROWS, &mut rows)?;
        Ok(rows)
    }

    pub(super) fn cursor(&self) -> Result<(u16, u16), VtError> {
        let (mut x, mut y) = (0u16, 0u16);
        self.get(DATA_CURSOR_X, &mut x)?;
        self.get(DATA_CURSOR_Y, &mut y)?;
        Ok((x, y))
    }

    /// Bytes the library counts as resident for both screens.
    #[cfg_attr(not(test), allow(dead_code, reason = "only the tests measure it"))]
    pub(super) fn resident(&self) -> Result<u64, VtError> {
        let mut usage = MemoryUsage {
            size: std::mem::size_of::<MemoryUsage>(),
            ..MemoryUsage::default()
        };
        self.get(DATA_MEMORY_USAGE, &mut usage)?;
        Ok(usage.counts[2] + usage.counts[8])
    }

    /// Whether the library hit an error that may have left the screen wrong.
    pub(super) fn damaged(&self) -> Result<bool, VtError> {
        let mut damaged = false;
        self.get(DATA_VT_PROCESSING_ERROR, &mut damaged)?;
        Ok(damaged)
    }

    /// Whether a program has changed the terminal's own colours, with OSC 4 or 10 to 12.
    pub(super) fn recoloured(&self) -> Result<bool, VtError> {
        let mut colour = [0u8; 3];
        for data in [
            DATA_COLOR_FOREGROUND,
            DATA_COLOR_BACKGROUND,
            DATA_COLOR_CURSOR,
        ] {
            // Nothing here sets a default for these, so a value is one a program wrote.
            if self.get(data, &mut colour)? {
                return Ok(true);
            }
        }
        let (mut now, mut default) = ([[0u8; 3]; 256], [[0u8; 3]; 256]);
        self.get(DATA_COLOR_PALETTE, &mut now)?;
        self.get(DATA_COLOR_PALETTE_DEFAULT, &mut default)?;
        Ok(now != default)
    }

    /// The bytes of an escape sequence or character the last write left unfinished.
    ///
    /// Empty when there is none. An error when there is one and it is longer than this
    /// terminal was told to keep.
    pub(super) fn unfinished(&self) -> Result<Vec<u8>, VtError> {
        written("terminal_continuation_write", usize::MAX, |writer| {
            // SAFETY: the handle is live, and the callback only touches its own `Sink`.
            unsafe { ghostty_terminal_continuation_write(self.0, writer) }
        })
    }

    /// The screen on display with its history but for the oldest `skip` rows of it, in at
    /// most `limit` bytes.
    pub(super) fn format(
        &self,
        format: Format,
        skip: usize,
        limit: usize,
    ) -> Result<Vec<u8>, VtError> {
        // A line the terminal wrapped is written as one line, so the window wraps it
        // itself and goes on knowing it is one: copying it and resizing it both depend on
        // that. Not while a program has wrapping off, because that mode is written back
        // first and the window would then cut the line at its edge.
        let wraparound = self.mode(MODE_WRAPAROUND)?;
        let formatter = Formatter::new(self)?;
        formatter.set(
            FORMATTER_OPT_EMIT,
            &match format {
                Format::Plain => FORMAT_PLAIN,
                Format::Vt => FORMAT_VT,
            },
        )?;
        formatter.set(FORMATTER_OPT_UNWRAP, &wraparound)?;
        // Trimmed, the blank rows at the foot of the screen would go, and everything
        // above them would land that much too low.
        formatter.set(FORMATTER_OPT_TRIM, &false)?;
        formatter.set(FORMATTER_OPT_EXTRAS, &EXTRAS)?;
        if skip > 0 {
            let (mut cols, mut rows) = (0u16, 0u16);
            self.get(DATA_COLS, &mut cols)?;
            self.get(DATA_ROWS, &mut rows)?;
            let selection = Selection {
                start: self.cell(POINT_SCREEN, 0, u32::try_from(skip).unwrap_or(u32::MAX))?,
                end: self.cell(
                    POINT_ACTIVE,
                    cols.saturating_sub(1),
                    u32::from(rows.saturating_sub(1)),
                )?,
                rectangle: false,
            };
            formatter.set(FORMATTER_OPT_SELECTION, &selection)?;
        }
        written("formatter_format", limit, |writer| {
            // SAFETY: the formatter is live and borrows `self`, which outlives it, and
            // the callback only touches its own `Sink`.
            unsafe { ghostty_formatter_format(formatter.handle, writer) }
        })
    }

    /// The first `cols` cells of one visible row, as text and what styles it.
    pub(super) fn row(&self, y: u16, cols: u16, limit: usize) -> Result<Vec<u8>, VtError> {
        let formatter = Formatter::new(self)?;
        formatter.set(FORMATTER_OPT_EMIT, &FORMAT_VT)?;
        formatter.set(FORMATTER_OPT_UNWRAP, &false)?;
        // A coloured blank at the end of a row is part of what a program drew.
        formatter.set(FORMATTER_OPT_TRIM, &false)?;
        formatter.set(FORMATTER_OPT_EXTRAS, &0u32)?;
        let selection = Selection {
            start: self.cell(POINT_ACTIVE, 0, u32::from(y))?,
            end: self.cell(POINT_ACTIVE, cols.saturating_sub(1), u32::from(y))?,
            rectangle: true,
        };
        formatter.set(FORMATTER_OPT_SELECTION, &selection)?;
        written("formatter_format", limit, |writer| {
            // SAFETY: as in `format`.
            unsafe { ghostty_formatter_format(formatter.handle, writer) }
        })
    }

    /// Where a cell is, counting rows from the top of the screen `tag` names.
    fn cell(&self, tag: c_int, x: u16, y: u32) -> Result<GridRef, VtError> {
        let at = Coordinate { x, y, _padding: 0 };
        let mut cell = GridRef {
            node: ptr::null_mut(),
            x: 0,
            y: 0,
        };
        // SAFETY: the handle is live, the point is passed by value, and `cell` is writable.
        // What comes back points into the terminal, and is used before anything changes it.
        check("terminal_grid_ref", unsafe {
            ghostty_terminal_grid_ref(self.0, Point { tag, at }, &mut cell)
        })?;
        Ok(cell)
    }

    /// A second terminal in the same state, by way of at most `limit` bytes.
    ///
    /// The formatter only reaches the screen on display, so this is how the shell's own
    /// screen is read while a full-screen program covers it.
    pub(super) fn copy(&self, limit: usize) -> Result<Self, VtError> {
        let bytes = written("snapshot_encode", limit, |writer| {
            // SAFETY: the handle is live, and the callback only touches its own `Sink`.
            unsafe { ghostty_snapshot_encode(self.0, writer) }
        })?;
        let mut decoder = ptr::null_mut();
        // SAFETY: the decoder borrows `bytes`, which outlives it: it is freed below.
        check("snapshot_decoder_new_buf", unsafe {
            ghostty_snapshot_decoder_new_buf(ptr::null(), &mut decoder, bytes.as_ptr(), bytes.len())
        })?;
        let mut handle = ptr::null_mut();
        // SAFETY: `decoder` is live, and a terminal it hands back is the caller's.
        let decoded = unsafe { ghostty_snapshot_decoder_decode(decoder, &mut handle) };
        // SAFETY: freed once, and nothing reads it afterwards.
        unsafe { ghostty_snapshot_decoder_free(decoder) };
        check("snapshot_decoder_decode", decoded)?;
        Ok(Self(handle))
    }
}

impl Drop for Terminal {
    fn drop(&mut self) {
        // SAFETY: this is the only owner of the handle, and no formatter outlives it.
        unsafe { ghostty_terminal_free(self.0) }
    }
}

/// A formatter, which reads the terminal it borrows and must not outlive it.
struct Formatter<'a> {
    handle: Handle,
    _terminal: std::marker::PhantomData<&'a Terminal>,
}

impl<'a> Formatter<'a> {
    fn new(terminal: &'a Terminal) -> Result<Self, VtError> {
        let mut handle = ptr::null_mut();
        // SAFETY: the terminal is live for `'a`, which this value cannot outlive.
        check("formatter_terminal_new", unsafe {
            ghostty_formatter_terminal_new(ptr::null(), &mut handle, terminal.0)
        })?;
        Ok(Self {
            handle,
            _terminal: std::marker::PhantomData,
        })
    }

    /// Set an option. `T` has to be the type the header gives for `option`.
    fn set<T>(&self, option: c_int, value: &T) -> Result<(), VtError> {
        // SAFETY: the handle is live until `drop`, and `value` is copied in the call.
        check("formatter_set", unsafe {
            ghostty_formatter_set(self.handle, option, ptr::from_ref(value).cast())
        })
    }
}

impl Drop for Formatter<'_> {
    fn drop(&mut self) {
        // SAFETY: this is the only owner of the handle.
        unsafe { ghostty_formatter_free(self.handle) }
    }
}
