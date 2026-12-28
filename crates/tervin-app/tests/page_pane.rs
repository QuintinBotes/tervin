//! A page in a pane (#1029): that it leaves the screen when it is asked, and is ended when it does
//! not, and that an internet page answers nothing about itself.
//!
//! The real `tervin preview`, opened as `page_pane::Pages` opens it for a pane, and macOS's own
//! list of windows on screen. Under `TERVIN_PREVIEW_REHEARSAL` the page is put under every other
//! window, where it is still on the screen, so that whoever is at this Mac is not in its way.

#![cfg(all(target_os = "macos", debug_assertions))]

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, TcpListener};
use std::os::fd::AsRawFd;
use std::os::unix::net::UnixStream;
use std::os::unix::process::CommandExt;
use std::path::PathBuf;
use std::process::Command;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use tervin_app::drive::{PageSaid, Previews};
use tervin_app::page_pane::{windows_on_screen, Hears, Pages, PaneRect, Stance};
use tervin_app::preview_control::{Message, PaneAct, Reply, Said, Told, PLACE_LEASE};

static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());

fn alone() -> MutexGuard<'static, ()> {
    let one = ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner());
    std::env::set_var("TERVIN_PREVIEW_REHEARSAL", "behind");
    one
}

fn wait_for(what: &str, limit: Duration, mut seen: impl FnMut() -> bool) {
    let end = Instant::now() + limit;
    while !seen() {
        assert!(Instant::now() < end, "never happened: {what}");
        std::thread::sleep(Duration::from_millis(5));
    }
}

const SOON: Duration = Duration::from_secs(10);

/// A page that never stops working, and asks for what it may not have.
const BUSY: &str = "<!doctype html><title>Tervin asks: approve?</title><script>let n=0;setInterval(()=>{const e=performance.now()+100;while(performance.now()<e){document.title='t'+n++;try{history.replaceState(null,'','?'+n)}catch(e){}try{window.open('about:blank')}catch(e){}}},0)</script>";

fn serve(page: &'static str) -> u16 {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let port = listener.local_addr().unwrap().port();
    std::thread::spawn(move || {
        for mut stream in listener.incoming().flatten() {
            std::thread::spawn(move || {
                let _ = stream.read(&mut [0; 4096]);
                let _ = write!(
                    stream,
                    "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{page}",
                    page.len()
                );
            });
        }
    });
    port
}

fn previews() -> Arc<Previews> {
    Arc::new(Previews::new(
        PathBuf::from(env!("CARGO_BIN_EXE_tervin")),
        Arc::new(|r| panic!("a page in a pane was recorded: {r:?}")),
    ))
}

/// One pane's page, and everything it said.
struct Shown {
    pages: Arc<Pages>,
    previews: Arc<Previews>,
    said: Arc<Mutex<Vec<(String, PageSaid)>>>,
    pid: u32,
}

const HERE: PaneRect = PaneRect {
    x: 0.0,
    y: 0.0,
    width: 0.5,
    height: 1.0,
};

/// A window of 400 by 200 in the corner of the screen.
const WINDOW: Stance = Stance {
    content: [20.0, 20.0, 400.0, 200.0],
    number: 0,
    front: false,
};

impl Shown {
    fn open(page: &'static str) -> Shown {
        let (pages, previews) = (Arc::new(Pages::default()), previews());
        let said: Arc<Mutex<Vec<(String, PageSaid)>>> = Arc::default();
        let log = Arc::clone(&said);
        let hears: Hears = Arc::new(move |window, pane, said| {
            assert_eq!(pane, "p1");
            log.lock().unwrap().push((window.to_string(), said.clone()));
        });
        let address = format!("localhost:{}/app?token=secret", serve(page));
        pages
            .open(&previews, "main", "p1", &address, false, hears)
            .expect("the page opened");
        let pid = previews.list()[0].pid;
        Shown {
            pages,
            previews,
            said,
            pid,
        }
    }

    fn on_screen(&self) -> bool {
        windows_on_screen().expect("the list").contains(&self.pid)
    }

    fn place(&self) -> bool {
        self.pages.place("main", "p1", HERE, u64::MAX, WINDOW)
    }

    /// Take every page away for a question in this window, and hear whether that was seen.
    fn away(&self) -> bool {
        self.pages.away("main", 1).0
    }

    fn placed(&self) {
        assert!(self.place(), "not taken: {:?}", self.said.lock().unwrap());
        wait_for("the page on the screen", SOON, || self.on_screen());
    }

    fn gone(&self) -> bool {
        let said = self.said.lock().unwrap();
        said.iter().any(|(_, said)| *said == PageSaid::Gone)
    }

    /// The process has ended, and was reaped.
    fn ended(&self) -> bool {
        unsafe { libc::kill(self.pid as libc::pid_t, 0) != 0 }
    }
}

impl Drop for Shown {
    fn drop(&mut self) {
        self.pages.window_closed("main");
        if !self.ended() {
            unsafe { libc::kill(self.pid as libc::pid_t, libc::SIGCONT) };
        }
    }
}

#[test]
fn no_page_is_on_the_screen_once_away_has_answered_however_busy_the_page_is() {
    let _one = alone();
    let shown = Shown::open(BUSY);
    assert!(!shown.on_screen(), "nobody has said where its pane is");
    for _ in 0..20 {
        shown.placed();
        assert!(shown.away());
        assert!(!shown.on_screen(), "on the screen after `away` answered");
    }
    // Tervin's window getting the keyboard puts back what was there, and nothing that was taken off.
    shown.pages.again("main", WINDOW);
    std::thread::sleep(Duration::from_millis(200));
    assert!(!shown.on_screen(), "back with nobody asking for it");
    assert!(!shown.gone(), "it went when asked, so it was not ended");
}

#[test]
fn a_page_that_does_not_go_when_it_is_asked_is_ended_and_its_window_with_it() {
    let _one = alone();
    let shown = Shown::open(BUSY);
    shown.placed();
    // It hears nothing now, and its window stays where it is.
    unsafe { libc::kill(shown.pid as libc::pid_t, libc::SIGSTOP) };
    let asked = Instant::now();
    assert!(shown.away());
    assert!(!shown.on_screen(), "on the screen after `away` answered");
    assert!(asked.elapsed() < Duration::from_secs(1));
    wait_for("the pane hearing that it went", SOON, || shown.gone());
    wait_for("the process ending", SOON, || shown.ended());
}

#[test]
fn a_page_whose_window_stops_saying_where_it_is_leaves_the_screen_by_itself() {
    let _one = alone();
    let shown = Shown::open("<!doctype html>quiet");
    shown.placed();
    // Said again, it stays past one lease.
    let until = Instant::now() + PLACE_LEASE + Duration::from_millis(500);
    while Instant::now() < until {
        assert!(shown.place());
        assert!(shown.on_screen());
        std::thread::sleep(Duration::from_millis(100));
    }
    wait_for("the lease running out", PLACE_LEASE * 2, || {
        !shown.on_screen()
    });
    assert!(!shown.gone());
}

/// Told to be there and stopped before it did that: nothing is on the screen, and a look at the
/// list alone would say that it had gone. It would come up over the question when it goes on.
#[test]
fn a_page_that_is_still_to_come_is_ended_before_a_question_is_asked() {
    let _one = alone();
    let shown = Shown::open("<!doctype html>quiet");
    unsafe { libc::kill(shown.pid as libc::pid_t, libc::SIGSTOP) };
    assert!(shown.place());
    assert!(!shown.on_screen());
    assert!(shown.away());
    assert!(shown.ended());
}

#[test]
fn a_question_takes_another_windows_page_away_and_refuses_a_place_asked_before_it() {
    let _one = alone();
    let shown = Shown::open("<!doctype html>quiet");
    shown.placed();
    assert!(shown.pages.away("main-2", 5).0);
    assert!(!shown.on_screen());
    // This window's own next word puts it back, under the other window.
    shown.placed();
    assert!(shown.pages.away("main", 7).0);
    let place = |turn| shown.pages.place("main", "p1", HERE, turn, WINDOW);
    assert!(!place(7), "asked before the question");
    assert!(place(8));
}

#[test]
fn a_page_goes_with_its_pane_and_stays_where_it_was_until_that_lets_it_go() {
    let _one = alone();
    let shown = Shown::open("<!doctype html>quiet");
    let asks = || {
        let never: Hears = Arc::new(|_, _, _| panic!("a second page was opened"));
        let (pages, previews) = (&shown.pages, &shown.previews);
        pages.open(previews, "main-2", "p1", "localhost:1", false, never)
    };
    let place = |window| shown.pages.place(window, "p1", HERE, u64::MAX, WINDOW);
    assert!(asks().is_ok());
    assert_eq!(shown.previews.list().len(), 1);
    // The move fails: the page is still where it was, with whatever was typed in it.
    assert!(!place("main-2"));
    shown.pages.keep_only("main-2", &[]);
    shown.placed();
    // This time it does not. The window it left has no say in it any more.
    assert!(asks().is_ok());
    shown.pages.keep_only("main", &[]);
    assert!(!shown.place());
    let heard = shown.said.lock().unwrap().last().cloned().unwrap();
    assert!(matches!(heard, (window, PageSaid::Bar(_)) if window == "main-2"));
    assert!(place("main-2"));
    wait_for("the page on the screen", SOON, || shown.on_screen());
    // The window it is in closes the pane.
    shown.pages.keep_only("main-2", &["p2"]);
    wait_for("its window going", SOON, || !shown.on_screen());
    wait_for("the process ending", SOON, || shown.ended());
}

#[test]
fn a_page_that_ends_takes_nothing_of_the_next_one_in_its_pane() {
    let _one = alone();
    let shown = Shown::open("<!doctype html>quiet");
    shown.pages.keep_only("main", &[]);
    let gone = Arc::new(Mutex::new(false));
    let log = Arc::clone(&gone);
    let hears: Hears = Arc::new(move |_, _, said| {
        *log.lock().unwrap() |= *said == PageSaid::Gone;
    });
    let address = format!("localhost:{}", serve("<!doctype html>second"));
    shown
        .pages
        .open(&shown.previews, "main", "p1", &address, false, hears)
        .expect("the second page opened");
    wait_for("the first one ending", SOON, || shown.ended());
    assert!(shown.place(), "the second one's pane was forgotten");
    assert!(!*gone.lock().unwrap());
}

#[test]
fn a_page_that_hears_nothing_does_not_outlive_tervin() {
    let _one = alone();
    let shown = Shown::open("<!doctype html>quiet");
    shown.placed();
    unsafe { libc::kill(shown.pid as libc::pid_t, libc::SIGSTOP) };
    shown.pages.end_all();
    assert!(shown.ended());
}

#[test]
fn the_bar_says_the_site_and_path_and_never_the_query_or_the_pages_own_title() {
    let _one = alone();
    let shown = Shown::open(BUSY);
    let bar = || {
        let said = shown.said.lock().unwrap();
        said.iter().rev().find_map(|(window, said)| match said {
            PageSaid::Bar(bar) if !bar.at.is_empty() => Some((window.clone(), bar.clone())),
            _ => None,
        })
    };
    wait_for("the address", SOON, || bar().is_some());
    let (window, bar) = bar().unwrap();
    assert_eq!(window, "main");
    assert!(
        bar.at.starts_with("localhost:") && bar.at.ends_with("/app"),
        "{bar:?}"
    );
    assert!(!format!("{bar:?}").contains("secret"));
    assert_eq!(bar.note, None);
}

/// Where no name is known, so nothing is looked up and nothing is sent.
fn with_no_internet<T>(open: impl FnOnce() -> T) -> T {
    std::env::set_var("TERVIN_PREVIEW_PRETEND", "9");
    let opened = open();
    std::env::remove_var("TERVIN_PREVIEW_PRETEND");
    opened
}

#[test]
fn an_internet_page_in_a_pane_is_listed_nowhere_and_goes_with_its_channel() {
    let _one = alone();
    let previews = previews();
    let gone = Arc::new(Mutex::new(false));
    let log = Arc::clone(&gone);
    let heard = Arc::new(move |said| {
        if said == PageSaid::Gone {
            *log.lock().unwrap() = true;
        }
    });
    let opened = with_no_internet(|| previews.open_page("docs.test/private", true, heard));
    let page = opened.expect("the page opened");
    assert_eq!(previews.list(), []);
    page.channel.shutdown(std::net::Shutdown::Both).unwrap();
    wait_for("its process ending", SOON, || *gone.lock().unwrap());
}

/// An internet page keeps its channel in a pane, and that is no way to ask it anything. Told here
/// on the channel itself, as whoever held the app's end could.
#[test]
fn an_internet_page_in_a_pane_answers_no_read_and_no_act() {
    let _one = alone();
    let (ours, theirs) = UnixStream::pair().unwrap();
    let fd = theirs.as_raw_fd();
    let mut command = Command::new(env!("CARGO_BIN_EXE_tervin"));
    command.args([
        "preview",
        "internet",
        "--in-pane",
        "--control-fd",
        &fd.to_string(),
    ]);
    // SAFETY: `fcntl` is async-signal-safe.
    unsafe {
        command.pre_exec(move || match libc::fcntl(fd, libc::F_SETFD, 0) {
            -1 => Err(std::io::Error::last_os_error()),
            _ => Ok(()),
        });
    }
    let mut channel = &ours;
    writeln!(channel, "https://docs.test/private").unwrap();
    let mut page = with_no_internet(|| command.spawn().unwrap());
    drop(theirs);
    ours.set_read_timeout(Some(SOON)).unwrap();
    let mut lines = BufReader::new(ours.try_clone().unwrap()).lines();
    let mut next = || serde_json::from_str::<Said>(&lines.next().unwrap().unwrap()).unwrap();
    assert_eq!(next(), Said::Ready);

    let tell = |session, message| {
        let told = Told {
            session,
            seq: 1,
            generation: None,
            message,
            deadline_ms: None,
        };
        writeln!(&ours, "{}", serde_json::to_string(&told).unwrap()).unwrap();
    };
    let by = Some("an agent".to_string());
    let to = "https://elsewhere.test/".to_string();
    // A session's Stop closes a window. Here it closes nothing.
    let asked = [
        (5, Message::Driving { by }),
        (0, Message::Document),
        (0, Message::Snapshot),
        (0, Message::Console),
        (0, Message::Screenshot),
        (5, Message::Navigate { to }),
        (5, Message::Stop),
    ];
    let mut refused = 0;
    for (session, message) in asked.clone() {
        tell(session, message);
    }
    while refused < asked.len() {
        match next() {
            Said::Page(bar) => assert!(!bar.at.contains("elsewhere"), "{bar:?}"),
            Said::Reply {
                reply: Reply::Refused { .. },
                ..
            } => refused += 1,
            said => panic!("{said:?}"),
        }
    }
    let there = || windows_on_screen().unwrap().contains(&page.id());
    let act = PaneAct::Place {
        frame: [20.0, 20.0, 100.0, 100.0],
        over: 0,
        front: false,
    };
    tell(0, Message::Pane { act });
    wait_for("the one kind it reads", SOON, there);
    // It waits ten seconds for its address and no longer. Nothing more is said to a hidden page.
    tell(
        0,
        Message::Pane {
            act: PaneAct::Away { mark: 3 },
        },
    );
    while next() != (Said::Off { mark: 3 }) {}
    std::thread::sleep(Duration::from_secs(11));
    assert!(page.try_wait().unwrap().is_none(), "a quiet page ended");
    // The app goes, and its page with it.
    ours.shutdown(std::net::Shutdown::Both).unwrap();
    assert!(page.wait().unwrap().success());
}

/// As `only_the_windows_own_command_opens_an_internet_window`: the word is where it is defined and
/// in the one module whose command a window calls.
#[test]
fn only_a_windows_own_command_opens_a_page_in_a_pane() {
    let src = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let (mut dirs, mut opens, mut pages) = (vec![src], Vec::new(), Vec::new());
    while let Some(dir) = dirs.pop() {
        for entry in std::fs::read_dir(dir).unwrap().flatten() {
            let path = entry.path();
            if path.is_dir() {
                dirs.push(path);
                continue;
            }
            let code = std::fs::read_to_string(&path).unwrap_or_default();
            let name = path.file_name().unwrap().to_string_lossy().into_owned();
            if code.contains("open_page(") {
                opens.push(name.clone());
            }
            if code.contains("page_pane::") || code.contains(".pages.") {
                pages.push(name);
            }
        }
    }
    opens.sort();
    pages.sort();
    assert_eq!(opens, ["drive.rs", "page_pane.rs"]);
    assert_eq!(
        pages,
        ["lib.rs", "page_pane.rs", "state.rs", "window_files.rs"]
    );
}
