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
//! the review of it said. The review took the branch review, `feedback`, `explain` and `policy
//! rollback` out of this wave; what is left is US6's reading of the store and its two presses.
//!
//! ## Four verbs, and no others
//!
//! `--version`, `status`, `policy` (`show` and `approve <id>`) and `calibrate`. [`ALLOWED_VERBS`]
//! is the list, and `every_argv_starts_with_an_allowed_verb` holds each builder to it. None of
//! them reaches the network: they read and write review-voice's SQLite file.
//!
//! ## The child is given almost nothing
//!
//! Its environment is cleared and rebuilt from four variables ([`child_env`]), its working
//! directory is `/` and its `PATH` is `/var/empty`, so no inherited `GIT_DIR`, `NODE_OPTIONS` or
//! `REVIEW_VOICE_*` reaches it, and review-voice's own `git rev-parse` finds no git and no
//! repository, and so reads no repository's `.review-voice/config.yaml`.
//!
//! ## Pinned to what was tested
//!
//! [`MIN_VERSION`] is 1.27.0, the version every test here ran against. An older bundle is refused
//! with that sentence rather than run, because its output is a contract nobody here has read.

use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{mpsc, Mutex};
use std::time::{Duration, Instant, SystemTime};

use serde::{Deserialize, Serialize};
use tervin_core::binaries::{self, Located};

/// The version every test here ran against, and the first with `review --base`.
///
/// A pin to the contract Tervin read, not a claim about what an older one lacks: what an older
/// bundle prints is a shape nobody has checked, and drawing it would be drawing a guess.
pub const MIN_VERSION: (u32, u32, u32) = (1, 27, 0);

/// The `kv` key Settings writes the bundle's path under.
pub const BUNDLE_KEY: &str = "review_voice.bundle";

/// The only file name Tervin hands to `node`. A guard against a slip in Settings, not a
/// security boundary: the path is the person's own choice.
const BUNDLE_NAME: &str = "review-voice.mjs";

/// Every first word an argv from this module may have.
pub const ALLOWED_VERBS: [&str; 4] = ["--version", "status", "policy", "calibrate"];

/// The child's whole `PATH`: a directory macOS keeps empty, so review-voice can run no program
/// by name. None of the four verbs needs one; `status` and `calibrate` ask `git` only whether
/// their directory is a repository, and a `git` that cannot be found answers no.
const CHILD_PATH: &str = "/var/empty";

/// How long `node` may take to be found. The login shell's PATH is read at startup, so this is
/// a string search; two seconds is the wait `providers.rs` gives the same lookup.
const NODE_LOOKUP: Duration = Duration::from_secs(2);

/// `--version` is a print and an exit. Ten seconds is Node's start on a cold disk with room.
pub const VERSION_BOUND: Duration = Duration::from_secs(10);

/// Every other verb is one SQLite transaction. Thirty seconds is far past any measured here
/// (under a second) and short enough to say "stopped" while someone is still looking.
pub const STORE_BOUND: Duration = Duration::from_secs(30);

/// What `watch` gives a review between SIGTERM and SIGKILL (`help.ts:914`), used for the same
/// purpose: review-voice closes its store on SIGTERM, which takes a moment.
pub const KILL_GRACE: Duration = Duration::from_secs(10);

/// How long each pipe's reader is waited for once the child is reaped. A descendant that left
/// the group holding the pipe would otherwise hold the call; past this the reader is abandoned.
const DRAIN_GRACE: Duration = Duration::from_secs(5);

/// The largest stdout read. `policy show` of a store with every rule's provenance measured a few
/// kilobytes here; past this the output is not review-voice's answer and is refused whole.
const STDOUT_LIMIT: u64 = 32 * 1024 * 1024;

/// How much of stderr is kept: the end, where a refusal is.
const STDERR_TAIL: usize = 16 * 1024;

/// review-voice's own store file name inside its data directory (`store/paths.ts:33-35`).
const STORE_FILE: &str = "review-voice.db";

/// One review-voice command at a time from this process. Two `calibrate`s at once can both
/// read one scope's highest version and collide (round 2, finding 8); Tervin does not start
/// the second.
static STORE_LOCK: Mutex<()> = Mutex::new(());

/// The process groups of review-voice children not yet reaped, for [`stop_all`] on the way out.
/// A pid is removed before it is reaped, so a pid in here cannot have been given to another
/// process.
static RUNNING: Mutex<Vec<libc::pid_t>> = Mutex::new(Vec::new());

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
struct Identity(u64, u64, u64, Option<SystemTime>);

fn identity(path: &Path) -> Option<Identity> {
    use std::os::unix::fs::MetadataExt;
    let meta = std::fs::metadata(path).ok()?;
    Some(Identity(meta.dev(), meta.ino(), meta.len(), meta.modified().ok()))
}

/// Find `node` without starting a shell, and the bundle, and read the bundle's version.
pub fn resolve(setting: Option<&str>) -> Result<Bundle, String> {
    let node = binaries::locate_cached("node", Instant::now() + NODE_LOOKUP);
    let Some(node) = node else {
        return Err("Tervin has not finished reading your login shell's PATH, so it has not \
                    looked for node yet; open this again in a moment."
            .to_string());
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
    let mut bundle = Bundle {
        identity: identity(&path),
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

/// The bundle's path from the Settings value, or the sentence for why it is not one.
pub fn bundle_path(setting: Option<&str>) -> Result<PathBuf, String> {
    let Some(raw) = setting.map(str::trim).filter(|s| !s.is_empty()) else {
        return Err(format!(
            "No review-voice bundle is set. Give the path to {BUNDLE_NAME}, which a Claude Code \
             install keeps under plugins/cache/review-voice/review-voice/<version>/dist/."
        ));
    };
    let path = PathBuf::from(raw);
    if !path.is_absolute() {
        return Err(format!("{raw} is not an absolute path."));
    }
    if path.file_name().and_then(|n| n.to_str()) != Some(BUNDLE_NAME) {
        return Err(format!("{raw} is not a file named {BUNDLE_NAME}."));
    }
    match std::fs::metadata(&path) {
        Ok(meta) if meta.is_file() => Ok(path),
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
/// Canonical, because review-voice joins the file name with Node's `path.join`, which folds a
/// `..` lexically where the filesystem would follow a link first: the two could name two files
/// (round 2, finding 4). The child is given this path, which has no `..` and no link left in it.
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
    match std::fs::canonicalize(&dir) {
        Ok(dir) => Ok(dir),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Err(no_store(&dir.join(STORE_FILE))),
        Err(e) => Err(format!("{} cannot be read: {e}", dir.display())),
    }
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
}

/// " (exit 2)", " (stopped after 30 s)", or the problem: what was observed of the ending.
fn ending(out: &Output) -> String {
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
    use std::os::unix::process::CommandExt;

    let mut command = Command::new(&bundle.node);
    command
        .arg(&bundle.path)
        .args(argv)
        .current_dir("/")
        .env_clear()
        .envs(child_env(data_dir))
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .process_group(0);
    let mut out = run(command, bound);
    if out.problem.is_none() && bundle.identity.is_some() && identity(&bundle.path) != bundle.identity {
        out.problem = Some(format!(
            "{} changed while this ran, so what it printed may not be review-voice {}'s",
            bundle.path.display(),
            bundle.version
        ));
    }
    out
}

/// The bound, the stop, the reap and the two drains, for a command already built.
fn run(mut command: Command, bound: Duration) -> Output {
    let started = Instant::now();
    let mut out = Output::default();
    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(e) => {
            out.problem = Some(format!("could not be started: {e}"));
            return out;
        }
    };
    // The leader's pid is the group's id for as long as the leader is unreaped.
    let pid = child.id() as libc::pid_t;
    lock(&RUNNING).push(pid);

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
        if Instant::now() >= deadline {
            // "Stopped" only when the signal reached a group that was still there.
            if signal_group(pid, libc::SIGTERM) {
                out.stopped_after_secs = Some(bound.as_secs());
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
    // in case it moved itself to another group. SIGKILL cannot be caught, so the wait below
    // returns.
    signal_group(pid, libc::SIGKILL);
    // SAFETY: kill takes two integers. The pid is our unreaped child.
    unsafe {
        libc::kill(pid, libc::SIGKILL);
    }
    // SIGKILL cannot be caught, so this wait ends; a process held in an uninterruptible kernel
    // wait ends when the kernel lets it, which nothing in user space can shorten.
    let observed = status.or_else(|| exit_status_after_kill(pid));
    lock(&RUNNING).retain(|p| *p != pid);
    let _ = child.wait();
    out.exit = observed.flatten();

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

/// [`exit_status`] for a child just sent SIGKILL: waits for the ending rather than polling, still
/// without reaping.
fn exit_status_after_kill(pid: libc::pid_t) -> Option<Option<i32>> {
    // SAFETY: as in `exit_status`, without WNOHANG.
    unsafe {
        let mut info: libc::siginfo_t = std::mem::zeroed();
        let rc = libc::waitid(
            libc::P_PID,
            pid as libc::id_t,
            &mut info,
            libc::WEXITED | libc::WNOWAIT,
        );
        if rc != 0 || info.si_pid == 0 {
            return None;
        }
        Some((info.si_code == libc::CLD_EXITED).then_some(info.si_status))
    }
}

/// Signal a process group; whether it was there to receive it.
fn signal_group(group: libc::pid_t, signal: libc::c_int) -> bool {
    // SAFETY: killpg takes two integers and touches no memory of ours.
    unsafe { libc::killpg(group, signal) == 0 }
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

/// Stop every review-voice child still running, for the app's way out: a bound kept by a thread
/// of this process ends with the process, and the child must not outlive it.
pub fn stop_all() -> usize {
    let running = lock(&RUNNING);
    for pid in running.iter() {
        signal_group(*pid, libc::SIGKILL);
        // SAFETY: as in `run`; every pid here is an unreaped child.
        unsafe {
            libc::kill(*pid, libc::SIGKILL);
        }
    }
    running.len()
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
    let _one = lock(&STORE_LOCK);
    let (dir, file) = match data_dir.and_then(|dir| store_present(&dir).map(|file| (dir, file))) {
        Ok(found) => found,
        Err(sentence) => {
            answer.no_store = Some(sentence);
            return answer;
        }
    };
    answer.store = Some(file);
    answer.status = Some(spawn(&bundle, &["status".into()], Some(&dir), STORE_BOUND));
    answer.policies = Some(spawn(
        &bundle,
        &["policy".into(), "show".into()],
        Some(&dir),
        STORE_BOUND,
    ));
    answer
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

/// B: one press, one process, or the refusal before anything is spawned, `--version` included.
pub fn policy(
    setting: Option<&str>,
    data_dir: Result<PathBuf, String>,
    request: &PolicyRequest,
) -> Result<Output, String> {
    let argv = policy_argv(request)?;
    policy_with(resolve(setting), data_dir, argv)
}

/// [`policy`] with the bundle resolved and the argv built, for the tests on the real bundle.
pub fn policy_with(
    bundle: Result<Bundle, String>,
    data_dir: Result<PathBuf, String>,
    argv: Vec<String>,
) -> Result<Output, String> {
    let bundle = bundle?;
    let _one = lock(&STORE_LOCK);
    let dir = data_dir?;
    store_present(&dir)?;
    Ok(spawn(&bundle, &argv, Some(&dir), STORE_BOUND))
}

/// The argv for a policy request, or the refusal.
pub fn policy_argv(request: &PolicyRequest) -> Result<Vec<String>, String> {
    match request {
        PolicyRequest::Calibrate => Ok(vec!["calibrate".into()]),
        PolicyRequest::Approve { policy_id } => {
            check_uuid(policy_id)?;
            Ok(vec!["policy".into(), "approve".into(), policy_id.clone()])
        }
    }
}

/// A lowercase UUID, the shape `randomUUID` gives every policy id (`policy/versions.ts:169`).
fn check_uuid(value: &str) -> Result<(), String> {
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
        Err(format!("{value:?} is not a review-voice policy id."))
    }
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
        assert_eq!(policy_argv(&PolicyRequest::Calibrate).unwrap(), ["calibrate"]);
    }

    #[test]
    fn a_malformed_id_is_refused_before_anything_is_spawned_version_included() {
        for id in ["--scope", "25B4DE38-8ED8-42B7-86EE-0BB116C4C8BE", "25b4de38", ""] {
            let request = PolicyRequest::Approve {
                policy_id: id.into(),
            };
            assert!(policy_argv(&request).is_err(), "{id:?} was accepted");
            // A bundle setting that would fail loudly if it were resolved: the refusal is the
            // id's, so nothing was looked up or run.
            let refused = policy(Some("/nonexistent/review-voice.mjs"), Ok("/".into()), &request)
                .unwrap_err();
            assert!(refused.contains("not a review-voice policy id"), "{refused}");
        }
    }

    #[test]
    fn rollback_is_not_a_request_the_host_accepts() {
        let rollback: Result<PolicyRequest, _> =
            serde_json::from_str(r#"{"kind":"rollback","version":1,"scope":"global"}"#);
        assert!(rollback.is_err());
    }

    #[test]
    fn a_version_below_1_27_0_is_not_the_contract_and_a_non_version_is_none() {
        assert_eq!(parse_version("1.27.0\n"), Some((1, 27, 0)));
        assert!(parse_version("1.25.0").unwrap() < MIN_VERSION);
        assert!(parse_version("1.27.1").unwrap() >= MIN_VERSION);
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
        assert!(bundle_path(None)
            .unwrap_err()
            .contains("No review-voice bundle is set"));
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
        assert_eq!(bundle_path(right.to_str()).unwrap(), right);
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
    fn the_data_dir_is_canonical_and_a_relative_one_is_refused() {
        let tmp = tempfile::tempdir().unwrap();
        let real = tmp.path().join("real");
        let store = real.join("voice");
        std::fs::create_dir_all(&store).unwrap();
        std::fs::create_dir_all(tmp.path().join("voice")).unwrap();
        std::os::unix::fs::symlink(real.join("deep"), tmp.path().join("link")).unwrap();
        std::fs::create_dir_all(real.join("deep")).unwrap();
        // `link/../voice` is `real/voice` to the filesystem and `<tmp>/voice` to Node's join.
        let dotted = tmp.path().join("link/../voice");
        let canonical = data_dir(Some(dotted.as_os_str()), None).unwrap();
        assert_eq!(canonical, std::fs::canonicalize(&store).unwrap());
        assert!(!canonical.to_string_lossy().contains(".."));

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
        assert!(data_dir(Some(std::ffi::OsStr::new("voice-data")), Some(&home))
            .unwrap_err()
            .contains("relative"));
    }

    #[test]
    fn no_store_is_the_init_sentence_and_nothing_is_spawned() {
        let dir = tempfile::tempdir().unwrap();
        let sentence = store_present(dir.path()).unwrap_err();
        assert!(sentence.contains("/review-voice:init creates one"), "{sentence}");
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
            version: "1.27.0".into(),
            node_note: None,
            identity: None,
        };
        let refused = policy_with(
            Ok(bundle.clone()),
            Ok(dir.path().into()),
            vec!["calibrate".into()],
        )
        .unwrap_err();
        assert!(refused.contains("/review-voice:init"), "{refused}");
        let answer = status_with(Ok(bundle), Ok(dir.path().into()));
        assert!(answer.no_store.unwrap().contains("/review-voice:init"));
        assert!(answer.status.is_none() && answer.policies.is_none());
    }

    #[test]
    fn a_child_past_its_bound_is_stopped_with_its_group_and_says_so() {
        let started = Instant::now();
        let out = run(sh("sleep 30 & sleep 30"), Duration::from_millis(300));
        assert_eq!(out.stopped_after_secs, Some(0));
        assert!(started.elapsed() < Duration::from_secs(8), "{:?}", started.elapsed());
        // SIGTERM ended sh by the signal, so no exit code was observed and none is claimed.
        assert_eq!(out.exit, None);
    }

    #[test]
    fn a_child_that_ignores_the_stop_is_killed_and_the_call_returns() {
        let started = Instant::now();
        let out = run(sh("trap '' TERM; while :; do sleep 1; done"), Duration::from_millis(200));
        assert_eq!(out.stopped_after_secs, Some(0));
        assert!(
            started.elapsed() < KILL_GRACE + Duration::from_secs(8),
            "{:?}",
            started.elapsed()
        );
        assert_eq!(out.exit, None);
        assert!(lock(&RUNNING).is_empty());
    }

    #[test]
    fn a_refusal_keeps_its_exit_code_and_its_stderr() {
        let out = run(sh("echo 'No policy x.' >&2; exit 1"), Duration::from_secs(5));
        assert_eq!(out.exit, Some(1));
        assert_eq!(out.stderr.trim(), "No policy x.");
        assert_eq!(out.stopped_after_secs, None);
        assert_eq!(out.problem, None);
    }

    #[test]
    fn a_child_that_exits_on_its_own_is_not_said_to_have_been_stopped() {
        let out = run(sh("echo 1.27.0; exit 0"), Duration::from_secs(5));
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
        assert!(!given.contains(&"TERVIN_REVIEW_VOICE_LEAK_PROBE"), "{given:?}");
        for name in &given {
            assert!(["PATH", "HOME", "TMPDIR"].contains(name), "{name} reached the child");
        }
    }
}
