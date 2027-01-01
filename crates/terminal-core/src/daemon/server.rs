//! The supervisor: the half of the daemon that owns the pseudo-terminals.
//!
//! One [`Supervisor`] owns one [`TerminalRegistry`] and a table of connected
//! clients, served over a `UnixListener` in the socket directory. Clients spawn
//! panes, subscribe to their output, write input, resize and close them; the PTYs
//! themselves never leave this process.
//!
//! ### Threads, not a runtime
//!
//! `terminal-core` has no async dependency and its PTY reader is already a
//! blocking OS thread, so a runtime here would be the odd one out — and it would
//! have to be threaded through [`PtySession::spawn`](crate::pty::PtySession::spawn),
//! which is the one place the coalescing, the synchronized-output ceiling and the
//! `tcgetattr` input gate live. A connection therefore gets two threads: one that
//! reads it, and one that writes it.
//!
//! ### The pump is never allowed to block
//!
//! Output arrives on the pane's own pump thread, which is also the thread that
//! reads the PTY. If that thread ever waited on a socket, a client that stopped
//! reading would stall the terminal it is showing. So the sink only appends to
//! each subscriber's **bounded** queue and returns; the per-client writer thread
//! does the blocking write.
//!
//! Nothing is lost that way, because a pane that fills a queue is not read until the
//! queue is shorter: its reader asks a [`Hold`] first (#1073). That is one thread of one
//! pane, so input, other panes and every request go on meanwhile.
//!
//! A queue that fills all the same is not drained quietly. The connection is closed with a
//! stated reason, because a pane that has silently lost output is exactly the
//! "looks live and is not" failure this subsystem exists to prevent.
//!
//! ### A client leaving does not end a pane
//!
//! [`PtySession`](crate::pty::PtySession)'s `Drop` kills the child, so dropping a
//! session is killing a program the user is running. Only an explicit
//! [`ControlMessage::Close`] does
//! that. A disconnect — a reload, a crash, a closed window — removes the
//! subscriber and nothing else, which is the whole point of moving the PTYs out
//! here.
//!
//! ### One daemon per socket
//!
//! [`Supervisor::bind`] takes an exclusive `flock` on a lock file derived from the
//! socket path before it binds anything, and holds it for its whole life. That is
//! what makes "is another daemon running?" a question about a live process rather
//! than about a file: the kernel releases a `flock` when the holder dies, however it
//! died, so a socket file left by a `kill -9` no longer looks like an incumbent.
//!
//! ### A reattaching pane is shown what it missed, bounded and marked
//!
//! Each live pane has a terminal of its own in here, [`Screen`], fed what the pane
//! writes. [`ControlMessage::Attach`] sends the pane's screen and history out of it, as
//! escape sequences, ahead of any live frame, and then [`ControlMessage::Replayed`],
//! which is the boundary — before it, what was already there; after it, live. Without
//! this, a reattached pane would be live and blank, which is its own kind of
//! dishonesty: the user cannot tell it apart from a pane that has said nothing.
//!
//! Beside it each pane keeps its most recent [`MAX_REPLAY_BYTES`] of output as whole
//! chunks, and that is what is replayed when there is no screen to send: the model
//! failed, the pane is larger than one is kept for, or this is not macOS.
//!
//! What either replay does not carry, it says. From bytes alone, a pane showing a
//! full-screen program replays nothing at all — see [`Backlog`] for why replaying them
//! would be worse than replaying none.
//!
//! ### Several clients may hold one pane, and none of them owns it
//!
//! Nothing here limits a pane to one subscriber. Two connections attached at the
//! same time are treated identically: both are sent every chunk, and a keystroke
//! from either reaches the child, because there is one terminal and no notion on
//! this socket of a read-only attachment.
//! `two_clients_attached_at_once_are_fed_the_same_pane_and_the_daemon_prefers_neither`
//! in `tests/daemon_server.rs` is that behaviour, asserted rather than assumed.
//!
//! It is deliberately *not* an ownership rule, and the difference matters one layer
//! up. `tervin-app` assembles Blocks from these bytes, and nothing on this socket
//! decides which attached window should — so two of them in two processes would each
//! record the same command into one database. That much is read out of the code
//! rather than watched happening; what is asserted here is only the symmetry it
//! follows from. Settling ownership is the first thing a second window needs, and
//! it is why "the transport already fans out" is not most of the work.
//!
//! ### What this does not do yet
//!
//! A pane that exits takes its backlog with it, so a build that finished while
//! nothing was attached is remembered as an exit status and not as output. Nothing
//! in this file decides when a daemon should exit either — a supervisor serves until
//! it is dropped, and the lifetime policy that ends one lives with the process that
//! hosts it, in `tervin-app`'s `daemon` module.

use crate::daemon::protocol::{
    control_name, encode_chunk, encode_control, ControlMessage, Decoder, Message, PaneStatus,
    Request, SpawnConfig, PROTOCOL_VERSION,
};
use crate::daemon::screen::{Screen, ScreenReplay};
use crate::hold::Hold;
use crate::osc::{PendingMarker, PrivateMode};
use crate::pty::{PositionedSignal, PtyChunk, PtyError, PtyEvent, PtySession, GRAPHEMES_ON};
use crate::registry::TerminalRegistry;
use crate::signals::ShellSignal;
use parking_lot::{Condvar, Mutex};
use std::collections::{HashMap, HashSet, VecDeque};
use std::fs::File;
use std::io::{Read, Write};
use std::net::Shutdown;
use std::os::unix::io::AsRawFd;
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Weak};
use std::time::{Duration, Instant};
use tervin_core::PaneId;

/// Most bytes the daemon will hold for one connection before closing it.
///
/// A client that is merely busy drains it, and the panes that fill it are made to wait long
/// before, above [`BEHIND_BYTES`]. What comes on top is what each of them had read by then: 256
/// KiB on macOS, several times that on the wire where it is all titles and marks. So this is room
/// for a dozen such panes at once, or for several attaches. Past it the choice is between memory
/// without a bound and dropping bytes, and both are worse than saying so and hanging up.
const MAX_CLIENT_BACKLOG_BYTES: usize = 32 * 1024 * 1024;

/// How far behind a connection may be before a pane that writes to it is made to wait
/// (#1073), and how far down it has to come before that pane goes on.
///
/// Far more than a socket needs to stay busy, so a program is slowed to the pace of its slowest
/// reader and never below it, and little beside what a window may have waiting itself.
const BEHIND_BYTES: usize = 2 * 1024 * 1024;
const CAUGHT_UP_BYTES: usize = BEHIND_BYTES / 4;

/// How much of such a queue has to be one pane's before it is that pane that waits: two flushes
/// of its pump, so a prompt or an echo beside a busy pane never is.
const BUSY_BYTES: usize = 64 * 1024;

/// How long a connection that is behind may take nothing at all before it is ended.
///
/// Its panes wait for it meanwhile, and another window may be showing them. Under one
/// [`LEASE`](crate::hold::LEASE), so the first output after a lease runs out finds it over.
const STOPPED_READING: Duration = Duration::from_secs(10);

/// Size of each write to a client: read within [`STOPPED_READING`] by one that takes 7 KiB a second.
const WRITE_PIECE: usize = 64 * 1024;

/// Size of each read from a client connection.
///
/// The same 64 KiB as a PTY read, so one socket read can carry a whole flush
/// rather than splitting it across two.
const CLIENT_READ_BUF: usize = 64 * 1024;

/// Most output bytes the daemon keeps per pane, to replay to a client that
/// attaches later when the pane's [`Screen`] cannot be sent.
///
/// Sized against a screen, not against a session. This exists so a reattached pane
/// is not blank while being live; older scrollback is the app's own, kept in SQLite and
/// restored from there. 256 KiB is roughly two thousand lines of 120-column output —
/// more than any window shows at once, and about what a build prints in the seconds
/// an app takes to restart. It is also eight of the pump's 32 KiB flushes, so fifty
/// live panes cost 12.5 MiB at worst: a bound that does not grow with uptime.
///
/// Public because a client that has to say how much of a gap it is showing cannot
/// name the size of the buffer unless the daemon states it.
pub const MAX_REPLAY_BYTES: usize = 256 * 1024;

/// How much of a pane's screen goes in one frame.
///
/// A sixteenth of [`MAX_FRAME_BYTES`](crate::daemon::MAX_FRAME_BYTES), so a frame's
/// JSON header cannot push one over it, and the size a whole replay from bytes has
/// always been, so no consumer meets a larger piece than it did before.
const SCREEN_PIECE_BYTES: usize = 256 * 1024;

/// How many finished panes the daemon remembers.
///
/// Enough that a client reattaching after a reload learns *why* a pane it knew is
/// gone rather than being told it never existed. It is a bound and not a history:
/// a window opens panes in the dozens over a long session, and past this the
/// oldest are forgotten so a daemon's memory cannot grow with uptime.
const REMEMBERED_EXITS: usize = 256;

#[derive(Debug, thiserror::Error)]
pub enum SupervisorError {
    #[error("a daemon is already listening on {0}")]
    AlreadyRunning(PathBuf),
    #[error("could not take the single-instance lock at {path}: {source}")]
    Lock {
        path: PathBuf,
        source: std::io::Error,
    },
    #[error("could not listen on {path}: {source}")]
    Bind {
        path: PathBuf,
        source: std::io::Error,
    },
    #[error("could not start the daemon's accept thread: {0}")]
    Thread(std::io::Error),
}

/// The daemon's server half: one registry of live PTYs, and the clients watching
/// them.
pub struct Supervisor {
    socket: PathBuf,
    /// The single-instance lock, held open for as long as this supervisor exists.
    ///
    /// Kept as a field and never read: a `flock` lives on the open file description,
    /// so closing this file is releasing the lock, and dropping it anywhere but here
    /// would let a second daemon in while this one is still serving.
    _lock: File,
    registry: TerminalRegistry,
    clients: Mutex<Vec<Arc<Client>>>,
    /// Serialises the "is this pane id free?" check with the spawn that follows it.
    ///
    /// [`TerminalRegistry::spawn`] inserts by pane id, so a second spawn for an id
    /// already in use would drop the first session — and dropping a session kills
    /// the program inside it. Two connections racing on one id must get a refusal,
    /// not a dead pane. A pane's exit is handled under it too, so it never interleaves
    /// with the spawn that opened that pane.
    spawn_gate: Mutex<()>,
    /// The screen and recent output of each live pane, for a client that attaches later.
    ///
    /// A lock per pane inside a lock over the table, rather than one lock over
    /// everything: the inner one is taken on every flush of that pane and held
    /// across the broadcast, and a single lock would put every pane's pump behind
    /// every other pane's.
    backlogs: Mutex<HashMap<PaneId, Arc<Mutex<Backlog>>>>,
    /// Panes whose child has exited, oldest first, with the status if there was one.
    exits: Mutex<VecDeque<(PaneId, Option<i32>)>>,
    next_client_id: AtomicU64,
    stopping: AtomicBool,
}

impl Supervisor {
    /// Bind the socket and start serving.
    ///
    /// Two things decide whether this is allowed to proceed, in this order.
    ///
    /// The **lock** is the authority on whether another daemon exists. A `flock` is
    /// held by an open file description and released by the kernel when the process
    /// holding it dies, however it died, which is what makes it an answer about a
    /// live process rather than about a file somebody once wrote.
    ///
    /// The **connect** that follows decides only whether the socket *file* is
    /// rubbish. One a live daemon answers is never removed — taking over its address
    /// would leave its panes running with nothing able to reach them — but a file
    /// nothing answers is what a killed daemon leaves behind, and `bind` will not
    /// replace it on its own. Unlinking under the lock is what keeps two daemons
    /// starting at once from each removing the other's socket.
    pub fn bind(socket: &Path) -> Result<Arc<Self>, SupervisorError> {
        let lock = take_instance_lock(socket)?;

        if socket.exists() {
            match UnixStream::connect(socket) {
                Ok(_) => return Err(SupervisorError::AlreadyRunning(socket.to_path_buf())),
                Err(_) => {
                    let _ = std::fs::remove_file(socket);
                }
            }
        }

        let listener = UnixListener::bind(socket).map_err(|source| SupervisorError::Bind {
            path: socket.to_path_buf(),
            source,
        })?;
        // The 0700 directory is the authentication; this is the second lock on the
        // same door, for the same reason the hook socket sets it.
        set_owner_only(socket).map_err(|source| SupervisorError::Bind {
            path: socket.to_path_buf(),
            source,
        })?;

        let supervisor = Arc::new(Self {
            socket: socket.to_path_buf(),
            _lock: lock,
            registry: TerminalRegistry::new(),
            clients: Mutex::new(Vec::new()),
            spawn_gate: Mutex::new(()),
            backlogs: Mutex::new(HashMap::new()),
            exits: Mutex::new(VecDeque::new()),
            next_client_id: AtomicU64::new(1),
            stopping: AtomicBool::new(false),
        });

        // The accept thread holds a `Weak`, so a supervisor nobody else references
        // is dropped rather than kept alive by its own listener.
        let weak = Arc::downgrade(&supervisor);
        std::thread::Builder::new()
            .name("tervin-daemon-accept".to_string())
            .spawn(move || accept_loop(listener, weak))
            .map_err(SupervisorError::Thread)?;

        Ok(supervisor)
    }

    pub fn socket_path(&self) -> &Path {
        &self.socket
    }

    /// Panes the daemon owns, live ones only.
    pub fn pane_ids(&self) -> Vec<PaneId> {
        self.registry.pane_ids()
    }

    /// How many connections are open.
    ///
    /// The daemon's own answer to "is anything attached", which is a different
    /// question from how many panes it owns — a daemon with panes and no clients
    /// is the state this whole subsystem exists to make possible, and the state a
    /// lifecycle policy will have to time out.
    pub fn client_count(&self) -> usize {
        self.clients.lock().len()
    }

    /// Stop accepting connections and hang up on the ones open.
    ///
    /// Panes are not closed here. They die with the process, because the registry
    /// dies with it — that is stage 2's problem, not this one — but a supervisor
    /// that is merely no longer serving must not kill a build.
    pub fn shutdown(&self) {
        if self.stopping.swap(true, Ordering::SeqCst) {
            return;
        }
        // The accept thread is blocked in a call nothing else ends. One connection
        // to our own socket wakes it; it then sees `stopping` and stops.
        let _ = UnixStream::connect(&self.socket);
        let _ = std::fs::remove_file(&self.socket);

        for client in std::mem::take(&mut *self.clients.lock()) {
            client.close();
            // Both halves, unlike a normal disconnect: there is no longer anything
            // that could deliver what is queued, so leaving the write half open
            // would only leave a thread blocked on a socket nobody reads.
            let _ = client.stream.shutdown(Shutdown::Both);
        }
    }

    // ------------------------------------------------------------- connections

    fn register(self: &Arc<Self>, stream: UnixStream) -> std::io::Result<()> {
        let id = self.next_client_id.fetch_add(1, Ordering::SeqCst);
        let reading = stream.try_clone()?;
        let writing = stream.try_clone()?;

        let client = Arc::new(Client {
            id,
            stream,
            panes: Mutex::new(HashSet::new()),
            outbox: Mutex::new(Outbox::new()),
            wake: Condvar::new(),
        });
        self.clients.lock().push(client.clone());

        // Both sides state their version first, so an app talking to a daemon left
        // behind by an older build learns the mismatch from an answer rather than
        // from frames it cannot read.
        client.send_control(&ControlMessage::Hello {
            protocol: PROTOCOL_VERSION,
        });

        let weak = Arc::downgrade(self);
        let for_writer = client.clone();
        let started = std::thread::Builder::new()
            .name(format!("tervin-daemon-write-{id}"))
            .spawn(move || write_loop(weak, for_writer, writing))
            .and_then(|_| {
                let weak = Arc::downgrade(self);
                let for_reader = client.clone();
                std::thread::Builder::new()
                    .name(format!("tervin-daemon-read-{id}"))
                    .spawn(move || read_loop(weak, for_reader, reading))
            });

        if let Err(err) = started {
            // Half a connection is worse than none: one with no reader accepts no
            // commands, and one with no writer answers nothing. Undo it here rather
            // than leave a client in the table that can never be served.
            self.unregister(&client);
            client.close();
            let _ = client.stream.shutdown(Shutdown::Both);
            return Err(err);
        }
        Ok(())
    }

    /// Forget a connection. Its panes stay open; see the module docs.
    ///
    /// One that has the size this connection asked for last goes back to what a connection that
    /// is still here asked for, or a window would go on drawing at a size its pane does not have.
    fn unregister(&self, client: &Arc<Client>) {
        self.clients.lock().retain(|other| other.id != client.id);
        let panes: Vec<PaneId> = client.panes.lock().iter().cloned().collect();
        for pane_id in panes {
            // At once, rather than when its lease runs out.
            self.registry.hold(&pane_id, client.window_hold(), false);
            self.registry.hold(&pane_id, client.queue_hold(), false);
            let Some(backlog) = self.backlog_of(&pane_id) else {
                continue;
            };
            let mut backlog = backlog.lock();
            let was_last = backlog.asked.last().is_some_and(|(id, _)| *id == client.id);
            backlog.asked.retain(|(id, _)| *id != client.id);
            if let Some((id, size)) = backlog.asked.last().copied().filter(|_| was_last) {
                let _ = self.resize_held(&pane_id, &mut backlog, id, size);
            }
        }
    }

    fn subscribers(&self, pane_id: &PaneId) -> Vec<Arc<Client>> {
        self.clients
            .lock()
            .iter()
            .filter(|client| client.subscribes_to(pane_id))
            .cloned()
            .collect()
    }

    // ----------------------------------------------------------------- traffic

    /// Handle one message from a client. `false` means stop reading this
    /// connection.
    fn handle(
        self: &Arc<Self>,
        client: &Arc<Client>,
        greeted: &mut bool,
        message: Message,
    ) -> bool {
        match message {
            Message::Control(ControlMessage::Hello { protocol }) => {
                if protocol != PROTOCOL_VERSION {
                    // Refused and explained rather than guessed at: a daemon that
                    // keeps serving a client misreading its frames produces a pane
                    // that looks live and is not.
                    //
                    // It refuses the connection and not itself. This daemon owns
                    // running processes, and a build is not something to end because
                    // a newer binary turned up wanting the socket — so the message
                    // says what stopping it would cost and leaves the choice with the
                    // person who knows what is running.
                    client.refuse_and_close(format!(
                        "this daemon speaks protocol {PROTOCOL_VERSION} and this client speaks \
                         {protocol}; the daemon will not stop itself, because the panes it owns \
                         end with it; run `tervin daemon stop` when you are ready to lose them"
                    ));
                    return false;
                }
                *greeted = true;
                true
            }
            _ if !*greeted => {
                client.refuse_and_close(
                    "the first message on a connection must be `hello`, so both halves state \
                     their protocol version before anything is spawned"
                        .to_string(),
                );
                false
            }
            Message::Control(ControlMessage::Spawn { config }) => {
                self.spawn_pane(client, config);
                true
            }
            Message::Control(ControlMessage::Attach { pane_id, size }) => {
                self.attach(client, pane_id, size);
                true
            }
            Message::Control(ControlMessage::Resize {
                pane_id,
                cols,
                rows,
            }) => {
                if let Err(err) = self.resize(client, &pane_id, cols, rows) {
                    client.send_control(&ControlMessage::Refused {
                        reason: format!("could not resize pane {pane_id}: {err}"),
                        about: Some(Request::Resize { pane_id }),
                    });
                }
                true
            }
            Message::Control(ControlMessage::Hold { pane_id, on }) => {
                // Only for a pane it is watching, and a pane that has gone holds nobody up.
                if client.subscribes_to(&pane_id) {
                    self.registry.hold(&pane_id, client.window_hold(), on);
                }
                true
            }
            Message::Control(ControlMessage::Close { pane_id }) => {
                self.close_pane(client, pane_id);
                true
            }
            Message::Control(ControlMessage::List) => {
                client.send_control(&ControlMessage::Panes {
                    panes: self.pane_statuses(),
                });
                true
            }
            Message::Input { pane_id, bytes } => {
                if let Err(err) = self.registry.write(&pane_id, &bytes) {
                    // Said rather than swallowed. Input that goes nowhere is the
                    // one thing a user cannot see for themselves: the pane simply
                    // does not answer.
                    client.send_control(&ControlMessage::Refused {
                        reason: format!(
                            "{} bytes were not written to pane {pane_id}: {err}",
                            bytes.len()
                        ),
                        about: Some(Request::Input { pane_id }),
                    });
                }
                true
            }
            // Messages only a daemon sends. A client that sends one has mistaken
            // which end of the socket it is on, which is worth saying rather than
            // ignoring — but not worth dropping the connection over.
            Message::Control(control) => {
                client.send_control(&ControlMessage::Refused {
                    reason: format!(
                        "`{}` is a message the daemon sends, not one it accepts",
                        control_name(&control)
                    ),
                    about: None,
                });
                true
            }
            Message::Chunk(chunk) => {
                client.send_control(&ControlMessage::Refused {
                    reason: format!(
                        "an output frame for pane {} arrived from a client; output only travels \
                         from the daemon",
                        chunk.pane_id
                    ),
                    about: None,
                });
                true
            }
        }
    }

    fn spawn_pane(self: &Arc<Self>, client: &Arc<Client>, config: SpawnConfig) {
        let pane_id = config.pane_id.clone();
        let _gate = self.spawn_gate.lock();

        if self.registry.get(&pane_id).is_some() {
            client.send_control(&ControlMessage::Refused {
                reason: format!("pane {pane_id} is already open in this daemon"),
                about: Some(Request::Spawn { pane_id }),
            });
            return;
        }

        // Subscribed before the child exists, not after. A shell writes its prompt
        // within microseconds of `spawn` returning, and a subscription added
        // afterwards would race it — the pane would open with its first line
        // broadcast to nobody.
        client.subscribe(&pane_id);
        // The buffer is in place before the pane can produce a byte, for the same
        // reason. A backlog created after the spawn returned would begin at the
        // second thing the shell said.
        let backlog = Arc::new(Mutex::new(Backlog::new(&config, client.id)));
        self.backlogs
            .lock()
            .insert(pane_id.clone(), Arc::clone(&backlog));

        // `Weak`, because the sink is owned by the session, which is owned by the
        // registry, which is owned by the supervisor: an `Arc` here would be a
        // cycle that never frees a pane.
        let weak = Arc::downgrade(self);
        let sink: Arc<dyn Fn(PtyEvent) + Send + Sync> = Arc::new(move |event| {
            if let Some(supervisor) = weak.upgrade() {
                supervisor.on_event(event);
            }
        });

        match self.registry.spawn(config.into(), sink) {
            Ok(session) => {
                self.forget_exit(&pane_id);
                // Answered rather than left silent: a client must not have to infer
                // that a pane opened from the absence of a refusal.
                client.send_control(&ControlMessage::Panes {
                    panes: vec![self.status(&session, &backlog.lock())],
                });
            }
            Err(err) => {
                client.unsubscribe(&pane_id);
                self.backlogs.lock().remove(&pane_id);
                client.send_control(&ControlMessage::Refused {
                    reason: format!("could not open pane {pane_id}: {err}"),
                    about: Some(Request::Spawn { pane_id }),
                });
            }
        }
    }

    fn backlog_of(&self, pane_id: &PaneId) -> Option<Arc<Mutex<Backlog>>> {
        self.backlogs.lock().get(pane_id).cloned()
    }

    /// What the daemon observes of a pane it holds, with that pane's lock held.
    fn status(&self, session: &PtySession, backlog: &Backlog) -> PaneStatus {
        PaneStatus {
            pane_id: session.pane_id().clone(),
            alive: session.is_alive(),
            child: session.child_process(),
            secure_input: backlog.secure_input,
            size: Some(backlog.size),
            watchers: u32::try_from(self.subscribers(session.pane_id()).len()).ok(),
            holds: true,
        }
    }

    /// Tell a pane its size, and its model with it.
    ///
    /// Under the pane's own lock, so no output is read into the model between the two.
    fn resize(
        &self,
        client: &Client,
        pane_id: &PaneId,
        cols: u16,
        rows: u16,
    ) -> Result<(), PtyError> {
        match self.backlog_of(pane_id) {
            Some(backlog) => {
                self.resize_held(pane_id, &mut backlog.lock(), client.id, (cols, rows))
            }
            None => self.registry.resize(pane_id, cols, rows),
        }
    }

    fn resize_held(
        &self,
        pane_id: &PaneId,
        backlog: &mut Backlog,
        asker: u64,
        (cols, rows): (u16, u16),
    ) -> Result<(), PtyError> {
        self.registry.resize(pane_id, cols, rows)?;
        // Only once the pane has it: a model at a size its program was never told would
        // wrap every line in the wrong place.
        backlog.screen.resize(cols, rows);
        backlog.size = (cols, rows);
        backlog.asked.retain(|(id, _)| *id != asker);
        backlog.asked.push((asker, (cols, rows)));
        Ok(())
    }

    /// Subscribe a client to a pane it did not open, and show it what it missed.
    ///
    /// The order on the wire is the answer, then the replay, then the boundary, then
    /// whatever the pane says next. A client therefore never has to infer which side
    /// of the boundary a frame was on.
    ///
    /// All of it under the pane's own lock, which its pump holds while it broadcasts and
    /// its exit is handled under. Without that a flush landing between the subscribe and
    /// the replay would reach this client *before* output older than itself, a resize by
    /// someone else would lay the replay out for their window, and an exit landing there
    /// would be told to everybody but the client being told the pane is running.
    ///
    /// `size` is what the client will draw at, applied first so the screen is laid out
    /// for it. With several clients on one pane that is the last one to ask, which is
    /// what a [`ControlMessage::Resize`] from any of them already does.
    fn attach(&self, client: &Arc<Client>, pane_id: PaneId, size: Option<(u16, u16)>) {
        let backlog = self.backlog_of(&pane_id);
        let mut held = backlog.as_deref().map(|backlog| backlog.lock());
        // An ended pane is still in reach of an attach that took hold of it before the
        // exit was handled, and is answered below like any other finished one.
        let open = held.as_deref_mut().filter(|backlog| !backlog.ended);
        if let (Some(backlog), Some(session)) = (open, self.registry.get(&pane_id)) {
            client.subscribe(&pane_id);
            // A window that takes its pane back has drawn none of what follows yet.
            session.hold().set(client.window_hold(), false);
            let status = self.status(&session, backlog);
            let alive = status.alive;
            client.send_control(&ControlMessage::Panes {
                panes: vec![status],
            });
            if !alive {
                // Its terminal has closed and its exit has not been handled yet. There is
                // no live stream to mark the start of, and `Exited` is on its way.
                return;
            }
            if let Some(size) = size {
                // Refused only by a terminal that has just gone. The replay is still owed,
                // and the boundary says which size it is laid out for.
                let _ = self.resize_held(&pane_id, backlog, client.id, size);
            }
            let sent = replay(client, &pane_id, backlog);
            let printed = backlog.secret_printed.then(|| PtyChunk {
                signals: vec![PositionedSignal {
                    start: Some(0),
                    end: 0,
                    signal: ShellSignal::SecretPrinted,
                }],
                color_scheme_updates: backlog.color_scheme_updates,
                alternate_screen: backlog.alternate_screen,
                ..PtyChunk::plain(pane_id.clone(), Vec::new())
            });
            client.send_control(&ControlMessage::Replayed {
                pane_id,
                bytes: sent.bytes,
                missing: sent.missing,
                alternate_screen: sent.alternate_screen,
                size: backlog.size,
            });
            // Said once, to whoever was watching then, and true for as long as the pane lives: a
            // window that attaches later would wait for marks that never count (#161). After the
            // boundary, because it is about the pane now.
            if let Some(chunk) = printed {
                push_chunk(client, &chunk);
            }
            // The first live bytes, though they were written before the attach: the rest
            // of the sequence they open is still to come, and a window that treats a
            // replay differently from live output has to have both halves on one side.
            if let Some(chunk) = sent.unfinished {
                push_chunk(client, &chunk);
            }
            return;
        }
        drop(held);

        if let Some(exit_code) = self.remembered_exit(&pane_id) {
            // The pane is gone and this says why. "No such pane" would be a
            // different claim — that it never ran — and a client cannot tell the
            // two apart from a refusal.
            client.send_control(&ControlMessage::Panes {
                panes: vec![PaneStatus {
                    pane_id: pane_id.clone(),
                    alive: false,
                    child: None,
                    secure_input: false,
                    size: None,
                    watchers: None,
                    holds: true,
                }],
            });
            // No boundary here, and none is owed. A boundary marks where a replay
            // stops and a live stream starts, and this attach subscribed to nothing:
            // the pane has finished, and `Exited` is the whole of the answer. A
            // client already has to handle an attach that yields no replay, because
            // one for a pane the daemon has never heard of is refused.
            client.send_control(&ControlMessage::Exited { pane_id, exit_code });
            return;
        }

        client.send_control(&ControlMessage::Refused {
            reason: format!("pane {pane_id} is not open in this daemon"),
            about: Some(Request::Attach { pane_id }),
        });
    }

    fn close_pane(&self, client: &Arc<Client>, pane_id: PaneId) {
        if self.registry.get(&pane_id).is_none() {
            client.send_control(&ControlMessage::Refused {
                reason: format!("pane {pane_id} is not open in this daemon"),
                about: Some(Request::Close { pane_id }),
            });
            return;
        }
        // No acknowledgement on success, on purpose. Killing the child ends the
        // PTY, the pump reports the exit, and every subscriber is told the same way
        // it would be told about a pane that exited on its own.
        if let Err(err) = self.registry.close(&pane_id) {
            client.send_control(&ControlMessage::Refused {
                reason: format!("could not close pane {pane_id}: {err}"),
                about: Some(Request::Close { pane_id }),
            });
        }
    }

    /// Called on the pane's pump thread for every event a session produces.
    fn on_event(&self, event: PtyEvent) {
        match event {
            PtyEvent::Chunk(chunk) => {
                // Shared rather than cloned: the backlog keeps this chunk and the
                // broadcast reads it, and a pane's whole output would otherwise be
                // copied once per flush for the buffer's sake alone.
                let chunk = Arc::new(chunk);
                match self.backlog_of(&chunk.pane_id) {
                    // Held across both, not merely across the record: an `Attach` that
                    // slotted its replay between the two would send this chunk twice.
                    // Sent before it is recorded, so nobody watching waits for the
                    // model to read it.
                    Some(backlog) => {
                        let mut held = backlog.lock();
                        self.broadcast(&chunk);
                        held.record(&chunk);
                    }
                    // A pane with no buffer is one already reaped. Still broadcast:
                    // a subscriber that has not yet been told about the exit is owed
                    // the last thing the pane said.
                    None => self.broadcast(&chunk),
                }
            }
            PtyEvent::SecureInput { pane_id, active } => {
                // Under the pane's lock, so an `Attach` racing this transition is either
                // answered with it or subscribed in time to be told. A pane that has
                // ended is reading nothing, whatever its watcher last saw.
                let Some(backlog) = self.backlog_of(&pane_id) else {
                    return;
                };
                let mut held = backlog.lock();
                if held.ended {
                    return;
                }
                held.secure_input = active;
                for client in self.subscribers(&pane_id) {
                    client.send_control(&ControlMessage::SecureInput {
                        pane_id: pane_id.clone(),
                        active,
                    });
                }
            }
            PtyEvent::Exited { pane_id, exit_code } => {
                // A child can exit before `spawn_pane` has stored its session (#363).
                // Without the gate this could reap before that store, leaving a dead
                // session in the registry, or record the exit before `spawn_pane`'s
                // `forget_exit` erased it, so a later attach was told the pane never ran.
                let _gate = self.spawn_gate.lock();
                let backlog = self.backlog_of(&pane_id);
                // The whole of the exit is one step to an attach. See `attach`.
                let mut held = backlog.as_deref().map(|backlog| backlog.lock());
                if let Some(backlog) = held.as_deref_mut() {
                    backlog.ended = true;
                }
                self.record_exit(pane_id.clone(), exit_code);
                // An attach by anyone who has heard `Exited` finds the pane finished and
                // is owed no boundary (#503). Only this pane's own session: another whose
                // terminal has closed is still owed its own exit, and dropping it can wait
                // on that pane's child.
                self.registry.reap_pane(&pane_id);
                // The fact of the exit outlives the session, but the output does
                // not: a finished pane's screen and bytes would hold well over a MiB per
                // remembered exit, hundreds of them for a daemon at its cap.
                self.backlogs.lock().remove(&pane_id);
                for client in self.subscribers(&pane_id) {
                    client.send_control(&ControlMessage::Exited {
                        pane_id: pane_id.clone(),
                        exit_code,
                    });
                }
            }
        }
    }

    /// Send one chunk to everything subscribed to its pane.
    fn broadcast(&self, chunk: &Arc<PtyChunk>) {
        let subscribers = self.subscribers(&chunk.pane_id);
        // Nothing attached: the bytes have already gone to the backlog, and there is
        // nobody to frame them for. Checked before encoding so a detached daemon
        // does no protocol work per flush.
        if subscribers.is_empty() {
            return;
        }
        // Gone for a pane already reaped, which has nothing more to say, and for one not yet
        // stored, whose next flush finds it.
        let hold = self.registry.get(&chunk.pane_id).map(|pane| pane.hold());
        let mut wire = Vec::new();
        match encode_chunk(chunk, &mut wire) {
            Ok(()) => {
                // Encoded once and shared: one flush of a busy pane can go to
                // several connections, and none of them modifies it.
                let frame = Arc::new(wire);
                for client in subscribers {
                    client.push_live(frame.clone(), hold.as_ref());
                }
            }
            Err(err) => {
                // The protocol writes one frame per chunk and never re-splits one,
                // because every offset the chunk carries indexes its own bytes. So a
                // chunk too large to frame cannot be delivered in pieces — the
                // subscribers are told they have lost output instead of being left
                // with a gap.
                for client in subscribers {
                    client.refuse_and_close(format!(
                        "pane {} produced {} bytes in one batch, which does not fit a frame: \
                         {err}",
                        chunk.pane_id,
                        chunk.bytes.len()
                    ));
                }
            }
        }
    }

    // ------------------------------------------------------------------- panes

    fn pane_statuses(&self) -> Vec<PaneStatus> {
        let mut panes: Vec<PaneStatus> = self
            .registry
            .pane_ids()
            .into_iter()
            .filter_map(|pane_id| {
                let session = self.registry.get(&pane_id)?;
                let backlog = self.backlog_of(&pane_id)?;
                let status = self.status(&session, &backlog.lock());
                Some(status)
            })
            .collect();

        // A pane that exited a moment ago is briefly in both places: the exit is
        // recorded before the session is reaped. Listing it twice would make a
        // client's count wrong.
        for (pane_id, _) in self.exits.lock().iter() {
            if !panes.iter().any(|pane| &pane.pane_id == pane_id) {
                panes.push(PaneStatus {
                    pane_id: pane_id.clone(),
                    alive: false,
                    child: None,
                    secure_input: false,
                    size: None,
                    watchers: None,
                    holds: true,
                });
            }
        }
        panes
    }

    fn record_exit(&self, pane_id: PaneId, exit_code: Option<i32>) {
        let mut exits = self.exits.lock();
        exits.retain(|(known, _)| known != &pane_id);
        exits.push_back((pane_id, exit_code));
        while exits.len() > REMEMBERED_EXITS {
            exits.pop_front();
        }
    }

    /// The recorded status of a finished pane: `Some(None)` for one that was
    /// killed and so has no status of its own.
    fn remembered_exit(&self, pane_id: &PaneId) -> Option<Option<i32>> {
        self.exits
            .lock()
            .iter()
            .find(|(known, _)| known == pane_id)
            .map(|(_, exit_code)| *exit_code)
    }

    /// What a pane holds, watched without holding it.
    #[cfg(test)]
    pub(super) fn backlog(&self, pane_id: &PaneId) -> Option<Weak<Mutex<Backlog>>> {
        self.backlogs.lock().get(pane_id).map(Arc::downgrade)
    }

    /// Drop the record for a pane id that has been opened again.
    fn forget_exit(&self, pane_id: &PaneId) {
        self.exits.lock().retain(|(known, _)| known != pane_id);
    }
}

impl Drop for Supervisor {
    fn drop(&mut self) {
        // Without this the accept thread would sit in `accept` on a socket file
        // nothing will ever connect to, holding the listener open for the life of
        // the process.
        self.shutdown();
    }
}

/// Narrow the socket to its owner.
///
/// Set explicitly rather than left to the process umask, which on a default macOS
/// or Linux install leaves a new file reachable by every other account.
fn set_owner_only(path: &Path) -> std::io::Result<()> {
    use std::os::unix::fs::PermissionsExt;
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600))
}

// ---------------------------------------------------------- one daemon per socket

/// Where the single-instance lock for a socket lives.
///
/// Derived from the socket path rather than named separately, so a lock and the
/// socket it guards cannot be paired wrongly: one determines the other, and a second
/// socket in the same directory gets a second lock without anyone deciding anything.
pub fn lock_path(socket: &Path) -> PathBuf {
    let mut name = socket.as_os_str().to_os_string();
    name.push(".lock");
    PathBuf::from(name)
}

/// The process id of the daemon serving `socket`, if a daemon is serving it.
///
/// The lock is the evidence, not the file. A pid written into a file records what a
/// process once intended and survives it dying; a `flock` nobody else can take is a
/// process alive enough to still be holding it. So this asks for the lock first and
/// reads the pid only once the lock has been refused.
///
/// `None` covers three cases that a caller need not tell apart — no lock file, a lock
/// nobody holds, and a lock file with nothing readable in it — because all three mean
/// the same thing: nothing here is serving that socket.
pub fn running_daemon_pid(socket: &Path) -> Option<u32> {
    let path = lock_path(socket);
    let file = File::open(&path).ok()?;
    // Shared, so two askers at one moment do not take each other for a daemon.
    // SAFETY: as `try_lock_exclusive`.
    if unsafe { libc::flock(file.as_raw_fd(), libc::LOCK_SH | libc::LOCK_NB) } == 0 {
        // Released at once. Closing the file would do it anyway, but a lock held for
        // even the length of this function is one a daemon starting alongside us
        // would be refused by, and this call is supposed to observe the daemon rather
        // than get in its way.
        let _ = unlock(&file);
        return None;
    }
    std::fs::read_to_string(&path).ok()?.trim().parse().ok()
}

/// Take the lock for `socket`, and record which process holds it.
///
/// The lock file is created and never removed. Unlinking it would be the classic way
/// to lose the mutual exclusion it provides: a daemon starting while another is
/// exiting would open the file, the other would unlink that same inode, and the next
/// one along would create a *new* file and lock that instead — two daemons, each
/// holding a lock, neither on the same object. An empty file per socket is cheaper
/// than that failure.
fn take_instance_lock(socket: &Path) -> Result<File, SupervisorError> {
    use std::os::unix::fs::OpenOptionsExt;
    let path = lock_path(socket);
    let mut file = std::fs::OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .mode(0o600)
        .open(&path)
        .map_err(|source| SupervisorError::Lock {
            path: path.clone(),
            source,
        })?;

    if try_lock_exclusive(&file).is_err() {
        return Err(SupervisorError::AlreadyRunning(socket.to_path_buf()));
    }

    // Written under the lock, so what `running_daemon_pid` reads back is always the
    // pid of whoever currently holds it. Truncated first: a shorter pid than the last
    // one would otherwise leave that one's trailing digits behind.
    file.set_len(0)
        .and_then(|()| {
            use std::io::Seek;
            file.rewind()?;
            writeln!(file, "{}", std::process::id())?;
            file.flush()
        })
        .map_err(|source| SupervisorError::Lock { path, source })?;

    Ok(file)
}

fn try_lock_exclusive(file: &File) -> std::io::Result<()> {
    // SAFETY: `flock` reads a file descriptor and two flag bits and touches nothing
    // else. The descriptor is valid for as long as `file` is borrowed here.
    let rc = unsafe { libc::flock(file.as_raw_fd(), libc::LOCK_EX | libc::LOCK_NB) };
    if rc == 0 {
        Ok(())
    } else {
        Err(std::io::Error::last_os_error())
    }
}

fn unlock(file: &File) -> std::io::Result<()> {
    // SAFETY: as above.
    let rc = unsafe { libc::flock(file.as_raw_fd(), libc::LOCK_UN) };
    if rc == 0 {
        Ok(())
    } else {
        Err(std::io::Error::last_os_error())
    }
}

// -------------------------------------------------------- what a pane can replay

/// What a client attaching to a pane in the alternate screen is told when there is no
/// [`Screen`] to send it.
///
/// Refusing to replay is the honest answer rather than a limitation being made the
/// best of. The bytes that drew a full-screen program's window are cursor moves and
/// partial repaints against a screen that is not there, and replaying an arbitrary
/// suffix of them paints something the program never drew. Worse, the `1049h` that
/// entered the alternate screen can be evicted while the `1049l` that leaves it has
/// not happened yet, which leaves a freshly opened terminal stuck in a screen nothing
/// will take it out of.
const ALTERNATE_SCREEN_REPLAY: &str =
    "this pane is on the alternate screen, and nothing was replayed, because what draws one \
     is not kept: a screen cannot be rebuilt from an arbitrary part of the output that drew it";

/// One pane's screen and recent output, kept so a client attaching later is not shown a
/// pane that is live and blank.
///
/// The screen is what a client is sent. The output is what it is sent when there is no
/// screen, and is kept for every pane whether or not it will be needed: a model that
/// fails does it at the attach, too late to start keeping anything.
///
/// Whole chunks, never a cut one. Every offset a [`PtyChunk`] carries indexes its
/// own bytes, so trimming one to fit the cap would leave a signal pointing past the
/// end of what it describes — the defect `protocol.rs` refuses to reintroduce a
/// layer down. Dropping the oldest chunk entire also keeps the replay a *suffix* of
/// what the pane wrote, and a suffix is the only shape that is safe: a gap in the
/// middle would paint a screen that never existed.
pub(super) struct Backlog {
    screen: Screen,
    /// How the pane was opened to measure text, and how it did where `chunks` begins, for a
    /// replay from them. `None` until something has said.
    graphemes: bool,
    measured: Option<bool>,
    /// The columns and rows the pane has.
    size: (u16, u16),
    /// The size each connection last asked for, the latest last. Only those still connected.
    asked: Vec<(u64, (u16, u16))>,
    /// Whether the program is reading input it does not echo.
    secure_input: bool,
    /// The shell printed the secret it signs its marks with, so none of them counts any more.
    secret_printed: bool,
    /// The exit has been handled, and nothing more will be said about this pane.
    ended: bool,
    /// Whether the program had asked for colour-scheme reports at the last chunk.
    color_scheme_updates: bool,
    /// Whether the last chunk ended inside a marker.
    in_marker: bool,
    chunks: VecDeque<Arc<PtyChunk>>,
    /// Output bytes across `chunks`, tracked rather than summed: this is checked
    /// once per flush, on the pane's own pump thread.
    bytes: usize,
    /// Whether the pane held the alternate screen at the last chunk.
    alternate_screen: bool,
    /// Output bytes dropped to keep `bytes` under the cap.
    evicted: u64,
    /// Output bytes not kept because a full-screen program was drawing.
    full_screen: u64,
}

impl Backlog {
    fn new(config: &SpawnConfig, opener: u64) -> Self {
        let (cols, rows) = (config.cols, config.rows);
        Self {
            screen: Screen::new(cols, rows, config.graphemes),
            graphemes: config.graphemes,
            measured: config.graphemes.then_some(true),
            size: (cols, rows),
            asked: vec![(opener, (cols, rows))],
            secure_input: false,
            secret_printed: false,
            ended: false,
            color_scheme_updates: false,
            in_marker: false,
            chunks: VecDeque::new(),
            bytes: 0,
            alternate_screen: false,
            evicted: 0,
            full_screen: 0,
        }
    }

    /// Take one chunk, on the pane's pump thread.
    fn record(&mut self, chunk: &Arc<PtyChunk>) {
        self.screen.feed(&chunk.bytes);
        self.color_scheme_updates = chunk.color_scheme_updates;
        self.in_marker = chunk.pending_marker != PendingMarker::None;
        self.secret_printed |= chunk
            .signals
            .iter()
            .any(|at| at.signal == ShellSignal::SecretPrinted);
        let bytes = chunk.bytes.len();
        // Read from the mode changes rather than inferred from the end state,
        // because a chunk that enters *and* leaves the alternate screen ends where
        // it started and is still a chunk whose bytes only make sense together.
        let changes_screen = chunk
            .mode_changes
            .iter()
            .any(|change| change.mode == PrivateMode::AlternateScreen);
        self.alternate_screen = chunk.alternate_screen;

        if changes_screen {
            // The screen changed inside these bytes, and the buffer cannot say
            // where: the offsets it has describe markers, not this. So the chunk
            // goes whole and takes everything before it, which is output belonging
            // to a screen that is no longer the one on display.
            self.full_screen += self.bytes as u64 + bytes as u64;
            self.forget();
            self.follow_widths(&chunk.bytes);
            return;
        }
        if self.alternate_screen {
            // Kept out rather than kept and withheld: see `ALTERNATE_SCREEN_REPLAY`.
            self.full_screen += bytes as u64;
            self.follow_widths(&chunk.bytes);
            return;
        }
        if bytes > MAX_REPLAY_BYTES {
            // One batch larger than the whole buffer. Nothing older can survive
            // alongside it, and half of it is not a thing that can be sent.
            self.evicted += self.bytes as u64 + bytes as u64;
            self.forget();
            self.follow_widths(&chunk.bytes);
            return;
        }

        self.chunks.push_back(Arc::clone(chunk));
        self.bytes += bytes;
        while self.bytes > MAX_REPLAY_BYTES {
            let Some(old) = self.chunks.pop_front() else {
                break;
            };
            self.follow_widths(&old.bytes);
            self.bytes -= old.bytes.len();
            self.evicted += old.bytes.len() as u64;
        }
    }

    /// What a client attaching now would be sent, oldest first.
    fn replayable(&self) -> impl Iterator<Item = &Arc<PtyChunk>> {
        // Nothing while a full-screen program holds the pane. The buffer is already
        // empty in that state; iterating it anyway would make that an accident
        // rather than the rule.
        let held = self.alternate_screen;
        self.chunks.iter().filter(move |_| !held)
    }

    /// Why the replay is less than everything the pane has written, if it is.
    ///
    /// Composed from what was observed at the time each loss happened, not guessed
    /// at now: "bytes are gone" and "this is why they are gone" are two claims, and
    /// one message that inferred the second from the first would be inventing it.
    fn missing(&self) -> Option<String> {
        if self.alternate_screen {
            return Some(ALTERNATE_SCREEN_REPLAY.to_string());
        }
        let mut reasons = Vec::new();
        if self.evicted > 0 {
            reasons.push(format!(
                "{} earlier bytes are past the {} KiB the daemon keeps for each pane, so what was \
                 replayed may begin part-way through a line or an escape sequence",
                self.evicted,
                MAX_REPLAY_BYTES / 1024
            ));
        }
        if self.full_screen > 0 {
            reasons.push(format!(
                "{} bytes were written while this pane was on the alternate screen and were not \
                 kept",
                self.full_screen
            ));
        }
        (!reasons.is_empty()).then(|| reasons.join("; "))
    }

    /// Follow mode 2027 through bytes a replay will not hold.
    ///
    /// shortcut: one cut across two chunks, or set among other modes, is missed; read it in the
    /// scanner if a pane without a model is ever common.
    fn follow_widths(&mut self, bytes: &[u8]) {
        // From the end and by the escape, because this is every byte a busy pane writes.
        let escapes = (0..bytes.len()).rev().filter(|at| bytes[*at] == 0x1b);
        let said = escapes.map(|at| &bytes[at..]).find_map(|from| {
            if from.starts_with(GRAPHEMES_ON) {
                Some(true)
            } else if from.starts_with(b"\x1b[?2027l") {
                Some(false)
            } else {
                from.starts_with(b"\x1bc").then_some(self.graphemes)
            }
        });
        self.measured = said.or(self.measured);
    }

    /// What a replay from bytes opens with: how the pane was opened, then how it measured where
    /// they begin. Nothing for a pane that nothing was ever said in.
    fn widths(&self) -> Vec<u8> {
        let mut now = self.measured;
        for chunk in &self.chunks {
            if chunk.bytes.windows(7).any(|at| at == b"\x1b[?2027") {
                now = now.or(Some(self.graphemes));
            }
        }
        let Some(now) = now else { return Vec::new() };
        let word = |on: bool| format!("\x1b[?2027{}", if on { 'h' } else { 'l' });
        (word(self.graphemes) + &word(now)).into_bytes()
    }

    fn forget(&mut self) {
        for chunk in std::mem::take(&mut self.chunks) {
            self.follow_widths(&chunk.bytes);
        }
        self.bytes = 0;
    }
}

/// What one attach was sent ahead of its boundary, and what it is owed after it.
#[derive(Default)]
struct Sent {
    bytes: u64,
    missing: Option<String>,
    alternate_screen: bool,
    unfinished: Option<PtyChunk>,
}

/// Queue a pane as it stands for one client, and say what that did not carry.
///
/// Called with the pane's backlog lock held, so nothing the pane produces can slip
/// in between two replayed chunks.
fn replay(client: &Arc<Client>, pane_id: &PaneId, backlog: &Backlog) -> Sent {
    match backlog.screen.replay() {
        Ok(screen) => replay_screen(client, pane_id, backlog, screen),
        Err(why) => replay_bytes(client, pane_id, backlog, why),
    }
}

/// Queue the pane's screen, in pieces a frame can hold.
///
/// No piece carries a signal or a mode change. Those are statements about what a program
/// did, already made once to whoever was watching, and these bytes are the daemon's.
fn replay_screen(
    client: &Arc<Client>,
    pane_id: &PaneId,
    backlog: &Backlog,
    screen: ScreenReplay,
) -> Sent {
    let chunk = |bytes: &[u8]| PtyChunk {
        alternate_screen: screen.alternate,
        color_scheme_updates: backlog.color_scheme_updates,
        ..PtyChunk::plain(pane_id.clone(), bytes.to_vec())
    };
    for piece in screen.bytes.chunks(SCREEN_PIECE_BYTES) {
        push_chunk(client, &chunk(piece));
    }
    let unfinished = (!screen.unfinished.is_empty()).then(|| {
        let mut chunk = chunk(&screen.unfinished);
        if backlog.in_marker {
            // The marker's end is in the next chunk, which will say it began in an
            // earlier one. This is that one, and it holds nothing else.
            chunk.pending_marker = PendingMarker::StartedAt(0);
        }
        chunk
    });
    Sent {
        bytes: screen.bytes.len() as u64,
        missing: screen.missing,
        alternate_screen: screen.alternate,
        unfinished,
    }
}

/// Queue the pane's recent bytes, for want of its screen. `why` is what became of the
/// screen, where something did.
fn replay_bytes(
    client: &Arc<Client>,
    pane_id: &PaneId,
    backlog: &Backlog,
    why: Option<String>,
) -> Sent {
    let mut bytes = 0u64;
    let mut unframed = 0u64;
    // Not in `bytes` until the reasons are made: it is none of the pane's output.
    let widths = backlog.widths();
    if !widths.is_empty() {
        push_chunk(client, &PtyChunk::plain(pane_id.clone(), widths.clone()));
    }
    for chunk in backlog.replayable() {
        let mut wire = Vec::new();
        match encode_chunk(chunk, &mut wire) {
            Ok(()) => {
                bytes += chunk.bytes.len() as u64;
                client.push(Arc::new(wire));
            }
            // Unreachable while `MAX_REPLAY_BYTES` stays two orders of magnitude
            // under a frame's cap, and counted rather than skipped even so: a replay
            // with a hole in it that claimed to be whole is precisely the pane that
            // looks live and is not.
            Err(_) => unframed += chunk.bytes.len() as u64,
        }
    }

    let reasons = [
        why.map(|why| {
            let instead = match bytes {
                0 => "and has no output to replay instead",
                _ => "so its most recent output was replayed instead",
            };
            format!("the daemon could not rebuild this pane's screen ({why}), {instead}")
        }),
        backlog.missing(),
        (unframed > 0)
            .then(|| format!("{unframed} buffered bytes could not be framed and were not sent")),
    ];
    let reasons: Vec<String> = reasons.into_iter().flatten().collect();
    Sent {
        bytes: bytes + widths.len() as u64,
        missing: (!reasons.is_empty()).then(|| reasons.join("; ")),
        ..Sent::default()
    }
}

/// Queue one chunk the daemon made itself. One that will not frame hangs up, as
/// [`Supervisor::broadcast`] does, because the rest would be drawn without it.
fn push_chunk(client: &Arc<Client>, chunk: &PtyChunk) {
    let mut wire = Vec::new();
    match encode_chunk(chunk, &mut wire) {
        Ok(()) => client.push(Arc::new(wire)),
        Err(err) => client.refuse_and_close(format!(
            "part of pane {}'s screen does not fit a frame: {err}",
            chunk.pane_id
        )),
    }
}

// ------------------------------------------------------------------- one client

/// One connection, from the supervisor's side.
struct Client {
    id: u64,
    /// Kept only to hang up with. A connection is closed by shutting the socket
    /// down, because both of its threads are otherwise blocked in calls that
    /// nothing else ends.
    stream: UnixStream,
    /// Panes whose output this connection has asked for.
    panes: Mutex<HashSet<PaneId>>,
    outbox: Mutex<Outbox>,
    wake: Condvar,
}

/// A frame, and the pane that printed it where that can be made to wait.
type Queued = (Arc<Vec<u8>>, Option<Arc<Hold>>);

struct Outbox {
    queued: VecDeque<Queued>,
    /// Bytes across `queued`, tracked rather than summed: the check runs on the
    /// pump thread once per flush.
    bytes: usize,
    /// Nothing more will be queued. The writer sends what is left and hangs up.
    closing: bool,
    /// The panes with output in `queued`, and the ones waiting for this connection to catch up.
    live: Vec<Live>,
    /// When the writer last took something, or last had nothing to take.
    moved: Instant,
}

struct Live {
    hold: Arc<Hold>,
    bytes: usize,
    waits: bool,
}

impl Outbox {
    fn new() -> Self {
        Self {
            queued: VecDeque::new(),
            bytes: 0,
            closing: false,
            live: Vec::new(),
            moved: Instant::now(),
        }
    }

    /// Let the panes that waited for this connection go on.
    fn caught_up(&mut self, who: u64) {
        for pane in self.live.iter_mut().filter(|pane| pane.waits) {
            pane.hold.set(who, false);
            pane.waits = false;
        }
        self.live.retain(|pane| pane.bytes > 0);
    }

    /// The next frame to write, and the panes that go on for it.
    fn take(&mut self, who: u64) -> Option<Arc<Vec<u8>>> {
        let (frame, hold) = self.queued.pop_front()?;
        self.bytes = self.bytes.saturating_sub(frame.len());
        self.moved = Instant::now();
        if let Some(at) = hold.and_then(|hold| self.of(&hold)) {
            self.live[at].bytes -= frame.len();
            if self.live[at].bytes == 0 && !self.live[at].waits {
                self.live.swap_remove(at);
            }
        }
        if self.bytes <= CAUGHT_UP_BYTES {
            self.caught_up(who);
        }
        Some(frame)
    }

    fn of(&self, hold: &Arc<Hold>) -> Option<usize> {
        self.live
            .iter()
            .position(|pane| Arc::ptr_eq(&pane.hold, hold))
    }
}

impl Client {
    /// Who holds a pane for this connection's window, and who for its queue. Apart, because one
    /// catching up says nothing of the other.
    fn window_hold(&self) -> u64 {
        self.id * 2
    }

    fn queue_hold(&self) -> u64 {
        self.id * 2 + 1
    }

    fn subscribes_to(&self, pane_id: &PaneId) -> bool {
        self.panes.lock().contains(pane_id)
    }

    fn subscribe(&self, pane_id: &PaneId) {
        self.panes.lock().insert(pane_id.clone());
    }

    fn unsubscribe(&self, pane_id: &PaneId) {
        self.panes.lock().remove(pane_id);
    }

    fn send_control(&self, message: &ControlMessage) {
        let mut wire = Vec::new();
        if encode_control(message, &mut wire).is_err() {
            // Only an implausibly large message can fail to encode here, and the
            // client is still owed the news that its answer is not coming.
            self.refuse_and_close(
                "the daemon could not encode its own reply, and closed this connection rather \
                 than leave the request unanswered"
                    .to_string(),
            );
            return;
        }
        self.push(Arc::new(wire));
    }

    /// Queue bytes for the writer thread. Never blocks: this runs on a pane's pump.
    fn push(&self, frame: Arc<Vec<u8>>) {
        self.push_live(frame, None);
    }

    /// [`Client::push`] for what a pane prints, whose program `hold` can make wait.
    ///
    /// Held under the outbox's own lock, so the writer cannot empty the queue between the look
    /// and the hold and leave a pane waiting for nothing.
    fn push_live(&self, frame: Arc<Vec<u8>>, hold: Option<&Arc<Hold>>) {
        let behind = {
            let mut out = self.outbox.lock();
            if out.closing {
                return;
            }
            if out.queued.is_empty() {
                out.moved = Instant::now();
            }
            let bytes = out.bytes + frame.len();
            if bytes > BEHIND_BYTES && out.moved.elapsed() > STOPPED_READING {
                format!("stopped reading for {} seconds", STOPPED_READING.as_secs())
            } else if bytes > MAX_CLIENT_BACKLOG_BYTES {
                format!(
                    "fell more than {} MiB behind",
                    MAX_CLIENT_BACKLOG_BYTES / (1024 * 1024)
                )
            } else {
                out.bytes = bytes;
                if let Some(hold) = hold {
                    let at = out.of(hold).unwrap_or_else(|| {
                        out.live.push(Live {
                            hold: Arc::clone(hold),
                            bytes: 0,
                            waits: false,
                        });
                        out.live.len() - 1
                    });
                    let pane = &mut out.live[at];
                    pane.bytes += frame.len();
                    if bytes > BEHIND_BYTES && pane.bytes > BUSY_BYTES {
                        hold.set(self.queue_hold(), true);
                        pane.waits = true;
                    }
                }
                out.queued.push_back((frame, hold.cloned()));
                drop(out);
                self.wake.notify_one();
                return;
            }
        };
        self.refuse_and_close(format!(
            "this connection {behind} and was closed; the output it had not read is gone"
        ));
    }

    /// Discard the backlog, say why, and hang up once the reason is on the wire.
    ///
    /// The backlog goes because the connection is ending: writing a prefix of what
    /// the pane produced and then stopping would hand the client something that
    /// looks like the whole of it.
    fn refuse_and_close(&self, reason: String) {
        {
            let mut out = self.outbox.lock();
            if out.closing {
                return;
            }
            out.queued.clear();
            out.bytes = 0;
            out.live.iter_mut().for_each(|pane| pane.bytes = 0);
            out.caught_up(self.queue_hold());
            let mut wire = Vec::new();
            // About the connection, which is what is ending.
            let refusal = ControlMessage::Refused {
                reason,
                about: None,
            };
            if encode_control(&refusal, &mut wire).is_ok() {
                out.bytes = wire.len();
                out.queued.push_back((Arc::new(wire), None));
            }
            out.closing = true;
        }
        self.wake.notify_all();
    }

    /// Stop queueing. Whatever is already queued is still written.
    fn close(&self) {
        self.outbox.lock().closing = true;
        self.wake.notify_all();
    }

    fn is_closing(&self) -> bool {
        self.outbox.lock().closing
    }
}

// ------------------------------------------------------------------- the threads

fn accept_loop(listener: UnixListener, supervisor: Weak<Supervisor>) {
    for stream in listener.incoming() {
        let Ok(stream) = stream else { break };
        let Some(supervisor) = supervisor.upgrade() else {
            break;
        };
        if supervisor.stopping.load(Ordering::SeqCst) {
            // This is the connection `shutdown` made to wake us, or one that
            // arrived alongside it. Either way there is nothing left to serve.
            break;
        }
        if supervisor.register(stream).is_err() {
            // Out of threads. Nothing can be said on a connection with no writer,
            // so it is dropped rather than left half-served.
            continue;
        }
    }
}

fn read_loop(supervisor: Weak<Supervisor>, client: Arc<Client>, mut stream: UnixStream) {
    let mut decoder = Decoder::new();
    let mut buf = vec![0u8; CLIENT_READ_BUF];
    // Whether this connection has stated its protocol version yet.
    let mut greeted = false;

    'reading: loop {
        let read = match stream.read(&mut buf) {
            Ok(0) => break,
            Ok(read) => read,
            Err(err) if err.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(_) => break,
        };
        decoder.feed(&buf[..read]);

        loop {
            match decoder.next_message() {
                Ok(Some(message)) => {
                    let Some(supervisor) = supervisor.upgrade() else {
                        break 'reading;
                    };
                    if !supervisor.handle(&client, &mut greeted, message) {
                        break 'reading;
                    }
                }
                Ok(None) => break,
                Err(err) => {
                    // Not resynchronised. Everything after a byte that cannot start
                    // a message is at an unknown offset, and guessing would
                    // eventually deliver a fragment of one keystroke as another.
                    client.refuse_and_close(format!(
                        "the daemon could not read this connection and closed it: {err}"
                    ));
                    break 'reading;
                }
            }
        }
    }

    if let Some(supervisor) = supervisor.upgrade() {
        supervisor.unregister(&client);
    }
    // The read half is finished either way. The write half stays open until the
    // writer has flushed the refusal it may still owe — hanging up here would
    // close a connection with the explanation still in its queue.
    let _ = stream.shutdown(Shutdown::Read);
    if !client.is_closing() {
        client.close();
    }
}

fn write_loop(supervisor: Weak<Supervisor>, client: Arc<Client>, mut stream: UnixStream) {
    loop {
        let next = {
            let mut out = client.outbox.lock();
            loop {
                if let Some(frame) = out.take(client.queue_hold()) {
                    break Some(frame);
                }
                if out.closing {
                    break None;
                }
                client.wake.wait(&mut out);
            }
        };
        let Some(frame) = next else { break };
        // In pieces, so that a reader which is slow with one large frame is seen to read.
        let sent = frame.chunks(WRITE_PIECE).try_for_each(|piece| {
            stream.write_all(piece)?;
            client.outbox.lock().moved = Instant::now();
            Ok::<_, std::io::Error>(())
        });
        if sent.is_err() {
            break;
        }
    }

    let _ = stream.flush();
    if let Some(supervisor) = supervisor.upgrade() {
        supervisor.unregister(&client);
    }
    // Everything this connection was owed has been written, so the far end gets
    // end-of-stream rather than a connection that simply stops answering.
    let _ = client.stream.shutdown(Shutdown::Both);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::daemon::DaemonClient;
    use crate::pty::PtyConfig;
    use std::time::{Duration, Instant};

    fn until(what: &str, mut done: impl FnMut() -> bool) {
        let deadline = Instant::now() + Duration::from_secs(20);
        while !done() {
            assert!(Instant::now() < deadline, "{what} did not happen");
            std::thread::sleep(Duration::from_millis(5));
        }
    }

    /// The race #363 met under load, made to happen every time: the child exits while
    /// its spawn is still storing the session. Holding the registry stops `spawn_pane`
    /// just before that store, and the child, its pump and (before the fix) the pump's
    /// whole exit handling run meanwhile. The answer then says the pane is not running,
    /// its status still reaches the sink, a later attach is told that status, and no dead
    /// session is left behind.
    #[test]
    fn a_child_that_exits_before_its_spawn_is_answered_still_reports_its_status() {
        let dir = tempfile::tempdir().unwrap();
        let socket = dir.path().join("d.sock");
        let supervisor = Supervisor::bind(&socket).unwrap();
        let client = DaemonClient::connect(&socket).unwrap();
        let pane = PaneId::from("pane_gone_before_answer");

        let (tx, rx) = std::sync::mpsc::channel();
        let sink: Arc<dyn Fn(PtyEvent) + Send + Sync> = Arc::new(move |event| {
            if let PtyEvent::Exited { exit_code, .. } = event {
                let _ = tx.send(exit_code);
            }
        });
        let held = supervisor.registry.hold_back();
        let spawning = {
            let client = Arc::clone(&client);
            let config = PtyConfig::command(
                pane.clone(),
                "/bin/sh",
                vec!["-c".into(), "exit 3".into()],
                Some(std::env::temp_dir().display().to_string()),
            );
            std::thread::spawn(move || client.spawn(config, sink))
        };
        // Long enough for `exit 3` and its pump to finish on any machine. Only how the
        // daemon used to fail depends on it: with the fix, the exit is handled after the
        // spawn whenever the child ends.
        std::thread::sleep(Duration::from_millis(500));
        drop(held);

        let status = spawning.join().unwrap().expect("the spawn was refused");
        assert!(
            !status.alive,
            "the child had already exited when the spawn was answered"
        );
        assert_eq!(
            rx.recv_timeout(Duration::from_secs(20)),
            Ok(Some(3)),
            "the status never reached the sink"
        );
        until("the finished pane being reaped", || {
            supervisor.pane_ids().is_empty()
        });
        assert_eq!(supervisor.remembered_exit(&pane), Some(Some(3)));
    }

    /// What one attach was given, in the order its client was told it.
    #[derive(Debug, PartialEq, Clone, Copy)]
    enum Told {
        Replayed,
        Exited,
        Secure(bool),
    }

    type Attached = (PaneStatus, Arc<DaemonClient>);

    /// Attach on a thread of its own.
    fn attaching(
        client: Arc<DaemonClient>,
        pane: &PaneId,
    ) -> (std::thread::JoinHandle<Attached>, Arc<Mutex<Vec<Told>>>) {
        let told = Arc::new(Mutex::new(Vec::new()));
        let (events, ends) = (Arc::clone(&told), Arc::clone(&told));
        let pane = pane.clone();
        let attach = std::thread::spawn(move || {
            let status = client
                .attach(
                    &pane,
                    None,
                    Arc::new(move |event| match event {
                        PtyEvent::Exited { .. } => events.lock().push(Told::Exited),
                        PtyEvent::SecureInput { active, .. } => {
                            events.lock().push(Told::Secure(active))
                        }
                        PtyEvent::Chunk(_) => {}
                    }),
                    Box::new(move |_| ends.lock().push(Told::Replayed)),
                )
                .unwrap();
            (status, client)
        });
        (attach, told)
    }

    /// A pane that runs `script`, says so by making `pane.ready` in `dir`, and ends in
    /// silence when `pane.go` is written to: a key would be echoed, and an exit behind
    /// output is held up by it.
    fn opened(socket: &Path, pane: &PaneId, script: &str) -> Arc<DaemonClient> {
        let client = DaemonClient::connect(socket).unwrap();
        let at = socket.with_file_name(pane.as_str());
        let at = at.display();
        let script = format!("mkfifo {at}.go; {script} : > {at}.ready; read x < {at}.go");
        let config = PtyConfig::command(
            pane.clone(),
            "/bin/sh",
            vec!["-c".into(), script],
            Some(std::env::temp_dir().display().to_string()),
        );
        client.spawn(config, Arc::new(|_| {})).unwrap();
        until("the pane starting", || {
            socket.with_file_name(format!("{pane}.ready")).exists()
        });
        // Its last output flushed.
        std::thread::sleep(Duration::from_millis(50));
        client
    }

    fn end(socket: &Path, pane: &PaneId) {
        std::fs::write(socket.with_file_name(format!("{pane}.go")), "\n").unwrap();
    }

    /// Whichever of the two reaches the pane first, a window is never left holding a pane
    /// it was told is running and never told the end of.
    #[test]
    fn an_attach_and_an_exit_at_once_leave_no_window_believing_the_pane_is_running() {
        let dir = tempfile::tempdir().unwrap();
        let socket = dir.path().join("d.sock");
        let supervisor = Supervisor::bind(&socket).unwrap();
        // Long enough for a thread to reach the pane's lock and wait on it.
        let reaches_the_lock = Duration::from_millis(400);

        for exit_first in [false, true] {
            let pane = PaneId::from(format!("pane_race_{exit_first}"));
            let _opener = opened(&socket, &pane, "");
            let backlog = supervisor.backlog(&pane).unwrap().upgrade().unwrap();
            let window = DaemonClient::connect(&socket).unwrap();
            let held = backlog.lock();
            let attach = if exit_first {
                end(&socket, &pane);
                std::thread::sleep(reaches_the_lock);
                attaching(window, &pane)
            } else {
                let attach = attaching(window, &pane);
                std::thread::sleep(reaches_the_lock);
                end(&socket, &pane);
                attach
            };
            std::thread::sleep(reaches_the_lock);
            drop(held);

            let (status, _client) = attach.0.join().unwrap();
            let told = attach.1;
            until("the exit reaching the window", || {
                told.lock().last() == Some(&Told::Exited)
            });
            let expected = match status.alive {
                true => vec![Told::Replayed, Told::Exited],
                false => vec![Told::Exited],
            };
            assert_eq!(*told.lock(), expected, "exit first: {exit_first}");
        }
    }

    /// The exit arrives while the replay is being queued, here with the window's queue
    /// held so that it is certain to.
    #[test]
    fn an_exit_never_lands_inside_a_replay() {
        let dir = tempfile::tempdir().unwrap();
        let socket = dir.path().join("d.sock");
        let supervisor = Supervisor::bind(&socket).unwrap();
        for round in 0..8 {
            let pane = PaneId::from(format!("pane_cut_{round}"));
            let _opener = opened(&socket, &pane, "echo hello;");
            let known: Vec<u64> = supervisor.clients.lock().iter().map(|c| c.id).collect();
            let window = DaemonClient::connect(&socket).unwrap();
            let theirs = {
                let clients = supervisor.clients.lock();
                let new = clients.iter().find(|client| !known.contains(&client.id));
                Arc::clone(new.unwrap())
            };
            let queue = theirs.outbox.lock();
            let (attach, told) = attaching(window, &pane);
            std::thread::sleep(Duration::from_millis(50));
            end(&socket, &pane);
            std::thread::sleep(Duration::from_millis(50));
            drop(queue);
            let (status, _client) = attach.join().unwrap();
            assert!(status.alive);
            until("the exit reaching the window", || {
                told.lock().last() == Some(&Told::Exited)
            });
            assert_eq!(*told.lock(), [Told::Replayed, Told::Exited], "{round}");
        }
    }

    /// `sudo` waiting for a password is what a window is most likely to come back to, and
    /// what it may write to the pane and keep of its screen both turn on knowing.
    #[test]
    fn a_window_knows_the_pane_is_reading_a_password_before_its_attach_is_answered() {
        let dir = tempfile::tempdir().unwrap();
        let socket = dir.path().join("d.sock");
        let _supervisor = Supervisor::bind(&socket).unwrap();
        let pane = PaneId::from("pane_password");
        let watcher = DaemonClient::connect(&socket).unwrap();
        let (tx, asked) = std::sync::mpsc::channel();
        let config = PtyConfig::command(
            pane.clone(),
            "/bin/sh",
            vec!["-c".into(), "stty -echo; read x; stty echo; read y".into()],
            Some(dir.path().display().to_string()),
        );
        let sink = move |event| {
            if let PtyEvent::SecureInput { active, .. } = event {
                let _ = tx.send(active);
            }
        };
        watcher.spawn(config, Arc::new(sink)).unwrap();
        assert_eq!(asked.recv_timeout(Duration::from_secs(20)), Ok(true));

        let window = DaemonClient::connect(&socket).unwrap();
        let (tx, answered) = std::sync::mpsc::channel();
        let told = Arc::new(Mutex::new(Vec::new()));
        let events = Arc::clone(&told);
        let status = window
            .attach(
                &pane,
                None,
                Arc::new(move |event| {
                    if let PtyEvent::SecureInput { active, .. } = event {
                        events.lock().push(active);
                    }
                }),
                // Held at the boundary, so nothing after it can be what is seen.
                Box::new(move |_| {
                    let _ = answered.recv_timeout(Duration::from_secs(20));
                }),
            )
            .unwrap();
        assert!(status.alive);
        assert_eq!(*told.lock(), [true]);
        tx.send(()).unwrap();
        watcher.write(&pane, b"secret\r").unwrap();
        until("the password prompt ending", || {
            told.lock()[..] == [true, false]
        });
    }

    #[test]
    fn a_second_attach_neither_takes_the_first_ones_replay_nor_is_sent_live_bytes_early() {
        let dir = tempfile::tempdir().unwrap();
        let socket = dir.path().join("d.sock");
        let supervisor = Supervisor::bind(&socket).unwrap();
        let pane = PaneId::from("pane_twice");
        let _opener = opened(&socket, &pane, "echo hello;");
        let window = DaemonClient::connect(&socket).unwrap();
        let backlog = supervisor.backlog(&pane).unwrap().upgrade().unwrap();

        let attach = |client: &Arc<DaemonClient>| {
            let seen = Arc::new(Mutex::new((Vec::new(), 0)));
            let (bytes, ends) = (Arc::clone(&seen), Arc::clone(&seen));
            let (client, pane) = (Arc::clone(client), pane.clone());
            let attach = std::thread::spawn(move || {
                client.attach(
                    &pane,
                    None,
                    Arc::new(move |event| {
                        if let PtyEvent::Chunk(chunk) = event {
                            bytes.lock().0.extend(chunk.bytes);
                        }
                    }),
                    Box::new(move |_| ends.lock().1 += 1),
                )
            });
            (attach, seen)
        };
        let waiting = Duration::from_millis(200);

        let held = backlog.lock();
        let first = attach(&window);
        std::thread::sleep(waiting);
        let second = attach(&window);
        std::thread::sleep(waiting);
        drop(held);
        assert!(first.0.join().unwrap().unwrap().alive);
        until("the first replay ending", || first.1.lock().1 == 1);
        let refused = second.0.join().unwrap();
        assert!(refused.is_err(), "a second attach was sent for the pane");
        assert_eq!(*second.1.lock(), (Vec::new(), 0));

        // With the first one over, another is welcome. Until it is answered the pane's
        // output still belongs to whoever had it.
        let held = backlog.lock();
        let third = attach(&window);
        std::thread::sleep(waiting);
        supervisor.broadcast(&Arc::new(PtyChunk::plain(pane.clone(), b"LIVE".to_vec())));
        until("the live bytes", || first.1.lock().0.ends_with(b"LIVE"));
        assert!(third.1.lock().0.is_empty());
        drop(held);
        assert!(third.0.join().unwrap().unwrap().alive);
        until("the third replay ending", || third.1.lock().1 == 1);
    }
}
