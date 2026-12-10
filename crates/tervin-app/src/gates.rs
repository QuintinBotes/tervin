//! A project's checks, run on a Task's branch when its Thread finishes (spec 001).
//!
//! A check is a line a person typed into Settings. It is never read out of the repository,
//! which is untrusted input: a clone that could name its own checks would be a clone that
//! runs commands. Each one passes Rules first, as a trigger's command does, because it runs
//! with nobody present; one that needs a person waits for one, and one that is refused is
//! recorded as refused and stops the rest.
//!
//! **What is claimed is what was seen.** Tervin started the process and read its exit code,
//! so "exit 1" is an observation. What it printed is kept as its own words and never turned
//! into a count of tests.
//!
//! The whole run is on a thread of its own and blocks there: it waits on a person, on a
//! process and on SQLite, and none of those may hold up the events of the agent beside it.

use std::collections::{HashMap, VecDeque};
use std::io::Read;
use std::os::unix::process::{CommandExt, ExitStatusExt};
use std::path::{Path, PathBuf};
use std::process::{Command, ExitStatus, Stdio};
use std::sync::{mpsc, Arc, LazyLock};
use std::time::{Duration, Instant};

use block_engine::run::{Actor, Gate, Outcome, Run};
use block_engine::AuditRecord;
use parking_lot::Mutex;
use rules_engine::{ActionContext, ActionKind, ApprovalRequest, Decision, RulesEngine};
use tauri::Emitter;
use tervin_core::{RunId, ThreadId, Timestamp};
use tervin_work::{GateResult, Isolation, ProjectGate, Store as Board, Task, TaskGate, TaskId};

use crate::recorder::{audit_row, Recorder};
use crate::state::{AppState, HeldAnswer, Holds};

/// How long one check may run. A hung one would otherwise hold its Task's checks for ever.
const LIMIT: Duration = Duration::from_secs(30 * 60);

/// How much of what a check printed is kept, from its end, where the failure usually is.
const KEPT: usize = 8 * 1024;

/// How long to wait for the output of a check that has exited. Something it left running can
/// hold the pipe open for ever, and the exit code is the answer either way.
const DRAIN: Duration = Duration::from_secs(2);

/// The Tasks whose checks are running here, and whether to run them again once they end.
static RUNNING: LazyLock<Mutex<HashMap<TaskId, bool>>> = LazyLock::new(Mutex::default);

/// What a run reads and writes.
pub struct Host {
    pub board: Arc<Board>,
    pub recorder: Arc<Recorder>,
    pub rules: Arc<RulesEngine>,
    pub holds: Arc<Holds>,
    /// Called when the board or the pending approvals changed.
    pub changed: Box<dyn Fn() + Send>,
    /// Called with a request a person has to answer.
    pub asked: Box<dyn Fn(&ApprovalRequest) + Send>,
}

/// Whether this process is running a Task's checks.
pub fn is_running(id: &TaskId) -> bool {
    RUNNING.lock().contains_key(id)
}

/// Run a Task's checks to the first that does not pass.
///
/// A second call while one is running makes that one run again when it ends, so work that
/// finished in the middle of a run is still checked, and two presses are not two runs at once.
pub fn run(host: &Host, id: &TaskId) -> Result<(), String> {
    {
        let mut running = RUNNING.lock();
        if let Some(again) = running.get_mut(id) {
            *again = true;
            return Ok(());
        }
        running.insert(id.clone(), false);
    }
    let claim = Claim(id);
    let ended = loop {
        let ended = once(host, id);
        // Read and let go under one lock, so a call that arrives now either is seen here or
        // finds nothing running and starts its own.
        let mut running = RUNNING.lock();
        match running.get_mut(id) {
            Some(again) if *again && ended.is_ok() => *again = false,
            _ => {
                running.remove(id);
                std::mem::forget(claim);
                break ended;
            }
        }
    };
    (host.changed)();
    ended
}

/// Gives a Task's checks back if the run panics.
struct Claim<'a>(&'a TaskId);

impl Drop for Claim<'_> {
    fn drop(&mut self) {
        RUNNING.lock().remove(self.0);
    }
}

/// Start a Task's checks on a thread of their own.
pub fn start(state: &Arc<AppState>, app: &tauri::AppHandle, id: TaskId) {
    let emit = {
        let (app, id) = (app.clone(), id.clone());
        move |problem: Option<&str>| {
            let _ = app.emit(
                "board://checks",
                serde_json::json!({ "taskId": id.as_str(), "problem": problem }),
            );
        }
    };
    let store = state.store.clone();
    let host = Host {
        board: state.work.clone(),
        recorder: state.recorder.clone(),
        rules: state.rules.clone(),
        holds: state.holds.clone(),
        changed: Box::new({
            let emit = emit.clone();
            move || emit(None)
        }),
        asked: Box::new(move |request| {
            let prefs = crate::state::notification_prefs_in(&store);
            if crate::macos::notify::should_notify_approval(prefs) {
                let _ =
                    crate::macos::notify::post(&crate::macos::notify::approval::banner(request));
            }
        }),
    };
    std::thread::spawn(move || {
        if let Err(problem) = run(&host, &id) {
            emit(Some(&problem));
        }
    });
}

/// A Thread finished: check the Task it was working on, where there is one and its project
/// has checks.
pub fn thread_finished(state: &Arc<AppState>, app: &tauri::AppHandle, thread: &ThreadId) {
    let due = state.work.task_on_thread(thread).and_then(|task| {
        let Some(task) = task else { return Ok(None) };
        let gates = state.work.project_gates(&task.project_root)?;
        Ok((!gates.is_empty()).then_some(task.id))
    });
    match due {
        Ok(Some(id)) => start(state, app, id),
        Ok(None) => {}
        Err(e) => tracing::warn!("could not read a Task's checks: {e}"),
    }
}

/// The lock that keeps two Tervin processes from checking one Task at once. The system lets
/// it go when the process ends, however it ends.
fn lock(board: &Board, id: &TaskId) -> Result<Option<std::fs::File>, String> {
    let Some(path) = board.path() else {
        return Ok(None);
    };
    let dir = path.with_extension("checks");
    let open = || {
        std::fs::create_dir_all(&dir)?;
        std::fs::OpenOptions::new()
            .create(true)
            .truncate(false)
            .write(true)
            .open(dir.join(id.as_str()))
    };
    let file = open().map_err(|e| format!("The checks could not be started: {e}"))?;
    match file.try_lock() {
        Ok(()) => Ok(Some(file)),
        Err(std::fs::TryLockError::WouldBlock) => {
            Err("Another Tervin is running this Task's checks.".to_string())
        }
        Err(std::fs::TryLockError::Error(e)) => {
            Err(format!("The checks could not be started: {e}"))
        }
    }
}

fn once(host: &Host, id: &TaskId) -> Result<(), String> {
    let said = |e: tervin_work::WorkError| e.to_string();
    let Some(task) = host.board.task(id).map_err(said)? else {
        return Ok(());
    };
    let (Some(worktree), Some(thread)) = (&task.worktree, &task.thread_id) else {
        return Err(format!("{} has no work to check yet.", task.key));
    };
    let _held = lock(&host.board, id)?;
    let gates = host.board.project_gates(&task.project_root).map_err(said)?;
    host.board.clear_task_gates(id).map_err(said)?;
    (host.changed)();
    for (position, gate) in gates.into_iter().enumerate() {
        let (result, said_word, output) = check(host, &task, thread, Path::new(worktree), &gate);
        let outcome = TaskGate {
            position: position as i64,
            name: gate.name,
            command: gate.command,
            result,
            said: said_word,
            output,
            at: tervin_core::now(),
        };
        let recorded = host
            .board
            .record_task_gate(id, thread, &outcome)
            .map_err(said)?;
        (host.changed)();
        if !recorded || result != GateResult::Pass {
            break;
        }
    }
    Ok(())
}

/// Run one check, and say what came of it.
fn check(
    host: &Host,
    task: &Task,
    thread: &ThreadId,
    worktree: &Path,
    gate: &ProjectGate,
) -> (GateResult, String, String) {
    let unverified = |said: String| (GateResult::Unverified, said, String::new());
    if task.isolation != Isolation::Worktree {
        return unverified(
            "Not run. This Task's agent works in a container, and a check would run its code \
             on this Mac."
                .to_string(),
        );
    }
    let cwd = working_directory(worktree, Path::new(&task.project_root));
    if !cwd.is_dir() {
        return unverified(format!("Not run. {} is not there.", cwd.display()));
    }
    let started = tervin_core::now();
    let record = |outcome, exit_code, held| {
        let run = run_of(task, gate, &cwd, started, outcome, exit_code, held);
        if let Err(e) = host.recorder.rows().store.append_run(&run) {
            tracing::warn!("a check could not be recorded in the ledger: {e}");
        }
    };
    if let Err((held, why)) = allowed(host, task, gate, &cwd, thread) {
        record(Outcome::Refused, None, held);
        return unverified(format!("Not run. {why}"));
    }

    let (ended, output) = execute(&gate.command, &cwd, LIMIT);
    let (result, outcome, code, said) = match ended {
        Ok(status) => match (status.code(), status.signal()) {
            (Some(0), _) => (GateResult::Pass, Outcome::Ok, Some(0), "exit 0".to_string()),
            (Some(code), _) => {
                let gloss = match code {
                    127 => ", which a shell gives for a command it did not find",
                    _ => "",
                };
                let said = format!("exit {code}{gloss}");
                (GateResult::Fail, Outcome::Failed, Some(code), said)
            }
            (None, signal) => {
                let said = match signal {
                    Some(signal) => format!("ended by signal {signal}"),
                    None => "ended without an exit code".to_string(),
                };
                (GateResult::Unverified, Outcome::Interrupted, None, said)
            }
        },
        Err((outcome, why)) => (GateResult::Unverified, outcome, None, why),
    };
    record(outcome, code, Gate::EnforcedAllow);
    (result, said, output)
}

/// Ask Rules about a check, and a person where Rules says to. The error is what the Ledger
/// records as having held it, and why, in a sentence.
fn allowed(
    host: &Host,
    task: &Task,
    gate: &ProjectGate,
    cwd: &Path,
    thread: &ThreadId,
) -> Result<(), (Gate, String)> {
    let cwd = cwd.display().to_string();
    let ctx = ActionContext {
        // So the request is drawn as this Thread's, and its line cannot be edited into one
        // that would be approved and not run.
        thread_id: Some(thread.clone()),
        ..ActionContext::trigger(&format!("check {}", gate.name), cwd)
    }
    .standing_in(
        task.worktree.clone(),
        Some(task.project_root.clone()),
        std::env::var("HOME").ok().filter(|home| !home.is_empty()),
    );
    let decided = |verdict, why: String| AuditRecord {
        detail: Some(why),
        ..audit_row(
            Some(thread),
            "tervin",
            &gate.command,
            "decided",
            Some(verdict),
        )
    };
    let requested = audit_row(Some(thread), &ctx.actor, &gate.command, "requested", None);
    host.recorder.queue(move |rows| rows.audit(requested));
    let mut answer = None;
    // Before anything can answer it, or an answer could arrive to nobody.
    let held = |request: &mut ApprovalRequest| {
        answer = Some(host.holds.hold(request.id.clone(), None));
        let row = AuditRecord {
            risk: serde_json::to_string(&request.risk).ok(),
            ..decided("held", format!("Held for a person: {}", request.reason))
        };
        host.recorder.queue(move |rows| rows.audit(row));
    };
    // The line itself and not what the person's aliases would make of it: `/bin/sh` reads no
    // aliases, so what is classified has to be what will run.
    let decision = host.rules.evaluate_waiting(
        &gate.command,
        ActionKind::Command,
        None,
        &ctx,
        tervin_core::Answering::Policy,
        held,
    );
    match decision {
        Decision::Allow { reason, .. } => {
            let row = decided("allowed", reason);
            // Nothing runs on an approval Tervin has not tried to record.
            host.recorder.start(move |rows| rows.audit(row)).wait();
            Ok(())
        }
        Decision::Deny { reason, .. } => {
            let row = decided("denied", reason.clone());
            host.recorder.queue(move |rows| rows.audit(row));
            Err((
                Gate::EnforcedDeny,
                format!("Tervin Rules refused it: {reason}"),
            ))
        }
        Decision::RequireApproval { request } => {
            (host.asked)(&request);
            (host.changed)();
            match answer.and_then(|answer| answer.blocking_recv().ok()) {
                Some(HeldAnswer::Approved) => Ok(()),
                // Not "a person": a tool on the control socket may answer too.
                Some(HeldAnswer::Denied { reason }) => {
                    Err((Gate::EnforcedDeny, format!("It was refused: {reason}")))
                }
                None => Err((
                    Gate::EnforcedUnanswered,
                    "It needed a person's approval and nobody answered.".to_string(),
                )),
            }
        }
    }
}

/// The directory in a worktree that is the project, which is below it where the project is
/// below its repository.
fn working_directory(worktree: &Path, project: &Path) -> PathBuf {
    let below = git_service::GitService::new()
        .repo_root(project)
        .and_then(|repo| repo.canonicalize().ok())
        .and_then(|repo| project.strip_prefix(repo).ok().map(Path::to_path_buf))
        .filter(|below| !below.as_os_str().is_empty());
    match below {
        Some(below) => worktree.join(below),
        None => worktree.to_path_buf(),
    }
}

fn run_of(
    task: &Task,
    gate: &ProjectGate,
    cwd: &Path,
    started_at: Timestamp,
    outcome: Outcome,
    exit_code: Option<i32>,
    held: Gate,
) -> Run {
    Run {
        id: RunId::new(),
        parent_id: None,
        actor: Actor::Trigger {
            name: format!("check {}", gate.name),
        },
        intent: gate.command.clone(),
        cwd: cwd.display().to_string(),
        repo_root: Some(task.project_root.clone()),
        worktree: task.worktree.clone(),
        branch: task.branch.clone(),
        started_at,
        ended_at: tervin_core::now(),
        exit_code,
        outcome,
        gate: held,
        thread_id: task.thread_id.clone(),
        block_id: None,
        cost_json: None,
        task_id: Some(task.id.clone()),
        spec_hash: None,
    }
}

/// Run a line in `/bin/sh`, for at most `limit`. Answers how it ended, or why it did not, and
/// the end of what it printed.
fn execute(
    command: &str,
    cwd: &Path,
    limit: Duration,
) -> (Result<ExitStatus, (Outcome, String)>, String) {
    let mut child = Command::new("/bin/sh");
    child
        .arg("-c")
        .arg(command)
        .current_dir(cwd)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        // A group of its own, so stopping a check stops what it started.
        .process_group(0);
    if let Ok(path) = std::env::join_paths(tervin_core::binaries::search_dirs()) {
        child.env("PATH", path);
    }
    let mut child = match child.spawn() {
        Ok(child) => child,
        Err(e) => {
            let why = format!("It could not be started: {e}");
            return (Err((Outcome::Failed, why)), String::new());
        }
    };
    let tail = Arc::new(Mutex::new(VecDeque::new()));
    let (done, drained) = mpsc::channel();
    let pipes: [Option<Box<dyn Read + Send>>; 2] = [
        child.stdout.take().map(|pipe| Box::new(pipe) as _),
        child.stderr.take().map(|pipe| Box::new(pipe) as _),
    ];
    for pipe in pipes.into_iter().flatten() {
        let (tail, done) = (Arc::clone(&tail), done.clone());
        std::thread::spawn(move || {
            keep_the_end(pipe, &tail);
            let _ = done.send(());
        });
    }
    let deadline = Instant::now() + limit;
    let ended = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Ok(status),
            Ok(None) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(25)),
            other => {
                // SAFETY: the group is the child's own, and the child has not been waited on,
                // so its id cannot have been given to anything else.
                unsafe { libc::kill(-(child.id() as i32), libc::SIGKILL) };
                let _ = child.wait();
                let why = match other {
                    Err(e) => format!("It could not be waited on: {e}"),
                    _ => format!("stopped after {} minutes", limit.as_secs() / 60),
                };
                break Err((Outcome::Interrupted, why));
            }
        }
    };
    let until = Instant::now() + DRAIN;
    for _ in 0..2 {
        let _ = drained.recv_timeout(until.saturating_duration_since(Instant::now()));
    }
    let bytes: Vec<u8> = tail.lock().iter().copied().collect();
    let printed = block_engine::parse::strip_ansi(&String::from_utf8_lossy(&bytes));
    (ended, printed.trim().to_string())
}

/// Read to the end and keep only the last [`KEPT`] bytes, so a check that prints without
/// end neither fills memory nor blocks on a full pipe.
fn keep_the_end(mut pipe: impl Read, tail: &Mutex<VecDeque<u8>>) {
    let mut chunk = [0u8; 8192];
    while let Ok(read @ 1..) = pipe.read(&mut chunk) {
        let mut tail = tail.lock();
        tail.extend(&chunk[..read]);
        let over = tail.len().saturating_sub(KEPT);
        tail.drain(..over);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_check_past_its_time_is_stopped_with_what_it_started() {
        let dir = tempfile::tempdir().unwrap();
        let began = Instant::now();
        let (ended, output) = execute(
            "echo begun; (sleep 2; touch late) & sleep 60",
            dir.path(),
            Duration::from_millis(500),
        );
        assert!(matches!(ended, Err((Outcome::Interrupted, _))), "{ended:?}");
        assert_eq!(output, "begun");
        assert!(began.elapsed() < Duration::from_secs(30));
        std::thread::sleep(Duration::from_secs(3));
        assert!(!dir.path().join("late").exists());
    }

    #[test]
    fn a_check_that_leaves_something_running_still_ends_when_it_exits() {
        let dir = tempfile::tempdir().unwrap();
        let began = Instant::now();
        let (ended, _) = execute("sleep 20 & exit 3", dir.path(), LIMIT);
        assert_eq!(ended.unwrap().code(), Some(3));
        assert!(began.elapsed() < Duration::from_secs(15));
    }

    #[test]
    fn the_end_of_a_long_output_is_what_is_kept() {
        let dir = tempfile::tempdir().unwrap();
        let (_, output) = execute("yes filler | head -n 5000; echo last", dir.path(), LIMIT);
        assert!(output.len() <= KEPT);
        assert!(output.ends_with("last"));
    }
}
