//! A pull request from any branch `origin` has, opened from Review (#1016): the Task's own path in
//! [`super`] with a branch the person chose where that has a Task's.
//!
//! **Nothing here pushes or fetches.** A branch is one this clone last saw `origin` hold, so one
//! that was never pushed has no Create and is not asked about on GitHub.
//!
//! **Create sends back what was drawn**, the pushed commit too, and all of it is read again before
//! Rules is asked and after it answered.

use std::path::{Path, PathBuf};

use git_service::{Bringing, OriginBranches};
use tauri::State;

use super::*;
use crate::commands::at_checkout;

/// What Review draws of one branch: its pull request, or what one would hold.
#[derive(Debug, Clone, Serialize)]
pub struct BranchPullView {
    /// The checkout this was read in, which a press sends back.
    pub at: PathBuf,
    pub read_at: Timestamp,
    pub repo: Option<String>,
    /// The branch the checkout is on, and the ones to choose from.
    pub here: Option<String>,
    pub pushed: Vec<String>,
    pub branch: Option<String>,
    pub base: Option<String>,
    pub bringing: Option<Bringing>,
    pub existing: Option<ExistingPull>,
    pub create: Option<CreateOffer>,
    /// Why Create is not offered.
    pub cannot: Option<String>,
    /// Why `gh` did not answer.
    pub problem: Option<String>,
}

/// The pull request GitHub has for the branch: the open one, else the newest.
#[derive(Debug, Clone, Serialize)]
pub struct ExistingPull {
    pub number: u32,
    pub url: String,
    pub title: String,
    pub state: PullRequestState,
    pub draft: bool,
    pub base: String,
}

/// What the person was shown when they pressed Create.
#[derive(Debug, Clone, Deserialize)]
pub struct BranchDraft {
    #[serde(flatten)]
    pub draft: CreateDraft,
    /// The commit `origin` was seen to have the branch at.
    pub head: String,
}

impl PullRequests {
    /// Read `branch` of `origin`, or the one the checkout `at` is on, against `base`, or the
    /// repository's default.
    pub async fn branch(
        &self,
        at: &Path,
        branch: Option<String>,
        base: Option<String>,
    ) -> Result<BranchPullView> {
        let _one = ONE.lock().await;
        self.read_branch(at, branch, base, None).await
    }

    /// `only` is the one repository that may be asked: a name drawn for one is not sent to another
    /// that `origin` was pointed at since.
    async fn read_branch(
        &self,
        at: &Path,
        branch: Option<String>,
        base: Option<String>,
        only: Option<&str>,
    ) -> Result<BranchPullView> {
        let mut view = BranchPullView {
            at: at.to_path_buf(),
            read_at: tervin_core::now(),
            repo: None,
            here: None,
            pushed: Vec::new(),
            branch: branch.clone(),
            base: base.clone(),
            bringing: None,
            existing: None,
            create: None,
            cannot: None,
            problem: None,
        };
        let (git, root) = (self.git.clone(), at.to_path_buf());
        let local = blocking(move || {
            Ok(
                on_github(git.remote_url(&root).as_deref()).and_then(|repo| {
                    let found = git.origin_branches(&root).map_err(|e| e.to_string())?;
                    Ok((repo, found))
                }),
            )
        })
        .await?;
        let (repo, OriginBranches { here, pushed }) = match local {
            Ok(found) => found,
            Err(why) => {
                view.cannot = Some(why);
                return Ok(view);
            }
        };
        if only.is_some_and(|only| only != repo) {
            view.cannot = Some(MOVED.into());
            return Ok(view);
        }
        (view.repo, view.here, view.pushed) = (Some(repo.clone()), here, pushed);
        let Some(branch) = branch.or_else(|| view.here.clone()) else {
            view.cannot =
                Some("This copy of the repo is on no branch. Choose a pushed one.".into());
            return Ok(view);
        };
        view.branch = Some(branch.clone());
        if !view.pushed.contains(&branch) {
            view.cannot = Some(format!(
                "This clone has not seen {branch} on origin, so there is nothing to open a pull request from yet. If it was pushed from somewhere else, git fetch in a pane shows it here."
            ));
            return Ok(view);
        }
        let existing = match self.listed(&repo, &branch).await {
            Ok(existing) => existing,
            Err(problem) => {
                view.problem = Some(problem);
                return Ok(view);
            }
        };
        if let Some(pr) = &existing {
            match pr.state() {
                Ok(state) => {
                    view.existing = Some(ExistingPull {
                        number: pr.number,
                        url: pr.url.clone(),
                        title: pr.title.clone(),
                        state,
                        draft: pr.is_draft,
                        base: pr.base_ref_name.clone(),
                    });
                }
                Err(problem) => {
                    view.problem = Some(problem);
                    return Ok(view);
                }
            }
        }
        let open = existing.as_ref().filter(|pr| pr.state == "OPEN");
        let (base, known) = match open {
            Some(pr) => (pr.base_ref_name.clone(), true),
            None => match self.offer(&repo, &branch).await {
                Ok(offer) => {
                    let base = base.unwrap_or_else(|| offer.base.clone());
                    let known = base == offer.base || view.pushed.contains(&base);
                    (base, known)
                }
                Err(NotOffered::Unread(why)) => {
                    view.problem = Some(why);
                    return Ok(view);
                }
                Err(NotOffered::Absent(why)) => {
                    view.cannot = Some(why);
                    return Ok(view);
                }
            },
        };
        view.base = Some(base.clone());
        let bringing = {
            let (git, root) = (self.git.clone(), at.to_path_buf());
            let (branch, base) = (branch.clone(), base.clone());
            blocking(move || Ok(git.bringing(&root, &branch, &base)?)).await?
        };
        let merged = existing
            .as_ref()
            .filter(|pr| pr.state == "MERGED" && pr.head_ref_oid == bringing.head);
        view.cannot = if open.is_some() {
            None
        } else if base == branch {
            Some(format!(
                "{branch} is the branch it would go into. Choose another branch, or another one to go into."
            ))
        } else if !known {
            Some(format!(
                "This clone has not seen {base} on origin. Choose another branch to go into."
            ))
        } else if let Some(pr) = merged {
            Some(format!(
                "GitHub merged pull request #{} at the commit origin has the branch at, so there is nothing new to open one for.",
                pr.number
            ))
        } else if bringing.count == Some(0) {
            Some(format!(
                "origin/{base} has every commit of origin/{branch}, as this clone last saw them, so there is nothing to open a pull request for."
            ))
        } else {
            view.create = Some(CreateOffer {
                command: line(&create_args(&repo, &base, &branch, "the title above")),
                base,
            });
            None
        };
        view.bringing = Some(bringing);
        Ok(view)
    }

    /// Refused unless Create would be offered now for exactly what was `shown`.
    async fn as_shown(&self, at: &Path, shown: &BranchDraft) -> Result<()> {
        let draft = &shown.draft;
        let now = self
            .read_branch(
                at,
                Some(draft.branch.clone()),
                Some(draft.base.clone()),
                Some(&draft.repo),
            )
            .await?;
        if let Some(why) = now.problem {
            return Err(CommandError::new("gh", why));
        }
        let same = now.create.is_some() && now.bringing.is_some_and(|b| b.head == shown.head);
        if same {
            return Ok(());
        }
        Err(CommandError::new("pull_request_moved", MOVED))
    }

    /// Open the pull request the person was shown, once. `serial` is as in [`Self::create`].
    pub async fn create_from_branch(
        &self,
        at: &Path,
        shown: &BranchDraft,
        serial: &tokio::sync::Mutex<()>,
    ) -> Result<Created> {
        self.scanned(&shown.draft, at).await?;
        let _serial = serial.lock().await;
        let _one = ONE.lock().await;
        let command = shown.draft.command()?;
        self.as_shown(at, shown).await?;
        let gate = self.permitted(line(&command)).await?;
        // Again, because a rule that asks for a fingerprint can wait minutes for one.
        self.as_shown(at, shown).await?;
        let (made, noted) = self.opened(&shown.draft, &command, gate).await;
        let unnoted = match noted {
            Some(noted) => self.note_holders(&shown.draft.branch, noted).await.err(),
            None => None,
        };
        made.map(|made| made.unrecorded(unnoted))
    }

    /// Tell the board about it for each unfinished Task whose branch this is, or an Approve would
    /// squash what GitHub was just handed. Two folders of one repository are two projects on the
    /// board, with the same branches.
    async fn note_holders(&self, branch: &str, noted: TaskPullRequest) -> Result<()> {
        let (board, git, root) = (self.board.clone(), self.git.clone(), self.root.clone());
        let branch = branch.to_string();
        blocking(move || {
            let tasks = board
                .tasks(&tervin_work::TaskFilter::default())
                .map_err(|e| CommandError::new("board_unreadable", e))?;
            let shared = git.common_dir(&root);
            let holds = |task: &&Task| {
                task.branch.as_ref() == Some(&branch)
                    && !matches!(task.status, TaskStatus::Done | TaskStatus::Cancelled)
                    && shared.is_some()
                    // A folder on another machine is an id and no path (`remote/board.rs`).
                    && Path::new(&task.project_root).is_absolute()
                    && git.common_dir(Path::new(&task.project_root)) == shared
            };
            for task in tasks.iter().filter(holds) {
                board
                    .note_pull_request(&task.id, Some(&noted))
                    .map_err(|e| CommandError::new("board_unwritable", e))?;
            }
            Ok(())
        })
        .await
    }
}

/// What a pull request from a branch would hold. It asks GitHub about a pushed branch only.
#[tauri::command]
pub async fn git_pull_offer(
    state: State<'_, Arc<AppState>>,
    root: Option<String>,
    branch: Option<String>,
    base: Option<String>,
) -> Result<BranchPullView> {
    let checkout = at_checkout(&state, root, |_, checkout| Ok(checkout.clone())).await?;
    let at = checkout.path.clone();
    crate::work::pull_requests(&state, Some(checkout))
        .await?
        .branch(&at, branch, base)
        .await
}

/// Open the pull request that was shown. Only a workspace window can press it.
#[tauri::command]
pub async fn git_pull_create(
    window: tauri::Window,
    state: State<'_, Arc<AppState>>,
    root: Option<String>,
    at: PathBuf,
    draft: BranchDraft,
) -> Result<Created> {
    if !crate::window::is_workspace(window.label()) {
        return Err(CommandError::new(
            "not_the_main_window",
            "A pull request is opened in Review, in Tervin's main window.",
        ));
    }
    let checkout = at_checkout(&state, root, |_, checkout| Ok(checkout.clone())).await?;
    // The open project is the process's, and another window can have moved it.
    if checkout.path != at {
        return Err(CommandError::new(
            "another_project",
            "Another project was opened since this was shown, so nothing was sent. Refresh and read it again.",
        ));
    }
    // Under the rules of the checkout it was drawn in, as its commit and its push are.
    crate::work::pull_requests(&state, Some(checkout))
        .await?
        .create_from_branch(&at, &draft, &state.verdicts)
        .await
}
