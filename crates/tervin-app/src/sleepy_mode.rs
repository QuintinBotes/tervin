//! The saver is a separate, capability-free window. AppKit consumes the dismissal
//! before it can become a native menu shortcut or enter either webview.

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
    platform::finish(false)
}

pub(crate) fn shutdown() {
    #[cfg(target_os = "macos")]
    platform::shutdown();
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
    use tauri::{
        webview::Color, AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
        Window, WindowEvent,
    };

    use crate::{macos::keep_awake::Assertion, window::MAIN_WINDOW};

    const LABEL: &str = "sleepy-mode";
    const HTML: &str = include_str!("../../../ui/src/components/sleepy-mode.html");

    struct Session {
        window: WebviewWindow,
        display: Assertion,
    }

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
        let screen = main_native
            .screen()
            .or_else(|| NSScreen::mainScreen(mtm))
            .ok_or("Sleepy Mode could not find a display.")?;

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
        let window = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::External(blank))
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
            // SAFETY: as above, this NSWindow stays owned by its WebviewWindow.
            let native = unsafe { &*window.ns_window()?.cast::<NSWindow>() };
            // Use the entire screen frame, not its visible frame, and the system saver
            // level so the menu bar and Dock do not show through.
            native.setLevel(NSScreenSaverWindowLevel);
            native.setCollectionBehavior(
                NSWindowCollectionBehavior::MoveToActiveSpace
                    | NSWindowCollectionBehavior::FullScreenAuxiliary,
            );
            native.setFrame_display(screen.frame(), true);
            window.show()?;
            window.set_focus()
        })();

        if let Err(err) = setup {
            let _ = window.destroy();
            return Err(open_error(err));
        }

        SESSION.with_borrow_mut(|session| *session = Some(Session { window, display }));
        Ok(())
    }

    fn open_error(error: tauri::Error) -> String {
        format!("Could not open Sleepy Mode: {error}")
    }

    pub(super) fn finish(already_destroyed: bool) -> bool {
        let Some(Session { window, display }) = SESSION.with_borrow_mut(Option::take) else {
            return false;
        };
        drop(display);
        if !already_destroyed {
            let _ = window.hide();
            if let Err(why) = window.destroy() {
                tracing::warn!("could not close the Sleepy Mode window: {why}");
            }
        }
        true
    }

    pub(super) fn window_event(window: &Window, event: &WindowEvent) {
        if !matches!(window.label(), LABEL | MAIN_WINDOW) {
            return;
        }
        match event {
            WindowEvent::CloseRequested { api, .. } if window.label() == LABEL => {
                api.prevent_close();
                finish(false);
            }
            WindowEvent::CloseRequested { .. } => {
                finish(false);
            }
            WindowEvent::Focused(false) if window.label() == LABEL => {
                finish(false);
            }
            WindowEvent::Destroyed => {
                finish(window.label() == LABEL);
            }
            _ => {}
        }
    }

    pub(super) fn shutdown() {
        finish(false);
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
                    finish(false);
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
