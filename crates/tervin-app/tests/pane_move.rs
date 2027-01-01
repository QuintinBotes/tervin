//! A running pane going from one window to another (#980), with real shells on real PTYs.
//!
//! The windows are the two ends of real Tauri channels: what a page does with the bytes is
//! `ui/src/app.windowmove.dom.test.tsx`. What is claimed here is the host's half: one process
//! throughout, every byte once and in order, and a pane that is always some window's.
//!
//! `HOME` is moved first and one test runs at a time, as in `keep_running.rs`.

#![cfg(unix)]

mod throwaway_home;

use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use block_engine::{BlockBuilder, BlockEvent};
use serde_json::json;
use tauri::ipc::{Channel, InvokeResponseBody};
use terminal_core::daemon::server::running_daemon_pid;
use terminal_core::{PtyConfig, PtyEvent};
use tervin_app::pane_move::{
    all_left, begin, closed_as_empty, give_back, is_leaving, parcel, send, take, window_closed,
    Outcome, Route,
};
use tervin_app::state::{daemon_socket, AppState, PaneState};
use tervin_app::window_files::WindowFiles;
use tervin_core::{PaneId, SessionId};
use throwaway_home::ThrowawayHome;

/// Every wait is on a process or a thread. Past this something is wrong, not slow.
const PATIENCE: Duration = Duration::from_secs(20);

/// A deadline no test here means to reach.
const LONG: Duration = Duration::from_secs(60);

struct App {
    state: Arc<AppState>,
    home: ThrowawayHome,
    _alone: MutexGuard<'static, ()>,
}

impl App {
    fn new(kept: bool) -> Self {
        static ALONE: Mutex<()> = Mutex::new(());
        let alone = ALONE.lock().unwrap_or_else(|e| e.into_inner());
        let home = ThrowawayHome::new();
        std::env::set_var("HOME", home.path());
        std::env::remove_var("XDG_DATA_HOME");
        std::env::remove_var("XDG_CONFIG_HOME");
        std::env::remove_var("TERVIN_PANE");
        let state = if kept {
            let tervin = Path::new(env!("CARGO_BIN_EXE_tervin"));
            let terminals = tervin_app::kept::open(&daemon_socket(), tervin, &|question| {
                panic!("nothing here should ask: {question}")
            });
            AppState::with_terminals(terminals).unwrap()
        } else {
            AppState::new().unwrap()
        };
        Self {
            state,
            home,
            _alone: alone,
        }
    }

    /// `script` in a pane of `main`, wired as `pty_spawn` wires one.
    fn pane(&self, script: &str) -> (PaneId, Window) {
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
        let main = Window::default();
        let state = Arc::clone(&self.state);
        let ended = Arc::clone(&main.ended);
        let route = Route::new(
            main.channel(),
            Arc::new(AtomicBool::new(true)),
            // As a pane kept by an older daemon, which cannot be made to wait.
            Box::new(|_, _| false),
            move |to, event| match event {
                PtyEvent::Chunk(chunk) => {
                    let _ = to.send(InvokeResponseBody::Raw(chunk.bytes.clone()));
                    let events = state
                        .panes
                        .write()
                        .get_mut(&chunk.pane_id)
                        .map(|pane| pane.builder.consume(&chunk));
                    for event in events.into_iter().flatten() {
                        if let BlockEvent::CwdChanged { cwd, .. } = event {
                            let _ = to.send(InvokeResponseBody::Json(format!("cwd {cwd}")));
                        }
                    }
                }
                PtyEvent::Exited { pane_id, exit_code } => {
                    state.end_pane(&pane_id, exit_code);
                    ended.fetch_add(1, Ordering::SeqCst);
                    let _ = to.send(InvokeResponseBody::Json("exited".into()));
                }
                PtyEvent::SecureInput { .. } => {}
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
        (id, main)
    }

    fn begin(&self, panes: &[&PaneId]) -> (u64, Outcome) {
        let panes = panes.iter().map(|id| (*id).clone()).collect();
        begin(&self.state, "main", "main-2", panes, LONG).unwrap()
    }

    fn take(&self, id: u64, panes: &[(&PaneId, &Window)]) -> Result<(), String> {
        let channels: HashMap<_, _> = panes
            .iter()
            .map(|(id, window)| (id.to_string(), window.channel()))
            .collect();
        take(&self.state, id, "main-2", channels)
            .map(drop)
            .map_err(|e| e.message)
    }

    fn window_of(&self, id: &PaneId) -> Option<String> {
        self.state
            .panes
            .read()
            .get(id)
            .map(|pane| pane.window.clone())
    }

    fn write(&self, id: &PaneId, text: &str) {
        self.state.pane_write(id, text.as_bytes()).unwrap();
    }
}

impl Drop for App {
    fn drop(&mut self) {
        // By the pid that holds this home's own lock, and only where a test started one.
        if let Some(pid) = running_daemon_pid(&daemon_socket()) {
            // SAFETY: one signal, to a process this test started.
            unsafe { libc::kill(pid as libc::pid_t, libc::SIGKILL) };
        }
    }
}

/// The receiving end of one pane's channel.
#[derive(Default, Clone)]
struct Window {
    said: Arc<Mutex<Vec<InvokeResponseBody>>>,
    ended: Arc<AtomicUsize>,
}

impl Window {
    fn channel(&self) -> Channel<InvokeResponseBody> {
        let said = Arc::clone(&self.said);
        Channel::new(move |body| {
            said.lock().unwrap().push(body);
            Ok(())
        })
    }

    fn bytes(&self) -> Vec<u8> {
        let said = self.said.lock().unwrap();
        said.iter()
            .filter_map(|body| match body {
                InvokeResponseBody::Raw(bytes) => Some(bytes.as_slice()),
                InvokeResponseBody::Json(_) => None,
            })
            .flatten()
            .copied()
            .collect()
    }

    fn text(&self) -> String {
        String::from_utf8_lossy(&self.bytes()).into_owned()
    }

    /// What was sent after the bytes stopped: the statements, in order.
    fn statements(&self) -> Vec<String> {
        let said = self.said.lock().unwrap();
        said.iter()
            .filter_map(|body| match body {
                InvokeResponseBody::Json(json) => Some(json.clone()),
                InvokeResponseBody::Raw(_) => None,
            })
            .collect()
    }

    fn held(&self) -> bool {
        self.statements().iter().any(|s| s.contains("held"))
    }
}

fn until(what: &str, mut holds: impl FnMut() -> bool) {
    let deadline = Instant::now() + PATIENCE;
    while !holds() {
        assert!(Instant::now() < deadline, "never came true: {what}");
        std::thread::sleep(Duration::from_millis(5));
    }
}

/// What `seq 1 n` prints through a terminal that adds nothing of its own.
fn counted(n: u32) -> String {
    (1..=n).map(|i| format!("{i}\n")).collect()
}

const FLOOD: u32 = 200_000;

fn same(got: &str, want: &str) {
    // Not `assert_eq`: a failure would print a megabyte.
    let at = got.bytes().zip(want.bytes()).position(|(a, b)| a != b);
    assert!(
        got == want,
        "{} bytes and not {}, first unlike at {at:?}",
        got.len(),
        want.len()
    );
}

/// Waited for the first bytes, so the move lands in the middle of the flood. `-opost`, because
/// macOS's own terminal driver writes some carriage returns twice when its buffer fills: a plain
/// `seq` in a pty, read by a plain loop, does it in one run of three.
fn flooding(app: &App) -> (PaneId, Window) {
    let (id, main) = app.pane(&format!("stty -opost; seq 1 {FLOOD}; read done"));
    until("the flood started", || !main.bytes().is_empty());
    (id, main)
}

#[test]
fn a_pane_moved_in_the_middle_of_a_flood_loses_doubles_and_reorders_nothing() {
    let app = App::new(false);
    let (id, main) = flooding(&app);
    let (n, outcome) = app.begin(&[&id]);
    until("held", || main.held());
    let before = main.bytes().len();
    send(&app.state, n, "main", b"the screen".to_vec()).unwrap();
    assert_eq!(parcel(&app.state, n, "main-2").unwrap(), b"the screen");
    // Long enough for the program to print more while nobody has the pane.
    std::thread::sleep(Duration::from_millis(100));
    assert_eq!(main.bytes().len(), before, "a held pane sends nothing");
    assert_eq!(app.window_of(&id).as_deref(), Some("main"));

    let second = Window::default();
    app.take(n, &[(&id, &second)]).unwrap();
    assert_eq!(*outcome.borrow(), Some(Ok(())));
    assert_eq!(app.window_of(&id).as_deref(), Some("main-2"));
    let last = format!("\n{FLOOD}\n");
    until("the end of the flood", || second.text().ends_with(&last));
    assert_eq!(
        main.bytes().len(),
        before,
        "the first window heard the rest"
    );
    assert!(
        before < counted(FLOOD).len(),
        "it was moved after the flood"
    );
    same(&(main.text() + &second.text()), &counted(FLOOD));
}

#[test]
fn a_move_that_fails_gives_the_pane_back_with_everything_it_printed() {
    let app = App::new(false);
    let (id, main) = flooding(&app);
    let (n, outcome) = app.begin(&[&id]);
    until("held", || main.held());
    send(&app.state, n, "main", vec![1]).unwrap();
    std::thread::sleep(Duration::from_millis(50));
    give_back(&app.state, n, "it could not");
    assert_eq!(*outcome.borrow(), Some(Err("it could not".into())));
    until("the end of the flood", || {
        main.text().ends_with(&format!("\n{FLOOD}\n"))
    });
    same(&main.text(), &counted(FLOOD));
    // Too late: the pane went back and stays there.
    let second = Window::default();
    assert!(app.take(n, &[(&id, &second)]).is_err());
    assert_eq!(app.window_of(&id).as_deref(), Some("main"));
    assert!(second.bytes().is_empty());
}

#[test]
fn a_receiving_window_that_never_answers_leaves_the_pane_where_it_was() {
    let app = App::new(false);
    let (id, main) = app.pane("cat");
    let (_, outcome) = begin(
        &app.state,
        "main",
        "main-2",
        vec![id.clone()],
        Duration::from_millis(100),
    )
    .unwrap();
    app.write(&id, "typed\n");
    until("the deadline", || outcome.borrow().is_some());
    assert!(matches!(&*outcome.borrow(), Some(Err(why)) if why.contains("in time")));
    until("what was typed", || main.text().contains("typed\r\ntyped"));
}

#[test]
fn a_receiving_window_closed_midway_gives_the_pane_back() {
    let app = App::new(false);
    let (id, main) = app.pane("cat");
    let (n, outcome) = app.begin(&[&id]);
    send(&app.state, n, "main", vec![1]).unwrap();
    // As `window::closed` does it.
    app.state.closed_windows.lock().insert("main-2".into());
    let second = Window::default();
    assert!(app.take(n, &[(&id, &second)]).is_err());
    window_closed(&app.state, "main-2");
    assert!(matches!(&*outcome.borrow(), Some(Err(_))));
    assert_eq!(app.window_of(&id).as_deref(), Some("main"));
    app.write(&id, "still here\n");
    until("the pane answers", || main.text().contains("still here"));
}

#[test]
fn a_window_whose_move_failed_stays_open_for_what_was_opened_or_typed_in_it_meanwhile() {
    let app = App::new(false);
    let (pane, _main) = app.pane("cat");
    let shows =
        |what: &str| json!({ "panes": [{ "id": "p", "cwd": "/p", what: "x" }], "unsaved": [] });
    for said in [
        shows("path"),
        shows("thread"),
        shows("page"),
        // A file with an edit whose pane is closed is in the page's memory still.
        json!({ "panes": [], "unsaved": ["/p/a.rs"] }),
    ] {
        let (id, mut outcome) = app.begin(&[&pane]);
        let files: WindowFiles = serde_json::from_value(said.clone()).unwrap();
        app.state.window_files.told("main-2", files);
        give_back(&app.state, id, "The other window did not answer in time.");
        assert!(matches!(&*outcome.borrow_and_update(), Some(Err(_))));
        assert!(!closed_as_empty(&app.state, "main-2"), "closed over {said}");
        assert!(!app.state.closed_windows.lock().contains("main-2"));
    }
    // One that says it has nothing goes, as before.
    let nothing = WindowFiles::default();
    app.state.window_files.told("main-2", nothing);
    assert!(closed_as_empty(&app.state, "main-2"));
}

#[test]
fn closing_the_window_a_pane_is_leaving_waits_for_it_and_keeps_the_window_it_came_back_to() {
    let app = App::new(false);
    let (id, _main) = app.pane("cat");
    assert!(!is_leaving(&app.state, "main"));
    let (n, _) = app.begin(&[&id]);
    assert!(is_leaving(&app.state, "main"));
    send(&app.state, n, "main", vec![1]).unwrap();
    let closing = || {
        let state = Arc::clone(&app.state);
        std::thread::spawn(move || all_left(&state, "main"))
    };
    let failed = closing();
    std::thread::sleep(Duration::from_millis(50));
    give_back(&app.state, n, "it was not drawn");
    // False is what keeps the window open: closing it would end the pane it has again.
    assert!(!failed.join().unwrap());
    assert_eq!(app.window_of(&id).as_deref(), Some("main"));

    let (n, _) = app.begin(&[&id]);
    send(&app.state, n, "main", vec![1]).unwrap();
    let closing = closing();
    std::thread::sleep(Duration::from_millis(100));
    assert!(
        !closing.is_finished(),
        "the close did not wait for the pane"
    );
    let second = Window::default();
    app.take(n, &[(&id, &second)]).unwrap();
    assert!(closing.join().unwrap());
    assert_eq!(app.window_of(&id).as_deref(), Some("main-2"));
}

#[test]
fn a_second_move_waits_for_the_first_to_be_over_and_is_told_apart_from_it() {
    let app = App::new(false);
    let (id, main) = app.pane("cat");
    let again = |panes: Vec<PaneId>| begin(&app.state, "main", "main-2", panes, LONG);
    assert!(
        again(vec![id.clone(), id.clone()]).is_err(),
        "one pane twice"
    );
    let (first, _) = app.begin(&[&id]);
    until("held", || main.held());
    assert!(again(vec![id.clone()]).is_err());
    // Taken back by another window's attach, its output would go past the hold.
    assert!((app.state.moves).unless_moving(&id, || ()).is_none());
    app.write(&id, "while held\n");
    give_back(&app.state, first, "it could not");
    assert!((app.state.moves).unless_moving(&id, || ()).is_some());
    until("what was typed", || main.text().contains("while held"));
    let (second, _) = app.begin(&[&id]);
    until("held again", || main.statements().len() == 2);
    for (said, n) in main.statements().iter().zip([first, second]) {
        assert_eq!(said, &format!(r#"{{"kind":"held","move":{n}}}"#));
    }
}

#[test]
fn a_pane_whose_supervisor_went_while_it_moved_stays_where_that_is_said() {
    let app = App::new(false);
    let (id, _main) = app.pane("cat");
    let (n, _) = app.begin(&[&id]);
    send(&app.state, n, "main", vec![1]).unwrap();
    (app.state.panes.write().get_mut(&id).unwrap()).supervisor_lost = Some("gone".into());
    assert!(app.take(n, &[(&id, &Window::default())]).is_err());
    assert_eq!(app.window_of(&id).as_deref(), Some("main"));
}

#[test]
fn what_is_typed_while_a_pane_moves_reaches_it_once_and_in_order() {
    let app = App::new(false);
    let (id, main) = app.pane("stty -echo; echo up; cat");
    until("the program is up", || main.text().contains("up"));
    let (n, _) = app.begin(&[&id]);
    for i in 0..50 {
        app.write(&id, &format!("line {i}\n"));
    }
    // A line Tervin checked a prompt for is not kept for later: it would be of an old prompt.
    let checked = app
        .state
        .pane_write_now(&app.state.pane_order(), &id, b"checked\n");
    assert!(checked.is_err());
    send(&app.state, n, "main", vec![1]).unwrap();
    let second = Window::default();
    app.take(n, &[(&id, &second)]).unwrap();
    app.write(&id, "after\n");
    until("the last line", || second.text().contains("after"));
    let want: String = (0..50).map(|i| format!("line {i}\r\n")).collect();
    assert_eq!(second.text(), want + "after\r\n");
    assert!(!main.text().contains("line"));
}

#[test]
fn a_program_that_ends_while_its_pane_moves_is_reported_ended_once_and_after_its_output() {
    let app = App::new(false);
    let (id, main) = app.pane("echo up; read go; echo last words; exit 3");
    until("the program is up", || main.text().contains("up"));
    app.write(&id, "\n");
    // Either side of the exit: the claim is the same.
    let (n, _) = app.begin(&[&id]);
    until("held", || main.held());
    std::thread::sleep(Duration::from_millis(200));
    send(&app.state, n, "main", vec![1]).unwrap();
    let second = Window::default();
    app.take(n, &[(&id, &second)]).unwrap();
    until("the exit", || main.ended.load(Ordering::SeqCst) > 0);
    std::thread::sleep(Duration::from_millis(50));
    assert_eq!(main.ended.load(Ordering::SeqCst), 1);
    let said = main.text() + &second.text();
    assert_eq!(said.matches("last words").count(), 1, "{said:?}");
}

#[test]
fn the_shell_that_arrives_is_the_process_that_left() {
    for kept in [false, true] {
        let app = App::new(kept);
        let (id, main) = app.pane("PS1='ready> ' exec /bin/sh");
        until("a prompt", || main.text().contains("ready> "));
        app.write(&id, "mine=980; echo pid=$$.\n");
        until("the pid", || {
            main.text().contains("pid=") && main.text().ends_with("ready> ")
        });
        let pid = |text: &str| {
            text.split("pid=")
                .filter_map(|rest| rest.split_once('.'))
                .find_map(|(n, _)| n.parse::<u32>().ok())
        };
        let first = pid(&main.text()).expect("no pid");
        let (n, _) = app.begin(&[&id]);
        until("held", || main.held());
        send(&app.state, n, "main", vec![1]).unwrap();
        let second = Window::default();
        app.take(n, &[(&id, &second)]).unwrap();
        app.write(&id, "echo pid=$$. $mine\n");
        until("the answer", || second.text().contains(". 980"));
        assert_eq!(pid(&second.text()), Some(first), "kept: {kept}");
        app.state.pane_close(&id).unwrap();
    }
}

#[test]
fn both_panes_of_a_tab_move_or_neither_does() {
    let app = App::new(false);
    let (one, _) = app.pane("cat");
    let (two, _) = app.pane("cat");
    let (n, _) = app.begin(&[&one, &two]);
    send(&app.state, n, "main", vec![1]).unwrap();
    let (a, b) = (Window::default(), Window::default());
    assert!(app.take(n, &[(&one, &a)]).is_err());
    assert_eq!(app.window_of(&one).as_deref(), Some("main"));
    app.take(n, &[(&one, &a), (&two, &b)]).unwrap();
    for id in [&one, &two] {
        assert_eq!(app.window_of(id).as_deref(), Some("main-2"));
    }
}

#[test]
fn a_pane_goes_only_from_the_window_that_has_it_and_once_at_a_time() {
    let app = App::new(false);
    let (id, _main) = app.pane("cat");
    let ask =
        |from: &str| begin(&app.state, from, "main-3", vec![id.clone()], LONG).map_err(|e| e.code);
    assert_eq!(ask("main-2").err().as_deref(), Some("no_pane"));
    let (n, _) = app.begin(&[&id]);
    assert_eq!(ask("main").err().as_deref(), Some("pane_move_twice"));
    send(&app.state, n, "main", vec![1]).unwrap();
    assert!(
        parcel(&app.state, n, "main-3").is_err(),
        "another window read it"
    );
    give_back(&app.state, n, "done");
    let _ = ask("main").unwrap();
}

#[test]
fn vim_goes_on_in_the_window_it_was_moved_to() {
    let Some(vim) = tervin_core::binaries::which("vim") else {
        return;
    };
    let app = App::new(false);
    let file = app.home.path().join("note.txt");
    let (id, main) = app.pane(&format!(
        "TERM=xterm-256color {} -u NONE -n {}",
        vim,
        file.display()
    ));
    until("the alternate screen", || {
        main.text().contains("\x1b[?1049h")
    });
    app.write(&id, "ibefore ");
    until("the first word", || main.text().contains("before"));
    let (n, _) = app.begin(&[&id]);
    until("held", || main.held());
    app.write(&id, "during ");
    send(&app.state, n, "main", vec![1]).unwrap();
    let second = Window::default();
    app.take(n, &[(&id, &second)]).unwrap();
    app.write(&id, "after\x1b:wq\r");
    until("vim wrote the file", || {
        std::fs::read_to_string(&file).is_ok_and(|text| text == "before during after\n")
    });
    until("vim left the screen", || {
        second.text().contains("\x1b[?1049l")
    });
    assert!(!main.text().contains("\x1b[?1049l"));
}
