//! Which extras are on for a project: Tervin's own screens, what its agents load, and the outside
//! services Tervin asks for it (#1070).
//!
//! A project nobody has used in Tervin opens as a plain terminal, and one used before keeps
//! everything. One row a project, in the settings table and never in the project's own files: a
//! repository that could switch something on would do it by being cloned.
//!
//! [`folder`] is the one answer to whose switches a directory has, for every reader and writer.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use block_engine::Store;
use serde::{Deserialize, Serialize};

pub mod agents;
pub mod services;

use crate::commands::{blocking, CommandError, Result};
use crate::state::{carries_no_intent, enclosing_project, AppState};

/// Before a project's folder. Only this module writes under it.
pub const PREFIX: &str = "project.extras.";

/// Under the prefix, so that no other command can write it either. A folder begins with `/`, so
/// no project's row is this one.
const SINCE: &str = "project.extras.since";

/// Told to every window when a switch moved.
const EVENT: &str = "project://extras";

/// The screens that can be switched; [`agents::can_switch`] and [`services`] have the rest. Terminal and Settings are
/// not here, and nor is anything that holds an agent back, so no write can name one and a row that names one anyway switches nothing.
const SCREENS: [&str; 4] = [
    "screen:board",
    "screen:agents",
    "screen:review",
    "screen:messageBox",
];

/// The rows other parts of Tervin keep for one project, each with its folder at the end.
const KEPT_BY_FOLDER: [&str; 8] = [
    crate::state::WORKSPACE_CONSENT_PREFIX,
    crate::muse_trust::PREFIX,
    crate::project_rules::APPROVAL_PREFIX,
    crate::language_server::AGREED_PREFIX,
    crate::knowledge::INDEX_PREFIX,
    crate::knowledge::EMBEDDER_PREFIX,
    crate::knowledge::TRANSCRIPTS_PREFIX,
    crate::knowledge::ANSWERED_PREFIX,
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Base {
    All,
    Plain,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Row {
    v: u32,
    base: Base,
    /// Whatever is not as `base` says. One this build does not know is kept as it was.
    except: Vec<String>,
}

impl Row {
    fn of(base: Base) -> Self {
        Self {
            v: 1,
            base,
            except: Vec::new(),
        }
    }

    fn is_on(&self, extra: &str) -> bool {
        (self.base == Base::All) != self.except.iter().any(|one| one == extra)
    }

    fn set(&mut self, extra: &str, on: bool) {
        if self.is_on(extra) != on {
            match self.except.iter().position(|one| one == extra) {
                Some(at) => drop(self.except.remove(at)),
                None => self.except.push(extra.to_string()),
            }
        }
    }
}

/// The project a directory's switches are kept for, or `None` where there is none to keep: home
/// and what is above it, a directory that is gone, and one whose name is not UTF-8.
pub fn folder(dir: &Path) -> Option<String> {
    folder_under(dir, dirs::home_dir().as_deref())
}

fn folder_under(dir: &Path, home: Option<&Path>) -> Option<String> {
    match whose_under(dir, home) {
        Whose::Project(folder) => Some(folder),
        Whose::Nobody | Whose::Unknown => None,
    }
}

/// Whose a directory is. The two without a project are kept apart for what is sent: home is
/// known to be no project's, and one that cannot be told may be a project with a service off.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Whose {
    Project(String),
    /// Home and what is above it.
    Nobody,
    /// It is gone, or its name is not UTF-8.
    Unknown,
}

fn whose_under(dir: &Path, home: Option<&Path>) -> Whose {
    let home = home.map(|home| home.canonicalize().unwrap_or_else(|_| home.to_path_buf()));
    let home = home.as_deref();
    let project = |at: &Path| {
        let top = || enclosing_project(at, home).unwrap_or_else(|| at.to_path_buf());
        (!carries_no_intent(at, home)).then(top)
    };
    let Some(real) = dir.canonicalize().ok().filter(|real| real.is_dir()) else {
        return Whose::Unknown;
    };
    let Some(found) = project(&real) else {
        return Whose::Nobody;
    };
    let main = main_checkout(&found).and_then(|main| project(&main));
    match main.unwrap_or(found).to_str() {
        Some(folder) => Whose::Project(folder.to_string()),
        None => Whose::Unknown,
    }
}

/// The checkout that `top`, canonical, is a linked worktree of, where that checkout's own record
/// of the worktree names `top` back. Anybody can write a `.git` file that names a checkout.
///
/// Read from git's files and not asked of git: this runs at the start, before the window.
fn main_checkout(top: &Path) -> Option<PathBuf> {
    // A folder in a main checkout. Anything else that is no file could keep a reader waiting.
    let git = top.join(".git");
    let text = git.is_file().then(|| std::fs::read_to_string(git))?.ok()?;
    let record = top.join(text.strip_prefix("gitdir:")?.trim());
    let record = record.canonicalize().ok()?;
    // `<main>/.git/worktrees/<name>`. A submodule's is `.git/modules/…`, which is no checkout.
    let worktrees = record.parent().filter(|dir| dir.ends_with("worktrees"))?;
    let git = worktrees.parent().filter(|dir| dir.ends_with(".git"))?;
    let back = std::fs::read_to_string(record.join("gitdir")).ok()?;
    let back = record.join(back.trim());
    let named = back.parent()?.canonicalize().ok()?;
    (named == top).then(|| git.parent().map(Path::to_path_buf))?
}

/// A project's row as it is stored, what it means, and whether it could be read. One that could
/// not reads as everything on, which [`services`] does not go by, and so does every project until
/// the one reading is done.
fn standing(store: &Store, folder: &str) -> (Option<String>, Row, bool) {
    let unread = |why: &str| {
        tracing::warn!("the extras of a project could not be read: {why}");
        (None, Row::of(Base::All), false)
    };
    match store.kv_get(&format!("{PREFIX}{folder}")) {
        Err(e) => unread(&e.to_string()),
        Ok(Some(raw)) => match serde_json::from_str::<Row>(&raw) {
            Ok(row) if row.v == 1 => (Some(raw), row, true),
            _ => (
                Some(raw),
                unread("it is not in a form this build knows").1,
                false,
            ),
        },
        Ok(None) => match store.kv_get(SINCE) {
            Ok(Some(_)) => (None, Row::of(Base::Plain), true),
            Ok(None) => (None, Row::of(Base::All), true),
            Err(e) => unread(&e.to_string()),
        },
    }
}

/// Whether a row says what its project has. Not where it could not be read, and not before the one
/// reading of the projects used before, when a project without a row may be a new one.
fn is_known(raw: Option<&str>, row: &Row, readable: bool) -> bool {
    readable && (raw.is_some() || row.base == Base::Plain)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Switch {
    pub id: &'static str,
    pub on: bool,
}

/// The switches of the project in front.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Extras {
    /// The folder they are kept for, which a change names back. `None` where no project is open.
    pub project: Option<String>,
    /// False where what its project has is not [known](is_known), so everything is on but the services.
    pub readable: bool,
    pub screens: Vec<Switch>,
    pub services: Vec<Switch>,
}

pub fn of(store: &Store, root: &Path) -> Extras {
    let project = folder(root);
    let (row, readable) = match &project {
        Some(folder) => {
            let (raw, row, readable) = standing(store, folder);
            let known = is_known(raw.as_deref(), &row, readable);
            (row, known)
        }
        None => (Row::of(Base::All), true),
    };
    let screens = SCREENS.map(|id| Switch {
        id,
        on: row.is_on(id),
    });
    let services = services::ALL.map(|id| Switch {
        id,
        on: readable && row.is_on(id),
    });
    Extras {
        project,
        readable,
        screens: screens.to_vec(),
        services: services.to_vec(),
    }
}

/// Another writer between every read and its swap this often is a fault and not a person.
const TRIES: usize = 8;

/// Switch one extra of the project in front. `shown` is the folder the person was looking at.
pub fn set(
    store: &Store,
    board: &tervin_work::Store,
    root: &Path,
    shown: &str,
    extra: &str,
    on: bool,
) -> Result<Extras> {
    let service = services::ALL.contains(&extra);
    if !SCREENS.contains(&extra) && !service && !agents::can_switch(extra) {
        return Err(CommandError::new(
            "project_extra_unknown",
            format!("{extra} cannot be switched. Nothing was changed."),
        ));
    }
    if folder(root).as_deref() != Some(shown) {
        return Err(CommandError::new(
            "project_changed",
            "Another project was opened meanwhile, so nothing was changed.",
        ));
    }
    let key = format!("{PREFIX}{shown}");
    for _ in 0..TRIES {
        let (raw, mut row, readable) = standing(store, shown);
        let known = is_known(raw.as_deref(), &row, readable);
        // Held until the row is written, so that no run is leased for a project as SCF goes off for
        // it. Any change to a row that is not known writes it off.
        let scf_goes_off = extra == services::SCF && !on || extra != services::SCF && !known;
        let _none_leased = (scf_goes_off
            .then(|| crate::scf_runner::none_leased(store, board, shown)))
        .transpose()
        .map_err(|why| CommandError::new("scf_leased", why))?;
        if !known {
            // The change is from what was drawn, which is every service off.
            for id in services::ALL {
                row.set(id, false);
            }
        }
        row.set(extra, on);
        if store.kv_swap(&key, raw.as_deref(), &serde_json::to_string(&row)?)? {
            if scf_goes_off {
                crate::scf::stop_switched_off();
            }
            return Ok(of(store, root));
        }
    }
    Err(CommandError::new(
        "project_extras_busy",
        "The switch could not be saved. Try again.",
    ))
}

/// Work out, once, which projects were used before there were switches, and keep everything on
/// for each. Where it fails nothing is marked, so everything stays on and the next start tries.
///
/// For the start of the window, before anything can open a pane or move the project: a folder
/// that is opened from then on is a new one.
pub fn read_used_projects(store: &Store, board: &tervin_work::Store) {
    let read = used_projects(store, board).and_then(|used| {
        let all = serde_json::to_string(&Row::of(Base::All))?;
        let rows: Vec<_> = (used.into_iter())
            .map(|folder| (format!("{PREFIX}{folder}"), all.clone()))
            .collect();
        Ok(store.kv_once(SINCE, &tervin_core::now().to_rfc3339(), &rows)?)
    });
    match read {
        Ok(_) => {}
        Err(e) => tracing::warn!("the projects used before could not be worked out: {e}"),
    }
}

fn used_projects(store: &Store, board: &tervin_work::Store) -> anyhow::Result<BTreeSet<String>> {
    if store.kv_get(SINCE)?.is_some() {
        return Ok(BTreeSet::new());
    }
    // Named as a project by something a person did in it.
    let mut named: Vec<String> = store
        .kv_get(crate::state::LAST_PROJECT_KEY)?
        .into_iter()
        .collect();
    named.extend(board.project_roots()?);
    named.extend(crate::past_notices::muted_projects(store));
    for prefix in KEPT_BY_FOLDER {
        for row in store.kv_under(prefix)? {
            let (Ok((key, _)) | Err(key)) = row;
            named.extend(key.find('/').map(|at| key[at..].to_string()));
        }
    }
    // Only been in, which says nothing of a folder that is gone.
    let mut visited: Vec<String> = (store.recent_directories()?.into_iter())
        .map(|dir| dir.path)
        .collect();
    visited.extend(store.local_block_directories()?);

    let mut used: BTreeSet<String> = visited
        .iter()
        .filter_map(|dir| folder(Path::new(dir)))
        .collect();
    let home = dirs::home_dir();
    for root in named {
        let at = Path::new(&root);
        // One on a disk that is not mounted is still a project that was used.
        let unmounted = at.is_absolute() && !at.exists() && !carries_no_intent(at, home.as_deref());
        used.extend(folder(at).or_else(|| unmounted.then(|| root.clone())));
    }
    Ok(used)
}

type App<'a> = tauri::State<'a, Arc<AppState>>;

/// The switches of the project in front.
#[tauri::command]
pub async fn project_extras_get(state: App<'_>) -> Result<Extras> {
    let state = Arc::clone(&state);
    blocking(move || Ok(of(&state.store, &state.project_root()))).await
}

/// What the agents Tervin starts could have in the project in front, and what is off of it. Asks
/// each agent's own program, so it is the page's to call and nobody else's.
#[tauri::command]
pub async fn project_extras_agents(state: App<'_>) -> Result<Vec<agents::AgentGroup>> {
    let state = Arc::clone(&state);
    blocking(move || {
        let profiles = state.profiles.read().profiles.clone();
        Ok(agents::listed(
            &state.store,
            &state.project_root(),
            &profiles,
        ))
    })
    .await
}

/// Switch one extra on or off for the project in front. `project` is the folder the person was
/// shown, and is only compared.
#[tauri::command]
pub async fn project_extras_set(
    state: App<'_>,
    app: tauri::AppHandle,
    project: String,
    extra: String,
    on: bool,
) -> Result<Extras> {
    use tauri::Emitter;
    let state = Arc::clone(&state);
    blocking(move || {
        let root = state.project_root();
        let now = set(&state.store, &state.work, &root, &project, &extra, on)?;
        let _ = app.emit(EVENT, ());
        Ok(now)
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Place {
        // First, so that it is dropped before the directory it is in.
        store: Store,
        board: tervin_work::Store,
        dir: tempfile::TempDir,
    }

    impl Place {
        fn new() -> Self {
            let dir = tempfile::tempdir().unwrap();
            Self {
                store: Store::open(&dir.path().join("workspace.db")).unwrap(),
                board: tervin_work::Store::open(&dir.path().join("board.db")).unwrap(),
                dir,
            }
        }

        fn folder(&self, name: &str) -> PathBuf {
            let dir = self.dir.path().join(name);
            std::fs::create_dir_all(&dir).unwrap();
            dir.canonicalize().unwrap()
        }

        fn repository(&self, name: &str) -> PathBuf {
            let dir = self.folder(name);
            git(&dir, &["init", "-q"]);
            git(
                &dir,
                &[
                    "-c",
                    "user.name=t",
                    "-c",
                    "user.email=t@example.com",
                    "commit",
                    "-q",
                    "--allow-empty",
                    "-m",
                    "one",
                ],
            );
            dir
        }

        fn read(&self) {
            read_used_projects(&self.store, &self.board);
        }

        fn on(&self, dir: &Path) -> Vec<&'static str> {
            let on = of(&self.store, dir).screens.into_iter();
            on.filter(|one| one.on).map(|one| one.id).collect()
        }

        fn set(&self, root: &Path, extra: &str, on: bool) -> Result<Extras> {
            let shown = folder(root).unwrap();
            set(&self.store, &self.board, root, &shown, extra, on)
        }
    }

    fn git(dir: &Path, args: &[&str]) {
        let out = std::process::Command::new("git")
            .arg("-C")
            .arg(dir)
            .args(args)
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "{}",
            String::from_utf8_lossy(&out.stderr)
        );
    }

    fn visit(place: &Place, dir: &Path) {
        place.store.record_directory(dir.to_str().unwrap()).unwrap();
    }

    const NONE: [&str; 0] = [];

    #[test]
    fn a_folder_never_opened_is_plain_and_one_used_before_keeps_everything() {
        let place = Place::new();
        let (last, been_in, on_board, asked) = (
            place.folder("last"),
            place.folder("been in"),
            place.repository("on the board"),
            place.folder("asked"),
        );
        let text = |dir: &Path| dir.to_str().unwrap().to_string();
        place
            .store
            .kv_set(crate::state::LAST_PROJECT_KEY, &text(&last))
            .unwrap();
        visit(&place, &been_in);
        let note = text(&on_board);
        place
            .board
            .add_note(&note, "person", "a note", tervin_core::now())
            .unwrap();
        place
            .store
            .kv_set(&crate::state::consent_key(&asked), "{}")
            .unwrap();
        place.read();

        for used in [&last, &been_in, &on_board, &asked] {
            assert_eq!(place.on(used), SCREENS, "{}", used.display());
        }
        assert_eq!(place.on(&place.folder("new")), NONE);
    }

    #[test]
    fn a_repository_cloned_into_a_used_folder_is_plain() {
        let place = Place::new();
        let projects = place.folder("projects");
        visit(&place, &projects);
        place.read();
        assert_eq!(place.on(&projects), SCREENS);
        assert_eq!(place.on(&place.repository("projects/new")), NONE);
        assert_eq!(place.on(&place.folder("projects/loose")), NONE);
    }

    #[test]
    fn home_and_what_is_above_it_is_no_project() {
        let place = Place::new();
        let home = place.folder("users/me");
        let at = |dir: &Path| folder_under(dir, Some(&home));
        assert_eq!(at(&home), None);
        assert_eq!(at(&place.folder("users")), None);
        assert_eq!(at(Path::new("/")), None);
        let inside = place.folder("users/me/notes");
        assert_eq!(at(&inside).as_deref(), inside.to_str());
    }

    #[test]
    fn a_visit_to_a_subfolder_makes_no_row_of_its_own() {
        let place = Place::new();
        let repo = place.repository("repo");
        let src = place.folder("repo/src");
        visit(&place, &repo);
        visit(&place, &src);
        place.read();
        let rows = place.store.kv_under(PREFIX).unwrap();
        assert_eq!(rows.len(), 2, "the project's and the marker: {rows:?}");

        // So what is switched off for the project is off there too.
        place.set(&repo, "screen:board", false).unwrap();
        assert!(!place.on(&src).contains(&"screen:board"));
    }

    #[test]
    fn a_linked_worktree_has_its_projects_switches() {
        let place = Place::new();
        let repo = place.repository("repo");
        place.read();
        let tree = place.dir.path().join("tree");
        git(&repo, &["worktree", "add", "-q", tree.to_str().unwrap()]);
        place.set(&tree, "screen:review", true).unwrap();
        assert_eq!(place.on(&repo), ["screen:review"]);
        assert_eq!(folder(&tree), folder(&repo));
    }

    #[test]
    fn a_git_file_that_names_a_checkout_which_does_not_list_it_gets_nothing() {
        let place = Place::new();
        let repo = place.repository("repo");
        visit(&place, &repo);
        place.read();
        let tree = place.dir.path().join("tree");
        git(&repo, &["worktree", "add", "-q", tree.to_str().unwrap()]);
        assert_eq!(place.on(&tree), SCREENS);

        // The worktree's own `.git` file, copied, and then linked to.
        let copied = place.folder("copied");
        std::fs::copy(tree.join(".git"), copied.join(".git")).unwrap();
        let linked = place.folder("linked");
        std::os::unix::fs::symlink(tree.join(".git"), linked.join(".git")).unwrap();
        for forged in [copied, linked] {
            assert_eq!(folder(&forged).as_deref(), forged.to_str());
            assert_eq!(place.on(&forged), NONE);
        }
    }

    #[test]
    fn a_folder_whose_name_is_not_utf8_shares_no_row_with_another() {
        use std::os::unix::ffi::OsStrExt;
        let place = Place::new();
        let name = std::ffi::OsStr::from_bytes(b"caf\xe9");
        let dir = place.dir.path().join(name);
        // macOS refuses to make one, and then there is nothing to mistake.
        if std::fs::create_dir(&dir).is_ok() {
            assert_eq!(folder(&dir), None);
        }
    }

    #[test]
    fn two_windows_changing_two_switches_keep_both() {
        let place = Place::new();
        let repo = place.folder("repo");
        visit(&place, &repo);
        place.read();
        // Each through a connection of its own, as two windows of two Tervins have, and let go at
        // once, over and over: a write that loses another's is only sometimes in its way.
        let stores = SCREENS.map(|extra| {
            (
                extra,
                Store::open(&place.dir.path().join("workspace.db")).unwrap(),
            )
        });
        let shown = repo.to_str().unwrap();
        for round in 0..50 {
            let on = round % 2 == 1;
            let together = std::sync::Barrier::new(SCREENS.len());
            std::thread::scope(|scope| {
                for (extra, store) in &stores {
                    scope.spawn(|| {
                        together.wait();
                        set(store, &place.board, &repo, shown, extra, on).unwrap();
                    });
                }
            });
            let all: &[&str] = if on { &SCREENS } else { &[] };
            assert_eq!(place.on(&repo), all, "round {round}");
        }
    }

    #[test]
    fn a_change_for_a_project_no_longer_in_front_is_refused() {
        let place = Place::new();
        place.read();
        let (shown, in_front) = (place.folder("shown"), place.folder("in front"));
        let refused = set(
            &place.store,
            &place.board,
            &in_front,
            shown.to_str().unwrap(),
            "screen:board",
            true,
        );
        assert_eq!(refused.unwrap_err().code, "project_changed");
        assert_eq!(place.on(&shown), NONE);
        assert_eq!(place.on(&in_front), NONE);
    }

    #[test]
    fn the_one_time_reading_runs_once_and_a_crash_in_it_leaves_everything_on() {
        let place = Place::new();
        let (used, later) = (place.folder("used"), place.folder("later"));
        visit(&place, &used);
        // Cut short, nothing is marked.
        assert_eq!(place.on(&later), SCREENS);
        // And what was switched meanwhile stands.
        place.set(&used, "screen:agents", false).unwrap();

        place.read();
        assert!(!place.on(&used).contains(&"screen:agents"));
        assert!(place.on(&used).contains(&"screen:board"));
        visit(&place, &later);
        place.read();
        assert_eq!(place.on(&later), NONE);
    }

    #[test]
    fn a_remote_folder_is_no_project_used_here() {
        let place = Place::new();
        let same_path = place.folder("srv");
        let block = block_engine::Block::new(
            tervin_core::PaneId::new(),
            tervin_core::SessionId::new(),
            "ls",
            same_path.to_str().unwrap(),
            "build-box",
        );
        place.store.upsert_block(&block).unwrap();
        place.read();
        assert_eq!(place.on(&same_path), NONE);
    }

    #[test]
    fn a_repository_cannot_switch_anything_on() {
        let place = Place::new();
        place.read();
        let repo = place.repository("repo");
        let row = serde_json::to_string(&Row::of(Base::All)).unwrap();
        let own = place.folder("repo/.tervin");
        for name in ["extras.json", "settings.toml", "project.extras.json"] {
            std::fs::write(own.join(name), &row).unwrap();
        }
        assert_eq!(place.on(&repo), NONE);
    }

    #[test]
    fn no_write_can_name_rules_publish_guard_or_circuit_breaker() {
        let place = Place::new();
        place.read();
        let repo = place.folder("repo");
        for extra in [
            "screen:terminal",
            "screen:settings",
            "rules",
            "plugin:claude:publish-guard@any",
            "plugin:codex:circuit-breaker@any",
        ] {
            let refused = place.set(&repo, extra, false).unwrap_err();
            assert_eq!(refused.code, "project_extra_unknown", "{extra}");
        }
        assert_eq!(
            place.store.kv_under(PREFIX).unwrap().len(),
            1,
            "only the marker"
        );
    }

    #[test]
    fn a_row_that_cannot_be_read_draws_everything_and_says_so() {
        let place = Place::new();
        place.read();
        let repo = place.folder("repo");
        let key = format!("{PREFIX}{}", repo.display());
        for raw in ["{", r#"{"v":2,"base":"plain","except":[]}"#] {
            place.store.kv_set(&key, raw).unwrap();
            assert!(!of(&place.store, &repo).readable);
            assert_eq!(place.on(&repo), SCREENS);
        }
        // The next change is from what was drawn.
        let now = place.set(&repo, "screen:board", false).unwrap();
        assert!(now.readable);
        assert_eq!(place.on(&repo), &SCREENS[1..]);
    }

    #[test]
    fn what_a_later_version_switched_is_kept() {
        let place = Place::new();
        place.read();
        let repo = place.folder("repo");
        let key = format!("{PREFIX}{}", repo.display());
        let later = r#"{"v":1,"base":"plain","except":["service:x"]}"#;
        place.store.kv_set(&key, later).unwrap();
        place.set(&repo, "screen:board", true).unwrap();
        let raw = place.store.kv_get(&key).unwrap().unwrap();
        assert!(raw.contains("service:x"), "{raw}");
    }
}
