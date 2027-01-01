//! A Claude Code session that goes on when Tervin closes (#911, spec 056, `plan-claude.md`).
//!
//! The holder is Codex's: it keeps the pipes and answers nothing. What differs is that Claude Code
//! asks through a hook, a process of its own that this Tervin answers over a socket. So with
//! Tervin gone the hook's client waits ([`super::hooks::run_hook_client`]), at every tool call,
//! until the next Tervin answers or the holder is gone.

use super::hooks::{self, HeldBy, SavedGate};
use super::{
    observing, Calls, ClaudeCodeRuntime, ClaudeSession, Input, Normalizer, Out, Reading, Shared,
};
use crate::hold::{
    self, printed_at, End, EndOnDrop, Hold, Lines, Link, ReadTo, Said, Taken, LOST, MOST_LINE,
};
use crate::runtime::{HeldState, LaunchConfig, LaunchedSession, Result, RuntimeError};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tervin_core::events::Severity;
use tokio::sync::{mpsc, oneshot, watch, OwnedRwLockReadGuard, RwLock, RwLockReadGuard};

/// What a session has only while its agent can outlive this process.
pub(super) struct Held {
    link: Arc<Link>,
    /// Set first when the agent is being handed over: nothing new is sent to it.
    leaving: watch::Sender<bool>,
    /// Read-locked by each call that sends Claude Code something, so a hand-over waits for it.
    sends: RwLock<()>,
    /// Read-locked by each request of Claude Code's from the reader that saw it to its last event.
    asking: Arc<RwLock<()>>,
    /// Set when the reader stops and what nobody answered is left open.
    let_go: watch::Sender<bool>,
    reader: Mutex<Option<tokio::task::JoinHandle<ReadTo>>>,
    /// What Claude Code asked over stdio and nobody answered, in order, while what it printed
    /// unattended is still being read. `None` once that is read.
    replay: Mutex<Option<Vec<Value>>>,
    /// Control requests of Tervin's that Claude Code has not answered, one whose caller gave up
    /// included. With one of those the agent is not handed over.
    unanswered: Mutex<HashSet<String>>,
    /// A turn a person stopped is still running, so it is this window's to end.
    interrupted: AtomicBool,
    /// A permission mode was sent and its answer not read, so nobody knows which one it is in.
    mode_unsure: AtomicBool,
    /// An answer of Tervin's did not reach it, and is not asked for again.
    unsent: AtomicBool,
    /// Handed over: its connection ending is what was asked for.
    gone: AtomicBool,
    /// Where the arbiter lets this session write its notes.
    notes: Option<PathBuf>,
}

/// What a later line of Claude Code's depends on, handed to the next Tervin, which can be a later
/// build: see [`hold::STATE`] before changing it.
#[derive(Serialize, Deserialize)]
struct Saved<N> {
    normalizer: N,
    gate: SavedGate,
    permission_mode: String,
    bridge_confirmed: bool,
    compacting: bool,
    /// The `can_use_tool` requests nobody answered, as they came.
    open: Vec<Value>,
    notes: Option<PathBuf>,
    dropping: bool,
}

/// How long a refused call's result is waited for before the agent is let go. In the recording
/// `START_GRACE` names, all of such a call took a third of a second; a quit has five in all.
const RESULT: std::time::Duration = std::time::Duration::from_secs(1);

/// What the hook of a session held by `hold` is told.
pub(super) fn held_by(hold: &Hold) -> HeldBy {
    HeldBy {
        holder: hold.socket.clone(),
        tervin: hold.client.clone(),
    }
}

/// Where a held session's hook socket and settings are: beside its holder's socket.
pub(super) fn gate_dir(hold: &Hold) -> &Path {
    hold.socket.parent().unwrap_or(Path::new("/"))
}

/// Whether a profile's own arguments say which session to run, which Tervin then cannot name.
pub(super) fn names_a_session(args: &[String]) -> bool {
    const NAMES: [&str; 6] = [
        "--session-id",
        "--resume",
        "-r",
        "--continue",
        "-c",
        "--no-session-persistence",
    ];
    args.iter()
        .any(|arg| NAMES.contains(&arg.split('=').next().unwrap_or_default()))
}

/// Start Claude Code under a holder, and own it.
pub(super) async fn start(
    hold: &Hold,
    config: &LaunchConfig,
    binary: &str,
    program: &str,
    args: &[String],
) -> Result<Taken> {
    let failed = |why: String| RuntimeError::Launch {
        runtime: super::RUNTIME_ID.into(),
        source: std::io::Error::other(why),
    };
    hold::start(hold, &config.env, &config.cwd, program, args)
        .await
        .map_err(|e| match e {
            None => crate::path::not_installed(binary, &config.env),
            Some(why) => failed(why),
        })?;
    match hold::take(hold).await {
        Ok(taken) => Ok(taken),
        Err(why) => {
            let ended = hold::stop_unowned(hold).await.map(drop);
            Err(failed(why).once_ended(ended.map_err(RuntimeError::Protocol)))
        }
    }
}

impl Held {
    /// `open` is what an earlier Tervin left unanswered, asked once what came since is read.
    pub(super) fn new(link: Arc<Link>, open: Vec<Value>, notes: Option<PathBuf>) -> Self {
        Self {
            link,
            leaving: watch::channel(false).0,
            sends: RwLock::default(),
            asking: Arc::default(),
            let_go: watch::channel(false).0,
            reader: Mutex::default(),
            replay: Mutex::new(Some(open)),
            unanswered: Mutex::default(),
            interrupted: false.into(),
            mode_unsure: false.into(),
            unsent: false.into(),
            gone: false.into(),
            notes,
        }
    }

    pub(super) fn agent(&self) -> hold::Process {
        self.link.agent.clone()
    }

    /// End the agent now. Its holder gives it seconds, in which it can go on with what it is at.
    pub(super) fn kill(&self) {
        let agent = &self.link.agent;
        if agent.now() == hold::Now::Running {
            // SAFETY: a signal to the process just read to be the one that was started.
            unsafe { libc::kill(agent.pid as libc::pid_t, libc::SIGKILL) };
        }
        self.link.stop();
    }

    /// Kept by a request's task until the last word on it is said.
    pub(super) async fn asking(&self) -> OwnedRwLockReadGuard<()> {
        self.asking.clone().read_owned().await
    }

    /// `value` back, unless it waits until what was printed unattended is read.
    pub(super) fn asked_later(&self, value: Value) -> Option<Value> {
        match &mut *self.replay.lock() {
            Some(open) => {
                open.push(value);
                None
            }
            None => Some(value),
        }
    }

    pub(super) fn withdrawn(&self, id: &str) {
        if let Some(open) = &mut *self.replay.lock() {
            open.retain(|asked| asked["request_id"] != id);
        }
    }

    pub(super) fn sent(&self, id: &str) {
        self.unanswered.lock().insert(id.to_string());
    }

    pub(super) fn answered(&self, id: &str) {
        self.unanswered.lock().remove(id);
    }

    pub(super) fn interrupted(&self, is: bool) {
        self.interrupted.store(is, Ordering::SeqCst);
    }

    pub(super) fn mode_unsure(&self, is: bool) {
        self.mode_unsure.store(is, Ordering::SeqCst);
    }

    pub(super) fn unsent(&self) {
        self.unsent.store(true, Ordering::SeqCst);
    }
}

impl Shared {
    /// Taken by each call that sends Claude Code something and kept until it is done. Refused,
    /// before anything is sent, once the agent is being handed over.
    pub(super) async fn sending(&self) -> Result<Option<RwLockReadGuard<'_, ()>>> {
        let Some(held) = &self.held else {
            return Ok(None);
        };
        let guard = held.sends.read().await;
        if *held.leaving.borrow() {
            return Err(RuntimeError::not_sent(RuntimeError::Protocol(
                "Tervin is quitting, and this agent goes on without it: send this when Tervin is open again.".into(),
            )));
        }
        Ok(Some(guard))
    }

    /// Returns once what nobody answered is to be left for the next Tervin to ask.
    pub(super) async fn let_go(&self) {
        let Some(held) = &self.held else {
            return std::future::pending().await;
        };
        let _ = held.let_go.subscribe().wait_for(|gone| *gone).await;
    }

    /// Returns once what was printed unattended is read, or it is over.
    async fn read_up(&self) {
        while (self.held.as_ref()).is_some_and(|held| held.replay.lock().is_some())
            && self.running.load(Ordering::SeqCst)
        {
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    }

    /// When the line about to be read was printed, if that was before this window had the agent.
    fn printing(&self, ms: u64) {
        let late = (self.held.as_ref()).is_some_and(|held| ms > 0 && held.replay.lock().is_some());
        self.normalizer.lock().printed = late.then(|| printed_at(ms)).flatten();
    }
}

/// Read a held session's agent and watch for its end. Returns the agent's process id.
pub(super) fn read(
    taken: Taken,
    dropping: bool,
    reading: Reading,
    stop: oneshot::Receiver<()>,
    reaped: watch::Sender<Option<std::result::Result<(), String>>>,
) -> u32 {
    let link = taken.link;
    let pid = link.agent.pid;
    let from = ReadTo {
        through: taken.through,
        dropping,
    };
    let lines = Lines::new(taken.pieces, link.clone(), from);
    let shared = reading.shared.clone();
    let reader = tokio::spawn(read_lines(lines, reading));
    if let Some(held) = &shared.held {
        *held.reader.lock() = Some(reader);
    }
    tokio::spawn(watch_end(shared, link, stop, reaped));
    pid
}

/// Read until the output ends or the agent is handed over, and say where that was.
async fn read_lines(mut lines: Lines, reading: Reading) -> ReadTo {
    let shared = &reading.shared;
    loop {
        let said = tokio::select! {
            // Before the next line: what is not read is sent again to whoever is next.
            biased;
            () = shared.let_go() => return lines.to(),
            said = lines.next() => said,
        };
        match said {
            Some(Said::Line { at, text }) => {
                shared.printing(at);
                reading.line(&text).await;
                shared.printing(0);
            }
            Some(Said::TooLong { .. }) => shared.warn(
                Severity::Error,
                format!(
                    "Claude Code wrote one line longer than {} MiB, and Tervin did not read it.",
                    MOST_LINE / (1024 * 1024)
                ),
            ),
            Some(Said::Err(said)) => (said.lines()).for_each(|line| shared.heard_on_stderr(line)),
            Some(Said::CaughtUp) => {
                for asked in open(shared) {
                    reading.ask(asked).await;
                }
            }
            None => break,
        }
    }
    // It ended, so there is nobody to answer.
    open(shared);
    shared.running.store(false, Ordering::SeqCst);
    shared.end_asks();
    lines.to()
}

/// Everything printed unattended has been read: what is still open of it.
fn open(shared: &Shared) -> Vec<Value> {
    let open = shared
        .held
        .as_ref()
        .and_then(|held| held.replay.lock().take());
    open.unwrap_or_default()
}

/// A held agent's end, as its holder read it. A holder that went and said nothing is the one
/// ending that is not one: the agent was lost sight of, and that is all that is said.
async fn watch_end(
    shared: Arc<Shared>,
    link: Arc<Link>,
    stop: oneshot::Receiver<()>,
    reaped: watch::Sender<Option<std::result::Result<(), String>>>,
) {
    let Some(held) = &shared.held else { return };
    let mut stopped = false;
    let end = tokio::select! {
        biased;
        end = link.ended() => end,
        // Also a session that is dropped, which one that was handed over is too.
        _ = stop => {
            stopped = true;
            if !held.gone.load(Ordering::SeqCst) {
                link.stop();
            }
            let end = tokio::time::timeout(hold::ENDS, link.ended()).await;
            end.unwrap_or_else(|_| {
                // Still connected and silent, so its reader is told that nothing more comes.
                held.let_go.send_replace(true);
                End::Lost
            })
        }
    };
    shared.running.store(false, Ordering::SeqCst);
    shared.end_asks();
    // Whoever installs a gate holds this and looks at `running` first, so one is not missed here.
    drop(shared.normalizer.lock());
    if let Some(gate) = shared.gate.get() {
        gate.close();
    }
    // The reader first: its last lines come before what is said of the end. It has all it will
    // get, so it finishes.
    let reader = held.reader.lock().take();
    if let Some(reader) = reader {
        let _ = reader.await;
    }
    let _ = reaped.send(Some(end.reaped(&link.agent)));
    if end == End::Lost {
        shared.warn(Severity::Error, LOST.into());
    }
    shared.publish(|n| {
        shared.over.store(true, Ordering::SeqCst);
        let ended = match end {
            End::Lost => return n.lost(),
            End::Exited(ended) => ended,
        };
        let away = if ended.unattended {
            " while Tervin was closed"
        } else {
            ""
        };
        let cut = if ended.cut {
            ", and something it started was still printing"
        } else {
            ""
        };
        let detail = format!("agent process exited{away} ({}{cut})", ended.describe());
        n.printed = printed_at(ended.at);
        if stopped {
            n.ended(&detail)
        } else {
            n.disconnected(&detail)
        }
    });
    // Nothing more is said, so whoever reads the events can put the session away.
    shared.out.close();
}

/// See [`crate::runtime::AgentSession::detach`].
pub(super) async fn detach(shared: &Shared) -> Result<HeldState> {
    let Some(held) = &shared.held else {
        return Err(crate::runtime::not_held("Claude Code"));
    };
    held.leaving.send_replace(true);
    let _sends = held.sends.write().await;
    // Only what is printed says which open request was withdrawn, so that is read first.
    shared.read_up().await;
    // A refused call's result follows the refusal at once, and says whether it was the refusal
    // that stopped it. Read here, because the next Tervin does not know who waits to hear.
    let by = tokio::time::Instant::now() + RESULT;
    while shared.normalizer.lock().awaits_refusal() && tokio::time::Instant::now() < by {
        tokio::time::sleep(std::time::Duration::from_millis(10)).await;
    }
    held.let_go.send_replace(true);
    let reader = held.reader.lock().take();
    let read = match reader {
        Some(reader) => reader.await.ok(),
        None => None,
    };
    // Each question has either been answered, or was left open.
    let _asking = held.asking.write().await;
    let gate = shared.gate.get();
    if let Some(gate) = gate {
        gate.leave().await;
    }
    let (Some(read), Some(gate), true) = (read, gate, shared.running.load(Ordering::SeqCst)) else {
        return Err(RuntimeError::SessionEnded);
    };
    let no = |why: &str| Err(RuntimeError::Protocol(why.into()));
    // A hook that never ran is one the person's settings may have turned off, and then the agent
    // would act with nobody there to ask.
    if !gate.asked_by_its_agent() {
        return no("Claude Code has not asked Tervin about a tool call in this session yet, so nothing shows that its next one would wait");
    }
    if !held.unanswered.lock().is_empty() {
        return no("Claude Code has not answered something Tervin sent it");
    }
    if held.interrupted.load(Ordering::SeqCst) {
        return no("the turn was told to stop and has not stopped yet");
    }
    if held.mode_unsure.load(Ordering::SeqCst) {
        return no("Claude Code did not say in time whether it took a new permission mode");
    }
    if held.unsent.load(Ordering::SeqCst) {
        return no("an answer of Tervin's did not reach Claude Code");
    }
    let asks = shared.asks.lock().take().unwrap_or_default();
    let mut open: Vec<_> = asks.into_values().map(|ask| (ask.nth, ask.line)).collect();
    open.sort_by_key(|(nth, _)| *nth);
    let n = shared.normalizer.lock();
    if n.awaits_refusal() {
        return no("Claude Code has not said yet what became of a call Tervin refused");
    }
    let saved = Saved {
        normalizer: &*n,
        gate: gate.saved(),
        permission_mode: shared.permission_mode.lock().clone(),
        bridge_confirmed: shared.bridge_confirmed.load(Ordering::SeqCst),
        compacting: shared.compacting.load(Ordering::SeqCst),
        open: open.into_iter().filter_map(|(_, line)| line).collect(),
        notes: held.notes.clone(),
        dropping: read.dropping,
    };
    let state = serde_json::to_value(saved).map_err(|e| {
        RuntimeError::Protocol(format!("this Thread's state could not be written: {e}"))
    })?;
    // Whoever reads the events now sees the last of them, and then the end. With the normalizer
    // still held, so that nothing it says is in neither.
    shared.out.close();
    Ok(HeldState {
        through: read.through,
        state,
    })
}

/// See [`crate::runtime::AgentSession::hand_over`].
pub(super) async fn hand_over(shared: &Shared, held: HeldState, host: Value) -> Result<bool> {
    let (Some(own), Some(gate)) = (&shared.held, shared.gate.get()) else {
        return Err(crate::runtime::not_held("Claude Code"));
    };
    own.gone.store(true, Ordering::SeqCst);
    // Before it is sent: an answer that is lost can still be a hand-over.
    gate.keep_settings(true);
    let given = own.link.detach(held.through, json!([held.state, host]));
    given.await.map_err(|why| {
        own.gone.store(false, Ordering::SeqCst);
        gate.keep_settings(false);
        RuntimeError::Protocol(why)
    })
}

/// Go on with a Claude Code another run of Tervin handed over: no handshake and no prompt, because
/// this is the process it was. Returns the host's own part of the state.
pub(super) async fn take_back(
    runtime: &ClaudeCodeRuntime,
    config: LaunchConfig,
) -> Result<(LaunchedSession, Value)> {
    let missing = |what: &str| RuntimeError::Protocol(what.into());
    let hold = (config.hold.as_ref()).ok_or_else(|| missing("nothing says where it is held"))?;
    let arbiter = (runtime.arbiter.clone())
        .ok_or_else(|| missing("no Tervin Rules arbiter is configured to answer it"))?;
    let whole = |state: &Value| {
        let (saved, host) = hold::read_whole::<(Saved<Normalizer>, Value)>(state)?;
        hold.reads.map_or(Ok(()), |reads| reads(&host))?;
        Ok((saved, host))
    };
    let dir = gate_dir(hold);
    let no_socket =
        |e| RuntimeError::Protocol(format!("its hook's socket could not be opened: {e}"));
    // First, under a name of its own: taking it and giving it back would count as one more window
    // that had it, and start its 24 hours again.
    let aside = hooks::bind_aside(dir, &config.thread_id).map_err(no_socket)?;
    let (taken, (saved, host)) = match hold::take_if(hold, whole).await {
        Ok(taken) => taken,
        Err(why) => {
            let _ = std::fs::remove_file(&aside.0);
            return Err(RuntimeError::Protocol(why));
        }
    };
    // A caller that gives up from here leaves tasks that would go on reading for nobody.
    let mut given_up = EndOnDrop(Some(taken.link.clone()));
    // Only once it is owned: until then the name could be another Tervin's, at work.
    let bound = match hooks::named(aside, dir, &config.thread_id) {
        Ok(bound) => bound,
        Err(e) => {
            let back = taken.link.detach(taken.through, taken.state.clone()).await;
            if back.is_ok() {
                given_up.0 = None;
            }
            return Err(no_socket(e));
        }
    };
    arbiter.keeps_notes_in(&config.thread_id, saved.notes.clone());

    let (events, events_rx) = mpsc::unbounded_channel();
    let (raws, raws_rx) = mpsc::unbounded_channel();
    let calls = Calls {
        normalizer: Arc::new(Mutex::new(saved.normalizer)),
        out: Out::new((events, raws)),
    };
    let shared = Arc::new(Shared {
        permission_mode: Mutex::new(saved.permission_mode),
        bridge_confirmed: saved.bridge_confirmed.into(),
        compacting: saved.compacting.into(),
        held: Some(Held::new(taken.link.clone(), saved.open, saved.notes)),
        ..Shared::new(calls.clone(), runtime.fork_seen.clone())
    });
    let reading = Reading {
        shared: shared.clone(),
        stdin: Arc::new(tokio::sync::Mutex::new(Some(Input::Held(
            taken.link.clone(),
        )))),
        arbiter: Some(arbiter.clone()),
        cwd: config.cwd.clone(),
        thread_id: config.thread_id.clone(),
    };
    let stdin = reading.stdin.clone();
    let (stop, stop_rx) = oneshot::channel();
    let (reaped_tx, reaped) = watch::channel(None);
    let pid = read(taken, saved.dropping, reading, stop_rx, reaped_tx);
    // Until then its turn and its questions are as they were, and not as they are. The hook's
    // clients are on the socket meanwhile, and wait.
    shared.read_up().await;
    let observe = observing(&calls);
    let handler = runtime
        .gate_handler(&config, arbiter, calls.clone(), observe, true)
        .holding_on();
    let on = {
        // See `watch_end`: its end is either seen here or finds the gate.
        let _n = shared.normalizer.lock();
        let on = shared.running.load(Ordering::SeqCst);
        if on {
            let gate = hooks::go_on(bound, dir, &config.thread_id, Arc::new(handler), saved.gate);
            let _ = shared.gate.set(gate);
        }
        on
    };
    if on {
        calls.publish(Normalizer::start_allowed);
    } else {
        // It ended, so nobody is there to be answered.
        hooks::forget(dir, &config.thread_id);
    }
    given_up.0 = None;
    let session = ClaudeSession {
        pid: Some(pid),
        shared,
        stdin,
        raw_rx: Mutex::new(Some(raws_rx)),
        stop: Mutex::new(Some(stop)),
        reaped,
        prompt_limit: runtime.prompt_limit,
    };
    Ok((
        LaunchedSession {
            session: Box::new(session),
            events: events_rx,
        },
        host,
    ))
}
