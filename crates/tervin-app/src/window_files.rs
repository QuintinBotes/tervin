//! What each window says about its panes that are no terminal (#1029), which show a file, a
//! Thread's conversation or a browser page, and about the files that hold text nobody has written.
//!
//! The page keeps an edit in its own memory, so only the page knows of one. The host has to know
//! too, because it is what quits and what closes a window, and either ends that memory. And a pane
//! that shows either has no session, so `tervin ctl` would otherwise not know it is there.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use serde::Deserialize;
use serde_json::{json, Value};
use tauri::State;

use crate::state::AppState;

/// One pane that is no terminal.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(try_from = "SaidPane")]
pub struct ContentPane {
    pub id: String,
    pub cwd: String,
    pub shows: Shows,
}

/// As the window says it: one of the three and never two, which a flattened enum would not check.
#[derive(Deserialize)]
struct SaidPane {
    id: String,
    cwd: String,
    path: Option<String>,
    thread: Option<String>,
    page: Option<String>,
}

impl TryFrom<SaidPane> for ContentPane {
    type Error = &'static str;
    fn try_from(said: SaidPane) -> Result<Self, Self::Error> {
        let shows = match (said.path, said.thread, said.page) {
            (Some(path), None, None) => Shows::Path(path),
            (None, Some(thread), None) => Shows::Thread(thread),
            (None, None, Some(page)) => Shows::Page(page),
            _ => {
                return Err(
                    "a pane that is no terminal shows a path, a thread or a page, and only one",
                )
            }
        };
        Ok(Self {
            id: said.id,
            cwd: said.cwd,
            shows,
        })
    }
}

/// What it shows.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Shows {
    /// A file, by its path.
    Path(String),
    /// A Thread's conversation, by the id `list-threads` prints. The agent is not in the pane.
    Thread(String),
    /// A browser page: its site where it is on this machine, and `internet` where it is not, since
    /// no agent is told where the person went (#940).
    Page(String),
}

/// Everything one window said, last.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
pub struct WindowFiles {
    pub panes: Vec<ContentPane>,
    pub unsaved: Vec<String>,
}

/// Whether any window holds unsaved text. Beside the lists because `applicationShouldTerminate:`
/// asks it before it asks anything that could take time.
static ANY_UNSAVED: AtomicBool = AtomicBool::new(false);

pub fn any_unsaved() -> bool {
    ANY_UNSAVED.load(Ordering::Acquire)
}

#[derive(Default)]
pub struct AllFiles(parking_lot::Mutex<HashMap<String, WindowFiles>>);

impl AllFiles {
    pub fn told(&self, window: &str, files: WindowFiles) {
        let mut all = self.0.lock();
        all.insert(window.to_string(), files);
        Self::mark(&all);
    }

    pub fn window_closed(&self, window: &str) {
        let mut all = self.0.lock();
        all.remove(window);
        Self::mark(&all);
    }

    fn mark(all: &HashMap<String, WindowFiles>) {
        let any = all.values().any(|files| !files.unsaved.is_empty());
        ANY_UNSAVED.store(any, Ordering::Release);
    }

    /// The files with unsaved text, of one window or of all, each named once.
    pub fn unsaved(&self, window: Option<&str>) -> Vec<String> {
        let all = self.0.lock();
        let mut paths: Vec<String> = all
            .iter()
            .filter(|(label, _)| window.is_none_or(|window| window == *label))
            .flat_map(|(_, files)| files.unsaved.iter().cloned())
            .collect();
        paths.sort();
        paths.dedup();
        paths
    }

    /// Whether closing `window` would end a pane that is no terminal, or lose unsaved text.
    pub fn holds_any(&self, window: &str) -> bool {
        (self.0.lock().get(window)).is_some_and(|f| !f.panes.is_empty() || !f.unsaved.is_empty())
    }

    /// Each of these panes as `list-panes` prints it. `alive` is null, as wherever no
    /// process was observed, so a reader from before there were kinds finds every field it reads.
    pub fn rows(&self) -> Vec<Value> {
        let all = self.0.lock();
        all.iter()
            .flat_map(|(window, files)| {
                files.panes.iter().map(move |pane| {
                    let mut row = json!({
                        "id": pane.id, "cwd": pane.cwd, "window": window, "alive": null,
                    });
                    let (kind, what) = match &pane.shows {
                        Shows::Path(path) => ("file", path),
                        Shows::Thread(id) => ("thread", id),
                        Shows::Page(site) => ("page", site),
                    };
                    row["kind"] = json!(kind);
                    row[kind] = json!(what);
                    row
                })
            })
            .collect()
    }
}

/// The calling window's panes that are no terminal, and its unsaved files, whole each time, as `pane_places` is.
#[tauri::command]
pub fn window_files(
    state: State<'_, Arc<AppState>>,
    window: tauri::Window,
    panes: Vec<ContentPane>,
    unsaved: Vec<String>,
) {
    let pages: Vec<&str> = (panes.iter())
        .filter(|pane| matches!(pane.shows, Shows::Page(_)))
        .map(|pane| pane.id.as_str())
        .collect();
    state.pages.keep_only(window.label(), &pages);
    state
        .window_files
        .told(window.label(), WindowFiles { panes, unsaved });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_window_says_what_each_pane_shows_as_a_path_a_thread_or_a_page_and_never_two() {
        let read = |said| serde_json::from_value::<ContentPane>(said);
        let shows = |said| read(said).map(|pane| pane.shows);
        let file = json!({ "id": "a", "cwd": "/p", "path": "/p/a.rs" });
        assert_eq!(shows(file).unwrap(), Shows::Path("/p/a.rs".into()));
        let talk = json!({ "id": "b", "cwd": "/p", "thread": "t1" });
        assert_eq!(shows(talk).unwrap(), Shows::Thread("t1".into()));
        let page = json!({ "id": "c", "cwd": "/p", "page": "internet" });
        assert_eq!(shows(page).unwrap(), Shows::Page("internet".into()));
        assert!(read(json!({ "id": "d", "cwd": "/p" })).is_err());
        assert!(read(json!({ "id": "e", "cwd": "/p", "page": "x", "path": "/p/a" })).is_err());
    }

    #[test]
    fn unsaved_text_is_known_until_its_window_goes_and_a_file_in_two_windows_is_named_once() {
        let files = AllFiles::default();
        let holding = |path: &str| WindowFiles {
            panes: Vec::new(),
            unsaved: vec![path.to_string()],
        };
        files.told("main", holding("/p/a.rs"));
        files.told("window-2", holding("/p/a.rs"));
        assert_eq!(files.unsaved(None), ["/p/a.rs"]);
        assert_eq!(files.unsaved(Some("window-2")), ["/p/a.rs"]);
        assert!(any_unsaved());

        files.window_closed("window-2");
        assert!(files.unsaved(Some("window-2")).is_empty());
        assert!(any_unsaved(), "the other window still holds it");
        files.told("main", WindowFiles::default());
        assert!(!any_unsaved());
    }
}
