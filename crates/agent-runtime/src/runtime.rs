//! The `AgentRuntime` interface.
//!
//! Every agent Tervin hosts arrives through this interface, and nothing above it
//! knows which agent is running. An adapter's job is to translate its runtime's
//! dialect into Tervin's event vocabulary and to report honestly what it cannot
//! do — an adapter that claims a capability it lacks breaks a promise the UI has
//! already made to the user.

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use tervin_core::{AgentIdentity, Capabilities, TervinEvent, ThreadId};
use tokio::sync::mpsc;

#[derive(Debug, thiserror::Error)]
pub enum RuntimeError {
    /// A spawn that failed with `NotFound`, and the honest sentence about why.
    ///
    /// The message is carried rather than derived from the variant, because deriving
    /// it is what went wrong. This read `"`{0}` was not found on PATH"` — one fixed
    /// clause for three different situations — until a released Tervin told a user
    /// with Claude Code installed that it was not. Their login shell took longer than
    /// the probe's budget, so Tervin had searched launchd's four directories, found
    /// nothing, and stated an absence it had never established.
    ///
    /// `tervin_core::binaries::Located` is the one place that knows which of the three
    /// it is, and `crate::path::not_installed` is what asks it. Discovery has been
    /// guarded against this exact wording since the same bug was fixed there —
    /// `unavailable_runtimes_are_listed_with_an_explanation` in `registry.rs` fails on
    /// a bare "not found on PATH" — and the launch path simply never got the guard.
    #[error("{message}")]
    NotInstalled { binary: String, message: String },
    #[error("failed to start {runtime}: {source}")]
    Launch {
        runtime: String,
        #[source]
        source: std::io::Error,
    },
    #[error("{runtime} does not support {feature}")]
    Unsupported { runtime: String, feature: String },
    #[error("the session has ended")]
    SessionEnded,
    #[error("i/o error: {0}")]
    Io(#[from] std::io::Error),
    #[error("protocol error: {0}")]
    Protocol(String),
    /// A send that failed, with how far it got. Classified by the phase it failed in, never
    /// by the variant of `cause`: some runtimes return `SessionEnded` after their write.
    #[error("{cause}{}", reached.suffix())]
    Dispatch {
        reached: Reached,
        cause: Box<RuntimeError>,
    },
    /// A container launch failed for `cause`, and its container was not observed gone,
    /// for `removal`. Distinct from every other failure, because what the host does next
    /// differs: nothing the container has mounted may be retired (008, A1 part 1).
    #[error(
        "The launch failed: {cause}. Container {} could not be confirmed removed: {removal}.",
        container.name
    )]
    ContainerUnconfirmed {
        container: Box<crate::isolation::ContainerIdentity>,
        cause: String,
        removal: String,
    },
    /// A launch failed for `cause`, and the process it started was not observed ending, for `why`.
    /// Every other launch failure comes after that process is gone, or before there was one, so
    /// what the launch held may be given to another (#844).
    #[error("{cause}. Its process could not be confirmed ended: {why}")]
    ProcessUnconfirmed { cause: String, why: String },
}

/// How far a failed send got.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Reached {
    /// Refused before any byte was written and before its `user.prompted` was emitted.
    NotSent,
    /// Failed at or after the write: the prompt may have reached the runtime.
    PossiblySent,
}

impl Reached {
    fn suffix(self) -> &'static str {
        match self {
            Self::NotSent => " (nothing was sent)",
            Self::PossiblySent => " (the prompt may have reached the runtime)",
        }
    }
}

impl RuntimeError {
    /// A refusal decided before anything was sent.
    pub fn not_sent(cause: RuntimeError) -> Self {
        Self::Dispatch {
            reached: Reached::NotSent,
            cause: Box::new(cause),
        }
    }

    /// A failure at or after the write.
    pub fn possibly_sent(cause: RuntimeError) -> Self {
        Self::Dispatch {
            reached: Reached::PossiblySent,
            cause: Box::new(cause),
        }
    }

    /// This launch failure once `ended` says what became of the process it started.
    pub(crate) fn once_ended(self, ended: Result<()>) -> Self {
        match ended {
            Ok(()) => self,
            Err(why) => Self::ProcessUnconfirmed {
                cause: self.to_string(),
                why: why.to_string(),
            },
        }
    }

    /// The error underneath any `Dispatch`, for a caller that recovers by kind.
    pub fn cause(&self) -> &RuntimeError {
        match self {
            Self::Dispatch { cause, .. } => cause.cause(),
            other => other,
        }
    }
}

/// The id of the `user.prompted` among a send's events: what [`Sent`] names.
pub(crate) fn prompted(events: &[TervinEvent]) -> Option<tervin_core::EventId> {
    events
        .iter()
        .find(|e| matches!(e.payload, tervin_core::EventPayload::UserPrompted { .. }))
        .map(|e| e.id.clone())
}

/// A prompt sent to its runtime, and the one `user.prompted` event it produced.
///
/// Never a claim that the agent read it: a pipe accepting bytes is not a reader having
/// read them, and an agent can drop input.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Sent {
    pub prompt_event: tervin_core::EventId,
    /// True when the bytes were handed to the runtime's transport before this returned:
    /// a pipe write that completed, or a request the runtime answered. False when the
    /// prompt was only queued, as the local adapter's is, so its HTTP request may still
    /// fail to leave; a caller that must know reads false as possibly sent.
    pub handed_over: bool,
}

pub type Result<T> = std::result::Result<T, RuntimeError>;

/// Only the task owning a child can publish that `wait` observed its termination.
/// A watch retains that observation for repeated and concurrent cleanup callers.
pub(crate) type Reaped = tokio::sync::watch::Receiver<Option<std::result::Result<(), String>>>;

pub(crate) async fn wait_for_reaped(observation: &Reaped) -> Result<()> {
    let mut observation = observation.clone();
    loop {
        if let Some(result) = observation.borrow_and_update().clone() {
            return result.map_err(RuntimeError::Protocol);
        }
        observation.changed().await.map_err(|_| {
            RuntimeError::Protocol(
                "The process observer ended without observing termination.".into(),
            )
        })?;
    }
}

/// How long an agent has to take a prompt: past the 60s Codex and Muse are given to acknowledge
/// one, so it only ends a wait on an agent that stopped reading (#516).
pub const FIRST_PROMPT: std::time::Duration = std::time::Duration::from_secs(90);

/// A prompt whose write was given up on after `limit`. Some of it may have been read.
pub(crate) fn prompt_not_taken(limit: std::time::Duration) -> RuntimeError {
    RuntimeError::Protocol(format!(
        "the agent did not take what it was sent within {}s, so it was stopped",
        limit.as_secs()
    ))
}

/// How long a failed launch waits to see its process end: past the 3s each adapter gives one before
/// it kills it, and long enough for a loaded machine to report a killed one. After it the launch says
/// that it could not confirm the end, rather than hold its caller for ever.
pub(crate) const END_WITHIN: std::time::Duration = std::time::Duration::from_secs(30);

pub(crate) async fn ended_within(
    wait: std::time::Duration,
    end: impl std::future::Future<Output = Result<()>>,
) -> Result<()> {
    tokio::time::timeout(wait, end).await.unwrap_or_else(|_| {
        let waited = wait.as_secs();
        Err(RuntimeError::Protocol(format!(
            "it was still there after {waited} s"
        )))
    })
}

/// What `discover()` found about a runtime on this machine.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Discovery {
    pub runtime_id: String,
    pub display_name: String,
    /// Whether discovery found it ready to start, which each adapter decides its own way.
    /// Implies `presence == Observed`; the reverse does not hold.
    pub available: bool,
    /// Which of three answers this is: found, not found, or could not be checked. Never
    /// derived from `available` or from a note's text. No serde default: nothing in
    /// production reads a `Discovery` back, and a default would be an observation invented
    /// for a row that carried none.
    pub presence: Presence,
    /// RFC 3339 UTC, to the second, taken when this row's last probe returned. Never cached:
    /// it dates the observation and does not strengthen it.
    pub checked_at: String,
    pub version: Option<String>,
    pub path: Option<String>,
    /// Anything the user should know, such as a version too old for structured
    /// events. Shown verbatim in the Bridge panel.
    pub notes: Vec<String>,
    pub capabilities: Capabilities,
    /// What a model endpoint's probe established beside its presence; `None` for every
    /// runtime that is not one. Omitted on the wire when `None`, so an agent's row is
    /// unchanged.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub endpoint: Option<EndpointObservation>,
}

/// The counts and names a model endpoint's probe produced, for spec 009's Local row.
///
/// No address and no reason: `Discovery::path` and `Presence::Unproven` carry those under
/// spec 007's display rule, and a second copy here would be a second place a key in a
/// configured URL could leak through. Whether it answered is `Discovery::presence`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EndpointObservation {
    /// How many models the answer listed; 0 unless it answered.
    pub models: usize,
    /// The product the endpoint's own reply proved, if any.
    pub product: Option<String>,
    /// A key variable the endpoint names that resolved to nothing: its name, never a value.
    pub unset_key_variable: Option<String>,
}

/// Which of three answers a probe gave: it is there, it is not, or Tervin could not check.
///
/// Not `tervin_core::binaries::Located`, which this otherwise is: `Located` holds a
/// path, and a model endpoint has none. The two found arms collapse because each
/// resolves to an absolute path a spawn uses; which PATH reached it is `Located`'s
/// business and no reader of a discovery needs it.
///
/// `Unproven` carries its reason so that no reader has to recover the distinction from
/// a note. Nothing may match on a note's text to tell "absent" from "could not check"
/// (`tervin_core::binaries::ABSENCE_NOT_ESTABLISHED` says why): this type is where that
/// distinction travels.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Presence {
    Observed,
    Absent,
    Unproven { reason: String },
}

/// `Discovery::checked_at` for a probe that has just returned: RFC 3339 UTC, to the second.
pub(crate) fn checked_now() -> String {
    tervin_core::now().to_rfc3339_opts(tervin_core::SecondsFormat::Secs, true)
}

impl From<&tervin_core::binaries::Located> for Presence {
    fn from(located: &tervin_core::binaries::Located) -> Self {
        use tervin_core::binaries::Located;
        match located {
            Located::OnPath(_) | Located::OnLoginPath(_) => Presence::Observed,
            Located::NotInstalled => Presence::Absent,
            Located::Unproven { reason } => Presence::Unproven {
                reason: reason.clone(),
            },
        }
    }
}

/// Something attached to a prompt as explicit context.
///
/// Attachments are always explicit. Tervin never quietly ships scrollback, files,
/// or environment values to a provider — that is the whole of the local-first
/// privacy promise, and it is enforced by there being no other path.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Attachment {
    /// A Block's command and output.
    Block {
        block_id: tervin_core::BlockId,
        command: String,
        output: String,
    },
    File {
        path: String,
    },
    /// A unified diff.
    Diff {
        path: String,
        patch: String,
    },
    /// Free text the user selected in the terminal.
    Selection {
        text: String,
    },
    /// Text the person picked behind `@`: a finished command, a past conversation, a commit
    /// or a workflow. Sent as it is, with nothing put around it, because the composer showed
    /// these exact bytes and their size (#987).
    Text {
        label: String,
        text: String,
    },
    Image {
        media_type: String,
        /// Base64-encoded bytes.
        data: String,
    },
}

impl Attachment {
    /// How the attachment is described in the timeline.
    pub fn describe(&self) -> String {
        match self {
            Self::Block { command, .. } => format!("block: {command}"),
            Self::File { path } => format!("file: {path}"),
            Self::Diff { path, .. } => format!("diff: {path}"),
            Self::Selection { text } => {
                format!("selection ({} chars)", text.chars().count())
            }
            Self::Text { label, .. } => label.clone(),
            Self::Image { media_type, .. } => format!("image ({media_type})"),
        }
    }

    /// Rendered into prompt text. Images are handled by the adapter separately.
    pub fn to_prompt_text(&self) -> Option<String> {
        match self {
            Self::Block {
                command, output, ..
            } => Some(format!(
                "Command that was run in Tervin:\n```\n$ {command}\n{output}\n```"
            )),
            Self::File { path } => Some(format!("Relevant file: {path}")),
            Self::Diff { path, patch } => Some(format!("Diff for {path}:\n```diff\n{patch}\n```")),
            Self::Selection { text } => {
                Some(format!("Selected terminal output:\n```\n{text}\n```"))
            }
            Self::Text { text, .. } => Some(text.clone()),
            Self::Image { .. } => None,
        }
    }
}

/// A turn as one text, and how many characters at its start were attached rather than typed: what
/// its `user.prompted` records, so a reader outside is never served the attached part (#1001).
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct OneText {
    pub text: String,
    pub attached: usize,
}

impl OneText {
    pub(crate) fn prompted(&self) -> tervin_core::EventPayload {
        tervin_core::EventPayload::UserPrompted {
            text: self.text.clone(),
            attached: Some(self.attached),
        }
    }
}

/// A prompt with its attachments before it as their text, in the order they were attached, for a
/// runtime whose turn is one text. `None` where one has no text: an image, which the caller
/// refuses in its own words.
pub(crate) fn with_attachments(content: String, attachments: &[Attachment]) -> Option<OneText> {
    let mut parts = attachments
        .iter()
        .map(Attachment::to_prompt_text)
        .collect::<Option<Vec<_>>>()?;
    let typed = content.chars().count();
    parts.push(content);
    let text = parts.join("\n\n");
    let attached = text.chars().count() - typed;
    Some(OneText { text, attached })
}

/// Whether `value` may reach a runtime as an effort: `^[a-z][a-z0-9_-]{0,31}$`, other than
/// `true`, `false`, `inf` and `nan`.
///
/// Codex reads `-c model_reasoning_effort=<value>` as TOML and falls back to a bare string,
/// so a value with quotes, a leading digit or one of those four words would be read as
/// something other than the word sent. A leading letter also keeps a value from reading as a
/// flag (`-x`). Claude's argv and the app-server's JSON field do not need the grammar on their
/// own; one contract for every builder means a catalogue's spelling is never trusted past it.
pub fn is_effort_token(value: &str) -> bool {
    is_launch_token(value) && !matches!(value, "true" | "false" | "inf" | "nan")
}

/// Efforts and MCP server names share a grammar. Only an effort has to rule out words
/// like `true`, which keep their spelling as TOML keys but change type as values.
pub(crate) fn is_launch_token(value: &str) -> bool {
    // Thirty-two leaves room beyond today's short effort and server names while keeping
    // a launch argument from carrying an essay.
    const MAX: usize = 32;
    let bytes = value.as_bytes();
    matches!(bytes.first(), Some(b'a'..=b'z'))
        && bytes.len() <= MAX
        && bytes
            .iter()
            .all(|b| matches!(b, b'a'..=b'z' | b'0'..=b'9' | b'_' | b'-'))
}

/// What an argument builder returns for an effort outside [`is_effort_token`]: the rule,
/// never the value, which came from somewhere that could not be trusted to spell it.
pub(crate) fn effort_refusal(runtime: &str) -> RuntimeError {
    RuntimeError::Unsupported {
        runtime: runtime.into(),
        feature: "an effort outside the launch-flag syntax (a lower-case letter, then up to \
                  31 letters, digits, `_` or `-`; never `true`, `false`, `inf` or `nan`)"
            .into(),
    }
}

/// How to start a Thread.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LaunchConfig {
    pub thread_id: ThreadId,
    pub cwd: String,
    /// The project this Thread's work belongs to, named by whoever started it.
    ///
    /// Here because the directory cannot answer it. A Thread given a worktree of its
    /// own runs in `<worktrees_dir>/<thread-id>`, so the last component of `cwd` is the
    /// Thread's own id — and every event and every Block it produced would be recorded
    /// under that id, where searching "this project" can never find them again.
    ///
    /// Read through [`project_name`](Self::project_name), never directly, so a caller
    /// that names nothing still gets the directory's own answer.
    #[serde(default)]
    pub project: Option<String>,
    /// Executable to run instead of the adapter's default.
    ///
    /// This is what makes a profile mean something: two profiles can drive the same
    /// adapter against different installs. Without it a profile could only change
    /// environment, and "point Tervin at this build" would be unexpressible.
    pub binary: Option<String>,
    /// Arguments placed before the adapter's own.
    pub extra_args: Vec<String>,
    /// The profile's `acp_protocol`: the ACP version to ask for, absent for 1.
    pub acp_protocol: Option<u32>,
    /// A person's choice for this launch alone, so the agent's own MCP configuration stays intact.
    #[serde(default)]
    pub offered_mcp: Option<crate::mcp::OfferedServer>,
    /// Initial prompt, if the Thread starts with one.
    pub prompt: Option<String>,
    pub attachments: Vec<Attachment>,
    /// Runtime-specific model selector, when the runtime supports choosing.
    pub model: Option<String>,
    /// Runtime-specific reasoning effort, when the runtime supports choosing.
    pub effort: Option<String>,
    /// Runtime-specific permission mode.
    pub permission_mode: Option<String>,
    /// Tool patterns Tervin Rules pre-authorises, passed to the runtime so policy
    /// applies before anything runs rather than after.
    pub allowed_tools: Vec<String>,
    pub disallowed_tools: Vec<String>,
    pub task_title: Option<String>,
    /// Extra environment for the child process.
    ///
    /// An empty value means **remove this variable**, not "set it to empty". A
    /// profile clears account-selecting variables so an ambient value cannot decide
    /// which account runs, and `CLAUDE_CONFIG_DIR=""` is not the same as unset — one
    /// is an empty path, the other is absence. Use [`apply_env`] rather than
    /// `Command::envs`.
    pub env: Vec<(String, String)>,
    /// What the child runs inside. `isolation::wrap` sets it when it puts the docker
    /// client in front of the agent, and an adapter whose gate depends on host paths
    /// reads it. Defaulted so a config written before the field existed reads as the
    /// bare launch it was.
    #[serde(default)]
    pub isolation: tervin_core::Isolation,
    /// The container a container launch starts, and its record: what an adapter's
    /// reaper removes after the docker client is reaped (spec 008, A1 as decided).
    #[serde(default)]
    pub container: Option<crate::isolation::ContainerIdentity>,
    /// The level of the Role this Thread is launched with. The arbiter holds it; an adapter
    /// reads it to refuse a launch that has no arbiter in front of it (#100).
    #[serde(default)]
    pub permission_level: tervin_core::PermissionLevel,
    /// The tool kinds of the Role this Thread is launched with; `None` for a launch with no
    /// Role. An adapter reads it where its host has a coarser hold than a call-by-call
    /// answer (spec 012 T023: Codex's sandbox).
    #[serde(default)]
    pub role_tools: Option<std::collections::BTreeSet<tervin_core::ToolKind>>,
    /// Whether the Task this Thread is launched for has a token limit, which an adapter that
    /// can hold one only through a gate refuses to launch without one (#111).
    #[serde(default)]
    pub token_limited: bool,
    /// Where this launch's agent is held so it can outlive the window (#911); `None`, for every
    /// person who has not switched that on, is a child of this process.
    #[serde(skip)]
    pub hold: Option<crate::hold::Hold>,
    /// What the project this launch is for has switched off (#1070). `None` leaves out nothing.
    #[serde(default)]
    pub leave_out: Option<crate::leave_out::LeaveOut>,
}

/// Apply a launch environment to a command, honouring removals.
///
/// Exists so no adapter can reintroduce the empty-string-versus-unset bug: passing
/// these pairs straight to `Command::envs` sets variables to empty strings, which a
/// runtime may read as a real, empty value.
pub fn apply_env(command: &mut tokio::process::Command, env: &[(String, String)]) {
    for (key, value) in env {
        if value.is_empty() {
            command.env_remove(key);
        } else {
            command.env(key, value);
        }
    }
}

impl LaunchConfig {
    /// Whether this Thread's Role holds fewer than all six kinds, which a host that asks
    /// Tervin nothing cannot hold.
    pub fn role_is_narrowed(&self) -> bool {
        self.role_tools
            .as_ref()
            .is_some_and(|tools| tools.len() < tervin_core::ToolKind::ALL.len())
    }

    /// Whether this Thread's Role holds neither `edit` nor `shell`: a host whose hold is a
    /// sandbox, not an answer per call, keeps such a Thread where it can write nothing.
    pub fn role_writes_nothing(&self) -> bool {
        self.role_tools.as_ref().is_some_and(|tools| {
            !tools.contains(&tervin_core::ToolKind::Edit)
                && !tools.contains(&tervin_core::ToolKind::Shell)
        })
    }

    pub fn new(thread_id: ThreadId, cwd: impl Into<String>) -> Self {
        Self {
            thread_id,
            cwd: cwd.into(),
            project: None,
            binary: None,
            extra_args: Vec::new(),
            acp_protocol: None,
            offered_mcp: None,
            prompt: None,
            attachments: Vec::new(),
            model: None,
            effort: None,
            permission_mode: None,
            allowed_tools: Vec::new(),
            disallowed_tools: Vec::new(),
            task_title: None,
            env: Vec::new(),
            isolation: tervin_core::Isolation::Worktree,
            container: None,
            permission_level: tervin_core::PermissionLevel::AsRules,
            role_tools: None,
            token_limited: false,
            hold: None,
            leave_out: None,
        }
    }

    pub fn with_prompt(mut self, prompt: impl Into<String>) -> Self {
        self.prompt = Some(prompt.into());
        self
    }

    /// Deliver an allocated Task number under both server conventions. Call after
    /// composing the profile's environment so the allocation wins over its defaults.
    ///
    /// `None` adds nothing and leaves inherited or explicitly configured values alone.
    /// An empty value would REMOVE the variable through `apply_env`, not express an
    /// absent allocation. `session-manager/src/terminal_profile.rs` has the opposite
    /// rule for its pairs: an empty terminal-profile value sets an empty string.
    pub fn with_port(mut self, port: Option<u16>) -> Self {
        if let Some(port) = port {
            for name in ["PORT", "TERVIN_PORT"] {
                self.env.push((name.into(), port.to_string()));
            }
        }
        self
    }

    /// Mark every process this Thread spawns as an agent's, for a tool such as Unknot that
    /// refuses human-only verbs to an agent. A marker, not a boundary: the agent can unset it.
    /// Written last, so a profile can neither clear nor forge it.
    pub fn with_agent_marker(mut self, runtime_id: &str) -> Self {
        self.env.retain(|(name, _)| name != "TERVIN_AGENT");
        self.env.push(("TERVIN_AGENT".into(), runtime_id.into()));
        self
    }

    /// The project every event from this Thread is recorded under.
    ///
    /// The caller's answer where there is one, and the working directory's last
    /// component where there is not. The fallback is what a Thread launched by
    /// something other than the app — a test, a tool driving an adapter directly —
    /// has always used, and it is right whenever the Thread runs in the directory it
    /// belongs to. It is wrong exactly when it does not, which is why the app names
    /// the project rather than letting each adapter infer one.
    pub fn project_name(&self) -> Option<String> {
        self.project.clone().or_else(|| {
            std::path::Path::new(&self.cwd)
                .file_name()
                .and_then(|s| s.to_str())
                .map(String::from)
        })
    }
}

/// Live facts about a running session.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SessionMetadata {
    /// The runtime's own session identifier, used for resuming.
    pub resume_id: Option<String>,
    pub model: Option<String>,
    pub permission_mode: Option<String>,
    /// The mode the runtime's answer opening the session said it was in, whatever has been set
    /// since. `None` from an adapter that names the mode at every start, so has none to be told.
    /// For the launch record alone, so it does not cross to the window.
    #[serde(skip)]
    pub reported_mode: Option<tervin_core::thread::ReportedMode>,
    pub runtime_version: Option<String>,
    /// Tool names the runtime reported having.
    pub tools: Vec<String>,
    /// MCP servers and their connection state, for the Bridge panel.
    pub mcp_servers: Vec<McpServerState>,
    /// Slash commands the runtime accepts, for composer autocomplete.
    pub slash_commands: Vec<String>,
    /// The user's own hooks, as they actually ran.
    ///
    /// Hooks are the most invisible part of a Claude Code setup: they run silently,
    /// and a broken one degrades the session with no message anywhere. Recording
    /// them makes that inspectable.
    #[serde(default)]
    pub hook_runs: Vec<HookRun>,
    /// Each event Tervin's own hook is registered on for this session, and whether a valid
    /// payload for it has reached Tervin.
    ///
    /// Read from the server's fired set and never from [`HookRun::is_tervin`]: the runtime
    /// echoes a hook's command line only when it blocked, so a Tervin run that answered
    /// with silence carries no marker and would read as never consulted.
    #[serde(default)]
    pub tervin_hook_events: Vec<TervinHookEvent>,
    /// The plugins the runtime says it loaded, by name.
    ///
    /// Read and shown, never judged: every Claude Code 2.1.325 session lists its built-ins
    /// here, so what any sentence should say about a plugin waits on the owner (plan Q5).
    #[serde(default)]
    pub plugins: Vec<String>,
    /// The skills the runtime says it found, by name (spec 038 T014). A report of what was found,
    /// not of what was used, and a name, not a folder: two folders of one name read alike.
    #[serde(default)]
    pub skills: Vec<String>,
    /// Whether Tervin started the runtime with the flag that lets it load the project's own
    /// files, for a runtime that has one (Muse Code). What it then loaded is the runtime's to say.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub workspace_trusted: Option<bool>,
    /// Permission or operating modes this session will accept.
    ///
    /// Reported rather than hard-coded in the UI, because they differ per runtime
    /// and, under ACP, per agent. A control offering a mode the agent would reject
    /// is worse than no control.
    #[serde(default)]
    pub modes: Vec<SessionMode>,
    /// Project instruction files the runtime says it loaded.
    pub instruction_sources: Vec<String>,
    /// Where this Thread is actually working.
    ///
    /// Reported by the runtime rather than assumed from the launch config, because
    /// they can differ and the runtime's answer is the true one. It matters more
    /// than most metadata: every file an agent reads or writes is relative to it,
    /// and a Thread pointed at the wrong directory looks identical to one pointed
    /// at the right directory until it edits something.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cwd: Option<String>,
    /// The protocol version this session's handshake settled on, as observed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub protocol: Option<ProtocolSeen>,
}

/// The wire protocol a runtime speaks to Tervin. Only the families this build
/// negotiates are listed; a family that is written later arrives with its adapter.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProtocolFamily {
    Acp,
    /// `tervin mcp`, the one family where Tervin is the server: what the last client
    /// asked for and what it was served.
    Mcp,
}

/// A protocol version as a handshake showed it, never as configured.
///
/// `negotiated` is what the peer answered and is never defaulted: an ACP session that
/// answered nothing usable never gets this far. `first_answer_at` is the moment Tervin
/// first answered one of the agent's permission requests, which is the evidence that
/// the gate is reached at all, and once set it does not move.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProtocolSeen {
    pub family: ProtocolFamily,
    pub requested: Option<String>,
    pub negotiated: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub first_answer_at: Option<tervin_core::Timestamp>,
    pub last_session_at: tervin_core::Timestamp,
}

/// One execution of one of the user's hooks.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HookRun {
    /// As the runtime names it, e.g. `PreToolUse:Bash`.
    pub name: String,
    /// The lifecycle event it ran for, e.g. `SessionStart`.
    pub event: String,
    pub exit_code: i32,
    /// `success`, or whatever the runtime reported.
    pub outcome: String,
    /// Anything the hook wrote to stderr, which is where a failing hook explains
    /// itself and where a blocking one states its reason.
    pub message: Option<String>,
    /// True for Tervin's own gate, so the UI can tell the two apart rather than
    /// presenting Tervin's work as the user's configuration.
    pub is_tervin: bool,
    /// The input a `PreToolUse` hook answered to run in place of the call's own (#824).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_input: Option<serde_json::Value>,
}

/// One event Tervin's own hook is registered on, and whether it has called in.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TervinHookEvent {
    /// As Claude Code names it, e.g. `SubagentStart`.
    pub event: String,
    /// True once a payload for it has reached Tervin and passed the server's checks.
    pub fired: bool,
}

/// One selectable mode.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SessionMode {
    /// Passed back to `set_permission_mode` verbatim.
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

impl SessionMode {
    pub fn new(id: impl Into<String>, name: impl Into<String>) -> Self {
        Self {
            id: id.into(),
            name: name.into(),
            description: None,
        }
    }

    pub fn described(mut self, description: impl Into<String>) -> Self {
        self.description = Some(description.into());
        self
    }

    /// Whether this is a mode Tervin refuses to offer, whoever reported it.
    ///
    /// A bypass-equivalent mode turns every permission check off at once, and a
    /// product that tells you your actions are reviewable cannot also hand you one
    /// click that stops reviewing them. `README.md` states the refusal, which is
    /// permanent; the Claude adapter enforces it by simply not listing one. This
    /// lives beside the type rather than in an adapter because it is the product's
    /// rule, not one adapter's — an agent that reports its modes over a wire gets
    /// the same answer.
    ///
    /// The name is checked as well as the id: an agent chooses both, and a mode
    /// named "Bypass permissions" makes the offer the product declines regardless of
    /// what its id happens to be.
    pub fn is_bypass(&self) -> bool {
        Self::names_a_bypass(&self.id) || Self::names_a_bypass(&self.name)
    }

    /// The word test behind [`Self::is_bypass`], for callers holding loose strings.
    ///
    /// A case-insensitive prefix rather than an exact match on `bypassPermissions`,
    /// because `bypass-permissions`, `bypass_all` and plain `bypass` are the same
    /// offer under different spellings. `parseDisclosure` in `ui/src/lib/disclosure.ts`
    /// applies this same test to a stored disclosure level, so the two sides of the
    /// IPC boundary agree on what the word means.
    pub fn names_a_bypass(text: &str) -> bool {
        text.trim().to_ascii_lowercase().starts_with("bypass")
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct McpServerState {
    pub name: String,
    pub status: String,
}

impl McpServerState {
    pub(crate) fn declared(name: &str) -> Self {
        Self {
            name: name.to_string(),
            status: "declared; the protocol does not report connection state".to_string(),
        }
    }
}

/// How permissions actually work for a live session.
///
/// This is what the UI reads to decide whether to present Tervin's own approval
/// sheet or to explain that the runtime is deciding for itself.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PermissionState {
    pub mode: String,
    /// True only when Tervin can block an action before it executes.
    pub tervin_can_intercept: bool,
    /// One sentence describing who actually decides, shown in the UI.
    pub explanation: String,
    /// Actions the runtime reported refusing.
    pub denials: Vec<String>,
}

/// A problem with the runtime itself, as opposed to with the user's code.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RuntimeDiagnostic {
    pub severity: tervin_core::events::Severity,
    pub message: String,
    pub at: tervin_core::Timestamp,
}

/// What a runtime is asking permission for.
///
/// A struct rather than five positional arguments, three of which would be `&str`.
/// The arbiter turns `runtime_id` into the name the approval sheet shows and the
/// audit log records, and `tool_name` into whether this is a shell command at all —
/// so a transposition of the two would name the wrong agent and classify the wrong
/// thing, and neither would fail to compile.
pub struct ArbiterRequest<'a> {
    pub thread_id: &'a ThreadId,
    /// Which runtime is asking. Not a fixed string: one arbiter serves every
    /// adapter, and the user is being asked to trust a named agent.
    pub runtime_id: &'a str,
    pub tool_name: &'a str,
    pub input: &'a serde_json::Value,
    /// Files named beside the input (an ACP edit's `locations` and diffs). With no
    /// command line, the request is rated by the file it changes. Empty otherwise (#513).
    pub files: &'a [String],
    pub cwd: &'a str,
    /// How long this caller can be held while a human is asked, or `None` for as
    /// long as it takes.
    ///
    /// **The caller's own budget, because only the caller knows it.** An ACP agent
    /// blocked on `session/request_permission` waits indefinitely by design, and a
    /// person can go and read the diff before answering. The Claude Code hook cannot:
    /// its client gives up after [`crate::claude::hooks::HOOK_TIMEOUT_SECS`] and a
    /// hook that has not answered by then is a non-blocking error, which means **the
    /// tool call proceeds**. An arbiter that held both for the same length would either
    /// cut the ACP user off mid-thought or hold the hook past the point where holding
    /// still stops anything.
    ///
    /// Running out of it is [`ArbiterDecision::Unanswered`], which is not a refusal.
    pub wait: Option<std::time::Duration>,
    /// Who may answer. `Policy` for every caller whose runtime keeps its own checks after
    /// Tervin's; `HumanOnce` where Tervin's answer is the decision itself.
    pub answering: tervin_core::Answering,
    /// The host's own id for this call, when it gives one (Claude's `tool_use_id`, Codex's
    /// and Muse's item id). Written on the call's audit rows, so the Block the call
    /// becomes finds its own decision and never another call's with the same text (#303).
    pub call_id: Option<&'a str>,
}

/// What the adapter knows about a refusal.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Delivery {
    /// The refusal is not known to have reached the runtime.
    Unheard,
    /// The adapter passed it on but cannot see what the runtime did with it.
    PassedOn,
    /// The refusal is known to have stopped the call.
    Stopped,
}

/// Consulted when a runtime asks Tervin for permission before acting.
///
/// Only some runtimes can ask. Where one can, Tervin Rules become a real gate;
/// where none can, this is never called and the session reports its permissions
/// as provider-native. The distinction is never blurred.
#[async_trait]
pub trait PermissionArbiter: Send + Sync {
    /// Told by an adapter before its agent starts: the folder that agent keeps its own files in,
    /// or `None` where it cannot be told. An arbiter that is told nothing asks about every write
    /// there (#521).
    fn keeps_notes_in(&self, _thread_id: &ThreadId, _folder: Option<std::path::PathBuf>) {}

    async fn decide(&self, request: ArbiterRequest<'_>) -> ArbiterDecision;

    /// [`Self::decide`] for an adapter that reports what became of a refusal. Only
    /// [`Delivery::Stopped`] seals it as enforced. A dropped sender reads as [`Delivery::Unheard`].
    async fn decide_reporting(
        &self,
        request: ArbiterRequest<'_>,
        _delivered: tokio::sync::oneshot::Receiver<Delivery>,
    ) -> ArbiterDecision {
        self.decide(request).await
    }

    /// [`Self::decide_reporting`] for an agent that asks, waits, and then does the thing itself,
    /// with nothing in its protocol to confirm that a refusal stopped it (ACP 2).
    async fn decide_unconfirmed(
        &self,
        request: ArbiterRequest<'_>,
        _asked: &Unconfirmed<'_>,
        delivered: tokio::sync::oneshot::Receiver<Delivery>,
    ) -> ArbiterDecision {
        self.decide_reporting(request, delivered).await
    }
}

/// What an adapter says of a request beside the request itself, where its protocol types what is
/// asked about and never confirms what became of the answer.
pub struct Unconfirmed<'a> {
    /// What the request is about; the one rated highest rates it. Empty for a command line, which
    /// is read from the request's own input.
    pub subjects: Vec<rules_engine::Subject<'a>>,
    /// The request in words, for one that is not a command line.
    pub words: &'a str,
    /// What the person has to know beside the rating, each a sentence.
    pub notes: &'a [String],
    /// Told the assessment the person will be shown, before anybody can answer, so the timeline
    /// never rates the same request another way.
    pub rated: &'a (dyn Fn(&tervin_core::RiskAssessment) + Send + Sync),
}

pub use tervin_core::events::{FormField, FormFieldKind};

/// A host may relay a server's question without asking permission to act.
/// Dropping the future withdraws the question when the turn stops.
#[async_trait]
pub trait FormAsker: Send + Sync {
    async fn ask(&self, request: FormRequest) -> FormReply;
}

#[derive(Debug, Clone, Serialize)]
pub struct FormRequest {
    pub thread_id: ThreadId,
    /// Issued by the adapter. Two processes may use the same JSON-RPC id.
    pub form_id: String,
    pub server: String,
    pub message: String,
    pub fields: Vec<FormField>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(
    tag = "state",
    content = "values",
    rename_all = "snake_case",
    deny_unknown_fields
)]
pub enum FormReply {
    Answered(serde_json::Map<String, serde_json::Value>),
    Declined,
    Cancelled,
}

impl FormReply {
    /// The window can answer only the fields it was shown. Optional fields may be absent.
    pub fn check(&self, fields: &[FormField]) -> std::result::Result<(), String> {
        let Self::Answered(values) = self else {
            return Ok(());
        };
        if let Some(missing) = fields
            .iter()
            .find(|f| f.required && !values.contains_key(&f.name))
        {
            return Err(format!(
                "“{}” needs an answer before the form can be sent.",
                missing.name
            ));
        }
        for (name, value) in values {
            if value
                .as_str()
                .is_some_and(|s| s.chars().count() > MOST_ANSWER_CHARS)
            {
                return Err(format!(
                    "The answer to “{name}” is longer than the {MOST_ANSWER_CHARS} characters a form field takes."
                ));
            }
            let Some(field) = fields.iter().find(|f| f.name == *name) else {
                return Err(format!("The form has no field named “{name}”."));
            };
            let fits = match &field.kind {
                FormFieldKind::String => value.is_string(),
                FormFieldKind::Number => value.is_number(),
                FormFieldKind::Integer => value.is_i64() || value.is_u64(),
                FormFieldKind::Boolean => value.is_boolean(),
                FormFieldKind::OneOf { options } => value
                    .as_str()
                    .is_some_and(|s| options.iter().any(|o| o == s)),
            };
            if !fits {
                return Err(format!("The answer to “{name}” does not fit that field."));
            }
        }
        Ok(())
    }
}

/// Most fields a form may have: what one sheet shows without scrolling twice (spec 041 FR-007).
pub const MOST_FORM_FIELDS: usize = 12;
/// Most choices one field may offer, and how long each may be: a list a person can read.
pub const MOST_OPTIONS: usize = 50;
pub const OPTION_CHARS: usize = 80;
/// A label is one line beside its field.
pub const LABEL_CHARS: usize = 80;
/// Most characters one typed answer may hold: a paste of a page is not an answer to a field.
pub const MOST_ANSWER_CHARS: usize = 2000;

/// Words that ask for a secret wherever they appear in a field's name or label.
const SECRET_WORDS: [&str; 9] = [
    "password",
    "passphrase",
    "passcode",
    "secret",
    "token",
    "api_key",
    "apikey",
    "credential",
    "2fa",
];
/// Words that ask for a secret only as a whole word: `pin` is a PIN, `spinner` is not.
const SECRET_WHOLE_WORDS: [&str; 2] = ["pin", "otp"];

fn asks_for_a_secret(text: &str) -> bool {
    let lower = text.to_lowercase();
    SECRET_WORDS.iter().any(|w| lower.contains(w))
        || lower
            .split(|c: char| !c.is_alphanumeric())
            .any(|word| SECRET_WHOLE_WORDS.contains(&word))
}

/// Neither kind of form has a place to type a secret (spec 041 FR-010).
pub fn check_form_field_name(name: &str) -> std::result::Result<(), String> {
    if asks_for_a_secret(name) {
        return Err(format!(
            "The field “{name}” asks for a secret, so Tervin refused the form."
        ));
    }
    Ok(())
}

/// The same bounds for a sidecar's form and a question a host relayed: how many fields, which
/// may ask for a secret by name or by label, and how many choices one may offer.
pub fn check_form(fields: &[FormField]) -> std::result::Result<(), String> {
    if fields.len() > MOST_FORM_FIELDS {
        return Err(format!(
            "A form can have at most {MOST_FORM_FIELDS} fields."
        ));
    }
    for field in fields {
        check_form_field_name(&field.name)?;
        if let Some(label) = &field.label {
            if asks_for_a_secret(label) {
                return Err(format!(
                    "The field “{}” is labelled as a secret, so Tervin refused the form.",
                    field.name
                ));
            }
            if label.chars().count() > LABEL_CHARS {
                return Err(format!(
                    "The label of “{}” is longer than {LABEL_CHARS} characters.",
                    field.name
                ));
            }
        }
        if let FormFieldKind::OneOf { options } = &field.kind {
            if options.len() > MOST_OPTIONS {
                return Err(format!(
                    "The field “{}” offers more than {MOST_OPTIONS} choices.",
                    field.name
                ));
            }
            if options.iter().any(|o| o.chars().count() > OPTION_CHARS) {
                return Err(format!(
                    "A choice in “{}” is longer than {OPTION_CHARS} characters.",
                    field.name
                ));
            }
        }
    }
    Ok(())
}

/// What a runtime's hooks ask of Tervin beyond a permission, answered from app state this
/// crate cannot see (spec 029 R7).
#[async_trait]
pub trait HostHooks: Send + Sync {
    /// Whether the agent on `thread` may mark its task `subject` complete: `Ok(None)` lets it,
    /// `Ok(Some(reason))` refuses with what the agent is told, and `Err` says it could not
    /// be checked.
    async fn task_completed(
        &self,
        thread: &ThreadId,
        subject: &str,
    ) -> std::result::Result<Option<String>, String>;
}

#[derive(Debug, Clone)]
pub enum ArbiterDecision {
    Allow,
    Deny {
        reason: String,
        /// The name of the Role whose tool set refused the call (spec 012).
        /// `None` for Tervin Rules, a person, or anything else.
        role: Option<String>,
    },
    /// A human was asked, and had not answered by the time the caller's
    /// [`ArbiterRequest::wait`] ran out.
    ///
    /// **Not a denial, and the difference is the whole reason this variant exists.**
    /// Before it, an action needing a human was reported to the runtime as
    /// `Deny { reason: "Held for review… ask the agent to retry" }` — so every request
    /// sitting in the pending set belonged to an agent that had already been refused
    /// and moved on, and any surface listing those requests as answerable was listing
    /// rows that answer nothing. Tervin claiming a gate it had already let go of is the
    /// honesty rule broken at the point the product makes its central claim.
    ///
    /// The request is still pending and can still be answered; what has ended is
    /// Tervin's ability to make the answer matter to *this* attempt. What happens next
    /// belongs to the caller and differs per adapter — the Claude Code hook fails open
    /// and the tool runs — so this variant carries no verdict and every caller has to
    /// say out loud what it did with it.
    Unanswered {
        /// What the user should understand happened, in the words the surface will use.
        reason: String,
    },
}

/// A discoverable, launchable agent runtime.
#[async_trait]
pub trait AgentRuntime: Send + Sync {
    fn runtime_id(&self) -> &str;
    fn identity(&self) -> AgentIdentity;

    /// Whether this runtime is installed and what it can do here.
    async fn discover(&self) -> Discovery;

    /// Static capability declaration, refined by `discover` and by a live session.
    fn capabilities(&self) -> Capabilities;

    /// The protocol a person may choose the version of, where there is one.
    fn protocol(&self) -> Option<ProtocolFamily> {
        None
    }

    /// The launch choices this runtime accepts, for controls shown *before* a
    /// session exists.
    ///
    /// Separate from the modes a live session reports, because the composer has to
    /// offer these when there is nothing running to ask. Declared by the adapter
    /// rather than listed in the UI for the same reason the mode picker is: an
    /// interface offering a choice the runtime would reject is worse than one
    /// offering none. A runtime that takes neither returns the default and the
    /// controls do not appear at all.
    fn launch_options(&self) -> LaunchOptions {
        LaunchOptions::default()
    }

    /// What offering `server` to a launch of this runtime adds, word for word, for the launch
    /// preview; `None` where this runtime cannot be given one, and then it is not offered.
    fn mcp_offer(&self, _server: &crate::mcp::OfferedServer) -> Option<String> {
        None
    }

    /// Read this runtime's model catalogue now, on a person's press.
    ///
    /// For a runtime whose discovery does not read its models because reading them
    /// starts its host (spec 003 FR-005, Muse). The default refuses: every other runtime's
    /// models are read during discovery, and a second way to read them would be a second
    /// answer about one catalogue.
    async fn read_models(&self) -> std::result::Result<(), String> {
        Err("this runtime's models are read during discovery".into())
    }

    /// Start a new session.
    async fn launch(&self, config: LaunchConfig) -> Result<LaunchedSession>;

    /// Continue a previous session by its runtime-issued id.
    async fn resume(&self, resume_id: &str, config: LaunchConfig) -> Result<LaunchedSession>;

    /// Copy a previous session into `config.cwd` under an id of its own, and leave the original
    /// as it was. The default refuses: a runtime that cannot be told to copy must not be resumed
    /// instead, which would go on with the original.
    async fn fork(&self, _resume_id: &str, _config: LaunchConfig) -> Result<LaunchedSession> {
        Err(RuntimeError::Unsupported {
            runtime: self.identity().display_name,
            feature: "a fork of a conversation".into(),
        })
    }

    /// Go on with the agent `config.hold` names, which was handed over by
    /// [`AgentSession::hand_over`], and return what the host left with it.
    async fn take_back(
        &self,
        _config: LaunchConfig,
    ) -> Result<(LaunchedSession, serde_json::Value)> {
        Err(not_held(&self.identity().display_name))
    }
}

/// A held agent's hand-over: how much of its output was handled, and the adapter's own state,
/// in the form [`crate::hold::STATE`] numbers.
#[derive(Debug)]
pub struct HeldState {
    pub through: u64,
    pub state: serde_json::Value,
}

pub(crate) fn not_held(runtime: &str) -> RuntimeError {
    RuntimeError::Unsupported {
        runtime: runtime.into(),
        feature: "going on with an agent after Tervin quits: resume its Thread instead".into(),
    }
}

/// One option in a launch control, as the adapter defines it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LaunchChoice {
    /// What is passed to the runtime verbatim.
    pub value: String,
    /// What the picker shows.
    pub label: String,
    /// A caveat worth reading before choosing, such as what it costs.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    /// The efforts this *model* accepts, when the runtime can name them per model.
    ///
    /// Empty means the runtime-wide [`LaunchOptions::efforts`] still applies; it is not
    /// a claim that the model has no efforts. One level only: a `LaunchChoice` sitting
    /// in an `efforts` list never carries efforts of its own, and nothing reads past the
    /// first level.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub efforts: Vec<LaunchChoice>,
}

impl LaunchChoice {
    pub fn new(value: impl Into<String>, label: impl Into<String>) -> Self {
        Self {
            value: value.into(),
            label: label.into(),
            note: None,
            efforts: Vec::new(),
        }
    }

    pub fn with_note(mut self, note: impl Into<String>) -> Self {
        self.note = Some(note.into());
        self
    }

    pub fn with_efforts(mut self, efforts: Vec<LaunchChoice>) -> Self {
        self.efforts = efforts;
        self
    }
}

/// What a runtime accepts at launch. Empty means the control is not shown.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LaunchOptions {
    pub models: Vec<LaunchChoice>,
    /// The adapter's own sentence for an empty `models`: why there is nothing to choose,
    /// drawn where the picker would be. `None` beside a non-empty list, and beside a
    /// declared `Unsupported`, whose reason is the sentence.
    #[serde(default)]
    pub models_absent: Option<String>,
    pub efforts: Vec<LaunchChoice>,
    /// Permission modes selectable *before* a Thread starts.
    ///
    /// Distinct from the modes a live session reports, and needed because some
    /// modes only mean anything at launch. Plan mode is the case that matters: an
    /// agent proposes a plan by calling `ExitPlanMode`, which it does to leave plan
    /// mode, so a Thread launched in `auto` produces one only if the agent enters plan
    /// mode itself.
    pub modes: Vec<LaunchChoice>,
    /// Board cleanup requires the adapter to observe termination before retiring
    /// its checkout. This declaration describes implemented lifecycle behavior;
    /// profile configuration cannot grant it.
    #[serde(default = "unobserved_termination")]
    pub observed_termination: tervin_core::CapabilityLevel,
    /// How much of what this runtime does a Role's permission level covers.
    #[serde(default = "level_covers_what_it_asks")]
    pub permission_level: tervin_core::CapabilityLevel,
    /// How far a Task's token limit holds this runtime.
    #[serde(default = "no_tokens_reported")]
    pub token_limit: tervin_core::CapabilityLevel,
}

fn no_tokens_reported() -> tervin_core::CapabilityLevel {
    tervin_core::CapabilityLevel::unsupported(
        "This runtime reports no token count to Tervin, so a token limit never stops it.",
    )
}

fn level_covers_what_it_asks() -> tervin_core::CapabilityLevel {
    tervin_core::CapabilityLevel::partial(
        "This runtime decides for itself what to ask Tervin about, so the Role's permission \
         level covers only those actions. Anything it does without asking is not held.",
    )
}

fn unobserved_termination() -> tervin_core::CapabilityLevel {
    tervin_core::CapabilityLevel::unsupported(
        "This runtime cannot confirm termination for Board Stop, Approve and Reject. Use it in Threads instead.",
    )
}

impl Default for LaunchOptions {
    fn default() -> Self {
        Self {
            models: Vec::new(),
            models_absent: None,
            efforts: Vec::new(),
            modes: Vec::new(),
            observed_termination: unobserved_termination(),
            permission_level: level_covers_what_it_asks(),
            token_limit: no_tokens_reported(),
        }
    }
}

/// What an adapter knows about the model list it reads from a probe, as one value.
///
/// One value behind one lock, because a list and the sentence for its absence held apart
/// let a reader pair the list one refresh cleared with the sentence an earlier refresh
/// wrote. [`Models::begin`] clears the list and says it is being read in one write.
#[derive(Debug)]
pub(crate) enum ModelList<T> {
    /// No refresh has started.
    NotRead,
    /// A refresh has started and not returned.
    Reading,
    /// The last refresh's list, which may be empty.
    Read(Vec<T>),
    /// The last refresh's sentence for why it has no list.
    Failed(String),
}

/// A [`ModelList`] and which refresh may still write it.
#[derive(Debug)]
pub(crate) struct Models<T> {
    generation: u64,
    pub(crate) list: ModelList<T>,
}

impl<T> Models<T> {
    pub(crate) fn new() -> Self {
        Self {
            generation: 0,
            list: ModelList::NotRead,
        }
    }

    /// Start a refresh, returning the generation its answer must still hold to be kept.
    pub(crate) fn begin(&mut self) -> u64 {
        self.generation += 1;
        self.list = ModelList::Reading;
        self.generation
    }

    /// Keep a refresh's answer only if no refresh started after it: of two that overlap,
    /// the later-started one is the newer moment, whichever returns last.
    pub(crate) fn finish(&mut self, generation: u64, list: ModelList<T>) {
        if self.generation == generation {
            self.list = list;
        }
    }
}

impl LaunchOptions {
    /// Why a launch naming `model` and `effort` is not one these options offer, or `None`.
    ///
    /// The rule every launch door reads, so the Board's preview, its submit, the composer
    /// and a handoff cannot disagree about it. A named model needs current membership in
    /// `models`, or to equal `configured_model`: the profile's own model, which a catalogue
    /// that does not list it can neither offer nor withdraw. A named effort needs to be in
    /// the list these options give that model, which is its own row's `efforts` when it is
    /// a current row with a non-empty list and `efforts` otherwise. `None` for either is
    /// never refused here, because a launch with no model runs the CLI's own default.
    /// Nothing is trimmed or case-folded: `"HIGH"` is not `"high"`.
    pub fn choice_refusal(
        &self,
        configured_model: Option<&str>,
        model: Option<&str>,
        effort: Option<&str>,
    ) -> Option<&'static str> {
        let row = model.and_then(|m| self.models.iter().find(|c| c.value == m));
        if model.is_some() && row.is_none() && model != configured_model {
            return Some("Choose a model offered by this profile.");
        }
        let effort = effort?;
        let offered = match row {
            Some(row) if !row.efforts.is_empty() => &row.efforts,
            _ => &self.efforts,
        };
        (!offered.iter().any(|e| e.value == effort))
            .then_some("Choose an effort offered by this model.")
    }
}

/// A session plus the event stream it produces.
///
/// The receiver is the `event_stream()` of the specified interface. It is handed
/// out once, at launch, because a Thread has exactly one consumer — the store,
/// which fans out to the UI.
/// How long a child's stderr is given to close, once the child is gone, before a reason is read
/// from it: an exit nobody asked for, or a container launch whose docker client failed. The pipe
/// closes when the process goes, so this is the reader catching up, not the child; without the
/// wait an exit was reported before its last line was read, which a loaded machine produced
/// (#131). Two seconds is ample for that and bounds a child that handed the pipe to a process of
/// its own.
pub(crate) const STDERR_DRAIN: std::time::Duration = std::time::Duration::from_secs(2);

/// The one line of stderr worth putting in front of the user when a turn dies.
///
/// Codex writes tracing to stderr as well as errors, so neither the first line nor the
/// last is reliably the reason: a clap rejection puts `error:` first and four lines of
/// usage after it, while a session that logged for a minute before failing puts it last.
/// The last line that announces itself as an error is the one that is right in both. The
/// docker client announces its own as `docker: ...` and follows it with a usage hint, so
/// for a container launch that prefix counts as an error's too.
pub(crate) fn reason_from_stderr(lines: &[String]) -> Option<String> {
    // Long enough for Codex's own error lines, short enough not to flood a timeline row.
    const MAX_REASON: usize = 200;

    let line = lines
        .iter()
        .rev()
        .find(|line| {
            let lowered = line.to_ascii_lowercase();
            lowered.starts_with("error")
                || lowered.starts_with("fatal")
                || lowered.starts_with("docker:")
        })
        .or_else(|| lines.iter().rev().find(|line| !line.trim().is_empty()))?;

    let mut reason = line.trim().to_string();
    if reason.chars().count() > MAX_REASON {
        reason = reason.chars().take(MAX_REASON).collect::<String>() + "…";
    }
    (!reason.is_empty()).then_some(reason)
}

/// The kind of action a host's request to the arbiter is, by the name that host hands it
/// (spec 012 T018); `None` is a call Tervin cannot classify. Each host's words are kept beside
/// its adapter: Claude Code's tool names, ACP's permission kinds and routes, and Codex's
/// app-server, which asks only about commands. Muse's kinds are not mapped to a Role's.
pub fn tool_kind(runtime_id: &str, tool_name: &str) -> Option<tervin_core::ToolKind> {
    match runtime_id {
        crate::claude::RUNTIME_ID => crate::claude::tool_kind(tool_name),
        "codex" => (tool_name == "shell").then_some(tervin_core::ToolKind::Shell),
        crate::muse::RUNTIME_ID => None,
        // Every other runtime that asks Tervin is an ACP agent.
        _ => crate::acp::tool_kind(tool_name),
    }
}

/// A strict Role is never launched where nothing would hold the Thread to it.
pub(crate) fn no_gate_for_the_role(runtime: &str, why: &str) -> RuntimeError {
    RuntimeError::Unsupported {
        runtime: runtime.into(),
        feature: format!(
            "a Role that asks or only plans here: {why} Choose a Role held as the rules say, \
             or launch it another way."
        ),
    }
}

/// A launch of a Task with a token limit that nothing here would hold it to (#111).
pub(crate) fn no_gate_for_the_limit(runtime: &str, why: &str) -> RuntimeError {
    RuntimeError::Unsupported {
        runtime: runtime.into(),
        feature: format!(
            "a Task with a token limit here: {why} Take the limit off the Task, or launch it \
             another way."
        ),
    }
}

/// One answer a runtime took, as it was sent (spec 032 US5).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TakenAnswer {
    pub question_id: String,
    /// The question's words, as they were asked.
    pub question: String,
    /// The labels chosen.
    pub answers: Vec<String>,
}

fn no_questions(what: &str) -> RuntimeError {
    RuntimeError::Unsupported {
        runtime: "This runtime".into(),
        feature: format!("{what}: this runtime asks no questions"),
    }
}

pub struct LaunchedSession {
    pub session: Box<dyn AgentSession>,
    pub events: mpsc::UnboundedReceiver<TervinEvent>,
}

/// The raw bodies a session has sent, held until the event that points at each arrives.
///
/// The consumer's half of [`AgentSession::take_raw_stream`]: the host's event pump pairs each
/// event with its body through this, so the rule can be driven without a window.
#[derive(Default)]
pub struct RawBodies(std::collections::HashMap<String, String>);

impl RawBodies {
    /// The body `event` points at, or `None` where it points at none or it never came.
    ///
    /// Read from `raws` only as far as that body. Every runtime sends a payload before the
    /// event that references it, so it is already queued, and what lies past it belongs to
    /// events not here yet. Draining the whole queue instead held a burst's bodies here,
    /// and the cap below then dropped all but the first (#203). Read on the way past rather
    /// than by a task of its own, which would race the event it belongs to.
    pub fn take(
        &mut self,
        raws: &mut mpsc::UnboundedReceiver<(String, String)>,
        event: &TervinEvent,
    ) -> Option<String> {
        let wanted = &event.raw.as_ref()?.pointer;
        if let Some(body) = self.0.remove(wanted) {
            return Some(body);
        }
        while let Ok((pointer, body)) = raws.try_recv() {
            if &pointer == wanted {
                return Some(body);
            }
            // What is read past was sent ahead of a body an event has now claimed: one a
            // producer published ahead of its neighbour's, claimed next, or one whose event
            // never came. Capped, because the second kind would otherwise grow for the life
            // of the session.
            if self.0.len() >= 64 {
                self.0.clear();
            }
            self.0.insert(pointer, body);
        }
        None
    }
}

/// Where a prompt from the composer goes: into the running turn where the session says it
/// can steer one, and otherwise to [`AgentSession::send_input`] as today (spec 030 FR-001).
///
/// The one place this is decided, so no host is handed a steer it did not declare. A turn
/// that ends between the check and the call is the host's to refuse in its own words.
pub async fn dispatch_prompt(
    session: &dyn AgentSession,
    content: String,
    attachments: Vec<Attachment>,
) -> Result<Sent> {
    let steers = matches!(
        session.capabilities().steer,
        tervin_core::CapabilityLevel::Supported | tervin_core::CapabilityLevel::Partial { .. }
    );
    if steers && session.turn_active() {
        session.steer(content, attachments).await
    } else {
        session.send_input(content, attachments).await
    }
}

/// A running agent session.
#[async_trait]
pub trait AgentSession: Send + Sync {
    /// Send another turn of input.
    ///
    /// Refusals come first and are `Dispatch { NotSent }` with no event emitted; then the one
    /// `user.prompted` is emitted and the bytes written, and a failure from there is
    /// `Dispatch { PossiblySent }`.
    async fn send_input(&self, content: String, attachments: Vec<Attachment>) -> Result<Sent>;

    /// Put a prompt into the turn that is running now, where the host takes one (spec 030
    /// FR-001).
    ///
    /// The default refuses before anything is sent, in the adapter's own words for its
    /// `steer` capability: a host that cannot steer is never handed a prompt under that name.
    async fn steer(&self, _content: String, _attachments: Vec<Attachment>) -> Result<Sent> {
        let reason = self
            .capabilities()
            .steer
            .note()
            .map(String::from)
            .unwrap_or_else(|| "this runtime cannot steer a running turn".into());
        Err(RuntimeError::not_sent(RuntimeError::Protocol(reason)))
    }

    /// Ask the agent to replace the earlier part of its conversation with a summary of its own, by
    /// the way its host has for that (#1017). `Ok` is that it was asked: that it happened is the
    /// agent's to report. The default refuses in the words of the `compact` capability.
    async fn compact(&self) -> Result<()> {
        let reason = self.capabilities().compact.note().map(String::from);
        let reason = reason.unwrap_or_else(|| "this runtime cannot shorten a conversation".into());
        Err(RuntimeError::not_sent(RuntimeError::Protocol(reason)))
    }

    /// Ask the agent to stop what it is doing.
    async fn interrupt(&self) -> Result<()>;

    /// Change the permission mode mid-session, where the runtime allows it.
    async fn set_permission_mode(&self, mode: &str) -> Result<()>;

    fn session_metadata(&self) -> SessionMetadata;

    fn permissions(&self) -> PermissionState;

    fn diagnostics(&self) -> Vec<RuntimeDiagnostic>;

    /// Capabilities as now known, after any live probing.
    fn capabilities(&self) -> Capabilities;

    /// The tokens this session has used by the runtime's own count, cached ones included, or
    /// `None` while it has reported none (#111).
    fn tokens_used(&self) -> Option<u64> {
        None
    }

    /// True while the underlying process is alive.
    fn is_running(&self) -> bool;

    /// True when another prompt belongs to *this* session rather than to a new Thread.
    ///
    /// Separate from `is_running` because the two only coincide for a runtime whose
    /// session is a process held open for the whole conversation. Codex's is not: each
    /// turn is its own `codex exec resume`, so `is_running` is false for the entire gap
    /// between two turns of a perfectly resumable session. A composer that asked
    /// `is_running` there started a *new* Thread for every prompt after the first, and
    /// the Deck filled with one-turn Threads that each looked like separate work.
    ///
    /// The default is liveness, which is the right answer wherever the session is the
    /// process.
    fn accepts_input(&self) -> bool {
        self.is_running()
    }

    /// True when one turn is in flight *and* a second prompt would be refused for it, or,
    /// on a runtime that declares `steer`, would be steered into it by [`dispatch_prompt`].
    ///
    /// This is the narrow question "would `send_input` refuse right now", not the broad
    /// one "is the agent working" — `ThreadState` answers that from the event stream,
    /// and the two differ on purpose. Claude has no turn boundary of its own: a prompt
    /// sent mid-answer is written onto the same stdin and joins the conversation, so
    /// nothing is refused and this stays false while the agent works. The runtimes that
    /// do refuse report it here, so the limit can be shown before it is met instead of
    /// arriving as a protocol error after.
    fn turn_active(&self) -> bool {
        false
    }

    /// True while the agent is at work on a turn, whether or not a second prompt would be refused
    /// for it: what copying or shortening a conversation must not happen in (#1017).
    fn mid_turn(&self) -> bool {
        self.turn_active()
    }

    /// How many commands or subagents it said go on between turns; 0 where a runtime does not say.
    fn background_tasks(&self) -> usize {
        0
    }

    /// The agent's process on this machine, for a caller that must know what outlives it. `None`
    /// where there is none, or the runtime does not name it.
    fn process_id(&self) -> Option<u32> {
        None
    }

    /// The raw payloads behind this session's events, if the runtime keeps them.
    ///
    /// Handed out once, like the event stream, because there is one consumer. Events
    /// already carry a pointer to what the runtime actually said; without someone
    /// draining this, that pointer names a body nobody saved, and the question "what
    /// did the runtime actually send?" has no answer at the moment it is asked.
    ///
    /// A runtime with nothing to offer returns `None` and its events simply carry no
    /// pointers.
    fn take_raw_stream(&self) -> Option<mpsc::UnboundedReceiver<(String, String)>> {
        None
    }

    /// The words of a question this session can still pass an answer to, or why it cannot. The
    /// default refuses, so a runtime that takes no answer is never drawn as taking one.
    fn open_question(&self, _question_id: &str) -> Result<String> {
        Err(no_questions("answering a question"))
    }

    /// Answer one question the runtime asked, from a person's press (spec 003 FR-010).
    ///
    /// `answers` are the labels of the options chosen, as the question offered them. What comes
    /// back is every answer the runtime took by this call, which can be none, where it takes the
    /// questions it asked together only together, or more than this one. The default refuses: a
    /// runtime that asks nothing has nothing to answer.
    async fn answer_question(
        &self,
        _question_id: &str,
        _answers: Vec<String>,
    ) -> Result<Vec<TakenAnswer>> {
        Err(no_questions("answering a question"))
    }

    /// The person started interacting with a question's card: focus moved into it, a key
    /// or a pointer was pressed in it. Never sent on display (review round 2's
    /// correction). The default refuses, as [`Self::answer_question`]'s does.
    async fn question_engaged(&self, _question_id: &str) -> Result<()> {
        Err(no_questions("a report that a question was engaged"))
    }

    /// The agent's own process, where it is held so it can outlive this one (#911). `None` is
    /// every session that ends with the window, whatever its launch asked for.
    fn held(&self) -> Option<crate::hold::Process> {
        None
    }

    /// Stop reading and answering a held agent, and say what the next window needs. From here
    /// nothing more is sent to it unless it is shut down, and [`Self::take_raw_stream`] and the events end. An error
    /// leaves the agent to be shut down, as one that was never held is.
    async fn detach(&self) -> Result<HeldState> {
        Err(not_held("This runtime"))
    }

    /// Let go of a detached agent, with `host` kept beside its state for whoever takes it back.
    /// `false` where its holder did not answer, which may still have taken it. An error is a
    /// hand-over known not to have been taken, whose agent is to be shut down.
    async fn hand_over(&self, _held: HeldState, _host: serde_json::Value) -> Result<bool> {
        Err(not_held("This runtime"))
    }

    /// Request that the session end. Completion need not mean the child was reaped.
    async fn shutdown(&self) -> Result<()>;

    /// End the session and observe its child process, if any, being reaped.
    /// Cleanup callers must not infer this stronger guarantee from a liveness bit.
    /// ACP, Claude Code, Codex and Muse implement observed termination. The conversational
    /// local model keeps this unsupported default and cannot launch a Board Task.
    async fn shutdown_and_wait(&self) -> Result<()> {
        Err(RuntimeError::Unsupported {
            runtime: "This runtime".into(),
            feature: "observed process termination; stop and reconcile its Thread before cleanup"
                .into(),
        })
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn picked_text_reaches_the_agent_byte_for_byte() {
        let picked: Attachment = serde_json::from_value(serde_json::json!({
            "kind": "text", "label": "commit 3f2a91c", "text": "a\n```\nb", "name": "window only",
        }))
        .unwrap();
        assert_eq!(picked.to_prompt_text().as_deref(), Some("a\n```\nb"));
        assert_eq!(picked.describe(), "commit 3f2a91c");
        let second = Attachment::Text {
            label: "b".into(),
            text: "sécond 🦀".into(),
        };
        let one = with_attachments("why?".into(), &[picked, second]).unwrap();
        assert_eq!(one.text, "a\n```\nb\n\nsécond 🦀\n\nwhy?");
        // In characters: a count of bytes or of UTF-16 units would end inside "why?".
        assert_eq!(
            one.text.chars().skip(one.attached).collect::<String>(),
            "why?"
        );
        assert_eq!(with_attachments("why?".into(), &[]).unwrap().attached, 0);
    }

    #[test]
    fn each_host_is_classified_by_its_own_words() {
        use tervin_core::ToolKind::*;
        for (runtime, name, kind) in [
            (crate::claude::RUNTIME_ID, "Write", Some(Edit)),
            (crate::claude::RUNTIME_ID, "mcp__x__y", Some(Mcp)),
            (crate::claude::RUNTIME_ID, "edit", None),
            ("codex", "shell", Some(Shell)),
            ("codex", "Write", None),
            ("gemini", "execute", Some(Shell)),
            ("gemini", "read", Some(Read)),
            ("gemini", "search", Some(Read)),
            ("gemini", "edit", Some(Edit)),
            ("gemini", "delete", Some(Edit)),
            ("gemini", "move", Some(Edit)),
            ("gemini", "fs/write_text_file", Some(Edit)),
            ("gemini", "fetch", Some(Web)),
            ("gemini", "think", None),
            ("gemini", "other", None),
            ("gemini", "Write", None),
            (crate::muse::RUNTIME_ID, "shell", None),
        ] {
            assert_eq!(tool_kind(runtime, name), kind, "{runtime} {name}");
        }
    }

    use super::*;

    fn efforts(values: &[&str]) -> Vec<LaunchChoice> {
        values.iter().map(|v| LaunchChoice::new(*v, *v)).collect()
    }

    #[test]
    fn a_named_model_must_be_offered_or_configured() {
        let options = LaunchOptions {
            models: vec![LaunchChoice::new("listed", "Listed")],
            ..Default::default()
        };
        assert_eq!(options.choice_refusal(None, Some("listed"), None), None);
        assert_eq!(
            options.choice_refusal(None, Some("unlisted"), None),
            Some("Choose a model offered by this profile.")
        );
        assert_eq!(
            options.choice_refusal(Some("unlisted"), Some("unlisted"), None),
            None,
            "the profile's own model is authorised without a catalogue row"
        );
        assert_eq!(
            options.choice_refusal(Some("other"), Some("unlisted"), None),
            Some("Choose a model offered by this profile.")
        );
    }

    #[test]
    fn an_effort_takes_the_models_own_list_before_the_runtimes() {
        let options = LaunchOptions {
            models: vec![
                LaunchChoice::new("own", "Own").with_efforts(efforts(&["", "low"])),
                LaunchChoice::new("bare", "Bare"),
            ],
            efforts: efforts(&["", "high"]),
            ..Default::default()
        };
        let refused = Some("Choose an effort offered by this model.");
        assert_eq!(options.choice_refusal(None, Some("own"), Some("low")), None);
        assert_eq!(
            options.choice_refusal(None, Some("own"), Some("high")),
            refused,
            "a model with its own list does not inherit the runtime's"
        );
        assert_eq!(
            options.choice_refusal(None, Some("bare"), Some("high")),
            None
        );
        assert_eq!(
            options.choice_refusal(None, Some("bare"), Some("low")),
            refused
        );
        assert_eq!(
            options.choice_refusal(Some("configured"), Some("configured"), Some("high")),
            None,
            "a configured model with no row takes the runtime's list"
        );
        assert_eq!(
            options.choice_refusal(None, Some("own"), Some("LOW")),
            refused
        );
        assert_eq!(
            options.choice_refusal(None, Some("own"), Some(" low ")),
            refused
        );
        assert_eq!(options.choice_refusal(None, None, Some("low")), refused);
    }

    #[test]
    fn none_is_never_refused_here() {
        let options = LaunchOptions::default();
        assert_eq!(options.choice_refusal(None, None, None), None);
        assert_eq!(options.choice_refusal(Some("m"), None, None), None);
    }

    #[test]
    fn a_launch_config_written_before_isolation_existed_reads_as_a_worktree_launch() {
        let mut written = serde_json::to_value(LaunchConfig::new(ThreadId::new(), "/tmp"))
            .expect("a launch config serialises");
        written
            .as_object_mut()
            .expect("a launch config is an object")
            .remove("isolation");
        let read: LaunchConfig =
            serde_json::from_value(written).expect("a config with no isolation key still reads");
        assert_eq!(read.isolation, tervin_core::Isolation::Worktree);
    }

    #[tokio::test]
    async fn an_allocated_port_overrides_both_profile_names_in_the_child() {
        let mut config = LaunchConfig::new(ThreadId::new(), "/tmp");
        config.env = vec![
            ("PORT".into(), "old-port".into()),
            ("TERVIN_PORT".into(), String::new()),
            ("KEEP".into(), "profile".into()),
            ("REMOVE".into(), String::new()),
        ];
        let config = config.with_port(Some(54321));
        let output = port_environment(&config).await;
        assert_eq!(
            output, "54321\n54321\nprofile\nabsent\n",
            "both port names must reach the child, preserving other profile edits"
        );
    }

    #[test]
    fn the_agent_marker_is_written_after_the_profiles_environment() {
        for profile in ["x", ""] {
            let mut config = LaunchConfig::new(ThreadId::new(), "/tmp");
            config.env = vec![
                ("TERVIN_AGENT".into(), profile.into()),
                ("KEEP".into(), "profile".into()),
            ];
            let config = config.with_agent_marker("claude-code");
            assert_eq!(
                config.env,
                vec![
                    ("KEEP".into(), "profile".into()),
                    ("TERVIN_AGENT".into(), "claude-code".into()),
                ],
                "a profile's TERVIN_AGENT={profile:?} must not survive the marker"
            );
        }
    }

    #[tokio::test]
    async fn a_child_spawned_through_apply_env_prints_the_runtime_id() {
        let config = LaunchConfig::new(ThreadId::new(), "/tmp").with_agent_marker("claude-code");
        let mut command = tokio::process::Command::new("/bin/sh");
        command
            .env_clear()
            .env("TERVIN_AGENT", "inherited")
            .args(["-c", "printf %s \"$TERVIN_AGENT\""]);
        apply_env(&mut command, &config.env);
        let output = command.output().await.unwrap();
        assert_eq!(String::from_utf8(output.stdout).unwrap(), "claude-code");
    }

    #[tokio::test]
    async fn no_allocation_adds_no_pairs_and_leaves_inherited_ports_alone() {
        let mut config = LaunchConfig::new(ThreadId::new(), "/tmp");
        config.env = vec![
            ("KEEP".into(), "profile".into()),
            ("REMOVE".into(), String::new()),
        ];
        let original = config.env.clone();
        let config = config.with_port(None);
        assert_eq!(config.env, original, "no allocation must add no pairs");
        assert_eq!(
            port_environment(&config).await,
            "inherited-port\ninherited-tervin-port\nprofile\nabsent\n",
            "no allocation must not remove inherited ports"
        );
    }

    async fn port_environment(config: &LaunchConfig) -> String {
        let mut command = tokio::process::Command::new("/bin/sh");
        // Seed only this child, never the test runner's process-global environment.
        command
            .env_clear()
            .env("PORT", "inherited-port")
            .env("TERVIN_PORT", "inherited-tervin-port")
            .env("REMOVE", "inherited")
            .args([
                "-c",
                "printf '%s\\n' \"$PORT\" \"$TERVIN_PORT\" \"${KEEP-absent}\" \"${REMOVE-absent}\"",
            ]);
        apply_env(&mut command, &config.env);
        let output = command.output().await.unwrap();
        assert!(output.status.success(), "environment fixture must run");
        String::from_utf8(output.stdout).unwrap()
    }

    #[test]
    fn an_empty_value_removes_a_variable_rather_than_emptying_it() {
        // The bug this guards against cost a real session: a profile clears
        // `CLAUDE_CONFIG_DIR` so an ambient value cannot decide which account runs,
        // but setting it to "" is an empty *path*, not absence — and the runtime
        // silently used the wrong account.
        let mut command = tokio::process::Command::new("/usr/bin/env");
        apply_env(
            &mut command,
            &[
                ("KEEP".to_string(), "value".to_string()),
                ("DROP".to_string(), String::new()),
            ],
        );

        let std_command = command.as_std();
        let envs: Vec<(String, Option<String>)> = std_command
            .get_envs()
            .map(|(k, v)| {
                (
                    k.to_string_lossy().to_string(),
                    v.map(|v| v.to_string_lossy().to_string()),
                )
            })
            .collect();

        assert!(
            envs.contains(&("KEEP".to_string(), Some("value".to_string()))),
            "{envs:?}"
        );
        // `None` is a removal. `Some("")` would be the bug.
        assert!(
            envs.contains(&("DROP".to_string(), None)),
            "an empty value must remove the variable, got {envs:?}"
        );
    }

    #[test]
    fn a_launch_config_starts_with_no_binary_override_and_no_extra_args() {
        let config = LaunchConfig::new(tervin_core::ThreadId::new(), "/tmp");
        assert!(config.binary.is_none());
        assert!(config.extra_args.is_empty());
        assert!(config.offered_mcp.is_none());
    }

    /// A session of a runtime that asks nothing, with every required method unreached.
    struct Silent;

    #[async_trait]
    impl AgentSession for Silent {
        async fn send_input(&self, _: String, _: Vec<Attachment>) -> Result<Sent> {
            unreachable!()
        }
        async fn interrupt(&self) -> Result<()> {
            unreachable!()
        }
        async fn set_permission_mode(&self, _: &str) -> Result<()> {
            unreachable!()
        }
        fn session_metadata(&self) -> SessionMetadata {
            unreachable!()
        }
        fn permissions(&self) -> PermissionState {
            unreachable!()
        }
        fn diagnostics(&self) -> Vec<RuntimeDiagnostic> {
            unreachable!()
        }
        fn capabilities(&self) -> Capabilities {
            unreachable!()
        }
        fn is_running(&self) -> bool {
            unreachable!()
        }
        async fn shutdown(&self) -> Result<()> {
            unreachable!()
        }
    }

    #[tokio::test]
    async fn a_runtime_without_questions_refuses_an_answer_and_an_engagement_and_says_so() {
        for refused in [
            Silent.open_question("u-1/q-1").map(drop),
            Silent
                .answer_question("u-1/q-1", vec!["yes".into()])
                .await
                .map(drop),
            Silent.question_engaged("u-1/q-1").await,
        ] {
            let said = refused.unwrap_err().to_string();
            assert!(said.contains("this runtime asks no questions"), "{said}");
        }
    }

    #[tokio::test]
    async fn a_runtime_that_reads_models_in_discovery_refuses_read_models() {
        let refused = crate::codex::CodexRuntime::new().read_models().await;
        assert_eq!(
            refused,
            Err("this runtime's models are read during discovery".to_string())
        );
    }

    #[test]
    fn a_bypass_mode_is_recognised_however_an_agent_spells_it() {
        // The spellings are not hypothetical: `bypassPermissions` is Claude Code's,
        // and an ACP agent naming the same thing is under no obligation to match it.
        for spelling in [
            "bypassPermissions",
            "bypass-permissions",
            "bypass_all",
            "BYPASS",
            " bypass ",
        ] {
            assert!(
                SessionMode::new(spelling, "Whatever").is_bypass(),
                "`{spelling}` offers to turn every check off and must not be offered"
            );
        }

        // The display name is the half the user actually reads, so it counts too.
        assert!(SessionMode::new("yolo", "Bypass permissions").is_bypass());

        // And a mode that merely mentions bypassing something is a different claim:
        // the prefix is the test, so the ordinary modes survive it.
        for kept in [
            "plan",
            "auto",
            "acceptEdits",
            "manual",
            "default",
            "careful",
        ] {
            assert!(!SessionMode::new(kept, kept).is_bypass(), "{kept}");
        }
        assert!(!SessionMode::new("hooks", "Skip the bypass warning").is_bypass());
    }

    #[test]
    fn a_binary_found_on_either_path_is_observed_and_could_not_check_keeps_its_reason() {
        use tervin_core::binaries::Located;
        let reason = "the login shell did not answer within 2s".to_string();
        assert_eq!(
            Presence::from(&Located::OnPath("/usr/bin/agent".into())),
            Presence::Observed
        );
        assert_eq!(
            Presence::from(&Located::OnLoginPath("/opt/bin/agent".into())),
            Presence::Observed,
            "a binary only the login shell reaches is still a binary a spawn uses"
        );
        assert_eq!(Presence::from(&Located::NotInstalled), Presence::Absent);
        assert_eq!(
            Presence::from(&Located::Unproven {
                reason: reason.clone()
            }),
            Presence::Unproven { reason },
            "could not check must never arrive as absent"
        );
    }

    #[test]
    fn could_not_check_and_absent_are_different_values_on_the_wire() {
        let reason = "the login shell did not answer".to_string();
        for (presence, wire) in [
            (Presence::Observed, serde_json::json!({"kind": "observed"})),
            (Presence::Absent, serde_json::json!({"kind": "absent"})),
            (
                Presence::Unproven {
                    reason: reason.clone(),
                },
                serde_json::json!({"kind": "unproven", "reason": reason}),
            ),
        ] {
            assert_eq!(serde_json::to_value(&presence).unwrap(), wire);
            assert_eq!(serde_json::from_value::<Presence>(wire).unwrap(), presence);
        }
    }
}

#[cfg(test)]
mod form_checks {
    use super::*;
    use serde_json::json;

    fn field(name: &str, label: Option<&str>, kind: FormFieldKind, required: bool) -> FormField {
        FormField {
            name: name.into(),
            label: label.map(Into::into),
            kind,
            required,
        }
    }

    #[test]
    fn a_field_that_asks_for_a_secret_by_name_or_label_is_refused() {
        for name in [
            "pin",
            "user_pin",
            "otp",
            "credential",
            "passcode",
            "apikey",
            "2fa_code",
        ] {
            let one = [field(name, None, FormFieldKind::String, false)];
            assert!(check_form(&one).unwrap_err().contains(name), "{name}");
        }
        let labelled = [field(
            "value",
            Some("Password"),
            FormFieldKind::String,
            false,
        )];
        assert!(check_form(&labelled).is_err());
        let fine = [field(
            "spinner",
            Some("Pinned branch"),
            FormFieldKind::String,
            false,
        )];
        assert!(check_form(&fine).is_ok(), "pin inside a word is not a PIN");
    }

    #[test]
    fn a_form_is_bounded_in_fields_options_and_answers() {
        let many: Vec<_> = (0..13)
            .map(|i| field(&format!("f{i}"), None, FormFieldKind::Boolean, false))
            .collect();
        assert!(check_form(&many).unwrap_err().contains("12"));
        let options = (0..51).map(|i| format!("o{i}")).collect();
        let wide = [field("mode", None, FormFieldKind::OneOf { options }, false)];
        assert!(check_form(&wide).unwrap_err().contains("50"));
        let long = [field("note", None, FormFieldKind::String, false)];
        let mut values = serde_json::Map::new();
        values.insert("note".into(), json!("x".repeat(2001)));
        assert!(FormReply::Answered(values)
            .check(&long)
            .unwrap_err()
            .contains("2000"));
    }

    #[test]
    fn an_answer_without_a_required_field_or_with_a_fraction_for_a_whole_number_is_refused() {
        let fields = [
            field("branch", None, FormFieldKind::String, true),
            field("depth", None, FormFieldKind::Integer, false),
        ];
        let mut values = serde_json::Map::new();
        values.insert("depth".into(), json!(2));
        assert!(FormReply::Answered(values.clone())
            .check(&fields)
            .unwrap_err()
            .contains("branch"));
        values.insert("branch".into(), json!("main"));
        values.insert("depth".into(), json!(2.5));
        assert!(FormReply::Answered(values).check(&fields).is_err());
    }
}
