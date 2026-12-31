//! circuit-breaker's session, asked before the rules decide (spec 022).
//!
//! circuit-breaker keeps a debugging session in a file beside the project and says which kind of
//! action the session's phase permits. Tervin asks its `cb` as a separate process and turns a
//! refusal into a refusal: a permit approves nothing, and the rules still decide. No session file
//! means no process and no change. A session file and no answer Tervin can read is refused, and
//! that refusal is Tervin's own.
//!
//! The session is read through `cb` and never parsed here, so the version `cb` speaks is checked
//! in one place, by `cb`.

use std::collections::{BTreeMap, HashMap, VecDeque};
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;
use std::time::{Duration, SystemTime};

use block_engine::run::{Actor, Gate, Outcome, Run};
use block_engine::{Block, BlockFilter, Store};
use rules_engine::ActionKind;
use serde::Serialize;
use serde_json::Value;
use tervin_core::binaries::{self, RunFailure};
use tervin_core::Timestamp;

/// The audit row's `actor` and `authority` for a refusal that is circuit-breaker's.
pub const NAME: &str = "circuit-breaker";

/// How long one `cb check` may take. It answered in 60 ms on 2026-12-22 and does no git work;
/// two seconds is a loaded machine starting `node`, and leaves a Claude Code hook that holds for
/// 3.5 s some time for the rules after it. Looking for the session and for `cb` counts too.
pub const CHECK_BOUND: Duration = Duration::from_secs(2);

/// Far past any reason `cb` prints; more is not an answer.
const CHECK_OUTPUT: u64 = 64 * 1024;

/// How long a reading of the session, or a person's verb, may take. Both run git over the
/// checkout, and a verb may wait five seconds for `cb`'s own lock.
const READ_BOUND: Duration = Duration::from_secs(15);

/// A session file holds up to 500 log entries, each with the last lines a command printed.
const READ_OUTPUT: u64 = 8 * 1024 * 1024;

/// The session file, from the directory that holds it.
const SESSION: &str = ".claude/circuit-breaker/state.json";

/// circuit-breaker's `cb`, found and known to be it.
#[derive(Debug, Clone)]
pub struct Breaker {
    program: PathBuf,
    /// The child's PATH: `cb` starts with `env node`, which an app launched from Finder has not.
    search: OsString,
}

/// What `cb check` said of one call.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Answer {
    /// The phase permits it, which approves nothing.
    Permitted,
    /// circuit-breaker refuses it, in its words.
    Refused(String),
    /// Nothing was decided, and why. The caller refuses in Tervin's name.
    Failed(String),
}

/// Why `cb` gave no exit, and whether it had started.
struct Unrun {
    started: bool,
    why: String,
}

impl Breaker {
    /// `cb` on either PATH, or why it cannot be used. Never starts the login shell: the arbiter
    /// asks this with an agent waiting.
    /// shortcut: PATH only; installing circuit-breaker's plugin puts `cb` on no PATH, so a person
    /// links it. The Claude host's plugin list (spec 004 US3) would find it, once it is cached.
    pub fn find() -> Result<Self, String> {
        let located = binaries::locate_without_probe("cb");
        match located.path() {
            Some(path) => Self::at(path),
            None => Err(located
                .note("cb")
                .unwrap_or_else(|| "`cb` was not found.".to_string())),
        }
    }

    /// The `cb` at `program`, where it is circuit-breaker's. Another program of that name, and
    /// there is a clipboard tool, would exit 0 at a question it never understood.
    pub fn at(program: &Path) -> Result<Self, String> {
        let ours = std::fs::canonicalize(program).ok().and_then(|real| {
            let manifest = std::fs::read(real.parent()?.parent()?.join("package.json")).ok()?;
            let manifest: serde_json::Value = serde_json::from_slice(&manifest).ok()?;
            (manifest["name"] == NAME).then_some(())
        });
        if ours.is_none() {
            return Err(format!(
                "The `cb` at {} is not circuit-breaker's. Link circuit-breaker's own `bin/cb` \
                 where Tervin finds it first.",
                program.display()
            ));
        }
        Ok(Self {
            program: program.to_path_buf(),
            search: std::env::join_paths(binaries::search_dirs_without_probe()).unwrap_or_default(),
        })
    }

    /// `cb` with `args` in `dir`: its exit, what it printed, and its first line of complaint.
    fn run(
        &self,
        dir: &Path,
        args: &[String],
        limit: Duration,
        most: u64,
    ) -> Result<(i32, String, String), Unrun> {
        let ended = |why| Unrun { started: true, why };
        let mut command = std::process::Command::new(&self.program);
        command
            .args(args)
            .current_dir(dir)
            .env("PATH", &self.search)
            // It would name another project's session than the one `dir` is in.
            .env_remove("CLAUDE_PROJECT_DIR")
            .stdin(std::process::Stdio::null());
        // And these would have the git it runs look at another tree.
        for name in git_service::REPOSITORY_VARIABLES {
            command.env_remove(name);
        }
        match binaries::run_bounded_keeping_stderr(&mut command, limit, most) {
            Ok((status, out, err)) => {
                let err = String::from_utf8_lossy(&err);
                // An uncaught error in node prints its source line first and names itself after.
                let said = err
                    .lines()
                    .find(|line| line.starts_with("Error:") || line.starts_with("cb:"))
                    .or_else(|| err.lines().find(|line| !line.trim().is_empty()))
                    .unwrap_or_default();
                match status.code() {
                    Some(code) => Ok((
                        code,
                        String::from_utf8_lossy(&out).trim().to_string(),
                        said.trim().to_string(),
                    )),
                    None => Err(ended("`cb` was killed before it answered.".to_string())),
                }
            }
            Err(RunFailure::NotStarted(why)) => Err(Unrun {
                started: false,
                why: format!("`cb` could not be started: {why}."),
            }),
            Err(RunFailure::TimedOut) => Err(ended(format!(
                "`cb` did not answer within {} ms.",
                limit.as_millis()
            ))),
            Err(RunFailure::Overflow { .. }) => {
                Err(ended("`cb` printed more than Tervin reads.".to_string()))
            }
        }
    }

    /// Whether the session `dir` is in permits the call `args` describe ([`check_args`]).
    pub fn check(&self, dir: &Path, args: &[String], limit: Duration) -> Answer {
        match self.run(dir, args, limit, CHECK_OUTPUT) {
            Ok((0, ..)) => Answer::Permitted,
            Ok((2, said, _)) if !said.is_empty() => Answer::Refused(said),
            Ok((code, _, complaint)) => Answer::Failed(format!(
                "`cb check` exited {code}{}{complaint}",
                if complaint.is_empty() {
                    " and said nothing."
                } else {
                    ": "
                }
            )),
            Err(unrun) => Answer::Failed(unrun.why),
        }
    }

    /// `cb status --json` as it printed it.
    fn status(&self, dir: &Path) -> Result<Value, String> {
        self.status_within(dir, READ_BOUND)
    }

    fn status_within(&self, dir: &Path, limit: Duration) -> Result<Value, String> {
        let args = ["status".to_string(), "--json".to_string()];
        match self.run(dir, &args, limit, READ_OUTPUT) {
            Ok((0, said, _)) => serde_json::from_str(&said)
                .map_err(|_| "`cb status` printed something that is not its JSON.".to_string()),
            Ok((code, _, complaint)) => Err(format!("`cb status` exited {code}: {complaint}")),
            Err(unrun) => Err(unrun.why),
        }
    }

    /// `cb check-stop`, about `message` where the Thread's last one is known.
    fn check_stop(&self, dir: &Path, message: Option<&str>) -> Result<CheckStop, String> {
        let mut args = vec!["check-stop".to_string()];
        if let Some(message) = message {
            // The space for `check_args`' reason.
            args.extend(["--message".to_string(), format!(" {message}")]);
        }
        let (exit, said, complaint) = self
            .run(dir, &args, READ_BOUND, CHECK_OUTPUT)
            .map_err(|unrun| unrun.why)?;
        // Exit 2 is an answer whether or not its reason came with it.
        let said = match (exit, said.as_str(), complaint.as_str()) {
            (2, "", "") => "`cb check-stop` exited 2 and gave no reason".to_string(),
            (2, "", why) => why.to_string(),
            _ => said,
        };
        if !matches!(exit, 0 | 2 | 3) || said.is_empty() {
            return Err(format!("`cb check-stop` exited {exit}: {complaint}"));
        }
        let mut lines = said.lines();
        Ok(CheckStop {
            exit,
            line: lines
                .next()
                .unwrap_or_default()
                .trim_end_matches(':')
                .to_string(),
            missing: lines
                .filter_map(|line| line.trim().strip_prefix("- "))
                .map(str::to_string)
                .collect(),
        })
    }

    /// This `cb`'s version, from the manifest [`Self::at`] knew it by.
    fn version(&self) -> Option<String> {
        let real = std::fs::canonicalize(&self.program).ok()?;
        let manifest = std::fs::read(real.parent()?.parent()?.join("package.json")).ok()?;
        let manifest: Value = serde_json::from_slice(&manifest).ok()?;
        manifest["version"].as_str().map(str::to_string)
    }
}

/// The `cb` the arbiter would ask, for Settings: one answer, so the row cannot find what a
/// refusal says is missing.
#[derive(Debug, Serialize)]
pub struct Found {
    pub path: Option<PathBuf>,
    pub version: Option<String>,
    /// Why there is none to use. Not installed and could not be checked are different sentences.
    pub problem: Option<String>,
}

pub fn found(find: &dyn Fn() -> Result<Breaker, String>) -> Found {
    match find() {
        Ok(breaker) => Found {
            version: breaker.version(),
            path: Some(breaker.program),
            problem: None,
        },
        Err(why) => Found {
            path: None,
            version: None,
            problem: Some(why),
        },
    }
}

/// Whether the session's work may be called finished, in `cb`'s words. The exit alone does not
/// say verified: 0 is also an honest unknown the report states, and a session that changed
/// nothing.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CheckStop {
    pub exit: i32,
    pub line: String,
    pub missing: Vec<String>,
}

/// One checkout's session, as `cb` reads it.
#[derive(Debug, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Reading {
    None,
    /// A session file is there and it could not be read.
    Unread {
        reason: String,
    },
    Open(Box<Session>),
}

#[derive(Debug, Serialize)]
pub struct Session {
    pub version: Option<String>,
    /// `cb status --json`, passed through: its version is `cb`'s to check and not Tervin's.
    pub status: Value,
    /// What `cb check-stop` answered, in the one clause Review and the merge queue both draw.
    pub words: String,
    #[serde(skip)]
    pub check_stop: Option<CheckStop>,
    /// The Block Tervin saw run what a record names, by the experiment's id or the gate's. A
    /// record that is not here is the agent's word.
    pub experiments_seen: BTreeMap<String, String>,
    pub gates_seen: BTreeMap<String, String>,
}

/// Read the session `root` is in. `message` is the Thread's last one, where it said one.
pub fn read(
    root: &Path,
    message: Option<&str>,
    store: &Store,
    find: &dyn Fn() -> Result<Breaker, String>,
) -> Reading {
    if session_file(root).is_none() {
        return Reading::None;
    }
    let read = find().and_then(|breaker| breaker.status(root).map(|status| (breaker, status)));
    let (breaker, status) = match read {
        Ok(read) => read,
        Err(reason) => return Reading::Unread { reason },
    };
    if status["state"] == "INACTIVE" {
        return Reading::None;
    }
    let check_stop = breaker.check_stop(root, message);
    let (experiments_seen, gates_seen) = seen(&status, root, store);
    Reading::Open(Box::new(Session {
        version: breaker.version(),
        words: stop_words(&check_stop, &status, message.is_some()),
        status,
        check_stop: check_stop.ok(),
        experiments_seen,
        gates_seen,
    }))
}

/// What `cb check-stop` says, from its exit and its line together: exit 0 is also an unknown the
/// report states, and a session that changed nothing, and neither is a verification. `reported` is
/// whether `cb` was given the agent's last message.
fn stop_words(stop: &Result<CheckStop, String>, status: &Value, reported: bool) -> String {
    let stop = match stop {
        Ok(stop) => stop,
        Err(why) => return format!("not read: {}", why.trim_end_matches('.')),
    };
    let unknown: Vec<&str> = status["verification"]["gates"]
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(_, gate)| gate["result"] == "unknown")
        .map(|(id, _)| id.as_str())
        .collect();
    let mut honest = "honestly unverified".to_string();
    if !unknown.is_empty() {
        honest = format!("{honest}: {}", unknown.join(", "));
    }
    match (stop.exit, stop.line.as_str()) {
        (2, line) => format!(
            "unsupported: {}",
            stop.missing.first().map_or(line, String::as_str)
        ),
        (3, _) if reported => format!("{honest}; the report does not say so yet"),
        (3, _) => format!("{honest}; no report of the agent's was read"),
        (_, "unverified, and the report says so") => format!("{honest}, and the report says so"),
        (_, line) => line.to_string(),
    }
}

/// The Blocks behind what the session records: an agent's, in this checkout, of the same command
/// with the same end, inside the phase the record was made in. `since` cannot bound it, as every
/// change of phase rewrites it, so the log's last change before the record does; a record with
/// none before it is not matched. A miss is never upgraded.
fn seen(
    status: &Value,
    root: &Path,
    store: &Store,
) -> (BTreeMap<String, String>, BTreeMap<String, String>) {
    let log = status["log"].as_array().map(Vec::as_slice).unwrap_or(&[]);
    let at = |entry: &Value| Timestamp::parse_rfc3339(entry["at"].as_str()?).ok();
    let block = |command: &str, ended: &dyn Fn(i32) -> bool, recorded: Option<Timestamp>| {
        let recorded = recorded?;
        let began = log
            .iter()
            .filter(|e| {
                matches!(
                    e["event"].as_str(),
                    Some("transition" | "resume" | "interrupt")
                )
            })
            .filter_map(at)
            .filter(|began| *began <= recorded)
            .max()?;
        let command = command.trim();
        if command.is_empty() {
            return None;
        }
        let blocks = store
            .query_blocks(&BlockFilter {
                cwd_prefix: Some(root.display().to_string()),
                command_contains: Some(command.to_string()),
                since: Some(began),
                until: Some(recorded),
                ..Default::default()
            })
            .ok()?;
        blocks
            .into_iter()
            .find(|b| {
                b.command.trim() == command
                    && b.exit_code.is_some_and(ended)
                    && in_checkout(Path::new(&b.cwd), root)
                    // A person can run a line in the agent's session too.
                    && store.an_agent_ran(&b.id).unwrap_or(false)
            })
            .map(|b| b.id.to_string())
    };
    let mut experiments = BTreeMap::new();
    for entry in status["experiments"].as_array().into_iter().flatten() {
        let (Some(id), Some(command), Some(exit)) = (
            entry["id"].as_str(),
            entry["command"].as_str(),
            entry["exit"].as_i64(),
        ) else {
            continue;
        };
        if let Some(found) = block(command, &|code| i64::from(code) == exit, at(entry)) {
            experiments.insert(id.to_string(), found);
        }
    }
    let mut gates = BTreeMap::new();
    for (id, gate) in status["verification"]["gates"]
        .as_object()
        .into_iter()
        .flatten()
    {
        // A newer `cb` names the run it rests on, and an older one has the command as evidence.
        let run = gate["run"].as_str().and_then(|run| {
            log.iter()
                .find(|e| e["event"] == "observation" && e["run"] == run)?["command"]
                .as_str()
        });
        let passed = match gate["result"].as_str() {
            Some("pass") => true,
            Some("fail") => false,
            _ => continue,
        };
        let Some(command) = run.or_else(|| gate["evidence"].as_str()) else {
            continue;
        };
        if let Some(found) = block(command, &|code| (code == 0) == passed, at(gate)) {
            gates.insert(id.clone(), found);
        }
    }
    (experiments, gates)
}

/// Whether `dir` is in the checkout at `root` and in none nested below it.
pub(crate) fn in_checkout(dir: &Path, root: &Path) -> bool {
    dir.is_dir()
        && dir.starts_with(root)
        && dir
            .ancestors()
            .take_while(|dir| *dir != root)
            .all(|dir| !dir.join(".git").exists())
}

/// The phase of the session a Thread works in.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Phase {
    pub thread_id: String,
    /// `cb`'s word for the phase, or `None` where a session is open and could not be read.
    pub state: Option<String>,
    pub since: Option<String>,
    pub problem: Option<String>,
}

type Read = (SystemTime, u64, Option<(String, Option<String>)>);

/// The last reading of each session file, kept while its size and time do not move, so asking
/// every two seconds starts `cb` only when the session changed.
static READ: Mutex<Option<HashMap<PathBuf, Read>>> = Mutex::new(None);

/// The phase of every Thread in `threads` that has a session where it works. A Thread with none is
/// not in the answer, and `cb` is not started for it.
pub fn phases(
    threads: &[(String, PathBuf)],
    find: &dyn Fn() -> Result<Breaker, String>,
) -> Vec<Phase> {
    let kept = READ
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .take()
        .unwrap_or_default();
    let mut now: HashMap<PathBuf, Read> = HashMap::new();
    let mut failed: HashMap<PathBuf, String> = HashMap::new();
    let mut out = Vec::new();
    for (thread_id, dir) in threads {
        let Some(file) = session_file(dir) else {
            continue;
        };
        // By directory and not by file: a linked worktree inside a checkout finds that checkout's
        // file, and `cb` may say the session is not the worktree's.
        let key = dir.clone();
        let meta = std::fs::metadata(&file).ok();
        let stamp = meta.and_then(|m| Some((m.modified().ok()?, m.len())));
        if !now.contains_key(&key) && !failed.contains_key(&key) {
            let same = kept
                .get(&key)
                .filter(|(at, len, _)| Some((*at, *len)) == stamp)
                .cloned();
            let read = match (same, stamp) {
                (Some(same), _) => Ok(same),
                (None, None) => Err("its session file could not be read.".to_string()),
                (None, Some((at, len))) => find().and_then(|b| b.status(dir)).map(|status| {
                    let word = |key: &str| status[key].as_str().map(str::to_string);
                    let state = word("state").filter(|state| state != "INACTIVE");
                    (at, len, state.map(|state| (state, word("since"))))
                }),
            };
            match read {
                Ok(read) => now.insert(key.clone(), read).map(|_| ()),
                Err(why) => failed.insert(key.clone(), why).map(|_| ()),
            };
        }
        let phase = |state, since, problem| Phase {
            thread_id: thread_id.clone(),
            state,
            since,
            problem,
        };
        if let Some(why) = failed.get(&key) {
            out.push(phase(None, None, Some(why.clone())));
        } else if let Some((_, _, Some((state, since)))) = now.get(&key) {
            out.push(phase(Some(state.clone()), since.clone(), None));
        }
    }
    *READ.lock().unwrap_or_else(|e| e.into_inner()) = Some(now);
    out
}

/// Which open session `cb status --json` is about, where it says. An id is a UUID of 36 characters;
/// the bound is on a file that came with a clone, whose text would otherwise be kept once per Run.
fn session_id(status: &Value) -> Option<&str> {
    let id = status["id"]
        .as_str()
        .filter(|_| status["state"] != "INACTIVE")?;
    (!id.is_empty() && id.len() <= 64).then_some(id)
}

/// How long a command's reading of its session may take. A command can be over for a moment before
/// its end is reported, so the shorter this is, the less a late answer can be about another session.
const DURING_BOUND: Duration = Duration::from_secs(2);

/// Readings under way at once, each a thread and a `cb`. A burst past this leaves some Runs with no
/// claim, which is the safe side; four are answered in well under a second.
const READINGS: usize = 4;

/// Commands remembered at once. A pane that is closed reports no end for the command in it, so the
/// oldest is dropped rather than kept for ever, and its Run then claims nothing.
const REMEMBERED: usize = 256;

/// One command: its Block, and the session it was seen in with when that was known. `None` is a
/// reading that is not back yet, or that found no session with an id.
type During = (String, Option<(String, Timestamp)>);
static DURING: Mutex<VecDeque<During>> = Mutex::new(VecDeque::new());
static UNDER_WAY: AtomicUsize = AtomicUsize::new(0);

/// Read which session a command that just started is in, off the caller's thread. `cb` is asked
/// each time: an answer kept from before the command would say nothing about it.
pub fn command_started(block: &Block) {
    let _ = command_started_with(block, Breaker::find);
}

/// [`command_started`], with where `cb` is found said by the caller, and the reading to wait for.
pub fn command_started_with(
    block: &Block,
    find: impl Fn() -> Result<Breaker, String> + Send + 'static,
) -> Option<std::thread::JoinHandle<()>> {
    struct Slot;
    impl Drop for Slot {
        fn drop(&mut self) {
            UNDER_WAY.fetch_sub(1, Ordering::AcqRel);
        }
    }
    let dir = PathBuf::from(&block.cwd);
    // Another machine's path is not this one's, and a relative one would be Tervin's own.
    if block.host != "local" || !dir.is_absolute() {
        return None;
    }
    let before = UNDER_WAY.fetch_add(1, Ordering::AcqRel);
    // Given back when the reading ends, or at once where none is started.
    let slot = Slot;
    if before >= READINGS {
        return None;
    }
    let key = block.id.to_string();
    {
        let mut during = DURING.lock().unwrap_or_else(|e| e.into_inner());
        // A call another hook rewrote is announced twice.
        if during.iter().any(|(id, _)| *id == key) {
            return None;
        }
        if during.len() >= REMEMBERED {
            during.pop_front();
        }
        during.push_back((key.clone(), None));
    }
    let read = move || {
        let _slot = slot;
        let id = session_file(&dir).and_then(|_| {
            let status = find().ok()?.status_within(&dir, DURING_BOUND).ok()?;
            session_id(&status).map(str::to_string)
        });
        // After `cb` answered: a reading back too late says nothing about the command.
        let at = tervin_core::now();
        let mut during = DURING.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((_, seen)) = during.iter_mut().find(|(id, _)| *id == key) {
            *seen = id.map(|id| (id, at));
        }
    };
    let name = "circuit-breaker session".to_string();
    std::thread::Builder::new().name(name).spawn(read).ok()
}

/// The session a command that ended was seen in while it ran, which is then forgotten. `None`
/// where the reading came back after the end: the session read then may have opened since. The end
/// is the earlier of the two Tervin holds, as a report can wait on output after the exit.
pub fn session_during(block: &Block) -> Option<String> {
    let mut during = DURING.lock().unwrap_or_else(|e| e.into_inner());
    let at = during.iter().position(|(id, _)| id == block.id.as_str())?;
    let (id, seen) = during.remove(at)?.1?;
    let mut ended = block.ended_at?;
    if let Some(ran) = block.duration_ms {
        let ran = jiff::SignedDuration::from_millis(i64::try_from(ran).ok()?);
        ended = ended.min(block.started_at.checked_add(ran)?);
    }
    (seen <= ended).then_some(id)
}

/// Keep which session `run` went on in, beside the Run and outside its seal.
pub fn keep_session(store: &Store, run: Option<tervin_core::RunId>, session: Option<String>) {
    if let (Some(run), Some(session)) = (run, session) {
        if let Err(e) = store.keep_breaker_session(&run, &session) {
            tracing::warn!("could not keep which circuit-breaker session {run} went on in: {e}");
        }
    }
}

/// The log of the session that was open during `run`, where it is the one open there now. `None`
/// claims nothing: no session was seen while it went on, that one was ended, or `cb` names none.
pub fn run_log(
    store: &Store,
    run: &tervin_core::RunId,
    find: &dyn Fn() -> Result<Breaker, String>,
) -> Result<Option<Vec<Value>>, String> {
    let unread = |e: block_engine::StoreError| e.to_string();
    let Some(session) = store.breaker_session_of(run).map_err(unread)? else {
        return Ok(None);
    };
    let Some(sealed) = store.get_run(run).map_err(unread)? else {
        return Ok(None);
    };
    let dir = Path::new(&sealed.run.cwd);
    if session_file(dir).is_none() {
        return Ok(None);
    }
    let mut status = find()?.status(dir)?;
    if session_id(&status) != Some(session.as_str()) {
        return Ok(None);
    }
    match status["log"].take() {
        Value::Array(log) if log.iter().all(Value::is_object) => Ok(Some(log)),
        // Not an empty log, which is an answer.
        _ => Err("`cb status` printed a log Tervin cannot read.".to_string()),
    }
}

/// What only a person may tell the session, and `cb` refuses to the agent in every spelling.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Verb {
    Acknowledge(String),
    Interrupt,
    End,
}

impl Verb {
    /// One of the three, or a refusal before anything starts.
    pub fn parse(verb: &str, hypothesis: Option<&str>) -> Result<Self, String> {
        match (verb, hypothesis) {
            ("interrupt", None) => Ok(Self::Interrupt),
            ("end", None) => Ok(Self::End),
            ("acknowledge", Some(id))
                if id
                    .strip_prefix('H')
                    .is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit())) =>
            {
                Ok(Self::Acknowledge(id.to_string()))
            }
            _ => Err(
                "Tervin tells circuit-breaker three things: acknowledge one hypothesis, \
                      interrupt, and end."
                    .to_string(),
            ),
        }
    }

    fn args(&self) -> Vec<String> {
        match self {
            Self::Acknowledge(id) => vec!["acknowledge".into(), id.clone()],
            Self::Interrupt => vec!["interrupt".into()],
            Self::End => vec!["end".into()],
        }
    }
}

/// Run a person's verb in `root`, with one Ledger row for it once `cb` started. The click is the
/// consent, so the row is `ungated`. Answers with what `cb` said.
pub fn tell(
    root: &Path,
    verb: &Verb,
    store: &Store,
    find: &dyn Fn() -> Result<Breaker, String>,
) -> Result<String, String> {
    // Without this, `cb end` where nothing is open answers that it closed something.
    if session_file(root).is_none() {
        return Err("No circuit-breaker session is open here.".to_string());
    }
    let breaker = find()?;
    let args = verb.args();
    let started_at = tervin_core::now();
    let ran = breaker.run(root, &args, READ_BOUND, CHECK_OUTPUT);
    if let Err(Unrun {
        started: false,
        why,
    }) = &ran
    {
        return Err(why.clone());
    }
    let exit = ran.as_ref().ok().map(|(code, ..)| *code);
    let line = std::iter::once(breaker.program.display().to_string()).chain(args);
    let run = Run {
        id: tervin_core::RunId::new(),
        parent_id: None,
        actor: Actor::Human,
        intent: shell_words::join(line),
        cwd: root.display().to_string(),
        repo_root: Some(crate::work::project_key(root)),
        worktree: None,
        branch: None,
        started_at,
        ended_at: tervin_core::now(),
        exit_code: exit,
        outcome: match exit {
            Some(0) => Outcome::Ok,
            Some(_) => Outcome::Failed,
            None => Outcome::Unobserved,
        },
        gate: Gate::Ungated,
        thread_id: None,
        block_id: None,
        cost_json: None,
        task_id: None,
        spec_hash: None,
        role_id: None,
        role_name: None,
    };
    let unrecorded = match store.append_run(&run) {
        Ok(_) => String::new(),
        Err(e) => format!(" The Ledger row for it could not be written: {e}"),
    };
    match ran {
        Ok((0, said, _)) if unrecorded.is_empty() => Ok(said),
        Ok((0, said, _)) => Err(format!("{said}.{unrecorded}")),
        Ok((code, _, complaint)) => Err(format!("`cb` exited {code}: {complaint}{unrecorded}")),
        Err(unrun) => Err(format!("{}{unrecorded}", unrun.why)),
    }
}

/// The session file at or above `dir`, as `cb` looks for one. One that cannot be looked at is
/// taken as there, so `cb` is asked. A linked worktree inside another checkout finds that
/// checkout's here, and it is `cb` that says whether the session is the worktree's.
pub fn session_file(dir: &Path) -> Option<PathBuf> {
    dir.ancestors()
        .map(|dir| dir.join(SESSION))
        .find(|file| file.try_exists().unwrap_or(true))
}

/// Ask about one call, put as each of `asks`, in every session `dirs` stand in, the strictest answer first found.
/// `None` where there is no session, and then nothing was run.
///
/// Two directories because an agent can `cd` out of the project its Thread was started in, and
/// that must not leave the project's session behind.
pub fn consult(
    dirs: &[PathBuf],
    asks: &[Vec<String>],
    limit: Duration,
    find: &dyn Fn() -> Result<Breaker, String>,
) -> Option<Answer> {
    let mut sessions: Vec<(&PathBuf, PathBuf)> = Vec::new();
    for dir in dirs {
        if let Some(file) = session_file(dir) {
            if !sessions.iter().any(|(_, seen)| *seen == file) {
                sessions.push((dir, file));
            }
        }
    }
    let (_, first) = sessions.first()?;
    let failed = |file: &Path, why: &str| {
        Answer::Failed(format!(
            "a session is open at {} and Tervin could not ask it, so this is refused. {why} A \
             person can fix that, or close the session with `cb end`.",
            file.display()
        ))
    };
    let breaker = match find() {
        Ok(breaker) => breaker,
        Err(why) => return Some(failed(first, &why)),
    };
    for (dir, file) in &sessions {
        for args in asks {
            match breaker.check(dir, args, limit) {
                Answer::Permitted => {}
                Answer::Failed(why) => return Some(failed(file, &why)),
                refused => return Some(refused),
            }
        }
    }
    Some(Answer::Permitted)
}

/// Every way a call is put to `cb`, which has to permit them all ([`check_args`]).
pub fn asks(
    runtime_id: &str,
    kind: ActionKind,
    tool_name: &str,
    command: &str,
    path: Option<&Path>,
) -> Vec<Vec<String>> {
    let mut asks = vec![check_args(runtime_id, kind, tool_name, command, path)];
    // As a change, because no `cb` can say what its line does, and as a line, because every `cb`
    // knows the verbs that are a person's (review round 1).
    if tool_name == "PowerShell" && kind != ActionKind::Command {
        asks.push(check_args(
            runtime_id,
            ActionKind::Command,
            tool_name,
            command,
            path,
        ));
    }
    asks
}

/// `cb check`'s arguments for a call, from the [`ActionKind`] the arbiter picked and the host's
/// own word for it. `cb` lets a tool it has not heard of through, so a host's name for a shell or
/// a file write must reach it as `Bash` or `Edit`.
pub fn check_args(
    runtime_id: &str,
    kind: ActionKind,
    tool_name: &str,
    command: &str,
    path: Option<&Path>,
) -> Vec<String> {
    use tervin_core::ToolKind;
    let known = agent_runtime::runtime::tool_kind(runtime_id, tool_name);
    let bash = |line: &str| {
        // The space keeps a line that starts with `--` a value: 0.2.0 at `97f63ab` reads
        // `--command "--x; rm -rf src"` as an empty command and permits it.
        vec![
            "--tool".into(),
            "Bash".into(),
            "--command".into(),
            format!(" {line}"),
        ]
    };
    let mut args = match (kind, known, tool_name) {
        (ActionKind::Command, ..) | (_, _, "Monitor") => bash(command),
        // PowerShell is not read as a write by every `cb`, and none can read its lines.
        (ActionKind::FileWrite | ActionKind::FileDelete, ..)
        | (_, Some(ToolKind::Edit), _)
        | (_, _, "apply_patch" | "PowerShell") => {
            let mut args = vec!["--tool".into(), "Edit".into()];
            if let Some(path) = path {
                args.extend(["--path".into(), path.display().to_string()]);
            }
            args
        }
        (_, Some(ToolKind::Read), _) => vec!["--tool".into(), "Read".into()],
        _ => vec!["--tool".into(), tool_name.to_string()],
    };
    args.insert(0, "check".into());
    args
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn host_tool_names_reach_cb_as_bash_or_edit() {
        let (claude, acp) = ("claude-code", "gemini-acp");
        let command = &["--tool", "Bash", "--command", " npm test"][..];
        let edit = &["--tool", "Edit", "--path", "/p/a.rs"][..];
        for (runtime, kind, name, expected) in [
            (claude, ActionKind::Command, "Bash", command),
            (acp, ActionKind::Command, "execute", command),
            ("codex", ActionKind::Command, "shell", command),
            (claude, ActionKind::ToolCall, "Monitor", command),
            (claude, ActionKind::FileWrite, "Edit", edit),
            (claude, ActionKind::FileWrite, "Write", edit),
            (claude, ActionKind::FileWrite, "MultiEdit", edit),
            (claude, ActionKind::FileWrite, "NotebookEdit", edit),
            (claude, ActionKind::ToolCall, "PowerShell", edit),
            ("codex", ActionKind::ToolCall, "apply_patch", edit),
            ("muse", ActionKind::FileWrite, "fileAccess", edit),
            // An ACP agent's own word, where the arbiter had no file to rate.
            (acp, ActionKind::ToolCall, "edit", edit),
            (acp, ActionKind::ToolCall, "delete", edit),
            (acp, ActionKind::ToolCall, "move", edit),
            (acp, ActionKind::ToolCall, "fs/write_text_file", edit),
            (acp, ActionKind::ToolCall, "read", &["--tool", "Read"]),
            (claude, ActionKind::ToolCall, "Read", &["--tool", "Read"]),
            (
                claude,
                ActionKind::ToolCall,
                "mcp__github__create_issue",
                &["--tool", "mcp__github__create_issue"],
            ),
            (
                claude,
                ActionKind::NetworkRequest,
                "WebFetch",
                &["--tool", "WebFetch"],
            ),
        ] {
            let args = check_args(runtime, kind, name, "npm test", Some(Path::new("/p/a.rs")));
            assert_eq!(args[0], "check");
            assert_eq!(args[1..], *expected, "{runtime} {name}");
        }
    }

    #[test]
    fn every_shell_and_file_write_name_a_host_has_reaches_cb_as_bash_or_edit() {
        use agent_runtime::claude::tool_names;
        for name in tool_names(tervin_core::ToolKind::Edit) {
            let args = check_args("claude-code", ActionKind::ToolCall, name, "", None);
            assert_eq!(args, ["check", "--tool", "Edit"], "{name}");
        }
    }

    #[test]
    fn another_program_called_cb_is_not_asked() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir(dir.path().join("bin")).unwrap();
        let cb = dir.path().join("bin/cb");
        std::fs::write(&cb, "#!/bin/sh\nexit 0\n").unwrap();
        let why = Breaker::at(&cb).unwrap_err();
        assert!(why.contains("is not circuit-breaker's"), "{why}");
    }

    #[test]
    fn check_stops_words_never_say_verified_of_an_exit_zero_that_says_unverified() {
        let status = serde_json::json!({ "verification": { "gates": {
            "unit": { "result": "pass" }, "reproduction": { "result": "unknown" },
        } } });
        let words = |exit, line: &str, missing: &[&str], reported| {
            let stop = CheckStop {
                exit,
                line: line.into(),
                missing: missing.iter().map(|m| m.to_string()).collect(),
            };
            stop_words(&Ok(stop), &status, reported)
        };
        for line in [
            "verified against the current tree",
            "no change was made in this session",
        ] {
            assert_eq!(words(0, line, &[], true), line);
        }
        assert_eq!(
            words(0, "unverified, and the report says so", &[], true),
            "honestly unverified: reproduction, and the report says so"
        );
        assert_eq!(
            words(3, "the report must say so", &["x"], true),
            "honestly unverified: reproduction; the report does not say so yet"
        );
        assert_eq!(
            words(3, "the report must say so", &["x"], false),
            "honestly unverified: reproduction; no report of the agent's was read"
        );
        assert_eq!(
            words(2, "verification is incomplete", &["unit is fail"], true),
            "unsupported: unit is fail"
        );
        assert_eq!(
            stop_words(&Err("it timed out.".into()), &status, true),
            "not read: it timed out"
        );
    }
}
