//! Codex over `codex app-server`: one process held open for the whole Thread.
//!
//! `codex exec --json` cannot be gated: it is launched with approvals off and rejects
//! every approval request itself. The app-server is the client protocol Codex's own
//! editors use, and it asks its client before anything leaves the sandbox, so it is the
//! path that can be gated. This module is that path's transport and session.
//!
//! **What this slice does not do yet**: no Tervin Rules arbiter is wired to it, so every
//! approval Codex asks for is declined, and the session says so in its permissions and
//! capabilities. That is fail closed, and it is no stronger a claim than the truth: Tervin
//! answers every question and allows none of them. Spec 027 US2 wires the gate.
//!
//! The wire names were checked against `codex app-server generate-json-schema` on
//! codex-cli 0.163.0, and `the_codex_app_server_contract_tervin_depends_on_still_exists`
//! holds them against whichever `codex` is installed.

use super::normalize::CodexNormalizer;
use super::runtime::codex_capabilities;
use crate::acp::protocol::{classify, Incoming};
use crate::runtime::{
    AgentSession, ArbiterDecision, ArbiterRequest, Attachment, LaunchConfig, LaunchedSession,
    PermissionArbiter, PermissionState, Result, RuntimeDiagnostic, RuntimeError, Sent,
    SessionMetadata,
};
use async_trait::async_trait;
use parking_lot::Mutex;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use tervin_core::events::{DecisionAuthority, Severity};
use tervin_core::{AgentIdentity, Capabilities, CapabilityLevel, EventPayload, TervinEvent, Tier};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::sync::{mpsc, oneshot};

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

/// stderr lines kept as diagnostics; the same bound as the exec path.
const MAX_DIAGNOSTICS: usize = 40;

/// Why every approval is declined in this slice, said wherever it is read.
pub const NO_GATE: &str = "Tervin declines every approval Codex asks for until the Tervin \
    Rules gate is wired to the app-server. Actions inside Codex's sandbox are observed.";

/// JSON-RPC "method not found".
const ERR_NO_METHOD: i64 = -32601;
/// JSON-RPC "invalid request".
const ERR_INVALID_REQUEST: i64 = -32600;

/// The sandbox a Thread runs in. Only the two that keep Codex asking have a variant:
/// `danger-full-access` would remove the reason it asks at all.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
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
}

/// What opening the app-server came to.
pub enum Opened {
    Session(LaunchedSession),
    /// The binary did not speak the app-server protocol, with the reason. The caller
    /// falls back to `exec`; nothing was sent to a model.
    Unavailable(String),
}

struct Shared {
    tervin_thread: tervin_core::ThreadId,
    cwd: String,
    sandbox: SandboxMode,
    events: mpsc::UnboundedSender<TervinEvent>,
    normalizer: Mutex<CodexNormalizer>,
    pending: Mutex<HashMap<u64, oneshot::Sender<std::result::Result<Value, String>>>>,
    next_id: AtomicU64,
    stdin: tokio::sync::Mutex<Option<tokio::process::ChildStdin>>,
    diagnostics: Mutex<Vec<RuntimeDiagnostic>>,
    stderr_lines: Mutex<Vec<String>>,
    codex_thread: Mutex<Option<String>>,
    active_turn: Mutex<Option<String>>,
    running: AtomicBool,
    stopped: AtomicBool,
    arbiter: Option<Arc<dyn PermissionArbiter>>,
    /// Approval requests admitted and not yet answered, by their JSON-RPC id. Held across
    /// the write that answers one, so the arbiter's answer, Stop and shutdown cannot both
    /// answer it, and shutdown cannot miss one that arrived while it closed.
    requests: tokio::sync::Mutex<ServerRequests>,
    /// Ids Tervin decided, with an arbiter installed, and delivered.
    decided: Mutex<HashSet<String>>,
    /// Set when Codex says a request Tervin decided was resolved: the evidence the gate
    /// is on this session's path.
    bridge_confirmed: AtomicBool,
    /// Every approval id ever admitted. A duplicate is ignored rather than answered again.
    ///
    /// shortcut: this and the item sets grow for the life of the session, one short string
    /// per approval Codex asked about, which is a person's answers and so a few hundred at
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
    open: HashMap<String, Value>,
    closed: bool,
}

/// How an attempt to answer an approval request ended.
enum Settled {
    Delivered,
    /// The pipe refused the write.
    Failed,
    /// Already answered, or answered by shutdown.
    NotOpen,
}

impl Shared {
    /// Take an approval request in. A session that is closing answers it `cancel` at once,
    /// if the pipe is still there to answer on; a duplicate id is not answered again.
    async fn admit(&self, id: &Value) -> bool {
        let mut requests = self.requests.lock().await;
        if !self.seen.lock().insert(id.to_string()) {
            return false;
        }
        if requests.closed {
            // After shutdown closed the pipe nothing can be sent, and the process is going.
            let _ = self.reply(id, json!({ "decision": "cancel" })).await;
            return false;
        }
        requests.open.insert(id.to_string(), id.clone());
        true
    }

    /// Answer an admitted request once, under the same lock that admitted it. `decided`
    /// marks an answer Tervin Rules gave, recorded before the write so a fast
    /// `serverRequest/resolved` cannot outrun it, and withdrawn if the write fails.
    ///
    /// `item` is the item the answer is about and whether Tervin allowed it, recorded
    /// before the write for the same reason: Codex's `item/completed` for it can arrive
    /// the moment the answer lands, and has to find who decided already written down.
    async fn settle(
        &self,
        id: &Value,
        result: Value,
        decided: bool,
        item: Option<(&str, bool)>,
    ) -> Settled {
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

    /// Answer every open request `cancel` without closing admission, for an interrupt.
    /// Returns whether every one reached the pipe.
    async fn cancel_open(&self) -> bool {
        let mut requests = self.requests.lock().await;
        let mut delivered = true;
        for (_, id) in requests.open.drain() {
            delivered &= self.reply(&id, json!({ "decision": "cancel" })).await;
        }
        delivered
    }

    /// End the session: close admission and cancel what is open, close stdin, and let the
    /// reaper escalate to a kill. Used by shutdown and by a delivery that failed, after
    /// which Tervin can no longer say what Codex was told.
    async fn terminate(&self) {
        self.stopped.store(true, Ordering::SeqCst);
        self.close_requests().await;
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

    /// Close admission and answer every open request `cancel`, before stdin goes.
    async fn close_requests(&self) {
        let mut requests = self.requests.lock().await;
        requests.closed = true;
        for (_, id) in requests.open.drain() {
            let _ = self.reply(&id, json!({ "decision": "cancel" })).await;
        }
    }

    fn emit(&self, events: Vec<TervinEvent>) {
        for event in events {
            let _ = self
                .events
                .send(event.with_thread(self.tervin_thread.clone()));
        }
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
            stdin.write_all(line.as_bytes()).await?;
            stdin.flush().await
        })
        .await;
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
        match tokio::time::timeout(timeout, rx).await {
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
    resume: Option<&str>,
) -> Result<Opened> {
    let sandbox = SandboxMode::from_mode(config.permission_mode.as_deref())?;

    let mut command = tokio::process::Command::new(program);
    crate::runtime::apply_env(&mut command, &config.env);
    let mut child = command
        .args(&config.extra_args)
        .arg("app-server")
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
        })?;

    let stdin = child.stdin.take();
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| RuntimeError::Protocol("child stdout was not piped".into()))?;
    let stderr = child
        .stderr
        .take()
        .ok_or_else(|| RuntimeError::Protocol("child stderr was not piped".into()))?;

    let (events_tx, events_rx) = mpsc::unbounded_channel();
    let shared = Arc::new(Shared {
        tervin_thread: config.thread_id.clone(),
        cwd: config.cwd.clone(),
        sandbox,
        events: events_tx,
        normalizer: Mutex::new(CodexNormalizer::new(
            AgentIdentity::new("codex", "Codex", Tier::Structured),
            config.thread_id.clone(),
            config.cwd.clone(),
            config.project_name(),
        )),
        pending: Mutex::new(HashMap::new()),
        next_id: AtomicU64::new(1),
        stdin: tokio::sync::Mutex::new(stdin),
        diagnostics: Mutex::new(Vec::new()),
        stderr_lines: Mutex::new(Vec::new()),
        codex_thread: Mutex::new(None),
        active_turn: Mutex::new(None),
        running: AtomicBool::new(true),
        stopped: AtomicBool::new(false),
        arbiter,
        requests: tokio::sync::Mutex::new(ServerRequests::default()),
        decided: Mutex::new(HashSet::new()),
        bridge_confirmed: AtomicBool::new(false),
        seen: Mutex::new(HashSet::new()),
        declined_items: Mutex::new(HashSet::new()),
        accepted_items: Mutex::new(HashSet::new()),
        stop: Mutex::new(None),
    });

    tokio::spawn(read_stdout(stdout, shared.clone()));
    {
        let shared = shared.clone();
        tokio::spawn(async move {
            // Diagnostics about the runtime, never protocol: stdout is the protocol.
            let mut lines = BufReader::new(stderr).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                if line.trim().is_empty() {
                    continue;
                }
                {
                    let mut kept = shared.stderr_lines.lock();
                    kept.push(line.clone());
                    let excess = kept.len().saturating_sub(MAX_DIAGNOSTICS);
                    kept.drain(..excess);
                }
                shared.note(Severity::Warning, line);
            }
        });
    }

    let (stop_tx, stop_rx) = oneshot::channel::<()>();
    let (reaped_tx, reaped_rx) = tokio::sync::watch::channel(None);
    {
        let shared = shared.clone();
        tokio::spawn(async move {
            let finished = tokio::select! {
                status = child.wait() => Some(status),
                _ = stop_rx => None,
            };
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
            let _ = reaped_tx.send(Some(status.as_ref().map(|_| ()).map_err(|e| e.to_string())));
            if shared.stopped.load(Ordering::SeqCst) {
                return;
            }
            // Gone without being asked to. A turn in flight did not finish; say why in
            // Codex's own words where it left any.
            let said = shared.stderr_lines.lock().clone();
            let reason =
                crate::runtime::reason_from_stderr(&said).unwrap_or_else(|| match status {
                    Ok(s) => format!("codex app-server exited ({s})"),
                    Err(e) => format!("codex app-server could not be reaped: {e}"),
                });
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

    *shared.stop.lock() = Some(stop_tx);
    let session = AppServerSession {
        shared: shared.clone(),
        reaped: reaped_rx,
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
        let _ = session.shutdown_and_wait().await;
        let said = shared.stderr_lines.lock().clone();
        let why = crate::runtime::reason_from_stderr(&said).unwrap_or_else(|| e.to_string());
        return Ok(Opened::Unavailable(why));
    }
    shared.notify("initialized", json!({})).await?;

    // --- thread: from here a failure is the launch's -------------------------------
    let mut params = json!({
        "cwd": config.cwd,
        "approvalPolicy": "on-request",
        "approvalsReviewer": "user",
        "sandbox": sandbox.wire(),
        "serviceName": "tervin",
    });
    if let Some(model) = config.model.as_deref().filter(|m| !m.trim().is_empty()) {
        params["model"] = json!(model);
    }
    if let Some(effort) = config.effort.as_deref().filter(|e| !e.trim().is_empty()) {
        params["config"] = json!({ "model_reasoning_effort": effort });
    }
    // A resume carries the same policy, so a resumed Thread is gated as a new one is.
    let method = match resume {
        Some(thread_id) => {
            params["threadId"] = json!(thread_id);
            if let Some(object) = params.as_object_mut() {
                // `serviceName` is `thread/start`'s alone.
                object.remove("serviceName");
            }
            "thread/resume"
        }
        None => "thread/start",
    };
    let started = match shared.request(method, params, REQUEST_TIMEOUT).await {
        Ok(started) => started,
        Err(e) => {
            let _ = session.shutdown_and_wait().await;
            return Err(e);
        }
    };
    let Some(thread_id) = started
        .pointer("/thread/id")
        .and_then(Value::as_str)
        .map(String::from)
    else {
        let _ = session.shutdown_and_wait().await;
        return Err(RuntimeError::Protocol(
            "codex app-server started a thread and did not name it".into(),
        ));
    };
    *shared.codex_thread.lock() = Some(thread_id.clone());
    let events = shared.normalizer.lock().app_server_thread(&thread_id);
    shared.emit(events);

    if let Some(prompt) = config.prompt.clone().filter(|p| !p.trim().is_empty()) {
        if let Err(e) = async {
            session.claim_turn()?;
            session.start_turn(prompt).await
        }
        .await
        {
            let _ = session.shutdown_and_wait().await;
            return Err(e);
        }
    }

    Ok(Opened::Session(LaunchedSession {
        session: Box::new(session),
        events: events_rx,
    }))
}

/// Read the protocol until the pipe closes.
async fn read_stdout(stdout: tokio::process::ChildStdout, shared: Arc<Shared>) {
    let mut lines = BufReader::new(stdout).lines();
    while let Ok(Some(line)) = lines.next_line().await {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Ok(value) = serde_json::from_str::<Value>(trimmed) else {
            let events = shared
                .normalizer
                .lock()
                .app_server_notification("not json", &json!({ "line": trimmed }));
            shared.emit(events);
            continue;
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
                continue;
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
                    }
                    "turn/completed" | "thread/closed" => *shared.active_turn.lock() = None,
                    // Codex saying a request Tervin decided was resolved is the proof the
                    // gate is real for this session; one Tervin declined unread is not.
                    "serverRequest/resolved" => {
                        let ours = params.get("threadId").and_then(Value::as_str)
                            == shared.codex_thread.lock().as_deref();
                        let id = params.get("requestId").map(|v| v.to_string());
                        if ours && id.is_some_and(|id| shared.decided.lock().contains(&id)) {
                            shared.bridge_confirmed.store(true, Ordering::SeqCst);
                        }
                    }
                    _ => {}
                }
                let mut events = shared
                    .normalizer
                    .lock()
                    .app_server_notification(&method, &params);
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
                let id = raw_id.unwrap_or(Value::Null);
                if method == "item/commandExecution/requestApproval"
                    || method == "item/fileChange/requestApproval"
                {
                    // Off the reader: a person may take as long as they need, and the
                    // reader has interrupt replies and notices to keep serving meanwhile.
                    let shared = shared.clone();
                    tokio::spawn(async move { approval(shared, id, method, params).await });
                } else {
                    answer_server_request(&shared, &id, &method, &params).await;
                }
            }
            None => {}
        }
    }
    shared.running.store(false, Ordering::SeqCst);
    shared.pending.lock().clear();
}

fn numeric_id(id: &Value) -> Option<u64> {
    id.as_u64()
        .or_else(|| id.as_str().and_then(|s| s.parse().ok()))
}

/// Answer one request from Codex, exactly once.
async fn answer_server_request(shared: &Shared, id: &Value, method: &str, params: &Value) {
    match method {
        // Granting nothing is the answer that widens nothing.
        "item/permissions/requestApproval" => {
            shared
                .reply(id, json!({ "permissions": {}, "scope": "turn" }))
                .await;
        }
        "mcpServer/elicitation/request" => {
            shared.reply(id, json!({ "action": "decline" })).await;
        }
        _ => {
            let events = shared
                .normalizer
                .lock()
                .app_server_notification(method, params);
            shared.emit(events);
            let message = if method == "item/tool/requestUserInput" {
                "Tervin has no form for this question yet."
            } else {
                "Unsupported server request."
            };
            shared.reply_error(id, ERR_NO_METHOD, message).await;
        }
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

/// One approval request, from admission to its single answer.
async fn approval(shared: Arc<Shared>, id: Value, method: String, params: Value) {
    if !shared.admit(&id).await {
        return;
    }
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
                json!({ "decision": "decline" }),
                false,
                item.as_deref().map(|i| (i, false)),
            )
            .await
        {
            Settled::Delivered => emit_decided(&shared, &action, false, &reason),
            Settled::Failed => shared.delivery_failed(&action).await,
            Settled::NotOpen => {}
        }
        return;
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
    let events = {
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
    shared.emit(events);

    let input = json!({ "command": command, "cwd": cwd, "reason": reason });
    let Some(arbiter) = shared.arbiter.clone() else {
        return;
    };
    let thread = shared.tervin_thread.clone();
    let decision = arbiter
        .decide(ArbiterRequest {
            thread_id: &thread,
            runtime_id: "codex",
            tool_name: "shell",
            input: &input,
            cwd: &cwd,
            // Codex holds the request open until it is answered, so a person may read
            // whatever they need first.
            wait: None,
            // Tervin's answer is Codex's decision here, so nothing answers on a person's
            // behalf, and nothing standing is made from it.
            answering: tervin_core::Answering::HumanOnce,
        })
        .await;
    let (answer, allowed, said) = match decision {
        ArbiterDecision::Allow => ("accept", Some(true), String::new()),
        ArbiterDecision::Deny { reason } => ("decline", Some(false), reason),
        ArbiterDecision::Unanswered { .. } => ("cancel", None, String::new()),
    };
    let marked = item.as_deref().zip(allowed);
    match shared
        .settle(
            &id,
            json!({ "decision": answer }),
            allowed.is_some(),
            marked,
        )
        .await
    {
        Settled::Delivered => {
            if let Some(allowed) = allowed {
                emit_decided(&shared, &action, allowed, &said);
            }
        }
        Settled::Failed => shared.delivery_failed(&action).await,
        Settled::NotOpen => {}
    }
}

fn emit_decided(shared: &Shared, action: &str, allowed: bool, reason: &str) {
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
                    reason: Some(reason.to_string()).filter(|r| !r.is_empty()),
                },
            )
        }]
    };
    shared.emit(events);
}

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
}

impl AppServerSession {
    /// Claim the one turn this session runs, or say a turn is already running.
    ///
    /// Checked and claimed under one lock: two callers (the composer and a handoff send) that
    /// both checked first and claimed later could both start a turn, and the second one's
    /// refusal would arrive from the peer after its write, as "possibly sent". Claimed with no
    /// id, which `start_turn` replaces once `turn/start` answers.
    fn claim_turn(&self) -> Result<()> {
        let mut turn = self.shared.active_turn.lock();
        if turn.is_some() {
            return Err(RuntimeError::not_sent(RuntimeError::Unsupported {
                runtime: "codex".into(),
                feature: "a second prompt while a turn runs: steering is not wired yet".into(),
            }));
        }
        *turn = Some(String::new());
        Ok(())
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
    async fn start_turn(&self, text: String) -> Result<Sent> {
        let mut claim = ClaimGuard {
            turn: &self.shared.active_turn,
            armed: true,
        };
        let Some(thread_id) = self.shared.codex_thread.lock().clone() else {
            return Err(RuntimeError::not_sent(RuntimeError::SessionEnded));
        };
        // The one `user.prompted` for this prompt, before its write so no reply precedes it.
        // Codex's own `userMessage` echo is dropped by the normaliser, so this is the only one.
        let prompted = self.shared.normalizer.lock().event(
            text.lines()
                .next()
                .unwrap_or("")
                .chars()
                .take(120)
                .collect::<String>(),
            EventPayload::UserPrompted { text: text.clone() },
        );
        let prompt_event = prompted.id.clone();
        self.shared.emit(vec![prompted]);
        // Already in flight, with no id yet (`claim_turn`): Codex may finish the whole turn
        // before its answer to `turn/start` is read, and a turn marked running from that late
        // answer would then never end, refusing every prompt after it.
        let answer = match self
            .shared
            .request(
                "turn/start",
                json!({ "threadId": thread_id, "input": [{ "type": "text", "text": text }] }),
                REQUEST_TIMEOUT,
            )
            .await
        {
            Ok(answer) => answer,
            // The prompt event is out, and the request may have been written.
            Err(e) => return Err(RuntimeError::possibly_sent(e)),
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
    gate_capabilities(false, false)
}

/// What Codex can do, said before any Thread runs: the app-server's, since that is the
/// path a launch takes, with the fallback named, because a `codex` that does not run as an
/// app-server lands on `exec`, which nothing can gate.
pub fn runtime_capabilities(arbiter: bool) -> Capabilities {
    let mut caps = gate_capabilities(arbiter, false);
    if arbiter {
        caps.native_permission_bridge = CapabilityLevel::partial(format!(
            "{COMMAND_GATE} Unproven until a session has Codex confirm a request you answered. \
             A codex that does not run as an app-server falls back to `codex exec`, which Tervin \
             can observe and cannot gate, and the session says so."
        ));
    }
    caps
}

fn gate_capabilities(arbiter: bool, confirmed: bool) -> Capabilities {
    let mut caps = codex_capabilities();
    caps.native_permission_bridge = match (arbiter, confirmed) {
        (false, _) => CapabilityLevel::Unsupported {
            reason: NO_GATE.to_string(),
        },
        (true, false) => CapabilityLevel::partial(format!(
            "{COMMAND_GATE} Unproven for this session until Codex confirms a request you answered."
        )),
        (true, true) => CapabilityLevel::Supported,
    };
    caps.multi_turn = CapabilityLevel::Supported;
    caps.concurrent_turns = CapabilityLevel::Unsupported {
        reason: "A second prompt while a turn runs is refused: steering a running Codex turn is not wired yet. Wait for the turn to finish, or start another Thread.".to_string(),
    };
    caps.interrupt = CapabilityLevel::partial(
        "Tervin asks Codex to interrupt the turn with `turn/interrupt`. Unproven until an interrupt is observed ending a turn.",
    );
    caps
}

#[async_trait]
impl AgentSession for AppServerSession {
    async fn send_input(&self, content: String, attachments: Vec<Attachment>) -> Result<Sent> {
        if self.shared.stopped.load(Ordering::SeqCst) || !self.shared.running.load(Ordering::SeqCst)
        {
            return Err(RuntimeError::not_sent(RuntimeError::SessionEnded));
        }
        if !attachments.is_empty() {
            return Err(RuntimeError::not_sent(RuntimeError::Unsupported {
                runtime: "codex".into(),
                feature: "attachments over the app-server: Tervin does not send them yet".into(),
            }));
        }
        self.claim_turn()?;
        self.start_turn(content).await
    }

    async fn interrupt(&self) -> Result<()> {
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
        if !self.shared.cancel_open().await {
            self.shared
                .delivery_failed("cancelling an open question")
                .await;
            return Err(RuntimeError::SessionEnded);
        }
        if let (Some(thread_id), Some(turn_id)) = (thread, turn) {
            self.shared
                .request(
                    "turn/interrupt",
                    json!({ "threadId": thread_id, "turnId": turn_id }),
                    REQUEST_TIMEOUT,
                )
                .await?;
        }
        Ok(())
    }

    async fn set_permission_mode(&self, _mode: &str) -> Result<()> {
        Err(RuntimeError::Unsupported {
            runtime: "codex".into(),
            feature: "changing the sandbox mid-session: it is fixed when the thread starts".into(),
        })
    }

    fn session_metadata(&self) -> SessionMetadata {
        SessionMetadata {
            resume_id: self.shared.codex_thread.lock().clone(),
            model: None,
            permission_mode: Some(self.shared.sandbox.wire().to_string()),
            runtime_version: None,
            tools: Vec::new(),
            mcp_servers: Vec::new(),
            slash_commands: Vec::new(),
            hook_runs: Vec::new(),
            modes: Vec::new(),
            instruction_sources: Vec::new(),
            cwd: Some(self.shared.cwd.clone()),
            protocol: None,
        }
    }

    fn permissions(&self) -> PermissionState {
        let gated = self.shared.arbiter.is_some();
        PermissionState {
            mode: self.shared.sandbox.wire().to_string(),
            tervin_can_intercept: gated,
            explanation: if gated { COMMAND_GATE } else { NO_GATE }.to_string(),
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
        )
    }

    fn is_running(&self) -> bool {
        self.shared.running.load(Ordering::SeqCst)
    }

    fn turn_active(&self) -> bool {
        self.shared.active_turn.lock().is_some()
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
    fn every_absent_app_server_capability_explains_itself() {
        let caps = app_server_capabilities();
        for (name, level) in [
            ("native_permission_bridge", &caps.native_permission_bridge),
            ("concurrent_turns", &caps.concurrent_turns),
            ("interrupt", &caps.interrupt),
            ("hooks", &caps.hooks),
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
