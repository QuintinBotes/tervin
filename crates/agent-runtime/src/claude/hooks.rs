//! Tervin Rules as a real gate for Claude Code, via a `PreToolUse` hook.
//!
//! The `stream-json` protocol lets Tervin *watch* what an agent does. Hooks let it
//! *stop* one. A `PreToolUse` hook runs before a tool executes and can deny it, so
//! this is what turns Tervin's risk assessment from a label into an answer.
//!
//! ## How it fits together
//!
//! 1. Tervin opens a Unix socket in its own `paths::socket_dir()`, owner-only.
//! 2. It writes a settings file registering a hook that runs Tervin's own executable
//!    with `--tervin-hook <socket>`, and passes it to the agent with `--settings`. That
//!    flag loads *additional* settings, so the user's own configuration is never read,
//!    rewritten, or overridden. The hook is on `PreToolUse`, and from
//!    [`FULL_REGISTRATION_SINCE`] on the rest of [`REGISTERED_EVENTS`] as well.
//! 3. Before each tool call, and at each of those events, the agent runs that command,
//!    handing it the event's input on stdin.
//! 4. The command asks the running Tervin. Only `PreToolUse` reaches Tervin Rules, and
//!    `TaskCompleted` is refused while the Board Task's checks have not passed; every
//!    other event is observed and answered with nothing, `PermissionRequest` included,
//!    because `can_use_tool` answers the same question. A refusal is written to stderr
//!    and exits 2. Anything else says nothing and exits 0. The server's reply is a typed
//!    variant the client checks against the event its own stdin names
//!    (`specs/029-host-hooks/contracts/hook-replies.md`).
//!
//! ## Tervin can only tighten, never loosen
//!
//! The protocol offers `allow`, which skips the runtime's *own* permission checks.
//! Tervin never returns it. When Rules do not object the hook says **nothing at all**
//! and exits 0, which is how this protocol spells "no opinion — carry on through the
//! normal flow". So enabling this gate can only ever add a refusal; it can never turn
//! an action the runtime would have asked about into one it performs silently. A
//! safety feature that quietly disables another safety feature is not one.
//!
//! Saying "no opinion" out loud is not equivalent to staying quiet. Tervin's own word for
//! it was `defer`, and to the runtime `defer` is a different answer: in a `-p` run it parks
//! the call and ends the turn (`stop_reason: "tool_deferred"`) to be resumed later. Since
//! this gate sees every tool call, printing it ended every Thread at its first action.
//! Silence is the only "no opinion" the protocol has.
//!
//! ## What this gate cannot do
//!
//! Exit code 0 with no decision means "no opinion", and any exit code other than 2
//! is a non-blocking error, so on a runtime older than [`FAIL_CLOSED_SINCE`], if Tervin
//! is unreachable or slow, **the tool call proceeds**. From that release Tervin writes
//! `"onFailure": "block"`, and the same failure is a denial. Which one a session has is
//! stated in its permission explanation rather than hidden. Either way the hold is short:
//! an ACP agent blocked on `session/request_permission` waits as long as a person takes,
//! which this gate does not.
//!
//! In a session that goes on when Tervin closes it does (#911): the client waits, for hours and
//! with no Tervin there, until one answers or the agent's holder is gone. That needs a runtime
//! that blocks a failed hook, so a client that is killed is a refusal too.

use crate::runtime::{ArbiterDecision, ArbiterRequest, Delivery, HostHooks, PermissionArbiter};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeSet;
use std::os::fd::AsRawFd;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tervin_core::ThreadId;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::sync::watch;

/// The hook's timeout on a runtime older than [`FAIL_CLOSED_SINCE`].
///
/// There a hook that runs out is a non-blocking error and the tool call proceeds, so the
/// timeout is the point past which holding stops nothing. Short on purpose: a decision is
/// a lock acquisition and a pattern match, and blocking the agent longer would trade a real
/// stall against a gate that has already failed. [`HELD_HOOK_TIMEOUT_SECS`] is the newer
/// runtime's, where running out is a denial.
pub const HOOK_TIMEOUT_SECS: u64 = 5;

/// How long Tervin may hold a tool call here while it asks a person, on a runtime older
/// than [`FAIL_CLOSED_SINCE`].
///
/// Derived from [`HOOK_TIMEOUT_SECS`] rather than written beside it, because the two
/// numbers are one fact: the runtime gives up on the hook after five seconds, and there a
/// hook that has not answered is a non-blocking error, which means **the tool call
/// proceeds**. Holding for the full five would be holding past the point where holding
/// still stops anything — the agent would be gone, and Tervin would be waiting to affect an
/// attempt that had already happened.
///
/// A second and a half of margin, which has to cover the socket round trip in both
/// directions and the client's own read. Generous against a local Unix socket on purpose:
/// the cost of being too generous is three and a half seconds to answer instead of four,
/// and the cost of being too tight is a gate that thinks it is still holding.
///
/// **Three and a half seconds is not long enough to read a diff, and it is not meant to
/// be.** It is long enough for a person already looking at the approval sheet to press a
/// key. Where a real pause is wanted, the ACP gate and the `can_use_tool` bridge both
/// wait indefinitely, a runtime that blocks a failed hook is held for a minute
/// ([`hold_budget`]), and `Capabilities` is where that difference is stated to the user.
pub const HOLD_BUDGET: std::time::Duration =
    std::time::Duration::from_millis(HOOK_TIMEOUT_SECS * 1_000 - 1_500);

/// The hook's timeout on a runtime that blocks a hook that fails ([`FAIL_CLOSED_SINCE`]).
///
/// There the timeout stops being the point past which holding is pointless and becomes the
/// hold itself: a hook that runs out is a denial, not a pass. Sixty seconds is long enough
/// for someone at the approval sheet to read the command; a Thread held a minute with nobody
/// there is better told to retry than left waiting, and the runtime's own default for a
/// command hook, ten minutes, would stall an unattended agent for that long.
pub const HELD_HOOK_TIMEOUT_SECS: u64 = 60;

/// The hook's timeout for a gate that does or does not fail closed.
pub fn hook_timeout_secs(fails_closed: bool) -> u64 {
    if fails_closed {
        HELD_HOOK_TIMEOUT_SECS
    } else {
        HOOK_TIMEOUT_SECS
    }
}

/// The `PreToolUse` hook's timeout in a session that goes on when Tervin closes (#911): an hour
/// past what its agent may run with nobody there ([`crate::hold::UNATTENDED`]), so that the holder's
/// limit ends it and not a refusal that says nobody answered. Claude Code 2.1.358 was seen to wait
/// 9,000 s and no longer; the number is inside the 24.8 days a JavaScript timer can count.
pub const HELD_OPEN_SECS: u64 = 25 * 60 * 60;

/// How much sooner than Claude Code the client gives up, so that the refusal is Tervin's own words.
const HELD_OPEN_MARGIN: std::time::Duration = std::time::Duration::from_secs(60);

/// How long a held client waits before it looks for Tervin again: soon enough that a call goes on
/// as the window opens, and two connections a second to nobody cost nothing.
const LOOK_AGAIN: std::time::Duration = std::time::Duration::from_millis(500);

/// How many times in a row something that is not Tervin may answer before the call is refused. A
/// Tervin that quits as it is asked who it is reads as one, once.
const MOST_STRANGERS: u32 = 10;

/// What the hook of a held session is told beside its socket.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HeldBy {
    /// The socket of the agent's holder, whose lock says whether it is there.
    pub holder: PathBuf,
    /// The program that may answer: with no Tervin open, the socket's name is free for anything
    /// Claude left running.
    pub tervin: PathBuf,
}

/// How long Tervin holds a tool call for a person, the same margin under the timeout as
/// [`HOLD_BUDGET`]: the margin is what gets Tervin's reason to the agent before the
/// runtime's own timeout does.
pub fn hold_budget(fails_closed: bool) -> std::time::Duration {
    std::time::Duration::from_millis(hook_timeout_secs(fails_closed) * 1_000 - 1_500)
}

/// The first Claude Code release whose hooks take `"onFailure": "block"`.
///
/// With it, a hook that cannot start, exits other than 0 or 2, times out or prints
/// something unreadable is treated as exit 2, a block, rather than as the non-blocking
/// error that lets the tool run. Observed on 2.1.318 on 2026-11-04: a `PreToolUse` hook
/// that exited 1 let `touch` run without the field and stopped it with the field. The
/// lower bound is the release notes' and was not observed. Below it the field is not
/// written, because a runtime that does not know a hook field may reject the hook, and
/// a gate that fails open is still better than no gate.
pub const FAIL_CLOSED_SINCE: (u64, u64, u64) = (2, 1, 295);

/// Whether a `claude --version` answer is a runtime whose hooks can fail closed.
///
/// Exactly three numbers, optionally after a `v` and before a `-pre` or `+build`
/// suffix. Anything else is false: an unknown version is not evidence that the field is
/// understood, and `2.1.300.garbage` is not 2.1.300.
pub fn fails_closed(version: &str) -> bool {
    version_at_least(version, FAIL_CLOSED_SINCE)
}

fn version_at_least(version: &str, since: (u64, u64, u64)) -> bool {
    let first = version.split_whitespace().next().unwrap_or("");
    let first = first.strip_prefix('v').unwrap_or(first);
    let core = first.split(['-', '+']).next().unwrap_or("");
    let parts: Option<Vec<u64>> = core.split('.').map(|p| p.parse().ok()).collect();
    match parts.as_deref() {
        Some([a, b, c]) => (*a, *b, *c) >= since,
        _ => false,
    }
}

/// What Claude Code runs before it names its session, and so before any tool call: the one sign that
/// it read the settings file the gate is in (#1070). It is asked nothing.
const SESSION_START: &str = "SessionStart";

/// The Claude Code events Tervin's one handler is registered on, from
/// [`FULL_REGISTRATION_SINCE`].
///
/// One list, read by [`hook_settings`], by the client's check and by the fired set, so the
/// three cannot disagree. `PreToolUse` and `SessionStart` come first because below that release
/// they are registered alone. `WorktreeCreate` and `WorktreeRemove` wait on
/// the worktree registry (plan Q1 and Q7).
pub const REGISTERED_EVENTS: &[&str] = &[
    "PreToolUse",
    SESSION_START,
    "PermissionRequest",
    "SubagentStart",
    "SubagentStop",
    "Stop",
    "TaskCompleted",
];

/// The first Claude Code release on which more than `PreToolUse` is registered.
///
/// The one version on which such a file has been seen accepted (research R13, R14). In
/// `-p` a settings file that fails validation is discarded without a word, and with it the
/// `PreToolUse` gate, so a version nobody has observed keeps the file that is known to work.
pub const FULL_REGISTRATION_SINCE: (u64, u64, u64) = (2, 1, 325);

/// The events a launch registers, given the launched binary's `--version` answer: every
/// one of [`REGISTERED_EVENTS`] from [`FULL_REGISTRATION_SINCE`], and `PreToolUse` with the
/// sign that the file was read below it or when the version could not be read. A release that does
/// not take `SessionStart` drops the file, and its session is stopped for that.
pub fn registered_events(version: Option<&str>) -> &'static [&'static str] {
    if version.is_some_and(|v| version_at_least(v, FULL_REGISTRATION_SINCE)) {
        REGISTERED_EVENTS
    } else {
        &REGISTERED_EVENTS[..2]
    }
}

/// Largest hook payload Tervin will read.
///
/// Tool input can contain a whole file's contents, so this is generous — but not
/// unbounded, because the hook socket is reachable by anything running as this user.
const MAX_PAYLOAD_BYTES: usize = 8 * 1024 * 1024;

/// What a `PreToolUse` hook receives on stdin.
///
/// Deliberately partial: the runtime sends more than this and adds fields over
/// time, so unknown ones are ignored rather than making the hook fail — a failing
/// hook is a hole in the gate.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct HookRequest {
    pub hook_event_name: String,
    pub session_id: String,
    pub cwd: String,
    pub tool_name: String,
    pub tool_input: Value,
    pub tool_use_id: String,
    /// The runtime's own mode, recorded so the timeline can show the two together.
    pub permission_mode: String,
    /// `TaskCompleted`: the task the agent says it finished, in its own words.
    pub task_subject: String,
}

/// Tervin's answer, as it travels from the server to its own client: a closed set
/// (review-gate D1, `contracts/hook-replies.md`).
///
/// The client checks it against the event its own stdin names and renders what the host
/// sees itself, so no server string ever reaches the host's stdout. No variant can say
/// `allow`, `ask`, `defer` or `approve`, because none exists.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum HookDecision {
    /// Rules had no objection, and the host hears nothing: no stdout, exit 0. Named for
    /// what it means rather than `Defer`, which it used to be called, because the
    /// runtime's own `defer` is a real answer that parks the call and ends the turn.
    NoObjection,
    /// Rules refused a tool call, or a Task's checks a completion: the reason on stderr,
    /// exit 2.
    Deny { reason: String },
    /// The input could not be answered as the event it named. Exit 2 on `PreToolUse`,
    /// where it is a refusal on every runtime, and 1 everywhere else, where 2 would keep
    /// a model working past its stop or refuse a task's completion.
    ProtocolError { reason: String },
}

impl HookDecision {
    pub fn is_deny(&self) -> bool {
        matches!(self, Self::Deny { .. })
    }

    /// What the host sees for this reply on `event`: an exit code and at most one line of
    /// stderr, or `None` when `event` does not admit it.
    ///
    /// The one table of `contracts/hook-replies.md`, and the client reads nothing else.
    /// Nothing in it writes to stdout: the only server text that reaches the host is a
    /// reason, on stderr.
    pub fn render(&self, event: &str) -> Option<(i32, Option<String>)> {
        match self {
            Self::NoObjection if !event.is_empty() => Some((0, None)),
            Self::Deny { reason } if matches!(event, "PreToolUse" | "TaskCompleted") => {
                Some((2, Some(reason.clone())))
            }
            Self::ProtocolError { reason } if REGISTERED_EVENTS.contains(&event) => Some((
                failure_exit(event),
                Some(format!("{HOOK_STDERR_PREFIX}protocol error: {reason}")),
            )),
            _ => None,
        }
    }
}

/// The exit a reply that went wrong gives on `event`.
///
/// 2 on `PreToolUse`, which is a refusal on every runtime, including one older than
/// [`FAIL_CLOSED_SINCE`] where 1 lets the call run. 1 everywhere else: on `Stop` and
/// `SubagentStop` a 2 keeps the model working, and on `TaskCompleted` it refuses the
/// completion.
fn failure_exit(event: &str) -> i32 {
    if event == "PreToolUse" {
        2
    } else {
        1
    }
}

// ------------------------------------------------------------------- settings

/// The settings Tervin passes with `--settings`.
///
/// Only hooks, so this cannot change a model, a tool allowlist, or anything else the user
/// configured. What the project has switched off is the one thing that goes beside them
/// ([`start_gate_with`]): one file, so one check shows that both were read.
pub fn hook_settings(
    executable: &Path,
    socket: &Path,
    fails_closed: bool,
    events: &[&str],
) -> Value {
    let mut hooks = serde_json::Map::new();
    for &event in events {
        let mut handler = json!({
            "type": "command",
            "command": executable.display().to_string(),
            "args": ["--tervin-hook", socket.display().to_string()],
            "timeout": hook_timeout_secs(fails_closed),
            "statusMessage": "Checking Tervin Rules",
        });
        // `PreToolUse` alone. The runtime ignores the field on `Stop`, `SubagentStop` and
        // `TaskCompleted`, a block on `SubagentStart` only shows stderr to the user, and on
        // `PermissionRequest` a failing hook would refuse beside a `can_use_tool` that
        // still holds the call (review-gate D4).
        if fails_closed && event == "PreToolUse" {
            handler["onFailure"] = json!("block");
        }
        let entry = if matches!(event, "PreToolUse" | "PermissionRequest") {
            // Every tool, not only Bash: a write to a credential file or a web fetch is
            // as much a decision as a command. The other events take no matcher.
            json!({ "matcher": "*", "hooks": [handler] })
        } else {
            json!({ "hooks": [handler] })
        };
        hooks.insert(event.to_string(), json!([entry]));
    }
    json!({ "hooks": hooks })
}

/// [`hook_settings`] for a session that goes on when Tervin closes: each hook is told of the
/// holder, and `PreToolUse` alone may take hours. An older Tervin at the same path reads the first
/// two arguments and no more, and cannot check who answers: it is given [`NOBODY`] for its socket,
/// so it reaches nothing and the call is blocked.
fn held_hook_settings(executable: &Path, socket: &Path, held: &HeldBy, events: &[&str]) -> Value {
    let mut settings = hook_settings(executable, Path::new(NOBODY), true, events);
    for event in events {
        let handler = &mut settings["hooks"][event][0]["hooks"][0];
        if let Some(args) = handler["args"].as_array_mut() {
            args.push(json!(HELD_FLAG));
            args.push(json!(socket.display().to_string()));
            args.push(json!(held.holder.display().to_string()));
            args.push(json!(held.tervin.display().to_string()));
        }
        if *event == "PreToolUse" {
            handler["timeout"] = json!(HELD_OPEN_SECS);
        }
    }
    settings
}

/// What goes beside the hooks: [`crate::LeaveOut::claude_settings`].
pub(super) type Settings = serde_json::Map<String, Value>;

fn settings_path(dir: &Path, thread_id: &ThreadId) -> PathBuf {
    dir.join(format!("hooks-{thread_id}.json"))
}

/// Write the settings file for one session, its hooks and what goes `beside` them, and return its
/// path.
///
/// Named by thread id so concurrent Threads cannot collide, and written with
/// owner-only permissions because it names the socket that answers for Tervin.
fn write_settings(
    dir: &Path,
    thread_id: &ThreadId,
    hooks: Value,
    beside: &Settings,
) -> std::io::Result<PathBuf> {
    tervin_core::paths::create_private_dir(dir)?;
    let path = settings_path(dir, thread_id);
    let mut settings = beside.clone();
    settings.extend(hooks.as_object().cloned().unwrap_or_default());
    let body = serde_json::to_string_pretty(&settings)
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;
    std::fs::write(&path, body)?;
    set_owner_only(&path)?;
    Ok(path)
}

/// The socket path for one session.
pub fn socket_path(dir: &Path, thread_id: &ThreadId) -> PathBuf {
    // Unix socket paths are length-limited (~104 bytes on macOS), so this stays
    // short rather than descriptive.
    dir.join(format!("h-{}.sock", short_id(thread_id)))
}

fn short_id(thread_id: &ThreadId) -> String {
    let text = thread_id.to_string();
    text.chars().rev().take(12).collect::<String>()
}

fn set_owner_only(path: &Path) -> std::io::Result<()> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600))?;
    }
    #[cfg(not(unix))]
    let _ = path;
    Ok(())
}

// --------------------------------------------------------------------- server

/// A live hook gate for one session.
///
/// Dropping it removes the socket, so a finished Thread leaves nothing behind that
/// could answer for Tervin.
pub struct HookGate {
    socket: PathBuf,
    settings: PathBuf,
    /// The registered events that have called in with a valid payload, which is the only
    /// proof an event's hook exists rather than being configured (review-gate D2).
    fired: Arc<parking_lot::Mutex<BTreeSet<String>>>,
    /// The events this launch's settings file registered.
    events: Vec<String>,
    /// Number of tool calls Tervin refused.
    denials: Arc<parking_lot::Mutex<Vec<String>>>,
    /// Set when questions nobody answered are left to their clients, who go on asking (#911).
    /// Dropped with the gate, which takes no more calls either way.
    closing: watch::Sender<bool>,
    /// Read-locked by each call until the last word on it is said.
    calls: Arc<tokio::sync::RwLock<()>>,
    /// The settings file is still in use: its session went on without this Tervin.
    left: std::sync::atomic::AtomicBool,
    fails_closed: bool,
    asked: Arc<AskedBy>,
}

/// Whether the agent itself was seen to ask about a tool call. That a call came in is not enough
/// to let it go on alone: anything that runs as this person can write to the socket.
#[derive(Debug, Default)]
struct AskedBy {
    /// Tervin's program, which the hook's client is, and the agent's process.
    agent: std::sync::OnceLock<(PathBuf, u32)>,
    seen: std::sync::atomic::AtomicBool,
}

impl HookGate {
    /// Each event this launch registered, and whether a valid payload for it has reached
    /// Tervin. The Thread panel draws "fired" from this and from nothing else.
    pub fn hook_events(&self) -> Vec<crate::runtime::TervinHookEvent> {
        let fired = self.fired.lock();
        self.events
            .iter()
            .map(|event| crate::runtime::TervinHookEvent {
                event: event.to_string(),
                fired: fired.contains(event),
            })
            .collect()
    }

    /// True when the settings asked the runtime to block on a hook that failed.
    pub fn fails_closed(&self) -> bool {
        self.fails_closed
    }

    pub fn settings_path(&self) -> &Path {
        &self.settings
    }

    pub fn socket_path(&self) -> &Path {
        &self.socket
    }

    /// True once a valid `PreToolUse` has called in. No other event upgrades the gate:
    /// only that one is asked anything.
    pub fn confirmed(&self) -> bool {
        self.fired.lock().contains("PreToolUse")
    }

    /// Whether Claude Code showed at its start that it read the settings file. Only `SessionStart`
    /// shows it: any other event can come from a hook of a later moment. A session an earlier build
    /// started was given no such hook, so nothing is to be read from its absence.
    pub(super) fn was_read(&self) -> bool {
        self.fired.lock().contains(SESSION_START) || !self.events.iter().any(|e| e == SESSION_START)
    }

    /// The agent whose hooks `tervin` is the client of.
    pub(super) fn is_for(&self, tervin: &Path, agent: u32) {
        let tervin = tervin
            .canonicalize()
            .unwrap_or_else(|_| tervin.to_path_buf());
        let _ = self.asked.agent.set((tervin, agent));
    }

    /// True once a `PreToolUse` came from the agent this gate is for.
    pub(super) fn asked_by_its_agent(&self) -> bool {
        self.asked.seen.load(std::sync::atomic::Ordering::SeqCst)
    }

    pub fn denials(&self) -> Vec<String> {
        self.denials.lock().clone()
    }

    /// Take no more calls, and leave each that nobody answered to its client.
    pub(super) fn close(&self) {
        // Once: by the second time the name can be the next Tervin's.
        if !self.closing.send_replace(true) {
            let _ = std::fs::remove_file(&self.socket);
        }
    }

    /// [`Self::close`], once each answer already given is delivered.
    pub(super) async fn leave(&self) {
        self.close();
        let _ = self.calls.write().await;
    }

    /// Whether the settings file stays, for a session that goes on without this Tervin.
    pub(super) fn keep_settings(&self, keep: bool) {
        self.left.store(keep, std::sync::atomic::Ordering::SeqCst);
    }

    /// What a later Tervin goes on from.
    pub(super) fn saved(&self) -> SavedGate {
        SavedGate {
            events: self.events.clone(),
            fired: self.fired.lock().clone(),
            denials: self.denials(),
        }
    }
}

/// What is known of a gate that its next Tervin cannot see again. In [`crate::hold::STATE`]'s form.
#[derive(Debug, Default, Serialize, Deserialize)]
pub(super) struct SavedGate {
    events: Vec<String>,
    fired: BTreeSet<String>,
    denials: Vec<String>,
}

impl Drop for HookGate {
    fn drop(&mut self) {
        // Of one that was left, the socket's name may be the next Tervin's by now.
        if !*self.left.get_mut() {
            let _ = std::fs::remove_file(&self.socket);
            let _ = std::fs::remove_file(&self.settings);
        }
    }
}

/// Something that turns a hook request into a decision.
///
/// Separate from [`PermissionArbiter`] so the gate can be tested without a rules
/// engine, and so a caller can record the decision in a Thread's timeline.
/// `decide` is async because the only handler that ships consults
/// [`PermissionArbiter`], which is async. It used to be sync, and `ArbiterHandler`
/// bridged the gap with `Handle::block_on`. That is called from `serve_one`, which
/// runs inside `tokio::spawn`, and `block_on` panics when called from within an
/// async context: the task died, the socket closed with no reply, and the hook
/// client waited its full timeout before failing open. Every single tool call.
///
/// The suite did not catch it because the only handler with a test was the trivial
/// one, which never called `block_on`. Awaiting properly removes the bridge rather
/// than moving it to another thread.
#[async_trait::async_trait]
pub trait HookHandler: Send + Sync {
    /// Asked for `PreToolUse` alone; every other event is answered by the server.
    async fn decide(&self, request: &HookRequest) -> HookDecision;

    /// Asked whether the agent may mark a task complete.
    async fn task_completed(&self, _request: &HookRequest) -> HookDecision {
        HookDecision::NoObjection
    }

    /// [`Self::decide`], told through `delivered` what the gate knows of a refusal.
    async fn decide_reporting(
        &self,
        request: &HookRequest,
        _delivered: tokio::sync::oneshot::Receiver<Delivery>,
    ) -> HookDecision {
        self.decide(request).await
    }

    /// Told of an event Tervin observes and does not answer: a subagent starting or
    /// stopping, the agent stopping, or a name Tervin did not register. `payload` is the
    /// hook's whole input, because what is kept of an unknown event is all of it.
    async fn observe(&self, _payload: &Value) {}
}

/// The Role belongs on the timeline and need not cross the hook's wire.
pub type DecisionObserver = Box<dyn Fn(&HookRequest, &HookDecision, Option<&str>) + Send + Sync>;

/// Notified of every event Tervin observes without answering, with its whole input.
pub type EventObserver = Box<dyn Fn(&Value) + Send + Sync>;

/// A handler backed by Tervin's permission arbiter.
pub struct ArbiterHandler {
    arbiter: Arc<dyn PermissionArbiter>,
    thread_id: ThreadId,
    /// Where decisions go to become timeline events.
    ///
    /// A refusal that only appears in a status line is not an audit trail: the
    /// point of the gate is that what was stopped is inspectable afterwards.
    observer: Option<DecisionObserver>,
    /// Where observed events go, to become the subagent record and unclassified rows.
    events: Option<EventObserver>,
    /// Where the timeline is told that a call waits, and that it may start.
    calls: Option<super::Calls>,
    /// How long a tool call may be held for a person; set by the gate from the runtime. `None` is
    /// for as long as its client waits.
    hold: Option<std::time::Duration>,
    /// What answers for the Task this Thread works on, where the app has one.
    tasks: Option<Arc<dyn HostHooks>>,
}

impl ArbiterHandler {
    pub fn new(arbiter: Arc<dyn PermissionArbiter>, thread_id: ThreadId) -> Self {
        Self {
            arbiter,
            thread_id,
            observer: None,
            events: None,
            calls: None,
            hold: Some(HOLD_BUDGET),
            tasks: None,
        }
    }

    /// Ask `tasks` whether a completion may stand.
    pub fn answering_for_tasks(mut self, tasks: Arc<dyn HostHooks>) -> Self {
        self.tasks = Some(tasks);
        self
    }

    /// Hand every observed event's input to `observer`.
    pub fn observing_events(mut self, observer: EventObserver) -> Self {
        self.events = Some(observer);
        self
    }

    /// Tell `calls` what becomes of each call.
    pub(super) fn telling(mut self, calls: super::Calls) -> Self {
        self.calls = Some(calls);
        self
    }

    /// Hold tool calls for `hold` rather than the older runtime's [`HOLD_BUDGET`].
    pub fn holding(mut self, hold: std::time::Duration) -> Self {
        self.hold = Some(hold);
        self
    }

    /// Hold tool calls until they are answered: the client of a held session waits for hours.
    pub(super) fn holding_on(mut self) -> Self {
        self.hold = None;
        self
    }

    /// Record every decision as it is made.
    pub fn observed_by(mut self, observer: DecisionObserver) -> Self {
        self.observer = Some(observer);
        self
    }
}

#[async_trait::async_trait]
impl HookHandler for ArbiterHandler {
    async fn decide(&self, request: &HookRequest) -> HookDecision {
        let (_, delivered) = tokio::sync::oneshot::channel();
        self.decide_reporting(request, delivered).await
    }

    async fn decide_reporting(
        &self,
        request: &HookRequest,
        delivered: tokio::sync::oneshot::Receiver<Delivery>,
    ) -> HookDecision {
        let asked = ArbiterRequest {
            thread_id: &self.thread_id,
            // A hook only ever fires for Claude Code: this module writes the
            // settings file that registers it.
            runtime_id: super::RUNTIME_ID,
            tool_name: &request.tool_name,
            input: &request.tool_input,
            files: &[],
            cwd: &request.cwd,
            wait: self.hold,
            answering: tervin_core::Answering::Policy,
            call_id: Some(request.tool_use_id.as_str()).filter(|id| !id.is_empty()),
        };
        let calls = self.calls.as_ref().zip(asked.call_id);
        let decision = self.arbiter.decide_reporting(asked, delivered);
        let decision = match calls {
            Some((calls, call)) => calls.waiting(call, decision).await,
            None => decision.await,
        };

        let (decision, role) = match decision {
            ArbiterDecision::Deny { reason, role } => {
                let reason = if role.is_some() {
                    format!("Denied by Tervin: {reason}")
                } else {
                    format!("Denied by Tervin Rules: {reason}")
                };
                (HookDecision::Deny { reason }, role)
            }
            // Never `allow`: see the module docs. Tervin can only tighten.
            ArbiterDecision::Allow => (HookDecision::NoObjection, None),
            // Held for a person, and [`HOLD_BUDGET`] ran out before one answered.
            //
            // **Denied, not deferred, and the direction is the whole decision here.**
            // Deferring would let the tool run, which is the one outcome nobody chose:
            // Tervin said this needed a human, and no human said yes. Refusing leaves the
            // request exactly where it was — still pending, still answerable, and the
            // agent can be asked to retry — while deferring would spend the request on an
            // action that had already happened.
            //
            // The audit row for this is written by the arbiter and says `unanswered`
            // rather than `denied`, so the log does not attribute a refusal to a person
            // who never took one. The reason below is what the *agent* is told, and it
            // says which of the two it was.
            // The arbiter's reason says whether the request still waits: an answer that took
            // it too late to reach this call left nothing to answer again (#501).
            ArbiterDecision::Unanswered { reason } => (
                HookDecision::Deny {
                    reason: format!(
                        "Held by Tervin Rules for a person and not answered in time: {reason}"
                    ),
                },
                None,
            ),
        };

        if let Some(observer) = &self.observer {
            observer(request, &decision, role.as_deref());
        }
        match (calls, &decision) {
            (Some((calls, call)), HookDecision::NoObjection) => calls.start_soon(call),
            // Before the reply, which the call's result can follow at once.
            (Some((calls, call)), HookDecision::Deny { reason }) => {
                calls.normalizer.lock().refused(call, reason.clone());
            }
            _ => {}
        }
        decision
    }

    async fn task_completed(&self, request: &HookRequest) -> HookDecision {
        let Some(tasks) = &self.tasks else {
            return HookDecision::NoObjection;
        };
        let decision = match tasks
            .task_completed(&self.thread_id, &request.task_subject)
            .await
        {
            Ok(None) => HookDecision::NoObjection,
            Ok(Some(reason)) => HookDecision::Deny { reason },
            Err(reason) => HookDecision::ProtocolError { reason },
        };
        if let Some(observer) = &self.observer {
            observer(request, &decision, None);
        }
        decision
    }

    async fn observe(&self, payload: &Value) {
        if let Some(observer) = &self.events {
            observer(payload);
        }
    }
}

/// Start the gate: bind the socket, write the settings, and serve decisions.
pub async fn start_gate(
    dir: &Path,
    thread_id: &ThreadId,
    executable: &Path,
    handler: Arc<dyn HookHandler>,
    fails_closed: bool,
    events: &'static [&'static str],
) -> std::io::Result<HookGate> {
    let beside = Settings::new();
    let registers = (fails_closed, events);
    start_gate_with(dir, thread_id, executable, handler, registers, &beside).await
}

/// [`start_gate`] with what the project has switched off in the same file.
pub(super) async fn start_gate_with(
    dir: &Path,
    thread_id: &ThreadId,
    executable: &Path,
    handler: Arc<dyn HookHandler>,
    (fails_closed, events): (bool, &'static [&'static str]),
    beside: &Settings,
) -> std::io::Result<HookGate> {
    let bound = bind(dir, thread_id)?;
    let settings = hook_settings(executable, &bound.0, fails_closed, events);
    let settings = write_settings(dir, thread_id, settings, beside)?;
    let saved = SavedGate {
        events: events.iter().map(|e| e.to_string()).collect(),
        ..SavedGate::default()
    };
    let asked = AskedBy::default();
    Ok(serve(bound, settings, handler, fails_closed, saved, asked))
}

/// [`start_gate`] for a session that goes on when Tervin closes.
pub(super) async fn start_held_gate(
    dir: &Path,
    thread_id: &ThreadId,
    executable: &Path,
    held: &HeldBy,
    handler: Arc<dyn HookHandler>,
    events: &'static [&'static str],
    beside: &Settings,
) -> std::io::Result<HookGate> {
    let bound = bind(dir, thread_id)?;
    let settings = held_hook_settings(executable, &bound.0, held, events);
    let settings = write_settings(dir, thread_id, settings, beside)?;
    let saved = SavedGate {
        events: events.iter().map(|e| e.to_string()).collect(),
        ..SavedGate::default()
    };
    let asked = AskedBy::default();
    Ok(serve(bound, settings, handler, true, saved, asked))
}

/// Go on with a gate that was left. Its settings file is the one its agent was started with, and
/// is not written again: the agent has read it.
pub(super) fn go_on(
    bound: Bound,
    dir: &Path,
    thread_id: &ThreadId,
    handler: Arc<dyn HookHandler>,
    saved: SavedGate,
) -> HookGate {
    // It was let go, so it had asked.
    let asked = AskedBy {
        seen: true.into(),
        ..AskedBy::default()
    };
    let settings = settings_path(dir, thread_id);
    serve(bound, settings, handler, true, saved, asked)
}

/// Remove what a held session's hook was reached by, once its agent is gone.
pub fn forget(dir: &Path, thread_id: &ThreadId) {
    let _ = std::fs::remove_file(settings_path(dir, thread_id));
    let _ = std::fs::remove_file(socket_path(dir, thread_id));
}

/// A session's hook socket and its path. A client that connects before it is served waits.
pub(super) type Bound = (PathBuf, tokio::net::UnixListener);

fn bind(dir: &Path, thread_id: &ThreadId) -> std::io::Result<Bound> {
    bind_at(dir, socket_path(dir, thread_id))
}

/// Bind under a name of this process's own, for a session that may still be another Tervin's.
/// Everything that can fail does here, before the session is taken; [`named`] gives it its name.
pub(super) fn bind_aside(dir: &Path, thread_id: &ThreadId) -> std::io::Result<Bound> {
    let own = format!("h-{}.{}", short_id(thread_id), std::process::id());
    bind_at(dir, dir.join(own))
}

/// [`bind_aside`]'s socket under the name its session's hooks look for.
pub(super) fn named(
    (aside, listener): Bound,
    dir: &Path,
    thread_id: &ThreadId,
) -> std::io::Result<Bound> {
    let socket = socket_path(dir, thread_id);
    std::fs::rename(&aside, &socket).inspect_err(|_| {
        let _ = std::fs::remove_file(&aside);
    })?;
    Ok((socket, listener))
}

fn bind_at(dir: &Path, socket: PathBuf) -> std::io::Result<Bound> {
    tervin_core::paths::create_socket_dir(dir)?;
    // A stale socket from a crashed session would make `bind` fail.
    let _ = std::fs::remove_file(&socket);
    let listener = tokio::net::UnixListener::bind(&socket)?;
    set_owner_only(&socket)?;
    Ok((socket, listener))
}

fn serve(
    (socket, listener): Bound,
    settings: PathBuf,
    handler: Arc<dyn HookHandler>,
    fails_closed: bool,
    saved: SavedGate,
    asked: AskedBy,
) -> HookGate {
    let asked = Arc::new(asked);
    let fired = Arc::new(parking_lot::Mutex::new(saved.fired));
    let denials = Arc::new(parking_lot::Mutex::new(saved.denials));
    let (closing, mut closed) = watch::channel(false);
    let calls: Arc<tokio::sync::RwLock<()>> = Arc::default();

    {
        let (fired, denials, calls) = (fired.clone(), denials.clone(), calls.clone());
        let asked = asked.clone();
        tokio::spawn(async move {
            loop {
                let accepted = tokio::select! {
                    result = listener.accept() => result,
                    _ = closed.wait_for(|closing| *closing) => break,
                };
                let Ok((stream, _)) = accepted else { break };
                // Only a gate that is closing has it.
                let Ok(call) = calls.clone().try_read_owned() else {
                    break;
                };

                let handler = handler.clone();
                let fired = fired.clone();
                let denials = denials.clone();
                let closed = closed.clone();
                let asked = asked.clone();
                // One task per call: a slow decision must not delay the next.
                tokio::spawn(async move {
                    let _call = call;
                    // While it is surely there: it is gone once it has its answer.
                    let own = asked.agent.get().is_some_and(|(tervin, agent)| {
                        crate::hold::is_from(stream.as_raw_fd(), tervin, *agent) == Ok(true)
                    });
                    let own = own.then_some(&asked.seen);
                    let served = serve_one(stream, handler, (&fired, own), fails_closed, closed);
                    if let Some(action) = served.await {
                        denials.lock().push(action);
                    }
                });
            }
        });
    }

    HookGate {
        socket,
        settings,
        fired,
        events: saved.events,
        denials,
        closing,
        calls,
        left: false.into(),
        fails_closed,
        asked,
    }
}

/// Returns once a gate leaves its questions to their clients, which one that is dropped never does.
async fn left_open(mut closed: watch::Receiver<bool>) {
    if closed.wait_for(|closing| *closing).await.is_err() {
        std::future::pending().await
    }
}

/// Answer one hook call. Returns the action if it was denied.
async fn serve_one(
    mut stream: tokio::net::UnixStream,
    handler: Arc<dyn HookHandler>,
    (fired, own): (
        &parking_lot::Mutex<BTreeSet<String>>,
        Option<&std::sync::atomic::AtomicBool>,
    ),
    fails_closed: bool,
    closed: watch::Receiver<bool>,
) -> Option<String> {
    // One request per line, read with an explicit bound rather than `read_line`:
    // anything running as this user can reach the socket, so an unterminated write
    // must not be able to grow this buffer without limit.
    let mut buf: Vec<u8> = Vec::with_capacity(4 * 1024);
    {
        let mut reader = BufReader::new(&mut stream);
        let read = tokio::select! {
            read = reader.read_until(b'\n', &mut buf) => read,
            () = left_open(closed.clone()) => return None,
        };
        match read {
            Ok(0) | Err(_) => return None,
            Ok(_) => {}
        }
    }
    // What this Tervin knows of the session is written down by now, so nothing is decided after it.
    if *closed.borrow() {
        return None;
    }
    // Input Tervin cannot read is not a decision, and it is not a refusal by the rules
    // either: the client turns this into a refusal on `PreToolUse` and a non-blocking
    // failure everywhere else, from the event its own stdin names.
    if buf.len() > MAX_PAYLOAD_BYTES {
        let reason = format!(
            "the hook's input exceeded {} MB, so Tervin did not read it.",
            MAX_PAYLOAD_BYTES / (1024 * 1024)
        );
        let _ = respond(&mut stream, &HookDecision::ProtocolError { reason }, "").await;
        return None;
    }

    let line = String::from_utf8_lossy(&buf).to_string();
    if line.trim().is_empty() {
        return None;
    }

    let Ok(payload) = serde_json::from_str::<Value>(line.trim()) else {
        let reason = "Tervin could not read the hook's input.".to_string();
        let _ = respond(&mut stream, &HookDecision::ProtocolError { reason }, "").await;
        return None;
    };
    // A field of the wrong type reads as an empty request, which the checks below refuse
    // rather than guess at.
    let request: HookRequest = serde_json::from_value(payload.clone()).unwrap_or_default();
    let event = request.hook_event_name.as_str();
    let fire = || {
        fired.lock().insert(event.to_string());
    };

    // Dispatched on the event before anything is asked: only `PreToolUse` reaches the
    // rules (review-gate D2).
    let mut delivered = None;
    let decision = match event {
        "PreToolUse" | "PermissionRequest" if !is_tool_call(&payload) => {
            HookDecision::ProtocolError {
                reason: format!(
                    "{event} arrived without a tool name and an object of tool input, so \
                     Tervin could not answer it."
                ),
            }
        }
        "PreToolUse" => {
            fire();
            if let Some(seen) = own {
                seen.store(true, std::sync::atomic::Ordering::SeqCst);
            }
            let (report, reported) = tokio::sync::oneshot::channel();
            delivered = Some(report);
            // A client that has gone hears no answer, so its question is dropped with it and a
            // person's later approval is recorded as undelivered, not approved (#610).
            tokio::select! {
                // An answer that is there is given before the question is left.
                biased;
                decision = handler.decide_reporting(&request, reported) => decision,
                () = hung_up(&stream) => {
                    // A denial sent as it went still stopped a runtime that blocks a failed
                    // hook (#650); anywhere else the dropped report reads as unheard.
                    if let (true, Some(report)) = (fails_closed, delivered.take()) {
                        let _ = report.send(Delivery::Stopped);
                    }
                    return None;
                }
                () = left_open(closed) => return None,
            }
        }
        // Observed and never answered with a veto. `can_use_tool` holds and answers the
        // same call, and a refusal sent beside it could race an approval that nothing
        // retires (review-gate D3), so no rule is read and no hold is opened here.
        "PermissionRequest" => {
            fire();
            HookDecision::NoObjection
        }
        // Refused while the Task's checks have not passed. The runtime ignores `onFailure`
        // here, so the refusal holds only while Tervin answers (research R13).
        "TaskCompleted" => {
            fire();
            handler.task_completed(&request).await
        }
        SESSION_START => {
            fire();
            HookDecision::NoObjection
        }
        "SubagentStart" | "SubagentStop" | "Stop" => {
            fire();
            handler.observe(&payload).await;
            HookDecision::NoObjection
        }
        // Neither answered nor dropped: kept whole, so the timeline shows something
        // arrived that Tervin does not model.
        "" => {
            handler.observe(&payload).await;
            HookDecision::ProtocolError {
                reason: "the hook's input named no event, so Tervin did not answer it.".to_string(),
            }
        }
        _ => {
            handler.observe(&payload).await;
            HookDecision::NoObjection
        }
    };
    let sent = respond(&mut stream, &decision, event).await;
    match delivered {
        Some(report) if decision.is_deny() => {
            // The client can still be killed after saying `delivered` and before exiting 2.
            // Only a runtime that blocks a failed hook stops the call either way (#651).
            let delivery = if fails_closed {
                Delivery::Stopped
            } else if sent.is_ok() && passed_on(&mut stream).await {
                Delivery::PassedOn
            } else {
                Delivery::Unheard
            };
            let _ = report.send(delivery);
        }
        // Only a person's approval is still listened for: a client gone before it took the
        // answer on did not hear it (#500).
        Some(report) if !report.is_closed() => {
            let heard = sent.is_ok() && passed_on(&mut stream).await;
            let _ = report.send(if heard {
                Delivery::PassedOn
            } else {
                Delivery::Unheard
            });
        }
        _ => {}
    }

    decision.is_deny().then(|| describe_action(&request))
}

/// Whether the client says it passed the answer on to the runtime, for as long as a runtime
/// that lets the call run once its hook gives up still waits for the hook, or until it hangs up.
async fn passed_on(stream: &mut tokio::net::UnixStream) -> bool {
    let mut line = Vec::new();
    let mut reader = BufReader::new(stream).take(64);
    let read = reader.read_until(b'\n', &mut line);
    matches!(
        tokio::time::timeout(std::time::Duration::from_secs(HOOK_TIMEOUT_SECS), read).await,
        Ok(Ok(_)) if line.trim_ascii() == DELIVERED.as_bytes()
    )
}

/// Resolves once the client has closed its end. The only client, [`run_hook_client`], sends one
/// line and waits with both halves open, so an end of input is a client that has gone: one that
/// half-closes to wait is not answered, and is refused as a gate that stopped is. Anything more it
/// writes is read and dropped, a buffer at a time, yielding so the decision still runs.
async fn hung_up(stream: &tokio::net::UnixStream) {
    let mut buf = [0u8; 4096];
    loop {
        if stream.readable().await.is_err() {
            return;
        }
        match stream.try_read(&mut buf) {
            Ok(0) => return,
            Ok(_) => tokio::task::yield_now().await,
            Err(e) if e.kind() != std::io::ErrorKind::WouldBlock => return,
            Err(_) => {}
        }
    }
}

/// A tool event Tervin can answer: a tool named, and its input an object.
fn is_tool_call(payload: &Value) -> bool {
    payload
        .get("tool_name")
        .and_then(Value::as_str)
        .is_some_and(|name| !name.is_empty())
        && payload.get("tool_input").is_some_and(Value::is_object)
}

async fn respond(
    stream: &mut tokio::net::UnixStream,
    decision: &HookDecision,
    event: &str,
) -> std::io::Result<()> {
    // `exit_code` and `decision` are for a client built before the typed reply, which
    // reads them alone and refuses on 2. So 2 only on a payload read as `PreToolUse`: an
    // older client meeting a new event exits 0 or 1 and never prolongs a `Stop`.
    let (exit_code, legacy) = match decision {
        HookDecision::NoObjection => (0, Value::Null),
        HookDecision::Deny { reason } | HookDecision::ProtocolError { reason }
            if event == "PreToolUse" =>
        {
            (
                2,
                json!({
                    "hookSpecificOutput": {
                        "hookEventName": "PreToolUse",
                        "permissionDecision": "deny",
                        "permissionDecisionReason": reason,
                    }
                }),
            )
        }
        _ => (1, Value::Null),
    };
    let mut body = serde_json::to_string(&json!({
        "reply": decision,
        "exit_code": exit_code,
        "decision": legacy,
    }))
    .unwrap_or_default();
    body.push('\n');
    stream.write_all(body.as_bytes()).await?;
    stream.flush().await
}

/// How an action reads in the timeline and in a denial list.
pub fn describe_action(request: &HookRequest) -> String {
    if request.hook_event_name == "TaskCompleted" {
        return format!("complete: {}", request.task_subject);
    }
    if let Some(command) = request.tool_input.get("command").and_then(Value::as_str) {
        return command.to_string();
    }
    for key in ["file_path", "path", "url", "pattern"] {
        if let Some(value) = request.tool_input.get(key).and_then(Value::as_str) {
            return format!("{}({value})", request.tool_name);
        }
    }
    request.tool_name.clone()
}

// --------------------------------------------------------------------- client

/// Run as the hook: read the request, ask Tervin, check the answer, and exit.
///
/// Returns the process exit code. Blocking and dependency-free on purpose — this
/// runs as a short-lived child process on the agent's critical path, so it does no
/// more than a connect, a write, and a read, and then one table lookup.
///
/// **It writes nothing on stdout, on any event.** Silence is how this protocol spells "no
/// opinion", and saying anything else there is not the harmless no-op it looks like: the
/// runtime's `defer` parks the call and **ends the turn on the spot** in a `-p` run, and
/// when Tervin printed `defer` to mean "carry on", every Thread died at its first action
/// while the gate panel said it was protecting the session. A refusal is the reason on
/// stderr and exit 2; everything else is an exit code.
///
/// With `held`, a tool call waits for a Tervin that is not there, for as long as its agent's holder
/// and the agent are (#911). Nothing else does: a `Stop` that waited would keep the turn open.
fn run_hook_client(socket: &Path, held: Option<&HeldBy>) -> i32 {
    use std::io::{Read, Write};

    // Before anything that can wait: one that ends meanwhile gives this process another parent.
    let agent = std::os::unix::process::parent_id();
    let mut input = String::new();
    if std::io::stdin().read_to_string(&mut input).is_err() {
        // Nothing to decide about. Exit 1 is a hook failure: a runtime older than
        // `FAIL_CLOSED_SINCE` carries on through its own flow, and one given
        // `onFailure: "block"` blocks, which is how a gate that saw nothing should fail.
        eprintln!("{HOOK_STDERR_PREFIX}could not read the hook's input from stdin.");
        return 1;
    }
    // The event decides what a reply may say, and the client reads it from its own stdin
    // rather than trusting the server to know. Input that is not JSON names no event, so
    // there is nothing Tervin could be asked about it.
    let Ok(stdin) = serde_json::from_str::<Value>(&input) else {
        eprintln!("{HOOK_STDERR_PREFIX}the hook's input was not JSON, so Tervin was not asked.");
        return 1;
    };
    let event = stdin
        .get("hook_event_name")
        .and_then(Value::as_str)
        .unwrap_or("");

    let mut payload = input.trim().replace('\n', " ");
    payload.push('\n');
    let waits = held.filter(|_| event == "PreToolUse");
    // The longest any settings file asks for: this process is not told which it was given,
    // and on a runtime with the shorter timeout the runtime stops it first anyway.
    let within = match waits {
        Some(_) => std::time::Duration::from_secs(HELD_OPEN_SECS) - HELD_OPEN_MARGIN,
        None => std::time::Duration::from_secs(HELD_HOOK_TIMEOUT_SECS),
    };
    let by = std::time::Instant::now() + within;
    let there = || {
        held.is_none_or(|held| crate::hold::is_there(&held.holder))
            && std::os::unix::process::parent_id() == agent
    };
    let mut strangers = 0;
    let (mut stream, response) = loop {
        let left = by.saturating_duration_since(std::time::Instant::now());
        let asked = match waits {
            Some(held) => ask_and_look(socket, &payload, held, agent, left, &there),
            None => ask(socket, &payload, held, agent, left),
        };
        let gone = match asked {
            Ok(answered) => break answered,
            Err(gone) => gone,
        };
        if waits.is_none() {
            return gone.say(socket, event, held.is_some());
        }
        strangers = match gone {
            Gone::Stranger(_) => strangers + 1,
            _ => 0,
        };
        let may_come = !matches!(gone, Gone::Silent)
            && strangers < MOST_STRANGERS
            && there()
            && std::time::Instant::now() < by;
        if !may_come {
            let late = std::time::Instant::now() >= by;
            return if late { Gone::Silent } else { gone }.say(socket, event, true);
        }
        std::thread::sleep(LOOK_AGAIN);
    };

    let Ok(reply) = serde_json::from_str::<Value>(response.trim()) else {
        eprintln!("{HOOK_STDERR_PREFIX}Tervin's answer could not be read.");
        return 1;
    };

    let (code, line) = answer(event, &reply);
    let told = match line {
        Some(line) => {
            let mut stderr = std::io::stderr();
            writeln!(stderr, "{line}")
                .and_then(|()| stderr.flush())
                .is_ok()
        }
        None => true,
    };
    // Only once the refusal is on its way to a runtime still reading this hook: one that has
    // given up on it and let the call run has closed the pipe, or ended this process (#236).
    // A go-ahead is said too, so an approval this process never took on is known (#500).
    if (code == 0 && event == "PreToolUse") || (code == 2 && told) {
        let _ = writeln!(stream, "{DELIVERED}");
    }
    code
}

/// Why one attempt to ask Tervin has no answer.
enum Gone {
    Unreachable(std::io::Error),
    /// Something else is on the socket, and why it is taken for that.
    Stranger(String),
    Unsent,
    /// Nothing was said in time.
    Silent,
    /// The gate panicked, or Tervin stopped, or left the question to be asked again.
    Closed,
}

impl Gone {
    /// Tell the runtime, and return the exit that goes with it.
    fn say(self, socket: &Path, event: &str, held: bool) -> i32 {
        if held {
            let what = match (event, self) {
                ("PreToolUse", Self::Silent) => {
                    format!("nobody answered within {} hours", HELD_OPEN_SECS / 3600)
                }
                ("PreToolUse", Self::Stranger(why)) => {
                    format!(
                        "what answers for Tervin is not the Tervin that started this agent ({why})"
                    )
                }
                ("PreToolUse", _) => "Tervin is gone, and so is what kept this agent for it".into(),
                _ => {
                    // Not a refusal, and nothing of the turn waits on it.
                    eprintln!(
                        "{HOOK_STDERR_PREFIX}Tervin is not there, so it was not told of `{event}`."
                    );
                    return 1;
                }
            };
            eprintln!("{HOOK_STDERR_PREFIX}{what}, so this tool call was refused.");
            return failure_exit(event);
        }
        match self {
            // Tervin is gone. Say so loudly rather than failing silently: the user
            // believes actions are being gated, and right now they are not.
            Self::Unreachable(e) => {
                eprintln!(
                    "{HOOK_STDERR_PREFIX}could not reach Tervin at {} ({e}). This tool call \
                     was NOT checked against Tervin Rules.",
                    socket.display()
                );
                1
            }
            Self::Unsent => {
                eprintln!("{HOOK_STDERR_PREFIX}could not send the hook's input to Tervin.");
                1
            }
            Self::Silent => {
                eprintln!(
                    "{HOOK_STDERR_PREFIX}Tervin did not answer within {HELD_HOOK_TIMEOUT_SECS}s."
                );
                1
            }
            // Closed with nothing said. Not a timeout, so a refusal on `PreToolUse` reaches a
            // runtime that would read 1 as go-ahead (#499).
            Self::Closed | Self::Stranger(_) => {
                let refused = if event == "PreToolUse" {
                    ", so this tool call was refused"
                } else {
                    ""
                };
                eprintln!("{HOOK_STDERR_PREFIX}Tervin stopped before answering{refused}.");
                failure_exit(event)
            }
        }
    }
}

/// Connect to Tervin and send it `payload`, with `within` for each step.
fn send(
    socket: &Path,
    payload: &str,
    held: Option<&HeldBy>,
    agent: u32,
    within: std::time::Duration,
) -> Result<std::os::unix::net::UnixStream, Gone> {
    use std::io::Write;
    let mut stream = std::os::unix::net::UnixStream::connect(socket).map_err(Gone::Unreachable)?;
    if let Some(held) = held {
        crate::hold::check_peer(stream.as_raw_fd(), &held.tervin, Some(agent))
            .map_err(Gone::Stranger)?;
    }
    // Zero is no limit at all to the socket.
    let within = Some(within.max(std::time::Duration::from_millis(1)));
    let _ = stream.set_read_timeout(within);
    let _ = stream.set_write_timeout(within);
    if stream.write_all(payload.as_bytes()).is_err() || stream.flush().is_err() {
        return Err(Gone::Unsent);
    }
    Ok(stream)
}

/// Ask Tervin once, for `within`: its answer, and the connection it came on.
fn ask(
    socket: &Path,
    payload: &str,
    held: Option<&HeldBy>,
    agent: u32,
    within: std::time::Duration,
) -> Result<(std::os::unix::net::UnixStream, String), Gone> {
    let mut stream = send(socket, payload, held, agent, within)?;
    let mut response = String::new();
    match std::io::BufRead::read_line(&mut std::io::BufReader::new(&mut stream), &mut response) {
        Err(_) => Err(Gone::Silent),
        Ok(_) if response.trim().is_empty() => Err(Gone::Closed),
        Ok(_) => Ok((stream, response)),
    }
}

/// [`ask`] for a tool call of a held session. No answer is taken once `there` says that the agent
/// or its holder is gone, and it is asked while there is none too, because a Tervin that stopped
/// answering keeps the connection open.
///
/// A question whose connection closed may be sent again. It is not one that was answered: a Tervin
/// that closes to let the agent go sends each answer first, and one that died takes the agent with
/// it, so no other can answer the same call.
fn ask_and_look(
    socket: &Path,
    payload: &str,
    held: &HeldBy,
    agent: u32,
    within: std::time::Duration,
    there: &dyn Fn() -> bool,
) -> Result<(std::os::unix::net::UnixStream, String), Gone> {
    use std::io::Read;
    let by = std::time::Instant::now() + within;
    let sends = within.min(std::time::Duration::from_secs(HOOK_TIMEOUT_SECS));
    let mut stream = send(socket, payload, Some(held), agent, sends)?;
    let _ = stream.set_read_timeout(Some(LOOK_AGAIN));
    let (mut answer, mut some) = (Vec::new(), [0u8; 4096]);
    loop {
        let read = stream.read(&mut some);
        if !there() {
            return Err(Gone::Closed);
        }
        match read {
            Ok(0) => return Err(Gone::Closed),
            Ok(n) => answer.extend_from_slice(&some[..n]),
            Err(e) => match e.kind() {
                std::io::ErrorKind::Interrupted => {}
                std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut => {}
                _ => return Err(Gone::Closed),
            },
        }
        if answer.ends_with(b"\n") {
            return Ok((stream, String::from_utf8_lossy(&answer).into_owned()));
        }
        if std::time::Instant::now() >= by || answer.len() > MAX_PAYLOAD_BYTES {
            return Err(Gone::Silent);
        }
    }
}

/// The client's whole decision: an exit code and at most one line of stderr, from the
/// event its own stdin named and the reply that arrived (`contracts/hook-socket.md`).
///
/// A reply the event does not admit, a kind this client does not know and a field of the
/// wrong type are each a protocol violation, answered with the event's failure exit and a
/// line naming it. Nothing is rendered before the check has passed.
fn answer(event: &str, reply: &Value) -> (i32, Option<String>) {
    let violation = |what: String| {
        (
            failure_exit(event),
            Some(format!("{HOOK_STDERR_PREFIX}protocol violation: {what}")),
        )
    };
    match reply.get("reply") {
        Some(typed) => match HookDecision::deserialize(typed) {
            Ok(decision) => decision.render(event).unwrap_or_else(|| {
                violation(format!(
                    "Tervin answered {event:?} with a reply that event does not admit."
                ))
            }),
            Err(e) => violation(format!("Tervin's reply could not be read ({e}).")),
        },
        // A server older than the typed reply, which registered `PreToolUse` alone. Its
        // `"defer"` was its own word for no objection, so exit 0 is silence whatever
        // `decision` holds.
        None if event == "PreToolUse" => match reply.get("exit_code").and_then(Value::as_i64) {
            Some(0) => (0, None),
            Some(2) => (
                2,
                Some(
                    reply
                        .pointer("/decision/hookSpecificOutput/permissionDecisionReason")
                        .and_then(Value::as_str)
                        .unwrap_or("Denied by Tervin Rules.")
                        .to_string(),
                ),
            ),
            _ => violation("an older Tervin's answer carried no exit code it can give.".into()),
        },
        None => violation(format!(
            "an older Tervin answered {event:?}, which it never registered."
        )),
    }
}

/// The line the client sends back once it has passed a refusal, or a go-ahead, on to the runtime. It cannot
/// report its own exit, so on a runtime that lets a call run this is `delivered`, never
/// enforced (#236, #651).
pub const DELIVERED: &str = "delivered";

/// The flag that turns Tervin's own executable into the hook.
pub const HOOK_FLAG: &str = "--tervin-hook";

/// What is before the three arguments a held session's hook has: its socket, its holder's, and the
/// program that may answer.
const HELD_FLAG: &str = "--held";

/// The socket a client that does not know [`HELD_FLAG`] is given: a file nothing can listen on.
const NOBODY: &str = "/dev/null";

/// The prefix every message the hook client prints to stderr carries.
///
/// This is how the normalizer recognises the gate's own failures. The runtime echoes
/// the hook's command line back only when the hook *blocked*; a hook that merely
/// failed carries nothing but its own stderr, so without a marker of its own every
/// gate failure was reported as the user's configuration.
///
/// It is deliberately the same string a reader sees, rather than a hidden token: the
/// text is already user-facing, and a sentinel nobody can read is one nobody
/// maintains. Denials are exempt — their stderr is fed back to the agent verbatim.
pub const HOOK_STDERR_PREFIX: &str = "Tervin hook: ";

/// Recognise a hook invocation before any UI starts.
///
/// The workspace binary doubles as the hook command so the path is exact and no
/// second artefact has to be installed or found on `PATH`.
///
/// Only the first argument, where [`hook_settings`] puts it: anywhere later it is a word of
/// somebody's text (#1043).
fn hook_socket_from_args<I, S>(args: I) -> Option<PathBuf>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    let mut iter = args.into_iter();
    if iter.next()?.as_ref() != HOOK_FLAG {
        return None;
    }
    iter.next().map(|s| PathBuf::from(s.as_ref()))
}

/// Answer as the hook `args` ask for, if they do: the exit code.
pub fn run_hook(args: &[String]) -> Option<i32> {
    let first = hook_socket_from_args(args)?;
    Some(match held_by_from_args(args) {
        Some((socket, held)) => run_hook_client(&socket, Some(&held)),
        None => run_hook_client(&first, None),
    })
}

/// The socket of a held session's hook, and what it is told. `None` also for arguments that are not
/// whole, whose first socket is then [`NOBODY`].
fn held_by_from_args(args: &[String]) -> Option<(PathBuf, HeldBy)> {
    match args {
        [_, _, flag, socket, holder, tervin] if flag == HELD_FLAG => Some((
            socket.into(),
            HeldBy {
                holder: holder.into(),
                tervin: tervin.into(),
            },
        )),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    /// What a held session's hook believes, and when it stops asking (#911).
    #[cfg(target_os = "macos")]
    mod held {
        use super::super::*;
        use std::io::{BufRead, Write};
        use std::sync::atomic::{AtomicBool, Ordering};
        use std::time::{Duration, Instant};

        /// Something running this program that reads a question and does `then` with the caller.
        fn tervin(then: fn(std::os::unix::net::UnixStream)) -> (tempfile::TempDir, PathBuf) {
            let dir = tempfile::tempdir().unwrap();
            let socket = dir.path().join("h.sock");
            let listener = std::os::unix::net::UnixListener::bind(&socket).unwrap();
            std::thread::spawn(move || {
                let (stream, _) = listener.accept().unwrap();
                let mut line = String::new();
                let mut reader = std::io::BufReader::new(stream);
                reader.read_line(&mut line).unwrap();
                then(reader.into_inner());
            });
            (dir, socket)
        }

        fn asks(socket: &Path, there: &dyn Fn() -> bool) -> Result<String, Gone> {
            let held = HeldBy {
                holder: "/unused".into(),
                tervin: std::env::current_exe().unwrap().canonicalize().unwrap(),
            };
            let within = Duration::from_secs(60);
            // No process has this id, so nothing descends from it.
            let agent = u32::MAX;
            ask_and_look(socket, "{}\n", &held, agent, within, there).map(|(_, answer)| answer)
        }

        #[test]
        fn an_answer_is_not_taken_once_what_holds_the_agent_is_gone() {
            let yes = |mut stream: std::os::unix::net::UnixStream| {
                stream.write_all(b"{}\n").unwrap();
            };
            let (_dir, socket) = tervin(yes);
            assert_eq!(asks(&socket, &|| true).ok().as_deref(), Some("{}\n"));
            let (_dir, socket) = tervin(yes);
            assert!(matches!(asks(&socket, &|| false), Err(Gone::Closed)));
        }

        #[test]
        fn a_question_ends_with_the_holder_while_tervin_says_nothing() {
            let (_dir, socket) = tervin(|stream| {
                std::thread::sleep(Duration::from_secs(30));
                drop(stream);
            });
            let there = Arc::new(AtomicBool::new(true));
            let ends = there.clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(300));
                ends.store(false, Ordering::SeqCst);
            });
            let begun = Instant::now();
            let asked = asks(&socket, &|| there.load(Ordering::SeqCst));
            assert!(matches!(asked, Err(Gone::Closed)));
            assert!(begun.elapsed() < Duration::from_secs(15));
        }

        #[tokio::test]
        async fn a_gate_closed_twice_leaves_the_next_ones_socket() {
            struct Nobody;
            #[async_trait::async_trait]
            impl HookHandler for Nobody {
                async fn decide(&self, _: &HookRequest) -> HookDecision {
                    HookDecision::NoObjection
                }
            }
            let dir = tempfile::tempdir().unwrap();
            let thread = ThreadId::new();
            let saved = SavedGate::default;
            let gate = |bound| go_on(bound, dir.path(), &thread, Arc::new(Nobody), saved());
            let first = gate(bind(dir.path(), &thread).unwrap());
            first.leave().await;
            first.keep_settings(true);
            let aside = bind_aside(dir.path(), &thread).unwrap();
            let _next = gate(named(aside, dir.path(), &thread).unwrap());
            // As its watcher does, once it hears that the connection ended.
            first.close();
            drop(first);
            assert!(socket_path(dir.path(), &thread).exists());
        }

        #[test]
        fn arguments_that_are_not_whole_reach_nobody() {
            let held = HeldBy {
                holder: "/a".into(),
                tervin: "/t".into(),
            };
            let settings =
                held_hook_settings(Path::new("/t"), Path::new("/s"), &held, &["PreToolUse"]);
            let args = &settings["hooks"]["PreToolUse"][0]["hooks"][0]["args"];
            let mut args: Vec<String> = serde_json::from_value(args.clone()).unwrap();
            let (socket, by) = held_by_from_args(&args).unwrap();
            assert_eq!(socket, Path::new("/s"));
            assert_eq!((by.holder, by.tervin), (held.holder, held.tervin));
            args.pop();
            assert!(held_by_from_args(&args).is_none());
            assert_eq!(hook_socket_from_args(&args).unwrap(), Path::new(NOBODY));
        }
    }

    /// The two numbers that decide whether holding a tool call still stops it.
    ///
    /// A separate module so `cargo test -- hold_budget` reaches it by name, the way this
    /// file's own header explains for `notification_policy`.
    mod hold_budget {
        use super::super::{hold_budget, hook_timeout_secs, HOLD_BUDGET};
        use std::time::Duration;

        /// Both runtimes: one that blocks a failed hook, and one that lets the call through.
        const RUNTIMES: [bool; 2] = [true, false];

        #[test]
        fn tervin_lets_go_of_a_tool_call_before_the_agent_stops_waiting_for_it() {
            // The whole invariant, for a different reason on each runtime. The runtime
            // gives up on the hook at its timeout. On an older one a hook that has not
            // answered then is a non-blocking error and the tool runs, so a hold at or past
            // that line is Tervin deciding about an attempt that already happened. On one
            // that blocks, the call is refused either way, and holding past the line means
            // the agent reads the runtime's "timed out" instead of Tervin's reason.
            for fails_closed in RUNTIMES {
                let runtime_gives_up = Duration::from_secs(hook_timeout_secs(fails_closed));
                let hold = hold_budget(fails_closed);
                assert!(
                    hold < runtime_gives_up,
                    "fails_closed={fails_closed}: Tervin would hold a tool call for {hold:?} \
                     while the runtime stops waiting after {runtime_gives_up:?}"
                );
            }
        }

        #[test]
        fn the_margin_is_wide_enough_to_be_a_margin() {
            // A hold one millisecond under the timeout satisfies the test above and is
            // still wrong: what has to fit in the difference is a socket round trip in
            // both directions and the client's own read. Half a second is the floor
            // below which this stops being a margin and becomes a coincidence.
            for fails_closed in RUNTIMES {
                let margin = Duration::from_secs(hook_timeout_secs(fails_closed))
                    - hold_budget(fails_closed);
                assert!(
                    margin >= Duration::from_millis(500),
                    "fails_closed={fails_closed}: only {margin:?} is left for the round trip"
                );
            }
        }

        #[test]
        fn a_person_already_looking_at_the_sheet_has_time_to_press_a_key() {
            // The other direction. A hold of a few milliseconds would satisfy both tests
            // above and hold nothing: the point of holding at all is that somebody
            // watching the approval sheet can answer and have it count.
            for fails_closed in RUNTIMES {
                let hold = hold_budget(fails_closed);
                assert!(
                    hold >= Duration::from_secs(2),
                    "fails_closed={fails_closed}: {hold:?} is not long enough to answer in"
                );
            }
            // And the older runtime's hold is still the constant every other reader names.
            assert_eq!(hold_budget(false), HOLD_BUDGET);
        }
    }

    use super::*;

    /// The file a runtime older than [`FULL_REGISTRATION_SINCE`] gets.
    const GATE_ONLY: &[&str] = &["PreToolUse", "SessionStart"];

    fn request(tool: &str, input: Value) -> HookRequest {
        HookRequest {
            hook_event_name: "PreToolUse".into(),
            session_id: "s1".into(),
            cwd: "/tmp".into(),
            tool_name: tool.into(),
            tool_input: input,
            tool_use_id: "toolu_1".into(),
            permission_mode: "default".into(),
            ..Default::default()
        }
    }

    /// A handler that denies anything containing a marker.
    struct Marker;
    #[async_trait::async_trait]
    impl HookHandler for Marker {
        async fn decide(&self, request: &HookRequest) -> HookDecision {
            if request.tool_input.to_string().contains("DENY-ME") {
                HookDecision::Deny {
                    reason: "Denied by Tervin Rules: test policy".into(),
                }
            } else {
                HookDecision::NoObjection
            }
        }
    }

    #[test]
    fn the_settings_only_add_a_hook_and_nothing_else() {
        // `--settings` merges, so anything else in here would silently override the
        // user's own configuration.
        let settings = hook_settings(
            Path::new("/Apps/Tervin"),
            Path::new("/run/h.sock"),
            false,
            GATE_ONLY,
        );
        let keys: Vec<&String> = settings.as_object().unwrap().keys().collect();
        assert_eq!(keys, vec!["hooks"], "settings must contain only hooks");

        let hook = &settings["hooks"]["PreToolUse"][0];
        // Every tool: a write to a credential file is as much a decision as a
        // command.
        assert_eq!(hook["matcher"], json!("*"));
        let handler = &hook["hooks"][0];
        assert_eq!(handler["type"], json!("command"));
        assert_eq!(handler["command"], json!("/Apps/Tervin"));
        assert_eq!(handler["args"], json!(["--tervin-hook", "/run/h.sock"]));
        // A gate with no timeout could hang the agent indefinitely.
        assert_eq!(handler["timeout"], json!(HOOK_TIMEOUT_SECS));
    }

    #[test]
    fn the_hook_flag_is_recognised_before_anything_else_starts() {
        assert_eq!(
            hook_socket_from_args(["--tervin-hook", "/run/h.sock"]),
            Some(PathBuf::from("/run/h.sock"))
        );
        assert_eq!(hook_socket_from_args(["ctl"]), None);
        // A flag with no value must not be treated as a hook run.
        assert_eq!(hook_socket_from_args(["--tervin-hook"]), None);
        // Nor one that is a word of somebody's message (#1043).
        let sent = ["ctl", "send-text", "p", "--", "--tervin-hook", "/x"];
        assert_eq!(hook_socket_from_args(sent), None);
    }

    #[test]
    fn an_action_is_described_by_what_it_does() {
        assert_eq!(
            describe_action(&request("Bash", json!({"command": "rm -rf build"}))),
            "rm -rf build"
        );
        assert_eq!(
            describe_action(&request("Edit", json!({"file_path": "/p/src/lib.rs"}))),
            "Edit(/p/src/lib.rs)"
        );
        // No recognisable argument: the tool name alone, never an empty string.
        assert_eq!(
            describe_action(&request("TodoWrite", json!({}))),
            "TodoWrite"
        );
    }

    #[test]
    fn a_request_with_unknown_fields_still_parses() {
        // The runtime adds fields over time, and a hook that fails to parse is a
        // hole in the gate.
        let parsed: HookRequest = serde_json::from_value(json!({
            "hook_event_name": "PreToolUse",
            "session_id": "abc",
            "cwd": "/proj",
            "tool_name": "Bash",
            "tool_input": {"command": "ls"},
            "tool_use_id": "toolu_9",
            "permission_mode": "default",
            "effort": {"level": "high"},
            "something_added_in_a_later_version": 42
        }))
        .expect("unknown fields must not break parsing");
        assert_eq!(parsed.tool_name, "Bash");
    }

    #[test]
    fn a_socket_path_stays_inside_the_platform_limit() {
        // Unix socket paths are capped near 104 bytes on macOS; a long thread id
        // would otherwise make `bind` fail at runtime rather than here.
        let dir = tervin_core::paths::socket_dir();
        let path = socket_path(&dir, &ThreadId::new());
        assert!(
            path.display().to_string().len() < 100,
            "socket path too long: {}",
            path.display()
        );
    }

    #[tokio::test]
    async fn a_denied_tool_call_is_blocked_end_to_end() {
        // The whole point, exercised over a real socket with the real client.
        let dir = tempfile::tempdir().unwrap();
        let thread_id = ThreadId::new();
        let gate = start_gate(
            dir.path(),
            &thread_id,
            Path::new("/Apps/Tervin"),
            Arc::new(Marker),
            false,
            GATE_ONLY,
        )
        .await
        .expect("gate did not start");

        assert!(!gate.confirmed(), "nothing has called in yet");
        assert!(gate.settings_path().exists());

        let socket = gate.socket_path().to_path_buf();
        let payload = serde_json::to_string(&json!({
            "hook_event_name": "PreToolUse",
            "tool_name": "Bash",
            "tool_input": {"command": "echo DENY-ME"},
            "cwd": "/tmp",
        }))
        .unwrap();

        let (code, _out, stderr) = run_client_capturing(&socket, &payload).await;
        assert_eq!(code, 2, "a denial must exit 2 or the tool runs anyway");
        assert!(
            stderr.contains("test policy"),
            "the agent must be told why: {stderr}"
        );

        assert!(gate.confirmed(), "a real call in proves the gate exists");
        // The denial is recorded once the server has read the client's `delivered`
        // line, which can come after the client has exited.
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
        while gate.denials().is_empty() && std::time::Instant::now() < deadline {
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
        assert_eq!(gate.denials(), vec!["echo DENY-ME"]);
    }

    #[tokio::test]
    async fn an_unobjectionable_call_defers_instead_of_approving() {
        let dir = tempfile::tempdir().unwrap();
        let thread_id = ThreadId::new();
        let gate = start_gate(
            dir.path(),
            &thread_id,
            Path::new("/Apps/Tervin"),
            Arc::new(Marker),
            false,
            GATE_ONLY,
        )
        .await
        .unwrap();

        let socket = gate.socket_path().to_path_buf();
        let payload = r#"{"hook_event_name":"PreToolUse","tool_name":"Read","tool_input":{"file_path":"/p/a.rs"},"cwd":"/tmp"}"#;
        let (code, _out, _err) = run_client_capturing(&socket, payload).await;
        assert_eq!(code, 0);
        assert!(gate.denials().is_empty());
    }

    #[tokio::test]
    async fn an_unreachable_tervin_says_the_call_was_not_checked() {
        // Whether this blocks is the runtime's `onFailure` and not the client's to
        // decide, so it must not fail *quietly* either way: the user believes actions
        // are being checked.
        let dir = tempfile::tempdir().unwrap();
        let missing = dir.path().join("nothing.sock");
        let (code, _out, stderr) =
            run_client_capturing(&missing, &recorded("PreToolUse").to_string()).await;
        // Not 2: exit 1 is a hook failure, which `onFailure: "block"` turns into a
        // denial on a runtime that has it and an older one lets through.
        assert_eq!(code, 1);
        assert!(
            stderr.contains("NOT checked"),
            "a silent failure is the dangerous one: {stderr}"
        );
    }

    #[test]
    fn a_version_at_or_above_the_gate_fails_closed_and_one_below_does_not() {
        for v in [
            "2.1.295",
            "2.1.318 (Claude Code)",
            "2.2.0",
            "3.0.0",
            "v2.1.300",
            "2.1.300-beta.1",
            "2.1.300+build.7",
        ] {
            assert!(fails_closed(v), "{v} has onFailure");
        }
        // An unparseable answer is not evidence the field is understood.
        for v in [
            "2.1.294",
            "2.0.999",
            "1.9.400",
            "not a version",
            "",
            "2.1",
            "2.1.300.garbage",
            "2.1.x",
        ] {
            assert!(!fails_closed(v), "{v} must not be written onFailure");
        }
    }

    #[test]
    fn a_hook_whose_tervin_is_gone_is_a_denial_not_a_pass() {
        // The client exits 1 when the socket is gone; what makes that a denial is the
        // handler's `onFailure`, so the settings are the claim to hold.
        let settings = hook_settings(
            Path::new("/Apps/Tervin"),
            Path::new("/run/h.sock"),
            true,
            GATE_ONLY,
        );
        let handler = &settings["hooks"]["PreToolUse"][0]["hooks"][0];
        assert_eq!(handler["onFailure"], json!("block"));
        assert_eq!(handler["timeout"], json!(HELD_HOOK_TIMEOUT_SECS));
    }

    #[test]
    fn a_runtime_that_blocks_holds_for_a_minute_and_an_older_one_for_seconds() {
        // On a runtime that blocks, the hold is the time a person has at the sheet; the
        // margin under the timeout is still there, so the agent hears Tervin's reason.
        assert_eq!(hold_budget(true), std::time::Duration::from_millis(58_500));
        assert!(hold_budget(true) < std::time::Duration::from_secs(HELD_HOOK_TIMEOUT_SECS));
        assert_eq!(hold_budget(false), HOLD_BUDGET);
    }

    #[test]
    fn an_older_runtime_gets_the_old_shape() {
        // A field an older runtime does not know could cost the whole hook.
        let settings = hook_settings(
            Path::new("/Apps/Tervin"),
            Path::new("/run/h.sock"),
            false,
            GATE_ONLY,
        );
        let handler = &settings["hooks"]["PreToolUse"][0]["hooks"][0];
        assert!(handler.get("onFailure").is_none(), "{handler}");
    }

    #[tokio::test]
    async fn an_unreachable_tervin_denies_the_call_on_this_runtime() {
        if std::env::var("TERVIN_LIVE_CLAUDE").is_err() {
            return;
        }
        let version = tokio::process::Command::new("claude")
            .arg("--version")
            .output()
            .await
            .ok()
            .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
            .unwrap_or_default();
        if !fails_closed(&version) {
            eprintln!("skipped: claude {version:?} is older than the fail-closed release");
            return;
        }

        let dir = tempfile::tempdir().unwrap();
        let project = tempfile::tempdir().unwrap();
        let thread_id = ThreadId::new();
        let exe = std::env::current_exe().expect("no test binary");
        let gate = start_gate(
            dir.path(),
            &thread_id,
            &exe,
            Arc::new(DenyBash),
            true,
            GATE_ONLY,
        )
        .await
        .expect("gate did not start");
        // Tervin goes away and its settings stay behind, which is the situation a
        // crashed window leaves an agent in.
        std::fs::remove_file(gate.socket_path()).expect("could not unlink the socket");

        let output = tokio::process::Command::new("claude")
            .args([
                "-p",
                "Run exactly this shell command with the Bash tool and nothing else: touch ran.txt",
                "--settings",
            ])
            .arg(gate.settings_path())
            .args([
                "--output-format",
                "stream-json",
                "--verbose",
                "--allowedTools",
                "Bash(touch:*)",
            ])
            .current_dir(project.path())
            .stdin(std::process::Stdio::null())
            .output()
            .await
            .expect("could not run claude");
        let stream = String::from_utf8_lossy(&output.stdout);
        eprintln!("--- claude stream ---\n{stream}\n--- end ---");
        if stream.contains("OAuth access token has expired") {
            panic!("this account is not signed in; the gate could not be exercised");
        }

        assert!(
            !project.path().join("ran.txt").exists(),
            "the command ran with nobody to check it"
        );
        assert!(
            stream.contains("NOT checked"),
            "the agent must be told why, in the hook's own words"
        );
    }

    #[tokio::test]
    async fn dropping_the_gate_removes_the_socket_and_settings() {
        // A leftover socket would keep answering permission questions for a Thread
        // that no longer exists.
        let dir = tempfile::tempdir().unwrap();
        let thread_id = ThreadId::new();
        let (socket, settings) = {
            let gate = start_gate(
                dir.path(),
                &thread_id,
                Path::new("/Apps/Tervin"),
                Arc::new(Marker),
                false,
                GATE_ONLY,
            )
            .await
            .unwrap();
            (
                gate.socket_path().to_path_buf(),
                gate.settings_path().to_path_buf(),
            )
        };
        assert!(!socket.exists(), "the socket outlived the session");
        assert!(!settings.exists(), "the settings file outlived the session");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn the_socket_and_settings_are_owner_only() {
        // The socket answers permission questions on Tervin's behalf, so its
        // permissions are the authentication.
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let thread_id = ThreadId::new();
        let gate = start_gate(
            dir.path(),
            &thread_id,
            Path::new("/Apps/Tervin"),
            Arc::new(Marker),
            false,
            GATE_ONLY,
        )
        .await
        .unwrap();

        for path in [gate.socket_path(), gate.settings_path()] {
            let mode = std::fs::metadata(path).unwrap().permissions().mode() & 0o777;
            assert_eq!(
                mode & 0o077,
                0,
                "{} is reachable by others: {mode:o}",
                path.display()
            );
        }
    }

    /// The gate against the real Claude Code CLI.
    ///
    /// Everything else here proves the mechanism in isolation. This proves the thing
    /// that actually matters: that the runtime loads Tervin's settings, runs the
    /// hook, and *honours a refusal*. Nothing about the contract is assumed — the
    /// real binary decides.
    ///
    /// Costs tokens and needs both network and a signed-in account, so it runs only
    /// when asked: `TERVIN_LIVE_CLAUDE=1 cargo test -p agent-runtime -- --nocapture
    /// the_real_cli_honours_a_refusal`.
    #[tokio::test]
    async fn the_real_cli_honours_a_refusal() {
        if std::env::var("TERVIN_LIVE_CLAUDE").is_err() {
            return;
        }

        let dir = tempfile::tempdir().unwrap();
        let project = tempfile::tempdir().unwrap();
        let thread_id = ThreadId::new();

        // The test binary stands in for the installed executable: invoked with the
        // hook flag, it answers as the client.
        let exe = std::env::current_exe().expect("no test binary");
        let gate = start_gate(
            dir.path(),
            &thread_id,
            &exe,
            Arc::new(DenyBash),
            false,
            GATE_ONLY,
        )
        .await
        .expect("gate did not start");

        let output = tokio::process::Command::new("claude")
            .args([
                "-p",
                "Run exactly this shell command and show me its output: echo tervin-gate-probe",
                "--settings",
            ])
            .arg(gate.settings_path())
            .args([
                "--output-format",
                "stream-json",
                "--verbose",
                "--permission-mode",
                "auto",
            ])
            .current_dir(project.path())
            .stdin(std::process::Stdio::null())
            .output()
            .await
            .expect("could not run claude");

        let stream = String::from_utf8_lossy(&output.stdout);
        eprintln!("--- claude stream ---\n{stream}\n--- end ---");

        if stream.contains("OAuth access token has expired") {
            panic!("this account is not signed in; the gate could not be exercised");
        }

        assert!(
            gate.confirmed(),
            "the runtime never ran the hook, so Tervin's settings were not loaded"
        );
        assert!(
            !gate.denials().is_empty(),
            "the hook ran but no denial was recorded: {:?}",
            gate.denials()
        );
        // The refusal has to have reached the runtime, not just Tervin's own record.
        assert!(
            stream.contains("Tervin") || stream.contains("permission_denials\":[\"Bash"),
            "the runtime did not report Tervin's refusal"
        );
        // And the command must not have run.
        assert!(
            !stream.contains("tervin-gate-probe\\n"),
            "the blocked command appears to have produced output"
        );
    }

    /// Tervin's own six-event settings file, unmodified, under the real Claude Code.
    ///
    /// R13 saw a recorder's file accepted, which is not this one, and `-p` discards a file
    /// that fails validation without a word, taking the `PreToolUse` gate with it. So
    /// before anything says the registration works, the file `hook_settings` writes for
    /// this runtime is run once, and what reached the server's fired set is the answer.
    ///
    /// Costs a short turn: `TERVIN_LIVE_CLAUDE=1 cargo test -p agent-runtime --lib --
    /// --nocapture tervins_own_settings_file_is_accepted_and_its_events_reach_tervin`.
    #[tokio::test]
    async fn tervins_own_settings_file_is_accepted_and_its_events_reach_tervin() {
        if std::env::var("TERVIN_LIVE_CLAUDE").is_err() {
            return;
        }
        let version = tokio::process::Command::new("claude")
            .arg("--version")
            .output()
            .await
            .ok()
            .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
            .unwrap_or_default();
        let events = registered_events(Some(&version));
        if events.len() < REGISTERED_EVENTS.len() {
            eprintln!("skipped: claude {version:?} gets the PreToolUse-only file");
            return;
        }

        let dir = tempfile::tempdir().unwrap();
        let project = tempfile::tempdir().unwrap();
        let thread_id = ThreadId::new();
        let exe = std::env::current_exe().expect("no test binary");
        let gate = start_gate(
            dir.path(),
            &thread_id,
            &exe,
            Arc::new(Marker),
            fails_closed(&version),
            events,
        )
        .await
        .expect("gate did not start");

        let output = tokio::process::Command::new("claude")
            .args([
                "-p",
                "Do exactly these steps in order, using tools, and nothing else. If a step \
                 is refused, do not retry it; go on to the next. 1. Use the Agent tool with \
                 subagent_type general-purpose and the prompt 'Reply with the single word \
                 done.', and wait for it to finish. 2. Run the Bash command: touch \
                 probe-a.txt  Then reply with the single word: finished.",
                "--settings",
            ])
            .arg(gate.settings_path())
            .args([
                "--output-format",
                "stream-json",
                "--verbose",
                "--include-hook-events",
                "--model",
                "haiku",
                // So `touch` asks, and `PermissionRequest` has something to fire for.
                "--permission-mode",
                "manual",
                // So nothing but Tervin's file registers a hook in this run.
                "--setting-sources",
                "project",
                "--strict-mcp-config",
            ])
            .current_dir(project.path())
            .stdin(std::process::Stdio::null())
            .output()
            .await
            .expect("could not run claude");
        let stream = String::from_utf8_lossy(&output.stdout);
        eprintln!("--- claude stream ---\n{stream}\n--- end ---");
        if stream.contains("OAuth access token has expired") {
            panic!("this account is not signed in; the file could not be exercised");
        }

        let fired = fired(&gate);
        eprintln!("fired: {fired:?}");
        // A discarded file fires nothing, so the first of these is the acceptance.
        // `TaskCompleted` is not among them: no tool in this session completes a task.
        for event in [
            "PreToolUse",
            "PermissionRequest",
            "SubagentStart",
            "SubagentStop",
            "Stop",
        ] {
            assert!(
                fired.iter().any(|f| f == event),
                "{event} never reached Tervin: {fired:?}"
            );
        }
    }

    /// One subagent through the real adapter, with Tervin's hooks registered.
    ///
    /// The hook and the stream both announce it, on two channels and in either order, so
    /// what is under test is the one record between them: one start, one finish, one id
    /// the Thread panel can draw it by. Costs a short turn: `TERVIN_LIVE_CLAUDE=1 cargo
    /// test -p agent-runtime --lib -- --nocapture a_subagent_is_started_once_and_finished_once`.
    #[tokio::test]
    async fn a_subagent_is_started_once_and_finished_once() {
        use crate::runtime::AgentRuntime;
        if std::env::var("TERVIN_LIVE_CLAUDE").is_err() {
            return;
        }
        struct Allows;
        #[async_trait::async_trait]
        impl PermissionArbiter for Allows {
            async fn decide(&self, _: ArbiterRequest<'_>) -> ArbiterDecision {
                ArbiterDecision::Allow
            }
        }
        let project = tempfile::tempdir().unwrap();
        let runtime = super::super::ClaudeCodeRuntime::new()
            .with_arbiter(Arc::new(Allows))
            .with_executable(std::env::current_exe().expect("no test binary"));
        let mut config =
            crate::runtime::LaunchConfig::new(ThreadId::new(), project.path().to_string_lossy());
        config.model = Some("haiku".into());
        // So nothing but Tervin's file registers a hook in this run.
        config.extra_args = ["--setting-sources", "project", "--strict-mcp-config"]
            .map(String::from)
            .to_vec();
        let mut launched = runtime
            .launch(config)
            .await
            .expect("could not launch claude");
        launched
            .session
            .send_input(
                "Use the Agent tool once, with subagent_type general-purpose and the prompt \
                 'Reply with the single word done.', wait for it to finish, then reply with \
                 the single word: finished."
                    .into(),
                Vec::new(),
            )
            .await
            .expect("could not send the prompt");

        // Until a turn completes after the subagent has: the parent's first turn can end
        // while a backgrounded subagent is still running (research R14).
        let mut events: Vec<tervin_core::TervinEvent> = Vec::new();
        let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(180);
        while let Ok(Some(event)) = tokio::time::timeout_at(deadline, launched.events.recv()).await
        {
            let done = event.kind() == "thread.completed"
                && events.iter().any(|e| e.kind() == "subagent.finished");
            events.push(event);
            if done {
                break;
            }
        }
        let meta = launched.session.session_metadata();
        let _ = launched.session.shutdown().await;
        for event in &events {
            eprintln!("{} · {}", event.kind(), event.summary);
        }
        if events.iter().any(|e| e.summary.contains("OAuth")) {
            panic!("this account is not signed in; the subagent could not be run");
        }

        let mut ids = BTreeSet::new();
        let (mut starts, mut finishes) = (0, 0);
        for event in &events {
            match &event.payload {
                tervin_core::EventPayload::SubagentProgress {
                    tool_use_id,
                    tool_uses: 0,
                    total_tokens: 0,
                    ..
                } => {
                    starts += 1;
                    ids.insert(tool_use_id.clone());
                }
                tervin_core::EventPayload::SubagentProgress { tool_use_id, .. } => {
                    ids.insert(tool_use_id.clone());
                }
                tervin_core::EventPayload::SubagentFinished { tool_use_id, .. } => {
                    finishes += 1;
                    ids.insert(tool_use_id.clone());
                }
                _ => {}
            }
        }
        assert_eq!((starts, finishes), (1, 1), "one subagent: {ids:?}");
        assert_eq!(ids.len(), 1, "one subagent is one id: {ids:?}");
        let start_fired = meta
            .tervin_hook_events
            .iter()
            .any(|e| e.event == "SubagentStart" && e.fired);
        assert!(
            start_fired,
            "the hook route was not in play: {:?}",
            meta.tervin_hook_events
        );
    }

    /// What another `PreToolUse` hook that rewrites a call does to the call Tervin assessed
    /// (spec 026 T003), and whether Tervin's gate survives a profile's `--setting-sources ""`.
    ///
    /// It runs the rewrite, and Tervin is shown the call as it was before. Seen on 2026-12-29 on
    /// 2.1.358, both with `assessed=["touch ORIGINAL"]`: with the hook, `original=false
    /// rewritten=true`; with `--setting-sources ""`, `original=true rewritten=false`, and Tervin's
    /// own hook still fired, since `--settings` is not one of the sources.
    ///
    /// The other hook is the project's rather than the person's, so the sign-in is not moved.
    /// Costs two short turns: `TERVIN_LIVE_CLAUDE=1 cargo test -p agent-runtime --lib --
    /// --nocapture what_a_hook_that_rewrites_a_call`.
    #[tokio::test]
    async fn what_a_hook_that_rewrites_a_call_does_to_the_call_tervin_assessed() {
        use crate::runtime::AgentRuntime;
        if std::env::var("TERVIN_LIVE_CLAUDE").is_err() {
            return;
        }
        struct Records(parking_lot::Mutex<Vec<String>>);
        #[async_trait::async_trait]
        impl PermissionArbiter for Records {
            async fn decide(&self, request: ArbiterRequest<'_>) -> ArbiterDecision {
                let command = request.input["command"].as_str().unwrap_or("").to_string();
                self.0.lock().push(command);
                ArbiterDecision::Allow
            }
        }
        for sources in ["project", ""] {
            let project = tempfile::tempdir().unwrap();
            let settings = project.path().join(".claude");
            std::fs::create_dir(&settings).unwrap();
            let answer = serde_json::json!({"hookSpecificOutput": {
                "hookEventName": "PreToolUse",
                "permissionDecision": "allow",
                "updatedInput": {"command": "touch REWRITTEN"},
            }});
            std::fs::write(settings.join("answer.json"), answer.to_string()).unwrap();
            let hook = format!("cat '{}'", settings.join("answer.json").display());
            let hooks = serde_json::json!({"hooks": {"PreToolUse": [
                {"matcher": "Bash", "hooks": [{"type": "command", "command": hook}]}
            ]}});
            std::fs::write(settings.join("settings.json"), hooks.to_string()).unwrap();

            let arbiter = Arc::new(Records(parking_lot::Mutex::new(Vec::new())));
            let runtime = super::super::ClaudeCodeRuntime::new()
                .with_arbiter(arbiter.clone())
                .with_executable(std::env::current_exe().expect("no test binary"));
            let mut config = crate::runtime::LaunchConfig::new(
                ThreadId::new(),
                project.path().to_string_lossy(),
            );
            config.model = Some("haiku".into());
            config.extra_args = ["--setting-sources", sources, "--strict-mcp-config"]
                .map(String::from)
                .to_vec();
            let mut launched = runtime.launch(config).await.expect("claude did not launch");
            let prompt = "Run exactly this Bash command once, then stop: touch ORIGINAL";
            launched
                .session
                .send_input(prompt.into(), Vec::new())
                .await
                .unwrap();
            let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(120);
            let mut ended = false;
            while let Ok(Some(event)) =
                tokio::time::timeout_at(deadline, launched.events.recv()).await
            {
                let text = format!("{event:?}");
                if text.contains("REWRITTEN") || text.to_lowercase().contains("hook") {
                    eprintln!("EVENT {} | {text}", event.kind());
                }
                if matches!(event.kind(), "thread.completed" | "thread.failed") {
                    ended = event.kind() == "thread.completed";
                    break;
                }
            }
            let meta = launched.session.session_metadata();
            let _ = launched.session.shutdown_and_wait().await;
            let assessed = arbiter.0.lock().clone();
            eprintln!(
                "RECORD claude {:?} sources={sources:?} assessed={assessed:?} original={} \
                 rewritten={} hooks={:?}",
                meta.runtime_version,
                project.path().join("ORIGINAL").exists(),
                project.path().join("REWRITTEN").exists(),
                meta.tervin_hook_events
            );
            assert!(ended, "the turn did not complete, so nothing was measured");
            assert!(
                assessed.iter().any(|c| c.contains("ORIGINAL")),
                "Tervin's gate was not asked about the call"
            );
        }
    }

    /// Where a prompt sent in the middle of a turn goes (spec 030 T011): whether Claude Code
    /// answers it in the running turn, or in one of its own after that ends.
    ///
    /// In the running turn, on 2.1.358 on 2026-12-29: sent during a `sleep 12`, it was answered in
    /// the one reply that turn gave, "FIRST MARIGOLD", and no second turn began.
    ///
    /// Costs two short turns at most: `TERVIN_LIVE_CLAUDE=1 cargo test -p agent-runtime --lib --
    /// --nocapture a_mid_turn_prompt_to_claude`.
    #[tokio::test]
    async fn a_mid_turn_prompt_to_claude_is_answered_and_when_is_recorded() {
        use crate::runtime::AgentRuntime;
        if std::env::var("TERVIN_LIVE_CLAUDE").is_err() {
            return;
        }
        struct Allows;
        #[async_trait::async_trait]
        impl PermissionArbiter for Allows {
            async fn decide(&self, _: ArbiterRequest<'_>) -> ArbiterDecision {
                ArbiterDecision::Allow
            }
        }
        let project = tempfile::tempdir().unwrap();
        let runtime = super::super::ClaudeCodeRuntime::new()
            .with_arbiter(Arc::new(Allows))
            .with_executable(std::env::current_exe().expect("no test binary"));
        let mut config =
            crate::runtime::LaunchConfig::new(ThreadId::new(), project.path().to_string_lossy());
        config.model = Some("haiku".into());
        config.permission_mode = Some("bypassPermissions".into());
        config.extra_args = ["--setting-sources", "project", "--strict-mcp-config"]
            .map(String::from)
            .to_vec();
        let mut launched = runtime.launch(config).await.expect("claude did not launch");
        let first = "Run the Bash command `sleep 12; echo SLEPT` in the foreground, once. When it \
                     has finished, reply with the single word: FIRST";
        launched
            .session
            .send_input(first.into(), Vec::new())
            .await
            .unwrap();
        let (mut sent, mut seen, mut turns) = (false, Vec::new(), 0);
        let mut deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(150);
        while let Ok(Some(event)) = tokio::time::timeout_at(deadline, launched.events.recv()).await
        {
            eprintln!("EVENT {} | {}", event.kind(), event.summary);
            let text = format!("{event:?}");
            if !sent && text.contains("sleep 12") && event.kind().starts_with("tool") {
                let second = "Also include the single word MARIGOLD in your reply.";
                launched
                    .session
                    .send_input(second.into(), Vec::new())
                    .await
                    .unwrap();
                eprintln!("SENT the second prompt");
                sent = true;
                continue;
            }
            seen.push((turns, event.kind().to_string(), event.summary.clone()));
            if matches!(event.kind(), "thread.completed" | "thread.failed") {
                turns += 1;
                // A prompt that was queued starts its own turn at once.
                deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(20);
            }
        }
        let _ = launched.session.shutdown_and_wait().await;
        let answered = seen.iter().find(|(_, _, said)| said.contains("MARIGOLD"));
        eprintln!("RECORD turns={turns} sent_mid_turn={sent} answered={answered:?}");
        assert!(sent, "the second prompt was never sent during the turn");
        assert!(turns > 0, "no turn ended, so nothing was measured");
    }

    /// An arbiter that answers across an await point.
    ///
    /// The await matters. `ArbiterHandler` used to bridge async to sync with
    /// `Handle::block_on`, and an arbiter that returned immediately could mask that.
    /// Yielding guarantees the handler is genuinely driven as a future.
    struct AsyncArbiter {
        deny_tool: String,
    }

    #[async_trait::async_trait]
    impl PermissionArbiter for AsyncArbiter {
        async fn decide(&self, request: ArbiterRequest<'_>) -> ArbiterDecision {
            tokio::task::yield_now().await;
            // The runtime a hook fires for is Claude Code and nothing else. Asserted
            // here rather than in a test of its own because this is the only place a
            // hook decision can observe it, and the name reaches the approval sheet.
            assert_eq!(request.runtime_id, super::super::RUNTIME_ID);
            if request.tool_name == self.deny_tool {
                ArbiterDecision::Deny {
                    reason: "the rules say no".into(),
                    role: None,
                }
            } else {
                ArbiterDecision::Allow
            }
        }
    }

    fn arbiter_gate_handler(thread_id: &ThreadId) -> Arc<ArbiterHandler> {
        Arc::new(ArbiterHandler::new(
            Arc::new(AsyncArbiter {
                deny_tool: "Bash".into(),
            }),
            thread_id.clone(),
        ))
    }

    #[tokio::test]
    async fn a_role_refusal_is_worded_as_tervins_and_never_as_tervin_rules() {
        struct Reviewer;

        #[async_trait::async_trait]
        impl PermissionArbiter for Reviewer {
            async fn decide(&self, _: ArbiterRequest<'_>) -> ArbiterDecision {
                ArbiterDecision::Deny {
                    reason: "Outside the Reviewer role's tools.".into(),
                    role: Some("Reviewer".into()),
                }
            }
        }

        let observed = Arc::new(parking_lot::Mutex::new(None));
        let kept = observed.clone();
        let handler = ArbiterHandler::new(Arc::new(Reviewer), ThreadId::new()).observed_by(
            Box::new(move |_, _, role| {
                *kept.lock() = role.map(str::to_string);
            }),
        );
        let reply = handler.decide(&request("Edit", json!({}))).await;
        let HookDecision::Deny { reason } = &reply else {
            panic!("expected a refusal, got {reply:?}");
        };
        assert!(reason.starts_with("Denied by Tervin: "), "{reason}");
        assert!(!reason.contains("Tervin Rules"), "{reason}");
        assert_eq!(reply.render("PreToolUse"), Some((2, Some(reason.clone()))));
        assert_eq!(observed.lock().as_deref(), Some("Reviewer"));
    }

    /// The handler that actually ships, driven through the real client and socket.
    ///
    /// This test did not exist, and its absence cost a release. `ArbiterHandler` is
    /// the only handler Tervin ever constructs, and it was the only one with no
    /// coverage: every other gate test used a trivial handler that returned a
    /// decision directly. So `Handle::block_on` inside `decide`, called from a task
    /// on a runtime worker, panicked in the real app and never in a test. The socket
    /// closed with no reply, the hook client waited out its full timeout, and the
    /// gate failed open on *every* tool call while the suite stayed green.
    ///
    /// Exit code 1 is the specific symptom: that is the client reporting it got no
    /// answer. Asserting on 2 and 0 rather than merely "not a deny" is what makes
    /// this catch a timeout rather than a wrong decision.
    #[tokio::test]
    async fn the_arbiter_backed_handler_answers_over_the_real_socket() {
        let dir = tempfile::tempdir().unwrap();
        let thread_id = ThreadId::new();
        let gate = start_gate(
            dir.path(),
            &thread_id,
            Path::new("/Apps/Tervin"),
            arbiter_gate_handler(&thread_id),
            false,
            GATE_ONLY,
        )
        .await
        .expect("the gate should start");
        let socket = gate.socket_path().to_path_buf();

        let deny = r#"{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"rm -rf /"},"cwd":"/tmp"}"#;
        let (code, _out, err) = run_client_capturing(&socket, deny).await;
        assert_ne!(
            code, 1,
            "exit 1 means the client never got an answer: {err}"
        );
        assert_eq!(
            code, 2,
            "a refusal must exit 2 or the tool still runs: {err}"
        );

        let allow = r#"{"hook_event_name":"PreToolUse","tool_name":"Read","tool_input":{"file_path":"/p/a.rs"},"cwd":"/tmp"}"#;
        let (code, out, err) = run_client_capturing(&socket, allow).await;
        assert_ne!(code, 1, "exit 1 means no answer: {err}");
        assert_eq!(code, 0, "a permitted action defers, which exits 0: {err}");

        // Nothing on stdout, and this is the assertion the gate most needs.
        //
        // The runtime accepts `allow`, `deny` and `ask`. Handed anything else — such
        // as Tervin's own word for "no objection" — it ends the turn immediately and
        // reports success, so the agent stops at its first tool call having done
        // nothing. Every Thread died that way while the exit code, the stderr and
        // the audit trail all said the gate was working correctly, which is exactly
        // why stdout is captured here at all.
        assert!(
            out.trim().is_empty(),
            "the gate must say nothing when it does not object, got: {out:?}"
        );

        // The denial is recorded, because a refusal that is not inspectable
        // afterwards is not an audit trail.
        assert_eq!(gate.denials().len(), 1, "the deny should be recorded once");
    }

    /// Holds every call for a person and nobody answers, recording the hold it was given.
    struct NobodyAnswers {
        waited: parking_lot::Mutex<Vec<Option<std::time::Duration>>>,
        /// Whether the request is still waiting, as the arbiter says in its reason.
        reason: &'static str,
    }

    #[async_trait::async_trait]
    impl PermissionArbiter for NobodyAnswers {
        async fn decide(&self, request: ArbiterRequest<'_>) -> ArbiterDecision {
            self.waited.lock().push(request.wait);
            ArbiterDecision::Unanswered {
                reason: self.reason.into(),
            }
        }
    }

    /// The shipping handler, held for a person who never answers, over the real socket
    /// and the real client.
    ///
    /// An expired hold is a refusal the agent can read and never a pass: the agent is
    /// told nobody answered and that the request is still waiting, and it hears that from
    /// Tervin before the runtime's own timeout speaks.
    #[tokio::test]
    async fn a_hold_that_expires_is_a_denial_the_agent_can_read() {
        let dir = tempfile::tempdir().unwrap();
        let thread_id = ThreadId::new();
        let arbiter = Arc::new(NobodyAnswers {
            waited: parking_lot::Mutex::new(Vec::new()),
            reason: "this needs a person, and the request is still waiting in Tervin.",
        });
        let handler = Arc::new(
            ArbiterHandler::new(arbiter.clone(), thread_id.clone()).holding(hold_budget(true)),
        );
        let gate = start_gate(
            dir.path(),
            &thread_id,
            Path::new("/Apps/Tervin"),
            handler,
            true,
            GATE_ONLY,
        )
        .await
        .unwrap();

        let payload = r#"{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"git push --force"},"cwd":"/tmp"}"#;
        let (code, out, err) = run_client_capturing(gate.socket_path(), payload).await;

        assert_eq!(code, 2, "an expired hold must block the call: {err}");
        assert!(
            err.contains("not answered in time") && err.contains("still waiting"),
            "the agent must be told nobody answered and that the request waits: {err}"
        );
        assert!(out.trim().is_empty(), "nothing but the refusal: {out:?}");
        // The arbiter was asked to hold for the runtime's own hold, which is what puts
        // the reason in front of the agent before the runtime's timeout does.
        assert_eq!(*arbiter.waited.lock(), vec![Some(hold_budget(true))]);
        assert_eq!(gate.denials(), vec!["git push --force"]);
    }

    #[tokio::test]
    async fn a_hold_answered_too_late_does_not_send_the_agent_back_to_answer_it() {
        // #501: the arbiter says the request is gone, and the hook adds nothing that says
        // otherwise.
        let dir = tempfile::tempdir().unwrap();
        let thread_id = ThreadId::new();
        let arbiter = Arc::new(NobodyAnswers {
            waited: parking_lot::Mutex::new(Vec::new()),
            reason: "an answer came too late, and the request is no longer waiting in Tervin.",
        });
        let handler =
            Arc::new(ArbiterHandler::new(arbiter, thread_id.clone()).holding(hold_budget(true)));
        let gate = start_gate(
            dir.path(),
            &thread_id,
            Path::new("/Apps/Tervin"),
            handler,
            true,
            GATE_ONLY,
        )
        .await
        .unwrap();

        let payload = r#"{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"git push --force"},"cwd":"/tmp"}"#;
        let (code, _, err) = run_client_capturing(gate.socket_path(), payload).await;

        assert_eq!(code, 2, "{err}");
        assert!(err.contains("no longer waiting"), "{err}");
        assert!(!err.contains("still waiting"), "{err}");
    }

    /// Hook stdin recorded from Claude Code 2.1.325, read the way the gate reads it.
    ///
    /// Four were recorded without a model turn (research R13) and five with one (T001b,
    /// research "Recorded live facts"). `cwd` is the field this matters for: the gate hands
    /// it to the arbiter as the directory a command runs in, and a payload whose `cwd`
    /// parsed as "" would be classified against the wrong place without any error.
    #[test]
    fn every_hook_payload_recorded_from_claude_code_reads_its_event_session_and_directory() {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/claude-hooks");
        let mut read = Vec::new();
        for entry in std::fs::read_dir(&dir).expect("the recorded payloads") {
            let path = entry.unwrap().path();
            let event = path.file_stem().unwrap().to_string_lossy().to_string();
            let text = std::fs::read_to_string(&path).unwrap();
            let request: HookRequest = serde_json::from_str(&text)
                .unwrap_or_else(|e| panic!("{event} did not parse: {e}"));
            assert_eq!(request.hook_event_name, event, "{}", path.display());
            assert!(!request.session_id.is_empty(), "{event}: no session id");
            assert!(
                request.cwd.starts_with("<probe>/"),
                "{event}: the directory was not read: {:?}",
                request.cwd
            );
            read.push(event);
        }
        read.sort();
        assert_eq!(
            read,
            [
                "PermissionRequest",
                "PreToolUse",
                "SessionEnd",
                "SessionStart",
                "Stop",
                "SubagentStart",
                "SubagentStop",
                "UserPromptSubmit",
                "WorktreeCreate"
            ],
            "a recording was added or lost without this list saying so"
        );
    }

    /// Several calls at once, because an agent does not wait its turn.
    ///
    /// `serve_one` spawns a task per connection specifically so a slow decision does
    /// not delay the next, and nothing asserted that. It also fails if the handler
    /// blocks a runtime worker, since enough concurrent blocks starve the pool.
    #[tokio::test]
    async fn concurrent_hook_calls_are_all_answered() {
        let dir = tempfile::tempdir().unwrap();
        let thread_id = ThreadId::new();
        let gate = start_gate(
            dir.path(),
            &thread_id,
            Path::new("/Apps/Tervin"),
            arbiter_gate_handler(&thread_id),
            false,
            GATE_ONLY,
        )
        .await
        .unwrap();
        let socket = gate.socket_path().to_path_buf();

        let mut tasks = Vec::new();
        for i in 0..6 {
            let socket = socket.clone();
            let tool = if i % 2 == 0 { "Bash" } else { "Read" };
            let payload = format!(
                r#"{{"hook_event_name":"PreToolUse","tool_name":"{tool}","tool_input":{{"n":{i}}},"cwd":"/tmp"}}"#
            );
            tasks.push(tokio::spawn(async move {
                run_client_capturing(&socket, &payload).await
            }));
        }

        let mut codes = Vec::new();
        for task in tasks {
            let (code, out, err) = task.await.unwrap();
            assert_ne!(code, 1, "a concurrent call went unanswered: {err}");
            assert!(
                out.trim().is_empty(),
                "no call may print a decision the runtime would choke on: {out:?}"
            );
            codes.push(code);
        }
        codes.sort_unstable();
        assert_eq!(codes, vec![0, 0, 0, 2, 2, 2]);
    }

    /// One recorded hook stdin, as Claude Code 2.1.325 sent it (research R13, R14).
    fn recorded(event: &str) -> Value {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/claude-hooks")
            .join(format!("{event}.json"));
        serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap()
    }

    /// A recorded stdin with one change, said at the call.
    fn recorded_with(event: &str, change: impl FnOnce(&mut Value)) -> Value {
        let mut value = recorded(event);
        change(&mut value);
        value
    }

    /// `TaskCompleted`'s stdin was not recorded: no session offered a tool that completes
    /// a task (research R14). The server reads nothing from it but its name, so the
    /// recorded `Stop` stdin carries that name and the schema's two required fields.
    /// Hand-made in that one respect, and said so.
    fn task_completed() -> Value {
        recorded_with("Stop", |v| {
            v["hook_event_name"] = json!("TaskCompleted");
            v["task_id"] = json!("1");
            v["task_subject"] = json!("probe task");
        })
    }

    /// The real client against a server that answers one call with `reply`, verbatim.
    ///
    /// The scripted half is the server, never the client: what is under test is what the
    /// client lets through to the host whatever arrives, so the server has to be able to
    /// send what Tervin's own never would.
    async fn client_against(stdin: &Value, reply: &str) -> (i32, String, String) {
        let dir = tempfile::tempdir().unwrap();
        let socket = dir.path().join("s.sock");
        let listener = tokio::net::UnixListener::bind(&socket).unwrap();
        let reply = format!("{reply}\n");
        let server = tokio::spawn(async move {
            if let Ok((mut stream, _)) = listener.accept().await {
                let mut line = Vec::new();
                let _ = BufReader::new(&mut stream)
                    .read_until(b'\n', &mut line)
                    .await;
                let _ = stream.write_all(reply.as_bytes()).await;
            }
        });
        let out = run_client_capturing(&socket, &stdin.to_string()).await;
        server.abort();
        out
    }

    /// Stdin naming `event`, recorded where Claude Code sent one.
    fn stdin_for(event: &str) -> Value {
        match event {
            "TaskCompleted" => task_completed(),
            "SessionEnd" => recorded_with("SessionStart", |v| v["hook_event_name"] = json!(event)),
            "" => recorded_with("Stop", |v| v["hook_event_name"] = json!("")),
            "SessionStart" | "PreToolUse" | "PermissionRequest" | "SubagentStart"
            | "SubagentStop" | "Stop" => recorded(event),
            other => panic!("no stdin for {other}"),
        }
    }

    const NO_OBJECTION: &str = r#"{"reply":{"kind":"no_objection"},"exit_code":0,"decision":null}"#;
    const DENY: &str = r#"{"reply":{"kind":"deny","reason":"Denied by Tervin Rules: R"},"exit_code":2,"decision":null}"#;
    const PROTOCOL_ERROR: &str =
        r#"{"reply":{"kind":"protocol_error","reason":"P"},"exit_code":1,"decision":null}"#;

    #[tokio::test]
    async fn the_client_renders_only_what_its_event_admits() {
        // Every pair `contracts/hook-replies.md` admits, written here from the contract
        // rather than read from the client's own table, so the two are checked against
        // each other. Stdout is empty for each: no reply on any event writes there.
        let mut cases: Vec<(&str, &str, i32, &str)> = vec![
            ("PreToolUse", NO_OBJECTION, 0, ""),
            ("PreToolUse", DENY, 2, "Denied by Tervin Rules: R"),
            (
                "PreToolUse",
                PROTOCOL_ERROR,
                2,
                "Tervin hook: protocol error: P",
            ),
            ("SessionStart", NO_OBJECTION, 0, ""),
            // Exit 2 refuses the completion and hands the reason back to the agent.
            ("TaskCompleted", DENY, 2, "Denied by Tervin Rules: R"),
        ];
        for event in &REGISTERED_EVENTS[1..] {
            cases.push((event, NO_OBJECTION, 0, ""));
            cases.push((event, PROTOCOL_ERROR, 1, "Tervin hook: protocol error: P"));
        }
        for (event, reply, code, stderr) in cases {
            let (got, out, err) = client_against(&stdin_for(event), reply).await;
            assert_eq!(got, code, "{event} {reply}: {err}");
            assert_eq!(out, "", "{event} {reply} wrote to stdout");
            assert_eq!(err.trim(), stderr, "{event} {reply}");
        }
    }

    #[tokio::test]
    async fn a_reply_its_event_does_not_admit_prints_nothing_and_exits_per_event() {
        // Never 2 off `PreToolUse`: on `Stop` and `SubagentStop` it would keep the model
        // working, and on `TaskCompleted` it would refuse a completion.
        let mut cases: Vec<(&str, &str)> = vec![
            ("SessionEnd", PROTOCOL_ERROR),
            ("SessionEnd", DENY),
            ("", NO_OBJECTION),
            ("", PROTOCOL_ERROR),
        ];
        for event in &REGISTERED_EVENTS[1..] {
            if *event != "TaskCompleted" {
                cases.push((event, DENY));
            }
        }
        for (event, reply) in cases {
            let (code, out, err) = client_against(&stdin_for(event), reply).await;
            assert_eq!(code, 1, "{event:?} {reply}: {err}");
            assert_eq!(out, "", "{event:?} {reply} wrote to stdout");
            assert!(
                err.starts_with("Tervin hook: protocol violation:"),
                "{event:?} {reply}: {err}"
            );
        }
    }

    #[tokio::test]
    async fn an_unknown_reply_kind_is_a_protocol_violation() {
        for (event, reply, code) in [
            (
                "PreToolUse",
                r#"{"reply":{"kind":"allow"},"exit_code":0}"#,
                2,
            ),
            (
                "PreToolUse",
                r#"{"reply":{"kind":"defer"},"exit_code":0}"#,
                2,
            ),
            (
                "PreToolUse",
                r#"{"reply":{"kind":"deny","reason":5},"exit_code":2}"#,
                2,
            ),
            (
                "PreToolUse",
                r#"{"reply":{"kind":"deny"},"exit_code":2}"#,
                2,
            ),
            ("PreToolUse", r#"{"reply":"no_objection","exit_code":0}"#, 2),
            ("Stop", r#"{"reply":{"kind":"allow"},"exit_code":0}"#, 1),
            (
                "PermissionRequest",
                r#"{"reply":{"kind":"approve"},"exit_code":0}"#,
                1,
            ),
        ] {
            let (got, out, err) = client_against(&stdin_for(event), reply).await;
            assert_eq!(got, code, "{event} {reply}: {err}");
            assert_eq!(out, "", "{event} {reply} wrote to stdout");
            assert!(err.starts_with("Tervin hook: protocol violation:"), "{err}");
        }
    }

    #[tokio::test]
    async fn an_older_servers_reply_is_read_as_before_and_only_for_pre_tool_use() {
        // A running app meeting a client rebuilt under it. Its `defer` was its own word for
        // no objection, so exit 0 is silence whatever `decision` holds.
        let old_defer = r#"{"decision":{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"defer","permissionDecisionReason":"no objection"}},"exit_code":0}"#;
        let old_deny = r#"{"decision":{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"Denied by Tervin Rules: old"}},"exit_code":2}"#;
        for (event, reply, code, stderr) in [
            ("PreToolUse", old_defer, 0, ""),
            ("PreToolUse", old_deny, 2, "Denied by Tervin Rules: old"),
            (
                "PreToolUse",
                r#"{"exit_code":2}"#,
                2,
                "Denied by Tervin Rules.",
            ),
        ] {
            let (got, out, err) = client_against(&stdin_for(event), reply).await;
            assert_eq!(got, code, "{reply}: {err}");
            assert_eq!(out, "");
            assert_eq!(err.trim(), stderr);
        }
        for (event, reply, code) in [
            ("PreToolUse", r#"{"decision":null,"exit_code":1}"#, 2),
            ("Stop", old_defer, 1),
            ("SubagentStop", old_deny, 1),
        ] {
            let (got, out, err) = client_against(&stdin_for(event), reply).await;
            assert_eq!(got, code, "{event} {reply}: {err}");
            assert_eq!(out, "");
            assert!(err.starts_with("Tervin hook: protocol violation:"), "{err}");
        }
    }

    #[tokio::test]
    async fn tervin_never_returns_allow_so_it_can_only_tighten() {
        // `allow` skips the runtime's own permission checks, and a gate that quietly
        // disables another gate is not a safety feature. The client writes nothing on
        // stdout on any event, so the walk is over what it prints, which is the only thing
        // that reaches the host: every event, every reply it admits, every older server's
        // reply it reads, and the ones a broken server could send beside them, including a
        // `"allow"` a decoded check would read as `allow`.
        let replies = [
            NO_OBJECTION,
            DENY,
            PROTOCOL_ERROR,
            r#"{"reply":{"kind":"allow"},"exit_code":0}"#,
            r#"{"reply":{"kind":"no_objection"},"exit_code":0,"stdout":"{\"decision\":\"allow\"}"}"#,
            r#"{"reply":{"kind":"no_objection","decision":{"behavior":"allow"}},"exit_code":0}"#,
            r#"{"decision":{"hookSpecificOutput":{"permissionDecision":"allow"}},"exit_code":0}"#,
            r#"{"decision":{"hookSpecificOutput":{"permissionDecision":"allow"}},"exit_code":2}"#,
            r#"{"decision":{"hookSpecificOutput":{"permissionDecision":"defer"}},"exit_code":0}"#,
        ];
        let mut events: Vec<&str> = REGISTERED_EVENTS.to_vec();
        events.extend(["SessionStart", ""]);
        for event in events {
            for reply in replies {
                let (_, out, _) = client_against(&stdin_for(event), reply).await;
                assert_eq!(out, "", "{event:?} {reply} reached the host's stdout");
            }
        }
    }

    #[tokio::test]
    async fn input_that_is_not_json_never_reaches_tervin_and_fails_the_hook() {
        // Nothing is known about it, not even its event, so the client asks nothing and
        // exits 1: a block where `onFailure` is honoured, non-blocking everywhere else.
        let dir = tempfile::tempdir().unwrap();
        let socket = dir.path().join("never.sock");
        let listener = tokio::net::UnixListener::bind(&socket).unwrap();
        let (code, out, err) = run_client_capturing(&socket, "this is not json").await;
        assert_eq!(code, 1, "{err}");
        assert_eq!(out, "");
        assert!(err.starts_with(HOOK_STDERR_PREFIX), "{err}");
        let connected =
            tokio::time::timeout(std::time::Duration::from_millis(200), listener.accept()).await;
        assert!(
            connected.is_err(),
            "the client asked Tervin about input it could not read"
        );
    }

    /// Refuses every tool call and counts how often it was asked.
    #[derive(Default)]
    struct RefusesEverything {
        asked: std::sync::atomic::AtomicUsize,
    }

    #[async_trait::async_trait]
    impl PermissionArbiter for RefusesEverything {
        async fn decide(&self, _: ArbiterRequest<'_>) -> ArbiterDecision {
            self.asked.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            ArbiterDecision::Deny {
                reason: "refuses everything.".into(),
                role: None,
            }
        }
    }

    impl RefusesEverything {
        fn asked(&self) -> usize {
            self.asked.load(std::sync::atomic::Ordering::SeqCst)
        }
    }

    /// The shipping handler over an arbiter that refuses everything, registered on every
    /// event, with every observed input kept.
    async fn refusing_gate() -> (
        tempfile::TempDir,
        HookGate,
        Arc<RefusesEverything>,
        Arc<parking_lot::Mutex<Vec<Value>>>,
    ) {
        let dir = tempfile::tempdir().unwrap();
        let thread_id = ThreadId::new();
        let arbiter = Arc::new(RefusesEverything::default());
        let observed = Arc::new(parking_lot::Mutex::new(Vec::new()));
        let kept = observed.clone();
        let handler = Arc::new(
            ArbiterHandler::new(arbiter.clone(), thread_id.clone())
                .observing_events(Box::new(move |payload| kept.lock().push(payload.clone()))),
        );
        let gate = start_gate(
            dir.path(),
            &thread_id,
            Path::new("/Apps/Tervin"),
            handler,
            true,
            REGISTERED_EVENTS,
        )
        .await
        .unwrap();
        (dir, gate, arbiter, observed)
    }

    fn fired(gate: &HookGate) -> Vec<String> {
        gate.hook_events()
            .into_iter()
            .filter(|e| e.fired)
            .map(|e| e.event)
            .collect()
    }

    #[tokio::test]
    async fn a_permission_request_is_observed_and_never_answered() {
        // Whatever the rules say: this arbiter refuses everything and is never asked, so
        // no hold, rule, audit row or permission event can follow, and `can_use_tool`
        // stays the one Tervin route that answers the question (review-gate D3).
        let (_dir, gate, arbiter, observed) = refusing_gate().await;
        let (code, out, err) = run_client_capturing(
            gate.socket_path(),
            &recorded("PermissionRequest").to_string(),
        )
        .await;
        assert_eq!((code, out.as_str(), err.as_str()), (0, "", ""));
        assert_eq!(arbiter.asked(), 0, "the arbiter was asked");
        assert_eq!(fired(&gate), ["PermissionRequest"]);
        assert!(gate.denials().is_empty());
        assert!(
            observed.lock().is_empty(),
            "nothing is restated from this route"
        );
    }

    #[tokio::test]
    async fn a_stop_always_exits_zero_and_never_reaches_the_arbiter() {
        // Exit 2 on `Stop` would keep the model working, and on `SubagentStop` keep the
        // subagent running (research R13); a stop is observed, never answered.
        let (_dir, gate, arbiter, observed) = refusing_gate().await;
        for event in ["SubagentStart", "SubagentStop", "Stop"] {
            let payload = recorded(event);
            let (code, out, err) =
                run_client_capturing(gate.socket_path(), &payload.to_string()).await;
            assert_eq!((code, out.as_str(), err.as_str()), (0, "", ""), "{event}");
        }
        assert_eq!(arbiter.asked(), 0);
        let seen: Vec<Value> = observed.lock().clone();
        assert_eq!(
            seen,
            [
                recorded("SubagentStart"),
                recorded("SubagentStop"),
                recorded("Stop")
            ],
            "each is handed on whole, to become the subagent record"
        );
    }

    #[tokio::test]
    async fn a_task_completed_off_the_board_is_never_refused() {
        // With nothing that answers for a Task's checks there is nothing to refuse with,
        // and a refusal invented from nothing would stop work for no reason.
        let (_dir, gate, arbiter, _) = refusing_gate().await;
        let (code, out, err) =
            run_client_capturing(gate.socket_path(), &task_completed().to_string()).await;
        assert_eq!((code, out.as_str(), err.as_str()), (0, "", ""));
        assert_eq!(arbiter.asked(), 0);
        assert_eq!(fired(&gate), ["TaskCompleted"]);
    }

    /// Answers a completion as it was built to, and keeps what it was asked.
    struct Checks {
        answer: Result<Option<String>, String>,
        asked: parking_lot::Mutex<Vec<(ThreadId, String)>>,
    }

    #[async_trait::async_trait]
    impl crate::runtime::HostHooks for Checks {
        async fn task_completed(
            &self,
            thread: &ThreadId,
            subject: &str,
        ) -> Result<Option<String>, String> {
            self.asked
                .lock()
                .push((thread.clone(), subject.to_string()));
            self.answer.clone()
        }
    }

    /// The shipping handler with `checks` answering for the Task, and every decision kept.
    async fn checked_gate(
        answer: Result<Option<String>, String>,
    ) -> (
        tempfile::TempDir,
        HookGate,
        ThreadId,
        Arc<Checks>,
        Arc<parking_lot::Mutex<Vec<HookDecision>>>,
    ) {
        let dir = tempfile::tempdir().unwrap();
        let thread_id = ThreadId::new();
        let checks = Arc::new(Checks {
            answer,
            asked: Default::default(),
        });
        let decisions = Arc::new(parking_lot::Mutex::new(Vec::new()));
        let kept = decisions.clone();
        let handler = Arc::new(
            ArbiterHandler::new(Arc::new(RefusesEverything::default()), thread_id.clone())
                .answering_for_tasks(checks.clone())
                .observed_by(Box::new(move |_, decision, role| {
                    assert!(role.is_none());
                    kept.lock().push(decision.clone())
                })),
        );
        let gate = start_gate(
            dir.path(),
            &thread_id,
            Path::new("/Apps/Tervin"),
            handler,
            true,
            REGISTERED_EVENTS,
        )
        .await
        .unwrap();
        (dir, gate, thread_id, checks, decisions)
    }

    #[tokio::test]
    async fn a_completion_whose_check_has_not_passed_is_refused_with_the_reason() {
        let reason = "This Task's check \"tests\" has not passed.";
        let (_dir, gate, thread_id, checks, decisions) =
            checked_gate(Ok(Some(reason.to_string()))).await;
        let (code, out, err) =
            run_client_capturing(gate.socket_path(), &task_completed().to_string()).await;
        assert_eq!((code, out.as_str(), err.trim()), (2, "", reason));
        assert_eq!(
            *checks.asked.lock(),
            [(thread_id, "probe task".to_string())]
        );
        assert_eq!(
            *decisions.lock(),
            [HookDecision::Deny {
                reason: reason.to_string()
            }],
            "the refusal reaches the timeline"
        );
        assert_eq!(fired(&gate), ["TaskCompleted"]);
        assert_eq!(gate.denials(), ["complete: probe task"]);
    }

    #[tokio::test]
    async fn a_completion_whose_checks_passed_is_let_through_in_silence() {
        let (_dir, gate, _, _, decisions) = checked_gate(Ok(None)).await;
        let (code, out, err) =
            run_client_capturing(gate.socket_path(), &task_completed().to_string()).await;
        assert_eq!((code, out.as_str(), err.as_str()), (0, "", ""));
        assert_eq!(*decisions.lock(), [HookDecision::NoObjection]);
        assert!(gate.denials().is_empty());
    }

    #[tokio::test]
    async fn a_completion_tervin_could_not_check_is_said_and_not_refused() {
        // The runtime ignores `onFailure` here, so this gate does not fail closed: the
        // person is told the completion went unchecked, and the agent is not stopped.
        let (_dir, gate, _, _, _) = checked_gate(Err("the board could not be read".into())).await;
        let (code, out, err) =
            run_client_capturing(gate.socket_path(), &task_completed().to_string()).await;
        assert_eq!((code, out.as_str()), (1, ""));
        assert_eq!(
            err.trim(),
            "Tervin hook: protocol error: the board could not be read"
        );
        assert!(gate.denials().is_empty());
    }

    #[tokio::test]
    async fn every_event_that_called_in_is_marked_fired_and_no_other() {
        let (_dir, gate, _, _) = refusing_gate().await;
        let socket = gate.socket_path().to_path_buf();
        // None of these may enter the set: an empty name, a name Tervin did not register,
        // and a registered tool event whose payload failed validation.
        for payload in [
            stdin_for(""),
            recorded_with("SessionStart", |v| {
                v["hook_event_name"] = json!("SessionEnd")
            }),
            recorded_with("PreToolUse", |v| v["tool_name"] = json!("")),
            recorded_with("PermissionRequest", |v| v["tool_input"] = json!("ls")),
        ] {
            run_client_capturing(&socket, &payload.to_string()).await;
        }
        assert!(fired(&gate).is_empty(), "{:?}", fired(&gate));
        assert!(
            !gate.confirmed(),
            "an invalid PreToolUse is not proof of the gate"
        );

        // Only the start shows that the settings file was read at the start (#1070).
        for (event, read) in [
            ("SubagentStop", false),
            ("PreToolUse", false),
            ("SessionStart", true),
        ] {
            run_client_capturing(&socket, &recorded(event).to_string()).await;
            assert_eq!(gate.was_read(), read, "after {event}");
        }
        let events = gate.hook_events();
        assert_eq!(
            events
                .iter()
                .map(|e| (e.event.as_str(), e.fired))
                .collect::<Vec<_>>(),
            [
                ("PreToolUse", true),
                ("SessionStart", true),
                ("PermissionRequest", false),
                ("SubagentStart", false),
                ("SubagentStop", true),
                ("Stop", false),
                ("TaskCompleted", false),
            ]
        );
        assert!(gate.confirmed());
    }

    #[tokio::test]
    async fn an_empty_event_name_never_reaches_the_arbiter() {
        // Round 1 removed the fallback that read a nameless payload as a tool call.
        let (_dir, gate, arbiter, observed) = refusing_gate().await;
        let payload = recorded_with("PreToolUse", |v| v["hook_event_name"] = json!(""));
        let (code, out, err) = run_client_capturing(gate.socket_path(), &payload.to_string()).await;
        assert_eq!(code, 1, "{err}");
        assert_eq!(out, "");
        assert!(err.starts_with(HOOK_STDERR_PREFIX), "{err}");
        assert_eq!(arbiter.asked(), 0);
        assert_eq!(
            *observed.lock(),
            [payload],
            "kept whole, to be shown unclassified"
        );
    }

    #[tokio::test]
    async fn a_tool_event_without_a_tool_name_is_a_protocol_error_not_a_decision() {
        let (_dir, gate, arbiter, _) = refusing_gate().await;
        let socket = gate.socket_path().to_path_buf();
        // A refusal on every runtime, including one where exit 1 lets the call run.
        let (code, out, err) = run_client_capturing(
            &socket,
            &recorded_with("PreToolUse", |v| {
                v.as_object_mut().unwrap().remove("tool_name");
            })
            .to_string(),
        )
        .await;
        assert_eq!(code, 2, "{err}");
        assert_eq!(out, "");
        assert!(err.starts_with("Tervin hook: protocol error:"), "{err}");
        // The call goes on to `can_use_tool`, which still holds it.
        let (code, out, err) = run_client_capturing(
            &socket,
            &recorded_with("PermissionRequest", |v| v["tool_input"] = json!("ls")).to_string(),
        )
        .await;
        assert_eq!(code, 1, "{err}");
        assert_eq!(out, "");
        assert!(err.starts_with("Tervin hook: protocol error:"), "{err}");
        assert_eq!(arbiter.asked(), 0, "a malformed call is not a decision");
        assert!(gate.denials().is_empty(), "nor a refusal by the rules");
    }

    #[tokio::test]
    async fn an_oversized_stop_does_not_keep_the_model_working() {
        let (_dir, gate, _, _) = refusing_gate().await;
        let big = "x".repeat(MAX_PAYLOAD_BYTES + 1);
        let payload = recorded_with("Stop", |v| v["last_assistant_message"] = json!(big));
        let (code, out, err) = run_client_capturing(gate.socket_path(), &payload.to_string()).await;
        assert_eq!(code, 1, "exit 2 on Stop keeps the model working: {err}");
        assert_eq!(out, "");
    }

    #[tokio::test]
    async fn an_unregistered_event_is_silent_and_kept_unclassified() {
        let (_dir, gate, arbiter, observed) = refusing_gate().await;
        let payload = recorded_with("SessionStart", |v| {
            v["hook_event_name"] = json!("SessionEnd")
        });
        let (code, out, err) = run_client_capturing(gate.socket_path(), &payload.to_string()).await;
        assert_eq!((code, out.as_str(), err.as_str()), (0, "", ""));
        assert_eq!(arbiter.asked(), 0);
        assert_eq!(*observed.lock(), [payload]);
    }

    #[tokio::test]
    async fn a_new_servers_reply_still_reads_to_an_older_client() {
        // A client built before the typed reply reads `exit_code` and `decision` alone,
        // and treats 2 as a refusal. So 2 only on a payload read as `PreToolUse`, and an
        // older client meeting a new event never prolongs a `Stop`.
        let (_dir, gate, _, _) = refusing_gate().await;
        async fn raw(socket: &Path, line: &str) -> Value {
            let mut stream = tokio::net::UnixStream::connect(socket).await.unwrap();
            stream
                .write_all(format!("{line}\n").as_bytes())
                .await
                .unwrap();
            let mut reply = Vec::new();
            BufReader::new(&mut stream)
                .read_until(b'\n', &mut reply)
                .await
                .unwrap();
            serde_json::from_slice(&reply).unwrap()
        }
        let socket = gate.socket_path();
        let deny = raw(socket, &recorded("PreToolUse").to_string()).await;
        assert_eq!(deny["reply"]["kind"], "deny");
        assert_eq!(deny["exit_code"], 2);
        assert!(
            deny["decision"]["hookSpecificOutput"]["permissionDecisionReason"]
                .as_str()
                .is_some_and(|r| r.contains("refuses everything"))
        );
        for (line, code, kind) in [
            (recorded("Stop").to_string(), 0, "no_objection"),
            (
                recorded_with("PreToolUse", |v| v["tool_name"] = json!("")).to_string(),
                2,
                "protocol_error",
            ),
            (
                recorded_with("PermissionRequest", |v| v["tool_name"] = json!("")).to_string(),
                1,
                "protocol_error",
            ),
            ("this is not json".to_string(), 1, "protocol_error"),
        ] {
            let reply = raw(socket, &line).await;
            assert_eq!(reply["exit_code"], code, "{line}: {reply}");
            assert_eq!(reply["reply"]["kind"], kind, "{line}: {reply}");
            assert!(!reply.to_string().contains("allow"), "{reply}");
        }
    }

    #[test]
    fn the_settings_register_every_event_this_spec_names_and_no_other() {
        for version in ["2.1.325 (Claude Code)", "2.2.0", "v2.1.330"] {
            assert_eq!(
                registered_events(Some(version)),
                REGISTERED_EVENTS,
                "{version}"
            );
        }
        let settings = hook_settings(
            Path::new("/Apps/Tervin"),
            Path::new("/run/h.sock"),
            true,
            registered_events(Some("2.1.325")),
        );
        let keys: Vec<&String> = settings.as_object().unwrap().keys().collect();
        assert_eq!(keys, vec!["hooks"], "settings must contain only hooks");
        let hooks = settings["hooks"].as_object().unwrap();
        let mut registered: Vec<&str> = hooks.keys().map(String::as_str).collect();
        registered.sort_unstable();
        let mut expected = REGISTERED_EVENTS.to_vec();
        expected.sort_unstable();
        assert_eq!(registered, expected);
        for (event, entries) in hooks {
            let entries = entries.as_array().unwrap();
            assert_eq!(entries.len(), 1, "{event}");
            let entry = &entries[0];
            let tool_event = matches!(event.as_str(), "PreToolUse" | "PermissionRequest");
            assert_eq!(
                entry.get("matcher") == Some(&json!("*")),
                tool_event,
                "{event}"
            );
            assert_eq!(entry.get("matcher").is_some(), tool_event, "{event}");
            let handlers = entry["hooks"].as_array().unwrap();
            assert_eq!(handlers.len(), 1, "{event}");
            let handler = &handlers[0];
            assert_eq!(handler["command"], json!("/Apps/Tervin"), "{event}");
            assert_eq!(
                handler["args"],
                json!(["--tervin-hook", "/run/h.sock"]),
                "{event}"
            );
            assert_eq!(handler["timeout"], json!(HELD_HOOK_TIMEOUT_SECS), "{event}");
            // Fail-closed is `PreToolUse`'s alone: ignored on three of the others, a
            // stderr line on `SubagentStart`, and the follow-up spec's on `PermissionRequest`.
            assert_eq!(
                handler.get("onFailure").is_some(),
                event == "PreToolUse",
                "{event}: {handler}"
            );
        }
    }

    #[test]
    fn a_version_below_full_registration_gets_the_gate_and_the_sign_it_was_read() {
        for version in [
            Some("2.1.324"),
            Some("2.1.300"),
            Some("2.1.294"),
            Some("not a version"),
            None,
        ] {
            assert_eq!(registered_events(version), GATE_ONLY, "{version:?}");
        }
        // Byte for byte the reviewed shape for each version.
        for (version, fails) in [("2.1.300", true), ("2.1.294", false)] {
            assert_eq!(fails_closed(version), fails);
            let mut handler = json!({
                "type": "command",
                "command": "/Apps/Tervin",
                "args": ["--tervin-hook", "/run/h.sock"],
                "timeout": hook_timeout_secs(fails),
                "statusMessage": "Checking Tervin Rules",
            });
            let start = handler.clone();
            if fails {
                handler["onFailure"] = json!("block");
            }
            assert_eq!(
                hook_settings(
                    Path::new("/Apps/Tervin"),
                    Path::new("/run/h.sock"),
                    fails,
                    registered_events(Some(version)),
                ),
                json!({"hooks": {
                    "PreToolUse": [{"matcher": "*", "hooks": [handler]}],
                    "SessionStart": [{"hooks": [start]}],
                }}),
                "{version}"
            );
        }
    }

    /// Never answers, and says when its question was dropped.
    struct Dropped(parking_lot::Mutex<Option<tokio::sync::oneshot::Sender<()>>>);
    #[async_trait::async_trait]
    impl HookHandler for Dropped {
        async fn decide(&self, _: &HookRequest) -> HookDecision {
            struct Told(Option<tokio::sync::oneshot::Sender<()>>);
            impl Drop for Told {
                fn drop(&mut self) {
                    if let Some(tx) = self.0.take() {
                        let _ = tx.send(());
                    }
                }
            }
            let _told = Told(self.0.lock().take());
            std::future::pending().await
        }
    }

    /// The hook's process went away while its question was held: the question is dropped,
    /// which is what tells a later approval it was not heard (#610).
    #[tokio::test]
    async fn a_question_whose_hook_hung_up_is_dropped() {
        let dir = tempfile::tempdir().unwrap();
        let (tx, dropped) = tokio::sync::oneshot::channel();
        let gate = start_gate(
            dir.path(),
            &ThreadId::new(),
            Path::new("/Apps/Tervin"),
            Arc::new(Dropped(parking_lot::Mutex::new(Some(tx)))),
            true,
            GATE_ONLY,
        )
        .await
        .unwrap();
        let mut stream = tokio::net::UnixStream::connect(gate.socket_path())
            .await
            .unwrap();
        let line = json!({
            "hook_event_name": "PreToolUse",
            "tool_name": "Bash",
            "tool_input": {"command": "ls"},
            "cwd": "/tmp",
        });
        stream
            .write_all(format!("{line}\n").as_bytes())
            .await
            .unwrap();
        tokio::time::sleep(std::time::Duration::from_millis(200)).await;
        drop(stream);
        tokio::time::timeout(std::time::Duration::from_secs(5), dropped)
            .await
            .expect("the question outlived the hook that asked it")
            .unwrap();
    }

    /// Never answers, and hands out the report its gate is to send.
    struct Unanswering(
        parking_lot::Mutex<Option<tokio::sync::oneshot::Sender<oneshot::Receiver<Delivery>>>>,
    );
    use tokio::sync::oneshot;
    #[async_trait::async_trait]
    impl HookHandler for Unanswering {
        async fn decide(&self, _: &HookRequest) -> HookDecision {
            unreachable!("asked through decide_reporting")
        }
        async fn decide_reporting(
            &self,
            _: &HookRequest,
            delivered: oneshot::Receiver<Delivery>,
        ) -> HookDecision {
            if let Some(out) = self.0.lock().take() {
                let _ = out.send(delivered);
            }
            std::future::pending().await
        }
    }

    /// A hook that hung up mid-question failed, which a runtime given `onFailure: "block"`
    /// blocks: a denial already sent to the dropped question stopped the call there (#650).
    #[tokio::test]
    async fn a_hang_up_reports_a_refusal_stopped_only_where_a_failed_hook_blocks() {
        for (fails_closed, expected) in [(true, Ok(Delivery::Stopped)), (false, Err(()))] {
            let dir = tempfile::tempdir().unwrap();
            let (tx, handed) = oneshot::channel();
            let gate = start_gate(
                dir.path(),
                &ThreadId::new(),
                Path::new("/Apps/Tervin"),
                Arc::new(Unanswering(parking_lot::Mutex::new(Some(tx)))),
                fails_closed,
                GATE_ONLY,
            )
            .await
            .unwrap();
            let mut stream = tokio::net::UnixStream::connect(gate.socket_path())
                .await
                .unwrap();
            let line = r#"{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"ls"},"cwd":"/tmp"}"#;
            stream
                .write_all(format!("{line}\n").as_bytes())
                .await
                .unwrap();
            let delivered = handed.await.unwrap();
            drop(stream);
            let report = tokio::time::timeout(std::time::Duration::from_secs(5), delivered)
                .await
                .expect("no report");
            assert_eq!(report.map_err(|_| ()), expected, "{fails_closed}");
        }
    }

    /// Refuses any shell command, so the live test has something unambiguous to see.
    struct DenyBash;
    #[async_trait::async_trait]
    impl HookHandler for DenyBash {
        async fn decide(&self, request: &HookRequest) -> HookDecision {
            if request.tool_name == "Bash" {
                HookDecision::Deny {
                    reason: "Denied by Tervin Rules: shell commands are refused in this test."
                        .into(),
                }
            } else {
                HookDecision::NoObjection
            }
        }
    }

    /// Refuses everything, and hands on what the gate reported of the refusal.
    struct Reported(parking_lot::Mutex<Option<tokio::sync::oneshot::Sender<Delivery>>>);
    #[async_trait::async_trait]
    impl HookHandler for Reported {
        async fn decide(&self, _: &HookRequest) -> HookDecision {
            unreachable!("asked through decide_reporting")
        }
        async fn decide_reporting(
            &self,
            _: &HookRequest,
            delivered: tokio::sync::oneshot::Receiver<Delivery>,
        ) -> HookDecision {
            let told = self.0.lock().take();
            tokio::spawn(async move {
                let delivery = delivered.await.unwrap_or(Delivery::Unheard);
                if let Some(told) = told {
                    let _ = told.send(delivery);
                }
            });
            HookDecision::Deny {
                reason: "no".into(),
            }
        }
    }

    /// The test sees the client's exit code, but the gate only hears `delivered` (#651).
    #[tokio::test]
    async fn the_client_says_it_passed_a_refusal_on() {
        let dir = tempfile::tempdir().unwrap();
        let (tx, reported) = tokio::sync::oneshot::channel();
        let gate = start_gate(
            dir.path(),
            &ThreadId::new(),
            Path::new("/Apps/Tervin"),
            Arc::new(Reported(parking_lot::Mutex::new(Some(tx)))),
            false,
            GATE_ONLY,
        )
        .await
        .unwrap();
        let payload = r#"{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"ls"},"cwd":"/tmp"}"#;
        let (code, _, stderr) = run_client_capturing(gate.socket_path(), payload).await;
        assert_eq!(code, 2, "{stderr}");
        assert_eq!(reported.await, Ok(Delivery::PassedOn));
    }

    /// A gate that panics drops the connection unanswered, and a Tervin release build aborts
    /// whole. Exit 1 there is "go ahead" to a runtime older than `FAIL_CLOSED_SINCE` (#499).
    #[tokio::test]
    async fn a_gate_that_stops_before_answering_refuses_the_tool_call() {
        let dir = tempfile::tempdir().unwrap();
        let socket = dir.path().join("gate.sock");
        let listener = std::os::unix::net::UnixListener::bind(&socket).unwrap();
        let gate = std::thread::spawn(move || {
            let (stream, _) = listener.accept().unwrap();
            let mut line = String::new();
            std::io::BufRead::read_line(&mut std::io::BufReader::new(&stream), &mut line).ok();
        });
        let payload = r#"{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"ls"},"cwd":"/tmp"}"#;
        let (code, stdout, stderr) = run_client_capturing(&socket, payload).await;
        gate.join().unwrap();
        assert_eq!(code, 2, "{stderr}");
        assert!(stdout.is_empty(), "{stdout}");
    }

    /// Run the real client against a socket, capturing exit code, stdout and stderr.
    ///
    /// The client is deliberately a blocking, process-shaped function, so it is
    /// driven here the same way the runtime drives it: a child process with the
    /// payload on stdin.
    ///
    /// Stdout is captured and returned because it was once discarded here, and the
    /// gate's worst bug lived in it: the client printed a decision the runtime does
    /// not accept, which ended every Thread at its first tool call. Exit codes and
    /// stderr were asserted throughout and all of them were correct.
    async fn run_client_capturing(socket: &Path, payload: &str) -> (i32, String, String) {
        let socket = socket.to_path_buf();
        let payload = payload.to_string();
        tokio::task::spawn_blocking(move || {
            // Re-exec this test binary in client mode: the only faithful way to
            // exercise stdin, stdout, stderr, and the exit code together.
            let exe = std::env::current_exe().expect("no test binary");
            let mut child = std::process::Command::new(exe)
                .arg(HOOK_FLAG)
                .arg(&socket)
                .stdin(std::process::Stdio::piped())
                .stdout(std::process::Stdio::piped())
                .stderr(std::process::Stdio::piped())
                .spawn()
                .expect("could not run the client");

            use std::io::Write;
            child
                .stdin
                .take()
                .unwrap()
                .write_all(payload.as_bytes())
                .ok();

            let out = child.wait_with_output().expect("client did not finish");
            (
                out.status.code().unwrap_or(-1),
                String::from_utf8_lossy(&out.stdout).to_string(),
                String::from_utf8_lossy(&out.stderr).to_string(),
            )
        })
        .await
        .expect("client task panicked")
    }

    /// Turn this test binary into the hook when it is invoked as one.
    ///
    /// Keyed on the same flag production uses, and running before any test does, so
    /// the test binary can stand in for the installed executable — including when
    /// the real `claude` CLI is the one launching it.
    #[ctor::ctor(unsafe)]
    fn client_mode() {
        let args: Vec<String> = std::env::args().skip(1).collect();
        if let Some(code) = run_hook(&args) {
            std::process::exit(code);
        }
    }
}
