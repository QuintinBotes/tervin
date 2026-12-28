//! Tervin's windows and its settings, for `tervin ctl` (#1020): `list-windows`, `list-settings`,
//! `get-setting`, and the two limits `focus-window` has beside those of every pane verb.
//!
//! `focus-window` is put to Tervin Rules by [`super::acting`] as `focus-pane` is. What it adds is
//! what bringing a window forward can do that moving between tabs cannot: take the keys a person is
//! typing somewhere else. So it is refused while they type, and never makes Tervin the application
//! in front.

use std::collections::BTreeMap;
use std::time::{Duration, Instant};

use parking_lot::Mutex;
use serde::Deserialize;
use serde_json::{json, Value};
use tauri::Manager;

use super::acting::Act;
use super::{error, CtlDeps, WindowAct};

/// `list-windows`: each window `list-panes` names, and the panes it names in it.
///
/// Made from those rows alone, so it tells nobody more than they do, and the ids only: a title is
/// what the program in the pane printed.
pub(super) fn list(deps: &CtlDeps) -> Value {
    let mut windows: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for pane in (deps.panes)() {
        windows.entry(pane.window).or_default().push(pane.id);
    }
    let rows: Vec<Value> = windows
        .into_iter()
        .map(|(window, mut panes)| {
            panes.sort_unstable();
            json!({ "window": window, "panes": panes })
        })
        .collect();
    json!({ "ok": true, "windows": rows })
}

/// What `get-setting` takes. Any other field refuses the request: a caller that sent a `value`
/// believes it changed something.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Named {
    name: String,
}

pub(super) fn settings(deps: &CtlDeps) -> Value {
    match crate::settings_file::list(&deps.store) {
        Ok(rows) => json!({ "ok": true, "settings": rows }),
        Err(e) => error(format!("The settings could not be read: {e}")),
    }
}

pub(super) fn setting(deps: &CtlDeps, asked: &Named) -> Value {
    match crate::settings_file::get(&deps.store, &asked.name) {
        Ok(mut row) => {
            row["ok"] = json!(true);
            row
        }
        Err(why) => error(why),
    }
}

/// How long after a key a person still counts as typing. Between two words a hand rests for a
/// second or so; past three it has stopped, and a script that has to wait longer is one that waits
/// for a person who is thinking.
const PAUSE: f64 = 3.0;

/// How much later than its key a Return reaches the host, through the webview and one IPC call.
/// Milliseconds in practice; more than this and the next key could have come.
const ON_ITS_WAY: f64 = 0.15;

static RETURNED: Mutex<Option<Instant>> = Mutex::new(None);

/// The window sent a pane bytes that end in Return.
pub fn returned() {
    *RETURNED.lock() = Some(Instant::now());
}

/// Whether the person is typing now, in any application: a key went down within [`PAUSE`], and it
/// was not the Return that sent a pane a line. That Return is how they run `focus-window`.
pub fn typing() -> bool {
    let returned = RETURNED.lock().map(|at| at.elapsed());
    is_typing(since_last_key(), returned)
}

fn is_typing(key: f64, returned: Option<Duration>) -> bool {
    let sent = returned.is_some_and(|at| at.as_secs_f64() <= key + ON_ITS_WAY);
    key < PAUSE && !sent
}

/// Seconds since a key went down, from macOS. It does not say which, and asks no permission.
#[cfg(target_os = "macos")]
fn since_last_key() -> f64 {
    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGEventSourceSecondsSinceLastEventType(state: i32, event: u32) -> f64;
    }
    /// `kCGEventSourceStateCombinedSessionState`: this login session, a remote keyboard included.
    const SESSION: i32 = 0;
    /// `kCGEventKeyDown`.
    const KEY_DOWN: u32 = 10;
    // SAFETY: two integers in and a double out; the function keeps nothing.
    unsafe { CGEventSourceSecondsSinceLastEventType(SESSION, KEY_DOWN) }
}

/// Nothing says when a key went down here, so the person is taken to be typing.
#[cfg(not(target_os = "macos"))]
fn since_last_key() -> f64 {
    0.0
}

/// Why `act`, allowed without a question, is not done now: it would take the keyboard from a
/// person who is using it. Not asked of an act they approved, since that is their answer.
pub(super) fn would_interrupt(deps: &CtlDeps, act: &Act) -> Option<String> {
    let focuses = matches!(
        act,
        Act::Window {
            act: WindowAct::FocusWindow,
            ..
        }
    );
    (focuses && (deps.typing)())
        .then(|| "the person is typing; ask again once they have stopped".to_string())
}

/// Bring the window `label` in front of Tervin's others, and give it the keyboard only where
/// Tervin has it already.
pub(super) fn bring_forward(app: &tauri::AppHandle, label: String) {
    let handle = app.clone();
    let asked = app.run_on_main_thread(move || {
        if in_front() {
            return crate::hotkey::summon_window(&handle, &label);
        }
        // `show` orders a window without activating the application; `set_focus` would do both.
        if let Some(window) = handle.get_webview_window(&label) {
            let _ = window.unminimize();
            let _ = window.show();
        }
    });
    if let Err(e) = asked {
        tracing::warn!("a window was not brought forward: {e}");
    }
}

#[cfg(target_os = "macos")]
fn in_front() -> bool {
    objc2::MainThreadMarker::new()
        .is_some_and(|mtm| objc2_app_kit::NSApplication::sharedApplication(mtm).isActive())
}

#[cfg(not(target_os = "macos"))]
fn in_front() -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_key_is_typing_until_a_pause_and_the_return_of_a_line_is_not() {
        let ago = |s: f64| Some(Duration::from_secs_f64(s));
        assert!(is_typing(0.1, None));
        assert!(!is_typing(PAUSE, None));
        // The Return is the last key, and arrived a moment after it.
        assert!(!is_typing(0.40, ago(0.39)));
        assert!(!is_typing(0.40, ago(0.41)));
        // A key after the Return is typing again.
        assert!(is_typing(0.1, ago(1.0)));
    }

    #[test]
    #[cfg(target_os = "macos")]
    fn macos_answers_how_long_ago_a_key_went_down() {
        let since = since_last_key();
        assert!(since.is_finite() && since >= 0.0, "{since}");
    }
}
