//! What each Thread was last seen doing, for `ctl wait-thread` (#923).
//!
//! A Thread's row says what it was last recorded as; a wait needs the moment it changes, and a
//! Thread can finish a turn and start the next one between two reads of that row. So every
//! change is told here as the window is told it, and a change that would have ended a wait is
//! kept until the next one, with a number that says whether it came after the wait began.
//!
//! States only: no title, message or command is held, so no answer built from this can carry one.

use std::collections::HashMap;
use std::time::{Duration, Instant};

use parking_lot::{Condvar, Mutex};
use tervin_core::{ThreadId, ThreadState};

/// How often a wait asks again what no event tells it: that a process has gone, or that an agent
/// is held for an approval or a form. A quarter of a second is short beside a person's answer
/// and costs sixteen waits a few map lookups.
const RECHECK: Duration = Duration::from_millis(250);

/// What a wait ends with.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Outcome {
    /// It finished a turn, however the turn went, and can be given another.
    Idle,
    /// It will not go on until the person answers something.
    NeedsYou,
    /// Its agent is gone.
    Ended,
    TimedOut,
}

impl Outcome {
    pub fn word(self) -> &'static str {
        match self {
            Self::Idle => "idle",
            Self::NeedsYou => "needs_you",
            Self::Ended => "ended",
            Self::TimedOut => "timed_out",
        }
    }

    /// What a state settles for a Thread whose agent is still there. `WaitingForPermission` is
    /// not here: an adapter announces it for a request Tervin Rules answer by themselves too,
    /// and it can stand while the approved command runs. [`Followed::Live`]'s `held` is the
    /// person being waited on. `Disconnected` is a stream lost, which is not an end.
    fn of(state: ThreadState) -> Option<Self> {
        use ThreadState::{AwaitingInput, Completed, Failed, Idle, Interrupted, ReviewRequired};
        match state {
            Idle | Completed | Failed | Interrupted => Some(Self::Idle),
            AwaitingInput | ReviewRequired => Some(Self::NeedsYou),
            _ => None,
        }
    }
}

/// What the host can say about a Thread's agent now. Made by `AppState::ctl_followed`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Followed {
    /// Nothing here is watching it: another run of Tervin's, or a run it reads elsewhere.
    No,
    /// Tervin cannot reach the pane it is in, and does not know whether its agent runs.
    Lost,
    /// It is being launched or resumed, so what was last seen is of the agent before.
    Starting,
    Live {
        /// Its agent runs, or takes another prompt without a process between turns.
        here: bool,
        /// A request or a form of its is held for the person.
        held: bool,
        /// The outcomes this Thread's runtime gives Tervin no sign of.
        not_reported: &'static [&'static str],
    },
}

#[derive(Clone, Copy)]
struct Seen {
    state: ThreadState,
    /// The newest state that ends a wait, and its number among everything told.
    settled: Option<(u64, ThreadState)>,
}

/// One small entry for each Thread followed since launch, as `AppState::threads` keeps.
#[derive(Default)]
pub struct ThreadWatch {
    inner: Mutex<(u64, HashMap<ThreadId, Seen>)>,
    changed: Condvar,
}

/// How a wait ended, and the state it was read from where one was seen.
#[derive(Debug, PartialEq, Eq)]
pub struct Waited {
    pub outcome: Outcome,
    pub state: Option<ThreadState>,
    pub not_reported: &'static [&'static str],
}

impl ThreadWatch {
    /// A Thread changed state.
    pub fn told(&self, thread: &ThreadId, state: ThreadState) {
        let mut inner = self.inner.lock();
        inner.0 += 1;
        let at = inner.0;
        let settled = match Outcome::of(state) {
            Some(_) => Some((at, state)),
            None => inner.1.get(thread).and_then(|seen| seen.settled),
        };
        inner.1.insert(thread.clone(), Seen { state, settled });
        drop(inner);
        self.changed.notify_all();
    }

    /// Wait up to `wait` for `thread` to settle; `None` when nothing here watches it, or stopped
    /// being able to.
    ///
    /// `followed` is asked with no lock of this record held, and before it is read, so a change
    /// told in between is read rather than missed.
    pub fn wait(
        &self,
        thread: &ThreadId,
        wait: Duration,
        followed: impl Fn() -> Followed,
    ) -> Option<Waited> {
        let deadline = Instant::now() + wait;
        let began = self.inner.lock().0;
        let mut was: Option<&'static [&'static str]> = None;
        loop {
            let now = followed();
            let mut inner = self.inner.lock();
            let seen = inner.1.get(thread).copied();
            let state = seen.map(|seen| seen.state);
            let (outcome, state, not_reported) = match now {
                Followed::No => (Some(Outcome::Ended), state, was?),
                Followed::Lost => return None,
                Followed::Starting => (None, Some(ThreadState::Starting), &[][..]),
                Followed::Live {
                    here,
                    held,
                    not_reported,
                } => {
                    let since = seen
                        .and_then(|seen| seen.settled)
                        .filter(|(at, _)| *at > began)
                        .map(|(_, state)| state);
                    let settled = since.or(state);
                    if !here {
                        (Some(Outcome::Ended), state, not_reported)
                    } else if held {
                        (Some(Outcome::NeedsYou), state, not_reported)
                    } else {
                        match settled.and_then(Outcome::of) {
                            Some(outcome) => (Some(outcome), settled, not_reported),
                            None => (None, state, not_reported),
                        }
                    }
                }
            };
            was = Some(not_reported);
            let at = Instant::now();
            let outcome = outcome.or((at >= deadline).then_some(Outcome::TimedOut));
            if let Some(outcome) = outcome {
                return Some(Waited {
                    outcome,
                    state,
                    not_reported,
                });
            }
            self.changed
                .wait_until(&mut inner, deadline.min(at + RECHECK));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    const LIVE: Followed = Followed::Live {
        here: true,
        held: false,
        not_reported: &[],
    };

    fn outcome(watch: &ThreadWatch, id: &ThreadId, ms: u64, now: Followed) -> Option<Outcome> {
        watch
            .wait(id, Duration::from_millis(ms), || now.clone())
            .map(|waited| waited.outcome)
    }

    #[test]
    fn a_state_already_true_answers_at_once_and_a_working_one_times_out() {
        let (watch, id) = (ThreadWatch::default(), ThreadId::new());
        for (state, wanted) in [
            (ThreadState::Completed, Outcome::Idle),
            (ThreadState::Failed, Outcome::Idle),
            (ThreadState::AwaitingInput, Outcome::NeedsYou),
            (ThreadState::Editing, Outcome::TimedOut),
            // Announced for a request the rules answer alone, so it is not the person's turn.
            (ThreadState::WaitingForPermission, Outcome::TimedOut),
            (ThreadState::Disconnected, Outcome::TimedOut),
        ] {
            watch.told(&id, state);
            assert_eq!(outcome(&watch, &id, 0, LIVE), Some(wanted), "{state:?}");
        }
        assert_eq!(outcome(&watch, &id, 0, Followed::No), None);
    }

    #[test]
    fn a_turn_that_ends_and_is_followed_by_another_is_not_missed() {
        // Told between the wait's first question and its read, and over again by then: the row
        // only ever says the Thread is working.
        let (watch, id) = (ThreadWatch::default(), ThreadId::new());
        watch.told(&id, ThreadState::Completed);
        watch.told(&id, ThreadState::Executing);
        assert_eq!(outcome(&watch, &id, 0, LIVE), Some(Outcome::TimedOut));
        let waited = watch
            .wait(&id, Duration::from_secs(5), || {
                watch.told(&id, ThreadState::Completed);
                watch.told(&id, ThreadState::Executing);
                LIVE
            })
            .unwrap();
        assert_eq!(waited.outcome, Outcome::Idle);
        assert_eq!(waited.state, Some(ThreadState::Completed));
    }

    #[test]
    fn a_hold_and_an_agent_that_goes_without_a_word_are_both_noticed_while_waiting() {
        let (watch, id) = (ThreadWatch::default(), ThreadId::new());
        watch.told(&id, ThreadState::Executing);
        let live = |here, held| Followed::Live {
            here,
            held,
            not_reported: &[],
        };
        for (later, wanted) in [
            (live(true, true), Outcome::NeedsYou),
            (live(false, false), Outcome::Ended),
            (Followed::No, Outcome::Ended),
        ] {
            let asked = Cell::new(0);
            let waited = watch.wait(&id, Duration::from_secs(5), || {
                asked.set(asked.get() + 1);
                if asked.get() == 1 {
                    LIVE
                } else {
                    later.clone()
                }
            });
            assert_eq!(waited.map(|w| w.outcome), Some(wanted), "{later:?}");
        }
        // A pane whose supervisor went is not one whose agent exited.
        let asked = Cell::new(false);
        let waited = watch.wait(&id, Duration::from_secs(5), || {
            if asked.replace(true) {
                Followed::Lost
            } else {
                LIVE
            }
        });
        assert_eq!(waited, None);
    }

    #[test]
    fn the_agent_before_a_resume_does_not_answer_for_the_one_starting() {
        let (watch, id) = (ThreadWatch::default(), ThreadId::new());
        watch.told(&id, ThreadState::Completed);
        assert_eq!(
            outcome(&watch, &id, 0, Followed::Starting),
            Some(Outcome::TimedOut)
        );
    }

    #[test]
    fn every_producer_of_a_thread_s_state_tells_the_watch() {
        // Each takes a Tauri handle, so no test drives it: without these lines a wait would only
        // ever time out and every test above would still pass.
        let source = include_str!("commands.rs");
        let launched = source
            .split_once("async fn register_launched_thread(")
            .unwrap()
            .1;
        let launched = launched.split_once("\n}\n").unwrap().0;
        assert_eq!(launched.matches("thread_watch.told(").count(), 2);
        let events = source.split_once("fn handle_block_events(").unwrap().1;
        let events = events.split_once("\n}\n").unwrap().0;
        assert_eq!(events.matches("thread_watch.told(").count(), 1);
    }
}
