//! `tervin://` links on their way to a window (#1003).
//!
//! macOS hands a link over before the window it launched can listen, so an event alone would lose
//! it. The link is held here, already decided by [`crate::commands::navigation_for`], until the
//! window asks. A project link is not held: the host moves the root itself.

use crate::state::AppState;
use crate::window::MAIN_WINDOW;
use serde_json::Value;
use std::path::Path;
use tauri::{AppHandle, Emitter};

/// Told to the window that should ask with [`link_next`].
pub const WAITING_EVENT: &str = "link://waiting";

/// How many can wait. More at once is a program sending them, not a person pressing.
const MOST_WAITING: usize = 20;

static QUEUE: parking_lot::Mutex<Vec<(String, Value)>> = parking_lot::Mutex::new(Vec::new());

/// Hold `link` for `window` and tell it. A window still loading asks when it has loaded.
pub fn hold(app: &AppHandle, state: &AppState, window: &str, link: Value) {
    // Held over the push, so a window closing now is either seen here or finds the link below.
    let closed = state.closed_windows.lock();
    let window = if closed.contains(window) {
        MAIN_WINDOW
    } else {
        window
    };
    if !push(&mut QUEUE.lock(), window, link) {
        tracing::warn!("{MOST_WAITING} links are waiting for a window, so one more was dropped");
        return;
    }
    drop(closed);
    let _ = app.emit_to(window, WAITING_EVENT, ());
}

fn push(queue: &mut Vec<(String, Value)>, window: &str, link: Value) -> bool {
    let room = queue.len() < MOST_WAITING;
    if room {
        queue.push((window.to_string(), link));
    }
    room
}

fn take(queue: &mut Vec<(String, Value)>, window: &str) -> Option<Value> {
    // A folder can go while the window that was launched for it loads. Nothing opens for it then.
    queue.retain(|(held_for, link)| {
        held_for != window
            || link["kind"] != "tab"
            || link["path"]
                .as_str()
                .is_some_and(|path| Path::new(path).is_dir())
    });
    let at = queue.iter().position(|(held_for, _)| held_for == window)?;
    Some(queue.remove(at).1)
}

/// A closed window asks for nothing more, so what it held goes to the first one.
pub fn window_closed(app: &AppHandle, label: &str) {
    hand_over(&mut QUEUE.lock(), label);
    let _ = app.emit_to(MAIN_WINDOW, WAITING_EVENT, ());
}

fn hand_over(queue: &mut [(String, Value)], from: &str) {
    for (held_for, _) in queue.iter_mut().filter(|(held_for, _)| held_for == from) {
        *held_for = MAIN_WINDOW.to_string();
    }
}

/// The oldest link held for the calling window, or nothing.
#[tauri::command]
pub fn link_next(window: tauri::WebviewWindow) -> Option<Value> {
    take(&mut QUEUE.lock(), window.label())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_window_is_given_its_own_links_once_and_in_order() {
        let mut queue = Vec::new();
        for (window, n) in [("main", 1), ("main-2", 2), ("main", 3)] {
            assert!(push(&mut queue, window, n.into()));
        }
        assert_eq!(take(&mut queue, "main"), Some(1.into()));
        assert_eq!(take(&mut queue, "main"), Some(3.into()));
        assert_eq!(take(&mut queue, "main"), None);
        assert_eq!(take(&mut queue, "main-2"), Some(2.into()));
        assert!(push(&mut queue, "main-2", 4.into()));
        hand_over(&mut queue, "main-2");
        assert_eq!(take(&mut queue, "main"), Some(4.into()));
        while push(&mut queue, "main", 0.into()) {}
        assert_eq!(queue.len(), MOST_WAITING);
    }

    #[test]
    fn a_folder_that_went_while_its_link_waited_opens_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let tab = serde_json::json!({ "kind": "tab", "path": dir.path() });
        let mut queue = vec![
            ("main".to_string(), tab.clone()),
            ("main".to_string(), tab.clone()),
        ];
        assert_eq!(take(&mut queue, "main"), Some(tab));
        dir.close().unwrap();
        assert_eq!(take(&mut queue, "main"), None);
        assert!(queue.is_empty());
    }
}
