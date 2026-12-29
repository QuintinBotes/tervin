//! Sidecars: programs a project's `.tervin/sidecars.toml` asks Tervin to keep running (spec 041).
//!
//! `block-engine`'s `sidecar_file.rs` reads the file and starts nothing. This module is the only
//! place a declared sidecar becomes a process, and it does so only on a person's press, and only
//! when three things hold at that moment and keep holding while it runs:
//!
//! 1. consent is `Given` for the digest of the `.tervin/` read the declaration came from (SC-001);
//! 2. external control is on, because a sidecar speaks over the control socket (owner, T023);
//! 3. Tervin Rules allowed its command line as the actor `sidecar “<name>”`. A hold is put to the
//!    person on the approval sheet, once only, since a person pressed Start and is present.
//!
//! The process is spawned from the values parsed from the read that was consented to, never from a
//! second read, so a rewrite between the check and the spawn cannot change what starts. While it
//! runs, the same checks run again every [`CHECK_EVERY`]: a `git pull` that changes a byte under
//! `.tervin/`, a withdrawn consent, the switch turned off or another project opened stops it and
//! says which. A restart after a failure asks Rules again, holding nothing: nobody pressed anything.
//!
//! **The repository's own files.** A `command`, or an argument, that names a file inside the
//! project is a program whose bytes `.tervin/`'s digest does not cover. Each such file is hashed
//! and listed on the row before Start is pressed; the press carries back the hashes it was shown,
//! and a file whose bytes differ is refused before the spawn, before each restart, and stops a
//! running sidecar within [`CHECK_EVERY`]. What is not bound: files the program reads after it
//! starts, and a rewrite in the instant between the last hash and the `exec`.
//!
//! **Identity.** Each launch is handed a fresh 32-byte nonce in `TERVIN_SIDECAR_TOKEN` and the
//! socket path in `TERVIN_CTL_SOCKET`. A request carrying a live nonce came from the process Tervin
//! started or from one it gave the nonce to, so the socket also walks the caller up to the process
//! recorded here at the spawn, under either access mode (`ctl::descends`). The nonce lives in memory
//! only and is forgotten the moment its process is seen to exit.
//!
//! **An extension's program** (spec 058) runs on the same machine under [`Owner::Person`], from a
//! table of its own that no project change touches. What differs is asked of the owner here;
//! `extension_program.rs` holds its declaration and every call it makes on the socket.
//!
//! The process-group lifecycle (spawn, SIGTERM then SIGKILL to the group, reaping under one lock)
//! is `proofmesh_watch.rs`'s, which spec 041's first sidecar already ships.

use std::collections::{HashMap, VecDeque};
use std::io::{BufRead, BufReader, Read};
use std::os::unix::process::CommandExt;

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use terminal_core::process::ChildProcess;

pub use agent_runtime::runtime::FormReply as FormAnswer;
use agent_runtime::runtime::{
    check_form, check_form_field_name, FormField as Field, FormFieldKind as FieldKind,
};
use block_engine::extension::{Ask, Confinement};
use block_engine::sidecar_file::{Restart, Sidecar};
use parking_lot::Mutex;
use rules_engine::{ActionContext, ActionKind, ApprovalScope, Decision};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};

use tervin_work::findings::{self, ReviewFinding, Side};
use tervin_work::{FindingState, KeptFinding, TaskStatus};

use crate::macos::notify::program::{clean_text, clean_to};
use crate::state::{AppState, Consent, HeldAnswer};

/// The first wait before a restart: a crash on start is usually a missing file, and an immediate
/// retry repeats it (FR-004).
const RESTART_FIRST: Duration = Duration::from_secs(1);
/// The longest wait: a person watching will not wait longer to see a second attempt (FR-004).
const RESTART_CEILING: Duration = Duration::from_secs(60);
/// Five failed starts inside ten minutes stop it: five separates a flaky start from a broken one,
/// and ten minutes is long enough that a slow dependency has come up (FR-004).
const FAILURE_LIMIT: usize = 5;
const FAILURE_WINDOW: Duration = Duration::from_secs(600);
/// What is kept of what it prints, per sidecar: about a thousand lines, enough to read a crash, and
/// bounded because the writer is untrusted (FR-005).
pub const LOG_RING_BYTES: usize = 64 * 1024;
/// How long a stopped sidecar has to end before its group is killed.
const GRACE: Duration = Duration::from_secs(3);
/// How often a running sidecar's consent, the switch and the open project are read again. A pull
/// that rewrites `.tervin/` stops it within this.
const CHECK_EVERY: Duration = Duration::from_secs(2);
/// How long the spawn of a confined program may take, with a Stop waiting for it. It has a `pre_exec`,
/// and such a spawn can wait for as long as an unrelated child lives (`binaries::spawn_whole`).
const SPAWN_FOR: Duration = Duration::from_secs(10);
/// How long a held launch waits for the person: the socket's own wait for a held command.
const HOLD_FOR: Duration = Duration::from_secs(10 * 60);
/// The most of one printed line read at once.
const MAX_LINE_BYTES: u64 = 16 * 1024;

/// US1.4, word for word.
pub const CONTROL_OFF: &str =
    "Sidecars speak over the control socket. Turn on external control under Settings, in Bridge.";
const UNASKED: &str = "You have not consented to this project's .tervin/, so no sidecar in it starts. Open the .tervin/ panel to read it.";
const STALE: &str = "This project's .tervin/ changed since you consented to it, so no sidecar in it starts until you read it again.";
/// FR-011: what has not been observed.
pub const CAPABILITY: &str = "Partial: tested with scripts and a real socket; a sidecar has not been observed running in the built app.";
const NOT_COVERED: &str = "Files from this repository that a sidecar's command line names are listed with their SHA-256, and a change to one stops it. Files the program reads after it starts are not checked.";
/// The largest repository file Tervin hashes for a command line; past it, nothing starts.
const MOST_BOUND_BYTES: u64 = 64 * 1024 * 1024;

/// What every sidecar's name in a row opens with, so a reviewer of the person's may not take it.
pub(crate) const ACTOR_PREFIX: &str = "sidecar “";

/// The audit actor for a sidecar, the one spelling every row uses.
pub fn actor(name: &str) -> String {
    format!("{ACTOR_PREFIX}{name}”")
}

/// Whose program a run is, and so what its start rests on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub(crate) enum Owner {
    /// The open project's `.tervin/sidecars.toml` declares it.
    #[default]
    Project,
    /// An extension the person installed. Nothing asked of this one reads the open project.
    Person,
}

impl Owner {
    /// Who a run is in Tervin Rules and in the audit.
    fn actor(self, name: &str) -> String {
        match self {
            Owner::Project => actor(name),
            Owner::Person => crate::extension_program::actor(name),
        }
    }

    /// The table its runs are in.
    fn table(self, state: &AppState) -> &Sidecars {
        match self {
            Owner::Project => &state.sidecars,
            Owner::Person => &state.programs,
        }
    }

    /// What a listing that moved is said to be, before and after a start.
    fn moved(self) -> &'static str {
        match self {
            Owner::Project => "This project's .tervin/ changed",
            Owner::Person => "The extension's files changed",
        }
    }

    /// How a yes that came too late begins. The page of an extension never says approved.
    fn yes_but(self) -> &'static str {
        match self {
            Owner::Project => "Approved, but",
            Owner::Person => "You said yes, but it was",
        }
    }

    fn control_off(self) -> &'static str {
        match self {
            Owner::Project => CONTROL_OFF,
            Owner::Person => crate::extension_program::CONTROL_OFF,
        }
    }
}

/// What a start did.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum Started {
    Running,
    /// Put to the person on the approval sheet.
    Held {
        request_id: String,
    },
}

/// A file in the repository a command line names, with the hash of its bytes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BoundFile {
    /// Relative to the project root.
    pub path: String,
    pub sha256: String,
}

/// What the listing showed when Start was pressed: the project, the `.tervin/` digest and the
/// repository files the row named, so a press starts the bytes it was about or nothing.
#[derive(Debug, Clone, Deserialize)]
pub struct Shown {
    pub project: String,
    pub digest: String,
    #[serde(default)]
    pub files: Vec<BoundFile>,
}

/// The sidecars of the open project, as Settings draws them.
#[derive(Debug, Clone, Serialize)]
pub struct SidecarList {
    /// The canonical project root, handed back with a Start.
    pub project: String,
    /// The same, shortened for display.
    pub shown: String,
    /// The `.tervin/` digest this listing was read at, handed back with a Start.
    pub digest: String,
    /// Why `sidecars.toml` cannot be used, when it cannot; then `rows` is empty.
    pub problem: Option<String>,
    pub rows: Vec<SidecarRow>,
    pub capability: &'static str,
    pub not_covered: &'static str,
}

#[derive(Debug, Clone, Serialize)]
pub struct SidecarRow {
    pub name: String,
    /// The whole command line, as Tervin Rules read it.
    pub command: String,
    pub cwd: Option<String>,
    pub restart: Restart,
    pub running: bool,
    /// Where it stands, in Tervin's words.
    pub note: String,
    /// Why it is not running, when it ran or was refused.
    pub stopped: Option<String>,
    /// Each condition for a start that does not hold now.
    pub unmet: Vec<String>,
    /// The repository files its command line names, with their hashes now.
    pub files: Vec<BoundFile>,
}

#[derive(Debug, Clone)]
enum Life {
    Waiting(String),
    Starting,
    Running,
    Restarting(Instant),
    Stopped(String),
}

pub(crate) struct Shared {
    owner: Owner,
    pub(crate) name: String,
    pub(crate) root: PathBuf,
    pub(crate) declared: Sidecar,
    /// What the manifest that was started asks for. A project's sidecar has none, and is not
    /// checked against any.
    pub(crate) asks: Vec<Ask>,
    /// What macOS is to keep it from. `None` for a project's sidecar, which nothing confines.
    pub(crate) confinement: Option<Confinement>,
    /// The `.tervin/` digest and the repository files this run was allowed for: a check compares
    /// against these, never only against whether some consent stands now.
    digest: String,
    files: Vec<BoundFile>,
    /// When the consent this start rode on was given. Consent withdrawn and given again is a new
    /// answer, and a press made under the old one does not carry over to it.
    consent_at: Option<String>,
    stop: AtomicBool,
    /// The process group running now, or 0, held while it is spawned, signalled and reaped.
    group: Mutex<i32>,
    life: Mutex<Life>,
    /// The nonce and everything that can be read with it change under one lock.
    pub(crate) session: Mutex<Session>,
    log: Mutex<VecDeque<u8>>,
    run: AtomicU64,
}

impl Shared {
    fn new(read: &Listing, declared: &Sidecar, files: &[BoundFile], life: Life) -> Arc<Self> {
        let consent_at = match &read.consent {
            Consent::Given { at } => Some(at.clone()),
            _ => None,
        };
        Arc::new(Self {
            owner: read.owner,
            asks: read.asks.clone(),
            confinement: read.confinement.clone(),
            consent_at,
            name: declared.name.clone(),
            root: read.root.clone(),
            declared: declared.clone(),
            digest: read.digest.clone(),
            files: files.to_vec(),
            stop: AtomicBool::new(false),
            group: Mutex::new(0),
            life: Mutex::new(life),
            session: Mutex::new(Session::default()),
            log: Mutex::new(VecDeque::new()),
            run: AtomicU64::new(0),
        })
    }

    fn note(&self, text: &str) {
        let mut log = self.log.lock();
        log.extend(text.as_bytes());
        log.push_back(b'\n');
        while log.len() > LOG_RING_BYTES {
            log.pop_front();
        }
    }
}

/// Tell the window something changed: an event name and its payload.
pub type Tell = Arc<dyn Fn(&str, Value) + Send + Sync>;

/// Something a test runs at a chosen moment.
pub type Hook = Arc<dyn Fn() + Send + Sync>;

/// Every sidecar Tervin has started or refused for the open project; or, in a table of its own,
/// every extension's program.
#[derive(Default)]
pub struct Sidecars {
    owner: Owner,
    table: Mutex<HashMap<String, Arc<Shared>>>,
    /// Shorter waits, for a test: the first restart wait and the recheck interval.
    timing: Mutex<Option<(Duration, Duration)>>,
    tell: Mutex<Option<Tell>>,
    /// What was sent last, held while the next is read and sent. The same one is not sent twice.
    publishing: Mutex<Snapshot>,
    /// Entries a new start replaced while their group was still ending: quit must reach them too.
    retiring: Mutex<Vec<Arc<Shared>>>,
    /// Whether a process was ever spawned from this table.
    spawned: AtomicBool,
    /// Set when quit begins; nothing starts after it.
    quitting: AtomicBool,
    /// Run just before the last check a spawn makes, for a test.
    before_spawn: Mutex<Option<Hook>>,
}

impl Sidecars {
    /// The table of the programs the person's extensions run.
    pub fn of_extensions() -> Self {
        Self {
            owner: Owner::Person,
            ..Self::default()
        }
    }

    /// The run `nonce` was handed to, or none that is live.
    pub(crate) fn holding(&self, nonce: &str) -> Option<Arc<Shared>> {
        let table = self.table.lock();
        let found = table.values().find(|s| s.session.lock().owns(nonce));
        found.cloned()
    }

    /// Every group there is now, one that is starting or ending with the rest: its name, its
    /// leader as it was read at the spawn, and its id. `None` when nothing was ever spawned.
    pub(crate) fn processes(&self) -> Option<Vec<(String, Option<ChildProcess>, i32)>> {
        if !self.spawned.load(Ordering::SeqCst) {
            return None;
        }
        let all = self.all();
        let there = all.iter().filter_map(|s| {
            // Held over a spawn, so a group just made is seen here with its leader.
            let group = *s.group.lock();
            (group != 0).then(|| (s.name.clone(), s.session.lock().process, group))
        });
        Some(there.collect())
    }

    /// Every run, one a new start took the place of among them. The table is read first:
    /// [`replace`] moves a run out of it with `retiring` held.
    fn all(&self) -> Vec<Arc<Shared>> {
        let mut all: Vec<Arc<Shared>> = self.table.lock().values().cloned().collect();
        all.extend(self.retiring.lock().iter().cloned());
        all
    }

    /// Stop every run, and let the next start be pressed.
    pub(crate) fn end_all(&self, why: &str) {
        for shared in self.all() {
            end(&shared, why);
        }
    }

    pub(crate) fn named(&self, name: &str) -> Option<Arc<Shared>> {
        self.table.lock().get(name).cloned()
    }

    /// Stop `name` and wait for its group to go, killing it after [`GRACE`]. False where it is
    /// still there.
    pub(crate) fn stop_and_wait(&self, name: &str, why: &str) -> bool {
        let mut all = self.all();
        all.retain(|shared| shared.name == name);
        for shared in &all {
            end(shared, why);
        }
        // The run loop kills the group after the same wait, and reaps it.
        let deadline = Instant::now() + GRACE + Duration::from_secs(2);
        while all.iter().any(|shared| *shared.group.lock() != 0) {
            if Instant::now() > deadline {
                return false;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        true
    }

    /// Drop the entry of a program that was stopped, with what it printed.
    pub(crate) fn forget(&self, name: &str) {
        let mut table = self.table.lock();
        if table
            .get(name)
            .is_some_and(|s| matches!(*s.life.lock(), Life::Stopped(_)) && *s.group.lock() == 0)
        {
            table.remove(name);
        }
    }

    /// Something to do just before the last check a spawn makes, for a test.
    #[doc(hidden)]
    pub fn set_before_spawn(&self, hook: Hook) {
        *self.before_spawn.lock() = Some(hook);
    }

    /// Shorter waits, for a test.
    #[doc(hidden)]
    pub fn set_timing(&self, first: Duration, check: Duration) {
        *self.timing.lock() = Some((first, check));
    }

    /// Where the window is told about a hold or a change to the contributions.
    pub fn set_tell(&self, tell: Tell) {
        *self.tell.lock() = Some(tell);
    }

    fn tell(&self, event: &str, payload: Value) {
        let tell = self.tell.lock().clone();
        if let Some(tell) = tell {
            tell(event, payload);
        }
    }

    /// The name of the running sidecar `nonce` was handed to, compared in constant time against
    /// every live one.
    pub fn who(&self, nonce: &str) -> Option<String> {
        self.launch(nonce).map(|(name, _)| name)
    }

    /// [`Self::who`], with the process Tervin started for that launch as it read it at the
    /// spawn (id and start time), or `None` when the kernel would not say.
    pub fn launch(&self, nonce: &str) -> Option<(String, Option<ChildProcess>)> {
        let mut found = None;
        for shared in self.table.lock().values() {
            let session = shared.session.lock();
            if session.owns(nonce) {
                found = Some((shared.name.clone(), session.process));
            }
        }
        found
    }

    /// Stop every sidecar not started for `root`: the project it belonged to has closed.
    pub fn keep_only(&self, root: &Path) {
        let root = canonical(root);
        let mut changed = false;
        for shared in self.table.lock().values() {
            if shared.root != root {
                end(shared, "Stopped because the project closed.");
                // The old project cannot receive an answer while its process is stopping.
                let mut session = shared.session.lock();
                changed |= session.group.is_some();
                session.close();
            }
        }
        if changed {
            self.publish(|| root);
        }
    }

    /// End every sidecar, waiting up to [`GRACE`] for each group to go before killing it.
    pub fn stop_all(&self, why: &str) {
        self.quitting.store(true, Ordering::SeqCst);
        let all = self.all();
        for shared in &all {
            end(shared, why);
        }
        let deadline = Instant::now() + GRACE;
        while Instant::now() < deadline && all.iter().any(|s| *s.group.lock() != 0) {
            std::thread::sleep(Duration::from_millis(25));
        }
        for shared in &all {
            signal(shared, libc::SIGKILL);
        }
    }

    fn get(&self, name: &str, root: &Path) -> Option<Arc<Shared>> {
        self.table
            .lock()
            .get(name)
            .filter(|s| s.root == root)
            .cloned()
    }
}

/// Constant-time equality for two byte strings of the same length.
fn same(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

fn canonical(path: &Path) -> PathBuf {
    std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
}

/// The open project's `.tervin/`, read now, with the sidecars in it or why there are none; or one
/// extension's copy, with its program.
pub(crate) struct Listing {
    pub(crate) owner: Owner,
    pub(crate) root: PathBuf,
    pub(crate) digest: String,
    /// What stands for that digest.
    pub(crate) consent: Consent,
    pub(crate) declared: Result<Vec<Sidecar>, String>,
    pub(crate) asks: Vec<Ask>,
    /// As in [`Shared`].
    pub(crate) confinement: Option<Confinement>,
    /// Those asks with the author's reasons, for the page.
    pub(crate) views: Vec<crate::extension_program::AskView>,
}

/// What `owner` declares now. `name` is the extension's id, and a project reads all of its own.
fn read(state: &AppState, owner: Owner, name: &str) -> Listing {
    match owner {
        Owner::Project => read_project(state),
        Owner::Person => crate::extension_program::listing(&state.store, name),
    }
}

fn read_project(state: &AppState) -> Listing {
    let root = canonical(&state.project_root());
    let found = block_engine::workspace_dir::discover(&root);
    let declared = match found.of(block_engine::Member::Sidecars).next() {
        Some(entry) => match &entry.document {
            block_engine::Document::Sidecars(rows) => Ok(rows.clone()),
            _ => Ok(Vec::new()),
        },
        None => match found
            .problems
            .iter()
            .find(|p| p.member == block_engine::Member::Sidecars)
        {
            Some(problem) => Err(problem.sentence()),
            None => Ok(Vec::new()),
        },
    };
    Listing {
        owner: Owner::Project,
        consent: crate::state::read_consent(&state.store, &root, &found.digest),
        root,
        digest: found.digest,
        declared,
        asks: Vec::new(),
        confinement: None,
        views: Vec::new(),
    }
}

/// What is not met for any sidecar of `read` to start now.
pub(crate) fn unmet(state: &AppState, read: &Listing) -> Vec<String> {
    let mut out = Vec::new();
    match (&read.consent, read.owner) {
        (Consent::Given { .. }, _) => {}
        (Consent::Unasked, Owner::Project) => out.push(UNASKED.to_string()),
        (Consent::Stale { .. }, Owner::Project) => out.push(STALE.to_string()),
        (_, Owner::Person) => out.push(crate::extension_program::NOT_AGREED.to_string()),
    }
    if !crate::ctl::is_enabled(&state.store) {
        out.push(read.owner.control_off().to_string());
    }
    out.extend(crate::extension_program::unconfinable(
        read.confinement.as_ref(),
    ));
    out
}

/// The open project's sidecars, each with where it stands and what it is waiting on.
/// A held start, on its row: where to answer it.
const WAITING: &str = "Waiting for your answer on the approval sheet.";

/// Where a run stands: whether a process is there or coming, in Tervin's words, and why it
/// stopped.
fn standing(life: Option<&Life>) -> (bool, String, Option<String>) {
    match life {
        None => (false, "Not started.".to_string(), None),
        Some(Life::Waiting(_)) => (false, WAITING.to_string(), None),
        Some(Life::Starting) => (true, "Starting.".to_string(), None),
        Some(Life::Running) => (true, "Running.".to_string(), None),
        Some(Life::Restarting(at)) => (
            true,
            format!(
                "Exited, restarting in {} s.",
                at.saturating_duration_since(Instant::now())
                    .as_secs()
                    .max(1)
            ),
            None,
        ),
        Some(Life::Stopped(why)) => (false, why.clone(), Some(why.clone())),
    }
}

impl Shared {
    /// Whether it runs, where it stands, and whether it waits on the approval sheet.
    pub(crate) fn stands(&self) -> (bool, String, bool) {
        let life = self.life.lock();
        let (running, note, _) = standing(Some(&life));
        (running, note, matches!(*life, Life::Waiting(_)))
    }
}

pub fn list(state: &AppState) -> SidecarList {
    let read = read_project(state);
    let unmet = unmet(state, &read);
    let (rows, problem) = match &read.declared {
        Ok(rows) => (rows.clone(), None),
        Err(why) => (Vec::new(), Some(why.clone())),
    };
    let rows = rows
        .iter()
        .map(|declared| {
            let shared = state.sidecars.get(&declared.name, &read.root);
            let life = shared.as_ref().map(|s| s.life.lock().clone());
            let (running, note, stopped) = standing(life.as_ref());
            let mut unmet = unmet.clone();
            // Held on the sheet: a second Start would only ask the same question again.
            if let Some(Life::Waiting(_)) = life {
                unmet.push(WAITING.to_string());
            }
            // No login-shell probe for a listing: it is drawn without a press.
            let files = match launch(&read, declared, false) {
                Ok(launch) => launch.files,
                Err(why) => {
                    unmet.push(why);
                    Vec::new()
                }
            };
            SidecarRow {
                name: declared.name.clone(),
                command: declared.command_line(),
                cwd: declared.cwd.clone(),
                restart: declared.restart,
                running,
                note,
                stopped,
                unmet,
                files,
            }
        })
        .collect();
    SidecarList {
        project: read.root.display().to_string(),
        shown: tervin_core::paths::abbreviate(&read.root),
        digest: read.digest.clone(),
        problem,
        rows,
        capability: CAPABILITY,
        not_covered: NOT_COVERED,
    }
}

/// What it printed, as its own words, or `None` when Tervin has not started it.
pub fn log(state: &AppState, name: &str) -> Option<String> {
    let root = canonical(&state.project_root());
    Some(state.sidecars.get(name, &root)?.printed())
}

impl Shared {
    /// What it printed, cleaned of what would hide or turn it around as it is drawn.
    pub(crate) fn printed(&self) -> String {
        let bytes: Vec<u8> = self.log.lock().iter().copied().collect();
        String::from_utf8_lossy(&bytes)
            .chars()
            .filter(|c| {
                (!c.is_control() || matches!(c, '\n' | '\t'))
                    && !matches!(c, '\u{061C}' | '\u{200E}' | '\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}')
            })
            .collect()
    }
}

/// Stop `name`, on the person's press.
pub fn stop(state: &AppState, name: &str) {
    let root = canonical(&state.project_root());
    if let Some(shared) = state.sidecars.get(name, &root) {
        shared.stop_by_person();
    }
}

impl Shared {
    pub(crate) fn stop_by_person(&self) {
        end(self, "Stopped by you.");
    }
}

/// Where it runs, what runs, and the repository files its command line names.
struct Launch {
    program: PathBuf,
    cwd: PathBuf,
    files: Vec<BoundFile>,
}

/// The directory, the program and the bound files of `declared`, read now.
fn launch(read: &Listing, declared: &Sidecar, probe: bool) -> Result<Launch, String> {
    if read.owner == Owner::Person {
        // Every file it brought is under the digest already, so none is bound here.
        return Ok(Launch {
            program: program(&declared.command, Path::new("/"), probe)?,
            cwd: PathBuf::from(crate::extension_program::RUNS_IN),
            files: Vec::new(),
        });
    }
    let root = &read.root;
    let name = &declared.name;
    let cwd = canonical(&root.join(declared.cwd.as_deref().unwrap_or(".")));
    if !cwd.starts_with(root) || !cwd.is_dir() {
        return Err(format!(
            "{name}'s cwd is not a directory inside the project once links are followed, so it is not started."
        ));
    }
    let program = program(&declared.command, &cwd, probe)?;
    let mut named = vec![program.clone()];
    for arg in &declared.args {
        named.push(cwd.join(arg));
        // `--require=./setup.cjs` names a file as surely as `./setup.cjs` does.
        if let Some((_, value)) = arg.strip_prefix('-').and_then(|a| a.split_once('=')) {
            named.push(cwd.join(value));
        }
    }
    let mut files = Vec::new();
    for path in named {
        let Ok(path) = std::fs::canonicalize(&path) else {
            continue;
        };
        if !path.starts_with(root) || !path.is_file() {
            continue;
        }
        let relative = path
            .strip_prefix(root)
            .unwrap_or(&path)
            .display()
            .to_string();
        let sha256 =
            hash(&path).map_err(|why| format!("{relative}: {why}, so it is not started."))?;
        if !files.iter().any(|f: &BoundFile| f.path == relative) {
            files.push(BoundFile {
                path: relative,
                sha256,
            });
        }
    }
    Ok(Launch {
        program,
        cwd,
        files,
    })
}

fn hash(path: &Path) -> Result<String, String> {
    let file = std::fs::File::open(path).map_err(|e| format!("Tervin could not read it ({e})"))?;
    let mut hasher = Sha256::new();
    let mut reader = (&file).take(MOST_BOUND_BYTES + 1);
    let mut chunk = [0u8; 64 * 1024];
    let mut read = 0u64;
    loop {
        let n = reader
            .read(&mut chunk)
            .map_err(|e| format!("Tervin could not read it ({e})"))?;
        if n == 0 {
            break;
        }
        read += n as u64;
        hasher.update(&chunk[..n]);
    }
    if read > MOST_BOUND_BYTES {
        return Err(format!(
            "it is larger than the {} MiB Tervin hashes",
            MOST_BOUND_BYTES / (1024 * 1024)
        ));
    }
    Ok(hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect())
}

/// The first bound file whose bytes are not the ones in `expected`, as a sentence.
fn changed_file(now: &[BoundFile], expected: &[BoundFile]) -> Option<String> {
    if now == expected {
        return None;
    }
    let path = now
        .iter()
        .chain(expected)
        .find(|f| !now.contains(f) || !expected.contains(f))
        .map(|f| f.path.clone())
        .unwrap_or_default();
    Some(format!(
        "{path} is not the file that was shown when Start was pressed"
    ))
}

/// Every check before a spawn but Rules: the listing the press was about, consent for its digest,
/// the switch, the directory, the program and the repository files.
fn ready(
    state: &AppState,
    owner: Owner,
    name: &str,
    shown: &Shown,
) -> Result<(Listing, Sidecar, Launch), String> {
    let read = read(state, owner, name);
    if read.root.display().to_string() != shown.project {
        return Err("Another project is open now than the one this listing was read for, so nothing was started.".into());
    }
    if read.digest != shown.digest {
        return Err(format!(
            "{} since the listing was read, so nothing was started. Read it again.",
            owner.moved()
        ));
    }
    let declared = match &read.declared {
        Err(why) => return Err(why.clone()),
        Ok(rows) => rows
            .iter()
            .find(|r| r.name == name)
            .cloned()
            .ok_or_else(|| {
                format!("This project's .tervin/sidecars.toml declares no sidecar named {name:?}.")
            })?,
    };
    if let Some(first) = unmet(state, &read).into_iter().next() {
        return Err(first);
    }
    let launch = launch(&read, &declared, true)?;
    if let Some(why) = changed_file(&launch.files, &shown.files) {
        return Err(format!("{why}, so nothing was started. Read it again."));
    }
    Ok((read, declared, launch))
}

/// The program `command` names, read against `cwd` when it is a path.
fn program(command: &str, cwd: &Path, probe: bool) -> Result<PathBuf, String> {
    if command.contains('/') {
        let path = cwd.join(command);
        return tervin_core::binaries::resolve_in(
            &path.to_string_lossy(),
            std::ffi::OsStr::new(""),
        )
        .ok_or_else(|| {
            format!(
                "{command} is not an executable file, read from {}.",
                cwd.display()
            )
        });
    }
    let located = if probe {
        tervin_core::binaries::locate(command)
    } else {
        tervin_core::binaries::locate_without_probe(command)
    };
    let found = located
        .path()
        .map(Path::to_path_buf)
        .ok_or_else(|| missing(&located, command))?;
    named_absolutely(found, command)
}

/// A program found through a relative PATH entry is a different file in each directory it is run
/// from, so what was hashed would not be what runs.
fn named_absolutely(found: PathBuf, command: &str) -> Result<PathBuf, String> {
    if found.is_absolute() {
        Ok(found)
    } else {
        Err(format!(
            "{command} was found through a relative PATH entry ({}), so Tervin cannot say which file would run; it was not started.",
            found.display()
        ))
    }
}

/// Why a program was not found: "could not check" whenever absence was not established.
fn missing(located: &tervin_core::binaries::Located, command: &str) -> String {
    match located {
        tervin_core::binaries::Located::Unproven { reason } => {
            format!("Tervin could not check whether {command} is installed ({reason}), so it was not started.")
        }
        _ => format!(
            "{command} is not on Tervin's PATH or your login shell's, so it was not started."
        ),
    }
}

/// The context Tervin Rules read a sidecar's command line in.
fn context(state: &AppState, owner: Owner, name: &str, cwd: &Path) -> ActionContext {
    let cwd = cwd.display().to_string();
    let mut ctx = ActionContext::external(name, cwd.clone());
    ctx.actor = owner.actor(name);
    // The person configured this line; what a sidecar then asks for over the socket is its own.
    ctx.by_agent = false;
    ctx.ground = match owner {
        Owner::Project => state.ground_at(&cwd),
        // No project named, so none is a place a path of the command can be said to be in.
        Owner::Person => rules_engine::Ground {
            home: std::env::var("HOME").ok().filter(|h| !h.is_empty()),
            ..Default::default()
        },
    };
    ctx.ground.cwd = cwd;
    ctx
}

/// The two rows every gated launch leaves; the `decided` row's id when it was written.
pub(crate) fn audit(
    state: &AppState,
    actor: &str,
    line: &str,
    verdict: &str,
    reason: &str,
) -> Option<String> {
    let _ = state.store.append_audit(
        None,
        actor,
        line,
        "requested",
        None,
        Some("tervin"),
        None,
        None,
        None,
    );
    decided(state, line, verdict, reason)
}

pub(crate) fn decided(state: &AppState, line: &str, verdict: &str, reason: &str) -> Option<String> {
    state
        .store
        .append_audit(
            None,
            "tervin",
            line,
            "decided",
            Some(verdict),
            Some("tervin"),
            None,
            None,
            Some(reason),
        )
        .ok()
}

/// One sealed Run for one run of a sidecar's process, or for a launch Tervin Rules refused.
/// What it printed is never in it (FR-005).
fn seal(
    state: &AppState,
    shared: &Shared,
    cwd: &Path,
    started: tervin_core::Timestamp,
    exit_code: Option<i32>,
    outcome: block_engine::Outcome,
    gate: block_engine::Gate,
) {
    let run = block_engine::Run {
        id: shared.session.lock().run.clone(),
        parent_id: None,
        actor: match shared.owner {
            Owner::Project => block_engine::Actor::Sidecar {
                name: shared.name.clone(),
            },
            Owner::Person => block_engine::Actor::Extension {
                id: shared.name.clone(),
            },
        },
        intent: shared.declared.command_line(),
        cwd: cwd.display().to_string(),
        // The person's program ran for no project.
        repo_root: (shared.owner == Owner::Project).then(|| shared.root.display().to_string()),
        worktree: None,
        branch: None,
        started_at: started,
        ended_at: tervin_core::now(),
        exit_code,
        outcome,
        gate,
        thread_id: None,
        block_id: None,
        cost_json: None,
        task_id: None,
        spec_hash: None,
        role_id: None,
        role_name: None,
    };
    if let Err(e) = state.store.append_run(&run) {
        shared.note(&format!(
            "[tervin] This run could not be written to the Ledger ({e})."
        ));
    }
}

/// Start `name`, on the person's press, for exactly what `shown` says the listing showed.
///
/// Returns at once: a held launch waits on its own thread, so the window is never blocked.
pub fn start(state: &Arc<AppState>, name: &str, shown: &Shown) -> Result<Started, String> {
    start_for(state, Owner::Project, name, shown)
}

/// [`start`], for either owner.
pub(crate) fn start_for(
    state: &Arc<AppState>,
    owner: Owner,
    name: &str,
    shown: &Shown,
) -> Result<Started, String> {
    let actor = owner.actor(name);
    if owner.table(state).quitting.load(Ordering::SeqCst) {
        return Err("Tervin is quitting, so nothing was started.".into());
    }
    let (read, declared, launch) = ready(state, owner, name, shown)?;
    let refuse = |why: String| {
        replace(
            state,
            Shared::new(&read, &declared, &launch.files, Life::Stopped(why.clone())),
        );
        Err(why)
    };
    if let Some(shared) = owner.table(state).get(name, &read.root) {
        match &*shared.life.lock() {
            Life::Stopped(_) => {}
            Life::Waiting(id) => {
                return Ok(Started::Held {
                    request_id: id.clone(),
                })
            }
            _ => return Ok(Started::Running),
        }
    }
    // Before Tervin Rules and the person are asked about a program that cannot start.
    if let Err(why) = crate::extension_program::confinable(read.confinement.as_ref()) {
        return refuse(why);
    }
    let line = declared.command_line();
    let ctx = context(state, owner, name, &launch.cwd);
    let mut held = None;
    let decision = state.rules.evaluate_waiting(
        &line,
        ActionKind::Command,
        None,
        &ctx,
        tervin_core::Answering::Policy,
        |request| {
            // Once, and only once: no grant for a name a cloned file chose.
            request.once_only = true;
            request.available_scopes = vec![ApprovalScope::Once];
            let expires_at = tervin_core::now()
                + jiff::SignedDuration::try_from(HOLD_FOR).unwrap_or(jiff::SignedDuration::MAX);
            request.holds_until = Some(expires_at);
            let until = tokio::time::Instant::now() + HOLD_FOR;
            held = Some((
                request.id.clone(),
                state.holds.hold(request.id.clone(), Some(until)),
            ));
            let _ = state.store.append_audit(
                None,
                &actor,
                &line,
                "requested",
                None,
                Some("tervin"),
                None,
                None,
                None,
            );
        },
    );
    match decision {
        Decision::Allow { reason, .. } => {
            let Some(row) = audit(state, &actor, &line, "allowed", &reason) else {
                return refuse(crate::recorder::NOT_RECORDED.to_string());
            };
            let shared = Shared::new(&read, &declared, &launch.files, Life::Starting);
            replace(state, Arc::clone(&shared));
            supervise(state, shared, launch, row);
            Ok(Started::Running)
        }
        Decision::Deny { reason, .. } => {
            audit(state, &actor, &line, "denied", &reason);
            let shared = Shared::new(&read, &declared, &launch.files, Life::Starting);
            seal(
                state,
                &shared,
                &launch.cwd,
                tervin_core::now(),
                None,
                block_engine::Outcome::Refused,
                block_engine::Gate::EnforcedDeny,
            );
            refuse(format!("Tervin Rules refused it: {reason}"))
        }
        Decision::RequireApproval { request } => {
            let Some((id, answer)) = held else {
                return refuse(
                    "Tervin held it and could not wait for your answer, so it was not started."
                        .into(),
                );
            };
            let request_id = request.id.as_str().to_string();
            let shared = Shared::new(
                &read,
                &declared,
                &launch.files,
                Life::Waiting(request_id.clone()),
            );
            replace(state, Arc::clone(&shared));
            state.sidecars.tell(
                crate::ctl::REQUESTS_EVENT,
                serde_json::json!({ "notice": null }),
            );
            let state = Arc::clone(state);
            let waited = std::thread::Builder::new()
                .name("sidecar-hold".into())
                .spawn(move || wait_for_answer(&state, shared, id, answer, launch));
            if waited.is_err() {
                return Err("Tervin could not start a thread to wait for your answer.".into());
            }
            Ok(Started::Held { request_id })
        }
    }
}

/// Withdraw a held launch nobody may answer any more, and tell the window why.
fn withdraw(state: &Arc<AppState>, shared: &Shared, id: &tervin_core::RequestId, why: &str) {
    let _ = crate::commands::resolve_request(
        state,
        id.as_str(),
        rules_engine::ApprovalOutcome::Deny {
            reason: Some(why.to_string()),
        },
        "tervin",
    );
    end(shared, why);
    state.sidecars.tell(
        crate::ctl::REQUESTS_EVENT,
        serde_json::json!({ "notice": why }),
    );
}

/// Wait for the person's answer to a held launch, and start it on an approval only if the launch
/// it was about still stands: the same project, `.tervin/` digest, declaration and files, with
/// consent and the switch, and the approval recorded.
fn wait_for_answer(
    state: &Arc<AppState>,
    shared: Arc<Shared>,
    id: tervin_core::RequestId,
    mut answer: tokio::sync::oneshot::Receiver<HeldAnswer>,
    launch: Launch,
) {
    let deadline = std::time::SystemTime::now() + HOLD_FOR;
    let answered = loop {
        match answer.try_recv() {
            Ok(answered) => break Some(answered),
            Err(tokio::sync::oneshot::error::TryRecvError::Closed) => break None,
            Err(tokio::sync::oneshot::error::TryRecvError::Empty) => {}
        }
        if shared.stop.load(Ordering::SeqCst) {
            let why = match &*shared.life.lock() {
                Life::Stopped(why) => why.clone(),
                _ => "Stopped before you answered, so it was not started.".to_string(),
            };
            withdraw(state, &shared, &id, &why);
            return;
        }
        // Wall-clock, so a machine that slept past the deadline does not wait longer.
        if std::time::SystemTime::now() >= deadline {
            withdraw(
                state,
                &shared,
                &id,
                "Nobody answered it in ten minutes, so it was not started.",
            );
            return;
        }
        std::thread::sleep(Duration::from_millis(50));
    };
    let line = shared.declared.command_line();
    match answered {
        Some(HeldAnswer::Approved) => {
            let shown = Shown {
                project: shared.root.display().to_string(),
                digest: shared.digest.clone(),
                files: shared.files.clone(),
            };
            match ready(state, shared.owner, &shared.name, &shown) {
                Ok((_, declared, launch)) if declared == shared.declared => {
                    // The approval's own row may not have been written (#587); this one must be.
                    let Some(row) = decided(state, &line, "allowed", "Approved on the approval sheet.") else {
                        end(&shared, &format!("{} not started: {}", shared.owner.yes_but(), crate::recorder::NOT_RECORDED));
                        return;
                    };
                    set(&shared, Life::Starting);
                    supervise(state, shared, launch, row);
                }
                Ok(_) => end(
                    &shared,
                    "Approved, but .tervin/sidecars.toml changed while it waited, so it was not started.",
                ),
                Err(why) => end(&shared, &format!("{} not started: {why}", shared.owner.yes_but())),
            }
            drop(launch);
        }
        Some(HeldAnswer::Denied { reason }) => {
            end(&shared, &format!("You declined it: {reason}"));
        }
        // The person approved it, so it is recorded as an immediate refusal is (#918).
        Some(HeldAnswer::Refused { reason, .. }) => {
            seal(
                state,
                &shared,
                &launch.cwd,
                tervin_core::now(),
                None,
                block_engine::Outcome::Refused,
                block_engine::Gate::EnforcedDeny,
            );
            end(&shared, &format!("Tervin Rules refused it: {reason}"));
        }
        Some(HeldAnswer::AskAgain) | None => {
            end(
                &shared,
                "The question was withdrawn, so it was not started.",
            );
        }
    }
}

/// Put `shared` in the table in place of any earlier run of the same name, which is ended.
fn replace(state: &AppState, shared: Arc<Shared>) {
    let all = shared.owner.table(state);
    let mut retiring = all.retiring.lock();
    let old = all
        .table
        .lock()
        .insert(shared.name.clone(), Arc::clone(&shared));
    // A quit sets this before it reads the table, so one it did not find there ends here.
    if all.quitting.load(Ordering::SeqCst) {
        end(&shared, "Tervin is quitting, so it was not started.");
    }
    if let Some(old) = old {
        end(&old, "Replaced by a new start.");
        retiring.retain(|r| *r.group.lock() != 0);
        retiring.push(Arc::clone(&old));
        drop(retiring);
        all.publish(|| state.project_root());
    }
}

/// Run it in its own thread, restarting as its declaration says. `row` is the audit row of the
/// decision that let this start through.
fn supervise(state: &Arc<AppState>, shared: Arc<Shared>, launch: Launch, row: String) {
    let timing = shared
        .owner
        .table(state)
        .timing
        .lock()
        .unwrap_or((RESTART_FIRST, CHECK_EVERY));
    let state = Arc::clone(state);
    let kept = Arc::clone(&shared);
    let started = std::thread::Builder::new()
        .name(format!("sidecar-{}", shared.name))
        .spawn(move || keep(&state, &kept, &launch, row, timing));
    if let Err(e) = started {
        end(
            &shared,
            &format!("Tervin could not start a thread for it ({e})."),
        );
    }
}

/// Whether it may go on running: the launch it was allowed for, read again now. Compared with
/// what it was started for, never only with whether some consent stands now.
fn still(state: &AppState, shared: &Shared, launch: &Launch) -> Result<(), String> {
    let person = shared.owner == Owner::Person;
    if !person && canonical(&state.project_root()) != shared.root {
        return Err("Stopped because the project closed.".into());
    }
    let read = read(state, shared.owner, &shared.name);
    if read.digest != shared.digest {
        return Err(if person {
            crate::extension_program::CHANGED.into()
        } else {
            "Stopped because .tervin/ changed since it was started. Read it again to start it."
                .into()
        });
    }
    match &read.consent {
        Consent::Given { at } if Some(at) == shared.consent_at.as_ref() => {}
        _ if person => {
            return Err("Stopped because the extension was installed again, switched on or off or removed since Start was pressed.".into())
        }
        Consent::Given { .. } => {
            return Err("Stopped because consent to .tervin/ was withdrawn and given again since Start was pressed. Start it again.".into())
        }
        Consent::Stale { .. } => {
            return Err("Stopped because .tervin/ changed since you consented to it. Read it again to start it.".into())
        }
        Consent::Unasked => return Err("Stopped because consent to .tervin/ was withdrawn.".into()),
    }
    // These are the bytes it was started from, which declared it then: what is new is a revocation.
    if person && read.declared.is_err() {
        return Err(crate::extension_catalogue::STOPPED.into());
    }
    if !crate::ctl::is_enabled(&state.store) {
        return Err(format!(
            "Stopped because external control was turned off. {}",
            shared.owner.control_off()
        ));
    }
    let now =
        self::launch(&read, &shared.declared, false).map_err(|why| format!("Stopped: {why}"))?;
    if now.program != launch.program || now.cwd != launch.cwd {
        return Err("Stopped because its program or working directory is not the one it was started with. Start it again to run what is there now.".into());
    }
    match changed_file(&now.files, &shared.files) {
        Some(why) => Err(format!("Stopped because {why}.")),
        None => Ok(()),
    }
}

fn end(shared: &Shared, why: &str) {
    shared.stop.store(true, Ordering::SeqCst);
    {
        let mut life = shared.life.lock();
        if !matches!(*life, Life::Stopped(_)) {
            *life = Life::Stopped(why.to_string());
        }
    }
    signal(shared, libc::SIGTERM);
}

/// `life`, unless it was stopped: a stop is never overwritten by the loop it ended.
fn set(shared: &Shared, life: Life) {
    let mut now = shared.life.lock();
    if !matches!(*now, Life::Stopped(_)) {
        *now = life;
    }
}

fn signal(shared: &Shared, signal: i32) {
    let group = shared.group.lock();
    if *group > 0 {
        // SAFETY: kill(2) of the group whose leader this module spawned and, while the lock is
        // held, has not reaped, so the id is still that group's.
        unsafe { libc::kill(-*group, signal) };
    }
}

/// How one run ended.
enum Ended {
    /// It was never spawned: a stop came first, or the spawn failed (said in its log).
    NotStarted,
    /// Tervin stopped it.
    Stopped,
    Exited(std::process::ExitStatus),
}

/// Start it, wait for it, and start it again after a wait that doubles, until it is stopped, has
/// failed too often, or may run no longer.
fn keep(
    state: &Arc<AppState>,
    shared: &Arc<Shared>,
    launch: &Launch,
    mut row: String,
    (first, every): (Duration, Duration),
) {
    let mut failures: VecDeque<Instant> = VecDeque::new();
    let mut wait = first;
    let line = shared.declared.command_line();
    loop {
        let begun = Instant::now();
        let started = tervin_core::now();
        let ended = run_once(state, shared, launch, every);
        let gate = state
            .store
            .gate_of_decision(&row)
            .ok()
            .flatten()
            .unwrap_or(block_engine::Gate::EnforcedAllow);
        let at = jiff::ZonedDateTime::now().strftime("%H:%M");
        let (exited, failed) = match &ended {
            Ended::NotStarted => {
                if shared.stop.load(Ordering::SeqCst) {
                    return;
                }
                (format!("Could not be started at {at}."), true)
            }
            Ended::Stopped => {
                seal(
                    state,
                    shared,
                    &launch.cwd,
                    started,
                    None,
                    block_engine::Outcome::Interrupted,
                    gate,
                );
                return;
            }
            Ended::Exited(status) => {
                let outcome = match status.code() {
                    Some(0) => block_engine::Outcome::Ok,
                    Some(_) => block_engine::Outcome::Failed,
                    None => block_engine::Outcome::Interrupted,
                };
                seal(
                    state,
                    shared,
                    &launch.cwd,
                    started,
                    status.code(),
                    outcome,
                    gate,
                );
                let said = match status.code() {
                    Some(0) => format!("Exited at {at}."),
                    Some(code) => format!("Exited at {at} with status {code}."),
                    None => format!("Exited at {at}, ended by a signal."),
                };
                (said, !status.success())
            }
        };
        shared.note(&format!("[tervin] {exited}"));
        if shared.declared.restart == Restart::Never || !failed {
            // Tervin saw its own process end, and says only that.
            end(
                shared,
                &format!(
                    "{exited} Tervin ended what was left in its process group; anything it started outside that group is not something Tervin saw stop."
                ),
            );
            return;
        }
        if begun.elapsed() > RESTART_CEILING {
            wait = first;
        }
        let now = Instant::now();
        failures.push_back(now);
        while failures
            .front()
            .is_some_and(|t| now.duration_since(*t) > FAILURE_WINDOW)
        {
            failures.pop_front();
        }
        if failures.len() >= FAILURE_LIMIT {
            end(
                shared,
                "Stopped: it failed five times in ten minutes, so Tervin stopped restarting it.",
            );
            return;
        }
        let until = now + wait;
        set(shared, Life::Restarting(until));
        while Instant::now() < until && !shared.stop.load(Ordering::SeqCst) {
            std::thread::sleep(Duration::from_millis(10));
        }
        if shared.stop.load(Ordering::SeqCst) {
            return;
        }
        wait = (wait * 2).min(RESTART_CEILING);
        // A restart asks again and holds nothing: nobody pressed anything.
        if let Err(why) = still(state, shared, launch) {
            end(shared, &why);
            return;
        }
        let ctx = context(state, shared.owner, &shared.name, &launch.cwd);
        let actor = shared.owner.actor(&shared.name);
        match state
            .rules
            .preview(&line, &ctx, tervin_core::Answering::Policy)
            .decision
        {
            Decision::Allow { reason, .. } => {
                match audit(state, &actor, &line, "allowed", &reason) {
                    Some(id) => row = id,
                    None => {
                        end(shared, crate::recorder::NOT_RECORDED);
                        return;
                    }
                }
            }
            Decision::Deny { reason, .. } => {
                audit(state, &actor, &line, "denied", &reason);
                end(
                    shared,
                    &format!("Not restarted: Tervin Rules refused it: {reason}"),
                );
                return;
            }
            Decision::RequireApproval { .. } => {
                end(
                    shared,
                    "Not restarted: Tervin Rules would ask about it, and a restart asks nobody. Start it again yourself.",
                );
                return;
            }
        }
    }
}

/// Whether the child `pid` has exited, without reaping it: until it is reaped, its group id
/// cannot be given to another process.
pub(crate) fn exited(pid: i32) -> bool {
    // SAFETY: siginfo_t is plain data, and waitid writes only into it.
    let mut info: libc::siginfo_t = unsafe { std::mem::zeroed() };
    let answered = unsafe {
        libc::waitid(
            libc::P_PID,
            pid as libc::id_t,
            &mut info,
            libc::WEXITED | libc::WNOHANG | libc::WNOWAIT,
        )
    };
    #[cfg(target_os = "macos")]
    let found = info.si_pid;
    #[cfg(not(target_os = "macos"))]
    // SAFETY: waitid filled it for a child event, or left it zeroed.
    let found = unsafe { info.si_pid() };
    if answered != 0 {
        // Interrupted is not exited: ask again on the next turn of the loop.
        return std::io::Error::last_os_error().raw_os_error() != Some(libc::EINTR);
    }
    found != 0
}

fn nonce() -> Result<String, String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|e| format!("Tervin could not make its nonce ({e})."))?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

/// One run, in a process group of its own, until it exits, is stopped, or may run no longer.
fn run_once(state: &AppState, shared: &Arc<Shared>, launch: &Launch, every: Duration) -> Ended {
    let token = match nonce() {
        Ok(token) => token,
        Err(why) => {
            shared.note(&format!("[tervin] {why}"));
            return Ended::NotStarted;
        }
    };
    let all = shared.owner.table(state);
    let command = match shared.owner {
        Owner::Project => {
            let mut command = std::process::Command::new(&launch.program);
            command
                .env("TERVIN_SIDECAR_TOKEN", &token)
                .env("TERVIN_CTL_SOCKET", crate::ctl::socket_path());
            Ok(command)
        }
        Owner::Person => crate::extension_program::command(shared, &launch.program, &token),
    };
    let mut command = match command {
        Ok(command) => command,
        Err(why) => {
            end(shared, &why);
            return Ended::NotStarted;
        }
    };
    command
        .args(&shared.declared.args)
        .current_dir(&launch.cwd)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .process_group(0);
    let run = shared.run.fetch_add(1, Ordering::SeqCst) + 1;
    let hook = all.before_spawn.lock().clone();
    if let Some(hook) = hook {
        hook();
    }
    let mut child = {
        // A stop that came first spawns nothing; one that comes after finds the group.
        let mut group = shared.group.lock();
        if shared.stop.load(Ordering::SeqCst) {
            return Ended::NotStarted;
        }
        // The commit point: everything a start depends on, read again with nothing left between
        // it and the spawn. A switch turned off a moment ago is seen here, not two seconds later.
        let may = still(state, shared, launch);
        if let Err(why) = may.and_then(|()| crate::extension_program::make_home(shared)) {
            shared.stop.store(true, Ordering::SeqCst);
            set(shared, Life::Stopped(why));
            return Ended::NotStarted;
        }
        all.spawned.store(true, Ordering::SeqCst);
        let spawned = if crate::extension_program::is_confined(shared.confinement.as_ref()) {
            tervin_core::binaries::spawn_whole(&mut command, SPAWN_FOR)
                .unwrap_or_else(|| Err(std::io::ErrorKind::TimedOut.into()))
        } else {
            command.spawn()
        };
        match spawned {
            Ok(child) => {
                *group = child.id() as i32;
                *shared.session.lock() = Session {
                    nonce: Some(token.clone()),
                    // Read before anything can reap it: the socket walks a caller up to it.
                    process: terminal_core::process::read(child.id()),
                    ..Session::default()
                };
                child
            }
            Err(e) => {
                shared.note(&format!("[tervin] It could not be started ({e})."));
                return Ended::NotStarted;
            }
        }
    };
    if run > 1 {
        // An automatic restart reuses the entry. Its old exit line has gone.
        all.publish(|| state.project_root());
    }
    // Every call it makes is told by that process, so without it none could be judged.
    if shared.owner == Owner::Person && shared.session.lock().process.is_none() {
        end(
            shared,
            "Stopped because Tervin could not read which process it had started.",
        );
    }
    set(shared, Life::Running);
    let pipes = [
        child
            .stdout
            .take()
            .map(|o| Box::new(o) as Box<dyn Read + Send>),
        child
            .stderr
            .take()
            .map(|e| Box::new(e) as Box<dyn Read + Send>),
    ];
    for pipe in pipes.into_iter().flatten() {
        let (mine, token) = (Arc::clone(shared), token.clone());
        let reading = std::thread::Builder::new()
            .name("sidecar-output".into())
            .spawn(move || read_lines(pipe, &mine, run, token.as_bytes()));
        if reading.is_err() {
            end(
                shared,
                "Stopped: Tervin could not start a thread to read what it prints.",
            );
        }
    }
    let pid = child.id() as i32;
    let mut stopping: Option<Instant> = None;
    let mut checked = Instant::now();
    while !exited(pid) {
        if shared.stop.load(Ordering::SeqCst) {
            let since = *stopping.get_or_insert_with(Instant::now);
            if since.elapsed() > GRACE {
                signal(shared, libc::SIGKILL);
            }
        } else if checked.elapsed() > every {
            checked = Instant::now();
            if let Err(why) = still(state, shared, launch) {
                end(shared, &why);
            }
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    // The nonce dies with the process it was handed to, before anything else is done.
    shared.session.lock().exit(&shared.name);
    // What it left in its group goes with it, then it is reaped, under one lock, so no signal
    // reaches a group id the system has given to something else.
    let mut group = shared.group.lock();
    if *group > 0 {
        // SAFETY: the leader has exited and is not reaped, so the id is still this group's.
        unsafe { libc::kill(-*group, libc::SIGKILL) };
    }
    *group = 0;
    drop(group);
    let status = child.wait();
    all.publish(|| state.project_root());
    if shared.stop.load(Ordering::SeqCst) {
        return Ended::Stopped;
    }
    match status {
        Ok(status) => Ended::Exited(status),
        Err(_) => Ended::NotStarted,
    }
}

/// What it prints, into its ring, without the token it was handed. Not joined: it ends at the end
/// of its pipe.
fn read_lines(pipe: Box<dyn Read + Send>, shared: &Shared, run: u64, token: &[u8]) {
    let mut reader = BufReader::new(pipe);
    let mut line = Vec::new();
    loop {
        let read = (&mut reader)
            .take(MAX_LINE_BYTES)
            .read_until(b'\n', &mut line)
            .unwrap_or(0);
        if line.is_empty() {
            return;
        }
        without(&mut line, token);
        // A line cut at the bound can end inside the token: that much waits for the rest of it.
        let cut = read > 0 && line.last() != Some(&b'\n');
        let rest = line.split_off(if cut {
            line.len().saturating_sub(token.len() - 1)
        } else {
            line.len()
        });
        if shared.run.load(Ordering::SeqCst) == run && !line.is_empty() {
            let mut log = shared.log.lock();
            log.extend(&line);
            if line.last() != Some(&b'\n') {
                log.push_back(b'\n');
            }
            while log.len() > LOG_RING_BYTES {
                log.pop_front();
            }
        }
        line = rest;
    }
}

/// Take every `token` out of `line`.
fn without(line: &mut Vec<u8>, token: &[u8]) {
    while let Some(at) = line.windows(token.len()).position(|found| found == token) {
        line.splice(at..at + token.len(), *b"[its token]");
    }
}

/// Each event replaces the whole list, so an exit removes even the last item on screen.
pub const CONTRIBUTIONS_EVENT: &str = "sidecar://contributions";
/// The same for what the person's extensions put on panes, and nothing else they show.
pub const EXTENSION_CONTRIBUTIONS_EVENT: &str = "extension://contributions";

/// How a word opens that says something was approved or allowed, or that something waits. Those
/// are Tervin's to say beside a pane or on a Task (#956).
const CLAIMS: &[&str] = &["approv", "allow", "permi", "authori", "wait", "await"];
/// And the words that turn a line to the person, as "needs you" and "your turn" do.
const TO_YOU: &[&str] = &["you", "your"];

/// Refuse what is drawn beside Tervin's own words if it uses one of them. A rule about words and
/// not about meaning: another language, a synonym or a look-alike letter is not caught, which is
/// why the program's name always stands before it.
fn no_claim(text: &str) -> Result<(), String> {
    let claims = |word: &&str| {
        let word = word.to_lowercase();
        TO_YOU.contains(&word.as_str()) || CLAIMS.iter().any(|open| word.starts_with(open))
    };
    match text.split(|c: char| !c.is_alphanumeric()).find(claims) {
        Some(word) => Err(format!(
            "“{word}” is not a word a program can put on a pane or a Task: Tervin says there what \
             was approved and what waits for an answer."
        )),
        None => Ok(()),
    }
}

/// One status segment, including the word that goes with a count (FR-007).
pub(crate) const STATUS_CHARS: usize = 80;
/// A badge fits beside a pane title.
pub(crate) const BADGE_CHARS: usize = 12;
/// One line in the panel, also bounding the keys and tag kept with it.
pub(crate) const ROW_CHARS: usize = 200;
/// A sheet heading or a label above one control.
pub(crate) const LABEL_CHARS: usize = 80;
/// Enough badges for a screen of targets without scrolling twice.
pub(crate) const MOST_BADGES: usize = 50;
/// The panel keeps two screens of short rows per writer at most.
pub(crate) const MOST_ROWS: usize = 200;
/// A single sheet should fit without paging through questions.
pub(crate) const MOST_FIELDS: usize = 12;
/// A sidecar can ask one question at a time, so sheets never queue behind one another.
pub(crate) const OPEN_FORMS: usize = 1;
/// Leave time to poll an earlier answer without keeping a history of what the person typed.
pub(crate) const KEPT_ANSWERS: usize = 16;
/// A path longer than macOS will open names no file.
const PATH_CHARS: usize = 1024;
/// Leave at least half the log for other lines even if a quoted key is all four-byte characters.
const REFUSAL_CHARS: usize = LOG_RING_BYTES / 8;

/// Everything one table shows, numbered in the order it was read. A worker's send and the main
/// thread's can reach a window the other way round, so a window keeps the highest number.
#[derive(Clone, Default, Serialize)]
pub struct Snapshot {
    seq: u64,
    groups: Value,
}

/// Every field of each request, which `docs/EXTENSION-API.md` is held to.
pub(crate) const STATUS_FIELDS: &[&str] = &["kind", "text", "done", "unit"];
pub(crate) const BADGE_FIELDS: &[&str] = &["kind", "target", "text", "tone"];
pub(crate) const ROW_FIELDS: &[&str] = &["kind", "list", "id", "target", "main", "sub", "tag"];
pub(crate) const FORM_FIELDS: &[&str] = &["kind", "title", "fields"];
/// One entry of a form's `fields`. `options`, last, is for `one-of` alone.
pub(crate) const FORM_ENTRY_FIELDS: &[&str] = &["name", "label", "type", "required", "options"];
pub(crate) const READ_FORM_FIELDS: &[&str] = &["form_id"];

/// Only the data Tervin draws leaves for the window. A submitted answer never appears here.
#[derive(Clone, Default, Serialize)]
pub struct Group {
    sidecar: String,
    status: Option<Status>,
    badges: Vec<Badge>,
    rows: Vec<Row>,
    forms: Vec<Form>,
    ended: Option<String>,
}

#[derive(Clone, Serialize)]
struct Status {
    text: String,
    done: Option<u64>,
    unit: Option<String>,
}

#[derive(Clone, Serialize)]
struct Badge {
    target: String,
    text: String,
    tone: String,
}

#[derive(Clone, Serialize)]
struct Row {
    list: String,
    id: String,
    /// The Task it is about, by id, when it is about one.
    target: Option<String>,
    main: String,
    sub: Option<String>,
    tag: Option<String>,
}

#[derive(Clone, Serialize)]
struct Form {
    form_id: String,
    title: String,
    fields: Vec<Field>,
}

/// Parse and check a whole contribution before replacing anything the person can see.
enum ContributionKind {
    Status(Status),
    Badge(Badge),
    Row(Row),
    Form(Form),
}

/// One claim about a line of a Task's work, in spec 043's shape less `failing_case`, which Review
/// offers to type at a prompt: nothing a sidecar says fills a pane (spec 041 T026).
struct Finding {
    task: String,
    finding: ReviewFinding,
}

impl Finding {
    fn read(input: &Fields<'_>) -> Result<Self, String> {
        input.only(&[
            "kind", "task", "id", "path", "line", "end_line", "side", "severity", "text",
            "evidence",
        ])?;
        let number = |key: &str| {
            input
                .0
                .get(key)
                .map(|v| {
                    v.as_u64()
                        .filter(|n| *n > 0)
                        .ok_or_else(|| format!("The field “{key}” needs a line number from 1."))
                })
                .transpose()
        };
        let side = match input.0.get("side").map(Value::as_str) {
            None | Some(Some("new")) => Side::New,
            Some(Some("old")) => Side::Old,
            Some(_) => return Err("The field “side” is new or old.".into()),
        };
        let finding = ReviewFinding {
            id: input.optional("id", ROW_CHARS)?,
            path: input.text("path", PATH_CHARS)?,
            line: number("line")?.ok_or("The field “line” needs a line number from 1.")?,
            end_line: number("end_line")?,
            side,
            severity: input.optional("severity", LABEL_CHARS)?,
            text: input.text("text", findings::MAX_TEXT_CHARS)?,
            failing_case: None,
            evidence: input.optional("evidence", findings::MAX_TEXT_CHARS)?,
            cut: Vec::new(),
        };
        if finding.path.is_empty() || finding.text.is_empty() {
            return Err("A finding needs a path and some text.".into());
        }
        Ok(Self {
            task: input.text("task", ROW_CHARS)?,
            finding,
        })
    }

    /// The row this becomes, a candidate on the unfinished Task it names by id or key, with the
    /// hunk its line is on in that Task's changes now.
    fn on_its_task(
        self,
        state: &AppState,
        root: &Path,
        name: &str,
        run: &tervin_core::RunId,
    ) -> Result<KeptFinding, String> {
        let task = task_named(state, root, &self.task)?
            .filter(|task| !matches!(task.status, TaskStatus::Done | TaskStatus::Cancelled))
            .ok_or_else(|| format!("There is no unfinished Task “{}”.", self.task))?;
        let patch = task.worktree.as_deref().and_then(|tree| {
            let path = Some(self.finding.path.clone());
            let mode = git_service::DiffMode::WorkingTree;
            let files =
                crate::commands::review_diff(&state.git, Path::new(tree), mode, path).ok()?;
            crate::reviewers::hunk_of(&files, &self.finding)
        });
        Ok(KeptFinding {
            id: tervin_work::mint_id("fnd"),
            task_id: task.id,
            // One launch's findings are drawn together, and its Run names them (#829).
            run_id: run.to_string(),
            // The words Rules and the audit call it by, which `reviewers.toml` may not take.
            reviewer: actor(name),
            head: None,
            patch,
            finding: self.finding,
            diff_mark: String::new(),
            not_drawn: 0,
            state: FindingState::Candidate,
            judged_by: None,
            judged_at: None,
            created_at: tervin_core::now(),
        })
    }
}

/// A closed list of keys at each level. Even a field that would be ignored by a normal
/// deserialiser, such as a total beside a count, must refuse the whole object (FR-008).
struct Fields<'a>(&'a Map<String, Value>);

impl<'a> Fields<'a> {
    fn only(&self, allowed: &[&str]) -> Result<(), String> {
        if let Some(key) = self.0.keys().find(|k| !allowed.contains(&k.as_str())) {
            return Err(format!("Tervin does not accept the field “{key}” here."));
        }
        Ok(())
    }

    fn word(&self, key: &str) -> Result<&'a str, String> {
        self.0
            .get(key)
            .and_then(Value::as_str)
            .ok_or_else(|| format!("The field “{key}” needs text."))
    }

    fn text(&self, key: &str, cap: usize) -> Result<String, String> {
        limited(self.word(key)?, key, cap)
    }

    fn optional(&self, key: &str, cap: usize) -> Result<Option<String>, String> {
        self.0
            .contains_key(key)
            .then(|| self.text(key, cap))
            .transpose()
    }

    fn array(&self, key: &str) -> Result<&'a [Value], String> {
        self.0
            .get(key)
            .and_then(Value::as_array)
            .map(Vec::as_slice)
            .ok_or_else(|| format!("The field “{key}” needs an array."))
    }
}

fn limited(raw: &str, key: &str, cap: usize) -> Result<String, String> {
    let text = clean_text(raw);
    if text.chars().count() > cap {
        return Err(format!("The field “{key}” holds at most {cap} characters."));
    }
    Ok(text)
}

impl Form {
    fn read_field(value: &Value) -> Result<Field, String> {
        let field = Fields(
            value
                .as_object()
                .ok_or("Each form field needs a name and a type.")?,
        );
        let name = field.text("name", LABEL_CHARS)?;
        check_form_field_name(&name)?;
        let kind = field
            .word("type")
            .map_err(|_| format!("The field “{name}” needs a type."))?;
        let allowed = if kind == "one-of" {
            FORM_ENTRY_FIELDS
        } else {
            &FORM_ENTRY_FIELDS[..FORM_ENTRY_FIELDS.len() - 1]
        };
        let required = match field.0.get("required") {
            None => false,
            Some(Value::Bool(b)) => *b,
            Some(_) => return Err(format!("In “{name}”, `required` is true or false.")),
        };
        field
            .only(allowed)
            .map_err(|why| format!("In “{name}”, {why}"))?;
        let kind = match kind {
            "string" => FieldKind::String,
            "number" => FieldKind::Number,
            "integer" => FieldKind::Integer,
            "boolean" => FieldKind::Boolean,
            "one-of" => {
                let options = field
                    .array("options")
                    .map_err(|_| format!("The field “{name}” needs an array of options."))?
                    .iter()
                    .map(|v| {
                        let s = v
                            .as_str()
                            .ok_or_else(|| format!("Every option for “{name}” must be text."))?;
                        limited(s, "options", ROW_CHARS)
                    })
                    .collect::<Result<_, _>>()?;
                FieldKind::OneOf { options }
            }
            _ => {
                return Err(format!(
                    "The field “{name}” has type “{kind}”, which Tervin cannot draw."
                ))
            }
        };
        Ok(Field {
            name,
            label: field.optional("label", LABEL_CHARS)?,
            kind,
            required,
        })
    }

    fn read(input: &Fields<'_>) -> Result<Self, String> {
        input.only(FORM_FIELDS)?;
        let title = input.text("title", LABEL_CHARS)?;
        let entries = input.array("fields")?;
        if entries.len() > MOST_FIELDS {
            return Err(format!("A form can have at most {MOST_FIELDS} fields."));
        }
        let mut fields: Vec<Field> = Vec::new();
        for entry in entries {
            let field = Self::read_field(entry)?;
            if fields.iter().any(|f| f.name == field.name) {
                return Err(format!(
                    "The field “{}” appears twice in this form.",
                    field.name
                ));
            }
            fields.push(field);
        }
        check_form(&fields)?;
        // An answer to an old sheet can never name a new one, even across a restart.
        static NEXT_FORM: AtomicU64 = AtomicU64::new(1);
        let form_id = format!("form-{}", NEXT_FORM.fetch_add(1, Ordering::Relaxed));
        Ok(Self {
            form_id,
            title,
            fields,
        })
    }
}

impl ContributionKind {
    /// `place` answers the id of what a badge or a row names, or why nothing can be put on it.
    fn read(
        input: &Fields<'_>,
        place: impl Fn(On, &str) -> Result<String, String>,
    ) -> Result<Self, String> {
        match input.word("kind")? {
            "status" => {
                input.only(STATUS_FIELDS)?;
                let done = input
                    .0
                    .get("done")
                    .map(|v| {
                        v.as_u64()
                            .ok_or("The count “done” must be a non-negative integer.")
                    })
                    .transpose()?;
                Ok(Self::Status(Status {
                    text: input.text("text", STATUS_CHARS)?,
                    done,
                    unit: input.optional("unit", STATUS_CHARS)?,
                }))
            }
            "badge" => {
                input.only(BADGE_FIELDS)?;
                let target = input.text("target", ROW_CHARS)?;
                let text = input.text("text", BADGE_CHARS)?;
                let tone = input.word("tone")?;
                if !matches!(tone, "neutral" | "info" | "warn") {
                    return Err(format!(
                        "The badge tone “{tone}” must be neutral, info or warn."
                    ));
                }
                no_claim(&text)?;
                Ok(Self::Badge(Badge {
                    target: place(On::Any, &target)?,
                    text,
                    tone: tone.to_string(),
                }))
            }
            "row" => {
                input.only(ROW_FIELDS)?;
                let target = input.optional("target", ROW_CHARS)?;
                let row = Row {
                    list: input.text("list", ROW_CHARS)?,
                    id: input.text("id", ROW_CHARS)?,
                    main: input.text("main", ROW_CHARS)?,
                    sub: input.optional("sub", ROW_CHARS)?,
                    tag: input.optional("tag", ROW_CHARS)?,
                    target: target.map(|target| place(On::Task, &target)).transpose()?,
                };
                if row.target.is_some() {
                    for text in [Some(&row.main), row.sub.as_ref(), row.tag.as_ref()] {
                        no_claim(text.map_or("", String::as_str))?;
                    }
                }
                Ok(Self::Row(row))
            }
            "form" => Form::read(input).map(Self::Form),
            other => Err(format!(
                "Tervin does not know the contribution kind “{other}”."
            )),
        }
    }
}

impl ContributionKind {
    /// What it is about, where it is about something.
    fn target(&self) -> Option<(On, &str)> {
        match self {
            Self::Badge(badge) => Some((On::Any, &badge.target)),
            Self::Row(row) => Some((On::Task, row.target.as_deref()?)),
            Self::Status(_) | Self::Form(_) => None,
        }
    }
}

/// What a contribution may be put on.
#[derive(Clone, Copy, PartialEq, Eq)]
enum On {
    /// A pane, a Task, a Thread or background work.
    Any,
    Task,
}

fn nothing_there(target: &str) -> String {
    format!("There is nothing here named “{target}” to put it on.")
}

/// The Task on the board of the project at `root` with that id or key.
fn task_named(
    state: &AppState,
    root: &Path,
    named: &str,
) -> Result<Option<tervin_work::Task>, String> {
    let filter = tervin_work::TaskFilter {
        project_root: Some(crate::work::project_key(root)),
        ..Default::default()
    };
    // As the board reads it: one card nobody can read does not take the others with it.
    let (tasks, _) = state
        .work
        .tasks_naming_unreadable(&filter)
        .map_err(|e| format!("The board could not be read: {e}"))?;
    Ok(tasks
        .into_iter()
        .find(|task| task.id.as_str() == named || task.key == named))
}

/// The id of what `target` names now, for `shared` to put something on. Never held for a future
/// pane or card.
fn place(state: &AppState, shared: &Shared, on: On, target: &str) -> Result<String, String> {
    // One whose session ended keeps its record for what it printed. The window has dropped its id.
    let pane = || {
        let id = tervin_core::PaneId::from_external(target);
        state.panes.read().get(&id).is_some_and(|pane| !pane.exited)
    };
    if shared.owner == Owner::Person {
        // Nothing an extension can ask for names a Task, so one is not told whether it is there.
        return (on == On::Any && pane())
            .then(|| target.to_string())
            .ok_or_else(|| nothing_there(target));
    }
    let other = || {
        state
            .tasks
            .get(&tervin_core::BackgroundTaskId::from_external(target))
            .is_some()
            || matches!(
                state
                    .store
                    .get_thread(&tervin_core::ThreadId::from_external(target)),
                Ok(Some(_))
            )
    };
    if on == On::Any && (pane() || other()) {
        return Ok(target.to_string());
    }
    match task_named(state, &shared.root, target)? {
        Some(task) => Ok(task.id.to_string()),
        None => Err(nothing_there(target)),
    }
}

/// Take away what every program put on `target`, a pane that ended or a Task that was deleted.
pub fn target_gone(state: &AppState, target: &str) {
    for all in [&state.sidecars, &state.programs] {
        for shared in all.all() {
            if let Some(group) = &mut shared.session.lock().group {
                group.badges.retain(|badge| badge.target != target);
                group
                    .rows
                    .retain(|row| row.target.as_deref() != Some(target));
            }
        }
        all.publish(|| state.project_root());
    }
}

/// Replacing a kept key changes neither its place nor how many the sidecar has used.
fn put<T>(
    kept: &mut Vec<T>,
    item: T,
    same_key: impl Fn(&T, &T) -> bool,
    cap: usize,
    what: &str,
) -> Result<(), String> {
    if let Some(old) = kept.iter_mut().find(|old| same_key(old, &item)) {
        *old = item;
    } else if kept.len() >= cap {
        return Err(format!("A program can keep at most {cap} {what}."));
    } else {
        kept.push(item);
    }
    Ok(())
}

impl Group {
    fn contribute(&mut self, item: ContributionKind) -> Result<Value, String> {
        match item {
            ContributionKind::Status(status) => self.status = Some(status),
            ContributionKind::Badge(badge) => put(
                &mut self.badges,
                badge,
                |a, b| a.target == b.target,
                MOST_BADGES,
                "badges",
            )?,
            ContributionKind::Row(row) => put(
                &mut self.rows,
                row,
                |a, b| a.list == b.list && a.id == b.id,
                MOST_ROWS,
                "rows",
            )?,
            ContributionKind::Form(form) => {
                if self.forms.len() >= OPEN_FORMS {
                    return Err(format!(
                        "A program can have only {OPEN_FORMS} open form at a time."
                    ));
                }
                let reply = json!({ "ok": true, "form_id": form.form_id });
                self.forms.push(form);
                return Ok(reply);
            }
        }
        Ok(json!({ "ok": true }))
    }
}

/// One launch. A new process with the same name gets neither the nonce nor any old answers.
#[derive(Default)]
pub(crate) struct Session {
    nonce: Option<String>,
    /// When the minute its calls are counted in began, and how many there were.
    calls: Option<(Instant, u32)>,
    /// The id its Run is sealed under when it ends, and its findings are kept under until then.
    run: tervin_core::RunId,
    process: Option<ChildProcess>,
    group: Option<Group>,
    answers: VecDeque<(String, FormAnswer)>,
}

impl Session {
    fn owns(&self, nonce: &str) -> bool {
        self.nonce
            .as_ref()
            .is_some_and(|live| same(live.as_bytes(), nonce.as_bytes()))
    }

    fn contribute(&mut self, name: &str, item: ContributionKind) -> Result<Value, String> {
        if let Some(group) = &mut self.group {
            return group.contribute(item);
        }
        let mut group = Group {
            sidecar: name.to_string(),
            ..Group::default()
        };
        let reply = group.contribute(item)?;
        self.group = Some(group);
        Ok(reply)
    }

    fn read_form(&self, id: &str) -> Result<Value, String> {
        if self
            .group
            .as_ref()
            .is_some_and(|g| g.forms.iter().any(|f| f.form_id == id))
        {
            return Ok(crate::disclosure::form_row(None));
        }
        let (_, answer) = self
            .answers
            .iter()
            .find(|(key, _)| key == id)
            .ok_or_else(|| format!("This program has no form named “{id}”."))?;
        Ok(crate::disclosure::form_row(Some(answer)))
    }

    /// Count one more call, in the minute it falls in.
    pub(crate) fn called(&mut self) -> u32 {
        let now = Instant::now();
        let (since, n) = match self.calls {
            Some((since, n)) if now.duration_since(since) < Duration::from_secs(60) => {
                (since, n.saturating_add(1))
            }
            _ => (now, 1),
        };
        self.calls = Some((since, n));
        n
    }

    /// What it is showing now, or its exit line.
    pub(crate) fn shown(&self) -> Option<Group> {
        self.group.clone()
    }

    /// What it has on panes, and nothing else it shows.
    fn on_panes(&self, name: &str) -> Option<Group> {
        let badges = self.group.as_ref()?.badges.clone();
        (!badges.is_empty()).then(|| Group {
            sidecar: name.to_string(),
            badges,
            ..Group::default()
        })
    }

    /// Take away what was shown under an ask the person has withdrawn.
    pub(crate) fn take_back(&mut self, ask: Ask) {
        let Some(group) = &mut self.group else {
            return;
        };
        match ask {
            Ask::ShowStatus => group.status = None,
            Ask::ShowRow => group.rows.clear(),
            Ask::ShowPaneStatus => group.badges.clear(),
            // Its program is told so if the ask is given back, rather than waiting for good.
            Ask::ShowForm => {
                let taken = group.forms.drain(..);
                self.answers
                    .extend(taken.map(|form| (form.form_id, FormAnswer::Cancelled)));
                while self.answers.len() > KEPT_ANSWERS {
                    self.answers.pop_front();
                }
            }
            Ask::ReadPaneCwd => {}
        }
    }

    pub(crate) fn answer(&mut self, id: &str, answer: FormAnswer) -> Result<(), String> {
        let missing = || format!("This program has no open form named “{id}”.");
        let group = self.group.as_mut().ok_or_else(missing)?;
        let form = group
            .forms
            .first()
            .filter(|f| f.form_id == id)
            .ok_or_else(missing)?;
        answer.check(&form.fields)?;
        group.forms.clear();
        if self.answers.len() >= KEPT_ANSWERS {
            self.answers.pop_front();
        }
        self.answers.push_back((id.to_string(), answer));
        Ok(())
    }

    fn close(&mut self) {
        self.nonce = None;
        self.answers.clear();
        if let Some(form) = self.group.take().and_then(|mut g| g.forms.pop()) {
            self.answers
                .push_back((form.form_id, FormAnswer::Cancelled));
        }
    }

    fn exit(&mut self, name: &str) {
        // A project close already retired the launch. Its exit belongs to the old project.
        if self.nonce.is_none() {
            return;
        }
        self.close();
        let at = jiff::ZonedDateTime::now().strftime("%H:%M");
        self.group = Some(Group {
            sidecar: name.to_string(),
            ended: Some(format!("{name} exited at {at}")),
            ..Group::default()
        });
    }
}

impl Sidecars {
    fn groups(&self, root: &Path) -> Vec<Group> {
        let mut groups: Vec<_> = self
            .table
            .lock()
            .values()
            .filter_map(|s| match self.owner {
                Owner::Project => (s.root == root).then(|| s.session.lock().group.clone())?,
                Owner::Person => s.session.lock().on_panes(&s.name),
            })
            .collect();
        groups.sort_by(|a, b| a.sidecar.cmp(&b.sidecar));
        groups
    }

    /// Send what is shown now if it is not what was sent last, and answer it. A window's own read
    /// is this too: were it told of a list nobody was sent, taking that list back to the last one
    /// sent would look like no change, and the window would keep it.
    pub(crate) fn publish(&self, project: impl FnOnce() -> PathBuf) -> Snapshot {
        let mut sent = self.publishing.lock();
        // A socket worker waiting to publish may have outlived the project it started in.
        let groups = json!(self.groups(&canonical(&project())));
        if sent.groups == groups {
            return sent.clone();
        }
        *sent = Snapshot {
            seq: sent.seq + 1,
            groups,
        };
        let event = match self.owner {
            Owner::Project => CONTRIBUTIONS_EVENT,
            Owner::Person => EXTENSION_CONTRIBUTIONS_EVENT,
        };
        self.tell(event, json!(*sent));
        sent.clone()
    }
}

/// What the window draws for the open project, including one line for each exit.
pub fn contributions(state: &AppState) -> Snapshot {
    state.sidecars.publish(|| state.project_root())
}

/// What the person's extensions have on panes, whichever project is open.
pub fn extension_contributions(state: &AppState) -> Snapshot {
    state.programs.publish(|| state.project_root())
}

/// The socket has attributed the line. Check the same nonce again under the lock that
/// retires it, after any work (including a badge's database lookup) that could take time.
pub(crate) fn request(
    state: &AppState,
    name: &str,
    nonce: &str,
    verb: &str,
    fields: &Map<String, Value>,
) -> Result<Value, String> {
    let root = canonical(&state.project_root());
    let shared = state
        .sidecars
        .get(name, &root)
        .ok_or(crate::ctl::DEAD_NONCE)?;
    serve(state, &shared, nonce, verb, fields, &|| Ok(()))
}

/// [`request`] for a run already found, of either owner. `commit` is asked last, once the request
/// is known to be good and under the lock what is shown changes in, and a refusal from it undoes
/// the request: an extension's ask can be withdrawn while its call is handled.
pub(crate) fn serve(
    state: &AppState,
    shared: &Shared,
    nonce: &str,
    verb: &str,
    fields: &Map<String, Value>,
    commit: &dyn Fn() -> Result<(), String>,
) -> Result<Value, String> {
    let name = shared.name.as_str();
    let fields = Fields(fields);
    let live = || -> Result<_, String> {
        let session = shared.session.lock();
        if !session.owns(nonce) {
            return Err(crate::ctl::DEAD_NONCE.to_string());
        }
        Ok(session)
    };
    let handle = || {
        if verb == crate::cli::VERB_READ_FORM {
            fields.only(READ_FORM_FIELDS)?;
            let id = fields.word("form_id")?;
            let session = live()?;
            let reply = session.read_form(id)?;
            commit()?;
            return Ok(reply);
        }
        if verb == crate::cli::VERB_LIST_PANES {
            fields.only(&[])?;
            let _session = live()?;
            let panes: Vec<_> = state
                .ctl_pane_rows()
                .iter()
                .map(crate::disclosure::pane_cwd_row)
                .collect();
            commit()?;
            return Ok(json!({ "ok": true, "panes": panes }));
        }
        if fields.word("kind")? == "finding" {
            let run = live()?.run.clone();
            let found = Finding::read(&fields)?.on_its_task(state, &shared.root, name, &run)?;
            // Held over the write, so a launch that has ended adds nothing to the board.
            let session = live()?;
            let kept = state.work.add_finding(&found, findings::MAX_FINDINGS);
            drop(session);
            return match kept {
                Ok(true) => {
                    state.sidecars.tell("partner://changed", Value::Null);
                    Ok(json!({ "ok": true }))
                }
                Ok(false) => Err(format!(
                    "A sidecar can keep at most {} findings on a Task.",
                    findings::MAX_FINDINGS
                )),
                Err(e) => Err(format!("The finding could not be kept: {e}")),
            };
        }
        let there = |on, target: &str| place(state, shared, on, target);
        let item = ContributionKind::read(&fields, there)?;
        let mut session = live()?;
        // Asked again with the lock [`target_gone`] takes: a pane that closed since then would
        // leave a badge nothing removes.
        if let Some((on, target)) = item.target() {
            there(on, target)?;
        }
        let before = session.group.clone();
        let reply = session.contribute(name, item)?;
        if let Err(why) = commit() {
            session.group = before;
            return Err(why);
        }
        drop(session);
        shared.owner.table(state).publish(|| state.project_root());
        Ok(reply)
    };
    handle().map_err(|why| {
        // An unknown key can itself be most of a request line. Keep the same single
        // sentence in the reply and the ring, even for a key larger than the ring.
        let mut sentence = clean_to(&why, REFUSAL_CHARS);
        if !sentence.ends_with('.') {
            sentence.push('.');
        }
        shared.note(&format!("[tervin] {sentence}"));
        sentence
    })
}

/// Check the answer while the sheet is still pending. A mistake leaves it open to answer again.
pub fn answer_form(
    state: &AppState,
    sidecar: &str,
    form_id: &str,
    answer: FormAnswer,
) -> Result<(), String> {
    let root = canonical(&state.project_root());
    let shared = state
        .sidecars
        .get(sidecar, &root)
        .ok_or_else(|| format!("There is no sidecar named “{sidecar}” in this project."))?;
    shared.session.lock().answer(form_id, answer)?;
    state.sidecars.publish(|| state.project_root());
    Ok(())
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_program_found_through_a_relative_path_entry_is_refused() {
        let found = super::named_absolutely(PathBuf::from("node_modules/.bin/tool"), "tool");
        assert!(found.unwrap_err().contains("relative PATH entry"));
        assert!(super::named_absolutely(PathBuf::from("/usr/bin/tool"), "tool").is_ok());
    }

    use super::*;

    #[test]
    fn an_unproven_binary_reads_could_not_check_and_never_not_installed() {
        let said = missing(
            &tervin_core::binaries::Located::Unproven {
                reason: "the login shell did not answer".into(),
            },
            "indexer",
        );
        assert!(said.contains("could not check"), "{said}");
        assert!(
            !said.contains("not installed") && !said.contains("not on"),
            "{said}"
        );
    }

    #[test]
    fn a_nonce_is_compared_whole() {
        assert!(same(b"abcd", b"abcd"));
        assert!(!same(b"abcd", b"abce"));
        assert!(!same(b"abcd", b"abc"));
        assert_eq!(nonce().unwrap().len(), 64);
    }

    fn offer(session: &mut Session, fields: Value) -> Result<Value, String> {
        let item = ContributionKind::read(&Fields(fields.as_object().unwrap()), |on, id| {
            (on == On::Task || id.starts_with("pane-"))
                .then(|| id.to_string())
                .ok_or_else(|| nothing_there(id))
        })?;
        session.contribute("indexer", item)
    }

    #[test]
    fn a_ctl_form_stays_open_until_the_reply_fits_and_never_publishes_values() {
        let mut session = Session::default();
        let ask = json!({
            "kind": "form", "title": "Choose", "fields": [
                {"name": "label", "type": "string"},
                {"name": "size", "type": "integer"},
                {"name": "ratio", "type": "number"},
                {"name": "fresh", "type": "boolean"},
                {"name": "mode", "type": "one-of", "options": ["fast", "full"]}
            ]
        });
        let reply = offer(&mut session, ask).unwrap();
        let id = reply["form_id"].as_str().unwrap();
        let fields = &json!(session.group)["forms"][0]["fields"];
        assert_eq!(fields[4]["type"], "one-of");
        assert_eq!(fields[4]["options"], json!(["fast", "full"]));
        let answer = |values| {
            serde_json::from_value::<FormAnswer>(json!({"state": "answered", "values": values}))
                .unwrap()
        };
        for values in [
            json!({"other": 1}),
            json!({"label": {"nested": true}}),
            json!({"size": 1.5}),
            json!({"ratio": "1"}),
            json!({"fresh": 1}),
            json!({"mode": "slow"}),
        ] {
            assert!(session.answer(id, answer(values)).is_err());
            assert_eq!(session.read_form(id).unwrap()["state"], "pending");
        }
        let values = json!({"label": "  my words\n", "size": -1, "ratio": 0.5, "fresh": false, "mode": "fast"});
        session.answer(id, answer(values.clone())).unwrap();
        assert_eq!(session.read_form(id).unwrap()["values"], values);
        assert!(session.answer(id, FormAnswer::Declined).is_err());
        assert_eq!(json!(session.group)["forms"], json!([]));
        assert!(!json!(session.group).to_string().contains("my words"));
    }

    #[test]
    fn ctl_form_answers_are_bounded_and_die_with_the_nonce() {
        let mut session = Session {
            nonce: Some("first".into()),
            ..Session::default()
        };
        let ask = json!({"kind": "form", "title": "Ask", "fields": []});
        let mut ids = Vec::new();
        for _ in 0..=KEPT_ANSWERS {
            let reply = offer(&mut session, ask.clone()).unwrap();
            let id = reply["form_id"].as_str().unwrap();
            session.answer(id, FormAnswer::Declined).unwrap();
            ids.push(id.to_string());
        }
        assert!(session.read_form(&ids[0]).is_err());
        assert_eq!(session.read_form(&ids[1]).unwrap()["state"], "declined");
        let reply = offer(&mut session, ask).unwrap();
        let pending = reply["form_id"].as_str().unwrap();
        session.exit("indexer");
        assert!(!session.owns("first"));
        assert!(session.read_form(&ids[1]).is_err());
        assert_eq!(session.read_form(pending).unwrap()["state"], "cancelled");
        assert!(session.answer(pending, FormAnswer::Declined).is_err());
    }

    /// A program with a badge on a pane that nobody was told of yet, in the table of extensions.
    fn with_a_badge() -> (Sidecars, Arc<Shared>, Arc<Mutex<Vec<Value>>>) {
        let all = Sidecars::of_extensions();
        let listing = Listing {
            owner: Owner::Person,
            root: PathBuf::new(),
            digest: String::new(),
            consent: Consent::Unasked,
            declared: Err(String::new()),
            asks: Vec::new(),
            confinement: None,
            views: Vec::new(),
        };
        let declared = Sidecar {
            name: "dev.cluster".into(),
            command: "x".into(),
            args: Vec::new(),
            cwd: None,
            restart: Restart::Never,
        };
        let shared = Shared::new(&listing, &declared, &[], Life::Running);
        all.table
            .lock()
            .insert(declared.name.clone(), Arc::clone(&shared));
        let told = Arc::new(Mutex::new(Vec::new()));
        let kept = Arc::clone(&told);
        all.set_tell(Arc::new(move |_, sent| kept.lock().push(sent)));
        all.publish(PathBuf::new);
        let badge = json!({"kind": "badge", "target": "pane-1", "text": "dev", "tone": "info"});
        offer(&mut shared.session.lock(), badge).unwrap();
        (all, shared, told)
    }

    // #956, review: a window that opens between a contribution and the word of it.
    #[test]
    fn a_window_that_read_a_badge_nobody_was_told_of_yet_is_told_when_it_goes() {
        let (all, shared, told) = with_a_badge();
        let read = all.publish(PathBuf::new);
        assert_eq!(read.groups[0]["badges"][0]["text"], "dev");
        shared.session.lock().take_back(Ask::ShowPaneStatus);
        all.publish(PathBuf::new);
        let told = told.lock();
        let last = told.last().unwrap();
        assert_eq!(last["groups"], json!([]));
        assert!(last["seq"].as_u64().unwrap() > read.seq, "{last}");
    }

    #[test]
    fn what_goes_on_a_pane_or_a_task_cannot_say_approved_or_that_something_waits() {
        let badge = |text: &str| {
            offer(
                &mut Session::default(),
                json!({"kind": "badge", "target": "pane-1", "text": text, "tone": "info"}),
            )
        };
        for text in [
            "approved",
            "✓ APPROVED",
            "pre-approved",
            "Allowed",
            "permitted",
            "authorised",
            "waiting",
            "awaits CI",
            "needs you",
            "your-turn",
        ] {
            let said = badge(text).unwrap_err();
            assert!(
                said.contains("not a word a program can put"),
                "{text}: {said}"
            );
        }
        for text in ["dev", "3 todo", "shallow", "2 failed", "young"] {
            assert!(badge(text).is_ok(), "{text}");
        }
        // Every text of a row on a Task, and none of one that stays in Settings.
        for field in ["main", "sub", "tag"] {
            let mut row = json!({"kind": "row", "list": "l", "id": "a", "main": "m"});
            row[field] = json!("Wait for the build");
            assert!(offer(&mut Session::default(), row.clone()).is_ok());
            row["target"] = json!("tsk_1");
            assert!(offer(&mut Session::default(), row).is_err(), "{field}");
        }
    }

    #[test]
    fn ctl_badges_can_be_replaced_at_the_limit_but_never_partly_accepted() {
        let mut session = Session::default();
        let mut badge =
            json!({"kind": "badge", "target": "missing", "text": "old", "tone": "info"});
        assert!(offer(&mut session, badge.clone())
            .unwrap_err()
            .contains("missing"));
        assert!(session.group.is_none());
        for i in 0..MOST_BADGES {
            badge["target"] = json!(format!("pane-{i}"));
            offer(&mut session, badge.clone()).unwrap();
        }
        badge["target"] = json!("pane-new");
        assert!(offer(&mut session, badge.clone())
            .unwrap_err()
            .contains("50"));
        badge["target"] = json!("pane-0");
        badge["text"] = json!("\u{202e}a\n  b\u{7}");
        offer(&mut session, badge.clone()).unwrap();
        badge["text"] = json!("too late");
        badge["extra"] = json!(true);
        assert!(offer(&mut session, badge).unwrap_err().contains("extra"));
        let group = session.group.unwrap();
        assert_eq!(group.badges.len(), MOST_BADGES);
        assert_eq!(group.badges[0].text, "a b");
    }
}
