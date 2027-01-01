//! The notices already given, and whose are muted (#1011).
//!
//! Both hang on `notices::deliver`. A mute holds back macOS's banner, sound and Dock and touches
//! nothing Tervin's window draws or says to a screen reader: what waits for an answer is as
//! visible as before. The notice is still listed here, marked.
//!
//! The list is in memory and starts empty at each launch: it holds commands and what programs
//! said, and nothing about a missed notice is worth keeping those on disk for.

use std::collections::{BTreeSet, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use parking_lot::Mutex;
use serde::Serialize;
use tervin_core::{PaneId, ThreadId};

use crate::commands::{blocking, CommandError, Result, LOCAL_HOST};
use crate::macos::notify::program::Place;
use crate::macos::notify::{self, Notification};
use crate::notices::Kind;
use crate::state::AppState;
use crate::window::QUICK_WINDOW;

/// Of each kind and not of all together, so a program that notifies in a loop pushes out only
/// other programs' notices. Twenty is more than a person reads back through.
const KEPT_OF_A_KIND: usize = 20;

/// The folders whose notices are muted. A row of its own that only this module's commands write:
/// `settings.toml` and a project's `.tervin/` could otherwise silence an agent's request.
pub const MUTED_PROJECTS_KEY: &str = "notifications.muted_projects";

/// Told to every window when the muted projects changed.
const MUTES_EVENT: &str = "notice://mutes";

/// Told to every window when a notice was listed, so that an open list is not an old one.
const LISTED_EVENT: &str = "notice://listed";

/// What a notice is about, as whoever gives it knows.
#[derive(Debug, Clone, Default)]
pub struct Source {
    pub pane: Option<PaneId>,
    pub thread: Option<ThreadId>,
    /// The folder on this Mac it is about. The pane's own where there is none.
    pub dir: Option<String>,
    /// It happened on another computer, so `dir` is `None` and a Thread here does not say whose
    /// project it is of.
    pub elsewhere: bool,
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
            elsewhere: request.host != LOCAL_HOST,
        }
    }

    pub fn block(block: &block_engine::Block) -> Self {
        Self {
            pane: Some(block.pane_id.clone()),
            thread: block.thread_id.clone(),
            dir: (block.host == LOCAL_HOST).then(|| block.cwd.clone()),
            elsewhere: block.host != LOCAL_HOST,
        }
    }

    /// With the pane an agent was seen in, where the notice names only its Thread, and with the
    /// folder the pane is in now, which a later `cd` does not change.
    fn placed(mut self, state: &AppState) -> Self {
        if self.pane.is_none() {
            self.pane = self
                .thread
                .as_ref()
                .and_then(|thread| state.pane_agents.pane_for(thread));
        }
        if self.dir.is_none() {
            let panes = state.panes.read();
            let builder = self.pane.as_ref().and_then(|pane| panes.get(pane));
            self.dir = builder
                .map(|pane| &pane.builder)
                .filter(|builder| builder.host() == LOCAL_HOST)
                .map(|builder| builder.cwd().to_string());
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
    pane: Option<PaneId>,
    #[serde(skip)]
    thread: Option<ThreadId>,
}

#[derive(Default)]
struct List {
    given: u64,
    kept: VecDeque<Past>,
}

impl List {
    fn add(&mut self, kind: Kind, notification: &Notification, muted: bool, source: &Source) {
        self.given += 1;
        self.kept.push_back(Past {
            id: self.given,
            kind,
            title: notification.title.clone(),
            body: notification.body.clone(),
            at: tervin_core::now(),
            muted,
            pane: source.pane.clone(),
            thread: source.thread.clone(),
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

/// The panes whose tab is muted. Kept by pane and not read from where a pane sits, because a pane
/// is in no window's list while it moves to another, and what runs in it goes on.
static MUTED_PANES: Mutex<BTreeSet<String>> = Mutex::new(BTreeSet::new());

/// What was given to macOS to hold until quiet hours end, so that a mute can take it back. Beside
/// the list, whose oldest entries go. Emptied by the first notice outside quiet hours.
static HELD: Mutex<Vec<(Source, String)>> = Mutex::new(Vec::new());

/// Take a window's word for which of its panes are in a muted tab, and answer whether any is. A
/// pane that another window holds is that window's to speak for.
pub fn tabs_told(state: &AppState, window: &str, places: &[Place]) -> bool {
    let panes = state.panes.read();
    let mut muted = MUTED_PANES.lock();
    for place in places {
        let id = PaneId::from_external(place.pane_id.clone());
        if panes.get(&id).is_some_and(|pane| pane.window != window) {
            continue;
        }
        if place.muted {
            muted.insert(place.pane_id.clone());
        } else {
            muted.remove(&place.pane_id);
        }
    }
    places.iter().any(|place| place.muted)
}

pub fn pane_gone(pane: &PaneId) {
    MUTED_PANES.lock().remove(pane.as_str());
}

/// List a notice, and answer what it is about, or nothing where that is muted.
pub fn note(
    state: Option<&AppState>,
    kind: Kind,
    notification: &Notification,
    source: &Source,
) -> Option<Source> {
    let source = state.map_or_else(|| source.clone(), |state| source.clone().placed(state));
    let muted = state.is_some_and(|state| is_muted(state, &source));
    LIST.lock().add(kind, notification, muted, &source);
    if let Some(app) = crate::connect::window() {
        use tauri::Emitter;
        let _ = app.emit(LISTED_EVENT, ());
    }
    (!muted).then_some(source)
}

/// Remember what macOS holds until quiet hours end.
pub fn held(source: &Source, banner: Option<&String>, quiet: bool) {
    let mut held = HELD.lock();
    if !quiet {
        held.clear();
    } else if let Some(banner) = banner {
        held.push((source.clone(), banner.clone()));
    }
}

pub fn is_muted(state: &AppState, source: &Source) -> bool {
    let tab = |pane: &PaneId| MUTED_PANES.lock().contains(pane.as_str());
    source.pane.as_ref().is_some_and(tab) || in_muted_project(state, source)
}

fn in_muted_project(state: &AppState, source: &Source) -> bool {
    let muted = muted_projects(&state.store);
    // First: this is every notice of a person who muted no project.
    if muted.is_empty() {
        return false;
    }
    // A Thread's worktree can be gone by the time it ends; the repository it was made from is not.
    let thread = source
        .thread
        .as_ref()
        .and_then(|thread| state.store.get_thread(thread).ok().flatten())
        .filter(|thread| thread.host == LOCAL_HOST);
    let ran_in = thread.into_iter().flat_map(|thread| {
        let repo = thread.launch.and_then(|launch| launch.repo);
        std::iter::once(thread.cwd).chain(repo)
    });
    let dirs = source.dir.clone().into_iter();
    dirs.chain(ran_in)
        .any(|dir| within_any(Path::new(&dir), &muted))
}

/// Whether `dir` is in one of `projects`, or at that place in a linked worktree of its repository.
fn within_any(dir: &Path, projects: &[String]) -> bool {
    let inside = |dir: &Path| projects.iter().any(|project| dir.starts_with(project));
    // As it is too: a worktree can stand inside the project it is not a checkout of.
    let real = std::fs::canonicalize(dir).unwrap_or_else(|_| dir.to_path_buf());
    inside(&real) || inside(&in_main_checkout(&real))
}

/// The same place in the repository's main checkout, or `dir` where that is what it is in.
///
/// Read from the `.git` file a linked worktree has and not asked of git, because this runs between
/// an agent's request and its notice, and a git command can take minutes on a stalled disk.
fn in_main_checkout(dir: &Path) -> PathBuf {
    let linked = || {
        let top = dir.ancestors().find(|at| at.join(".git").exists())?;
        // A folder in the main checkout, which this refuses to read.
        let text = std::fs::read_to_string(top.join(".git")).ok()?;
        let to = top.join(text.strip_prefix("gitdir:")?.trim());
        // `<main>/.git/worktrees/<name>`. A submodule's is `.git/modules/…`, which is no checkout.
        let worktrees = to.parent()?;
        let git = worktrees.parent()?;
        if !worktrees.ends_with("worktrees") || !git.ends_with(".git") {
            return None;
        }
        let main = std::fs::canonicalize(git.parent()?).ok()?;
        Some(main.join(dir.strip_prefix(top).ok()?))
    };
    linked().unwrap_or_else(|| dir.to_path_buf())
}

pub(crate) fn muted_projects(store: &block_engine::Store) -> Vec<String> {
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
    let held = HELD.lock().clone();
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
    /// The window that holds the pane was told to put the keyboard there.
    Pane {
        #[serde(skip)]
        window: String,
    },
    /// For the window to open, which can read an ended Thread back.
    Thread { id: String },
    /// What it was about is not there any more.
    Gone,
    /// It was about neither: a check of a merge.
    Nowhere,
}

/// Go to what a past notice was about. It takes the notice's number and no pane, so the page can
/// name nothing the host did not list.
#[tauri::command]
pub async fn notice_open(state: App<'_>, app: tauri::AppHandle, id: u64) -> Result<Opened> {
    let state = Arc::clone(&state);
    blocking(move || {
        let about = {
            let list = LIST.lock();
            let past = list.kept.iter().find(|past| past.id == id);
            past.map(|past| (past.pane.clone(), past.thread.clone()))
        };
        let Some((pane, thread)) = about else {
            return Ok(Opened::Gone);
        };
        let to = leads_to(&state, pane.as_ref(), thread.as_ref());
        if let (Opened::Pane { window }, Some(pane)) = (&to, &pane) {
            // The quick terminal's one pane is in no tab, and its window is not the one in front.
            if window == QUICK_WINDOW {
                let quick = app.clone();
                app.run_on_main_thread(move || crate::quick::show(&quick))?;
            } else {
                crate::focus_pane(&app, &state, pane.as_str());
            }
        }
        Ok(to)
    })
    .await
}

/// Whether a press can still get somewhere, decided now and not when the notice was given. A pane
/// whose shell ended is still on screen, and is held until it is closed.
pub fn leads_to(state: &AppState, pane: Option<&PaneId>, thread: Option<&ThreadId>) -> Opened {
    let holds = pane.and_then(|pane| Some(state.panes.read().get(pane)?.window.clone()));
    if let Some(window) = holds {
        return Opened::Pane { window };
    }
    match thread {
        Some(thread) if matches!(state.store.get_thread(thread), Ok(Some(_))) => Opened::Thread {
            id: thread.to_string(),
        },
        None if pane.is_none() => Opened::Nowhere,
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
    let open = project_folder(&state.project_root());
    let muted = muted_projects(&state.store);
    Mutes {
        open_muted: muted.contains(&open),
        open,
        muted,
    }
}

/// What a project is muted as: its folder in the main checkout, so that muting from one worktree
/// mutes them all.
pub fn project_folder(root: &Path) -> String {
    let real = std::fs::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
    // shortcut: a folder whose name is not UTF-8 is never matched, until a setting can hold one.
    in_main_checkout(&real).display().to_string()
}

/// One change at a time, or two windows would each write back the list they read.
static CHANGING: Mutex<()> = Mutex::new(());

/// `project` is a [`project_folder`].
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

/// Mute the open project. `project` is the one the person read on the button, and is only compared:
/// another window can have opened a different one since.
#[tauri::command]
pub async fn notice_project_mute(
    state: App<'_>,
    app: tauri::AppHandle,
    project: String,
) -> Result<Mutes> {
    let state = Arc::clone(&state);
    blocking(move || {
        if project != project_folder(&state.project_root()) {
            let _ = mutes_changed(&state, &app);
            return Err(CommandError::new(
                "notice_project",
                "Another project was opened meanwhile, so nothing was muted.",
            ));
        }
        set_muted(&state, &project, true)?;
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
            .filter(|pane| in_muted_project(&state, &Source::pane(pane).placed(&state)))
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
        list.add(Kind::Approval, &notice("asked"), false, &Source::default());
        for n in 0..500 {
            list.add(
                Kind::Program,
                &notice(&n.to_string()),
                false,
                &Source::default(),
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
        list.add(Kind::LongCommand, &notice("x"), true, &from);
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
        let muted = |dir: &Path, project: &Path| within_any(dir, &[project_folder(project)]);
        assert!(muted(&repo.join("web/src"), &repo));
        assert!(muted(&tree.join("api"), &repo));
        // Muted from a worktree, it is muted in the main checkout too.
        assert!(muted(&repo.join("api"), &tree));
        // A project can be one folder of its repository, in its worktrees too.
        assert!(muted(&tree.join("web/src"), &repo.join("web")));
        assert!(!muted(&tree.join("api"), &repo.join("web")));
        // A name that only starts the same, and a folder above.
        assert!(!muted(&beside, &repo));
        assert!(!muted(base.path(), &repo));
    }
}
