//! `tervin://` links on their way to a window (#1003).
//!
//! macOS hands a link over before the window it launched can listen, so an event alone would lose
//! it. The link is held here, already decided by [`crate::commands::navigation_for`], until the
//! window asks. A project link is not held: the host moves the root itself.

use serde_json::Value;
use tauri::{AppHandle, Emitter};

/// Told to the window that should ask with [`link_next`].
pub const WAITING_EVENT: &str = "link://waiting";

/// How many can wait. More at once is a program sending them, not a person pressing.
const MOST_WAITING: usize = 20;

static QUEUE: parking_lot::Mutex<Vec<(String, Value)>> = parking_lot::Mutex::new(Vec::new());

/// Hold `link` for `window` and tell it. A window still loading asks when it has loaded.
pub fn hold(app: &AppHandle, window: &str, link: Value) {
    if !push(&mut QUEUE.lock(), window, link) {
        tracing::warn!("{MOST_WAITING} links are waiting for a window, so one more was dropped");
        return;
    }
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
    let at = queue.iter().position(|(held_for, _)| held_for == window)?;
    Some(queue.remove(at).1)
}

/// A closed window asks for nothing more, and what it held would keep its place for good.
pub fn window_closed(label: &str) {
    QUEUE.lock().retain(|(held_for, _)| held_for != label);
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
        while push(&mut queue, "main", 0.into()) {}
        assert_eq!(queue.len(), MOST_WAITING);
    }
}
