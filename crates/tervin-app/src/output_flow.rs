//! How much of a pane's output its window has still to draw, and the wait above that (#1073).
//!
//! xterm.js throws bytes away once 50,000,000 of them wait to be parsed, so the host counts what
//! it sends against what the window says it has parsed, and has the pane's program wait in
//! between: see `terminal_core::hold`.

use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Arc;
use std::time::Instant;

use parking_lot::Mutex;
use tauri::State;
use terminal_core::hold::LEASE;
use tervin_core::PaneId;

use crate::commands::Result;
use crate::state::AppState;

/// Unparsed bytes above which a pane's program is made to wait.
///
/// A window that is hidden or minimised parses in short slices on timers WebKit slows down, so
/// what may wait here is what a build can print unseen without stopping: 16 MiB is some 170,000
/// lines of 100 characters, more than an ordinary build writes. And it is a third of what xterm
/// takes, because what was read before the wait took effect comes on top: at most 8 MiB queued in
/// the daemon, and the reads and the one batch its pump had in hand.
pub const WAITS_ABOVE: u64 = 16 * 1024 * 1024;

/// Unparsed bytes below which it goes on.
///
/// Well above the 1 MiB the window reports in, so the last report always reaches it, and enough
/// left to draw that the window does not run dry while the program starts again. Well below the
/// other, so a program is not stopped and started for every report.
pub const GOES_ON_BELOW: u64 = 4 * 1024 * 1024;

/// How many leases in a row may run out with no word from the window before it is taken for gone.
///
/// Two, because the output let through as the first runs out is what a hidden page answers to.
const SILENT_LEASES: u8 = 2;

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
    /// When the pane was last held, while it is.
    held: Option<Instant>,
    /// Leases that ran out since the window was last heard.
    silent: u8,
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

    /// `bytes` more are on their way to the window.
    pub fn sent(&self, pane: &PaneId, bytes: usize) {
        let mut count = self.count.lock();
        count.sent += bytes as u64;
        if count.unparsed() <= WAITS_ABOVE || count.silent >= SILENT_LEASES {
            return;
        }
        if let Some(held) = count.held {
            if held.elapsed() < LEASE {
                return;
            }
            // The program went on by itself, so nothing was heard for a whole lease.
            count.silent += 1;
            if count.silent >= SILENT_LEASES {
                count.held = None;
                tracing::warn!("pane {pane} no longer waits for a window that does not answer");
                return;
            }
        }
        // Asked again with the next bytes where it was refused: a pane is not in the registry
        // yet while its first ones are read.
        count.held = (self.wait)(pane, true).then(Instant::now);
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

    /// Let a held pane go, or hold it for longer: whoever draws it is there and still behind.
    fn settle(&self, pane: &PaneId, count: &mut Count) {
        let Some(held) = count.held else {
            return;
        };
        if count.unparsed() < GOES_ON_BELOW {
            (self.wait)(pane, false);
            count.held = None;
        } else if held.elapsed() > LEASE / 3 {
            count.held = (self.wait)(pane, true).then(Instant::now);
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
