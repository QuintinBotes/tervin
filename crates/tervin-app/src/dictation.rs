//! Dictation on this Mac (#1037): speech becomes text here, and the text waits.
//!
//! The recogniser is Apple's Speech framework with on-device recognition required. Apple honours
//! that flag only for a language whose `supportsOnDeviceRecognition` is true, and sends the sound to
//! its servers for any other, so such a language is refused before the microphone opens.
//!
//! **Tervin's own Dictation and not the system's.** What macOS starts from the Edit menu tells an
//! application neither whether the microphone is on nor where the sound goes, and cannot be closed
//! at a password question.
//!
//! The words are in memory and in one event to the window that asked. Nothing here writes them to a
//! log, a file or a store, and an error never holds them.

use std::sync::Arc;
use std::time::{Duration, Instant};

use parking_lot::Mutex;
use serde::Serialize;
use tauri::{Emitter, State};
use tervin_core::PaneId;

use crate::commands::{blocking, CommandError, Result};
use crate::state::AppState;

/// To the window that dictates, and read by it alone: each carries its session's name.
const SAID_EVENT: &str = "dictation://said";

/// Long enough for a paragraph, and short enough that a microphone nobody closed is not on for a
/// meeting.
pub const LONGEST: Duration = Duration::from_secs(120);

/// How long the recogniser has for its last words once the microphone is closed. What it had said
/// by then is used after that, so this is a wait at worst and never a loss of the rest.
const LAST_WORDS: Duration = Duration::from_secs(2);

/// How often a session looks whether it must end. A password question is seen this much later at
/// most, by the host's own record of it.
const LOOK: Duration = Duration::from_millis(100);

/// Why a session ended.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind", content = "reason")]
pub enum Why {
    /// The person pressed again, or the recogniser had its last words.
    Done,
    Limit,
    Password,
    PaneGone,
    /// The microphone stopped by itself, as when a headset is taken off.
    Microphone,
    Failed(String),
}

impl Why {
    /// Whether the words are still wanted where they were dictated.
    fn keeps_words(&self) -> bool {
        !matches!(self, Self::Password | Self::PaneGone)
    }
}

/// What the window is told.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum Said {
    Heard {
        session: String,
        text: String,
    },
    /// The microphone is off and the last words are being waited for.
    Closed {
        session: String,
    },
    Ended {
        session: String,
        why: Why,
        text: Option<String>,
    },
}

/// What a recogniser reports. `pause` where it marked the end of an utterance, `last` where it has
/// nothing more to say.
pub enum News {
    Words {
        text: String,
        pause: bool,
        last: bool,
    },
    Failed(String),
}

pub type Hear = Arc<dyn Fn(News) + Send + Sync>;
type Tell = Arc<dyn Fn(Said) + Send + Sync>;

/// An open microphone with a recogniser behind it. Dropping one closes it.
pub trait Microphone: Send + Sync {
    fn is_open(&self) -> bool;
    /// Close it, and have the recogniser finish what it was given.
    fn finish(&self);
    /// Close it and throw away what was heard.
    fn close(&self);
}

/// Every word so far.
///
/// After a pause some versions of macOS begin the text again and others go on with it, so a text
/// that follows a pause is the first kind unless it begins as the one before did and is no shorter.
#[derive(Debug, Default)]
struct Words {
    before: String,
    now: String,
    paused: bool,
}

impl Words {
    fn take(&mut self, text: &str, pause: bool) {
        // The final answer to nothing more having been said is an empty one.
        if text.trim().is_empty() {
            return;
        }
        if self.paused && !goes_on(&self.now, text) {
            self.before = self.all();
        }
        self.now = text.trim().to_string();
        self.paused = pause;
    }

    fn all(&self) -> String {
        format!("{} {}", self.before, self.now).trim().to_string()
    }
}

fn goes_on(before: &str, after: &str) -> bool {
    let first = |text: &str| text.split_whitespace().next().map(str::to_lowercase);
    first(before) == first(after)
        && after.split_whitespace().count() >= before.split_whitespace().count()
}

struct Session {
    name: String,
    window: String,
    words: Words,
    /// None while macOS asks its questions.
    microphone: Option<Arc<dyn Microphone>>,
    opened: Option<Instant>,
    /// When the microphone closed with words still wanted, and why.
    finishing: Option<(Instant, Why)>,
    tell: Tell,
}

/// The one microphone, and who has it.
#[derive(Default)]
pub struct Desk(Mutex<Option<Session>>);

static DESK: Desk = Desk(Mutex::new(None));

impl Desk {
    /// Take the microphone for one press. Nothing is open yet.
    fn begin(&self, name: &str, window: &str, tell: Tell) -> std::result::Result<(), String> {
        let mut current = self.0.lock();
        if current.is_some() {
            return Err(
                "Tervin is already listening, or finishing the last words. Try again in a moment."
                    .into(),
            );
        }
        *current = Some(Session {
            name: name.to_string(),
            window: window.to_string(),
            words: Words::default(),
            microphone: None,
            opened: None,
            finishing: None,
            tell,
        });
        Ok(())
    }

    fn is_on(&self, name: &str) -> bool {
        self.0.lock().as_ref().is_some_and(|s| s.name == name)
    }

    /// Hand over the open microphone. False, and it is closed, where the press was taken back.
    fn opened(&self, name: &str, microphone: Arc<dyn Microphone>, now: Instant) -> bool {
        if let Some(session) = self.0.lock().as_mut().filter(|s| s.name == name) {
            session.microphone = Some(microphone);
            session.opened = Some(now);
            return true;
        }
        microphone.close();
        false
    }

    /// End it without a word to the window, which asked for that or is not there.
    fn drop_it(&self, of: impl Fn(&str, &str) -> bool) {
        let gone = {
            let mut current = self.0.lock();
            current.take_if(|s| of(&s.name, &s.window))
        };
        if let Some(microphone) = gone.and_then(|s| s.microphone) {
            microphone.close();
        }
    }

    /// Close the microphone and wait for the last words.
    fn finish(&self, name: &str, why: Why, now: Instant) {
        let (microphone, tell) = {
            let mut current = self.0.lock();
            let Some(session) = current.as_mut().filter(|s| s.name == name) else {
                return;
            };
            if session.finishing.is_some() {
                return;
            }
            let Some(microphone) = session.microphone.clone() else {
                // Pressed again while macOS was asking: there are no words to wait for.
                let tell = session.tell.clone();
                *current = None;
                drop(current);
                tell(Said::Ended {
                    session: name.to_string(),
                    why,
                    text: None,
                });
                return;
            };
            session.finishing = Some((now, why));
            (microphone, session.tell.clone())
        };
        // Outside the lock: the recogniser may answer from inside this call.
        microphone.finish();
        tell(Said::Closed {
            session: name.to_string(),
        });
    }

    fn end(&self, name: &str, why: Why) {
        let Some(session) = self.0.lock().take_if(|s| s.name == name) else {
            return;
        };
        if let Some(microphone) = &session.microphone {
            microphone.close();
        }
        let text = why
            .keeps_words()
            .then(|| session.words.all())
            .filter(|text| !text.is_empty());
        (session.tell)(Said::Ended {
            session: session.name,
            why,
            text,
        });
    }

    fn hear(&self, name: &str, news: News) {
        let why = {
            let mut current = self.0.lock();
            let Some(session) = current.as_mut().filter(|s| s.name == name) else {
                return;
            };
            let finishing = session.finishing.as_ref().map(|(_, why)| why.clone());
            match news {
                News::Words { text, pause, last } => {
                    session.words.take(&text, pause);
                    if !last {
                        let (tell, text) = (session.tell.clone(), session.words.all());
                        drop(current);
                        return tell(Said::Heard {
                            session: name.to_string(),
                            text,
                        });
                    }
                    // It stops by itself where it thinks the person has.
                    finishing.unwrap_or(Why::Done)
                }
                // An error once the microphone is closed is how it says there was nothing more.
                News::Failed(reason) => finishing.unwrap_or(Why::Failed(reason)),
            }
        };
        self.end(name, why);
    }

    /// Whether the session goes on, after ending it where it must not.
    fn look(&self, name: &str, now: Instant, lost: Option<Why>) -> bool {
        let (microphone, opened, finishing) = {
            let current = self.0.lock();
            let Some(session) = current.as_ref().filter(|s| s.name == name) else {
                return false;
            };
            (
                session.microphone.clone(),
                session.opened,
                session.finishing.clone(),
            )
        };
        if let Some(why) = lost {
            self.end(name, why);
        } else if let Some((since, why)) = finishing {
            if now.duration_since(since) >= LAST_WORDS {
                self.end(name, why);
            }
        } else if opened.is_some_and(|at| now.duration_since(at) >= LONGEST) {
            self.finish(name, Why::Limit, now);
        } else if microphone.is_some_and(|m| !m.is_open()) {
            self.finish(name, Why::Microphone, now);
        }
        self.is_on(name)
    }
}

/// Why this pane cannot be dictated into, or cannot any more.
fn lost(state: &AppState, pane: &PaneId) -> Option<Why> {
    if state.is_secure_input(pane) {
        return Some(Why::Password);
    }
    let panes = state.panes.read();
    let reachable = panes
        .get(pane)
        .is_some_and(|pane| !pane.exited && pane.supervisor_lost.is_none());
    (!reachable).then_some(Why::PaneGone)
}

fn refused(why: impl std::fmt::Display) -> CommandError {
    CommandError::new("dictation", why)
}

/// A window that closed, was put away, or is loading its page again has nobody to show the mark to.
pub fn left(window: &str) {
    DESK.drop_it(|_, of| of == window);
}

/// The language to listen for: the one asked, or where that is the Mac's own, the closest macOS has.
///
/// A Mac set to English in the Netherlands is `en-NL`, which macOS knows no recogniser for.
fn closest(wanted: &str, own: bool, known: &[String]) -> Option<String> {
    let same = |a: &str, b: &str| {
        a.replace('_', "-")
            .eq_ignore_ascii_case(&b.replace('_', "-"))
    };
    if let Some(exact) = known.iter().find(|tag| same(tag, wanted)) {
        return Some(exact.clone());
    }
    // A language the person picked is that one or none.
    if !own {
        return None;
    }
    let language = |tag: &str| tag.split(['-', '_']).next().unwrap_or("").to_lowercase();
    let mut near: Vec<&String> = known
        .iter()
        .filter(|tag| language(tag) == language(wanted))
        .collect();
    // `nl-NL` before `nl-BE`, and for English the one macOS has the most of.
    near.sort_by_key(|tag| {
        let region = tag
            .split(['-', '_'])
            .next_back()
            .unwrap_or("")
            .to_lowercase();
        (region != language(wanted) && region != "us", (*tag).clone())
    });
    near.first().map(|tag| (*tag).clone())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Language {
    pub tag: String,
    pub on_this_mac: bool,
}

/// Open the microphone for one press, and answer with the language it listens for.
#[tauri::command]
pub async fn dictation_start(
    window: tauri::WebviewWindow,
    state: State<'_, Arc<AppState>>,
    session: String,
    pane_id: Option<String>,
    language: String,
) -> Result<String> {
    let state = Arc::clone(&state);
    let pane = pane_id.map(PaneId::from_external);
    match pane.as_ref().and_then(|pane| lost(&state, pane)) {
        Some(Why::Password) => {
            return Err(refused(
                "This pane is reading something it does not show, such as a password. The microphone was not opened.",
            ))
        }
        Some(_) => return Err(refused("This pane has no program this window can reach.")),
        None => {}
    }
    let label = window.label().to_string();
    let tell: Tell = {
        let (window, label) = (window.clone(), label.clone());
        Arc::new(move |said| {
            let _ = window.emit_to(&label, SAID_EVENT, said);
        })
    };
    DESK.begin(&session, &label, tell).map_err(refused)?;

    let watched = session.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(LOOK);
        let lost = pane.as_ref().and_then(|pane| lost(&state, pane));
        if !DESK.look(&watched, Instant::now(), lost) {
            return;
        }
    });

    blocking(move || {
        let name = session.clone();
        let hear: Hear = Arc::new(move |news| DESK.hear(&name, news));
        let wanted = || DESK.is_on(&session);
        match platform::open(&language, &wanted, hear) {
            Ok((microphone, tag)) => {
                DESK.opened(&session, microphone, Instant::now());
                Ok(tag)
            }
            Err(why) => {
                DESK.drop_it(|name, _| name == session);
                Err(refused(why))
            }
        }
    })
    .await
}

/// Close the microphone. `keep` where the words are wanted, which then come in the event.
#[tauri::command]
pub async fn dictation_stop(session: String, keep: bool) -> Result<()> {
    blocking(move || {
        if keep {
            DESK.finish(&session, Why::Done, Instant::now());
        } else {
            DESK.drop_it(|name, _| name == session);
        }
        Ok(())
    })
    .await
}

/// The languages macOS has a recogniser for, and which of them it recognises on this Mac.
#[tauri::command]
pub async fn dictation_languages() -> Result<Vec<Language>> {
    blocking(|| platform::languages().map_err(refused)).await
}

#[cfg(not(target_os = "macos"))]
mod platform {
    use super::{Arc, Hear, Language, Microphone};

    const WHY: &str = "Dictation uses macOS's own speech recognition, so it is on a Mac only.";

    pub fn open(
        _: &str,
        _: &dyn Fn() -> bool,
        _: Hear,
    ) -> Result<(Arc<dyn Microphone>, String), String> {
        Err(WHY.into())
    }

    pub fn languages() -> Result<Vec<Language>, String> {
        Err(WHY.into())
    }
}

#[cfg(target_os = "macos")]
#[path = "dictation_mac.rs"]
mod platform;

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

    /// A microphone that is not one.
    struct StandIn {
        open: AtomicBool,
        finished: AtomicUsize,
    }

    impl Microphone for StandIn {
        fn is_open(&self) -> bool {
            self.open.load(Ordering::SeqCst)
        }
        fn finish(&self) {
            self.open.store(false, Ordering::SeqCst);
            self.finished.fetch_add(1, Ordering::SeqCst);
        }
        fn close(&self) {
            self.open.store(false, Ordering::SeqCst);
        }
    }

    struct Bench {
        desk: Desk,
        microphone: Arc<StandIn>,
        told: Arc<Mutex<Vec<Said>>>,
        at: Instant,
    }

    impl Bench {
        fn asking() -> Self {
            let told: Arc<Mutex<Vec<Said>>> = Arc::default();
            let heard = Arc::clone(&told);
            let desk = Desk::default();
            desk.begin("one", "main", Arc::new(move |said| heard.lock().push(said)))
                .unwrap();
            Self {
                desk,
                microphone: Arc::new(StandIn {
                    open: AtomicBool::new(true),
                    finished: AtomicUsize::new(0),
                }),
                told,
                at: Instant::now(),
            }
        }

        fn listening() -> Self {
            let bench = Self::asking();
            assert!(bench.desk.opened("one", bench.microphone.clone(), bench.at));
            bench
        }

        fn say(&self, text: &str) {
            self.news(text, false, false);
        }

        fn news(&self, text: &str, pause: bool, last: bool) {
            let text = text.to_string();
            self.desk.hear("one", News::Words { text, pause, last });
        }

        fn end(&self) -> (Why, Option<String>) {
            match self.told.lock().last() {
                Some(Said::Ended { why, text, .. }) => (why.clone(), text.clone()),
                other => panic!("it did not end: {other:?}"),
            }
        }
    }

    #[test]
    fn a_second_press_closes_the_microphone_and_the_last_words_still_come() {
        let bench = Bench::listening();
        bench.say("list the");
        bench.desk.finish("one", Why::Done, bench.at);
        assert!(!bench.microphone.is_open());
        assert_eq!(
            bench.told.lock().last(),
            Some(&Said::Closed {
                session: "one".into()
            })
        );
        bench.news("list the files", false, true);
        assert_eq!(bench.end(), (Why::Done, Some("list the files".into())));
        assert!(!bench.desk.is_on("one"));
    }

    #[test]
    fn a_recogniser_that_never_finishes_costs_two_seconds_and_no_words() {
        let bench = Bench::listening();
        bench.say("list the files");
        bench.desk.finish("one", Why::Done, bench.at);
        assert!(bench.desk.look("one", bench.at + LAST_WORDS / 2, None));
        assert!(!bench.desk.look("one", bench.at + LAST_WORDS, None));
        assert_eq!(bench.end(), (Why::Done, Some("list the files".into())));
    }

    #[test]
    fn the_time_limit_closes_the_microphone_and_keeps_the_words() {
        let bench = Bench::listening();
        bench.say("list the files");
        let limit = bench.at + LONGEST;
        assert!(bench.desk.look("one", limit - LOOK, None));
        assert!(bench.microphone.is_open());
        assert!(bench.desk.look("one", limit, None));
        assert!(!bench.microphone.is_open());
        bench.desk.look("one", limit + LAST_WORDS, None);
        assert_eq!(bench.end(), (Why::Limit, Some("list the files".into())));
    }

    #[test]
    fn a_password_question_or_a_lost_pane_closes_it_and_the_words_never_leave_the_host() {
        for why in [Why::Password, Why::PaneGone] {
            for finishing in [false, true] {
                let bench = Bench::listening();
                bench.say("list the files");
                if finishing {
                    bench.desk.finish("one", Why::Done, bench.at);
                }
                assert!(!bench.desk.look("one", bench.at, Some(why.clone())));
                assert!(!bench.microphone.is_open());
                assert_eq!(bench.end(), (why.clone(), None));
            }
        }
    }

    #[test]
    fn a_permission_that_arrives_after_the_press_was_taken_back_opens_nothing() {
        let bench = Bench::asking();
        bench.desk.drop_it(|name, _| name == "one");
        assert!(!bench.desk.opened("one", bench.microphone.clone(), bench.at));
        assert!(!bench.microphone.is_open());

        let bench = Bench::asking();
        bench.desk.finish("one", Why::Done, bench.at);
        assert_eq!(bench.end(), (Why::Done, None));
        assert!(!bench.desk.opened("one", bench.microphone.clone(), bench.at));
        assert!(!bench.microphone.is_open());
    }

    #[test]
    fn a_window_that_goes_closes_its_microphone_and_no_other_window_s() {
        let bench = Bench::listening();
        bench.desk.drop_it(|_, window| window == "second");
        assert!(bench.microphone.is_open());
        bench.desk.drop_it(|_, window| window == "main");
        assert!(!bench.microphone.is_open());
        assert!(!bench.desk.is_on("one"));
    }

    #[test]
    fn there_is_one_microphone_and_a_second_press_elsewhere_is_told_so() {
        let bench = Bench::listening();
        assert!(bench.desk.begin("two", "second", Arc::new(|_| {})).is_err());
        assert!(bench.microphone.is_open());
    }

    #[test]
    fn a_microphone_that_stops_by_itself_is_not_shown_as_on() {
        let bench = Bench::listening();
        bench.say("list the files");
        bench.microphone.close();
        bench.desk.look("one", bench.at, None);
        assert!(matches!(
            bench.told.lock().last(),
            Some(Said::Closed { .. })
        ));
        bench.desk.look("one", bench.at + LAST_WORDS, None);
        assert_eq!(bench.end().0, Why::Microphone);
    }

    #[test]
    fn an_error_while_listening_is_said_and_one_after_closing_is_the_end() {
        let bench = Bench::listening();
        bench.desk.hear("one", News::Failed("no".into()));
        assert_eq!(bench.end(), (Why::Failed("no".into()), None));
        assert!(!bench.microphone.is_open());

        let bench = Bench::listening();
        bench.say("list");
        bench.desk.finish("one", Why::Done, bench.at);
        bench.desk.hear("one", News::Failed("no speech".into()));
        assert_eq!(bench.end(), (Why::Done, Some("list".into())));
    }

    #[test]
    fn the_words_before_a_pause_are_kept_whether_macos_begins_again_or_goes_on() {
        let mut again = Words::default();
        again.take("list the files", true);
        again.take("and", false);
        again.take("and count them", true);
        again.take("", false);
        assert_eq!(again.all(), "list the files and count them");

        let mut on = Words::default();
        on.take("list the files", true);
        on.take("List the files and count them", false);
        assert_eq!(on.all(), "List the files and count them");
    }

    #[test]
    fn a_picked_language_is_that_one_and_the_macs_own_is_the_closest() {
        let known: Vec<String> = ["en-AU", "en-US", "nl-BE", "nl-NL"].map(Into::into).into();
        assert_eq!(closest("en_AU", true, &known).as_deref(), Some("en-AU"));
        assert_eq!(closest("en_NL", true, &known).as_deref(), Some("en-US"));
        assert_eq!(closest("nl_DE", true, &known).as_deref(), Some("nl-NL"));
        assert_eq!(closest("nl-DE", false, &known), None);
        assert_eq!(closest("af-ZA", true, &known), None);
    }

    /// The guard that keeps this suite, and `pnpm app`, away from macOS's questions.
    #[cfg(target_os = "macos")]
    #[test]
    fn a_process_macos_would_not_ask_for_by_name_opens_no_microphone() {
        let asked = AtomicBool::new(false);
        let wanted = || {
            asked.store(true, Ordering::SeqCst);
            true
        };
        let Err(why) = platform::open("en-US", &wanted, Arc::new(|_| {})) else {
            panic!("a test opened the microphone");
        };
        assert!(why.contains("built Tervin.app"), "{why}");
        assert!(!asked.load(Ordering::SeqCst));
    }
}
