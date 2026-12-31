//! A followed tmux session (#967): the window's tabs keep step with tmux's windows and splits, and
//! what is pressed in such a tab runs in tmux.
//!
//! tmux is the authority on the arrangement. Any line that may have changed it makes this module ask
//! tmux again, and what differs goes to the window whole ([`CcEvent::Arranged`]). The window answers only with the
//! grid each pane is drawn at, and [`Follow::settle`] turns those into the window size and layout
//! tmux is told. What was told is not reported back, or the two would answer each other for ever.
//!
//! **Whose size a window has** (#1005). A size stated for a window in control mode caps it for every
//! client, whatever `window-size` says, so a small split here would shrink somebody's terminal.
//! `ignore-size` is what tmux has against that: a client with it counts only while every client
//! attached to the server has it. So Tervin has it while a terminal shows one of these windows, and
//! while nobody else is attached, for the terminal that comes next ([`Follow::share`]).

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex, OnceLock, PoisonError, RwLock, Weak};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use session_manager::tmux_control::{
    arranged, capture_pane_command, clients, panes, tmux_id, Arranged, Client, ControlError,
    ControlMode, PaneRef, Reply, ARRANGED_COMMAND, CLIENTS_COMMAND, ORDER_SUBSCRIPTION,
    PANES_COMMAND,
};
use session_manager::tmux_layout::{Cell, Layout};
use tervin_core::PaneId;

use super::cards::{self, Found, Hooks, Live, Signers};
use super::{
    lock, AttachedSession, ByteSink, CcEvent, CcEventSink, CcPane, CcWindow, Connection,
    PaneBinding, Route, HOST_PANES,
};

/// How many lines above its screen a pane opens with. A pane here keeps 10,000 by default, and a
/// hundred fewer leave the line saying that tmux holds more in sight. The capability note says the
/// number.
pub const HISTORY_ROWS: u32 = 9_900;

/// How long drawn sizes are gathered before tmux is told. A dragged divider resizes both its
/// neighbours, one report each, and half of such a pair is an arrangement nobody asked for.
const SETTLE: Duration = Duration::from_millis(50);

/// How long until something the queue to tmux refused is tried again. Nothing else would bring the
/// tabs back in step, and a second is soon enough for a client that was not reading at all.
const AGAIN: Duration = Duration::from_secs(1);

/// What a tab drawn from tmux can ask of it.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "do", rename_all = "camelCase")]
pub enum Act {
    NewWindow,
    SplitRight,
    SplitDown,
    /// Ends what runs in the pane.
    KillPane,
    /// Ends what runs in these panes of the window. Both are named by the question that was answered:
    /// a pane may have left the window since, or come to it.
    KillWindow {
        window: String,
        panes: Vec<String>,
    },
    Zoom,
    Unzoom,
    #[serde(rename_all = "camelCase")]
    Swap {
        with_pane: String,
    },
    /// Move a window along the session's, to one side of another.
    MoveWindow {
        window: String,
        beside: String,
        after: bool,
    },
    /// Move the pane beside one of another window. A window left without panes goes; the
    /// program runs on.
    #[serde(rename_all = "camelCase")]
    MovePane {
        with_pane: String,
    },
    /// Move the pane to a window of its own, after the one it was in.
    BreakPane,
}

/// A window's splits as the UI draws them, with sizes in cells.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum CcNode {
    #[serde(rename_all = "camelCase")]
    Leaf { pane_id: String },
    #[serde(rename_all = "camelCase")]
    Split {
        /// `row` for side by side.
        direction: &'static str,
        children: Vec<CcNode>,
        sizes: Vec<u16>,
    },
}

pub(super) struct Follow {
    id: String,
    host: bool,
    session: Mutex<String>,
    panes: Arc<Mutex<HashMap<String, PaneBinding>>>,
    routes: Arc<RwLock<HashMap<String, Route>>>,
    signers: Arc<Signers>,
    events: CcEventSink,
    state: Mutex<State>,
    /// Weak, because closures waiting in the client's reply queue hold this: see
    /// [`Connection::panes`] for the cycle.
    conn: OnceLock<Weak<Connection>>,
    /// tmux's name for this client.
    client: OnceLock<String>,
    /// What tells this tmux server from every other: its process and when it started.
    server: OnceLock<String>,
}

#[derive(Default)]
struct State {
    windows: HashMap<String, Win>,
    /// The grid each tmux pane is drawn at here.
    drawn: HashMap<String, (u16, u16)>,
    /// tmux panes this window stopped showing without ending them.
    hidden: HashSet<String>,
    asking: bool,
    ask_again: bool,
    /// An arrangement was dropped because a size drawn here was not told yet.
    missed: bool,
    /// The windows' order as the UI last heard it.
    order: Vec<String>,
    /// The size last stated for the client as a whole.
    client_size: (u16, u16),
    /// Whether this client has `ignore-size`. `None` before tmux 3.2, which has no such flag.
    ignoring: Option<bool>,
    /// A terminal shows these windows, so their size is that terminal's.
    theirs: bool,
    /// Another client shows them and is held to the size drawn here.
    shared: bool,
}

struct Win {
    layout: Layout,
    /// The layout the UI last heard of, or that tmux was last told on its behalf.
    line: String,
    zoomed: Option<String>,
    /// The size last asked for.
    asked: Option<(u16, u16)>,
    /// Told, and tmux has not answered.
    telling: bool,
    /// A report of drawn sizes waits for [`SETTLE`].
    waiting: bool,
    /// [`CcWindow::held`] and [`CcWindow::shared`], as the UI last heard them.
    held: bool,
    shared: bool,
    /// Not held any more, and the layout drawn here not stated since.
    let_go: bool,
}

impl Follow {
    pub(super) fn new(
        id: String,
        host: bool,
        session: String,
        panes: Arc<Mutex<HashMap<String, PaneBinding>>>,
        routes: Arc<RwLock<HashMap<String, Route>>>,
        signers: Arc<Signers>,
        events: CcEventSink,
    ) -> Arc<Self> {
        Arc::new(Self {
            id,
            host,
            session: Mutex::new(session),
            panes,
            routes,
            signers,
            events,
            state: Mutex::default(),
            conn: OnceLock::new(),
            client: OnceLock::new(),
            server: OnceLock::new(),
        })
    }

    pub(super) fn bind(&self, conn: &Arc<Connection>) {
        let _ = self.conn.set(Arc::downgrade(conn));
    }

    fn conn(&self) -> Option<Arc<Connection>> {
        self.conn.get()?.upgrade()
    }

    /// Learn who else is attached, before this client states a size.
    pub(super) fn meet(&self, control: &ControlMode, size: (u16, u16)) -> Result<(), ControlError> {
        // A tmux without one of these refuses it, and what it cannot do is said where it shows.
        let known = |command: &str| match control.command(command) {
            Ok(_) => Ok(true),
            Err(ControlError::Refused(_)) => Ok(false),
            Err(e) => Err(e),
        };
        {
            let ignoring = known(&ignore_size(true))?.then_some(true);
            let mut state = lock(&self.state);
            state.client_size = size;
            state.ignoring = ignoring;
        }
        known(ORDER_SUBSCRIPTION)?;
        let name = control.command("display-message -p '#{pid}.#{start_time} #{client_name}'")?;
        let name = name.text();
        let (server, client) = name.trim().split_once(' ').unwrap_or_default();
        // Another machine's could be the same, and nothing is kept of a shell there.
        if !self.host {
            let _ = self.server.set(server.to_string());
        }
        let _ = self.client.set(client.to_string());
        let clients = clients(&control.command(CLIENTS_COMMAND)?)?;
        self.share(control, &clients);
        Ok(())
    }

    fn server(&self) -> &str {
        self.server.get().map_or("", String::as_str)
    }

    /// Output of a pane no tab here has open.
    pub(super) fn unseen(&self, tmux_pane: &str, bytes: &[u8]) {
        self.signers.unseen(self.server(), tmux_pane, bytes);
    }

    /// Start a shell in tmux with the hook, where Tervin can: `command`, then what gives it that,
    /// answers with the pane it made. The shell's secret is known before its first byte is read.
    fn start(
        &self,
        control: &ControlMode,
        command: &str,
        hooks: Option<&Hooks>,
        near: &str,
    ) -> Result<String, ControlError> {
        let pane = |reply: &Reply| {
            let text = reply.text();
            let (pane, pid) = text.trim().split_once(' ').unwrap_or_default();
            (pane.to_string(), pid.to_string())
        };
        if let Some(launch) = hooks.and_then(|hooks| cards::launch(control, hooks, near)) {
            let (signers, server) = (Arc::clone(&self.signers), self.server().to_string());
            let command = format!("{command}{}", launch.words());
            let batch = launch.batch;
            let made = control.command_first(&command, move |reply| {
                let (pane, pid) = pane(reply);
                signers.keep(&server, &pane, &pid, batch);
            });
            // tmux before 3.0 has no `-e`. Refused, it made nothing, and is asked without.
            if !matches!(made, Err(ControlError::Refused(_))) {
                return made.map(|reply| pane(&reply).0);
            }
        }
        control.command(command).map(|reply| pane(&reply).0)
    }

    /// Tell the first pane of a session started here which shell to become ([`cards::First`]).
    pub(super) fn start_first(
        &self,
        control: &ControlMode,
        hooks: &Hooks,
        first: &cards::First,
    ) -> Result<(), ControlError> {
        // Known by the name only it was started with: a hook of the person's can have opened
        // others, and one of those can be the active one.
        let listed =
            control.command("list-panes -s -F '#{pane_id} #{pane_pid} #{pane_start_command}'")?;
        let text = listed.text();
        let Some(line) = text.lines().find(|line| first.is_in(line)) else {
            return Ok(());
        };
        let mut words = line.splitn(3, ' ');
        let (Some(pane), Some(pid)) = (words.next(), words.next()) else {
            return Ok(());
        };
        let launch = cards::launch(control, hooks, pane);
        let shell = cards::First::shell(control, pane, launch.as_ref());
        if let Some(launch) = launch {
            // Before it is told, or its first mark could come first.
            self.signers.keep(self.server(), pane, pid, launch.batch);
        }
        if let Err(e) = first.tell(&shell) {
            tracing::warn!("the first shell of a tmux session starts without cards: {e}");
            self.signers.forget(self.server(), pane);
        }
        Ok(())
    }

    /// Decide from who is attached whether the sizes drawn here count, and tell tmux where that
    /// changed.
    fn share(&self, control: &ControlMode, clients: &[Client]) {
        let Some(me) = clients.iter().find(|c| Some(&c.name) == self.client.get()) else {
            return;
        };
        let others: Vec<&Client> = clients.iter().filter(|c| c.name != me.name).collect();
        let with_us = |c: &&&Client| c.windows.iter().any(|w| me.windows.contains(w));
        let terminal = others
            .iter()
            .filter(with_us)
            .any(|c| !c.control && !c.uncounted);
        let control_too = others.iter().filter(with_us).any(|c| c.control);
        let (ignore, (cols, rows)) = {
            let mut state = lock(&self.state);
            state.theirs = terminal && state.ignoring.is_some();
            // Another control client is not given way to: one that states no size, as a script
            // does, looks the same from here, and giving way to it leaves nobody to size the window.
            state.shared = !state.theirs && (terminal || control_too);
            let ignore = state.theirs || others.is_empty();
            if state.ignoring.is_none_or(|now| now == ignore) {
                return;
            }
            (ignore, state.client_size)
        };
        // The flag alone resizes nothing; a size stated after it makes tmux work them all out.
        let sent = control.command_pair(
            (&ignore_size(ignore), |_| {}),
            (&format!("refresh-client -C {cols}x{rows}"), |_| {}),
        );
        if sent.is_ok() {
            lock(&self.state).ignoring = Some(ignore);
        }
    }

    pub(super) fn renamed(&self, session: String) {
        *lock(&self.session) = session;
    }

    /// Ask tmux how the session stands. One question at a time: a drag in another client is a line
    /// for every step of it.
    ///
    /// Sent from a thread of its own: most callers are the connection's reader, and a question the
    /// queue refuses is asked again until it is taken.
    pub(super) fn ask(self: &Arc<Self>) {
        {
            let mut state = lock(&self.state);
            if state.asking {
                state.ask_again = true;
                return;
            }
            state.asking = true;
            state.ask_again = false;
        }
        let me = Arc::clone(self);
        std::thread::spawn(move || {
            while let Some(Err(e)) = me.question() {
                if !matches!(e, ControlError::NotSent) {
                    break;
                }
                std::thread::sleep(AGAIN);
            }
        });
    }

    fn question(self: &Arc<Self>) -> Option<Result<(), ControlError>> {
        let windows = Arc::new(Mutex::new(None));
        let heard = Arc::clone(&windows);
        let me = Arc::clone(self);
        let sent = self.conn().map(|conn| {
            let attached = Arc::clone(self);
            conn.control
                .command_with(CLIENTS_COMMAND, move |reply: Result<Reply, _>| {
                    let clients = reply.and_then(|r| clients(&r));
                    if let (Ok(clients), Some(conn)) = (clients, attached.conn()) {
                        attached.share(&conn.control, &clients);
                    }
                })?;
            conn.control.command_pair(
                (ARRANGED_COMMAND, move |reply: Result<Reply, _>| {
                    *lock(&heard) = reply.and_then(|r| arranged(&r)).ok();
                }),
                (PANES_COMMAND, move |reply: Result<Reply, _>| {
                    let windows = lock(&windows).take();
                    let panes = reply.and_then(|r| panes(&r)).ok();
                    if let (Some(windows), Some(panes)) = (windows, panes) {
                        if let Some(session) = me.merge(windows, panes) {
                            (me.events)(CcEvent::Arranged(session));
                        }
                        me.resettle();
                    }
                    let again = {
                        let mut state = lock(&me.state);
                        state.asking = false;
                        std::mem::take(&mut state.ask_again)
                    };
                    if again {
                        me.ask();
                    }
                }),
            )
        });
        if !matches!(sent, Some(Ok(()) | Err(ControlError::NotSent))) {
            lock(&self.state).asking = false;
        }
        sent
    }

    /// Take in what tmux listed. `None` where the window already shows it, or where a size drawn here
    /// is still to be told or answered, which would undo what the person just dragged: tmux is asked
    /// again after it.
    pub(super) fn merge(
        &self,
        windows: Vec<Arranged>,
        mut listed: Vec<PaneRef>,
    ) -> Option<AttachedSession> {
        if self.host && windows.len().max(listed.len()) > HOST_PANES {
            tracing::warn!(connection = %self.id, "a host listed more than {HOST_PANES} windows or panes");
            return None;
        }
        let mut state = lock(&self.state);
        if state.windows.values().any(|w| w.telling || w.waiting) {
            state.missed = true;
            return None;
        }
        state.missed = false;

        // Where a pane is drawn is where it is acted on.
        for window in &windows {
            for id in window.layout.iter().flat_map(Layout::panes) {
                if let Some(pane) = listed.iter_mut().find(|p| p.id == id) {
                    pane.window.clone_from(&window.id);
                }
            }
        }

        // A pane tmux lists and no layout holds is a floating one, which is not drawn.
        let mut shown: HashMap<&str, &PaneRef> = HashMap::new();
        let mut layouts: HashMap<&str, Layout> = HashMap::new();
        for window in &windows {
            let Some(layout) = &window.layout else {
                continue;
            };
            for id in layout.panes() {
                if let Some(pane) = listed.iter().find(|p| p.id == id) {
                    if !state.hidden.contains(id) {
                        shown.insert(&pane.id, pane);
                    }
                }
            }
            layouts.insert(&window.id, layout.clone());
        }

        let mut out_panes = Vec::with_capacity(shown.len());
        let mut names: HashMap<String, String> = HashMap::new();
        let mut respawned = false;
        {
            let mut map = lock(&self.panes);
            let mut routes = self.routes.write().unwrap_or_else(PoisonError::into_inner);
            map.retain(|id, binding| {
                let now = listed.iter().find(|p| &p.id == id);
                // One that was respawned holds another shell, and is drawn as another pane.
                let same = now.is_some_and(|p| p.pid == binding.pid);
                let stays = same && shown.contains_key(id.as_str());
                if !stays {
                    respawned |= now.is_some() && !same;
                    routes.remove(binding.tervin.as_str());
                    // One only hidden here runs on.
                    if !same {
                        self.signers.forget(self.server(), id);
                    }
                }
                stays
            });
            for pane in listed.iter().filter(|p| shown.contains_key(p.id.as_str())) {
                let binding = map.entry(pane.id.clone()).or_insert_with(|| {
                    let tervin = PaneId::new();
                    routes.insert(
                        tervin.as_str().to_string(),
                        Route {
                            connection: self.id.clone(),
                            tmux_pane: pane.id.clone(),
                            written: std::sync::atomic::AtomicU64::new(0),
                        },
                    );
                    PaneBinding {
                        tervin,
                        window: String::new(),
                        pid: pane.pid.clone(),
                        tty: pane.tty.clone(),
                        sink: None,
                    }
                });
                binding.window.clone_from(&pane.window);
                names.insert(pane.id.clone(), binding.tervin.as_str().to_string());
                out_panes.push(CcPane::new(&binding.tervin, pane));
            }
        }

        let (theirs, shared) = (state.theirs, state.shared);
        let mut changed = respawned;
        let mut next = HashMap::new();
        let mut out_windows = Vec::with_capacity(windows.len());
        for window in &windows {
            let Some(layout) = layouts.remove(window.id.as_str()) else {
                continue;
            };
            let Some(node) = node(&layout, &names) else {
                continue;
            };
            let zoomed = window
                .zoomed
                .then(|| listed.iter().find(|p| p.window == window.id && p.active))
                .flatten()
                .map(|p| p.id.clone());
            let line = layout.line();
            let before = state.windows.remove(&window.id);
            let size = (layout.width, layout.height);
            // Or `window-size` is `manual`, or a tmux that cannot be told apart from one.
            let held = theirs
                || before
                    .as_ref()
                    .is_some_and(|w| w.asked.is_some_and(|asked| asked != size));
            changed |= before.as_ref().is_none_or(|w| {
                w.line != line || w.zoomed != zoomed || w.held != held || w.shared != shared
            });
            out_windows.push(CcWindow {
                id: window.id.clone(),
                name: window.name.clone(),
                active: window.active,
                zoomed: zoomed.as_ref().and_then(|id| names.get(id).cloned()),
                layout: Some(node),
                held: held.then_some(size),
                shared,
            });
            next.insert(
                window.id.clone(),
                Win {
                    layout,
                    line,
                    zoomed,
                    asked: before.as_ref().and_then(|w| w.asked),
                    // Let go, so the layout drawn here is stated again ([`Follow::resettle`]).
                    let_go: !held && before.is_some_and(|w| w.held),
                    telling: false,
                    waiting: false,
                    held,
                    shared,
                },
            );
        }
        // What is left was not listed.
        changed |= !state.windows.is_empty();
        state.windows = next;
        let order: Vec<String> = out_windows.iter().map(|w| w.id.clone()).collect();
        changed |= state.order != order;
        state.order = order;
        state.drawn.retain(|id, _| names.contains_key(id));
        changed.then(|| AttachedSession {
            connection_id: self.id.clone(),
            session: lock(&self.session).clone(),
            windows: out_windows,
            panes: out_panes,
        })
    }

    /// State the layout of each window that is this one's to size again: tmux has scaled what the
    /// other client had.
    fn resettle(self: &Arc<Self>) {
        let windows: Vec<String> = lock(&self.state)
            .windows
            .iter_mut()
            .filter(|(_, win)| win.let_go && !win.waiting)
            .map(|(id, win)| {
                (win.let_go, win.waiting) = (false, true);
                id.clone()
            })
            .collect();
        for window in windows {
            self.settle_after(SETTLE, window);
        }
    }

    /// A pane is drawn at this grid now.
    pub(super) fn drawn(self: &Arc<Self>, tmux_pane: &str, cols: u16, rows: u16) {
        let Some(window) = self.window_of(tmux_pane) else {
            return;
        };
        {
            let mut state = lock(&self.state);
            state
                .drawn
                .insert(tmux_pane.to_string(), (cols.max(1), rows.max(1)));
            match state.windows.get_mut(&window) {
                Some(win) if !win.waiting => win.waiting = true,
                _ => return,
            }
        }
        self.settle_after(SETTLE, window);
    }

    /// [`Self::settle`] a window that is marked as waiting, once `wait` is over.
    fn settle_after(self: &Arc<Self>, wait: Duration, window: String) {
        let me = Arc::clone(self);
        std::thread::spawn(move || {
            std::thread::sleep(wait);
            if let Some(win) = lock(&me.state).windows.get_mut(&window) {
                win.waiting = false;
            }
            me.settle(&window);
            let ask = {
                let mut state = lock(&me.state);
                !state.windows.values().any(|w| w.telling) && std::mem::take(&mut state.missed)
            };
            if ask {
                me.ask();
            }
        });
    }

    fn window_of(&self, tmux_pane: &str) -> Option<String> {
        lock(&self.panes).get(tmux_pane).map(|b| b.window.clone())
    }

    /// Tell tmux the size and layout the window is drawn at, once every pane of it is drawn.
    fn settle(self: &Arc<Self>, window: &str) {
        let Some(conn) = self.conn() else { return };
        let (size, layout, before) = {
            let mut state = lock(&self.state);
            let State {
                windows,
                drawn,
                theirs,
                ..
            } = &mut *state;
            let Some(win) = windows.get_mut(window) else {
                return;
            };
            // The answer to what was told asks tmux again, and what is drawn by then is told then.
            if win.telling {
                win.waiting = true;
                return;
            }
            let (size, layout) = match &win.zoomed {
                // The others are hidden here and there: this one is the whole window.
                Some(pane) => match drawn.get(pane) {
                    Some(&grid) => (grid, None),
                    None => return,
                },
                None => match win.layout.fit(drawn) {
                    Some(fitted) => ((fitted.width, fitted.height), Some(fitted)),
                    None => return,
                },
            };
            // Another client holds the window at its own size, so an arrangement for this size
            // would be cut to that one: only the size is stated, for when it lets go.
            let held = *theirs
                || win
                    .asked
                    .is_some_and(|asked| asked != (win.layout.width, win.layout.height));
            let layout = layout.filter(|fitted| !held && fitted.line() != win.line);
            if layout.is_none() && win.asked == Some(size) {
                return;
            }
            let before = (win.asked, win.line.clone(), win.layout.clone());
            win.asked = Some(size);
            win.telling = true;
            if let Some(fitted) = &layout {
                win.line = fitted.line();
                win.layout = fitted.clone();
            }
            (size, layout.map(|fitted| fitted.line()), before)
        };

        let (cols, rows) = size;
        // A question where there is no layout to give, so that both have an answer to end on.
        let arrange = match &layout {
            Some(line) => format!("select-layout -t {window} '{line}'"),
            None => "display-message -p ''".to_string(),
        };
        let me = Arc::clone(self);
        let after = Arc::clone(self);
        let told = window.to_string();
        // Per window, since a tab that is split has more pane heads than one that is not. tmux before
        // 3.3 has one size per client and refuses this form. As a pair, so that a size is never
        // told without its layout.
        let sent = conn.control.command_pair(
            (
                &format!("refresh-client -C {window}:{cols}x{rows}"),
                move |reply| {
                    if let (Err(ControlError::Refused(_)), Some(conn)) = (reply, me.conn()) {
                        lock(&me.state).client_size = size;
                        std::thread::spawn(move || {
                            let _ = conn.control.refresh_client_size(cols, rows);
                        });
                    }
                },
            ),
            (&arrange, move |_| {
                // Off the reader, as in [`Follow::ask`].
                std::thread::spawn(move || after.told(&told));
            }),
        );
        let Err(e) = sent else { return };
        let again = matches!(e, ControlError::NotSent);
        if let Some(win) = lock(&self.state).windows.get_mut(window) {
            // tmux heard none of it, so it stands as it did.
            (win.asked, win.line, win.layout) = before;
            win.telling = false;
            win.waiting |= again;
        }
        if again {
            self.settle_after(AGAIN, window.to_string());
        }
    }

    /// tmux answered what [`Follow::settle`] told it.
    fn told(self: &Arc<Self>, window: &str) {
        let waited = match lock(&self.state).windows.get_mut(window) {
            Some(win) => {
                win.telling = false;
                std::mem::take(&mut win.waiting)
            }
            None => false,
        };
        self.ask();
        if waited {
            self.settle(window);
        }
    }

    /// Run `act` in tmux for the pane it was pressed in. The answer is tmux's name for the pane it
    /// made, where it made one.
    pub(super) fn act(
        self: &Arc<Self>,
        tmux_pane: &str,
        act: &Act,
        hooks: Option<&Hooks>,
    ) -> Result<Option<String>, ControlError> {
        let gone = || ControlError::Ended("this pane is no longer in the tmux session".to_string());
        let conn = self.conn().ok_or_else(gone)?;
        let window = self.window_of(tmux_pane).ok_or_else(gone)?;
        // The pane's own directory, as a new pane here opens in the focused one's.
        let made = "-P -F '#{pane_id} #{pane_pid}' -c '#{pane_current_path}'";
        let known = |window: &String| {
            if lock(&self.state).windows.contains_key(window) {
                return Ok(());
            }
            Err(ControlError::Ended(
                "this window is no longer in the tmux session".to_string(),
            ))
        };
        let pane_of = |pane: &String| {
            let routes = self.routes.read().unwrap_or_else(PoisonError::into_inner);
            routes
                .get(pane)
                .filter(|r| r.connection == self.id)
                .map(|r| r.tmux_pane.clone())
                .ok_or_else(gone)
        };
        // tmux finds a pane or a window by its bare name on the whole server, and in whichever session
        // was used last where it is in two. Named in full, it is found here or not at all.
        let session = || -> Result<String, ControlError> {
            let id = conn.control.command("display-message -p '#{session_id}'")?;
            Ok(tmux_id('$', id.text().trim()).ok_or_else(gone)?.to_string())
        };
        let command = match act {
            Act::NewWindow => {
                // `new-window` takes no pane, so its directory is asked of the pane first.
                let path = conn
                    .control
                    .command(&format!(
                        "display-message -p -t {tmux_pane} '#{{pane_current_path}}'"
                    ))?
                    .text()
                    .into_owned();
                format!(
                    "new-window -a -t '{}:{window}' -P -F '#{{pane_id}} #{{pane_pid}}' -c {}",
                    session()?,
                    tmux_quote(&path)
                )
            }
            Act::SplitRight => format!("split-window -h -t {tmux_pane} {made}"),
            Act::SplitDown => format!("split-window -v -t {tmux_pane} {made}"),
            Act::KillPane => format!("kill-pane -t {tmux_pane}"),
            // Pane by pane, and not `kill-window`, which would end one that came to it unseen.
            Act::KillWindow { window, panes } => {
                known(window)?;
                let session = session()?;
                let mut done = Err(gone());
                for pane in panes.iter().filter_map(|pane| pane_of(pane).ok()) {
                    let me = Arc::clone(self);
                    let command = format!("kill-pane -t '{session}:{window}.{pane}'");
                    let killed = conn
                        .control
                        .command_first(&command, move |_| me.forget(&[pane]));
                    if done.is_err() {
                        done = killed.map(|_| None);
                    }
                }
                return done;
            }
            // `resize-pane -Z` turns it over, so tmux looks which way it stands first. The pane is
            // compared too: for one that is gone tmux would answer for the window in front.
            Act::Zoom | Act::Unzoom => {
                let already = if *act == Act::Zoom { "1" } else { "0" };
                conn.control.command_if(
                    tmux_pane,
                    &format!(
                        "#{{&&:#{{==:#{{pane_id}},{tmux_pane}}},#{{==:#{{window_zoomed_flag}},{already}}}}}"
                    ),
                    "display-message -p \"\"",
                    &format!("resize-pane -Z -t {tmux_pane}"),
                )?;
                return Ok(None);
            }
            Act::Swap { with_pane } => {
                format!("swap-pane -d -s {tmux_pane} -t {}", pane_of(with_pane)?)
            }
            Act::MoveWindow {
                window,
                beside,
                after,
            } => {
                known(window)?;
                known(beside)?;
                // In this session, since a window can be linked into another. And the session's current
                // window stays so: with `-d` tmux goes to another one when that is what moves.
                let here = conn
                    .control
                    .command("display-message -p '#{session_id} #{window_id}'")?;
                let here = here.text();
                let (session, current) = here.trim().split_once(' ').ok_or_else(gone)?;
                let session = tmux_id('$', session).ok_or_else(gone)?;
                let side = if *after { "-a" } else { "-b" };
                let stay = if current == window { "" } else { "-d " };
                format!("move-window {stay}{side} -s '{session}:{window}' -t '{session}:{beside}'")
            }
            Act::MovePane { with_pane } => {
                let beside = pane_of(with_pane)?;
                let there = self.window_of(&beside).ok_or_else(gone)?;
                let session = session()?;
                format!(
                    "join-pane -d -h -s '{session}:{window}.{tmux_pane}' -t '{session}:{there}.{beside}'"
                )
            }
            Act::BreakPane => {
                let session = session()?;
                format!(
                    "break-pane -d -a -s '{session}:{window}.{tmux_pane}' -t '{session}:{window}' \
                     -P -F '#{{pane_id}}'"
                )
            }
        };

        if matches!(act, Act::NewWindow | Act::SplitRight | Act::SplitDown) {
            let hooks = hooks.filter(|_| !self.host);
            let made = self.start(&conn.control, &command, hooks, tmux_pane)?;
            return Ok((!made.is_empty()).then_some(made));
        }

        // On the reader's thread and before the line after the answer is read: that line can be the
        // session's end, which would otherwise say of a pane just ended here that it runs on.
        let ended: Vec<String> = match act {
            Act::KillPane => vec![tmux_pane.to_string()],
            _ => Vec::new(),
        };
        let me = Arc::clone(self);
        let reply = conn
            .control
            .command_first(&command, move |_| me.forget(&ended))?;
        let made = reply.text().trim().to_string();
        Ok((!made.is_empty()).then_some(made))
    }

    /// Drop panes tmux ended for this window, as [`Follow::merge`] would on hearing of it.
    fn forget(&self, tmux_panes: &[String]) {
        let mut map = lock(&self.panes);
        let mut routes = self.routes.write().unwrap_or_else(PoisonError::into_inner);
        for id in tmux_panes {
            self.signers.forget(self.server(), id);
            if let Some(binding) = map.remove(id) {
                routes.remove(binding.tervin.as_str());
            }
        }
    }

    /// This window stopped showing a pane that runs on, so it is not drawn again.
    pub(super) fn hide(&self, tmux_pane: String) {
        lock(&self.state).hidden.insert(tmux_pane);
    }

    /// Paint a pane with its history, its screen and its modes, and bind where its bytes go.
    pub(super) fn open(
        self: &Arc<Self>,
        tmux_pane: &str,
        sink: ByteSink,
        live: Option<Live>,
    ) -> Result<bool, ControlError> {
        let Some(conn) = self.conn() else {
            return Ok(false);
        };
        // At the size it is drawn at where that is known, so the rows painted are the rows shown.
        if let Some(window) = self.window_of(tmux_pane) {
            self.settle(&window);
        }
        let standing = Arc::new(Mutex::new(Standing::default()));
        let heard = Arc::clone(&standing);
        let panes = Arc::clone(&self.panes);
        let pane = tmux_pane.to_string();
        // A host's shell is another machine's, and a kept tab says what it says today (#994).
        let live = live.filter(|_| !self.host);
        let (signers, server) = (Arc::clone(&self.signers), self.server().to_string());
        // As a pair, or what the program writes between them is under a cursor from before it.
        conn.control.command_pair(
            (
                &format!("display-message -p -t {tmux_pane} '{STANDING}'"),
                move |reply: Result<Reply, _>| {
                    if let Some(read) = reply.ok().and_then(|r| Standing::read(&r.text())) {
                        *lock(&heard) = read;
                    }
                },
            ),
            (
                &format!("{} -S -{HISTORY_ROWS}", capture_pane_command(tmux_pane)),
                move |reply: Result<Reply, _>| {
                    let standing = std::mem::take(&mut *lock(&standing));
                    let body = reply
                        .as_ref()
                        .map_or(Vec::new(), |reply| reply.body.clone());
                    match reply {
                        Ok(reply) => sink(&painted(&reply.body, &standing)),
                        Err(e) => sink(
                            format!("[What was on this screen could not be read: {e}]\r\n")
                                .as_bytes(),
                        ),
                    }
                    if let Some(binding) = lock(&panes).get_mut(&pane) {
                        binding.sink = Some(match live {
                            Some(live) => live(Found {
                                line: standing.line(&body),
                                command: standing.command,
                                cwd: standing.cwd,
                                reading: standing.modes[MODES.len() - 1],
                                alternate: standing.alternate,
                                painted: body,
                                signer: signers.take(&server, &pane, &standing.pid),
                            }),
                            None => sink,
                        });
                    }
                },
            ),
        )?;
        Ok(true)
    }
}

/// A layout with Tervin's names, less the panes not drawn here. `None` where none is.
fn node(layout: &Layout, names: &HashMap<String, String>) -> Option<CcNode> {
    let (all, direction) = match &layout.cell {
        Cell::Pane(id) => {
            return names.get(id).map(|pane_id| CcNode::Leaf {
                pane_id: pane_id.clone(),
            })
        }
        Cell::Row(all) => (all, "row"),
        Cell::Column(all) => (all, "column"),
    };
    let (mut children, sizes): (Vec<CcNode>, Vec<u16>) = all
        .iter()
        .filter_map(|child| {
            let size = if direction == "row" {
                child.width
            } else {
                child.height
            };
            Some((node(child, names)?, size))
        })
        .unzip();
    match children.len() {
        0 => None,
        1 => children.pop(),
        _ => Some(CcNode::Split {
            direction,
            children,
            sizes,
        }),
    }
}

fn ignore_size(on: bool) -> String {
    format!(
        "refresh-client -f '{}ignore-size'",
        if on { "" } else { "!" }
    )
}

/// One word for tmux's own command parser: in single quotes it reads nothing, and a quote is
/// closed, escaped and opened again. `#` is doubled, since `-c` is a format.
fn tmux_quote(word: &str) -> String {
    let word: String = word.chars().filter(|c| !c.is_control()).collect();
    format!("'{}'", word.replace('#', "##").replace('\'', "'\\''"))
}

/// What [`Standing`] is read from. A name a tmux does not know is empty, which reads as off.
const STANDING: &str = "#{history_size},#{pane_height},#{cursor_x},#{cursor_y},#{alternate_on},\
    #{cursor_flag},#{keypad_cursor_flag},#{mouse_standard_flag},#{mouse_button_flag},\
    #{mouse_all_flag},#{mouse_sgr_flag},#{bracket_paste_flag},#{pane_current_command},\
    #{pane_pid},#{pane_current_path}";

/// The modes after `alternate_on`, as the numbers a terminal takes them by.
const MODES: [u16; 7] = [25, 1, 1000, 1002, 1003, 1006, 2004];

/// What a capture does not carry: where the cursor is and how the program set the terminal.
#[derive(Debug, Default, PartialEq, Eq)]
struct Standing {
    history: usize,
    rows: usize,
    cursor: (usize, usize),
    alternate: bool,
    modes: [bool; 7],
    command: String,
    pid: String,
    cwd: String,
}

impl Standing {
    fn read(text: &str) -> Option<Self> {
        // The directory last, since it may have a comma in it.
        let fields: Vec<&str> = text.trim_end_matches('\n').splitn(15, ',').collect();
        let word = |i: usize| fields.get(i).unwrap_or(&"").to_string();
        let number = |i: usize| fields.get(i)?.parse::<usize>().ok();
        let on = |i: usize| fields.get(i) == Some(&"1");
        Some(Self {
            history: number(0)?,
            rows: number(1)?,
            cursor: (number(2)?, number(3)?),
            alternate: on(4),
            modes: std::array::from_fn(|i| on(5 + i)),
            command: word(12),
            pid: word(13),
            cwd: word(14),
        })
    }

    /// The row of a capture that the cursor is on.
    fn line(&self, body: &[u8]) -> Vec<u8> {
        let rows: Vec<&[u8]> = body.split(|&b| b == b'\n').collect();
        let above = rows.len().saturating_sub(self.rows);
        rows.get(above + self.cursor.1)
            .map_or(Vec::new(), |row| row.to_vec())
    }
}

/// The bytes that make a fresh terminal show what a captured pane shows.
fn painted(body: &[u8], standing: &Standing) -> Vec<u8> {
    let rows: Vec<&[u8]> = body.split(|&b| b == b'\n').collect();
    let (above, screen) = rows.split_at(rows.len().saturating_sub(standing.rows));
    let mut out = Vec::with_capacity(body.len() + 128);
    if standing.history > HISTORY_ROWS as usize {
        out.extend_from_slice(
            format!(
                "[tmux holds {} lines above this screen; Tervin asked for the last \
                 {HISTORY_ROWS}]\r\n",
                standing.history
            )
            .as_bytes(),
        );
    }
    for row in above {
        out.extend_from_slice(row);
        out.extend_from_slice(b"\r\n");
    }
    let (x, y) = standing.cursor;
    let mut last = screen.len();
    if standing.alternate {
        out.extend_from_slice(b"\x1b[?1049h\x1b[H");
    }
    if standing.alternate || above.is_empty() {
        // Nothing to scroll away, so the empty rows below are left for the terminal to have: a
        // smaller one than tmux's keeps the top.
        let written = screen.iter().rposition(|row| !row.is_empty());
        last = last.min(written.map_or(0, |i| i + 1).max(y + 1));
    }
    let screen = &screen[..last];
    for (i, row) in screen.iter().enumerate() {
        if i > 0 {
            out.extend_from_slice(b"\r\n");
        }
        out.extend_from_slice(row);
    }
    out.extend_from_slice(b"\x1b[0m\r");
    let up = screen.len().saturating_sub(y + 1);
    if up > 0 {
        out.extend_from_slice(format!("\x1b[{up}A").as_bytes());
    }
    if x > 0 {
        out.extend_from_slice(format!("\x1b[{x}C").as_bytes());
    }
    for (mode, on) in MODES.iter().zip(standing.modes) {
        // Only the cursor is on in a fresh terminal.
        if on != (*mode == 25) {
            let set = if on { 'h' } else { 'l' };
            out.extend_from_slice(format!("\x1b[?{mode}{set}").as_bytes());
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_pane_is_painted_with_its_history_its_cursor_and_its_modes() {
        let standing = Standing::read("2,3,4,0,0,1,0,0,0,0,0,1").unwrap();
        assert_eq!(
            painted(b"one\ntwo\n$ ls\n\n", &standing),
            b"one\r\ntwo\r\n$ ls\r\n\r\n\x1b[0m\r\x1b[2A\x1b[4C\x1b[?2004h"
        );
        // With nothing above it the empty rows below are not painted.
        let standing = Standing::read("0,3,2,0,0,1,0,0,0,0,0,").unwrap();
        assert_eq!(painted(b"$ \n\n", &standing), b"$ \x1b[0m\r\x1b[2C");
        // A full-screen program is painted on the alternate screen, its cursor hidden if it was.
        let standing = Standing::read("1,2,0,1,1,0,1,1,0,0,1,0").unwrap();
        assert_eq!(
            painted(b"above\ntop\nend", &standing),
            b"above\r\n\x1b[?1049h\x1b[Htop\r\nend\x1b[0m\r\x1b[?25l\x1b[?1h\x1b[?1000h\x1b[?1006h"
        );
    }

    #[test]
    fn a_directory_is_one_word_to_tmux_and_no_format() {
        assert_eq!(tmux_quote("/tmp/it's #{x}\n"), r"'/tmp/it'\''s ##{x}'");
    }
}
