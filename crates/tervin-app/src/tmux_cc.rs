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

use std::collections::HashMap;
use std::sync::{Arc, Mutex, PoisonError, RwLock};

use serde::Serialize;
use session_manager::tmux_control::{
    capture_pane_command, Attach, ControlError, ControlMode, Notification,
};
use tervin_core::PaneId;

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
    /// tmux grew a window this client did not ask for (someone attached elsewhere
    /// ran `new-window`). Stage one does not build a tab for it mid-session; the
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
    /// Control mode ended: `%exit`, or the stream simply stopping. Says nothing
    /// about any process in the session — none was observed — which is why the
    /// panes listed here are told "ended" and never "exited".
    #[serde(rename_all = "camelCase")]
    Ended {
        connection_id: String,
        reason: Option<String>,
        pane_ids: Vec<String>,
    },
}

/// One tmux pane's place in the map: which Tervin pane it is, which window it sits
/// in, and where its bytes go once the UI has bound a channel.
struct PaneBinding {
    tervin: PaneId,
    window: String,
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
}

struct Connection {
    control: ControlMode,
    /// tmux pane id (`%N`) → binding. An `Arc` of its own so the reader-thread
    /// closures capture the map and not the `Connection` — a closure parked in the
    /// control client's reply queue that held the `Connection` would hold the
    /// `ControlMode` that holds the queue, and that cycle keeps a dead connection
    /// (and its child process) alive for as long as nobody detaches.
    panes: Arc<Mutex<HashMap<String, PaneBinding>>>,
}

/// A window as the attach reports it to the UI.
#[derive(Debug, Clone, Serialize)]
pub struct CcWindow {
    pub id: String,
    pub name: String,
    pub active: bool,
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

/// What an attach hands back: enough to build a tab per window and a split per pane.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachedSession {
    pub connection_id: String,
    pub session: String,
    pub windows: Vec<CcWindow>,
    pub panes: Vec<CcPane>,
}

/// Every control-mode connection this window holds.
#[derive(Default)]
pub struct TmuxCc {
    connections: Arc<Mutex<HashMap<String, Arc<Connection>>>>,
    routes: Arc<RwLock<HashMap<String, Route>>>,
}

/// A poisoned lock here means another thread panicked mid-update; every map this
/// module guards is valid at each intermediate point, so continuing is strictly
/// better than compounding one panic with another.
fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

impl TmuxCc {
    pub fn new() -> Self {
        Self::default()
    }

    /// Attach to a session on the user's default tmux server.
    pub fn attach(
        &self,
        session: &str,
        cols: u16,
        rows: u16,
        events: CcEventSink,
    ) -> Result<AttachedSession, ControlError> {
        self.attach_with(
            Attach {
                session: session.to_string(),
                ..Attach::default()
            },
            cols,
            rows,
            events,
        )
    }

    /// The same attach with the server spelled out, which is how the tests reach a
    /// private socket instead of the user's own server.
    pub fn attach_with(
        &self,
        spec: Attach,
        cols: u16,
        rows: u16,
        events: CcEventSink,
    ) -> Result<AttachedSession, ControlError> {
        let connection_id = format!("cc_{}", uuid::Uuid::new_v4().simple());
        let panes: Arc<Mutex<HashMap<String, PaneBinding>>> = Arc::new(Mutex::new(HashMap::new()));

        // The notification sink captures the pane map and the registries by `Arc`,
        // never the `Connection` — see the field's comment for the cycle that avoids.
        let sink = {
            let panes = Arc::clone(&panes);
            let connections = Arc::clone(&self.connections);
            let routes = Arc::clone(&self.routes);
            let events = Arc::clone(&events);
            let connection_id = connection_id.clone();
            Arc::new(move |n: Notification| match n {
                Notification::Output { pane, bytes } => {
                    // Bound panes get their bytes; an unbound pane's are covered by
                    // the capture that opens it. Sent outside no lock a writer needs:
                    // the guard is dropped before the sink runs.
                    let sink = lock(&panes)
                        .get(&pane)
                        .and_then(|b| b.sink.as_ref().map(Arc::clone));
                    if let Some(sink) = sink {
                        sink(&bytes);
                    }
                }
                Notification::WindowAdd { window } => {
                    events(CcEvent::WindowAdd {
                        connection_id: connection_id.clone(),
                        window,
                    });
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
                    });
                }
                // Layout changes and everything unclassified are stage-one
                // non-events: the layout is re-read from `list-panes` on the next
                // attach, and an unclassified line was already kept whole by the
                // parser. Neither is silently *lost* — this is scope, and the
                // capability note is where it is written down for the user.
                Notification::LayoutChange { .. } | Notification::SessionChanged { .. } => {}
                Notification::Unclassified { .. } => {}
            })
        };

        let control = ControlMode::attach(&spec, sink)?;

        // Without a stated client size a control client counts for nothing in tmux's
        // window sizing, and a session with no other client stays at 80×24 whatever
        // the Tervin window looks like. One statement, sized to the tab area the UI
        // is about to draw into; per-pane geometry stays tmux's own.
        control.refresh_client_size(cols.max(1), rows.max(1))?;

        let windows = control.list_windows()?;
        let pane_refs = control.list_panes()?;

        let mut out_panes = Vec::with_capacity(pane_refs.len());
        {
            let mut map = lock(&panes);
            let mut routes = self.routes.write().unwrap_or_else(PoisonError::into_inner);
            for p in &pane_refs {
                let tervin = PaneId::new();
                out_panes.push(CcPane {
                    pane_id: tervin.as_str().to_string(),
                    tmux_id: p.id.clone(),
                    window: p.window.clone(),
                    active: p.active,
                    width: p.width,
                    height: p.height,
                    left: p.left,
                    top: p.top,
                    path: p.path.clone(),
                });
                routes.insert(
                    tervin.as_str().to_string(),
                    Route {
                        connection: connection_id.clone(),
                        tmux_pane: p.id.clone(),
                    },
                );
                map.insert(
                    p.id.clone(),
                    PaneBinding {
                        tervin,
                        window: p.window.clone(),
                        sink: None,
                    },
                );
            }
        }

        lock(&self.connections).insert(
            connection_id.clone(),
            Arc::new(Connection { control, panes }),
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
        let panes = Arc::clone(&conn.panes);
        conn.control
            .command_with(&capture_pane_command(&tmux_pane), move |reply| {
                if let Ok(reply) = reply {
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
                }
                if let Some(binding) = lock(&panes).get_mut(&tmux_pane) {
                    binding.sink = Some(sink);
                }
            })?;
        Ok(true)
    }

    /// Route a write, if this pane is one of ours. `None` means it is not, and the
    /// caller's next stop is the PTY registry.
    pub fn write(&self, pane_id: &str, data: &[u8]) -> Option<Result<(), ControlError>> {
        let (connection, tmux_pane) = {
            let routes = self.routes.read().unwrap_or_else(PoisonError::into_inner);
            let r = routes.get(pane_id)?;
            (r.connection.clone(), r.tmux_pane.clone())
        };
        let conn = lock(&self.connections).get(&connection).map(Arc::clone)?;
        Some(conn.control.send_bytes(&tmux_pane, data))
    }

    /// Route a resize the same way. Advisory: tmux's layout decides what it honours.
    pub fn resize(&self, pane_id: &str, cols: u16, rows: u16) -> Option<Result<(), ControlError>> {
        let (connection, tmux_pane) = {
            let routes = self.routes.read().unwrap_or_else(PoisonError::into_inner);
            let r = routes.get(pane_id)?;
            (r.connection.clone(), r.tmux_pane.clone())
        };
        let conn = lock(&self.connections).get(&connection).map(Arc::clone)?;
        Some(conn.control.resize_pane(&tmux_pane, cols, rows))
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
        if let Some(conn) = lock(&self.connections)
            .get(&route.connection)
            .map(Arc::clone)
        {
            lock(&conn.panes).remove(&route.tmux_pane);
        }
        true
    }

    /// Detach one connection cleanly. The `Ended` event arrives through the stream
    /// (`%exit`), so the cleanup and the announcement happen exactly once, on the
    /// same path an unasked-for end uses.
    pub fn detach(&self, connection_id: &str) -> Result<(), ControlError> {
        // The `let` is the point of this line, and it is the shape every other method
        // here uses. A `match` on the lookup keeps the guard alive for the whole match,
        // so `detach()` — a blocking `write_all` to tmux's stdin, with no timeout of its
        // own — ran under the registry lock. A server that has stopped draining its
        // client's stdin is the case `COMMAND_TIMEOUT` exists for, and with a send-keys
        // backlog already in the pipe that write blocks: every keystroke to every other
        // control-mode pane queues behind it, since `write` takes this same lock and
        // `pty_write` is synchronous on the keystroke path, and the reader thread's
        // `%exit` cleanup blocks on it too. Cloning the `Arc` first costs one refcount
        // and leaves the protocol call outside the lock.
        let conn = lock(&self.connections).get(connection_id).map(Arc::clone);
        match conn {
            Some(conn) => conn.control.detach(),
            None => Err(ControlError::Ended(
                "this control-mode connection has already ended".to_string(),
            )),
        }
    }
}
