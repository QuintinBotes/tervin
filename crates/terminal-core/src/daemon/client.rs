//! The client: the half of the daemon that lives in the app.
//!
//! [`DaemonClient`] wears [`TerminalRegistry`](crate::registry::TerminalRegistry)'s
//! surface deliberately. `spawn`, `write`, `resize` and `close` are the only four
//! methods anything above this crate calls on the registry, so a client that takes
//! the same arguments in the same order is a client the app can be moved onto
//! without rewriting the call sites that matter — and, more usefully, without
//! rewriting the sink closure in `tervin-app`'s `pty_spawn`, which receives the
//! same [`PtyEvent`] here as it does in process.
//!
//! What it cannot copy is the return of `spawn`. The registry hands back the
//! [`PtySession`](crate::pty::PtySession) because the session is here; through a
//! socket it is not, and a handle that pretended otherwise would answer
//! `is_alive()` with a guess. What comes back instead is the daemon's own
//! [`PaneStatus`] — something it observed rather than something this side inferred.
//!
//! ### Two locks, because a sink writes
//!
//! `tervin-app`'s `answer_color_scheme` calls `terminals.write` from *inside* the
//! sink (`crates/tervin-app/src/commands.rs:520`): a program asks whether the
//! background is light or dark, and the reply travels back to it as input. A single
//! lock around the connection would therefore deadlock the first time any program
//! asked that question — the reader thread would be holding it while running the
//! sink that wants it.
//!
//! So the connection has two independent halves. The reader thread owns the read
//! side outright and takes no lock a sink could want; outgoing bytes go under
//! `writer`, which the reader never touches. A sink calling `write` takes `writer`
//! and nothing else. The one lock the reader does take — `sinks` — is released
//! before the sink runs, by cloning the `Arc` out of the map first.
//!
//! What a sink still may not do is `spawn`, because that one waits for an answer
//! and the thread that would deliver it is the thread running the sink. It ends in
//! a stated timeout rather than a hang, since every wait for an answer here is
//! bounded — but it is a call to make from somewhere else. Nothing in `tervin-app` makes
//! it: the sink writes, and opening a pane happens on a command.
//!
//! ### The replay boundary is a callback, not a return value
//!
//! [`DaemonClient::attach`] takes a second closure, and the reason is ordering. The
//! daemon answers an attach, then replays the pane as it was, then sends
//! [`ControlMessage::Replayed`] — so the boundary lands *between* two chunks, and
//! whoever consumes those chunks has to learn about it in that position. The reader
//! thread delivers every chunk and the boundary, in order, so a boundary closure
//! that runs there is exact. A boundary returned from `attach` instead would be read
//! on the calling thread, which the reader can outrun: the first live chunk could be
//! delivered before the caller had noticed the replay was over, and that chunk is
//! the one that must not be mistaken for old output.
//!
//! ### A connection that ends is announced, not left to be discovered
//!
//! [`DaemonClient::connection_ended`] answers "is this still live" to whoever asks,
//! and for a while nothing asked. That is the shape of the worst failure this
//! subsystem can have: the reader thread sees EOF, every pane this client was feeding
//! stops receiving bytes, and each of them goes on showing the last screen it drew
//! with a cursor under it. Nothing is wrong on screen, which is the problem.
//!
//! So [`DaemonClient::on_disconnect`] is a push rather than a poll, and what it
//! carries is [`Disconnect`] — the reason, and *which panes* were being fed when it
//! happened. Only this side knows the second: the daemon is gone, and the app's own
//! record of which panes it opened cannot distinguish the ones this connection was
//! carrying from the ones a later connection took over.
//!
//! What it deliberately does not carry is an exit. Nothing here synthesises one: the
//! children may well still be running under a daemon this process can no longer reach,
//! and "the process in your pane finished" is a different sentence from "this window
//! lost the process that was holding it" — the second is true, the first would be
//! invented. ([`DaemonClient::list`] is here because `tervin daemon status` asks it,
//! and for no other reason.)

use crate::daemon::protocol::{
    control_name, encode_control, encode_input, ControlMessage, Decoder, Message, PaneStatus,
    ProtocolError, Request, SpawnConfig, MAX_FRAME_BYTES, PROTOCOL_VERSION,
};
use crate::pty::{PtyConfig, PtyEvent};
use parking_lot::{Condvar, Mutex};
use std::collections::{hash_map::Entry, HashMap, VecDeque};
use std::io::{Read, Write};
use std::net::Shutdown;
use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Weak};
use std::time::{Duration, Instant};
use tervin_core::PaneId;

/// Size of each read from the daemon.
///
/// The same 64 KiB the supervisor reads with, and the same as one PTY read, so a
/// whole flush usually arrives in one call rather than being split across two.
const READ_BUF: usize = 64 * 1024;

/// How long to wait for the daemon's hello.
///
/// The daemon writes it the moment it accepts, before it has done any work at all,
/// so anything spent here is scheduling rather than progress. Five seconds is far
/// more than that can take and still short enough that a wedged daemon does not
/// hold a launch open indefinitely.
const HANDSHAKE_PATIENCE: Duration = Duration::from_secs(5);

/// How long to wait for the answer to a spawn.
///
/// A spawn opens a PTY and forks a child, which is milliseconds — but it is the one
/// call here that does real work, and on a machine already running a build a fork
/// can be delayed by far more than it costs. Twenty seconds matches the patience
/// the PTY tests give a shell to start, for the same reason: past it, something is
/// wrong rather than slow.
const SPAWN_PATIENCE: Duration = Duration::from_secs(20);

/// How long to wait for the answer to an attach.
///
/// Nothing is forked and nothing is opened: the daemon answers out of the tables it
/// already has, and the replay that follows the answer is queued rather than waited
/// for. So this is the same five seconds the hello and the list get, and for the same
/// reason — past it the daemon is stuck, and a pane that cannot be taken over has to
/// say so quickly enough for a fresh shell to be started in its place.
const ATTACH_PATIENCE: Duration = Duration::from_secs(5);

/// How long to wait for the daemon's account of its panes.
///
/// Answered out of the supervisor's own tables — no fork, no filesystem, no PTY — so
/// this is the same five seconds the hello gets and for the same reason: past it the
/// daemon is not slow, it is stuck, and a caller asking what is running deserves to
/// be told that rather than left waiting.
const LIST_PATIENCE: Duration = Duration::from_secs(5);

#[derive(Debug, thiserror::Error)]
pub enum ClientError {
    #[error("could not connect to a daemon at {path}: {source}")]
    Connect {
        path: PathBuf,
        source: std::io::Error,
    },
    #[error("could not start the client's reader thread: {0}")]
    Thread(std::io::Error),
    #[error("could not talk to the daemon: {0}")]
    Io(std::io::Error),
    #[error("could not encode a message for the daemon: {0}")]
    Protocol(#[from] ProtocolError),
    /// Refused and explained, never guessed at. A client that kept talking to a
    /// daemon whose frames it misreads produces a pane that looks live and is not.
    ///
    /// Nothing on this side stops the incumbent. It is older, but it is the one
    /// holding the user's running processes, and ending a build to make room for a
    /// newer binary is a decision only the person who started the build can make. So
    /// the message names both versions, says what stopping the daemon would cost, and
    /// stops there.
    #[error(
        "this daemon speaks protocol {daemon} and this build speaks {client}; the running \
         daemon is not stopped automatically, because the panes it owns end with it; run \
         `tervin daemon stop` when you are ready to lose them"
    )]
    VersionSkew { daemon: u32, client: u32 },
    #[error("the daemon refused: {0}")]
    Refused(String),
    #[error("the connection to the daemon ended: {0}")]
    Disconnected(String),
    #[error("the daemon did not answer {what} within {waited:?}")]
    NoAnswer {
        what: &'static str,
        waited: Duration,
    },
    /// Not sent, because the two could not be told apart: the replay on its way is the
    /// first one's, and a second set of callbacks would be handed the rest of it.
    #[error("pane {0} is already being attached to")]
    AlreadyAttaching(PaneId),
    #[error("pane {0} is not open through this client")]
    NoSuchPane(PaneId),
    #[error("the daemon answered `{0}`, which is not an answer to what was asked")]
    Unexpected(String),
}

/// One connection to a daemon, and the panes opened over it.
pub struct DaemonClient {
    /// Which daemon this is, for a message that has to name it.
    socket: PathBuf,
    /// The connection, for writing. This is the lock a sink takes; see the module
    /// docs for why it is not the same one the reader holds.
    writer: Mutex<UnixStream>,
    /// A third handle on the same connection, used only to hang up with.
    ///
    /// Separate from `writer` so ending the connection never has to wait for a
    /// write in progress — including one the reader thread's own sink is making.
    hangup: UnixStream,
    /// One request at a time.
    ///
    /// A refusal names the request it refuses, but an answer that is not a refusal
    /// names nothing, so a reply is still matched to a request by order. Two requests
    /// in flight at once would be two answers with no way to tell which was whose.
    call: Mutex<()>,
    replies: Mutex<Replies>,
    answered: Condvar,
    sinks: Mutex<HashMap<PaneId, Sink>>,
    /// The attaches whose replay has not ended, by pane, and so never two for one.
    attaching: Mutex<HashMap<PaneId, Attaching>>,
    /// Whether the daemon has said it takes [`ControlMessage::Hold`].
    holds: AtomicBool,
    /// Who to tell when this connection ends, if anybody asked to be told.
    ///
    /// Its own lock rather than a field of `Replies`, because it is run outside every
    /// other lock here: it is the caller's code and it is free to call back in — the
    /// app's does, to ask this client which panes it still has.
    watcher: Mutex<Option<Watcher>>,
}

/// What a window is told when it can no longer reach the daemon.
///
/// Deliberately not an exit. See the module docs: a connection ending is a fact about
/// this process's reach, not about anybody's child, and the two must never be said in
/// the same words.
#[derive(Debug, Clone)]
pub struct Disconnect {
    /// Why, in the words of whichever half noticed first.
    pub reason: String,
    /// The panes this client was feeding when the connection ended.
    ///
    /// Sorted, so a message built from it reads the same on two runs. Every one of them
    /// is now unaccounted for rather than finished, and nothing on this side will ever
    /// deliver another byte to it.
    pub panes: Vec<PaneId>,
}

/// Where a pane's replay ended, as the daemon accounted for it.
#[derive(Debug, Clone)]
pub struct Replay {
    pub pane_id: PaneId,
    /// Output bytes delivered to the sink before this.
    pub bytes: u64,
    /// Why the replay is less than everything the pane has written, if it is.
    ///
    /// `None` is a claim rather than a default: the daemon left nothing out. It
    /// is carried across verbatim, because it is the daemon's own account of what it
    /// lost and this side observed none of it.
    pub missing: Option<String>,
    /// Whether the replay left the terminal on the alternate screen.
    pub alternate_screen: bool,
    /// The columns and rows it is laid out for.
    pub size: (u16, u16),
}

/// Where a pane's events go. Spelled out in [`DaemonClient::spawn`]'s signature
/// rather than named there, because that signature is
/// [`TerminalRegistry::spawn`](crate::registry::TerminalRegistry::spawn)'s and a
/// caller comparing the two should not have to follow an alias to see it.
type Sink = Arc<dyn Fn(PtyEvent) + Send + Sync>;

/// Told where a replay ended, on the reader thread, between the last replayed chunk
/// and the first live one. See the module docs for why that position is the point.
type Boundary = Box<dyn FnOnce(Replay) + Send>;

/// An attach the daemon has been asked for.
struct Attaching {
    /// Moved to `sinks` as the answer arrives and not before: a pane this connection was
    /// already watching goes on speaking until then, and that is output from before the
    /// replay.
    sink: Option<Sink>,
    boundary: Boundary,
}

/// Told once, when this connection ends, whatever ended it.
type Watcher = Box<dyn FnOnce(Disconnect) + Send>;

#[derive(Default)]
struct Replies {
    /// Whether a call is waiting for an answer right now.
    ///
    /// What separates an answer from something the daemon said on its own. Without
    /// it, a refusal for a resize would sit in the queue and be read as the answer
    /// to the next spawn.
    waiting: bool,
    /// What the waiting call asked, as a refusal of it would name it.
    ///
    /// `waiting` is not enough on its own: a resize, a close and a write are never
    /// acknowledged, so the refusal of one sent a moment ago can arrive while a spawn
    /// is waiting. A refusal that names a request answers the call only if it names
    /// this one. `None` while a hello or a list waits, which only a refusal about the
    /// connection answers.
    asked: Option<Request>,
    queue: VecDeque<ControlMessage>,
    /// Why the connection ended, once it has. Set once: the first reason is the
    /// cause and everything after it is a consequence.
    ended: Option<String>,
    /// The last thing the daemon said that no call was waiting for.
    ///
    /// Kept rather than dropped. It is almost always a refusal — a resize for a
    /// pane that has just gone is the ordinary case — and it is the daemon's own
    /// explanation of something that did not work. Dropping it would leave a
    /// failure with no record anywhere.
    unprompted: Option<String>,
}

impl DaemonClient {
    /// Connect to a daemon and exchange hellos.
    ///
    /// The handshake is part of connecting rather than a separate step, because a
    /// connection whose protocol version has not been agreed is one nothing may be
    /// spawned over: version skew has to be refused before a pane exists, not after
    /// its frames start arriving unreadable.
    pub fn connect(socket: &Path) -> Result<Arc<Self>, ClientError> {
        let stream = UnixStream::connect(socket).map_err(|source| ClientError::Connect {
            path: socket.to_path_buf(),
            source,
        })?;
        let reading = stream.try_clone().map_err(ClientError::Io)?;
        let hangup = stream.try_clone().map_err(ClientError::Io)?;

        let client = Arc::new(Self {
            socket: socket.to_path_buf(),
            writer: Mutex::new(stream),
            hangup,
            call: Mutex::new(()),
            replies: Mutex::new(Replies {
                // A connection begins owing us a hello: the daemon writes one as it
                // accepts, which can land before `handshake` gets round to asking
                // for it. Starting out waiting is what keeps that greeting from
                // being filed as something nobody asked for.
                waiting: true,
                asked: None,
                ..Replies::default()
            }),
            answered: Condvar::new(),
            sinks: Mutex::new(HashMap::new()),
            attaching: Mutex::new(HashMap::new()),
            holds: AtomicBool::new(false),
            watcher: Mutex::new(None),
        });

        // `Weak`, so a client nobody holds any more is dropped rather than kept
        // alive by the thread reading its socket.
        let weak = Arc::downgrade(&client);
        std::thread::Builder::new()
            .name("tervin-daemon-client-read".to_string())
            .spawn(move || read_loop(weak, reading))
            .map_err(ClientError::Thread)?;

        client.handshake()?;
        Ok(client)
    }

    /// Open a pane in the daemon and route its events to `sink`.
    ///
    /// The arguments are [`TerminalRegistry::spawn`](crate::registry::TerminalRegistry::spawn)'s,
    /// and `sink` receives exactly the events the in-process pump produces. The
    /// answer is the daemon's, not this side's inference: see the module docs.
    pub fn spawn(
        &self,
        config: PtyConfig,
        sink: Arc<dyn Fn(PtyEvent) + Send + Sync>,
    ) -> Result<PaneStatus, ClientError> {
        let pane_id = config.pane_id.clone();
        let request = ControlMessage::Spawn {
            config: SpawnConfig::from(&config),
        };

        // Registered before the request goes out, for the reason the supervisor
        // subscribes a client before it spawns: a shell writes its prompt within
        // microseconds of the PTY opening, and a sink added after the answer came
        // back would miss the pane's first line.
        self.sinks.lock().insert(pane_id.clone(), sink);

        let status = match self.request(&request, "a spawn", SPAWN_PATIENCE) {
            Ok(ControlMessage::Panes { panes }) => panes
                .into_iter()
                .find(|status| status.pane_id == pane_id)
                .ok_or_else(|| {
                    ClientError::Unexpected(format!("a pane list with no {pane_id} in it"))
                }),
            Ok(ControlMessage::Refused { reason, .. }) => Err(ClientError::Refused(reason)),
            Ok(other) => Err(ClientError::Unexpected(control_name(&other).to_string())),
            Err(err) => Err(err),
        };

        if status.is_err() {
            // Nothing will ever be delivered to it, and a sink left behind holds
            // whatever it captured for the life of the connection.
            self.sinks.lock().remove(&pane_id);
        }
        status
    }

    /// Take over a pane the daemon already owns, after a reload or a crash.
    ///
    /// The pane keeps its id: it is the daemon's name for the pseudo-terminal, and a
    /// process attaching to it is asking for that one and not for a new one. `sink`
    /// receives the pane as the daemon has it and then what the pane says next, in that
    /// order. `size` is the columns and rows it will be drawn at, which the pane is resized
    /// to first. And `boundary` is told where the first stops — see the module docs for
    /// why it is a closure rather than part of the answer.
    ///
    /// What comes back is the daemon's own [`PaneStatus`]. A pane whose child has
    /// already finished answers `alive: false`, which is a different fact from a pane
    /// the daemon has never heard of — that one is refused, and both are things a
    /// caller has to tell apart before deciding whether to start a shell instead.
    /// Neither is an error this side invents: `alive` is the daemon's observation and
    /// the refusal is its own sentence.
    pub fn attach(
        &self,
        pane_id: &PaneId,
        size: Option<(u16, u16)>,
        sink: Arc<dyn Fn(PtyEvent) + Send + Sync>,
        boundary: Boundary,
    ) -> Result<PaneStatus, ClientError> {
        // Both in place before the request goes out, for the reason `spawn` registers its
        // sink first: the answer, the replay and the boundary are written back to back,
        // and the reader thread can be delivering the replay while this call is still
        // waking up from the answer.
        match self.attaching.lock().entry(pane_id.clone()) {
            Entry::Occupied(_) => return Err(ClientError::AlreadyAttaching(pane_id.clone())),
            Entry::Vacant(entry) => entry.insert(Attaching {
                sink: Some(sink),
                boundary,
            }),
        };

        let request = ControlMessage::Attach {
            pane_id: pane_id.clone(),
            size,
        };
        let status = match self.request(&request, "an attach", ATTACH_PATIENCE) {
            Ok(ControlMessage::Panes { panes }) => panes
                .into_iter()
                .find(|status| status.pane_id == *pane_id)
                .ok_or_else(|| {
                    ClientError::Unexpected(format!("a pane list with no {pane_id} in it"))
                }),
            Ok(ControlMessage::Refused { reason, .. }) => Err(ClientError::Refused(reason)),
            Ok(other) => Err(ClientError::Unexpected(control_name(&other).to_string())),
            Err(err) => Err(err),
        };

        // A pane that has finished gets no boundary, because there is no live stream
        // for one to separate a replay from — the daemon says so, and dropping the
        // closure here is this side agreeing rather than waiting for something that
        // is not coming. The sink stays: `Exited` is on its way to it, or has already
        // arrived, and it is the last thing the daemon says about the pane.
        if !matches!(&status, Ok(status) if status.alive) {
            self.attaching.lock().remove(pane_id);
        }
        status
    }

    /// Write user input to a pane.
    ///
    /// Never waits for the daemon. This is the keystroke path, and it is also the
    /// path a sink takes when it answers a program's question — a round trip here
    /// would put the socket in the middle of both.
    pub fn write(&self, pane_id: &PaneId, data: &[u8]) -> Result<(), ClientError> {
        self.usable(pane_id)?;

        // Split rather than refused. One frame is capped, and a paste can exceed the
        // cap: `protocol.rs` says the caller must split, and this is the caller.
        // Input is safe to cut where an output chunk is not — nothing indexes these
        // bytes, whereas every offset a `PtyChunk` carries indexes its own. The
        // pieces are encoded into one buffer and written under one lock, so nothing
        // can interleave between them.
        let mut wire = Vec::with_capacity(data.len());
        for piece in data.chunks(MAX_FRAME_BYTES) {
            encode_input(pane_id, piece, &mut wire)?;
        }
        self.send(&wire)
    }

    /// Resize a pane, which delivers `SIGWINCH` to its child in the daemon.
    ///
    /// Not acknowledged, on purpose: the app resizes on every frame of a window
    /// drag, and a round trip per frame would put the socket's latency into the
    /// drag. A resize that fails comes back as a refusal nobody asked for, which is
    /// what [`DaemonClient::last_unprompted`] keeps.
    pub fn resize(&self, pane_id: &PaneId, cols: u16, rows: u16) -> Result<(), ClientError> {
        self.usable(pane_id)?;
        self.send_control(&ControlMessage::Resize {
            pane_id: pane_id.clone(),
            cols,
            rows,
        })
    }

    /// Make a pane's program wait for one more [`LEASE`](crate::hold::LEASE), or let it go on.
    ///
    /// False where it was not asked: the pane is not this client's, the connection has ended, or
    /// the daemon is from before it could, and then the program is not waiting.
    pub fn hold(&self, pane_id: &PaneId, on: bool) -> bool {
        self.holds.load(Ordering::Relaxed)
            && self.usable(pane_id).is_ok()
            && self
                .send_control(&ControlMessage::Hold {
                    pane_id: pane_id.clone(),
                    on,
                })
                .is_ok()
    }

    /// Terminate a pane's child.
    ///
    /// The sink stays registered until the daemon reports the exit, because that is
    /// what the in-process path does: `TerminalRegistry::close` kills the child and
    /// the pump still delivers `Exited` to the sink afterwards. Forgetting the pane
    /// here would swallow it.
    ///
    /// A pane this client does not have is `Ok(())`, which is also what the registry
    /// says about one it does not have.
    pub fn close(&self, pane_id: &PaneId) -> Result<(), ClientError> {
        if !self.sinks.lock().contains_key(pane_id) {
            return Ok(());
        }
        if let Some(reason) = self.connection_ended() {
            // Said rather than swallowed: the child was not killed, and a caller
            // that believed this returned `Ok` would think it had been.
            return Err(ClientError::Disconnected(reason));
        }
        self.send_control(&ControlMessage::Close {
            pane_id: pane_id.clone(),
        })
    }

    /// Ask the daemon which panes it owns.
    ///
    /// Every pane in the daemon, not only the ones opened over this connection: the
    /// question `tervin daemon status` asks is what is running on this machine, and a
    /// fresh process has opened nothing. A pane with `alive: false` is one the daemon
    /// watched finish and still remembers, which is a different answer from a pane it
    /// has never heard of — see [`PaneStatus`].
    pub fn list(&self) -> Result<Vec<PaneStatus>, ClientError> {
        match self.request(&ControlMessage::List, "a pane list", LIST_PATIENCE)? {
            ControlMessage::Panes { panes } => Ok(panes),
            ControlMessage::Refused { reason, .. } => Err(ClientError::Refused(reason)),
            other => Err(ClientError::Unexpected(control_name(&other).to_string())),
        }
    }

    /// Why the connection to the daemon ended, if it has.
    ///
    /// The one honest answer to "is this still live". Nothing here synthesises an
    /// exit for a pane when the connection drops: the child may well still be
    /// running under a daemon this process can no longer reach, and reporting it as
    /// finished would be inventing an observation.
    pub fn connection_ended(&self) -> Option<String> {
        self.replies.lock().ended.clone()
    }

    /// The last thing the daemon said that no call was waiting for.
    pub fn last_unprompted(&self) -> Option<String> {
        self.replies.lock().unprompted.clone()
    }

    /// Be told, once, when this connection ends.
    ///
    /// Runs on whichever thread noticed — usually the reader, sometimes a caller whose
    /// write failed — outside every lock this client holds, so the watcher may call
    /// back in. One watcher per connection: a connection ends once, and a second
    /// registration replaces the first rather than stacking, because the app registers
    /// one when it connects and again on each reconnect.
    ///
    /// A connection that has *already* ended runs the watcher immediately rather than
    /// keeping it for an event that has been and gone. Without that, a registration
    /// racing the end — which is the ordinary shape of "connect, then wire it up" —
    /// would be silence, and silence here is a pane that goes on looking live.
    pub fn on_disconnect(&self, watcher: Watcher) {
        if self.connection_ended().is_some() {
            watcher(self.disconnect());
            return;
        }
        let displaced = self.watcher.lock().replace(watcher);
        drop(displaced);
        // Asked again after the swap: the connection can have ended between the check
        // above and the lock, and the `end` that did it would have found no watcher.
        if let Some(watcher) = self.taken_watcher_if_ended() {
            watcher(self.disconnect());
        }
    }

    /// The account of this connection's end, as it stands now.
    ///
    /// The panes are read at the moment the watcher runs rather than recorded earlier:
    /// the set only ever shrinks after an end — nothing is added to a connection that
    /// has stopped — so reading late cannot invent one.
    fn disconnect(&self) -> Disconnect {
        let mut panes: Vec<PaneId> = self.sinks.lock().keys().cloned().collect();
        panes.sort_by(|a, b| a.as_str().cmp(b.as_str()));
        Disconnect {
            reason: self
                .connection_ended()
                .unwrap_or_else(|| "the connection to the daemon ended".to_string()),
            panes,
        }
    }

    fn taken_watcher_if_ended(&self) -> Option<Watcher> {
        self.connection_ended()?;
        self.watcher.lock().take()
    }

    // ------------------------------------------------------------------ internals

    fn handshake(&self) -> Result<(), ClientError> {
        let _call = self.call.lock();
        self.send_control(&ControlMessage::Hello {
            protocol: PROTOCOL_VERSION,
        })?;
        match self.await_answer("a hello", HANDSHAKE_PATIENCE)? {
            ControlMessage::Hello { protocol } if protocol == PROTOCOL_VERSION => Ok(()),
            ControlMessage::Hello { protocol } => Err(ClientError::VersionSkew {
                daemon: protocol,
                client: PROTOCOL_VERSION,
            }),
            ControlMessage::Refused { reason, .. } => Err(ClientError::Refused(reason)),
            other => Err(ClientError::Unexpected(control_name(&other).to_string())),
        }
    }

    /// Whether this pane can be written to at all, and why not if it cannot.
    ///
    /// The connection is checked first. "Pane not open" would be a claim about the
    /// daemon's state, and once the connection has gone this side knows nothing
    /// about that.
    fn usable(&self, pane_id: &PaneId) -> Result<(), ClientError> {
        if let Some(reason) = self.connection_ended() {
            return Err(ClientError::Disconnected(reason));
        }
        if !self.sinks.lock().contains_key(pane_id) {
            return Err(ClientError::NoSuchPane(pane_id.clone()));
        }
        Ok(())
    }

    fn request(
        &self,
        message: &ControlMessage,
        what: &'static str,
        patience: Duration,
    ) -> Result<ControlMessage, ClientError> {
        let _call = self.call.lock();
        {
            let mut replies = self.replies.lock();
            replies.waiting = true;
            replies.asked = Request::of(message);
        }
        if let Err(err) = self.send_control(message) {
            self.replies.lock().waiting = false;
            return Err(err);
        }
        self.await_answer(what, patience)
    }

    fn await_answer(
        &self,
        what: &'static str,
        patience: Duration,
    ) -> Result<ControlMessage, ClientError> {
        let deadline = Instant::now() + patience;
        let mut replies = self.replies.lock();
        let outcome = loop {
            if let Some(message) = replies.queue.pop_front() {
                break Ok(message);
            }
            if let Some(reason) = replies.ended.clone() {
                break Err(ClientError::Disconnected(reason));
            }
            if self.answered.wait_until(&mut replies, deadline).timed_out() {
                // Checked once more: an answer that arrived as the deadline passed
                // is an answer, and treating it as a timeout would end a connection
                // that was working.
                if let Some(message) = replies.queue.pop_front() {
                    break Ok(message);
                }
                if let Some(reason) = replies.ended.clone() {
                    break Err(ClientError::Disconnected(reason));
                }
                break Err(ClientError::NoAnswer {
                    what,
                    waited: patience,
                });
            }
        };
        replies.waiting = false;
        // A message that arrived alongside the answer is not a second answer: one
        // request has one. Left in the queue it would become the *next* call's
        // reply, which is the mis-attribution `waiting` exists to prevent.
        //
        // The same message reaches [`DaemonClient::answer`]'s branch instead when
        // the reader gets back to the lock after this call has released it. Which of
        // the two runs is a scheduling detail; that it is filed either way is not.
        while let Some(extra) = replies.queue.pop_front() {
            replies.unprompted = Some(unprompted_note(extra));
        }
        drop(replies);

        if matches!(outcome, Err(ClientError::NoAnswer { .. })) {
            // A missed answer is not a lost one: it may still arrive, and the next
            // call would then read it as its own. Ending the connection is the only
            // way to be sure no request is ever answered with another's reply.
            self.end(format!(
                "the daemon at {} did not answer {what} within {patience:?}",
                self.socket.display()
            ));
        }
        outcome
    }

    fn send_control(&self, message: &ControlMessage) -> Result<(), ClientError> {
        let mut wire = Vec::new();
        encode_control(message, &mut wire)?;
        self.send(&wire)
    }

    fn send(&self, wire: &[u8]) -> Result<(), ClientError> {
        if let Some(reason) = self.connection_ended() {
            return Err(ClientError::Disconnected(reason));
        }
        let mut stream = self.writer.lock();
        if let Err(err) = stream.write_all(wire) {
            drop(stream);
            let reason = format!("could not write to the daemon: {err}");
            self.end(reason.clone());
            return Err(ClientError::Disconnected(reason));
        }
        Ok(())
    }

    /// One message from the daemon, on the reader thread.
    fn deliver(&self, message: Message) {
        match message {
            Message::Chunk(chunk) => {
                // Cloned out from under the lock before the sink runs. The sink
                // writes to this client — that is what `answer_color_scheme` does —
                // and a lock held across it would be one the sink's own call waits
                // on.
                let sink = self.sinks.lock().get(&chunk.pane_id).cloned();
                if let Some(sink) = sink {
                    sink(PtyEvent::Chunk(chunk));
                }
            }
            Message::Control(ControlMessage::Replayed {
                pane_id,
                bytes,
                missing,
                alternate_screen,
                size,
            }) => {
                // Taken out rather than read: one attach, one boundary. Run outside
                // the lock for the reason a sink is — it is the caller's code, and it
                // is free to call back into this client.
                let attach = self.attaching.lock().remove(&pane_id);
                match attach {
                    Some(attach) => (attach.boundary)(Replay {
                        pane_id,
                        bytes,
                        missing,
                        alternate_screen,
                        size,
                    }),
                    // Kept rather than dropped. A boundary nobody asked for means this
                    // side's account of which panes it attached disagrees with the
                    // daemon's, and that is worth having somewhere to read. Filed
                    // straight as unprompted rather than through `answer`: a boundary
                    // is never a reply to anything, and a call in flight would
                    // otherwise read it as its own.
                    None => {
                        let lost = missing
                            .map(|missing| format!(" ({missing})"))
                            .unwrap_or_default();
                        self.replies.lock().unprompted = Some(format!(
                            "the daemon ended a replay of {bytes} bytes for pane {pane_id}, which \
                             nothing here had attached{lost}"
                        ));
                    }
                }
            }
            Message::Control(ControlMessage::SecureInput { pane_id, active }) => {
                // Cloned out from under the lock before the sink runs, for the reason
                // a chunk's is: the sink is the caller's code and is free to call
                // back into this client. Kept in the map either way — a pane goes on
                // producing output after a password prompt ends.
                let sink = self.sinks.lock().get(&pane_id).cloned();
                if let Some(sink) = sink {
                    sink(PtyEvent::SecureInput { pane_id, active });
                }
            }
            Message::Control(ControlMessage::Exited { pane_id, exit_code }) => {
                // Taken out of the map as it is delivered: the pane is over, and
                // `Exited` is the last thing the daemon says about it.
                let sink = self.sinks.lock().remove(&pane_id);
                // And a boundary still owed on a pane that has just ended is never
                // going to arrive — the daemon stops replaying the moment the child
                // is gone. Dropped here so the closure is not held for the life of
                // the connection. Not one still waiting for its answer: that is a later
                // attach, and what it is told about the pane is on its way.
                self.attaching
                    .lock()
                    .retain(|attached, attach| *attached != pane_id || attach.sink.is_some());
                if let Some(sink) = sink {
                    sink(PtyEvent::Exited { pane_id, exit_code });
                }
            }
            Message::Control(control) => {
                if let ControlMessage::Panes { panes } = &control {
                    if panes.iter().any(|pane| pane.holds) {
                        self.holds.store(true, Ordering::Relaxed);
                    }
                    self.begin_feeding(panes);
                }
                self.answer(control);
            }
            Message::Input { pane_id, bytes } => {
                // Input travels app to daemon and never back. A peer that sends one
                // is not a daemon this build knows how to talk to, and reading its
                // stream any further means deciding what it meant.
                self.end(format!(
                    "the daemon sent {} bytes of input for pane {pane_id}, which only travels the \
                     other way",
                    bytes.len()
                ));
            }
        }
    }

    /// Hand a pane to the sink its attach came with, as the answer arrives.
    ///
    /// Here rather than in `attach`, because everything after the answer is that sink's and
    /// the reader does not wait for the caller to wake. The password state goes first, for
    /// the same reason: whoever is told the pane is theirs has been told this already.
    fn begin_feeding(&self, panes: &[PaneStatus]) {
        let asked = self.replies.lock().asked.clone();
        let Some(Request::Attach { pane_id }) = asked else {
            return;
        };
        let Some(status) = panes.iter().find(|status| status.pane_id == pane_id) else {
            return;
        };
        let sink = self
            .attaching
            .lock()
            .get_mut(&pane_id)
            .and_then(|attach| attach.sink.take());
        let Some(sink) = sink else {
            return;
        };
        self.sinks.lock().insert(pane_id.clone(), sink.clone());
        if status.secure_input {
            sink(PtyEvent::SecureInput {
                pane_id,
                active: true,
            });
        }
    }

    fn answer(&self, control: ControlMessage) {
        let mut replies = self.replies.lock();
        let about_another_request = matches!(
            &control,
            ControlMessage::Refused { about: Some(about), .. } if replies.asked.as_ref() != Some(about)
        );
        if replies.waiting && !about_another_request {
            replies.queue.push_back(control);
            drop(replies);
            self.answered.notify_all();
            return;
        }
        replies.unprompted = Some(unprompted_note(control));
    }

    /// Record why the connection ended and hang up.
    fn end(&self, reason: String) {
        {
            let mut replies = self.replies.lock();
            if replies.ended.is_none() {
                replies.ended = Some(reason);
            }
        }
        // Anything blocked waiting for an answer is owed the news that none is
        // coming.
        self.answered.notify_all();
        // The reader thread is blocked in a `read` that nothing else ends.
        let _ = self.hangup.shutdown(Shutdown::Both);

        // Taken out before it is run, and taken out under no other lock. `take` is also
        // what makes it fire once: `end` is reached from several threads — a failed
        // write and the reader's EOF are the ordinary pair — and only the one that wins
        // the `take` has a watcher to run.
        let watcher = self.watcher.lock().take();
        if let Some(watcher) = watcher {
            watcher(self.disconnect());
        }
    }
}

impl Drop for DaemonClient {
    fn drop(&mut self) {
        // Panes are deliberately not closed. Dropping the client is what a reload or
        // a crash looks like from the daemon's side, and killing the user's build on
        // the way out is the failure moving the PTYs out of this process removes.
        //
        // The watcher is not run either, and is dropped with everything else. Nothing
        // holds this client any more, so there is nobody left with panes to be told
        // about — and the one caller that replaces a client on purpose would otherwise
        // be told its own reconnect was a disconnection.
        let _ = self.hangup.shutdown(Shutdown::Both);
    }
}

/// What to remember about something the daemon said that nobody asked for.
///
/// A refusal is kept as its own words: it is the daemon's explanation of something
/// that did not work, and rewording it here would lose the only account of it.
fn unprompted_note(control: ControlMessage) -> String {
    match control {
        ControlMessage::Refused { reason, .. } => reason,
        other => format!("`{}`, which no call was waiting for", control_name(&other)),
    }
}

fn read_loop(client: Weak<DaemonClient>, mut stream: UnixStream) {
    let mut decoder = Decoder::new();
    let mut buf = vec![0u8; READ_BUF];

    let reason = 'reading: loop {
        let read = match stream.read(&mut buf) {
            Ok(0) => break "the daemon closed the connection".to_string(),
            Ok(read) => read,
            Err(err) if err.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(err) => break format!("the connection to the daemon failed: {err}"),
        };
        // Checked per read rather than held across them: an `Arc` here would keep the
        // client alive for as long as its own reader ran.
        let Some(client) = client.upgrade() else {
            return;
        };
        decoder.feed(&buf[..read]);

        loop {
            match decoder.next_message() {
                Ok(Some(message)) => client.deliver(message),
                Ok(None) => break,
                // Not resynchronised, for the reason the decoder gives: everything
                // after a byte that cannot start a message is at an unknown offset.
                Err(err) => {
                    break 'reading format!(
                        "the daemon sent something this build cannot read: {err}"
                    )
                }
            }
        }
    };

    if let Some(client) = client.upgrade() {
        client.end(reason);
    }
}
