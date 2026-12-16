//! The libghostty-vt calls the daemon would make, declared by hand against the
//! 1.1.0 headers: the whole C surface #336 needs, and nothing more.

use std::ffi::{c_int, c_void};
use std::ptr;

type Handle = *mut c_void;

#[repr(C)]
struct Writer {
    write: extern "C" fn(*mut c_void, *const u8, usize) -> bool,
    userdata: *mut c_void,
}

extern "C" {
    fn ghostty_terminal_new(alloc: *const c_void, out: *mut Handle, cols: u16, rows: u16) -> c_int;
    fn ghostty_terminal_free(t: Handle);
    fn ghostty_terminal_resize(t: Handle, cols: u16, rows: u16, cw: u32, ch: u32) -> c_int;
    fn ghostty_terminal_set(t: Handle, opt: c_int, value: *const c_void) -> c_int;
    fn ghostty_terminal_vt_write(t: Handle, data: *const u8, len: usize);
    fn ghostty_terminal_get(t: Handle, what: c_int, out: *mut c_void) -> c_int;
    fn ghostty_formatter_terminal_new(alloc: *const c_void, out: *mut Handle, t: Handle) -> c_int;
    fn ghostty_formatter_set(f: Handle, opt: c_int, value: *const c_void) -> c_int;
    fn ghostty_formatter_format(f: Handle, w: Writer) -> c_int;
    fn ghostty_formatter_free(f: Handle);
    fn ghostty_terminal_compress(t: Handle, mode: c_int, out: *mut c_int) -> c_int;
    fn ghostty_snapshot_encode(t: Handle, w: Writer) -> c_int;
    fn ghostty_snapshot_decoder_new_buf(a: *const c_void, d: *mut Handle, p: *const u8, n: usize) -> c_int;
    fn ghostty_snapshot_decoder_decode(d: Handle, t: *mut Handle) -> c_int;
    fn ghostty_snapshot_decoder_free(d: Handle);
}

// Values from terminal.h, formatter.h and types.h at vt-1.1.0.
const OPT_SCROLLBACK_MAX_BYTES: c_int = 28;
const OPT_SCROLLBACK_MAX_LINES: c_int = 29;
const DATA_CURSOR_X: c_int = 3;
const DATA_CURSOR_Y: c_int = 4;
const DATA_ACTIVE_SCREEN: c_int = 6;
const DATA_MEMORY_USAGE: c_int = 42;
const FMT_OPT_EMIT: c_int = 1;
const FMT_OPT_TRIM: c_int = 3;
const FMT_OPT_EXTRAS: c_int = 5;
const FORMAT_PLAIN: c_int = 0;
const FORMAT_VT: c_int = 1;
const EXTRAS_ALL: u32 = 0xFFF;

#[repr(C)]
#[derive(Default, Debug, Clone, Copy)]
pub struct MemoryUsage {
    size: usize,
    pub compression_supported: bool,
    pub primary_pages: u64,
    pub primary_virtual_bytes: u64,
    pub primary_resident_bytes: u64,
    pub primary_compressed_pages: u64,
    pub primary_compressed_bytes: u64,
    pub primary_image_bytes: u64,
    pub alternate_pages: u64,
    pub alternate_virtual_bytes: u64,
    pub alternate_resident_bytes: u64,
    pub alternate_compressed_pages: u64,
    pub alternate_compressed_bytes: u64,
    pub alternate_image_bytes: u64,
}

extern "C" fn collect(userdata: *mut c_void, data: *const u8, len: usize) -> bool {
    let out = unsafe { &mut *(userdata as *mut Vec<u8>) };
    out.extend_from_slice(unsafe { std::slice::from_raw_parts(data, len) });
    true
}

fn ok(code: c_int, what: &str) {
    assert_eq!(code, 0, "{what} returned {code}");
}

pub struct Terminal(Handle);

// The daemon would hold one per pane behind the pane's backlog lock.
unsafe impl Send for Terminal {}

impl Terminal {
    /// A terminal keeping `lines` of scrollback, as xterm.js's `scrollback` does.
    pub fn new(cols: u16, rows: u16, lines: usize) -> Self {
        let mut t = ptr::null_mut();
        ok(unsafe { ghostty_terminal_new(ptr::null(), &mut t, cols, rows) }, "terminal_new");
        let unlimited = usize::MAX;
        ok(unsafe { ghostty_terminal_set(t, OPT_SCROLLBACK_MAX_BYTES, &unlimited as *const _ as _) }, "max_bytes");
        ok(unsafe { ghostty_terminal_set(t, OPT_SCROLLBACK_MAX_LINES, &lines as *const _ as _) }, "max_lines");
        Terminal(t)
    }

    pub fn feed(&mut self, bytes: &[u8]) {
        unsafe { ghostty_terminal_vt_write(self.0, bytes.as_ptr(), bytes.len()) }
    }

    pub fn resize(&mut self, cols: u16, rows: u16) {
        ok(unsafe { ghostty_terminal_resize(self.0, cols, rows, 8, 16) }, "resize");
    }

    pub fn cursor(&self) -> (u16, u16) {
        let (mut x, mut y) = (0u16, 0u16);
        ok(unsafe { ghostty_terminal_get(self.0, DATA_CURSOR_X, &mut x as *mut _ as _) }, "cursor_x");
        ok(unsafe { ghostty_terminal_get(self.0, DATA_CURSOR_Y, &mut y as *mut _ as _) }, "cursor_y");
        (x, y)
    }

    pub fn alternate(&self) -> bool {
        let mut screen: c_int = 0;
        ok(unsafe { ghostty_terminal_get(self.0, DATA_ACTIVE_SCREEN, &mut screen as *mut _ as _) }, "screen");
        screen == 1
    }

    pub fn memory(&self) -> MemoryUsage {
        let mut m = MemoryUsage { size: std::mem::size_of::<MemoryUsage>(), ..Default::default() };
        ok(unsafe { ghostty_terminal_get(self.0, DATA_MEMORY_USAGE, &mut m as *mut _ as _) }, "memory");
        m
    }

    /// One full compression pass over the scrollback; true when it ran.
    pub fn compress(&mut self) -> bool {
        let mut result: c_int = 0;
        ok(unsafe { ghostty_terminal_compress(self.0, 1, &mut result) }, "compress");
        result != 0
    }

    fn format(&self, emit: c_int, extras: u32) -> Vec<u8> {
        let mut f = ptr::null_mut();
        ok(unsafe { ghostty_formatter_terminal_new(ptr::null(), &mut f, self.0) }, "formatter_new");
        let trim = false;
        unsafe {
            ok(ghostty_formatter_set(f, FMT_OPT_EMIT, &emit as *const _ as _), "emit");
            ok(ghostty_formatter_set(f, FMT_OPT_TRIM, &trim as *const _ as _), "trim");
            ok(ghostty_formatter_set(f, FMT_OPT_EXTRAS, &extras as *const _ as _), "extras");
        }
        let mut out = Vec::new();
        let writer = Writer { write: collect, userdata: &mut out as *mut _ as _ };
        ok(unsafe { ghostty_formatter_format(f, writer) }, "format");
        unsafe { ghostty_formatter_free(f) };
        out
    }

    /// The active screen, scrollback included, as VT that repaints it.
    pub fn vt(&self) -> Vec<u8> {
        self.format(FORMAT_VT, EXTRAS_ALL)
    }

    pub fn plain(&self) -> Vec<u8> {
        self.format(FORMAT_PLAIN, 0)
    }

    /// A copy through the binary snapshot, which is how the primary screen can be
    /// read while a full-screen program holds the alternate one.
    pub fn clone_by_snapshot(&self) -> Terminal {
        let mut bytes = Vec::new();
        let writer = Writer { write: collect, userdata: &mut bytes as *mut _ as _ };
        ok(unsafe { ghostty_snapshot_encode(self.0, writer) }, "snapshot_encode");
        let mut d = ptr::null_mut();
        ok(unsafe { ghostty_snapshot_decoder_new_buf(ptr::null(), &mut d, bytes.as_ptr(), bytes.len()) }, "decoder");
        let mut t = ptr::null_mut();
        ok(unsafe { ghostty_snapshot_decoder_decode(d, &mut t) }, "decode");
        unsafe { ghostty_snapshot_decoder_free(d) };
        Terminal(t)
    }

    /// What a reattaching xterm.js is sent: the primary screen with its scrollback,
    /// then, if a full-screen program is drawing, the alternate screen over it.
    pub fn reattach_bytes(&self) -> Vec<u8> {
        if !self.alternate() {
            return self.vt();
        }
        let mut primary = self.clone_by_snapshot();
        primary.feed(b"\x1b[?1049l");
        let mut out = primary.vt();
        // The alternate screen's own modes include 1049, so its formatted output
        // switches screens itself; this is asserted in main rather than assumed.
        out.extend_from_slice(&self.vt());
        out
    }
}

impl Drop for Terminal {
    fn drop(&mut self) {
        unsafe { ghostty_terminal_free(self.0) }
    }
}
