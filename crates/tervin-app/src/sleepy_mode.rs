//! The saver is a set of capability-free windows, one per connected display, opened
//! together and ended together. AppKit consumes the dismissal before it can become a
//! native menu shortcut or enter either webview.

use tauri::{AppHandle, Emitter, Listener, Window, WindowEvent};

const START_EVENT: &str = "sleepy-mode://start";
const NOTICE_EVENT: &str = "sleepy-mode://notice";

pub(crate) fn install(app: &AppHandle) {
    let handle = app.clone();
    app.listen(START_EVENT, move |_| start(&handle));
}

pub(crate) fn start(app: &AppHandle) {
    let handle = app.clone();
    if let Err(why) = app.run_on_main_thread(move || {
        #[cfg(target_os = "macos")]
        let result = platform::start(&handle);
        #[cfg(not(target_os = "macos"))]
        let result: Result<(), String> = Err("Sleepy Mode is available only on macOS.".into());
        if let Err(why) = result {
            notice(&handle, why);
        }
    }) {
        notice(app, format!("Could not start Sleepy Mode: {why}"));
    }
}

fn notice(app: &AppHandle, why: String) {
    let _ = app.emit_to(crate::window::MAIN_WINDOW, NOTICE_EVENT, why);
}

pub(crate) fn window_event(_window: &Window, _event: &WindowEvent) {
    #[cfg(target_os = "macos")]
    platform::window_event(_window, _event);
}

/// Registered global hotkeys bypass the AppKit local event monitor.
#[cfg(target_os = "macos")]
pub(crate) fn dismiss_for_global_hotkey() -> bool {
    platform::finish()
}

pub(crate) fn shutdown() {
    #[cfg(target_os = "macos")]
    platform::shutdown();
}

/// Every saver window is labelled with this prefix and a display index. No
/// capability names these labels, so the windows get no grants.
const LABEL: &str = "sleepy-mode";

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn is_saver(label: &str) -> bool {
    label
        .strip_prefix(LABEL)
        .and_then(|rest| rest.strip_prefix('-'))
        .is_some_and(|index| index.parse::<usize>().is_ok())
}

/// One saver window per display and the one display assertion they share. Generic so
/// the bookkeeping is testable without AppKit.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
struct Session<W, A> {
    windows: Vec<(String, W)>,
    display: A,
}

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
impl<W, A> Session<W, A> {
    /// Takes one window out, for a window that is gone or is being closed alone.
    fn take(&mut self, label: &str) -> Option<W> {
        let at = self.windows.iter().position(|(held, _)| held == label)?;
        Some(self.windows.remove(at).1)
    }

    /// Ends the session: the assertion is released here, once, and the windows that
    /// are left are handed back to be closed.
    fn end(self) -> Vec<W> {
        drop(self.display);
        self.windows.into_iter().map(|(_, window)| window).collect()
    }
}

#[cfg(target_os = "macos")]
mod platform {
    use std::{cell::RefCell, ptr::NonNull};

    use block2::RcBlock;
    use objc2::{rc::Retained, runtime::AnyObject, MainThreadMarker};
    use objc2_app_kit::{
        NSEvent, NSEventMask, NSEventModifierFlags, NSEventType, NSScreen,
        NSScreenSaverWindowLevel, NSWindow, NSWindowCollectionBehavior,
    };
    use objc2_foundation::NSRect;
    use tauri::{
        webview::Color, AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
        Window, WindowEvent,
    };

    use crate::{macos::keep_awake::Assertion, window::MAIN_WINDOW};

    use super::{is_saver, LABEL};

    const HTML: &str = include_str!("../../../ui/src/components/sleepy-mode.html");

    /// A saver window and the frame of the display it was opened to cover.
    struct Saver {
        window: WebviewWindow,
        frame: NSRect,
    }

    type Session = super::Session<Saver, Assertion>;

    thread_local! {
        static SESSION: RefCell<Option<Session>> = const { RefCell::new(None) };
        static MONITOR: RefCell<Option<Retained<AnyObject>>> = const { RefCell::new(None) };
    }

    pub(super) fn start(app: &AppHandle) -> Result<(), String> {
        if SESSION.with_borrow(Option::is_some) {
            return Ok(());
        }
        let mtm = MainThreadMarker::new().ok_or("Sleepy Mode must open on the main thread.")?;
        let main = app
            .get_webview_window(MAIN_WINDOW)
            .ok_or("The workspace window is closed.")?;
        // SAFETY: the main webview window still owns this NSWindow, and we are on AppKit's thread.
        let main_native = unsafe { &*main.ns_window().map_err(open_error)?.cast::<NSWindow>() };
        let home = main_native.screen().map(|screen| screen.frame());
        let screens = NSScreen::screens(mtm);
        if screens.is_empty() {
            return Err("Sleepy Mode could not find a display.".into());
        }

        monitor()?;
        let display = Assertion::take_display()?;

        // about:blank keeps this independent of the dev server and of any app route.
        // The markup is bundled with the host and never takes input from the workspace.
        let markup = serde_json::to_string(HTML).map_err(|why| why.to_string())?;
        let blank = tauri::Url::parse("about:blank").map_err(|why| why.to_string())?;
        let script = format!(
            "document.addEventListener('DOMContentLoaded', () => {{
                const page = new DOMParser().parseFromString({markup}, 'text/html');
                document.replaceChild(page.documentElement, document.documentElement);
            }}, {{ once: true }});"
        );

        let mut session = Session {
            windows: Vec::new(),
            display,
        };
        for (index, screen) in screens.iter().enumerate() {
            let label = format!("{LABEL}-{index}");
            match open(app, &label, &blank, &script, screen.frame()) {
                Ok(saver) => session.windows.push((label, saver)),
                Err(why) => {
                    close(session.end());
                    return Err(why);
                }
            }
        }
        // Showing each window made it key in turn; the keyboard goes to the saver on the
        // workspace's display, as it did with one window.
        let focus = session
            .windows
            .iter()
            .find(|(_, saver)| Some(saver.frame) == home)
            .or(session.windows.first())
            .map(|(_, saver)| saver.window.set_focus());
        if let Some(Err(err)) = focus {
            close(session.end());
            return Err(open_error(err));
        }

        SESSION.with_borrow_mut(|held| *held = Some(session));
        Ok(())
    }

    fn open(
        app: &AppHandle,
        label: &str,
        blank: &tauri::Url,
        script: &str,
        frame: NSRect,
    ) -> Result<Saver, String> {
        let window = WebviewWindowBuilder::new(app, label, WebviewUrl::External(blank.clone()))
            .title("Sleepy Mode")
            .visible(false)
            .decorations(false)
            .shadow(false)
            .resizable(false)
            .accept_first_mouse(true)
            .background_color(Color(16, 21, 28, 255))
            .disable_drag_drop_handler()
            .on_navigation(|url| url.as_str() == "about:blank")
            .initialization_script(script)
            .build()
            .map_err(open_error)?;

        let setup = (|| {
            // SAFETY: this NSWindow stays owned by its WebviewWindow, on AppKit's thread.
            let native = unsafe { &*window.ns_window()?.cast::<NSWindow>() };
            // Use the entire screen frame, not its visible frame, and the system saver
            // level so the menu bar and Dock do not show through.
            native.setLevel(NSScreenSaverWindowLevel);
            native.setCollectionBehavior(
                NSWindowCollectionBehavior::MoveToActiveSpace
                    | NSWindowCollectionBehavior::FullScreenAuxiliary,
            );
            native.setFrame_display(frame, true);
            window.show()
        })();

        if let Err(err) = setup {
            let _ = window.destroy();
            return Err(open_error(err));
        }
        Ok(Saver { window, frame })
    }

    fn open_error(error: tauri::Error) -> String {
        format!("Could not open Sleepy Mode: {error}")
    }

    fn close(savers: Vec<Saver>) {
        for Saver { window, .. } in savers {
            let _ = window.hide();
            if let Err(why) = window.destroy() {
                tracing::warn!("could not close a Sleepy Mode window: {why}");
            }
        }
    }

    pub(super) fn finish() -> bool {
        let Some(session) = SESSION.with_borrow_mut(Option::take) else {
            return false;
        };
        close(session.end());
        true
    }

    /// Forgets a saver window, closing it unless it is already gone. The session ends
    /// with its last window.
    fn forget(label: &str, already_destroyed: bool) {
        let (saver, empty) = SESSION.with_borrow_mut(|held| match held {
            Some(session) => (session.take(label), session.windows.is_empty()),
            None => (None, false),
        });
        if let Some(saver) = saver.filter(|_| !already_destroyed) {
            close(vec![saver]);
        }
        if empty {
            finish();
        }
    }

    /// AppKit moves a window off a display that is removed. A saver no longer on the
    /// display it was opened for is closed rather than left stacked on another one.
    // shortcut: a display that is added while Sleepy Mode runs stays uncovered, and one
    // whose resolution changes loses its saver; reopening Sleepy Mode covers both.
    fn displaced(label: &str) -> bool {
        SESSION.with_borrow(|held| {
            let Some((_, saver)) = held
                .as_ref()
                .and_then(|session| session.windows.iter().find(|(held, _)| held == label))
            else {
                return false;
            };
            saver.window.ns_window().is_ok_and(|native| {
                // SAFETY: this NSWindow stays owned by its WebviewWindow, on AppKit's thread.
                let native = unsafe { &*native.cast::<NSWindow>() };
                native.screen().map(|screen| screen.frame()) != Some(saver.frame)
            })
        })
    }

    /// Focus moving from one saver to another is not leaving Sleepy Mode.
    fn any_saver_focused() -> bool {
        let windows: Vec<WebviewWindow> = SESSION.with_borrow(|held| {
            held.iter()
                .flat_map(|session| &session.windows)
                .map(|(_, saver)| saver.window.clone())
                .collect()
        });
        windows
            .iter()
            .any(|window| window.is_focused().unwrap_or(false))
    }

    pub(super) fn window_event(window: &Window, event: &WindowEvent) {
        let label = window.label();
        let saver = is_saver(label);
        if !saver && label != MAIN_WINDOW {
            return;
        }
        match event {
            WindowEvent::CloseRequested { api, .. } if saver => {
                api.prevent_close();
                finish();
            }
            WindowEvent::CloseRequested { .. } => {
                finish();
            }
            WindowEvent::Focused(false) if saver && !any_saver_focused() => {
                finish();
            }
            WindowEvent::Destroyed if saver => forget(label, true),
            WindowEvent::Destroyed => {
                finish();
            }
            WindowEvent::Moved(_)
            | WindowEvent::Resized(_)
            | WindowEvent::ScaleFactorChanged { .. }
                if saver && displaced(label) =>
            {
                forget(label, false);
            }
            _ => {}
        }
    }

    pub(super) fn shutdown() {
        finish();
        if let Some(monitor) = MONITOR.with_borrow_mut(Option::take) {
            // SAFETY: this is the token returned by addLocalMonitor, removed only once.
            unsafe { NSEvent::removeMonitor(&monitor) };
        }
    }

    #[derive(Clone, Copy, PartialEq, Eq)]
    pub(super) enum Press {
        Key(u16),
        Mouse(isize),
    }

    pub(super) enum Input {
        Down(Press, bool),
        Up(Press),
    }

    // Returning true makes the AppKit monitor return nil. Keep that promise through
    // the release, even though the window itself is gone after the first press.
    pub(super) fn route_input(
        swallowed: &mut Option<Press>,
        active: bool,
        input: Input,
        finish: impl FnOnce(),
    ) -> bool {
        match input {
            Input::Down(press, true) => active || *swallowed == Some(press),
            Input::Down(press, false) if active => {
                *swallowed = Some(press);
                finish();
                true
            }
            Input::Down(press, false) if *swallowed == Some(press) => {
                // AppKit may have delivered the release to a different application.
                *swallowed = None;
                false
            }
            Input::Up(press) if *swallowed == Some(press) => {
                *swallowed = None;
                true
            }
            _ => false,
        }
    }

    fn modifier_down(event: &NSEvent) -> bool {
        // AppKit's virtual key codes and corresponding device-independent flags.
        // Caps Lock reports a flags change on either toggle, not an ordinary key pair.
        let flag = match event.keyCode() {
            54 | 55 => NSEventModifierFlags::Command,
            56 | 60 => NSEventModifierFlags::Shift,
            58 | 61 => NSEventModifierFlags::Option,
            59 | 62 => NSEventModifierFlags::Control,
            63 => NSEventModifierFlags::Function,
            _ => return true,
        };
        event.modifierFlags().contains(flag)
    }

    fn input(event: &NSEvent) -> Option<Input> {
        Some(match event.r#type() {
            NSEventType::KeyDown => Input::Down(Press::Key(event.keyCode()), event.isARepeat()),
            NSEventType::KeyUp => Input::Up(Press::Key(event.keyCode())),
            NSEventType::FlagsChanged if modifier_down(event) => {
                Input::Down(Press::Key(event.keyCode()), false)
            }
            NSEventType::FlagsChanged => Input::Up(Press::Key(event.keyCode())),
            NSEventType::LeftMouseDown
            | NSEventType::RightMouseDown
            | NSEventType::OtherMouseDown => Input::Down(Press::Mouse(event.buttonNumber()), false),
            NSEventType::LeftMouseUp | NSEventType::RightMouseUp | NSEventType::OtherMouseUp => {
                Input::Up(Press::Mouse(event.buttonNumber()))
            }
            _ => return None,
        })
    }

    fn monitor() -> Result<(), String> {
        if MONITOR.with_borrow(Option::is_some) {
            return Ok(());
        }
        let swallowed = RefCell::new(None);
        let handler = RcBlock::new(move |event: NonNull<NSEvent>| {
            // SAFETY: AppKit retains the event for the duration of this callback.
            let input = input(unsafe { event.as_ref() });
            let consume = input.is_some_and(|input| {
                let active = SESSION.with_borrow(Option::is_some);
                let mut end = false;
                let consume =
                    route_input(&mut swallowed.borrow_mut(), active, input, || end = true);
                if end {
                    finish();
                }
                consume
            });
            if consume {
                std::ptr::null_mut()
            } else {
                event.as_ptr()
            }
        });
        let mask = NSEventMask::KeyDown
            | NSEventMask::KeyUp
            | NSEventMask::FlagsChanged
            | NSEventMask::LeftMouseDown
            | NSEventMask::LeftMouseUp
            | NSEventMask::RightMouseDown
            | NSEventMask::RightMouseUp
            | NSEventMask::OtherMouseDown
            | NSEventMask::OtherMouseUp;
        // SAFETY: called on the main thread and the callback returns either the
        // unmodified incoming event or nil, per AppKit's local monitor contract.
        let token =
            unsafe { NSEvent::addLocalMonitorForEventsMatchingMask_handler(mask, &handler) }
                .ok_or("macOS would not let Sleepy Mode capture its dismissal input.")?;
        MONITOR.with_borrow_mut(|monitor| *monitor = Some(token));
        Ok(())
    }
}
#[cfg(test)]
mod session_tests {
    use std::{cell::Cell, rc::Rc};

    use super::{is_saver, Session};

    struct Assertion(Rc<Cell<u32>>);

    impl Drop for Assertion {
        fn drop(&mut self) {
            self.0.set(self.0.get() + 1);
        }
    }

    fn session(displays: usize, released: &Rc<Cell<u32>>) -> Session<usize, Assertion> {
        Session {
            windows: (0..displays)
                .map(|index| (format!("sleepy-mode-{index}"), index))
                .collect(),
            display: Assertion(released.clone()),
        }
    }

    #[test]
    fn every_display_has_a_saver_label_and_no_other_window_is_one() {
        assert!(is_saver("sleepy-mode-0"));
        assert!(is_saver("sleepy-mode-12"));
        for other in [
            "sleepy-mode",
            "sleepy-mode-",
            "sleepy-mode-x",
            "main",
            "quick",
        ] {
            assert!(!is_saver(other), "{other}");
        }
    }

    #[test]
    fn ending_closes_every_display_and_releases_the_assertion_once() {
        let released = Rc::new(Cell::new(0));
        let left = session(3, &released).end();
        assert_eq!(left, [0, 1, 2]);
        assert_eq!(released.get(), 1);
    }

    #[test]
    fn a_removed_display_closes_its_own_saver_and_the_others_keep_running() {
        let released = Rc::new(Cell::new(0));
        let mut held = session(3, &released);
        assert_eq!(held.take("sleepy-mode-1"), Some(1));
        assert_eq!(
            held.take("sleepy-mode-1"),
            None,
            "a window is forgotten once"
        );
        assert_eq!(held.take("main"), None);
        assert_eq!(held.windows.len(), 2);
        assert_eq!(released.get(), 0, "the others still hold the display awake");

        assert_eq!(held.take("sleepy-mode-0"), Some(0));
        assert_eq!(held.take("sleepy-mode-2"), Some(2));
        assert!(held.windows.is_empty());
        assert!(held.end().is_empty());
        assert_eq!(released.get(), 1);
    }
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::platform::{route_input, Input, Press};

    #[test]
    fn any_key_or_click_ends_sleepy_mode_and_reaches_nothing_underneath() {
        for press in [
            Press::Key(0),
            Press::Key(53),
            Press::Mouse(0),
            Press::Mouse(1),
            Press::Mouse(2),
        ] {
            let mut swallowed = None;
            let mut active = true;
            let mut endings = 0;
            let mut route = |input| {
                route_input(&mut swallowed, active, input, || {
                    active = false;
                    endings += 1;
                })
            };

            assert!(
                !route(Input::Up(press)),
                "the launch gesture must not dismiss"
            );
            assert!(
                route(Input::Down(press, true)),
                "a held launch key must not dismiss or leak"
            );
            assert!(route(Input::Down(press, false)));
            assert!(
                route(Input::Down(press, true)),
                "a dismissal repeat must not leak"
            );
            assert!(
                route(Input::Up(press)),
                "the dismissal release must not leak"
            );
            assert!(
                !route(Input::Down(press, false)),
                "normal input must resume"
            );
            assert_eq!(endings, 1);
        }
    }
}
