//! A running pane going from one window to another (#980).
//!
//! A pane's output goes to one window at a time, and [`Route`] is the only thing that says
//! which. While a pane is on its way its output waits here, unread by anything, and it is read
//! once and in order by whichever window ends up with the pane. So nothing is drawn twice, no
//! command is recorded twice, and no exit is announced to a window that has let the pane go.
//!
//! **One decision.** A move is an entry in [`Moves`], and whoever sets its `ending` decides how it
//! ends: the window taking the panes, the deadline, a window closing, a full queue. Until then
//! the pane is the source window's, which keeps its terminal, so every failure before that
//! moment gives the pane back whole. The entry goes once the panes are let go, so no second move
//! can hold a pane the first is still reading out.
//!
//! Lock order: `closed_windows`, `under_way`, a route's `out`, then `pane_order`, a route's `typed`
//! or `panes`. `out` is never taken with `panes` held, because the sink holds `out` while it writes
//! to `panes`.

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Weak};
use std::time::Duration;

use parking_lot::Mutex;
use serde::Serialize;
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, Emitter, Manager, State};
use terminal_core::PtyEvent;
use tervin_core::PaneId;

use crate::commands::{CommandError, Result};
use crate::output_flow::{OutputFlow, Wait, ASKS_EVERY};
use crate::state::AppState;

/// What a target window is told, and it alone: a parcel is waiting, under this number.
pub const ARRIVING_EVENT: &str = "pane-move://arriving";

/// How long a pane may be held. Reading a full scrollback out of one window and into another is
/// well under two seconds; a pane that shows nothing for longer than this looks stuck.
pub const HOLD_LIMIT: Duration = Duration::from_secs(15);

/// How long a new window may take to say it is there: a cold webview on a loaded machine takes
/// several seconds, and nothing is held yet while it is waited for.
const WINDOW_WAIT: Duration = Duration::from_secs(20);

/// Output held for one pane before it goes back where it came from. Reached only where the
/// program cannot be made to wait (see [`crate::output_flow`]): about a second of the fastest
/// output a PTY gives, and a memory cost a machine running this many panes can carry.
const MAX_HELD: usize = 64 * 1024 * 1024;

type Process = Arc<dyn Fn(&Channel<InvokeResponseBody>, PtyEvent) + Send + Sync>;

/// Where one pane's output goes.
pub struct Route {
    out: Mutex<Out>,
    /// What was typed while the pane was held, or `None` while it is not.
    typed: Mutex<Option<Vec<Vec<u8>>>>,
    /// False until a reattached pane's replay is over: see `commands::pane_sink`.
    live: Arc<AtomicBool>,
    /// What its window has still to draw, counting what is held here.
    flow: OutputFlow,
    /// Itself, for the thread that asks its window, which keeps no route alive.
    me: Weak<Route>,
    process: Process,
}

struct Out {
    to: Channel<InvokeResponseBody>,
    stream: Stream,
    hold: Hold,
}

enum Hold {
    No,
    /// By this move, at the next byte that ends outside a sequence.
    Wanted(u64, Arc<dyn Fn() + Send + Sync>),
    Yes {
        events: Vec<PtyEvent>,
        bytes: usize,
        full: Option<Arc<dyn Fn() + Send + Sync>>,
    },
}

impl Route {
    pub fn new(
        to: Channel<InvokeResponseBody>,
        live: Arc<AtomicBool>,
        wait: Wait,
        process: impl Fn(&Channel<InvokeResponseBody>, PtyEvent) + Send + Sync + 'static,
    ) -> Arc<Self> {
        Arc::new_cyclic(|me| Self {
            me: me.clone(),
            flow: OutputFlow::new(to.id(), wait),
            out: Mutex::new(Out {
                to,
                stream: Stream::default(),
                hold: Hold::No,
            }),
            typed: Mutex::new(None),
            live,
            process: Arc::new(process),
        })
    }

    /// One event from the pane's PTY. The only way in, on whichever thread it arrives.
    pub fn event(&self, event: PtyEvent) {
        let mut out = self.out.lock();
        // Never held: the gates that keep a password out of a save read this now.
        if matches!(event, PtyEvent::SecureInput { .. }) {
            return (self.process)(&out.to, event);
        }
        if let PtyEvent::Chunk(chunk) = &event {
            if self.flow.sent(&chunk.pane_id, chunk.bytes.len()) {
                self.ask_while_it_waits(chunk.pane_id.clone());
            }
        }
        if let Hold::Yes {
            events,
            bytes,
            full,
        } = &mut out.hold
        {
            if let PtyEvent::Chunk(chunk) = &event {
                *bytes += chunk.bytes.len();
            }
            if *bytes > MAX_HELD {
                if let Some(full) = full.take() {
                    // On a thread of its own, because giving the pane back needs this lock.
                    std::thread::spawn(move || full());
                }
            }
            events.push(event);
            return;
        }
        self.pass(&mut out, event);
    }

    /// Ask the window where it is for as long as it keeps the program waiting. On the output's own
    /// channel, which reaches a page whose timers WebKit slows down.
    fn ask_while_it_waits(&self, pane: PaneId) {
        let me = self.me.clone();
        std::thread::spawn(move || loop {
            std::thread::sleep(ASKS_EVERY);
            let Some(route) = me.upgrade() else { return };
            let out = route.out.lock();
            if !route.flow.asks(&pane) {
                return;
            }
            let _ = out
                .to
                .send(InvokeResponseBody::Json(r#"{"kind":"waiting"}"#.into()));
        });
    }

    fn pass(&self, out: &mut Out, event: PtyEvent) {
        match &event {
            PtyEvent::Chunk(chunk) => out.stream.feed(&chunk.bytes),
            // Nothing follows an exit, so nothing can be half read.
            PtyEvent::Exited { .. } => out.stream = Stream::default(),
            PtyEvent::SecureInput { .. } => {}
        }
        (self.process)(&out.to, event);
        if out.stream.between_sequences() {
            if let Hold::Wanted(id, full) = &out.hold {
                let (id, full) = (*id, Arc::clone(full));
                Self::held(out, id, full);
            }
        }
    }

    fn held(out: &mut Out, id: u64, full: Arc<dyn Fn() + Send + Sync>) {
        out.hold = Hold::Yes {
            events: Vec::new(),
            bytes: 0,
            full: Some(full),
        };
        // On the output's own channel, so the window has every byte before it when it reads it.
        // Naming the move, because one said for a move that is over can be read during the next.
        let _ = out.to.send(InvokeResponseBody::Json(format!(
            r#"{{"kind":"held","move":{id}}}"#
        )));
    }

    /// Hold the pane's output and what is typed into it. `full` is called once if too much waits.
    fn hold(&self, state: &AppState, id: u64, full: Arc<dyn Fn() + Send + Sync>) {
        // Before the output, so nothing is written to a prompt the window has not drawn, and in
        // the order of writes, so a write that found the pane not held is over.
        {
            let _order = state.pane_order();
            self.typed.lock().get_or_insert_default();
        }
        let mut out = self.out.lock();
        if out.stream.between_sequences() {
            Self::held(&mut out, id, full);
        } else {
            out.hold = Hold::Wanted(id, full);
        }
    }

    /// Read what was held, in order, into `to` or where it went before, and then go on live.
    fn release(&self, state: &AppState, pane: &PaneId, to: Option<Channel<InvokeResponseBody>>) {
        {
            let mut out = self.out.lock();
            if let Some(to) = to {
                let waiting = match &out.hold {
                    Hold::Yes { bytes, .. } => *bytes,
                    _ => 0,
                };
                self.flow.moved(pane, to.id(), waiting);
                out.to = to;
            }
            if let Hold::Yes { events, .. } = std::mem::replace(&mut out.hold, Hold::No) {
                for event in events {
                    self.pass(&mut out, event);
                }
            }
        }
        // After the output lock: a program that has stopped reading until its output is taken
        // would keep this write waiting, and the output waits for the lock.
        let order = state.pane_order();
        let typed = self.typed.lock().take().unwrap_or_default();
        for data in typed {
            if let Err(e) = state.pane_write_in(&order, pane, &data) {
                tracing::warn!("what was typed into a moving pane was not written: {e}");
            }
        }
    }
}

/// Whether a stream of terminal output stands between sequences and between characters, as the
/// parser of the window's terminal has it (xterm's `VT500_TRANSITION_TABLE`).
#[derive(Default)]
struct Stream {
    at: At,
    /// The last byte was `C2`, which U+0080 to U+009F begin with: CSI and its kin in one character.
    c2: bool,
    /// Bytes still to come of a UTF-8 character.
    owed: usize,
}

#[derive(Default, Clone, Copy, PartialEq, Eq)]
enum At {
    #[default]
    Text,
    Escape,
    Csi,
    /// OSC, which BEL also ends.
    Osc,
    /// DCS, APC, PM and SOS.
    String,
}

impl Stream {
    fn between_sequences(&self) -> bool {
        self.at == At::Text && self.owed == 0
    }

    fn feed(&mut self, bytes: &[u8]) {
        let mut rest = bytes;
        while !rest.is_empty() {
            if self.at == At::Text && !self.c2 {
                // Text is most of what there is, and nothing else in it begins a sequence.
                match rest.iter().position(|b| matches!(b, 0x1b | 0xc2)) {
                    Some(next) => rest = &rest[next..],
                    None => break,
                }
            }
            let b = rest[0];
            rest = &rest[1..];
            let c1 = std::mem::replace(&mut self.c2, b == 0xc2) && (0x80..=0x9f).contains(&b);
            self.at = match (self.at, b) {
                (_, 0x9b) if c1 => At::Csi,
                (_, 0x9d) if c1 => At::Osc,
                (_, 0x90 | 0x98 | 0x9e | 0x9f) if c1 => At::String,
                (_, 0x18 | 0x1a) => At::Text,
                _ if c1 => At::Text,
                (_, 0x1b) => At::Escape,
                (At::Escape, b'[') => At::Csi,
                (At::Escape, b']') => At::Osc,
                (At::Escape, b'P' | b'X' | b'^' | b'_') => At::String,
                // `ESC ( B`: the byte after the intermediates ends it. A control character in the
                // middle is carried out and ends nothing.
                (At::Escape, 0x00..=0x2f | 0x7f | 0xc2) => At::Escape,
                (At::Escape, _) => At::Text,
                (At::Csi, 0x40..=0x7e) => At::Text,
                (At::Osc, 0x07) => At::Text,
                (at, _) => at,
            };
        }
        self.owed = owed(bytes, self.owed);
    }
}

/// How many bytes the character `bytes` ends in still needs, where `before` were owed at its start.
fn owed(bytes: &[u8], before: usize) -> usize {
    let tail = bytes
        .iter()
        .rev()
        .take_while(|b| **b & 0xc0 == 0x80)
        .count();
    let Some(lead) = bytes.len().checked_sub(tail + 1).map(|at| bytes[at]) else {
        return before.saturating_sub(tail);
    };
    let length = match lead {
        0xc0..=0xdf => 2,
        0xe0..=0xef => 3,
        0xf0..=0xf7 => 4,
        _ => return 0,
    };
    usize::saturating_sub(length, tail + 1)
}

struct Move {
    source: String,
    target: String,
    panes: Vec<PaneId>,
    parcel: Option<Vec<u8>>,
    /// How it ends is decided, and its panes are being let go. They are in no other move yet.
    ending: bool,
    done: tokio::sync::watch::Sender<Option<std::result::Result<(), String>>>,
}

/// How a move ended: `Ok` when the panes are the target's, or why they are the source's still.
pub type Outcome = tokio::sync::watch::Receiver<Option<std::result::Result<(), String>>>;

/// Every pane's route, and the moves under way.
#[derive(Default)]
pub struct Moves {
    routes: Mutex<HashMap<PaneId, Arc<Route>>>,
    under_way: Mutex<HashMap<u64, Move>>,
    next: AtomicU64,
    /// Workspace windows whose page has said it takes parcels.
    listening: Mutex<HashSet<String>>,
    /// Windows being opened for a move, which open no pane of their own.
    awaited: Mutex<HashSet<String>>,
}

impl Moves {
    pub fn awaited_labels(&self) -> Vec<String> {
        self.awaited.lock().iter().cloned().collect()
    }

    pub fn route(&self, pane: PaneId, route: Arc<Route>) {
        self.routes.lock().insert(pane, route);
    }

    pub fn forget(&self, pane: &PaneId) {
        self.routes.lock().remove(pane);
    }

    /// Do `act` for a pane that is in no move, and hold off any that would begin meanwhile.
    pub fn unless_moving<T>(&self, pane: &PaneId, act: impl FnOnce() -> T) -> Option<T> {
        let under_way = self.under_way.lock();
        let moving = under_way.values().any(|m| m.panes.contains(pane));
        (!moving).then(act)
    }

    fn route_of(&self, pane: &PaneId) -> Option<Arc<Route>> {
        self.routes.lock().get(pane).cloned()
    }

    /// A window has parsed `total` bytes of what came on `channel`. One nothing here sends to is
    /// of a pane that closed, went or came back since.
    pub fn parsed(&self, channel: u32, total: u64) {
        let found = {
            let routes = self.routes.lock();
            let mut routes = routes.iter();
            routes
                .find(|(_, route)| route.flow.is_for(channel))
                .map(|(pane, route)| (pane.clone(), Arc::clone(route)))
        };
        if let Some((pane, route)) = found {
            route.flow.parsed(&pane, channel, total);
        }
    }

    /// Whether `pane` is on its way to another window, so what is known of its prompt is old.
    pub fn is_held(&self, pane: &PaneId) -> bool {
        self.route_of(pane)
            .is_some_and(|route| route.typed.lock().is_some())
    }

    /// Keep `data` for a pane on its way, to be written when it arrives. False when it is not.
    pub fn keep_typed(&self, pane: &PaneId, data: &[u8]) -> bool {
        let Some(route) = self.route_of(pane) else {
            return false;
        };
        let mut typed = route.typed.lock();
        match typed.as_mut() {
            Some(typed) => {
                typed.push(data.to_vec());
                true
            }
            None => false,
        }
    }
}

fn refused(code: &str, why: impl std::fmt::Display) -> CommandError {
    CommandError::new(code, why)
}

/// Hold `panes`, all of them `source`'s, on their way to `target`.
pub fn begin(
    state: &Arc<AppState>,
    source: &str,
    target: &str,
    panes: Vec<PaneId>,
    limit: Duration,
) -> Result<(u64, Outcome)> {
    // None at all for a pane that shows a file: it has no session to hold (#1029).
    if (1..panes.len()).any(|i| panes[..i].contains(&panes[i])) {
        return Err(refused("pane_move_twice", "This pane is already moving."));
    }
    let (done, outcome) = tokio::sync::watch::channel(None);
    let closed = state.closed_windows.lock();
    if closed.contains(source) || closed.contains(target) {
        return Err(refused("no_window", "That window is not open any more."));
    }
    // Held across the checks and the entry, so one pane cannot be in two moves.
    let mut under_way = state.moves.under_way.lock();
    let mut routes = Vec::with_capacity(panes.len());
    for pane in &panes {
        if state.tmux_cc.holds(pane.as_str()) {
            return Err(refused(
                "pane_move_tmux",
                "A tmux pane belongs to its session's connection. Open the session in the other \
                 window from Connections.",
            ));
        }
        {
            let records = state.panes.read();
            let record = records
                .get(pane)
                .filter(|record| record.window == source)
                .ok_or_else(|| refused("no_pane", format!("No pane {pane} in this window.")))?;
            if record.supervisor_lost.is_some() {
                return Err(refused(
                    "pane_move_lost",
                    "Tervin cannot reach this pane's session, so there is nothing to move. Look \
                     for the session again first.",
                ));
            }
        }
        let route = state
            .moves
            .route_of(pane)
            .filter(|route| route.live.load(Ordering::Acquire))
            .ok_or_else(|| {
                refused(
                    "pane_move_starting",
                    "This pane is still being opened. Move it once it shows its prompt.",
                )
            })?;
        if under_way.values().any(|m| m.panes.contains(pane)) {
            return Err(refused("pane_move_twice", "This pane is already moving."));
        }
        routes.push(route);
    }
    let id = state.moves.next.fetch_add(1, Ordering::Relaxed) + 1;
    under_way.insert(
        id,
        Move {
            source: source.to_string(),
            target: target.to_string(),
            panes,
            parcel: None,
            ending: false,
            done,
        },
    );
    let full: Arc<dyn Fn() + Send + Sync> = {
        let state = Arc::downgrade(state);
        Arc::new(move || {
            if let Some(state) = state.upgrade() {
                give_back(
                    &state,
                    id,
                    "The pane printed more than Tervin holds while a pane moves. Try again once \
                     it is quieter.",
                );
            }
        })
    };
    // With the entry still locked, so nothing ends this move before its panes are held.
    for route in &routes {
        route.hold(state, id, Arc::clone(&full));
    }
    drop(under_way);
    drop(closed);
    let watched = Arc::downgrade(state);
    std::thread::spawn(move || {
        std::thread::sleep(limit);
        if let Some(state) = watched.upgrade() {
            give_back(&state, id, "The other window did not answer in time.");
        }
    });
    Ok((id, outcome))
}

/// The source's half: everything it had drawn, for the target to ask for.
pub fn send(state: &AppState, id: u64, source: &str, parcel: Vec<u8>) -> Result<(String, Outcome)> {
    let mut under_way = state.moves.under_way.lock();
    let entry = under_way
        .get_mut(&id)
        .filter(|m| m.source == source && m.parcel.is_none() && !m.ending)
        .ok_or_else(over)?;
    entry.parcel = Some(parcel);
    Ok((entry.target.clone(), entry.done.subscribe()))
}

/// The parcel, for the window it is addressed to.
pub fn parcel(state: &AppState, id: u64, target: &str) -> Result<Vec<u8>> {
    let mut under_way = state.moves.under_way.lock();
    under_way
        .get_mut(&id)
        .filter(|m| m.target == target && !m.ending)
        // Left empty rather than absent, so the source's close still reads it as sent.
        .and_then(|m| m.parcel.as_mut().map(std::mem::take))
        .ok_or_else(over)
}

fn over() -> CommandError {
    refused(
        "pane_move_over",
        "This move is over: the pane is in the window it came from.",
    )
}

/// The target has drawn every pane and takes them, each with the channel its output goes to now.
/// Answers which of them are reading a password.
pub fn take(
    state: &AppState,
    id: u64,
    target: &str,
    mut channels: HashMap<String, Channel<InvokeResponseBody>>,
) -> Result<Vec<String>> {
    // Held until the panes say they are the target's, so a target closing now either is seen
    // here or finds them when it ends its own panes.
    let closed = state.closed_windows.lock();
    if closed.contains(target) {
        return Err(over());
    }
    let (source, moved) = {
        let mut under_way = state.moves.under_way.lock();
        let mut panes = state.panes.write();
        let entry = under_way
            .get_mut(&id)
            .filter(|m| {
                m.target == target
                    && m.parcel.is_some()
                    && !m.ending
                    && m.panes.iter().all(|p| channels.contains_key(p.as_str()))
                    // One closed or lost meanwhile: what is left goes back, not on its own.
                    && m.panes
                        .iter()
                        .all(|p| panes.get(p).is_some_and(|p| p.supervisor_lost.is_none()))
            })
            .ok_or_else(over)?;
        entry.ending = true;
        for pane in &entry.panes {
            if let Some(record) = panes.get_mut(pane) {
                record.window = target.to_string();
            }
        }
        (entry.source.clone(), entry.panes.clone())
    };
    drop(closed);
    if let Some(places) = state.pane_places.lock().get_mut(&source) {
        places.retain(|place| moved.iter().all(|p| p.as_str() != place.pane_id));
    }
    for pane in &moved {
        // The window that was showing an agent this screen has none of it to show any more.
        state
            .screens
            .watches
            .end(pane.as_str(), crate::ctl::screen_wait::End::Moved);
        if let Some(route) = state.moves.route_of(pane) {
            route.release(state, pane, channels.remove(pane.as_str()));
        }
    }
    finished(state, id, Ok(()));
    Ok(moved
        .iter()
        .filter(|pane| state.is_secure_input(pane))
        .map(ToString::to_string)
        .collect())
}

/// The panes are let go: they can move again, and whoever waits for the end hears it.
fn finished(state: &AppState, id: u64, how: std::result::Result<(), String>) {
    let entry = state.moves.under_way.lock().remove(&id);
    if let Some(entry) = entry {
        entry.done.send_replace(Some(how));
    }
}

/// End a move with its panes where they were. Nothing happens where it is over already.
pub fn give_back(state: &AppState, id: u64, why: &str) {
    let panes = match state.moves.under_way.lock().get_mut(&id) {
        Some(entry) if !entry.ending => {
            entry.ending = true;
            entry.panes.clone()
        }
        _ => return,
    };
    for pane in &panes {
        if let Some(route) = state.moves.route_of(pane) {
            route.release(state, pane, None);
        }
    }
    finished(state, id, Err(why.to_string()));
}

/// Whether anything is on its way out of `label`.
pub fn is_leaving(state: &AppState, label: &str) -> bool {
    let under_way = state.moves.under_way.lock();
    under_way.values().any(|m| m.source == label)
}

/// Wait for what is on its way out of `label`. False where some of it came back, and then the
/// window that has it must stay open: closing it would end what the person moved away to keep.
pub fn all_left(state: &AppState, label: &str) -> bool {
    let going: Vec<Outcome> = {
        let under_way = state.moves.under_way.lock();
        let of_label = under_way.values().filter(|m| m.source == label);
        of_label.map(|m| m.done.subscribe()).collect()
    };
    // Every move ends by its own deadline, so this does too.
    going.into_iter().all(|mut outcome| loop {
        if let Some(how) = &*outcome.borrow_and_update() {
            break how.is_ok();
        }
        if outcome.has_changed().is_err() {
            break false;
        }
        std::thread::sleep(Duration::from_millis(20));
    })
}

/// `label` is closed. What was coming to it goes back, and what it has just taken is let through
/// first, so that its panes end whole when the window's do.
pub fn window_closed(state: &AppState, label: &str) {
    state.moves.listening.lock().remove(label);
    let touches = |m: &Move| m.source == label || m.target == label;
    let ids: Vec<u64> = {
        let under_way = state.moves.under_way.lock();
        let of_label = under_way.iter().filter(|(_, m)| touches(m));
        of_label.map(|(id, _)| *id).collect()
    };
    for id in ids {
        give_back(state, id, "The window closed while the pane was moving.");
        while state.moves.under_way.lock().contains_key(&id) {
            std::thread::sleep(Duration::from_millis(5));
        }
    }
}

// ============================================================ commands

/// A window a tab or a pane can be moved to.
#[derive(Debug, Serialize)]
pub struct OtherWindow {
    pub label: String,
    /// 1 for the first window, and the number in its label after that.
    pub number: u32,
    /// The folders its panes are in, by name, to tell two windows apart.
    pub folders: Vec<String>,
    /// The pointer is over it.
    pub under_pointer: bool,
}

/// How many folders name a window in a list: a row has room for this many before it is cut.
const NAMED_FOLDERS: usize = 3;

/// The other workspace windows on screen.
#[tauri::command]
pub async fn pane_move_windows(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    window: tauri::Window,
) -> Result<Vec<OtherWindow>> {
    let pointer = app.cursor_position().ok();
    let mut others: Vec<OtherWindow> = app
        .webview_windows()
        .into_iter()
        .filter(|(label, other)| {
            crate::window::is_workspace(label)
                && label != window.label()
                // A `main` put away is still running, and a tab sent to it would vanish.
                && other.is_visible().unwrap_or(false)
        })
        .map(|(label, other)| {
            let mut folders: Vec<String> = state
                .panes
                .read()
                .values()
                .filter(|pane| pane.window == label)
                .filter_map(|pane| {
                    std::path::Path::new(pane.builder.cwd())
                        .file_name()
                        .map(|name| name.to_string_lossy().into_owned())
                })
                .collect();
            folders.sort();
            folders.dedup();
            folders.truncate(NAMED_FOLDERS);
            OtherWindow {
                number: crate::window::number(&label),
                folders,
                // shortcut: two other windows that overlap under the pointer both say yes, and
                // the lowest number is taken; nothing here reads which is in front.
                under_pointer: pointer.is_some_and(|p| {
                    let (Ok(at), Ok(size)) = (other.outer_position(), other.outer_size()) else {
                        return false;
                    };
                    !other.is_minimized().unwrap_or(false)
                        && (f64::from(at.x)..f64::from(at.x) + f64::from(size.width)).contains(&p.x)
                        && (f64::from(at.y)..f64::from(at.y) + f64::from(size.height))
                            .contains(&p.y)
                }),
                label,
            }
        })
        .collect();
    others.sort_by_key(|other| other.number);
    Ok(others)
}

/// A move under way: its number, and the window it goes to, so more tabs can follow it there.
#[derive(serde::Serialize)]
pub struct Begun {
    id: u64,
    window: String,
}

/// Hold `panes` for a move to the window `to`, or to a new one. Answers the move's number; each
/// pane's own channel then says `held` after the last byte this window has.
#[tauri::command]
pub async fn pane_move_begin(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    window: tauri::Window,
    panes: Vec<String>,
    to: Option<String>,
) -> Result<Begun> {
    let source = window.label().to_string();
    if !crate::window::is_workspace(&source) {
        return Err(refused(
            "not_a_workspace_window",
            "The quick terminal's pane stays in its own window.",
        ));
    }
    let opened = to.is_none();
    let target = match to {
        Some(label) => {
            if label == source
                || !crate::window::is_workspace(&label)
                || app.get_webview_window(&label).is_none()
            {
                return Err(refused("no_window", "That window is not open any more."));
            }
            label
        }
        None => {
            let _making = crate::window::making();
            let label = crate::window::free_label(&app);
            state.moves.awaited.lock().insert(label.clone());
            if let Err(e) = crate::window::build_workspace(&app, &label) {
                state.moves.awaited.lock().remove(&label);
                return Err(refused("window_new", e));
            }
            label
        }
    };
    let until = tokio::time::Instant::now() + WINDOW_WAIT;
    while !state.moves.listening.lock().contains(&target) {
        if tokio::time::Instant::now() >= until {
            close_if_empty(&app, &state, &target, opened);
            return Err(refused(
                "pane_move_no_answer",
                "The other window did not get ready in time. Nothing was moved.",
            ));
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    let panes = panes.into_iter().map(PaneId::from_external).collect();
    let begun = begin(state.inner(), &source, &target, panes, HOLD_LIMIT);
    let (id, mut outcome) = match begun {
        Ok(begun) => begun,
        Err(e) => {
            close_if_empty(&app, &state, &target, opened);
            return Err(e);
        }
    };
    if opened {
        let state = Arc::clone(state.inner());
        let target = target.clone();
        tauri::async_runtime::spawn(async move {
            let failed = {
                let kept = outcome.wait_for(Option::is_some).await;
                !matches!(kept.as_deref(), Ok(Some(Ok(()))))
            };
            if failed {
                // Its page takes down what it had drawn of the move a moment after the host hears.
                for _ in 0..20 {
                    if !state.window_files.holds_any(&target) {
                        break;
                    }
                    tokio::time::sleep(Duration::from_millis(50)).await;
                }
                close_if_empty(&app, &state, &target, true);
            }
        });
    }
    Ok(Begun { id, window: target })
}

/// This window gave away its last tab. One opened after the first closes, as it would if its last
/// tab had been closed in it; the first stays, because closing it only hides it.
#[tauri::command]
pub async fn pane_move_emptied(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    window: tauri::Window,
) -> Result<()> {
    if window.label() != crate::window::MAIN_WINDOW {
        close_if_empty(&app, &state, window.label(), true);
    }
    Ok(())
}

/// A window opened for a move that did not happen has nothing in it, and goes.
fn close_if_empty(app: &AppHandle, state: &AppState, label: &str, opened: bool) {
    state.moves.awaited.lock().remove(label);
    if !opened || !closed_as_empty(state, label) {
        return;
    }
    if let Some(window) = app.get_webview_window(label) {
        crate::window::closed(app, label);
        let _ = window.destroy();
    }
}

/// Mark `label` closed if nothing is in it or on its way there. False where something is.
pub fn closed_as_empty(state: &AppState, label: &str) -> bool {
    // Marked closed under the lock a move is taken under, so none arrives after the look.
    let mut closed = state.closed_windows.lock();
    let coming = state
        .moves
        .under_way
        .lock()
        .values()
        .any(|m| m.target == label && !m.ending);
    let shell = || state.panes.read().values().any(|p| p.window == label);
    if coming || shell() || state.window_files.holds_any(label) {
        return false;
    }
    closed.insert(label.to_string());
    true
}

/// Send the parcel of move `Tervin-Move`, and wait for how it ends. The body is the parcel's own
/// bytes: a screen is terminal output and does not become JSON.
#[tauri::command]
pub async fn pane_move_send(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    window: tauri::Window,
    request: tauri::ipc::Request<'_>,
) -> Result<()> {
    let id = request
        .headers()
        .get("tervin-move")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse::<u64>().ok())
        .ok_or_else(over)?;
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err(refused("pane_move_body", "A parcel is raw bytes."));
    };
    let (target, mut outcome) = send(&state, id, window.label(), bytes.clone())?;
    if let Err(e) = app.emit_to(
        tauri::EventTarget::webview_window(&target),
        ARRIVING_EVENT,
        id,
    ) {
        give_back(&state, id, &e.to_string());
    }
    let ended = outcome
        .wait_for(Option::is_some)
        .await
        .map_err(|_| over())?;
    match &*ended {
        Some(Err(why)) => Err(refused("pane_move_returned", why)),
        _ => Ok(()),
    }
}

/// Either window gives up: the panes go on where they were.
#[tauri::command]
pub async fn pane_move_give_up(
    state: State<'_, Arc<AppState>>,
    window: tauri::Window,
    id: u64,
    why: String,
) -> Result<()> {
    let ours = state
        .moves
        .under_way
        .lock()
        .get(&id)
        .is_some_and(|m| m.source == window.label() || m.target == window.label());
    if ours {
        let state = Arc::clone(state.inner());
        crate::commands::blocking(move || {
            give_back(&state, id, &why);
            Ok(())
        })
        .await?;
    }
    Ok(())
}

/// This window's page takes parcels from now on. Answers whether it was opened for one, in which
/// case it opens no pane of its own.
#[tauri::command]
pub fn pane_move_listening(state: State<'_, Arc<AppState>>, window: tauri::Window) -> bool {
    let label = window.label();
    state.moves.listening.lock().insert(label.to_string());
    state.moves.awaited.lock().remove(label)
}

/// The parcel of move `id`, for the window it was sent to.
#[tauri::command]
pub fn pane_move_parcel(
    state: State<'_, Arc<AppState>>,
    window: tauri::Window,
    id: u64,
) -> Result<tauri::ipc::Response> {
    parcel(&state, id, window.label()).map(tauri::ipc::Response::new)
}

/// Take the panes of move `id`: from here on they are this window's. Each pane comes with the
/// channel its output goes to, what was held first. Answers the panes reading a password.
#[tauri::command]
pub async fn pane_move_take(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    webview: tauri::Webview,
    id: u64,
    panes: Vec<(String, tauri::ipc::JavaScriptChannelId)>,
) -> Result<Vec<String>> {
    let label = webview.label().to_string();
    let channels = panes
        .into_iter()
        .map(|(pane, channel)| (pane, channel.channel_on(webview.clone())))
        .collect();
    let state = Arc::clone(state.inner());
    let taken = {
        let label = label.clone();
        // Off the runtime: a long queue is read here.
        crate::commands::blocking(move || take(&state, id, &label, channels)).await?
    };
    if let Some(window) = app.get_webview_window(&label) {
        let _ = window.set_focus();
    }
    Ok(taken)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn after(chunks: &[&[u8]]) -> bool {
        let mut stream = Stream::default();
        for chunk in chunks {
            stream.feed(chunk);
        }
        stream.between_sequences()
    }

    #[test]
    fn a_pane_is_held_only_between_sequences_and_between_characters() {
        for clean in [
            &[b"plain".as_slice()][..],
            &[b"\x1b[31mred\x1b[0m"],
            &[b"\x1b[3", b"1m"],
            &[b"\x1b]0;title", b" goes on\x07"],
            &[b"\x1b]0;title\x1b", b"\\"],
            &[b"\x1bP1$r0m", b"\x1b\\"],
            &[b"\x1b(", b"B"],
            &["\u{e9}".as_bytes()],
            &["\u{9b}31m".as_bytes()],
            &["\u{9d}0;title\u{9c}".as_bytes()],
            &[b"\xc2", b"\xa9"],
            &[b"\xf0\x9f", b"\x98", b"\x80"],
        ] {
            assert!(after(clean), "{clean:?} ends between sequences");
        }
        for cut in [
            &[b"x\x1b".as_slice()][..],
            &[b"\x1b[3"],
            &[b"\x1b[3", b"1"],
            &[b"\x1b]0;title", b" goes on"],
            // BEL ends an OSC and nothing else.
            &[b"\x1bPq#0", b"\x07"],
            &[b"\x1b("],
            // A control character inside a sequence does not end it.
            &[b"\x1b\0"],
            &[b"\x1b[3\r"],
            &["\u{9b}31".as_bytes()],
            &[b"\xc2", b"\x9b31"],
            &[b"\xc3"],
            &[b"\xf0\x9f", b"\x98"],
        ] {
            assert!(!after(cut), "{cut:?} ends inside one");
        }
    }
}
