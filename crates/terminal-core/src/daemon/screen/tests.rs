//! What a window attaching to a pane is given, held against what a window that never left
//! is showing.
//!
//! The panes are real: a real `Supervisor` on a real socket, a real pty, and a real `cat`
//! or `vim` in it. A watcher is attached from the start and never leaves, so the bytes it
//! was sent are the truth. A second client attaches later, and both streams are drawn in a
//! terminal of their own and compared. Inside the crate rather than in `tests/`, because
//! that terminal is the one `vt.rs` wraps and nothing outside has a use for it.
//!
//! A terminal agreeing with itself is not xterm agreeing with it. That half is
//! `ui/src/components/terminal-replay.dom.test.tsx`, which draws replays recorded here in the
//! window's own pane, and `tests/e2e/reattach.e2e.ts` drives the real app.

use super::model::{MAX_SCREEN_BYTES, MAX_SIDE};
use super::Screen;
use crate::daemon::vt::{cluster_of, width_of, Format, Terminal};
use crate::daemon::{DaemonClient, Replay, Supervisor, MAX_FRAME_BYTES};
use crate::pty::{PtyConfig, PtyEvent};
use parking_lot::Mutex;
use std::fmt::Write;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tempfile::TempDir;
use tervin_core::PaneId;

const COLS: u16 = 120;
const ROWS: u16 = 40;

/// Far more than any test writes, so what is compared is never what the drawing terminal
/// dropped.
const PLENTY: usize = 100_000;

// ------------------------------------------------------------------ what was drawn

/// Everything about a terminal that a person could tell from another one.
#[derive(Debug, PartialEq)]
struct Drawn {
    alternate: bool,
    cursor: (u16, u16),
    text: String,
    /// The library's own description of it: colours, modes, links, margins, cursor.
    styled: String,
}

fn drawn(terminal: &Terminal) -> Drawn {
    let text = |format| {
        String::from_utf8_lossy(&terminal.format(format, 0, usize::MAX).unwrap()).into_owned()
    };
    // A replay says outright that both character sets are ASCII, which is what they start
    // as, and the library's description tells the two apart.
    let ascii = |styled: String| styled.replace("\x1b(B", "").replace("\x1b)B", "");
    Drawn {
        alternate: terminal.alternate().unwrap(),
        cursor: terminal.cursor().unwrap(),
        text: text(Format::Plain),
        styled: ascii(text(Format::Vt)),
    }
}

fn terminal(cols: u16, rows: u16, bytes: &[u8]) -> Terminal {
    let mut terminal = Terminal::new(cols, rows, PLENTY, 1024 * 1024).unwrap();
    terminal.feed(bytes);
    terminal
}

fn assert_same(live: &Terminal, back: &Terminal, what: &str) {
    let (live, back) = (drawn(live), drawn(back));
    assert_eq!(live.text, back.text, "{what}: the text differs");
    let same = live.styled.bytes().zip(back.styled.bytes());
    let from = same.take_while(|(a, b)| a == b).count().saturating_sub(40);
    let near = |styled: &str| {
        let bytes = &styled.as_bytes()[from.min(styled.len())..];
        String::from_utf8_lossy(&bytes[..bytes.len().min(200)]).into_owned()
    };
    assert_eq!(
        near(&live.styled),
        near(&back.styled),
        "{what}: the styling differs"
    );
    assert_eq!(live, back, "{what}");
}

/// A build log in colour, the shape of output a person most often comes back to.
fn build_log(bytes: usize) -> String {
    let mut out = String::from("\x1b[1;32m~/src\x1b[0m $ cargo build\r\n");
    for i in 0.. {
        if out.len() >= bytes {
            break;
        }
        write!(
            out,
            "   \x1b[1;32mCompiling\x1b[0m crate-{i:05} (/src/crates/crate-{i:05}) \x1b[38;5;242mok\x1b[0m\r\n"
        )
        .unwrap();
    }
    out
}

// --------------------------------------------------------------------- the daemon

#[derive(Default)]
struct Seen {
    before: Vec<u8>,
    after: Vec<u8>,
    boundary: Option<Replay>,
    exited: bool,
}

/// One client's view of one pane.
struct Window {
    client: Arc<DaemonClient>,
    seen: Arc<Mutex<Seen>>,
}

impl Window {
    fn sink(&self) -> Arc<dyn Fn(PtyEvent) + Send + Sync> {
        let seen = Arc::clone(&self.seen);
        Arc::new(move |event| match event {
            PtyEvent::Chunk(chunk) => {
                assert!(chunk.bytes.len() < MAX_FRAME_BYTES);
                let mut seen = seen.lock();
                if seen.boundary.is_some() {
                    seen.after.extend(chunk.bytes);
                } else {
                    seen.before.extend(chunk.bytes);
                }
            }
            PtyEvent::Exited { .. } => seen.lock().exited = true,
            PtyEvent::SecureInput { .. } => {}
        })
    }

    fn connect(socket: &Path) -> Self {
        Self {
            client: DaemonClient::connect(socket).unwrap(),
            seen: Arc::default(),
        }
    }

    fn open(socket: &Path, pane: &PaneId, dir: &Path, script: &str, size: (u16, u16)) -> Self {
        let window = Self::connect(socket);
        let mut config = PtyConfig::command(
            pane.clone(),
            "/bin/sh",
            vec!["-c".into(), script.into()],
            Some(dir.display().to_string()),
        );
        (config.cols, config.rows) = size;
        window.client.spawn(config, window.sink()).unwrap();
        window
    }

    fn attach(socket: &Path, pane: &PaneId, size: Option<(u16, u16)>) -> Self {
        let window = Self::connect(socket);
        let seen = Arc::clone(&window.seen);
        let status = window
            .client
            .attach(
                pane,
                size,
                window.sink(),
                Box::new(move |replay| seen.lock().boundary = Some(replay)),
            )
            .unwrap();
        assert!(status.alive);
        until("the boundary", || window.seen.lock().boundary.is_some());
        window
    }

    fn type_in(&self, pane: &PaneId, keys: &str) {
        self.client.write(pane, keys.as_bytes()).unwrap();
    }

    /// Everything sent, on both sides of the boundary.
    fn all(&self) -> Vec<u8> {
        let seen = self.seen.lock();
        [&seen.before[..], &seen.after].concat()
    }

    fn replayed(&self) -> Vec<u8> {
        self.seen.lock().before.clone()
    }

    fn boundary(&self) -> Replay {
        self.seen.lock().boundary.clone().unwrap()
    }

    fn missing(&self) -> String {
        self.boundary().missing.unwrap_or_default()
    }

    fn wait_for(&self, text: &str) {
        until(text, || {
            let seen = self.seen.lock();
            // Only the end is looked at: this is asked again and again of a stream that
            // can be megabytes long.
            [&seen.before, &seen.after].iter().any(|bytes| {
                let tail = &bytes[bytes.len().saturating_sub(64 * 1024)..];
                tail.windows(text.len()).any(|at| at == text.as_bytes())
            })
        });
    }
}

fn until(what: &str, mut done: impl FnMut() -> bool) {
    let deadline = Instant::now() + Duration::from_secs(25);
    while !done() {
        assert!(Instant::now() < deadline, "{what:?} did not happen");
        std::thread::sleep(Duration::from_millis(5));
    }
}

/// Wait until a pane has been quiet for a while, for a program that says nothing when it
/// has finished drawing.
fn settled(window: &Window) {
    let mut last = (0, Instant::now());
    until("the pane went quiet", || {
        let now = window.all().len();
        if now != last.0 {
            last = (now, Instant::now());
        }
        now > 0 && last.1.elapsed() > Duration::from_millis(400)
    });
}

struct Daemon {
    dir: TempDir,
    supervisor: Arc<Supervisor>,
}

impl Daemon {
    fn start() -> Self {
        let dir = TempDir::new().unwrap();
        let supervisor = Supervisor::bind(&dir.path().join("d.sock")).unwrap();
        Self { dir, supervisor }
    }

    fn open(&self, pane: &PaneId, script: &str, size: (u16, u16)) -> Window {
        Window::open(
            self.supervisor.socket_path(),
            pane,
            self.dir.path(),
            script,
            size,
        )
    }

    fn attach(&self, pane: &PaneId, size: Option<(u16, u16)>) -> Window {
        Window::attach(self.supervisor.socket_path(), pane, size)
    }

    fn write(&self, name: &str, bytes: impl AsRef<[u8]>) {
        std::fs::write(self.dir.path().join(name), bytes).unwrap();
    }
}

/// Print a file as it is, say so, and wait.
///
/// `-opost`, so the bytes the pane sees are the ones in the file.
const PRINT: &str = "stty -opost -echo; cat one; until [ -f go ]; do sleep 0.02; done; \
                     cat two 2>/dev/null; sleep 60";

// ------------------------------------------------------------------------- claims

#[test]
fn a_pane_is_given_back_with_its_colours_history_links_and_cursor() {
    let daemon = Daemon::start();
    let pane = PaneId::from("pane_whole");
    let mut log = build_log(60 * 1024);
    // Characters two terminals can disagree about the width of, a link, and a wrapped line.
    log.push_str("\u{65e5}\u{672c}\u{8a9e} cafe\u{301} \x1b]8;;https://example.com\x1b\\link\x1b]8;;\x1b\\\r\n");
    log.push_str(&"wrap ".repeat(60));
    log.push_str("\r\n\x1b[2 q\x1b[?2004h\x1b[4;31mlast\x1b[0m $ ready");
    daemon.write("one", &log);
    let watcher = daemon.open(&pane, PRINT, (COLS, ROWS));
    watcher.wait_for("ready");

    let back = daemon.attach(&pane, Some((COLS, ROWS)));
    assert_same(
        &terminal(COLS, ROWS, &watcher.all()),
        &terminal(COLS, ROWS, &back.all()),
        "a pane at its prompt",
    );
    assert_eq!(back.boundary().bytes as usize, back.replayed().len());
    assert_eq!(back.boundary().missing, None, "nothing was left out");
    assert!(!back.boundary().alternate_screen);
    assert!(
        back.replayed().ends_with(b"\x1b[2 q"),
        "the cursor's shape was not given back"
    );
}

/// The ring this replaces held 256 KiB, which is about two thousand short lines and far
/// fewer coloured ones, and began wherever a chunk happened to.
#[test]
fn a_pane_that_wrote_a_mebibyte_is_given_back_its_last_thousand_lines_and_says_so() {
    let daemon = Daemon::start();
    let pane = PaneId::from("pane_long");
    daemon.write("one", build_log(1024 * 1024) + "ready");
    let watcher = daemon.open(&pane, PRINT, (COLS, ROWS));
    watcher.wait_for("ready");

    let back = daemon.attach(&pane, Some((COLS, ROWS)));
    let live = drawn(&terminal(COLS, ROWS, &watcher.all()));
    let shown = drawn(&terminal(COLS, ROWS, &back.all()));
    assert_eq!(shown.cursor, live.cursor);
    let lines: Vec<&str> = shown.text.lines().collect();
    assert!(
        lines.len() >= 1_000 + usize::from(ROWS) - 1 && lines.len() < 2_000,
        "{} lines came back",
        lines.len()
    );
    assert!(
        live.text.ends_with(&shown.text),
        "what came back is not the end of what was written"
    );
    assert!(
        back.missing().contains("last 1000 lines"),
        "older lines were dropped and the boundary said {:?}",
        back.missing()
    );
}

#[test]
fn vim_and_the_shell_under_it_both_come_back_while_another_pane_is_busy() {
    if !Path::new("/usr/bin/vim").exists() {
        return;
    }
    let daemon = Daemon::start();
    let (editor, busy) = (PaneId::from("pane_vim"), PaneId::from("pane_busy"));
    daemon.write("one", build_log(1024 * 1024) + "ready");
    daemon.write("shell", build_log(20 * 1024));
    daemon.write("file.rs", "fn main() {\n    // a line\n}\n".repeat(400));

    let vim = daemon.open(
        &editor,
        "cat shell; /usr/bin/vim -u NONE -N -c 'syntax on | set number laststatus=2' file.rs; \
         printf 'back at the shell'; sleep 60",
        (COLS, ROWS),
    );
    vim.wait_for("file.rs");
    let noisy = daemon.open(&busy, PRINT, (COLS, ROWS));
    noisy.wait_for("ready");
    // Half-page moves, an insert and a search, so the screen is the sum of many partial
    // repaints rather than one full one.
    for keys in ["\x04\x04", "ihello from vim\x1b", "/line\r", "\x15jjj"] {
        vim.type_in(&editor, keys);
        settled(&vim);
    }

    let back = daemon.attach(&editor, Some((COLS, ROWS)));
    assert!(
        back.boundary().alternate_screen,
        "the window was not told a program has the screen"
    );
    assert_same(
        &terminal(COLS, ROWS, &vim.all()),
        &terminal(COLS, ROWS, &back.all()),
        "vim's screen",
    );

    // Both windows see the same bytes from here, so only the replay can tell them apart.
    vim.type_in(&editor, "\x1b:q!\r");
    vim.wait_for("back at the shell");
    back.wait_for("back at the shell");
    let shell = terminal(COLS, ROWS, &back.all());
    assert!(!shell.alternate().unwrap());
    assert_same(
        &terminal(COLS, ROWS, &vim.all()),
        &shell,
        "the shell under vim",
    );

    let other = daemon.attach(&busy, Some((COLS, ROWS)));
    assert!(drawn(&terminal(COLS, ROWS, &other.all()))
        .text
        .ends_with("ready"));
}

#[test]
fn an_attach_inside_an_escape_sequence_or_a_character_loses_neither_half() {
    let one = "\x1b]133;C\x07plain ";
    for (name, start, end) in [
        ("a colour", &b"\x1b[1;3"[..], &b"1mred\x1b[0m done"[..]),
        ("a title", b"\x1b]2;half", b" a title\x07done"),
        ("a character", b"\xe6\x97", b"\xa5 done"),
    ] {
        let daemon = Daemon::start();
        let pane = PaneId::from("pane_cut");
        daemon.write("one", [one.as_bytes(), start].concat());
        daemon.write("two", end);
        let watcher = daemon.open(&pane, PRINT, (COLS, ROWS));
        let whole = one.len() + start.len();
        until("the first half", || watcher.all().len() == whole);

        let back = daemon.attach(&pane, Some((COLS, ROWS)));
        // Drawn at the boundary, as a window draws its own line there.
        let mut window = terminal(COLS, ROWS, &back.replayed());
        window.feed(b"[note]");
        daemon.write("go", "");
        back.wait_for("done");
        watcher.wait_for("done");
        window.feed(&back.seen.lock().after);

        let mut live = terminal(COLS, ROWS, one.as_bytes());
        live.feed(b"[note]");
        live.feed(&watcher.all()[one.len()..]);
        assert_same(&live, &window, name);
    }
}

/// The shell's own integration marks are what this is about: a mark whose start was sent
/// under the boundary is still counted from the chunk that carried it.
#[test]
fn a_marker_the_attach_cut_is_announced_as_begun_in_the_chunk_that_carries_its_start() {
    use crate::osc::PendingMarker;
    let daemon = Daemon::start();
    let pane = PaneId::from("pane_marker");
    daemon.write("one", b"out\x1b]133;D");
    daemon.write("two", b";0\x07$ ");
    let watcher = daemon.open(&pane, PRINT, (COLS, ROWS));
    until("the first half", || watcher.all().len() == 10);

    let window = Window::connect(daemon.supervisor.socket_path());
    let chunks = Arc::new(Mutex::new(Vec::new()));
    let (live, marks) = (Arc::new(Mutex::new(false)), Arc::clone(&chunks));
    let gate = Arc::clone(&live);
    window
        .client
        .attach(
            &pane,
            None,
            Arc::new(move |event| {
                if let (true, PtyEvent::Chunk(chunk)) = (*gate.lock(), event) {
                    marks.lock().push(chunk);
                }
            }),
            Box::new(move |_| *live.lock() = true),
        )
        .unwrap();
    until("the marker's start", || !chunks.lock().is_empty());
    daemon.write("go", "");
    until("its end", || chunks.lock().len() > 1);
    let chunks = chunks.lock();
    assert_eq!(chunks[0].bytes, b"\x1b]133;D");
    assert_eq!(chunks[0].pending_marker, PendingMarker::StartedAt(0));
    assert_eq!(chunks[1].signals.len(), 1);
    assert_eq!(chunks[1].signals[0].start, None);
}

#[test]
fn a_pane_resized_before_and_by_the_attach_comes_back_laid_out_for_the_window() {
    let daemon = Daemon::start();
    let pane = PaneId::from("pane_sized");
    let line = "0123456789".repeat(9);
    daemon.write("one", format!("{line}\r\n{line}\r\n$ ready"));
    let watcher = daemon.open(&pane, PRINT, (COLS, ROWS));
    watcher.wait_for("ready");

    let mut live = terminal(COLS, ROWS, &watcher.all());
    watcher.client.resize(&pane, 100, 30).unwrap();
    live.resize(100, 30).unwrap();
    // Asked through the same connection, so it is answered after the resize.
    until("the resize", || watcher.client.list().is_ok());
    let same = daemon.attach(&pane, None);
    assert_same(&live, &terminal(100, 30, &same.all()), "a resized pane");

    // Narrower than the lines, by the attach itself.
    let back = daemon.attach(&pane, Some((50, 20)));
    live.resize(50, 20).unwrap();
    let shown = terminal(50, 20, &back.all());
    assert_same(&live, &shown, "a pane attached at another size");
    assert_eq!(shown.cursor().unwrap(), (7, 4));
}

#[test]
fn a_replay_is_laid_out_for_the_size_its_own_attach_asked_for_whoever_else_resizes() {
    let daemon = Daemon::start();
    let pane = PaneId::from("pane_pulled");
    daemon.write("one", "0123456789".repeat(10));
    let watcher = daemon.open(&pane, PRINT, (COLS, ROWS));
    until("the line", || watcher.all().len() == 100);
    let stop = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let other = {
        let (stop, client, pane) = (stop.clone(), watcher.client.clone(), pane.clone());
        std::thread::spawn(move || {
            while !stop.load(std::sync::atomic::Ordering::Relaxed) {
                client.resize(&pane, COLS, ROWS).unwrap();
            }
        })
    };
    let cursors: Vec<_> = (0..100)
        .map(|_| {
            let back = daemon.attach(&pane, Some((80, ROWS)));
            terminal(80, ROWS, &back.replayed()).cursor().unwrap()
        })
        .collect();
    stop.store(true, std::sync::atomic::Ordering::Relaxed);
    other.join().unwrap();
    // One row down, where a line of a hundred characters ends at eighty columns.
    assert_eq!(cursors, vec![(20, 1); 100]);
}

#[test]
fn the_program_is_told_the_size_an_attach_asks_for() {
    let daemon = Daemon::start();
    let pane = PaneId::from("pane_told");
    let watcher = daemon.open(
        &pane,
        "trap 'echo \"size $(stty size) \"' WINCH; echo ready; while :; do sleep 0.05; done",
        (COLS, ROWS),
    );
    watcher.wait_for("ready");
    let _back = daemon.attach(&pane, Some((77, 21)));
    watcher.wait_for("size 21 77 ");
}

#[test]
fn a_pane_writing_all_through_an_attach_is_missing_no_line_and_repeats_none() {
    let daemon = Daemon::start();
    let pane = PaneId::from("pane_streaming");
    let watcher = daemon.open(
        &pane,
        "awk 'BEGIN{for(i=0;i<60000;i++)printf \"line-%d\\n\", i; print \"finished\"}'; sleep 60",
        (COLS, ROWS),
    );
    until("some output", || watcher.all().len() > 100_000);
    let back = daemon.attach(&pane, Some((COLS, ROWS)));
    back.wait_for("finished");

    let shown = drawn(&terminal(COLS, ROWS, &back.all())).text;
    let numbers: Vec<u32> = shown
        .lines()
        .filter_map(|line| line.strip_prefix("line-")?.parse().ok())
        .collect();
    assert_eq!(numbers.last(), Some(&59_999));
    assert!(numbers.len() > 1_000);
    assert!(
        numbers.windows(2).all(|pair| pair[1] == pair[0] + 1),
        "a line was lost or repeated around the boundary"
    );
}

#[test]
fn a_program_that_asks_the_terminal_a_question_is_never_answered_by_the_daemon() {
    let daemon = Daemon::start();
    let pane = PaneId::from("pane_asks");
    let watcher = daemon.open(
        &pane,
        // Device attributes, cursor position, background colour, a mode and the version.
        "stty raw -echo min 0 time 10; \
         printf '\\033[c\\033[>c\\033[6n\\033]11;?\\007\\033[?2026$p\\033[>q\\005'; \
         n=$(dd bs=1 count=1 2>/dev/null | wc -c); echo \"answered $n bytes.\"; sleep 60",
        (COLS, ROWS),
    );
    watcher.wait_for("bytes.");
    let said = String::from_utf8_lossy(&watcher.all()).into_owned();
    assert!(said.contains(" 0 bytes."), "{said:?}");
}

#[test]
fn a_pane_too_large_to_model_is_replayed_from_its_bytes_and_says_why() {
    let daemon = Daemon::start();
    let pane = PaneId::from("pane_vast");
    daemon.write("one", "hello ready");
    let watcher = daemon.open(&pane, PRINT, (MAX_SIDE + 1, ROWS));
    watcher.wait_for("ready");
    let back = daemon.attach(&pane, None);
    assert_eq!(back.replayed(), b"hello ready");
    assert!(
        back.missing()
            .contains("could not rebuild this pane's screen (it is 1001 by 40 cells"),
        "{:?}",
        back.missing()
    );

    // Under a full-screen program there are no bytes either, and it says only that.
    let pane = PaneId::from("pane_vast_program");
    daemon.write("one", "hello \x1b[?1049hready");
    let watcher = daemon.open(&pane, PRINT, (MAX_SIDE + 1, ROWS));
    watcher.wait_for("ready");
    let back = daemon.attach(&pane, None);
    assert_eq!(back.replayed(), b"");
    let missing = back.missing();
    assert!(missing.contains("nothing was replayed"), "{missing:?}");
    assert!(!missing.contains("was replayed instead"), "{missing:?}");
}

#[test]
fn a_pane_that_ends_gives_its_screen_back_to_the_system() {
    let daemon = Daemon::start();
    let pane = PaneId::from("pane_ends");
    let watcher = daemon.open(&pane, "echo ready; read x", (COLS, ROWS));
    watcher.wait_for("ready");
    let held = daemon
        .supervisor
        .backlog(&pane)
        .expect("a live pane has one");
    watcher.type_in(&pane, "\r");
    until("the exit", || watcher.seen.lock().exited);
    until("the screen being freed", || held.strong_count() == 0);
}

// ------------------------------------------------------- what the socket cannot show

fn screen(bytes: &[u8]) -> Screen {
    let mut screen = Screen::new(COLS, ROWS, false);
    screen.feed(bytes);
    screen
}

fn missing(bytes: &[u8]) -> String {
    screen(bytes).replay().unwrap().missing.unwrap_or_default()
}

/// What a shell or a program leaves set can put the other half of a replay in the wrong
/// place, so each is set on one screen and looked for on the other.
#[test]
fn neither_screen_of_a_replay_is_disturbed_by_what_the_other_left_set() {
    let shell = "first\r\nsecond\x1b[5;20r\x1b[?6h\x1b[4h\x1b[3;4H\x1b[1;41mred \x1b(0qq";
    let program = "\x1b[?1049h\x1b[2J\x1b[3;30r\x1b[10;5Hbody\x1b[?6h\x1b[44m\x1b[2;2Hinside";
    let after = "\x1b[?6l\x1b[?1049lx";
    for bytes in [
        shell.to_string(),
        format!("{shell}{program}"),
        format!("plain\x1b[?1049h\x1b[Hfull{}", " screen".repeat(20)),
    ] {
        let replay = screen(bytes.as_bytes()).replay().unwrap();
        let mut live = terminal(COLS, ROWS, bytes.as_bytes());
        let mut back = terminal(COLS, ROWS, &replay.bytes);
        assert_same(&live, &back, &format!("{bytes:?}"));
        if bytes.contains("?1049h") {
            live.feed(after.as_bytes());
            back.feed(after.as_bytes());
            assert_same(&live, &back, &format!("{bytes:?}, then the program quit"));
        }
    }

    // The two older ways onto the alternate screen are given back as the newer one, which
    // leaves a flag set that a window has no separate record of. What is seen is the same.
    for mode in [47, 1047] {
        let bytes = format!("plain\x1b[?{mode}h\x1b[Hold form");
        let replay = screen(bytes.as_bytes()).replay().unwrap();
        let mut live = terminal(COLS, ROWS, bytes.as_bytes());
        let mut back = terminal(COLS, ROWS, &replay.bytes);
        for then in [String::new(), format!("\x1b[?{mode}l")] {
            live.feed(then.as_bytes());
            back.feed(then.as_bytes());
            let (live, back) = (drawn(&live), drawn(&back));
            assert_eq!((live.text, live.cursor), (back.text, back.cursor), "{mode}");
        }
    }
}

#[test]
fn what_a_replay_leaves_out_is_named_and_what_only_looks_like_it_is_not() {
    for picture in [
        "\x1b_Ga=T,f=100;AAAA\x1b\\",
        "\x1b]1337;File=inline=1:AAAA\x07",
        "\x1b]1337;File=inline=0:AAAA\x07",
        "\x1bP0;1;0q#0;2;0;0;0#0~~\x1b\\",
    ] {
        assert!(
            missing(picture.as_bytes()).contains("image or file data"),
            "{picture:?}"
        );
        // However it was cut on the way in.
        for at in 1..picture.len() {
            let mut screen = screen(&picture.as_bytes()[..at]);
            screen.feed(&picture.as_bytes()[at..]);
            let missing = screen.replay().unwrap().missing.unwrap_or_default();
            assert!(
                missing.contains("image or file data"),
                "{picture:?} cut at {at}"
            );
        }
        assert_eq!(
            missing([picture.as_bytes(), b"\x1bc"].concat().as_slice()),
            ""
        );
    }
    for save in ["\x1b7", "\x1b[s", "\x1b[?1048h"] {
        for at in 1..=save.len() {
            let mut screen = screen(b"\x1b[2;4H");
            screen.feed(&save.as_bytes()[..at]);
            screen.feed(&save.as_bytes()[at..]);
            screen.feed(b"\x1b[9;9Helsewhere");
            let missing = screen.replay().unwrap().missing.unwrap_or_default();
            assert!(missing.contains("cursor position"), "{save:?} cut at {at}");
        }
    }
    assert!(missing(b"\x1b]4;1;rgb:00/ff/00\x07").contains("own colours"));
    assert!(missing(b"\x1b]11;#102030\x07").contains("own colours"));
    // Margins and the alternate screen, neither of which is a program saving the cursor. A
    // question about pictures, two other OSC 1337s and a DCS that is not a sixel.
    let none = b"\x1b[?69h\x1b[2;30s\x1b[?1049h\x1b[?1049l\x1b[?1000h\\x1b_Gi=31,s=1,v=1,a=q,t=d,f=24;AAAA\x1b\\\x1b]1337;SetMark\x07\
                 \x1b]1337;CurrentDir=/tmp\x07\x1bP+q544e\x1b\\\x1b]11;?\x07";
    assert_eq!(missing(none), "");
}

/// Every cell its own two colours, which is the most a cell can cost to send.
fn painted(cols: u16, rows: usize) -> String {
    let mut out = String::new();
    for row in 0..rows {
        for col in 0..usize::from(cols) {
            let cell = row * 131 + col;
            let [r, g, b, red, green, blue] =
                [251, 241, 239, 233, 229, 227].map(|prime| 100 + cell % prime % 150);
            write!(
                out,
                "\x1b[38;2;{r};{g};{b}m\x1b[48;2;{red};{green};{blue}m#"
            )
            .unwrap();
        }
        out.push_str("\x1b[0m\r\n");
    }
    out
}

#[test]
fn a_replay_too_large_to_send_keeps_the_newest_history_that_fits_and_says_how_much() {
    let deep = painted(COLS, 900) + "ready";
    let replay = screen(deep.as_bytes()).replay().unwrap();
    assert!(replay.bytes.len() <= MAX_SCREEN_BYTES);
    let live = drawn(&terminal(COLS, ROWS, deep.as_bytes()));
    let back = drawn(&terminal(COLS, ROWS, &replay.bytes));
    assert_eq!(live.cursor, back.cursor);
    assert!(live.styled.ends_with(&back.styled[back.styled.len() / 2..]));
    assert!(live.text.ends_with(&back.text));
    let above = back.text.lines().count() - usize::from(ROWS);
    assert!(above > 300, "{above} lines of history were sent");
    let missing = replay.missing.unwrap();
    assert!(
        missing.contains(&format!("only the newest {above} of the 861 lines")),
        "{missing:?}"
    );
}

/// What a client's queue is sized against is everything an attach adds to it.
#[test]
fn nothing_sent_after_the_history_takes_a_replay_past_its_bound() {
    let deep = painted(COLS, 900);
    let program = format!("\x1b[?1049h\x1b[H{}", painted(COLS, 30));
    let title = format!("\x1b]2;{}", "a".repeat(900 * 1024));
    for (name, bytes) in [
        ("a cursor shape", format!("{deep}\x1b[2 q")),
        ("a program", format!("{deep}{program}")),
        ("half a title", format!("{deep}{title}")),
        // The history alone fits here, with less to spare than the title takes.
        ("the title only", format!("{}{title}", painted(COLS, 640))),
        ("all three", format!("{deep}\x1b[2 q{program}{title}")),
    ] {
        let replay = screen(bytes.as_bytes()).replay().unwrap();
        let sent = replay.bytes.len() + replay.unfinished.len();
        assert!(sent <= MAX_SCREEN_BYTES, "{name}: {sent} bytes");
        assert!(sent > MAX_SCREEN_BYTES * 9 / 10, "{name}: {sent} bytes");
    }
}

const WOMAN_CODING: &str = "\u{1f469}\u{200d}\u{1f4bb}";

/// Between the sequence and the text in one read, because both sides read them that way.
#[test]
fn an_emoji_takes_the_cells_of_the_mode_its_pane_is_in_and_a_reset_goes_back_to_how_it_opened() {
    let column = |graphemes, before: &str| {
        let mut screen = Screen::new(COLS, ROWS, graphemes);
        screen.feed(format!("{before}{WOMAN_CODING}").as_bytes());
        let cursor = screen.terminal.as_ref().unwrap().cursor().unwrap();
        cursor.0
    };
    assert_eq!(column(false, ""), 4);
    assert_eq!(column(false, "\x1b[?2027h"), 2);
    assert_eq!(column(false, "\x1b[?2027h\x1bc"), 4);
    assert_eq!(column(true, ""), 2);
    assert_eq!(column(true, "\x1b[?2027l"), 4);
    assert_eq!(column(true, "\x1b[?2027l\x1bc"), 2);
}

/// Everything that measures the pane reads the mode from its output, so the first window, the
/// daemon's model and a window attached later cannot have been told different things.
#[test]
fn a_pane_opened_to_join_characters_says_so_ahead_of_everything_and_again_on_every_attach() {
    let daemon = Daemon::start();
    daemon.write("one", format!("{WOMAN_CODING}ready"));
    // The second is past what is modelled, so it is given back from its bytes.
    for (name, cols) in [("pane_joined", COLS), ("pane_joined_vast", MAX_SIDE + 1)] {
        let pane = PaneId::from(name);
        let first = Window::connect(daemon.supervisor.socket_path());
        let mut config = PtyConfig::command(
            pane.clone(),
            "/bin/sh",
            vec!["-c".into(), PRINT.into()],
            Some(daemon.dir.path().display().to_string()),
        );
        (config.cols, config.rows) = (cols, ROWS);
        config.graphemes = true;
        first.client.spawn(config, first.sink()).unwrap();
        first.wait_for("ready");
        assert_eq!(
            first.all(),
            format!("\x1b[?2027h{WOMAN_CODING}ready").as_bytes()
        );

        let back = daemon.attach(&pane, None);
        assert!(back.replayed().starts_with(b"\x1b[?2027h"), "{name}");
        assert_eq!(back.boundary().bytes, back.replayed().len() as u64);
        if cols == COLS {
            let window = terminal(COLS, ROWS, &back.replayed());
            assert_eq!(window.cursor().unwrap(), (7, 0));
        }
    }
}

/// Past what is modelled, so from bytes: what a program asked for is not how the pane opened,
/// and a request older than the bytes kept still stands.
#[test]
fn a_replay_from_bytes_says_how_the_pane_opened_and_what_was_asked_for_before_they_begin() {
    let daemon = Daemon::start();
    let lines = "0123456789abcde\n".repeat(20 * 1024);
    for (name, written, opens) in [
        (
            "pane_asked",
            "\x1b[?2027hready".to_string(),
            "\x1b[?2027l\x1b[?2027l\x1b[?2027hready",
        ),
        (
            "pane_evicted",
            format!("\x1b[?2027h{lines}ready"),
            "\x1b[?2027l\x1b[?2027h",
        ),
    ] {
        let pane = PaneId::from(name);
        daemon.write("one", written);
        daemon
            .open(&pane, PRINT, (MAX_SIDE + 1, ROWS))
            .wait_for("ready");
        let back = daemon.attach(&pane, None);
        assert!(back.replayed().starts_with(opens.as_bytes()), "{name}");
        assert_eq!(back.boundary().bytes, back.replayed().len() as u64);
    }
}

/// A chunk is read as the program having written something, a prompt on another machine say.
#[test]
fn a_program_that_has_written_nothing_is_not_made_to_look_as_if_it_had() {
    let daemon = Daemon::start();
    let pane = PaneId::from("pane_silent");
    let window = Window::connect(daemon.supervisor.socket_path());
    let mut config = PtyConfig::command(pane, "/bin/sleep", vec!["60".into()], None);
    config.graphemes = true;
    window.client.spawn(config, window.sink()).unwrap();
    std::thread::sleep(Duration::from_millis(200));
    assert_eq!(window.all(), b"");
}

/// The window keeps the first as what a reset goes back to, and a pane nobody turned it on in
/// is sent what it always was.
#[test]
fn a_replay_says_how_its_pane_was_opened_before_what_a_program_asked_for() {
    let replay = |graphemes, bytes: &[u8]| {
        let mut screen = Screen::new(COLS, ROWS, graphemes);
        screen.feed(bytes);
        String::from_utf8(screen.replay().unwrap().bytes).unwrap()
    };
    assert!(!replay(false, b"hello").contains("2027"));
    assert!(replay(false, b"\x1b[?2027h").starts_with("\x1b[?2027l\x1b[?2027h"));
    assert!(replay(true, b"\x1b[?2027l").starts_with("\x1b[?2027h\x1b[?2027l"));
}

/// The pane's output waits for this, so it is measured on the panes that cost the most:
/// history past what fits, a second screen to copy, and each side at its longest.
#[test]
fn the_heaviest_pane_holds_its_output_up_for_less_than_a_tenth_of_a_second() {
    for (cols, rows) in [(COLS, ROWS), (300, 100), (MAX_SIDE, 60)] {
        let mut screen = Screen::new(cols, rows, false);
        // In parts, because a test beside this one measures the memory of the process.
        for _ in 0..28 {
            screen.feed(painted(cols, 50).as_bytes());
        }
        for program in [
            String::new(),
            format!("\x1b[?1049h\x1b[H{}", painted(cols, usize::from(rows))),
        ] {
            screen.feed(program.as_bytes());
            let took = (0..5).map(|_| {
                let from = Instant::now();
                let _ = screen.replay();
                from.elapsed()
            });
            // The quickest of a few, because the others are partly this machine's load.
            let took = took.min().unwrap();
            println!("{cols} by {rows}, {} bytes on: {took:?}", program.len());
            assert!(
                took < Duration::from_millis(100),
                "{cols} by {rows}: {took:?}"
            );
        }
    }
}

/// What the window's own test draws, in `terminal-replay.dom.test.tsx`.
const RECORDED: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../ui/src/components/__fixtures__/reattach-replays.json"
);

/// This file compares one libghostty terminal with another. The window compares what these
/// replays make of an xterm with what the pane's own output makes of one, and this is what
/// says that they are the replays the daemon sends. Written again with
/// `TERVIN_RECORD=1 cargo test -p terminal-core --lib recorded_for_the_window`.
#[test]
fn the_replays_recorded_for_the_window_are_the_ones_sent_today() {
    let mut log = build_log(6 * 1024);
    log.push_str("\u{65e5}\u{672c}\u{8a9e} cafe\u{301} \u{1f469}\u{200d}\u{1f4bb} \x1b]8;;https://example.com\x1b\\link\x1b]8;;\x1b\\\r\n");
    log.push_str("\x1b[1;34mbold blue\x1b[0m \x1b[38;5;4mthe same by number\x1b[0m \x1b[48;2;1;2;3mrgb\x1b[0m\r\n");
    log.push_str(&"wrap ".repeat(40));
    log.push_str("\r\n\x1b[32m~\x1b[0m $ ");
    let program = "\x1b[?1049h\x1b[2J\x1b[H\x1b[7mfile.rs\x1b[0m\x1b[3;20r\x1b[4;1Hfn main() {\r\n\
                   \x1b(0lqqk\x1b(B\r\n}\x1b[24;1H\x1b[1m-- INSERT --\x1b[0m\x1b[5;3H\x1b[36m";
    // A reset goes back to how the pane was opened, which only one of the two says.
    const OPENED: &str = "joined characters in a pane opened to join them";
    let joined = "\u{1f469}\u{200d}\u{1f4bb}|\u{1f44d}\u{1f3fd}|2\u{fe0f}\u{20e3}|\u{915}\u{94d}\u{937}\u{93f}|";
    let after_reset = "\x1bc\u{1f469}\u{200d}\u{1f4bb}|\x1b[Dx";
    let panes = [
        (
            "a prompt under a build log",
            log.clone(),
            "ls\r\n\x1b[1mfile.rs\x1b[0m\r\n",
        ),
        (
            "a prompt that reads focus, mouse and pasted text",
            format!("{log}\x1b[?1004h\x1b[?1000h\x1b[?1006h\x1b[?2004h\x1b[?1h"),
            "x",
        ),
        (
            "a cursor back inside what was printed",
            "one\r\ntwo\r\nthree\r\nfour\x1b[1;31m\x1b[1;2H".to_string(),
            "X\x1b[K",
        ),
        (
            "a full-screen program over a shell",
            format!("{log}{program}"),
            "typed\r\n\r\nmore",
        ),
        (
            "a full-screen program that then quits",
            format!("{log}{program}"),
            "\x1b[r\x1b[0m\x1b[?1049lback at the shell",
        ),
        ("half a colour", format!("{log}\x1b[3"), "1mred\x1b[0m"),
        (OPENED, format!("\x1b[?2027h{joined}"), after_reset),
        (
            "joined characters after a program asked for them",
            format!("\x1b[?2027h{joined}"),
            after_reset,
        ),
    ];
    let (cols, rows) = (80, 24);
    let recorded: Vec<_> = panes
        .into_iter()
        .map(|(name, before, next)| {
            let graphemes = name == OPENED;
            let mut screen = Screen::new(cols, rows, graphemes);
            screen.feed(before.as_bytes());
            let sent = screen.replay().unwrap();
            let text = |bytes| String::from_utf8(bytes).unwrap();
            serde_json::json!({
                "name": name,
                "size": [cols, rows],
                "graphemes": graphemes,
                "before": before,
                "replay": text(sent.bytes),
                "alternate": sent.alternate,
                "next": text(sent.unfinished) + next,
                "live": next,
            })
        })
        .collect();
    let today = serde_json::to_string_pretty(&recorded).unwrap() + "\n";
    if std::env::var_os("TERVIN_RECORD").is_some() {
        std::fs::write(RECORDED, &today).unwrap();
    }
    let kept = std::fs::read_to_string(RECORDED).unwrap_or_default();
    assert!(
        kept == today,
        "the replays the window is tested with are not the ones the daemon sends"
    );
}

#[test]
fn a_sequence_that_never_ends_costs_a_bounded_amount_and_is_owned_up_to() {
    for opening in ["\x1b]2;", "\x1b_G", "\x1bPq", "\x1b]1337;File=:"] {
        let mut screen = screen(opening.as_bytes());
        let before = resident_bytes();
        let block = vec![b'A'; 1024 * 1024];
        for _ in 0..256 {
            screen.feed(&block);
        }
        let grown = resident_bytes().saturating_sub(before);
        // Loose, because the tests beside this one are part of the same measurement. What
        // it has to tell apart is holding the sequence and not.
        assert!(
            grown < 200 * 1024 * 1024,
            "{opening:?} grew by {grown} bytes"
        );
        let replay = screen.replay().unwrap();
        assert!(replay.unfinished.is_empty());
        assert!(
            replay
                .missing
                .unwrap_or_default()
                .contains("part-way through"),
            "{opening:?}"
        );
    }
}

/// The library drops history a page at a time, and a narrow page is over a thousand lines.
#[test]
fn a_thousand_lines_are_kept_at_any_width_and_a_full_pane_costs_a_mebibyte_or_two() {
    for cols in [20, 40, 80, COLS, 200, 300, MAX_SIDE] {
        let mut pane = Screen::new(cols, ROWS, false);
        let resident = |pane: &Screen| pane.terminal.as_ref().unwrap().resident().unwrap();
        let quiet = resident(&pane);
        let (mut fewest, mut most, mut full) = (usize::MAX, 0, 0);
        for i in 0..12_000 {
            pane.feed(format!("\x1b[1;32mCompiling\x1b[0m {i}\r\n").as_bytes());
            if i > 5_000 {
                let rows = pane.terminal.as_ref().unwrap().history().unwrap();
                (fewest, most) = (fewest.min(rows), most.max(rows));
                full = full.max(resident(&pane));
            }
        }
        println!(
            "{cols} columns: {fewest} to {most} lines, {} KiB quiet, {} KiB full",
            quiet / 1024,
            full / 1024
        );
        assert!(fewest >= 1_000, "{cols} columns kept {fewest} lines");
        if cols <= COLS {
            assert!(full < 2 * 1024 * 1024, "{cols} columns held {full} bytes");
        }
    }
}

/// This process's resident size, as `ps` gives it.
fn resident_bytes() -> usize {
    let out = std::process::Command::new("/bin/ps")
        .args(["-o", "rss=", "-p", &std::process::id().to_string()])
        .output()
        .unwrap();
    let kib: usize = String::from_utf8_lossy(&out.stdout).trim().parse().unwrap();
    kib * 1024
}

/// What the window's own table says of each run of characters.
const WIDTHS: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../ui/src/lib/terminal-widths.json"
);
/// Text of every kind the two could disagree about, and the columns the library gives it.
const CORPUS: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../ui/src/lib/__fixtures__/terminal-widths.txt"
);

/// One character as `graphemes.ts` reads it: its width in the lowest two bits, then the two
/// questions only an emoji answers, then what it joins to. Each is asked of the library.
fn read(cp: u32) -> u32 {
    let joins = |cps: &[u32]| cluster_of(cps).0 == cps.len();
    let (hangul_l, hangul_v, hangul_t) = (0x1100, 0x1161, 0x11a8);
    let (ka, virama, woman, zwj) = (0x915, 0x94d, 0x1f469, 0x200d);
    let kind = if cp == zwj {
        1
    } else if joins(&[0x61, cp]) {
        // A mark, and one that joins the consonant after it to the one before.
        2 + u32::from(joins(&[ka, cp, ka]))
    } else if joins(&[cp, 0x61]) {
        4
    } else if joins(&[0x1f1e6, cp]) {
        5
    } else if joins(&[hangul_l, cp]) {
        match (joins(&[cp, hangul_l]), joins(&[cp, hangul_v])) {
            (true, _) => 6,
            // A vowel goes after another one, and a syllable that ends in one does not.
            (_, true) => 7 + u32::from(!joins(&[hangul_v, cp])),
            _ => 9,
        }
    } else if joins(&[hangul_t, cp]) {
        10
    } else if joins(&[woman, zwj, cp]) {
        11
    } else if joins(&[ka, virama, cp]) {
        12
    } else {
        0
    };
    let emoji_form = width_of(cp) == 1 && cluster_of(&[cp, 0xfe0f]) == (2, 2);
    let takes_skin_tone = joins(&[cp, 0x1f3fb]) && kind != 4;
    u32::from(width_of(cp))
        | u32::from(emoji_form) << 2
        | u32::from(takes_skin_tone) << 3
        | kind << 4
}

/// `graphemes.ts` measures with this table. Written again with
/// `TERVIN_RECORD=1 cargo test -p terminal-core --lib the_window_measures`.
#[test]
fn the_window_measures_every_character_as_the_library_does() {
    let mut runs: Vec<(u32, u32)> = Vec::new();
    for cp in 0..=0x10_ffff {
        let read = read(cp);
        if runs.last().is_none_or(|run| run.1 != read) {
            runs.push((cp, read));
        }
    }
    let runs: Vec<String> = runs.iter().map(|(cp, w)| format!("{cp},{w}")).collect();
    let table = format!("[{}]\n", runs.join(","));
    if std::env::var_os("TERVIN_RECORD").is_some() {
        std::fs::write(WIDTHS, &table).unwrap();
    }
    assert!(
        std::fs::read_to_string(WIDTHS).unwrap() == table,
        "{WIDTHS} is not the library's table"
    );
}

/// The other half is `graphemes.dom.test.ts`, which writes the same text to an xterm. Written
/// again with `TERVIN_RECORD=1 cargo test -p terminal-core --lib the_window_is_held_to`.
#[test]
fn the_columns_the_window_is_held_to_are_the_ones_a_held_pane_gives() {
    let corpus = std::fs::read_to_string(CORPUS).unwrap();
    let mut today = String::new();
    for line in corpus.lines() {
        if line.starts_with('#') || line.is_empty() {
            today += line;
        } else {
            let mut fields = line.split(';');
            let (kind, points) = (fields.next().unwrap(), fields.next().unwrap());
            let text: String = points
                .split(' ')
                .map(|cp| char::from_u32(u32::from_str_radix(cp, 16).unwrap()).unwrap())
                .collect();
            let column = |graphemes| {
                let mut pane = Terminal::new(COLS, ROWS, 0, 1024).unwrap();
                pane.set_graphemes(graphemes).unwrap();
                pane.feed(format!("x{text}|").as_bytes());
                pane.cursor().unwrap().0 - 2
            };
            write!(today, "{kind};{points};{};{}", column(false), column(true)).unwrap();
        }
        today.push('\n');
    }
    if std::env::var_os("TERVIN_RECORD").is_some() {
        std::fs::write(CORPUS, &today).unwrap();
    }
    assert!(
        std::fs::read_to_string(CORPUS).unwrap() == today,
        "{CORPUS} is not what the library gives"
    );
}
