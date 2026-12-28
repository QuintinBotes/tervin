//! A followed tmux session (#967), against a real tmux on a private socket.
//!
//! What stands in for the window is [`Window`]: it opens the panes it is told of and says what size
//! it draws them at, which is all the real one does. The person's own tmux is never asked.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use session_manager::sshd_fixture::{SshdFixture, ALIAS};
use session_manager::tmux_control::Attach;
use terminal_core::{PtyConfig, PtySession};
use tervin_app::remote::{sessions, Ssh};
use tervin_app::tmux_cc::{Act, AttachedSession, CcEvent, CcNode, CcPane, TmuxCc, HISTORY_ROWS};

/// The ceiling a loaded machine gets; every wait ends at the first matching observation.
const WAIT: Duration = Duration::from_secs(20);

fn until<T>(what: &str, mut seen: impl FnMut() -> Option<T>) -> T {
    let deadline = Instant::now() + WAIT;
    loop {
        if let Some(found) = seen() {
            return found;
        }
        assert!(
            Instant::now() < deadline,
            "{what} did not happen in {WAIT:?}"
        );
        std::thread::sleep(Duration::from_millis(20));
    }
}

struct Server {
    binary: PathBuf,
    dir: tempfile::TempDir,
}

impl Server {
    fn new() -> Option<Self> {
        let binary = tervin_core::binaries::locate("tmux").path()?.to_path_buf();
        // Short, because a socket's path has a limit.
        let dir = tempfile::Builder::new()
            .prefix("tvf")
            .tempdir_in("/tmp")
            .ok()?;
        Some(Self { binary, dir })
    }

    fn with(session: &str) -> Option<Self> {
        let server = Self::new()?;
        server.tmux(&[
            "new-session",
            "-d",
            "-s",
            session,
            "-x",
            "80",
            "-y",
            "24",
            "/bin/sh",
        ]);
        Some(server)
    }

    fn socket(&self) -> PathBuf {
        self.dir.path().join("sock")
    }

    fn tmux(&self, args: &[&str]) -> String {
        let out = Command::new(&self.binary)
            .arg("-S")
            .arg(self.socket())
            .args(["-f", "/dev/null"])
            .args(args)
            .env_remove("TMUX")
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "{args:?}: {}",
            String::from_utf8_lossy(&out.stderr)
        );
        String::from_utf8_lossy(&out.stdout).trim_end().to_string()
    }

    fn spec(&self, session: &str) -> Attach {
        Attach {
            session: session.to_string(),
            socket: Some(self.socket()),
            config: Some(PathBuf::from("/dev/null")),
            binary: Some(self.binary.clone()),
            own: true,
            follow: true,
            ..Attach::default()
        }
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        let _ = Command::new(&self.binary)
            .arg("-S")
            .arg(self.socket())
            .arg("kill-server")
            .output();
    }
}

struct Window {
    cc: TmuxCc,
    events: Arc<Mutex<Vec<CcEvent>>>,
    attached: AttachedSession,
}

impl Window {
    fn attach(spec: Attach) -> Self {
        Self::try_attach(spec).unwrap()
    }

    fn try_attach(spec: Attach) -> Result<Self, String> {
        let cc = TmuxCc::new();
        let events: Arc<Mutex<Vec<CcEvent>>> = Arc::default();
        let sink = {
            let events = Arc::clone(&events);
            Arc::new(move |event| events.lock().unwrap().push(event))
        };
        let attached = cc
            .attach_with(spec, 80, 24, sink)
            .map_err(|e| e.to_string())?;
        Ok(Self {
            cc,
            events,
            attached,
        })
    }

    /// Let go of the session, as closing its connection does.
    fn detach(&self) {
        self.cc.detach(&self.attached.connection_id).unwrap();
    }

    fn told(&self) -> Vec<AttachedSession> {
        self.events
            .lock()
            .unwrap()
            .iter()
            .filter_map(|event| match event {
                CcEvent::Arranged(session) => Some(session.clone()),
                _ => None,
            })
            .collect()
    }

    /// How the window last heard the session stands.
    fn now(&self) -> AttachedSession {
        self.told().pop().unwrap_or_else(|| self.attached.clone())
    }

    fn stands(&self, what: &str, like: impl Fn(&AttachedSession) -> bool) -> AttachedSession {
        until(what, || Some(self.now()).filter(|now| like(now)))
    }

    fn pane(&self, tmux_id: &str) -> CcPane {
        until("the pane is drawn", || {
            self.now().panes.into_iter().find(|p| p.tmux_id == tmux_id)
        })
    }

    fn act(&self, tmux_id: &str, act: Act) -> Option<String> {
        self.cc.act(&self.pane(tmux_id).pane_id, &act).unwrap()
    }

    fn open(&self, tmux_id: &str) -> Arc<Mutex<Vec<u8>>> {
        let bytes: Arc<Mutex<Vec<u8>>> = Arc::default();
        let sink = {
            let bytes = Arc::clone(&bytes);
            Arc::new(move |b: &[u8]| bytes.lock().unwrap().extend_from_slice(b))
        };
        assert!(self
            .cc
            .open_pane(&self.pane(tmux_id).pane_id, sink)
            .unwrap());
        bytes
    }

    fn drawn(&self, tmux_id: &str, cols: u16, rows: u16) {
        self.cc
            .resize(&self.pane(tmux_id).pane_id, cols, rows)
            .unwrap()
            .unwrap();
    }

    /// Longer than sizes are gathered for and answered in.
    fn quiet(&self) -> usize {
        until("the window is told nothing more", || {
            let before = self.told().len();
            std::thread::sleep(Duration::from_millis(500));
            (self.told().len() == before).then_some(before)
        })
    }
}

/// A second client on a terminal of its own, which reads what tmux draws as a person's would.
struct Terminal(PtySession);

impl Terminal {
    fn attach(server: &Server, session: &str, cols: u16, rows: u16, flags: &[&str]) -> Self {
        let mut args: Vec<String> = [
            "-S",
            &server.socket().display().to_string(),
            "attach-session",
        ]
        .map(String::from)
        .into();
        args.extend(flags.iter().chain(&["-t", session]).map(|a| a.to_string()));
        let mut config = PtyConfig::command(
            tervin_core::PaneId::new(),
            server.binary.display().to_string(),
            args,
            None,
        );
        (config.cols, config.rows) = (cols, rows);
        config.env.push(("TMUX".to_string(), String::new()));
        let terminal = Self(PtySession::spawn(config, Arc::new(|_| {})).unwrap());
        let size = format!("{cols}x{rows}");
        until("the terminal is attached", || {
            server
                .tmux(&["list-clients", "-F", "#{client_width}x#{client_height}"])
                .lines()
                .any(|line| line == size)
                .then_some(())
        });
        terminal
    }

    /// `C-b d`, as a person leaves.
    fn leave(self) {
        self.0.write(b"\x02d").unwrap();
        until("the terminal is gone", || {
            (!self.0.is_alive()).then_some(())
        });
    }
}

fn text(bytes: &Arc<Mutex<Vec<u8>>>) -> String {
    String::from_utf8_lossy(&bytes.lock().unwrap()).into_owned()
}

/// A layout as words, with tmux's names: `row(%0:40 %1:39)`.
fn drawn_as(session: &AttachedSession, window: usize) -> String {
    fn words(node: &CcNode, session: &AttachedSession) -> String {
        match node {
            CcNode::Leaf { pane_id } => session
                .panes
                .iter()
                .find(|p| &p.pane_id == pane_id)
                .unwrap()
                .tmux_id
                .clone(),
            CcNode::Split {
                direction,
                children,
                sizes,
            } => {
                let all: Vec<String> = children
                    .iter()
                    .zip(sizes)
                    .map(|(child, size)| format!("{}:{size}", words(child, session)))
                    .collect();
                format!("{direction}({})", all.join(" "))
            }
        }
    }
    words(session.windows[window].layout.as_ref().unwrap(), session)
}

#[test]
fn a_window_opened_or_closed_in_tmux_after_the_attach_is_drawn_or_dropped() {
    let Some(server) = Server::with("w") else {
        return;
    };
    let window = Window::attach(server.spec("w"));
    assert_eq!(window.now().windows.len(), 1);
    let first = window.now().panes[0].pane_id.clone();

    server.tmux(&["new-window", "-d", "-t", "w", "-n", "caf\u{e9}", "/bin/sh"]);
    let two = window.stands("the new window", |now| now.windows.len() == 2);
    assert_eq!(two.windows[1].name, "caf\u{e9}");
    assert_eq!(drawn_as(&two, 1), "%1");
    // The pane that was there keeps its name, or its terminal would be made again.
    assert!(two.panes.iter().any(|p| p.pane_id == first));

    server.tmux(&["kill-window", "-t", "w:1"]);
    let one = window.stands("the window is dropped", |now| now.windows.len() == 1);
    assert_eq!(one.panes.len(), 1);
    assert!(window.cc.holds(&first));
}

#[test]
fn a_split_made_resized_or_closed_in_tmux_changes_the_tab_the_same_way() {
    let Some(server) = Server::with("s") else {
        return;
    };
    let window = Window::attach(server.spec("s"));
    server.tmux(&["split-window", "-d", "-h", "-t", "s", "/bin/sh"]);
    server.tmux(&["split-window", "-d", "-v", "-t", "%1", "/bin/sh"]);
    let now = window.stands("both splits", |now| now.panes.len() == 3);
    assert_eq!(drawn_as(&now, 0), "row(%0:40 column(%1:12 %2:11):39)");

    server.tmux(&["resize-pane", "-t", "%0", "-x", "60"]);
    window.stands("the resize", |now| {
        drawn_as(now, 0) == "row(%0:60 column(%1:12 %2:11):19)"
    });
    server.tmux(&["resize-pane", "-Z", "-t", "%2"]);
    let zoomed = window.stands("the zoom", |now| now.windows[0].zoomed.is_some());
    assert_eq!(
        zoomed.windows[0].zoomed.as_ref(),
        Some(&window.pane("%2").pane_id)
    );
    server.tmux(&["kill-pane", "-t", "%1"]);
    window.stands("the pane is dropped", |now| {
        drawn_as(now, 0) == "row(%0:60 %2:19)" && now.windows[0].zoomed.is_none()
    });
}

#[test]
fn tmux_takes_the_sizes_the_panes_are_drawn_at_and_the_window_is_not_told_its_own_answer() {
    let Some(server) = Server::with("z") else {
        return;
    };
    let window = Window::attach(server.spec("z"));
    window.act("%0", Act::SplitRight);
    window.act("%1", Act::SplitDown);
    window.stands("both splits", |now| now.panes.len() == 3);
    let told = window.quiet();

    // A head above each pane: the column of two is one row shorter than its neighbour.
    let sizes = || {
        server.tmux(&[
            "list-panes",
            "-t",
            "z",
            "-F",
            "#{pane_width}x#{pane_height}",
        ])
    };
    window.drawn("%0", 70, 40);
    window.drawn("%1", 50, 20);
    window.drawn("%2", 50, 18);
    until("tmux has the drawn sizes", || {
        (sizes() == "70x39\n50x20\n50x18").then_some(())
    });
    // A divider dragged here.
    window.drawn("%0", 90, 40);
    window.drawn("%1", 30, 20);
    window.drawn("%2", 30, 18);
    until("tmux has the dragged sizes", || {
        (sizes() == "90x39\n30x20\n30x18").then_some(())
    });
    assert_eq!(
        window.quiet(),
        told,
        "an answer to its own sizes was sent back"
    );
}

#[test]
fn a_window_another_client_holds_smaller_settles_and_grows_when_it_is_let_go() {
    let Some(server) = Server::with("h") else {
        return;
    };
    server.tmux(&["set-option", "-g", "window-size", "smallest"]);
    let window = Window::attach(server.spec("h"));
    server.tmux(&["split-window", "-d", "-h", "-t", "h", "/bin/sh"]);
    window.stands("the split", |now| now.panes.len() == 2);

    let other = Window::attach(server.spec("h"));
    other.stands("the split", |now| now.panes.len() == 2);
    other.drawn("%0", 30, 15);
    other.drawn("%1", 20, 15);
    let width = || server.tmux(&["display-message", "-p", "-t", "h", "#{window_width}"]);
    until("the other's size", || (width() == "51").then_some(()));
    window.drawn("%0", 60, 30);
    window.drawn("%1", 40, 30);
    window.quiet();
    other.quiet();
    assert_eq!(width(), "51");
    // Two in control mode cap each other, and each window says so.
    assert_eq!(window.now().windows[0].held, Some((51, 15)));
    assert!(other.now().windows[0].held.is_none() && other.now().windows[0].shared);

    other.detach();
    until("this window's size", || (width() == "101").then_some(()));
}

/// The window's own tabs, by tmux's names.
fn order(session: &AttachedSession) -> String {
    let ids: Vec<&str> = session.windows.iter().map(|w| w.id.as_str()).collect();
    ids.join(" ")
}

fn pids(server: &Server, session: &str) -> Vec<String> {
    let mut all: Vec<String> = server
        .tmux(&[
            "list-panes",
            "-s",
            "-t",
            session,
            "-F",
            "#{pane_id} #{pane_pid}",
        ])
        .lines()
        .map(String::from)
        .collect();
    all.sort();
    all
}

#[test]
fn a_tab_moved_here_is_moved_in_tmux_and_a_window_moved_in_tmux_is_moved_here() {
    let Some(server) = Server::with("o") else {
        return;
    };
    for _ in 0..3 {
        server.tmux(&["new-window", "-d", "-t", "o", "/bin/sh"]);
    }
    let window = Window::attach(server.spec("o"));
    let before = pids(&server, "o");
    let names: Vec<String> = window
        .now()
        .panes
        .iter()
        .map(|p| p.pane_id.clone())
        .collect();
    let in_tmux = || {
        server
            .tmux(&["list-windows", "-t", "o", "-F", "#{window_id}"])
            .replace('\n', " ")
    };
    let current = || server.tmux(&["display-message", "-p", "-t", "o:", "#{window_id}"]);
    let to = |window: &str, beside: &str, after| Act::MoveWindow {
        window: window.to_string(),
        beside: beside.to_string(),
        after,
    };
    assert_eq!(order(&window.now()), "@0 @1 @2 @3");

    window.act("%3", to("@3", "@1", false));
    assert_eq!(in_tmux(), "@0 @3 @1 @2");
    window.stands("the move", |now| order(now) == "@0 @3 @1 @2");
    // The session's current window, which another terminal may be looking at, stays the current one.
    assert_eq!(current(), "@0");
    window.act("%0", to("@0", "@2", true));
    window.stands("the current one's move", |now| order(now) == "@3 @1 @2 @0");
    assert_eq!(current(), "@0");

    // A swap of two windows that are not the current one is something tmux tells nobody unasked.
    server.tmux(&["swap-window", "-d", "-s", "@3", "-t", "@2"]);
    window.stands("the swap", |now| order(now) == "@2 @1 @3 @0");
    server.tmux(&["move-window", "-d", "-b", "-s", "@3", "-t", "@2"]);
    let now = window.stands("the move in tmux", |now| order(now) == "@3 @2 @1 @0");

    // Every pane kept its name here, or its terminal would have been made again, and its process.
    assert!(names
        .iter()
        .all(|id| now.panes.iter().any(|p| &p.pane_id == id)));
    assert_eq!(pids(&server, "o"), before);
    assert!(!window
        .events
        .lock()
        .unwrap()
        .iter()
        .any(|e| matches!(e, CcEvent::WindowClose { .. })));

    // One tmux does not have is refused before tmux is asked.
    let pane = window.pane("%0").pane_id;
    let gone = window.cc.act(&pane, &to("@0", "@99", true)).unwrap_err();
    assert!(gone.to_string().contains("no longer in the tmux session"));
    window.quiet();
    assert_eq!(in_tmux(), "@3 @2 @1 @0");
}

#[test]
fn a_pane_moved_to_another_window_keeps_its_process_its_name_and_its_bytes() {
    let Some(server) = Server::with("m") else {
        return;
    };
    server.tmux(&["split-window", "-d", "-h", "-t", "m", "/bin/sh"]);
    server.tmux(&["new-window", "-d", "-t", "m", "/bin/sh"]);
    let window = Window::attach(server.spec("m"));
    let before = pids(&server, "m");
    let moved = window.pane("%1").pane_id;
    let shown = window.open("%1");

    let with_pane = window.pane("%2").pane_id;
    window.act(
        "%1",
        Act::MovePane {
            with_pane: with_pane.clone(),
        },
    );
    window.stands("the pane in the other window", |now| {
        drawn_as(now, 0) == "%0" && drawn_as(now, 1).starts_with("row(%2:")
    });
    assert_eq!(window.pane("%1").pane_id, moved);

    // The last pane of a window: the window goes, and nothing in it ends.
    window.act("%0", Act::MovePane { with_pane });
    let now = window.stands("one window", |now| now.windows.len() == 1);
    assert_eq!(now.panes.len(), 3);

    let own = window.act("%1", Act::BreakPane).unwrap();
    assert_eq!(own, "%1");
    window.stands("a window of its own", |now| {
        now.windows.len() == 2 && drawn_as(now, 1) == "%1"
    });
    assert_eq!(pids(&server, "m"), before);
    assert_eq!(window.pane("%1").pane_id, moved);
    window
        .cc
        .write(&moved, b"echo still-$((40+2))\r")
        .unwrap()
        .unwrap();
    until("what the moved shell wrote", || {
        text(&shown).contains("still-42").then_some(())
    });

    // tmux's own refusal reaches the person, and leaves the pane where it was.
    server.tmux(&["resize-window", "-t", "%0", "-x", "2", "-y", "2"]);
    let with_pane = window.pane("%0").pane_id;
    let refused = window
        .cc
        .act(&moved, &Act::MovePane { with_pane })
        .unwrap_err();
    assert!(refused.to_string().contains("tmux refused"), "{refused}");
    assert_eq!(pids(&server, "m"), before);
}

#[test]
fn a_terminal_attached_to_the_same_session_keeps_its_size_and_the_panes_here_are_told_it() {
    let Some(server) = Server::with("t") else {
        return;
    };
    let window = Window::attach(server.spec("t"));
    window.act("%0", Act::SplitRight);
    window.stands("the split", |now| now.panes.len() == 2);
    let size = || {
        server.tmux(&[
            "display-message",
            "-p",
            "-t",
            "%0",
            "#{window_width}x#{window_height}",
        ])
    };
    let draw = |cols, rows| {
        window.drawn("%0", cols, rows);
        window.drawn("%1", cols, rows);
    };
    draw(60, 30);
    until("this window's size", || (size() == "121x30").then_some(()));
    window.quiet();
    assert!(window.now().windows[0].held.is_none());

    // One larger and one smaller than what is drawn here; its last row is tmux's status line.
    for (cols, rows) in [(150, 50), (70, 16)] {
        let told = format!("{cols}x{}", rows - 1);
        let terminal = Terminal::attach(&server, "t", cols, rows, &[]);
        let now = window.stands("its size", |now| {
            now.windows[0].held == Some((cols, rows - 1))
        });
        assert_eq!(size(), told);
        let wide: u16 = now.panes.iter().map(|p| p.width).sum();
        assert_eq!((wide + 1, now.panes[0].height), (cols, rows - 1));
        // Neither typing there nor a new size here takes it away.
        terminal.0.write(b" ").unwrap();
        draw(50, 20);
        window.quiet();
        assert_eq!(size(), told);
        draw(60, 30);
        window.quiet();
        assert_eq!(size(), told);

        terminal.leave();
        window.stands("it is let go", |now| now.windows[0].held.is_none());
        until("this window's size", || (size() == "121x30").then_some(()));
        until("and its layout", || {
            let wide = server.tmux(&["display-message", "-p", "-t", "%0", "#{pane_width}"]);
            (wide == "60").then_some(())
        });
    }
}

#[test]
fn a_terminal_that_was_there_first_is_never_made_smaller() {
    let Some(server) = Server::with("f") else {
        return;
    };
    let terminal = Terminal::attach(&server, "f", 132, 43, &[]);
    until("its size", || {
        let now = server.tmux(&["display-message", "-p", "-t", "%0", "#{window_width}"]);
        (now == "132").then_some(())
    });
    let log = server.dir.path().join("sizes");
    let hook = format!(
        "run-shell 'echo #{{window_width}}x#{{window_height}} >> {}'",
        log.display()
    );
    server.tmux(&["set-hook", "-g", "window-resized", &hook]);
    let window = Window::attach(server.spec("f"));
    assert_eq!(window.attached.windows[0].held, Some((132, 42)));
    window.drawn("%0", 40, 10);
    window.quiet();
    // Every size the window had on the way, and not only the one it ended at.
    let sizes = || std::fs::read_to_string(&log).unwrap_or_default();
    assert!(sizes().lines().all(|size| size == "132x42"), "{}", sizes());
    // The log is written at all, or the line above says nothing.
    terminal.leave();
    until("the size drawn here", || {
        sizes().lines().any(|size| size == "40x10").then_some(())
    });
}

#[test]
fn an_answer_goes_to_its_own_question_while_a_pane_is_zoomed_and_hooks_run() {
    let Some(server) = Server::with("a") else {
        return;
    };
    let window = Window::attach(server.spec("a"));
    window.act("%0", Act::SplitRight);
    window.stands("the split", |now| now.panes.len() == 2);
    // What a hook runs is answered to this client too.
    for on in ["list-clients", "list-panes", "resize-pane"] {
        let hook = format!("after-{on}");
        server.tmux(&["set-hook", "-g", &hook, "display-message -p hook"]);
    }
    let done = std::sync::atomic::AtomicBool::new(false);
    std::thread::scope(|scope| {
        scope.spawn(|| {
            for n in 0.. {
                if done.load(std::sync::atomic::Ordering::Relaxed) {
                    break;
                }
                let asked = format!("display-message -p {n}");
                let answer = window.cc.command(&window.attached.connection_id, &asked);
                assert_eq!(answer.unwrap().text(), n.to_string());
            }
        });
        for _ in 0..30 {
            window.act("%0", Act::Zoom);
            window.act("%0", Act::Unzoom);
        }
        done.store(true, std::sync::atomic::Ordering::Relaxed);
    });
    server.tmux(&["split-window", "-d", "-t", "%0", "/bin/sh"]);
    window.stands("the tab still kept in step", |now| now.panes.len() == 3);
}

#[test]
fn a_zoom_asked_twice_at_once_is_a_zoom() {
    let Some(server) = Server::with("z") else {
        return;
    };
    let window = Window::attach(server.spec("z"));
    window.act("%0", Act::SplitRight);
    window.stands("the split", |now| now.panes.len() == 2);
    let ask = |act: &Act, zoomed: &str| {
        std::thread::scope(|scope| {
            for _ in 0..4 {
                scope.spawn(|| window.act("%0", act.clone()));
            }
        });
        let flag = ["display-message", "-p", "-t", "%0", "#{window_zoomed_flag}"];
        assert_eq!(server.tmux(&flag), zoomed);
    };
    for _ in 0..10 {
        ask(&Act::Zoom, "1");
        ask(&Act::Unzoom, "0");
    }
    // Nothing is said to have been zoomed for a pane that has gone.
    window.act("%0", Act::Zoom);
    let gone = window.pane("%1").pane_id;
    server.tmux(&["kill-pane", "-t", "%1"]);
    assert!(window.cc.act(&gone, &Act::Zoom).is_err());
}

/// A window can be in two sessions, and tmux takes a bare name to mean the one used last.
#[test]
fn a_pane_moved_out_of_a_window_two_sessions_have_stays_in_this_one() {
    let Some(server) = Server::with("mine") else {
        return;
    };
    let window = Window::attach(server.spec("mine"));
    window.act("%0", Act::SplitRight);
    window.stands("the split", |now| now.panes.len() == 2);
    server.tmux(&["new-session", "-d", "-s", "other", "/bin/sh"]);
    server.tmux(&["link-window", "-s", "mine:0", "-t", "other:5"]);
    let other = Terminal::attach(&server, "other", 90, 20, &[]);
    other.0.write(b" ").unwrap();
    window.act("%1", Act::BreakPane);
    window.stands("a tab of its own", |now| now.windows.len() == 2);

    // And one that left the session is no place to move a pane to.
    window.act("%0", Act::NewWindow);
    window.stands("a third", |now| now.windows.len() == 3);
    let there = window.pane("%1").pane_id;
    server.tmux(&["join-pane", "-d", "-s", "%1", "-t", "other:0"]);
    let _ = window.cc.act(
        &window.attached.panes[0].pane_id,
        &Act::MovePane { with_pane: there },
    );
    let mine = server.tmux(&["list-panes", "-s", "-t", "mine", "-F", "#{pane_id}"]);
    assert!(mine.lines().any(|pane| pane == "%0"), "{mine}");
}

#[test]
fn a_client_of_another_session_or_a_read_only_one_does_not_take_the_size() {
    let Some(server) = Server::with("e") else {
        return;
    };
    server.tmux(&["new-session", "-d", "-s", "else", "/bin/sh"]);
    let window = Window::attach(server.spec("e"));
    let size = || {
        server.tmux(&[
            "display-message",
            "-p",
            "-t",
            "%0",
            "#{window_width}x#{window_height}",
        ])
    };
    let elsewhere = Terminal::attach(&server, "else", 50, 10, &[]);
    window.drawn("%0", 90, 33);
    until("this window's size", || (size() == "90x33").then_some(()));
    let looking = Terminal::attach(&server, "e", 60, 12, &["-r"]);
    elsewhere.leave();
    window.drawn("%0", 95, 35);
    until("and the next", || (size() == "95x35").then_some(()));
    window.quiet();
    assert_eq!(size(), "95x35");
    let now = window.now();
    assert!(now.windows[0].held.is_none() && !now.windows[0].shared);
    drop(looking);
}

#[test]
fn what_is_pressed_in_a_tmux_tab_runs_in_tmux() {
    let Some(server) = Server::with("p") else {
        return;
    };
    let window = Window::attach(server.spec("p"));
    // A directory whose name is a quote, a format and a second command to a careless caller.
    let odd = server
        .dir
        .path()
        .canonicalize()
        .unwrap()
        .join("it's #{pid}; x");
    std::fs::create_dir(&odd).unwrap();
    let home = window.pane("%0").pane_id;
    let typed = format!("cd {}\r", tervin_quote(&odd));
    window.cc.write(&home, typed.as_bytes()).unwrap().unwrap();
    let path =
        |pane: &str| server.tmux(&["display-message", "-p", "-t", pane, "#{pane_current_path}"]);
    until("the shell moved", || {
        (Path::new(&path("%0")) == odd).then_some(())
    });

    let tab = window.act("%0", Act::NewWindow).unwrap();
    assert_eq!(Path::new(&path(&tab)), odd);
    let now = window.stands("the new tab", |now| now.windows.len() == 2);
    assert_eq!(drawn_as(&now, 1), tab);

    let split = window.act("%0", Act::SplitDown).unwrap();
    assert_eq!(Path::new(&path(&split)), odd);
    window.stands("the split", |now| {
        drawn_as(now, 0) == format!("column(%0:12 {split}:11)")
    });

    let with_pane = window.pane(&split).pane_id;
    window.act("%0", Act::Swap { with_pane });
    window.stands("the swap", |now| {
        drawn_as(now, 0) == format!("column({split}:12 %0:11)")
    });

    let zoomed = || {
        server.tmux(&[
            "display-message",
            "-p",
            "-t",
            "p:0",
            "#{window_zoomed_flag}",
        ])
    };
    window.act("%0", Act::Zoom);
    // Pressed twice before the first was heard, it is still zoomed.
    window.act("%0", Act::Zoom);
    assert_eq!(zoomed(), "1");
    window.act("%0", Act::Unzoom);
    assert_eq!(zoomed(), "0");

    window.act(&split, Act::KillPane);
    window.stands("the pane is dropped", |now| drawn_as(now, 0) == "%0");
    // The tab that was asked about is the one that goes, wherever its pane has gone since.
    let id = |now: &AttachedSession, pane: &str| {
        let pane = now.panes.iter().find(|p| p.tmux_id == pane).unwrap();
        pane.window.clone()
    };
    let asked = id(&window.now(), &tab);
    server.tmux(&["swap-pane", "-d", "-s", &tab, "-t", "%0"]);
    window.stands("the panes changed windows", |now| id(now, "%0") == asked);
    server.tmux(&["swap-pane", "-d", "-s", &tab, "-t", "%0"]);
    window.stands("and back", |now| id(now, &tab) == asked);
    let made = ["-P", "-F", "#{pane_id}", "/bin/sh"];
    let second = server.tmux(&[&["split-window", "-d", "-t", &tab], &made[..]].concat());
    window.stands("a second pane there", |now| now.panes.len() == 3);
    let panes = [&tab, &second].map(|pane| window.pane(pane).pane_id);
    // One of the two has left since the question, and one that nobody was asked about has come.
    server.tmux(&["swap-pane", "-d", "-s", &tab, "-t", "%0"]);
    let close = Act::KillWindow {
        window: asked,
        panes: panes.to_vec(),
    };
    window.act(&tab, close);
    window.stands("what was asked about is ended", |now| now.panes.len() == 2);
    let left = server.tmux(&["list-panes", "-s", "-t", "p", "-F", "#{pane_id}"]);
    let mut left: Vec<&str> = left.lines().collect();
    left.sort_unstable();
    assert_eq!(left, ["%0", tab.as_str()]);
    window.act("%0", Act::KillPane);
    let now = window.stands("the tab is dropped", |now| now.windows.len() == 1);
    assert_eq!(drawn_as(&now, 0), tab);
    let gone = Act::KillWindow {
        window: "@99".to_string(),
        panes: Vec::new(),
    };
    let pane = window.pane(&tab).pane_id;
    assert!(window.cc.act(&pane, &gone).is_err());
    assert_eq!(
        server.tmux(&["list-panes", "-s", "-t", "p", "-F", "#{pane_id}"]),
        tab
    );

    // The last pane takes the session with it, so nothing may be said to run on.
    window.act(&tab, Act::KillPane);
    let left = until("the end", || {
        window.events.lock().unwrap().iter().find_map(|e| match e {
            CcEvent::Ended { pane_ids, .. } => Some(pane_ids.clone()),
            _ => None,
        })
    });
    assert_eq!(left, Vec::<String>::new());
}

/// One word for the shell in the pane.
fn tervin_quote(path: &Path) -> String {
    session_manager::tmux_control::sh_quote(&path.display().to_string())
}

#[test]
fn a_pane_let_go_without_an_act_runs_on_and_is_not_drawn_again() {
    let Some(server) = Server::with("k") else {
        return;
    };
    let window = Window::attach(server.spec("k"));
    let other = window.act("%0", Act::SplitRight).unwrap();
    let pane = window.pane(&other).pane_id;
    // What an unmounted pane sends, as when the window goes.
    assert!(window.cc.close(&pane));
    server.tmux(&["split-window", "-d", "-v", "-t", "%0", "/bin/sh"]);
    let now = window.stands("the next split", |now| {
        now.panes.iter().any(|p| p.tmux_id == "%2")
    });
    assert!(now.panes.iter().all(|p| p.tmux_id != other));

    // And detaching ends the client and nothing else.
    window.detach();
    until("the client is gone", || {
        server.tmux(&["list-clients"]).is_empty().then_some(())
    });
    assert_eq!(
        server
            .tmux(&["list-panes", "-s", "-t", "k", "-F", "#{pane_id}"])
            .lines()
            .count(),
        3
    );
}

#[test]
fn a_pane_opens_with_its_history_up_to_the_stated_bound_and_its_cursor_in_place() {
    let Some(server) = Server::new() else {
        return;
    };
    let over = HISTORY_ROWS + 500;
    server.tmux(&[
        "start-server",
        ";",
        "set-option",
        "-g",
        "history-limit",
        "50000",
        ";",
        "new-session",
        "-d",
        "-s",
        "few",
        "-x",
        "80",
        "-y",
        "24",
        "PS1='$ ' exec /bin/sh",
        ";",
        "new-session",
        "-d",
        "-s",
        "many",
        "-x",
        "80",
        "-y",
        "24",
        &format!("seq 1 {over}; exec sleep 300"),
    ]);
    let few = Window::attach(server.spec("few"));
    let pane = few.now().panes[0].clone();
    few.cc
        .write(&pane.pane_id, b"seq 1 300\r")
        .unwrap()
        .unwrap();
    until("the shell is done", || {
        server
            .tmux(&["capture-pane", "-p", "-t", "few"])
            .ends_with("300\n$")
            .then_some(())
    });
    few.drawn(&pane.tmux_id, 80, 24);
    let shown = few.open(&pane.tmux_id);
    let painted = until("the capture", || {
        Some(text(&shown)).filter(|t| t.contains("300"))
    });
    let lines: Vec<&str> = painted.lines().collect();
    let first = lines
        .iter()
        .position(|l| *l == "1")
        .expect("the first line of history");
    assert_eq!(lines[first + 149], "150");
    assert!(
        !painted.contains("Tervin asked"),
        "nothing was left out: {painted}"
    );
    // The prompt's own row, two cells in: where tmux has the cursor.
    assert!(painted.ends_with("$\u{1b}[0m\r\u{1b}[2C"), "{painted:?}");

    let many = Window::attach(server.spec("many"));
    let pane = many.now().panes[0].clone();
    until("the history", || {
        server
            .tmux(&["display-message", "-p", "-t", "many", "#{history_size}"])
            .parse::<u32>()
            .ok()
            .filter(|n| *n > HISTORY_ROWS + 400)
    });
    let shown = many.open(&pane.tmux_id);
    let painted = until("the capture", || {
        Some(text(&shown)).filter(|t| t.contains(&over.to_string()))
    });
    let lines: Vec<&str> = painted.lines().collect();
    assert!(
        lines[0].contains("Tervin asked for the last 9900"),
        "{}",
        lines[0]
    );
    let numbers = lines.iter().filter(|l| l.parse::<u32>().is_ok()).count();
    assert!(
        (HISTORY_ROWS as usize..HISTORY_ROWS as usize + 24).contains(&numbers),
        "{numbers} lines"
    );
}

#[test]
fn a_pane_opened_while_its_program_writes_has_its_cursor_after_the_last_of_it() {
    let Some(server) = Server::with("busy") else {
        return;
    };
    let window = Window::attach(server.spec("busy"));
    let pane = window.pane("%0").pane_id;
    // A line is written a character at a time, so a cursor from another moment is in another column.
    let run = b"while :; do for c in a b c d e f g h i j k l; do printf $c; done; echo; done\r";
    window.cc.write(&pane, run).unwrap().unwrap();
    until("the screen is full", || {
        server
            .tmux(&["display-message", "-p", "-t", "busy", "#{history_size}"])
            .parse::<u32>()
            .ok()
            .filter(|n| *n > 50)
    });
    let mut middles = 0;
    for _ in 0..40 {
        let bytes: Arc<Mutex<Vec<Vec<u8>>>> = Arc::default();
        let sink = {
            let bytes = Arc::clone(&bytes);
            Arc::new(move |b: &[u8]| bytes.lock().unwrap().push(b.to_vec()))
        };
        assert!(window.cc.open_pane(&pane, sink).unwrap());
        let painted = until("the capture", || bytes.lock().unwrap().first().cloned());
        let painted = String::from_utf8(painted).unwrap();
        let (rows, after) = painted.rsplit_once("\u{1b}[0m\r").unwrap();
        let last = rows.rsplit("\r\n").next().unwrap();
        let column = after
            .strip_prefix("\u{1b}[")
            .and_then(|rest| rest.split_once('C'))
            .map_or(0, |(n, _)| n.parse::<usize>().unwrap());
        // tmux can have read the return that ends a line and not yet the line feed.
        let returned = column == 0 && last == "abcdefghijkl";
        assert!(column == last.len() || returned, "{last:?} {after:?}");
        middles += usize::from(column > 0);
    }
    assert!(middles > 0, "no capture was taken in the middle of a line");
}

#[test]
fn a_size_drawn_here_is_not_undone_by_a_change_elsewhere_in_the_session() {
    let Some(server) = Server::with("d") else {
        return;
    };
    let window = Window::attach(server.spec("d"));
    window.act("%0", Act::SplitRight);
    window.stands("the split", |now| now.panes.len() == 2);
    window.drawn("%0", 50, 24);
    window.drawn("%1", 50, 24);
    until("tmux has the sizes", || {
        let now = server.tmux(&["display-message", "-p", "-t", "%0", "#{pane_width}"]);
        (now == "50").then_some(())
    });
    window.quiet();

    // Another client's window arrives in the middle of a drag.
    window.drawn("%0", 70, 24);
    window.drawn("%1", 30, 24);
    server.tmux(&["new-window", "-d", "-t", "d", "/bin/sh"]);
    let now = window.stands("the new tab", |now| now.windows.len() == 2);
    assert_eq!(drawn_as(&now, 0), "row(%0:70 %1:30)");
}

#[test]
fn a_session_is_started_here_in_a_directory_and_a_name_in_use_is_refused() {
    let Some(server) = Server::new() else {
        return;
    };
    // tmux would run the second half of this name if it read it as a format.
    let dir = server.dir.path().canonicalize().unwrap().join("a#(id)b");
    std::fs::create_dir(&dir).unwrap();
    let dir = dir.display().to_string();
    let spec = |name: &str| Attach {
        create_in: Some(dir.clone()),
        ..server.spec(name)
    };
    let window = Window::attach(spec("fresh"));
    assert_eq!(window.attached.session, "fresh");
    assert_eq!(window.attached.panes[0].path, dir);
    let refused = Window::try_attach(spec("fresh")).err().unwrap();
    assert!(refused.contains("duplicate session: fresh"), "{refused}");
    // tmux writes the name where none was given, and before 3.8 changes one with a dot. What it
    // says is what a later attach asks for.
    assert_ne!(Window::attach(spec("")).attached.session, "");
    let dotted = Window::attach(spec("a.b#c")).attached.session;
    assert!(["a.b#c", "a_b#c"].contains(&dotted.as_str()), "{dotted}");
    let again = Window::attach(server.spec(&dotted));
    assert_eq!(again.attached.session, dotted);

    window.detach();
    assert!(server
        .tmux(&["list-sessions", "-F", "#{session_name}"])
        .contains("fresh"));
    // Exactly the one named, never one it begins.
    assert!(Window::try_attach(server.spec("fre")).is_err());
}

#[test]
fn the_sessions_of_a_host_are_listed_and_one_is_attached_and_followed() {
    let Some(server) = Server::new() else {
        return;
    };
    let root = server.dir.path().canonicalize().unwrap();
    for dir in ["none", "bin"] {
        std::fs::create_dir(root.join(dir)).unwrap();
    }
    let host = |path: &str| {
        SshdFixture::start_with(&format!(
            "SetEnv PATH={path}:/usr/bin:/bin TMUX_TMPDIR={}\n",
            root.join("none").display()
        ))
    };
    let tmux_dir = server.binary.parent().unwrap().display().to_string();
    let sshd = match host(&tmux_dir) {
        Ok(sshd) => sshd,
        Err(why) => {
            eprintln!("skipped: {why}");
            return;
        }
    };
    let ssh = Ssh {
        config: Some(sshd.client_config()),
        own: true,
        wait: None,
    };
    // A tmux that has no server is a host with no sessions, and not a failure.
    assert_eq!(sessions::list(ALIAS, &ssh).unwrap(), Vec::new());

    let there = |args: &[&str]| {
        let out = Command::new(&server.binary)
            .env("TMUX_TMPDIR", root.join("none"))
            .env_remove("TMUX")
            .args(args)
            .output()
            .unwrap();
        String::from_utf8_lossy(&out.stdout).trim().to_string()
    };
    there(&[
        "-f",
        "/dev/null",
        "new-session",
        "-d",
        "-s",
        "two words",
        "/bin/sh",
    ]);
    let listed = sessions::list(ALIAS, &ssh).unwrap();
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].name, "two words");
    assert_eq!((listed[0].windows, listed[0].attached), (1, false));

    let window = Window::attach(Attach {
        session: listed[0].name.clone(),
        via: Some(ALIAS.to_string()),
        ssh_config: Some(sshd.client_config()),
        own: true,
        follow: true,
        ..Attach::default()
    });
    let split = window.act("%0", Act::SplitRight).unwrap();
    window.stands("the split on the host", |now| {
        drawn_as(now, 0).starts_with("row(%0:") && now.panes.iter().any(|p| p.tmux_id == split)
    });
    // Nothing of a host's shell is read for commands (#991).
    let painted: Arc<Mutex<bool>> = Arc::default();
    let sink = {
        let painted = Arc::clone(&painted);
        Arc::new(move |_: &[u8]| *painted.lock().unwrap() = true)
    };
    let recorded: Arc<Mutex<bool>> = Arc::default();
    let live = {
        let recorded = Arc::clone(&recorded);
        Box::new(move |_| -> tervin_app::tmux_cc::ByteSink {
            *recorded.lock().unwrap() = true;
            Arc::new(|_| {})
        })
    };
    let id = &window.attached.panes[0].pane_id;
    assert!(window.cc.open_pane_with(id, sink, Some(live)).unwrap());
    until("the host's pane is painted", || {
        painted.lock().unwrap().then_some(())
    });
    assert!(!*recorded.lock().unwrap());
    drop(window);
    assert_eq!(there(&["list-panes", "-s", "-F", "x"]), "x\nx");
    there(&["kill-server"]);

    // No tmux there is said, and is not an empty list.
    if let Ok(sshd) = host("/nowhere") {
        let ssh = Ssh {
            config: Some(sshd.client_config()),
            own: true,
            wait: None,
        };
        let refused = sessions::list(ALIAS, &ssh).unwrap_err();
        assert!(
            refused.message.contains("no tmux on its PATH"),
            "{}",
            refused.message
        );
    }
}
