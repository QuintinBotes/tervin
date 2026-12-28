//! `tervin attach`: one of the terminals Tervin keeps running, shown in any other terminal (#992).
//!
//! It is one more client of the supervisor: the pane is sent as it is, then what it says next,
//! and what is typed here goes to it. Leaving hangs up and sends the shell nothing, so it goes
//! on. No Block is recorded from here; that is the window's work. It does not run in one of
//! Tervin's own panes, because Tervin records what a command there prints.
//!
//! The terminal it runs in is put back on every way out this process can see: leaving, the
//! pane ending, the supervisor going, a signal, a panic. `SIGKILL` is the one it cannot.
//!
//! With an id, output is passed through and not redrawn, so a program that asks the terminal a question is
//! answered by this one. With the pane open in Tervin at the same time both answer, and the
//! pane has the size of whichever asked last.
//!
//! Without one, the kept terminals are drawn in their tabs and splits ([`tabs`], #1031).

#[cfg(target_os = "macos")]
mod arrange;
#[cfg(target_os = "macos")]
mod keys;
#[cfg(target_os = "macos")]
mod tabs;

use std::io::{IsTerminal, Read};
use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};
use std::sync::atomic::{AtomicBool, AtomicI32, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};

use parking_lot::Mutex;
use terminal_core::{DaemonClient, PtyEvent, Replay};
use tervin_core::PaneId;

use crate::cli::{self, EXIT_FAILED, EXIT_OK, EXIT_USAGE};
use crate::kept::{bare_id, Kept};

/// Handle `tervin attach …`, or hand the arguments back.
pub fn run_subcommand(args: &[String]) -> Option<i32> {
    let (first, rest) = args.split_first()?;
    if first != cli::WORD_ATTACH {
        return None;
    }
    let rest: Vec<&str> = rest.iter().map(String::as_str).collect();
    let done = match rest.as_slice() {
        [] => arranged(None),
        ["--list"] => list(),
        ["--prefix", key] => arranged(Some(key)),
        [wanted] if !wanted.starts_with('-') => find(wanted).and_then(|kept| show(&kept)),
        _ => {
            eprintln!(
                "{} [--prefix <key>] | --list | <id>",
                cli::word_usage(&cli::ATTACH).trim_end()
            );
            return Some(EXIT_USAGE);
        }
    };
    Some(match done {
        Ok(()) => EXIT_OK,
        Err(why) => {
            eprintln!("tervin attach: {why}");
            EXIT_FAILED
        }
    })
}

/// The tabs and splits, or the list where there is nothing to draw them in.
fn arranged(prefix: Option<&str>) -> Result<(), String> {
    let drawable = std::io::stdin().is_terminal() && std::io::stdout().is_terminal();
    if !drawable || in_a_pane() {
        return list();
    }
    #[cfg(target_os = "macos")]
    return tabs::run(prefix);
    #[cfg(not(target_os = "macos"))]
    {
        let _ = prefix;
        list()
    }
}

/// Whether this is one of Tervin's own terminals, whose Block would keep what is drawn.
fn in_a_pane() -> bool {
    std::env::var_os("TERVIN_PANE").is_some_and(|pane| !pane.is_empty())
}

fn described(kept: &Kept) -> String {
    let program = kept.program.as_deref().unwrap_or("a terminal");
    match &kept.cwd {
        Some(cwd) => format!("{program} in {cwd}"),
        None => program.to_string(),
    }
}

fn list() -> Result<(), String> {
    let kept = crate::kept::list(&crate::state::daemon_socket())?;
    if kept.is_empty() {
        println!("Tervin keeps no terminal running.");
        return Ok(());
    }
    for terminal in &kept {
        let other = if terminal.showable {
            ""
        } else {
            "  (from another version of Tervin, which this one cannot show)"
        };
        println!("{}  {}{other}", terminal.short_id(), described(terminal));
    }
    println!("\nShow one with: tervin attach <id>");
    Ok(())
}

fn find(wanted: &str) -> Result<Kept, String> {
    let mut found: Vec<Kept> = crate::kept::list(&crate::state::daemon_socket())?
        .into_iter()
        .filter(|kept| {
            !bare_id(wanted).is_empty() && bare_id(&kept.pane_id).starts_with(bare_id(wanted))
        })
        .collect();
    match (found.pop(), found.len()) {
        (Some(kept), 0) => Ok(kept),
        (Some(_), others) => Err(format!(
            "{} terminals have an id that starts with `{wanted}`; type more of it",
            others + 1
        )),
        (None, _) => Err(format!(
            "no terminal that keeps running has an id that starts with `{wanted}`; `tervin \
             attach --list` lists them"
        )),
    }
}

// ------------------------------------------------------------ the terminal it runs in

/// The settings to put back, set once before any is changed.
static BEFORE: OnceLock<libc::termios> = OnceLock::new();
/// Whether output may still be written: false once the terminal has been put back.
static SHOWING: Mutex<bool> = Mutex::new(false);
/// Whether the pane is on the alternate screen, which only then has to be left.
static ALTERNATE: AtomicBool = AtomicBool::new(false);
/// Set as this ends, so that output waiting for a terminal that stopped reading gives up.
static LEAVING: AtomicBool = AtomicBool::new(false);
/// Where a signal handler and the client's thread wake the loop.
static WAKE: AtomicI32 = AtomicI32::new(-1);

/// Before the pane: the title and how text is measured are saved, and its keyboard mode starts
/// from none.
const ENTER: &[u8] = b"\x1b[22;0t\x1b[?2027s\x1b[>u";

/// What terminal programs switch on, switched off. Each is a mode a shell sets again at its
/// next prompt if it wants it. The first two end a sequence that was cut short. The margins
/// move the cursor, so they are inside a save of it.
const LEAVE: &[u8] = b"\x1b\\\x1b[?5l\x1b[?9l\x1b[?69l\x1b[?66l\x1b[20l\x1b[?2026l\x1b[<99u\x1b[>4m\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1005l\
\x1b[?1006l\x1b[?1015l\x1b[?1016l\x1b[?1004l\x1b[?2004l\x1b[?2031l\x1b[?2048l\x1b[?1l\x1b>\x1b[4l\
\x1b7\x1b[?6l\x1b[r\x1b8\x1b[?7h\x1b[?25h\x1b[0 q\x1b]8;;\x1b\\\x1b]104\x07\x1b]110\x07\x1b]111\x07\
\x1b]112\x07\x1b(B\x0f\x1b[0m\x1b[?2027r\x1b[23;0t";

/// Put the terminal back. Safe to call more than once and from any thread.
fn put_back() {
    let Some(before) = BEFORE.get() else { return };
    LEAVING.store(true, Ordering::Release);
    set_terminal(before);
    // Output lets go of this within `A_MOMENT` of `LEAVING`; only a panic inside it does not.
    let Some(mut showing) = SHOWING.try_lock_for(4 * A_MOMENT) else {
        return;
    };
    if !std::mem::take(&mut *showing) {
        return;
    }
    let deadline = Instant::now() + 5 * A_MOMENT;
    let given_up = || Instant::now() >= deadline;
    if ALTERNATE.load(Ordering::Acquire) {
        // The keyboard modes are kept per screen, so this one's are cleared before it is left.
        write_out(b"\x1b\\\x1b[<99u\x1b[?1049l", given_up);
    }
    write_out(LEAVE, given_up);
    write_out(b"\r\n", given_up);
    // An answer to a question the pane asked would otherwise be typed at the next prompt.
    // SAFETY: `tcflush` takes a descriptor and a flag.
    unsafe { libc::tcflush(libc::STDIN_FILENO, libc::TCIFLUSH) };
}

/// Give the terminal these settings, and say whether it took them.
fn set_terminal(to: &libc::termios) -> bool {
    loop {
        // SAFETY: `tcsetattr` reads one `termios`.
        if unsafe { libc::tcsetattr(libc::STDIN_FILENO, libc::TCSANOW, to) } == 0 {
            return true;
        }
        if std::io::Error::last_os_error().kind() != std::io::ErrorKind::Interrupted {
            return false;
        }
    }
}

/// How long output waits for the terminal before it looks whether to give up.
const A_MOMENT: Duration = Duration::from_millis(100);

/// Write to the terminal, unless it stops reading and `given_up` says that is enough.
///
/// Never a plain write: one that blocks cannot be called back, and this process would then
/// ignore every signal but `SIGKILL`. A piece this small fits once the terminal says it has
/// room, which it says well before it is full.
fn write_out(mut bytes: &[u8], given_up: impl Fn() -> bool) {
    while !bytes.is_empty() {
        let mut ready = libc::pollfd {
            fd: libc::STDOUT_FILENO,
            events: libc::POLLOUT,
            revents: 0,
        };
        // SAFETY: one `pollfd`, and its count.
        let answered =
            unsafe { libc::poll(&raw mut ready, 1, A_MOMENT.as_millis() as libc::c_int) };
        if ready.revents & (libc::POLLERR | libc::POLLHUP | libc::POLLNVAL) != 0 {
            return;
        }
        if answered <= 0 || ready.revents & libc::POLLOUT == 0 {
            if given_up() {
                return;
            }
            continue;
        }
        let piece = &bytes[..bytes.len().min(256)];
        // SAFETY: a live slice and its length.
        let wrote = unsafe { libc::write(libc::STDOUT_FILENO, piece.as_ptr().cast(), piece.len()) };
        match usize::try_from(wrote) {
            Ok(wrote) => bytes = &bytes[wrote..],
            Err(_) if std::io::Error::last_os_error().kind() == std::io::ErrorKind::Interrupted => {
            }
            Err(_) => return,
        }
    }
}

struct PutBack;

impl Drop for PutBack {
    fn drop(&mut self) {
        put_back();
    }
}

fn draw(bytes: &[u8], alternate: bool) {
    let showing = SHOWING.lock();
    if !*showing {
        return;
    }
    ALTERNATE.store(alternate, Ordering::Release);
    write_out(bytes, || LEAVING.load(Ordering::Acquire));
}

fn wake(with: u8) {
    let fd = WAKE.load(Ordering::Acquire);
    // SAFETY: one byte from a live local; `write` may be called from a signal handler.
    unsafe { libc::write(fd, std::ptr::addr_of!(with).cast(), 1) };
}

extern "C" fn on_signal(signal: libc::c_int) {
    if signal != libc::SIGWINCH {
        // Not only the pipe, which can be full of resizes.
        LEAVING.store(true, Ordering::Release);
    }
    wake(if signal == libc::SIGWINCH {
        RESIZED
    } else {
        LEFT
    });
}

const RESIZED: u8 = b'r';
const LEFT: u8 = b'l';
const ENDED: u8 = b'e';
const LOST: u8 = b'x';

fn size() -> Option<(u16, u16)> {
    // SAFETY: `TIOCGWINSZ` fills one `winsize`, which is plain data.
    let mut size: libc::winsize = unsafe { std::mem::zeroed() };
    let answered =
        unsafe { libc::ioctl(libc::STDOUT_FILENO, libc::TIOCGWINSZ, &raw mut size) } == 0;
    (answered && size.ws_col > 0 && size.ws_row > 0).then_some((size.ws_col, size.ws_row))
}

/// The terminal, raw, until this is dropped.
struct Taken {
    _put_back: PutBack,
    /// Read from when a signal arrives or something calls [`wake`].
    woken: OwnedFd,
    _waker: OwnedFd,
}

/// Take the terminal this runs in, with its settings saved and every way out this process can see
/// putting them back.
fn take_terminal() -> Result<Taken, String> {
    let mut ends = [0; 2];
    // SAFETY: `pipe` fills the two descriptors, owned from here on.
    if unsafe { libc::pipe(ends.as_mut_ptr()) } != 0 {
        return Err(std::io::Error::last_os_error().to_string());
    }
    // SAFETY: both were just made and nothing else has them.
    let (woken, waker) = unsafe { (OwnedFd::from_raw_fd(ends[0]), OwnedFd::from_raw_fd(ends[1])) };
    // A signal handler writes to it, and one that waited for room could wait for itself.
    // SAFETY: sets one flag on a descriptor this function owns.
    if unsafe { libc::fcntl(waker.as_raw_fd(), libc::F_SETFL, libc::O_NONBLOCK) } != 0 {
        return Err(std::io::Error::last_os_error().to_string());
    }
    WAKE.store(waker.as_raw_fd(), Ordering::Release);

    // SAFETY: `tcgetattr` fills one `termios`.
    let mut before: libc::termios = unsafe { std::mem::zeroed() };
    if unsafe { libc::tcgetattr(libc::STDIN_FILENO, &raw mut before) } != 0 {
        return Err(std::io::Error::last_os_error().to_string());
    }
    let _ = BEFORE.set(before);
    let put_back_after = PutBack;
    let after_panic = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |what| {
        put_back();
        after_panic(what);
    }));
    for signal in [
        libc::SIGTERM,
        libc::SIGHUP,
        libc::SIGINT,
        libc::SIGQUIT,
        libc::SIGUSR1,
        libc::SIGUSR2,
        libc::SIGALRM,
        libc::SIGWINCH,
    ] {
        let handler = on_signal as *const () as libc::sighandler_t;
        // SAFETY: a real `extern "C"` handler that makes one `write` and nothing else.
        unsafe { libc::signal(signal, handler) };
    }
    // Stopped from outside it would leave the terminal raw under the shell that comes back.
    // SAFETY: sets one disposition.
    unsafe { libc::signal(libc::SIGTSTP, libc::SIG_IGN) };

    let mut raw = before;
    // SAFETY: changes one `termios`.
    unsafe { libc::cfmakeraw(&raw mut raw) };
    if !set_terminal(&raw) {
        return Err(std::io::Error::last_os_error().to_string());
    }
    *SHOWING.lock() = true;
    Ok(Taken {
        _put_back: put_back_after,
        woken,
        _waker: waker,
    })
}

// -------------------------------------------------------------------- the pane in it

fn show(kept: &Kept) -> Result<(), String> {
    if !kept.showable {
        return Err(
            "another version of Tervin holds that terminal, and this one cannot show \
                    it. Settings, Shell can stop it"
                .to_string(),
        );
    }
    if !std::io::stdin().is_terminal() || !std::io::stdout().is_terminal() {
        return Err("this needs a terminal to show it in".to_string());
    }
    if in_a_pane() {
        return Err(
            "this is a terminal in Tervin, which would record what the other one \
                    prints. Run it in another terminal"
                .to_string(),
        );
    }
    let pane = PaneId::from_external(kept.pane_id.clone());
    let client =
        DaemonClient::connect(&crate::state::daemon_socket()).map_err(|e| e.to_string())?;

    let taken = take_terminal()?;
    draw(ENTER, false);

    let exit: Arc<Mutex<Option<i32>>> = Arc::default();
    let status = Arc::clone(&exit);
    let sink = Arc::new(move |event: PtyEvent| match event {
        PtyEvent::Chunk(chunk) => draw(&chunk.bytes, chunk.alternate_screen),
        PtyEvent::Exited { exit_code, .. } => {
            *status.lock() = exit_code;
            wake(ENDED);
        }
        PtyEvent::SecureInput { .. } => {}
    });
    let boundary = Box::new(|replay: Replay| {
        ALTERNATE.store(replay.alternate_screen, Ordering::Release);
    });
    client.on_disconnect(Box::new(|_| wake(LOST)));
    let shown = client
        .attach(&pane, size(), sink, boundary)
        .map_err(|e| e.to_string())?;

    let why = if shown.alive {
        carry(&client, &pane, taken.woken)?
    } else {
        ENDED
    };
    put_back();
    let name = kept.name();
    let said = match why {
        ENDED => match *exit.lock() {
            Some(code) => format!("tervin: {name} ended with status {code}\n"),
            None => format!("tervin: {name} ended\n"),
        },
        LOST => {
            return Err(format!(
                "lost the process that holds {name}. It cannot say whether that is still running"
            ))
        }
        _ => format!("tervin: left {name}, which goes on\n"),
    };
    let deadline = Instant::now() + 5 * A_MOMENT;
    write_out(said.as_bytes(), || Instant::now() >= deadline);
    Ok(())
}

/// Carry what is typed to the pane until something ends it, and say which.
fn carry(client: &DaemonClient, pane: &PaneId, woken: OwnedFd) -> Result<u8, String> {
    let mut woken = std::fs::File::from(woken);
    let mut typed = Typed::default();
    let mut buffer = [0; 4096];
    loop {
        if LEAVING.load(Ordering::Acquire) {
            return Ok(LEFT);
        }
        let mut ready = [libc::STDIN_FILENO, woken.as_raw_fd()].map(|fd| libc::pollfd {
            fd,
            events: libc::POLLIN,
            revents: 0,
        });
        // SAFETY: an array of two `pollfd`, with its length.
        if unsafe { libc::poll(ready.as_mut_ptr(), 2, -1) } < 0 {
            let e = std::io::Error::last_os_error();
            if e.kind() == std::io::ErrorKind::Interrupted {
                continue;
            }
            return Err(e.to_string());
        }
        if ready[1].revents != 0 {
            let mut why = [0];
            woken.read_exact(&mut why).map_err(|e| e.to_string())?;
            if why[0] != RESIZED {
                return Ok(why[0]);
            }
            if let Some((cols, rows)) = size() {
                let _ = client.resize(pane, cols, rows);
            }
        }
        if ready[0].revents != 0 {
            // SAFETY: at most the buffer's length into the buffer. Not `std::io::stdin`, whose
            // own buffer `poll` cannot see into.
            let read =
                unsafe { libc::read(libc::STDIN_FILENO, buffer.as_mut_ptr().cast(), buffer.len()) };
            let Some(read) = usize::try_from(read).ok().filter(|read| *read > 0) else {
                // The terminal went away.
                return Ok(LEFT);
            };
            let (send, leave) = typed.next(&buffer[..read]);
            if !send.is_empty() && client.write(pane, &send).is_err() {
                return Ok(LOST);
            }
            if leave {
                return Ok(LEFT);
            }
        }
    }
}

// --------------------------------------------------------------------- the way out

/// What is typed, watched for Ctrl-Backslash and then `d`.
///
/// Ctrl-Backslash is held until the next key: that one leaves if it is `d`, and otherwise both
/// go to the pane. A program can ask the terminal to spell keys out (the kitty protocol, or
/// xterm's modifyOtherKeys), and then neither arrives as its own byte.
#[derive(Default)]
struct Typed {
    held: Vec<u8>,
    /// The start of a spelled-out key whose end has not been read yet.
    cut: Vec<u8>,
}

/// The longest key a terminal spells out is well under this.
const LONGEST_KEY: usize = 64;

#[derive(PartialEq)]
enum Key {
    Prefix,
    Leave,
    /// A release, a repeat of the prefix, or a modifier alone: not the next key.
    Between,
    Other,
}

impl Typed {
    /// What to send to the pane, and whether to leave.
    fn next(&mut self, read: &[u8]) -> (Vec<u8>, bool) {
        let mut all = std::mem::take(&mut self.cut);
        all.extend_from_slice(read);
        let mut bytes = all.as_slice();
        let mut send = Vec::with_capacity(bytes.len());
        while !bytes.is_empty() {
            let length = key_length(bytes);
            // Longer than its start alone, which is also what Alt and `[` sends.
            if length > bytes.len() && (3..LONGEST_KEY).contains(&bytes.len()) {
                self.cut = bytes.to_vec();
                break;
            }
            let (key, rest) = bytes.split_at(length.min(bytes.len()));
            bytes = rest;
            match (key_of(key), self.held.is_empty()) {
                (Key::Prefix, true) | (Key::Between, false) => self.held.extend(key),
                (Key::Leave, false) => return (send, true),
                _ => {
                    send.append(&mut self.held);
                    send.extend(key);
                }
            }
        }
        (send, false)
    }
}

/// How many bytes the first key takes: a whole `ESC [ …` sequence, or one. More than there are
/// where the sequence has not ended.
fn key_length(bytes: &[u8]) -> usize {
    if !bytes.starts_with(b"\x1b[") {
        return 1;
    }
    let end = bytes[2..].iter().position(|b| (0x40..=0x7e).contains(b));
    end.map_or(bytes.len() + 1, |at| at + 3)
}

fn key_of(key: &[u8]) -> Key {
    const BACKSLASH: u32 = b'\\' as u32;
    const D: u32 = b'd' as u32;
    match key {
        [0x1c] => return Key::Prefix,
        [b'd'] => return Key::Leave,
        _ => {}
    }
    let Some((fields, last)) = key
        .strip_prefix(b"\x1b[")
        .and_then(|rest| std::str::from_utf8(rest).ok())
        .and_then(|rest| rest.split_at_checked(rest.len().saturating_sub(1)))
    else {
        return Key::Other;
    };
    let number = |text: Option<&str>| text.and_then(|text| text.parse::<u32>().ok());
    let fields: Vec<&str> = fields.split(';').collect();
    let (code, modifiers) = match (last, fields.as_slice()) {
        ("u", [code]) => (code, "1"),
        ("u", [code, modifiers, ..]) => (code, *modifiers),
        ("~", ["27", modifiers, code]) => (code, *modifiers),
        _ => return Key::Other,
    };
    let code = number(code.split(':').next()).unwrap_or(0);
    let mut modifiers = modifiers.split(':');
    // One more than the bits held; 4 is Control. The second number is 1 for a press, 2 for a
    // repeat and 3 for a release.
    let control = number(modifiers.next()).unwrap_or(1).saturating_sub(1) & 4 != 0;
    let event = number(modifiers.next()).unwrap_or(1);
    // 57441 to 57454 are the modifier keys themselves.
    if event == 3 || (57441..=57454).contains(&code) || (code == BACKSLASH && event == 2) {
        Key::Between
    } else if code == BACKSLASH && control {
        Key::Prefix
    } else if code == D && !control {
        Key::Leave
    } else {
        Key::Other
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ctrl_backslash_and_then_d_leaves_and_anything_else_reaches_the_pane() {
        let mut typed = Typed::default();
        assert_eq!(typed.next(b"ls\r"), (b"ls\r".to_vec(), false));
        // Held until the next key, and then both are sent.
        assert_eq!(typed.next(b"\x1c"), (vec![], false));
        assert_eq!(typed.next(b"x"), (b"\x1cx".to_vec(), false));
        assert_eq!(typed.next(b"\x1c\x1c"), (b"\x1c\x1c".to_vec(), false));
        assert_eq!(typed.next(b"d"), (b"d".to_vec(), false));
        // What came before it is not lost.
        assert_eq!(typed.next(b"a\x1cd"), (b"a".to_vec(), true));
    }

    #[test]
    fn it_leaves_a_program_that_has_the_terminal_spell_keys_out() {
        for keys in [
            // kitty, with releases and the Control key itself in between.
            "\x1b[57442;5u|\x1b[92;5u|\x1b[92;5:3u|\x1b[57442;1:3u|\x1b[100;1u",
            "\x1b[92;5:1u|\x1b[92;5:2u|d",
            "\x1b[92;69u|\x1b[100u",
            // Read in pieces: a read ends anywhere.
            "\x1b[92;|5u|\x1b[10|0u",
            // modifyOtherKeys.
            "\x1b[27;5;92~|d",
        ] {
            let mut typed = Typed::default();
            let left = keys.split('|').any(|key| typed.next(key.as_bytes()).1);
            assert!(left, "{keys:?}");
        }
        let mut typed = Typed::default();
        let arrow = b"\x1b[A\x1b[100;5u".to_vec();
        assert_eq!(typed.next(&arrow), (arrow, false));
    }
}
