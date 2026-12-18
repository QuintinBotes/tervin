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
//!
//! **A submit is told a Block in the order it was sent.** Each submit is expected before its
//! bytes are written, and a Block that starts is given to the oldest expectation in its pane
//! with the same line, as [`crate::origin`] pairs a dispatch. Two submits of one line to one
//! pane therefore get their own Blocks, and a submit that gave up waiting still takes the late
//! start of its own command rather than leaving it for the next one.

use std::collections::VecDeque;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, Instant};

use block_engine::{Block, BlockOutput, BlockStatus, ParsedOutput};
use parking_lot::{Condvar, Mutex};
use tervin_core::{BlockId, Timestamp};

/// How many Blocks are remembered across every pane.
///
/// Well past what `list-blocks` returns for one pane, and small: a Block here is a few hundred
/// bytes once its output is cleared.
const MOST_WATCHED: usize = 256;

/// Most `wait-block`s answered at once.
///
/// Each holds a thread of the blocking pool every other `ctl` verb is answered on, so waits are
/// bounded well under its size and a long build cannot starve `list-panes` or a submit.
pub const MOST_WAITS: usize = 16;

/// How many submits may be waiting for their Blocks at once, given up on or not.
const MOST_EXPECTED: usize = 64;

/// How long a submit that gave up waiting still takes a late start of its line, in seconds.
///
/// A shell that announces a command only at the next prompt (PowerShell) does so after the
/// command has run, so this is a command's length rather than a hook's latency. Past it the
/// expectation is dropped, and a late start is nobody's.
const GIVEN_UP_FOR_S: i64 = 600;

struct Expected {
    ticket: u64,
    pane_id: String,
    command: String,
    since: Timestamp,
    block: Option<BlockId>,
    /// The submit stopped waiting; this only keeps its late Block from being anyone else's.
    given_up: bool,
}

#[derive(Default)]
struct Inner {
    seen: VecDeque<Block>,
    expected: VecDeque<Expected>,
    next: u64,
}

/// What `ctl` reads about Blocks that may not be in the database yet.
#[derive(Default)]
pub struct BlockWatch {
    inner: Mutex<Inner>,
    changed: Condvar,
    waits: AtomicUsize,
    /// What `ctl watch` is told (#559). Here so every producer of a Block's end tells it
    /// by telling this record, which every producer already does.
    pub events: crate::ctl::watch::Events,
}

/// One place among [`MOST_WAITS`], given back when dropped.
pub struct WaitSlot<'a>(&'a AtomicUsize);

impl Drop for WaitSlot<'_> {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::AcqRel);
    }
}

/// A Block with nothing a command printed left on it, built without copying the output.
fn facts_only(block: &Block) -> Block {
    Block {
        id: block.id.clone(),
        pane_id: block.pane_id.clone(),
        session_id: block.session_id.clone(),
        thread_id: block.thread_id.clone(),
        command: block.command.clone(),
        cwd: block.cwd.clone(),
        host: block.host.clone(),
        shell: block.shell.clone(),
        project: block.project.clone(),
        started_at: block.started_at,
        ended_at: block.ended_at,
        duration_ms: block.duration_ms,
        exit_code: block.exit_code,
        status: block.status,
        output: BlockOutput {
            total_bytes: block.output.total_bytes,
            truncated: block.output.truncated,
            ..BlockOutput::default()
        },
        git: block.git.clone(),
        parsed: ParsedOutput {
            tests: block.parsed.tests.clone(),
            error_count: block.parsed.error_count,
            warning_count: block.parsed.warning_count,
            ..ParsedOutput::default()
        },
        tags: Vec::new(),
        note: None,
        bookmarked: block.bookmarked,
        artifacts: Vec::new(),
    }
}

impl BlockWatch {
    /// A place to wait in, or `None` while [`MOST_WAITS`] are taken.
    pub fn wait_slot(&self) -> Option<WaitSlot<'_>> {
        // Taken, then given back by its own drop when over the bound.
        let slot = WaitSlot(&self.waits);
        (self.waits.fetch_add(1, Ordering::AcqRel) < MOST_WAITS).then_some(slot)
    }

    /// A command started in a pane.
    pub fn started(&self, block: &Block) {
        self.record(block);
    }

    /// A command finished. Also the first sighting of a Block whose start was never seen.
    pub fn finished(&self, block: &Block) {
        self.record(block);
        self.events.block_finished(block);
    }

    /// More output arrived for a running Block: only its size is kept.
    pub fn progress(&self, id: &BlockId, total_bytes: u64) {
        if let Some(block) = self.inner.lock().seen.iter_mut().find(|b| &b.id == id) {
            block.output.total_bytes = total_bytes;
        }
    }

    /// A pane was closed: nothing will report the end of a command still running in it.
    pub fn pane_closed(&self, pane_id: &str) {
        let mut inner = self.inner.lock();
        let mut ended = Vec::new();
        for block in inner.seen.iter_mut() {
            if block.pane_id.as_str() == pane_id && block.status == BlockStatus::Running {
                block.status = BlockStatus::Unknown;
                ended.push(block.clone());
            }
        }
        drop(inner);
        self.changed.notify_all();
        // `wait-block` hears these end, so a watcher does too (review round 1).
        for block in &ended {
            self.events.block_finished(block);
        }
    }

    fn record(&self, block: &Block) {
        let mut inner = self.inner.lock();
        if let Some(known) = inner.seen.iter_mut().find(|b| b.id == block.id) {
            *known = facts_only(block);
        } else {
            if inner.seen.len() >= MOST_WATCHED {
                // The oldest finished Block first: its row is in the database by now, and a
                // long build in one pane must not be forgotten for the churn of another.
                let at = inner
                    .seen
                    .iter()
                    .position(|b| b.status != BlockStatus::Running)
                    .unwrap_or(0);
                inner.seen.remove(at);
            }
            inner.seen.push_back(facts_only(block));
            // First sighting: the oldest submit waiting for this line in this pane is its.
            let command = block.command.trim();
            if let Some(at) = inner.expected.iter().position(|e| {
                e.block.is_none()
                    && e.pane_id == block.pane_id.as_str()
                    && e.command == command
                    && e.since <= block.started_at
            }) {
                if inner.expected[at].given_up {
                    inner.expected.remove(at);
                } else {
                    inner.expected[at].block = Some(block.id.clone());
                }
            }
        }
        drop(inner);
        self.changed.notify_all();
    }

    /// A submit of `command` to `pane_id` is about to be written. Called before the write, with
    /// `since` stamped before it too, so no Block of this command can start unexpected.
    pub fn expect(&self, pane_id: &str, command: &str, since: Timestamp) -> u64 {
        let mut inner = self.inner.lock();
        let horizon = tervin_core::now() - jiff::SignedDuration::from_secs(GIVEN_UP_FOR_S);
        inner.expected.retain(|e| !e.given_up || e.since > horizon);
        if inner.expected.len() >= MOST_EXPECTED {
            inner.expected.pop_front();
        }
        let ticket = inner.next;
        inner.next += 1;
        inner.expected.push_back(Expected {
            ticket,
            pane_id: pane_id.to_string(),
            command: command.trim().to_string(),
            since,
            block: None,
            given_up: false,
        });
        ticket
    }

    /// The write failed: nothing was sent, so nothing is expected.
    pub fn withdraw(&self, ticket: u64) {
        self.inner.lock().expected.retain(|e| e.ticket != ticket);
    }

    /// The Block this submit started, waiting up to `wait` for it.
    ///
    /// What it can still get wrong is what [`crate::origin`] can: a person typing the
    /// byte-identical line at that prompt between the write and the shell announcing it.
    pub fn started_by(&self, ticket: u64, wait: Duration) -> Option<BlockId> {
        let deadline = Instant::now() + wait;
        let mut inner = self.inner.lock();
        loop {
            let at = inner.expected.iter().position(|e| e.ticket == ticket)?;
            if inner.expected[at].block.is_some() {
                return inner.expected.remove(at).and_then(|e| e.block);
            }
            if self.changed.wait_until(&mut inner, deadline).timed_out() {
                if let Some(e) = inner.expected.iter_mut().find(|e| e.ticket == ticket) {
                    if let Some(block) = e.block.take() {
                        inner.expected.retain(|e| e.ticket != ticket);
                        return Some(block);
                    }
                    e.given_up = true;
                }
                return None;
            }
        }
    }

    /// The Block as last seen, without its output.
    pub fn get(&self, id: &BlockId) -> Option<Block> {
        self.inner.lock().seen.iter().find(|b| &b.id == id).cloned()
    }

    /// The Block once it is no longer running, or as it is when `wait` runs out. `None` for a
    /// Block this record does not hold.
    pub fn until_finished(&self, id: &BlockId, wait: Duration) -> Option<Block> {
        let deadline = Instant::now() + wait;
        let mut inner = self.inner.lock();
        loop {
            let block = inner.seen.iter().find(|b| &b.id == id)?.clone();
            if block.status != BlockStatus::Running {
                return Some(block);
            }
            if self.changed.wait_until(&mut inner, deadline).timed_out() {
                return inner.seen.iter().find(|b| &b.id == id).cloned();
            }
        }
    }

    /// Every Block held for one pane, oldest first.
    pub fn in_pane(&self, pane_id: &str) -> Vec<Block> {
        self.inner
            .lock()
            .seen
            .iter()
            .filter(|b| b.pane_id.as_str() == pane_id)
            .cloned()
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
    fn a_submit_is_told_the_block_that_started_after_it_and_not_an_earlier_one() {
        let watch = BlockWatch::default();
        let pane = PaneId::new();
        watch.started(&block(&pane, "cargo test"));
        let since = tervin_core::now();
        let ticket = watch.expect(pane.as_str(), "cargo test", since);
        std::thread::sleep(Duration::from_millis(2));
        let after = block(&pane, "cargo test ");
        watch.started(&after);
        assert_eq!(watch.started_by(ticket, Duration::ZERO), Some(after.id));
    }

    #[test]
    fn two_submits_of_one_line_get_their_blocks_in_the_order_they_were_sent() {
        // Review round 1, finding 1: the second submit must not take the first one's Block,
        // whichever of the two asks first.
        let watch = BlockWatch::default();
        let pane = PaneId::new();
        let since = tervin_core::now();
        let first = watch.expect(pane.as_str(), "make test", since);
        let second = watch.expect(pane.as_str(), "make test", since);
        let a = block(&pane, "make test");
        let b = block(&pane, "make test");
        watch.started(&a);
        watch.started(&b);
        assert_eq!(watch.started_by(second, Duration::ZERO), Some(b.id));
        assert_eq!(watch.started_by(first, Duration::ZERO), Some(a.id));
    }

    #[test]
    fn a_submit_that_gave_up_still_takes_its_late_start_and_not_the_next_ones() {
        let watch = BlockWatch::default();
        let pane = PaneId::new();
        let since = tervin_core::now();
        let gave_up = watch.expect(pane.as_str(), "make", since);
        assert_eq!(watch.started_by(gave_up, Duration::from_millis(10)), None);
        let retry = watch.expect(pane.as_str(), "make", tervin_core::now());
        let late = block(&pane, "make");
        watch.started(&late);
        let own = block(&pane, "make");
        watch.started(&own);
        assert_eq!(
            watch.started_by(retry, Duration::ZERO),
            Some(own.id),
            "the retry was told the first attempt's late Block"
        );
    }

    #[test]
    fn a_submit_waits_for_a_start_in_its_own_pane() {
        let watch = Arc::new(BlockWatch::default());
        let pane = PaneId::new();
        let ticket = watch.expect(pane.as_str(), "make", tervin_core::now());
        let later = block(&pane, "make");
        let id = later.id.clone();
        let feeder = Arc::clone(&watch);
        let handle = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(50));
            feeder.started(&block(&PaneId::new(), "make"));
            feeder.started(&later);
        });
        assert_eq!(watch.started_by(ticket, Duration::from_secs(5)), Some(id));
        handle.join().unwrap();
    }

    #[test]
    fn a_closed_pane_ends_its_running_blocks_and_progress_keeps_only_a_size() {
        // Review round 1, findings 3 and 9.
        let watch = BlockWatch::default();
        let pane = PaneId::new();
        let running = block(&pane, "sleep 60");
        watch.started(&running);
        watch.progress(&running.id, 4_096);
        assert_eq!(watch.get(&running.id).unwrap().output.total_bytes, 4_096);
        watch.pane_closed(pane.as_str());
        let ended = watch
            .until_finished(&running.id, Duration::from_secs(5))
            .unwrap();
        assert_eq!(ended.status, BlockStatus::Unknown);
    }

    #[test]
    fn a_watcher_hears_the_end_a_closed_pane_gives_its_running_block() {
        // Review round 1 of feat-agent-discovery: `wait-block` heard this end and `watch` did not.
        let watch = BlockWatch::default();
        let mut watcher = watch.events.watch().unwrap();
        let pane = PaneId::new();
        let running = block(&pane, "sleep 60");
        watch.started(&running);
        watch.pane_closed(pane.as_str());
        let line = watcher.lines.try_recv().expect("the end was not told");
        assert_eq!(line["event"], "block-finished");
        assert_eq!(line["block_id"], running.id.as_str());
        assert_eq!(line["status"], "unknown");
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

    #[test]
    fn waits_are_bounded_so_other_verbs_keep_their_threads() {
        // Review round 1, finding 6.
        let watch = BlockWatch::default();
        let slots: Vec<WaitSlot> = std::iter::from_fn(|| watch.wait_slot()).take(100).collect();
        assert_eq!(slots.len(), MOST_WAITS);
        assert!(watch.wait_slot().is_none());
        drop(slots);
        assert!(watch.wait_slot().is_some());
    }

    /// The body of `fn <name>(` in `source`, up to the first closing brace at column 0.
    fn body<'a>(source: &'a str, name: &str) -> &'a str {
        let after = source
            .split_once(&format!("fn {name}("))
            .unwrap_or_else(|| panic!("`{name}` is no longer spelled that way"))
            .1;
        after.split_once("\n}\n").expect("no end").0
    }

    #[test]
    fn every_producer_of_block_events_tells_the_watch() {
        // The seams no test here can drive, because each takes a Tauri handle: without these
        // lines `ctl` stops seeing Blocks start or end and every test above still passes.
        // Review round 1, findings 3, 4 and 9: an agent's Blocks, a closed pane, and progress.
        let events = body(include_str!("commands.rs"), "handle_block_events");
        for call in [
            "state.blocks.started(",
            "state.blocks.finished(",
            "state.blocks.progress(",
        ] {
            assert!(events.contains(call), "handle_block_events lost {call}");
        }
        assert!(body(include_str!("commands.rs"), "pty_close").contains("blocks.pane_closed("));
        let agent = body(include_str!("agent_blocks.rs"), "apply");
        assert!(agent.contains("watch.started(") && agent.contains("watch.finished("));
    }
}
