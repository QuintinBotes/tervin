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

use std::collections::{hash_map::Entry, HashMap, VecDeque};
use std::io::Read;
use std::os::unix::process::{CommandExt, ExitStatusExt};
use std::path::{Path, PathBuf};
use std::process::{Command, ExitStatus, Stdio};
use std::sync::{mpsc, Arc, LazyLock};
use std::time::{Duration, Instant};

use block_engine::run::{Actor, Gate, Outcome, Run};
use block_engine::AuditRecord;
use parking_lot::Mutex;
use rules_engine::{
    ActionContext, ActionKind, ApprovalRequest, ApprovalScope, Decision, RulesEngine,
};
use tauri::Emitter;
use tervin_core::{RunId, ThreadId, Timestamp};
use tervin_work::{GateResult, Isolation, ProjectGate, Store as Board, Task, TaskGate, TaskId};
use tokio::sync::oneshot::error::TryRecvError;

use crate::recorder::{audit_row, Recorder};
use crate::state::{AppState, HeldAnswer, Holds};
use crate::warden::QueueStep;

/// How long one check may run. A hung one would otherwise hold its Task's checks for ever.
const LIMIT: Duration = Duration::from_secs(30 * 60);

/// How much of what a check printed is kept, from its end, where the failure usually is.
const KEPT: usize = 8 * 1024;

/// How long to wait for the output of a check that has exited. Something it left running can
/// hold the pipe open for ever, and the exit code is the answer either way.
const DRAIN: Duration = Duration::from_secs(2);

/// The Tasks whose checks are running here, and whether to run them again once they end.
static RUNNING: LazyLock<Mutex<HashMap<TaskId, bool>>> = LazyLock::new(Mutex::default);

/// How often a wait looks again: for a run to end, and at whether a held check is still wanted.
const LOOK: Duration = Duration::from_millis(200);

/// The process groups of the checks running here.
static GROUPS: Mutex<Vec<i32>> = Mutex::new(Vec::new());

fn kill_group(group: i32) {
    // SAFETY: called with `GROUPS` held, on a group that is in it. Its leader is a child
    // nothing has waited on yet, so the id cannot have been given to anything else.
    unsafe { libc::kill(-group, libc::SIGKILL) };
}

/// Stop every check running here, because Tervin is quitting. One left running would be
/// beside the next launch's run of the same checks, in the same directory.
pub fn stop_all() {
    for group in GROUPS.lock().iter() {
        kill_group(*group);
    }
}

/// What a run reads and writes.
pub struct Host {
    pub board: Arc<Board>,
    pub recorder: Arc<Recorder>,
    pub rules: Arc<RulesEngine>,
    pub holds: Arc<Holds>,
    /// `$WARDEN_CLI`, for the merge queue's Warden check.
    pub warden_cli: Option<std::ffi::OsString>,
    /// Called when the board or the pending approvals changed.
    pub changed: Box<dyn Fn() + Send>,
    /// Called with a request a person has to answer.
    pub asked: Box<dyn Fn(&ApprovalRequest) + Send>,
}

/// What the question before quitting calls each run of a Task's checks (#976).
pub fn running_names() -> Vec<String> {
    vec!["a Task's checks".to_string(); RUNNING.lock().len()]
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
    claimed(host, id, None, None).map(drop)
}

/// Run the checks of a Task this caller has put in [`RUNNING`], and answer with why they do not
/// pass, or `None` where every one did.
fn claimed(
    host: &Host,
    id: &TaskId,
    queued: Option<&Path>,
    warden: Option<&QueueStep>,
) -> Result<Option<String>, String> {
    let claim = Claim(id);
    let ended = loop {
        let ended = once(host, id, queued, warden);
        // Read and let go under one lock, so a call that arrives now either is seen here or
        // finds nothing running and starts its own.
        let mut running = RUNNING.lock();
        match running.get_mut(id) {
            Some(again) if *again => *again = false,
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

/// A run of this caller's own on the work as it is now, and why it does not pass. One already
/// going here began on what was there before, so it is let end first, and nothing it recorded is
/// read.
///
/// `queued` is the checkout a merge queue step holds for a Task whose work there is no Thread's.
/// `warden` is the check only the queue runs, after the project's own.
pub(crate) fn pass_now(
    host: &Host,
    id: &TaskId,
    queued: Option<&Path>,
    warden: Option<&QueueStep>,
) -> Result<(), String> {
    loop {
        if let Entry::Vacant(free) = RUNNING.lock().entry(id.clone()) {
            free.insert(false);
            break;
        }
        std::thread::sleep(LOOK);
    }
    claimed(host, id, queued, warden)?.map_or(Ok(()), Err)
}

/// Whether what the last run recorded still says every check passed: a check list that was
/// changed, or work given to the Thread since, forgets it.
pub(crate) fn still_passed(board: &Board, task: &Task) -> Result<bool, tervin_work::WorkError> {
    Ok(first_unpassed(board, task)?.is_none())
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
    let host = host(state, {
        let emit = emit.clone();
        move || emit(None)
    });
    std::thread::spawn(move || {
        if let Err(problem) = run(&host, &id) {
            emit(Some(&problem));
        }
    });
}

/// What a run in this window reads and writes, telling a person of a check that needs them.
pub(crate) fn host(state: &Arc<AppState>, changed: impl Fn() + Send + 'static) -> Host {
    let store = state.store.clone();
    Host {
        board: state.work.clone(),
        recorder: state.recorder.clone(),
        rules: state.rules.clone(),
        holds: state.holds.clone(),
        warden_cli: std::env::var_os("WARDEN_CLI"),
        changed: Box::new(changed),
        asked: Box::new({
            let (rules, holds) = (state.rules.clone(), state.holds.clone());
            move |request| {
                let prefs = crate::state::notification_prefs_in(&store);
                if crate::macos::notify::should_notify_approval(prefs) {
                    crate::notices::deliver(
                        crate::notices::Kind::Approval,
                        &prefs,
                        &crate::macos::notify::approval::banner(request),
                        &crate::past_notices::Source::request(request),
                    );
                }
                // A check's line is a shell command, so it is command text.
                let (rules, holds, id) = (rules.clone(), holds.clone(), request.id.clone());
                crate::connect::notify_while(
                    crate::connect::Event::Approval,
                    &crate::past_notices::Source::request(request),
                    crate::connect::Context {
                        thread_id: request.thread_id.as_ref().map(|t| t.as_str().to_string()),
                        deadline_kind: Some("waits for your answer".to_string()),
                        command: Some(request.action.clone()),
                        ..Default::default()
                    },
                    move || crate::state::banner_due(&rules, &holds, &id),
                );
            }
        }),
    }
}

/// A Thread finished: check the Task it was working on, where there is one and its project
/// has checks.
///
/// Returns at once: the Thread's events wait behind whatever calls this.
pub fn thread_finished(state: &Arc<AppState>, app: &tauri::AppHandle, thread: &ThreadId) {
    let (state, app, thread) = (Arc::clone(state), app.clone(), thread.clone());
    std::thread::spawn(move || {
        let due = state.work.task_on_thread(&thread).and_then(|task| {
            let Some(task) = task else { return Ok(None) };
            // A Grill changed nothing, and a check may write in its checkout (018 T008).
            // One that cannot be told is not checked either.
            match crate::grill::is_grill(&state.store, &task.id, &thread) {
                Ok(false) => {}
                Ok(true) => return Ok(None),
                Err(e) => {
                    tracing::warn!("no check was run for a Thread: {}", e.message);
                    return Ok(None);
                }
            }
            let gates = state.work.project_gates(&task.project_root)?;
            Ok((!gates.is_empty()).then_some(task.id))
        });
        match due {
            Ok(Some(id)) => start(&state, &app, id),
            Ok(None) => {}
            Err(e) => tracing::warn!("could not read a Task's checks: {e}"),
        }
    });
}

/// A person gave a Thread more to do, so what the checks said is about work it is changing.
pub fn thread_sent(state: &Arc<AppState>, thread: &ThreadId) {
    let (board, thread) = (Arc::clone(&state.work), thread.clone());
    std::thread::spawn(move || {
        let forgotten = board
            .task_on_thread(&thread)
            .and_then(|task| task.map_or(Ok(()), |task| board.clear_task_gates(&task.id)));
        if let Err(e) = forgotten {
            tracing::warn!("could not forget a Task's checks: {e}");
        }
    });
}

/// Answers an agent's host when it says a task is complete: refused while the Board Task its
/// Thread works on has a check that has not passed on the work as it is, so a gated Task is
/// not called done without the evidence (spec 029 US2).
pub struct Completion {
    pub board: Arc<Board>,
    pub recorder: Arc<Recorder>,
}

#[async_trait::async_trait]
impl agent_runtime::HostHooks for Completion {
    async fn task_completed(
        &self,
        thread: &ThreadId,
        subject: &str,
    ) -> Result<Option<String>, String> {
        // Off the hook server's workers: the board's lock can be held by a verdict's commit.
        let (board, of) = (Arc::clone(&self.board), thread.clone());
        let read = tokio::task::spawn_blocking(move || unpassed(&board, &of))
            .await
            .map_err(|e| e.to_string())
            .and_then(|read| read.map_err(|e| e.to_string()));
        let refused = read.map_err(|e| {
            format!(
                "Tervin could not read this Task's checks ({e}), so this completion was not \
                 checked."
            )
        })?;
        if let Some(reason) = &refused {
            let row = AuditRecord {
                detail: Some(reason.clone()),
                ..audit_row(
                    Some(thread),
                    "tervin",
                    &format!("complete: {subject}"),
                    "decided",
                    Some("denied"),
                )
            };
            self.recorder.queue(move |rows| rows.audit(row));
        }
        Ok(refused)
    }
}

/// Why the Task on `thread` is not done yet: the first of its project's checks that has not
/// passed on its last run, or `None` where it is off the board or its project has none.
fn unpassed(board: &Board, thread: &ThreadId) -> Result<Option<String>, tervin_work::WorkError> {
    let Some(task) = board.task_on_thread(thread)? else {
        return Ok(None);
    };
    Ok(first_unpassed(board, &task)?.map(|(gate, what)| {
        format!(
            "{what}, so the task cannot be marked complete yet. You can run `{}` to see what it \
             finds, but only Tervin's own run counts: it runs the checks when this turn \
             completes, so leave the task open.",
            gate.command
        )
    }))
}

/// The first of a project's checks that has not passed on a Task's last run, and what is known
/// of it.
fn first_unpassed(
    board: &Board,
    task: &Task,
) -> Result<Option<(ProjectGate, String)>, tervin_work::WorkError> {
    // The list first: changing it forgets the results in the same write, so results read after
    // it are never older than it.
    let gates = board.project_gates(&task.project_root)?;
    let ran = board.task_gates(&task.id)?;
    Ok(gates.into_iter().enumerate().find_map(|(position, gate)| {
        let last = ran.iter().find(|r| {
            r.position == position as i64 && r.name == gate.name && r.command == gate.command
        });
        let what = match last {
            Some(r) => unpassed_words(r)?,
            None => format!(
                "Tervin has no result for this Task's check \"{}\" on the work as it is now",
                gate.name
            ),
        };
        Some((gate, what))
    }))
}

/// What is known of a check that ran and did not pass.
fn unpassed_words(ran: &TaskGate) -> Option<String> {
    let (name, said) = (&ran.name, &ran.said);
    match ran.result {
        GateResult::Pass => None,
        GateResult::Fail => Some(format!(
            "This Task's check \"{name}\" did not pass when Tervin last ran it ({said})"
        )),
        _ => Some(format!(
            "Tervin could not verify this Task's check \"{name}\" ({said})"
        )),
    }
}

/// Let go in so many words: closing the file would leave it held by any process that is
/// being started at that moment and has not yet closed its copy.
pub(crate) struct Lock(std::fs::File);

impl Drop for Lock {
    fn drop(&mut self) {
        let _ = self.0.unlock();
    }
}

/// Who holds a lock beside the board file.
pub(crate) enum Held {
    /// This caller, until it lets go. A board in memory is one process's, and has no file.
    Here(Option<Lock>),
    Elsewhere,
}

/// Take the lock called `name` beside the board file, which keeps two Tervin processes off one
/// thing at once. The system lets it go when the process ends, however it ends.
pub(crate) fn hold(board: &Board, name: &str) -> std::io::Result<Held> {
    let Some(path) = board.path() else {
        return Ok(Held::Here(None));
    };
    let dir = path.with_extension("checks");
    std::fs::create_dir_all(&dir)?;
    let file = std::fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(dir.join(name))?;
    match file.try_lock() {
        Ok(()) => Ok(Held::Here(Some(Lock(file)))),
        Err(std::fs::TryLockError::WouldBlock) => Ok(Held::Elsewhere),
        Err(std::fs::TryLockError::Error(e)) => Err(e),
    }
}

/// One Task's checks, for this process alone.
fn lock(board: &Board, id: &TaskId) -> Result<Option<Lock>, String> {
    match hold(board, id.as_str()) {
        Ok(Held::Here(lock)) => Ok(lock),
        Ok(Held::Elsewhere) => Err("Another Tervin is running this Task's checks.".to_string()),
        Err(e) => Err(format!("The checks could not be started: {e}")),
    }
}

/// What is checked, and the Thread whose work it is, or `None` where the merge queue holds it.
#[derive(Clone, Copy)]
struct Work<'a> {
    worktree: &'a Path,
    thread: Option<&'a ThreadId>,
}

/// One run, and why it did not pass, from what this run saw and nothing another recorded.
fn once(
    host: &Host,
    id: &TaskId,
    queued: Option<&Path>,
    warden: Option<&QueueStep>,
) -> Result<Option<String>, String> {
    let said = |e: tervin_work::WorkError| e.to_string();
    let Some(task) = host.board.task(id).map_err(said)? else {
        return Ok(None);
    };
    let work = match (queued, &task.worktree, &task.thread_id) {
        (Some(worktree), _, _) => Work {
            worktree,
            thread: None,
        },
        (None, Some(worktree), Some(thread)) => Work {
            worktree: Path::new(worktree),
            thread: Some(thread),
        },
        _ => return Err(format!("{} has no work to check yet.", task.key)),
    };
    if !still_on(host, &task, work) {
        return Err(format!("{} has no work to check.", task.key));
    }
    let _held = lock(&host.board, id)?;
    let gates = host.board.project_gates(&task.project_root).map_err(said)?;
    let run = tervin_work::mint_id("checks");
    host.board.begin_task_gates(id, &run).map_err(said)?;
    (host.changed)();
    let own = gates.len();
    let last = warden.map(QueueStep::check);
    for (position, gate) in gates.into_iter().chain(last).enumerate() {
        let ran = match warden.filter(|_| position == own) {
            Some(step) => step.run(work.worktree, || {
                check(host, &task, work, &gate, QueueStep::LIMIT)
            }),
            None => check(host, &task, work, &gate, LIMIT),
        };
        let Some((result, said_word, output)) = ran else {
            return Ok(Some("Its work was given back while its checks ran".into()));
        };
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
            .record_task_gate(id, &run, &outcome)
            .map_err(said)?;
        (host.changed)();
        if !recorded {
            return Ok(Some("Its checks were changed while they ran".into()));
        }
        if let Some(what) = unpassed_words(&outcome) {
            return Ok(Some(what));
        }
    }
    Ok(None)
}

/// Whether a Task is still in progress or in review with the Thread whose work this is, or where
/// it is no Thread's, still approved and in the merge queue with all of its set: any other answer
/// takes its row out.
fn still_on(host: &Host, task: &Task, work: Work<'_>) -> bool {
    let Some(thread) = work.thread else {
        let queue = host.board.merge_queue(&task.project_root);
        return matches!(queue, Ok(rows) if rows.iter().any(|row| row.task_id == task.id && !row.waits));
    };
    let on = host.board.task_on_thread(thread);
    matches!(on, Ok(Some(on)) if on.id == task.id)
}

/// Run one check, and say what came of it, or `None` where its work has gone meanwhile and
/// nothing was run.
fn check(
    host: &Host,
    task: &Task,
    work: Work<'_>,
    gate: &ProjectGate,
    limit: Duration,
) -> Option<(GateResult, String, String)> {
    let unverified = |said: String| Some((GateResult::Unverified, said, String::new()));
    if task.isolation != Isolation::Worktree {
        return unverified(
            "Not run. This Task's agent works in a container, and a check would run its code \
             on this Mac."
                .to_string(),
        );
    }
    let project = Path::new(&task.project_root);
    let (cwd, repo) = match working_directory(work.worktree, project) {
        Ok(place) => place,
        Err(why) => return unverified(format!("Not run. {why}")),
    };
    let record = |started, outcome, exit_code, held| {
        let run = run_of(task, work, gate, &cwd, started, outcome, exit_code, held);
        if let Err(e) = host.recorder.rows().store.append_run(&run) {
            tracing::warn!("a check could not be recorded in the ledger: {e}");
        }
    };
    if let Err((held, why)) = allowed(host, task, gate, &cwd, &repo, work) {
        record(tervin_core::now(), Outcome::Refused, None, held);
        if let Some(event) = crate::connect::gate_event(&held) {
            crate::connect::notify(
                event,
                &crate::past_notices::Source {
                    dir: Some(task.project_root.clone()),
                    thread: work.thread.cloned(),
                    ..Default::default()
                },
                crate::connect::Context {
                    thread_id: work.thread.map(|thread| thread.as_str().to_string()),
                    command: Some(gate.command.clone()),
                    ..Default::default()
                },
            );
        }
        return unverified(format!("Not run. {why}"));
    }
    // Asking a person can take hours, and the answer was about the work as it was then.
    if !still_on(host, task, work) {
        return None;
    }
    match working_directory(work.worktree, project) {
        Ok(now) if now == (cwd.clone(), repo) => {}
        Ok(_) => {
            return unverified(format!(
                "Not run. {} changed while it waited.",
                cwd.display()
            ))
        }
        Err(why) => return unverified(format!("Not run. {why}")),
    }

    let started = tervin_core::now();
    let (ended, output) = execute(&gate.command, &cwd, limit);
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
    record(started, outcome, code, Gate::EnforcedAllow);
    Some((result, said, output))
}

/// Ask Rules about a check, and a person where Rules says to. The error is what the Ledger
/// records as having held it, and why, in a sentence.
fn allowed(
    host: &Host,
    task: &Task,
    gate: &ProjectGate,
    cwd: &Path,
    repo: &Path,
    work: Work<'_>,
) -> Result<(), (Gate, String)> {
    let thread = work.thread;
    let cwd = cwd.display().to_string();
    let mut ctx = ActionContext {
        // So the request is drawn as this Thread's, and its line cannot be edited into one
        // that would be approved and not run.
        thread_id: thread.cloned(),
        ..ActionContext::trigger(&format!("check {}", gate.name), cwd)
    }
    .standing_in(
        Some(work.worktree.display().to_string()),
        Some(task.project_root.clone()),
        std::env::var("HOME").ok().filter(|home| !home.is_empty()),
    );
    // The worktree is the repository's work, whose rules it meets as a Thread's command there
    // does (`AppState::ground_for`), the merge queue's with no Thread included (#919).
    ctx.ground.repository = Some(repo.display().to_string());
    crate::project_rules::meet(&host.rules, &host.recorder, &ctx.ground);
    let decided = |verdict, why: String| AuditRecord {
        detail: Some(why),
        ..audit_row(thread, "tervin", &gate.command, "decided", Some(verdict))
    };
    let requested = audit_row(thread, &ctx.actor, &gate.command, "requested", None);
    host.recorder.queue(move |rows| rows.audit(requested));
    let mut answer: Option<tokio::sync::oneshot::Receiver<HeldAnswer>> = None;
    // Before anything can answer it, or an answer could arrive to nobody.
    let held = |request: &mut ApprovalRequest| {
        if thread.is_none() {
            // Nothing else keeps its line from being edited into one that is approved and not run.
            request.once_only = true;
            request.available_scopes = vec![ApprovalScope::Once];
        }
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
            // Nothing runs on an allow Tervin could not record (#587), nor on one whose
            // recording panicked (#502).
            host.recorder
                .start(move |rows| rows.record(row).map(drop))
                .wait()
                .unwrap_or_else(|| Err("its recording panicked".to_string()))
                .map_err(|why| {
                    (
                        Gate::EnforcedDeny,
                        format!("{} ({why})", crate::recorder::NOT_RECORDED),
                    )
                })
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
            let heard = answer.and_then(|mut answer| loop {
                match answer.try_recv() {
                    Ok(answer) => break Some(answer),
                    Err(TryRecvError::Closed) => break None,
                    Err(TryRecvError::Empty) => {}
                }
                // Nobody is asked about a Task that was sent back or rejected meanwhile. An
                // answer that came first is in the receiver, and is read above.
                if !still_on(host, task, work) && host.holds.stop_waiting(&request.id) {
                    host.rules.withdraw(&request.id);
                    crate::state::withdraw_banner(
                        &host.recorder,
                        &request.id,
                        crate::macos::notify::withdraw,
                    );
                    (host.changed)();
                    break None;
                }
                std::thread::sleep(LOOK);
            });
            match heard {
                Some(HeldAnswer::Approved) => Ok(()),
                // Not "a person": a tool on the control socket may answer too.
                Some(HeldAnswer::Denied { reason } | HeldAnswer::Refused { reason, .. }) => {
                    Err((Gate::EnforcedDeny, format!("It was refused: {reason}")))
                }
                // Only a request a token limit held is asked again, and a check's is a trigger's,
                // which no Task's limit holds.
                Some(HeldAnswer::AskAgain) | None => Err((
                    Gate::EnforcedUnanswered,
                    "It needed a person's approval and nobody answered.".to_string(),
                )),
            }
        }
    }
}

/// The directory in a worktree that is the project, which is below it where the project is
/// below its repository, and that repository. Its links are resolved, and one that leads out of
/// the worktree is refused: an agent could have put it there, and a check is for this Task's work.
///
/// One answer for where a line runs and for whose rules it meets, so where the repository is not
/// found neither is guessed (#922).
fn working_directory(worktree: &Path, project: &Path) -> Result<(PathBuf, PathBuf), String> {
    let lost = || {
        format!(
            "Git did not find the repository {} is in, so Tervin cannot tell which rules hold \
             there.",
            project.display()
        )
    };
    let repo = git_service::GitService::new()
        .repo_root(project)
        .and_then(|repo| repo.canonicalize().ok())
        .ok_or_else(lost)?;
    // As it was recorded first: a link put where the project was does not move its checks. Resolved
    // for one that was opened through a link.
    let below = match project.strip_prefix(&repo) {
        Ok(below) => below.to_path_buf(),
        Err(_) => project
            .canonicalize()
            .ok()
            .and_then(|real| real.strip_prefix(&repo).ok().map(Path::to_path_buf))
            .ok_or_else(lost)?,
    };
    let at = match below.as_os_str().is_empty() {
        true => worktree.to_path_buf(),
        false => worktree.join(&below),
    };
    let gone = |_| format!("{} is not there.", at.display());
    let (top, resolved) = (
        worktree.canonicalize().map_err(gone)?,
        at.canonicalize().map_err(gone)?,
    );
    if !resolved.starts_with(&top) {
        return Err(format!(
            "{} leads out of this Task's worktree.",
            at.display()
        ));
    }
    // Elsewhere inside it, the rules of the project would not speak for the check (#919).
    if at.strip_prefix(worktree).map(|below| top.join(below)) != Ok(resolved.clone()) {
        return Err(format!(
            "{} is a link to another directory of this Task's worktree.",
            at.display()
        ));
    }
    match resolved.is_dir() {
        true => Ok((resolved, repo)),
        false => Err(format!("{} is not a directory.", at.display())),
    }
}

#[expect(clippy::too_many_arguments, reason = "a Ledger row's own parts")]
fn run_of(
    task: &Task,
    work: Work<'_>,
    gate: &ProjectGate,
    cwd: &Path,
    started_at: Timestamp,
    outcome: Outcome,
    exit_code: Option<i32>,
    held: Gate,
) -> Run {
    let git = git_service::GitService::new();
    Run {
        id: RunId::new(),
        parent_id: None,
        actor: Actor::Trigger {
            name: format!("check {}", gate.name),
        },
        intent: gate.command.clone(),
        cwd: cwd.display().to_string(),
        repo_root: git
            .repo_root(Path::new(&task.project_root))
            .map(|repo| repo.display().to_string()),
        worktree: Some(work.worktree.display().to_string()),
        // The branch that is there, since an agent may have left the one it was given.
        branch: git.status(cwd).ok().and_then(|status| status.branch),
        started_at,
        ended_at: tervin_core::now(),
        exit_code,
        outcome,
        gate: held,
        thread_id: work.thread.cloned(),
        block_id: None,
        cost_json: None,
        task_id: Some(task.id.clone()),
        spec_hash: None,
        role_id: None,
        role_name: None,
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
    // Absolute ones only: a relative entry is a directory of the checkout's own here.
    let dirs = tervin_core::binaries::search_dirs();
    if let Ok(path) = std::env::join_paths(dirs.iter().filter(|dir| dir.is_absolute())) {
        child.env("PATH", path);
    }
    let mut groups = GROUPS.lock();
    let mut child = match child.spawn() {
        Ok(child) => child,
        Err(e) => {
            let why = format!("It could not be started: {e}");
            return (Err((Outcome::Failed, why)), String::new());
        }
    };
    let group = child.id() as i32;
    groups.push(group);
    drop(groups);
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
        // Under one lock with the list, so a group on it is never one already reaped.
        let mut groups = GROUPS.lock();
        let seen = child.try_wait();
        let late = matches!(seen, Ok(None)) && Instant::now() >= deadline;
        if late {
            kill_group(group);
            // Itself too, in case it left the group it was started in.
            let _ = child.kill();
            let _ = child.wait();
        }
        if late || !matches!(seen, Ok(None)) {
            groups.retain(|held| *held != group);
        }
        drop(groups);
        match seen {
            Ok(Some(status)) => break Ok(status),
            Ok(None) if !late => std::thread::sleep(Duration::from_millis(25)),
            Ok(None) => {
                let why = format!("stopped after {} minutes", limit.as_secs() / 60);
                break Err((Outcome::Interrupted, why));
            }
            Err(e) => {
                let why = format!("It could not be waited on: {e}");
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
    fn a_project_below_its_repository_is_checked_there_and_nowhere_outside() {
        let dir = tempfile::tempdir().unwrap();
        let top = dir.path().canonicalize().unwrap();
        let (repo, worktree) = (top.join("repo"), top.join("worktree"));
        let project = repo.join("ui");
        std::fs::create_dir_all(&project).unwrap();
        std::fs::create_dir_all(worktree.join("ui")).unwrap();
        let made = Command::new("git").arg("init").arg(&repo).output().unwrap();
        assert!(made.status.success(), "{made:?}");
        assert_eq!(
            working_directory(&worktree, &project),
            Ok((worktree.join("ui"), repo.clone()))
        );
        std::fs::remove_dir(worktree.join("ui")).unwrap();
        let gone = working_directory(&worktree, &project).unwrap_err();
        assert!(gone.ends_with("is not there."), "{gone}");
        std::os::unix::fs::symlink(&project, worktree.join("ui")).unwrap();
        let out = working_directory(&worktree, &project).unwrap_err();
        assert!(out.contains("leads out"), "{out}");
        // Nor to a directory inside it, whose rules are not the project's (#919).
        std::fs::remove_file(worktree.join("ui")).unwrap();
        std::fs::create_dir(worktree.join("other")).unwrap();
        std::os::unix::fs::symlink("other", worktree.join("ui")).unwrap();
        let aside = working_directory(&worktree, &project).unwrap_err();
        assert!(aside.contains("is a link"), "{aside}");
        // Nor is it another project's once a link stands where this one was (#922).
        std::fs::remove_file(worktree.join("ui")).unwrap();
        std::fs::create_dir(worktree.join("ui")).unwrap();
        std::fs::create_dir(repo.join("other")).unwrap();
        std::fs::remove_dir(&project).unwrap();
        std::os::unix::fs::symlink("other", &project).unwrap();
        let (cwd, _) = working_directory(&worktree, &project).unwrap();
        assert_eq!(cwd, worktree.join("ui"));
        // One opened through a link outside its repository is where that link leads.
        let opened = repo.with_file_name("opened");
        std::os::unix::fs::symlink(repo.join("other"), &opened).unwrap();
        let (cwd, _) = working_directory(&worktree, &opened).unwrap();
        assert_eq!(cwd, worktree.join("other"));
    }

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
