//! Tasks a person chose to merge together (#829): their set lands whole or not at all.
//!
//! **Nothing here says two Tasks are independent.** [`look`] answers with what was seen: a
//! dependency the Board records, files both changed, and whether their branches merge in a trial.
//! Two that share no file can still break each other, which is what the checks on all of them
//! together are for.
//!
//! **No Task's branch or worktree is written before the set lands.** Each member becomes one commit
//! on the one before it in a scratch worktree, the project's checks run on the last, and the target
//! moves to that one by a single fast-forward inside the transaction that records every verdict.
//! Each row holds its commit before the checks start, so a set that landed as Tervin ended is
//! recorded next and never merged twice.

use super::*;
use crate::work::{own_checkout, TaskHold};
use git_service::InTurn;
use tervin_work::{GateResult, Isolation, MergeSet, ProjectGate};

/// What was seen of Tasks a person is thinking of merging together.
#[derive(Debug, Clone, Serialize)]
pub struct SetLook {
    /// The branch they would merge into.
    pub target: String,
    /// Each direct dependency the Board records between them.
    pub dependencies: Vec<Dependency>,
    /// The files more than one of them changed, committed or not.
    pub shared: Vec<SharedFile>,
    /// The first that does not merge after the ones before it, or `None` where all do.
    pub conflict: Option<Conflict>,
    /// The keys of those with a change no commit holds, which the trial did not see.
    pub uncommitted: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Dependency {
    pub key: String,
    pub waits_on: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct SharedFile {
    pub path: String,
    pub keys: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Conflict {
    pub key: String,
    pub after: Vec<String>,
    pub files: Vec<String>,
}

/// A set as Review draws it.
#[derive(Debug, Clone, Serialize)]
pub struct SetView {
    pub id: String,
    pub tasks: Vec<SetTask>,
}

#[derive(Debug, Clone, Serialize)]
pub struct SetTask {
    pub task_id: TaskId,
    pub key: String,
    pub approved: bool,
    /// `None` where the Task was deleted since.
    pub status: Option<TaskStatus>,
}

pub(super) fn views(board: &Board, project: &str, rows: &[QueuedMerge]) -> Result<Vec<SetView>> {
    let of = |set: MergeSet| {
        let tasks = set.tasks.into_iter().map(|(task_id, key)| {
            Ok(SetTask {
                approved: rows.iter().any(|row| row.task_id == task_id),
                status: board.task(&task_id).map_err(board_error)?.map(|t| t.status),
                task_id,
                key,
            })
        });
        let tasks = tasks.collect::<Result<_>>()?;
        Ok(SetView { id: set.id, tasks })
    };
    let sets = board.merge_sets(project).map_err(board_error)?;
    sets.into_iter().map(of).collect()
}

fn refuse(why: impl std::fmt::Display) -> CommandError {
    CommandError::new("merge_set", why)
}

fn repo_of(git: &GitService, root: &Path) -> Result<PathBuf> {
    git.repo_root(root)
        .ok_or_else(|| refuse("This project is not a Git repository."))
}

/// The Tasks named, where each could be a member of a new set.
fn chosen(
    board: &Board,
    git: &GitService,
    root: &Path,
    orbit_dir: &Path,
    ids: &[TaskId],
) -> Result<Vec<Task>> {
    let repo = repo_of(git, root)?;
    let project = project_key(root);
    let sets = board.merge_sets(&project).map_err(board_error)?;
    let mut tasks: Vec<Task> = Vec::new();
    for id in ids {
        let task = task_row(board, &project, id)?;
        let no = |why: &str| Err(refuse(format!("{} {why}", task.key)));
        if tasks.iter().any(|had| had.id == task.id) {
            return no("is named twice.");
        }
        if task.status != TaskStatus::InReview || task.archived_at.is_some() {
            return no("is not in Review.");
        }
        let Some((path, branch)) = own_checkout(&task)? else {
            return no("has no branch of its own to merge.");
        };
        task_checkout(git, &repo, path, branch)
            .map_err(|e| refuse(format!("{}: {}", task.key, e.message)))?;
        if sets.iter().any(|s| s.tasks.iter().any(|(of, _)| of == id)) {
            return no("is in a set already. Take that one apart first.");
        }
        let pull = board.pull_request(id).map_err(board_error)?;
        match pull.map(|pr| pr.state) {
            Some(PullRequestState::Open) => {
                return no("has an open pull request, so it merges on GitHub and not in a set.")
            }
            Some(PullRequestState::Merged) => {
                return no("has a pull request that is merged already.")
            }
            _ => {}
        }
        if orbit::cut(git, board, orbit_dir, root, &task)?.is_some() {
            return no("has Orbit's candidate in Review, which merges on its own.");
        }
        tasks.push(task);
    }
    if tasks.len() < 2 {
        return Err(refuse("A set needs two Tasks or more."));
    }
    Ok(tasks)
}

/// See [`SetLook`]. It moves no branch and writes no file in a checkout.
pub fn look(
    board: &Board,
    git: &GitService,
    root: &Path,
    orbit_dir: &Path,
    ids: &[TaskId],
) -> Result<SetLook> {
    let tasks = chosen(board, git, root, orbit_dir, ids)?;
    let repo = repo_of(git, root)?;
    let target = destination(git, &repo)?;
    let unread = |e: git_service::GitError| refuse(e);
    let onto = git.resolve_commit(&repo, "HEAD").map_err(unread)?;
    let (mut tips, mut uncommitted) = (Vec::new(), Vec::new());
    let mut changed: std::collections::BTreeMap<String, Vec<String>> = Default::default();
    for task in &tasks {
        let Some((path, branch)) = own_checkout(task)? else {
            return Err(refuse(format!("{} has no branch.", task.key)));
        };
        let (path, _, tip) = task_checkout(git, &repo, path, branch)?;
        tips.push(tip);
        if !git.status(&path).map_err(unread)?.files.is_empty() {
            uncommitted.push(task.key.clone());
        }
        for file in git.changed_paths(&path, Some(&onto)).map_err(unread)? {
            changed.entry(file).or_default().push(task.key.clone());
        }
    }
    let key = |id: &TaskId| {
        let task = tasks.iter().find(|task| task.id == *id);
        task.map(|task| task.key.clone()).unwrap_or_default()
    };
    let dependencies = board.dependencies_among(ids).map_err(board_error)?;
    let tips: Vec<&str> = tips.iter().map(String::as_str).collect();
    let conflict = match git.merges_in_turn(&repo, &onto, &tips).map_err(unread)? {
        InTurn::Merged(_) => None,
        InTurn::Conflict { at, files } => Some((at, files)),
    };
    Ok(SetLook {
        target,
        dependencies: dependencies
            .iter()
            .map(|(task, needed)| Dependency {
                key: key(task),
                waits_on: key(needed),
            })
            .collect(),
        shared: changed
            .into_iter()
            .filter(|(_, keys)| keys.len() > 1)
            .map(|(path, keys)| SharedFile { path, keys })
            .collect(),
        conflict: conflict.map(|(at, files)| Conflict {
            key: tasks[at].key.clone(),
            after: tasks[..at].iter().map(|task| task.key.clone()).collect(),
            files,
        }),
        uncommitted,
    })
}

/// The merge lock, held so that no step is part way through a row while a set changes.
fn still(board: &Board, git: &GitService, repo: &Path) -> Result<Held> {
    match hold(board, git, repo)? {
        Held::Elsewhere => Err(refuse(
            "A merge into this repository is running. Try again when it has ended.",
        )),
        held => Ok(held),
    }
}

/// Merge `ids` only together from now on. The caller holds `VerdictHost::serial`.
pub fn make(
    board: &Board,
    git: &GitService,
    root: &Path,
    orbit_dir: &Path,
    ids: &[TaskId],
) -> Result<()> {
    let _held = still(board, git, &repo_of(git, root)?)?;
    let tasks = chosen(board, git, root, orbit_dir, ids)?;
    for task in &tasks {
        refuse_landed(board, git, root, task)?;
    }
    board
        .make_merge_set(&project_key(root), &tasks)
        .map(drop)
        .map_err(board_error)
}

/// Take a set apart, so each approval in it merges on its own.
pub fn take_apart(board: &Board, git: &GitService, root: &Path, set: &str) -> Result<()> {
    let repo = repo_of(git, root)?;
    let _held = still(board, git, &repo)?;
    let project = project_key(root);
    let rows = board.merge_queue(&project).map_err(board_error)?;
    let mut rows = rows
        .iter()
        .filter(|row| row.set.as_deref() == Some(set))
        .peekable();
    if rows.peek().is_some() && rows.all(|row| !row.waits && landed(git, &repo, row)) {
        return Err(refuse(
            "This set is merged already, and Tervin ended before it could record that. Press Merge next, which records it.",
        ));
    }
    let merging: Vec<_> = board
        .merge_queue(&project)
        .map_err(board_error)?
        .into_iter()
        .filter(|row| row.set.as_deref() == Some(set) && row.state == MergeState::Merging)
        .collect();
    board.break_merge_set(&project, set).map_err(board_error)?;
    // A step that ended with its process can have left what its checks said of all of them.
    for row in merging {
        board.clear_task_gates(&row.task_id).map_err(board_error)?;
    }
    Ok(())
}

/// One Task of the set a step is merging.
struct Member {
    row: QueuedMerge,
    own: Placed,
    /// No other Tervin runs its agent meanwhile.
    _held: TaskHold,
}

impl Member {
    fn key(&self) -> &str {
        &self.own.task.key
    }

    /// Why it stopped its set, by its name: the reason is drawn on every row.
    fn stop(&self, e: impl Into<Stopped>) -> Stopped {
        let stopped = e.into();
        Stopped {
            why: format!("{}: {}", self.key(), stopped.why),
            ..stopped
        }
    }
}

fn keys(members: &[Member]) -> String {
    let keys: Vec<&str> = members.iter().map(Member::key).collect();
    keys.join(", ")
}

/// Every row of `head`'s set, with its Task. The step holds the rows.
fn members(board: &Board, project: &str, head: &QueuedMerge) -> Result<Vec<Member>> {
    let rows = board.merge_queue(project).map_err(board_error)?;
    let rows: Vec<_> = rows.into_iter().filter(|row| row.set == head.set).collect();
    if rows.is_empty() || rows.iter().any(|row| row.waits) {
        return Err(refuse(
            "An approval of this set was taken out as it began to merge.",
        ));
    }
    rows.into_iter()
        .map(|row| {
            Ok(Member {
                own: Placed {
                    task: task_row(board, project, &row.task_id)?,
                    candidate: None,
                },
                _held: hold_task(board, &row.task_id)?,
                row,
            })
        })
        .collect()
}

/// The step of a whole set, whose rows `id` holds. The caller holds the merge lock.
pub(super) async fn step(
    host: &VerdictHost<'_>,
    checks: gates::Host,
    find: FindBreaker,
    id: &str,
    repo: &Path,
    head: QueuedMerge,
    started: Timestamp,
) -> Result<Ended> {
    let (board, project, of) = (host.board.clone(), project_key(&host.root), head.clone());
    let read = blocking(move || members(&board, &project, &of)).await;
    let recorder = checks.recorder.clone();
    let mut tried = Vec::new();
    let (key, done) = match read {
        Ok(set) => {
            let named = |m: &Member| (m.row.task_id.clone(), m.key().to_owned());
            tried = set.iter().map(named).collect();
            let set = Arc::new(set);
            let done = merge(host, checks, find, id, repo, &set, started).await;
            let (board, git, at) = (host.board.clone(), host.git.clone(), repo.to_path_buf());
            let cleared = off_thread(move || {
                clear(&git, &at, &scratch_dir(&board)?);
                Ok(())
            });
            if let Err(e) = cleared.await {
                tracing::warn!("a set's scratch worktree was left behind: {}", e.why);
            }
            (keys(&set), done)
        }
        Err(e) => (head.task_id.to_string(), Err(stop(e.message))),
    };
    let target = &head.target;
    match done {
        Ok(left) => {
            let mut said = format!("{key} are merged into {target} together.");
            if !left.is_empty() {
                said = format!("{said} {}", left.join(" "));
            }
            Ok(Ended {
                key,
                merged: true,
                said,
            })
        }
        Err(stopped) => {
            let merged = stopped.landed;
            let (board, id, why) = (host.board.clone(), id.to_owned(), stopped.why.clone());
            let (repo, target, last) = (repo.to_path_buf(), target.clone(), why.clone());
            blocking(move || {
                if let Some((last, _)) = tried.last().filter(|_| !stopped.landed) {
                    // What this step's checks said was of all of them, and is in the reason.
                    let ran = board.task_gates(last).map_err(board_error)?;
                    if ran.iter().any(|check| check.at >= started) {
                        board.clear_task_gates(last).map_err(board_error)?;
                    }
                }
                for (task, key) in tried.iter().filter(|_| !stopped.landed) {
                    let run = run_of(&repo, task, key, &target, started, Outcome::Failed);
                    if let Err(e) = recorder.rows().store.append_run(&run) {
                        tracing::warn!("a set's step could not be recorded in the ledger: {e}");
                    }
                }
                board
                    .stop_merge(&id, &why, None, tervin_core::now())
                    .map_err(board_error)
            })
            .await?;
            let said = match merged {
                true => format!("{key}: {last}"),
                false => format!("{key} are not merged together. {last}"),
            };
            Ok(Ended { key, merged, said })
        }
    }
}

/// Where sets are put together, beside the board file.
fn scratch_dir(board: &Board) -> Stepped<PathBuf> {
    let dir = board
        .path()
        .ok_or_else(|| stop("This board has no folder to put the set together in."))?
        .with_extension("sets");
    std::fs::create_dir_all(&dir).map_err(stop)?;
    dir.canonicalize().map_err(stop)
}

/// Remove every scratch worktree of this repository, one that a step left as Tervin ended
/// included: the caller holds the merge lock, so none is in use. One that cannot be removed keeps
/// no later set from starting, because each step has a name of its own.
fn clear(git: &GitService, repo: &Path, dir: &Path) {
    let of = format!("{}.", repo_id(git, repo));
    let found = std::fs::read_dir(dir).into_iter().flatten().flatten();
    for entry in found.filter(|e| e.file_name().to_string_lossy().starts_with(&of)) {
        let at = entry.path();
        if let Err(e) = git.remove_worktree(repo, &at, true) {
            // Git keeps one it was still making locked, and its files are nobody's.
            let gone = std::fs::remove_dir_all(&at);
            tracing::warn!("{} was not removed by git ({e}): {gone:?}", at.display());
        }
    }
}

/// Whether every member's approval stands now, and what each is of.
async fn all_approved(
    host: &VerdictHost<'_>,
    step: &str,
    repo: &Path,
    set: &Arc<Vec<Member>>,
) -> Stepped<Vec<Approved>> {
    for member in set.iter() {
        refuse_resumed(host, &member.own.task).map_err(|e| member.stop(e))?;
    }
    let (git, board, orbit) = (host.git.clone(), host.board.clone(), host.orbit.clone());
    let (step, repo, set) = (step.to_owned(), repo.to_path_buf(), set.clone());
    off_thread(move || {
        set.iter()
            .map(|m| {
                approved(&git, &board, &orbit, &step, &repo, &m.row, &m.own).map_err(|e| m.stop(e))
            })
            .collect()
    })
    .await
}

async fn unknot_stands_for_all(host: &VerdictHost<'_>, set: &[Member]) -> Stepped<()> {
    for m in set {
        unknot_stands(&host.root, &m.own.task, m.row.note.as_deref())
            .await
            .map_err(|e| m.stop(e.message))?;
    }
    Ok(())
}

fn unmoved(set: &[Member], was: &[Approved], now: &[Approved]) -> Stepped<()> {
    for ((m, was), now) in set.iter().zip(was).zip(now) {
        if was.tip != now.tip || was.base != now.base {
            return Err(m.stop("Its branch moved during this step, so nothing was merged. Read it in Review and approve it again."));
        }
    }
    Ok(())
}

/// Put the set together, check it and land it. The answer is what is left to say.
async fn merge(
    host: &VerdictHost<'_>,
    checks: gates::Host,
    find: FindBreaker,
    step: &str,
    repo: &Path,
    set: &Arc<Vec<Member>>,
    started: Timestamp,
) -> Stepped<Vec<String>> {
    let recorder = checks.recorder.clone();
    let there = {
        let (git, repo, set) = (host.git.clone(), repo.to_path_buf(), set.clone());
        off_thread(move || Ok(set.iter().filter(|m| landed(&git, &repo, &m.row)).count())).await?
    };
    // Before anything that could stop the step: what git has done is only left to record.
    if there == set.len() {
        let _serial = host.serial.lock().await;
        return land(host, recorder, step, repo, set, None, started).await;
    }
    if there > 0 {
        return Err("The target holds some of this set and not the rest, so it was moved after they were merged. Take the set apart, then press Merge next for each.".into());
    }
    for m in set.iter() {
        SAID.lock().remove(&m.row.task_id);
    }
    unknot_stands_for_all(host, set).await?;
    // The branches as they are, before `cb` is asked about each: it can take half a minute.
    let found = {
        let _serial = host.serial.lock().await;
        all_approved(host, step, repo, set).await?
    };
    for m in set.iter() {
        let Some(dir) = breaker_dir(host, &m.own.task) else {
            continue;
        };
        let (recorder, task, find) = (recorder.clone(), m.own.task.clone(), find.clone());
        let words = off_thread(move || consult(&recorder.rows().store, &|| find(), &task, &dir))
            .await
            .map_err(|e| m.stop(e))?;
        if let Some(words) = words {
            said(&m.row.task_id, started, |said| said.breaker = Some(words));
            (checks.changed)();
        }
    }
    let ready = {
        let _serial = host.serial.lock().await;
        let now = all_approved(host, step, repo, set).await?;
        unmoved(set, &found, &now)?;
        let (git, board, recorder) = (host.git.clone(), host.board.clone(), recorder.clone());
        let (step, repo, set) = (step.to_owned(), repo.to_path_buf(), set.clone());
        off_thread(move || put_together(&git, &board, &recorder, &step, &repo, &set, &now, started))
            .await?
    };
    let ready = Arc::new(ready);
    let gates = {
        let (set, ready) = (set.clone(), ready.clone());
        let dir = set.last().map(|last| warden_dir(host, &last.row.task_id));
        off_thread(move || check(checks, &set, &ready.scratch, dir)).await?
    };
    let checked = (tervin_core::now(), gates);
    // Asked again: the checks can take an hour, or wait for a person.
    unknot_stands_for_all(host, set).await?;
    let _serial = host.serial.lock().await;
    let now = all_approved(host, step, repo, set).await?;
    unmoved(set, &found, &now)?;
    land(
        host,
        recorder,
        step,
        repo,
        set,
        Some((ready, checked)),
        started,
    )
    .await
}

/// When the checks ended, and which they were.
type Checked = (Timestamp, Vec<ProjectGate>);

/// A set as the commits that would land, the last of which holds all of them.
struct Together {
    scratch: PathBuf,
    target: String,
    onto: String,
    /// Each member's one commit, on the one before it.
    commits: Vec<String>,
    /// Where each member's branch is, which is what was approved.
    tips: Vec<String>,
}

#[expect(
    clippy::too_many_arguments,
    reason = "a step's own, taken off the async thread"
)]
fn put_together(
    git: &GitService,
    board: &Board,
    recorder: &crate::recorder::Recorder,
    step: &str,
    repo: &Path,
    set: &[Member],
    found: &[Approved],
    started: Timestamp,
) -> Stepped<Together> {
    let first = found.first().ok_or_else(|| stop("The set is empty."))?;
    let (target, onto) = (first.target.clone(), first.onto.clone());
    for (m, found) in set.iter().zip(found) {
        // They are read one after another, and the target can have moved in between.
        if found.onto != onto || found.target != target {
            return Err(format!("{target} moved as this set was read. Press Merge next.").into());
        }
        let store = &recorder.rows().store;
        let words = review_voice_run::standing(store, board, git, repo, &m.row, &found.tip, &onto)
            .map_err(|e| m.stop(e))?;
        said(&m.row.task_id, started, |said| said.voice = Some(words));
    }
    let tips: Vec<&str> = found.iter().map(|found| found.tip.as_str()).collect();
    let merged = git.merges_in_turn(repo, &onto, &tips).map_err(stop)?;
    let trees = match merged {
        InTurn::Merged(trees) => trees,
        InTurn::Conflict { at, files } => {
            let after = match at {
                0 => target,
                _ => format!("{target} with {}", keys(&set[..at])),
            };
            return Err(format!(
            "{} does not merge after {after}: both changed {}. Send one back with a note, or take the set apart and settle it on its own.",
            set[at].key(),
            files.join(", ")
        )
        .into());
        }
    };
    let dir = scratch_dir(board)?;
    clear(git, repo, &dir);
    let scratch = dir.join(format!("{}.{step}", repo_id(git, repo)));
    git.add_detached_worktree(repo, &scratch, &onto)
        .map_err(stop)?;
    let mut commits = Vec::new();
    for (m, tree) in set.iter().zip(&trees) {
        let task = &m.own.task;
        let spec = match &task.spec_id {
            Some(id) => board.spec(id).map_err(stop)?.map(|spec| spec.slug),
            None => None,
        };
        let message = SquashMessage {
            task_key: &task.key,
            task_title: &task.title,
            spec_slug: spec.as_deref(),
            runtime_id: &m.row.runtime,
        };
        // The files the trial came to and no others, whatever a hook writes meanwhile.
        let made = git.commit_tree(&scratch, tree, &message).map_err(|e| {
            m.stop(hook_changed(&e, false).unwrap_or_else(|| {
                format!("It could not be made one commit after the ones before it: {e}")
            }))
        })?;
        commits.push(made);
    }
    // A hook can leave files that no commit holds, and checks would pass or fail on those.
    clean(
        git,
        &scratch,
        "A hook of the project left it there as the set was put together",
    )?;
    let rows: Vec<_> = set
        .iter()
        .zip(found)
        .zip(&commits)
        .map(|((m, found), commit)| {
            let (id, commit) = (m.row.task_id.clone(), commit.clone());
            (id, found.tip.clone(), found.base.clone(), commit)
        })
        .collect();
    board.note_merge_set(step, &rows).map_err(stop)?;
    Ok(Together {
        scratch,
        target,
        onto,
        commits,
        tips: found.iter().map(|found| found.tip.clone()).collect(),
    })
}

/// Run the project's checks once, on the commit that holds every member, and answer with what they
/// were. They run as the last member's, and what they said is taken off it where they do not pass:
/// its card would draw a failure of all of them as its own.
fn check(
    checks: gates::Host,
    set: &[Member],
    scratch: &Path,
    dir: Option<PathBuf>,
) -> Stepped<Vec<ProjectGate>> {
    let (Some(last), Some(dir)) = (set.last(), dir) else {
        return Ok(Vec::new());
    };
    let board = checks.board.clone();
    let gates = board
        .project_gates(&last.own.task.project_root)
        .map_err(stop)?;
    let project = Path::new(&last.own.task.project_root);
    let warden = QueueStep::of(checks.warden_cli.as_deref(), project, dir);
    if gates.is_empty() && warden.is_none() {
        return Ok(gates);
    }
    let contained = |m: &&Member| m.own.task.isolation != Isolation::Worktree;
    if let Some(m) = set.iter().find(contained) {
        return Err(m.stop("Its agent works in a container, and this project's checks would run its code on this Mac. Take the set apart."));
    }
    let id = &last.row.task_id;
    let Err(why) = gates::pass_now(&checks, id, Some(scratch), warden.as_ref()) else {
        return Ok(gates);
    };
    let ran = board.task_gates(id).map_err(stop)?;
    let words = match ran.iter().find(|check| check.result != GateResult::Pass) {
        Some(check) => format!(
            "The check \"{}\" did not pass on all of them together: {}\n{}",
            check.name, check.said, check.output
        ),
        None => format!("On all of them together: {why}."),
    };
    Err(words.trim_end().into())
}

/// Move the target to the last commit and record every member, in one board transaction. `ready`
/// is `None` where the target holds the commits already and the board does not say so.
async fn land(
    host: &VerdictHost<'_>,
    ledger: Arc<crate::recorder::Recorder>,
    step: &str,
    repo: &Path,
    set: &Arc<Vec<Member>>,
    ready: Option<(Arc<Together>, Checked)>,
    started: Timestamp,
) -> Stepped<Vec<String>> {
    let (git, board) = (host.git.clone(), host.board.clone());
    let (records, step, repo) = (
        host.containers.dir.clone(),
        step.to_owned(),
        repo.to_path_buf(),
    );
    let of = set.clone();
    let done = off_thread(move || {
        land_now(
            &git, &board, &ledger, &records, &step, &repo, &of, ready, started,
        )
    })
    .await;
    if done.is_ok() {
        for m in set.iter() {
            forget_removed_checkout(host, &m.own.task);
            arena::retire_losers(host, &m.row.task_id).await;
        }
    }
    done
}

#[expect(
    clippy::too_many_arguments,
    reason = "`land`'s, taken off the async thread"
)]
fn land_now(
    git: &GitService,
    board: &Board,
    ledger: &crate::recorder::Recorder,
    records: &Path,
    step: &str,
    repo: &Path,
    set: &[Member],
    ready: Option<(Arc<Together>, Checked)>,
    started: Timestamp,
) -> Stepped<Vec<String>> {
    let mut committed = ready.is_none();
    let mut left = Vec::new();
    // By member: every commit its approval is of, for the last look at the reviews.
    let mut lines = Vec::new();
    // Each member's own commit, and the one its branch was at.
    let landing: Vec<(String, String)> = match &ready {
        Some((ready, _)) => {
            let commits = ready.commits.iter().cloned();
            commits.zip(ready.tips.iter().cloned()).collect()
        }
        None => {
            let rows = set.iter().map(|m| &m.row);
            rows.map(|row| (row.landing.clone().unwrap_or_default(), row.tip.clone()))
                .collect()
        }
    };
    let recorded = (|| {
        for m in set {
            let task = &m.own.task;
            crate::containers::quarantine(records, &task.id, task.thread_id.is_some())
                .map_err(|e| m.stop(e.message))?;
        }
        if let Some((ready, (checked, _))) = &ready {
            if let Some(last) = set.last() {
                // Another run of its own checks is of its own branch and not of the set.
                let ran = board.task_gates(&last.row.task_id).map_err(stop)?;
                if ran.iter().any(|check| check.at > *checked)
                    || !gates::still_passed(board, &last.own.task).map_err(stop)?
                {
                    return Err("The project's checks, or the work they passed on, changed since they ran. Merge next runs them again.".into());
                }
            }
            let store = &ledger.rows().store;
            for (m, (commit, tip)) in set.iter().zip(&landing) {
                let line = review_voice_run::approved_line(store, &m.row, commit)
                    .map_err(|e| m.stop(e))?;
                lines.push(line);
                let words =
                    review_voice_run::standing(store, board, git, repo, &m.row, tip, &ready.onto)
                        .map_err(|e| m.stop(e))?;
                said(&m.row.task_id, started, |said| said.voice = Some(words));
            }
        }
        let members: Vec<_> = set
            .iter()
            .map(|m| (&m.own.task, m.row.note.as_deref()))
            .collect();
        let gates = ready.as_ref().map(|(_, (_, gates))| gates.as_slice());
        board
            .land_merge_set(&members, gates, step, tervin_core::now(), |findings| {
                if let Some((ready, _)) = &ready {
                    // Asked last, where nothing can be kept until this commits (#829).
                    for ((m, line), found) in set.iter().zip(&lines).zip(findings) {
                        match found {
                            Ok(found) => review_voice_run::unblocked(line, &found)
                                .map_err(|why| WorkError::Invalid(m.stop(why).why))?,
                            Err(e) => said(&m.row.task_id, started, |said| {
                                said.voice = Some(format!("not read: {e}"))
                            }),
                        }
                    }
                    fast_forward(git, &ready.as_one(repo))
                        .map_err(|e| WorkError::Invalid(e.why))?;
                }
                committed = true;
                for (m, (commit, _)) in set.iter().zip(&landing) {
                    let run = run_of(
                        repo,
                        &m.row.task_id,
                        m.key(),
                        &m.row.target,
                        started,
                        Outcome::Ok,
                    );
                    if let Err(e) = record_landed(&ledger.rows().store, run, commit) {
                        left.push(format!("The Ledger could not record {}: {e}", m.key()));
                    }
                }
                Ok(())
            })
            .map_err(stop)
    })();
    if let Err(e) = recorded {
        if !committed {
            return Err(e);
        }
        let why = format!("Git has the merge, and the board could not record it. {} Merge next records it and merges nothing again.", e.why);
        left.insert(0, why);
        return Err(Stopped {
            landed: true,
            ..Stopped::from(left.join(" "))
        });
    }
    for (m, (_, tip)) in set.iter().zip(&landing) {
        let task = &m.own.task;
        left.extend(tools_said(&task.id).map(|words| format!("{}: {words}", task.key)));
        let merge = VerdictMerge {
            repo: repo.to_path_buf(),
            path: task.worktree.as_ref().map(PathBuf::from),
            branch: task.branch.clone().unwrap_or_default(),
            source_tip: tip.clone(),
        };
        if let Err(e) = cleanup_approved(git, &merge, records) {
            left.push(format!("{}: its cleanup is incomplete: {e}", task.key));
        }
        left.extend(on_its_host(git, board, repo, &task.id, &[tip]));
    }
    Ok(left)
}

impl Together {
    /// The last commit, as [`fast_forward`] lands one Task's.
    fn as_one(&self, repo: &Path) -> Ready {
        Ready {
            merge: VerdictMerge {
                repo: repo.to_path_buf(),
                path: Some(self.scratch.clone()),
                branch: String::new(),
                source_tip: String::new(),
            },
            commit: self.commits.last().cloned().unwrap_or_default(),
            target: self.target.clone(),
            onto: self.onto.clone(),
            tip: String::new(),
            candidate: None,
            landed: false,
        }
    }
}
