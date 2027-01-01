//! How much of a pane's output its window has still to draw, and the wait above that (#1073).
//!
//! xterm.js throws bytes away once 50,000,000 of them wait to be parsed, so the host counts what
//! it sends against what the window says it has parsed, and has the pane's program wait in
//! between: see `terminal_core::hold`.

use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Arc;
use std::time::Duration;

use parking_lot::Mutex;
use tauri::State;
use terminal_core::hold::LEASE;
use tervin_core::PaneId;

use crate::commands::Result;
use crate::state::AppState;

/// Unparsed bytes above which a pane's program is made to wait.
///
/// 16 MiB is some 170,000 lines of 100 characters, more than an ordinary build writes, so one never
/// waits. A hidden window goes on parsing (`ui/src/terminal/hiddentimers.ts`): its timers, which
/// WebKit holds back, would keep a program waiting for minutes. And it is a third of what xterm
/// takes, because what was read before the wait took effect comes on top: the 2 MiB the daemon
/// queues before it has the pane wait too, and the reads and the one batch its pump had in hand.
pub const WAITS_ABOVE: u64 = 16 * 1024 * 1024;

/// Unparsed bytes below which it goes on.
///
/// Well above the 1 MiB the window reports in, so the last report always reaches it, and enough
/// left to draw that the window does not run dry while the program starts again. Well below the
/// other, so a program is not stopped and started for every report.
pub const GOES_ON_BELOW: u64 = 4 * 1024 * 1024;

/// How often a window that keeps a program waiting is asked where it is, and the lease taken again.
///
/// A third of the [`LEASE`], so one late turn does not let it run out. With no output sent for it:
/// what a lapse lets through would add up in a window that is there and draws nothing.
pub const ASKS_EVERY: Duration = LEASE.checked_div(3).unwrap();

/// How many of those may go unanswered before the window is taken for gone: half a minute, which
/// a page that is only hidden or busy answers within.
const SILENT_ASKS: u8 = 6;

/// Has one pane's program wait for one more [`LEASE`], or go on. False where it cannot be made to.
pub type Wait = Box<dyn Fn(&PaneId, bool) -> bool + Send + Sync>;

/// One pane's count, for the channel its output goes to now.
pub struct OutputFlow {
    wait: Wait,
    /// The channel the count is for. Outside the lock, so looking for it waits on nothing.
    channel: AtomicU32,
    count: Mutex<Count>,
}

#[derive(Default)]
struct Count {
    sent: u64,
    parsed: u64,
    held: bool,
    /// How often the window was asked since it was last heard.
    silent: u8,
    /// Something calls [`OutputFlow::asks`] every [`ASKS_EVERY`].
    asked: bool,
}

impl Count {
    fn unparsed(&self) -> u64 {
        self.sent.saturating_sub(self.parsed)
    }
}

impl OutputFlow {
    pub fn new(channel: u32, wait: Wait) -> Self {
        Self {
            wait,
            channel: AtomicU32::new(channel),
            count: Mutex::default(),
        }
    }

    pub fn is_for(&self, channel: u32) -> bool {
        self.channel.load(Ordering::Acquire) == channel
    }

    /// `bytes` more are on their way to the window. True where the pane waits from here on and
    /// [`Self::asks`] has to be called until it says no.
    #[must_use]
    pub fn sent(&self, pane: &PaneId, bytes: usize) -> bool {
        let mut count = self.count.lock();
        count.sent += bytes as u64;
        if count.held || count.unparsed() <= WAITS_ABOVE || count.silent >= SILENT_ASKS {
            return false;
        }
        // Asked again with the next bytes where it was refused: a pane is not in the registry
        // yet while its first ones are read.
        count.held = (self.wait)(pane, true);
        count.held && !std::mem::replace(&mut count.asked, true)
    }

    /// Hold the pane for one more lease, where it still waits. True where the window is to be
    /// asked what it has parsed, and false once there is nothing more to ask.
    pub fn asks(&self, pane: &PaneId) -> bool {
        let mut count = self.count.lock();
        if count.held {
            count.silent += 1;
            count.held = count.silent < SILENT_ASKS;
            (self.wait)(pane, count.held);
            if !count.held {
                tracing::warn!("pane {pane} no longer waits for a window that does not answer");
            }
        }
        count.asked = count.held;
        count.held
    }

    /// The window has parsed `total` bytes since `channel` began. A total, so one report that is
    /// lost or late is made up for by any other.
    pub fn parsed(&self, pane: &PaneId, channel: u32, total: u64) {
        let mut count = self.count.lock();
        // Under the lock: a report from the window a pane has left counts for nothing.
        if !self.is_for(channel) {
            return;
        }
        count.parsed = count.parsed.max(total.min(count.sent));
        count.silent = 0;
        self.settle(pane, &mut count);
    }

    /// The output goes to another window's `channel` from here on, `waiting` bytes of it first.
    pub fn moved(&self, pane: &PaneId, channel: u32, waiting: usize) {
        let mut count = self.count.lock();
        self.channel.store(channel, Ordering::Release);
        count.sent = waiting as u64;
        count.parsed = 0;
        count.silent = 0;
        self.settle(pane, &mut count);
    }

    /// Let a held pane go once its window has caught up.
    fn settle(&self, pane: &PaneId, count: &mut Count) {
        if count.held && count.unparsed() < GOES_ON_BELOW {
            (self.wait)(pane, false);
            count.held = false;
        }
    }
}

/// What a window has parsed of the output that came on one of its channels, in all.
///
/// By channel rather than by pane, because a channel is one pane's output to one page: a report
/// from before a reload, a reattach or a move finds nothing. Nor does one about a tmux pane,
/// whose stream is every pane's of its session and cannot be stopped for one.
#[tauri::command]
pub async fn pty_output_read(
    state: State<'_, Arc<AppState>>,
    channel: u32,
    total: u64,
) -> Result<()> {
    state.moves.parsed(channel, total);
    Ok(())
}
