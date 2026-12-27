//! Asking a supervisor of any version what it holds, and ending one pane of it.
//!
//! [`DaemonClient`](super::DaemonClient) refuses a supervisor of another version, because frames
//! read wrongly make a pane that looks live and is not. That refusal left a person with an update
//! and no way to see which terminals the old one was keeping (#992). This asks only that, over
//! four messages whose shape is the same in every version so far: `hello`, `list`, `panes` and
//! `close`. It answers the hello with the supervisor's own number, reads JSON and never a frame,
//! and attaches to nothing, so no output is sent to it.
//!
//! **A change to one of those four is a change here.** An answer it cannot read is an error and
//! never an empty list.

use crate::process::ChildProcess;
use std::io::{self, BufRead, BufReader, Write};
use std::os::unix::net::UnixStream;
use std::path::Path;
use std::time::{Duration, Instant};
use tervin_core::PaneId;

/// Longest answer read. A pane is about 200 bytes in a list, so this is thousands of them.
const MAX_ANSWER_BYTES: usize = 1024 * 1024;

/// How often [`Inquiry::end`] looks whether the pane is gone.
const POLL: Duration = Duration::from_millis(50);

/// One running pane, as the supervisor names it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Held {
    pub pane_id: PaneId,
    /// `None` where the supervisor could not read it, or is from before it said (protocol 6).
    pub child: Option<ChildProcess>,
}

pub struct Inquiry {
    stream: BufReader<UnixStream>,
    protocol: u32,
    patience: Duration,
}

impl Inquiry {
    /// Connect and agree to speak whatever the supervisor speaks. `patience` bounds each answer.
    pub fn open(socket: &Path, patience: Duration) -> io::Result<Self> {
        let stream = UnixStream::connect(socket)?;
        stream.set_write_timeout(Some(patience))?;
        let mut inquiry = Self {
            stream: BufReader::new(stream),
            protocol: 0,
            patience,
        };
        let hello = inquiry.answer("hello")?;
        inquiry.protocol = hello["protocol"]
            .as_u64()
            .and_then(|n| u32::try_from(n).ok())
            .ok_or_else(|| unreadable("its hello names no version"))?;
        inquiry.say(&serde_json::json!({ "control": "hello", "protocol": inquiry.protocol }))?;
        Ok(inquiry)
    }

    /// The version the supervisor said it speaks.
    pub fn protocol(&self) -> u32 {
        self.protocol
    }

    /// The panes whose program is running.
    pub fn held(&mut self) -> io::Result<Vec<Held>> {
        self.say(&serde_json::json!({ "control": "list" }))?;
        let answer = self.answer("panes")?;
        let panes = answer["panes"]
            .as_array()
            .ok_or_else(|| unreadable("its list names no panes"))?;
        let mut held = Vec::new();
        for pane in panes {
            let (Some(id), Some(alive)) = (pane["pane_id"].as_str(), pane["alive"].as_bool())
            else {
                return Err(unreadable("a pane in its list has no id or state"));
            };
            if alive {
                held.push(Held {
                    pane_id: PaneId::from_external(id),
                    child: serde_json::from_value(pane["child"].clone()).ok(),
                });
            }
        }
        Ok(held)
    }

    /// End one pane, and answer once the supervisor no longer lists it as running.
    pub fn end(&mut self, pane_id: &PaneId, patience: Duration) -> io::Result<()> {
        self.say(&serde_json::json!({ "control": "close", "pane_id": pane_id }))?;
        let deadline = Instant::now() + patience;
        while self.held()?.iter().any(|pane| pane.pane_id == *pane_id) {
            if Instant::now() >= deadline {
                return Err(io::Error::new(
                    io::ErrorKind::TimedOut,
                    "it was asked to end and is still running",
                ));
            }
            std::thread::sleep(POLL);
        }
        Ok(())
    }

    fn say(&mut self, message: &serde_json::Value) -> io::Result<()> {
        self.stream
            .get_mut()
            .write_all(format!("{message}\n").as_bytes())
    }

    /// The next message of this kind. A refusal in between is of a close whose pane had just
    /// ended, unless the connection then ends too: that one is the reason.
    fn answer(&mut self, kind: &str) -> io::Result<serde_json::Value> {
        let mut refused = None;
        // For the whole answer: one that dribbles, or talks about something else, must not hold
        // up a launch or a quit.
        let deadline = Instant::now() + self.patience;
        loop {
            let line = self.line(deadline)?;
            if line.last() != Some(&b'\n') {
                return Err(io::Error::new(
                    io::ErrorKind::UnexpectedEof,
                    refused.unwrap_or_else(|| "it closed the connection".to_string()),
                ));
            }
            let message: serde_json::Value =
                serde_json::from_slice(&line).map_err(|e| unreadable(&e.to_string()))?;
            if message["control"] == kind {
                return Ok(message);
            }
            if message["control"] == "refused" {
                refused = message["reason"].as_str().map(str::to_string);
            }
        }
    }
}

impl Inquiry {
    /// The next line, or as much of it as came before the connection ended.
    fn line(&mut self, deadline: Instant) -> io::Result<Vec<u8>> {
        let mut line = Vec::new();
        loop {
            let left = deadline.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return Err(io::ErrorKind::TimedOut.into());
            }
            self.stream.get_ref().set_read_timeout(Some(left))?;
            let ready = self.stream.fill_buf()?;
            let end = ready.iter().position(|b| *b == b'\n');
            let used = end.map_or(ready.len(), |at| at + 1);
            line.extend_from_slice(&ready[..used]);
            let ended = used == 0 || end.is_some();
            self.stream.consume(used);
            if ended {
                return Ok(line);
            }
            if line.len() > MAX_ANSWER_BYTES {
                return Err(unreadable("it is too long"));
            }
        }
    }
}

fn unreadable(why: &str) -> io::Error {
    io::Error::new(
        io::ErrorKind::InvalidData,
        format!("its answer could not be read: {why}"),
    )
}
