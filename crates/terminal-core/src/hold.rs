//! Making a pane's program wait for whoever draws it (#1073).
//!
//! The pane's reader thread asks its [`Hold`] before every read. While somebody holds it nothing
//! is read, the kernel's buffer fills, and the program's own write waits, as it does in any
//! terminal that draws slower than a program prints. Nothing else of the pane asks: input,
//! a resize and a signal go through other threads, and no other pane shares this one's.

use parking_lot::{Condvar, Mutex};
use std::time::{Duration, Instant};

/// How long one hold lasts unless it is asked for again.
///
/// A lease and not a switch, because whoever holds can be gone without a word: a reloaded page, a
/// hung process, a message that was lost. Long enough that a window that is only slow, with its
/// timers throttled while it is hidden, is heard from well inside it; short enough that a person
/// whose program was left waiting sees it go on.
pub const LEASE: Duration = Duration::from_secs(15);

#[derive(Default)]
pub struct Hold {
    state: Mutex<State>,
    changed: Condvar,
}

#[derive(Default)]
struct State {
    /// Who holds, and until when. A handful at most: one or two for each watching connection.
    held: Vec<(u64, Instant)>,
    /// The session is over, and what is left is read however much is waiting.
    ended: bool,
}

impl Hold {
    /// Hold for `who`, for one more [`LEASE`], or let go for them.
    pub fn set(&self, who: u64, on: bool) {
        let mut state = self.state.lock();
        state.held.retain(|(other, _)| *other != who);
        if on {
            state.held.push((who, Instant::now() + LEASE));
        } else {
            self.changed.notify_all();
        }
    }

    /// Let go for everybody, for good.
    pub(crate) fn end(&self) {
        self.state.lock().ended = true;
        self.changed.notify_all();
    }

    /// Return once nobody holds.
    pub(crate) fn wait(&self) {
        let mut state = self.state.lock();
        loop {
            let now = Instant::now();
            state.held.retain(|(_, until)| *until > now);
            let Some(next) = state.held.iter().map(|(_, until)| *until).min() else {
                return;
            };
            if state.ended {
                return;
            }
            self.changed.wait_until(&mut state, next);
        }
    }
}
