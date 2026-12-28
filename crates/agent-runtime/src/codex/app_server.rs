//! Codex over `codex app-server`: one process held open for the whole Thread.
//!
//! `codex exec --json` cannot be gated: it is launched with approvals off and rejects
//! every approval request itself. The app-server is the client protocol Codex's own
//! editors use, and it asks its client before anything leaves the sandbox, so it is the
//! path that can be gated. This module is that path's transport and session.
//!
//! **What is gated and what is not.** A command Codex asks to run outside its sandbox is
//! put to a person through the arbiter, to allow once or deny. Other approvals are
//! declined unread, each with its reason ([`declined_unread`]), and with no arbiter every
//! approval is declined. A relayed MCP form is a separate question, answered only by a
//! window that can draw it. What the sandbox allows never reaches Tervin as a
//! question: it is observed. The session calls the gate proven only after Codex confirms
//! a request Tervin decided, because an installed arbiter is configuration.
//!
//! The wire names were checked against `codex app-server generate-json-schema` on
//! codex-cli 0.163.0, and `the_codex_app_server_contract_tervin_depends_on_still_exists`
//! holds them against whichever `codex` is installed.

use super::normalize::CodexNormalizer;
use super::runtime::codex_capabilities;
use crate::acp::protocol::{classify, Incoming};
use crate::hold::{self, End, Link, Piece, Taken};
use crate::runtime::{
    check_form, check_form_field_name, AgentSession, ArbiterDecision, ArbiterRequest, Attachment,
    FormAsker, FormField, FormFieldKind, FormReply, FormRequest, HeldState, LaunchConfig,
    LaunchedSession, OneText, PermissionArbiter, PermissionState, Result, RuntimeDiagnostic,
    RuntimeError, Sent, SessionMetadata,
};
use async_trait::async_trait;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeSet, HashMap, HashSet};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::Arc;
use tervin_core::events::{DecisionAuthority, Severity};
use tervin_core::{
    AgentIdentity, Capabilities, CapabilityLevel, EventPayload, PermissionLevel, TervinEvent, Tier,
};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::sync::{mpsc, oneshot, watch, OwnedRwLockReadGuard, RwLock};

/// How long `initialize` may take before Tervin falls back to `exec`.
///
/// The app-server answers `initialize` before it touches the network, so this is a
/// process start and a parse. A binary that has not answered by then is either one
/// with no `app-server` subcommand, which exits with a usage error well inside this, or
/// one that is wedged; either way the session that can still be had is `exec`'s.
const INITIALIZE_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(15);

/// How long `thread/start` and `turn/start` may take to be acknowledged. Both answer
/// before the model is consulted; past this the process is not making progress.
const REQUEST_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(60);

/// How long a session is given to exit after its stdin closes before it is killed.
const SHUTDOWN_GRACE: std::time::Duration = std::time::Duration::from_secs(3);

/// How long one write to Codex's stdin may take. A line is a few hundred bytes into a
/// pipe; past this Codex is not reading, and a write that never returns would hold the
/// request table, and with it shutdown, forever.
const WRITE_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(5);

/// How long Codex has to end a turn it was asked to interrupt before Tervin ends its
/// process. The process is the whole Thread here, not one turn, so this is longer than
/// the exec path's immediate kill: the price of waiting is a turn that runs a few seconds
/// past Stop with its open questions already cancelled, and the price of not waiting is a
/// Thread that has to be resumed. Not measured against a real Codex turn.
const INTERRUPT_GRACE: std::time::Duration = std::time::Duration::from_secs(5);

/// stderr lines kept as diagnostics; the same bound as the exec path.
const MAX_DIAGNOSTICS: usize = 40;

/// The longest line read from a held Codex (#911, spec 056 D3). Half of what its holder keeps,
/// so one line can never fill that and stop the agent for good; a command's whole output, the
/// longest thing Codex puts on a line, is far below it.
const MOST_LINE: usize = 32 * 1024 * 1024;

/// How much a held Codex prints between two reports that it was handled, which is what lets
/// its holder forget it: small beside what the holder keeps, and not a message per line.
const TELL_EVERY: u64 = 256 * 1024;

/// Why every approval is declined in this slice, said wherever it is read.
pub const NO_GATE: &str = "Tervin declines every approval Codex asks for until the Tervin \
    Rules gate is wired to the app-server. Actions inside Codex's sandbox are observed.";

/// JSON-RPC "method not found".
const ERR_NO_METHOD: i64 = -32601;
/// JSON-RPC "invalid request".
const ERR_INVALID_REQUEST: i64 = -32600;

/// The sandbox a Thread runs in. Only the two that keep Codex asking have a variant:
/// `danger-full-access` would remove the reason it asks at all.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum SandboxMode {
    WorkspaceWrite,
    ReadOnly,
}

impl SandboxMode {
    /// From `LaunchConfig.permission_mode`. Anything but the two names, or none, is
    /// refused rather than mapped to the nearest thing.
    pub fn from_mode(mode: Option<&str>) -> std::result::Result<Self, RuntimeError> {
        match mode.map(str::trim).filter(|m| !m.is_empty()) {
            None | Some("workspace-write") => Ok(Self::WorkspaceWrite),
            Some("read-only") => Ok(Self::ReadOnly),
            Some(other) => Err(RuntimeError::Unsupported {
                runtime: "codex".into(),
                feature: format!(
                    "the sandbox `{other}`: a Codex Thread runs in `workspace-write` or \
                     `read-only`, the two in which Codex still asks before acting outside it"
                ),
            }),
        }
    }

    fn wire(self) -> &'static str {
        match self {
            Self::WorkspaceWrite => "workspace-write",
            Self::ReadOnly => "read-only",
        }
    }

    /// The same mode as `turn/start.sandboxPolicy` spells it.
    fn policy_type(self) -> &'static str {
        match self {
            Self::WorkspaceWrite => "workspaceWrite",
            Self::ReadOnly => "readOnly",
        }
    }
}

/// The only answers Tervin gives an approval request.
///
/// Closed on purpose. Codex also accepts answers that widen its own cache past the one
/// action a person read, for the session or as a standing policy amendment, and none of
/// them has a variant, so no code path can send one.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Decision {
    Accept,
    Decline,
    Cancel,
}

impl Decision {
    fn wire(self) -> &'static str {
        match self {
            Self::Accept => "accept",
            Self::Decline => "decline",
            Self::Cancel => "cancel",
        }
    }

    fn result(self) -> Value {
        json!({ "decision": self.wire() })
    }
}

/// What opening the app-server came to.
pub enum Opened {
    Session(LaunchedSession),
    /// The binary did not speak the app-server protocol, with the reason. The caller
    /// falls back to `exec`; nothing was sent to a model.
    Unavailable(String),
}

/// Where Codex's stdin is: a pipe of this process's own, or its holder's (#911).
enum Input {
    Pipe(tokio::process::ChildStdin),
    Held(Arc<Link>),
}

/// What a session has only while its Codex is held.
struct Held {
    link: Arc<Link>,
    /// Set first when the agent is being handed over: nothing new is sent to it.
    leaving: watch::Sender<bool>,
    /// Read-locked by each call that sends Codex something, so a hand-over waits for its
    /// answer and for the event that answer adds.
    sends: RwLock<()>,
    /// Read-locked by each approval from the reader that saw it to its last event.
    approvals: Arc<RwLock<()>>,
    /// Messages to Codex whose outcome is not known, one whose caller has gone included. With
    /// one of those the agent is not handed over.
    unsettled: AtomicUsize,
    /// The turn a person stopped. While it runs, it is this window's to end.
    interrupted: Mutex<Option<String>>,
    /// Set when the reader stops and open approvals are left open.
    let_go: watch::Sender<bool>,
    reader: Mutex<Option<tokio::task::JoinHandle<ReadTo>>>,
    /// What Codex asked and nobody answered, in order, while what it printed unattended is
    /// still being read: a later line can say it was withdrawn. `None` once that is read.
    replay: Mutex<Option<Vec<Asked>>>,
}

/// Where the reader of a held Codex stopped.
struct ReadTo {
    /// The start of the first line it did not handle.
    through: u64,
    /// Inside a line past [`MOST_LINE`], whose rest is not read either.
    dropping: bool,
}

/// One request from Codex, kept whole so it can be asked after a hand-over.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct Asked {
    id: Value,
    method: String,
    params: Value,
    /// When it was asked, for one read while catching up.
    at: Option<tervin_core::Timestamp>,
    /// Already on the timeline from before the hand-over.
    again: bool,
}

/// What a later line of Codex's depends on, handed to the next Tervin, which can be a later build:
/// see [`hold::STATE`] before changing it. The sets are ordered, so that two builds write one alike.
#[derive(Serialize, Deserialize)]
struct Saved {
    codex_thread: Option<String>,
    model: Option<String>,
    sandbox: SandboxMode,
    pending_mode: Option<SandboxMode>,
    applying_mode: Option<SandboxMode>,
    active_turn: Option<String>,
    next_id: u64,
    open: Vec<Asked>,
    seen: BTreeSet<String>,
    decided: BTreeSet<String>,
    declined_items: BTreeSet<String>,
    accepted_items: BTreeSet<String>,
    waiting: bool,
    bridge_confirmed: bool,
    collab_seen: bool,
    steered: bool,
    dropping: bool,
    /// Codex is shortening the conversation, and takes no prompt until it has.
    compacting: bool,
    normalizer: super::normalize::Saved,
}

struct Shared {
    tervin_thread: tervin_core::ThreadId,
    cwd: String,
    /// The sandbox in force: the one the thread started in, until a turn carrying
    /// another has started.
    sandbox: Mutex<SandboxMode>,
    /// The Role keeps this Thread read-only for its life: it asks or only plans, or holds
    /// neither `edit` nor `shell`.
    read_only_held: bool,
    /// A sandbox asked for mid-session, which the next `turn/start` carries.
    pending_mode: Mutex<Option<SandboxMode>>,
    /// The one a `turn/start` now in flight carries; in force once that turn starts.
    applying_mode: Mutex<Option<SandboxMode>>,
    /// Taken away when a held Codex is handed over, so its reader sees the end.
    events: Mutex<Option<mpsc::UnboundedSender<TervinEvent>>>,
    /// Whole bodies of what was kept as unclassified, for the host's event store.
    raws: Mutex<Option<mpsc::UnboundedSender<(String, String)>>>,
    normalizer: Mutex<CodexNormalizer>,
    pending: Mutex<HashMap<u64, oneshot::Sender<std::result::Result<Value, String>>>>,
    next_id: AtomicU64,
    stdin: tokio::sync::Mutex<Option<Input>>,
    held: Option<Held>,
    diagnostics: Mutex<Vec<RuntimeDiagnostic>>,
    stderr_lines: Mutex<Vec<String>>,
    codex_thread: Mutex<Option<String>>,
    /// The model Codex last said it moved this thread to, with `model/rerouted`.
    model: Mutex<Option<String>>,
    active_turn: Mutex<Option<String>>,
    /// When Codex was asked to shorten the conversation, until the turn it does it in has ended.
    compacting: Mutex<Option<tokio::time::Instant>>,
    running: AtomicBool,
    stopped: AtomicBool,
    arbiter: Option<Arc<dyn PermissionArbiter>>,
    forms: Option<Arc<dyn FormAsker>>,
    /// Approvals and forms admitted and not yet answered, by their JSON-RPC id. Held across
    /// the write that answers one, so the arbiter's answer, Stop and shutdown cannot both
    /// answer it, and shutdown cannot miss one that arrived while it closed.
    requests: tokio::sync::Mutex<ServerRequests>,
    /// Woken when open requests are answered `cancel`.
    cancelled: tokio::sync::Notify,
    /// Ids Tervin decided, with an arbiter installed, and delivered.
    decided: Mutex<HashSet<String>>,
    /// Set when Codex says a request Tervin decided was resolved: the evidence the gate
    /// is on this session's path.
    bridge_confirmed: AtomicBool,
    /// Set while the Thread was last said to be waiting on an answer, so the resolution
    /// that ends the wait is reported once and a resolution of nothing is not.
    waiting: AtomicBool,
    /// Set when Codex reported a collaborating-agent call in this session.
    collab_seen: AtomicBool,
    /// Set when Codex accepted a `turn/steer` into the turn it named, in this session.
    steered: AtomicBool,
    /// The skills Codex last listed for this directory and has enabled, by name.
    skills: Mutex<Vec<String>>,
    /// Counts `skills/list` requests, so an answer a newer one overtook is dropped.
    skills_asked: AtomicU64,
    /// Every request id ever admitted. A duplicate is ignored rather than answered again.
    ///
    /// shortcut: this and the item sets grow for the life of the session, one short string
    /// per question Codex asked, which is a person's answers and so a few hundred at
    /// most; bound them if sessions ever answer requests automatically.
    seen: Mutex<HashSet<String>>,
    /// Items Tervin declined a command for, and items it accepted one for: Codex's own
    /// `declined` on an item only Tervin refused is not a second, provider-native refusal.
    declined_items: Mutex<HashSet<String>>,
    accepted_items: Mutex<HashSet<String>>,
    /// Ends the child: closing stdin asks it to finish, this then kills it after a grace.
    stop: Mutex<Option<oneshot::Sender<()>>>,
}

#[derive(Default)]
struct ServerRequests {
    open: HashMap<String, (Value, RequestKind)>,
    closed: bool,
    /// How many were admitted, which numbers them in the order Codex asked.
    admitted: usize,
}

/// Stop must answer in the vocabulary of the request that is still open.
enum RequestKind {
    /// Kept whole and numbered where the agent is held, to be asked again after a hand-over.
    Approval(Option<Box<(usize, Asked)>>),
    Form,
}

impl RequestKind {
    fn cancel(self) -> Value {
        match self {
            Self::Approval(_) => Decision::Cancel.result(),
            Self::Form => form_result(FormReply::Cancelled),
        }
    }
}

/// Only an approval can be evidence for the permission bridge or a decision on an item.
enum ServerAnswer<'a> {
    Approval {
        decision: Decision,
        decided: bool,
        item: Option<(&'a str, bool)>,
    },
    Form(FormReply),
}

/// How an attempt to answer a request ended.
enum Settled {
    Delivered,
    /// The pipe refused the write.
    Failed,
    /// Already answered, or answered by shutdown.
    NotOpen,
}

impl Shared {
    /// A session with nothing on the other end yet.
    fn new(
        config: &LaunchConfig,
        arbiter: Option<Arc<dyn PermissionArbiter>>,
        forms: Option<Arc<dyn FormAsker>>,
        events: mpsc::UnboundedSender<TervinEvent>,
        raws: mpsc::UnboundedSender<(String, String)>,
        cost_model: Option<String>,
    ) -> Self {
        Shared {
            tervin_thread: config.thread_id.clone(),
            cwd: config.cwd.clone(),
            sandbox: Mutex::new(SandboxMode::ReadOnly),
            read_only_held: held_read_only(config),
            pending_mode: Mutex::new(None),
            applying_mode: Mutex::new(None),
            events: Mutex::new(Some(events)),
            raws: Mutex::new(Some(raws)),
            normalizer: Mutex::new(
                CodexNormalizer::new(
                    AgentIdentity::new("codex", "Codex", Tier::Structured),
                    config.thread_id.clone(),
                    config.cwd.clone(),
                    config.project_name(),
                )
                .with_app_server_cost_model(cost_model)
                // Drained by `Shared::emit`, on every batch of events.
                .keeping_raw(),
            ),
            pending: Mutex::new(HashMap::new()),
            next_id: AtomicU64::new(1),
            stdin: tokio::sync::Mutex::new(None),
            held: None,
            diagnostics: Mutex::new(Vec::new()),
            stderr_lines: Mutex::new(Vec::new()),
            codex_thread: Mutex::new(None),
            model: Mutex::new(None),
            active_turn: Mutex::new(None),
            compacting: Mutex::new(None),
            running: AtomicBool::new(true),
            stopped: AtomicBool::new(false),
            arbiter,
            forms,
            requests: tokio::sync::Mutex::new(ServerRequests::default()),
            cancelled: tokio::sync::Notify::new(),
            decided: Mutex::new(HashSet::new()),
            bridge_confirmed: AtomicBool::new(false),
            waiting: AtomicBool::new(false),
            collab_seen: AtomicBool::new(false),
            steered: AtomicBool::new(false),
            skills: Mutex::new(Vec::new()),
            skills_asked: AtomicU64::new(0),
            seen: Mutex::new(HashSet::new()),
            declined_items: Mutex::new(HashSet::new()),
            accepted_items: Mutex::new(HashSet::new()),
            stop: Mutex::new(None),
        }
    }

    /// Take a request in. A session that is closing answers it `cancel` at once,
    /// if the pipe is still there to answer on; a duplicate id is not answered again.
    async fn admit(&self, id: &Value, mut kind: RequestKind) -> bool {
        let mut requests = self.requests.lock().await;
        if !self.seen.lock().insert(id.to_string()) {
            return false;
        }
        if requests.closed {
            // After shutdown closed the pipe nothing can be sent, and the process is going.
            let _ = self.reply(id, kind.cancel()).await;
            return false;
        }
        requests.admitted += 1;
        if let RequestKind::Approval(Some(kept)) = &mut kind {
            kept.0 = requests.admitted;
        }
        requests.open.insert(id.to_string(), (id.clone(), kind));
        true
    }

    /// Answer an admitted request once, under the same lock that admitted it. `decided`
    /// marks an answer Tervin Rules gave, recorded before the write so a fast
    /// `serverRequest/resolved` cannot outrun it, and withdrawn if the write fails.
    ///
    /// `item` is the item the answer is about and whether Tervin allowed it, recorded
    /// before the write for the same reason: Codex's `item/completed` for it can arrive
    /// the moment the answer lands, and has to find who decided already written down.
    async fn settle(&self, id: &Value, answer: ServerAnswer<'_>) -> Settled {
        let (result, decided, item) = match answer {
            ServerAnswer::Approval {
                decision,
                decided,
                item,
            } => (decision.result(), decided, item),
            ServerAnswer::Form(reply) => (form_result(reply), false, None),
        };
        let mut requests = self.requests.lock().await;
        if requests.open.remove(&id.to_string()).is_none() {
            return Settled::NotOpen;
        }
        if decided {
            self.decided.lock().insert(id.to_string());
        }
        let marked = item.map(|(item, allowed)| {
            let set = if allowed {
                &self.accepted_items
            } else {
                &self.declined_items
            };
            (set, item.to_string(), set.lock().insert(item.to_string()))
        });
        let delivered = self.reply(id, result).await;
        drop(requests);
        if delivered {
            Settled::Delivered
        } else {
            self.decided.lock().remove(&id.to_string());
            if let Some((set, item, inserted)) = marked {
                if inserted {
                    set.lock().remove(&item);
                }
            }
            Settled::Failed
        }
    }

    /// An interrupt leaves admission open for the next turn. Shutdown closes it
    /// under the same lock, before stdin goes.
    async fn cancel_open(&self, closing: bool) -> bool {
        let mut requests = self.requests.lock().await;
        requests.closed |= closing;
        let mut delivered = true;
        for (_, (id, kind)) in requests.open.drain() {
            delivered &= self.reply(&id, kind.cancel()).await;
        }
        self.cancelled.notify_waiters();
        delivered
    }

    /// Returns once this request has been answered `cancel` from elsewhere.
    async fn until_cancelled(&self, id: &Value) {
        loop {
            // Taken before the look, so one that comes between the two is not missed.
            let woken = self.cancelled.notified();
            let open = self.requests.lock().await;
            if !open.open.contains_key(&id.to_string()) {
                return;
            }
            drop(open);
            woken.await;
        }
    }

    /// End the session: close admission and cancel what is open, close stdin, and let the
    /// reaper escalate to a kill. Used by shutdown and by a delivery that failed, after
    /// which Tervin can no longer say what Codex was told.
    async fn terminate(&self) {
        self.stopped.store(true, Ordering::SeqCst);
        self.end().await;
    }

    /// [`Self::terminate`], with the end it leads to still to be reported as it is seen.
    async fn end(&self) {
        self.cancel_open(true).await;
        drop(self.stdin.lock().await.take());
        if let Some(stop) = self.stop.lock().take() {
            let _ = stop.send(());
        }
    }

    /// A delivery failed: say so, fail the Thread, and end the session.
    async fn delivery_failed(&self, action: &str) {
        self.note(
            Severity::Error,
            format!("Tervin decided `{action}` and could not deliver the answer to Codex."),
        );
        if self.held.is_some() {
            // Said before anyone knows how it ends: a holder that went also fails a delivery,
            // and its agent may be running.
            return self
                .end_unseen(format!(
                    "Tervin's answer about `{action}` could not reach Codex, so Tervin is ending the agent rather than leaving it in a state Tervin cannot vouch for."
                ))
                .await;
        }
        let events = {
            let n = self.normalizer.lock();
            vec![n.event(
                "Failed: an answer could not be delivered".to_string(),
                EventPayload::ThreadFailed {
                    reason: format!(
                        "Tervin's answer about `{action}` could not reach Codex, so the session was ended rather than left in a state Tervin cannot vouch for."
                    ),
                    recoverable: None,
                },
            )]
        };
        self.emit(events);
        self.terminate().await;
    }

    /// End a held agent and say why, leaving how it ended to [`watch_held`].
    async fn end_unseen(&self, why: String) {
        let event = self
            .normalizer
            .lock()
            .event(why.clone(), diagnostic(Severity::Error, why, "codex"));
        self.emit(vec![event]);
        self.end().await;
    }

    fn emit(&self, events: Vec<TervinEvent>) {
        for raw in self.normalizer.lock().take_raws() {
            if let Some(raws) = &*self.raws.lock() {
                let _ = raws.send(raw);
            }
        }
        for event in events {
            if matches!(
                event.payload,
                EventPayload::ThreadState {
                    state: tervin_core::ThreadState::WaitingForPermission
                }
            ) {
                self.waiting.store(true, Ordering::SeqCst);
            }
            if let Some(events) = &*self.events.lock() {
                let _ = events.send(event.with_thread(self.tervin_thread.clone()));
            }
        }
    }

    /// When the line about to be read was printed, if that was before this window had the agent.
    fn printing(&self, ms: u64) {
        if let Some(held) = &self.held {
            let late = ms > 0 && held.replay.lock().is_some();
            self.normalizer.lock().printed = late.then(|| printed_at(ms)).flatten();
        }
    }

    /// One line of stderr: a diagnostic about the runtime, and what an exit is explained by.
    fn note_stderr(&self, line: String) {
        if line.trim().is_empty() {
            return;
        }
        {
            let mut kept = self.stderr_lines.lock();
            kept.push(line.clone());
            let excess = kept.len().saturating_sub(MAX_DIAGNOSTICS);
            kept.drain(..excess);
        }
        self.note(Severity::Warning, line);
    }

    fn note(&self, severity: Severity, message: impl Into<String>) {
        let mut diagnostics = self.diagnostics.lock();
        diagnostics.push(RuntimeDiagnostic {
            severity,
            message: message.into(),
            at: tervin_core::now(),
        });
        let excess = diagnostics.len().saturating_sub(MAX_DIAGNOSTICS);
        diagnostics.drain(..excess);
    }

    async fn write(&self, message: &Value) -> Result<()> {
        let mut guard = self.stdin.lock().await;
        let stdin = guard.as_mut().ok_or(RuntimeError::SessionEnded)?;
        let mut line = message.to_string();
        line.push('\n');
        let written = tokio::time::timeout(WRITE_TIMEOUT, async {
            match stdin {
                Input::Pipe(stdin) => {
                    stdin.write_all(line.as_bytes()).await?;
                    stdin.flush().await
                }
                Input::Held(link) => link.write(line).await.map_err(std::io::Error::other),
            }
        })
        .await;
        self.unsettled(!matches!(written, Ok(Ok(()))));
        match written {
            Ok(result) => Ok(result?),
            Err(_) => Err(RuntimeError::Protocol(format!(
                "codex app-server did not read a message within {}s",
                WRITE_TIMEOUT.as_secs()
            ))),
        }
    }

    async fn notify(&self, method: &str, params: Value) -> Result<()> {
        self.write(&json!({ "jsonrpc": "2.0", "method": method, "params": params }))
            .await
    }

    async fn request(
        &self,
        method: &str,
        params: Value,
        timeout: std::time::Duration,
    ) -> Result<Value> {
        // Counted off only by an answer, so a caller that gives up or is dropped leaves it
        // counted. The skills are only read, and the next window reads them again.
        let counted = method != "skills/list";
        self.unsettled(counted);
        let id = self.next_id.fetch_add(1, Ordering::SeqCst);
        let (tx, rx) = oneshot::channel();
        self.pending.lock().insert(id, tx);
        if !self.running.load(Ordering::SeqCst) {
            self.pending.lock().remove(&id);
            return Err(RuntimeError::SessionEnded);
        }
        let sent = self
            .write(&json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params }))
            .await;
        if let Err(e) = sent {
            self.pending.lock().remove(&id);
            return Err(e);
        }
        let answer = tokio::time::timeout(timeout, rx).await;
        if let (Ok(Ok(_)), true, Some(held)) = (&answer, counted, &self.held) {
            held.unsettled.fetch_sub(1, Ordering::SeqCst);
        }
        match answer {
            Ok(Ok(Ok(value))) => Ok(value),
            Ok(Ok(Err(message))) => Err(RuntimeError::Protocol(format!("{method}: {message}"))),
            Ok(Err(_)) => Err(RuntimeError::SessionEnded),
            Err(_) => {
                self.pending.lock().remove(&id);
                Err(RuntimeError::Protocol(format!(
                    "{method} timed out after {}s",
                    timeout.as_secs()
                )))
            }
        }
    }

    /// Ask Codex which skills it finds for this directory (spec 038 T035). Beside the turn
    /// and never waited on: a Codex that does not answer costs the Thread this list only, and
    /// what it said before is dropped rather than kept as what it says now.
    fn read_skills(self: &Arc<Self>) {
        let shared = self.clone();
        let asked = shared.skills_asked.fetch_add(1, Ordering::SeqCst) + 1;
        tokio::spawn(async move {
            let read = shared.request(
                "skills/list",
                json!({ "cwds": [shared.cwd] }),
                REQUEST_TIMEOUT,
            );
            let answer = tokio::select! {
                // Before anything is written, once the agent is being handed over.
                biased;
                () = shared.left() => return,
                answer = read => answer,
            };
            let mut skills = shared.skills.lock();
            if shared.skills_asked.load(Ordering::SeqCst) == asked {
                *skills = answer.map(|a| enabled_skills(&a)).unwrap_or_default();
            }
        });
    }

    /// Taken by each call that sends Codex something and kept until it is done, so an agent is
    /// never handed over with one half made. Refused, before anything is sent, once it is going.
    async fn sending(&self) -> Result<Option<tokio::sync::RwLockReadGuard<'_, ()>>> {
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

    /// Whether something is still to be asked once what was printed unattended is read.
    fn asks_later(&self) -> bool {
        let replay = self.held.as_ref().map(|held| held.replay.lock());
        replay.is_some_and(|replay| replay.as_ref().is_some_and(|open| !open.is_empty()))
    }

    /// Returns once open approvals are to be left for the next Tervin to ask.
    async fn let_go(&self) {
        let Some(held) = &self.held else {
            return std::future::pending().await;
        };
        let _ = held.let_go.subscribe().wait_for(|gone| *gone).await;
    }

    /// Returns once the agent is being handed over.
    async fn left(&self) {
        match &self.held {
            Some(held) => drop(held.leaving.subscribe().wait_for(|gone| *gone).await),
            None => std::future::pending().await,
        }
    }

    fn unsettled(&self, is: bool) {
        if let Some(held) = self.held.as_ref().filter(|_| is) {
            held.unsettled.fetch_add(1, Ordering::SeqCst);
        }
    }

    /// Returns once what a held Codex printed unattended is read, or it is over.
    async fn read_up(&self) {
        while self
            .held
            .as_ref()
            .is_some_and(|h| h.replay.lock().is_some())
            && self.running.load(Ordering::SeqCst)
        {
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
    }

    /// Returns whether the answer reached the pipe.
    async fn reply(&self, id: &Value, result: Value) -> bool {
        self.write(&json!({ "jsonrpc": "2.0", "id": id, "result": result }))
            .await
            .is_ok()
    }

    async fn reply_error(&self, id: &Value, code: i64, message: &str) {
        let _ = self
            .write(&json!({
                "jsonrpc": "2.0",
                "id": id,
                "error": { "code": code, "message": message },
            }))
            .await;
    }
}

/// The names in a `skills/list` answer, each once. One the person turned off in Codex is left
/// out: it was found, and Codex will not use it.
fn enabled_skills(answer: &Value) -> Vec<String> {
    let mut names: Vec<String> = Vec::new();
    let entries = answer["data"].as_array().into_iter().flatten();
    for skill in entries.flat_map(|e| e["skills"].as_array().into_iter().flatten()) {
        if let (Some(name), Some(true)) = (skill["name"].as_str(), skill["enabled"].as_bool()) {
            if !names.iter().any(|n| n == name) {
                names.push(name.to_string());
            }
        }
    }
    names
}

/// Spawn `codex app-server`, complete the handshake and start a thread.
///
/// `program` is the resolved name the launch spawns. A launch error from `thread/start`
/// is returned as one: the binary spoke the protocol and refused, and `exec` would be
/// refused the same way. Only a binary that never got as far as `initialize` falls back.
pub async fn open(
    config: &LaunchConfig,
    binary: &str,
    program: &str,
    arbiter: Option<Arc<dyn PermissionArbiter>>,
    forms: Option<Arc<dyn FormAsker>>,
    resume: Option<&str>,
    fork: bool,
) -> Result<Opened> {
    let first = super::runtime::first_turn(config)?;
    let chosen = SandboxMode::from_mode(config.permission_mode.as_deref())?;
    // Inside `workspace-write` Codex edits files and runs commands without asking, so a Role
    // that asks or only plans, or holds neither `edit` nor `shell`, is launched where a
    // change has to be asked for, and stays there.
    let sandbox = if held_read_only(config) {
        SandboxMode::ReadOnly
    } else {
        chosen
    };

    // A held one is for a new Thread on this machine; the caller asks `held` which it got.
    let hold = config.hold.as_ref();
    let hold = hold.filter(|_| config.container.is_none() && resume.is_none());
    let mut args = config.extra_args.clone();
    args.push("app-server".into());
    let source = match hold {
        Some(hold) => {
            let failed = |why: String| RuntimeError::Launch {
                runtime: "codex".into(),
                source: std::io::Error::other(why),
            };
            hold::start(hold, &config.env, &config.cwd, program, &args)
                .await
                .map_err(|e| match e {
                    None => crate::path::not_installed(binary, &config.env),
                    Some(why) => failed(why),
                })?;
            match hold::take(hold).await {
                Ok(taken) => Source::Held(taken),
                Err(why) => {
                    let ended = hold::stop_unowned(hold).await.map(drop);
                    return Err(failed(why).once_ended(ended.map_err(RuntimeError::Protocol)));
                }
            }
        }
        None => Source::Child(spawn(config, binary, program, &args)?),
    };

    let (events_tx, events_rx) = mpsc::unbounded_channel();
    let (raws_tx, raws_rx) = mpsc::unbounded_channel();
    let launch_model = config.model.as_deref().filter(|m| !m.trim().is_empty());
    // A resume or fork can inherit usage from a model this process never saw.
    let cost_model = launch_model.filter(|_| resume.is_none()).map(str::to_owned);
    let parts = connect(
        config,
        source,
        Shared {
            sandbox: Mutex::new(sandbox),
            ..Shared::new(config, arbiter, forms, events_tx, raws_tx, cost_model)
        },
        None,
    )?;
    let Connected {
        shared,
        stop: stop_tx,
        reaped: reaped_rx,
        pid,
    } = parts;

    // A container launch's guard holds the stop sender until hand-over (A1 part 6).
    let mut guard = match config.container.clone() {
        Some(container) => Some(
            crate::isolation::LaunchGuard::arm(container, pid, stop_tx, reaped_rx.clone()).await?,
        ),
        None => {
            *shared.stop.lock() = Some(stop_tx);
            None
        }
    };
    let session = AppServerSession {
        shared: shared.clone(),
        reaped: reaped_rx,
        raws: Mutex::new(Some(raws_rx)),
    };

    // --- handshake: the only part whose failure falls back --------------------------
    let init = shared
        .request(
            "initialize",
            json!({
                "clientInfo": {
                    "name": "tervin",
                    "title": "Tervin",
                    "version": env!("CARGO_PKG_VERSION"),
                },
                "capabilities": {},
            }),
            INITIALIZE_TIMEOUT,
        )
        .await;
    if let Err(e) = init {
        // The fallback to exec runs only once this process is confirmed stopped: a
        // second Codex in the same worktree beside an unconfirmed first is never started.
        let e = stopped_before_hand_over(&session, guard.take(), e).await?;
        let said = shared.stderr_lines.lock().clone();
        let why = crate::runtime::reason_from_stderr(&said).unwrap_or_else(|| e.to_string());
        return Ok(Opened::Unavailable(why));
    }
    if let Err(e) = shared.notify("initialized", json!({})).await {
        return Err(failed_before_hand_over(&session, guard.take(), e).await);
    }

    // --- thread: from here a failure is the launch's -------------------------------
    let mut params = json!({
        "cwd": config.cwd,
        "approvalPolicy": "on-request",
        "approvalsReviewer": "user",
        "sandbox": sandbox.wire(),
        "serviceName": "tervin",
    });
    if let Some(model) = launch_model {
        params["model"] = json!(model);
    }
    if let Some(effort) = config.effort.as_deref().filter(|e| !e.trim().is_empty()) {
        if !crate::runtime::is_effort_token(effort) {
            let refusal = crate::runtime::effort_refusal("codex");
            return Err(failed_before_hand_over(&session, guard.take(), refusal).await);
        }
        params["config"] = json!({ "model_reasoning_effort": effort });
    }
    // A resume or a fork carries the same policy, so it is gated as a new thread is.
    let mut forked_from = None;
    let method = match resume {
        Some(thread_id) => {
            params["threadId"] = json!(thread_id);
            if let Some(object) = params.as_object_mut() {
                // `serviceName` is `thread/start`'s alone.
                object.remove("serviceName");
            }
            // Where the thread ran decides: the same directory resumes it, another one (a
            // Task relaunched in a fresh worktree) forks it, so the earlier history stays
            // bound to the earlier worktree. A thread Codex cannot read is not guessed at.
            let read = shared
                .request(
                    "thread/read",
                    json!({ "threadId": thread_id, "includeTurns": false }),
                    REQUEST_TIMEOUT,
                )
                .await;
            let recorded = match read {
                Ok(read) => read
                    .pointer("/thread/cwd")
                    .and_then(Value::as_str)
                    .map(String::from),
                Err(e) => return Err(failed_before_hand_over(&session, guard.take(), e).await),
            };
            match recorded {
                Some(recorded) if !fork && same_dir(&recorded, &config.cwd) => "thread/resume",
                Some(recorded) => {
                    forked_from = Some(format!("{thread_id}, which ran in {recorded}"));
                    "thread/fork"
                }
                None => {
                    let unsaid = RuntimeError::Protocol(format!(
                        "codex app-server read thread {thread_id} and did not say which directory it ran in, so Tervin cannot tell a resume from a fork"
                    ));
                    return Err(failed_before_hand_over(&session, guard.take(), unsaid).await);
                }
            }
        }
        None => "thread/start",
    };
    let started = match shared.request(method, params, REQUEST_TIMEOUT).await {
        Ok(started) => started,
        Err(e) => return Err(failed_before_hand_over(&session, guard.take(), e).await),
    };
    let Some(thread_id) = started
        .pointer("/thread/id")
        .and_then(Value::as_str)
        .map(String::from)
    else {
        let unnamed =
            RuntimeError::Protocol("codex app-server started a thread and did not name it".into());
        return Err(failed_before_hand_over(&session, guard.take(), unnamed).await);
    };
    // The original's own id back would mean the next prompt goes into the original.
    if fork && resume.is_some_and(|original| original.eq_ignore_ascii_case(&thread_id)) {
        let same = RuntimeError::Protocol(
            "codex app-server answered a fork with the original thread, not a copy of it".into(),
        );
        return Err(failed_before_hand_over(&session, guard.take(), same).await);
    }
    // A copy is held to its original's sandbox, and one that may run with nobody there to its
    // profile's (#1034), so either that Codex says it put in a wider one ends here.
    let bound = fork || shared.held.is_some();
    if let Some(said) = started
        .pointer("/sandbox/type")
        .and_then(Value::as_str)
        .filter(|said| bound && *said != sandbox.policy_type() && *said != "readOnly")
    {
        let wider = RuntimeError::Protocol(format!(
            "codex app-server put the thread in the sandbox `{said}`, and `{}` was asked for",
            sandbox.wire()
        ));
        return Err(failed_before_hand_over(&session, guard.take(), wider).await);
    }
    *shared.codex_thread.lock() = Some(thread_id.clone());
    if let Some(from) = forked_from {
        shared.note(
            Severity::Info,
            format!("Forked from thread {from}, so this Thread continues as {thread_id} and the earlier one keeps its own history."),
        );
    }
    let events = shared.normalizer.lock().app_server_thread(&thread_id);
    shared.emit(events);

    if let Some(prompt) = first {
        if let Err(e) = async {
            session.claim_turn()?;
            session.start_turn(prompt).await
        }
        .await
        {
            return Err(failed_before_hand_over(&session, guard.take(), e).await);
        }
    }

    if let Some(guard) = guard.take() {
        *shared.stop.lock() = guard.hand_over();
    }
    shared.read_skills();
    Ok(Opened::Session(LaunchedSession {
        session: Box::new(session),
        events: events_rx,
    }))
}

/// Whether the Role keeps this Thread in the read-only sandbox for its life.
fn held_read_only(config: &LaunchConfig) -> bool {
    config.permission_level != PermissionLevel::AsRules || config.role_writes_nothing()
}

/// The process a session is about to read.
enum Source {
    Child(tokio::process::Child),
    Held(Taken),
}

fn spawn(
    config: &LaunchConfig,
    binary: &str,
    program: &str,
    args: &[String],
) -> Result<tokio::process::Child> {
    let mut command = tokio::process::Command::new(program);
    crate::runtime::apply_env(&mut command, &config.env);
    command
        .args(args)
        .current_dir(&config.cwd)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                crate::path::not_installed(binary, &config.env)
            } else {
                RuntimeError::Launch {
                    runtime: "codex".into(),
                    source: e,
                }
            }
        })
}

struct Connected {
    shared: Arc<Shared>,
    stop: oneshot::Sender<()>,
    reaped: crate::runtime::Reaped,
    /// The child's, where it is one.
    pid: Option<u32>,
}

/// Start reading `source` into `shared`, and watching for its end.
fn connect(
    config: &LaunchConfig,
    source: Source,
    mut shared: Shared,
    replay: Option<(Vec<Asked>, bool)>,
) -> Result<Connected> {
    let (stop, stop_rx) = oneshot::channel::<()>();
    let (reaped_tx, reaped) = watch::channel(None);
    let mut child = match source {
        Source::Child(child) => child,
        Source::Held(taken) => {
            let link = taken.link;
            shared.stdin = tokio::sync::Mutex::new(Some(Input::Held(link.clone())));
            let (open, dropping) = replay.unwrap_or_default();
            shared.held = Some(Held {
                link: link.clone(),
                leaving: watch::channel(false).0,
                unsettled: AtomicUsize::new(0),
                interrupted: Mutex::new(None),
                sends: RwLock::new(()),
                approvals: Arc::default(),
                let_go: watch::channel(false).0,
                reader: Mutex::new(None),
                replay: Mutex::new(Some(open)),
            });
            let shared = Arc::new(shared);
            let from = ReadTo {
                through: taken.through,
                dropping,
            };
            let reader = tokio::spawn(read_held(taken.pieces, shared.clone(), link.clone(), from));
            if let Some(held) = &shared.held {
                *held.reader.lock() = Some(reader);
            }
            tokio::spawn(watch_held(shared.clone(), link, stop_rx, reaped_tx));
            return Ok(Connected {
                shared,
                stop,
                reaped,
                pid: None,
            });
        }
    };
    shared.stdin = tokio::sync::Mutex::new(child.stdin.take().map(Input::Pipe));
    let shared = Arc::new(shared);
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| RuntimeError::Protocol("child stdout was not piped".into()))?;
    let stderr = child
        .stderr
        .take()
        .ok_or_else(|| RuntimeError::Protocol("child stderr was not piped".into()))?;
    let pid = child.id();
    tokio::spawn(read_stdout(stdout, shared.clone()));
    let stderr_read = {
        let shared = shared.clone();
        tokio::spawn(async move {
            // Diagnostics about the runtime, never protocol: stdout is the protocol.
            let mut lines = BufReader::new(stderr).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                shared.note_stderr(line);
            }
        })
    };

    {
        let shared = shared.clone();
        // For a container launch the child is the docker client: `reaped` waits for the
        // container's removal too (008, A1 part 4).
        let container = config.container.clone();
        let worktree = config.cwd.clone();
        tokio::spawn(async move {
            let finished = tokio::select! {
                status = child.wait() => Some(status),
                _ = stop_rx => None,
            };
            let unasked = finished.is_some();
            let status = match finished {
                Some(status) => status,
                None => match tokio::time::timeout(SHUTDOWN_GRACE, child.wait()).await {
                    Ok(status) => status,
                    Err(_) => {
                        let _ = child.kill().await;
                        child.wait().await
                    }
                },
            };
            shared.running.store(false, Ordering::SeqCst);
            shared.pending.lock().clear();
            // Its reason is read from stderr, here and by a launch waiting on `reaped`, so the
            // last line is in before either looks (#131). A stop that was asked for says no
            // reason and does not wait.
            if unasked {
                let _ = tokio::time::timeout(crate::runtime::STDERR_DRAIN, stderr_read).await;
            }
            let (published, _) =
                crate::isolation::reaped_and_said(container.as_ref(), &worktree, &status).await;
            let _ = reaped_tx.send(Some(published));
            if shared.stopped.load(Ordering::SeqCst) {
                return;
            }
            // Gone without being asked to. A turn in flight did not finish; say why in
            // Codex's own words where it left any.
            let said = shared.stderr_lines.lock().clone();
            let process = crate::isolation::exited_process(container.as_ref(), "codex app-server");
            let exit = match status {
                Ok(s) => format!("{process} exited ({s})"),
                Err(e) => format!("{process} could not be reaped: {e}"),
            };
            // A container launch's stderr is the docker client's, so its line is said as
            // the client's exit's; a bare launch's is Codex's own and stands alone.
            let reason = match crate::runtime::reason_from_stderr(&said) {
                Some(line) if container.is_some() => format!("{exit}: {line}"),
                Some(line) => line,
                None => exit,
            };
            let events = {
                let n = shared.normalizer.lock();
                vec![n.event(
                    format!("Failed: {reason}"),
                    EventPayload::ThreadFailed {
                        reason,
                        recoverable: None,
                    },
                )]
            };
            shared.emit(events);
        });
    }
    Ok(Connected {
        shared,
        stop,
        reaped,
        pid,
    })
}

/// A held Codex's end, as its holder read it. A holder that went and said nothing is the one
/// ending that is not one: the agent was lost sight of, and that is all that is said.
async fn watch_held(
    shared: Arc<Shared>,
    link: Arc<Link>,
    stop: oneshot::Receiver<()>,
    reaped: watch::Sender<Option<std::result::Result<(), String>>>,
) {
    let end = tokio::select! {
        biased;
        end = link.ended() => end,
        _ = stop => {
            link.stop();
            let end = tokio::time::timeout(hold::ENDS, link.ended()).await;
            end.unwrap_or_else(|_| {
                // Still connected and silent, so its reader is told that nothing more comes.
                if let Some(held) = &shared.held {
                    held.let_go.send_replace(true);
                }
                End::Lost
            })
        }
    };
    shared.running.store(false, Ordering::SeqCst);
    shared.pending.lock().clear();
    // The reader first: its last lines come before what is said of the end. It has all it will
    // get, so it finishes.
    let reader = shared.held.as_ref().and_then(|h| h.reader.lock().take());
    if let Some(reader) = reader {
        let _ = reader.await;
    }
    use crate::hold::LOST;
    let _ = reaped.send(Some(match &end {
        End::Exited(ended) if ended.left => Err(format!(
            "the agent ended, and something it started (process group {}) is still running or could not be checked",
            link.agent.pid
        )),
        End::Exited(_) => Ok(()),
        End::Lost => Err(LOST.into()),
    }));
    // A loss is said whoever asked for the end. After a hand-over there is nobody to say it to.
    if end != End::Lost && shared.stopped.load(Ordering::SeqCst) {
        return;
    }
    let event = match end {
        End::Lost => {
            shared.note(Severity::Error, LOST);
            shared.normalizer.lock().event(
                LOST,
                EventPayload::ThreadState {
                    state: tervin_core::ThreadState::Disconnected,
                },
            )
        }
        End::Exited(ended) => {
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
            let exit = format!("codex app-server exited{away} ({}{cut})", ended.describe());
            let said = shared.stderr_lines.lock().clone();
            let reason = crate::runtime::reason_from_stderr(&said)
                .map_or(exit.clone(), |line| format!("{exit}: {line}"));
            let failed = EventPayload::ThreadFailed {
                reason: reason.clone(),
                recoverable: None,
            };
            let mut event = shared
                .normalizer
                .lock()
                .event(format!("Failed: {reason}"), failed);
            event.ts = printed_at(ended.at).unwrap_or(event.ts);
            event
        }
    };
    shared.emit(vec![event]);
}

fn printed_at(ms: u64) -> Option<tervin_core::Timestamp> {
    tervin_core::Timestamp::from_timestamp_millis(i64::try_from(ms).ok()?)
}

/// Ends the agent of a take-back that was dropped before it was done.
struct EndOnDrop(Option<Arc<Link>>);

impl Drop for EndOnDrop {
    fn drop(&mut self) {
        if let Some(link) = &self.0 {
            link.stop();
        }
    }
}

/// Go on with a held Codex another run of Tervin handed over: no handshake and no prompt, because this is the process it was. Returns the host's own part of the state.
pub async fn take_back(
    config: &LaunchConfig,
    arbiter: Option<Arc<dyn PermissionArbiter>>,
    forms: Option<Arc<dyn FormAsker>>,
) -> Result<(LaunchedSession, Value)> {
    let hold = config
        .hold
        .as_ref()
        .ok_or_else(|| RuntimeError::Protocol("nothing says where this agent is held".into()))?;
    let read = |state: &Value| {
        let (saved, host) = hold::read_whole::<(Saved, Value)>(state)?;
        hold.reads.map_or(Ok(()), |reads| reads(&host))?;
        Ok((saved, host))
    };
    let (taken, (saved, host)) = hold::take_if(hold, read)
        .await
        .map_err(RuntimeError::Protocol)?;
    // A caller that gives up from here leaves tasks that would go on reading for nobody.
    let mut given_up = EndOnDrop(Some(taken.link.clone()));
    let (events, events_rx) = mpsc::unbounded_channel();
    let (raws, raws_rx) = mpsc::unbounded_channel();
    let open: HashSet<String> = saved.open.iter().map(|a| a.id.to_string()).collect();
    let mut shared = Shared {
        sandbox: Mutex::new(saved.sandbox),
        pending_mode: Mutex::new(saved.pending_mode),
        applying_mode: Mutex::new(saved.applying_mode),
        next_id: AtomicU64::new(saved.next_id),
        codex_thread: Mutex::new(saved.codex_thread),
        model: Mutex::new(saved.model),
        active_turn: Mutex::new(saved.active_turn),
        compacting: Mutex::new(saved.compacting.then(tokio::time::Instant::now)),
        decided: Mutex::new(saved.decided.into_iter().collect()),
        bridge_confirmed: AtomicBool::new(saved.bridge_confirmed),
        waiting: AtomicBool::new(saved.waiting),
        collab_seen: AtomicBool::new(saved.collab_seen),
        steered: AtomicBool::new(saved.steered),
        // The open ones are asked again, which is a second admission.
        seen: Mutex::new(
            (saved.seen.into_iter())
                .filter(|id| !open.contains(id))
                .collect(),
        ),
        declined_items: Mutex::new(saved.declined_items.into_iter().collect()),
        accepted_items: Mutex::new(saved.accepted_items.into_iter().collect()),
        ..Shared::new(config, arbiter, forms, events, raws, None)
    };
    shared.normalizer.get_mut().restore(saved.normalizer);
    let replay = Some((saved.open, saved.dropping));
    let connected = connect(config, Source::Held(taken), shared, replay)?;
    let shared = connected.shared;
    *shared.stop.lock() = Some(connected.stop);
    // Until then its turn and its questions are as they were, and not as they are.
    shared.read_up().await;
    given_up.0 = None;
    shared.read_skills();
    let session = Box::new(AppServerSession {
        shared,
        reaped: connected.reaped,
        raws: Mutex::new(Some(raws_rx)),
    });
    Ok((
        LaunchedSession {
            session,
            events: events_rx,
        },
        host,
    ))
}

/// Read a held Codex until its output ends or it is handed over, and say where that was.
async fn read_held(
    mut pieces: mpsc::UnboundedReceiver<Piece>,
    shared: Arc<Shared>,
    link: Arc<Link>,
    mut to: ReadTo,
) -> ReadTo {
    let mut line = Vec::new();
    let mut told = to.through;
    let mut last = 0;
    loop {
        let piece = tokio::select! {
            // Before the next piece: what is not read is sent again to whoever is next.
            biased;
            () = shared.let_go() => return to,
            piece = pieces.recv() => piece,
        };
        let (offset, at, bytes) = match piece {
            Some(Piece::Out { offset, at, bytes }) => (offset, at, bytes),
            Some(Piece::Err(bytes)) => {
                let said = String::from_utf8_lossy(&bytes).into_owned();
                said.lines().for_each(|l| shared.note_stderr(l.into()));
                continue;
            }
            Some(Piece::CaughtUp) => {
                caught_up(&shared).await;
                continue;
            }
            None => break,
        };
        last = at;
        let mut read = 0;
        for part in bytes.split_inclusive(|b| *b == b'\n') {
            read += part.len() as u64;
            let ends = part.ends_with(b"\n");
            if to.dropping || line.len() + part.len() > MOST_LINE {
                if !to.dropping {
                    to.dropping = true;
                    line = Vec::new();
                    let limit = MOST_LINE / (1024 * 1024);
                    let message = format!(
                        "Codex wrote one line longer than {limit} MiB, and Tervin did not read it."
                    );
                    let said = diagnostic(Severity::Error, message.clone(), "codex");
                    shared.printing(at);
                    let event = shared.normalizer.lock().event(message, said);
                    shared.emit(vec![event]);
                    shared.printing(0);
                }
                to.dropping = !ends;
                to.through = offset + read;
                continue;
            }
            line.extend_from_slice(part);
            if !ends {
                continue;
            }
            shared.printing(at);
            on_line(&shared, String::from_utf8_lossy(&line).trim()).await;
            shared.printing(0);
            line.clear();
            to.through = offset + read;
        }
        if to.through - told >= TELL_EVERY {
            told = to.through;
            link.done(told);
        }
    }
    // Its last line, where it ended without finishing one.
    shared.printing(last);
    on_line(&shared, String::from_utf8_lossy(&line).trim()).await;
    shared.printing(0);
    caught_up(&shared).await;
    shared.running.store(false, Ordering::SeqCst);
    shared.pending.lock().clear();
    shared.cancel_open(true).await;
    to
}

fn diagnostic(severity: Severity, message: String, source: &str) -> EventPayload {
    EventPayload::DiagnosticDetected {
        diagnostic_id: tervin_core::DiagnosticId::new(),
        severity,
        message,
        path: None,
        line: None,
        source: Some(source.into()),
    }
}

/// Everything printed unattended has been read, so what is still open is asked now.
async fn caught_up(shared: &Arc<Shared>) {
    let open = shared.held.as_ref().and_then(|h| h.replay.lock().take());
    for asked in open.unwrap_or_default() {
        on_request(shared, asked).await;
    }
}

/// Stop a launch that failed before hand-over and wait for it: `Ok(cause)` once the
/// client was reaped (and a container launch's container confirmed removed), otherwise
/// the error saying what was not. Its result is never discarded (008, A1 part 1).
async fn stopped_before_hand_over(
    session: &AppServerSession,
    guard: Option<crate::isolation::LaunchGuard>,
    cause: RuntimeError,
) -> Result<RuntimeError> {
    match guard {
        Some(guard) => {
            // Asked to stop, so its reaper reports no failure of its own.
            session.shared.stopped.store(true, Ordering::SeqCst);
            match guard.abort(cause).await {
                unconfirmed @ RuntimeError::ContainerUnconfirmed { .. } => Err(unconfirmed),
                cause => Ok(cause),
            }
        }
        None => match crate::runtime::ended_within(
            crate::runtime::END_WITHIN,
            session.shutdown_and_wait(),
        )
        .await
        {
            Ok(()) => Ok(cause),
            unseen => Err(cause.once_ended(unseen)),
        },
    }
}

/// [`stopped_before_hand_over`] as the error a failed launch returns.
async fn failed_before_hand_over(
    session: &AppServerSession,
    guard: Option<crate::isolation::LaunchGuard>,
    cause: RuntimeError,
) -> RuntimeError {
    match stopped_before_hand_over(session, guard, cause).await {
        Ok(cause) | Err(cause) => cause,
    }
}

/// Read the protocol until the pipe closes.
async fn read_stdout(stdout: tokio::process::ChildStdout, shared: Arc<Shared>) {
    let mut lines = BufReader::new(stdout).lines();
    while let Ok(Some(line)) = lines.next_line().await {
        on_line(&shared, line.trim()).await;
    }
    shared.running.store(false, Ordering::SeqCst);
    shared.pending.lock().clear();
    // EOF can be the first sign the session ended. Release any waiting window too.
    shared.cancel_open(true).await;
}

/// One line of the protocol.
async fn on_line(shared: &Arc<Shared>, trimmed: &str) {
    if trimmed.is_empty() {
        return;
    }
    let Ok(value) = serde_json::from_str::<Value>(trimmed) else {
        let events = shared
            .normalizer
            .lock()
            .app_server_notification("not json", &json!({ "line": trimmed }));
        shared.emit(events);
        return;
    };
    // A request whose id is not a number would classify as a notification and never
    // be answered, which leaves Codex waiting on it with the turn held. Refused here,
    // with its own id, so the turn can go on.
    let has_method = value.get("method").is_some();
    let raw_id = value.get("id").cloned().filter(|v| !v.is_null());
    if has_method {
        if let Some(id) = raw_id.as_ref().filter(|id| numeric_id(id).is_none()) {
            shared
                .reply_error(
                    id,
                    ERR_INVALID_REQUEST,
                    "Tervin answers numeric request ids only.",
                )
                .await;
            return;
        }
    }
    match classify(&value) {
        Some(Incoming::Response { id, result }) => {
            if let Some(tx) = shared.pending.lock().remove(&id) {
                let _ = tx.send(Ok(result));
            }
        }
        Some(Incoming::Error {
            id, code, message, ..
        }) => {
            if let Some(tx) = shared.pending.lock().remove(&id) {
                let _ = tx.send(Err(format!("{message} (code {code})")));
            }
        }
        Some(Incoming::Notification { method, params }) => {
            match method.as_str() {
                "turn/started" => {
                    if let Some(id) = params.pointer("/turn/id").and_then(Value::as_str) {
                        *shared.active_turn.lock() = Some(id.to_string());
                    }
                    // The turn that carried a new sandbox has started: it is in force.
                    if let Some(mode) = shared.applying_mode.lock().take() {
                        *shared.sandbox.lock() = mode;
                    }
                }
                // Observed, and not modelled: the item goes to the timeline as
                // unclassified, and the session stops saying subagents are unknown.
                "item/started" | "item/completed"
                    if params.pointer("/item/type").and_then(Value::as_str)
                        == Some("collabAgentToolCall") =>
                {
                    shared.collab_seen.store(true, Ordering::SeqCst);
                }
                "turn/completed" | "thread/closed" => {
                    *shared.compacting.lock() = None;
                    *shared.active_turn.lock() = None;
                }
                // Codex saying a request Tervin decided was resolved is the proof the
                // gate is real for this session; one Tervin declined unread is not.
                "serverRequest/resolved" => {
                    let ours = params.get("threadId").and_then(Value::as_str)
                        == shared.codex_thread.lock().as_deref();
                    let id = params.get("requestId").map(|v| v.to_string());
                    if let Some(held) = shared.held.as_ref().filter(|_| ours) {
                        let gone = params.get("requestId");
                        if let Some(replay) = held.replay.lock().as_mut() {
                            replay.retain(|asked| Some(&asked.id) != gone);
                        }
                        // Still open here, it was withdrawn: not to be asked again after a
                        // hand-over, nor answered.
                        if let Some(id) = &id {
                            if shared.requests.lock().await.open.remove(id).is_some() {
                                shared.cancelled.notify_waiters();
                            }
                        }
                    }
                    if ours && id.is_some_and(|id| shared.decided.lock().contains(&id)) {
                        shared.bridge_confirmed.store(true, Ordering::SeqCst);
                    }
                }
                // Codex watches the skill folders and says only that they changed.
                "skills/changed" => shared.read_skills(),
                "model/rerouted"
                    if params.get("threadId").and_then(Value::as_str)
                        == shared.codex_thread.lock().as_deref() =>
                {
                    if let Some((_, to)) = super::normalize::reroute(&params) {
                        *shared.model.lock() = Some(to.to_string());
                    }
                }
                _ => {}
            }
            let mut events = shared
                .normalizer
                .lock()
                .app_server_notification(&method, &params);
            // The wait is over when Codex says the last open question was resolved,
            // whoever answered it. The lock is held only across a bounded write.
            if method == "serverRequest/resolved"
                && shared.requests.lock().await.open.is_empty()
                && !shared.asks_later()
                && shared.active_turn.lock().is_some()
                && shared.waiting.swap(false, Ordering::SeqCst)
            {
                events.push(shared.normalizer.lock().event(
                    "Working".to_string(),
                    EventPayload::ThreadState {
                        state: tervin_core::ThreadState::Executing,
                    },
                ));
            }
            // Codex's own `declined` on an item only Tervin refused is Tervin's refusal,
            // already recorded as Tervin's; it is not a second one by Codex.
            if method == "item/completed" {
                let item = params.pointer("/item/id").and_then(Value::as_str);
                let only_tervin = item.is_some_and(|i| {
                    shared.declined_items.lock().contains(i)
                        && !shared.accepted_items.lock().contains(i)
                });
                if only_tervin {
                    events.retain(|e| {
                        !matches!(
                            e.payload,
                            EventPayload::PermissionDenied {
                                authority: DecisionAuthority::ProviderNative,
                                ..
                            }
                        )
                    });
                }
            }
            shared.emit(events);
        }
        Some(Incoming::Request { method, params, .. }) => {
            let mut asked = Asked {
                id: raw_id.unwrap_or(Value::Null),
                method,
                params,
                at: None,
                again: false,
            };
            if let Some(held) = &shared.held {
                asked.at = shared.normalizer.lock().printed;
                if let Some(replay) = held.replay.lock().as_mut() {
                    replay.push(asked);
                    return;
                }
            }
            on_request(shared, asked).await;
        }
        None => {}
    }
}

/// Something Codex asks, once nothing already read can have withdrawn it.
async fn on_request(shared: &Arc<Shared>, asked: Asked) {
    if asked.method == "item/commandExecution/requestApproval"
        || asked.method == "item/fileChange/requestApproval"
    {
        // Off the reader: a person may take as long as they need, and the reader has
        // interrupt replies and notices to keep serving meanwhile.
        let own = shared.clone();
        let Some(held) = &shared.held else {
            tokio::spawn(async move {
                if let Some(question) = open_approval(&own, asked).await {
                    ask_person(own, question, None).await;
                }
            });
            return;
        };
        // Taken in on the reader where it is held, so the next line can withdraw it.
        let guard = held.approvals.clone().read_owned().await;
        if let Some(question) = open_approval(shared, asked).await {
            tokio::spawn(ask_person(own, question, Some(guard)));
        }
    } else {
        answer_server_request(shared, asked.id, &asked.method, asked.params).await;
    }
}

/// One directory, however it is spelled: Codex records an absolute path it does not
/// canonicalise, and `/var/…` and `/private/var/…` are one directory on macOS.
fn same_dir(a: &str, b: &str) -> bool {
    a == b
        || matches!(
            (std::fs::canonicalize(a), std::fs::canonicalize(b)),
            (Ok(x), Ok(y)) if x == y
        )
}

fn numeric_id(id: &Value) -> Option<u64> {
    id.as_u64()
        .or_else(|| id.as_str().and_then(|s| s.parse().ok()))
}

/// Answer one request from Codex, exactly once.
async fn answer_server_request(shared: &Arc<Shared>, id: Value, method: &str, params: Value) {
    match method {
        // Granting nothing is the answer that widens nothing. It is still a refusal, and
        // it is said: a turn that stalls on permissions nobody saw refused reads as broken.
        "item/permissions/requestApproval" => {
            if shared
                .reply(&id, json!({ "permissions": {}, "scope": "turn" }))
                .await
            {
                emit_decided(
                    shared,
                    "wider permissions for this turn",
                    false,
                    "Tervin has no form for this question yet, so it grants nothing. Codex goes on inside the sandbox it has.",
                    None,
                );
            }
        }
        // Keep the whole question even when the window can draw its fields.
        "mcpServer/elicitation/request" => {
            let events = shared
                .normalizer
                .lock()
                .app_server_notification(method, &params);
            shared.emit(events);
            // Admit before publishing the form so Stop cannot miss it. The reader
            // must keep serving notices and interrupt replies while a person answers.
            if shared.admit(&id, RequestKind::Form).await {
                tokio::spawn(elicitation(shared.clone(), id, params));
            }
        }
        _ => {
            let events = shared
                .normalizer
                .lock()
                .app_server_notification(method, &params);
            shared.emit(events);
            let message = if method == "item/tool/requestUserInput" {
                "Tervin has no form for this question yet."
            } else {
                "Unsupported server request."
            };
            shared.reply_error(&id, ERR_NO_METHOD, message).await;
        }
    }
}

/// A choice must preserve every option. Dropping one the sheet cannot draw would
/// change the question, as would accepting an arbitrary string in its place.
fn field_kind(schema: &Value) -> Option<FormFieldKind> {
    match (schema.get("type")?.as_str()?, schema.get("enum")) {
        ("string", None) => Some(FormFieldKind::String),
        ("string", Some(Value::Array(choices))) if !choices.is_empty() => {
            let options = choices
                .iter()
                .map(|v| v.as_str().map(str::to_owned))
                .collect::<Option<_>>()?;
            Some(FormFieldKind::OneOf { options })
        }
        ("number", None) => Some(FormFieldKind::Number),
        ("integer", None) => Some(FormFieldKind::Integer),
        ("boolean", None) => Some(FormFieldKind::Boolean),
        _ => None,
    }
}

/// A form's title, which for a relayed question is the server's message.
const MOST_MESSAGE_CHARS: usize = 200;

fn form_request(
    thread_id: &tervin_core::ThreadId,
    params: &Value,
) -> std::result::Result<FormRequest, String> {
    let server = params["serverName"]
        .as_str()
        .filter(|s| !s.trim().is_empty())
        .ok_or("Tervin declined a question because Codex did not name the server.")?;
    let schema = &params["requestedSchema"];
    let unsupported = || {
        format!("Tervin declined the question from {server} because Tervin draws only forms with flat fields.")
    };
    if params.get("mode").is_some_and(|mode| mode != "form") || schema["type"] != "object" {
        return Err(unsupported());
    }
    let message = params["message"].as_str().ok_or_else(unsupported)?;
    if message.chars().count() > MOST_MESSAGE_CHARS {
        return Err(format!("Tervin declined the question from {server}: its message is longer than the {MOST_MESSAGE_CHARS} characters a form's title takes."));
    }
    let required: Vec<&str> = schema["required"]
        .as_array()
        .map(|r| r.iter().filter_map(Value::as_str).collect())
        .unwrap_or_default();
    let properties = schema["properties"].as_object().ok_or_else(unsupported)?;
    let mut fields = Vec::with_capacity(properties.len());
    for (name, property) in properties {
        let kind = field_kind(property).ok_or_else(|| format!(
            "Tervin declined the question from {server}: its field “{name}” is not a flat string, number or boolean, and Tervin draws only flat fields."
        ))?;
        check_form_field_name(name)?;
        fields.push(FormField {
            name: name.clone(),
            label: property["title"].as_str().map(str::to_owned),
            kind,
            required: required.contains(&name.as_str()),
        });
    }
    check_form(&fields)
        .map_err(|why| format!("Tervin declined the question from {server}: {why}"))?;
    Ok(FormRequest {
        thread_id: thread_id.clone(),
        form_id: uuid::Uuid::new_v4().to_string(),
        server: server.to_owned(),
        message: message.to_owned(),
        fields,
    })
}

fn form_result(reply: FormReply) -> Value {
    match reply {
        FormReply::Answered(values) => {
            json!({ "action": Decision::Accept.wire(), "content": values })
        }
        FormReply::Declined => json!({ "action": Decision::Decline.wire() }),
        FormReply::Cancelled => json!({ "action": Decision::Cancel.wire() }),
    }
}

async fn ask_form(shared: &Shared, params: &Value) -> std::result::Result<FormReply, String> {
    let Some(asker) = &shared.forms else {
        return Ok(FormReply::Declined);
    };
    let request = form_request(&shared.tervin_thread, params)?;
    let event = shared.normalizer.lock().event(
        format!("{} asks: {}", request.server, request.message),
        EventPayload::FormRequested {
            form_id: request.form_id.clone(),
            server: request.server.clone(),
            message: request.message.clone(),
            fields: request.fields.clone(),
        },
    );
    shared.emit(vec![event]);
    let reply = asker.ask(request.clone()).await;
    // A window checks before accepting a press. Hold any other asker to the same fields.
    reply.check(&request.fields)?;
    Ok(reply)
}

async fn elicitation(shared: Arc<Shared>, id: Value, params: Value) {
    let asked = tokio::select! {
        biased;
        () = shared.until_cancelled(&id) => return,
        reply = ask_form(&shared, &params) => reply,
    };
    let reply = match asked {
        Ok(reply) => reply,
        Err(message) => {
            let event = shared.normalizer.lock().event(
                message.clone(),
                EventPayload::DiagnosticDetected {
                    diagnostic_id: tervin_core::DiagnosticId::new(),
                    severity: Severity::Warning,
                    message,
                    path: None,
                    line: None,
                    source: Some("codex/mcp".into()),
                },
            );
            shared.emit(vec![event]);
            FormReply::Declined
        }
    };
    if let Settled::Failed = shared.settle(&id, ServerAnswer::Form(reply)).await {
        shared.delivery_failed("an MCP server's question").await;
    }
}

/// Why Tervin declines a request without asking anyone, or `None` when it asks.
///
/// Codex asks only about what its sandbox would block. A command is shown to a person;
/// everything else it can ask for here is declined, each for a reason a person could not
/// weigh from the request: a file change, because Tervin can check its path only before
/// Codex writes it, so a symlink swapped in between would defeat the check; network
/// access and a `grantRoot`, because nothing here shows what they reach; input to a
/// running terminal, because the text is not a command Tervin can read.
fn declined_unread(method: &str, params: &Value, has_arbiter: bool) -> Option<String> {
    if !has_arbiter {
        return Some(NO_GATE.to_string());
    }
    if method == "item/fileChange/requestApproval" {
        return Some(
            "Tervin declines file changes Codex asks about: they are writes its sandbox would block, and Tervin cannot confine where Codex then writes."
                .into(),
        );
    }
    if params
        .get("networkApprovalContext")
        .is_some_and(|v| !v.is_null())
    {
        return Some("Tervin declines network access Codex asks for: the request does not show what it would reach.".into());
    }
    if params.get("grantRoot").is_some_and(|v| !v.is_null()) {
        return Some(
            "Tervin declines a wider write grant: the request does not show what it would cover."
                .into(),
        );
    }
    if params.get("kind").and_then(Value::as_str) == Some("writeStdin") {
        return Some(
            "Tervin declines input to a running terminal: it is not a command Tervin can read."
                .into(),
        );
    }
    match params.get("command").and_then(Value::as_str) {
        Some(c) if !c.trim().is_empty() => None,
        _ => Some("Tervin declines a command request that names no command.".into()),
    }
}

/// An approval request that is open and that only a person can answer.
struct Question {
    id: Value,
    action: String,
    item: Option<String>,
    /// About something a command that already runs wants to do (`approvalId`), and not about
    /// whether that command may start.
    within: bool,
    command: String,
    cwd: String,
    reason: Option<String>,
}

/// Take an approval request in: declined here, or put on the timeline and returned to be asked.
async fn open_approval(shared: &Arc<Shared>, asked: Asked) -> Option<Question> {
    let kept = shared.held.is_some().then(|| Box::new((0, asked.clone())));
    if !shared.admit(&asked.id, RequestKind::Approval(kept)).await {
        return None;
    }
    let Asked {
        id,
        method,
        params,
        at,
        again,
    } = asked;
    let command = params
        .get("command")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let action = if command.trim().is_empty() {
        if method.contains("fileChange") {
            "a file change".to_string()
        } else {
            "a command".to_string()
        }
    } else {
        command.clone()
    };

    let item = params
        .get("itemId")
        .and_then(Value::as_str)
        .map(String::from);
    if let Some(reason) = declined_unread(&method, &params, shared.arbiter.is_some()) {
        match shared
            .settle(
                &id,
                ServerAnswer::Approval {
                    decision: Decision::Decline,
                    decided: false,
                    item: item.as_deref().map(|i| (i, false)),
                },
            )
            .await
        {
            Settled::Delivered => emit_decided(shared, &action, false, &reason, None),
            Settled::Failed => shared.delivery_failed(&action).await,
            Settled::NotOpen => {}
        }
        return None;
    }

    let cwd = params
        .get("cwd")
        .and_then(Value::as_str)
        .filter(|c| !c.trim().is_empty())
        .unwrap_or(&shared.cwd)
        .to_string();
    let reason = params
        .get("reason")
        .and_then(Value::as_str)
        .map(String::from);
    let mut events = {
        let n = shared.normalizer.lock();
        vec![
            n.event(
                format!("Asks to run: {action}"),
                EventPayload::PermissionRequested {
                    request_id: tervin_core::RequestId::new(),
                    action: action.clone(),
                    risk: rules_engine::classify(&command, &cwd),
                    interceptable: true,
                },
            ),
            n.event(
                "Waiting for your answer".to_string(),
                EventPayload::ThreadState {
                    state: tervin_core::ThreadState::WaitingForPermission,
                },
            ),
        ]
    };
    if let Some(at) = at {
        events.iter_mut().for_each(|event| event.ts = at);
    }
    if !again {
        shared.emit(events);
    }

    Some(Question {
        id,
        action,
        item,
        within: params.get("approvalId").is_some_and(|v| !v.is_null()),
        command,
        cwd,
        reason,
    })
}

/// Ask a person, and give Codex their one answer.
async fn ask_person(
    shared: Arc<Shared>,
    question: Question,
    _guard: Option<OwnedRwLockReadGuard<()>>,
) {
    let Question {
        id,
        action,
        item,
        within,
        command,
        cwd,
        reason,
    } = question;
    let input = json!({ "command": command, "cwd": cwd, "reason": reason });
    let Some(arbiter) = shared.arbiter.clone() else {
        return;
    };
    let thread = shared.tervin_thread.clone();
    let asked = arbiter.decide(ArbiterRequest {
        thread_id: &thread,
        runtime_id: "codex",
        tool_name: "shell",
        input: &input,
        files: &[],
        cwd: &cwd,
        call_id: item.as_deref(),
        // Codex holds the request open until it is answered, so a person may read
        // whatever they need first.
        wait: None,
        // Tervin's answer is Codex's decision here, so nothing answers on a person's
        // behalf, and nothing standing is made from it.
        answering: tervin_core::Answering::HumanOnce,
    });
    let decision = tokio::select! {
        // A request that is over is asked of nobody, and an answer that is there is given
        // before the request is left for the next window.
        biased;
        // Nothing waits on the answer once the turn that asked was stopped, and a token
        // limit tells an agent that waits from one that works on (#111).
        () = shared.until_cancelled(&id) => return,
        decision = asked => decision,
        // Still open, and Codex goes on waiting: the next window asks it again.
        () = shared.let_go() => return,
    };
    // An answer nobody gave is not an allowance: it cancels, which also stops the turn.
    let (answer, allowed, said, role) = match decision {
        ArbiterDecision::Allow => (Decision::Accept, Some(true), String::new(), None),
        ArbiterDecision::Deny { reason, role } => (Decision::Decline, Some(false), reason, role),
        ArbiterDecision::Unanswered { .. } => (Decision::Cancel, None, String::new(), None),
    };
    // Before the write: what the command does next can be read the moment the answer lands.
    if let (Some(item), Some(true), false) = (&item, allowed, within) {
        shared.normalizer.lock().allowed(item);
    }
    let answer = ServerAnswer::Approval {
        decision: answer,
        decided: allowed.is_some(),
        item: item.as_deref().zip(allowed),
    };
    match shared.settle(&id, answer).await {
        Settled::Delivered => {
            if let Some(allowed) = allowed {
                emit_decided(&shared, &action, allowed, &said, role);
            }
        }
        Settled::Failed => shared.delivery_failed(&action).await,
        Settled::NotOpen => {}
    }
}

fn emit_decided(shared: &Shared, action: &str, allowed: bool, reason: &str, role: Option<String>) {
    let events = {
        let n = shared.normalizer.lock();
        vec![if allowed {
            n.event(
                format!("Allowed once: {action}"),
                EventPayload::PermissionGranted {
                    request_id: None,
                    action: action.to_string(),
                    authority: DecisionAuthority::Tervin,
                    scope: "once".to_string(),
                },
            )
        } else {
            n.event(
                format!("Declined: {action}"),
                EventPayload::PermissionDenied {
                    request_id: None,
                    action: action.to_string(),
                    authority: DecisionAuthority::Tervin,
                    role,
                    reason: Some(reason.to_string()).filter(|r| !r.is_empty()),
                },
            )
        }]
    };
    shared.emit(events);
}

/// From Codex taking a request to shorten to the turn it does it in. A started turn is named at once,
/// so past this none is coming.
const COMPACT_BEGINS: std::time::Duration = std::time::Duration::from_secs(10);

/// Releases a turn claim that never got an answer, however the send ended.
struct ClaimGuard<'a> {
    turn: &'a parking_lot::Mutex<Option<String>>,
    armed: bool,
}

impl Drop for ClaimGuard<'_> {
    fn drop(&mut self) {
        if self.armed {
            let mut turn = self.turn.lock();
            if turn.as_deref() == Some("") {
                *turn = None;
            }
        }
    }
}

/// One Codex Thread held open over the app-server.
pub struct AppServerSession {
    shared: Arc<Shared>,
    reaped: crate::runtime::Reaped,
    /// Handed out once, to the one consumer that stores them.
    raws: Mutex<Option<mpsc::UnboundedReceiver<(String, String)>>>,
}

/// Where a prompt goes.
enum Turn {
    /// No turn was running, and this prompt has claimed the next one.
    Claimed,
    /// A turn is running under this id, and the prompt is steered into it.
    Running(String),
}

impl AppServerSession {
    /// Claim the one turn this session runs, or name the turn already running.
    ///
    /// Checked and claimed under one lock: two callers (the composer and a handoff send) that
    /// both checked first and claimed later could both start a turn, and the second one's
    /// refusal would arrive from the peer after its write, as "possibly sent". Claimed with no
    /// id, which `start_turn` replaces once `turn/start` answers. A turn claimed and not yet
    /// named can be neither started again nor steered, since steering names the turn.
    fn claim_turn(&self) -> Result<Turn> {
        let mut turn = self.shared.active_turn.lock();
        match turn.as_deref() {
            None => {
                *turn = Some(String::new());
                Ok(Turn::Claimed)
            }
            Some("") => Err(RuntimeError::not_sent(RuntimeError::Unsupported {
                runtime: "codex".into(),
                feature: "a second prompt while Codex has not yet named the turn the first one started: send it again in a moment".into(),
            })),
            Some(id) => Ok(Turn::Running(id.to_string())),
        }
    }

    /// Whether a conversation Codex was asked to shorten is still being shortened.
    fn compacting(&self) -> bool {
        let mut asked = self.shared.compacting.lock();
        let started = self.shared.active_turn.lock().is_some();
        // One whose turn never came is let go of here, or it would hold every later prompt.
        *asked = asked.filter(|at| started || at.elapsed() < COMPACT_BEGINS);
        asked.is_some()
    }

    /// A prompt would start a second turn beside it, or be steered into its summary.
    fn refuse_while_compacting(&self) -> Result<()> {
        if !self.compacting() {
            return Ok(());
        }
        Err(RuntimeError::not_sent(RuntimeError::Protocol(
            "Codex is shortening the conversation; send it when that is done".into(),
        )))
    }

    fn prompted(&self, turn: &OneText) -> TervinEvent {
        self.shared.normalizer.lock().event(
            turn.text
                .lines()
                .next()
                .unwrap_or("")
                .chars()
                .take(120)
                .collect::<String>(),
            turn.prompted(),
        )
    }

    /// Put a prompt into the turn that is running.
    ///
    /// Codex's refusal is returned in Codex's words and nothing is kept to send later: a
    /// prompt queued behind a turn would arrive after work it was meant to change. The
    /// prompt goes on the timeline only once Codex has taken it.
    async fn steer_into(&self, text: OneText, turn_id: String) -> Result<Sent> {
        let Some(thread_id) = self.shared.codex_thread.lock().clone() else {
            return Err(RuntimeError::not_sent(RuntimeError::SessionEnded));
        };
        self.shared
            .request(
                "turn/steer",
                json!({
                    "threadId": thread_id,
                    "input": [{ "type": "text", "text": text.text }],
                    "expectedTurnId": turn_id,
                }),
                REQUEST_TIMEOUT,
            )
            .await
            .map_err(RuntimeError::possibly_sent)?;
        // Codex took it into the turn this named: the observation `steer` waits for.
        self.shared.steered.store(true, Ordering::SeqCst);
        let prompted = self.prompted(&text);
        let prompt_event = prompted.id.clone();
        self.shared.emit(vec![prompted]);
        Ok(Sent {
            prompt_event,
            handed_over: true,
        })
    }

    /// Start the turn [`Self::claim_turn`] claimed.
    ///
    /// The claim is released by a guard, not by each error arm, so a send whose future is
    /// dropped mid-request (a closed window, a cancelled task) cannot leave the session
    /// refusing every later prompt. Released only while the claim still has no id: a turn
    /// `turn/start` answered, or one already ended, is left to its own notifications. A send
    /// dropped after its request was written may leave a turn running that this session no
    /// longer counts; a prompt sent meanwhile is then refused by Codex after its write, as
    /// possibly sent, which is the honest answer for it.
    async fn start_turn(&self, text: OneText) -> Result<Sent> {
        let mut claim = ClaimGuard {
            turn: &self.shared.active_turn,
            armed: true,
        };
        let Some(thread_id) = self.shared.codex_thread.lock().clone() else {
            return Err(RuntimeError::not_sent(RuntimeError::SessionEnded));
        };
        // The one `user.prompted` for this prompt, before its write so no reply precedes it.
        // Codex's own `userMessage` echo is dropped by the normaliser, so this is the only one.
        let prompted = self.prompted(&text);
        let prompt_event = prompted.id.clone();
        self.shared.emit(vec![prompted]);
        // Already in flight, with no id yet (`claim_turn`): Codex may finish the whole turn
        // before its answer to `turn/start` is read, and a turn marked running from that late
        // answer would then never end, refusing every prompt after it.
        let mut params =
            json!({ "threadId": thread_id, "input": [{ "type": "text", "text": text.text }] });
        // A sandbox asked for since the last turn travels on this one, once. Moved to
        // `applying_mode` before the write, because `turn/started` can be read before the
        // answer to this request is.
        let mode = self.shared.pending_mode.lock().take();
        if let Some(mode) = mode {
            params["sandboxPolicy"] = json!({ "type": mode.policy_type() });
            *self.shared.applying_mode.lock() = Some(mode);
        }
        let answer = match self
            .shared
            .request("turn/start", params, REQUEST_TIMEOUT)
            .await
        {
            Ok(answer) => answer,
            // The prompt event is out, and the request may have been written.
            Err(e) => {
                // Not in force, and still wanted: the next turn carries it again.
                if let Some(mode) = self.shared.applying_mode.lock().take() {
                    self.shared.pending_mode.lock().get_or_insert(mode);
                }
                return Err(RuntimeError::possibly_sent(e));
            }
        };
        // Answered: the turn is Codex's now, and its notifications end it.
        claim.armed = false;
        if let Some(id) = answer.pointer("/turn/id").and_then(Value::as_str) {
            // Only a turn still waiting for its id takes it; one already ended stays ended.
            if let Some(turn) = self
                .shared
                .active_turn
                .lock()
                .as_mut()
                .filter(|t| t.is_empty())
            {
                *turn = id.to_string();
            }
        }
        Ok(Sent {
            prompt_event,
            handed_over: true,
        })
    }
}

/// What the gate is, said wherever a gate is installed.
pub const COMMAND_GATE: &str = "Codex asks before running a command its sandbox would block, \
    and Tervin puts each one to you, to allow once or deny. File changes, network access and \
    wider grants Codex asks for are declined. What the sandbox allows runs without asking, \
    and Tervin observes it.";

/// What a held app-server session can do.
///
/// With no arbiter the gate is absent and says so. With one, it is `Partial` until Codex
/// has confirmed resolving a request Tervin decided, because installed is not observed.
pub fn app_server_capabilities() -> Capabilities {
    gate_capabilities(false, false, false, false)
}

/// What Codex can do, said before any Thread runs: the app-server's, since that is the
/// path a launch takes, with the fallback named, because a `codex` that does not run as an
/// app-server lands on `exec`, which nothing can gate.
pub fn runtime_capabilities(arbiter: bool) -> Capabilities {
    let mut caps = gate_capabilities(arbiter, false, false, false);
    if arbiter {
        caps.native_permission_bridge = CapabilityLevel::partial(format!(
            "{COMMAND_GATE} Unproven until a session has Codex confirm a request you answered. \
             A codex that does not run as an app-server falls back to `codex exec`, which Tervin \
             can observe and cannot gate, and the session says so."
        ));
    }
    caps
}

/// `collab_seen` and `steered` are a session's own observations: Codex reported a
/// collaborating-agent call, and Codex accepted a `turn/steer` for the turn it named.
fn gate_capabilities(
    arbiter: bool,
    confirmed: bool,
    collab_seen: bool,
    steered: bool,
) -> Capabilities {
    let mut caps = codex_capabilities();
    caps.native_permission_bridge = match (arbiter, confirmed) {
        (false, _) => CapabilityLevel::Unsupported {
            reason: NO_GATE.to_string(),
        },
        (true, false) => CapabilityLevel::partial(format!(
            "{COMMAND_GATE} Unproven for this session until Codex confirms a request you answered."
        )),
        // Observed per session, on Codex's own confirmation; live on codex-cli 0.163.0 in
        // `a_real_codex_request_is_declined_and_the_file_is_absent` (2026-11-05).
        (true, true) => CapabilityLevel::Supported,
    };
    // Observed: `a_real_codex_thread_survives_its_second_prompt` (codex/runtime.rs, live,
    // codex-cli 0.169.0, 2026-11-16), two turns in one app-server process.
    caps.multi_turn = CapabilityLevel::Supported;
    // Observed as far as the note says and no further:
    // `a_real_thread_resumes_where_it_ran_and_forks_anywhere_else` (tests/codex_app_server.rs,
    // live, codex-cli 0.169.0).
    caps.fork = CapabilityLevel::partial(
        "Codex was seen to take a fork of a real conversation into another directory and answer \
         with a new id (codex-cli 0.169.0). What the copy remembers has not been observed: no \
         live run has read it back or sent it a prompt.",
    );
    // Codex's own schema (`codex app-server generate-json-schema`, codex-cli 0.180.0).
    caps.compact = CapabilityLevel::partial(
        "Tervin asks Codex with its own `thread/compact/start`. Exercised against Tervin's test peer; \
         no real Codex has been seen shortening a conversation for it yet. The timeline says so when \
         Codex reports it, and Codex gives no token count with that report.",
    );
    caps.hold = if crate::hold::SUPPORTED {
        CapabilityLevel::partial(
            "Codex goes on when Tervin closes if its profile says so, for a new Thread you start \
             in the composer in a worktree of its own. Nothing it asks is answered until you open \
             Tervin again. Exercised against Tervin's test peer; no real Codex turn has been \
             seen to go on this way.",
        )
    } else {
        CapabilityLevel::unsupported(
            "Tervin can keep an agent running only on macOS, where it can tell which program asks \
             for it. Resume the Thread when you open Tervin again.",
        )
    };
    // Each of these is what the protocol does against Tervin's own test peer, and says
    // so: none has been watched against a real Codex turn, so none is `Supported`.
    caps.concurrent_turns = CapabilityLevel::partial(
        "A prompt sent while a turn runs is steered into that turn with `turn/steer`. When Codex cannot steer it (`activeTurnNotSteerable`), the composer shows Codex's refusal and nothing is queued. Exercised against Tervin's test peer; not yet observed steering a real Codex turn.",
    );
    caps.steer = if steered {
        // Observed per session: raised only once Codex accepted a `turn/steer`.
        CapabilityLevel::Supported
    } else {
        CapabilityLevel::partial(
            "A prompt sent while a turn runs goes into that turn with `turn/steer`, naming the turn. Unproven for this session until Codex accepts one; Codex can refuse (`activeTurnNotSteerable`), and then the composer shows Codex's refusal and nothing is queued.",
        )
    };
    caps.interrupt = CapabilityLevel::partial(format!(
        "Tervin cancels any open question, then asks Codex to end the turn with `turn/interrupt`, and ends Codex's process only if the turn is still running {} seconds later; the Thread then has to be resumed. Exercised against Tervin's test peer; not yet observed ending a real Codex turn.",
        INTERRUPT_GRACE.as_secs()
    ));
    caps.hooks = CapabilityLevel::partial(
        "Codex runs its own hooks and reports them as `hook/started` and `hook/completed`. Tervin lists each run and credits a blocking one to Codex's hook; it installs none of its own on Codex. Exercised against Tervin's test peer; no real Codex hook run has been observed.",
    );
    caps.mcp = CapabilityLevel::partial(
        "Codex loads MCP servers from its own config. Tervin relays an MCP question when a window can draw its flat fields and declines it otherwise. This was exercised against the test peer and has not been observed with live Codex.",
    );
    caps.plan_mode = CapabilityLevel::partial(
        "Codex reports a plan when it makes one, with `turn/plan/updated`. Tervin does not ask Codex for plan mode.",
    );
    // Not `Partial`: an image is refused on this path.
    caps.image_input = CapabilityLevel::unsupported(
        "Tervin sends Codex text only and refuses an image rather than dropping it. Name the file's path in the prompt instead.",
    );
    if collab_seen {
        caps.subagents = CapabilityLevel::partial(
            "Codex reported a collaborating-agent call in this session (a `collabAgentToolCall` item). Tervin keeps it on the timeline as unclassified and does not draw the other agent's work.",
        );
    }
    caps
}

#[async_trait]
impl AgentSession for AppServerSession {
    async fn send_input(&self, content: String, attachments: Vec<Attachment>) -> Result<Sent> {
        let _sending = self.shared.sending().await?;
        if self.shared.stopped.load(Ordering::SeqCst) || !self.shared.running.load(Ordering::SeqCst)
        {
            return Err(RuntimeError::not_sent(RuntimeError::SessionEnded));
        }
        let content = super::runtime::with_attachments(content, &attachments)?;
        self.refuse_while_compacting()?;
        match self.claim_turn()? {
            Turn::Claimed => self.start_turn(content).await,
            Turn::Running(turn_id) => self.steer_into(content, turn_id).await,
        }
    }

    async fn compact(&self) -> Result<()> {
        let _sending = self.shared.sending().await?;
        if self.shared.stopped.load(Ordering::SeqCst) || !self.shared.running.load(Ordering::SeqCst)
        {
            return Err(RuntimeError::not_sent(RuntimeError::SessionEnded));
        }
        self.refuse_while_compacting()?;
        let Turn::Claimed = self.claim_turn()? else {
            return Err(RuntimeError::not_sent(RuntimeError::Protocol(
                "a turn is running; shorten the conversation when it ends".into(),
            )));
        };
        // Let go of when Codex answers: the work comes as a turn of its own, which `turn/started`
        // names. `compacting` keeps prompts out until then, and for a bounded time.
        let _claim = ClaimGuard {
            turn: &self.shared.active_turn,
            armed: true,
        };
        let Some(thread_id) = self.shared.codex_thread.lock().clone() else {
            return Err(RuntimeError::not_sent(RuntimeError::SessionEnded));
        };
        *self.shared.compacting.lock() = Some(tokio::time::Instant::now());
        let asked = self
            .shared
            .request(
                "thread/compact/start",
                json!({ "threadId": thread_id }),
                REQUEST_TIMEOUT,
            )
            .await;
        if asked.is_err() {
            *self.shared.compacting.lock() = None;
        }
        asked.map(drop).map_err(RuntimeError::possibly_sent)
    }

    /// Only into a turn Codex has named; with none running nothing is sent and no turn is
    /// started, since a steer that became a turn would be a different press.
    async fn steer(&self, content: String, attachments: Vec<Attachment>) -> Result<Sent> {
        let _sending = self.shared.sending().await?;
        if self.shared.stopped.load(Ordering::SeqCst) || !self.shared.running.load(Ordering::SeqCst)
        {
            return Err(RuntimeError::not_sent(RuntimeError::SessionEnded));
        }
        let content = super::runtime::with_attachments(content, &attachments)?;
        self.refuse_while_compacting()?;
        let turn = self.shared.active_turn.lock().clone();
        match turn {
            Some(turn_id) if !turn_id.is_empty() => self.steer_into(content, turn_id).await,
            _ => Err(RuntimeError::not_sent(RuntimeError::Protocol(
                "No Codex turn is running with an id to steer into; send the prompt as the next turn."
                    .into(),
            ))),
        }
    }

    async fn interrupt(&self) -> Result<()> {
        let _sending = self.shared.sending().await?;
        let thread = self.shared.codex_thread.lock().clone();
        let turn = self.shared.active_turn.lock().clone();
        if turn.as_deref() == Some("") {
            return Err(RuntimeError::Protocol(
                "The turn has not been given an id yet, so it cannot be interrupted; try again in a moment."
                    .into(),
            ));
        }
        // A question still open belongs to the turn being stopped: answered `cancel` now,
        // so a person answering it later decides nothing.
        // A cancel that could not be delivered leaves Codex waiting on an answer Tervin
        // can no longer give.
        if !self.shared.cancel_open(false).await {
            self.shared
                .delivery_failed("cancelling an open question")
                .await;
            return Err(RuntimeError::SessionEnded);
        }
        if let (Some(thread_id), Some(turn_id)) = (thread, turn) {
            if let Some(held) = &self.shared.held {
                *held.interrupted.lock() = Some(turn_id.clone());
            }
            self.shared
                .request(
                    "turn/interrupt",
                    json!({ "threadId": thread_id, "turnId": turn_id }),
                    REQUEST_TIMEOUT,
                )
                .await?;
            // Asked, and acknowledged. A turn still running after the grace was not
            // stopped by asking, and the only stop left is the process.
            let shared = self.shared.clone();
            tokio::spawn(async move {
                tokio::time::sleep(INTERRUPT_GRACE).await;
                let still = shared.active_turn.lock().as_deref() == Some(turn_id.as_str());
                if !still || shared.stopped.load(Ordering::SeqCst) {
                    return;
                }
                let reason = format!(
                    "Codex did not stop the turn within {}s of being asked to, so Tervin ended its process. Resume the Thread to continue it.",
                    INTERRUPT_GRACE.as_secs()
                );
                shared.note(Severity::Error, reason.clone());
                if shared.held.is_some() {
                    return shared
                        .end_unseen(format!(
                            "Codex did not stop the turn within {}s of being asked to, so Tervin is ending its process.",
                            INTERRUPT_GRACE.as_secs()
                        ))
                        .await;
                }
                let events = {
                    let n = shared.normalizer.lock();
                    vec![n.event(
                        "Failed: the turn did not stop when asked".to_string(),
                        EventPayload::ThreadFailed {
                            reason,
                            recoverable: None,
                        },
                    )]
                };
                shared.emit(events);
                shared.terminate().await;
            });
        }
        Ok(())
    }

    /// Recorded now, sent on the next `turn/start`, and in force once that turn starts.
    /// Only the two sandboxes in which Codex still asks are accepted.
    async fn set_permission_mode(&self, mode: &str) -> Result<()> {
        let _sending = self.shared.sending().await?;
        if mode.trim().is_empty() {
            return Err(RuntimeError::Unsupported {
                runtime: "codex".into(),
                feature: "a sandbox with no name: choose `workspace-write` or `read-only`".into(),
            });
        }
        let mode = SandboxMode::from_mode(Some(mode))?;
        if mode != SandboxMode::ReadOnly && self.shared.read_only_held {
            return Err(RuntimeError::Unsupported {
                runtime: "codex".into(),
                feature: "a wider sandbox on this Thread: its Role asks, only plans, or holds \
                          neither edit nor shell, which was fixed when it was launched"
                    .into(),
            });
        }
        let in_force = *self.shared.sandbox.lock();
        *self.shared.pending_mode.lock() = Some(mode).filter(|m| *m != in_force);
        Ok(())
    }

    fn session_metadata(&self) -> SessionMetadata {
        SessionMetadata {
            resume_id: self.shared.codex_thread.lock().clone(),
            model: self.shared.model.lock().clone(),
            permission_mode: Some(self.shared.sandbox.lock().wire().to_string()),
            reported_mode: None,
            runtime_version: None,
            tools: Vec::new(),
            mcp_servers: Vec::new(),
            slash_commands: Vec::new(),
            // Codex's own, as it reported them; Tervin installs none here.
            hook_runs: self.shared.normalizer.lock().hook_runs(),
            tervin_hook_events: Vec::new(),
            plugins: Vec::new(),
            skills: self.shared.skills.lock().clone(),
            modes: Vec::new(),
            instruction_sources: Vec::new(),
            cwd: Some(self.shared.cwd.clone()),
            protocol: None,
        }
    }

    fn permissions(&self) -> PermissionState {
        let installed = self.shared.arbiter.is_some();
        let confirmed = self.shared.bridge_confirmed.load(Ordering::SeqCst);
        PermissionState {
            mode: self.shared.sandbox.lock().wire().to_string(),
            // Installed is configuration. The gate is claimed once Codex has confirmed a
            // request Tervin decided, which is the same evidence the capability waits for.
            tervin_can_intercept: installed && confirmed,
            explanation: match (installed, confirmed) {
                (false, _) => NO_GATE.to_string(),
                (true, false) => format!(
                    "Tervin Rules are installed as the reviewer of what Codex asks, and Codex has not confirmed an answer in this session yet. {COMMAND_GATE}"
                ),
                (true, true) => COMMAND_GATE.to_string(),
            },
            denials: Vec::new(),
        }
    }

    fn diagnostics(&self) -> Vec<RuntimeDiagnostic> {
        let mut out = self.shared.diagnostics.lock().clone();
        let unrecognised = self.shared.normalizer.lock().unrecognised();
        if unrecognised > 0 {
            out.push(RuntimeDiagnostic {
                severity: Severity::Warning,
                message: format!(
                    "{unrecognised} message(s) from codex app-server were not recognised. They are on the timeline as unclassified rather than dropped."
                ),
                at: tervin_core::now(),
            });
        }
        out
    }

    fn capabilities(&self) -> Capabilities {
        gate_capabilities(
            self.shared.arbiter.is_some(),
            self.shared.bridge_confirmed.load(Ordering::SeqCst),
            self.shared.collab_seen.load(Ordering::SeqCst),
            self.shared.steered.load(Ordering::SeqCst),
        )
    }

    fn take_raw_stream(&self) -> Option<mpsc::UnboundedReceiver<(String, String)>> {
        self.raws.lock().take()
    }

    fn tokens_used(&self) -> Option<u64> {
        self.shared.normalizer.lock().tokens
    }

    fn is_running(&self) -> bool {
        self.shared.running.load(Ordering::SeqCst)
    }

    fn turn_active(&self) -> bool {
        self.shared.active_turn.lock().is_some() || self.compacting()
    }

    fn held(&self) -> Option<hold::Process> {
        self.shared.held.as_ref().map(|h| h.link.agent.clone())
    }

    async fn detach(&self) -> Result<HeldState> {
        let shared = &self.shared;
        let Some(held) = &shared.held else {
            return Err(crate::runtime::not_held("Codex"));
        };
        held.leaving.send_replace(true);
        let _sends = held.sends.write().await;
        let gone =
            || shared.stopped.load(Ordering::SeqCst) || !shared.running.load(Ordering::SeqCst);
        // Only what is printed says which open request was withdrawn, so that is read first.
        shared.read_up().await;
        held.let_go.send_replace(true);
        let reader = held.reader.lock().take();
        let read = match reader {
            Some(reader) => reader.await.ok(),
            None => None,
        };
        // Each has either been answered, or left its request open.
        let _approvals = held.approvals.write().await;
        let requests = shared.requests.lock().await;
        let (Some(read), false) = (read, gone()) else {
            return Err(RuntimeError::SessionEnded);
        };
        if held.unsettled.load(Ordering::SeqCst) > 0 {
            return Err(RuntimeError::Protocol(
                "Codex has not answered something Tervin sent it".into(),
            ));
        }
        let turn = shared.active_turn.lock().clone();
        if turn.is_some() && turn == *held.interrupted.lock() {
            return Err(RuntimeError::Protocol(
                "the turn was told to stop and has not stopped yet".into(),
            ));
        }
        let mut open = Vec::new();
        for (_, kind) in requests.open.values() {
            let RequestKind::Approval(Some(kept)) = kind else {
                return Err(RuntimeError::Protocol(
                    "an MCP server's question is open, and only this window can answer it".into(),
                ));
            };
            open.push(kept.as_ref().clone());
        }
        open.sort_by_key(|(nth, _)| *nth);
        let open = open.into_iter().map(|(_, asked)| Asked {
            again: true,
            ..asked
        });
        let saved = Saved {
            codex_thread: shared.codex_thread.lock().clone(),
            model: shared.model.lock().clone(),
            sandbox: *shared.sandbox.lock(),
            pending_mode: *shared.pending_mode.lock(),
            applying_mode: *shared.applying_mode.lock(),
            active_turn: turn,
            next_id: shared.next_id.load(Ordering::SeqCst),
            open: open.collect(),
            seen: shared.seen.lock().iter().cloned().collect(),
            decided: shared.decided.lock().iter().cloned().collect(),
            declined_items: shared.declined_items.lock().iter().cloned().collect(),
            accepted_items: shared.accepted_items.lock().iter().cloned().collect(),
            waiting: shared.waiting.load(Ordering::SeqCst),
            bridge_confirmed: shared.bridge_confirmed.load(Ordering::SeqCst),
            collab_seen: shared.collab_seen.load(Ordering::SeqCst),
            steered: shared.steered.load(Ordering::SeqCst),
            dropping: read.dropping,
            compacting: self.compacting(),
            normalizer: shared.normalizer.lock().saved(),
        };
        let state = serde_json::to_value(saved).map_err(|e| {
            RuntimeError::Protocol(format!("this Thread's state could not be written: {e}"))
        })?;
        // Whoever reads the events now sees the last of them, and then the end.
        shared.events.lock().take();
        shared.raws.lock().take();
        Ok(HeldState {
            through: read.through,
            state,
        })
    }

    async fn hand_over(&self, held: HeldState, host: Value) -> Result<bool> {
        let Some(link) = self.shared.held.as_ref().map(|h| h.link.clone()) else {
            return Err(crate::runtime::not_held("Codex"));
        };
        // Its connection ending is now what was asked for, and not a failure to report.
        self.shared.stopped.store(true, Ordering::SeqCst);
        link.detach(held.through, json!([held.state, host]))
            .await
            .map_err(RuntimeError::Protocol)
    }

    async fn shutdown(&self) -> Result<()> {
        // Every open question answered `cancel` while the pipe is still there, then stdin
        // closed, which asks the server to finish, then the escalation to a kill.
        self.shared.terminate().await;
        Ok(())
    }

    async fn shutdown_and_wait(&self) -> Result<()> {
        self.shutdown().await?;
        crate::runtime::wait_for_reaped(&self.reaped).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_relayed_form_preserves_labels_and_choices_and_has_its_own_id() {
        let thread = tervin_core::ThreadId::new();
        let params = json!({
            "mode": "form", "serverName": "Docs (local)", "message": "Which branch?",
            "requestedSchema": {"type": "object", "properties": {
                "branch": {"type": "string", "title": "Branch"},
                "ratio": {"type": "number"},
                "mode": {"type": "string", "enum": ["fast", "full"]}
            }}
        });
        let request = form_request(&thread, &params).unwrap();
        assert_eq!(request.thread_id, thread);
        assert_ne!(
            request.form_id,
            form_request(&thread, &params).unwrap().form_id
        );
        assert_eq!(request.server, "Docs (local)");
        let fields = serde_json::to_value(&request.fields).unwrap();
        let fields = fields.as_array().unwrap();
        assert!(fields.contains(&json!({"name":"branch","label":"Branch","type":"string"})));
        assert!(fields.contains(&json!({"name":"ratio","type":"number"})));
        assert!(fields.contains(&json!({"name":"mode","type":"one-of","options":["fast","full"]})));
    }

    #[test]
    fn a_field_the_sheet_cannot_represent_refuses_the_whole_question() {
        for field in [
            json!({"type":"array"}),
            json!({"type":"string", "enum": ["fast", 3]}),
            json!({"type":"string", "enum": []}),
            json!({"type":["boolean","null"]}),
            json!({}),
        ] {
            let params = json!({
                "mode": "form", "serverName": "docs", "message": "Which?",
                "requestedSchema": {"type": "object", "properties": {
                    "branch": {"type":"string"}, "bad": field
                }}
            });
            let reason = form_request(&tervin_core::ThreadId::new(), &params).unwrap_err();
            assert!(
                reason.contains("“bad”") && reason.contains("flat"),
                "{reason}"
            );
        }
        assert_eq!(RequestKind::Form.cancel(), json!({"action":"cancel"}));
    }

    #[test]
    fn only_the_two_sandboxes_that_keep_codex_asking_are_accepted() {
        assert_eq!(
            SandboxMode::from_mode(None).unwrap(),
            SandboxMode::WorkspaceWrite
        );
        assert_eq!(
            SandboxMode::from_mode(Some("")).unwrap(),
            SandboxMode::WorkspaceWrite
        );
        assert_eq!(
            SandboxMode::from_mode(Some("read-only")).unwrap(),
            SandboxMode::ReadOnly
        );
        for refused in ["danger-full-access", "bypassPermissions", "yolo"] {
            assert!(SandboxMode::from_mode(Some(refused)).is_err(), "{refused}");
        }
    }

    #[test]
    fn no_code_path_can_send_a_widening_decision() {
        let wire = [Decision::Accept, Decision::Decline, Decision::Cancel].map(Decision::wire);
        assert_eq!(wire, ["accept", "decline", "cancel"]);

        // The module as shipped, without these tests, which have to name what they forbid.
        let shipped = include_str!("app_server.rs")
            .split("#[cfg(test)]")
            .next()
            .unwrap();
        for widening in [
            "acceptForSession",
            "acceptWithExecpolicyAmendment",
            "applyNetworkPolicyAmendment",
            "auto_review",
            "\"never\"",
        ] {
            assert!(
                !shipped.contains(widening),
                "{widening} has a spelling in the adapter"
            );
        }
        // One place writes an approval's answer, and one place spells `accept`.
        assert_eq!(shipped.matches("\"decision\"").count(), 1);
        assert_eq!(shipped.matches("\"accept\"").count(), 1);
    }

    #[test]
    fn the_bridge_is_partial_and_names_what_is_observed_before_any_request() {
        match gate_capabilities(true, false, false, false).native_permission_bridge {
            CapabilityLevel::Partial { note } => {
                assert!(note.contains("Tervin observes it"), "{note}");
                assert!(note.contains("Unproven for this session"), "{note}");
            }
            other => panic!("an installed arbiter is configuration: {other:?}"),
        }
        assert!(matches!(
            gate_capabilities(true, true, false, false).native_permission_bridge,
            CapabilityLevel::Supported
        ));
        // Confirmation of nothing: with no arbiter there was no decision to confirm.
        assert!(matches!(
            gate_capabilities(false, true, false, false).native_permission_bridge,
            CapabilityLevel::Unsupported { .. }
        ));
    }

    #[test]
    fn concurrent_turns_names_steer_and_its_refusal() {
        match gate_capabilities(true, false, false, false).concurrent_turns {
            CapabilityLevel::Partial { note } => {
                assert!(note.contains("turn/steer"), "{note}");
                assert!(note.contains("activeTurnNotSteerable"), "{note}");
                assert!(note.contains("nothing is queued"), "{note}");
            }
            other => panic!("steering was exercised against a test peer only: {other:?}"),
        }
    }

    #[test]
    fn hooks_say_codex_runs_its_own_and_tervin_installs_none() {
        match gate_capabilities(true, false, false, false).hooks {
            CapabilityLevel::Partial { note } => {
                assert!(note.contains("Codex runs its own hooks"), "{note}");
                assert!(note.contains("installs none of its own"), "{note}");
            }
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn subagents_stay_unknown_until_a_collab_item_is_observed() {
        let before = gate_capabilities(true, false, false, false);
        assert!(matches!(before.subagents, CapabilityLevel::Unknown));
        let after = gate_capabilities(true, false, true, false);
        assert!(matches!(after.subagents, CapabilityLevel::Partial { .. }));
        // A collaborating agent says nothing about where anything runs.
        assert!(matches!(after.remote_execution, CapabilityLevel::Unknown));
    }

    #[test]
    fn what_was_only_exercised_against_the_test_peer_is_not_called_supported() {
        let caps = gate_capabilities(true, true, true, false);
        for (name, level) in [
            ("concurrent_turns", &caps.concurrent_turns),
            ("interrupt", &caps.interrupt),
            ("hooks", &caps.hooks),
        ] {
            match level {
                CapabilityLevel::Partial { note } => {
                    assert!(note.contains("test peer"), "{name}: {note}")
                }
                other => panic!("{name}: {other:?}"),
            }
        }
        // Images are refused on this path, so nothing partial is claimed for them.
        assert!(matches!(
            caps.image_input,
            CapabilityLevel::Unsupported { .. }
        ));
    }

    #[test]
    fn every_absent_app_server_capability_explains_itself() {
        let caps = app_server_capabilities();
        for (name, level) in [
            ("native_permission_bridge", &caps.native_permission_bridge),
            ("concurrent_turns", &caps.concurrent_turns),
            ("interrupt", &caps.interrupt),
            ("hooks", &caps.hooks),
            ("plan_mode", &caps.plan_mode),
            ("image_input", &caps.image_input),
        ] {
            match level {
                CapabilityLevel::Unsupported { reason } => {
                    assert!(!reason.trim().is_empty(), "{name}")
                }
                CapabilityLevel::Partial { note } => assert!(!note.trim().is_empty(), "{name}"),
                _ => {}
            }
        }
        assert!(
            !caps.native_permission_bridge.is_usable(),
            "no gate is wired, so none may be claimed"
        );
    }
}
