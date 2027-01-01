//! A program that prints faster than its window draws waits for it (#1073), with real programs on
//! real PTYs, in the app's own panes and through a real daemon process.
//!
//! The page is the far end of a real Tauri channel that does what xterm.js does: it takes a write
//! until 50,000,000 bytes wait, refuses what comes then, and parses the rest on its own thread.
//! What the page itself does is `ui/src/lib/outputread.test.ts` and `output-waits.dom.test.tsx`.

#![cfg(unix)]

mod throwaway_home;

use std::collections::{HashMap, VecDeque};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use block_engine::BlockBuilder;
use tauri::ipc::{Channel, InvokeResponseBody};
use terminal_core::daemon::server::running_daemon_pid;
use terminal_core::hold::LEASE;
use terminal_core::{DaemonClient, PtyConfig, PtyEvent, Supervisor};
use tervin_app::output_flow::WAITS_ABOVE;
use tervin_app::pane_move::{begin, parcel, send, take, Route};
use tervin_app::state::{daemon_socket, AppState, PaneState, Terminals};
use tervin_core::{PaneId, SessionId};
use throwaway_home::ThrowawayHome;

/// `DISCARD_WATERMARK` in xterm.js's `WriteBuffer.ts`.
const XTERM_TAKES: u64 = 50_000_000;

/// The window reports once this much more is parsed: `REPORT_BYTES` in `outputread.ts`.
const REPORTS_EVERY: u64 = 1024 * 1024;

/// Every wait is on a process or a thread. Past this something is wrong, not slow.
const PATIENCE: Duration = Duration::from_secs(60);

fn until(what: &str, mut done: impl FnMut() -> bool) {
    let deadline = Instant::now() + PATIENCE;
    while !done() {
        assert!(Instant::now() < deadline, "{what} did not happen");
        std::thread::sleep(Duration::from_millis(5));
    }
}

struct App {
    state: Arc<AppState>,
    home: ThrowawayHome,
    _alone: MutexGuard<'static, ()>,
}

impl App {
    fn with(terminals: impl FnOnce(&Path) -> Terminals) -> Self {
        static ALONE: Mutex<()> = Mutex::new(());
        let alone = ALONE.lock().unwrap_or_else(|e| e.into_inner());
        let home = ThrowawayHome::new();
        std::env::set_var("HOME", home.path());
        std::env::remove_var("XDG_DATA_HOME");
        std::env::remove_var("XDG_CONFIG_HOME");
        std::env::remove_var("TERVIN_PANE");
        let state = AppState::with_terminals(terminals(home.path())).unwrap();
        Self {
            state,
            home,
            _alone: alone,
        }
    }

    fn in_process() -> Self {
        Self::with(|_| Terminals::in_process("a test"))
    }

    fn with_a_daemon() -> Self {
        Self::with(|_| {
            let tervin = Path::new(env!("CARGO_BIN_EXE_tervin"));
            tervin_app::kept::open(&daemon_socket(), tervin, &|question| {
                panic!("nothing here should ask: {question}")
            })
        })
    }

    /// `script` in a pane drawn by `page`, wired as `pty_spawn` wires one.
    fn pane(&self, script: &str, page: &Arc<Page>) -> PaneId {
        let id = PaneId::new();
        let cwd = self.home.path().display().to_string();
        self.state.open_pane(
            id.clone(),
            PaneState {
                builder: BlockBuilder::new(
                    id.clone(),
                    SessionId::new(),
                    cwd.clone(),
                    self.home.path().to_path_buf(),
                ),
                thread_id: None,
                title: None,
                exited: false,
                supervisor_lost: None,
                window: "main".into(),
            },
        );
        let terminals = Arc::clone(&self.state);
        let route = Route::new(
            page.channel(&self.state),
            Arc::new(AtomicBool::new(true)),
            Box::new(move |pane, on| terminals.terminals.hold(pane, on)),
            |to, event| {
                let _ = match event {
                    PtyEvent::Chunk(chunk) => to.send(InvokeResponseBody::Raw(chunk.bytes)),
                    // In the app this is an event of its own, so what is held here is the host's
                    // order, and not the window's.
                    PtyEvent::Exited { .. } => to.send(InvokeResponseBody::Json("exited".into())),
                    PtyEvent::SecureInput { .. } => Ok(()),
                };
            },
        );
        self.state.moves.route(id.clone(), Arc::clone(&route));
        let config = PtyConfig::command(
            id.clone(),
            "/bin/sh",
            vec!["-c".into(), script.into()],
            Some(cwd),
        );
        self.state
            .terminals
            .spawn(config, Arc::new(move |event| route.event(event)))
            .unwrap();
        id
    }
}

impl Drop for App {
    fn drop(&mut self) {
        for id in self.state.panes.read().keys() {
            let _ = self.state.terminals.close(id);
        }
        // By the pid that holds this home's own lock, and only where a test started one.
        if let Some(pid) = running_daemon_pid(&daemon_socket()) {
            // SAFETY: one signal, to a process this test started.
            unsafe { libc::kill(pid as libc::pid_t, libc::SIGKILL) };
        }
    }
}

/// One page's terminal: what xterm.js and `outputread.ts` are to a pane.
#[derive(Default)]
struct Page {
    queue: Mutex<VecDeque<InvokeResponseBody>>,
    arrived: AtomicU64,
    parsed: AtomicU64,
    most_waiting: AtomicU64,
    refused: AtomicUsize,
    /// Parses nothing while this is set.
    frozen: AtomicBool,
    /// Never says what it parsed.
    mute: AtomicBool,
    /// What it parsed, for a test that prints little.
    text: Mutex<Vec<u8>>,
    counting: Mutex<Counting>,
    /// The host asked what it parsed.
    asked: AtomicBool,
    /// The exit has arrived, and has been read behind everything before it.
    told: AtomicBool,
    exited: AtomicBool,
    over: AtomicBool,
}

impl Page {
    fn new() -> Arc<Self> {
        Arc::new(Self::default())
    }

    fn channel(self: &Arc<Self>, state: &Arc<AppState>) -> Channel<InvokeResponseBody> {
        let page = Arc::clone(self);
        let channel = Channel::new(move |body| {
            if let InvokeResponseBody::Raw(bytes) = &body {
                let arrived = page.arrived.load(Ordering::SeqCst);
                let waiting = arrived - page.parsed.load(Ordering::SeqCst);
                if waiting > XTERM_TAKES {
                    page.refused.fetch_add(1, Ordering::SeqCst);
                    return Ok(());
                }
                page.arrived.fetch_add(bytes.len() as u64, Ordering::SeqCst);
                let waiting = waiting + bytes.len() as u64;
                page.most_waiting.fetch_max(waiting, Ordering::SeqCst);
            }
            if let InvokeResponseBody::Json(said) = &body {
                // Answered by the page at once, and not behind what it has still to parse.
                if said.contains("waiting") {
                    page.asked.store(true, Ordering::SeqCst);
                    return Ok(());
                }
                page.told.store(true, Ordering::SeqCst);
            }
            page.queue.lock().unwrap().push_back(body);
            Ok(())
        });
        let (page, id, state) = (Arc::clone(self), channel.id(), Arc::downgrade(state));
        std::thread::spawn(move || {
            let mut said = 0;
            while !page.over.load(Ordering::SeqCst) {
                let next = match page.frozen.load(Ordering::SeqCst) {
                    true => None,
                    false => page.queue.lock().unwrap().pop_front(),
                };
                match next {
                    Some(InvokeResponseBody::Raw(bytes)) => page.parse(&bytes),
                    Some(InvokeResponseBody::Json(_)) => page.exited.store(true, Ordering::SeqCst),
                    None => std::thread::sleep(Duration::from_millis(1)),
                }
                let parsed = page.parsed.load(Ordering::SeqCst);
                let asked = page.asked.swap(false, Ordering::SeqCst);
                if (asked || parsed - said >= REPORTS_EVERY) && !page.mute.load(Ordering::SeqCst) {
                    said = parsed;
                    let Some(state) = state.upgrade() else { return };
                    state.moves.parsed(id, parsed);
                }
            }
        });
        channel
    }

    fn parse(&self, bytes: &[u8]) {
        self.counting.lock().unwrap().read(bytes);
        let mut text = self.text.lock().unwrap();
        if text.len() < 1024 * 1024 {
            text.extend_from_slice(bytes);
        }
        drop(text);
        self.parsed.fetch_add(bytes.len() as u64, Ordering::SeqCst);
    }

    fn says(&self, what: &str) -> bool {
        String::from_utf8_lossy(&self.text.lock().unwrap()).contains(what)
    }

    /// Whether nothing more arrives though the program has more to print and xterm would take it.
    fn stands_still(&self) -> bool {
        let before = self.arrived.load(Ordering::SeqCst);
        std::thread::sleep(Duration::from_millis(400));
        before > WAITS_ABOVE
            && before == self.arrived.load(Ordering::SeqCst)
            && self.refused.load(Ordering::SeqCst) == 0
            && !self.told.load(Ordering::SeqCst)
    }
}

impl Drop for Page {
    fn drop(&mut self) {
        self.over.store(true, Ordering::SeqCst);
    }
}

/// Reads what `seq 1 …` prints, and says where it first is anything else.
#[derive(Default)]
struct Counting {
    line: u64,
    owed: VecDeque<u8>,
    wrong_at: Option<u64>,
}

impl Counting {
    fn read(&mut self, bytes: &[u8]) {
        for byte in bytes {
            if self.owed.is_empty() {
                self.line += 1;
                self.owed.extend(format!("{}\n", self.line).bytes());
            }
            if self.owed.pop_front() != Some(*byte) && self.wrong_at.is_none() {
                self.wrong_at = Some(self.line);
            }
        }
    }
}

/// Lines past what xterm takes in all, and lines past the mark and under it.
const LINES: u64 = 8_000_000;
const SOME: u64 = 4_000_000;

/// `-opost`, because the kernel's own `\n` to `\r\n` is not exact: where a terminal is full it can
/// write the `\r` twice, read by nothing but `os.read` too.
fn count(lines: u64) -> String {
    format!("stty -opost; seq -f %.0f 1 {lines}")
}

fn every_byte_arrives(app: &App) {
    let page = Page::new();
    // A page that does not get to parse, until the program waits or xterm would be refusing.
    page.frozen.store(true, Ordering::SeqCst);
    app.pane(&count(LINES), &page);
    until("the program waiting", || {
        page.stands_still() || page.refused.load(Ordering::SeqCst) > 0
    });
    page.frozen.store(false, Ordering::SeqCst);
    until("the program ending", || page.exited.load(Ordering::SeqCst));
    page.over.store(true, Ordering::SeqCst);

    let most = page.most_waiting.load(Ordering::SeqCst);
    println!("most waiting: {most} bytes");
    assert!(page.arrived.load(Ordering::SeqCst) > XTERM_TAKES);
    assert_eq!(page.refused.load(Ordering::SeqCst), 0, "xterm refused some");
    let counting = page.counting.lock().unwrap();
    assert_eq!(counting.wrong_at, None, "a line is missing or out of place");
    // The exit came last, with every line before it.
    assert_eq!((counting.line, counting.owed.len()), (LINES, 0));
    assert!(most < XTERM_TAKES * 3 / 5, "{most} bytes waited");
}

#[test]
fn a_program_that_outruns_its_window_loses_no_byte() {
    every_byte_arrives(&App::in_process());
}

#[test]
fn a_program_that_outruns_its_window_loses_no_byte_through_the_daemon() {
    every_byte_arrives(&App::with_a_daemon());
}

/// Everything a person can still do while one pane waits.
fn only_the_busy_pane_waits(app: &App) {
    let mark = app.home.path().join("interrupted");
    let busy = Page::new();
    busy.frozen.store(true, Ordering::SeqCst);
    let busy_id = app.pane(
        &format!(
            "trap 'touch \"{}\"; echo the last words; exit 7' INT; \
             while :; do seq 1 1000; done",
            mark.display()
        ),
        &busy,
    );
    until("the busy pane waiting", || busy.stands_still());
    assert!(!busy.exited.load(Ordering::SeqCst));

    let quiet = Page::new();
    let quiet_id = app.pane("echo ready; exec cat", &quiet);
    until("another pane opening", || quiet.says("ready"));
    let asked = Instant::now();
    app.state.pane_write(&quiet_id, b"hello\n").unwrap();
    until("another pane answering", || quiet.says("hello\r\nhello"));
    assert!(
        asked.elapsed() < Duration::from_secs(5),
        "it waited with it"
    );
    // A call the daemon answers, and a resize of the pane that waits.
    assert!(app.state.terminals.pane_child(&busy_id).is_some());
    app.state.pane_resize(&busy_id, 100, 30).unwrap();

    app.state.pane_write(&busy_id, b"\x03").unwrap();
    until("Ctrl-C reaching the program", || mark.exists());

    // And what it printed last is drawn before its exit is.
    busy.frozen.store(false, Ordering::SeqCst);
    until("its exit", || busy.exited.load(Ordering::SeqCst));
    assert_eq!(busy.refused.load(Ordering::SeqCst), 0);
    assert_eq!(
        busy.parsed.load(Ordering::SeqCst),
        busy.arrived.load(Ordering::SeqCst),
        "the exit came before some output"
    );
}

#[test]
fn a_pane_that_waits_stops_no_other_pane_and_still_takes_ctrl_c() {
    only_the_busy_pane_waits(&App::in_process());
}

#[test]
fn a_pane_that_waits_stops_no_other_pane_and_still_takes_ctrl_c_through_the_daemon() {
    only_the_busy_pane_waits(&App::with_a_daemon());
}

fn closing_ends_the_wait(app: &App) {
    let page = Page::new();
    page.frozen.store(true, Ordering::SeqCst);
    let id = app.pane("while :; do seq 1 1000; done", &page);
    until("the pane waiting", || page.stands_still());
    app.state.terminals.close(&id).unwrap();
    page.frozen.store(false, Ordering::SeqCst);
    page.mute.store(true, Ordering::SeqCst);
    let closed = Instant::now();
    until("the exit", || page.exited.load(Ordering::SeqCst));
    assert!(closed.elapsed() < LEASE, "it waited out the lease");
}

#[test]
fn a_pane_that_waits_can_be_closed() {
    closing_ends_the_wait(&App::in_process());
}

#[test]
fn a_pane_that_waits_can_be_closed_through_the_daemon() {
    closing_ends_the_wait(&App::with_a_daemon());
}

#[test]
fn a_program_whose_window_never_says_what_it_read_goes_on_and_ends() {
    let app = App::in_process();
    let page = Page::new();
    page.mute.store(true, Ordering::SeqCst);
    // Under what xterm takes, as nothing is known of a window that says nothing.
    app.pane(&count(SOME), &page);
    until("the pane waiting", || page.stands_still());
    until("the program going on and ending", || {
        page.exited.load(Ordering::SeqCst)
    });
    assert_eq!(page.counting.lock().unwrap().line, SOME);
}

/// A lease that ran out between two answers would let some more through each time, for ever.
#[test]
fn a_window_that_answers_and_draws_nothing_is_sent_nothing_more() {
    let app = App::in_process();
    let page = Page::new();
    page.frozen.store(true, Ordering::SeqCst);
    app.pane("while :; do seq 1 1000; done", &page);
    until("the pane waiting", || page.stands_still());
    let waiting = page.arrived.load(Ordering::SeqCst);
    std::thread::sleep(LEASE * 2 + LEASE / 2);
    assert_eq!(page.arrived.load(Ordering::SeqCst), waiting);
}

#[test]
fn a_lost_report_is_made_up_for_by_the_next() {
    let app = App::in_process();
    let page = Page::new();
    page.mute.store(true, Ordering::SeqCst);
    app.pane(&count(SOME), &page);
    until("the pane waiting", || page.stands_still());
    until("all of it being parsed", || {
        page.parsed.load(Ordering::SeqCst) == page.arrived.load(Ordering::SeqCst)
    });
    // Every report so far was lost. This is the one the page sends when it is asked.
    let asked = Instant::now();
    page.mute.store(false, Ordering::SeqCst);
    until("the program ending", || page.exited.load(Ordering::SeqCst));
    assert!(asked.elapsed() < LEASE, "it waited out the lease");
}

#[test]
fn a_busy_pane_moves_to_another_window_whole_and_waits_for_that_one() {
    let app = App::in_process();
    let (from, to) = (Page::new(), Page::new());
    from.frozen.store(true, Ordering::SeqCst);
    let id = app.pane(&count(LINES), &from);
    until("the pane waiting", || from.stands_still());

    let (number, _) = begin(&app.state, "main", "main-2", vec![id.clone()], PATIENCE).unwrap();
    send(&app.state, number, "main", b"what it had drawn".to_vec()).unwrap();
    parcel(&app.state, number, "main-2").unwrap();
    let channels = HashMap::from([(id.to_string(), to.channel(&app.state))]);
    let taken = Instant::now();
    take(&app.state, number, "main-2", channels).unwrap();
    until("the program going on", || {
        to.arrived.load(Ordering::SeqCst) > WAITS_ABOVE
    });
    // Nothing the window it left has still to draw holds it up.
    assert!(taken.elapsed() < LEASE, "it waited out the lease");
    until("the program ending", || to.exited.load(Ordering::SeqCst));
    assert_eq!(to.refused.load(Ordering::SeqCst), 0);

    from.frozen.store(false, Ordering::SeqCst);
    until("the first window drawing its part", || {
        from.parsed.load(Ordering::SeqCst) == from.arrived.load(Ordering::SeqCst)
    });
    let both = from.arrived.load(Ordering::SeqCst) + to.arrived.load(Ordering::SeqCst);
    let whole: u64 = (1..=LINES).map(|n| n.ilog10() as u64 + 2).sum();
    assert_eq!(both, whole);
}

/// A daemon from before it could hold a pane, which is this one behind a relay that takes the
/// word of it out of every answer, and refuses a message it did not have, as that one would.
fn an_older_daemon(dir: &Path) -> (std::path::PathBuf, Arc<Supervisor>, Arc<AtomicBool>) {
    use std::io::{BufRead, Read, Write};
    let supervisor = Supervisor::bind(&dir.join("new.sock")).unwrap();
    let socket = dir.join("old.sock");
    let listener = UnixListener::bind(&socket).unwrap();
    let asked = Arc::new(AtomicBool::new(false));
    let (behind, saw) = (dir.join("new.sock"), Arc::clone(&asked));
    std::thread::spawn(move || {
        for near in listener.incoming().flatten() {
            let far = UnixStream::connect(&behind).unwrap();
            let (mut up, mut down) = (far.try_clone().unwrap(), near.try_clone().unwrap());
            let saw = Arc::clone(&saw);
            std::thread::spawn(move || {
                let mut buf = vec![0; 64 * 1024];
                let mut near = near;
                while let Ok(read @ 1..) = near.read(&mut buf) {
                    if String::from_utf8_lossy(&buf[..read]).contains(r#""control":"hold""#) {
                        saw.store(true, Ordering::SeqCst);
                    }
                    if up.write_all(&buf[..read]).is_err() {
                        break;
                    }
                }
            });
            std::thread::spawn(move || {
                let mut far = std::io::BufReader::new(far);
                loop {
                    let Ok(next) = far.fill_buf().map(|next| next.first().copied()) else {
                        return;
                    };
                    let mut message = Vec::new();
                    match next {
                        // One control message, which is a line.
                        Some(b'{') => {
                            let mut line = String::new();
                            far.read_line(&mut line).unwrap();
                            message.extend(line.replace(r#","holds":true"#, "").bytes());
                        }
                        // One frame: its header says how long the rest is.
                        Some(_) => {
                            let mut head = [0; 5];
                            far.read_exact(&mut head).unwrap();
                            let pane = u32::from_le_bytes(head[1..].try_into().unwrap()) as usize;
                            let mut rest = vec![0; pane + 9];
                            far.read_exact(&mut rest).unwrap();
                            let length = |at: usize| {
                                u32::from_le_bytes(rest[at..at + 4].try_into().unwrap()) as usize
                            };
                            let mut body = vec![0; length(pane + 1) + length(pane + 5)];
                            far.read_exact(&mut body).unwrap();
                            message.extend(head);
                            message.extend(rest);
                            message.extend(body);
                        }
                        None => return,
                    }
                    if down.write_all(&message).is_err() {
                        return;
                    }
                }
            });
        }
    });
    (socket, supervisor, asked)
}

#[test]
fn a_daemon_from_before_this_keeps_working_and_is_never_asked_to_hold() {
    let mut old = None;
    let app = App::with(|home| {
        let (socket, supervisor, asked) = an_older_daemon(home);
        let client = DaemonClient::connect(&socket).unwrap();
        old = Some((supervisor, asked));
        Terminals::over(&socket, client)
    });
    let page = Page::new();
    page.frozen.store(true, Ordering::SeqCst);
    // Past the mark and under what xterm takes: nothing waits, nothing is lost.
    let id = app.pane(&format!("{}; exec cat", count(SOME)), &page);
    until("all of it arriving", || {
        page.arrived.load(Ordering::SeqCst) > 30_000_000
    });
    page.frozen.store(false, Ordering::SeqCst);
    until("all of it being drawn", || {
        page.counting.lock().unwrap().line >= SOME
    });
    assert!(page.most_waiting.load(Ordering::SeqCst) > WAITS_ABOVE);
    assert_eq!(page.counting.lock().unwrap().wrong_at, None);
    app.state.pane_write(&id, b"\x04").unwrap();
    until("its exit", || page.exited.load(Ordering::SeqCst));
    let (_supervisor, asked) = old.unwrap();
    assert!(
        !asked.load(Ordering::SeqCst),
        "a message it would hang up on was sent to it"
    );
}
