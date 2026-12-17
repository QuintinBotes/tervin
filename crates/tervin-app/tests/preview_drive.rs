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
use tervin_app::preview_control::{Message, Reply};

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
const FORM: &str = r#"<!doctype html><form><input id="pw" type="password"><input id="otp" autocomplete="one-time-code"><input id="turns" type="text" onfocus="this.type='password'"><input id="name" type="text"></form>"#;
/// "Saved", two seconds after the page loads.
const SAVED: &str = r#"<!doctype html><p id="out"></p><script>setTimeout(() => out.textContent = "Saved", 2000)</script>"#;
/// A page that looks for any way to the channel and reports what it reached.
const HOSTILE: &str = r#"<!doctype html><script>
const tell = (what) => fetch('/reached?' + encodeURIComponent(what)).catch(() => {});
for (const name of Object.getOwnPropertyNames(window)) {
  if (/ipc|tauri|webkit|tervin|control|channel/i.test(name)) tell('global:' + name);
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
            "/hostile" => HOSTILE,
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

fn previews() -> Previews {
    Previews::new(
        PathBuf::from(env!("CARGO_BIN_EXE_tervin")),
        Arc::new(|_: &Record| Ok(())),
    )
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
            for word in ["drive::", "Previews", "grant_session", "preview_control"] {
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
    for word in ["drive", "grant", "browser"] {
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
    let previews = previews();
    let row = opened(&previews, &pages, Stdio::null());
    let log = tempfile::NamedTempFile::new().unwrap();
    // Every preview the app opened hears it go by the same route; this one's stderr is kept
    // here, where the test can read what it says.
    let watched = previews
        .open_with(&row.opened, Stdio::from(log.reopen().unwrap()))
        .unwrap();
    let granted = previews.grant_session(row.id, "a1", CLAUDE).unwrap();
    // The app's end of every channel closes with it, as when its process ends.
    drop(previews);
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
