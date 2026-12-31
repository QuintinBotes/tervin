//! Muse Code, over the Muse Session Protocol (spec 003).
//!
//! Discovery, the declarations, and [`MuseRuntime`], which holds one `muse serve` per
//! Thread over its stdio. The registry starts it on [`GATING_PROFILE`]. A runtime given no
//! profile refuses every launch, because a session started on the host's default starts where
//! an AI answers, or on `:unrestricted`. Tests start it on a profile they name.
//!
//! `~/.local/bin/muse` is a launcher script that checks for an update on every
//! invocation, with `curl` in the background, unless `MUSE_NO_AUTO_UPDATE=1`
//! (`specs/003-muse-runtime/research.md` R1). [`NO_AUTO_UPDATE`] is set on every spawn
//! here, so nothing Tervin starts reaches the network on the launcher's account.

pub mod normalize;
pub mod project_files;
pub mod protocol;

use crate::path::Located;
use crate::runtime::{
    AgentRuntime, AgentSession, Attachment, Discovery, LaunchConfig, LaunchedSession, OneText,
    PermissionArbiter, PermissionState, Result, RuntimeDiagnostic, RuntimeError, Sent,
    SessionMetadata, TakenAnswer,
};
use async_trait::async_trait;
use normalize::MuseNormalizer;
use parking_lot::Mutex;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::Path;
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tervin_core::events::Severity;
use tervin_core::{AgentIdentity, Capabilities, CapabilityLevel, EventPayload, TervinEvent, Tier};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;
use tokio::sync::{mpsc, oneshot};

pub const RUNTIME_ID: &str = "muse";
pub const DISPLAY_NAME: &str = "Muse Code";
pub(crate) const BINARY: &str = "muse";

/// The variable the launcher reads before it checks for an update (research R1).
pub const NO_AUTO_UPDATE: (&str, &str) = ("MUSE_NO_AUTO_UPDATE", "1");

/// The permission profile every session the app starts names.
///
/// What was seen is one thing: on Muse Code 1.5.5, on this profile, one shell command was put
/// to Tervin, refused and credited, and did not run (spec 003 research R12). Muse's own words
/// for the profile leave other stages unasked, workspace edits among them, so nothing here or
/// in the interface says that everything is asked.
pub const GATING_PROFILE: &str = ":ask-me";

/// How long `muse --version` gets. The ACP adapter's bound for the same probe: the
/// answer is a printed constant, and five seconds is a binary that is not answering.
const VERSION_TIMEOUT: Duration = Duration::from_secs(5);

/// What `muse --version` says: `Muse Code 1.5.5 (1.5.5-R11585.1)`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MuseVersion {
    /// `1.5.5`.
    pub version: String,
    /// `1.5.5-R11585.1`, the release the launcher runs.
    pub build: String,
}

/// Read Muse Code's version line, or `None` when the text is not one.
pub fn parse_version(stdout: &str) -> Option<MuseVersion> {
    let rest = stdout.lines().next()?.trim().strip_prefix("Muse Code ")?;
    let (version, build) = rest.split_once(" (")?;
    let build = build.strip_suffix(')')?;
    (!version.is_empty() && !build.is_empty()).then(|| MuseVersion {
        version: version.to_string(),
        build: build.to_string(),
    })
}

/// `<program> --version`, with the launcher's update check off.
async fn version_text(program: &str) -> std::result::Result<String, String> {
    let run = Command::new(program)
        .arg("--version")
        .env(NO_AUTO_UPDATE.0, NO_AUTO_UPDATE.1)
        .stdin(Stdio::null())
        .output();
    let out = tokio::time::timeout(VERSION_TIMEOUT, run)
        .await
        .map_err(|_| {
            format!(
                "`muse --version` did not answer within {}s.",
                VERSION_TIMEOUT.as_secs()
            )
        })?
        .map_err(|e| format!("`muse --version` could not start: {e}."))?;
    if !out.status.success() {
        return Err(format!("`muse --version` failed ({}).", out.status));
    }
    Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

/// What is installed, found by the one PATH resolution every adapter uses.
pub async fn discover() -> Discovery {
    discovery_for(crate::path::locate(BINARY)).await
}

async fn discovery_for(located: Located) -> Discovery {
    // `Located` owns the wording for absent, unestablished and found-elsewhere, so this
    // adapter cannot say "not installed" where the login shell never answered.
    let mut notes: Vec<String> = located.note(BINARY).into_iter().collect();
    let path = located.path().map(|p| p.display().to_string());
    let mut version = None;
    if let Some(program) = &path {
        match version_text(program).await {
            Ok(text) => match parse_version(&text) {
                Some(found) => {
                    notes.push(format!("`muse --version` answered: {text}"));
                    version = Some(found.version);
                }
                // Another program can answer to the name; a binary is Muse Code only
                // when it says so. A wrapper that passes `--version` through still
                // passes this, which only the path above can show (research R1).
                None => notes.push(format!(
                    "The `muse` at {program} answered `--version` with \"{text}\", which \
                     is not Muse Code's answer, so Tervin does not treat it as Muse Code."
                )),
            },
            Err(why) => notes.push(why),
        }
    }
    Discovery {
        // A `muse` that is not Muse Code is still a binary found: `available` says which.
        presence: crate::runtime::Presence::from(&located),
        checked_at: crate::runtime::checked_now(),
        runtime_id: RUNTIME_ID.to_string(),
        display_name: DISPLAY_NAME.to_string(),
        available: version.is_some(),
        version,
        path,
        notes,
        capabilities: capabilities(),
        endpoint: None,
    }
}

/// What the adapter can do, each gap with its reason (spec FR-004).
///
/// Nothing is `Supported` before a session: the gate was seen to hold for one command on one
/// version (research R12), which is no claim about the next session, so the bridge rises in
/// the session that shows it. Each other note names what has not been seen.
pub fn capabilities() -> Capabilities {
    let unobserved = |what: &str| {
        CapabilityLevel::partial(format!(
            "{what} Not yet observed in a Muse Thread in Tervin."
        ))
    };
    Capabilities {
        tier: Tier::Structured,
        plan_mode: CapabilityLevel::unsupported(
            "MSP has no plan mode; a plan is the Task's on the Board.",
        ),
        resume: unobserved(
            "Muse keeps sessions on disk and `session/resume` re-issues requests left pending.",
        ),
        fork: CapabilityLevel::unsupported(
            "Tervin has not seen Muse Code copy a conversation. \
             Use Copy context bundle in the Thread's menu and paste it into a new Thread.",
        ),
        compact: CapabilityLevel::unsupported(
            "Tervin knows of no Muse Code request that shortens a conversation. Use Copy context \
             bundle in the Thread's menu and paste it into a new Thread.",
        ),
        hold: CapabilityLevel::unsupported(
            "Tervin keeps only Codex and Claude Code running when it closes, not Muse Code yet. Resume the Thread \
             when you open Tervin again.",
        ),
        tool_events: unobserved("Muse reports each tool call as a transcript item."),
        file_edits: unobserved("Muse reports each file change as an item's patch summary."),
        native_permission_bridge: CapabilityLevel::partial(
            "Muse asks Tervin through approval/request; unproven until the first request is \
             answered in this session. Seen so far: one refused shell command, on Muse Code \
             1.5.5. Muse's profile can let it edit files in the workspace without asking, and \
             its own saved rules and its approval judge can settle a request; those are Muse's \
             decisions, not Tervin's.",
        ),
        mcp: unobserved("MCP servers are passed when the session starts."),
        hooks: unobserved(
            "Muse reports its own hooks as hookRun items; Tervin adds none of its own.",
        ),
        subagents: unobserved("Muse reports a subagent as an item with its own session."),
        reasoning_text: unobserved("Muse streams reasoning as items."),
        image_input: CapabilityLevel::unsupported(
            "Tervin does not send Muse an image yet. Name the file's path in the prompt instead.",
        ),
        cost_reporting: unobserved(
            "Muse reports tokens for each model call. Every model in this install's catalogue \
             has no price, so Tervin would show tokens and never derive money.",
        ),
        model_selection: unobserved(
            "The list is Muse's own `model/list`; the model a Thread runs is the one Muse \
             reports, not the one asked for.",
        ),
        remote_execution: CapabilityLevel::unsupported(
            "One `muse serve` per Thread on this machine; the `--listen` daemon is not used.",
        ),
        multi_turn: unobserved("One `muse serve` stays open for the whole Thread."),
        concurrent_turns: unobserved(
            "Muse queues a prompt sent while a turn runs (`ifBusy: queue`).",
        ),
        steer: unobserved(
            "A prompt sent from the composer while a turn runs goes into that turn with \
             `turn/steer`, naming the turn. Raised for the session once Muse reports the \
             prompt as steered.",
        ),
        channel_relay: CapabilityLevel::unsupported(
            "Tervin relays no Muse approval request to another channel. Answer it in this window.",
        ),
        skills: crate::skills::capability(RUNTIME_ID),
        interrupt: unobserved("MSP has `turn/interrupt`."),
    }
}

/// How long `initialize` and `session/start` may take together. An echo host answered
/// both in under a second on this machine (research R9); one that has not answered in
/// thirty is not starting.
const START_TIMEOUT: Duration = Duration::from_secs(30);

/// How long a command is given to be admitted. Every MSP command acknowledges before the
/// model is consulted (`CommandAcceptedResult`), so past this the host is not reading.
const REQUEST_TIMEOUT: Duration = Duration::from_secs(60);

/// How long one write to stdin may take. A line is a few hundred bytes into a pipe; past
/// this nothing is reading, and a write that never returns would hold every later one.
const WRITE_TIMEOUT: Duration = Duration::from_secs(5);

/// How long the host has to exit after its stdin closes before it is killed. The echo
/// host recorded its exit reason and exited at once (research R9).
const SHUTDOWN_GRACE: Duration = Duration::from_secs(3);

/// stderr lines and notes kept as diagnostics; the bound the Codex adapter uses.
const MAX_DIAGNOSTICS: usize = 40;

/// Whether a profile runs Muse Code: by the adapter it names, or by its program's name under any
/// other, as `isolation::container_hold` reads Claude Code.
pub fn runs(runtime_id: &str, binary: &str) -> bool {
    runtime_id == RUNTIME_ID
        || std::path::Path::new(binary)
            .file_name()
            .is_some_and(|name| name == BINARY)
}

/// Flags a profile's arguments may not carry onto a Muse spawn, each because it removes
/// what the gate or the record depends on: the sandbox, shell or write limits, the
/// durable session a parked request lives in, the single stdio client, the approval
/// prompts, or workspace trust, which only [`AskTrust`]'s answer may pass (spec US4.2). `-c` sets any
/// one of Muse's settings, those among them, so it is refused whole (research R11).
const REFUSED_FLAGS: [&str; 19] = [
    "--disable-sandbox",
    "--disable-shell",
    "--disable-write",
    "--no-session-log",
    "--listen",
    "--join",
    "--yolo",
    "--disable-approval",
    "--approval-mode",
    "--approval-judge",
    "--permission-profile",
    "--trust-workspace",
    "--allow-workspace-trust",
    "--allow-session-posture",
    "--per-session",
    "--enable-attach",
    "--sandbox-network",
    "--config",
    "-c",
];

/// How long the person's model read may take, start to answer. Three starts of the echo
/// host under the seatbelt answered `initialize` and `model/list` in 0.27 to 0.69 s on
/// this machine (research R10); ten seconds is fifteen times the slowest.
const MODELS_BUDGET: Duration = Duration::from_secs(10);

/// Said where the picker would be while nobody has pressed the read.
const MODELS_UNREAD: &str = "Muse's models have not been read since Tervin started. Read them in \
    Settings, Agent tools, Model providers. Until then a launch uses the model its profile names.";

/// Whether the person agreed to what a project brings for Muse to load: the digest of
/// [`project_files::read`] they agreed to, or why the session starts untrusted.
///
/// Asked just before every spawn with the folder Muse is started in and, for a resume, the
/// session. The app's to answer, so nothing in a [`LaunchConfig`] can.
pub type AskTrust =
    Arc<dyn Fn(&Path, Option<&str>) -> std::result::Result<String, String> + Send + Sync>;

/// Passed on [`AskTrust`]'s answer alone.
const TRUST_FLAG: &str = "--trust-workspace";

/// Whether these arguments name the flag that only [`AskTrust`]'s answer may pass, for a caller
/// that starts Muse by its program under another adapter.
pub fn names_trust(args: &[String]) -> bool {
    args.iter().any(|a| {
        a.strip_prefix(TRUST_FLAG)
            .is_some_and(|rest| rest.is_empty() || rest.starts_with('='))
    })
}

/// What the Thread panel says of the gate, whose words were read off research R12's one
/// request. [`trust_said`] follows it.
const PANEL: &str = "Muse asks Tervin about what its permission profile and your saved Muse rules \
    do not allow, and waits for the answer. The profile can let it edit files in the workspace \
    without asking. Your saved rules can settle a request first, and so can Muse's approval judge, \
    though in the one request seen so far, on Muse Code 1.5.5, the judge settled nothing. Those are \
    Muse's decisions, not Tervin's.";

/// What the Thread panel says of the project's own files, as this session was started.
fn trust_said(trust: &std::result::Result<String, String>) -> String {
    match trust {
        Ok(_) => "You agreed to this project's Muse files, so Tervin started Muse with \
            `--trust-workspace`. The project's hooks and MCP servers are programs that run with your rights, \
            and Tervin does not ask you before one of them acts."
            .into(),
        Err(why) => format!(
            "Tervin started Muse with the workspace untrusted: {why} Muse's documentation says it \
             then does not load the project's own Muse skills, rules, hooks and MCP servers. Trust \
             you saved in Muse yourself is not read here."
        ),
    }
}

/// Why a session is not started on the host's default profile.
const NO_GATING_PROFILE: &str = "a Muse session with no permission profile named: Tervin does \
    not start one on the host's default, which can be `:unrestricted`";

/// A fresh UUIDv7, the idempotency handle every MSP command carries. Written out because
/// the workspace's `uuid` has no `v7` feature: 48 bits of Unix milliseconds, then the
/// version, variant and random bits of a v4.
fn uuid7() -> String {
    let ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis());
    let random = uuid::Uuid::new_v4().as_u128();
    let bits = (ms & 0xFFFF_FFFF_FFFF) << 80
        | 0x7 << 76
        | random & 0x0FFF << 64
        | 0b10 << 62
        | random & ((1 << 62) - 1);
    uuid::Uuid::from_u128(bits).to_string()
}

/// Muse Code as a runtime.
pub struct MuseRuntime {
    arbiter: Option<Arc<dyn PermissionArbiter>>,
    /// The permission profile every session names on `session/start`. A launch is refused
    /// while it is `None`.
    gating_profile: Option<String>,
    /// What discovery and the model read resolve: `muse`, or an install a profile names.
    binary: String,
    trust: Option<AskTrust>,
    /// The catalogue the person's press read, kept for the life of the app.
    models: Mutex<Option<protocol::ModelList>>,
}

impl Default for MuseRuntime {
    fn default() -> Self {
        Self::new()
    }
}

impl MuseRuntime {
    pub fn new() -> Self {
        Self {
            arbiter: None,
            gating_profile: None,
            binary: BINARY.to_string(),
            trust: None,
            models: Mutex::new(None),
        }
    }

    /// Read `binary` instead of `muse` for the version and the models.
    pub fn with_binary(mut self, binary: impl Into<String>) -> Self {
        self.binary = binary.into();
        self
    }

    pub fn with_arbiter(mut self, arbiter: Arc<dyn PermissionArbiter>) -> Self {
        self.arbiter = Some(arbiter);
        self
    }

    /// Without one, every session starts untrusted.
    pub fn with_trust(mut self, trust: AskTrust) -> Self {
        self.trust = Some(trust);
        self
    }

    /// Start every session on this profile. Only a caller that knows the profile asks
    /// Tervin may name it: the registry, with [`GATING_PROFILE`], and a test.
    pub fn with_gating_profile(mut self, profile: impl Into<String>) -> Self {
        self.gating_profile = Some(profile.into());
        self
    }

    fn refuse(feature: impl Into<String>) -> RuntimeError {
        RuntimeError::Unsupported {
            runtime: "Tervin's Muse adapter".into(),
            feature: feature.into(),
        }
    }

    /// `<path> serve --provider echo` in an empty directory, asked `initialize`,
    /// `initialized` and `model/list`, then closed (spec FR-005). Nothing else is sent:
    /// no session is started, so nothing is written to a session log.
    async fn read_catalogue(&self) -> std::result::Result<protocol::ModelList, String> {
        let found = discovery_for(crate::path::locate(&self.binary)).await;
        let (true, Some(program)) = (found.available, found.path) else {
            return Err(found.notes.join(" "));
        };
        let dir = std::env::temp_dir().join(format!("tervin-muse-models-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&dir).map_err(|e| format!("No empty directory for the read: {e}."))?;
        let read = async {
            let mut child = Command::new(&program)
                .args(["serve", "--provider", "echo"])
                .env(NO_AUTO_UPDATE.0, NO_AUTO_UPDATE.1)
                .current_dir(&dir)
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .kill_on_drop(true)
                .spawn()
                .map_err(|e| format!("`muse serve` could not start: {e}."))?;
            let (Some(mut stdin), Some(stdout)) = (child.stdin.take(), child.stdout.take()) else {
                return Err("`muse serve`'s stdio was not piped.".to_string());
            };
            let asked = [
                json!({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {
                    "clientInfo": {"name": "tervin", "title": "Tervin", "version": env!("CARGO_PKG_VERSION")},
                    "capabilities": {"userInputDialogs": false}}}),
                json!({"jsonrpc": "2.0", "method": "initialized"}),
                json!({"jsonrpc": "2.0", "id": 2, "method": "model/list", "params": {}}),
            ]
            .iter()
            .map(|m| format!("{m}\n"))
            .collect::<String>();
            stdin
                .write_all(asked.as_bytes())
                .await
                .map_err(|e| format!("`muse serve` did not take the request: {e}."))?;
            let mut lines = BufReader::new(stdout).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let Ok(answer) = serde_json::from_str::<Value>(&line) else {
                    continue;
                };
                if answer["id"] != 2 {
                    continue;
                }
                drop(stdin);
                let _ = tokio::time::timeout(SHUTDOWN_GRACE, child.wait()).await;
                return match answer.get("result") {
                    Some(result) => serde_json::from_value(result.clone())
                        .map_err(|e| format!("`model/list` answered an unexpected shape: {e}.")),
                    None => Err(format!("`model/list` was refused: {}.", answer["error"])),
                };
            }
            Err("`muse serve` closed its output before answering `model/list`.".to_string())
        };
        let answered = tokio::time::timeout(MODELS_BUDGET, read).await;
        let _ = std::fs::remove_dir_all(&dir);
        // On expiry the read's future is dropped, and the child with it (`kill_on_drop`).
        answered.unwrap_or_else(|_| {
            Err(format!(
                "Reading Muse's models did not finish within {}s, so `muse serve` was ended and nothing was kept.",
                MODELS_BUDGET.as_secs()
            ))
        })
    }

    async fn open(
        &self,
        mut config: LaunchConfig,
        resume: Option<&str>,
    ) -> Result<LaunchedSession> {
        let mode = protocol::approval_mode(config.permission_mode.as_deref())
            .map_err(|why| Self::refuse(format!("that approval mode: {why}")))?;
        if let Some(flag) = config.extra_args.iter().find(|a| {
            REFUSED_FLAGS.iter().any(|f| {
                // A short flag takes its value attached: `-ckey=value`.
                a == f || a.starts_with(&format!("{f}=")) || (f.len() == 2 && a.starts_with(f))
            })
        }) {
            return Err(Self::refuse(format!(
                "`{flag}` on a Muse spawn: it removes what Tervin's gate or record depends on"
            )));
        }
        // The arguments stand before `serve`, so a bare word there is another command or a prompt.
        if let Some(word) = config
            .extra_args
            .iter()
            .find(|a| !a.starts_with('-') || *a == "--")
        {
            return Err(Self::refuse(format!(
                "`{word}` among a Muse profile's arguments: Tervin runs `muse serve`, and takes \
                 only options there, with a value joined to its option as `--option=value`"
            )));
        }
        let profile = self
            .gating_profile
            .clone()
            .ok_or_else(|| Self::refuse(NO_GATING_PROFILE))?;
        // The first prompt takes the path every later one does, the image refusal
        // included, and is refused before anything is spawned; its effort is kept below.
        let first = config
            .prompt
            .take()
            .filter(|p| !p.trim().is_empty())
            .map(|prompt| with_attachments(prompt, &config.attachments))
            .transpose()?;
        let binary = config.binary.clone().unwrap_or_else(|| BINARY.to_string());
        let program = crate::path::spawn_name_for(&binary, &config.env);

        // The last thing before the spawn, so what changes after it has the least time to.
        let trust = match self.trust.clone() {
            // The list is this Mac's, and a container's Muse would read the container's files.
            _ if config.isolation != tervin_core::Isolation::Worktree => {
                Err("Tervin does not trust a project's files in a container.".into())
            }
            None => Err("nothing here can say that you agreed to them.".into()),
            Some(ask) => {
                let (cwd, session) = (config.cwd.clone(), resume.map(String::from));
                tokio::task::spawn_blocking(move || ask(Path::new(&cwd), session.as_deref()))
                    .await
                    .unwrap_or_else(|_| Err("Tervin could not check them.".into()))
            }
        };

        let mut command = Command::new(&program);
        crate::runtime::apply_env(&mut command, &config.env);
        let mut child = command
            .env(NO_AUTO_UPDATE.0, NO_AUTO_UPDATE.1)
            .args(&config.extra_args)
            .arg("serve")
            .args(trust.is_ok().then_some(TRUST_FLAG))
            .current_dir(&config.cwd)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .map_err(|e| {
                if e.kind() == std::io::ErrorKind::NotFound {
                    crate::path::not_installed(&binary, &config.env)
                } else {
                    RuntimeError::Launch {
                        runtime: RUNTIME_ID.into(),
                        source: e,
                    }
                }
            })?;
        let (Some(stdin), Some(stdout), Some(stderr)) =
            (child.stdin.take(), child.stdout.take(), child.stderr.take())
        else {
            return Err(RuntimeError::Protocol(
                "muse serve's stdio was not piped".into(),
            ));
        };

        let (events_tx, events_rx) = mpsc::unbounded_channel();
        let (raws_tx, raws_rx) = mpsc::unbounded_channel();
        let shared = Arc::new(Shared {
            thread: config.thread_id.clone(),
            cwd: config.cwd.clone(),
            events: events_tx,
            raws: raws_tx,
            normalizer: Mutex::new(MuseNormalizer::new(
                AgentIdentity::new(RUNTIME_ID, DISPLAY_NAME, Tier::Structured),
                config.thread_id.clone(),
                config.cwd.clone(),
                config.project_name(),
            )),
            pending: Mutex::new(HashMap::new()),
            next_id: AtomicU64::new(1),
            stdin: tokio::sync::Mutex::new(Some(stdin)),
            diagnostics: Mutex::new(Vec::new()),
            stderr_lines: Mutex::new(Vec::new()),
            session_id: Mutex::new(None),
            metadata: Mutex::new(SessionMetadata {
                workspace_trusted: Some(trust.is_ok()),
                ..SessionMetadata::default()
            }),
            trust,
            running: AtomicBool::new(true),
            stopped: AtomicBool::new(false),
            active_turn: Mutex::new(None),
            steered: AtomicBool::new(false),
            model_changed: AtomicBool::new(false),
            arbiter: self.arbiter.clone(),
            stop: Mutex::new(None),
            waiting: Mutex::new(HashMap::new()),
            asked: Mutex::new(std::collections::HashSet::new()),
            decided: Mutex::new(std::collections::HashSet::new()),
            bridge_confirmed: AtomicBool::new(false),
            drift: Mutex::new(None),
            prompts: Mutex::new(HashMap::new()),
            asks: tokio::sync::watch::channel(None).0,
            over: tokio::sync::watch::channel(Over::default()).0,
            left_asking: Mutex::new(None),
        });
        tokio::spawn(read_stdout(stdout, shared.clone()));
        let stderr_read = {
            let shared = shared.clone();
            tokio::spawn(async move {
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
            })
        };
        let (stop_tx, stop_rx) = oneshot::channel::<()>();
        let (reaped_tx, reaped_rx) = tokio::sync::watch::channel(None);
        {
            let shared = shared.clone();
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
                // As the Codex app-server's reaper: the reason is read from stderr, so the last
                // line is in before anything looks (#131).
                if unasked {
                    let _ = tokio::time::timeout(crate::runtime::STDERR_DRAIN, stderr_read).await;
                }
                let _ =
                    reaped_tx.send(Some(status.as_ref().map(|_| ()).map_err(|e| e.to_string())));
                if shared.stopped.load(Ordering::SeqCst) {
                    return;
                }
                // Gone without being asked to. Muse's exit codes are not stated by its schema
                // (research R5), so the status is said as the process gave it.
                let said = shared.stderr_lines.lock().clone();
                let reason =
                    crate::runtime::reason_from_stderr(&said).unwrap_or_else(|| match status {
                        Ok(s) => format!("muse serve exited ({s})"),
                        Err(e) => format!("muse serve could not be reaped: {e}"),
                    });
                let event = shared.normalizer.lock().event(
                    format!("Failed: {reason}"),
                    EventPayload::ThreadFailed {
                        reason,
                        recoverable: None,
                    },
                );
                shared.emit(vec![event]);
            });
        }
        *shared.stop.lock() = Some(stop_tx);
        let session = MuseSession {
            shared: shared.clone(),
            reaped: reaped_rx,
            raws: Mutex::new(Some(raws_rx)),
            first_effort: Mutex::new(config.effort.clone()),
        };
        let started = session.start(&config, first, mode, &profile, resume).await;
        // Only from "not known": a mode already confirmed stays confirmed.
        shared.asks.send_if_modified(|asks| {
            let unknown = asks.is_none();
            asks.get_or_insert(false);
            unknown
        });
        match started {
            Ok(()) => Ok(LaunchedSession {
                session: Box::new(session),
                events: events_rx,
            }),
            Err(e) => Err(e.once_ended(
                crate::runtime::ended_within(
                    crate::runtime::END_WITHIN,
                    session.shutdown_and_wait(),
                )
                .await,
            )),
        }
    }
}

#[async_trait]
impl AgentRuntime for MuseRuntime {
    fn runtime_id(&self) -> &str {
        RUNTIME_ID
    }

    fn identity(&self) -> AgentIdentity {
        AgentIdentity::new(RUNTIME_ID, DISPLAY_NAME, Tier::Structured)
    }

    async fn discover(&self) -> Discovery {
        discover().await
    }

    fn capabilities(&self) -> Capabilities {
        capabilities()
    }

    /// Empty until the person's press has read the catalogue, and never a guess.
    fn launch_options(&self) -> crate::runtime::LaunchOptions {
        let read = self.models.lock();
        crate::runtime::LaunchOptions {
            models: read
                .as_ref()
                .map(protocol::ModelList::launch_choices)
                .unwrap_or_default(),
            // "Not read" and "read, and there were none" are two facts, and only the second
            // is Muse's.
            models_absent: match &*read {
                None => Some(MODELS_UNREAD.into()),
                Some(list) if list.models.is_empty() => list.source_note(),
                Some(_) => None,
            },
            // Observed on 1.5.5 in tests/muse_session.rs:
            // `stopping_the_real_host_in_the_middle_of_a_command_ends_the_command_too`.
            observed_termination: CapabilityLevel::Supported,
            token_limit: CapabilityLevel::partial(
                "Muse decides for itself what to ask Tervin about, so past the limit its turn is \
                 stopped at its next token report.",
            ),
            ..crate::runtime::LaunchOptions::default()
        }
    }

    async fn read_models(&self) -> std::result::Result<(), String> {
        let list = self.read_catalogue().await?;
        *self.models.lock() = Some(list);
        Ok(())
    }

    async fn launch(&self, config: LaunchConfig) -> Result<LaunchedSession> {
        self.open(config, None).await
    }

    async fn resume(&self, resume_id: &str, config: LaunchConfig) -> Result<LaunchedSession> {
        self.open(config, Some(resume_id)).await
    }
}

/// What a request came back with: its result, or its error's code and message.
type Answer = std::result::Result<Value, (i64, String)>;

struct Shared {
    thread: tervin_core::ThreadId,
    cwd: String,
    events: mpsc::UnboundedSender<TervinEvent>,
    raws: mpsc::UnboundedSender<(String, String)>,
    normalizer: Mutex<MuseNormalizer>,
    /// Tervin's requests awaiting an answer, by id: the result, or the error's code and
    /// message, because an approval error is named by its code.
    pending: Mutex<HashMap<u64, oneshot::Sender<Answer>>>,
    next_id: AtomicU64,
    stdin: tokio::sync::Mutex<Option<tokio::process::ChildStdin>>,
    diagnostics: Mutex<Vec<RuntimeDiagnostic>>,
    stderr_lines: Mutex<Vec<String>>,
    /// Muse's own session id, which is also the resume handle.
    session_id: Mutex<Option<String>>,
    metadata: Mutex<SessionMetadata>,
    /// The digest this session was trusted on, or why it was not.
    trust: std::result::Result<String, String>,
    running: AtomicBool,
    stopped: AtomicBool,
    /// The turn Muse said is running (`turn/started`) and has not said ended
    /// (`turn/completed`): what a steer names as `expectedTurnId`.
    active_turn: Mutex<Option<String>>,
    /// Set when Muse reported a prompt as steered (`userMessage.steered`) in this session.
    steered: AtomicBool,
    /// Set, under the metadata lock, once `session/modelChanged` has named a model. The
    /// start answer is read by the launch task after the reader has handed it over, and
    /// the reader may already have applied a change sent straight after it (#230).
    model_changed: AtomicBool,
    arbiter: Option<Arc<dyn PermissionArbiter>>,
    stop: Mutex<Option<oneshot::Sender<()>>>,
    /// Approvals put to the gate and not yet settled, by id, with what each asks for.
    waiting: Mutex<HashMap<String, String>>,
    /// Requirements already put to the gate, so one re-sent while open is not asked twice.
    asked: Mutex<std::collections::HashSet<String>>,
    /// The `commandId` of every decision Tervin sent and Muse accepted.
    decided: Mutex<std::collections::HashSet<String>>,
    /// Set when Muse reports a person's decision that was Tervin's own command: the
    /// evidence the gate is on this session's path, which configuration is not.
    bridge_confirmed: AtomicBool,
    /// The schema drift line, when the host is not the one these parsers were read on.
    drift: Mutex<Option<String>>,
    /// Questions Muse asked, by prompt (`userInputId`).
    prompts: Mutex<HashMap<String, Prompt>>,
    /// Whether Muse has confirmed the mode that asks. `None` until the handshake is over.
    asks: tokio::sync::watch::Sender<Option<bool>>,
    /// What Muse has settled, and whether the session is over: what ends a wait for a person.
    over: tokio::sync::watch::Sender<Over>,
    /// The mode of the last `session/approvalModeChanged`, where it is not the one that asks.
    left_asking: Mutex<Option<String>>,
}

#[derive(Default)]
struct Over {
    /// Every `approval/resolved`, by approval id, with the command Muse credits a client's
    /// decision to. `None` where Muse settled it itself.
    settled: HashMap<String, Option<String>>,
    /// The session is closing or its host is gone, so nothing more will be settled or answered.
    ended: bool,
}

/// One `userInput/request`: its questions in order, and what has happened to it.
#[derive(Default)]
struct Prompt {
    /// `(id, question text, selection mode)` per question, in the order asked.
    questions: Vec<(String, String, String)>,
    /// The person's choices so far, by question id. MSP answers a prompt whole.
    answers: HashMap<String, Vec<String>>,
    engaged: bool,
    /// The `commandId` of every `userInput/answer` Tervin sent for it, so a second press
    /// cannot hide the first when Muse takes the first.
    commands: Vec<String>,
    /// The fewest and most labels each question that takes several will take.
    bounds: HashMap<String, (u64, u64)>,
    /// The labels each question offered. An answer is recorded as the person's, so none is taken
    /// that was not one of these.
    offered: HashMap<String, Vec<String>>,
    /// How Muse settled it, once Tervin has seen the settlement.
    settled: Option<String>,
}

/// A question's id as events and the window carry it: the prompt's id, then the question's.
fn question_id(prompt: &str, question: &str) -> String {
    format!("{prompt}/{question}")
}

/// The prompt and the question an id names. Both parts are Muse's own words and either can hold a
/// slash, so two questions can share one id: an answer could then reach the other one.
fn named(prompts: &HashMap<String, Prompt>, id: &str) -> Result<(String, String)> {
    let mut found = prompts.iter().flat_map(|(prompt, asked)| {
        (asked.questions.iter())
            .filter(move |(question, _, _)| question_id(prompt, question) == id)
            .map(move |(question, _, _)| (prompt.clone(), question.clone()))
    });
    let one = found.next().ok_or_else(|| never_asked(id))?;
    match found.next() {
        None => Ok(one),
        Some(_) => Err(MuseRuntime::refuse(format!(
            "answering `{id}`: Muse asked two questions under this id, so Tervin cannot tell \
             which one an answer is for"
        ))),
    }
}

fn never_asked(question_id: &str) -> RuntimeError {
    MuseRuntime::refuse(format!(
        "answering `{question_id}`: Muse asked no such question in this Thread"
    ))
}

/// What a press after a known settlement is told; its words depend on the ending.
fn too_late(outcome: &str) -> String {
    match outcome {
        "timedOut" => {
            "This question timed out before it was answered; Muse did not receive your answer."
                .into()
        }
        // By an earlier press or by another client; either way not by this one.
        "answered" => "This question was already answered; Muse did not take this answer.".into(),
        other => format!(
            "This question was {} before it was answered; Muse did not receive your answer.",
            if other == "cancelled" {
                "cancelled"
            } else {
                other
            }
        ),
    }
}

impl Shared {
    async fn close(&self) {
        if self.stopped.swap(true, Ordering::SeqCst) {
            return;
        }
        self.over.send_modify(|over| over.ended = true);
        // Nothing is decided at quit: each open request stays parked in Muse's durable
        // session (spec US2.6), and the row says so without promising it comes back.
        let session = self.session_id.lock().clone().unwrap_or_default();
        let parked: Vec<String> = self.waiting.lock().drain().map(|(_, a)| a).collect();
        let events: Vec<TervinEvent> = parked
            .into_iter()
            .map(|action| {
                self.normalizer.lock().event(
                    format!("{action}: unanswered; parked in Muse session {session}"),
                    EventPayload::ThreadState {
                        state: tervin_core::ThreadState::WaitingForPermission,
                    },
                )
            })
            .collect();
        self.emit(events);
        drop(self.stdin.lock().await.take());
        if let Some(stop) = self.stop.lock().take() {
            let _ = stop.send(());
        }
    }

    /// Muse said the session left the mode that asks, after it was handed over. What runs next
    /// might not be put to Tervin, so the session ends rather than go on looking gated.
    async fn ungated(&self, mode: &str) {
        if self.stopped.load(Ordering::SeqCst) {
            return;
        }
        self.close().await;
        let reason = format!(
            "Muse changed the session's approval mode to `{mode}`, in which its requests might \
             not reach Tervin, so Tervin ended the session"
        );
        let event = self.normalizer.lock().event(
            format!("Failed: {reason}"),
            EventPayload::ThreadFailed {
                reason,
                recoverable: None,
            },
        );
        self.emit(vec![event]);
    }

    fn emit(&self, events: Vec<TervinEvent>) {
        for raw in self.normalizer.lock().take_raws() {
            let _ = self.raws.send(raw);
        }
        for event in events {
            let _ = self.events.send(event.with_thread(self.thread.clone()));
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

    fn session(&self) -> Result<String> {
        self.session_id
            .lock()
            .clone()
            .ok_or(RuntimeError::SessionEnded)
    }

    async fn write(&self, message: &Value) -> Result<()> {
        let mut guard = self.stdin.lock().await;
        let stdin = guard.as_mut().ok_or(RuntimeError::SessionEnded)?;
        let mut line = message.to_string();
        line.push('\n');
        match tokio::time::timeout(WRITE_TIMEOUT, async {
            stdin.write_all(line.as_bytes()).await?;
            stdin.flush().await
        })
        .await
        {
            Ok(result) => Ok(result?),
            Err(_) => Err(RuntimeError::Protocol(format!(
                "muse serve did not read a message within {}s",
                WRITE_TIMEOUT.as_secs()
            ))),
        }
    }

    async fn notify(&self, method: &str, params: Value) -> Result<()> {
        self.write(&json!({"jsonrpc": "2.0", "method": method, "params": params}))
            .await
    }

    /// A request, answered with its result or with the error's code and message.
    async fn call(&self, method: &str, params: Value, timeout: Duration) -> Result<Answer> {
        let id = self.next_id.fetch_add(1, Ordering::SeqCst);
        let (tx, rx) = oneshot::channel();
        self.pending.lock().insert(id, tx);
        if !self.running.load(Ordering::SeqCst) {
            self.pending.lock().remove(&id);
            return Err(RuntimeError::SessionEnded);
        }
        let sent = self
            .write(&json!({"jsonrpc": "2.0", "id": id, "method": method, "params": params}))
            .await;
        if let Err(e) = sent {
            self.pending.lock().remove(&id);
            return Err(e);
        }
        match tokio::time::timeout(timeout, rx).await {
            Ok(Ok(answer)) => Ok(answer),
            Ok(Err(_)) => Err(RuntimeError::SessionEnded),
            Err(_) => {
                self.pending.lock().remove(&id);
                Err(RuntimeError::Protocol(format!(
                    "{method} was not answered within {}s",
                    timeout.as_secs()
                )))
            }
        }
    }

    async fn reply(&self, id: &Value, result: Value) -> bool {
        self.write(&json!({"jsonrpc": "2.0", "id": id, "result": result}))
            .await
            .is_ok()
    }

    async fn reply_error(&self, id: &Value, code: i64, message: &str) {
        let _ = self
            .write(
                &json!({"jsonrpc": "2.0", "id": id, "error": {"code": code, "message": message}}),
            )
            .await;
    }

    /// [`Self::call`] where an error answer is a failure of the call.
    async fn request(&self, method: &str, params: Value, timeout: Duration) -> Result<Value> {
        self.call(method, params, timeout)
            .await?
            .map_err(|(code, message)| {
                RuntimeError::Protocol(format!("{method}: {message} ({code})"))
            })
    }
}

/// Read the protocol until the pipe closes.
async fn read_stdout(stdout: tokio::process::ChildStdout, shared: Arc<Shared>) {
    let mut lines = BufReader::new(stdout).lines();
    while let Ok(Some(line)) = lines.next_line().await {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Ok(message) = serde_json::from_str::<Value>(trimmed) else {
            let event = shared
                .normalizer
                .lock()
                .unclassified("not json", &Value::String(trimmed.to_string()));
            shared.emit(vec![event]);
            continue;
        };
        let method = message
            .get("method")
            .and_then(Value::as_str)
            .map(String::from);
        // The id is echoed as sent: a server request's id is Muse's, and may be a string.
        let id = message.get("id").filter(|v| !v.is_null()).cloned();
        let params = message.get("params").cloned().unwrap_or(Value::Null);
        match (method, id) {
            (None, Some(id)) => {
                let Some(tx) = id.as_u64().and_then(|n| shared.pending.lock().remove(&n)) else {
                    continue;
                };
                let answer = match message.get("error") {
                    Some(error) => Err((
                        error["code"].as_i64().unwrap_or(0),
                        error["message"]
                            .as_str()
                            .unwrap_or("no message")
                            .to_string(),
                    )),
                    None => Ok(message.get("result").cloned().unwrap_or(Value::Null)),
                };
                let _ = tx.send(answer);
            }
            (Some(method), Some(id)) => {
                server_request(&shared, id, &method, params, &message).await
            }
            (Some(method), None) if method == "userInput/settled" => {
                settle(&shared, &params, &message);
            }
            (Some(method), None) => {
                let mut left = None;
                match method.as_str() {
                    "turn/started" => {
                        *shared.active_turn.lock() = params["turnId"].as_str().map(String::from);
                    }
                    "turn/completed" => *shared.active_turn.lock() = None,
                    "item/started" | "item/completed"
                        if params["item"]["kind"] == "userMessage"
                            && params["item"]["steered"] == true =>
                    {
                        shared.steered.store(true, Ordering::SeqCst);
                    }
                    "approval/resolved" => {
                        let ours = params["decidedByCommandId"]
                            .as_str()
                            .is_some_and(|id| shared.decided.lock().contains(id));
                        if params["resolvedBy"] == "user" && ours {
                            shared.bridge_confirmed.store(true, Ordering::SeqCst);
                        }
                        if let Some(id) = params["approvalId"].as_str() {
                            shared.waiting.lock().remove(id);
                            let client = params["decidedByCommandId"]
                                .as_str()
                                .filter(|_| params["resolvedBy"] == "user")
                                .map(String::from);
                            shared.over.send_modify(|over| {
                                over.settled.insert(id.to_string(), client);
                            });
                        }
                    }
                    "session/modelChanged" => {
                        let mut metadata = shared.metadata.lock();
                        metadata.model = params["modelId"].as_str().map(String::from);
                        shared.model_changed.store(true, Ordering::SeqCst);
                    }
                    "session/approvalModeChanged" => {
                        let mode = params["mode"].as_str().unwrap_or("not named").to_string();
                        let other = (mode != protocol::APPROVAL_MODE).then_some(mode);
                        *shared.left_asking.lock() = other.clone();
                        // Before the mode is confirmed, `start` reads `left_asking` itself.
                        if let (Some(mode), Some(true)) = (other, *shared.asks.borrow()) {
                            left = Some(mode);
                        }
                    }
                    _ => {}
                }
                let events = shared
                    .normalizer
                    .lock()
                    .notification(&method, &params, &message);
                shared.emit(events);
                if let Some(mode) = left {
                    shared.ungated(&mode).await;
                }
            }
            (None, None) => {
                let event = shared
                    .normalizer
                    .lock()
                    .unclassified("no method or id", &message);
                shared.emit(vec![event]);
            }
        }
    }
    shared.running.store(false, Ordering::SeqCst);
    shared.pending.lock().clear();
    shared.over.send_modify(|over| over.ended = true);
}

/// A request from Muse. Every one is answered by the request's own rules.
async fn server_request(
    shared: &Arc<Shared>,
    id: Value,
    method: &str,
    params: Value,
    message: &Value,
) {
    match method {
        // The receipt acknowledges presentation only (`RequestReceipt`, research R5); the
        // decision travels later as `approval/decide`, off the reader, because a person
        // may take as long as they need.
        "approval/request" => {
            shared.reply(&id, json!({})).await;
            let shared = shared.clone();
            let message = message.clone();
            tokio::spawn(async move {
                // A resume reissues what was pending before its mode is confirmed. Nobody is
                // asked for a session that may yet be refused.
                let mut asks = shared.asks.subscribe();
                let confirmed = asks
                    .wait_for(Option::is_some)
                    .await
                    .is_ok_and(|a| *a == Some(true));
                if confirmed {
                    approval(shared, params, message).await;
                }
            });
        }
        // A question for the person. The receipt is all that is sent now: the answer is
        // a person's press (`answer_question`) and nothing else, and engagement is their
        // first interaction with the card (`question_engaged`), never its delivery.
        "userInput/request" => {
            shared.reply(&id, json!({})).await;
            ask(shared, &params, message);
        }
        _ => {
            let event = shared.normalizer.lock().unclassified(method, message);
            shared.emit(vec![event]);
            shared
                .reply_error(&id, -32601, "Tervin does not answer this request.")
                .await;
        }
    }
}

/// Record a prompt and put each of its questions on the timeline.
fn ask(shared: &Shared, params: &Value, message: &Value) {
    let (Some(prompt_id), Some(questions)) = (
        params["userInputId"].as_str(),
        params["questions"].as_array(),
    ) else {
        let event = shared
            .normalizer
            .lock()
            .unclassified("userInput/request", message);
        shared.emit(vec![event]);
        return;
    };
    // The same request delivered again is the same prompt: how it settled and whether the
    // person engaged stay as they were, and it is not asked a second time.
    if shared.prompts.lock().contains_key(prompt_id) {
        return;
    }
    let mut prompt = Prompt::default();
    let mut events = Vec::new();
    {
        let n = shared.normalizer.lock();
        for q in questions {
            let id = q["id"].as_str().unwrap_or_default().to_string();
            let text = q["question"].as_str().unwrap_or_default().to_string();
            let mode = q
                .pointer("/selection/mode")
                .and_then(Value::as_str)
                .unwrap_or("single")
                .to_string();
            let options: Vec<String> = q["options"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|o| o["label"].as_str().map(String::from))
                .collect();
            let offered = options.len() as u64;
            prompt.offered.insert(id.clone(), options.clone());
            events.push(n.event(
                format!("Asks: {text}"),
                EventPayload::QuestionAsked {
                    question_id: question_id(prompt_id, &id),
                    header: q["header"].as_str().unwrap_or_default().to_string(),
                    question: text.clone(),
                    options,
                    selection: mode.clone(),
                },
            ));
            if mode == "multiple" {
                // The schema's own defaults: at least one, at most every option.
                let bound = |name: &str, none| q["selection"][name].as_u64().unwrap_or(none);
                let bounds = (bound("minSelections", 1), bound("maxSelections", offered));
                prompt.bounds.insert(id.clone(), bounds);
            }
            prompt.questions.push((id, text, mode));
        }
        events.push(n.event(
            "Waiting for your answer",
            EventPayload::ThreadState {
                state: tervin_core::ThreadState::AwaitingInput,
            },
        ));
    }
    shared.prompts.lock().insert(prompt_id.to_string(), prompt);
    shared.emit(events);
}

/// `userInput/settled`, the record of how a prompt ended (research R8). Only `answered`
/// by Tervin's own `userInput/answer` is the person's answer; every other ending, one
/// Tervin has no word for included, closes the question unanswered, with what Muse
/// recorded kept whole behind the pointer and never shown as the person's.
fn settle(shared: &Shared, params: &Value, message: &Value) {
    let prompt_id = params["userInputId"].as_str().unwrap_or_default();
    let outcome = params["outcome"].as_str().unwrap_or("unknown").to_string();
    let by = params["decidedByCommandId"].as_str();
    let questions = {
        let mut prompts = shared.prompts.lock();
        // A settlement for a prompt this session never saw is accepted, as the schema asks.
        let prompt = prompts.entry(prompt_id.to_string()).or_default();
        prompt.settled = Some(outcome.clone());
        let ours =
            outcome == "answered" && by.is_some_and(|by| prompt.commands.iter().any(|c| c == by));
        if prompt.questions.is_empty() {
            prompt
                .questions
                .push((String::new(), "A question".into(), String::new()));
        }
        (ours, prompt.questions.clone())
    };
    let (ours, questions) = questions;
    let recorded = params["answers"].as_array().cloned().unwrap_or_default();
    let mut n = shared.normalizer.lock();
    let events: Vec<TervinEvent> = questions
        .iter()
        .map(|(id, text, _)| {
            let qid = if id.is_empty() {
                prompt_id.to_string()
            } else {
                question_id(prompt_id, id)
            };
            if ours {
                let answer = recorded.iter().find(|a| a["questionId"] == id.as_str());
                let answers = answer
                    .and_then(|a| a["selectedLabels"].as_array().cloned())
                    .map(|labels| {
                        labels
                            .iter()
                            .filter_map(|l| l.as_str().map(String::from))
                            .collect()
                    })
                    .or_else(|| {
                        answer
                            .and_then(|a| a["selectedLabel"].as_str().map(|l| vec![l.to_string()]))
                    })
                    .or_else(|| {
                        answer.and_then(|a| a["freeText"].as_str().map(|t| vec![t.to_string()]))
                    })
                    .unwrap_or_default();
                n.event(
                    format!("{text}: answered {}", answers.join(", ")),
                    EventPayload::QuestionAnswered {
                        question_id: qid,
                        answers,
                    },
                )
            } else {
                let ending = if outcome == "timedOut" {
                    "timed out".to_string()
                } else {
                    outcome.clone()
                };
                let event = n.event(
                    format!("{text}: {ending}, unanswered"),
                    EventPayload::QuestionClosed {
                        question_id: qid,
                        outcome: outcome.clone(),
                    },
                );
                n.keep_raw(event, message)
            }
        })
        .collect();
    drop(n);
    shared.emit(events);
}

/// Why every request is refused when no gate is installed.
const NO_GATE: &str = "Tervin has no Rules gate installed for this session, so it refuses \
    what Muse asks rather than allow it unread.";

/// One approval requirement, from its arrival to the one decision Tervin sends, if any.
async fn approval(shared: Arc<Shared>, params: Value, message: Value) {
    let Ok(request) = serde_json::from_value::<protocol::ApprovalRequest>(params.clone()) else {
        let event = shared
            .normalizer
            .lock()
            .unclassified("approval/request", &params);
        shared.emit(vec![event]);
        return;
    };
    let key = format!("{}#{}", request.approval_id, request.current_requirement_id);
    if !shared.asked.lock().insert(key) {
        return;
    }
    let id = request.approval_id.clone();
    let mut over = shared.over.subscribe();
    // Settled before anybody was asked: the resolution is on the timeline already.
    if over.borrow_and_update().settled.contains_key(&id) {
        return;
    }
    let kind = request.subject["kind"]
        .as_str()
        .unwrap_or("unknown")
        .to_string();
    let action = normalize::subject_action(&request.subject);
    let mut input = request.subject.clone();
    if request.protected_write {
        input["protectedWrite"] = json!(true);
    }
    // The timeline's copy of the rating. The gate rates again with the whole ground; this
    // one knows only the directory, so a path it cannot place counts as outside, which
    // errs towards showing more.
    let ground = rules_engine::Ground {
        cwd: shared.cwd.clone(),
        ..rules_engine::Ground::default()
    };
    let risk = match protocol::rated_subject(&kind, &request.subject) {
        Some(subject) => rules_engine::classify_subject(&subject, &ground),
        None => rules_engine::classify(&action, &shared.cwd),
    };
    shared
        .waiting
        .lock()
        .insert(request.approval_id.clone(), action.clone());
    // A kind the schema does not name is still gated, as High, below; the request that
    // carries its unread body is also kept whole, rather than passed only to the gate.
    if !protocol::SUBJECT_KINDS.contains(&kind.as_str()) {
        let event = shared
            .normalizer
            .lock()
            .unclassified(&format!("approval/request {kind}"), &message);
        shared.emit(vec![event]);
    }
    let events = {
        let n = shared.normalizer.lock();
        vec![
            n.event(
                format!("Asks: {action}"),
                EventPayload::PermissionRequested {
                    request_id: tervin_core::RequestId::new(),
                    action: action.clone(),
                    risk,
                    interceptable: shared.arbiter.is_some(),
                    unconfirmed: false,
                },
            ),
            n.event(
                "Waiting for your answer",
                EventPayload::ThreadState {
                    state: tervin_core::ThreadState::WaitingForPermission,
                },
            ),
        ]
    };
    shared.emit(events);

    // Told what became of the answer, so no record says a refusal stopped a command that Muse
    // never took it for.
    let (report, delivered) = oneshot::channel();
    let decision = match &shared.arbiter {
        Some(arbiter) => {
            let asked = arbiter.decide_reporting(
                crate::runtime::ArbiterRequest {
                    thread_id: &shared.thread,
                    runtime_id: RUNTIME_ID,
                    tool_name: &kind,
                    input: &input,
                    files: &[],
                    cwd: &shared.cwd,
                    // Muse's agent calls are not Blocks, so nothing reads a decision by call.
                    call_id: None,
                    // Muse holds an approval with no timer (research R5), so a person may
                    // read whatever they need first.
                    wait: None,
                    // Tervin's answer is Muse's decision for every stage its own rules did
                    // not pass, so nothing answers on a person's behalf (T038's default).
                    answering: tervin_core::Answering::HumanOnce,
                },
                delivered,
            );
            // Dropping the question takes it off the person's screen: after Muse has settled it, or
            // once its session is over, an answer would reach nothing.
            let decided = tokio::select! {
                biased;
                _ = async {
                    let _ = over
                        .wait_for(|over| over.ended || over.settled.contains_key(&id))
                        .await;
                } => None,
                decided = asked => Some(decided),
            };
            let Some(decided) = decided else {
                // Muse's rules and its judge are named on the timeline by the normalizer.
                let by_client = over.borrow().settled.get(&id).is_some_and(Option::is_some);
                if by_client {
                    let event = shared.normalizer.lock().event(
                        format!("{action}: answered in Muse, not through Tervin"),
                        EventPayload::RuntimeUnclassified {
                            source_type: "muse/approval/resolved by another client".into(),
                        },
                    );
                    shared.emit(vec![event]);
                }
                return;
            };
            decided
        }
        None => crate::runtime::ArbiterDecision::Deny {
            reason: NO_GATE.into(),
            role: None,
        },
    };
    let (allow, reason, role) = match decision {
        crate::runtime::ArbiterDecision::Allow => (true, None, None),
        crate::runtime::ArbiterDecision::Deny { reason, role } => (false, Some(reason), role),
        // Nothing is sent, and the stage stays parked in Muse.
        crate::runtime::ArbiterDecision::Unanswered { .. } => return,
    };
    // A session that is closing decides nothing: what is open stays parked (US2.6).
    if shared.stopped.load(Ordering::SeqCst) {
        return;
    }
    let command_id = uuid7();
    let params = match request.decide(allow, reason.as_deref(), &command_id) {
        Ok(params) => params,
        Err(why) => {
            let verb = if allow { "allowed" } else { "refused" };
            let said = format!("{action}: Tervin {verb} it, and {why}, so nothing was sent; the request stays unanswered");
            shared.note(Severity::Warning, said.clone());
            let event = shared.normalizer.lock().event(
                said,
                EventPayload::ThreadState {
                    state: tervin_core::ThreadState::WaitingForPermission,
                },
            );
            shared.emit(vec![event]);
            return;
        }
    };
    // Recorded before the write, so a fast `approval/resolved` finds it.
    shared.decided.lock().insert(command_id.clone());
    let answered = shared
        .call("approval/decide", params, REQUEST_TIMEOUT)
        .await;
    let mut taken = None;
    let event = match answered {
        Ok(Ok(result)) => {
            taken = Some(!allow && result["terminal"] == true);
            // A terminal decision is the last this approval takes; one that is not leaves
            // it open for the next stage's request.
            if result["terminal"] == true {
                shared.waiting.lock().remove(&request.approval_id);
            }
            let n = shared.normalizer.lock();
            if allow {
                n.event(
                    format!("Allowed once: {action}"),
                    EventPayload::PermissionGranted {
                        request_id: None,
                        action,
                        authority: tervin_core::events::DecisionAuthority::Tervin,
                        scope: "once".to_string(),
                    },
                )
            } else {
                n.event(
                    format!("Refused: {action}"),
                    EventPayload::PermissionDenied {
                        request_id: None,
                        action,
                        authority: tervin_core::events::DecisionAuthority::Tervin,
                        role,
                        reason,
                    },
                )
            }
        }
        // Muse refused the answer. It is recorded under its own name and never retried,
        // nor read as anything having been allowed: a stale requirement is followed by a
        // new request, and a broker that is unavailable leaves the stage parked.
        Ok(Err((code, message))) => {
            shared.decided.lock().remove(&command_id);
            if matches!(code, -32050 | -32051) {
                shared.waiting.lock().remove(&request.approval_id);
            }
            let name = protocol::error_name(code);
            shared.note(
                Severity::Warning,
                format!("approval/decide: {message} ({code})"),
            );
            shared.normalizer.lock().event(
                format!(
                    "{action}: Muse refused Tervin's answer ({code} {name}), so it changed nothing"
                ),
                EventPayload::RuntimeUnclassified {
                    source_type: format!("muse/approval/decide {code} {name}"),
                },
            )
        }
        Err(e) => {
            shared.decided.lock().remove(&command_id);
            shared.note(Severity::Error, format!("approval/decide: {e}"));
            shared.normalizer.lock().event(
                format!("{action}: Tervin's answer may not have reached Muse ({e})"),
                EventPayload::ThreadState {
                    state: tervin_core::ThreadState::WaitingForPermission,
                },
            )
        }
    };
    shared.emit(vec![event]);
    // An allowance is heard once Muse took it. A refusal stopped the command only once Muse says it
    // settled the request with it, on the Muse Tervin was tested on.
    let Some(refused) = taken else { return };
    let credited = refused
        && shared.drift.lock().is_none()
        && tokio::time::timeout(
            REQUEST_TIMEOUT,
            over.wait_for(|over| over.ended || over.settled.contains_key(&id)),
        )
        .await
        .is_ok_and(|over| {
            over.is_ok_and(|over| over.settled.get(&id) == Some(&Some(command_id.clone())))
        });
    let _ = report.send(if credited {
        crate::runtime::Delivery::Stopped
    } else {
        crate::runtime::Delivery::PassedOn
    });
}

/// A prompt with its attachments before it as their text. An image is refused, not sent,
/// until a Muse image turn has been seen (`image_input` is Unsupported).
fn with_attachments(content: String, attachments: &[Attachment]) -> Result<OneText> {
    crate::runtime::with_attachments(content, attachments).ok_or_else(|| {
        RuntimeError::not_sent(MuseRuntime::refuse(
            "an image attachment in a Muse Thread yet",
        ))
    })
}

/// One Muse Thread held open over `muse serve`.
pub struct MuseSession {
    shared: Arc<Shared>,
    reaped: crate::runtime::Reaped,
    raws: Mutex<Option<mpsc::UnboundedReceiver<(String, String)>>>,
    /// The launch's effort, until the first turn carries it: the prompt may follow the launch.
    first_effort: Mutex<Option<String>>,
}

impl MuseSession {
    /// The handshake, the session, and the first prompt.
    async fn start(
        &self,
        config: &LaunchConfig,
        first: Option<OneText>,
        mode: &str,
        profile: &str,
        resume: Option<&str>,
    ) -> Result<()> {
        let shared = &self.shared;
        let init = shared
            .request(
                "initialize",
                json!({
                    "clientInfo": {"name": "tervin", "title": "Tervin", "version": env!("CARGO_PKG_VERSION")},
                    "capabilities": {"userInputDialogs": true},
                }),
                START_TIMEOUT,
            )
            .await?;
        let init: protocol::InitializeResult = serde_json::from_value(init).map_err(|e| {
            RuntimeError::Protocol(format!("initialize answered an unexpected shape: {e}"))
        })?;
        if let Some(drift) = init.drift() {
            shared.note(Severity::Warning, drift.clone());
            *shared.drift.lock() = Some(drift);
        }
        // For spec 008's Isolation row, verbatim; a missing reason stays missing.
        shared.note(
            Severity::Info,
            format!(
                "sandboxAvailability: {}; sandboxUnavailableReason: {}",
                init.sandbox_availability.as_deref().unwrap_or("not sent"),
                init.sandbox_unavailable_reason
                    .as_ref()
                    .map_or("not sent".to_string(), Value::to_string)
            ),
        );
        shared.metadata.lock().runtime_version = Some(init.server_info.version.clone());
        shared.notify("initialized", json!({})).await?;

        let mut params = json!({
            "commandId": uuid7(),
            "permissionProfile": profile,
        });
        let method = match resume {
            Some(id) => {
                params["sessionId"] = json!(id);
                params["history"] = json!("auto");
                "session/resume"
            }
            None => {
                params["workspaceRoot"] = json!(config.cwd);
                params["approvalMode"] = json!(mode);
                if let Some(model) = config.model.as_deref().filter(|m| !m.trim().is_empty()) {
                    params["modelId"] = json!(model);
                }
                "session/start"
            }
        };
        let started = shared.request(method, params, START_TIMEOUT).await?;
        let Some(session_id) = started
            .pointer("/session/sessionId")
            .and_then(Value::as_str)
            .map(String::from)
        else {
            return Err(RuntimeError::Protocol(format!(
                "{method} answered no session id"
            )));
        };
        self.opened_what_was_checked(
            config,
            resume.is_some(),
            started.pointer("/session/workspaceRoot"),
        )
        .await?;
        // The mode in effect, as Muse says it. A resume restores the mode the session was left
        // in, and `session/resume` has no member to name another: 1.5.5 ignores one it is sent
        // (research R11), so the mode is set after it, before any turn can start. A start whose
        // answer leaves the mode out, which the schema allows, is asked the same way.
        let said = started.pointer("/session/approvalMode/mode").cloned();
        let effective = if let (None, Some(mode)) = (resume, said) {
            mode
        } else {
            *shared.left_asking.lock() = None;
            let set = json!({"commandId": uuid7(), "sessionId": session_id, "mode": mode});
            let answer = shared
                .request("session/setApprovalMode", set, START_TIMEOUT)
                .await?;
            answer["effectiveMode"]["mode"].clone()
        };
        // One lock for the reading and the verdict: a change the reader sees is either in
        // `left_asking` here, or finds the session confirmed and ends it.
        let refused = {
            let left = shared.left_asking.lock();
            let other =
                (left.clone().map(Value::from)).or((effective != mode).then_some(effective));
            shared.asks.send_replace(Some(other.is_none()));
            other
        };
        if let Some(other) = refused {
            return Err(RuntimeError::Protocol(format!(
                "Muse put the session in approval mode {other}, not `{mode}`, so its requests \
                 might not reach Tervin and the session was ended"
            )));
        }
        *shared.session_id.lock() = Some(session_id.clone());
        {
            let mut metadata = shared.metadata.lock();
            metadata.resume_id = Some(session_id.clone());
            metadata.cwd = started
                .pointer("/session/workspaceRoot")
                .and_then(Value::as_str)
                .map(String::from);
            // A model Muse has already said it changed to is newer than the start answer.
            if !shared.model_changed.load(Ordering::SeqCst) {
                metadata.model = started
                    .pointer("/session/modelId")
                    .and_then(Value::as_str)
                    .map(String::from);
            }
            metadata.permission_mode = Some(mode.to_string());
        }
        let event = shared.normalizer.lock().event(
            format!("Session started · {DISPLAY_NAME}"),
            EventPayload::ThreadStarted {
                tier: Tier::Structured,
                task_title: config.task_title.clone(),
                resume_id: Some(session_id),
            },
        );
        shared.emit(vec![event]);
        // The skills a person can invoke, which are the session's slash commands. A
        // refusal is said and the session goes on: it is a list, not the session.
        match shared
            .call(
                "skill/list",
                json!({"sessionId": shared.session()?}),
                REQUEST_TIMEOUT,
            )
            .await?
        {
            Ok(list) => {
                shared.metadata.lock().slash_commands = list["skills"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(|s| s["selector"].as_str().map(String::from))
                    .collect();
            }
            Err((code, message)) => {
                shared.note(Severity::Warning, format!("skill/list: {message} ({code})"));
            }
        }
        // How the last turn before the restart ended, said as its ending and never as a
        // finished turn. `reason` is display text the schema says never to branch on.
        let last = &started["lastTurn"];
        if let Some(terminal) = last["terminal"].as_str().filter(|t| *t != "completed") {
            let why = last
                .pointer("/error/message")
                .or(last.get("reason"))
                .and_then(Value::as_str)
                .unwrap_or("no reason given");
            let event = shared.normalizer.lock().event(
                format!("The previous turn ended {terminal}: {why}"),
                EventPayload::ThreadState {
                    state: tervin_core::ThreadState::Interrupted,
                },
            );
            shared.emit(vec![event]);
        }

        if let Some(prompt) = first {
            self.turn(prompt).await?;
        }
        Ok(())
    }

    /// Whether the session opened the folder it was started for and, where it is trusted, on the
    /// bytes that were agreed to. Asked before a prompt is sent; a hook or an MCP server can have
    /// started by then, which nothing outside Muse can prevent.
    ///
    /// The folder is asked of every resume, trusted or not: `session/resume` names none, and a
    /// Thread recorded in a folder its session does not work in would later be taken as proof that
    /// the session belongs there.
    async fn opened_what_was_checked(
        &self,
        config: &LaunchConfig,
        resumed: bool,
        opened: Option<&Value>,
    ) -> Result<()> {
        let agreed = self.shared.trust.clone().ok();
        if agreed.is_none() && !resumed {
            return Ok(());
        }
        let cwd = config.cwd.clone();
        let opened = opened.and_then(Value::as_str).map(String::from);
        let read = tokio::task::spawn_blocking(move || {
            let here = std::fs::canonicalize(&cwd).ok();
            let there = opened.and_then(|at| std::fs::canonicalize(at).ok());
            let files = agreed.map(|digest| {
                let now = project_files::read(Path::new(&cwd));
                now.agreeable() && now.digest == digest
            });
            (here.is_some() && there == here, files)
        });
        let why = match read.await.unwrap_or((false, None)) {
            (true, None | Some(true)) => return Ok(()),
            (true, Some(false)) => {
                "the project's files are not, or cannot be read as, the ones you agreed to. Look \
                 at them again, then start the Thread again"
            }
            (false, _) => "Muse did not open it in this Thread's folder",
        };
        let started = if self.shared.trust.is_ok() {
            ". A hook or MCP server of the project may already have started"
        } else {
            ""
        };
        Err(RuntimeError::Protocol(format!(
            "Tervin ended this Muse session before sending a prompt: {why}{started}"
        )))
    }

    /// The one `user.prompted` for a prompt, emitted before its write so no reply precedes it.
    fn prompted(&self, turn: &OneText) -> tervin_core::EventId {
        let prompted = self.shared.normalizer.lock().event(
            turn.text
                .lines()
                .next()
                .unwrap_or("")
                .chars()
                .take(120)
                .collect::<String>(),
            turn.prompted(),
        );
        let prompt_event = prompted.id.clone();
        self.shared.emit(vec![prompted]);
        prompt_event
    }

    /// One prompt. While a turn runs Muse queues it for the next (`ifBusy: queue`).
    async fn turn(&self, text: OneText) -> Result<Sent> {
        let shared = &self.shared;
        let session = shared.session().map_err(RuntimeError::not_sent)?;
        let prompt_event = self.prompted(&text);
        let mut params = json!({
            "commandId": uuid7(),
            "sessionId": session,
            "input": [{"type": "text", "text": text.text}],
            "ifBusy": "queue",
        });
        let effort = self.first_effort.lock().take();
        if let Some(effort) = effort.filter(|e| !e.trim().is_empty()) {
            params["reasoningEffort"] = json!(effort);
        }
        shared
            .request("turn/start", params, REQUEST_TIMEOUT)
            .await
            .map_err(RuntimeError::possibly_sent)?;
        Ok(Sent {
            prompt_event,
            handed_over: true,
        })
    }
}

#[async_trait]
impl AgentSession for MuseSession {
    async fn send_input(&self, content: String, attachments: Vec<Attachment>) -> Result<Sent> {
        self.turn(with_attachments(content, &attachments)?).await
    }

    /// Into the turn Muse said is running, named, so input meant for it cannot reach the
    /// next one (`TurnSteerParams.expectedTurnId`).
    async fn steer(&self, content: String, attachments: Vec<Attachment>) -> Result<Sent> {
        let text = with_attachments(content, &attachments)?;
        let shared = &self.shared;
        let session = shared.session().map_err(RuntimeError::not_sent)?;
        let Some(turn) = shared.active_turn.lock().clone() else {
            return Err(RuntimeError::not_sent(MuseRuntime::refuse(
                "a steer with no turn running: send the prompt as the next turn",
            )));
        };
        let prompt_event = self.prompted(&text);
        shared
            .request(
                "turn/steer",
                json!({
                    "commandId": uuid7(),
                    "sessionId": session,
                    "expectedTurnId": turn,
                    "input": [{"type": "text", "text": text.text}],
                }),
                REQUEST_TIMEOUT,
            )
            .await
            .map_err(RuntimeError::possibly_sent)?;
        Ok(Sent {
            prompt_event,
            handed_over: true,
        })
    }

    async fn interrupt(&self) -> Result<()> {
        let session = self.shared.session()?;
        self.shared
            .request(
                "turn/interrupt",
                json!({"commandId": uuid7(), "sessionId": session}),
                REQUEST_TIMEOUT,
            )
            .await
            .map(|_| ())
    }

    async fn set_permission_mode(&self, mode: &str) -> Result<()> {
        // The mode is fixed for the session's life: the one that asks.
        protocol::approval_mode(Some(mode))
            .map(|_| ())
            .map_err(|why| MuseRuntime::refuse(format!("that approval mode: {why}")))
    }

    fn session_metadata(&self) -> SessionMetadata {
        self.shared.metadata.lock().clone()
    }

    fn permissions(&self) -> PermissionState {
        let gate = match self.shared.drift.lock().as_deref() {
            Some(drift) => format!(
                "Tervin has not seen this Muse Code hold an action back: the installed {drift}. "
            ),
            None if !self.shared.bridge_confirmed.load(Ordering::SeqCst) => {
                "Muse has not confirmed an answer in this session yet. ".into()
            }
            None => String::new(),
        };
        PermissionState {
            mode: protocol::APPROVAL_MODE.to_string(),
            // Installed is configuration. The gate is claimed on the evidence the bridge waits for.
            tervin_can_intercept: self.shared.arbiter.is_some()
                && self.capabilities().native_permission_bridge == CapabilityLevel::Supported,
            explanation: format!("{gate}{PANEL} {}", trust_said(&self.shared.trust)),
            denials: Vec::new(),
        }
    }

    fn diagnostics(&self) -> Vec<RuntimeDiagnostic> {
        self.shared.diagnostics.lock().clone()
    }

    fn capabilities(&self) -> Capabilities {
        let mut declared = capabilities();
        // Raised per session, as the Claude hook's is, and only on the evidence: a person's
        // decision Muse attributes to Tervin's own command, on the schema these parsers
        // were read on. The rise is held by
        // `the_bridge_is_partial_until_muse_reports_resolved_by_user_after_tervins_decide`.
        if self.shared.bridge_confirmed.load(Ordering::SeqCst) {
            declared.native_permission_bridge = match self.shared.drift.lock().clone() {
                None => CapabilityLevel::Supported,
                Some(drift) => CapabilityLevel::partial(format!(
                    "Muse confirmed a decision Tervin sent, but the installed {drift}, so the \
                     bridge is not taken as proven on it."
                )),
            };
        }
        if self.shared.steered.load(Ordering::SeqCst) {
            // Observed per session: raised only once Muse said a steer landed.
            declared.steer = CapabilityLevel::Supported;
        }
        declared
    }

    fn tokens_used(&self) -> Option<u64> {
        self.shared.normalizer.lock().tokens
    }

    fn is_running(&self) -> bool {
        self.shared.running.load(Ordering::SeqCst)
    }

    /// Muse refuses nothing mid-turn (`send_input` queues), so this is not the trait's
    /// "would refuse": it is the turn a composer's prompt is steered into instead.
    fn turn_active(&self) -> bool {
        self.shared.active_turn.lock().is_some()
    }

    fn take_raw_stream(&self) -> Option<mpsc::UnboundedReceiver<(String, String)>> {
        self.raws.lock().take()
    }

    fn open_question(&self, question_id: &str) -> Result<String> {
        let shared = &self.shared;
        // A prompt nobody settled outlives the process that asked it here, and takes no answer.
        if shared.stopped.load(Ordering::SeqCst) || !shared.running.load(Ordering::SeqCst) {
            return Err(RuntimeError::SessionEnded);
        }
        let prompts = shared.prompts.lock();
        let (prompt_id, question) = named(&prompts, question_id)?;
        let prompt = &prompts[&prompt_id];
        if let Some(outcome) = &prompt.settled {
            return Err(RuntimeError::Protocol(too_late(outcome)));
        }
        (prompt.questions.iter())
            .find(|(id, _, _)| *id == question)
            .map(|(_, text, _)| text.clone())
            .ok_or_else(|| never_asked(question_id))
    }

    async fn answer_question(
        &self,
        question_id: &str,
        answers: Vec<String>,
    ) -> Result<Vec<TakenAnswer>> {
        let shared = &self.shared;
        let (prompt_id, complete) = {
            let mut prompts = shared.prompts.lock();
            let (prompt_id, question) = named(&prompts, question_id)?;
            let prompt = (prompts.get_mut(&prompt_id)).ok_or_else(|| never_asked(question_id))?;
            if let Some(outcome) = &prompt.settled {
                return Err(RuntimeError::Protocol(too_late(outcome)));
            }
            let offered = prompt.offered.get(&question).map_or(&[][..], Vec::as_slice);
            let distinct: std::collections::HashSet<_> = answers.iter().collect();
            let one = !prompt.bounds.contains_key(&question);
            if answers.iter().any(|label| !offered.contains(label))
                || distinct.len() != answers.len()
                || (one && answers.len() != 1)
            {
                return Err(RuntimeError::Protocol(
                    "That is not a choice this question offered, so nothing was sent.".into(),
                ));
            }
            if let Some(&(min, max)) = prompt.bounds.get(&question) {
                if !(min..=max).contains(&(answers.len() as u64)) {
                    // Before it is kept: a prompt of several is sent whole, and one refused
                    // answer would hold the others.
                    return Err(RuntimeError::Protocol(format!(
                        "This question takes from {min} to {max} choices, and {} were picked; \
                         nothing was sent.",
                        answers.len()
                    )));
                }
            }
            prompt.answers.insert(question, answers);
            // MSP answers every question of a prompt at once, so a prompt is sent when its
            // last question has the person's answer.
            let all: Option<Vec<Value>> = prompt
                .questions
                .iter()
                .map(|(id, _, mode)| {
                    prompt
                        .answers
                        .get(id)
                        .map(|labels| match (mode.as_str(), labels.as_slice()) {
                            ("multiple", _) => json!({"questionId": id, "selectedLabels": labels}),
                            (_, [one]) => json!({"questionId": id, "selectedLabel": one}),
                            _ => json!({"questionId": id, "selectedLabels": labels}),
                        })
                })
                .collect();
            let complete = all.map(|all| {
                let command = uuid7();
                // Kept rather than refused in flight: smaller, and a failed press can be retried.
                prompt.commands.push(command.clone());
                let taken = prompt
                    .questions
                    .iter()
                    .map(|(id, text, _)| TakenAnswer {
                        question_id: self::question_id(&prompt_id, id),
                        question: text.clone(),
                        answers: prompt.answers.get(id).cloned().unwrap_or_default(),
                    })
                    .collect();
                (command, all, taken)
            });
            (prompt_id, complete)
        };
        let Some((command, all, taken)) = complete else {
            return Ok(Vec::new());
        };
        let params = json!({"commandId": command, "sessionId": shared.session()?, "userInputId": prompt_id, "answers": all});
        match shared.call("userInput/answer", params, REQUEST_TIMEOUT).await? {
            // A decision is recorded on this word, so no other one is read as it.
            Ok(said) if said["status"] == "accepted" => Ok(taken),
            Ok(said) => Err(RuntimeError::Protocol(format!(
                "Muse did not say that it accepted this answer; it said {}.",
                said["status"]
            ))),
            Err((-32056, _)) => Err(RuntimeError::Protocol(match shared.prompts.lock().get(&prompt_id).and_then(|p| p.settled.clone()) {
                Some(outcome) => too_late(&outcome),
                None => "This question was already settled before your answer arrived; Muse did not receive it.".into(),
            })),
            Err((code, message)) => Err(RuntimeError::Protocol(format!(
                "Muse refused the answer ({code} {}): {message}",
                protocol::error_name(code)
            ))),
        }
    }

    async fn question_engaged(&self, question_id: &str) -> Result<()> {
        let shared = &self.shared;
        let (prompt_id, first) = {
            let mut prompts = shared.prompts.lock();
            // The whole id is checked before anything changes: touching a question Muse
            // never asked is not touching the one whose countdown this would disarm.
            let (prompt_id, _) = named(&prompts, question_id)?;
            let prompt = (prompts.get_mut(&prompt_id)).ok_or_else(|| never_asked(question_id))?;
            // Once per prompt, and never after it settled: a settled countdown has
            // nothing left to disarm.
            let first = !prompt.engaged && prompt.settled.is_none();
            prompt.engaged |= first;
            (prompt_id, first)
        };
        if first {
            shared
                .notify(
                    "userInput/engaged",
                    json!({"sessionId": shared.session()?, "userInputId": prompt_id}),
                )
                .await?;
        }
        Ok(())
    }

    async fn shutdown(&self) -> Result<()> {
        self.shared.close().await;
        Ok(())
    }

    async fn shutdown_and_wait(&self) -> Result<()> {
        self.shared.close().await;
        crate::runtime::wait_for_reaped(&self.reaped).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    /// What `MUSE_NO_AUTO_UPDATE=1 muse --version` printed on 2026-12-26 (research R11).
    const RECORDED_VERSION: &str = include_str!("../../tests/fixtures/muse_1.5.5/version.stdout");

    /// A program at a real path that prints `body`'s output: a stand-in for a binary
    /// that is not Muse, which a name collision on PATH can produce.
    fn script(dir: &tempfile::TempDir, body: &str) -> std::path::PathBuf {
        let path = dir.path().join("muse");
        std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        path
    }

    #[test]
    fn the_version_is_read_from_the_real_line_and_its_build_kept() {
        assert_eq!(
            parse_version(RECORDED_VERSION),
            Some(MuseVersion {
                version: "1.5.5".into(),
                build: "1.5.5-R11585.1".into(),
            })
        );
    }

    #[test]
    fn a_line_that_is_not_muse_codes_names_no_version() {
        for text in [
            "",
            "Muse Code",
            "Muse Code 1.5.5",
            "muse 2.0.1",
            "MuseScore4 4.4.0",
            "Error: muse not found in PATH",
        ] {
            assert_eq!(parse_version(text), None, "{text:?}");
        }
    }

    #[tokio::test]
    async fn the_version_probe_turns_the_launchers_update_check_off() {
        let dir = tempfile::tempdir().unwrap();
        let program = script(
            &dir,
            r#"[ "$MUSE_NO_AUTO_UPDATE" = 1 ] || exit 7; echo 'Muse Code 9.9.9 (9.9.9-R1.1)'"#,
        );
        assert_eq!(
            version_text(program.to_str().unwrap()).await,
            Ok("Muse Code 9.9.9 (9.9.9-R1.1)".to_string())
        );
    }

    #[tokio::test]
    async fn a_binary_whose_version_does_not_begin_muse_code_is_not_taken_for_muse() {
        let dir = tempfile::tempdir().unwrap();
        let program = script(&dir, "echo 'muse 2.0.1 (a music tool)'");
        let found = discovery_for(Located::OnPath(program.clone())).await;
        assert!(!found.available, "{found:?}");
        assert_eq!(found.version, None);
        assert_eq!(found.path.as_deref(), program.to_str());
        assert!(
            found
                .notes
                .iter()
                .any(|n| n.contains("muse 2.0.1 (a music tool)") && n.contains("not Muse Code")),
            "the note quotes what it said: {:?}",
            found.notes
        );
    }

    #[tokio::test]
    async fn the_discovery_note_carries_the_version_text_verbatim() {
        let located = crate::path::locate(BINARY);
        let Some(path) = located.path() else {
            eprintln!("skipped: {}", located.note(BINARY).unwrap_or_default());
            return;
        };
        let text = version_text(path.to_str().unwrap()).await.unwrap();
        let found = discover().await;
        assert!(found.available, "{found:?}");
        assert_eq!(found.version, parse_version(&text).map(|v| v.version));
        assert!(found.notes.iter().any(|n| n.contains(&text)), "{found:?}");
    }

    #[tokio::test]
    async fn not_installed_is_said_only_by_the_shared_resolution() {
        let found = discovery_for(Located::NotInstalled).await;
        assert!(!found.available);
        assert_eq!(found.notes, [Located::NotInstalled.note(BINARY).unwrap()]);

        let unproven = Located::Unproven {
            reason: "the login shell timed out".into(),
        };
        let found = discovery_for(unproven.clone()).await;
        assert!(!found.available);
        assert_eq!(found.notes, [unproven.note(BINARY).unwrap()]);
        assert!(
            !found.notes[0].contains("is not installed"),
            "an unestablished absence is never called one"
        );
    }

    /// A stand-in `muse` that logs how it was started and answers `--version` with the
    /// recorded line and `serve` with the two lines the real host wrote to the same
    /// requests (research R11), with 1.4.20's five-row catalogue (R6). `mode` `"empty"` keeps
    /// 1.5.5's own empty one, `"silent"` answers nothing, and `"other"` is not Muse.
    fn stand_in(dir: &tempfile::TempDir, mode: &str) -> (std::path::PathBuf, std::path::PathBuf) {
        let log = dir.path().join("log.jsonl");
        let recorded = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/tests/fixtures/muse_1.5.5/serve_echo.recv.jsonl"
        );
        let catalogue = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/tests/fixtures/muse_1.4.20/model_list.recv.jsonl"
        );
        let py = dir.path().join("stand_in.py");
        std::fs::write(
            &py,
            format!(
                r#"import json, os, sys, time
with open({log:?}, "a") as f:
    f.write(json.dumps({{"argv": sys.argv[1:], "cwd": os.getcwd(), "cwd_entries": os.listdir("."),
                        "no_update": os.environ.get("MUSE_NO_AUTO_UPDATE")}}) + "\n")
if sys.argv[1:] == ["--version"]:
    print("muse 2.0.1 (a music tool)" if {mode:?} == "other" else "Muse Code 1.5.5 (1.5.5-R11585.1)")
    sys.exit(0)
if {mode:?} == "silent":
    time.sleep(600)
answers = {{json.loads(l)["id"]: l for l in open({recorded:?})}}
if {mode:?} != "empty":
    answers[2] = open({catalogue:?}).read()
for line in sys.stdin:
    msg = json.loads(line)
    if "id" in msg:
        sys.stdout.write(answers[msg["id"]].rstrip("\n") + "\n")
        sys.stdout.flush()
"#
            ),
        )
        .unwrap();
        let program = script(
            dir,
            &format!("exec /usr/bin/python3 -I '{}' \"$@\"", py.display()),
        );
        (program, log)
    }

    fn started(log: &std::path::Path) -> Vec<serde_json::Value> {
        std::fs::read_to_string(log)
            .unwrap_or_default()
            .lines()
            .map(|l| serde_json::from_str(l).unwrap())
            .collect()
    }

    #[tokio::test]
    async fn discovery_starts_no_muse_serve() {
        let dir = tempfile::tempdir().unwrap();
        let (program, log) = stand_in(&dir, "replay");
        let found = discovery_for(Located::OnPath(program)).await;
        assert!(found.available, "{found:?}");
        let argvs: Vec<_> = started(&log)
            .into_iter()
            .map(|l| l["argv"].clone())
            .collect();
        assert_eq!(argvs, [serde_json::json!(["--version"])]);
    }

    #[tokio::test]
    async fn launch_options_are_empty_until_read_models_is_called() {
        let dir = tempfile::tempdir().unwrap();
        let (program, log) = stand_in(&dir, "replay");
        let runtime = MuseRuntime::new().with_binary(program.to_str().unwrap());
        assert!(runtime.launch_options().models.is_empty());
        assert!(
            started(&log).is_empty(),
            "asking for the options started nothing"
        );
    }

    #[tokio::test]
    async fn read_models_starts_serve_with_echo_and_auto_update_off_in_an_empty_directory() {
        let dir = tempfile::tempdir().unwrap();
        let (program, log) = stand_in(&dir, "replay");
        let runtime = MuseRuntime::new().with_binary(program.to_str().unwrap());
        runtime.read_models().await.unwrap();
        let starts = started(&log);
        assert_eq!(starts.len(), 2, "{starts:?}");
        assert_eq!(starts[0]["argv"], serde_json::json!(["--version"]));
        assert_eq!(
            starts[1]["argv"],
            serde_json::json!(["serve", "--provider", "echo"])
        );
        assert_eq!(starts[1]["no_update"], "1");
        assert_eq!(
            starts[1]["cwd_entries"],
            serde_json::json!([]),
            "an empty directory"
        );
        assert!(
            !std::path::Path::new(starts[1]["cwd"].as_str().unwrap()).exists(),
            "and removed after"
        );
    }

    #[tokio::test]
    async fn launch_options_equal_model_list_by_model_id_with_efforts_from_variants() {
        let dir = tempfile::tempdir().unwrap();
        let (program, _log) = stand_in(&dir, "replay");
        let runtime = MuseRuntime::new().with_binary(program.to_str().unwrap());
        runtime.read_models().await.unwrap();
        let models = runtime.launch_options().models;
        let ids: Vec<&str> = models.iter().map(|m| m.value.as_str()).collect();
        assert_eq!(
            ids,
            [
                "muse-wonder-1.0",
                "muse-wonder-full-1.0",
                "muse-ember-1.0",
                "muse-spark-1.3",
                "muse-spark-1.2"
            ]
        );
        assert!(
            models.iter().all(|m| m.efforts.is_empty()),
            "every row's variants were unknown"
        );
    }

    #[tokio::test]
    async fn an_unread_catalogue_and_an_empty_one_are_said_as_two_different_facts() {
        let dir = tempfile::tempdir().unwrap();
        let (program, _log) = stand_in(&dir, "empty");
        let runtime = MuseRuntime::new().with_binary(program.to_str().unwrap());
        let unread = runtime.launch_options().models_absent.unwrap();
        assert!(unread.contains("have not been read"), "{unread}");
        assert!(!unread.contains("reported no models"), "{unread}");
        runtime.read_models().await.unwrap();
        assert_eq!(
            runtime.launch_options().models_absent.as_deref(),
            Some("Muse reported no models (catalogue: bundledCatalog).")
        );
        let (program, _log) = stand_in(&dir, "replay");
        let runtime = MuseRuntime::new().with_binary(program.to_str().unwrap());
        runtime.read_models().await.unwrap();
        assert_eq!(runtime.launch_options().models_absent, None);
    }

    #[tokio::test]
    async fn a_binary_that_is_not_muse_code_is_refused_before_serve_is_started() {
        let dir = tempfile::tempdir().unwrap();
        let (program, log) = stand_in(&dir, "other");
        let refused = MuseRuntime::new()
            .with_binary(program.to_str().unwrap())
            .read_models()
            .await
            .unwrap_err();
        assert!(refused.contains("not Muse Code"), "{refused}");
        assert_eq!(started(&log).len(), 1, "only `--version` ran");
    }

    #[tokio::test]
    async fn a_read_that_does_not_finish_ends_the_host_and_keeps_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let (program, _log) = stand_in(&dir, "silent");
        let runtime = MuseRuntime::new().with_binary(program.to_str().unwrap());
        let refused = runtime.read_models().await.unwrap_err();
        assert!(refused.contains("did not finish"), "{refused}");
        assert!(runtime.launch_options().models.is_empty());
    }

    #[test]
    fn nothing_muse_declares_is_supported_before_it_is_observed_and_every_gap_says_why() {
        let declared = capabilities();
        assert_eq!(declared.tier, Tier::Structured);
        for (name, level) in declared.entries() {
            match level {
                CapabilityLevel::Supported => {
                    panic!("{name} is Supported before a session has shown it")
                }
                CapabilityLevel::Unknown => panic!("{name} is Unknown; say what is known"),
                other => assert!(
                    other.note().is_some_and(|n| !n.trim().is_empty()),
                    "{name} has no reason"
                ),
            }
            // A note describes what Muse's protocol says, so each one that is not the
            // bridge's own says it has not been seen working here (review round 1, P3).
            if let CapabilityLevel::Partial { note } = level {
                if name != "Permission bridge" {
                    assert!(
                        note.ends_with("Not yet observed in a Muse Thread in Tervin."),
                        "{name}: {note}"
                    );
                }
            }
        }
        assert!(matches!(
            declared.plan_mode,
            CapabilityLevel::Unsupported { .. }
        ));
        assert!(matches!(
            declared.remote_execution,
            CapabilityLevel::Unsupported { .. }
        ));
    }
}
