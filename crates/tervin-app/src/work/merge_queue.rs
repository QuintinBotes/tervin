//! The merge queue (spec 013 US2): approved Tasks merge one at a time, each put on top of the
//! one before it, with the project's checks run again on what will really land.
//!
//! An Approve merges at once, as it always did, where nothing is ahead of it and its branch
//! already holds the target's newest commit. Any other Approve is a row in the queue and records
//! no verdict: the Task stays in Review with its gate open until its squash lands, so nothing
//! that moves a card can finish it first.
//!
//! **One step at a time per repository**, held by a file lock the system lets go when a process
//! ends. `VerdictHost::serial` is held for the git writes and not while the checks run, so a
//! person can answer about another Task, or send this one back, meanwhile.
//!
//! **What lands is the commit that was checked.** A step rebases the branch, makes it one commit
//! on the branch itself, runs the checks on that commit in the Task's worktree, and then moves the
//! target to it by a fast-forward or not at all. The row holds that commit before the checks start,
//! so a merge is known to have landed by the target holding it, and by nothing else.
//!
//! Tasks a person chose to merge together are [`set`]'s: they take one turn, once each is approved.
//!
//! [`merge_queue_list`] and [`merge_queue_next`] take nothing: which worktree is written is the
//! first row's Task's own.

pub mod set;

use super::{
    arena, cleanup_approved, destination, forget_removed_checkout, hold_task, hook_changed,
    lands_where_shown, live_thread, project_key, session_can_continue, still_shown, task_checkout,
    task_row, unknot_stands, verdict_host, GateReview, Shown, VerdictHost, VerdictMerge,
};
use crate::circuit_breaker::{self, Breaker, Reading};
use crate::commands::{blocking, CommandError, Result};
use crate::gates::{self, Held, Lock};
use crate::orbit;
use crate::review_voice_run;
use crate::state::AppState;
use crate::warden::QueueStep;
use block_engine::run::{Actor, Gate, Outcome, Run};
use git_service::{GitService, RebaseStep, RebaseVerb, SquashMessage};
use serde::Serialize;
use sha2::Digest;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock};
use tauri::{Emitter, State};
use tervin_core::{RunId, TaskId, Timestamp};
use tervin_work::{
    mint_id, Approval, MergeState, PullRequestState, QueuedMerge, Store as Board, Task, TaskGate,
    TaskStatus, WorkError,
};

/// Sent when a step begins, moves on or ends, with what came of it in `said`.
const EVENT: &str = "board://merge";

/// circuit-breaker's `cb`, or why there is none to ask.
pub type FindBreaker = Arc<dyn Fn() -> std::result::Result<Breaker, String> + Send + Sync>;

/// What the tools said of the branch a step is merging, where they did not stop it, and when that
/// step started: an answer is about the tree one step found and is no other step's.
#[derive(Clone)]
struct Said {
    started: Timestamp,
    breaker: Option<String>,
    voice: Option<String>,
}

/// shortcut: kept in this process, so a restart or another Tervin does not show it; keep it on the
/// queue's row when somebody needs it after the step.
static SAID: LazyLock<parking_lot::Mutex<HashMap<TaskId, Said>>> = LazyLock::new(Default::default);

/// Keep one tool's words beside the others of the step that started at `started`.
fn said(task: &TaskId, started: Timestamp, put: impl FnOnce(&mut Said)) {
    put(SAID.lock().entry(task.clone()).or_insert(Said {
        started,
        breaker: None,
        voice: None,
    }));
}

fn board_error(e: WorkError) -> CommandError {
    CommandError::new("merge_queue", e)
}

/// One name for a repository, whichever of its worktrees is the project.
fn repo_id(git: &GitService, repo: &Path) -> String {
    let shared = git.common_dir(repo).unwrap_or_else(|| repo.to_path_buf());
    sha2::Sha256::digest(shared.to_string_lossy().as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// The one lock every merge into `repo` holds.
fn hold(board: &Board, git: &GitService, repo: &Path) -> Result<Held> {
    gates::hold(board, &format!("merge-{}", repo_id(git, repo)))
        .map_err(|e| CommandError::new("merge_queue", format!("The merge could not start: {e}")))
}

fn busy() -> CommandError {
    CommandError::new(
        "merge_queue",
        "Another merge into this repository is running. Approve again when it has ended.",
    )
}

/// The runtime an Approve of Orbit's candidate is queued under (018 T029). An agent profile can
/// have this name too, so a row is Orbit's only where there is also a checkout of a candidate.
pub(super) const ORBIT: &str = "orbit";

/// A queued Task as a step reads it: its own checkout, or the one its Approve cut for Orbit's
/// candidate, whatever an earlier attempt left on the Task.
struct Placed {
    task: Task,
    /// The candidate that was approved.
    candidate: Option<String>,
}

fn placed(
    git: &GitService,
    orbit_dir: &Path,
    repo: &Path,
    row: &QueuedMerge,
    task: &Task,
) -> Stepped<Placed> {
    let mut placed = Placed {
        task: task.clone(),
        candidate: None,
    };
    if row.runtime == ORBIT {
        let found = orbit::merge_checkout(git, orbit_dir, repo, &task.id);
        // One with no record is not an approval's: what an agent called `orbit` made is its own.
        let found = found.map_err(|e| stop(e.message))?;
        if let Some((at, made)) = found.and_then(|at| at.made.clone().map(|made| (at, made))) {
            placed.task.worktree = Some(at.path.display().to_string());
            // Another branch checked out there is not what was approved, and is not Tervin's.
            placed.task.branch = at.branch.filter(|branch| *branch == made.branch);
            // An earlier attempt's Thread did none of this work.
            placed.task.thread_id = None;
            placed.candidate = Some(at.candidate);
        }
    }
    Ok(placed)
}

/// `task`'s row, for [`release`] after a verdict that takes it out.
pub(super) fn row_of(board: &Board, task: &Task) -> Result<Option<QueuedMerge>> {
    let rows = board.merge_queue(&task.project_root).map_err(board_error)?;
    Ok(rows.into_iter().find(|row| row.task_id == task.id))
}

/// Remove the checkout an Approve cut for Orbit's candidate, and its branch, once nothing is to be
/// merged from it. Kept, with why, where it holds what neither Orbit nor the queue made: a conflict
/// a person settled is theirs. `row` is the Task's as the verdict that took it out found it.
pub(super) fn release(
    git: &GitService,
    orbit_dir: &Path,
    records: &Path,
    root: &Path,
    task: &TaskId,
    row: Option<&QueuedMerge>,
) -> std::result::Result<(), String> {
    // A step may be in it, and the step looks whether its row is still there as it ends.
    if row.is_some_and(|row| row.state == MergeState::Merging) {
        return Ok(());
    }
    let Some(repo) = git.repo_root(root) else {
        return Ok(());
    };
    match orbit::merge_checkout(git, orbit_dir, &repo, task).map_err(|e| e.message)? {
        Some(at) => remove_merge_checkout(git, &repo, records, at),
        None => Ok(()),
    }
}

fn remove_merge_checkout(
    git: &GitService,
    repo: &Path,
    records: &Path,
    at: orbit::MergeCheckout,
) -> std::result::Result<(), String> {
    let Some((branch, head)) = at.ours() else {
        return Err(format!(
            "{} was cut to merge Orbit's candidate and holds work or a branch that Tervin has no record of making, so it is kept. Remove it with git worktree remove when it is not needed.",
            at.path.display()
        ));
    };
    let merge = VerdictMerge {
        repo: repo.to_path_buf(),
        path: Some(at.path.clone()),
        branch: branch.to_string(),
        source_tip: head.to_string(),
    };
    cleanup_approved(git, &merge, records)?;
    orbit::forget_made(&at.path);
    Ok(())
}

/// Whether the commit a step made for `row` is on the target already.
fn landed(git: &GitService, repo: &Path, row: &QueuedMerge) -> bool {
    let target = format!("refs/heads/{}", row.target);
    row.landing
        .as_ref()
        .is_some_and(|commit| git.contains(repo, &target, commit))
}

/// Refuse any verdict on a Task git has already merged and the board has not recorded: each
/// would drop the row that says so, and Send back would return work that is on the target.
pub(super) fn refuse_landed(
    board: &Board,
    git: &GitService,
    root: &Path,
    task: &Task,
) -> Result<()> {
    let rows = board.merge_queue(&project_key(root)).map_err(board_error)?;
    let row = rows.iter().find(|row| row.task_id == task.id);
    if let (Some(row), Some(repo)) = (row, git.repo_root(root)) {
        if landed(git, &repo, row) {
            return Err(CommandError::new(
                "merge_queue",
                format!(
                    "{} is merged into {} already, and Tervin ended before it could record that. Press Merge next, which records it.",
                    task.key, row.target
                ),
            ));
        }
    }
    Ok(())
}

/// What an Approve does with a Task's own branch.
pub(super) enum Admitted {
    /// Squash it now, while the target is still at `target`. `None` where there is no branch.
    Now {
        target: Option<String>,
        held: Option<Lock>,
    },
    Queued,
}

/// Cut the checkout Orbit's candidate waits in. One there already is replaced, so an approval given
/// again is of the candidate Review shows and never of what an earlier attempt made of it, which
/// can hold a target's commits that nobody was shown.
fn queue_candidate(
    board: &Board,
    git: &GitService,
    orbit_dir: &Path,
    records: &Path,
    repo: &Path,
    task: &Task,
    cut: &orbit::Cut,
) -> Result<()> {
    if let Some(at) = orbit::merge_checkout(git, orbit_dir, repo, &task.id)? {
        // First, so an end in between leaves no approval beside a candidate it was not of.
        if at.candidate != cut.candidate && at.ours().is_some() {
            board.withdraw_merge(&task.id).map_err(board_error)?;
        }
        remove_merge_checkout(git, repo, records, at).map_err(|e| {
            CommandError::new(
                "verdict_checkout",
                format!("{e} Nothing was approved. Where it holds a conflict you settled, press Merge next, which goes on from it or says why it cannot."),
            )
        })?;
    }
    orbit::add_merge_checkout(git, orbit_dir, repo, &task.id, cut)
}

/// Merge at once, or queue. The caller holds `VerdictHost::serial` and stopped the Thread.
pub(super) async fn admit(
    host: &VerdictHost<'_>,
    task: &Task,
    note: Option<&str>,
    runtime: &str,
    cut: Option<&orbit::Cut>,
    shown: Option<&Shown>,
) -> Result<Admitted> {
    let (cut, orbit_dir) = (cut.cloned(), host.orbit.clone());
    let records = host.containers.dir.clone();
    let (board, git, root, task) = (
        host.board.clone(),
        host.git.clone(),
        host.root.clone(),
        task.clone(),
    );
    let (note, runtime, shown) = (note.map(str::to_owned), runtime.to_owned(), shown.cloned());
    blocking(move || {
        let in_set = || {
            let sets = board.merge_sets(&task.project_root).map_err(board_error)?;
            let mut tasks = sets.iter().flat_map(|set| &set.tasks);
            Ok::<_, CommandError>(tasks.any(|(of, _)| *of == task.id))
        };
        let now = |target, held| match in_set()? {
            true => Err(CommandError::new(
                "verdict_checkout",
                format!("{} is in a set that merges together, and it has no branch here to wait with. Take the set apart under Merge queue to approve it on its own.", task.key),
            )),
            false => Ok(Admitted::Now { target, held }),
        };
        if cut.is_some() && in_set()? {
            return now(None, None);
        }
        // Neither case has a branch to queue, and the squash says what is wrong with each.
        let Some(repo) = git.repo_root(&root) else {
            return now(None, None);
        };
        let waiting = orbit::merge_checkout(&git, &orbit_dir, &repo, &task.id)?;
        let path = match (&cut, &task.worktree, &task.branch) {
            (Some(_), ..) => waiting.as_ref().map(|at| at.path.display().to_string()),
            (None, Some(path), Some(_)) => Some(path.clone()),
            (None, ..) => return now(None, None),
        };
        let rows = board
            .merge_queue(&project_key(&root))
            .map_err(board_error)?;
        let own = rows.iter().find(|row| row.task_id == task.id);
        let first = rows
            .first()
            .is_none_or(|row| row.task_id == task.id || row.waits);
        if let Some(operation) = own.and_then(|_| {
            git.status(Path::new(path.as_ref()?))
                .ok()?
                .operation_in_progress
        }) {
            return Err(CommandError::new(
                "verdict_checkout",
                format!("{operation} in this Task's checkout. Finish it under Conflicts, or with git in {}, first.", path.as_deref().unwrap_or_default()),
            ));
        }
        let (tip, base) = match (&cut, &path, &task.branch) {
            (Some(cut), ..) => (cut.candidate.clone(), cut.base.clone()),
            (None, Some(_), Some(_)) => {
                still_shown(&git, &repo, &task, shown.as_ref())?;
                // The commit that was shown and not another reading of the branch.
                match &shown {
                    Some(Shown::Checkout { head, base, .. }) => (head.clone(), base.clone()),
                    _ => return now(None, None),
                }
            }
            _ => return now(None, None),
        };
        let Some(target) = git.head_commit(&repo) else {
            return now(None, None);
        };
        let held = hold(&board, &git, &repo)?;
        // Its checkout may be the one that merge is in.
        if cut.is_some() && own.is_some() && matches!(held, Held::Elsewhere) {
            return Err(busy());
        }
        // Read under the lock a set is made under, so none is made of it before it has merged.
        if first && !in_set()? {
            let up_to_date = git.contains(&repo, &tip, &target);
            let waiting = cut.as_ref().and(waiting.as_ref());
            match held {
                // One in a checkout already is a row's, and goes on from there.
                Held::Here(held) if up_to_date && waiting.is_none() => {
                    return now(Some(target), held)
                }
                Held::Elsewhere if own.is_none() => return Err(busy()),
                _ => {}
            }
        }
        let into = destination(&git, &repo).or_else(|e| {
            // Behind others the checkout may be busy now and ready when its turn comes, but
            // which branch it is on has to be known to be approved.
            git.status(&repo)
                .ok()
                .filter(|s| !first && !s.detached)
                .and_then(|s| s.branch)
                .ok_or(e)
        })?;
        lands_where_shown(&into, cut.as_ref(), shown.as_ref())?;
        match (&cut, waiting) {
            (Some(cut), _) => {
                queue_candidate(&board, &git, &orbit_dir, &records, &repo, &task, cut)?
            }
            // Left by an earlier attempt that was Orbit's, and what is approved now is not in it.
            (None, Some(at)) => {
                let path = at.path.clone();
                if let Err(e) = remove_merge_checkout(&git, &repo, &records, at) {
                    tracing::warn!("{e}");
                }
                orbit::forget_made(&path);
            }
            (None, None) => {}
        }
        board
            .queue_merge(
                &task,
                &Approval {
                    note: note.as_deref(),
                    runtime: &runtime,
                    target: &into,
                    tip: &tip,
                    base: &base,
                },
                matches!(held, Held::Here(_)),
                tervin_core::now(),
            )
            .map_err(board_error)?;
        Ok(Admitted::Queued)
    })
    .await
}

/// Why a step stopped.
struct Stopped {
    why: String,
    /// The commit the step's own rebase was replaying onto when it left a conflict in the Task's
    /// worktree for a person, and how many commits it was replaying.
    settling: Option<(String, usize)>,
    /// Git has the merge, and what stopped is the board's record of it.
    landed: bool,
}

impl<T: Into<String>> From<T> for Stopped {
    fn from(why: T) -> Self {
        Self {
            why: why.into(),
            settling: None,
            landed: false,
        }
    }
}

type Stepped<T> = std::result::Result<T, Stopped>;

fn stop(e: impl std::fmt::Display) -> Stopped {
    e.to_string().into()
}

/// What a step ended with.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Ended {
    pub key: String,
    pub merged: bool,
    /// In a sentence that names the Task.
    pub said: String,
}

/// A row that is ready to be squashed.
struct Ready {
    merge: VerdictMerge,
    /// The one commit that is checked and lands.
    commit: String,
    target: String,
    onto: String,
    /// The branch as it was before it was made one commit, which is where a step that does not
    /// land puts it back.
    tip: String,
    /// Orbit's, where that is what was approved.
    candidate: Option<String>,
    /// Its commit is already on the target, from a step that ended before it could say so.
    landed: bool,
}

impl Ready {
    fn commit(&self) -> &str {
        &self.commit
    }
}

/// Merge the first of the project's queue, or say what stopped it. `None` where it is empty.
///
/// A row that stopped is tried again from the start, which is what pressing Merge next after
/// settling a conflict means.
pub async fn step(
    host: &VerdictHost<'_>,
    checks: gates::Host,
    find: FindBreaker,
) -> Result<Option<Ended>> {
    let (git, board, root) = (host.git.clone(), host.board.clone(), host.root.clone());
    let id = mint_id("merge");
    let of = id.clone();
    let started = tervin_core::now();
    let begun = blocking(move || {
        let repo = git
            .repo_root(&root)
            .ok_or_else(|| CommandError::new("no_repo", "This project is not a Git repository."))?;
        let Held::Here(held) = hold(&board, &git, &repo)? else {
            return Err(CommandError::new(
                "merge_queue",
                "A merge into this repository is already running.",
            ));
        };
        let project = project_key(&root);
        let Some(row) = board
            .begin_merge(&project, &of, started)
            .map_err(board_error)?
        else {
            return Ok(None);
        };
        // Whatever this answers, the row is this step's, and `stop_merge` below lets it go.
        let task = task_row(&board, &project, &row.task_id);
        // Another Tervin can have resumed its Thread since it was approved, and a merge rewrites
        // and then removes the checkout that agent is in (#786).
        let alone = hold_task(&board, &row.task_id);
        Ok(Some((held, repo, row, task, alone)))
    })
    .await?;
    let Some((_held, repo, row, task, alone)) = begun else {
        return Ok(None);
    };
    if row.set.is_some() {
        (checks.changed)();
        return set::step(host, checks, find, &id, &repo, row, started)
            .await
            .map(Some);
    }
    // An earlier step's answer was about the tree as it was then.
    SAID.lock().remove(&row.task_id);
    (checks.changed)();
    let ledger = checks.recorder.clone();
    let (key, done) = match task {
        Ok(task) => {
            let done = match &alone {
                Ok(_) => merge(host, checks, find, &id, &repo, &row, &task, started).await,
                Err(e) => Err(stop(&e.message)),
            };
            (task.key, done)
        }
        Err(e) => (row.task_id.to_string(), Err(stop(e.message))),
    };
    let (merged, mut said) = match &done {
        Ok(None) => (true, format!("{key} is merged into {}.", row.target)),
        Ok(Some(left)) => (true, format!("{key} is merged into {}. {left}", row.target)),
        Err(e) if e.landed => (true, format!("{key}: {}", e.why)),
        Err(e) => (false, format!("{key} is not merged. {}", e.why)),
    };
    if merged {
        if let Some(words) = tools_said(&row.task_id) {
            said = format!("{said} {words}");
        }
    }
    let Err(stopped) = done else {
        return Ok(Some(Ended { key, merged, said }));
    };
    let (task, target, named) = (row.task_id.clone(), row.target.clone(), key.clone());
    let (board, last) = (host.board.clone(), said.clone());
    let (git, orbit_dir) = (host.git.clone(), host.orbit.clone());
    let (records, project) = (host.containers.dir.clone(), project_key(&host.root));
    blocking(move || {
        if !stopped.landed {
            let run = run_of(&repo, &task, &named, &target, started, Outcome::Failed);
            if let Err(e) = ledger.rows().store.append_run(&run) {
                tracing::warn!("a merge queue step could not be recorded in the ledger: {e}");
            }
        }
        let settling = stopped.settling.as_ref();
        // A verdict given while this ran took the row out and left its checkout to this step.
        let gone = board
            .merge_queue(&project)
            .is_ok_and(|rows| rows.iter().all(|had| had.task_id != row.task_id));
        if gone && row.runtime == ORBIT {
            let left = orbit::merge_checkout(&git, &orbit_dir, &repo, &row.task_id)
                .map_err(|e| e.message)
                .and_then(|at| match at {
                    Some(at) => remove_merge_checkout(&git, &repo, &records, at),
                    None => Ok(()),
                });
            if let Err(e) = left {
                tracing::warn!("the checkout of a merge that was called off was kept: {e}");
            }
        }
        board
            .stop_merge(
                &id,
                &stopped.why,
                settling.map(|(onto, commits)| (onto.as_str(), *commits)),
                tervin_core::now(),
            )
            .map_err(|e| {
                CommandError::new(
                    "merge_queue",
                    format!("{last} The board could not record this either: {e}"),
                )
            })
    })
    .await?;
    Ok(Some(Ended { key, merged, said }))
}

/// What the tools said of a Task that is merged. Its row is gone, so this is the last place that
/// can say it.
fn tools_said(task: &TaskId) -> Option<String> {
    let tools = SAID.lock().remove(task)?;
    let voice = tools.voice.map(|words| format!("review-voice: {words}."));
    let breaker = tools
        .breaker
        .map(|words| format!("circuit-breaker, asked before the merge: {words}."));
    let words: Vec<String> = voice.into_iter().chain(breaker).collect();
    (!words.is_empty()).then(|| words.join(" "))
}

/// One row of the Ledger for a step (`ledger.rs`, the fifteenth moment).
fn run_of(
    repo: &Path,
    task: &TaskId,
    key: &str,
    target: &str,
    started_at: Timestamp,
    outcome: Outcome,
) -> Run {
    Run {
        id: RunId::new(),
        parent_id: None,
        actor: Actor::Human,
        intent: format!("Merge {key} into {target} from the merge queue"),
        cwd: repo.display().to_string(),
        repo_root: Some(repo.display().to_string()),
        worktree: None,
        branch: Some(target.to_string()),
        started_at,
        ended_at: tervin_core::now(),
        exit_code: None,
        outcome,
        gate: Gate::Ungated,
        thread_id: None,
        block_id: None,
        cost_json: None,
        task_id: Some(task.clone()),
        spec_hash: None,
        role_id: None,
        role_name: None,
    }
}

/// Record the merge that landed `commit`, once: its id is the commit's, so a step that finds it
/// landed adds nothing to what the one before it wrote.
fn record_landed(
    store: &block_engine::Store,
    mut run: Run,
    commit: &str,
) -> std::result::Result<(), block_engine::StoreError> {
    run.id = RunId::from_external(format!("merge-{commit}"));
    // The Ledger appends a mark to an id. The row is one of the Task's newest, since nothing but
    // this step and its checks ran for it since.
    let known = store.list_runs(run.task_id.as_ref(), None, 200, None)?;
    if known
        .iter()
        .any(|had| had.run.id.as_str().starts_with(run.id.as_str()))
    {
        return Ok(());
    }
    store.append_run(&run).map(drop)
}

/// A Thread resumed since its Task was approved still writes the checkout a merge removes.
fn refuse_resumed(host: &VerdictHost<'_>, task: &Task) -> Stepped<()> {
    match live_thread(host, task) {
        Some((session, _)) if session_can_continue(session.as_ref()) => Err(
            "Its Thread was resumed since it was approved. Stop it, then press Merge next.".into(),
        ),
        _ => Ok(()),
    }
}

/// Where the Task's agent works in its checkout, which is where Review reads its session from too,
/// if a session is open there. One above the checkout is about another checkout's work.
fn breaker_dir(host: &VerdictHost<'_>, task: &Task) -> Option<PathBuf> {
    let checkout = PathBuf::from(task.worktree.as_ref()?);
    let dir = host
        .worktrees
        .read()
        .values()
        .find(|started| started.path == checkout)
        .map_or_else(|| checkout.clone(), |started| started.cwd.clone());
    circuit_breaker::session_file(&dir)
        .is_some_and(|file| file.starts_with(&checkout))
        .then_some(dir)
}

/// Ask circuit-breaker whether the session `dir` is in may be called finished (spec 022 T031), and
/// answer with its words. Only its `unsupported` stops the step. An unknown it holds, and a session
/// nobody could read, are said on the row and are never a pass.
fn consult(
    store: &block_engine::Store,
    find: &dyn Fn() -> std::result::Result<Breaker, String>,
    task: &Task,
    dir: &Path,
) -> Stepped<Option<String>> {
    // `cb` reads whether the report is honest. One Tervin could not read is no report.
    let report = task
        .thread_id
        .as_ref()
        .and_then(|thread| store.newest_report(thread).ok()?);
    match circuit_breaker::read(dir, report.as_deref(), store, find) {
        Reading::None => Ok(None),
        Reading::Unread { reason } => {
            Ok(Some(format!("not read: {}", reason.trim_end_matches('.'))))
        }
        Reading::Open(session) if session.check_stop.as_ref().is_some_and(|s| s.exit == 2) => {
            Err(format!(
                "circuit-breaker's session in its worktree says {}. Settle it with its agent, or end the session in Review, then press Merge next.",
                session.words.trim_end_matches('.')
            )
            .into())
        }
        Reading::Open(session) => Ok(Some(session.words)),
    }
}

/// Rebase, check and land one row. The answer is what is left to say about a merge that landed.
#[expect(
    clippy::too_many_arguments,
    reason = "a step's own, handed on by `step`"
)]
async fn merge(
    host: &VerdictHost<'_>,
    checks: gates::Host,
    find: FindBreaker,
    step: &str,
    repo: &Path,
    row: &QueuedMerge,
    task: &Task,
    started: Timestamp,
) -> Stepped<Option<String>> {
    let (ready, own) = {
        let (git, orbit) = (host.git.clone(), host.orbit.clone());
        let (at, of, whose) = (repo.to_path_buf(), row.clone(), task.clone());
        // Before anything that could stop the step: what git has done is only left to record.
        off_thread(move || {
            let own = Arc::new(placed(&git, &orbit, &at, &of, &whose)?);
            Ok((recovered(&git, &at, &of, &own), own))
        })
        .await?
    };
    let ready = match ready {
        Some(ready) => ready,
        None => {
            refuse_resumed(host, task)?;
            unknot_stands(&host.root, task, row.note.as_deref())
                .await
                .map_err(|e| stop(e.message))?;
            let (git, board, orbit) = (host.git.clone(), host.board.clone(), host.orbit.clone());
            let (at, of, who) = (repo.to_path_buf(), row.clone(), own.clone());
            let holder = step.to_string();
            let check = Arc::new(move || approved(&git, &board, &orbit, &holder, &at, &of, &who));
            let mut asked = None;
            if let Some(dir) = breaker_dir(host, &own.task) {
                // Of the tree that was approved and before a rebase, which would make every
                // verification in the session one of another tree. Without the lock, since `cb`
                // may take half a minute and a person's Stop waits for it.
                let tip = {
                    let _serial = host.serial.lock().await;
                    let check = check.clone();
                    off_thread(move || check()).await?.tip
                };
                let (recorder, who) = (checks.recorder.clone(), own.task.clone());
                let words =
                    off_thread(move || consult(&recorder.rows().store, &|| find(), &who, &dir))
                        .await?;
                if let Some(words) = words {
                    said(&task.id, started, |said| said.breaker = Some(words));
                    (checks.changed)();
                }
                asked = Some(tip);
            }
            let _serial = host.serial.lock().await;
            if asked.is_some() {
                refuse_resumed(host, task)?;
            }
            let (git, board) = (host.git.clone(), host.board.clone());
            let (repo, row, task) = (repo.to_path_buf(), row.clone(), task.clone());
            let (step, recorder) = (step.to_string(), checks.recorder.clone());
            off_thread(move || {
                let found = check()?;
                if asked.is_some_and(|tip| tip != found.tip) {
                    return Err("Its branch moved while circuit-breaker was asked about it, so nothing was merged. Read it in Review and approve it again.".into());
                }
                let store = &recorder.rows().store;
                let words = review_voice_run::standing(
                    store, &board, &git, &repo, &row, &found.tip, &found.onto,
                )?;
                said(&task.id, started, |said| said.voice = Some(words));
                prepare(&git, &board, &step, &repo, &row, &task, found)
            })
            .await?
        }
    };
    let ready = Arc::new(ready);
    let done = finish(host, checks, step, row, task, &own, &ready, started).await;
    match done {
        Err(stopped) if !stopped.landed => {
            // Its commits go back on the branch, so what is reviewed next is what the agent wrote.
            let git = host.git.clone();
            let _serial = host.serial.lock().await;
            off_thread(move || {
                put_back(&git, &ready);
                Err(stopped)
            })
            .await
        }
        done => done,
    }
}

/// The row's own commit where the target holds it already.
fn recovered(git: &GitService, repo: &Path, row: &QueuedMerge, own: &Placed) -> Option<Ready> {
    if !landed(git, repo, row) {
        return None;
    }
    let commit = row.landing.clone()?;
    // Without one there is nothing to clean up, and still a merge to record.
    let branch = own.task.branch.clone().unwrap_or_default();
    // A set that was taken apart since leaves each branch at what was approved.
    let at = git.resolve_commit(repo, &format!("refs/heads/{branch}"));
    let source_tip = match at.is_ok_and(|at| at == row.tip) {
        true => row.tip.clone(),
        false => commit.clone(),
    };
    Some(Ready {
        merge: VerdictMerge {
            repo: repo.to_path_buf(),
            path: own.task.worktree.as_ref().map(PathBuf::from),
            branch,
            source_tip,
        },
        commit,
        target: row.target.clone(),
        onto: row.onto.clone().unwrap_or_default(),
        tip: row.tip.clone(),
        candidate: own.candidate.clone(),
        landed: true,
    })
}

/// Undo [`GitService::squash_branch`] where the branch is still at that commit. It holds the same
/// files, since one whose files a hook changed is refused as it is made.
fn put_back(git: &GitService, ready: &Ready) {
    let Some(worktree) = &ready.merge.path else {
        return;
    };
    if git.same_tree(worktree, ready.commit(), &ready.tip) {
        // Refused where the branch has moved on, and then it is not this step's to move.
        if let Err(e) = git.move_branch(worktree, ready.commit(), &ready.tip) {
            tracing::warn!("a merge that did not land left its branch as one commit: {e}");
        }
    }
}

/// Check and land what [`prepare`] made.
#[expect(
    clippy::too_many_arguments,
    reason = "a step's own, handed on by `merge`"
)]
async fn finish(
    host: &VerdictHost<'_>,
    checks: gates::Host,
    step: &str,
    row: &QueuedMerge,
    task: &Task,
    own: &Arc<Placed>,
    ready: &Arc<Ready>,
    started: Timestamp,
) -> Stepped<Option<String>> {
    let ledger = checks.recorder.clone();
    let mut checked = started;
    if !ready.landed {
        let of = own.clone();
        let dir = warden_dir(host, &task.id);
        off_thread(move || {
            let of = &of.task;
            let gates = checks.board.project_gates(&of.project_root).map_err(stop)?;
            let warden = QueueStep::of(
                checks.warden_cli.as_deref(),
                Path::new(&of.project_root),
                dir,
            );
            if gates.is_empty() && warden.is_none() {
                return Ok(());
            }
            // With no Thread the work is the queue's own to name.
            let queued = of.worktree.as_deref().filter(|_| of.thread_id.is_none());
            gates::pass_now(&checks, &of.id, queued.map(Path::new), warden.as_ref())
                .map_err(|why| stop(format!("{why}.")))
        })
        .await?;
        checked = tervin_core::now();
        // Asked again: the checks can take an hour, or wait for a person.
        unknot_stands(&host.root, task, row.note.as_deref())
            .await
            .map_err(|e| stop(e.message))?;
    }
    let _serial = host.serial.lock().await;
    if !ready.landed {
        refuse_resumed(host, task)?;
    }
    let (git, board, root) = (host.git.clone(), host.board.clone(), host.root.clone());
    let (records, orbit) = (host.containers.dir.clone(), host.orbit.clone());
    let (step, row, id, ready) = (
        step.to_string(),
        row.clone(),
        task.id.clone(),
        ready.clone(),
    );
    let done = off_thread(move || {
        land(
            &git, &board, &ledger, &root, &orbit, &records, &step, &row, &id, &ready, started,
            checked,
        )
    })
    .await;
    if done.is_ok() {
        forget_removed_checkout(host, task);
        arena::retire_losers(host, &task.id).await;
    }
    done
}

/// Where a step's Warden check writes, beside Orbit's own folder in Tervin's data.
fn warden_dir(host: &VerdictHost<'_>, task: &TaskId) -> PathBuf {
    host.orbit.with_file_name("warden").join(task.as_str())
}

async fn off_thread<T: Send + 'static>(
    work: impl FnOnce() -> Stepped<T> + Send + 'static,
) -> Stepped<T> {
    blocking(move || Ok(work()))
        .await
        .map_err(|e| stop(e.message))?
}

/// Whether what an Approve would ask now still lets this one stand, which can change while the
/// row waits and while its checks run.
fn stands(
    git: &GitService,
    board: &Board,
    orbit_dir: &Path,
    step: &str,
    row: &QueuedMerge,
    task: &Task,
    candidate: Option<&str>,
) -> Stepped<()> {
    let pull = board
        .pull_request(&task.id)
        .map_err(stop)?
        .map(|pr| pr.state);
    // One of the Task's own branch is about other work than Orbit's candidate.
    if candidate.is_none()
        && matches!(
            pull,
            Some(PullRequestState::Open | PullRequestState::Merged)
        )
    {
        board.leave_merge_queue(step, &task.id).map_err(stop)?;
        return Err("It has a pull request now, so its approval was taken out of the queue. Approve it again from Review.".into());
    }
    let project = Path::new(&task.project_root);
    let refused = |e: CommandError| stop(e.message);
    let cut = orbit::cut(git, board, orbit_dir, project, task).map_err(refused)?;
    match (&cut, candidate) {
        (None, None) => {}
        (Some(cut), Some(approved)) if cut.candidate == approved => {
            orbit::verified_this(git, orbit_dir, project, &task.id, cut).map_err(refused)?;
        }
        _ => {
            return Err(
                "Its work in Review is not what was approved: an Orbit run has another candidate, or its checkout is gone. Approve it again from Review.".into(),
            )
        }
    }
    orbit::approval(orbit_dir, project, &task.id, None, row.note.as_deref())
        .map_err(|e| stop(e.message))?;
    Ok(())
}

/// The commit the approval is of, where the branch is at `head`: that commit, what a step that
/// did not end put in its place, or what a person made of the conflict a step left them.
fn approved_at(
    git: &GitService,
    worktree: &Path,
    row: &QueuedMerge,
    head: &str,
) -> Stepped<Option<String>> {
    if row.tip == head {
        return Ok(Some(row.tip.clone()));
    }
    let Some(onto) = &row.onto else {
        return Ok(None);
    };
    if let Some(replayed) = row.settling {
        let settled = git.contains(worktree, head, onto)
            && git.commits_since(worktree, onto).map_err(stop)? <= replayed.unsigned_abs();
        return Ok(settled.then(|| head.to_string()));
    }
    let same = git.same_tree(worktree, head, &row.tip);
    let above = git
        .resolve_commit(worktree, &format!("{head}^"))
        .is_ok_and(|below| below == *onto);
    // Between moving the branch down to `onto` and committing, or after that commit.
    if head == onto || (same && (above || row.landing.as_deref() == Some(head))) {
        git.move_branch(worktree, head, &row.tip).map_err(stop)?;
        return Ok(Some(row.tip.clone()));
    }
    // This queue's own commit with other files is one a hook changed under an older Tervin, and
    // nobody was shown it.
    Ok(None)
}

/// Refuse to merge more, or other, than Review showed: `tip` has to leave the target where the
/// approval says it did. A target moved back below that point would take the commits in between too.
fn same_base(
    git: &GitService,
    repo: &Path,
    row: &QueuedMerge,
    tip: &str,
    onto: &str,
) -> Stepped<String> {
    let Some(shown) = &row.base else {
        return Err("It was approved in an older Tervin, which kept no record of what Review compared its branch with. Read it in Review and approve it again.".into());
    };
    // A commit the row does not name yet is one `approved_at` took for what was made on `onto`.
    let expected = match &row.onto {
        Some(put_on) if tip != row.tip => put_on,
        _ => shown,
    };
    let base = git.merge_base(repo, onto, tip).map_err(stop)?;
    if base == *expected {
        return Ok(base);
    }
    let short = |commit: &str| commit.chars().take(8).collect::<String>();
    Err(format!(
        "{} has moved since it was approved: its branch left it at {} then, and at {} now, so what would be merged is not what Review showed. Read it in Review and approve it again.",
        row.target,
        short(expected),
        short(&base)
    )
    .into())
}

/// A row whose approval still stands, before git is written for it.
struct Approved {
    path: String,
    branch: String,
    target: String,
    onto: String,
    /// The commit the approval is of.
    tip: String,
    /// Where it leaves the target.
    base: String,
    candidate: Option<String>,
}

/// Whether the row can be merged now. What a step that did not end left on the branch is put back
/// first, since the approval is of what was there before it.
fn approved(
    git: &GitService,
    board: &Board,
    orbit_dir: &Path,
    step: &str,
    repo: &Path,
    row: &QueuedMerge,
    own: &Placed,
) -> Stepped<Approved> {
    let task = &own.task;
    stands(
        git,
        board,
        orbit_dir,
        step,
        row,
        task,
        own.candidate.as_deref(),
    )?;
    let again = |e: CommandError| stop(e.message);
    let gone = || Stopped::from("Its worktree or branch is no longer recorded.");
    let path = task.worktree.as_ref().ok_or_else(gone)?;
    let target = destination(git, repo).map_err(again)?;
    if target != row.target {
        return Err(format!(
            "It was approved into {}, and the project's checkout is on {target}. Switch back, or approve it again.",
            row.target
        )
        .into());
    }
    let onto = git
        .head_commit(repo)
        .ok_or_else(|| Stopped::from("The project's checkout has no commit."))?;
    let worktree = Path::new(path);
    let status = git.status(worktree).map_err(stop)?;
    if let Some(operation) = status.operation_in_progress {
        return Err(format!(
            "{operation} in its worktree. Finish it under Conflicts, or with git in {path}, then press Merge next."
        )
        .into());
    }
    let branch = task.branch.as_ref().ok_or_else(|| match &own.candidate {
        Some(_) => format!(
            "{path} is not on the branch Tervin cut for Orbit's candidate. Switch it back, then press Merge next."
        )
        .into(),
        None => gone(),
    })?;
    let (_, _, head) = task_checkout(git, repo, path, branch).map_err(again)?;
    let Some(tip) = approved_at(git, worktree, row, &head)? else {
        return Err(
            "Its branch has moved since it was approved. Read it in Review and approve it again."
                .into(),
        );
    };
    let base = same_base(git, repo, row, &tip, &onto)?;
    clean(
        git,
        worktree,
        "Commit or remove them, then approve it again",
    )?;
    Ok(Approved {
        path: path.clone(),
        branch: branch.clone(),
        target,
        onto,
        tip,
        base,
        candidate: own.candidate.clone(),
    })
}

/// Put the row's branch on the target's newest commit as one commit, in the Task's own worktree.
fn prepare(
    git: &GitService,
    board: &Board,
    step: &str,
    repo: &Path,
    row: &QueuedMerge,
    task: &Task,
    found: Approved,
) -> Stepped<Ready> {
    let Approved {
        path,
        branch,
        target,
        onto,
        tip,
        base,
        candidate,
    } = found;
    let worktree = Path::new(&path);
    let spec = match &task.spec_id {
        Some(id) => board.spec(id).map_err(stop)?.map(|spec| spec.slug),
        None => None,
    };
    board
        .note_merge(step, &tip, &base, &onto, None)
        .map_err(stop)?;
    let tip = match git.contains(repo, &tip, &onto) {
        true => tip,
        false => {
            let approved = tip;
            let tip = rebase(
                git,
                worktree,
                &approved,
                &onto,
                &target,
                candidate.is_some(),
            )?;
            orbit::made_from(worktree, &approved, &tip);
            board
                .note_merge(step, &tip, &onto, &onto, None)
                .map_err(stop)?;
            tip
        }
    };
    let commit = git
        .squash_branch(
            worktree,
            &onto,
            &tip,
            &SquashMessage {
                task_key: &task.key,
                task_title: &task.title,
                spec_slug: spec.as_deref(),
                runtime_id: &row.runtime,
            },
        )
        .map_err(|e| {
            stop(hook_changed(&e, candidate.is_some()).unwrap_or_else(|| {
                format!("Its commits could not be made one, and are as they were: {e}")
            }))
        })?;
    orbit::made_from(worktree, &tip, &commit);
    let ready = Ready {
        merge: VerdictMerge {
            repo: repo.to_path_buf(),
            path: Some(PathBuf::from(path)),
            branch,
            source_tip: commit.clone(),
        },
        commit,
        target,
        onto,
        tip,
        candidate,
        landed: false,
    };
    if let Err(e) = board.note_merge(
        step,
        &ready.tip,
        &ready.onto,
        &ready.onto,
        Some(ready.commit()),
    ) {
        put_back(git, &ready);
        return Err(stop(e));
    }
    Ok(ready)
}

/// Refuse a worktree that holds what no commit does: checks would pass or fail on work that is
/// not what lands.
fn clean(git: &GitService, worktree: &Path, then: &str) -> Stepped<()> {
    let files = git.status(worktree).map_err(stop)?.files.len();
    if files == 0 {
        return Ok(());
    }
    Err(format!(
        "Its worktree has {} that no commit holds. {then}.",
        match files {
            1 => "a file".to_string(),
            n => format!("{n} files"),
        }
    )
    .into())
}

/// Replay every commit of `worktree`'s branch up to `tip` on `onto`, and answer with its new tip.
/// Refused, and put back, where a hook made that hold other files than the replay itself does.
fn rebase(
    git: &GitService,
    worktree: &Path,
    tip: &str,
    onto: &str,
    target: &str,
    candidate: bool,
) -> Stepped<String> {
    let plan = git.rebase_plan(worktree, onto, None).map_err(stop)?;
    if plan.head_sha != tip {
        return Err("Its branch moved as its merge began, so nothing was merged. Read it in Review and approve it again.".into());
    }
    let Some(shown) = &plan.command_line else {
        return Err(plan
            .problem
            .unwrap_or_else(|| "Its rebase could not be planned.".into())
            .into());
    };
    let picks: Vec<_> = plan
        .rows
        .iter()
        .map(|row| RebaseStep {
            sha: row.sha.clone(),
            verb: RebaseVerb::Pick,
            message: String::new(),
        })
        .collect();
    let rebased = git
        .rebase_run(worktree, onto, &picks, shown)
        .map_err(stop)?;
    if let Some(words) = rebased.stopped {
        return Err(Stopped {
            why: format!("Its rebase onto {target} stopped. Settle it under Conflicts, or with git in {}, then press Merge next. Git said:\n{words}", worktree.display()),
            settling: Some((onto.to_string(), picks.len())),
            landed: false,
        });
    }
    let shas: Vec<&str> = picks.iter().map(|step| step.sha.as_str()).collect();
    git.unhooked_rebase(worktree, &plan.branch, onto, &shas, tip)
        .map_err(|e| stop(hook_changed(&e, candidate).unwrap_or_else(|| e.to_string())))
}

/// Move the target to the commit the checks passed on and record the approval, in one board
/// transaction. The answer is what is left to say about it.
#[expect(
    clippy::too_many_arguments,
    reason = "`finish`'s, taken off the async thread"
)]
fn land(
    git: &GitService,
    board: &Board,
    ledger: &crate::recorder::Recorder,
    root: &Path,
    orbit_dir: &Path,
    records: &Path,
    step: &str,
    row: &QueuedMerge,
    id: &TaskId,
    ready: &Ready,
    started: Timestamp,
    checked: Timestamp,
) -> Stepped<Option<String>> {
    let mut committed = ready.landed;
    // Every commit this approval is of, for the last look at the reviews.
    let mut line = Vec::new();
    let mut left = Vec::new();
    let recorded = (|| {
        let task = task_row(board, &project_key(root), id).map_err(|e| stop(e.message))?;
        crate::containers::quarantine(records, &task.id, task.thread_id.is_some())
            .map_err(|e| stop(e.message))?;
        if !ready.landed {
            let mut task = task.clone();
            if ready.candidate.is_some() {
                task.worktree = ready.merge.path.as_ref().map(|p| p.display().to_string());
            }
            stands(
                git,
                board,
                orbit_dir,
                step,
                row,
                &task,
                ready.candidate.as_deref(),
            )?;
            // A Task's results do not say which checkout they are of, and an earlier attempt's is
            // still one the Board can check.
            let anothers = ready.candidate.is_some()
                && board
                    .task_gates(&task.id)
                    .map_err(stop)?
                    .iter()
                    .any(|check| check.at > checked);
            if anothers || !gates::still_passed(board, &task).map_err(stop)? {
                return Err("Its checks, or the work they passed on, changed since they ran. Merge next runs them again.".into());
            }
            // Asked again: a review can end while the checks run, or wait for a person.
            SAID.lock()
                .entry(id.clone())
                .and_modify(|said| said.voice = None);
            // The branch is at the commit that lands while the checks run, so a review started
            // then is of that one, and is still found where a refusal puts the branch back.
            line = review_voice_run::approved_line(&ledger.rows().store, row, ready.commit())?;
            line.push(ready.tip.clone());
            let words = review_voice_run::standing(
                &ledger.rows().store,
                board,
                git,
                &ready.merge.repo,
                row,
                &ready.tip,
                &ready.onto,
            )?;
            said(id, started, |said| said.voice = Some(words));
        }
        let at = tervin_core::now();
        board
            .land_merge(&task, step, row.note.as_deref(), at, |current, findings| {
                if !ready.landed {
                    // Asked last, where nothing can be kept until this commits (#829).
                    match findings {
                        Ok(found) => review_voice_run::unblocked(&line, &found).map_err(|why| {
                            said(id, started, |said| said.voice = None);
                            WorkError::Invalid(why)
                        })?,
                        Err(e) => {
                            said(id, started, |said| {
                                said.voice = Some(format!("not read: {e}"))
                            });
                        }
                    }
                    fast_forward(git, ready).map_err(|e| WorkError::Invalid(e.why))?;
                }
                committed = true;
                let run = run_of(
                    &ready.merge.repo,
                    &current.id,
                    &current.key,
                    &ready.target,
                    started,
                    Outcome::Ok,
                );
                if let Err(e) = record_landed(&ledger.rows().store, run, ready.commit()) {
                    left.push(format!("The Ledger could not record it: {e}"));
                }
                Ok(())
            })
            .map(drop)
            .map_err(stop)
    })();
    match recorded {
        Err(e) if committed => {
            left.insert(
                0,
                format!(
                    "Git has the merge into {}, and the board could not record it. {} Merge next records it and merges nothing again.",
                    ready.target, e.why
                ),
            );
            Err(Stopped {
                landed: true,
                ..Stopped::from(left.join(" "))
            })
        }
        Err(e) => Err(e),
        Ok(()) => {
            if let Err(e) = cleanup_approved(git, &ready.merge, records) {
                left.push(format!("Its cleanup is incomplete: {e}"));
            } else if let (Some(_), Some(path)) = (&ready.candidate, &ready.merge.path) {
                orbit::forget_made(path);
            }
            // As it was approved, or as this step rebased it.
            let tips = [&row.tip, &ready.tip];
            left.extend(on_its_host(git, board, &ready.merge.repo, id, &tips));
            Ok(Some(left.join(" ")).filter(|left| !left.is_empty()))
        }
    }
}

/// A run on a host leaves its worktree there until the merge has landed here (spec 045). The answer
/// is why it is still there.
fn on_its_host(
    git: &GitService,
    board: &Board,
    repo: &Path,
    id: &TaskId,
    tips: &[&String],
) -> Option<String> {
    let holds = |commit: &str| tips.iter().any(|tip| git.contains(repo, tip, commit));
    crate::remote::after_merge(board, id, &crate::remote::Ssh::default(), holds)
        .err()
        .map(|e| format!("Its cleanup on its host is incomplete: {}", e.message))
}

/// Land the checked commit, last of all, so what the checks passed on is what the target holds.
fn fast_forward(git: &GitService, ready: &Ready) -> Stepped<()> {
    let repo = &ready.merge.repo;
    if let Some(worktree) = &ready.merge.path {
        if git.head_commit(worktree).as_deref() != Some(ready.commit()) {
            return Err("Its branch moved while its checks ran, so nothing was merged. Read it in Review and approve it again.".into());
        }
        clean(git, worktree, "It was not there when its checks started, so nothing was merged. Commit or remove it, then press Merge next")?;
    }
    if git.head_commit(repo).as_ref() != Some(&ready.onto)
        || destination(git, repo).ok().as_ref() != Some(&ready.target)
    {
        return Err(format!(
            "{} moved while its checks ran, so nothing was merged. Merge next puts it on the newest commit and checks it again.",
            ready.target
        )
        .into());
    }
    let moved = git.fast_forward(repo, ready.commit());
    // Asked of git and not of the command's exit: this is what a later step would find.
    match git.contains(
        repo,
        &format!("refs/heads/{}", ready.target),
        ready.commit(),
    ) {
        true => Ok(()),
        false => Err(match moved {
            Err(e) => stop(format!("{} was not moved to it: {e}", ready.target)),
            Ok(()) => format!(
                "The project's checkout left {} as it was merged, so {} does not hold it.",
                ready.target, ready.target
            )
            .into(),
        }),
    }
}

/// One approved Task that waits, as Review draws it.
#[derive(Debug, Clone, Serialize)]
pub struct QueueRow {
    pub task_id: TaskId,
    pub key: String,
    pub title: String,
    pub state: MergeState,
    /// Why it stopped.
    pub reason: Option<String>,
    pub target: String,
    /// The project's checks this step ran on it, up to the first that did not pass.
    pub checks: Vec<TaskGate>,
    /// What circuit-breaker's session said of the branch in this step, where it did not stop it.
    pub breaker: Option<String>,
    /// What is on record of review-voice's review of the approved commit, where it did not stop
    /// this step. The queue never starts one.
    pub voice: Option<String>,
    /// The letter of the arena lane a person picked, where the work came from an arena.
    pub lane: Option<String>,
    /// Whether it is Orbit's candidate, which an approval given again checks again.
    pub candidate: bool,
    /// The set it merges with.
    pub set: Option<String>,
    /// Whether another Task of that set is not approved yet.
    pub waits: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct QueueView {
    pub rows: Vec<QueueRow>,
    pub sets: Vec<set::SetView>,
    /// How many checks each merge from the queue runs: the project's, and Warden's where it has
    /// the pipeline.
    pub checks: usize,
}

/// Each row as it is now: one that says `merging` with no step alive to hold it has stopped.
fn as_they_are(board: &Board, git: &GitService, root: &Path) -> Result<Vec<QueuedMerge>> {
    let mut rows = board.merge_queue(&project_key(root)).map_err(board_error)?;
    let merging = |row: &QueuedMerge| row.state == MergeState::Merging;
    if rows.iter().any(merging) {
        let running = git
            .repo_root(root)
            .is_some_and(|repo| !matches!(hold(board, git, &repo), Ok(Held::Here(_))));
        for row in rows.iter_mut().filter(|row| merging(row) && !running) {
            row.state = MergeState::Stopped;
            row.reason = Some("Tervin ended during this step, and what it did last is not known here. Merge next looks at the branch and goes on from what git has.".to_string());
        }
    }
    Ok(rows)
}

/// Say on each review where its Task's approval is in the queue.
pub(super) fn describe(
    reviews: &mut [GateReview],
    board: &Board,
    git: &GitService,
    root: &Path,
) -> Result<()> {
    let rows = as_they_are(board, git, root)?;
    for review in reviews {
        review.queued = rows
            .iter()
            .find(|row| row.task_id == review.task.id)
            .map(|row| row.state);
    }
    Ok(())
}

pub fn list_queue(
    board: &Board,
    git: &GitService,
    root: &Path,
    orbit_dir: &Path,
) -> Result<QueueView> {
    let project = project_key(root);
    let rows = as_they_are(board, git, root)?;
    let sets = set::views(board, &project, &rows)?;
    let rows = rows
        .into_iter()
        .map(|row| {
            let task = task_row(board, &project, &row.task_id)?;
            let checks = match row.started_at {
                None => Vec::new(),
                // A later run of the Task's checks is not what this step saw.
                Some(at) => board
                    .task_gates(&row.task_id)
                    .map_err(board_error)?
                    .into_iter()
                    .filter(|check| {
                        check.at >= at && row.stopped_at.is_none_or(|end| check.at <= end)
                    })
                    .collect(),
            };
            let tools = SAID
                .lock()
                .get(&row.task_id)
                .filter(|said| row.started_at == Some(said.started))
                .cloned();
            let lane = board
                .arena(&row.task_id)
                .map_err(board_error)?
                .and_then(|arena| arena.picked)
                .map(|letter| letter.to_uppercase());
            Ok(QueueRow {
                voice: tools.as_ref().and_then(|tools| tools.voice.clone()),
                breaker: tools.and_then(|tools| tools.breaker),
                lane,
                candidate: row.runtime == ORBIT && orbit::waits(orbit_dir, &row.task_id),
                task_id: row.task_id,
                key: task.key,
                title: task.title,
                state: row.state,
                reason: row.reason,
                target: row.target,
                set: row.set,
                waits: row.waits,
                checks,
            })
        })
        .collect::<Result<_>>()?;
    Ok(QueueView {
        rows,
        sets,
        checks: board.project_gates(&project).map_err(board_error)?.len()
            + usize::from(QueueStep::of(None, root, PathBuf::new()).is_some()),
    })
}

/// The project's merge queue, in the order it merges.
#[tauri::command]
pub async fn merge_queue_list(state: State<'_, Arc<AppState>>) -> Result<QueueView> {
    let (board, git, root) = (state.work.clone(), state.git.clone(), state.project_root());
    let orbit = verdict_host(state.inner()).orbit;
    blocking(move || list_queue(&board, &git, &root, &orbit)).await
}

/// Merge the first of the queue. It answers once the step is started; [`EVENT`] says how it goes.
#[tauri::command]
pub async fn merge_queue_next(
    state: State<'_, Arc<AppState>>,
    app: tauri::AppHandle,
) -> Result<()> {
    // Read once: the project the person is looking at now is the one this merges in, whatever
    // project is open by the time the step starts.
    let root = state.project_root();
    let view = {
        let (board, git, root) = (state.work.clone(), state.git.clone(), root.clone());
        let orbit = verdict_host(state.inner()).orbit;
        blocking(move || list_queue(&board, &git, &root, &orbit)).await?
    };
    let refused = match view.rows.first() {
        None => Some("Nothing is queued."),
        Some(row) if row.state == MergeState::Merging => Some("A merge is already running."),
        Some(row) if row.waits => Some("What is queued waits for the rest of its set."),
        Some(_) => None,
    };
    if let Some(why) = refused {
        return Err(CommandError::new("merge_queue", why));
    }
    start(state.inner(), &app, root);
    Ok(())
}

/// Start the step an Approve asked for, where its Task is the first in the queue: with nothing
/// ahead, Approve and merge merges at once (the owner, 2026-12-10).
pub(super) fn start_if_first(state: &Arc<AppState>, app: &tauri::AppHandle, task: &Task) {
    if task.status != TaskStatus::InReview {
        return;
    }
    let first = state
        .work
        .merge_queue(&task.project_root)
        .is_ok_and(|rows| {
            let own = rows.iter().find(|row| row.task_id == task.id);
            rows.first().zip(own).is_some_and(|(row, own)| {
                let mine = row.task_id == task.id || (row.set.is_some() && row.set == own.set);
                mine && !row.waits && own.state == MergeState::Queued
            })
        });
    if first {
        start(state, app, PathBuf::from(&task.project_root));
    }
}

fn start(state: &Arc<AppState>, app: &tauri::AppHandle, root: PathBuf) {
    let (state, app) = (Arc::clone(state), app.clone());
    let emit = move |said: Option<String>| {
        let _ = app.emit(EVENT, serde_json::json!({ "said": said }));
    };
    tauri::async_runtime::spawn(async move {
        let checks = gates::host(&state, {
            let emit = emit.clone();
            move || emit(None)
        });
        let host = VerdictHost {
            root,
            ..verdict_host(&state)
        };
        match step(&host, checks, Arc::new(Breaker::find)).await {
            Ok(ended) => emit(ended.map(|ended| ended.said)),
            Err(e) => emit(Some(e.message)),
        }
    });
}

/// What Tervin sees of Tasks a person might merge together. It changes nothing.
#[tauri::command]
pub async fn merge_set_look(
    state: State<'_, Arc<AppState>>,
    tasks: Vec<TaskId>,
) -> Result<set::SetLook> {
    let host = verdict_host(state.inner());
    let (board, git, root, orbit) = (host.board, host.git, host.root, host.orbit);
    blocking(move || set::look(&board, &git, &root, &orbit, &tasks)).await
}

/// Merge these Tasks only together.
#[tauri::command]
pub async fn merge_set_make(state: State<'_, Arc<AppState>>, tasks: Vec<TaskId>) -> Result<()> {
    let host = verdict_host(state.inner());
    let _serial = host.serial.lock().await;
    let (board, git, root, orbit) = (host.board, host.git, host.root, host.orbit);
    blocking(move || set::make(&board, &git, &root, &orbit, &tasks)).await
}

/// Take a set apart. Its approvals stand, and each merges on its own.
#[tauri::command]
pub async fn merge_set_break(state: State<'_, Arc<AppState>>, set: String) -> Result<()> {
    let host = verdict_host(state.inner());
    let _serial = host.serial.lock().await;
    let (board, git, root) = (host.board, host.git, host.root);
    blocking(move || set::take_apart(&board, &git, &root, &set)).await
}
