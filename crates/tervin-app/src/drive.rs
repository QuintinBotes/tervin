//! The previews the main app opened, and which Thread, if any, the person let drive each.
//!
//! Spec 044 US1 and the security design's D4, D8, D9 and D10. A preview the person opens from
//! the window is this app's child, started with one end of a socket pair it inherits by
//! number: the channel has no path and no port, so no other process can find it, and a
//! preview typed at a prompt has none and is not listed here. A session is granted only by
//! [`Previews::grant_session`], which only the `drive_grant` command calls: no `ctl` verb, MCP
//! tool or other command starts or extends one. It starts in a window opened for it, never
//! one the person has used, so the agent starts as an anonymous visitor (D4).
//!
//! Sessions live in memory and end with the app. Nothing queues across an end: a message
//! is written only while its session stands, and the preview drops one from an older
//! session by its number. Every grant and every end is recorded (D10); a grant that cannot
//! be recorded does not happen, and an end happens whether or not it can be.

use std::collections::{BTreeMap, HashMap};
use std::io::{BufRead, BufReader, Write};
use std::os::fd::AsRawFd;
use std::os::unix::net::UnixStream;
use std::os::unix::process::CommandExt;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::{mpsc, Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde::Serialize;

use crate::preview_control::{Message, PageBar, Reply, Said, Told, ATTACHED, LONGEST_WAIT};

/// Four previews at once. Each is a process of its own with WebKit's page, network and GPU
/// processes behind it: for a one-line page on macOS 27.2.1 (2026-12-16) the preview held
/// about 100 MB in a debug build and the three WebKit processes about 57 MB more, so four are
/// over 600 MB before any page is heavy. Four windows is also as many as a person can keep an
/// eye on beside the work (034 FR-009, D9).
pub const MOST_PREVIEWS: usize = 4;

/// A session nobody has used for this long is over: an agent that comes back half an hour
/// later is asked again, not let in on a grant the person may have forgotten (D9).
pub const IDLE_END: Duration = Duration::from_secs(30 * 60);

/// A session ends at this many actions, so a loop that has lost its way stops on its own
/// and the person is asked again (D9).
pub const MOST_ACTIONS: u32 = 500;

/// How long an action waits for the preview's answer: the longest `wait-for-text`, and a
/// little for the page to be asked.
const ANSWER_WAIT: Duration = Duration::from_secs(LONGEST_WAIT.as_secs() + 5);

/// How long a preview may take to say it opened: WebKit compiles the window's rules first,
/// which `preview_window.rs` allows ten seconds.
const READY_WAIT: Duration = Duration::from_secs(30);

/// The same for the window that keeps sign-ins (#1038), which waits for a person first: Touch ID,
/// and the Keychain's question after a rebuild. One that ends is heard at once all the same.
const PERSON_WAIT: Duration = Duration::from_secs(5 * 60);

/// Why sessions ended, kept for the next action on each preview to be told. The newest
/// this many, so a long day of previews does not grow it without end.
const ENDS_KEPT: usize = 64;

/// Where a Thread Tervin launched finds its token, which `tervin ctl browser-act` reads from its
/// own environment and never from its arguments (D8).
pub const TOKEN_VAR: &str = "TERVIN_DRIVE_TOKEN";

/// Each launched Thread's token, by Thread. In memory only, so a restart makes new ones. Each
/// launch replaces its Thread's token, so a program left from an earlier launch holds nothing;
/// and `browser-act` asks whether the Thread is running before it acts.
static TOKENS: Mutex<BTreeMap<String, String>> = Mutex::new(BTreeMap::new());

/// The token handed to `thread_id` at launch: 256 random bits, made once per Thread. `None`
/// when the system gives no randomness, and the Thread then has no way to drive.
pub fn token_for(thread_id: &str) -> Option<String> {
    let mut tokens = TOKENS.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(token) = tokens.get(thread_id) {
        return Some(token.clone());
    }
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).ok()?;
    let token: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
    tokens.insert(thread_id.to_string(), token.clone());
    Some(token)
}

/// A new token for `thread_id`, replacing the one an earlier launch of it was handed.
pub fn issue(thread_id: &str) -> Option<String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).ok()?;
    let token: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
    TOKENS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(thread_id.to_string(), token.clone());
    Some(token)
}

/// The token `thread_id` was launched with, by this Tervin: never a new one, which its agent would
/// not hold.
pub fn token_held(thread_id: &str) -> Option<String> {
    let tokens = TOKENS.lock().unwrap_or_else(|e| e.into_inner());
    tokens.get(thread_id).cloned()
}

/// What a Thread Tervin launches is started with, so its agent can find `tervin ctl` and hold
/// its token: the binary, as a pane is given it, and the token. Nothing when no token could be
/// made; the Thread then cannot drive, and says why when it tries.
pub fn thread_env(thread_id: &str) -> Vec<(String, String)> {
    let Some(token) = issue(thread_id) else {
        return Vec::new();
    };
    let mut env = vec![(TOKEN_VAR.to_string(), token)];
    if let Ok(exe) = std::env::current_exe() {
        env.push((
            crate::ctl::discovery::BIN_VAR.to_string(),
            exe.display().to_string(),
        ));
    }
    env
}

/// Which Thread was handed `token`. Held, not proven: anything that reads the Thread's
/// environment holds it too (D8).
pub fn thread_holding(token: &str) -> Option<String> {
    TOKENS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .iter()
        .find(|(_, held)| held.as_str() == token)
        .map(|(thread, _)| thread.clone())
}

/// The session a Thread holds now, as `browser-act` needs it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Driven {
    pub preview: u64,
    pub session: u64,
    /// Scheme, host and port, all an audit row keeps of an address (D10).
    pub address: String,
    pub name: String,
}

/// What a preview answered, and the document it was showing then.
#[derive(Clone, Debug, PartialEq)]
pub struct Answered {
    pub reply: Reply,
    pub document: Option<u64>,
}

/// One preview, as the window lists it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct PreviewRow {
    pub id: u64,
    /// Scheme, host and port: the site, which is all an audit row keeps of it (D10).
    pub address: String,
    /// The whole address it was opened on, for the person to tell two windows apart.
    pub opened: String,
    pub driving: Option<Driver>,
    /// How the last action of the session now driving it ended: dispatched, refused or timed
    /// out, in Tervin's words, for the window to draw.
    pub last: Option<String>,
    /// The preview's process, for the tests that close it as a person would.
    #[serde(skip)]
    pub pid: u32,
}

/// Who a session was granted to.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Driver {
    pub thread_id: String,
    /// Tervin's own words for the Thread, the ones the preview's bar shows.
    pub name: String,
    pub session: u64,
}

/// What is written to the audit for a session: its grant, and its end with why.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Record {
    Granted {
        driver: Driver,
        address: String,
    },
    Ended {
        driver: Driver,
        address: String,
        why: String,
    },
    /// An action Tervin had reported as timed out, which the preview then said it did.
    Late {
        driver: Driver,
        address: String,
        /// The act's word, such as `click`; never its target or text (D10).
        action: String,
        outcome: String,
    },
}

/// Writes a [`Record`]; an `Err` says why it could not be.
pub type Recorder = Arc<dyn Fn(&Record) -> Result<(), String> + Send + Sync>;

/// The audit pair for a record, as `ctl::audit_pair` writes one: the person's request, then
/// Tervin's decision. The address is the site only (D10).
pub fn audit(store: &block_engine::Store, record: &Record) -> Result<(), String> {
    let (driver, action, decision, detail) = match record {
        Record::Granted { driver, address } => (
            driver,
            format!("browser grant {address} to {}", driver.name),
            "allow",
            "granted in the main window".to_string(),
        ),
        Record::Ended {
            driver,
            address,
            why,
        } => (
            driver,
            format!("browser end {address} driven by {}", driver.name),
            "end",
            format!("ended by {why}"),
        ),
        Record::Late {
            driver,
            address,
            action,
            outcome,
        } => (
            driver,
            format!(
                "browser-act {action} at {address} driven by {}",
                driver.name
            ),
            "late",
            format!(
                "Tervin had reported this action timed out, but the preview then said: {outcome}"
            ),
        ),
    };
    let thread = tervin_core::ThreadId::from_external(driver.thread_id.clone());
    store
        .append_audit(
            Some(&thread),
            "user",
            &action,
            "requested",
            None,
            Some("tervin"),
            None,
            None,
            None,
        )
        .and_then(|_| {
            store.append_audit(
                Some(&thread),
                "user",
                &action,
                "decided",
                Some(decision),
                Some("tervin"),
                None,
                None,
                Some(&detail),
            )
        })
        .map(|_| ())
        .map_err(|e| e.to_string())
}

struct Session {
    driver: Driver,
    last: Instant,
    actions: u32,
}

/// An answer from the preview, which message it answers, and the document then shown.
type Answer = (u64, Reply, Option<u64>);

struct Open {
    address: String,
    opened: String,
    pid: u32,
    channel: UnixStream,
    session: Option<Session>,
    last: Option<String>,
    sent: u64,
    /// What the preview said back, taken by one action at a time.
    said: Arc<Mutex<mpsc::Receiver<Answer>>>,
    /// Actions sent and not yet answered, by number: an answer nobody takes now (its asker
    /// gave up, or its session ended) that says it was done is recorded, not dropped.
    in_flight: HashMap<u64, InFlight>,
}

struct InFlight {
    driver: Driver,
    action: &'static str,
    /// The asker stopped waiting: it was told this timed out.
    gave_up: bool,
}

/// The act's word for the record (D10: nothing it carried).
fn act_word(message: &Message) -> &'static str {
    match message {
        Message::Navigate { .. } => "navigate",
        Message::Click { .. } => "click",
        Message::Type { .. } => "type",
        Message::WaitForText { .. } => "wait-for-text",
        Message::Console => "console",
        Message::Network => "network",
        Message::Capture => "capture",
        Message::Screenshot => "screenshot",
        Message::Snapshot => "snapshot",
        Message::Document => "document",
        Message::Stop => "stop",
        Message::Driving { .. } => "driving",
        Message::Pane { .. } => "pane",
    }
}

#[derive(Default)]
struct Shared {
    /// How many times Tervin has ended sessions for a project switch or a Thread's relaunch:
    /// a grant begun before one is not taken after it (D8, D9).
    ends: u64,
    next_preview: u64,
    next_session: u64,
    /// Previews started and not yet heard from, counted against [`MOST_PREVIEWS`].
    starting: usize,
    /// Internet windows open now, counted against the same four and known by nothing else
    /// (#940): what is not listed cannot be read, driven or granted.
    internet: usize,
    open: BTreeMap<u64, Open>,
    /// Why each preview's last session ended, so the next action is told who ended it.
    ended: BTreeMap<u64, String>,
}

impl Shared {
    /// End the session on `preview`, if one stands, and say what to record.
    fn end(&mut self, preview: u64, why: &str) -> Option<Record> {
        let open = self.open.get_mut(&preview)?;
        let session = open.session.take()?;
        open.last = None;
        let record = Record::Ended {
            driver: session.driver,
            address: open.address.clone(),
            why: why.to_string(),
        };
        self.ended.insert(preview, why.to_string());
        while self.ended.len() > ENDS_KEPT {
            self.ended.pop_first();
        }
        Some(record)
    }
}

/// The window that keeps sign-ins (#1038). In no list, and in [`Shared::internet`]'s count.
#[derive(Default)]
enum Profile {
    #[default]
    Closed,
    /// Started, and waiting for the person or for WebKit.
    Opening,
    Open {
        child: Child,
        /// The window lives as long as this end does. Nothing is written to it.
        channel: UnixStream,
        /// For Settings, which is the person's alone. Here and nowhere else. `None` until the
        /// window has first said.
        sites: Option<Vec<String>>,
    },
}

/// What the window that keeps sign-ins says that Tervin has to act on.
pub enum ProfileSaid {
    /// The person pressed Forget everything in it.
    ForgetAll,
    /// It closed, and what was new in it is not kept, for this reason.
    NotKept(String),
}

/// Called on a thread of its own, because an answer may end the window and wait for that.
pub type ProfileHeard = Arc<dyn Fn(ProfileSaid) + Send + Sync>;

/// Every preview this app opened and has not seen close.
pub struct Previews {
    exe: PathBuf,
    shared: Arc<Mutex<Shared>>,
    profile: Arc<Mutex<Profile>>,
    /// The recorder the app gave, then each watcher, for every record.
    record: Recorder,
    watchers: Arc<Mutex<Vec<Recorder>>>,
    /// How long an action's answer is waited for, in milliseconds.
    answer_wait_ms: std::sync::atomic::AtomicU64,
}

fn lock(shared: &Mutex<Shared>) -> MutexGuard<'_, Shared> {
    shared.lock().unwrap_or_else(|e| e.into_inner())
}

fn slot(profile: &Mutex<Profile>) -> MutexGuard<'_, Profile> {
    profile.lock().unwrap_or_else(|e| e.into_inner())
}

fn send(channel: &mut UnixStream, told: &Told) -> std::io::Result<()> {
    let mut line = serde_json::to_vec(told).map_err(std::io::Error::other)?;
    line.push(b'\n');
    channel.write_all(&line)
}

/// Write an end; it has happened whether or not it can be written, so a failure is said.
fn note(record: &Recorder, ended: Option<Record>) {
    if let Some(ended) = ended {
        if let Err(e) = record(&ended) {
            eprintln!("tervin: the end of a browser session could not be recorded: {e}");
        }
    }
}

/// What a page in a pane says about itself (#1029), for the window its pane is in and nobody else.
#[derive(Clone, Debug, PartialEq)]
pub enum PageSaid {
    Bar(PageBar),
    /// The person gave the keyboard back from inside the page, or closed the pane from there.
    Left {
        close: bool,
    },
    /// It was taken off the screen, as it was asked with this mark.
    Off {
        mark: u64,
    },
    /// Its process has ended and was reaped.
    Gone,
}

/// Hears [`PageSaid`], on a thread of the page's own.
pub type PageHeard = Arc<dyn Fn(PageSaid) + Send + Sync>;

/// A page's process, started for a pane.
pub struct PageProcess {
    pub pid: u32,
    /// Where the pane's own messages go, `Message::Pane` and nothing else.
    pub channel: UnixStream,
}

/// Hand on what is about the pane, and say whether it was.
fn heard_page(heard: Option<&PageHeard>, said: &Said) -> bool {
    let said = match said {
        Said::Page(bar) => PageSaid::Bar(bar.clone()),
        Said::Left { close } => PageSaid::Left { close: *close },
        Said::Off { mark } => PageSaid::Off { mark: *mark },
        _ => return false,
    };
    if let Some(heard) = heard {
        heard(said);
    }
    true
}

/// Wait for a preview whose channel has closed. A page in a pane is ended: nothing could take it
/// off the screen any more.
fn reap(heard: Option<&PageHeard>, child: &mut Child) {
    if heard.is_some() {
        let _ = child.kill();
    }
    let _ = child.wait();
    if let Some(heard) = heard {
        heard(PageSaid::Gone);
    }
}

/// A preview that has said it opened, before it is listed.
struct Started {
    child: Child,
    channel: UnixStream,
    reading: BufReader<UnixStream>,
}

impl Previews {
    /// `exe` is the `tervin` binary the previews are started from: this one, in the app.
    pub fn new(exe: PathBuf, record: Recorder) -> Previews {
        let watchers: Arc<Mutex<Vec<Recorder>>> = Arc::default();
        let told = Arc::clone(&watchers);
        Previews {
            exe,
            shared: Arc::default(),
            profile: Arc::default(),
            record: Arc::new(move |r: &Record| {
                let kept = record(r);
                // A watcher that answers `Err` has gone, and is let go.
                told.lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .retain(|watcher| watcher(r).is_ok());
                kept
            }),
            watchers,
            answer_wait_ms: std::sync::atomic::AtomicU64::new(ANSWER_WAIT.as_millis() as u64),
        }
    }

    /// Have `watcher` see every record after the app's recorder has, as the control socket
    /// does to end a held question with its session. It answers `Err` once it has gone.
    pub fn watch(&self, watcher: Recorder) {
        self.watchers
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .push(watcher);
    }

    /// Wait at most `wait` for each action's answer from now on; the action is not done past
    /// it. For a test that cannot wait the whole of it.
    pub fn wait_at_most(&self, wait: Duration) {
        self.answer_wait_ms.store(
            wait.as_millis() as u64,
            std::sync::atomic::Ordering::Relaxed,
        );
    }

    /// End the session `thread_id` holds, if it holds one: its token has changed (D8).
    pub fn end_thread(&self, thread_id: &str, who: &str) {
        // A grant still opening was given for the old token, and is not taken either.
        lock(&self.shared).ends += 1;
        if let Some(driven) = self.driven_by(thread_id) {
            let _ = self.stop(driven.preview, who);
        }
    }

    /// Open a preview on what the person typed, as this app's child, once it says it opened.
    pub fn open(&self, typed: &str) -> Result<PreviewRow, String> {
        self.open_with(typed, Stdio::inherit())
    }

    /// [`Self::open`], with the preview's stderr sent where the caller says.
    pub fn open_with(&self, typed: &str, stderr: Stdio) -> Result<PreviewRow, String> {
        self.open_local(typed, stderr, None).map(|(row, _)| row)
    }

    /// Open a page for a pane (#1029). The person's act alone, called by the `page_open` command
    /// and nothing else. A page on this machine is a preview as any other, listed and readable
    /// once attached; an internet one is known to its pane alone, as its window is to nobody.
    pub fn open_page(
        &self,
        typed: &str,
        internet: bool,
        heard: PageHeard,
    ) -> Result<PageProcess, String> {
        if internet {
            return self.internet_page(typed, heard);
        }
        self.open_local(typed, Stdio::null(), Some(heard))
            .map(|(row, channel)| PageProcess {
                pid: row.pid,
                channel,
            })
    }

    /// [`Self::open_internet`] for a pane: its channel stays, for its place and its bar. The
    /// page's process reads nothing else from it, and it is kept by `page_pane.rs`, which no
    /// verb, tool or grant asks.
    fn internet_page(&self, typed: &str, heard: PageHeard) -> Result<PageProcess, String> {
        let url = crate::preview::internet_address(typed)?;
        self.room_for_one()?;
        let started = self.start(
            &[crate::cli::VERB_PREVIEW_INTERNET, crate::cli::IN_PANE_FLAG],
            Some(url.as_str()),
            Stdio::null(),
        );
        let mut shared = lock(&self.shared);
        shared.starting -= 1;
        let Started {
            mut child,
            channel,
            reading,
        } = started?;
        // `start` leaves the wait for "ready" on a channel nothing more is read from.
        if channel.set_read_timeout(None).is_err() {
            let _ = child.kill();
            let _ = child.wait();
            return Err("The preview could not open: it closed as it opened.".to_string());
        }
        shared.internet += 1;
        drop(shared);
        let (pid, shared) = (child.id(), Arc::clone(&self.shared));
        std::thread::spawn(move || {
            for line in reading.lines().map_while(Result::ok) {
                if let Ok(said) = serde_json::from_str::<Said>(&line) {
                    heard_page(Some(&heard), &said);
                }
            }
            reap(Some(&heard), &mut child);
            lock(&shared).internet -= 1;
        });
        Ok(PageProcess { pid, channel })
    }

    fn open_local(
        &self,
        typed: &str,
        stderr: Stdio,
        heard: Option<PageHeard>,
    ) -> Result<(PreviewRow, UnixStream), String> {
        let url = crate::preview::address(typed)?;
        let site = crate::preview::Site::of(&url).ok_or("that address is not on this machine")?;
        self.room_for_one()?;
        let mut page = vec![crate::cli::VERB_PREVIEW_OPEN, url.as_str()];
        page.extend(heard.is_some().then_some(crate::cli::IN_PANE_FLAG));
        let started = self.start(&page, None, stderr);
        let mut shared = lock(&self.shared);
        shared.starting -= 1;
        let Started {
            mut child,
            channel,
            reading,
        } = started?;
        let second = match channel.try_clone() {
            Ok(second) => second,
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("could not use the channel: {e}"));
            }
        };

        let id = shared.next_preview;
        shared.next_preview += 1;
        let (tell, said) = mpsc::channel();
        let open = Open {
            address: format!("{}://{site}", url.scheme()),
            opened: url.to_string(),
            pid: child.id(),
            channel,
            session: None,
            last: None,
            sent: 0,
            said: Arc::new(Mutex::new(said)),
            in_flight: HashMap::new(),
        };
        let listed = row(id, &open);
        shared.open.insert(id, open);
        drop(shared);

        let (shared, record) = (Arc::clone(&self.shared), Arc::clone(&self.record));
        std::thread::spawn(move || {
            for line in reading.lines() {
                let Ok(line) = line else { break };
                let Ok(said) = serde_json::from_str::<Said>(&line) else {
                    eprintln!("tervin: preview {id} said something unreadable");
                    continue;
                };
                if heard_page(heard.as_ref(), &said) {
                    continue;
                }
                let mut held = lock(&shared);
                let Some(open) = held.open.get_mut(&id) else {
                    break;
                };
                let now = open.session.as_ref().map(|s| s.driver.session);
                // A read the person attaches is answered outside every session (034 US3).
                let current = |session: u64| session == ATTACHED || now == Some(session);
                if let Said::Reply {
                    session,
                    seq,
                    reply,
                    ..
                } = &said
                {
                    let sent = open.in_flight.remove(seq);
                    let unheard = sent.as_ref().is_some_and(|s| s.gave_up) || !current(*session);
                    if unheard {
                        // Nobody takes it now; if it was done, the record says so.
                        if let (Some(sent), Reply::Dispatched | Reply::Picture { .. }) =
                            (sent, reply)
                        {
                            let late = Record::Late {
                                driver: sent.driver,
                                address: open.address.clone(),
                                action: sent.action.to_string(),
                                outcome: outcome(reply),
                            };
                            drop(held);
                            if let Err(e) = record(&late) {
                                eprintln!(
                                    "tervin: a late browser action could not be recorded: {e}"
                                );
                            }
                        }
                        continue;
                    }
                }
                match said {
                    // A reply to a session that has ended answers nobody.
                    Said::Reply {
                        session,
                        seq,
                        reply,
                        document,
                    } if current(session) => {
                        let _ = tell.send((seq, reply, document));
                    }
                    Said::StoppedHere { session } if now == Some(session) => {
                        let ended = held.end(id, "the person, in the preview");
                        drop(held);
                        note(&record, ended);
                    }
                    _ => {}
                }
            }
            // The preview closed, or was closed: whatever was granted on it is over.
            let mut held = lock(&shared);
            let ended = held.end(id, "the preview being closed");
            held.open.remove(&id);
            drop(held);
            note(&record, ended);
            reap(heard.as_ref(), &mut child);
        });
        Ok((listed, second))
    }

    /// Count one more window as starting, if there is room for it.
    fn room_for_one(&self) -> Result<(), String> {
        let mut shared = lock(&self.shared);
        if shared.open.len() + shared.internet + shared.starting >= MOST_PREVIEWS {
            return Err(format!(
                "{MOST_PREVIEWS} previews are open, the most Tervin keeps at once. Close one first."
            ));
        }
        shared.starting += 1;
        Ok(())
    }

    /// Open an internet window on what the person typed, and forget it (#940).
    ///
    /// The person's act alone, called by the `internet_open` command and nothing else. The
    /// window is not among [`Self::list`]'s and its channel is let go here, so there is no
    /// number an agent could name and nowhere to send what it asked. Nothing is recorded: a
    /// record of where the person went is one an agent can read. Answers with the process's
    /// id, for the tests that close it as a person would.
    pub fn open_internet(&self, typed: &str) -> Result<u32, String> {
        let url = crate::preview::internet_address(typed)?;
        self.room_for_one()?;
        // Its stderr would be this app's own, and so perhaps a terminal an agent reads.
        let started = self.start(
            &[crate::cli::VERB_PREVIEW_INTERNET],
            Some(url.as_str()),
            Stdio::null(),
        );
        let mut shared = lock(&self.shared);
        shared.starting -= 1;
        let Started { mut child, .. } = started?;
        shared.internet += 1;
        drop(shared);
        let (pid, shared) = (child.id(), Arc::clone(&self.shared));
        std::thread::spawn(move || {
            let _ = child.wait();
            lock(&shared).internet -= 1;
        });
        Ok(pid)
    }

    /// [`Self::open_internet`] for the window that keeps sign-ins (#1038), of which there is one.
    /// `make` is the person's Make the profile, and `heard` is told what [`ProfileSaid`] lists.
    ///
    /// The profile is asked for on the channel, so the arguments are any internet window's. It is
    /// kept in a place of its own that no list, read, action or grant looks in, and it is told
    /// nothing.
    pub fn open_profile(
        &self,
        typed: &str,
        make: bool,
        heard: ProfileHeard,
    ) -> Result<u32, String> {
        let url = crate::preview::internet_address(typed)?;
        {
            let mut profile = slot(&self.profile);
            if !matches!(*profile, Profile::Closed) {
                return Err(crate::browser_profile::IN_USE.to_string());
            }
            self.room_for_one()?;
            *profile = Profile::Opening;
        }
        let word = match make {
            true => crate::preview::MAKE,
            false => crate::preview::KEEP,
        };
        let started = self.start_within(
            PERSON_WAIT,
            &[crate::cli::VERB_PREVIEW_INTERNET],
            Some(&format!("{word} {url}")),
            Stdio::null(),
        );
        let mut profile = slot(&self.profile);
        let mut shared = lock(&self.shared);
        shared.starting -= 1;
        *profile = Profile::Closed;
        let Started {
            mut child,
            channel,
            reading,
        } = started?;
        // `start` leaves the wait for "ready" on the channel, which would end a quiet window.
        if channel.set_read_timeout(None).is_err() {
            let _ = child.kill();
            let _ = child.wait();
            return Err("The window could not open: it closed as it opened.".to_string());
        }
        shared.internet += 1;
        drop(shared);
        let pid = child.id();
        *profile = Profile::Open {
            child,
            channel,
            sites: None,
        };
        drop(profile);
        let (profile, shared) = (Arc::clone(&self.profile), Arc::clone(&self.shared));
        std::thread::spawn(move || {
            let tell = |said| {
                let heard = Arc::clone(&heard);
                std::thread::spawn(move || heard(said));
            };
            for line in reading.lines().map_while(Result::ok) {
                match serde_json::from_str::<Said>(&line) {
                    Ok(Said::Sites { sites: now }) => {
                        if let Profile::Open { sites, .. } = &mut *slot(&profile) {
                            *sites = Some(now);
                        }
                    }
                    Ok(Said::ForgetAll) => tell(ProfileSaid::ForgetAll),
                    Ok(Said::NotKept { why }) => tell(ProfileSaid::NotKept(why)),
                    _ => {}
                }
            }
            let mut profile = slot(&profile);
            if let Profile::Open { child, .. } = &mut *profile {
                reap(None, child);
            }
            *profile = Profile::Closed;
            lock(&shared).internet -= 1;
        });
        Ok(pid)
    }

    /// `None` where the window is not open; then the sites with something in the profile, once
    /// it has said them.
    pub fn profile_sites(&self) -> Option<Option<Vec<String>>> {
        match &*slot(&self.profile) {
            Profile::Open { sites, .. } => Some(sites.clone()),
            Profile::Closed | Profile::Opening => None,
        }
    }

    /// End the window that keeps sign-ins, if this Tervin has one open, and answer once it has
    /// gone. Ended and not asked: what it holds is about to be forgotten, so it seals nothing more.
    pub fn end_profile(&self) -> Result<(), String> {
        match &mut *slot(&self.profile) {
            Profile::Closed => Ok(()),
            Profile::Opening => Err(
                "The window that keeps sign-ins is opening. Answer or cancel what it asks first."
                    .to_string(),
            ),
            Profile::Open { child, .. } => {
                let _ = child.kill();
                child
                    .wait()
                    .map(drop)
                    .map_err(|e| format!("The window that keeps sign-ins could not be ended: {e}"))
            }
        }
    }

    /// Start the preview and wait for it to say it opened, or why it could not.
    /// `first` is a line it reads before anything else, for what must not be in its arguments.
    fn start(&self, words: &[&str], first: Option<&str>, stderr: Stdio) -> Result<Started, String> {
        self.start_within(READY_WAIT, words, first, stderr)
    }

    fn start_within(
        &self,
        ready_wait: Duration,
        words: &[&str],
        first: Option<&str>,
        stderr: Stdio,
    ) -> Result<Started, String> {
        let (mut ours, theirs) =
            UnixStream::pair().map_err(|e| format!("could not make the channel: {e}"))?;
        // Set while the host still holds the child's end: macOS refuses `setsockopt` with
        // EINVAL once the other end has closed, which a preview that fails at once has.
        ours.set_read_timeout(Some(ready_wait))
            .map_err(|e| format!("could not make the channel: {e}"))?;
        if let Some(first) = first {
            // Far below what the socket holds, so this does not wait for the child.
            writeln!(ours, "{first}").map_err(|e| format!("could not use the channel: {e}"))?;
        }
        let fd = theirs.as_raw_fd();
        let mut command = Command::new(&self.exe);
        command
            .arg(crate::cli::WORD_PREVIEW)
            .args(words)
            .args([crate::cli::CONTROL_FD_FLAG, &fd.to_string()])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(stderr);
        // SAFETY: only `fcntl`, `getdtablesize` and `close` between fork and exec, all
        // async-signal-safe.
        unsafe {
            command.pre_exec(move || {
                // The child's end is the one descriptor it inherits on purpose. Any other a
                // library left inheritable is closed, so the preview holds nothing of the
                // app's.
                if libc::fcntl(fd, libc::F_SETFD, 0) == -1 {
                    return Err(std::io::Error::last_os_error());
                }
                crate::confine::close_inheritable(Some(fd));
                Ok(())
            });
        }
        let mut child = command
            .spawn()
            .map_err(|e| format!("could not start the preview: {e}"))?;
        drop(theirs);

        match hear(&ours, first.is_none()) {
            Ok(reading) => Ok(Started {
                child,
                channel: ours,
                reading,
            }),
            Err(why) => {
                let _ = child.kill();
                let _ = child.wait();
                Err(format!(
                    "The preview could not open: {}.",
                    why.trim_end_matches('.')
                ))
            }
        }
    }

    /// Every preview open now, with who is driving each.
    pub fn list(&self) -> Vec<PreviewRow> {
        let shared = lock(&self.shared);
        shared
            .open
            .iter()
            .map(|(id, open)| row(*id, open))
            .collect()
    }

    /// Let one Thread drive a new window on the address `preview` was opened on, until Stop,
    /// the window closing, the Thread ending or the app exiting. The person's act, and only
    /// theirs: see this file's head. The window is new because the one the person has used
    /// may be signed in as them (D4).
    pub fn grant_session(
        &self,
        preview: u64,
        thread_id: &str,
        name: &str,
    ) -> Result<PreviewRow, String> {
        let (opened, ends) = {
            let shared = lock(&self.shared);
            already_driving(&shared, thread_id)?;
            let open = shared
                .open
                .get(&preview)
                .ok_or("That preview is not open.")?;
            if let Some(first) = &open.session {
                return Err(format!(
                    "{} is driving this preview already. Stop it first.",
                    first.driver.name
                ));
            }
            (open.opened.clone(), shared.ends)
        };
        let fresh = self.open(&opened)?;
        let granted = self.grant_on(fresh.id, thread_id, name, ends);
        if granted.is_err() {
            if let Some(open) = lock(&self.shared).open.get(&fresh.id) {
                // Opened for this grant alone, and nobody else's.
                unsafe { libc::kill(open.pid as libc::pid_t, libc::SIGTERM) };
            }
        }
        granted
    }

    fn grant_on(
        &self,
        preview: u64,
        thread_id: &str,
        name: &str,
        ends: u64,
    ) -> Result<PreviewRow, String> {
        let mut shared = lock(&self.shared);
        if shared.ends != ends {
            return Err(
                "Tervin ended sessions while the window opened (another project, or a Thread launched again), so it was not granted.".into(),
            );
        }
        already_driving(&shared, thread_id)?;
        let session = shared.next_session + 1;
        let open = shared
            .open
            .get_mut(&preview)
            .ok_or("The preview closed before it could be granted.")?;
        let driver = Driver {
            thread_id: thread_id.to_string(),
            name: name.to_string(),
            session,
        };
        // Recorded before it takes effect, and not taken if it cannot be (D10).
        (self.record)(&Record::Granted {
            driver: driver.clone(),
            address: open.address.clone(),
        })
        .map_err(|e| format!("Not granted: it could not be recorded ({e})."))?;
        open.session = Some(Session {
            driver,
            last: Instant::now(),
            actions: 0,
        });
        let told = send(
            &mut open.channel,
            &Told {
                session,
                seq: 0,
                generation: None,
                message: Message::Driving {
                    by: Some(name.to_string()),
                },
                deadline_ms: None,
            },
        );
        let listed = row(preview, open);
        shared.next_session = session;
        if let Err(e) = told {
            let ended = shared.end(preview, "the preview not taking the grant");
            drop(shared);
            note(&self.record, ended);
            return Err(format!("The preview did not take it: {e}"));
        }
        Ok(listed)
    }

    /// End the session on a preview and close its window, so page script the agent set
    /// going ends with it (D9). `who` is recorded, and said to the next action that tries.
    pub fn stop(&self, preview: u64, who: &str) -> Result<(), String> {
        let mut shared = lock(&self.shared);
        let open = shared
            .open
            .get_mut(&preview)
            .ok_or("That preview is not open.")?;
        let session = open
            .session
            .as_ref()
            .map(|s| s.driver.session)
            .ok_or("Nobody is driving that preview.")?;
        let _ = send(
            &mut open.channel,
            &Told {
                session,
                seq: 0,
                generation: None,
                message: Message::Stop,
                deadline_ms: None,
            },
        );
        // The message asks; this makes sure. The entry is still listed, so the reader has
        // not reaped the child and the number is still the preview's.
        unsafe {
            libc::kill(open.pid as libc::pid_t, libc::SIGTERM);
        }
        let ended = shared.end(preview, who);
        drop(shared);
        note(&self.record, ended);
        Ok(())
    }

    /// End each session whose Thread is no longer running or that has sat idle past `idle`.
    /// The app calls this on a timer of its own, so neither waits for the window to look.
    pub fn sweep(&self, running: impl Fn(&str) -> bool, idle: Duration) {
        let over: Vec<(u64, String)> = lock(&self.shared)
            .open
            .iter()
            .filter_map(|(id, open)| {
                let session = open.session.as_ref()?;
                if !running(&session.driver.thread_id) {
                    Some((*id, "Tervin, when the Thread ended".to_string()))
                } else if session.last.elapsed() > idle {
                    Some((
                        *id,
                        format!(
                            "Tervin, after {} minutes with no action",
                            idle.as_secs() / 60
                        ),
                    ))
                } else {
                    None
                }
            })
            .collect();
        for (preview, why) in over {
            let _ = self.stop(preview, &why);
        }
    }

    /// The session `thread_id` holds, if it holds one: a Thread drives one preview at a time.
    pub fn driven_by(&self, thread_id: &str) -> Option<Driven> {
        let shared = lock(&self.shared);
        shared.open.iter().find_map(|(id, open)| {
            let session = open.session.as_ref()?;
            (session.driver.thread_id == thread_id).then(|| Driven {
                preview: *id,
                session: session.driver.session,
                address: open.address.clone(),
                name: session.driver.name.clone(),
            })
        })
    }

    /// End every session, as a project switch does: a grant was given for the work of the
    /// project that was open (D9).
    pub fn stop_all(&self, who: &str) {
        let mut shared = lock(&self.shared);
        shared.ends += 1;
        let driven: Vec<u64> = shared
            .open
            .iter()
            .filter(|(_, open)| open.session.is_some())
            .map(|(id, _)| *id)
            .collect();
        drop(shared);
        for preview in driven {
            let _ = self.stop(preview, who);
        }
    }

    /// How an action that never reached the preview ended, for the window to draw beside the
    /// session it was asked in.
    pub fn noted(&self, preview: u64, outcome: &str) {
        if let Some(open) = lock(&self.shared).open.get_mut(&preview) {
            if open.session.is_some() {
                open.last = Some(outcome.to_string());
            }
        }
    }

    /// Take one read from a preview for the person to attach (spec 034 US3): outside any drive
    /// session, whoever is driving, and only a read. Nothing is recorded here; the caller asks
    /// the person and records what they answer.
    pub fn read(&self, preview: u64, message: Message) -> Result<Answered, String> {
        if !crate::preview_control::attachable(&message) {
            return Err("Only a read is taken for the person to attach.".to_string());
        }
        let not_open = || "That preview is not open.".to_string();
        let said = {
            let shared = lock(&self.shared);
            Arc::clone(&shared.open.get(&preview).ok_or_else(not_open)?.said)
        };
        // One message at a time on a preview, as an action is.
        let said = said.lock().unwrap_or_else(|e| e.into_inner());
        let wait = Duration::from_millis(
            self.answer_wait_ms
                .load(std::sync::atomic::Ordering::Relaxed),
        );
        let seq = {
            let mut shared = lock(&self.shared);
            let open = shared.open.get_mut(&preview).ok_or_else(not_open)?;
            open.sent += 1;
            let told = Told {
                session: ATTACHED,
                seq: open.sent,
                generation: None,
                message,
                deadline_ms: Some(crate::preview_control::now_ms() + wait.as_millis() as u64),
            };
            send(&mut open.channel, &told)
                .map_err(|e| format!("The preview did not take it: {e}"))?;
            told.seq
        };
        let until = Instant::now() + wait;
        loop {
            match said.recv_timeout(until.saturating_duration_since(Instant::now())) {
                Ok((answered, reply, document)) if answered == seq => {
                    return Ok(Answered { reply, document })
                }
                Ok(_) => continue,
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    return Err("The preview did not answer in time.".to_string())
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => {
                    return Err("The preview closed before it answered.".to_string())
                }
            }
        }
    }

    /// [`Self::act_in`] for whichever session stands.
    pub fn act(
        &self,
        preview: u64,
        generation: Option<u64>,
        message: Message,
    ) -> Result<Reply, String> {
        self.act_in(preview, None, generation, message)
            .map(|answered| answered.reply)
    }

    /// Hand one message to a driven preview and wait for its answer.
    ///
    /// `browser-act` is the one caller outside the tests, and it decides the action with Rules
    /// and writes its audit pair first. `session`, where given, is the one the action was
    /// decided for: an answer given after that session ended is for nobody now (D9).
    pub fn act_in(
        &self,
        preview: u64,
        session: Option<u64>,
        generation: Option<u64>,
        message: Message,
    ) -> Result<Answered, String> {
        let decided_for = session;
        let ended = |shared: &Shared| match shared.ended.get(&preview) {
            Some(who) => format!("The session on that preview was ended by {who}."),
            None => "Nobody was let drive that preview.".to_string(),
        };
        let said = {
            let shared = lock(&self.shared);
            match shared.open.get(&preview) {
                Some(open) => Arc::clone(&open.said),
                None => return Err(ended(&shared)),
            }
        };
        // One action at a time on a preview, taken before the registry so a second action
        // waits here and not while holding everything else.
        let said = said.lock().unwrap_or_else(|e| e.into_inner());
        let mut shared = lock(&self.shared);
        let Some(open) = shared.open.get_mut(&preview) else {
            return Err(ended(&shared));
        };
        let Some(session) = open.session.as_mut() else {
            return Err(ended(&shared));
        };
        if decided_for.is_some_and(|asked| asked != session.driver.session) {
            return Err(
                "The session this was asked for has ended, so it was not sent.".to_string(),
            );
        }
        if session.last.elapsed() > IDLE_END {
            let why = format!(
                "Tervin, after {} minutes with no action",
                IDLE_END.as_secs() / 60
            );
            drop(shared);
            let _ = self.stop(preview, &why);
            return Err(format!("The session on that preview was ended by {why}."));
        }
        session.last = Instant::now();
        session.actions += 1;
        let (number, count) = (session.driver.session, session.actions);
        let driver = session.driver.clone();
        open.sent += 1;
        let seq = open.sent;
        let action = act_word(&message);
        let wait = Duration::from_millis(
            self.answer_wait_ms
                .load(std::sync::atomic::Ordering::Relaxed),
        );
        let deadline_ms = crate::preview_control::now_ms() + wait.as_millis() as u64;
        send(
            &mut open.channel,
            &Told {
                session: number,
                seq,
                generation,
                message,
                deadline_ms: Some(deadline_ms),
            },
        )
        .map_err(|e| format!("The preview did not take it: {e}"))?;
        open.in_flight.insert(
            seq,
            InFlight {
                driver,
                action,
                gave_up: false,
            },
        );
        drop(shared);

        let until = Instant::now() + wait;
        let answer = loop {
            match said.recv_timeout(until.saturating_duration_since(Instant::now())) {
                Ok((answered, reply, document)) if answered == seq => {
                    break Ok(Answered { reply, document })
                }
                // An answer to an earlier message, whose asker has given up.
                Ok(_) => continue,
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    // Given up on under the lock the reader answers under, then one more look:
                    // an answer that came between is this one's, and none can come unseen after.
                    if let Some(sent) = lock(&self.shared)
                        .open
                        .get_mut(&preview)
                        .and_then(|open| open.in_flight.get_mut(&seq))
                    {
                        sent.gave_up = true;
                    }
                    let came = std::iter::from_fn(|| said.try_recv().ok())
                        .find(|(answered, _, _)| *answered == seq);
                    if let Some((_, reply, document)) = came {
                        break Ok(Answered { reply, document });
                    }
                    break Ok(Answered {
                        reply: Reply::TimedOut,
                        document: None,
                    });
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => {
                    break Err("The preview closed before it answered.".to_string())
                }
            }
        };
        drop(said);
        let answer = match answer {
            Ok(answered) => {
                let mut shared = lock(&self.shared);
                let open = shared.open.get_mut(&preview);
                let current = open
                    .as_ref()
                    .is_some_and(|o| o.session.as_ref().map(|s| s.driver.session) == Some(number));
                match open {
                    Some(open) if current => {
                        open.last = Some(outcome(&answered.reply));
                        Ok(answered)
                    }
                    // Ended while it was answered: what the page said goes to nobody now (D9).
                    // A click or typing that was done is still said, as it happened.
                    _ if answered.reply == Reply::Dispatched => Ok(answered),
                    _ => Err(ended(&shared)),
                }
            }
            Err(e) => Err(e),
        };
        if count >= MOST_ACTIONS {
            let _ = self.stop(preview, &format!("Tervin, after {MOST_ACTIONS} actions"));
        }
        answer
    }
}

/// One preview a Thread (D9).
fn already_driving(shared: &Shared, thread_id: &str) -> Result<(), String> {
    match shared
        .open
        .values()
        .filter_map(|open| open.session.as_ref())
        .find(|s| s.driver.thread_id == thread_id)
    {
        Some(other) => Err(format!(
            "{} is already driving a preview, and a Thread drives one at a time.",
            other.driver.name
        )),
        None => Ok(()),
    }
}

/// The app's end of every channel closes with it, so each preview is told at once that
/// nothing can drive it now, and says so; a process that ends does the same.
impl Drop for Previews {
    fn drop(&mut self) {
        for open in lock(&self.shared).open.values() {
            let _ = open.channel.shutdown(std::net::Shutdown::Both);
        }
        if let Profile::Open { channel, .. } = &*slot(&self.profile) {
            let _ = channel.shutdown(std::net::Shutdown::Both);
        }
    }
}

/// How an action ended, as the window draws it: what Tervin did, never what the page did.
pub fn outcome(reply: &Reply) -> String {
    match reply {
        Reply::Refused { reason } => format!("refused: {reason}"),
        Reply::TimedOut => "timed out".to_string(),
        Reply::Found => "found the text it waited for".to_string(),
        Reply::Dispatched
        | Reply::PageText { .. }
        | Reply::PageRows { .. }
        | Reply::Picture { .. }
        | Reply::Png { .. }
        | Reply::Shown { .. } => "dispatched".to_string(),
    }
}

fn row(id: u64, open: &Open) -> PreviewRow {
    PreviewRow {
        id,
        address: open.address.clone(),
        opened: open.opened.clone(),
        driving: open.session.as_ref().map(|s| s.driver.clone()),
        last: open.last.clone(),
        pid: open.pid,
    }
}

/// The preview's first word on `ours`: ready, or why it could not open. An internet window lets
/// the channel go once it has said so, and is not `kept`.
fn hear(ours: &UnixStream, kept: bool) -> Result<BufReader<UnixStream>, String> {
    let mut reading = BufReader::new(ours.try_clone().map_err(|e| e.to_string())?);
    let mut first = String::new();
    let read = reading.read_line(&mut first);
    match (read, serde_json::from_str::<Said>(&first)) {
        (Ok(_), Ok(Said::Ready)) if !kept => Ok(reading),
        // Cleared only for a preview still there: on one that has gone it fails (EINVAL),
        // and would hide the reason it gave.
        (Ok(_), Ok(Said::Ready)) => match ours.set_read_timeout(None) {
            Ok(()) => Ok(reading),
            Err(_) => Err("it closed as it opened".to_string()),
        },
        (Ok(_), Ok(Said::Failed { reason })) => Err(reason),
        (Ok(0), _) => Err("it closed before it opened".to_string()),
        (Err(_), _) => Err("it did not open in time".to_string()),
        _ => Err("it said something unreadable".to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    /// A stand-in for `tervin preview`: says it opened, then does what `then` says with the
    /// channel, which is `$5`.
    fn stand_in(then: &str) -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("tervin");
        let script = format!(
            "#!/bin/bash\nfd=$5\necho '{{\"said\":\"ready\"}}' >&$fd\n{then}\nexec sleep 30\n"
        );
        std::fs::write(&exe, script).unwrap();
        std::fs::set_permissions(&exe, std::fs::Permissions::from_mode(0o755)).unwrap();
        (dir, exe)
    }

    fn recorded() -> (Recorder, Arc<Mutex<Vec<Record>>>) {
        let kept = Arc::new(Mutex::new(Vec::new()));
        let into = Arc::clone(&kept);
        let record: Recorder = Arc::new(move |r: &Record| {
            into.lock().unwrap().push(r.clone());
            Ok(())
        });
        (record, kept)
    }

    fn close(row: &PreviewRow) {
        unsafe { libc::kill(row.pid as libc::pid_t, libc::SIGKILL) };
    }

    fn wait_for(what: &str, mut seen: impl FnMut() -> bool) {
        let end = Instant::now() + Duration::from_secs(10);
        while !seen() {
            assert!(Instant::now() < end, "never happened: {what}");
            std::thread::sleep(Duration::from_millis(20));
        }
    }

    fn ends(kept: &Mutex<Vec<Record>>) -> Vec<String> {
        kept.lock()
            .unwrap()
            .iter()
            .filter_map(|r| match r {
                Record::Ended { why, .. } => Some(why.clone()),
                Record::Granted { .. } | Record::Late { .. } => None,
            })
            .collect()
    }

    #[test]
    fn at_most_four_previews_are_open_at_once() {
        let (_dir, exe) = stand_in("");
        let (record, _) = recorded();
        let previews = Previews::new(exe, record);
        let opened: Vec<PreviewRow> = (0..MOST_PREVIEWS)
            .map(|_| previews.open_with("3000", Stdio::null()).unwrap())
            .collect();
        let fifth = previews.open_with("3000", Stdio::null()).unwrap_err();
        assert!(fifth.starts_with("4 previews are open"), "{fifth}");
        opened.iter().for_each(close);
        // A closed one makes room again.
        wait_for("the closed previews to leave the list", || {
            previews.list().len() < MOST_PREVIEWS
        });
        close(&previews.open_with("3000", Stdio::null()).unwrap());
    }

    #[test]
    fn an_address_off_this_machine_starts_nothing() {
        let (_dir, exe) = stand_in("");
        let (record, _) = recorded();
        let previews = Previews::new(exe, record);
        assert!(previews
            .open_with("https://example.com", Stdio::null())
            .is_err());
        assert!(previews.list().is_empty());
    }

    #[test]
    fn a_preview_that_says_why_and_exits_at_once_is_heard_after_it_has_gone() {
        let (ours, theirs) = UnixStream::pair().unwrap();
        ours.set_read_timeout(Some(READY_WAIT)).unwrap();
        (&theirs)
            .write_all(b"{\"said\":\"failed\",\"reason\":\"WebKit would not take the rules\"}\n")
            .unwrap();
        // Gone before the host reads: what a preview that fails at once looks like.
        drop(theirs);
        assert_eq!(
            hear(&ours, true).err().as_deref(),
            Some("WebKit would not take the rules")
        );
    }

    #[test]
    fn a_preview_that_cannot_open_says_why_to_whoever_opened_it() {
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("tervin");
        std::fs::write(
            &exe,
            "#!/bin/bash\necho '{\"said\":\"failed\",\"reason\":\"WebKit would not take the rules\"}' >&$5\n",
        )
        .unwrap();
        std::fs::set_permissions(&exe, std::fs::Permissions::from_mode(0o755)).unwrap();
        let (record, _) = recorded();
        let previews = Previews::new(exe, record);
        let refused = previews.open_with("3000", Stdio::null()).unwrap_err();
        assert_eq!(
            refused,
            "The preview could not open: WebKit would not take the rules."
        );
        assert!(previews.list().is_empty());
    }

    #[test]
    fn a_grant_opens_a_new_window_and_names_the_whole_address() {
        let (_dir, exe) = stand_in("");
        let (record, kept) = recorded();
        let previews = Previews::new(exe, record);
        let first = previews
            .open_with("http://localhost:5173/orders", Stdio::null())
            .unwrap();
        let second = previews
            .open_with("http://localhost:5173/settings", Stdio::null())
            .unwrap();
        assert_eq!(first.address, second.address);
        assert_ne!(first.opened, second.opened);
        let granted = previews.grant_session(second.id, "a1", "Claude").unwrap();
        assert_ne!(granted.id, second.id);
        assert_eq!(granted.opened, "http://localhost:5173/settings");
        assert_eq!(granted.driving.as_ref().unwrap().name, "Claude");
        // The window the person had is not the agent's.
        assert!(previews
            .list()
            .iter()
            .filter(|row| row.id != granted.id)
            .all(|row| row.driving.is_none()));
        assert!(matches!(
            &kept.lock().unwrap()[..],
            [Record::Granted { address, .. }] if address == "http://localhost:5173"
        ));
        for row in previews.list() {
            close(&row);
        }
    }

    #[test]
    fn a_refused_grant_is_not_recorded_as_granted() {
        let (_dir, exe) = stand_in("");
        let (record, kept) = recorded();
        let previews = Previews::new(exe, record);
        let one = previews.open_with("3000", Stdio::null()).unwrap();
        previews.grant_session(one.id, "a1", "Claude").unwrap();
        let refused = previews.grant_session(one.id, "a1", "Claude").unwrap_err();
        assert!(refused.contains("one at a time"), "{refused}");
        let granted = kept
            .lock()
            .unwrap()
            .iter()
            .filter(|r| matches!(r, Record::Granted { .. }))
            .count();
        assert_eq!(granted, 1);
        for row in previews.list() {
            close(&row);
        }
    }

    #[test]
    fn a_grant_that_cannot_be_recorded_does_not_take_effect() {
        let (_dir, exe) = stand_in("");
        let previews = Previews::new(exe, Arc::new(|_: &Record| Err("disk full".to_string())));
        let one = previews.open_with("3000", Stdio::null()).unwrap();
        let refused = previews.grant_session(one.id, "a1", "Claude").unwrap_err();
        assert!(refused.contains("could not be recorded"), "{refused}");
        wait_for("the window opened for it to close", || {
            previews.list().len() == 1
        });
        assert!(previews.list()[0].driving.is_none());
        close(&one);
    }

    #[test]
    fn every_way_a_session_ends_is_recorded() {
        let (_dir, exe) = stand_in("");
        let (record, kept) = recorded();
        let previews = Previews::new(exe, record);
        let one = previews.open_with("3000", Stdio::null()).unwrap();

        let granted = previews.grant_session(one.id, "a1", "Claude").unwrap();
        previews
            .stop(granted.id, "the person, in the main window")
            .unwrap();

        let granted = previews.grant_session(one.id, "a1", "Claude").unwrap();
        close(&granted);
        wait_for("the closed window's end", || ends(&kept).len() == 2);

        let granted = previews.grant_session(one.id, "a1", "Claude").unwrap();
        previews.sweep(|_| false, IDLE_END);
        let granted_again = previews.grant_session(one.id, "a1", "Claude").unwrap();
        previews.sweep(|_| true, Duration::ZERO);
        assert_eq!(
            ends(&kept),
            [
                "the person, in the main window",
                "the preview being closed",
                "Tervin, when the Thread ended",
                "Tervin, after 0 minutes with no action",
            ]
        );
        assert!(previews.act(granted.id, None, Message::Console).is_err());
        assert!(previews
            .act(granted_again.id, None, Message::Console)
            .is_err());
        close(&one);
    }

    #[test]
    fn stop_in_the_preview_ends_the_session_and_is_recorded() {
        // The stand-in reads the grant, then says the person pressed Stop in its bar.
        let (_dir, exe) =
            stand_in("read -r line <&$fd\necho '{\"said\":\"stopped-here\",\"session\":1}' >&$fd");
        let (record, kept) = recorded();
        let previews = Previews::new(exe, record);
        let one = previews.open_with("3000", Stdio::null()).unwrap();
        let granted = previews.grant_session(one.id, "a1", "Claude").unwrap();
        wait_for("Stop in the preview", || !ends(&kept).is_empty());
        assert_eq!(ends(&kept), ["the person, in the preview"]);
        let refused = previews
            .act(granted.id, None, Message::Console)
            .unwrap_err();
        assert!(refused.contains("the person, in the preview"), "{refused}");
        for row in previews.list() {
            close(&row);
        }
    }

    #[test]
    fn a_token_names_the_thread_it_was_handed_to_and_no_other() {
        let first = token_for("token-test-a").unwrap();
        assert_eq!(first.len(), 64);
        assert_eq!(token_for("token-test-a").unwrap(), first);
        let second = token_for("token-test-b").unwrap();
        assert_ne!(first, second);
        assert_eq!(thread_holding(&first).as_deref(), Some("token-test-a"));
        assert_eq!(thread_holding(&second).as_deref(), Some("token-test-b"));
        assert_eq!(thread_holding("not-a-token"), None);
        assert_eq!(thread_holding(""), None);
    }

    #[test]
    fn an_action_decided_for_a_session_that_has_ended_is_not_sent() {
        // The stand-in answers whatever it is sent, so only the host's check can refuse.
        let (_dir, exe) = stand_in(
            r#"read -r grant <&$fd
while read -r line <&$fd; do
  [[ $line =~ \"seq\":([0-9]+) ]] && seq=${BASH_REMATCH[1]}
  [[ $line =~ \"session\":([0-9]+) ]] && session=${BASH_REMATCH[1]}
  echo "{\"said\":\"reply\",\"session\":$session,\"seq\":$seq,\"reply\":{\"reply\":\"dispatched\"},\"document\":4}" >&$fd
done"#,
        );
        let (record, _) = recorded();
        let previews = Previews::new(exe, record);
        let one = previews.open_with("3000", Stdio::null()).unwrap();
        let granted = previews.grant_session(one.id, "a1", "Claude").unwrap();
        let driven = previews.driven_by("a1").unwrap();
        assert_eq!(driven.preview, granted.id);
        assert_eq!(driven.address, "http://localhost:3000");
        assert_eq!(previews.driven_by("b2"), None);

        let answered = previews
            .act_in(granted.id, Some(driven.session), None, Message::Console)
            .unwrap();
        assert_eq!(answered.reply, Reply::Dispatched);
        assert_eq!(answered.document, Some(4));
        // The window is told how the last action ended.
        let listed = previews.list();
        let row = listed.iter().find(|r| r.id == granted.id).unwrap();
        assert_eq!(row.last.as_deref(), Some("dispatched"));

        let refused = previews
            .act_in(granted.id, Some(driven.session + 1), None, Message::Console)
            .unwrap_err();
        assert!(refused.contains("has ended"), "{refused}");
        for row in previews.list() {
            close(&row);
        }
    }

    #[test]
    fn an_action_the_app_gave_up_on_carries_its_deadline_and_a_late_answer_is_recorded() {
        // Reads one action, says nothing until the app has stopped waiting, then that it did it.
        let (_dir, exe) = stand_in(
            "read -r grant <&$fd\nread -r first <&$fd\nprintf '%s' \"$first\" > \"$0.told\"\nsleep 2\n\
             echo '{\"said\":\"reply\",\"session\":1,\"seq\":1,\"reply\":{\"reply\":\"dispatched\"}}' >&$fd",
        );
        let told = exe.with_extension("told");
        let (record, kept) = recorded();
        let previews = Previews::new(exe, record);
        previews.wait_at_most(Duration::from_secs(1));
        let one = previews.open_with("3000", Stdio::null()).unwrap();
        let granted = previews.grant_session(one.id, "a1", "Claude").unwrap();
        let before = crate::preview_control::now_ms();
        let answered = previews
            .act_in(
                granted.id,
                None,
                Some(1),
                Message::Click {
                    target: "#b".into(),
                },
            )
            .unwrap();
        let after = crate::preview_control::now_ms();
        assert_eq!(answered.reply, Reply::TimedOut);
        // The preview was told when to stop trying: a second after it was sent, which is when
        // the app stopped waiting, and no later than it gave up.
        let line = std::fs::read_to_string(&told).unwrap();
        let sent: Told = serde_json::from_str(&line).unwrap();
        let deadline = sent.deadline_ms.expect("a deadline");
        assert!(
            before + 1000 <= deadline && deadline <= after,
            "{before} {deadline} {after}"
        );
        // It said, late, that it did it: the record says so.
        wait_for("the late answer recorded", || {
            kept.lock().unwrap().iter().any(|r| {
                matches!(r, Record::Late { action, outcome, .. }
                    if action == "click" && outcome == "dispatched")
            })
        });
        for row in previews.list() {
            close(&row);
        }
    }

    #[test]
    fn a_grant_still_opening_when_its_thread_is_launched_again_is_not_taken() {
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("tervin");
        std::fs::write(
            &exe,
            "#!/bin/bash\nfd=$5\nsleep 1\necho '{\"said\":\"ready\"}' >&$fd\nexec sleep 30\n",
        )
        .unwrap();
        std::fs::set_permissions(&exe, std::fs::Permissions::from_mode(0o755)).unwrap();
        let (record, _) = recorded();
        let previews = Arc::new(Previews::new(exe, record));
        let one = previews.open_with("3000", Stdio::null()).unwrap();
        let granting = {
            let previews = Arc::clone(&previews);
            std::thread::spawn(move || previews.grant_session(one.id, "a1", "Claude"))
        };
        std::thread::sleep(Duration::from_millis(300));
        previews.end_thread(
            "a1",
            "Tervin, when the Thread was launched again with a new token",
        );
        let granted = granting.join().unwrap();
        assert!(granted.is_err(), "{granted:?}");
        assert_eq!(previews.driven_by("a1"), None);
        for row in previews.list() {
            close(&row);
        }
    }

    #[test]
    fn a_dispatch_answered_after_the_app_gave_up_and_after_stop_is_recorded() {
        // Deaf to Stop's signal; says, after the app has given up and stopped it, that it did it.
        let (_dir, exe) = stand_in(
            "trap '' TERM\nread -r grant <&$fd\nread -r first <&$fd\nsleep 2\n\
             echo '{\"said\":\"reply\",\"session\":1,\"seq\":1,\"reply\":{\"reply\":\"dispatched\"}}' >&$fd\nsleep 2",
        );
        let (record, kept) = recorded();
        let previews = Previews::new(exe, record);
        previews.wait_at_most(Duration::from_secs(1));
        let one = previews.open_with("3000", Stdio::null()).unwrap();
        let granted = previews.grant_session(one.id, "a1", "Claude").unwrap();
        let answered = previews
            .act_in(
                granted.id,
                None,
                Some(1),
                Message::Click {
                    target: "#b".into(),
                },
            )
            .unwrap();
        assert_eq!(answered.reply, Reply::TimedOut);
        previews
            .stop(granted.id, "the person, in the main window")
            .unwrap();
        wait_for("the late answer recorded", || {
            kept.lock().unwrap().iter().any(|r| {
                matches!(r, Record::Late { action, outcome, .. }
                    if action == "click" && outcome == "dispatched")
            })
        });
        for row in previews.list() {
            close(&row);
        }
    }

    #[test]
    fn a_relaunch_hands_a_fresh_token_and_the_old_one_names_nothing() {
        // As each launch's environment is made.
        let token = |env: Vec<(String, String)>| {
            env.into_iter()
                .find(|(name, _)| name == TOKEN_VAR)
                .unwrap()
                .1
        };
        let first = token(thread_env("relaunched"));
        let second = token(thread_env("relaunched"));
        assert_ne!(first, second);
        assert_eq!(thread_holding(&first), None);
        assert_eq!(thread_holding(&second).as_deref(), Some("relaunched"));
    }

    #[test]
    fn a_grant_still_opening_when_the_project_switches_is_not_taken() {
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("tervin");
        // Slow to say ready, as a real window is.
        std::fs::write(
            &exe,
            "#!/bin/bash\nfd=$5\nsleep 1\necho '{\"said\":\"ready\"}' >&$fd\nexec sleep 30\n",
        )
        .unwrap();
        std::fs::set_permissions(&exe, std::fs::Permissions::from_mode(0o755)).unwrap();
        let (record, _) = recorded();
        let previews = Arc::new(Previews::new(exe, record));
        let one = previews.open_with("3000", Stdio::null()).unwrap();
        let granting = {
            let previews = Arc::clone(&previews);
            std::thread::spawn(move || previews.grant_session(one.id, "a1", "Claude"))
        };
        std::thread::sleep(Duration::from_millis(300));
        previews.stop_all("Tervin, when another project was opened");
        let granted = granting.join().unwrap();
        assert!(granted.is_err(), "{granted:?}");
        assert_eq!(previews.driven_by("a1"), None);
        for row in previews.list() {
            close(&row);
        }
    }

    #[test]
    fn a_project_switch_ends_every_session_and_says_so() {
        let (_dir, exe) = stand_in("");
        let (record, kept) = recorded();
        let previews = Previews::new(exe, record);
        let one = previews.open_with("3000", Stdio::null()).unwrap();
        previews.grant_session(one.id, "a1", "Claude").unwrap();
        previews.stop_all("Tervin, when another project was opened");
        assert_eq!(ends(&kept), ["Tervin, when another project was opened"]);
        assert_eq!(previews.driven_by("a1"), None);
        for row in previews.list() {
            close(&row);
        }
    }

    #[test]
    fn an_answer_is_taken_only_by_the_message_it_answers() {
        // A second's pause before the first answer, which is preceded by a stray one; then
        // the second message's answer.
        let (_dir, exe) = stand_in(
            "read -r grant <&$fd\nread -r first <&$fd\nsleep 1\n\
             echo '{\"said\":\"reply\",\"session\":1,\"seq\":99,\"reply\":{\"reply\":\"timed-out\"}}' >&$fd\n\
             echo '{\"said\":\"reply\",\"session\":1,\"seq\":1,\"reply\":{\"reply\":\"dispatched\"}}' >&$fd\n\
             read -r second <&$fd\n\
             echo '{\"said\":\"reply\",\"session\":1,\"seq\":2,\"reply\":{\"reply\":\"timed-out\"}}' >&$fd",
        );
        let (record, _) = recorded();
        let previews = Arc::new(Previews::new(exe, record));
        let one = previews.open_with("3000", Stdio::null()).unwrap();
        let granted = previews.grant_session(one.id, "a1", "Claude").unwrap();
        let act = |message: Message| {
            let previews = Arc::clone(&previews);
            std::thread::spawn(move || previews.act(granted.id, None, message))
        };
        let first = act(Message::Console);
        std::thread::sleep(Duration::from_millis(200));
        let second = act(Message::Network);
        std::thread::sleep(Duration::from_millis(200));
        // Two actions are waiting, and the registry is not held by either.
        let listed = Instant::now();
        assert_eq!(previews.list().len(), 2);
        assert!(listed.elapsed() < Duration::from_millis(300));
        assert_eq!(first.join().unwrap(), Ok(Reply::Dispatched));
        assert_eq!(second.join().unwrap(), Ok(Reply::TimedOut));
        for row in previews.list() {
            close(&row);
        }
    }
}
