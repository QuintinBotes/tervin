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

    other.detach();
    until("this window's size", || (width() == "101").then_some(()));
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
    server.tmux(&["split-window", "-d", "-t", &tab, "/bin/sh"]);
    window.stands("a second pane there", |now| now.panes.len() == 3);
    server.tmux(&["swap-pane", "-d", "-s", &tab, "-t", "%0"]);
    window.act(&tab, Act::KillWindow { window: asked });
    let now = window.stands("the tab is dropped", |now| now.windows.len() == 1);
    assert_eq!(drawn_as(&now, 0), tab);
    let gone = Act::KillWindow {
        window: "@99".to_string(),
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
        assert_eq!(column, last.len(), "{last:?} {after:?}");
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
