//! A program asks to read the clipboard, over a real pty (#1025).
//!
//! The program is `/bin/sh`: it writes OSC 52's question, reads the reply off its own terminal in
//! raw mode and says what it got. So "nothing was handed over" is read where the program reads it.
//! The clipboard is given in place of macOS's: a test must neither read nor replace a person's.

mod throwaway_home;

use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use block_engine::BlockBuilder;
use terminal_core::{PtyConfig, PtyEvent};
use tervin_app::clipboard_read::{ask, hand_over, Asked, Board, Refusal, Request, HOSTS_KEY};
use tervin_app::state::{AppState, PaneState};
use tervin_core::{PaneId, SessionId};

const PATIENCE: Duration = Duration::from_secs(10);

/// `HOME` is process-wide, as in `system_color_scheme.rs`.
fn one_at_a_time() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

struct Pane {
    _home: throwaway_home::ThrowawayHome,
    state: Arc<AppState>,
    id: PaneId,
    output: Arc<Mutex<Vec<u8>>>,
}

/// Asks, and then prints every byte that arrives.
const ASKS: &str = r"stty raw -echo; printf '\033]52;c;?\007asked'; cat";

impl Pane {
    fn open() -> Self {
        let home = throwaway_home::ThrowawayHome::new();
        std::env::set_var("HOME", home.path());
        let state = AppState::new().expect("application state");
        let id = PaneId::new();
        let cwd = home.path().display().to_string();
        let builder = BlockBuilder::new(
            id.clone(),
            SessionId::new(),
            &cwd,
            home.path().join("spill"),
        );
        let pane = PaneState {
            builder,
            thread_id: None,
            title: None,
            exited: false,
            supervisor_lost: None,
            window: "main".into(),
        };
        state.open_pane(id.clone(), pane);
        let output = Arc::new(Mutex::new(Vec::new()));
        let (sink_state, sink_output) = (Arc::clone(&state), Arc::clone(&output));
        let sink = Arc::new(move |event: PtyEvent| {
            if let PtyEvent::Chunk(chunk) = event {
                if let Some(pane) = sink_state.panes.write().get_mut(&chunk.pane_id) {
                    pane.builder.consume(&chunk);
                }
                sink_output.lock().unwrap().extend_from_slice(&chunk.bytes);
            }
        });
        let config = PtyConfig::command(
            id.clone(),
            "/bin/sh",
            vec!["-c".into(), ASKS.into()],
            Some(cwd),
        );
        state.terminals.spawn(config, sink).expect("a pty");
        let pane = Self {
            _home: home,
            state,
            id,
            output,
        };
        assert!(pane.prints(b"asked", PATIENCE), "the program never asked");
        pane.reports(RUN);
        pane
    }

    fn prints(&self, needle: &[u8], within: Duration) -> bool {
        let until = Instant::now() + within;
        loop {
            let seen = self.output.lock().unwrap();
            if seen.windows(needle.len()).any(|w| w == needle) {
                return true;
            }
            drop(seen);
            if Instant::now() > until {
                return false;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
    }

    /// What the pane's shell reports, as its hook would.
    fn reports(&self, bytes: &[u8]) {
        let mut read = terminal_core::ChunkAssembler::believing_every_mark();
        read.push(bytes);
        let chunk = read.take(self.id.clone(), false, false);
        let mut panes = self.state.panes.write();
        panes.get_mut(&self.id).unwrap().builder.consume(&chunk);
    }

    fn request(&self, host: &str) -> Request {
        Request {
            pane: self.id.clone(),
            host: host.into(),
            selection: "c".into(),
            block: self.state.panes.read()[&self.id].builder.command_id(),
        }
    }

    fn asks(&self, host: &str) -> Result<Asked, Refusal> {
        let board = holds("s3cret", 7);
        ask(&self.state, &self.request(host), |_| true, board)
    }
}

/// `vim` starts, as a shell's own hook says it.
const RUN: &[u8] = b"\x1b]133;A\x07\x1b]7373;cmd=dmlt\x07\x1b]133;C\x07";
const END: &[u8] = b"\x1b]133;D;0\x07\x1b]133;A\x07";

impl Drop for Pane {
    fn drop(&mut self) {
        let _ = self.state.terminals.close(&self.id);
    }
}

fn holds(text: &str, change: isize) -> impl FnOnce() -> Option<Board> {
    let text = text.to_string();
    move || Some(Board { change, text })
}

/// `s3cret`, as OSC 52 carries it.
const REPLY: &[u8] = b"\x1b]52;c;czNjcmV0\x1b\\";

#[test]
fn a_program_gets_the_clipboard_after_a_yes_and_nothing_before_one() {
    let _guard = one_at_a_time();
    let pane = Pane::open();
    let asked = pane.asks("local").expect("a question");
    assert_eq!(asked.bytes, 6);
    assert!(
        !pane.prints(b"czNjcmV0", Duration::from_millis(400)),
        "the program had the clipboard before anybody answered"
    );
    hand_over(&pane.state, &asked, holds("s3cret", 7)).expect("handed over");
    assert!(pane.prints(REPLY, PATIENCE), "the reply never arrived");
}

#[test]
fn a_no_hands_nothing_over_and_a_later_yes_to_it_does_not_either() {
    let _guard = one_at_a_time();
    let pane = Pane::open();
    let reads = &pane.state.clipboard_reads;
    let id = reads.begin(&pane.id, Instant::now()).unwrap();
    let say = |allow| {
        tervin_app::clipboard_read::answer(&pane.state, "main", id, allow, holds("s3cret", 7))
    };
    assert_eq!(say(false), Ok(()));
    assert_eq!(say(true), Err(Refusal::ProgramGone));
    assert!(!pane.prints(b"czNjcmV0", Duration::from_millis(400)));
}

#[test]
fn nobody_is_asked_while_the_window_is_not_in_front_and_the_clipboard_is_not_read() {
    let _guard = one_at_a_time();
    let pane = Pane::open();
    let refused = ask(
        &pane.state,
        &pane.request("local"),
        |_| false,
        || panic!("the clipboard was read for a request nobody sees"),
    );
    assert_eq!(refused, Err(Refusal::NotInFront));

    // Nor in one the person left while the clipboard was read.
    let front = std::cell::Cell::new(true);
    let refused = ask(
        &pane.state,
        &pane.request("local"),
        |_| front.get(),
        || {
            front.set(false);
            holds("s3cret", 7)()
        },
    );
    assert_eq!(refused, Err(Refusal::NotInFront));
}

#[test]
fn a_program_on_a_host_may_not_ask_until_that_host_is_allowed_and_a_write_grant_is_not_that() {
    let _guard = one_at_a_time();
    let pane = Pane::open();
    let store = &pane.state.store;
    pane.reports(b"\x1b]7;file://build-7/srv\x07");
    store
        .kv_set("clipboardAllowedHosts", r#"["build-7"]"#)
        .unwrap();
    assert_eq!(pane.asks("build-7"), Err(Refusal::HostNotAllowed));

    // A row that is not a list allows nobody.
    store.kv_set(HOSTS_KEY, r#"{"build-7":true}"#).unwrap();
    assert_eq!(pane.asks("build-7"), Err(Refusal::HostNotAllowed));
    assert_eq!(pane.asks(""), Err(Refusal::UnknownHost));

    store.kv_set(HOSTS_KEY, r#"["build-7"]"#).unwrap();
    let asked = pane
        .asks("build-7")
        .expect("it may ask, and is still asked about");

    // Taken back after the yes, while another application was slow to give the clipboard.
    let late = hand_over(&pane.state, &asked, || {
        store.kv_set(HOSTS_KEY, "[]").unwrap();
        holds("s3cret", 7)()
    });
    assert_eq!(late, Err(Refusal::HostNotAllowed));
}

#[test]
fn a_yes_is_about_the_clipboard_and_the_command_that_were_asked_about() {
    let _guard = one_at_a_time();
    let pane = Pane::open();
    let asked = pane.asks("local").expect("a question");

    let other = hand_over(&pane.state, &asked, holds("another", 8));
    assert_eq!(other, Err(Refusal::ClipboardChanged));
    let mut old = asked.clone();
    old.until = Instant::now();
    let late = hand_over(&pane.state, &old, holds("s3cret", 7));
    assert_eq!(late, Err(Refusal::TimedOut));

    // It ended, and the next command would have read the reply.
    pane.reports(END);
    let at_prompt = hand_over(&pane.state, &asked, holds("s3cret", 7));
    assert_eq!(at_prompt, Err(Refusal::ProgramGone));
    // Nor is a prompt, or a shell that reports no command, a program that can be told apart.
    assert_eq!(pane.asks("local"), Err(Refusal::NoCommand));
    pane.reports(RUN);
    let next = hand_over(&pane.state, &asked, holds("s3cret", 7));
    assert_eq!(next, Err(Refusal::ProgramGone));
    assert!(!pane.prints(b"czNjcmV0", Duration::from_millis(400)));
}

#[test]
fn a_pane_of_the_quick_terminal_and_a_clipboard_with_too_much_or_nothing_are_refused() {
    let _guard = one_at_a_time();
    let pane = Pane::open();
    let with = |board| ask(&pane.state, &pane.request("local"), |_| true, || board);
    assert_eq!(with(None), Err(Refusal::NoText));
    assert_eq!(with(holds("", 1)()), Err(Refusal::NoText));
    let long = "x".repeat(256 * 1024 + 1);
    assert_eq!(with(holds(&long, 1)()), Err(Refusal::TooLarge));

    let mut panes = pane.state.panes.write();
    panes.get_mut(&pane.id).unwrap().window = "quick".into();
    drop(panes);
    assert_eq!(pane.asks("local"), Err(Refusal::NoPlaceToAsk));
}
