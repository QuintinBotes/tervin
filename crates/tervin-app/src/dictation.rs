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

/// How long a press may stand without a microphone: longer than macOS's two questions may.
const UNOPENED: Duration = Duration::from_secs(300);

/// How often a session looks whether it must end. A password question does not wait for this.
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
    /// The window closed, was put away or loaded its page again.
    Window,
    /// The microphone stopped by itself, as when a headset is taken off.
    Microphone,
    Failed(String),
}

impl Why {
    /// Whether the words are still wanted where they were dictated.
    fn keeps_words(&self) -> bool {
        !matches!(self, Self::Password | Self::PaneGone | Self::Window)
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

/// A microphone with a recogniser behind it, closed until it is opened, once.
pub trait Microphone: Send + Sync {
    /// Refused where it was closed first.
    fn open(&self) -> std::result::Result<(), String>;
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
    pane: Option<PaneId>,
    begun: Instant,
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
    /// Take the microphone for one press. Nothing is open yet. A window has one session, so another
    /// of its own is one it has forgotten.
    fn begin(
        &self,
        name: &str,
        window: &str,
        pane: Option<PaneId>,
        tell: Tell,
    ) -> std::result::Result<(), String> {
        self.drop_it(|_, of| of == window);
        let mut current = self.0.lock();
        if current.is_some() {
            return Err(
                "Tervin is already listening in another window. Stop it there first.".into(),
            );
        }
        *current = Some(Session {
            name: name.to_string(),
            window: window.to_string(),
            pane,
            begun: Instant::now(),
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

    /// Hand over a microphone that is ready to open. False where the press was taken back.
    fn ready(&self, name: &str, microphone: Arc<dyn Microphone>) -> bool {
        let mut current = self.0.lock();
        let Some(session) = current.as_mut().filter(|s| s.name == name) else {
            return false;
        };
        session.microphone = Some(microphone);
        true
    }

    /// Open it. A close that crosses this one wins, whichever the microphone hears first.
    fn open(&self, name: &str) -> std::result::Result<(), String> {
        let microphone = self
            .0
            .lock()
            .as_ref()
            .filter(|s| s.name == name)
            .and_then(|s| s.microphone.clone())
            .ok_or("Dictation was stopped before the microphone opened.")?;
        if let Err(why) = microphone.open() {
            self.drop_it(|of, _| of == name);
            return Err(why);
        }
        if let Some(session) = self.0.lock().as_mut().filter(|s| s.name == name) {
            session.opened = Some(Instant::now());
        }
        Ok(())
    }

    /// End it without a word to the window, which asked for that.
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
        self.end_where(|s| s.name == name, why);
    }

    fn end_where(&self, which: impl Fn(&Session) -> bool, why: Why) {
        let Some(session) = self.0.lock().take_if(|s| which(s)) else {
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
        let (microphone, begun, opened, finishing) = {
            let current = self.0.lock();
            let Some(session) = current.as_ref().filter(|s| s.name == name) else {
                return false;
            };
            (
                session.microphone.clone(),
                session.begun,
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
        } else if let Some(at) = opened {
            if now.duration_since(at) >= LONGEST {
                self.finish(name, Why::Limit, now);
            } else if microphone.is_some_and(|m| !m.is_open()) {
                self.finish(name, Why::Microphone, now);
            }
        } else if now.duration_since(begun) >= UNOPENED {
            self.end(name, Why::Limit);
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

/// Why nothing may be typed at this pane now, or `None`: its shell has to be reading a line, by the marks
/// this process read.
fn not_now(state: &AppState, pane: &PaneId) -> Option<&'static str> {
    match lost(state, pane) {
        Some(Why::Password) => {
            return Some(
                "This pane is reading something it does not show, such as a password. Nothing was typed.",
            )
        }
        Some(_) => return Some("This pane has no program this window can reach. Nothing was typed."),
        None => {}
    }
    let at_its_prompt = state
        .panes
        .read()
        .get(pane)
        .is_some_and(|pane| pane.builder.standing().is_some());
    (!at_its_prompt).then_some(
        "This pane is not at a prompt Tervin can see, and a program reads words as keys. Nothing was typed. \
         Dictate in the composer, read it, then press Type.",
    )
}

fn refused(why: impl std::fmt::Display) -> CommandError {
    CommandError::new("dictation", why)
}

/// A window that closed, was put away, or is loading its page again has nobody to show the mark to.
/// It is told, because the page of one that was put away is there when it comes back.
pub fn left(window: &str) {
    DESK.end_where(|s| s.window == window, Why::Window);
}

/// This pane started to read what it does not show. Called where that is recorded, because a short
/// question can begin and end between two looks.
pub fn reads_password(pane: &PaneId) {
    DESK.end_where(|s| s.pane.as_ref() == Some(pane), Why::Password);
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

/// Ask macOS what must be asked for one press, and answer with the language it will listen for. The
/// microphone is opened by [`dictation_open`], once the window shows that it is.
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
    if let Some(why) = pane.as_ref().and_then(|pane| not_now(&state, pane)) {
        return Err(refused(why));
    }
    let label = window.label().to_string();
    let tell: Tell = {
        let (window, label) = (window.clone(), label.clone());
        Arc::new(move |said| {
            let _ = window.emit_to(&label, SAID_EVENT, said);
        })
    };
    DESK.begin(&session, &label, pane.clone(), tell)
        .map_err(refused)?;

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
        match platform::prepare(&language, &wanted, hear) {
            Ok((microphone, tag)) => {
                DESK.ready(&session, microphone);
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

/// Open the microphone. The window calls this with its mark already up, so there is no moment in which
/// the microphone is on and the mark says otherwise, and a page that is gone never calls it.
#[tauri::command]
pub async fn dictation_open(session: String) -> Result<()> {
    blocking(move || DESK.open(&session).map_err(refused)).await
}

/// Close the microphone. `keep` where the words are wanted, which then come in the event. Answers whether
/// there was such a session.
#[tauri::command]
pub async fn dictation_stop(session: String, keep: bool) -> Result<bool> {
    blocking(move || {
        let known = DESK.is_on(&session);
        if keep {
            DESK.finish(&session, Why::Done, Instant::now());
        } else {
            DESK.drop_it(|name, _| name == session);
        }
        Ok(known)
    })
    .await
}

/// Type the words at a pane's prompt, with no Return, or refuse where it is not at one any more.
///
/// The words come after the press, so the prompt that was there may not be: it is looked at here, by
/// this process's own reading of the pane, with every other write to it held back.
#[tauri::command]
pub fn dictation_type(
    state: State<'_, Arc<AppState>>,
    pane_id: String,
    text: String,
) -> Result<()> {
    type_at_prompt(&state, &PaneId::from_external(pane_id), &text)
}

/// The body of [`dictation_type`].
pub fn type_at_prompt(state: &AppState, pane: &PaneId, text: &str) -> Result<()> {
    if text.chars().any(char::is_control) {
        return Err(refused(
            "The words held a control character, which a prompt reads as a key. Nothing was typed.",
        ));
    }
    let order = state.pane_order();
    if let Some(why) = not_now(state, pane) {
        return Err(refused(why));
    }
    state
        .pane_write_now(&order, pane, text.as_bytes())
        .map_err(refused)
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

    pub fn prepare(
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
    use std::sync::atomic::{AtomicBool, Ordering};

    /// A microphone that is not one.
    struct StandIn {
        open: AtomicBool,
        closed: AtomicBool,
    }

    impl Microphone for StandIn {
        fn open(&self) -> std::result::Result<(), String> {
            if self.closed.load(Ordering::SeqCst) {
                return Err("closed first".into());
            }
            self.open.store(true, Ordering::SeqCst);
            Ok(())
        }
        fn is_open(&self) -> bool {
            self.open.load(Ordering::SeqCst)
        }
        fn finish(&self) {
            self.close();
        }
        fn close(&self) {
            self.open.store(false, Ordering::SeqCst);
            self.closed.store(true, Ordering::SeqCst);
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
            desk.begin(
                "one",
                "main",
                Some(PaneId::from_external("p1")),
                Arc::new(move |said| heard.lock().push(said)),
            )
            .unwrap();
            Self {
                desk,
                microphone: Arc::new(StandIn {
                    open: AtomicBool::new(false),
                    closed: AtomicBool::new(false),
                }),
                told,
                at: Instant::now(),
            }
        }

        fn listening() -> Self {
            let mut bench = Self::asking();
            assert!(bench.desk.ready("one", bench.microphone.clone()));
            assert!(
                !bench.microphone.is_open(),
                "it opened before the mark was up"
            );
            bench.desk.open("one").unwrap();
            assert!(bench.microphone.is_open());
            bench.at = Instant::now();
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
        for keep in [false, true] {
            let bench = Bench::asking();
            if keep {
                bench.desk.finish("one", Why::Done, bench.at);
                assert_eq!(bench.end(), (Why::Done, None));
            } else {
                bench.desk.drop_it(|name, _| name == "one");
            }
            assert!(!bench.desk.ready("one", bench.microphone.clone()));
            assert!(bench.desk.open("one").is_err());
            assert!(!bench.microphone.is_open());
        }
    }

    #[test]
    fn a_close_that_crosses_the_open_leaves_it_closed() {
        let bench = Bench::asking();
        assert!(bench.desk.ready("one", bench.microphone.clone()));
        // Between the desk's look at the session and the microphone's own.
        bench.microphone.close();
        assert!(bench.desk.open("one").is_err());
        assert!(!bench.microphone.is_open());
        assert!(!bench.desk.is_on("one"));
    }

    #[test]
    fn a_press_that_never_opens_is_let_go_of() {
        let bench = Bench::asking();
        let begun = Instant::now();
        assert!(bench.desk.look("one", begun + UNOPENED / 2, None));
        assert!(!bench.desk.look("one", begun + UNOPENED, None));
    }

    #[test]
    fn a_password_question_ends_the_session_of_its_pane_at_once_and_no_other() {
        let bench = Bench::listening();
        bench.say("list the files");
        bench.desk.finish("one", Why::Done, bench.at);
        let of = |pane: &str| {
            let pane = PaneId::from_external(pane);
            bench
                .desk
                .end_where(|s| s.pane.as_ref() == Some(&pane), Why::Password);
        };
        of("p2");
        assert!(bench.desk.is_on("one"));
        of("p1");
        assert_eq!(bench.end(), (Why::Password, None));
    }

    #[test]
    fn a_window_that_goes_closes_its_microphone_and_no_other_window_s() {
        let bench = Bench::listening();
        bench.say("list the files");
        bench.desk.end_where(|s| s.window == "second", Why::Window);
        assert!(bench.microphone.is_open());
        bench.desk.end_where(|s| s.window == "main", Why::Window);
        assert!(!bench.microphone.is_open());
        assert_eq!(bench.end(), (Why::Window, None));
    }

    #[test]
    fn there_is_one_microphone_and_a_second_press_elsewhere_is_told_so() {
        let bench = Bench::listening();
        let quiet = || -> Tell { Arc::new(|_| {}) };
        assert!(bench.desk.begin("two", "second", None, quiet()).is_err());
        assert!(bench.microphone.is_open());
        // The same window has forgotten the first, which must not go on behind the second.
        bench.desk.begin("two", "main", None, quiet()).unwrap();
        assert!(!bench.microphone.is_open());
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
        let Err(why) = platform::prepare("en-US", &wanted, Arc::new(|_| {})) else {
            panic!("a test opened the microphone");
        };
        assert!(why.contains("built Tervin.app"), "{why}");
        assert!(!asked.load(Ordering::SeqCst));
    }
}
