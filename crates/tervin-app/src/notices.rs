//! How a macOS notice goes out: its sound, the Dock, and quiet hours (#976).
//!
//! Every banner Tervin posts passes [`deliver`], so none can miss quiet hours. Whether an
//! event earns a banner at all is still `macos::notify`'s; Slack is `connect`'s, and nothing
//! here reads or changes it. What waits on the person is drawn in Tervin whatever is decided
//! here: this module holds back macOS's banner, sound and Dock and touches nothing else.

use std::sync::Arc;
use std::time::Duration;

use jiff::civil::Time;
use serde::{Deserialize, Serialize};
use tauri::{Emitter, Manager};
use tervin_core::PaneId;

use crate::macos::notify::{self, program, Notification, NotificationPrefs};
use crate::notice_sound;
use crate::past_notices::{self, Source};
use crate::state::AppState;

/// The kinds of notice, each with a sound switch of its own.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    Approval,
    Password,
    ThreadEnd,
    LongCommand,
    Program,
}

/// Which kinds make a sound; which sound is `notice_sound`'s. Every one is off until switched on.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Sounds {
    pub approval: bool,
    pub password: bool,
    pub thread_end: bool,
    pub long_command: bool,
    pub program: bool,
}

/// The part of the day in which macOS notices wait.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct QuietHours {
    pub on: bool,
    pub from: Time,
    pub to: Time,
}

impl Default for QuietHours {
    fn default() -> Self {
        Self {
            on: false,
            from: Time::constant(22, 0, 0, 0),
            to: Time::constant(7, 0, 0, 0),
        }
    }
}

impl QuietHours {
    /// Whether `now`, as the clock on the wall reads, is inside them. An end earlier than the
    /// start is on the next day; an end equal to the start is no time at all.
    pub fn hold(&self, now: Time) -> bool {
        self.on
            && if self.from <= self.to {
                self.from <= now && now < self.to
            } else {
                self.from <= now || now < self.to
            }
    }

    /// When a notice given at `now` may be shown, or `None` for at once.
    pub fn until(&self, now: Time) -> Option<Time> {
        self.hold(now).then_some(self.to)
    }
}

/// How one notice is given to macOS.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct How {
    pub sound: bool,
    pub bounce: bool,
    /// Wait until the clock next reads this.
    pub until: Option<Time>,
}

/// The whole rule, pure, because nothing a test binary posts can be observed.
///
/// A held notice arrives without its sound: several that waited all night come at one moment.
pub fn how(kind: Kind, prefs: &NotificationPrefs, now: Time) -> How {
    let until = prefs.quiet_hours.until(now);
    if until.is_some() {
        return How {
            until,
            ..How::default()
        };
    }
    How {
        sound: match kind {
            Kind::Approval => prefs.sounds.approval,
            Kind::Password => prefs.sounds.password,
            Kind::ThreadEnd => prefs.sounds.thread_end,
            Kind::LongCommand => prefs.sounds.long_command,
            Kind::Program => prefs.sounds.program,
        },
        bounce: prefs.dock_bounce,
        until: None,
    }
}

/// What the clock on the wall reads.
fn now() -> Time {
    // jiff keeps the zone it read for five minutes, and a traveller's quiet hours start before.
    jiff::tz::reset_system_time_zone_cache();
    jiff::ZonedDateTime::now().time()
}

/// Give what is already held the end that quiet hours have now: shown at once if they are over.
pub fn quiet_hours_changed(hours: &QuietHours) {
    notify::hold_until(hours.until(now()));
}

/// Give a notice that was decided on to macOS, unless what it is about is muted, and list it.
pub fn deliver(kind: Kind, prefs: &NotificationPrefs, notification: &Notification, about: &Source) {
    let mut notification = notification.clone();
    // Named here where whoever gives it did not, so one still held can be taken back by a mute.
    notification
        .id
        .get_or_insert_with(|| uuid::Uuid::new_v4().to_string());
    let app = crate::connect::window();
    let state = app.and_then(|app| app.try_state::<Arc<AppState>>());
    let listed = past_notices::note(state.as_ref().map(|s| &***s), kind, &notification, about);
    let Some(about) = listed else {
        return;
    };
    // Read at each notice, so a changed clock or time zone is followed.
    let mut how = how(kind, prefs, now());
    let chosen = state
        .filter(|_| how.sound)
        .map(|state| notice_sound::chosen(&state.store))
        .filter(|sound| !sound.is_macos_own());
    how.sound &= chosen.is_none();
    past_notices::held(&about, notification.id.as_ref(), how.until.is_some());
    let given = notify::post(&notification, how);
    if let (notify::Delivery::Handed, Some(app), Some(sound)) = (given, app, chosen) {
        notice_sound::ring(app, sound, move |state| {
            self::how(kind, &state.notification_prefs(), now()).sound
                && !past_notices::is_muted(state, &about)
        });
    }
    if !how.bounce {
        return;
    }
    let window = app.and_then(|app| app.get_webview_window(crate::window::MAIN_WINDOW));
    if let Some(window) = window {
        // Once, and macOS ignores it while Tervin is in front.
        let _ = window.request_user_attention(Some(tauri::UserAttentionType::Informational));
    }
}

/// How long a program must have been reading without an echo before anybody is told.
///
/// Some programs switch the echo off for a moment as they start, and a password manager
/// answers in one. A second is past both and short beside the time a person is away.
const ASKING_FOR: Duration = Duration::from_secs(1);

/// Tells the window in front that a pane in another one asks for a password.
const PASSWORD_ELSEWHERE_EVENT: &str = "pane://password-elsewhere";

/// The id of a pane's password banner: a click goes to the pane, as on a program's banner,
/// and a second question replaces the first.
pub fn password_id(pane: &PaneId) -> String {
    format!("{}{pane}/password", program::ID_PREFIX)
}

/// The banner for a command that reads a password in `pane`. Every word is Tervin's own except
/// the program's name: not the prompt, not an argument, not a title.
pub fn password_banner(
    pane: &PaneId,
    place: Option<&program::Place>,
    command: Option<&str>,
) -> Notification {
    let who = command
        .and_then(program_of)
        .map_or_else(|| "A command".to_string(), |name| format!("`{name}`"));
    let at = place.map_or_else(
        || "a pane".to_string(),
        |p| format!("tab {}, pane {}", p.tab, p.pane),
    );
    Notification {
        title: "A command asks for a password".to_string(),
        body: format!("{who} is waiting in {at}. Clicking this goes to that pane."),
        category: None,
        group: format!("{}{pane}", program::ID_PREFIX),
        id: Some(password_id(pane)),
    }
}

/// The program a command line runs, when it is one plain command and its name is a plain word.
///
/// `None` for a pipe, a list or anything quoted: `cd app && sudo make` is not `cd` asking, and
/// a line that has to be parsed to be named could put an argument, or a secret in an
/// assignment, on a banner.
fn program_of(command: &str) -> Option<&str> {
    if command
        .trim()
        .contains(|c: char| c.is_control() || "|&;<>()$`\\\"'#*?[]{}!".contains(c))
    {
        return None;
    }
    let word = command
        .split_whitespace()
        .find(|word| !is_assignment(word))?;
    let name = word.rsplit('/').next()?;
    // Longer than any program's name a person would know it by.
    let plain = (1..=32).contains(&name.len())
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "._+-".contains(c));
    plain.then_some(name)
}

/// Whether a shell reads `word` as an assignment before the program. `./login=v2` is a program.
fn is_assignment(word: &str) -> bool {
    word.split_once('=').is_some_and(|(name, _)| {
        !name.starts_with(|c: char| c.is_ascii_digit())
            && !name.is_empty()
            && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
    })
}

/// A pane began to read input it does not echo. Tell the person, if they are not here.
///
/// On a thread of its own: it waits, reads the database, and asks the main thread for focus.
pub fn password_asked(state: &Arc<AppState>, app: &tauri::AppHandle, pane: &PaneId) {
    let (state, app, pane) = (Arc::clone(state), app.clone(), pane.clone());
    let asked = state.secure_input_since(&pane);
    std::thread::spawn(move || {
        std::thread::sleep(ASKING_FOR);
        // This question, and not a later one in the same pane, which has a thread of its own.
        let answered = || asked.is_none() || state.secure_input_since(&pane) != asked;
        if answered() {
            return;
        }
        let prefs = state.notification_prefs();
        let windows = app.webview_windows();
        // In front, the pane's own window says it: the pane's strip, the tab's mark, the rail.
        // Another one is told, because macOS shows no banner of the app that is in front.
        let owner = crate::window::owner_of(&state, &pane);
        if let Some(label) = windows
            .iter()
            .find(|(_, window)| window.is_focused().unwrap_or(false))
            .map(|(label, _)| label)
        {
            if *label != owner {
                let said = "A command in another window asks for a password.";
                let _ = app.emit_to(label.as_str(), PASSWORD_ELSEWHERE_EVENT, said);
            }
            return;
        }
        let in_front =
            crate::window::in_front(windows.values().map(|window| window.is_focused().ok()));
        if !prefs.password || in_front {
            return;
        }
        let command = state.running_command(&pane);
        let place = state.pane_place(&pane);
        deliver(
            Kind::Password,
            &prefs,
            &password_banner(&pane, place.as_ref(), command.as_deref()),
            &Source::pane(&pane),
        );
        // Answered while it was on its way out, after the withdrawal that answer made.
        if answered() {
            notify::withdraw(&password_id(&pane));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(hour: i8, minute: i8) -> Time {
        Time::constant(hour, minute, 0, 0)
    }

    fn quiet(from: Time, to: Time) -> NotificationPrefs {
        NotificationPrefs {
            quiet_hours: QuietHours { on: true, from, to },
            dock_bounce: true,
            sounds: Sounds {
                approval: true,
                ..Sounds::default()
            },
            ..NotificationPrefs::default()
        }
    }

    #[test]
    fn quiet_hours_over_midnight_hold_both_sides_of_it() {
        let hours = quiet(at(22, 0), at(7, 0)).quiet_hours;
        for (now, held) in [
            (at(21, 59), false),
            (at(22, 0), true),
            (at(23, 59), true),
            (at(0, 0), true),
            (at(6, 59), true),
            (at(7, 0), false),
            (at(12, 0), false),
        ] {
            assert_eq!(hours.hold(now), held, "{now}");
        }
        let lunch = quiet(at(12, 0), at(13, 0)).quiet_hours;
        assert!(lunch.hold(at(12, 30)) && !lunch.hold(at(13, 0)) && !lunch.hold(at(0, 0)));
        assert!(!quiet(at(9, 0), at(9, 0)).quiet_hours.hold(at(9, 0)));
        assert!(!QuietHours { on: false, ..hours }.hold(at(23, 0)));
        // Changed while a notice is held: it follows the new end, or goes out at once.
        let later = QuietHours {
            to: at(9, 0),
            ..hours
        };
        assert_eq!(later.until(at(6, 30)), Some(at(9, 0)));
        assert_eq!(QuietHours { on: false, ..later }.until(at(6, 30)), None);
    }

    #[test]
    fn a_notice_in_quiet_hours_waits_for_their_end_without_sound_or_bounce() {
        let prefs = quiet(at(22, 0), at(7, 0));
        assert_eq!(
            how(Kind::Approval, &prefs, at(3, 0)),
            How {
                sound: false,
                bounce: false,
                until: Some(at(7, 0))
            }
        );
        // The clock was put forward past the end: the next notice goes out at once.
        assert_eq!(
            how(Kind::Approval, &prefs, at(8, 0)),
            How {
                sound: true,
                bounce: true,
                until: None
            }
        );
        // A sound is its own kind's, and no other's.
        assert!(!how(Kind::LongCommand, &prefs, at(8, 0)).sound);
    }

    #[test]
    fn a_fresh_profile_makes_no_sound_and_leaves_the_dock_alone() {
        for kind in [
            Kind::Approval,
            Kind::Password,
            Kind::ThreadEnd,
            Kind::LongCommand,
            Kind::Program,
        ] {
            assert_eq!(
                how(kind, &NotificationPrefs::default(), at(3, 0)),
                How::default()
            );
        }
    }

    #[test]
    fn a_password_banner_carries_the_programs_name_and_nothing_typed() {
        let pane = PaneId::from("pane-1");
        let place: program::Place =
            serde_json::from_value(serde_json::json!({ "paneId": "pane-1", "tab": 2, "pane": 1 }))
                .unwrap();
        let body = |command| password_banner(&pane, Some(&place), command).body;
        assert_eq!(
            body(Some("/usr/bin/sudo -u admin make install")),
            "`sudo` is waiting in tab 2, pane 1. Clicking this goes to that pane."
        );
        assert!(body(Some("PGPASSWORD=hunter2 psql")).starts_with("`psql` "));
        for unnamed in [
            None,
            Some("cd app && sudo make"),
            Some("TOKEN='a b' login"),
            Some("TOKEN=secret"),
            Some("echo hunter2 | sudo -S true"),
            // A program's own name can hold a `=`; what follows it is still an argument.
            Some("./login=v2 hunter2"),
        ] {
            let said = body(unnamed);
            assert!(said.starts_with("A command is waiting"), "{said}");
            assert!(!said.contains("secret") && !said.contains("hunter2"));
        }
        // A click finds the pane the way a program's banner does.
        assert_eq!(
            program::pane_from_notification_id(&password_id(&pane)),
            Some("pane-1")
        );
    }
}
