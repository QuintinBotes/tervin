//! The quick terminal: one shell in a borderless window that opens at an edge of the screen
//! on its own chord, from any application, and goes away on the same chord or when it loses
//! focus. Which edge, how much of the screen, which screen, and whether it hides and stays on
//! top are the person's ([`Look`], #990); the top 40% of the pointer's screen until they say.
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
//! On macOS it is a panel (`quick_panel.rs`), so that it opens over an application that fills
//! the screen. What is not observed: macOS delivering the chord at all while secure input is on elsewhere. The
//! geometry below is tested; where the window server puts it is not.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use serde::Deserialize;
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, WebviewUrl, WebviewWindow};

use crate::hotkey::{toggle_for, Toggle};
use crate::window::{navigation_allowed, QUICK_WINDOW};

/// The `kv` row and the `settings.toml` table that hold [`Look`] (#990).
pub const SETTING: &str = "quickTerminal";

/// The share of the screen the window takes until somebody chooses another.
///
/// The figure spec 035 proposed and left to the owner. Under half, so whatever was in
/// front stays readable beside it, which is the reason to drop a terminal over an
/// application rather than switch to one.
pub const DEFAULT_SIZE: f64 = 0.4;

/// The least and the most of the screen it may take. Under a fifth the floors below decide
/// on every screen in use, so a smaller figure would be a control that does nothing.
pub const SIZE_BOUNDS: (f64, f64) = (0.2, 1.0);

/// The fewest terminal rows the window may hold, whatever its share of the screen comes to.
///
/// Ten is an argument rather than a measurement: a two-line prompt, the command, and a few
/// lines of what it printed. Below that a pager or an editor opened here has no room to
/// show anything. A floor, not a promise: a larger font than the default gets fewer rows.
pub const MIN_ROWS: f64 = 10.0;

/// One row's height in points at the appearance default: `fontSize` 13 times
/// `lineHeight` 1.4, `DEFAULT_APPEARANCE` in `ui/src/lib/store.ts`.
pub const ROW_POINTS: f64 = 13.0 * 1.4;

/// The least width of a window at the left or right edge: forty columns of JetBrains Mono at
/// 13 points, whose advance is 0.6 of the size. Half the width programs are written for.
pub const MIN_WIDTH: f64 = 40.0 * 13.0 * 0.6 + AROUND.0;

/// What a pane draws around its rows, across and down: the padding `TerminalPane.tsx` gives the
/// grid (35 and 30 points until a person changes it, #991) and the 34-point header of `PaneHeader.tsx`.
const AROUND: (f64, f64) = (35.0, 30.0 + 34.0);

/// The side of the screen it opens at.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Edge {
    #[default]
    Top,
    Bottom,
    Left,
    Right,
}

/// The screen it opens on: the one the pointer is on, or the one with the menu bar.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Which {
    #[default]
    Mouse,
    Main,
}

/// How the person has it. The default is what it did before there was a choice.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Look {
    pub edge: Edge,
    pub size: f64,
    pub screen: Which,
    pub hide_on_blur: bool,
    pub keep_on_top: bool,
}

impl Default for Look {
    fn default() -> Self {
        Self {
            edge: Edge::Top,
            size: DEFAULT_SIZE,
            screen: Which::Mouse,
            hide_on_blur: true,
            keep_on_top: true,
        }
    }
}

/// Read at each use rather than held, so a change in Settings or in `settings.toml` is in
/// force at the next press with nothing to tell. A row that cannot be read is the default.
fn look(app: &AppHandle) -> Look {
    app.try_state::<Arc<crate::state::AppState>>()
        .and_then(|state| state.store.kv_get(SETTING).ok().flatten())
        .map(|raw| read_look(&raw))
        .unwrap_or_default()
}

fn read_look(raw: &str) -> Look {
    serde_json::from_str(raw).unwrap_or_default()
}

/// A rectangle in points, in the one space all screens share: the main screen's top left is
/// zero, and a screen to its left or above it has negative coordinates.
///
/// Points and not pixels, because each screen's pixels are its points times its own factor.
/// Between a laptop at 2x and a display at 1x the same pixel position is two places.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// One screen: all of it, and the part the menu bar and the Dock leave free.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Screen {
    pub bounds: Rect,
    pub free: Rect,
}

/// The screen to open on, out of those plugged in now.
///
/// A pointer on no screen is one whose screen was unplugged since it was read, and the main
/// screen is where macOS puts everything else that was there.
pub fn screen_for(
    screens: &[Screen],
    main: Option<Screen>,
    pointer: Option<(f64, f64)>,
    which: Which,
) -> Option<Screen> {
    let holds = |r: &Rect, (x, y): (f64, f64)| {
        x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height
    };
    pointer
        .filter(|_| which == Which::Mouse)
        .and_then(|at| screens.iter().find(|s| holds(&s.bounds, at)).copied())
        .or(main)
        .or_else(|| screens.first().copied())
}

/// The window's frame against `edge` of a screen whose free part is `free`.
///
/// The free part, so the window covers neither the menu bar nor the Dock. Never larger than
/// it, which on a screen too small for the floor means the floor gives way rather than the
/// window running off the screen.
pub fn frame_for(free: Rect, edge: Edge, size: f64) -> Rect {
    let size = size.clamp(SIZE_BOUNDS.0, SIZE_BOUNDS.1);
    let height = (free.height * size)
        .round()
        .max((MIN_ROWS * ROW_POINTS + AROUND.1).ceil())
        .min(free.height);
    let width = (free.width * size).round().max(MIN_WIDTH).min(free.width);
    match edge {
        Edge::Top => Rect { height, ..free },
        Edge::Bottom => Rect {
            y: free.y + free.height - height,
            height,
            ..free
        },
        Edge::Left => Rect { width, ..free },
        Edge::Right => Rect {
            x: free.x + free.width - width,
            width,
            ..free
        },
    }
}

/// Whether the quick page has a question of its own on screen.
static HELD: AtomicBool = AtomicBool::new(false);

/// Whether it goes when the keyboard goes elsewhere.
///
/// Not while it asks something: looking up what a paste would do, or what an agent wants,
/// takes the keyboard to another window, and the question has to be there on the way back.
fn hides_on_blur(look: Look, held: bool) -> bool {
    look.hide_on_blur && !held
}

/// The quick page put a question up, or took it down. One answered while the keyboard was
/// elsewhere (a request that ran out) leaves nothing to stay for.
pub fn hold(app: &AppHandle, open: bool) {
    HELD.store(open, Ordering::Relaxed);
    let Some(window) = app.get_webview_window(QUICK_WINDOW) else {
        return;
    };
    if !window.is_focused().unwrap_or(true) && hides_on_blur(look(app), open) {
        let _ = window.hide();
    }
}

/// Show the quick terminal where [`Look`] says, or put it away.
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
            let look = look(app);
            place(app, &window, look);
            if let Err(e) = window.set_always_on_top(look.keep_on_top) {
                tracing::warn!("could not set whether the quick terminal stays on top: {e}");
            }
            #[cfg(target_os = "macos")]
            if crate::quick_panel::show(&window) {
                return;
            }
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

/// Show it, for a press that asks for what is in it. Never puts it away.
pub fn show(app: &AppHandle) {
    let window = app.get_webview_window(QUICK_WINDOW);
    if !window.is_some_and(|window| window.is_focused().unwrap_or(false)) {
        toggle(app);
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
    // Any workspace window (#330): hiding the application would hide `main-2` too.
    let workspace_showing = crate::window::workspace_visible(app);
    #[cfg(target_os = "macos")]
    if !workspace_showing && crate::quick_panel::tervin_in_front() {
        let _ = app.hide();
    }
    #[cfg(not(target_os = "macos"))]
    let _ = workspace_showing;
}

/// Move the window to its edge of the screen it opens on.
fn place(app: &AppHandle, window: &WebviewWindow, look: Look) {
    let main = app.primary_monitor().ok().flatten();
    // The runtime gives the pointer in the main screen's pixels, whichever screen it is on.
    let scale = main.as_ref().map_or(1.0, |m| m.scale_factor());
    let pointer = app
        .cursor_position()
        .ok()
        .map(|at| (at.x / scale, at.y / scale));
    let screens: Vec<Screen> = app
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .map(points)
        .collect();
    let Some(screen) = screen_for(&screens, main.as_ref().map(points), pointer, look.screen) else {
        // Shown where it last was. Wrong screen is the smaller failure than no window.
        tracing::warn!("no screen to place the quick terminal on; showing it where it was");
        return;
    };
    let frame = frame_for(screen.free, look.edge, look.size);
    // Logical: a physical position is divided by the factor of the screen the window is on
    // now, which is not always the one it is going to.
    let _ = window.set_size(LogicalSize::new(frame.width, frame.height));
    let _ = window.set_position(LogicalPosition::new(frame.x, frame.y));
}

/// A monitor in points, each of whose figures the runtime multiplied by its own factor.
fn points(monitor: &tauri::Monitor) -> Screen {
    let scale = monitor.scale_factor();
    let rect = |at: tauri::PhysicalPosition<i32>, size: tauri::PhysicalSize<u32>| Rect {
        x: f64::from(at.x) / scale,
        y: f64::from(at.y) / scale,
        width: f64::from(size.width) / scale,
        height: f64::from(size.height) / scale,
    };
    let free = monitor.work_area();
    Screen {
        bounds: rect(*monitor.position(), *monitor.size()),
        free: rect(free.position, free.size),
    }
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
    #[cfg(target_os = "macos")]
    crate::quick_panel::make(&window);

    let watched = window.clone();
    window.on_window_event(move |event| {
        // Gone when you look away, unless the person or an open question keeps it. The keyboard is already
        // somewhere else by the time this arrives, so nothing is handed back here.
        if let tauri::WindowEvent::Focused(false) = event {
            if hides_on_blur(look(watched.app_handle()), HELD.load(Ordering::Relaxed)) {
                let _ = watched.hide();
            }
        }
    });
    Ok(window)
}

#[cfg(test)]
mod tests {
    use super::*;

    const fn rect(x: f64, y: f64, width: f64, height: f64) -> Rect {
        Rect {
            x,
            y,
            width,
            height,
        }
    }

    /// A 14-inch MacBook Pro at its default scaling, 1512 by 982 points, under a 37-point
    /// menu bar beside the notch and over a 70-point Dock. From the published display figures
    /// rather than read off a machine: a `cargo test` binary has no window server to ask.
    const LAPTOP: Screen = Screen {
        bounds: rect(0.0, 0.0, 1512.0, 982.0),
        free: rect(0.0, 37.0, 1512.0, 875.0),
    };

    /// A 1920 by 1080 display arranged to the left of it, under a menu bar of its own.
    const LEFT: Screen = Screen {
        bounds: rect(-1920.0, 0.0, 1920.0, 1080.0),
        free: rect(-1920.0, 25.0, 1920.0, 1055.0),
    };

    #[test]
    fn with_nothing_chosen_it_is_the_top_forty_percent_of_the_pointers_screen_and_hides() {
        for raw in ["{}", "not json", r#"{"edge":"middle"}"#] {
            assert_eq!(read_look(raw), Look::default(), "{raw}");
        }
        let look = Look::default();
        assert_eq!((look.edge, look.screen), (Edge::Top, Which::Mouse));
        assert!(look.hide_on_blur && look.keep_on_top);
        assert_eq!(
            frame_for(LAPTOP.free, look.edge, look.size),
            rect(0.0, 37.0, 1512.0, 350.0)
        );
        assert_eq!(
            read_look(r#"{"edge":"left","size":0.5,"screen":"main","hideOnBlur":false}"#),
            Look {
                edge: Edge::Left,
                size: 0.5,
                screen: Which::Main,
                hide_on_blur: false,
                keep_on_top: true,
            }
        );
    }

    #[test]
    fn every_edge_stays_clear_of_the_menu_bar_and_the_dock() {
        let free = LAPTOP.free;
        assert_eq!(
            frame_for(free, Edge::Bottom, 0.4),
            // Its foot is on the Dock's top, 912, and not on the screen's, 982.
            rect(0.0, 562.0, 1512.0, 350.0)
        );
        assert_eq!(
            frame_for(free, Edge::Left, 0.5),
            rect(0.0, 37.0, 756.0, 875.0)
        );
        assert_eq!(
            frame_for(free, Edge::Right, 0.5),
            rect(756.0, 37.0, 756.0, 875.0)
        );
        // A Dock on the left takes from the left edge.
        let docked = rect(70.0, 37.0, 1442.0, 945.0);
        assert_eq!(frame_for(docked, Edge::Left, 0.5).x, 70.0);
        // More than all of it is all of it.
        assert_eq!(frame_for(free, Edge::Top, 9.0), free);
    }

    #[test]
    fn a_screen_to_the_left_places_it_there_at_its_negative_coordinates() {
        let screens = [LAPTOP, LEFT];
        let at = |x, y| screen_for(&screens, Some(LAPTOP), Some((x, y)), Which::Mouse);
        assert_eq!(at(-1.0, 500.0), Some(LEFT));
        assert_eq!(at(0.0, 0.0), Some(LAPTOP));
        assert_eq!(
            frame_for(LEFT.free, Edge::Top, 0.4),
            rect(-1920.0, 25.0, 1920.0, 422.0)
        );
        assert_eq!(
            frame_for(LEFT.free, Edge::Right, 0.25),
            // Against the seam between the two, and not over it.
            rect(-480.0, 25.0, 480.0, 1055.0)
        );
    }

    #[test]
    fn the_main_screen_is_the_main_one_wherever_the_pointer_is() {
        let screens = [LEFT, LAPTOP];
        assert_eq!(
            screen_for(&screens, Some(LAPTOP), Some((-900.0, 500.0)), Which::Main),
            Some(LAPTOP)
        );
    }

    #[test]
    fn a_pointer_left_on_an_unplugged_screen_opens_it_on_the_main_one() {
        let gone = Some((-900.0, 500.0));
        assert_eq!(
            screen_for(&[LAPTOP], Some(LAPTOP), gone, Which::Mouse),
            Some(LAPTOP)
        );
        // No main screen reported: any that is there, and with none, the window stays put.
        assert_eq!(screen_for(&[LEFT], None, None, Which::Main), Some(LEFT));
        assert_eq!(screen_for(&[], None, gone, Which::Mouse), None);
    }

    #[test]
    fn a_small_screen_still_gets_room_for_a_prompt_and_never_runs_off_it() {
        // 40% of 400 points is 160, under ten rows of the default font.
        let short = rect(0.0, 0.0, 800.0, 400.0);
        let frame = frame_for(short, Edge::Top, 0.4);
        assert_eq!(frame.height, 182.0 + 64.0);
        assert_eq!(frame_for(short, Edge::Left, 0.2).width, MIN_WIDTH);
        let tiny = rect(0.0, 0.0, 300.0, 150.0);
        assert_eq!(frame_for(tiny, Edge::Bottom, 0.4), tiny);
        assert_eq!(frame_for(tiny, Edge::Right, 0.4), tiny);
    }

    #[test]
    fn a_question_on_screen_keeps_it_there_when_the_keyboard_goes_elsewhere() {
        let hides = Look::default();
        let stays = Look {
            hide_on_blur: false,
            ..hides
        };
        assert!(hides_on_blur(hides, false));
        assert!(!hides_on_blur(hides, true));
        assert!(!hides_on_blur(stays, false));
    }
}
