//! Following the system light/dark setting, from the side that reaches programs.
//!
//! The UI half of this feature — observe the OS, pick the light or the dark theme, tell
//! the host — is asserted in `ui/src/lib/store.themesync.test.ts`. What that cannot
//! reach is the last step, which is the one a running program actually experiences: a
//! `CSI ? 997` report arriving on its input while it sits at a prompt.
//!
//! So these drive the real thing all the way down. A real PTY, a real `/bin/sh`, the
//! real `answer_color_scheme` on the sink — the same function `pty_spawn` puts there —
//! and the real body of the `color_scheme_set` command. The child puts its terminal in
//! raw mode with echo off before it subscribes, so anything that comes back out of the
//! PTY was written by `cat` reading its own input rather than by the line discipline
//! echoing ours: the report is observed where the program observes it.
//!
//! The claim in one line: **when the theme changes because the system did, a program
//! that asked to be told is told, and one that did not is left alone.**
//!
//! What is *not* asserted here, said plainly rather than implied: nothing in this file
//! toggles macOS's appearance. `window.theme()` and `tauri://theme-changed` need a real
//! window and a real system setting, and neither exists in a `cargo test` process.
//! Nobody has toggled it by hand. The last test below is what keeps the one
//! configuration change it depends on from being undone by accident.

mod throwaway_home;

use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};
use terminal_core::{PtyConfig, PtyEvent};
use tervin_app::state::AppState;
use tervin_core::PaneId;

/// How long to wait for something that should already have happened.
///
/// A PTY round trip is sub-millisecond; the wait here is dominated by starting `/bin/sh`
/// and `stty`. Seconds rather than milliseconds because a loaded CI machine forking two
/// processes is slow in a way that has nothing to do with the claim, and this is a
/// deadline that fails with a sentence rather than a duration anyone should tune.
const PATIENCE: Duration = Duration::from_secs(5);

/// One test at a time.
///
/// `HOME` is process-wide, and it is what points `tervin_core::paths` at a temporary
/// config directory instead of the developer's own — without which building `AppState`
/// would open the real workspace database. Same reason, same shape, as
/// `config_reload.rs`.
fn one_at_a_time() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    // A poisoned lock only means an earlier test panicked while holding it. The next
    // test sets `HOME` itself before touching anything, so there is no state to have
    // been corrupted.
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

/// A pane with a real shell in it, and everything the terminal has said since it opened.
struct Pane {
    /// Held for the test's lifetime: dropping it removes the temporary config directory.
    _home: crate::throwaway_home::ThrowawayHome,
    state: Arc<AppState>,
    pane_id: PaneId,
    /// Every byte the PTY has produced, in order.
    output: Arc<Mutex<Vec<u8>>>,
}

impl Pane {
    /// Open a pane running `script` under `/bin/sh`, wired the way `pty_spawn` wires one.
    fn open(script: &str) -> Self {
        let home = crate::throwaway_home::ThrowawayHome::new();
        std::env::set_var("HOME", home.path());

        let state = AppState::new().expect("could not build application state");
        let pane_id = PaneId::new();
        let output = Arc::new(Mutex::new(Vec::new()));

        let sink_state = Arc::clone(&state);
        let sink_output = Arc::clone(&output);
        let sink = Arc::new(move |event: PtyEvent| {
            if let PtyEvent::Chunk(chunk) = event {
                sink_output
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .extend_from_slice(&chunk.bytes);
                // The shipping call, not a copy of it: this is the line `pty_spawn`
                // puts on its own sink, and it is what records the subscription and
                // answers a query.
                tervin_app::commands::answer_color_scheme(&sink_state, &chunk);
            }
        });

        let config = PtyConfig::command(
            pane_id.clone(),
            "/bin/sh",
            vec!["-c".to_string(), script.to_string()],
            Some(home.path().display().to_string()),
        );
        state
            .terminals
            .spawn(config, sink)
            .expect("could not open a pty");

        Self {
            _home: home,
            state,
            pane_id,
            output,
        }
    }

    /// Whether this pane is on the colour-scheme subscription list.
    fn subscribed(&self) -> bool {
        self.state
            .color_scheme
            .lock()
            .subscribers
            .contains(&self.pane_id)
    }

    /// Wait until the program has enabled mode 2031, or say it never did.
    fn wait_for_subscription(&self) {
        let deadline = Instant::now() + PATIENCE;
        while Instant::now() < deadline {
            if self.subscribed() {
                return;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        panic!("the program never enabled mode 2031 within {PATIENCE:?}");
    }

    fn seen(&self, needle: &[u8]) -> bool {
        self.output
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .windows(needle.len())
            .any(|w| w == needle)
    }

    /// Wait for `needle` to come back out of the PTY, or say it did not.
    fn wait_for(&self, needle: &[u8], what: &str) {
        let deadline = Instant::now() + PATIENCE;
        while Instant::now() < deadline {
            if self.seen(needle) {
                return;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        panic!(
            "{what} never reached the program within {PATIENCE:?}; the pane produced {:?}",
            String::from_utf8_lossy(&self.output.lock().unwrap_or_else(|e| e.into_inner()))
        );
    }

    /// Give anything that was going to arrive time to arrive.
    ///
    /// Only used to hold up a negative claim. Asserting "nothing was written" the
    /// instant after asking for a write would pass against a report that was merely
    /// still in flight.
    fn settle(&self) {
        std::thread::sleep(Duration::from_millis(250));
    }
}

impl Drop for Pane {
    fn drop(&mut self) {
        // `cat` in raw mode ignores every key, so the child has to be killed rather
        // than asked to leave. Without this the pump thread outlives the test and the
        // temporary home is removed from under a live shell.
        let _ = self.state.terminals.close(&self.pane_id);
    }
}

/// A shell that subscribes to colour-scheme changes and then echoes whatever it is sent.
///
/// `stty raw -echo` comes *first*, deliberately. It means the subscription arriving is
/// proof that raw mode is already in force, which removes the race that would otherwise
/// decide whether the report comes back verbatim or as `^[` from the line discipline —
/// and echo being off is what makes the bytes that do come back evidence that `cat`
/// received them, rather than evidence that the kernel saw them.
const SUBSCRIBE_AND_ECHO: &str = "stty raw -echo 2>/dev/null; printf '\\033[?2031h'; cat";

/// The same, without the subscription.
const ECHO_ONLY: &str = "stty raw -echo 2>/dev/null; printf 'ready\\n'; cat";

/// `CSI ? 997 ; 2 n` — the reply that says the background is now light.
const LIGHT_REPORT: &[u8] = b"\x1b[?997;2n";

#[test]
fn a_theme_that_followed_the_system_reaches_a_program_that_asked_for_it() {
    let _guard = one_at_a_time();
    let pane = Pane::open(SUBSCRIBE_AND_ECHO);
    pane.wait_for_subscription();

    // What the store does on an observed system change to light: one call, one
    // argument, through the body of the `color_scheme_set` command.
    let told = tervin_app::commands::set_color_scheme(&pane.state, false);

    assert_eq!(
        told, 1,
        "the one subscribed pane should have been written to"
    );
    // The assertion that matters. Not "the function returned 1" — the bytes came back
    // out of `cat`, so a program sitting at its input received them.
    pane.wait_for(LIGHT_REPORT, "the light-scheme report");
}

#[test]
fn a_pane_with_a_palette_of_its_own_is_told_about_that_one_and_not_the_window_s() {
    let _guard = one_at_a_time();
    let pane = Pane::open(SUBSCRIBE_AND_ECHO);
    pane.wait_for_subscription();
    let own = |scheme| {
        let panes = std::collections::HashMap::from([(pane.pane_id.clone(), scheme)]);
        tervin_app::commands::change_color_schemes(&pane.state, |schemes| {
            schemes.own.insert("main".into(), panes);
        })
    };
    // The window stays dark, and this pane is drawn on a light background.
    assert_eq!(own(terminal_core::ColorScheme::Light), 1);
    pane.wait_for(LIGHT_REPORT, "the light-scheme report");
    assert_eq!(own(terminal_core::ColorScheme::Light), 0);
    // The window follows, and nothing moved for this pane.
    let told = tervin_app::commands::set_color_scheme(&pane.state, false);
    assert_eq!(told, 0);
}

#[test]
fn a_program_that_never_subscribed_is_not_written_to_when_the_system_changes() {
    let _guard = one_at_a_time();
    let pane = Pane::open(ECHO_ONLY);
    // The shell has run and its output has been through the sink, so a subscription
    // would have been recorded by now if this pane were going to make one.
    pane.wait_for(b"ready", "the shell's own output");
    assert!(
        !pane.subscribed(),
        "a pane that asked for nothing subscribed"
    );

    let told = tervin_app::commands::set_color_scheme(&pane.state, false);

    assert_eq!(told, 0, "a pane that never asked was written to");
    pane.settle();
    assert!(
        !pane.seen(LIGHT_REPORT),
        "an unsolicited report reached a program: it would appear as stray characters \
         on the command line"
    );
}

#[test]
fn the_same_scheme_reported_twice_is_sent_once() {
    let _guard = one_at_a_time();
    let pane = Pane::open(SUBSCRIBE_AND_ECHO);
    pane.wait_for_subscription();

    assert_eq!(
        tervin_app::commands::set_color_scheme(&pane.state, false),
        1
    );
    // The case a sync toggle makes ordinary: the OS is observed on every window focus
    // change, and most observations say what the last one said. A program redraws on
    // this report, so a second one is a visible flicker for no reason.
    assert_eq!(
        tervin_app::commands::set_color_scheme(&pane.state, false),
        0
    );
}

#[test]
fn a_program_asking_the_terminal_which_way_round_it_is_gets_an_answer() {
    let _guard = one_at_a_time();
    // Subscribe, settle the scheme to light, then ask. The query is answered from the
    // scheme the UI last reported rather than from the default, which is what makes
    // "Tervin follows the system" true for a program that starts *after* the switch.
    let pane = Pane::open(SUBSCRIBE_AND_ECHO);
    pane.wait_for_subscription();
    tervin_app::commands::set_color_scheme(&pane.state, false);
    pane.wait_for(LIGHT_REPORT, "the light-scheme report");

    pane.state
        .terminals
        .write(&pane.pane_id, b"\x1b[?996n")
        .expect("could not put the query to the program");

    // Two now: the change report, and the answer to the question. `cat` echoes both, so
    // finding two is finding that the query was answered rather than only the first.
    let deadline = Instant::now() + PATIENCE;
    let count = loop {
        let seen = pane
            .output
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .windows(LIGHT_REPORT.len())
            .filter(|w| *w == LIGHT_REPORT)
            .count();
        if seen >= 2 || Instant::now() >= deadline {
            break seen;
        }
        std::thread::sleep(Duration::from_millis(10));
    };
    assert!(
        count >= 2,
        "the `CSI ? 996 n` query went unanswered: {count} report(s) came back"
    );
}

#[test]
fn the_main_window_does_not_pin_its_theme() {
    // The configuration change this whole feature rests on, asserted rather than
    // remembered. `"theme": "Dark"` on a window forces its appearance — on macOS it
    // sets `NSApp`'s — so `window.theme()` answers Dark whatever the system is set to
    // and `tauri://theme-changed` never fires. With the pin in place the sync toggle
    // would be a control that does nothing, which is the failure this repository calls
    // out by name.
    //
    // Read from the same file `tauri-build` reads, so this is a claim about the shipped
    // binary rather than about an intention recorded elsewhere.
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tauri.conf.json");
    let text = std::fs::read_to_string(&path)
        .unwrap_or_else(|e| panic!("{} could not be read: {e}", path.display()));
    let config: serde_json::Value = serde_json::from_str(&text)
        .unwrap_or_else(|e| panic!("{} is not JSON: {e}", path.display()));

    let windows = config["app"]["windows"]
        .as_array()
        .unwrap_or_else(|| panic!("{} declares no windows", path.display()));
    assert!(
        !windows.is_empty(),
        "the window scan is broken: {} lists none",
        path.display()
    );
    for window in windows {
        assert!(
            window.get("theme").is_none(),
            "window {:?} pins `theme`, which forces the appearance and stops the OS \
             setting from ever being observed",
            window.get("label")
        );
    }
}
