//! The global hotkeys: two named slots, each one chord held by the operating system.
//! [`Slot::Summon`] brings the workspace forward or puts it away; [`Slot::Quick`] drops
//! the quick terminal down from the top of the screen or puts it away (`crate::quick`).
//!
//! Unset by default, and that is a decision rather than an omission. A hotkey chosen
//! for the user on first run takes the chord from whichever application already had
//! it, without asking and without saying so — which is the same failure as claiming a
//! capability, pointed at somebody else's software.
//!
//! **Registration lives here and not in the webview.** `tauri-plugin-global-shortcut`
//! ships commands of its own — `register`, `unregister`, `unregister_all` — and calling
//! them from JavaScript would mean granting `global-shortcut:allow-register` to the web
//! content. That grant is the power to take any chord on the machine *and* to choose
//! what pressing it does. None of it is granted: the plugin's commands appear in no
//! capability file, the chord is registered by [`apply`], and the only thing a press can
//! reach is [`toggle_for`] and the window it decides about. The webview never gets a
//! window handle out of this either, which is why `capabilities/default.json` still
//! grants nothing that could show or hide one.
//!
//! **"Registered" means the operating system accepted it, and nothing beyond that.**
//! [`HotkeyStatus::registered`] is set from the return of the registration call, never
//! from the fact that a chord is stored — a chord the OS refused stays visible in
//! Settings with the refusal beside it, rather than sitting there looking live. What
//! acceptance does *not* prove is that the chord will arrive: a combination the window
//! server keeps for itself can be accepted here and then swallowed before any
//! application sees it, and nothing on this side of the boundary can observe that. So
//! the copy says "registered with the system", never "working", and nobody has
//! pressed one to find out.

use crate::state::AppState;
use parking_lot::Mutex;
use serde::Serialize;
use std::sync::Arc;
use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

/// Where the chosen chord is stored, as an accelerator string.
///
/// The accelerator rather than the `mod+shift+t` chord the keymap uses, because this is
/// the string that gets registered: storing the chord would put the translation on the
/// UI side of a value the host has to parse, and a stored setting that only one of the
/// two can read is a setting that can disagree with itself. `ui/src/lib/keymap.ts`
/// translates in both directions — `toAccelerator` on the way in, `chordFromAccelerator`
/// to draw it — and `tests/global_hotkey.rs` parses everything that table can produce
/// with the parser used here.
pub const HOTKEY_KEY: &str = "hotkey.summon";

/// Where the quick terminal's chord is stored, in the same form as [`HOTKEY_KEY`].
pub const QUICK_HOTKEY_KEY: &str = "hotkey.quick";

/// Which of the two chords a request is about.
///
/// A slot is a stored setting, a registration, and the one thing a press can do. Two
/// slots and not a list: each does something different, and a third would need a third
/// thing for it to do.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Slot {
    Summon,
    Quick,
}

impl Slot {
    pub const ALL: [Slot; 2] = [Slot::Summon, Slot::Quick];

    /// The settings row this slot's chord is stored under.
    pub fn key(self) -> &'static str {
        match self {
            Slot::Summon => HOTKEY_KEY,
            Slot::Quick => QUICK_HOTKEY_KEY,
        }
    }

    /// What the chord does, as the sentences about it name it.
    pub fn purpose(self) -> &'static str {
        match self {
            Slot::Summon => "the global hotkey",
            Slot::Quick => "the quick terminal's hotkey",
        }
    }

    fn other(self) -> Slot {
        match self {
            Slot::Summon => Slot::Quick,
            Slot::Quick => Slot::Summon,
        }
    }

    fn held(self, state: &AppState) -> &Hotkey {
        match self {
            Slot::Summon => &state.hotkey,
            Slot::Quick => &state.quick_hotkey,
        }
    }

    fn pressed(self, app: &AppHandle) {
        #[cfg(target_os = "macos")]
        if crate::sleepy_mode::dismiss_for_global_hotkey() {
            return;
        }
        match self {
            Slot::Summon => summon_or_hide(app),
            Slot::Quick => crate::quick::toggle(app),
        }
    }
}

/// Refuse a chord the other slot already has.
///
/// The operating system would refuse it as well, with a message about a registration
/// that already exists, which is true and does not say that the one holding it is
/// Tervin. Compared as parsed shortcuts, because two accelerator strings can name one
/// chord. A stored chord the system refused still counts: it is a choice the user made
/// for the other slot, and taking it here would make that one unrecoverable.
pub fn clash(
    shortcut: Shortcut,
    other: Slot,
    other_accelerator: Option<&str>,
) -> Result<(), String> {
    match other_accelerator.map(to_shortcut) {
        Some(Ok(held)) if held == shortcut => Err(format!(
            "{} is already {}. One chord cannot do two things; clear it there first.",
            other_accelerator.unwrap_or_default(),
            other.purpose()
        )),
        _ => Ok(()),
    }
}

/// The window the hotkey summons: `app.windows[0].label` in `tauri.conf.json`.
///
/// Re-exported from `window.rs` rather than spelled again here. The two used to be
/// separate literals, which was harmless while looking a window up by name was all
/// anybody did with it — and stopped being harmless when a close request started
/// deciding what to do about that same window. Two spellings of "main" would be a
/// handler that hides one window and a summon that goes looking for another.
use crate::window::MAIN_WINDOW;

/// What Settings shows about one slot's chord.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct HotkeyStatus {
    /// The chord the user chose. `None` is the default and means no chord is wanted.
    pub accelerator: Option<String>,
    /// True only once the operating system took the registration.
    pub registered: bool,
    /// Why it is not registered, when there is a chord and it is not.
    pub problem: Option<String>,
}

/// The chord in force, and what the operating system said about it.
///
/// One per [`Slot`]. `registered` holds the [`Shortcut`] itself
/// rather than only a flag, because releasing a registration needs the value that was
/// registered and re-parsing the string to get it back would be a second chance to
/// disagree with what the OS is actually holding.
#[derive(Default)]
pub struct Hotkey {
    inner: Mutex<Inner>,
}

#[derive(Default)]
struct Inner {
    /// The user's choice, whether or not the OS would have it.
    accelerator: Option<String>,
    /// What the OS is holding right now.
    registered: Option<Shortcut>,
    problem: Option<String>,
}

impl Hotkey {
    /// The chord in force, and what the OS said about it.
    pub fn status(&self) -> HotkeyStatus {
        let inner = self.inner.lock();
        HotkeyStatus {
            accelerator: inner.accelerator.clone(),
            registered: inner.registered.is_some(),
            problem: inner.problem.clone(),
        }
    }

    /// What the OS is holding, so a caller can compare or release it.
    pub fn registered(&self) -> Option<Shortcut> {
        self.inner.lock().registered
    }

    /// Note that the OS took `shortcut`, and hand back the one it replaces.
    ///
    /// Returned rather than released here: this type knows what was registered and
    /// nothing about how to unregister it, and a lock held across a call into the
    /// window server is a lock held across the main thread's queue.
    pub fn took(&self, accelerator: &str, shortcut: Shortcut) -> Option<Shortcut> {
        let mut inner = self.inner.lock();
        let replaced = inner.registered.replace(shortcut);
        inner.accelerator = Some(accelerator.to_string());
        inner.problem = None;
        // The chord that was there is only worth releasing if it is a different one:
        // handing back the shortcut just registered would release it immediately.
        replaced.filter(|old| *old != shortcut)
    }

    /// Note that no chord is wanted, and hand back what was registered.
    pub fn cleared(&self) -> Option<Shortcut> {
        let mut inner = self.inner.lock();
        inner.accelerator = None;
        inner.problem = None;
        inner.registered.take()
    }

    /// Record a chord the operating system would not take.
    ///
    /// Only when nothing is registered, and that is the whole subtlety of this type.
    /// The status describes the chord *in force*: a request that was refused did not
    /// become the chord in force, so it must not overwrite one that did — the refusal
    /// travels back to the caller instead, and Settings shows it beside the chord that
    /// still answers. With nothing in force there is nothing to describe but the
    /// refusal, and dropping it would leave a stored setting looking unset.
    pub fn refused(&self, accelerator: &str, problem: impl Into<String>) {
        let mut inner = self.inner.lock();
        if inner.registered.is_some() {
            return;
        }
        inner.accelerator = Some(accelerator.to_string());
        inner.problem = Some(problem.into());
    }
}

/// The chord a stored value asks for, or `None` for a profile that has never set one.
///
/// An empty string reads as unset because the settings table has `kv_set` and no delete,
/// so "no hotkey" is written as an empty value — the same shape `resetAllKeybindings`
/// uses for the same reason. Whitespace goes the same way: a hand-edited row that holds
/// only spaces is not a chord, and treating it as one would report a parse failure about
/// a value nobody chose.
pub fn chosen(stored: Option<String>) -> Option<String> {
    let value = stored?;
    let trimmed = value.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

/// Parse an accelerator with the parser that will register it.
///
/// The plugin's own `FromStr`, so what is accepted here is exactly what the OS layer
/// accepts — a check written separately would be a second opinion, and the one that
/// matters is the parser's.
pub fn to_shortcut(accelerator: &str) -> Result<Shortcut, String> {
    accelerator
        .parse::<Shortcut>()
        .map_err(|e| format!("{accelerator} is not a chord this system can register: {e}"))
}

/// What pressing the hotkey should do to the window.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Toggle {
    /// Put Tervin away.
    Hide,
    /// Bring it forward, whether it was hidden, minimised, or merely behind something.
    Summon,
}

/// Hide only when Tervin is the thing you are already looking at.
///
/// The distinction that matters is `focused`, not `visible`. A visible window behind
/// another application is the ordinary case for a summon hotkey — the whole reason to
/// press it is that you are somewhere else — and a rule written on visibility alone
/// would hide the window you were asking for, leaving a second press to bring it back.
pub fn toggle_for(visible: bool, focused: bool) -> Toggle {
    if visible && focused {
        Toggle::Hide
    } else {
        Toggle::Summon
    }
}

/// Whether a shortcut event is the one that acts.
///
/// A press and a release both arrive for one keystroke. Acting on both would hide the
/// window and show it again inside a single press, which reads as a hotkey that does
/// nothing at all — the failure is invisible rather than loud, which is why it is worth
/// a named function instead of a condition inside the closure.
pub fn press_toggles(state: ShortcutState) -> bool {
    state == ShortcutState::Pressed
}

/// Bring the window forward or put it away.
fn summon_or_hide(app: &AppHandle) {
    // No window is not an error: the hotkey outlives a closed window on macOS, where
    // the application keeps running with none open, and there is simply nothing to
    // toggle until one exists.
    let Some(window) = app.get_webview_window(MAIN_WINDOW) else {
        return;
    };

    // A runtime that cannot answer is treated as "not in front of you", so an
    // unanswerable state summons rather than hides. Being unable to raise a window you
    // asked for is the worse of the two failures: it looks like the hotkey is dead.
    let visible = window.is_visible().unwrap_or(false);
    let focused = window.is_focused().unwrap_or(false);

    match toggle_for(visible, focused) {
        Toggle::Hide => {
            if let Err(e) = window.hide() {
                tracing::warn!("could not hide the window for the global hotkey: {e}");
            }
        }
        Toggle::Summon => summon(app),
    }
}

/// Put the window in front of the user.
///
/// Shared with the notification banner's "Open thread", which is the same request from
/// a different keystroke: show me this in Tervin. The three calls are one unit and
/// their order is what makes them work, which is why the two callers share them rather
/// than each writing out the sequence.
pub fn summon(app: &AppHandle) {
    summon_window(app, MAIN_WINDOW);
}

/// [`summon`] for one workspace window by label: the one holding a pane a banner names (#330).
pub fn summon_window(app: &AppHandle, label: &str) {
    // No window is not an error: on macOS the application keeps running with none open,
    // and there is nothing to raise until one exists.
    let Some(window) = app.get_webview_window(label) else {
        return;
    };
    // Unminimise first: `show` on a minimised window puts it back in the dock's shelf
    // rather than on screen, so the order is what makes the second press of a hotkey
    // used to minimise actually return the window.
    let _ = window.unminimize();
    if let Err(e) = window.show() {
        tracing::warn!("could not show the Tervin window: {e}");
    }
    // Separate from `show`, and both are needed: showing a hidden window does not make
    // Tervin the active application, so without this the window appears and the
    // keystrokes keep going to whatever had focus.
    if let Err(e) = window.set_focus() {
        tracing::warn!("could not focus the Tervin window: {e}");
    }
}

/// Make `accelerator` the chord in force, or take the hotkey away with `None`.
///
/// The order is deliberate: the new chord is registered *before* the old one is
/// released, so a refusal leaves the hotkey that was working still working. The reverse
/// order has a window in which the user has neither, and the failure that opens it — the
/// chord being owned by something else — is the likely one rather than the exotic one.
///
/// Returns the status to report. An `Err` is a refusal by the OS or by its parser, and
/// it is recorded on the way past so Settings can show the chord with the reason beside
/// it rather than showing a chord that does nothing.
pub fn apply(
    app: &AppHandle,
    state: &Arc<AppState>,
    slot: Slot,
    accelerator: Option<&str>,
) -> Result<HotkeyStatus, String> {
    let hotkey = slot.held(state);
    let Some(accelerator) = accelerator else {
        if let Some(old) = hotkey.registered() {
            app.global_shortcut()
                .unregister(old)
                .map_err(|e| format!("the system would not release the hotkey: {e}"))?;
        }
        hotkey.cleared();
        return Ok(hotkey.status());
    };

    let shortcut = to_shortcut(accelerator)
        .and_then(|shortcut| {
            let other = slot.other();
            clash(
                shortcut,
                other,
                other.held(state).status().accelerator.as_deref(),
            )
            .map(|()| shortcut)
        })
        .inspect_err(|problem| {
            hotkey.refused(accelerator, problem.clone());
        })?;

    // Registering a chord that is already registered fails on macOS, so the no-op case
    // is answered here rather than by the OS. `took` still runs: two accelerator strings
    // can name one chord, and the one to keep is the one the user just chose.
    if hotkey.registered() == Some(shortcut) {
        hotkey.took(accelerator, shortcut);
        return Ok(hotkey.status());
    }

    app.global_shortcut()
        .on_shortcut(shortcut, move |app, _shortcut, event| {
            if press_toggles(event.state) {
                slot.pressed(app);
            }
        })
        .map_err(|e| {
            let problem = format!("the system would not give Tervin this chord: {e}");
            hotkey.refused(accelerator, problem.clone());
            problem
        })?;

    if let Some(old) = hotkey.took(accelerator, shortcut) {
        // Logged rather than returned: the new chord is registered and the setting is
        // the user's, so failing the call would report a failure of something that
        // worked. What it costs is a stale registration that toggles the same window.
        if let Err(e) = app.global_shortcut().unregister(old) {
            tracing::warn!("could not release the previous global hotkey: {e}");
        }
    }

    Ok(hotkey.status())
}

/// Register the stored chords at startup, before the window has painted.
///
/// Nothing happens for a profile that has never set one, which is every fresh profile.
/// A failure is a notice rather than a startup error: a chord that another application
/// has taken is worth one sentence, not a window that will not open.
pub fn restore(app: &AppHandle, state: &Arc<AppState>) {
    for slot in Slot::ALL {
        let stored = match state.store.kv_get(slot.key()) {
            Ok(stored) => stored,
            Err(e) => {
                state.notice(format!(
                    "Could not read the setting for {}: {e}",
                    slot.purpose()
                ));
                continue;
            }
        };

        let Some(accelerator) = chosen(stored) else {
            continue;
        };

        if let Err(problem) = apply(app, state, slot, Some(&accelerator)) {
            state.notice(format!(
                "{} {accelerator} is not registered: {problem} \
                 Settings → Keyboard shows it and can change it.",
                capitalised(slot.purpose())
            ));
        }
    }
}

fn capitalised(text: &str) -> String {
    let mut chars = text.chars();
    chars
        .next()
        .map(|first| first.to_uppercase().chain(chars).collect())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn shortcut(accelerator: &str) -> Shortcut {
        match to_shortcut(accelerator) {
            Ok(shortcut) => shortcut,
            Err(e) => panic!("{e}"),
        }
    }

    #[test]
    fn a_fresh_profile_has_no_hotkey() {
        assert_eq!(chosen(None), None);
        // What "unset" is written as, since the settings table has no delete.
        assert_eq!(chosen(Some(String::new())), None);
        assert_eq!(chosen(Some("   ".to_string())), None);
        assert_eq!(
            chosen(Some(" CommandOrControl+Alt+Space ".to_string())),
            Some("CommandOrControl+Alt+Space".to_string())
        );
    }

    #[test]
    fn nothing_is_registered_until_the_system_has_taken_it() {
        let hotkey = Hotkey::default();
        assert_eq!(hotkey.status(), HotkeyStatus::default());

        hotkey.refused("CommandOrControl+Alt+Space", "the system would not have it");
        let status = hotkey.status();
        // The stored chord is still shown — losing it would erase a setting over a
        // refusal — but nothing claims it is in force.
        assert_eq!(
            status.accelerator.as_deref(),
            Some("CommandOrControl+Alt+Space")
        );
        assert!(!status.registered);
        assert_eq!(
            status.problem.as_deref(),
            Some("the system would not have it")
        );
    }

    #[test]
    fn a_new_chord_hands_back_the_one_it_replaces() {
        let hotkey = Hotkey::default();
        let first = shortcut("CommandOrControl+Alt+Space");
        let second = shortcut("CommandOrControl+Shift+KeyT");

        assert_eq!(hotkey.took("CommandOrControl+Alt+Space", first), None);
        // The one to release is the old chord: left registered, it would keep toggling
        // the window long after the user changed it.
        assert_eq!(
            hotkey.took("CommandOrControl+Shift+KeyT", second),
            Some(first)
        );

        let status = hotkey.status();
        assert_eq!(
            status.accelerator.as_deref(),
            Some("CommandOrControl+Shift+KeyT")
        );
        assert!(status.registered);
        assert_eq!(status.problem, None);
    }

    #[test]
    fn re_registering_the_same_chord_releases_nothing() {
        let hotkey = Hotkey::default();
        let chord = shortcut("CommandOrControl+Alt+Space");
        hotkey.took("CommandOrControl+Alt+Space", chord);
        // Two spellings of one chord. Handing the shortcut back here would unregister
        // the registration that was just made, leaving the setting live and the OS
        // holding nothing.
        assert_eq!(hotkey.took("CmdOrCtrl+Alt+Space", chord), None);
        assert!(hotkey.status().registered);
        assert_eq!(
            hotkey.status().accelerator.as_deref(),
            Some("CmdOrCtrl+Alt+Space")
        );
    }

    #[test]
    fn clearing_the_hotkey_hands_back_what_was_registered() {
        let hotkey = Hotkey::default();
        let chord = shortcut("CommandOrControl+Alt+Space");
        hotkey.took("CommandOrControl+Alt+Space", chord);

        assert_eq!(hotkey.cleared(), Some(chord));
        assert_eq!(hotkey.status(), HotkeyStatus::default());
        // Clearing twice must not ask the OS to release the same chord again.
        assert_eq!(hotkey.cleared(), None);
    }

    #[test]
    fn a_refusal_does_not_disturb_the_hotkey_that_works() {
        let hotkey = Hotkey::default();
        let chord = shortcut("CommandOrControl+Alt+Space");
        hotkey.took("CommandOrControl+Alt+Space", chord);

        hotkey.refused(
            "CommandOrControl+Shift+KeyT",
            "the system would not have it",
        );

        // Still the chord that answers, still described as registered, and no problem
        // attached to it: the refusal is about a chord that never came into force, and
        // it reaches the user as the answer to the request they just made.
        assert_eq!(hotkey.registered(), Some(chord));
        let status = hotkey.status();
        assert_eq!(
            status.accelerator.as_deref(),
            Some("CommandOrControl+Alt+Space")
        );
        assert!(status.registered);
        assert_eq!(status.problem, None);
    }

    #[test]
    fn the_hotkey_raises_a_window_that_is_behind_another_application() {
        // The case the rule exists for: visible, not focused, so pressing the chord
        // brings Tervin forward rather than hiding a window you were not looking at.
        assert_eq!(toggle_for(true, false), Toggle::Summon);
        assert_eq!(toggle_for(false, false), Toggle::Summon);
        // Minimised windows answer `focused: false`, so they take the same path.
        assert_eq!(toggle_for(false, true), Toggle::Summon);
        assert_eq!(toggle_for(true, true), Toggle::Hide);
    }

    #[test]
    fn releasing_the_hotkey_does_not_toggle_the_window_a_second_time() {
        assert!(press_toggles(ShortcutState::Pressed));
        // One keystroke delivers both. Acting on the release as well would hide and
        // show the window inside a single press, and look like nothing happened.
        assert!(!press_toggles(ShortcutState::Released));
    }

    #[test]
    fn the_two_slots_refuse_the_same_chord() {
        let chord = shortcut("CommandOrControl+Alt+Space");
        // Another spelling of the chord the summon slot holds: still the same chord.
        let refused = clash(chord, Slot::Summon, Some("CmdOrCtrl+Alt+Space")).unwrap_err();
        assert!(
            refused.contains("already the global hotkey"),
            "the refusal does not say which chord holds it: {refused}"
        );
        assert_eq!(clash(chord, Slot::Quick, None), Ok(()));
        assert_eq!(
            clash(chord, Slot::Quick, Some("CommandOrControl+Shift+KeyT")),
            Ok(())
        );
    }

    #[test]
    fn each_slot_is_stored_under_its_own_row_and_the_quick_one_is_unset_by_default() {
        assert_eq!(Slot::Summon.key(), "hotkey.summon");
        assert_eq!(Slot::Quick.key(), "hotkey.quick");
        assert_eq!(Hotkey::default().status(), HotkeyStatus::default());
    }

    #[test]
    fn an_unparseable_accelerator_is_refused_by_name() {
        let problem = to_shortcut("CommandOrControl+Nonsense").unwrap_err();
        assert!(
            problem.contains("CommandOrControl+Nonsense"),
            "the refusal does not name the chord: {problem}"
        );
    }
}
