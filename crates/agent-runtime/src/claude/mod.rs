//! The Claude Code adapter — a Tier 1, structured integration.
//!
//! Claude Code is driven over its `stream-json` protocol on stdin and stdout,
//! which gives Tervin a persistent, multi-turn session rather than a series of
//! one-shot invocations. Two channels are multiplexed on that stream:
//!
//! - **Messages** (`system`, `assistant`, `user`, `result`) describe the work, and
//!   are normalised by [`normalize::Normalizer`].
//! - **Control requests** carry out-of-band operations — the `initialize`
//!   handshake, `interrupt`, and `set_permission_mode` — correlated by request id.
//!
//! ## On the permission bridge
//!
//! Tervin has two independent routes to a real gate here, and neither is assumed to
//! work — both are *probed*:
//!
//! 1. **A `PreToolUse` hook** ([`hooks`]), installed with `--settings`. This is the
//!    dependable one: the runtime runs Tervin before each tool call and honours a
//!    refusal. Verified against the real CLI.
//! 2. **`canUseTool`**, declared during `initialize` and asked for with
//!    `--permission-prompt-tool stdio`. Whether the runtime calls back is a property of
//!    the installed version. It carries only the calls the runtime wants approved.
//!
//! [`ClaudeSession::permissions`] reports `tervin_can_intercept` as false until one
//! of them has genuinely fired. Configuration is not evidence: `claude --help` warns
//! that settings files failing validation are *silently ignored* in print mode, so a
//! gate that was installed but never consulted is indistinguishable from none, and
//! Tervin says so rather than claiming one.
//!
//! Until a gate is confirmed, Tervin classifies every proposed command, shows the
//! risk, and can interrupt — but it does not claim to have prevented anything.
//! Presenting an observation as a gate would be worse than showing no gate at all.

mod fork;
mod held;
pub mod hooks;
pub mod normalize;
pub mod transcript;

use crate::runtime::{
    AgentRuntime, AgentSession, ArbiterDecision, ArbiterRequest, Attachment, Delivery, Discovery,
    HostHooks, LaunchConfig, LaunchedSession, PermissionArbiter, PermissionState, Result,
    RuntimeDiagnostic, RuntimeError, Sent, SessionMetadata,
};
use async_trait::async_trait;
use held::Held;
use normalize::{Asks, Normalizer};
use parking_lot::Mutex;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tervin_core::{AgentIdentity, Capabilities, CapabilityLevel, TervinEvent, ThreadState, Tier};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::ChildStdin;
use tokio::sync::{mpsc, oneshot};

/// What this adapter calls itself, everywhere it is asked.
///
/// Named once rather than written out at each use because it reaches the user: it is
/// the actor on an approval sheet and the agent column in an audit row, and a second
/// copy that drifted would attribute a decision to a runtime that is not running.
pub const RUNTIME_ID: &str = "claude-code";

/// The kind of action a Claude Code tool name is, for a Role's tool set (spec 012 T018).
///
/// Only the names whose effect is fixed: `TodoWrite`, `ExitPlanMode` and any other name are
/// `None`, which a Role narrower than all six refuses rather than guesses at (plan.md D3).
pub fn tool_kind(name: &str) -> Option<tervin_core::ToolKind> {
    use tervin_core::ToolKind::*;
    if name.starts_with("mcp__") {
        return Some(Mcp);
    }
    CLAUDE_TOOLS
        .iter()
        .find(|(_, names)| names.contains(&name))
        .map(|(kind, _)| *kind)
}

/// Claude Code's built-in tool names of each kind. `mcp` has none: its calls are `mcp__…`.
const CLAUDE_TOOLS: &[(tervin_core::ToolKind, &[&str])] = &[
    (
        tervin_core::ToolKind::Read,
        &["Read", "Glob", "Grep", "LS", "NotebookRead"],
    ),
    (
        tervin_core::ToolKind::Edit,
        &["Edit", "Write", "MultiEdit", "NotebookEdit"],
    ),
    (
        tervin_core::ToolKind::Shell,
        &["Bash", "BashOutput", "KillShell", "PowerShell"],
    ),
    (tervin_core::ToolKind::Web, &["WebFetch", "WebSearch"]),
    (tervin_core::ToolKind::Subagent, &["Task", "Agent"]),
];

/// Claude Code's built-in tool names of `kind`.
pub fn tool_names(kind: tervin_core::ToolKind) -> &'static [&'static str] {
    CLAUDE_TOOLS
        .iter()
        .find(|(k, _)| *k == kind)
        .map_or(&[], |(_, names)| names)
}

/// The names a launch that only reads passes as `disallowed_tools`: a Grill, and a check of a
/// Task's checkout. An MCP server's tools are not among them; those go to the hook.
pub fn read_only_disallowed() -> Vec<String> {
    use tervin_core::ToolKind::{Edit, Shell, Subagent};
    [Edit, Shell, Subagent]
        .into_iter()
        .flat_map(tool_names)
        .map(|name| (*name).to_string())
        .collect()
}

/// The built-in names of every kind `tools` lacks, which a launch passes as
/// `--disallowed-tools` (T017). `mcp` is left to the hook: `--help` names no wildcard.
fn lacked_names(tools: &std::collections::BTreeSet<tervin_core::ToolKind>) -> Vec<String> {
    CLAUDE_TOOLS
        .iter()
        .filter(|(kind, _)| !tools.contains(kind))
        .flat_map(|(_, names)| names.iter().map(|name| name.to_string()))
        .collect()
}

/// Upper bound on a single protocol line.
///
/// A malformed or hostile stream must not be able to grow the read buffer without
/// limit. Real lines are bounded by the runtime's own tool-output limits, which
/// sit far below this.
const MAX_LINE_BYTES: usize = 32 * 1024 * 1024;

/// How long to wait for a control response before giving up on it.
const CONTROL_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(10);

/// Match ACP's grace period: EOF gives the child time to exit before a forced stop.
const SHUTDOWN_GRACE: std::time::Duration = std::time::Duration::from_secs(3);

/// Permission modes Tervin offers.
///
/// `bypassPermissions` is deliberately absent: Tervin will not present a
/// one-click way to disable every check, because doing so cannot be reconciled
/// with telling the user their actions are reviewable.
pub const PERMISSION_MODES: [&str; 4] = ["plan", "auto", "acceptEdits", "manual"];

/// The offered modes, described for the UI.
///
/// Each description says who decides, because that is the only thing a user needs
/// from a mode name and the only thing a wrong guess makes dangerous.
pub fn permission_modes() -> Vec<crate::runtime::SessionMode> {
    use crate::runtime::SessionMode;
    vec![
        SessionMode::new("plan", "Plan").described("Proposes a plan and writes nothing."),
        SessionMode::new("auto", "Auto")
            .described("The runtime decides, using its own permission rules."),
        SessionMode::new("acceptEdits", "Accept edits")
            .described("File edits go through without asking; commands still do."),
        SessionMode::new("manual", "Manual").described("Asks before each action."),
    ]
}

/// The models offered, as aliases rather than pinned identifiers.
///
/// `claude --help` documents these as "an alias for the latest model", so the CLI
/// resolves each to whatever is current. Pinning `claude-opus-4-1-20250805` here
/// would mean shipping a list that silently rots: every new model would need a
/// Tervin release, and worse, a stale entry names a model that still exists and so
/// fails by quietly running the wrong one rather than by erroring.
///
/// The resolved name is reported back by the session and shown alongside, because
/// the alias is not what runs and the difference is what costs money.
pub fn model_choices() -> Vec<crate::runtime::LaunchChoice> {
    use crate::runtime::LaunchChoice;
    vec![
        LaunchChoice::new("", "Profile default")
            .with_note("Whatever the profile or the CLI's own configuration selects."),
        LaunchChoice::new("opus", "Opus").with_note("Most capable, and the most expensive."),
        LaunchChoice::new("sonnet", "Sonnet").with_note("The general-purpose balance."),
        LaunchChoice::new("fable", "Fable"),
        LaunchChoice::new("haiku", "Haiku").with_note("Fastest and cheapest."),
    ]
}

/// The reasoning-effort levels the CLI accepts.
///
/// Unlike the models, this list has to be exact. An unrecognised `--effort` value
/// is a *warning*, not an error: the CLI prints one line, falls back to the default
/// and runs anyway. A typo would therefore produce a session that looks like it is
/// running at the requested effort and is not, which is precisely the class of
/// silent mismatch Tervin exists to make visible. These five are the values the
/// shipped binary names when it rejects one.
pub fn effort_choices() -> Vec<crate::runtime::LaunchChoice> {
    use crate::runtime::LaunchChoice;
    vec![
        LaunchChoice::new("", "Default effort"),
        LaunchChoice::new("low", "Low").with_note("Least thinking, least cost."),
        LaunchChoice::new("medium", "Medium"),
        LaunchChoice::new("high", "High"),
        LaunchChoice::new("xhigh", "Extra high"),
        LaunchChoice::new("max", "Max").with_note("Most thinking, and the slowest."),
    ]
}

/// What a Claude session inside a container says about its gate until the runtime
/// asks over stdio.
///
/// The hook is three host paths: a settings file, a socket and Tervin's own
/// executable. None of them exists inside a Linux image, so a containerised launch
/// carries no hook and nothing gates a tool call unless a `can_use_tool` arrives.
/// The advice names ACP alone because that is the one gate observed crossing a
/// container, in `tests/isolation_gate.rs`.
pub const CONTAINER_GATE_NOTE: &str =
    "Tervin's hook runs on the host and does not reach inside the container, and no \
     permission request has arrived over stdio; actions are observed, not gated. Use an \
     ACP profile for a gated container run.";

/// Normalize, hand on the raws and publish the events in one hold of the normalizer's lock.
///
/// The stream reader and the hook observer share the normalizer and its one raw sink. A
/// producer that let go between normalizing and draining had its raw taken by the other,
/// and its event could reach the consumer before that raw did, which persists the event
/// with no body (code review round 1, finding 1). Both channels are unbounded, so nothing
/// held here waits on the consumer.
fn publish(
    normalizer: &Mutex<Normalizer>,
    out: &Out,
    step: impl FnOnce(&mut Normalizer) -> Vec<TervinEvent>,
) {
    let mut n = normalizer.lock();
    let events = step(&mut n);
    let raws = std::mem::take(&mut n.raw_sink);
    if let Some((to, raws_to)) = &*out.0.lock() {
        // Raw first, so nothing reads an event whose payload has not been handed on.
        for raw in raws {
            let _ = raws_to.send(raw);
        }
        for event in events {
            let _ = to.send(event);
        }
    }
}

/// Events, and the raw bodies of those that have one.
type Outs = (
    mpsc::UnboundedSender<TervinEvent>,
    mpsc::UnboundedSender<(String, String)>,
);

/// Where a session's events and raws go. Taken away when its agent is handed over, so that whoever
/// reads them sees the end, whatever still holds a copy of this.
#[derive(Clone)]
struct Out(Arc<Mutex<Option<Outs>>>);

impl Out {
    fn new(to: Outs) -> Self {
        Self(Arc::new(Mutex::new(Some(to))))
    }

    fn event(&self, event: TervinEvent) {
        if let Some((events, _)) = &*self.0.lock() {
            let _ = events.send(event);
        }
    }

    fn close(&self) {
        self.0.lock().take();
    }
}

/// Where Claude's stdin is: a pipe of this process's own, or its holder's (#911).
enum Input {
    Pipe(ChildStdin),
    Held(Arc<crate::hold::Link>),
}

impl Input {
    /// Returns once `line` is in the agent's pipe.
    async fn write(&mut self, line: String) -> std::io::Result<()> {
        match self {
            Self::Pipe(pipe) => {
                pipe.write_all(line.as_bytes()).await?;
                pipe.flush().await
            }
            Self::Held(link) => link.write(line).await.map_err(std::io::Error::other),
        }
    }
}

type Stdin = Arc<tokio::sync::Mutex<Option<Input>>>;

/// What hands an observed event of the hook's to the timeline.
fn observing(calls: &Calls) -> hooks::EventObserver {
    let calls = calls.clone();
    Box::new(move |payload| calls.publish(|n| n.hook_event(payload)))
}

/// How long an answer may take before the call is said to be waiting. Tervin Rules answer
/// most calls by themselves in a few milliseconds, and a state for each would be a flicker.
const HELD_AFTER: std::time::Duration = std::time::Duration::from_millis(250);

/// How long Claude Code has, once its hook let a call go on, to ask about it over
/// `can_use_tool` before Tervin says it started. Nothing in the protocol says a call has begun.
/// In the recording that question follows the hook at once: all of a refused call, from its
/// line to its result, took a third of a second (`tool-deferred.jsonl`).
///
/// shortcut: a question that comes later finds the call already said to have started. Say it
/// from the runtime's own word once the protocol has one.
const START_GRACE: std::time::Duration = std::time::Duration::from_secs(1);

/// What the hook and the permission prompt tell the timeline about one call (#945).
#[derive(Clone)]
struct Calls {
    normalizer: Arc<Mutex<Normalizer>>,
    out: Out,
}

impl Calls {
    fn publish(&self, step: impl FnOnce(&mut Normalizer) -> Vec<TervinEvent>) {
        publish(&self.normalizer, &self.out, step);
    }

    /// `decision`, with `call` said to be waiting for as long as it is not there.
    async fn waiting<T>(&self, call: &str, decision: impl std::future::Future<Output = T>) -> T {
        /// Dropped with the question, which a runtime that stops asking ends too.
        struct Waiting<'a>(&'a Calls, &'a str);
        impl Drop for Waiting<'_> {
            fn drop(&mut self) {
                self.0.publish(|n| n.let_go(self.1));
            }
        }
        self.publish(|n| n.asked(call));
        let _waiting = Waiting(self, call);
        tokio::pin!(decision);
        tokio::select! {
            biased;
            decision = &mut decision => return decision,
            () = tokio::time::sleep(HELD_AFTER) => {}
        }
        self.publish(|n| n.held(call));
        decision.await
    }

    /// Say `call` started, unless something asks about it again within [`START_GRACE`].
    fn start_soon(&self, call: &str) {
        let yes = self.normalizer.lock().allowed(call);
        let (calls, call) = (self.clone(), call.to_string());
        tokio::spawn(async move {
            tokio::time::sleep(START_GRACE).await;
            calls.publish(|n| n.start(&call, yes));
        });
    }
}

/// One request of the runtime's that nobody has answered.
struct Ask {
    /// Which of the session's requests it is, for the order they are asked in again.
    nth: usize,
    task: tokio::task::AbortHandle,
    /// The request as it came, where it may be left to the next Tervin to ask.
    line: Option<Value>,
}

/// Shared state between the session handle and its reader task.
struct Shared {
    /// Shared with the hook gate's observer, because the hook and the stream describe the
    /// same subagents and one state machine decides what has been said about each.
    normalizer: Arc<Mutex<Normalizer>>,
    metadata: Mutex<SessionMetadata>,
    diagnostics: Mutex<Vec<RuntimeDiagnostic>>,
    /// Set once an inbound `can_use_tool` request is genuinely observed.
    bridge_confirmed: AtomicBool,
    permission_mode: Mutex<String>,
    running: AtomicBool,
    /// Set as the process's end is announced: what a helper writes to its output after that is
    /// read, so the helper is not stopped by a closed pipe, and ends nothing a second time.
    over: AtomicBool,
    /// Pending control requests, keyed by request id.
    control_waiters: Mutex<HashMap<String, oneshot::Sender<Value>>>,
    /// The runtime's own requests Tervin has yet to answer, by request id. `None` once the
    /// session is over, so no question starts after it.
    asks: Mutex<Option<HashMap<String, Ask>>>,
    /// How many of those there have been.
    asked: std::sync::atomic::AtomicUsize,
    /// Whether the child is a docker client with the agent behind it, which is a
    /// session the hook was never installed for. See [`CONTAINER_GATE_NOTE`].
    contained: bool,
    /// The `PreToolUse` gate for this session, if one could be installed.
    ///
    /// Owned here so it lives exactly as long as the session: dropping it removes
    /// the socket, and a socket that outlived its Thread would keep answering
    /// permission questions for work that no longer exists.
    ///
    /// Set at the launch, and for a session taken back only once what it printed meanwhile is
    /// read: its questions are answered as they are and not as they were.
    gate: std::sync::OnceLock<hooks::HookGate>,
    /// Events, and the raw payloads drained alongside them for the store to persist.
    out: Out,
    /// What this session has only while its agent can outlive this process.
    held: Option<Held>,
    /// What a copy is checked against, until its first turn has ended (#1017).
    fork: Mutex<Option<fork::ForkWatch>>,
    /// The runtime's own, so one copy watched is what the next one's question says.
    fork_seen: Arc<AtomicBool>,
    /// Kills the process now: a copy that turned out to be the original.
    halt: tokio::sync::Notify,
    /// From the press of Shorten to the end of the turn it became. Written under the normalizer's
    /// lock, as a prompt is put on the timeline, so neither goes out beside the other.
    compacting: AtomicBool,
    stderr_read: tokio::sync::Notify,
    /// What this launch was asked to leave out, until Claude Code says what it loaded.
    leave_out: Mutex<Option<crate::LeaveOut>>,
    /// The server Tervin offers this session by name, which is never left out.
    offered: Option<String>,
    /// Tervin's settings file names MCP servers, so Claude Code calls Tervin enterprise policy.
    names_servers: bool,
}

impl Shared {
    fn new(calls: Calls, fork_seen: Arc<AtomicBool>) -> Self {
        Self {
            normalizer: calls.normalizer,
            metadata: Mutex::default(),
            diagnostics: Mutex::default(),
            bridge_confirmed: false.into(),
            permission_mode: Mutex::default(),
            running: true.into(),
            over: false.into(),
            control_waiters: Mutex::default(),
            asks: Mutex::new(Some(HashMap::new())),
            asked: 0.into(),
            contained: false,
            gate: Default::default(),
            out: calls.out,
            held: None,
            fork: Mutex::default(),
            fork_seen,
            halt: tokio::sync::Notify::new(),
            compacting: false.into(),
            stderr_read: tokio::sync::Notify::new(),
            leave_out: Mutex::default(),
            offered: None,
            names_servers: false,
        }
    }

    fn note(&self, message: &str) {
        self.warn(tervin_core::events::Severity::Info, message.to_string());
    }

    fn warn(&self, severity: tervin_core::events::Severity, message: String) {
        self.diagnostics.lock().push(RuntimeDiagnostic {
            severity,
            message,
            at: tervin_core::now(),
        });
    }

    /// End a session that was to be a copy and is not one.
    fn no_copy(&self, why: &str) {
        self.stop_at_once(|n| n.no_copy(why));
    }

    /// End a session with no grace: it is doing what it was not to do.
    fn stop_at_once(&self, say: impl FnOnce(&mut Normalizer) -> Vec<TervinEvent>) {
        self.running.store(false, Ordering::SeqCst);
        self.end_asks();
        self.publish(|n| {
            self.over.store(true, Ordering::SeqCst);
            say(n)
        });
        self.halt.notify_one();
        if let Some(held) = &self.held {
            held.kill();
        }
    }

    /// Whether Claude Code has shown that it read the settings file Tervin's gate is in, looked at
    /// as it names its session and again as it does anything (#1070). One wrong value, or hooks
    /// turned off in the person's own settings, and it goes on with no gate and says nothing. A
    /// session that did is ended here.
    fn has_its_gate(&self, value: &Value) -> bool {
        let text = |at: &str| value.pointer(at).and_then(Value::as_str);
        let init = text("/type") == Some("system") && text("/subtype") == Some("init");
        let acts = text("/type") == Some("assistant")
            || (text("/type") == Some("control_request")
                && text("/request/subtype") == Some("can_use_tool"));
        if !(init || acts) || self.gate.get().is_none_or(hooks::HookGate::was_read) {
            return true;
        }
        self.stop_at_once(Normalizer::no_gate);
        false
    }

    /// Say what the project has off and Claude Code says it loaded all the same.
    fn check_left_out(&self, init: &Value) {
        let Some(leave) = self.leave_out.lock().take() else {
            return;
        };
        let named = |key: &str| -> Vec<&str> {
            let list = init.get(key).and_then(Value::as_array);
            (list.into_iter().flatten())
                .filter_map(|one| one.get("name").and_then(Value::as_str))
                .collect()
        };
        let plugins: Vec<&str> = (named("plugins").into_iter())
            .filter(|name| leave.names_plugin(name))
            .collect();
        if !plugins.is_empty() {
            self.warn(
                tervin_core::events::Severity::Warning,
                format!(
                    "This project has a plugin of this name off, and Claude Code says it loaded \
                     one: {}. It gives no marketplace, so it can be another plugin of that name.",
                    plugins.join(", ")
                ),
            );
        }
        let servers: Vec<&str> = (named("mcp_servers").into_iter())
            .filter(|name| leave.has_off(name, self.offered.as_deref()))
            .collect();
        if !servers.is_empty() {
            self.warn(
                tervin_core::events::Severity::Warning,
                format!(
                    "This project has an MCP server off that Claude Code loaded: {}.",
                    servers.join(", ")
                ),
            );
        }
    }

    /// Keep a line of the runtime's stderr, which is about the runtime and not the person's code.
    fn heard_on_stderr(&self, line: &str) {
        // The switches did that, and it is no fault.
        let ours = self.names_servers && line.contains("blocked by enterprise policy");
        if !line.trim().is_empty() && !ours {
            self.warn(tervin_core::events::Severity::Warning, line.into());
        }
    }

    /// Look at a line of a copy's stream; `false` where it shows the session is no copy, which has
    /// then been ended.
    async fn is_still_a_copy(&self, value: &Value) -> bool {
        let kind = value.get("type").and_then(Value::as_str);
        let init =
            kind == Some("system") && value.get("subtype").and_then(Value::as_str) == Some("init");
        if init {
            let session = value.get("session_id").and_then(Value::as_str);
            let answered = self
                .fork
                .lock()
                .as_mut()
                .map(|watch| watch.answered(session));
            if let Some(Err(why)) = answered {
                self.no_copy(why);
                return false;
            }
        }
        if kind != Some("result") {
            return true;
        }
        let Some(mut watch) = self.fork.lock().take() else {
            return true;
        };
        // A result with no `init` before it: what it says of its session is all there is.
        if !watch.is_named() {
            let session = value.get("session_id").and_then(Value::as_str);
            if let Err(why) = watch.answered(session) {
                self.no_copy(why);
                return false;
            }
        }
        let failed = value.get("is_error").and_then(Value::as_bool) != Some(false);
        let (watch, after) = match tokio::task::spawn_blocking(move || {
            let after = watch.after();
            (watch, after)
        })
        .await
        {
            Ok(looked) => looked,
            Err(_) => return true,
        };
        match after {
            // A turn that failed shows nothing of a copy that works: looked at again after the next.
            Ok(_) if failed => *self.fork.lock() = Some(watch),
            Err(why) => {
                self.no_copy(why);
                return false;
            }
            Ok(fork::Original::Unchanged) => {
                self.fork_seen.store(true, Ordering::SeqCst);
                self.note(
                    "This conversation is a copy: Claude Code answered in a session of its own, and \
                     the original's file is as it was.",
                );
            }
            Ok(fork::Original::WentOn) => self.note(
                "This conversation is in a session of its own. The original's file grew meanwhile, by \
                 something in another directory than this one, so Tervin does not say it is unchanged.",
            ),
            Ok(fork::Original::NotRead) => self.note(
                "This conversation is in a session of its own. Tervin could not read the original's \
                 file, so it does not say it is unchanged.",
            ),
        }
        true
    }

    fn calls(&self) -> Calls {
        Calls {
            normalizer: self.normalizer.clone(),
            out: self.out.clone(),
        }
    }

    /// Run one normalizer step and publish what it produced. See [`publish`].
    fn publish(&self, step: impl FnOnce(&mut Normalizer) -> Vec<TervinEvent>) {
        publish(&self.normalizer, &self.out, step);
    }

    /// Take request `id` to answer it: `false` if it was withdrawn or the session is over.
    fn claim_ask(&self, id: &str) -> bool {
        let mut asks = self.asks.lock();
        asks.as_mut().is_some_and(|asks| asks.remove(id).is_some())
    }

    /// End every question still open, and take no more. Not left to the end of stdout, which
    /// a helper the runtime started can hold open long after the runtime has gone (#201).
    fn end_asks(&self) {
        for (_, ask) in self.asks.lock().take().into_iter().flatten() {
            ask.task.abort();
        }
    }
}

/// The Claude Code runtime.
pub struct ClaudeCodeRuntime {
    binary: String,
    arbiter: Option<Arc<dyn PermissionArbiter>>,
    /// Tervin's own executable, used as the `PreToolUse` hook command.
    ///
    /// Held rather than resolved at launch so a test can point it elsewhere, and so
    /// a failure to determine it disables the gate loudly instead of silently
    /// registering a hook that cannot run.
    executable: Option<std::path::PathBuf>,
    /// The channel relay as the last discovery read it from `--help`: kept so the
    /// declaration and the discovery row give one answer between two discoveries.
    relay: Mutex<RelayReading>,
    /// What answers `TaskCompleted` for the Board Task a Thread works on.
    tasks: Option<Arc<dyn HostHooks>>,
    /// [`crate::runtime::FIRST_PROMPT`], except in a test.
    prompt_limit: std::time::Duration,
    /// Whether a session of this runtime was watched being a copy that left its original as it was.
    fork_seen: Arc<AtomicBool>,
}

/// The relay reading and how many discoveries have started, under one lock.
///
/// Of two overlapping discoveries only the one started last may store its reading, which is
/// the rule the app's `DiscoveryCache` keeps for the rows: an older `--help` that answers late
/// would otherwise leave this runtime's declaration disagreeing with the row the window draws.
struct RelayReading {
    started: u64,
    level: CapabilityLevel,
    /// Whether the Claude Code discovery found would let actions through when Tervin cannot
    /// answer, which no token limit can hold (#111).
    fails_open: bool,
}

impl RelayReading {
    fn unread() -> Mutex<Self> {
        Mutex::new(Self {
            started: 0,
            level: relay_from_help(None),
            fails_open: false,
        })
    }
}

impl Default for ClaudeCodeRuntime {
    fn default() -> Self {
        Self::new()
    }
}

/// The version in a `claude --version` answer: "2.1.220 (Claude Code)".
pub fn version_in(stdout: &[u8]) -> Option<String> {
    String::from_utf8_lossy(stdout)
        .split_whitespace()
        .next()
        .map(String::from)
}

/// How long the launch waits for `--version` before writing the gate without
/// `onFailure`. Well under a second is normal, so three covers a loaded machine; it
/// is paid on every launch by a binary that never answers, so it stays short, and the
/// session then says its gate fails open rather than leaving it unsaid.
const VERSION_PROBE: std::time::Duration = std::time::Duration::from_secs(3);

/// The version of the binary a launch is about to spawn, run the way the launch runs it:
/// the same name, the profile's own leading arguments (a `node cli.js` profile is Claude
/// only with its script), the same environment and the same directory.
///
/// shortcut: the binary is not pinned between this and the spawn, so replacing it in
/// between invalidates the answer; whoever can do that can already run anything as the
/// user. Upgrade by spawning from an opened file descriptor if that ever changes.
async fn launched_version(
    program: &str,
    extra_args: &[String],
    env: &[(String, String)],
    cwd: &str,
) -> Option<String> {
    let mut command = tokio::process::Command::new(program);
    crate::runtime::apply_env(&mut command, env);
    command
        .args(extra_args)
        .arg("--version")
        .current_dir(cwd)
        .stdin(Stdio::null())
        .kill_on_drop(true);
    match tokio::time::timeout(VERSION_PROBE, command.output()).await {
        Ok(Ok(o)) if o.status.success() => version_in(&o.stdout),
        _ => None,
    }
}

/// How long discovery waits for `claude --help`. 2.1.326 answered in 0.3 s on 2026-11-17;
/// three seconds covers a loaded machine, and a binary that never answers costs discovery no
/// more than that.
const HELP_PROBE: std::time::Duration = std::time::Duration::from_secs(3);

/// The most of `claude --help` that is read. 2.1.326 prints 22,193 bytes; 256 KiB is more than
/// eleven times that, and a binary that prints more is not answering `--help`.
const HELP_PROBE_BYTES: u64 = 256 * 1024;

/// Tervin's own absence, which is true of every session and of a `claude` whose help was not
/// read: it claims nothing about the binary.
const RELAY_NOT_PASSED: &str = "Tervin starts Claude Code without `--channels`, so its \
    permission prompts are not relayed to any channel. Answer them in this window.";

/// `program --help`, run once with no input and bounded in time and bytes. `None` when it did
/// not answer in full and successfully, which says nothing about what it lists.
async fn read_help(program: &str) -> Option<String> {
    use tokio::io::AsyncReadExt;
    let mut child = tokio::process::Command::new(program)
        .arg("--help")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .ok()?;
    let mut out = child.stdout.take()?.take(HELP_PROBE_BYTES + 1);
    let mut text = Vec::new();
    let answered = async {
        out.read_to_end(&mut text).await.ok()?;
        // Closed before the wait, so a binary still writing past the bound is not waited on.
        drop(out);
        child.wait().await.ok()
    };
    let status = tokio::time::timeout(HELP_PROBE, answered).await.ok()??;
    (status.success() && text.len() as u64 <= HELP_PROBE_BYTES)
        .then(|| String::from_utf8_lossy(&text).into_owned())
}

/// The relay as Tervin can state it: never usable while nothing passes `--channels` (spec 030
/// T043), with the reason saying whether that is the binary's absence or Tervin's.
fn relay_from_help(help: Option<&str>) -> CapabilityLevel {
    // A flag of its own, word for word: `--remote-control-session-name-prefix` is not
    // `--remote-control`, and `--channels-x` would not be `--channels`.
    let listed = |text: &str| {
        text.split(|c: char| c.is_whitespace() || c == ',' || c == '=')
            .any(|word| word == "--channels")
    };
    CapabilityLevel::unsupported(match help {
        None => RELAY_NOT_PASSED,
        Some(text) if listed(text) => {
            "This `claude` lists `--channels` in its `--help`, and Tervin starts it without \
             that flag: relaying its permission prompts to a channel is not built. Answer them \
             in this window."
        }
        Some(_) => {
            "This `claude` lists no `--channels` in its `--help`, so it has no channel relay \
             to offer. Answer its permission prompts in this window."
        }
    })
}

/// The program this adapter starts when a launch names none.
pub(crate) fn default_binary() -> String {
    std::env::var("TERVIN_CLAUDE_BINARY").unwrap_or_else(|_| "claude".to_string())
}

impl ClaudeCodeRuntime {
    pub fn new() -> Self {
        Self {
            binary: default_binary(),
            arbiter: None,
            executable: std::env::current_exe().ok(),
            relay: RelayReading::unread(),
            tasks: None,
            prompt_limit: crate::runtime::FIRST_PROMPT,
            fork_seen: Arc::default(),
        }
    }

    /// How long the agent has to read what it is sent, for a test that will not wait 90 s.
    pub fn with_prompt_limit(mut self, limit: std::time::Duration) -> Self {
        self.prompt_limit = limit;
        self
    }

    /// Wire in what refuses a task's completion while its Board Task's checks have not
    /// passed.
    pub fn with_host_hooks(mut self, tasks: Arc<dyn HostHooks>) -> Self {
        self.tasks = Some(tasks);
        self
    }

    /// Wire Tervin Rules in as the permission arbiter, used if and when the
    /// runtime asks.
    pub fn with_arbiter(mut self, arbiter: Arc<dyn PermissionArbiter>) -> Self {
        self.arbiter = Some(arbiter);
        self
    }

    /// Point the hook at a specific executable instead of this process.
    pub fn with_executable(mut self, executable: std::path::PathBuf) -> Self {
        self.executable = Some(executable);
        self
    }

    /// Capabilities as documented for this integration.
    ///
    /// `native_permission_bridge` starts as `Partial` rather than `Supported`
    /// because a gate is only real once it has fired: a settings file that failed
    /// validation is silently ignored, so being installed proves nothing.
    fn static_capabilities() -> Capabilities {
        Capabilities {
            tier: Tier::Structured,
            plan_mode: CapabilityLevel::partial(
                "Two routes, each with a condition. `ExitPlanMode` (the runtime \
                 proposing a plan itself) comes from a session in plan mode: start the \
                 Thread in it, because one started any other way proposes a plan only if \
                 the agent enters plan mode itself. Otherwise Tervin recognises a file the agent writes \
                 into its plans directory and shows that markdown as the plan, which \
                 means a plan written anywhere else is not one Tervin can see.",
            ),
            // Observed: `a_variable_exported_in_one_bash_call_is_absent_from_the_next`
            // (tests/fresh_shell.rs, live, Claude Code 2.1.325, 2026-11-16) resumes a real session.
            resume: CapabilityLevel::Supported,
            fork: fork::level(false),
            // From Claude Code's documentation (agent-sdk/slash-commands, read 2026-12-28), and the
            // `compact` in the `slash_commands` of `claude_stream_sample.jsonl`.
            compact: CapabilityLevel::partial(
                "Tervin sends Claude Code its own `/compact`. Claude Code 2.1.358 was seen to \
                 shorten one conversation for it. The timeline says so when Claude Code reports it, with the tokens it gives.",
            ),
            hold: if crate::hold::SUPPORTED {
                CapabilityLevel::partial(
                    "Claude Code goes on when Tervin closes if its profile says so, for a new \
                     Thread you start in the composer in a worktree of its own, on Claude Code \
                     2.1.295 or later, once it has asked Tervin about one tool call. With Tervin \
                     closed it waits at its next tool call, also at one your rules allow. One real \
                     Claude Code 2.1.358 was seen to do this for half a minute. Hours, and quitting \
                     the real window, were not tried.",
                )
            } else {
                CapabilityLevel::unsupported(crate::hold::ONLY_MACOS)
            },
            // Observed: `normalises_a_real_captured_session` (normalize.rs) on a stream captured
            // from Claude Code 2.1.220, and the Bash calls the live run above read back.
            tool_events: CapabilityLevel::Supported,
            // The normaliser's tests are hand-written payloads in the shape of a real 2.1.325
            // transcript (`transcript.rs`); no session Tervin started has been seen editing.
            file_edits: CapabilityLevel::partial(
                "Tervin reads Claude Code's Edit, Write, MultiEdit and NotebookEdit calls as file \
                 changes. No session Tervin started has been seen editing a file yet, so Git is \
                 the record of what changed.",
            ),
            native_permission_bridge: CapabilityLevel::partial(
                "Tervin installs a PreToolUse hook, so Tervin Rules can refuse an action \
                 before it runs, and only refuse: Tervin never approves on the runtime's \
                 behalf. The gate is confirmed per session. On Claude Code 2.1.295 or later \
                 a hook that cannot reach Tervin denies the call; on an older release it \
                 cannot block if Tervin becomes unreachable.",
            ),
            // Observed: `normalises_a_real_captured_session` reads the server list from Claude
            // Code 2.1.220's `init` line.
            mcp: CapabilityLevel::Supported,
            // Observed: `a_subagent_is_started_once_and_finished_once` (hooks.rs, live, 2.1.325,
            // 2026-11-16) records Tervin's own `SubagentStart` hook firing; it is also the
            // subagents observation, one start and one finish under one id.
            hooks: CapabilityLevel::Supported,
            subagents: CapabilityLevel::Supported,
            // Observed, not inferred, and the observation is the point: this runtime
            // reasons and reports *how much*, never what. A live `--effort max` run on
            // 2.1.241 with `--include-partial-messages` produced a `thinking` content
            // block, 31 `thinking_delta` events and a `signature_delta` — and every
            // delta carried `"thinking": ""` with nothing but a running
            // `estimated_tokens`. The assembled block was empty too. The adapter already
            // parses `thinking` blocks into `agent.message { is_reasoning }`, so if a
            // future version fills them in, the text arrives with no change here; what
            // must change then is this line, and only after somebody watches it happen.
            reasoning_text: CapabilityLevel::unsupported(
                "Claude Code reports how many reasoning tokens it produced and never what \
                 they said: the stream's thinking blocks arrive empty. The reasoning \
                 counter on the Thread is the whole of what this runtime discloses.",
            ),
            image_input: CapabilityLevel::partial(
                "Images can be attached to a prompt; the runtime decides what to do with them.",
            ),
            // Observed: `normalises_a_real_captured_session`, one turn's `total_cost_usd` from
            // Claude Code 2.1.220.
            cost_reporting: CapabilityLevel::Supported,
            // Observed: the 2026-11-16 live runs above launched Claude Code 2.1.325 with
            // `--model haiku`.
            model_selection: CapabilityLevel::Supported,
            remote_execution: CapabilityLevel::unsupported(
                "Runs as a local process. Remote work happens through the pane's own session.",
            ),
            // Observed: `a_subagent_is_started_once_and_finished_once` (live, 2026-11-16) opens a
            // session with no prompt and sends one into it over the open stdin.
            multi_turn: CapabilityLevel::Supported,
            // A session is one conversation on one stdin. `send_input` writes the
            // second prompt onto the same stream, so it joins the conversation
            // rather than running beside it; nothing here starts a second turn.
            concurrent_turns: CapabilityLevel::unsupported(
                "A session is one conversation: a prompt sent while the agent is working \
                 is written onto the same input stream, not run alongside it. Start a \
                 second Thread to work on two things at once.",
            ),
            // One observation, `a_mid_turn_prompt_to_claude_is_answered_and_when_is_recorded`,
            // and no receipt to read a second one from, so never more than partial.
            steer: CapabilityLevel::partial(
                "A prompt sent while Claude Code is working is written onto the same input \
                 stream. In the one run Tervin measured, on Claude Code 2.1.358, it was read in \
                 the running turn. Claude Code does not say when it reads a prompt, so Tervin \
                 cannot tell whether yours changes this turn or starts the next one. To be sure, \
                 interrupt the turn and then send the prompt.",
            ),
            channel_relay: relay_from_help(None),
            skills: crate::skills::capability(RUNTIME_ID),
            // Nothing has observed a real turn ending on the control request.
            interrupt: CapabilityLevel::partial(
                "Tervin sends Claude Code's interrupt control request. No real Claude Code turn \
                 has been seen ending on it, so the turn may run until Claude Code finishes it.",
            ),
        }
    }

    /// The executable for one launch: the profile's, or this adapter's default.
    fn binary_for(&self, config: &LaunchConfig) -> String {
        config
            .binary
            .clone()
            .filter(|b| !b.trim().is_empty())
            .unwrap_or_else(|| self.binary.clone())
    }

    /// Start the `PreToolUse` gate, if one can be started.
    ///
    /// Returns `None` when there is nothing to gate with — no arbiter wired, or no
    /// resolvable executable to run as the hook. Returning `None` rather than
    /// registering a hook that cannot answer matters: a hook that fails is a
    /// non-blocking error, so a broken gate is indistinguishable from no gate at
    /// all, and Tervin would be claiming one it does not have.
    async fn start_gate(
        &self,
        config: &LaunchConfig,
        calls: Calls,
        observe: hooks::EventObserver,
        fails_closed: bool,
        registered: &'static [&'static str],
        hold: Option<&crate::hold::Hold>,
    ) -> (Option<hooks::HookGate>, Vec<String>) {
        let mut notes = Vec::new();

        let Some(arbiter) = self.arbiter.clone() else {
            return (None, notes);
        };
        let Some(executable) = self.executable.clone() else {
            notes.push(
                "Tervin could not determine its own path, so nothing could check what the agent \
                 does."
                    .to_string(),
            );
            return (None, notes);
        };
        let handler = self.gate_handler(config, arbiter, calls, observe, fails_closed);
        let offered = config.offered_mcp.as_ref().map(|s| s.name.as_str());
        let (beside, unsaid) = (config.leave_out.as_ref())
            .map(|leave| leave.claude_settings(offered))
            .unwrap_or_default();
        notes.extend(
            config
                .leave_out
                .iter()
                .flat_map(|leave| leave.notes.clone()),
        );
        notes.extend(unsaid);
        let started = match hold {
            Some(hold) => {
                let held = held::held_by(hold);
                let dir = held::gate_dir(hold);
                let handler = Arc::new(handler.holding_on());
                let thread = &config.thread_id;
                let program = &hold.tervin;
                hooks::start_held_gate(dir, thread, program, &held, handler, registered, &beside)
                    .await
            }
            None => {
                hooks::start_gate_with(
                    &tervin_core::paths::socket_dir(),
                    &config.thread_id,
                    &executable,
                    Arc::new(handler),
                    (fails_closed, registered),
                    &beside,
                )
                .await
            }
        };

        match started {
            Ok(gate) => (Some(gate), notes),
            Err(e) => {
                notes.push(format!(
                    "Tervin Rules could not be installed as a gate for this session ({e})."
                ));
                (None, notes)
            }
        }
    }

    /// What answers this session's hook.
    fn gate_handler(
        &self,
        config: &LaunchConfig,
        arbiter: Arc<dyn PermissionArbiter>,
        calls: Calls,
        observe: hooks::EventObserver,
        fails_closed: bool,
    ) -> hooks::ArbiterHandler {
        // Every decision becomes a timeline event. A refusal that only shows in a
        // status line is not an audit trail — the point of the gate is that what was
        // stopped stays inspectable afterwards.
        let identity = AgentIdentity::new("claude-code", "Claude Code", Tier::Structured);
        let thread_id = config.thread_id.clone();
        let cwd = config.cwd.clone();
        let project = std::path::Path::new(&config.cwd)
            .file_name()
            .and_then(|s| s.to_str())
            .map(String::from);

        let out = calls.out.clone();
        let mut handler = hooks::ArbiterHandler::new(arbiter, config.thread_id.clone());
        if let Some(tasks) = self.tasks.clone() {
            handler = handler.answering_for_tasks(tasks);
        }
        handler
            .holding(hooks::hold_budget(fails_closed))
            .telling(calls)
            .observed_by(Box::new(move |request, decision, role| {
                for event in gate_events(
                    &identity,
                    &thread_id,
                    &project,
                    &cwd,
                    request,
                    (decision, role),
                    fails_closed,
                ) {
                    out.event(event);
                }
            }))
            .observing_events(observe)
    }

    fn build_args(
        &self,
        config: &LaunchConfig,
        resume: Option<&str>,
        hook_settings: Option<&std::path::Path>,
    ) -> Result<Vec<String>> {
        // A profile's own arguments go first, so it can select a build or pass a
        // flag Tervin does not model, without displacing the protocol flags below.
        let mut args: Vec<String> = config.extra_args.clone();
        if let Some(server) = &config.offered_mcp {
            args.extend(server.claude_args());
        }
        args.extend([
            "-p".into(),
            "--input-format".into(),
            "stream-json".into(),
            "--output-format".into(),
            "stream-json".into(),
            // Required for the full event stream rather than only a final result.
            "--verbose".into(),
            // Puts the user's own hooks into the stream Tervin already reads, so a
            // silently failing hook becomes visible instead of quietly degrading
            // every session.
            "--include-hook-events".into(),
        ]);

        if let Some(id) = resume {
            args.push("--resume".into());
            args.push(id.to_string());
        }
        if let Some(model) = &config.model {
            args.push("--model".into());
            args.push(model.clone());
        }
        if let Some(effort) = &config.effort {
            if !crate::runtime::is_effort_token(effort) {
                return Err(crate::runtime::effort_refusal("claude-code"));
            }
            args.push("--effort".into());
            args.push(effort.clone());
        }
        let mode = config
            .permission_mode
            .clone()
            .unwrap_or_else(|| "auto".into());
        args.push("--permission-mode".into());
        args.push(mode);

        // Without it the runtime refuses a call it wants approved and asks nobody (#201). Not
        // without an arbiter, which could only refuse, and not over a profile's own prompt tool.
        const PROMPT_TOOL: &str = "--permission-prompt-tool";
        let chosen = config
            .extra_args
            .iter()
            .any(|arg| arg.split('=').next() == Some(PROMPT_TOOL));
        if self.arbiter.is_some() && !chosen {
            args.extend([PROMPT_TOOL.into(), "stdio".into()]);
        }

        // Policy is pushed down to the runtime so it applies before anything runs,
        // rather than being evaluated after the fact.
        if !config.allowed_tools.is_empty() {
            args.push("--allowed-tools".into());
            args.push(config.allowed_tools.join(" "));
        }
        // A second hold on a Role's set, beside the hook (spec 012 T017).
        let mut disallowed = config.disallowed_tools.clone();
        if let Some(tools) = &config.role_tools {
            disallowed.extend(lacked_names(tools));
        }
        if !disallowed.is_empty() {
            args.push("--disallowed-tools".into());
            args.push(disallowed.join(" "));
        }

        // `--settings` loads *additional* settings, so this adds Tervin's gate
        // without reading or overriding anything the user configured. It goes last
        // so a profile argument cannot displace it.
        if let Some(path) = hook_settings {
            args.push("--settings".into());
            args.push(path.display().to_string());
        }

        Ok(args)
    }

    async fn start(
        &self,
        config: LaunchConfig,
        resume: Option<&str>,
        fork: Option<fork::ForkWatch>,
    ) -> Result<LaunchedSession> {
        // The event channel comes first, because the gate writes into it: a refusal
        // has to appear in the Thread's timeline, not only in a status line.
        let (events_tx, events_rx) = mpsc::unbounded_channel();
        let (raw_tx, raw_rx) = mpsc::unbounded_channel();

        // The normalizer comes before the gate too, because the gate hands it what the
        // hook observes: a subagent the hook announces and the one the stream announces
        // are one record, and only one place may say it started.
        let identity = AgentIdentity::new("claude-code", "Claude Code", Tier::Structured);
        let mut normalizer = Normalizer::new(
            config.thread_id.clone(),
            identity,
            config.cwd.clone(),
            config.project_name(),
        );
        // So a sign-in message can name which account failed. Taken from the launch
        // environment, which is what actually decides, rather than from the profile
        // name, which is only a label.
        normalizer.set_account_hint(account_hint(&config));
        // Same source and the same reason: the profile's environment decides which
        // config directory this launch uses, and the plans directory hangs off it.
        normalizer.set_plans_dir(plans_dir(&config));
        let normalizer = Arc::new(Mutex::new(normalizer));
        let calls = Calls {
            normalizer: normalizer.clone(),
            out: Out::new((events_tx, raw_tx)),
        };
        let observe = observing(&calls);

        let binary = self.binary_for(&config);
        // Spawn the resolved absolute path. A `.app` launched from Finder has
        // launchd's PATH, which contains no Homebrew, npm-global or Nix directory,
        // so a bare name that runs in a terminal does not start here. Resolved
        // against the profile's own `PATH` when it sets one, or a profile that pins
        // an install would be overruled by whichever `claude` Tervin found first.
        let program = crate::path::spawn_name_for(&binary, &config.env);

        // Then the gate, because its settings path has to be in the arguments. Whether
        // it can fail closed is a fact about the binary about to run, not about the one
        // discovery found: a profile can pin another install.
        //
        // Neither happens in a container. The program is then the docker client, so
        // reading a version would start a container to learn what the probe already
        // read, and the hook is host paths the image does not hold: registering it
        // would hand Claude a gate that can only fail.
        let contained = config.isolation != tervin_core::Isolation::Worktree;
        let notes = known_config_dir(&config);
        if let Some(arbiter) = &self.arbiter {
            arbiter.keeps_notes_in(&config.thread_id, notes.clone());
        }
        let version = if contained {
            None
        } else {
            launched_version(&program, &config.extra_args, &config.env, &config.cwd).await
        };
        let fails_closed = version.as_deref().is_some_and(hooks::fails_closed);
        let strict = config.permission_level != tervin_core::PermissionLevel::AsRules;
        // A token limit is held only at the gate, so it is refused where a strict Role is.
        let refuse = |why: &str| {
            Err(if strict {
                crate::runtime::no_gate_for_the_role("Claude Code", why)
            } else {
                crate::runtime::no_gate_for_the_limit("Claude Code", why)
            })
        };
        let held = strict || config.token_limited;
        if held && !contained && !fails_closed {
            return refuse(
                "it is older than 2.1.295, or gave no version, and its hook would let actions \
                 through unchecked when Tervin cannot answer.",
            );
        }
        // Only where a call that nobody answers is refused; the caller asks `held` what it got.
        let hold = config.hold.as_ref().filter(|_| {
            crate::hold::SUPPORTED
                && !contained
                && resume.is_none()
                && fails_closed
                && !held::names_a_session(&config.extra_args)
        });
        let (gate, mut gate_notes) = if contained {
            (None, Vec::new())
        } else {
            self.start_gate(
                &config,
                calls.clone(),
                observe,
                fails_closed,
                hooks::registered_events(version.as_deref()),
                hold,
            )
            .await
        };
        let hold = hold.filter(|_| gate.is_some());
        normalizer
            .lock()
            .asked_by(match (gate.is_some(), &self.arbiter) {
                (true, _) => Asks::Hook,
                (false, Some(_)) => Asks::Prompt,
                (false, None) => Asks::Nobody,
            });
        if gate.is_none() && held {
            let why = match gate_notes.first() {
                Some(note) => note,
                None if contained => "Tervin has no gate inside a container.",
                None => "no Tervin Rules gate is installed for this session.",
            };
            return refuse(why);
        }
        // Under a Role narrower than all six the hook is the only check on Claude's calls,
        // MCP tools included, so a session it would not run under holds nothing (replan-us3).
        if gate.is_none() && config.role_is_narrowed() {
            let why = match gate_notes.first() {
                Some(note) => note.as_str(),
                None if contained => "Tervin has no gate inside a container.",
                None => "no Tervin gate is installed for this session.",
            };
            return Err(RuntimeError::Unsupported {
                runtime: "Claude Code".into(),
                feature: format!(
                    "a Role that holds fewer than all six kinds of tool here: {why} Its hook is \
                     what holds the Role's tools. Launch it under another Role, or another way."
                ),
            });
        }
        // Anything else goes on only where its gate is there to be heard from (#1070).
        if gate.is_none() && !contained && self.arbiter.is_some() {
            return Err(RuntimeError::Launch {
                runtime: "Claude Code".into(),
                source: std::io::Error::other(gate_notes.join(" ")),
            });
        }
        if gate.is_some() && !fails_closed {
            gate_notes.push(match &version {
                Some(v) => format!(
                    "Claude Code {v} predates 2.1.295, so if Tervin becomes unreachable this \
                     session's hook lets actions through unchecked."
                ),
                None => "Tervin could not read this Claude Code's version, so its hook is \
                         written for an older release and lets actions through unchecked if \
                         Tervin becomes unreachable."
                    .to_string(),
            });
        }
        // What is left out goes in the gate's file, so with no gate nothing is.
        let leave_out = config.leave_out.clone().filter(|_| gate.is_some());
        if let (None, Some(_)) = (&leave_out, &config.leave_out) {
            gate_notes.push(format!(
                "What this project has switched off is not left out of this session: {}.",
                if contained {
                    "Tervin writes no settings file for an agent in a container"
                } else {
                    "it goes in the file with Tervin's gate, and there is no gate"
                }
            ));
        }
        let mut args =
            self.build_args(&config, resume, gate.as_ref().map(|g| g.settings_path()))?;
        let forks = fork.is_some();
        if forks {
            args.push("--fork-session".into());
        }
        if hold.is_some() {
            // Named here, because it is written down before Claude Code is sent anything, and
            // Claude Code says its session's id only after.
            let session = uuid::Uuid::new_v4().to_string();
            args.extend(["--session-id".into(), session.clone()]);
            normalizer.lock().resume_id = Some(session);
        }

        let mut source = match hold {
            Some(hold) => Source::Held(held::start(hold, &config, &binary, &program, &args).await?),
            None => Source::Child(spawn(&config, &binary, &program, &args)?),
        };
        let input = match &mut source {
            Source::Held(taken) => Input::Held(taken.link.clone()),
            Source::Child(child) => Input::Pipe(
                (child.stdin.take())
                    .ok_or_else(|| RuntimeError::Protocol("child stdin was not piped".into()))?,
            ),
        };

        if let (Source::Held(taken), Some(hold), Some(gate)) = (&source, hold, &gate) {
            gate.is_for(&hold.tervin, taken.link.agent.pid);
        }
        let shared = Arc::new(Shared {
            held: match &source {
                Source::Held(taken) => Some(Held::new(taken.link.clone(), Vec::new(), notes)),
                Source::Child(_) => None,
            },
            permission_mode: Mutex::new(
                config
                    .permission_mode
                    .clone()
                    .unwrap_or_else(|| "auto".into()),
            ),
            gate: gate.map(std::sync::OnceLock::from).unwrap_or_default(),
            contained,
            fork: Mutex::new(fork),
            names_servers: leave_out
                .as_ref()
                .is_some_and(crate::LeaveOut::names_servers),
            offered: config.offered_mcp.as_ref().map(|s| s.name.clone()),
            leave_out: Mutex::new(leave_out),
            ..Shared::new(calls, self.fork_seen.clone())
        });

        for note in gate_notes {
            shared.warn(tervin_core::events::Severity::Warning, note);
        }

        let reading = Reading {
            shared: shared.clone(),
            stdin: Arc::new(tokio::sync::Mutex::new(Some(input))),
            arbiter: self.arbiter.clone(),
            cwd: config.cwd.clone(),
            thread_id: config.thread_id.clone(),
        };
        let stdin = reading.stdin.clone();
        // Only the child owner can establish termination for worktree cleanup.
        let (stop_tx, stop_rx) = oneshot::channel::<()>();
        let (reaped_tx, reaped_rx) = tokio::sync::watch::channel(None);
        let pid = match source {
            Source::Child(child) => {
                let container = config.container.clone();
                read_child(child, reading, container, stop_rx, reaped_tx)?
            }
            Source::Held(taken) => Some(held::read(taken, false, reading, stop_rx, reaped_tx)),
        };

        let armed =
            crate::isolation::Armed::new(config.container.clone(), pid, stop_tx, reaped_rx.clone())
                .await?;
        let session = ClaudeSession {
            pid,
            shared: shared.clone(),
            stdin,
            raw_rx: Mutex::new(Some(raw_rx)),
            stop: Mutex::new(None),
            reaped: reaped_rx,
            prompt_limit: self.prompt_limit,
        };

        // Declare the permission-arbitration capability. Success only means the
        // handshake was accepted, never that callbacks will arrive.
        let greeted = session.control_request(
            "initialize",
            json!({ "hooks": {}, "capabilities": { "canUseTool": true } }),
        );
        let gone = tokio::select! {
            _ = greeted => !session.shared.running.load(Ordering::SeqCst),
            _ = crate::runtime::wait_for_reaped(&session.reaped), if forks => true,
        };
        // A copy sent nothing yet is only as good as the process that would make it.
        if forks && gone {
            let _ =
                tokio::time::timeout(crate::runtime::STDERR_DRAIN, shared.stderr_read.notified())
                    .await;
            let said: Vec<String> = shared
                .diagnostics
                .lock()
                .iter()
                .map(|d| d.message.clone())
                .collect();
            let why = crate::runtime::reason_from_stderr(&said)
                .unwrap_or_else(|| "it gave no reason".into());
            let ended =
                RuntimeError::Protocol(format!("Claude Code ended before the copy began: {why}"));
            return Err(armed.fail(ended).await);
        }

        if let Some(prompt) = config.prompt.clone() {
            // A failed initial delivery before hand-over goes through `armed` (A1 part 1).
            if let Err(error) = session.send_input(prompt, config.attachments.clone()).await {
                return Err(armed.fail(error).await);
            }
        }
        *session.stop.lock() = armed.hand_over();

        Ok(LaunchedSession {
            session: Box::new(session),
            events: events_rx,
        })
    }
}

/// The process a session is about to read.
enum Source {
    Child(tokio::process::Child),
    Held(crate::hold::Taken),
}

fn spawn(
    config: &LaunchConfig,
    binary: &str,
    program: &str,
    args: &[String],
) -> Result<tokio::process::Child> {
    let mut command = tokio::process::Command::new(program);
    // Removals must remove. An empty `CLAUDE_CONFIG_DIR` is an empty path, not
    // an absent one, and it would silently select the wrong account.
    crate::runtime::apply_env(&mut command, &config.env);

    command
        .args(args)
        .current_dir(&config.cwd)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        // Without this, a killed Tervin can leave the agent running.
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                // The OS says "no such file". What Tervin is entitled to say
                // about *why* depends on which PATHs it actually searched — see
                // `crate::path::not_installed`.
                crate::path::not_installed(binary, &config.env)
            } else {
                RuntimeError::Launch {
                    runtime: "claude-code".to_string(),
                    source: e,
                }
            }
        })
}

/// Read a child of this process, and watch for its end.
fn read_child(
    mut child: tokio::process::Child,
    reading: Reading,
    container: Option<crate::isolation::ContainerIdentity>,
    stop_rx: oneshot::Receiver<()>,
    reaped_tx: tokio::sync::watch::Sender<Option<std::result::Result<(), String>>>,
) -> Result<Option<u32>> {
    let shared = reading.shared.clone();
    let worktree = reading.cwd.clone();
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| RuntimeError::Protocol("child stdout was not piped".to_string()))?;
    let stderr = child
        .stderr
        .take()
        .ok_or_else(|| RuntimeError::Protocol("child stderr was not piped".to_string()))?;

    // Reader task: the protocol's only consumer.
    let read = {
        let shared = shared.clone();
        tokio::spawn(async move {
            read_stream(stdout, reading).await;
            shared.running.store(false, Ordering::SeqCst);
            shared.end_asks();
        })
    };

    {
        let shared = shared.clone();
        tokio::spawn(async move {
            let mut lines = BufReader::new(stderr).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                shared.heard_on_stderr(&line);
            }
            shared.stderr_read.notify_one();
        });
    }

    let pid = child.id();
    {
        let shared = shared.clone();
        // For a container launch the child is the docker client: `reaped` waits for
        // the container's removal too. None is reachable while T002 holds Claude back.
        tokio::spawn(async move {
            let finished = tokio::select! {
                status = child.wait() => Some(status),
                _ = stop_rx => None,
                // It is at work in a conversation it was not to touch, so it gets no grace.
                () = shared.halt.notified() => {
                    let _ = child.start_kill();
                    Some(child.wait().await)
                }
            };
            let ended = finished.is_none();
            let status = match finished {
                Some(status) => status,
                None => match tokio::select! {
                    status = child.wait() => Some(status),
                    () = tokio::time::sleep(SHUTDOWN_GRACE) => None,
                    () = shared.halt.notified() => None,
                } {
                    Some(status) => status,
                    None => {
                        let _ = child.kill().await;
                        child.wait().await
                    }
                },
            };
            shared.running.store(false, Ordering::SeqCst);
            shared.end_asks();
            let (published, detail) =
                crate::isolation::reaped_and_said(container.as_ref(), &worktree, &status).await;
            let _ = reaped_tx.send(Some(published));
            // A result written just before the exit is still in the pipe, and is what ended
            // it (#829). Bounded as stderr's read is, for a helper that holds the pipe open.
            let _ = tokio::time::timeout(crate::runtime::STDERR_DRAIN, read).await;
            shared.publish(|n| {
                shared.over.store(true, Ordering::SeqCst);
                if ended {
                    n.ended(&detail)
                } else {
                    n.disconnected(&detail)
                }
            });
        });
    }
    Ok(pid)
}

#[async_trait]
impl AgentRuntime for ClaudeCodeRuntime {
    fn runtime_id(&self) -> &str {
        RUNTIME_ID
    }

    fn identity(&self) -> AgentIdentity {
        AgentIdentity::new(RUNTIME_ID, "Claude Code", Tier::Structured)
    }

    async fn discover(&self) -> Discovery {
        let generation = {
            let mut relay = self.relay.lock();
            relay.started += 1;
            relay.started
        };
        let mut notes = Vec::new();
        let located = crate::path::locate(&self.binary);
        // The resolved path when there is one, and the bare name when there is not:
        // an unresolvable name still has to reach the OS so the failure is `NotFound`.
        let program = crate::path::spawn_name(&self.binary);
        let output = tokio::process::Command::new(&program)
            .arg("--version")
            .output()
            .await;
        // A binary that ran is found, whatever its exit status and whatever the search
        // concluded: the same contradiction rule the notes below apply.
        let presence = match &output {
            Ok(_) => crate::runtime::Presence::Observed,
            Err(_) => crate::runtime::Presence::from(&located),
        };
        let checked_at = crate::runtime::checked_now();

        let (available, version) = match output {
            Ok(o) if o.status.success() => (true, version_in(&o.stdout)),
            Ok(_) => {
                notes.push("`claude --version` failed; the install may be broken.".to_string());
                (false, None)
            }
            Err(_) => (false, None),
        };

        if !available {
            notes.push("Install Claude Code to use it here. Tervin runs without it.".to_string());
        }
        // Only a binary that answered `--version` is asked, and a fresh reading replaces the
        // last, unread included, so an upgrade or a removal is reflected at the next look.
        let help = if available {
            read_help(&program).await
        } else {
            None
        };
        {
            let mut relay = self.relay.lock();
            if relay.started == generation {
                relay.level = relay_from_help(help.as_deref());
                relay.fails_open =
                    available && !version.as_deref().is_some_and(hooks::fails_closed);
            }
        }

        // First, because it says whether the rest of the notes are about an absent
        // install or about Tervin's own PATH being short. Withheld when the version
        // probe contradicts it: a binary that answered `--version` is installed,
        // whatever the search concluded.
        if located.path().is_some() || !available {
            if let Some(note) = located.note(&self.binary) {
                notes.insert(0, note);
            }
        }
        let path = located.path().map(|p| p.display().to_string());

        Discovery {
            presence,
            checked_at,
            runtime_id: "claude-code".to_string(),
            display_name: "Claude Code".to_string(),
            available,
            version,
            path,
            notes,
            capabilities: self.capabilities(),
            endpoint: None,
        }
    }

    fn capabilities(&self) -> Capabilities {
        let mut caps = Self::static_capabilities();
        caps.channel_relay = self.relay.lock().level.clone();
        caps.fork = fork::level(self.fork_seen.load(Ordering::SeqCst));
        caps
    }

    fn launch_options(&self) -> crate::runtime::LaunchOptions {
        crate::runtime::LaunchOptions {
            // Observed: `claude_shutdown_waits_for_a_child_that_survives_eof_and_stops_its_writes`
            // (tests/shutdown_wait.rs) returns only once a real child is reaped.
            observed_termination: CapabilityLevel::Supported,
            permission_level: CapabilityLevel::Supported,
            token_limit: if self.relay.lock().fails_open {
                CapabilityLevel::unsupported(
                    "This Claude Code is older than 2.1.295, or gave no version, so its hook \
                     lets actions through when Tervin cannot answer, and a launch of a Task with \
                     a token limit is refused.",
                )
            } else {
                CapabilityLevel::Supported
            },
            models: model_choices(),
            models_absent: None,
            efforts: effort_choices(),
            // Built from the same list the live session offers, so the two cannot
            // drift into offering different modes for the same runtime.
            modes: permission_modes()
                .into_iter()
                .map(|mode| {
                    let choice = crate::runtime::LaunchChoice::new(mode.id, mode.name);
                    match mode.description {
                        Some(note) => choice.with_note(note),
                        None => choice,
                    }
                })
                .collect(),
        }
    }

    fn mcp_offer(&self, server: &crate::mcp::OfferedServer) -> Option<String> {
        Some(crate::mcp::shell_join(&server.claude_args()))
    }

    async fn launch(&self, config: LaunchConfig) -> Result<LaunchedSession> {
        self.start(config, None, None).await
    }

    async fn resume(&self, resume_id: &str, config: LaunchConfig) -> Result<LaunchedSession> {
        self.start(config, Some(resume_id), None).await
    }

    async fn fork(&self, resume_id: &str, config: LaunchConfig) -> Result<LaunchedSession> {
        let (original, cwd) = (resume_id.to_string(), config.cwd.clone());
        let folder = known_config_dir(&config);
        let watch = tokio::task::spawn_blocking(move || {
            fork::ForkWatch::before(&original, &cwd, folder.as_deref())
        })
        .await
        .map_err(|e| RuntimeError::Protocol(e.to_string()))?
        .map_err(|why| RuntimeError::Protocol(why.into()))?;
        self.start(config, Some(resume_id), Some(watch)).await
    }

    async fn take_back(&self, config: LaunchConfig) -> Result<(LaunchedSession, Value)> {
        held::take_back(self, config).await
    }
}

/// A live Claude Code session.
pub struct ClaudeSession {
    pid: Option<u32>,
    shared: Arc<Shared>,
    stdin: Stdin,
    /// Raw payload stream, taken once by the host.
    raw_rx: Mutex<Option<mpsc::UnboundedReceiver<(String, String)>>>,
    stop: Mutex<Option<oneshot::Sender<()>>>,
    reaped: crate::runtime::Reaped,
    /// [`crate::runtime::FIRST_PROMPT`], except in a test.
    prompt_limit: std::time::Duration,
}

impl ClaudeSession {
    async fn write_line(&self, value: &Value) -> Result<()> {
        if !self.shared.running.load(Ordering::SeqCst) {
            return Err(RuntimeError::SessionEnded);
        }
        let mut line =
            serde_json::to_string(value).map_err(|e| RuntimeError::Protocol(e.to_string()))?;
        line.push('\n');
        // The wait for the pipe too: an answer to a permission request can be stuck in it.
        let written = tokio::time::timeout(self.prompt_limit, async {
            let mut guard = self.stdin.lock().await;
            let stdin = guard.as_mut().ok_or(RuntimeError::SessionEnded)?;
            Ok(stdin.write(line).await?)
        });
        if let Ok(written) = written.await {
            return written;
        }
        // Part of a line may be in the pipe, which the next one would be read as the rest of, so
        // nothing more is written. As `shutdown`, without its wait for the pipe: before hand-over
        // the launch holds the stop, and only that frees a write that is stuck.
        self.shared.running.store(false, Ordering::SeqCst);
        self.shared.end_asks();
        if let Some(stop) = self.stop.lock().take() {
            let _ = stop.send(());
        }
        if let Ok(mut stdin) = self.stdin.try_lock() {
            stdin.take();
        }
        Err(crate::runtime::prompt_not_taken(self.prompt_limit))
    }

    /// Send a control request and await its response.
    async fn control_request(&self, subtype: &str, mut request: Value) -> Result<Value> {
        let request_id = format!("tervin-{}", uuid::Uuid::new_v4());
        if let Some(obj) = request.as_object_mut() {
            obj.insert("subtype".to_string(), json!(subtype));
        }

        let (tx, rx) = oneshot::channel();
        self.shared
            .control_waiters
            .lock()
            .insert(request_id.clone(), tx);
        if let Some(held) = &self.shared.held {
            held.sent(&request_id);
        }

        self.write_line(&json!({
            "type": "control_request",
            "request_id": request_id,
            "request": request,
        }))
        .await?;

        match tokio::time::timeout(CONTROL_TIMEOUT, rx).await {
            Ok(Ok(value)) => Ok(value),
            Ok(Err(_)) => Err(RuntimeError::Protocol(
                "control response channel closed".to_string(),
            )),
            Err(_) => {
                // Do not leak the waiter if the runtime never answers.
                self.shared.control_waiters.lock().remove(&request_id);
                Err(RuntimeError::Protocol(format!(
                    "{subtype} timed out after {}s",
                    CONTROL_TIMEOUT.as_secs()
                )))
            }
        }
    }
}

/// Why a session whose settings file was not read is stopped.
const NO_GATE: &str = "Claude Code started without Tervin's hook, so nothing would have checked \
                       what it runs, and Tervin stopped it. Look for `disableAllHooks` in its \
                       settings. If it is not there, Claude Code did not accept the settings file \
                       Tervin gave it.";

/// How long a prompt waits for the sign that the gate was read. 2.1.358 gives it 0.4 s after its
/// start, resumed and forked too, and before any prompt; the rest is for a loaded machine.
const GATE_READ_WITHIN: std::time::Duration = std::time::Duration::from_secs(30);

/// Whether a Thread in `state` is in a turn.
fn at_work(state: ThreadState) -> bool {
    !state.is_terminal() && !matches!(state, ThreadState::Starting | ThreadState::Idle)
}

impl ClaudeSession {
    /// Return once Claude Code has shown that it read the gate's settings file, or end it (#1070).
    /// Until a prompt is in the pipe it does nothing, so nothing it does goes unasked.
    async fn gate_read(&self) -> Result<()> {
        let read = async {
            while !self.shared.gate.get().is_none_or(hooks::HookGate::was_read) {
                if !self.shared.running.load(Ordering::SeqCst) {
                    return Err(RuntimeError::SessionEnded);
                }
                tokio::time::sleep(std::time::Duration::from_millis(10)).await;
            }
            Ok(())
        };
        let limit = self.prompt_limit.min(GATE_READ_WITHIN);
        if let Ok(read) = tokio::time::timeout(limit, read).await {
            return read;
        }
        self.shared.stop_at_once(Normalizer::no_gate);
        Err(RuntimeError::Protocol(NO_GATE.into()))
    }

    /// Put one prompt on the timeline and write it, as `wire`. `compacts` is `/compact`, which has
    /// the session to itself.
    async fn send(
        &self,
        content: &str,
        attachments: &[Attachment],
        wire: Value,
        compacts: bool,
    ) -> Result<Sent> {
        self.gate_read().await.map_err(RuntimeError::not_sent)?;
        // Emitted before the write, so a reply can never land on the timeline ahead of the
        // prompt it answers; from here a failure may have sent something.
        let mut prompt_event = None;
        let mut busy = None;
        self.shared.publish(|n| {
            if self.shared.compacting.load(Ordering::SeqCst) {
                busy =
                    Some("Claude Code is shortening the conversation; send it when that is done");
                return Vec::new();
            }
            if compacts && at_work(n.state()) {
                busy = Some("a turn is running; shorten the conversation when it ends");
                return Vec::new();
            }
            self.shared.compacting.store(compacts, Ordering::SeqCst);
            let events = n.user_prompt(content, attachments);
            prompt_event = crate::runtime::prompted(&events);
            events
        });
        let prompt_event = prompt_event.ok_or_else(|| {
            let why = busy.unwrap_or("no prompt event");
            RuntimeError::not_sent(RuntimeError::Protocol(why.into()))
        })?;

        self.write_line(&json!({
            "type": "user",
            "message": { "role": "user", "content": wire }
        }))
        .await
        .map_err(RuntimeError::possibly_sent)?;
        Ok(Sent {
            prompt_event,
            handed_over: true,
        })
    }
}

#[async_trait]
impl AgentSession for ClaudeSession {
    async fn send_input(&self, content: String, attachments: Vec<Attachment>) -> Result<Sent> {
        let _sending = self.shared.sending().await?;
        // Refused before anything is emitted or written.
        if !self.shared.running.load(Ordering::SeqCst) {
            return Err(RuntimeError::not_sent(RuntimeError::SessionEnded));
        }
        // Attachments become explicit prompt text so that what was shared is
        // visible in the transcript, not implied.
        let mut blocks: Vec<Value> = Vec::new();
        for attachment in &attachments {
            match attachment {
                Attachment::Image { media_type, data } => blocks.push(json!({
                    "type": "image",
                    "source": { "type": "base64", "media_type": media_type, "data": data }
                })),
                other => {
                    if let Some(text) = other.to_prompt_text() {
                        blocks.push(json!({ "type": "text", "text": text }));
                    }
                }
            }
        }
        blocks.push(json!({ "type": "text", "text": content.clone() }));

        self.send(&content, &attachments, json!(blocks), false)
            .await
    }

    /// The write [`Self::send_input`] makes: Claude Code has one input stream, and reads a prompt
    /// on it when it chooses.
    async fn steer(&self, content: String, attachments: Vec<Attachment>) -> Result<Sent> {
        self.send_input(content, attachments).await
    }

    /// `/compact` as the whole message and a plain string, which is the form documented.
    async fn compact(&self) -> Result<()> {
        let _sending = self.shared.sending().await?;
        if !self.shared.running.load(Ordering::SeqCst) {
            return Err(RuntimeError::not_sent(RuntimeError::SessionEnded));
        }
        self.send("/compact", &[], json!("/compact"), true)
            .await
            .map(drop)
    }

    /// Claude Code has no turn a prompt is refused for, so this is the state it was last seen in.
    fn mid_turn(&self) -> bool {
        at_work(self.shared.normalizer.lock().state())
    }

    fn background_tasks(&self) -> usize {
        self.shared.normalizer.lock().background()
    }

    fn process_id(&self) -> Option<u32> {
        self.pid
    }

    async fn interrupt(&self) -> Result<()> {
        let _sending = self.shared.sending().await?;
        if let Some(held) = self.shared.held.as_ref().filter(|_| self.mid_turn()) {
            held.interrupted(true);
        }
        let result = self.control_request("interrupt", json!({})).await;
        self.shared.publish(|n| {
            self.shared.compacting.store(false, Ordering::SeqCst);
            n.interrupted()
        });
        result.map(|_| ())
    }

    async fn set_permission_mode(&self, mode: &str) -> Result<()> {
        if !PERMISSION_MODES.contains(&mode) {
            return Err(RuntimeError::Unsupported {
                runtime: "claude-code".to_string(),
                feature: format!("permission mode `{mode}`"),
            });
        }
        let _sending = self.shared.sending().await?;
        // Until it is answered to this call: a late answer is not read as one.
        let unsure = |is| {
            if let Some(held) = &self.shared.held {
                held.mode_unsure(is);
            }
        };
        unsure(true);
        let answer = self
            .control_request("set_permission_mode", json!({ "mode": mode }))
            .await?;
        unsure(false);
        // A refusal is an answer too, and Tervin records an accepted mode as the one a resume
        // starts the session in: counting it as accepted would resume in a mode Claude refused.
        if answer.get("subtype").and_then(Value::as_str) == Some("error") {
            return Err(RuntimeError::Protocol(format!(
                "Claude Code refused permission mode `{mode}`: {}",
                answer
                    .get("error")
                    .and_then(Value::as_str)
                    .unwrap_or("it gave no reason")
            )));
        }
        *self.shared.permission_mode.lock() = mode.to_string();
        Ok(())
    }

    fn session_metadata(&self) -> SessionMetadata {
        let n = self.shared.normalizer.lock();
        let mut meta = self.shared.metadata.lock().clone();
        meta.resume_id = n.resume_id.clone();
        meta.model = n.model.clone();
        meta.runtime_version = n.runtime_version.clone();
        meta.tools = n.tools.clone();
        meta.mcp_servers = n.mcp_servers.clone();
        meta.slash_commands = n.slash_commands.clone();
        meta.plugins = n.plugins.clone();
        meta.skills = n.skills.clone();
        meta.hook_runs = n.hook_runs.clone();
        // Read at the same moment as `hook_runs`, so the two never describe different
        // instants of the same session.
        meta.tervin_hook_events = self
            .shared
            .gate
            .get()
            .map(hooks::HookGate::hook_events)
            .unwrap_or_default();
        meta.permission_mode = Some(self.shared.permission_mode.lock().clone());
        meta.modes = permission_modes();
        // The runtime's own answer, taken from its `init` and kept current, rather
        // than the directory Tervin asked for. Where an agent is working decides
        // what every path it touches means.
        meta.cwd = Some(n.cwd().to_string()).filter(|c| !c.is_empty());
        meta
    }

    fn permissions(&self) -> PermissionState {
        let asked = self.shared.bridge_confirmed.load(Ordering::SeqCst);
        let gate = self.shared.gate.get();
        let gate_live = gate.is_some_and(|g| g.confirmed());

        // Two independent routes to a real gate. Whichever is live decides what the
        // UI is allowed to claim, and the wording distinguishes them because they
        // fail differently.
        const ASKED: &str = "Claude Code asks Tervin about a call it wants approved: Tervin may \
             refuse it, and only your answer allows it.";
        let (intercept, explanation) = if gate_live {
            let unreachable = if self.shared.held.is_some() {
                "While Tervin is closed a tool call waits for it, and it is denied if what keeps \
                 this agent running is gone."
            } else if gate.is_some_and(|g| g.fails_closed()) {
                "A hook that cannot reach Tervin denies the call."
            } else {
                "If Tervin becomes unreachable the hook cannot block, and actions would \
                 proceed unchecked: Tervin writes the setting that denies instead only when \
                 it reads Claude Code 2.1.295 or later at launch, and it did not here."
            };
            (
                true,
                format!(
                    "Tervin Rules gate this session through a PreToolUse hook: a refusal \
                     stops the action before it runs. Tervin only ever adds a refusal; it \
                     never approves on the runtime\'s behalf, so Claude Code\'s own checks \
                     still apply. {unreachable}{}{}",
                    if asked { " " } else { "" },
                    if asked { ASKED } else { "" },
                ),
            )
        } else if asked {
            (
                true,
                format!("{ASKED} A call it does not ask about is not gated by Tervin."),
            )
        } else if gate.is_some() {
            (
                // Configured is not confirmed. Nothing has come through the hook yet,
                // so there is no evidence it works, and claiming a gate on the
                // strength of configuration is exactly the dishonesty to avoid.
                false,
                "Tervin Rules are installed as a PreToolUse gate for this session but \
                 have not been consulted yet. Until the first tool call arrives, treat \
                 approvals as the runtime\'s own."
                    .to_string(),
            )
        } else if self.shared.contained {
            (false, CONTAINER_GATE_NOTE.to_string())
        } else {
            (
                false,
                "Approvals are handled by Claude Code itself. Tervin shows what is \
                 proposed and can stop the session, but does not gate individual actions."
                    .to_string(),
            )
        };

        let mut denials = self.shared.normalizer.lock().denials.clone();
        if let Some(gate) = gate {
            denials.extend(gate.denials());
        }

        PermissionState {
            mode: self.shared.permission_mode.lock().clone(),
            tervin_can_intercept: intercept,
            explanation,
            denials,
        }
    }

    fn diagnostics(&self) -> Vec<RuntimeDiagnostic> {
        self.shared.diagnostics.lock().clone()
    }

    fn capabilities(&self) -> Capabilities {
        let mut caps = ClaudeCodeRuntime::static_capabilities();
        caps.fork = fork::level(self.shared.fork_seen.load(Ordering::SeqCst));
        // Upgraded only by evidence: an inbound `can_use_tool`, or a hook that has
        // actually called in. Configuration alone is not proof. Observed against the real
        // CLI (hooks.rs, live): `the_real_cli_honours_a_refusal`, and on 2.1.318
        // `an_unreachable_tervin_denies_the_call_on_this_runtime`.
        let gate_live = self.shared.gate.get().is_some_and(|g| g.confirmed());
        if self.shared.bridge_confirmed.load(Ordering::SeqCst) || gate_live {
            caps.native_permission_bridge = CapabilityLevel::Supported;
        } else if self.shared.gate.get().is_some() {
            caps.native_permission_bridge = CapabilityLevel::partial(
                "Tervin Rules are installed as a PreToolUse gate but have not been \
                 consulted yet, so the gate is unproven for this session.",
            );
        } else if self.shared.contained {
            caps.native_permission_bridge = CapabilityLevel::partial(CONTAINER_GATE_NOTE);
        }
        caps
    }

    fn tokens_used(&self) -> Option<u64> {
        self.shared.normalizer.lock().tokens()
    }

    fn is_running(&self) -> bool {
        self.shared.running.load(Ordering::SeqCst)
    }

    // `accepts_input` and `turn_active` both keep the trait's defaults, and neither is an
    // oversight. The session is the process, so liveness is the right answer to "does the
    // next prompt belong here"; and there is no turn to refuse a second prompt for,
    // because `send_input` writes it onto the same stdin, where it joins the conversation.

    fn held(&self) -> Option<crate::hold::Process> {
        self.shared.held.as_ref().map(Held::agent)
    }

    async fn detach(&self) -> Result<crate::runtime::HeldState> {
        held::detach(&self.shared).await
    }

    async fn hand_over(&self, held: crate::runtime::HeldState, host: Value) -> Result<bool> {
        held::hand_over(&self.shared, held, host).await
    }

    fn take_raw_stream(&self) -> Option<mpsc::UnboundedReceiver<(String, String)>> {
        self.raw_rx.lock().take()
    }

    async fn shutdown(&self) -> Result<()> {
        self.shared.running.store(false, Ordering::SeqCst);
        self.shared.end_asks();
        // First, because a child that stopped reading leaves a write holding stdin, and only
        // the reaper's kill ends that.
        if let Some(stop) = self.stop.lock().take() {
            let _ = stop.send(());
        }
        // ChildStdin's shutdown does not close its descriptor. Drop the owned
        // handle so EOF reaches the child within the reaper's grace period.
        // A held one's stdin is its holder's to close, which the stop above told it, and a holder
        // that hangs leaves a write here that never ends.
        match &self.shared.held {
            Some(_) => drop(self.stdin.try_lock().map(|mut stdin| stdin.take())),
            None => drop(self.stdin.lock().await.take()),
        }
        Ok(())
    }

    async fn shutdown_and_wait(&self) -> Result<()> {
        self.shutdown().await?;
        crate::runtime::wait_for_reaped(&self.reaped).await
    }
}

/// What a line of the protocol is read with.
#[derive(Clone)]
struct Reading {
    shared: Arc<Shared>,
    stdin: Stdin,
    arbiter: Option<Arc<dyn PermissionArbiter>>,
    cwd: String,
    thread_id: tervin_core::ThreadId,
}

/// Read and dispatch the protocol stream until it ends.
async fn read_stream(stdout: tokio::process::ChildStdout, reading: Reading) {
    let mut reader = BufReader::new(stdout);
    let mut buf: Vec<u8> = Vec::with_capacity(8 * 1024);

    loop {
        buf.clear();
        // `read_until` rather than `lines()` so an absurd line can be rejected
        // instead of being buffered without limit.
        match reader.read_until(b'\n', &mut buf).await {
            Ok(0) => break,
            Ok(_) => {}
            Err(_) => break,
        }
        if buf.len() > MAX_LINE_BYTES {
            reading.shared.warn(
                tervin_core::events::Severity::Error,
                format!(
                    "Discarded a {} MB protocol line, which exceeds the {} MB limit.",
                    buf.len() / (1024 * 1024),
                    MAX_LINE_BYTES / (1024 * 1024)
                ),
            );
            continue;
        }
        if !reading.line(String::from_utf8_lossy(&buf).trim()).await {
            break;
        }
    }
}

impl Reading {
    /// Dispatch one line of the protocol. `false` is that no more is to be read.
    async fn line(&self, trimmed: &str) -> bool {
        let shared = &self.shared;
        if trimmed.is_empty() {
            return true;
        }

        // Every protocol line, verbatim, behind `TERVIN_LOG=trace`. When a Thread
        // behaves in a way the timeline cannot explain, this is the only account of
        // what the runtime actually said, and needing a code change to obtain it is
        // how a one-off oddity becomes unreproducible.
        tracing::trace!(target: "tervin::claude::protocol", line = %trimmed);

        let Ok(value) = serde_json::from_str::<Value>(trimmed) else {
            // Not JSON. Some builds print banners or warnings on stdout; record
            // it rather than treating the stream as broken.
            shared.warn(
                tervin_core::events::Severity::Info,
                trimmed.chars().take(500).collect(),
            );
            return true;
        };
        if !shared.has_its_gate(&value) {
            return false;
        }

        match value.get("type").and_then(Value::as_str) {
            Some("control_response") => {
                let response = value.get("response").cloned().unwrap_or(Value::Null);
                if let Some(id) = response.get("request_id").and_then(Value::as_str) {
                    if let Some(held) = &shared.held {
                        held.answered(id);
                    }
                    if let Some(tx) = shared.control_waiters.lock().remove(id) {
                        let _ = tx.send(response);
                    }
                }
            }

            // What was asked with nobody there waits until all of that is read: a later line can
            // say it was withdrawn.
            Some("control_request") => {
                let later = shared
                    .held
                    .as_ref()
                    .map_or(Some(value.clone()), |held| held.asked_later(value.clone()));
                // Known at once, so a yes the hook gave before it is not said to have started it.
                let call = value
                    .pointer("/request/tool_use_id")
                    .and_then(Value::as_str);
                if let (None, Some(call)) = (&later, call) {
                    shared.publish(|n| n.asked(call));
                }
                if let Some(value) = later {
                    self.ask(value).await;
                }
            }

            Some("control_cancel_request") => {
                if let Some(id) = value.get("request_id").and_then(Value::as_str) {
                    shared.control_waiters.lock().remove(id);
                    if let Some(held) = &shared.held {
                        held.withdrawn(id);
                    }
                    // The runtime no longer wants the answer: an interrupt, or a hook of the
                    // person's own that answered first.
                    if let Some(ask) = shared.asks.lock().as_mut().and_then(|a| a.remove(id)) {
                        ask.task.abort();
                    }
                }
            }

            _ => {
                if !shared.is_still_a_copy(&value).await {
                    return false;
                }
                if value.get("subtype").and_then(Value::as_str) == Some("init") {
                    shared.check_left_out(&value);
                }
                // Looked at under the normalizer's lock, which the end is announced under.
                shared.publish(|n| {
                    if value.get("type").and_then(Value::as_str) == Some("result") {
                        shared.compacting.store(false, Ordering::SeqCst);
                        if let Some(held) = &shared.held {
                            held.interrupted(false);
                        }
                    }
                    match shared.over.load(Ordering::SeqCst) {
                        true => Vec::new(),
                        false => n.ingest(&value),
                    }
                });
                let to_start = std::mem::take(&mut shared.normalizer.lock().to_start);
                for call in to_start {
                    shared.calls().start_soon(&call);
                }
            }
        }
        true
    }

    /// Answer a request of the runtime's.
    async fn ask(&self, value: Value) {
        let shared = &self.shared;
        let id = value
            .get("request_id")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();
        let asking = match &shared.held {
            Some(held) => Some(held.asking().await),
            None => None,
        };
        // In a task of its own: a person may take hours, and the reader is what reads
        // the runtime's answer to an interrupt meanwhile. Started under the lock it
        // claims its answer by, so it cannot finish before it is listed.
        let mut asks = shared.asks.lock();
        let Some(asks) = asks.as_mut() else { return };
        // One answer names one request, so a second under an open id could never be told
        // which it was. Not started, and so never allowed.
        match asks.entry(id) {
            std::collections::hash_map::Entry::Occupied(open) => {
                shared.warn(
                    tervin_core::events::Severity::Warning,
                    format!(
                        "Claude Code sent a second request under the id `{}` while the \
                         first waits, so Tervin did not answer it.",
                        open.key()
                    ),
                );
            }
            std::collections::hash_map::Entry::Vacant(slot) => {
                let line = asking.is_some().then(|| value.clone());
                let (id, reading) = (slot.key().clone(), self.clone());
                let task = tokio::spawn(async move {
                    let _asking = asking;
                    handle_inbound_control(id, value, reading).await;
                });
                slot.insert(Ask {
                    nth: shared.asked.fetch_add(1, Ordering::SeqCst),
                    task: task.abort_handle(),
                    line,
                });
            }
        }
    }
}

/// Claude Code's tool for putting a question to the person, offered to a session that has a
/// permission prompt tool (recorded on 2.1.325, spec 029 R14).
const QUESTION_TOOL: &str = "AskUserQuestion";

/// Handle a control request the runtime sent us.
///
/// The only one Tervin can answer meaningfully is `can_use_tool`. Receiving it is
/// also the moment the permission bridge stops being theoretical, so it flips
/// `bridge_confirmed` and the capability panel updates.
async fn handle_inbound_control(request_id: String, value: Value, reading: Reading) {
    let Reading {
        shared,
        stdin,
        arbiter,
        cwd,
        thread_id,
    } = reading;
    let request = value.get("request").cloned().unwrap_or(Value::Null);
    let subtype = request.get("subtype").and_then(Value::as_str).unwrap_or("");
    let (report, reported) = oneshot::channel();
    let mut decided = None;

    let response = if subtype == "can_use_tool" {
        shared.bridge_confirmed.store(true, Ordering::SeqCst);

        let tool_name = request
            .get("tool_name")
            .and_then(Value::as_str)
            .unwrap_or("tool")
            .to_string();
        let input = request.get("input").cloned().unwrap_or(Value::Null);
        let call_id = request.get("tool_use_id").and_then(Value::as_str);
        if let Some(call) = call_id {
            shared.publish(|n| n.prompted(call, &input));
        }

        let decision = match arbiter {
            // Allowing it as it came would hand the question back with no answer in it, which
            // the agent would read as the person's.
            _ if tool_name == QUESTION_TOOL => ArbiterDecision::Deny {
                reason: "Tervin cannot show this question, so nobody has seen it. Ask it in \
                         your reply instead."
                    .to_string(),
                role: None,
            },
            Some(arbiter) => {
                let request = ArbiterRequest {
                    thread_id: &thread_id,
                    runtime_id: RUNTIME_ID,
                    tool_name: &tool_name,
                    input: &input,
                    files: &[],
                    cwd: &cwd,
                    // The `can_use_tool` control request, not the hook. The runtime
                    // is waiting on this reply over stdio with no deadline of its
                    // own, so the person gets as long as they need — the same
                    // treatment ACP gets, and for the same reason. The hook's budget
                    // belongs to `hooks.rs`, which is a different transport
                    // with a client that gives up.
                    wait: None,
                    // The runtime takes this answer as the person's, so no allow rule, grant
                    // or rating may give it (#201).
                    answering: tervin_core::Answering::HumanOnce,
                    call_id: call_id.filter(|id| !id.is_empty()),
                };
                let call = request.call_id;
                let decision = arbiter.decide_reporting(request, reported);
                let decision = async {
                    match call {
                        Some(call) => shared.calls().waiting(call, decision).await,
                        None => decision.await,
                    }
                };
                tokio::select! {
                    // An answer that is there is given before the request is left.
                    biased;
                    decision = decision => decision,
                    // Still open, and Claude Code goes on waiting: the next window asks it again.
                    () = shared.let_go() => return,
                }
            }
            // No arbiter wired: deny rather than allow. An unanswered gate must
            // fail closed.
            None => ArbiterDecision::Deny {
                reason: "No Tervin Rules arbiter is configured for this session.".to_string(),
                role: None,
            },
        };

        let (response, outcome) = match decision {
            ArbiterDecision::Allow => (
                json!({ "behavior": "allow", "updatedInput": input }),
                (true, "once".to_string(), None),
            ),
            ArbiterDecision::Deny { reason, role } => (
                json!({ "behavior": "deny", "message": reason }),
                (false, reason, role),
            ),
            // Unreachable while `wait` is `None` above, and written out for the reason
            // the ACP arm gives. `deny` is the behaviour word the runtime understands;
            // the message is what says a person did not decide this.
            ArbiterDecision::Unanswered { reason } => (
                json!({ "behavior": "deny", "message": reason }),
                (false, reason, None),
            ),
        };
        decided = Some((tool_name, outcome));
        json!({ "subtype": "success", "request_id": request_id, "response": response })
    } else {
        // Unknown control request: say so rather than pretending to have handled it.
        json!({
            "subtype": "error",
            "request_id": request_id,
            "error": format!("Tervin does not implement control request `{subtype}`.")
        })
    };

    let mut line = json!({ "type": "control_response", "response": response }).to_string();
    line.push('\n');
    let mut guard = stdin.lock().await;
    let Some(stdin) = guard.as_mut() else { return };
    // Claimed only with the pipe in hand, so nothing is said to be approved that was withdrawn
    // or can no longer be sent; and once claimed nothing aborts it half way through the line.
    if !shared.claim_ask(&request_id) {
        return;
    }
    let mut report = Some(report);
    let call = request.get("tool_use_id").and_then(Value::as_str);
    let mut yes = None;
    if let Some((tool, (allowed, reason, role))) = decided {
        shared.publish(|n| {
            yes = call.filter(|_| allowed).map(|call| n.allowed(call));
            // Before the write, which the call's result can follow at once.
            if let (false, Some(call)) = (allowed, call) {
                if let Some(report) = report.take() {
                    n.await_refusal(call.to_string(), reason.clone(), report);
                }
            }
            n.tervin_decision(&tool, allowed, &reason, role)
        });
    }
    let written = stdin.write(line).await.is_ok();
    if let (false, Some(held)) = (written, &shared.held) {
        held.unsent();
    }
    if let (Some(call), Some(yes), true) = (call, yes, written) {
        shared.publish(|n| n.start(call, yes));
    }
    match (report, call) {
        (Some(report), _) if written => {
            let _ = report.send(Delivery::PassedOn);
        }
        (None, Some(call)) if !written => shared.normalizer.lock().forget_refusal(call),
        _ => {}
    }
}

/// Turn one gate decision into timeline events.
///
/// A refused tool call produces two rows, not one: what was asked, and what Tervin answered.
/// A refused completion is one row, because nobody was asked anything.
/// A denial with no visible request would read as Tervin blocking something out of
/// nowhere, and the pair is what makes it reviewable.
///
/// A `defer` produces nothing. Tervin had no opinion, and a row per allowed action
/// would bury the ones that matter.
fn gate_events(
    identity: &AgentIdentity,
    thread_id: &tervin_core::ThreadId,
    project: &Option<String>,
    cwd: &str,
    request: &hooks::HookRequest,
    (decision, role): (&hooks::HookDecision, Option<&str>),
    fails_closed: bool,
) -> Vec<TervinEvent> {
    let hooks::HookDecision::Deny { reason } = decision else {
        return Vec::new();
    };

    let action = hooks::describe_action(request);
    let event = |summary: String, payload: tervin_core::EventPayload| {
        TervinEvent::new(identity.clone(), summary, payload)
            .with_thread(thread_id.clone())
            .with_location(project.clone(), Some(cwd.to_string()))
    };
    // The Task's checks refused it and no person was asked, so there is no request to pair.
    if request.hook_event_name == "TaskCompleted" {
        return vec![event(
            format!("{action} refused"),
            tervin_core::EventPayload::PermissionDenied {
                request_id: None,
                action,
                authority: tervin_core::events::DecisionAuthority::Tervin,
                role: None,
                reason: Some(reason.clone()),
            },
        )];
    }

    let mut risk = match request.tool_input.get("command").and_then(Value::as_str) {
        Some(command) => rules_engine::classify(command, cwd),
        None => tervin_core::RiskAssessment::benign(),
    };
    // The hook is a real gate: the action had not run when this was decided.
    risk.enforceable = true;
    // One id for both: the denial answers this request (#710).
    let request_id = tervin_core::RequestId::new();

    vec![
        event(
            format!("Permission requested: {action}"),
            tervin_core::EventPayload::PermissionRequested {
                request_id: request_id.clone(),
                action: action.clone(),
                risk,
                interceptable: true,
                unconfirmed: false,
            },
        ),
        event(
            // Only a runtime that blocks a failed hook is known to stop the call now; the
            // hook reports what became of it elsewhere later, if at all (#660).
            if fails_closed {
                format!("{action} blocked")
            } else {
                format!("{action} refused; not known whether the agent stopped")
            },
            tervin_core::EventPayload::PermissionDenied {
                request_id: Some(request_id),
                action,
                authority: tervin_core::events::DecisionAuthority::Tervin,
                role: role.map(str::to_string),
                reason: Some(reason.clone()),
            },
        ),
    ]
}

/// Which account a launch will use, described without reading any secret.
///
/// Only the *presence* of a credential variable is reported, and only the config
/// directory's path — never a token's value. An error message is exactly the wrong
/// place for a secret to appear.
fn account_hint(config: &LaunchConfig) -> Option<String> {
    let get = |key: &str| {
        config
            .env
            .iter()
            .find(|(k, v)| k == key && !v.is_empty())
            .map(|(_, v)| v.clone())
    };

    if let Some(dir) = get("CLAUDE_CONFIG_DIR") {
        return Some(format!("the account in {dir}"));
    }
    for key in [
        "ANTHROPIC_API_KEY",
        "ANTHROPIC_AUTH_TOKEN",
        "CLAUDE_CODE_OAUTH_TOKEN",
    ] {
        if get(key).is_some() {
            return Some(format!("the credential this profile sets in {key}"));
        }
    }

    // The trap this message exists for: a profile that sets no config directory
    // runs the *default* account, which is often not the one the user signs into
    // from their shell. Naming the directory turns "re-authenticate" into
    // something they can act on, and hints at the real fix — pick a profile.
    let default_dir = dirs::home_dir()
        .map(|home| tervin_core::paths::abbreviate(&home.join(".claude")))
        .unwrap_or_else(|| "~/.claude".to_string());
    Some(format!(
        "the default account in {default_dir}: this profile sets no CLAUDE_CONFIG_DIR, \
         so it does not use whichever account your shell aliases select"
    ))
}

/// Where this launch's runtime writes plan files, if that can be worked out.
///
/// `<config dir>/plans`, and the config directory is the profile's `CLAUDE_CONFIG_DIR`
/// when it sets one — the same rule [`account_hint`] follows, because it is the same
/// fact: a profile pointing the CLI somewhere else moves everything the CLI owns, not
/// only its credentials. `None` when no home directory can be found, which leaves the
/// recognition off rather than guessing at a path and quietly matching nothing.
fn plans_dir(config: &LaunchConfig) -> Option<String> {
    let plans = config_dir(config)?.join("plans");
    Some(plans.to_string_lossy().into_owned())
}

/// The config directory this launch chooses, or the default one.
fn config_dir(config: &LaunchConfig) -> Option<std::path::PathBuf> {
    config_dir_under(config.env.iter().map(|(k, v)| (k.as_str(), v.as_str())))
}

/// The config directory of a launch with these variables.
pub fn config_dir_under<'a>(
    mut env: impl Iterator<Item = (&'a str, &'a str)>,
) -> Option<std::path::PathBuf> {
    env.find(|(k, v)| *k == "CLAUDE_CONFIG_DIR" && !v.is_empty())
        .map(|(_, v)| std::path::PathBuf::from(v))
        .or_else(|| Some(dirs::home_dir()?.join(".claude")))
}

/// [`config_dir`] where nothing else can have moved it, for the arbiter to let writes into
/// (#521). `None` for a container, whose folders are not this machine's; for a launch with a
/// home of its own, where `~` is not the folder Tervin reads it as; and where a
/// `CLAUDE_CONFIG_DIR` that Tervin was started with would reach the process.
fn known_config_dir(config: &LaunchConfig) -> Option<std::path::PathBuf> {
    let says = |name: &str| config.env.iter().any(|(k, _)| k == name);
    let moved = config.isolation != tervin_core::Isolation::Worktree
        || says("HOME")
        || !says("CLAUDE_CONFIG_DIR") && std::env::var_os("CLAUDE_CONFIG_DIR").is_some();
    config_dir(config).filter(|dir| !moved && dir.is_absolute())
}

/// The longest folder name [`project_folder`] was compared with, and so the longest it gives.
const LONGEST_PROJECT_FOLDER: usize = 180;

/// The name Claude Code gives a project's folder under `<config dir>/projects`: its path with
/// everything but ASCII letters and digits written as `-`.
///
/// Read from the names of folders Claude Code 2.1.357 and earlier made
/// (`specs/writes-claude-notes-521/plan.md`), which hold `/`, `.`, `_` and `-` and no other such
/// character. `None` for any other, and for a longer path: how those are written was not seen.
pub fn project_folder(project: &str) -> Option<String> {
    let seen = |c: char| c.is_ascii_alphanumeric() || matches!(c, '/' | '.' | '_' | '-');
    let known = project.starts_with('/')
        && project.len() <= LONGEST_PROJECT_FOLDER
        && project.chars().all(seen);
    known.then(|| project.replace(['/', '.', '_'], "-"))
}

/// The transcript of `session` under `<config dir>/projects/*`, which is where Claude Code keeps it
/// whatever directory it ran in. `Ok(None)` is that there is none.
pub fn transcript_of(
    config: &std::path::Path,
    session: &str,
) -> std::io::Result<Option<std::path::PathBuf>> {
    let folders = match std::fs::read_dir(config.join("projects")) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        folders => folders?,
    };
    for folder in folders {
        let file = folder?.path().join(format!("{session}.jsonl"));
        if file.is_file() {
            return Ok(Some(file));
        }
    }
    Ok(None)
}

/// Whether `path`, read as text, names a file under `dir`.
///
/// The rule a plan file is recognised by, and exported so the host that later reads or
/// saves the recorded path asks this question rather than a copy of it: two spellings
/// of the rule would come to disagree about which directory a plan belongs to. The
/// separator after the prefix is required — without it `~/.claude/plans.md` and
/// `~/.claude/plansomething/` would both be under `~/.claude/plans`. A `..` anywhere
/// after the prefix is refused, because past one the prefix says nothing about where
/// the file is.
///
/// Text and nothing else: a link below `dir` can still lead out of it, so a caller
/// about to touch the file resolves it and checks again.
pub fn names_a_file_under(dir: &str, path: &str) -> bool {
    let dir = dir.trim_end_matches('/');
    !dir.is_empty()
        && path
            .strip_prefix(dir)
            .and_then(|rest| rest.strip_prefix('/'))
            .is_some_and(|rest| !rest.is_empty() && rest.split('/').all(|part| part != ".."))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn the_launched_binary_is_the_one_whose_version_decides_the_gate() {
        // A profile can pin an install other than the one discovery found, so the
        // probe runs the very name the launch will spawn, under the launch's env.
        let dir = tempfile::tempdir().unwrap();
        let new = dir.path().join("claude-new");
        let old = dir.path().join("claude-old");
        for (path, answer) in [
            (&new, "2.1.318 (Claude Code)"),
            (&old, "2.1.290 (Claude Code)"),
        ] {
            std::fs::write(path, format!("#!/bin/sh\necho '{answer}'\n")).unwrap();
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        let new_v = launched_version(new.to_str().unwrap(), &[], &[], "/").await;
        let old_v = launched_version(old.to_str().unwrap(), &[], &[], "/").await;
        assert_eq!(new_v.as_deref(), Some("2.1.318"));
        assert!(hooks::fails_closed(new_v.as_deref().unwrap()));
        assert!(!hooks::fails_closed(old_v.as_deref().unwrap()));
        let missing =
            launched_version(dir.path().join("absent").to_str().unwrap(), &[], &[], "/").await;
        assert!(
            missing.is_none(),
            "a binary that did not answer is no version"
        );
    }
    use crate::runtime::LaunchConfig;
    use tervin_core::ThreadId;

    fn config() -> LaunchConfig {
        LaunchConfig::new(ThreadId::new(), "/tmp")
    }

    /// A stand-in for the docker client in front of `claude`: it logs the arguments
    /// of every invocation, answers the handshake, optionally asks permission once
    /// the way the runtime does, and stays up until its stdin closes. No docker: what
    /// is under test is what the adapter does with a config that says "container".
    fn wrapped_launch(dir: &std::path::Path, asks: bool) -> (LaunchConfig, std::path::PathBuf) {
        use std::os::unix::fs::PermissionsExt;
        let program = dir.join("docker");
        let log = dir.join("invocations.log");
        std::fs::write(
            &program,
            r#"#!/bin/sh
echo "$*" >> "$FAKE_LOG"
case "$*" in *--version*) echo '2.1.318 (Claude Code)'; exit 0 ;; esac
read line
id=$(printf '%s' "$line" | sed 's/.*"request_id":"\([^"]*\)".*/\1/')
printf '{"type":"control_response","response":{"subtype":"success","request_id":"%s"}}\n' "$id"
if [ -n "$FAKE_ASKS" ]; then
  printf '{"type":"control_request","request_id":"r1","request":{"subtype":"can_use_tool","tool_name":"Bash","input":{"command":"ls"}}}\n'
fi
cat > /dev/null
"#,
        )
        .unwrap();
        std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
        let mut config = LaunchConfig::new(ThreadId::new(), dir.to_string_lossy());
        config.binary = Some(program.to_string_lossy().into_owned());
        config.env = vec![("FAKE_LOG".into(), log.to_string_lossy().into_owned())];
        if asks {
            config.env.push(("FAKE_ASKS".into(), "1".into()));
        }
        config.isolation = tervin_core::Isolation::Container;
        (config, log)
    }

    /// A runtime that would install the hook gate on a bare launch: it has an arbiter
    /// and knows its own executable.
    /// Calls whose timeline nobody reads.
    fn calls() -> Calls {
        Calls {
            normalizer: Arc::new(Mutex::new(Normalizer::new(
                tervin_core::ThreadId::new(),
                AgentIdentity::new("claude-code", "Claude Code", Tier::Structured),
                "/w",
                None,
            ))),
            out: Out::new((mpsc::unbounded_channel().0, mpsc::unbounded_channel().0)),
        }
    }

    fn gating_runtime() -> ClaudeCodeRuntime {
        struct Yes;
        #[async_trait]
        impl PermissionArbiter for Yes {
            async fn decide(&self, _: ArbiterRequest<'_>) -> ArbiterDecision {
                ArbiterDecision::Allow
            }
        }
        let rt = ClaudeCodeRuntime::new().with_arbiter(Arc::new(Yes));
        assert!(rt.executable.is_some());
        rt
    }

    /// Spec 026 T006, on the answer measured on 2.1.358: `--setting-sources ""` unloads the
    /// person's hooks and not Tervin's, whose file is named by `--settings`. The stand-in answers
    /// as that run did, with one silent hook run for the call.
    #[tokio::test]
    async fn a_profile_with_setting_sources_launches_and_lists_no_user_hook_run() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let program = dir.path().join("claude");
        let log = dir.path().join("argv");
        std::fs::write(
            &program,
            r#"#!/bin/sh
case "$*" in *--version*) echo '2.1.358 (Claude Code)'; exit 0 ;; esac
printf '%s\n' "$@" > "$FAKE_LOG"
for settings; do :; done
sock=$(sed -n 's/.*"\(.*\.sock\)".*/\1/p' "$settings" | head -1)
echo '{"hook_event_name":"SessionStart"}' | nc -U "$sock" > /dev/null
read line
id=$(printf '%s' "$line" | sed 's/.*"request_id":"\([^"]*\)".*/\1/')
printf '{"type":"control_response","response":{"subtype":"success","request_id":"%s"}}\n' "$id"
cat <<'LINES'
{"type":"assistant","message":{"content":[{"type":"tool_use","id":"t1","name":"Bash","input":{"command":"git status"}}]}}
{"type":"system","subtype":"hook_started","hook_id":"h1","hook_name":"PreToolUse:Bash","hook_event":"PreToolUse"}
{"type":"system","subtype":"hook_response","hook_id":"h1","hook_name":"PreToolUse:Bash","hook_event":"PreToolUse","stdout":"","stderr":"","exit_code":0,"outcome":"success"}
{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"t1","is_error":false,"content":"clean"}]}}
LINES
cat > /dev/null
"#,
        )
        .unwrap();
        std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
        let mut config = LaunchConfig::new(ThreadId::new(), dir.path().to_string_lossy());
        config.binary = Some(program.to_string_lossy().into_owned());
        config.env = vec![("FAKE_LOG".into(), log.to_string_lossy().into_owned())];
        config.extra_args = vec!["--setting-sources".into(), String::new()];

        let mut launched = gating_runtime().launch(config).await.expect("no launch");
        let mut seen = Vec::new();
        while !seen.contains(&"command.completed") {
            let next =
                tokio::time::timeout(std::time::Duration::from_secs(20), launched.events.recv());
            seen.push(next.await.expect("no result").expect("ended").kind());
        }
        let runs = launched.session.session_metadata().hook_runs;
        let _ = launched.session.shutdown().await;

        let argv = std::fs::read_to_string(&log).unwrap();
        let argv: Vec<&str> = argv.lines().collect();
        let sources: Vec<_> = argv
            .windows(2)
            .filter(|a| a[0] == "--setting-sources")
            .collect();
        assert_eq!(
            sources,
            [["--setting-sources", ""]],
            "Tervin adds none of its own"
        );
        assert!(argv.contains(&"--settings"), "Tervin's gate is not loaded");
        assert_eq!(runs.len(), 1);
        assert!(
            runs[0].is_tervin,
            "a run nobody configured is listed as the person's"
        );
        assert!(!seen.contains(&"tool.rewritten"));
    }

    /// With no gate there is no hook to hear from, so nothing is started (#1070).
    #[tokio::test]
    async fn a_launch_whose_gate_could_not_be_made_starts_nothing() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let program = dir.path().join("claude");
        std::fs::write(
            &program,
            "#!/bin/sh\ncase \"$*\" in *--version*) echo '2.1.358 (Claude Code)'; exit 0 ;; esac\n\
             touch started\n",
        )
        .unwrap();
        std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
        let mut config = LaunchConfig::new(ThreadId::new(), dir.path().to_string_lossy());
        config.binary = Some(program.to_string_lossy().into_owned());
        let mut runtime = gating_runtime();
        runtime.executable = None;
        let Err(why) = runtime.launch(config).await else {
            panic!("it was started");
        };
        assert!(why.to_string().contains("nothing could check"), "{why}");
        assert!(!dir.path().join("started").exists());
    }

    /// What the launch was given, and nothing where the process may use another (#521).
    #[tokio::test]
    async fn a_launch_tells_the_arbiter_the_config_folder_it_was_given_or_none() {
        type Told = Arc<Mutex<Vec<Option<std::path::PathBuf>>>>;
        struct Hears(Told);
        #[async_trait]
        impl PermissionArbiter for Hears {
            fn keeps_notes_in(&self, _: &ThreadId, folder: Option<std::path::PathBuf>) {
                self.0.lock().push(folder);
            }
            async fn decide(&self, _: ArbiterRequest<'_>) -> ArbiterDecision {
                ArbiterDecision::Allow
            }
        }
        use tervin_core::Isolation::{Container, Worktree};
        let default = dirs::home_dir().map(|home| home.join(".claude"));
        for (isolation, set, home, expected) in [
            (Worktree, "/accounts/b", None, Some("/accounts/b".into())),
            // Removed, so the default applies whatever Tervin was started with.
            (Worktree, "", None, default),
            (Worktree, "accounts/b", None, None),
            (Worktree, "/accounts/b", Some("/other"), None),
            (Worktree, "", Some("/other"), None),
            (Container, "/accounts/b", None, None),
        ] {
            let dir = tempfile::tempdir().unwrap();
            let (mut config, _log) = wrapped_launch(dir.path(), false);
            config.isolation = isolation;
            config.env.push(("CLAUDE_CONFIG_DIR".into(), set.into()));
            config
                .env
                .extend(home.map(|home: &str| ("HOME".into(), home.into())));
            let told = Told::default();
            let runtime = ClaudeCodeRuntime::new().with_arbiter(Arc::new(Hears(told.clone())));
            let launched = runtime.launch(config).await.unwrap();
            assert_eq!(*told.lock(), [expected], "{isolation:?} {set}");
            launched.session.shutdown().await.unwrap();
        }
    }

    #[tokio::test]
    async fn a_permission_mode_claude_refuses_is_not_taken_as_set() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let (mut config, _log) = wrapped_launch(dir.path(), false);
        // The handshake succeeds, and the mode change that follows is refused.
        let program = dir.path().join("refuses");
        std::fs::write(
            &program,
            r#"#!/bin/sh
case "$*" in *--version*) echo '2.1.318 (Claude Code)'; exit 0 ;; esac
for subtype in success error; do
  read line
  id=$(printf '%s' "$line" | sed 's/.*"request_id":"\([^"]*\)".*/\1/')
  printf '{"type":"control_response","response":{"subtype":"%s","request_id":"%s","error":"not now"}}\n' "$subtype" "$id"
done
cat > /dev/null
"#,
        )
        .unwrap();
        std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
        config.binary = Some(program.to_string_lossy().into_owned());
        let launched = gating_runtime().launch(config).await.unwrap();
        let refused = launched.session.set_permission_mode("acceptEdits").await;
        assert!(refused.is_err(), "a refused mode was reported as set");
        assert_ne!(
            launched
                .session
                .session_metadata()
                .permission_mode
                .as_deref(),
            Some("acceptEdits")
        );
        let _ = launched.session.shutdown().await;
    }

    #[tokio::test]
    async fn a_containerised_claude_launch_carries_no_hook_settings_argument() {
        let dir = tempfile::tempdir().unwrap();
        let (config, log) = wrapped_launch(dir.path(), false);
        let launched = gating_runtime().launch(config).await.unwrap();
        let invocations = std::fs::read_to_string(&log).unwrap();
        assert!(
            invocations.contains("--output-format stream-json"),
            "{invocations}"
        );
        assert!(!invocations.contains("--settings"), "{invocations}");
        let _ = launched.session.shutdown().await;
    }

    #[tokio::test]
    async fn a_role_that_asks_or_only_plans_is_refused_where_no_gate_would_hold_it() {
        use tervin_core::PermissionLevel::{Ask, Plan};
        let ungated = ClaudeCodeRuntime {
            arbiter: None,
            ..gating_runtime()
        };
        for (rt, isolation) in [
            (gating_runtime(), tervin_core::Isolation::Container),
            (ungated, tervin_core::Isolation::Worktree),
        ] {
            for level in [Ask, Plan] {
                let dir = tempfile::tempdir().unwrap();
                let (mut config, log) = wrapped_launch(dir.path(), false);
                config.isolation = isolation;
                config.permission_level = level;
                let refused = rt.launch(config).await;
                assert!(matches!(refused, Err(RuntimeError::Unsupported { .. })));
                let ran = std::fs::read_to_string(&log).unwrap_or_default();
                assert!(!ran.contains("stream-json"), "an agent was started: {ran}");
            }
        }
    }

    #[tokio::test]
    async fn a_role_that_asks_or_only_plans_is_refused_on_a_claude_code_whose_hook_fails_open() {
        let dir = tempfile::tempdir().unwrap();
        let (mut config, log) = wrapped_launch(dir.path(), false);
        let program = dir.path().join("docker");
        let old = std::fs::read_to_string(&program)
            .unwrap()
            .replace("2.1.318", "2.1.294");
        std::fs::write(&program, old).unwrap();
        config.isolation = tervin_core::Isolation::Worktree;
        config.permission_level = tervin_core::PermissionLevel::Plan;
        let refused = gating_runtime().launch(config).await;
        assert!(refused.is_err_and(|e| e.to_string().contains("2.1.295")));
        let ran = std::fs::read_to_string(&log).unwrap_or_default();
        assert!(!ran.contains("stream-json"), "an agent was started: {ran}");
    }

    #[tokio::test]
    async fn a_task_with_a_token_limit_is_refused_where_no_gate_would_hold_it_and_one_without_is_not(
    ) {
        let ungated = ClaudeCodeRuntime {
            arbiter: None,
            ..gating_runtime()
        };
        // The gate fails open, it is not installed, and there is none inside a container.
        for (rt, isolation, version) in [
            (
                gating_runtime(),
                tervin_core::Isolation::Worktree,
                "2.1.294",
            ),
            (ungated, tervin_core::Isolation::Worktree, "2.1.318"),
            (
                gating_runtime(),
                tervin_core::Isolation::Container,
                "2.1.318",
            ),
        ] {
            let dir = tempfile::tempdir().unwrap();
            let (mut config, log) = wrapped_launch(dir.path(), false);
            let program = dir.path().join("docker");
            let script = std::fs::read_to_string(&program)
                .unwrap()
                .replace("2.1.318", version);
            std::fs::write(&program, script).unwrap();
            config.isolation = isolation;
            config.token_limited = true;
            let refused = rt.launch(config).await;
            assert!(
                refused.is_err_and(|e| e.to_string().contains("a Task with a token limit")),
                "{version} {isolation:?}"
            );
            let ran = std::fs::read_to_string(&log).unwrap_or_default();
            assert!(!ran.contains("stream-json"), "an agent was started: {ran}");
        }
        let dir = tempfile::tempdir().unwrap();
        let (mut config, _log) = wrapped_launch(dir.path(), false);
        let program = dir.path().join("docker");
        let script = std::fs::read_to_string(&program)
            .unwrap()
            .replace("2.1.318", "2.1.294");
        std::fs::write(&program, script).unwrap();
        config.isolation = tervin_core::Isolation::Worktree;
        let launched = gating_runtime()
            .launch(config)
            .await
            .expect("no limit, no refusal");
        let _ = launched.session.shutdown().await;
    }

    #[tokio::test]
    async fn a_narrower_role_is_refused_where_no_hook_is_installed_and_launched_where_one_is() {
        // Replan-us3 (review P1): under a Role narrower than all six the hook is the only
        // check on Claude, so a launch it would not run under is refused, as a strict Role's
        // is. A hook that fails open is still installed, and the preview says so.
        let narrow = || Some([tervin_core::ToolKind::Read].into_iter().collect());
        let ungated = ClaudeCodeRuntime {
            arbiter: None,
            ..gating_runtime()
        };
        for (rt, isolation) in [
            (ungated, tervin_core::Isolation::Worktree),
            (gating_runtime(), tervin_core::Isolation::Container),
        ] {
            let dir = tempfile::tempdir().unwrap();
            let (mut config, log) = wrapped_launch(dir.path(), false);
            config.isolation = isolation;
            config.role_tools = narrow();
            let refused = rt.launch(config).await;
            assert!(
                refused.is_err_and(|e| e
                    .to_string()
                    .contains("a Role that holds fewer than all six kinds of tool")),
                "{isolation:?}"
            );
            let ran = std::fs::read_to_string(&log).unwrap_or_default();
            assert!(!ran.contains("stream-json"), "an agent was started: {ran}");
        }
        let dir = tempfile::tempdir().unwrap();
        let (mut config, _log) = wrapped_launch(dir.path(), false);
        let program = dir.path().join("docker");
        let script = std::fs::read_to_string(&program)
            .unwrap()
            .replace("2.1.318", "2.1.294");
        std::fs::write(&program, script).unwrap();
        config.isolation = tervin_core::Isolation::Worktree;
        config.role_tools = narrow();
        let launched = gating_runtime()
            .launch(config)
            .await
            .expect("a hook is installed, so the Role is held");
        let _ = launched.session.shutdown().await;
    }

    #[tokio::test]
    async fn a_claude_code_whose_hook_fails_open_says_a_token_limit_is_not_supported() {
        use std::os::unix::fs::PermissionsExt;
        let limit = |version: &str| {
            let version = version.to_string();
            async move {
                let dir = tempfile::tempdir().unwrap();
                let script = dir.path().join("claude");
                std::fs::write(
                    &script,
                    format!("#!/bin/sh\necho '{version} (Claude Code)'\nexit 0\n"),
                )
                .unwrap();
                std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
                let mut rt = ClaudeCodeRuntime::new();
                rt.binary = script.display().to_string();
                rt.discover().await;
                rt.launch_options().token_limit
            }
        };
        assert_eq!(limit("2.1.318").await, CapabilityLevel::Supported);
        let old = limit("2.1.294").await;
        assert!(old.note().is_some_and(|n| n.contains("2.1.295")), "{old:?}");
        assert!(
            matches!(old, CapabilityLevel::Unsupported { .. }),
            "{old:?}"
        );
    }

    #[tokio::test]
    async fn a_containerised_claude_session_is_partial_and_says_the_hook_does_not_reach_inside() {
        let dir = tempfile::tempdir().unwrap();
        let (config, _log) = wrapped_launch(dir.path(), false);
        let launched = gating_runtime().launch(config).await.unwrap();
        assert_eq!(
            launched.session.capabilities().native_permission_bridge,
            CapabilityLevel::partial(CONTAINER_GATE_NOTE)
        );
        let permissions = launched.session.permissions();
        assert!(!permissions.tervin_can_intercept);
        assert_eq!(permissions.explanation, CONTAINER_GATE_NOTE);
        let _ = launched.session.shutdown().await;
    }

    #[tokio::test]
    async fn a_permission_request_over_stdio_upgrades_a_containerised_session_as_it_does_a_bare_one(
    ) {
        let dir = tempfile::tempdir().unwrap();
        let (config, _log) = wrapped_launch(dir.path(), true);
        let launched = gating_runtime().launch(config).await.unwrap();
        let asked = async {
            while launched.session.capabilities().native_permission_bridge
                != CapabilityLevel::Supported
            {
                tokio::time::sleep(std::time::Duration::from_millis(20)).await;
            }
        };
        tokio::time::timeout(std::time::Duration::from_secs(10), asked)
            .await
            .expect("the request over stdio never upgraded the bridge");
        assert!(launched.session.permissions().tervin_can_intercept);
        let _ = launched.session.shutdown().await;
    }

    #[tokio::test]
    async fn a_containerised_launch_does_not_start_a_container_to_read_a_version() {
        let invocations = |contained: bool| async move {
            let dir = tempfile::tempdir().unwrap();
            let (mut config, log) = wrapped_launch(dir.path(), false);
            if !contained {
                config.isolation = tervin_core::Isolation::Worktree;
            }
            // No arbiter, so the bare half installs no hook and touches nothing shared.
            let launched = ClaudeCodeRuntime::new().launch(config).await.unwrap();
            let _ = launched.session.shutdown().await;
            std::fs::read_to_string(&log).unwrap()
        };
        let bare = invocations(false).await;
        assert_eq!(
            bare.lines().count(),
            2,
            "a bare launch reads a version first: {bare}"
        );
        let contained = invocations(true).await;
        assert_eq!(contained.lines().count(), 1, "{contained}");
        assert!(!contained.contains("--version"));
    }

    #[test]
    fn launch_args_request_a_persistent_structured_session() {
        let rt = ClaudeCodeRuntime::new();
        let args = rt.build_args(&config(), None, None).unwrap();
        let joined = args.join(" ");
        // Both directions must be stream-json, or the session is one-shot.
        assert!(joined.contains("--input-format stream-json"));
        assert!(joined.contains("--output-format stream-json"));
        // Without --verbose the stream collapses to a single result message.
        assert!(args.iter().any(|a| a == "--verbose"));
    }

    #[test]
    fn launch_args_bring_the_runtimes_permission_prompt_to_tervin() {
        let prompt_tools = |rt: &ClaudeCodeRuntime, extra: &[&str]| {
            let mut config = config();
            config.extra_args = extra.iter().map(|a| a.to_string()).collect();
            let args = rt.build_args(&config, None, None).unwrap();
            args.windows(2)
                .filter(|pair| pair[0].starts_with("--permission-prompt-tool"))
                .map(|pair| pair.join(" "))
                .collect::<Vec<_>>()
        };
        let gating = gating_runtime();
        assert_eq!(
            prompt_tools(&gating, &[]),
            ["--permission-prompt-tool stdio"]
        );
        // One the profile names stays the only one, in either spelling.
        assert_eq!(
            prompt_tools(
                &gating,
                &["--permission-prompt-tool", "mcp__review__approve"]
            ),
            ["--permission-prompt-tool mcp__review__approve"]
        );
        assert_eq!(
            prompt_tools(&gating, &["--permission-prompt-tool=mcp__review__approve"]),
            ["--permission-prompt-tool=mcp__review__approve -p"]
        );
        // With nobody to ask, Tervin could only refuse what a hook of the person's own allows.
        assert!(prompt_tools(&ClaudeCodeRuntime::new(), &[]).is_empty());
    }

    #[test]
    fn resume_passes_the_runtime_session_id() {
        let rt = ClaudeCodeRuntime::new();
        let args = rt.build_args(&config(), Some("abc-123"), None).unwrap();
        let i = args
            .iter()
            .position(|a| a == "--resume")
            .expect("no --resume");
        assert_eq!(args[i + 1], "abc-123");
    }

    #[test]
    fn model_and_effort_are_passed_only_when_chosen() {
        let rt = ClaudeCodeRuntime::new();

        // Nothing chosen: neither flag appears, so the CLI's own configuration and
        // the user's defaults decide. Passing an empty value would override them.
        let bare = rt.build_args(&config(), None, None).unwrap();
        assert!(!bare.iter().any(|a| a == "--model"));
        assert!(!bare.iter().any(|a| a == "--effort"));

        let mut cfg = config();
        cfg.model = Some("opus".into());
        cfg.effort = Some("high".into());
        let args = rt.build_args(&cfg, None, None).unwrap();
        let m = args
            .iter()
            .position(|a| a == "--model")
            .expect("no --model");
        assert_eq!(args[m + 1], "opus");
        let e = args
            .iter()
            .position(|a| a == "--effort")
            .expect("no --effort");
        assert_eq!(args[e + 1], "high");
    }

    #[tokio::test]
    async fn a_binary_that_ran_is_observed_even_when_its_version_probe_fails() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let script = dir.path().join("claude");
        std::fs::write(&script, "#!/bin/sh\nexit 1\n").unwrap();
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
        let mut rt = ClaudeCodeRuntime::new();
        rt.binary = script.display().to_string();
        let found = rt.discover().await;
        assert!(!found.available, "a failed --version is not ready");
        assert_eq!(found.presence, crate::runtime::Presence::Observed);
    }

    /// A `claude` that answers `--version` as 2.1.326 does and `--help` with `help`, which
    /// is shell: a heredoc's body, or commands that print and exit as they choose.
    fn claude_answering_help(help: &str) -> (tempfile::TempDir, ClaudeCodeRuntime) {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let script = dir.path().join("claude");
        std::fs::write(
            &script,
            format!(
                "#!/bin/sh\ncase \"$1\" in\n--version) echo '2.1.326 (Claude Code)' ;;\n--help)\n{help}\n;;\nesac\n"
            ),
        )
        .unwrap();
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
        let mut rt = ClaudeCodeRuntime::new();
        rt.binary = script.display().to_string();
        (dir, rt)
    }

    /// The lines of 2.1.326's `--help` (read 2026-11-17) nearest the flag that is not there.
    const HELP_WITHOUT_CHANNELS: &str = "cat <<'HELP'
Usage: claude [options] [command] [prompt]
  --permission-prompts <target>         Who answers permission prompts
  --remote-control [name]               Start an interactive session with Remote Control
  --remote-control-session-name-prefix <prefix>
HELP";

    fn relay_reason(level: &CapabilityLevel) -> &str {
        match level {
            CapabilityLevel::Unsupported { reason } => reason,
            other => panic!("the relay must be a stated absence, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn a_claude_whose_help_lists_no_channels_says_so_as_the_relays_reason() {
        let (_dir, rt) = claude_answering_help(HELP_WITHOUT_CHANNELS);
        let found = rt.discover().await;
        assert!(found.available, "{:?}", found.notes);
        let reason = relay_reason(&found.capabilities.channel_relay);
        assert!(reason.contains("lists no `--channels`"), "{reason}");
        // Read once and kept: the adapter's own declaration says the same after discovery.
        assert_eq!(relay_reason(&rt.capabilities().channel_relay), reason);
    }

    #[tokio::test]
    async fn a_claude_whose_help_lists_channels_is_still_not_relayed_while_tervin_passes_no_flag() {
        let (_dir, rt) = claude_answering_help(
            "cat <<'HELP'
Usage: claude [options] [command] [prompt]
  --channels <servers...>               Opt in to channel servers for this session
HELP",
        );
        let found = rt.discover().await;
        let reason = relay_reason(&found.capabilities.channel_relay);
        assert!(reason.contains("lists `--channels`"), "{reason}");
        assert!(reason.contains("without"), "{reason}");
    }

    #[tokio::test]
    async fn a_claude_whose_help_cannot_be_read_never_says_it_lists_no_channels() {
        // A failed help, and one longer than the probe reads: neither is an observation of
        // the flag's absence, so neither may be reported as one.
        for help in ["exit 1", "head -c 300000 /dev/zero | tr '\\0' x"] {
            let (_dir, rt) = claude_answering_help(help);
            let found = rt.discover().await;
            assert!(found.available, "{help}: {:?}", found.notes);
            let reason = relay_reason(&found.capabilities.channel_relay);
            assert!(!reason.contains("lists"), "{help}: {reason}");
            assert_eq!(reason, RELAY_NOT_PASSED, "{help}");
        }
    }

    #[tokio::test]
    async fn an_older_discovery_that_finishes_last_never_replaces_a_newer_reading() {
        // The first `--help` is slow and lists the flag; every later one fails. The first
        // discovery starts first and finishes last, which is the order the app's own cache
        // discards, so the runtime has to keep the second's reading as well.
        let (dir, rt) = claude_answering_help(
            "if [ ! -e \"$0.asked\" ]; then touch \"$0.asked\"; sleep 1; \
             echo '  --channels <servers...>'; else exit 1; fi",
        );
        let rt = Arc::new(rt);
        let older = tokio::spawn({
            let rt = Arc::clone(&rt);
            async move { rt.discover().await }
        });
        let asked = dir.path().join("claude.asked");
        while !asked.exists() {
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
        let newer = rt.discover().await;
        assert_eq!(
            relay_reason(&newer.capabilities.channel_relay),
            RELAY_NOT_PASSED
        );
        let older = older.await.unwrap();
        assert_eq!(
            relay_reason(&rt.capabilities().channel_relay),
            RELAY_NOT_PASSED,
            "the slower, older reading replaced the newer one"
        );
        // And the late result itself does not carry the reading it lost to.
        assert_eq!(
            relay_reason(&older.capabilities.channel_relay),
            RELAY_NOT_PASSED
        );
    }

    #[tokio::test]
    async fn a_claude_session_is_started_without_channels_and_says_so() {
        let dir = tempfile::tempdir().unwrap();
        let (config, log) = wrapped_launch(dir.path(), false);
        let launched = gating_runtime().launch(config).await.unwrap();
        let invocations = std::fs::read_to_string(&log).unwrap();
        assert!(!invocations.contains("--channels"), "{invocations}");
        assert_eq!(
            relay_reason(&launched.session.capabilities().channel_relay),
            RELAY_NOT_PASSED
        );
        let _ = launched.session.shutdown().await;
    }

    #[test]
    fn an_effort_outside_the_token_syntax_never_reaches_claude_argv() {
        let rt = ClaudeCodeRuntime::new();
        for effort in ["\"high\"", "true", "-x", "HIGH"] {
            let mut cfg = config();
            cfg.effort = Some(effort.into());
            let refused = rt.build_args(&cfg, None, None);
            assert!(refused.is_err(), "{effort:?} became argv: {refused:?}");
        }
    }

    #[test]
    fn every_effort_claude_offers_is_a_token() {
        for effort in effort_choices() {
            assert!(
                effort.value.is_empty() || crate::runtime::is_effort_token(&effort.value),
                "{:?} is offered and would be refused",
                effort.value
            );
        }
    }

    #[test]
    fn the_offered_efforts_are_exactly_the_ones_the_cli_accepts() {
        // This list has to be exact in a way the model list does not. An
        // unrecognised `--effort` value is a warning, not an error: the CLI falls
        // back to the default and runs anyway, so a wrong entry here produces a
        // session that reports one effort and spends another. These five are what
        // the binary names when it rejects a value.
        let offered: Vec<String> = effort_choices()
            .into_iter()
            .map(|c| c.value)
            .filter(|v| !v.is_empty())
            .collect();
        assert_eq!(offered, ["low", "medium", "high", "xhigh", "max"]);
    }

    #[test]
    fn the_offered_models_are_aliases_rather_than_pinned_identifiers() {
        // A pinned id fails by quietly running last year's model, since the old name
        // still resolves. An alias is documented to track whatever is current, so
        // the list cannot rot into silently wrong.
        for choice in model_choices() {
            assert!(
                !choice.value.starts_with("claude-"),
                "{} is a pinned identifier, not an alias",
                choice.value
            );
        }
        let values: Vec<String> = model_choices().into_iter().map(|c| c.value).collect();
        assert!(values.contains(&String::new()), "no way to express 'unset'");
    }

    #[test]
    fn every_name_the_table_holds_maps_to_one_kind_and_mcp_names_to_mcp() {
        use tervin_core::ToolKind::*;
        for (name, kind) in [
            ("Read", Read),
            ("Glob", Read),
            ("Grep", Read),
            ("LS", Read),
            ("NotebookRead", Read),
            ("Edit", Edit),
            ("Write", Edit),
            ("MultiEdit", Edit),
            ("NotebookEdit", Edit),
            ("Bash", Shell),
            ("BashOutput", Shell),
            ("KillShell", Shell),
            ("WebFetch", Web),
            ("WebSearch", Web),
            ("Task", Subagent),
            ("Agent", Subagent),
            ("mcp__github__create_issue", Mcp),
        ] {
            assert_eq!(tool_kind(name), Some(kind), "{name}");
        }
        for unclassified in ["TodoWrite", "ExitPlanMode", "read", "mcp_", ""] {
            assert_eq!(tool_kind(unclassified), None, "{unclassified}");
        }
        let mut seen = std::collections::BTreeSet::new();
        for (_, names) in CLAUDE_TOOLS {
            for name in *names {
                assert!(seen.insert(*name), "{name} is in two kinds");
            }
        }
    }

    #[test]
    fn a_role_without_a_kind_passes_its_tool_names_as_disallowed() {
        use tervin_core::ToolKind::*;
        let rt = ClaudeCodeRuntime::new();
        let mut cfg = config();
        cfg.disallowed_tools = vec!["Bash(rm *)".into()];
        cfg.role_tools = Some([Read, Shell, Mcp].into_iter().collect());
        let args = rt.build_args(&cfg, None, None).unwrap();
        let j = args.iter().position(|a| a == "--disallowed-tools").unwrap();
        assert_eq!(
            args[j + 1],
            "Bash(rm *) Edit Write MultiEdit NotebookEdit WebFetch WebSearch Task Agent"
        );
        // Every kind held, or no Role: nothing added.
        for tools in [Some(tervin_core::ToolKind::ALL.into_iter().collect()), None] {
            cfg.disallowed_tools.clear();
            cfg.role_tools = tools;
            let args = rt.build_args(&cfg, None, None).unwrap();
            assert!(!args.iter().any(|a| a == "--disallowed-tools"));
        }
    }

    #[test]
    fn policy_is_pushed_down_to_the_runtime() {
        // Rules must apply before an action runs, not only after Tervin sees it.
        let rt = ClaudeCodeRuntime::new();
        let mut cfg = config();
        cfg.allowed_tools = vec!["Bash(git *)".into(), "Read".into()];
        cfg.disallowed_tools = vec!["WebFetch".into()];
        let args = rt.build_args(&cfg, None, None).unwrap();

        let i = args.iter().position(|a| a == "--allowed-tools").unwrap();
        assert_eq!(args[i + 1], "Bash(git *) Read");
        let j = args.iter().position(|a| a == "--disallowed-tools").unwrap();
        assert_eq!(args[j + 1], "WebFetch");
    }

    #[test]
    fn a_profile_chooses_the_executable_and_its_own_flags_come_first() {
        // Without this a profile could only change environment, and "run this
        // build of the agent" would be unexpressible.
        let rt = ClaudeCodeRuntime::new();
        let mut cfg = config();
        cfg.binary = Some("/opt/builds/claude-next".into());
        cfg.extra_args = vec!["--settings".into(), "/tmp/work.json".into()];

        assert_eq!(rt.binary_for(&cfg), "/opt/builds/claude-next");

        let args = rt.build_args(&cfg, None, None).unwrap();
        assert_eq!(args[0], "--settings");
        assert_eq!(args[1], "/tmp/work.json");
        // The protocol flags must still be there, after the profile's.
        assert!(args.iter().any(|a| a == "--verbose"));
        assert!(args
            .windows(2)
            .any(|w| w[0] == "--output-format" && w[1] == "stream-json"));
    }

    #[test]
    fn an_mcp_offer_adds_only_the_previewed_arguments_after_the_profile() {
        let rt = ClaudeCodeRuntime::new();
        let mut cfg = config();
        cfg.extra_args = vec!["--settings".into(), "/tmp/work.json".into()];
        let server =
            crate::mcp::OfferedServer::new("proofmesh", "/opt/Proof Mesh/bin", vec!["mcp".into()])
                .unwrap();
        let preview = rt.mcp_offer(&server).unwrap();
        assert_eq!(shell_words::split(&preview).unwrap(), server.claude_args());
        for resume in [None, Some("abc-123")] {
            let mut expected = rt.build_args(&cfg, resume, None).unwrap();
            assert!(!expected.iter().any(|a| a == "--mcp-config"));
            let after_profile = cfg.extra_args.len();
            expected.splice(after_profile..after_profile, server.claude_args());
            let mut offered = cfg.clone();
            offered.offered_mcp = Some(server.clone());
            assert_eq!(rt.build_args(&offered, resume, None).unwrap(), expected);
        }
    }

    #[test]
    fn an_empty_profile_binary_falls_back_to_the_default() {
        let rt = ClaudeCodeRuntime::new();
        let mut cfg = config();
        cfg.binary = Some("   ".into());
        assert_eq!(rt.binary_for(&cfg), rt.binary);
    }

    #[test]
    fn the_hook_settings_are_passed_with_the_merging_flag() {
        // `--settings` loads additional settings. Anything that replaced the user's
        // configuration instead would be a serious regression, so the flag matters
        // as much as the file.
        let rt = ClaudeCodeRuntime::new();
        let settings = std::path::Path::new("/run/tervin/hooks-thr_x.json");
        let args = rt.build_args(&config(), None, Some(settings)).unwrap();

        let i = args
            .iter()
            .position(|a| a == "--settings")
            .expect("no --settings");
        assert_eq!(args[i + 1], "/run/tervin/hooks-thr_x.json");
    }

    #[test]
    fn a_profile_argument_cannot_displace_the_gate() {
        // The settings flag goes last on purpose: a profile that also passes
        // --settings must not end up shadowing Tervin's gate.
        let rt = ClaudeCodeRuntime::new();
        let mut cfg = config();
        cfg.extra_args = vec!["--settings".into(), "/tmp/mine.json".into()];
        let args = rt
            .build_args(&cfg, None, Some(std::path::Path::new("/run/gate.json")))
            .unwrap();

        let last = args
            .iter()
            .rposition(|a| a == "--settings")
            .expect("no --settings");
        assert_eq!(
            args[last + 1],
            "/run/gate.json",
            "Tervin's gate must be the last settings source"
        );
    }

    #[test]
    fn no_settings_flag_appears_when_there_is_no_gate() {
        let rt = ClaudeCodeRuntime::new();
        let args = rt.build_args(&config(), None, None).unwrap();
        assert!(!args.iter().any(|a| a == "--settings"));
    }

    #[tokio::test]
    async fn no_arbiter_means_no_gate_rather_than_a_broken_one() {
        // A hook that cannot answer is a non-blocking error, so a broken gate looks
        // exactly like no gate. Registering one anyway would have Tervin claim a
        // gate it does not have.
        let rt = ClaudeCodeRuntime::new();
        let (gate, notes) = rt
            .start_gate(
                &config(),
                calls(),
                Box::new(|_| {}),
                false,
                hooks::REGISTERED_EVENTS,
                None,
            )
            .await;
        assert!(gate.is_none());
        assert!(
            notes.is_empty(),
            "nothing to warn about: none was asked for"
        );
    }

    #[tokio::test]
    async fn an_unresolvable_executable_disables_the_gate_loudly() {
        struct Yes;
        #[async_trait]
        impl PermissionArbiter for Yes {
            async fn decide(&self, _: ArbiterRequest<'_>) -> ArbiterDecision {
                ArbiterDecision::Allow
            }
        }

        let rt = ClaudeCodeRuntime {
            binary: "claude".to_string(),
            arbiter: Some(Arc::new(Yes)),
            executable: None,
            relay: RelayReading::unread(),
            tasks: None,
            prompt_limit: crate::runtime::FIRST_PROMPT,
            fork_seen: Arc::default(),
        };
        let (gate, notes) = rt
            .start_gate(
                &config(),
                calls(),
                Box::new(|_| {}),
                false,
                hooks::REGISTERED_EVENTS,
                None,
            )
            .await;
        assert!(gate.is_none());
        assert!(
            notes.iter().any(|n| n.contains("nothing could check")),
            "the user must be told the gate is absent: {notes:?}"
        );
    }

    /// The host's event pump, which is what persists: each event, stored with the body its
    /// pointer names, through the pump's own [`crate::runtime::RawBodies`].
    fn consume(
        events: &mut mpsc::UnboundedReceiver<TervinEvent>,
        raws: &mut mpsc::UnboundedReceiver<(String, String)>,
    ) -> Vec<(TervinEvent, Option<String>)> {
        let mut bodies = crate::runtime::RawBodies::default();
        let mut persisted = Vec::new();
        while let Ok(event) = events.try_recv() {
            let body = bodies.take(raws, &event);
            persisted.push((event, body));
        }
        persisted
    }

    #[test]
    fn a_stream_event_keeps_its_raw_when_the_hook_observer_arrives_before_it_is_published() {
        // Code review round 1, finding 1, on its recorded inputs: line 22 of the recorded
        // stream and the same subagent's `SubagentStart`. The stream is held where the
        // review's interleaving put the observer, its start normalized and its raw in the
        // sink, and the observer arrives then. Rendezvous channels and no sleep: with one
        // critical section the answer cannot depend on scheduling.
        //
        // Against a split one it can, because the gap is a window no test can hold the
        // stream in, so this is a race there and not a proof. Measured 2026-11-16 against
        // the shape this fixed (the drain under a second hold, the sends after it): one
        // pass failed 40 of 300 runs, and these passes 46 of 50.
        for _ in 0..REPEATS {
            observer_arrives_while_the_stream_is_mid_turn();
        }
    }

    /// Passes per run. More passes raise the odds of catching a split critical section and
    /// cost about 0.1 ms each.
    const REPEATS: usize = 200;

    fn observer_arrives_while_the_stream_is_mid_turn() {
        let line: Value = serde_json::from_str(
            include_str!("../../tests/fixtures/claude-stream/subagent-with-hooks.jsonl")
                .lines()
                .nth(21)
                .unwrap(),
        )
        .unwrap();
        assert_eq!(line["subtype"], "task_started");
        let hook: Value = serde_json::from_str(include_str!(
            "../../tests/fixtures/claude-hooks/SubagentStart.json"
        ))
        .unwrap();
        assert_eq!(
            hook["agent_id"], line["task_id"],
            "one subagent, two sources"
        );

        let normalizer = Arc::new(Mutex::new(Normalizer::new(
            ThreadId::new(),
            AgentIdentity::new("claude-code", "Claude Code", Tier::Structured),
            "/repo",
            None,
        )));
        let (events_tx, mut events_rx) = mpsc::unbounded_channel();
        let (raws_tx, mut raws_rx) = mpsc::unbounded_channel();
        let sent = Out::new((events_tx, raws_tx));
        let (held_tx, held_rx) = std::sync::mpsc::channel();
        let (go_tx, go_rx) = std::sync::mpsc::channel::<()>();

        let stream = std::thread::spawn({
            let (normalizer, sent) = (normalizer.clone(), sent.clone());
            let line = line.clone();
            move || {
                publish(&normalizer, &sent, |n| {
                    let out = n.ingest(&line);
                    held_tx.send(()).unwrap();
                    go_rx.recv().unwrap();
                    out
                })
            }
        });
        held_rx.recv().unwrap();

        // The observer's turn, and in it the first moment anything but the stream can act:
        // what the sink and the consumer hold then is what the review's observer found.
        let observer = std::thread::spawn(move || {
            let mut found = None;
            publish(&normalizer, &sent, |n| {
                found = Some((n.raw_sink.clone(), consume(&mut events_rx, &mut raws_rx)));
                n.hook_event(&hook)
            });
            (found.unwrap(), events_rx, raws_rx)
        });
        go_tx.send(()).unwrap();
        stream.join().unwrap();
        let ((sink, persisted), mut events_rx, mut raws_rx) = observer.join().unwrap();

        assert!(
            sink.is_empty(),
            "the stream's raw was left to be taken: {sink:?}"
        );
        let persisted: Vec<(&str, Option<String>)> = persisted
            .iter()
            .map(|(e, body)| (e.kind(), body.clone()))
            .collect();
        assert_eq!(
            persisted,
            [("subagent.progress", Some(line.to_string()))],
            "the start is persisted with the stream's line as its body"
        );
        // The hook's start is the same subagent: it says nothing and stashes nothing.
        assert!(consume(&mut events_rx, &mut raws_rx).is_empty());
        assert!(raws_rx.try_recv().is_err());
    }

    #[test]
    fn a_blocked_action_becomes_a_reviewable_pair_in_the_timeline() {
        // What was asked *and* what Tervin answered. A denial with no visible request
        // would read as Tervin blocking something out of nowhere.
        let identity = AgentIdentity::new("claude-code", "Claude Code", Tier::Structured);
        let thread_id = tervin_core::ThreadId::new();
        let request = hooks::HookRequest {
            tool_name: "Bash".into(),
            tool_input: json!({ "command": "rm -rf /" }),
            ..Default::default()
        };
        let decision = hooks::HookDecision::Deny {
            reason: "Denied by Tervin Rules: irreversible".into(),
        };

        let events = gate_events(
            &identity,
            &thread_id,
            &Some("proj".into()),
            "/Users/dev/proj",
            &request,
            (&decision, None),
            true,
        );
        let kinds: Vec<&str> = events.iter().map(|e| e.kind()).collect();
        assert_eq!(kinds, vec!["permission.requested", "permission.denied"]);
        // #710: the denial answers the request, so a reader pairing them by id closes the gate.
        let asked = match &events[0].payload {
            tervin_core::EventPayload::PermissionRequested { request_id, .. } => request_id.clone(),
            other => panic!("got {other:?}"),
        };
        match &events[1].payload {
            tervin_core::EventPayload::PermissionDenied { request_id, .. } => {
                assert_eq!(request_id.as_ref(), Some(&asked))
            }
            other => panic!("got {other:?}"),
        }

        match &events[0].payload {
            tervin_core::EventPayload::PermissionRequested {
                risk,
                interceptable,
                ..
            } => {
                assert_eq!(risk.level, tervin_core::RiskLevel::Critical);
                // The action had not run when this was decided.
                assert!(risk.enforceable);
                assert!(*interceptable);
            }
            other => panic!("got {other:?}"),
        }
        match &events[1].payload {
            tervin_core::EventPayload::PermissionDenied {
                action,
                authority,
                reason,
                ..
            } => {
                assert_eq!(action, "rm -rf /");
                assert_eq!(*authority, tervin_core::events::DecisionAuthority::Tervin);
                assert!(reason
                    .as_deref()
                    .is_some_and(|r| r.contains("irreversible")));
            }
            other => panic!("got {other:?}"),
        }

        for event in &events {
            assert_eq!(event.thread_id.as_ref(), Some(&thread_id));
            assert_eq!(event.cwd.as_deref(), Some("/Users/dev/proj"));
        }
    }

    #[test]
    fn a_refusal_says_blocked_only_where_the_runtime_blocks_a_failed_hook() {
        // #660: elsewhere the hook's report of what became of it comes later, or never.
        let request = hooks::HookRequest {
            tool_name: "Bash".into(),
            tool_input: json!({ "command": "rm -rf build" }),
            ..Default::default()
        };
        let decision = hooks::HookDecision::Deny {
            reason: "Denied by Tervin Rules: irreversible".into(),
        };
        let said = |fails_closed| {
            gate_events(
                &AgentIdentity::new("claude-code", "Claude Code", Tier::Structured),
                &tervin_core::ThreadId::new(),
                &None,
                "/tmp",
                &request,
                (&decision, None),
                fails_closed,
            )[1]
            .summary
            .clone()
        };
        assert_eq!(said(true), "rm -rf build blocked");
        assert!(!said(false).contains("blocked"), "{}", said(false));
    }

    #[test]
    fn a_refused_completion_is_one_denied_row_naming_the_task() {
        // Nothing was asked of a person, so there is no request row to pair it with.
        let reason = "This Task's check \"tests\" has not passed.";
        let events = gate_events(
            &AgentIdentity::new("claude-code", "Claude Code", Tier::Structured),
            &tervin_core::ThreadId::new(),
            &None,
            "/tmp",
            &hooks::HookRequest {
                hook_event_name: "TaskCompleted".into(),
                task_subject: "Retry the charge".into(),
                ..Default::default()
            },
            (
                &hooks::HookDecision::Deny {
                    reason: reason.into(),
                },
                None,
            ),
            false,
        );
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].summary, "complete: Retry the charge refused");
        match &events[0].payload {
            tervin_core::EventPayload::PermissionDenied {
                action,
                authority,
                reason: said,
                ..
            } => {
                assert_eq!(action, "complete: Retry the charge");
                assert_eq!(*authority, tervin_core::events::DecisionAuthority::Tervin);
                assert_eq!(said.as_deref(), Some(reason));
            }
            other => panic!("got {other:?}"),
        }
    }

    #[test]
    fn an_allowed_action_adds_no_timeline_noise() {
        // Tervin had no opinion. A row per allowed action would bury the ones that
        // matter.
        let events = gate_events(
            &AgentIdentity::new("claude-code", "Claude Code", Tier::Structured),
            &tervin_core::ThreadId::new(),
            &None,
            "/tmp",
            &hooks::HookRequest {
                tool_name: "Read".into(),
                tool_input: json!({ "file_path": "/tmp/a.rs" }),
                ..Default::default()
            },
            (&hooks::HookDecision::NoObjection, None),
            true,
        );
        assert!(events.is_empty());
    }

    #[test]
    fn the_offered_modes_match_what_the_runtime_accepts() {
        // A mode control listing something the runtime rejects is worse than none.
        let modes = permission_modes();
        assert_eq!(modes.len(), PERMISSION_MODES.len());
        for mode in &modes {
            assert!(
                PERMISSION_MODES.contains(&mode.id.as_str()),
                "{} is offered but not accepted",
                mode.id
            );
            assert!(
                mode.description.as_deref().is_some_and(|d| !d.is_empty()),
                "{} needs to say who decides",
                mode.id
            );
        }
    }

    #[test]
    fn bypass_permissions_is_not_an_offered_mode() {
        // Tervin will not present a one-click way to disable every check.
        assert!(!PERMISSION_MODES.contains(&"bypassPermissions"));
        assert!(PERMISSION_MODES.contains(&"plan"));
        assert!(PERMISSION_MODES.contains(&"manual"));
    }

    #[test]
    fn the_permission_bridge_is_advertised_as_partial_until_proven() {
        // The capability model must not promise a gate that may not exist.
        let caps = ClaudeCodeRuntime::static_capabilities();
        assert!(
            matches!(
                caps.native_permission_bridge,
                CapabilityLevel::Partial { .. }
            ),
            "bridge should start Partial, was {:?}",
            caps.native_permission_bridge
        );
        assert!(caps.native_permission_bridge.note().is_some());
    }

    #[test]
    fn plan_mode_is_advertised_with_the_condition_that_makes_it_conditional() {
        // It was `Supported` unconditionally, which is configuration presented as
        // evidence. Across the owner's three recorded sessions `ExitPlanMode` is
        // absent from every `system/init` tool list, and `plan.proposed` is zero
        // across all history — a chip claiming plain support for that is the fake
        // parity the honesty rule exists to refuse.
        let caps = ClaudeCodeRuntime::static_capabilities();
        let note = caps
            .plan_mode
            .note()
            .expect("plan mode is conditional and must say on what");
        assert!(
            matches!(caps.plan_mode, CapabilityLevel::Partial { .. }),
            "plan mode should be Partial, was {:?}",
            caps.plan_mode
        );
        // Both routes named, because a note that mentions only one of them leaves a
        // user waiting for a plan that the other route would already have shown.
        assert!(note.contains("ExitPlanMode"), "note was {note}");
        assert!(note.contains("plans directory"), "note was {note}");
    }

    #[test]
    fn the_plans_directory_follows_the_profile_rather_than_the_machine() {
        // A profile that points the CLI at another config directory moves the plans
        // directory with it; matching the machine default there would recognise a
        // plan written by nobody and miss the one actually written.
        let mut redirected = config();
        redirected.env.push((
            "CLAUDE_CONFIG_DIR".to_string(),
            "/tmp/tervin-alt-config".to_string(),
        ));
        assert_eq!(
            plans_dir(&redirected).as_deref(),
            Some("/tmp/tervin-alt-config/plans")
        );

        // An empty value is not a choice: `LaunchConfig.env` uses empty values as
        // removals, so this launch runs on the default account and its plans.
        let mut blank = config();
        blank
            .env
            .push(("CLAUDE_CONFIG_DIR".to_string(), String::new()));
        let default = dirs::home_dir().map(|h| {
            h.join(".claude")
                .join("plans")
                .to_string_lossy()
                .into_owned()
        });
        assert_eq!(plans_dir(&blank), default);
    }

    /// The paths are ones whose folders were seen on disk, by name (#521).
    #[test]
    fn a_projects_folder_is_named_as_claude_code_names_it_or_not_at_all() {
        for (project, folder) in [
            (
                "/Users/dev/projects/review-voice",
                "-Users-dev-projects-review-voice",
            ),
            (
                "/Users/dev/scf/.claude/worktrees/a1",
                "-Users-dev-scf--claude-worktrees-a1",
            ),
            ("/private/var/T/tmpf_avh4ww", "-private-var-T-tmpf-avh4ww"),
        ] {
            assert_eq!(project_folder(project).as_deref(), Some(folder));
        }
        let long = format!("/{}", "a".repeat(LONGEST_PROJECT_FOLDER));
        for project in [
            "/Users/dev/my project",
            "/Users/dev/caf\u{e9}",
            "dev",
            "",
            &long,
        ] {
            assert_eq!(project_folder(project), None, "{project}");
        }
    }

    #[test]
    fn remote_execution_is_declared_unsupported_with_a_reason() {
        let caps = ClaudeCodeRuntime::static_capabilities();
        match caps.remote_execution {
            CapabilityLevel::Unsupported { reason } => assert!(!reason.is_empty()),
            other => panic!("expected an explained refusal, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn discovery_reports_a_missing_binary_without_failing() {
        let rt = ClaudeCodeRuntime {
            binary: "definitely-not-a-real-binary-xyz".to_string(),
            arbiter: None,
            executable: None,
            relay: RelayReading::unread(),
            tasks: None,
            prompt_limit: crate::runtime::FIRST_PROMPT,
            fork_seen: Arc::default(),
        };
        let d = rt.discover().await;
        assert!(!d.available);
        assert!(d.version.is_none());
        assert!(
            !d.notes.is_empty(),
            "an unavailable runtime should explain itself"
        );
    }

    #[tokio::test]
    async fn discovery_finds_the_real_cli_when_installed() {
        let rt = ClaudeCodeRuntime::new();
        let d = rt.discover().await;
        // Skip rather than fail where Claude Code is not installed.
        if !d.available {
            return;
        }
        assert!(d.version.is_some(), "version should parse from --version");
        assert!(d.path.is_some(), "path should resolve from PATH");
    }

    #[test]
    fn resolution_goes_through_the_one_shared_path_module() {
        // This adapter used to carry a byte-identical copy of `which`, blind to the
        // login shell's PATH in exactly the same way. There is one now.
        assert!(crate::path::which("sh").is_some());
        assert!(crate::path::which("definitely-not-a-real-binary-xyz").is_none());
    }
}
