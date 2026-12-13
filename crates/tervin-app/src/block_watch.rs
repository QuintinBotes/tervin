//! Blocks as the control socket sees them while they run.
//!
//! A Block reaches the database only when it finishes (`commands::handle_block_events`), so
//! until then it exists only as an event to the window. An agent that submitted a command over
//! `ctl.sock` needs the time in between: which Block its command became, whether it is still
//! running, and how it ended. This is that record, in memory, fed by the same events the window
//! is told, and bounded.
//!
//! **No output is held here.** Every Block is stored with its output and parsed output cleared,
//! so nothing read out of this record can carry what a command printed, whichever verb reads it.

use std::collections::VecDeque;
use std::time::{Duration, Instant};

use block_engine::{Block, BlockOutput, BlockStatus, ParsedOutput};
use parking_lot::{Condvar, Mutex};
use tervin_core::{BlockId, Timestamp};

/// How many Blocks are remembered across every pane.
///
/// Well past what `list-blocks` returns for one pane, and small: a Block here is a few hundred
/// bytes once its output is cleared.
const MOST_WATCHED: usize = 256;

struct Seen {
    block: Block,
    /// Already answered to one submit, so a second submit of the same line is never told the
    /// first one's Block.
    handed: bool,
}

/// What `ctl` reads about Blocks that may not be in the database yet.
#[derive(Default)]
pub struct BlockWatch {
    seen: Mutex<VecDeque<Seen>>,
    changed: Condvar,
}

/// A Block with nothing a command printed left on it.
fn facts_only(block: &Block) -> Block {
    let mut block = block.clone();
    block.output = BlockOutput {
        total_bytes: block.output.total_bytes,
        truncated: block.output.truncated,
        ..BlockOutput::default()
    };
    block.parsed = ParsedOutput {
        tests: block.parsed.tests.take(),
        error_count: block.parsed.error_count,
        warning_count: block.parsed.warning_count,
        ..ParsedOutput::default()
    };
    block
}

impl BlockWatch {
    /// A command started in a pane.
    pub fn started(&self, block: &Block) {
        self.record(block);
    }

    /// A command finished. Also the first sighting of a Block whose start was never seen.
    pub fn finished(&self, block: &Block) {
        self.record(block);
    }

    fn record(&self, block: &Block) {
        let mut seen = self.seen.lock();
        if let Some(known) = seen.iter_mut().find(|s| s.block.id == block.id) {
            known.block = facts_only(block);
        } else {
            if seen.len() >= MOST_WATCHED {
                // The oldest finished Block first: its row is in the database by now, and a
                // long build in one pane must not be forgotten for the churn of another.
                let at = seen
                    .iter()
                    .position(|s| s.block.status != BlockStatus::Running)
                    .unwrap_or(0);
                seen.remove(at);
            }
            seen.push_back(Seen {
                block: facts_only(block),
                handed: false,
            });
        }
        drop(seen);
        self.changed.notify_all();
    }

    /// The Block a submit just started: the oldest one not yet handed out that started in
    /// `pane_id` at or after `since` with the same command, waiting up to `wait` for it.
    ///
    /// The rules are `origin`'s claim minus the directory, and so is the one thing it can get
    /// wrong: a person typing the byte-identical line at that prompt inside the wait.
    pub fn started_by(
        &self,
        pane_id: &str,
        command: &str,
        since: Timestamp,
        wait: Duration,
    ) -> Option<BlockId> {
        let deadline = Instant::now() + wait;
        let command = command.trim();
        let mut seen = self.seen.lock();
        loop {
            if let Some(found) = seen.iter_mut().find(|s| {
                !s.handed
                    && s.block.pane_id.as_str() == pane_id
                    && s.block.command.trim() == command
                    && s.block.started_at >= since
            }) {
                found.handed = true;
                return Some(found.block.id.clone());
            }
            if self.changed.wait_until(&mut seen, deadline).timed_out() {
                return None;
            }
        }
    }

    /// The Block as last seen, without its output.
    pub fn get(&self, id: &BlockId) -> Option<Block> {
        self.seen
            .lock()
            .iter()
            .find(|s| &s.block.id == id)
            .map(|s| s.block.clone())
    }

    /// The Block once it is no longer running, or as it is when `wait` runs out. `None` for a
    /// Block this record does not hold.
    pub fn until_finished(&self, id: &BlockId, wait: Duration) -> Option<Block> {
        let deadline = Instant::now() + wait;
        let mut seen = self.seen.lock();
        loop {
            let block = seen.iter().find(|s| &s.block.id == id)?.block.clone();
            if block.status != BlockStatus::Running {
                return Some(block);
            }
            if self.changed.wait_until(&mut seen, deadline).timed_out() {
                return seen
                    .iter()
                    .find(|s| &s.block.id == id)
                    .map(|s| s.block.clone());
            }
        }
    }

    /// Every Block held for one pane, oldest first.
    pub fn in_pane(&self, pane_id: &str) -> Vec<Block> {
        self.seen
            .lock()
            .iter()
            .filter(|s| s.block.pane_id.as_str() == pane_id)
            .map(|s| s.block.clone())
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use tervin_core::{PaneId, SessionId};

    fn block(pane: &PaneId, command: &str) -> Block {
        let mut block = Block::new(pane.clone(), SessionId::new(), command, "/tmp", "local");
        block.output.inline = b"secret output".to_vec();
        block.output.total_bytes = 13;
        block
    }

    #[test]
    fn a_submit_is_told_the_block_that_started_after_it_and_only_once() {
        let watch = BlockWatch::default();
        let pane = PaneId::new();
        let before = block(&pane, "cargo test");
        watch.started(&before);
        let since = tervin_core::now();
        std::thread::sleep(Duration::from_millis(2));
        let after = block(&pane, "cargo test ");
        watch.started(&after);

        assert_eq!(
            watch.started_by(pane.as_str(), "cargo test", since, Duration::ZERO),
            Some(after.id.clone()),
            "the Block that started before the dispatch is not its Block"
        );
        assert_eq!(
            watch.started_by(pane.as_str(), "cargo test", since, Duration::ZERO),
            None,
            "one Block was handed to two submits"
        );
    }

    #[test]
    fn a_submit_waits_for_a_start_and_gives_up_when_none_comes() {
        let watch = Arc::new(BlockWatch::default());
        let pane = PaneId::new();
        let since = tervin_core::now();
        let later = block(&pane, "make");
        let id = later.id.clone();
        let feeder = Arc::clone(&watch);
        let handle = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(50));
            feeder.started(&block(&PaneId::new(), "make"));
            feeder.started(&later);
        });
        assert_eq!(
            watch.started_by(pane.as_str(), "make", since, Duration::from_secs(5)),
            Some(id)
        );
        handle.join().unwrap();
        assert_eq!(
            watch.started_by(pane.as_str(), "make", since, Duration::from_millis(20)),
            None
        );
    }

    #[test]
    fn nothing_a_command_printed_is_kept() {
        let watch = BlockWatch::default();
        let mut seen = block(&PaneId::new(), "ls");
        seen.parsed.urls.push("http://localhost:3000".into());
        seen.parsed.error_count = 2;
        watch.finished(&seen);
        let kept = watch.get(&seen.id).unwrap();
        assert!(kept.output.inline.is_empty());
        assert_eq!(kept.output.total_bytes, 13);
        assert!(kept.parsed.urls.is_empty());
        assert_eq!(kept.parsed.error_count, 2);
    }

    #[test]
    fn a_wait_ends_when_the_block_finishes_or_when_time_runs_out() {
        let watch = Arc::new(BlockWatch::default());
        let running = block(&PaneId::new(), "sleep 1");
        watch.started(&running);
        let still = watch.until_finished(&running.id, Duration::from_millis(20));
        assert_eq!(still.map(|b| b.status), Some(BlockStatus::Running));

        let feeder = Arc::clone(&watch);
        let mut done = running.clone();
        done.status = BlockStatus::Failed;
        done.exit_code = Some(2);
        let handle = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(50));
            feeder.finished(&done);
        });
        let ended = watch
            .until_finished(&running.id, Duration::from_secs(5))
            .unwrap();
        handle.join().unwrap();
        assert_eq!(ended.exit_code, Some(2));
        assert!(watch
            .until_finished(&BlockId::new(), Duration::ZERO)
            .is_none());
    }

    #[test]
    fn a_running_block_outlives_the_churn_of_finished_ones() {
        let watch = BlockWatch::default();
        let pane = PaneId::new();
        let long = block(&pane, "cargo build");
        watch.started(&long);
        for _ in 0..MOST_WATCHED + 10 {
            let mut quick = block(&pane, "ls");
            quick.status = BlockStatus::Succeeded;
            watch.finished(&quick);
        }
        assert!(watch.get(&long.id).is_some());
        assert_eq!(watch.in_pane(pane.as_str()).len(), MOST_WATCHED);
    }
}
