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
//! [`merge_queue_list`] and [`merge_queue_next`] take nothing: which worktree is written is the
//! first row's Task's own.

use super::{
    arena, cleanup_approved, destination, forget_removed_checkout, project_key, squash_for_verdict,
    task_checkout, task_row, unknot_stands, verdict_host, VerdictHost, VerdictMerge,
};
use crate::commands::{blocking, CommandError, Result};
use crate::gates::{self, Held, Lock};
use crate::orbit;
use crate::state::AppState;
use block_engine::run::{Actor, Gate, Outcome, Run};
use git_service::{GitService, RebaseStep, RebaseVerb};
use serde::Serialize;
use sha2::Digest;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::{Emitter, State};
use tervin_core::{RunId, TaskId, Timestamp};
use tervin_work::{
    mint_id, Approval, MergeState, PullRequestState, QueuedMerge, Store as Board, Task, TaskGate,
    TaskStatus, WorkError,
};

/// Sent when a step begins, moves on or ends, with what came of it in `said`.
const EVENT: &str = "board://merge";

fn board_error(e: WorkError) -> CommandError {
    CommandError::new("merge_queue", e)
}

/// The one lock every merge into `repo` holds.
fn hold(board: &Board, repo: &Path) -> Result<Held> {
    let id: String = sha2::Sha256::digest(repo.to_string_lossy().as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    gates::hold(board, &format!("merge-{id}"))
        .map_err(|e| CommandError::new("merge_queue", format!("The merge could not start: {e}")))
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

/// Merge at once, or queue. The caller holds `VerdictHost::serial` and stopped the Thread.
pub(super) async fn admit(
    host: &VerdictHost<'_>,
    task: &Task,
    note: Option<&str>,
    runtime: &str,
    reviewed: Option<&str>,
) -> Result<Admitted> {
    let (board, git, root, task) = (
        host.board.clone(),
        host.git.clone(),
        host.root.clone(),
        task.clone(),
    );
    let (note, runtime, reviewed) = (
        note.map(str::to_owned),
        runtime.to_owned(),
        reviewed.map(str::to_owned),
    );
    blocking(move || {
        let now = |target, held| Ok(Admitted::Now { target, held });
        // Neither case has a branch to queue, and the squash says what is wrong with each.
        let (Some(path), Some(branch), Some(repo)) =
            (&task.worktree, &task.branch, git.repo_root(&root))
        else {
            return now(None, None);
        };
        let rows = board
            .merge_queue(&project_key(&root))
            .map_err(board_error)?;
        let own = rows.iter().find(|row| row.task_id == task.id);
        let first = rows.first().is_none_or(|row| row.task_id == task.id);
        if let Some(operation) = own.and_then(|_| git.status(Path::new(path)).ok()?.operation_in_progress) {
            return Err(CommandError::new(
                "verdict_checkout",
                format!("{operation} in this Task's checkout. Finish it under Conflicts first."),
            ));
        }
        let (_, _, tip) = task_checkout(&git, &repo, path, branch)?;
        if reviewed.is_some_and(|commit| commit != tip) {
            return Err(CommandError::new(
                "verdict_checkout",
                "The branch has moved since it was shown, so nothing was merged. Refresh Review and read it again.",
            ));
        }
        let Some(target) = git.head_commit(&repo) else {
            return now(None, None);
        };
        let held = hold(&board, &repo)?;
        if first {
            let up_to_date = git.merge_base(&repo, &target, &tip).ok().as_ref() == Some(&target);
            match held {
                Held::Here(held) if up_to_date => return now(Some(target), held),
                Held::Elsewhere if own.is_none() => {
                    return Err(CommandError::new(
                        "merge_queue",
                        "Another merge into this repository is running. Approve again when it has ended.",
                    ))
                }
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
        board
            .queue_merge(
                &task,
                &Approval {
                    note: note.as_deref(),
                    runtime: &runtime,
                    target: &into,
                    tip: &tip,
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
    /// A conflict was left in the Task's worktree for a person.
    conflict: bool,
}

impl<T: Into<String>> From<T> for Stopped {
    fn from(why: T) -> Self {
        Self {
            why: why.into(),
            conflict: false,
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
    target: String,
    onto: String,
    /// Its commit is already on the target, from a step that ended before it could say so.
    landed: bool,
}

/// Merge the first of the project's queue, or say what stopped it. `None` where it is empty.
///
/// A row that stopped is tried again from the start, which is what pressing Merge next after
/// settling a conflict means.
pub async fn step(host: &VerdictHost<'_>, checks: gates::Host) -> Result<Option<Ended>> {
    let (git, board, root) = (host.git.clone(), host.board.clone(), host.root.clone());
    let id = mint_id("merge");
    let of = id.clone();
    let started = tervin_core::now();
    let begun = blocking(move || {
        let repo = git
            .repo_root(&root)
            .ok_or_else(|| CommandError::new("no_repo", "This project is not a Git repository."))?;
        let Held::Here(held) = hold(&board, &repo)? else {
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
        Ok(Some((held, repo, row, task)))
    })
    .await?;
    let Some((_held, repo, row, task)) = begun else {
        return Ok(None);
    };
    (checks.changed)();
    let ledger = checks.recorder.clone();
    let mut recorded = false;
    let (key, done) = match task {
        Ok(task) => {
            let done = merge(
                host,
                checks,
                &id,
                &repo,
                &row,
                &task,
                started,
                &mut recorded,
            )
            .await;
            (task.key, done)
        }
        Err(e) => (row.task_id.to_string(), Err(stop(e.message))),
    };
    let (merged, said) = match &done {
        Ok(None) => (true, format!("{key} is merged into {}.", row.target)),
        Ok(Some(left)) => (true, format!("{key} is merged into {}. {left}", row.target)),
        Err(e) => (false, format!("{key} is not merged. {}", e.why)),
    };
    let task = row.task_id.clone();
    let board = host.board.clone();
    let target = row.target.clone();
    let named = key.clone();
    blocking(move || {
        if let Err(e) = done {
            board
                .stop_merge(&id, &e.why, e.conflict)
                .map_err(board_error)?;
            if !recorded {
                record(
                    &ledger,
                    &repo,
                    &task,
                    &named,
                    &target,
                    started,
                    Outcome::Failed,
                );
            }
        }
        Ok(())
    })
    .await?;
    Ok(Some(Ended { key, merged, said }))
}

/// One row of the Ledger for a step (`ledger.rs`, the thirteenth moment).
fn record(
    ledger: &crate::recorder::Recorder,
    repo: &Path,
    task: &TaskId,
    key: &str,
    target: &str,
    started_at: Timestamp,
    outcome: Outcome,
) {
    let run = Run {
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
    };
    if let Err(e) = ledger.rows().store.append_run(&run) {
        tracing::warn!("a merge queue step could not be recorded in the ledger: {e}");
    }
}

/// Rebase, check and land one row. The answer is what is left to say about a merge that landed.
#[expect(
    clippy::too_many_arguments,
    reason = "one step's own facts, read together under its lock"
)]
async fn merge(
    host: &VerdictHost<'_>,
    checks: gates::Host,
    step: &str,
    repo: &Path,
    row: &QueuedMerge,
    task: &Task,
    started: Timestamp,
    recorded: &mut bool,
) -> Stepped<Option<String>> {
    unknot_stands(&host.root, task, row.note.as_deref())
        .await
        .map_err(|e| stop(e.message))?;
    let ready = {
        let _serial = host.serial.lock().await;
        let (git, board, orbit) = (host.git.clone(), host.board.clone(), host.orbit.clone());
        let (step, repo, row, task) = (
            step.to_string(),
            repo.to_path_buf(),
            row.clone(),
            task.clone(),
        );
        off_thread(move || prepare(&git, &board, &orbit, &step, &repo, &row, &task)).await?
    };
    let ledger = checks.recorder.clone();
    if !ready.landed {
        let of = task.clone();
        off_thread(move || {
            let none = checks
                .board
                .project_gates(&of.project_root)
                .map_err(stop)?
                .is_empty();
            if none {
                return Ok(());
            }
            gates::pass_now(&checks, &of).map_err(|why| stop(format!("{why}.")))
        })
        .await?;
    }
    let _serial = host.serial.lock().await;
    let (git, board, root) = (host.git.clone(), host.board.clone(), host.root.clone());
    let records = host.containers.dir.clone();
    let (step, row, id) = (step.to_string(), row.clone(), task.id.clone());
    let (landed, at, left) = off_thread(move || {
        land(
            &git, &board, &ledger, &root, &records, &step, &row, &id, ready, started,
        )
    })
    .await?;
    *recorded = landed;
    forget_removed_checkout(host, &at);
    arena::retire_losers(host, &at.id).await;
    left
}

async fn off_thread<T: Send + 'static>(
    work: impl FnOnce() -> Stepped<T> + Send + 'static,
) -> Stepped<T> {
    blocking(move || Ok(work()))
        .await
        .map_err(|e| stop(e.message))?
}

/// Put the row's branch on the target's newest commit, in the Task's own worktree.
fn prepare(
    git: &GitService,
    board: &Board,
    orbit_dir: &Path,
    step: &str,
    repo: &Path,
    row: &QueuedMerge,
    task: &Task,
) -> Stepped<Ready> {
    let pull = board
        .pull_request(&task.id)
        .map_err(stop)?
        .map(|pr| pr.state);
    if matches!(
        pull,
        Some(PullRequestState::Open | PullRequestState::Merged)
    ) {
        board.leave_merge_queue(step).map_err(stop)?;
        return Err("It has a pull request now, so its approval was taken out of the queue. Approve it again from Review.".into());
    }
    let project = Path::new(&task.project_root);
    let again = |e: CommandError| stop(e.message);
    if orbit::cut(git, board, orbit_dir, project, task)
        .map_err(again)?
        .is_some()
    {
        return Err(
            "Its work in Review is an Orbit run's candidate now. Approve that from Review.".into(),
        );
    }
    orbit::approval(orbit_dir, project, &task.id, None, row.note.as_deref()).map_err(again)?;

    let (Some(path), Some(branch)) = (&task.worktree, &task.branch) else {
        return Err("Its worktree or branch is no longer recorded.".into());
    };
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
    let ready = |tip: String, onto: String, landed| Ready {
        merge: VerdictMerge {
            repo: repo.to_path_buf(),
            path: Some(PathBuf::from(path)),
            branch: branch.clone(),
            source_tip: tip,
        },
        target: target.clone(),
        onto,
        landed,
    };
    if let (Some(tip), Some(before)) = (&row.tip, &row.onto) {
        if git.squash_landed(repo, before, tip).map_err(stop)? {
            return Ok(ready(tip.clone(), before.clone(), true));
        }
    }
    let worktree = Path::new(path);
    let status = git.status(worktree).map_err(stop)?;
    if let Some(operation) = status.operation_in_progress {
        return Err(Stopped {
            why: format!(
                "{operation} in its worktree. Finish it under Conflicts, then press Merge next."
            ),
            conflict: true,
        });
    }
    let (_, _, tip) = task_checkout(git, repo, path, branch).map_err(again)?;
    if row.tip.as_ref().is_some_and(|approved| *approved != tip) {
        return Err(
            "Its branch has moved since it was approved. Read it in Review and approve it again."
                .into(),
        );
    }
    if !status.files.is_empty() {
        // The checks would pass or fail on work that is not what lands.
        return Err(format!(
            "Its worktree has {} that no commit holds. Commit or remove them, then approve it again.",
            match status.files.len() {
                1 => "a file".to_string(),
                n => format!("{n} files"),
            }
        )
        .into());
    }
    let tip = if git.merge_base(repo, &onto, &tip).ok().as_ref() == Some(&onto) {
        tip
    } else {
        rebase(git, worktree, &onto, &target)?
    };
    board.note_merge(step, &tip, &onto).map_err(stop)?;
    Ok(ready(tip, onto, false))
}

/// Replay every commit of `worktree`'s branch on `onto`, and answer with its new tip.
fn rebase(git: &GitService, worktree: &Path, onto: &str, target: &str) -> Stepped<String> {
    let plan = git.rebase_plan(worktree, onto, None).map_err(stop)?;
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
            why: format!("Its rebase onto {target} stopped. Settle it under Conflicts, then press Merge next. Git said:\n{words}"),
            conflict: true,
        });
    }
    git.head_commit(worktree)
        .ok_or_else(|| "Its branch has no commit after the rebase.".into())
}

/// Squash the row and record the approval, in one board transaction. Answers whether git's
/// commit is recorded in the Ledger, the Task as it was, and what is left to say.
#[expect(
    clippy::too_many_arguments,
    reason = "`merge`'s, taken off the async thread"
)]
fn land(
    git: &GitService,
    board: &Board,
    ledger: &crate::recorder::Recorder,
    root: &Path,
    records: &Path,
    step: &str,
    row: &QueuedMerge,
    id: &TaskId,
    ready: Ready,
    started: Timestamp,
) -> Stepped<(bool, Task, Stepped<Option<String>>)> {
    let task = task_row(board, &project_key(root), id).map_err(|e| stop(e.message))?;
    crate::containers::quarantine(records, &task.id, task.thread_id.is_some())
        .map_err(|e| stop(e.message))?;
    let spec = match &task.spec_id {
        Some(id) => board.spec(id).map_err(stop)?.map(|spec| spec.slug),
        None => None,
    };
    let mut committed = false;
    let landed = board.land_merge(&task, step, row.note.as_deref(), tervin_core::now(), |current| {
        if !ready.landed {
            // Checked last, so what the checks passed on is what this commit holds.
            if git.head_commit(&ready.merge.repo).as_ref() != Some(&ready.onto)
                || destination(git, &ready.merge.repo).ok().as_ref() != Some(&ready.target)
            {
                return Err(WorkError::Invalid(format!(
                    "{} moved while its checks ran, so nothing was merged. Merge next puts it on the newest commit and checks it again.",
                    ready.target
                )));
            }
            squash_for_verdict(
                git,
                root,
                current,
                None,
                spec.as_deref(),
                &row.runtime,
                Some(&ready.merge.source_tip),
            )
            .map_err(|e| WorkError::Invalid(e.message))?;
        }
        committed = true;
        record(ledger, &ready.merge.repo, &current.id, &current.key, &ready.target, started, Outcome::Ok);
        Ok(())
    });
    let left = match landed {
        Err(e) => Err(stop(e)),
        Ok(_) => Ok(cleanup_approved(git, &ready.merge, records)
            .err()
            .map(|e| format!("Its cleanup is incomplete: {e}"))),
    };
    Ok((committed, task, left))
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
}

#[derive(Debug, Clone, Serialize)]
pub struct QueueView {
    pub rows: Vec<QueueRow>,
    /// How many checks this project has, which each merge from the queue runs.
    pub checks: usize,
}

pub fn list_queue(board: &Board, git: &GitService, root: &Path) -> Result<QueueView> {
    let project = project_key(root);
    let rows = board.merge_queue(&project).map_err(board_error)?;
    let running = |rows: &[QueuedMerge]| {
        rows.iter().any(|row| row.state == MergeState::Merging)
            && git
                .repo_root(root)
                .is_some_and(|repo| !matches!(hold(board, &repo), Ok(Held::Here(_))))
    };
    let running = running(&rows);
    let rows = rows
        .into_iter()
        .map(|row| {
            let task = task_row(board, &project, &row.task_id)?;
            let checks = match row.started_at {
                None => Vec::new(),
                Some(at) => board
                    .task_gates(&row.task_id)
                    .map_err(board_error)?
                    .into_iter()
                    .filter(|check| check.at >= at)
                    .collect(),
            };
            let (state, reason) = match row.state {
                MergeState::Merging if !running => (
                    MergeState::Stopped,
                    Some("Tervin ended during this step, and what it did last is not known here. Merge next looks at the branch and goes on from what git has.".to_string()),
                ),
                state => (state, row.reason),
            };
            Ok(QueueRow {
                task_id: row.task_id,
                key: task.key,
                title: task.title,
                state,
                reason,
                target: row.target,
                checks,
            })
        })
        .collect::<Result<_>>()?;
    Ok(QueueView {
        rows,
        checks: board.project_gates(&project).map_err(board_error)?.len(),
    })
}

/// The project's merge queue, in the order it merges.
#[tauri::command]
pub async fn merge_queue_list(state: State<'_, Arc<AppState>>) -> Result<QueueView> {
    let (board, git, root) = (state.work.clone(), state.git.clone(), state.project_root());
    blocking(move || list_queue(&board, &git, &root)).await
}

/// Merge the first of the queue. It answers once the step is started; [`EVENT`] says how it goes.
#[tauri::command]
pub async fn merge_queue_next(
    state: State<'_, Arc<AppState>>,
    app: tauri::AppHandle,
) -> Result<()> {
    let view = {
        let (board, git, root) = (state.work.clone(), state.git.clone(), state.project_root());
        blocking(move || list_queue(&board, &git, &root)).await?
    };
    let refused = match view.rows.first() {
        None => Some("Nothing is queued."),
        Some(row) if row.state == MergeState::Merging => Some("A merge is already running."),
        Some(_) => None,
    };
    if let Some(why) = refused {
        return Err(CommandError::new("merge_queue", why));
    }
    start(state.inner(), &app);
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
            rows.first()
                .is_some_and(|row| row.task_id == task.id && row.state == MergeState::Queued)
        });
    if first {
        start(state, app);
    }
}

fn start(state: &Arc<AppState>, app: &tauri::AppHandle) {
    let (state, app) = (Arc::clone(state), app.clone());
    let emit = move |said: Option<String>| {
        let _ = app.emit(EVENT, serde_json::json!({ "said": said }));
    };
    tauri::async_runtime::spawn(async move {
        let checks = gates::host(&state, {
            let emit = emit.clone();
            move || emit(None)
        });
        match step(&verdict_host(&state), checks).await {
            Ok(ended) => emit(ended.map(|ended| ended.said)),
            Err(e) => emit(Some(e.message)),
        }
    });
}
