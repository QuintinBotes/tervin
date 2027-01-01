//! Agents that go on when Tervin's window closes, as the app sees them (spec 056, #911).
//!
//! [`agent_runtime::hold`] keeps one agent's pipes in a process of its own. What is here decides
//! which agent gets one, writes down where it is, lets go of it at a quit, and takes it back when
//! Tervin opens again. Three things hold throughout:
//!
//! - **Nothing is answered with no window open.** What the agent asked waits, and is asked again.
//! - **An agent whose record is not whole is not let go.** It is ended, as every agent is today.
//! - **What was not seen is not said.** A holder that is gone is lost, never an ending, and no
//!   process is signalled by an id alone.
//!
//! The record on disk is one file a Thread, readable by its owner alone. It names processes, paths
//! and ids. It holds no title, prompt, output, environment or secret: what the agent said is in
//! the store, and what it was in the middle of is in its holder's memory.

use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::{Read, Seek};
use std::os::unix::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use agent_runtime::hold::{self, Hold, Now, Process};
use agent_runtime::runtime::{AgentRuntime, AgentSession, LaunchConfig, LaunchedSession};
use agent_runtime::AgentProfile;
use block_engine::Store;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use tervin_core::thread::{LaunchRecord, Thread};
use tervin_core::ThreadId;
use tokio::sync::watch;
use tokio::time::Instant;

use crate::agent_blocks::Carried;
use crate::commands::{blocking, CommandError, Result, ThreadPlacement, ThreadStartRequest};
use crate::state::{AppState, OnDrop, ThreadWorktree};

/// Where one held agent is.
///
/// Every build of Tervin reads this file, so the fields without a default stay as they are for good:
/// they are what a Stop needs. A new one has a default and its own name, and [`Self::more`] keeps
/// it through a build that does not know it.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Record {
    pub thread_id: ThreadId,
    pub runtime_id: String,
    pub profile_id: String,
    /// The runtime's own id for the conversation, which nothing else may go on with meanwhile.
    pub session: String,
    pub worktree: PathBuf,
    pub build: String,
    pub tervin: PathBuf,
    pub client: PathBuf,
    pub socket: PathBuf,
    pub holder: Process,
    pub agent: Process,
    /// How many times its holder had been taken when a Tervin last had it. More at the next look is
    /// a program that got in meanwhile.
    pub owners: u32,
    /// The Thread's launch record while no Tervin has it, moved off its row so that a Tervin that
    /// knows nothing of this file cannot resume it. Its presence says a hand-over was begun.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub launch: Option<Value>,
    /// Why the last Tervin set out to end the agent rather than let it go on.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub not_handed: Option<String>,
    /// Whether that Tervin saw it end.
    #[serde(default)]
    pub ended: bool,
    /// What another build wrote here and this one does not know.
    #[serde(flatten)]
    pub more: serde_json::Map<String, Value>,
}

/// What a record's processes are now.
#[derive(Debug, PartialEq)]
enum At {
    /// Its holder is there.
    Held,
    /// Neither is there, nor anything in the agent's process group.
    Gone,
    /// Its holder is not, and the agent is.
    Alone,
    Unknown(String),
}

impl Record {
    pub(crate) fn hold(&self) -> Hold {
        Hold {
            tervin: self.tervin.clone(),
            client: self.client.clone(),
            build: self.build.clone(),
            socket: self.socket.clone(),
            unattended: hold::UNATTENDED,
            recorded: Some((self.holder.clone(), self.agent.clone())),
            reads: Some(|host| hold::read_whole::<Carried>(host).map(drop)),
        }
    }

    /// How the Thread was launched, as [`Self::launch`] has it.
    fn launched(&self) -> std::result::Result<Option<LaunchRecord>, String> {
        let read = |launch| {
            hold::read_whole(launch).map_err(|why| {
                format!("how it was launched was written down by another build of Tervin: {why}")
            })
        };
        self.launch.as_ref().map(read).transpose()
    }

    /// Why this Tervin cannot reach the agent, or end it: its holder lets in the program at one
    /// path, where an update puts the new one.
    pub(crate) fn elsewhere(&self) -> Option<String> {
        (self.client != this_program()).then(|| {
            format!(
                "This agent is kept for the Tervin at {}. Open that one to go on with it or to \
                 stop it.",
                self.client.display()
            )
        })
    }

    fn at(&self) -> At {
        match self.holder.now() {
            Now::Running => At::Held,
            Now::Unknown(why) => At::Unknown(why),
            Now::Gone => agent_at(&self.agent),
        }
    }

    /// What is known of the agent once its holder is not there, in a few words.
    pub(crate) fn without_a_holder(&self) -> String {
        match agent_at(&self.agent) {
            At::Gone => match &self.not_handed {
                Some(why) => format!("not running. Tervin did not let it go on: {why}."),
                None => {
                    "not running, and nothing saw it end. Open Tervin to read what it did.".into()
                }
            },
            At::Alone | At::Held => {
                "running, and what held it is gone, so Tervin cannot reach or stop it.".into()
            }
            At::Unknown(why) => format!("unknown: {why}."),
        }
    }

    /// Write it down, on disk before this returns.
    pub fn write(&self) -> std::io::Result<()> {
        tervin_core::paths::create_private_dir(&dir())?;
        let text = serde_json::to_vec_pretty(self)?;
        tervin_core::paths::write_private(&path(&self.thread_id), text)
    }
}

/// Whether the agent, or anything it started in its own process group, is still there.
fn agent_at(agent: &Process) -> At {
    match agent.now() {
        Now::Running => return At::Alone,
        Now::Unknown(why) => return At::Unknown(why),
        Now::Gone => {}
    }
    // A process with that id now is another one, which the kernel gives no id that still names a
    // group: so the group is gone too.
    if Process::read(agent.pid).is_ok() {
        return At::Gone;
    }
    // Signal 0 asks and sends nothing.
    let asked = unsafe { libc::kill(-(agent.pid as libc::pid_t), 0) };
    match asked {
        0 => At::Unknown("something it started is still running".into()),
        _ => match std::io::Error::last_os_error() {
            e if e.raw_os_error() == Some(libc::ESRCH) => At::Gone,
            e => At::Unknown(format!("its process group could not be read: {e}")),
        },
    }
}

fn dir() -> PathBuf {
    tervin_core::paths::data_dir().join("holds")
}

fn path(thread: &ThreadId) -> PathBuf {
    dir().join(format!("{}.json", thread.as_str()))
}

/// Held while a first record is written and while history is deleted, by every Tervin of this
/// person's: so nothing is deleted between a look for held agents and the deletion.
pub fn turn() -> std::io::Result<File> {
    tervin_core::paths::create_private_dir(&dir())?;
    let lock = File::options()
        .create(true)
        .append(true)
        .mode(0o600)
        .open(dir().join("lock"))?;
    lock.lock()?;
    Ok(lock)
}

/// A Thread's record, or why it cannot be read.
type Found = (ThreadId, std::result::Result<Record, String>);

/// Every record, by the Thread its file is named after: one that cannot be read still speaks for
/// that Thread. `Err` where the folder cannot be read, which nothing may take for none.
pub(crate) fn records() -> std::result::Result<Vec<Found>, String> {
    let listed = match std::fs::read_dir(dir()) {
        Ok(listed) => listed,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(format!("the agents kept running could not be listed: {e}")),
    };
    let mut found = Vec::new();
    for entry in listed {
        let at = entry
            .map_err(|e| format!("the agents kept running could not be listed: {e}"))?
            .path();
        if at.extension().is_none_or(|e| e != "json") {
            continue;
        }
        let Some(name) = at.file_stem().and_then(|n| n.to_str()) else {
            continue;
        };
        let thread = ThreadId::from_external(name);
        match read(&thread) {
            Ok(None) => {}
            Ok(Some(record)) => found.push((thread, Ok(record))),
            Err(why) => found.push((thread, Err(why))),
        }
    }
    Ok(found)
}

fn read(thread: &ThreadId) -> std::result::Result<Option<Record>, String> {
    let text = match std::fs::read(path(thread)) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.to_string()),
    };
    let record: Record = serde_json::from_slice(&text).map_err(|e| e.to_string())?;
    if &record.thread_id != thread {
        return Err("it names another Thread".into());
    }
    Ok(Some(record))
}

fn remove(thread: &ThreadId) -> std::result::Result<(), String> {
    match std::fs::remove_file(path(thread)) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    }
}

/// Drop the record of an agent that is gone, and what its own hook was reached by.
fn forget(record: &Record) -> std::result::Result<(), String> {
    if let Some(dir) = record.socket.parent() {
        agent_runtime::claude::hooks::forget(dir, &record.thread_id);
    }
    remove(&record.thread_id)
}

/// The Threads with a record, here or of a move, which a prune keeps the rows of.
pub fn threads() -> std::result::Result<Vec<ThreadId>, String> {
    let mut threads = crate::remote::moving::threads()?;
    threads.extend(records()?.into_iter().map(|(id, _)| id));
    Ok(threads)
}

/// The agent of `record` is gone: give its Thread back what a Resume reads, and drop the record.
/// The record goes last, so a crash between the two leaves both.
fn settle(store: &Store, record: &Record) -> std::result::Result<(), String> {
    if let Some(launch) = &record.launched()? {
        let row = store
            .get_thread(&record.thread_id)
            .map_err(|e| e.to_string())?;
        if row.is_some_and(|row| row.launch.is_none()) {
            store
                .set_thread_launch(&record.thread_id, Some(launch))
                .map_err(|e| e.to_string())?;
        }
    }
    forget(record)
}

// ------------------------------------------------------------------ what this window has

/// The held agents this window has.
pub struct Held {
    entries: Mutex<HashMap<ThreadId, Arc<Entry>>>,
    /// Which build this is, once it was asked for.
    build: Mutex<Option<std::result::Result<String, String>>>,
    /// This program's file as it was at start, which a replacement under its name is not.
    program: std::result::Result<File, String>,
    /// The program a holder runs, which is this one.
    tervin: Mutex<PathBuf>,
    /// The Threads being taken back.
    taking: Mutex<HashSet<ThreadId>>,
    /// See [`Self::only_kept`].
    only_kept: Mutex<Option<PathBuf>>,
    /// This Tervin's share of [`open_lock`].
    open: watch::Sender<Open>,
}

/// Where an open Tervin's share of the lock stands.
enum Open {
    /// Never asked for, as in a test.
    No,
    /// `tervin agent start` has it, for as long as it starts one.
    Waits,
    /// Kept until this process ends.
    Yes(#[allow(dead_code, reason = "held, not read")] File),
}

struct Entry {
    record: Mutex<Record>,
    /// Whether every event this window will read of it has been read and stored.
    drained: watch::Sender<bool>,
}

fn this_program() -> PathBuf {
    let program = std::env::current_exe().unwrap_or_else(|_| PathBuf::from("tervin"));
    program.canonicalize().unwrap_or(program)
}

impl Default for Held {
    fn default() -> Self {
        let program = this_program();
        Self {
            entries: Mutex::default(),
            build: Mutex::default(),
            program: File::open(&program).map_err(|e| e.to_string()),
            tervin: Mutex::new(program),
            taking: Mutex::default(),
            only_kept: Mutex::default(),
            open: watch::channel(Open::No).0,
        }
    }
}

impl Held {
    /// Hold agents with another program than this one: a test's own binary is no holder.
    pub fn through(&self, tervin: PathBuf) {
        *self.tervin.lock() = tervin;
    }

    /// This process launches one agent, in a worktree of `repo`, and ends (#1034): one that cannot
    /// be left running, or that another repository was found for since, is told nothing.
    pub fn only_kept(&self, repo: PathBuf) {
        *self.only_kept.lock() = Some(repo);
    }

    pub(crate) fn is_only_kept(&self) -> bool {
        self.only_kept.lock().is_some()
    }

    /// Why an agent working at `placement` is not to be started by this process, if it is not.
    pub(crate) fn misplaced(&self, placement: &ThreadPlacement) -> Option<&'static str> {
        let only = self.only_kept.lock();
        let repo = only.as_ref()?;
        let cut_from = placement.worktree()?.repo.canonicalize().ok();
        (cut_from.as_ref() != Some(repo)).then_some(
            "Another repository was found there than the one your rules were asked about.",
        )
    }

    /// The agents this process holds.
    pub(crate) fn threads(&self) -> Vec<ThreadId> {
        self.entries.lock().keys().cloned().collect()
    }

    /// Be another build, for a test: this one has only its own.
    pub fn as_build(&self, build: &str) {
        *self.build.lock() = Some(Ok(build.into()));
    }

    /// Which build of Tervin this is, by what its program holds: the version is the same for every
    /// build between two releases. Said by its holders, and compared by a build from before
    /// `hold::PROTOCOL` 2, which goes on with its own alone.
    /// **Blocking**, the first time: it reads the program once.
    fn build(&self) -> std::result::Result<String, String> {
        let read = || {
            let mut program = self.program.as_ref().map_err(String::clone)?;
            let (mut sum, mut piece) = (Sha256::new(), vec![0; 1 << 20]);
            program.rewind().map_err(|e| e.to_string())?;
            loop {
                match program.read(&mut piece).map_err(|e| e.to_string())? {
                    0 => break,
                    n => sum.update(&piece[..n]),
                }
            }
            let sum: String = sum.finalize().iter().map(|b| format!("{b:02x}")).collect();
            Ok(format!("{}-{sum}", env!("CARGO_PKG_VERSION")))
        };
        (self.build.lock().get_or_insert_with(read).clone())
            .map_err(|why| format!("which build of Tervin this is could not be read: {why}"))
    }

    pub fn has(&self, thread: &ThreadId) -> bool {
        self.entries.lock().contains_key(thread)
    }

    fn keep(&self, record: Record) {
        self.entries.lock().insert(
            record.thread_id.clone(),
            Arc::new(Entry {
                record: Mutex::new(record),
                drained: watch::channel(false).0,
            }),
        );
    }

    fn entry(&self, thread: &ThreadId) -> Option<Arc<Entry>> {
        self.entries.lock().get(thread).cloned()
    }

    fn drop_entry(&self, thread: &ThreadId) {
        self.entries.lock().remove(thread);
    }
}

// ------------------------------------------------------------------ with Tervin closed

/// The lock every open Tervin shares and `tervin agent start` takes alone (#1034): so the command
/// never runs beside a window that would not hear of its agent, and one that opens meanwhile
/// waits for it before it looks for agents. The kernel drops it with the process.
fn open_lock() -> std::io::Result<File> {
    tervin_core::paths::create_private_dir(&dir())?;
    File::options()
        .create(true)
        .append(true)
        .mode(0o600)
        .open(dir().join("open"))
}

/// Where the program of the Tervin last opened is written down.
fn opened_program() -> PathBuf {
    dir().join("program")
}

/// Say that this Tervin is open, until its process ends, and which program it is.
pub fn opened(state: &Arc<AppState>) -> std::io::Result<()> {
    use std::os::unix::ffi::OsStrExt;
    let lock = open_lock()?;
    // The lock first: with the file below unwritten, no command may start one beside this window.
    if lock.try_lock_shared().is_ok() {
        state.held.open.send_replace(Open::Yes(lock));
    } else {
        state.held.open.send_replace(Open::Waits);
        let state = state.clone();
        std::thread::Builder::new()
            .name("tervin-open".into())
            .spawn(move || match lock.lock_shared() {
                Ok(()) => drop(state.held.open.send_replace(Open::Yes(lock))),
                Err(e) => {
                    tracing::warn!("this Tervin could not say that it is open: {e}");
                    state.held.open.send_replace(Open::No);
                }
            })?;
    }
    tervin_core::paths::write_private(&opened_program(), this_program().as_os_str().as_bytes())
}

/// Past what a `tervin agent start` under way may take for its launch and its hand-over. One that
/// takes longer is stopped or stuck, and the person is told what the agents wait for.
const ONE_STARTS: Duration = Duration::from_secs(180);

/// Make sure that no Tervin is open and that the one the person opens could take an agent back,
/// for as long as what this returns is kept.
pub fn closed() -> std::result::Result<File, String> {
    let nothing = |why: String| format!("{why} Nothing was started.");
    let unread =
        |e: std::io::Error| nothing(format!("Tervin could not tell whether it is open: {e}."));
    if !hold::SUPPORTED {
        return Err(nothing(
            "An agent can be kept running with Tervin closed on macOS alone.".into(),
        ));
    }
    let lock = open_lock().map_err(unread)?;
    match lock.try_lock() {
        Ok(()) => {}
        Err(std::fs::TryLockError::WouldBlock) => {
            return Err(nothing(
                "Tervin is open, or another `tervin agent start` has not ended yet. With Tervin \
                 open, start the agent there, or use `tervin ctl launch-task` for a Task on its \
                 board."
                    .into(),
            ))
        }
        Err(std::fs::TryLockError::Error(e)) => return Err(unread(e)),
    }
    use std::os::unix::ffi::OsStringExt;
    let program =
        match std::fs::read(opened_program()) {
            Ok(path) => PathBuf::from(std::ffi::OsString::from_vec(path)),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Err(nothing(
                "Open Tervin once first, so that it is known which Tervin takes the agent back."
                    .into(),
            )),
            Err(e) => return Err(unread(e)),
        };
    // Its holder would let in this program alone.
    if program != this_program() {
        return Err(nothing(format!(
            "This is not the Tervin you last opened, which could not take the agent back. Run \
             {} instead.",
            program.display()
        )));
    }
    Ok(lock)
}

/// Why [`quit`] did not leave the agent of `thread` running, as its record has it.
pub fn not_left(thread: &ThreadId) -> String {
    let record = match read(thread) {
        Ok(record) => record,
        Err(why) => {
            return format!(
                "The agent was started and could not be left running, and its record cannot be \
                 read ({why}). It may still be running."
            )
        }
    };
    // With no record at all, it was seen gone: only then is one removed.
    let why = (record.as_ref().and_then(|r| r.not_handed.clone()))
        .map(|why| format!(": {why}"))
        .unwrap_or_default();
    match record.is_none_or(|r| r.ended) {
        true => {
            format!("The agent was started and could not be left running, so it was ended{why}.")
        }
        false => format!(
            "The agent was started and could not be left running{why}. Tervin did not see it end: \
             look at `tervin agent list`."
        ),
    }
}

/// That the agent of `thread`, just let go, is there and nobody's.
pub async fn goes_on(thread: &ThreadId) -> std::result::Result<(), String> {
    let unsure = |why: String| {
        format!(
            "The agent {thread} was started, and Tervin could not tell whether it goes on: {why}. \
             Look at `tervin agent list`."
        )
    };
    let record = read(thread).map_err(unsure)?;
    let record = record.ok_or_else(|| unsure("it has no record".into()))?;
    match hold::look(&record.hold()).await {
        Ok((_, now)) if now.ended.is_some() => Err(format!(
            "The agent {thread} ended as soon as it was left alone. Open Tervin to read what it \
             said."
        )),
        Ok((_, now)) if now.owned_by.is_some() => Err(unsure("something else has it".into())),
        // Only a hand-over leaves one. Without it the holder is ending the agent.
        Ok((_, now)) if now.format.is_none() => Err(unsure("it was not handed over".into())),
        Ok(_) => Ok(()),
        Err(why) => Err(unsure(why)),
    }
}

/// End a held agent from a command line, and what to tell of it. Its record and its holder stay,
/// because what it did since Tervin closed is nowhere else until Tervin reads it. `named` is what a
/// person typed, so it is only ever compared.
pub async fn stop_closed(named: &str) -> std::result::Result<String, String> {
    let (_, record) = (records()?.into_iter())
        .find(|(id, _)| id.as_str() == named)
        .ok_or_else(|| {
            format!("No agent is kept running as `{named}`. `tervin agent list` names them.")
        })?;
    let record = record.map_err(|why| unreadable(&why, "it is not stopped"))?;
    let ended = match record.at() {
        At::Held
            if (hold::look(&record.hold()).await).is_ok_and(|(_, now)| now.ended.is_some()) =>
        {
            format!("{named} has already ended. Open Tervin to read what it did.")
        }
        At::Held => {
            end(&record, true).await?;
            format!("Stopped {named}. Open Tervin to read what it did.")
        }
        At::Gone => format!("{named} is not running."),
        at => return Err(told_lost(&record, &at).said),
    };
    Ok(format!(
        "{ended} Its worktree is left at {}.",
        record.worktree.display()
    ))
}

// ------------------------------------------------------------------ what may be held

/// Why a profile may not be kept running: its secret's address is Tervin's own, and ends with it.
pub fn refuse_secret(profile: &AgentProfile) -> Result<()> {
    if profile.keep_on_quit && !profile.secret_addresses.is_empty() {
        return Err(CommandError::new(
            "hold_secret",
            format!(
                "Profile `{}` uses a secret by a local address, and that address closes with \
                 Tervin, so its agent cannot go on without it. Turn one of the two off in \
                 Settings, Agent tools.",
                profile.name
            ),
        ));
    }
    Ok(())
}

/// [`refuse_secret`], and a runtime that cannot be held, for a profile about to be saved.
pub fn refuse_profile(state: &AppState, profile: &AgentProfile) -> Result<()> {
    refuse_secret(profile)?;
    if !profile.keep_on_quit {
        return Ok(());
    }
    let runtime = state.agents.read().get(&profile.runtime_id);
    let why = match runtime.map(|r| r.capabilities().hold) {
        Some(level) if level.is_usable() => return Ok(()),
        Some(level) => level.note().unwrap_or_default().to_string(),
        None => "Tervin has no adapter for it, so it runs in a pane.".into(),
    };
    Err(CommandError::new(
        "hold_unsupported",
        format!("Profile `{}` cannot be kept running: {why}", profile.name),
    ))
}

const ENDS_WITH_TERVIN: &str = "This agent ends when Tervin closes, although its profile says to \
     keep it running:";

/// What a Resume says under a profile that asks for its agents to be kept.
pub const NOT_RESUMED: &str = "This agent ends when Tervin closes, although its profile says to \
     keep it running: only a new Thread is kept, not one that was resumed.";

/// How this launch is to be held; `Err` is that it is not, with the sentence for a person who
/// asked for it.
pub fn wanted(
    state: &AppState,
    profile: &AgentProfile,
    runtime: &dyn AgentRuntime,
    request: &ThreadStartRequest,
    placement: &ThreadPlacement,
    thread: &ThreadId,
) -> std::result::Result<Hold, Option<String>> {
    if !profile.keep_on_quit || !request.by_hand {
        return Err(None);
    }
    let no = |why: &str| Err(Some(format!("{ENDS_WITH_TERVIN} {why}")));
    let level = runtime.capabilities().hold;
    if !level.is_usable() {
        return no(level.note().unwrap_or_default());
    }
    if request.resume_id.is_some() {
        return no("only a new Thread is kept, not one that goes on with an earlier session.");
    }
    if placement.worktree().is_none() {
        return no("it works in your own files, and only a Thread in its own worktree is kept.");
    }
    // Hexadecimal after its prefix, and inside the name a socket has room for.
    let id = thread.as_str().rsplit('_').next().unwrap_or_default();
    let short: String = id.chars().take(12).collect();
    let sockets = tervin_core::paths::socket_dir();
    if let Err(e) = tervin_core::paths::create_socket_dir(&sockets) {
        return no(&format!("its socket's folder could not be made: {e}."));
    }
    let build = match state.held.build() {
        Ok(build) => build,
        Err(why) => return no(&format!("{why}.")),
    };
    Ok(Hold {
        tervin: state.held.tervin.lock().clone(),
        client: this_program(),
        build,
        socket: sockets.join(format!("a-{short}.sock")),
        unattended: hold::UNATTENDED,
        recorded: None,
        reads: None,
    })
}

/// Write down a held agent, before it is sent anything. `Ok(Some(..))` is one that is not held
/// although it was asked to be, and why. An error is an agent to be ended: nobody would find it.
pub async fn begin(
    state: &AppState,
    profile: &AgentProfile,
    worktree: &ThreadWorktree,
    thread: &ThreadId,
    session: &dyn AgentSession,
    hold: Hold,
) -> std::result::Result<Option<String>, String> {
    let Some(agent) = session.held() else {
        let why = match profile.runtime_id.as_str() {
            agent_runtime::claude::RUNTIME_ID => {
                "Tervin keeps a Claude Code only where its Rules are installed as the gate, on \
                 2.1.295 or later, and where its profile's arguments name no session."
            }
            _ => {
                "it was not started over `codex app-server`, which is the only way Tervin can \
                 keep it."
            }
        };
        return Ok(Some(format!("{ENDS_WITH_TERVIN} {why}")));
    };
    let (holder, welcome) = hold::look(&hold).await?;
    if welcome.agent != agent {
        return Err("another agent is held under its name".into());
    }
    // Only what a Resume would hand back is kept: the runtime could put any text there.
    let session = (session.session_metadata().resume_id)
        .filter(|id| crate::commands::is_session_token(&profile.runtime_id, id))
        .ok_or("its runtime gave no id for the session")?;
    let record = Record {
        thread_id: thread.clone(),
        runtime_id: profile.runtime_id.clone(),
        profile_id: profile.id.clone(),
        session,
        worktree: worktree.path.clone(),
        build: hold.build,
        tervin: hold.tervin,
        client: hold.client,
        socket: hold.socket,
        holder: Process::read(holder)?,
        agent,
        owners: welcome.owners,
        launch: None,
        not_handed: None,
        ended: false,
        more: Default::default(),
    };
    let written = record.clone();
    tokio::task::spawn_blocking(move || turn().and_then(|_turn| written.write()))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| format!("where it is could not be written down: {e}"))?;
    state.held.keep(record);
    Ok(None)
}

/// Forget what [`begin`] wrote, for a launch that failed after it and whose agent is ended.
pub fn abandon(state: &AppState, thread: &ThreadId) {
    if let Some(entry) = state.held.entry(thread) {
        let agent = entry.record.lock().agent.clone();
        if agent_at(&agent) == At::Gone {
            state.held.drop_entry(thread);
            let _ = remove(thread);
        }
    }
}

// ------------------------------------------------------------------ who may touch one

/// Refuse `what` where a held agent may still be on `thread`, on `session` or in `folder` and is
/// not this window's, and where that agent leaves for or is on another machine (#1035). **Blocking**: the store and the
/// process table.
pub fn refuse(
    state: &AppState,
    what: &str,
    thread: Option<&ThreadId>,
    session: Option<&str>,
    folder: Option<&Path>,
) -> Result<()> {
    let unread = |why: String| CommandError::new("thread_held", format!("{why}, so {what}."));
    let ran_as: Vec<ThreadId> = match session {
        Some(session) => state.store.threads_of_session(session)?,
        None => Vec::new(),
    }
    .into_iter()
    .map(|t| t.id)
    .collect();
    let folder = folder.map(|f| f.canonicalize().unwrap_or_else(|_| f.to_path_buf()));
    crate::remote::moving::refusal(what, thread, session, &ran_as, folder.as_deref())?;
    for (id, record) in records().map_err(unread)? {
        // A worktree is named after its Thread, which a record that cannot be read still is.
        let inside = |folder: &PathBuf| match &record {
            Ok(record) => {
                let own = record.worktree.canonicalize();
                folder.starts_with(own.as_ref().unwrap_or(&record.worktree))
            }
            Err(_) => folder.iter().any(|part| part == id.as_str()),
        };
        let theirs = thread == Some(&id)
            || ran_as.contains(&id)
            || (record
                .as_ref()
                .is_ok_and(|r| Some(r.session.as_str()) == session))
            || folder.as_ref().is_some_and(inside);
        if theirs && !state.threads.read().contains_key(&id) {
            still_there(&state.store, &record, what)?;
        }
    }
    Ok(())
}

/// Refuse to delete the record of `thread`, or of any, while a held agent may come back to it:
/// this window's too. What it returns is kept until the deletion is done.
pub fn refuse_forget(state: &AppState, thread: Option<&ThreadId>) -> Result<File> {
    let what = "its history is not deleted";
    let turn = turn().map_err(|e| {
        let why = "Tervin could not make sure that no agent is being kept";
        CommandError::new("thread_held", format!("{why}: {e}. Nothing was deleted."))
    })?;
    crate::remote::moving::refuse_forget(thread, what)?;
    let records = records().map_err(|why| {
        CommandError::new("thread_held", format!("{why}, so nothing was deleted."))
    })?;
    for (id, record) in records {
        if thread.is_none_or(|t| t == &id) {
            still_there(&state.store, &record, what)?;
        }
    }
    Ok(turn)
}

/// Why the worktree or files of `thread` are not to be touched, if a held agent may be in them or
/// they are what stayed of one that moved.
pub fn holding(thread: &ThreadId) -> Option<String> {
    let what = "its files are left as they are";
    if let Some(why) = crate::remote::moving::holding(thread, what) {
        return Some(why);
    }
    match read(thread) {
        Ok(None) => None,
        Ok(Some(record)) => said_of(&record.at(), &record, what),
        Err(why) => Some(unreadable(&why, what)),
    }
}

fn unreadable(why: &str, what: &str) -> String {
    format!(
        "Tervin kept an agent running here and cannot read where it is ({why}), so {what}. It may \
         still be running."
    )
}

fn said_of(at: &At, record: &Record, what: &str) -> Option<String> {
    let agent = record.agent.pid;
    match at {
        At::Gone => None,
        At::Held => Some(format!(
            "The agent of this Thread is kept running (process {agent}), so {what}. Stop the \
             Thread first, or go on with it in the Tervin that has it."
        )),
        At::Alone => Some(format!(
            "What held this Thread's agent is gone and the agent, process {agent}, is still \
             running, so {what}. End that process first."
        )),
        At::Unknown(why) => Some(format!(
            "Tervin could not tell whether this Thread's agent (process {agent}) is still running \
             ({why}), so {what}."
        )),
    }
}

fn still_there(
    store: &Store,
    record: &std::result::Result<Record, String>,
    what: &str,
) -> Result<()> {
    let refused = |said: String| Err(CommandError::new("thread_held", said));
    let record = match record {
        Ok(record) => record,
        Err(why) => return refused(unreadable(why, what)),
    };
    if let Some(said) = said_of(&record.at(), record, what) {
        return refused(said);
    }
    settle(store, record).or_else(|why| {
        refused(format!(
            "The agent of this Thread is gone, and what a Resume needs could not be put back \
             ({why}), so {what}."
        ))
    })
}

// ------------------------------------------------------------------ an answer

/// Whether an approval of what a held agent asked may be given now: the rules it would meet are
/// read again, those another Tervin saved included, and each must be readable.
pub fn rules_now(
    state: &AppState,
    ground: Option<&rules_engine::Ground>,
) -> std::result::Result<(), String> {
    crate::state::read_rules_again(&state.store, &state.rules)?;
    if let Some(ground) = ground {
        crate::project_rules::meet_all(&state.rules, &state.recorder, ground)?;
    }
    Ok(())
}

// ------------------------------------------------------------------ letting go

/// Let go of every held agent, side by side, within `within` in all. One that cannot be let go
/// with its record whole is ended, as an agent that is not held is, and the next window is told
/// why. How many go on.
pub async fn quit(state: &Arc<AppState>, within: Duration) -> usize {
    let held: Vec<_> = {
        let entries = state.held.entries.lock();
        entries
            .iter()
            .map(|(id, e)| (id.clone(), e.clone()))
            .collect()
    };
    if held.is_empty() {
        return 0;
    }
    // The last fifth is for ending what could not be let go.
    let by = Instant::now() + within * 4 / 5;
    let ended_by = Instant::now() + within;
    // A Stop or a Resume under way ends first, or this gives up on the hand-over.
    let alone = tokio::time::timeout_at(by, state.verdicts.lock()).await;
    let free = alone.is_ok();
    let mut going = tokio::task::JoinSet::new();
    for (id, entry) in held {
        let state = state.clone();
        going.spawn(async move {
            let let_go = match free {
                true => let_go(&state, &id, &entry, by).await,
                false => Err("Tervin was still busy with another Thread".into()),
            };
            let Err(why) = let_go else { return true };
            tracing::warn!("a held agent was not let go: {why}");
            // What the hand-over was writing when it was given up is waited out here, and kept.
            let write = |ended: bool| {
                let (entry, why) = (entry.clone(), why.clone());
                tokio::task::spawn_blocking(move || {
                    let mut record = entry.record.lock();
                    record.not_handed = Some(why);
                    record.ended = ended;
                    if let Err(e) = record.write() {
                        tracing::warn!("why it was not let go could not be written down: {e}");
                    }
                })
            };
            let session = state.threads.read().get(&id).map(|t| t.session.clone());
            let _ = tokio::time::timeout_at(ended_by, async {
                let ending = async {
                    match session {
                        Some(session) => session.shutdown_and_wait().await.is_ok(),
                        None => false,
                    }
                };
                let (_, ended) = tokio::join!(write(false), ending);
                if ended {
                    let _ = write(true).await;
                }
            })
            .await;
            state.holds.not_left(&id);
            false
        });
    }
    let mut go_on = 0;
    while let Some(done) = going.join_next().await {
        go_on += usize::from(done.unwrap_or(false));
    }
    go_on
}

/// `Ok` from the moment the hand-over itself is sent: from there its holder decides, and the next
/// window asks it.
async fn let_go(
    state: &Arc<AppState>,
    id: &ThreadId,
    entry: &Arc<Entry>,
    by: Instant,
) -> std::result::Result<(), String> {
    let session = (state.threads.read().get(id).map(|t| t.session.clone()))
        .ok_or("this window has no session for it")?;
    let ready = async {
        // Each answer already given is sent first, and none is taken after.
        state.holds.leave(id).await;
        let kept = session.detach().await.map_err(|e| e.to_string())?;
        // Read to its end by the drain, which stores as it reads.
        let mut drained = entry.drained.subscribe();
        let _ = drained.wait_for(|drained| *drained).await;
        // Every row queued before this one has been attempted once it runs.
        let _ = state.recorder.attempted(|_| ()).await;
        let carried = state.agent_blocks.carry(id);
        let host = serde_json::to_value(carried).map_err(|e| e.to_string())?;
        // The one it is in now, which its runtime can have changed since the launch.
        let runs = session.session_metadata().resume_id;
        let (store, id, entry) = (state.store.clone(), id.clone(), entry.clone());
        // The record is this task's until it is done, given up on or not: whoever writes it next
        // waits for it, and starts from what it wrote.
        tokio::task::spawn_blocking(move || {
            let mut record = entry.record.lock();
            let row = store.get_thread(&id).map_err(|e| e.to_string())?;
            // After the database was free, so a row still being written by hand has been tried.
            if store.has_unstored(&id) {
                return Err("something it did could not be stored".to_string());
            }
            let launch = row.ok_or("its Thread is not in the record")?.launch;
            let launch = launch.ok_or("how it was launched is not on record")?;
            let runs = runs.filter(|id| crate::commands::is_session_token(&record.runtime_id, id));
            let moved = Record {
                session: runs.unwrap_or_else(|| record.session.clone()),
                launch: Some(serde_json::to_value(launch).map_err(|e| e.to_string())?),
                ..record.clone()
            };
            moved.write().map_err(|e| e.to_string())?;
            *record = moved;
            store
                .set_thread_launch(&id, None)
                .map_err(|e| e.to_string())
        })
        .await
        .map_err(|e| e.to_string())??;
        Ok::<_, String>((kept, host))
    };
    let (kept, host) = tokio::time::timeout_at(by, ready)
        .await
        .unwrap_or_else(|_| Err("it took too long to store what it had done".into()))?;
    // An answer that was lost is not a refusal, so it does not end the agent.
    match tokio::time::timeout_at(by, session.hand_over(kept, host)).await {
        Ok(Ok(true)) => {}
        Ok(Err(e)) => return Err(format!("what holds it did not take it over: {e}")),
        Ok(Ok(false)) | Err(_) => {
            tracing::warn!("a held agent was let go and its holder has not said so")
        }
    }
    Ok(())
}

/// Every event of `thread` this window will read has been read and stored.
pub fn drained(state: &AppState, thread: &ThreadId) {
    if let Some(entry) = state.held.entry(thread) {
        entry.drained.send_replace(true);
        // Not at a quit, where the agent goes on; and where it does not, the record says why.
        if !state.holds.is_leaving(thread) {
            stopped(state, thread);
        }
    }
}

/// Drop the record of this window's `thread` if its agent is seen to be gone.
pub fn stopped(state: &AppState, thread: &ThreadId) {
    let Some(entry) = state.held.entry(thread) else {
        return;
    };
    let record = entry.record.lock().clone();
    if agent_at(&record.agent) == At::Gone {
        state.held.drop_entry(thread);
        if let Err(e) = forget(&record) {
            tracing::warn!("the record of an agent that ended could not be removed: {e}");
        }
    }
}

// ------------------------------------------------------------------ coming back

/// Where a held Thread stands, for the window.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Standing {
    /// This window has it, and it went on meanwhile.
    Back,
    /// It was not let go at the last quit, and is not running.
    Ended,
    /// What held it is gone. Nothing saw the agent end.
    Lost,
    OtherTervin,
    OtherBuild,
    /// Left where it is, for the reason said.
    Kept,
}

#[derive(Debug, Clone, Serialize)]
pub struct Told {
    pub thread_id: ThreadId,
    pub standing: Standing,
    pub said: String,
    /// Whether Stop may end it from here.
    pub can_stop: bool,
    /// Whether its agent is gone and what a Resume reads is back on its row.
    pub can_resume: bool,
    /// Whether something that was not a Tervin this record knows of had the agent meanwhile.
    pub others: bool,
}

/// An agent taken back and not yet registered.
pub struct Back {
    pub thread: Thread,
    pub profile: AgentProfile,
    pub placement: ThreadPlacement,
    pub launched: LaunchedSession,
    /// How many times it was taken since a Tervin last had it.
    pub others: u32,
}

/// What a lost holder leaves, said of the agent it held. Never that it ended.
pub fn lost(state: &AppState, thread: &ThreadId) -> Option<Told> {
    let entry = state.held.entry(thread)?;
    let record = entry.record.lock().clone();
    Some(told_lost(&record, &agent_at(&record.agent)))
}

fn told_lost(record: &Record, agent: &At) -> Told {
    let pid = record.agent.pid;
    let said = match agent {
        At::Alone | At::Held => format!(
            "Lost: what held this agent is gone, and the agent is still running as process {pid}. \
             Tervin cannot reach it, and does not end a process it no longer holds. End it \
             yourself before you go on with this Thread."
        ),
        At::Gone => "Lost: what held this agent is gone, and the agent is not running. Tervin did \
             not see what became of it."
            .into(),
        At::Unknown(why) => format!(
            "Lost: what held this agent is gone, and Tervin could not tell whether the agent \
             (process {pid}) is still running: {why}."
        ),
    };
    Told {
        thread_id: record.thread_id.clone(),
        standing: Standing::Lost,
        said,
        can_stop: false,
        can_resume: false,
        others: false,
    }
}

const WENT_ON: &str = "This agent went on while Tervin was closed.";

/// Look for every agent an earlier Tervin left running, take back those that are this one's, and
/// give each to `register` as soon as it is back: side by side, so that one whose holder is slow
/// holds up no other. Asked again it answers for what is not back yet.
pub async fn take_back<F>(
    state: &Arc<AppState>,
    register: impl Fn(Back) -> F + Clone + Send + 'static,
) -> Result<Vec<Told>>
where
    F: std::future::Future<Output = Result<()>> + Send,
{
    let mut open = state.held.open.subscribe();
    let settled = open.wait_for(|open| !matches!(open, Open::Waits));
    tokio::pin!(settled);
    if tokio::time::timeout(ONE_STARTS, &mut settled)
        .await
        .is_err()
    {
        state.notice(
            "`tervin agent start` is still running in a terminal, and the agents kept running are \
             taken back once it ends.",
        );
        // With no end: an agent it starts after this looked would be nobody's.
        let _ = settled.await;
    }
    let records =
        blocking(|| records().map_err(|why| CommandError::new("holds_unreadable", why))).await?;
    let mut going = tokio::task::JoinSet::new();
    for (id, record) in records {
        if !state.held.taking.lock().insert(id.clone()) {
            continue;
        }
        let (host, register) = (state.clone(), register.clone());
        going.spawn(async move {
            let (held, taken) = (host.clone(), id.clone());
            let _taking = OnDrop(Some(move || {
                held.held.taking.lock().remove(&taken);
            }));
            // Asked once it is this call's: one an earlier call was taking is registered by now.
            if host.threads.read().contains_key(&id) {
                return None;
            }
            Some(told_of(&host, &id, record, register).await)
        });
    }
    let mut all = Vec::new();
    while let Some(told) = going.join_next().await {
        all.extend(told.map_err(|e| CommandError::new("holds_unreadable", e))?);
    }
    Ok(all)
}

async fn told_of<F>(
    state: &Arc<AppState>,
    id: &ThreadId,
    record: std::result::Result<Record, String>,
    register: impl Fn(Back) -> F,
) -> Told
where
    F: std::future::Future<Output = Result<()>>,
{
    let told = |standing, said: String, can_stop| Told {
        thread_id: id.clone(),
        standing,
        said,
        can_stop,
        can_resume: false,
        others: false,
    };
    let record = match record {
        Ok(record) => record,
        Err(why) => {
            let said = unreadable(&why, "it is left as it is");
            return told(Standing::Kept, said, false);
        }
    };
    // Asked of one that is there: with its holder gone, what is said is what became of it.
    if let (Some(why), Now::Running) = (record.elsewhere(), record.holder.now()) {
        return told(Standing::Kept, why, false);
    }
    let back = match one(state, &record).await {
        Ok(Some(back)) => back,
        Ok(None) => return gone(state, record).await,
        Err((standing, why)) => {
            // Said before the press: Stop reads it if it can, and ends both either way.
            let loses = match standing {
                Standing::OtherTervin => return told(standing, why, false),
                Standing::OtherBuild => {
                    "Stopping it from here loses what it printed since Tervin closed."
                }
                _ => {
                    "If you stop it from here and Tervin still cannot read what it printed since \
                     Tervin closed, that is lost."
                }
            };
            return told(standing, format!("{why} {loses}"), true);
        }
    };
    let others = back.others;
    if let Err(e) = register(back).await {
        return told(Standing::Kept, e.message, true);
    }
    let mut told = told(Standing::Back, WENT_ON.into(), true);
    if others > 0 {
        told.others = true;
        told.said = format!(
            "{WENT_ON} Something else took it over meanwhile ({others} times), and may have \
             answered what it asked. Look at what it did before you go on."
        );
    }
    told
}

/// What is said of a record whose holder is not there.
async fn gone(state: &AppState, record: Record) -> Told {
    let store = state.store.clone();
    let agent = record.agent.clone();
    let at = tokio::task::spawn_blocking(move || agent_at(&agent))
        .await
        .unwrap_or_else(|e| At::Unknown(e.to_string()));
    let mut told = told_lost(&record, &at);
    if at == At::Gone {
        told.said = match (&record.not_handed, &record.launch) {
            (Some(why), _) if record.ended => {
                told.standing = Standing::Ended;
                format!("Tervin ended this agent when it closed: {why}.")
            }
            (Some(why), _) => format!(
                "Tervin did not let this agent go on when it closed: {why}. It is no longer \
                 running, and Tervin did not see it end."
            ),
            // Never let go: its holder ends an agent whose Tervin goes without a word.
            (None, None) => "Tervin closed without letting this agent go on. It is no longer \
                 running, and Tervin did not see it end."
                .into(),
            (None, Some(_)) => told.said,
        };
        let settled = tokio::task::spawn_blocking(move || settle(&store, &record)).await;
        match settled.unwrap_or_else(|e| Err(e.to_string())) {
            Ok(()) => told.can_resume = true,
            Err(why) => told.said.push_str(&format!(
                " What a Resume needs could not be written back: {why}."
            )),
        }
    }
    told
}

/// How long one agent may take to come back. Its holder says it is caught up within half a minute,
/// whatever the agent prints, and this is past that.
const COMES_BACK: Duration = Duration::from_secs(60);

/// Take one agent back. `Ok(None)` is one whose holder is not there. An error leaves the agent
/// as it was, held and unanswered.
async fn one(
    state: &Arc<AppState>,
    record: &Record,
) -> std::result::Result<Option<Back>, (Standing, String)> {
    let id = &record.thread_id;
    let kept = |why: String| {
        (
            Standing::Kept,
            format!("{why} Its agent is left as it was."),
        )
    };
    // Its holder alone: what became of the agent without one is `gone`'s to say.
    match record.holder.now() {
        Now::Running => {}
        Now::Gone => return Ok(None),
        Now::Unknown(why) => {
            return Err(kept(format!(
                "Tervin could not tell whether what holds this agent is still there: {why}."
            )))
        }
    }
    let hold = record.hold();
    let (_, welcome) = hold::look(&hold)
        .await
        .map_err(|why| kept(format!("This agent could not be reached: {why}.")))?;
    if welcome.agent != record.agent {
        return Err(kept(
            "Another process answers for this agent than the one Tervin started.".into(),
        ));
    }
    if let Some(owner) = welcome.owned_by {
        return Err((
            Standing::OtherTervin,
            format!("Another Tervin (process {owner}) has this agent. Go on with it there."),
        ));
    }
    if let Some(why) = welcome.out_of_reach() {
        return Err((Standing::OtherBuild, why.into()));
    }
    let others = welcome.owners.saturating_sub(record.owners);

    let (host, stored) = (state.clone(), record.clone());
    let found = blocking(move || {
        let id = &stored.thread_id;
        let thread = (host.store.get_thread(id)?).ok_or_else(|| {
            CommandError::new("no_such_thread", "This Thread is not in Tervin's record.")
        })?;
        let launch = (stored.launched())
            .map_err(|why| {
                CommandError::new("hold_unrecorded", format!("This agent is left: {why}."))
            })?
            .or_else(|| thread.launch.clone())
            .ok_or_else(|| {
                CommandError::new(
                    "hold_unrecorded",
                    "How this agent was launched is not on record.",
                )
            })?;
        let placement = crate::commands::resume_placement(&host.git, &thread, &launch)?;
        Ok((thread, launch, placement))
    });
    let (thread, launch, placement) = found.await.map_err(|e| kept(e.message))?;
    let runtime = state.agents.read().get(&record.runtime_id);
    let Some(runtime) = runtime else {
        return Err(kept(format!(
            "Tervin has no adapter for `{}`.",
            record.runtime_id
        )));
    };

    // Before the agent is read, because what it asked is decided against both.
    if let Some(worktree) = placement.worktree() {
        (state.placing.write()).insert(id.clone(), worktree.clone());
    }
    let cwd = placement.cwd().to_path_buf();
    state.starting.write().insert(id.clone(), cwd.clone());
    let undo = || {
        state.starting.write().remove(id);
        state.placing.write().remove(id);
        state.held.drop_entry(id);
    };
    let (host, thread_id, at) = (state.clone(), id.clone(), cwd.display().to_string());
    let rules = tokio::task::spawn_blocking(move || {
        let ground = host.ground_for(Some(&thread_id), &at);
        rules_now(&host, Some(&ground))
    })
    .await
    .unwrap_or_else(|e| Err(e.to_string()));
    if let Err(why) = rules {
        undo();
        return Err(kept(format!(
            "The rules this agent is held to could not be read: {}.",
            why.trim_end_matches('.')
        )));
    }

    state.held.keep(Record {
        not_handed: None,
        ended: false,
        // This take is one more.
        owners: welcome.owners + 1,
        ..record.clone()
    });
    let mut config = LaunchConfig::new(id.clone(), cwd.display().to_string());
    config.project = launch.project.clone();
    config.model = launch.model.clone();
    config.task_title = Some(thread.task_title.clone());
    config.hold = Some(hold);
    let taken = tokio::time::timeout(COMES_BACK, runtime.take_back(config)).await;
    let (launched, host) = match taken {
        Ok(Ok(taken)) => taken,
        Ok(Err(e)) => {
            undo();
            return not_taken(record, welcome.owners, e.to_string()).await;
        }
        // Its holder ends an agent whose Tervin goes without a word, as this one just did.
        Err(_) => {
            undo();
            let said = "What holds this agent stopped answering while Tervin took it back, so \
                 Tervin let go of it, which ends the agent. Tervin did not see it end.";
            return Err((Standing::Lost, said.into()));
        }
    };
    let rows = state.recorder.rows();
    match serde_json::from_value(host) {
        Ok(carried) => state.agent_blocks.restore(id, carried),
        Err(e) => {
            tracing::warn!("a held agent's commands in flight could not be read: {e}");
            rows.not_stored(id);
        }
    }
    // The row before the file, so a crash between the two leaves the launch record in both.
    let (store, entry) = (state.store.clone(), state.held.entry(id));
    let written = tokio::task::spawn_blocking(move || {
        let Some(entry) = entry else { return Ok(()) };
        let mut record = entry.record.lock();
        (store.set_thread_launch(&record.thread_id, Some(&launch))).map_err(|e| e.to_string())?;
        let back = Record {
            launch: None,
            ..record.clone()
        };
        back.write().map_err(|e| e.to_string())?;
        *record = back;
        Ok::<_, String>(())
    });
    if let Err(why) = written.await.unwrap_or_else(|e| Err(e.to_string())) {
        tracing::warn!("a held agent taken back could not be written down: {why}");
        rows.not_stored(id);
    }
    let profile = state.profile(Some(&record.profile_id)).unwrap_or_else(|| {
        // Since deleted. The agent runs as what it was, and is only named here.
        AgentProfile {
            id: record.profile_id.clone(),
            name: thread.agent.display_name.clone(),
            runtime_id: record.runtime_id.clone(),
            ..AgentProfile::default_claude()
        }
    });
    Ok(Some(Back {
        thread,
        profile,
        placement,
        launched,
        others,
    }))
}

/// What is known of an agent that was not taken back, for `why`. Only a holder that still answers,
/// and that nobody has taken since it was looked at, has it as it was.
async fn not_taken(
    record: &Record,
    owners: u32,
    why: String,
) -> std::result::Result<Option<Back>, (Standing, String)> {
    let why = format!("This agent could not be taken back: {why}.");
    match hold::look(&record.hold()).await {
        Ok((_, now)) if now.owned_by.is_none() && now.owners == owners => Err((
            Standing::Kept,
            format!("{why} Its agent is left as it was."),
        )),
        _ if record.holder.now() == Now::Gone => Ok(None),
        _ => Err((
            Standing::Kept,
            format!("{why} Tervin could not tell whether the agent goes on."),
        )),
    }
}

// ------------------------------------------------------------------ Stop

/// Stop a held agent this window does not have, or cannot reach: any build's, but never one another
/// Tervin has open, which its holder refuses. `Ok` where there is nothing held, or where Stop goes
/// on as for any other Thread: so too once what it printed was read, and `register` has it.
pub async fn stop<F>(
    state: &Arc<AppState>,
    thread: &ThreadId,
    register: impl Fn(Back) -> F,
) -> Result<()>
where
    F: std::future::Future<Output = Result<()>>,
{
    let refused = |said: String| CommandError::new("thread_stop", said);
    let id = thread.clone();
    let found = blocking(move || {
        // A Stop forgets how it was started, which is what a move that fails is carried on by.
        crate::remote::moving::refuse_forget(Some(&id), "it is not stopped here")?;
        let record = read(&id).map_err(|why| {
            CommandError::new("thread_stop", unreadable(&why, "it is not stopped"))
        })?;
        Ok(record.map(|record| {
            let at = record.at();
            (record, at)
        }))
    });
    let Some((record, at)) = found.await? else {
        return Ok(());
    };
    match at {
        At::Held => {
            // Nothing takes it back while this does.
            if !state.held.taking.lock().insert(thread.clone()) {
                return Err(refused(
                    "This agent is being taken back. Stop it once it is back.".into(),
                ));
            }
            let _taking = OnDrop(Some(|| {
                state.held.taking.lock().remove(thread);
            }));
            if state.held.has(thread) {
                return Ok(());
            }
            if let Some(back) = ended_and_read(state, &record).await.map_err(refused)? {
                return register(back).await;
            }
        }
        At::Gone => {
            // Nothing is left to end, and its session here would answer that it lost it.
            state.threads.write().remove(thread);
        }
        At::Alone | At::Unknown(_) => return Err(refused(told_lost(&record, &at).said)),
    }
    state.held.drop_entry(thread);
    blocking(move || forget(&record).map_err(|e| CommandError::new("thread_stop", e))).await
}

/// End an agent no Tervin has and take back what it printed (#1049). `None` where this build could
/// not read that, which the person was told before the press: it is gone with the holder then.
async fn ended_and_read(
    state: &Arc<AppState>,
    record: &Record,
) -> std::result::Result<Option<Back>, String> {
    if let Some(why) = record.elsewhere() {
        return Err(why);
    }
    // A holder that speaks another protocol is told `Stop` and nothing else.
    let speaks = hold::look(&record.hold()).await;
    if speaks.is_ok_and(|(_, now)| now.out_of_reach().is_none()) {
        // One from before `End` refuses it. Its agent is taken back running, and stopped as any is.
        if let Err(why) = end(record, true).await {
            tracing::warn!("a held agent is read before it was seen to end: {why}");
        }
        match one(state, record).await {
            Ok(Some(back)) => return Ok(Some(back)),
            Ok(None) => {}
            Err((_, why)) => tracing::warn!("what a stopped agent printed was not read: {why}"),
        }
    }
    end(record, false).await.map(|()| None)
}

/// End the agent of `record`, which no Tervin has open: its holder refuses one that has. With
/// `keep`, what it printed and its ending wait there for the Tervin that takes it back.
async fn end(record: &Record, keep: bool) -> std::result::Result<(), String> {
    if let Some(why) = record.elsewhere() {
        return Err(why);
    }
    let ended = match keep {
        true => hold::end_unread(&record.hold()).await,
        false => hold::stop_unowned(&record.hold()).await,
    };
    let ended = ended.map_err(|why| format!("This agent was not stopped: {why}."))?;
    match ended.left {
        true => Err(format!(
            "The agent ended, and something it started (process group {}) is still running or \
             could not be checked. Its worktree is kept.",
            record.agent.pid
        )),
        false => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_build_is_told_by_what_its_program_holds_and_not_by_its_size_or_time() {
        let dir = tempfile::tempdir().unwrap();
        let program = dir.path().join("tervin");
        let of = |bytes: &str| {
            std::fs::write(&program, bytes).unwrap();
            Held {
                program: File::open(&program).map_err(|e| e.to_string()),
                ..Held::default()
            }
        };
        let (one, same) = (of("one").build().unwrap(), of("one").build().unwrap());
        assert_eq!(one, same);
        assert_ne!(one, of("two").build().unwrap());
        // Replaced under its name while it runs, as an update does.
        let running = of("one");
        std::fs::write(dir.path().join("new"), "two").unwrap();
        std::fs::rename(dir.path().join("new"), &program).unwrap();
        assert_eq!(running.build().unwrap(), one);
        let unread = Held {
            program: Err("gone".into()),
            ..Held::default()
        };
        assert!(unread.build().is_err());
    }
}
