//! What Review's git sections read and write, and which checkouts they may touch
//! (spec 013).
//!
//! **A checkout is the project's own working tree or a worktree Tervin cut and still
//! holds, and nothing else.** Each is checked by git's answer rather than by its path
//! ([`git_service::GitService::is_checkout_of`]): a `.git` file an agent rewrote to point
//! somewhere else is not a checkout of this repository, and is left out. The commands that
//! call this are in [`crate::commands`].

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};

use git_service::GitService;
use serde::Serialize;
use tervin_core::ThreadId;
use tervin_work::{Role, Store as Board, Task, TaskFilter};

use crate::commands::{CommandError, Result};
use crate::state::AppState;

/// What this window's registries know, read before the hop onto the blocking pool.
#[derive(Default)]
pub struct Seen {
    /// Every worktree Tervin holds, with the Thread it was cut for.
    pub worktrees: Vec<(ThreadId, PathBuf)>,
    /// The Threads whose session another prompt can continue.
    pub live: HashSet<ThreadId>,
    /// The Threads whose session says a turn is running. Not every runtime says
    /// (`AgentSession::turn_active`), so absence is not idleness.
    pub busy: HashSet<ThreadId>,
    /// What each Thread this window holds runs, by the name the runtime calls itself.
    pub runtimes: HashMap<ThreadId, String>,
    /// The checkouts Orbit's candidates wait for their merge in, by Task. No Thread has them, and
    /// a conflict in one is settled here like any other.
    pub merging: Vec<(tervin_core::TaskId, PathBuf)>,
}

impl Seen {
    pub fn of(state: &AppState) -> Self {
        // One statement each, so no read of `threads` is still held when the next is taken: a
        // writer queued between two reads would wait on the first while the second waits on it.
        let live = crate::work::live_review_threads(&state.threads);
        let busy = state
            .threads
            .read()
            .iter()
            .filter(|(_, runtime)| runtime.session.turn_active())
            .map(|(id, _)| id.clone())
            .collect();
        let runtimes = crate::work::running_names(&state.threads);
        Self {
            worktrees: state
                .worktrees
                .read()
                .iter()
                .map(|(id, worktree)| (id.clone(), worktree.path.clone()))
                .collect(),
            live,
            busy,
            runtimes,
            merging: crate::orbit::merge_paths(&tervin_core::paths::data_dir().join("orbit")),
        }
    }
}

/// One checkout, and whose it is.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Checkout {
    /// The path the webview hands back to name this checkout; `None` is the project's own.
    pub root: Option<String>,
    pub task_key: Option<String>,
    pub task_id: Option<String>,
    /// The Role that Task holds now.
    pub role_name: Option<String>,
    pub thread_id: Option<String>,
    /// `None` where this window does not hold the Thread, so nothing here can say.
    pub runtime_name: Option<String>,
    /// Whether the Thread's session can take another prompt, as observed in this window.
    pub live: bool,
    #[serde(skip)]
    pub path: PathBuf,
    #[serde(skip)]
    pub ended: bool,
    #[serde(skip)]
    pub busy: bool,
}

/// This project's Tasks, archived ones included, and its Roles.
pub fn board_of(board: &Board, project_root: &Path) -> Result<(Vec<Task>, Vec<Role>)> {
    let key = crate::work::project_key(project_root);
    let unreadable = |e: tervin_work::WorkError| CommandError::new("board_unreadable", e);
    Ok((
        board
            .tasks(&TaskFilter {
                project_root: Some(key.clone()),
                include_archived: true,
                ..Default::default()
            })
            .map_err(unreadable)?,
        board.roles(&key).map_err(unreadable)?,
    ))
}

/// Every checkout of this project Review may touch, the project's own first.
pub fn checkouts(
    git: &GitService,
    board: &Board,
    project_root: &Path,
    seen: &Seen,
) -> Result<Vec<Checkout>> {
    Ok(survey(git, board, project_root, seen)?.0)
}

/// [`checkouts`], and this project's Tasks whose worktree is not one, so a report that
/// leaves one out says so.
fn survey(
    git: &GitService,
    board: &Board,
    project_root: &Path,
    seen: &Seen,
) -> Result<(Vec<Checkout>, Vec<Unread>)> {
    // Around the project, because `core.worktree` can have git name a directory elsewhere.
    let Some(repo) = git.repo_root(project_root).filter(|repo| {
        matches!(
            (project_root.canonicalize(), repo.canonicalize()),
            (Ok(project), Ok(repo)) if project.starts_with(&repo)
        )
    }) else {
        return Ok((Vec::new(), Vec::new()));
    };
    let mut unread = Vec::new();
    let (tasks, roles) = board_of(board, project_root)?;
    let mut out = vec![Checkout {
        root: None,
        task_key: None,
        task_id: None,
        role_name: None,
        thread_id: None,
        runtime_name: None,
        live: false,
        path: repo.clone(),
        ended: false,
        busy: false,
    }];
    for (thread, path) in &seen.worktrees {
        let shown = path.display().to_string();
        let task = tasks.iter().find(|t| {
            t.worktree.as_deref() == Some(shown.as_str()) || t.thread_id.as_ref() == Some(thread)
        });
        let found = Checkout {
            task_key: task.map(|t| t.key.clone()),
            task_id: task.map(|t| t.id.to_string()),
            role_name: task
                .and_then(|t| t.role_id.as_ref())
                .and_then(|id| roles.iter().find(|r| &r.id == id))
                .map(|r| r.name.clone()),
            thread_id: Some(thread.to_string()),
            runtime_name: seen.runtimes.get(thread).cloned(),
            live: seen.live.contains(thread),
            path: path.clone(),
            busy: seen.busy.contains(thread),
            ended: task.is_some_and(|t| t.status.is_terminal()),
            root: Some(shown),
        };
        if git.is_checkout_of(path, &repo) {
            out.push(found);
        } else if task.is_some() && !found.ended {
            unread.push(Unread {
                checkout: found,
                why: "Git does not read it as a copy of this project's repo.".into(),
            });
        }
    }
    for (id, path) in &seen.merging {
        let Some(task) = tasks.iter().find(|task| task.id == *id) else {
            continue;
        };
        if git.is_checkout_of(path, &repo) {
            out.push(Checkout {
                root: Some(path.display().to_string()),
                task_key: Some(task.key.clone()),
                task_id: Some(task.id.to_string()),
                role_name: None,
                thread_id: None,
                runtime_name: None,
                live: false,
                path: path.clone(),
                ended: task.status.is_terminal(),
                busy: false,
            });
        }
    }
    // A registry is a hash map; the list a person reads keeps one order.
    out[1..].sort_by(|a, b| (&a.task_key, &a.root).cmp(&(&b.task_key, &b.root)));
    Ok((out, unread))
}

/// The checkout `root` names exactly, or a refusal. A directory inside one is not one.
pub fn checkout(
    git: &GitService,
    board: &Board,
    project_root: &Path,
    seen: &Seen,
    root: Option<&str>,
) -> Result<Checkout> {
    checkouts(git, board, project_root, seen)?
        .into_iter()
        .find(|c| c.root.as_deref() == root)
        .ok_or_else(|| {
            CommandError::new(
                "outside_project",
                match root {
                    None => "The open project is not a Git repository.".to_string(),
                    Some(root) => {
                        format!("{root} is not a copy of this project's repo that Tervin holds.")
                    }
                },
            )
        })
}

/// One path changed in more than one checkout.
#[derive(Debug, Serialize)]
pub struct OverlapRow {
    pub path: String,
    pub changed_in: Vec<Checkout>,
}

#[derive(Debug, Serialize)]
pub struct Unread {
    pub checkout: Checkout,
    pub why: String,
}

#[derive(Debug, Serialize)]
pub struct OverlapReport {
    pub observed_at: tervin_core::Timestamp,
    pub rows: Vec<OverlapRow>,
    /// Checkouts git could not be asked about, so a short list is not read as a whole one.
    pub unread: Vec<Unread>,
}

/// One checkout with something to settle.
#[derive(Debug, Serialize)]
pub struct ConflictRow {
    pub checkout: Checkout,
    pub conflicts: git_service::Conflicts,
}

#[derive(Debug, Serialize)]
pub struct ConflictReport {
    pub checkouts: Vec<ConflictRow>,
    pub unread: Vec<Unread>,
}

/// What is unmerged in every checkout, and every merge or rebase left partway.
pub fn conflicts(
    git: &GitService,
    board: &Board,
    project_root: &Path,
    seen: &Seen,
) -> Result<ConflictReport> {
    let (found, unread) = survey(git, board, project_root, seen)?;
    let mut report = ConflictReport {
        checkouts: Vec::new(),
        unread,
    };
    for checkout in found {
        match git.conflicts(&checkout.path) {
            Ok(found) if found.files.is_empty() && found.operation.is_none() => {}
            Ok(conflicts) => report.checkouts.push(ConflictRow {
                checkout,
                conflicts,
            }),
            Err(e) => report.unread.push(Unread {
                why: e.to_string(),
                checkout,
            }),
        }
    }
    Ok(report)
}

/// The commits the graph draws at most, and the lines blame does.
const GRAPH_LIMIT: usize = 500;
const BLAME_LIMIT: usize = 5_000;

/// A Task this board holds that a commit's own message names. `merge_squash` writes such a
/// message, and so can anyone: it is what the commit says, not what Tervin saw happen.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CommitRecord {
    pub task_key: String,
    /// The Role that Task holds now.
    pub role_name: Option<String>,
    /// The runtime's configured id, from the trailer.
    pub runtime_id: String,
    /// The newest Run recorded for that Task, where there is one.
    pub run_id: Option<String>,
}

/// Reads commits against the board, asking for each Task's newest Run once.
struct Records<'a> {
    tasks: Vec<Task>,
    roles: Vec<Role>,
    runs: &'a block_engine::Store,
    newest: HashMap<String, Option<String>>,
}

impl Records<'_> {
    fn of(&mut self, commit: &git_service::GraphCommit) -> Result<Option<CommitRecord>> {
        let (Some(runtime_id), Some((key, _))) =
            (&commit.runtime_id, commit.subject.split_once(": "))
        else {
            return Ok(None);
        };
        let Some(task) = self.tasks.iter().find(|t| t.key == key) else {
            return Ok(None);
        };
        let run_id = match self.newest.get(key) {
            Some(run) => run.clone(),
            None => {
                let run = crate::work::newest_work(self.runs, &task.id)?
                    .map(|sealed| sealed.run.id.to_string());
                self.newest.insert(key.to_string(), run.clone());
                run
            }
        };
        Ok(Some(CommitRecord {
            task_key: key.to_string(),
            role_name: task
                .role_id
                .as_ref()
                .and_then(|id| self.roles.iter().find(|r| &r.id == id))
                .map(|r| r.name.clone()),
            runtime_id: runtime_id.clone(),
            run_id,
        }))
    }
}

fn records<'a>(
    board: &Board,
    project_root: &Path,
    runs: &'a block_engine::Store,
) -> Result<Records<'a>> {
    let (tasks, roles) = board_of(board, project_root)?;
    Ok(Records {
        tasks,
        roles,
        runs,
        newest: HashMap::new(),
    })
}

#[derive(Debug, Serialize)]
pub struct GraphRow {
    #[serde(flatten)]
    pub commit: git_service::GraphCommit,
    pub record: Option<CommitRecord>,
}

/// Where one checkout stands.
#[derive(Debug, Serialize)]
pub struct GraphTip {
    pub sha: String,
    pub checkout: Checkout,
}

#[derive(Debug, Serialize)]
pub struct GraphReport {
    /// One lane each: the project's own checkout, then every live Task's.
    pub tips: Vec<GraphTip>,
    pub rows: Vec<GraphRow>,
    /// There are older commits than the rows.
    pub capped: bool,
}

/// The history behind the project and every live Task.
pub fn graph(
    git: &GitService,
    board: &Board,
    runs: &block_engine::Store,
    project_root: &Path,
    seen: &Seen,
) -> Result<GraphReport> {
    let found = checkouts(git, board, project_root, seen)?;
    let Some(root) = found.first().map(|c| c.path.clone()) else {
        return Err(CommandError::new(
            "no_repo",
            "The open project is not a Git repository.",
        ));
    };
    let tips: Vec<GraphTip> = found
        .into_iter()
        .filter(|c| !c.ended)
        // A checkout with no commit yet has no lane.
        .filter_map(|checkout| {
            let sha = git.resolve_commit(&checkout.path, "HEAD").ok()?;
            Some(GraphTip { sha, checkout })
        })
        .collect();
    let shas: Vec<String> = tips.iter().map(|t| t.sha.clone()).collect();
    let mut commits = git.graph(&root, &shas, GRAPH_LIMIT + 1)?;
    let capped = commits.len() > GRAPH_LIMIT;
    commits.truncate(GRAPH_LIMIT);
    let mut records = records(board, project_root, runs)?;
    Ok(GraphReport {
        tips,
        rows: commits
            .into_iter()
            .map(|commit| {
                Ok(GraphRow {
                    record: records.of(&commit)?,
                    commit,
                })
            })
            .collect::<Result<_>>()?,
        capped,
    })
}

#[derive(Debug, Serialize)]
pub struct BlameRow {
    pub commit: git_service::GraphCommit,
    pub record: Option<CommitRecord>,
    /// 1-based, in the file as last committed.
    pub start: usize,
    pub lines: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct BlameReport {
    pub rows: Vec<BlameRow>,
    pub binary: bool,
    /// The file has more lines than the rows.
    pub capped: bool,
}

/// Who last changed each line of `path`, as `checkout`'s HEAD has it.
pub fn blame(
    git: &GitService,
    board: &Board,
    runs: &block_engine::Store,
    project_root: &Path,
    checkout: &Checkout,
    path: &str,
) -> Result<BlameReport> {
    let found = git.blame(&checkout.path, path, BLAME_LIMIT)?;
    let mut records = records(board, project_root, runs)?;
    Ok(BlameReport {
        rows: found
            .groups
            .into_iter()
            .map(|group| {
                Ok(BlameRow {
                    record: records.of(&group.commit)?,
                    commit: group.commit,
                    start: group.start,
                    lines: group.lines,
                })
            })
            .collect::<Result<_>>()?,
        binary: found.binary,
        capped: found.capped,
    })
}

/// Refused while the agent in this checkout says it is mid-turn: what it is about to write
/// was worked out from the files as they are.
pub(crate) fn not_mid_turn(checkout: &Checkout) -> Result<()> {
    if checkout.busy {
        return Err(CommandError::new(
            "thread_busy",
            "The agent in this copy of the repo is in the middle of a turn. Wait for it to finish, or stop it.",
        ));
    }
    Ok(())
}

/// Where `checkout`'s checkpoints are kept. Only a copy Tervin cut for a Thread has any: the
/// project directory is the person's, and nothing Tervin may put back.
fn checkpoint_store(checkout: &Checkout) -> Result<std::path::PathBuf> {
    checkout
        .root
        .as_ref()
        .and(checkout.thread_id.as_deref())
        .and_then(crate::checkpoints::store)
        .ok_or_else(|| {
            CommandError::new(
                "outside_project",
                "Tervin keeps checkpoints of an agent's copy of the repo, and not of your project directory.",
            )
        })
}

/// The newest of `checkout`'s checkpoints, newest first.
pub fn checkpoints(git: &GitService, checkout: &Checkout) -> Result<Vec<git_service::Checkpoint>> {
    let store = checkpoint_store(checkout)?;
    Ok(git.checkpoints(&store, crate::checkpoints::LISTED)?)
}

/// Put `checkout`'s files back as checkpoint `sha` holds them, answering with the checkpoint
/// of what was there before. Refused while `running` says an agent process is alive for the
/// Thread, asked once its gate is held: not every runtime says when a turn is in flight
/// (Claude takes a prompt mid-answer), and a process that is not running writes nothing.
pub fn checkpoint_restore(
    git: &GitService,
    checkout: &Checkout,
    project: &Path,
    sha: &str,
    running: impl Fn(&tervin_core::ThreadId) -> bool,
) -> Result<String> {
    let store = checkpoint_store(checkout)?;
    // A project opened at a Thread's worktree is the person's directory, whatever cut it.
    // Or opened anywhere inside it: a restore writes the whole worktree.
    if matches!((checkout.path.canonicalize(), project.canonicalize()), (Ok(a), Ok(b)) if b.starts_with(&a))
    {
        return Err(CommandError::new(
            "outside_project",
            "This copy of the repo is open as your project, and Tervin does not restore your project directory.",
        ));
    }
    not_mid_turn(checkout)?;
    let thread =
        tervin_core::ThreadId::from_external(checkout.thread_id.clone().unwrap_or_default());
    let gate = crate::checkpoints::held(thread.as_str());
    let _held = gate.blocking_lock();
    if running(&thread) {
        return Err(CommandError::new(
            "thread_busy",
            "An agent is running in this copy of the repo. Stop it first, so nothing writes there while its files are put back.",
        ));
    }
    // Counted on both sides of the writes, whether or not they all succeed: a command that ended
    // before either left files that are not there now. A restore refused first counts nothing.
    let wrote = std::cell::Cell::new(false);
    let writing = || {
        wrote.set(true);
        crate::checkpoints::restoring(thread.as_str());
    };
    let restored = git.restore_checkpoint(&store, &checkout.path, sha, &writing);
    if wrote.get() {
        crate::checkpoints::restoring(thread.as_str());
    }
    Ok(restored?)
}

/// What the commits of `checkout`'s change reach, per Proofmesh (#340).
///
/// The change is what an agent's copy has committed since it forked from the project's
/// checkout, or what the project's branch has committed past its upstream. Proofmesh reads
/// commits, so what is uncommitted is said to be left out, never counted as nothing.
pub fn reach(
    git: &GitService,
    proofmesh: &crate::proofmesh::Proofmesh,
    project_root: &Path,
    checkout: &Checkout,
) -> Result<crate::proofmesh::Reach> {
    let (base, head) = range(git, project_root, checkout)?;
    // Proofmesh's own `git diff` reads the repository's textconv, so a program a cloned
    // repository names would run on this press. The project's checkout is the one Proofmesh
    // reads; the copy's worktree configuration is checked too.
    let mut named = git.repository_diff_programs(project_root)?;
    named.extend(git.repository_diff_programs(&checkout.path)?);
    named.sort();
    named.dedup();
    if !named.is_empty() {
        return Err(CommandError::new(
            "repository_programs",
            format!(
                "This repository's own configuration names a diff program ({}), and Proofmesh would run it while it compares the commits. Remove the setting to check what this change reaches.",
                named.join(", ")
            ),
        ));
    }
    let mut reach = proofmesh
        .reach(project_root, &base, &head)
        .map_err(|e| CommandError::new("proofmesh", e))?;
    reach.uncommitted = !git.changed_paths(&checkout.path, None)?.is_empty();
    Ok(reach)
}

/// The commits a checkout's change is: from where it forked to its HEAD.
fn range(git: &GitService, project_root: &Path, checkout: &Checkout) -> Result<(String, String)> {
    let head = git.resolve_commit(&checkout.path, "HEAD")?;
    let base = match checkout.root {
        Some(_) => git.merge_base(
            project_root,
            &head,
            &git.resolve_commit(project_root, "HEAD")?,
        )?,
        None => {
            let upstream = git
                .resolve_commit(project_root, "@{upstream}")
                .map_err(|_| {
                    CommandError::new(
                        "no_base",
                        "Your branch has no upstream, so there is no base to compare it with.",
                    )
                })?;
            git.merge_base(project_root, &head, &upstream)?
        }
    };
    if base == head {
        return Err(CommandError::new(
            "nothing_committed",
            "Nothing is committed here past where it forked. Proofmesh reads commits, so uncommitted work is not checked until it is committed.",
        ));
    }
    Ok((base, head))
}

/// What a Task's branch is rebased onto: the commit the project's own checkout stands on,
/// found here and never taken from the window. Only a copy Tervin cut is rebased.
fn rebase_target(git: &GitService, project_root: &Path, checkout: &Checkout) -> Result<String> {
    if checkout.root.is_none() {
        return Err(CommandError::new(
            "outside_project",
            "Tervin rebases an agent's copy of the repo, and not your project directory.",
        ));
    }
    not_mid_turn(checkout)?;
    Ok(git.resolve_commit(project_root, "HEAD")?)
}

/// What rebasing `checkout`'s branch onto the project would replay under `steps`.
pub fn rebase_plan(
    git: &GitService,
    project_root: &Path,
    checkout: &Checkout,
    steps: Option<&[git_service::RebaseStep]>,
) -> Result<git_service::RebasePlan> {
    let target = rebase_target(git, project_root, checkout)?;
    Ok(git.rebase_plan(&checkout.path, &target, steps)?)
}

/// Run `steps`, where they still come to the command line that was `shown`.
pub fn rebase_run(
    git: &GitService,
    project_root: &Path,
    checkout: &Checkout,
    steps: &[git_service::RebaseStep],
    shown: &str,
) -> Result<git_service::Rebased> {
    let target = rebase_target(git, project_root, checkout)?;
    Ok(git.rebase_run(&checkout.path, &target, steps, shown)?)
}

/// Put a stash's changes into `checkout`, and with `pop` take it off the list once they
/// are all there.
pub fn stash_apply(git: &GitService, checkout: &Checkout, sha: &str, pop: bool) -> Result<()> {
    not_mid_turn(checkout)?;
    if pop {
        git.stash_pop(&checkout.path, sha)?;
    } else {
        git.stash_apply(&checkout.path, sha)?;
    }
    Ok(())
}

/// Take a stash off the list, where the person was asked and said yes.
pub fn stash_drop(git: &GitService, checkout: &Checkout, sha: &str, confirm: bool) -> Result<()> {
    if !confirm {
        return Err(CommandError::new(
            "unconfirmed",
            "A stash is dropped only once that has been confirmed.",
        ));
    }
    Ok(git.stash_drop(&checkout.path, sha)?)
}

/// Which paths are changed in more than one checkout, per git rather than per recorded
/// event, so an agent's edit through a shell command counts.
///
/// A Task that is Done or Cancelled is left out: nothing of it is going to be merged.
pub fn overlap(
    git: &GitService,
    board: &Board,
    project_root: &Path,
    seen: &Seen,
) -> Result<OverlapReport> {
    let mut by_path: BTreeMap<String, Vec<Checkout>> = BTreeMap::new();
    let (found, mut unread) = survey(git, board, project_root, seen)?;
    let project = found.first().map(|c| c.path.clone());
    for checkout in found.into_iter().filter(|c| !c.ended) {
        let base = match (&checkout.root, &project) {
            (Some(_), Some(project)) => git.resolve_commit(project, "HEAD").map(Some),
            _ => Ok(None),
        };
        match base.and_then(|base| git.changed_paths(&checkout.path, base.as_deref())) {
            Ok(paths) => {
                for path in paths {
                    by_path.entry(path).or_default().push(checkout.clone());
                }
            }
            Err(e) => unread.push(Unread {
                why: e.to_string(),
                checkout,
            }),
        }
    }
    Ok(OverlapReport {
        observed_at: tervin_core::now(),
        rows: by_path
            .into_iter()
            .filter(|(_, changed_in)| changed_in.len() > 1)
            .map(|(path, changed_in)| OverlapRow { path, changed_in })
            .collect(),
        unread,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    fn git(dir: &Path, args: &[&str]) -> String {
        let out = Command::new("git")
            .args([
                "-c",
                "user.name=t",
                "-c",
                "user.email=t@t",
                "-c",
                "commit.gpgsign=false",
            ])
            .args(args)
            .current_dir(dir)
            .output()
            .expect("git");
        assert!(
            out.status.success(),
            "git {args:?}: {}",
            String::from_utf8_lossy(&out.stderr)
        );
        String::from_utf8(out.stdout).unwrap().trim().to_string()
    }

    fn at(path: &Path, root: Option<&str>) -> Checkout {
        Checkout {
            root: root.map(str::to_string),
            task_key: None,
            task_id: None,
            role_name: None,
            thread_id: None,
            runtime_name: None,
            live: false,
            path: path.to_path_buf(),
            ended: false,
            busy: false,
        }
    }

    /// P1-1 of review round 1: Proofmesh's `git diff` reads the repository's own textconv,
    /// so a cloned repository could have a press of Reach run its script.
    #[test]
    fn reach_refuses_a_repository_that_names_its_own_diff_program() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let project = dir.path().join("p");
        std::fs::create_dir(&project).unwrap();
        git(&project, &["init", "-q", "-b", "main"]);
        std::fs::write(project.join(".gitattributes"), "*.conv diff=conv\n").unwrap();
        git(&project, &["add", "."]);
        git(&project, &["commit", "-q", "-m", "fork"]);
        let copy = dir.path().join("copy");
        git(
            &project,
            &[
                "worktree",
                "add",
                "-q",
                "-b",
                "tervin/a",
                copy.to_str().unwrap(),
            ],
        );
        std::fs::write(copy.join("a.conv"), "x\n").unwrap();
        git(&copy, &["add", "."]);
        git(&copy, &["commit", "-q", "-m", "agent"]);

        let program = dir.path().join("proofmesh");
        let root = project.canonicalize().unwrap();
        crate::proofmesh::tests::listing(dir.path(), &[("repo_a", "p", &root, false)]);
        std::fs::write(
            &program,
            format!(
                "#!/bin/sh\ncd \"$(dirname \"$0\")\"\necho \"$1\" >> ran\n{}\nif [ \"$1\" = repo ]; then cat repos; exit 0; fi\nexit 2\n",
                crate::proofmesh::tests::LISTS
            ),
        )
        .unwrap();
        std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
        let proofmesh = crate::proofmesh::Proofmesh::scripted(program);
        let service = GitService::new();
        let agent = at(&copy, Some(copy.to_str().unwrap()));
        let ran = || std::fs::read_to_string(dir.path().join("ran")).unwrap_or_default();

        for key in ["diff.conv.textconv", "diff.conv.command"] {
            git(&project, &["config", "--local", key, "./conv.sh"]);
            let refused = reach(&service, &proofmesh, &project, &agent).unwrap_err();
            assert_eq!(refused.code, "repository_programs");
            assert!(refused.message.contains(key), "{}", refused.message);
            assert_eq!(ran(), "", "Proofmesh was started");
            git(&project, &["config", "--local", "--unset", key]);
        }
        // Without one, Proofmesh is asked.
        assert!(reach(&service, &proofmesh, &project, &agent).is_err());
        assert!(ran().contains("completeness"), "{}", ran());
    }

    #[test]
    fn a_change_is_its_commits_since_it_forked_from_the_project_or_its_upstream() {
        let dir = tempfile::tempdir().unwrap();
        let project = dir.path().join("p");
        std::fs::create_dir(&project).unwrap();
        git(&project, &["init", "-q", "-b", "main"]);
        git(&project, &["commit", "-q", "--allow-empty", "-m", "fork"]);
        let fork = git(&project, &["rev-parse", "HEAD"]);
        let copy = dir.path().join("copy");
        git(
            &project,
            &[
                "worktree",
                "add",
                "-q",
                "-b",
                "tervin/a",
                copy.to_str().unwrap(),
            ],
        );
        // The project moves on after the fork; the base stays where the copy forked.
        git(&project, &["commit", "-q", "--allow-empty", "-m", "later"]);
        let service = GitService::new();
        let agent = at(&copy, Some(copy.to_str().unwrap()));
        assert_eq!(
            range(&service, &project, &agent).unwrap_err().code,
            "nothing_committed"
        );
        git(&copy, &["commit", "-q", "--allow-empty", "-m", "agent"]);
        let head = git(&copy, &["rev-parse", "HEAD"]);
        assert_eq!(
            range(&service, &project, &agent).unwrap(),
            (fork.clone(), head)
        );

        let own = at(&project, None);
        assert_eq!(range(&service, &project, &own).unwrap_err().code, "no_base");
        git(&project, &["branch", "-q", "--set-upstream-to=tervin/a"]);
        let mine = git(&project, &["rev-parse", "HEAD"]);
        assert_eq!(range(&service, &project, &own).unwrap(), (fork, mine));
    }
}
