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
    /// What each Thread this window holds runs, by the name the runtime calls itself.
    pub runtimes: HashMap<ThreadId, String>,
}

impl Seen {
    pub fn of(state: &AppState) -> Self {
        let names = crate::commands::runtime_display_names(&state.agents.read());
        Self {
            worktrees: state
                .worktrees
                .read()
                .iter()
                .map(|(id, worktree)| (id.clone(), worktree.path.clone()))
                .collect(),
            live: crate::work::live_review_threads(&state.threads),
            runtimes: state
                .threads
                .read()
                .iter()
                .map(|(id, runtime)| {
                    let id_of = &runtime.runtime_id;
                    (id.clone(), names.get(id_of).unwrap_or(id_of).to_string())
                })
                .collect(),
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
    let Some(repo) = git.repo_root(project_root) else {
        return Ok(Vec::new());
    };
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
    }];
    for (thread, path) in &seen.worktrees {
        if !git.is_checkout_of(path, &repo) {
            continue;
        }
        let shown = path.display().to_string();
        let task = tasks.iter().find(|t| {
            t.worktree.as_deref() == Some(shown.as_str()) || t.thread_id.as_ref() == Some(thread)
        });
        out.push(Checkout {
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
            ended: task.is_some_and(|t| t.status.is_terminal()),
            root: Some(shown),
        });
    }
    // A registry is a hash map; the list a person reads keeps one order.
    out[1..].sort_by(|a, b| (&a.task_key, &a.root).cmp(&(&b.task_key, &b.root)));
    Ok(out)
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
    let mut report = ConflictReport {
        checkouts: Vec::new(),
        unread: Vec::new(),
    };
    for checkout in checkouts(git, board, project_root, seen)? {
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
    let mut unread = Vec::new();
    let found = checkouts(git, board, project_root, seen)?;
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
