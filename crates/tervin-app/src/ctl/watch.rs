//! `tervin ctl watch`: one JSON line per approval answered, Block finished and pane exited (#559).
//!
//! Without it an agent outside learns any of the three only by polling `list-approvals`,
//! `wait-block` or `list-panes`, which is a request a second for something that happens a few
//! times a minute. The stream carries facts about the work and never its contents: which
//! request, how it was answered and by whom; which Block, its command, status and exit code;
//! which pane and its exit code. What a command printed is not here, for the reason it is
//! not in `read-block`.
//!
//! **It ends when external control does.** A watch is a connection to the server, and the
//! server's tasks go with it when the switch goes off, so the caller reads the end of the
//! stream rather than a silence that looks like a quiet machine.
//!
//! **A lost line is said, never skipped quietly.** Each watcher has a bounded queue; one that
//! falls behind by more than [`QUEUED`] lines is told how many it missed, in a line of its own.

use std::sync::atomic::{AtomicUsize, Ordering};

use serde_json::{json, Value};
use tokio::io::AsyncReadExt;
use tokio::sync::broadcast;

use super::{error, respond};

/// How many watchers may be connected at once.
///
/// Each one holds a connection open and a queue; a handful is every real use (an agent, a
/// bridge to a phone), and the bound keeps a looping script from holding the server's one
/// worker busy with thousands.
pub const MOST_WATCHERS: usize = 8;

/// How many lines a watcher may fall behind by before it is told it missed some.
///
/// The three events arrive at the pace commands run, a few a second at the busiest; 256 is
/// minutes of that for a reader that stopped reading, and each line is a few hundred bytes.
const QUEUED: usize = 256;

/// The three kinds of line a watcher can be sent, as the first reply names them.
pub const KINDS: [&str; 3] = ["approval-answered", "block-finished", "pane-exited"];

const NOTHING_MORE: &str = "A watch connection takes no further requests, so the watch ended. \
     Open another connection for other verbs.";

const TOO_MANY: &str = "Eight watchers are already connected, so this one was refused. Close one \
     and watch again.";

/// Where the three events are told, and where a watcher hears them.
pub struct Events {
    sender: broadcast::Sender<Value>,
    watchers: AtomicUsize,
}

impl Default for Events {
    fn default() -> Self {
        Self {
            sender: broadcast::channel(QUEUED).0,
            watchers: AtomicUsize::new(0),
        }
    }
}

/// One watcher's place among [`MOST_WATCHERS`] and its queue, given back when dropped.
pub struct Watcher<'a> {
    pub lines: broadcast::Receiver<Value>,
    count: &'a AtomicUsize,
}

impl Drop for Watcher<'_> {
    fn drop(&mut self) {
        self.count.fetch_sub(1, Ordering::AcqRel);
    }
}

impl Events {
    /// A place to watch from, or `None` while [`MOST_WATCHERS`] are taken.
    pub fn watch(&self) -> Option<Watcher<'_>> {
        // Subscribed before it is counted as taken, so nothing told after the reply is lost.
        let watcher = Watcher {
            lines: self.sender.subscribe(),
            count: &self.watchers,
        };
        (self.watchers.fetch_add(1, Ordering::AcqRel) < MOST_WATCHERS).then_some(watcher)
    }

    /// A held request was answered, through `commands::resolve_request`.
    pub fn approval_answered(
        &self,
        request_id: &str,
        outcome: &str,
        actor: &str,
        thread_id: Option<&str>,
    ) {
        self.tell(|| {
            json!({
                "event": KINDS[0],
                "request_id": request_id,
                "outcome": outcome,
                "actor": actor,
                "thread_id": thread_id,
                "at": tervin_core::now().to_rfc3339(),
            })
        });
    }

    /// A Block ended, as `block_watch` is told it.
    pub fn block_finished(&self, block: &block_engine::Block) {
        self.tell(|| {
            json!({
                "event": KINDS[1],
                "block_id": block.id.as_str(),
                "pane_id": block.pane_id.as_str(),
                "command": block.command,
                "status": block.status,
                "exit_code": block.exit_code,
                "started_at": block.started_at.to_rfc3339(),
                "ended_at": block.ended_at.map(|t| t.to_rfc3339()),
            })
        });
    }

    /// A pane's process exited, as the window is told it.
    pub fn pane_exited(&self, pane_id: &str, exit_code: Option<i32>) {
        self.tell(|| {
            json!({
                "event": KINDS[2],
                "pane_id": pane_id,
                "exit_code": exit_code,
                "at": tervin_core::now().to_rfc3339(),
            })
        });
    }

    /// Built only when somebody is listening: these are told on the pty pump's path.
    fn tell(&self, line: impl FnOnce() -> Value) {
        if self.sender.receiver_count() > 0 {
            // An error is "nobody listening any more", which needs nothing done.
            let _ = self.sender.send(line());
        }
    }
}

/// Said when a watch's caller is no longer admitted: the access mode was narrowed, or the
/// caller no longer descends from the pane or the sidecar that admitted it.
pub const NARROWED: &str = "This watch has ended: the access mode was narrowed, or its caller no \
                            longer descends from the pane or the running sidecar it was \
                            admitted through. Start it again from one of those.";

/// Serve one `watch` on a connection until the caller hangs up or the server stops.
///
/// The connection carries nothing else afterwards: a watch is a stream, and a second
/// request on it would have no place for its answer to go.
pub(super) async fn serve<R: AsyncReadExt + Unpin>(
    read: &mut R,
    write: &mut tokio::net::unix::OwnedWriteHalf,
    events: &Events,
    admitted: std::sync::Arc<dyn Fn() -> bool + Send + Sync>,
) {
    let Some(mut watcher) = events.watch() else {
        let _ = respond(write, &error(TOO_MANY)).await;
        return;
    };
    if respond(write, &json!({ "ok": true, "watching": KINDS }))
        .await
        .is_err()
    {
        return;
    }
    let mut more = [0u8; 1];
    loop {
        tokio::select! {
            line = watcher.lines.recv() => {
                let line = match line {
                    Ok(line) => line,
                    Err(broadcast::error::RecvError::Lagged(missed)) => {
                        json!({ "event": "missed", "count": missed })
                    }
                    Err(broadcast::error::RecvError::Closed) => return,
                };
                // Asked at each event rather than once: a caller can be reparented out of its
                // pane, or the person can narrow the mode, after the watch was admitted. The
                // check reads the process table and SQLite, so it is off the server's worker.
                let check = std::sync::Arc::clone(&admitted);
                let still = tokio::task::spawn_blocking(move || check()).await.unwrap_or(false);
                if !still {
                    let _ = respond(write, &error(NARROWED)).await;
                    return;
                }
                if respond(write, &line).await.is_err() {
                    return;
                }
            }
            // The caller closing its side ends the watch. Anything it sends is refused and
            // ends it too, rather than read and dropped on the server's one worker.
            read = read.read(&mut more) => {
                if matches!(read, Ok(n) if n > 0) {
                    let _ = respond(write, &error(NOTHING_MORE)).await;
                }
                return;
            }
        }
    }
}

/// `tervin ctl watch`: print each line as it arrives, until the stream ends.
pub(super) fn run_client(request: &Value) -> i32 {
    use std::io::{BufRead, BufReader, Write};

    let mut stream = match super::connect() {
        Ok(stream) => stream,
        Err(code) => return code,
    };
    // Only the send is bounded: a watch waits as long as nothing happens.
    if stream
        .set_write_timeout(Some(super::REPLY_TIMEOUT))
        .is_err()
    {
        eprintln!("tervin: could not bound the send");
        return crate::cli::EXIT_FAILED;
    }
    let mut line = request.to_string();
    line.push('\n');
    if let Err(e) = stream.write_all(line.as_bytes()) {
        eprintln!("tervin: the request could not be sent: {e}");
        return crate::cli::EXIT_FAILED;
    }
    // The acknowledgement is bounded like any reply; the events after it are not.
    if stream.set_read_timeout(Some(super::REPLY_TIMEOUT)).is_err() {
        eprintln!("tervin: could not bound the wait");
        return crate::cli::EXIT_FAILED;
    }
    let mut read = BufReader::new(&stream);
    let mut line = String::new();
    match read.read_line(&mut line) {
        Ok(0) => {
            eprintln!("tervin: the server hung up without answering");
            return crate::cli::EXIT_FAILED;
        }
        Err(e) => {
            eprintln!("tervin: {}", super::unanswered(&e, super::REPLY_TIMEOUT));
            return crate::cli::EXIT_FAILED;
        }
        Ok(_) => {}
    }
    match serde_json::from_str::<Value>(line.trim()) {
        Ok(reply) if reply["ok"] == json!(true) => {}
        Ok(reply) => {
            let reason = reply["error"]
                .as_str()
                .unwrap_or("the server said no and gave no reason");
            eprintln!("tervin: {reason}");
            return crate::cli::EXIT_FAILED;
        }
        Err(e) => {
            eprintln!("tervin: the answer was not readable: {e}");
            return crate::cli::EXIT_FAILED;
        }
    }
    if stream.set_read_timeout(None).is_err() {
        eprintln!("tervin: could not wait without a bound");
        return crate::cli::EXIT_FAILED;
    }
    let stdout = std::io::stdout();
    // The acknowledgement is printed too, so a script can wait for the watch to be in place
    // before it causes what it is watching for.
    loop {
        // A line the server's stop cut short is not an event; end of stream is an empty one.
        if !line.ends_with('\n') {
            break;
        }
        let mut out = stdout.lock();
        if let Err(e) = out.write_all(line.as_bytes()).and_then(|()| out.flush()) {
            // A reader that went away (`| head -1`) is a finished watch; a full disk is not.
            if e.kind() == std::io::ErrorKind::BrokenPipe {
                return crate::cli::EXIT_OK;
            }
            eprintln!("tervin: the watch could not be written out: {e}");
            return crate::cli::EXIT_FAILED;
        }
        drop(out);
        line.clear();
        if let Err(e) = read.read_line(&mut line) {
            eprintln!("tervin: the watch was cut off: {e}");
            return crate::cli::EXIT_FAILED;
        }
    }
    eprintln!("tervin: {ENDED}");
    crate::cli::EXIT_NOT_RUNNING
}

/// What a watcher is told when the stream ends from the server's side.
pub const ENDED: &str = "The watch ended: Tervin quit or external control was switched off.";

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nothing_is_built_or_queued_while_nobody_watches() {
        let events = Events::default();
        let mut built = false;
        events.tell(|| {
            built = true;
            json!({})
        });
        assert!(!built, "a line was built with no watcher");
    }

    #[test]
    fn a_ninth_watcher_is_refused_and_a_place_comes_back_when_one_leaves() {
        let events = Events::default();
        let held: Vec<_> = (0..MOST_WATCHERS)
            .map(|_| events.watch().unwrap())
            .collect();
        assert!(events.watch().is_none());
        drop(held);
        assert!(events.watch().is_some());
    }

    #[test]
    fn a_finished_block_is_told_with_its_facts_and_none_of_its_output() {
        let events = Events::default();
        let mut watcher = events.watch().unwrap();
        let mut block = block_engine::Block::new(
            tervin_core::PaneId::new(),
            tervin_core::SessionId::new(),
            "cargo test",
            "/tmp",
            "local",
        );
        block.status = block_engine::BlockStatus::Failed;
        block.exit_code = Some(101);
        block.output.inline = b"secret printed by the test".to_vec();
        events.block_finished(&block);
        let line = watcher.lines.try_recv().unwrap();
        assert_eq!(line["event"], "block-finished");
        assert_eq!(line["block_id"], block.id.as_str());
        assert_eq!(line["pane_id"], block.pane_id.as_str());
        assert_eq!(line["command"], "cargo test");
        assert_eq!(line["exit_code"], 101);
        assert!(!line.to_string().contains("secret"), "{line}");
    }

    #[test]
    fn a_watcher_that_fell_behind_is_told_how_many_it_missed() {
        let events = Events::default();
        let mut watcher = events.watch().unwrap();
        for _ in 0..QUEUED + 3 {
            events.pane_exited("pane", Some(0));
        }
        match watcher.lines.try_recv() {
            Err(broadcast::error::TryRecvError::Lagged(missed)) => assert_eq!(missed, 3),
            other => panic!("expected the lag to be reported, got {other:?}"),
        }
    }
}
