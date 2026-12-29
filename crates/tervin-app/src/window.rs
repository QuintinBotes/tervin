//! What the close button does, and how Tervin comes back afterwards.
//!
//! Until this module existed, the red button ended the process. That is what a Tauri
//! application does by default — the last window closing destroys the only window, the
//! event loop has nothing left to run, and the application exits — and on macOS it is
//! the wrong answer twice over. It is not the convention: Mail, Messages, Music and
//! every document-less application on the system keep running with no window, which is
//! why ⌘W and ⌘Q are two different keys. And it costs more here than it does in those,
//! because a Tervin window is holding shells: closing it kills every process in every
//! pane that the supervisor daemon is not carrying.
//!
//! So a close request hides the window and the process goes on running. The three
//! things that makes true are here, and they are one unit rather than three changes:
//!
//!  1. [`close_intent`] decides, and is pure, because nothing else about this can be
//!     tested — a `cargo test` binary is not an application, has no window server
//!     connection, and cannot be sent a close request. The rule is the claim; whether
//!     the button then does it is unobserved.
//!  2. [`hide`] emits [`HIDDEN_EVENT`] *before* it hides, because the webview's
//!     `pagehide` listener — which is what flushes the session to SQLite — does not fire
//!     for a window that is merely hidden. Without that emit, hiding would silently
//!     become the way to lose your layout.
//!  3. [`reopened`] answers the Dock icon. A window that can be put away and not
//!     retrieved is worse than one that cannot be put away, so nothing in this module
//!     may ship without a route back.
//!
//! **Three routes back, and the reason there are three.** The global hotkey
//! ([`crate::hotkey::summon`]) is unset on a fresh profile, so it cannot be the only
//! one. The menu bar extra's "Open Tervin" is always there but only on a platform with
//! a status bar, and only if the status item could be created at all — both are logged
//! failures rather than guarantees. The Dock icon is the one macOS itself provides, and
//! it is the one a person reaches for without being told. Any of the three is enough;
//! all three exist because each has a way of not being there.
//!
//! **What this deliberately does not touch.** ⌘Q still quits, and not by accident:
//! `CloseRequested` reaches tao only from `windowShouldClose:`
//! (`tao/src/platform_impl/macos/window_delegate.rs:327`), and `NSApplication`'s
//! `terminate:` — which is what the application menu's Quit sends — closes windows
//! without asking that method. So [`CloseIntent::HideToBackground`] cannot wedge a quit,
//! and `RunEvent::Exit` still arrives to reap the `ssh -N` children in `lib.rs`.

use tauri::{AppHandle, Emitter, Manager};

use tervin_core::Platform;

/// Whom a launch tells what its agent does. The window hears it as events; a launch from the
/// command line has none ([`Nobody`]), and stores the same rows (#1034).
pub trait Tells: Clone + Send + Sync + 'static {
    /// Dropped where nobody listens: what must last is in the store, never only here.
    fn tell(&self, event: &str, payload: impl serde::Serialize + Clone);
    /// The application, for what only it can go on with, such as a Task's checks.
    fn window(&self) -> Option<&AppHandle>;
}

impl Tells for AppHandle {
    fn tell(&self, event: &str, payload: impl serde::Serialize + Clone) {
        let _ = self.emit(event, payload);
    }
    fn window(&self) -> Option<&AppHandle> {
        Some(self)
    }
}

/// No window is open.
#[derive(Clone, Copy)]
pub struct Nobody;

impl Tells for Nobody {
    fn tell(&self, _: &str, _: impl serde::Serialize + Clone) {}
    fn window(&self) -> Option<&AppHandle> {
        None
    }
}

/// The label of the window the workspace runs in.
///
/// One definition. `hotkey.rs` and `commands.rs` each carried their own copy of this
/// string, which was harmless while nothing else looked a window up by name and stops
/// being harmless the moment a second one decides what a close request means: two
/// spellings of "main" would be a close handler that hides one window and a summon that
/// looks for another.
pub const MAIN_WINDOW: &str = "main";

/// The label every workspace window after the first carries: `main-2`, `main-3` (#330).
///
/// A prefix of [`MAIN_WINDOW`] so that `capabilities/default.json` can bind every
/// workspace window, and only those, with one glob: the quick terminal and the Sleepy Mode
/// window keep their own, narrower, grants.
const SECOND_PREFIX: &str = "main-";

/// The saved session's workspace id; a window after the first saves under its own (#330).
/// `ui/src/lib/session.ts` spells the same rule in `sessionIdFor`.
pub const SESSION_ID: &str = "last-session";

/// Whether `label` is a workspace window: `main`, or one ⇧⌘N opened.
pub fn is_workspace(label: &str) -> bool {
    label == MAIN_WINDOW
        || label
            .strip_prefix(SECOND_PREFIX)
            .is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()))
}

/// The workspace id a window's session is saved under.
pub fn session_id(label: &str) -> String {
    if label == MAIN_WINDOW {
        SESSION_ID.to_string()
    } else {
        format!("{SESSION_ID}@{label}")
    }
}

/// The window a saved session row belongs to, when it is a later window's session.
pub fn saved_window(session_id: &str) -> Option<&str> {
    session_id
        .strip_prefix(SESSION_ID)
        .and_then(|rest| rest.strip_prefix('@'))
        .filter(|label| is_workspace(label) && *label != MAIN_WINDOW)
}

/// The first `main-N` not in `taken`, from 2.
pub fn next_label<'a>(taken: impl IntoIterator<Item = &'a str>) -> String {
    let taken: std::collections::HashSet<&str> = taken.into_iter().collect();
    let mut n = 2u32;
    loop {
        let label = format!("{SECOND_PREFIX}{n}");
        if !taken.contains(label.as_str()) {
            return label;
        }
        n += 1;
    }
}

/// Held from the choice of a label until a window has it: two made at once that chose the same one
/// would leave one unopened and the other without its tabs.
pub fn making() -> parking_lot::MutexGuard<'static, ()> {
    static MAKING: parking_lot::Mutex<()> = parking_lot::Mutex::new(());
    MAKING.lock()
}

/// The label for a new workspace window. A closed window's is not reused in this run (#330):
/// its close is still being carried out, and must not act on the window that took its name.
pub fn free_label(app: &AppHandle) -> String {
    let open = app.webview_windows();
    let state = app.state::<std::sync::Arc<crate::state::AppState>>();
    let closed = state.closed_windows.lock();
    // One being opened for a tab on its way is in neither list until it is built.
    let awaited = state.moves.awaited_labels();
    next_label(
        open.keys()
            .chain(closed.iter())
            .chain(awaited.iter())
            .map(String::as_str),
    )
}

/// How a workspace window is named in a list: 1 for `main`, 2 for `main-2`.
pub fn number(label: &str) -> u32 {
    label
        .strip_prefix(SECOND_PREFIX)
        .and_then(|n| n.parse().ok())
        .unwrap_or(1)
}

/// The workspace window the person is in, or `main` when none has focus.
///
/// Where something with no pane of its own lands: a `tervin://` link, `ctl open-tab`, a
/// workflow a script asked for, a menu bar action.
pub fn front_workspace(app: &AppHandle) -> String {
    app.webview_windows()
        .into_iter()
        .find(|(label, window)| is_workspace(label) && window.is_focused().unwrap_or(false))
        .map(|(label, _)| label)
        .unwrap_or_else(|| MAIN_WINDOW.to_string())
}

/// The workspace window that owns `pane`, or `main` for a pane it does not know or the
/// quick terminal's, whose notices the workspace has always shown.
pub fn owner_of(state: &crate::state::AppState, pane: &tervin_core::PaneId) -> String {
    state
        .panes
        .read()
        .get(pane)
        .map(|p| p.window.clone())
        .filter(|label| is_workspace(label))
        .unwrap_or_else(|| MAIN_WINDOW.to_string())
}

/// A later window was closed by the person, not by a quit: its panes end, and its session
/// is not offered at the next launch (#330).
///
/// Only from a close request, because ⌘Q destroys windows without asking
/// `windowShouldClose:` (see the module comment), and a quit must keep every window's
/// session and leave daemon-held panes for the next launch to take back.
pub fn closed(app: &AppHandle, label: &str) {
    let state = std::sync::Arc::clone(&app.state::<std::sync::Arc<crate::state::AppState>>());
    // At once, before the webview's last `pagehide` save can arrive: see `workspace_save`.
    state.closed_windows.lock().insert(label.to_string());
    state.window_openings.lock().remove(label);
    crate::command_file::window_closed(app, label);
    crate::opened_links::window_closed(app, label);
    let label = label.to_string();
    // Off the main thread: a daemon-held pane's close is a round trip to the daemon.
    tauri::async_runtime::spawn_blocking(move || {
        // First, so what was on its way here is back in the window it came from.
        crate::pane_move::window_closed(&state, &label);
        forget_window(&state, &label);
    });
}

/// A pane is on its way out of `window`, so the close waits for it: true, and the window closes
/// by itself once all of them have left. One that comes back keeps it open (#980).
pub fn waits_for_a_move(window: &tauri::Window) -> bool {
    let app = window.app_handle().clone();
    let state = std::sync::Arc::clone(&app.state::<std::sync::Arc<crate::state::AppState>>());
    if !crate::pane_move::is_leaving(&state, window.label()) {
        return false;
    }
    let window = window.clone();
    tauri::async_runtime::spawn_blocking(move || {
        if crate::pane_move::all_left(&state, window.label()) {
            // The page lets go of the text that went along a moment after the host does.
            for _ in 0..20 {
                if state.window_files.unsaved(Some(window.label())).is_empty() {
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(50));
            }
            if crate::quit::asks_to_close(&window) {
                return;
            }
            closed(&app, window.label());
            let _ = window.destroy();
        }
    });
    true
}

fn forget_window(state: &crate::state::AppState, label: &str) {
    state.pane_places.lock().remove(label);
    state.color_scheme.lock().own.remove(label);
    state.agent_pause.looked_at(label, None);
    state.retained_scrollback.lock().remove(label);
    // Held across the read and the delete below, so no save of this window lands between.
    let _closed = state.closed_windows.lock();
    let saved = state
        .store
        .load_workspace(&session_id(label))
        .ok()
        .flatten()
        .unwrap_or_default();
    let panes: Vec<tervin_core::PaneId> = state
        .panes
        .read()
        .iter()
        .filter(|(_, pane)| pane.window == label)
        .map(|(id, _)| id.clone())
        .collect();
    // A restored tab never shown has not attached its daemon session, so it is not in
    // `panes`; its session's backend ids are what name those.
    let unattached = saved_backend_ids(&saved)
        .into_iter()
        .map(tervin_core::PaneId::from_external)
        .filter(|id| !state.panes.read().contains_key(id));
    for id in panes {
        state.forget_pane(&id);
        if let Err(e) = state.pane_close(&id) {
            tracing::warn!("a closed window's pane would not close: {e}");
        }
    }
    for id in unattached.collect::<Vec<_>>() {
        // Already gone is the usual answer for a pane the window owned.
        let _ = state.pane_close(&id);
    }
    if let Err(e) = state.store.delete_workspace(&session_id(label)) {
        tracing::warn!("a closed window's session was not deleted: {e}");
    }
}

/// Whether any workspace window is on screen.
pub fn workspace_visible(app: &AppHandle) -> bool {
    app.webview_windows()
        .iter()
        .any(|(label, window)| is_workspace(label) && window.is_visible().unwrap_or(false))
}

/// Open again every later window that was open at the last quit (#330).
///
/// Each one restores its own tabs once its page loads; what is decided here is only which
/// windows exist. A session written as `""` is one that was deleted, and opens nothing.
pub fn restore_others(app: &tauri::App) {
    let state = std::sync::Arc::clone(&app.state::<std::sync::Arc<crate::state::AppState>>());
    if !restore_enabled(&state.store) {
        return;
    }
    let rows = match state.store.list_workspaces() {
        Ok(rows) => rows,
        Err(e) => {
            tracing::warn!("the saved windows could not be listed: {e}");
            return;
        }
    };
    for (id, _) in rows {
        let label = if id == SESSION_ID {
            MAIN_WINDOW
        } else if let Some(label) = saved_window(&id) {
            label
        } else {
            continue;
        };
        let json = state
            .store
            .load_workspace(&id)
            .ok()
            .flatten()
            .unwrap_or_default();
        if json.is_empty() {
            continue;
        }
        // Held before `main` saves: its first `scrollback_retain` would otherwise delete
        // the output this window is about to restore.
        state
            .retained_scrollback
            .lock()
            .insert(label.to_string(), saved_pane_ids(&json));
        // `main` exists already; it is seeded only, so a later window's first prune cannot
        // delete the output of a `main` tab that has not mounted yet.
        if label == MAIN_WINDOW {
            continue;
        }
        if let Err(e) = build_workspace(app, label) {
            tracing::warn!("the saved window {label} could not be opened: {e}");
        }
    }
}

/// Whether "Reopen last session" is on: the `appearance` setting's `restoreSession`, on
/// when absent or unreadable, as `DEFAULT_APPEARANCE` has it. Read by the host so a window
/// that has not heard the switch move cannot save a session back (#330).
pub fn restore_enabled(store: &block_engine::Store) -> bool {
    store
        .kv_get("appearance")
        .ok()
        .flatten()
        .and_then(|json| serde_json::from_str::<serde_json::Value>(&json).ok())
        .and_then(|v| v["restoreSession"].as_bool())
        .unwrap_or(true)
}

/// The supervisor ids a saved session's panes were running under.
pub fn saved_backend_ids(json: &str) -> Vec<String> {
    saved_field(json, "backendId")
}

/// The pane ids a saved session holds, which are the keys its saved output is under.
pub fn saved_pane_ids(json: &str) -> Vec<String> {
    saved_field(json, "id")
}

fn saved_field(json: &str, field: &str) -> Vec<String> {
    serde_json::from_str::<serde_json::Value>(json)
        .ok()
        .and_then(|v| {
            v["panes"].as_array().map(|panes| {
                panes
                    .iter()
                    .filter_map(|p| p[field].as_str().map(str::to_string))
                    .collect()
            })
        })
        .unwrap_or_default()
}

/// Emitted to the webview immediately before the window is hidden.
///
/// The workspace flushes its session on `pagehide`, which fires for a window that is
/// being torn down and not for one that is being put away. This is the second signal for
/// the same job, and it has to be emitted *before* [`hide`] rather than after: a hidden
/// webview goes on running — that is the entire point of hiding rather than closing — so
/// the asynchronous save started here finishes normally, but a window that is already
/// gone by the time the event is dispatched has nowhere to receive it.
pub const HIDDEN_EVENT: &str = "window://hidden";

/// What a close request should be answered with.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CloseIntent {
    /// Keep the process, and put the window away.
    HideToBackground,
    /// Let the window close, and let the consequences of that follow.
    LetItClose,
    /// Hide this window and nothing else: the workspace's session is not involved.
    HideOnly,
}

/// The label of the quick terminal's window, which `crate::quick` builds on first use.
pub const QUICK_WINDOW: &str = "quick";

/// Whether closing `label` should put Tervin away or take it apart.
///
/// Decided on the label alone, and what is missing from the signature is the point. It
/// used to take a count of the other windows open and let `main` close whenever there was
/// one. The quick terminal made that count wrong: its window exists, hidden, for the rest
/// of the run, so closing `main` destroyed it and the summon chord found nothing to bring
/// back. A hidden window is not one the user can see, and nothing here can tell the two
/// apart better than the label already does.
///
/// **The platform**, because this is a convention rather than an improvement. On macOS
/// an application without windows is an ordinary state and the Dock icon is how you get
/// back to it. On Windows and on a Linux desktop the last window closing *is* the quit,
/// there is usually no equivalent of the Dock tile, and a process that kept running
/// after its only window went away would be one the user cannot see and did not ask for.
/// Neither of those platforms is claimed by this build, which is exactly why the arm has
/// to be written rather than assumed: an untested platform should get the boring answer.
///
/// **The quick window is never closed while the app runs**, on any platform, because its
/// one pane is a shell somebody left running in it. It has no close button; ⌘W reaches it
/// through the application menu, and that is a request to put it away.
pub fn close_intent(platform: Platform, label: &str) -> CloseIntent {
    if label == QUICK_WINDOW {
        return CloseIntent::HideOnly;
    }
    if !matches!(platform, Platform::Macos) || label != MAIN_WINDOW {
        return CloseIntent::LetItClose;
    }
    CloseIntent::HideToBackground
}

/// Whether the person was in front of Tervin: any of its windows had focus.
///
/// Any, not `main`: a command watched to its end in the quick terminal was watched, and a
/// banner about it would be telling somebody what they just saw. One answer per window; a
/// window that cannot answer counts as focused, which is the direction
/// that stays quiet, for the reason `commands::notify_long_command` gives.
pub fn in_front(answers: impl IntoIterator<Item = Option<bool>>) -> bool {
    answers.into_iter().any(|focused| focused.unwrap_or(true))
}

/// Put the window away, having first told the workspace it is about to happen.
///
/// The emit is not best-effort decoration: see [`HIDDEN_EVENT`]. Its failure is dropped
/// rather than surfaced for the reason every other emit in this crate drops one — the
/// only way it can fail is that there is no longer a window to tell, which is the state
/// this function is trying to reach.
pub fn hide(app: &AppHandle) {
    let Some(window) = app.get_webview_window(MAIN_WINDOW) else {
        return;
    };
    let _ = app.emit(HIDDEN_EVENT, ());
    if let Err(e) = window.hide() {
        // Reported rather than ignored, because the user pressed a button and nothing
        // happened. There is no second thing to try: the close has already been
        // prevented by the time this runs, so a failure here leaves the window on
        // screen — which is the safe half of the two failures, and still worth a line.
        tracing::warn!("the window would not hide on a close request: {e}");
    }
}

/// Answer the Dock icon.
///
/// `has_visible_windows` is `NSApplication`'s own reading, and doing nothing while `main` is
/// on screen is what keeps this from stealing focus: clicking the Dock tile of an
/// application already in front of you is not a request to raise anything, and macOS sends
/// the event either way.
pub fn reopened(app: &AppHandle, has_visible_windows: bool) {
    // Any workspace window (#330): a Dock click with `main-2` on screen is not a request to
    // bring back the `main` the person closed.
    if reopen_raises_main(has_visible_windows, workspace_visible(app)) {
        crate::hotkey::summon(app);
    }
}

/// Whether a Dock click brings `main` back: unless `main` itself is on screen. macOS's own
/// flag counts the quick terminal, so on its own it kept a hidden `main` hidden.
fn reopen_raises_main(has_visible_windows: bool, main_visible: bool) -> bool {
    !(has_visible_windows && main_visible)
}

/// Whether the webview may go to `url`, or must stay where it is.
///
/// Pure, and separate from the builder that installs it, for the reason [`close_intent`]
/// above is: the rule is the claim, and a `cargo test` binary is not an application and
/// has no window to navigate. What is tested here is the decision; that the webview then
/// honours it is unobserved.
///
/// **What this is defending.** There is exactly one webview, and nothing in the workspace
/// puts a link in it — every external URL goes out through the opener plugin to the
/// system browser. So any navigation that reaches here is one the user did not ask for,
/// and its cost is total: the workspace is replaced by whatever was loaded, there is no
/// back button, no reload item in the menu, and `close_intent` above deliberately makes
/// ⌘W *hide* the window rather than end the process — so the key a person reaches for
/// leaves the dead view exactly where it was, panes and all.
///
/// A file dragged in from Finder is how that actually happened, and `ui/src/lib/filedrop.ts`
/// cancels it a layer earlier and closer to the user. This is not that guard repeated.
/// That one is JavaScript, and it exists only once the bundle has evaluated — which is
/// precisely the launch `main.tsx`'s own watchdog is written for, where a drop would
/// brick a window that has not even drawn the button offering to reload it. This holds
/// whether or not any of that ran.
///
/// The allowed set is small on purpose. `tauri:` is what a release build serves the
/// frontend from and `ipc:` is the bridge; `http`/`https` are allowed only to the loopback
/// names, which is the dev server and the IPC host and nothing on the open web; `about:`
/// is a webview-internal step rather than a destination. `file:` is absent, and it is the
/// one this was written for.
pub fn navigation_allowed(url: &tauri::Url) -> bool {
    match url.scheme() {
        "tauri" | "ipc" | "about" => true,
        "http" | "https" => matches!(
            url.host_str(),
            // `[::1]` keeps its brackets: `host_str` reports an IPv6 host in the form
            // the URL wrote it, and a set spelled `::1` would match nothing.
            Some("localhost" | "127.0.0.1" | "[::1]" | "ipc.localhost" | "tauri.localhost")
        ),
        _ => false,
    }
}

/// Create the one window, with [`navigation_allowed`] installed on it.
///
/// `tauri.conf.json` carries `"create": false` for this window so that it is built here
/// instead of by Tauri's own startup, and the only thing that buys is the navigation
/// handler: it can be attached to a builder and cannot be attached to a window that
/// already exists. Every other property still comes from the configuration through
/// [`tauri::WebviewWindowBuilder::from_config`], so the file remains the one place the
/// window's size, title bar and background are described.
///
/// **This has to run before anything else in `setup`.** Four callers in this crate reach
/// for the window by label during startup, and with `create` off there is nothing for
/// them to find until this returns.
pub fn build_main(app: &tauri::App) -> anyhow::Result<()> {
    build_workspace(app, MAIN_WINDOW)
}

/// Build a workspace window labelled `label`, from `main`'s configuration (#330).
pub fn build_workspace<M: Manager<tauri::Wry>>(app: &M, label: &str) -> anyhow::Result<()> {
    let mut config = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == MAIN_WINDOW)
        .cloned()
        .ok_or_else(|| anyhow::anyhow!("tauri.conf.json declares no `{MAIN_WINDOW}` window"))?;
    config.label = label.to_string();

    let window = tauri::WebviewWindowBuilder::from_config(app, &config)?
        .on_navigation(|url| {
            let allowed = navigation_allowed(url);
            if !allowed {
                // Warn rather than drop it silently: a refusal the user can see explains
                // a click that appeared to do nothing, and a wrong rule here is otherwise
                // indistinguishable from a broken link.
                tracing::warn!("refused to navigate the workspace webview to {url}");
            }
            allowed
        })
        .build()?;
    #[cfg(all(target_os = "macos", any(feature = "e2e", feature = "e2e-live")))]
    keep_drawing_while_hidden(&window)?;
    #[cfg(not(all(target_os = "macos", any(feature = "e2e", feature = "e2e-live"))))]
    let _ = window;
    Ok(())
}

/// E2E builds only: the page stays visible to WebKit while its window is covered or the
/// session is locked (#387).
///
/// WebKit marks a page `hidden` once its window is occluded, and a hidden page runs no
/// `requestAnimationFrame` callback, so every enter transition stays on its first frame: the
/// palette sat at `opacity: 0` and a run with another app in front failed every scenario that
/// opened it, saying nothing of why. Measured with the session locked on 2026-12-10: `hidden`
/// and 0 frames a second without this, `visible` and 62 with it. Tauri's
/// `backgroundThrottling: "disabled"` changed neither, and neither did the switch alone:
/// setting it re-reads nothing, so the notification AppKit posts on every occlusion change
/// is posted once more for WebKit to read the state again.
///
/// The switch is private WebKit API, which is why only the e2e build carries it; a WebKit
/// without it is left as it was, and the run says so in its log.
#[cfg(all(target_os = "macos", any(feature = "e2e", feature = "e2e-live")))]
fn keep_drawing_while_hidden(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    window.with_webview(|webview| {
        use objc2::runtime::{AnyObject, Bool};
        use objc2::{class, msg_send, sel};
        // SAFETY: `inner` is the window's live WKWebView, and this closure runs on the main
        // thread, where AppKit and WebKit expect every message below.
        unsafe {
            let view = &*webview.inner().cast::<AnyObject>();
            let known: bool = msg_send![
                view,
                respondsToSelector: sel!(_setWindowOcclusionDetectionEnabled:)
            ];
            if !known {
                tracing::warn!(
                    "this WebKit has no occlusion switch; a covered e2e window stops drawing"
                );
                return;
            }
            let _: () = msg_send![view, _setWindowOcclusionDetectionEnabled: Bool::NO];
            let ns_window: *mut AnyObject = msg_send![view, window];
            if ns_window.is_null() {
                return;
            }
            let center: *mut AnyObject = msg_send![class!(NSNotificationCenter), defaultCenter];
            let name = objc2_foundation::ns_string!("NSWindowDidChangeOcclusionStateNotification");
            let _: () = msg_send![center, postNotificationName: name, object: ns_window];
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Anything that is not macOS, named the way the platform enum names it.
    const ELSEWHERE: Platform = Platform::Linux;

    /// Parse a URL, or fail the test that wrote a malformed one.
    fn url(text: &str) -> tauri::Url {
        text.parse().expect("test URL parses")
    }

    #[test]
    fn only_main_and_the_windows_command_n_opens_are_workspace_windows() {
        assert!(is_workspace("main"));
        assert!(is_workspace("main-2"));
        assert!(is_workspace("main-17"));
        for other in [
            QUICK_WINDOW,
            "sleepy-mode",
            "main-",
            "main-x",
            "main-2a",
            "mainly",
        ] {
            assert!(!is_workspace(other), "{other}");
        }
    }

    #[test]
    fn each_window_saves_under_its_own_session_and_main_keeps_the_old_id() {
        // `main` keeps `last-session`, so a session saved before #330 is still restored.
        assert_eq!(session_id(MAIN_WINDOW), "last-session");
        assert_eq!(session_id("main-3"), "last-session@main-3");
        assert_eq!(saved_window(&session_id("main-3")), Some("main-3"));
        assert_eq!(saved_window("last-session"), None);
        assert_eq!(saved_window("last-session@quick"), None);
        assert_eq!(saved_window("layout:abc"), None);
    }

    #[test]
    fn a_new_window_takes_the_first_free_label() {
        assert_eq!(next_label(["main"]), "main-2");
        assert_eq!(next_label(["main", "main-2", "quick", "main-4"]), "main-3");
    }

    #[test]
    fn a_saved_sessions_pane_ids_are_what_its_output_is_kept_under() {
        let json = r#"{"version":1,"panes":[{"id":"a"},{"id":"b"}],"tabs":[]}"#;
        assert_eq!(saved_pane_ids(json), vec!["a", "b"]);
        assert!(saved_pane_ids("").is_empty());
        assert!(saved_pane_ids("not json").is_empty());
    }

    #[test]
    fn a_session_switched_off_in_any_window_is_off_for_the_host() {
        let store = block_engine::Store::open_in_memory().expect("an in-memory store");
        assert!(restore_enabled(&store), "on until someone switches it off");
        store
            .kv_set("appearance", r#"{"restoreSession":false}"#)
            .expect("written");
        assert!(!restore_enabled(&store));
    }

    #[test]
    fn a_closed_windows_daemon_sessions_are_named_by_its_saved_layout() {
        let json = r#"{"panes":[{"id":"a","backendId":"s1"},{"id":"b"}]}"#;
        assert_eq!(saved_backend_ids(json), vec!["s1"]);
    }

    #[test]
    fn one_windows_save_keeps_the_output_another_window_holds() {
        let mut retained = std::collections::HashMap::new();
        retained.insert("main".to_string(), vec!["a".to_string()]);
        retained.insert("main-2".to_string(), vec!["b".to_string(), "a".to_string()]);
        assert_eq!(crate::commands::retained_union(&retained), vec!["a", "b"]);
        // Empty, which deletes every row, only when every window asked for none.
        retained.insert("main".to_string(), vec![]);
        assert_eq!(crate::commands::retained_union(&retained), vec!["a", "b"]);
        retained.clear();
        assert!(crate::commands::retained_union(&retained).is_empty());
    }

    #[test]
    fn a_dropped_file_cannot_replace_the_workspace_with_itself() {
        // The whole reason this rule exists. Before it, a file dragged from Finder
        // navigated the only webview to itself and there was no way back short of
        // quitting and losing every pane.
        assert!(!navigation_allowed(&url("file:///Users/q/notes.md")));
    }

    #[test]
    fn the_release_builds_own_frontend_is_allowed_or_nothing_would_load_at_all() {
        assert!(navigation_allowed(&url("tauri://localhost/index.html")));
    }

    #[test]
    fn the_dev_server_is_allowed_because_pnpm_app_serves_the_frontend_from_it() {
        assert!(navigation_allowed(&url("http://localhost:5173/")));
    }

    #[test]
    fn the_open_web_belongs_in_the_browser_rather_than_in_this_window() {
        // Not a hypothetical: every external link in the workspace already goes out
        // through the opener plugin, so one arriving here is one nobody asked for.
        assert!(!navigation_allowed(&url("https://example.com/")));
    }

    #[test]
    fn loopback_is_allowed_by_the_name_a_parsed_url_actually_reports() {
        // Pinned rather than assumed. An IPv6 host comes back from `host_str` with its
        // brackets still on, so an allowed set spelled `::1` would match nothing and the
        // dev server would be refused on a machine that resolves localhost to IPv6. It
        // was written that way once; this assertion is why that lasted one test run.
        assert_eq!(url("http://[::1]:5173/").host_str(), Some("[::1]"));
        assert!(navigation_allowed(&url("http://[::1]:5173/")));
    }

    #[test]
    fn a_loopback_host_is_matched_by_name_rather_than_by_prefix() {
        // `localhost.example.com` starts with the allowed name and is somebody else's
        // machine. `matches!` on the whole host is what keeps that from being a hole.
        assert!(!navigation_allowed(&url("http://localhost.example.com/")));
    }

    #[test]
    fn closing_the_only_window_on_macos_puts_tervin_away_rather_than_ending_it() {
        assert_eq!(
            close_intent(Platform::Macos, MAIN_WINDOW),
            CloseIntent::HideToBackground
        );
    }

    #[test]
    fn closing_the_only_window_anywhere_else_is_the_quit_it_is_expected_to_be() {
        // The arm exists so an untested platform gets the convention rather than
        // Tervin's opinion — a process still running with no window and no Dock tile is
        // one the user cannot find.
        assert_eq!(
            close_intent(ELSEWHERE, MAIN_WINDOW),
            CloseIntent::LetItClose
        );
    }

    #[test]
    fn a_window_that_is_not_the_workspace_closes_normally() {
        assert_eq!(
            close_intent(Platform::Macos, "inspector"),
            CloseIntent::LetItClose
        );
    }

    #[test]
    fn closing_main_with_a_hidden_quick_window_hides_main() {
        // The quick window exists, hidden, from its first use to the end of the run. When
        // this decision counted windows, that hidden one made closing `main` destroy it,
        // and the summon chord then had nothing to bring back. The decision now has no
        // count to be misled by; that the real close button then hides is unobserved.
        assert_eq!(
            close_intent(Platform::Macos, MAIN_WINDOW),
            CloseIntent::HideToBackground
        );
    }

    #[test]
    fn a_command_watched_to_the_end_in_the_quick_window_raises_no_banner() {
        use crate::macos::notify::{should_notify_long_command, NotificationPrefs};
        // Forty seconds, past the long-command threshold. `main` is behind another
        // application and the quick terminal has the keyboard.
        let watched = in_front([Some(false), Some(true)]);
        assert!(!should_notify_long_command(
            Some(40_000),
            watched,
            NotificationPrefs::default()
        ));
        // The control: nobody was looking at either window, and the banner is wanted.
        let away = in_front([Some(false), Some(false)]);
        assert!(should_notify_long_command(
            Some(40_000),
            away,
            NotificationPrefs::default()
        ));
    }

    #[test]
    fn a_dock_click_with_only_the_quick_window_showing_brings_back_a_hidden_main() {
        // macOS counts the quick window as a visible window, so reading only its flag left a
        // hidden `main` hidden behind a Dock click while the quick terminal was down.
        assert!(reopen_raises_main(true, false));
        // Nothing on screen at all: the ordinary way back.
        assert!(reopen_raises_main(false, false));
        // `main` already on screen: a click on the tile of the application in front raises
        // nothing, which is what keeps it from stealing focus.
        assert!(!reopen_raises_main(true, true));
    }

    #[test]
    fn closing_the_quick_window_hides_it_so_its_shell_keeps_running() {
        for platform in [Platform::Macos, ELSEWHERE] {
            assert_eq!(close_intent(platform, QUICK_WINDOW), CloseIntent::HideOnly);
        }
    }

    #[test]
    fn the_event_that_flushes_the_session_is_named_for_what_has_happened_to_the_window() {
        // Pinned because the workspace listens for this exact string, and the two sides
        // are in different languages: a rename here is a session that silently stops
        // being saved rather than a build failure.
        assert_eq!(HIDDEN_EVENT, "window://hidden");
    }
}
