//! The question before quitting while something runs (#976).
//!
//! ⌘Q, the menu, the menu bar extra's Quit and the Dock's all reach AppKit's
//! `applicationShouldTerminate:`, so it is asked there and nowhere else. An alert of macOS's
//! own rather than a sheet in the page: it can be answered with every window hidden and with a
//! page that no longer draws, and Tervin must be possible to quit then too.
//!
//! Closing the last window does not come here on macOS, because it ends nothing: it hides
//! Tervin (`crate::window`).

use crate::state::{AppState, SupervisorKind};

/// What quitting now would end, and what would go on.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Running {
    pub ends: Vec<String>,
    pub goes_on: Vec<String>,
    /// Panes that would end and whose shell reports no commands, so nothing seen there is not
    /// nothing running.
    pub unseen: usize,
}

/// Most lines named under one heading. An alert does not scroll, and one taller than a small
/// screen would put its own buttons out of reach.
const MOST_NAMED: usize = 8;

/// The question's title and text, or `None` when quitting can just happen.
pub fn question(running: &Running) -> Option<(String, String)> {
    let mut parts = Vec::new();
    if !running.ends.is_empty() {
        parts.push(listed("Quitting ends:", &running.ends));
    }
    match running.unseen {
        0 => {}
        1 => parts.push(
            "Quitting ends 1 pane without shell integration. Tervin cannot see whether \
             anything runs in it."
                .to_string(),
        ),
        n => parts.push(format!(
            "Quitting ends {n} panes without shell integration. Tervin cannot see whether \
             anything runs in them."
        )),
    }
    if !running.goes_on.is_empty() {
        parts.push(listed("Going on without Tervin:", &running.goes_on));
    }
    (!parts.is_empty()).then(|| ("Quit Tervin?".to_string(), parts.join("\n\n")))
}

fn listed(heading: &str, names: &[String]) -> String {
    let mut lines = vec![heading.to_string()];
    lines.extend(
        names
            .iter()
            .take(MOST_NAMED)
            .map(|name| format!("• {name}")),
    );
    if names.len() > MOST_NAMED {
        lines.push(format!("and {} more", names.len() - MOST_NAMED));
    }
    lines.join("\n")
}

/// What runs now, as this process has seen it.
pub fn running(state: &AppState) -> Running {
    // 80, as a banner's line is: a longer command would fill the alert on its own.
    let line = |text: &str| crate::macos::notify::program::clean_to(text, 80);
    let mut found = Running::default();
    // Read first: neither takes the pane registry's lock while it is held below.
    let kept_by_daemon = state.terminals.status().kind == SupervisorKind::Daemon;

    let mut panes: Vec<_> = state
        .panes
        .read()
        .iter()
        // A pane whose supervisor was lost is out of this process's hands already.
        .filter(|(_, pane)| !pane.exited && pane.supervisor_lost.is_none())
        .map(|(id, pane)| {
            (
                id.clone(),
                pane.builder.open_block_id().is_some(),
                pane.builder.reports_commands(),
            )
        })
        .collect();
    panes.sort_by_key(|(id, ..)| {
        let place = state.pane_place(id);
        place.map_or((u32::MAX, 0), |p| (p.tab, p.pane))
    });
    for (id, busy, reports) in panes {
        // tmux keeps its own panes; closing them here only lets go.
        let kept = kept_by_daemon || state.tmux_cc.holds(id.as_str());
        if busy {
            let command = state.running_command(&id);
            let name = line(command.as_deref().unwrap_or("a command"));
            let name = match state.pane_place(&id) {
                Some(place) => format!("{name} (tab {})", place.tab),
                None => name,
            };
            if kept {
                found.goes_on.push(name);
            } else {
                found.ends.push(name);
            }
        } else if !reports && !kept {
            found.unseen += 1;
        }
    }

    let agents: Vec<_> = state
        .threads
        .read()
        .iter()
        .filter(|(_, thread)| thread.session.is_running())
        .map(|(id, thread)| {
            // By its folder and not its title, which is in the database: a long write there
            // would hold the main thread, and with it a shutdown.
            let folder = thread.placement.cwd().file_name();
            let folder = folder.map(|name| line(&name.to_string_lossy()));
            let agent = &thread.identity.display_name;
            let name = folder.map_or_else(|| agent.clone(), |f| format!("{agent} in {f}"));
            (id.clone(), name)
        })
        .collect();
    for (id, name) in agents {
        if state.held.has(&id) {
            // Handed over only once everything it did is stored, so not a promise.
            found
                .goes_on
                .push(format!("{name} (ends if Tervin cannot hand it over)"));
        } else {
            found.ends.push(name);
        }
    }
    found.ends.extend(crate::partner::running_names());
    found.ends.extend(crate::gates::running_names());
    found.ends.extend(crate::review_voice_run::running_names());
    found
}

/// Put the question in front of every way of quitting.
#[cfg(target_os = "macos")]
pub fn install(state: &std::sync::Arc<AppState>) {
    let state = std::sync::Arc::clone(state);
    let asks = move || {
        // The automation build is ended by its harness, with nobody there to answer. A
        // feature and not a variable, so nothing can switch this off in a shipped Tervin.
        if cfg!(any(feature = "e2e", feature = "e2e-live")) {
            return None;
        }
        question(&running(&state))
    };
    if let Err(why) = platform::install(Box::new(asks), platform::ask) {
        tracing::warn!("Tervin will quit without asking about what runs: {why}");
    }
}

#[cfg(not(target_os = "macos"))]
pub fn install(_state: &std::sync::Arc<AppState>) {}

#[cfg(target_os = "macos")]
pub mod platform {
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::OnceLock;

    use block2::RcBlock;
    use objc2::rc::Retained;
    use objc2::runtime::{AnyObject, Imp, Sel};
    use objc2::{class, msg_send, sel, MainThreadMarker};
    use objc2_app_kit::{NSAlert, NSAlertSecondButtonReturn, NSApplication};
    use objc2_foundation::{NSArray, NSRunLoop, NSRunLoopCommonModes, NSString};

    /// The question's title and text, or `None` to just quit. Called on the main thread.
    pub type Asks = Box<dyn Fn() -> Option<(String, String)> + Send + Sync>;
    /// Whether the person said to quit.
    pub type Answer = fn(&str, &str) -> bool;

    static QUESTION: OnceLock<(Asks, Answer)> = OnceLock::new();
    static ASKING: AtomicBool = AtomicBool::new(false);
    static CONFIRMED: AtomicBool = AtomicBool::new(false);

    /// `NSTerminateCancel` and `NSTerminateNow`.
    const CANCEL: usize = 0;
    const NOW: usize = 1;

    extern "C-unwind" fn should_terminate(
        _this: *mut AnyObject,
        _cmd: Sel,
        _sender: *mut AnyObject,
    ) -> usize {
        // Before the question already open: a shutdown is not held up by it.
        if CONFIRMED.load(Ordering::Acquire) || system_is_ending() {
            return NOW;
        }
        let Some((asks, answer)) = QUESTION.get() else {
            return NOW;
        };
        if ASKING.load(Ordering::Acquire) {
            return CANCEL;
        }
        let Some((title, text)) = asks() else {
            return NOW;
        };
        ASKING.store(true, Ordering::Release);
        // Asked after this returns and not in here: while AppKit waits for this answer it
        // drops every other quit unseen, and a shutdown would wait for the question.
        let ask = RcBlock::new(move || {
            let quit = answer(&title, &text);
            ASKING.store(false, Ordering::Release);
            if quit {
                CONFIRMED.store(true, Ordering::Release);
                if let Some(mtm) = MainThreadMarker::new() {
                    NSApplication::sharedApplication(mtm).terminate(None);
                }
            }
        });
        unsafe {
            NSRunLoop::mainRunLoop()
                .performInModes_block(&NSArray::from_slice(&[NSRunLoopCommonModes]), &ask);
        }
        CANCEL
    }

    /// `kAEQuitReason`, which macOS puts on the quit event it sends for a log out, a restart
    /// or a shut down, and on no other.
    const QUIT_REASON: u32 = u32::from_be_bytes(*b"why?");

    fn system_is_ending() -> bool {
        // By message, because the typed method needs `objc2-core-services`, a crate this
        // workspace does not otherwise link, for the name of a `u32`.
        unsafe {
            let manager: Retained<AnyObject> =
                msg_send![class!(NSAppleEventManager), sharedAppleEventManager];
            let event: Option<Retained<AnyObject>> = msg_send![&*manager, currentAppleEvent];
            event.is_some_and(|event| {
                let reason: Option<Retained<AnyObject>> =
                    msg_send![&*event, attributeDescriptorForKeyword: QUIT_REASON];
                reason.is_some()
            })
        }
    }

    /// Add `applicationShouldTerminate:` to the application delegate's class.
    ///
    /// The delegate is tao's, which does not implement it and offers no way to: without it
    /// AppKit goes from Quit straight to `applicationWillTerminate:`. If a later tao does
    /// implement it, `class_addMethod` refuses and this says so.
    pub fn install(asks: Asks, answer: Answer) -> Result<(), &'static str> {
        let mtm = MainThreadMarker::new().ok_or("not on the main thread")?;
        let app = NSApplication::sharedApplication(mtm);
        let delegate = app.delegate().ok_or("the application has no delegate")?;
        let object: &AnyObject = delegate.as_ref();
        if QUESTION.set((asks, answer)).is_err() {
            return Err("it was installed already");
        }
        // `Q@:@`: returns NSUInteger, takes self, _cmd and the application.
        let added = unsafe {
            objc2::ffi::class_addMethod(
                object.class() as *const _ as *mut _,
                sel!(applicationShouldTerminate:),
                std::mem::transmute::<
                    extern "C-unwind" fn(*mut AnyObject, Sel, *mut AnyObject) -> usize,
                    Imp,
                >(should_terminate),
                c"Q@:@".as_ptr(),
            )
        };
        if added.as_bool() {
            Ok(())
        } else {
            Err("the application's delegate answers it already")
        }
    }

    /// The question itself. Return does not quit: Quit has no key of its own.
    pub fn ask(title: &str, text: &str) -> bool {
        let Some(mtm) = MainThreadMarker::new() else {
            return true;
        };
        // The Dock's Quit reaches a Tervin that is behind another app, and so would this.
        #[allow(deprecated, reason = "its successor, `activate`, is macOS 14")]
        NSApplication::sharedApplication(mtm).activateIgnoringOtherApps(true);
        alert(mtm, title, text).runModal() == NSAlertSecondButtonReturn
    }

    pub fn alert(mtm: MainThreadMarker, title: &str, text: &str) -> Retained<NSAlert> {
        let alert = NSAlert::new(mtm);
        alert.setMessageText(&NSString::from_str(title));
        alert.setInformativeText(&NSString::from_str(text));
        // First, so Return is never Quit's: ⌘Q and then Return must not end a build.
        alert.addButtonWithTitle(&NSString::from_str("Cancel"));
        alert.addButtonWithTitle(&NSString::from_str("Quit"));
        // An alert holds up a log out by default.
        alert
            .window()
            .setPreventsApplicationTerminationWhenModal(false);
        alert
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quitting_with_nothing_running_asks_nothing() {
        assert_eq!(question(&Running::default()), None);
    }

    #[test]
    fn the_question_names_what_ends_and_says_what_goes_on() {
        let (title, text) = question(&Running {
            ends: vec!["cargo build (tab 1)".into(), "Codex in shop".into()],
            goes_on: vec!["npm run dev (tab 2)".into()],
            unseen: 1,
        })
        .expect("a question");
        assert_eq!(title, "Quit Tervin?");
        assert_eq!(
            text,
            "Quitting ends:\n• cargo build (tab 1)\n• Codex in shop\n\n\
             Quitting ends 1 pane without shell integration. Tervin cannot see whether \
             anything runs in it.\n\n\
             Going on without Tervin:\n• npm run dev (tab 2)"
        );
    }

    #[test]
    fn a_long_list_is_cut_and_says_how_many_it_left_out() {
        let ends = (0..11).map(|n| format!("job {n}")).collect();
        let (_, text) = question(&Running {
            ends,
            ..Running::default()
        })
        .unwrap();
        assert!(text.contains("job 7") && !text.contains("job 8"));
        assert!(text.ends_with("and 3 more"), "{text}");
    }
}
