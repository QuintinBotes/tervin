//! review-voice, the owner's code reviewer, run as a child process and drawn as what it said.
//!
//! Spec 020. review-voice is a Node program shipped as a Claude Code plugin: one bundle,
//! `review-voice.mjs`, and a SQLite store of its own. Tervin runs none of it in its own process
//! (`docs/EXTENSIBILITY.md`): this module builds every argv Tervin may send, spawns `node
//! <bundle> <argv>` with a bound, and hands back what review-voice printed. Every policy state
//! the interface draws comes from that output; Tervin's own words are the exit code and the
//! sentences for what is absent.
//!
//! `specs/020-review-voice/review-gate.md` is the design this follows, and `reviews/` holds what
//! each review of it said.
//!
//! ## One verb run here reaches the network
//!
//! `--version`, `status`, `policy` (`show` and `approve <id>`), `calibrate`, `feedback` and
//! `explain`. [`ALLOWED_VERBS`]
//! is the list, and `every_argv_starts_with_an_allowed_verb` holds each builder to it. They read
//! and write review-voice's SQLite file and reach nothing. `queue` reads GitHub, on a press of its
//! own ([`queue_with`]). The one verb that sends code, `review`, is [`crate::review_voice_run`]'s,
//! behind its sheet.
//!
//! ## The child is given almost nothing
//!
//! Its environment is cleared and rebuilt from four variables ([`child_env`]), its working
//! directory is `/` and its `PATH` is `/var/empty`, so no inherited `GIT_DIR`, `NODE_OPTIONS` or
//! `REVIEW_VOICE_*` reaches it, and review-voice's own `git rev-parse` finds no git and no
//! repository, and so reads no repository's `.review-voice/config.yaml`. `queue` alone runs in the
//! project, with the search path its `gh` and `git` are on.
//!
//! ## Pinned to what was tested
//!
//! [`MIN_VERSION`] is 1.30.0, the version every test here ran against. An older bundle is refused
//! with that sentence rather than run, because its output is a contract nobody here has read.

use std::cell::Cell;
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::time::{Duration, Instant, SystemTime};

use parking_lot::{Mutex, MutexGuard};
use serde::{Deserialize, Serialize};
use tervin_core::binaries::{self, Located};
use tervin_core::requests::{asked, Feature, To};

use crate::project_extras::services::{MayAsk, GITHUB};

/// The version every test here ran against.
///
/// A pin to the contract Tervin read, not a claim about what an older one lacks: what an older
/// bundle prints is a shape nobody has checked, and drawing it would be drawing a guess.
pub const MIN_VERSION: (u32, u32, u32) = (1, 30, 0);

/// The `kv` key Settings writes the bundle's path under.
pub const BUNDLE_KEY: &str = "review_voice.bundle";

/// The only file name Tervin hands to `node`. A guard against a slip in Settings, not a
/// security boundary: the path is the person's own choice.
const BUNDLE_NAME: &str = "review-voice.mjs";

/// Every first word an argv from this module may have.
pub const ALLOWED_VERBS: [&str; 7] = [
    "--version",
    "status",
    "policy",
    "calibrate",
    "feedback",
    "explain",
    "queue",
];

/// The child's whole `PATH`: a directory macOS keeps empty, so review-voice can run no program
/// by name. None of the store's verbs needs one; `status` and `calibrate` ask `git` only whether
/// their directory is a repository, and a `git` that cannot be found answers no.
const CHILD_PATH: &str = "/var/empty";

/// How long `node` may take to be found. The login shell's PATH is read at startup, so this is
/// a string search; two seconds is the wait `providers.rs` gives the same lookup.
pub(crate) const NODE_LOOKUP: Duration = Duration::from_secs(2);

/// `--version` is a print and an exit. Ten seconds is Node's start on a cold disk with room.
pub const VERSION_BOUND: Duration = Duration::from_secs(10);

/// Every other verb is one SQLite transaction. Thirty seconds is far past any measured here
/// (under a second) and short enough to say "stopped" while someone is still looking.
pub const STORE_BOUND: Duration = Duration::from_secs(30);

/// `queue` asks GitHub about each pull request in turn, a few requests each. Ninety seconds is
/// room for the twenty it lists by default and still inside [`PRESS_BOUND`].
const QUEUE_BOUND: Duration = Duration::from_secs(90);

/// [`QUEUE_BOUND`]'s verb. It reads only, and never starts a review.
const QUEUE_ARGV: [&str; 2] = ["queue", "--json"];

/// What `watch` gives a review between SIGTERM and SIGKILL (`help.ts:914`), used for the same
/// purpose: review-voice closes its store on SIGTERM, which takes a moment.
pub const KILL_GRACE: Duration = Duration::from_secs(10);

/// How long a child sent SIGKILL is waited for. It ends at once unless the kernel holds it, as
/// a dead network mount does; past this a thread of its own waits, and the press does not.
const REAP_GRACE: Duration = Duration::from_secs(5);

/// How long quitting waits for a spawn in flight. One takes milliseconds.
const CLOSE_WAIT: Duration = Duration::from_secs(2);

/// The longest a press waits for one command: `--version` and three store verbs at their bounds,
/// and the file lookups between them, which a dead network mount would hold for ever.
pub const PRESS_BOUND: Duration = Duration::from_secs(120);

/// How long each pipe's reader is waited for once the child is reaped. A descendant that left
/// the group holding the pipe would otherwise hold the call; past this the reader is abandoned.
const DRAIN_GRACE: Duration = Duration::from_secs(5);

/// The largest stdout read. `policy show` of a store with every rule's provenance measured a few
/// kilobytes here; past this the output is not review-voice's answer and is refused whole.
const STDOUT_LIMIT: u64 = 32 * 1024 * 1024;

/// How much of stderr is kept: the end, where a refusal is.
const STDERR_TAIL: usize = 16 * 1024;

/// review-voice's own store file name inside its data directory (`store/paths.ts:33-35`).
pub const STORE_FILE: &str = "review-voice.db";

/// One review-voice command at a time from this process. Two `calibrate`s at once can both
/// read one scope's highest version and collide (round 2, finding 8); Tervin does not start
/// the second.
static STORE_LOCK: Mutex<()> = Mutex::new(());

/// The process groups of review-voice children not yet reaped, for [`stop_all`] on the way out.
/// A pid is removed before it is reaped, so a pid in here cannot have been given to another
/// process.
static RUNNING: Mutex<Running> = Mutex::new(Running {
    closing: false,
    pids: Vec::new(),
});

struct Running {
    /// Set by [`stop_all`]; nothing is started after it.
    closing: bool,
    pids: Vec<libc::pid_t>,
}

impl Running {
    /// Start a child and register it as one step. The lock this is reached through is what
    /// [`stop_all`] takes, so no child starts between its sweep and the app's end, and none is
    /// running but unregistered while it sweeps.
    fn start(&mut self, command: &mut Command) -> Result<Child, String> {
        if self.closing {
            return Err("was not started, because Tervin is quitting".into());
        }
        let child = command
            .spawn()
            .map_err(|e| format!("could not be started: {e}"))?;
        self.pids.push(child.id() as libc::pid_t);
        Ok(child)
    }

    /// Kill every child, and start no other.
    fn close(&mut self) -> usize {
        self.closing = true;
        for pid in &self.pids {
            kill_child(*pid);
        }
        self.pids.len()
    }
}

/// `f`'s answer, or a sentence when it has none by `limit`. `f` keeps its thread: a filesystem
/// call on a dead mount cannot be interrupted, and only the wait for it can be bounded.
pub fn within<T: Send + 'static>(
    limit: Duration,
    f: impl FnOnce() -> T + Send + 'static,
) -> Result<T, String> {
    let (tx, rx) = mpsc::channel();
    let deadline = Instant::now() + limit;
    std::thread::spawn(move || {
        PRESS_ENDS.set(Some(deadline));
        let _ = tx.send(f());
    });
    rx.recv_timeout(limit).map_err(|_| {
        format!(
            "This did not finish within {} s, so Tervin stopped waiting for it. Whether \
             review-voice changed its store is not known; read it again to see.",
            limit.as_secs()
        )
    })
}

thread_local! {
    /// When the press this thread works for stops waiting. A lookup that comes back after that
    /// starts nothing: the person was told it had ended and may have pressed again.
    static PRESS_ENDS: Cell<Option<Instant>> = const { Cell::new(None) };
}

/// The turn every store verb takes, or the sentence for the one still running.
fn store_turn() -> Result<MutexGuard<'static, ()>, String> {
    STORE_LOCK.try_lock_for(STORE_BOUND).ok_or_else(|| {
        "Another review-voice command is still running; try again when it ends.".into()
    })
}

// ------------------------------------------------------------------ resolution

/// A bundle Tervin may run: `node`, the file, the version it said it is, and which file that was.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Bundle {
    pub node: PathBuf,
    pub path: PathBuf,
    pub version: String,
    /// The `Located` note when `node` came from the login shell's PATH.
    pub node_note: Option<String>,
    /// The file that answered `--version`, so a spawn can tell when it was replaced.
    #[serde(skip)]
    identity: Option<Identity>,
}

/// Device, inode, size and modification time: what changes when a file is replaced or written.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Identity(u64, u64, u64, Option<SystemTime>);

impl Bundle {
    /// Whether the file is no longer the one that answered `--version`.
    pub(crate) fn changed(&self) -> bool {
        self.identity.is_some() && identity(&self.path) != self.identity
    }
}

pub(crate) fn identity(path: &Path) -> Option<Identity> {
    use std::os::unix::fs::MetadataExt;
    let meta = std::fs::metadata(path).ok()?;
    Some(Identity(
        meta.dev(),
        meta.ino(),
        meta.len(),
        meta.modified().ok(),
    ))
}

/// Find `node` without starting a shell, and the bundle, and read the bundle's version.
pub fn resolve(setting: Option<&str>) -> Result<Bundle, String> {
    let node = binaries::locate_cached("node", Instant::now() + NODE_LOOKUP);
    let Some(node) = node else {
        return Err(
            "Tervin has not finished reading your login shell's PATH, so it has not \
                    looked for node yet; open this again in a moment."
                .to_string(),
        );
    };
    resolve_with(node, setting)
}

/// [`resolve`] with `node`'s resolution given, so a test can hand it any of the four arms.
pub fn resolve_with(node: Located, setting: Option<&str>) -> Result<Bundle, String> {
    let note = node.note("node");
    let Some(node_path) = node.path().map(Path::to_path_buf) else {
        return Err(note.unwrap_or_else(|| "`node` was not found.".to_string()));
    };
    if !node_path.is_absolute() {
        return Err(format!(
            "`node` resolved to {}, which is relative to whatever directory a command runs in; \
             Tervin runs only an absolute path.",
            node_path.display()
        ));
    }
    let path = bundle_path(setting)?;
    let read = identity(&path).ok_or_else(|| format!("{} cannot be read.", path.display()))?;
    let mut bundle = Bundle {
        identity: Some(read),
        node: node_path,
        path,
        version: String::new(),
        node_note: note,
    };
    let out = spawn(&bundle, &["--version".to_string()], None, VERSION_BOUND);
    let version = out.stdout.trim().to_string();
    let answered = out.exit == Some(0) && out.stopped_after_secs.is_none() && out.problem.is_none();
    match parse_version(&version).filter(|_| answered) {
        Some(v) if v >= MIN_VERSION => {
            bundle.version = version;
            Ok(bundle)
        }
        Some(_) => Err(format!(
            "review-voice {version} is older than {min}, the version Tervin was tested against; \
             install review-voice {min} or newer.",
            min = min_version()
        )),
        None => Err(format!(
            "{} did not answer --version with a version{}. {}",
            bundle.path.display(),
            ending(&out),
            out.stderr.trim()
        )),
    }
}

fn min_version() -> String {
    let (a, b, c) = MIN_VERSION;
    format!("{a}.{b}.{c}")
}

/// The bundle of the one enabled review-voice plugin a host lists (spec 004), for a Settings
/// path left empty. With two enabled Tervin cannot tell which the person meant.
fn host_bundle_in(rows: &[crate::host_plugins::HostPluginRow]) -> Result<PathBuf, String> {
    let installs = crate::stack::enabled_installs(rows, "review-voice");
    match installs.as_slice() {
        [one] => bundle_path(one.join("dist").join(BUNDLE_NAME).to_str()),
        [] => Err(format!(
            "No path to {BUNDLE_NAME} is saved here, and no host lists review-voice enabled \
             with an install path."
        )),
        many => Err(format!(
            "No path to {BUNDLE_NAME} is saved here, and {} review-voice plugins are enabled; \
             save the path of the one to run.",
            many.len()
        )),
    }
}

/// The bundle's path from the Settings value, else from a host's plugin list, or the sentence
/// for why there is none.
pub fn bundle_path(setting: Option<&str>) -> Result<PathBuf, String> {
    let Some(raw) = setting.map(str::trim).filter(|s| !s.is_empty()) else {
        return host_bundle_in(&crate::host_plugins::read().rows);
    };
    let path = PathBuf::from(raw);
    if !path.is_absolute() {
        return Err(format!("{raw} is not an absolute path."));
    }
    if path.file_name().and_then(|n| n.to_str()) != Some(BUNDLE_NAME) {
        return Err(format!("{raw} is not a file named {BUNDLE_NAME}."));
    }
    // Canonical, so the file whose identity is taken is the file `node` runs: Node folds a `..`
    // lexically where the filesystem follows the link before it (round 3, P2 3).
    match std::fs::canonicalize(&path) {
        Ok(path) if path.is_file() => Ok(path),
        Ok(_) => Err(format!("{raw} is not a regular file.")),
        Err(e) => Err(format!("{raw} cannot be read: {e}")),
    }
}

/// `MAJOR.MINOR.PATCH`, digits only, and nothing else on the line.
pub fn parse_version(text: &str) -> Option<(u32, u32, u32)> {
    let mut parts = text.trim().split('.');
    let mut next = || -> Option<u32> {
        let part = parts.next()?;
        if part.is_empty() || !part.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        part.parse().ok()
    };
    let version = (next()?, next()?, next()?);
    parts.next().is_none().then_some(version)
}

/// The one store every verb opens, as a canonical path: the person's `REVIEW_VOICE_DATA_DIR`
/// when it is absolute, else review-voice's own macOS default (`store/paths.ts:10-17`).
///
/// review-voice joins the file name with Node's `path.join`, which folds a `..` lexically where
/// the filesystem would follow a link first. So does [`folded`], before the path is made
/// canonical, and the store Tervin reads is the one review-voice opens in a terminal (round 3,
/// P2 4). The child is given the canonical path, which has no `..` and no link left in it.
/// A relative value is refused: review-voice would resolve it against its working directory.
pub fn data_dir(
    env_value: Option<&std::ffi::OsStr>,
    home: Option<&Path>,
) -> Result<PathBuf, String> {
    let dir = match env_value.filter(|v| !v.is_empty()) {
        Some(value) => {
            let dir = PathBuf::from(value);
            if !dir.is_absolute() {
                return Err(format!(
                    "REVIEW_VOICE_DATA_DIR is {}, a relative path; Tervin cannot tell which \
                     directory it means, so it opens no store.",
                    dir.display()
                ));
            }
            dir
        }
        None => home
            .map(|h| h.join("Library/Application Support/review-voice"))
            .ok_or_else(|| "Tervin could not find your home directory.".to_string())?,
    };
    let dir = folded(&dir);
    match std::fs::canonicalize(&dir) {
        Ok(dir) => Ok(dir),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Err(no_store(&dir.join(STORE_FILE))),
        Err(e) => Err(format!("{} cannot be read: {e}", dir.display())),
    }
}

/// Node's `path.normalize` for an absolute path: `.` and `..` folded without reading a link.
fn folded(path: &Path) -> PathBuf {
    let mut out = PathBuf::from("/");
    for part in path.components() {
        match part {
            Component::Normal(name) => out.push(name),
            Component::ParentDir => {
                out.pop();
            }
            _ => {}
        }
    }
    out
}

fn no_store(file: &Path) -> String {
    format!(
        "review-voice has no store at {}; /review-voice:init creates one.",
        file.display()
    )
}

/// The store file, when there is one. Nothing but `--version` is spawned without it, because
/// review-voice creates a store on first open and that is `/review-voice:init`'s job.
pub fn store_present(dir: &Path) -> Result<PathBuf, String> {
    let file = dir.join(STORE_FILE);
    match std::fs::symlink_metadata(&file) {
        Ok(meta) if meta.is_file() => Ok(file),
        Ok(_) => Err(format!("{} is not a regular file.", file.display())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Err(no_store(&file)),
        Err(e) => Err(format!("{} cannot be read: {e}", file.display())),
    }
}

// ------------------------------------------------------------------ the spawn

/// What one review-voice process did, in its own words.
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Output {
    /// The exit status as the kernel reported it, whenever one was observed: a stop that
    /// review-voice handled included. `None` when a signal ended it or it never started.
    pub exit: Option<i32>,
    pub stdout: String,
    /// The last [`STDERR_TAIL`] bytes, where a refusal is, marked when the start was cut.
    pub stderr: String,
    /// Set when Tervin's stop reached the child at the bound, in whole seconds.
    pub stopped_after_secs: Option<u64>,
    /// Set when it could not be started, printed past [`STDOUT_LIMIT`], a pipe was cut, or the
    /// bundle file changed while it ran. Any of them means stdout is not to be read as an answer.
    pub problem: Option<String>,
    /// What was seen of the process's end, for the Ledger row a review leaves.
    #[serde(skip)]
    pub ended: Ended,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum Ended {
    /// There was no process.
    #[default]
    NotStarted,
    Observed,
    /// It was still there after SIGKILL when Tervin stopped waiting.
    Unobserved,
}

/// " (exit 2)", " (stopped after 30 s)", or the problem: what was observed of the ending.
pub(crate) fn ending(out: &Output) -> String {
    match (out.exit, out.stopped_after_secs, &out.problem) {
        (_, _, Some(problem)) => format!(" ({problem})"),
        (Some(code), Some(secs), None) => format!(" (stopped after {secs} s; exit {code})"),
        (None, Some(secs), None) => format!(" (stopped after {secs} s)"),
        (Some(code), None, None) => format!(" (exit {code})"),
        (None, None, None) => String::new(),
    }
}

/// The child's whole environment. Nothing of Tervin's is inherited: `HOME` and `TMPDIR`, which
/// Node reads for itself, the empty [`CHILD_PATH`], and the store, when the verb opens one.
fn child_env(data_dir: Option<&Path>) -> Vec<(String, std::ffi::OsString)> {
    let mut env = vec![("PATH".to_string(), CHILD_PATH.into())];
    for name in ["HOME", "TMPDIR"] {
        if let Some(value) = std::env::var_os(name) {
            env.push((name.to_string(), value));
        }
    }
    if let Some(dir) = data_dir {
        env.push(("REVIEW_VOICE_DATA_DIR".to_string(), dir.into()));
    }
    env
}

/// Run `node <bundle> <argv>` at `/`, in its own process group, bounded by `bound`, against the
/// store in `data_dir` (`None` only for `--version`, which opens none).
pub fn spawn(bundle: &Bundle, argv: &[String], data_dir: Option<&Path>, bound: Duration) -> Output {
    spawn_in(bundle, argv, Path::new("/"), child_env(data_dir), bound)
}

fn spawn_in(
    bundle: &Bundle,
    argv: &[String],
    dir: &Path,
    env: Vec<(String, std::ffi::OsString)>,
    bound: Duration,
) -> Output {
    use std::os::unix::process::CommandExt;

    let mut command = Command::new(&bundle.node);
    command
        .arg(&bundle.path)
        .args(argv)
        .current_dir(dir)
        .env_clear()
        .envs(env)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .process_group(0);
    let mut out = run(command, bound, None);
    if out.problem.is_none() && bundle.changed() {
        out.stdout.clear();
        out.problem = Some(format!(
            "{} changed while this ran, so what it printed may not be review-voice {}'s",
            bundle.path.display(),
            bundle.version
        ));
    }
    out
}

/// The bound, the stop, the reap and the two drains, for a command already built. `stop` is a
/// person's: set, it is the bound arriving early.
pub(crate) fn run(mut command: Command, bound: Duration, stop: Option<&AtomicBool>) -> Output {
    let started = Instant::now();
    let mut out = Output::default();
    let started_child = {
        let mut running = RUNNING.lock();
        // Read under the lock, just before the spawn, so a stop pressed while this waited its
        // turn is a review that never started.
        if stop.is_some_and(|stop| stop.load(Ordering::SeqCst)) {
            Err("was stopped before it started".to_string())
        } else if PRESS_ENDS.get().is_some_and(|ends| Instant::now() >= ends) {
            Err("was not started, because the press it was for had ended".to_string())
        } else {
            running.start(&mut command)
        }
    };
    let mut child = match started_child {
        Ok(child) => child,
        Err(why) => {
            out.problem = Some(why);
            return out;
        }
    };
    // The leader's pid is the group's id for as long as the leader is unreaped.
    let pid = child.id() as libc::pid_t;

    let (out_tx, out_rx) = mpsc::channel();
    if let Some(pipe) = child.stdout.take() {
        std::thread::spawn(move || {
            let mut buf = Vec::new();
            let _ = pipe.take(STDOUT_LIMIT + 1).read_to_end(&mut buf);
            let _ = out_tx.send(buf);
        });
    }
    let (err_tx, err_rx) = mpsc::channel();
    if let Some(mut pipe) = child.stderr.take() {
        std::thread::spawn(move || {
            let mut tail: Vec<u8> = Vec::new();
            let mut cut = false;
            let mut chunk = [0u8; 8192];
            while let Ok(n) = pipe.read(&mut chunk) {
                if n == 0 {
                    break;
                }
                tail.extend_from_slice(&chunk[..n]);
                if tail.len() > 2 * STDERR_TAIL {
                    tail.drain(..tail.len() - STDERR_TAIL);
                    cut = true;
                }
            }
            let _ = err_tx.send((tail, cut));
        });
    }

    let deadline = started + bound;
    let mut stdout: Option<Vec<u8>> = None;
    let status = loop {
        if stdout.is_none() {
            if let Ok(buf) = out_rx.try_recv() {
                let over = buf.len() as u64 > STDOUT_LIMIT;
                stdout = Some(buf);
                if over {
                    break None;
                }
            }
        }
        if let Some(status) = exit_status(pid) {
            break Some(status);
        }
        if Instant::now() >= deadline || stop.is_some_and(|stop| stop.load(Ordering::SeqCst)) {
            // "Stopped" only when the signal reached a group that was still there.
            if signal_group(pid, libc::SIGTERM) {
                out.stopped_after_secs = Some(started.elapsed().as_secs());
            }
            let until = Instant::now() + KILL_GRACE;
            while Instant::now() < until && exit_status(pid).is_none() {
                std::thread::sleep(Duration::from_millis(50));
            }
            break exit_status(pid);
        }
        std::thread::sleep(Duration::from_millis(20));
    };
    // The leader is not reaped yet, so neither its pid nor its group id can name another
    // process: whatever is left of the group goes, and the leader itself goes by its pid too,
    // in case it moved itself to another group.
    kill_child(pid);
    let Some(observed) = status.or_else(|| reaped_by(pid, REAP_GRACE)) else {
        abandon(child);
        out.ended = Ended::Unobserved;
        out.problem = Some(
            "it did not end after Tervin killed it, so what it did is not known; Tervin keeps \
             waiting for it in the background"
                .into(),
        );
        return out;
    };
    RUNNING.lock().pids.retain(|p| *p != pid);
    let _ = child.wait();
    out.exit = observed;
    out.ended = Ended::Observed;

    let stdout = stdout.or_else(|| out_rx.recv_timeout(DRAIN_GRACE).ok());
    let stderr = err_rx.recv_timeout(DRAIN_GRACE).ok();
    match &stdout {
        Some(buf) if buf.len() as u64 > STDOUT_LIMIT => {
            out.problem = Some(format!(
                "it printed more than {} MiB, which is not review-voice's answer, and Tervin \
                 stopped it",
                STDOUT_LIMIT / (1024 * 1024)
            ));
        }
        Some(buf) => out.stdout = String::from_utf8_lossy(buf).into_owned(),
        None => {}
    }
    if out.problem.is_none() && (stdout.is_none() || stderr.is_none()) {
        out.problem =
            Some("a pipe was still held open after it ended, so its output may be cut".into());
    }
    let (stderr, cut) = stderr.unwrap_or_default();
    let start = stderr.len().saturating_sub(STDERR_TAIL);
    let tail = String::from_utf8_lossy(&stderr[start..]);
    out.stderr = if cut || start > 0 {
        format!("[the start of stderr was cut] {tail}")
    } else {
        tail.into_owned()
    };
    out
}

/// The child's ending, without reaping it: `None` while it runs, `Some(None)` when a signal
/// ended it, `Some(Some(code))` when it exited. The code is `waitid`'s whole `si_status`, so an
/// exit with a status past 255 is not read as its low byte (round 2, finding 2).
fn exit_status(pid: libc::pid_t) -> Option<Option<i32>> {
    // SAFETY: a zeroed siginfo_t is a valid value for waitid to write into, and WNOWAIT leaves
    // the child to `Child::wait`, which reaps it exactly once.
    unsafe {
        let mut info: libc::siginfo_t = std::mem::zeroed();
        let rc = libc::waitid(
            libc::P_PID,
            pid as libc::id_t,
            &mut info,
            libc::WEXITED | libc::WNOHANG | libc::WNOWAIT,
        );
        // With WNOHANG and nothing to report, waitid answers 0 and leaves si_pid zero.
        if rc != 0 || info.si_pid == 0 {
            return None;
        }
        Some((info.si_code == libc::CLD_EXITED).then_some(info.si_status))
    }
}

/// [`exit_status`], polled until `limit`. Not a blocking wait: SIGKILL cannot be caught, but a
/// process inside an uninterruptible kernel call ends only when the kernel lets it.
fn reaped_by(pid: libc::pid_t, limit: Duration) -> Option<Option<i32>> {
    let until = Instant::now() + limit;
    loop {
        if let Some(status) = exit_status(pid) {
            return Some(status);
        }
        if Instant::now() >= until {
            return None;
        }
        std::thread::sleep(Duration::from_millis(20));
    }
}

/// Leave an unended child to a thread of its own. Its pid stays registered until it is reaped,
/// so it still names this child.
fn abandon(mut child: Child) {
    std::thread::spawn(move || {
        let pid = child.id() as libc::pid_t;
        while exit_status(pid).is_none() {
            std::thread::sleep(Duration::from_millis(500));
        }
        RUNNING.lock().pids.retain(|p| *p != pid);
        let _ = child.wait();
    });
}

/// SIGKILL to an unreaped child of ours, by its group and by its pid.
fn kill_child(pid: libc::pid_t) {
    signal_group(pid, libc::SIGKILL);
    // SAFETY: kill takes two integers, and every caller's pid is an unreaped child.
    unsafe {
        libc::kill(pid, libc::SIGKILL);
    }
}

/// Signal a process group; whether it was there to receive it.
fn signal_group(group: libc::pid_t, signal: libc::c_int) -> bool {
    // SAFETY: killpg takes two integers and touches no memory of ours.
    unsafe { libc::killpg(group, signal) == 0 }
}

/// Stop every review-voice child still running and start no other, for the app's way out: a
/// bound kept by a thread of this process ends with the process, and the child must not
/// outlive it.
pub fn stop_all() -> usize {
    // A spawn holds the lock until its program is loaded, which a dead mount can make for ever.
    match RUNNING.try_lock_for(CLOSE_WAIT) {
        Some(mut running) => running.close(),
        None => {
            tracing::warn!("a review-voice process was still being started when Tervin quit");
            0
        }
    }
}

// ------------------------------------------------------------------ the two commands

/// What the Settings group draws: the bundle or why there is none, the store or why there is
/// none, and `status` and `policy show` as review-voice printed them.
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceStatus {
    pub bundle: Option<Bundle>,
    pub absent: Option<String>,
    pub store: Option<PathBuf>,
    pub no_store: Option<String>,
    pub status: Option<Output>,
    pub policies: Option<Output>,
}

/// A, on a press: `status` and `policy show`, when there is a bundle and a store.
pub fn status(setting: Option<&str>, data_dir: Result<PathBuf, String>) -> VoiceStatus {
    status_with(resolve(setting), data_dir)
}

pub fn status_with(
    bundle: Result<Bundle, String>,
    data_dir: Result<PathBuf, String>,
) -> VoiceStatus {
    let mut answer = VoiceStatus::default();
    let bundle = match bundle {
        Ok(bundle) => bundle,
        Err(sentence) => {
            answer.absent = Some(sentence);
            return answer;
        }
    };
    answer.bundle = Some(bundle.clone());
    let _one = match store_turn() {
        Ok(turn) => turn,
        Err(sentence) => {
            answer.no_store = Some(sentence);
            return answer;
        }
    };
    let (dir, file) = match data_dir.and_then(|dir| store_present(&dir).map(|file| (dir, file))) {
        Ok(found) => found,
        Err(sentence) => {
            answer.no_store = Some(sentence);
            return answer;
        }
    };
    let opened = store_file(&file);
    answer.store = Some(file.clone());
    answer.status = Some(spawn(&bundle, &["status".into()], Some(&dir), STORE_BOUND));
    let mut policies = show_policies(&bundle, &dir);
    if store_file(&file) != opened {
        policies.stdout.clear();
        policies.problem.get_or_insert_with(|| {
            format!(
                "{} was replaced while it was read, so the counts above and these versions \
                 may be of two stores",
                file.display()
            )
        });
    }
    answer.policies = Some(policies);
    answer
}

fn show_policies(bundle: &Bundle, dir: &Path) -> Output {
    let argv = ["policy".to_string(), "show".into()];
    spawn(bundle, &argv, Some(dir), STORE_BOUND)
}

/// Which file the store is, whatever has been written to it since.
pub(crate) fn store_file(file: &Path) -> Option<(u64, u64)> {
    identity(file).map(|Identity(dev, ino, ..)| (dev, ino))
}

/// What the Settings group may ask of `calibrate` and `policy approve`.
#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum PolicyRequest {
    Calibrate,
    #[serde(rename_all = "camelCase")]
    Approve {
        policy_id: String,
    },
}

/// B: one press, one change, or the refusal before anything is spawned, `--version` included.
pub fn policy(
    setting: Option<&str>,
    data_dir: Result<PathBuf, String>,
    request: &PolicyRequest,
) -> Result<Output, String> {
    policy_argv(request)?;
    policy_with(resolve(setting), data_dir, request)
}

/// [`policy`] with the bundle resolved, for the tests on the real bundle.
pub fn policy_with(
    bundle: Result<Bundle, String>,
    data_dir: Result<PathBuf, String>,
    request: &PolicyRequest,
) -> Result<Output, String> {
    let argv = policy_argv(request)?;
    let bundle = bundle?;
    let _one = store_turn()?;
    let dir = data_dir?;
    store_present(&dir)?;
    if let PolicyRequest::Approve { policy_id } = request {
        still_pending(&show_policies(&bundle, &dir), policy_id)?;
    }
    Ok(spawn(&bundle, &argv, Some(&dir), STORE_BOUND))
}

/// Refuse an Approve on a version that was approved once already.
///
/// review-voice's `policy approve` does not look: a version the person superseded in a terminal
/// since the row was drawn would become active again, which is a rollback nobody pressed
/// (round 3, P2 7). Read under the turn, just before the approve. What is left is a terminal's
/// command landing between the two processes, which only review-voice could close.
fn still_pending(shown: &Output, policy_id: &str) -> Result<(), String> {
    let parsed: Option<serde_json::Value> = (shown.exit == Some(0) && shown.problem.is_none())
        .then(|| serde_json::from_str(&shown.stdout).ok())
        .flatten();
    let Some(policies) = parsed.as_ref().and_then(|v| v["policies"].as_array()) else {
        return Err(format!(
            "Nothing was approved: `policy show` did not say which versions are pending{}. {}",
            ending(shown),
            shown.stderr.trim()
        ));
    };
    match policies.iter().find(|p| p["policyId"] == policy_id) {
        // Not there: review-voice's own refusal says it best.
        None => Ok(()),
        Some(p) if p["active"] == false && p["approvedAt"].is_null() => Ok(()),
        Some(p) => Err(format!(
            "Nothing was approved: version {} is no longer pending in review-voice's store. \
             Read the store again to see it.",
            p["version"]
        )),
    }
}

/// The argv for a policy request, or the refusal.
pub fn policy_argv(request: &PolicyRequest) -> Result<Vec<String>, String> {
    match request {
        PolicyRequest::Calibrate => Ok(vec!["calibrate".into()]),
        PolicyRequest::Approve { policy_id } => {
            check_uuid(policy_id, "policy")?;
            Ok(vec!["policy".into(), "approve".into(), policy_id.clone()])
        }
    }
}

// ------------------------------------------------------------------ a finding

/// The longest reason or replacement sent as an argument. Two thousand bytes is several
/// paragraphs, and far below what the kernel takes for an argv.
const MAX_WORDS: usize = 2000;

/// What a person may say about one finding, in review-voice's own words for it
/// (`store/feedback.ts`, `FEEDBACK_ACTIONS`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FeedbackAction {
    Keep,
    Dismiss,
    Rewrite,
    RaiseSeverity,
    LowerSeverity,
    RepoSpecific,
    NeverFlag,
}

impl FeedbackAction {
    pub const ALL: [Self; 7] = [
        Self::Keep,
        Self::Dismiss,
        Self::Rewrite,
        Self::RaiseSeverity,
        Self::LowerSeverity,
        Self::RepoSpecific,
        Self::NeverFlag,
    ];

    pub fn word(self) -> &'static str {
        match self {
            Self::Keep => "keep",
            Self::Dismiss => "dismiss",
            Self::Rewrite => "rewrite",
            Self::RaiseSeverity => "raise_severity",
            Self::LowerSeverity => "lower_severity",
            Self::RepoSpecific => "repo_specific",
            Self::NeverFlag => "never_flag",
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Feedback {
    pub run_id: String,
    pub finding_id: String,
    pub action: FeedbackAction,
    pub reason: Option<String>,
    /// The words a rewrite puts in place of the finding's.
    pub replacement: Option<String>,
}

/// The argv for one press on one finding, or the refusal before anything is spawned.
pub fn feedback_argv(feedback: &Feedback) -> Result<Vec<String>, String> {
    check_uuid(&feedback.run_id, "run")?;
    let number = feedback.finding_id.strip_prefix("rv_").unwrap_or_default();
    if !(1..=6).contains(&number.len()) || !number.bytes().all(|b| b.is_ascii_digit()) {
        return Err(format!(
            "{:?} is not a review-voice finding id.",
            feedback.finding_id
        ));
    }
    let mut argv = vec![
        "feedback".into(),
        format!("{}:{}", feedback.run_id, feedback.finding_id),
        feedback.action.word().into(),
    ];
    let given = |text: &Option<String>| {
        let text = text.as_deref().unwrap_or_default().trim().to_string();
        (!text.is_empty()).then_some(text)
    };
    let replacement = given(&feedback.replacement);
    if (feedback.action == FeedbackAction::Rewrite) != replacement.is_some() {
        return Err(match replacement {
            None => "A rewrite needs the words to use instead. Nothing was recorded.".into(),
            Some(_) => "Only a rewrite takes a replacement. Nothing was recorded.".to_string(),
        });
    }
    for (flag, text) in [
        ("--reason", given(&feedback.reason)),
        ("--replacement", replacement),
    ] {
        let Some(text) = text else { continue };
        // review-voice reads a value that begins with `--` as the next flag and drops it, and
        // answers a bare `-h` anywhere with its help and exit 0.
        if text.starts_with("--") || text == "-h" {
            return Err(
                "review-voice would read that text as one of its flags. Nothing was \
                        recorded."
                    .into(),
            );
        }
        if text.len() > MAX_WORDS || text.contains('\0') {
            return Err(format!(
                "That text is longer than {MAX_WORDS} bytes or holds a NUL. Nothing was recorded."
            ));
        }
        argv.extend([flag.to_string(), text]);
    }
    Ok(argv)
}

/// The argv for review-voice's own account of a run, in its printed form: its JSON pairs no
/// score with a finding's id, and the printed form does (round 1, P2 6).
pub fn explain_argv(run_id: &str) -> Result<Vec<String>, String> {
    check_uuid(run_id, "run")?;
    Ok(vec!["explain".into(), "--run".into(), run_id.into()])
}

/// One of the two verbs above, against a store that is there.
pub fn on_finding(
    bundle: Result<Bundle, String>,
    data_dir: Result<PathBuf, String>,
    argv: &[String],
) -> Result<Output, String> {
    let bundle = bundle?;
    let _one = store_turn()?;
    let dir = data_dir?;
    store_present(&dir)?;
    Ok(spawn(&bundle, argv, Some(&dir), STORE_BOUND))
}

/// The pull requests review-voice says need the person's review.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct VoiceQueue {
    pub entries: Vec<QueueEntry>,
    /// Counts, as it gives them: past its own limit for one pass, and in repositories its
    /// configuration does not list.
    pub not_reached: usize,
    pub outside_allowlist: u64,
    /// Whether it says its search may be incomplete.
    pub truncated: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct QueueEntry {
    pub repository: String,
    pub pull: u64,
    pub author: String,
    /// Its own word (REVIEW, VERDICT-ONLY, RECHECK-CI, SKIP, SURFACE), or one Tervin has not seen.
    pub word: String,
    /// The rule a SKIP names.
    pub rule: Option<String>,
}

/// `queue --json` in `root`, whose `.review-voice/config.yaml` says which repositories it lists.
/// Its searches are of the whole account, and what they find elsewhere it counts and leaves out.
///
/// The one verb here that reaches a host: GitHub, with the credential the person's `gh` holds,
/// which review-voice asks `gh` for and Tervin never sees. So it is the one that gets a `PATH`.
pub fn queue_with(
    bundle: Result<Bundle, String>,
    data_dir: Result<PathBuf, String>,
    root: &Path,
    may_ask: impl FnOnce() -> Result<(), String>,
) -> Result<VoiceQueue, String> {
    let bundle = bundle?;
    let _one = store_turn()?;
    let dir = data_dir?;
    store_present(&dir)?;
    // It reads the configuration at the top of the repository, which is then not this project's.
    if !root.join(".git").exists() {
        return Err("The open project is not the top of a Git repository, and review-voice reads which repositories to ask about there. Open that directory to ask.".into());
    }
    // It runs in the checkout, where a relative directory would be one of the checkout's.
    let dirs = binaries::search_dirs_without_probe();
    let path = std::env::join_paths(dirs.into_iter().filter(|dir| dir.is_absolute()))
        .map_err(|e| format!("Your PATH cannot be handed on: {e}"))?;
    let mut env = child_env(Some(&dir));
    env.retain(|(name, _)| name != "PATH");
    env.push(("PATH".into(), path));
    // Where `gh` keeps its sign-in, for somebody who moved it. No token is passed.
    for name in ["GH_CONFIG_DIR", "XDG_CONFIG_HOME"] {
        if let Some(value) = std::env::var_os(name).filter(|dir| Path::new(dir).is_absolute()) {
            env.push((name.into(), value));
        }
    }
    let argv = QUEUE_ARGV.map(String::from);
    // Last: its version and the store can take a while to answer.
    may_ask()?;
    let github = To::Url("https://api.github.com");
    let listed = asked(Feature::ReviewQueue, "review-voice", github);
    let out = spawn_in(&bundle, &argv, root, env, QUEUE_BOUND);
    if out.ended == Ended::NotStarted {
        listed.ended(tervin_core::requests::Ended::NoConnection);
    }
    if out.exit != Some(0) || out.stopped_after_secs.is_some() || out.problem.is_some() {
        return Err(format!(
            "review-voice did not list a queue{}: {}",
            ending(&out),
            out.stderr.trim()
        ));
    }
    read_queue(&out.stdout)
        .map_err(|why| format!("What review-voice's queue printed was not read: {why}"))
}

fn read_queue(stdout: &str) -> Result<VoiceQueue, String> {
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Printed {
        entries: Vec<Entry>,
        not_reached: Vec<serde::de::IgnoredAny>,
        outside_allowlist: u64,
        truncated: bool,
    }
    #[derive(Deserialize)]
    struct Entry {
        repository: String,
        pull: u64,
        author: String,
        action: Action,
    }
    #[derive(Deserialize)]
    struct Action {
        kind: String,
        rule: Option<String>,
    }
    let printed: Printed = serde_json::from_str(stdout).map_err(|e| e.to_string())?;
    Ok(VoiceQueue {
        entries: printed
            .entries
            .into_iter()
            .map(|entry| QueueEntry {
                repository: entry.repository,
                pull: entry.pull,
                author: entry.author,
                // What its own printed line calls each kind.
                word: entry.action.kind.to_uppercase(),
                rule: entry.action.rule,
            })
            .collect(),
        not_reached: printed.not_reached.len(),
        outside_allowlist: printed.outside_allowlist,
        truncated: printed.truncated,
    })
}

/// A lowercase UUID, the shape `randomUUID` gives every policy and run id.
fn check_uuid(value: &str, what: &str) -> Result<(), String> {
    let shape = [8, 4, 4, 4, 12];
    let parts: Vec<&str> = value.split('-').collect();
    let ok = parts.len() == shape.len()
        && parts.iter().zip(shape).all(|(part, len)| {
            part.len() == len
                && part
                    .bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        });
    if ok {
        Ok(())
    } else {
        Err(format!("{value:?} is not a review-voice {what} id."))
    }
}

// ------------------------------------------------------------------ IPC

/// The path saved in Settings and the store review-voice would open from here.
fn configured(state: &crate::state::AppState) -> crate::commands::Result<Configured> {
    Ok(Configured {
        setting: state.store.kv_get(BUNDLE_KEY)?,
        store_env: std::env::var_os("REVIEW_VOICE_DATA_DIR"),
        home: dirs::home_dir(),
    })
}

pub(crate) struct Configured {
    pub setting: Option<String>,
    store_env: Option<std::ffi::OsString>,
    home: Option<PathBuf>,
}

impl Configured {
    pub fn data_dir(&self) -> Result<PathBuf, String> {
        data_dir(self.store_env.as_deref(), self.home.as_deref())
    }
}

/// Run `f` for a press, off the interface's threads and bounded by [`PRESS_BOUND`].
pub(crate) async fn press<T: Send + 'static>(
    state: &std::sync::Arc<crate::state::AppState>,
    f: impl FnOnce(&Configured) -> T + Send + 'static,
) -> crate::commands::Result<T> {
    let state = state.clone();
    crate::commands::blocking(move || {
        let configured = configured(&state)?;
        within(PRESS_BOUND, move || f(&configured)).map_err(refused)
    })
    .await
}

fn refused(why: String) -> crate::commands::CommandError {
    crate::commands::CommandError::new("review_voice", why)
}

/// What Settings, Advanced, Review Voice draws, read on the press that asks for it.
#[tauri::command]
pub async fn review_voice_status(
    state: tauri::State<'_, std::sync::Arc<crate::state::AppState>>,
) -> crate::commands::Result<VoiceStatus> {
    press(&state, |c| status(c.setting.as_deref(), c.data_dir())).await
}

/// One press of Propose rules or Approve.
#[tauri::command]
pub async fn review_voice_policy(
    state: tauri::State<'_, std::sync::Arc<crate::state::AppState>>,
    request: PolicyRequest,
) -> crate::commands::Result<Output> {
    press(&state, move |c| {
        policy(c.setting.as_deref(), c.data_dir(), &request)
    })
    .await?
    .map_err(refused)
}

/// One press on one finding of a review.
#[tauri::command]
pub async fn review_voice_feedback(
    state: tauri::State<'_, std::sync::Arc<crate::state::AppState>>,
    feedback: Feedback,
) -> crate::commands::Result<Output> {
    let argv = feedback_argv(&feedback).map_err(refused)?;
    press(&state, move |c| {
        on_finding(resolve(c.setting.as_deref()), c.data_dir(), &argv)
    })
    .await?
    .map_err(refused)
}

/// Why a run raised what it raised and held back the rest, as review-voice prints it.
#[tauri::command]
pub async fn review_voice_explain(
    state: tauri::State<'_, std::sync::Arc<crate::state::AppState>>,
    run_id: String,
) -> crate::commands::Result<Output> {
    let argv = explain_argv(&run_id).map_err(refused)?;
    press(&state, move |c| {
        on_finding(resolve(c.setting.as_deref()), c.data_dir(), &argv)
    })
    .await?
    .map_err(refused)
}

/// The pull requests that need the person's review, asked of GitHub on their press. `expected`
/// is the project the Launchpad was drawn for.
#[tauri::command]
pub async fn review_voice_queue(
    state: tauri::State<'_, std::sync::Arc<crate::state::AppState>>,
    expected: String,
) -> crate::commands::Result<VoiceQueue> {
    let root = state.project_root();
    crate::work::expected_project(&root, &expected)?;
    let store = state.store.clone();
    press(&state, move |c| {
        // It asks GitHub with the person's `gh`, for this project's own list of repositories.
        let may = MayAsk::of(&store, &root, GITHUB);
        may.now()?;
        let bundle = resolve(c.setting.as_deref());
        queue_with(bundle, c.data_dir(), &root, || may.now())
    })
    .await?
    .map_err(refused)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::process::CommandExt;

    fn sh(script: &str) -> Command {
        let mut command = Command::new("/bin/sh");
        command
            .args(["-c", script])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .process_group(0);
        command
    }

    #[test]
    fn every_argv_starts_with_an_allowed_verb() {
        let requests = [
            PolicyRequest::Calibrate,
            PolicyRequest::Approve {
                policy_id: "25b4de38-8ed8-42b7-86ee-0bb116c4c8be".into(),
            },
        ];
        for request in &requests {
            let argv = policy_argv(request).unwrap();
            assert!(ALLOWED_VERBS.contains(&argv[0].as_str()), "{argv:?}");
        }
        let run = "25b4de38-8ed8-42b7-86ee-0bb116c4c8be";
        for argv in [
            feedback_argv(&said(FeedbackAction::Keep, None, None)).unwrap(),
            explain_argv(run).unwrap(),
            QUEUE_ARGV.map(String::from).to_vec(),
        ] {
            assert!(ALLOWED_VERBS.contains(&argv[0].as_str()), "{argv:?}");
        }
    }

    fn said(action: FeedbackAction, reason: Option<&str>, replacement: Option<&str>) -> Feedback {
        Feedback {
            run_id: "25b4de38-8ed8-42b7-86ee-0bb116c4c8be".into(),
            finding_id: "rv_01".into(),
            action,
            reason: reason.map(String::from),
            replacement: replacement.map(String::from),
        }
    }

    #[test]
    fn feedback_that_review_voice_would_misread_is_refused_before_anything_is_spawned() {
        use FeedbackAction::{Dismiss, Keep, Rewrite};
        let argv = feedback_argv(&said(Dismiss, Some(" -1 is fine; see `x` "), None)).unwrap();
        assert_eq!(
            argv[1..],
            [
                "25b4de38-8ed8-42b7-86ee-0bb116c4c8be:rv_01",
                "dismiss",
                "--reason",
                "-1 is fine; see `x`"
            ]
        );
        let long = "x".repeat(MAX_WORDS + 1);
        for (feedback, why) in [
            (said(Rewrite, None, None), "needs the words"),
            (said(Rewrite, None, Some("  ")), "needs the words"),
            (said(Keep, None, Some("x")), "Only a rewrite"),
            (said(Dismiss, Some("--json"), None), "one of its flags"),
            (said(Rewrite, None, Some("-h")), "one of its flags"),
            (said(Dismiss, Some(&long), None), "longer than"),
        ] {
            let refused = feedback_argv(&feedback).unwrap_err();
            assert!(refused.contains(why), "{refused}");
        }
        for id in ["rv_", "rv_1x", "01", "--help", "rv_0000001"] {
            let mut feedback = said(Keep, None, None);
            feedback.finding_id = id.into();
            assert!(feedback_argv(&feedback).is_err(), "{id:?} was accepted");
        }
        assert!(explain_argv("--json").is_err());
    }

    #[test]
    fn a_policy_request_reaches_the_argv_as_the_value_it_was_checked_as() {
        let id = "25b4de38-8ed8-42b7-86ee-0bb116c4c8be";
        assert_eq!(
            policy_argv(&PolicyRequest::Approve {
                policy_id: id.into()
            })
            .unwrap(),
            ["policy", "approve", id]
        );
        assert_eq!(
            policy_argv(&PolicyRequest::Calibrate).unwrap(),
            ["calibrate"]
        );
    }

    #[test]
    fn a_malformed_id_is_refused_before_anything_is_spawned_version_included() {
        for id in [
            "--scope",
            "25B4DE38-8ED8-42B7-86EE-0BB116C4C8BE",
            "25b4de38",
            "",
        ] {
            let request = PolicyRequest::Approve {
                policy_id: id.into(),
            };
            assert!(policy_argv(&request).is_err(), "{id:?} was accepted");
            // A bundle setting that would fail loudly if it were resolved: the refusal is the
            // id's, so nothing was looked up or run.
            let refused = policy(
                Some("/nonexistent/review-voice.mjs"),
                Ok("/".into()),
                &request,
            )
            .unwrap_err();
            assert!(
                refused.contains("not a review-voice policy id"),
                "{refused}"
            );
        }
    }

    #[test]
    fn rollback_is_not_a_request_the_host_accepts() {
        let rollback: Result<PolicyRequest, _> =
            serde_json::from_str(r#"{"kind":"rollback","version":1,"scope":"global"}"#);
        assert!(rollback.is_err());
    }

    #[test]
    fn a_version_below_1_30_0_is_not_the_contract_and_a_non_version_is_none() {
        assert_eq!(parse_version("1.27.0\n"), Some((1, 27, 0)));
        assert!(parse_version("1.25.0").unwrap() < MIN_VERSION);
        assert!(parse_version("1.27.1").unwrap() < MIN_VERSION);
        assert!(parse_version("1.30.0").unwrap() >= MIN_VERSION);
        assert!(parse_version("2.0.0").unwrap() >= MIN_VERSION);
        assert_eq!(parse_version("v1.27.0"), None);
        assert_eq!(parse_version("1.27"), None);
        assert_eq!(parse_version("1.27.0-beta"), None);
        assert_eq!(parse_version("1.27.0\n1.28.0"), None);
        assert_eq!(parse_version(""), None);
    }

    #[test]
    fn a_bundle_path_that_is_not_an_absolute_file_named_review_voice_mjs_is_named_and_refused() {
        let dir = tempfile::tempdir().unwrap();
        let wrong = dir.path().join("other.mjs");
        std::fs::write(&wrong, "").unwrap();
        let right = dir.path().join("review-voice.mjs");
        std::fs::write(&right, "").unwrap();
        assert!(bundle_path(Some("review-voice.mjs"))
            .unwrap_err()
            .contains("absolute"));
        assert!(bundle_path(wrong.to_str())
            .unwrap_err()
            .contains("review-voice.mjs"));
        let missing = dir.path().join("gone").join("review-voice.mjs");
        assert!(bundle_path(missing.to_str())
            .unwrap_err()
            .contains("cannot be read"));
        assert_eq!(
            bundle_path(right.to_str()).unwrap(),
            std::fs::canonicalize(&right).unwrap()
        );
    }

    #[test]
    fn the_bundle_that_is_fingerprinted_is_the_file_node_runs() {
        let tmp = tempfile::tempdir().unwrap();
        let tmp = std::fs::canonicalize(tmp.path()).unwrap();
        std::fs::create_dir_all(tmp.join("real/deep")).unwrap();
        std::os::unix::fs::symlink(tmp.join("real/deep"), tmp.join("link")).unwrap();
        // Node folds `link/../review-voice.mjs` to the first; the filesystem opens the second.
        std::fs::write(tmp.join(BUNDLE_NAME), "").unwrap();
        std::fs::write(tmp.join("real").join(BUNDLE_NAME), "").unwrap();
        let path = bundle_path(tmp.join("link/../review-voice.mjs").to_str()).unwrap();
        assert_eq!(path, tmp.join("real").join(BUNDLE_NAME));
    }

    #[test]
    fn with_no_path_saved_the_one_enabled_plugin_is_the_bundle_and_two_are_a_question() {
        use crate::host_plugins::{Host, HostPluginRow, PluginCell};
        let tmp = tempfile::tempdir().unwrap();
        std::fs::create_dir(tmp.path().join("dist")).unwrap();
        std::fs::write(tmp.path().join("dist").join(BUNDLE_NAME), "").unwrap();
        let cell = |enabled, path: &Path| PluginCell {
            host: Host::Claude,
            version: "1.30.0".into(),
            enabled,
            marketplace: None,
            source_url: None,
            skills: Vec::new(),
            family: None,
            review: Vec::new(),
            install_path: Some(path.display().to_string()),
        };
        let rows = |cells| {
            [HostPluginRow {
                name: "review-voice".into(),
                cells,
            }]
        };
        let one = host_bundle_in(&rows(vec![
            cell(true, tmp.path()),
            cell(false, Path::new("/off")),
        ]));
        assert!(one.unwrap().ends_with("dist/review-voice.mjs"));
        let none = host_bundle_in(&rows(vec![cell(false, tmp.path())])).unwrap_err();
        assert!(
            none.contains("no host lists review-voice enabled"),
            "{none}"
        );
        let two = host_bundle_in(&rows(vec![
            cell(true, tmp.path()),
            cell(true, Path::new("/other")),
        ]))
        .unwrap_err();
        assert!(two.contains("2 review-voice plugins are enabled"), "{two}");
    }

    #[test]
    fn unproven_node_is_its_located_sentence_and_never_not_installed() {
        let unproven = resolve_with(
            Located::Unproven {
                reason: "the login shell did not answer".into(),
            },
            Some("/x/review-voice.mjs"),
        )
        .unwrap_err();
        assert!(unproven.contains("could not be read"), "{unproven}");
        assert!(!unproven.contains("not installed"), "{unproven}");
        let absent = resolve_with(Located::NotInstalled, Some("/x/review-voice.mjs")).unwrap_err();
        assert!(absent.contains("not installed"), "{absent}");
        let relative = resolve_with(
            Located::OnPath("tools/node".into()),
            Some("/x/review-voice.mjs"),
        )
        .unwrap_err();
        assert!(relative.contains("absolute"), "{relative}");
    }

    #[test]
    fn the_data_dir_is_the_one_review_voice_opens_and_a_relative_one_is_refused() {
        let tmp = tempfile::tempdir().unwrap();
        let real = tmp.path().join("real");
        std::fs::create_dir_all(real.join("voice")).unwrap();
        std::fs::create_dir_all(real.join("deep")).unwrap();
        let joined = tmp.path().join("voice");
        std::fs::create_dir_all(&joined).unwrap();
        std::os::unix::fs::symlink(real.join("deep"), tmp.path().join("link")).unwrap();
        // `link/../voice` is `real/voice` to the filesystem and `<tmp>/voice` to Node's join,
        // and Node's is the store review-voice has been writing.
        let dotted = tmp.path().join("link/../voice");
        assert_eq!(
            data_dir(Some(dotted.as_os_str()), None).unwrap(),
            std::fs::canonicalize(&joined).unwrap()
        );
        // The same for the default, under a HOME spelled that way.
        let default = tmp.path().join("Library/Application Support/review-voice");
        std::fs::create_dir_all(&default).unwrap();
        assert_eq!(
            data_dir(None, Some(&tmp.path().join("link/.."))).unwrap(),
            std::fs::canonicalize(&default).unwrap()
        );

        let home = tmp.path().join("home");
        let default = home.join("Library/Application Support/review-voice");
        assert!(data_dir(None, Some(&home))
            .unwrap_err()
            .contains("/review-voice:init creates one"));
        std::fs::create_dir_all(&default).unwrap();
        assert_eq!(
            data_dir(Some(std::ffi::OsStr::new("")), Some(&home)).unwrap(),
            std::fs::canonicalize(&default).unwrap()
        );
        assert!(
            data_dir(Some(std::ffi::OsStr::new("voice-data")), Some(&home))
                .unwrap_err()
                .contains("relative")
        );
    }

    #[test]
    fn no_store_is_the_init_sentence_and_nothing_is_spawned() {
        let dir = tempfile::tempdir().unwrap();
        let sentence = store_present(dir.path()).unwrap_err();
        assert!(
            sentence.contains("/review-voice:init creates one"),
            "{sentence}"
        );
        std::fs::create_dir(dir.path().join(STORE_FILE)).unwrap();
        assert!(store_present(dir.path())
            .unwrap_err()
            .contains("not a regular file"));
        std::fs::remove_dir(dir.path().join(STORE_FILE)).unwrap();
        // No node exists at this path: a spawn would have said "could not be started", and the
        // refusal is the store's, so nothing was attempted.
        let bundle = Bundle {
            node: "/nonexistent/node".into(),
            path: "/nonexistent/review-voice.mjs".into(),
            version: "1.30.0".into(),
            node_note: None,
            identity: None,
        };
        let refused = policy_with(
            Ok(bundle.clone()),
            Ok(dir.path().into()),
            &PolicyRequest::Calibrate,
        )
        .unwrap_err();
        assert!(refused.contains("/review-voice:init"), "{refused}");
        let answer = status_with(Ok(bundle), Ok(dir.path().into()));
        assert!(answer.no_store.unwrap().contains("/review-voice:init"));
        assert!(answer.status.is_none() && answer.policies.is_none());
    }

    /// A stand-in for `node` that runs `script`, with the verb as `$2`, over an empty bundle
    /// and an empty store file.
    fn stand_in(dir: &Path, script: &str) -> Bundle {
        use std::os::unix::fs::PermissionsExt;
        let node = dir.join("node");
        std::fs::write(
            &node,
            format!("#!/bin/sh\ncd '{}'\n{script}\n", dir.display()),
        )
        .unwrap();
        std::fs::set_permissions(&node, std::fs::Permissions::from_mode(0o755)).unwrap();
        let path = dir.join(BUNDLE_NAME);
        std::fs::write(&path, "").unwrap();
        std::fs::write(dir.join(STORE_FILE), "").unwrap();
        Bundle {
            identity: identity(&path),
            node,
            path,
            version: "1.30.0".into(),
            node_note: None,
        }
    }

    #[test]
    fn a_store_replaced_between_the_two_reads_is_said_and_its_versions_are_not_drawn() {
        let tmp = tempfile::tempdir().unwrap();
        let bundle = stand_in(
            tmp.path(),
            "echo '{}'; [ \"$2\" = policy ] && : > new && /bin/mv new review-voice.db; exit 0",
        );
        let answer = status_with(Ok(bundle), Ok(tmp.path().into()));
        let policies = answer.policies.unwrap();
        assert!(policies
            .problem
            .unwrap()
            .contains("was replaced while it was read"));
        assert_eq!(policies.stdout, "");
        assert_eq!(answer.status.unwrap().stdout.trim(), "{}");
    }

    #[test]
    fn what_a_replaced_bundle_printed_is_not_handed_on() {
        let tmp = tempfile::tempdir().unwrap();
        let bundle = stand_in(tmp.path(), "echo '{}'; echo x > review-voice.mjs");
        let out = spawn(&bundle, &["status".into()], None, Duration::from_secs(5));
        assert!(out.problem.unwrap().contains("changed while this ran"));
        assert_eq!(out.stdout, "");
    }

    #[test]
    fn a_child_started_as_the_app_closes_is_in_its_sweep_and_none_starts_after_it() {
        let mut running = Running {
            closing: false,
            pids: Vec::new(),
        };
        let mut child = running.start(&mut sh("sleep 30")).unwrap();
        assert_eq!(running.close(), 1);
        assert_eq!(child.wait().unwrap().code(), None, "the sweep killed it");
        let refused = running.start(&mut sh("sleep 30")).unwrap_err();
        assert!(refused.contains("Tervin is quitting"), "{refused}");
    }

    #[test]
    fn a_lookup_that_never_returns_does_not_hold_the_press() {
        let started = Instant::now();
        let held = within(Duration::from_millis(100), || {
            std::thread::sleep(Duration::from_secs(20))
        });
        assert!(held.unwrap_err().contains("is not known"));
        assert!(started.elapsed() < Duration::from_secs(10));
        assert_eq!(within(Duration::from_secs(5), || 7), Ok(7));
    }

    #[test]
    fn a_press_that_has_ended_starts_nothing_when_its_lookup_comes_back() {
        let tmp = tempfile::tempdir().unwrap();
        let ran = tmp.path().join("ran");
        let command = sh(&format!("touch '{}'", ran.display()));
        let (tx, rx) = mpsc::channel();
        let _ = within(Duration::from_millis(50), move || {
            std::thread::sleep(Duration::from_millis(200));
            let _ = tx.send(run(command, Duration::from_secs(5), None));
        });
        let out = rx.recv_timeout(Duration::from_secs(10)).unwrap();
        assert!(out
            .problem
            .unwrap()
            .contains("the press it was for had ended"));
        assert!(!ran.exists());
    }

    #[test]
    fn a_stop_pressed_before_the_spawn_starts_nothing() {
        let out = run(
            sh("exit 0"),
            Duration::from_secs(5),
            Some(&AtomicBool::new(true)),
        );
        assert_eq!(out.ended, Ended::NotStarted);
        assert!(out
            .problem
            .unwrap()
            .contains("was stopped before it started"));
    }

    #[test]
    fn a_child_the_kernel_will_not_end_is_left_registered_until_it_does() {
        // A child nobody has killed stands in for one SIGKILL has not reached.
        let child = RUNNING.lock().start(&mut sh("sleep 30")).unwrap();
        let pid = child.id() as libc::pid_t;
        assert_eq!(reaped_by(pid, Duration::from_millis(100)), None);
        abandon(child);
        assert!(RUNNING.lock().pids.contains(&pid));
        kill_child(pid);
        let until = Instant::now() + Duration::from_secs(10);
        while RUNNING.lock().pids.contains(&pid) {
            assert!(Instant::now() < until, "it was never reaped");
            std::thread::sleep(Duration::from_millis(50));
        }
    }

    #[test]
    fn only_a_version_never_approved_can_be_approved() {
        let id = "25b4de38-8ed8-42b7-86ee-0bb116c4c8be";
        let shown = |active: bool, at: &str| Output {
            exit: Some(0),
            stdout: format!(
                r#"{{"policies":[{{"policyId":"{id}","version":1,"active":{active},"approvedAt":{at}}}]}}"#
            ),
            ..Output::default()
        };
        assert!(still_pending(&shown(false, "null"), id).is_ok());
        for approved in [
            shown(true, "\"2026-11-19\""),
            shown(false, "\"2026-11-19\""),
        ] {
            let refused = still_pending(&approved, id).unwrap_err();
            assert!(
                refused.contains("version 1 is no longer pending"),
                "{refused}"
            );
        }
        assert!(still_pending(&Output::default(), id)
            .unwrap_err()
            .contains("Nothing was approved"));
    }

    #[test]
    fn a_child_past_its_bound_is_stopped_with_its_group_and_says_so() {
        let started = Instant::now();
        let out = run(sh("sleep 30 & sleep 30"), Duration::from_millis(300), None);
        assert_eq!(out.stopped_after_secs, Some(0));
        assert!(
            started.elapsed() < Duration::from_secs(8),
            "{:?}",
            started.elapsed()
        );
        // SIGTERM ended sh by the signal, so no exit code was observed and none is claimed.
        assert_eq!(out.exit, None);
    }

    #[test]
    fn a_child_that_ignores_the_stop_is_killed_and_the_call_returns() {
        let started = Instant::now();
        let out = run(
            sh("trap '' TERM; while :; do sleep 1; done"),
            Duration::from_millis(200),
            None,
        );
        assert_eq!(out.stopped_after_secs, Some(0));
        assert!(
            started.elapsed() < KILL_GRACE + Duration::from_secs(8),
            "{:?}",
            started.elapsed()
        );
        assert_eq!(out.exit, None);
    }

    #[test]
    fn a_refusal_keeps_its_exit_code_and_its_stderr() {
        let out = run(
            sh("echo 'No policy x.' >&2; exit 1"),
            Duration::from_secs(5),
            None,
        );
        assert_eq!(out.exit, Some(1));
        assert_eq!(out.stderr.trim(), "No policy x.");
        assert_eq!(out.stopped_after_secs, None);
        assert_eq!(out.problem, None);
    }

    #[test]
    fn a_child_that_exits_on_its_own_is_not_said_to_have_been_stopped() {
        let out = run(sh("echo 1.27.0; exit 0"), Duration::from_secs(5), None);
        assert_eq!(out.exit, Some(0));
        assert_eq!(out.stdout.trim(), "1.27.0");
        assert_eq!(out.stopped_after_secs, None);
    }

    #[test]
    fn the_childs_environment_is_rebuilt_from_four_names_and_no_more() {
        let env = child_env(Some(Path::new("/data/rv")));
        let names: Vec<&str> = env.iter().map(|(n, _)| n.as_str()).collect();
        for name in &names {
            assert!(
                ["PATH", "HOME", "TMPDIR", "REVIEW_VOICE_DATA_DIR"].contains(name),
                "{name}"
            );
        }
        assert!(env.contains(&("PATH".into(), CHILD_PATH.into())));
        assert!(env.contains(&("REVIEW_VOICE_DATA_DIR".into(), "/data/rv".into())));
        // `--version` opens no store and is given none.
        assert!(!child_env(None)
            .iter()
            .any(|(n, _)| n == "REVIEW_VOICE_DATA_DIR"));
        // And the spawn really clears: a child prints what it was given.
        // `env` stands in for node and prints what it was given; the bundle path is `env` again.
        let bundle = Bundle {
            node: "/usr/bin/env".into(),
            path: "/usr/bin/env".into(),
            version: String::new(),
            node_note: None,
            identity: None,
        };
        std::env::set_var("TERVIN_REVIEW_VOICE_LEAK_PROBE", "1");
        let out = spawn(&bundle, &[], None, Duration::from_secs(5));
        assert_eq!(out.exit, Some(0), "{out:?}");
        let given: Vec<&str> = out
            .stdout
            .lines()
            .filter(|s| !s.is_empty())
            .map(|s| s.split('=').next().unwrap())
            .collect();
        assert!(
            !given.contains(&"TERVIN_REVIEW_VOICE_LEAK_PROBE"),
            "{given:?}"
        );
        for name in &given {
            assert!(
                ["PATH", "HOME", "TMPDIR"].contains(name),
                "{name} reached the child"
            );
        }
    }
}
