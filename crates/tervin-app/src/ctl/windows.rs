//! Tervin's windows and its settings, for `tervin ctl` (#1020): `list-windows`, `list-settings`,
//! `get-setting`, and the two limits `focus-window` has beside those of every pane verb.
//!
//! `focus-window` is put to Tervin Rules by [`super::acting`] as `focus-pane` is. What it adds is
//! what bringing a window forward can do that moving between tabs cannot: take the keys a person is
//! typing somewhere else. So it is refused while they type, and never makes Tervin the application
//! in front.

use std::collections::BTreeMap;
use std::time::{Duration, Instant};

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
    // `list-panes` names these too.
    for pane in (deps.files)() {
        if let (Some(window), Some(id)) = (pane["window"].as_str(), pane["id"].as_str()) {
            windows
                .entry(window.to_string())
                .or_default()
                .push(id.to_string());
        }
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

/// What a verb takes that takes nothing, for the same reason.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Nothing {}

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

/// How long a `focus-window` waits for that pause before it is refused: one second more, so a
/// person who types the command, or presses Return on its approval, and then rests gets it.
const WAIT: Duration = Duration::from_secs(4);

/// Whether the person is typing now, in any application. Every key counts, the Return that ran the
/// command too: macOS says when a key went down and not which.
pub fn typing() -> bool {
    since_last_key() < PAUSE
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

/// Why `act` is not done now: it would take the keyboard from a person who is using it. Asked of an
/// act they approved as well, since they may have gone on typing after their answer.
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

/// The same after waiting [`WAIT`] for them to stop. Blocks, so on a thread that may.
pub(super) fn interrupts_still(deps: &CtlDeps, act: &Act) -> Option<String> {
    let until = Instant::now() + WAIT;
    loop {
        let why = would_interrupt(deps, act)?;
        if Instant::now() >= until {
            return Some(why);
        }
        std::thread::sleep(Duration::from_millis(100));
    }
}

/// Bring the window `label` in front of Tervin's others.
///
/// `show` orders the window and makes it the one keys go to where Tervin has them already.
/// `set_focus`, which every other summon ends in, would activate Tervin over another application.
pub(super) fn bring_forward(app: &tauri::AppHandle, label: String) {
    let handle = app.clone();
    let asked = app.run_on_main_thread(move || {
        // Asked a last time where keys are handled, so none can come between this and the move.
        if typing() {
            tracing::info!("a window was not brought forward: the person began to type");
            return;
        }
        if let Some(window) = handle.get_webview_window(&label) {
            let _ = window.unminimize();
            let _ = window.show();
        }
    });
    if let Err(e) = asked {
        tracing::warn!("a window was not brought forward: {e}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[cfg(target_os = "macos")]
    fn macos_answers_how_long_ago_a_key_went_down() {
        let since = since_last_key();
        assert!(since.is_finite() && since >= 0.0, "{since}");
    }
}
