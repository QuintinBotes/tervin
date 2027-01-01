//! The host for tmux control-mode connections: tmux's names on one side, Tervin's
//! on the other.
//!
//! `session-manager`'s [`tmux_control`] speaks the protocol; this module owns the
//! live connections and the two maps that make them usable — each tmux pane (`%3`)
//! is minted a Tervin `PaneId` at attach, and every write, resize or close naming
//! that id is routed here *before* the PTY registry is asked. The router sits in
//! [`crate::state::AppState`], so the UI's write path did not change: a control-mode
//! pane is written to with the same `pty_write` as every other pane.
//!
//! Output stays bytes the whole way. A pane's decoded `%output` is handed to a
//! per-pane byte sink — in the app that sink wraps the same
//! `Channel<InvokeResponseBody>` a `pty_spawn` binds, so terminal bytes cross IPC
//! raw here too. The sink type is a closure rather than the channel itself so the
//! tests in `tests/tmux_control_mode.rs` can drive a real tmux through this exact
//! code with no Tauri window in the room.
//!
//! When the stream ends — `%exit` after a detach, or EOF because the server died —
//! the connection's panes are told that *control mode ended* and nothing more. No
//! process was observed exiting; they all keep running under the tmux server. This
//! is the same honesty `pane://supervisor-lost` carries for daemon panes, and the
//! UI renders it in the same shape.

pub mod cards;
mod follow;
mod unlogged;

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex, PoisonError, RwLock};

use serde::Serialize;
use session_manager::tmux_control::{
    arranged, capture_pane_command, Attach, ControlError, ControlMode, Notification, PaneRef,
    ARRANGED_COMMAND,
};
use tervin_core::PaneId;

use follow::Follow;
pub use follow::{Act, CcNode, HISTORY_ROWS};

/// Where one pane's decoded output goes. In the app this wraps the pane's IPC
/// channel; in tests it is whatever the assertion needs.
pub type ByteSink = Arc<dyn Fn(&[u8]) + Send + Sync>;

/// Where connection-level happenings go. In the app this becomes a window event
/// (`tmuxcc://…`); the payloads are already shaped for that wire.
pub type CcEventSink = Arc<dyn Fn(CcEvent) + Send + Sync>;

/// Something the tmux side did that the window needs to hear about.
///
/// Serialised as sent: these cross to the UI as event payloads, so the field names
/// here are the wire format.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum CcEvent {
    /// A followed session stands differently than the window last heard (#967): the whole of it,
    /// so that one heard late or twice does no harm.
    Arranged(AttachedSession),
    /// tmux grew a window this client did not ask for, in a session that is not followed. The
    /// UI says so rather than showing nothing.
    #[serde(rename_all = "camelCase")]
    WindowAdd {
        connection_id: String,
        window: String,
    },
    /// The window is gone — an observation, from tmux watching its panes end.
    /// `pane_ids` are the Tervin panes that were mapped into it.
    #[serde(rename_all = "camelCase")]
    WindowClose {
        connection_id: String,
        window: String,
        pane_ids: Vec<String>,
    },
    #[serde(rename_all = "camelCase")]
    WindowRenamed {
        connection_id: String,
        window: String,
        name: String,
    },
    /// What was typed at a prompt that shows nothing may not have reached it (#1046). `reason` holds
    /// none of it.
    #[serde(rename_all = "camelCase")]
    NotTyped {
        connection_id: String,
        pane_id: String,
        reason: String,
    },
    /// Control mode ended: `%exit`, or the stream simply stopping. Says nothing
    /// about any process in the session — none was observed — which is why the
    /// panes listed here are told "ended" and never "exited".
    #[serde(rename_all = "camelCase")]
    Ended {
        connection_id: String,
        reason: Option<String>,
        pane_ids: Vec<String>,
        /// This machine's clock when the stream last carried anything: what a host whose
        /// connection dropped was last heard at (spec 045), never the host's clock.
        last_heard_at: tervin_core::Timestamp,
    },
}

/// One tmux pane's place in the map: which Tervin pane it is, which window it sits
/// in, and where its bytes go once the UI has bound a channel.
struct PaneBinding {
    tervin: PaneId,
    window: String,
    pid: String,
    tty: String,
    /// `None` until `open_pane` binds one. Output before that is dropped, and
    /// deliberately: the bind itself starts with a `capture-pane` whose reply — in
    /// stream order — carries everything the screen showed at that moment, so the
    /// dropped bytes are represented in what the user first sees.
    sink: Option<ByteSink>,
}

/// Where a Tervin pane id leads: which connection, which tmux pane.
struct Route {
    connection: String,
    tmux_pane: String,
    /// How often anything was written to it from here.
    written: AtomicU64,
}

/// What an opened pane is painted with besides its screen: tmux's whole history, a line
/// before it where output went past that history, and a line after it where the replay
/// ends and the live bytes begin (spec 045, a reconnect to a host).
#[derive(Debug, Clone, Default)]
pub struct Replay {
    pub gap: Option<String>,
    pub marker: String,
}

struct Connection {
    id: String,
    /// [`Attach::binary`].
    binary: Option<std::path::PathBuf>,
    control: ControlMode,
    replay: Mutex<Option<Replay>>,
    /// tmux pane id (`%N`) → binding. An `Arc` of its own so the reader-thread
    /// closures capture the map and not the `Connection` — a closure parked in the
    /// control client's reply queue that held the `Connection` would hold the
    /// `ControlMode` that holds the queue, and that cycle keeps a dead connection
    /// (and its child process) alive for as long as nobody detaches.
    panes: Arc<Mutex<HashMap<String, PaneBinding>>>,
    /// When the stream last carried anything, by this machine's clock.
    heard_at: Arc<Mutex<tervin_core::Timestamp>>,
    /// This connection ends with its last pane here: one kept shell's ([`Attach::own`]), or a
    /// followed session's.
    own: bool,
    /// The session had one pane when it was attached.
    alone: bool,
    /// A replay was painted, and the shell has not been asked to draw its prompt under it.
    redraw: AtomicBool,
    /// [`Attach::follow`].
    follow: Option<Arc<Follow>>,
    /// The host alias the session is on, or none for this machine ([`Attach::via`]).
    via: Option<String>,
    /// The session it was opened for. None for a followed one, which can be another by now.
    session: Option<String>,
    /// What waits to be typed out of tmux's message log.
    unlogged: unlogged::Waiting,
    events: CcEventSink,
}

/// A window as the attach reports it to the UI.
#[derive(Debug, Clone, Serialize)]
pub struct CcWindow {
    pub id: String,
    pub name: String,
    pub active: bool,
    /// How its panes stand, where the session is followed.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub layout: Option<CcNode>,
    /// The Tervin pane that fills the window, where tmux has it so.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub zoomed: Option<String>,
    /// The size tmux keeps the window at where that is not this one's to choose, in cells. Each
    /// pane is then drawn at the size tmux gives it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub held: Option<(u16, u16)>,
    /// Another client shows the window too, and tmux keeps it no larger than it is drawn here.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub shared: bool,
}

/// A pane as the attach reports it: Tervin's id for it, tmux's, and the geometry
/// tmux holds it at. The UI honours the split *structure*; the exact cell geometry
/// is tmux's and the capability note says so.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CcPane {
    pub pane_id: String,
    pub tmux_id: String,
    pub window: String,
    pub active: bool,
    pub width: u16,
    pub height: u16,
    pub left: u16,
    pub top: u16,
    /// The pane's working directory as tmux reported it at attach — the server's
    /// own observation, carried so the UI does not invent one.
    pub path: String,
}

impl CcPane {
    fn new(tervin: &PaneId, pane: &PaneRef) -> Self {
        Self {
            pane_id: tervin.as_str().to_string(),
            tmux_id: pane.id.clone(),
            window: pane.window.clone(),
            active: pane.active,
            width: pane.width,
            height: pane.height,
            left: pane.left,
            top: pane.top,
            path: pane.path.clone(),
        }
    }
}

/// What an attach hands back: enough to build a tab per window and a split per pane.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachedSession {
    pub connection_id: String,
    pub session: String,
    pub windows: Vec<CcWindow>,
    pub panes: Vec<CcPane>,
}

/// A connection's last-heard time, readable after the connection is gone.
pub struct HeardAt(Arc<Mutex<tervin_core::Timestamp>>);

impl HeardAt {
    pub fn get(&self) -> tervin_core::Timestamp {
        *lock(&self.0)
    }
}

/// Every control-mode connection this window holds.
#[derive(Default)]
pub struct TmuxCc {
    connections: Arc<Mutex<HashMap<String, Arc<Connection>>>>,
    routes: Arc<RwLock<HashMap<String, Route>>>,
    signers: Arc<cards::Signers>,
}

/// A poisoned lock here means another thread panicked mid-update; every map this
/// module guards is valid at each intermediate point, so continuing is strictly
/// better than compounding one panic with another.
fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// How much of an unclassified control line is written to the log.
///
/// tmux's own unhandled notifications are a verb and one or two ids —
/// `%pane-mode-changed %0` is the shape of every one observed — so 200 is far past all
/// of them and still a ceiling, which is the point: the text is not necessarily ours.
/// A window name is whatever the client that set it made it, and an 828-character one
/// arrives as a single `%unlinked-window-renamed` from a second client of the same
/// server. Without a bound, that client picks how long a Tervin log line is.
///
/// Characters of *their* text, not bytes of the record: the quoting below can expand one
/// character to six — `\u{1b}` for an ESC — so a line that is all control bytes writes
/// six times this. That is still a ceiling this side chose, which is the property, and
/// stating it here is cheaper than a reader inferring 200 from a record that is longer.
const UNCLASSIFIED_LOG_CHARS: usize = 200;

/// How much of tmux's history a replay asks for: the most lines Settings lets a pane keep
/// (`SCROLLBACK_MAX`). More would be drawn and dropped at once, and a host that keeps a million
/// lines would answer past what `tmux_control` reads in one reply (#934).
const REPLAY_ROWS: u32 = 100_000;

/// The most windows, and the most panes, drawn from a session on another host. One reply may hold
/// millions of either and each would be a tab or a split here; nobody works in a hundred.
pub const HOST_PANES: usize = 100;

/// The line as the log carries it: bounded, marked when it was cut, and quoted.
///
/// Three properties, and the third is the one that reads as a formatting preference. The
/// text is another client's, and a log is read in a terminal — so the line goes through
/// `{:?}`, which is Rust's own escaping, and an ESC in somebody's window name arrives as
/// the six characters `\u{1b}` rather than as a byte that moves a cursor. It happens
/// here rather than in the `debug!` call's format string because a specifier is one
/// keystroke to lose and nothing would fail;
/// `an_escape_in_an_unclassified_control_line_is_quoted_rather_than_written_out` is
/// against this function.
///
/// Bounded first and quoted second, so the count above is a count of their characters.
fn for_the_log(line: &str) -> String {
    let mut shown: String = line.chars().take(UNCLASSIFIED_LOG_CHARS).collect();
    // `shown` is a prefix of `line`, so comparing byte lengths answers "was anything
    // left" without walking the line a second time.
    if shown.len() < line.len() {
        shown.push_str(" ...(truncated)");
    }
    format!("{shown:?}")
}

impl TmuxCc {
    pub fn new() -> Self {
        Self::default()
    }

    /// Attach to the session `spec` names: on the user's default tmux server, or on a
    /// private socket, which is how the tests reach one that is not the user's own.
    pub fn attach_with(
        &self,
        spec: Attach,
        cols: u16,
        rows: u16,
        events: CcEventSink,
    ) -> Result<AttachedSession, ControlError> {
        self.attach_hooked(spec, cols, rows, events, None)
    }

    /// [`Self::attach_with`], where the first shell of a session started here gets `hooks` (#991).
    pub fn attach_hooked(
        &self,
        mut spec: Attach,
        cols: u16,
        rows: u16,
        events: CcEventSink,
        hooks: Option<&cards::Hooks>,
    ) -> Result<AttachedSession, ControlError> {
        // Only a client that is attached can give a shell its secret and hear its first prompt.
        let hooks = hooks.filter(|_| spec.create_in.is_some());
        let first = hooks.map(|hooks| cards::First::new(&hooks.key_dir));
        if let Some(first) = &first {
            spec.create_with = first.command();
        }
        let connection_id = format!("cc_{}", uuid::Uuid::new_v4().simple());
        let panes: Arc<Mutex<HashMap<String, PaneBinding>>> = Arc::new(Mutex::new(HashMap::new()));
        let heard_at = Arc::new(Mutex::new(tervin_core::now()));
        let follow = spec.follow.then(|| {
            Follow::new(
                connection_id.clone(),
                spec.via.is_some(),
                spec.session.clone(),
                Arc::clone(&panes),
                Arc::clone(&self.routes),
                Arc::clone(&self.signers),
                Arc::clone(&events),
            )
        });

        // The notification sink captures the pane map and the registries by `Arc`,
        // never the `Connection` — see the field's comment for the cycle that avoids.
        let sink = {
            let panes = Arc::clone(&panes);
            let connections = Arc::clone(&self.connections);
            let routes = Arc::clone(&self.routes);
            let events = Arc::clone(&events);
            let connection_id = connection_id.clone();
            let heard_at = Arc::clone(&heard_at);
            let follow = follow.clone();
            Arc::new(move |n: Notification| {
                if !matches!(n, Notification::Exit { .. }) {
                    *lock(&heard_at) = tervin_core::now();
                }
                match n {
                    Notification::Output { pane, bytes } => {
                        // Bound panes get their bytes; an unbound pane's are covered by
                        // the capture that opens it. Sent outside no lock a writer needs:
                        // the guard is dropped before the sink runs.
                        let sink = lock(&panes)
                            .get(&pane)
                            .and_then(|b| b.sink.as_ref().map(Arc::clone));
                        match (sink, &follow) {
                            (Some(sink), _) => sink(&bytes),
                            (None, Some(follow)) => follow.unseen(&pane, &bytes),
                            (None, None) => {}
                        }
                    }
                    Notification::WindowAdd { window } => match &follow {
                        Some(follow) => follow.ask(),
                        None => events(CcEvent::WindowAdd {
                            connection_id: connection_id.clone(),
                            window,
                        }),
                    },
                    // Said of a window that is moved along the strip too, and of one whose last pane
                    // went to another. What tmux lists next tells those from one that ended.
                    Notification::WindowClose { .. } if follow.is_some() => {
                        if let Some(follow) = &follow {
                            follow.ask();
                        }
                    }
                    Notification::WindowClose { window } => {
                        // The window's panes are gone — tmux watched them end and said
                        // so — so their bindings and routes go too.
                        let removed: Vec<String> = {
                            let mut map = lock(&panes);
                            let gone: Vec<String> = map
                                .iter()
                                .filter(|(_, b)| b.window == window)
                                .map(|(k, _)| k.clone())
                                .collect();
                            gone.iter()
                                .filter_map(|k| map.remove(k))
                                .map(|b| b.tervin.as_str().to_string())
                                .collect()
                        };
                        {
                            let mut routes = routes.write().unwrap_or_else(PoisonError::into_inner);
                            for id in &removed {
                                routes.remove(id);
                            }
                        }
                        events(CcEvent::WindowClose {
                            connection_id: connection_id.clone(),
                            window,
                            pane_ids: removed,
                        });
                    }
                    Notification::WindowRenamed { window, name } => {
                        events(CcEvent::WindowRenamed {
                            connection_id: connection_id.clone(),
                            window,
                            name,
                        });
                    }
                    Notification::Exit { reason } => {
                        // The connection is over. Everything it mapped comes out of the
                        // registries first, so a write racing this hears "no such pane"
                        // rather than reaching a closed pipe.
                        let pane_ids: Vec<String> = lock(&panes)
                            .drain()
                            .map(|(_, b)| b.tervin.as_str().to_string())
                            .collect();
                        {
                            let mut routes = routes.write().unwrap_or_else(PoisonError::into_inner);
                            for id in &pane_ids {
                                routes.remove(id);
                            }
                        }
                        lock(&connections).remove(&connection_id);
                        events(CcEvent::Ended {
                            connection_id: connection_id.clone(),
                            reason,
                            pane_ids,
                            last_heard_at: *lock(&heard_at),
                        });
                    }
                    Notification::LayoutChange { .. } => {
                        if let Some(follow) = &follow {
                            follow.ask();
                        }
                    }
                    Notification::Rearranged { line } => match &follow {
                        Some(follow) => follow.ask(),
                        None => tracing::debug!(
                            connection = %connection_id,
                            "tmux control line of a session that is not followed: {}",
                            for_the_log(&line)
                        ),
                    },
                    // The name is tmux's own: it picks one for a session started without, and
                    // moves its clients to another where the person set it to.
                    Notification::SessionChanged { name, .. } => {
                        if let Some(follow) = &follow {
                            follow.renamed(name);
                            follow.ask();
                        }
                    }
                    Notification::Unclassified { line } => {
                        // `session-manager` carries a line it cannot classify *whole* —
                        // the honesty rule applied to a protocol — so that whoever holds
                        // the connection can say something was said. Throwing it away here
                        // would put the silence back one layer down, which is the drop
                        // CLAUDE.md rules out rather than the scope limit above it.
                        //
                        // A record, never a claim: tmux emits more notification kinds than
                        // this host maps (`%pane-mode-changed`, `%sessions-changed`,
                        // `%unlinked-window-add`), and this host acts on none of them. It
                        // reaches the log and not the window for that reason — nothing on
                        // screen would become true because a control line said it.
                        //
                        // `debug!` rather than `warn!`, on two counts. An unclassified line
                        // is ordinary — entering copy-mode produces one — so the default
                        // `info` filter would fill with them; and the writer need not be
                        // this window, since any client of the same tmux server can make
                        // the server emit these. A level that is on by default would let
                        // one of them decide how fast a log the user never asked for grows.
                        // `TERVIN_LOG=debug tervin` turns it on, which is the difference
                        // that matters: `=> {}` could not be turned on at all.
                        tracing::debug!(
                            connection = %connection_id,
                            // Bounded and quoted by `for_the_log`, which is where both
                            // decisions are argued: the text is another client's, and this
                            // record is read in a terminal.
                            "unclassified tmux control line: {}",
                            for_the_log(&line)
                        );
                    }
                }
            })
        };

        let control = ControlMode::attach(&spec, sink)?;
        // Before a size is stated, so that it never shrinks a terminal that is attached already.
        if let Some(follow) = &follow {
            follow.meet(&control, (cols.max(1), rows.max(1)))?;
            if let (Some(hooks), Some(first)) = (hooks, first) {
                follow.start_first(&control, hooks, &first)?;
            }
        }

        // Without a stated client size a control client counts for nothing in tmux's
        // window sizing, and a session with no other client stays at 80×24 whatever
        // the Tervin window looks like. One statement, sized to the tab area the UI
        // is about to draw into; per-pane geometry stays tmux's own.
        control.refresh_client_size(cols.max(1), rows.max(1))?;

        if let Some(follow) = follow {
            let windows = arranged(&control.command(ARRANGED_COMMAND)?)?;
            let attached = follow.merge(windows, control.list_panes()?);
            let Some(attached) = attached.filter(|a| !a.windows.is_empty()) else {
                return Err(ControlError::Refused(format!(
                    "tmux listed no window Tervin can draw, or on a host more than {HOST_PANES} \
                     windows or panes"
                )));
            };
            let conn = Arc::new(Connection {
                control,
                panes,
                replay: Mutex::new(None),
                heard_at,
                own: true,
                alone: false,
                redraw: AtomicBool::new(false),
                follow: Some(Arc::clone(&follow)),
                via: spec.via.clone(),
                session: None,
                unlogged: Default::default(),
                id: connection_id.clone(),
                binary: spec.binary.clone(),
                events: Arc::clone(&events),
            });
            follow.bind(&conn);
            lock(&self.connections).insert(connection_id, conn);
            // What changed between the listing and now was heard while there was nobody to ask.
            follow.ask();
            return Ok(attached);
        }

        let windows = control.list_windows()?;
        let pane_refs = control.list_panes()?;
        if spec.via.is_some() && windows.len().max(pane_refs.len()) > HOST_PANES {
            return Err(ControlError::Refused(format!(
                "the host listed more than {HOST_PANES} windows or panes in this session, so \
                 Tervin drew none"
            )));
        }

        let mut out_panes = Vec::with_capacity(pane_refs.len());
        {
            let mut map = lock(&panes);
            let mut routes = self.routes.write().unwrap_or_else(PoisonError::into_inner);
            for p in &pane_refs {
                let tervin = PaneId::new();
                out_panes.push(CcPane::new(&tervin, p));
                routes.insert(
                    tervin.as_str().to_string(),
                    Route {
                        connection: connection_id.clone(),
                        tmux_pane: p.id.clone(),
                        written: AtomicU64::new(0),
                    },
                );
                map.insert(
                    p.id.clone(),
                    PaneBinding {
                        tervin,
                        window: p.window.clone(),
                        pid: p.pid.clone(),
                        tty: p.tty.clone(),
                        sink: None,
                    },
                );
            }
        }

        lock(&self.connections).insert(
            connection_id.clone(),
            Arc::new(Connection {
                control,
                panes,
                replay: Mutex::new(None),
                heard_at,
                own: spec.own,
                alone: out_panes.len() == 1,
                redraw: AtomicBool::new(false),
                follow: None,
                via: spec.via.clone(),
                session: Some(spec.session.clone()),
                unlogged: Default::default(),
                id: connection_id.clone(),
                binary: spec.binary.clone(),
                events: Arc::clone(&events),
            }),
        );

        Ok(AttachedSession {
            connection_id,
            session: spec.session,
            windows: windows
                .into_iter()
                .map(|w| CcWindow {
                    id: w.id,
                    name: w.name,
                    active: w.active,
                    layout: None,
                    zoomed: None,
                    held: None,
                    shared: false,
                })
                .collect(),
            panes: out_panes,
        })
    }

    /// Bind where a pane's bytes go, and paint what the pane already shows.
    ///
    /// The bind happens inside the `capture-pane` reply, on the reader thread, which
    /// is the one place "everything before this is in the capture; everything after
    /// it is live" is exactly true — the ordering `command_with` exists to give.
    pub fn open_pane(&self, pane_id: &str, sink: ByteSink) -> Result<bool, ControlError> {
        self.open_pane_with(pane_id, sink, None)
    }

    /// [`Self::open_pane`], where a pane of a followed session on this machine sends what comes
    /// after the capture to what `live` makes instead.
    pub fn open_pane_with(
        &self,
        pane_id: &str,
        sink: ByteSink,
        live: Option<cards::Live>,
    ) -> Result<bool, ControlError> {
        let (connection, tmux_pane) = {
            let routes = self.routes.read().unwrap_or_else(PoisonError::into_inner);
            match routes.get(pane_id) {
                Some(r) => (r.connection.clone(), r.tmux_pane.clone()),
                None => return Ok(false),
            }
        };
        let Some(conn) = lock(&self.connections).get(&connection).map(Arc::clone) else {
            return Ok(false);
        };
        if let Some(follow) = &conn.follow {
            return follow.open(&tmux_pane, sink, live);
        }
        let panes = Arc::clone(&conn.panes);
        let replay = lock(&conn.replay).clone();
        let redraw = replay.is_some() && conn.alone;
        let capture = match &replay {
            // tmux's history, not only the screen.
            Some(_) => format!("{} -S -{REPLAY_ROWS}", capture_pane_command(&tmux_pane)),
            None => capture_pane_command(&tmux_pane),
        };
        conn.control.command_with(&capture, move |reply| {
            // Said only of a capture that arrived: nothing was replayed by one that failed.
            if let Ok(reply) = reply {
                if let Some(gap) = replay.as_ref().and_then(|r| r.gap.as_ref()) {
                    sink(format!("{gap}\r\n").as_bytes());
                }
                if reply.body.iter().filter(|&&b| b == b'\n').count() >= REPLAY_ROWS as usize {
                    let most = format!(
                        "[tmux was asked for the last {REPLAY_ROWS} lines of its history]\r\n"
                    );
                    sink(most.as_bytes());
                }
                // The capture is screen rows joined with \n; the pane is a
                // terminal, so rows end in \r\n on its wire.
                let mut painted = Vec::with_capacity(reply.body.len() + 64);
                for (i, line) in reply.body.split(|&b| b == b'\n').enumerate() {
                    if i > 0 {
                        painted.extend_from_slice(b"\r\n");
                    }
                    painted.extend_from_slice(line);
                }
                sink(&painted);
                if let Some(replay) = &replay {
                    sink(format!("\r\n{}\r\n", replay.marker).as_bytes());
                }
            }
            if let Some(binding) = lock(&panes).get_mut(&tmux_pane) {
                binding.sink = Some(sink);
            }
        })?;
        conn.redraw.store(redraw, Ordering::Relaxed);
        Ok(true)
    }

    /// Whether this pane is one of ours, its connection up or ended.
    pub fn holds(&self, pane_id: &str) -> bool {
        self.routes
            .read()
            .unwrap_or_else(PoisonError::into_inner)
            .contains_key(pane_id)
    }

    /// How many panes a live connection shows here. Tervin sees nothing of what runs in them.
    pub fn shown(&self) -> usize {
        // One lock at a time, for the reason `detach` gives.
        let live: Vec<String> = lock(&self.connections).keys().cloned().collect();
        let routes = self.routes.read().unwrap_or_else(PoisonError::into_inner);
        let shown = routes.values().filter(|r| live.contains(&r.connection));
        shown.count()
    }

    /// Route a write, if this pane is one of ours. `None` means it is not, and the
    /// caller's next stop is the PTY registry.
    pub fn write(&self, pane_id: &str, data: &[u8]) -> Option<Result<(), ControlError>> {
        let (conn, tmux_pane) = self.reach(pane_id)?;
        self.count(pane_id);
        Some(unlogged::write(&conn, &tmux_pane, data))
    }

    /// Route a resize the same way. Advisory: tmux's layout decides what it honours. A pane alone
    /// in its session is as large as the client, and `resize-pane` does nothing to it, so there
    /// the client's own size is what is stated.
    pub fn resize(&self, pane_id: &str, cols: u16, rows: u16) -> Option<Result<(), ControlError>> {
        let (connection, tmux_pane) = {
            let routes = self.routes.read().unwrap_or_else(PoisonError::into_inner);
            let r = routes.get(pane_id)?;
            (r.connection.clone(), r.tmux_pane.clone())
        };
        let conn = lock(&self.connections).get(&connection).map(Arc::clone)?;
        if let Some(follow) = &conn.follow {
            follow.drawn(&tmux_pane, cols, rows);
            return Some(Ok(()));
        }
        Some(match conn.alone {
            true => {
                // A program draws again only when its size changes, and a reconnect at the size
                // it already has changes nothing: the prompt would stay above the replay's marker.
                if rows > 1 && conn.redraw.swap(false, Ordering::Relaxed) {
                    let size = |rows| format!("refresh-client -C {}x{rows}", cols.max(1));
                    // As a pair, or the first alone would leave the shell a row short.
                    let sent = conn
                        .control
                        .command_pair((&size(rows - 1), |_| {}), (&size(rows), |_| {}));
                    conn.redraw.store(sent.is_err(), Ordering::Relaxed);
                    return Some(sent);
                }
                conn.control.refresh_client_size(cols.max(1), rows.max(1))
            }
            false => conn.control.resize_pane(&tmux_pane, cols, rows),
        })
    }

    /// Forget a pane the UI closed. The tmux pane is deliberately not killed:
    /// closing a Tervin split is this window no longer showing it, and the session
    /// — tmux's whole point — keeps everything running for the next attach.
    pub fn close(&self, pane_id: &str) -> bool {
        let route = {
            let mut routes = self.routes.write().unwrap_or_else(PoisonError::into_inner);
            routes.remove(pane_id)
        };
        let Some(route) = route else {
            return false;
        };
        // A `let` of its own, for the reason `detach` gives.
        let conn = lock(&self.connections)
            .get(&route.connection)
            .map(Arc::clone);
        if let Some(conn) = conn {
            let empty = {
                let mut panes = lock(&conn.panes);
                panes.remove(&route.tmux_pane);
                panes.is_empty()
            };
            if let Some(follow) = &conn.follow {
                follow.hide(route.tmux_pane);
            }
            // Nothing here shows that shell any more, so nothing stays signed in to its host. Cut
            // and not detached: a host that stopped answering would hold the connection open.
            if conn.own && empty {
                self.cut(&route.connection);
            }
        }
        true
    }

    /// Run `act` in tmux, for a pane of a followed session. The answer is tmux's name for a pane
    /// it made. Blocking.
    pub fn act(&self, pane_id: &str, act: &Act) -> Result<Option<String>, ControlError> {
        self.act_hooked(pane_id, act, None)
    }

    /// [`Self::act`], where a shell it starts gets `hooks`.
    pub fn act_hooked(
        &self,
        pane_id: &str,
        act: &Act,
        hooks: Option<&cards::Hooks>,
    ) -> Result<Option<String>, ControlError> {
        let route = {
            let routes = self.routes.read().unwrap_or_else(PoisonError::into_inner);
            routes
                .get(pane_id)
                .map(|r| (r.connection.clone(), r.tmux_pane.clone()))
        };
        let found = route.and_then(|(connection, tmux_pane)| {
            let conn = lock(&self.connections).get(&connection).map(Arc::clone)?;
            Some((conn, tmux_pane))
        });
        let Some((conn, tmux_pane)) = found else {
            return Err(ControlError::Ended(
                "this pane is no longer in a tmux session Tervin is attached to".to_string(),
            ));
        };
        match &conn.follow {
            Some(follow) => follow.act(&tmux_pane, act, hooks),
            None => Err(ControlError::Refused(
                "this tab only shows a session kept for a Task or a shell on another machine"
                    .to_string(),
            )),
        }
    }

    /// What is in front of `pane`, where a line typed into it reaches that and nothing else.
    /// `None` for a pane that is not one of ours. Blocking.
    pub fn front(&self, pane: &str) -> Option<Result<cards::Front, cards::NotAlone>> {
        let (conn, tmux_pane) = self.reach(pane)?;
        Some(cards::front(&conn.control, &tmux_pane))
    }

    /// Type `data` into `pane` if it still stands as `front` says, which tmux decides as it types.
    /// What comes back says whether it did. Queued, and not waited for.
    pub fn write_if(
        &self,
        pane: &str,
        front: &cards::Front,
        data: &[u8],
    ) -> Option<Result<mpsc::Receiver<bool>, ControlError>> {
        let (conn, tmux_pane) = self.reach(pane)?;
        self.count(pane);
        Some(cards::type_if(&conn.control, &tmux_pane, front, data))
    }

    fn count(&self, pane: &str) {
        let routes = self.routes.read().unwrap_or_else(PoisonError::into_inner);
        if let Some(route) = routes.get(pane) {
            route.written.fetch_add(1, Ordering::SeqCst);
        }
    }

    /// How often anything was written to `pane` from this window: two equal answers have nothing
    /// typed between them here, which a cursor back where it was does not say.
    pub fn written(&self, pane: &str) -> Option<u64> {
        let routes = self.routes.read().unwrap_or_else(PoisonError::into_inner);
        Some(routes.get(pane)?.written.load(Ordering::SeqCst))
    }

    fn reach(&self, pane: &str) -> Option<(Arc<Connection>, String)> {
        let (connection, tmux_pane) = {
            let routes = self.routes.read().unwrap_or_else(PoisonError::into_inner);
            let r = routes.get(pane)?;
            (r.connection.clone(), r.tmux_pane.clone())
        };
        let conn = lock(&self.connections).get(&connection).map(Arc::clone)?;
        Some((conn, tmux_pane))
    }

    /// When this connection's stream last carried anything, by this machine's clock. `None` where
    /// the connection has ended.
    pub fn heard_at(&self, connection_id: &str) -> Option<HeardAt> {
        let conn = lock(&self.connections).get(connection_id).map(Arc::clone)?;
        Some(HeardAt(Arc::clone(&conn.heard_at)))
    }

    /// The host alias the session behind `pane` is on, `Some(None)` for this machine, and `None`
    /// where the pane is no tmux pane of this window's.
    pub fn host_of(&self, pane: &str) -> Option<Option<String>> {
        let routes = self.routes.read().unwrap_or_else(PoisonError::into_inner);
        let connection = routes.get(pane)?.connection.clone();
        drop(routes);
        Some(lock(&self.connections).get(&connection)?.via.clone())
    }

    /// The panes here that draw a session on a host, and which: its pane, the alias, the session.
    pub fn on_hosts(&self) -> Vec<(String, String, String)> {
        let routes: Vec<(String, String)> = {
            let routes = self.routes.read().unwrap_or_else(PoisonError::into_inner);
            (routes.iter())
                .map(|(pane, route)| (pane.clone(), route.connection.clone()))
                .collect()
        };
        let connections = lock(&self.connections);
        let mut all: Vec<_> = routes
            .into_iter()
            .filter_map(|(pane, connection)| {
                let conn = connections.get(&connection)?;
                Some((pane, conn.via.clone()?, conn.session.clone()?))
            })
            .collect();
        all.sort();
        all
    }

    /// The process of `pane`'s own shell and the folder it is in, as tmux reports both.
    pub fn stands_in(&self, pane: &str, front: &mut cards::Front) -> Option<(u32, String)> {
        let (conn, tmux_pane) = self.reach(pane)?;
        cards::stands_in(&conn.control, &tmux_pane, front)
    }

    /// Paint each pane opened on this connection from now on with tmux's history and
    /// `replay`'s lines. `false` where the connection has ended.
    pub fn set_replay(&self, connection_id: &str, replay: Replay) -> bool {
        let conn = lock(&self.connections).get(connection_id).map(Arc::clone);
        conn.map(|conn| *lock(&conn.replay) = Some(replay))
            .is_some()
    }

    /// One command on a connection, answered with tmux's reply.
    pub fn command(
        &self,
        connection_id: &str,
        cmd: &str,
    ) -> Result<session_manager::tmux_control::Reply, ControlError> {
        let conn = lock(&self.connections).get(connection_id).map(Arc::clone);
        match conn {
            Some(conn) => conn.control.command(cmd),
            None => Err(ControlError::Ended(
                "this control-mode connection has already ended".to_string(),
            )),
        }
    }

    /// Drop a connection without a detach, as a closed lid or a lost network does: the
    /// client is killed and the session on the server is untouched. The `Ended` event
    /// follows from the stream, as for any end nobody asked for.
    pub fn cut(&self, connection_id: &str) -> bool {
        let conn = lock(&self.connections).remove(connection_id);
        // Said and not left to the drop, which waits for whoever else still holds it.
        conn.map(|conn| conn.control.cut()).is_some()
    }

    /// Detach one connection cleanly. The `Ended` event arrives through the stream
    /// (`%exit`), so the cleanup and the announcement happen exactly once, on the
    /// same path an unasked-for end uses. Blocking, for a few seconds where tmux does not answer.
    pub fn detach(&self, connection_id: &str) -> Result<(), ControlError> {
        // A `let`, as in every other method here: a `match` on the lookup would hold the registry
        // for as long as the detach waits for tmux, and every pane's write takes that lock.
        let conn = lock(&self.connections).get(connection_id).map(Arc::clone);
        match conn {
            Some(conn) => conn.control.detach(),
            None => Err(ControlError::Ended(
                "this control-mode connection has already ended".to_string(),
            )),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A control byte from the far side is quoted into the record, never written into it.
    ///
    /// **What this test stands in for, said plainly.** The two routes a second client of
    /// the same server has for putting text into one of these lines — a window name and
    /// a buffer name — are refused by tmux itself: `rename-window` and `set-buffer`
    /// answer `invalid window name` / `invalid buffer name` for anything carrying a
    /// control character, observed on the tmux 3.7c this repository's suite runs
    /// against. So `tests/tmux_control_mode.rs` cannot produce this line with a real
    /// tmux, and what it holds instead is that the record a real one produces *is*
    /// quoted. The escaping is not dead code for that: the far side is whatever binary
    /// `binaries::locate("tmux")` resolved, and that is a name on the user's PATH rather
    /// than a program Tervin verified.
    #[test]
    fn an_escape_in_an_unclassified_control_line_is_quoted_rather_than_written_out() {
        // A clear-screen and a title-setting OSC, which is what a byte reaching a
        // terminal that renders the log would actually do.
        let hostile = "%unlinked-window-renamed @1 \u{1b}[2J\u{1b}]0;owned\u{7}";
        let recorded = for_the_log(hostile);

        assert!(
            !recorded.contains('\u{1b}'),
            "a raw ESC from the far side reached the record: {recorded}"
        );
        assert!(
            !recorded.contains('\u{7}'),
            "a raw BEL from the far side reached the record: {recorded}"
        );
        assert!(
            recorded.contains("\\u{1b}[2J"),
            "the escape is not in the record in a readable form, so the line was \
             shortened rather than quoted: {recorded}"
        );
        // Kept, which is the other half: quoting is not a reason to drop the line.
        assert!(
            recorded.contains("%unlinked-window-renamed @1"),
            "the record lost the notification it is a record of: {recorded}"
        );
    }

    /// The bound is on the far side's characters, and the record says it was cut.
    ///
    /// Here as well as over a real tmux because this is the function that decides it,
    /// and because the interaction with quoting — cut first, then quote — is exactly
    /// what a later edit could reverse without any integration test noticing.
    #[test]
    fn a_long_line_is_cut_to_this_hosts_bound_and_marked_as_cut() {
        let long = format!("%unlinked-window-renamed @1 {}", "n".repeat(800));
        let recorded = for_the_log(&long);

        assert!(recorded.contains("...(truncated)"));
        assert!(
            !recorded.contains(&"n".repeat(200)),
            "more of the far side's text survived than this host allows: {recorded}"
        );
        // The quotes are two characters and the marker is the sentence this host adds;
        // everything else in here is theirs, and there are `UNCLASSIFIED_LOG_CHARS` of it.
        assert_eq!(
            recorded.chars().count(),
            UNCLASSIFIED_LOG_CHARS + " ...(truncated)".len() + 2
        );
    }
}
