//! The question before quitting while something runs (#976).
//!
//! ⌘Q, the menu, the menu bar extra's Quit and the Dock's all reach AppKit's
//! `applicationShouldTerminate:`, so it is asked there and nowhere else. An alert of macOS's
//! own rather than a sheet in the page: it can be answered with every window hidden and with a
//! page that no longer draws, and Tervin must be possible to quit then too.
//!
//! Closing the last window does not come here on macOS, because it ends nothing: it hides
//! Tervin (`crate::window`).

use parking_lot::Mutex;
use tervin_core::PaneId;

use crate::state::AppState;

/// What quitting now would end, and what would go on.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Running {
    pub ends: Vec<String>,
    /// Files with an edit in some window that is in no file on disk (#1029).
    pub unsaved: Vec<String>,
    pub goes_on: Vec<String>,
    /// Terminals the supervisor keeps, at a prompt or not: what the third button ends.
    pub terminals: Vec<String>,
    /// Which those are, in the same order.
    pub terminal_ids: Vec<PaneId>,
    /// Whether something runs in one of `terminals`, or Tervin cannot tell. Idle ones go on as
    /// they are, so they alone are no reason to ask (#1025).
    pub terminals_busy: bool,
    /// The supervisor did not say what it holds, so `terminals` is only what this window knows.
    pub terminals_unread: bool,
    /// Panes that would end and that Tervin cannot see into: the shell reports no commands, or
    /// the pane is on another machine. Nothing seen there is not nothing running.
    pub unseen: usize,
    /// Panes whose supervisor this window lost. Whether they run is not known.
    pub lost: usize,
    /// Panes of a tmux session shown here. tmux keeps them; what runs in them is not known.
    pub tmux: usize,
}

/// Most lines named under one heading. An alert does not scroll, and one taller than a small
/// screen would put its own buttons out of reach.
const MOST_NAMED: usize = 8;

/// What the alert says, and whether it offers to end the terminals that would go on.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Question {
    pub title: String,
    pub text: String,
    /// The terminals the third button ends: the ones named, and no other.
    pub ends_terminals: Vec<PaneId>,
}

/// What the person pressed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Answer {
    Stay,
    Quit,
    QuitAndEndTerminals,
}

/// The question, or `None` when quitting can just happen.
pub fn question(running: &Running) -> Option<Question> {
    let mut parts = Vec::new();
    // First, because nothing brings it back: a command can be run again.
    if !running.unsaved.is_empty() {
        parts.push(all_listed(
            "Quitting loses unsaved text in:",
            &running.unsaved,
        ));
    }
    if !running.ends.is_empty() {
        parts.push(listed("Quitting ends:", &running.ends));
    }
    match running.unseen {
        0 => {}
        1 => parts.push(
            "Quitting ends 1 pane without shell integration or on another machine. Tervin \
             cannot see whether anything runs in it."
                .to_string(),
        ),
        n => parts.push(format!(
            "Quitting ends {n} panes without shell integration or on another machine. Tervin \
             cannot see whether anything runs in them."
        )),
    }
    match running.tmux {
        0 => {}
        1 => parts.push("1 pane of tmux is shown here, and tmux keeps it.".to_string()),
        n => parts.push(format!(
            "{n} panes of tmux are shown here, and tmux keeps them."
        )),
    }
    match running.lost {
        0 => {}
        1 => parts.push("Tervin lost sight of 1 terminal, which may still run.".to_string()),
        n => parts.push(format!(
            "Tervin lost sight of {n} terminals, which may still run."
        )),
    }
    let asks = !parts.is_empty()
        || running.terminals_busy
        || running.terminals_unread
        || !running.goes_on.is_empty();
    if !asks {
        return None;
    }
    if !running.terminals.is_empty() {
        parts.push(all_listed(
            "Terminals that keep running:",
            &running.terminals,
        ));
    }
    if running.terminals_unread {
        parts.push(
            "Tervin could not ask which terminals keep running, so there may be more.".to_string(),
        );
    }
    if !running.goes_on.is_empty() {
        parts.push(listed("Going on without Tervin:", &running.goes_on));
    }
    Some(Question {
        title: "Quit Tervin?".to_string(),
        text: parts.join("\n\n"),
        ends_terminals: running.terminal_ids.clone(),
    })
}

/// Every name, for what a button ends: none may be left out. Past `MOST_NAMED` they share lines.
pub(crate) fn all_listed(heading: &str, names: &[String]) -> String {
    if names.len() <= MOST_NAMED {
        return listed(heading, names);
    }
    format!("{heading}\n{}", names.join(", "))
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
    let mut found = Running {
        unsaved: unsaved_names(&state.window_files.unsaved(None)),
        ..Running::default()
    };
    // The supervisor's own list, so one that no window shows is named too. Asked before the
    // pane registry's lock is held below.
    let listed = state.kept_terminals();

    let mut panes: Vec<_> = state
        .panes
        .read()
        .iter()
        .filter(|(_, pane)| !pane.exited)
        // Out of this process's hands already, and not known to have ended.
        .filter(|(_, pane)| {
            let lost = pane.supervisor_lost.is_some();
            found.lost += usize::from(lost);
            !lost
        })
        .map(|(id, pane)| {
            (
                id.clone(),
                pane.builder.open_block_id().is_some(),
                // Only its own shell, on this machine, can say that nothing runs.
                pane.builder.reports_commands()
                    && pane.builder.host() == crate::commands::LOCAL_HOST,
            )
        })
        .collect();
    panes.sort_by_key(|(id, ..)| {
        let place = state.pane_place(id);
        place.map_or((u32::MAX, 0), |p| (p.tab, p.pane))
    });
    let here = state.terminals.children_here();
    let mut shown = Vec::new();
    for (id, busy, judged) in panes {
        let command = busy.then(|| {
            let command = state.running_command(&id);
            line(command.as_deref().unwrap_or("a command"))
        });
        let placed = |name: String| match state.pane_place(&id) {
            Some(place) if place.at.is_some() => format!("{name} ({})", place.words()),
            Some(place) => format!("{name} (tab {})", place.tab),
            None => name,
        };
        // tmux keeps its own panes; closing them here only lets go.
        if state.tmux_cc.holds(id.as_str()) {
            found.goes_on.extend(command.map(placed));
        } else if state.terminals.keeps(&id) {
            match &listed {
                Ok(kept) => {
                    // Gone from the list is ended, whatever this window last heard.
                    if let Some(kept) = kept.iter().find(|kept| kept.pane_id == id.as_str()) {
                        // Both have to say so: PowerShell's hook names a command once it ended.
                        found.terminals_busy |= busy || !judged || !kept.at_shell;
                        let name = command.unwrap_or_else(|| kept.name());
                        found.terminals.push(placed(name));
                        found.terminal_ids.push(id.clone());
                    }
                }
                Err(_) => {
                    let name = command.unwrap_or_else(|| "a terminal".to_string());
                    found.terminals.push(placed(name));
                    found.terminal_ids.push(id.clone());
                }
            }
            shown.push(id);
        } else if let Some(command) = command {
            found.ends.push(placed(command));
        } else if !judged {
            found.unseen += 1;
        } else if let Some(program) = in_front_of_the_shell(&here, &id) {
            found.ends.push(placed(line(&program)));
        }
    }
    match listed {
        Ok(kept) => {
            for kept in kept {
                if shown.iter().any(|id| id.as_str() == kept.pane_id) {
                    continue;
                }
                found.terminals_busy |= !kept.idle;
                let name = format!("{} (not on screen)", kept.name());
                found.terminals.push(name);
                found.terminal_ids.push(PaneId::from_external(kept.pane_id));
            }
        }
        Err(why) => {
            tracing::warn!("what keeps running could not be listed: {why}");
            found.terminals_unread = true;
        }
    }

    found.tmux = state.tmux_cc.shown();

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

/// The question before a window that holds unsaved text closes, or `None` where it holds none.
pub fn close_question(unsaved: &[String]) -> Option<Question> {
    (!unsaved.is_empty()).then(|| Question {
        title: "Close this window?".to_string(),
        text: all_listed("Closing it loses unsaved text in:", unsaved),
        ends_terminals: Vec::new(),
    })
}

/// Whether closing `window` waits for an answer. A yes closes it from here (#1029).
#[cfg(target_os = "macos")]
pub fn asks_to_close(window: &tauri::Window) -> bool {
    use tauri::Manager;
    // As `install` says: nobody answers an alert there.
    if cfg!(any(feature = "e2e", feature = "e2e-live")) {
        return false;
    }
    let app = window.app_handle().clone();
    let state = app.state::<std::sync::Arc<AppState>>();
    let unsaved = unsaved_names(&state.window_files.unsaved(Some(window.label())));
    let Some(question) = close_question(&unsaved) else {
        return false;
    };
    let window = window.clone();
    // After this event is answered: the alert runs a loop of its own.
    std::thread::spawn(move || {
        let asked = window.clone();
        let _ = asked.run_on_main_thread(move || {
            if platform::ask_close(&question) {
                crate::window::closed(&app, window.label());
                let _ = window.destroy();
            }
        });
    });
    true
}

#[cfg(not(target_os = "macos"))]
pub fn asks_to_close(_window: &tauri::Window) -> bool {
    false
}

/// What a pane's own shell has in front of it, where its hook says it is at a prompt.
fn in_front_of_the_shell(here: &[crate::peer::PaneChild], id: &PaneId) -> Option<String> {
    let (_, child) = here.iter().find(|(pane, _)| pane == id.as_str())?;
    let doing = terminal_core::process::doing(child.as_ref()?);
    doing.program.filter(|_| !doing.itself)
}

/// Each file by its folder and name, and by its whole path where two would read the same.
fn unsaved_names(paths: &[String]) -> Vec<String> {
    let short = |path: &String| {
        let path = std::path::Path::new(path);
        let folder = path.parent().and_then(std::path::Path::file_name);
        let parts = folder.into_iter().chain(path.file_name());
        parts.collect::<std::path::PathBuf>()
    };
    let named = paths.iter().map(|path| {
        let twice = paths.iter().filter(|one| short(one) == short(path)).count() > 1;
        let name = if twice {
            path.clone()
        } else {
            short(path).to_string_lossy().into_owned()
        };
        crate::macos::notify::program::clean_to(&name, 200)
    });
    named.collect()
}

/// The terminals the person said end too.
static ENDS_TERMINALS: Mutex<Vec<PaneId>> = Mutex::new(Vec::new());

/// Keep what the answer ends until Tervin exits.
pub fn agreed(answer: Answer, question: &Question) {
    *ENDS_TERMINALS.lock() = match answer {
        Answer::QuitAndEndTerminals => question.ends_terminals.clone(),
        Answer::Stay | Answer::Quit => Vec::new(),
    };
}

/// End the terminals that would go on, where the person said so. Called as Tervin exits, so
/// each window's session is saved with its tabs in it, and nothing sees them end.
pub fn end_terminals(state: &AppState) {
    let Some(socket) = state.terminals.kept_socket() else {
        return;
    };
    // One by one and not the supervisor: it may hold one opened since the question, and with
    // nothing in it, it ends by itself.
    for id in std::mem::take(&mut *ENDS_TERMINALS.lock()) {
        if let Err(why) = crate::kept::end(&socket, &id) {
            // Nobody is left to tell; the next launch lists it.
            tracing::warn!("{id} was not ended: {why}");
        }
    }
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

    use super::{Answer, Question};

    use block2::RcBlock;
    use objc2::rc::Retained;
    use objc2::runtime::{AnyObject, Imp, Sel};
    use objc2::{class, msg_send, sel, MainThreadMarker};
    use objc2_app_kit::{
        NSAlert, NSAlertSecondButtonReturn, NSAlertThirdButtonReturn, NSApplication,
    };
    use objc2_foundation::{NSArray, NSRunLoop, NSRunLoopCommonModes, NSString};

    /// The question, or `None` to just quit. Called on the main thread.
    pub type Asks = Box<dyn Fn() -> Option<Question> + Send + Sync>;
    /// Puts it to the person.
    pub type Ask = fn(&Question) -> Answer;

    static QUESTION: OnceLock<(Asks, Ask)> = OnceLock::new();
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
        // Before the question already open: a shutdown is not held up by it. Only by text that would
        // be lost, as any app that edits a file holds it.
        if CONFIRMED.load(Ordering::Acquire)
            || (system_is_ending() && !crate::window_files::any_unsaved())
        {
            return NOW;
        }
        let Some((asks, ask)) = QUESTION.get() else {
            return NOW;
        };
        if ASKING.load(Ordering::Acquire) {
            return CANCEL;
        }
        let Some(question) = asks() else {
            return NOW;
        };
        ASKING.store(true, Ordering::Release);
        // Asked after this returns and not in here: while AppKit waits for this answer it
        // drops every other quit unseen, and a shutdown would wait for the question.
        let ask = RcBlock::new(move || {
            let answer = ask(&question);
            ASKING.store(false, Ordering::Release);
            super::agreed(answer, &question);
            if answer != Answer::Stay {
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
    pub fn install(asks: Asks, ask: Ask) -> Result<(), &'static str> {
        let mtm = MainThreadMarker::new().ok_or("not on the main thread")?;
        let app = NSApplication::sharedApplication(mtm);
        let delegate = app.delegate().ok_or("the application has no delegate")?;
        let object: &AnyObject = delegate.as_ref();
        if QUESTION.set((asks, ask)).is_err() {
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

    /// The question itself. Return does not quit: neither way of quitting has a key.
    pub fn ask(question: &Question) -> Answer {
        let Some(mtm) = MainThreadMarker::new() else {
            return Answer::Quit;
        };
        // The Dock's Quit reaches a Tervin that is behind another app, and so would this.
        #[allow(deprecated, reason = "its successor, `activate`, is macOS 14")]
        NSApplication::sharedApplication(mtm).activateIgnoringOtherApps(true);
        let pressed = alert(mtm, question).runModal();
        if pressed == NSAlertSecondButtonReturn {
            Answer::Quit
        } else if pressed == NSAlertThirdButtonReturn {
            Answer::QuitAndEndTerminals
        } else {
            Answer::Stay
        }
    }

    pub fn alert(mtm: MainThreadMarker, question: &Question) -> Retained<NSAlert> {
        let mut buttons = vec!["Quit"];
        if !question.ends_terminals.is_empty() {
            buttons.push("Quit and End Terminals");
        }
        alert_with(mtm, question, &buttons)
    }

    /// Whether the person closes the window the question is about. Asked once its close was refused.
    pub fn ask_close(question: &Question) -> bool {
        let Some(mtm) = MainThreadMarker::new() else {
            return false;
        };
        alert_with(mtm, question, &["Close Window"]).runModal() == NSAlertSecondButtonReturn
    }

    fn alert_with(
        mtm: MainThreadMarker,
        question: &Question,
        buttons: &[&str],
    ) -> Retained<NSAlert> {
        let alert = NSAlert::new(mtm);
        alert.setMessageText(&NSString::from_str(&question.title));
        alert.setInformativeText(&NSString::from_str(&question.text));
        // First, so Return is never Quit's: ⌘Q and then Return must not end a build.
        alert.addButtonWithTitle(&NSString::from_str("Cancel"));
        for button in buttons {
            alert.addButtonWithTitle(&NSString::from_str(button));
        }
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
        let asked = question(&Running {
            ends: vec!["cargo build (tab 1)".into(), "Codex in shop".into()],
            goes_on: vec!["npm run dev (tab 2)".into()],
            unseen: 1,
            ..Running::default()
        })
        .expect("a question");
        assert_eq!(asked.title, "Quit Tervin?");
        // Nothing the third button would end.
        assert!(asked.ends_terminals.is_empty());
        assert_eq!(
            asked.text,
            "Quitting ends:\n• cargo build (tab 1)\n• Codex in shop\n\n\
             Quitting ends 1 pane without shell integration or on another machine. Tervin \
             cannot see whether anything runs in it.\n\n\
             Going on without Tervin:\n• npm run dev (tab 2)"
        );
    }

    #[test]
    fn unsaved_text_is_asked_about_first_with_nothing_running_and_where_a_window_closes() {
        let unsaved = vec!["/p/notes.md".to_string()];
        let asked = question(&Running {
            ends: vec!["cargo build (tab 1)".into()],
            unsaved: unsaved.clone(),
            ..Running::default()
        })
        .expect("a question");
        assert_eq!(
            asked.text,
            "Quitting loses unsaved text in:\n• /p/notes.md\n\nQuitting ends:\n• cargo build (tab 1)"
        );
        assert!(question(&Running {
            unsaved: unsaved.clone(),
            ..Running::default()
        })
        .is_some());
        assert_eq!(close_question(&[]), None);
        assert_eq!(
            close_question(&unsaved).expect("a question").text,
            "Closing it loses unsaved text in:\n• /p/notes.md"
        );
    }

    #[test]
    fn idle_terminals_that_go_on_are_no_reason_to_ask_and_an_unsaved_file_is() {
        let idle = || Running {
            terminals: vec!["zsh in shop (tab 1)".into()],
            terminal_ids: vec![PaneId::from_external("pane_1")],
            ..Running::default()
        };
        assert_eq!(question(&idle()), None);
        let asked = question(&Running {
            unsaved: vec!["src/lib.rs".into()],
            ..idle()
        })
        .expect("a question");
        assert!(asked
            .text
            .starts_with("Quitting loses unsaved text in:\n• src/lib.rs"));
        // Asked for another reason, every terminal the third button ends is still named.
        assert!(asked.text.contains("zsh in shop"));
        let lost = question(&Running {
            lost: 1,
            ..Running::default()
        });
        assert!(lost.expect("a question").text.contains("lost sight of 1"));
    }

    #[test]
    fn two_unsaved_files_that_end_the_same_are_two_names() {
        let named = |paths: &[&str]| {
            let paths: Vec<_> = paths.iter().map(|path| path.to_string()).collect();
            unsaved_names(&paths)
        };
        assert_eq!(
            named(&["/a/src/lib.rs", "/b/src/lib.rs", "/b/src/main.rs"]),
            ["/a/src/lib.rs", "/b/src/lib.rs", "src/main.rs"]
        );
    }

    #[test]
    fn terminals_that_keep_running_are_named_and_can_be_ended() {
        let asked = question(&Running {
            terminals_busy: true,
            terminals: vec!["zsh in shop (tab 1)".into()],
            terminal_ids: vec![PaneId::from_external("pane_1")],
            ..Running::default()
        })
        .expect("a question");
        assert_eq!(
            asked.text,
            "Terminals that keep running:\n• zsh in shop (tab 1)"
        );
        assert_eq!(asked.ends_terminals, [PaneId::from_external("pane_1")]);

        // The third button ends every one of them, so every one is named.
        let many = question(&Running {
            terminals: (0..20).map(|n| format!("build-{n}")).collect(),
            terminals_busy: true,
            ..Running::default()
        })
        .expect("a question");
        assert!((0..20).all(|n| many.text.contains(&format!("build-{n}"))));

        // One that could not be asked about is said, and not taken for none.
        let unread = question(&Running {
            terminals_unread: true,
            ..Running::default()
        })
        .expect("a question");
        assert!(unread.text.contains("there may be more"));
    }

    #[test]
    fn a_long_list_is_cut_and_says_how_many_it_left_out() {
        let ends = (0..11).map(|n| format!("job {n}")).collect();
        let text = question(&Running {
            ends,
            ..Running::default()
        })
        .unwrap()
        .text;
        assert!(text.contains("job 7") && !text.contains("job 8"));
        assert!(text.ends_with("and 3 more"), "{text}");
    }
}
