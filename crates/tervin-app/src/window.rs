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
//!     the button then does it is `docs/MANUAL-TEST.md`.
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

/// The label of the window the workspace runs in.
///
/// One definition. `hotkey.rs` and `commands.rs` each carried their own copy of this
/// string, which was harmless while nothing else looked a window up by name and stops
/// being harmless the moment a second one decides what a close request means: two
/// spellings of "main" would be a close handler that hides one window and a summon that
/// looks for another.
pub const MAIN_WINDOW: &str = "main";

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
}

/// Whether closing `label` should put Tervin away or take it apart.
///
/// Three conditions, and each one is a different mistake if it is dropped.
///
/// **The platform**, because this is a convention rather than an improvement. On macOS
/// an application without windows is an ordinary state and the Dock icon is how you get
/// back to it. On Windows and on a Linux desktop the last window closing *is* the quit,
/// there is usually no equivalent of the Dock tile, and a process that kept running
/// after its only window went away would be one the user cannot see and did not ask for.
/// Neither of those platforms is claimed by this build, which is exactly why the arm has
/// to be written rather than assumed: an untested platform should get the boring answer.
///
/// **The window**, because a second window closing is not the application being put
/// away. Tervin opens one today and this rule is what keeps that from being load-bearing.
///
/// **Whether anything else is still open**, because hiding the last window while another
/// is on screen would leave Tervin looking half-gone — the user closed one window and a
/// different one stayed, which is what they asked for.
pub fn close_intent(platform: Platform, label: &str, other_windows_open: usize) -> CloseIntent {
    if !matches!(platform, Platform::Macos) {
        return CloseIntent::LetItClose;
    }
    if label != MAIN_WINDOW {
        return CloseIntent::LetItClose;
    }
    if other_windows_open > 0 {
        return CloseIntent::LetItClose;
    }
    CloseIntent::HideToBackground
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
/// `has_visible_windows` is `NSApplication`'s own reading, and the early return is what
/// keeps this from stealing focus: clicking the Dock tile of an application already in
/// front of you is not a request to raise anything, and macOS sends the event either
/// way.
pub fn reopened(app: &AppHandle, has_visible_windows: bool) {
    if has_visible_windows {
        return;
    }
    crate::hotkey::summon(app);
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Anything that is not macOS, named the way the platform enum names it.
    const ELSEWHERE: Platform = Platform::Linux;

    #[test]
    fn closing_the_only_window_on_macos_puts_tervin_away_rather_than_ending_it() {
        assert_eq!(
            close_intent(Platform::Macos, MAIN_WINDOW, 0),
            CloseIntent::HideToBackground
        );
    }

    #[test]
    fn closing_the_only_window_anywhere_else_is_the_quit_it_is_expected_to_be() {
        // The arm exists so an untested platform gets the convention rather than
        // Tervin's opinion — a process still running with no window and no Dock tile is
        // one the user cannot find.
        assert_eq!(
            close_intent(ELSEWHERE, MAIN_WINDOW, 0),
            CloseIntent::LetItClose
        );
    }

    #[test]
    fn a_window_that_is_not_the_workspace_closes_normally() {
        assert_eq!(
            close_intent(Platform::Macos, "inspector", 0),
            CloseIntent::LetItClose
        );
    }

    #[test]
    fn the_workspace_closes_normally_while_another_window_is_still_on_screen() {
        // Otherwise closing one of two windows would hide it and leave the other up,
        // which reads as Tervin half-quitting.
        assert_eq!(
            close_intent(Platform::Macos, MAIN_WINDOW, 1),
            CloseIntent::LetItClose
        );
    }

    #[test]
    fn the_event_that_flushes_the_session_is_named_for_what_has_happened_to_the_window() {
        // Pinned because the workspace listens for this exact string, and the two sides
        // are in different languages: a rename here is a session that silently stops
        // being saved rather than a build failure.
        assert_eq!(HIDDEN_EVENT, "window://hidden");
    }
}
