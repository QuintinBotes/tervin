//! The quick terminal's window as a macOS panel, so it opens over another application that
//! fills the screen (035 T006).
//!
//! A person tried the plain window on 2026-12-31 and it did not appear there. Two things
//! stood in the way. A window has to say it may be beside a full-screen one, and the runtime
//! never says it. And giving the window the keyboard made Tervin the application in front,
//! for which macOS may leave the full-screen space. A panel that does not activate its
//! application takes the keyboard without either.
//!
//! The runtime makes only an `NSWindow`, so the class of that one window is changed after
//! it is built, which is what `tauri-nspanel` does too. [`fits`] is why that is sound: a
//! panel holds nothing a window does not, and what the runtime keeps behind its window is
//! left where it is and never read here.

use objc2::runtime::{AnyClass, AnyObject, NSObjectProtocol};
use objc2::{define_class, ClassType, MainThreadMarker, MainThreadOnly};
use objc2_app_kit::{
    NSApplication, NSPanel, NSWindow, NSWindowCollectionBehavior, NSWindowStyleMask,
};
use tauri::WebviewWindow;

define_class!(
    #[unsafe(super(NSPanel))]
    #[thread_kind = MainThreadOnly]
    // The place of the two flags the runtime keeps behind its window, so that both are one
    // size. Never read or written: the memory stays the runtime's.
    #[ivars = usize]
    struct QuickPanel;

    impl QuickPanel {
        /// A window without a title bar says no to this by itself, and nothing could be typed.
        #[unsafe(method(canBecomeKeyWindow))]
        fn can_have_the_keyboard(&self) -> bool {
            true
        }

        #[unsafe(method(canBecomeMainWindow))]
        fn can_be_main(&self) -> bool {
            false
        }
    }
);

/// Whether a window of this class can become the panel where it stands. Read at each run
/// and not assumed: the system's classes and the runtime's are an update away from changing.
fn fits(class: &AnyClass) -> bool {
    NSPanel::class().instance_size() == NSWindow::class().instance_size()
        && QuickPanel::class().instance_size() == class.instance_size()
}

/// The window as macOS has it. On the main thread only.
fn native(window: &WebviewWindow) -> Option<&NSWindow> {
    MainThreadMarker::new()?;
    // SAFETY: Tauri answers with its live NSWindow, this is the thread it lives on, and the
    // quick window is hidden and never closed.
    Some(unsafe { &*window.ns_window().ok()?.cast::<NSWindow>() })
}

fn is_panel(window: &NSWindow) -> bool {
    window.isKindOfClass(QuickPanel::class())
}

/// Turn the window into the panel. One that cannot be stays the window it was, which opens
/// over everything but a full-screen application.
pub fn make(window: &WebviewWindow) {
    let Some(window) = native(window) else {
        tracing::warn!("the quick terminal stays a plain window: not on the main thread");
        return;
    };
    let object: &AnyObject = window;
    if !fits(object.class()) {
        tracing::warn!("the quick terminal stays a plain window: a panel is not its size");
        return;
    }
    // SAFETY: `fits` holds the sizes equal, so no storage is shared or missing, and both
    // classes are windows that answer everything the runtime asks of the one it made.
    unsafe { AnyObject::set_class(object, QuickPanel::class()) };
    window.setStyleMask(window.styleMask() | NSWindowStyleMask::NonactivatingPanel);
    window.setCollectionBehavior(
        NSWindowCollectionBehavior::CanJoinAllSpaces
            | NSWindowCollectionBehavior::FullScreenAuxiliary
            | NSWindowCollectionBehavior::IgnoresCycle,
    );
    // Tervin is rarely the application in front while this is open, and may be hidden.
    window.setHidesOnDeactivate(false);
    window.setCanHide(false);
}

/// Show it with the keyboard, without making Tervin the application in front. `false` where
/// it is no panel, and the caller has to activate Tervin instead.
pub fn show(window: &WebviewWindow) -> bool {
    let Some(window) = native(window).filter(|window| is_panel(window)) else {
        return false;
    };
    window.makeKeyAndOrderFront(None);
    true
}

/// Whether Tervin is the application in front. While it is not, the keyboard goes back to the
/// one that is by itself.
pub fn tervin_in_front() -> bool {
    MainThreadMarker::new().is_none_or(|main| NSApplication::sharedApplication(main).isActive())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A `cargo test` binary has no window server to open the panel in, nor the runtime's
    /// window class. What it can hold is that a window of another size is refused rather
    /// than turned: that would read past the end of it, and it aborted Tervin once.
    #[test]
    fn a_window_of_another_size_is_not_turned_into_the_panel() {
        assert!(fits(QuickPanel::class()));
        assert!(!fits(NSWindow::class()));
    }
}
