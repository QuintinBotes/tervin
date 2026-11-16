//! The quick terminal: one shell in a borderless window that drops from the top of the
//! screen on its own chord, from any application, and goes away on the same chord or
//! when it loses focus.
//!
//! **The host makes the window, on the first press.** No webview is granted
//! `core:window:allow-create`, so nothing in a page can open one; and with the chord
//! unset, which is the default, [`toggle`] is never reached and no window exists. The
//! window loads `quick.html`, its own entry point, which mounts one `TerminalPane` and no
//! `App`: a second copy of the workspace would run every trigger twice and could save its
//! one pane over the main window's session.
//!
//! **Hidden, never closed.** Its pane is a shell somebody left running. A close request
//! hides it (`window::close_intent`), so the shell is the same one, with its scrollback,
//! every time the chord brings it back.
//!
//! What is not observed: the window appearing over another application's full-screen
//! space, and macOS delivering the chord at all while secure input is on elsewhere. The
//! geometry below is tested; where the window server puts it is not.

use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow};

use crate::hotkey::{toggle_for, Toggle};
use crate::window::{navigation_allowed, QUICK_WINDOW};

/// The share of the screen's height the window takes.
///
/// The figure spec 035 proposed and left to the owner. Under half, so whatever was in
/// front stays readable below it, which is the reason to drop a terminal over an
/// application rather than switch to one. It changes here and nowhere else.
pub const HEIGHT_FRACTION: f64 = 0.4;

/// The fewest terminal rows the window may hold, whatever 40% of the screen comes to.
///
/// Ten is an argument rather than a measurement: a two-line prompt, the command, and a few
/// lines of what it printed. Below that a pager or an editor opened here has no room to
/// show anything. A floor, not a promise: a larger font than the default gets fewer rows.
pub const MIN_ROWS: f64 = 10.0;

/// One row's height in points at the appearance default: `fontSize` 13 times
/// `lineHeight` 1.4, `DEFAULT_APPEARANCE` in `ui/src/lib/store.ts`.
pub const ROW_POINTS: f64 = 13.0 * 1.4;

/// Where the window goes, in physical pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Frame {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

/// The window's frame on a screen whose usable area is `area`, at `scale` pixels per point.
///
/// The work area rather than the whole screen, so the window starts below the menu bar
/// and does not cover it. Never taller than the area itself, which on a screen too short
/// for the floor means the floor gives way rather than the window running off the bottom.
pub fn frame_for(area: Frame, scale: f64) -> Frame {
    let floor = (MIN_ROWS * ROW_POINTS * scale).ceil() as u32;
    let share = (f64::from(area.height) * HEIGHT_FRACTION).round() as u32;
    Frame {
        height: share.max(floor).min(area.height),
        ..area
    }
}

/// Show the quick terminal on the screen the pointer is on, or put it away.
///
/// Called only by a press of [`crate::hotkey::Slot::Quick`]. The same rule as the summon
/// chord: it hides only when it is the thing you are already looking at.
pub fn toggle(app: &AppHandle) {
    let window = match app.get_webview_window(QUICK_WINDOW) {
        Some(window) => window,
        None => match build(app) {
            Ok(window) => window,
            Err(e) => {
                tracing::warn!("could not create the quick terminal's window: {e}");
                return;
            }
        },
    };

    let visible = window.is_visible().unwrap_or(false);
    let focused = window.is_focused().unwrap_or(false);
    match toggle_for(visible, focused) {
        Toggle::Hide => put_away(app, &window),
        Toggle::Summon => {
            place(app, &window);
            if let Err(e) = window.show() {
                tracing::warn!("could not show the quick terminal: {e}");
            }
            // Separate from `show`, for the reason `hotkey::summon` gives: showing a
            // window does not make Tervin the active application.
            if let Err(e) = window.set_focus() {
                tracing::warn!("could not focus the quick terminal: {e}");
            }
        }
    }
}

/// Hide it, and hand the keyboard back when nothing else of Tervin's is on screen.
///
/// Hiding the window alone would leave Tervin the active application with no window to
/// type into, so the keys pressed next go nowhere. Hiding the application gives the
/// keyboard to whatever macOS puts in front, which is usually what was there before the
/// chord; that it is that application is unobserved. With the workspace on screen it is
/// left alone, since hiding the application would hide the workspace too.
fn put_away(app: &AppHandle, window: &WebviewWindow) {
    if let Err(e) = window.hide() {
        tracing::warn!("could not hide the quick terminal: {e}");
    }
    let workspace_showing = app
        .get_webview_window(crate::window::MAIN_WINDOW)
        .and_then(|main| main.is_visible().ok())
        .unwrap_or(false);
    #[cfg(target_os = "macos")]
    if !workspace_showing {
        let _ = app.hide();
    }
    #[cfg(not(target_os = "macos"))]
    let _ = workspace_showing;
}

/// Move the window to the top of the screen under the pointer.
fn place(app: &AppHandle, window: &WebviewWindow) {
    let monitor = app
        .cursor_position()
        .ok()
        .and_then(|at| app.monitor_from_point(at.x, at.y).ok().flatten())
        .or_else(|| app.primary_monitor().ok().flatten());
    let Some(monitor) = monitor else {
        // Shown where it last was. Wrong screen is the smaller failure than no window.
        tracing::warn!("no screen to place the quick terminal on; showing it where it was");
        return;
    };
    let area = monitor.work_area();
    let frame = frame_for(
        Frame {
            x: area.position.x,
            y: area.position.y,
            width: area.size.width,
            height: area.size.height,
        },
        monitor.scale_factor(),
    );
    let _ = window.set_size(PhysicalSize::new(frame.width, frame.height));
    let _ = window.set_position(PhysicalPosition::new(frame.x, frame.y));
}

/// Build the window, hidden, with the workspace window's navigation rule on it.
fn build(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let window =
        tauri::WebviewWindowBuilder::new(app, QUICK_WINDOW, WebviewUrl::App("quick.html".into()))
            .title("Tervin quick terminal")
            .decorations(false)
            .always_on_top(true)
            // On the space you are on when the chord is pressed, rather than switching
            // you to the space the window was first made on.
            .visible_on_all_workspaces(true)
            .skip_taskbar(true)
            .resizable(false)
            .visible(false)
            .background_color(tauri::window::Color(0x14, 0x15, 0x14, 0xff))
            // The workspace's `filedrop.ts` guard is not in this page, so the drop
            // handler that would let a dragged file navigate it is not installed either.
            .disable_drag_drop_handler()
            .on_navigation(|url| {
                let allowed = navigation_allowed(url);
                if !allowed {
                    tracing::warn!("refused to navigate the quick terminal to {url}");
                }
                allowed
            })
            .build()?;

    let watched = window.clone();
    window.on_window_event(move |event| {
        // Gone when you look away, as a drop-down terminal is. The keyboard is already
        // somewhere else by the time this arrives, so nothing is handed back here.
        if let tauri::WindowEvent::Focused(false) = event {
            let _ = watched.hide();
        }
    });
    Ok(window)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A 14-inch MacBook Pro at its default scaling: 1512 by 982 points at 2x, and a
    /// 37-point menu bar beside the notch. From the published display figures rather than
    /// read off a machine, since a `cargo test` binary has no window server to ask.
    const LAPTOP: Frame = Frame {
        x: 0,
        y: 74,
        width: 3024,
        height: 1890,
    };

    #[test]
    fn the_window_spans_the_screen_below_the_menu_bar_at_forty_percent_of_its_height() {
        let frame = frame_for(LAPTOP, 2.0);
        assert_eq!((frame.x, frame.y, frame.width), (0, 74, 3024));
        assert_eq!(frame.height, 756);
    }

    #[test]
    fn a_second_screen_to_the_left_places_it_there_rather_than_on_the_first() {
        // A 1920 by 1080 display at 1x, arranged to the left of the main one, which puts
        // its origin at negative x, under a 25-point menu bar.
        let left = Frame {
            x: -1920,
            y: 25,
            width: 1920,
            height: 1055,
        };
        let frame = frame_for(left, 1.0);
        assert_eq!((frame.x, frame.y, frame.width), (-1920, 25, 1920));
        assert_eq!(frame.height, 422);
    }

    #[test]
    fn a_short_screen_still_gets_room_for_a_prompt() {
        // 40% of 400 points is 160, under ten rows of the default font.
        let short = Frame {
            x: 0,
            y: 0,
            width: 800,
            height: 400,
        };
        let frame = frame_for(short, 1.0);
        assert_eq!(frame.height, 182);
        assert!(f64::from(frame.height) >= MIN_ROWS * ROW_POINTS);
    }

    #[test]
    fn the_floor_gives_way_before_the_window_runs_off_the_screen() {
        let tiny = Frame {
            x: 0,
            y: 0,
            width: 640,
            height: 150,
        };
        assert_eq!(frame_for(tiny, 1.0).height, 150);
    }
}
