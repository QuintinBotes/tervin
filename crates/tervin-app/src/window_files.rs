//! What each window says about files it has open (#1029): the panes that show one, and the files
//! that hold text nobody has written.
//!
//! The page keeps an edit in its own memory, so only the page knows of one. The host has to know
//! too, because it is what quits and what closes a window, and either ends that memory. And a pane
//! that shows a file has no session, so `tervin ctl` would otherwise not know it is there.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use serde::Deserialize;
use serde_json::{json, Value};
use tauri::State;

use crate::state::AppState;

/// One pane that shows a file.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct FilePane {
    pub id: String,
    pub path: String,
    pub cwd: String,
}

/// Everything one window said, last.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
pub struct WindowFiles {
    pub panes: Vec<FilePane>,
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

    /// Each file pane as `list-panes` prints it. `alive` is null, as wherever no
    /// process was observed, so a reader from before there were kinds finds every field it reads.
    pub fn rows(&self) -> Vec<Value> {
        let all = self.0.lock();
        all.iter()
            .flat_map(|(window, files)| {
                files.panes.iter().map(move |pane| {
                    json!({
                        "id": pane.id, "kind": "file", "file": pane.path,
                        "cwd": pane.cwd, "window": window, "alive": null,
                    })
                })
            })
            .collect()
    }
}

/// The calling window's file panes and unsaved files, whole each time, as `pane_places` is.
#[tauri::command]
pub fn window_files(
    state: State<'_, Arc<AppState>>,
    window: tauri::Window,
    panes: Vec<FilePane>,
    unsaved: Vec<String>,
) {
    state
        .window_files
        .told(window.label(), WindowFiles { panes, unsaved });
}

#[cfg(test)]
mod tests {
    use super::*;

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
