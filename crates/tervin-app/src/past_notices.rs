//! The notices already given, and whose are muted (#1011).
//!
//! Both hang on `notices::deliver`. A mute holds back macOS's banner, sound and Dock and touches
//! nothing Tervin's window draws or says to a screen reader: what waits for an answer is as
//! visible as before. The notice is still listed here, marked.
//!
//! The list is in memory and starts empty at each launch: it holds commands and what programs
//! said, and nothing about a missed notice is worth keeping those on disk for.

use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use parking_lot::Mutex;
use serde::Serialize;
use tervin_core::{PaneId, ThreadId};

use crate::commands::{blocking, Result, LOCAL_HOST};
use crate::macos::notify::{self, Notification};
use crate::notices::Kind;
use crate::state::AppState;

/// Of each kind and not of all together, so a program that notifies in a loop pushes out only
/// other programs' notices. Twenty is more than a person reads back through.
const KEPT_OF_A_KIND: usize = 20;

/// The folders whose notices are muted. A row of its own that only this module's commands write:
/// `settings.toml` and a project's `.tervin/` could otherwise silence an agent's request.
const MUTED_PROJECTS_KEY: &str = "notifications.muted_projects";

/// Told to every window when the muted projects changed.
const MUTES_EVENT: &str = "notice://mutes";

/// What a notice is about, as whoever gives it knows.
#[derive(Debug, Clone, Default)]
pub struct Source {
    pub pane: Option<PaneId>,
    pub thread: Option<ThreadId>,
    /// The folder on this Mac it is about. The pane's own where there is none.
    pub dir: Option<String>,
}

impl Source {
    pub fn pane(pane: &PaneId) -> Self {
        Self {
            pane: Some(pane.clone()),
            ..Self::default()
        }
    }

    pub fn thread(thread: &ThreadId) -> Self {
        Self {
            thread: Some(thread.clone()),
            ..Self::default()
        }
    }

    pub fn request(request: &rules_engine::ApprovalRequest) -> Self {
        Self {
            pane: None,
            thread: request.thread_id.clone(),
            dir: (request.host == LOCAL_HOST).then(|| request.cwd.clone()),
        }
    }

    pub fn block(block: &block_engine::Block) -> Self {
        Self {
            pane: Some(block.pane_id.clone()),
            thread: block.thread_id.clone(),
            dir: (block.host == LOCAL_HOST).then(|| block.cwd.clone()),
        }
    }

    /// With the pane an agent was seen in, where the notice names only its Thread.
    fn placed(mut self, state: &AppState) -> Self {
        if self.pane.is_none() {
            self.pane = self
                .thread
                .as_ref()
                .and_then(|thread| state.pane_agents.pane_for(thread));
        }
        self
    }
}

/// One notice that was given, with no more text than it had.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Past {
    id: u64,
    kind: Kind,
    title: String,
    body: String,
    at: tervin_core::Timestamp,
    /// Nothing reached macOS.
    muted: bool,
    #[serde(skip)]
    source: Source,
    /// The notification's identifier, for taking back one still held for quiet hours.
    #[serde(skip)]
    banner: Option<String>,
}

#[derive(Default)]
struct List {
    given: u64,
    kept: VecDeque<Past>,
}

impl List {
    fn add(&mut self, kind: Kind, notification: &Notification, muted: bool, source: Source) {
        self.given += 1;
        self.kept.push_back(Past {
            id: self.given,
            kind,
            title: notification.title.clone(),
            body: notification.body.clone(),
            at: tervin_core::now(),
            muted,
            source,
            banner: notification.id.clone(),
        });
        if self.kept.iter().filter(|past| past.kind == kind).count() > KEPT_OF_A_KIND {
            if let Some(oldest) = self.kept.iter().position(|past| past.kind == kind) {
                self.kept.remove(oldest);
            }
        }
    }
}

static LIST: Mutex<List> = Mutex::new(List {
    given: 0,
    kept: VecDeque::new(),
});

/// List a notice, and answer whether what it is about is muted.
pub fn note(
    state: Option<&AppState>,
    kind: Kind,
    notification: &Notification,
    source: &Source,
) -> bool {
    let source = state.map_or_else(|| source.clone(), |state| source.clone().placed(state));
    let muted = state.is_some_and(|state| is_muted(state, &source));
    LIST.lock().add(kind, notification, muted, source);
    muted
}

fn is_muted(state: &AppState, source: &Source) -> bool {
    let tab = source.pane.as_ref().and_then(|pane| state.pane_place(pane));
    tab.is_some_and(|place| place.muted) || in_muted_project(state, source)
}

fn in_muted_project(state: &AppState, source: &Source) -> bool {
    let muted = muted_projects(&state.store);
    // First: this is every notice of a person who muted no project, and the rest asks git.
    if muted.is_empty() {
        return false;
    }
    let pane_dir = || {
        let panes = state.panes.read();
        let builder = &panes.get(source.pane.as_ref()?)?.builder;
        (builder.host() == LOCAL_HOST).then(|| builder.cwd().to_string())
    };
    // A Thread's worktree can be gone by the time it ends; the project it ran for is on record.
    let project = source
        .thread
        .as_ref()
        .and_then(|thread| state.store.get_thread(thread).ok().flatten())
        .and_then(|thread| thread.project);
    let dirs = source.dir.clone().or_else(pane_dir).into_iter();
    dirs.chain(project)
        .any(|dir| within_any(&state.git, Path::new(&dir), &muted))
}

/// Whether `dir` is in one of `projects`, or at that place in a linked worktree of its repository.
fn within_any(git: &git_service::GitService, dir: &Path, projects: &[String]) -> bool {
    let real = |path: &Path| std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let dir = real(dir);
    let projects: Vec<PathBuf> = projects.iter().map(|p| real(Path::new(p))).collect();
    let inside = |dir: &Path| projects.iter().any(|project| dir.starts_with(project));
    if inside(&dir) {
        return true;
    }
    // The same place in the main checkout, whose folder holds the git directory all share.
    let main = || {
        let below = dir
            .strip_prefix(real(&git.repo_root(&dir)?))
            .ok()?
            .to_path_buf();
        Some(real(git.common_dir(&dir)?.parent()?).join(below))
    };
    main().is_some_and(|main| inside(&main))
}

fn muted_projects(store: &block_engine::Store) -> Vec<String> {
    store
        .kv_get(MUTED_PROJECTS_KEY)
        .ok()
        .flatten()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default()
}

/// Take back what is still held for quiet hours about something muted since. What is on screen
/// stays: it was given before.
pub fn take_back_muted(state: &AppState) {
    let held: Vec<(Source, String)> = LIST
        .lock()
        .kept
        .iter()
        .filter_map(|past| Some((past.source.clone(), past.banner.clone()?)))
        .collect();
    for (source, banner) in held {
        if is_muted(state, &source) {
            notify::withdraw_held(&banner);
        }
    }
}

type App<'a> = tauri::State<'a, Arc<AppState>>;

/// The notices given since Tervin opened, newest first.
#[tauri::command]
pub fn notices_past() -> Vec<Past> {
    LIST.lock().kept.iter().rev().cloned().collect()
}

/// Where a press on a past notice led.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase", tag = "to")]
pub enum Opened {
    /// The pane's window was told to put the keyboard there.
    Pane,
    /// For the window to open, which can read an ended Thread back.
    Thread { id: String },
    /// What it was about is not there any more.
    Gone,
    /// It was about neither: a check of a merge, or a request from outside.
    Nowhere,
}

/// Go to what a past notice was about. It takes the notice's number and no pane, so the page can
/// name nothing the host did not list.
#[tauri::command]
pub async fn notice_open(state: App<'_>, app: tauri::AppHandle, id: u64) -> Result<Opened> {
    let state = Arc::clone(&state);
    blocking(move || {
        let kept = LIST.lock();
        let source = kept.kept.iter().find(|past| past.id == id);
        let Some(source) = source.map(|past| past.source.clone()) else {
            return Ok(Opened::Gone);
        };
        drop(kept);
        let to = leads_to(&state, &source);
        if let (Opened::Pane, Some(pane)) = (&to, &source.pane) {
            // The quick terminal's one pane is in no tab, and its window is not the one in front.
            if state.pane_place(pane).is_some() {
                crate::focus_pane(&app, &state, pane.as_str());
            } else {
                let quick = app.clone();
                app.run_on_main_thread(move || crate::quick::toggle(&quick))?;
            }
        }
        Ok(to)
    })
    .await
}

/// Whether a press can still get somewhere, decided now and not when the notice was given.
pub fn leads_to(state: &AppState, source: &Source) -> Opened {
    let shown = source.pane.as_ref().is_some_and(|pane| {
        let panes = state.panes.read();
        panes.get(pane).is_some_and(|held| {
            held.window == crate::window::QUICK_WINDOW || state.pane_place(pane).is_some()
        })
    });
    if shown {
        return Opened::Pane;
    }
    match &source.thread {
        Some(thread) if matches!(state.store.get_thread(thread), Ok(Some(_))) => Opened::Thread {
            id: thread.to_string(),
        },
        None if source.pane.is_none() => Opened::Nowhere,
        _ => Opened::Gone,
    }
}

/// The open project, and every folder that is muted.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Mutes {
    open: String,
    open_muted: bool,
    muted: Vec<String>,
}

fn mutes(state: &AppState) -> Mutes {
    let open = crate::state::consent_key(&state.project_root());
    let muted = muted_projects(&state.store);
    Mutes {
        open_muted: muted.contains(&open),
        open,
        muted,
    }
}

/// One change at a time, or two windows would each write back the list they read.
static CHANGING: Mutex<()> = Mutex::new(());

/// `project` is a `consent_key`, which is what every other folder a person decided about is kept by.
pub fn set_muted(state: &AppState, project: &str, on: bool) -> Result<()> {
    let _one = CHANGING.lock();
    let mut muted = muted_projects(&state.store);
    muted.retain(|kept| kept != project);
    if on {
        muted.push(project.to_string());
    }
    state
        .store
        .kv_set(MUTED_PROJECTS_KEY, &serde_json::to_string(&muted)?)?;
    Ok(())
}

fn mutes_changed(state: &AppState, app: &tauri::AppHandle) -> Mutes {
    use tauri::Emitter;
    take_back_muted(state);
    let _ = app.emit(MUTES_EVENT, ());
    mutes(state)
}

#[tauri::command]
pub async fn notice_mutes(state: App<'_>) -> Result<Mutes> {
    let state = Arc::clone(&state);
    blocking(move || Ok(mutes(&state))).await
}

/// Mute the open project. The host names it: the page can mute no other.
#[tauri::command]
pub async fn notice_project_mute(state: App<'_>, app: tauri::AppHandle) -> Result<Mutes> {
    let state = Arc::clone(&state);
    blocking(move || {
        let open = crate::state::consent_key(&state.project_root());
        set_muted(&state, &open, true)?;
        Ok(mutes_changed(&state, &app))
    })
    .await
}

/// Let a muted project's notices through again. `project` is only compared with the names listed.
#[tauri::command]
pub async fn notice_project_unmute(
    state: App<'_>,
    app: tauri::AppHandle,
    project: String,
) -> Result<Mutes> {
    let state = Arc::clone(&state);
    blocking(move || {
        set_muted(&state, &project, false)?;
        Ok(mutes_changed(&state, &app))
    })
    .await
}

/// The panes whose project is muted, so that the mark on a tab is what is held back and not the
/// page's own reading of a path.
#[tauri::command]
pub async fn notice_muted_panes(state: App<'_>) -> Result<Vec<String>> {
    let state = Arc::clone(&state);
    blocking(move || {
        let panes: Vec<PaneId> = state.panes.read().keys().cloned().collect();
        Ok(panes
            .into_iter()
            .filter(|pane| in_muted_project(&state, &Source::pane(pane)))
            .map(|pane| pane.to_string())
            .collect())
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn notice(text: &str) -> Notification {
        Notification {
            title: format!("title {text}"),
            body: format!("body {text}"),
            category: None,
            group: String::new(),
            id: Some(format!("id {text}")),
        }
    }

    #[test]
    fn a_program_in_a_loop_pushes_out_no_other_kind_of_notice() {
        let mut list = List::default();
        list.add(Kind::Approval, &notice("asked"), false, Source::default());
        for n in 0..500 {
            list.add(
                Kind::Program,
                &notice(&n.to_string()),
                false,
                Source::default(),
            );
        }
        assert_eq!(list.kept.len(), 1 + KEPT_OF_A_KIND);
        assert_eq!(list.kept[0].title, "title asked");
        assert_eq!(list.kept.back().unwrap().title, "title 499");
        assert_eq!(
            list.kept[1].title,
            format!("title {}", 500 - KEPT_OF_A_KIND)
        );
    }

    /// The page is told what the notice said and nothing the host knows beside it.
    #[test]
    fn a_past_notice_carries_the_notices_own_words_and_no_more() {
        let mut list = List::default();
        let from = Source {
            dir: Some("/Users/someone/secret".into()),
            ..Source::pane(&PaneId::from("pane-1"))
        };
        list.add(Kind::LongCommand, &notice("x"), true, from);
        let mut sent = serde_json::to_value(&list.kept[0]).unwrap();
        assert!(sent.as_object_mut().unwrap().remove("at").is_some());
        assert_eq!(
            sent,
            serde_json::json!({
                "id": 1, "kind": "longCommand", "title": "title x", "body": "body x", "muted": true,
            })
        );
    }

    fn git(dir: &Path, args: &[&str]) {
        let done = std::process::Command::new("git")
            .args(["-c", "user.name=t", "-c", "user.email=t@example.com"])
            .args(args)
            .current_dir(dir)
            .output()
            .unwrap();
        assert!(done.status.success(), "{done:?}");
    }

    #[test]
    fn a_muted_project_is_its_folder_and_its_worktrees_and_nothing_beside_it() {
        let base = tempfile::tempdir().unwrap();
        let repo = base.path().join("app");
        let beside = base.path().join("app-two");
        let tree = base.path().join("elsewhere");
        for dir in [repo.join("web/src"), repo.join("api"), beside.clone()] {
            std::fs::create_dir_all(&dir).unwrap();
            std::fs::write(dir.join("f"), "x").unwrap();
        }
        git(&repo, &["init", "-q"]);
        git(&repo, &["add", "."]);
        git(&repo, &["commit", "-qm", "one"]);
        git(
            &repo,
            &["worktree", "add", "-q", tree.to_str().unwrap(), "-b", "b"],
        );
        let service = git_service::GitService::new();
        let muted = |dir: &Path, project: &Path| {
            within_any(&service, dir, &[project.display().to_string()])
        };
        assert!(muted(&repo.join("web/src"), &repo));
        assert!(muted(&tree.join("api"), &repo));
        // A project can be one folder of its repository, in its worktrees too.
        assert!(muted(&tree.join("web/src"), &repo.join("web")));
        assert!(!muted(&tree.join("api"), &repo.join("web")));
        // A name that only starts the same, and a folder above.
        assert!(!muted(&beside, &repo));
        assert!(!muted(base.path(), &repo));
    }
}
