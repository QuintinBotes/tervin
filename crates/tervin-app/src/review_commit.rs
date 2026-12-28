//! The person's own commit and push from Review, a comparison with any commit, and an
//! edited run of lines (#988, #1016). What git runs, and what each is held to, is `git_service::publish`.
//!
//! **A commit and a push are a person's press.** Only a workspace window can call the commands
//! here, and `a_commit_and_a_push_are_reached_only_from_the_window` holds that no trigger,
//! routine, agent, MCP tool or control-socket verb names what is behind them. Each goes past
//! publish-guard where it is installed and past Tervin Rules, as the person's own command, and
//! each that ran is one Run in the Ledger.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use block_engine::run::{Actor, Gate, Outcome, Run};
use block_engine::sidecar_file::quote;
use git_service::publish::PRESS_LIMIT;
use git_service::{Committed, Compared, GitService, Identity, PushOffer, Pushed, Staged, StagedId};
use serde::Serialize;
use tauri::State;
use tervin_core::{RunId, ThreadId, Timestamp};

use crate::commands::{
    at_checkout, blocking, in_checkout, review_root, review_scope, within_scope, CommandError,
    Result,
};
use crate::review_git::{not_mid_turn, Checkout};
use crate::state::AppState;
use crate::work::project_key;

/// What is staged, and who git would name as its author.
#[derive(Debug, Serialize)]
pub struct CommitView {
    /// The checkout this was read in, which a press sends back.
    pub at: PathBuf,
    #[serde(flatten)]
    pub staged: Staged,
    pub identity: Identity,
}

/// Where a push goes, and the command line a press puts to Rules and runs.
#[derive(Debug, Serialize)]
pub struct PushView {
    /// As [`CommitView::at`].
    pub at: PathBuf,
    pub offer: PushOffer,
    pub command: String,
}

/// `git args` as a shell would be given it, for Rules and publish-guard to read and a person to see.
fn line(args: &[String]) -> String {
    std::iter::once("git".to_string())
        .chain(args.iter().map(|word| quote(word)))
        .collect::<Vec<_>>()
        .join(" ")
}

/// What a press goes past and is recorded in, handed in so a test needs no window.
pub struct Presses {
    pub git: GitService,
    pub store: Arc<block_engine::Store>,
    /// The open project, which the Ledger files the Run under.
    pub project: PathBuf,
    /// What Rules says of a command in a checkout: a refusal, or which gate it passed.
    #[allow(clippy::type_complexity, reason = "one closure, named by its field")]
    pub permit: Box<dyn Fn(&str, &Checkout) -> Result<Gate> + Send>,
    pub publish_guard: Box<dyn Fn() -> Option<crate::publish_guard::Guard> + Send>,
    pub limit: Duration,
}

impl Presses {
    fn of(state: &Arc<AppState>) -> Self {
        let (app, project) = (state.clone(), state.project_root());
        Self {
            git: state.git.clone(),
            store: state.store.clone(),
            project: project.clone(),
            permit: Box::new(move |command, checkout| {
                // The policy read is the open project's, and publish-guard before it is time
                // enough to open another.
                if project_key(&app.project_root()) != project_key(&project) {
                    return Err(CommandError::new(
                        "rules",
                        "The open project changed, so nothing was done.",
                    ));
                }
                let thread = checkout.thread_id.clone().map(ThreadId::from_external);
                let cwd = checkout.path.display().to_string();
                crate::work::permit_at(&app, command, app.ground_for(thread.as_ref(), &cwd))
            }),
            publish_guard: Box::new(crate::publish_guard::Guard::locate),
            limit: PRESS_LIMIT,
        }
    }

    /// publish-guard's answer and then Rules', about `scanned` and `command`.
    fn passes(&self, checkout: &Checkout, scanned: &str, command: &str) -> Result<Gate> {
        let input = serde_json::json!({ "command": scanned });
        let cwd = checkout.path.display().to_string();
        let refused = (self.publish_guard)()
            .and_then(|guard| guard.check("Bash", &input, &cwd, crate::publish_guard::BUDGET));
        if let Some(refused) = refused {
            return Err(CommandError::new(
                "publish_guard",
                format!(
                    "Stopped by {}, so nothing was done: {}",
                    refused.authority, refused.reason
                ),
            ));
        }
        (self.permit)(command, checkout)
    }

    /// One row for a press that ran, or why it could not be written: not a reason to say that
    /// the press failed.
    fn record(
        &self,
        checkout: &Checkout,
        branch: Option<&str>,
        intent: String,
        started_at: Timestamp,
        outcome: Outcome,
        gate: Gate,
    ) -> Option<String> {
        let run = Run {
            id: RunId::new(),
            parent_id: None,
            actor: Actor::Human,
            intent,
            cwd: checkout.path.display().to_string(),
            repo_root: Some(project_key(&self.project)),
            worktree: checkout.root.clone(),
            branch: branch.map(str::to_string),
            started_at,
            ended_at: tervin_core::now(),
            exit_code: None,
            outcome,
            gate,
            thread_id: None,
            block_id: None,
            cost_json: None,
            // Not the Task: its newest Run is what a draft's trace is read from, and this is
            // about a press in Review.
            task_id: None,
            spec_hash: None,
            role_id: None,
            role_name: None,
        };
        let failed = self.store.append_run(&run).err()?;
        Some(format!("The Ledger row could not be written: {failed}"))
    }

    /// Commit what was shown as staged in `checkout`, once.
    pub fn commit(
        &self,
        checkout: &Checkout,
        shown: &StagedId,
        message: &str,
    ) -> Result<Committed> {
        not_mid_turn(checkout)?;
        // Before Rules is asked, so a person is not asked for a fingerprint for nothing; and
        // again right before git runs, because that answer can take minutes.
        self.git.commit_as_shown(&checkout.path, shown, message)?;
        // The message goes on standard input, which a scan of the line cannot see.
        let scanned = line(&["commit", "-m", message.trim()].map(str::to_string));
        let command = line(&["commit", "-F", "-"].map(str::to_string));
        let gate = self.passes(checkout, &scanned, &command)?;
        let started_at = tervin_core::now();
        let made = self
            .git
            .commit_staged(&checkout.path, shown, message, self.limit);
        let on = shown.branch.as_deref().unwrap_or("no branch");
        let (intent, outcome) = match &made {
            Ok(Committed {
                commit: Some(commit),
                ..
            }) => (
                format!("Commit what was staged on {on}, as {commit}"),
                Outcome::Ok,
            ),
            Ok(_) => (
                format!("Commit what was staged on {on}; which commit was made could not be read"),
                Outcome::Unobserved,
            ),
            Err(_) => (
                format!("Commit what was staged on {on}; no commit was made"),
                Outcome::Failed,
            ),
        };
        let unrecorded = self.record(
            checkout,
            shown.branch.as_deref(),
            intent,
            started_at,
            outcome,
            gate,
        );
        let mut made = made?;
        made.note = joined(made.note, unrecorded);
        Ok(made)
    }

    /// Push what was shown of `checkout`'s branch, once. Never with force: `PushOffer::args` is
    /// the whole command.
    pub fn push(&self, checkout: &Checkout, shown: &PushOffer) -> Result<Pushed> {
        // Twice, as a commit is.
        self.git.push_as_shown(&checkout.path, shown)?;
        let command = line(&shown.args());
        let gate = self.passes(checkout, &command, &command)?;
        let started_at = tervin_core::now();
        let mut pushed = self.git.push(&checkout.path, shown, self.limit)?;
        let outcome = match pushed.landed {
            Some(true) => Outcome::Ok,
            Some(false) => Outcome::Failed,
            None => Outcome::Unobserved,
        };
        let intent = format!(
            "Push {} at {} to {}",
            shown.branch, shown.head, shown.remote
        );
        let unrecorded = self.record(
            checkout,
            Some(&shown.branch),
            intent,
            started_at,
            outcome,
            gate,
        );
        pushed.note = joined(pushed.note, unrecorded);
        Ok(pushed)
    }
}

/// Whether `checkout` is the one that was drawn. The open project is the process's, and another
/// window can have moved it to a copy of the repo that looks the same.
pub fn still_at(checkout: &Checkout, at: &Path) -> Result<()> {
    if checkout.path == at {
        return Ok(());
    }
    Err(another_project())
}

pub(crate) fn another_project() -> CommandError {
    CommandError::new(
        "another_project",
        "Another project was opened since this was shown, so nothing was done. Refresh and read it again.",
    )
}

fn joined(a: Option<String>, b: Option<String>) -> Option<String> {
    match (a, b) {
        (Some(a), Some(b)) => Some(format!("{a} {b}")),
        (a, b) => a.or(b),
    }
}

fn from_the_window(window: &tauri::Window) -> Result<()> {
    if crate::window::is_workspace(window.label()) {
        return Ok(());
    }
    Err(CommandError::new(
        "not_the_main_window",
        "A commit and a push are pressed in Review, in Tervin's main window.",
    ))
}

#[tauri::command]
pub async fn git_commit_offer(
    state: State<'_, Arc<AppState>>,
    root: Option<String>,
) -> Result<CommitView> {
    in_checkout(&state, root, |git, checkout| {
        Ok(CommitView {
            at: checkout.path.clone(),
            staged: git.staged(&checkout.path)?,
            identity: git_service::identity::identity(&checkout.path),
        })
    })
    .await
}

/// Commit what is staged, where it is still what was shown.
#[tauri::command]
pub async fn git_commit(
    window: tauri::Window,
    state: State<'_, Arc<AppState>>,
    root: Option<String>,
    at: PathBuf,
    shown: StagedId,
    message: String,
) -> Result<Committed> {
    from_the_window(&window)?;
    let presses = Presses::of(&state);
    in_checkout(&state, root, move |_, checkout| {
        still_at(checkout, &at)?;
        presses.commit(checkout, &shown, &message)
    })
    .await
}

/// Where the branch would be pushed, read from this clone: it asks no remote anything.
#[tauri::command]
pub async fn git_push_offer(
    state: State<'_, Arc<AppState>>,
    root: Option<String>,
) -> Result<PushView> {
    at_checkout(&state, root, |git, checkout| {
        let offer = git.push_offer(&checkout.path)?;
        Ok(PushView {
            at: checkout.path.clone(),
            command: line(&offer.args()),
            offer,
        })
    })
    .await
}

/// Push what was shown. Not under the verdict lock, which a slow remote would hold every verdict
/// behind: the push is of one commit by its id.
#[tauri::command]
pub async fn git_push(
    window: tauri::Window,
    state: State<'_, Arc<AppState>>,
    root: Option<String>,
    at: PathBuf,
    shown: PushOffer,
) -> Result<Pushed> {
    from_the_window(&window)?;
    let presses = Presses::of(&state);
    at_checkout(&state, root, move |_, checkout| {
        still_at(checkout, &at)?;
        presses.push(checkout, &shown)
    })
    .await
}

/// What a checkout committed since it forked from a branch, tag or commit somebody typed.
#[tauri::command]
pub async fn git_compare(
    state: State<'_, Arc<AppState>>,
    root: Option<String>,
    with: String,
) -> Result<Compared> {
    at_checkout(&state, root, move |git, checkout| {
        Ok(git.compare(&checkout.path, &with)?)
    })
    .await
}

/// Put `lines` in the place of `count` lines from line `first` of a file Review drew, where the file
/// is still the blob `shown` it drew and is none of the files the panel holds an `unsaved` edit of.
#[tauri::command]
#[allow(clippy::too_many_arguments, reason = "each is one field of the call")]
pub async fn git_edit_lines(
    state: State<'_, Arc<AppState>>,
    path: String,
    shown: String,
    first: usize,
    count: usize,
    lines: Vec<String>,
    root: Option<String>,
    drawn_in: PathBuf,
    unsaved: Vec<PathBuf>,
) -> Result<()> {
    let git = state.git.clone();
    let project = state.project_root();
    if project_key(&project) != project_key(&drawn_in) {
        return Err(another_project());
    }
    let threads = state.thread_worktrees();
    blocking(move || {
        let dir = review_root(root, &project, &threads)?;
        edit_lines(&git, &dir, &path, &shown, (first, count), &lines, &unsaved)
    })
    .await
}

/// All of [`git_edit_lines`] after the confinement, so a test drives real repositories.
#[allow(clippy::too_many_arguments, reason = "as the command's own")]
pub fn edit_lines(
    git: &GitService,
    dir: &Path,
    path: &str,
    shown: &str,
    run: (usize, usize),
    lines: &[String],
    unsaved: &[PathBuf],
) -> Result<()> {
    let Some((repo, within)) = review_scope(git, dir)? else {
        return Err(CommandError::new("no_repo", "Not a git repository."));
    };
    within_scope(&within, path)?;
    // By the file it is and not by its name, which a link or a project further down spells otherwise.
    if let Ok(file) = repo.join(path).canonicalize() {
        if unsaved
            .iter()
            .any(|held| held.canonicalize().is_ok_and(|held| held == file))
        {
            return Err(CommandError::new(
                "unsaved_edit",
                "The file panel holds an edit of this file that is not saved. Save it or discard it there first.",
            ));
        }
    }
    Ok(git.edit_lines(&repo, path, shown, run, lines)?)
}
