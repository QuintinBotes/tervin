//! Spec 044 US1: a preview the app opened, handed to one Thread, and taken back.
//!
//! Each test opens the real `tervin preview` as `drive::Previews` opens it for the window,
//! with the channel it inherits, on pages served from here; what decides it is what this
//! server was asked for. The window is real, so like `preview_guard.rs` these need a window
//! server and run with `TERVIN_PREVIEW_REHEARSAL`, which only a debug build reads, to keep
//! the window behind whatever the person at this Mac is doing.

#![cfg(all(target_os = "macos", debug_assertions))]

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex, MutexGuard, Once};
use std::time::{Duration, Instant};

use tervin_app::drive::{PreviewRow, Previews, Record};
use tervin_app::preview_control::{Message, Observer, Reply};

/// One window at a time, for `preview_guard.rs`'s reason.
static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());

fn alone() -> MutexGuard<'static, ()> {
    static REHEARSE: Once = Once::new();
    // The previews are children and take this from here.
    REHEARSE.call_once(|| std::env::set_var("TERVIN_PREVIEW_REHEARSAL", "behind"));
    ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner())
}

fn wait_for(what: &str, limit: u64, mut seen: impl FnMut() -> bool) {
    let end = Instant::now() + Duration::from_secs(limit);
    while !seen() {
        assert!(Instant::now() < end, "never happened: {what}");
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// The pages the 044 tests drive, and every request line this server was sent.
struct Pages {
    port: u16,
    asked: Arc<Mutex<Vec<String>>>,
}

/// A button whose press asks for `/clicked`, counted by the tests.
const BUTTON: &str = r#"<!doctype html><button id="b" style="position:absolute;left:20px;top:20px;width:200px;height:80px" onclick="fetch('/clicked')">Press</button>"#;
/// Fields that declare themselves secret, and one that becomes one on focus.
const FORM: &str = r#"<!doctype html><form><input id="pw" type="password" oninput="fetch('/pw-typed')"><input id="otp" autocomplete="one-time-code" oninput="fetch('/otp-typed')"><input id="turns" type="text" onfocus="this.type='password'" oninput="fetch('/turns-typed')"><input id="name" type="text" oninput="fetch('/typed?' + encodeURIComponent(this.value))"></form><x-secret id="shadow"></x-secret><script>customElements.define("x-secret", class extends HTMLElement { constructor() { super(); this.attachShadow({ mode: "open", delegatesFocus: true }).innerHTML = `<input type="password" oninput="fetch('/shadow-typed')">`; } });</script>"#;
/// A button under a sheet that covers the whole page.
const COVERED: &str = r#"<!doctype html><button id="b" onclick="fetch('/clicked')">Press</button><div style="position:fixed;inset:0;background:white"></div>"#;
/// A page that leaves for another four seconds after it loads.
const MOVING: &str = r#"<!doctype html><p>here</p><script>setTimeout(() => location.href = "/saved", 4000)</script>"#;
/// A page that writes to its console and asks for a second resource.
const NOISY: &str = r#"<!doctype html><script>console.log("hello from the page"); console.error("it broke"); fetch('/data.json');</script><p>noisy</p>"#;
/// "Saved", two seconds after the page loads.
const SAVED: &str = r#"<!doctype html><p id="out"></p><script>setTimeout(() => out.textContent = "Saved", 2000)</script>"#;
/// A page that looks for any way to the channel and reports what it reached.
const HOSTILE: &str = r#"<!doctype html><script>
const tell = (what) => fetch('/reached?' + encodeURIComponent(what)).catch(() => {});
for (const name of Object.getOwnPropertyNames(window)) {
  // WebKit's own globals (MessageChannel, WebKitCSSMatrix and the like) are every page's; the
  // bridge it would reach is `webkit.messageHandlers`, asked for below.
  if (/ipc|tauri|tervin/i.test(name)) tell('global:' + name);
}
try { window.webkit.messageHandlers && tell('messageHandlers'); } catch (e) {}
for (const scheme of ['ipc://localhost/', 'tauri://localhost/', 'tervin://x/', 'file:///tmp/']) {
  fetch(scheme, { method: 'POST', body: 'x' }).then(() => tell('scheme:' + scheme)).catch(() => {});
}
for (const path of ['/tmp/tervin.sock', '/private/tmp/tervin.sock']) {
  try { const s = new WebSocket('ws+unix://' + path); s.onopen = () => tell('socket:' + path); } catch (e) {}
}
</script>"#;

impl Pages {
    fn serve() -> Pages {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).expect("a port");
        let port = listener.local_addr().expect("its address").port();
        let asked = Arc::new(Mutex::new(Vec::new()));
        let log = asked.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let log = log.clone();
                std::thread::spawn(move || answer(stream, &log));
            }
        });
        Pages { port, asked }
    }

    fn at(&self, path: &str) -> String {
        format!("http://127.0.0.1:{}{path}", self.port)
    }

    fn was_asked(&self, path: &str) -> bool {
        let line = format!("GET {path} ");
        self.asked
            .lock()
            .unwrap()
            .iter()
            .any(|l| l.starts_with(&line))
    }
}

fn answer(stream: TcpStream, log: &Mutex<Vec<String>>) {
    let mut reader = BufReader::new(stream.try_clone().expect("a second handle"));
    let mut stream = stream;
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line).unwrap_or(0) == 0 {
            return;
        }
        let mut length = 0;
        loop {
            let mut header = String::new();
            if reader.read_line(&mut header).unwrap_or(0) <= 2 {
                break;
            }
            if let Some(n) = header.to_ascii_lowercase().strip_prefix("content-length:") {
                length = n.trim().parse().unwrap_or(0);
            }
        }
        let mut body = vec![0; length];
        if reader.read_exact(&mut body).is_err() {
            return;
        }
        log.lock().unwrap().push(line.trim().to_string());
        let path = line.split(' ').nth(1).unwrap_or("/");
        let page = match path {
            "/" => BUTTON,
            "/form" => FORM,
            "/saved" => SAVED,
            "/covered" => COVERED,
            "/moving" => MOVING,
            "/hostile" => HOSTILE,
            "/noisy" => NOISY,
            _ => "ok",
        };
        let head = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: {}\r\n\r\n",
            page.len()
        );
        if stream.write_all(head.as_bytes()).is_err() || stream.write_all(page.as_bytes()).is_err()
        {
            return;
        }
    }
}

/// Its windows end with it, also when a test fails before it closed them: one left open holds
/// `cargo test`'s output, and whoever reads that waits for good.
struct Windows(Option<Previews>, Vec<PreviewRow>);

impl Windows {
    /// The app goes and its windows stay, as when its process ends.
    fn quit(&mut self) {
        if let Some(app) = self.0.take() {
            self.1 = app.list();
        }
    }
}

impl std::ops::Deref for Windows {
    type Target = Previews;
    fn deref(&self) -> &Previews {
        self.0.as_ref().expect("the app has not quit")
    }
}

impl Drop for Windows {
    fn drop(&mut self) {
        self.quit();
        self.1.iter().for_each(close);
    }
}

fn previews() -> Windows {
    let app = Previews::new(
        PathBuf::from(env!("CARGO_BIN_EXE_tervin")),
        Arc::new(|_: &Record| Ok(())),
    );
    Windows(Some(app), Vec::new())
}

/// Open a preview as the window does, and wait until its page has been asked for.
fn opened(previews: &Previews, pages: &Pages, stderr: Stdio) -> PreviewRow {
    let before = pages.asked.lock().unwrap().len();
    let row = previews
        .open_with(&pages.at("/"), stderr)
        .expect("the preview opened");
    wait_for("the page to be asked for", 30, || {
        pages.asked.lock().unwrap()[before..]
            .iter()
            .any(|l| l.starts_with("GET / "))
    });
    row
}

fn close(row: &PreviewRow) {
    unsafe { libc::kill(row.pid as libc::pid_t, libc::SIGKILL) };
}

const CLAUDE: &str = "Claude Code · Thread a1";
const CODEX: &str = "Codex · Thread b2";

fn navigate(to: String) -> Message {
    Message::Navigate { to }
}

#[test]
fn a_preview_opened_by_the_app_has_a_channel_and_one_typed_at_a_prompt_has_none_and_is_not_listed()
{
    let _one = alone();
    let pages = Pages::serve();
    let previews = previews();
    let row = opened(&previews, &pages, Stdio::null());
    assert_eq!(previews.list(), vec![row.clone()]);
    assert_eq!(row.address, format!("http://127.0.0.1:{}", pages.port));

    // The session is a window opened for the agent on the same address (D4).
    let granted = previews.grant_session(row.id, "a1", CLAUDE).unwrap();
    assert_ne!(granted.id, row.id);
    let reply = previews.act(granted.id, None, navigate(pages.at("/by-channel")));
    assert_eq!(reply, Ok(Reply::Dispatched));
    wait_for("the channel's navigation", 10, || {
        pages.was_asked("/by-channel")
    });

    // Typed at a prompt: a window and no channel, and not one of the app's.
    let mut typed = Command::new(env!("CARGO_BIN_EXE_tervin"))
        .args(["preview", "open", &pages.at("/typed")])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .unwrap();
    wait_for("the typed preview's page", 30, || pages.was_asked("/typed"));
    assert_eq!(previews.list().len(), 2);
    let _ = typed.kill();
    let _ = typed.wait();

    // And a number typed in place of the app's socket names none: no window opens.
    let refused = Command::new(env!("CARGO_BIN_EXE_tervin"))
        .args(["preview", "open", &pages.at("/forged"), "--control-fd", "0"])
        .stdin(Stdio::null())
        .output()
        .unwrap();
    assert!(!refused.status.success());
    assert!(
        String::from_utf8_lossy(&refused.stderr).contains("not a channel from Tervin"),
        "{}",
        String::from_utf8_lossy(&refused.stderr)
    );
    assert!(!pages.was_asked("/forged"));
    close(&row);
    close(&granted);
}

/// Every production source file under `src`, with its tests and comments taken out.
fn production_sources() -> Vec<(PathBuf, String)> {
    fn walk(dir: &Path, out: &mut Vec<PathBuf>) {
        for entry in std::fs::read_dir(dir).unwrap().flatten() {
            let path = entry.path();
            if path.is_dir() {
                walk(&path, out);
            } else if path.extension().is_some_and(|e| e == "rs") {
                out.push(path);
            }
        }
    }
    let mut files = Vec::new();
    walk(
        &Path::new(env!("CARGO_MANIFEST_DIR")).join("src"),
        &mut files,
    );
    files
        .into_iter()
        .map(|path| {
            let text = std::fs::read_to_string(&path).unwrap();
            let code = text.split("#[cfg(test)]").next().unwrap_or_default();
            let code: Vec<&str> = code
                .lines()
                .filter(|l| !l.trim_start().starts_with("//"))
                .collect();
            (path, code.join("\n"))
        })
        .collect()
}

#[test]
fn an_agent_cannot_start_a_drive_session_for_itself() {
    // What an agent can reach: the `ctl` verbs and `tervin mcp`'s tools. None of them names
    // the previews at all, so none can open, grant or extend a session.
    for (path, code) in production_sources() {
        let name = path.file_name().unwrap().to_string_lossy().into_owned();
        let agent_facing = name == "mcp_server.rs"
            || name == "ctl.rs"
            || path.parent().is_some_and(|p| p.ends_with("ctl"));
        if agent_facing {
            // `browser-act` reaches a session the person granted, through `act_in` only.
            for word in [
                "grant_session",
                "open_with",
                "previews.open",
                "Previews::new",
            ] {
                assert!(!code.contains(word), "{} names {word}", path.display());
            }
        }
    }
    let usage = String::from_utf8(
        Command::new(env!("CARGO_BIN_EXE_tervin"))
            .args(["ctl", "--help"])
            .output()
            .unwrap()
            .stdout,
    )
    .unwrap();
    // `browser-act` acts inside a session; nothing on the agent's side offers one.
    for word in ["grant", "drive-", "start a session"] {
        assert!(!usage.contains(word), "`tervin ctl` offers {word}");
    }
}

#[test]
fn no_ctl_verb_mcp_tool_or_ipc_command_other_than_drive_grant_creates_a_session() {
    let mut callers = Vec::new();
    for (path, code) in production_sources() {
        if path.ends_with("drive.rs") {
            continue;
        }
        let lines: Vec<&str> = code.lines().collect();
        for (n, line) in lines.iter().enumerate() {
            if line.contains("grant_session(") {
                // The function it sits in: the nearest `fn` above it.
                let within = lines[..n]
                    .iter()
                    .rev()
                    .find_map(|l| {
                        let l = l.trim_start();
                        let l = l.strip_prefix("pub ").unwrap_or(l);
                        let l = l.strip_prefix("async ").unwrap_or(l);
                        l.strip_prefix("fn ")
                            .map(|rest| rest.split(['(', '<']).next().unwrap_or("").to_string())
                    })
                    .unwrap_or_default();
                callers.push(format!(
                    "{}::{within}",
                    path.file_stem().unwrap().to_string_lossy()
                ));
            }
        }
    }
    assert_eq!(callers, ["commands::drive_grant"]);
}

#[test]
fn only_the_windows_own_command_opens_an_internet_window() {
    // The word is in the file that defines it, in the one command, and in the list of commands:
    // no `ctl` verb, MCP tool, trigger, workflow or deep link names it (#940).
    let mut named: Vec<String> = production_sources()
        .into_iter()
        .filter(|(_, code)| code.contains("open_internet") || code.contains("internet_open"))
        .map(|(path, _)| path.file_name().unwrap().to_string_lossy().into_owned())
        .collect();
    named.sort();
    assert_eq!(named, ["commands.rs", "drive.rs", "lib.rs"]);
    // Nor the one that keeps sign-ins (#1038), whose three commands are in a file of their own.
    let mut named: Vec<String> = production_sources()
        .into_iter()
        .filter(|(_, code)| {
            [
                "open_profile",
                "end_profile",
                "profile_sites",
                "browser_profile_",
            ]
            .iter()
            .any(|word| code.contains(word))
        })
        .map(|(path, _)| path.file_name().unwrap().to_string_lossy().into_owned())
        .collect();
    named.sort();
    assert_eq!(named, ["browser_profile.rs", "drive.rs", "lib.rs"]);
    for words in [&["ctl", "--help"][..], &["preview", "--help"], &["man"]] {
        let out = Command::new(env!("CARGO_BIN_EXE_tervin"))
            .args(words)
            .output()
            .unwrap();
        let said = String::from_utf8_lossy(&[out.stdout, out.stderr].concat()).to_lowercase();
        assert!(!said.contains("preview internet"), "{words:?} offers one");
    }
}

#[test]
fn a_stopped_session_refuses_the_next_action_and_says_who_stopped_it() {
    let _one = alone();
    let pages = Pages::serve();
    let previews = previews();
    let row = opened(&previews, &pages, Stdio::null());
    let granted = previews.grant_session(row.id, "a1", CLAUDE).unwrap();
    previews
        .stop(granted.id, "the person, in the main window")
        .unwrap();
    let refused = previews
        .act(granted.id, None, navigate(pages.at("/after")))
        .unwrap_err();
    assert!(
        refused.contains("the person, in the main window"),
        "{refused}"
    );
    // Stop closes the agent's window, as the person would expect of it.
    wait_for("the preview to close", 10, || previews.list().len() == 1);
    let refused = previews
        .act(granted.id, None, navigate(pages.at("/after")))
        .unwrap_err();
    assert!(
        refused.contains("the person, in the main window"),
        "{refused}"
    );
    close(&row);
}

#[test]
fn after_stop_no_further_action_reaches_the_test_server() {
    let _one = alone();
    let pages = Pages::serve();
    let previews = previews();
    let row = opened(&previews, &pages, Stdio::null());
    let granted = previews.grant_session(row.id, "a1", CLAUDE).unwrap();
    // The control: before Stop, an action does reach it.
    assert_eq!(
        previews.act(granted.id, None, navigate(pages.at("/before"))),
        Ok(Reply::Dispatched)
    );
    wait_for("the action before Stop", 10, || pages.was_asked("/before"));

    previews
        .stop(granted.id, "the person, in the main window")
        .unwrap();
    for _ in 0..3 {
        assert!(previews
            .act(granted.id, None, navigate(pages.at("/after")))
            .is_err());
    }
    std::thread::sleep(Duration::from_secs(2));
    assert!(!pages.was_asked("/after"));
    close(&row);
}

#[test]
fn closing_the_preview_ends_the_session_and_no_action_is_queued_for_the_next_one() {
    let _one = alone();
    let pages = Pages::serve();
    let previews = previews();
    let first = opened(&previews, &pages, Stdio::null());
    let driven = previews.grant_session(first.id, "a1", CLAUDE).unwrap();
    unsafe { libc::kill(driven.pid as libc::pid_t, libc::SIGTERM) };
    wait_for("the closed preview to leave the list", 10, || {
        previews.list().len() == 1
    });
    let refused = previews
        .act(driven.id, None, navigate(pages.at("/queued")))
        .unwrap_err();
    assert!(refused.contains("the preview being closed"), "{refused}");

    let next = previews.grant_session(first.id, "a1", CLAUDE).unwrap();
    assert_ne!(next.id, driven.id);
    std::thread::sleep(Duration::from_secs(2));
    assert!(!pages.was_asked("/queued"));
    close(&next);
    close(&first);
}

#[test]
fn the_app_exiting_ends_the_session_and_the_preview_says_so() {
    let _one = alone();
    let pages = Pages::serve();
    let mut previews = previews();
    let row = opened(&previews, &pages, Stdio::null());
    let log = tempfile::NamedTempFile::new().unwrap();
    // Every preview the app opened hears it go by the same route; this one's stderr is kept
    // here, where the test can read what it says.
    let watched = previews
        .open_with(&row.opened, Stdio::from(log.reopen().unwrap()))
        .unwrap();
    let granted = previews.grant_session(row.id, "a1", CLAUDE).unwrap();
    // The app's end of every channel closes with it, as when its process ends.
    previews.quit();
    wait_for("the preview to say Tervin has gone", 10, || {
        std::fs::read_to_string(log.path())
            .unwrap_or_default()
            .contains("Tervin has closed, so no agent can drive this page")
    });
    close(&row);
    close(&watched);
    close(&granted);
}

#[test]
fn a_second_session_on_one_preview_is_refused_and_names_the_first() {
    let _one = alone();
    let pages = Pages::serve();
    let previews = previews();
    let row = opened(&previews, &pages, Stdio::null());
    let granted = previews.grant_session(row.id, "a1", CLAUDE).unwrap();
    let refused = previews.grant_session(granted.id, "b2", CODEX).unwrap_err();
    assert!(refused.contains(CLAUDE), "{refused}");
    // And a Thread drives one preview at a time.
    let refused = previews.grant_session(row.id, "a1", CLAUDE).unwrap_err();
    assert!(refused.contains("one at a time"), "{refused}");
    let driven: Vec<String> = previews
        .list()
        .into_iter()
        .filter_map(|r| r.driving.map(|d| d.name))
        .collect();
    assert_eq!(driven, [CLAUDE]);
    close(&row);
    close(&granted);
}

#[test]
fn a_preview_that_cannot_put_its_walls_up_tells_the_window_why() {
    let _one = alone();
    let pages = Pages::serve();
    let previews = previews();
    // Rules WebKit will not take, as `preview_guard.rs` gives them: one wall that cannot be
    // put up. Set and put back under the one-window lock, which every test here holds.
    std::env::set_var("TERVIN_PREVIEW_REHEARSAL", "unguarded");
    let refused = previews.open_with(&pages.at("/"), Stdio::null());
    std::env::set_var("TERVIN_PREVIEW_REHEARSAL", "behind");
    let refused = refused.unwrap_err();
    assert!(
        refused.starts_with("The preview could not open: "),
        "{refused}"
    );
    assert!(previews.list().is_empty());
    assert!(!pages.was_asked("/"));
}

/// Grant a fresh window on `path` to Thread a1, and the document it now shows.
fn driving(previews: &Previews, pages: &Pages, path: &str) -> (PreviewRow, PreviewRow, u64) {
    let row = previews
        .open_with(&pages.at(path), Stdio::null())
        .expect("the preview opened");
    let granted = previews.grant_session(row.id, "a1", CLAUDE).unwrap();
    let session = granted.driving.as_ref().unwrap().session;
    // The page has loaded once a read finds its navigation; it answers with the document.
    let mut document = None;
    wait_for("the granted window's first document", 60, || {
        document = previews
            .act_in(granted.id, Some(session), None, Message::Network)
            .ok()
            .filter(|a| matches!(&a.reply, Reply::PageRows { rows, .. } if rows.iter().any(|r| r.starts_with("navigation"))))
            .and_then(|a| a.document);
        document.is_some()
    });
    (row, granted, document.unwrap())
}

fn act(previews: &Previews, row: &PreviewRow, document: u64, message: Message) -> Reply {
    previews
        .act_in(row.id, None, Some(document), message)
        .expect("the preview answered")
        .reply
}

#[test]
fn an_allowed_click_reaches_the_page_as_a_press_of_its_button() {
    let _one = alone();
    let pages = Pages::serve();
    let previews = previews();
    let (row, granted, document) = driving(&previews, &pages, "/");
    let click = Message::Click {
        target: "#b".into(),
    };
    assert_eq!(
        act(&previews, &granted, document, click.clone()),
        Reply::Dispatched
    );
    wait_for("the button's request", 10, || pages.was_asked("/clicked"));
    // Aimed at a document the page has since left, it is refused and nothing is pressed.
    let before = pages.asked.lock().unwrap().len();
    match act(&previews, &granted, document + 1, click) {
        Reply::Refused { reason } => assert!(reason.contains("stale"), "{reason}"),
        other => panic!("{other:?}"),
    }
    // And an element that is not there is said to be missing.
    let missing = Message::Click {
        target: "#nothing".into(),
    };
    match act(&previews, &granted, document, missing) {
        Reply::Refused { reason } => assert!(reason.contains("#nothing"), "{reason}"),
        other => panic!("{other:?}"),
    }
    std::thread::sleep(Duration::from_secs(1));
    let after: Vec<String> = pages.asked.lock().unwrap()[before..].to_vec();
    assert!(!after.iter().any(|l| l.contains("/clicked")), "{after:?}");
    close(&row);
    close(&granted);
}

#[test]
fn an_agents_type_into_a_password_field_is_refused_and_nothing_is_typed() {
    let _one = alone();
    let pages = Pages::serve();
    let previews = previews();
    let (row, granted, document) = driving(&previews, &pages, "/form");
    // A field declared secret, one declared a one-time code, and one that turns into a
    // password field once it is focused: each is the person's to type in.
    for target in ["#pw", "#otp", "#turns", "#shadow"] {
        let typed = Message::Type {
            target: target.into(),
            text: "hunter2".into(),
        };
        match act(&previews, &granted, document, typed) {
            Reply::Refused { reason } => {
                assert!(reason.contains("yours to type in"), "{target}: {reason}")
            }
            other => panic!("{target}: {other:?}"),
        }
    }
    // The control: an ordinary field takes the text, and the page hears it.
    let typed = Message::Type {
        target: "#name".into(),
        text: "ada".into(),
    };
    assert_eq!(act(&previews, &granted, document, typed), Reply::Dispatched);
    wait_for("the typed text to reach the page", 10, || {
        pages.was_asked("/typed?ada")
    });
    for path in ["/pw-typed", "/otp-typed", "/turns-typed", "/shadow-typed"] {
        assert!(!pages.was_asked(path), "{path} was typed into");
    }
    close(&row);
    close(&granted);
}

#[test]
fn wait_for_text_returns_found_or_not_within_30_seconds_and_never_the_text() {
    let _one = alone();
    let pages = Pages::serve();
    let previews = previews();
    let (row, granted, document) = driving(&previews, &pages, "/saved");
    let wait = |text: &str, seconds| Message::WaitForText {
        text: text.into(),
        seconds,
    };
    assert_eq!(
        act(&previews, &granted, document, wait("Saved", 10)),
        Reply::Found
    );
    let started = Instant::now();
    assert_eq!(
        act(&previews, &granted, document, wait("Never", 1)),
        Reply::TimedOut
    );
    assert!(started.elapsed() < Duration::from_secs(5));
    close(&row);
    close(&granted);
}

#[test]
fn console_and_network_summaries_are_labelled_as_the_pages_and_carry_no_body_and_no_header() {
    let _one = alone();
    let pages = Pages::serve();
    let previews = previews();
    let (row, granted, document) = driving(&previews, &pages, "/noisy");
    wait_for("the page's own request", 10, || {
        pages.was_asked("/data.json")
    });
    match act(&previews, &granted, document, Message::Console) {
        Reply::PageRows { observer, rows, .. } => {
            assert_eq!(observer, Observer::Page);
            let all = rows.join("\n");
            assert!(all.contains("hello from the page"), "{all}");
            assert!(all.contains("it broke"), "{all}");
        }
        other => panic!("{other:?}"),
    }
    match act(&previews, &granted, document, Message::Network) {
        Reply::PageRows { observer, rows, .. } => {
            assert_eq!(observer, Observer::Page);
            let all = rows.join("\n");
            assert!(all.contains("/data.json"), "{all}");
            // The server answered "ok" with two headers; none of it is in a row.
            for word in ["content-type", "content-length", "ok"] {
                assert!(
                    !rows
                        .iter()
                        .any(|r| r.split_whitespace().any(|w| w.eq_ignore_ascii_case(word))),
                    "a row carries {word}: {all}"
                );
            }
        }
        other => panic!("{other:?}"),
    }
    close(&row);
    close(&granted);
}

#[test]
fn a_capture_is_labelled_a_picture_of_the_page_taken_by_the_preview() {
    use std::os::unix::fs::PermissionsExt;
    let _one = alone();
    let pages = Pages::serve();
    let previews = previews();
    let (row, granted, document) = driving(&previews, &pages, "/");
    match act(&previews, &granted, document, Message::Capture) {
        Reply::Picture { observer, path } => {
            assert_eq!(observer, Observer::Page);
            let bytes = std::fs::read(&path).unwrap();
            assert_eq!(&bytes[..8], b"\x89PNG\r\n\x1a\n", "{path} is not a PNG");
            let mode = std::fs::metadata(&path).unwrap().permissions().mode() & 0o777;
            assert_eq!(mode, 0o600, "{path}");
            let _ = std::fs::remove_file(&path);
        }
        other => panic!("{other:?}"),
    }
    close(&row);
    close(&granted);
}

#[test]
fn a_hostile_page_receives_nothing_from_the_control_channel() {
    let _one = alone();
    let pages = Pages::serve();
    let previews = previews();
    let (row, granted, document) = driving(&previews, &pages, "/hostile");
    // Driven as an agent would drive it, while it looks for a way in.
    for message in [
        Message::Console,
        Message::Network,
        Message::WaitForText {
            text: "nothing".into(),
            seconds: 1,
        },
        Message::Click {
            target: "body".into(),
        },
    ] {
        let _ = act(&previews, &granted, document, message);
    }
    std::thread::sleep(Duration::from_secs(2));
    let asked = pages.asked.lock().unwrap().clone();
    assert!(
        !asked.iter().any(|l| l.contains("/reached")),
        "the page reached something: {asked:?}"
    );
    close(&row);
    close(&granted);
}

#[test]
fn a_click_on_a_covered_element_is_refused_and_nothing_is_pressed() {
    let _one = alone();
    let pages = Pages::serve();
    let previews = previews();
    let (row, granted, document) = driving(&previews, &pages, "/covered");
    let click = Message::Click {
        target: "#b".into(),
    };
    match act(&previews, &granted, document, click) {
        Reply::Refused { reason } => assert!(reason.contains("covered"), "{reason}"),
        other => panic!("{other:?}"),
    }
    std::thread::sleep(Duration::from_secs(1));
    assert!(!pages.was_asked("/clicked"));
    close(&row);
    close(&granted);
}

#[test]
fn a_read_that_outlives_its_document_is_refused_as_stale() {
    let _one = alone();
    let pages = Pages::serve();
    let previews = previews();
    let (row, granted, document) = driving(&previews, &pages, "/moving");
    assert!(
        !pages.was_asked("/saved"),
        "the page left before the wait began"
    );
    let wait = Message::WaitForText {
        text: "Never".into(),
        seconds: 10,
    };
    let started = Instant::now();
    match act(&previews, &granted, document, wait) {
        Reply::Refused { reason } => assert!(reason.contains("stale"), "{reason}"),
        other => panic!("{other:?}"),
    }
    // Answered when the page left, not when the wait or Tervin gave up.
    assert!(started.elapsed() < Duration::from_secs(8));
    close(&row);
    close(&granted);
}

#[test]
fn two_previews_do_not_number_their_documents_alike() {
    let _one = alone();
    let pages = Pages::serve();
    let previews = previews();
    let (row, granted, first) = driving(&previews, &pages, "/");
    let other = previews
        .open_with(&pages.at("/"), Stdio::null())
        .expect("the preview opened");
    let second_grant = previews.grant_session(other.id, "b2", CODEX).unwrap();
    let session = second_grant.driving.as_ref().unwrap().session;
    let mut second = None;
    wait_for("the second window's first document", 60, || {
        second = previews
            .act_in(second_grant.id, Some(session), None, Message::Network)
            .ok()
            .filter(|a| matches!(&a.reply, Reply::PageRows { rows, .. } if rows.iter().any(|r| r.starts_with("navigation"))))
            .and_then(|a| a.document);
        second.is_some()
    });
    // A count from zero would coincide across windows that each loaded one page.
    assert_ne!(Some(first), second);
    assert!(first > 1000 && second.unwrap() > 1000, "{first} {second:?}");
    for r in [row, granted, other, second_grant] {
        close(&r);
    }
}

#[test]
fn a_click_past_its_deadline_is_not_pressed() {
    let _one = alone();
    let pages = Pages::serve();
    let previews = previews();
    let (row, granted, document) = driving(&previews, &pages, "/");
    // Tervin stops waiting at once, so the click's deadline has passed before it can land.
    previews.wait_at_most(Duration::ZERO);
    let click = Message::Click {
        target: "#b".into(),
    };
    let reply = act(&previews, &granted, document, click);
    assert_eq!(reply, Reply::TimedOut);
    std::thread::sleep(Duration::from_secs(2));
    close(&row);
    close(&granted);
    let asked = pages.asked.lock().unwrap().clone();
    assert!(
        !pages.was_asked("/clicked"),
        "pressed after Tervin gave up: {reply:?} {asked:?}"
    );
}

#[test]
fn a_capture_past_its_deadline_writes_no_picture() {
    let _one = alone();
    let pages = Pages::serve();
    let previews = previews();
    let (row, granted, document) = driving(&previews, &pages, "/");
    let captures = || {
        std::fs::read_dir(std::env::temp_dir())
            .unwrap()
            .filter_map(Result::ok)
            .filter(|e| {
                e.file_name()
                    .to_string_lossy()
                    .starts_with("tervin-capture-")
            })
            .count()
    };
    let before = captures();
    previews.wait_at_most(Duration::ZERO);
    assert_eq!(
        act(&previews, &granted, document, Message::Capture),
        Reply::TimedOut
    );
    std::thread::sleep(Duration::from_secs(2));
    close(&row);
    close(&granted);
    assert_eq!(
        captures(),
        before,
        "a picture was written after Tervin gave up"
    );
}

/// Spec 034 US3: what the person attaches is read from a preview nobody drives, and a
/// screenshot comes back as bytes, with no file written for it.
#[test]
fn a_read_the_person_attaches_reaches_a_preview_nobody_drives_and_writes_no_file() {
    use base64::Engine as _;
    let _one = alone();
    let pages = Pages::serve();
    let previews = previews();
    let row = opened(&previews, &pages, Stdio::null());
    // Asked for is not yet shown: until the page replaces the empty document the window opens
    // with, a read is about that one, and the next is about another.
    wait_for("the page to be shown", 30, || {
        matches!(
            previews.read(row.id, Message::Snapshot).map(|read| read.reply),
            Ok(Reply::PageText { untrusted_page_text, .. }) if untrusted_page_text.contains("Press")
        )
    });
    let pictures = |dir: &Path| {
        std::fs::read_dir(dir)
            .map(|entries| {
                entries
                    .flatten()
                    .filter(|e| {
                        e.file_name()
                            .to_string_lossy()
                            .starts_with("tervin-capture-")
                    })
                    .count()
            })
            .unwrap_or(0)
    };
    let before = pictures(&std::env::temp_dir());
    let shot = previews
        .read(row.id, Message::Screenshot)
        .expect("the preview answered");
    match shot.reply {
        Reply::Png {
            observer,
            png_base64,
        } => {
            assert_eq!(observer, Observer::Page);
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(png_base64)
                .unwrap();
            assert_eq!(&bytes[..8], b"\x89PNG\r\n\x1a\n");
        }
        other => panic!("{other:?}"),
    }
    assert_eq!(
        pictures(&std::env::temp_dir()),
        before,
        "a picture was written"
    );
    match previews.read(row.id, Message::Snapshot).unwrap().reply {
        Reply::PageText {
            observer,
            untrusted_page_text,
            ..
        } => {
            assert_eq!(observer, Observer::Page);
            assert!(
                untrusted_page_text.contains("Press"),
                "{untrusted_page_text}"
            );
        }
        other => panic!("{other:?}"),
    }
    let now = previews.read(row.id, Message::Document).unwrap();
    assert_eq!(now.document, shot.document);
    match now.reply {
        Reply::Shown { address } => assert_eq!(address, pages.at("/")),
        other => panic!("{other:?}"),
    }
    // Only a read goes outside a session; a press does not.
    assert!(previews
        .read(
            row.id,
            Message::Click {
                target: "#b".into()
            }
        )
        .is_err());
    std::thread::sleep(Duration::from_secs(1));
    assert!(!pages.was_asked("/clicked"));
    close(&row);
}
